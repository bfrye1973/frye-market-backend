// Engine 29 v2 — shared RANGE detector, SHADOW ONLY (issue #913, owner Dec 15
// 2026, widened Dec 16 07:04 AZ).
//
// Answers one question: is ES moving sideways in a box right now, and where is
// the box? Used by the ES Active Move card (phase STALLED_IN_RANGE /
// INSIDE_RANGE) and the Live 10m Read card (RANGE). Pure function of the bars
// passed in; no memory, no data call, no lookahead (finished bars only, the
// shared finishedBars rule).
//
// Rule (named constants below):
//   1. Typical 30m range = average high-low of the last RANGE_TYPICAL_BARS
//      finished 30m bars (24 trading hours).
//   2. Box = the longest run of the newest finished 30m bars whose combined
//      high-low is <= RANGE_MAX_WIDTH_MULT x the typical 30m range.
//   3. The box must last at least RANGE_MIN_BARS finished 30m bars.
//   4. Both sides are touched: a bar touches the top when its high is within
//      RANGE_TOUCH_FRAC of the box width from the box high (mirror for the
//      bottom); in time order, the touched side must change at least
//      RANGE_MIN_SIDE_SWITCHES times (bottom -> top -> bottom, or mirror). A
//      steady grind (bottom early, top late) is one switch: not a range. A bar
//      touching both sides counts both, the side nearer its open first. When the longest run fails this
//      only because its oldest bars are the end of the leg into the box, those
//      bars are dropped one at a time (never below RANGE_MIN_BARS).
//   5. Finished 5m bars after the newest finished 30m bar (same contract
//      only): any 5m close outside the box ends it (TRENDING,
//      CLOSED_OUTSIDE_BOX_5M) until the next 30m bar re-draws the box.
//
// Output: { state: RANGING | TRENDING | UNAVAILABLE, high, low, since, bars }
// (+ detail). high / low / since / bars are null unless RANGING; the window
// that was tested is always in `window`.
// Evidence only: no buy / sell words, no vote.

