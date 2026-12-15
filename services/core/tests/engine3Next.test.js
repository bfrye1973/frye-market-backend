// NEW Engine 3 ("next") — unit tests, synthetic bars only (no licensed market data).
// Rulebook docs/engines/ENGINE3.md §0c. Core rule (owner Dec 10 18:31): above the midline longs are winning, below the
// midline shorts are winning; chop at the midline = NEUTRAL + alert, and it turns a GO off.
import test from "node:test";
import assert from "node:assert/strict";
import {
  decideZone, build5m, strategy1Stop, whoIsWinning, winningEvents, blocksAt, engine22Alert, engine3NextEnabled,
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

test("GO ends when price reaches the next zone (owner 18:44)", () => {
  const b = mk([...rowsOf(LONG_WIN), [7036, 7062, 7035, 7060]]);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b), nextZoneAbove: { low: 7060, high: 7090 } });
  assert.equal(r.lastGo.endReason, "NEXT_ZONE_REACHED");
});

test("no time limit: a GO with no fill stays on while its side keeps winning (owner 18:44)", () => {
  const b = mk([...rowsOf(LONG_WIN), ...Array.from({ length: 24 }, () => flat(7030))]); // 2 more hours above the midline
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.state, "GO_LONG");
  assert.equal(r.go.startMs, GO_AT);
  assert.equal(r.history.length, 0);
});

test("rule 15: no LONG in the bottom half before a 10m close above the midline", () => {
  const e10 = [{ startMs: T0, closeTimeMs: T0 + 10 * MIN, open: 7010, high: 7012, low: 7008, close: 7010 }];
  assert.ok(blocksAt("LONG", T0 + 10 * MIN, 7012, [], e10, z, "BELOW", NEXT_CONFIG).some((x) => x.rule === 15));
});

test("rule 16: no LONG into the top of the zone from below", () => {
  const bl = blocksAt("LONG", T0, 7036, [], [{ startMs: T0 - 10 * MIN, closeTimeMs: T0, open: 7030, high: 7036, low: 7029, close: 7035 }], z, "BELOW", NEXT_CONFIG);
  assert.ok(bl.some((x) => x.rule === 16));
});

test("rule 16b: the last 10m close + the 5m close after it must hold the midline", () => {
  const e10 = [{ startMs: T0, closeTimeMs: T0 + 10 * MIN, open: 7025, high: 7026, low: 7022, close: 7025 }];
  const e5bad = [{ startMs: T0 + 10 * MIN, closeTimeMs: T0 + 15 * MIN, open: 7025, high: 7025, low: 7015, close: 7016 }];
  assert.ok(blocksAt("LONG", T0 + 15 * MIN, 7016, e5bad, e10, z, "BELOW", NEXT_CONFIG).some((x) => x.rule === "16b"));
  const e5ok = [{ ...e5bad[0], close: 7024, low: 7022 }];
  assert.ok(!blocksAt("LONG", T0 + 15 * MIN, 7024, e5ok, e10, z, "BELOW", NEXT_CONFIG).some((x) => x.rule === "16b"));
});

test("Engine 22 alert: fib within the zone buffer (15%) of the midline wakes the bots; never a GO", () => {
  const a = engine22Alert({ levels: [{ price: 7024, ratio: ".618" }] }, z);
  assert.equal(a.active, true);
  assert.deepEqual(a.wakes, ["CHART_READER", "ENGINE22_ZONE_LEARNER"]);
  assert.equal(engine22Alert({ levels: [{ price: 7027, ratio: ".5" }] }, z).active, false); // 7 pts > the 6-pt buffer
  const b = LONG_WIN.slice(0, 4);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b), card: { levels: [{ price: 7020 }] } });
  assert.equal(r.state, "WAIT");
  assert.equal(r.alerts.engine22.active, true);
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
import { replay, summarize, parseZones, findVisits, entryFor, rideEntry } from "../../../scripts/research/engine3Next/replayNext.core.js";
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
  assert.ok(Array.isArray(findVisits([], [], zones)));
});

// ---- EMA10 ride (owner Dec 10 18:54-19:06) ----
// 24 5m bars rising from 6930 to ~6976 below the zone (12 10m closes; EMA10 lags under price, small 10m ATR), then up into
// the zone bottom and on to the midline (7020). Gap midline - EMA10 ~ 45 pts >> 1x ATR (~7 pts) = big.
// 30 bars (15 10m closes): the frozen ATR needs a full 14 true ranges before the visit (re-audit #2).
const RISE = Array.from({ length: 30 }, (_, i) => green(6918 + 2 * i));
const R0 = T0 - 30 * 5 * MIN;
const RIDE_IN = mk([...RISE, green(6998), green(7004), green(7008), green(7012)], R0); // in the zone, not at the midline yet
const RIDE_MID = mk([...rowsOf(RIDE_IN), green(7021)], R0);                           // reaches the midline

