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
import { WHY_WRONG, COUNT_STATUS, normalizeDegree } from "./prompt.js";

export const ALERT_KINDS = Object.freeze(["EMERGENCY", "CONFLICT", "REACTION"]); // most serious first
const MSG_MAX = 900;
const arr = (x) => (Array.isArray(x) ? x : []);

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
  return s ? "?" : null; // unknown: never echo AI characters
}
const dirCode = (d) => { const s = String(d ?? "").toUpperCase(); return s.startsWith("UP") ? "UP" : s.startsWith("DOWN") ? "DOWN" : null; };
const q4 = (x) => Math.round(x * 4) / 4;

// Degrees an alert may name: the seven ladder degrees AND live in the published data for this read (rec.codeWaves = the live cards).
const liveDegrees = (rec) => new Set(Object.keys(rec?.codeWaves || {}).map(normalizeDegree).filter(Boolean));
const degreeOf = (rec, x) => { const d = normalizeDegree(x); return d && liveDegrees(rec).has(d) ? d : null; };
// A price may be printed only if it passed the checks, is >= 1000 and within ±20% of the facts' price.
export function alertPriceOk(x, rec) {
  if (typeof x !== "number" || !Number.isFinite(x) || x < 1000) return false;
  if (arr(rec?.unsupportedNumbers).map(q4).includes(q4(x))) return false;
  const ref = rec?.price;
  return typeof ref === "number" && Number.isFinite(ref) && ref > 0 && Math.abs(x - ref) <= 0.2 * ref;
}

/** Per-degree structural keys of one kind for one read: [{degree, key}]. EMERGENCY = one key per episode. */
export function alertKeysV1(kind, rec) {
  const r = rec?.read || {};
  if (kind === "EMERGENCY") return [{ degree: "*", key: `EMERGENCY:${rec?.episode ?? "no-episode"}` }];
  const cmm = [...new Set(factPrices(r.changeMyMind).map(q4))].sort((a, b) => a - b);
  const cmmOk = cmm.filter((x) => alertPriceOk(x, rec));
  const count = new Map(arr(r.counts).map((c) => [degreeOf(rec, c?.degree), c]).filter(([d]) => d));
  if (kind === "CONFLICT") {
    return [...count.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([d, c]) => ({ degree: d, key: `CONFLICT:${d}:${normalizeWaveCode(c.wave)}:${dirCode(c.direction)}:${cmmOk.join(",")}` }));
  }
  return arr(r.waveEnds).filter((w) => w?.view === "REACTION" && degreeOf(rec, w.degree)).map((w) => {
    const d = degreeOf(rec, w.degree), we = rec?.codeWaveEnds?.[d];
    return { degree: d, key: `REACTION:${d}:${normalizeWaveCode(count.get(d)?.wave)}:${Number.isFinite(we?.price) ? q4(we.price) : "none"}` };
  });
}
/** Back-compatible single key (joined per-degree keys). */
export const alertKeyV1 = (kind, rec) => alertKeysV1(kind, rec).map((x) => x.key).join("|");

/**
 * One plain line per kind, built ONLY from structured fields (Sentinel #761 round 3): degree, normalized wave code, direction, status,
 * enum codes and prices that passed the checks (never a number flagged as unsupported). No AI free text ever reaches the phone.
 */
export function alertTextV1(kind, rec) {
  const r = rec?.read || {};
  // Prints the checked price on the 0.25 tick (the facts / NEXT-row value it matched), never the AI's raw digits.
  const px = (x) => (alertPriceOk(x, rec) ? String(q4(x)) : "not published");
  const cmm = [...new Set(factPrices(r.changeMyMind).map(q4))].filter((x) => alertPriceOk(x, rec)).sort((a, b) => a - b);
  let body;
  if (kind === "EMERGENCY") {
    const e = r.emergency || {};
    const top = arr(e.recounts)[0];
    const why = WHY_WRONG.includes(e.whyWrong) ? e.whyWrong : "OTHER";
    body = `EMERGENCY (P16) — count gate ${["KILLED", "UNKNOWN", "OK"].includes(rec?.gate) ? rec.gate : "UNKNOWN"}; why the count was wrong: ${why}; ${arr(e.recounts).length} recount candidate(s)${top ? `; #1 must hold ${px(top.mustHold)}, kill ${px(top.kill)}, confirm ${px(top.confirm)}` : ""}.`;
  } else if (kind === "CONFLICT") {
    // One row per degree, exactly as in the dedupe keys (alertKeysV1: last row of a degree wins).
    const byDeg = new Map(arr(r.counts).map((c) => [degreeOf(rec, c?.degree), c]).filter(([d]) => d));
    const parts = [...byDeg.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, c]) => {
      const code = rec?.codeWaves?.[d];
      return `${d}: AI ${normalizeWaveCode(c.wave) ?? "-"} ${dirCode(c.direction) ?? ""} ${COUNT_STATUS.includes(c.status) ? c.status : ""} vs code ${code ? `${normalizeWaveCode(code.wave) ?? "-"} ${dirCode(code.direction) ?? ""}` : "none"}`.replace(/\s+/g, " ");
    });
    body = `AI disagrees with the code count — ${parts.join("; ") || "no degree named"}.${cmm.length ? ` Changes its mind at ${cmm.join(" / ")}.` : ""}`;
  } else {
    const waves = Object.fromEntries(arr(r.counts).map((c) => [degreeOf(rec, c?.degree), c?.wave]).filter(([d]) => d));
    body = arr(r.waveEnds).filter((x) => x?.view === "REACTION" && degreeOf(rec, x.degree)).map((x) => {
      const d = degreeOf(rec, x.degree), we = rec?.codeWaveEnds?.[d];
      const lv = arr(x.rollProposal?.levels).filter((v) => alertPriceOk(v, rec)).map(q4);
      return `${d} wave ${normalizeWaveCode(waves[d]) ?? "-"} wave-end REACTION${we && alertPriceOk(we.price, rec) ? ` at the code wave end ${we.price}` : ""}${lv.length ? ` — roll the fibs? NEXT ${lv.join(" / ")} (owner yes/no)` : ""}`;
    }).join("; ");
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
        out.skipped.push({ kind, reason: !keys.length ? "NO_LIVE_DEGREE" : keys.some(isNew) ? "DEGREE_COOLDOWN" : "SAME_STRUCTURE_RECENTLY_SENT" });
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