import { finishedBars, ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";

export const ENGINE29_V2_RANGE_SCHEMA = "engine29.vnext.range.v1";

// Starting values (issue #913; replay Dec 14-16 2026 in the PR). Owner tunes.
export const RANGE_MAX_WIDTH_MULT = 2.0; // box no wider than 2.0 x typical 30m range
export const RANGE_MIN_BARS = 6; // at least 6 finished 30m bars (3 trading hours)
export const RANGE_TYPICAL_BARS = 48; // typical range from the last 48 finished 30m bars (24 trading hours)
export const RANGE_MIN_TYPICAL_BARS = 12; // fewer finished 30m bars than this = UNAVAILABLE
export const RANGE_TOUCH_FRAC = 0.25; // within 25% of the box width from an edge = touch
export const RANGE_MIN_SIDE_SWITCHES = 2; // bottom -> top -> bottom (or mirror) at least

export const ENGINE29_RANGE_CONSTANTS = Object.freeze({
  RANGE_MAX_WIDTH_MULT,
  RANGE_MIN_BARS,
  RANGE_TYPICAL_BARS,
  RANGE_MIN_TYPICAL_BARS,
  RANGE_TOUCH_FRAC,
  RANGE_MIN_SIDE_SWITCHES,
});

export const RANGE_STATES = Object.freeze({ RANGING: "RANGING", TRENDING: "TRENDING", UNAVAILABLE: "UNAVAILABLE" });

export const RANGE_REASONS = Object.freeze({
  BOX_HELD: "BOX_HELD",
  NOT_ENOUGH_30M_BARS: "NOT_ENOUGH_30M_BARS",
  TYPICAL_RANGE_UNKNOWN: "TYPICAL_RANGE_UNKNOWN",
  BOX_TOO_SHORT: "BOX_TOO_SHORT",
  ONE_SIDED: "ONE_SIDED", // the box was not touched on both sides (a grind)
  CLOSED_OUTSIDE_BOX_5M: "CLOSED_OUTSIDE_BOX_5M",
});

const BAR_30M = ENGINE29_TIMEFRAME_MS["30m"];
const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const ok = (b) => Number.isFinite(b?.high) && Number.isFinite(b?.low);

// Touch sides in time order, collapsed ("BOTTOM","TOP","BOTTOM" ...).
function touchPath(window, high, low, frac) {
  const tol = frac * (high - low);
  const path = [];
  let top = 0;
  let bottom = 0;
  for (const b of window) {
    const t = b.high >= high - tol;
    const d = b.low <= low + tol;
    if (t) top += 1;
    if (d) bottom += 1;
    if (!t && !d) continue;
    // A bar touching both sides crossed the box inside the bar: the side
    // nearer its open came first (usual OHLC path assumption).
    const sides = !(t && d) ? [t ? "TOP" : "BOTTOM"]
      : Number.isFinite(b.open) && b.high - b.open < b.open - b.low ? ["TOP", "BOTTOM"] : ["BOTTOM", "TOP"];
    for (const side of sides) if (path.at(-1) !== side) path.push(side);
  }
  return { top, bottom, sideSwitches: Math.max(0, path.length - 1), path };
}

// 5m bars after the newest finished 30m bar: the first close outside the box.
function fiveMinuteCheck({ bars5m, contract30m, fromMs, high, low, now }) {
  if (!bars5m) return { used: false, reason: "ES_5M_NOT_GIVEN", closedOutside: null };
  if (bars5m.available === false) return { used: false, reason: bars5m.reason || "ES_5M_UNAVAILABLE", closedOutside: null };
  const c5 = normalizeEsContract(bars5m.contract);
  if (!c5 || (contract30m && c5 !== contract30m)) return { used: false, reason: "ES_5M_CONTRACT_DIFFERS_FROM_30M", closedOutside: null };
  const after = finishedBars(bars5m.bars, "5m", now).filter((b) => b.time >= fromMs);
  for (const b of after) {
    if (b.close > high || b.close < low) {
      return { used: true, reason: null, barsChecked: after.length, closedOutside: { side: b.close > high ? "ABOVE" : "BELOW", barTime: iso(b.time), close: b.close } };
    }
  }
  return { used: true, reason: null, barsChecked: after.length, closedOutside: null, latestClose: after.at(-1)?.close ?? null, latestBarTime: iso(after.at(-1)?.time) };
}

/**
 * @param {object} p
 * @param {Array} p.bars30m  30m bars (any order; only finished bars by `now` are used)
 * @param {object|null} p.bars5m  { available, contract, bars } (foundations' loadEs5mBars result), optional
 * @param {string|null} p.contract  contract of the 30m bars
 * @param {number} p.now
 * @param {object} p.constants  overrides (research / tests only)
 */
export function detectEngine29Range({ bars30m = [], bars5m = null, contract = null, now = Date.now(), constants = {} } = {}) {
  const K = { ...ENGINE29_RANGE_CONSTANTS, ...constants };
  const contract30m = normalizeEsContract(contract);
  const b30 = finishedBars(bars30m, "30m", now).filter(ok);
  const latest = b30.at(-1) ?? null;
  const base = {
    schema: ENGINE29_V2_RANGE_SCHEMA,
    shadowOnly: true,
    evaluatedAt: new Date(now).toISOString(),
    contract: contract30m,
    high: null, low: null, since: null, bars: null,
    lastFinished30mBarTime: iso(latest?.time),
    constants: K,
  };
  if (b30.length < K.RANGE_MIN_TYPICAL_BARS) {
    return { ...base, state: RANGE_STATES.UNAVAILABLE, reason: RANGE_REASONS.NOT_ENOUGH_30M_BARS, finished30mBars: b30.length, window: null };
  }
  const recent = b30.slice(-K.RANGE_TYPICAL_BARS);
  const typical = recent.reduce((s, b) => s + (b.high - b.low), 0) / recent.length;
  if (!(typical > 0)) return { ...base, state: RANGE_STATES.UNAVAILABLE, reason: RANGE_REASONS.TYPICAL_RANGE_UNKNOWN, window: null };
  const maxWidth = K.RANGE_MAX_WIDTH_MULT * typical;

  // Longest run of the newest bars inside maxWidth.
  let start = b30.length;
  for (let i = b30.length - 1, h = -Infinity, l = Infinity; i >= 0; i -= 1) {
    h = Math.max(h, b30[i].high);
    l = Math.min(l, b30[i].low);
    if (h - l > maxWidth) break;
    start = i;
  }
  // The oldest bars of that run can be the end of the leg into the box (one
  // side only). Drop them one at a time (never below RANGE_MIN_BARS) until
  // both sides are touched; the longest run that passes is the box.
  const boxOf = (from) => {
    const w = b30.slice(from);
    const high = Math.max(...w.map((b) => b.high));
    const low = Math.min(...w.map((b) => b.low));
    return { w, high, low, touches: touchPath(w, high, low, K.RANGE_TOUCH_FRAC) };
  };
  let box = start < b30.length ? boxOf(start) : null;
  for (let from = start + 1; box && box.touches.sideSwitches < K.RANGE_MIN_SIDE_SWITCHES && b30.length - from >= K.RANGE_MIN_BARS; from += 1) {
    const next = boxOf(from);
    if (next.touches.sideSwitches >= K.RANGE_MIN_SIDE_SWITCHES) box = next;
  }
  const win = box?.w ?? [];
  const high = box?.high ?? null;
  const low = box?.low ?? null;
  const touches = box?.touches ?? { top: 0, bottom: 0, sideSwitches: 0, path: [] };
  const window = win.length
    ? { high, low, since: iso(win[0].time), bars: win.length, width: r2(high - low), touches }
    : null;
  const detail = { typical30mRange: r2(typical), maxWidth: r2(maxWidth), window };

  if (win.length < K.RANGE_MIN_BARS) return { ...base, ...detail, state: RANGE_STATES.TRENDING, reason: RANGE_REASONS.BOX_TOO_SHORT, fiveMinute: null };
  if (touches.sideSwitches < K.RANGE_MIN_SIDE_SWITCHES) return { ...base, ...detail, state: RANGE_STATES.TRENDING, reason: RANGE_REASONS.ONE_SIDED, fiveMinute: null };

  const fiveMinute = fiveMinuteCheck({ bars5m, contract30m, fromMs: latest.time + BAR_30M, high, low, now });
  if (fiveMinute.closedOutside) {
    return { ...base, ...detail, state: RANGE_STATES.TRENDING, reason: RANGE_REASONS.CLOSED_OUTSIDE_BOX_5M, fiveMinute };
  }
  return {
    ...base,
    ...detail,
    state: RANGE_STATES.RANGING,
    reason: RANGE_REASONS.BOX_HELD,
    high, low, since: window.since, bars: window.bars,
    fiveMinute,
  };
}

// Is `price` inside a RANGING box (edges included)?
export function insideRange(range, price) {
  return range?.state === RANGE_STATES.RANGING && Number.isFinite(price) && price <= range.high && price >= range.low;
}

export default detectEngine29Range;
