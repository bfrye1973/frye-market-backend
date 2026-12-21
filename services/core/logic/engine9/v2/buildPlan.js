// Engine 9 v2 — Strategy 1 official management plan (docs/engines/ENGINE9.md R1-R3, R9, R13, R14).
//
// Pure. Engine 26B owns every price (entry, stop, P1, P2 = P3); Engine 6 owns the GO; Engine 7 owns
// the contract count. Engine 9 only checks them and lays the contracts onto the targets.
//
// Wire contract: the 3-contract plan is field-for-field the v1 Strategy 1 plan (same planId), so
// Engines 7, 8, 10 and every reader keep working (tests/engine9V2Plan.test.js proves it).
// Added fields (all new): builder, planVersion, contracts, parentPlanId, planFingerprint,
// blocks[].sequence. The v1 legacy (non-Strategy 1) path is gone: it could never trade.
import crypto from "node:crypto";
import { SUPPORTED_CONTRACT_COUNTS } from "./rules.js";

// Kept at the v1 values on purpose: the planId hash and every consumer depend on them.
const ENGINE = "engine9.officialManagementPlan.v1";
const CONTRACT_VERSION = "engine9.officialManagementPlan.v1";
export const BUILDER = "engine9.plan.v2";

const STRATEGY1 = Object.freeze({
  laneId: "minute", strategyId: "intraday_scalp@10m", setupClass: "NEGOTIATED_ZONE_ROTATION", symbol: "ES",
});
const IDENTITY_FIELDS = Object.freeze([
  "laneId", "strategyId", "candidateId", "zoneId", "symbol", "setupClass", "setupGrade", "identitySetupKey", "candidateIdentityVersion",
]);
const GO_DECISIONS = new Set(["PAPER_ALLOW", "FAST_INTRADAY_PAPER_ALLOW"]);

// Target slots (R1): C1 at P1; C2 + C3 at the destination midline (P2 = P3).
const TARGETS = Object.freeze([
  { targetId: "T1", sequence: 1, allocationPct: 33, role: "FIRST_SCALE", purpose: "TARGET_1_ZONE_TOUCH", source: "ENGINE26B_TARGET_1", sourceTargetId: "TARGET_1_ZONE_TOUCH" },
  { targetId: "T2", sequence: 2, allocationPct: 33, role: "SECOND_SCALE", purpose: "TARGET_2_ZONE_MIDLINE", source: "ENGINE26B_TARGET_2", sourceTargetId: "TARGET_2_ZONE_MIDLINE" },
  { targetId: "T3", sequence: 3, allocationPct: 34, role: "FINAL_SCALE", purpose: "TARGET_3_ZONE_MIDLINE_TESTING", source: "ENGINE26B_SIMPLIFIED_TESTING_LIFECYCLE", sourceTargetId: "TARGET_3_ZONE_MIDLINE_TESTING" },
]);

// Blocks per approved count (R1, R13, R9). afterExitAction strings are the wire values that
// Engines 8 and 10 and Owner Exit already read; v2 management does NOT key behaviour on them.
const LAYOUTS = Object.freeze({
  3: { blocks: [["T1", "MOVE_STOP_TO_BREAKEVEN", 33], ["T2", "HOLD_FINAL_CONTRACT_TO_MIDLINE", 33], ["T3", "CLOSE_REMAINDER", 34]], lifecycleMode: "SIMPLIFIED_THREE_BLOCK_TESTING", tbmStatus: "THREE_BLOCK_PLAN_AVAILABLE" },
  2: { blocks: [["T1", "MOVE_STOP_TO_BREAKEVEN", 50], ["T2", "CLOSE_REMAINDER", 50]], lifecycleMode: "TWO_CONTRACT_P1_P2", tbmStatus: "TWO_CONTRACT_PLAN_AVAILABLE", unusedStatus: "NOT_TRADED_TWO_CONTRACT_PLAN" },
  1: { blocks: [["T1", "CLOSE_REMAINDER", 100]], lifecycleMode: "SINGLE_CONTRACT_RISK_OVER_40", tbmStatus: "SINGLE_CONTRACT_PLAN_AVAILABLE", unusedStatus: "NOT_TRADED_RISK_OVER_40" },
});
const BLOCK_PURPOSE = { T1: "TARGET_1_ZONE_TOUCH", T2: "TARGET_2_ZONE_MIDLINE", T3: "TARGET_3_ZONE_MIDLINE_TESTING" };

