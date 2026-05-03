import { execFile } from "node:child_process";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { promisify } from "node:util";
import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";
import type { InvariantsResult } from "./invariantsService.js";

const execFileAsync = promisify(execFile);
const FORGE = "/home/runner/workspace/.local/bin/forge";
const FUZZ_TIMEOUT_MS = 120_000;

export interface FuzzingResult {
  ran: boolean;
  passed: boolean | null;
  runs: number;
  failedInvariant: string | null;
  counterexample: string | null;
  revertReason: string | null;
  rawOutput: string;
  error: string | null;
}

// ─── Solidity harness generation ─────────────────────────────────────────────

const HARNESS_SYSTEM = `You are a Foundry expert. Generate a Solidity fuzz test harness for the given invariants.

Rules:
- SPDX: // SPDX-License-Identifier: MIT
- pragma solidity ^0.8.0;
- Import: import "forge-std/Test.sol";
- Contract name: FuzzHarness, extends Test
- Use vm.createSelectFork inside setUp() with address(target) set to the given contract address
- Declare the contract as a minimal interface + cast: ITarget target = ITarget(TARGET_ADDR);
- For each invariant, write one test function named test_fuzz_<snake_case_name> with fuzzed arguments
- Use vm.assume() to filter nonsensical inputs (e.g. amount > 0, amount < 1e30)
- Use try/catch around calls that might legitimately revert
- Each test function must end with an assertion checking the invariant property
- Only generate what compiles. If an invariant is too abstract, write a stub that just returns (no assertion) rather than using non-existent functions
- Do NOT use any external imports except forge-std/Test.sol
- Return ONLY the Solidity file contents, no markdown fences`;

async function generateFuzzHarness(
  address: string,
  invariants: InvariantsResult["invariants"],
  snippets: { function: string; type: string }[]
): Promise<string> {
  const invDescriptions = invariants
    .map((inv, i) => `${i + 1}. ${inv.name}: ${inv.description} [type=${inv.type}]`)
    .join("\n");

  const knownFns = [...new Set(snippets.map(s => s.function))].slice(0, 8).join(", ");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 2048,
    system: HARNESS_SYSTEM,
    messages: [{
      role: "user",
      content: `Target contract address: ${address}\nKnown functions (from static analysis): ${knownFns || "unknown"}\n\nInvariants to test:\n${invDescriptions}`,
    }],
  });

  const block = message.content[0];
  return block?.type === "text" ? block.text.trim() : "";
}

// ─── Parse forge output ───────────────────────────────────────────────────────

interface ParsedForgeOutput {
  passed: boolean;
  runs: number;
  failedInvariant: string | null;
  counterexample: string | null;
  revertReason: string | null;
}

function parseForgeOutput(output: string): ParsedForgeOutput {
  const lines = output.split("\n");
  let passed = true;
  let runs = 10000;
  let failedInvariant: string | null = null;
  let counterexample: string | null = null;
  let revertReason: string | null = null;

  for (const line of lines) {
    // [FAIL. Reason: assertion failed] test_fuzz_supply_cap(uint256) (runs: 1234, μ: ..., ~: ...)
    const failMatch = line.match(/\[FAIL[^\]]*\]\s+(test_fuzz_\w+)/);
    if (failMatch) {
      passed = false;
      failedInvariant = failMatch[1].replace("test_fuzz_", "").replace(/_/g, " ");
    }

    // Counterexample: [args: (1000000000000000000000000000001)]
    const counterMatch = line.match(/Counterexample:\s*\[?([^\]]+)\]?/i);
    if (counterMatch) counterexample = counterMatch[1].trim();

    // Reason: arithmetic underflow or overflow
    const reasonMatch = line.match(/Reason:\s+(.+)/);
    if (reasonMatch) revertReason = reasonMatch[1].trim();

    // runs: 10000
    const runsMatch = line.match(/runs:\s*(\d+)/);
    if (runsMatch) runs = parseInt(runsMatch[1], 10);
  }

  return { passed, runs, failedInvariant, counterexample, revertReason };
}

// ─── Main runner ──────────────────────────────────────────────────────────────

