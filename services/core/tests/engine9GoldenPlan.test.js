// Engine 9 GOLDEN plan output (rebuild Stage 1, #986).
//
// Pins the Strategy 1 plan fields that Engines 7, 8 and 10, 28A, Trader View, Daily Review,
// What-If, GoLimit and Owner Exit read today (see docs/engines/ENGINE9.md). Plan v2 must
// produce the same values for these fields (new fields may be ADDED, never changed).
// Expected values are written by hand from the inputs, not captured from the code.
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEngine9OfficialManagementPlan,
  toStrategy1SingleContractP1Plan,
} from "../logic/engine9/v1/buildOfficialManagementPlan.js";

const IDENTITY = Object.freeze({
  laneId: "minute",
  strategyId: "intraday_scalp@10m",
  candidateId: "E26C-GOLD",
  zoneId: "E26Z-GOLD",
  symbol: "ES",
  setupClass: "NEGOTIATED_ZONE_ROTATION",
  setupGrade: "A+++",
  identitySetupKey: "NEGOTIATED_ZONE_ROTATION",
  candidateIdentityVersion: "engine26.strategy1.v2",
});
const SNAP = "2099-01-07T16:00:00.000Z";

function inputs({ direction, entry, stop, p1, p2, locked = true }) {
  return {
    engine26LocationCandidate: { ...IDENTITY, direction, snapshotTime: SNAP },
    engine26ProposedGeometry: {
      ...IDENTITY, direction, snapshotTime: SNAP, geometryReady: true, candidateIdentityPreserved: true,
      proposedEntryPrice: entry, proposedStopPrice: stop, proposedStopDistancePoints: Math.abs(entry - stop),
      target1Price: p1, target2Price: p2, target3Price: p2,
    },
    engine7SizingPreview: { ...IDENTITY, direction },
    engine6PaperPermission: { decision: "PAPER_ALLOW", direction, allowed: true, locked },
    engine27MinuteDecision: null,
    engine27MinuteFib: null,
    snapshotTime: SNAP,
  };
}

// The consumer-facing slice of the plan.
function slice(plan) {
  return {
    planStatus: plan.planStatus,
    managementReady: plan.managementReady,
    official: plan.official,
    direction: plan.direction,
    candidateId: plan.candidateId,
    zoneId: plan.zoneId,
    officialEntryPrice: plan.officialEntryPrice,
    officialStopPrice: plan.officialStopPrice,
    officialStopDistancePoints: plan.officialStopDistancePoints,
    targets: plan.officialTargets.map((t) => ({ targetId: t.targetId, price: t.price, contracts: t.contracts })),
    blocks: plan.threeBlockManagement.blocks.map((b) => ({
      blockId: b.blockId, contracts: b.contracts, targetId: b.targetId, targetPrice: b.targetPrice, afterExitAction: b.afterExitAction,
    })),
    runnerEnabled: plan.runnerPlan.enabled,
  };
}

const LONG_BLOCKS = [
  { blockId: "BLOCK_1", contracts: 1, targetId: "T1", targetPrice: 1030, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
  { blockId: "BLOCK_2", contracts: 1, targetId: "T2", targetPrice: 1060, afterExitAction: "HOLD_FINAL_CONTRACT_TO_MIDLINE" },
  { blockId: "BLOCK_3", contracts: 1, targetId: "T3", targetPrice: 1060, afterExitAction: "CLOSE_REMAINDER" },
];

test("P1 LONG standard plan: stop, P1, P2 = P3, three 1-contract blocks, no runner (R1-R3)", () => {
  const plan = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 950, p1: 1030, p2: 1060 }));
  assert.deepEqual(slice(plan), {
    planStatus: "OFFICIAL_PLAN_READY", managementReady: true, official: true, direction: "LONG",
    candidateId: "E26C-GOLD", zoneId: "E26Z-GOLD",
    officialEntryPrice: 1000, officialStopPrice: 950, officialStopDistancePoints: 50,
    targets: [
      { targetId: "T1", price: 1030, contracts: 1 },
      { targetId: "T2", price: 1060, contracts: 1 },
      { targetId: "T3", price: 1060, contracts: 1 },
    ],
    blocks: LONG_BLOCKS,
    runnerEnabled: false,
  });
  assert.match(plan.planId, /^E9P-[0-9a-f]{20}$/);
});

