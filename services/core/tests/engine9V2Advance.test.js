// Engine 9 v2 management core (logic/engine9/v2/advanceManagement.js) — pure tests.
//
// 1. The same hand-computed golden cases v1 passes (engine9GoldenLifecycle.test.js G1-G8).
// 2. The v1 failures v2 must fix (engine9RebuildReproducers.test.js): ambiguous bar, coverage gap,
//    restart without the peak.
// 3. Properties over random bars: the stop never loosens; any split into cycles gives the same exits
//    as one cycle; no exit before the bar that causes it.
// 4. Journal truth: owner manual C1 exit arms the lock; pending exits are re-sent until confirmed.
import test from "node:test";
import assert from "node:assert/strict";
import { advanceManagement, readTrade } from "../logic/engine9/v2/advanceManagement.js";
import { readPolicy } from "../logic/engine9/v2/rules.js";
import { makeTrade, threeBlocks, oneBlock, bar } from "./helpers/engine9LifecycleHarness.js";

const NOW = Date.parse("2099-01-07T17:00:00Z");
const ENTRY_MS = Date.parse("2099-01-07T16:00:00Z");
const MIN = 60000;
const POLICY = readPolicy({});
const LONG = { direction: "LONG", entryMs: ENTRY_MS, entryPrice: 1000, stop: 950 };
const SHORT = { direction: "SHORT", entryMs: ENTRY_MS, entryPrice: 1000, stop: 1050 };

function series(steps, { from = ENTRY_MS + MIN, until = NOW } = {}) {
  const out = [];
  let t = from;
  for (const [o, h, l, c] of steps) { out.push(bar(t, o, h, l, c)); t += MIN; }
  const last = steps.length ? steps[steps.length - 1][3] : 1000;
  for (; t <= until - MIN; t += MIN) out.push(bar(t, last, last + 0.25, last - 0.25, last));
  return out;
}
const range = (a, b, s) => { const v = []; if (s > 0) for (let x = a; x <= b; x += s) v.push(x); else for (let x = a; x >= b; x += s) v.push(x); return v; };
const upBars = (from, toHigh) => range(from, toHigh - 2, 2).map((p) => [p, p + 2, p, p + 2]);
const downBars = (from, toLow, step = 4) => range(from, toLow, -step).map((p) => [p, p, p - step, p - step]);
const out = (effects) => effects.map((e) => ({
  action: e.action, blockId: e.blockId, fillQuantity: e.fillQuantity, fillPrice: e.fillPrice,
  remainingQuantity: e.remainingQuantity, exitReason: e.exitReason, stopReason: e.stopReason,
}));

// Run one or more cycles. The journal is updated after each cycle as if Engine 8 + 10 booked every
// requested exit (that is what the runner's confirmation loop does).
function run(trade, bars, { cycles = [NOW], policy = POLICY, seed } = {}) {
  let state = null;
  let tr = structuredClone(trade);
  const all = [];
  let last;
  for (const nowMs of cycles) {
    last = advanceManagement({ state, trade: tr, feed: { bars: bars.filter((b) => b.time * 1000 + MIN <= nowMs), contractOk: true }, nowMs, policy, seed: state ? undefined : seed });
    state = last.state;
    for (const e of last.effects) {
      if (e.retry) continue;
      all.push(e);
      tr.events = [...(tr.events || []), { blockId: e.blockId, fillQuantity: e.fillQuantity, fillPrice: e.fillPrice, ts: new Date(nowMs).toISOString() }];
      tr.qty = { ...tr.qty, remainingQty: e.remainingQuantity };
      if (e.remainingQuantity === 0) tr.status = "CLOSED";
    }
  }
  return { effects: all, state, last };
}

const B1_1030 = { action: "REDUCE", blockId: "BLOCK_1", fillQuantity: 1, fillPrice: 1030, remainingQuantity: 2, exitReason: "TARGET_EXIT", stopReason: null };

