// Gear Coach intraday-gear test — synthetic fixtures only.
// Run: node --test scripts/research/engine28GearCoach/intradayGear.test.js
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BAND_SETS, CANDIDATES, gearIndex, gearName, blendScore, buildLightTimeline, gearSeries, gearShifts, gearRelation,
  minutesSinceFavourShift, firstAgainstShift, firstAgainstState, favourFirst, givebackTime, overlayGearExit,
  sessionOf, whipsawStats, completeAt, scoreCandidate,
} from "./intradayGear.core.js";
import { computeTimeframeMeter, weightedMaster } from "./meterLights.core.js";
import { findHeldCalls, needsRefetch } from "./replayChecks.core.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");

// Synthetic random-walk bars (seeded), never market data.
function synthBars(n, stepSec, startSec, seed = 7, drift = 0) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  let px = 5000;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const o = px;
    const c = o + (rnd() - 0.5) * 6 + drift;
    out.push({ time: startSec + i * stepSec, open: o, high: Math.max(o, c) + rnd() * 2, low: Math.min(o, c) - rnd() * 2, close: c, volume: 1000 + Math.floor(rnd() * 500) });
    px = c;
  }
  return out;
}

test("light formulas are an exact copy of the live meter block", () => {
  const live = fs.readFileSync(path.join(REPO, "services/core/routes/futuresMarketMeter.js"), "utf8");
  const copy = fs.readFileSync(path.join(HERE, "meterLights.core.js"), "utf8");
  const block = live.slice(live.indexOf("const TF_CONFIG"), live.indexOf("function getSelfBaseUrl"));
  assert.ok(block.length > 1000);
  assert.ok(copy.includes(block), "re-copy the light formulas: the live meter changed");
});

test("gear bands A match the master gear; B is tighter", () => {
  const A = BAND_SETS.A;
  assert.equal(gearName(gearIndex(49.99, A)), "R");
  assert.equal(gearName(gearIndex(50, A)), "N");
  assert.equal(gearName(gearIndex(61.99, A)), "N");
  assert.equal(gearName(gearIndex(62, A)), "1");
  assert.equal(gearName(gearIndex(69, A)), "2");
  assert.equal(gearName(gearIndex(76, A)), "3");
  assert.equal(gearName(gearIndex(83, A)), "4");
  assert.equal(gearName(gearIndex(89.99, A)), "4");
  assert.equal(gearName(gearIndex(90, A)), "TURBO");
  assert.equal(gearIndex(null, A), null);
  const B = BAND_SETS.B;
  assert.equal(gearName(gearIndex(46.9, B)), "R");
  assert.equal(gearName(gearIndex(47, B)), "N");
  assert.equal(gearName(gearIndex(55, B)), "1");
  assert.equal(gearName(gearIndex(79, B)), "TURBO");
});

test("blend renormalises over present lights; MASTER uses the live weights", () => {
  assert.equal(blendScore({ "10m": { score: 80 }, "30m": { score: 40 } }, { "10m": 0.6, "30m": 0.4 }), 64);
  assert.equal(blendScore({ "10m": { score: 80 }, "30m": { score: null } }, { "10m": 0.6, "30m": 0.4 }), 80);
  assert.equal(blendScore({}, { "10m": 1 }), null);
  const lights = { "10m": { score: 60 }, "30m": { score: 60 }, "1h": { score: 60 }, "4h": { score: 60 }, "1d": { score: 60 } };
  assert.equal(blendScore(lights, null), weightedMaster(lights));
  assert.equal(CANDIDATES.length, 6);
});

test("timeline is point in time: future bars never change an earlier row", () => {
  const t0 = 1_700_000_000 - (1_700_000_000 % 3600);
  const ten = synthBars(500, 600, t0, 11, 0.3);
  const thirty = synthBars(200, 1800, t0 - 200 * 1800 + 3 * 1800, 13);
  const full = { "10m": ten, "30m": thirty };
  const cut = ten[400].time + 600;
  const rowsFull = buildLightTimeline(full, { fromSec: 0, toSec: Infinity, tfs: ["10m", "30m"] });
  const trimmed = { "10m": ten.filter((b) => b.time + 600 <= cut), "30m": thirty.filter((b) => b.time + 1800 <= cut) };
  const rowsCut = buildLightTimeline(trimmed, { fromSec: 0, toSec: Infinity, tfs: ["10m", "30m"] });
  const a = rowsFull.find((r) => r.t === cut);
  const b = rowsCut.find((r) => r.t === cut);
  assert.deepEqual(a.lights, b.lights);
  // the 10m light at t equals the meter on the last 260 completed bars
  const exp = computeTimeframeMeter("10m", ten.filter((b2) => b2.time + 600 <= cut).slice(-260));
  assert.equal(a.lights["10m"].score, exp.score);
});

