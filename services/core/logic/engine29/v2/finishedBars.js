// Engine 29 v2 — the ONE "finished bar" rule for every card (audit R3, issue #822).
//
// A bar is finished when its open time + its timeframe <= now. Bar `time` is
// the bar OPEN time in UTC milliseconds (what normalizeFuturesBars produces).
// Finished bars only, no lookahead: a bar still forming at `now` (or a bar
// from after `now` in a replay) is never returned. Each bar time is counted
// once (the first row for a time wins).
//
// SHADOW: used by the v2 lanes only. The old v1 lanes keep their own rules
// until cutover (Step 6).

import { isEsGlobexSessionOpen } from "../isEsGlobexSessionOpen.js";

export const ENGINE29_TIMEFRAME_MS = Object.freeze({
  "5m": 5 * 60 * 1000,
  "10m": 10 * 60 * 1000,
  "30m": 30 * 60 * 1000,
  "1h": 60 * 60 * 1000,
});

const finite = (x) => typeof x === "number" && Number.isFinite(x);
// null / "" are missing values, never 0.
const toNum = (x) => (x === null || x === undefined || x === "" ? NaN : Number(x));

export function timeframeMs(timeframe) {
  const ms = ENGINE29_TIMEFRAME_MS[timeframe];
  if (!ms) throw new Error(`engine29 finishedBars: unknown timeframe ${timeframe}`);
  return ms;
}

export function isBarFinished(bar, timeframe, now) {
  const t = toNum(bar?.time);
  return finite(t) && finite(Number(now)) && t + timeframeMs(timeframe) <= Number(now);
}

export function finishedBars(bars = [], timeframe, now = Date.now()) {
  const tf = timeframeMs(timeframe);
  const seen = new Set();
  const out = [];
  for (const b of Array.isArray(bars) ? bars : []) {
    const time = toNum(b?.time);
    const close = toNum(b?.close);
    if (!finite(time) || !finite(close) || !(time + tf <= Number(now)) || seen.has(time)) continue;
    seen.add(time);
    const row = { ...b, time, close };
    for (const k of ["open", "high", "low"]) if (finite(toNum(b?.[k]))) row[k] = Number(b[k]);
    out.push(row);
  }
  return out.sort((a, b) => a.time - b.time);
}

// Is Globex open at `t`? Accepts a gate returning a boolean or
// isEsGlobexSessionOpen's object ({ open }). An object is never "open" by
// itself (#848: the object was read as truthy, so the weekend counted as open).
export function globexOpenAt(sessionOpen, t) {
  const r = sessionOpen(t);
  return r === true || (r !== null && typeof r === "object" && r.open === true);
}

// Finished bars that should exist after `latestTime` but do not: bar slots up
// to the last one finished at `now` whose open time is in Globex hours. Trading
// time, not clock time (#848): the weekend and the daily 17:00-18:00 ET break
// are never counted as missing. Labelling only. null when no latest bar.
export const MISSING_SLOTS_SCAN_MAX = 5000;
export function missingSessionSlots(latestTime, now, timeframe, sessionOpen = isEsGlobexSessionOpen) {
  if (!finite(latestTime) || !finite(Number(now))) return null;
  const tf = timeframeMs(timeframe);
  const lastExpected = Math.floor(Number(now) / tf) * tf - tf;
  let missing = 0;
  for (let t = latestTime + tf, i = 0; t <= lastExpected && i < MISSING_SLOTS_SCAN_MAX; t += tf, i += 1) {
    if (globexOpenAt(sessionOpen, t)) missing += 1;
  }
  return missing;
}

export default { ENGINE29_TIMEFRAME_MS, timeframeMs, isBarFinished, finishedBars, globexOpenAt, missingSessionSlots };
