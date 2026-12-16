// Engine 29 v2 — 1H Bigger Picture card, SHADOW ONLY (issue #845; bigger
// swings + Engine 25 participation, issue #887, owner Dec 15 2026).
// Owner Dec 13 2026 11:41 AZ (ENGINE29.md "Card plan with Engine 18", row 5),
// rule (b) + (d), plus (owner Dec 15) Engine 25 1h participation as a check:
//
//   (b) price: two-sided swing structure on FINISHED ES 1h candles, on BIG
//       swings (#887): a swing counts only when the move into and out of it is
//       at least SWING_MIN_RANGE_MULT x the typical 1h range (average high-low
//       of the last TYPICAL_RANGE_WINDOW_BARS finished 1h bars, point in time).
//       Higher high + higher low = BUYERS; lower high + lower low = SELLERS.
//       A bounce in a downtrend (higher low, or small swings rising, still
//       under the last big swing high) = MIXED BOUNCE_IN_DOWNTREND; mirror
//       PULLBACK_IN_UPTREND. Location tiebreak: in the lower half of the last
//       big swing range it cannot read BUYERS (mirror SELLERS). Small FRACTAL_2
//       swings stay on the card (`smallSwings`) for display; they do not
//       decide structure.
//   participation (#887; source switched to Engine 25's v2 1h index card,
//       #919, owner Dec 16 2026 08:51 AZ): % of stocks up and % up-volume of
//       the last finished v2 hour (`all` view, stockParticipation.read1h),
//       read-only, equity hours only, never stale, never v1 numbers. Same
//       rule as before (60 / 40, both numbers agree, else MIXED); a MIXED
//       check casts no vote (owner Dec 16, #918).
//   (d) order flow: who controlled each finished hour by actual orders
//       (Engine 18 per-minute `bar.delta` summed over the hour's 60 minutes;
//       control read when >= 54 of 60 minutes have data, manager #846),
//       shown beside price. A null / missing `bar` is "no data", never zero.
//       As a CHECK it is a slot only (#887): always UNAVAILABLE
//       (ENGINE18_BAR_NOT_LIVE) until Engine 18 #835/#836 are live and wired.
//
// Verdict (`control`): 2 of the available checks must agree; structure alone
// = the structure read labelled STRUCTURE_ONLY; disagreement = MIXED.
//
// Small swing definition: the one used everywhere else in v2 (5m swings in
// recentLevels.js, `h1_swing` levels in buildLevelsTraps.js), FRACTAL_2: a
// swing high is a finished bar whose high is strictly above the highs of the
// SWING_STRENGTH (2) finished bars on each side (mirror for lows). It is
// confirmed only once the 2 bars after it have finished (no lookahead).
//
// Inputs: the anchor's finished 1h bars (already loaded, same contract; no
// new data call), this build's in-process Engine 18 read and this build's
// v2 stocks read (stockParticipation.js, the existing v2 read path). No forming bar,
// no ETF / FRED groups, not stress-only. Stateless: recomputed every build
// from finished bars, so nothing is counted twice.
//
// Evidence only: BUYERS / SELLERS describe who is in control, never an action.

