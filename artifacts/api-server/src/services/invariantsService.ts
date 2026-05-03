import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

export interface Invariant {
  name: string;
  description: string;
  type: "erc-7265" | "rate-limit" | "supply-cap" | "access-control" | "tvl-guard" | "custom";
  severity: "critical" | "high" | "medium" | "info";
  cvl?: string;
}

export interface InvariantsResult {
  hasCircuitBreaker: boolean;
  erc7265Detected: boolean;
  rateLimitDetected: boolean;
  invariants: Invariant[];
  formal_specs?: string;
}

const SYSTEM_PROMPT = `You are a DeFi protocol economic security analyst AND a Certora formal verification engineer.

Analyze the provided smart contract scan data and return a single JSON object:

{
  "hasCircuitBreaker": boolean,
  "erc7265Detected": boolean,
  "rateLimitDetected": boolean,
  "invariants": [
    {
      "name": "short invariant name",
      "description": "must-always-be-true statement (e.g. 'Total supply must never exceed 1,000,000,000 tokens')",
      "type": "erc-7265" | "rate-limit" | "supply-cap" | "access-control" | "tvl-guard" | "custom",
      "severity": "critical" | "high" | "medium" | "info",
      "cvl": "Certora CVL rule for this invariant (see format below)"
    }
  ],
  "formal_specs": "complete .spec CVL file combining all rules"
}

Detection rules:
- "erc7265Detected": true if the contract implements ICircuitBreaker, onTokenInflow/onTokenOutflow, or ERC-7265
- "rateLimitDetected": true if there are cooldowns, block-based rate limits, or per-epoch transfer caps
- "hasCircuitBreaker": true if erc7265Detected OR rateLimitDetected
- If High findings exist AND no circuit breaker → mark at least one invariant "critical"

CVL format for each invariant's "cvl" field (brief, 3-8 lines):
invariant <InvariantName>(env e)
    <condition>
    { <optional preserved_by block> }

The "formal_specs" field must be a complete, compilable .spec file:
- Start with: methods { ... } block declaring contract functions
- Include: ghost variables if needed for tracking state
- Include: all invariant rules from the invariants array
- Include: at least one rule { ... } block per invariant as a fallback check
- End with: a summary comment listing all verified properties

Generate 3-8 specific, falsifiable invariants. Respond ONLY with the JSON object.`;

const EMPTY_RESULT: InvariantsResult = {
  hasCircuitBreaker: false,
  erc7265Detected: false,
  rateLimitDetected: false,
  invariants: [],
  formal_specs: undefined,
};

export async function analyzeInvariants(scanData: {
  address: string;
  slither_raw: unknown;
  high_risk_snippets: unknown[];
}): Promise<InvariantsResult> {
  logger.info({ address: scanData.address }, "Analyzing economic invariants + generating CVL specs");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Analyze for invariants and generate CVL formal specs:\n\n${JSON.stringify(scanData, null, 2)}`,
      },
    ],
  });

  const block = message.content[0];
  if (!block || block.type !== "text") {
    logger.warn({ address: scanData.address }, "Invariants analysis returned unexpected format");
    return EMPTY_RESULT;
  }

  try {
    const text = block.text.trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
    const parsed = JSON.parse(text) as InvariantsResult;
    logger.info(
      { address: scanData.address, count: parsed.invariants?.length ?? 0 },
      "Invariants + CVL specs generated"
    );
    return parsed;
  } catch {
    logger.warn({ address: scanData.address }, "Failed to parse invariants JSON");
    return EMPTY_RESULT;
  }
}
