// Strategies: ABC correction detector v1 (shadow, research only). SYNTHETIC bars only (no market data in the repo).
// Rule sheet: docs/strategies/ABC_DETECTOR_RULE_SHEET.md
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  detectAbcSetupsV1, ABC_CONFIG, ABC_LABELS, zigzagPivots, fiveWaveImpulse, matchScoreV1, sessionOf, htfBucket, normalizeBars, parseNegZones,
} from "../logic/strategies/abcDetectorV1.js";
import { runReplay, summarizeAbcReplay, SMALL_SAMPLE } from "../jobs/replayAbcDetectorV1.js";

const T0 = Date.parse("2026-11-30T15:00:00Z"); // 09:00 CT (RTH), on the hour
const M = 600000;
const q = x => Math.round(x * 4) / 4;
// Bars that walk through the given prices, `step` points per 10m bar; each bar's high/low is its open/close (+ optional wick).
function walk(points, step = 3, t0 = T0) {
  const bars = [];
  let prev = points[0];
  for (const p of points.slice(1)) {
    const n = Math.max(1, Math.ceil(Math.abs(p - prev) / step));
    for (let k = 1; k <= n; k++) {
      const c = k === n ? p : q(prev + ((p - prev) * k) / n);
      const o = bars.length ? bars[bars.length - 1].close : points[0];
      bars.push({ time: (t0 + bars.length * M) / 1000, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c });
    }
    prev = p;
  }
  return bars;
}
const mirror = bars => bars.map(b => ({ time: b.time, open: 10000 - b.open, high: 10000 - b.low, low: 10000 - b.high, close: 10000 - b.close }));
const ONE = { swingPts: [10] };
// Up ABC (bearish setup) with the same shape as the owner's 12/17 chart but synthetic prices:
// impulse down 5030 -> 0 5000, A 5069, B 5048.5, C 5077.25, then down through B to 0.
const UP_ABC = [5030, 5000, 5069, 5048.5, 5077.25, 5040, 4995];
const upBars = () => walk(UP_ABC);
const find = (r, dir) => r.setups.find(s => s.direction === dir && s.checks.abcFormed);

test("zigzag: a pivot is confirmed only by a later closed bar that reverses >= swing size", () => {
  const bars = normalizeBars(walk([5030, 5000, 5015]));
  const piv = zigzagPivots(bars, 10);
  assert.deepEqual(piv.map(p => [p.type, p.price]), [["H", 5030], ["L", 5000]]);
  const low = piv[1];
  assert.ok(low.confirmedIdx > low.idx);
  assert.ok(bars[low.confirmedIdx].high >= 5010 && bars[low.confirmedIdx - 1].high < 5010);
});

test("up ABC = BEARISH setup: points, owner-chart levels, SETUP_ACTIVE on C crossing A, trigger, targets", () => {
  const r = detectAbcSetupsV1({ bars: upBars(), config: ONE });
  const s = find(r, "UP");
  assert.ok(s, "setup found");
  assert.equal(s.side, "BEARISH");
  assert.deepEqual([s.points.zero.price, s.points.a.price, s.points.b.price, s.points.c.price], [5000, 5069, 5048.5, 5077.25]);
  // |A-0| = 69: +.10A 5075.9 -> 5076, +.236A 5085.284 -> 5085.25, +.382A 5095.358 -> 5095.25; 50% of C 5062.875 -> 5062.75 (toward B)
  assert.deepEqual(s.levels.extA, { "0.1": 5076, "0.236": 5085.25, "0.382": 5095.25 });
  assert.equal(s.levels.mid50C, 5062.75);
  assert.equal(s.levels.inv, 5048.5);
  assert.equal(s.levels.waveBTarget, 5048.5);
  assert.equal(s.levels.pointZeroTarget, 5000);
  assert.deepEqual(s.levels.cLen, { "1.1": 5124.5, "1.272": 5136.25, "1.618": 5160.25 });
  assert.equal(s.levels.cMax, 5160.25);
  assert.equal(s.checks.abcFormed, true);
  assert.equal(s.checks.trigger.ok, true);
  assert.equal(s.points.c.provisional, false);
  assert.deepEqual(s.targetsHit, ["WAVE_B", "POINT_0"]);
  assert.equal(s.status, "TARGET_HIT");
  assert.ok(s.strength.score >= 1 && s.strength.score <= 4 && s.strength.abcStructure === true);
  assert.equal(s.strength.smt, "NOT_BUILT");
  assert.ok(["RTH", "OVERNIGHT"].includes(s.session));
  const types = s.events.map(id => id.split(":").slice(-1)[0]);
  assert.ok(s.events.some(e => e.includes("ABC_BUILDING")) && s.events.some(e => e.includes("ABC_SETUP_ACTIVE")) && s.events.some(e => e.includes("ABC_TRIGGERED")));
  assert.ok(types.length >= 4);
  // ordering: BUILDING <= SETUP_ACTIVE <= TRIGGERED <= TARGET_HIT
  const ev = r.events.filter(e => e.setupId === s.id);
  const t = type => ev.find(e => e.type === type).timeUtc;
  assert.ok(t("ABC_BUILDING") <= t("ABC_SETUP_ACTIVE") && t("ABC_SETUP_ACTIVE") <= t("ABC_TRIGGERED") && t("ABC_TRIGGERED") <= t("ABC_TARGET_HIT"));
  // SETUP_ACTIVE is stamped at the close of the first bar whose high is above A
  const bars = normalizeBars(upBars());
  const cross = bars.find(b => b.high > 5069 && b.t > Date.parse(s.points.b.barStartUtc));
  assert.equal(t("ABC_SETUP_ACTIVE"), new Date(cross.closeMs).toISOString());
  for (const k of Object.keys(ABC_LABELS)) assert.equal(r[k], true);
});

