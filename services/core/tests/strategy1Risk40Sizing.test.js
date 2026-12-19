// Strategy 1 40-point rule (owner Dec 9 2026, built Dec 19): risk <= 40 pts -> 3 contracts,
// > 40 pts -> 1 contract (P1 only), no valid stop -> no trade. Switch STRATEGY1_RISK40_SIZING_ENABLED.
// Synthetic prices only.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { buildEngine7ProposedSizingPreview } from "../logic/engine7/v2/buildProposedSizingPreview.js";
import { buildEngine9OfficialManagementPlan } from "../logic/engine9/v1/buildOfficialManagementPlan.js";

const ENV0 = { ...process.env };
afterEach(() => {
  for (const k of ["STRATEGY1_RISK40_SIZING_ENABLED", "ENGINE_STRATEGY1_PAPER_DATA_COLLECTION"]) {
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
const RISK = { instrument: "ES", riskBudgetDollars: 250, dollarsPerPoint: 50, minimumContracts: 1, maximumContracts: 5,
  roundingRule: "FLOOR", estimatedSlippagePointsPerSide: 0.25, commissionDollarsPerContractRoundTrip: 5, paperOnly: true };

function size(risk) {
  process.env.ENGINE_STRATEGY1_PAPER_DATA_COLLECTION = "1";
  return buildEngine7ProposedSizingPreview({
    engine26ProposedGeometry: geometry(risk), engine6PaperPermission: PERMISSION,
    engine27MinuteReadiness: READY, riskConfig: RISK, snapshotTime: T,
  });
}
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

test("switch OFF: unchanged — 3 contracts even at 60 pts", () => {
  delete process.env.STRATEGY1_RISK40_SIZING_ENABLED;
  const s = size(60);
  assert.equal(s.finalContracts, 3);
  assert.equal(s.risk40.enabled, false);
  assert.equal(plan(60, s).openingManagementPlan.blocks.length, 3);
});

test("switch ON: exactly 40.00 pts -> 3 contracts, 3-block plan", () => {
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = "1";
  const s = size(40);
  assert.equal(s.risk40.riskPoints, 40);
  assert.equal(s.finalContracts, 3);
  assert.equal(s.risk40.singleContract, false);
  assert.equal(s.threeContractAllocation.totalContracts, 3);
  const p = plan(40, s);
  assert.equal(p.managementReady, true);
  assert.deepEqual(p.threeBlockManagement.blocks.map((b) => b.contracts), [1, 1, 1]);
});

test("switch ON: 40.25 pts -> 1 contract, P1-only plan that closes the trade", () => {
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = "1";
  const s = size(40.25);
  assert.equal(s.finalContracts, 1);
  assert.equal(s.risk40.singleContract, true);
  assert.deepEqual(
    [s.threeContractAllocation.block1Contracts, s.threeContractAllocation.block2Contracts, s.threeContractAllocation.block3Contracts, s.threeContractAllocation.totalContracts],
    [1, 0, 0, 1]);
  assert.ok(s.reasonCodes.includes("ENGINE7_RISK_OVER_40_SINGLE_CONTRACT"));
  const p = plan(40.25, s);
  assert.equal(p.managementReady, true);
  assert.equal(p.risk40SingleContract, true);
  assert.equal(p.plannedContracts, 1);
  assert.equal(p.threeBlockManagement.totalContracts, 1);
  assert.equal(p.threeBlockManagement.blocks.length, 1);
  assert.equal(p.threeBlockManagement.blocks[0].targetId, "T1");
  assert.equal(p.threeBlockManagement.blocks[0].targetPrice, 1100);
  assert.equal(p.threeBlockManagement.blocks[0].afterExitAction, "CLOSE_REMAINDER");
  assert.equal(p.openingManagementPlan.blocks.length, 1);
  assert.equal(p.openingManagementPlan.totalContracts, 1);
  assert.deepEqual(p.officialTargets.map((t) => t.contracts), [1, 0, 0]);
});

test("switch ON: a big stop (90 pts) -> 1 contract", () => {
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = "1";
  assert.equal(size(90).finalContracts, 1);
});

test("switch ON: missing stop -> no trade (0 contracts), never 3 by default", () => {
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = "1";
  const s = size(null);
  assert.equal(s.finalContracts, 0);
  assert.notEqual(s.finalSizingReady, true);
  assert.equal(s.allowed, false);
});

test("switch ON: a 1-contract size whose identity doesn't match is never planned", () => {
  process.env.STRATEGY1_RISK40_SIZING_ENABLED = "1";
  const s = size(55);
  assert.equal(s.finalContracts, 1);
  const p = plan(55, { ...s, candidateId: "SOMEONE-ELSE" });
  assert.equal(p.managementReady, false);
  assert.ok(p.blockers.includes("ENGINE7_SINGLE_CONTRACT_IDENTITY_MISMATCH"));
});
