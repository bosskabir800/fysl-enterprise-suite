import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

const ZK_KEYWORDS = [
  "Groth16", "groth16", "PLONK", "Plonk", "plonk",
  "Halo2", "halo2", "Circom", "circom", "Noir", "noir",
  "IVerifier", "IGroth16Verifier", "IPlonkVerifier", "IUltraPlonkVerifier",
  "verifyProof", "VerifyProof",
  "snarkjs", "snark", "zk-snark",
  "bellman", "arkworks",
  "pairing", "Pairing",
  "ProofVerifier", "ZKVerifier",
];

export interface ZkDetectionResult {
  hasZkPatterns: boolean;
  detectedKeywords: string[];
  affectedFiles: string[];
  assessment: string | null;
}

async function scanForZkKeywords(tmpDir: string): Promise<{ keywords: string[]; files: string[]; snippets: string[] }> {
  const foundKeywords = new Set<string>();
  const foundFiles = new Set<string>();
  const snippets: string[] = [];

  let allFiles: string[] = [];
  try {
    const entries = await readdir(tmpDir, { withFileTypes: true, recursive: true } as Parameters<typeof readdir>[1]);
    allFiles = (entries as import("node:fs").Dirent[])
      .filter((e) => e.isFile() && (e.name.endsWith(".sol") || e.name.endsWith(".circom") || e.name.endsWith(".nr")))
      .map((e) => path.join(e.parentPath ?? tmpDir, e.name));
  } catch {
    return { keywords: [], files: [], snippets: [] };
  }

  for (const file of allFiles) {
    try {
      const src = await readFile(file, "utf8");

      // Add .circom / .nr file as automatic ZK indicator
      if (file.endsWith(".circom") || file.endsWith(".nr")) {
        foundKeywords.add(file.endsWith(".circom") ? "Circom" : "Noir");
        foundFiles.add(path.basename(file));
        snippets.push(`// ${path.basename(file)}\n${src.slice(0, 600)}`);
        continue;
      }

      // Scan .sol file for ZK keywords
      for (const kw of ZK_KEYWORDS) {
        if (src.includes(kw)) {
          foundKeywords.add(kw);
          foundFiles.add(path.basename(file));

          // Capture a snippet around the keyword
          const idx = src.indexOf(kw);
          const start = Math.max(0, idx - 100);
          const end = Math.min(src.length, idx + 300);
          snippets.push(`// ${path.basename(file)}:${kw}\n${src.slice(start, end)}`);
          break; // one snippet per file is enough
        }
      }
    } catch { /* skip */ }
  }

  return {
    keywords: [...foundKeywords],
    files: [...foundFiles],
    snippets: snippets.slice(0, 5), // cap at 5 snippets
  };
}

const ZK_SYSTEM_PROMPT = `You are a ZK-circuit security specialist with deep expertise in zero-knowledge proof systems.

Analyze the provided Solidity/ZK-circuit code snippets for security vulnerabilities, focusing on:

## ZK-Circuitry Assessment

### Under-Constrained Signals
Detect patterns where circuit signals are not fully constrained, allowing a prover to pass invalid witnesses. Look for:
- Missing range constraints on field elements
- Signals used in outputs but not constrained by inputs
- Unconstrained auxiliary variables (phantom signals)
- Missing equality constraints between related signals

### Soundness Failures
- Verifier contracts that skip critical checks (e.g., missing pairing equality check)
- Weak Fiat-Shamir implementation (missing domain separation)
- Proof malleability vectors (non-unique proofs for same statement)
- Missing public input commitment checks

### Completeness Issues
- Over-constrained circuits that reject valid proofs
- Hash function mismatches between prover and verifier

### Trusted Setup Risks
- Hardcoded or unverifiable verification keys
- Missing ceremony participation audit trail reference
- Powers of Tau assumptions not documented

Provide specific line-level observations where possible. Rate each finding: CRITICAL / HIGH / MEDIUM / INFO.

Respond in clean Markdown with sections matching the above headers.`;

export async function analyzeZkPatterns(tmpDir: string): Promise<ZkDetectionResult> {
  const { keywords, files, snippets } = await scanForZkKeywords(tmpDir);

  if (keywords.length === 0) {
    return { hasZkPatterns: false, detectedKeywords: [], affectedFiles: [], assessment: null };
  }

  logger.info({ keywords, files }, "ZK patterns detected — running circuit assessment");

  try {
    const message = await anthropic.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 2048,
      system: ZK_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `Analyze these ZK-circuit code snippets for security vulnerabilities:\n\nDetected keywords: ${keywords.join(", ")}\nAffected files: ${files.join(", ")}\n\n${snippets.join("\n\n---\n\n")}`,
        },
      ],
    });

    const block = message.content[0];
    const assessment = block?.type === "text" ? block.text : null;
    logger.info({ keywords }, "ZK assessment complete");
    return { hasZkPatterns: true, detectedKeywords: keywords, affectedFiles: files, assessment };
  } catch (err) {
    logger.warn({ err }, "ZK assessment AI call failed");
    return {
      hasZkPatterns: true,
      detectedKeywords: keywords,
      affectedFiles: files,
      assessment: `> ZK patterns detected (${keywords.join(", ")}) but AI assessment failed. Manual review required.`,
    };
  }
}
