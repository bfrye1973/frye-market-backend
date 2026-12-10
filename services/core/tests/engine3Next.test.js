// NEW Engine 3 ("next") — unit tests, synthetic bars only (no licensed market data).
import test from "node:test";
import assert from "node:assert/strict";
import {
  decideZone, build5m, strategy1Stop, breakEvents, acceptanceEvents, grabEvents, blocksAt, engine22Alert, engine3NextEnabled,
} from "../logic/engine3/next/decideZone.js";
import { NEXT_CONFIG } from "../logic/engine3/next/nextConfig.js";
import { zoneOf } from "../logic/engine3/reader/readZone.js";

const MIN = 60000, T0 = Date.UTC(2026, 11, 7, 15, 0); // a 10m-aligned start
const ZONE = { low: 7000, high: 7040 }; // midline 7020, buffer 8
const z = zoneOf(ZONE);
// 5m bars from [open, high, low, close] rows, back to back from T0.
const mk = (rows, t0 = T0) => rows.map(([o, h, l, c], i) => ({ startMs: t0 + i * 5 * MIN, closeTimeMs: t0 + (i + 1) * 5 * MIN, open: o, high: h, low: l, close: c, volume: 100 }));
const bar = (c, o = c) => [o, Math.max(o, c) + 1, Math.min(o, c) - 1, c];
const endOf = (b) => b.at(-1).closeTimeMs;

// Approach from below, sit in the bottom half, then a 10m close above the midline and a 5m close that holds.
const BREAK_LONG = mk([bar(6980), bar(6981), bar(7008, 6995), bar(7010), bar(7012), bar(7014), bar(7024, 7015), bar(7026), bar(7027)]);

test("switch is OFF by default", () => {
  assert.equal(engine3NextEnabled({}), false);
  assert.equal(engine3NextEnabled({ ENGINE3_NEXT_ENABLED: "yes" }), true);
});

test("Strategy 1 stop is 0.25% beyond the far edge (owner-locked)", () => {
  assert.equal(strategy1Stop("LONG", z), 6982.5);
  assert.equal(strategy1Stop("SHORT", z), 7057.75); // 7057.6 rounded outward to the tick
});

test("breaks and holds: 10m close past the midline + the next 5m close holds = GO LONG", () => {
  const r = decideZone({ zone: ZONE, bars5m: BREAK_LONG, now: endOf(BREAK_LONG) });
  assert.equal(r.state, "GO_LONG");
  assert.equal(r.go.signal, "BREAK_HOLD");
  assert.equal(r.go.startMs, endOf(BREAK_LONG));
  assert.equal(r.go.stop, 6982.5);
});

test("breaks and holds needs the 5m confirmation: no GO at the 10m close alone", () => {
  const b = BREAK_LONG.slice(0, -1);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.state, "WAIT");
});

test("break modes: 10m+5m confirms 5 min later than 5m+5m and earlier than 10m+10m", () => {
  const e5 = BREAK_LONG.slice(2), e10 = [];
  for (let i = 0; i + 1 < e5.length; i += 2) if (e5[i].startMs % (10 * MIN) === 0) e10.push({ ...e5[i], closeTimeMs: e5[i + 1].closeTimeMs, high: Math.max(e5[i].high, e5[i + 1].high), low: Math.min(e5[i].low, e5[i + 1].low), close: e5[i + 1].close });
  const at = (mode) => breakEvents(e5, e10, z, "BELOW", { ...NEXT_CONFIG, breakConfirm: mode }).find((e) => e.side === "LONG")?.atMs ?? null;
  assert.ok(at("5m+5m") < at("10m+5m"));
  assert.equal(at("10m+10m"), null); // only one 10m close past the midline so far
});

test("one 5m close against does not end the GO; two in a row do (no flicker)", () => {
  const one = mk([...BREAK_LONG.map((b) => [b.open, b.high, b.low, b.close]), bar(7018), bar(7025)]);
  const r1 = decideZone({ zone: ZONE, bars5m: one, now: endOf(one) });
  assert.equal(r1.state, "GO_LONG");
  const two = mk([...BREAK_LONG.map((b) => [b.open, b.high, b.low, b.close]), bar(7018), bar(7017)]);
  const r2 = decideZone({ zone: ZONE, bars5m: two, now: endOf(two) });
  assert.equal(r2.lastGo.side, "LONG");
  assert.equal(r2.lastGo.endReason, "TWO_5M_CLOSES_PAST_MIDLINE_AGAINST");
  assert.equal(r2.state, "GO_SHORT"); // the same closes are a 10m close below the midline + a 5m hold = a real SHORT break
});