test("G1 full win", () => {
  const r = run(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), series(upBars(1000, 1060)));
  assert.deepEqual(out(r.effects), [
    B1_1030,
    { action: "REDUCE", blockId: "BLOCK_2", fillQuantity: 1, fillPrice: 1060, remainingQuantity: 1, exitReason: "TARGET_EXIT", stopReason: null },
    { action: "EXIT", blockId: "BLOCK_3", fillQuantity: 1, fillPrice: 1060, remainingQuantity: 0, exitReason: "TARGET_EXIT", stopReason: null },
  ]);
});

test("G2 P1 then 50% lock at 1025", () => {
  const r = run(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), series([...upBars(1000, 1050), ...downBars(1050, 1022)]));
  assert.deepEqual(out(r.effects), [B1_1030, { action: "EXIT", blockId: null, fillQuantity: 2, fillPrice: 1025, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" }]);
});

test("G3 official stop 950", () => {
  const r = run(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), series(range(1000, 952, -2).map((p) => [p, p, p - 2, p - 2])));
  assert.deepEqual(out(r.effects), [{ action: "EXIT", blockId: null, fillQuantity: 3, fillPrice: 950, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROTECTIVE_STOP" }]);
});

test("G4 halfway breakeven 1000", () => {
  const steps = [...upBars(1000, 1016), ...range(1016, 1002, -2).map((p) => [p, p, p - 2, p - 2])];
  const r = run(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), series(steps));
  assert.deepEqual(out(r.effects), [{ action: "EXIT", blockId: null, fillQuantity: 3, fillPrice: 1000, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "BREAKEVEN_STOP" }]);
  assert.ok(r.last.alerts.length === 0 || r.state.halfwayArmedAtBarMs !== null);
});

test("G5 SHORT lock 975", () => {
  const drop = range(1000, 952, -2).map((p) => [p, p, p - 2, p - 2]);
  const rise = range(950, 974, 4).map((p) => [p, p + 4, p, p + 4]);
  const r = run(makeTrade({ ...SHORT, blocks: threeBlocks(970, 940) }), series([...drop, ...rise]));
  assert.deepEqual(out(r.effects), [
    { action: "REDUCE", blockId: "BLOCK_1", fillQuantity: 1, fillPrice: 970, remainingQuantity: 2, exitReason: "TARGET_EXIT", stopReason: null },
    { action: "EXIT", blockId: null, fillQuantity: 2, fillPrice: 975, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" },
  ]);
});

test("G6 gap through the stop fills at the open 940", () => {
  const r = run(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), series([[999, 1000, 997, 998], [998, 999, 996, 997], [940, 941, 935, 936]]));
  assert.deepEqual(out(r.effects), [{ action: "EXIT", blockId: null, fillQuantity: 3, fillPrice: 940, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROTECTIVE_STOP" }]);
  assert.equal(r.effects[0].fillBasis, "GAP_AT_OPEN");
});

test("G7 1-contract plan closes at P1", () => {
  const r = run(makeTrade({ ...LONG, qty: 1, blocks: oneBlock(1030) }), series(upBars(1000, 1040)));
  assert.deepEqual(out(r.effects), [{ action: "EXIT", blockId: "BLOCK_1", fillQuantity: 1, fillPrice: 1030, remainingQuantity: 0, exitReason: "TARGET_EXIT", stopReason: null }]);
});

test("G8 + RESTART-TRUNCATED: split cycles, even with the peak gone from the feed, keep the lock at 1025", () => {
  const steps = [...upBars(1000, 1050), ...range(1048, 1028, -4).map((p) => [p, p, p - 4, p - 4])];
  const bars = series(steps);
  const peakMs = ENTRY_MS + upBars(1000, 1050).length * MIN; // the bar with high 1050
  const now1 = peakMs + 2 * MIN;
  const r1 = run(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), bars, { cycles: [now1] });
  // Cycle 2's feed no longer contains anything up to the peak.
  const trade2 = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060), events: [{ blockId: "BLOCK_1", fillQuantity: 1, fillPrice: 1030, ts: new Date(now1).toISOString() }] });
  const r2 = advanceManagement({ state: r1.state, trade: trade2, feed: { bars: bars.filter((b) => b.time * 1000 > peakMs), contractOk: true }, nowMs: NOW, policy: POLICY });
  assert.deepEqual(out(r1.effects).map((e) => e.blockId), ["BLOCK_1"]);
  assert.deepEqual(out(r2.effects), [{ action: "EXIT", blockId: null, fillQuantity: 2, fillPrice: 1025, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" }]);
});

test("R1 ambiguous bar: stop first, labelled assumed, alert; nothing freezes", () => {
  const bars = [bar(ENTRY_MS + MIN, 1000, 1031, 949, 990), ...series([], { from: ENTRY_MS + 2 * MIN }).map((b) => ({ ...b, open: 900, high: 902, low: 898, close: 900 }))];
  const r = run(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), bars);
  assert.equal(r.effects.length, 1);
  assert.deepEqual([r.effects[0].fillQuantity, r.effects[0].fillPrice, r.effects[0].fillBasis], [3, 950, "AMBIGUOUS_STOP_FIRST_ASSUMED"]);
  assert.ok(r.state.flags.some((f) => f.type === "AMBIGUOUS_BAR"));
  // HOLD policy: this trade waits, and says so.
  const h = advanceManagement({ state: null, trade: makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), feed: { bars, contractOk: true }, nowMs: NOW, policy: { ...POLICY, ambiguousBar: "HOLD" } });
  assert.equal(h.status, "HOLD_AMBIGUOUS_BAR");
  assert.equal(h.effects.length, 0);
  assert.ok(h.alerts.some((a) => a.type === "AMBIGUOUS_BAR"));
});

test("R2 trade older than the bar window: gap recorded, alert, stop enforced on the bars that exist", () => {
  const trade = makeTrade({ ...LONG, entryMs: NOW - 5 * 60 * MIN, blocks: threeBlocks(1030, 1060) });
  const bars = series([], { from: NOW - 2 * 60 * MIN }).map((b) => ({ ...b, open: 900, high: 902, low: 898, close: 900 }));
  const r = run(trade, bars);
  assert.equal(r.effects.length, 1);
  // The first available bar opens at 900, already through the 950 stop: fills at that open (R8).
  assert.deepEqual([r.effects[0].fillQuantity, r.effects[0].fillPrice, r.effects[0].stopReason, r.effects[0].fillBasis], [3, 900, "PROTECTIVE_STOP", "GAP_AT_OPEN"]);
  assert.equal(r.state.bootstrap, "BOOTSTRAP_UNVERIFIED");
  assert.ok(r.state.flags.some((f) => f.type === "COVERAGE_GAP" && f.outcome === "EXECUTION_OUTCOME_UNKNOWN"));
});

test("R2b a seeded stop (tightest known from v1 / Ironbeam) is kept when history is missing", () => {
  const trade = makeTrade({ ...LONG, entryMs: NOW - 5 * 60 * MIN, blocks: threeBlocks(1030, 1060) });
  const bars = series([], { from: NOW - 30 * MIN }).map((b) => ({ ...b, open: 1001, high: 1001.5, low: 999.5, close: 1000.5 }));
  const r = run(trade, bars, { seed: { halfwayArmedAtMs: NOW - 4 * 60 * MIN } });
  assert.equal(r.effects[0].fillPrice, 1000); // breakeven, not the official 950
  assert.equal(r.effects[0].stopReason, "BREAKEVEN_STOP");
});

test("a gap in the middle of a trade is recorded and the stop still works after it", () => {
  const steps = upBars(1000, 1010);
  const head = series(steps, { until: ENTRY_MS + (steps.length + 1) * MIN });
  const tail = series([], { from: ENTRY_MS + 40 * MIN }).map((b) => ({ ...b, open: 940, high: 941, low: 939, close: 940 }));
  const r = run(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), [...head, ...tail]);
  assert.ok(r.state.flags.some((f) => f.type === "COVERAGE_GAP"));
  assert.equal(r.effects[0].fillPrice, 940); // gapped through 950 at the open of the first bar after the gap
});

test("session breaks are not gaps", () => {
  const steps = upBars(1000, 1010);
  const head = series(steps, { until: ENTRY_MS + (steps.length + 1) * MIN });
  const tail = series([], { from: ENTRY_MS + 40 * MIN });
  const r = advanceManagement({ state: null, trade: makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), feed: { bars: [...head, ...tail], contractOk: true }, nowMs: NOW, policy: POLICY, isExpectedGap: () => true });
  assert.ok(!r.state.flags.some((f) => f.type === "COVERAGE_GAP"));
});

test("contract mismatch, stale feed and conflicting bars stop that trade's step loudly, without exits", () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const bars = series([]);
  assert.equal(advanceManagement({ state: null, trade, feed: { bars, contractOk: false, resolvedSymbol: "ESM99" }, nowMs: NOW, policy: POLICY }).status, "CONTRACT_MISMATCH");
  assert.equal(advanceManagement({ state: null, trade, feed: { bars: bars.slice(0, 10), contractOk: true }, nowMs: NOW, policy: POLICY }).status, "SOURCE_STALE");
  const conflict = [...bars, { ...bars[3], high: bars[3].high + 5 }];
  assert.equal(advanceManagement({ state: null, trade, feed: { bars: conflict, contractOk: true }, nowMs: NOW, policy: POLICY }).status, "BAR_CONFLICT");
});

