import { Router, type IRouter, type Request, type Response } from "express";
import { resolveImplementation } from "../lib/implementationResolver.js";
import { fetchSource, cleanupTmpDir } from "../lib/sourceFetcher.js";
import { runSlither, filterDetectors } from "../lib/slitherRunner.js";
import { extractHighRiskSnippets } from "../lib/snippetExtractor.js";
import { generateAuditReport, type ScanResults } from "../services/reportService.js";
import { getChainConfig, isValidNetwork, type SupportedNetwork } from "../lib/chainConfig.js";
import { db } from "@workspace/db";
import { scansTable } from "@workspace/db";
import { eq, and, gte, desc } from "drizzle-orm";

const router: IRouter = Router();

const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

router.post("/scan", async (req: Request, res: Response) => {
  const log = req.log;
  const { address, network: rawNetwork } = req.body as { address?: string; network?: string };

  if (!address || typeof address !== "string" || !ETH_ADDRESS_RE.test(address.trim())) {
    res.status(400).json({
      error: "Invalid Ethereum address. Must be a 0x-prefixed 40-hex-character string.",
    });
    return;
  }

  const network: SupportedNetwork = (rawNetwork && isValidNetwork(rawNetwork))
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
      log.info({ address: normalizedAddress, id: cached.id }, "Returning cached scan result");
      res.json({
        address: cached.address,
        implementation: cached.implementation,
        network: cached.network,
        cached: true,
        quantum_score: cached.quantum_score ?? null,
        slither_raw: cached.slither_results,
        high_risk_snippets: cached.high_risk_snippets,
        security_report: cached.security_report,
        created_at: cached.created_at.toISOString(),
      });
      return;
    }
  } catch (dbErr) {
    log.warn({ err: dbErr }, "DB cache lookup failed, proceeding with live scan");
  }

  // Get chain config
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
    // 1. Resolve proxy → implementation (chain-aware RPC)
    const implementation = await resolveImplementation(normalizedAddress, chainCfg.rpcUrl);
    log.info({ implementation }, "Implementation resolved");

    // 2. Fetch source (chain-aware chainId)
    const { tmpDir: dir } = await fetchSource(implementation, chainCfg.chainId);
    tmpDir = dir;
    log.info({ tmpDir }, "Source fetched");

    // 3. Run Slither
    const slitherRaw = await runSlither(tmpDir);
    log.info("Slither analysis complete");

    // 4. Filter to High/Medium only
    const filteredSlither = filterDetectors(slitherRaw);

    // 5. Extract high-risk snippets
    const highRiskSnippets = await extractHighRiskSnippets(tmpDir);
    log.info({ count: highRiskSnippets.length }, "Extracted high-risk snippets");

    // 6. Clean up temp dir
    await cleanupTmpDir(tmpDir);
    tmpDir = null;

    const scanResults: ScanResults = {
      address: normalizedAddress,
      implementation,
      network,
      slither_raw: filteredSlither,
      high_risk_snippets: highRiskSnippets,
    };

    // 7. Generate AI audit report with PQC scoring
    let securityReport: string;
    let quantumScore: number | null = null;
    try {
      const auditResult = await generateAuditReport(scanResults);
      securityReport = auditResult.report;
      quantumScore = auditResult.quantum_score;
      log.info({ address: normalizedAddress, quantum_score: quantumScore }, "AI audit report generated");
    } catch (aiErr) {
      const aiMessage = aiErr instanceof Error ? aiErr.message : String(aiErr);
      log.warn({ err: aiErr }, "AI report generation failed, returning raw scan data");
      securityReport =
        `> **Note:** The AI-generated security report was skipped due to an error: ${aiMessage}\n\n` +
        `Raw scan data is available in the \`slither_raw\` and \`high_risk_snippets\` fields above.`;
    }

    // 8. Persist to DB (fail-open)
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
          quantum_score: quantumScore,
        })
        .returning({ id: scansTable.id, created_at: scansTable.created_at });
      log.info({ id: inserted.id }, "Scan persisted to database");
      createdAt = inserted.created_at;
    } catch (dbErr) {
      log.warn({ err: dbErr }, "Failed to persist scan to database");
    }

    res.json({
      ...scanResults,
      cached: false,
      quantum_score: quantumScore,
      security_report: securityReport,
      created_at: createdAt.toISOString(),
    });
  } catch (err) {
    if (tmpDir) {
      await cleanupTmpDir(tmpDir).catch(() => undefined);
    }
    const message = err instanceof Error ? err.message : String(err);
    log.error({ err, address: normalizedAddress }, "Scan failed");

    if (message.includes("No verified source") || message.includes("Etherscan returned no verified source")) {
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
