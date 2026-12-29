// GET /api/v1/engine25/distribution-history?from=ISO  — the recorded Distribution v2 card (owner Dec 29 2026).
// Display / research only.
import express from "express";
import { readDistributionLog, DISTRIBUTION_LOG_SCHEMA } from "../logic/engine25/distributionV2Log.js";

const router = express.Router();
router.get("/engine25/distribution-history", (req, res) => {
  const from = req.query.from ? Date.parse(String(req.query.from)) : 0;
  if (req.query.from && !Number.isFinite(from)) return res.status(400).json({ ok: false, error: "from must be an ISO date" });
  const rows = readDistributionLog({ fromMs: from || 0 });
  res.set("Cache-Control", "no-store");
  return res.json({
    ok: true,
    schema: DISTRIBUTION_LOG_SCHEMA,
    authority: "DISPLAY_ONLY",
    note: "card = the DISTRIBUTION card number (4h structural selling pressure, %). Recording started Dec 29 2026; one row per 10 minutes.",
    count: rows.length,
    firstTime: rows[0] ? new Date(rows[0].t).toISOString() : null,
    lastTime: rows.length ? new Date(rows[rows.length - 1].t).toISOString() : null,
    rows,
  });
});
export default router;
