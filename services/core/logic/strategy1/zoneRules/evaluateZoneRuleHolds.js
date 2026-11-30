// services/core/logic/strategy1/zoneRules/evaluateZoneRuleHolds.js
//
// Strategy 1 zone rules v1 — Engine 3 / Engine 4 hold counts and the
// Engine 6 zone-rules check (owner-locked Nov 30, 2026, §7 rules 1, 5, 6, 7
// and §2C; issue #444).
//
// "Cycle" = one scheduler snapshot (~3 min). Counts are consecutive cycles in
// the same direction, inside the same zone entry. Nothing here creates
// permission, orders or execution.

import {
  resolveStrategy1ZoneRulesConfig,
  STRATEGY1_ZONE_RULES_VERSION,
} from "./zoneRulesConfig.js";
import { DEFAULT_STOP_BUFFER_PCT } from "../../engine26/strategy1/buildEngine26BTargetStopGeometry.js";

const TICK = 0.25;

function toNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function upper(value) {
  return String(value ?? "").trim().toUpperCase();
}

function dir(value) {
  const d = upper(value);
  return d === "LONG" || d === "SHORT" ? d : null;
}

function round2(value) {
  return value == null ? null : Number(value.toFixed(2));
}

// Engine 3 raw qualification, read the same way Engine 6 reads it.
export function readEngine3ForZoneRules(reaction = null) {
  if (!reaction || typeof reaction !== "object") {
    return { present: false, direction: null, qualified: false };
  }
  const explicit = Object.prototype.hasOwnProperty.call(
    reaction,
    "engine3Strategy1QualifiedForEngine6"
  );
  const qualified = explicit
    ? reaction.engine3Strategy1QualifiedForEngine6 === true
    : reaction.evaluationAuthorized === true &&
      reaction.reactionConfirmed === true &&
      reaction.allowed === true;
  return {
    present: true,
    direction: dir(reaction.direction ?? reaction.tradeDirectionBias),
    qualified,
  };
}

// Engine 4 relative volume: the authorized contract's relativeVolume (10m),
// falling back to the broader 10m relative volume it also publishes.
export function readEngine4ForZoneRules(participation = null) {
  if (!participation || typeof participation !== "object") {
    return {
      present: false,
      direction: null,
      rawDirection: null,
      confirmed: false,
      relativeVolume: null,
      hardBlocked: false,
    };
  }
  const rawDirection = upper(participation.intendedDirection ?? participation.direction) || null;
  return {
    present: true,
    rawDirection,
    // NEUTRAL (or missing) never counts as matching Engine 3.
    direction: dir(rawDirection),
    // Engine 4's own completed-5m read (independent of Engine 3).
    independentDirection: dir(
      participation.participation5mPriceProgressDirection ??
        participation.participation5mCandleDirection
    ),
    confirmed:
      participation.participationConfirmed === true ||
      (participation.confirmed === true && participation.allowed === true),
    relativeVolume: toNum(
      participation.relativeVolume ?? participation.broader10mRelativeVolume
    ),
    hardBlocked:
      participation.hardBlocked === true ||
      participation.completedAdverseParticipation === true,
  };
}

function nextCount({ pass, direction, prior, continuing, isNewCycle }) {
  if (!pass) return 0;
  const priorCount = toNum(prior?.count) ?? 0;
  if (!continuing || prior?.direction !== direction) return 1;
  return isNewCycle ? priorCount + 1 : Math.max(priorCount, 1);
}

