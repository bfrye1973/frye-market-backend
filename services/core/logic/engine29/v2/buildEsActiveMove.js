// Engine 29 v2 — ES Active Move card, SHADOW ONLY (issue #824, card 1 of the
// locked card rebuild plan).
//
// State comes straight from the live 30m Parent (resolveDirectionalMoveParent);
// this file never changes the Parent rule. It adds what the Parent does not
// keep:
//   - start price: the close of the anchor bar of the 30m window that
//     established the move, recorded once and kept until the move ends
//   - best price so far: best HIGH (UP) / best LOW (DOWN) on finished 30m bars
//     after the start bar
//   - points: start -> best, start -> latest finished close, give-back from best
//   - when the move was established, and when / why it ended
//
// Memory lives in its own small state file (activeMoveStore.js), never read
// back from the published output. Finished bars only, no lookahead.
// Evidence only: no buy / sell words, no vote.

import { finishedBars, ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";
import { ENGINE29_MOVE_CHARACTER_DEFAULTS } from "../tacticalCharacter/moveCharacterConstants.js";
import { isEsGlobexSessionOpen } from "../isEsGlobexSessionOpen.js";

export const ENGINE29_V2_ACTIVE_MOVE_SCHEMA = "engine29.vnext.activeMove.v1";
export const ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA = "engine29.vnext.activeMove.memory.v1";

// Labelling only: the card is marked stale when two or more 30m bars that
// should have finished during Globex hours are missing (one bar of provider
// delay is tolerated).
export const ACTIVE_MOVE_STALE_MISSING_BARS = 2;

export const ACTIVE_MOVE_STATES = Object.freeze({ UP: "UP", DOWN: "DOWN", NONE: "NONE" });

export const ACTIVE_MOVE_END_REASONS = Object.freeze({
  GIVE_BACK: "GIVE_BACK", // Parent invalidated by a completed 30m retracement from its best close
  OPPOSITE_MOVE: "OPPOSITE_MOVE", // Parent reversed by a qualified opposite 30m move
  NO_FRESH_30M_DATA: "NO_FRESH_30M_DATA", // Parent failed closed (stale / missing 30m)
  PARENT_NOT_ACTIVE: "PARENT_NOT_ACTIVE", // ended while this card was not built (cause unknown)
});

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

// Start price for a move seen for the first time.
// 1) The build that established it: the candidate's window anchor close.
// 2) Otherwise (no memory, e.g. first deploy mid-move): the same anchor read
//    from the finished 30m bars, BARS_BACK bars before the established bar.
function startOf(parent, candidate, bars) {
  if (
    candidate?.active === true &&
    candidate?.direction === parent.direction &&
    sameTime(candidate?.latestTime, parent?.establishedBarTime) &&
    fin(candidate?.anchorClose) && fin(candidate?.anchorTime)
  ) {
    return { startPrice: num(candidate.anchorClose), startBarTime: iso(candidate.anchorTime), startSource: "ESTABLISHING_30M_WINDOW" };
  }
  const idx = bars.findIndex((b) => sameTime(b.time, parent?.establishedBarTime));
  if (idx >= BARS_BACK) {
    const anchor = bars[idx - BARS_BACK];
    return { startPrice: anchor.close, startBarTime: iso(anchor.time), startSource: "RECOVERED_FROM_FINISHED_30M_BARS" };
  }
  return { startPrice: null, startBarTime: null, startSource: "UNKNOWN" };
}

// Best high (UP) / best low (DOWN) on finished bars after the start bar,
// never worse than the remembered best.
function withBest(move, bars) {
  const from = toMs(move.startBarTime ?? move.establishedBarTime);
  const up = move.direction === ACTIVE_MOVE_STATES.UP;
  let bestPrice = fin(move.bestPrice) ? num(move.bestPrice) : NaN;
  let bestBarTime = move.bestBarTime ?? null;
  if (Number.isFinite(from)) {
    for (const b of bars) {
      if (!(b.time > from)) continue;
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

// Bars that belong to the ending move: finished bars up to the Parent's
// latest bar (the bar that ended it).
function endBars(bars, parent) {
  const end = toMs(parent?.latestTime);
  return Number.isFinite(end) ? bars.filter((b) => b.time <= end) : bars;
}

function endedRecord(prior, parent, latestBar, now) {
  const endClose = fin(parent?.latestClose) ? num(parent.latestClose) : latestBar?.close ?? null;
  return {
    direction: prior.direction,
    establishedBarTime: prior.establishedBarTime ?? null,
    startPrice: prior.startPrice ?? null,
    bestPrice: prior.bestPrice ?? null,
    endClose,
    points: pointsFor(prior.direction, prior.startPrice, prior.bestPrice, endClose),
    endedAt: new Date(now).toISOString(),
    endedBarTime: iso(parent?.latestTime ?? latestBar?.time),
    endReason: endReason(parent),
  };
}

// Finished 30m bars missing during Globex hours (labelling only).
function missingSessionBars(latestTime, now, sessionOpen) {
  const lastExpected = Math.floor(now / BAR_MS) * BAR_MS - BAR_MS;
  if (!Number.isFinite(latestTime)) return null;
  let missing = 0;
  for (let t = latestTime + BAR_MS, i = 0; t <= lastExpected && i < 400; t += BAR_MS, i += 1) {
    if (sessionOpen(t)) missing += 1;
  }
  return missing;
}

export function resolveEngine29EsActiveMove({
  parent = null,
  candidate = null,
  bars30m = [],
  sourceFreshness = null,
  priorMemory = null,
  now = Date.now(),
  sessionOpen = isEsGlobexSessionOpen,
} = {}) {
  const bars = finishedBars(bars30m, "30m", now);
  const latestBar = bars.at(-1) ?? null;
  const active = parent?.active === true && isDir(parent?.direction);

  const prior = priorMemory?.schema === ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA && isDir(priorMemory?.move?.direction)
    ? priorMemory.move : null;
  const sameMove = Boolean(active && prior && prior.direction === parent.direction && sameTime(prior.establishedBarTime, parent.establishedBarTime));

  let lastEnded = priorMemory?.schema === ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA ? priorMemory?.lastEnded ?? null : null;
  // The ended move keeps the best price of every finished bar up to its end.
  if (prior && !sameMove) lastEnded = endedRecord(withBest(prior, endBars(bars, parent)), parent, latestBar, now);

  let move = null;
  if (active) {
    const base = {
      direction: parent.direction,
      establishedBarTime: iso(parent.establishedBarTime),
      establishedAt: parent.establishedAt ?? null,
    };
    const start = sameMove && fin(prior.startPrice)
      ? { startPrice: num(prior.startPrice), startBarTime: prior.startBarTime ?? null, startSource: prior.startSource ?? "MEMORY" }
      : startOf(parent, candidate, bars);
    move = withBest({
      ...base,
      ...start,
      bestPrice: sameMove ? prior.bestPrice ?? null : null,
      bestBarTime: sameMove ? prior.bestBarTime ?? null : null,
    }, bars);
  }

  const latestTime = latestBar ? latestBar.time : NaN;
  const missing = missingSessionBars(latestTime, Number(now), sessionOpen);
  const staleReason = parent?.stale === true ? "PARENT_30M_AUTHORITY_STALE"
    : sourceFreshness?.stale === true ? "SOURCE_30M_FRESHNESS_STALE"
    : !latestBar ? "NO_FINISHED_30M_BARS"
    : missing >= ACTIVE_MOVE_STALE_MISSING_BARS ? "FINISHED_30M_BARS_MISSING"
    : null;

  const latestClose = latestBar?.close ?? null;
  const card = {
    schema: ENGINE29_V2_ACTIVE_MOVE_SCHEMA,
    shadowOnly: true,
    evaluatedAt: new Date(now).toISOString(),
    state: move ? move.direction : ACTIVE_MOVE_STATES.NONE,
    stale: staleReason !== null,
    staleReason,
    freshness: {
      lastFinished30mBarTime: latestBar ? iso(latestBar.time) : null,
      ageMs: latestBar ? Number(now) - (latestBar.time + BAR_MS) : null,
      missingSessionBars: missing,
      sourceStale: sourceFreshness?.stale === true,
    },
    move: move
      ? {
        ...move,
        latestClose,
        latestBarTime: latestBar ? iso(latestBar.time) : null,
        points: pointsFor(move.direction, move.startPrice, move.bestPrice, latestClose),
      }
      : null,
    lastEnded,
    parentReason: parent?.reason ?? null,
  };
  return card;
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
        startPrice: m.startPrice,
        startBarTime: m.startBarTime,
        startSource: m.startSource,
        bestPrice: m.bestPrice,
        bestBarTime: m.bestBarTime,
      }
      : null,
    lastEnded: card.lastEnded ?? null,
  };
}

export default resolveEngine29EsActiveMove;
