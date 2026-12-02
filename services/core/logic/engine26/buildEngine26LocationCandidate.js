// services/core/logic/engine26/buildEngine26LocationCandidate.js
// Engine 26A — reaction-independent location discovery and reaction handoff.
//
// Ownership:
//   Engine 26A answers: "Where is the meaningful trade location?"
//
// Allowed inputs:
//   - Engine 22 structure
//   - Current price
//   - Engine 1 / SMZ / manual-zone context already loaded by the snapshot builder
//   - Engine 25 supporting context
//
// Forbidden inputs:
//   - Engine 3 reaction results
//   - Engine 4 participation results
//   - Engine 6 permission
//   - Engine 15 readiness
//
// This module creates no permission, sizing, official stop/targets, execution,
// journal result, or broker instruction.

import { createHash } from "node:crypto";
import {
  readEngine26ManualImbalanceZones,
} from "./readManualImbalanceZones.js";
import {
  resolveEngine26Strategy1Identity,
  STRATEGY1_SETUP_CLASS,
} from "./strategy1/resolveStrategy1Identity.js";
import { buildStrategy1Facts } from "./strategy1/buildStrategy1Facts.js";
import { buildStrategy1LocationEvent } from "./strategy1/buildStrategy1LocationEvent.js";
import {
  readNegotiatedZoneMemory,
  writeNegotiatedZoneMemory,
  DEFAULT_MEMORY_PATH,
} from "./strategy1/negotiatedZoneMemoryStore.js";
import {
  buildStrategy1MemoryKey,
  updateNegotiatedZoneMemory,
  retirePriorMemoryRecord,
} from "./strategy1/updateNegotiatedZoneMemory.js";
import {
  normalizeEngine26Zone,
  buildEngine26TradeZoneView,
  buildEngine26LocationView,
  buildEngine26LogicalZoneKey,
} from "./engine26ZoneContract.js";
import {
  isEngine26NearZoneV1Enabled,
  resolveEngine26NearZone,
  nearZoneGeometry,
  ENGINE26_NEAR_ZONE_V1_VERSION,
} from "./engine26NearZoneV1.js";
import {
  isEngine26LocationAlarmV2Enabled,
  resolveEngine26LocationAlarm,
  findOpenStrategy1Trades,
  ENGINE26_LOCATION_ALARM_V2_VERSION,
} from "./engine26LocationAlarmV2.js";

const DEFAULT_TICK_SIZE = 0.25;
const DEFAULT_MONITORING_RANGE_POINTS = 25;
const DEFAULT_ACTIVATION_RANGE_POINTS = 4;

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

function positiveNumber(value) {
  const number = toFiniteNumber(value);

  return number !== null && number > 0 ? number : null;
}

function roundToTick(value, tickSize = DEFAULT_TICK_SIZE) {
  const number = toFiniteNumber(value);

  if (number === null) return null;

  return Number(
    (Math.round(number / tickSize) * tickSize).toFixed(2)
  );
}

function round2(value) {
  const number = toFiniteNumber(value);

  return number === null
    ? null
    : Number(number.toFixed(2));
}

function stableHash(prefix, parts) {
  const body = parts
    .map((part) => String(part ?? "NULL").trim().toUpperCase())
    .join("|");

  const hash = createHash("sha256")
    .update(body)
    .digest("hex")
    .slice(0, 20);

  return `${prefix}-${hash}`;
}

function normalizeDirection(value) {
  const text = String(value || "")
    .trim()
    .toUpperCase();

  if (["LONG", "UP", "BULL", "BULLISH"].includes(text)) {
    return "LONG";
  }

  if (["SHORT", "DOWN", "BEAR", "BEARISH"].includes(text)) {
    return "SHORT";
  }

  if (text.includes("LONG")) return "LONG";
  if (text.includes("SHORT")) return "SHORT";

  return "NEUTRAL";
}

function normalizeId(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function findMatchingOpenStrategy1Trade({
  openPaperTrades,
  symbol,
  strategyId,
  candidateId,
  zoneId,
}) {
  const trades = Array.isArray(openPaperTrades)
    ? openPaperTrades
    : [];

  const expectedSymbol = String(symbol || "")
    .trim()
    .toUpperCase();

  const expectedStrategyId = normalizeId(strategyId);
  const expectedCandidateId = normalizeId(candidateId);
  const expectedZoneId = normalizeId(zoneId);

  return (
    trades.find((trade) => {
      const tradeSymbol = String(trade?.symbol || "")
        .trim()
        .toUpperCase();

      const tradeStrategyId = normalizeId(
        trade?.strategyId ?? trade?.identity?.strategyId
      );

      const tradeStatus = String(trade?.status || "")
        .trim()
        .toUpperCase();

      const tradeAccountMode = String(
        trade?.accountMode || ""
      )
        .trim()
        .toUpperCase();

      if (
        tradeSymbol !== expectedSymbol ||
        tradeStrategyId !== expectedStrategyId ||
        tradeStatus !== "OPEN" ||
        tradeAccountMode !== "PAPER"
      ) {
        return false;
      }

      const tradeCandidateId = normalizeId(
        trade?.candidateId ??
          trade?.identity?.candidateId ??
          trade?.setup?.candidateId ??
          trade?.setup?.engine26?.candidateId ??
          trade?.signalEvent?.candidateId
      );

      const tradeZoneId = normalizeId(
        trade?.zoneId ??
          trade?.identity?.zoneId ??
          trade?.setup?.zoneId ??
          trade?.setup?.engine26?.zoneId ??
          trade?.signalEvent?.zoneId
      );

      if (
        expectedCandidateId &&
        tradeCandidateId === expectedCandidateId
      ) {
        return true;
      }

      return Boolean(
        expectedZoneId && tradeZoneId === expectedZoneId
      );
    }) || null
  );
}

function engine22ExplicitTravelOpposesDirection({
  engine22TravelContext,
  direction,
}) {
  const childDirection =
    normalizeDirection(direction);

  const travelDirection =
    normalizeDirection(
      engine22TravelContext
        ?.downstreamTravelDirection
    );

  const explicitTravelContractValid =
    engine22TravelContext
      ?.directionalContextValidForEngine26 === true &&
    engine22TravelContext
      ?.engine26CarryAllowed === true &&
    String(
      engine22TravelContext
        ?.engine26TravelContextRole || ""
    )
      .trim()
      .toUpperCase() ===
      "STRUCTURAL_TRAVEL_CONTEXT" &&
    ["LONG", "SHORT"].includes(
      travelDirection
    );

  return (
    explicitTravelContractValid &&
    ["LONG", "SHORT"].includes(
      childDirection
    ) &&
    childDirection !== travelDirection
  );
}

function distanceToZone(currentPrice, lo, hi) {
  const price = toFiniteNumber(currentPrice);
  const lower = toFiniteNumber(lo);
  const upper = toFiniteNumber(hi);

  if (
    price === null ||
    lower === null ||
    upper === null
  ) {
    return null;
  }

  const min = Math.min(lower, upper);
  const max = Math.max(lower, upper);

  if (price >= min && price <= max) {
    return 0;
  }

  if (price < min) {
    return round2(min - price);
  }

  return round2(price - max);
}

function relationToZone(
  currentPrice,
  lo,
  hi,
  activationRangePoints
) {
  const price = toFiniteNumber(currentPrice);
  const lower = toFiniteNumber(lo);
  const upper = toFiniteNumber(hi);

  if (
    price === null ||
    lower === null ||
    upper === null
  ) {
    return "UNKNOWN";
  }

  const min = Math.min(lower, upper);
  const max = Math.max(lower, upper);

  if (price >= min && price <= max) {
    return "INSIDE_ZONE";
  }

  if (price > max) {
    return price - max <= activationRangePoints
      ? "NEAR_ABOVE_ZONE"
      : "ABOVE_ZONE";
  }

  return min - price <= activationRangePoints
    ? "NEAR_BELOW_ZONE"
    : "BELOW_ZONE";
}
function pointZone({
  value,
  source,
  sourcePath,
  type,
  timeframe,
  priority,
  tickSize,
}) {
  const price = positiveNumber(value);

  if (price === null) {
    return null;
  }

  return normalizeEngine26Zone({
    zone: {
      price,
      type,
      timeframe,
    },

    source,
    sourcePath,
    defaultType: type,
    defaultTimeframe: timeframe,
    priority,
    tickSize,
  });
}

function collectEngine26ManualImbalanceZones(
  manualImbalanceInventory,
  tickSize
) {
  const zones = Array.isArray(
    manualImbalanceInventory?.zones
  )
    ? manualImbalanceInventory.zones
    : [];

  const candidates = [];

  zones.forEach((zone, index) => {
    if (!zone || typeof zone !== "object") {
      return;
    }

    if (zone.invalidated === true) {
      return;
    }

    if (zone.expired === true) {
      return;
    }

    if (
      zone.active === false &&
      zone.invalidated !== false
    ) {
      return;
    }

    const normalized = normalizeEngine26Zone({
      zone,

      source:
        "ENGINE26_MANUAL_IMBALANCE",

      sourcePath:
        `manualImbalanceInventory.zones[${index}]`,

      defaultType:
        "MANUAL_IMBALANCE",

      defaultTimeframe:
        "10m",

      priority:
        120,

      tickSize,
    });

    if (normalized) {
      candidates.push(normalized);
    }
  });

  return candidates;
}

function collectEngine26ManualNegotiatedZones(
  manualImbalanceInventory,
  tickSize
) {
  const zones = Array.isArray(manualImbalanceInventory?.negotiatedZones)
    ? manualImbalanceInventory.negotiatedZones
    : [];

  return zones
    .map((zone, index) =>
      normalizeEngine26Zone({
        zone,
        source: "ENGINE26_MANUAL_NEGOTIATED",
        sourcePath:
          zone?.sourcePath ||
          `manualImbalanceInventory.negotiatedZones[${index}]`,
        defaultType: "NEGOTIATED",
        defaultTimeframe: "10m",
        priority: 126,
        tickSize,
      })
    )
    .filter(Boolean);
}

function isApprovedNegotiatedZone(zone) {
  return (
    (zone?.source === "ENGINE1" && zone?.type === "NEGOTIATED") ||
    (zone?.source === "ENGINE26_MANUAL_NEGOTIATED" && zone?.type === "NEGOTIATED")
  );
}

function buildCanonicalZoneId(symbol, zone) {
  return stableHash("E26Z", [
    symbol,
    zone?.source,
    zone?.type,
    zone?.timeframe,
    zone?.lo,
    zone?.hi,
  ]);
}

function buildLegacyOriginalBasisZoneId(symbol, zone) {
  const originalLo = toFiniteNumber(zone?.originalLo);
  const originalHi = toFiniteNumber(zone?.originalHi);

  if (originalLo === null || originalHi === null) {
    return null;
  }

  return stableHash("E26Z", [
    symbol,
    zone?.source,
    zone?.type,
    zone?.timeframe,
    originalLo,
    originalHi,
  ]);
}

function logicalZoneKeysMatch(left, right) {
  const a = String(left || "").trim();
  const b = String(right || "").trim();
  return Boolean(a && b && a === b);
}

function selectLongTargetZone({ negotiatedZones, entryZone }) {
  if (!entryZone) return null;

  return [...negotiatedZones]
    .filter((zone) => zone !== entryZone)
    .filter((zone) => zone.lo > entryZone.hi)
    .sort((a, b) => {
      if (a.lo !== b.lo) return a.lo - b.lo;
      if (a.hi !== b.hi) return a.hi - b.hi;
      const sourceCompare = String(a.source || "").localeCompare(String(b.source || ""));
      if (sourceCompare !== 0) return sourceCompare;
      return String(a.upstreamId || "").localeCompare(String(b.upstreamId || ""));
    })[0] || null;
}

function selectShortTargetZone({ negotiatedZones, entryZone }) {
  if (!entryZone) return null;

  return [...negotiatedZones]
    .filter((zone) => zone !== entryZone)
    .filter((zone) => zone.hi < entryZone.lo)
    .sort((a, b) => {
      if (a.hi !== b.hi) return b.hi - a.hi;
      if (a.lo !== b.lo) return b.lo - a.lo;
      const sourceCompare = String(a.source || "")
        .localeCompare(String(b.source || ""));
      if (sourceCompare !== 0) return sourceCompare;
      return String(a.upstreamId || "")
        .localeCompare(String(b.upstreamId || ""));
    })[0] || null;
}

function latestCompletedClose(bars10m = []) {
  const bars = Array.isArray(bars10m) ? bars10m : [];

  for (let index = bars.length - 1; index >= 0; index -= 1) {
    const bar = bars[index];
    const completed =
      bar?.completed === true ||
      (bar?.completed !== false && index < bars.length - 1);

    if (!completed) continue;

    const close = toFiniteNumber(bar?.close ?? bar?.c);
    if (close !== null) return close;
  }

  return null;
}


function parseObservationTimeMs(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e12
      ? value
      : value * 1000;
  }

  const numeric = Number(value);

  if (Number.isFinite(numeric)) {
    return numeric > 1e12
      ? numeric
      : numeric * 1000;
  }

  const parsed = Date.parse(String(value));

  return Number.isFinite(parsed)
    ? parsed
    : null;
}

function resolveNegotiatedZoneContactEvidence({
  zone,
  currentPrice,
  bars10m,
  sinceTime = null,
}) {
  const zoneLow = toFiniteNumber(zone?.lo);
  const zoneHigh = toFiniteNumber(zone?.hi);
  const price = toFiniteNumber(currentPrice);

  if (
    zoneLow === null ||
    zoneHigh === null
  ) {
    return {
      observed: false,
      source: null,
      touchedAt: null,
      bar: null,
    };
  }

  const lowBoundary = Math.min(zoneLow, zoneHigh);
  const highBoundary = Math.max(zoneLow, zoneHigh);

  if (
    price !== null &&
    price >= lowBoundary &&
    price <= highBoundary
  ) {
    return {
      observed: true,
      source: "CURRENT_PRICE_INSIDE_NEGOTIATED_ZONE",
      touchedAt: null,
      bar: null,
    };
  }

  const sinceMs =
    parseObservationTimeMs(sinceTime);

  const bars = Array.isArray(bars10m)
    ? bars10m
    : [];

  let latestTouch = null;

  for (const bar of bars) {
    const barHigh = toFiniteNumber(
      bar?.high ?? bar?.h
    );

    const barLow = toFiniteNumber(
      bar?.low ?? bar?.l
    );

    if (
      barHigh === null ||
      barLow === null
    ) {
      continue;
    }

    const barTime =
      bar?.time ??
      bar?.t ??
      bar?.tSec ??
      null;

    const barTimeMs =
      parseObservationTimeMs(barTime);

    if (
      sinceMs !== null &&
      barTimeMs !== null &&
      barTimeMs < sinceMs
    ) {
      continue;
    }

    const touched =
      barHigh >= lowBoundary &&
      barLow <= highBoundary;

    if (!touched) {
      continue;
    }

    if (
      latestTouch === null ||
      (
        barTimeMs !== null &&
        (
          latestTouch.timeMs === null ||
          barTimeMs > latestTouch.timeMs
        )
      )
    ) {
      latestTouch = {
        timeMs: barTimeMs,
        touchedAt:
          barTime ?? null,
        bar: {
          time: barTime ?? null,
          high: barHigh,
          low: barLow,
          completed:
            bar?.completed === true,
        },
      };
    }
  }

  if (latestTouch) {
    return {
      observed: true,
      source: "TEN_MINUTE_BAR_TOUCHED_NEGOTIATED_ZONE",
      touchedAt:
        latestTouch.touchedAt,
      bar:
        latestTouch.bar,
    };
  }

  return {
    observed: false,
    source: null,
    touchedAt: null,
    bar: null,
  };
}

function normalizeEma10Posture(value, currentPrice = null) {
  if (value == null) {
    return {
      posture: "UNKNOWN",
      ema10: null,
      price: toFiniteNumber(currentPrice),
      priceAboveEma10: false,
      priceBelowEma10: false,
      source: "UNAVAILABLE",
    };
  }

  if (typeof value === "string") {
    const posture = String(value).trim().toUpperCase();
    return {
      posture:
        posture.includes("BULL") || posture.includes("ABOVE")
          ? "BULLISH"
          : posture.includes("BEAR") || posture.includes("BELOW")
          ? "BEARISH"
          : "NEUTRAL",
      ema10: null,
      price: toFiniteNumber(currentPrice),
      priceAboveEma10:
        posture.includes("BULL") || posture.includes("ABOVE"),
      priceBelowEma10:
        posture.includes("BEAR") || posture.includes("BELOW"),
      source: "EXPLICIT_STRING",
    };
  }

  const ema10 = toFiniteNumber(
    value?.ema10 ??
      value?.value ??
      value?.level
  );

  const price = toFiniteNumber(
    value?.currentPrice ??
      value?.price ??
      currentPrice
  );

  const explicitPosture = String(
    value?.posture ??
      value?.direction ??
      value?.state ??
      ""
  )
    .trim()
    .toUpperCase();

  const explicitAbove =
    value?.priceAboveEma10 === true ||
    value?.above === true;

  const explicitBelow =
    value?.priceBelowEma10 === true ||
    value?.below === true;

  const priceAboveEma10 =
    explicitAbove ||
    (
      price !== null &&
      ema10 !== null &&
      price > ema10
    );

  const priceBelowEma10 =
    explicitBelow ||
    (
      price !== null &&
      ema10 !== null &&
      price < ema10
    );

  const posture =
    explicitPosture.includes("BULL") ||
    explicitPosture.includes("ABOVE") ||
    priceAboveEma10
      ? "BULLISH"
      : explicitPosture.includes("BEAR") ||
        explicitPosture.includes("BELOW") ||
        priceBelowEma10
      ? "BEARISH"
      : "NEUTRAL";

  return {
    posture,
    ema10,
    price,
    priceAboveEma10,
    priceBelowEma10,
    source:
      value?.source ||
      "ENGINE26A_INPUT",
  };
}

function calculateEma10FromBars(bars10m = []) {
  const bars = Array.isArray(bars10m) ? bars10m : [];

  const completedCloses = bars
    .map((bar, index) => {
      const completed =
        bar?.completed === true ||
        (
          bar?.completed !== false &&
          index < bars.length - 1
        );

      if (!completed) return null;

      return toFiniteNumber(
        bar?.close ?? bar?.c
      );
    })
    .filter((value) => value !== null);

  if (completedCloses.length < 10) {
    return null;
  }

  const multiplier = 2 / 11;
  let ema = completedCloses
    .slice(0, 10)
    .reduce((sum, value) => sum + value, 0) / 10;

  for (
    let index = 10;
    index < completedCloses.length;
    index += 1
  ) {
    ema =
      (
        completedCloses[index] - ema
      ) *
        multiplier +
      ema;
  }

  return roundToTick(ema);
}

function resolveEma10Posture({
  ema10Posture,
  currentPrice,
  bars10m,
}) {
  if (ema10Posture != null) {
    return normalizeEma10Posture(
      ema10Posture,
      currentPrice
    );
  }

  const ema10 = calculateEma10FromBars(bars10m);
  const price =
    latestCompletedClose(bars10m) ??
    toFiniteNumber(currentPrice);

  if (ema10 === null || price === null) {
    return normalizeEma10Posture(
      null,
      currentPrice
    );
  }

  return normalizeEma10Posture(
    {
      ema10,
      currentPrice: price,
      source: "ENGINE26A_CALCULATED_FROM_COMPLETED_10M_BARS",
    },
    price
  );
}

function completedBarsWithEma10(bars10m = []) {
  const sourceBars = Array.isArray(bars10m)
    ? bars10m
    : [];

  const completedBars = sourceBars
    .map((bar, index) => {
      const completed =
        bar?.completed === true ||
        (
          bar?.completed !== false &&
          index < sourceBars.length - 1
        );

      if (!completed) return null;

      const open = toFiniteNumber(
        bar?.open ?? bar?.o
      );
      const high = toFiniteNumber(
        bar?.high ?? bar?.h
      );
      const low = toFiniteNumber(
        bar?.low ?? bar?.l
      );
      const close = toFiniteNumber(
        bar?.close ?? bar?.c
      );

      if (
        open === null ||
        high === null ||
        low === null ||
        close === null
      ) {
        return null;
      }

      return {
        time:
          bar?.time ??
          bar?.t ??
          bar?.tSec ??
          null,
        open,
        high,
        low,
        close,
        bodySize: Math.abs(close - open),
        ema10: null,
      };
    })
    .filter(Boolean);

  if (completedBars.length < 10) {
    return completedBars;
  }

  const multiplier = 2 / 11;
  let ema = completedBars
    .slice(0, 10)
    .reduce(
      (sum, bar) => sum + bar.close,
      0
    ) / 10;

  completedBars[9].ema10 = ema;

  for (
    let index = 10;
    index < completedBars.length;
    index += 1
  ) {
    ema =
      (
        completedBars[index].close - ema
      ) * multiplier + ema;

    completedBars[index].ema10 = ema;
  }

  return completedBars;
}

function median(values = []) {
  const numbers = values
    .map(toFiniteNumber)
    .filter((value) => value !== null)
    .sort((a, b) => a - b);

  if (!numbers.length) return null;

  const middle = Math.floor(numbers.length / 2);

  return numbers.length % 2 === 0
    ? (numbers[middle - 1] + numbers[middle]) / 2
    : numbers[middle];
}

function resolveLongReversalWatchFacts({
  bars10m,
  selectedZone,
}) {
  const completedBars =
    completedBarsWithEma10(bars10m);

  const latest =
    completedBars[completedBars.length - 1] ||
    null;

  const previous =
    completedBars[completedBars.length - 2] ||
    null;

  const priorCompletedBars =
    completedBars.slice(
      Math.max(0, completedBars.length - 11),
      Math.max(0, completedBars.length - 1)
    );

  const priorBodySample =
    priorCompletedBars.slice(-10);

  const medianPriorBody = median(
    priorBodySample.map((bar) => bar.bodySize)
  );

  const hasTwoCompletedCandles =
    latest !== null &&
    previous !== null;

  const completedBullishSequence =
    hasTwoCompletedCandles &&
    latest.close > latest.open &&
    previous.close > previous.open;

  const bothClosesAboveApplicableEma10 =
    hasTwoCompletedCandles &&
    latest.ema10 !== null &&
    previous.ema10 !== null &&
    latest.close > latest.ema10 &&
    previous.close > previous.ema10;

  const minimumPriorBarsAvailable =
    priorBodySample.length >= 5;

  const latestBodyDisplacementStrong =
    hasTwoCompletedCandles &&
    minimumPriorBarsAvailable &&
    medianPriorBody !== null &&
    latest.bodySize >=
      1.25 * medianPriorBody;

  const latestCloseAbovePreviousHigh =
    hasTwoCompletedCandles &&
    latest.close > previous.high;

  const zoneHigh =
    toFiniteNumber(selectedZone?.hi);

  const fullNegotiatedZoneReclaimIncomplete =
    hasTwoCompletedCandles &&
    zoneHigh !== null &&
    latest.close <= zoneHigh;

  const qualified =
    completedBullishSequence &&
    bothClosesAboveApplicableEma10 &&
    minimumPriorBarsAvailable &&
    latestBodyDisplacementStrong &&
    latestCloseAbovePreviousHigh &&
    fullNegotiatedZoneReclaimIncomplete;

  return {
    qualified,
    observationOnly: true,
    completedBullishSequence,
    requiredConsecutiveBullishCandles: 2,
    bothClosesAboveApplicableEma10,
    minimumPriorBarsAvailable,
    priorCompletedBarsUsed:
      priorBodySample.length,
    medianPriorBody,
    latestBullishBody:
      latest?.bodySize ?? null,
    requiredBodyMultiple: 1.25,
    latestBodyDisplacementStrong,
    latestCloseAbovePreviousHigh,
    fullNegotiatedZoneReclaimIncomplete,
    latestCompletedCandle: latest,
    previousCompletedCandle: previous,
    noDirectionalResolution: true,
    noGeometryAuthorization: true,
    noPermissionCreated: true,
    noExecution: true,
  };
}

