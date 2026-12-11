// Engine 22 WAVE READER AI — phone line for CONFLICT / EMERGENCY / REACTION reads, through the existing Engine 22 alert path
// (the same switch ENGINE22_TRANSITION_ALERTS_ENABLED, the same Pushover sender and log line). Never throws.
// Dedupe (Sentinel #761, structural keys + per-degree cooldown; see dispatchWaveReaderAlertsV1):
//   EMERGENCY  one per stand-down / gate episode (rec.episode). The P16 reminders already repeat during an episode; not duplicated here.
//   CONFLICT   per degree: normalized wave + direction + the sorted set of change-my-mind prices (0.25).
//   REACTION   per degree: normalized wave + the code wave-end price (0.25).
// Recent keys (24 h) + the last send per kind + degree (cooldown ENGINE22_WAVE_READER_ALERT_COOLDOWN_MIN, default 60) are kept on the
// server disk (write-then-rename) and in memory, so a restart never resends.
// Priority (coordinator 12/10): EMERGENCY = ENGINE22_ALERT_PRIORITY; CONFLICT and REACTION = normal (0). A failed send is not retried.

import fs from "node:fs";
import path from "node:path";
import { sendPushover } from "../../alerts/pushover.js";
import { transitionAlertsEnabled, alertLogLine, alertPriorityFields } from "../transition/transitionAlertsV1.js";
import { factPrices } from "./parseRead.js";

export const ALERT_KINDS = Object.freeze(["EMERGENCY", "CONFLICT", "REACTION"]); // most serious first
const MSG_MAX = 900;
const arr = (x) => (Array.isArray(x) ? x : []);
const one = (s, n = 220) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

// Structural keys (Sentinel #761): never free text. Waves are normalized to one code: "W2" / "wave 2" / "(2)" / "ii" / "(ii)" / "②" -> "2",
// "wave C" / "(c)" -> "C", "X" / "Y" -> "X" / "Y"; anything else -> "?<cleaned>". Directions -> UP / DOWN / null. Prices rounded to 0.25.
const CIRCLED = { "①": "1", "②": "2", "③": "3", "④": "4", "⑤": "5", "Ⓐ": "A", "Ⓑ": "B", "Ⓒ": "C", "Ⓓ": "D", "Ⓔ": "E" };
const ROMAN = { i: "1", ii: "2", iii: "3", iv: "4", v: "5" };
export function normalizeWaveCode(wave) {
  let s = String(wave ?? "").normalize("NFKC").trim();
  for (const [k, v] of Object.entries(CIRCLED)) s = s.replaceAll(k, v);
  s = s.toLowerCase().replace(/[()[\]{}\s._-]/g, "").replace(/^(wave|w)(?=[0-9ivxyabcde])/, "");
  if (/^[1-5]$/.test(s)) return s;
  if (ROMAN[s]) return ROMAN[s];
  if (/^[a-e]$/.test(s)) return s.toUpperCase();
  if (/^[xy]$/.test(s)) return s.toUpperCase();
  return s ? `?${s.slice(0, 12)}` : null;
}
const dirCode = (d) => { const s = String(d ?? "").toUpperCase(); return s.startsWith("UP") ? "UP" : s.startsWith("DOWN") ? "DOWN" : null; };
const q4 = (x) => Math.round(x * 4) / 4;

/** Per-degree structural keys of one kind for one read: [{degree, key}]. EMERGENCY = one key per episode. */
export function alertKeysV1(kind, rec) {
  const r = rec?.read || {};
  if (kind === "EMERGENCY") return [{ degree: "*", key: `EMERGENCY:${rec?.episode ?? "no-episode"}` }];
  const cmm = [...new Set(factPrices(r.changeMyMind).map(q4))].sort((a, b) => a - b);
  const count = new Map(arr(r.counts).filter((c) => c?.degree).map((c) => [String(c.degree).toLowerCase(), c]));
  if (kind === "CONFLICT") {
    return [...count.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([d, c]) => ({ degree: d, key: `CONFLICT:${d}:${normalizeWaveCode(c.wave)}:${dirCode(c.direction)}:${cmm.join(",")}` }));
  }
  return arr(r.waveEnds).filter((w) => w?.view === "REACTION" && w.degree).map((w) => {
    const d = String(w.degree).toLowerCase(), we = rec?.codeWaveEnds?.[w.degree];
    return { degree: d, key: `REACTION:${d}:${normalizeWaveCode(count.get(d)?.wave)}:${Number.isFinite(we?.price) ? q4(we.price) : "none"}` };
  });
}
/** Back-compatible single key (joined per-degree keys). */
export const alertKeyV1 = (kind, rec) => alertKeysV1(kind, rec).map((x) => x.key).join("|");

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

