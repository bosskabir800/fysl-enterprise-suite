import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

export interface OracleAnalysis {
  oraclesDetected: string[];
  usesSpotPrice: boolean;
  usesTwap: boolean;
  usesChainlink: boolean;
  flashLoanRisk: "critical" | "high" | "medium" | "low" | "none";
  flashLoanScenario: string;
  vulnerableFunctions: string[];
  recommendations: string[];
}

const SYSTEM_PROMPT = `You are a DeFi oracle security specialist with deep expertise in price manipulation attacks, flash loan exploits, and oracle failure modes.

Analyze the provided smart contract scan data and return a single JSON object:

{
  "oraclesDetected": ["list of oracle mechanisms found, e.g. 'Chainlink AggregatorV3', 'Uniswap V3 slot0', 'TWAP', 'spot price'"],
  "usesSpotPrice": boolean — true if ANY spot price (AMM slot0, reserve ratio, current price) is used without TWAP,
  "usesTwap": boolean — true if TWAP (Time-Weighted Average Price) or multi-block oracle is implemented,
  "usesChainlink": boolean — true if Chainlink AggregatorV3Interface or latestRoundData() is present,
  "flashLoanRisk": "critical" | "high" | "medium" | "low" | "none",
  "flashLoanScenario": "Narrative paragraph: what specifically happens if Token X price drops 90% in 1 block via flash loan. Which function gets called, which condition is bypassed, what assets are drained. Be specific to THIS contract.",
  "vulnerableFunctions": ["list of specific function names that use spot prices or are exploitable via flash loan"],
  "recommendations": [
    "Use Chainlink price feeds with freshness checks (heartbeat < 1 hour)",
    "Implement TWAP over minimum 30-minute window",
    "Add circuit breaker: revert if price deviates > X% from last block",
    ... specific to this contract
  ]
}

Flash loan risk scoring:
- critical: contract uses DEX spot price for critical pricing (minting, liquidation, collateral valuation) without any TWAP or multi-oracle
- high: spot price used for non-critical paths, or TWAP window < 15 minutes
- medium: Chainlink used but no freshness check or single oracle (no fallback)
- low: TWAP with > 30 min window, or Chainlink with staleness check
- none: no price oracle dependency detected

Respond ONLY with the JSON object. No markdown, no explanation.`;

const EMPTY_RESULT: OracleAnalysis = {
  oraclesDetected: [],
  usesSpotPrice: false,
  usesTwap: false,
  usesChainlink: false,
  flashLoanRisk: "none",
  flashLoanScenario: "No price oracle dependencies detected in this contract.",
  vulnerableFunctions: [],
  recommendations: [],
};

export async function analyzeOracles(scanData: {
  address: string;
  slither_raw: unknown;
  high_risk_snippets: unknown[];
}): Promise<OracleAnalysis> {
  logger.info({ address: scanData.address }, "Running oracle attack simulation");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 2048,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Analyze for oracle vulnerabilities and flash loan attack surface:\n\n${JSON.stringify(scanData, null, 2)}`,
      },
    ],
  });

  const block = message.content[0];
  if (!block || block.type !== "text") {
    logger.warn({ address: scanData.address }, "Oracle audit returned unexpected format");
    return EMPTY_RESULT;
  }

  try {
    const text = block.text.trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
    const parsed = JSON.parse(text) as OracleAnalysis;
    logger.info(
      { address: scanData.address, flashLoanRisk: parsed.flashLoanRisk },
      "Oracle analysis complete"
    );
    return parsed;
  } catch {
    logger.warn({ address: scanData.address }, "Failed to parse oracle analysis JSON");
    return EMPTY_RESULT;
  }
}
