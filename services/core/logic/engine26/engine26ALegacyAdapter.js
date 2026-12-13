// services/core/logic/engine26/engine26ALegacyAdapter.js
//
// Thin compatibility adapter: engine26.location.v3 -> the four objects the
// current pipeline reads from buildEngine26A() (engine26GeneralLocation,
// engine26LocationCandidate, engine26ReactionHandoff, engine26GeometryHandoff).
// TEMPORARY, until consumers read engine26.location.v3 directly.
//
// It recreates old field NAMES only. It never recreates old intelligence:
//  - direction fields are NEUTRAL / null (Engine 3 owns direction)
//  - no target zone, no completion boundary, no trip / favourite-zone memory
//  - directional fact blocks are null (same as the legacy waiting contract,
//    which every consumer already handles)
// Engine 26B still receives the zone inventory and picks its own target after
// Engine 6 locks a direction; that is 26B's job, not 26A's.
//
// Legacy fields that need ONE zone (candidateId, zoneId, entryZone):
//   open PAPER trade zone > the only active zone > the real zone whose visit
//   clearly started first. If several zones started on the same bar the
//   legacy fields stay UNRESOLVED (fail closed: inactive, no candidate, reason
//   ENGINE26A_COMPAT_OVERLAP_UNRESOLVED). Never a synthetic zone. The v3 object
//   still reports every active zone. Owner decides overlaps.

import { buildEngine26AWaitingContract } from "./buildEngine26LocationCandidate.js";
import { readEngine26ManualImbalanceZones } from "./readManualImbalanceZones.js";
import { resolveEngine26ALocation, normalizeOwnerZones, isEngine26VisitContinuityV2Enabled } from "./engine26ALocation.js";
import { readEngine26VisitStore, writeEngine26VisitStore, pickPreviousLocation } from "./engine26VisitStore.js";
import { isEngine26MidlineZonesEnabled } from "./zoneGeometry.js";

const SETUP_CLASS = "NEGOTIATED_ZONE_ROTATION";
const IDENTITY_VERSION = "engine26.strategy1.v2"; // Engine 6 requires this exact value
const LANE_ID = "minute";

// The v2-compatible alarm block Engine 3 v7 location.js reads (it accepts any
// version starting with "engine26.locationAlarm.v2").
const ALARM_BLOCK_VERSION = "engine26.locationAlarm.v2+engine26.location.v3";
const toAlarmState = (s) =>
  s === "IN_ZONE" || s === "IN_TRADE_ZONE"
    ? "AT_ZONE"
    : s === "IN_BUFFER" || s === "WICK_TOUCH" || s === "IN_READ_BAND" || s === "HELD_LAST_10M_BAR_IN_READ_BAND"
    ? "NEAR_ZONE"
    : "NONE";

// Midline geometry fields (ENGINE26_MIDLINE_ZONES). Engines 3/4 read these and
// Engine 6's in-zone check follows them. They never reach 26B: targets and the
// stop stay on the DRAWN edges with the switch on or off (owner Dec 7 16:44).
const geometryOf = (z) =>
  z && z.tradeZone
    ? {
        midline: z.midline ?? z.mid ?? null,
        tradeZone: z.tradeZone,
        readBand: z.readBand ?? null,
        nextZoneUp: z.nextZoneUp ?? null,
        nextZoneDown: z.nextZoneDown ?? null,
      }
    : {};

function legacyZone(z, extra = {}) {
  if (!z) return null;
  return {
    id: z.id,
    zoneId: z.id,
    upstreamId: Array.isArray(z.upstreamIds) ? z.upstreamIds[0] ?? null : null,
    logicalZoneKey: z.logicalKey ?? null,
    source: "ENGINE26_MANUAL_NEGOTIATED",
    type: "NEGOTIATED",
    timeframe: "10m",
    low: z.lo,
    high: z.hi,
    midline: z.mid,
    lo: z.lo,
    hi: z.hi,
    mid: z.mid,
    priceSource: "es-smz-manual-zones.txt",
    ...extra,
  };
}

const alarmZoneView = (z) =>
  z
    ? {
        zoneId: z.id,
        low: z.lo,
        high: z.hi,
        midline: z.mid,
        bandPoints: z.bufferPts,
        source: z.state ?? null,
        ...geometryOf(z),
        ...(z.midline != null ? { midline: z.midline } : {}),
      }
    : null;

