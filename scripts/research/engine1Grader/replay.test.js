// Engine 1 Grader replay tests. SYNTHETIC FIXTURES ONLY (no market data).
// Run: node --test scripts/research/engine1Grader/replay.test.js
import test from "node:test";
import assert from "node:assert/strict";
import {
  REPLAY_CONFIG, rng32, approachBuffer, findVisits, reactions, excursions, nextZoneTarget, zoneToZone, makeBaseline,
  placeRandomZones, realTargetDistances, replayMonth, summarize, breakdown, widthBucket, lookLeftBucket, midlineAlternatives, hasRound, quantile,
} from "./replay.core.js";
import { surveyAsOf } from "../engine1Surveyor/surveyor.core.js";

// Zone 1000-1040 (width 40), midline 1020, approach buffer 6.
const Z = { low: 1000, high: 1040, mid: 1020 };
// 10m bars from a list of closes; each bar opens at the previous close, range = open..close +- 1.
function mk(closes, { t0 = 1_700_000_000, open0 = null, vol = 100, perSession = 1000 } = {}) {
  const B = [];
  let prev = open0 ?? closes[0];
  closes.forEach((c, i) => {
    B.push({ time: t0 + i * 600, open: prev, high: Math.max(prev, c) + 1, low: Math.min(prev, c) - 1, close: c, volume: vol, session: Math.floor(i / perSession) });
    prev = c;
  });
  return B;
}
const noFight = () => null;
const yesFight = () => ({ price: 1030 });

test("approach buffer = max(15% of width, 2)", () => {
  assert.equal(approachBuffer(Z), 6);
  assert.equal(approachBuffer({ low: 0, high: 10 }), 2);
});

test("HELD: from above, touch, back above zone + buffer", () => {
  const B = mk([1060, 1050, 1038, 1035, 1044, 1050]);
  const v = findVisits(Z, B, 1, B.length, noFight);
  assert.equal(v.length, 1);
  assert.equal(v[0].side, "ABOVE");
  assert.equal(v[0].outcome, "HELD");
  assert.equal(v[0].touchIdx, 2);
  assert.equal(v[0].exitIdx, 5); // 1044 is not > 1046; 1050 is
});

test("BROKE vs PASS_THROUGH: two consecutive closes beyond the far edge; fight decides", () => {
  const B = mk([1060, 1050, 1030, 1031, 1010, 995, 992, 990]);
  const broke = findVisits(Z, B, 1, B.length, yesFight);
  assert.equal(broke[0].outcome, "BROKE");
  assert.equal(broke[0].exitIdx, 6);
  const pass = findVisits(Z, B, 1, B.length, noFight);
  assert.equal(pass[0].outcome, "PASS_THROUGH");
});

test("one close beyond the far edge then back inside is not a break", () => {
  const B = mk([1060, 1050, 1030, 995, 1005, 1050, 1060]);
  const v = findVisits(Z, B, 1, B.length, yesFight);
  assert.equal(v[0].outcome, "HELD");
});

test("IN_PROGRESS at month end; no visit when the month starts inside zone + buffer", () => {
  const B = mk([1060, 1050, 1030, 1025, 1028]);
  assert.equal(findVisits(Z, B, 1, B.length, noFight)[0].outcome, "IN_PROGRESS");
  const C = mk([1030, 1028, 1035, 1030]);
  assert.equal(findVisits(Z, C, 1, C.length, noFight).length, 0);
});

test("visit from below: approach side BELOW, held back below", () => {
  const B = mk([980, 990, 1003, 998, 990]);
  const v = findVisits(Z, B, 1, B.length, noFight);
  assert.equal(v[0].side, "BELOW");
  assert.equal(v[0].outcome, "HELD");
});

test("reactions: signed in the bounce direction from the near edge; a session gap uses the last bar before +k", () => {
  const B = mk([1060, 1050, 1038, 1045, 1048, 1050, 1052, 1055, 1060]);
  const v = { side: "ABOVE", touchIdx: 2, exitIdx: 5 };
  const r = reactions(Z, v, B);
  assert.equal(r.r10, -2); // touch bar close 1038 - 1040
  assert.equal(r.r30, 8);  // third bar close 1048
  assert.equal(r.r60, 15); // sixth bar close 1055
  const G = B.map((b, i) => (i >= 4 ? { ...b, time: b.time + 3600 } : b)); // gap after bar 3
  const g = reactions(Z, v, G);
  assert.equal(g.r30, 5); // bar 3 is the last bar that ended by +30
  assert.equal(g.r60, 5);
});