test("a wick through the midline that closes back does not end the GO", () => {
  const b = mk([...BREAK_LONG.map((x) => [x.open, x.high, x.low, x.close]), [7026, 7027, 7012, 7024], [7024, 7026, 7010, 7023]]);
  assert.equal(decideZone({ zone: ZONE, bars5m: b, now: endOf(b) }).state, "GO_LONG");
});

test("GO ends when price reaches the next zone", () => {
  const b = mk([...BREAK_LONG.map((x) => [x.open, x.high, x.low, x.close]), [7027, 7062, 7026, 7060]]);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b), nextZoneAbove: { low: 7060, high: 7090 } });
  assert.equal(r.lastGo.endReason, "NEXT_ZONE_REACHED");
});

test("GO ends after 60 min with no fill, and stays on when Engine 8 filled it", () => {
  const rows = [...BREAK_LONG.map((x) => [x.open, x.high, x.low, x.close]), ...Array.from({ length: 13 }, () => bar(7026))];
  const b = mk(rows);
  assert.equal(decideZone({ zone: ZONE, bars5m: b, now: endOf(b) }).lastGo.endReason, "TIME_LIMIT_NO_FILL");
  const filled = decideZone({ zone: ZONE, bars5m: b, now: endOf(b), fill: { side: "LONG", atMs: endOf(BREAK_LONG) + 5 * MIN } });
  assert.equal(filled.state, "GO_LONG");
});

test("acceptance counts only closes inside the zone (the Dec 10 09:52 root cause)", () => {
  const ten = (c, i) => ({ startMs: T0 + i * 10 * MIN, closeTimeMs: T0 + (i + 1) * 10 * MIN, open: c, high: c + 1, low: c - 1, close: c, volume: 1 });
  const outside = [7041, 7043, 7045, 7042, 7044, 7046].map(ten); // above the zone top, inside the buffer
  assert.equal(acceptanceEvents(outside, z, NEXT_CONFIG).length, 0);
  const inside = [7025, 7028, 7030, 7026, 7029, 7031].map(ten);
  assert.equal(acceptanceEvents(inside, z, NEXT_CONFIG)[0].side, "LONG");
});

test("liquidity grab needs all four checks, including Engine 4 volume", () => {
  // Price above the midline, fast drop through it, close back above, then two 5m closes above.
  const b = mk([bar(7032), bar(7030), [7030, 7031, 7010, 7024], bar(7026), bar(7027)]);
  const without = grabEvents(b, z, NEXT_CONFIG, null);
  assert.equal(without[0].passed, false);
  assert.equal(without[0].detail.engine4, "MISSING");
  const withE4 = grabEvents(b, z, NEXT_CONFIG, () => "BUYERS");
  assert.equal(withE4[0].passed, true);
  assert.equal(grabEvents(b, z, NEXT_CONFIG, () => "SELLERS")[0].passed, false);
});

test("rule 15: no LONG in the bottom half before a 10m close above the midline", () => {
  const e10 = [{ startMs: T0, closeTimeMs: T0 + 10 * MIN, open: 7010, high: 7012, low: 7008, close: 7010 }];
  const bl = blocksAt("LONG", "BREAK_HOLD", T0 + 10 * MIN, 7012, [], e10, z, "BELOW", NEXT_CONFIG);
  assert.ok(bl.some((x) => x.rule === 15));
});

test("rule 16: no LONG into the top of the zone from below", () => {
  const bl = blocksAt("LONG", "LIQUIDITY_GRAB", T0, 7036, [], [{ startMs: T0 - 10 * MIN, closeTimeMs: T0, open: 7030, high: 7036, low: 7029, close: 7035 }], z, "BELOW", NEXT_CONFIG);
  assert.ok(bl.some((x) => x.rule === 16));
});

