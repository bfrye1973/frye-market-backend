// NEW Engine 3 ("next") — unit tests, synthetic bars only (no licensed market data).
// Rulebook docs/engines/ENGINE3.md §0c. Core rule (owner Dec 10 18:31): above the midline longs are winning, below the
// midline shorts are winning; chop at the midline = NEUTRAL + alert, and it turns a GO off.
import test from "node:test";
import assert from "node:assert/strict";
import {
  decideZone, build5m, strategy1Stop, whoIsWinning, winningEvents, grabEvents, blocksAt, engine22Alert, engine3NextEnabled,
} from "../logic/engine3/next/decideZone.js";
import { NEXT_CONFIG } from "../logic/engine3/next/nextConfig.js";
import { zoneOf } from "../logic/engine3/reader/readZone.js";

const MIN = 60000, T0 = Date.UTC(2026, 11, 7, 15, 0); // a 10m-aligned start
const ZONE = { low: 7000, high: 7040 }; // midline 7020; buffer 15% = 6 pts
const z = zoneOf(ZONE);
// 5m bars from [open, high, low, close] rows, back to back from t0.
const mk = (rows, t0 = T0) => rows.map(([o, h, l, c], i) => ({ startMs: t0 + i * 5 * MIN, closeTimeMs: t0 + (i + 1) * 5 * MIN, open: o, high: h, low: l, close: c, volume: 100 }));
const flat = (c) => [c, c + 1, c - 1, c];
const green = (c) => [c - 2, c + 1, c - 3, c];
const red = (c) => [c + 2, c + 3, c - 1, c];
const endOf = (b) => b.at(-1).closeTimeMs;
const rowsOf = (b) => b.map((x) => [x.open, x.high, x.low, x.close]);

// Comes DOWN into the zone from above (approach ABOVE), holds above the midline: 10m close 7030 (T0+20) + the next 5m
// close 7028 (T0+25) both above 7020 = longs winning -> GO LONG at T0+25. Then two green 5m candles (entry).
const LONG_WIN = mk([flat(7060), flat(7058), [7056, 7057, 7043, 7044], flat(7030), flat(7028), green(7032), green(7034), green(7036)]);
const GO_AT = T0 + 25 * MIN;

test("switch is OFF by default", () => {
  assert.equal(engine3NextEnabled({}), false);
  assert.equal(engine3NextEnabled({ ENGINE3_NEXT_ENABLED: "yes" }), true);
});

test("Strategy 1 stop is 0.25% beyond the far edge (owner-locked)", () => {
  assert.equal(strategy1Stop("LONG", z), 6982.5);
  assert.equal(strategy1Stop("SHORT", z), 7057.75); // 7057.6 rounded outward to the tick
});

test("who is winning: 10m close + the 5m close after it — both above = LONG, both below = SHORT, split = CHOP", () => {
  const ten = (c, i) => ({ startMs: T0 + i * 10 * MIN, closeTimeMs: T0 + (i + 1) * 10 * MIN, open: c, high: c + 1, low: c - 1, close: c });
  const five = (c, i) => ({ startMs: T0 + (2 * i + 2) * 5 * MIN, closeTimeMs: T0 + (2 * i + 3) * 5 * MIN, open: c, high: c + 1, low: c - 1, close: c });
  const run = (p) => whoIsWinning(p.map((x, i) => five(x[1], i)), p.map((x, i) => ten(x[0], i)), z, NEXT_CONFIG).map((x) => x.status);
  assert.deepEqual(run([[7030, 7028]]), ["LONG"]);
  assert.deepEqual(run([[7010, 7012]]), ["SHORT"]);
  assert.deepEqual(run([[7030, 7012]]), ["CHOP"]);
  assert.deepEqual(run([[7010, 7030]]), ["CHOP"]);
  // A close within the 0.5-pt hold band counts for the side already winning; with nobody winning it is NEUTRAL.
  assert.deepEqual(run([[7030, 7028], [7020.25, 7026]]), ["LONG", "LONG"]);
  assert.deepEqual(run([[7020.25, 7026]]), ["NEUTRAL"]);
  // Chop clears the winner: the next hair-at-the-midline close is NEUTRAL.
  assert.deepEqual(run([[7030, 7028], [7030, 7012], [7020, 7020]]), ["LONG", "CHOP", "NEUTRAL"]);
  assert.deepEqual(winningEvents([{ status: "LONG", atMs: 1 }, { status: "LONG", atMs: 2 }, { status: "CHOP", atMs: 3 }, { status: "LONG", atMs: 4 }]).map((e) => e.atMs), [1, 4]);
});

