// Engine 29 v2 — ES Active Move card, SHADOW ONLY (issue #824, card 1 of the
// locked card rebuild plan).
//
// State comes ONLY from the live 30m Parent (resolveDirectionalMoveParent);
// this file never changes the Parent rule. It adds what the Parent does not
// keep:
//   - start price: the close of the anchor bar of the 30m window that
//     established the move, recorded once (with its contract) and kept until
//     the move ends
//   - best price so far: best HIGH (UP) / best LOW (DOWN) after the start bar,
//     and the latest close, on finished ES 5m bars (foundations, same
//     contract); finished 30m bars as a labelled fallback when 5m is missing,
//     refused or stale (manager, #825)
//   - points: start -> best, start -> latest finished close, give-back from best
//   - when the move was established, and when / why it ended
//   - contract roll: prices of two contracts are never mixed (manager, #825)
//
// Memory lives in its own small state file (activeMoveStore.js), never read
// back from the published output. Finished bars only, no lookahead.
// Evidence only: no buy / sell words, no vote.

import { finishedBars, missingSessionSlots, ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";
import { ENGINE29_MOVE_CHARACTER_DEFAULTS } from "../tacticalCharacter/moveCharacterConstants.js";
import { isEsGlobexSessionOpen } from "../isEsGlobexSessionOpen.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";
import { detectEngine29Range, RANGE_STATES, ENGINE29_RANGE_CONSTANTS } from "./rangeDetector.js";
import { roundNumberForBox } from "./roundNumber.js";

export const ENGINE29_V2_ACTIVE_MOVE_SCHEMA = "engine29.vnext.activeMove.v1";
export const ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA = "engine29.vnext.activeMove.memory.v1";

// Labelling only: the card is marked stale when two or more 30m bars that
// should have finished during Globex hours are missing (one bar of provider
// delay is tolerated).
export const ACTIVE_MOVE_STALE_MISSING_BARS = 2;

export const ACTIVE_MOVE_STATES = Object.freeze({ UP: "UP", DOWN: "DOWN", NONE: "NONE" });

export const ACTIVE_MOVE_PRICE_SOURCES = Object.freeze({
  ES_5M: "FINISHED_ES_5M_BARS",
  ES_30M_FALLBACK: "FINISHED_ES_30M_BARS_FALLBACK",
});

export const ACTIVE_MOVE_END_REASONS = Object.freeze({
  GIVE_BACK: "GIVE_BACK", // Parent invalidated by a completed 30m retracement from its best close
  OPPOSITE_MOVE: "OPPOSITE_MOVE", // Parent reversed by a qualified opposite 30m move
  NO_FRESH_30M_DATA: "NO_FRESH_30M_DATA", // Parent failed closed (stale / missing 30m)
  CONTRACT_ROLL: "CONTRACT_ROLL", // bars are now from another contract than the start price
  PARENT_NOT_ACTIVE: "PARENT_NOT_ACTIVE", // ended while this card was not built (cause unknown)
});

// #913 (owner Dec 15 2026, widened Dec 16): the move's PHASE, separate from
// `state`. `state` (UP / DOWN / NONE) keeps its meaning and the 30m give-back
// rule still ends the move officially; the phase only says how the move is
// doing now. Priority when several apply: FADING > INSIDE_RANGE >
// STALLED_IN_RANGE > RUNNING (all that apply are in `phaseFlags`).
export const ACTIVE_MOVE_PHASES = Object.freeze({
  RUNNING: "RUNNING",
  STALLED_IN_RANGE: "STALLED_IN_RANGE", // no new best for ACTIVE_MOVE_STALL_BARS finished 30m bars + price in a detected range
  INSIDE_RANGE: "INSIDE_RANGE", // no finished close yet past the range the move started in
  FADING: "FADING", // give-back from best > ACTIVE_MOVE_FADE_GIVEBACK_FRAC of start -> best
  // #931 (owner Dec 16 2026 11:32 AZ): no active move (state NONE) while ES is
  // trading = price is negotiating in a box ("yellow, sit on your hands").
  // The only phase of a NONE card; `negotiation` holds the box.
  NEGOTIATING: "NEGOTIATING",
});
// #931: where the NEGOTIATING box comes from (`negotiation.source`).
export const NEGOTIATION_SOURCES = Object.freeze({
  RANGE_DETECTOR: "RANGE_DETECTOR", // the shared range detector says RANGING (#913)
  SINCE_LAST_MOVE_ENDED: "SINCE_LAST_MOVE_ENDED", // finished price bars since the 30m bar that ended the last move
  LAST_60_MIN: "LAST_60_MIN", // no ended move known: the last 60 min of finished price bars
});
// #931: with no ended move, the box is the last 60 minutes of finished bars.
export const NEGOTIATION_FALLBACK_MS = 60 * 60 * 1000;
// Starting values (#913; replay Dec 14-16 in the PR). Owner tunes.
export const ACTIVE_MOVE_STALL_BARS = 2; // 1 trading hour of finished 30m bars without a new best
export const ACTIVE_MOVE_FADE_GIVEBACK_FRAC = 0.5; // owner: "more than 50%"

// #856: ended moves kept for point-in-time lookups (Levels & Traps relation
// to the move). Bounded; the newest are kept.
export const ACTIVE_MOVE_HISTORY_MAX = 50;

const BAR_MS = ENGINE29_TIMEFRAME_MS["30m"];
const BARS_BACK = ENGINE29_MOVE_CHARACTER_DEFAULTS.directionalMoveBarsBack;

const num = (x) => (x === null || x === undefined || x === "" ? NaN : Number(x));
const fin = (x) => Number.isFinite(num(x));
const toMs = (t) => {
  if (t === null || t === undefined || t === "") return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : Date.parse(String(t));
};
const iso = (t) => (Number.isFinite(toMs(t)) ? new Date(toMs(t)).toISOString() : null);
const round2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const sameTime = (a, b) => Number.isFinite(toMs(a)) && toMs(a) === toMs(b);
const isDir = (d) => d === ACTIVE_MOVE_STATES.UP || d === ACTIVE_MOVE_STATES.DOWN;

// Which finished bars give best price / latest close this build: ES 5m
// (foundations) when available, in the same contract as the 30m bars and not
// stale; otherwise the Parent's own finished 30m bars, labelled.
function priceBarsFor({ bars5m, b30, contract30m, now }) {
  const c5 = normalizeEsContract(bars5m?.contract);
  const why = !bars5m ? "ES_5M_NOT_LOADED"
    : bars5m.available !== true ? bars5m.reason || "ES_5M_UNAVAILABLE"
    : !c5 || (contract30m && c5 !== contract30m) ? "ES_5M_CONTRACT_DIFFERS_FROM_30M"
    : bars5m.freshness?.status === "STALE" ? "ES_5M_STALE"
    : null;
  const five = why ? [] : finishedBars(bars5m.bars, "5m", now);
  if (!why && five.length) {
    return { source: ACTIVE_MOVE_PRICE_SOURCES.ES_5M, fallbackReason: null, tfMs: ENGINE29_TIMEFRAME_MS["5m"], bars: five, contract: c5 };
  }
  return { source: ACTIVE_MOVE_PRICE_SOURCES.ES_30M_FALLBACK, fallbackReason: why || "ES_5M_NO_FINISHED_BARS", tfMs: BAR_MS, bars: b30, contract: contract30m };
}

// Start price for a move seen for the first time.
// 1) The build that established it: the candidate's window anchor close.
// 2) Otherwise (no memory, e.g. first deploy mid-move): the same anchor read
//    from the finished 30m bars, BARS_BACK bars before the established bar.
function startOf(parent, candidate, b30) {
  if (
    candidate?.active === true &&
    candidate?.direction === parent.direction &&
    sameTime(candidate?.latestTime, parent?.establishedBarTime) &&
    fin(candidate?.anchorClose) && fin(candidate?.anchorTime)
  ) {
    return { startPrice: num(candidate.anchorClose), startBarTime: iso(candidate.anchorTime), startSource: "ESTABLISHING_30M_WINDOW" };
  }
  const idx = b30.findIndex((b) => sameTime(b.time, parent?.establishedBarTime));
  if (idx >= BARS_BACK) {
    const anchor = b30[idx - BARS_BACK];
    return { startPrice: anchor.close, startBarTime: iso(anchor.time), startSource: "RECOVERED_FROM_FINISHED_30M_BARS" };
  }
  return { startPrice: null, startBarTime: null, startSource: "UNKNOWN" };
}

// Best high (UP) / best low (DOWN) on finished price bars that opened after
// the start bar (a 30m bar) closed and finished by `untilMs`; never worse
// than the remembered best.
function withBest(move, price, untilMs = Infinity) {
  const startBar = toMs(move.startBarTime);
  const from = Number.isFinite(startBar) ? startBar + BAR_MS : toMs(move.establishedBarTime);
  const up = move.direction === ACTIVE_MOVE_STATES.UP;
  let bestPrice = fin(move.bestPrice) ? num(move.bestPrice) : NaN;
  let bestBarTime = move.bestBarTime ?? null;
  if (Number.isFinite(from)) {
    for (const b of price.bars) {
      if (b.time < from || b.time + price.tfMs > untilMs) continue;
      const p = up ? b.high : b.low;
      if (!fin(p)) continue;
      if (!Number.isFinite(bestPrice) || (up ? p > bestPrice : p < bestPrice)) {
        bestPrice = p;
        bestBarTime = iso(b.time);
      }
    }
  }
  return { ...move, bestPrice: Number.isFinite(bestPrice) ? bestPrice : null, bestBarTime: Number.isFinite(bestPrice) ? bestBarTime : null };
}

function pointsFor(direction, start, best, latest) {
  const sign = direction === ACTIVE_MOVE_STATES.UP ? 1 : -1;
  return {
    startToBest: fin(start) && fin(best) ? round2(sign * (best - start)) : null,
    startToLatest: fin(start) && fin(latest) ? round2(sign * (latest - start)) : null,
    giveBackFromBest: fin(best) && fin(latest) ? round2(Math.max(0, sign * (best - latest))) : null,
  };
}

function endReason(parent) {
  const r = String(parent?.reason || "");
  if (r === "PARENT_INVALIDATED_BY_COMPLETED_30M_RETRACEMENT") return ACTIVE_MOVE_END_REASONS.GIVE_BACK;
  if (r === "PARENT_REVERSED_BY_QUALIFIED_OPPOSITE_30M_MOVE") return ACTIVE_MOVE_END_REASONS.OPPOSITE_MOVE;
  if (r.startsWith("PARENT_FAILED_CLOSED")) return ACTIVE_MOVE_END_REASONS.NO_FRESH_30M_DATA;
  return ACTIVE_MOVE_END_REASONS.PARENT_NOT_ACTIVE;
}

function endedRecord(prior, { reason, endClose, endedBarTime, now, toContract }) {
  return {
    direction: prior.direction,
    establishedBarTime: prior.establishedBarTime ?? null,
    contract: prior.contract ?? null,
    ...(toContract ? { toContract } : {}),
    startPrice: prior.startPrice ?? null,
    bestPrice: prior.bestPrice ?? null,
    endClose,
    points: pointsFor(prior.direction, prior.startPrice, prior.bestPrice, endClose),
    endedAt: new Date(now).toISOString(),
    endedBarTime,
    endReason: reason,
  };
}

// #856: one move as a time segment, by bar close times (no lookahead). The
// card shows the move from the close of its established 30m bar until the
// close of the 30m bar that ended it (a contract roll ends it at the build
// time, `endedAt`).
function segmentOf(move, { endedBarTime = null, endedAt = null, endReason = null } = {}) {
  const est = toMs(move.establishedBarTime);
  const endBar = toMs(endedBarTime);
  return {
    direction: move.direction,
    contract: move.contract ?? null,
    establishedBarTime: iso(est),
    activeFrom: Number.isFinite(est) ? iso(est + BAR_MS) : null,
    startPrice: fin(move.startPrice) ? num(move.startPrice) : null,
    startBarTime: move.startBarTime ?? null,
    endedBarTime: iso(endBar),
    activeUntil: Number.isFinite(endBar) ? iso(endBar + BAR_MS) : endReason ? iso(endedAt) : null,
    endReason,
  };
}

// #856: ended moves so far and since when the card's move state is known bar
// by bar. Memory from before #856 has no history: its last ended move (not a
// roll) is seeded, so the state is known from that move's start; otherwise
// from the first move this build knows, or else the latest finished 30m close.
function historyFor(mem, endedThisBuild, move, latest30) {
  if (mem && Array.isArray(mem.history)) {
    return { knownFrom: mem.historyKnownFrom ?? null, ended: [...mem.history, ...endedThisBuild] };
  }
  const last = mem?.lastEnded;
  const seeded = last && isDir(last.direction) && Number.isFinite(toMs(last.endedBarTime))
    ? segmentOf(last, { endedBarTime: last.endedBarTime, endReason: last.endReason })
    : null;
  const ended = [...(seeded?.activeFrom ? [seeded] : []), ...endedThisBuild];
  const knownFrom = ended.find((x) => x.activeFrom)?.activeFrom
    ?? (move ? iso(toMs(move.establishedBarTime) + BAR_MS) : null)
    ?? (latest30 ? iso(latest30.time + BAR_MS) : null);
  return { knownFrom, ended };
}

// #913: the range the move started in, point in time (finished 30m bars up
// to the start bar's close). The detected range when there was one; else the
// recent 30m range (high / low of the last RANGE_MIN_BARS finished 30m bars up
// to the start bar), owner Dec 15 wording "the recent 30m range high/low".
export function startRangeOf(b30, startBarTime, contract) {
  const startMs = toMs(startBarTime);
  if (!Number.isFinite(startMs)) return null;
  const upTo = b30.filter((b) => b.time <= startMs);
  if (!upTo.length || upTo.at(-1).time !== startMs) return null;
  const r = detectEngine29Range({ bars30m: upTo, contract, now: startMs + BAR_MS });
  if (r.state === RANGE_STATES.RANGING) {
    return { basis: "DETECTED_RANGE", high: r.high, low: r.low, since: r.since, bars: r.bars };
  }
  const recent = upTo.slice(-ENGINE29_RANGE_CONSTANTS.RANGE_MIN_BARS).filter((b) => fin(b.high) && fin(b.low));
  if (recent.length < ENGINE29_RANGE_CONSTANTS.RANGE_MIN_BARS) return null;
  return {
    basis: "RECENT_30M_BARS",
    high: Math.max(...recent.map((b) => b.high)),
    low: Math.min(...recent.map((b) => b.low)),
    since: iso(recent[0].time),
    bars: recent.length,
  };
}

// First finished close past the start range in the move's direction, after
// the start bar closed (kept once found). Price bars (5m) first; finished
// 30m closes too, in case the 5m bars do not reach back to the start.
function startRangeBreakout(move, price, b30) {
  if (move.startRangeBreakout) return move.startRangeBreakout;
  const r = move.startRange;
  const startMs = toMs(move.startBarTime);
  if (!r || !Number.isFinite(startMs)) return null;
  const up = move.direction === ACTIVE_MOVE_STATES.UP;
  let first = null;
  for (const [bars, tfMs] of [[price.bars, price.tfMs], [b30, BAR_MS]]) {
    for (const b of bars) {
      if (b.time < startMs + BAR_MS) continue;
      if (up ? b.close > r.high : b.close < r.low) {
        const closeMs = b.time + tfMs;
        if (!first || closeMs < first.closeMs) first = { closeMs, barTime: iso(b.time), close: b.close };
        break;
      }
    }
  }
  return first ? { barTime: first.barTime, closedAt: iso(first.closeMs), close: first.close } : null;
}

// Finished 30m bars that opened after the 30m bar holding the best price.
function barsSinceBest(move, b30) {
  const best = toMs(move.bestBarTime);
  if (!Number.isFinite(best)) return null;
  const bucket = Math.floor(best / BAR_MS) * BAR_MS;
  return b30.filter((b) => b.time > bucket).length;
}

// Any finished 30m bar since the box started that closed beyond it in the
// move's direction (UP: above the high, DOWN: below the low).
function closedBeyondRange(direction, range, b30) {
  const since = toMs(range?.since);
  if (!Number.isFinite(since) || !fin(range?.high) || !fin(range?.low)) return false;
  const up = direction === ACTIVE_MOVE_STATES.UP;
  return b30.some((b) => b.time >= since && (up ? b.close > range.high : b.close < range.low));
}

function phaseOf(move, points, range, b30, priceSource) {
  const flags = [];
  const startToBest = points.startToBest;
  const giveBackFrac = fin(startToBest) && startToBest > 0 && fin(points.giveBackFromBest) ? round2(points.giveBackFromBest / startToBest) : null;
  if (giveBackFrac !== null && giveBackFrac > ACTIVE_MOVE_FADE_GIVEBACK_FRAC) flags.push(ACTIVE_MOVE_PHASES.FADING);
  if (move.startRange && !move.startRangeBreakout) flags.push(ACTIVE_MOVE_PHASES.INSIDE_RANGE);
  const sinceBest = barsSinceBest(move, b30);
  const inRange = range?.state === RANGE_STATES.RANGING;
  // Owner Dec 16 2026: a new best inside the box (a wick or a poke) is not
  // progress. While a range holds, the move counts as running again only after
  // a finished 30m close beyond the box in the move's direction.
  const closedOutsideBox = inRange ? closedBeyondRange(move.direction, range, b30) : false;
  if (inRange && ((sinceBest !== null && sinceBest >= ACTIVE_MOVE_STALL_BARS) || !closedOutsideBox)) {
    flags.push(ACTIVE_MOVE_PHASES.STALLED_IN_RANGE);
  }
  const order = [ACTIVE_MOVE_PHASES.FADING, ACTIVE_MOVE_PHASES.INSIDE_RANGE, ACTIVE_MOVE_PHASES.STALLED_IN_RANGE];
  const phase = order.find((p) => flags.includes(p)) ?? ACTIVE_MOVE_PHASES.RUNNING;
  return {
    phase,
    phaseFlags: flags.length ? flags : [ACTIVE_MOVE_PHASES.RUNNING],
    phaseDetail: {
      giveBackFrac,
      fadeGiveBackFrac: ACTIVE_MOVE_FADE_GIVEBACK_FRAC,
      giveBackBasis: priceSource,
      barsSinceBest: sinceBest,
      closedOutsideBox,
      stallBars: ACTIVE_MOVE_STALL_BARS,
      startRange: move.startRange ?? null,
      startRangeBreakout: move.startRangeBreakout ?? null,
      range: inRange ? { high: range.high, low: range.low, since: range.since, bars: range.bars } : null,
    },
  };
}

// #931: the NEGOTIATING box while there is no active move (state NONE) and ES
// is trading. Finished price bars only (5m, or the labelled 30m fallback).
// 1) the range detector's box when it says RANGING;
// 2) else the high / low of the finished price bars since the last move ended
//    (bars that opened at or after the close of the 30m bar that ended it);
// 3) else (no ended move known, a roll, or no bar since) the last 60 minutes.
// Null when the market is closed or there is no finished price bar.
export function negotiationBox({ range, lastEnded, price, contract, now, sessionOpen }) {
  if (!sessionOpen(Number(now))) return null;
  const bars = price.bars.filter((b) => fin(b.high) && fin(b.low));
  const last = bars.at(-1);
  if (!last) return null;
  const close = fin(last.close) ? last.close : null;
  const box = (source, high, low, since, n) => {
    const rn = roundNumberForBox({ high, low, close });
    return {
      high, low, since, source, bars: n,
      // the 100-point level inside the box, else within 15 pts of the last close (Chart Reader rule)
      roundNumber: rn ? rn.level : null,
      roundNumberDetail: rn,
      priceSource: price.source,
      lastClose: close,
      lastBarTime: iso(last.time),
    };
  };
  if (range?.state === RANGE_STATES.RANGING && fin(range.high) && fin(range.low)) {
    return box(NEGOTIATION_SOURCES.RANGE_DETECTOR, range.high, range.low, range.since ?? null, null);
  }
  const endedBar = toMs(lastEnded?.endedBarTime);
  const sameContract = !lastEnded?.contract || !contract || normalizeEsContract(lastEnded.contract) === contract;
  if (Number.isFinite(endedBar) && sameContract && lastEnded?.endReason !== ACTIVE_MOVE_END_REASONS.CONTRACT_ROLL) {
    const from = endedBar + BAR_MS;
    const since = bars.filter((b) => b.time >= from);
    if (since.length) {
      return box(NEGOTIATION_SOURCES.SINCE_LAST_MOVE_ENDED, Math.max(...since.map((b) => b.high)), Math.min(...since.map((b) => b.low)), iso(from), since.length);
    }
  }
  const from = last.time + price.tfMs - NEGOTIATION_FALLBACK_MS;
  const recent = bars.filter((b) => b.time >= from);
  return box(NEGOTIATION_SOURCES.LAST_60_MIN, Math.max(...recent.map((b) => b.high)), Math.min(...recent.map((b) => b.low)), iso(recent[0].time), recent.length);
}

export function resolveEngine29EsActiveMove({
  parent = null,
  candidate = null,
  bars30m = [],
  contract = null, // contract of the 30m (Parent) bars
  bars5m = null, // foundations' loadEs5mBars result: { available, reason, contract, bars, freshness }
  sourceFreshness = null,
  priorMemory = null,
  now = Date.now(),
  sessionOpen = isEsGlobexSessionOpen,
  // #913: this build's shared range detector result; computed here when not given.
  range = undefined,
} = {}) {
  const b30 = finishedBars(bars30m, "30m", now);
  const latest30 = b30.at(-1) ?? null;
  const contract30m = normalizeEsContract(contract);
  const price = priceBarsFor({ bars5m, b30, contract30m, now });
  const latestPriceBar = price.bars.at(-1) ?? null;
  const barsContract = price.contract ?? contract30m ?? null;
  const active = parent?.active === true && isDir(parent?.direction);

  const mem = priorMemory?.schema === ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA ? priorMemory : null;
  let prior = isDir(mem?.move?.direction) ? mem.move : null;
  let lastEnded = mem?.lastEnded ?? null;
  let rollBlock = mem?.rollBlock ?? null;
  const endedThisBuild = [];

  // Contract roll: the remembered move is in another contract than this
  // build's bars. End it without touching new-contract prices. The Parent move
  // that spans the roll is not shown again: only a NEW Parent move starts a
  // new card move.
  if (prior && prior.contract && barsContract && prior.contract !== barsContract) {
    lastEnded = endedRecord(prior, { reason: ACTIVE_MOVE_END_REASONS.CONTRACT_ROLL, endClose: null, endedBarTime: null, now, toContract: barsContract });
    endedThisBuild.push(segmentOf(prior, { endedAt: now, endReason: ACTIVE_MOVE_END_REASONS.CONTRACT_ROLL }));
    rollBlock = { direction: prior.direction, establishedBarTime: prior.establishedBarTime ?? null, fromContract: prior.contract, toContract: barsContract };
    prior = null;
  }
  const blocked = Boolean(active && rollBlock && rollBlock.direction === parent.direction && sameTime(rollBlock.establishedBarTime, parent.establishedBarTime));
  if (!blocked) rollBlock = null;

  const sameMove = Boolean(active && prior && prior.direction === parent.direction && sameTime(prior.establishedBarTime, parent.establishedBarTime));

  // The ended move keeps the best price of every finished bar up to the end
  // of the 30m bar that ended it.
  if (prior && !sameMove) {
    const endMs = toMs(parent?.latestTime) + BAR_MS;
    const ended = withBest(prior, price, Number.isFinite(endMs) ? endMs : Infinity);
    const endClose = fin(parent?.latestClose) ? num(parent.latestClose) : latest30?.close ?? null;
    lastEnded = endedRecord(ended, { reason: endReason(parent), endClose, endedBarTime: iso(parent?.latestTime ?? latest30?.time), now });
    endedThisBuild.push(segmentOf(prior, { endedBarTime: lastEnded.endedBarTime, endedAt: now, endReason: lastEnded.endReason }));
  }

  let move = null;
  if (active && !blocked) {
    const start = sameMove && fin(prior.startPrice)
      ? { startPrice: num(prior.startPrice), startBarTime: prior.startBarTime ?? null, startSource: prior.startSource ?? "MEMORY" }
      : startOf(parent, candidate, b30);
    move = withBest({
      direction: parent.direction,
      establishedBarTime: iso(parent.establishedBarTime),
      establishedAt: parent.establishedAt ?? null,
      contract: (sameMove ? prior.contract : null) ?? barsContract,
      ...start,
      bestPrice: sameMove ? prior.bestPrice ?? null : null,
      bestBarTime: sameMove ? prior.bestBarTime ?? null : null,
    }, price);
    // #913: the range the move started in (once, point in time) and its
    // first breakout close (sticky).
    const startRange = sameMove && prior.startRange !== undefined ? prior.startRange : startRangeOf(b30, move.startBarTime, contract30m);
    move = { ...move, startRange, startRangeBreakout: sameMove ? prior.startRangeBreakout ?? null : null };
    move.startRangeBreakout = startRangeBreakout(move, price, b30);
  }
  const rangeNow = range !== undefined ? range : detectEngine29Range({ bars30m: b30, bars5m, contract: contract30m, now });

  // Finished 30m bars missing during Globex hours only (#848; labelling).
  const missing = missingSessionSlots(latest30 ? latest30.time : NaN, Number(now), "30m", sessionOpen);
  const staleReason = parent?.stale === true ? "PARENT_30M_AUTHORITY_STALE"
    : sourceFreshness?.stale === true ? "SOURCE_30M_FRESHNESS_STALE"
    : !latest30 ? "NO_FINISHED_30M_BARS"
    : missing >= ACTIVE_MOVE_STALE_MISSING_BARS ? "FINISHED_30M_BARS_MISSING"
    : null;

  const h = historyFor(mem, endedThisBuild, move, latest30);
  const moveHistory = { knownFrom: h.knownFrom, ended: h.ended.slice(-ACTIVE_MOVE_HISTORY_MAX) };

  const latestClose = latestPriceBar?.close ?? null;
  const points = move ? pointsFor(move.direction, move.startPrice, move.bestPrice, latestClose) : null;
  const ph = move ? phaseOf(move, points, rangeNow, b30, price.source) : null;
  // #931: no move while ES trades = NEGOTIATING (box in `negotiation`).
  const negotiation = move ? null : negotiationBox({ range: rangeNow, lastEnded, price, contract: barsContract, now, sessionOpen });
  return {
    schema: ENGINE29_V2_ACTIVE_MOVE_SCHEMA,
    shadowOnly: true,
    evaluatedAt: new Date(now).toISOString(),
    state: move ? move.direction : ACTIVE_MOVE_STATES.NONE,
    // #913: how the move is doing now; `state` unchanged. #931: NEGOTIATING
    // when NONE and ES is trading (null when NONE and closed / no bars).
    phase: ph?.phase ?? (negotiation ? ACTIVE_MOVE_PHASES.NEGOTIATING : null),
    phaseFlags: ph?.phaseFlags ?? (negotiation ? [ACTIVE_MOVE_PHASES.NEGOTIATING] : []),
    // #931: the box price is negotiating in (null while a move is active).
    negotiation,
    phaseDetail: ph?.phaseDetail ?? null,
    // #913 headline: points start -> latest finished close now, and the best.
    headline: move
      ? { direction: move.direction, phase: ph.phase, pointsNow: points.startToLatest, best: points.startToBest, bestPrice: move.bestPrice ?? null, range: ph.phaseDetail.range }
      : null,
    stale: staleReason !== null,
    staleReason,
    priceSource: price.source,
    priceSourceFallbackReason: price.fallbackReason,
    contract: barsContract,
    freshness: {
      lastFinished30mBarTime: latest30 ? iso(latest30.time) : null,
      lastFinishedPriceBarTime: latestPriceBar ? iso(latestPriceBar.time) : null,
      ageMs: latest30 ? Number(now) - (latest30.time + BAR_MS) : null,
      missingSessionBars: missing,
      sourceStale: sourceFreshness?.stale === true,
      es5mStatus: bars5m?.freshness?.status ?? null,
    },
    move: move
      ? {
        ...move,
        latestClose,
        latestBarTime: latestPriceBar ? iso(latestPriceBar.time) : null,
        points,
      }
      : null,
    // Set while the Parent's move spans a contract roll: the card shows NONE
    // until the Parent establishes a new move in the new contract.
    waitingAfterContractRoll: rollBlock,
    lastEnded,
    // #856: ended moves as time segments (bar close times) + since when the
    // state is known, for point-in-time lookups (activeMoveStateAt).
    moveHistory,
    parentReason: parent?.reason ?? null,
  };
}

// What is kept between builds (own state file). Built from this build's card,
// never from the published output file.
export function activeMoveMemoryFromCard(card) {
  if (!card || card.schema !== ENGINE29_V2_ACTIVE_MOVE_SCHEMA) return null;
  const m = card.move;
  return {
    schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA,
    savedAt: card.evaluatedAt,
    move: m
      ? {
        direction: m.direction,
        establishedBarTime: m.establishedBarTime,
        establishedAt: m.establishedAt,
        contract: m.contract ?? null,
        startPrice: m.startPrice,
        startBarTime: m.startBarTime,
        startSource: m.startSource,
        bestPrice: m.bestPrice,
        bestBarTime: m.bestBarTime,
        // #913
        startRange: m.startRange ?? null,
        startRangeBreakout: m.startRangeBreakout ?? null,
      }
      : null,
    rollBlock: card.waitingAfterContractRoll ?? null,
    lastEnded: card.lastEnded ?? null,
    // #856: point-in-time history (absent on cards built before #856).
    ...(card.moveHistory ? { history: card.moveHistory.ended || [], historyKnownFrom: card.moveHistory.knownFrom ?? null } : {}),
  };
}

// #856: the card's move state at a bar close time `atMs` (point in time, no
// lookahead): the move whose segment covers `atMs` (activeFrom <= atMs <
// activeUntil), else NONE when the state is known there, else unknown.
// A segment of another contract than `contract` is never applied.
export function activeMoveStateAt(card, atMs, contract = null) {
  if (!card || card.schema !== ENGINE29_V2_ACTIVE_MOVE_SCHEMA || !card.moveHistory) {
    return { known: false, reason: "ACTIVE_MOVE_CARD_UNAVAILABLE", state: null, segment: null, stale: false };
  }
  const t = toMs(atMs);
  // The 30m Parent has not seen past its latest finished bar: a state read
  // after it is carried forward (normal between 30m closes), and labelled
  // stale when the card itself is stale.
  const last30Close = toMs(card.freshness?.lastFinished30mBarTime) + BAR_MS;
  const stale = card.stale === true && !(Number.isFinite(last30Close) && t <= last30Close);
  const segments = [...(card.moveHistory.ended || [])];
  if (card.move) segments.push(segmentOf(card.move));
  for (const s of segments.slice().reverse()) {
    const from = toMs(s.activeFrom);
    const until = toMs(s.activeUntil);
    if (!Number.isFinite(from) || t < from || (Number.isFinite(until) && t >= until)) continue;
    if (contract && s.contract && normalizeEsContract(s.contract) !== normalizeEsContract(contract)) {
      return { known: false, reason: "MOVE_CONTRACT_DIFFERS", state: null, segment: s, stale };
    }
    return { known: true, reason: null, state: s.direction, segment: s, stale };
  }
  const knownFrom = toMs(card.moveHistory.knownFrom);
  if (!Number.isFinite(knownFrom) || t < knownFrom) return { known: false, reason: "BEFORE_MOVE_HISTORY", state: null, segment: null, stale };
  return { known: true, reason: null, state: ACTIVE_MOVE_STATES.NONE, segment: null, stale };
}

// #861: the same segment shape for the chart-events read route (read-only).
export { segmentOf as activeMoveSegment };

export default resolveEngine29EsActiveMove;