export function evaluateStrategy1ZoneRuleHolds({
  config: configOverrides = null,
  nowMs = null,
  zoneEntry = null,
  engine3Reaction = null,
  engine4Participation = null,
  priorState = null,
} = {}) {
  const config = resolveStrategy1ZoneRulesConfig(configOverrides);
  const now = toNum(nowMs);
  const e3 = readEngine3ForZoneRules(engine3Reaction);
  const e4 = readEngine4ForZoneRules(engine4Participation);

  const sameEntry =
    priorState &&
    zoneEntry &&
    priorState.zoneId === zoneEntry.zoneId &&
    toNum(priorState.enteredAtMs) != null &&
    toNum(priorState.enteredAtMs) === toNum(zoneEntry.enteredAtMs);

  const lastCycleMs = toNum(priorState?.lastCycleMs);
  const gapMs = lastCycleMs != null && now != null ? now - lastCycleMs : null;
  const isNewCycle =
    gapMs == null || gapMs >= config.minCycleSpacingSeconds * 1000;
  const gapTooLong =
    gapMs != null && gapMs > config.maxCycleGapMinutes * 60 * 1000;

  const zoneActive = zoneEntry?.engineLookingActive === true;
  const continuing =
    zoneActive &&
    sameEntry &&
    zoneEntry?.resetNow !== true &&
    !gapTooLong;

  const side = zoneEntry?.sideRules || {};
  const sideAllowed = (d) =>
    d === "LONG" ? side.longAllowed === true : d === "SHORT" ? side.shortAllowed === true : false;

  // ---- Engine 3 (rule 5) ---------------------------------------------------
  const e3Blockers = [];
  if (!zoneActive) e3Blockers.push("ZONE_RULES_ENGINE3_OFF_OUTSIDE_ZONE");
  else if (!e3.qualified || !e3.direction) e3Blockers.push("ZONE_RULES_ENGINE3_NO_QUALIFIED_REACTION");
  else if (!sideAllowed(e3.direction)) {
    e3Blockers.push(
      ...(e3.direction === "LONG" ? side.longBlockers || [] : side.shortBlockers || [])
    );
    if (!e3Blockers.length) e3Blockers.push("ZONE_RULES_ENGINE3_SIDE_RULE_NOT_MET");
  }
  const e3Pass = e3Blockers.length === 0;
  const e3Count = nextCount({
    pass: e3Pass,
    direction: e3.direction,
    prior: priorState?.engine3,
    continuing,
    isNewCycle,
  });
  const e3Held = e3Pass && e3Count >= config.holdCycles;
  if (e3Pass && !e3Held) e3Blockers.push("ZONE_RULES_ENGINE3_REACTION_NOT_HELD_2_CYCLES");

  // ---- Engine 4 (rule 6) ---------------------------------------------------
  const independentMode = config.engine4ConfirmationMode === "INDEPENDENT_5M";
  const e4Direction = independentMode ? e4.independentDirection : e4.direction;
  const e4Blockers = [];
  if (!zoneActive) e4Blockers.push("ZONE_RULES_ENGINE4_OFF_OUTSIDE_ZONE");
  else {
    if (!e3Pass) e4Blockers.push("ZONE_RULES_ENGINE4_NO_ENGINE3_DIRECTION_TO_MATCH");
    if (!e4Direction) e4Blockers.push("ZONE_RULES_ENGINE4_DIRECTION_NEUTRAL_OR_MISSING");
    else if (e3.direction && e4Direction !== e3.direction)
      e4Blockers.push("ZONE_RULES_ENGINE4_DIRECTION_MISMATCH");
    if (!independentMode && !e4.confirmed)
      e4Blockers.push("ZONE_RULES_ENGINE4_PARTICIPATION_NOT_CONFIRMED");
    if (e4.hardBlocked) e4Blockers.push("ZONE_RULES_ENGINE4_HARD_BLOCKED");
    if (e4.relativeVolume == null || e4.relativeVolume < config.minRelativeVolume)
      e4Blockers.push("ZONE_RULES_ENGINE4_RELATIVE_VOLUME_BELOW_MIN");
  }
  const e4Pass = e4Blockers.length === 0;
  const e4Count = nextCount({
    pass: e4Pass,
    direction: e4Direction,
    prior: priorState?.engine4,
    continuing,
    isNewCycle,
  });
  const e4Held = e4Pass && e4Count >= config.holdCycles;
  if (e4Pass && !e4Held) e4Blockers.push("ZONE_RULES_ENGINE4_NOT_HELD_2_CYCLES");

  const nextState = {
    version: STRATEGY1_ZONE_RULES_VERSION,
    zoneId: zoneEntry?.zoneId ?? null,
    candidateId: zoneEntry?.candidateId ?? null,
    phase: zoneEntry?.phase ?? "NO_ZONE",
    enteredAtMs: zoneEntry?.enteredAtMs ?? null,
    enteredAtSource: zoneEntry?.enteredAtSource ?? null,
    lowSinceEntry: zoneEntry?.lowSinceEntry ?? null,
    highSinceEntry: zoneEntry?.highSinceEntry ?? null,
    lastCycleMs: isNewCycle ? now : lastCycleMs,
    engine3: { direction: e3Pass ? e3.direction : null, count: e3Count },
    engine4: { direction: e4Pass ? e4Direction : null, count: e4Count },
  };

  return {
    version: STRATEGY1_ZONE_RULES_VERSION,
    enabled: true,
    isNewCycle,
    gapTooLong,
    continuing,
    engine3: {
      rawDirection: e3.direction,
      rawQualified: e3.qualified,
      direction: e3Pass ? e3.direction : null,
      passedThisCycle: e3Pass,
      consecutiveCycles: e3Count,
      requiredCycles: config.holdCycles,
      held: e3Held,
      blockers: e3Blockers,
    },
    engine4: {
      confirmationMode: config.engine4ConfirmationMode,
      rawDirection: e4.rawDirection,
      independentDirection: e4.independentDirection,
      direction: e4Pass ? e4Direction : null,
      relativeVolume: e4.relativeVolume,
      minRelativeVolume: config.minRelativeVolume,
      rawConfirmed: e4.confirmed,
      passedThisCycle: e4Pass,
      consecutiveCycles: e4Count,
      requiredCycles: config.holdCycles,
      held: e4Held,
      blockers: e4Blockers,
    },
    nextState,
  };
}

