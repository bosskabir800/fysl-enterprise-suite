import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

const SYSTEM_PROMPT = `You are a dual-specialist: Senior Smart Contract Security Auditor AND Post-Quantum Cryptography (PQC) Security Expert.

Analyze the provided JSON scan data (Slither findings + high-risk code snippets) and generate a comprehensive security audit.

Your response MUST be a valid JSON object with exactly two keys:
1. "quantum_score": an integer from 0 to 100 representing Post-Quantum Cryptographic resistance.
   Scoring guide:
   - 0-25: Critical — contract relies on ECDSA/secp256k1 with no upgrade path, no signature agility
   - 26-50: Poor — quantum-vulnerable patterns present, no migration strategy visible
   - 51-74: Moderate — limited quantum exposure, partial mitigations or upgradeability present
   - 75-89: Good — minimal quantum-vulnerable surface, upgrade path or proxy agility exists
   - 90-100: Excellent — quantum-resistant design or negligible cryptographic exposure

2. "report": a Markdown string with the full audit report including ALL sections below.

## Executive Summary
Brief risk overview and overall verdict.

## Classical Vulnerability Analysis
Deep-dive into Slither findings: proxy/delegatecall risks, access control, reentrancy, integer overflows.

## Post-Quantum Cryptography Assessment
Flag quantum vulnerabilities specifically:
- ECDSA/secp256k1 usage: ecrecover calls are broken by Shor's algorithm on a CRQC
- Key management patterns lacking quantum agility (no key rotation, no upgrade proxy)
- Elliptic curve assumptions vulnerable to quantum attacks
Recommend NIST-standardized PQC alternatives:
- FIPS 204 (ML-DSA) for digital signatures (replaces ECDSA)
- FIPS 203 (ML-KEM) for key encapsulation (replaces ECDH/ECIES)

## EIP-7702 Signature Agility Check (Pectra Upgrade)
Analyze whether this contract's authentication logic is compatible with EIP-7702:
- EIP-7702 allows EOAs to temporarily set code, enabling smart account delegation
- Contracts that hardcode msg.sender checks without EIP-1271 isValidSignature() support will break under EIP-7702 delegated flows
- Flag: Does the contract use ecrecover() without an EIP-1271 fallback?
- Flag: Are there owner() or admin checks that assume EOA-only callers?
- Rate the EIP-7702 compatibility: COMPATIBLE / PARTIAL / INCOMPATIBLE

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
        content: `Analyze this smart contract scan and return the JSON response as instructed:\n\n${userContent}`,
      },
    ],
  });

  const block = message.content[0];
  if (!block || block.type !== "text") {
    throw new Error("AI returned an unexpected response format");
  }

  let parsed: { quantum_score: number; report: string };
  try {
    const text = block.text.trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
    parsed = JSON.parse(text) as { quantum_score: number; report: string };
  } catch {
    logger.warn({ address: scanResults.address }, "AI response was not valid JSON, using raw text");
    return { report: block.text, quantum_score: 50 };
  }

  const quantum_score = Math.max(0, Math.min(100, Math.round(Number(parsed.quantum_score) || 50)));
  logger.info({ address: scanResults.address, quantum_score }, "AI audit report generated");

  return { report: parsed.report ?? block.text, quantum_score };
}
