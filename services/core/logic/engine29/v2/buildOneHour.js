// Engine 29 v2 — 1H Bigger Picture card, SHADOW ONLY (issue #845).
// Owner Dec 13 2026 11:41 AZ (ENGINE29.md "Card plan with Engine 18", row 5),
// rule (b) + (d):
//
//   (b) price: two-sided swing structure on FINISHED ES 1h candles.
//       higher high + higher low = BUYERS; lower high + lower low = SELLERS;
//       anything else = MIXED (fewer than two swing highs or two swing lows =
//       NOT_ENOUGH_SWINGS). The last two swing highs / lows used are shown.
//   (d) order flow: who controlled each finished hour by actual orders
//       (Engine 18 per-minute `bar.delta` summed over the hour's 60 minutes;
//       control read when >= 54 of 60 minutes have data, manager #846),
//       shown beside price. A null / missing `bar` is "no data", never zero.
//       Until Engine 18 #835/#836 are live no record carries `bar`, so
//       `flow` = NOT_AVAILABLE and `agreement` = NO_FLOW.
//
// Swing definition: the one used everywhere else in v2 (5m swings in
// recentLevels.js, `h1_swing` levels in buildLevelsTraps.js), FRACTAL_2: a
// swing high is a finished bar whose high is strictly above the highs of the
// SWING_STRENGTH (2) finished bars on each side (mirror for lows). It is
// confirmed only once the 2 bars after it have finished (no lookahead).
//
// Inputs: the anchor's finished 1h bars (already loaded, same contract; no
// new data call) and this build's in-process Engine 18 read. No forming bar,
// no ETF / FRED groups, not stress-only. Stateless: recomputed every build
// from finished bars, so nothing is counted twice.
//
// Evidence only: BUYERS / SELLERS describe who is in control, never an action.

