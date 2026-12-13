// Engine 22 WAVE READER AI — when to read. PURE.
//   * Every 10m close, right after Engine 3's pictures are made (the picture job's onBuilt hook; pictures reused, never redrawn).
//   * Immediate extra reads on events, found by diffing a signature of the published wave-read-inputs:
//       STATUS_CHANGE      any #708 status element changed (same elements the status-change phone alerts walk)
//       GATE_EMERGENCY     the count gate moved into KILLED or UNKNOWN (or between them)
//       STANDDOWN_EXTREME  the stand-down low (high) since went ENGINE22_STANDDOWN_EXTREME_STEP beyond the last one read
//       ENGINE3_WAKE       Engine 3 took an extra picture (wakeNow)
//   * Never when Globex is closed (globexSessionV1, the same session clock the count gate and the P16 reminders use).
// First sight seeds silently (no burst on deploy).

import { collectStatusElementsV1 } from "../transition/statusChangeAlertsV1.js";
import { globexSessionV1 } from "../gate/countGateV1.js";
import { standDownSettingsV1 } from "../gate/standDownV1.js";

export const TRIGGERS = Object.freeze(["TEN_MIN_CLOSE", "STATUS_CHANGE", "GATE_EMERGENCY", "STANDDOWN_EXTREME", "ENGINE3_WAKE"]);
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

export const marketOpenV1 = (ms, session = globexSessionV1) => { try { return Boolean(session(ms)?.open); } catch { return false; } };

/** Signature of one wave-read-inputs body. */
export function eventSignatureV1(inputs) {
  if (!inputs || inputs.status !== "OK") return { ok: false, gate: inputs?.countGate?.status ?? "UNKNOWN", status: {}, sd: null };
  const status = {};
  for (const e of collectStatusElementsV1(inputs.fibLevels)) status[e.id] = e.sig;
  const sd = inputs.standDown?.active === true
    ? { key: inputs.standDown.episodeKey ?? inputs.standDown.sinceUtc ?? "?", low: num(inputs.standDown.lowSince?.price), high: num(inputs.standDown.highSince?.price) }
    : null;
  return { ok: true, gate: inputs.countGate?.status ?? "UNKNOWN", status, sd };
}

/**
 * Events between the last signature the reader acted on and now. Returns {events, next}.
 * `next` keeps the last read extremes so a slow grind alerts once per step, not once per bar.
 */
export function detectEventsV1(prev, cur, { env = process.env } = {}) {
  if (!cur) return { events: [], next: prev };
  if (!prev) return { events: [], next: cur }; // seed silently
  const events = [];
  const bad = (g) => g === "KILLED" || g === "UNKNOWN";
  if (bad(cur.gate) && cur.gate !== prev.gate) events.push({ trigger: "GATE_EMERGENCY", detail: `count gate ${prev.gate} -> ${cur.gate}` });
  if (cur.ok && prev.ok) {
    const changed = Object.keys(cur.status).filter((k) => k in prev.status && prev.status[k] !== cur.status[k]);
    const added = Object.keys(cur.status).filter((k) => !(k in prev.status));
    // A brand-new degree card (all its elements new) is seeded silently, like the #708 alerts; a new element on a known degree counts.
    const knownDeg = new Set(Object.keys(prev.status).map((k) => k.split(":")[0]));
    const addedKnown = added.filter((k) => knownDeg.has(k.split(":")[0]));
    if (changed.length || addedKnown.length) events.push({ trigger: "STATUS_CHANGE", detail: [...changed, ...addedKnown].slice(0, 6).join(", ") });
  }
  let next = { ...cur };
  if (cur.sd) {
    const step = standDownSettingsV1(env).extremeStep ?? 10;
    const p = prev.sd && prev.sd.key === cur.sd.key ? prev.sd : null;
    if (!p) next.sd = { ...cur.sd }; // new episode: seed (the GATE_EMERGENCY event covers its start)
    else {
      const lowHit = cur.sd.low !== null && p.low !== null && cur.sd.low <= p.low - step;
      const highHit = cur.sd.high !== null && p.high !== null && cur.sd.high >= p.high + step;
      if (lowHit || highHit) events.push({ trigger: "STANDDOWN_EXTREME", detail: lowHit ? `new low since stand down ${cur.sd.low}` : `new high since stand down ${cur.sd.high}` });
      next.sd = { key: p.key, low: lowHit ? cur.sd.low : p.low ?? cur.sd.low, high: highHit ? cur.sd.high : p.high ?? cur.sd.high };
    }
  }
  return { events, next };
}