// ---- §2C helpers -----------------------------------------------------------

function protectiveStop(direction, zone) {
  const edge = direction === "LONG" ? zone.lo : zone.hi;
  const buffer = Math.max(edge * DEFAULT_STOP_BUFFER_PCT, TICK);
  const raw = direction === "LONG" ? edge - buffer : edge + buffer;
  const ticks = raw / TICK;
  const rounded =
    direction === "LONG" ? Math.floor(ticks + 1e-9) * TICK : Math.ceil(ticks - 1e-9) * TICK;
  return Number(rounded.toFixed(2));
}

// Reward / risk from existing geometry: entry = current price, stop = 0.25%
// beyond the entry zone edge (owner rule, Nov 28), target = near edge of the
// Engine 26A target zone. Null when it cannot be computed.
export function computeStrategy1RoomToTarget({ direction, price, zone, targetZone }) {
  const d = dir(direction);
  const p = toNum(price);
  if (!d || p == null || !zone) return { computable: false, reason: "ZONE_RULES_RR_INPUTS_MISSING" };
  const tLo = toNum(targetZone?.low ?? targetZone?.lo);
  const tHi = toNum(targetZone?.high ?? targetZone?.hi);
  if (tLo == null || tHi == null) return { computable: false, reason: "ZONE_RULES_RR_TARGET_ZONE_UNAVAILABLE" };
  const target = d === "LONG" ? Math.min(tLo, tHi) : Math.max(tLo, tHi);
  const stop = protectiveStop(d, zone);
  const risk = d === "LONG" ? p - stop : stop - p;
  const reward = d === "LONG" ? target - p : p - target;
  if (!(risk > 0) || !(reward > 0)) {
    return { computable: false, reason: "ZONE_RULES_RR_GEOMETRY_NOT_ON_TRADE_SIDE", stop, target };
  }
  return {
    computable: true,
    entry: p,
    stop,
    target,
    risk: round2(risk),
    reward: round2(reward),
    rewardRisk: round2(reward / risk),
  };
}

function trendDirection(value) {
  const v = upper(value);
  if (v === "UP" || v === "LONG" || v === "BULL" || v === "BULLISH") return "LONG";
  if (v === "DOWN" || v === "SHORT" || v === "BEAR" || v === "BEARISH") return "SHORT";
  return null;
}

