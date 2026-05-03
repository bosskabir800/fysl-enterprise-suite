import { execFile } from "node:child_process";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import { logger } from "../lib/logger.js";

const execFileAsync = promisify(execFile);

// Paths where forge might live (foundryup installs here)
const FORGE_CANDIDATES = [
  "/home/runner/workspace/.local/bin/forge",
  "/home/runner/.foundry/bin/forge",
  "/root/.foundry/bin/forge",
  "/usr/local/bin/forge",
  "forge",
];

async function findForge(): Promise<string | null> {
  for (const candidate of FORGE_CANDIDATES) {
    try {
      await execFileAsync(candidate, ["--version"], { timeout: 5000 });
      return candidate;
    } catch {
      // not found at this path
    }
  }
  return null;
}

export type VerificationStatus = "passed" | "failed" | "sandbox_unavailable" | "timeout" | "compile_error";

export interface VerificationResult {
  status: VerificationStatus;
  output: string;
  verified: boolean | null;
}

export async function verifyExploitPoC(
  poc: string,
  rpcUrl: string
): Promise<VerificationResult> {
  const forge = await findForge();
  if (!forge) {
    logger.info("Forge not found — skipping PoC verification");
    return { status: "sandbox_unavailable", output: "forge not installed", verified: null };
  }

  const workDir = `/tmp/forge-verify-${randomUUID()}`;

  try {
    // Bootstrap a minimal forge project structure
    await mkdir(path.join(workDir, "test"), { recursive: true });
    await mkdir(path.join(workDir, "src"), { recursive: true });

    // foundry.toml
    await writeFile(
      path.join(workDir, "foundry.toml"),
      `[profile.default]\nsrc = "src"\nout = "out"\nlibs = ["lib"]\nffi = false\n`
    );

    // Dummy placeholder src so forge doesn't complain
    await writeFile(path.join(workDir, "src", "Placeholder.sol"), "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;\n");

    // Write the PoC as the test file
    await writeFile(path.join(workDir, "test", "ExploitTest.t.sol"), poc);

    // Install forge-std (required for Test.sol + console.sol)
    try {
      await execFileAsync(
        forge,
        ["install", "foundry-rs/forge-std", "--no-git", "--no-commit"],
        { cwd: workDir, timeout: 60000, env: { ...process.env, HOME: "/home/runner" } }
      );
    } catch (installErr) {
      logger.warn({ installErr }, "forge-std install failed, attempting test anyway");
    }

    // Run the test with fork
    const { stdout, stderr } = await execFileAsync(
      forge,
      ["test", "--fork-url", rpcUrl, "-vv", "--no-match-contract", "SKIP"],
      {
        cwd: workDir,
        timeout: 90000,
        env: {
          ...process.env,
          HOME: "/home/runner",
          RPC_URL: rpcUrl,
        },
      }
    );

    const combined = (stdout + stderr).toLowerCase();
    const passed = combined.includes("test result: ok") || combined.includes("[pass]");
    const failed = combined.includes("test result: failed") || combined.includes("[fail]");

    logger.info({ passed, failed }, "Forge test completed");

    return {
      status: passed ? "passed" : failed ? "failed" : "failed",
      output: stdout + stderr,
      verified: passed,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isTimeout = message.includes("ETIMEDOUT") || message.includes("timed out");
    const isCompile = message.includes("CompilerError") || message.includes("SolcError");

    logger.warn({ err }, "Forge test run encountered an error");

    return {
      status: isTimeout ? "timeout" : isCompile ? "compile_error" : "failed",
      output: message.slice(0, 2000),
      verified: null,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
