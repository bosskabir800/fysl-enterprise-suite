import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "./logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getPythonBin(): string {
  // Prefer explicit override, then the venv python (installed by package management skill),
  // then fall back to whatever python3 is on PATH.
  return (
    process.env["PYTHON_BIN"] ??
    "/home/runner/workspace/.pythonlibs/bin/python3"
  );
}

function getScriptPath(): string {
  // The bundle compiles to artifacts/api-server/dist/index.mjs
  // so __dirname is .../artifacts/api-server/dist/
  // run_slither.py sits one level up at .../artifacts/api-server/
  return path.resolve(__dirname, "../run_slither.py");
}

export interface SlitherDetector {
  check: string;
  impact: string;
  confidence: string;
  description: string;
  elements: Array<{
    name?: string;
    source_mapping?: {
      filename_short?: string;
      lines?: number[];
    };
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

export interface SlitherRawOutput {
  results?: {
    detectors?: SlitherDetector[];
  };
  error?: string;
  [key: string]: unknown;
}

export async function runSlither(tmpDir: string): Promise<SlitherRawOutput> {
  const python = getPythonBin();
  const script = getScriptPath();

  logger.info({ tmpDir, python, script }, "Running Slither analyzer");

  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    // Ensure the virtualenv's bin dir is first on PATH so slither, solc-select, solc are found
    const venvBin = "/home/runner/workspace/.pythonlibs/bin";
    env["PATH"] = `${venvBin}:${env["PATH"] ?? "/usr/bin:/bin"}`;

    const proc = spawn(python, [script, tmpDir], {
      stdio: ["ignore", "pipe", "pipe"],
      env,
    });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    proc.on("error", (err) => {
      reject(new Error(`Failed to spawn Python process: ${err.message}`));
    });

    proc.on("close", (code) => {
      logger.debug({ code, stderr: stderr.slice(0, 500) }, "Slither process exited");

      if (!stdout.trim()) {
        reject(
          new Error(
            `Slither produced no output (exit code ${code}).\nstderr: ${stderr.slice(0, 1000)}`
          )
        );
        return;
      }

      try {
        const parsed = JSON.parse(stdout) as SlitherRawOutput;
        if (parsed.error) {
          reject(new Error(`Slither script error: ${parsed.error}`));
          return;
        }
        resolve(parsed);
      } catch {
        reject(
          new Error(
            `Failed to parse Slither JSON output.\nstdout: ${stdout.slice(0, 500)}\nstderr: ${stderr.slice(0, 500)}`
          )
        );
      }
    });
  });
}

const HIGH_MEDIUM_IMPACTS = new Set(["High", "Medium"]);

export function filterDetectors(raw: SlitherRawOutput): SlitherRawOutput {
  const detectors = raw.results?.detectors ?? [];
  const filtered = detectors
    .filter((d) => HIGH_MEDIUM_IMPACTS.has(d.impact))
    .map((d) => {
      const trimmedElements = (d.elements ?? []).map((el) => ({
        name: el.name,
        source_mapping: el.source_mapping
          ? {
              filename_short: el.source_mapping.filename_short,
              lines: el.source_mapping.lines,
            }
          : undefined,
      }));
      return {
        check: d.check,
        impact: d.impact,
        confidence: d.confidence,
        description: d.description,
        elements: trimmedElements,
      };
    });

  return {
    results: {
      detectors: filtered,
    },
  };
}
