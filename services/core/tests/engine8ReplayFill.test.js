// Engine 8 replayPaperFill (Engine 20 backtest, #986). Synthetic 2099 prices only (public repo):
// the shapes copy the Dec 3 / Dec 9 / Dec 17 PAPER fills (direction, stop distance at the fill), not
// their prices.
import test from "node:test";
import assert from "node:assert/strict";
import { replayPaperFill, REPLAY_FILL_VERSION } from "../logic/trading/engine8ReplayFill.js";

const MIN = 60000;
const T0 = Date.parse("2099-01-07T16:00:00Z");

// Bars with OPEN times; the last one is still forming at asOf.
function bars({ closes, start = T0, minutes = 1 }) {
  return closes.map((c, i) => ({ time: (start + i * minutes * MIN) / 1000, open: c, high: c + 1, low: c - 1, close: c }));
}
const block = (n, price) => ({ blockId: `BLOCK_${n}`, targetId: `T${n}`, contracts: 1, targetPrice: price, afterExitAction: n === 3 ? "CLOSE_REMAINDER" : "HOLD" });
function ticket({ direction, stop, t1, t2, extra = {} }) {
  const blocks = [block(1, t1), block(2, t2), block(3, t2)];
  const targets = [{ targetId: "T1", price: t1, contracts: 1 }, { targetId: "T2", price: t2, contracts: 1 }, { targetId: "T3", price: t2, contracts: 1 }];
  return {
    idempotencyKey: "GO-1", strategyId: "intraday_scalp@10m", direction, qty: 3, stop: { price: stop },
    threeBlockManagement: { enabled: true, totalContracts: 3, blocks }, blocks, officialTargets: targets,
    ...extra,
  };
}
// asOf = 20 s after the 3rd bar closed (bars 0..2 closed, bar 3 forming)
const ASOF = T0 + 3 * MIN + 20000;

test("Dec 17 shape: SHORT, 72.5 pts from the fill -> 1 contract, P1-only plan, price = last closed 1m close", () => {
  const r = replayPaperFill({
    ticket: ticket({ direction: "SHORT", stop: 1072.5, t1: 960, t2: 940 }),
    bars1m: bars({ closes: [1002, 1001, 1000, 990] }), asOf: ASOF, contract: "ESH99",
    switches: { STRATEGY1_RISK40_SIZING_ENABLED: "1" },
  });
  assert.equal(r.filled, true, JSON.stringify(r.reasons));
  assert.equal(r.price, 1000, "close of the last CLOSED bar, not the forming one (990)");
  assert.equal(r.time, new Date(ASOF).toISOString(), "booked at the moment Engine 8 executes, as live");
  assert.equal(r.entry.marketEntry.barCloseTime, new Date(T0 + 3 * MIN).toISOString());
  assert.equal(r.contracts, 1);
  assert.equal(r.engine7ActualSizing.riskPoints, 72.5);
  assert.equal(r.plan.blocks.length, 1);
  assert.equal(r.plan.blocks[0].targetId, "T1");
  assert.equal(r.plan.blocks[0].afterExitAction, "CLOSE_REMAINDER");
  assert.deepEqual(r.reasons, ["FILLED_1_CONTRACT_RISK_OVER_40"]);
  // shaped for Engine 9's trade.entry
  assert.equal(r.entry.price, 1000);
  assert.equal(r.entry.marketEntry.contract, "ESH99");
  assert.equal(r.entry.qty, 1);
  assert.equal(r.ticket.qty, 1);
  assert.equal(r.version, REPLAY_FILL_VERSION);
});

test("Dec 3 shape: SHORT, 40.00 pts from the fill -> 3 contracts, 3-block plan", () => {
  const r = replayPaperFill({ ticket: ticket({ direction: "SHORT", stop: 1040, t1: 980, t2: 960 }),
    bars1m: bars({ closes: [1003, 1001, 1000, 999] }), asOf: ASOF, contract: "ESH99" });
  assert.equal(r.filled, true, JSON.stringify(r.reasons));
  assert.equal(r.contracts, 3);
  assert.equal(r.engine7ActualSizing.riskPoints, 40);
  assert.equal(r.plan.blocks.length, 3);
  assert.deepEqual(r.reasons, ["FILLED_3_CONTRACTS"]);
});

