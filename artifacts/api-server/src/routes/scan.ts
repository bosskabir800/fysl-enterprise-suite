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
import { runFuzzing, type FuzzingResult } from "../services/fuzzingRunner.js";
import { computeTrustScore } from "../services/trustScoreService.js";
import { extractStorageLayout, compareLayouts, type StorageCollisionReport } from "../services/storageService.js";
import { analyzeZkPatterns, type ZkDetectionResult } from "../services/zkDetectorService.js";
import { generateCertificate, type CertificateMetadata } from "../services/certificateService.js";
import { getChainConfig, isValidNetwork, type SupportedNetwork } from "../lib/chainConfig.js";
import { db } from "@workspace/db";
import { scansTable } from "@workspace/db";
import { eq, and, gte, desc, lt } from "drizzle-orm";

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
    return createHash("sha256").update(json.result ?? "0x").digest("hex");
  } catch { return null; }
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
  log.info({ address: normalizedAddress, network }, "Starting SENTINEL scan");

  // --- Cache lookup ---
  try {
    const cutoff = new Date(Date.now() - CACHE_TTL_MS);
    const [cached] = await db.select().from(scansTable)
      .where(and(eq(scansTable.address, normalizedAddress), eq(scansTable.network, network), gte(scansTable.created_at, cutoff)))
      .orderBy(desc(scansTable.created_at)).limit(1);

    if (cached) {
      log.info({ id: cached.id }, "Returning cached result");
      const parse = <T>(s: string | null): T | null => { try { return s ? JSON.parse(s) as T : null; } catch { return null; } };
      res.json({
        address: cached.address, implementation: cached.implementation, network: cached.network,
        cached: true, quantum_score: cached.quantum_score ?? null,
        trust_score: cached.trust_score ?? null, code_hash: cached.code_hash ?? null,
        slither_raw: cached.slither_results, high_risk_snippets: cached.high_risk_snippets,
        security_report: cached.security_report, exploit_poc: cached.exploit_poc ?? null,
        poc_verified: cached.poc_verified ?? null,
        invariants_result: parse<InvariantsResult>(cached.invariants),
        fuzzing_result: parse<FuzzingResult>(cached.fuzzing_result),
        oracle_analysis: parse(cached.oracle_analysis),
        mica_report: cached.mica_report ?? null,
        monitoring_bot_code: cached.monitoring_bot_code ?? null,
        storage_collision_report: parse<StorageCollisionReport>(cached.storage_collision_report),
        zk_assessment: cached.zk_assessment ?? null,
        zk_keywords: cached.zk_keywords ? JSON.parse(cached.zk_keywords) as string[] : null,
        certificate_metadata: parse<CertificateMetadata>(cached.certificate_metadata),
        created_at: cached.created_at.toISOString(),
      });
      return;
    }
  } catch (dbErr) { log.warn({ err: dbErr }, "DB cache lookup failed"); }

  let chainCfg: ReturnType<typeof getChainConfig>;
  try { chainCfg = getChainConfig(network); }
  catch (err) { res.status(503).json({ error: "Server misconfiguration: " + String(err) }); return; }

  let tmpDir: string | null = null;
  try {
    const implementation = await resolveImplementation(normalizedAddress, chainCfg.rpcUrl);
    const { tmpDir: dir } = await fetchSource(implementation, chainCfg.chainId);
    tmpDir = dir;

    // --- Phase 1: Everything that needs tmpDir, in parallel ---
    const [slitherRaw, highRiskSnippets, storageLayout, zkResult] = await Promise.all([
      runSlither(tmpDir).then(filterDetectors),
      extractHighRiskSnippets(tmpDir),
      extractStorageLayout(tmpDir).catch(() => null),
      analyzeZkPatterns(tmpDir).catch((): ZkDetectionResult => ({ hasZkPatterns: false, detectedKeywords: [], affectedFiles: [], assessment: null })),
    ]);
    log.info({ snippets: highRiskSnippets.length, zkFound: zkResult.hasZkPatterns }, "Phase 1 complete");

    const codeHash = await getBytecodeHash(implementation, chainCfg.rpcUrl);

    await cleanupTmpDir(tmpDir);
    tmpDir = null;

    // --- Storage comparison ---
    let storageCollisionReport: StorageCollisionReport | null = null;
    if (storageLayout) {
      try {
        const [prevScan] = await db.select({ storage_layout: scansTable.storage_layout, implementation: scansTable.implementation })
          .from(scansTable)
          .where(and(eq(scansTable.address, normalizedAddress), eq(scansTable.network, network), lt(scansTable.created_at, new Date())))
          .orderBy(desc(scansTable.created_at)).limit(1);

        if (prevScan?.storage_layout) {
          const prevLayout = JSON.parse(prevScan.storage_layout) as typeof storageLayout;
          if (prevScan.implementation.toLowerCase() !== implementation.toLowerCase()) {
            storageCollisionReport = compareLayouts(storageLayout, prevLayout);
            log.info({ hasCollisions: storageCollisionReport.hasCollisions }, "Storage layout comparison complete");
          }
        }
      } catch (storageErr) { log.warn({ err: storageErr }, "Storage comparison failed"); }
    }

    const highFindings = (slitherRaw as { results?: { detectors?: unknown[] } })
      ?.results?.detectors?.filter((d: unknown) => (d as { impact?: string }).impact === "High") ?? [];

    const scanResults: ScanResults = {
      address: normalizedAddress, implementation, network,
      slither_raw: slitherRaw, high_risk_snippets: highRiskSnippets,
    };

    // --- Phase 2: All AI services in parallel ---
    const [auditSettled, exploitSettled, invariantsSettled, micaSettled, monitoringSettled, oracleSettled] =
      await Promise.allSettled([
        generateAuditReport(scanResults),
        generateExploitPoC({ address: normalizedAddress, implementation, network, highFindings, highRiskSnippets }),
        analyzeInvariants({ address: normalizedAddress, slither_raw: slitherRaw, high_risk_snippets: highRiskSnippets }),
        generateMicaReport({ address: normalizedAddress, network, implementation, slither_raw: slitherRaw, high_risk_snippets: highRiskSnippets, security_report: "" }),
        generateMonitoringBot({ address: normalizedAddress, network, highFindings, highRiskSnippets, exploitPoc: null }),
        analyzeOracles({ address: normalizedAddress, slither_raw: slitherRaw, high_risk_snippets: highRiskSnippets }),
      ]);

    const { report: securityReport, quantum_score: quantumScore } =
      auditSettled.status === "fulfilled" ? auditSettled.value : { report: "> Audit generation failed.", quantum_score: 50 };
    const poc = exploitSettled.status === "fulfilled" ? exploitSettled.value : null;
    const invariants = invariantsSettled.status === "fulfilled" ? invariantsSettled.value : null;
    const micaReport = micaSettled.status === "fulfilled" ? micaSettled.value : null;
    const monitoringBot = monitoringSettled.status === "fulfilled" ? monitoringSettled.value : null;
    const oracleAnalysis = oracleSettled.status === "fulfilled" ? oracleSettled.value : null;

    [auditSettled, exploitSettled, invariantsSettled, micaSettled, monitoringSettled, oracleSettled]
      .forEach((s, i) => { if (s.status === "rejected") log.warn({ err: s.reason, service: i }, "AI service failed"); });

    // --- Phase 3: Forge verification + Fuzzing (parallel) ---
    const [pocVerified, fuzzingResult] = await Promise.all([
      poc
        ? verifyExploitPoC(poc, chainCfg.rpcUrl).then(r => r.verified).catch(() => null as boolean | null)
        : Promise.resolve(null as boolean | null),
      runFuzzing(normalizedAddress, chainCfg.rpcUrl, invariants, highRiskSnippets).catch(
        (): FuzzingResult => ({ ran: false, passed: null, runs: 0, failedInvariant: null, counterexample: null, revertReason: null, rawOutput: "", error: "Fuzzing crashed" })
      ),
    ]);

    log.info({ pocVerified, fuzzingRan: fuzzingResult.ran, fuzzingPassed: fuzzingResult.passed }, "Phase 3 complete");

    // --- Trust Score & Certificate ---
    const detectors = (slitherRaw as { results?: { detectors?: unknown[] } })?.results?.detectors ?? [];
    const mediumFindings = detectors.filter((d: unknown) => (d as { impact?: string }).impact === "Medium").length;

    const { total: trustScore } = computeTrustScore({
      poc: !!poc, pocVerified, formalSpecs: !!invariants?.formal_specs,
      fuzzingPassed: fuzzingResult.ran ? fuzzingResult.passed : null,
      micaReport: !!micaReport, monitoringBot: !!monitoringBot,
      oracleAnalysis, quantumScore: quantumScore ?? null,
      highFindingCount: highFindings.length,
    });

    const now = new Date();
    const certificate = generateCertificate({
      address: normalizedAddress, network, implementation,
      codeHash, quantumScore: quantumScore ?? null, trustScore,
      highFindings: highFindings.length, mediumFindings,
      micaReport, pocVerified, formalSpecs: !!invariants?.formal_specs,
      auditDate: now.toISOString(),
    });

    log.info({ trustScore, zkFound: zkResult.hasZkPatterns, fuzzingPassed: fuzzingResult.passed }, "All phases complete");

    // --- Persist ---
    let createdAt = now;
    try {
      const [inserted] = await db.insert(scansTable).values({
        address: normalizedAddress, network, implementation,
        slither_results: slitherRaw as object,
        high_risk_snippets: highRiskSnippets as object[],
        security_report: securityReport,
        quantum_score: quantumScore ?? null,
        exploit_poc: poc ?? null, poc_verified: pocVerified,
        invariants: invariants ? JSON.stringify(invariants) : null,
        mica_report: micaReport ?? null,
        formal_specs: invariants?.formal_specs ?? null,
        monitoring_bot_code: monitoringBot ?? null,
        oracle_analysis: oracleAnalysis ? JSON.stringify(oracleAnalysis) : null,
        trust_score: trustScore, code_hash: codeHash,
        storage_layout: storageLayout ? JSON.stringify(storageLayout) : null,
        storage_collision_report: storageCollisionReport ? JSON.stringify(storageCollisionReport) : null,
        zk_assessment: zkResult.assessment ?? null,
        zk_keywords: zkResult.detectedKeywords.length > 0 ? JSON.stringify(zkResult.detectedKeywords) : null,
        certificate_metadata: JSON.stringify(certificate),
        fuzzing_result: JSON.stringify(fuzzingResult),
      }).returning({ id: scansTable.id, created_at: scansTable.created_at });
      log.info({ id: inserted.id }, "Scan persisted");
      createdAt = inserted.created_at;
    } catch (dbErr) { log.warn({ err: dbErr }, "Failed to persist scan"); }

    res.json({
      address: normalizedAddress, implementation, network, cached: false,
      quantum_score: quantumScore ?? null, trust_score: trustScore, code_hash: codeHash,
      slither_raw: slitherRaw, high_risk_snippets: highRiskSnippets,
      security_report: securityReport, exploit_poc: poc ?? null,
      poc_verified: pocVerified, invariants_result: invariants ?? null,
      fuzzing_result: fuzzingResult,
      oracle_analysis: oracleAnalysis ?? null, mica_report: micaReport ?? null,
      monitoring_bot_code: monitoringBot ?? null,
      storage_collision_report: storageCollisionReport,
      zk_assessment: zkResult.assessment ?? null,
      zk_keywords: zkResult.detectedKeywords.length > 0 ? zkResult.detectedKeywords : null,
      certificate_metadata: certificate,
      created_at: createdAt.toISOString(),
    });
  } catch (err) {
    if (tmpDir) await cleanupTmpDir(tmpDir).catch(() => undefined);
    const message = err instanceof Error ? err.message : String(err);
    log.error({ err, address: normalizedAddress }, "Scan failed");
    if (message.includes("No verified source") || message.includes("no verified source")) { res.status(404).json({ error: message }); return; }
    if (message.includes("ETHERSCAN_API_KEY") || message.includes("RPC_URL")) { res.status(503).json({ error: "Misconfiguration: " + message }); return; }
    res.status(500).json({ error: message });
  }
});

export default router;
