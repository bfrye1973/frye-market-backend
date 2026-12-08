// Engine 28 What-If Log — read-only endpoint + scheduler (SHADOW — not traded).
//   GET /api/v1/engine28/what-if            latest record per Strategy 1 PAPER trade + running totals per variant
//   GET /api/v1/engine28/what-if?tradeId=X  one trade
// Scheduler: off unless ENGINE28_WHAT_IF_LOG_ENABLED=true (default OFF; the OWNER flips it on Render).
// It runs the job as a low-priority child process every 5 min, and within ~1 min after the journal
// file changes (trade close). The job only reads the journal and bars and writes the What-If log:
// it never places, cancels or retries an order and never touches the trading cycle.
import express from "express";
import path from "node:path";
import { stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WHAT_IF_LABEL } from "../logic/engine28WhatIf/whatIfCore.js";
import { readWhatIfLog, whatIfEnabled, whatIfFile } from "../logic/engine28WhatIf/whatIfStore.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const JOB = path.join(here, "../logic/engine28WhatIf/job.mjs");
export const RUN_EVERY_MS = 5 * 60 * 1000;
export const MIN_SPACING_MS = 60 * 1000;

export function makeEngine28WhatIfRouter({ env = process.env, file = null } = {}) {
  const router = express.Router();
  router.get("/engine28/what-if", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const enabled = whatIfEnabled(env);
    const { status, log } = readWhatIfLog(file || whatIfFile(env));
    if (status !== "OK") {
      return res.json({ ok: true, label: WHAT_IF_LABEL, enabled, status: status === "MISSING" ? "NOT_RUN_YET" : "LOG_UNREADABLE", trades: [], totals: null });
    }
    let trades = Object.values(log.trades || {}).sort((a, b) => String(a.entryTime || "").localeCompare(String(b.entryTime || "")));
    const id = String(req.query.tradeId || "").trim();
    if (id) trades = trades.filter((t) => t.tradeId === id);
    return res.json({ ok: true, label: WHAT_IF_LABEL, enabled, status: "OK", generatedAt: log.generatedAt, note: log.note, from: log.from, variants: log.variants, counts: log.counts, totals: log.totals, trades });
  });
  return router;
}

function journalFile(env) {
  return path.resolve(env.TRADE_JOURNAL_DIR || "/var/data/replay/journal", "trade-journal.json");
}

export function startEngine28WhatIfJob({ env = process.env, port, spawnImpl = spawn, statImpl = stat, log = console.log, now = () => Date.now(), firstDelayMs = 3 * 60 * 1000 } = {}) {
  if (!whatIfEnabled(env)) return { enabled: false };
  let running = false;
  let lastRun = 0;
  let lastMtime = null;
  const run = (trigger) => {
    if (running) return false;
    running = true;
    lastRun = now();
    try {
      const child = spawnImpl("node", ["--max-old-space-size=384", JOB, "--trigger", trigger],
        { env: { ...env, ENGINE28_WHAT_IF_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
      child.stdout?.on("data", (b) => log(String(b).trim().slice(0, 500)));
      child.stderr?.on("data", (b) => log("[engine28-what-if] " + String(b).trim().slice(0, 500)));
      child.on("close", () => { running = false; });
      child.on("error", (e) => { running = false; log("[engine28-what-if] unavailable " + e.message); });
    } catch (e) {
      running = false;
      log("[engine28-what-if] unavailable " + e.message);
    }
    return true;
  };
  const tick = async () => {
    let mtime = null;
    try { mtime = (await statImpl(journalFile(env))).mtimeMs; } catch {}
    const changed = mtime !== null && lastMtime !== null && mtime !== lastMtime;
    if (mtime !== null) lastMtime = mtime;
    const since = now() - lastRun;
    if (since >= RUN_EVERY_MS) return run("SCHEDULE");
    if (changed && since >= MIN_SPACING_MS) return run("JOURNAL_CHANGE");
    return false;
  };
  const first = setTimeout(() => { tick().catch(() => {}); }, firstDelayMs);
  first.unref?.();
  const timer = setInterval(() => { tick().catch(() => {}); }, 60 * 1000);
  timer.unref?.();
  return { enabled: true, tick, stop: () => { clearTimeout(first); clearInterval(timer); } };
}