import { finishedBars, ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";
import { SWING_STRENGTH } from "./recentLevels.js";
import { NOT_AVAILABLE } from "./readEngine18LevelRecord.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";

export const ENGINE29_V2_ONE_HOUR_SCHEMA = "engine29.vnext.oneHour.v1";
export const SWING_DEFINITION = Object.freeze({
  name: "FRACTAL_2",
  strength: SWING_STRENGTH,
  timeframe: "1h",
  text: "swing high = finished 1h bar whose high is strictly above the highs of the 2 finished bars on each side (mirror for lows); confirmed when the 2 bars after it have finished",
});
export const HOURS_SHOWN = 6;
export const MINUTES_PER_HOUR = 60;
// Manager Dec 13 2026 (#846): hour control is read when at least 54 of 60
// minutes (90%) have Engine 18 bar data; below that the hour is PARTIAL.
export const MIN_FLOW_MINUTES_FOR_CONTROL = 54;

export const ONE_HOUR_STRUCTURE = Object.freeze({
  BUYERS: "BUYERS",
  SELLERS: "SELLERS",
  MIXED: "MIXED",
  NOT_ENOUGH_SWINGS: "NOT_ENOUGH_SWINGS",
});
export const FLOW_STATUS = Object.freeze({
  COMPLETE: "COMPLETE", // >= MIN_FLOW_MINUTES_FOR_CONTROL minutes have Engine 18 bar data
  PARTIAL: "PARTIAL", // fewer minutes with data: delta shown, no control read
  NOT_AVAILABLE,
});
export const ONE_HOUR_AGREEMENT = Object.freeze({
  AGREE: "AGREE",
  DISAGREE: "DISAGREE", // early warning
  NO_FLOW: "NO_FLOW",
  NOT_COMPARED: "NOT_COMPARED", // flow exists but price has no side (MIXED / not enough swings) or flow is even
});

const H_MS = ENGINE29_TIMEFRAME_MS["1h"];
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const r2 = (x) => Math.round(x * 100) / 100;

// Confirmed FRACTAL_2 swings on finished 1h bars, oldest first.
export function oneHourSwings(bars, n = SWING_STRENGTH) {
  const highs = [], lows = [];
  for (let i = n; i < bars.length - n; i += 1) {
    const side = [...bars.slice(i - n, i), ...bars.slice(i + 1, i + 1 + n)];
    const confirmedAt = iso(bars[i + n].time + H_MS);
    if (side.every((b) => bars[i].high > b.high)) highs.push({ price: bars[i].high, at: iso(bars[i].time), confirmedAt });
    if (side.every((b) => bars[i].low < b.low)) lows.push({ price: bars[i].low, at: iso(bars[i].time), confirmedAt });
  }
  return { highs, lows };
}

function compare(last, prior, up, down, equal) {
  if (!last || !prior) return null;
  return last.price > prior.price ? up : last.price < prior.price ? down : equal;
}

// Rule (b).
export function oneHourStructure(bars) {
  const { highs, lows } = oneHourSwings(bars);
  const [priorSwingHigh, lastSwingHigh] = [highs.at(-2) ?? null, highs.at(-1) ?? null];
  const [priorSwingLow, lastSwingLow] = [lows.at(-2) ?? null, lows.at(-1) ?? null];
  const highsRead = compare(lastSwingHigh, priorSwingHigh, "HIGHER_HIGH", "LOWER_HIGH", "EQUAL_HIGH");
  const lowsRead = compare(lastSwingLow, priorSwingLow, "HIGHER_LOW", "LOWER_LOW", "EQUAL_LOW");
  const S = ONE_HOUR_STRUCTURE;
  const structure = !highsRead || !lowsRead ? S.NOT_ENOUGH_SWINGS
    : highsRead === "HIGHER_HIGH" && lowsRead === "HIGHER_LOW" ? S.BUYERS
    : highsRead === "LOWER_HIGH" && lowsRead === "LOWER_LOW" ? S.SELLERS
    : S.MIXED;
  return { structure, highs: highsRead, lows: lowsRead, lastSwingHigh, priorSwingHigh, lastSwingLow, priorSwingLow, swingHighCount: highs.length, swingLowCount: lows.length };
}

// Rule (d) for the hour that opens at `hourOpenMs`: Engine 18 minutes with
// t (minute close, unix s) in (open, open + 1h], same contract only. A minute
// without a usable `bar.delta` is no data (never zero).
export function hourFlow(engine18, hourOpenMs, contract, now = Infinity) {
  const records = Array.isArray(engine18?.records) ? engine18.records : [];
  if (!records.some((r) => r && Object.prototype.hasOwnProperty.call(r, "bar"))) {
    return { status: NOT_AVAILABLE, reason: "ENGINE18_BAR_NOT_LIVE", delta: null, minutesWithData: 0, coverage: 0, control: null };
  }
  const fromS = hourOpenMs / 1000, toS = fromS + H_MS / 1000;
  const seen = new Set();
  let delta = 0, minutes = 0, otherContract = 0;
  for (const r of records) {
    if (!r || !Number.isSafeInteger(r.t) || r.t <= fromS || r.t > toS || seen.has(r.t)) continue;
    const recordedAt = num(r.recordedAt);
    if (recordedAt === null || recordedAt > Number(now) / 1000) continue; // recorded after `now` (or unknown): never used
    if (normalizeEsContract(r.contract) !== contract) { otherContract += 1; continue; }
    const d = num(r.bar?.delta);
    if (d === null) continue;
    seen.add(r.t);
    delta += d;
    minutes += 1;
  }
  if (!minutes) {
    return { status: NOT_AVAILABLE, reason: otherContract ? "ENGINE18_CONTRACT_DIFFERS" : "NO_ENGINE18_BARS_IN_HOUR", delta: null, minutesWithData: 0, coverage: 0, control: null };
  }
  const complete = minutes >= MIN_FLOW_MINUTES_FOR_CONTROL;
  return {
    status: complete ? FLOW_STATUS.COMPLETE : FLOW_STATUS.PARTIAL,
    reason: complete ? null : "MINUTES_WITHOUT_DATA",
    delta: r2(delta),
    minutesWithData: minutes,
    coverage: r2(minutes / MINUTES_PER_HOUR),
    control: !complete ? null : delta > 0 ? "BUYERS" : delta < 0 ? "SELLERS" : "EVEN",
  };
}

export function oneHourAgreement(structure, flow) {
  const A = ONE_HOUR_AGREEMENT;
  if (!flow || flow.status !== FLOW_STATUS.COMPLETE) return A.NO_FLOW;
  if ((structure !== "BUYERS" && structure !== "SELLERS") || flow.control === "EVEN") return A.NOT_COMPARED;
  return flow.control === structure ? A.AGREE : A.DISAGREE;
}

export function resolveEngine29OneHour({
  bars1h = null, // { bars, contract, freshness }: the anchor's 1h bars (no new data call)
  engine18 = null, // in-process Engine 18 level-record read
  now = Date.now(),
} = {}) {
  const base = {
    schema: ENGINE29_V2_ONE_HOUR_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    evaluatedAt: iso(Number(now)),
    swingDefinition: SWING_DEFINITION,
  };
  const unavailable = (reason, extra = {}) => ({
    ...base, available: false, reason, structure: null, flow: NOT_AVAILABLE, agreement: ONE_HOUR_AGREEMENT.NO_FLOW, hours: [], ...extra,
  });
  if (!bars1h || !Array.isArray(bars1h.bars) || !bars1h.bars.length) return unavailable("H1_BARS_NOT_LOADED");
  const contract = normalizeEsContract(bars1h.contract);
  if (!contract) return unavailable("H1_CONTRACT_UNKNOWN");
  const bars = finishedBars(bars1h.bars, "1h", now).filter((b) => fin(b.open) && fin(b.high) && fin(b.low));
  if (!bars.length) return unavailable("H1_NO_FINISHED_BARS", { contract });

  const last = bars.at(-1);
  const sourceStatus = bars1h.freshness?.status ?? null;
  const freshness = {
    sourceStatus,
    lastFinishedBarTime: iso(last.time),
    lastFinishedBarClose: iso(last.time + H_MS),
    ageMinutes: Math.round((Number(now) - (last.time + H_MS)) / 60000),
    stale: sourceStatus === "STALE" || sourceStatus === "MISSING",
  };

  const price = oneHourStructure(bars);
  const hours = bars.slice(-HOURS_SHOWN).map((b) => ({
    time: iso(b.time),
    closeTime: iso(b.time + H_MS),
    open: b.open, high: b.high, low: b.low, close: b.close,
    change: r2(b.close - b.open),
    flow: hourFlow(engine18, b.time, contract, now),
  }));
  const lastFlow = hours.at(-1).flow;
  return {
    ...base,
    available: true,
    reason: null,
    contract,
    freshness,
    barCount: bars.length,
    ...price,
    hours,
    flow: lastFlow.status === FLOW_STATUS.COMPLETE
      ? { hour: hours.at(-1).time, delta: lastFlow.delta, minutesWithData: lastFlow.minutesWithData, coverage: lastFlow.coverage, control: lastFlow.control }
      : NOT_AVAILABLE,
    flowReason: lastFlow.status === FLOW_STATUS.COMPLETE ? null : lastFlow.reason,
    agreement: oneHourAgreement(price.structure, lastFlow),
  };
}

export default resolveEngine29OneHour;
