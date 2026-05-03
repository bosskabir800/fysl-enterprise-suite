import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import { resolveImplementation } from "../lib/implementationResolver.js";
import { fetchSource, cleanupTmpDir } from "../lib/sourceFetcher.js";
import { runSlither, filterDetectors } from "../lib/slitherRunner.js";
import { extractHighRiskSnippets } from "../lib/snippetExtractor.js";
import { generateAuditReport, type ScanResults } from "../services/reportService.js";
import { generateExploitPoC } from "../services/exploitService.js";
import { analyzeInvariants, type InvariantsResult } from "../services/invariantsService.js";
import { generateMicaReport } from "../services/complianceService.js";
import { generateMonitoringBot } from "../services/monitoringService.js";
import { analyzeOracles } from "../services/oracleAuditService.js";
import { verifyExploitPoC } from "../services/verificationRunner.js";
import { computeTrustScore } from "../services/trustScoreService.js";
import { getChainConfig, isValidNetwork, type SupportedNetwork } from "../lib/chainConfig.js";
import { db } from "@workspace/db";
import { scansTable } from "@workspace/db";
import { eq, and, gte, desc } from "drizzle-orm";

const router: IRouter = Router();
const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

async function getBytecodeHash(address: string, rpcUrl: string): Promise<string | null> {
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getCode", params: [address, "latest"] }),
    });
    const json = (await res.json()) as { result?: string };
    const bytecode = json.result ?? "0x";
    return createHash("sha256").update(bytecode).digest("hex");
  } catch {
    return null;
  }
}