import { finishedBars, ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";
import { SWING_STRENGTH } from "./recentLevels.js";
import { NOT_AVAILABLE } from "./readEngine18LevelRecord.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";
import { checkSourceClock } from "./clockSkew.js";
import { isEquitySessionOpenAz, EQUITY_SESSION_AZ } from "./equitySession.js";
import { STOCKS_SIDE_PCT, STOCKS_OTHER_SIDE_PCT, STOCKS_1H_MAX_AGE_MS, STOCKS_STATUS } from "./stockParticipation.js";

export { isEquitySessionOpenAz, EQUITY_SESSION_AZ };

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

// ---------- #887: big swings, participation, flow slot, verdict ----------

// A swing counts only when the move into and out of it is at least this many
// typical 1h ranges (owner start 1.5; locked at 2.0 Dec 15 2026 07:44 AZ).
export const SWING_MIN_RANGE_MULT = 2.0;
// Typical 1h range = average high - low of the last 24 finished 1h bars (24
// trading hours, the same window as `h1_swing` levels, #848), taken at the
// bar being read (point in time, no lookahead).
export const TYPICAL_RANGE_WINDOW_BARS = 24;
// Fewer finished bars than this: no typical range, no big swing yet.
export const TYPICAL_RANGE_MIN_BARS = 6;
export const BIG_SWING_DEFINITION = Object.freeze({
  name: "ZIGZAG_TYPICAL_RANGE",
  timeframe: "1h",
  minRangeMult: SWING_MIN_RANGE_MULT,
  typicalRangeWindowBars: TYPICAL_RANGE_WINDOW_BARS,
  text: `big swing high = highest finished 1h high since the last big swing low, confirmed when a later finished 1h bar trades at least ${SWING_MIN_RANGE_MULT} x the typical 1h range (average high-low of the last 24 finished 1h bars) below it (mirror for lows); so the move into and out of every big swing is at least ${SWING_MIN_RANGE_MULT} typical ranges`,
});

// #931 (owner Dec 16 2026 11:33 AZ): a higher / lower high or low within
// this many points of the one before counts as EQUAL (7,017.75 -> 7,018.75 is
// equal highs, not a higher high). Tolerance = the larger of EQUAL_SWING_PTS
// and EQUAL_SWING_RANGE_FRAC x the typical 1h range at the last finished bar
// (so a 1-tick difference is never a new high, and on wide days the tolerance
// grows with the bars). Starting values; owner tunes.
export const EQUAL_SWING_PTS = 2.0;
export const EQUAL_SWING_RANGE_FRAC = 0.1;
export function equalSwingTolerance(typicalRange) {
  return fin(typicalRange) ? Math.max(EQUAL_SWING_PTS, EQUAL_SWING_RANGE_FRAC * typicalRange) : EQUAL_SWING_PTS;
}

// Engine 25 1h participation (read-only). Owner start values Dec 15 2026;
// one source of truth since #919: the v2 stocks read's constants.
export const PARTICIPATION_SIDE_PCT = STOCKS_SIDE_PCT; // >= 60% up / up-volume = buyers' side
export const PARTICIPATION_OTHER_SIDE_PCT = STOCKS_OTHER_SIDE_PCT; // <= 40% = sellers' side; between = MIXED
// v2 1h older than 90 min = UNAVAILABLE (#919).
export const PARTICIPATION_MAX_AGE_MS = STOCKS_1H_MAX_AGE_MS;

// Verdict: this many available checks must read the same side.
export const CHECKS_TO_AGREE = 2;
export const ONE_HOUR_CONTROL = Object.freeze({ BUYERS: "BUYERS", SELLERS: "SELLERS", MIXED: "MIXED", UNKNOWN: "UNKNOWN" });
export const CHECK_STATUS = Object.freeze({ AVAILABLE: "AVAILABLE", UNAVAILABLE: "UNAVAILABLE" });
export const CONTROL_BASIS = Object.freeze({
  STRUCTURE_ONLY: "STRUCTURE_ONLY",
  STRUCTURE_OTHERS_SPLIT: "STRUCTURE_OTHERS_SPLIT", // owner Dec 16: a split (MIXED) stock / flow check casts no vote; structure decides
  CHECKS_AGREE: "CHECKS_AGREE",
  CHECKS_DISAGREE: "CHECKS_DISAGREE",
  NO_STRUCTURE: "NO_STRUCTURE",
});
export const STRUCTURE_REASON = Object.freeze({
  HIGHER_HIGHS_HIGHER_LOWS: "HIGHER_HIGHS_HIGHER_LOWS",
  LOWER_HIGHS_LOWER_LOWS: "LOWER_HIGHS_LOWER_LOWS",
  BOUNCE_IN_DOWNTREND: "BOUNCE_IN_DOWNTREND",
  PULLBACK_IN_UPTREND: "PULLBACK_IN_UPTREND",
  LOWER_HALF_OF_RANGE: "LOWER_HALF_OF_RANGE", // location tiebreak: cannot read BUYERS
  UPPER_HALF_OF_RANGE: "UPPER_HALF_OF_RANGE", // location tiebreak: cannot read SELLERS
  ABOVE_LAST_BIG_SWING_HIGH: "ABOVE_LAST_BIG_SWING_HIGH", // lower highs, but price is over the last one
  BELOW_LAST_BIG_SWING_LOW: "BELOW_LAST_BIG_SWING_LOW",
  EXPANDING_SWINGS: "EXPANDING_SWINGS", // higher high + lower low
  EQUAL_SWING: "EQUAL_SWING",
  NOT_ENOUGH_BIG_SWINGS: "NOT_ENOUGH_BIG_SWINGS",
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

function compare(last, prior, up, down, equal, tol = 0) {
  if (!last || !prior) return null;
  const d = last.price - prior.price;
  return d > tol ? up : d < -tol ? down : equal;
}

// Rule (b).
export function oneHourStructure(bars, equalTol = 0) {
  const { highs, lows } = oneHourSwings(bars);
  const [priorSwingHigh, lastSwingHigh] = [highs.at(-2) ?? null, highs.at(-1) ?? null];
  const [priorSwingLow, lastSwingLow] = [lows.at(-2) ?? null, lows.at(-1) ?? null];
  const highsRead = compare(lastSwingHigh, priorSwingHigh, "HIGHER_HIGH", "LOWER_HIGH", "EQUAL_HIGH", equalTol);
  const lowsRead = compare(lastSwingLow, priorSwingLow, "HIGHER_LOW", "LOWER_LOW", "EQUAL_LOW", equalTol);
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

// Typical 1h range at bar k: average high - low of the TYPICAL_RANGE_WINDOW_BARS
// finished bars ending at k (k included). Null with too few bars.
function typicalRangeAt(bars, k) {
  const from = Math.max(0, k - TYPICAL_RANGE_WINDOW_BARS + 1);
  if (k - from + 1 < TYPICAL_RANGE_MIN_BARS) return null;
  let sum = 0;
  for (let j = from; j <= k; j += 1) sum += bars[j].high - bars[j].low;
  return sum / (k - from + 1);
}

// Big swings on finished 1h bars (zigzag on the typical range), oldest first.
// A big swing high is the highest high since the last big swing low; it is
// confirmed by the first LATER finished bar whose low is at least
// SWING_MIN_RANGE_MULT x the typical range (at that bar) below it (mirror for
// lows). The bar that makes the extreme can never confirm it (order inside a
// bar is unknown). `developing` = the extreme of the leg in progress (not
// confirmed, never used for structure).
export function oneHourBigSwings(bars) {
  const pivots = [];
  let trend = null; // "UP" = last confirmed pivot was a low, tracking a high
  let hi = null, lo = null; // running extremes: { k, price }
  const point = (side, ext, k, range) => {
    const prev = pivots.at(-1) ?? null;
    return {
      side, price: ext.price, at: iso(bars[ext.k].time), confirmedAt: iso(bars[k].time + H_MS),
      typicalRange: r2(range), threshold: r2(range * SWING_MIN_RANGE_MULT),
      moveIn: prev ? r2(Math.abs(ext.price - prev.price)) : null,
    };
  };
  for (let k = 0; k < bars.length; k += 1) {
    const b = bars[k];
    const range = typicalRangeAt(bars, k);
    const thr = range === null ? null : range * SWING_MIN_RANGE_MULT;
    if (trend !== "DOWN") { // tracking a high (or no trend yet)
      if (!hi || b.high > hi.price) hi = { k, price: b.high };
    }
    if (trend !== "UP") { // tracking a low (or no trend yet)
      if (!lo || b.low < lo.price) lo = { k, price: b.low };
    }
    if (thr === null) continue;
    const highConfirmed = trend !== "DOWN" && hi && hi.k < k && hi.price - b.low >= thr;
    const lowConfirmed = trend !== "UP" && lo && lo.k < k && b.high - lo.price >= thr;
    if (highConfirmed && (!lowConfirmed || hi.k > lo.k)) {
      pivots.push(point("HIGH", hi, k, range));
      trend = "DOWN";
      // the leg down starts after the high: lowest low from the bar after it through k
      lo = null;
      for (let j = hi.k + 1; j <= k; j += 1) if (!lo || bars[j].low < lo.price) lo = { k: j, price: bars[j].low };
      hi = null;
    } else if (lowConfirmed) {
      pivots.push(point("LOW", lo, k, range));
      trend = "UP";
      hi = null;
      for (let j = lo.k + 1; j <= k; j += 1) if (!hi || bars[j].high > hi.price) hi = { k: j, price: bars[j].high };
      lo = null;
    }
  }
  const lastRange = bars.length ? typicalRangeAt(bars, bars.length - 1) : null;
  const ext = trend === "UP" ? hi : trend === "DOWN" ? lo : null;
  return {
    highs: pivots.filter((p) => p.side === "HIGH"),
    lows: pivots.filter((p) => p.side === "LOW"),
    pivots,
    developing: ext ? { side: trend === "UP" ? "HIGH" : "LOW", price: ext.price, at: iso(bars[ext.k].time), confirmed: false } : null,
    typicalRange: lastRange === null ? null : r2(lastRange),
    threshold: lastRange === null ? null : r2(lastRange * SWING_MIN_RANGE_MULT),
  };
}

// Small-swing (FRACTAL_2) signs of a bounce after big low `L` (mirror: a
// pullback after big high `H`): a confirmed small higher low after it, or a
// confirmed small swing high above the small swing high before it. "Higher" /
// "above" means by more than the equal-swing tolerance (#931).
function bounceAfter(small, low, tol = 0) {
  const t = Date.parse(low.at);
  const lows = small.lows.filter((s) => Date.parse(s.at) > t && s.price - low.price > tol);
  const highs = small.highs.filter((s) => Date.parse(s.at) > t);
  const lastHigh = highs.at(-1);
  const before = lastHigh ? small.highs.filter((s) => Date.parse(s.at) < Date.parse(lastHigh.at)).at(-1) : null;
  if (lows.length) return { sign: "SMALL_HIGHER_LOW", price: lows.at(-1).price, at: lows.at(-1).at };
  if (lastHigh && before && lastHigh.price - before.price > tol) return { sign: "SMALL_HIGHER_HIGH", price: lastHigh.price, prior: before.price, at: lastHigh.at };
  return null;
}
function pullbackAfter(small, high, tol = 0) {
  const t = Date.parse(high.at);
  const highs = small.highs.filter((s) => Date.parse(s.at) > t && high.price - s.price > tol);
  const lows = small.lows.filter((s) => Date.parse(s.at) > t);
  const lastLow = lows.at(-1);
  const before = lastLow ? small.lows.filter((s) => Date.parse(s.at) < Date.parse(lastLow.at)).at(-1) : null;
  if (highs.length) return { sign: "SMALL_LOWER_HIGH", price: highs.at(-1).price, at: highs.at(-1).at };
  if (lastLow && before && before.price - lastLow.price > tol) return { sign: "SMALL_LOWER_LOW", price: lastLow.price, prior: before.price, at: lastLow.at };
  return null;
}

// Rule (b) on big swings (#887). `close` = last finished 1h close.
export function oneHourBigStructure(bars) {
  const big = oneHourBigSwings(bars);
  const small = oneHourSwings(bars);
  // A leg in progress that has already traded past the last big swing on its
  // side is read as that side's newest swing (a lower low / higher high made
  // on finished bars; only its end is not known yet). Without this a
  // waterfall would keep the old structure until the next bounce.
  const highs = [...big.highs], lows = [...big.lows], pivots = [...big.pivots];
  const dev = big.developing;
  const beyond = dev && (dev.side === "LOW" ? lows.length && dev.price < lows.at(-1).price : highs.length && dev.price > highs.at(-1).price);
  if (beyond) {
    const p = { side: dev.side, price: dev.price, at: dev.at, confirmedAt: null, developing: true };
    (dev.side === "LOW" ? lows : highs).push(p);
    pivots.push(p);
  }
  const [priorSwingHigh, lastSwingHigh] = [highs.at(-2) ?? null, highs.at(-1) ?? null];
  const [priorSwingLow, lastSwingLow] = [lows.at(-2) ?? null, lows.at(-1) ?? null];
  // #931: within the equal-swing tolerance = EQUAL (not higher / lower).
  const equalTol = equalSwingTolerance(big.typicalRange);
  const highsRead = compare(lastSwingHigh, priorSwingHigh, "HIGHER_HIGH", "LOWER_HIGH", "EQUAL_HIGH", equalTol);
  const lowsRead = compare(lastSwingLow, priorSwingLow, "HIGHER_LOW", "LOWER_LOW", "EQUAL_LOW", equalTol);
  const close = bars.length ? bars.at(-1).close : null;
  const lastPivot = pivots.at(-1) ?? null;
  const S = ONE_HOUR_STRUCTURE, R = STRUCTURE_REASON;
  const range = lastSwingHigh && lastSwingLow ? {
    high: lastSwingHigh.price, low: lastSwingLow.price, mid: r2((lastSwingHigh.price + lastSwingLow.price) / 2),
    position: lastSwingHigh.price > lastSwingLow.price && fin(close) ? r2((close - lastSwingLow.price) / (lastSwingHigh.price - lastSwingLow.price)) : null,
  } : null;
  let structure, reason, sign = null;
  if (!highsRead || !lowsRead) { structure = S.NOT_ENOUGH_SWINGS; reason = R.NOT_ENOUGH_BIG_SWINGS; }
  else if (highsRead === "LOWER_HIGH" && lowsRead === "LOWER_LOW") {
    sign = lastPivot?.side === "LOW" ? bounceAfter(small, lastSwingLow, equalTol) : null;
    if (close > lastSwingHigh.price) { structure = S.MIXED; reason = R.ABOVE_LAST_BIG_SWING_HIGH; }
    else if (sign) { structure = S.MIXED; reason = R.BOUNCE_IN_DOWNTREND; }
    else if (range.position !== null && range.position > 0.5) { structure = S.MIXED; reason = R.UPPER_HALF_OF_RANGE; }
    else { structure = S.SELLERS; reason = R.LOWER_HIGHS_LOWER_LOWS; }
  } else if (highsRead === "HIGHER_HIGH" && lowsRead === "HIGHER_LOW") {
    sign = lastPivot?.side === "HIGH" ? pullbackAfter(small, lastSwingHigh, equalTol) : null;
    if (close < lastSwingLow.price) { structure = S.MIXED; reason = R.BELOW_LAST_BIG_SWING_LOW; }
    else if (sign) { structure = S.MIXED; reason = R.PULLBACK_IN_UPTREND; }
    else if (range.position !== null && range.position < 0.5) { structure = S.MIXED; reason = R.LOWER_HALF_OF_RANGE; }
    else { structure = S.BUYERS; reason = R.HIGHER_HIGHS_HIGHER_LOWS; }
  } else {
    structure = S.MIXED;
    reason = highsRead === "LOWER_HIGH" && lowsRead === "HIGHER_LOW"
      ? (lastPivot?.side === "LOW" ? R.BOUNCE_IN_DOWNTREND : R.PULLBACK_IN_UPTREND)
      : highsRead === "HIGHER_HIGH" && lowsRead === "LOWER_LOW" ? R.EXPANDING_SWINGS : R.EQUAL_SWING;
  }
  const smallRead = oneHourStructure(bars, equalTol);
  return {
    structure, structureReason: reason, highs: highsRead, lows: lowsRead,
    lastSwingHigh, priorSwingHigh, lastSwingLow, priorSwingLow,
    swingHighCount: highs.length, swingLowCount: lows.length,
    bigSwings: {
      definition: BIG_SWING_DEFINITION,
      typicalRange: big.typicalRange, threshold: big.threshold,
      equalSwingPts: r2(equalTol), equalSwingRule: { minPts: EQUAL_SWING_PTS, typicalRangeFrac: EQUAL_SWING_RANGE_FRAC },
      recent: big.pivots.slice(-6), developing: big.developing,
      lastRange: range, close, bounceOrPullbackSign: sign,
    },
    smallSwings: {
      definition: SWING_DEFINITION, decidesStructure: false,
      structure: smallRead.structure, highs: smallRead.highs, lows: smallRead.lows,
      lastSwingHigh: smallRead.lastSwingHigh, priorSwingHigh: smallRead.priorSwingHigh,
      lastSwingLow: smallRead.lastSwingLow, priorSwingLow: smallRead.priorSwingLow,
    },
  };
}

const unavailableCheck = (reason, extra = {}) => ({ status: CHECK_STATUS.UNAVAILABLE, side: null, reason, ...extra });
const pctSide = (x) => (x === null ? null : x >= PARTICIPATION_SIDE_PCT ? "BUYERS" : x <= PARTICIPATION_OTHER_SIDE_PCT ? "SELLERS" : "MIXED");

// Participation check from this build's v2 1h stocks read
// (stockParticipation.read1h, #919). The read already applied equity hours,
// finished-hour, 90-min staleness and the 60 / 40 side rule; this only maps
// it to a check. Never v1 numbers: no v2 read = UNAVAILABLE.
export function oneHourParticipationCheck(stocks1h, now) {
  if (!isEquitySessionOpenAz(now)) return unavailableCheck("EQUITY_SESSION_CLOSED");
  if (!stocks1h || typeof stocks1h !== "object") return unavailableCheck("V2_1H_NOT_LOADED");
  const base = { source: "ENGINE25_V2_1H", asOf: stocks1h.candleEndUtc ?? null, hourStartUtc: stocks1h.candleStartUtc ?? null, ageMinutes: stocks1h.ageMinutes ?? null };
  if (stocks1h.status !== STOCKS_STATUS.AVAILABLE) return unavailableCheck(stocks1h.reason ?? "V2_1H_UNAVAILABLE", base);
  const endMs = Date.parse(String(stocks1h.candleEndUtc ?? ""));
  if (!Number.isFinite(endMs) || endMs > Number(now)) return unavailableCheck("V2_1H_HOUR_NOT_FINISHED", base);
  if (Number(now) - endMs > PARTICIPATION_MAX_AGE_MS) return unavailableCheck("V2_1H_STALE", base);
  const breadthPct = num(stocks1h.breadthPct);
  const upVolumePct = num(stocks1h.upVolumePct);
  if (breadthPct === null || upVolumePct === null) return unavailableCheck("V2_1H_VALUE_MISSING", base);
  const breadthSide = pctSide(breadthPct), volumeSide = pctSide(upVolumePct);
  const side = breadthSide === volumeSide ? breadthSide : "MIXED";
  return {
    status: CHECK_STATUS.AVAILABLE, side, reason: null, ...base,
    breadthPct, upVolumePct, breadthSide, volumeSide,
    weakSectors: num(stocks1h.weakSectors), strongSectors: num(stocks1h.strongSectors),
    partialHour: stocks1h.partialHour === true,
    thresholds: { side: PARTICIPATION_SIDE_PCT, otherSide: PARTICIPATION_OTHER_SIDE_PCT },
  };
}

// Engine 18 flow check: slot only (#887). Always UNAVAILABLE until Engine 18
// #835/#836 are live and the per-hour delta is wired here.
export function oneHourFlowCheck() {
  return unavailableCheck("ENGINE18_BAR_NOT_LIVE", { wired: false, hour: null, delta: null, minutesWithData: null });
}

// Verdict from the checks. Structure must have a read; alone it is shown as
// STRUCTURE_ONLY. Otherwise a side needs CHECKS_TO_AGREE checks on it and no
// available check on the other side; anything else is MIXED.
export function oneHourControl(checks) {
  const C = ONE_HOUR_CONTROL, B = CONTROL_BASIS;
  if (checks.structure.status !== CHECK_STATUS.AVAILABLE) return { control: C.UNKNOWN, basis: B.NO_STRUCTURE };
  const all = Object.values(checks).filter((c) => c.status === CHECK_STATUS.AVAILABLE);
  if (all.length === 1) return { control: checks.structure.side, basis: B.STRUCTURE_ONLY };
  // Owner Dec 16 2026: a stock or flow check that is itself split (MIXED) casts
  // no vote. It is not a disagreement; the remaining checks decide.
  const avail = all.filter((c) => c === checks.structure || c.side === C.BUYERS || c.side === C.SELLERS);
  if (avail.length === 1) return { control: checks.structure.side, basis: B.STRUCTURE_OTHERS_SPLIT };
  for (const side of [C.BUYERS, C.SELLERS]) {
    const other = side === C.BUYERS ? C.SELLERS : C.BUYERS;
    const n = avail.filter((c) => c.side === side).length;
    if (n >= CHECKS_TO_AGREE && !avail.some((c) => c.side === other)) return { control: side, basis: B.CHECKS_AGREE };
  }
  return { control: C.MIXED, basis: B.CHECKS_DISAGREE };
}

const px = (x) => (fin(x) ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "?");
const REASON_TEXT = {
  HIGHER_HIGHS_HIGHER_LOWS: null,
  LOWER_HIGHS_LOWER_LOWS: null,
  BOUNCE_IN_DOWNTREND: "bounce in a downtrend",
  PULLBACK_IN_UPTREND: "pullback in an uptrend",
  LOWER_HALF_OF_RANGE: "price in the lower half of the last big swing range",
  UPPER_HALF_OF_RANGE: "price in the upper half of the last big swing range",
  ABOVE_LAST_BIG_SWING_HIGH: "price back over the last big swing high",
  BELOW_LAST_BIG_SWING_LOW: "price back under the last big swing low",
  EXPANDING_SWINGS: "higher high but lower low",
  EQUAL_SWING: "equal swing",
  NOT_ENOUGH_BIG_SWINGS: "not enough big 1h swings yet",
};
const CHECK_REASON_TEXT = {
  EQUITY_SESSION_CLOSED: "stock market closed",
  V2_1H_STALE: "stock data stale",
  V2_1H_NO_READING: "no v2 1h stock read",
  ENGINE18_BAR_NOT_LIVE: "order flow not live",
};

export function oneHourSummary({ control, basis }, price, checks) {
  const word = { BUYERS: "Buyers", SELLERS: "Sellers", MIXED: "Mixed", UNKNOWN: "Unknown" }[control];
  const parts = [];
  const H = price.lastSwingHigh, H0 = price.priorSwingHigh, L = price.lastSwingLow, L0 = price.priorSwingLow;
  if (H && H0 && L && L0) {
    const hw = { HIGHER_HIGH: "higher highs", LOWER_HIGH: "lower highs", EQUAL_HIGH: "equal highs" }[price.highs];
    const lw = { HIGHER_LOW: "higher lows", LOWER_LOW: "lower lows", EQUAL_LOW: "equal lows" }[price.lows];
    parts.push(`${hw} ${px(H0.price)} → ${px(H.price)}, ${lw} ${px(L0.price)} → ${px(L.price)}`);
  }
  const why = REASON_TEXT[price.structureReason];
  if (why) {
    const tail = price.structureReason === "BOUNCE_IN_DOWNTREND" && H ? `, still under ${px(H.price)}`
      : price.structureReason === "PULLBACK_IN_UPTREND" && L ? `, still over ${px(L.price)}` : "";
    parts.push(`${why}${tail}`);
  }
  const p = checks.participation;
  if (p.status === CHECK_STATUS.AVAILABLE) {
    const stocks = p.breadthPct >= 50 ? `${Math.round(p.breadthPct)}% of stocks up` : `${Math.round(100 - p.breadthPct)}% of stocks down`;
    const vol = p.upVolumePct >= 50 ? `${Math.round(p.upVolumePct)}% up-volume` : `${Math.round(100 - p.upVolumePct)}% down-volume`;
    parts.push(`${stocks}, ${vol}`);
  } else {
    parts.push(`stock participation n/a (${CHECK_REASON_TEXT[p.reason] ?? p.reason})`);
  }
  if (basis === CONTROL_BASIS.STRUCTURE_ONLY) parts.push("structure only");
  if (basis === CONTROL_BASIS.STRUCTURE_OTHERS_SPLIT) parts.push("stocks split, structure decides");
  if (basis === CONTROL_BASIS.CHECKS_DISAGREE) parts.push("checks disagree");
  return `${word}: ${parts.join("; ")}`;
}

export function resolveEngine29OneHour({
  bars1h = null, // { bars, contract, freshness }: the anchor's 1h bars (no new data call)
  engine18 = null, // in-process Engine 18 level-record read
  stocks1h = null, // #919: this build's v2 1h stocks read (stockParticipation.read1h), read-only
  now = Date.now(),
} = {}) {
  const base = {
    schema: ENGINE29_V2_ONE_HOUR_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    evaluatedAt: iso(Number(now)),
    swingDefinition: SWING_DEFINITION,
    bigSwingDefinition: BIG_SWING_DEFINITION,
  };
  const unavailable = (reason, extra = {}) => ({
    ...base, available: false, reason, structure: null, flow: NOT_AVAILABLE, agreement: ONE_HOUR_AGREEMENT.NO_FLOW, hours: [],
    control: ONE_HOUR_CONTROL.UNKNOWN, controlBasis: CONTROL_BASIS.NO_STRUCTURE, reasons: [reason], summary: `Unknown: ${reason}`, ...extra,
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

  const price = oneHourBigStructure(bars);
  const hours = bars.slice(-HOURS_SHOWN).map((b) => ({
    time: iso(b.time),
    closeTime: iso(b.time + H_MS),
    open: b.open, high: b.high, low: b.low, close: b.close,
    change: r2(b.close - b.open),
    flow: hourFlow(engine18, b.time, contract, now),
  }));
  const lastFlow = hours.at(-1).flow;
  const checks = {
    structure: price.structure === ONE_HOUR_STRUCTURE.NOT_ENOUGH_SWINGS
      ? unavailableCheck(price.structureReason)
      : { status: CHECK_STATUS.AVAILABLE, side: price.structure, reason: price.structureReason },
    participation: oneHourParticipationCheck(stocks1h, now),
    flow: oneHourFlowCheck(),
  };
  const verdict = oneHourControl(checks);
  const reasons = [
    verdict.basis,
    `STRUCTURE_${price.structureReason}`,
    `PARTICIPATION_${checks.participation.status === CHECK_STATUS.AVAILABLE ? checks.participation.side : checks.participation.reason}`,
    `FLOW_${checks.flow.reason}`,
    ...(freshness.stale ? ["H1_SOURCE_STALE"] : []),
  ];
  return {
    ...base,
    available: true,
    reason: null,
    contract,
    freshness,
    barCount: bars.length,
    ...price,
    control: verdict.control,
    controlBasis: verdict.basis,
    checks,
    reasons,
    summary: oneHourSummary(verdict, price, checks),
    hours,
    flow: lastFlow.status === FLOW_STATUS.COMPLETE
      ? { hour: hours.at(-1).time, delta: lastFlow.delta, minutesWithData: lastFlow.minutesWithData, coverage: lastFlow.coverage, control: lastFlow.control }
      : NOT_AVAILABLE,
    flowReason: lastFlow.status === FLOW_STATUS.COMPLETE ? null : lastFlow.reason,
    agreement: oneHourAgreement(price.structure, lastFlow),
  };
}

export default resolveEngine29OneHour;
