// Engine 8 applies Engine 7's ACTUAL size in one place (#987). Every plan copy on the ticket must agree
// with Engine 7's count; risk basis = Engine 7's ACTUAL numbers; planned Engine 7 copies untouched.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e8-actual-"));
process.env.ENGINE8_PAPER_DATA_DIR = dir;
process.env.TRADE_JOURNAL_DIR = path.join(dir, "journal");
process.env.NODE_ENV = "test";
const { withEngine7ActualSize } = await import("../logic/trading/engine8Paper.js");
const { sizeStrategy1ActualEntry } = await import("../logic/engine7/v3/strategy1ActualEntry.js");
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const blocks3 = () => [
  { blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: 950, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
  { blockId: "BLOCK_2", targetId: "T2", contracts: 1, targetPrice: 930, afterExitAction: "HOLD_FINAL_CONTRACT_TO_MIDLINE" },
  { blockId: "BLOCK_3", targetId: "T3", contracts: 1, targetPrice: 930, afterExitAction: "CLOSE_REMAINDER" },
];
const targets3 = () => [{ targetId: "T1", price: 950, contracts: 1 }, { targetId: "T2", price: 930, contracts: 1 }, { targetId: "T3", price: 930, contracts: 1 }];
const plan = () => ({ planId: "P", officialTargets: targets3(), threeBlockManagement: { enabled: true, totalContracts: 3, blocks: blocks3() } });
const ticket = (q = 3) => ({
  strategyId: "intraday_scalp@10m", assetType: "FUTURES", intent: "ENTRY", direction: "SHORT", side: "SELL",
  qty: q, contracts: q, requestedQuantity: q, stop: { price: 1072.5 },
  engine7: { finalContracts: 3, estimatedTotalRiskDollars: 642 }, engine7PositionSizing: { finalContracts: 3, estimatedTotalRiskDollars: 642 },
  engine7FinalContracts: 3, estimatedTotalRiskDollars: 642, frozenOpeningRiskDollars: 642,
  officialTargets: targets3(), targets: targets3(), threeBlockManagement: { enabled: true, totalContracts: 3, blocks: blocks3() }, blocks: blocks3(),
  engine9OfficialManagementPlan: plan(), openingPlan: plan(), sourceSignal: { engine9OfficialManagementPlan: plan() },
});
const sum = (bs) => bs.reduce((n, b) => n + b.contracts, 0);

test("1 contract: every plan copy is P1-only; risk = Engine 7 ACTUAL; planned copies untouched", () => {
  const actual = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1000, stopPrice: 1072.5 }); // 72.5 pts
  assert.equal(actual.contracts, 1);
  const r = withEngine7ActualSize(ticket(3), actual);
  assert.equal(r.ok, true);
  const t = r.ticket;
  assert.equal(t.qty, 1); assert.equal(t.contracts, 1); assert.equal(t.requestedQuantity, 1);
  for (const blocks of [t.threeBlockManagement.blocks, t.blocks, t.engine9OfficialManagementPlan.threeBlockManagement.blocks,
    t.openingPlan.threeBlockManagement.blocks, t.sourceSignal.engine9OfficialManagementPlan.threeBlockManagement.blocks]) {
    assert.equal(blocks.length, 1); assert.equal(blocks[0].targetId, "T1"); assert.equal(sum(blocks), 1);
    assert.equal(blocks[0].afterExitAction, "CLOSE_REMAINDER");
  }
  for (const tg of [t.targets, t.officialTargets, t.engine9OfficialManagementPlan.officialTargets]) {
    assert.deepEqual(tg.map((x) => x.contracts), [1, 0, 0]);
  }
  assert.equal(t.engine7FinalContracts, 1);
  assert.equal(t.rawRiskPerContract, 362.5);
  assert.equal(t.estimatedTotalRiskDollars, 366.5); // 362.50 + 2.50 slippage + 1.50 commission
  assert.equal(t.frozenOpeningRiskDollars, 366.5);
  assert.equal(t.engine7ActualSizing.basis, "ACTUAL");
  assert.equal(t.engine7.finalContracts, 3, "planned preview copy is kept as PLANNED");
  assert.equal(t.engine7PositionSizing.estimatedTotalRiskDollars, 642);
});