test("Dec 9 shape: LONG, 40.25 pts from the fill -> 1 contract", () => {
  const r = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 959.75, t1: 1030, t2: 1050 }),
    bars1m: bars({ closes: [998, 999, 1000, 1004] }), asOf: ASOF, contract: "ESH99" });
  assert.equal(r.filled, true, JSON.stringify(r.reasons));
  assert.equal(r.contracts, 1);
  assert.equal(r.engine7ActualSizing.riskPoints, 40.25);
});

test("a planned 1 goes back to 3 when the fill risk is <= 40 (owner Dec 20 10:30)", () => {
  const r = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050, extra: { qty: 1 } }),
    bars1m: bars({ closes: [998, 999, 1000] }), asOf: ASOF, contract: "ESH99" });
  assert.equal(r.filled, true);
  assert.equal(r.contracts, 3);
});

test("no fill: stale bar (last close more than 2 min before asOf)", () => {
  const r = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050 }),
    bars1m: bars({ closes: [998, 999, 1000] }), asOf: T0 + 3 * MIN + 2 * MIN + 1000, contract: "ESH99" });
  assert.equal(r.filled, false);
  assert.deepEqual(r.reasons, ["NO_FILL_STALE_BAR"]);
});

test("no fill: no stop", () => {
  const t = ticket({ direction: "LONG", stop: null, t1: 1030, t2: 1050 });
  const r = replayPaperFill({ ticket: t, bars1m: bars({ closes: [1000, 1000, 1000] }), asOf: ASOF, contract: "ESH99" });
  assert.deepEqual(r.reasons, ["NO_FILL_NO_STOP"]);
});

test("no fill: stop on the wrong side of the fill", () => {
  const r = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 1010, t1: 1030, t2: 1050 }),
    bars1m: bars({ closes: [1000, 1000, 1000] }), asOf: ASOF, contract: "ESH99" });
  assert.equal(r.filled, false);
  assert.deepEqual(r.reasons, ["NO_FILL_NO_VALID_STOP_AT_ENTRY"]);
});

test("no fill: a trade is already open, or this GO already filled", () => {
  const b = bars({ closes: [1000, 1000, 1000] });
  const open = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050, extra: { openTrade: { tradeId: "X" } } }),
    bars1m: b, asOf: ASOF, contract: "ESH99" });
  assert.deepEqual(open.reasons, ["NO_FILL_TRADE_ALREADY_OPEN"]);
  const dup = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050, extra: { filledKeys: ["GO-1"] } }),
    bars1m: b, asOf: ASOF, contract: "ESH99" });
  assert.deepEqual(dup.reasons, ["NO_FILL_DUPLICATE"]);
});

test("no fill: limit orders are not in the backtest; no Engine 9 plan; no contract given for the bars", () => {
  const b = bars({ closes: [1000, 1000, 1000] });
  const noContract = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050 }),
    bars1m: b, asOf: ASOF, contract: null });
  assert.deepEqual(noContract.reasons, ["NO_FILL_WRONG_CONTRACT"], "the harness must say which ES contract the bars are");
  const lim = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050, extra: { entryType: "RETEST_LIMIT" } }),
    bars1m: b, asOf: ASOF, contract: "ESH99" });
  assert.deepEqual(lim.reasons, ["NO_FILL_LIMIT_NOT_IN_BACKTEST"]);
  const t = ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050 });
  delete t.threeBlockManagement; delete t.blocks;
  const noPlan = replayPaperFill({ ticket: t, bars1m: b, asOf: ASOF, contract: "ESH99" });
  assert.equal(noPlan.filled, false);
  assert.equal(noPlan.reasons[0], "NO_FILL_PLAN_MISMATCH");
});