// State: recent keys (not only the last) and the last send time per kind + degree.
export const RECENT_KEY_TTL_MS = 24 * 3600e3;
const RECENT_MAX = 200;
let memory = null; // {recent: {key: atMs}, lastByDegree: {"KIND:degree": atMs}}
export function resetWaveReaderAlertsForTests() { memory = null; }
const stateFile = (dir) => (typeof dir === "string" && path.isAbsolute(dir) ? path.join(dir, "wave-reader-alerts-state.json") : null);
function readState(dir) {
  const f = stateFile(dir);
  let disk = null;
  if (f) try { const d = JSON.parse(fs.readFileSync(f, "utf8")); if (d && typeof d.recent === "object") disk = d; } catch {}
  const m = memory || { recent: {}, lastByDegree: {} };
  return { recent: { ...(disk?.recent || {}), ...m.recent }, lastByDegree: { ...(disk?.lastByDegree || {}), ...m.lastByDegree } };
}
function writeState(dir, st, nowMs) {
  const recent = Object.fromEntries(Object.entries(st.recent).filter(([, at]) => nowMs - at < RECENT_KEY_TTL_MS).sort((a, b) => b[1] - a[1]).slice(0, RECENT_MAX));
  memory = { recent, lastByDegree: st.lastByDegree };
  const f = stateFile(dir);
  if (!f) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ schema: "engine22.waveReaderAlerts.v3", recent, lastByDegree: st.lastByDegree }));
    fs.renameSync(tmp, f);
  } catch {}
}
export const alertCooldownMs = (env = process.env) => {
  const n = Number(env?.ENGINE22_WAVE_READER_ALERT_COOLDOWN_MIN);
  return (String(env?.ENGINE22_WAVE_READER_ALERT_COOLDOWN_MIN ?? "").trim() !== "" && Number.isFinite(n) && n >= 0 ? n : 60) * 60000;
};

/**
 * Sends one line per kind in rec.kinds when it carries genuinely new news:
 *   EMERGENCY  its episode key was never sent (one per episode);
 *   CONFLICT / REACTION  at least one degree whose structural key is not among the recent keys (24 h) AND whose last send of that kind
 *   is older than the per-degree cooldown (ENGINE22_WAVE_READER_ALERT_COOLDOWN_MIN, default 60).
 * Keys and send times are recorded before sending (a failed send is not retried). Returns {sent, skipped}.
 */
export async function dispatchWaveReaderAlertsV1(rec, { env = process.env, send = sendPushover, claimDir = null, log = console.log, nowMs = null } = {}) {
  const out = { enabled: transitionAlertsEnabled(env), sent: [], skipped: [] };
  try {
    if (!out.enabled) return out;
    const t = Number.isFinite(nowMs) ? nowMs : Number.isFinite(rec?.asOfMs) ? rec.asOfMs : Date.now();
    const st = readState(claimDir), cool = alertCooldownMs(env);
    for (const kind of ALERT_KINDS) {
      if (!arr(rec?.kinds).includes(kind)) continue;
      const keys = alertKeysV1(kind, rec);
      const isNew = (k) => !(Number.isFinite(st.recent[k.key]) && t - st.recent[k.key] < RECENT_KEY_TTL_MS);
      const fresh = keys.filter((k) => isNew(k) && (kind === "EMERGENCY" || !(t - (st.lastByDegree[`${kind}:${k.degree}`] ?? -Infinity) < cool)));
      if (!fresh.length) {
        out.skipped.push({ kind, reason: keys.some(isNew) ? "DEGREE_COOLDOWN" : "SAME_STRUCTURE_RECENTLY_SENT" });
        continue;
      }
      for (const k of fresh) { st.recent[k.key] = t; st.lastByDegree[`${kind}:${k.degree}`] = t; }
      writeState(claimDir, st, t);
      const id = fresh.map((k) => k.key).join("|");
      const pf = kind === "EMERGENCY" ? alertPriorityFields(env) : { priority: 0 };
      let res;
      try { res = await send({ title: `Engine 22 Wave Reader ${kind}`, message: alertTextV1(kind, rec), ...pf }); }
      catch (e) { res = { ok: false, error: String(e?.message || e) }; }
      try { log(alertLogLine(res?.ok && !res.skipped ? "SENT" : res?.skipped ? "SKIPPED" : "FAILED", id, pf.priority ?? "default", res?.receipt)); } catch {}
      if (res?.ok && !res.skipped) out.sent.push(id); else out.skipped.push({ kind, key: id, reason: res?.skipped ? "PUSHOVER_DISABLED" : "SEND_FAILED" });
    }
  } catch (e) { out.error = String(e?.message || e).slice(0, 200); }
  return out;
}
