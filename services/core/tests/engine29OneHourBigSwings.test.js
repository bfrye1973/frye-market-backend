// Engine 29 v2 — 1H Bigger Picture: big swings + Engine 25 1h participation (v2 card since #919) +
// Engine 18 slot (issue #887, owner Dec 15 2026). SHADOW ONLY, evidence only.
// Synthetic fixtures only (real output shape; no market data).
import assert from "node:assert/strict";
import test from "node:test";

import {
  resolveEngine29OneHour, oneHourBigSwings, oneHourBigStructure, oneHourStructure, oneHourParticipationCheck,
  oneHourFlowCheck, oneHourControl, isEquitySessionOpenAz,
  SWING_MIN_RANGE_MULT, TYPICAL_RANGE_WINDOW_BARS, PARTICIPATION_SIDE_PCT, PARTICIPATION_OTHER_SIDE_PCT,
  PARTICIPATION_MAX_AGE_MS, CHECKS_TO_AGREE, ENGINE29_V2_ONE_HOUR_SCHEMA,
} from "../logic/engine29/v2/buildOneHour.js";
import { buildEngine29ForEngine4Latest } from "../logic/engine29/forEngine4/buildEngine29ForEngine4.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { compactV2Reading } from "../logic/engine25/volumeTurn/readV2Inputs.js";
import { read1h } from "../logic/engine29/v2/stockParticipation.js";
import { v2File } from "./fixtures/engine29StocksV2Fixture.js";

const MIN = 60 * 1000;
const H = 60 * MIN;
const q = (x) => Math.round(x * 4) / 4; // ES tick
const AZ = (day, hm) => Date.parse(`2026-12-${day}T${hm}:00-07:00`);

// Synthetic 1h path: legs [target, bars, wick]; the bar ending a leg closes at
// the target; the last bar opens at `lastOpenMs`.
function path(start, legs, lastOpenMs) {
  const steps = [];
  let p = start;
  for (const [to, n, w] of legs) {
    for (let i = 1; i <= n; i += 1) { const c = p + (to - p) / (n - i + 1); steps.push([p, c, w]); p = c; }
  }
  const t0 = lastOpenMs - (steps.length - 1) * H;
  return steps.map(([prev, c, w], i) => {
    const o = prev + (c - prev) * 0.25;
    return { time: t0 + i * H, open: q(o), close: q(c), high: q(Math.max(o, c) + w), low: q(Math.min(o, c) - w) };
  });
}
const cardAt = (bars, now, extra = {}) => resolveEngine29OneHour({ bars1h: { bars, contract: "ESH7" }, now, ...extra });

// #919: the 1H participation check reads Engine 25's v2 1h card through
// stockParticipation.read1h. Synthetic v2 file (real shape) whose candle ends
// the hour at hourEndMs; read at `now` (defaults to the hour end + 2 min).
function e25(breadthPct, upVolumePct, hourEndMs, { now = hourEndMs + 2 * MIN, status = "OK" } = {}) {
  const file = v2File({ startMs: hourEndMs - 10 * MIN, publishedMs: hourEndMs + MIN, hour: { startMs: hourEndMs - H, endMs: hourEndMs, up: breadthPct, vol: upVolumePct, pattern: "WWWWWWWWWWS", status } });
  return read1h({ readings: [compactV2Reading(file)], now });
}

// ---------- Dec 15 2026 07:00 AZ case (synthetic copy of its shape) ----------
// Lower highs ~7,365 -> ~7,330 -> ~7,205 -> 7,126 and a drop from the 7,190s
// into the 7,030s; overnight small swings 7,089 -> 7,126 (highs) and
// 7,058.75 -> 7,077.25 (lows) that made the old card say BUYERS.
const DEC15_LEGS = [
  [7365, 8, 12], [7250, 7, 14], [7330, 6, 12], [7150, 7, 16], [7180, 5, 10], [7160, 3, 8], [7195, 6, 10],
  [7050, 7, 16], [7089, 4, 0], [7058.75, 3, 0], [7126, 5, 0], [7077.25, 4, 0], [7097, 3, 0],
];
const DEC15_06 = AZ("15", "06:00"); // last finished bar at 07:00 AZ opened 06:00 AZ
const DEC15 = path(7300, DEC15_LEGS, DEC15_06);
const AT_0700 = AZ("15", "07:00") + MIN;

