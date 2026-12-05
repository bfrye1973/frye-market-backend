// Engine 1 Grader replay v2 tests. SYNTHETIC FIXTURES ONLY (no market data).
// Run: node --test scripts/research/engine1Grader/replay2.test.js
import test from "node:test";
import assert from "node:assert/strict";
import {
  REPLAY2_CONFIG, firstTouchVisits, midlineEntry, reactFrom, excursionFrom, z2zFrom, makeWalk, distanceBucket,
  placeMatchedRandom, measureSet, replayMonth2, monthStats, bootstrapTable, summarize2, midlineAlternatives2, METRICS2,
} from "./replay2.core.js";
import { rng32 } from "./replay.core.js";

// Zone 1000-1040 (width 40), midline 1020: buffer 6, band +-6, HELD move 20, re-arm 40.
const Z = { low: 1000, high: 1040, mid: 1020 };
function mk(closes, { t0 = 1_700_000_000, vol = 100 } = {}) {
  const B = [];
  let prev = closes[0];
  closes.forEach((c, i) => { B.push({ time: t0 + i * 600, open: prev, high: Math.max(prev, c) + 1, low: Math.min(prev, c) - 1, close: c, volume: vol }); prev = c; });
  return B;
}

test("HELD needs a >= 0.5 width move in the bounce direction (a close past the buffer is not enough)", () => {
  const B = mk([1060, 1050, 1038, 1047, 1052, 1062]);
  const v = firstTouchVisits(Z, B, 1, B.length);
  assert.equal(v.length, 1);
  assert.equal(v[0].outcome, "HELD");
  assert.equal(v[0].endIdx, 5); // high 1063 >= 1060; bar 4 high 1053 is not
});

test("BROKE = two consecutive closes beyond the far edge first; UNRESOLVED at month end", () => {
  const B = mk([1060, 1050, 1030, 995, 990, 985]);
  assert.equal(firstTouchVisits(Z, B, 1, B.length)[0].outcome, "BROKE");
  const C = mk([1060, 1050, 1030, 1035, 1050]);
  assert.equal(firstTouchVisits(Z, C, 1, C.length)[0].outcome, "UNRESOLVED");
});

test("first touch only: chop near the edge is one visit; re-arm needs a close >= 1 width away", () => {
  const B = mk([1060, 1039, 1062, 1039, 1062, 1039, 1085, 1039, 1065]);
  const v = firstTouchVisits(Z, B, 1, B.length);
  // visit 1 touches at idx1, HELD at idx2 (high 1063); 1062 closes do not re-arm (< 1080); 1085 re-arms
  assert.equal(v.length, 2);
  assert.equal(v[0].touchIdx, 1);
  assert.equal(v[1].touchIdx, 7);
});

test("no visit when price starts inside zone + buffer; maxDepth and reachedBand", () => {
  const C = mk([1030, 1028, 1035]);
  assert.equal(firstTouchVisits(Z, C, 1, C.length).length, 0);
  const B = mk([1060, 1050, 1030, 1025, 1050, 1065]);
  const v = firstTouchVisits(Z, B, 1, B.length)[0];
  assert.equal(v.reachedBand, true);
  assert.equal(v.maxDepth, 0.4); // low 1024 = 16 of 40 into the zone
  const D = mk([1060, 1050, 1036, 1050, 1065]);
  assert.equal(firstTouchVisits(Z, D, 1, D.length)[0].reachedBand, false);
});

test("midline-first entry: defended band close, known at the NEXT close (entry = that close)", () => {
  const B = mk([1060, 1050, 1030, 1022, 1023, 1040, 1065]);
  const v = firstTouchVisits(Z, B, 1, B.length)[0];
  assert.deepEqual(v.entry, { defendedIdx: 3, idx: 4, price: 1023, defendedClose: 1022 });
  // next close fails to hold (falls > 0.5 beyond) -> try later closes
  const C = mk([1060, 1050, 1022, 1016, 1015, 1015.2, 1045, 1065]);
  const w = firstTouchVisits(Z, C, 1, C.length)[0];
  assert.equal(w.entry, null); // 1022 -> 1016 fails; 1016/1015 are below the midline (wrong side for a visit from above)
  // from below: band close below the midline that holds
  const D = mk([980, 990, 1018, 1018.4, 1000, 975]);
  const d = firstTouchVisits(Z, D, 1, D.length)[0];
  assert.equal(d.side, "BELOW");
  assert.equal(d.entry.defendedIdx, 2);
});

test("reactions, excursions and zone to zone are counted after the entry bar", () => {
  const B = mk([1023, 1030, 1050, 1070, 1101, 1105]);
  assert.deepEqual(reactFrom(B, 0, 1023, 1, [30, 60]), { r30: 47, r60: 82 });
  assert.deepEqual(excursionFrom(B, 0, 1023, 1, 30), { mfe: 48, mae: 1 }); // bar 1 low 1022
  const sess = () => 0;
  assert.deepEqual(z2zFrom(B, 0, 1023, 1, 1100, 992, sess), { result: "TARGET", pts: 77 });
  const S = mk([1023, 1010, 990]);
  assert.deepEqual(z2zFrom(S, 0, 1023, 1, 1100, 992, sess), { result: "STOP", pts: -31 });
  const both = [...mk([1023])]; both.push({ time: both[0].time + 600, open: 1023, high: 1110, low: 980, close: 1000, volume: 1 });
  assert.equal(z2zFrom(both, 0, 1023, 1, 1100, 992, sess).result, "STOP");
  assert.equal(z2zFrom(B, 0, 1023, 1, null, 992, sess).result, "NO_TARGET");
  assert.equal(z2zFrom(B, 0, 1101, 1, 1100, 992, sess).result, "AT_TARGET");
});