test("mirror: down ABC = BULLISH setup with mirrored levels", () => {
  const r = detectAbcSetupsV1({ bars: mirror(upBars()), config: ONE });
  const s = find(r, "DOWN");
  assert.equal(s.side, "BULLISH");
  assert.deepEqual([s.points.zero.price, s.points.a.price, s.points.b.price, s.points.c.price], [5000, 4931, 4951.5, 4922.75]);
  assert.deepEqual(s.levels.extA, { "0.1": 4924, "0.236": 4914.75, "0.382": 4904.75 });
  assert.equal(s.levels.mid50C, 4937.25); // 4937.125 rounded toward B
  assert.equal(s.status, "TARGET_HIT");
});

test("no lookahead: every prefix run equals the full run up to that time (and asOf gives the same)", () => {
  const bars = upBars();
  const full = detectAbcSetupsV1({ bars, config: ONE });
  const key = e => `${e.id}@${e.timeUtc}`;
  for (let k = 1; k <= bars.length; k++) {
    const cut = new Date(T0 + k * M).toISOString();
    const pre = detectAbcSetupsV1({ bars: bars.slice(0, k), config: ONE });
    const asOf = detectAbcSetupsV1({ bars, config: ONE, asOf: cut });
    const want = full.events.filter(e => e.timeUtc <= cut).map(key);
    assert.deepEqual(pre.events.map(key), want, `prefix ${k}`);
    assert.deepEqual(asOf.events.map(key), want, `asOf ${k}`);
  }
});

test("a bar that has not closed at asOf is ignored", () => {
  const bars = upBars();
  const lastStart = T0 + (bars.length - 1) * M;
  const r = detectAbcSetupsV1({ bars, config: ONE, asOf: new Date(lastStart + 5 * 60000).toISOString() });
  assert.equal(r.barsUsed, bars.length - 1);
});

test("Inv: a close beyond B before C crosses A = INVALID", () => {
  const r = detectAbcSetupsV1({ bars: walk([5030, 5000, 5069, 5048.5, 5060, 5040]), config: ONE });
  const s = r.setups.find(x => x.direction === "UP");
  assert.equal(s.status, "INVALID");
  assert.ok(["CLOSED_BEYOND_INV_B", "SUPERSEDED_C_DID_NOT_CROSS_A"].includes(s.statusReason));
  assert.equal(s.checks.abcFormed, false);
});

