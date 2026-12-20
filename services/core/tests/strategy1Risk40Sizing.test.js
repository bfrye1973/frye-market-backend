// Strategy 1 40-point rule (owner Dec 9 2026; Dec 19 14:15: risk from the REAL entry, decided by
// Engine 7 at the fill, called by Engine 8). Engine 7's planned preview uses the same rule on the
// planned entry (owner Dec 20: the $1,000 rule is removed). One stop number: Engine 3 v8's shown stop is
// the trade's stop (a difference never blocks). Engine 9 helper: the P1-only plan.
// Switch STRATEGY1_RISK40_SIZING_ENABLED. Synthetic prices only.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { buildEngine7SizingPreviewV3 } from "../logic/engine7/v3/buildEngine7Sizing.js";
import { ES_PAPER_RISK_CONFIG as RISK } from "../config/paperRiskConfig.js";
import { withEngine3StopForTrade } from "../logic/strategy1/engine3StopForTrade.js";
import { buildEngine9OfficialManagementPlan, toStrategy1SingleContractP1Plan } from "../logic/engine9/v1/buildOfficialManagementPlan.js";

const ENV0 = { ...process.env };
afterEach(() => {
  for (const k of ["STRATEGY1_RISK40_SIZING_ENABLED"]) {
    if (ENV0[k] === undefined) delete process.env[k]; else process.env[k] = ENV0[k];
  }
});

const IDENTITY = Object.freeze({
  laneId: "minute",
  strategyId: "intraday_scalp@10m",
  candidateId: "E26C-R40",
  zoneId: "E26Z-R40",
  symbol: "ES",
  setupClass: "NEGOTIATED_ZONE_ROTATION",
  setupGrade: "A+++",
  identitySetupKey: "NEGOTIATED_ZONE_ROTATION",
  candidateIdentityVersion: "engine26.strategy1.v2",
});
const T = "2099-01-05T15:00:00.000Z";

// LONG at 1000 with a stop `risk` points below. Targets 1100 / 1120 / 1120.
function geometry(risk) {
  const entry = 1000;
  const stop = risk == null ? null : entry - risk;
  return {
    ...IDENTITY,
    active: true,
    direction: "LONG",
    setupType: "NEGOTIATED_ZONE_ROTATION",
    snapshotTime: T,
    geometryReady: true,
    candidateIdentityPreserved: true,
    proposedEntryPrice: entry,
    proposedStopPrice: stop,
    proposedStopDistancePoints: risk,
    target1Price: 1100,
    target2Price: 1120,
    target3Price: 1120,
    proposedTargets: [
      { sequence: 1, price: 1100, purpose: "TARGET_1_ZONE_TOUCH" },
      { sequence: 2, price: 1120, purpose: "TARGET_2_ZONE_MIDLINE" },
      { sequence: 3, price: 1120, purpose: "THIRD_PROFIT_TARGET_ZONE_MIDLINE_TESTING", runnerHandoffRequired: false },
    ],
    testingExitLifecycle: {
      active: true, mode: "SIMPLIFIED_THREE_BLOCK_TESTING",
      block1: { price: 1100 }, block2: { price: 1120 }, block3: { price: 1120 }, remainingRunnerExpected: false,
    },
  };
}
const PERMISSION = { ...IDENTITY, direction: "LONG", setupType: "NEGOTIATED_ZONE_ROTATION", snapshotTime: T,
  decision: "FAST_INTRADAY_PAPER_ALLOW", allowed: true, locked: true, planningAllowed: true, sizeMultiplier: 1 };
const READY = { ...IDENTITY, direction: "LONG", setupType: "NEGOTIATED_ZONE_ROTATION", snapshotTime: T,
  decisionState: "READY", reactionReady: true, participationReady: true, permissionReady: true, plannerReady: true, invalidated: false };

function size(risk) {
  return buildEngine7SizingPreviewV3({
    engine26ProposedGeometry: geometry(risk), engine6PaperPermission: PERMISSION,
    engine27MinuteReadiness: READY, riskConfig: RISK, snapshotTime: T,
  });
}
const v8 = (stopShown, side = "LONG", active = true) => ({ go: { active, side, stopShown } });
function plan(risk, sizing) {
  return buildEngine9OfficialManagementPlan({
    engine26LocationCandidate: { ...IDENTITY, direction: "LONG", snapshotTime: T },
    engine26ProposedGeometry: geometry(risk),
    engine7SizingPreview: sizing,
    engine6PaperPermission: PERMISSION,
    engine27MinuteDecision: { ...IDENTITY, direction: "LONG", decisionState: "READY",
      readiness: { reactionReady: true, participationReady: true, permissionReady: true, plannerReady: true, invalidated: false } },
    engine27MinuteFib: null,
    snapshotTime: T,
  });
}

