// Engine 20 — saved Strategy 1 backtest runs, read only (docs/engines/ENGINE20.md). Feeds the chart's BACKTEST tab.
//   GET /api/v1/engine20/backtest/runs              newest first: id, date, window, headline per trade rule
//   GET /api/v1/engine20/backtest/runs/:runId       one run: summary, trades, zone visits, limits, versions
//   Every run carries validity {status: VALID | NOT_VERIFIED | INVALID, reason} from data/engine20/run-validity.json (Gate 0).
//   GET /api/v1/engine20/backtest/zones             the owner's zones as they were on each day (same history the job uses)
// Files are written only by jobs/engine20Backtest.js on the server disk. Nothing here runs a backtest or trades.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RUN_ID = /^E20R-[0-9A-Za-z-]{1,80}$/;
export const engine20RunsDir = (env = process.env) => String(env.ENGINE20_RUNS_DIR || "/var/data/replay/engine20/runs");

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ZONES_HISTORY_FILE = path.join(HERE, "..", "data", "engine3", "backtest", "zones-history-20261220.json");
const DAY = 86400e3;
/**
 * Zones history -> versions with the time each one was in effect, the same rule the job uses (zonesAtFactory):
 * a version counts from the first session open (22:00 UTC) at or after it was committed, until the next version does.
 * Zones with low/high written the wrong way round are put in order. Read only.
 */
export function zoneVersionsInEffect(history = []) {
  const v = history.map((x) => ({ sha: x.sha, committed: x.committed, ms: Date.parse(x.committed),
    zones: (x.zones ?? []).filter((z) => Number.isFinite(z.low) && Number.isFinite(z.high))
      .map((z) => ({ low: Math.min(z.low, z.high), high: Math.max(z.low, z.high) })) }))
    .filter((x) => Number.isFinite(x.ms)).sort((a, b) => a.ms - b.ms);
  const openAtOrAfter = (ms) => { const d = new Date(ms); let so = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 22); if (so < ms) so += DAY; return so; };
  const out = v.map((x) => ({ sha: x.sha, committed: x.committed, fromMs: openAtOrAfter(x.ms), zones: x.zones }));
  // two commits before the same session open: only the later one was ever used
  const kept = out.filter((x, i) => i === out.length - 1 || out[i + 1].fromMs !== x.fromMs);
  return kept.map((x, i) => ({ ...x, toMs: kept[i + 1]?.fromMs ?? null }));
}

export const RUN_VALIDITY_FILE = path.join(HERE, "..", "data", "engine20", "run-validity.json");
/** Gate 0 (Dec 21): every run carries a validity status. Runs not listed get the default (NOT_VERIFIED until the gates pass). */
export function runValidity(runId, doc) {
  const d = doc && typeof doc === "object" ? doc : {};
  return d.runs?.[runId] ?? d.default ?? { status: "NOT_VERIFIED", reason: "No validity file." };
}
const readValidity = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

export function makeEngine20BacktestRouter({ env = process.env, zonesFile = ZONES_HISTORY_FILE, validityFile = RUN_VALIDITY_FILE } = {}) {
  const r = express.Router();
  r.get("/engine20/backtest/runs", (_req, res) => {
    try {
      const f = path.join(engine20RunsDir(env), "index.json");
      const idx = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { runs: [] };
      const v = readValidity(validityFile);
      res.set("Cache-Control", "no-store").json({ ok: true, runs: (idx.runs ?? []).map((x) => ({ ...x, validity: runValidity(x.runId, v) })) });
    } catch (e) {
      res.status(500).json({ ok: false, error: "ENGINE20_INDEX_UNREADABLE", detail: String(e?.message || e).slice(0, 200) });
    }
  });
  r.get("/engine20/backtest/runs/:runId", (req, res) => {
    const id = String(req.params.runId || "");
    if (!RUN_ID.test(id)) return res.status(400).json({ ok: false, error: "BAD_RUN_ID" });
    const f = path.join(engine20RunsDir(env), `${id}.json`);
    if (!fs.existsSync(f)) return res.status(404).json({ ok: false, error: "RUN_NOT_FOUND" });
    try {
      const validity = JSON.stringify(runValidity(id, readValidity(validityFile)));
      res.set("Cache-Control", "no-store").type("application/json").send(`{"ok":true,"validity":${validity},"run":${fs.readFileSync(f, "utf8")}}`);
    } catch (e) {
      res.status(500).json({ ok: false, error: "RUN_UNREADABLE", detail: String(e?.message || e).slice(0, 200) });
    }
  });
  r.get("/engine20/backtest/zones", (_req, res) => {
    try {
      const versions = zoneVersionsInEffect(JSON.parse(fs.readFileSync(zonesFile, "utf8")).versions ?? []);
      res.set("Cache-Control", "public, max-age=300").json({ ok: true, priceBasis: "RAW_CONTRACT", versions });
    } catch (e) {
      res.status(500).json({ ok: false, error: "ZONES_HISTORY_UNREADABLE", detail: String(e?.message || e).slice(0, 200) });
    }
  });
  return r;
}