test("a bar still forming is not used (30m and daily completion)", () => {
  assert.equal(completeAt("30m", 1000), 2800);
  assert.equal(completeAt("1d", 86400), 86400 + 22 * 3600);
  const t0 = 1_700_000_000 - (1_700_000_000 % 1800);
  const ten = synthBars(100, 600, t0, 3);
  const thirty = synthBars(100, 1800, t0 - 99 * 1800, 5); // last 30m bar opens at t0, completes t0+1800
  const rows = buildLightTimeline({ "10m": ten, "30m": thirty }, { fromSec: t0 + 600, toSec: t0 + 1800, tfs: ["30m"] });
  assert.equal(rows[0].warm["30m"], 99); // at t0+600 the t0 bar is still forming
  assert.equal(rows[rows.length - 1].warm["30m"], 100); // at t0+1800 it has completed
});

test("shifts, relation, favour minutes and against signals", () => {
  const series = [
    { t: 0, gear: 0 }, { t: 600, gear: 1 }, { t: 1200, gear: 2 }, { t: 1800, gear: null }, { t: 2400, gear: 1 }, { t: 3000, gear: 0 },
  ];
  const sh = gearShifts(series);
  assert.deepEqual(sh.map((s) => [s.t, s.dir]), [[600, 1], [1200, 1], [2400, -1], [3000, -1]]);
  assert.equal(gearRelation(0, "LONG"), "AGAINST");
  assert.equal(gearRelation(0, "SHORT"), "WITH");
  assert.equal(gearRelation(1, "SHORT"), "NEUTRAL");
  assert.equal(gearRelation(3, "LONG"), "WITH");
  assert.equal(minutesSinceFavourShift(sh, 1500, "LONG"), 5);
  assert.equal(minutesSinceFavourShift(sh, 3000, "SHORT"), 0);
  assert.equal(minutesSinceFavourShift(sh, 500, "LONG"), null);
  assert.equal(firstAgainstShift(sh, 1200, 9999, "LONG").t, 2400);
  assert.equal(firstAgainstShift(sh, 0, 9999, "SHORT").t, 600);
  assert.equal(firstAgainstState(series, 1200, 9999, "LONG").t, 3000);
});

test("favour-first is conservative when one bar touches both", () => {
  const bars = [{ time: 100, high: 5025, low: 4975, open: 5000, close: 5000 }];
  assert.equal(favourFirst({ direction: "LONG", entryPrice: 5000, bars, entrySec: 0 }), "BAD");
  const bars2 = [{ time: 100, high: 5021, low: 4990 }, { time: 200, high: 5000, low: 4970 }];
  assert.equal(favourFirst({ direction: "LONG", entryPrice: 5000, bars: bars2, entrySec: 0 }), "GOOD");
  assert.equal(favourFirst({ direction: "SHORT", entryPrice: 5000, bars: bars2, entrySec: 0 }), "BAD");
  assert.equal(favourFirst({ direction: "LONG", entryPrice: 5000, bars: bars2, entrySec: 150 }), "BAD");
  assert.equal(favourFirst({ direction: "LONG", entryPrice: 5000, bars: [{ time: 1, high: 5005, low: 4995 }], entrySec: 0 }), "OPEN");
});

test("giveback time and the gear-exit overlay", () => {
  const bars = [{ time: 10, high: 5030, low: 5020 }, { time: 20, high: 5040, low: 5030 }, { time: 30, high: 5035, low: 5024 }];
  assert.deepEqual(givebackTime({ direction: "LONG", entryPrice: 5000, bars, fromSec: 0, toSec: 99, pts: 15 }), { t: 30, best: 5040 });
  assert.equal(givebackTime({ direction: "LONG", entryPrice: 5000, bars, fromSec: 0, toSec: 25, pts: 15 }), null);
  const legs = [{ qty: 1, exitPrice: 5050, exitSec: 100 }, { qty: 2, exitPrice: 5010, exitSec: 300 }];
  const o = overlayGearExit({ direction: "LONG", entryPrice: 5000, legs, signal: { t: 200, price: 5030 } });
  assert.deepEqual(o, { livePts: 70, gearPts: 110, changedLegs: 2 });
  const s = overlayGearExit({ direction: "SHORT", entryPrice: 5000, legs: [{ qty: 3, exitPrice: 4950, exitSec: 100 }], signal: null });
  assert.deepEqual(s, { livePts: 150, gearPts: 150, changedLegs: 0 });
});

