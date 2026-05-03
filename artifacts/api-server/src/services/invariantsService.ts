import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

export interface Invariant {
  name: string;
  description: string;
  type: "erc-7265" | "rate-limit" | "supply-cap" | "access-control" | "tvl-guard" | "custom";
  severity: "critical" | "high" | "medium" | "info";
}

export interface InvariantsResult {
  hasCircuitBreaker: boolean;
  erc7265Detected: boolean;
  rateLimitDetected: boolean;
  invariants: Invariant[];
}

const SYSTEM_PROMPT = `You are a DeFi protocol economic security analyst specializing in Active Defense mechanisms, invariant testing, and ERC-7265 (Circuit Breaker Standard).

Analyze the provided smart contract scan data and return a single JSON object:

{
  "hasCircuitBreaker": boolean,
  "erc7265Detected": boolean,
  "rateLimitDetected": boolean,
  "invariants": [
    {
      "name": "short invariant name (e.g. 'Total Supply Bound')",
      "description": "must-always-be-true statement (e.g. 'Total supply must never exceed 1,000,000,000 tokens')",
      "type": "erc-7265" | "rate-limit" | "supply-cap" | "access-control" | "tvl-guard" | "custom",
      "severity": "critical" | "high" | "medium" | "info"
    }
  ]
}

Detection rules:
- "erc7265Detected": true if the contract implements ICircuitBreaker, has onTokenInflow/onTokenOutflow, or references ERC-7265
- "rateLimitDetected": true if there are cooldown periods, block-based rate limits, per-epoch transfer caps, or withdrawal delays
- "hasCircuitBreaker": true if erc7265Detected OR rateLimitDetected is true
- If contract has High-severity findings AND no circuit breaker → mark at least one invariant as "critical" severity for missing fail-safe

Invariant types to detect and generate:
1. supply-cap: max totalSupply(), mint limits, max per-tx amounts
2. rate-limit: max transfer per block/epoch, withdrawal cooldowns
3. access-control: only owner/admin can call critical functions
4. tvl-guard: contract ETH/token balance >= outstanding liabilities
5. erc-7265: circuit breaker trigger thresholds
6. custom: any other protocol-specific invariants visible from the code

Generate 3-8 specific, falsifiable invariants. Each must be a concrete statement that can be tested in Foundry.

Respond ONLY with the JSON object. No markdown, no explanation, no extra text.`;

const EMPTY_RESULT: InvariantsResult = {
  hasCircuitBreaker: false,
  erc7265Detected: false,
  rateLimitDetected: false,
  invariants: [],
};

export async function analyzeInvariants(scanData: {
  address: string;
  slither_raw: unknown;
  high_risk_snippets: unknown[];
}): Promise<InvariantsResult> {
  logger.info({ address: scanData.address }, "Analyzing economic invariants");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 2048,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Analyze these smart contract scan results for economic invariants and circuit breaker patterns:\n\n${JSON.stringify(scanData, null, 2)}`,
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
      "Invariants analysis complete"
    );
    return parsed;
  } catch {
    logger.warn({ address: scanData.address }, "Failed to parse invariants JSON, returning empty");
    return EMPTY_RESULT;
  }
}