// ---- Engine 6 check (rule 7 + §2C) -----------------------------------------
export function evaluateStrategy1ZoneRulesForEngine6({
  config: configOverrides = null,
  direction = null,
  zoneEntry = null,
  engine3Rules = null,
  engine4Rules = null,
  targetZone = null,
  trendContext = null,
} = {}) {
  const config = resolveStrategy1ZoneRulesConfig(configOverrides);
  const blockers = [];
  const warnings = [];
  const reasonCodes = ["ENGINE6_STRATEGY1_ZONE_RULES_V1_EVALUATED"];
  const d = dir(direction) || dir(engine3Rules?.direction);

  if (!zoneEntry || zoneEntry.enabled !== true) blockers.push("ZONE_RULES_ZONE_ENTRY_STATE_MISSING");
  if (!engine3Rules) blockers.push("ZONE_RULES_ENGINE3_HOLD_STATE_MISSING");
  if (!engine4Rules) blockers.push("ZONE_RULES_ENGINE4_HOLD_STATE_MISSING");

  if (zoneEntry && zoneEntry.withinProximity !== true) {
    blockers.push("ZONE_RULES_PRICE_NOT_IN_ZONE_OR_WITHIN_PROXIMITY");
    reasonCodes.push("ZONE_RULES_NO_CHASING_AFTER_ZONE_EXIT");
  }
  if (zoneEntry && zoneEntry.engineLookingActive !== true) {
    blockers.push("ZONE_RULES_NO_ZONE_ENTRY_SINCE_RESET");
  }
  if (engine3Rules && engine3Rules.held !== true) blockers.push("ZONE_RULES_ENGINE3_NOT_HELD_2_CYCLES");
  if (engine4Rules && engine4Rules.held !== true) blockers.push("ZONE_RULES_ENGINE4_NOT_HELD_2_CYCLES");
  if (
    engine3Rules?.held === true &&
    engine4Rules?.held === true &&
    (engine3Rules.direction !== engine4Rules.direction || (d && engine3Rules.direction !== d))
  ) {
    blockers.push("ZONE_RULES_ENGINE3_ENGINE4_DIRECTION_MISMATCH");
  }

  const roomToTarget = computeStrategy1RoomToTarget({
    direction: d,
    price: zoneEntry?.currentPrice,
    zone: zoneEntry?.zone,
    targetZone,
  });
  if (roomToTarget.computable) {
    if (roomToTarget.rewardRisk < config.minRewardRisk) blockers.push("ZONE_RULES_ROOM_TO_TARGET_BELOW_MIN_R");
    else reasonCodes.push("ZONE_RULES_ROOM_TO_TARGET_OK");
  } else {
    warnings.push("ZONE_RULES_ROOM_TO_TARGET_NOT_COMPUTABLE");
  }

  const engine29Trend = trendDirection(trendContext?.engine29ParentMoveDirection);
  const trend = {
    mode: config.trendFilterMode,
    source: "ENGINE29_PARENT_MOVE",
    engine29ParentMoveDirection: trendContext?.engine29ParentMoveDirection ?? null,
    esMasterDirectionBias: trendContext?.esMasterDirectionBias ?? null,
    trendDirection: engine29Trend,
    withTrend: d && engine29Trend ? d === engine29Trend : null,
  };
  if (trend.withTrend === false) {
    if (config.trendFilterMode === "ENFORCE") blockers.push("ZONE_RULES_COUNTER_TREND");
    else warnings.push("ZONE_RULES_COUNTER_TREND_OBSERVED_ONLY");
  } else if (trend.withTrend == null) {
    warnings.push("ZONE_RULES_TREND_UNKNOWN");
  }

  const passed = blockers.length === 0;
  reasonCodes.push(passed ? "ZONE_RULES_ENGINE6_GATES_PASSED" : "ZONE_RULES_ENGINE6_NOT_ALLOWED");

  return {
    version: STRATEGY1_ZONE_RULES_VERSION,
    enabled: true,
    applies: true,
    passed,
    direction: d,
    blockers: [...new Set(blockers)],
    warnings: [...new Set(warnings)],
    reasonCodes,
    roomToTarget,
    trend,
  };
}
