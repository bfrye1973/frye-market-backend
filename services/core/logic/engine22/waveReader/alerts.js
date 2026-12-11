// Engine 22 WAVE READER AI — phone line for CONFLICT / EMERGENCY / REACTION reads, through the existing Engine 22 alert path
// (the same switch ENGINE22_TRANSITION_ALERTS_ENABLED, the same Pushover sender and log line). Deduped: at most one message
// per 10m bar per kind (claim file with O_EXCL on the server disk + memory, so a restart never resends). Priority (coordinator
// 12/10): EMERGENCY = ENGINE22_ALERT_PRIORITY (like every Engine 22 alert); CONFLICT and REACTION = normal (0). A failed send is
// not retried (shadow line). Never throws.

import fs from "node:fs";
import path from "node:path";
import { sendPushover } from "../../alerts/pushover.js";
import { transitionAlertsEnabled, alertLogLine, alertPriorityFields } from "../transition/transitionAlertsV1.js";

export const ALERT_KINDS = Object.freeze(["EMERGENCY", "CONFLICT", "REACTION"]); // most serious first
const BAR = 10 * 60000;
const MSG_MAX = 900;
const arr = (x) => (Array.isArray(x) ? x : []);
const one = (s, n = 220) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export const alertKeyV1 = (kind, asOfMs) => `E22_WAVE_READER_${kind}@${new Date(Math.floor(asOfMs / BAR) * BAR).toISOString()}`;

/** One plain line per kind (describes only). */
export function alertTextV1(kind, rec) {
  const r = rec?.read || {};
  let body;
  if (kind === "EMERGENCY") {
    const e = r.emergency || {};
    const top = arr(e.recounts)[0];
    body = `EMERGENCY read: ${one(e.whatBroke, 160)}. Why wrong: ${e.whyWrong ?? "?"} (${one(e.whyDetail, 140)}).${top ? ` Recount #1: ${one(top.label, 120)} (must hold ${top.mustHold}, kill ${top.kill}, confirm ${top.confirm}).` : ""}`;
  } else if (kind === "CONFLICT") body = `AI disagrees with the code count: ${one(r.disagreeWhy, 260)}. Changes its mind: ${one(r.changeMyMind, 140)}.`;
  else {
    const w = arr(r.waveEnds).filter((x) => x?.view === "REACTION");
    body = w.map((x) => `${x.degree} wave-end REACTION: ${one(x.why, 160)}${x.rollProposal ? ` — roll the fibs? NEXT ${arr(x.rollProposal.levels).join(" / ")} (owner yes/no)` : ""}`).join("; ");
  }
  return `ES Engine 22 Wave Reader (AI, shadow): ${body} Research only.`.slice(0, MSG_MAX);
}

const memory = new Set();
export function resetWaveReaderAlertsForTests() { memory.clear(); }
function claim(dir, key) {
  if (memory.has(key)) return false;
  if (typeof dir === "string" && path.isAbsolute(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${key.replace(/[^a-z0-9-_@]/gi, "_")}.claim`), new Date().toISOString(), { flag: "wx" });
    } catch (e) { if (e?.code === "EEXIST") { memory.add(key); return false; } }
  }
  memory.add(key);
  return true;
}

/** Sends one line per kind in rec.kinds (deduped per 10m bar). Returns {sent, skipped}. */
export async function dispatchWaveReaderAlertsV1(rec, { env = process.env, send = sendPushover, claimDir = null, log = console.log } = {}) {
  const out = { enabled: transitionAlertsEnabled(env), sent: [], skipped: [] };
  try {
    if (!out.enabled) return out;
    for (const kind of ALERT_KINDS) {
      if (!arr(rec?.kinds).includes(kind)) continue;
      const key = alertKeyV1(kind, rec.asOfMs);
      if (!claim(claimDir, key)) { out.skipped.push({ key, reason: "ALREADY_SENT_THIS_BAR" }); continue; }
      let res;
      const pf = kind === "EMERGENCY" ? alertPriorityFields(env) : { priority: 0 };
      try { res = await send({ title: `Engine 22 Wave Reader ${kind}`, message: alertTextV1(kind, rec), ...pf }); }
      catch (e) { res = { ok: false, error: String(e?.message || e) }; }
      try { log(alertLogLine(res?.ok && !res.skipped ? "SENT" : res?.skipped ? "SKIPPED" : "FAILED", key, pf.priority ?? "default", res?.receipt)); } catch {}
      if (res?.ok && !res.skipped) out.sent.push(key); else out.skipped.push({ key, reason: res?.skipped ? "PUSHOVER_DISABLED" : "SEND_FAILED" });
    }
  } catch (e) { out.error = String(e?.message || e).slice(0, 200); }
  return out;
}
