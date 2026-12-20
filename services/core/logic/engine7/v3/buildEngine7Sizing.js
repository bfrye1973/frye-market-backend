// services/core/logic/engine7/v3/buildEngine7Sizing.js
//
// Engine 7 — publisher. Turns the one sizing result (sizingRules.js, owner's 40-point rule)
// into the two interfaces other engines read:
//   engine7SizingPreview   -> buildEngine7SizingPreviewV3()   (PLANNED: Engine 26B planned entry)
//   engine7PositionSizing  -> buildEngine7PositionSizingCompatibilityV3()
// The trade's real size is decided at the fill (ACTUAL, strategy1ActualEntry.js, called by Engine 8)
// with the same rule. Field names are kept for consumers. The old $1,000 budget is gone
// (owner Dec 20 2026): budget fields are null.
// Rule sheet: docs/engines/ENGINE7.md.

import {
  SIZING_BASIS,
  SIZING_RULE,
  STRATEGY1_PLAN_CONTRACTS,
  round2,
  readRisk40Config,
  sizeStrategy1Trade,
  stopOnProtectiveSide,
} from "./sizingRules.js";

const ENGINE = "engine7.proposedSizingPreview.v2"; // published contract name, unchanged
const CONTRACT_VERSION = "engine7.proposedSizingPreview.v1";
const IMPLEMENTATION = "engine7.v3";

const STRATEGY1_STRATEGY_ID = "intraday_scalp@10m";
const ES_SYMBOL = "ES";
const TICK = 0.25;

// Published block labels kept for consumers. Block 3 is P3 at the destination midline
// (there is no runner); the legacy label string is kept until consumers are migrated.
const ALLOCATION = Object.freeze([
  Object.freeze({ contractBlock: 1, contracts: 1, purpose: "TARGET_1_ZONE_TOUCH" }),
  Object.freeze({ contractBlock: 2, contracts: 1, purpose: "TARGET_2_ZONE_MIDLINE" }),
  Object.freeze({ contractBlock: 3, contracts: 1, purpose: "ENGINE9_RUNNER_HANDOFF" }),
]);

