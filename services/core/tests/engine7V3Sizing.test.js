// Engine 7 v3 — rule sheet tests (docs/engines/ENGINE7.md, owner-approved Dec 19 2026; #987).
import test from "node:test";
import assert from "node:assert/strict";

import {
  sizeStrategy1Trade,
  readRisk40Config,
  SIZING_RULE,
  SIZING_BASIS,
} from "../logic/engine7/v3/sizingRules.js";
import {
  buildEngine7SizingPreviewV3,
  buildEngine7PositionSizingCompatibilityV3,
} from "../logic/engine7/v3/buildEngine7Sizing.js";
import { ES_PAPER_RISK_CONFIG as MES } from "../config/paperRiskConfig.js";

const T = "2026-12-19T00:00:00.000Z";

const actual = (direction, entryPrice, stopPrice, over = {}) =>
  sizeStrategy1Trade({
    direction,
    entryPrice,
    stopPrice,
    riskConfig: MES,
    rule: SIZING_RULE.RISK40,
    basis: SIZING_BASIS.ACTUAL,
    ...over,
  });

// ---------------------------------------------------------------- RISK40 rule table (§2)

test("RISK40 boundary table, both directions, market and limit", () => {
  const cases = [
    ["LONG", 999.75, 960, 39.75, 3],
    ["LONG", 1000, 960, 40, 3],
    ["LONG", 1000.25, 960, 40.25, 1],
    ["SHORT", 1005.25, 1045, 39.75, 3],
    ["SHORT", 1005, 1045, 40, 3], // limit entry at 1005
    ["SHORT", 1004.75, 1045, 40.25, 1],
  ];
  for (const [dir, entry, stop, pts, n] of cases) {
    const r = actual(dir, entry, stop);
    assert.equal(r.ok, true, `${dir} ${entry}`);
    assert.equal(r.riskPoints, pts);
    assert.equal(r.contracts, n, `${dir} ${pts} pts`);
    assert.equal(r.singleContractP1Only, n === 1);
    assert.equal(r.basis, "ACTUAL");
    assert.equal(r.rule, "RISK40");
  }
});

test("owner-accepted gross risk examples (MES $5/pt)", () => {
  const rows = [
    [30, 3, 450],
    [39.75, 3, 596.25],
    [40, 3, 600],
    [40.25, 1, 201.25],
    [60, 1, 300],
  ];
  for (const [pts, n, gross] of rows) {
    const r = actual("LONG", 7100, 7100 - pts);
    assert.equal(r.contracts, n, `${pts} pts`);
    assert.equal(r.totalRiskGross, gross, `${pts} pts gross`);
    assert.equal(r.rawRiskPerContract, pts * 5);
  }
  // Costs are reported separately and never move the 40.00 line.
  const at40 = actual("LONG", 7100, 7060);
  assert.equal(at40.estimatedRiskPerContract, 204); // 200 + 2.50 slippage + 1.50 commission
  assert.equal(at40.contracts, 3);
});

test("real cases: Dec 17 short, Dec 9 long, Dec 9 short", () => {
  const dec17 = actual("SHORT", 7075.5, 7148);
  assert.equal(dec17.riskPoints, 72.5);
  assert.equal(dec17.contracts, 1);
  assert.equal(dec17.totalRiskGross, 362.5); // was 3 contracts, -1,087.50

  const dec17Planned = actual("SHORT", 7106, 7148, { basis: SIZING_BASIS.PLANNED });
  assert.equal(dec17Planned.riskPoints, 42);
  assert.equal(dec17Planned.contracts, 1);
  assert.equal(dec17Planned.basis, "PLANNED");

  const dec9Long = actual("LONG", 7227, 7168);
  assert.equal(dec9Long.riskPoints, 59);
  assert.equal(dec9Long.contracts, 1);

  const dec9Short = actual("SHORT", 7192, 7244.25);
  assert.equal(dec9Short.riskPoints, 52.25);
  assert.equal(dec9Short.contracts, 1);
});

test("missing or wrong-side stop -> no size, never 3 by default", () => {
  for (const r of [
    actual("LONG", 7100, null),
    actual("LONG", 7100, undefined),
    actual("LONG", 7100, 7110), // stop above a long
    actual("SHORT", 7100, 7090), // stop below a short
    actual("LONG", 7100, 7100), // zero distance
    actual("SIDEWAYS", 7100, 7090),
  ]) {
    assert.equal(r.ok, false);
    assert.equal(r.contracts, 0);
    assert.ok(r.reasons.length > 0);
  }
});