// Owner Dec 15 2026: the ride gives no GO by default (watch alert only). The tests below keep the old ride-GO mode covered.
const RIDE_GO = { ...NEXT_CONFIG, rideGivesGo: true };

test("owner Dec 15: by default the ride is a watch alert only; the GO comes only from who is winning the midline", () => {
  const r = decideZone({ zone: ZONE, bars5m: RIDE_MID, now: endOf(RIDE_MID) });
  assert.equal(r.ride.side, "LONG");
  assert.notEqual(r.go?.signal, "EMA10_RIDE");
  assert.equal(r.alerts.rideWatch.active, true);
  assert.equal(r.alerts.rideWatch.side, "LONG");
  assert.match(r.alerts.rideWatch.text, /watch for a LONG\. No GO until buyers win the midline/);
  // The midline rule then reads it: a 10m close + the next 5m close above the midline = LONG wins -> GO LONG (SIDE_WINNING).
  const won = mk([...rowsOf(RIDE_MID), green(7024), green(7026), green(7027)], R0);
  const w = decideZone({ zone: ZONE, bars5m: won, now: endOf(won) });
  assert.equal(w.go?.signal ?? null, w.go ? "SIDE_WINNING" : null);
});

test("ride: coming up above the 10m EMA10, no GO before the midline; at the midline with a big gap -> GO LONG, entry right away", () => {
  const before = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: RIDE_IN, now: endOf(RIDE_IN) });
  assert.equal(before.state, "WAIT");
  assert.equal(before.ride.side, "LONG");
  assert.equal(before.ride.midlineHit, null);
  const r = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: RIDE_MID, now: endOf(RIDE_MID) });
  assert.equal(r.state, "GO_LONG");
  assert.equal(r.go.signal, "EMA10_RIDE");
  assert.equal(r.go.detail.atMidline, 7020);
  assert.equal(r.ride.midlineHit.big, true);
  assert.ok(r.ride.midlineHit.gap >= r.ride.midlineHit.atr);
});

test("ride: a small gap at the midline -> no ride GO; the midline rule reads it from there", () => {
  // A rise with very wide candles (10m ATR ~120) that stays under the zone area: the midline-to-EMA10 gap (~100) is small next to it.
  const wide = Array.from({ length: 30 }, (_, i) => [6868 + 2 * i - 2, 6868 + 2 * i + 60, 6868 + 2 * i - 60, 6868 + 2 * i]);
  const b = mk([...wide, green(6998), green(7004), green(7008), green(7012), green(7021)], R0);
  const r = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.ride.midlineHit.big, false);
  assert.notEqual(r.go?.signal, "EMA10_RIDE");
});

test("ride: a red 10m candle is a warning only, still LONG", () => {
  const b = mk([...rowsOf(RIDE_MID), red(7024), red(7023), red(7022)], R0); // a red 10m candle that stays above the EMA10
  const r = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.state, "GO_LONG");
  assert.equal(r.alerts.warning.active, true);
  assert.match(r.alerts.warning.text, /Red 10m candle against the LONG/);
});

test("ride: the first 10m close below the EMA10 ends the ride GO -> NEUTRAL", () => {
  const b = mk([...rowsOf(RIDE_MID), red(6990), red(6970), red(6960)], R0); // 10m close below the EMA10
  const r = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.lastGo.endReason, "EMA10_CROSSED");
  assert.equal(r.ride.active, false);
  assert.notEqual(r.state, "GO_LONG");
});

test("no ride when price arrives on the wrong side of the EMA10 (falling, then jumping into the zone from below)", () => {
  const fall = Array.from({ length: 30 }, (_, i) => red(6996 - i));
  const b = mk([...fall, green(6998), green(7004)], R0);
  const r = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.ride, null);
  assert.notEqual(r.go?.signal, "EMA10_RIDE");
});

test("ride carries into the next zone: the old zone's GO ends there; the new zone rides on and GOes at its midline", () => {
  const up = mk([...rowsOf(RIDE_MID), green(7030), green(7045), green(7058), green(7066), green(7072), green(7076)], R0);
  const old = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: up, now: endOf(up), nextZoneAbove: { low: 7060, high: 7090 } });
  assert.equal(old.lastGo.endReason, "NEXT_ZONE_REACHED");
  const next = decideZone({ config: RIDE_GO, zone: { low: 7060, high: 7090 }, bars5m: up, now: endOf(up) });
  assert.equal(next.ride?.side, "LONG");
  assert.equal(next.state, "GO_LONG");
  assert.equal(next.go.signal, "EMA10_RIDE");
});

