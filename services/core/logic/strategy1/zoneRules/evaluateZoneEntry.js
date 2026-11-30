// services/core/logic/strategy1/zoneRules/evaluateZoneEntry.js
//
// Engine 26A zone-entry ("wake-up") state for Strategy 1 zone rules v1
// (owner-locked Nov 30, 2026, §7 rules 1, 2, 3, 4; issue #444).
//
// Location only: reads the Engine 26A entry zone, the current price and the
// COMPLETED 10-minute bars available at decision time. It never reads
// Engine 3, Engine 4 or Engine 6, and never creates permission or orders.
//
// Phases:
//   OUTSIDE_ZONE        price is more than zoneExitTolerancePts beyond an edge
//                       (or has not re-entered yet). Engines 3/4 stay off.
//   ZONE_ENTRY_WAKE_UP  price re-entered the zone this cycle. Engines 3/4 start
//                       looking; hold counts start from zero.
//   IN_ZONE             price is inside the zone (or within the exit
//                       tolerance) since the wake-up.
//   NO_ZONE             no usable zone / price.

import {
  resolveStrategy1ZoneRulesConfig,
  STRATEGY1_ZONE_RULES_VERSION,
} from "./zoneRulesConfig.js";

const TEN_MINUTES_MS = 10 * 60 * 1000;

function toNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round2(value) {
  return value == null ? null : Number(value.toFixed(2));
}

// Bars use start time in seconds (time / t / tSec) or milliseconds.
function barStartMs(bar) {
  const raw = toNum(bar?.time ?? bar?.t ?? bar?.tSec ?? bar?.startTime);
  if (raw == null) return null;
  return raw < 1e12 ? raw * 1000 : raw;
}

// Only bars whose 10-minute window has closed at decision time are used.
export function completed10mBars(bars = [], nowMs = null) {
  if (!Array.isArray(bars)) return [];
  return bars
    .map((bar) => {
      const startMs = barStartMs(bar);
      const close = toNum(bar?.close ?? bar?.c);
      const low = toNum(bar?.low ?? bar?.l);
      const high = toNum(bar?.high ?? bar?.h);
      if (startMs == null || close == null) return null;
      const closeMs = startMs + TEN_MINUTES_MS;
      if (nowMs != null && closeMs > nowMs) return null;
      if (bar?.candleClosed === false) return null;
      return { startMs, closeMs, close, low: low ?? close, high: high ?? close };
    })
    .filter(Boolean)
    .sort((a, b) => a.startMs - b.startMs);
}

export function normalizeZoneRulesZone(candidate = null) {
  if (!candidate || typeof candidate !== "object") return null;
  const entry = candidate.entryZone || {};
  const location = candidate.location || {};
  const lo = toNum(
    candidate.entryZoneLow ?? entry.low ?? entry.lo ?? location.lo
  );
  const hi = toNum(
    candidate.entryZoneHigh ?? entry.high ?? entry.hi ?? location.hi
  );
  if (lo == null || hi == null) return null;
  const low = Math.min(lo, hi);
  const high = Math.max(lo, hi);
  const mid =
    toNum(
      candidate.entryZoneMidline ?? entry.midline ?? entry.mid ?? location.mid
    ) ?? round2((low + high) / 2);
  return {
    zoneId: candidate.zoneId ?? entry.zoneId ?? entry.id ?? null,
    candidateId: candidate.candidateId ?? null,
    lo: low,
    hi: high,
    mid,
  };
}

function distanceOutside(price, zone) {
  if (price > zone.hi) return price - zone.hi;
  if (price < zone.lo) return zone.lo - price;
  return 0;
}

function relationOf(price, zone, config) {
  const d = distanceOutside(price, zone);
  if (d === 0) return "INSIDE_ZONE";
  if (d <= config.zoneProximityPts) return "NEAR_ZONE";
  return price > zone.hi ? "ABOVE_ZONE" : "BELOW_ZONE";
}

function closeOutsideTolerance(close, zone, config) {
  return distanceOutside(close, zone) > config.zoneExitTolerancePts;
}