function pickCompatZone(loc) {
  const reasonCodes = [];
  if (loc.openTradeZone && Number.isFinite(loc.openTradeZone.lo)) {
    reasonCodes.push("ENGINE26A_COMPAT_OPEN_TRADE_ZONE");
    return { zone: loc.openTradeZone, candidateId: loc.openTradeZone.candidateId || loc.visitId, reasonCodes, fromOpenTrade: true };
  }
  return pickActiveZone(loc, reasonCodes);
}

// The zone PRICE is in (never the open trade's zone): what Engine 3 reads.
function pickActiveZone(loc, reasonCodes = []) {
  const zones = Array.isArray(loc.zones) ? loc.zones : [];
  if (!loc.alarm || !zones.length) return null;
  if (zones.length === 1) return { zone: zones[0], candidateId: loc.visitId, reasonCodes };
  const first = zones.filter((z) => z.visitStartedAt === loc.visitStartedAt);
  if (first.length === 1) {
    reasonCodes.push("ENGINE26A_COMPAT_FIRST_STARTED_ZONE_VISIT");
    return { zone: first[0], candidateId: loc.visitId, reasonCodes };
  }
  // Several real zones started on the same bar: no single legacy zone.
  // Never invent geometry. Fail closed: the legacy fields stay unresolved.
  reasonCodes.push("ENGINE26A_COMPAT_OVERLAP_UNRESOLVED");
  return { unresolved: true, zones: first, reasonCodes };
}

/**
 * @param location   engine26.location.v3 (resolveEngine26ALocation)
 * @param inventory  owner zones in normalized v3 form (normalizeOwnerZones) for 26B
 */