// ---------- small helpers ----------
const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v) => String(v ?? "").trim();
const up = (v) => str(v).toUpperCase();
const r2 = (v) => (num(v) == null ? null : Number(num(v).toFixed(2)));
const uniq = (a) => [...new Set(a.filter(Boolean))];
const identityOf = (src) => Object.fromEntries(IDENTITY_FIELDS.map((f) => [f, src?.[f] ?? null]));
const complete = (id) => IDENTITY_FIELDS.every((f) => id[f] !== null && id[f] !== undefined && str(id[f]) !== "");
const sameIdentity = (a, b) => IDENTITY_FIELDS.every((f) => str(a?.[f]) !== "" && str(a?.[f]) === str(b?.[f]));
const profitSide = (direction, entry, price) =>
  entry != null && price != null && (direction === "LONG" ? price > entry : direction === "SHORT" ? price < entry : false);
const hash = (value) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 20);

export function isStrategy1Candidate(candidate) {
  return Object.entries(STRATEGY1).every(([k, v]) => candidate?.[k] === v);
}

// Same formula as v1, so a v2 3-contract plan has the same planId as the v1 plan it replaces.
function lineagePlanId({ identity, direction, entry, stop, targets }) {
  return `E9P-${hash({
    candidateId: identity.candidateId, zoneId: identity.zoneId, strategyId: identity.strategyId,
    direction, entryPrice: entry, stopPrice: stop,
    targets: targets.map((t) => ({ targetId: t.targetId, price: t.price, allocationPct: t.allocationPct })),
    contractVersion: CONTRACT_VERSION,
  })}`;
}

function resolveTargetPrices(geometry) {
  const proposed = Array.isArray(geometry?.proposedTargets) ? geometry.proposedTargets : [];
  const bySeq = (s) => proposed.find((t) => Number(t?.sequence) === s);
  const p1 = num(geometry?.target1Price) ?? num(geometry?.targetStopGeometry?.target1Price) ?? num(bySeq(1)?.price ?? bySeq(1)?.targetPrice);
  const p2 = num(geometry?.target2Price) ?? num(geometry?.targetStopGeometry?.target2Price) ?? num(bySeq(2)?.price ?? bySeq(2)?.targetPrice);
  const p3 = num(geometry?.target3Price) ?? num(geometry?.testingExitLifecycle?.block3?.price) ?? p2;
  return [p1, p2, p3];
}

/**
 * The official 3-contract Strategy 1 plan for a locked Engine 6 GO + Engine 26B geometry.
 * Same inputs as v1 buildEngine9OfficialManagementPlan.
 */