// Without saved state: the zone was entered at the close of the latest
// completed 10m bar that closed outside the exit tolerance. If none is in the
// window, price has been in the zone at least since the window start.
function deriveEnteredAtFromBars(bars, zone, config) {
  for (let i = bars.length - 1; i >= 0; i -= 1) {
    if (closeOutsideTolerance(bars[i].close, zone, config)) {
      return { enteredAtMs: bars[i].closeMs, source: "BARS_LAST_CLOSE_OUTSIDE" };
    }
  }
  if (bars.length) {
    return { enteredAtMs: bars[0].startMs, source: "BARS_WINDOW_START" };
  }
  return { enteredAtMs: null, source: "UNKNOWN" };
}

function floorTo10m(ms) {
  return Math.floor(ms / TEN_MINUTES_MS) * TEN_MINUTES_MS;
}

function emptyResult({ config, zone, price, nowMs, reason }) {
  return {
    engine: "engine26A.strategy1ZoneEntry.v1",
    version: STRATEGY1_ZONE_RULES_VERSION,
    enabled: true,
    phase: "NO_ZONE",
    engineLookingActive: false,
    zoneEntryWakeUp: false,
    resetNow: false,
    zoneId: zone?.zoneId ?? null,
    candidateId: zone?.candidateId ?? null,
    zone,
    currentPrice: price,
    evaluatedAtMs: nowMs,
    relation: null,
    distanceOutsidePoints: null,
    withinProximity: false,
    enteredAtMs: null,
    enteredAtSource: null,
    sideRules: { longAllowed: false, shortAllowed: false },
    reasonCodes: [reason],
    config,
  };
}

