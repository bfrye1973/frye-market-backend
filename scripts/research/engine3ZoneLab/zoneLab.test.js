// Zone Lab A1 unit tests. SYNTHETIC FIXTURES ONLY (no Replay snapshots, no licensed bars).
// Run: node --test scripts/research/engine3ZoneLab/zoneLab.test.js
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ZONE_LAB_CONFIG, positionInZone, normalizeRows, freshCalls, makeZoneAsOf, buildEpisodes,
  buildScorecard, phaseAR, departureReturns,
} from "./zoneLab.core.js";
import { scorePhaseA } from "../phaseA/phaseAHarness.core.js";

// Synthetic zone: 100–140, width 40, midline 120, midline band 114–126.
const Z = { zid: "Z1", cand: "C1", zlo: 100, zhi: 140, zmid: 120 };
const T0 = 1700000000 - (1700000000 % 300);
// [open, high, low, close]
const OHLC = [
  [165, 166, 160, 161], [161, 162, 155, 156], [156, 157, 149, 150], [150, 151, 150, 150.5],
  [150, 150.5, 138, 139],             // 4: first touch of the zone top (entry from above)
  [139, 140, 132, 133],               // 5: top half  -> Engine 3 LONG
  [133, 134, 128, 129],               // 6: top half  -> Engine 3 SHORT (flip)
  [129, 129.5, 121, 124],             // 7: midline-band pullback (low 121)
  [124, 128, 123, 127], [127, 133, 126, 132], [132, 137, 131, 136],
  [136, 141, 135, 140],               // 11: reaches the zone top -> A++ ran, no LONG call
  [140, 144, 139, 143],
  [143, 148, 141.5, 147],             // 13: fully above the zone (exit starts)
  [147, 152, 146, 151],               // 14: exit confirmed (10 min outside)
  [151, 156, 150, 155],
  [155, 158, 154, 157],               // 16: Engine 3 LONG 17 pts above the zone (late / chase)
  [157, 160, 155, 158], [158, 159, 150, 151], [151, 152, 145, 146],
  [146, 147, 141, 142],               // 20: near miss (1 pt above), then enters
  [142, 143, 138, 139],               // 21: return into the zone (40 min after exit)
  [139, 145, 138.5, 144], [144, 150, 143, 149], [149, 155, 148, 154], [154, 156, 150, 151],
  [151, 152, 145, 146],               // 26: near miss 5 pts (12.5% of width) above the top
  [146, 146.5, 144.8, 145.5],
  [146, 156, 146, 155],               // 28: reacts 11 pts up without entering
];
for (let i = 0; i < 20; i++) OHLC.push([155, 157, 154, 156]);
const BARS = OHLC.map(([o, h, l, c], i) => ({ t: T0 + i * 300, d: 300, o, h, l, c, v: 1000 }));
const E3 = (i) => (i === 5 ? "LONG" : i === 6 ? "SHORT" : i >= 16 ? "LONG" : "NEUTRAL");
const ROWS = BARS.map((b, i) => ({ day: "2023-11-14", tm: String(1000 + i), snap: new Date((b.t + 300) * 1000).toISOString(),
  price: b.c, ...Z, elig: true, e3: E3(i), e3q: "GOOD", shadow: false }));

test("position in zone: halves, midline band, outside with distance", () => {
  assert.equal(positionInZone(133, 100, 140, 120).pos, "TOP_HALF");
  assert.equal(positionInZone(125, 100, 140, 120).pos, "MIDLINE_BAND");
  assert.equal(positionInZone(105, 100, 140, 120).pos, "BOTTOM_HALF");
  assert.deepEqual(positionInZone(157, 100, 140, 120), { pos: "ABOVE_ZONE", dist: 17, pctOfWidth: 0.43 });
  assert.equal(positionInZone(95, 100, 140, 120).pos, "BELOW_ZONE");
});

test("fresh calls use the same rule as scorePhaseA", () => {
  const fc = freshCalls(normalizeRows(ROWS));
  assert.deepEqual(fc.map((r) => r.e3), ["LONG", "SHORT", "LONG"]);
  assert.equal(scorePhaseA(ROWS, BARS).summary.freshE3Transitions, fc.length);
});

test("episodes: entry from above, confirmed exit above, re-entry is a new episode", () => {
  const eps = buildEpisodes(BARS, makeZoneAsOf(normalizeRows(ROWS)));
  assert.equal(eps[0].entrySide, "ABOVE");
  assert.equal(eps[0].exitSide, "ABOVE");
  assert.equal(eps[0].exitReason, "EXIT");
  assert.equal(eps[0].startMs, BARS[4].t * 1000);
  assert.equal(eps[0].exitMs, BARS[13].t * 1000);
  assert.equal(eps[1].startMs, BARS[21].t * 1000);
  assert.equal(eps.length, 2);
});