test("GO LONG when longs are winning; stop 0.25% beyond the far edge", () => {
  const r = decideZone({ zone: ZONE, bars5m: LONG_WIN, now: endOf(LONG_WIN) });
  assert.equal(r.state, "GO_LONG");
  assert.equal(r.winning, "LONG");
  assert.equal(r.go.signal, "SIDE_WINNING");
  assert.equal(r.go.startMs, GO_AT);
  assert.equal(r.go.stop, 6982.5);
});

test("the 10m close alone is not enough: no GO until the 5m close after it", () => {
  const b = LONG_WIN.slice(0, 4);
  assert.equal(decideZone({ zone: ZONE, bars5m: b, now: endOf(b) }).state, "WAIT");
});

test("chop at the midline turns the GO off: NEUTRAL + the negotiation alert (owner 18:35-18:37)", () => {
  const b = mk([...rowsOf(LONG_WIN), flat(7015)]); // 10m close 7036 (above) then a 5m close 7015 (below) = split
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.state, "WAIT");
  assert.equal(r.negotiating, true);
  assert.equal(r.winning, "NEUTRAL");
  assert.equal(r.lastGo.endReason, "CHOP_NEGOTIATION");
  assert.equal(r.alerts.negotiation.active, true);
  assert.match(r.alerts.negotiation.text, /Negotiation at the midline/);
  assert.deepEqual(r.alerts.negotiation.wakes, ["CHART_READER"]);
});

test("the other side winning after chop starts a GO the other way", () => {
  const b = mk([...rowsOf(LONG_WIN), flat(7015), red(7012), red(7010)]); // 10m close 7012 + 5m close 7010 = shorts winning
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.state, "GO_SHORT");
  assert.equal(r.go.signal, "SIDE_WINNING");
  assert.equal(r.history[0].endReason, "CHOP_NEGOTIATION");
});

test("a wick through the midline that closes back on the side does not change anything", () => {
  const b = mk([...rowsOf(LONG_WIN), [7036, 7037, 7012, 7030], green(7032)]);
  assert.equal(decideZone({ zone: ZONE, bars5m: b, now: endOf(b) }).state, "GO_LONG");
});

test("leaving the zone does not end the GO (owner 18:32: until it breaks the midline)", () => {
  const b = mk([...rowsOf(LONG_WIN), green(7050), green(7055), green(7058), green(7059)]);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.state, "GO_LONG");
  assert.equal(r.go.startMs, GO_AT);
  assert.equal(r.visit.priceLeftZone, true);
});

test("a GO cannot START with price outside the zone and its approach-side buffer", () => {
  // Touches the zone top once from above, then holds at 7052-7053 (above the 7046 buffer top): longs winning, but away.
  const b = mk([flat(7060), flat(7058), [7056, 7057, 7044, 7050], flat(7052), flat(7053), flat(7054)]);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.state, "WAIT");
});

test("GO ends when price reaches the next zone (still in force until the owner answers)", () => {
  const b = mk([...rowsOf(LONG_WIN), [7036, 7062, 7035, 7060]]);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b), nextZoneAbove: { low: 7060, high: 7090 } });
  assert.equal(r.lastGo.endReason, "NEXT_ZONE_REACHED");
});

test("GO ends after 60 min with no fill, and stays on when Engine 8 filled it (still in force until the owner answers)", () => {
  const b = mk([...rowsOf(LONG_WIN), ...Array.from({ length: 12 }, () => flat(7030))]);
  assert.equal(decideZone({ zone: ZONE, bars5m: b, now: endOf(b) }).lastGo.endReason, "TIME_LIMIT_NO_FILL");
  const filled = decideZone({ zone: ZONE, bars5m: b, now: endOf(b), fill: { side: "LONG", atMs: GO_AT + 5 * MIN } });
  assert.equal(filled.state, "GO_LONG");
});

test("liquidity grab needs all four checks, including Engine 4 volume", () => {
  const b = mk([flat(7032), flat(7030), [7030, 7031, 7010, 7024], flat(7026), flat(7027)]);
  const without = grabEvents(b, z, NEXT_CONFIG, null);
  assert.equal(without[0].passed, false);
  assert.equal(without[0].detail.engine4, "MISSING");
  assert.equal(grabEvents(b, z, NEXT_CONFIG, () => "BUYERS")[0].passed, true);
  assert.equal(grabEvents(b, z, NEXT_CONFIG, () => "SELLERS")[0].passed, false);
});

test("rule 15: no LONG in the bottom half before a 10m close above the midline", () => {
  const e10 = [{ startMs: T0, closeTimeMs: T0 + 10 * MIN, open: 7010, high: 7012, low: 7008, close: 7010 }];
  assert.ok(blocksAt("LONG", "EDGE_SWEEP", T0 + 10 * MIN, 7012, [], e10, z, "BELOW", NEXT_CONFIG).some((x) => x.rule === 15));
});