function resolveDirectionalEvidence({
  selectedZone,
  currentPrice,
  bars10m,
  ema10Posture,
  longFacts,
  shortFacts,
  promotedObservation,
}) {
  const latestClose =
    latestCompletedClose(bars10m) ??
    toFiniteNumber(currentPrice);

  const acceptanceAboveZone =
    latestClose !== null &&
    latestClose > selectedZone.hi;

  const acceptanceBelowZone =
    latestClose !== null &&
    latestClose < selectedZone.lo;

  const longReversalEvidence =
    longFacts?.lifecycleFacts
      ?.reactionEvaluationFactsReady === true;

  const shortReversalEvidence =
    shortFacts?.lifecycleFacts
      ?.reactionEvaluationFactsReady === true;

  const longReversalWatchFacts =
    resolveLongReversalWatchFacts({
      bars10m,
      selectedZone,
    });

  const bullishEma =
    ema10Posture?.posture === "BULLISH" ||
    ema10Posture?.priceAboveEma10 === true;

  const bearishEma =
    ema10Posture?.posture === "BEARISH" ||
    ema10Posture?.priceBelowEma10 === true;

  const bullishZoneEvidence =
    acceptanceAboveZone ||
    longReversalEvidence;

  const bearishZoneEvidence =
    acceptanceBelowZone ||
    shortReversalEvidence;

  const bullishAligned =
    bullishZoneEvidence && bullishEma;

  const bearishAligned =
    bearishZoneEvidence && bearishEma;

  const directionalConflict =
    (
      bullishZoneEvidence &&
      bearishEma
    ) ||
    (
      bearishZoneEvidence &&
      bullishEma
    ) ||
    (
      bullishAligned &&
      bearishAligned
    );

  let direction = "NEUTRAL";
  let directionState =
    promotedObservation
      ? "OBSERVING_PROMOTED_ZONE"
      : "OBSERVING_ZONE_REACTION";

if (
  longReversalWatchFacts.qualified === true
) {
  /*
   * Early bullish reversal evidence is present,
   * but full negotiated-zone reclaim is incomplete.
   *
   * Observation only:
   * - direction remains NEUTRAL
   * - no geometry
   * - no permission
   * - no automatic LONG
   */
  direction = "NEUTRAL";
  directionState =
    "LONG_REVERSAL_WATCH";
} else if (directionalConflict) {
  direction = "NEUTRAL";
  directionState =
    "NEUTRAL_NO_DIRECTIONAL_EDGE";
} else if (bullishAligned) {
  direction = "LONG";
  directionState =
    longReversalEvidence
      ? "LONG_REVERSAL_DEVELOPING"
      : "LONG_CONTINUATION_DEVELOPING";
} else if (bearishAligned) {
  direction = "SHORT";
  directionState =
    shortReversalEvidence
      ? "SHORT_REVERSAL_DEVELOPING"
      : "SHORT_CONTINUATION_DEVELOPING";
}
  return {
    direction,
    preferredDirection: direction,
    directionState,

    promotedObservation:
      promotedObservation === true,

    latestCompletedClose: latestClose,

    zoneAcceptance: {
      acceptanceAboveZone,
      acceptanceBelowZone,
    },

    zoneRejection: {
      longSweepReclaimHold:
        longReversalEvidence,
      shortRejectionFailedAcceptance:
        shortReversalEvidence,
    },

    ema10Posture,

    longReversalWatchFacts,

    bullishAcceptanceObserved:
      acceptanceAboveZone,

    bearishRejectionObserved:
      shortReversalEvidence,

    completedFailedAcceptanceObserved:
      shortFacts?.failedAcceptanceFacts
        ?.completedFailedAcceptanceObserved === true,

    bearishDisplacement:
      acceptanceBelowZone,

    reactionEvaluationFactsReady:
      bullishZoneEvidence ||
      bearishZoneEvidence,

    displacementFacts: {
      bullishDisplacement:
        acceptanceAboveZone,
      bearishDisplacement:
        acceptanceBelowZone,
      source:
        "COMPLETED_PRICE_RELATION_TO_NEGOTIATED_ZONE",
    },

    directionalConflict,

    evidenceSufficient:
      direction === "LONG" ||
      direction === "SHORT",

    reasonCodes: [
      promotedObservation
        ? "ENGINE26_STRATEGY1_PROMOTED_ZONE_OBSERVATION"
        : "ENGINE26_STRATEGY1_INITIAL_ZONE_OBSERVATION",

      acceptanceAboveZone
        ? "ENGINE26_ZONE_ACCEPTANCE_ABOVE"
        : null,

      acceptanceBelowZone
        ? "ENGINE26_ZONE_ACCEPTANCE_BELOW"
        : null,

      longReversalEvidence
        ? "ENGINE26_LONG_SWEEP_RECLAIM_HOLD_FACTS"
        : null,

      shortReversalEvidence
        ? "ENGINE26_SHORT_REJECTION_FAILED_ACCEPTANCE_FACTS"
        : null,

      bullishEma
        ? "ENGINE26_EMA10_BULLISH_POSTURE"
        : null,

      bearishEma
        ? "ENGINE26_EMA10_BEARISH_POSTURE"
        : null,

      longReversalWatchFacts.qualified === true
        ? "ENGINE26_LONG_REVERSAL_WATCH"
        : null,

      longReversalWatchFacts.qualified === true
        ? "ENGINE26_LONG_REVERSAL_WATCH_OBSERVATION_ONLY"
        : null,

      directionalConflict
        ? "ENGINE26_DIRECTIONAL_CONFLICT"
        : null,

      direction === "NEUTRAL"
        ? "ENGINE26_DIRECTION_REMAINS_NEUTRAL"
        : `ENGINE26_PROVISIONAL_DIRECTION_${direction}`,
    ].filter(Boolean),
  };
}

function resolveCandidateLifecycleStartTime({
  snapshotTime,
  previousLocationCandidate,
  priorMemoryRecord,
  selectedZoneId,
  direction,
}) {
  const previousSameZone =
    previousLocationCandidate?.zoneId ===
    selectedZoneId;

  const previousSameDirection =
    normalizeDirection(
      previousLocationCandidate?.directionBias ??
      previousLocationCandidate?.direction
    ) === normalizeDirection(direction);

  if (
    previousSameZone &&
    previousSameDirection
  ) {
    return (
      previousLocationCandidate
        ?.directionResolvedAt ||
      previousLocationCandidate
        ?.candidateLifecycleStartTime ||
      priorMemoryRecord
        ?.directionResolvedAt ||
      priorMemoryRecord
        ?.candidateLifecycleStartTime ||
      previousLocationCandidate
        ?.snapshotTime ||
      snapshotTime
    );
  }

  return snapshotTime;
}

function findZoneByCanonicalId({
  zones,
  symbol,
  zoneId,
  logicalZoneKey = null,
}) {
  const expectedZoneId = normalizeId(zoneId);
  const expectedLogicalZoneKey = String(
    logicalZoneKey || ""
  ).trim();

  if (!expectedZoneId && !expectedLogicalZoneKey) {
    return null;
  }

  return (
    zones.find((zone) => {
      const currentZoneId =
        buildCanonicalZoneId(symbol, zone);

      if (
        expectedZoneId &&
        currentZoneId === expectedZoneId
      ) {
        return true;
      }

      const currentLogicalZoneKey =
        zone?.logicalZoneKey ??
        buildEngine26LogicalZoneKey(zone);

      if (
        logicalZoneKeysMatch(
          currentLogicalZoneKey,
          expectedLogicalZoneKey
        )
      ) {
        return true;
      }

      /*
       * One-time rollover bridge for memory written before logicalZoneKey
       * existed. Current production zones preserve original contract-basis
       * prices, allowing the old price-derived zoneId to map back to the
       * same economic manual zone after the display contract rolls.
       */
      const legacyOriginalBasisZoneId =
        buildLegacyOriginalBasisZoneId(
          symbol,
          zone
        );

      return Boolean(
        expectedZoneId &&
        legacyOriginalBasisZoneId &&
        legacyOriginalBasisZoneId ===
          expectedZoneId
      );
    }) || null
  );
}

function resolveCurrentTradeZoneView({
  tradeZone,
  zones,
  symbol,
}) {
  if (!tradeZone || typeof tradeZone !== "object") {
    return null;
  }

  const preservedZoneId =
    tradeZone?.zoneId ??
    tradeZone?.id ??
    null;

  const logicalZoneKey =
    tradeZone?.logicalZoneKey ??
    buildEngine26LogicalZoneKey(tradeZone);

  const currentZone = findZoneByCanonicalId({
    zones,
    symbol,
    zoneId: preservedZoneId,
    logicalZoneKey,
  });

  if (!currentZone) {
    return tradeZone;
  }

  return buildEngine26TradeZoneView(
    currentZone,
    {
      zoneId:
        preservedZoneId ??
        buildCanonicalZoneId(
          symbol,
          currentZone
        ),
    }
  );
}

function rebaseCandidateToCurrentZoneBasis({
  candidate,
  originZone,
  zones,
  symbol,
}) {
  if (!candidate || typeof candidate !== "object") {
    return candidate;
  }

  const rebasedEntryZone = originZone
    ? buildEngine26TradeZoneView(
        originZone,
        {
          zoneId:
            candidate?.zoneId ??
            candidate?.entryZone?.zoneId ??
            candidate?.entryZone?.id ??
            buildCanonicalZoneId(
              symbol,
              originZone
            ),
        }
      )
    : candidate?.entryZone ?? null;

  const rebasedTargetZone =
    resolveCurrentTradeZoneView({
      tradeZone: candidate?.targetZone,
      zones,
      symbol,
    });

  const rebasedLogicalZoneKey =
    originZone?.logicalZoneKey ??
    buildEngine26LogicalZoneKey(originZone) ??
    candidate?.logicalZoneKey ??
    candidate?.entryZone?.logicalZoneKey ??
    null;

  return {
    ...candidate,
    logicalZoneKey:
      rebasedLogicalZoneKey,
    entryZone:
      rebasedEntryZone,
    targetZone:
      rebasedTargetZone,
    location:
      originZone
        ? buildEngine26LocationView(originZone)
        : candidate?.location ?? null,
  };
}

function getPriorMemoryRecord({
  memoryStore,
  symbol,
  strategyId,
  previousLocationCandidate,
}) {
  const priorZoneId =
    previousLocationCandidate?.zoneId || null;

  const records = memoryStore?.records || {};

  if (priorZoneId) {
    const priorMemoryKey = buildStrategy1MemoryKey({
      laneId: "minute",
      symbol,
      strategyId,
      zoneId: priorZoneId,
    });

    const direct = records?.[priorMemoryKey] || null;
    if (direct) return direct;
  }

  const logicalZoneKey =
    previousLocationCandidate?.logicalZoneKey ??
    previousLocationCandidate?.entryZone
      ?.logicalZoneKey ??
    null;

  if (!logicalZoneKey) return null;

  return (
    Object.values(records)
      .filter((record) =>
        record?.laneId === "minute" &&
        record?.strategyId === strategyId &&
        String(record?.symbol || "").toUpperCase() ===
          String(symbol || "").toUpperCase() &&
        logicalZoneKeysMatch(
          record?.logicalZoneKey,
          logicalZoneKey
        )
      )
      .sort((a, b) =>
        String(b?.lastSeenAt || "")
          .localeCompare(
            String(a?.lastSeenAt || "")
          )
      )[0] || null
  );
}

function findRecoverableDirectionalMemoryChild({
  memoryStore,
  zones,
  symbol,
  strategyId,
  currentPrice,
  ema10Posture,
  bars10m,
  snapshotTime,
  tickSize,
  engine22TravelContext = null,
  openPaperTrades = [],
  currentContactZoneId = null,
}) {
  const records = Object.values(
    memoryStore?.records || {}
  );

  const candidates = records
    .map((record) => {
      const direction = normalizeDirection(
        record?.direction
      );

      const opposedByEngine22Travel =
        engine22ExplicitTravelOpposesDirection({
          engine22TravelContext,
          direction,
        });

      const zone = findZoneByCanonicalId({
        zones,
        symbol,
        zoneId: record?.zoneId,
        logicalZoneKey:
          record?.logicalZoneKey ?? null,
      });

      const identityValid =
        record?.laneId === "minute" &&
        record?.strategyId === strategyId &&
        String(record?.symbol || "").toUpperCase() ===
          symbol &&
        record?.setupClass === STRATEGY1_SETUP_CLASS &&
        record?.identitySetupKey === STRATEGY1_SETUP_CLASS &&
        record?.candidateIdentityVersion ===
          "engine26.strategy1.v2" &&
        ["LONG", "SHORT"].includes(direction) &&
        Boolean(record?.currentCandidateId) &&
        Boolean(zone);

      const lifecyclePreservable =
        [
          "ACTIVE",
          "TARGET_APPROACH_COMPLETION_WATCH",
        ].includes(
          String(record?.lifecycleStatus || "")
            .toUpperCase()
        ) &&
       record?.targetMidlineReached !== true &&
       record?.priorRotationFullyComplete !== true &&
       record?.priorRotationCompletionState !==
         "FULL_TARGET_COMPLETION" &&
       record?.promotedFromTargetCompletion !== true &&
       record?.invalidationFacts
         ?.completedCloseInvalidationConfirmed !== true &&
       !record?.invalidatedAt &&
       !record?.retiredAt &&
       !record?.releaseReason &&
       !record?.targetTouchedAt;

      const matchingOpenTrade =
        findMatchingOpenStrategy1Trade({
          openPaperTrades,
          symbol,
          strategyId,
          candidateId:
            record?.currentCandidateId,
          zoneId: record?.zoneId,
        });

      const supersededByCurrentZoneContact =
        Boolean(currentContactZoneId) &&
        Boolean(record?.zoneId) &&
        currentContactZoneId !== record.zoneId &&
        !matchingOpenTrade;

      /*
       * A general favorable 10-point objective is bookkeeping only.
       * It is not a Strategy 1 lifecycle release and must not prevent
       * restoration of the active directional owner.
       */

      if (
        !identityValid ||
        !lifecyclePreservable ||
        opposedByEngine22Travel ||
        supersededByCurrentZoneContact
      ) {
        return null;
      }

      const entryZone =
        buildEngine26TradeZoneView(
          zone,
          {
            zoneId: record.zoneId,
          }
        );

      const targetZone =
        resolveCurrentTradeZoneView({
          tradeZone: record?.targetZone,
          zones,
          symbol,
        });

      const boundaries = buildBoundaries({
        directionBias: direction,
        zone,
        tickSize,
      });

      const recordUsesSelectedZoneAsTravelTarget =
        record?.targetZone?.zoneId ===
          record?.zoneId ||
        record?.targetZone?.id ===
          record?.zoneId;

      /*
       * A structural-travel bootstrap uses the selected negotiated zone as
       * the active destination, not as the origin-zone invalidation boundary.
       */
      const recoveryInvalidationBoundary =
        recordUsesSelectedZoneAsTravelTarget
          ? engine22TravelContext?.invalidationLevel ??
            null
          : boundaries.locationInvalidationBoundary;

      const currentFacts = buildStrategy1Facts({
        bars10m,
        entryZone,
        locationInvalidationBoundary:
          recoveryInvalidationBoundary,
        direction,
        lifecycleStartTime:
          record?.candidateLifecycleStartTime ||
          record?.directionResolvedAt ||
          snapshotTime,
      });

      if (
        currentFacts?.invalidationFacts
          ?.completedCloseInvalidationConfirmed === true
      ) {
        return null;
      }

      /*
       * Restore the active directional owner before fresh ranking.
       *
       * Current distance, another zone's score, EMA posture, a general
       * 10-point favorable move, or first target-zone entry are not release
       * conditions. After restoration, evaluatePreviousChildRelease()
       * applies the approved completed-close, retirement, partial-profit,
       * and negotiated-midline completion lifecycle rules.
       */

      return {
        record,
        zone,
        candidate: {
          active: true,
          status: "ACTIVE_DIRECTIONAL_CHILD",
          laneId: "minute",
          symbol,
          strategyId,
          candidateId: record.currentCandidateId,
          zoneId: record.zoneId,
          logicalZoneKey:
            record?.logicalZoneKey ??
            zone?.logicalZoneKey ??
            buildEngine26LogicalZoneKey(zone),
          directionBias: direction,
          direction,
          tradeDirectionBias: direction,
          preferredDirection: direction,
          directionState:
            `${direction}_DIRECTIONAL_CHILD_ACTIVE`,
          setupType: STRATEGY1_SETUP_CLASS,
          setupClass: record.setupClass,
          setupGrade: record.setupGrade,
          identitySetupKey: record.identitySetupKey,
          candidateIdentityVersion:
            record.candidateIdentityVersion,
          candidateLifecycleStartTime:
            record.candidateLifecycleStartTime ||
            record.directionResolvedAt ||
            snapshotTime,
          directionResolvedAt:
            record.directionResolvedAt ||
            record.candidateLifecycleStartTime ||
            snapshotTime,
          entryZone,
          targetZone,
          invalidationFacts:
            currentFacts?.invalidationFacts ||
            record.invalidationFacts ||
            null,
          snapshotTime:
            record.lastSeenAt || snapshotTime,
          noPermissionCreated: true,
          noExecution: true,
        },
      };
    })
    .filter(Boolean)
    .sort((a, b) =>
      String(b.record?.lastSeenAt || "")
        .localeCompare(
          String(a.record?.lastSeenAt || "")
        )
    );

  return candidates[0] || null;
}

function findUnrecordedMidpointCompletionFromMemory({
  memoryStore,
  zones,
  symbol,
  strategyId,
  currentPrice,
  bars10m,
  snapshotTime,
}) {
  const records = Object.values(
    memoryStore?.records || {}
  );

  const completions = records
    .map((record) => {
      const direction = normalizeDirection(
        record?.directionBias ??
        record?.direction
      );

      const lifecycleActive = [
        "ACTIVE",
        "TARGET_APPROACH_COMPLETION_WATCH",
      ].includes(
        String(record?.lifecycleStatus || "")
          .trim()
          .toUpperCase()
      );

      const alreadyTerminal =
        record?.targetMidlineReached === true ||
        record?.priorRotationFullyComplete === true ||
        record?.priorRotationCompletionState ===
          "FULL_TARGET_COMPLETION" ||
        record?.promotedFromTargetCompletion === true ||
        record?.invalidationFacts
          ?.completedCloseInvalidationConfirmed === true ||
        Boolean(record?.invalidatedAt) ||
        Boolean(record?.retiredAt) ||
        Boolean(record?.releaseReason);

      if (
        record?.laneId !== "minute" ||
        record?.strategyId !== strategyId ||
        String(record?.symbol || "").toUpperCase() !==
          symbol ||
        record?.setupClass !== STRATEGY1_SETUP_CLASS ||
        record?.identitySetupKey !== STRATEGY1_SETUP_CLASS ||
        record?.candidateIdentityVersion !==
          "engine26.strategy1.v2" ||
        !["LONG", "SHORT"].includes(direction) ||
        !record?.currentCandidateId ||
        !lifecycleActive ||
        alreadyTerminal ||
        !record?.targetZone
      ) {
        return null;
      }

      const originZone = findZoneByCanonicalId({
        zones,
        symbol,
        zoneId: record?.zoneId,
        logicalZoneKey:
          record?.logicalZoneKey ?? null,
      });

      const targetZoneSource =
        findZoneByCanonicalId({
          zones,
          symbol,
          zoneId:
            record?.targetZone?.zoneId ??
            record?.targetZone?.id ??
            null,
          logicalZoneKey:
            record?.targetZone?.logicalZoneKey ??
            null,
        });

      if (!originZone || !targetZoneSource) {
        return null;
      }

      const candidate = {
        active: true,
        status: "ACTIVE_DIRECTIONAL_CHILD",
        laneId: "minute",
        symbol,
        strategyId,
        candidateId: record.currentCandidateId,
        zoneId: record.zoneId,
        logicalZoneKey:
          record?.logicalZoneKey ??
          originZone?.logicalZoneKey ??
          buildEngine26LogicalZoneKey(originZone),
        directionBias: direction,
        direction,
        tradeDirectionBias: direction,
        preferredDirection: direction,
        directionState:
          `${direction}_DIRECTIONAL_CHILD_ACTIVE`,
        setupType: STRATEGY1_SETUP_CLASS,
        setupClass: record.setupClass,
        setupGrade: record.setupGrade,
        identitySetupKey: record.identitySetupKey,
        candidateIdentityVersion:
          record.candidateIdentityVersion,
        candidateLifecycleStartTime:
          record?.candidateLifecycleStartTime ||
          record?.directionResolvedAt ||
          snapshotTime,
        directionResolvedAt:
          record?.directionResolvedAt ||
          record?.candidateLifecycleStartTime ||
          snapshotTime,
        entryZone:
          buildEngine26TradeZoneView(
            originZone,
            { zoneId: record.zoneId }
          ),
        targetZone:
          buildEngine26TradeZoneView(
            targetZoneSource,
            {
              zoneId:
                record?.targetZone?.zoneId ??
                record?.targetZone?.id ??
                buildCanonicalZoneId(
                  symbol,
                  targetZoneSource
                ),
            }
          ),
        invalidationFacts:
          record?.invalidationFacts ?? null,
        snapshotTime:
          record?.lastSeenAt || snapshotTime,
        noPermissionCreated: true,
        noExecution: true,
      };

      const releaseState =
        evaluatePreviousChildRelease({
          previousLocationCandidate: candidate,
          priorMemoryRecord: record,
          currentPrice,
          bars10m,
        });

      const completedAtMidpoint =
        releaseState?.released === true &&
        releaseState?.releaseReason ===
          "TARGET_ZONE_REACHED" &&
        releaseState?.targetMidlineReached === true &&
        releaseState?.priorRotationFullyComplete === true;

      if (!completedAtMidpoint) {
        return null;
      }

      return {
        record,
        originZone,
        targetZone: targetZoneSource,
        candidate,
        releaseState,
      };
    })
    .filter(Boolean)
    .sort((a, b) =>
      String(b.record?.lastSeenAt || "")
        .localeCompare(
          String(a.record?.lastSeenAt || "")
        )
    );

  return completions[0] || null;
}

const PROMOTED_CONTACT_COMPLETION_REASON =
  "NEGOTIATED_LINE_TARGET_COMPLETION";

const PROMOTED_CONTACT_SUPERSESSION_REASON =
  "APPROVED_NEGOTIATED_ZONE_CONTACT_SUPERSESSION";

function isPromotedObservationReason(value) {
  return [
    PROMOTED_CONTACT_COMPLETION_REASON,
    PROMOTED_CONTACT_SUPERSESSION_REASON,
  ].includes(String(value || "").toUpperCase());
}

function isRecoverablePromotedContactRecord({
  record,
  zone,
  symbol,
  strategyId,
}) {
  const identityValid =
    record?.laneId === "minute" &&
    record?.strategyId === strategyId &&
    String(record?.symbol || "").toUpperCase() === symbol &&
    record?.zoneId != null &&
    record?.setupClass === STRATEGY1_SETUP_CLASS &&
    record?.identitySetupKey === STRATEGY1_SETUP_CLASS &&
    record?.candidateIdentityVersion ===
      "engine26.strategy1.v2" &&
    Boolean(record?.currentCandidateId) &&
    Boolean(zone);

  const promotedLifecycleValid =
    record?.contactState ===
      "NEGOTIATED_LINE_CONTACT" &&
    record?.chainArmed === true &&
    isPromotedObservationReason(
      record?.promotionReason
    ) &&
    record?.priorRotationFullyComplete === true &&
    record?.promotedFromTargetCompletion === true &&
    normalizeDirection(
      record?.directionBias ??
      record?.direction
    ) === "NEUTRAL";

  const lifecycleRecoverable =
    String(record?.lifecycleStatus || "")
      .toUpperCase() !== "RETIRED" &&
    String(record?.lifecycleStatus || "")
      .toUpperCase() !== "INVALIDATED" &&
    record?.invalidationFacts
      ?.completedCloseInvalidationConfirmed !== true &&
    !record?.invalidatedAt &&
    !record?.retiredAt &&
    !record?.releaseReason;

  return (
    identityValid &&
    promotedLifecycleValid &&
    lifecycleRecoverable
  );
}