export function buildEngine9PlanV2({
  engine26LocationCandidate: candidate,
  engine26ProposedGeometry: geometry,
  engine7SizingPreview: sizing,
  engine6PaperPermission: permission,
  engine27MinuteDecision: trader,
  snapshotTime,
} = {}) {
  if (!isStrategy1Candidate(candidate)) {
    return {
      active: candidate != null || geometry != null, engine: ENGINE, contractVersion: CONTRACT_VERSION, builder: BUILDER,
      planId: null, planStatus: "NOT_STRATEGY1", managementReady: false, official: false,
      blockers: ["NOT_STRATEGY1_CANDIDATE"], reasonCodes: ["ENGINE9_V2_STRATEGY1_ONLY"],
    };
  }

  const identity = identityOf(candidate);
  const identityComplete = complete(identity);
  const requiredIdentityCorrect = Object.entries(STRATEGY1).every(([k, v]) => identity[k] === v);
  const geometryIdentityMatched = identityComplete && sameIdentity(identity, identityOf(geometry));
  const sizingIdentityMatched = identityComplete && sameIdentity(identity, identityOf(sizing));
  const traderIdentityMatched = identityComplete && sameIdentity(identity, identityOf(trader));
  const identityAgreement = requiredIdentityCorrect && identityComplete && geometryIdentityMatched;

  const direction = up(geometry?.direction);
  const entry = num(geometry?.proposedEntryPrice);
  const stop = num(geometry?.proposedStopPrice);
  const stopDistance = entry != null && stop != null ? r2(Math.abs(entry - stop)) : null;
  const directionValid = direction === "LONG" || direction === "SHORT";
  const entryValid = entry != null && entry > 0;
  const stopValid = directionValid && stop != null && stop > 0 && profitSide(direction, stop, entry); // stop on the protective side
  const geometryReady = geometry?.geometryReady === true;

  const [p1, p2, p3] = resolveTargetPrices(geometry);
  const t1Valid = profitSide(direction, entry, p1);
  const t2Valid = profitSide(direction, entry, p2);
  const t3Valid = p3 != null && p2 != null && p3 === p2 && profitSide(direction, entry, p3);
  // Design v2 item I: P1 must not lie beyond P2 (equal after rounding is allowed).
  const orderValid = !(t1Valid && t2Valid) || (direction === "LONG" ? p1 <= p2 : p1 >= p2);

  const decision = up(permission?.decision);
  const lockedGo = permission?.allowed === true && permission?.locked === true && GO_DECISIONS.has(decision);

  const prices = [p1, p2, p3];
  const officialTargets = TARGETS.map((t, i) => {
    const price = prices[i];
    const distancePoints = price == null ? null : r2(direction === "SHORT" ? entry - price : price - entry);
    return {
      targetId: t.targetId, sequence: t.sequence, sourceTargetId: t.sourceTargetId,
      price, targetPrice: price, contracts: 1, distancePoints,
      rMultiple: distancePoints != null && stopDistance > 0 ? r2(distancePoints / stopDistance) : null,
      allocationPct: t.allocationPct, role: t.role, purpose: t.purpose, source: t.source,
      sourcePurpose: t.purpose, sourceLabel: t.sourceTargetId,
      status: price == null ? "UNAVAILABLE" : "PLANNED", reasonCodes: [],
    };
  });
  const targetsValid = officialTargets.every((t) => t.price != null) && t1Valid && t2Valid && t3Valid && orderValid;
  const managementReady = identityAgreement && lockedGo && geometryReady && directionValid && entryValid && stopValid && targetsValid;

  let planStatus = "OFFICIAL_PLAN_READY";
  if (!identityAgreement) planStatus = "IDENTITY_MISMATCH";
  else if (!lockedGo) planStatus = "WAITING_FOR_ENGINE6_LOCKED_GO";
  else if (!geometryReady) planStatus = "WAITING_FOR_PROPOSED_GEOMETRY";
  else if (!directionValid) planStatus = "INVALID_DIRECTION";
  else if (!entryValid) planStatus = "INVALID_ENTRY_GEOMETRY";
  else if (!stopValid) planStatus = "INVALID_STOP_GEOMETRY";
  else if (t1Valid && t2Valid && t3Valid && !orderValid) planStatus = "INVALID_TARGET_ORDER";
  else if (!targetsValid) planStatus = "WAITING_FOR_VALID_TARGETS";

  const planId = managementReady ? lineagePlanId({ identity, direction, entry, stop, targets: officialTargets }) : null;

  // Engine 7 / 27 facts are context only (published for consumers, never a veto).
  const allocation = (() => {
    const a = sizing?.threeContractAllocation || sizing?.preliminaryAllocation || sizing?.contractAllocation || null;
    return {
      block1: num(a?.block1Contracts ?? a?.BLOCK_1 ?? a?.block1),
      block2: num(a?.block2Contracts ?? a?.BLOCK_2 ?? a?.block2),
      block3: num(a?.block3Contracts ?? a?.BLOCK_3 ?? a?.block3),
    };
  })();
  const allocationValid = allocation.block1 === 1 && allocation.block2 === 1 && allocation.block3 === 1;
  const tri = (v) => (v === true ? true : v === false ? false : null);
  const testingDataCollectionMode = sizing?.testingDataCollectionMode === true;
  const testingRiskOverrideApplied = sizing?.testingRiskOverrideApplied === true;
  const paperTestingContracts = num(sizing?.paperTestingContracts);
  const testingThreeContractPlanQualified = sizing?.testingThreeContractPlanQualified === true;
  const productionThreeContractPlanQualified = tri(sizing?.productionThreeContractPlanQualified);
  const testingAllocationAccepted = testingDataCollectionMode && testingRiskOverrideApplied && testingThreeContractPlanQualified && paperTestingContracts === 3 && allocationValid;
  const productionAllocationAccepted = testingAllocationAccepted !== true && productionThreeContractPlanQualified === true && allocationValid;
  const allocationQualificationSource = testingAllocationAccepted
    ? "ENGINE7A_TESTING_DATA_COLLECTION" : productionAllocationAccepted ? "ENGINE7A_PRODUCTION_RISK_APPROVAL" : null;
  const readiness = trader?.readiness || {};
  const engine27 = {
    decisionState: up(trader?.decisionState), direction: up(trader?.direction),
    reactionReady: readiness.reactionReady === true, participationReady: readiness.participationReady === true,
    permissionReady: readiness.permissionReady === true, plannerReady: readiness.plannerReady === true,
    invalidated: readiness.invalidated === true,
  };

  const blockers = uniq([
    !identityAgreement && "PIPELINE_IDENTITY_MISMATCH",
    !directionValid && "INVALID_DIRECTION",
    !entryValid && "INVALID_ENTRY_GEOMETRY",
    !stopValid && "INVALID_STOP_GEOMETRY",
    !geometryReady && "ENGINE26B_GEOMETRY_INCOMPLETE",
    !t1Valid && "TARGET_1_INVALID",
    !t2Valid && "TARGET_2_INVALID",
    !t3Valid && "TARGET_3_INVALID",
    !lockedGo && "ENGINE6_LOCKED_GO_REQUIRED",
    !orderValid && "INVALID_TARGET_ORDER",
  ]);

  const plan = {
    active: true,
    engine: ENGINE,
    contractVersion: CONTRACT_VERSION,
    phase: "PHASE_8A",
    mode: "PAPER_MANAGEMENT_PLAN",
    planId,
    ...identity,
    direction,
    snapshotTime: geometry?.snapshotTime ?? candidate?.snapshotTime ?? snapshotTime ?? null,
    tradeId: null,
    idempotencyKey: null,
    orderId: null,
    planStatus,
    managementReady,
    official: managementReady,
    geometryValidated: geometryReady && entryValid && stopValid && targetsValid,
    openingManagementPlan: null, // filled by layOut()
    officialEntryPrice: entry,
    officialStopPrice: stop,
    officialStopDistancePoints: stopDistance,
    officialTargets,
    threeBlockManagement: null, // filled by layOut()
    runnerPlan: {
      enabled: false, blockId: null, contracts: 0, allocationPct: 0, purpose: "NO_RUNNER_SIMPLIFIED_TESTING_LIFECYCLE",
      runnerTargetPrice: null, runnerTargetStatus: "NO_RUNNER_REQUIRED", targetSource: "NONE", sourceTargetId: null,
      activationCondition: null, initialProtection: null, trailing: { enabled: false, type: "NOT_CONFIGURED", value: null },
      dynamicManagementImplemented: false, status: "NO_RUNNER_REQUIRED",
    },
    runnerTargetPrice: null,
    runnerTargetStatus: "NO_RUNNER_REQUIRED",
    targetSource: "ENGINE26B_SIMPLIFIED_TESTING_LIFECYCLE",
    identityValidation: {
      requiredIdentityCorrect, completeIdentity: identityComplete, geometryIdentityMatched,
      sizingIdentityMatched, traderIdentityMatched, completeIdentityAgreement: identityAgreement,
    },
    upstreamState: {
      engine6Decision: decision, engine6LockedGo: lockedGo,
      engine6Allowed: permission?.allowed === true, engine6Locked: permission?.locked === true,
      geometryReady, candidateDirection: up(candidate?.direction), geometryDirection: direction,
      engine27, engine7Allocation: allocation, engine7AllocationValid: allocationValid,
      testingAllocationAccepted, productionAllocationAccepted, allocationQualificationSource,
      engine27HardGateApplied: false, engine7HardGateApplied: false, runnerHardGateApplied: false,
    },
    testingDataCollectionMode,
    testingRiskOverrideApplied,
    paperTestingContracts,
    testingThreeContractPlanQualified,
    testingAllocationAccepted,
    threeContractAllocation: { block1Contracts: allocation.block1, block2Contracts: allocation.block2, block3Contracts: allocation.block3 },
    allocationQualificationSource,
    productionRiskBudgetDollars: num(sizing?.productionRiskBudgetDollars),
    productionRiskSupportedContracts: num(sizing?.productionRiskSupportedContracts),
    productionEstimatedRiskDollars: num(sizing?.productionEstimatedRiskDollars),
    productionThreeContractPlanQualified,
    productionRiskLimited: tri(sizing?.productionRiskLimited),
    blockers,
    waitingFor: uniq([
      !lockedGo && "ENGINE6_LOCKED_GO", !geometryReady && "ENGINE26B_GEOMETRY_READY", !identityAgreement && "PIPELINE_IDENTITY",
      (!entryValid || !stopValid || !targetsValid) && "VALID_MANAGEMENT_GEOMETRY",
    ]),
    warnings: uniq([
      sizingIdentityMatched !== true && "ENGINE7A_IDENTITY_CONTEXT_MISMATCH",
      traderIdentityMatched !== true && "ENGINE27_IDENTITY_CONTEXT_MISMATCH",
      engine27.plannerReady !== true && "ENGINE27_PLANNER_NOT_READY_CONTEXT_ONLY",
      engine27.decisionState !== "READY" && "ENGINE27_MINUTE_NOT_READY_CONTEXT_ONLY",
      engine27.invalidated && "ENGINE27_INVALIDATED_CONTEXT_ONLY_AFTER_LOCKED_PACKAGE",
    ]),
    reasonCodes: uniq([
      "ENGINE9_STRATEGY1_PHASE8A", "ENGINE9_NON_BLOCKING_MANAGEMENT_CONTRACT", "SIMPLIFIED_THREE_BLOCK_TESTING_LIFECYCLE",
      "OPENING_MANAGEMENT_PLAN_ONLY", "NO_DYNAMIC_MANAGEMENT", "NO_PERMISSION_CREATED", "NO_SIZING_CREATED",
      "NO_EXECUTION_AUTHORITY", "NO_ORDER_CREATED", "NO_FILL_CREATED", "NO_JOURNAL_WRITE",
      identityAgreement ? "PIPELINE_IDENTITY_MATCHED" : "PIPELINE_IDENTITY_MISMATCH",
      lockedGo ? "ENGINE6_LOCKED_GO_CONSUMED" : "ENGINE6_LOCKED_GO_REQUIRED",
      geometryReady ? "ENGINE26B_GEOMETRY_READY_CONSUMED" : "ENGINE26B_GEOMETRY_READY_REQUIRED",
      t1Valid ? "TARGET_1_PRESERVED" : "TARGET_1_INVALID",
      t2Valid ? "TARGET_2_PRESERVED" : "TARGET_2_INVALID",
      t3Valid ? "TARGET_3_MIDLINE_TESTING_PRESERVED" : "TARGET_3_INVALID",
      "ENGINE27_READINESS_CONTEXT_ONLY", "ENGINE7_SIZING_CONTEXT_ONLY_FOR_ENGINE9", "NO_RUNNER_REQUIRED",
      testingAllocationAccepted ? "ENGINE7A_TESTING_ALLOCATION_ACCEPTED" : "ENGINE7A_TESTING_ALLOCATION_NOT_ACCEPTED",
      productionAllocationAccepted && "ENGINE7A_PRODUCTION_ALLOCATION_ACCEPTED",
      allocationQualificationSource,
      !orderValid && "INVALID_TARGET_ORDER",
      managementReady ? "ENGINE9_OFFICIAL_PLAN_READY" : "ENGINE9_MANAGEMENT_NOT_READY",
    ]),
    noPermissionCreated: true, noSizingCreated: true, noQuantityCreated: true, noTradeCreated: true,
    noOrderCreated: true, noBrokerOrder: true, noExecution: true, noJournalWrite: true,
    dynamicManagementImplemented: false,
    phase8BImplemented: false,
    generatedAt: new Date().toISOString(),
    // ---- v2 additions ----
    builder: BUILDER,
    planVersion: 1,
    parentPlanId: null,
  };
  return layOut(plan, 3, { targetsValid });
}

