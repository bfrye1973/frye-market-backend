// services/core/logic/engine26/engine26LocationAlarmV2.js
//
// Engine 26 location alarm V2 (issue #506). Pure, deterministic helpers.
// Behind the flag ENGINE26_LOCATION_ALARM_V2 (default OFF). With the flag off
// nothing here is called and Engine 26 output is unchanged. With the flag on
// it supersedes ENGINE26_NEAR_ZONE_V1.
//
// Owner design (locked Dec 2, 2026, #506):
//  1. Check ALL approved owner zones every cycle. Report the nearest zone above
//     and below price (with distances) and every zone price is in or near.
//  2. "At zone" alarm: price inside a zone -> AT_ZONE; price within the §8 15%
//     band of that zone's width, on the side price is on -> NEAR_ZONE.
//       price above a zone: band edge = zoneHigh + 15% x width
//       price below a zone: band edge = zoneLow  - 15% x width
//     Wicks count: the LAST COMPLETED 10m bar touching the zone (AT_ZONE) or the
//     band on the side price is on (NEAR_ZONE) also fires. Never the forming
//     bar. Price past a zone and its band is reported as outside (ABOVE_ZONE /
//     BELOW_ZONE); sweep vs break stays with Engine 3.
//  3. Engine 26 never decides direction. No LONG/SHORT is emitted here.
//  4. No favourite / continuity zone for selection.
//  5. Exception: an open Strategy 1 trade keeps its entry zone (reported as
//     openTradeZone and used as the candidate zone) until the trade closes.
//
// Rules chosen here (documented in the PR and docs/engine28/STATE.md):
//  - Completed bars: the #505 rule (completedBars10mAsOf: marked completed, or
//    not the last bar of the array, AND closed at or before the snapshot time)
//    plus one addition: an UNFLAGGED last bar whose 10 minutes have ended at
//    the snapshot time also counts (saved snapshots often carry no forming bar
//    yet; without this the wick check would read a bar one period stale). A
//    bar marked completed:false, or one still inside its 10 minutes, never
//    counts. Only the most recent completed bar is used for the wick touch,
//    so a wick keeps the alarm on until the next 10m bar completes.
//  - Primary alarm (atZone) when several zones fire: AT_ZONE before NEAR_ZONE,
//    live price before wick, then the smaller live distance to the zone edge,
//    then the lower zone. Every alarmed zone is still listed in `alarms`.
//  - Candidate zone: open-trade zone, else the primary alarm zone, else the
//    nearer of nearestAbove / nearestBelow (tie -> below). Only the first two
//    make the candidate active (wake Engines 3 and 4).
//
// No permission, no execution, no authority over any other engine.

import { ENGINE3_SHADOW_CONFIG } from "../engine3/v6/engine3ShadowConfig.js";
import { completedBars10mAsOf } from "./engine26NearZoneV1.js";

