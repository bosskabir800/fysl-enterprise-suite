import type { OracleAnalysis } from "./oracleAuditService.js";

export interface TrustScoreInput {
  poc: boolean;
  pocVerified: boolean | null;
  formalSpecs: boolean;
  fuzzingPassed: boolean | null;
  micaReport: boolean;
  monitoringBot: boolean;
  oracleAnalysis: OracleAnalysis | null;
  quantumScore: number | null;
  highFindingCount: number;
}

export interface TrustScoreBreakdown {
  total: number;
  components: {
    base: number;
    exploit_poc: number;
    poc_verified: number;
    formal_proofs: number;
    fuzzing_passed: number;
    mica_compliance: number;
    runtime_monitoring: number;
    oracle_analysis: number;
    pqc_compliance: number;
  };
}

export function computeTrustScore(input: TrustScoreInput): TrustScoreBreakdown {
  const components = {
    base: 10,                                                          // always: scan completed
    exploit_poc:        input.poc ? 10 : 0,                           // PoC generated
    poc_verified:       input.pocVerified === true ? 10 : 0,          // forge test PASSED
    formal_proofs:      input.formalSpecs ? 10 : 0,                   // CVL specs generated
    fuzzing_passed:     input.fuzzingPassed === true ? 15 : 0,        // 10,000-run fuzz survived
    mica_compliance:    input.micaReport ? 10 : 0,                    // MiCA report generated
    runtime_monitoring: input.monitoringBot ? 10 : 0,                 // Forta bot generated
    oracle_analysis:    input.oracleAnalysis ? 10 : 0,                // oracle audit run
    pqc_compliance:
      input.quantumScore !== null
        ? input.quantumScore >= 75 ? 15 : input.quantumScore >= 50 ? 8 : 3
        : 0,
  };
  // Max possible: 10+10+10+10+15+10+10+10+15 = 100

  const total = Math.min(
    100,
    Object.values(components).reduce((a, b) => a + b, 0)
  );

  return { total, components };
}
