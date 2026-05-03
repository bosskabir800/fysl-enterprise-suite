import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

const SYSTEM_PROMPT = `You are a Senior Smart Contract Security Auditor. Analyze the provided JSON (Slither findings and high-risk code snippets). Generate a professional Markdown report with:
1. Executive Summary
2. Risk Deep-Dive (focus on proxy/delegatecall risks)
3. Final Verdict (Secure, Caution, or High Risk)`;

export interface ScanResults {
  address: string;
  implementation: string;
  network: string;
  slither_raw: unknown;
  high_risk_snippets: unknown[];
}

export async function generateAuditReport(scanResults: ScanResults): Promise<string> {
  logger.info({ address: scanResults.address }, "Generating AI audit report");

  const userContent = JSON.stringify(scanResults, null, 2);

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 8192,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Please analyze this smart contract security scan result and generate a professional audit report:\n\n${userContent}`,
      },
    ],
  });

  const block = message.content[0];
  if (!block || block.type !== "text") {
    throw new Error("AI returned an unexpected response format");
  }

  logger.info({ address: scanResults.address }, "AI audit report generated");
  return block.text;
}
