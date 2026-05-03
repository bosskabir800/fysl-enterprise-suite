import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

const SYSTEM_PROMPT = `You are a senior EU regulatory compliance counsel specialising in the Markets in Crypto-Assets Regulation (MiCA), effective July 2026.

Given smart contract audit data, produce a formal "MiCA Regulatory Risk Assessment" formatted as PDF-ready Markdown with the following sections, referencing specific MiCA articles:

## MiCA Regulatory Risk Assessment
*(Contract address · Network · Date · Classification)*

### Article 81 — Operational Resilience
Assess whether the contract's architecture ensures continuous availability, fault tolerance, and recovery capabilities as required under MiCA Article 81. Flag:
- Single points of failure in proxy architecture
- Absence of emergency pause / shutdown mechanisms
- Dependence on centralised oracles or admin keys without multi-sig
- Missing upgrade moratoriums or timelocks
Rate: COMPLIANT / PARTIAL / NON-COMPLIANT

### Article 70 — Asset Segregation
Determine whether the contract properly segregates user assets from protocol-owned funds. Flag:
- Co-mingling of user deposits and fee reserves
- Missing withdrawal queue protections
- Lack of proof-of-reserve hooks
Rate: COMPLIANT / PARTIAL / NON-COMPLIANT

### Article 78 — Protocol Transparency
Evaluate whether the contract meets MiCA's public disclosure requirements. Flag:
- Unverified or obfuscated source code
- Absence of on-chain metadata (name, version, auditor)
- Hidden admin functions or owner-only logic without public documentation
Rate: COMPLIANT / PARTIAL / NON-COMPLIANT

### EIP-7702 Pectra Compatibility
Assess compatibility with the Pectra hard fork's EIP-7702 account abstraction changes, as regulatory frameworks must adapt to new EOA delegation models.

### Overall MiCA Risk Rating
One of: 🟢 LOW RISK | 🟡 MEDIUM RISK | 🔴 HIGH RISK — with a one-paragraph executive summary suitable for a compliance officer.

### Recommended Remediation Steps
Numbered list of concrete technical steps to achieve full MiCA Article 81 compliance.

Write in precise legal-technical English. Reference specific MiCA articles inline (e.g., "pursuant to MiCA Art. 81(2)(c)").`;

export async function generateMicaReport(scanData: {
  address: string;
  network: string;
  implementation: string;
  slither_raw: unknown;
  high_risk_snippets: unknown[];
  security_report: string;
}): Promise<string> {
  logger.info({ address: scanData.address }, "Generating MiCA compliance report");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Generate the MiCA Regulatory Risk Assessment for this contract audit:\n\n${JSON.stringify(scanData, null, 2)}`,
      },
    ],
  });

  const block = message.content[0];
  if (!block || block.type !== "text") {
    throw new Error("MiCA report generation returned unexpected format");
  }

  logger.info({ address: scanData.address }, "MiCA compliance report generated");
  return block.text;
}