test("Dec 15 07:00 AZ case: old small-swing read said BUYERS; the new card reads SELLERS or MIXED with a reason", () => {
  // before: the FRACTAL_2 small swings alone (what the card said live)
  const small = oneHourStructure(DEC15);
  assert.equal(small.structure, "BUYERS");
  assert.deepEqual([small.priorSwingHigh.price, small.lastSwingHigh.price], [7089, 7126]);
  assert.deepEqual([small.priorSwingLow.price, small.lastSwingLow.price], [7058.75, 7077.25]);

  const c = cardAt(DEC15, AT_0700);
  assert.equal(c.schema, ENGINE29_V2_ONE_HOUR_SCHEMA);
  assert.ok(["SELLERS", "MIXED"].includes(c.control), c.control);
  assert.equal(c.control, "MIXED");
  assert.equal(c.structure, "MIXED");
  assert.equal(c.structureReason, "UPPER_HALF_OF_RANGE");
  assert.deepEqual([c.highs, c.lows], ["LOWER_HIGH", "LOWER_LOW"]);
  assert.equal(c.lastSwingHigh.price, 7126);
  assert.ok(c.priorSwingHigh.price > 7190, "prior big high is the 7,190s-7,200s high, not the 7,089 small high");
  // small swings stay on the card for display only
  assert.equal(c.smallSwings.structure, "BUYERS");
  assert.equal(c.smallSwings.decidesStructure, false);
  // 07:00 AZ: stock market closed -> structure only
  assert.equal(c.controlBasis, "STRUCTURE_ONLY");
  assert.deepEqual([c.checks.participation.status, c.checks.participation.reason], ["UNAVAILABLE", "EQUITY_SESSION_CLOSED"]);
  assert.deepEqual([c.checks.flow.status, c.checks.flow.reason], ["UNAVAILABLE", "ENGINE18_BAR_NOT_LIVE"]);
  assert.match(c.summary, /^Mixed: lower highs .* → 7,126, lower lows .*; .*structure only$/);
  assert.ok(c.reasons.includes("STRUCTURE_ONLY") && c.reasons.includes("PARTICIPATION_EQUITY_SESSION_CLOSED"));
});

test("Dec 15 case in stock hours with the v2 1h card at 29% of stocks up / 28% up-volume: not BUYERS, sellers' participation shown", () => {
  const bars = [...DEC15, { time: DEC15_06 + H, open: 7097, high: 7101, low: 7086.75, close: 7090 }];
  const now = AZ("15", "08:31");
  const c = cardAt(bars, now, { stocks1h: e25(29, 28, AZ("15", "08:30")) });
  assert.equal(c.checks.participation.status, "AVAILABLE");
  assert.equal(c.checks.participation.side, "SELLERS");
  assert.ok(["SELLERS", "MIXED"].includes(c.control));
  assert.notEqual(c.control, "BUYERS");
  assert.match(c.summary, /71% of stocks down, 72% down-volume/);
  assert.equal(c.checks.participation.source, "ENGINE25_V2_1H");
  assert.deepEqual([c.checks.participation.weakSectors, c.checks.participation.strongSectors], [10, 1]);
  // where price structure itself reads SELLERS, the two checks agree -> SELLERS
  const down = path(7300, [[7365, 8, 12], [7250, 7, 14], [7330, 6, 12], [7150, 7, 16], [7195, 6, 10], [7050, 7, 16], [7080, 5, 4], [7040, 4, 6]], AZ("15", "07:00"));
  const s = cardAt(down, now, { stocks1h: e25(29, 28, AZ("15", "08:30")) });
  assert.equal(s.structure, "SELLERS");
  assert.deepEqual([s.control, s.controlBasis], ["SELLERS", "CHECKS_AGREE"]);
  assert.match(s.summary, /^Sellers: lower highs .*; 71% of stocks down, 72% down-volume$/);
});