function findRecoverablePromotedContactMemoryChild({
  memoryStore,
  zones,
  symbol,
  strategyId,
  snapshotTime,
}) {
  const candidates = Object.values(
    memoryStore?.records || {}
  )
    .map((record) => {
      const zone = findZoneByCanonicalId({
        zones,
        symbol,
        zoneId: record?.zoneId,
        logicalZoneKey:
          record?.logicalZoneKey ?? null,
      });

      if (
        !isRecoverablePromotedContactRecord({
          record,
          zone,
          symbol,
          strategyId,
        }) 
      
      ) {
        return null;
      }

      const entryZone =
        buildEngine26TradeZoneView(
          zone,
          {
            zoneId: record.zoneId,
          }
        );

      const targetZone =
        resolveCurrentTradeZoneView({
          tradeZone: record?.targetZone,
          zones,
          symbol,
        });

      return {
        record,
        zone,
        candidate: {
          active: true,
          status: "OBSERVING_PROMOTED_ZONE",
          laneId: "minute",
          symbol,
          strategyId,
          candidateId: record.currentCandidateId,
          zoneId: record.zoneId,
          logicalZoneKey:
            record?.logicalZoneKey ??
            zone?.logicalZoneKey ??
            buildEngine26LogicalZoneKey(zone),
          directionBias: "NEUTRAL",
          direction: "NEUTRAL",
          tradeDirectionBias: "NEUTRAL",
          preferredDirection: "NEUTRAL",
          directionalResolved: false,
          directionState: "NEUTRAL",
          expectedDirection: null,
          expectedReactionDirection: null,
          expectedReversalDirection: null,
          expectedParticipationDirection: null,
          expectedReactions: [],
          reactionExpected: false,
          contactState: "NEGOTIATED_LINE_CONTACT",
          chainArmed: true,
          automaticDirectionFlip: false,
          shortConfirmed: false,
          setupType: STRATEGY1_SETUP_CLASS,
          setupClass: record.setupClass,
          setupGrade: record.setupGrade,
          identitySetupKey: record.identitySetupKey,
          candidateIdentityVersion:
            record.candidateIdentityVersion,
          candidateLifecycleStartTime:
            record.candidateLifecycleStartTime ||
            record.promotionTime ||
            snapshotTime,
          directionResolvedAt: null,
          entryZone,
          targetZone,
          invalidationFacts:
            record.invalidationFacts || null,
          priorCandidateId:
            record.priorCandidateId || null,
          priorZoneId:
            record.priorZoneId || null,
          priorRotationDirection:
            record.priorRotationDirection || "LONG",
          priorRotationCompletionState:
            record.priorRotationCompletionState ||
            "FULL_TARGET_COMPLETION",
          priorRotationFullyComplete: true,
          remainingRunnerExpected: false,
          completionBoundary:
            record.completionBoundary ?? null,
          completedTargetZoneId:
            record.completedTargetZoneId || null,
          completedTargetZone:
            record.completedTargetZone || null,
          promotionReason:
            record?.promotionReason ||
            PROMOTED_CONTACT_COMPLETION_REASON,
          promotedFromTargetCompletion: true,
          targetZoneEntryTouched:
            record.targetZoneEntryTouched === true,
          targetMidlineReached:
            record.targetMidlineReached === true,
          targetZoneEntryTouchedAt:
            record.targetZoneEntryTouchedAt || null,
          targetMidlineReachedAt:
            record.targetMidlineReachedAt || null,
          promotionTime:
            record.promotionTime || null,
          profitObjectiveReachedAt:
            record.profitObjectiveReachedAt || null,
          snapshotTime:
            record.lastSeenAt || snapshotTime,
          noPermissionCreated: true,
          noExecution: true,
        },
      };
    })
    .filter(Boolean)
    .sort((a, b) =>
      String(b.record?.lastSeenAt || "")
        .localeCompare(
          String(a.record?.lastSeenAt || "")
        )
    );

  return candidates[0] || null;
}

function evaluatePreviousChildRelease({
  previousLocationCandidate,
  priorMemoryRecord,
  currentPrice,
  bars10m,
}) {
  const emptyState = {
    released: false,
    releaseReason: null,
    targetApproachCompletionWatch: false,
    targetZoneEntryTouched: false,
    targetMidlineReached: false,
    objectiveCompleted: false,
    targetReached: false,
    priorRotationCompletionState: null,
    priorRotationFullyComplete: false,
    remainingRunnerExpected: null,
    completionBoundary: null,
    completedTargetZoneId: null,
    completedTargetZone: null,
  };

  if (!previousLocationCandidate) {
    return emptyState;
  }

  const direction = normalizeDirection(
    previousLocationCandidate?.directionBias ??
      previousLocationCandidate?.direction
  );

  const price = toFiniteNumber(currentPrice);
  const entry = toFiniteNumber(
    previousLocationCandidate?.entryZone?.midline
  );

  const targetZone =
    previousLocationCandidate?.targetZone || null;

  const targetLow = toFiniteNumber(
    targetZone?.low
  );

  const targetHigh = toFiniteNumber(
    targetZone?.high
  );

  const targetMidline = toFiniteNumber(
    targetZone?.midline
  );

  const completedTargetZoneId =
    targetZone?.zoneId ??
    targetZone?.id ??
    null;

  const invalidated =
    previousLocationCandidate?.invalidationFacts
      ?.completedCloseInvalidationConfirmed === true ||
    priorMemoryRecord?.invalidationFacts
      ?.completedCloseInvalidationConfirmed === true ||
    priorMemoryRecord?.lifecycleStatus === "INVALIDATED";

  if (invalidated) {
    return {
      ...emptyState,
      released: true,
      releaseReason: "COMPLETED_CLOSE_INVALIDATION",
    };
  }

  const explicitlyRetired =
    priorMemoryRecord?.lifecycleStatus === "RETIRED";

  if (explicitlyRetired) {
    return {
      ...emptyState,
      released: true,
      releaseReason:
        priorMemoryRecord?.releaseReason ||
        "EXPLICIT_RETIREMENT",
    };
  }

  const favorableExcursion =
    price !== null && entry !== null
      ? direction === "SHORT"
        ? round2(entry - price)
        : round2(price - entry)
      : null;

  const objectiveCompleted =
    favorableExcursion !== null &&
    favorableExcursion >= 10;

  /*
   * Simplified Strategy 1 testing exit lifecycle:
   *
   * Block 1 completes on first entry into the approved target zone.
   * Blocks 2 and 3 complete on intrabar touch of targetZone.midline.
   * No EMA20 runner remains during this testing phase.
   */
  const targetZoneEntryTouched =
    price !== null &&
    (
      (
        direction === "LONG" &&
        targetLow !== null &&
        price >= targetLow
      ) ||
      (
        direction === "SHORT" &&
        targetHigh !== null &&
        price <= targetHigh
      )
    );

const lifecycleStartTime =
  previousLocationCandidate?.directionResolvedAt ||
  previousLocationCandidate?.candidateLifecycleStartTime ||
  priorMemoryRecord?.directionResolvedAt ||
  priorMemoryRecord?.candidateLifecycleStartTime ||
  null;

const lifecycleStartMs =
  parseObservationTimeMs(lifecycleStartTime);

const midpointTouchedByCurrentPrice =
  price !== null &&
  targetMidline !== null &&
  (
    (
      direction === "LONG" &&
      price >= targetMidline
    ) ||
    (
      direction === "SHORT" &&
      price <= targetMidline
    )
  );

let midpointTouchedByBar = false;

if (
  targetMidline !== null &&
  ["LONG", "SHORT"].includes(direction)
) {
  const bars = Array.isArray(bars10m)
    ? bars10m
    : [];

  for (const bar of bars) {
    const barHigh = toFiniteNumber(
      bar?.high ?? bar?.h
    );

    const barLow = toFiniteNumber(
      bar?.low ?? bar?.l
    );

    if (
      barHigh === null ||
      barLow === null
    ) {
      continue;
    }

    const barTime =
      bar?.time ??
      bar?.t ??
      bar?.tSec ??
      null;

    const barTimeMs =
      parseObservationTimeMs(barTime);

    if (
      lifecycleStartMs !== null &&
      (
        barTimeMs === null ||
        barTimeMs < lifecycleStartMs
      )
    ) {
      continue;
    }

    const touched =
      direction === "LONG"
        ? barHigh >= targetMidline
        : barLow <= targetMidline;

    if (touched) {
      midpointTouchedByBar = true;
      break;
    }
  }
}

const targetMidlineReached =
  midpointTouchedByCurrentPrice ||
  midpointTouchedByBar;

  if (targetMidlineReached) {
    return {
      released: true,
      // Keep the approved retirement reason for memory compatibility.
      releaseReason: "TARGET_ZONE_REACHED",
      targetApproachCompletionWatch: false,
      targetZoneEntryTouched: true,
      targetMidlineReached: true,
      objectiveCompleted: true,
      targetReached: true,
      favorableExcursion,
      priorRotationCompletionState:
        "FULL_TARGET_COMPLETION",
      priorRotationFullyComplete: true,
      remainingRunnerExpected: false,
      completionBoundary: targetMidline,
      completedTargetZoneId,
      completedTargetZone: targetZone,
    };
  }

  if (targetZoneEntryTouched) {
    return {
      released: false,
      releaseReason: null,
      targetApproachCompletionWatch: true,
      targetZoneEntryTouched: true,
      targetMidlineReached: false,
      objectiveCompleted,
      targetReached: false,
      favorableExcursion,
      priorRotationCompletionState:
        "PARTIAL_PROFIT_TAKING",
      priorRotationFullyComplete: false,
      remainingRunnerExpected: true,
      completionBoundary: targetMidline,
      completedTargetZoneId: null,
      completedTargetZone: null,
    };
  }

  return {
    ...emptyState,
    objectiveCompleted,
    favorableExcursion,
    completionBoundary: targetMidline,
  };
}

function collectEngine1Zones(
  engine1Context,
  tickSize
) {
  const candidates = [];

  const add = (zone, options) => {
    const normalized = normalizeEngine26Zone({
      zone,
      tickSize,
      ...options,
    });

    if (normalized) {
      candidates.push(normalized);
    }
  };

  add(engine1Context?.active?.negotiated, {
    source: "ENGINE1",
    sourcePath: "engine1Context.active.negotiated",
    defaultType: "NEGOTIATED",
    priority: 110,
  });

  add(engine1Context?.active?.institutional, {
    source: "ENGINE1",
    sourcePath: "engine1Context.active.institutional",
    defaultType: "INSTITUTIONAL",
    priority: 108,
  });

  add(engine1Context?.active?.shelf, {
    source: "ENGINE1",
    sourcePath: "engine1Context.active.shelf",
    defaultType: "SHELF",
    priority: 106,
  });

  add(engine1Context?.nearest?.negotiated, {
    source: "ENGINE1",
    sourcePath: "engine1Context.nearest.negotiated",
    defaultType: "NEGOTIATED",
    priority: 100,
  });

  add(engine1Context?.nearest?.institutional, {
    source: "ENGINE1",
    sourcePath: "engine1Context.nearest.institutional",
    defaultType: "INSTITUTIONAL",
    priority: 98,
  });

  add(engine1Context?.nearest?.shelf, {
    source: "ENGINE1",
    sourcePath: "engine1Context.nearest.shelf",
    defaultType: "SHELF",
    priority: 96,
  });

  for (const [
    key,
    defaultType,
    priority,
  ] of [
    ["negotiated", "NEGOTIATED", 88],
    ["institutional", "INSTITUTIONAL", 86],
    ["shelves", "SHELF", 84],
  ]) {
    const rows = Array.isArray(
      engine1Context?.render?.[key]
    )
      ? engine1Context.render[key]
      : [];

    rows.forEach((zone, index) => {
      add(zone, {
        source: "ENGINE1",

        sourcePath:
          `engine1Context.render.${key}[${index}]`,

        defaultType,
        priority,
      });
    });
  }

  return candidates;
}

function collectEngine25Zones(
  engine25Context,
  tickSize
) {
  if (
    !engine25Context ||
    typeof engine25Context !== "object"
  ) {
    return [];
  }

  const candidates = [];

  const add = (zone, options) => {
    const normalized = normalizeEngine26Zone({
      zone,
      tickSize,
      ...options,
    });

    if (normalized) {
      candidates.push(normalized);
    }
  };

  const addPoint = (value, options) => {
    const normalized = pointZone({
      value,
      tickSize,
      ...options,
    });

    if (normalized) {
      candidates.push(normalized);
    }
  };

  add(
    engine25Context?.esPermission?.nearestZone,
    {
      source: "ENGINE25",

      sourcePath:
        "engine25Context.esPermission.nearestZone",

      defaultType: "ENGINE25_NEAREST_ZONE",
      priority: 78,
    }
  );

  add(
    engine25Context?.zoneAwareRead?.nearestZone,
    {
      source: "ENGINE25",

      sourcePath:
        "engine25Context.zoneAwareRead.nearestZone",

      defaultType: "ENGINE25_ZONE_AWARE",
      priority: 76,
    }
  );

  for (const [
    field,
    type,
    priority,
  ] of [
    [
      "reclaimNegotiated",
      "RECLAIM_NEGOTIATED",
      74,
    ],
    [
      "reclaimInstitutional",
      "RECLAIM_INSTITUTIONAL",
      72,
    ],
    [
      "failureInstitutional",
      "FAILURE_INSTITUTIONAL",
      72,
    ],
    [
      "lowerShelf",
      "LOWER_SHELF",
      70,
    ],
  ]) {
    addPoint(
      engine25Context?.esPermission?.[field],
      {
        source: "ENGINE25",

        sourcePath:
          `engine25Context.esPermission.${field}`,

        type,
        timeframe: "CONTEXT",
        priority,
      }
    );
  }

  return candidates;
}

function collectEngine22Zones(
  engine22WaveStrategy,
  tickSize
) {
  const degreeStates =
    engine22WaveStrategy?.degreeStates || {};

  const candidates = [];

  const addPoint = ({
    value,
    degree,
    sourcePath,
    type,
    priority,
  }) => {
    const normalized = pointZone({
      value,
      source: "ENGINE22",
      sourcePath,
      type,

      timeframe:
        degreeStates?.[degree]?.tf ??
        degree,

      priority,
      tickSize,
    });

    if (normalized) {
      candidates.push(normalized);
    }
  };

  for (const [
    degree,
    priority,
  ] of [
    ["subminute", 68],
    ["minute", 66],
    ["minor", 64],
  ]) {
    const state =
      degreeStates?.[degree] || {};

    addPoint({
      value:
        state?.nestedCorrectionContext
          ?.supportLevel,

      degree,

      sourcePath:
        `engine22WaveStrategy.degreeStates.${degree}` +
        `.nestedCorrectionContext.supportLevel`,

      type:
        `${degree.toUpperCase()}_SUPPORT`,

      priority,
    });

    addPoint({
      value:
        state?.targetModel?.localSupportWatch,

      degree,

      sourcePath:
        `engine22WaveStrategy.degreeStates.${degree}` +
        `.targetModel.localSupportWatch`,

      type:
        `${degree.toUpperCase()}_LOCAL_SUPPORT`,

      priority,
    });

    const levels =
      state?.targetModel?.levels;

    if (
      levels &&
      typeof levels === "object"
    ) {
      for (const [
        name,
        value,
      ] of Object.entries(levels)) {
        addPoint({
          value,
          degree,

          sourcePath:
            `engine22WaveStrategy.degreeStates.${degree}` +
            `.targetModel.levels.${name}`,

          type:
            `${degree.toUpperCase()}_` +
            `${String(name).toUpperCase()}`,

          priority: priority - 4,
        });
      }
    }

    const projection =
      state?.correctionModel?.cProjectionZone;

    if (
      projection &&
      typeof projection === "object"
    ) {
      for (const [
        name,
        value,
      ] of Object.entries(projection)) {
        addPoint({
          value,
          degree,

          sourcePath:
            `engine22WaveStrategy.degreeStates.${degree}` +
            `.correctionModel.cProjectionZone.${name}`,

          type:
            `${degree.toUpperCase()}_C_` +
            `${String(name).toUpperCase()}`,

          priority: priority - 2,
        });
      }
    }
  }

  return candidates;
}

function dedupeZones(zones) {
  const seen = new Map();

  for (const zone of zones) {
    if (!zone) continue;

    const key = [
      zone.source,
      zone.type,
      zone.lo,
      zone.hi,
      zone.timeframe,
    ]
      .map((value) =>
        String(value ?? "NULL")
          .toUpperCase()
      )
      .join("|");

    const previous = seen.get(key);

    if (
      !previous ||
      Number(zone.priority) >
        Number(previous.priority)
    ) {
      seen.set(key, zone);
    }
  }

  return [...seen.values()];
}

function inferDirectionBias({
  selectedZone,
  engine22WaveStrategy,
}) {
  const sideDirection =
    normalizeDirection(selectedZone?.side);

  if (sideDirection !== "NEUTRAL") {
    return sideDirection;
  }

  const candidates = [
    engine22WaveStrategy?.waveOpportunity
      ?.direction,

    engine22WaveStrategy?.currentLifecycleState
      ?.direction,

    engine22WaveStrategy?.degreeStates
      ?.subminute?.preferredTradeDirection,

    engine22WaveStrategy?.degreeStates
      ?.subminute?.internalStructure
      ?.preferredTradeDirection,

    engine22WaveStrategy?.degreeStates
      ?.subminute?.direction,

    engine22WaveStrategy?.degreeStates
      ?.minute?.direction,

    engine22WaveStrategy?.degreeStates
      ?.minor?.direction,
  ];

  for (const candidate of candidates) {
    const direction =
      normalizeDirection(candidate);

    if (direction !== "NEUTRAL") {
      return direction;
    }
  }

  return "NEUTRAL";
}

function resolveEngine22MinuteTravelContext(
  engine22WaveStrategy
) {
  const minute =
    engine22WaveStrategy?.degreeStates?.minute ||
    null;

  const primary =
    minute?.cWaveInternalStructure;

  const fallback =
    minute?.targetModel?.internalCStructure;

  const contract =
    primary && typeof primary === "object"
      ? primary
      : fallback && typeof fallback === "object"
      ? fallback
      : null;

  const sourcePath =
    primary && typeof primary === "object"
      ? "engine22WaveStrategy.degreeStates.minute.cWaveInternalStructure"
      : fallback && typeof fallback === "object"
      ? "engine22WaveStrategy.degreeStates.minute.targetModel.internalCStructure"
      : null;

  if (!contract) {
    return {
      available: false,
      sourcePath: null,
      active: false,
      currentWave: null,
      currentInternalWave: null,
      nextExpectedInternalWave: null,
      direction: "NEUTRAL",
      downstreamTravelDirection: "NEUTRAL",
      directionalContextValidForEngine26: false,
      engine26TravelContextRole: null,
      engine26CarryAllowed: false,
      validForCarry: false,
      activeLegState: null,
      cWaveState: null,
      activeCompletionZone: null,
      activeDestinations: null,
      nextLeg: null,
      nextLegLevels: null,
      followingLeg: null,
      invalidationLevel: null,
      invalidationBreached: false,
      engine26CarryReleaseRules: [],
    };
  }

  const downstreamTravelDirection =
    normalizeDirection(
      contract?.downstreamTravelDirection ??
      contract?.activeLeg?.downstreamTravelDirection
    );

  const engine26TravelContextRole =
    String(
      contract?.engine26TravelContextRole || ""
    )
      .trim()
      .toUpperCase() || null;

  const directionalContextValidForEngine26 =
    contract?.directionalContextValidForEngine26 === true;

  const engine26CarryAllowed =
    contract?.engine26CarryAllowed === true;

  const active =
    contract?.active !== false;

  const invalidationBreached =
    contract?.invalidationBreached === true ||
    contract?.activeLeg?.invalidationBreached === true;

  const validForCarry =
    active &&
    invalidationBreached !== true &&
    directionalContextValidForEngine26 &&
    engine26CarryAllowed &&
    engine26TravelContextRole ===
      "STRUCTURAL_TRAVEL_CONTEXT" &&
    ["LONG", "SHORT"].includes(
      downstreamTravelDirection
    );

  const activeCompletionZone =
    contract?.activeCompletionZone ??
    contract?.completionZone ??
    contract?.activeLeg?.completionZone ??
    contract?.cA?.completionZone ??
    null;

  const activeLegState =
    contract?.activeLegState ??
    contract?.activeLeg?.state ??
    contract?.cWaveState ??
    null;

  return {
    available: true,
    sourcePath,
    active,

    currentWave:
      contract?.currentWave ?? null,

    currentInternalWave:
      contract?.currentInternalWave ??
      contract?.activeLeg?.label ??
      null,

    nextExpectedInternalWave:
      contract?.nextExpectedInternalWave ??
      contract?.nextLeg?.label ??
      null,

    direction:
      String(
        contract?.direction ??
        contract?.activeLeg?.direction ??
        ""
      )
        .trim()
        .toUpperCase() || "NEUTRAL",

    downstreamTravelDirection,

    directionalContextValidForEngine26,
    engine26TravelContextRole,
    engine26CarryAllowed,
    validForCarry,

    activeLegState,
    cWaveState:
      contract?.cWaveState ?? null,

    activeLeg:
      contract?.activeLeg ?? null,

    activeCompletionZone,

    activeDestinations:
      contract?.activeDestinations ?? null,

    nextLeg:
      contract?.nextLeg ?? null,

    nextLegLevels:
      contract?.nextLegLevels ?? null,

    followingLeg:
      contract?.followingLeg ?? null,

    invalidationLevel:
      toFiniteNumber(
        contract?.invalidationLevel ??
        contract?.activeLeg?.invalidationLevel
      ),

    invalidationBreached,

    engine26CarryReleaseRules:
      Array.isArray(
        contract?.engine26CarryReleaseRules
      )
        ? [...contract.engine26CarryReleaseRules]
        : [],
  };
}

function inferSetupType(
  engine22WaveStrategy
) {
  return (
    engine22WaveStrategy
      ?.waveOpportunity
      ?.setupType ||

    engine22WaveStrategy
      ?.currentLifecycleState
      ?.key ||

    engine22WaveStrategy
      ?.degreeStates
      ?.subminute
      ?.stage ||

    engine22WaveStrategy
      ?.degreeStates
      ?.minute
      ?.stage ||

    "ENGINE26A_LOCATION_WATCH"
  );
}

function expectedReactionsForDirection(
  direction
) {
  if (direction === "LONG") {
    return [
      "HELD_LEVEL",
      "RECLAIMED_LEVEL",
      "WICK_BELOW_AND_RECLAIM",
      "DIP_BOUGHT_FAST",
      "SELLERS_TRAPPED",
      "BREAKOUT_HOLDING",
    ];
  }

  if (direction === "SHORT") {
    return [
      "LOST_LEVEL",
      "FAILED_RECLAIM",
      "REJECTING_VALUE",
      "FAILED_ACCEPTANCE_SHORT",
      "LOST_SHORT_TRIGGER_LEVEL",
      "BREAKOUT_FAILING",
    ];
  }

  return [
    "HELD_LEVEL",
    "LOST_LEVEL",
    "RECLAIMED_LEVEL",
    "FAILED_RECLAIM",
  ];
}

function buildBoundaries({
  directionBias,
  zone,
  tickSize,
}) {
  if (!zone) {
    return {
      triggerLevel: null,
      acceptanceBoundary: null,
      reclaimBoundary: null,
      locationInvalidationBoundary: null,
    };
  }

  if (directionBias === "SHORT") {
    return {
      triggerLevel: zone.lo,
      acceptanceBoundary: zone.lo,
      reclaimBoundary: zone.hi,

      locationInvalidationBoundary:
        roundToTick(
          zone.hi + tickSize,
          tickSize
        ),
    };
  }

  if (directionBias === "LONG") {
    return {
      triggerLevel: zone.hi,
      acceptanceBoundary: zone.hi,
      reclaimBoundary: zone.lo,

      locationInvalidationBoundary:
        roundToTick(
          zone.lo - tickSize,
          tickSize
        ),
    };
  }

  return {
    triggerLevel: zone.mid,
    acceptanceBoundary: zone.mid,
    reclaimBoundary: zone.mid,
    locationInvalidationBoundary: null,
  };
}

function makeWaitingCandidate({
  symbol,
  strategyId,
  timeframe,
  currentPrice,
  snapshotTime,
  reasonCode,
}) {
  return {
    active: false,
    engine: "engine26.locationCandidate.v1",
    status: "WAITING_FOR_LOCATION",

    candidateId: null,
    zoneId: null,

    symbol,
    strategyId,
    timeframe,

    currentPrice,
    snapshotTime,

    directionBias: "NEUTRAL",
    direction: "NEUTRAL",
    tradeDirectionBias: "NEUTRAL",
    preferredDirection: "NEUTRAL",
    directionState:
      "OBSERVING_ZONE_REACTION",
    directionResolvedAt: null,
    candidateLifecycleStartTime:
      snapshotTime,
    directionalEvidence: null,
    ema10Posture: null,
    setupType: null,

    location: null,

    triggerLevel: null,
    acceptanceBoundary: null,
    reclaimBoundary: null,
    locationInvalidationBoundary: null,

    expectedReactions: [],

    activationRangePoints: null,
    monitoringRangePoints: null,

    reasonCodes: [
      reasonCode ||
        "NO_ENGINE26A_LOCATION_CANDIDATE",
    ],

    warnings: [],

    noPermissionCreated: true,
    noExecution: true,
  };
}

