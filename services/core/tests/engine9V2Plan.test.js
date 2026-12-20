// Engine 9 v2 plan builder (logic/engine9/v2/buildPlan.js).
// 1. Drop-in: for any input, the v2 3-contract plan equals the v1 plan field for field (same planId),
//    apart from the v2 additions and the one deliberate fix (P1 beyond P2 is rejected).
// 2. R13 / R14: 2- and 1-contract plans, new planId with parentPlanId.
import test from "node:test";
import assert from "node:assert/strict";
import { buildEngine9OfficialManagementPlan, toStrategy1SingleContractP1Plan } from "../logic/engine9/v1/buildOfficialManagementPlan.js";
import { buildEngine9PlanV2, buildEngine9PlanForContracts } from "../logic/engine9/v2/buildPlan.js";

const ADDED = ["builder", "planVersion", "parentPlanId", "contracts", "planFingerprint"];
function stripV2(plan) {
  const p = structuredClone(plan);
  for (const k of [...ADDED, "generatedAt"]) delete p[k];
  if (p.threeBlockManagement?.blocks) p.threeBlockManagement.blocks = p.threeBlockManagement.blocks.map(({ sequence, ...b }) => b);
  return p;
}
const v1 = (i) => { const p = buildEngine9OfficialManagementPlan(i); delete p.generatedAt; return p; };