test("rule 16b: the last 10m close + the 5m close after it must hold the midline", () => {
  const e10 = [{ startMs: T0, closeTimeMs: T0 + 10 * MIN, open: 7025, high: 7026, low: 7022, close: 7025 }];
  const e5bad = [{ startMs: T0 + 10 * MIN, closeTimeMs: T0 + 15 * MIN, open: 7025, high: 7025, low: 7015, close: 7016 }];
  assert.ok(blocksAt("LONG", "BREAK_HOLD", T0 + 15 * MIN, 7016, e5bad, e10, z, "BELOW", NEXT_CONFIG).some((x) => x.rule === "16b"));
  const e5ok = [{ ...e5bad[0], close: 7024, low: 7022 }];
  assert.ok(!blocksAt("LONG", "BREAK_HOLD", T0 + 15 * MIN, 7024, e5ok, e10, z, "BELOW", NEXT_CONFIG).some((x) => x.rule === "16b"));
});

test("Engine 22 alert: fib within the zone buffer of the midline wakes the bots; never a GO", () => {
  const a = engine22Alert({ levels: [{ price: 7024, ratio: ".618" }] }, z);
  assert.equal(a.active, true);
  assert.deepEqual(a.wakes, ["CHART_READER", "ENGINE22_ZONE_LEARNER"]);
  assert.equal(engine22Alert({ levels: [{ price: 7031, ratio: ".5" }] }, z).active, false);
  const r = decideZone({ zone: ZONE, bars5m: BREAK_LONG.slice(0, 5), now: endOf(BREAK_LONG.slice(0, 5)), card: { levels: [{ price: 7020 }] } });
  assert.equal(r.state, "WAIT");
  assert.equal(r.alerts.rule19Watch, true);
});

test("stateless and no lookahead: future bars are ignored and the answer never depends on call order", () => {
  const now = endOf(BREAK_LONG);
  const future = mk([bar(7010), bar(7005)], now);
  const a = decideZone({ zone: ZONE, bars5m: [...BREAK_LONG, ...future], now });
  const b = decideZone({ zone: ZONE, bars5m: BREAK_LONG, now });
  assert.deepEqual(a, b);
});

test("weekend gap: candles from before the close still count (windows count candles, not clock time)", () => {
  const fri = BREAK_LONG.slice(0, 8); // ends on the 10m close past the midline (Friday's last candle)
  const sun = mk([bar(7027), bar(7028)], endOf(fri) + 49 * 60 * MIN); // reopens 49 h later
  const r = decideZone({ zone: ZONE, bars5m: [...fri, ...sun], now: endOf(sun) });
  assert.equal(r.go.signal, "BREAK_HOLD"); // Sunday's first 5m close confirms Friday's 10m break
  assert.equal(r.state, "GO_LONG");
});

test("build5m makes full 5m buckets only", () => {
  const ones = Array.from({ length: 7 }, (_, i) => ({ startMs: T0 + i * MIN, closeTimeMs: T0 + (i + 1) * MIN, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
  assert.equal(build5m(ones).length, 1);
});

// Replay core (research): visits, entries and scoring on synthetic bars.
import { replay, summarize, parseZones, findVisits } from "../../../scripts/research/engine3Next/replayNext.core.js";
test("replay: finds the visit, rebuilds the GO and scores all four entries (synthetic)", () => {
  const ones = [];
  BREAK_LONG.forEach((b) => { for (let k = 0; k < 5; k++) ones.push({ time: (b.startMs + k * MIN) / 1000, open: b.close, high: b.close + 0.5, low: b.close - 0.5, close: b.close, volume: 1 }); });
  for (let k = 0; k < 90; k++) ones.push({ time: (endOf(BREAK_LONG) + k * MIN) / 1000, open: 7027 + k, high: 7028 + k, low: 7026 + k, close: 7027 + k, volume: 1 });
  const zones = parseZones("| NEG 7000.00-7040.00\n | NEG 7060.00-7090.00");
  assert.equal(zones.length, 2);
  const rows = replay(ones, zones, { breakConfirm: "10m+5m" });
  assert.ok(rows.some((r) => r.side === "LONG" && r.signal === "BREAK_HOLD"));
  const s = summarize(rows);
  assert.equal(s.MARKET.filled >= 1, true);
  assert.equal(rows.find((r) => r.side === "LONG").entries.MARKET.result, "TARGET");
  assert.ok(Array.isArray(findVisits([], zones)));
});