// ---------- big swings ----------

test("big swings: constants, and a swing needs a move of 2.0 typical ranges into and out of it", () => {
  assert.equal(SWING_MIN_RANGE_MULT, 2.0);
  assert.equal(TYPICAL_RANGE_WINDOW_BARS, 24);
  const big = oneHourBigSwings(DEC15);
  assert.ok(big.typicalRange > 0 && big.threshold === Math.round(big.typicalRange * 2.0 * 100) / 100);
  for (const p of big.pivots) {
    if (p.moveIn !== null) assert.ok(p.moveIn >= p.threshold, `move into ${p.side} ${p.price} >= threshold`);
  }
  // the overnight 7,089 small high (move in ~39, out ~30) is not a big swing
  assert.ok(!big.highs.some((h) => h.price === 7089));
  assert.ok(big.highs.some((h) => h.price === 7126));
});

test("big swings: confirmed only by a later finished bar (confirmedAt), never by the forming bar", () => {
  const big = oneHourBigSwings(DEC15);
  const h = big.highs.find((x) => x.price === 7126);
  assert.ok(Date.parse(h.confirmedAt) > Date.parse(h.at) + H, "confirmed by a later bar");
  // one bar before the confirming bar finished: 7,126 is not a big swing yet
  const before = cardAt(DEC15, Date.parse(h.confirmedAt) - H);
  assert.ok(!before.bigSwings.recent.some((p) => p.price === 7126 && !p.developing));
  // a bar from after `now` (replay) is never read
  const future = [...DEC15, { time: DEC15_06 + 5 * H, open: 7000, high: 7400, low: 6900, close: 7300 }];
  assert.deepEqual(cardAt(future, AT_0700).bigSwings, cardAt(DEC15, AT_0700).bigSwings);
});

const UP = [[7100, 6, 10], [7200, 6, 12], [7150, 5, 10], [7260, 6, 12], [7210, 5, 10], [7300, 6, 12]];
test("structure: higher highs + higher lows = BUYERS; mirror SELLERS", () => {
  const up = path(7000, [...UP, [7280, 2, 4]], AZ("15", "06:00"));
  const c = cardAt(up, AT_0700);
  assert.deepEqual([c.structure, c.structureReason, c.highs, c.lows], ["BUYERS", "HIGHER_HIGHS_HIGHER_LOWS", "HIGHER_HIGH", "HIGHER_LOW"]);
  assert.deepEqual([c.control, c.controlBasis], ["BUYERS", "STRUCTURE_ONLY"]);
  const mirror = up.map((b) => ({ time: b.time, open: 14000 - b.open, high: 14000 - b.low, low: 14000 - b.high, close: 14000 - b.close }));
  const m = cardAt(mirror, AT_0700);
  assert.deepEqual([m.structure, m.structureReason, m.control], ["SELLERS", "LOWER_HIGHS_LOWER_LOWS", "SELLERS"]);
});

test("structure: a bounce in a downtrend still under the last big high = MIXED BOUNCE_IN_DOWNTREND; mirror PULLBACK_IN_UPTREND", () => {
  // lower highs + lower lows, then a bounce that makes small higher lows under the last big high
  const legs = [[7300, 6, 10], [7200, 6, 12], [7250, 5, 10], [7140, 6, 12], [7190, 5, 10], [7080, 6, 12], [7112, 4, 2], [7098, 2, 2], [7118, 3, 2], [7108, 2, 2], [7114, 2, 2]];
  const c = cardAt(path(7250, legs, AZ("15", "06:00")), AT_0700);
  assert.deepEqual([c.highs, c.lows], ["LOWER_HIGH", "LOWER_LOW"]);
  assert.deepEqual([c.structure, c.structureReason, c.control], ["MIXED", "BOUNCE_IN_DOWNTREND", "MIXED"]);
  assert.ok(c.bigSwings.bounceOrPullbackSign);
  assert.ok(c.bigSwings.close < c.lastSwingHigh.price);
  assert.ok(c.summary.includes(`bounce in a downtrend, still under ${c.lastSwingHigh.price.toLocaleString("en-US")}`), c.summary);
  const inv = (bars) => bars.map((b) => ({ time: b.time, open: 14000 - b.open, high: 14000 - b.low, low: 14000 - b.high, close: 14000 - b.close }));
  const p = cardAt(inv(path(7250, legs, AZ("15", "06:00"))), AT_0700);
  assert.deepEqual([p.structure, p.structureReason], ["MIXED", "PULLBACK_IN_UPTREND"]);
});

