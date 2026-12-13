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

export default { ENGINE29_TIMEFRAME_MS, timeframeMs, isBarFinished, finishedBars };