test("5m bars (Oct 20 – Nov 29): last closed 5m close, flagged FILL_ON_5M_APPROX", () => {
  const b = bars({ closes: [1003, 1001, 1000, 995], minutes: 5 });
  const asOf = T0 + 3 * 5 * MIN + 4 * MIN; // 4 min after the 3rd 5m bar closed: fresh on 5m bars
  const r = replayPaperFill({ ticket: ticket({ direction: "SHORT", stop: 1030, t1: 980, t2: 960 }),
    bars1m: b, asOf, contract: "ESZ98", barMinutes: 5 });
  assert.equal(r.filled, true, JSON.stringify(r.reasons));
  assert.equal(r.price, 1000);
  assert.deepEqual(r.approximations, ["FILL_ON_5M_APPROX"]);
  assert.equal(r.entry.marketEntry.priceSource, "ES_5M_LAST_CLOSED_BAR_CLOSE");
  const stale = replayPaperFill({ ticket: ticket({ direction: "SHORT", stop: 1030, t1: 980, t2: 960 }),
    bars1m: b, asOf: T0 + 4 * 5 * MIN + 6 * MIN, contract: "ESZ98", barMinutes: 5 }); // last bar closed 6 min before
  assert.deepEqual(stale.reasons, ["NO_FILL_STALE_BAR"]);
});

test("pure: same inputs twice -> the same output; the input ticket is never changed", () => {
  const t = ticket({ direction: "SHORT", stop: 1072.5, t1: 960, t2: 940 });
  const before = JSON.stringify(t);
  const input = { ticket: t, bars1m: bars({ closes: [1002, 1001, 1000, 990] }), asOf: ASOF, contract: "ESH99", switches: { STRATEGY1_RISK40_SIZING_ENABLED: "1" } };
  const a = replayPaperFill(input);
  const b = replayPaperFill(input);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(t), before);
});

test("missing 1m bar: entry time is the execution moment, never before it (no pre-fill prices managed)", () => {
  const b = [{ time: (T0 - MIN) / 1000, open: 1000, high: 1001, low: 999, close: 1000 }, { time: T0 / 1000, open: 1000, high: 1001, low: 999, close: 1000 }, { time: (T0 + 2 * MIN) / 1000, open: 1000, high: 1001, low: 999, close: 1000 }];
  const asOf = T0 + 2 * MIN + 30000; // the 16:02 bar is still forming; last closed = 16:00 bar (closed 16:01)
  const r = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050 }), bars1m: b, asOf, contract: "ESH99" });
  assert.equal(r.filled, true);
  assert.equal(r.time, new Date(asOf).toISOString());
});

test("no fill: 5m bars passed as 1m (would be lookahead)", () => {
  const r = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050 }),
    bars1m: bars({ closes: [1000, 1000, 1000], minutes: 5 }), asOf: T0 + 10 * MIN + 90000, contract: "ESH99" });
  assert.deepEqual(r.reasons, ["NO_FILL_BAR_LENGTH_MISMATCH"]);
});

test("the backtest only models the 40-point switch ON; a bad ticket never stops the run", () => {
  const b = bars({ closes: [1000, 1000, 1000] });
  const off = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050 }), bars1m: b, asOf: ASOF,
    contract: "ESH99", switches: { STRATEGY1_RISK40_SIZING_ENABLED: "0" } });
  assert.deepEqual(off.reasons, ["NO_FILL_RISK40_OFF_NOT_MODELLED"]);
  const bad = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050, extra: { fn: () => 1 } }),
    bars1m: b, asOf: ASOF, contract: "ESH99" });
  assert.equal(bad.filled, false);
  assert.deepEqual(bad.reasons, ["NO_FILL_ERROR"]);
});

test("bar times written as text seconds are read like live (spacing check included)", () => {
  const b = bars({ closes: [1000, 1000, 1000], minutes: 5 }).map((x) => ({ ...x, time: String(x.time) }));
  const r = replayPaperFill({ ticket: ticket({ direction: "LONG", stop: 970, t1: 1030, t2: 1050 }), bars1m: b, asOf: T0 + 10 * MIN + 90000, contract: "ESH99" });
  assert.deepEqual(r.reasons, ["NO_FILL_BAR_LENGTH_MISMATCH"]);
});
