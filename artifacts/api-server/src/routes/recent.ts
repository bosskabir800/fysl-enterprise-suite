import { Router, type IRouter, type Request, type Response } from "express";
import { db } from "@workspace/db";
import { scansTable } from "@workspace/db";
import { desc, sql } from "drizzle-orm";

const router: IRouter = Router();

// GET /recent?limit=5
router.get("/recent", async (req: Request, res: Response) => {
  const log = req.log;

  const rawLimit = req.query["limit"];
  const limit = Math.min(
    20,
    Math.max(1, rawLimit ? parseInt(String(rawLimit), 10) || 5 : 5)
  );

  try {
    const rows = await db
      .select({
        id: scansTable.id,
        address: scansTable.address,
        network: scansTable.network,
        implementation: scansTable.implementation,
        high_finding_count: sql<number>`
          COALESCE(
            (SELECT COUNT(*)::int FROM jsonb_array_elements(${scansTable.slither_results}->'results'->'detectors') AS d
             WHERE d->>'impact' = 'High'),
            0
          )`.as("high_finding_count"),
        medium_finding_count: sql<number>`
          COALESCE(
            (SELECT COUNT(*)::int FROM jsonb_array_elements(${scansTable.slither_results}->'results'->'detectors') AS d
             WHERE d->>'impact' = 'Medium'),
            0
          )`.as("medium_finding_count"),
        snippet_count: sql<number>`jsonb_array_length(${scansTable.high_risk_snippets})`.as("snippet_count"),
        created_at: scansTable.created_at,
      })
      .from(scansTable)
      .orderBy(desc(scansTable.created_at))
      .limit(limit);

    res.json(
      rows.map((r) => ({
        ...r,
        created_at: r.created_at.toISOString(),
      }))
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error({ err }, "Failed to fetch recent scans");
    res.status(500).json({ error: message });
  }
});

export default router;