test("sessions (AZ) and whipsaw reversals", () => {
  const az = (h, m) => Date.UTC(2026, 11, 8, h + 7, m) / 1000; // AZ = UTC-7
  assert.equal(sessionOf(az(6, 29)), "OVERNIGHT");
  assert.equal(sessionOf(az(6, 30)), "DAY");
  assert.equal(sessionOf(az(12, 59)), "DAY");
  assert.equal(sessionOf(az(13, 0)), "OVERNIGHT");
  const t = az(7, 0);
  const series = [0, 1, 2, 3, 4].map((k) => ({ t: t + k * 600, gear: [1, 2, 1, 1, 2][k] }));
  const sh = gearShifts(series);
  const w = whipsawStats(series, sh);
  assert.equal(w.DAY.shifts, 3);
  assert.equal(w.DAY.reversed30, 2); // up then down (10 min), down then up (20 min)
  assert.equal(w.DAY.sessions, 1);
});

test("scoreCandidate counts entries, relation and exits", () => {
  const series = [{ t: 0, gear: 0 }, { t: 600, gear: 2 }, { t: 1200, gear: 2 }, { t: 1800, gear: 1 }, { t: 2400, gear: 0 }];
  const shifts = gearShifts(series);
  const events = [
    { key: "a", kind: "TRADE", direction: "LONG", entrySec: 900, outcome: "GOOD", win: true, session: "DAY", entryPrice: 100,
      legs: [{ qty: 1, exitPrice: 130, exitSec: 3000 }], finalExitSec: 3000, giveback: { t: 2500 } },
    { key: "b", kind: "CALL", direction: "SHORT", entrySec: 700, outcome: "BAD", win: false, session: "DAY" },
  ];
  const r = scoreCandidate({ series, shifts, events, priceAt: (t) => ({ 1800: 120, 2400: 110 }[t]) });
  assert.equal(r.entry.good, 1);
  assert.equal(r.entry.within60, 1);
  assert.equal(r.relation.WITH.n, 1);
  assert.equal(r.relation.AGAINST.n, 1);
  assert.equal(r.exit.warnedBefore, 1);
  assert.equal(r.exit.livePts, 30);
  assert.equal(r.exit.firstShiftPts, 20);
  assert.equal(r.exit.againstStatePts, 10);
  assert.equal(r.recent.YES.n, 1);
});

test("gear series of a synthetic up-trend climbs above R", () => {
  const t0 = 1_700_000_000 - (1_700_000_000 % 3600);
  const rows = buildLightTimeline({ "10m": synthBars(400, 600, t0, 17, 1.5) }, { fromSec: 0, toSec: Infinity, tfs: ["10m"] });
  const s = gearSeries(rows, CANDIDATES[0], BAND_SETS.A);
  assert.ok(s[s.length - 1].gear >= 1);
});

test("held Engine 3 calls: v7 held 2+, v5 two checks, one per episode, v5/v7 dedupe", () => {
  const c = (sec, v7dir, held, v5dir, q, price = 100) => ({ sec, price, v7: v7dir ? { dir: v7dir, held } : null, v5: { dir: v5dir, qualified: q } });
  const checks = [
    c(0, "LONG", 1, "LONG", true),
    c(60, "LONG", 2, "LONG", true), // v7 call + v5 call (2 checks) -> deduped into one
    c(120, "LONG", 3, "LONG", true), // same episode
    c(180, "NEUTRAL", 0, null, false),
    c(4000, "SHORT", 2, null, false), // new v7 episode
    { sec: 4100, missing: true },
    c(4200, null, 0, "SHORT", true),
    c(4300, null, 0, "SHORT", true), // v5 call (missing check broke the chain first) -> within 30 min of v7 SHORT -> dedupe
  ];
  const calls = findHeldCalls(checks);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].direction, "LONG");
  assert.equal(calls[0].engine, "v7+v5");
  assert.equal(calls[1].direction, "SHORT");
  assert.equal(needsRefetch({ farFromZones: true }), true);
  assert.equal(needsRefetch({ v5: {} }), false);
});
