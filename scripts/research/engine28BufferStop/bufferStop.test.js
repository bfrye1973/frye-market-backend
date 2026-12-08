// Synthetic fixtures only. node --test scripts/research/engine28BufferStop/bufferStop.test.js
import test from "node:test";
import assert from "node:assert/strict";
import {
  BUFFERS, entryLocation, stopFor, liveP1, simulateTrade, summarize, findHeldConfirmedCalls, extractCheck, needsEngine4, bufferPoints,
} from "./bufferStop.core.js";

const Z = { lo: 7186, hi: 7226, mid: 7206 }; // owner example, width 40
const B20 = BUFFERS.find((b) => b.id === "B20");
const B15 = BUFFERS.find((b) => b.id === "B15");
const bar = (time, open, high, low, close) => ({ time, open, high, low, close });

test("owner example: LONG 7230 on 7186-7226 -> S1 ~7196, S0 ~7168, S2 7185", () => {
  const loc = entryLocation({ direction: "LONG", entryPrice: 7230, zone: Z, buffer: B20 });
  assert.equal(loc.where, "BUFFER");
  assert.equal(loc.distance, 4);
  assert.equal(stopFor({ variant: "S0", direction: "LONG", entryPrice: 7230, zone: Z, where: "BUFFER" }).stop, 7168);
  assert.equal(stopFor({ variant: "S1", direction: "LONG", entryPrice: 7230, zone: Z, where: "BUFFER" }).stop, 7196);
  assert.equal(stopFor({ variant: "S2", direction: "LONG", entryPrice: 7230, zone: Z, where: "BUFFER" }).stop, 7185);
});

test("SHORT mirror: S1 halfway top..mid, S2 top + 1, S0 0.25% above the top rounded up", () => {
  const where = entryLocation({ direction: "SHORT", entryPrice: 7180, zone: Z, buffer: B20 }).where;
  assert.equal(where, "BUFFER");
  assert.equal(stopFor({ variant: "S1", direction: "SHORT", entryPrice: 7180, zone: Z, where }).stop, 7216);
  assert.equal(stopFor({ variant: "S2", direction: "SHORT", entryPrice: 7180, zone: Z, where }).stop, 7227);
  assert.equal(stopFor({ variant: "S0", direction: "SHORT", entryPrice: 7180, zone: Z, where }).stop, 7244.25);
});

test("inside the zone keeps S0 in every variant; far side and beyond the buffer are not BUFFER", () => {
  for (const v of ["S1", "S2"]) assert.equal(stopFor({ variant: v, direction: "LONG", entryPrice: 7200, zone: Z, where: "INSIDE" }).rule, "S0");
  assert.equal(entryLocation({ direction: "LONG", entryPrice: 7200, zone: Z, buffer: B20 }).where, "INSIDE");
  assert.equal(entryLocation({ direction: "LONG", entryPrice: 7180, zone: Z, buffer: B20 }).where, "OUTSIDE"); // far side
  assert.equal(entryLocation({ direction: "LONG", entryPrice: 7234.25, zone: Z, buffer: B20 }).where, "OUTSIDE"); // 8.25 > 8
  assert.equal(entryLocation({ direction: "LONG", entryPrice: 7234, zone: Z, buffer: B20 }).where, "BUFFER");
});

test("15% buffer has a 2-pt minimum; 20% has none", () => {
  const narrow = { lo: 7000, hi: 7010, mid: 7005 };
  assert.equal(bufferPoints(narrow, B15), 2);
  assert.equal(bufferPoints(narrow, B20), 2);
  const tiny = { lo: 7000, hi: 7005, mid: 7002.5 };
  assert.equal(bufferPoints(tiny, B20), 1);
  assert.equal(entryLocation({ direction: "LONG", entryPrice: 7006.5, zone: tiny, buffer: B15 }).where, "BUFFER");
  assert.equal(entryLocation({ direction: "LONG", entryPrice: 7006.5, zone: tiny, buffer: B20 }).where, "OUTSIDE");
  assert.equal(entryLocation({ direction: "LONG", entryPrice: 7232, zone: Z, buffer: B15 }).where, "BUFFER");
  assert.equal(entryLocation({ direction: "LONG", entryPrice: 7232.25, zone: Z, buffer: B15 }).where, "OUTSIDE");
});

