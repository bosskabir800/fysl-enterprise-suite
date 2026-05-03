import { anthropic } from "@workspace/integrations-anthropic-ai";
import { logger } from "../lib/logger.js";

export interface Invariant {
  name: string;
  description: string;
  type: "erc-7265" | "rate-limit" | "supply-cap" | "access-control" | "tvl-guard" | "custom";
  severity: "critical" | "high" | "medium" | "info";
  cvl?: string;
  ai_verified?: boolean;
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
      "description": "must-always-be-true statement",
      "type": "erc-7265" | "rate-limit" | "supply-cap" | "access-control" | "tvl-guard" | "custom",
      "severity": "critical" | "high" | "medium" | "info",
      "cvl": "Certora CVL rule for this invariant (3-8 lines)",
      "ai_verified": boolean — set true if this property provably holds based on the source code analysis (e.g., it is enforced by a require or modifier), false if it SHOULD hold but you cannot verify it holds from code alone
    }
  ],
  "formal_specs": "complete .spec CVL file"
}

CVL format per invariant's cvl field:
invariant <InvariantName>(env e)
    <condition>
    { preserved by { <function>: { <precondition>; } } }

The formal_specs field must be a complete compilable .spec file:
- methods { } block declaring contract functions
- ghost variables if needed
- All invariant rules
- At least one rule { } per invariant as a check
- Summary comment listing all verified properties

For "ai_verified":
- true = the code actively enforces this via require/modifier/check
- false = the invariant should hold but relies on external assumptions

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
  logger.info({ address: scanData.address }, "Analyzing invariants + CVL + AI property simulation");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Analyze for invariants, generate CVL specs, and verify each invariant:\n\n${JSON.stringify(scanData, null, 2)}`,
      },
    ],
  });

  const block = message.content[0];
  if (!block || block.type !== "text") {
    logger.warn({ address: scanData.address }, "Invariants returned unexpected format");
    return EMPTY_RESULT;
  }

  try {
    const text = block.text.trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
    const parsed = JSON.parse(text) as InvariantsResult;
    logger.info({ address: scanData.address, count: parsed.invariants?.length ?? 0 }, "Invariants + CVL generated");
    return parsed;
  } catch {
    logger.warn({ address: scanData.address }, "Failed to parse invariants JSON");
    return EMPTY_RESULT;
  }
}
