// Engine 29 v2 — Levels & Traps card, SHADOW ONLY (issue #828, card 5 of the
// locked card rebuild plan; owner decisions Dec 12 "Card rebuild decisions").
//
// Owner definitions (word for word, ENGINE29.md):
//   - REJECTION: price comes up to a level, does not get past it, and turns
//     back. Nobody is trapped; the level held -> REJECTED (information).
//   - TRAP: price breaks past the level by ANY amount, then a 5m candle closes
//     back inside -> BUYERS_TRAPPED (above a high / resistance) or
//     SELLERS_TRAPPED (below a low / support).
//
// Two jobs (owner):
//   1. Always on (chart + learning): levels = pre-market high/low, session
//      high/low, last finished 5m swing highs/lows, Engine 22 Submicro levels
//      (same contract only). Every trap / rejection is an event in a log.
//   2. In zone (warning flags): only while the Engine 26 zone gate says price
//      is in an owner zone. Levels add that zone's edges and midline; a trap at
//      a level inside the zone sets LONG_RISK (buyers trapped) / SHORT_RISK
//      (sellers trapped). Evidence only: nobody reads the flags yet.
//
// How a bar is read (finished ES 5m bars from the foundations, no new data
// call, no lookahead):
//   - Levels for a bar are the levels as they stood when that bar opened
//     (recent levels from bars finished before it; a Submicro card only once
//     published; zone levels only for live bars, see LIVE_BAR_MAX_AGE_MS).
//   - Side comes from the previous finished close: a level above it is
//     resistance, a level below it is support.
//   - Each 5m bar is processed once (last processed bar time is kept), so a
//     poke is counted once, and one level has at most one open break.
//
// Evidence only: no buy / sell / entry words, no vote. Engine 4 owns the
// volume vote; Engine 6 owns trade permission.

