// Engine 9 GOLDEN lifecycle outcomes (rebuild Stage 1, #986).
//
// Each case is a synthetic Strategy 1 PAPER trade run through the REAL management job.
// Expected exits are written by hand from the owner rules in docs/engines/ENGINE9.md
// (R1-R9), not captured from the code. v1 must pass these today; the v2 rebuild must
// pass them unchanged. Synthetic prices around 1000; no licensed data.
import test from "node:test";
import assert from "node:assert/strict";
import { runLifecycle, makeTrade, threeBlocks, oneBlock, bar, outcome } from "./helpers/engine9LifecycleHarness.js";

const NOW = Date.parse("2099-01-07T17:00:00Z"); // Wed 10:00 AZ, ES session open
const ENTRY_MS = Date.parse("2099-01-07T16:00:00Z");
const MIN = 60000;

// Build 1m bars from ENTRY+1m. Each step is [open, high, low, close]. Filler bars
// (flat at the last close) run up to NOW-1m so the job sees a fresh feed.
function series(steps, { until = NOW } = {}) {
  const out = [];
  let t = ENTRY_MS + MIN;
  for (const [o, h, l, c] of steps) { out.push(bar(t, o, h, l, c)); t += MIN; }
  const last = steps.length ? steps[steps.length - 1][3] : 1000;
  for (; t <= until - MIN; t += MIN) out.push(bar(t, last, last + 0.25, last - 0.25, last));
  return out;
}
const range = (from, to, step) => {
  const v = [];
  if (step > 0) for (let x = from; x <= to; x += step) v.push(x);
  else for (let x = from; x >= to; x += step) v.push(x);
  return v;
};

// LONG: up 2 pts a bar, lows never dip (no stop can be touched on the way up).
const upBars = (from, toHigh) => range(from, toHigh - 2, 2).map((p) => [p, p + 2, p, p + 2]);
// LONG: down 4 pts a bar from `from` to below `toLow`.
const downBars = (from, toLow, step = 4) => range(from, toLow, -step).map((p) => [p, p, p - step, p - step]);

const LONG = { direction: "LONG", entryMs: ENTRY_MS, entryPrice: 1000, stop: 950 };
const SHORT = { direction: "SHORT", entryMs: ENTRY_MS, entryPrice: 1000, stop: 1050 };

test("G1 LONG full win: C1 at P1 1030, then C2 + C3 at P2 1060 (R1)", async () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const r = await runLifecycle({ nowMs: NOW, trades: [trade], bars: series(upBars(1000, 1060)) });
  assert.deepEqual(outcome(r.posts), [
    { action: "REDUCE", blockId: "BLOCK_1", targetId: "T1", fillQuantity: 1, fillPrice: 1030, remainingQuantity: 2, exitReason: "TARGET_EXIT", stopReason: null },
    { action: "REDUCE", blockId: "BLOCK_2", targetId: "T2", fillQuantity: 1, fillPrice: 1060, remainingQuantity: 1, exitReason: "TARGET_EXIT", stopReason: null },
    { action: "EXIT", blockId: "BLOCK_3", targetId: "T3", fillQuantity: 1, fillPrice: 1060, remainingQuantity: 0, exitReason: "TARGET_EXIT", stopReason: null },
  ], r.out + r.err);
});

test("G2 LONG P1 then 50% lock: best +50 -> stop 1025, C2 + C3 out at 1025 (R5, R6, R7)", async () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const bars = series([...upBars(1000, 1050), ...downBars(1050, 1022)]);
  const r = await runLifecycle({ nowMs: NOW, trades: [trade], bars });
  assert.deepEqual(outcome(r.posts), [
    { action: "REDUCE", blockId: "BLOCK_1", targetId: "T1", fillQuantity: 1, fillPrice: 1030, remainingQuantity: 2, exitReason: "TARGET_EXIT", stopReason: null },
    { action: "EXIT", blockId: null, targetId: null, fillQuantity: 2, fillPrice: 1025, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" },
  ], r.out + r.err);
});

test("G3 LONG straight to the official stop 950 before halfway: all 3 out at 950 (R3)", async () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const steps = range(1000, 952, -2).map((p) => [p, p, p - 2, p - 2]);
  const r = await runLifecycle({ nowMs: NOW, trades: [trade], bars: series(steps) });
  assert.deepEqual(outcome(r.posts), [
    { action: "EXIT", blockId: null, targetId: null, fillQuantity: 3, fillPrice: 950, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROTECTIVE_STOP" },
  ], r.out + r.err);
});