function parseTimeMs(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Last completed 10m bar at the snapshot time (see the rule above). Never a
 * bar that is still forming.
 */
export function lastCompletedBar10m(bars10m = [], snapshotTime = null) {
  const source = Array.isArray(bars10m) ? bars10m : [];
  const completed = completedBars10mAsOf(source, snapshotTime);
  const last = source[source.length - 1];
  const nowMs = parseTimeMs(snapshotTime);
  const lastStartMs = parseTimeMs(last?.time ?? last?.t ?? last?.tSec);
  if (
    last &&
    last.completed === undefined &&
    nowMs !== null &&
    lastStartMs !== null &&
    lastStartMs + TEN_MINUTES_MS <= nowMs
  ) {
    const extra = completedBars10mAsOf([{ ...last, completed: true }], snapshotTime);
    if (extra.length === 1) completed.push(extra[0]);
  }
  return completed.length > 0 ? completed[completed.length - 1] : null;
}

export const ENGINE26_LOCATION_ALARM_V2_VERSION = "engine26.locationAlarm.v2";

/*
 * Wick rule switch (Sentinel #507 finding 2, pending owner). false = owner's
 * Dec 2 design: any wick of the last completed 10m bar into the zone / band
 * counts. true = Sentinel's alternative: a wick-only touch counts only if that
 * bar also CLOSED inside the zone or its 15% band (either side). Live-price
 * touches are never affected. One-line switch; tests cover both values.
 */
export const ENGINE26_LOCATION_ALARM_WICK_REQUIRES_CLOSE_IN_BAND = false;

const TICK = 0.25;
const roundTick = (value) =>
  value === null || value === undefined ? null : Math.round(value / TICK) * TICK;

// Single owner-locked value (0.15). Read, never redefined here.
export const ENGINE26_LOCATION_ALARM_PCT_OF_WIDTH =
  ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth;

// Float guard for price differences (prices are 0.25 ticks).
const EPS = 1e-9;
const TEN_MINUTES_MS = 10 * 60 * 1000;

const num = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const round2 = (value) =>
  value === null || value === undefined ? null : Math.round(value * 100) / 100;

export function isEngine26LocationAlarmV2Enabled(env = process.env) {
  const raw = String(env?.ENGINE26_LOCATION_ALARM_V2 ?? "")
    .trim()
    .toLowerCase();
  return ["1", "true", "yes", "on"].includes(raw);
}

function geometryOf(zone, pct) {
  const a = num(zone?.lo ?? zone?.low);
  const b = num(zone?.hi ?? zone?.high);
  if (a === null || b === null) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const width = hi - lo;
  if (!(width > 0)) return null;
  return { lo, hi, width, mid: (lo + hi) / 2, bandRaw: width * pct };
}

// Intervals are closed; EPS keeps 0.25-tick edges inclusive.
const overlaps = (aLo, aHi, bLo, bHi) => aLo <= bHi + EPS && aHi >= bLo - EPS;

const ALARM_RANK = { AT_ZONE: 2, NEAR_ZONE: 1 };

function strongest(a, b) {
  return (ALARM_RANK[a] || 0) >= (ALARM_RANK[b] || 0) ? a || null : b || null;
}

/**
 * Evaluate one zone against the live price and the last completed 10m bar.
 */
function evaluateZone({ zone, zoneId, rank, g, price, lastBar, wickRequiresCloseInBand }) {
  let relation;
  let distanceToEdgePoints;
  let bandEdge = null;
  if (price >= g.lo - EPS && price <= g.hi + EPS) {
    relation = "INSIDE";
    distanceToEdgePoints = 0;
  } else if (price > g.hi) {
    relation = "ABOVE_ZONE";
    distanceToEdgePoints = price - g.hi;
    bandEdge = g.hi + g.bandRaw;
  } else {
    relation = "BELOW_ZONE";
    distanceToEdgePoints = g.lo - price;
    bandEdge = g.lo - g.bandRaw;
  }

  const liveTouch =
    relation === "INSIDE"
      ? "AT_ZONE"
      : distanceToEdgePoints <= g.bandRaw + EPS
      ? "NEAR_ZONE"
      : null;

  // Wick: last completed bar range vs the zone, then vs the band on the side
  // price is on now (price inside the zone: the zone itself is enough).
  let wickTouch = null;
  const barClosedInZoneOrBand =
    Boolean(lastBar) &&
    lastBar.close >= g.lo - g.bandRaw - EPS &&
    lastBar.close <= g.hi + g.bandRaw + EPS;
  if (lastBar && (wickRequiresCloseInBand !== true || barClosedInZoneOrBand)) {
    if (overlaps(lastBar.low, lastBar.high, g.lo, g.hi)) {
      wickTouch = "AT_ZONE";
    } else if (
      relation === "ABOVE_ZONE" &&
      overlaps(lastBar.low, lastBar.high, g.hi, g.hi + g.bandRaw)
    ) {
      wickTouch = "NEAR_ZONE";
    } else if (
      relation === "BELOW_ZONE" &&
      overlaps(lastBar.low, lastBar.high, g.lo - g.bandRaw, g.lo)
    ) {
      wickTouch = "NEAR_ZONE";
    }
  }

  const alarm = strongest(liveTouch, wickTouch);
  const source = !alarm
    ? null
    : liveTouch === alarm && wickTouch === alarm
    ? "LIVE_PRICE_AND_COMPLETED_BAR_WICK"
    : liveTouch === alarm
    ? "LIVE_PRICE"
    : "COMPLETED_BAR_WICK";

  return {
    zoneId,
    low: g.lo,
    high: g.hi,
    midline: roundTick(g.mid),
    widthPoints: round2(g.width),
    bandPoints: round2(g.bandRaw),
    relation,
    distanceToEdgePoints: round2(distanceToEdgePoints),
    bandEdge: round2(bandEdge),
    liveTouch,
    wickTouch,
    alarm,
    source,
    _rank: rank,
    _distanceRaw: distanceToEdgePoints,
    _zone: zone,
  };
}

const publicView = (row) => {
  if (!row) return null;
  // eslint-disable-next-line no-unused-vars
  const { _rank, _distanceRaw, _zone, ...view } = row;
  return view;
};

const nearestView = (row) =>
  row
    ? {
        zoneId: row.zoneId,
        low: row.low,
        high: row.high,
        midline: row.midline,
        bandPoints: row.bandPoints,
        distancePoints: row.distanceToEdgePoints,
        alarm: row.alarm,
      }
    : null;

const text = (v) => (v === null || v === undefined ? "" : String(v).trim());

// Stored entry-zone bounds on a trade record (Engine 8 / journal shapes).
function tradeZoneBounds(trade) {
  const candidates = [
    trade?.entryZone,
    trade?.identity?.entryZone,
    trade?.setup?.entryZone,
    trade?.setup?.engine26?.entryZone,
    trade?.setup?.confluence?.context?.reaction?.engine3V5?.normalizedZoneInput?.zone,
    trade?.setup?.confluence?.context?.reaction?.engine3ReactionValidation5m?.negotiatedZone,
  ];
  for (const z of candidates) {
    const a = num(z?.low ?? z?.lo);
    const b = num(z?.high ?? z?.hi);
    if (a !== null && b !== null && Math.max(a, b) > Math.min(a, b)) {
      return { low: Math.min(a, b), high: Math.max(a, b) };
    }
  }
  return null;
}

function tradeOpenedMs(trade) {
  for (const v of [trade?.entry?.filledAt, trade?.entry?.time, trade?.openedAt, trade?.createdAt]) {
    const ms = Date.parse(String(v ?? ""));
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

/**
 * Open Strategy 1 PAPER trades and the one whose zone is kept.
 * More than one open trade (Engine 8 normally allows one): all are listed;
 * if they are on different zones the most recently opened trade's zone is
 * kept (ties: the later one in the list) and multiple = true is reported.
 */
export function findOpenStrategy1Trades({
  openPaperTrades = [],
  symbol,
  strategyId,
} = {}) {
  const expectedSymbol = text(symbol).toUpperCase();
  const expectedStrategyId = text(strategyId);
  const trades = (Array.isArray(openPaperTrades) ? openPaperTrades : [])
    .filter((trade) =>
      text(trade?.symbol).toUpperCase() === expectedSymbol &&
      text(trade?.strategyId ?? trade?.identity?.strategyId) === expectedStrategyId &&
      text(trade?.status).toUpperCase() === "OPEN" &&
      text(trade?.accountMode).toUpperCase() === "PAPER")
    .map((trade, index) => ({
      trade,
      index,
      openedMs: tradeOpenedMs(trade),
      tradeId: text(trade?.tradeId ?? trade?.id) || null,
      candidateId:
        text(
          trade?.candidateId ??
            trade?.identity?.candidateId ??
            trade?.setup?.candidateId ??
            trade?.setup?.engine26?.candidateId ??
            trade?.signalEvent?.candidateId
        ) || null,
      zoneId:
        text(
          trade?.zoneId ??
            trade?.identity?.zoneId ??
            trade?.setup?.zoneId ??
            trade?.setup?.engine26?.zoneId ??
            trade?.signalEvent?.zoneId
        ) || null,
      zoneBounds: tradeZoneBounds(trade),
    }));
  if (trades.length === 0) return { selected: null, all: [], multiple: false };
  const selected = [...trades].sort(
    (a, b) => (a.openedMs ?? -Infinity) - (b.openedMs ?? -Infinity) || a.index - b.index
  )[trades.length - 1];
  return { selected, all: trades, multiple: trades.length > 1 };
}

/** First-match helper kept for callers that need one trade. */
export function findOpenStrategy1Trade(args = {}) {
  return findOpenStrategy1Trades(args).selected;
}

/**
 * Location alarm for the current cycle.
 *
 * zones: approved owner zones, each { lo, hi, zoneId, sourceZone? } (rank =
 *        array order, used only as a final tie-break).
 * openTradeZone: optional { zoneId, lo, hi, tradeId, candidateId } of the zone
 *        an open Strategy 1 PAPER trade belongs to (resolved by the caller).
 */
export function resolveEngine26LocationAlarm({
  zones = [],
  currentPrice = null,
  bars10m = [],
  snapshotTime = null,
  openTradeZone = null,
  pct = ENGINE26_LOCATION_ALARM_PCT_OF_WIDTH,
  wickRequiresCloseInBand = ENGINE26_LOCATION_ALARM_WICK_REQUIRES_CLOSE_IN_BAND,
} = {}) {
  const price = num(currentPrice);
  const lastBar = lastCompletedBar10m(bars10m, snapshotTime);

  const base = {
    version: ENGINE26_LOCATION_ALARM_V2_VERSION,
    enabled: true,
    pctOfWidth: pct,
    currentPrice: price,
    // Engine 26 never decides direction (owner rule 3).
    direction: null,
    directionAuthority: "ENGINE3",
    lastCompletedBar: lastBar
      ? {
          closeTimeMs: lastBar.closeTimeMs,
          high: lastBar.high,
          low: lastBar.low,
          close: lastBar.close,
        }
      : null,
    completedBarsUsed: lastBar ? 1 : 0,
    wickRequiresCloseInBand: wickRequiresCloseInBand === true,
    stopsAndTargetsUseRealZoneLines: true,
    noPermissionCreated: true,
    noExecution: true,
  };

  if (price === null) {
    return {
      ...base,
      state: "NONE",
      zones: [],
      alarms: [],
      atZone: null,
      nearestAbove: null,
      nearestBelow: null,
      containingZoneId: null,
      openTradeZone: openTradeZone || null,
      selectedZoneId: null,
      selectedZoneRef: null,
      selectionRule: null,
      candidateActive: false,
      reasonCodes: ["ENGINE26_LOCATION_ALARM_V2_NO_PRICE"],
    };
  }

  const rows = (Array.isArray(zones) ? zones : [])
    .map((zone, rank) => {
      const g = geometryOf(zone, pct);
      if (!g) return null;
      return evaluateZone({ zone, zoneId: zone?.zoneId ?? null, rank, g, price, lastBar, wickRequiresCloseInBand });
    })
    .filter(Boolean);

  const alarmed = rows
    .filter((r) => r.alarm)
    .sort((a, b) => {
      const ra = ALARM_RANK[a.alarm];
      const rb = ALARM_RANK[b.alarm];
      if (ra !== rb) return rb - ra;
      const la = a.liveTouch === a.alarm ? 1 : 0;
      const lb = b.liveTouch === b.alarm ? 1 : 0;
      if (la !== lb) return lb - la;
      if (a._distanceRaw !== b._distanceRaw) return a._distanceRaw - b._distanceRaw;
      if (a.low !== b.low) return a.low - b.low;
      return a._rank - b._rank;
    });

  const above = rows
    .filter((r) => r.relation === "BELOW_ZONE")
    .sort((a, b) => a.low - b.low || a._rank - b._rank)[0] || null;
  const below = rows
    .filter((r) => r.relation === "ABOVE_ZONE")
    .sort((a, b) => b.high - a.high || a._rank - b._rank)[0] || null;
  const containing = rows.find((r) => r.relation === "INSIDE") || null;

  const primary = alarmed[0] || null;

  // Candidate zone: open-trade zone, else the primary alarm, else nearest.
  const openTradeRow = openTradeZone
    ? rows.find((r) => r.zoneId && r.zoneId === openTradeZone.zoneId) || null
    : null;
  let selected = null;
  let selectionRule = null;
  if (openTradeRow) {
    selected = openTradeRow;
    selectionRule = "OPEN_STRATEGY1_TRADE_ZONE_KEPT";
  } else if (primary) {
    selected = primary;
    selectionRule = "ALARM_ZONE";
  } else if (above || below) {
    selected =
      !above ? below : !below ? above : above._distanceRaw < below._distanceRaw ? above : below;
    selectionRule = "NEAREST_ZONE_NO_ALARM";
  }

  const reasonCodes = [
    primary
      ? `ENGINE26_LOCATION_ALARM_V2_${primary.alarm}`
      : "ENGINE26_LOCATION_ALARM_V2_NO_ALARM",
    primary ? `ENGINE26_LOCATION_ALARM_V2_SOURCE_${primary.source}` : null,
    alarmed.length > 1 ? "ENGINE26_LOCATION_ALARM_V2_SEVERAL_ZONES_IN_RANGE" : null,
    openTradeZone && !openTradeRow
      ? "ENGINE26_LOCATION_ALARM_V2_OPEN_TRADE_ZONE_NOT_IN_INVENTORY"
      : null,
    selectionRule ? `ENGINE26_LOCATION_ALARM_V2_${selectionRule}` : null,
    "ENGINE26_LOCATION_ALARM_V2_NO_DIRECTION",
  ].filter(Boolean);

  return {
    ...base,
    state: primary ? primary.alarm : "NONE",
    zones: rows.slice().sort((a, b) => a.low - b.low || a._rank - b._rank).map(publicView),
    alarms: alarmed.map(publicView),
    atZone: publicView(primary),
    nearestAbove: nearestView(above),
    nearestBelow: nearestView(below),
    containingZoneId: containing ? containing.zoneId : null,
    openTradeZone: openTradeZone
      ? {
          ...openTradeZone,
          inInventory: Boolean(openTradeRow),
          alarm: openTradeRow ? openTradeRow.alarm : null,
          keptForManagement: Boolean(openTradeRow),
        }
      : null,
    selectedZoneId: selected ? selected.zoneId : null,
    selectedZoneRef: selected ? selected._zone : null,
    selectedZoneAlarm: selected ? selected.alarm : null,
    selectionRule,
    candidateActive: Boolean(openTradeRow) || Boolean(primary),
    reasonCodes,
  };
}
