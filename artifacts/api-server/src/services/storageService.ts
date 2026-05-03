import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { logger } from "../lib/logger.js";

const execFileAsync = promisify(execFile);

// Try to find solc on PATH or common install locations
const SOLC_CANDIDATES = [
  "/nix/store/ap9wrimg4sn5g7skaq740dvvs9j6i8mf-solc-0.8.28/bin/solc",
  "solc",
  "/home/runner/.pythonlibs/bin/solc",
  "/usr/local/bin/solc",
  "/usr/bin/solc",
];

async function findSolc(): Promise<string | null> {
  for (const c of SOLC_CANDIDATES) {
    try {
      await execFileAsync(c, ["--version"], { timeout: 5000 });
      return c;
    } catch { /* try next */ }
  }
  return null;
}

export interface StorageVariable {
  label: string;
  offset: number;
  slot: string;
  type: string;
}

export interface StorageLayout {
  storage: StorageVariable[];
  contractName: string;
}

export interface StorageCollision {
  variableName: string;
  slot: string;
  issue: "slot_shift" | "type_mismatch" | "variable_removed" | "variable_inserted";
  previousSlot?: string;
  previousType?: string;
  currentType?: string;
  severity: "critical";
}

export interface StorageCollisionReport {
  hasCollisions: boolean;
  collisions: StorageCollision[];
  newVariables: string[];
  summary: string;
}

/** Run solc --storage-layout on the largest .sol file in tmpDir */
export async function extractStorageLayout(tmpDir: string): Promise<StorageLayout | null> {
  const solc = await findSolc();

  // Collect all .sol files
  let solFiles: string[] = [];
  try {
    const entries = await readdir(tmpDir, { withFileTypes: true, recursive: true } as Parameters<typeof readdir>[1]);
    solFiles = (entries as import("node:fs").Dirent[])
      .filter((e) => e.isFile() && e.name.endsWith(".sol") && !e.name.includes("node_modules"))
      .map((e) => path.join(e.parentPath ?? tmpDir, e.name));
  } catch {
    solFiles = [];
  }

  if (solFiles.length === 0) return null;

  if (solc) {
    // Try solc --storage-layout on each file until one succeeds
    for (const file of solFiles.slice(0, 3)) {
      try {
        const { stdout } = await execFileAsync(
          solc,
          ["--storage-layout", "--pretty-json", "--allow-paths", tmpDir, file],
          { timeout: 30000 }
        );
        // solc outputs one block per contract; take the first one
        const match = stdout.match(/Contract Storage Layout:\s*\n([\s\S]+?)(?=\n\n|\nContract|$)/);
        if (!match) continue;
        const parsed = JSON.parse(match[1].trim()) as { storage?: StorageVariable[] };
        const contractName = path.basename(file, ".sol");
        if (parsed.storage && parsed.storage.length > 0) {
          logger.info({ contractName, slots: parsed.storage.length }, "Storage layout extracted via solc");
          return { storage: parsed.storage, contractName };
        }
      } catch { /* try next file */ }
    }
  }

  // Fallback: parse state variables with a lightweight regex
  return await extractLayoutViaRegex(solFiles);
}

/** Simplified regex-based fallback that handles most Solidity patterns */
async function extractLayoutViaRegex(solFiles: string[]): Promise<StorageLayout | null> {
  const VAR_RE =
    /^\s*(mapping\s*\([^)]+\)|uint\d*|int\d*|address|bool|bytes\d*|string|bytes)\s+(?:public\s+|private\s+|internal\s+)?(\w+)\s*;/gm;

  let slot = 0;
  const storage: StorageVariable[] = [];
  let contractName = "Unknown";

  for (const file of solFiles.slice(0, 1)) {
    try {
      const src = await readFile(file, "utf8");
      const nameMatch = src.match(/(?:contract|interface)\s+(\w+)/);
      if (nameMatch) contractName = nameMatch[1];
      let m: RegExpExecArray | null;
      while ((m = VAR_RE.exec(src)) !== null) {
        storage.push({ label: m[2], offset: 0, slot: String(slot++), type: m[1].trim() });
      }
    } catch { /* skip */ }
  }

  if (storage.length === 0) return null;
  logger.info({ contractName, slots: storage.length }, "Storage layout extracted via regex fallback");
  return { storage, contractName };
}

/** Compare two storage layouts and return collision report */
export function compareLayouts(
  current: StorageLayout,
  previous: StorageLayout
): StorageCollisionReport {
  const prevBySlot = new Map(previous.storage.map((v) => [v.slot, v]));
  const currBySlot = new Map(current.storage.map((v) => [v.slot, v]));
  const prevByName = new Map(previous.storage.map((v) => [v.label, v]));

  const collisions: StorageCollision[] = [];
  const newVariables: string[] = [];

  for (const curr of current.storage) {
    const prev = prevBySlot.get(curr.slot);
    if (!prev) {
      // Slot is new — check if a previously-named variable moved here
      const movedFrom = prevByName.get(curr.label);
      if (movedFrom && movedFrom.slot !== curr.slot) {
        collisions.push({
          variableName: curr.label,
          slot: curr.slot,
          issue: "slot_shift",
          previousSlot: movedFrom.slot,
          previousType: movedFrom.type,
          currentType: curr.type,
          severity: "critical",
        });
      } else {
        newVariables.push(`${curr.label} @ slot ${curr.slot}`);
      }
    } else if (prev.label !== curr.label) {
      collisions.push({
        variableName: curr.label,
        slot: curr.slot,
        issue: "variable_inserted",
        previousType: prev.type,
        currentType: curr.type,
        severity: "critical",
      });
    } else if (prev.type !== curr.type) {
      collisions.push({
        variableName: curr.label,
        slot: curr.slot,
        issue: "type_mismatch",
        previousType: prev.type,
        currentType: curr.type,
        severity: "critical",
      });
    }
  }

  // Variables that existed before but are gone now
  for (const prev of previous.storage) {
    if (!currBySlot.has(prev.slot)) {
      collisions.push({
        variableName: prev.label,
        slot: prev.slot,
        issue: "variable_removed",
        previousType: prev.type,
        severity: "critical",
      });
    }
  }

  const hasCollisions = collisions.length > 0;
  const summary = hasCollisions
    ? `CRITICAL: ${collisions.length} storage collision(s) detected. ` +
      `${collisions.filter((c) => c.issue === "slot_shift").length} slot shifts, ` +
      `${collisions.filter((c) => c.issue === "type_mismatch").length} type mismatches, ` +
      `${collisions.filter((c) => c.issue === "variable_removed").length} removals.`
    : `Storage layout is compatible with previous deployment. ${newVariables.length} new variable(s) appended safely.`;

  return { hasCollisions, collisions, newVariables, summary };
}