test("strict config: no ES $50 fallback, booleans are not numbers", () => {
  const missing = readRisk40Config({ ...MES, dollarsPerPoint: undefined });
  assert.equal(missing.valid, false);
  assert.ok(missing.reasonCodes.includes("ENGINE7_RISK40_REQUIRES_5_DOLLARS_PER_POINT"));

  const bool = readRisk40Config({ ...MES, dollarsPerPoint: true });
  assert.equal(bool.valid, false);

  const r = actual("LONG", 7100, 7060, { riskConfig: { ...MES, dollarsPerPoint: undefined } });
  assert.equal(r.ok, false);
  assert.equal(r.contracts, 0);

  assert.equal(readRisk40Config(MES).config.dollarsPerPoint, 5);
});

test("RISK40 config is strict: MES, $5/pt, min 1, max 3; no budget needed (ChatGPT #987 finding 2)", () => {
  const bad = [
    [{ ...MES, dollarsPerPoint: 50 }, "ENGINE7_RISK40_REQUIRES_5_DOLLARS_PER_POINT"],
    [{ ...MES, instrument: "ES" }, "ENGINE7_RISK40_REQUIRES_MES"],
    [{ ...MES, instrument: undefined }, "ENGINE7_RISK40_REQUIRES_MES"],
    [{ ...MES, maximumContracts: 2 }, "ENGINE7_RISK40_REQUIRES_MAXIMUM_3_CONTRACTS"],
    [{ ...MES, maximumContracts: 5 }, "ENGINE7_RISK40_REQUIRES_MAXIMUM_3_CONTRACTS"],
    [{ ...MES, minimumContracts: 2 }, "ENGINE7_RISK40_REQUIRES_MINIMUM_1_CONTRACT"],
    [{ ...MES, dollarsPerPoint: "5" }, null], // numeric string 5 is still $5 (accepted)
  ];
  for (const [cfg, reason] of bad) {
    const r = actual("LONG", 7100, 7080, { riskConfig: cfg });
    if (reason === null) { assert.equal(r.ok, true); continue; }
    assert.equal(r.ok, false, JSON.stringify(cfg));
    assert.equal(r.contracts, 0);
    assert.ok(r.reasons.includes(reason), `${reason} in ${r.reasons}`);
  }
  const noBudget = { ...MES };
  delete noBudget.riskBudgetDollars;
  assert.equal(actual("LONG", 7100, 7080, { riskConfig: noBudget }).contracts, 3, "RISK40 does not use the legacy budget");
  // Any other rule name is refused (there is only one rule).
  assert.equal(sizeStrategy1Trade({ direction: "LONG", entryPrice: 7100, stopPrice: 7080, riskConfig: MES, rule: "BUDGET_FLOOR" }).ok, false);
});

// ---------------------------------------------------------------- planned preview (engine7SizingPreview)

const geo = (direction, entry, stop, extra = {}) => ({
  strategyId: "intraday_scalp@10m",
  symbol: "ES",
  direction,
  proposedEntryPrice: entry,
  proposedStopPrice: stop,
  proposedStopDistancePoints: Math.abs(entry - stop),
  candidateId: "C1",
  zoneId: "Z1",
  snapshotTime: T,
  ...extra,
});
const preview = (g, over = {}) =>
  buildEngine7SizingPreviewV3({ engine26ProposedGeometry: g, riskConfig: MES, snapshotTime: T, ...over });

test("planned preview uses the owner's 40-point rule; no $1,000 anywhere", () => {
  const rows = [
    ["LONG", 7100, 7060, 3, 600, 612], // 40.00
    ["LONG", 7100, 7059.75, 1, 201.25, 205.25], // 40.25
    ["SHORT", 7106, 7148, 1, 210, 214], // Dec 17 planned 42 pts
    ["SHORT", 7106, 7136, 3, 450, 462], // 30 pts
    ["LONG", 7100, 7032, 1, 340, 344], // 68 pts (widest planned stop today) -> 1, never 2
    ["LONG", 7100, 6900, 1, 1000, 1004], // 200 pts -> still 1 (the old $1,000 rule gave 0)
  ];
  for (const [dir, e, st, n, gross, est] of rows) {
    const o = preview(geo(dir, e, st));
    const tag = `${dir} ${Math.abs(e - st)} pts`;
    assert.equal(o.status, "FINAL_SIZE_READY", tag);
    assert.equal(o.finalContracts, n, tag);
    assert.equal(o.totalRiskGross, gross, tag);
    assert.equal(o.estimatedTotalRiskDollars, est, tag);
    assert.equal(o.finalSizingMode, "RISK40");
    assert.equal(o.sizingRule, "RISK40");
    assert.equal(o.sizingBasis, "PLANNED");
    assert.equal(o.allowed, true);
    assert.equal(o.executableSizing, true);
    assert.equal(o.riskBudgetDollars, null);
    assert.equal(o.productionRiskBudgetDollars, null);
    assert.equal(o.productionThreeContractPlanQualified, n === 3);
    assert.equal(o.singleContractP1Only, n === 1);
    assert.deepEqual(
      [o.threeContractAllocation.block1Contracts, o.threeContractAllocation.block2Contracts, o.threeContractAllocation.block3Contracts, o.threeContractAllocation.totalContracts],
      n === 3 ? [1, 1, 1, 3] : [1, 0, 0, 1]
    );
    assert.equal(o.testingDataCollectionMode, false);
  }
});

