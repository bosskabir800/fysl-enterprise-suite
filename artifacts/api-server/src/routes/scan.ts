import { Router, type IRouter, type Request, type Response } from "express";
import { resolveImplementation } from "../lib/implementationResolver.js";
import { fetchSource, cleanupTmpDir } from "../lib/sourceFetcher.js";
import { runSlither, filterDetectors } from "../lib/slitherRunner.js";
import { extractHighRiskSnippets } from "../lib/snippetExtractor.js";
import { generateAuditReport, type ScanResults } from "../services/reportService.js";

const router: IRouter = Router();

const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

router.post("/scan", async (req: Request, res: Response) => {
  const log = req.log;
  const { address } = req.body as { address?: string };

  if (!address || typeof address !== "string" || !ETH_ADDRESS_RE.test(address.trim())) {
    res.status(400).json({
      error: "Invalid Ethereum address. Must be a 0x-prefixed 40-hex-character string.",
    });
    return;
  }

  const normalizedAddress = address.trim().toLowerCase();
  log.info({ address: normalizedAddress }, "Starting scan");

  let tmpDir: string | null = null;

  try {
    // 1. Resolve proxy → implementation
    const implementation = await resolveImplementation(normalizedAddress);
    log.info({ implementation }, "Implementation resolved");

    // 2. Fetch source into temp dir
    const { tmpDir: dir } = await fetchSource(implementation);
    tmpDir = dir;
    log.info({ tmpDir }, "Source fetched");

    // 3. Run Slither
    const slitherRaw = await runSlither(tmpDir);
    log.info("Slither analysis complete");

    // 4. Filter to High/Medium only
    const filteredSlither = filterDetectors(slitherRaw);

    // 5. Extract high-risk snippets
    const highRiskSnippets = await extractHighRiskSnippets(tmpDir);

    // 6. Clean up temp dir
    await cleanupTmpDir(tmpDir);
    tmpDir = null;

    const scanResults: ScanResults = {
      address: normalizedAddress,
      implementation,
      network: "ethereum-mainnet",
      slither_raw: filteredSlither,
      high_risk_snippets: highRiskSnippets,
    };

    // 7. Generate AI audit report — resilient: never block the response if AI fails
    let securityReport: string;
    try {
      securityReport = await generateAuditReport(scanResults);
    } catch (aiErr) {
      const aiMessage = aiErr instanceof Error ? aiErr.message : String(aiErr);
      log.warn({ err: aiErr }, "AI report generation failed, returning raw scan data");
      securityReport =
        `> **Note:** The AI-generated security report was skipped due to an error: ${aiMessage}\n\n` +
        `Raw scan data is available in the \`slither_raw\` and \`high_risk_snippets\` fields above.`;
    }

    res.json({
      ...scanResults,
      security_report: securityReport,
    });
  } catch (err) {
    // Always clean up on error
    if (tmpDir) {
      await cleanupTmpDir(tmpDir).catch(() => undefined);
    }

    const message = err instanceof Error ? err.message : String(err);
    log.error({ err, address: normalizedAddress }, "Scan failed");

    if (
      message.includes("No verified source") ||
      message.includes("Etherscan returned no verified source")
    ) {
      res.status(404).json({ error: message });
      return;
    }
    if (
      message.includes("ETHERSCAN_API_KEY") ||
      message.includes("RPC_URL")
    ) {
      res.status(503).json({ error: "Server misconfiguration: " + message });
      return;
    }

    res.status(500).json({ error: message });
  }
});

export default router;