test("owner manual C1 exit (booked in the journal, any price) arms the 50% lock", () => {
  const bars = series([...upBars(1000, 1020), ...downBars(1020, 1002)]);
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060), events: [{ blockId: "BLOCK_1", fillQuantity: 1, fillPrice: 1012, ts: new Date(ENTRY_MS + 8 * MIN).toISOString() }] });
  const r = advanceManagement({ state: null, trade, feed: { bars, contractOk: true }, nowMs: NOW, policy: POLICY });
  // Best +20 -> lock 1010; C2 + C3 out at 1010 (not at breakeven or 950).
  assert.deepEqual(out(r.effects), [{ action: "EXIT", blockId: null, fillQuantity: 2, fillPrice: 1010, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" }]);
});

test("unconfirmed exits are re-sent with the same id and no new bars are processed", () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const bars = series(range(1000, 952, -2).map((p) => [p, p, p - 2, p - 2]));
  const r1 = advanceManagement({ state: null, trade, feed: { bars, contractOk: true }, nowMs: NOW, policy: POLICY });
  const r2 = advanceManagement({ state: r1.state, trade, feed: { bars, contractOk: true }, nowMs: NOW + MIN, policy: POLICY }); // journal not updated
  assert.equal(r2.status, "PENDING_EXITS_RESENT");
  assert.deepEqual(r2.effects.map((e) => [e.lifecycleEventId, e.retry]), [["E9V2_STOP_EXIT", true]]);
  const closed = { ...trade, status: "CLOSED", qty: { ...trade.qty, remainingQty: 0 } };
  const r3 = advanceManagement({ state: r2.state, trade: closed, feed: { bars, contractOk: true }, nowMs: NOW + 2 * MIN, policy: POLICY });
  assert.equal(r3.status, "CLOSED_IN_JOURNAL");
  assert.equal(r3.state.pending.length, 0);
});

