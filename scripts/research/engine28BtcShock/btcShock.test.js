// Engine 28 Backtester — BTC shock vs Engine 22 count breaks. Synthetic fixtures only.
// Run: node --test scripts/research/engine28BtcShock/btcShock.test.js
import test from "node:test";
import assert from "node:assert/strict";
import {
  H, priceAt, pctChange, pointChange, pearson, rollingCorr, adverse, liveWindowShock, measureEvent, table2x2,
  leadHours, shockDays, fisherOneSided,
} from "./btcShock.core.js";
import { EVENTS } from "./events.js";

const T0 = 1_000_000_800; // multiple of 600 (10m boundary)
const bars = (closes, tf, start = T0) => closes.map((c, i) => ({ time: start + i * tf, open: c, high: c, low: c, close: c }));

test("priceAt: uses only bars that have ENDED by t (no lookahead)", () => {
  const b = bars([100, 110, 120], 600);
  assert.equal(priceAt(b, T0 + 599, 600), null); // first bar not closed yet
  assert.deepEqual(priceAt(b, T0 + 600, 600), { price: 100, at: T0 + 600 });
  assert.equal(priceAt(b, T0 + 1199, 600).price, 100);
  assert.equal(priceAt(b, T0 + 10_000, 600).price, 120);
});

test("pctChange: 24h change from the last known closes; real gaps beyond maxStale give null", () => {
  const b = bars(Array.from({ length: 30 }, (_, i) => 100 + i), H); // +1 per hour
  const t = T0 + 30 * H; // last bar (close 129) ended
  assert.ok(Math.abs(pctChange(b, t, 24 * H, H) - ((129 - 105) / 105) * 100) < 1e-9);
  // Market closed: last close stands in (within maxStale).
  assert.ok(pctChange(b, t + 10 * H, 24 * H, H) != null);
  // Feed gap longer than maxStale -> null, not 0.
  assert.equal(pctChange(b, t + 10 * H, 24 * H, H, 6 * H), null);
  assert.equal(pctChange(b, T0 + 2 * H, 24 * H, H), null); // nothing 24h earlier
});

test("pointChange: VIX points", () => {
  const b = bars([20, 21, 25], H);
  assert.equal(pointChange(b, T0 + 3 * H, 2 * H, H), 5);
});

test("pearson: +1, -1 and degenerate", () => {
  assert.ok(Math.abs(pearson([1, 2, 3, 4], [2, 4, 6, 8]) - 1) < 1e-12);
  assert.ok(Math.abs(pearson([1, 2, 3, 4], [8, 6, 4, 2]) + 1) < 1e-12);
  assert.equal(pearson([1, 1, 1], [1, 2, 3]), null);
  assert.equal(pearson([1, 2], [1, 2]), null);
});

test("rollingCorr: joins on the same hour, skips non-consecutive hours, ignores bars after t", () => {
  const start = 3600 * 280_000;
  const btcC = [100, 101, 99, 102, 98, 103, 97, 104];
  const btc = bars(btcC, H, start);
  const es = bars(btcC.map((c) => c * 50), H, start); // same % moves -> r = 1
  const t = start + btcC.length * H;
  const r = rollingCorr(es, btc, t);
  assert.ok(Math.abs(r.r - 1) < 1e-9);
  assert.equal(r.n, btcC.length - 1);
  // Remove one ES hour: the two returns that span it are dropped.
  const esGap = es.filter((_, i) => i !== 4);
  assert.equal(rollingCorr(esGap, btc, t).n, btcC.length - 3);
  // A future bar that would flip the sign is not used.
  const future = [...es, { time: t, open: 0, high: 0, low: 0, close: 1 }];
  assert.ok(Math.abs(rollingCorr(future, [...btc, { time: t, open: 0, high: 0, low: 0, close: 1e6 }], t).r - 1) < 1e-9);
});

test("adverse: BTC down is against a count whose kill is below", () => {
  assert.equal(adverse(-6, "DOWN"), 6);
  assert.equal(adverse(-6, "UP"), -6);
  assert.equal(adverse(null, "DOWN"), null);
});

test("liveWindowShock: finds the first crossing of each threshold inside the live window only", () => {
  // BTC flat at 100 for 30h, then falls 1% per 10m bar.
  const flat = Array(180).fill(100);
  const fall = Array.from({ length: 30 }, (_, i) => 100 * (1 - 0.01 * (i + 1)));
  const b = bars([...flat, ...fall], 600);
  const fallStart = T0 + 180 * 600;
  const r = liveWindowShock(b, fallStart, fallStart + 30 * 600, "DOWN", [3, 5, 8]);
  assert.equal(r.firstAt[3], fallStart + 3 * 600); // close of the 3rd falling bar
  assert.equal(r.firstAt[5], fallStart + 5 * 600);
  assert.ok(r.maxAdv > 29);
  // Same data, UP kill side -> never adverse.
  const up = liveWindowShock(b, fallStart, fallStart + 30 * 600, "UP", [3]);
  assert.equal(up.firstAt[3], null);
  // A window that ends before the fall sees nothing.
  assert.equal(liveWindowShock(b, fallStart - 3600, fallStart, "DOWN", [3]).firstAt[3], null);
});