test("live P1: near edge, or 80% of entry->edge when the midline gap is > 80", () => {
  const tzNear = { lo: 7260, hi: 7300, mid: 7280 }; // gap 74
  assert.deepEqual(liveP1({ direction: "LONG", entryPrice: 7230, entryZone: Z, targetZone: tzNear }), { p1: 7260, rule: "NEAR_EDGE" });
  const tzWide = { lo: 7290, hi: 7330, mid: 7310 }; // gap 104
  assert.deepEqual(liveP1({ direction: "LONG", entryPrice: 7230, entryZone: Z, targetZone: tzWide }), { p1: 7278, rule: "80PCT_WIDE_GAP" });
});

test("stop first when the stop and a target are in the same bar", () => {
  const r = simulateTrade({ direction: "LONG", entryPrice: 7230, stopPrice: 7196, targets: [7260, 7280, 7280], bars: [bar(0, 7230, 7265, 7190, 7200)] });
  assert.equal(r.p1Reached, false);
  assert.equal(r.totalPoints, -102);
  assert.equal(r.dollars, -510);
  assert.equal(r.protectiveStopHit, true);
});

test("gap through the stop fills at the open", () => {
  const r = simulateTrade({ direction: "LONG", entryPrice: 7230, stopPrice: 7196, targets: [7260, 7280, 7280], bars: [bar(0, 7231, 7232, 7228, 7229), bar(60, 7190, 7192, 7185, 7188)] });
  assert.equal(r.contracts[0].price, 7190);
  assert.equal(r.totalPoints, -120);
});

test("halfway-to-P1 breakeven applies from the NEXT bar only", () => {
  // P1 7260 (30 pts): bar 1 reaches +16 (halfway) and also dips to 7200 -> the old stop still holds that bar
  const bars = [bar(0, 7230, 7246, 7200, 7240), bar(60, 7240, 7241, 7229, 7230)];
  const r = simulateTrade({ direction: "LONG", entryPrice: 7230, stopPrice: 7196, targets: [7260, 7280, 7280], bars });
  assert.equal(r.halfwayBreakevenArmed, true);
  assert.equal(r.contracts[0].reason, "BREAKEVEN_STOP");
  assert.equal(r.totalPoints, 0);
  const off = simulateTrade({ direction: "LONG", entryPrice: 7230, stopPrice: 7196, targets: [7260, 7280, 7280], bars, halfwayBreakeven: false });
  assert.equal(off.open, true);
});

test("after P1: 50% lock of best, never below breakeven, tighten only; 2 MES drops C3", () => {
  const bars = [
    bar(0, 7230, 7262, 7229, 7261), // P1 7260 hit
    bar(60, 7261, 7276, 7258, 7275), // best +46 -> lock from next bar 7253
    bar(120, 7275, 7276, 7250, 7252), // lock 7253 hit
  ];
  const r3 = simulateTrade({ direction: "LONG", entryPrice: 7230, stopPrice: 7196, targets: [7260, 7280, 7280], bars });
  assert.deepEqual(r3.contracts.map((c) => c.price), [7260, 7253, 7253]);
  assert.equal(r3.totalPoints, 30 + 23 + 23);
  const r2 = simulateTrade({ direction: "LONG", entryPrice: 7230, stopPrice: 7196, targets: [7260, 7280, 7280], bars, contracts: 2 });
  assert.equal(r2.contracts.length, 2);
  assert.equal(r2.dollars, (30 + 23) * 5);
});