test("2-contract plan (R13): C1 at P1, then the 50% lock on C2, then C2 at P2", () => {
  const twoBlocks = [
    { blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: 1030, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
    { blockId: "BLOCK_2", targetId: "T2", contracts: 1, targetPrice: 1060, afterExitAction: "CLOSE_REMAINDER" },
  ];
  const win = run(makeTrade({ ...LONG, qty: 2, blocks: twoBlocks }), series(upBars(1000, 1060)));
  assert.deepEqual(out(win.effects).map((e) => [e.action, e.blockId, e.fillQuantity, e.fillPrice]), [["REDUCE", "BLOCK_1", 1, 1030], ["EXIT", "BLOCK_2", 1, 1060]]);
  const lock = run(makeTrade({ ...LONG, qty: 2, blocks: twoBlocks }), series([...upBars(1000, 1050), ...downBars(1050, 1022)]));
  assert.deepEqual(out(lock.effects).map((e) => [e.action, e.blockId, e.fillQuantity, e.fillPrice, e.stopReason]), [["REDUCE", "BLOCK_1", 1, 1030, null], ["EXIT", null, 1, 1025, "PROFIT_LOCK_STOP"]]);
});

// ---------- properties ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function randomBars(seed, n) {
  const r = rng(seed);
  const outBars = [];
  let p = 1000;
  for (let i = 0; i < n; i += 1) {
    const o = p + Math.round((r() - 0.5) * 8) / 4;
    const h = o + Math.round(r() * 24) / 4;
    const l = o - Math.round(r() * 24) / 4;
    const c = l + Math.round(r() * (h - l) * 4) / 4;
    outBars.push(bar(ENTRY_MS + (i + 1) * MIN, o, h, l, c));
    p = c + (r() - 0.48) * 3;
  }
  return outBars;
}

