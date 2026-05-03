import { Router, type IRouter, type Request, type Response } from "express";
import { resolveImplementation } from "../lib/implementationResolver.js";
import { fetchSource, cleanupTmpDir } from "../lib/sourceFetcher.js";
import { runSlither, filterDetectors } from "../lib/slitherRunner.js";
import { extractHighRiskSnippets } from "../lib/snippetExtractor.js";
import { generateAuditReport, type ScanResults } from "../services/reportService.js";
import { generateExploitPoC } from "../services/exploitService.js";
import { analyzeInvariants, type InvariantsResult } from "../services/invariantsService.js";
import { getChainConfig, isValidNetwork, type SupportedNetwork } from "../lib/chainConfig.js";
import { db } from "@workspace/db";
import { scansTable } from "@workspace/db";
import { eq, and, gte, desc } from "drizzle-orm";

const router: IRouter = Router();

const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

router.post("/scan", async (req: Request, res: Response) => {
  const log = req.log;
  const { address, network: rawNetwork } = req.body as { address?: string; network?: string };

  if (!address || typeof address !== "string" || !ETH_ADDRESS_RE.test(address.trim())) {
    res.status(400).json({
      error: "Invalid Ethereum address. Must be a 0x-prefixed 40-hex-character string.",
    });
    return;
  }

  const network: SupportedNetwork = rawNetwork && isValidNetwork(rawNetwork)
    ? rawNetwork
    : "ethereum-mainnet";

  const normalizedAddress = address.trim().toLowerCase();
  log.info({ address: normalizedAddress, network }, "Starting scan");

  // --- Cache lookup (fail-open) ---
  try {
    const cutoff = new Date(Date.now() - CACHE_TTL_MS);
    const [cached] = await db
      .select()
      .from(scansTable)
      .where(
        and(
          eq(scansTable.address, normalizedAddress),
          eq(scansTable.network, network),
          gte(scansTable.created_at, cutoff)
        )
      )
      .orderBy(desc(scansTable.created_at))
      .limit(1);

    if (cached) {
      log.info({ address: normalizedAddress, id: cached.id }, "Returning cached result");
      let invariantsResult: InvariantsResult | null = null;
      if (cached.invariants) {
        try { invariantsResult = JSON.parse(cached.invariants) as InvariantsResult; } catch { /* ignore */ }
      }
      res.json({
        address: cached.address,
        implementation: cached.implementation,
        network: cached.network,
        cached: true,
        quantum_score: cached.quantum_score ?? null,
        slither_raw: cached.slither_results,
        high_risk_snippets: cached.high_risk_snippets,
        security_report: cached.security_report,
        exploit_poc: cached.exploit_poc ?? null,
        invariants_result: invariantsResult,
        created_at: cached.created_at.toISOString(),
      });
      return;
    }
  } catch (dbErr) {
    log.warn({ err: dbErr }, "DB cache lookup failed, proceeding with live scan");
  }

  let chainCfg: ReturnType<typeof getChainConfig>;
  try {
    chainCfg = getChainConfig(network);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(503).json({ error: "Server misconfiguration: " + message });
    return;
  }

  let tmpDir: string | null = null;

  try {
    // 1. Resolve proxy → implementation
    const implementation = await resolveImplementation(normalizedAddress, chainCfg.rpcUrl);
    log.info({ implementation }, "Implementation resolved");

    // 2. Fetch source
    const { tmpDir: dir } = await fetchSource(implementation, chainCfg.chainId);
    tmpDir = dir;

    // 3. Slither
    const slitherRaw = await runSlither(tmpDir);
    const filteredSlither = filterDetectors(slitherRaw);

    // 4. High-risk snippets
    const highRiskSnippets = await extractHighRiskSnippets(tmpDir);
    log.info({ count: highRiskSnippets.length }, "Extracted high-risk snippets");

    await cleanupTmpDir(tmpDir);
    tmpDir = null;

    // Identify High-severity Slither findings for PoC
    const highFindings = (filteredSlither as { results?: { detectors?: unknown[] } })
      ?.results?.detectors
      ?.filter((d: unknown) => (d as { impact?: string }).impact === "High") ?? [];

    const scanResults: ScanResults = {
      address: normalizedAddress,
      implementation,
      network,
      slither_raw: filteredSlither,
      high_risk_snippets: highRiskSnippets,
    };

    // 5. Run all three AI services in parallel
    const [auditResult, exploitPoc, invariantsResult] = await Promise.allSettled([
      generateAuditReport(scanResults),
      generateExploitPoC({
        address: normalizedAddress,
        implementation,
        network,
        highFindings,
        highRiskSnippets,
      }),
      analyzeInvariants({
        address: normalizedAddress,
        slither_raw: filteredSlither,
        high_risk_snippets: highRiskSnippets,
      }),
    ]);

    // Unwrap results with fallbacks
    const { report: securityReport, quantum_score: quantumScore } =
      auditResult.status === "fulfilled"
        ? auditResult.value
        : { report: "> AI report generation failed.", quantum_score: 50 };

    if (auditResult.status === "rejected") {
      log.warn({ err: auditResult.reason }, "AI audit report failed");
    }

    const poc =
      exploitPoc.status === "fulfilled" ? exploitPoc.value : null;
    if (exploitPoc.status === "rejected") {
      log.warn({ err: exploitPoc.reason }, "Exploit PoC generation failed");
    }

    const invariants =
      invariantsResult.status === "fulfilled" ? invariantsResult.value : null;
    if (invariantsResult.status === "rejected") {
      log.warn({ err: invariantsResult.reason }, "Invariants analysis failed");
    }

    // 6. Persist to DB (fail-open)
    let createdAt = new Date();
    try {
      const [inserted] = await db
        .insert(scansTable)
        .values({
          address: normalizedAddress,
          network,
          implementation,
          slither_results: filteredSlither as object,
          high_risk_snippets: highRiskSnippets as object[],
          security_report: securityReport,
          quantum_score: quantumScore ?? null,
          exploit_poc: poc ?? null,
          invariants: invariants ? JSON.stringify(invariants) : null,
        })
        .returning({ id: scansTable.id, created_at: scansTable.created_at });
      log.info({ id: inserted.id }, "Scan persisted to database");
      createdAt = inserted.created_at;
    } catch (dbErr) {
      log.warn({ err: dbErr }, "Failed to persist scan to database");
    }

    res.json({
      address: normalizedAddress,
      implementation,
      network,
      cached: false,
      quantum_score: quantumScore ?? null,
      slither_raw: filteredSlither,
      high_risk_snippets: highRiskSnippets,
      security_report: securityReport,
      exploit_poc: poc ?? null,
      invariants_result: invariants ?? null,
      created_at: createdAt.toISOString(),
    });
  } catch (err) {
    if (tmpDir) await cleanupTmpDir(tmpDir).catch(() => undefined);
    const message = err instanceof Error ? err.message : String(err);
    log.error({ err, address: normalizedAddress }, "Scan failed");

    if (
      message.includes("No verified source") ||
      message.includes("Etherscan returned no verified source")
    ) {
      res.status(404).json({ error: message });
      return;
    }
    if (message.includes("ETHERSCAN_API_KEY") || message.includes("RPC_URL")) {
      res.status(503).json({ error: "Server misconfiguration: " + message });
      return;
    }
    res.status(500).json({ error: message });
  }
});

export default router;