router.post("/scan", async (req: Request, res: Response) => {
  const log = req.log;
  const { address, network: rawNetwork } = req.body as { address?: string; network?: string };

  if (!address || typeof address !== "string" || !ETH_ADDRESS_RE.test(address.trim())) {
    res.status(400).json({ error: "Invalid Ethereum address." });
    return;
  }

  const network: SupportedNetwork = rawNetwork && isValidNetwork(rawNetwork) ? rawNetwork : "ethereum-mainnet";
  const normalizedAddress = address.trim().toLowerCase();
  log.info({ address: normalizedAddress, network }, "Starting Elite 2026 scan");

  // Cache lookup
  try {
    const cutoff = new Date(Date.now() - CACHE_TTL_MS);
    const [cached] = await db
      .select()
      .from(scansTable)
      .where(and(eq(scansTable.address, normalizedAddress), eq(scansTable.network, network), gte(scansTable.created_at, cutoff)))
      .orderBy(desc(scansTable.created_at))
      .limit(1);

    if (cached) {
      log.info({ id: cached.id }, "Returning cached result");
      let invariantsResult: InvariantsResult | null = null;
      if (cached.invariants) {
        try { invariantsResult = JSON.parse(cached.invariants) as InvariantsResult; } catch { /* ignore */ }
      }
      let oracleAnalysis = null;
      if (cached.oracle_analysis) {
        try { oracleAnalysis = JSON.parse(cached.oracle_analysis); } catch { /* ignore */ }
      }
      res.json({
        address: cached.address, implementation: cached.implementation, network: cached.network,
        cached: true, quantum_score: cached.quantum_score ?? null,
        trust_score: cached.trust_score ?? null, code_hash: cached.code_hash ?? null,
        slither_raw: cached.slither_results, high_risk_snippets: cached.high_risk_snippets,
        security_report: cached.security_report, exploit_poc: cached.exploit_poc ?? null,
        poc_verified: cached.poc_verified ?? null, invariants_result: invariantsResult,
        oracle_analysis: oracleAnalysis, mica_report: cached.mica_report ?? null,
        monitoring_bot_code: cached.monitoring_bot_code ?? null,
        created_at: cached.created_at.toISOString(),
      });
      return;
    }
  } catch (dbErr) {
    log.warn({ err: dbErr }, "DB cache lookup failed");
  }

  let chainCfg: ReturnType<typeof getChainConfig>;
  try {
    chainCfg = getChainConfig(network);
  } catch (err) {
    res.status(503).json({ error: "Server misconfiguration: " + (err instanceof Error ? err.message : String(err)) });
    return;
  }

  let tmpDir: string | null = null;

  try {
    const implementation = await resolveImplementation(normalizedAddress, chainCfg.rpcUrl);
    const { tmpDir: dir } = await fetchSource(implementation, chainCfg.chainId);
    tmpDir = dir;

    const slitherRaw = await runSlither(tmpDir);
    const filteredSlither = filterDetectors(slitherRaw);
    const highRiskSnippets = await extractHighRiskSnippets(tmpDir);
    log.info({ count: highRiskSnippets.length }, "Slither + snippets complete");

    // Capture code hash before cleanup
    const codeHash = await getBytecodeHash(implementation, chainCfg.rpcUrl);

    await cleanupTmpDir(tmpDir);
    tmpDir = null;

    const highFindings = (filteredSlither as { results?: { detectors?: unknown[] } })
      ?.results?.detectors
      ?.filter((d: unknown) => (d as { impact?: string }).impact === "High") ?? [];

    const scanResults: ScanResults = {
      address: normalizedAddress, implementation, network,
      slither_raw: filteredSlither, high_risk_snippets: highRiskSnippets,
    };

    // Run all 6 AI services in parallel
    const [auditSettled, exploitSettled, invariantsSettled, micaSettled, monitoringSettled, oracleSettled] =
      await Promise.allSettled([
        generateAuditReport(scanResults),
        generateExploitPoC({ address: normalizedAddress, implementation, network, highFindings, highRiskSnippets }),
        analyzeInvariants({ address: normalizedAddress, slither_raw: filteredSlither, high_risk_snippets: highRiskSnippets }),
        generateMicaReport({ address: normalizedAddress, network, implementation, slither_raw: filteredSlither, high_risk_snippets: highRiskSnippets, security_report: "" }),
        generateMonitoringBot({ address: normalizedAddress, network, highFindings, highRiskSnippets, exploitPoc: null }),
        analyzeOracles({ address: normalizedAddress, slither_raw: filteredSlither, high_risk_snippets: highRiskSnippets }),
      ]);

    const { report: securityReport, quantum_score: quantumScore } =
      auditSettled.status === "fulfilled" ? auditSettled.value : { report: "> AI report generation failed.", quantum_score: 50 };
    if (auditSettled.status === "rejected") log.warn({ err: auditSettled.reason }, "AI audit failed");

    const poc = exploitSettled.status === "fulfilled" ? exploitSettled.value : null;
    if (exploitSettled.status === "rejected") log.warn({ err: exploitSettled.reason }, "Exploit PoC failed");

    const invariants = invariantsSettled.status === "fulfilled" ? invariantsSettled.value : null;
    if (invariantsSettled.status === "rejected") log.warn({ err: invariantsSettled.reason }, "Invariants failed");

    const micaReport = micaSettled.status === "fulfilled" ? micaSettled.value : null;
    if (micaSettled.status === "rejected") log.warn({ err: micaSettled.reason }, "MiCA failed");

    const monitoringBot = monitoringSettled.status === "fulfilled" ? monitoringSettled.value : null;
    if (monitoringSettled.status === "rejected") log.warn({ err: monitoringSettled.reason }, "Monitoring bot failed");

    const oracleAnalysis = oracleSettled.status === "fulfilled" ? oracleSettled.value : null;
    if (oracleSettled.status === "rejected") log.warn({ err: oracleSettled.reason }, "Oracle analysis failed");

    // Attempt forge verification of PoC (runs after AI services to not block them)
    let pocVerified: boolean | null = null;
    if (poc) {
      const vr = await verifyExploitPoC(poc, chainCfg.rpcUrl).catch((e) => {
        log.warn({ err: e }, "PoC verification threw");
        return { verified: null as boolean | null };
      });
      pocVerified = vr.verified;
      log.info({ pocVerified }, "PoC verification result");
    }

    // Trust Score
    const { total: trustScore } = computeTrustScore({
      poc: !!poc, pocVerified, formalSpecs: !!invariants?.formal_specs,
      micaReport: !!micaReport, monitoringBot: !!monitoringBot,
      oracleAnalysis, quantumScore: quantumScore ?? null,
      highFindingCount: highFindings.length,
    });

    log.info({ trustScore }, "Trust score computed");

    // Persist
    let createdAt = new Date();
    try {
      const [inserted] = await db.insert(scansTable).values({
        address: normalizedAddress, network, implementation,
        slither_results: filteredSlither as object,
        high_risk_snippets: highRiskSnippets as object[],
        security_report: securityReport,
        quantum_score: quantumScore ?? null,
        exploit_poc: poc ?? null,
        poc_verified: pocVerified,
        invariants: invariants ? JSON.stringify(invariants) : null,
        mica_report: micaReport ?? null,
        formal_specs: invariants?.formal_specs ?? null,
        monitoring_bot_code: monitoringBot ?? null,
        oracle_analysis: oracleAnalysis ? JSON.stringify(oracleAnalysis) : null,
        trust_score: trustScore,
        code_hash: codeHash,
      }).returning({ id: scansTable.id, created_at: scansTable.created_at });
      log.info({ id: inserted.id }, "Scan persisted");
      createdAt = inserted.created_at;
    } catch (dbErr) {
      log.warn({ err: dbErr }, "Failed to persist scan");
    }

    res.json({
      address: normalizedAddress, implementation, network, cached: false,
      quantum_score: quantumScore ?? null, trust_score: trustScore, code_hash: codeHash,
      slither_raw: filteredSlither, high_risk_snippets: highRiskSnippets,
      security_report: securityReport, exploit_poc: poc ?? null,
      poc_verified: pocVerified, invariants_result: invariants ?? null,
      oracle_analysis: oracleAnalysis ?? null, mica_report: micaReport ?? null,
      monitoring_bot_code: monitoringBot ?? null,
      created_at: createdAt.toISOString(),
    });
  } catch (err) {
    if (tmpDir) await cleanupTmpDir(tmpDir).catch(() => undefined);
    const message = err instanceof Error ? err.message : String(err);
    log.error({ err, address: normalizedAddress }, "Scan failed");
    if (message.includes("No verified source") || message.includes("no verified source")) {
      res.status(404).json({ error: message }); return;
    }
    if (message.includes("ETHERSCAN_API_KEY") || message.includes("RPC_URL")) {
      res.status(503).json({ error: "Server misconfiguration: " + message }); return;
    }
    res.status(500).json({ error: message });
  }
});

export default router;