test("PROPERTY: over 300 random paths, the stored stop never loosens and exits never precede their bar", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const dir = seed % 2 ? "LONG" : "SHORT";
    const trade = makeTrade(dir === "LONG"
      ? { ...LONG, blocks: threeBlocks(1012, 1024) }
      : { ...SHORT, stop: 1050, blocks: threeBlocks(988, 976) });
    const bars = randomBars(seed, 58);
    let state = null;
    let prevStop = null;
    let tr = structuredClone(trade);
    for (let k = 5; k <= 59; k += 3) {
      const nowMs = ENTRY_MS + k * MIN + MIN;
      const r = advanceManagement({ state, trade: tr, feed: { bars: bars.filter((b) => b.time * 1000 + MIN <= nowMs), contractOk: true }, nowMs, policy: POLICY });
      if (r.status === "SOURCE_STALE") continue;
      state = r.state;
      if (prevStop !== null && state.currentStop !== null) {
        const looser = dir === "LONG" ? state.currentStop < prevStop : state.currentStop > prevStop;
        assert.ok(!looser, `seed ${seed}: stop loosened ${prevStop} -> ${state.currentStop}`);
      }
      prevStop = state.currentStop;
      for (const e of r.effects) {
        assert.ok(e.barTimeMs + MIN <= nowMs, "exit from a bar that had not closed");
        if (e.retry) continue;
        tr = { ...tr, events: [...(tr.events || []), { blockId: e.blockId, fillQuantity: e.fillQuantity, ts: new Date(nowMs).toISOString() }], qty: { ...tr.qty, remainingQty: e.remainingQuantity }, status: e.remainingQuantity === 0 ? "CLOSED" : tr.status };
      }
      if (tr.status === "CLOSED") break;
    }
  }
});

test("PROPERTY: one cycle or many cycles give the same exits (200 random paths, LONG and SHORT)", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const dir = seed % 2 ? "LONG" : "SHORT";
    const trade = makeTrade(dir === "LONG" ? { ...LONG, blocks: threeBlocks(1012, 1024) } : { ...SHORT, blocks: threeBlocks(988, 976) });
    const bars = randomBars(seed, 58);
    const one = run(trade, bars, { cycles: [NOW] });
    const many = run(trade, bars, { cycles: range(ENTRY_MS + 4 * MIN, NOW, 7 * MIN).concat([NOW]) });
    assert.deepEqual(out(many.effects), out(one.effects), `seed ${seed}`);
  }
});

test("readTrade reads the journal shape Engine 10 writes", () => {
  const t = readTrade(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }));
  assert.deepEqual([t.direction, t.entryPrice, t.officialStop, t.blocks.map((b) => b.blockId), t.remaining], ["LONG", 1000, 950, ["BLOCK_1", "BLOCK_2", "BLOCK_3"], 3]);
});

