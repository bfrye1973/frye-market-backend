// Engine 9 CONSUMER goldens (rebuild Stage 1b, #986; ChatGPT review of #988).
//
// Each case runs the REAL chain in its own process (tests/helpers/engine9ChainRunner.mjs):
//   Engine 7 -> Engine 9 plan -> Engine 8 canonical adapter -> Engine 8 executor -> Engine 10 journal
//   -> journal readers (What-If, Trader View, Owner Exit) -> 28A management (via the lifecycle harness).
// Two kinds of checks:
//   1. Hand-written expectations from the owner rules (docs/engines/ENGINE9.md).
//   2. Full-output goldens in tests/fixtures/engine9/ for everything the consumers receive.
//      Plan v2 must reproduce them field for field (volatile ids/timestamps are normalized).
//      Regenerate ONLY on purpose: ENGINE9_GOLDEN_WRITE=1 node --test <this file>, and explain
//      every changed line in the PR.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runLifecycle, bar, outcome } from "./helpers/engine9LifecycleHarness.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.join(here, "helpers", "engine9ChainRunner.mjs");
const GOLDEN_DIR = path.join(here, "fixtures", "engine9");
const WRITE = process.env.ENGINE9_GOLDEN_WRITE === "1";

async function runChain(c) {
  const child = spawn(process.execPath, [RUNNER, JSON.stringify(c)], { cwd: path.resolve(here, ".."), env: { ...process.env } });
  let out = "";
  let err = "";
  child.stdout.on("data", (x) => (out += x));
  child.stderr.on("data", (x) => (err += x));
  await new Promise((r) => child.on("exit", r));
  const line = out.split("\n").find((l) => l.startsWith("@@E9CHAIN@@"));
  assert.ok(line, "runner printed no result\n" + out.slice(-2000) + err.slice(-2000));
  const r = JSON.parse(line.slice("@@E9CHAIN@@".length));
  assert.equal(r.error, undefined, r.error);
  return r;
}

// Ids and times that differ on every run. Values are replaced, keys are kept.
const VOLATILE_KEY = /(^|_)(ts|time|timestamp)$|At$|Time$|Ms$|Sec$|AgeSeconds$|^priceAge|^(tradeId|executionId|openingExecutionId|orderId|idempotencyKey|lifecycleEventId|clientOrderId|brokerOrderId|fillId|eventId|journalEntryId|requestId|instructionId|sourceSnapshotId|candidateSnapshotId)$/;
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;
function normalize(v, key = "") {
  if (Array.isArray(v)) return v.map((x) => normalize(x));
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, normalize(v[k], k)]));
  }
  if (VOLATILE_KEY.test(key) && v !== null && v !== undefined) return "<volatile>";
  if (typeof v === "string" && ISO.test(v)) return "<iso>";
  if (typeof v === "string" && /^(TRD|EXE|ORD|E8|ENGINE8:)[-:A-Za-z0-9_]*\d{6,}/.test(v)) return "<id>";
  return v;
}

function golden(name, value) {
  const file = path.join(GOLDEN_DIR, `${name}.json`);
  const actual = normalize(value);
  if (WRITE || !fs.existsSync(file)) {
    if (!WRITE) assert.fail(`golden ${name}.json missing; run with ENGINE9_GOLDEN_WRITE=1 once and review it`);
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(actual, null, 2) + "\n");
    return;
  }
  assert.deepEqual(actual, JSON.parse(fs.readFileSync(file, "utf8")), `consumer output changed: ${name}.json`);
}

const blocksOf = (t) => (t?.openingPlan?.threeBlockManagement?.blocks || []).map((b) => ({
  blockId: b.blockId, contracts: b.contracts, targetPrice: b.targetPrice, afterExitAction: b.afterExitAction,
}));
const targetsOf = (t) => (t?.openingPlan?.officialTargets || []).map((x) => [x.targetId, x.price, x.contracts]);

