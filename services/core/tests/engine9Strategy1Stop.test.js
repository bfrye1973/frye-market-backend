// Engine 9 and the Strategy 1 stop rule (Brian Dec 30 2026: 40 points from the price we got in at).
// Engine 9 never computes a stop. Its plan and its stop-lock math start from Engine 26B's proposedStopPrice,
// which comes from the one shared rule logic/strategy1/strategy1Stop.js (40 points from the entry).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strategy1StopPrice } from "../logic/strategy1/strategy1Stop.js";
import { buildEngine9PlanV2 } from "../logic/engine9/v2/buildPlan.js";
import { buildEngine9OfficialManagementPlan } from "../logic/engine9/v1/buildOfficialManagementPlan.js";
import { advanceManagement } from "../logic/engine9/v2/advanceManagement.js";
import { readPolicy } from "../logic/engine9/v2/rules.js";
import { makeTrade, bar } from "./helpers/engine9LifecycleHarness.js";

const core = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ID = {
  laneId: "minute", strategyId: "intraday_scalp@10m", candidateId: "E26C-S", zoneId: "E26Z-S", symbol: "ES",
  setupClass: "NEGOTIATED_ZONE_ROTATION", setupGrade: "A+++", identitySetupKey: "NEGOTIATED_ZONE_ROTATION", candidateIdentityVersion: "engine26.strategy1.v2",
};
const SNAP = "2099-01-07T16:00:00.000Z";
// Engine 26B geometry whose stop comes from the shared rule, as live.
function inputs(direction, entry, p1, p2) {
  const stop = strategy1StopPrice(direction, entry);
  return {
    stop,
    plan: {
      engine26LocationCandidate: { ...ID, direction, snapshotTime: SNAP },
      engine26ProposedGeometry: { ...ID, direction, snapshotTime: SNAP, geometryReady: true, proposedEntryPrice: entry, proposedStopPrice: stop, target1Price: p1, target2Price: p2, target3Price: p2 },
      engine7SizingPreview: { ...ID, direction },
      engine6PaperPermission: { decision: "PAPER_ALLOW", direction, allowed: true, locked: true },
      engine27MinuteDecision: null, engine27MinuteFib: null, snapshotTime: SNAP,
    },
  };
}

test("plan stop = the planned stop, 40 points from the entry, both ways (v2 and v1)", () => {
  for (const [side, p1, p2, want] of [["LONG", 1030, 1060, 960], ["SHORT", 970, 940, 1040]]) {
    const { stop, plan } = inputs(side, 1000, p1, p2);
    assert.equal(stop, want);
    assert.equal(buildEngine9PlanV2(plan).officialStopPrice, want);
    assert.equal(buildEngine9OfficialManagementPlan(plan).officialStopPrice, want);
  }
});

const ENTRY_MS = Date.parse("2099-01-07T16:00:00Z");
const blocks = (t1, t2) => [
  { blockId: "BLOCK_1", contracts: 1, targetId: "TARGET_1", targetPrice: t1, sequence: 1 },
  { blockId: "BLOCK_2", contracts: 1, targetId: "TARGET_2", targetPrice: t2, sequence: 2 },
  { blockId: "BLOCK_3", contracts: 1, targetId: "TARGET_3", targetPrice: t2, sequence: 3 },
];
function run(trade, steps) {
  const bars = steps.map((s, i) => bar(ENTRY_MS + (i + 1) * 60000, ...s));
  return advanceManagement({ state: null, trade, feed: { bars, contractOk: true }, nowMs: ENTRY_MS + (steps.length + 2) * 60000, policy: readPolicy({}) });
}

test("stop-lock math starts from the plan stop: no profit -> exits at 960", () => {
  const plan = buildEngine9PlanV2(inputs("LONG", 1000, 1030, 1060).plan);
  const trade = makeTrade({ direction: "LONG", entryMs: ENTRY_MS, entryPrice: 1000, stop: plan.officialStopPrice, blocks: blocks(1030, 1060) });
  const r = run(trade, [[1000, 1001, 990, 991], [991, 992, 959, 961]]);
  const exits = r.effects.filter((e) => e.kind === "EXIT" || e.action === "EXIT" || e.fillPrice != null);
  assert.equal(exits.length, 1);
  assert.equal(exits[0].fillPrice, 960);
  assert.equal(exits[0].fillQuantity, 3);
});

test("halfway breakeven still uses P1 from the plan: +15 then a drop exits at entry 1000", () => {
  const plan = buildEngine9PlanV2(inputs("LONG", 1000, 1030, 1060).plan);
  const trade = makeTrade({ direction: "LONG", entryMs: ENTRY_MS, entryPrice: 1000, stop: plan.officialStopPrice, blocks: blocks(1030, 1060) });
  const r = run(trade, [[1000, 1015, 1000, 1015], [1015, 1015, 995, 996]]);
  const exits = r.effects.filter((e) => e.fillPrice != null);
  assert.deepEqual(exits.map((e) => [e.fillQuantity, e.fillPrice]), [[3, 1000]]);
});

test("no hidden 0.25% stop anywhere in Engine 9", () => {
  const files = [
    "logic/engine9/v2/rules.js", "logic/engine9/v2/buildPlan.js", "logic/engine9/v2/advanceManagement.js",
    "logic/engine9/v1/buildOfficialManagementPlan.js", "logic/engine9/profitLock.js", "logic/engine9/halfwayBreakevenState.js",
    "jobs/engine9ManageTradesV2.js", "jobs/autoManageCanonicalPaperLifecycle.js",
  ];
  for (const f of files) {
    const src = fs.readFileSync(path.join(core, f), "utf8");
    assert.doesNotMatch(src, /0\.0025|1\.0025|0\.9975|0\.25\s*%/, `${f} has a 0.25% value`);
  }
});