test("a requested P1 exit the journal has not confirmed is re-sent (never treated as done)", () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const bars = series(upBars(1000, 1040));
  const r1 = advanceManagement({ state: null, trade, feed: { bars, contractOk: true }, nowMs: NOW, policy: POLICY });
  assert.deepEqual(r1.effects.map((e) => e.lifecycleEventId), ["E9V2_BLOCK_1_TARGET_EXIT"]);
  const r2 = advanceManagement({ state: r1.state, trade, feed: { bars, contractOk: true }, nowMs: NOW + MIN, policy: POLICY });
  assert.deepEqual(r2.effects.map((e) => [e.lifecycleEventId, e.retry]), [["E9V2_BLOCK_1_TARGET_EXIT", true]]);
  assert.equal(r2.state.lockArmed, true, "the lock stays armed while C1's exit is pending");
});

test("seeds never apply when the full history is present (v1's later breakeven record is not backdated)", () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const bars = series([...upBars(1000, 1050), ...downBars(1050, 1022)]);
  const r = advanceManagement({ state: null, trade, feed: { bars, contractOk: true }, nowMs: NOW, policy: POLICY, seed: { halfwayArmedAtMs: ENTRY_MS + 9 * MIN } });
  assert.equal(r.state.bootstrap, "BOOTSTRAP_VERIFIED");
  assert.deepEqual(out(r.effects).map((e) => [e.blockId, e.fillPrice]), [["BLOCK_1", 1030], [null, 1025]]);
});

// ---------- 5-minute bars (backtest weeks without 1m data; Engine 20) ----------
const M5 = 5 * MIN;
const b5 = (i, o, h, l, c) => bar(ENTRY_MS + (i + 1) * M5, o, h, l, c);

test("5m bars: P1 1030 then the 50% lock (best +50 -> 1025) works in whole 5m bars", () => {
  const steps = [
    [1000, 1010, 1000, 1010], [1010, 1020, 1010, 1020], // best +20 >= 15: breakeven from the next bar
    [1020, 1030, 1020, 1030], // P1
    [1030, 1050, 1030, 1050], // best +50 -> lock 1025 from the next bar
    [1050, 1050, 1040, 1040], [1040, 1040, 1030, 1030], [1030, 1030, 1020, 1020], // low 1020 <= 1025
  ];
  const bars = steps.map((s, i) => b5(i, ...s));
  const nowMs = ENTRY_MS + (steps.length + 1) * M5 + MIN;
  const r = advanceManagement({ state: null, trade: makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), feed: { bars, contractOk: true }, nowMs, policy: POLICY, barMs: M5 });
  assert.equal(r.state.bootstrap, "BOOTSTRAP_VERIFIED");
  assert.deepEqual(r.state.flags, []);
  assert.deepEqual(out(r.effects), [B1_1030, { action: "EXIT", blockId: null, fillQuantity: 2, fillPrice: 1025, remainingQuantity: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" }]);
});

test("5m bars: a 5m bar that has not closed yet is never used (no lookahead)", () => {
  const bars = [b5(0, 1000, 1001, 999, 1000), b5(1, 1000, 1001, 940, 945)]; // bar 1 would hit the stop
  const formingNow = ENTRY_MS + 2 * M5 + 3 * MIN; // bar 1 opened 3 minutes ago, closes in 2
  const r = advanceManagement({ state: null, trade: makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), feed: { bars, contractOk: true }, nowMs: formingNow, policy: POLICY, barMs: M5 });
  assert.equal(r.effects.length, 0);
  const closed = advanceManagement({ state: r.state, trade: makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), feed: { bars, contractOk: true }, nowMs: ENTRY_MS + 3 * M5, policy: POLICY, barMs: M5 });
  assert.deepEqual(out(closed.effects).map((e) => [e.fillQuantity, e.fillPrice]), [[3, 950]]);
});