test("C max 1.618: a CLOSE beyond it is INVALID; a wick beyond it that closes back inside is not (owner §2A)", () => {
  // |A-0| = 20 -> cMax = B 5010 + 32.36 = 5042.25
  const base = walk([5010, 5000, 5020, 5010, 5040], 3);
  const t = n => (T0 + (base.length + n) * M) / 1000;
  const wick = [...base, { time: t(0), open: 5040, high: 5045, low: 5039, close: 5041 }];
  const r1 = detectAbcSetupsV1({ bars: wick, config: ONE, asOf: new Date(T0 + (wick.length) * M).toISOString() });
  const s1 = r1.setups.find(x => x.direction === "UP");
  assert.equal(s1.levels.cMax, 5042.25);
  assert.notEqual(s1.statusReason, "C_BEYOND_MAX_1618");
  const shut = [...base, { time: t(0), open: 5040, high: 5045, low: 5039, close: 5044 }];
  const s2 = detectAbcSetupsV1({ bars: shut, config: ONE }).setups.find(x => x.direction === "UP");
  assert.equal(s2.status, "INVALID");
  assert.equal(s2.statusReason, "C_BEYOND_MAX_1618");
});

test("after the trigger, a close beyond C = INVALID (CLOSED_BEYOND_C)", () => {
  const r = detectAbcSetupsV1({ bars: walk([5030, 5000, 5069, 5048.5, 5077.25, 5060, 5080]), config: { ...ONE, triggers: ["MID50"] } });
  const s = find(r, "UP");
  assert.equal(s.checks.trigger.ok, true);
  assert.deepEqual(s.checks.trigger.kinds, ["MID50"]);
  assert.equal(s.status, "INVALID");
  assert.equal(s.statusReason, "CLOSED_BEYOND_C");
});

test("trigger kinds are tunable; CISD can fire before the 50% of C", () => {
  // the last run of up candles into C starts at 5066 (after a small dip), so the CISD level (5066) sits above the 50% of C
  const bars = () => walk([5030, 5000, 5069, 5048.5, 5068, 5066, 5077.25, 5040, 4995]);
  const all = find(detectAbcSetupsV1({ bars: bars(), config: ONE }), "UP");
  const mid = find(detectAbcSetupsV1({ bars: bars(), config: { ...ONE, triggers: ["MID50"] } }), "UP");
  assert.ok(all.checks.trigger.atUtc < mid.checks.trigger.atUtc);
  assert.ok(all.checks.trigger.atUtc <= mid.checks.trigger.atUtc);
  const cisd = find(detectAbcSetupsV1({ bars: bars(), config: { ...ONE, triggers: ["CISD"] } }), "UP");
  assert.deepEqual(cisd.checks.trigger.kinds, ["CISD"]);
  assert.ok(cisd.checks.trigger.atUtc < mid.checks.trigger.atUtc);
  assert.ok(cisd.checks.trigger.closePrice < 5066 && cisd.checks.trigger.closePrice > mid.levels.mid50C);
  assert.deepEqual(mid.checks.trigger.kinds, ["MID50"]);
  const none = find(detectAbcSetupsV1({ bars: bars(), config: { ...ONE, triggers: [] } }), "UP");
  assert.equal(none.checks.trigger.ok, false);
});

test("iFVG trigger: a close back through the far edge of an FVG made in the C leg", () => {
  const base = walk([5030, 5000, 5069, 5048.5, 5060], 3);
  const t = n => (T0 + (base.length + n) * M) / 1000;
  const bars = [...base,
    { time: t(0), open: 5060, high: 5062, low: 5059, close: 5061 },    // bar 1 (high 5062)
    { time: t(1), open: 5061, high: 5072, low: 5061, close: 5071 },    // displacement, crosses A 5069
    { time: t(2), open: 5071, high: 5076, low: 5066, close: 5075 },    // bar 3 (low 5066 > 5062): FVG 5062-5066
    { time: t(3), open: 5075, high: 5075.5, low: 5063, close: 5064 },  // close 5064: inside FVG, above 50% of C (5062.25)
    { time: t(4), open: 5064, high: 5065, low: 5061, close: 5061.5 },  // close below the FVG edge 5062 -> iFVG
  ];
  const s = find(detectAbcSetupsV1({ bars, config: { ...ONE, triggers: ["IFVG"] } }), "UP");
  assert.equal(s.checks.trigger.ok, true);
  assert.deepEqual(s.checks.trigger.kinds, ["IFVG"]);
  assert.equal(s.checks.trigger.atUtc, new Date((t(4) * 1000) + M).toISOString());
  assert.equal(s.strength.fvgConfluence, true);
});