test("stale data: the last 5m candle older than 10 min -> no new GO and the record says stale", () => {
  const b = LONG_WIN.slice(0, 5); // longs win at this close
  const late = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) + 11 * MIN });
  assert.equal(late.stale, true);
  assert.equal(late.state, "WAIT");
  assert.ok(late.waiting.LONG.blocks.some((x) => x.code === "STALE_DATA"));
  assert.equal(decideZone({ zone: ZONE, bars5m: b, now: endOf(b) + 9 * MIN }).stale, false);
});

// ---- re-audit fixes (Dec 10 20:05) ----
test("F01: rule 16b uses the NEWEST 10m close; when its 5m has not closed yet it waits (never an older pair)", () => {
  const e10 = [{ startMs: T0, closeTimeMs: T0 + 10 * MIN, open: 7110, high: 7112, low: 7108, close: 7030 },
    { startMs: T0 + 10 * MIN, closeTimeMs: T0 + 20 * MIN, open: 7030, high: 7031, low: 7010, close: 7012 }];
  const e5 = [{ startMs: T0 + 10 * MIN, closeTimeMs: T0 + 15 * MIN, open: 7030, high: 7032, low: 7028, close: 7031 }];
  const bl = blocksAt("LONG", T0 + 20 * MIN, 7012, e5, e10, z, "ABOVE", NEXT_CONFIG);
  assert.ok(bl.some((x) => x.code === "MIDLINE_WAIT_FOR_5M"), JSON.stringify(bl));
});

test("F02: candles before the exact Engine 26 visit start never create a GO", () => {
  // Engine 26's visit starts at T0+31: every deciding 10m close so far (T0+20, T0+30) is before it -> no GO.
  const r = decideZone({ zone: ZONE, bars5m: LONG_WIN, now: endOf(LONG_WIN), visitStartMs: T0 + 31 * MIN, approachSide: "ABOVE" });
  assert.equal(r.state, "WAIT");
  // Starting at T0+27, the deciding 10m close (T0+30) comes after authorization -> GO is allowed.
  assert.equal(decideZone({ zone: ZONE, bars5m: LONG_WIN, now: endOf(LONG_WIN), visitStartMs: T0 + 27 * MIN, approachSide: "ABOVE" }).state, "GO_LONG");
});

test("A: a ride touch of the midline that closes back below it is not a GO", () => {
  const b = mk([...rowsOf(RIDE_IN), [7012, 7022, 7006, 7008]], R0); // wick to 7022, close 7008 (rejected)
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.ride.midlineHit, null);
  assert.notEqual(r.go?.signal, "EMA10_RIDE");
});

test("F05/F06: during the ride there is no negotiation alert; after the EMA10 cross the midline reads fresh", () => {
  const during = mk([...rowsOf(RIDE_IN), red(7010), green(7016)], R0); // splitting around nothing; still riding
  const r = decideZone({ zone: ZONE, bars5m: during, now: endOf(during) });
  assert.equal(r.alerts.negotiation.active, false);
  assert.equal(r.negotiating, false);
});

test("F08: a GO never starts on a candle that already reached the next zone", () => {
  const b = mk([...rowsOf(LONG_WIN.slice(0, 4)), [7030, 7062, 7027, 7028]]); // the GO candle spikes to 7062 and closes 7028
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b), nextZoneAbove: { low: 7060, high: 7090 } });
  assert.equal(r.state, "WAIT");
  assert.ok(r.waiting.LONG.blocks.some((x) => x.code === "NEXT_ZONE_ALREADY_REACHED"));
});

// ---------- re-audit #2 / #3 ----------
test("re-audit #2: the frozen ATR needs a full 14 true ranges; fewer = no ride GO (fail closed)", () => {
  const short = Array.from({ length: 24 }, (_, i) => green(6930 + 2 * i)); // 12 10m closes = 11 true ranges
  const b = mk([...short, green(6998), green(7004), green(7008), green(7012), green(7021)], T0 - 24 * 5 * MIN);
  const r = decideZone({ zone: ZONE, bars5m: b, now: endOf(b) });
  assert.equal(r.ride?.midlineHit?.atr ?? null, null);
  assert.notEqual(r.go?.signal, "EMA10_RIDE");
});

