// Engine 22 WAVE READER AI — phone line for CONFLICT / EMERGENCY / REACTION reads, through the existing Engine 22 alert path
// (the same switch ENGINE22_TRANSITION_ALERTS_ENABLED, the same Pushover sender and log line). Never throws.
// Dedupe (Sentinel #761):
//   EMERGENCY  one per stand-down / gate episode (rec.episode). The P16 reminders already repeat during an episode; not duplicated here.
//   CONFLICT   only when its content changes: the AI's counts (degree + wave + status) and its change-my-mind level.
//   REACTION   only when its content changes: degree + wave + the code's wave-end price / level, per REACTION degree.
// The last sent key per kind is kept on the server disk (write-then-rename) and in memory, so a restart never resends.
// Priority (coordinator 12/10): EMERGENCY = ENGINE22_ALERT_PRIORITY; CONFLICT and REACTION = normal (0). A failed send is not retried.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { sendPushover } from "../../alerts/pushover.js";
import { transitionAlertsEnabled, alertLogLine, alertPriorityFields } from "../transition/transitionAlertsV1.js";
import { factPrices } from "./parseRead.js";

export const ALERT_KINDS = Object.freeze(["EMERGENCY", "CONFLICT", "REACTION"]); // most serious first
const MSG_MAX = 900;
const arr = (x) => (Array.isArray(x) ? x : []);
const one = (s, n = 220) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const hash = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

/** Content key of one kind for one read (same key = same news = no new message). */
export function alertKeyV1(kind, rec) {
  const r = rec?.read || {};
  const counts = arr(r.counts).map((c) => [c?.degree ?? null, c?.wave ?? null, c?.status ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  if (kind === "EMERGENCY") return `EMERGENCY:${rec?.episode ?? "no-episode"}`;
  if (kind === "CONFLICT") return `CONFLICT:${hash([counts, factPrices(r.changeMyMind)[0] ?? null])}`;
  const waves = Object.fromEntries(counts.map(([d, w]) => [d, w]));
  const re = arr(r.waveEnds).filter((w) => w?.view === "REACTION").map((w) => [w.degree, waves[w.degree] ?? null, rec?.codeWaveEnds?.[w.degree]?.price ?? null, rec?.codeWaveEnds?.[w.degree]?.level ?? null])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return `REACTION:${hash(re)}`;
}

/** One plain line per kind (describes only). A dropped roll proposal is never mentioned. */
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
    body = w.map((x) => `${x.degree} wave-end REACTION: ${one(x.why, 160)}${x.rollProposal && arr(x.rollProposal.levels).length ? ` — roll the fibs? NEXT ${x.rollProposal.levels.join(" / ")} (owner yes/no)` : ""}`).join("; ");
  }
  return `ES Engine 22 Wave Reader (AI, shadow): ${body} Research only.`.slice(0, MSG_MAX);
}

const memory = new Map(); // kind -> last sent key
export function resetWaveReaderAlertsForTests() { memory.clear(); }
const stateFile = (dir) => (typeof dir === "string" && path.isAbsolute(dir) ? path.join(dir, "wave-reader-alerts-last.json") : null);
function readLast(dir) {
  const f = stateFile(dir);
  if (!f) return {};
  try { const d = JSON.parse(fs.readFileSync(f, "utf8")); return d && typeof d.last === "object" ? d.last : {}; } catch { return {}; }
}
function writeLast(dir, last) {
  const f = stateFile(dir);
  if (!f) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ schema: "engine22.waveReaderAlerts.v2", last }));
    fs.renameSync(tmp, f);
  } catch {}
}

/** Sends one line per kind in rec.kinds whose content key changed since the last send of that kind. Returns {sent, skipped}. */
export async function dispatchWaveReaderAlertsV1(rec, { env = process.env, send = sendPushover, claimDir = null, log = console.log } = {}) {
  const out = { enabled: transitionAlertsEnabled(env), sent: [], skipped: [] };
  try {
    if (!out.enabled) return out;
    const last = { ...readLast(claimDir), ...Object.fromEntries(memory) };
    for (const kind of ALERT_KINDS) {
      if (!arr(rec?.kinds).includes(kind)) continue;
      const key = alertKeyV1(kind, rec);
      if (last[kind] === key) { out.skipped.push({ key, reason: "SAME_CONTENT_ALREADY_SENT" }); continue; }
      // Claim first (memory + disk), so two reads in flight never both send; a failed send is not retried.
      memory.set(kind, key); last[kind] = key; writeLast(claimDir, last);
      const pf = kind === "EMERGENCY" ? alertPriorityFields(env) : { priority: 0 };
      let res;
      try { res = await send({ title: `Engine 22 Wave Reader ${kind}`, message: alertTextV1(kind, rec), ...pf }); }
      catch (e) { res = { ok: false, error: String(e?.message || e) }; }
      try { log(alertLogLine(res?.ok && !res.skipped ? "SENT" : res?.skipped ? "SKIPPED" : "FAILED", key, pf.priority ?? "default", res?.receipt)); } catch {}
      if (res?.ok && !res.skipped) out.sent.push(key); else out.skipped.push({ key, reason: res?.skipped ? "PUSHOVER_DISABLED" : "SEND_FAILED" });
    }
  } catch (e) { out.error = String(e?.message || e).slice(0, 200); }
  return out;
}
