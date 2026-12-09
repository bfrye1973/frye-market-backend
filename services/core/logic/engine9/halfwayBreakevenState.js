// Durable record of the halfway-to-P1 breakeven (owner rule Dec 5, 2026, PR #626).
//
// Once a trade has reached halfway to P1, its stop stays at breakeven even if the high
// later drops out of the lifecycle job's 1m bar window (Sentinel #626 finding 2), and the
// owner gets ONE phone alert to move his hand-placed stop (finding 1).
// Stored beside the PAPER store, outside the files that gate orders. Never throws.

import fs from "node:fs";
import path from "node:path";
import { sendPushover } from "../alerts/pushover.js";
import { sendCapped } from "./profitLockMoveAlert.js";

function stateFile(env = process.env) {
  const root = path.resolve(env.ENGINE8_PAPER_DATA_DIR || "/var/data/replay/engine8-paper");
  return path.join(root, "engine9", "halfway-breakeven-armed.json");
}

function readAll(env) {
  try {
    const v = JSON.parse(fs.readFileSync(stateFile(env), "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

// The bar (open time, ms) whose extreme first reached halfway. Breakeven applies only to
// bars AFTER it, so a replay never backdates a breakeven exit (Sentinel #626 re-check B1).
// null = not armed.
export function halfwayBreakevenArmedAfterMs(tradeId, env = process.env) {
  if (!tradeId) return null;
  const rec = readAll(env)[String(tradeId)];
  if (!rec) return null;
  const t = Date.parse(rec.barTime ?? rec.armedAt);
  return Number.isFinite(t) ? t : null;
}

// Returns true only the first time a trade is armed (and then alerts once).
export async function armHalfwayBreakeven({ tradeId, direction, entryPrice, target1Price, stopPrice = null, barTime, env = process.env, send = sendPushover }) {
  try {
    if (!tradeId) return false;
    const all = readAll(env);
    if (all[String(tradeId)]) return false;
    const stop = Number.isFinite(Number(stopPrice)) ? Number(stopPrice) : Number(entryPrice);
    all[String(tradeId)] = { armedAt: new Date().toISOString(), direction, entryPrice, target1Price, stopPrice: stop, barTime: barTime ?? null };
    const file = stateFile(env);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(all));
    fs.renameSync(tmp, file);
    console.log(JSON.stringify({ event: "ENGINE9_HALFWAY_BREAKEVEN_ARMED", tradeId, direction, entryPrice, target1Price }));
    const r = await sendCapped(() => send({
      title: `MOVE STOP: ${direction} ES to ${stop.toFixed(2)}`,
      message: `Price is halfway to P1 (${Number(target1Price).toFixed(2)}). PAPER stop on all contracts is now ${stop.toFixed(2)} (${stop === Number(entryPrice) ? "breakeven" : "entry zone midline"}). Move your real stops there.`,
      priority: 1,
    }));
    if (r?.ok !== true) console.error(JSON.stringify({ event: "ENGINE9_HALFWAY_BREAKEVEN_ALERT_FAILED", tradeId }));
    return true;
  } catch {
    return false;
  }
}