test("excursions: touch bar adverse counts, favourable only from its close", () => {
  const B = mk([1060, 1050, 1038, 1045, 1050]);
  const e = excursions(Z, { side: "ABOVE", touchIdx: 2, exitIdx: 4 }, B);
  assert.equal(e.mae, 3);  // touch bar low 1037
  assert.equal(e.mfe, 11); // last bar high 1051
});

test("next zone target and zone-to-zone results", () => {
  const zones = [Z, { low: 1100, high: 1140, mid: 1120 }, { low: 900, high: 940, mid: 920 }];
  assert.equal(nextZoneTarget(Z, "ABOVE", zones), 1100);
  assert.equal(nextZoneTarget(Z, "BELOW", zones), 940);
  assert.deepEqual(realTargetDistances(Z, zones), { up: 60, down: 60 });
  const sess = () => 0;
  const v = { side: "ABOVE", touchIdx: 1, exitIdx: 3 };
  const win = zoneToZone(Z, v, mk([1050, 1039, 1060, 1080, 1101]), 1100, 8, sess);
  assert.equal(win.result, "TARGET");
  assert.equal(win.pts, 60);
  const loss = zoneToZone(Z, v, mk([1050, 1039, 1020, 991]), 1100, 8, sess);
  assert.equal(loss.result, "STOP");
  assert.equal(loss.pts, -48); // near edge 1040 -> stop 992
  // a bar that hits both = STOP (conservative)
  const both = [...mk([1050, 1039])]; both.push({ time: both[1].time + 600, open: 1040, high: 1105, low: 990, close: 1050, volume: 1 });
  assert.equal(zoneToZone(Z, v, both, 1100, 8, sess).result, "STOP");
  assert.equal(zoneToZone(Z, v, mk([1050, 1039, 1050]), null, 8, sess).result, "NO_TARGET");
  assert.equal(zoneToZone(Z, v, mk([1050, 1039, 1050, 1055]), 1100, 8, sess).result, "UNRESOLVED");
  // session cap
  const B = mk([1050, 1039, 1050, 1055, 1101]);
  assert.equal(zoneToZone(Z, v, B, 1100, 8, (i) => (i >= 4 ? 99 : 0)).result, "UNRESOLVED");
});

test("baseline = the 20 sessions BEFORE the bar's session (never its own)", () => {
  const B = mk(new Array(30).fill(1050), { perSession: 1 });
  B.forEach((b, i) => { b.volume = i < 25 ? 100 : 10000; }); // own session (25+) is huge
  const sessions = B.map((_, i) => ({ start: i, end: i + 1 }));
  const base = makeBaseline(B, sessions, (i) => i);
  assert.equal(base(25).avgVolume, 100);
  assert.equal(base(25).sessions, 20);
  assert.equal(base(0), null);
  B[24].volume = 300;
  const base2 = makeBaseline(B, sessions, (i) => i);
  assert.equal(base2(25).avgVolume, (19 * 100 + 300) / 20);
});

test("random control: fixed seed, same width, inside the window, >= 20 pts from real zones, copied target distances", () => {
  const real = [{ low: 1000, high: 1040, mid: 1010 }, { low: 1100, high: 1136, mid: 1118 }];
  const a = placeRandomZones(real, 1050, rng32(7));
  const b = placeRandomZones(real, 1050, rng32(7));
  assert.deepEqual(a, b);
  assert.equal(a.requested, REPLAY_CONFIG.randomDraws * 2);
  assert.equal(a.zones.length + a.unplaced, a.requested);
  for (const z of a.zones) {
    const src = real[z.copiedFrom];
    assert.equal(z.high - z.low, src.high - src.low);
    assert.ok(z.low >= 900 && z.high <= 1200);
    for (const r of real) assert.ok(Math.max(r.low - z.high, z.low - r.high) >= 20);
    assert.equal(z.mid - z.low, Math.round((src.mid - src.low) * 4) / 4);
  }
  assert.deepEqual(a.zones.find((z) => z.copiedFrom === 0).targetDist, { up: 60, down: null });
  // no room: counted as unplaced, never forced
  const full = placeRandomZones([{ low: 890, high: 1210, mid: 1050 }], 1050, rng32(1), { ...REPLAY_CONFIG, randomTries: 50 });
  assert.equal(full.zones.length, 0);
  assert.equal(full.unplaced, REPLAY_CONFIG.randomDraws);
});

test("round 100 inside a zone (traded prices)", () => {
  assert.equal(hasRound({ low: 7090, high: 7125 }), true);
  assert.equal(hasRound({ low: 7105, high: 7140 }), false);
});

