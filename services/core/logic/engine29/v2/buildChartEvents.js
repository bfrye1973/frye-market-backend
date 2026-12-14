// Engine 29 v2 — chart events for the chart indicator PREVIEW (issue #861).
// SHADOW ONLY, READ ONLY, evidence only.
//
// Turns the three v2 card memories (their own state files, never the
// published output) into one compact, bounded list for the ES chart:
//   - ES Active Move: time segments (bar close times) UP / DOWN; a bar close
//     inside no segment but at or after `knownFrom` is NONE; before it the
//     state is unknown. Same point-in-time rule as activeMoveStateAt (#856).
//   - Levels & Traps: BUYERS_TRAPPED / SELLERS_TRAPPED / REJECTED events from
//     the event log (keyed by their finished 5m bar, counted once). #868: a
//     trap carries `state` POSSIBLE (5m) / CONFIRMED / CANCELLED (10m), one
//     `trapId` for both stages, `session` RTH / OVERNIGHT and `breakPts`
//     (null on events logged before #868 and on rejections).
//   - Squeeze: state transitions (WATCH / ACTIVE / AT_RISK / FAILED / ENDED)
//     from the event log.
// Prices of two contracts are never mixed: only events of one contract are
// returned (the latest contract of the memories unless one is asked for).
// No new data calls, no writes, no buy / sell words, no vote.

import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";
import { ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, ACTIVE_MOVE_HISTORY_MAX, activeMoveSegment } from "./buildEsActiveMove.js";
import { ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA, EVENT_LOG_MAX as TRAPS_LOG_MAX } from "./buildLevelsTraps.js";
import { ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA, EVENT_LOG_MAX as SQUEEZE_LOG_MAX } from "./buildSqueeze.js";

export const ENGINE29_V2_CHART_EVENTS_SCHEMA = "engine29.vnext.chartEvents.v1";

// Bounded size: both logs are already capped (500 each); the list never
// returns more than this (newest kept, `truncated` set).
export const CHART_EVENTS_MAX = TRAPS_LOG_MAX + SQUEEZE_LOG_MAX;
export const CHART_SEGMENTS_MAX = ACTIVE_MOVE_HISTORY_MAX + 1;

// Labelling only: a memory not written for this long while it is read is
// shown as stale (never as new).
export const CHART_SOURCE_STALE_MS = 15 * 60 * 1000;

export const CHART_EVENT_SOURCES = Object.freeze({ LEVELS_TRAPS: "LEVELS_TRAPS", SQUEEZE: "SQUEEZE" });

const toMs = (t) => {
  if (t === null || t === undefined || t === "") return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : Date.parse(String(t));
};
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const numOrNull = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

// Parses a from / to query value (ISO time, ms or seconds). Empty -> null.
// Anything else that does not parse -> NaN (the route answers 400).
export function parseChartTime(value) {
  if (value === null || value === undefined || value === "") return null;
  const s = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n < 1e11 ? n * 1000 : n; // seconds or ms
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : NaN;
}

function sourceInfo(mem, schema, now) {
  if (!mem) return { available: false, reason: "NO_MEMORY_FILE" };
  if (mem.schema !== schema) return { available: false, reason: "MEMORY_SCHEMA_DIFFERS" };
  const savedMs = toMs(mem.savedAt);
  const ageMs = Number.isFinite(savedMs) ? Number(now) - savedMs : null;
  return {
    available: true,
    reason: null,
    savedAt: iso(savedMs),
    lastProcessedBarTime: mem.lastProcessedBarTime ?? null,
    contract: normalizeEsContract(mem.contract) ?? null,
    ageMs,
    stale: ageMs === null || ageMs > CHART_SOURCE_STALE_MS,
  };
}

const inWindow = (ms, fromMs, toMs_) => Number.isFinite(ms)
  && (fromMs === null || ms >= fromMs) && (toMs_ === null || ms <= toMs_);

const sameContract = (a, b) => !b || normalizeEsContract(a) === b;

function trapEvent(e) {
  return {
    id: e.id ?? null,
    source: CHART_EVENT_SOURCES.LEVELS_TRAPS,
    t: e.barTime ?? null,
    tClose: e.barCloseTime ?? null,
    type: e.type ?? null,
    price: numOrNull(e.level),
    // The way the event points (resistance -> DOWN, support -> UP), the same
    // rule as relationToMove (#856). Evidence, not a trade direction.
    direction: e.side === "RESISTANCE" ? "DOWN" : e.side === "SUPPORT" ? "UP" : null,
    side: e.side ?? null,
    state: e.state ?? null, // #868: POSSIBLE / CONFIRMED / CANCELLED (traps only)
    trapId: e.trapId ?? null,
    session: e.session ?? null, // #868: RTH / OVERNIGHT (traps only; draw OVERNIGHT dimmed)
    breakPts: numOrNull(e.breakPts),
    confirmedSameBar: typeof e.confirmedSameBar === "boolean" ? e.confirmedSameBar : null,
    relationToMove: e.relationToMove ?? null,
    strength: e.strength ?? null,
    inZone: typeof e.inZone === "boolean" ? e.inZone : null,
    warning: e.warning ?? null,
    close: numOrNull(e.close),
    pokeExtreme: numOrNull(e.pokeExtreme),
    contract: normalizeEsContract(e.contract) ?? null,
  };
}

