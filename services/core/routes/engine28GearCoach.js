// Engine 28 Gear Coach — read-only endpoint + scheduler (RECORD ONLY — no trading effect).
//   GET /api/v1/engine28/gear-coach            records per Strategy 1 PAPER trade (entry + exits) + summary
//   GET /api/v1/engine28/gear-coach?tradeId=X  one trade
// Scheduler: off unless ENGINE28_GEAR_COACH_ENABLED=true (default OFF; the OWNER flips it on Render).
// Every minute it only stats the journal file (no request, no work in the trading cycle). When the journal
// changed, or every 15 min as a backstop, it runs the job as a low-priority child process, which records any
// new event within ~1-2 min. The job never places, cancels or retries an order.
import express from "express";
import path from "node:path";
import { stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { GEAR_COACH_LABEL, summarize } from "../logic/engine28GearCoach/gearCoachCore.js";
import { KNOWN_BAD_FILL } from "../logic/engine28WhatIf/whatIfCore.js";
import { gearCoachEnabled, gearCoachFile, readGearCoachLog } from "../logic/engine28GearCoach/gearCoachStore.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const JOB = path.join(here, "../logic/engine28GearCoach/job.mjs");
export const POLL_EVERY_MS = 60 * 1000;
export const BACKSTOP_EVERY_MS = 15 * 60 * 1000;

export function makeEngine28GearCoachRouter({ env = process.env, file = null } = {}) {
  const router = express.Router();
  router.get("/engine28/gear-coach", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const enabled = gearCoachEnabled(env);
    const { status, log } = readGearCoachLog(file || gearCoachFile(env));
    if (status !== "OK") {
      return res.json({ ok: true, label: GEAR_COACH_LABEL, enabled, status: status === "MISSING" ? "NOT_RUN_YET" : "LOG_UNREADABLE", trades: [], summary: null });
    }
    const { trades, summary } = summarize(log.records, log.trades || [], { exclude: KNOWN_BAD_FILL });
    const id = String(req.query.tradeId || "").trim();
    return res.json({
      ok: true, label: GEAR_COACH_LABEL, enabled, status: "OK", generatedAt: log.generatedAt, note: log.note, from: log.from,
      counts: log.counts, summary, trades: id ? trades.filter((t) => t.tradeId === id) : trades,
    });
  });
  return router;
}

function journalFile(env) {
  return path.resolve(env.TRADE_JOURNAL_DIR || "/var/data/replay/journal", "trade-journal.json");
}

export function startEngine28GearCoachJob({ env = process.env, port, spawnImpl = spawn, statImpl = stat, log = console.log, now = () => Date.now(), firstDelayMs = 2 * 60 * 1000 } = {}) {
  if (!gearCoachEnabled(env)) return { enabled: false };
  let running = false;
  let lastRun = -Infinity; // first tick always runs (backfill)
  let lastMtime = null;
  let pending = false;
  const run = (trigger) => {
    if (running) { pending = true; return false; }
    running = true;
    pending = false;
    lastRun = now();
    try {
      const child = spawnImpl("node", ["--max-old-space-size=384", JOB, "--trigger", trigger],
        { env: { ...env, ENGINE28_GEAR_COACH_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
      child.stdout?.on("data", (b) => log(String(b).trim().slice(0, 500)));
      child.stderr?.on("data", (b) => log("[engine28-gear-coach] " + String(b).trim().slice(0, 500)));
      child.on("close", () => { running = false; });
      child.on("error", (e) => { running = false; log("[engine28-gear-coach] unavailable " + e.message); });
    } catch (e) {
      running = false;
      log("[engine28-gear-coach] unavailable " + e.message);
    }
    return true;
  };
  const tick = async () => {
    let mtime = null;
    try { mtime = (await statImpl(journalFile(env))).mtimeMs; } catch {}
    const changed = mtime !== null && lastMtime !== null && mtime !== lastMtime;
    if (mtime !== null) lastMtime = mtime;
    if (changed || pending) return run("JOURNAL_CHANGE");
    if (now() - lastRun >= BACKSTOP_EVERY_MS) return run("SCHEDULE");
    return false;
  };
  const first = setTimeout(() => { tick().catch(() => {}); }, firstDelayMs);
  first.unref?.();
  const timer = setInterval(() => { tick().catch(() => {}); }, POLL_EVERY_MS);
  timer.unref?.();
  return { enabled: true, tick, stop: () => { clearTimeout(first); clearInterval(timer); } };
}