test("P2 SHORT standard plan mirrors LONG", () => {
  const plan = buildEngine9OfficialManagementPlan(inputs({ direction: "SHORT", entry: 1000, stop: 1050, p1: 970, p2: 940 }));
  const s = slice(plan);
  assert.equal(s.planStatus, "OFFICIAL_PLAN_READY");
  assert.equal(s.officialStopPrice, 1050);
  assert.equal(s.officialStopDistancePoints, 50);
  assert.deepEqual(s.targets.map((t) => t.price), [970, 940, 940]);
});

test("P3 planId is stable: same inputs -> same planId; a different stop -> a different planId", () => {
  const a = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 950, p1: 1030, p2: 1060 }));
  const b = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 950, p1: 1030, p2: 1060 }));
  const c = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 949, p1: 1030, p2: 1060 }));
  assert.equal(a.planId, b.planId);
  assert.notEqual(a.planId, c.planId);
});

test("P4 no locked Engine 6 GO -> not official, no planId", () => {
  const plan = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 950, p1: 1030, p2: 1060, locked: false }));
  assert.equal(plan.planStatus, "WAITING_FOR_ENGINE6_LOCKED_GO");
  assert.equal(plan.managementReady, false);
  assert.equal(plan.planId, null);
});

test("P5 stop on the wrong side -> INVALID_STOP_GEOMETRY", () => {
  const plan = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 1010, p1: 1030, p2: 1060 }));
  assert.equal(plan.planStatus, "INVALID_STOP_GEOMETRY");
  assert.equal(plan.managementReady, false);
});

test("P6 40-pt reshape (R9): 1 contract, BLOCK_1 only at P1 closing the trade; T2/T3 kept for reference with 0 contracts", () => {
  const plan = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 950, p1: 1030, p2: 1060 }));
  const one = toStrategy1SingleContractP1Plan(plan);
  assert.deepEqual(one.threeBlockManagement.blocks.map((b) => ({
    blockId: b.blockId, contracts: b.contracts, targetPrice: b.targetPrice, afterExitAction: b.afterExitAction,
  })), [{ blockId: "BLOCK_1", contracts: 1, targetPrice: 1030, afterExitAction: "CLOSE_REMAINDER" }]);
  assert.deepEqual(one.officialTargets.map((t) => [t.targetId, t.contracts]), [["T1", 1], ["T2", 0], ["T3", 0]]);
  assert.equal(one.officialStopPrice, 950);
  assert.equal(one.plannedContracts, 1);
  assert.equal(one.risk40SingleContract, true);
  // The input plan is never changed.
  assert.equal(plan.threeBlockManagement.blocks.length, 3);
});

// Documents today's behaviour that plan v2 changes on purpose (audit M2 / decision D3).
test("P7 today: the 1-contract plan keeps the 3-contract planId (v2 adds planFingerprint + planVersion)", () => {
  const plan = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 950, p1: 1030, p2: 1060 }));
  const one = toStrategy1SingleContractP1Plan(plan);
  assert.equal(one.planId, plan.planId);
});

// Engine 26B allows T1 = T2 (equal after tick rounding). Keep it allowed (design v2, item I).
test("P8 P1 equal to P2 is allowed", () => {
  const plan = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 950, p1: 1060, p2: 1060 }));
  assert.equal(plan.planStatus, "OFFICIAL_PLAN_READY");
});

// Audit M4 / design v2 item I: Engine 9 must reject P1 beyond P2 itself (Engine 26B also checks).
test("P9 P1 beyond P2 is rejected (LONG P1 > P2)",
  { todo: "v1 only. FIXED in v2 buildPlan (engine9V2Plan.test.js P9)" },
  () => {
    const plan = buildEngine9OfficialManagementPlan(inputs({ direction: "LONG", entry: 1000, stop: 950, p1: 1070, p2: 1060 }));
    assert.equal(plan.planStatus, "INVALID_TARGET_ORDER");
    assert.equal(plan.managementReady, false);
  });