test("rule 16: no LONG into the top of the zone from below", () => {
  const bl = blocksAt("LONG", "LIQUIDITY_GRAB", T0, 7036, [], [{ startMs: T0 - 10 * MIN, closeTimeMs: T0, open: 7030, high: 7036, low: 7029, close: 7035 }], z, "BELOW", NEXT_CONFIG);
  assert.ok(bl.some((x) => x.rule === 16));
});

test("rule 16b: the last 10m close + the 5m close after it must hold the midline", () => {
  const e10 = [{ startMs: T0, closeTimeMs: T0 + 10 * MIN, open: 7025, high: 7026, low: 7022, close: 7025 }];
  const e5bad = [{ startMs: T0 + 10 * MIN, closeTimeMs: T0 + 15 * MIN, open: 7025, high: 7025, low: 7015, close: 7016 }];
  assert.ok(blocksAt("LONG", "EDGE_SWEEP", T0 + 15 * MIN, 7016, e5bad, e10, z, "BELOW", NEXT_CONFIG).some((x) => x.rule === "16b"));
  const e5ok = [{ ...e5bad[0], close: 7024, low: 7022 }];
  assert.ok(!blocksAt("LONG", "EDGE_SWEEP", T0 + 15 * MIN, 7024, e5ok, e10, z, "BELOW", NEXT_CONFIG).some((x) => x.rule === "16b"));
});

test("Engine 22 alert: fib within the zone buffer (15%) of the midline wakes the bots; never a GO", () => {
  const a = engine22Alert({ levels: [{ price: 7024, ratio: ".618" }] }, z);
  assert.equal(a.active, true);
  assert.deepEqual(a.wakes, ["CHART_READER", "ENGINE22_ZONE_LEARNER"]);
  assert.equal(engine22Alert({ levels: [{ price: 7027, ratio: ".5" }] }, z).active, false); // 7 pts > the 6-pt buffer
  const b = LONG_WIN.slice(0, 4);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b), card: { levels: [{ price: 7020 }] } });
  assert.equal(r.state, "WAIT");
  assert.equal(r.alerts.rule19Watch, true);
});

test("stateless and no lookahead: future bars are ignored and the answer never depends on call order", () => {
  const now = endOf(LONG_WIN);
  const future = mk([flat(7010), flat(7005)], now);
  assert.deepEqual(decideZone({ zone: ZONE, bars5m: [...LONG_WIN, ...future], now }), decideZone({ zone: ZONE, bars5m: LONG_WIN, now }));
});

test("weekend gap: candles from before the close still count (candles, not clock time)", () => {
  const fri = LONG_WIN.slice(0, 4); // ends on Friday's 10m close 7030 (above the midline)
  const sun = mk([flat(7028), green(7032)], endOf(fri) + 49 * 60 * MIN); // reopens 49 h later
  const r = decideZone({ zone: ZONE, bars5m: [...fri, ...sun], now: endOf(sun) });
  assert.equal(r.go?.signal, "SIDE_WINNING"); // Sunday's first 5m close confirms Friday's 10m close
});

test("build5m makes full 5m buckets only", () => {
  const ones = Array.from({ length: 7 }, (_, i) => ({ startMs: T0 + i * MIN, closeTimeMs: T0 + (i + 1) * MIN, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
  assert.equal(build5m(ones).length, 1);
});

// Replay core (research): visits, entries and scoring on synthetic bars.
import { replay, summarize, parseZones, findVisits } from "../../../scripts/research/engine3Next/replayNext.core.js";
test("replay: finds the visit, rebuilds the GO and scores all four entries (synthetic)", () => {
  const ones = [];
  LONG_WIN.forEach((b) => { for (let k = 0; k < 5; k++) ones.push({ time: (b.startMs + k * MIN) / 1000, open: b.close, high: b.close + 0.5, low: b.close - 0.5, close: b.close, volume: 1 }); });
  for (let k = 0; k < 90; k++) ones.push({ time: (endOf(LONG_WIN) + k * MIN) / 1000, open: 7036 + k, high: 7037 + k, low: 7035 + k, close: 7036 + k, volume: 1 });
  const zones = parseZones("| NEG 7000.00-7040.00\n | NEG 7060.00-7090.00");
  assert.equal(zones.length, 2);
  const rows = replay(ones, zones);
  assert.ok(rows.some((r) => r.side === "LONG" && r.signal === "SIDE_WINNING"), JSON.stringify(rows.map((r) => [r.side, r.signal])));
  assert.equal(summarize(rows).MARKET.filled >= 1, true);
  assert.equal(rows.find((r) => r.side === "LONG").entries.MARKET.result, "TARGET");
  assert.ok(Array.isArray(findVisits([], zones)));
});