function buildLocationEventContext(locationEvent) {
  if (!locationEvent || typeof locationEvent !== "object") {
    return null;
  }

  return {
    active: locationEvent.active === true,
    eventId: locationEvent.eventId || null,
    eventType: locationEvent.eventType || null,
    currentState: locationEvent.currentState || null,

    candidateId: locationEvent.candidateId || null,
    zoneId: locationEvent.zoneId || null,

    referenceLevel:
      locationEvent.referenceLevel ?? null,
    referenceSource:
      locationEvent.referenceSource || null,
    referenceSide:
      locationEvent.referenceSide || null,

    consolidationObserved:
      locationEvent.consolidation?.observed === true,
    failedAcceptanceObserved:
      locationEvent.initialFailure?.observed === true,
    rotationAwayObserved:
      locationEvent.initialFailure
        ?.rotationAwayObserved === true,
    retestObserved:
      locationEvent.pullbackRetest?.observed === true,
    retestStatus:
      locationEvent.pullbackRetest?.status || null,

    historicalDirection:
      locationEvent.historicalDirection || null,

    firstObservedAt:
      locationEvent.firstObservedAt || null,
    lastUpdatedAt:
      locationEvent.lastUpdatedAt || null,

    invalidated:
      locationEvent.invalidated === true,
  };
}

function buildWaitingHandoff(
  candidate,
  reasonCode
) {
  return {
    /*
     * Engine 3 / Engine 4 observation remains available even when
     * Engine 26 has no valid candidate context.
     *
     * active / armed describe the Engine 26 candidate handoff.
     * observerActive separately describes continuous observation.
     */
    active: false,
    armed: false,
    observerActive: true,
    evaluationContextValid: false,

    engine:
      "engine26.reactionHandoff.v1",

    status:
      "WAITING_FOR_LOCATION",

    candidateId:
      candidate?.candidateId ?? null,

    zoneId:
      candidate?.zoneId ?? null,

    laneId:
      candidate?.laneId ??
      "minute",

    symbol:
      candidate?.symbol ?? null,

    strategyId:
      candidate?.strategyId ?? null,

    timeframe:
      candidate?.timeframe ?? null,

    snapshotTime:
      candidate?.snapshotTime ?? null,

    tradeDirectionBias:
      candidate?.directionBias ??
      "NEUTRAL",

    expectedReactionDirection:
      candidate?.directionBias ??
      "NEUTRAL",

    setupType:
      candidate?.setupType ?? null,

    setupClass:
      candidate?.setupClass ?? null,

    setupGrade:
      candidate?.setupGrade ?? null,

    identitySetupKey:
      candidate?.identitySetupKey ?? null,

    candidateIdentityVersion:
      candidate?.candidateIdentityVersion ??
      null,

    entryZone:
      candidate?.entryZone ?? null,

    targetZone:
      candidate?.targetZone ?? null,

    sweepFacts:
      candidate?.sweepFacts ?? null,

    lowerWickFacts:
      candidate?.lowerWickFacts ?? null,

    reclaimFacts:
      candidate?.reclaimFacts ?? null,

    postReclaimFacts:
      candidate?.postReclaimFacts ?? null,

    rejectionFacts:
      candidate?.rejectionFacts ?? null,

    upperWickFacts:
      candidate?.upperWickFacts ?? null,

    failedAcceptanceFacts:
      candidate?.failedAcceptanceFacts ?? null,

    failedReclaimFacts:
      candidate?.failedReclaimFacts ?? null,

    postRejectionFacts:
      candidate?.postRejectionFacts ?? null,

    lifecycleFacts:
      candidate?.lifecycleFacts ?? null,

    invalidationFacts:
      candidate?.invalidationFacts ?? null,

    zoneMemorySummary:
      candidate?.zoneMemorySummary ?? null,

    locationEvent:
      candidate?.locationEvent ?? null,

    locationEventContext:
      buildLocationEventContext(
        candidate?.locationEvent
      ),

    expectedReactions:
      candidate?.expectedReactions ?? [],

    zone:
      candidate?.location ?? null,

    triggerLevel:
      candidate?.triggerLevel ?? null,

    acceptanceBoundary:
      candidate?.acceptanceBoundary ??
      null,

    reclaimBoundary:
      candidate?.reclaimBoundary ??
      null,

    locationInvalidationBoundary:
      candidate
        ?.locationInvalidationBoundary ??
      null,

    activationRangePoints:
      candidate?.activationRangePoints ??
      null,

    authorizeEngine3Evaluation: false,

    reasonCodes: [
      "ENGINE26_REACTION_OBSERVER_ALWAYS_ACTIVE",
      "ENGINE26_REACTION_CONTEXT_NOT_AUTHORIZED",
      reasonCode ||
        "NO_ENGINE26_LOCATION_CANDIDATE",
    ],

    sourceRefs:
      candidate?.sourceRefs ?? [],

    noPermissionCreated: true,
    noExecution: true,
  };
}