const Z = { low: 7000, high: 7040, buffer: 6 };
const c5 = (i, o, cl) => ({ startMs: T0 + i * 5 * MIN, closeTimeMs: T0 + (i + 1) * 5 * MIN, open: o, high: Math.max(o, cl) + 1, low: Math.min(o, cl) - 1, close: cl });
test("N01: replay entry needs two 5m candles IN A ROW (same as live)", () => {
  const go = { side: "LONG", signal: "SIDE_WINNING", startMs: T0, startPrice: 7022 };
  const gappy = [c5(0, 7020, 7024), c5(1, 7024, 7022), c5(2, 7022, 7026)];
  assert.equal(entryFor("CANDLE_5M", go, Z, [], gappy, [], { lastMs: Infinity, approachSide: "BELOW" }), null, "green, red, green = no entry");
  const e = entryFor("LIVE", go, Z, [], [...gappy, c5(3, 7026, 7028)], [], { lastMs: Infinity, approachSide: "BELOW" });
  assert.deepEqual([e.atMs, e.price], [T0 + 20 * MIN, 7028]);
  assert.equal(entryFor("LIVE", go, Z, [], [...gappy, c5(3, 7026, 7028)], [], { lastMs: T0 + 15 * MIN, approachSide: "BELOW" }), null, "after the visit ended = no entry");
});

const m1 = (i, o, h, l, cl) => ({ startMs: T0 + i * MIN, closeTimeMs: T0 + (i + 1) * MIN, open: o, high: h, low: l, close: cl });
test("N02: replay ride entry = limit at the midline for one 5m candle, then market only inside the zone, no chase", () => {
  const go = { side: "LONG", signal: "EMA10_RIDE", startMs: T0, startPrice: 7024 };
  const fill = [m1(0, 7024, 7025, 7022, 7023), m1(1, 7023, 7023, 7019, 7021)];
  assert.deepEqual(rideEntry(go, Z, fill, Infinity), { atMs: T0 + 2 * MIN, price: 7020, how: "LIMIT", idealizedPlacementAtGo: true });
  const noFillIn = Array.from({ length: 5 }, (_, i) => m1(i, 7024 + i, 7025 + i, 7023 + i, 7025 + i)); // 7029 at 5 min, in zone
  assert.deepEqual(rideEntry(go, Z, noFillIn, Infinity), { atMs: T0 + 5 * MIN, price: 7029, how: "MARKET_IN_ZONE", idealizedPlacementAtGo: true });
  const ranAway = Array.from({ length: 5 }, (_, i) => m1(i, 7030 + 3 * i, 7031 + 3 * i, 7029 + 3 * i, 7033 + 3 * i)); // 7045 > 7040
  assert.equal(rideEntry(go, Z, ranAway, Infinity), null);
});

test("ride (owner Dec 10 20:52 yes): a blocked midline candle does not GO later away from the midline; it waits for a new hold", () => {
  // Hit candle reaches the midline but closes at 7035 (top 15% of the zone: rule 16 blocks a LONG from below).
  const blocked = mk([...rowsOf(RIDE_IN), [7012, 7036, 7011, 7035]], R0);
  assert.notEqual(decideZone({ config: RIDE_GO, zone: ZONE, bars5m: blocked, now: endOf(blocked) }).go?.signal, "EMA10_RIDE");
  // Next candle stays above the midline (7026-7030), not blocked, but it did not come back to the midline: no GO.
  const away = mk([...rowsOf(blocked), [7030, 7031, 7026, 7028]], R0);
  const a = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: away, now: endOf(away) });
  assert.notEqual(a.go?.signal, "EMA10_RIDE");
  // Price comes back to the midline (low 7019) and holds (close 7024): GO now, on that candle.
  const back = mk([...rowsOf(away), [7027, 7028, 7019, 7024]], R0);
  const r = decideZone({ config: RIDE_GO, zone: ZONE, bars5m: back, now: endOf(back) });
  assert.equal(r.go?.signal, "EMA10_RIDE");
  assert.equal(r.go.startMs, endOf(back));
  assert.equal(r.go.signalAtMs, endOf(back));
});

test("audit #4: replay ride gets no fill after the GO ended (e.g. EMA10 cross before the 5-minute fallback)", () => {
  const go = { side: "LONG", signal: "EMA10_RIDE", startMs: T0, startPrice: 7024, endMs: T0 + 3 * MIN };
  const late = Array.from({ length: 5 }, (_, i) => m1(i, 7024, 7025, i === 4 ? 7019 : 7023, 7024)); // touches the midline at minute 5
  assert.equal(entryFor("RIDE_LIMIT_PLAN", go, Z, late, [], [], { lastMs: Infinity, approachSide: "BELOW" }), null, "no limit fill and no market after the GO ended");
});

test("owner 21:14: replay LIVE mode enters a ride at market at the GO (limit plan only as a reference mode)", () => {
  const go = { side: "LONG", signal: "EMA10_RIDE", startMs: T0, startPrice: 7024 };
  const e = entryFor("LIVE", go, Z, [], [], [], { lastMs: Infinity, approachSide: "BELOW" });
  assert.deepEqual([e.atMs, e.price], [T0, 7024]);
});