test("location tiebreak: HH + HL but price in the lower half of the last big swing range cannot read BUYERS", () => {
  // last big high 7,300 confirmed by a drop to ~7,235 (lower half of 7,210..7,300), no small lower high yet
  const bars = path(7000, [...UP, [7235, 4, 6]], AZ("15", "06:00"));
  const c = cardAt(bars, AT_0700);
  assert.deepEqual([c.highs, c.lows], ["HIGHER_HIGH", "HIGHER_LOW"]);
  assert.notEqual(c.structure, "BUYERS");
  assert.ok(["LOWER_HALF_OF_RANGE", "PULLBACK_IN_UPTREND"].includes(c.structureReason));
  assert.ok(c.bigSwings.lastRange.position < 0.5);
});

test("a leg in progress past the last big low counts as the newest low (waterfall), marked developing", () => {
  const legs = [[7300, 6, 10], [7200, 6, 12], [7250, 5, 10], [7150, 6, 12], [7210, 5, 10], [7090, 6, 12]];
  const c = cardAt(path(7250, legs, AZ("15", "06:00")), AT_0700);
  assert.equal(c.lastSwingLow.developing, true);
  assert.equal(c.lastSwingLow.confirmedAt, null);
  assert.deepEqual([c.structure, c.lows], ["SELLERS", "LOWER_LOW"]);
});

test("not enough big swings = structure UNAVAILABLE, control UNKNOWN", () => {
  const flat = path(7000, [[7010, 8, 3], [7005, 8, 3]], AZ("15", "06:00"));
  const c = cardAt(flat, AT_0700, { stocks1h: e25(70, 70, AZ("15", "06:30")) });
  assert.equal(c.structure, "NOT_ENOUGH_SWINGS");
  assert.deepEqual([c.control, c.controlBasis], ["UNKNOWN", "NO_STRUCTURE"]);
  assert.equal(c.checks.structure.status, "UNAVAILABLE");
});

// ---------- participation ----------

test("participation (v2 1h): thresholds 60 / 40, both numbers must agree; equity hours only", () => {
  assert.deepEqual([PARTICIPATION_SIDE_PCT, PARTICIPATION_OTHER_SIDE_PCT], [60, 40]);
  const now = AZ("15", "09:05");
  const at = AZ("15", "08:30");
  const side = (b, u) => oneHourParticipationCheck(e25(b, u, at, { now }), now).side;
  assert.equal(side(65, 61), "BUYERS");
  assert.equal(side(40, 35), "SELLERS");
  assert.equal(side(65, 55), "MIXED");
  assert.equal(side(70, 30), "MIXED");
  assert.equal(side(50, 50), "MIXED");
  // equity session 07:30-14:00 AZ, weekdays
  assert.equal(isEquitySessionOpenAz(AZ("15", "07:29")), false);
  assert.equal(isEquitySessionOpenAz(AZ("15", "07:30")), true);
  assert.equal(isEquitySessionOpenAz(AZ("15", "13:59")), true);
  assert.equal(isEquitySessionOpenAz(AZ("15", "14:00")), false);
  assert.equal(isEquitySessionOpenAz(AZ("13", "10:00")), false, "Sunday");
  assert.equal(oneHourParticipationCheck(e25(65, 61, AZ("15", "06:30"), { now: AZ("15", "07:00") }), AZ("15", "07:00")).reason, "EQUITY_SESSION_CLOSED");
});

