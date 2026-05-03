import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

const SYSTEM_PROMPT = `You are an expert Forta Network detection bot developer.

Given a smart contract's High-severity vulnerabilities, exploit patterns, and high-risk code snippets, generate a complete, production-ready Forta Detection Bot in TypeScript.

The bot MUST:
1. Import from "@fortanetwork/forta-agent": { Finding, FindingSeverity, FindingType, HandleTransaction, TransactionEvent }
2. Define MONITORED_CONTRACT as the target address (lowercase)
3. Implement handleTransaction(txEvent: TransactionEvent): Promise<Finding[]>
4. Detect the specific transaction patterns that would trigger each High-severity exploit:
   - Watch for suspicious function selectors matching the vulnerable functions
   - Monitor for unusual value transfers > threshold
   - Detect reentrancy patterns (multiple calls to same contract in one tx)
   - Watch for privilege escalation (ownership changes, admin calls)
   - Alert on large token approvals or unusual delegatecall targets
5. Return a Finding with:
   - name describing the specific exploit pattern
   - description: what was detected and why it's suspicious
   - alertId: "EXPLOIT-{CONTRACT_HASH}-{N}"
   - severity: FindingSeverity.Critical or High
   - type: FindingType.Exploit or Suspicious
   - metadata: { txHash, from, to, value, triggeredBy }
6. Export: { handleTransaction }

Include inline comments explaining why each pattern is suspicious.
The bot must be self-contained and immediately deployable via "forta publish".

Respond ONLY with the raw TypeScript code. No markdown fences, no explanation.`;

export async function generateMonitoringBot(input: {
  address: string;
  network: string;
  highFindings: unknown[];
  highRiskSnippets: unknown[];
  exploitPoc: string | null;
}): Promise<string | null> {
  if (input.highFindings.length === 0 && !input.exploitPoc) {
    logger.info({ address: input.address }, "No High findings — skipping Forta bot generation");
    return null;
  }

  logger.info({ address: input.address }, "Generating Forta detection bot");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Generate a Forta Detection Bot for this contract's exploit patterns:\n\n${JSON.stringify(
          {
            target_address: input.address,
            network: input.network,
            high_severity_findings: input.highFindings,
            high_risk_code_snippets: input.highRiskSnippets,
            exploit_poc_reference: input.exploitPoc
              ? input.exploitPoc.slice(0, 2000) + "\n// ... (truncated)"
              : null,
          },
          null,
          2
        )}`,
      },
    ],
  });

  const block = message.content[0];
  if (!block || block.type !== "text") {
    logger.warn({ address: input.address }, "Forta bot generation returned unexpected format");
    return null;
  }

  const text = block.text
    .trim()
    .replace(/^```(?:typescript|ts|javascript|js)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();

  logger.info({ address: input.address }, "Forta detection bot generated");
  return text;
}