test("HTF Sweep: C trades past the prior 1h candle's high, then a 10m close back below it", () => {
  // hour 1 (6 bars) tops at 5050; hour 2: C spikes to 5056 and closes back below 5050
  const h = (n, o, hi, lo, c) => ({ time: (T0 + n * M) / 1000, open: o, high: hi, low: lo, close: c });
  const bars = [
    h(0, 5040, 5041, 5020, 5022), h(1, 5022, 5023, 5000, 5001), h(2, 5001, 5030, 5000, 5029), h(3, 5029, 5050, 5028, 5049),
    h(4, 5049, 5049, 5036, 5037), h(5, 5037, 5040, 5034, 5039),
    h(6, 5039, 5056, 5038, 5048), h(7, 5048, 5049, 5040, 5041),
  ];
  const s = find(detectAbcSetupsV1({ bars, config: ONE }), "UP");
  assert.deepEqual([s.points.zero.price, s.points.a.price, s.points.b.price], [5000, 5050, 5034]);
  assert.equal(s.checks.htfSweep.ok, true);
  assert.equal(s.checks.htfSweep.level, 5050);
  assert.equal(s.checks.htfSweep.htfMinutes, 60);
  assert.equal(s.strength.htfSweep, true);
});

test("strong impulse: five clean waves into 0 count; three waves do not", () => {
  const five = normalizeBars(walk([5100, 5060, 5075, 5020, 5035, 5000, 5070], 2));
  const pv = zigzagPivots(five, 10);
  const start = pv.find(p => p.price === 5100) || { type: "H", price: 5100, idx: 0 };
  const zero = pv.find(p => p.price === 5000);
  assert.equal(fiveWaveImpulse(five, start, zero, 5), true);
  const three = normalizeBars(walk([5100, 5060, 5075, 5000, 5070], 2));
  const z3 = zigzagPivots(three, 10).find(p => p.price === 5000);
  assert.equal(fiveWaveImpulse(three, { type: "H", price: 5100, idx: 0 }, z3, 5), false);
});

test("HTF bias and Against Bias are set when the setup becomes active", () => {
  const s = find(detectAbcSetupsV1({ bars: upBars(), config: ONE }), "UP");
  assert.ok(["BULLISH", "BEARISH", "NEUTRAL", "UNKNOWN"].includes(s.htfBias));
  assert.equal(s.againstBias, s.htfBias === "BULLISH");
});

test("sessions and HTF buckets (DST-aware CT)", () => {
  assert.equal(sessionOf(Date.parse("2026-11-30T15:00:00Z")), "RTH");      // 09:00 CT
  assert.equal(sessionOf(Date.parse("2026-11-30T14:20:00Z")), "OVERNIGHT"); // 08:20 CT
  assert.equal(sessionOf(Date.parse("2026-11-30T23:00:00Z")), "OVERNIGHT"); // 17:00 CT
  assert.equal(htfBucket(Date.parse("2026-11-30T15:00:00Z"), 60), htfBucket(Date.parse("2026-11-30T15:50:00Z"), 60));
  assert.notEqual(htfBucket(Date.parse("2026-11-30T15:50:00Z"), 60), htfBucket(Date.parse("2026-11-30T16:00:00Z"), 60));
  // 4h candles start 17:00 CT: 16:50 CT and 17:00 CT are in different candles
  assert.notEqual(htfBucket(Date.parse("2026-11-30T22:50:00Z"), 240), htfBucket(Date.parse("2026-11-30T23:00:00Z"), 240));
});

test("match score against an answer key", () => {
  const s = find(detectAbcSetupsV1({ bars: upBars(), config: ONE }), "UP");
  const ref = { points: { a: { price: 5069 }, b: { price: 5048.5 }, c: { price: 5077.25 } }, levels: { mid50C: 5062.75, "extA.0.1": 5076, "extA.0.236": 5085.25 } };
  const m = matchScoreV1(s, ref);
  assert.equal(m.score, 1);
  const off = matchScoreV1(s, { points: { a: { price: 5071 } } }, { tolTicks: 2 });
  assert.equal(off.points.a.match, false);
});