export function toLegacyEngine26A({
  location,
  inventory = [],
  symbol = "ES",
  strategyId = "intraday_scalp@10m",
  timeframe = "10m",
  snapshotTime = null,
} = {}) {
  const loc = location || {};
  const pick = pickCompatZone(loc);
  const inventoryLegacy = (Array.isArray(inventory) ? inventory : []).map((z) => legacyZone(z));
  // Engine 3 reads atZone as "the zone price is at". While a PAPER trade is
  // open the legacy candidate keeps the trade's identity (Engines 6/8/9), but
  // the alarm block always shows the zone price is actually in (Dec 7 fix:
  // a 21:34 short kept Engine 3 on 7268-7308 for 3.5 h while price was in
  // 7186-7226). Different zones => Engine 6 blocks new entries anyway.
  const alarmPick = pick?.fromOpenTrade ? pickActiveZone(loc, []) : pick;
  const locationAlarm = {
    version: ALARM_BLOCK_VERSION,
    enabled: true,
    state: alarmPick && !alarmPick.unresolved ? toAlarmState(alarmPick.zone.state ?? loc.state) : "NONE",
    atZone: alarmPick && !alarmPick.unresolved ? alarmZoneView(alarmPick.zone) : null,
    unresolvedOverlap: alarmPick?.unresolved === true,
    alarms: (loc.zones || []).map(alarmZoneView),
    nearestAbove: alarmZoneView(loc.nearestAbove),
    nearestBelow: alarmZoneView(loc.nearestBelow),
    openTradeZone: loc.openTradeZone ?? null,
    visitStartedAt: loc.visitStartedAt ?? null,
    midlineZones: loc.midlineZones === true,
    handoffFrom: loc.handoffFrom ?? null,
    midlineShadow: loc.midlineShadow
      ? {
          alarm: loc.midlineShadow.alarm,
          state: toAlarmState(loc.midlineShadow.state),
          visitId: loc.midlineShadow.visitId,
          visitStartedAt: loc.midlineShadow.visitStartedAt,
          alarms: (loc.midlineShadow.zones || []).map(alarmZoneView),
          nearestAbove: alarmZoneView(loc.midlineShadow.nearestAbove),
          nearestBelow: alarmZoneView(loc.midlineShadow.nearestBelow),
          shadowOnly: true,
        }
      : null,
    direction: null,
    directionAuthority: "ENGINE3",
  };

  if (!pick || pick.unresolved) {
    const waiting = buildEngine26AWaitingContract({
      symbol,
      strategyId,
      timeframe,
      currentPrice: loc.price ?? null,
      snapshotTime,
      reasonCode: pick?.unresolved ? "ENGINE26A_COMPAT_OVERLAP_UNRESOLVED" : "ENGINE26A_V3_LOCATION_ALARM_OFF",
    });
    Object.assign(waiting.engine26LocationCandidate, {
      engine: "engine26.locationCandidate.v3compat",
      approvedNegotiatedZoneInventory: inventoryLegacy,
      locationAlarm,
      engine26LocationV3: loc,
      directionSource: "ENGINE26A_V3_NO_DIRECTION",
    });
    Object.assign(waiting.engine26ReactionHandoff, { locationAlarm, engine26LocationV3: loc });
    waiting.engine26GeometryHandoff.approvedNegotiatedZoneInventory = inventoryLegacy;
    return waiting;
  }

  const z = pick.zone;
  const entryZone = legacyZone(z);
  const startedAt = loc.visitStartedAt ?? snapshotTime;
  const reasonCodes = [
    "ENGINE26A_V3_LOCATION_ALARM_ON",
    `ENGINE26A_V3_STATE_${loc.state}`,
    "ENGINE26A_V3_NO_DIRECTION",
    ...pick.reasonCodes,
    ...(loc.reasonCodes || []),
  ];
  const identity = {
    candidateId: pick.candidateId,
    zoneId: z.id,
    logicalZoneKey: z.logicalKey ?? null,
    symbol,
    strategyId,
    timeframe,
    laneId: LANE_ID,
    setupType: SETUP_CLASS,
    setupClass: SETUP_CLASS,
    setupGrade: "A+++",
    identitySetupKey: SETUP_CLASS,
    candidateIdentityVersion: IDENTITY_VERSION,
  };
  const neutral = {
    directionBias: "NEUTRAL",
    preferredDirection: "NEUTRAL",
    direction: "NEUTRAL",
    tradeDirectionBias: "NEUTRAL",
    directionState: "OBSERVING_ZONE_REACTION",
    directionResolvedAt: null,
    directionalResolved: false,
    expectedReversalDirection: null,
    expectedDirection: null,
    expectedReactionDirection: null,
    expectedParticipationDirection: null,
    directionSource: "ENGINE26A_V3_NO_DIRECTION",
  };
  const nullFacts = {
    directionalEvidence: null,
    ema10Posture: null,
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
  };
  const noTrip = {
    contactState: null,
    chainArmed: false,
    priorCandidateId: null,
    priorZoneId: null,
    priorRotationDirection: null,
    priorRotationCompletionState: null,
    priorRotationFullyComplete: false,
    promotionReason: null,
    promotedFromTargetCompletion: false,
    completionBoundary: null,
    completedTargetZoneId: null,
    completedTargetZone: null,
    targetZone: null,
    targetZoneStatus: "TARGET_ZONE_SELECTED_BY_ENGINE26B_AFTER_ENGINE6",
    locationInvalidationBoundary: null,
    engine3AuthorizationStartedAt: startedAt,
  };

  const engine26LocationCandidate = {
    active: true,
    engine: "engine26.locationCandidate.v3compat",
    status: "INSIDE_LOCATION",
    ...identity,
    currentPrice: loc.price ?? null,
    snapshotTime,
    candidateLifecycleStartTime: startedAt,
    ...neutral,
    ...nullFacts,
    ...noTrip,
    strategyEligibility: { setupClass: SETUP_CLASS, eligible: true, reasonCodes: ["ENGINE26A_V3_OWNER_NEGOTIATED_ZONE"] },
    location: entryZone,
    entryZone,
    entryZoneLow: z.lo,
    entryZoneHigh: z.hi,
    entryZoneMidline: z.mid,
    approvedNegotiatedZoneInventory: inventoryLegacy,
    bandPoints: z.bufferPts ?? null,
    distanceToEdgePoints: z.distancePts ?? 0,
    nearZone: z.state === "IN_BUFFER" || z.state === "WICK_TOUCH" || z.state === "IN_READ_BAND",
    expectedReactions: [],
    locationAlarm,
    engine26LocationV3: loc,
    reasonCodes,
    warnings: [],
    noPermissionCreated: true,
    noExecution: true,
  };

  const engine26ReactionHandoff = {
    active: true,
    armed: true,
    observerActive: true,
    evaluationContextValid: true,
    engine: "engine26.reactionHandoff.v1",
    status: "OBSERVING_ACTIVE_CANDIDATE",
    ...identity,
    snapshotTime,
    currentPrice: loc.price ?? null,
    candidateLifecycleStartTime: startedAt,
    ...neutral,
    expectedDirection: "NEUTRAL",
    expectedReactionDirection: "NEUTRAL",
    expectedParticipationDirection: "NEUTRAL",
    reactionExpected: false,
    reactionConfirmed: false,
    ...nullFacts,
    ...noTrip,
    zone: { ...entryZone },
    entryZone,
    withinActivationRange: true,
    candidateActive: true,
    candidateIdentityValid: true,
    strategyContextValid: true,
    authorizeEngine3Evaluation: true,
    terminalLifecycle: false,
    bandPoints: z.bufferPts ?? null,
    distanceToEdgePoints: z.distancePts ?? 0,
    locationAlarm,
    engine26LocationV3: loc,
    reasonCodes,
    noPermissionCreated: true,
    noExecution: true,
  };

  const engine26GeometryHandoff = {
    active: true,
    engine: "engine26.geometryHandoff.v1",
    ...identity,
    direction: "NEUTRAL",
    directionState: "OBSERVING_ZONE_REACTION",
    candidateLifecycleStartTime: startedAt,
    entryZone,
    targetZone: null,
    locationInvalidationBoundary: null,
    approvedNegotiatedZoneInventory: inventoryLegacy,
    snapshotTime,
    noPermissionCreated: true,
    noExecution: true,
    reasonCodes: ["ENGINE26A_V3_GEOMETRY_INPUT_ZONE_ONLY", "ENGINE26B_PICKS_TARGET_AFTER_ENGINE6"],
  };

  const engine26GeneralLocation = {
    active: true,
    engine: "engine26.generalLocation.v3compat",
    symbol,
    strategyId,
    timeframe,
    status: "INSIDE_LOCATION",
    currentPrice: loc.price ?? null,
    directionBias: "NEUTRAL",
    location: entryZone,
    reasonCodes: ["ENGINE26A_V3_LOCATION_ALARM_ON"],
    noPermissionCreated: true,
    noExecution: true,
  };

  return { engine26GeneralLocation, engine26LocationCandidate, engine26ReactionHandoff, engine26GeometryHandoff };
}

