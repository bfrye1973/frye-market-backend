// Read-only research endpoints for the shared ES bar archive.
//   GET /api/v1/es-bar-archive/index                      -> session dates per timeframe
//   GET /api/v1/es-bar-archive?tf=5m&from=YYYY-MM-DD&to=YYYY-MM-DD  (max 31 days per call)
// No writes here; the archive is written only by jobs/archiveEsBars.js.

import express from "express";
import { archiveRoot, readArchive, listArchive, ES_BAR_ARCHIVE_TIMEFRAMES } from "../logic/barArchive/esBarArchive.js";

const router = express.Router();
const DATE = /^\d{4}-\d{2}-\d{2}$/;

router.get("/es-bar-archive/index", (req, res) => {
  const root = archiveRoot();
  if (!root) return res.status(503).json({ ok: false, error: "REPLAY_DATA_DIR_NOT_SET" });
  res.json({ ok: true, symbol: "ES", researchOnly: true, dates: listArchive({ root }) });
});

router.get("/es-bar-archive", (req, res) => {
  const root = archiveRoot();
  if (!root) return res.status(503).json({ ok: false, error: "REPLAY_DATA_DIR_NOT_SET" });
  const tf = String(req.query.tf || "");
  const from = String(req.query.from || "");
  const to = String(req.query.to || from);
  if (!ES_BAR_ARCHIVE_TIMEFRAMES[tf] || !DATE.test(from) || !DATE.test(to) || to < from) {
    return res.status(400).json({ ok: false, error: "BAD_QUERY", expected: "tf=1m|5m|10m&from=YYYY-MM-DD&to=YYYY-MM-DD" });
  }
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (days > 31) return res.status(400).json({ ok: false, error: "RANGE_TOO_LARGE", maxDays: 31 });
  const bars = readArchive({ root, tf, from, to });
  res.json({ ok: true, symbol: "ES", timeframe: tf, from, to, researchOnly: true, count: bars.length, bars });
});

export default router;