import { finishedBars, ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";
import { buildRecentLevels, globexSessionStartMs } from "./recentLevels.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";

export const ENGINE29_V2_LEVELS_TRAPS_SCHEMA = "engine29.vnext.levelsTraps.v1";
export const ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA = "engine29.vnext.levelsTraps.memory.v1";

// "Up to a level" for a REJECTION: the bar's high (resistance) / low (support)
// came within this many points of the level without getting past it, and the
// bar closed back more than this distance away from the level. 1.0 pt = 4 ES
// ticks (~0.014 % at 7,200). Logged on every event so the Tracker can tune it.
export const TOUCH_DISTANCE_PTS = 1.0;

// A break stays open for a close back inside on the poke bar itself or on any
// of the next N finished 5m bars (N = 3 -> up to 15 min after the poke bar).
// After that the break is treated as held and dropped (no trap). Logged as
// barsToCloseBack on every trap so the Tracker can tune it.
export const TRAP_CLOSE_BACK_WINDOW_BARS = 3;

// A LONG_RISK / SHORT_RISK warning ends at the first of:
//   - a finished 5m bar closes beyond the trapped extreme (the poke's high for
//     buyers trapped, low for sellers trapped): the trap is undone;
//   - WARNING_EXPIRY_BARS finished 5m bars after the trap bar (30 min);
//   - a contract change.
export const WARNING_EXPIRY_BARS = 6;

// Zone gate and Submicro cards without a publish time are read "now". They are
// applied only to bars that finished within this age (the build runs every
// ~3 min), never to older catch-up bars (no lookahead).
export const LIVE_BAR_MAX_AGE_MS = 10 * 60 * 1000;

export const EVENT_LOG_MAX = 500;
export const PUBLISHED_EVENTS_MAX = 20;
export const RECENTLY_CLEARED_MAX = 10;

export const LEVELS_TRAPS_EVENT_TYPES = Object.freeze({
  BUYERS_TRAPPED: "BUYERS_TRAPPED",
  SELLERS_TRAPPED: "SELLERS_TRAPPED",
  REJECTED: "REJECTED",
});

export const LEVELS_TRAPS_WARNINGS = Object.freeze({
  LONG_RISK: "LONG_RISK", // in-zone BUYERS_TRAPPED
  SHORT_RISK: "SHORT_RISK", // in-zone SELLERS_TRAPPED
});

export const LEVEL_SOURCES = Object.freeze({
  PREMARKET_HIGH: "PREMARKET_HIGH",
  PREMARKET_LOW: "PREMARKET_LOW",
  SESSION_HIGH: "SESSION_HIGH",
  SESSION_LOW: "SESSION_LOW",
  SWING_HIGH: "SWING_HIGH_5M",
  SWING_LOW: "SWING_LOW_5M",
  SUBMICRO: "ENGINE22_SUBMICRO",
  ZONE_EDGE_LOW: "ZONE_EDGE_LOW",
  ZONE_EDGE_HIGH: "ZONE_EDGE_HIGH",
  ZONE_MIDLINE: "ZONE_MIDLINE",
});

const BAR_MS = ENGINE29_TIMEFRAME_MS["5m"];
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const toMs = (t) => {
  if (t === null || t === undefined || t === "") return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : Date.parse(String(t));
};
const r2 = (x) => Math.round(x * 100) / 100;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const levelKey = (price) => r2(price).toFixed(2);

// ---------- levels ----------

function zonesContaining(zoneGate, price) {
  if (!zoneGate?.available || zoneGate.inZone !== true) return [];
  return (zoneGate.zones || []).filter((z) => fin(z.low) && fin(z.high) && price >= z.low && price <= z.high);
}

// The level set as it stood when the bar at `barTime` opened.
export function levelsAt({ bars, barTime, submicro = null, zoneGate = null, live = false }) {
  const map = new Map();
  const add = (price, source) => {
    if (!fin(price)) return;
    const key = levelKey(price);
    const row = map.get(key) || { key, price: r2(price), sources: [] };
    if (!row.sources.includes(source)) row.sources.push(source);
    map.set(key, row);
  };
  const recent = buildRecentLevels({ bars5m: bars, now: barTime });
  add(recent.preMarket?.high, LEVEL_SOURCES.PREMARKET_HIGH);
  add(recent.preMarket?.low, LEVEL_SOURCES.PREMARKET_LOW);
  add(recent.session?.high, LEVEL_SOURCES.SESSION_HIGH);
  add(recent.session?.low, LEVEL_SOURCES.SESSION_LOW);
  for (const s of recent.swingHighs) add(s.price, LEVEL_SOURCES.SWING_HIGH);
  for (const s of recent.swingLows) add(s.price, LEVEL_SOURCES.SWING_LOW);
  if (submicroUsableFor(submicro, barTime, live)) {
    for (const l of submicro.levels) add(Number(l.price), LEVEL_SOURCES.SUBMICRO);
  }
  if (live && zoneGate?.available && zoneGate.inZone === true) {
    for (const z of zoneGate.zones || []) {
      add(z.low, LEVEL_SOURCES.ZONE_EDGE_LOW);
      add(z.high, LEVEL_SOURCES.ZONE_EDGE_HIGH);
      add(z.midline, LEVEL_SOURCES.ZONE_MIDLINE);
    }
  }
  return [...map.values()].sort((a, b) => a.price - b.price);
}

function submicroUsableFor(submicro, barTime, live) {
  if (!submicro?.available || !Array.isArray(submicro.levels) || !submicro.levels.length) return false;
  const published = toMs(submicro.publishedAt);
  return Number.isFinite(published) ? published <= barTime : live;
}

// ---------- one bar ----------

function trapEvent({ pending, bar, contract, live, zoneGate, now }) {
  const above = pending.direction === "ABOVE";
  const zones = live ? zonesContaining(zoneGate, pending.price) : [];
  const inZone = !live || !zoneGate?.available ? null : zones.length > 0;
  const type = above ? LEVELS_TRAPS_EVENT_TYPES.BUYERS_TRAPPED : LEVELS_TRAPS_EVENT_TYPES.SELLERS_TRAPPED;
  return {
    id: `${contract}:${pending.key}:${above ? "RES" : "SUP"}:${iso(pending.pokeBarTime)}`,
    type,
    barTime: iso(bar.time),
    barCloseTime: iso(bar.time + BAR_MS),
    level: pending.price,
    levelSources: pending.sources,
    side: above ? "RESISTANCE" : "SUPPORT",
    pokeBarTime: iso(pending.pokeBarTime),
    pokeExtreme: pending.extreme,
    pastLevelPts: r2(Math.abs(pending.extreme - pending.price)),
    close: bar.close,
    closeBackInsidePts: r2(Math.abs(pending.price - bar.close)),
    barsToCloseBack: pending.barsAfterPoke,
    touchDistancePts: TOUCH_DISTANCE_PTS,
    inZone,
    zoneIds: zones.map((z) => z.id),
    warning: inZone ? (above ? LEVELS_TRAPS_WARNINGS.LONG_RISK : LEVELS_TRAPS_WARNINGS.SHORT_RISK) : null,
    contract,
    live,
    detectedAt: iso(now),
  };
}

function rejectionEvent({ level, side, bar, contract, live, zoneGate, now }) {
  const resistance = side === "RESISTANCE";
  const zones = live ? zonesContaining(zoneGate, level.price) : [];
  const nearest = resistance ? bar.high : bar.low;
  return {
    id: `${contract}:${level.key}:${resistance ? "RES" : "SUP"}:REJ:${iso(bar.time)}`,
    type: LEVELS_TRAPS_EVENT_TYPES.REJECTED,
    barTime: iso(bar.time),
    barCloseTime: iso(bar.time + BAR_MS),
    level: level.price,
    levelSources: level.sources,
    side,
    nearestPrice: nearest,
    distanceToLevelPts: r2(Math.abs(level.price - nearest)),
    close: bar.close,
    closeAwayPts: r2(Math.abs(level.price - bar.close)),
    touchDistancePts: TOUCH_DISTANCE_PTS,
    inZone: !live || !zoneGate?.available ? null : zones.length > 0,
    zoneIds: zones.map((z) => z.id),
    warning: null,
    contract,
    live,
    detectedAt: iso(now),
  };
}

function warningFrom(event, bar) {
  return {
    warning: event.warning,
    eventId: event.id,
    eventType: event.type,
    level: event.level,
    trappedExtreme: event.pokeExtreme,
    setBarTime: iso(bar.time),
    barsSince: 0,
    expiresAfterBars: WARNING_EXPIRY_BARS,
    zoneIds: event.zoneIds,
  };
}

// Warnings set on earlier bars: undone by a close beyond the trapped extreme,
// or expired after WARNING_EXPIRY_BARS finished bars.
function ageWarnings(warnings, bar, cleared) {
  const keep = [];
  for (const w of warnings) {
    if (toMs(w.setBarTime) >= bar.time) { keep.push(w); continue; }
    const next = { ...w, barsSince: w.barsSince + 1 };
    const undone = w.warning === LEVELS_TRAPS_WARNINGS.LONG_RISK ? bar.close > w.trappedExtreme : bar.close < w.trappedExtreme;
    if (undone) cleared.push({ ...next, clearedBarTime: iso(bar.time), clearReason: "CLOSED_BEYOND_TRAPPED_EXTREME" });
    else if (next.barsSince >= WARNING_EXPIRY_BARS) cleared.push({ ...next, clearedBarTime: iso(bar.time), clearReason: "EXPIRED_AFTER_N_BARS" });
    else keep.push(next);
  }
  return keep;
}

function processBar({ bar, prev, bars, st, submicro, zoneGate, contract, live, now }) {
  const events = [];
  st.warnings = ageWarnings(st.warnings, bar, st.cleared);

  // 1. Open breaks (from earlier bars): a close back inside -> trap.
  const stillOpen = [];
  for (const p of st.pending) {
    const above = p.direction === "ABOVE";
    const next = { ...p, barsAfterPoke: p.barsAfterPoke + 1, extreme: above ? Math.max(p.extreme, bar.high) : Math.min(p.extreme, bar.low) };
    const back = above ? bar.close < p.price : bar.close > p.price;
    if (back) events.push(trapEvent({ pending: next, bar, contract, live, zoneGate, now }));
    else if (next.barsAfterPoke < TRAP_CLOSE_BACK_WINDOW_BARS) stillOpen.push(next);
    else st.breaksHeld += 1;
  }
  st.pending = stillOpen;

  // 2. New pokes and rejections at the levels as they stood when the bar opened.
  if (prev && fin(bar.high) && fin(bar.low)) {
    const open = new Set(st.pending.map((p) => p.key));
    for (const done of events) open.add(levelKey(done.level)); // same level, same bar: counted once
    const runs = {};
    for (const level of levelsAt({ bars, barTime: bar.time, submicro, zoneGate, live })) {
      if (open.has(level.key) || prev.close === level.price) continue;
      const resistance = prev.close < level.price;
      const past = resistance ? bar.high > level.price : bar.low < level.price;
      if (past) {
        const pending = {
          key: level.key, price: level.price, sources: level.sources,
          direction: resistance ? "ABOVE" : "BELOW", pokeBarTime: bar.time,
          extreme: resistance ? bar.high : bar.low, barsAfterPoke: 0,
        };
        const back = resistance ? bar.close < level.price : bar.close > level.price;
        if (back) events.push(trapEvent({ pending, bar, contract, live, zoneGate, now }));
        else st.pending.push(pending);
        continue;
      }
      const gap = resistance ? level.price - bar.high : bar.low - level.price;
      if (gap > TOUCH_DISTANCE_PTS) continue;
      // Touching: one rejection per run of consecutive touching bars.
      const prior = st.touchRuns[level.key];
      const run = prior && prior.lastTouchBarTime === prev.time ? { ...prior } : { rejected: false };
      run.lastTouchBarTime = bar.time;
      const turnedBack = resistance ? bar.close < level.price - TOUCH_DISTANCE_PTS : bar.close > level.price + TOUCH_DISTANCE_PTS;
      if (turnedBack && !run.rejected) {
        events.push(rejectionEvent({ level, side: resistance ? "RESISTANCE" : "SUPPORT", bar, contract, live, zoneGate, now }));
        run.rejected = true;
      }
      runs[level.key] = run;
    }
    st.touchRuns = runs; // only runs touched by this bar can continue
  }

  for (const e of events) if (e.warning && live) st.warnings.push(warningFrom(e, bar));
  return events;
}

// ---------- card ----------

function freshnessOf(bars5m) {
  const status = bars5m?.freshness?.status ?? null;
  const staleReason = !bars5m ? "ES_5M_NOT_LOADED"
    : bars5m.available !== true ? bars5m.reason || "ES_5M_UNAVAILABLE"
    : status === "STALE" ? "ES_5M_STALE"
    : status === "MISSING" ? "ES_5M_MISSING"
    : null;
  return { status, staleReason };
}

function sessionCounts(events, sessionStart) {
  const counts = { BUYERS_TRAPPED: 0, SELLERS_TRAPPED: 0, REJECTED: 0 };
  for (const e of events) if (toMs(e.barTime) >= sessionStart && counts[e.type] !== undefined) counts[e.type] += 1;
  return counts;
}

function warningSummary(warnings, cleared) {
  return {
    LONG_RISK: warnings.some((w) => w.warning === LEVELS_TRAPS_WARNINGS.LONG_RISK),
    SHORT_RISK: warnings.some((w) => w.warning === LEVELS_TRAPS_WARNINGS.SHORT_RISK),
    active: warnings,
    clearedThisBuild: cleared,
  };
}

export function resolveEngine29LevelsTraps({
  bars5m = null, // foundations' loadEs5mBars result
  submicro = null, // foundations' readSubmicroLevels result
  zoneGate = null, // foundations' readZoneGate result
  priorMemory = null,
  now = Date.now(),
} = {}) {
  const mem = priorMemory?.schema === ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA ? priorMemory : null;
  const fresh = freshnessOf(bars5m);
  const base = {
    schema: ENGINE29_V2_LEVELS_TRAPS_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    evaluatedAt: iso(Number(now)),
    constants: {
      touchDistancePts: TOUCH_DISTANCE_PTS,
      trapCloseBackWindowBars: TRAP_CLOSE_BACK_WINDOW_BARS,
      warningExpiryBars: WARNING_EXPIRY_BARS,
      liveBarMaxAgeMs: LIVE_BAR_MAX_AGE_MS,
    },
  };

  // No usable 5m bars: nothing new is read; memory is held, shown as held.
  if (!bars5m || bars5m.available !== true || !normalizeEsContract(bars5m.contract)) {
    const held = mem?.warnings || [];
    return {
      ...base,
      available: false,
      reason: fresh.staleReason || "ES_5M_CONTRACT_UNKNOWN",
      stale: true,
      staleReason: fresh.staleReason || "ES_5M_CONTRACT_UNKNOWN",
      memoryHeld: true,
      contract: mem?.contract ?? null,
      freshness: { es5mStatus: fresh.status, lastProcessedBarTime: mem?.lastProcessedBarTime ?? null },
      warnings: { ...warningSummary(held, []), heldFromMemory: true },
      newEvents: [],
      recentEvents: (mem?.events || []).slice(-PUBLISHED_EVENTS_MAX),
    };
  }

  const contract = normalizeEsContract(bars5m.contract);
  const st = {
    pending: mem?.pending || [],
    touchRuns: mem?.touchRuns || {},
    warnings: mem?.warnings || [],
    cleared: [],
    breaksHeld: 0,
  };
  let lastProcessed = toMs(mem?.lastProcessedBarTime);
  let contractChange = mem?.contractChange ?? null;

  // Contract change: levels, open breaks and warnings of the old contract are
  // cleared (prices are never mixed). The event log is kept, tagged by contract.
  if (mem?.contract && mem.contract !== contract) {
    for (const w of st.warnings) st.cleared.push({ ...w, clearedBarTime: null, clearReason: "CONTRACT_CHANGE" });
    st.pending = [];
    st.touchRuns = {};
    st.warnings = [];
    lastProcessed = NaN;
    contractChange = { from: mem.contract, to: contract, at: iso(Number(now)) };
  }

  const bars = finishedBars(bars5m.bars, "5m", now);
  const sessionStart = globexSessionStartMs(now);
  const from = Number.isFinite(lastProcessed) ? Math.max(sessionStart, lastProcessed + BAR_MS) : sessionStart;
  const liveFrom = Number(now) - LIVE_BAR_MAX_AGE_MS;
  const newEvents = [];
  let processed = 0;
  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i];
    if (bar.time < from) continue;
    const live = bar.time + BAR_MS >= liveFrom;
    newEvents.push(...processBar({ bar, prev: bars[i - 1] || null, bars, st, submicro, zoneGate, contract, live, now }));
    lastProcessed = bar.time;
    processed += 1;
  }

  const latest = bars.at(-1) || null;
  const currentLevels = latest
    ? levelsAt({ bars, barTime: latest.time + BAR_MS, submicro, zoneGate, live: latest.time + BAR_MS >= liveFrom })
    : [];
  const allEvents = [...(mem?.events || []), ...newEvents];
  const contractEvents = allEvents.filter((e) => e.contract === contract);

  return {
    ...base,
    available: true,
    reason: null,
    stale: fresh.staleReason !== null,
    staleReason: fresh.staleReason,
    contract,
    contractChange,
    freshness: {
      es5mStatus: fresh.status,
      lastFinishedBarTime: latest ? iso(latest.time) : null,
      lastProcessedBarTime: Number.isFinite(lastProcessed) ? iso(lastProcessed) : null,
      barsProcessedThisBuild: processed,
    },
    sources: {
      submicro: submicro?.available
        ? { available: true, levelCount: submicro.levelCount ?? submicro.levels?.length ?? 0, publishedAt: submicro.publishedAt ?? null,
          appliedTo: Number.isFinite(toMs(submicro.publishedAt)) ? "BARS_AFTER_PUBLISH" : "LIVE_BARS_ONLY" }
        : { available: false, reason: submicro?.reason ?? "NOT_LOADED" },
      zoneGate: zoneGate?.available
        ? { available: true, inZone: zoneGate.inZone, zoneIds: (zoneGate.zones || []).map((z) => z.id), asOf: zoneGate.asOf ?? null }
        : { available: false, reason: zoneGate?.reason ?? "NOT_LOADED", inZone: null },
    },
    currentLevels,
    pendingBreaks: st.pending.map((p) => ({ ...p, pokeBarTime: iso(p.pokeBarTime) })),
    touchRuns: Object.fromEntries(Object.entries(st.touchRuns).map(([k, v]) => [k, { ...v, lastTouchBarTime: iso(v.lastTouchBarTime) }])),
    breaksHeldThisBuild: st.breaksHeld,
    warnings: warningSummary(st.warnings, st.cleared),
    newEvents,
    recentEvents: contractEvents.slice(-PUBLISHED_EVENTS_MAX),
    sessionCounts: sessionCounts(contractEvents, sessionStart),
  };
}