export function buildEngine26LocationCandidate({
  symbol,
  strategyId,
  timeframe,
  selectionPurpose = "STRATEGY1_CHILD",
  currentPrice,
  snapshotTime = new Date().toISOString(),
  engine22WaveStrategy: engine22WaveStrategyInput = null,
  engine25Context = null,
  engine1Context = null,
  previousLocationCandidate: previousLocationCandidateInput = null,
  openPaperTrades = [],
  bars10m = [],
  ema10Posture = null,
  manualZonesFilePath = undefined,
  memoryFilePath = DEFAULT_MEMORY_PATH,
  persistMemory: persistMemoryInput = true,
  tickSize = DEFAULT_TICK_SIZE,

  activationRangePoints = Number(
    process.env
      .ENGINE26A_ACTIVATION_RANGE_POINTS ??
      DEFAULT_ACTIVATION_RANGE_POINTS
  ),

  monitoringRangePoints = Number(
    process.env
      .ENGINE26A_MONITORING_RANGE_POINTS ??
      DEFAULT_MONITORING_RANGE_POINTS
  ),

  // Issue #503: ENGINE26_NEAR_ZONE_V1 (default OFF).
  nearZoneV1Enabled = isEngine26NearZoneV1Enabled(),

  // Issue #506: ENGINE26_LOCATION_ALARM_V2 (default OFF). Supersedes V1.
  locationAlarmV2Enabled = isEngine26LocationAlarmV2Enabled(),
} = {}) {
  /*
   * Issue #506 (flag ENGINE26_LOCATION_ALARM_V2, default OFF): the Strategy 1
   * child becomes a location alarm only. No continuity child, no memory-driven
   * selection, no Engine 22 input, no direction. With the flag off these three
   * values are exactly the inputs, and output is unchanged.
   */
  const locationAlarmV2Active =
    locationAlarmV2Enabled === true &&
    selectionPurpose === "STRATEGY1_CHILD";

  const previousLocationCandidate =
    locationAlarmV2Active ? null : previousLocationCandidateInput;

  const engine22WaveStrategy =
    locationAlarmV2Active ? null : engine22WaveStrategyInput;

  // The V2 path reads an empty memory store, so it must never write it back.
  // Rollback note: Engine 26 memory is FROZEN while V2 is on. Turning the
  // flag off resumes the old design from the records as they were when V2
  // was switched on (stale trip children may be recovered); review the
  // memory store before switching back.
  const persistMemory =
    locationAlarmV2Active ? false : persistMemoryInput;

  const normalizedSymbol =
    String(symbol || "").toUpperCase();

  const normalizedStrategyId =
    String(strategyId || "");

  const normalizedTimeframe =
    String(timeframe || "");

  const normalizedPrice =
    positiveNumber(currentPrice);

  const safeActivationRange =
    Number.isFinite(activationRangePoints)
      ? Math.max(
          0,
          activationRangePoints
        )
      : DEFAULT_ACTIVATION_RANGE_POINTS;

  const safeMonitoringRange =
    Number.isFinite(monitoringRangePoints)
      ? Math.max(
          safeActivationRange,
          monitoringRangePoints
        )
      : DEFAULT_MONITORING_RANGE_POINTS;

  if (
    !normalizedSymbol ||
    !normalizedStrategyId ||
    normalizedPrice === null
  ) {
    return makeWaitingCandidate({
      symbol:
        normalizedSymbol || null,

      strategyId:
        normalizedStrategyId || null,

      timeframe:
        normalizedTimeframe || null,

      currentPrice:
        normalizedPrice,

      snapshotTime,

      reasonCode:
        "ENGINE26A_REQUIRED_INPUT_MISSING",
    });
  }

  const manualImbalanceInventory =
    manualZonesFilePath
      ? readEngine26ManualImbalanceZones({
          filePath: manualZonesFilePath,
        })
      : readEngine26ManualImbalanceZones();

  const allZones = dedupeZones([
    ...collectEngine26ManualNegotiatedZones(
      manualImbalanceInventory,
      tickSize
    ),

    ...collectEngine26ManualImbalanceZones(
      manualImbalanceInventory,
      tickSize
    ),

    ...collectEngine1Zones(
      engine1Context,
      tickSize
    ),

    ...collectEngine25Zones(
      engine25Context,
      tickSize
    ),

    ...collectEngine22Zones(
      engine22WaveStrategy,
      tickSize
    ),
  ])
    .map((zone) => {
      const distancePoints =
        distanceToZone(
          normalizedPrice,
          zone.lo,
          zone.hi
        );

      const relation =
        relationToZone(
          normalizedPrice,
          zone.lo,
          zone.hi,
          safeActivationRange
        );

      const selectionScore =
        Number(zone.priority || 0) -
        Math.min(
          Number(distancePoints ?? 999),
          100
        ) * 2 +
        Math.min(
          Number(zone.strength ?? 0),
          10
        );

      return {
        ...zone,
        distancePoints,
        relation,

        selectionScore:
          round2(selectionScore),
      };
    })
    .filter(
      (zone) =>
        zone.distancePoints !== null
    )
    .sort((a, b) => {
      if (
        b.selectionScore !==
        a.selectionScore
      ) {
        return (
          b.selectionScore -
          a.selectionScore
        );
      }

      return (
        a.distancePoints -
        b.distancePoints
      );
    });

  /*
   * Authorization eligibility must be applied before ranking.
   *
   * An out-of-range structural objective may remain informational,
   * but it cannot defeat a valid location inside the monitoring range.
   */
  const authorizationEligibleZones =
    allZones.filter(
      (zone) =>
        zone.distancePoints !== null &&
        zone.distancePoints <=
          safeMonitoringRange
    );

/*
 * General parent location and Strategy 1 child location are
 * independent Engine 26A contracts.
 *
 * GENERAL_PARENT:
 * May select any valid contextual zone.
 *
 * STRATEGY1_CHILD:
 * May select only an approved negotiated zone.
 * The broad parent location must not suppress the child.
 */
const generalSelectedZone =
  authorizationEligibleZones[0] ||
  allZones[0] ||
  null;

const approvedNegotiatedZones =
  allZones.filter(isApprovedNegotiatedZone);

const strategy1EligibleZones =
  approvedNegotiatedZones.filter(
    (zone) =>
      zone.distancePoints !== null &&
      zone.distancePoints <=
        safeMonitoringRange
  );

const insideNegotiatedZoneContact =
  selectionPurpose === "STRATEGY1_CHILD"
    ? strategy1EligibleZones.find((zone) => {
        const low = toFiniteNumber(zone?.lo);
        const high = toFiniteNumber(zone?.hi);

        return (
          low !== null &&
          high !== null &&
          normalizedPrice >= low &&
          normalizedPrice <= high
        );
      }) || null
    : null;

/*
 * Issue #503 (flag ENGINE26_NEAR_ZONE_V1, default OFF): the owner's §8
 * near-zone band. 15% of the zone width on the approach side counts as
 * contact with the zone, using the same contact path as price inside.
 * With the flag off this block is inert and output is unchanged.
 */
const nearZoneV1Active =
  nearZoneV1Enabled === true &&
  selectionPurpose === "STRATEGY1_CHILD" &&
  locationAlarmV2Active !== true;

/*
 * Issue #506: location alarm V2. All approved owner zones, every cycle:
 * nearest above / below, every zone price is in or near (15% band on the side
 * price is on, live price or the last completed 10m bar's wick), and the open
 * Strategy 1 trade's zone (kept for management). No direction.
 */
const locationAlarmV2OpenTrades =
  locationAlarmV2Active
    ? findOpenStrategy1Trades({
        openPaperTrades,
        symbol: normalizedSymbol,
        strategyId: normalizedStrategyId,
      })
    : null;

const locationAlarmV2OpenTrade =
  locationAlarmV2OpenTrades?.selected || null;

const locationAlarmV2OpenTradeInventoryZone =
  locationAlarmV2OpenTrade?.zoneId
    ? findZoneByCanonicalId({
        zones: approvedNegotiatedZones,
        symbol: normalizedSymbol,
        zoneId: locationAlarmV2OpenTrade.zoneId,
      })
    : null;

/*
 * Sentinel #507 finding 7: an open trade whose zone is no longer in the
 * inventory keeps its stored zone bounds (the trade record's entry zone), so
 * management never loses its zone. Built with the same contract as an owner
 * negotiated zone; the owner zones file is not touched.
 */
const locationAlarmV2OpenTradeRecordZone =
  locationAlarmV2OpenTrade &&
  !locationAlarmV2OpenTradeInventoryZone &&
  locationAlarmV2OpenTrade.zoneBounds
    ? normalizeEngine26Zone({
        zone: {
          low: locationAlarmV2OpenTrade.zoneBounds.low,
          high: locationAlarmV2OpenTrade.zoneBounds.high,
          id: locationAlarmV2OpenTrade.zoneId,
        },
        source: "ENGINE26_MANUAL_NEGOTIATED",
        sourcePath: "openStrategy1Trade.entryZone",
        defaultType: "NEGOTIATED",
        defaultTimeframe: "10m",
        priority: 126,
        tickSize,
      })
    : null;

const locationAlarmV2OpenTradeSourceZone =
  locationAlarmV2OpenTradeInventoryZone ||
  locationAlarmV2OpenTradeRecordZone ||
  null;

const locationAlarmV2 =
  locationAlarmV2Active
    ? resolveEngine26LocationAlarm({
        zones: [
          ...approvedNegotiatedZones,
          ...(locationAlarmV2OpenTradeRecordZone
            ? [locationAlarmV2OpenTradeRecordZone]
            : []),
        ].map((zone) => ({
          lo: zone.lo,
          hi: zone.hi,
          zoneId: buildCanonicalZoneId(normalizedSymbol, zone),
          sourceZone: zone,
        })),
        currentPrice: normalizedPrice,
        bars10m,
        snapshotTime,
        openTradeZone: locationAlarmV2OpenTrade
          ? {
              zoneId: locationAlarmV2OpenTradeSourceZone
                ? buildCanonicalZoneId(
                    normalizedSymbol,
                    locationAlarmV2OpenTradeSourceZone
                  )
                : locationAlarmV2OpenTrade.zoneId,
              tradeZoneId: locationAlarmV2OpenTrade.zoneId,
              tradeId: locationAlarmV2OpenTrade.tradeId,
              candidateId: locationAlarmV2OpenTrade.candidateId,
              zoneFromTradeRecord: Boolean(locationAlarmV2OpenTradeRecordZone),
              openTradeCount: locationAlarmV2OpenTrades.all.length,
              multipleOpenTrades: locationAlarmV2OpenTrades.multiple === true,
              otherOpenTrades: locationAlarmV2OpenTrades.all
                .filter((t) => t !== locationAlarmV2OpenTrade)
                .map((t) => ({ tradeId: t.tradeId, zoneId: t.zoneId, candidateId: t.candidateId })),
            }
          : null,
      })
    : null;

const locationAlarmV2SelectedZone =
  locationAlarmV2?.selectedZoneRef?.sourceZone || null;

const nearZoneResolution =
  nearZoneV1Active
    ? resolveEngine26NearZone({
        zones: strategy1EligibleZones.map((zone) => ({
          lo: zone.lo,
          hi: zone.hi,
          zoneId: buildCanonicalZoneId(normalizedSymbol, zone),
          sourceZone: zone,
        })),
        currentPrice: normalizedPrice,
        bars10m,
        snapshotTime,
        // Previous candidate's own zoneId (may be an old-basis id kept
        // across a rollover) plus today's canonical id of the same zone.
        previousZoneId: (() => {
          const ids = [previousLocationCandidate?.zoneId ?? null];
          const previousZoneToday = previousLocationCandidate
            ? findZoneByCanonicalId({
                zones: approvedNegotiatedZones,
                symbol: normalizedSymbol,
                zoneId: previousLocationCandidate?.zoneId,
                logicalZoneKey:
                  previousLocationCandidate?.logicalZoneKey ??
                  previousLocationCandidate?.entryZone?.logicalZoneKey ??
                  null,
              })
            : null;
          if (previousZoneToday) {
            ids.push(buildCanonicalZoneId(normalizedSymbol, previousZoneToday));
          }
          return ids.filter(Boolean);
        })(),
      })
    : null;

const nearZoneContact =
  nearZoneV1Active &&
  !insideNegotiatedZoneContact &&
  nearZoneResolution?.contact
    ? nearZoneResolution.contact
    : null;

const nearZoneContactZone =
  nearZoneContact?.zone?.sourceZone || null;

const currentNegotiatedZoneContact =
  insideNegotiatedZoneContact ||
  nearZoneContactZone ||
  null;

const resolvedEma10Posture =
  resolveEma10Posture({
    ema10Posture,
    currentPrice: normalizedPrice,
    bars10m,
  });

const engine22MinuteTravelContext =
  resolveEngine22MinuteTravelContext(
    engine22WaveStrategy
  );

/*
 * Strategy 1 V2 preserves the active child before ranking.
 * Ranking and distance select only when no preservable child remains.
 */
const strategy1MemoryRead =
  selectionPurpose === "STRATEGY1_CHILD" &&
  locationAlarmV2Active !== true
    ? readNegotiatedZoneMemory({
        filePath: memoryFilePath,
      })
    : {
        ok: true,
        store: {
          schema: "engine26.negotiatedZoneMemory.v1",
          records: {},
        },
        warnings: [],
        malformed: false,
      };

const unrecordedMidpointCompletion =
  selectionPurpose === "STRATEGY1_CHILD"
    ? findUnrecordedMidpointCompletionFromMemory({
        memoryStore: strategy1MemoryRead.store,
        zones: approvedNegotiatedZones,
        symbol: normalizedSymbol,
        strategyId: normalizedStrategyId,
        currentPrice: normalizedPrice,
        bars10m,
        snapshotTime,
      })
    : null;

const immediatePriorMemoryRecord =
  getPriorMemoryRecord({
    memoryStore: strategy1MemoryRead.store,
    symbol: normalizedSymbol,
    strategyId: normalizedStrategyId,
    previousLocationCandidate,
  });

const immediatePreviousZone =
  findZoneByCanonicalId({
    zones: approvedNegotiatedZones,
    symbol: normalizedSymbol,
    zoneId: previousLocationCandidate?.zoneId,
    logicalZoneKey:
      previousLocationCandidate?.logicalZoneKey ??
      previousLocationCandidate?.entryZone
        ?.logicalZoneKey ??
      null,
  });

const immediatePreviousCandidateCurrentBasis =
  immediatePreviousZone
    ? rebaseCandidateToCurrentZoneBasis({
        candidate: previousLocationCandidate,
        originZone: immediatePreviousZone,
        zones: approvedNegotiatedZones,
        symbol: normalizedSymbol,
      })
    : previousLocationCandidate;

const immediatePreviousReleaseState =
  evaluatePreviousChildRelease({
    previousLocationCandidate:
      immediatePreviousCandidateCurrentBasis,
    priorMemoryRecord:
      immediatePriorMemoryRecord,
    currentPrice: normalizedPrice,
    bars10m,
  });

const immediatePreviousSetupIdentityValid =
  previousLocationCandidate?.laneId === "minute" &&
  previousLocationCandidate?.strategyId ===
    normalizedStrategyId &&
  String(previousLocationCandidate?.symbol || "")
    .toUpperCase() === normalizedSymbol &&
  previousLocationCandidate?.setupClass ===
    STRATEGY1_SETUP_CLASS &&
  previousLocationCandidate?.identitySetupKey ===
    STRATEGY1_SETUP_CLASS &&
  previousLocationCandidate?.candidateIdentityVersion ===
    "engine26.strategy1.v2";

const immediatePreviousPromotedContactPreservable =
  selectionPurpose === "STRATEGY1_CHILD" &&
  Boolean(immediatePreviousZone) &&
  immediatePreviousSetupIdentityValid &&
  previousLocationCandidate?.active === true &&
  previousLocationCandidate?.contactState ===
    "NEGOTIATED_LINE_CONTACT" &&
  previousLocationCandidate?.chainArmed === true &&
  isPromotedObservationReason(
    previousLocationCandidate?.promotionReason
  ) &&
  previousLocationCandidate?.priorRotationFullyComplete === true &&
  previousLocationCandidate?.promotedFromTargetCompletion === true &&
  normalizeDirection(
    previousLocationCandidate?.directionBias ??
    previousLocationCandidate?.direction
  ) === "NEUTRAL" &&
  previousLocationCandidate?.invalidationFacts
    ?.completedCloseInvalidationConfirmed !== true;
  
const immediatePreviousDirection =
  normalizeDirection(
    previousLocationCandidate?.directionBias ??
    previousLocationCandidate?.direction
  );

const immediatePreviousOpposedByEngine22Travel =
  engine22ExplicitTravelOpposesDirection({
    engine22TravelContext:
      engine22MinuteTravelContext,
    direction:
      immediatePreviousDirection,
  });

const immediatePreviousOpenTrade =
  findMatchingOpenStrategy1Trade({
    openPaperTrades,
    symbol: normalizedSymbol,
    strategyId: normalizedStrategyId,
    candidateId:
      previousLocationCandidate?.candidateId,
    zoneId:
      previousLocationCandidate?.zoneId,
  });

const currentContactZoneId =
  currentNegotiatedZoneContact
    ? buildCanonicalZoneId(
        normalizedSymbol,
        currentNegotiatedZoneContact
      )
    : null;

const immediatePreviousZoneSupersededByCurrentContact =
  Boolean(currentContactZoneId) &&
  Boolean(previousLocationCandidate?.zoneId) &&
  currentContactZoneId !==
    previousLocationCandidate?.zoneId &&
  !immediatePreviousOpenTrade;

const immediatePreviousChildPreservable =
  selectionPurpose === "STRATEGY1_CHILD" &&
  Boolean(immediatePreviousZone) &&
  immediatePreviousSetupIdentityValid &&
  previousLocationCandidate?.active === true &&
  ["LONG", "SHORT"].includes(
    normalizeDirection(
      previousLocationCandidate?.directionBias ??
      previousLocationCandidate?.direction
    )
  ) &&
  immediatePreviousReleaseState.released !== true &&
  immediatePreviousOpposedByEngine22Travel !== true &&
  immediatePreviousZoneSupersededByCurrentContact !== true;

const recoveredPromotedContactChild =
  selectionPurpose === "STRATEGY1_CHILD" &&
  immediatePreviousPromotedContactPreservable !== true &&
  immediatePreviousChildPreservable !== true
    ? findRecoverablePromotedContactMemoryChild({
        memoryStore: strategy1MemoryRead.store,
        zones: approvedNegotiatedZones,
        symbol: normalizedSymbol,
        strategyId: normalizedStrategyId,
        snapshotTime,
      })
    : null;

const recoveredMemoryChild =
  selectionPurpose === "STRATEGY1_CHILD" &&
  immediatePreviousPromotedContactPreservable !== true &&
  immediatePreviousChildPreservable !== true &&
  recoveredPromotedContactChild == null
    ? findRecoverableDirectionalMemoryChild({
        memoryStore: strategy1MemoryRead.store,
        zones: approvedNegotiatedZones,
        symbol: normalizedSymbol,
        strategyId: normalizedStrategyId,
        currentPrice: normalizedPrice,
        ema10Posture: resolvedEma10Posture,
        bars10m,
        snapshotTime,
        tickSize,
        engine22TravelContext:
          engine22MinuteTravelContext,
        openPaperTrades,
        currentContactZoneId,
      })
    : null;

const continuityLocationCandidate =
  immediatePreviousPromotedContactPreservable
    ? immediatePreviousCandidateCurrentBasis
    : immediatePreviousChildPreservable
    ? immediatePreviousCandidateCurrentBasis
    : recoveredPromotedContactChild?.candidate ||
      recoveredMemoryChild?.candidate ||
      null;

const previousZone =
  (
    immediatePreviousPromotedContactPreservable ||
    immediatePreviousChildPreservable
  )
    ? immediatePreviousZone
    : recoveredPromotedContactChild?.zone ||
      recoveredMemoryChild?.zone ||
      null;

const priorMemoryRecord =
  (
    immediatePreviousPromotedContactPreservable ||
    immediatePreviousChildPreservable
  )
    ? immediatePriorMemoryRecord
    : recoveredPromotedContactChild?.record ||
      recoveredMemoryChild?.record ||
      null;

const previousReleaseState =
  continuityLocationCandidate
    ? evaluatePreviousChildRelease({
        previousLocationCandidate:
          continuityLocationCandidate,
        priorMemoryRecord,
        currentPrice: normalizedPrice,
        bars10m,
      })
    : {
        released: false,
        releaseReason: null,
        targetApproachCompletionWatch: false,
        objectiveCompleted: false,
        targetReached: false,
      };

/*
 * Strategy 1 absolute negotiated-midpoint completion.
 *
 * Once the active directional child's TARGET midpoint is touched,
 * that directional trip is finished. This decision has precedence
 * over ranking, preservation, Engine 22 context, EMA context, and
 * fresh directional evidence.
 */
const immediateMidpointCompletion =
  immediatePreviousReleaseState?.released === true &&
  immediatePreviousReleaseState?.releaseReason ===
    "TARGET_ZONE_REACHED" &&
  immediatePreviousReleaseState?.targetMidlineReached === true;

const recoveredMidpointCompletion =
  previousReleaseState?.released === true &&
  previousReleaseState?.releaseReason ===
    "TARGET_ZONE_REACHED" &&
  previousReleaseState?.targetMidlineReached === true;

const historicalMidpointCompletion =
  unrecordedMidpointCompletion?.releaseState
    ?.targetMidlineReached === true;

const absoluteMidpointCompletion =
  immediateMidpointCompletion ||
  recoveredMidpointCompletion ||
  historicalMidpointCompletion;

const absoluteMidpointCompletionState =
  immediateMidpointCompletion
    ? immediatePreviousReleaseState
    : recoveredMidpointCompletion
    ? previousReleaseState
    : historicalMidpointCompletion
    ? unrecordedMidpointCompletion.releaseState
    : null;

const absoluteMidpointCompletionSourceCandidate =
  immediateMidpointCompletion
    ? immediatePreviousCandidateCurrentBasis
    : recoveredMidpointCompletion
    ? continuityLocationCandidate
    : historicalMidpointCompletion
    ? unrecordedMidpointCompletion.candidate
    : null;

const absoluteMidpointTargetZoneId =
  absoluteMidpointCompletionState?.completedTargetZoneId ??
  absoluteMidpointCompletionSourceCandidate
    ?.targetZone?.zoneId ??
  absoluteMidpointCompletionSourceCandidate
    ?.targetZone?.id ??
  null;

const absoluteMidpointTargetZone =
  historicalMidpointCompletion
    ? unrecordedMidpointCompletion.targetZone
    : absoluteMidpointTargetZoneId
    ? findZoneByCanonicalId({
        zones: approvedNegotiatedZones,
        symbol: normalizedSymbol,
        zoneId: absoluteMidpointTargetZoneId,
        logicalZoneKey:
          absoluteMidpointCompletionSourceCandidate
            ?.targetZone?.logicalZoneKey ?? null,
      })
    : null;

const restoredPromotedContact =
  Boolean(continuityLocationCandidate) &&
  Boolean(previousZone) &&
  continuityLocationCandidate?.contactState ===
    "NEGOTIATED_LINE_CONTACT" &&
  continuityLocationCandidate?.chainArmed === true &&
  isPromotedObservationReason(
    continuityLocationCandidate?.promotionReason
  ) &&
  continuityLocationCandidate?.priorRotationFullyComplete === true &&
  continuityLocationCandidate?.promotedFromTargetCompletion === true &&
  continuityLocationCandidate?.invalidationFacts
    ?.completedCloseInvalidationConfirmed !== true;

const nearZoneContactLogicalKey =
  nearZoneContactZone
    ? nearZoneContactZone.logicalZoneKey ??
      buildEngine26LogicalZoneKey(nearZoneContactZone)
    : null;

const nearZoneMatchesCandidate = (candidate, logicalKey) =>
  Boolean(candidate) &&
  (
    candidate?.zoneId === nearZoneContact?.zoneId ||
    logicalZoneKeysMatch(
      candidate?.logicalZoneKey ??
        candidate?.entryZone?.logicalZoneKey ??
        logicalKey ??
        null,
      nearZoneContactLogicalKey
    )
  );

/*
 * Near-zone contact at a different zone drops ANY continuity child: an
 * immediate directional child, a promoted-contact (NEUTRAL, chain-armed)
 * observation, or a child recovered from memory. This is broader than the
 * existing inside-contact rule, which supersedes a promoted observation by
 * creating a new promoted NEUTRAL identity; here the band zone starts a
 * fresh child instead (owner question on #505). The only exception is an
 * open Strategy 1 trade that belongs to that child (its stops/targets are
 * never touched).
 */
const nearZoneSupersedesContinuity =
  Boolean(nearZoneContactZone) &&
  Boolean(continuityLocationCandidate?.zoneId) &&
  !nearZoneMatchesCandidate(
    continuityLocationCandidate,
    priorMemoryRecord?.logicalZoneKey ?? null
  ) &&
  !findMatchingOpenStrategy1Trade({
    openPaperTrades,
    symbol: normalizedSymbol,
    strategyId: normalizedStrategyId,
    candidateId:
      continuityLocationCandidate?.candidateId,
    zoneId:
      continuityLocationCandidate?.zoneId,
  });

const nearZoneBlockedByOpenTrade =
  Boolean(nearZoneContactZone) &&
  Boolean(continuityLocationCandidate?.zoneId) &&
  !nearZoneMatchesCandidate(
    continuityLocationCandidate,
    priorMemoryRecord?.logicalZoneKey ?? null
  ) &&
  nearZoneSupersedesContinuity !== true;

/*
 * Issue #503, price not at any zone and no preserved child: nearest zone in
 * the confirmed swing direction; unconfirmed swing keeps the previous
 * cycle's zone (hysteresis). Only the ranked fallback is affected.
 */
const nearZoneTravelZone =
  nearZoneV1Active &&
  !currentNegotiatedZoneContact &&
  nearZoneResolution?.swingConfirmed === true
    ? nearZoneResolution?.approachZoneRef?.sourceZone || null
    : null;

const nearZoneHeldPreviousZone =
  nearZoneV1Active &&
  !currentNegotiatedZoneContact &&
  nearZoneResolution?.swingConfirmed !== true &&
  immediatePreviousZone &&
  strategy1EligibleZones.includes(immediatePreviousZone)
    ? immediatePreviousZone
    : null;

const rankedStrategy1Zone =
  nearZoneContactZone && !nearZoneBlockedByOpenTrade
    ? nearZoneContactZone
    : nearZoneTravelZone ||
      nearZoneHeldPreviousZone ||
      strategy1EligibleZones[0] ||
      null;

/*
 * Once price touches a different approved negotiated zone, that
 * contacted zone becomes the new canonical promoted observation.
 *
 * Contact is proven by either:
 *   1. current price inside the zone; or
 *   2. any 10-minute bar at or after the current promoted
 *      observation began whose high/low range touched the zone.
 *
 * The current tick does not need to remain inside afterward.
 * Distance alone cannot supersede a zone, and active LONG/SHORT
 * directional children remain protected by their lifecycle rules.
 */
const promotedObservationContactCandidates =
  restoredPromotedContact === true
    ? strategy1EligibleZones
        .map((zone) => {
          const zoneId =
            buildCanonicalZoneId(
              normalizedSymbol,
              zone
            );

          const contactEvidence =
            resolveNegotiatedZoneContactEvidence({
              zone,
              currentPrice:
                normalizedPrice,
              bars10m,
              sinceTime:
                continuityLocationCandidate
                  ?.promotionTime ??
                continuityLocationCandidate
                  ?.candidateLifecycleStartTime ??
                priorMemoryRecord
                  ?.promotionTime ??
                priorMemoryRecord
                  ?.candidateLifecycleStartTime ??
                null,
            });

          return {
            zone,
            zoneId,
            contactEvidence,
          };
        })
        .filter(
          (candidate) =>
            candidate.zoneId !==
              continuityLocationCandidate
                ?.zoneId &&
            candidate.contactEvidence
              .observed === true
        )
        .sort((a, b) => {
          const aTime =
            parseObservationTimeMs(
              a.contactEvidence
                .touchedAt
            );

          const bTime =
            parseObservationTimeMs(
              b.contactEvidence
                .touchedAt
            );

          if (
            aTime !== null ||
            bTime !== null
          ) {
            return (
              Number(bTime ?? -1) -
              Number(aTime ?? -1)
            );
          }

          return (
            Number(
              b.zone?.selectionScore ?? 0
            ) -
            Number(
              a.zone?.selectionScore ?? 0
            )
          );
        })
    : [];

const promotedObservationSupersessionCandidate =
  promotedObservationContactCandidates[0] ||
  null;

const promotedObservationSupersession =
  selectionPurpose === "STRATEGY1_CHILD" &&
  restoredPromotedContact === true &&
  nearZoneSupersedesContinuity !== true &&
  Boolean(
    promotedObservationSupersessionCandidate
  );

const supersedingNegotiatedZone =
  promotedObservationSupersessionCandidate
    ?.zone || null;

const supersedingNegotiatedZoneContactEvidence =
  promotedObservationSupersessionCandidate
    ?.contactEvidence || null;

const activeRestoredPromotedContact =
  restoredPromotedContact === true &&
  promotedObservationSupersession !== true &&
  nearZoneSupersedesContinuity !== true;

const previousChildPreservable =
  nearZoneSupersedesContinuity !== true &&
  absoluteMidpointCompletion !== true &&
  Boolean(continuityLocationCandidate) &&
  Boolean(previousZone) &&
  (
    activeRestoredPromotedContact ||
    (
      restoredPromotedContact !== true &&
      previousReleaseState.released !== true
    )
  );

const strategy1SelectedZone =
  locationAlarmV2Active
    ? locationAlarmV2SelectedZone
    : absoluteMidpointTargetZone
    ? absoluteMidpointTargetZone
    : promotedObservationSupersession
    ? supersedingNegotiatedZone
    : previousChildPreservable
    ? previousZone
    : rankedStrategy1Zone;

const selectedZone =
  selectionPurpose === "GENERAL_PARENT"
    ? generalSelectedZone
    : strategy1SelectedZone;
  if (!selectedZone) {
    return makeWaitingCandidate({
      symbol:
        normalizedSymbol,

      strategyId:
        normalizedStrategyId,

      timeframe:
        normalizedTimeframe,

      currentPrice:
        normalizedPrice,

      snapshotTime,

      reasonCode:
        "NO_VALID_ENGINE26A_ZONE_SOURCE",
    });
  }

/*
 * Strategy 1 is the bullish negotiated-zone sweep/reclaim setup.
 *
 * Engine 22's degree direction describes the active internal wave leg.
 * It must not become the tactical trade direction for Strategy 1.
 *
 * Example:
 * Minute C leg direction may be DOWN while the completion reaction
 * at negotiated support is a tactical LONG reclaim watch.
 */
const strategy1Eligible =
  isApprovedNegotiatedZone(selectedZone);

const structuralDirectionBias =
  inferDirectionBias({
    selectedZone,
    engine22WaveStrategy,
  });

const selectedZoneCanonicalId =
  buildCanonicalZoneId(
    normalizedSymbol,
    selectedZone
  );

const selectedLogicalZoneKey =
  selectedZone?.logicalZoneKey ??
  buildEngine26LogicalZoneKey(selectedZone);

const continuityLogicalZoneKey =
  continuityLocationCandidate?.logicalZoneKey ??
  continuityLocationCandidate?.entryZone
    ?.logicalZoneKey ??
  priorMemoryRecord?.logicalZoneKey ??
  null;

const preserveTripIdentityAcrossPriceBasisChange =
  previousChildPreservable === true &&
  logicalZoneKeysMatch(
    selectedLogicalZoneKey,
    continuityLogicalZoneKey
  ) &&
  Boolean(continuityLocationCandidate?.zoneId);

const selectedZoneId =
  preserveTripIdentityAcrossPriceBasisChange
    ? continuityLocationCandidate.zoneId
    : selectedZoneCanonicalId;

const promotionSourceCandidate =
  absoluteMidpointCompletionSourceCandidate ||
  (
    immediatePreviousReleaseState.released === true
      ? immediatePreviousCandidateCurrentBasis
      : continuityLocationCandidate
  );

const promotionReleaseState =
  absoluteMidpointCompletionState ||
  (
    immediatePreviousReleaseState.released === true
      ? immediatePreviousReleaseState
      : previousReleaseState
  );

const previousTargetZoneId =
  promotionSourceCandidate?.targetZone?.zoneId ??
  promotionSourceCandidate?.targetZone?.id ??
  null;

const promotedObservation =
  selectionPurpose === "STRATEGY1_CHILD" &&
  absoluteMidpointCompletion === true;

const promotionSourceDirection =
  normalizeDirection(
    promotionSourceCandidate?.directionBias ??
    promotionSourceCandidate?.direction
  );

const freshTargetMidlineContact =
  absoluteMidpointCompletion === true;
const promotedContactLifecycle =
  freshTargetMidlineContact ||
  activeRestoredPromotedContact ||
  promotedObservationSupersession;

const promotedObservationReason =
  promotedObservationSupersession
    ? PROMOTED_CONTACT_SUPERSESSION_REASON
    : PROMOTED_CONTACT_COMPLETION_REASON;

const priorLongCompletedAtContact =
  promotedContactLifecycle === true &&
  (
    promotionSourceDirection === "LONG" ||
    continuityLocationCandidate?.priorRotationDirection === "LONG"
  );

const contactState =
  promotedContactLifecycle
    ? "NEGOTIATED_LINE_CONTACT"
    : null;

const chainArmed =
  promotedContactLifecycle === true;

const expectedReversalDirection = null;

const priorRotationDirection =
  promotedContactLifecycle
    ? (
        continuityLocationCandidate
          ?.priorRotationDirection ||
        promotionSourceDirection
      )
    : null;

const sameCandidatePersistedMemory =
  priorMemoryRecord?.currentCandidateId ===
    continuityLocationCandidate?.candidateId
    ? priorMemoryRecord
    : null;

const historicalTargetZoneEntryTouched =
  previousReleaseState?.targetZoneEntryTouched === true ||
  continuityLocationCandidate?.targetZoneEntryTouched === true ||
  sameCandidatePersistedMemory?.targetZoneEntryTouched === true;

const historicalTargetZoneEntryTouchedAt =
  continuityLocationCandidate?.targetZoneEntryTouchedAt ||
  sameCandidatePersistedMemory?.targetZoneEntryTouchedAt ||
  null;

const historicalTargetApproachAt =
  sameCandidatePersistedMemory?.targetApproachAt ||
  null;

const historicalTargetMidlineReached =
  previousReleaseState?.targetMidlineReached === true ||
  continuityLocationCandidate?.targetMidlineReached === true ||
  sameCandidatePersistedMemory?.targetMidlineReached === true;

const historicalPartialProfitTaking =
  historicalTargetZoneEntryTouched === true &&
  historicalTargetMidlineReached !== true &&
  (
    previousReleaseState?.priorRotationCompletionState ===
      "PARTIAL_PROFIT_TAKING" ||
    continuityLocationCandidate?.priorRotationCompletionState ===
      "PARTIAL_PROFIT_TAKING" ||
    sameCandidatePersistedMemory?.priorRotationCompletionState ===
      "PARTIAL_PROFIT_TAKING"
  );

const priorRotationCompletionState =
  promotedContactLifecycle
    ? "FULL_TARGET_COMPLETION"
    : previousReleaseState
        ?.priorRotationCompletionState ??
      continuityLocationCandidate
        ?.priorRotationCompletionState ??
      sameCandidatePersistedMemory
        ?.priorRotationCompletionState ??
      null;
const currentObservationDirection =
  promotedContactLifecycle
    ? "NEUTRAL"
    : null;

const priorRotationFullyComplete =
  promotedContactLifecycle
    ? true
    : previousReleaseState
        ?.priorRotationFullyComplete === true;

const remainingRunnerExpected =
  promotedContactLifecycle
    ? false
    : historicalPartialProfitTaking
    ? true
    : previousReleaseState
        ?.remainingRunnerExpected ??
      continuityLocationCandidate
        ?.remainingRunnerExpected ??
      sameCandidatePersistedMemory
        ?.remainingRunnerExpected ??
      null;

const completionBoundary =
  promotedContactLifecycle
    ? (
        freshTargetMidlineContact
          ? promotionReleaseState
              ?.completionBoundary ??
            toFiniteNumber(
              promotionSourceCandidate
                ?.targetZone?.midline
            )
          : continuityLocationCandidate
              ?.completionBoundary ??
            promotionReleaseState
              ?.completionBoundary ??
            toFiniteNumber(
              promotionSourceCandidate
                ?.targetZone?.midline
            )
      )
    : previousReleaseState
        ?.completionBoundary ??
      continuityLocationCandidate
        ?.completionBoundary ??
      sameCandidatePersistedMemory
        ?.completionBoundary ??
      toFiniteNumber(
        continuityLocationCandidate
          ?.targetZone?.midline
      ) ??
      null;

const completedTargetZoneId =
  promotedContactLifecycle
    ? (
        continuityLocationCandidate
          ?.completedTargetZoneId ??
        promotionReleaseState
          ?.completedTargetZoneId ??
        previousTargetZoneId
      )
    : null;

const completedTargetZone =
  promotedContactLifecycle
    ? (
        continuityLocationCandidate
          ?.completedTargetZone ??
        promotionReleaseState
          ?.completedTargetZone ??
        promotionSourceCandidate?.targetZone ??
        null
      )
    : null;

const provisionalEntryZone =
  strategy1Eligible
    ? buildEngine26TradeZoneView(
        selectedZone,
        {
          zoneId: selectedZoneId,
        }
      )
    : null;

const longBoundaries =
  buildBoundaries({
    directionBias: "LONG",
    zone: selectedZone,
    tickSize,
  });

const shortBoundaries =
  buildBoundaries({
    directionBias: "SHORT",
    zone: selectedZone,
    tickSize,
  });

const priorDirectionalChildDirection =
  previousChildPreservable
    ? normalizeDirection(
        continuityLocationCandidate?.directionBias ??
        continuityLocationCandidate?.direction
      )
    : "NEUTRAL";

const priorCandidateEntryZoneId =
  continuityLocationCandidate?.entryZone?.zoneId ??
  continuityLocationCandidate?.entryZone?.id ??
  continuityLocationCandidate?.zoneId ??
  null;

const priorCandidateTargetZoneId =
  continuityLocationCandidate?.targetZone?.zoneId ??
  continuityLocationCandidate?.targetZone?.id ??
  null;

const priorCandidateUsesSelectedZoneAsTravelTarget =
  previousChildPreservable === true &&
  priorCandidateTargetZoneId != null &&
  priorCandidateTargetZoneId === selectedZoneId &&
  priorCandidateTargetZoneId !== priorCandidateEntryZoneId;

const engine22TravelDirection =
  engine22MinuteTravelContext
    ?.downstreamTravelDirection ||
  "NEUTRAL";

/*
 * Engine 22 may establish structural travel direction only through the
 * explicit downstream safety contract. Engine 26 does not infer direction
 * from C-a/C-b/C-c labels or from raw UP/DOWN fields.
 */
const engine22TravelTargetAheadOfMidline =
  engine22TravelDirection === "SHORT"
    ? normalizedPrice >
      toFiniteNumber(selectedZone?.mid)
    : engine22TravelDirection === "LONG"
    ? normalizedPrice <
      toFiniteNumber(selectedZone?.mid)
    : false;

/*
 * Engine 22 is structural context only.
 *
 * It may continue describing an already-established directional trip,
 * but it may NOT create a fresh LONG/SHORT Engine 26 child from NEUTRAL.
 *
 * After negotiated midpoint completion Engine 26 resets to NEUTRAL.
 * Fresh tactical direction must come from Engine 3, with Engine 4
 * participation confirmation.
 */
const engine22TravelCarryBootstrap = false;

const engine22StructuralTravelCarry =
  priorCandidateUsesSelectedZoneAsTravelTarget === true;

const engine22StructuralInvalidationBoundary =
  engine22StructuralTravelCarry
    ? engine22MinuteTravelContext
        ?.invalidationLevel ?? null
    : null;

/*
 * Fact extraction keeps the full historical bar set, but completed-close
 * invalidation must use the current directional child's lifecycle window.
 *
 * A preserved same-zone/same-direction child keeps its prior lifecycle
 * start. A new zone, neutral observation, or newly resolved direction starts
 * at the current snapshot time.
 */
const factsLifecycleStartTime =
  previousChildPreservable &&
  ["LONG", "SHORT"].includes(
    priorDirectionalChildDirection
  )
    ? resolveCandidateLifecycleStartTime({
        snapshotTime,
        continuityLocationCandidate,
        priorMemoryRecord,
        selectedZoneId,
        direction:
          priorDirectionalChildDirection,
      })
    : snapshotTime;

const longFacts =
  strategy1Eligible
    ? buildStrategy1Facts({
        bars10m,
        entryZone: provisionalEntryZone,
        locationInvalidationBoundary:
          engine22StructuralTravelCarry &&
          engine22TravelDirection === "LONG"
            ? engine22StructuralInvalidationBoundary
            : longBoundaries.locationInvalidationBoundary,
        direction: "LONG",
        lifecycleStartTime:
          factsLifecycleStartTime,
      })
    : null;

const shortFacts =
  strategy1Eligible
    ? buildStrategy1Facts({
        bars10m,
        entryZone: provisionalEntryZone,
        locationInvalidationBoundary:
          engine22StructuralTravelCarry &&
          engine22TravelDirection === "SHORT"
            ? engine22StructuralInvalidationBoundary
            : shortBoundaries.locationInvalidationBoundary,
        direction: "SHORT",
        lifecycleStartTime:
          factsLifecycleStartTime,
      })
    : null;

const resolvedDirectionalEvidence =
  strategy1Eligible
    ? resolveDirectionalEvidence({
        selectedZone,
        currentPrice: normalizedPrice,
        bars10m,
        ema10Posture:
          resolvedEma10Posture,
        longFacts,
        shortFacts,
        promotedObservation,
      })
    : {
        direction:
          structuralDirectionBias,
        preferredDirection:
          structuralDirectionBias,
        directionState:
          "STRUCTURAL_CONTEXT_ONLY",
        promotedObservation: false,
        evidenceSufficient:
          structuralDirectionBias !== "NEUTRAL",
        reasonCodes: [],
      };

const preservedDirection =
  previousChildPreservable
    ? normalizeDirection(
        continuityLocationCandidate?.directionBias ??
        continuityLocationCandidate?.direction
      )
    : "NEUTRAL";

const observationOnlyLongWatch =
  resolvedDirectionalEvidence?.directionState ===
  "LONG_REVERSAL_WATCH";

const baseDirectionBias =
  promotedContactLifecycle
    ? "NEUTRAL"
    : strategy1Eligible &&
      preservedDirection !== "NEUTRAL"
    ? preservedDirection
    : engine22TravelCarryBootstrap
    ? engine22TravelDirection
    : observationOnlyLongWatch
    ? "NEUTRAL"
    : strategy1Eligible
    ? resolvedDirectionalEvidence.direction
    : structuralDirectionBias;

const baseDirectionState =
  promotedContactLifecycle
    ? "NEUTRAL"
    : strategy1Eligible &&
      preservedDirection !== "NEUTRAL"
    ? continuityLocationCandidate?.directionState ||
      `${preservedDirection}_DIRECTIONAL_CHILD_ACTIVE`
    : engine22TravelCarryBootstrap
    ? `${engine22TravelDirection}_DIRECTIONAL_CHILD_ACTIVE`
    : observationOnlyLongWatch
    ? "LONG_REVERSAL_WATCH"
    : resolvedDirectionalEvidence.directionState;

/*
 * Issue #503: the selected zone is the near-zone contact zone (price within
 * the approach-side band). With no preserved child there, the handoff
 * direction is the approach direction: LONG when price is coming down onto
 * the zone, SHORT when coming up. A preserved child keeps its own lifecycle,
 * and local evidence that already agrees with the approach is kept as is.
 */
const nearZoneSelected =
  Boolean(nearZoneContact) &&
  strategy1Eligible === true &&
  nearZoneMatchesCandidate(
    { zoneId: selectedZoneCanonicalId, logicalZoneKey: selectedLogicalZoneKey },
    null
  );

/*
 * Sentinel fix (#505): never override the direction on a zone that an open
 * Strategy 1 PAPER trade belongs to.
 */
const nearZoneOpenTradeOnSelectedZone =
  nearZoneSelected &&
  Boolean(
    findMatchingOpenStrategy1Trade({
      openPaperTrades,
      symbol: normalizedSymbol,
      strategyId: normalizedStrategyId,
      candidateId:
        continuityLocationCandidate?.candidateId ?? null,
      zoneId: selectedZoneCanonicalId,
    }) ||
    (
      selectedZoneId !== selectedZoneCanonicalId &&
      findMatchingOpenStrategy1Trade({
        openPaperTrades,
        symbol: normalizedSymbol,
        strategyId: normalizedStrategyId,
        candidateId: null,
        zoneId: selectedZoneId,
      })
    )
  );

const nearZoneDirectionApplied =
  nearZoneSelected &&
  nearZoneOpenTradeOnSelectedZone !== true &&
  promotedContactLifecycle !== true &&
  preservedDirection === "NEUTRAL" &&
  ["LONG", "SHORT"].includes(nearZoneContact?.direction) &&
  baseDirectionBias !== nearZoneContact.direction;

/*
 * Issue #506: Engine 26 never decides direction. The candidate is active only
 * while the alarm fires on its zone or an open Strategy 1 trade keeps it.
 */
const locationAlarmV2CandidateActive =
  locationAlarmV2Active &&
  locationAlarmV2?.candidateActive === true;

const directionBias =
  locationAlarmV2Active
    ? "NEUTRAL"
    : nearZoneDirectionApplied
    ? nearZoneContact.direction
    : baseDirectionBias;

const directionState =
  locationAlarmV2Active
    ? (
        locationAlarmV2CandidateActive
          ? "OBSERVING_ZONE_REACTION"
          : "NEUTRAL"
      )
    : nearZoneDirectionApplied
    ? `${nearZoneContact.direction}_DIRECTIONAL_CHILD_ACTIVE`
    : baseDirectionState;

const directionResolvedAt =
  ["LONG", "SHORT"].includes(directionBias)
    ? resolveCandidateLifecycleStartTime({
        snapshotTime,
        continuityLocationCandidate,
        priorMemoryRecord,
        selectedZoneId,
        direction: directionBias,
      })
    : null;

/*
 * Issue #506: lifecycle start = when this alarm (same zone, same active state)
 * began, carried from the previous cycle's V2 candidate. Timestamp only; the
 * previous candidate never selects the zone.
 */
const locationAlarmV2PreviousStart =
  locationAlarmV2Active &&
  previousLocationCandidateInput?.locationAlarm?.version ===
    ENGINE26_LOCATION_ALARM_V2_VERSION &&
  previousLocationCandidateInput?.zoneId != null &&
  previousLocationCandidateInput.zoneId ===
    buildCanonicalZoneId(normalizedSymbol, selectedZone) &&
  (previousLocationCandidateInput?.active === true) ===
    locationAlarmV2CandidateActive
    ? previousLocationCandidateInput?.candidateLifecycleStartTime ?? null
    : null;

const candidateLifecycleStartTime =
  locationAlarmV2Active
    ? locationAlarmV2PreviousStart || snapshotTime
    : directionResolvedAt ||
  (
    promotedContactLifecycle
      ? snapshotTime
      : continuityLocationCandidate
          ?.candidateLifecycleStartTime ||
        snapshotTime
  );

const setupType =
  strategy1Eligible
    ? STRATEGY1_SETUP_CLASS
    : inferSetupType(
        engine22WaveStrategy
      );

/*
 * Engine 26 owns the canonical zone identity.
 */
const zoneId = selectedZoneId;

const strategyIdentity =
  strategy1Eligible
    ? resolveEngine26Strategy1Identity({
        symbol: normalizedSymbol,
        strategyId: normalizedStrategyId,
        zoneId,
        directionBias,
        previousLocationCandidate:
          previousChildPreservable &&
          promotedObservationSupersession !== true
            ? continuityLocationCandidate
            : null,
      })
    : null;

/*
 * Issue #506 / Sentinel #507 finding 1: Engine 8 refuses any candidateId it
 * has ever ordered (engine8DuplicateState candidateAlreadyOrdered). Under V2
 * the id is therefore one per alarm VISIT: zone + visit start (the carried
 * lifecycle start), stable within the visit, new on every revisit. The open
 * trade's zone keeps the trade's own candidateId while the trade is open.
 */
const locationAlarmV2OpenTradeOnSelectedZone =
  locationAlarmV2Active &&
  locationAlarmV2?.selectionRule === "OPEN_STRATEGY1_TRADE_ZONE_KEPT";

const locationAlarmV2CandidateId =
  !locationAlarmV2Active
    ? null
    : locationAlarmV2OpenTradeOnSelectedZone &&
      locationAlarmV2?.openTradeZone?.candidateId
    ? locationAlarmV2.openTradeZone.candidateId
    : stableHash("E26C", [
        normalizedSymbol,
        normalizedStrategyId,
        zoneId,
        "LOCATION_ALARM_V2_VISIT",
        locationAlarmV2CandidateActive ? "ACTIVE" : "INACTIVE",
        candidateLifecycleStartTime,
      ]);

const candidateId =
  locationAlarmV2CandidateId ||
  strategyIdentity?.candidateId ||
  stableHash("E26C", [
    normalizedSymbol,
    normalizedStrategyId,
    zoneId,
    directionBias,
    setupType,
  ]);

const baseActive =
  activeRestoredPromotedContact ||
  promotedObservationSupersession
    ? true
    : strategy1Eligible && previousChildPreservable
    ? true
    : selectedZone.distancePoints <=
      safeMonitoringRange;

const active =
  locationAlarmV2Active
    ? locationAlarmV2CandidateActive
    : nearZoneSelected
    ? true
    : baseActive;

/*
 * Issue #503: near-zone band contact emits the same wake-up state as price
 * inside the zone, when the handoff direction matches the approach (a
 * preserved child of the other direction keeps its own status).
 */
const nearZoneWake =
  nearZoneSelected &&
  directionBias === nearZoneContact?.direction;

const status =
  locationAlarmV2Active
    ? (
        locationAlarmV2?.selectedZoneAlarm
          ? "INSIDE_LOCATION"
          : active
          ? "OBSERVING_ZONE_REACTION"
          : "LOCATION_DETECTED"
      )
    : nearZoneWake
    ? "INSIDE_LOCATION"
    : !active
    ? "LOCATION_DETECTED"
    : directionBias === "NEUTRAL"
    ? (
        promotedObservation ||
        activeRestoredPromotedContact ||
        promotedObservationSupersession
      )
      ? "OBSERVING_PROMOTED_ZONE"
      : "OBSERVING_ZONE_REACTION"
    : selectedZone.distancePoints === 0
    ? "INSIDE_LOCATION"
    : selectedZone.distancePoints <=
      safeActivationRange
    ? "APPROACHING_LOCATION"
    : "LOCATION_DETECTED";

const boundaries =
  directionBias === "LONG"
    ? longBoundaries
    : directionBias === "SHORT"
    ? shortBoundaries
    : {
        triggerLevel: null,
        acceptanceBoundary: null,
        reclaimBoundary: null,
        rejectionBoundary: null,
        locationInvalidationBoundary: null,
      };

const selectedZoneIsActiveTravelTarget =
  strategy1Eligible === true &&
  engine22StructuralTravelCarry === true &&
  ["LONG", "SHORT"].includes(directionBias);

const targetSelectedZone =
  selectedZoneIsActiveTravelTarget
    ? selectedZone
    : strategy1Eligible && directionBias === "LONG"
    ? selectLongTargetZone({
        negotiatedZones: approvedNegotiatedZones,
        entryZone: selectedZone,
      })
    : strategy1Eligible && directionBias === "SHORT"
    ? selectShortTargetZone({
        negotiatedZones: approvedNegotiatedZones,
        entryZone: selectedZone,
      })
    : null;

const entryZone =
  provisionalEntryZone;

const targetZone =
  targetSelectedZone
    ? buildEngine26TradeZoneView(
        targetSelectedZone,
        {
          zoneId: buildCanonicalZoneId(
            normalizedSymbol,
            targetSelectedZone
          ),
        }
      )
    : null;

const strategyFacts =
  directionBias === "LONG"
    ? longFacts
    : directionBias === "SHORT"
    ? shortFacts
    : {
        direction: "NEUTRAL",
        sweepFacts:
          longFacts?.sweepFacts || null,
        lowerWickFacts:
          longFacts?.lowerWickFacts || null,
        reclaimFacts:
          longFacts?.reclaimFacts || null,
        postReclaimFacts:
          longFacts?.postReclaimFacts || null,
        rejectionFacts:
          shortFacts?.rejectionFacts || null,
        upperWickFacts:
          shortFacts?.upperWickFacts || null,
        failedAcceptanceFacts:
          shortFacts?.failedAcceptanceFacts || null,
        failedReclaimFacts:
          shortFacts?.failedReclaimFacts || null,
        postRejectionFacts:
          shortFacts?.postRejectionFacts || null,
        lifecycleFacts: {
          setupDeveloping:
            longFacts?.lifecycleFacts
              ?.setupDeveloping === true ||
            shortFacts?.lifecycleFacts
              ?.setupDeveloping === true,
          reactionEvaluationFactsReady:
            false,
        },
        invalidationFacts: {
          boundary: null,
          direction: "NEUTRAL",
          intrabarInvalidationBreachObserved:
            false,
          completedCloseInvalidationConfirmed:
            false,
          invalidationTime: null,
          invalidationClose: null,
        },
        warnings: [
          ...(longFacts?.warnings || []),
          ...(shortFacts?.warnings || []),
        ],
      };

  const locationEventMemoryKey =
    strategy1Eligible
      ? buildStrategy1MemoryKey({
          laneId: "minute",
          symbol: normalizedSymbol,
          strategyId: normalizedStrategyId,
          zoneId,
        })
      : null;

  const selectedZoneMemoryRecord =
    locationEventMemoryKey
      ? strategy1MemoryRead.store?.records?.[
          locationEventMemoryKey
        ] || null
      : null;

  const priorPersistedLocationEvent =
    selectedZoneMemoryRecord?.locationEvent || null;

  const locationEventLifecycleStartTime =
    selectedZoneMemoryRecord?.currentCandidateId === candidateId
      ? selectedZoneMemoryRecord
          ?.candidateLifecycleStartTime ||
        candidateLifecycleStartTime
      : continuityLocationCandidate?.candidateId === candidateId
      ? continuityLocationCandidate
          ?.candidateLifecycleStartTime ||
        candidateLifecycleStartTime
      : candidateLifecycleStartTime;

  const locationEvent =
    strategy1Eligible
      ? buildStrategy1LocationEvent({
          identity: {
            candidateId,
            zoneId,
            laneId: "minute",
            strategyId: normalizedStrategyId,
            symbol: normalizedSymbol,
            candidateIdentityVersion:
              strategyIdentity
                ?.candidateIdentityVersion || null,
          },
          entryZone,
          bars10m,
          strategy1Facts:
            directionBias === "LONG"
              ? longFacts
              : directionBias === "SHORT"
              ? shortFacts
              : shortFacts || longFacts,
          priorLocationEvent:
            priorPersistedLocationEvent,
          referenceCandidates: allZones,
          lifecycleStartTime:
            locationEventLifecycleStartTime,
          snapshotTime,
          tickSize,
        })
      : null;

  const invalidated =
    strategyFacts?.invalidationFacts
      ?.completedCloseInvalidationConfirmed === true;

  const candidateActive = active && !invalidated;
  const candidateStatus = invalidated ? "INVALIDATED" : status;

  let zoneMemorySummary = null;
  let memoryWarnings = [];

  if (strategy1Eligible) {
    const memoryRead = strategy1MemoryRead;

    const memoryKey = buildStrategy1MemoryKey({
      laneId: "minute",
      symbol: normalizedSymbol,
      strategyId: normalizedStrategyId,
      zoneId,
    });

    const memoryCandidate = {
      laneId: "minute",
      symbol: normalizedSymbol,
      strategyId: normalizedStrategyId,
      zoneId,
      logicalZoneKey:
        selectedLogicalZoneKey,
      candidateId,
      directionBias,
      setupClass:
        strategyIdentity?.setupClass || null,
      setupGrade:
        strategyIdentity?.setupGrade || null,
      identitySetupKey:
        strategyIdentity?.identitySetupKey || null,
      candidateIdentityVersion:
        strategyIdentity?.candidateIdentityVersion || null,
      identityAdoptedFromLegacy:
        strategyIdentity?.identityAdoptedFromLegacy === true,
      identityAdoptedFromPreviousV2:
        strategyIdentity?.identityAdoptedFromPreviousV2 === true,
      legacyCandidateId:
        strategyIdentity?.legacyCandidateId || null,
      entryZone,
      targetZone,
      locationEvent,
      candidateLifecycleStartTime,
      directionResolvedAt,
      direction: directionBias,
      directionState,
      directionalResolved:
        ["LONG", "SHORT"].includes(directionBias),
      contactState,
      chainArmed,
      expectedReversalDirection,
      expectedParticipationDirection:
        promotedContactLifecycle
          ? expectedReversalDirection
          : null,
      priorCandidateId:
        promotedContactLifecycle
          ? (
              promotedObservationSupersession
                ? continuityLocationCandidate?.candidateId
                : continuityLocationCandidate?.priorCandidateId ??
                  promotionSourceCandidate?.candidateId
            ) ?? null
          : null,
      priorZoneId:
        promotedContactLifecycle
          ? (
              promotedObservationSupersession
                ? continuityLocationCandidate?.zoneId
                : continuityLocationCandidate?.priorZoneId ??
                  promotionSourceCandidate?.zoneId
            ) ?? null
          : null,
      priorRotationDirection,
      priorRotationCompletionState,
      priorRotationFullyComplete,
      remainingRunnerExpected,
      completionBoundary,
      completedTargetZoneId,
      completedTargetZone,
      promotionReason:
        promotedContactLifecycle
          ? promotedObservationReason
          : null,
      promotedFromTargetCompletion:
        promotedContactLifecycle,
      targetZoneEntryTouched:
        previousReleaseState?.targetZoneEntryTouched === true ||
        promotedContactLifecycle,
      targetMidlineReached:
        previousReleaseState?.targetMidlineReached === true ||
        promotedContactLifecycle,
      targetZoneEntryTouchedAt:
        freshTargetMidlineContact
          ? snapshotTime
          : continuityLocationCandidate?.targetZoneEntryTouchedAt ?? null,
      targetMidlineReachedAt:
        freshTargetMidlineContact
          ? snapshotTime
          : continuityLocationCandidate?.targetMidlineReachedAt ?? null,
      promotionTime:
        freshTargetMidlineContact
          ? snapshotTime
          : continuityLocationCandidate?.promotionTime ?? null,
      profitObjectiveReachedAt:
        freshTargetMidlineContact
          ? snapshotTime
          : continuityLocationCandidate?.profitObjectiveReachedAt ?? null,
    };

    const currentLifecycleUpdate = {
      lifecycleStatus:
        invalidated
          ? "INVALIDATED"
          : promotedContactLifecycle
          ? "PROMOTED_NEUTRAL_OBSERVATION"
          : previousReleaseState
              .targetApproachCompletionWatch
          ? "TARGET_APPROACH_COMPLETION_WATCH"
          : "ACTIVE",

      releaseReason:
        invalidated
          ? "COMPLETED_CLOSE_INVALIDATION"
          : null,

      maximumFavorableExcursionPoints:
        previousReleaseState.favorableExcursion ?? null,

      targetApproachAt:
        previousReleaseState
          .targetApproachCompletionWatch
          ? snapshotTime
          : null,

      objectiveCompletedAt:
        previousReleaseState.objectiveCompleted
          ? snapshotTime
          : null,

      contactState,
      chainArmed,
      directionBias,
      directionState,
      directionalResolved:
        ["LONG", "SHORT"].includes(directionBias),
      expectedReversalDirection,
      expectedParticipationDirection:
        promotedContactLifecycle
          ? expectedReversalDirection
          : null,
      targetZoneEntryTouched:
        previousReleaseState?.targetZoneEntryTouched === true ||
        promotedContactLifecycle,
      targetMidlineReached:
        previousReleaseState?.targetMidlineReached === true ||
        promotedContactLifecycle,
      priorRotationCompletionState,
      priorRotationFullyComplete,
      remainingRunnerExpected,
      completionBoundary,
      completedTargetZoneId,
      completedTargetZone,
      priorCandidateId:
        promotedContactLifecycle
          ? (
              promotedObservationSupersession
                ? continuityLocationCandidate?.candidateId
                : continuityLocationCandidate?.priorCandidateId ??
                  promotionSourceCandidate?.candidateId
            ) ?? null
          : null,
      priorZoneId:
        promotedContactLifecycle
          ? (
              promotedObservationSupersession
                ? continuityLocationCandidate?.zoneId
                : continuityLocationCandidate?.priorZoneId ??
                  promotionSourceCandidate?.zoneId
            ) ?? null
          : null,
      priorRotationDirection,
      promotionReason:
        promotedContactLifecycle
          ? promotedObservationReason
          : null,
      promotedFromTargetCompletion:
        promotedContactLifecycle,
      targetZoneEntryTouchedAt:
        freshTargetMidlineContact
          ? snapshotTime
          : continuityLocationCandidate?.targetZoneEntryTouchedAt ?? null,
      targetMidlineReachedAt:
        freshTargetMidlineContact
          ? snapshotTime
          : continuityLocationCandidate?.targetMidlineReachedAt ?? null,
      promotionTime:
        freshTargetMidlineContact
          ? snapshotTime
          : continuityLocationCandidate?.promotionTime ?? null,
      profitObjectiveReachedAt:
        freshTargetMidlineContact
          ? snapshotTime
          : continuityLocationCandidate?.profitObjectiveReachedAt ?? null,
    };

    const memoryStoreForUpdate =
      promotedContactLifecycle &&
      memoryRead.store?.records?.[memoryKey]
        ? {
            ...memoryRead.store,
            records: {
              ...memoryRead.store.records,
              [memoryKey]: {
                ...memoryRead.store.records[memoryKey],
                direction: "NEUTRAL",
                directionBias: "NEUTRAL",
                directionalResolved: false,
                directionState,
                expectedDirection: null,
                expectedReactionDirection:
                  expectedReversalDirection,
                expectedReversalDirection,
                expectedParticipationDirection:
                  expectedReversalDirection,
                expectedReactions:
                  expectedReversalDirection
                    ? expectedReactionsForDirection(
                        expectedReversalDirection
                      )
                    : [],
                reactionExpected:
                  Boolean(
                    expectedReversalDirection
                  ),
              },
            },
          }
        : memoryRead.store;

    let memoryUpdate = updateNegotiatedZoneMemory({
      store: memoryStoreForUpdate,
      memoryKey,
      candidate: memoryCandidate,
      facts: strategyFacts,
      snapshotTime,
      lifecycleUpdate: currentLifecycleUpdate,
    });

    const priorZoneId =
      promotionSourceCandidate?.zoneId ??
      continuityLocationCandidate?.zoneId ??
      null;

    if (
      priorZoneId &&
      priorZoneId !== zoneId &&
      promotionReleaseState.released === true &&
      promotionReleaseState.releaseReason
    ) {
      const priorMemoryKey = buildStrategy1MemoryKey({
        laneId: "minute",
        symbol: normalizedSymbol,
        strategyId: normalizedStrategyId,
        zoneId: priorZoneId,
      });

      memoryUpdate = {
        ...memoryUpdate,
        store: retirePriorMemoryRecord({
          store: memoryUpdate.store,
          priorMemoryKey,
          retiredAt: snapshotTime,
          retirementReason:
            promotionReleaseState.releaseReason,
        }),
      };
    }

    if (
      promotedObservationSupersession === true &&
      continuityLocationCandidate?.zoneId &&
      continuityLocationCandidate.zoneId !== zoneId
    ) {
      const supersededMemoryKey =
        buildStrategy1MemoryKey({
          laneId: "minute",
          symbol: normalizedSymbol,
          strategyId: normalizedStrategyId,
          zoneId:
            continuityLocationCandidate.zoneId,
        });

      memoryUpdate = {
        ...memoryUpdate,
        store: retirePriorMemoryRecord({
          store: memoryUpdate.store,
          priorMemoryKey:
            supersededMemoryKey,
          retiredAt: snapshotTime,
          retirementReason:
            "EXPLICIT_LIFECYCLE_PROMOTION",
        }),
      };
    }

    if (persistMemory) {
      const memoryWrite = writeNegotiatedZoneMemory({
        filePath: memoryFilePath,
        store: memoryUpdate.store,
        malformedSource: memoryRead.malformed === true,
      });
      memoryWarnings = [
        ...(memoryRead.warnings || []),
        ...(memoryWrite.warnings || []),
      ];
    } else {
      memoryWarnings = memoryRead.warnings || [];
    }

    const record = memoryUpdate.record;
    zoneMemorySummary = {
      memoryKey,
      lifecycleStatus: record.lifecycleStatus,
      candidateFirstSeenAt: record.candidateFirstSeenAt,
      firstInteractionAt: record.firstInteractionAt,
      lastInteractionAt: record.lastInteractionAt,
      lastSeenAt: record.lastSeenAt,
      interactionCount: record.interactionCount,
      originalCandidateId: record.originalCandidateId,
      currentCandidateId: record.currentCandidateId,
      candidateIdentityVersion: record.candidateIdentityVersion,
      identityAdoptedFromLegacy: record.identityAdoptedFromLegacy,
      invalidatedAt: record.invalidatedAt,
      retiredAt: record.retiredAt,
      releaseReason: record.releaseReason ?? null,
      direction: record.direction ?? directionBias,
      setupClass: record.setupClass ?? null,
      targetTouchedAt: record.targetTouchedAt ?? null,
      targetApproachAt: record.targetApproachAt ?? null,
      objectiveCompletedAt: record.objectiveCompletedAt ?? null,
      maximumFavorableExcursionPoints:
        record.maximumFavorableExcursionPoints ?? null,
      candidateLifecycleStartTime:
        record.candidateLifecycleStartTime ?? null,
      directionResolvedAt:
        record.directionResolvedAt ?? null,
      locationEvent:
        record.locationEvent
          ? {
              eventId:
                record.locationEvent.eventId || null,
              currentState:
                record.locationEvent.currentState || null,
              referenceLevel:
                record.locationEvent.referenceLevel ?? null,
              referenceSource:
                record.locationEvent.referenceSource || null,
              invalidated:
                record.locationEvent.invalidated === true,
            }
          : null,
    };
  }

  return {
    active: candidateActive,

    engine:
      "engine26.locationCandidate.v2",

    status: candidateStatus,

    candidateId,
    zoneId,
    logicalZoneKey:
      selectedLogicalZoneKey,

    symbol:
      normalizedSymbol,

    strategyId:
      normalizedStrategyId,

    timeframe:
      normalizedTimeframe,

    currentPrice:
      roundToTick(
        normalizedPrice,
        tickSize
      ),

    snapshotTime,

    directionBias,
    preferredDirection:
      directionBias,
    directionState,
    directionResolvedAt,
    candidateLifecycleStartTime,

    contactState,
    freshTargetMidlineContact,
    restoredPromotedContact:
      activeRestoredPromotedContact,
    chainArmed,
    expectedReversalDirection,
    expectedDirection: null,
    expectedReactionDirection:
      promotedContactLifecycle
        ? expectedReversalDirection
        : null,
    expectedParticipationDirection:
      promotedContactLifecycle
        ? expectedReversalDirection
        : null,
    expectedReactions:
      promotedContactLifecycle &&
      expectedReversalDirection
        ? expectedReactionsForDirection(
            expectedReversalDirection
          )
        : [],
    reactionExpected:
      promotedContactLifecycle &&
      Boolean(expectedReversalDirection),
    priorRotationDirection,
    priorRotationCompletionState,
    currentObservationDirection,
    targetApproachCompletionWatch:
      promotedContactLifecycle !== true &&
      historicalPartialProfitTaking === true,

    targetZoneEntryTouched:
      historicalTargetZoneEntryTouched === true ||
      promotedContactLifecycle,

    targetMidlineReached:
      historicalTargetMidlineReached === true ||
      promotedContactLifecycle,
    priorRotationFullyComplete,
    remainingRunnerExpected,
    completionBoundary,
    completedTargetZoneId,
    completedTargetZone,
    ema20RunnerEnabled: false,
    shortConfirmed: false,
    directionalResolved:
      ["LONG", "SHORT"].includes(directionBias),
    automaticDirectionFlip: false,

    parentCandidateId:
      promotedContactLifecycle
        ? promotionSourceCandidate?.candidateId ?? null
        : null,
    parentZoneId:
      promotedContactLifecycle
        ? promotionSourceCandidate?.zoneId ?? null
        : null,
    priorCandidateId:
      promotedContactLifecycle
        ? promotionSourceCandidate?.candidateId ?? null
        : null,
    priorZoneId:
      promotedContactLifecycle
        ? promotionSourceCandidate?.zoneId ?? null
        : null,
    promotionReason:
      promotedContactLifecycle
        ? promotedObservationReason
        : null,
    promotedFromTargetContact:
      false,
    promotedFromTargetCompletion:
      promotedContactLifecycle,
    targetZoneEntryTouchedAt:
      historicalTargetZoneEntryTouched === true ||
      promotedContactLifecycle
        ? (
            historicalTargetZoneEntryTouchedAt ||
            historicalTargetApproachAt ||
            snapshotTime
          )
        : null,
    targetMidlineReachedAt:
      promotedContactLifecycle
        ? (
            continuityLocationCandidate
              ?.targetMidlineReachedAt ||
            snapshotTime
          )
        : null,
    promotionTime:
      promotedContactLifecycle
        ? (
            continuityLocationCandidate
              ?.promotionTime ||
            snapshotTime
          )
        : null,
    profitObjectiveReachedAt:
      promotedContactLifecycle
        ? (
            continuityLocationCandidate
              ?.profitObjectiveReachedAt ||
            snapshotTime
          )
        : null,
    priorRotationFullyComplete,
    remainingRunnerExpected,
    completionBoundary,
    completedTargetZoneId,
    completedTargetZone,
    ema20RunnerEnabled: false,

    directionalEvidence:
      locationAlarmV2Active
        ? {
            ...resolvedDirectionalEvidence,
            direction: "NEUTRAL",
            preferredDirection: "NEUTRAL",
            directionState,
            evidenceSufficient: false,
            reasonCodes: [
              ...stripDirectionalReasonCodes(resolvedDirectionalEvidence?.reasonCodes),
              "ENGINE26_LOCATION_ALARM_V2_NO_DIRECTION",
              "ENGINE3_DECIDES_DIRECTION",
            ],
          }
        : promotedContactLifecycle
        ? {
            ...resolvedDirectionalEvidence,
            direction: "NEUTRAL",
            preferredDirection: "NEUTRAL",
            directionState,
            evidenceSufficient: false,
            contactState: "NEGOTIATED_LINE_CONTACT",
            chainArmed: true,
            expectedDirection: null,
            expectedReactionDirection:
              expectedReversalDirection,
            expectedReversalDirection,
            expectedParticipationDirection:
              expectedReversalDirection,
            expectedReactions:
              expectedReversalDirection
                ? expectedReactionsForDirection(
                    expectedReversalDirection
                  )
                : [],
            reactionExpected:
              Boolean(expectedReversalDirection),
            reasonCodes: [
              ...(resolvedDirectionalEvidence?.reasonCodes || []),
              "ENGINE26_NEGOTIATED_LINE_CONTACT",
              "ENGINE26_FULL_TARGET_COMPLETION",
              "ENGINE26_CHAIN_ARMED",
              "ENGINE26_PROMOTED_ZONE_NEUTRAL_RESET",
              "ENGINE26_NO_AUTOMATIC_DIRECTION_FLIP",
            ],
          }
        : resolvedDirectionalEvidence,
    ema10Posture:
      resolvedEma10Posture,

    // Additive aliases for downstream consumers.
    // Engine 26A remains the tactical candidate-direction owner.
    direction: directionBias,
    tradeDirectionBias: directionBias,
    directionSource:
      locationAlarmV2Active
        ? "ENGINE26_LOCATION_ALARM_V2_NO_DIRECTION"
        : nearZoneDirectionApplied
        ? "ENGINE26_NEAR_ZONE_V1_APPROACH"
        : promotedContactLifecycle
        ? "NEGOTIATED_MIDPOINT_NEUTRAL_RESET"
        : engine22StructuralTravelCarry
        ? "ENGINE22_EXPLICIT_STRUCTURAL_TRAVEL_CONTEXT"
        : preservedDirection !== "NEUTRAL"
        ? "ENGINE26_PRESERVED_DIRECTIONAL_CHILD"
        : "ENGINE26_LOCAL_DIRECTIONAL_EVIDENCE",

    engine22StructuralTravelCarry:
      engine22StructuralTravelCarry === true,

    setupType,

    laneId: "minute",

    setupClass:
      strategyIdentity?.setupClass || null,
    setupGrade:
      strategyIdentity?.setupGrade || null,
    identitySetupKey:
      strategyIdentity?.identitySetupKey || null,
    candidateIdentityVersion:
      strategyIdentity?.candidateIdentityVersion || null,
    identityAdoptedFromLegacy:
      strategyIdentity?.identityAdoptedFromLegacy === true,
    legacyCandidateId:
      strategyIdentity?.legacyCandidateId || null,

    strategyEligibility: {
      setupClass: STRATEGY1_SETUP_CLASS,
      eligible: strategy1Eligible,
      reasonCodes: strategy1Eligible
        ? ["SELECTED_LOCATION_APPROVED_NEGOTIATED_ZONE"]
        : ["SELECTED_LOCATION_NOT_APPROVED_NEGOTIATED_ZONE"],
    },

    entryZone,
    entryZoneLow: entryZone?.low ?? null,
    entryZoneHigh: entryZone?.high ?? null,
    entryZoneMidline: entryZone?.midline ?? null,

approvedNegotiatedZoneInventory:
  approvedNegotiatedZones.map((zone) =>
    buildEngine26TradeZoneView(
      zone,
      {
        zoneId: buildCanonicalZoneId(
          normalizedSymbol,
          zone
        ),
      }
    )
  ),
    targetZone,
    targetZoneStatus: targetZone
      ? "TARGET_ZONE_AVAILABLE"
      : "TARGET_ZONE_UNAVAILABLE",
    targetZoneReasonCodes: targetZone
      ? [
          selectedZoneIsActiveTravelTarget
            ? "ENGINE22_STRUCTURAL_TRAVEL_SELECTED_NEGOTIATED_ZONE_IS_ACTIVE_TARGET"
            : directionBias === "SHORT"
            ? "NEXT_NEGOTIATED_ZONE_BELOW_ENTRY_SELECTED"
            : "NEXT_NEGOTIATED_ZONE_ABOVE_ENTRY_SELECTED",
        ]
      : [
          directionBias === "SHORT"
            ? "NEXT_NEGOTIATED_ZONE_BELOW_ENTRY_UNAVAILABLE"
            : "NEXT_NEGOTIATED_ZONE_ABOVE_ENTRY_UNAVAILABLE",
        ],

    sweepFacts: strategyFacts?.sweepFacts || null,
    lowerWickFacts: strategyFacts?.lowerWickFacts || null,
    reclaimFacts: strategyFacts?.reclaimFacts || null,
    postReclaimFacts: strategyFacts?.postReclaimFacts || null,
    rejectionFacts: strategyFacts?.rejectionFacts || null,
    upperWickFacts: strategyFacts?.upperWickFacts || null,
    failedAcceptanceFacts:
      strategyFacts?.failedAcceptanceFacts || null,
    failedReclaimFacts:
      strategyFacts?.failedReclaimFacts || null,
    postRejectionFacts:
      strategyFacts?.postRejectionFacts || null,
    lifecycleFacts: strategyFacts?.lifecycleFacts || null,
    invalidationFacts: strategyFacts?.invalidationFacts || null,
    zoneMemorySummary,
    locationEvent,
    invalidatedAt:
      invalidated
        ? strategyFacts?.invalidationFacts?.invalidationTime || snapshotTime
        : null,

location:
  buildEngine26LocationView(
    selectedZone
  ),

    ...boundaries,

    directionalBoundaries: {
      LONG: longBoundaries,
      SHORT: shortBoundaries,
    },

    promotedObservationLocation:
      (
        promotedObservation ||
        promotedObservationSupersession
      )
        ? {
            active: true,
            status:
              "OBSERVING_PROMOTED_ZONE",
            direction: "NEUTRAL",
            priorCandidateId:
              promotionSourceCandidate
                ?.candidateId ?? null,
            priorZoneId:
              promotionSourceCandidate
                ?.zoneId ?? null,
            parentCandidateId:
              promotionSourceCandidate
                ?.candidateId ?? null,
            parentZoneId:
              promotionSourceCandidate
                ?.zoneId ?? null,
            priorRotationDirection,
            priorRotationCompletionState,
            promotionReason:
              promotionReleaseState
                .releaseReason ?? null,
            promotedFromTargetContact: false,
            promotedFromTargetCompletion:
              promotedContactLifecycle,
            priorRotationFullyComplete,
            remainingRunnerExpected,
            completionBoundary,
            completedTargetZoneId,
            completedTargetZone,
            contactState,
            chainArmed,
            expectedDirection: null,
            expectedReactionDirection:
              expectedReversalDirection,
            expectedReversalDirection,
            expectedParticipationDirection:
              expectedReversalDirection,
            expectedReactions:
              expectedReversalDirection
                ? expectedReactionsForDirection(
                    expectedReversalDirection
                  )
                : [],
            reactionExpected:
              Boolean(expectedReversalDirection),
            releaseReason:
              promotionReleaseState
                .releaseReason ?? null,
          }
        : null,

    expectedReactions:
      promotedContactLifecycle
        ? expectedReversalDirection
          ? expectedReactionsForDirection(
              expectedReversalDirection
            )
          : []
        : directionBias === "NEUTRAL"
        ? []
        : expectedReactionsForDirection(
            directionBias
          ),

    activationRangePoints:
      safeActivationRange,

    monitoringRangePoints:
      safeMonitoringRange,

    childPreservation: {
      preservedBeforeRanking:
        previousChildPreservable,
      promotedObservationSuperseded:
        promotedObservationSupersession,
      supersessionContactSource:
        promotedObservationSupersession
          ? supersedingNegotiatedZoneContactEvidence
              ?.source ?? null
          : null,
      supersessionContactAt:
        promotedObservationSupersession
          ? supersedingNegotiatedZoneContactEvidence
              ?.touchedAt ?? null
          : null,
      supersessionContactBar:
        promotedObservationSupersession
          ? supersedingNegotiatedZoneContactEvidence
              ?.bar ?? null
          : null,
      supersededCandidateId:
        promotedObservationSupersession
          ? continuityLocationCandidate
              ?.candidateId ?? null
          : null,
      supersededZoneId:
        promotedObservationSupersession
          ? continuityLocationCandidate
              ?.zoneId ?? null
          : null,
      newActiveCandidateId:
        promotedObservationSupersession
          ? candidateId
          : null,
      newActiveZoneId:
        promotedObservationSupersession
          ? zoneId
          : null,
      recoveredFromMemory:
        recoveredMemoryChild != null,
      priorZoneId:
        continuityLocationCandidate?.zoneId || null,
      releaseReason:
        previousReleaseState.releaseReason || null,
      targetApproachCompletionWatch:
        previousReleaseState
          .targetApproachCompletionWatch === true,
      objectiveCompleted:
        previousReleaseState.objectiveCompleted === true,
      targetReached:
        previousReleaseState.targetReached === true,
      targetZoneEntryTouched:
        previousReleaseState
          .targetZoneEntryTouched === true,
      targetMidlineReached:
        previousReleaseState
          .targetMidlineReached === true,
      priorRotationCompletionState:
        previousReleaseState
          .priorRotationCompletionState ?? null,
      priorRotationFullyComplete:
        previousReleaseState
          .priorRotationFullyComplete === true,
      remainingRunnerExpected:
        previousReleaseState
          .remainingRunnerExpected ?? null,
      completionBoundary:
        previousReleaseState
          .completionBoundary ?? null,
      nextRankedAlternativeZoneId:
        rankedStrategy1Zone &&
        rankedStrategy1Zone !== selectedZone
          ? buildCanonicalZoneId(
              normalizedSymbol,
              rankedStrategy1Zone
            )
          : null,
    },

    structuralContext: {
      currentLifecycleKey:
        engine22WaveStrategy
          ?.currentLifecycleState
          ?.key ?? null,

      waveOpportunitySetupType:
        engine22WaveStrategy
          ?.waveOpportunity
          ?.setupType ?? null,

      minorStage:
        engine22WaveStrategy
          ?.degreeStates
          ?.minor
          ?.stage ?? null,

      minuteStage:
        engine22WaveStrategy
          ?.degreeStates
          ?.minute
          ?.stage ?? null,

      subminuteStage:
        engine22WaveStrategy
          ?.degreeStates
          ?.subminute
          ?.stage ?? null,
      engine22MinuteTravelContext: {
        available:
          engine22MinuteTravelContext
            ?.available === true,

        sourcePath:
          engine22MinuteTravelContext
            ?.sourcePath ?? null,

        active:
          engine22MinuteTravelContext
            ?.active === true,

        currentWave:
          engine22MinuteTravelContext
            ?.currentWave ?? null,

        currentInternalWave:
          engine22MinuteTravelContext
            ?.currentInternalWave ?? null,

        nextExpectedInternalWave:
          engine22MinuteTravelContext
            ?.nextExpectedInternalWave ?? null,

        direction:
          engine22MinuteTravelContext
            ?.direction ?? "NEUTRAL",

        downstreamTravelDirection:
          engine22MinuteTravelContext
            ?.downstreamTravelDirection ??
          "NEUTRAL",

        directionalContextValidForEngine26:
          engine22MinuteTravelContext
            ?.directionalContextValidForEngine26 === true,

        engine26TravelContextRole:
          engine22MinuteTravelContext
            ?.engine26TravelContextRole ?? null,

        engine26CarryAllowed:
          engine22MinuteTravelContext
            ?.engine26CarryAllowed === true,

        validForCarry:
          engine22MinuteTravelContext
            ?.validForCarry === true,

        carryBootstrapApplied:
          engine22TravelCarryBootstrap === true,

        structuralTravelCarryActive:
          engine22StructuralTravelCarry === true,

        selectedZoneIsActiveTravelTarget:
          selectedZoneIsActiveTravelTarget === true,

        activeLegState:
          engine22MinuteTravelContext
            ?.activeLegState ?? null,

        cWaveState:
          engine22MinuteTravelContext
            ?.cWaveState ?? null,

        activeCompletionZone:
          engine22MinuteTravelContext
            ?.activeCompletionZone ?? null,

        activeDestinations:
          engine22MinuteTravelContext
            ?.activeDestinations ?? null,

        nextLeg:
          engine22MinuteTravelContext
            ?.nextLeg ?? null,

        nextLegLevels:
          engine22MinuteTravelContext
            ?.nextLegLevels ?? null,

        followingLeg:
          engine22MinuteTravelContext
            ?.followingLeg ?? null,

        invalidationLevel:
          engine22MinuteTravelContext
            ?.invalidationLevel ?? null,

        invalidationBreached:
          engine22MinuteTravelContext
            ?.invalidationBreached === true,

        engine26CarryReleaseRules:
          engine22MinuteTravelContext
            ?.engine26CarryReleaseRules || [],
      },
    },

    sourceRefs: [
      selectedZone.sourcePath,
      engine22MinuteTravelContext?.sourcePath ||
        "engine22WaveStrategy.degreeStates",

      engine25Context
        ? "engine25Context"
        : null,
    ].filter(Boolean),

    candidateAlternatives:
      allZones
        .filter(
          (zone) =>
            zone !== selectedZone
        )
        .slice(0, 4)
        .map((zone) => ({
          source:
            zone.source,

          sourcePath:
            zone.sourcePath,

          type:
            zone.type,

          timeframe:
            zone.timeframe,

          lo:
            zone.lo,

          hi:
            zone.hi,

          mid:
            zone.mid,

          relation:
            zone.relation,

          distancePoints:
            zone.distancePoints,

          selectionScore:
            zone.selectionScore,
        })),

    reasonCodes: [
      "ENGINE26A_LOCATION_DISCOVERY_COMPLETE",
      "REACTION_INDEPENDENT_LOCATION_SELECTION",

      manualImbalanceInventory?.ok === true
        ? "ENGINE26A_MANUAL_IMBALANCE_INVENTORY_AVAILABLE"
        : "ENGINE26A_MANUAL_IMBALANCE_INVENTORY_UNAVAILABLE",

      authorizationEligibleZones.length > 0
        ? "ENGINE26A_IN_RANGE_ELIGIBILITY_APPLIED_BEFORE_RANKING"
        : "ENGINE26A_NO_IN_RANGE_LOCATION_DISTANT_FALLBACK",

      `ENGINE26A_SOURCE_${selectedZone.source}`,

      `ENGINE26A_STATUS_${status}`,

      directionBias === "NEUTRAL"
        ? "ENGINE26A_DIRECTION_BIAS_NEUTRAL"
        : `ENGINE26A_DIRECTION_${directionBias}`,

      ...(
        locationAlarmV2Active
          ? stripDirectionalReasonCodes(resolvedDirectionalEvidence?.reasonCodes)
          : resolvedDirectionalEvidence?.reasonCodes || []
      ),

      candidateActive
        ? "ENGINE26A_CANDIDATE_WITHIN_MONITORING_RANGE"
        : invalidated
        ? "ENGINE26A_CANDIDATE_INVALIDATED_BY_COMPLETED_CLOSE"
        : "ENGINE26A_CANDIDATE_OUTSIDE_MONITORING_RANGE",

      ...(strategyIdentity?.reasonCodes || []),
      strategy1Eligible
        ? "ENGINE26_STRATEGY1_CLASSIFICATION_ATTACHED"
        : "ENGINE26_STRATEGY1_NOT_ELIGIBLE",

      strategy1Eligible
        ? `ENGINE26_STRATEGY1_TACTICAL_DIRECTION_${directionBias}`
        : null,

      strategy1Eligible &&
      engine22StructuralTravelCarry
        ? `ENGINE22_EXPLICIT_STRUCTURAL_TRAVEL_CONTRACT_USED_AS_${directionBias}`
        : strategy1Eligible
        ? "ENGINE22_INTERNAL_LEG_DIRECTION_NOT_USED_WITHOUT_EXPLICIT_TRAVEL_CONTRACT"
        : null,

      engine22TravelCarryBootstrap
        ? "ENGINE26_ENGINE22_STRUCTURAL_TRAVEL_CARRY_BOOTSTRAPPED"
        : null,

      selectedZoneIsActiveTravelTarget
        ? "ENGINE26_SELECTED_NEGOTIATED_ZONE_IS_ACTIVE_TRAVEL_TARGET"
        : null,

      recoveredPromotedContactChild
        ? "ENGINE26_STRATEGY1_PROMOTED_CONTACT_RECOVERED_FROM_MEMORY"
        : null,

      recoveredMemoryChild
        ? "ENGINE26_STRATEGY1_DIRECTIONAL_CHILD_RECOVERED_FROM_MEMORY"
        : null,

      historicalMidpointCompletion
        ? "ENGINE26_STRATEGY1_UNRECORDED_MIDPOINT_COMPLETION_RECONCILED"
        : null,

      previousChildPreservable
        ? "ENGINE26_STRATEGY1_ACTIVE_CHILD_PRESERVED_BEFORE_RANKING"
        : null,

      previousChildPreservable
        ? "ENGINE26_STRATEGY1_ESTABLISHED_CHILD_BYPASSED_DISCOVERY_RANGE"
        : null,

      preserveTripIdentityAcrossPriceBasisChange
        ? "ENGINE26_STRATEGY1_TRIP_IDENTITY_PRESERVED_ACROSS_PRICE_BASIS_CHANGE"
        : null,

      previousReleaseState.targetApproachCompletionWatch
        ? "ENGINE26_STRATEGY1_TARGET_APPROACH_COMPLETION_WATCH"
        : null,

      promotedContactLifecycle
        ? "ENGINE26_NEGOTIATED_LINE_CONTACT"
        : null,
      freshTargetMidlineContact
        ? "ENGINE26_FULL_TARGET_COMPLETION"
        : null,
      activeRestoredPromotedContact
        ? "ENGINE26_PROMOTED_CONTACT_RESTORED_FROM_MEMORY"
        : null,

      promotedObservationSupersession
        ? "ENGINE26_STRATEGY1_PROMOTED_OBSERVATION_SUPERSEDED"
        : null,

      promotedObservationSupersession
        ? "ENGINE26_STRATEGY1_NEW_APPROVED_NEGOTIATED_ZONE_CONTACT"
        : null,

      promotedObservationSupersession &&
      supersedingNegotiatedZoneContactEvidence
        ?.source ===
          "CURRENT_PRICE_INSIDE_NEGOTIATED_ZONE"
        ? "ENGINE26_STRATEGY1_SUPERSESSION_FROM_LIVE_ZONE_CONTACT"
        : null,

      promotedObservationSupersession &&
      supersedingNegotiatedZoneContactEvidence
        ?.source ===
          "TEN_MINUTE_BAR_TOUCHED_NEGOTIATED_ZONE"
        ? "ENGINE26_STRATEGY1_SUPERSESSION_FROM_10M_ZONE_CONTACT"
        : null,

      promotedObservationSupersession
        ? "ENGINE26_STRATEGY1_NEW_PROMOTED_IDENTITY_CREATED"
        : null,
      promotedContactLifecycle
        ? "ENGINE26_CHAIN_ARMED"
        : null,
      promotedContactLifecycle
        ? "ENGINE26_PROMOTED_ZONE_NEUTRAL_RESET"
        : null,
      promotedContactLifecycle
        ? "ENGINE26_NO_AUTOMATIC_DIRECTION_FLIP"
        : null,
    ],

    warnings: [
      ...(directionBias === "NEUTRAL"
        ? ["ENGINE26A_DIRECTION_BIAS_NOT_RESOLVED"]
        : []),
      ...(strategyFacts?.warnings || []),
      ...memoryWarnings,
    ],

    noPermissionCreated: true,
    noExecution: true,

    // Issue #503: present only when ENGINE26_NEAR_ZONE_V1 is on.
    ...(nearZoneV1Active
      ? buildNearZoneV1Fields({
          nearZoneResolution,
          nearZoneContact,
          nearZoneSelected: nearZoneWake,
          nearZoneDirectionApplied,
          nearZoneSupersedesContinuity,
          nearZoneBlockedByOpenTrade:
            nearZoneBlockedByOpenTrade ||
            nearZoneOpenTradeOnSelectedZone,
          selectionRule:
            absoluteMidpointTargetZone
              ? "EXISTING_MIDPOINT_COMPLETION"
              : promotedObservationSupersession
              ? "EXISTING_PROMOTED_CONTACT_SUPERSESSION"
              : previousChildPreservable
              ? "EXISTING_PRESERVED_CHILD"
              : nearZoneContactZone && !nearZoneBlockedByOpenTrade
              ? "NEAR_ZONE_BAND_CONTACT"
              : insideNegotiatedZoneContact
              ? "EXISTING_RANKING_PRICE_INSIDE"
              : nearZoneTravelZone
              ? "NEAREST_ZONE_IN_CONFIRMED_SWING_DIRECTION"
              : nearZoneHeldPreviousZone
              ? "HELD_PREVIOUS_ZONE_SWING_NOT_CONFIRMED"
              : "EXISTING_RANKING",
          supersededZoneId:
            nearZoneSupersedesContinuity
              ? continuityLocationCandidate?.zoneId ?? null
              : null,
          selectedZone,
          currentPrice: normalizedPrice,
          previousZoneId:
            previousLocationCandidate?.zoneId ?? null,
          zoneId,
        })
      : {}),

    // Issue #506: present only when ENGINE26_LOCATION_ALARM_V2 is on.
    ...(locationAlarmV2Active
      ? buildLocationAlarmV2Fields({
          locationAlarmV2,
          zoneId,
          supersededNearZoneV1: nearZoneV1Enabled === true,
        })
      : {}),
  };
}

