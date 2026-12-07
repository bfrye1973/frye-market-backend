// "MOVE STOP" phone alerts for the 50% profit lock (owner request Dec 5, 2026: he copies
// PAPER trades by hand at Schwab and must be told when to move his stop).
//
// After P1 the PAPER stop on the remaining contracts locks 50% of the best open profit and
// only tightens. Each time it has moved at least MIN_STEP_POINTS beyond the last stop the
// owner was told about (starting from breakeven),
// one priority-1 Pushover alert says where to move it. (Watchdog's P1 exit alert gives the
// first "stop at least" level; this one counts from breakeven, so its first alert may repeat it.) Durable per trade, never repeats the
// same level, never throws, never changes trading.

import fs from "node:fs";
import path from "node:path";
import { sendPushover } from "../alerts/pushover.js";

export const MIN_STEP_POINTS = 2;
export const SEND_CAP_MS = 3000;

// Hard cap on one phone send so a slow Pushover call can never hold the engine cycle.
export function sendCapped(fn, capMs = SEND_CAP_MS) {
  let timer;
  return Promise.race([
    Promise.resolve().then(fn).catch(() => ({ ok: false, error: "SEND_FAILED" })),
    new Promise((resolve) => { timer = setTimeout(() => resolve({ ok: false, error: "SEND_TIMEOUT" }), capMs); }),
  ]).finally(() => clearTimeout(timer));
}

function stateFile(env = process.env) {
  const root = path.resolve(env.ENGINE8_PAPER_DATA_DIR || "/var/data/replay/engine8-paper");
  return path.join(root, "engine9", "profit-lock-alerted-stops.json");
}
function readAll(env) {
  try {
    const v = JSON.parse(fs.readFileSync(stateFile(env), "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function writeAll(env, all) {
  const file = stateFile(env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all));
  fs.renameSync(tmp, file);
}

// Call once per open trade per cycle with the PAPER stop for the contracts still open.
// Alerts only when the stop is beyond entry (the profit lock) and has tightened by
// >= MIN_STEP_POINTS since the last alert. Returns { alerted, stop } or null.
export async function maybeAlertProfitLockMove({
  tradeId, direction, entryPrice, stop, remainingQty, env = process.env, send = sendPushover,
} = {}) {
  try {
    const entry = Number(entryPrice), s = Number(stop);
    if (!tradeId || !Number.isFinite(entry) || !Number.isFinite(s) || !(Number(remainingQty) > 0)) return null;
    const beyond = direction === "SHORT" ? entry - s : s - entry; // locked points
    if (!(beyond > 0)) return null; // official stop or breakeven: covered by other alerts
    const all = readAll(env);
    const last = Number.isFinite(Number(all[tradeId]?.stop)) ? Number(all[tradeId].stop) : entry;
    const step = direction === "SHORT" ? last - s : s - last;
    if (step < MIN_STEP_POINTS) return { alerted: false, stop: s };
    const r = await sendCapped(() => send({
      title: `MOVE STOP: ${direction} ES to ${s.toFixed(2)}`,
      message: `50% profit lock: move your stop to ${s.toFixed(2)} (locks ${beyond >= 0 ? "+" : ""}${beyond.toFixed(2)} pts). Only tighten it.`,
      priority: 1,
    }));
    // Mark the level as told only once the alert really went out; a failed send is retried
    // on the next cycle.
    if (r?.ok === true) {
      all[tradeId] = { stop: s, at: new Date().toISOString() };
      writeAll(env, all);
    }
    console.log(JSON.stringify({ event: "ENGINE9_PROFIT_LOCK_MOVE_ALERT", tradeId, stop: s, sent: r?.ok === true }));
    return { alerted: r?.ok === true, stop: s };
  } catch {
    return null;
  }
}