test("G4 LONG halfway to P1 (+16 of 30), then back to entry: all 3 out at breakeven 1000 (R4)", async () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const steps = [...upBars(1000, 1016), ...range(1016, 1002, -2).map((p) => [p, p, p - 2, p - 2])];
  const r = await runLifecycle({ nowMs: NOW, trades: [trade], bars: series(steps) });
  assert.deepEqual(outcome(r.posts), [
    { action: "EXIT", blockId: null, targetId: null, fillQuantity: 3, fillPrice: 1000, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "BREAKEVEN_STOP" },
  ], r.out + r.err);
});

test("G5 SHORT mirror of G2: P1 970, best +50 -> lock 975, C2 + C3 out at 975", async () => {
  const trade = makeTrade({ ...SHORT, blocks: threeBlocks(970, 940) });
  const drop = range(1000, 952, -2).map((p) => [p, p, p - 2, p - 2]); // lows to 950
  const rise = range(950, 974, 4).map((p) => [p, p + 4, p, p + 4]); // highs to 978
  const r = await runLifecycle({ nowMs: NOW, trades: [trade], bars: series([...drop, ...rise]) });
  assert.deepEqual(outcome(r.posts), [
    { action: "REDUCE", blockId: "BLOCK_1", targetId: "T1", fillQuantity: 1, fillPrice: 970, remainingQuantity: 2, exitReason: "TARGET_EXIT", stopReason: null },
    { action: "EXIT", blockId: null, targetId: null, fillQuantity: 2, fillPrice: 975, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" },
  ], r.out + r.err);
});

test("G6 LONG gap through the stop at the bar open: all 3 out at the open 940, not 950 (R8)", async () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const steps = [[999, 1000, 997, 998], [998, 999, 996, 997], [940, 941, 935, 936]];
  const r = await runLifecycle({ nowMs: NOW, trades: [trade], bars: series(steps) });
  assert.deepEqual(outcome(r.posts), [
    { action: "EXIT", blockId: null, targetId: null, fillQuantity: 3, fillPrice: 940, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROTECTIVE_STOP" },
  ], r.out + r.err);
});

test("G7 40-pt rule, 1 contract: P1 1030 closes the whole trade (R9)", async () => {
  const trade = makeTrade({ ...LONG, qty: 1, blocks: oneBlock(1030) });
  const r = await runLifecycle({ nowMs: NOW, trades: [trade], bars: series(upBars(1000, 1040)) });
  assert.deepEqual(outcome(r.posts), [
    { action: "EXIT", blockId: "BLOCK_1", targetId: "T1", fillQuantity: 1, fillPrice: 1030, remainingQuantity: 0, exitReason: "TARGET_EXIT", stopReason: null },
  ], r.out + r.err);
});

test("G8 restart: G2 split over two cycles gives the same exits as one cycle (R6)", async () => {
  const steps = [...upBars(1000, 1050), ...downBars(1050, 1022)];
  // Cycle 1 ends 3 bars after P1 (P1 is touched on the bar whose high reaches 1030).
  const p1Index = steps.findIndex(([, h]) => h >= 1030);
  const now1 = ENTRY_MS + (p1Index + 1 + 3 + 1) * MIN;
  const all = series(steps);
  const bars1 = all.filter((b) => b.time * 1000 <= now1 - MIN);
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const r1 = await runLifecycle({ nowMs: now1, trades: [trade], bars: bars1 });
  assert.deepEqual(outcome(r1.posts).map((p) => p.blockId), ["BLOCK_1"], r1.out + r1.err);

  // Cycle 2: the journal now holds the C1 exit, stamped when cycle 1 booked it.
  const traded = makeTrade({
    ...LONG, blocks: threeBlocks(1030, 1060),
    events: [{ blockId: "BLOCK_1", targetId: "T1", fillQuantity: 1, fillPrice: 1030, managementAction: "MOVE_STOP_TO_BREAKEVEN", ts: new Date(now1).toISOString() }],
  });
  const r2 = await runLifecycle({ nowMs: NOW, trades: [traded], bars: all, paperFiles: r1.paperFiles });
  assert.deepEqual(outcome(r2.posts), [
    { action: "EXIT", blockId: null, targetId: null, fillQuantity: 2, fillPrice: 1025, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" },
  ], r2.out + r2.err);
});