test("scorecard: flip-flop, late call, missed A++ LONG", () => {
  const sc = buildScorecard(ROWS, BARS);
  assert.equal(sc.summary.calls.calls, 3);
  assert.equal(sc.summary.episodes.flips, 1);
  assert.equal(sc.summary.late.total, 1);
  const late = sc.calls.find((c) => c.late);
  assert.equal(late.where.pos, "ABOVE_ZONE");
  assert.equal(late.where.dist, 17);
  assert.equal(late.episodeId, null);
  assert.equal(sc.summary.aplus.long.total, 1);
  assert.equal(sc.summary.aplus.long.missed, 1);
  assert.equal(sc.aplus[0].e3AtTouch, "SHORT");
  assert.equal(sc.summary.aplus.shortMirror.total, 0);
  assert.equal(sc.summary.shadow, "NO_SHADOW_ENGINE3_IN_REPLAY");
});

test("direction checkpoints and MFE/MAE", () => {
  const sc = buildScorecard(ROWS, BARS);
  const first = sc.calls[0]; // LONG at 133 (bar 5 close)
  assert.equal(first.path.at[10].verdict, "WRONG");   // bar 7 close 124
  assert.equal(first.path.at[30].verdict, "RIGHT");   // bar 11 close 140
  assert.ok(first.path.mae >= 133 - 121);
});

test("R comes from scorePhaseA unchanged", () => {
  const sc = buildScorecard(ROWS, BARS);
  const pa = scorePhaseA(ROWS, BARS);
  for (const c of pa.e3Calls) assert.deepEqual(sc.calls.find((x) => x.key === c.snapshot).R, c.R);
  // phaseAR (used for near misses) matches scorePhaseA for the same entry
  const c0 = sc.calls[0];
  assert.deepEqual(phaseAR(c0.e3, c0.price, c0.ms, { zid: "Z1", lo: 100, hi: 140, mid: 120 }, BARS), c0.R);
});

test("departure return rate: real departure that returned in 40 min; second exit not returned", () => {
  const rows = normalizeRows(ROWS);
  const ret = departureReturns(buildEpisodes(BARS, makeZoneAsOf(rows)), BARS);
  assert.equal(ret[0].real, true);
  assert.equal(ret[0].minutesToReturn, 40);
  assert.equal(ret[0].byHorizon[60], "RETURNED");
  assert.equal(ret[1].byHorizon[60], "NO_RETURN");
  assert.equal(ret[1].byHorizon[1440], "CENSORED");
});

test("near-zone tolerance: 12.5% near miss counts at 15/20% only; chase admitted only inside the band", () => {
  const sc = buildScorecard(ROWS, BARS);
  const reacted = (k) => sc.tolerance[k].nearMisses.filter((x) => x.verdict === "REACTED").length;
  assert.equal(reacted(0.1), 0);
  assert.equal(reacted(0.15), 1);
  assert.equal(reacted(0.2), 1);
  for (const k of ZONE_LAB_CONFIG.tolerances) assert.equal(sc.tolerance[k].admittedCalls.length, 0); // 17 pts = 43% out
});

test("no lookahead: changing the future does not change earlier classifications", () => {
  const a = buildScorecard(ROWS, BARS);
  const future = BARS.map((b, i) => (i > 16 ? { ...b, o: 50, h: 51, l: 49, c: 50 } : b));
  const rows2 = [...ROWS, { ...ROWS[ROWS.length - 1], tm: "9999", snap: new Date((BARS[30].t + 300) * 1000).toISOString(), zid: "Z2", zlo: 40, zhi: 60, zmid: 50 }];
  const b = buildScorecard(rows2, future);
  for (const k of [0, 1, 2]) {
    assert.deepEqual(b.calls[k].where, a.calls[k].where);
    assert.equal(b.calls[k].episodeId, a.calls[k].episodeId);
    assert.equal(b.calls[k].late, a.calls[k].late);
  }
  assert.equal(b.episodes[0].startAz, a.episodes[0].startAz);
  assert.equal(makeZoneAsOf(normalizeRows(ROWS))(BARS[0].t * 1000), null);
});

test("repo hygiene: this folder holds code and docs only (no snapshots or bars)", () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  for (const f of fs.readdirSync(dir, { recursive: true })) {
    if (fs.statSync(path.join(dir, f)).isDirectory()) continue;
    assert.match(f, /\.(js|mjs|md)$/, `unexpected file ${f}`);
  }
});