/*
 * Issue #506: the alarm output consumers read when the flag is on: the zone
 * list, atZone, nearestAbove / nearestBelow, openTradeZone, and no direction.
 */
// Issue #506: V2 publishes no direction, not even in reason codes.
function stripDirectionalReasonCodes(codes) {
  return (Array.isArray(codes) ? codes : []).filter(
    (code) => !/(^|_)(LONG|SHORT)(_|$)/.test(String(code))
  );
}

function buildLocationAlarmV2Fields({
  locationAlarmV2,
  zoneId,
  supersededNearZoneV1,
}) {
  const alarm = locationAlarmV2 || {};
  const selected =
    (alarm.zones || []).find((z) => z.zoneId === zoneId) || null;
  // eslint-disable-next-line no-unused-vars
  const { selectedZoneRef, ...publicAlarm } = alarm;
  return {
    nearZone: selected?.alarm === "NEAR_ZONE",
    bandPoints: selected?.bandPoints ?? null,
    distanceToEdgePoints: selected?.distanceToEdgePoints ?? null,
    locationAlarm: {
      ...publicAlarm,
      supersededNearZoneV1: supersededNearZoneV1 === true,
    },
  };
}

function buildNearZoneV1Fields({
  nearZoneResolution,
  nearZoneContact,
  nearZoneSelected,
  nearZoneDirectionApplied,
  nearZoneSupersedesContinuity,
  nearZoneBlockedByOpenTrade,
  selectionRule,
  supersededZoneId,
  selectedZone,
  currentPrice,
  previousZoneId,
  zoneId,
}) {
  const geometry = nearZoneGeometry(selectedZone);
  const price = toFiniteNumber(currentPrice);
  const selectedDistance =
    geometry && price !== null
      ? price > geometry.hi
        ? round2(price - geometry.hi)
        : price < geometry.lo
        ? round2(geometry.lo - price)
        : 0
      : null;

  const nearZone = nearZoneSelected === true;

  return {
    nearZone,
    bandPoints: nearZone
      ? nearZoneContact.bandPoints
      : geometry?.bandPoints ?? null,
    distanceToEdgePoints: nearZone
      ? nearZoneContact.distanceToEdgePoints
      : selectedDistance,
    nearZoneV1: {
      version: ENGINE26_NEAR_ZONE_V1_VERSION,
      enabled: true,
      pctOfWidth: nearZoneResolution?.pctOfWidth ?? null,
      nearZone,
      contactZoneId: nearZoneContact?.zoneId ?? null,
      approachSide: nearZoneContact?.approachSide ?? null,
      approachDirection: nearZoneContact?.direction ?? null,
      bandEdge: nearZoneContact?.bandEdge ?? null,
      directionApplied: nearZoneDirectionApplied === true,
      supersededContinuity: nearZoneSupersedesContinuity === true,
      supersededZoneId: supersededZoneId ?? null,
      previousZoneId: previousZoneId ?? null,
      zoneChanged:
        Boolean(previousZoneId) && previousZoneId !== zoneId,
      blockedByOpenTrade: nearZoneBlockedByOpenTrade === true,
      selectionRule: selectionRule ?? null,
      swingDirection: nearZoneResolution?.swingDirection ?? null,
      swingConfirmed: nearZoneResolution?.swingConfirmed === true,
      approachZone: nearZoneResolution?.approachZone ?? null,
      completedBarsUsed: nearZoneResolution?.completedBarsUsed ?? 0,
      lastCompletedBarCloseTimeMs:
        nearZoneResolution?.lastCompletedBarCloseTimeMs ?? null,
      reasonCodes: nearZoneResolution?.reasonCodes || [],
      stopsAndTargetsUseRealZoneLines: true,
    },
  };
}