test("table2x2 + leadHours + fisher on a hand-built set", () => {
  const ms = [
    { outcome: "BROKE", adv24: 6, live: { maxAdv: 6, firstAt: { 3: 100, 5: 200 } }, T: 200 + 2 * H },
    { outcome: "BROKE", adv24: 1, live: { maxAdv: 4, firstAt: { 3: 100 } }, T: 100 + H },
    { outcome: "BROKE", adv24: -2, live: { maxAdv: -1, firstAt: {} }, T: 0 },
    { outcome: "WORKED", adv24: 3.5, live: { maxAdv: 3.5, firstAt: {} }, T: 0 },
    { outcome: "WORKED", adv24: null, live: { maxAdv: null, firstAt: {} }, T: 0 },
  ];
  const t3 = table2x2(ms, 3, "live");
  assert.deepEqual([t3.shockBroke, t3.shockWorked, t3.calmBroke, t3.calmWorked, t3.missing], [2, 1, 1, 0, 1]);
  assert.equal(t3.breaksFlagged, 2 / 3);
  const t5 = table2x2(ms, 5, "atT");
  assert.deepEqual([t5.shockBroke, t5.shockWorked, t5.calmBroke, t5.calmWorked], [1, 0, 2, 1]);
  assert.equal(leadHours(ms[0], 5), 2);
  assert.equal(leadHours(ms[2], 3), null);
  // Fisher: 5/0/1/4 -> C(6,5)C(4,0)/C(10,5) = 6/252
  assert.ok(Math.abs(fisherOneSided(5, 0, 1, 4) - 6 / 252) < 1e-9);
  assert.ok(Math.abs(fisherOneSided(0, 0, 0, 0) - 1) < 1e-9);
});

test("measureEvent: end-to-end on synthetic BTC slide before a DOWN kill", () => {
  const n = 6 * 48; // 48h of 10m bars
  const btcC = Array.from({ length: n }, (_, i) => (i < n - 36 ? 100 : 100 - (i - (n - 36)) * 0.5)); // -18% in last 6h
  const esC = Array.from({ length: n }, (_, i) => (i < n - 36 ? 5000 : 5000 - (i - (n - 36)) * 2));
  const data = {
    btc10m: bars(btcC, 600), es10m: bars(esC, 600),
    btc1h: bars(btcC.filter((_, i) => i % 6 === 5), H, T0), es1h: bars(esC.filter((_, i) => i % 6 === 5), H, T0),
    vix1h: bars(Array(48).fill(20), H, T0),
  };
  const T = T0 + n * 600;
  const ev = { id: "X", outcome: "BROKE", killSide: "DOWN", startUtc: T - 12 * H, anchorUtc: T };
  const m = measureEvent(ev, data, [3, 5, 8]);
  assert.ok(m.btc4 < -10 && m.btc24 < -15);
  assert.ok(m.adv24 > 15);
  assert.ok(m.live.firstAt[3] < m.live.firstAt[8]);
  assert.equal(m.vix24, 0);
  const lead8 = leadHours(m, 8);
  assert.ok(lead8 > 0 && lead8 < 6);
});

test("shockDays: counts distinct UTC days with |24h| >= x", () => {
  const start = 86400 * 20_000; // midnight UTC
  const c = Array.from({ length: 72 }, (_, i) => (i < 30 ? 100 : 90)); // -10% step at hour 30
  const d = shockDays(bars(c, H, start), 8, start, start + 72 * H);
  // The drop is visible from hour 31 to hour 54 (24h window): UTC days 2 and 3 of the series.
  const day = (h) => new Date((start + h * H) * 1000).toISOString().slice(0, 10);
  assert.deepEqual(d, [day(31), day(54)]);
});

test("events: one per kill bar, valid fields, live window before anchor, outcomes known", () => {
  const ids = new Set();
  for (const e of EVENTS) {
    assert.ok(!ids.has(e.id)); ids.add(e.id);
    assert.ok(["BROKE", "WORKED"].includes(e.outcome));
    assert.ok(["UP", "DOWN"].includes(e.killSide));
    assert.ok(e.startUtc < e.anchorUtc, e.id);
  }
  const broke = EVENTS.filter((e) => e.outcome === "BROKE").map((e) => e.anchorUtc);
  assert.equal(new Set(broke).size, broke.length);
});