test("a state saved with one bar length is never advanced with another", () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const r = advanceManagement({ state: null, trade, feed: { bars: series([]), contractOk: true }, nowMs: NOW, policy: POLICY });
  assert.equal(advanceManagement({ state: r.state, trade, feed: { bars: series([]), contractOk: true }, nowMs: NOW, policy: POLICY, barMs: M5 }).status, "STATE_MISMATCH");
});

// ---------- Dec 22: minutes when ES is closed never make the feed stale ----------
test("reopen after the daily break: last bar 61 min old but the market was closed -> not stale; 7 min of open market -> stale", () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const reopenMs = ENTRY_MS + 120 * MIN;
  const lastBarMs = reopenMs - 61 * MIN;
  const bars = series([], { until: lastBarMs + MIN });
  const closed = (a, b) => b < reopenMs; // every minute before the reopen is outside the session
  const atReopen = advanceManagement({ state: null, trade, feed: { bars, contractOk: true }, nowMs: reopenMs + 90_000, policy: POLICY, isExpectedGap: closed });
  assert.notEqual(atReopen.status, "SOURCE_STALE");
  const later = advanceManagement({ state: atReopen.state, trade, feed: { bars, contractOk: true }, nowMs: reopenMs + 7 * MIN, policy: POLICY, isExpectedGap: closed });
  assert.equal(later.status, "SOURCE_STALE");
});

// ---- the 30-minute ES Master line turned against the trade (Brian Dec 30 2026 14:21) ----
const withLine = (t, steps, lineAgainst, state = null) => advanceManagement({ state, trade: t, feed: { bars: series(steps), contractOk: true }, nowMs: NOW, policy: POLICY, lineAgainst });
const AGAINST = { color: "RED", atMs: NOW - 5 * MIN };
test("line turned against the trade: everything left goes out at the last closed bar, once", () => {
  const t = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), r = withLine(t, [[1000, 1004, 998, 1003]], AGAINST);
  assert.deepEqual(out(r.effects), [{ action: "EXIT", blockId: null, fillQuantity: 3, fillPrice: 1003, remainingQuantity: 0, exitReason: "LINE_TURNED_EXIT", stopReason: null }]);
  assert.ok(r.alerts.some((a) => a.type === "LINE_TURNED_EXIT")); assert.equal(r.state.closed, true);
  const again = withLine(t, [[1000, 1004, 998, 1003]], AGAINST, r.state);
  assert.equal(again.status, "PENDING_EXITS_RESENT"); assert.equal(again.effects[0].lifecycleEventId, r.effects[0].lifecycleEventId, "the same request, not a second exit");
  assert.equal(withLine(t, [[1000, 1004, 998, 1003]], null).effects.length, 0, "not against us = stay in");
});
test("line turned against the trade: a target or the stop the bars already show comes first", () => {
  const r = withLine(makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) }), [...upBars(1000, 1030), [1030, 1031, 1028, 1029]], AGAINST);
  assert.deepEqual(r.effects.map((e) => [e.fillQuantity, e.fillPrice, e.exitReason]), [[1, 1030, "TARGET_EXIT"], [2, 1029, "LINE_TURNED_EXIT"]]);
  const s = withLine(makeTrade({ ...SHORT, blocks: threeBlocks(970, 940) }), [[1000, 1051, 1000, 1050]], { color: "GREEN", atMs: NOW });
  assert.deepEqual(s.effects.map((e) => [e.fillQuantity, e.fillPrice, e.exitReason]), [[3, 1050, "STOP_EXIT"]]);
});
test("line turned against the trade but no fresh bar: no made-up price, an alert, and it goes out when the bars are back", () => {
  const t = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const old = advanceManagement({ state: null, trade: t, feed: { bars: [], contractOk: true }, nowMs: NOW, policy: POLICY, lineAgainst: AGAINST });
  assert.deepEqual([old.effects.length, old.status], [0, "SOURCE_STALE"]);
  assert.equal(withLine(t, [[1000, 1004, 998, 1003]], AGAINST, old.state).effects.at(-1).exitReason, "LINE_TURNED_EXIT");
});
