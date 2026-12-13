// NEW Engine 3 ("next") — routes + the Engine 22 alert wake watcher (switch ENGINE3_NEXT_ENABLED, default OFF).
//
// Routes (under /api/v1):
//   GET /engine3/next/latest              what the new engine says now (from the strategy snapshot) + switch states
//   GET /engine3/next/day?date=YYYY-MM-DD the day log: every GO start / end, entry OK, Engine 22 alert (daily review)
//   GET /engine3/next/wakes?date=...      Engine 22 alert wake-ups (the Engine 22 Zone Learner reads these)
// Watcher (owner Dec 10 14:42, "both"; 18:37 chop "make sure the bot stays alert"): a new negotiation (chop) alert wakes
// the Chart Reader too. When the new engine logs a new Engine 22 alert (a Submicro fib within the zone
// buffer of the midline), the Chart Reader takes an extra read right away and a wake line is written for the Engine 22
// Zone Learner. Never trades; never changes v7, Engine 6 or orders.

import express from "express";
import fs from "node:fs";
import path from "node:path";
import { engine3NextEnabled, engine3NextLiveEnabled } from "../logic/engine3/next/runEngine3Next.js";
import { nextLogDir, readDay, azDate } from "../logic/engine3/next/nextLog.js";
import { DEFAULT_SNAPSHOT_FILE } from "./traderView.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STRATEGY = "intraday_scalp@10m";

export function readNextFromSnapshot(file = DEFAULT_SNAPSHOT_FILE) {
  try {
    const snap = JSON.parse(fs.readFileSync(file, "utf8"));
    const node = snap?.strategies?.[STRATEGY] ?? null;
    const r = node?.confluence?.context?.reaction ?? {};
    return { ok: true, record: r.engine3Next ?? null, legacyV7Direction: (r.engine3V7Legacy ?? r.engine3V7)?.direction ?? null,
      gate: r.engine3V7LiveGate ? { approved: r.engine3V7LiveGate.approved, engine3Source: r.engine3V7LiveGate.engine3Source ?? null, blockers: r.engine3V7LiveGate.blockers ?? [] } : null };
  } catch (e) { return { ok: false, error: String(e?.message || e).slice(0, 200) }; }
}

/** One-line summary of a day log for the daily review. */
export function summarizeDay(lines) {
  const ev = lines.flatMap((l) => (l.events || []).map((e) => ({ ...e, loggedAtMs: l.atMs, zone: l.zone })));
  const starts = ev.filter((e) => e.type === "GO_START");
  return {
    gos: starts.length, long: starts.filter((e) => e.side === "LONG").length, short: starts.filter((e) => e.side === "SHORT").length,
    bySignal: starts.reduce((m, e) => ({ ...m, [e.signal]: (m[e.signal] || 0) + 1 }), {}),
    entryOk: ev.filter((e) => e.type === "ENTRY_OK").length, engine22Alerts: ev.filter((e) => e.type === "ENGINE22_ALERT").length,
    negotiationAlerts: ev.filter((e) => e.type === "NEGOTIATION_ALERT").length,
    ends: ev.filter((e) => e.type === "GO_END").reduce((m, e) => ({ ...m, [e.endReason]: (m[e.endReason] || 0) + 1 }), {}),
    events: ev,
  };
}

export function makeEngine3NextRouter({ env = process.env, snapshotFile = DEFAULT_SNAPSHOT_FILE } = {}) {
  const router = express.Router();
  const sw = () => ({ enabled: engine3NextEnabled(env), live: engine3NextLiveEnabled(env) });
  router.get("/engine3/next/latest", (req, res) => {
    if (!engine3NextEnabled(env)) return res.json({ ok: true, ...sw(), note: "New Engine 3 is off (ENGINE3_NEXT_ENABLED)." });
    return res.json({ ...readNextFromSnapshot(snapshotFile), ...sw() });
  });
  router.get("/engine3/next/day", (req, res) => {
    const date = String(req.query.date || azDate(Date.now()));
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const lines = readDay(nextLogDir(env), date);
    return res.json({ ok: true, date, ...sw(), summary: summarizeDay(lines), lines: lines.length });
  });
  router.get("/engine3/next/wakes", (req, res) => {
    const date = String(req.query.date || azDate(Date.now()));
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const f = path.join(nextLogDir(env), `wakes-${date}.jsonl`);
    const wakes = fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    return res.json({ ok: true, date, wakes });
  });
  return router;
}