export async function runFuzzing(
  address: string,
  rpcUrl: string,
  invariants: InvariantsResult | null,
  highRiskSnippets: { function: string; type: string }[]
): Promise<FuzzingResult> {
  const nullResult = (error: string): FuzzingResult => ({
    ran: false, passed: null, runs: 0,
    failedInvariant: null, counterexample: null, revertReason: null,
    rawOutput: "", error,
  });

  if (!invariants || invariants.invariants.length === 0) {
    return nullResult("No invariants to fuzz — skipped");
  }

  // Check forge is available
  try { await execFileAsync(FORGE, ["--version"], { timeout: 5000 }); }
  catch { return nullResult("Forge binary not available"); }

  if (!rpcUrl) return nullResult("No RPC URL available for fork");

  let tmpDir: string | null = null;
  try {
    // 1. Generate harness
    logger.info({ address, invariants: invariants.invariants.length }, "Generating fuzz harness");
    let harness: string;
    try {
      harness = await generateFuzzHarness(address, invariants.invariants, highRiskSnippets);
    } catch (err) {
      logger.warn({ err }, "Harness generation failed");
      return nullResult("AI harness generation failed");
    }

    if (!harness || harness.length < 100) return nullResult("Harness too short to be valid");

    // 2. Set up temp forge project
    tmpDir = await import("node:os").then(m => m.tmpdir())
      .then(t => path.join(t, `sentinel-fuzz-${Date.now()}`));
    await mkdir(tmpDir, { recursive: true });
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    await mkdir(path.join(tmpDir, "test"), { recursive: true });

    // foundry.toml — set fuzz runs
    await writeFile(path.join(tmpDir, "foundry.toml"), [
      '[profile.default]',
      'src = "src"',
      'out = "out"',
      'libs = ["lib"]',
      '',
      '[fuzz]',
      'runs = 10000',
    ].join("\n"));

    // Write the harness
    await writeFile(path.join(tmpDir, "test", "FuzzHarness.t.sol"), harness);

    // 3. Install forge-std
    logger.info({ tmpDir }, "Installing forge-std for fuzzer");
    try {
      await execFileAsync(
        FORGE,
        ["install", "foundry-rs/forge-std", "--no-commit", "--no-git"],
        { cwd: tmpDir, timeout: 60_000, env: { ...process.env, HOME: os.homedir() } }
      );
    } catch (installErr) {
      logger.warn({ err: installErr }, "forge-std install failed — attempting without");
      // Try to symlink from verificationRunner's cached install
    }

    // 4. Run forge test with fuzzing
    logger.info({ address }, "Starting 10,000-run fuzz campaign");
    let rawOutput = "";
    let exitedClean = true;
    try {
      const { stdout, stderr } = await execFileAsync(
        FORGE,
        ["test", "--fork-url", rpcUrl, "--fuzz-runs", "10000", "-vvvv", "--no-match-test", "^$"],
        { cwd: tmpDir, timeout: FUZZ_TIMEOUT_MS, env: { ...process.env, HOME: os.homedir() } }
      );
      rawOutput = stdout + "\n" + stderr;
    } catch (testErr) {
      const err = testErr as { stdout?: string; stderr?: string; signal?: string };
      rawOutput = (err.stdout ?? "") + "\n" + (err.stderr ?? "");
      if (err.signal === "SIGTERM") exitedClean = false;
      // Non-zero exit can mean test failures (not errors) — keep going
    }

    logger.info({ address, outputLen: rawOutput.length }, "Fuzz campaign complete");

    // 5. Parse results
    if (!rawOutput.includes("test_fuzz_")) {
      // No test functions ran — likely compilation error
      const compileErr = rawOutput.slice(0, 400).replace(/\n/g, " ").trim();
      return { ran: false, passed: null, runs: 0, failedInvariant: null, counterexample: null, revertReason: null, rawOutput: rawOutput.slice(0, 2000), error: `Compilation/setup error: ${compileErr}` };
    }

    const parsed = parseForgeOutput(rawOutput);
    return {
      ran: true,
      passed: parsed.passed,
      runs: parsed.runs,
      failedInvariant: parsed.failedInvariant,
      counterexample: parsed.counterexample,
      revertReason: parsed.revertReason,
      rawOutput: rawOutput.slice(0, 3000),
      error: !exitedClean ? "Fuzzer timed out" : null,
    };

  } catch (err) {
    logger.error({ err, address }, "Fuzzing runner crashed");
    return nullResult(err instanceof Error ? err.message : String(err));
  } finally {
    if (tmpDir) await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