function squeezeEvent(e) {
  return {
    id: e.id ?? null,
    source: CHART_EVENT_SOURCES.SQUEEZE,
    t: e.barTime ?? null,
    tClose: e.barCloseTime ?? null,
    type: "SQUEEZE",
    price: numOrNull(e.raw?.close),
    direction: e.direction === "UP" || e.direction === "DOWN" ? e.direction : null,
    side: null,
    state: e.to ?? null,
    from: e.from ?? null,
    relationToMove: null,
    strength: null,
    inZone: typeof e.inZone === "boolean" ? e.inZone : null,
    warning: e.warning ?? null,
    high: numOrNull(e.raw?.high),
    low: numOrNull(e.raw?.low),
    best: numOrNull(e.raw?.best),
    reasons: (Array.isArray(e.reasons) ? e.reasons : []).map((r) => (typeof r === "string" ? r : r?.reason)).filter(Boolean),
    squeezeId: e.squeezeId ?? null,
    contract: normalizeEsContract(e.contract) ?? null,
  };
}

function activeMoveSegments(mem, contract) {
  const all = [...(Array.isArray(mem.history) ? mem.history : [])];
  if (mem.move && (mem.move.direction === "UP" || mem.move.direction === "DOWN")) all.push(activeMoveSegment(mem.move));
  return all
    .filter((s) => s && (s.direction === "UP" || s.direction === "DOWN") && Number.isFinite(toMs(s.activeFrom)))
    // A segment of another contract is never applied (activeMoveStateAt).
    .filter((s) => !s.contract || !contract || normalizeEsContract(s.contract) === contract)
    .map((s) => ({
      direction: s.direction,
      from: s.activeFrom,
      until: s.activeUntil ?? null,
      startPrice: numOrNull(s.startPrice),
      endReason: s.endReason ?? null,
      contract: normalizeEsContract(s.contract) ?? null,
    }))
    .slice(-CHART_SEGMENTS_MAX);
}

/**
 * @param {object} p
 * @param {object|null} p.activeMoveMemory  engine29-vnext-active-move.json
 * @param {object|null} p.levelsTrapsMemory engine29-vnext-levels-traps.json
 * @param {object|null} p.squeezeMemory     engine29-vnext-squeeze.json
 * @param {number|null} p.from  bar time (ms), inclusive
 * @param {number|null} p.to    bar time (ms), inclusive
 * @param {string|null} p.contract  e.g. "ESH7"; default = the memories' latest contract
 * @param {number} p.now
 */
export function buildEngine29ChartEvents({
  activeMoveMemory = null,
  levelsTrapsMemory = null,
  squeezeMemory = null,
  from = null,
  to = null,
  contract = null,
  now = Date.now(),
} = {}) {
  const am = sourceInfo(activeMoveMemory, ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, now);
  const lt = sourceInfo(levelsTrapsMemory, ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA, now);
  const sq = sourceInfo(squeezeMemory, ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA, now);
  const amContract = am.available ? normalizeEsContract(activeMoveMemory.move?.contract) : null;
  const useContract = normalizeEsContract(contract)
    ?? (lt.available ? lt.contract : null)
    ?? (sq.available ? sq.contract : null)
    ?? amContract
    ?? null;

  const events = [];
  if (lt.available) {
    for (const e of levelsTrapsMemory.events || []) {
      if (!e || !sameContract(e.contract, useContract) || !inWindow(toMs(e.barTime), from, to)) continue;
      events.push(trapEvent(e));
    }
  }
  if (sq.available) {
    for (const e of squeezeMemory.events || []) {
      if (!e || !sameContract(e.contract, useContract) || !inWindow(toMs(e.barTime), from, to)) continue;
      events.push(squeezeEvent(e));
    }
  }
  // Counted once (ids are unique per log; guard anyway), oldest first.
  const seen = new Set();
  const unique = events.filter((e) => !e.id || (!seen.has(`${e.source}|${e.id}`) && seen.add(`${e.source}|${e.id}`)));
  unique.sort((a, b) => toMs(a.t) - toMs(b.t) || String(a.source).localeCompare(String(b.source)));
  const truncated = unique.length > CHART_EVENTS_MAX;
  const out = unique.slice(-CHART_EVENTS_MAX);

  const counts = {};
  // #868 (additive): trap events by type + state and by session.
  const trapStateCounts = {};
  const trapSessionCounts = {};
  for (const e of out) {
    const k = e.type === "SQUEEZE" ? `SQUEEZE_${e.state}` : e.type;
    counts[k] = (counts[k] || 0) + 1;
    if (e.source === CHART_EVENT_SOURCES.LEVELS_TRAPS && e.type !== "REJECTED") {
      const sk = `${e.type}_${e.state ?? "NO_STATE"}`;
      trapStateCounts[sk] = (trapStateCounts[sk] || 0) + 1;
      if (e.session) trapSessionCounts[e.session] = (trapSessionCounts[e.session] || 0) + 1;
    }
  }

  return {
    schema: ENGINE29_V2_CHART_EVENTS_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    builtAt: iso(Number(now)),
    contract: useContract,
    window: { from: iso(from), to: iso(to) },
    activeMove: am.available
      ? {
        available: true,
        reason: null,
        savedAt: am.savedAt,
        stale: am.stale,
        // Bar closes after `asOf` have no state yet (never drawn as known).
        asOf: am.savedAt,
        knownFrom: activeMoveMemory.historyKnownFrom ?? null,
        current: activeMoveMemory.move?.direction ?? "NONE",
        segments: activeMoveSegments(activeMoveMemory, useContract),
      }
      : { available: false, reason: am.reason, segments: [] },
    sources: { activeMove: am, levelsTraps: lt, squeeze: sq },
    events: out,
    counts,
    trapStateCounts,
    trapSessionCounts,
    truncated,
    limits: { maxEvents: CHART_EVENTS_MAX, maxSegments: CHART_SEGMENTS_MAX },
  };
}

export default buildEngine29ChartEvents;