test("3 contracts from a planned 1: plan kept, quantity back to 3, risk = Engine 7 ACTUAL", () => {
  const actual = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1000, stopPrice: 1030 });
  const r = withEngine7ActualSize(ticket(1), actual);
  assert.equal(r.ok, true);
  assert.equal(r.ticket.qty, 3); assert.equal(r.ticket.contracts, 3);
  assert.equal(sum(r.ticket.threeBlockManagement.blocks), 3);
  assert.equal(r.ticket.estimatedTotalRiskDollars, 462); // 3 x (150 + 4)
});

test("fails closed: plan holds a different count, or a size change with no plan", () => {
  const three = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1000, stopPrice: 1030 });
  const t = ticket(3);
  t.threeBlockManagement.blocks = [blocks3()[0]];
  const mm = withEngine7ActualSize(t, three);
  assert.equal(mm.ok, false); assert.equal(mm.reason, "REJECTED_SIZE_PLAN_MISMATCH"); assert.equal(mm.details.plannedContracts, 1);

  const one = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1000, stopPrice: 1072.5 });
  const noPlan = ticket(3); delete noPlan.threeBlockManagement;
  const np = withEngine7ActualSize(noPlan, one);
  assert.equal(np.ok, false); assert.equal(np.reason, "RISK40_SINGLE_CONTRACT_NEEDS_ENGINE9_PLAN");

  // RISK40 entries always need Engine 9's plan, even when the count is unchanged (#987 finding 1).
  const same = ticket(3); delete same.threeBlockManagement;
  const ns = withEngine7ActualSize(same, three);
  assert.equal(ns.ok, false); assert.equal(ns.reason, "RISK40_NEEDS_ENGINE9_PLAN");
});

test("fails closed when any existing plan copy disagrees, even with an unchanged count", () => {
  const three = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1000, stopPrice: 1030 });
  const nested = ticket(3);
  nested.engine9OfficialManagementPlan.threeBlockManagement.blocks = [blocks3()[0], blocks3()[1]];
  const r1 = withEngine7ActualSize(nested, three);
  assert.equal(r1.ok, false); assert.equal(r1.reason, "REJECTED_SIZE_PLAN_MISMATCH");
  assert.ok(r1.details.planProblems.some((p) => p.startsWith("engine9OfficialManagementPlan:")));

  const targets = ticket(3);
  targets.officialTargets = [{ targetId: "T1", price: 950, contracts: 1 }, { targetId: "T2", price: 930, contracts: 0 }, { targetId: "T3", price: 930, contracts: 1 }];
  const r2 = withEngine7ActualSize(targets, three);
  assert.equal(r2.ok, false);
  assert.ok(r2.details.planProblems.includes("officialTargets:2_CONTRACTS"));

  const double = ticket(3);
  double.threeBlockManagement.blocks = [{ ...blocks3()[0], contracts: 2 }, blocks3()[1]];
  assert.equal(withEngine7ActualSize(double, three).ok, false, "3 contracts in 2 blocks is not the P1/P2/P3 plan");
});

test("not too strict: copies that are absent, or targets without contract counts, are not required", () => {
  const three = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1000, stopPrice: 1030 });
  const t = ticket(3);
  delete t.openingPlan; delete t.sourceSignal; delete t.blocks;
  t.targets = [{ targetId: "T1", price: 950 }, { targetId: "T2", price: 930 }, { targetId: "T3", price: 930 }];
  t.officialTargets = t.targets.map((x) => ({ ...x }));
  t.engine9OfficialManagementPlan.officialTargets = t.targets.map((x) => ({ ...x }));
  assert.equal(withEngine7ActualSize(t, three).ok, true);
  const one = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1000, stopPrice: 1072.5 });
  assert.equal(withEngine7ActualSize(t, one).ok, true);
});

test("never changes the input ticket", () => {
  const t = ticket(3);
  const copy = structuredClone(t);
  withEngine7ActualSize(t, sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1000, stopPrice: 1072.5 }));
  assert.deepEqual(t, copy);
});