const ID = {
  laneId: "minute", strategyId: "intraday_scalp@10m", candidateId: "E26C-X", zoneId: "E26Z-X", symbol: "ES",
  setupClass: "NEGOTIATED_ZONE_ROTATION", setupGrade: "A+++", identitySetupKey: "NEGOTIATED_ZONE_ROTATION", candidateIdentityVersion: "engine26.strategy1.v2",
};
function inputs({ direction = "LONG", entry = 1000, stop = 950, p1 = 1030, p2 = 1060, p3, locked = true, decision = "PAPER_ALLOW", ready = true, idOverride = {}, sizing = {}, trader = null } = {}) {
  const SNAP = "2099-01-07T16:00:00.000Z";
  return {
    engine26LocationCandidate: { ...ID, direction, snapshotTime: SNAP },
    engine26ProposedGeometry: { ...ID, ...idOverride, direction, snapshotTime: SNAP, geometryReady: ready, proposedEntryPrice: entry, proposedStopPrice: stop, target1Price: p1, target2Price: p2, target3Price: p3 ?? p2 },
    engine7SizingPreview: { ...ID, direction, ...sizing },
    engine6PaperPermission: { decision, direction, allowed: true, locked },
    engine27MinuteDecision: trader,
    engine27MinuteFib: null,
    snapshotTime: SNAP,
  };
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const q = (x) => Math.round(x * 4) / 4;

test("DROP-IN: 3,000 random inputs -> v2 equals v1 field for field (same planId), except P1-beyond-P2", () => {
  let compared = 0;
  let inverted = 0;
  for (let seed = 1; seed <= 3000; seed += 1) {
    const r = rng(seed);
    const direction = r() < 0.5 ? "LONG" : r() < 0.95 ? "SHORT" : "";
    const s = direction === "SHORT" ? -1 : 1;
    const entry = q(900 + r() * 200);
    const stop = r() < 0.9 ? q(entry - s * (5 + r() * 60)) : q(entry + s * 5);
    const p1 = r() < 0.95 ? q(entry + s * (5 + r() * 60)) : null;
    const p2 = r() < 0.95 ? q(entry + s * (10 + r() * 120)) : null;
    const p3 = r() < 0.9 ? p2 : q((p2 ?? entry) + s);
    const sizing = r() < 0.5 ? { threeContractAllocation: { block1Contracts: 1, block2Contracts: 1, block3Contracts: 1 }, productionThreeContractPlanQualified: r() < 0.5 } : {};
    const i = inputs({
      direction, entry, stop, p1, p2, p3, locked: r() < 0.9, ready: r() < 0.9,
      decision: r() < 0.9 ? "PAPER_ALLOW" : "DENY", idOverride: r() < 0.05 ? { zoneId: "OTHER" } : {}, sizing,
      trader: r() < 0.3 ? { ...ID, decisionState: "READY", direction, readiness: { plannerReady: true } } : null,
    });
    const a = v1(i);
    const b = buildEngine9PlanV2(i);
    const bothOnProfitSide = p1 != null && p2 != null && (direction === "LONG" ? p1 > entry && p2 > entry : direction === "SHORT" ? p1 < entry && p2 < entry : false);
    const isInverted = bothOnProfitSide && (direction === "LONG" ? p1 > p2 : p1 < p2);
    if (isInverted) {
      inverted += 1;
      assert.ok(b.blockers.includes("INVALID_TARGET_ORDER"), `seed ${seed}`);
      assert.equal(b.managementReady, false);
      if (a.managementReady) assert.equal(b.planStatus, "INVALID_TARGET_ORDER", `seed ${seed}`);
      continue;
    }
    assert.deepEqual(stripV2(b), a, `seed ${seed}`);
    compared += 1;
  }
  assert.ok(compared > 2000 && inverted > 50, `compared ${compared}, inverted ${inverted}`);
});

test("v2 additions on a ready 3-contract plan", () => {
  const p = buildEngine9PlanV2(inputs());
  assert.equal(p.builder, "engine9.plan.v2");
  assert.equal(p.contracts, 3);
  assert.equal(p.parentPlanId, null);
  assert.match(p.planFingerprint, /^E9F-[0-9a-f]{20}$/);
  assert.deepEqual(p.threeBlockManagement.blocks.map((b) => b.sequence), [1, 2, 3]);
});

test("not Strategy 1 -> no plan (the v1 legacy path is gone)", () => {
  const i = inputs();
  i.engine26LocationCandidate = { ...i.engine26LocationCandidate, strategyId: "other@1m" };
  const p = buildEngine9PlanV2(i);
  assert.equal(p.planStatus, "NOT_STRATEGY1");
  assert.equal(p.managementReady, false);
  assert.equal(p.planId, null);
});

test("R9 / R14: 1-contract plan matches v1's reshape in every field except the new planId + parentPlanId", () => {
  const base = buildEngine9PlanV2(inputs());
  const one = buildEngine9PlanForContracts(base, 1);
  const legacy = toStrategy1SingleContractP1Plan(v1(inputs()));
  assert.notEqual(one.planId, base.planId);
  assert.equal(one.parentPlanId, base.planId);
  assert.equal(one.planVersion, 3);
  const cmp = stripV2(one);
  delete cmp.planId;
  delete legacy.planId;
  assert.deepEqual(cmp, legacy);
  // Deterministic: the same parent always gives the same 1-contract planId.
  assert.equal(buildEngine9PlanForContracts(base, 1).planId, one.planId);
});

test("R13: 2-contract plan — C1 at P1 (arms the lock), C2 at P2 closes; T3 not traded; new planId", () => {
  const base = buildEngine9PlanV2(inputs());
  const two = buildEngine9PlanForContracts(base, 2);
  assert.equal(two.managementReady, true);
  assert.equal(two.contracts, 2);
  assert.equal(two.parentPlanId, base.planId);
  assert.notEqual(two.planId, base.planId);
  assert.notEqual(two.planId, buildEngine9PlanForContracts(base, 1).planId);
  assert.deepEqual(two.threeBlockManagement.blocks.map((b) => [b.blockId, b.targetId, b.targetPrice, b.contracts, b.afterExitAction]), [
    ["BLOCK_1", "T1", 1030, 1, "MOVE_STOP_TO_BREAKEVEN"],
    ["BLOCK_2", "T2", 1060, 1, "CLOSE_REMAINDER"],
  ]);
  assert.equal(two.threeBlockManagement.totalContracts, 2);
  assert.deepEqual(two.officialTargets.map((t) => [t.targetId, t.contracts]), [["T1", 1], ["T2", 1], ["T3", 0]]);
  assert.equal(two.officialStopPrice, 950);
});

test("3 -> unchanged plan; unsupported counts refused; not-ready plans pass through", () => {
  const base = buildEngine9PlanV2(inputs());
  const three = buildEngine9PlanForContracts(base, 3);
  assert.equal(three.planId, base.planId);
  assert.deepEqual(stripV2(three), stripV2(base));
  assert.equal(buildEngine9PlanForContracts(base, 4).planStatus, "UNSUPPORTED_CONTRACT_COUNT");
  assert.equal(buildEngine9PlanForContracts(base, 0).managementReady, false);
  const waiting = buildEngine9PlanV2(inputs({ locked: false }));
  assert.equal(buildEngine9PlanForContracts(waiting, 1).managementReady, false);
});

test("P9 fixed in v2: P1 beyond P2 rejected; P1 = P2 allowed", () => {
  assert.equal(buildEngine9PlanV2(inputs({ p1: 1070, p2: 1060 })).planStatus, "INVALID_TARGET_ORDER");
  assert.equal(buildEngine9PlanV2(inputs({ direction: "SHORT", stop: 1050, p1: 930, p2: 940 })).planStatus, "INVALID_TARGET_ORDER");
  assert.equal(buildEngine9PlanV2(inputs({ p1: 1060, p2: 1060 })).planStatus, "OFFICIAL_PLAN_READY");
});