test("replay: synthetic file in tmp, setups listed, counts flagged as small samples", () => {
  const f = path.join(os.tmpdir(), `abc-synth-${process.pid}.json`);
  fs.writeFileSync(f, JSON.stringify({ bars: upBars() }));
  const out = runReplay({ bars: JSON.parse(fs.readFileSync(f, "utf8")).bars, tf: 10, swingPts: [10] });
  fs.unlinkSync(f);
  assert.ok(out.setups.length >= 1);
  assert.equal(out.summary.total.triggeredOfActive.smallSample, true);
  assert.equal(SMALL_SAMPLE, 30);
  assert.ok(summarizeAbcReplay([]).note.includes("NOT probabilities"));
});

test("pure module: no imports, no I/O, no engine6 / order code reachable", () => {
  const src = fs.readFileSync(new URL("../logic/strategies/abcDetectorV1.js", import.meta.url), "utf8");
  assert.equal(/^\s*import\s/m.test(src), false);
  assert.equal(/engine6|engine8|engine9|ironbeam|fetch\(|fs\./i.test(src.replace(/\/\/.*$/gm, "")), false);
  assert.deepEqual([...ABC_CONFIG.swingPts], [5, 18]);
});

test("no lookahead on a long seeded random walk, both default swing sizes", () => {
  let x = 5000, seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const bars = [];
  for (let i = 0; i < 400; i++) {
    const o = x, c = q(x + (rnd() - 0.5) * 12);
    bars.push({ time: (T0 + i * M) / 1000, open: o, high: Math.max(o, c) + q(rnd() * 3), low: Math.min(o, c) - q(rnd() * 3), close: c });
    x = c;
  }
  const full = detectAbcSetupsV1({ bars });
  assert.ok(full.events.length > 10);
  const key = e => `${e.id}@${e.timeUtc}`;
  for (let k = 25; k <= bars.length; k += 25) {
    const cut = new Date(T0 + k * M).toISOString();
    assert.deepEqual(detectAbcSetupsV1({ bars: bars.slice(0, k) }).events.map(key), full.events.filter(e => e.timeUtc <= cut).map(key), `prefix ${k}`);
  }
});

// --- Rule sheet section 11 (owner LOCKED 12/17 16:21): C keeps moving + zone check. Synthetic bars only. ---
test("cExtend: a close past C after the trigger moves C to the new high instead of cancelling", () => {
  // up ABC 5000 -> 5069 -> 5048.5 -> 5077.25, trigger back below 50%C, then a new high 5085 with a close above C, then down
  const bars = walk([5030, 5000, 5069, 5048.5, 5077.25, 5060, 5085, 5040, 4995]);
  const off = detectAbcSetupsV1({ bars, tfMinutes: 10, config: ONE });
  const on = detectAbcSetupsV1({ bars, tfMinutes: 10, config: { ...ONE, cExtend: true } });
  const so = off.setups.find(s => s.points.a.price === 5069), sn = on.setups.find(s => s.points.a.price === 5069);
  assert.equal(so.status, "INVALID");
  assert.equal(sn.points.c.price, 5085);
  assert.ok(sn.cExtensions >= 1);
  assert.notEqual(sn.status, "INVALID");
  assert.ok(on.events.some(e => e.type === "ABC_C_EXTENDED"));
});

test("zone check: C inside an owner NEG zone (short of the midline) with a weak candle -> C ended (zone)", () => {
  const bars = walk([5030, 5000, 5069, 5048.5, 5077.25, 5040, 4995]);
  const k = bars.findIndex(b => b.high === 5077.25);
  bars[k] = { ...bars[k], open: bars[k].low, close: bars[k].low + 0.25 }; // long wick against the move
  const zones = parseNegZones("                | NEG 5072.00-5100.00\n");
  assert.deepEqual(zones, [{ lo: 5072, hi: 5100 }]);
  const r = detectAbcSetupsV1({ bars, tfMinutes: 10, config: { ...ONE, zones } });
  const s = r.setups.find(x => x.points.a.price === 5069);
  assert.equal(s.checks.zoneEnd.ok, true);
  assert.equal(s.checks.zoneEnd.c, 5077.25);
  assert.ok(s.checks.zoneEnd.signs.includes("WICK"));
  const past = detectAbcSetupsV1({ bars, tfMinutes: 10, config: { ...ONE, zones: [{ lo: 5040, hi: 5080 }] } }); // midline 5060: C is past it
  assert.equal(past.setups.find(x => x.points.a.price === 5069).checks.zoneEnd.ok, false);
});
