import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { logger } from "./logger.js";

export type SnippetType = "delegatecall" | "ecrecover" | "admin" | "upgrade";

export interface HighRiskSnippet {
  type: SnippetType;
  function: string;
  file: string;
  line_start: number;
  line_end: number;
  code: string;
}

const PATTERNS: Array<{ type: SnippetType; regex: RegExp }> = [
  { type: "delegatecall", regex: /\bdelegatecall\b/ },
  { type: "ecrecover", regex: /\becrecover\b/ },
  { type: "upgrade", regex: /\b(upgradeTo|upgradeToAndCall|upgradeImplementation|_upgradeTo)\b/ },
  {
    type: "admin",
    regex:
      /\b(onlyOwner|onlyAdmin|onlyRole|onlyGovernance|setOwner|transferOwnership|renounceOwnership)\b/,
  },
];

function extractFunctionBlock(lines: string[], startIdx: number): { end: number; code: string } {
  let depth = 0;
  let started = false;
  let i = startIdx;

  for (; i < lines.length; i++) {
    const line = lines[i]!;
    for (const ch of line) {
      if (ch === "{") {
        depth++;
        started = true;
      } else if (ch === "}") {
        depth--;
      }
    }
    if (started && depth === 0) break;
  }

  const code = lines.slice(startIdx, i + 1).join("\n");
  return { end: i + 1, code };
}

function findFunctionStart(lines: string[], idx: number): number {
  // Walk backwards up to 10 lines to find "function" keyword
  for (let i = idx; i >= Math.max(0, idx - 10); i--) {
    if (/\bfunction\s+\w+/.test(lines[i]!)) return i;
  }
  return idx;
}

async function collectSolFiles(dir: string): Promise<string[]> {
  const results: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = await collectSolFiles(full);
      results.push(...sub);
    } else if (entry.isFile() && entry.name.endsWith(".sol")) {
      results.push(full);
    }
  }
  return results;
}

export async function extractHighRiskSnippets(
  tmpDir: string
): Promise<HighRiskSnippet[]> {
  const snippets: HighRiskSnippet[] = [];
  const seen = new Set<string>();

  let solFiles: string[];
  try {
    solFiles = await collectSolFiles(tmpDir);
  } catch (err) {
    logger.warn({ err }, "Failed to list Solidity files for snippet extraction");
    return snippets;
  }

  for (const filePath of solFiles) {
    const relativePath = path.relative(tmpDir, filePath);
    let content: string;
    try {
      content = await readFile(filePath, "utf-8");
    } catch {
      continue;
    }

    const lines = content.split("\n");

    // Track function regions: collect all function start positions
    const functionStarts: Array<{ name: string; lineIdx: number }> = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i]!.match(/\bfunction\s+(\w+)/);
      if (m) {
        functionStarts.push({ name: m[1]!, lineIdx: i });
      }
    }

    for (const { name: funcName, lineIdx: funcStart } of functionStarts) {
      const { end: funcEnd, code: funcCode } = extractFunctionBlock(lines, funcStart);

      const matchedTypes = new Set<SnippetType>();
      for (const { type, regex } of PATTERNS) {
        if (regex.test(funcCode)) {
          matchedTypes.add(type);
        }
      }

      for (const type of matchedTypes) {
        const key = `${relativePath}:${funcName}:${type}`;
        if (seen.has(key)) continue;
        seen.add(key);

        snippets.push({
          type,
          function: funcName,
          file: relativePath,
          line_start: funcStart + 1,
          line_end: funcEnd,
          code: funcCode.trim(),
        });
      }
    }
  }

  logger.info({ count: snippets.length }, "Extracted high-risk snippets");
  return snippets;
}