test("tighter S1 stop can turn an S0 winner into a loss (winners stopped out counted)", () => {
  const bars = [bar(0, 7230, 7231, 7192, 7200), bar(60, 7200, 7262, 7199, 7261), bar(120, 7261, 7285, 7260, 7284)];
  const s0 = simulateTrade({ direction: "LONG", entryPrice: 7230, stopPrice: 7168, targets: [7260, 7280, 7280], bars });
  const s1 = simulateTrade({ direction: "LONG", entryPrice: 7230, stopPrice: 7196, targets: [7260, 7280, 7280], bars });
  assert.ok(s0.dollars > 0);
  assert.ok(s1.dollars < 0);
  const sum = summarize([{ ...s1, key: "a" }], new Map([["a", { ...s0, key: "a" }]]));
  assert.equal(sum.winnersStoppedOut, 1);
  assert.equal(sum.largestLoss, s1.dollars);
  assert.equal(sum.winRate, 0);
});

test("held + Engine 4 calls: v7 needs held >= 2 and gate Engine 4; v5 needs 2 qualified checks + participation; one per episode", () => {
  const zone = { lo: 7186, hi: 7226 };
  const mk = (i, o) => ({ utc: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), price: 7230, v5: { dir: "NEUTRAL", qualified: false, zone }, e4v5: null, v7: null, gate: null, ...o });
  const v7 = (held, e4) => ({ v7: { dir: "LONG", held }, gate: { zone, e4confirmed: e4, e4dir: e4 ? "LONG" : null } });
  const checks = [
    mk(0, v7(1, true)),
    mk(1, v7(2, false)),
    mk(2, v7(2, true)), // v7 call
    mk(3, v7(3, true)), // same episode
    mk(4, { v5: { dir: "LONG", qualified: true, zone }, e4v5: { confirmed: true, dir: "LONG" } }), // first v5 check: not held yet
    mk(5, { v5: { dir: "LONG", qualified: true, zone }, e4v5: { confirmed: true, dir: "LONG" } }), // v5 call
    mk(6, { v5: { dir: "LONG", qualified: true, zone }, e4v5: { confirmed: true, dir: "LONG" } }),
    mk(7, { v5: { dir: "SHORT", qualified: true, zone }, e4v5: { confirmed: true, dir: "LONG" } }), // opposite Engine 4
    mk(8, { v5: { dir: "SHORT", qualified: true, zone }, e4v5: { confirmed: true, dir: "SHORT", hardBlocked: true } }),
  ];
  const calls = findHeldConfirmedCalls(checks);
  assert.deepEqual(calls.map((c) => [c.engine, c.direction, new Date(c.utc).getUTCMinutes()]), [["v7", "LONG", 2], ["v5", "LONG", 5]]);
});

test("extractCheck reads the fields from a synthetic snapshot; needsEngine4 skips far-away checks", () => {
  const snap = {
    snapshotTime: "2026-12-01T00:00:00Z", currentPrice: 7230,
    strategies: { "intraday_scalp@10m": { confluence: { context: {
      reaction: {
        engine3Strategy1Handoff: { direction: "LONG", engine3Strategy1QualifiedForEngine6: true, zone: { lo: 7186, hi: 7226 } },
        engine3V7: { direction: "LONG", heldCycles: 2, entryOk: "yes" },
        engine3V7LiveGate: { approved: true, zone: { low: 7186, high: 7226 }, engine4: { confirmed: true, direction: "LONG" } },
      },
      volume: { engine4AuthorizedReactionParticipation: { participationConfirmed: true, intendedDirection: "LONG", hardBlocked: false } },
    } } } },
  };
  const c = extractCheck(snap);
  assert.equal(c.price, 7230);
  assert.deepEqual(c.v5, { dir: "LONG", qualified: true, zone: { lo: 7186, hi: 7226 } });
  assert.equal(c.gate.e4confirmed, true);
  assert.equal(c.e4v5.confirmed, true);
  assert.equal(needsEngine4(c), true);
  assert.equal(needsEngine4({ ...c, price: 7300 }), false);
  assert.equal(needsEngine4({ ...c, v5: { ...c.v5, dir: "NEUTRAL" }, v7: { dir: "WAIT" } }), false);
});