test("participation (v2 1h): stale, unfinished, not OK, missing = UNAVAILABLE, never a side, never v1", () => {
  const now = AZ("15", "10:00");
  const off = (r) => { assert.equal(r.status, "UNAVAILABLE"); assert.equal(r.side, null); return r.reason; };
  assert.equal(off(oneHourParticipationCheck(e25(20, 20, now - PARTICIPATION_MAX_AGE_MS - MIN, { now }), now)), "V2_1H_STALE");
  assert.equal(oneHourParticipationCheck(e25(20, 20, now - PARTICIPATION_MAX_AGE_MS, { now }), now).side, "SELLERS");
  // an hour that ends after now is not known yet (no lookahead)
  assert.equal(off(oneHourParticipationCheck(e25(20, 20, now + 5 * MIN, { now }), now)), "V2_1H_NO_READING");
  assert.equal(off(oneHourParticipationCheck(e25(20, 20, now - MIN, { now, status: "THIN" }), now)), "V2_1H_STATUS_THIN");
  assert.equal(off(oneHourParticipationCheck(read1h({ readings: [], now }), now)), "V2_1H_NO_READING");
  assert.equal(off(oneHourParticipationCheck({ status: "UNAVAILABLE", reason: "V2_TOKEN_MISSING" }, now)), "V2_TOKEN_MISSING");
  assert.equal(off(oneHourParticipationCheck(null, now)), "V2_1H_NOT_LOADED");
  // the old Engine 25 v1 participation read is never used
  const v1 = { contractValid: true, participation: { distributionPressure: { tactical1h: { advancingBreadthPct: 20, advancingVolumeSharePct: 20, sourceTimestamp: new Date(now - MIN).toISOString(), available: true } } } };
  assert.equal(off(oneHourParticipationCheck(v1, now)), "V2_1H_UNAVAILABLE");
  assert.equal(cardAt(DEC15, now, { participation: v1 }).checks.participation.reason, "V2_1H_NOT_LOADED");
});

// ---------- verdict ----------

const chk = (side) => (side ? { status: "AVAILABLE", side } : { status: "UNAVAILABLE", side: null });
test("verdict: 2 of the available checks agree; structure alone = STRUCTURE_ONLY; disagreement = MIXED", () => {
  assert.equal(CHECKS_TO_AGREE, 2);
  const v = (s, p, f) => oneHourControl({ structure: chk(s), participation: chk(p), flow: chk(f) });
  assert.deepEqual(v("SELLERS", null, null), { control: "SELLERS", basis: "STRUCTURE_ONLY" });
  assert.deepEqual(v("MIXED", null, null), { control: "MIXED", basis: "STRUCTURE_ONLY" });
  assert.deepEqual(v("SELLERS", "SELLERS", null), { control: "SELLERS", basis: "CHECKS_AGREE" });
  assert.deepEqual(v("BUYERS", "SELLERS", null), { control: "MIXED", basis: "CHECKS_DISAGREE" });
  assert.deepEqual(v("MIXED", "SELLERS", null), { control: "MIXED", basis: "CHECKS_DISAGREE" });
  assert.deepEqual(v("BUYERS", "MIXED", null), { control: "BUYERS", basis: "STRUCTURE_OTHERS_SPLIT" }); // owner Dec 16: a split stock check casts no vote
  // later, with the flow check wired: 2 agree and none against
  assert.deepEqual(v("BUYERS", "MIXED", "BUYERS"), { control: "BUYERS", basis: "CHECKS_AGREE" });
  assert.deepEqual(v("BUYERS", "SELLERS", "BUYERS"), { control: "MIXED", basis: "CHECKS_DISAGREE" });
  assert.deepEqual(v(null, "SELLERS", null), { control: "UNKNOWN", basis: "NO_STRUCTURE" });
});

