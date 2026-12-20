// Engine 20 — saved Strategy 1 backtest runs, read only (docs/engines/ENGINE20.md). Feeds the chart's BACKTEST tab.
//   GET /api/v1/engine20/backtest/runs              newest first: id, date, window, headline per trade rule
//   GET /api/v1/engine20/backtest/runs/:runId       one run: summary, trades, zone visits, limits, versions
// Files are written only by jobs/engine20Backtest.js on the server disk. Nothing here runs a backtest or trades.
import express from "express";
import fs from "node:fs";
import path from "node:path";

const RUN_ID = /^E20R-[0-9A-Za-z-]{1,80}$/;
export const engine20RunsDir = (env = process.env) => String(env.ENGINE20_RUNS_DIR || "/var/data/replay/engine20/runs");

export function makeEngine20BacktestRouter({ env = process.env } = {}) {
  const r = express.Router();
  r.get("/engine20/backtest/runs", (_req, res) => {
    try {
      const f = path.join(engine20RunsDir(env), "index.json");
      const idx = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { runs: [] };
      res.set("Cache-Control", "no-store").json({ ok: true, runs: idx.runs ?? [] });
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
      res.set("Cache-Control", "no-store").type("application/json").send(`{"ok":true,"run":${fs.readFileSync(f, "utf8")}}`);
    } catch (e) {
      res.status(500).json({ ok: false, error: "RUN_UNREADABLE", detail: String(e?.message || e).slice(0, 200) });
    }
  });
  return r;
}