/**
 * Wake watcher. Every `everyMs` it reads today's day log; each new ENGINE22_ALERT event wakes the Chart Reader (extra
 * read via the picture job) and writes a wake line for the Engine 22 Zone Learner. Never throws into the caller.
 */
export function startEngine3NextWatcher({ env = process.env, pictureJob = () => null, now = () => Date.now(), everyMs = 30000, log = console.log } = {}) {
  const st = { enabled: engine3NextEnabled(env), lastSeenMs: now(), wakes: 0, errors: 0, lastError: null, failedTries: 0, done: new Set() };
  const MAX_TRIES = 3; // a failed Chart Reader wake is retried on the next ticks; after 3 tries it is logged as not woken
  let timer = null, running = false;
  async function tickOnce() {
    if (!st.enabled || running) return [];
    running = true;
    try {
      const dir = nextLogDir(env), t = now();
      const lines = readDay(dir, azDate(t)).filter((l) => l.atMs > st.lastSeenMs);
      const fresh = [];
      // Advance the "seen" mark only after each line is fully handled (audit F18: a failure is retried next tick).
      lineLoop: for (const l of lines) {
        for (const e of (l.events || []).filter((x) => x.type === "ENGINE22_ALERT" || x.type === "NEGOTIATION_ALERT")) {
          const k = `${l.atMs}:${e.type}`;
          if (st.done.has(k)) continue; // already handled on an earlier try of this line
          const a = { alert: e, atMs: l.atMs, zone: l.zone, marketPrice: l.price };
          fs.mkdirSync(dir, { recursive: true });
          const job = typeof pictureJob === "function" ? pictureJob() : pictureJob;
          const woke = job?.wakeNow ? await job.wakeNow(a.alert.type).then(() => true).catch(() => false) : false;
          // Re-audit N09: a failed wake is NOT marked handled; this line is tried again next tick (max 3 tries).
          if (!woke && job?.wakeNow && st.failedTries + 1 < MAX_TRIES) { st.failedTries += 1; break lineLoop; }
          st.failedTries = 0;
          fs.appendFileSync(path.join(dir, `wakes-${azDate(t)}.jsonl`), JSON.stringify({ atMs: a.atMs, at: new Date(a.atMs).toISOString(), zone: a.zone, marketPrice: a.marketPrice,
            type: a.alert.type, fib: a.alert.type === "ENGINE22_ALERT" ? a.alert.price ?? null : null, ratio: a.alert.ratio ?? null, text: a.alert.text ?? null,
            chartReaderWoken: woke, forBots: a.alert.type === "ENGINE22_ALERT" ? ["CHART_READER", "ENGINE22_ZONE_LEARNER"] : ["CHART_READER"],
            // The Engine 22 Zone Learner reads this file on its scheduled run; an instant run needs that schedule (to-do).
            zoneLearnerNote: a.alert.type === "ENGINE22_ALERT" ? "recorded for the Engine 22 Zone Learner's next run" : null }) + "\n");
          st.wakes += 1;
          st.done.add(k);
          fresh.push(a);
        }
        st.lastSeenMs = Math.max(st.lastSeenMs, l.atMs);
        for (const k of st.done) if (Number(k.split(":")[0]) <= st.lastSeenMs) st.done.delete(k);
      }
      return fresh;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      log(`[engine3-next-watcher] error: ${st.lastError}`);
      return [];
    } finally { running = false; }
  }
  if (st.enabled) { timer = setInterval(() => { tickOnce().catch(() => {}); }, everyMs); timer.unref?.(); }
  return { enabled: st.enabled, stop: () => timer && clearInterval(timer), tickOnce, status: () => ({ ...st, done: st.done.size }) };
}