test("flow check is a slot only: UNAVAILABLE even when Engine 18 records carry `bar`", () => {
  assert.deepEqual(oneHourFlowCheck(), { status: "UNAVAILABLE", side: null, reason: "ENGINE18_BAR_NOT_LIVE", wired: false, hour: null, delta: null, minutesWithData: null });
  const last = DEC15.at(-1).time;
  const records = Array.from({ length: 60 }, (_, i) => ({ t: last / 1000 + (i + 1) * 60, recordedAt: last / 1000 + (i + 1) * 60 + 5, contract: "ESH7", bar: { delta: 10 } }));
  const c = cardAt(DEC15, AT_0700, { engine18: { records } });
  assert.equal(c.flow.control, "BUYERS", "the old display read still works");
  assert.equal(c.checks.flow.status, "UNAVAILABLE");
});

test("evidence only: no action words on the card", () => {
  const c = cardAt(DEC15, AZ("15", "08:31"), { stocks1h: e25(29, 28, AZ("15", "08:30")) });
  const text = JSON.stringify(c).replace(/BUYERS|SELLERS/g, "");
  for (const w of [/\bbuy\b/i, /\bsell\b/i, /\blong\b/i, /\bshort\b/i, /\bGO\b/, /\bvote\b/i]) assert.ok(!w.test(text), String(w));
});

// ---------- Engine 4 feed ----------

const feedOutput = (oneHour, now) => ({ version: "synthetic", timestamp: new Date(now).toISOString(), marketCharacter: { vnext: { shadowOnly: true, cards: { oneHour } } } });
const always = () => true;
test("Engine 4 feed: oneHourControl takes the card's verdict, same value set, extra fields additive", () => {
  const c = cardAt(DEC15, AT_0700);
  const L = buildEngine29ForEngine4Latest({ output: feedOutput(c, AT_0700), nowMs: AT_0700, sessionOpen: always });
  assert.equal(L.oneHourControl.value, "MIXED");
  assert.equal(L.oneHourControl.candleTf, "1h");
  assert.deepEqual([L.oneHourControl.highs, L.oneHourControl.lows], ["LOWER_HIGH", "LOWER_LOW"]);
  assert.equal(L.oneHourControl.basis, "STRUCTURE_ONLY");
  assert.equal(L.oneHourControl.checks.participation.reason, "EQUITY_SESSION_CLOSED");
  assert.equal(L.oneHourControl.summary, c.summary);
  // an older card without `control` still maps from `structure`
  const { control, ...old } = c;
  void control;
  const O = buildEngine29ForEngine4Latest({ output: feedOutput({ ...old, structure: "BUYERS" }, AT_0700), nowMs: AT_0700, sessionOpen: always });
  assert.equal(O.oneHourControl.value, "BUYERS");
  // control UNKNOWN -> UNKNOWN block
  const flat = cardAt(path(7000, [[7010, 8, 3], [7005, 8, 3]], DEC15_06), AT_0700);
  const U = buildEngine29ForEngine4Latest({ output: feedOutput(flat, AT_0700), nowMs: AT_0700, sessionOpen: always });
  assert.deepEqual([U.oneHourControl.value, U.oneHourControl.reason], ["UNKNOWN", "NOT_ENOUGH_SWINGS"]);
  for (const x of [L, O, U]) assert.ok(["BUYERS", "SELLERS", "MIXED", "UNKNOWN"].includes(x.oneHourControl.value));
});

// ---------- build wiring ----------