// What is kept between builds (own state file), from this build's card and
// the prior memory's event log. Never from the published output.
export function levelsTrapsMemoryFromCard(card, priorMemory = null) {
  if (!card || card.schema !== ENGINE29_V2_LEVELS_TRAPS_SCHEMA || card.available !== true) return null;
  const mem = priorMemory?.schema === ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA ? priorMemory : null;
  const seen = new Set();
  const events = [...(mem?.events || []), ...(card.newEvents || [])].filter((e) => !seen.has(e.id) && seen.add(e.id));
  return {
    schema: ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA,
    savedAt: card.evaluatedAt,
    contract: card.contract,
    contractChange: card.contractChange ?? null,
    lastProcessedBarTime: card.freshness?.lastProcessedBarTime ?? null,
    pending: (card.pendingBreaks || []).map((p) => ({ ...p, pokeBarTime: toMs(p.pokeBarTime) })),
    touchRuns: Object.fromEntries(Object.entries(card.touchRuns || {}).map(([k, v]) => [k, { ...v, lastTouchBarTime: toMs(v.lastTouchBarTime) }])),
    warnings: card.warnings?.active || [],
    recentlyCleared: [...(mem?.recentlyCleared || []), ...(card.warnings?.clearedThisBuild || [])].slice(-RECENTLY_CLEARED_MAX),
    events: events.slice(-EVENT_LOG_MAX),
  };
}

export default resolveEngine29LevelsTraps;