test("Engine 7 planned preview: the owner's 40-point rule on the planned entry, switch ON or OFF", () => {
  for (const flag of [undefined, "1"]) {
    if (flag === undefined) delete process.env.STRATEGY1_RISK40_SIZING_ENABLED;
    else process.env.STRATEGY1_RISK40_SIZING_ENABLED = flag;
    assert.equal(size(40).finalContracts, 3, `40.00 -> 3 (switch ${flag})`);
    assert.equal(size(40.25).finalContracts, 1, `40.25 -> 1 (switch ${flag})`);
    assert.equal(size(60).finalContracts, 1, `60 -> 1, never the old $1,000 rule's 3 (switch ${flag})`);
    assert.equal(size(60).riskBudgetDollars, null);
  }
});

test("Engine 7 never reads Engine 3: a stop difference is not Engine 7's business and never blocks", () => {
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = "1";
  const s = buildEngine7SizingPreviewV3({ engine26ProposedGeometry: geometry(40), riskConfig: RISK, snapshotTime: T, engine3V8: v8(959.75) });
  assert.equal(s.finalContracts, 3);
  assert.equal(s.proposedStopPrice, 960, "Engine 7 sizes the stop it is given");
  assert.equal(s.risk40, undefined, "the #983 risk40 record is gone with Engine 7 v2");
});

test("one stop number: the trade takes Engine 3 v8's shown stop; plan stop only when Engine 3 shows none", () => {
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = "1";
  const g = geometry(40); // LONG entry 1000, plan stop 960
  const r = withEngine3StopForTrade(g, v8(957.5));
  assert.equal(r.proposedStopPrice, 957.5);
  assert.equal(r.proposedStopDistancePoints, 42.5);
  assert.equal(r.strategy1StopSource.source, "ENGINE3_V8_REPLACED_ENGINE26B");
  assert.equal(r.strategy1StopSource.engine26bStop, 960);
  assert.equal(g.proposedStopPrice, 960, "input untouched");
  const s = buildEngine7SizingPreviewV3({ engine26ProposedGeometry: r, engine6PaperPermission: PERMISSION,
    engine27MinuteReadiness: READY, riskConfig: RISK, snapshotTime: T });
  assert.equal(s.proposedStopPrice, 957.5, "Engine 7 sizes the trade's one stop");
  assert.equal(s.finalContracts, 1, "42.5 pts planned -> 1 (the real fill decides the trade)");
  assert.equal(withEngine3StopForTrade(g, v8(960)).strategy1StopSource.source, "ENGINE3_V8_EQUALS_ENGINE26B");
  assert.equal(withEngine3StopForTrade(g, null).proposedStopPrice, 960);
  assert.equal(withEngine3StopForTrade(g, v8(957.5, "LONG", false)).proposedStopPrice, 960);
  assert.equal(withEngine3StopForTrade(g, v8(1050, "SHORT")).proposedStopPrice, 960);
  assert.equal(withEngine3StopForTrade(g, v8(1010)).proposedStopPrice, 960, "a stop above a LONG entry is never used");
});

test("one stop number: switch OFF -> geometry unchanged (same object)", () => {
  delete process.env.STRATEGY1_RISK40_SIZING_ENABLED;
  const g = geometry(40);
  assert.equal(withEngine3StopForTrade(g, v8(957.5)), g);
});

test("switch ON: missing stop -> no trade", () => {
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = "1";
  const s = size(null);
  assert.equal(s.finalContracts, 0);
  assert.notEqual(s.finalSizingReady, true);
});

test("Engine 9 P1-only plan: one block at T1 that closes the trade; T2/T3 kept with 0 contracts; input untouched", () => {
  delete process.env.STRATEGY1_RISK40_SIZING_ENABLED;
  const p = plan(40, size(40));
  assert.equal(p.managementReady, true);
  const one = toStrategy1SingleContractP1Plan(p);
  assert.equal(one.threeBlockManagement.blocks.length, 1);
  assert.equal(one.threeBlockManagement.blocks[0].targetId, "T1");
  assert.equal(one.threeBlockManagement.blocks[0].targetPrice, 1100);
  assert.equal(one.threeBlockManagement.blocks[0].contracts, 1);
  assert.equal(one.threeBlockManagement.blocks[0].afterExitAction, "CLOSE_REMAINDER");
  assert.equal(one.threeBlockManagement.totalContracts, 1);
  assert.equal(one.openingManagementPlan.blocks.length, 1);
  assert.equal(one.openingManagementPlan.totalContracts, 1);
  assert.deepEqual(one.officialTargets.map((t) => t.contracts), [1, 0, 0]);
  assert.equal(one.officialTargets[1].status, "NOT_TRADED_RISK_OVER_40");
  assert.equal(p.threeBlockManagement.blocks.length, 3, "input not changed");
});