export function buildEngine26AWaitingContract({
  symbol = null,
  strategyId = null,
  timeframe = null,
  currentPrice = null,
  snapshotTime = new Date().toISOString(),
  reasonCode = "ENGINE26A_WAITING",
  warnings = [],
} = {}) {
  const engine26LocationCandidate = makeWaitingCandidate({
    symbol,
    strategyId,
    timeframe,
    currentPrice,
    snapshotTime,
    reasonCode,
  });

  Object.assign(engine26LocationCandidate, {
    laneId: "minute",
    setupClass: null,
    setupGrade: null,
    identitySetupKey: null,
    candidateIdentityVersion: null,
    identityAdoptedFromLegacy: false,
    legacyCandidateId: null,
    strategyEligibility: {
      setupClass: STRATEGY1_SETUP_CLASS,
      eligible: false,
      reasonCodes: [reasonCode],
    },
    entryZone: null,
    entryZoneLow: null,
    entryZoneHigh: null,
    entryZoneMidline: null,
    approvedNegotiatedZoneInventory: [],
    targetZone: null,
    targetZoneStatus: "TARGET_ZONE_UNAVAILABLE",
    targetZoneReasonCodes: [reasonCode],
    sweepFacts: null,
    lowerWickFacts: null,
    reclaimFacts: null,
    postReclaimFacts: null,
    rejectionFacts: null,
    upperWickFacts: null,
    failedAcceptanceFacts: null,
    failedReclaimFacts: null,
    postRejectionFacts: null,
    lifecycleFacts: null,
    invalidationFacts: null,
    zoneMemorySummary: null,
    invalidatedAt: null,
    warnings: [...warnings],
  });

  const engine26ReactionHandoff = buildWaitingHandoff(
    engine26LocationCandidate,
    reasonCode
  );

  const engine26GeometryHandoff = {
    active: false,
    engine: "engine26.geometryHandoff.v1",
    laneId: "minute",
    strategyId,
    candidateId: null,
    zoneId: null,
    setupClass: null,
    setupGrade: null,
    identitySetupKey: null,
    candidateIdentityVersion: null,
    entryZone: null,
    targetZone: null,
    locationInvalidationBoundary: null,
    snapshotTime,
    noPermissionCreated: true,
    noExecution: true,
    reasonCodes: [reasonCode],
  };

return {
  engine26GeneralLocation: null,
  engine26LocationCandidate,
  engine26ReactionHandoff,
  engine26GeometryHandoff,
};
}