test("planned preview: invalid geometry or config is never sized", () => {
  const cases = [
    [geo("LONG", 7100, 7110), "SIZING_GEOMETRY_INVALID"], // stop above a long
    [geo("LONG", 7100, null, { proposedStopDistancePoints: 10 }), "SIZING_GEOMETRY_INVALID"],
    [geo("LONG", 7100, 7060, { proposedStopDistancePoints: null }), "SIZING_GEOMETRY_INVALID"],
    [geo("LONG", 7100, 7060, { proposedStopDistancePoints: 45 }), "SIZING_GEOMETRY_INVALID"], // distance mismatch
    [geo(null, 7100, 7060), "SIZING_GEOMETRY_INVALID"],
  ];
  for (const [g, status] of cases) {
    const o = preview(g);
    assert.equal(o.status, status, JSON.stringify(g));
    assert.equal(o.finalContracts, 0);
    assert.equal(o.allowed, false);
  }
  const bad = preview(geo("LONG", 7100, 7060), { riskConfig: { ...MES, dollarsPerPoint: 50 } });
  assert.equal(bad.status, "RISK_CONFIG_INVALID");
  assert.equal(bad.finalContracts, 0);
  assert.equal(preview(geo("LONG", 7100, 7060), { riskConfig: null }).status, "RISK_CONFIG_MISSING");
});

test("compatibility publication carries the same decision with Engine 9 provenance", () => {
  const o = preview(geo("SHORT", 7106, 7136));
  const plan = { planId: "P-1", officialEntryPrice: 7106, officialStopPrice: 7136, officialTargets: [], planStatus: "OFFICIAL_PLAN_READY", managementReady: true, official: true };
  const c = buildEngine7PositionSizingCompatibilityV3({ engine7Sizing: o, engine9OfficialManagementPlan: plan });
  assert.equal(c.finalContracts, 3);
  assert.equal(c.planId, "P-1");
  assert.equal(c.engine9Official, true);
  assert.equal(c.mode, "POSITION_SIZING");
  assert.ok(c.reasonCodes.includes("ENGINE7_SINGLE_SIZING_DECISION_PUBLISHED"));
});

test("missing geometry and out-of-scope geometry are never sized", () => {
  const none = buildEngine7SizingPreviewV3({ engine26ProposedGeometry: null, riskConfig: MES, snapshotTime: T });
  assert.equal(none.status, "PROPOSED_GEOMETRY_UNAVAILABLE");
  assert.notEqual(none.allowed, true);
  assert.equal(none.executableSizing, false);
  assert.equal(none.finalContracts, undefined);

  const other = buildEngine7SizingPreviewV3({
    engine26ProposedGeometry: { strategyId: "subminute_scalp@10m", symbol: "ES", direction: "LONG", proposedEntryPrice: 7100, proposedStopPrice: 7090, proposedStopDistancePoints: 10 },
    riskConfig: MES,
    snapshotTime: T,
  });
  assert.equal(other.status, "PROPOSED_GEOMETRY_NOT_STRATEGY1");
  assert.notEqual(other.allowed, true);
  assert.equal(other.executableSizing, false);
});

test("sizeStrategy1ActualEntry: Engine 7 owns rule and config; caller gives only the trade", async () => {
  const { sizeStrategy1ActualEntry } = await import("../logic/engine7/v3/strategy1ActualEntry.js");
  const three = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1005, stopPrice: 1045 });
  assert.equal(three.contracts, 3);
  assert.equal(three.rule, "RISK40");
  assert.equal(three.basis, "ACTUAL");
  assert.equal(three.totalRiskGross, 600);
  const one = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 7075.5, stopPrice: 7148 });
  assert.equal(one.contracts, 1);
  assert.equal(one.totalRiskGross, 362.5);
  assert.equal(sizeStrategy1ActualEntry({ direction: "LONG", entryPrice: 1000, stopPrice: null }).ok, false);
});