// Lay `contracts` onto the targets (R1 / R13 / R9). Pure: returns a new plan object.
function layOut(base, contracts, { targetsValid }) {
  const layout = LAYOUTS[contracts];
  const plan = structuredClone(base);
  const priceOf = Object.fromEntries(plan.officialTargets.map((t) => [t.targetId, t.price]));
  const blocks = layout.blocks.map(([targetId, afterExitAction, allocationPct], i) => ({
    blockId: `BLOCK_${i + 1}`,
    contractId: `CONTRACT_${i + 1}`,
    contracts: 1,
    purpose: BLOCK_PURPOSE[targetId],
    targetId,
    targetPrice: priceOf[targetId],
    sequence: i + 1,
    allocationPct,
    exitAtTargetId: targetId,
    afterExitAction,
    status: priceOf[targetId] == null ? "UNAVAILABLE" : "PLANNED",
  }));
  if (contracts !== 3) {
    plan.officialTargets = plan.officialTargets.map((t) => {
      const block = blocks.find((b) => b.targetId === t.targetId);
      return block
        ? { ...t, contracts: 1, allocationPct: block.allocationPct }
        : { ...t, contracts: 0, allocationPct: 0, status: t.price == null ? "UNAVAILABLE" : layout.unusedStatus };
    });
  }
  plan.openingManagementPlan = {
    planType: "OPENING_OFFICIAL_MANAGEMENT_PLAN",
    lifecycleMode: layout.lifecycleMode,
    contracts,
    officialEntryPrice: plan.officialEntryPrice,
    officialStopPrice: plan.officialStopPrice,
    sharedProtectiveStopPrice: plan.officialStopPrice,
    blocks: blocks.map(({ blockId, contractId, contracts: c, purpose, targetId, targetPrice }) => ({ blockId, contractId, contracts: c, purpose, targetId, targetPrice })),
    totalContracts: contracts,
    runnerExpected: false,
    frozenAtOpening: false,
    dynamicManagementImplemented: false,
  };
  plan.threeBlockManagement = {
    enabled: targetsValid,
    allocationMode: "EXACT_CONTRACTS",
    totalContracts: contracts,
    totalAllocationPct: 100,
    blocks: blocks.map(({ sequence, ...b }) => ({ ...b, sequence })),
    status: targetsValid ? layout.tbmStatus : "WAITING_FOR_VALID_TARGETS",
  };
  plan.contracts = contracts;
  plan.planFingerprint = `E9F-${hash({ planId: plan.planId, contracts, blocks: blocks.map((b) => [b.blockId, b.targetPrice, b.contracts, b.afterExitAction]), stop: plan.officialStopPrice })}`;
  return plan;
}