// Legacy-tolerant number for echoing inputs into the published record (not used for sizing).
function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function upper(value) {
  return String(value || "").trim().toUpperCase();
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function identityValue(value) {
  return value === null || value === undefined ? null : String(value);
}

function echoTargets(raw) {
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (raw && typeof raw === "object") {
    return Object.entries(raw)
      .filter(([key]) => key !== "labels")
      .map(([targetId, value]) => {
        const price = num(value?.price) ?? num(value);
        if (price == null) return null;
        return { targetId, price, label: raw?.labels?.[targetId] ?? value?.label ?? null };
      })
      .filter(Boolean);
  }
  return [];
}

// Upstream state is echoed for display only; it never changes the size.
function readEngine6(permission) {
  const src =
    permission?.paper && typeof permission.paper === "object"
      ? permission.paper
      : permission || {};
  const decision = upper(src?.decision ?? src?.permission);
  return {
    decision: decision || null,
    allowed:
      src?.allowed === true ||
      ["ALLOW", "PAPER_ALLOW", "FAST_INTRADAY_PAPER_ALLOW"].includes(decision),
    explicitAllowed: src?.allowed === true,
    sizeMultiplier: num(src?.sizeMultiplier),
    planningAllowed: src?.planningAllowed === true,
  };
}

function readEngine27(readiness) {
  const src = readiness && typeof readiness === "object" ? readiness : {};
  const decisionState = upper(
    src?.decisionState ?? src?.state ?? src?.readinessState ?? src?.readiness
  );
  return {
    decisionState: decisionState || null,
    ready:
      src?.ready === true ||
      src?.traderReady === true ||
      src?.readiness?.ready === true ||
      decisionState === "READY",
    reactionReady: src?.reactionReady === true,
    participationReady: src?.participationReady === true,
    permissionReady: src?.permissionReady === true,
    plannerReady: src?.plannerReady === true,
    invalidated: src?.invalidated === true,
  };
}

function baseOutput({ geometry, engine6, engine27, snapshotTime }) {
  const provided = num(geometry?.proposedStopDistancePoints);
  return {
    active: false,
    engine: ENGINE,
    contractVersion: CONTRACT_VERSION,
    implementation: IMPLEMENTATION,
    mode: "PROPOSED_GEOMETRY_PREVIEW",
    candidateId: geometry?.candidateId ?? null,
    zoneId: geometry?.zoneId ?? null,
    strategyId: geometry?.strategyId ?? null,
    symbol: geometry?.symbol ?? null,
    direction: geometry?.direction ?? null,
    setupType: geometry?.setupType ?? null,
    tradeId: null,
    idempotencyKey: null,
    proposedEntryPrice: num(geometry?.proposedEntryPrice),
    proposedStopPrice: num(geometry?.proposedStopPrice),
    proposedStopDistancePoints: provided,
    providedStopDistancePoints: provided,
    calculatedStopDistancePoints: null,
    stopDistanceDifferencePoints: null,
    proposedTargets: echoTargets(geometry?.proposedTargets),
    targetGeometryAvailable: false,
    targetReferencePrice: null,
    estimatedRewardPoints: null,
    estimatedRewardRisk: null,
    riskBudgetDollars: null,
    dollarsPerPoint: null,
    minimumContracts: null,
    maximumContracts: null,
    rawRiskPerContract: null,
    estimatedSlippageRiskPerContract: null,
    commissionDollarsPerContractRoundTrip: null,
    estimatedRiskPerContract: null,
    estimatedContracts: 0,
    estimatedRiskDollars: 0,
    engine6Permission: engine6.decision,
    engine6Allowed: engine6.allowed,
    engine6SizeMultiplier: engine6.sizeMultiplier,
    permissionReady: engine6.allowed,
    engine27DecisionState: engine27.decisionState,
    engine27Ready: engine27.ready,
    traderReady: engine27.ready,
    sizingPreviewAvailable: false,
    allowedPreview: false,
    requiresEngine6Permission: true,
    requiresEngine27Ready: true,
    requiresEngine9OfficialPlan: true,
    executableSizing: false,
    nonExecutable: true,
    noPermissionCreated: true,
    noOfficialPlanCreated: true,
    noOrderCreated: true,
    noBrokerOrder: true,
    noExecution: true,
    status: "PROPOSED_GEOMETRY_UNAVAILABLE",
    warnings: [],
    reasonCodes: [],
    snapshotTime: geometry?.snapshotTime ?? snapshotTime ?? new Date().toISOString(),
  };
}

function inStrategy1Scope(geometry) {
  return (
    identityValue(geometry?.strategyId) === STRATEGY1_STRATEGY_ID &&
    upper(geometry?.symbol) === ES_SYMBOL
  );
}

/**
 * Engine 7 PLANNED sizing preview (engine7SizingPreview): the owner's 40-point rule applied to
 * Engine 26B's planned entry. Information and a "sizing available" flag only; the trade's size is
 * decided at the real fill (ACTUAL).
 */
export function buildEngine7SizingPreviewV3({
  engine26ProposedGeometry,
  engine6PaperPermission = null,
  engine27MinuteReadiness = null,
  riskConfig = null,
  snapshotTime = null,
} = {}) {
  const geometry =
    engine26ProposedGeometry && typeof engine26ProposedGeometry === "object"
      ? engine26ProposedGeometry
      : null;
  const engine6 = readEngine6(engine6PaperPermission);
  const engine27 = readEngine27(engine27MinuteReadiness);
  const base = baseOutput({ geometry, engine6, engine27, snapshotTime });

  if (!geometry) {
    return { ...base, reasonCodes: ["ENGINE7_PROPOSED_GEOMETRY_MISSING"] };
  }
  if (!inStrategy1Scope(geometry)) {
    return {
      ...base,
      status: "PROPOSED_GEOMETRY_NOT_STRATEGY1",
      reasonCodes: ["ENGINE7_STRATEGY1_ES_ONLY", "NO_EXECUTION"],
    };
  }

  const cfg = readRisk40Config(riskConfig);
  const config = cfg.config;
  const direction = upper(geometry.direction);
  const entry = num(geometry.proposedEntryPrice);
  const stop = num(geometry.proposedStopPrice);
  const provided = num(geometry.proposedStopDistancePoints);
  const calculated = entry != null && stop != null ? round2(Math.abs(entry - stop)) : null;
  const difference =
    calculated != null && provided != null ? round2(Math.abs(calculated - provided)) : null;

  const directionValid = direction === "LONG" || direction === "SHORT";
  const stopSideValid = stopOnProtectiveSide(direction, entry, stop);
  const geometryValid =
    directionValid &&
    entry > 0 &&
    stop > 0 &&
    stopSideValid &&
    provided > 0 &&
    difference != null &&
    difference <= TICK;

  const sized =
    cfg.valid && geometryValid
      ? sizeStrategy1Trade({
          direction,
          entryPrice: entry,
          stopPrice: stop,
          riskConfig,
          rule: SIZING_RULE.RISK40,
          basis: SIZING_BASIS.PLANNED,
        })
      : null;

  const finalContracts = sized ? sized.contracts : 0;
  const ready = Boolean(sized?.ok) && finalContracts > 0;
  const perContract = sized ? sized.estimatedRiskPerContract : null;
  const threeQualified = ready && finalContracts === STRATEGY1_PLAN_CONTRACTS;
  const riskLimited = ready && finalContracts < STRATEGY1_PLAN_CONTRACTS;
  const totalRisk = sized ? sized.totalRiskEstimated : 0;

  const blockers = unique([
    !cfg.valid ? cfg.status : null,
    !directionValid ? "ENGINE7_DIRECTION_REQUIRED_FOR_SIZING" : null,
    !(entry > 0) ? "ENGINE7_ENTRY_REQUIRED_FOR_SIZING" : null,
    !(stop > 0) ? "ENGINE7_STOP_REQUIRED_FOR_SIZING" : null,
    directionValid && !stopSideValid ? "ENGINE7_STOP_DIRECTION_INVALID_FOR_SIZING" : null,
    !(provided > 0) ? "ENGINE7_STOP_DISTANCE_REQUIRED_FOR_SIZING" : null,
    difference != null && difference > TICK ? "ENGINE7_STOP_DISTANCE_MISMATCH" : null,
  ]);

  const status = ready
    ? "FINAL_SIZE_READY"
    : !cfg.valid
    ? cfg.status
    : "SIZING_GEOMETRY_INVALID";

  const targets = Array.isArray(geometry.proposedTargets)
    ? geometry.proposedTargets.filter(Boolean)
    : [];

  return {
    ...base,
    active: true,

    // Correlation metadata only; never a sizing veto.
    laneId: identityValue(geometry.laneId),
    strategyId: identityValue(geometry.strategyId),
    candidateId: identityValue(geometry.candidateId),
    zoneId: identityValue(geometry.zoneId),
    symbol: identityValue(geometry.symbol),
    direction: geometry.direction ?? null,
    setupType: geometry.setupType ?? null,
    setupClass: identityValue(geometry.setupClass),
    setupGrade: identityValue(geometry.setupGrade),
    identitySetupKey: identityValue(geometry.identitySetupKey),
    candidateIdentityVersion: identityValue(geometry.candidateIdentityVersion),

    proposedEntryPrice: entry,
    proposedStopPrice: stop,
    proposedStopDistancePoints: provided,
    providedStopDistancePoints: provided,
    calculatedStopDistancePoints: calculated,
    stopDistanceDifferencePoints: difference,
    proposedTargets: targets,

    // Upstream state: display only.
    engine6Permission: engine6.decision,
    engine6Allowed: engine6.explicitAllowed,
    engine6PlanningAllowed: engine6.planningAllowed,
    reactionReady: engine27.reactionReady,
    participationReady: engine27.participationReady,
    permissionReady: engine27.permissionReady,
    plannerReady: engine27.plannerReady,
    invalidated: engine27.invalidated,

    riskBudgetDollars: null, // the old $1,000 budget is removed (owner Dec 20 2026)
    dollarsPerPoint: config?.dollarsPerPoint ?? null,
    minimumContracts: config?.minimumContracts ?? null,
    maximumContracts: config?.maximumContracts ?? null,
    rawRiskPerContract: sized ? sized.rawRiskPerContract : null,
    estimatedSlippageRiskPerContract: sized ? sized.slippageRiskPerContract : null,
    commissionDollarsPerContractRoundTrip:
      config?.commissionDollarsPerContractRoundTrip ?? null,
    estimatedRiskPerContract: perContract,
    effectiveRiskPerContract: perContract,

    // The owner's rule, on the planned entry.
    riskPoints: sized ? sized.riskPoints : null,
    totalRiskGross: sized ? sized.totalRiskGross : 0,
    singleContractP1Only: Boolean(sized?.singleContractP1Only),

    requestedContracts: STRATEGY1_PLAN_CONTRACTS,
    riskSupportedContracts: finalContracts,
    proposedContracts: finalContracts,
    estimatedContracts: finalContracts,
    estimatedRiskDollars: totalRisk,
    riskLimited,

    productionRiskBudgetDollars: null,
    productionRiskSupportedContracts: finalContracts,
    productionEstimatedRiskDollars: totalRisk,
    productionThreeContractPlanQualified: threeQualified,
    productionRiskLimited: riskLimited,

    // Forced-3 data collection is retired (owner Dec 19 2026). Fields kept for consumers.
    testingDataCollectionMode: false,
    paperTestingContracts: 0,
    testingThreeContractPlanQualified: false,
    testingRiskOverrideApplied: false,

    allocation: ALLOCATION.map((block) => ({ ...block })),
    threeContractAllocation: {
      block1Contracts: ready ? 1 : 0,
      block1Purpose: ALLOCATION[0].purpose,
      block2Contracts: threeQualified ? 1 : 0,
      block2Purpose: ALLOCATION[1].purpose,
      block3Contracts: threeQualified ? 1 : 0,
      block3Purpose: ALLOCATION[2].purpose,
      totalContracts: finalContracts,
    },

    sizingRule: SIZING_RULE.RISK40,
    sizingBasis: SIZING_BASIS.PLANNED,

    finalProductionContracts: finalContracts,
    finalPaperTestingContracts: 0,
    finalContracts,
    finalSizingMode: ready ? "RISK40" : "UNAVAILABLE",
    finalSizingReady: ready,
    paperOrderSizingReady: ready,
    estimatedTotalRiskDollars: totalRisk,

    sizingReady: ready,
    sizingState: ready ? "SIZE_READY" : "SIZE_UNAVAILABLE",
    sizingPreviewAvailable: cfg.valid && geometryValid,
    allowedPreview: ready,

    // "Engine 7 produced a usable size" only. Not permission, not execution.
    allowed: ready,
    executableSizing: ready,
    nonExecutable: true,

    noPermissionCreated: true,
    noOfficialPlanCreated: true,
    noManagementCreated: true,
    noRunnerTargetCreated: true,
    noOrderCreated: true,
    noFillCreated: true,
    noJournalEventCreated: true,
    noBrokerOrder: true,
    noExecution: true,

    status,
    blockers,
    warnings: [],
    reasonCodes: unique([
      ...cfg.reasonCodes,
      "ENGINE7_SINGLE_SIZING_OWNER",
      "ENGINE7_SIZING_ONLY",
      geometryValid ? "ENGINE7_SIZING_GEOMETRY_VALID" : null,
      ready ? "ENGINE7_FINAL_SIZE_READY" : "ENGINE7_FINAL_CONTRACTS_ZERO",
      ...(sized?.ok ? sized.reasons : []),
      "NO_PERMISSION_CREATED",
      "NO_ORDER_CREATED",
      "NO_EXECUTION",
    ]),
  };
}

/**
 * engine7PositionSizing: the same sizing decision, with Engine 9 provenance attached.
 * Never recomputes the count.
 */
export function buildEngine7PositionSizingCompatibilityV3({
  engine7Sizing,
  engine9OfficialManagementPlan = null,
} = {}) {
  const sizing = engine7Sizing && typeof engine7Sizing === "object" ? engine7Sizing : {};
  const plan =
    engine9OfficialManagementPlan && typeof engine9OfficialManagementPlan === "object"
      ? engine9OfficialManagementPlan
      : {};
  const pick = (key) => plan?.[key] ?? sizing?.[key] ?? null;

  return {
    ...sizing,
    engine: "engine7.positionSizing.v3",
    contractVersion: "engine7.positionSizing.v3",
    mode: "POSITION_SIZING",
    planId: pick("planId"),
    candidateId: pick("candidateId"),
    zoneId: pick("zoneId"),
    strategyId: pick("strategyId"),
    symbol: pick("symbol"),
    direction: pick("direction"),
    setupType: pick("setupType"),
    setupClass: pick("setupClass"),
    setupGrade: pick("setupGrade"),
    identitySetupKey: pick("identitySetupKey"),
    candidateIdentityVersion: pick("candidateIdentityVersion"),
    snapshotTime: pick("snapshotTime"),
    officialEntryPrice: num(plan?.officialEntryPrice) ?? num(sizing?.proposedEntryPrice),
    officialStopPrice: num(plan?.officialStopPrice) ?? num(sizing?.proposedStopPrice),
    officialStopDistancePoints:
      num(plan?.officialStopDistancePoints) ?? num(sizing?.calculatedStopDistancePoints),
    officialTargets: Array.isArray(plan?.officialTargets) ? plan.officialTargets : [],
    engine9PlanStatus: plan?.planStatus ?? null,
    engine9ManagementReady: plan?.managementReady === true,
    engine9Official: plan?.official === true,
    reasonCodes: unique([
      ...(Array.isArray(sizing?.reasonCodes) ? sizing.reasonCodes : []),
      "ENGINE7_SINGLE_SIZING_DECISION_PUBLISHED",
      "ENGINE7_POSITION_SIZING_COMPATIBILITY_VIEW",
      "NO_PERMISSION_CREATED",
      "NO_ORDER_CREATED",
      "NO_EXECUTION",
    ]),
  };
}

export { sizeStrategy1Trade, SIZING_RULE, SIZING_BASIS } from "./sizingRules.js";