test("replayMonth: bars after a visit's exit do not change it; outcome rows carry both sets", () => {
  const closes = [1060, 1050, 1038, 1032, 1036, 1050, 1070, 1090, 1101, 1110, 1120];
  const B = mk(closes, { perSession: 100 });
  const sessions = [{ start: 0, end: B.length }];
  const ctx = { B, sessions, sessionOfIdx: () => 0, i0: 1, i1: 6, price: 1050, realZones: [Z, { low: 1100, high: 1140, mid: 1120, type: "TIME" }], rnd: rng32(3) };
  const r1 = replayMonth(ctx);
  const real1 = r1.rows.filter((x) => x.set === "REAL");
  assert.equal(real1.length, 1);
  assert.equal(real1[0].outcome, "HELD");
  assert.equal(real1[0].z2z.stopW.result, "TARGET");
  const B2 = B.map((b, i) => (i > 5 ? { ...b, volume: b.volume * 50 } : b)); // future volume changes only
  const r2 = replayMonth({ ...ctx, B: B2, rnd: rng32(3) });
  const real2 = r2.rows.filter((x) => x.set === "REAL");
  assert.equal(real2[0].outcome, real1[0].outcome);
  assert.equal(real2[0].fightPrice, real1[0].fightPrice);
  assert.ok(r1.rows.every((x) => x.set === "REAL" || x.set === "RANDOM"));
});

test("Surveyor at T reads no bar >= T (point in time)", () => {
  const H = [];
  const t0 = 1_700_000_400;
  for (let i = 0; i < 400; i++) { const c = 1000 + 30 * Math.sin(i / 9); H.push({ time: t0 + i * 3600, open: c - 1, high: c + 3, low: c - 3, close: c, volume: 100 + (i % 7) }); }
  const T = H[300].time;
  const a = surveyAsOf({ bars: H, asOfSec: T });
  // bar 299 ends exactly at T (closed, allowed); bars >= 300 start at or after T and must not matter
  const H2 = H.map((b, i) => (i >= 300 ? { ...b, high: b.high + 500, close: b.close + 400, volume: 1e6 } : b));
  const b = surveyAsOf({ bars: H2, asOfSec: T });
  assert.ok(a.proposals.length > 0);
  assert.deepEqual(a.proposals.map((p) => [p.low, p.high, p.mid]), b.proposals.map((p) => [p.low, p.high, p.mid]));
});

test("summarize: rates over completed visits, small buckets flagged, zone-to-zone over resolved attempts", () => {
  const row = (outcome, extra = {}) => ({ set: "REAL", outcome, r10: 1, r30: 2, r60: 3, mfe: 5, mae: 4, absMidErr: 2, midErrTowardApproach: 2, fightDepth: 0.3, noFight: false, altErr: { surveyor: 2, center: 4 }, zone: { width: 36 }, z2z: { stopW: { result: "TARGET", pts: 60 }, stopP: { result: "STOP", pts: -20 } }, ...extra });
  const rows = [row("HELD"), row("HELD"), row("BROKE", { z2z: { stopW: { result: "STOP", pts: -48 }, stopP: { result: "UNRESOLVED", pts: null } } }), row("PASS_THROUGH", { absMidErr: null, noFight: true }), row("IN_PROGRESS")];
  const s = summarize(rows);
  assert.equal(s.completed, 4);
  assert.equal(s.holdPct, 50);
  assert.equal(s.passPct, 25);
  assert.equal(s.small, true);
  assert.equal(s.midline.scored, 4);
  assert.equal(s.midline.within3Pct, 100);
  assert.equal(s.midline.noFightPct, 20);
  assert.equal(s.z2zHeld.stopWidth20.winRate, 100);
  assert.equal(s.z2zAll.stopWidth20.winRate, 80); // 4 of 5 resolved (IN_PROGRESS rows still count)
  assert.equal(s.z2zAll.stopPrice025.unresolved, 1);
  assert.equal(s.z2zAll.stopWidth20.avgPts, 38.4);
  const bd = breakdown(rows, (r) => r.outcome);
  assert.equal(bd.HELD.visits, 2);
  const alt = midlineAlternatives(rows);
  assert.equal(alt.measures.surveyor.closest, 4);
  assert.equal(alt.measures.center.median, 4);
});

test("bucket helpers and quantile", () => {
  assert.equal(widthBucket(35), "35-37.5");
  assert.equal(widthBucket(40), "37.5-40");
  assert.equal(widthBucket(45), ">40");
  assert.equal(lookLeftBucket(null), "none");
  assert.equal(lookLeftBucket(0), "0");
  assert.equal(lookLeftBucket(9), ">=8");
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  const r = rng32(1); const x = r(); assert.ok(x >= 0 && x < 1); assert.equal(rng32(1)(), x);
});