/**
 * R13 / R14 / Engine 7 owns the count: the official plan for the contract count Engine 7 decided
 * (at the real fill, PR #992). 3 returns the plan unchanged. 2 and 1 return a NEW plan with a new
 * planId and parentPlanId = the 3-contract plan's id (owner Dec 19 19:37).
 * @param {object} plan   a ready 3-contract plan from buildEngine9PlanV2 (or v1, same shape)
 * @param {number} contracts  1, 2 or 3
 */
export function buildEngine9PlanForContracts(plan, contracts) {
  if (!plan?.managementReady || !plan.planId) return { ...plan, planStatus: plan?.planStatus ?? "NOT_READY" };
  if (!SUPPORTED_CONTRACT_COUNTS.includes(contracts)) {
    return { ...structuredClone(plan), managementReady: false, official: false, planStatus: "UNSUPPORTED_CONTRACT_COUNT", blockers: uniq([...(plan.blockers || []), "UNSUPPORTED_CONTRACT_COUNT"]) };
  }
  const parentPlanId = plan.parentPlanId ?? plan.planId;
  const base = { ...structuredClone(plan), parentPlanId: contracts === 3 ? plan.parentPlanId ?? null : parentPlanId, builder: BUILDER };
  const out = layOut(base, contracts, { targetsValid: plan.threeBlockManagement?.enabled !== false });
  if (contracts !== 3) {
    out.planVersion = contracts === 1 ? 3 : 2;
    out.planId = `E9P-${hash({ parentPlanId, contracts, blocks: out.threeBlockManagement.blocks.map((b) => [b.blockId, b.targetId, b.targetPrice, b.contracts]), contractVersion: CONTRACT_VERSION })}`;
    out.planFingerprint = `E9F-${hash({ planId: out.planId, contracts })}`;
    // v1 compatibility flags read by Engine 8 / journal for the 1-contract plan.
    if (contracts === 1) { out.risk40SingleContract = true; out.plannedContracts = 1; }
    if (contracts === 2) { out.plannedContracts = 2; }
  }
  return out;
}

export default buildEngine9PlanV2;