test("random walk: same increments and wicks in shuffled order, real bars before T unchanged, fixed seed", () => {
  const B = mk([1000, 1003, 999, 1010, 1004, 1008, 1001, 1012]);
  const a = makeWalk(B, 3, 8, rng32(5));
  const b = makeWalk(B, 3, 8, rng32(5));
  assert.deepEqual(a, b);
  assert.equal(a.length, 8);
  for (let i = 0; i < 3; i++) assert.equal(a[i], B[i]);
  const inc = (X) => X.slice(3).map((x, i) => +(x.close - X[i + 2].close).toFixed(4)).sort((p, q) => p - q);
  assert.deepEqual(inc(a), inc(B));
  assert.equal(a[3].time, B[3].time);
});

test("matched random levels: same |distance| bucket, midline outside every real zone, closest local volume", () => {
  const real = [{ low: 1000, high: 1040, mid: 1020 }, { low: 1090, high: 1130, mid: 1110 }];
  const P = 1060;
  const volAt = (lo) => (lo > 1150 ? 0.9 : 0.1);
  const r = placeMatchedRandom(real, P, rng32(9), volAt);
  assert.deepEqual(r, placeMatchedRandom(real, P, rng32(9), volAt));
  assert.equal(r.zones.length, r.requested);
  for (const z of r.zones) {
    const src = real[z.copiedFrom];
    assert.equal(distanceBucket(Math.abs(z.mid - P)), distanceBucket(Math.abs(src.mid - P)));
    for (const q of real) assert.ok(Math.abs(z.mid - q.mid) >= 20);
    assert.equal(z.high - z.low, 40);
    assert.equal(z.localVol, 0.1); // the real zones' volume is 0.1: the 0.1 candidates win
  }
  assert.equal(distanceBucket(10), 0);
  assert.equal(distanceBucket(160), 3);
  assert.equal(distanceBucket(999), 3);
});

test("measureSet / replayMonth2 rows: three sets, zone-days, entry fields", () => {
  const closes = [1060, 1050, 1030, 1022, 1023, 1040, 1065, 1090, 1101, 1120];
  const B = mk(closes);
  const sessions = [{ start: 0, end: B.length }];
  const zones = [Z, { low: 1100, high: 1140, mid: 1120, type: "TIME" }];
  const res = replayMonth2({ B, i0: 1, i1: 7, iEnd: B.length, sessions, sessionOfIdx: () => 0, price: 1050, realZones: zones, rnd: rng32(2), sessionsInMonth: 1 }, { ...REPLAY2_CONFIG, walkDraws: 2, randomDraws: 1 });
  const real = res.rows.filter((r) => r.set === "REAL");
  assert.equal(real.length, 1);
  assert.equal(real[0].entry.price, 1023);
  assert.equal(real[0].entry.z2zW.result, "TARGET");
  assert.equal(real[0].entry.z2zW.pts, 77);
  assert.deepEqual(res.zoneDays, { REAL: 2, RANDOM: res.random.zones.length, WALK: 4 });
});

test("month bootstrap: ratio of sums, CI brackets the point, excludesZero on a consistent gap", () => {
  const row = (set, held) => ({ set, outcome: held ? "HELD" : "BROKE", reachedBand: false, touch: {}, midErr: {}, entry: null });
  const byMonth = {};
  const zd = {};
  for (let m = 0; m < 12; m++) {
    const k = `2025-${String(m + 1).padStart(2, "0")}`;
    byMonth[k] = [row("REAL", true), row("REAL", true), row("REAL", m % 4 === 0 ? false : true), row("RANDOM", true), row("RANDOM", false), row("WALK", false), row("WALK", true)];
    zd[k] = { REAL: 3, RANDOM: 2, WALK: 2 };
  }
  const st = monthStats(byMonth, zd);
  const t = bootstrapTable(st, ["heldPct", "visitsPerZoneDay"], { draws: 300, seed: 1 });
  assert.equal(t.heldPct.real, 91.67);
  assert.equal(t.heldPct.random, 50);
  assert.equal(t.heldPct.diff_random.diff, 41.67);
  assert.ok(t.heldPct.diff_random.ci95[0] <= 41.67 && t.heldPct.diff_random.ci95[1] >= 41.67);
  assert.equal(t.heldPct.diff_random.excludesZero, true);
  assert.equal(t.visitsPerZoneDay.real, 1);
  assert.equal(t.heldPct.small, false);
  const s = summarize2(byMonth["2025-01"].filter((r) => r.set === "REAL"));
  assert.equal(s.visits, 3);
  assert.equal(s.small, true);
  assert.ok(METRICS2.find((x) => x.key === "z2zWinW"));
});

test("midline alternatives only on band visits", () => {
  const rows = [
    { set: "REAL", midErr: { surveyor: 1, center: 3 } },
    { set: "REAL", midErr: { surveyor: 4, center: 2 } },
    { set: "REAL", midErr: {} }, // did not reach the band
  ];
  const a = midlineAlternatives2(rows);
  assert.equal(a.visits, 2);
  assert.equal(a.measures.surveyor.closest, 1);
  assert.equal(a.measures.center.closest, 1);
});