export function buildEngine26ReactionHandoff({
  locationCandidate,
  snapshotTime = new Date().toISOString(),
} = {}) {
  const candidate =
    locationCandidate;

  if (
    !candidate ||
    candidate.candidateId == null ||
    candidate.zoneId == null
  ) {
    return buildWaitingHandoff(
      candidate,
      "NO_ENGINE26_LOCATION_CANDIDATE"
    );
  }

  const distancePoints =
    toFiniteNumber(
      candidate
        ?.location
        ?.distancePoints
    );

  const activationRangePoints =
    toFiniteNumber(
      candidate
        ?.activationRangePoints
    );

  const candidateActive =
    candidate.active === true;

  const withinActivationRange =
    candidateActive &&
    distancePoints !== null &&
    activationRangePoints !== null &&
    distancePoints <=
      activationRangePoints;

  const direction = normalizeDirection(
    candidate?.directionBias ??
    candidate?.direction
  );

  const contactArmed =
    candidate?.contactState ===
      "NEGOTIATED_LINE_CONTACT" &&
    candidate?.chainArmed === true;

  const longFactsReady =
    direction === "LONG" &&
    candidate?.sweepFacts?.intrabarSweepObserved === true &&
    candidate?.reclaimFacts?.completedReclaimObserved === true &&
    candidate?.postReclaimFacts?.completedHoldObserved === true;

  const shortFactsReady =
    direction === "SHORT" &&
    (
      candidate?.rejectionFacts
        ?.completedRejectionObserved === true ||
      candidate?.failedAcceptanceFacts
        ?.completedFailedAcceptanceObserved === true ||
      candidate?.failedReclaimFacts
        ?.failedReclaimObserved === true
    ) &&
    candidate?.postRejectionFacts?.completedHoldObserved === true;

  const directionalFactsReady =
    longFactsReady || shortFactsReady;

  /*
   * Engine 26 no longer turns Engine 3 / Engine 4 observation on and off.
   *
   * The observer pipeline stays active continuously. Candidate evaluation
   * authorization is a separate context-valid contract.
   *
   * A valid active Strategy 1 candidate remains authorized even after price
   * leaves activation range. This is required so:
   *
   * SHORT -> BELOW_ZONE can still publish LOST_LEVEL / FAILED_RECLAIM.
   * LONG  -> ABOVE_ZONE can still publish BREAKOUT_HOLDING / RECLAIMED_LEVEL.
   *
   * Activation range and directionalFactsReady remain diagnostics only.
   */
  const lifecycleStatus =
    String(
      candidate?.zoneMemorySummary
        ?.lifecycleStatus ||
      candidate?.status ||
      ""
    )
      .trim()
      .toUpperCase();

  const terminalLifecycle =
    candidate?.invalidationFacts
      ?.completedCloseInvalidationConfirmed === true ||
    candidate?.invalidatedAt != null ||
    lifecycleStatus === "INVALIDATED" ||
    lifecycleStatus === "RETIRED" ||
    lifecycleStatus === "EXPIRED" ||
    lifecycleStatus === "CANCELLED" ||
    lifecycleStatus === "COMPLETED";

  const candidateIdentityValid =
    candidate?.candidateId != null &&
    candidate?.zoneId != null &&
    candidate?.laneId === "minute" &&
    candidate?.strategyId != null;

  const strategyContextValid =
    candidate?.strategyEligibility
      ?.eligible === true;

  const evaluationContextValid =
    candidateIdentityValid &&
    strategyContextValid &&
    candidateActive &&
    terminalLifecycle !== true;

  const evaluationAuthorized =
    evaluationContextValid;

  const status =
    terminalLifecycle
      ? "OBSERVING_TERMINAL_CANDIDATE"
      : evaluationAuthorized &&
        contactArmed
      ? "NEUTRAL_CONTACT_WATCH"
      : evaluationAuthorized &&
        ["LONG", "SHORT"].includes(direction)
      ? "ACTIVE_DIRECTIONAL_EVALUATION"
      : evaluationAuthorized
      ? "OBSERVING_ACTIVE_CANDIDATE"
      : candidateIdentityValid
      ? "OBSERVING_INACTIVE_CANDIDATE_CONTEXT"
      : "OBSERVING_WITHOUT_LOCATION_CONTEXT";

  return {
    /*
     * Observer availability is continuous.
     * Permission/qualification is still controlled downstream.
     */
    active: evaluationContextValid,
    armed: evaluationContextValid,
    observerActive: true,
    evaluationContextValid,
    chainArmed:
      candidate?.chainArmed === true,

    engine:
      "engine26.reactionHandoff.v1",

    status,

    candidateId:
      candidate.candidateId,

    zoneId:
      candidate.zoneId,

    laneId:
      candidate.laneId ??
      "minute",

    symbol:
      candidate.symbol,

    strategyId:
      candidate.strategyId,

    timeframe:
      candidate.timeframe,

    snapshotTime:
      candidate.snapshotTime ||
      snapshotTime,

    tradeDirectionBias:
      candidate.directionBias,

    direction:
      candidate.directionBias,

    preferredDirection:
      candidate.preferredDirection ??
      candidate.directionBias,

    contactState:
      candidate.contactState ?? null,
    expectedReversalDirection:
      candidate.expectedReversalDirection ?? null,
    priorCandidateId:
      candidate.priorCandidateId ?? null,
    priorZoneId:
      candidate.priorZoneId ?? null,
    priorRotationDirection:
      candidate.priorRotationDirection ?? null,
    priorRotationCompletionState:
      candidate.priorRotationCompletionState ?? null,
    priorRotationFullyComplete:
      candidate.priorRotationFullyComplete === true,
    remainingRunnerExpected:
      candidate.remainingRunnerExpected ?? null,
    completionBoundary:
      candidate.completionBoundary ?? null,
    completedTargetZoneId:
      candidate.completedTargetZoneId ?? null,
    completedTargetZone:
      candidate.completedTargetZone ?? null,
    promotionReason:
      candidate.promotionReason ?? null,
    promotedFromTargetCompletion:
      candidate.promotedFromTargetCompletion === true,
    directionalResolved:
      candidate.directionalResolved === true,
    reactionConfirmed: false,
    automaticDirectionFlip: false,

    directionState:
      candidate.directionState ??
      "OBSERVING_ZONE_REACTION",

    directionResolvedAt:
      candidate.directionResolvedAt ?? null,

    candidateLifecycleStartTime:
      candidate.candidateLifecycleStartTime ?? null,

    directionalEvidence:
      candidate.directionalEvidence ?? null,

    ema10Posture:
      candidate.ema10Posture ?? null,

    expectedDirection:
      contactArmed ? null : candidate.directionBias,

    expectedReactionDirection:
      contactArmed
        ? candidate?.expectedReversalDirection ??
          null
        : candidate.directionBias,

    expectedParticipationDirection:
      contactArmed
        ? candidate?.expectedReversalDirection ??
          null
        : candidate?.expectedParticipationDirection ??
          candidate.directionBias,

    reactionExpected:
      contactArmed
        ? Boolean(
            candidate?.expectedReversalDirection
          )
        : directionalFactsReady,

    setupType:
      candidate.setupType,

    setupClass: candidate.setupClass ?? null,
    setupGrade: candidate.setupGrade ?? null,
    identitySetupKey: candidate.identitySetupKey ?? null,
    candidateIdentityVersion:
      candidate.candidateIdentityVersion ?? null,
    entryZone: candidate.entryZone ?? null,
    targetZone: candidate.targetZone ?? null,
    sweepFacts: candidate.sweepFacts ?? null,
    lowerWickFacts: candidate.lowerWickFacts ?? null,
    reclaimFacts: candidate.reclaimFacts ?? null,
    postReclaimFacts: candidate.postReclaimFacts ?? null,
    rejectionFacts: candidate.rejectionFacts ?? null,
    upperWickFacts: candidate.upperWickFacts ?? null,
    failedAcceptanceFacts:
      candidate.failedAcceptanceFacts ?? null,
    failedReclaimFacts:
      candidate.failedReclaimFacts ?? null,
    postRejectionFacts:
      candidate.postRejectionFacts ?? null,
    lifecycleFacts: candidate.lifecycleFacts ?? null,
    invalidationFacts: candidate.invalidationFacts ?? null,
    zoneMemorySummary: candidate.zoneMemorySummary ?? null,
    locationEvent: candidate.locationEvent ?? null,
    locationEventContext:
      buildLocationEventContext(
        candidate.locationEvent
      ),

    expectedReactions:
      candidate.expectedReactions || [],

zone:
  candidate.location
    ? buildEngine26LocationView(
        candidate.location
      )
    : null, 
    triggerLevel:
      candidate.triggerLevel,

    acceptanceBoundary:
      candidate.acceptanceBoundary,

    reclaimBoundary:
      candidate.reclaimBoundary,

    locationInvalidationBoundary:
      candidate
        .locationInvalidationBoundary,

    activationRangePoints:
      candidate.activationRangePoints,

    withinActivationRange,
    directionalFactsReady,
    candidateActive,
    candidateIdentityValid,
    strategyContextValid,
    terminalLifecycle,

    authorizeEngine3Evaluation:
      evaluationAuthorized,

    sourceRefs:
      candidate.sourceRefs || [],

    reasonCodes: [
      "ENGINE26_REACTION_OBSERVER_ALWAYS_ACTIVE",

      evaluationAuthorized
        ? "ENGINE26_REACTION_CONTEXT_AUTHORIZED"
        : "ENGINE26_REACTION_CONTEXT_NOT_AUTHORIZED",

      evaluationAuthorized &&
      !withinActivationRange
        ? "ENGINE26_DIRECTIONAL_EVALUATION_PRESERVED_OUTSIDE_ACTIVATION_RANGE"
        : null,

      contactArmed
        ? "ENGINE26_PROMOTED_CONTACT_NEUTRAL_HANDOFF"
        : null,

      terminalLifecycle
        ? "ENGINE26_TERMINAL_LIFECYCLE_CONTEXT_NOT_AUTHORIZED"
        : null,

      !candidateActive
        ? "ENGINE26_CANDIDATE_NOT_ACTIVE_CONTEXT_NOT_AUTHORIZED"
        : null,

      !strategyContextValid
        ? "ENGINE26_STRATEGY1_CONTEXT_NOT_ELIGIBLE"
        : null,

      "ENGINE26A_EXPECTATION_ONLY",

      "ENGINE3_MUST_PUBLISH_OBSERVED_REACTION",
    ].filter(Boolean),

    noPermissionCreated: true,
    noExecution: true,

    // Issue #503: present only when the candidate carries near-zone V1 fields
    // (flag ENGINE26_NEAR_ZONE_V1 on).
    ...(candidate?.nearZoneV1
      ? {
          nearZone: candidate.nearZone === true,
          bandPoints: candidate.bandPoints ?? null,
          distanceToEdgePoints:
            candidate.distanceToEdgePoints ?? null,
        }
      : {}),

    // Issue #506: present only when the candidate carries the location alarm
    // (flag ENGINE26_LOCATION_ALARM_V2 on). Engine 3 decides direction.
    ...(candidate?.locationAlarm
      ? {
          nearZone: candidate.nearZone === true,
          bandPoints: candidate.bandPoints ?? null,
          distanceToEdgePoints:
            candidate.distanceToEdgePoints ?? null,
          locationAlarm: {
            version: candidate.locationAlarm.version ?? null,
            state: candidate.locationAlarm.state ?? null,
            atZone: candidate.locationAlarm.atZone ?? null,
            alarms: candidate.locationAlarm.alarms ?? [],
            nearestAbove: candidate.locationAlarm.nearestAbove ?? null,
            nearestBelow: candidate.locationAlarm.nearestBelow ?? null,
            openTradeZone: candidate.locationAlarm.openTradeZone ?? null,
            // One candidateId per alarm visit (Engine 8 duplicate guard).
            visitStartedAt: candidate.candidateLifecycleStartTime ?? null,
            direction: null,
            directionAuthority: "ENGINE3",
          },
        }
      : {}),
  };
}

export function buildEngine26A(
  input = {}
) {
  const generalParentCandidate =
    buildEngine26LocationCandidate({
      ...input,
      selectionPurpose:
        "GENERAL_PARENT",

      // General context must not update Strategy 1 child memory.
      persistMemory: false,
    });

  const engine26GeneralLocation =
    generalParentCandidate?.location
      ? {
          active:
            generalParentCandidate.active === true,

          engine:
            "engine26.generalLocation.v1",

          symbol:
            generalParentCandidate.symbol ?? null,

          strategyId:
            generalParentCandidate.strategyId ?? null,

          timeframe:
            generalParentCandidate.timeframe ?? null,

          status:
            generalParentCandidate.status ?? null,

          currentPrice:
            generalParentCandidate.currentPrice ?? null,

          directionBias:
            generalParentCandidate.directionBias ?? null,

          location: {
            ...generalParentCandidate.location,
          },

          reasonCodes: [
            "ENGINE26A_GENERAL_PARENT_LOCATION",
            ...(Array.isArray(
              generalParentCandidate.reasonCodes
            )
              ? generalParentCandidate.reasonCodes
              : []),
          ],

          noPermissionCreated: true,
          noExecution: true,
        }
      : null;

  const engine26LocationCandidate =
    buildEngine26LocationCandidate({
      ...input,
      selectionPurpose:
        "STRATEGY1_CHILD",
    });

  const engine26ReactionHandoff =
    buildEngine26ReactionHandoff({
      locationCandidate:
        engine26LocationCandidate,

      snapshotTime:
        input.snapshotTime,
    });

  const geometryContactArmed =
    engine26LocationCandidate?.active === true &&
    engine26LocationCandidate?.contactState ===
      "NEGOTIATED_LINE_CONTACT" &&
    engine26LocationCandidate?.chainArmed === true;

  const engine26GeometryHandoff = {
    active:
      geometryContactArmed ||
      (
        engine26LocationCandidate?.active === true &&
        engine26LocationCandidate?.strategyEligibility?.eligible === true &&
        ["LONG", "SHORT"].includes(
          engine26LocationCandidate?.directionBias
        )
      ),
    armed:
      geometryContactArmed ||
      ["LONG", "SHORT"].includes(
        engine26LocationCandidate?.directionBias
      ),
    engine: "engine26.geometryHandoff.v1",
    laneId: "minute",
    symbol: engine26LocationCandidate?.symbol ?? null,
    strategyId: engine26LocationCandidate?.strategyId ?? null,
    candidateId: engine26LocationCandidate?.candidateId ?? null,
    zoneId: engine26LocationCandidate?.zoneId ?? null,
    direction:
      engine26LocationCandidate?.directionBias ?? null,
    directionState:
      engine26LocationCandidate?.directionState ?? null,
    contactState:
      engine26LocationCandidate?.contactState ?? null,
    chainArmed:
      engine26LocationCandidate?.chainArmed === true,
    expectedDirection: null,
    expectedReactionDirection:
      engine26LocationCandidate
        ?.expectedReactionDirection ?? null,
    expectedReversalDirection:
      engine26LocationCandidate
        ?.expectedReversalDirection ?? null,
    expectedParticipationDirection:
      engine26LocationCandidate
        ?.expectedParticipationDirection ?? null,
    expectedReactions:
      engine26LocationCandidate
        ?.expectedReactions || [],
    reactionExpected:
      engine26LocationCandidate
        ?.reactionExpected === true,
    priorCandidateId:
      engine26LocationCandidate?.priorCandidateId ?? null,
    priorZoneId:
      engine26LocationCandidate?.priorZoneId ?? null,
    priorRotationDirection:
      engine26LocationCandidate
        ?.priorRotationDirection ?? null,
    priorRotationCompletionState:
      engine26LocationCandidate
        ?.priorRotationCompletionState ?? null,
    priorRotationFullyComplete:
      engine26LocationCandidate
        ?.priorRotationFullyComplete === true,
    remainingRunnerExpected:
      engine26LocationCandidate
        ?.remainingRunnerExpected ?? null,
    completionBoundary:
      engine26LocationCandidate
        ?.completionBoundary ?? null,
    completedTargetZoneId:
      engine26LocationCandidate
        ?.completedTargetZoneId ?? null,
    completedTargetZone:
      engine26LocationCandidate
        ?.completedTargetZone ?? null,
    promotionReason:
      engine26LocationCandidate
        ?.promotionReason ?? null,
    promotedFromTargetCompletion:
      engine26LocationCandidate
        ?.promotedFromTargetCompletion === true,
    directionalResolved:
      engine26LocationCandidate?.directionalResolved === true,
    geometryReady: false,
    geometryFeasible: false,
    status:
      engine26LocationCandidate?.contactState ===
        "NEGOTIATED_LINE_CONTACT"
        ? "WAITING_FOR_DIRECTIONAL_RESOLUTION"
        : null,
    directionResolvedAt:
      engine26LocationCandidate?.directionResolvedAt ?? null,
    candidateLifecycleStartTime:
      engine26LocationCandidate
        ?.candidateLifecycleStartTime ?? null,
    directionalEvidence:
      engine26LocationCandidate?.directionalEvidence ?? null,
    ema10Posture:
      engine26LocationCandidate?.ema10Posture ?? null,
    setupClass: engine26LocationCandidate?.setupClass ?? null,
    setupGrade: engine26LocationCandidate?.setupGrade ?? null,
    identitySetupKey:
      engine26LocationCandidate?.identitySetupKey ?? null,
    candidateIdentityVersion:
      engine26LocationCandidate?.candidateIdentityVersion ?? null,
    entryZone:
      engine26LocationCandidate?.entryZone ?? null,

    approvedNegotiatedZoneInventory:
      engine26LocationCandidate
        ?.approvedNegotiatedZoneInventory ?? [],

    targetZone:
      engine26LocationCandidate?.targetZone ?? null,
    sweepFacts: engine26LocationCandidate?.sweepFacts ?? null,
    reclaimFacts: engine26LocationCandidate?.reclaimFacts ?? null,
    rejectionFacts: engine26LocationCandidate?.rejectionFacts ?? null,
    failedAcceptanceFacts:
      engine26LocationCandidate?.failedAcceptanceFacts ?? null,
    failedReclaimFacts:
      engine26LocationCandidate?.failedReclaimFacts ?? null,
    lifecycleFacts: engine26LocationCandidate?.lifecycleFacts ?? null,
    locationInvalidationBoundary:
      engine26LocationCandidate?.locationInvalidationBoundary ?? null,
    snapshotTime: engine26LocationCandidate?.snapshotTime ?? null,
    noPermissionCreated: true,
    noExecution: true,
    reasonCodes:
      engine26LocationCandidate?.contactState ===
        "NEGOTIATED_LINE_CONTACT"
        ? [
            "ENGINE26_STRATEGY1_GEOMETRY_HANDOFF_AVAILABLE",
            "ENGINE26_NEGOTIATED_LINE_CONTACT",
            "ENGINE26_CHAIN_ARMED",
            "WAITING_FOR_DIRECTIONAL_RESOLUTION",
            "NO_AUTOMATIC_SHORT",
          ]
        : engine26LocationCandidate?.strategyEligibility?.eligible === true
        ? ["ENGINE26_STRATEGY1_GEOMETRY_HANDOFF_AVAILABLE"]
        : ["ENGINE26_STRATEGY1_GEOMETRY_HANDOFF_UNAVAILABLE"],
  };

  return {
    engine26GeneralLocation,
    engine26LocationCandidate,
    engine26ReactionHandoff,
    engine26GeometryHandoff,
  };
}

export default buildEngine26A;