/**
 * Snapshot entry point behind ENGINE26_LOCATION_V3: read owner zones, run the
 * v3 location alarm, return the legacy four objects plus engine26Location (v3).
 * Same return keys as buildEngine26A(), plus engine26Location.
 */
export function buildEngine26AV3({
  symbol = "ES",
  strategyId = "intraday_scalp@10m",
  timeframe = "10m",
  currentPrice = null,
  snapshotTime = new Date().toISOString(),
  bars10m = [],
  openPaperTrades = [],
  previousLocationCandidate = null,
  manualZonesFilePath = undefined,
  env = process.env,
} = {}) {
  const inventory = readEngine26ManualImbalanceZones(
    manualZonesFilePath ? { filePath: manualZonesFilePath } : {}
  );
  const negotiatedZones = Array.isArray(inventory?.negotiatedZones) ? inventory.negotiatedZones : [];
  const midlineZones = isEngine26MidlineZonesEnabled(env);
  const visitContinuityV2 = isEngine26VisitContinuityV2Enabled(env);
  const contract =
    String(env?.ES_CONTRACT_OVERRIDE || "").trim() ||
    inventory?.displayFuturesContractCode ||
    null;
  const engine26Location = resolveEngine26ALocation({
    symbol,
    strategyId,
    negotiatedZones,
    currentPrice,
    contract,
    bars10m,
    snapshotTime,
    openPaperTrades,
    previousLocation: visitContinuityV2
      ? pickPreviousLocation(previousLocationCandidate?.engine26LocationV3 ?? null, readEngine26VisitStore({ symbol, env }))
      : previousLocationCandidate?.engine26LocationV3 ?? null,
    midlineZones,
    visitContinuityV2,
  });
  if (visitContinuityV2 && engine26Location?.heldFromPrevious !== true) {
    writeEngine26VisitStore(engine26Location, { symbol, env });
  }
  if (inventory?.ok === false) {
    engine26Location.reasonCodes.push(...(inventory.reasonCodes || ["ENGINE26A_OWNER_ZONES_UNAVAILABLE"]));
  }
  const legacy = toLegacyEngine26A({
    location: engine26Location,
    inventory: normalizeOwnerZones(negotiatedZones, symbol),
    symbol,
    strategyId,
    timeframe,
    snapshotTime,
  });
  return { ...legacy, engine26Location };
}

export default toLegacyEngine26A;