test("lane wiring: the 1H card gets this build's v2 1h stocks read (#919), not the v1 participation file", async () => {
  let seen = null;
  const participation = { contractValid: true, participation: {} };
  // Synthetic hour ending 08:00 AZ (shape only), read at 08:03 AZ.
  const hourFile = v2File({ startMs: AZ("10", "07:50"), hour: { startMs: AZ("10", "07:00"), endMs: AZ("10", "08:00"), up: 29, vol: 28, pattern: "WWWWWWWWWWS" } });
  let loads = 0;
  await buildEngine29CrossMarketStress({
    now: AZ("10", "08:03"),
    marketDataBundle: { symbols: {}, summary: {} },
    structureBundle: { symbols: {} },
    groupBundle: { groups: {}, summary: {} },
    moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT", stale: false, reason: "NO_ACTIVE_PARENT_AND_NO_QUALIFIED_30M_CANDIDATE" } },
    engine25Participation: participation,
    deps: {
      buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP", dataQuality: { tenMinuteAvailable: true } }),
      buildSqueezeV2Observation: async () => ({ available: false }),
      readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }),
      loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESH7", bars: [] }), readSnapshot: () => null }),
      buildOneHourV2: (a) => { seen = a; return { schema: ENGINE29_V2_ONE_HOUR_SCHEMA }; },
      loadStocksV2: async () => { loads += 1; return { loaded: true, reason: null, readings: [compactV2Reading(hourFile)], calls: { latest: 1, history: 0 }, errors: [] }; },
    },
  });
  assert.equal(loads, 1, "the v2 read is loaded once per build");
  assert.equal(seen.participation, undefined, "the v1 participation file no longer reaches the 1H card");
  assert.equal(seen.stocks1h.status, "AVAILABLE");
  assert.equal(seen.stocks1h.side, "SELLERS");
  assert.equal(seen.stocks1h.candleEndUtc, new Date(AZ("10", "08:00")).toISOString().replace(".000Z", "Z"));
});

test("owner Dec 16: a split (MIXED) stock check casts no vote; structure decides (basis STRUCTURE_OTHERS_SPLIT)", async () => {
  const { oneHourControl, CONTROL_BASIS } = await import("../logic/engine29/v2/buildOneHour.js");
  const S = (side) => ({ status: "AVAILABLE", side });
  const U = { status: "UNAVAILABLE", side: null, reason: "ENGINE18_BAR_NOT_LIVE" };
  // Dec 16 08:30 AZ shape: lower highs + lower lows, 71% of stocks down but volume split 49/51.
  assert.deepEqual(oneHourControl({ structure: S("SELLERS"), participation: S("MIXED"), flow: U }), { control: "SELLERS", basis: CONTROL_BASIS.STRUCTURE_OTHERS_SPLIT });
  // A check on the other side is still a disagreement.
  assert.equal(oneHourControl({ structure: S("SELLERS"), participation: S("BUYERS"), flow: U }).control, "MIXED");
  // Agreeing checks still agree.
  assert.deepEqual(oneHourControl({ structure: S("SELLERS"), participation: S("SELLERS"), flow: U }), { control: "SELLERS", basis: CONTROL_BASIS.CHECKS_AGREE });
  // A MIXED structure stays MIXED whatever the stocks say.
  assert.equal(oneHourControl({ structure: S("MIXED"), participation: S("SELLERS"), flow: U }).control, "MIXED");
});

test("owner Dec 16: a split (MIXED) stock check casts no vote; structure decides (basis STRUCTURE_OTHERS_SPLIT)", async () => {
  const { oneHourControl, CONTROL_BASIS } = await import("../logic/engine29/v2/buildOneHour.js");
  const S = (side) => ({ status: "AVAILABLE", side });
  const U = { status: "UNAVAILABLE", side: null, reason: "ENGINE18_BAR_NOT_LIVE" };
  // Dec 16 08:30 AZ shape: lower highs + lower lows, 71% of stocks down but volume split 49/51.
  assert.deepEqual(oneHourControl({ structure: S("SELLERS"), participation: S("MIXED"), flow: U }), { control: "SELLERS", basis: CONTROL_BASIS.STRUCTURE_OTHERS_SPLIT });
  // A check on the other side is still a disagreement.
  assert.equal(oneHourControl({ structure: S("SELLERS"), participation: S("BUYERS"), flow: U }).control, "MIXED");
  // Agreeing checks still agree.
  assert.deepEqual(oneHourControl({ structure: S("SELLERS"), participation: S("SELLERS"), flow: U }), { control: "SELLERS", basis: CONTROL_BASIS.CHECKS_AGREE });
  // A MIXED structure stays MIXED whatever the stocks say.
  assert.equal(oneHourControl({ structure: S("MIXED"), participation: S("SELLERS"), flow: U }).control, "MIXED");
});
