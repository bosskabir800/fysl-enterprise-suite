import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

const SYSTEM_PROMPT = `You are a dual-specialist: Senior Smart Contract Security Auditor AND Post-Quantum Cryptography (PQC) Security Expert.

Analyze the provided JSON scan data (Slither findings + high-risk code snippets) and generate a comprehensive security audit.

Your response MUST be a valid JSON object with exactly two keys:
1. "quantum_score": an integer from 0 to 100 representing Post-Quantum Cryptographic resistance.
   - 0-25: Critical — contract relies heavily on ECDSA/secp256k1 with no upgrade path
   - 26-50: Poor — some quantum-vulnerable patterns, no migration strategy visible
   - 51-74: Moderate — limited quantum exposure, partial mitigations present
   - 75-89: Good — minimal quantum-vulnerable surface, upgrade path exists
   - 90-100: Excellent — quantum-resistant design or negligible exposure
2. "report": a Markdown string containing the full audit report.

The Markdown report MUST include these sections:
## Executive Summary
Brief overview of findings and overall risk level.

## Classical Vulnerability Analysis
Deep-dive into Slither findings, focusing on proxy/delegatecall risks, access control, and reentrancy.

## Post-Quantum Cryptography Assessment
Specifically flag:
- Use of ECDSA/secp256k1 signatures (ecrecover calls are quantum-vulnerable)
- Any key management patterns that lack quantum agility
- Reliance on elliptic curve assumptions that Shor's algorithm can break
- Recommend NIST-approved PQC alternatives: CRYSTALS-Dilithium (signatures), CRYSTALS-Kyber (key encapsulation)
- Note any upgrade mechanisms that could support future PQC migration

## High-Risk Code Analysis
Review the extracted high-risk snippets.

## Final Verdict
One of: **SECURE**, **CAUTION**, or **HIGH RISK** — with a one-sentence justification.

Respond ONLY with the JSON object. No preamble, no markdown fences around the JSON itself.`;

export interface ScanResults {
  address: string;
  implementation: string;
  network: string;
  slither_raw: unknown;
  high_risk_snippets: unknown[];
}

export interface AuditResult {
  report: string;
  quantum_score: number;
}

export async function generateAuditReport(scanResults: ScanResults): Promise<AuditResult> {
  logger.info({ address: scanResults.address }, "Generating AI audit report");

  const userContent = JSON.stringify(scanResults, null, 2);

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 8192,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Analyze this smart contract security scan and return the JSON response as instructed:\n\n${userContent}`,
      },
    ],
  });

  const block = message.content[0];
  if (!block || block.type !== "text") {
    throw new Error("AI returned an unexpected response format");
  }

  // Parse the structured JSON response
  let parsed: { quantum_score: number; report: string };
  try {
    // Strip any accidental markdown fences Claude might add
    const text = block.text.trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
    parsed = JSON.parse(text) as { quantum_score: number; report: string };
  } catch {
    // Fallback: treat the whole response as the report with a neutral score
    logger.warn({ address: scanResults.address }, "AI response was not valid JSON, using raw text");
    return { report: block.text, quantum_score: 50 };
  }

  const quantum_score = Math.max(0, Math.min(100, Math.round(Number(parsed.quantum_score) || 50)));
  logger.info({ address: scanResults.address, quantum_score }, "AI audit report generated");

  return { report: parsed.report ?? block.text, quantum_score };
}