export function evaluateStrategy1ZoneEntry({
  config: configOverrides = null,
  nowMs = null,
  currentPrice = null,
  engine26LocationCandidate = null,
  bars10m = [],
  priorState = null,
} = {}) {
  const config = resolveStrategy1ZoneRulesConfig(configOverrides);
  const zone = normalizeZoneRulesZone(engine26LocationCandidate);
  const price = toNum(
    currentPrice ??
      engine26LocationCandidate?.currentPrice ??
      engine26LocationCandidate?.price
  );
  const now = toNum(nowMs);

  if (!zone || price == null || now == null) {
    return emptyResult({
      config,
      zone,
      price,
      nowMs: now,
      reason: !zone
        ? "ZONE_RULES_ENTRY_ZONE_MISSING"
        : price == null
        ? "ZONE_RULES_PRICE_MISSING"
        : "ZONE_RULES_EVALUATION_TIME_MISSING",
    });
  }

  const bars = completed10mBars(bars10m, now);
  const reasonCodes = [];
  const sameZone =
    priorState &&
    typeof priorState === "object" &&
    priorState.zoneId != null &&
    priorState.zoneId === zone.zoneId;
  const priorPhase = sameZone ? priorState.phase : null;
  const priorInZone = ["ZONE_ENTRY_WAKE_UP", "IN_ZONE"].includes(priorPhase);

  const d = distanceOutside(price, zone);
  const relation = relationOf(price, zone, config);
  const exited = d > config.zoneExitTolerancePts;
  const inside = d === 0;

  let phase;
  let enteredAtMs = null;
  let enteredAtSource = null;
  let resetNow = false;

  if (exited) {
    phase = "OUTSIDE_ZONE";
    resetNow = priorInZone;
    reasonCodes.push(
      resetNow ? "ZONE_RULES_ZONE_EXIT_RESET" : "ZONE_RULES_OUTSIDE_ZONE"
    );
  } else if (priorInZone) {
    phase = "IN_ZONE";
    enteredAtMs = toNum(priorState.enteredAtMs);
    enteredAtSource = priorState.enteredAtSource || "STATE";
    reasonCodes.push("ZONE_RULES_IN_ZONE");
  } else if (inside && priorPhase === "OUTSIDE_ZONE") {
    phase = "ZONE_ENTRY_WAKE_UP";
    enteredAtMs = now;
    enteredAtSource = "CYCLE_PRICE_REENTRY";
    reasonCodes.push("ZONE_RULES_ZONE_ENTRY_WAKE_UP");
  } else if (inside) {
    // No saved state for this zone (first run, restart or new zone).
    const derived = deriveEnteredAtFromBars(bars, zone, config);
    phase = "ZONE_ENTRY_WAKE_UP";
    enteredAtMs = derived.enteredAtMs ?? now;
    enteredAtSource = derived.enteredAtMs != null ? derived.source : "CYCLE_NO_HISTORY";
    reasonCodes.push(
      "ZONE_RULES_ZONE_ENTRY_WAKE_UP",
      "ZONE_RULES_ENTRY_TIME_DERIVED_FROM_COMPLETED_BARS"
    );
  } else {
    // Within the tolerance band but has not re-entered the zone itself.
    phase = "OUTSIDE_ZONE";
    reasonCodes.push("ZONE_RULES_NEAR_ZONE_NOT_REENTERED");
  }

  // A completed 10m close beyond the exit tolerance after the entry means
  // price left and came back between cycles: the entry restarts there.
  if (phase === "IN_ZONE" && enteredAtMs != null) {
    const outsideCloses = bars.filter(
      (bar) =>
        bar.closeMs > enteredAtMs &&
        closeOutsideTolerance(bar.close, zone, config)
    );
    if (outsideCloses.length) {
      const last = outsideCloses[outsideCloses.length - 1];
      phase = "ZONE_ENTRY_WAKE_UP";
      enteredAtMs = last.closeMs;
      enteredAtSource = "BAR_CLOSE_REENTRY";
      resetNow = true;
      reasonCodes.push(
        "ZONE_RULES_COMPLETED_10M_CLOSE_OUTSIDE_ZONE_RESET",
        "ZONE_RULES_ZONE_ENTRY_WAKE_UP"
      );
    }
  }

  const engineLookingActive = ["ZONE_ENTRY_WAKE_UP", "IN_ZONE"].includes(phase);

  // ---- Facts since entry (completed bars only; no lookahead) ---------------
  let completed10mBarsInZone = 0;
  let minutesInZone = null;
  let latest10mClose = null;
  let latest10mCloseTimeMs = null;
  let closeBelowMidlineSinceEntry = false;
  let closeAboveMidlineSinceEntry = false;
  let lowSinceEntry = null;
  let highSinceEntry = null;

  if (engineLookingActive && enteredAtMs != null) {
    minutesInZone = round2((now - enteredAtMs) / 60000);
    const sinceEntry = bars.filter((bar) => bar.closeMs > enteredAtMs);
    completed10mBarsInZone = sinceEntry.filter(
      (bar) => bar.close >= zone.lo && bar.close <= zone.hi
    ).length;
    if (sinceEntry.length) {
      const last = sinceEntry[sinceEntry.length - 1];
      latest10mClose = last.close;
      latest10mCloseTimeMs = last.closeMs;
    }
    closeBelowMidlineSinceEntry = sinceEntry.some((bar) => bar.close < zone.mid);
    closeAboveMidlineSinceEntry = sinceEntry.some((bar) => bar.close > zone.mid);

    const entryBarStart = floorTo10m(enteredAtMs);
    const extremeBars = bars.filter((bar) => bar.startMs >= entryBarStart);
    const priorSameEntry =
      sameZone && toNum(priorState.enteredAtMs) === enteredAtMs;
    const lows = [price, ...extremeBars.map((bar) => bar.low)];
    const highs = [price, ...extremeBars.map((bar) => bar.high)];
    if (priorSameEntry && toNum(priorState.lowSinceEntry) != null) {
      lows.push(toNum(priorState.lowSinceEntry));
    }
    if (priorSameEntry && toNum(priorState.highSinceEntry) != null) {
      highs.push(toNum(priorState.highSinceEntry));
    }
    lowSinceEntry = Math.min(...lows);
    highSinceEntry = Math.max(...highs);
  }

  const dwellSatisfied =
    engineLookingActive &&
    minutesInZone != null &&
    minutesInZone >= config.zoneDwellMinutes &&
    completed10mBarsInZone >= config.minCompleted10mBarsInZone;

  const half =
    price > zone.mid ? "TOP_HALF" : price < zone.mid ? "BOTTOM_HALF" : "AT_MIDLINE";

  // Rule 3: LONG A++ — pullback near the midline that holds at or above it.
  const longMidlineRetest =
    engineLookingActive &&
    lowSinceEntry != null &&
    lowSinceEntry <= zone.mid + config.midlineNearPts &&
    lowSinceEntry >= zone.mid - config.midlineNearPts &&
    closeBelowMidlineSinceEntry !== true &&
    price >= zone.mid;

  // Rule 4 mirror: LONG after 20 min in zone and a completed 10m close above
  // the midline; never from the bottom half.
  const longDwellMidlineClose =
    dwellSatisfied &&
    latest10mClose != null &&
    latest10mClose > zone.mid &&
    price >= zone.mid;

  // Rule 4: SHORT after 20 min in zone and a completed 10m close below the
  // midline; never from the top half.
  const shortDwellMidlineClose =
    dwellSatisfied &&
    latest10mClose != null &&
    latest10mClose < zone.mid &&
    price <= zone.mid;

  const longAllowed = longMidlineRetest || longDwellMidlineClose;
  const shortAllowed = shortDwellMidlineClose;

  const longBlockers = [];
  const shortBlockers = [];
  if (!engineLookingActive) {
    longBlockers.push("ZONE_RULES_NOT_IN_ZONE");
    shortBlockers.push("ZONE_RULES_NOT_IN_ZONE");
  } else {
    if (!longAllowed) {
      if (price < zone.mid) longBlockers.push("ZONE_RULES_NO_LONG_IN_BOTTOM_HALF");
      else if (closeBelowMidlineSinceEntry && !dwellSatisfied)
        longBlockers.push("ZONE_RULES_LONG_MIDLINE_NOT_HELD");
      else if (lowSinceEntry != null && lowSinceEntry > zone.mid + config.midlineNearPts && !dwellSatisfied)
        longBlockers.push("ZONE_RULES_LONG_NO_MIDLINE_PULLBACK_YET");
      else longBlockers.push("ZONE_RULES_LONG_SETUP_NOT_MET");
    }
    if (!shortAllowed) {
      if (price > zone.mid) shortBlockers.push("ZONE_RULES_NO_SHORT_IN_TOP_HALF");
      if (!dwellSatisfied) shortBlockers.push("ZONE_RULES_SHORT_NEEDS_20_MIN_IN_ZONE");
      if (latest10mClose == null || latest10mClose >= zone.mid)
        shortBlockers.push("ZONE_RULES_SHORT_NEEDS_10M_CLOSE_BELOW_MIDLINE");
    }
  }

  return {
    engine: "engine26A.strategy1ZoneEntry.v1",
    version: STRATEGY1_ZONE_RULES_VERSION,
    enabled: true,
    phase,
    engineLookingActive,
    zoneEntryWakeUp: phase === "ZONE_ENTRY_WAKE_UP",
    resetNow,
    zoneId: zone.zoneId,
    candidateId: zone.candidateId,
    zone,
    currentPrice: price,
    evaluatedAtMs: now,
    relation,
    distanceOutsidePoints: round2(d),
    withinProximity: d <= config.zoneProximityPts,
    half,
    enteredAtMs,
    enteredAt: enteredAtMs != null ? new Date(enteredAtMs).toISOString() : null,
    enteredAtSource,
    minutesInZone,
    completed10mBarsInZone,
    dwellSatisfied,
    latest10mClose,
    latest10mCloseTime:
      latest10mCloseTimeMs != null ? new Date(latest10mCloseTimeMs).toISOString() : null,
    latest10mCloseVsMidline:
      latest10mClose == null
        ? null
        : latest10mClose > zone.mid
        ? "ABOVE"
        : latest10mClose < zone.mid
        ? "BELOW"
        : "AT",
    closeBelowMidlineSinceEntry,
    closeAboveMidlineSinceEntry,
    lowSinceEntry,
    highSinceEntry,
    sideRules: {
      longAllowed,
      shortAllowed,
      longMidlineRetest,
      longDwellMidlineClose,
      shortDwellMidlineClose,
      longBlockers,
      shortBlockers,
    },
    reasonCodes,
    config,
    noPermissionCreated: true,
    noExecution: true,
  };
}

export default evaluateStrategy1ZoneEntry;