const CG = {
  long3: { direction: "LONG", entry: 1000, stop: 970, p1: 1030, p2: 1060, market: 1000, risk40: "0" },
  short3: { direction: "SHORT", entry: 1000, stop: 1030, p1: 970, p2: 940, market: 1000, risk40: "0" },
  risk40Over: { direction: "LONG", entry: 1000, stop: 970, p1: 1030, p2: 1060, market: 1015, risk40: "1" },
  risk40AtOrUnder: { direction: "LONG", entry: 1000, stop: 970, p1: 1030, p2: 1060, market: 1010, risk40: "1" },
  e7Two: { direction: "LONG", entry: 1000, stop: 970, p1: 1030, p2: 1060, market: 1000, risk40: "1", e7Contracts: 2 },
};

test("CG1 LONG 3 contracts: plan reaches the journal unchanged; every reader sees stop 970, P1 1030, P2 = P3 1060", async () => {
  const r = await runChain(CG.long3);
  assert.equal(r.adapter.status, "READY_TO_CREATE_PAPER_ORDER");
  assert.equal(r.exec.status, "PAPER_ORDER_FILLED_JOURNALED");
  const t = r.trade;
  assert.equal(t.status, "OPEN");
  assert.equal(t.qty.originalQty, 3);
  assert.equal(t.entry.price, 1000);
  assert.equal(t.openingPlan.planId, r.plan.planId, "journal keeps Engine 9's planId");
  assert.equal(t.openingPlan.engine9PlanStatus, "OFFICIAL_PLAN_READY");
  assert.equal(t.openingPlan.officialStopPrice, 970);
  assert.deepEqual(targetsOf(t).map(([id, price]) => [id, price]), [["T1", 1030], ["T2", 1060], ["T3", 1060]]);
  assert.deepEqual(blocksOf(t), [
    { blockId: "BLOCK_1", contracts: 1, targetPrice: 1030, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
    { blockId: "BLOCK_2", contracts: 1, targetPrice: 1060, afterExitAction: "HOLD_FINAL_CONTRACT_TO_MIDLINE" },
    { blockId: "BLOCK_3", contracts: 1, targetPrice: 1060, afterExitAction: "CLOSE_REMAINDER" },
  ]);
  assert.deepEqual(
    { ok: r.readers.whatIf.ok, p1: r.readers.whatIf.plan.p1, p2: r.readers.whatIf.plan.p2, stop: r.readers.whatIf.plan.officialStop },
    { ok: true, p1: 1030, p2: 1060, stop: 970 },
  );
  assert.deepEqual(
    { n: r.readers.traderView.contracts, stop: r.readers.traderView.stop.price, t: r.readers.traderView.targets.map((x) => x.price) },
    { n: 3, stop: 970, t: [1030, 1060, 1060] },
  );
  const oe = r.readers.ownerExitBlock1;
  assert.deepEqual(
    { ok: oe.ok, action: oe.request.action, blockId: oe.request.blockId, qty: oe.request.fillQuantity, rem: oe.request.remainingQuantity, ma: oe.request.managementAction },
    { ok: true, action: "REDUCE", blockId: "BLOCK_1", qty: 1, rem: 2, ma: "MOVE_STOP_TO_BREAKEVEN" },
  );
  golden("consumer-long3", { plan: r.planFull, adapter: r.adapter, trade: r.trade, readers: r.readers });

  // The journal trade Engine 10 really writes drives 28A management (golden G2 shape):
  // C1 at P1 1030, best +50 -> lock 1025, C2 + C3 out at 1025.
  const NOW = Date.parse("2099-01-07T17:00:00Z");
  const ENTRY_MS = Date.parse("2099-01-07T16:00:00Z");
  const trade = { ...t, entry: { ...t.entry, time: new Date(ENTRY_MS).toISOString() }, events: [] };
  const bars = [];
  let tm = ENTRY_MS + 60000;
  for (let p = 1000; p <= 1048; p += 2, tm += 60000) bars.push(bar(tm, p, p + 2, p, p + 2));
  for (let p = 1050; p >= 1026; p -= 4, tm += 60000) bars.push(bar(tm, p, p, p - 4, p - 4));
  for (; tm <= NOW - 60000; tm += 60000) bars.push(bar(tm, 1022, 1022.25, 1021.75, 1022));
  const life = await runLifecycle({ nowMs: NOW, trades: [trade], bars });
  assert.deepEqual(outcome(life.posts).map((p) => [p.action, p.blockId, p.fillQuantity, p.fillPrice, p.stopReason]), [
    ["REDUCE", "BLOCK_1", 1, 1030, null],
    ["EXIT", null, 2, 1025, "PROFIT_LOCK_STOP"],
  ], life.out + life.err);
  assert.equal(life.posts[0].planId, t.openingPlan.planId, "28A posts carry the journal planId");
});

test("CG2 SHORT 3 contracts mirrors CG1", async () => {
  const r = await runChain(CG.short3);
  assert.equal(r.exec.status, "PAPER_ORDER_FILLED_JOURNALED");
  assert.equal(r.trade.qty.originalQty, 3);
  assert.equal(r.trade.openingPlan.officialStopPrice, 1030);
  assert.deepEqual(blocksOf(r.trade).map((b) => b.targetPrice), [970, 940, 940]);
  assert.deepEqual(r.readers.traderView.targets.map((x) => x.price), [970, 940, 940]);
  golden("consumer-short3", { plan: r.planFull, adapter: r.adapter, trade: r.trade, readers: r.readers });
});

test("CG3 40-pt rule ON, real risk 45 (fill 1015, stop 970): 1 contract, P1-only plan, planId unchanged (D3)", async () => {
  const r = await runChain(CG.risk40Over);
  assert.equal(r.e7.finalContracts, 3, "Engine 7 sized 3 from the planned 30-pt risk");
  assert.equal(r.exec.status, "PAPER_ORDER_FILLED_JOURNALED");
  const t = r.trade;
  assert.equal(t.qty.originalQty, 1);
  assert.equal(t.entry.price, 1015);
  assert.deepEqual(blocksOf(t), [{ blockId: "BLOCK_1", contracts: 1, targetPrice: 1030, afterExitAction: "CLOSE_REMAINDER" }]);
  assert.deepEqual(t.openingPlan.officialTargets.map((x) => [x.targetId, x.contracts]), [["T1", 1], ["T2", 0], ["T3", 0]]);
  assert.equal(t.openingPlan.planId, r.plan.planId, "today: same planId as the 3-contract plan (v2 adds fingerprint + version)");
  assert.equal(r.readers.traderView.contracts, 1);
  assert.equal(r.readers.whatIf.ok, true);
  golden("consumer-risk40-over", { plan: r.planFull, adapter: r.adapter, trade: r.trade, readers: r.readers });
});

test("CG4 40-pt rule ON, real risk 40 (fill 1010, stop 970): Engine 7's 3 contracts kept, 3 blocks", async () => {
  const r = await runChain(CG.risk40AtOrUnder);
  assert.equal(r.exec.status, "PAPER_ORDER_FILLED_JOURNALED");
  assert.equal(r.trade.qty.originalQty, 3);
  assert.equal(blocksOf(r.trade).length, 3);
  golden("consumer-risk40-at-40", { plan: r.planFull, adapter: r.adapter, trade: r.trade, readers: r.readers });
});

// FINDING (Stage 1b): Engine 9's Strategy 1 plan is always 3 blocks. If Engine 7 ever approves
// fewer than 3 (here 2), Engine 8 refuses the trade with REJECTED_SIZE_PLAN_MISMATCH: the size is
// never raised, but the approved trade is not taken either (owner rule Nov 28: an approved trade
// that does not execute is an engine error). Pinned as today's behaviour; owner/Engine 7 to decide.
test("CG5 the real fill decides (owner Dec 20, #992): a planned 2 at 30-pt real risk is filled as 3 with the full 1/1/1 plan", async () => {
  const r = await runChain(CG.e7Two);
  assert.equal(r.adapter.status, "READY_TO_CREATE_PAPER_ORDER");
  assert.equal(r.exec.status, "PAPER_ORDER_FILLED_JOURNALED");
  assert.equal(r.trade.qty.originalQty, 3, "Engine 7 at the fill: 30 pts <= 40 -> 3, even though 2 was planned");
  const plan = r.trade.openingPlan;
  assert.equal(plan.officialStopPrice, 970);
  assert.deepEqual(plan.threeBlockManagement.blocks.map((b) => [b.blockId, b.contracts, b.targetPrice]),
    [["BLOCK_1", 1, 1030], ["BLOCK_2", 1, 1060], ["BLOCK_3", 1, 1060]]);
});

// Every production file that reads Engine 9's plan (directly or through the journal's
// openingPlan). A new reader must be added here AND given a golden above, so plan v2
// can never silently break a consumer.
const CONSUMERS = [
  "jobs/alertPaperTradeEvents.js",
  "jobs/archiveEsReplaySnapshot.js",
  "jobs/autoManageCanonicalPaperLifecycle.js",
  "jobs/buildStrategySnapshot.js",
  "logic/dailyTradeReview/buildDailyTradeReview.js",
  "logic/engine20/chain.js", // Engine 20 backtest: calls buildEngine9PlanV2 + advanceManagement directly (#1006)
  "logic/engine22/microV2/buildMicroPositionContext.js",
  "logic/engine28GoLimit/workingOrder.js",
  "logic/engine28WhatIf/whatIfCore.js",
  "logic/engine7/v3/buildEngine7Sizing.js",
  "logic/journal/tradeJournalStore.js",
  "logic/ownerExit/ownerPaperExit.js",
  "logic/trading/engine8CanonicalPaperAdapter.js",
  "logic/trading/engine8Paper.js",
  "logic/trading/engine8PaperExecutor.js",
  "logic/traderView/buildTraderView.js",
  // Diagnostic / display readers (never trade from the plan); covered by the full-plan golden.
  "jobs/auditEngine28AReplayWindow.js",
  "jobs/exportTradeInvestigatorFixtures.js",
  "logic/engine27/timeline/buildStrategyTimeline.js",
  "logic/engine28a/buildPipelineDoctor.js",
  "logic/engine6/6e-funnel/buildNoTradeFunnel.js",
  "logic/investigator/authorityRegistry.js",
];
test("CG6 the list of Engine 9 plan consumers is pinned", () => {
  const core = path.resolve(here, "..");
  const found = [];
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const rel = path.relative(core, p);
      if (name === "node_modules" || rel.startsWith("tests") || rel.startsWith("data") || rel.includes("engine9" + path.sep) || /^engine9[A-Z]/.test(name)) continue; // Engine 9 itself
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".js") && !/\.test\.js$/.test(p) && !/^logic\/trading\/test/.test(rel)) {
        const src = fs.readFileSync(p, "utf8");
        if (/\b(engine9OfficialManagementPlan|openingPlan)\b|\bengine9\??\.(official|planId|planStatus|managementReady|threeBlockManagement|runnerPlan)/.test(src)
          || /from "[^"]*engine9\/v1\/buildOfficialManagementPlan\.js"/.test(src)) found.push(rel);
      }
    }
  };
  for (const top of ["jobs", "logic", "routes"]) walk(path.join(core, top));
  assert.deepEqual(found.sort(), [...CONSUMERS].sort(),
    "an Engine 9 plan consumer was added or removed: update CONSUMERS and add/adjust its golden");
});
