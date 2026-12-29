// GET /api/v1/engine25/distribution-history?from=ISO  — the recorded Distribution v2 card (owner Dec 29 2026).
// Display / research only.
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { readDistributionLog, recorderStatus, DISTRIBUTION_LOG_SCHEMA } from "../logic/engine25/distributionV2Log.js";

// Oct 28 - Dec 29 2026 rebuilt by the Engine 25 Manager from saved 4h snapshots (owner Dec 29 2026: "get that data
// from the last 2 months"). Live recorded rows take over from the first live row on.
const REBUILT_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "engine25-distribution-v2-rebuilt.json");
let rebuiltCache = null;
export function rebuiltRows() {
  if (rebuiltCache) return rebuiltCache;
  try { rebuiltCache = (JSON.parse(fs.readFileSync(REBUILT_FILE, "utf8")).rows || []).map((r) => ({ ...r, source: "rebuilt" })); }
  catch { rebuiltCache = []; }
  return rebuiltCache;
}
export function mergeHistory(rebuilt, live) {
  const firstLive = live.length ? live[0].t : Infinity;
  return [...rebuilt.filter((r) => r.t < firstLive), ...live.map((r) => ({ ...r, source: "live" }))];
}

const router = express.Router();
router.get("/engine25/distribution-history", (req, res) => {
  const from = req.query.from ? Date.parse(String(req.query.from)) : 0;
  if (req.query.from && !Number.isFinite(from)) return res.status(400).json({ ok: false, error: "from must be an ISO date" });
  const rows = mergeHistory(rebuiltRows(), readDistributionLog()).filter((r) => r.t >= (from || 0));
  res.set("Cache-Control", "no-store");
  return res.json({
    ok: true,
    schema: DISTRIBUTION_LOG_SCHEMA,
    authority: "DISPLAY_ONLY",
    note: "card = the DISTRIBUTION card number (4h structural selling pressure, %). source 'rebuilt' = Oct 28 - Dec 29 2026 from saved 4h snapshots (about one per hour); source 'live' = recorded every 10 minutes from the merge on.",
    recorder: recorderStatus(),
    count: rows.length,
    firstTime: rows[0] ? new Date(rows[0].t).toISOString() : null,
    lastTime: rows.length ? new Date(rows[rows.length - 1].t).toISOString() : null,
    rows,
  });
});
export default router;
