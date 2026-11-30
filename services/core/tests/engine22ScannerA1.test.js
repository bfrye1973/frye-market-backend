// Engine 22 A1 scanner (issue #449). Synthetic bars only; no licensed market data.
import test from "node:test";
import assert from "node:assert/strict";
import { findWickPivots } from "../logic/engine22/scanner/pivots.js";
import { enumerateCounts } from "../logic/engine22/scanner/enumerateCounts.js";
import { buildEngine22ScannerShadowV1, SCANNER_LABEL } from "../logic/engine22/scanner/buildEngine22ScannerShadowV1.js";
import { buildCurrentWavelength } from "../logic/engine22/wave/buildCurrentWavelength.js";

const BASE = 1795000000; // synthetic seconds
const SEC = 300;
const tick = x => Math.round(x * 4) / 4;

// Bars that walk between swing points. Each pivot bar CLOSES 1.5 points inside its wick, so
// a pivot is only found if the scanner reads wick extremes (h/l), not closes.
function barsFromSwings(points, barsPerLeg = 8) {
  const closes = [points[0].price];
  const pivotAt = new Map();
  for (let k = 1; k < points.length; k++) {
    const from = points[k - 1].price, to = points[k].price;
    for (let j = 1; j <= barsPerLeg; j++) closes.push(tick(from + (to - from) * j / barsPerLeg));
    if (points[k].pivot) pivotAt.set(closes.length - 1, points[k]);
  }
  const bars = [];
  let prevClose = closes[0];
  closes.forEach((target, i) => {
    const p = pivotAt.get(i);
    const c = p ? (p.pivot === "HIGH" ? target - 1.5 : target + 1.5) : target;
    const o = i === 0 ? c : tick(prevClose + (c - prevClose) * 0.1);
    let h = Math.max(o, c), l = Math.min(o, c);
    if (p?.pivot === "HIGH") h = p.price;
    if (p?.pivot === "LOW") l = p.price;
    bars.push({ t: BASE + i * SEC, o, h, l, c });
    prevClose = c;
  });
  return bars;
}
const endMs = bars => (bars.at(-1).t + SEC) * 1000;

// Owner hand read 2026-11-30: Submicro W1 7005.25 -> 7340.50, A low 7223.50, B high 7376.50.
const ownerPoints = end => [
  { price: 7080 },
  { price: 7005.25, pivot: "LOW" },
  { price: 7340.50, pivot: "HIGH" },
  { price: 7223.50, pivot: "LOW" },
  { price: 7376.50, pivot: "HIGH" },
  { price: end }, // C leg in progress, no confirmed pivot yet
];
const ownerBars = barsFromSwings(ownerPoints(7300));

test("owner 2026-11-30 hand read: wick pivots 7005.25 / 7340.50 / 7223.50 / 7376.50", () => {
  const r = findWickPivots({ bars: ownerBars, evaluationTimeMs: endMs(ownerBars) });
  assert.deepEqual(r.pivots.map(p => [p.type, p.price]),
    [["LOW", 7005.25], ["HIGH", 7340.50], ["LOW", 7223.50], ["HIGH", 7376.50]]);
  assert.ok(r.pivots.every(p => p.wick === true));
  assert.equal(r.afterLastPivot.low, 7300);
});

test("owner 2026-11-30 hand read: expanded flat, A 117.00, B 130.8%, C targets, invalid below 7005.25", () => {
  const s = buildEngine22ScannerShadowV1({ bars: ownerBars, evaluationTimeMs: endMs(ownerBars), degree: "submicro" });
  assert.equal(s.status, "OK");
  const flat = s.validCounts.find(c => c.pattern === "EXPANDED_FLAT");
  assert.ok(flat, "expanded flat must be a valid count");
  assert.equal(flat.stage, "A-B done (C next)");
  assert.deepEqual(flat.anchors.map(a => a.price), [7005.25, 7340.50, 7223.50, 7376.50]);
  assert.equal(flat.lengths.a, 117.00);
  assert.equal(flat.bPctOfA, 130.8);
  assert.deepEqual(flat.targets.map(t => [t.ratio, t.price]),
    [[1, 7259.50], [1.272, 7227.75], [1.618, 7187.25], [2, 7142.50]]);
  assert.deepEqual(flat.invalidation, { price: 7005.25, side: "BELOW", rule: "W2_BEYOND_W1_ORIGIN",
    kind: "RULE_BREAK", note: "As W2: may not go beyond W1 origin" });
  // Zigzag and regular flat rejected because B went beyond A's start.
  const rej = Object.fromEntries(s.rejectedCounts.filter(c => c.family === "CORRECTION").map(c => [c.pattern, c.rule]));
  assert.equal(rej.ZIGZAG, "ZIGZAG_B_BEYOND_A_START");
  assert.equal(rej.REGULAR_FLAT, "REGULAR_FLAT_B_RANGE");
  // Down 1-2 from 7340.50 rejected: its W2 (7376.50) went beyond its W1 origin.
  const down12 = s.rejectedCounts.find(c => c.pattern === "IMPULSE_PARTIAL_2");
  assert.equal(down12.direction, "DOWN");
  assert.equal(down12.rule, "W2_BEYOND_W1_ORIGIN");
  // Up 1-2-3 (W3 = 7376.50) is already broken: price traded below the W1 high 7340.50.
  const up123 = s.rejectedCounts.find(c => c.pattern === "IMPULSE_PARTIAL_3");
  assert.equal(up123.rule, "PRICE_BROKE_INVALIDATION");
  assert.equal(s.validCounts.length, 1);
  assert.equal(s.label, SCANNER_LABEL);
  assert.equal(s.noExecution, true);
  assert.equal(s.noPermissionCreated, true);
  assert.equal(s.noWinnerSelected, true);
});

test("all valid counts are listed (no winner) when price has not broken either count", () => {
  const bars = barsFromSwings(ownerPoints(7350));
  const s = buildEngine22ScannerShadowV1({ bars, evaluationTimeMs: endMs(bars) });
  const names = s.validCounts.map(c => c.pattern).sort();
  assert.deepEqual(names, ["EXPANDED_FLAT", "IMPULSE_PARTIAL_3"]);
  const up123 = s.validCounts.find(c => c.pattern === "IMPULSE_PARTIAL_3");
  assert.deepEqual([up123.invalidation.price, up123.invalidation.side, up123.invalidation.rule], [7340.50, "BELOW", "W4_OVERLAPS_W1"]);
  assert.equal(up123.constraints[0].rule, "W3_SHORTEST"); // W3 153.00 < W1 335.25 caps W5
  assert.ok(up123.targets.every(t => Math.round(t.price * 4) === t.price * 4));
});

// ---- hard-rule rejections (pivots given directly) ----
const pv = list => list.map(([type, price], i) => ({ type, price, t: BASE + i * 3000, timeAz: null }));

test("rejects W2 beyond W1 origin", () => {
  const r = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 200], ["LOW", 90]]) });
  const c = r.rejectedCounts.find(x => x.pattern === "IMPULSE_PARTIAL_2");
  assert.equal(c.rule, "W2_BEYOND_W1_ORIGIN");
  assert.equal(r.validCounts.length, 0);
});

test("valid 1-2 lists W3 targets and invalidation at W1 origin", () => {
  const r = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 200], ["LOW", 150]]) });
  const c = r.validCounts.find(x => x.pattern === "IMPULSE_PARTIAL_2");
  assert.deepEqual([c.invalidation.price, c.invalidation.side], [100, "BELOW"]);
  assert.deepEqual(c.targets.map(t => t.price), [250, 311.75, 411.75]);
});

test("rejects W3 as the shortest of 1/3/5", () => {
  const r = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 200], ["LOW", 150], ["HIGH", 230], ["LOW", 205], ["HIGH", 320]]) });
  const imp = r.rejectedCounts.find(x => x.pattern === "IMPULSE" && x.stage === "1-2-3-4-5 complete");
  assert.equal(imp.rule, "W3_SHORTEST");
  assert.ok(!r.validCounts.some(x => x.family === "IMPULSE" && x.stage === "1-2-3-4-5 complete"));
});

test("rejects W4 overlap for an impulse; lists it only as a labeled diagonal", () => {
  const r = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 200], ["LOW", 150], ["HIGH", 300], ["LOW", 190]]) });
  const imp = r.rejectedCounts.find(x => x.pattern === "IMPULSE");
  assert.equal(imp.rule, "W4_OVERLAPS_W1");
  const diag = r.validCounts.find(x => x.pattern === "DIAGONAL");
  assert.equal(diag.diagonal, true);
  assert.equal(diag.label, "DIAGONAL (W4 overlaps W1)");
});

test("non-overlapping 1-2-3-4 is an impulse, and the diagonal label is rejected", () => {
  const r = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 200], ["LOW", 150], ["HIGH", 300], ["LOW", 250]]) });
  const imp = r.validCounts.find(x => x.pattern === "IMPULSE");
  assert.deepEqual([imp.invalidation.price, imp.invalidation.rule], [200, "W4_OVERLAPS_W1"]);
  assert.equal(r.rejectedCounts.find(x => x.pattern === "DIAGONAL").rule, "DIAGONAL_REQUIRES_OVERLAP");
});

test("rejects expanded flat when B does not go beyond A's start", () => {
  const r = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 200], ["LOW", 150], ["HIGH", 195]]) });
  assert.equal(r.rejectedCounts.find(x => x.pattern === "EXPANDED_FLAT").rule, "EXPANDED_FLAT_B_NOT_BEYOND_A_START");
  const valid = r.validCounts.filter(x => x.family === "CORRECTION").map(x => x.pattern).sort();
  assert.deepEqual(valid, ["REGULAR_FLAT", "ZIGZAG"]); // B = 90% of A
});

test("correction whose A already went beyond W1 origin is rejected (W2 rule)", () => {
  const r = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 200], ["LOW", 95], ["HIGH", 150]]) });
  for (const p of ["ZIGZAG", "REGULAR_FLAT", "EXPANDED_FLAT"])
    assert.equal(r.rejectedCounts.find(x => x.family === "CORRECTION" && x.pattern === p).rule, "W2_BEYOND_W1_ORIGIN");
});

// ---- no lookahead ----
test("no lookahead: B pivot appears only after its 3 confirming bars have closed", () => {
  const bIdx = ownerBars.findIndex(b => b.h === 7376.50);
  const at = k => (ownerBars[bIdx + k].t + SEC) * 1000; // close time of the k-th bar after B
  const before = findWickPivots({ bars: ownerBars, evaluationTimeMs: at(3) - 1 });
  assert.equal(before.pivots.at(-1).price, 7223.50);
  const after = findWickPivots({ bars: ownerBars, evaluationTimeMs: at(3) });
  assert.equal(after.pivots.at(-1).price, 7376.50);
  assert.equal(after.pivots.at(-1).confirmedAtT * 1000, at(3));
});

test("no lookahead: bars after the evaluation time (and the forming bar) do not change the output", () => {
  const k = 30;
  const now = (ownerBars[k].t + SEC) * 1000 + 60000; // bar k closed; bar k+1 forming
  const full = buildEngine22ScannerShadowV1({ bars: ownerBars, evaluationTimeMs: now });
  const cut = buildEngine22ScannerShadowV1({ bars: ownerBars.slice(0, k + 1), evaluationTimeMs: now });
  assert.deepEqual(full, cut);
  assert.equal(full.closedBarCount, k + 1);
});

test("REVERSAL confirmation rule also finds the owner pivots", () => {
  const r = findWickPivots({ bars: ownerBars, evaluationTimeMs: endMs(ownerBars), rule: { type: "REVERSAL", points: 50 } });
  assert.deepEqual(r.pivots.map(p => p.price).slice(-4), [7005.25, 7340.50, 7223.50, 7376.50]);
});

// ---- shadow safety + wiring ----
test("never throws: bad input returns UNAVAILABLE with safety flags", () => {
  const bad = [{ get t() { throw new Error("boom"); } }];
  const s = buildEngine22ScannerShadowV1({ bars: bad, evaluationTimeMs: Date.now() });
  assert.equal(s.status, "UNAVAILABLE");
  assert.match(s.reason, /boom/);
  assert.equal(s.noExecution, true);
  assert.equal(s.noPermissionCreated, true);
  assert.equal(s.label, SCANNER_LABEL);
  assert.equal(buildEngine22ScannerShadowV1({ bars: [], evaluationTimeMs: 1 }).status, "UNAVAILABLE");
  assert.equal(buildEngine22ScannerShadowV1().status, "UNAVAILABLE");
});

test("currentWavelength carries scannerShadow only when bars are available", () => {
  const withBars = buildCurrentWavelength({ microBars5m: ownerBars, evaluationTimeMs: endMs(ownerBars) });
  assert.equal(withBars.scannerShadow.status, "OK");
  assert.equal(withBars.scannerShadow.label, SCANNER_LABEL);
  assert.ok(withBars.scannerShadow.validCounts.some(c => c.pattern === "EXPANDED_FLAT"));
  const noBars = buildCurrentWavelength({ evaluationTimeMs: endMs(ownerBars) });
  assert.equal(noBars.scannerShadow, null);
});

// ---- review fixes (PR #452 HOLD @ 8f70a3c) ----
const legsOk = pts => pts.every((p, i) => i === 0 ||
  (p.type !== pts[i - 1].type && (p.type === "HIGH" ? p.price > pts[i - 1].price : p.price < pts[i - 1].price)));

test("B1: reviewer case H7069 L6998 H6987 L6970.75 H7030 -> wrong-way high dropped", () => {
  const hl = [[7050,7045],[7055,7048],[7060,7052],[7069,7058],[7062,7040],[7045,7025],[7030,7010],
    [7012,7004],[7006,6998],[7008,7000],[7010,7001],[7009,7002],
    [7000,6984],[6985,6978],[6984,6976],[6983,6975],[6987,6977],[6984,6972],[6980,6970.75],[6979,6971],[6985,6975],[6995,6980],
    [7005,6990],[7015,7000],[7030,7010],[7020,7008],[7018,7006],[7016,7004],[7014,7002]];
  const bars = hl.map(([h, l], i) => ({ t: BASE + i * SEC, o: (h + l) / 2, h, l, c: (h + l) / 2 }));
  const s = buildEngine22ScannerShadowV1({ bars, evaluationTimeMs: endMs(bars), degree: "submicro" });
  assert.deepEqual(s.pivots.map(p => p.type[0] + p.price), ["H7069", "L6970.75", "H7030"]);
  assert.ok(legsOk(s.pivots));
  for (const c of s.validCounts) assert.ok(legsOk(c.anchors), c.id);
  assert.ok(!s.validCounts.some(c => c.pattern === "EXPANDED_FLAT"));
});

test("B1: enumerateCounts guard rejects a wrong-way leg instead of counting it", () => {
  const r = enumerateCounts({ pivots: pv([["HIGH", 7069], ["LOW", 6998], ["HIGH", 6987], ["LOW", 6970.75], ["HIGH", 7030]]) });
  assert.equal(r.validCounts.length, 0);
  // Every candidate that contains the inverted leg L6998 -> H6987 is stopped by the guard.
  const withInverted = r.rejectedCounts.filter(c => c.anchors.some(a => a.price === 6987) && c.anchors.some(a => a.price === 6998));
  assert.ok(withInverted.length >= 4);
  assert.ok(withInverted.every(c => c.rule === "LEG_WRONG_DIRECTION"));
});

test("B1 property: random walks never produce a wrong-way pivot leg or a valid count on one", () => {
  for (let seed = 1; seed <= 300; seed++) {
    let x = seed;
    const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
    let p = 7000; const bars = [];
    for (let i = 0; i < 300; i++) {
      const o = p; p += (rnd() - 0.5) * 12 + (rnd() < 0.05 ? (rnd() - 0.5) * 60 : 0);
      const h = tick(Math.max(o, p) + rnd() * 4), l = tick(Math.min(o, p) - rnd() * 4);
      bars.push({ t: BASE + i * SEC, o: tick(o), h: Math.max(h, tick(o), tick(p)), l: Math.min(l, tick(o), tick(p)), c: tick(p) });
    }
    const now = endMs(bars);
    for (const minSwingPts of [0, 10]) {
      const r = findWickPivots({ bars, evaluationTimeMs: now, rule: { type: "BARS", left: 3, right: 3, minSwingPts } });
      assert.ok(legsOk(r.pivots), `seed ${seed} minSwing ${minSwingPts}`);
      const s = buildEngine22ScannerShadowV1({ bars, evaluationTimeMs: now, pivotRule: { minSwingPts } });
      for (const c of s.validCounts || []) assert.ok(legsOk(c.anchors), `seed ${seed} ${c.id}`);
    }
  }
});

test("S1: diagonal W4 beyond the W2 end is rejected; diagonal invalidation is the W2 end", () => {
  const broken = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 150], ["LOW", 120], ["HIGH", 170], ["LOW", 110]]) });
  assert.equal(broken.rejectedCounts.find(c => c.pattern === "DIAGONAL").rule, "DIAGONAL_W4_BEYOND_W2_END");
  assert.ok(!broken.validCounts.some(c => c.pattern === "DIAGONAL"));
  const ok = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 150], ["LOW", 120], ["HIGH", 170], ["LOW", 130]]) });
  const d = ok.validCounts.find(c => c.pattern === "DIAGONAL");
  assert.deepEqual([d.invalidation.price, d.invalidation.side, d.invalidation.rule], [120, "BELOW", "DIAGONAL_W4_BEYOND_W2_END"]);
  const touch = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 150], ["LOW", 120], ["HIGH", 170], ["LOW", 120]]) });
  assert.ok(touch.validCounts.some(c => c.pattern === "DIAGONAL")); // exact touch of W2 end allowed
});

test("S2: exact touch allowed, trading through breaks (W2/origin, W4/W1 end, live bars)", () => {
  // W2 exactly at W1 origin: valid; one tick through: rejected.
  assert.ok(enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 150], ["LOW", 100]]) }).validCounts.some(c => c.pattern === "IMPULSE_PARTIAL_2"));
  assert.equal(enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 150], ["LOW", 99.75]]) })
    .rejectedCounts.find(c => c.pattern === "IMPULSE_PARTIAL_2").rule, "W2_BEYOND_W1_ORIGIN");
  // Down mirror.
  assert.ok(enumerateCounts({ pivots: pv([["HIGH", 200], ["LOW", 150], ["HIGH", 200]]) }).validCounts.some(c => c.pattern === "IMPULSE_PARTIAL_2"));
  // W4 pivot exactly at W1 end: impulse valid (not overlap), diagonal not used.
  const w4touch = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 150], ["LOW", 120], ["HIGH", 200], ["LOW", 150]]) });
  assert.ok(w4touch.validCounts.some(c => c.pattern === "IMPULSE"));
  assert.equal(w4touch.rejectedCounts.find(c => c.pattern === "DIAGONAL").rule, "DIAGONAL_REQUIRES_OVERLAP");
  const w4thru = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 150], ["LOW", 120], ["HIGH", 200], ["LOW", 149.75]]) });
  assert.equal(w4thru.rejectedCounts.find(c => c.pattern === "IMPULSE").rule, "W4_OVERLAPS_W1");
  // Live bar after the 1-2-3: touching W1 end keeps it; trading through breaks it. Same as the pivot case.
  const p123 = pv([["LOW", 100], ["HIGH", 150], ["LOW", 120], ["HIGH", 200]]);
  assert.ok(enumerateCounts({ pivots: p123, afterLastPivot: { high: 200, low: 150 } }).validCounts.some(c => c.pattern === "IMPULSE_PARTIAL_3"));
  assert.equal(enumerateCounts({ pivots: p123, afterLastPivot: { high: 200, low: 149.75 } })
    .rejectedCounts.find(c => c.pattern === "IMPULSE_PARTIAL_3").rule, "PRICE_BROKE_INVALIDATION");
  // Live bar vs W1 origin for the owner expanded flat.
  const own = pv([["LOW", 7005.25], ["HIGH", 7340.50], ["LOW", 7223.50], ["HIGH", 7376.50]]);
  assert.ok(enumerateCounts({ pivots: own, afterLastPivot: { high: 7376.5, low: 7005.25 } }).validCounts.some(c => c.pattern === "EXPANDED_FLAT"));
  assert.ok(!enumerateCounts({ pivots: own, afterLastPivot: { high: 7376.5, low: 7005 } }).validCounts.some(c => c.pattern === "EXPANDED_FLAT"));
});

test("S3: a 60-second gap does not shrink the bar length (no forming bar counted as closed)", () => {
  const bars = Array.from({ length: 20 }, (_, i) => ({ t: BASE + i * SEC, o: 100 + i, h: 101 + i, l: 99 + i, c: 100.5 + i }));
  bars[19] = { ...bars[19], t: bars[18].t + 60 }; // irregular bar
  const now = (bars[19].t + 120) * 1000; // 2 minutes into the last bar
  const r = findWickPivots({ bars, evaluationTimeMs: now });
  assert.equal(r.barSeconds, 300);
  assert.equal(r.closedBarCount, 18); // bar 18 still forming (300 s), bar 19 forming
  const s = buildEngine22ScannerShadowV1({ bars, evaluationTimeMs: now });
  assert.equal(s.barSeconds, 300);
  assert.equal(s.closedBarCount, 18);
});

test("minor: completed five carries W5_EXTENDS as COUNT_CHANGE, reported under its own rule", () => {
  const five = pv([["LOW", 100], ["HIGH", 200], ["LOW", 150], ["HIGH", 300], ["LOW", 250], ["HIGH", 360]]);
  const c = enumerateCounts({ pivots: five }).validCounts.find(x => x.pattern === "IMPULSE" && x.stage === "1-2-3-4-5 complete");
  assert.deepEqual([c.invalidation.rule, c.invalidation.kind, c.invalidation.side], ["W5_EXTENDS", "COUNT_CHANGE", "ABOVE"]);
  const ext = enumerateCounts({ pivots: five, afterLastPivot: { high: 361, low: 340 } })
    .rejectedCounts.find(x => x.pattern === "IMPULSE" && x.stage === "1-2-3-4-5 complete");
  assert.equal(ext.rule, "W5_EXTENDS");
  assert.equal(ext.rulesBroken[0].ruleType, "COUNT_CHANGE");
});

test("minor: zigzag B capped at 99.9% of A; B exactly at A start is not a zigzag", () => {
  const at = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 200], ["LOW", 100.25], ["HIGH", 200]]) });
  assert.equal(at.rejectedCounts.find(c => c.pattern === "ZIGZAG").rule, "ZIGZAG_B_RETRACE_ABOVE_99_9_PCT");
  assert.ok(at.validCounts.some(c => c.pattern === "REGULAR_FLAT"));
  const just = enumerateCounts({ pivots: pv([["LOW", 0.25], ["HIGH", 1000], ["LOW", 500], ["HIGH", 999.5]]) }); // B = 99.9%
  assert.ok(just.validCounts.some(c => c.pattern === "ZIGZAG"));
});

test("minor: W3 tied for shortest is allowed", () => {
  const tie = enumerateCounts({ pivots: pv([["LOW", 100], ["HIGH", 150], ["LOW", 130], ["HIGH", 180], ["LOW", 160], ["HIGH", 230]]) });
  assert.ok(tie.validCounts.some(c => c.pattern === "IMPULSE" && c.stage === "1-2-3-4-5 complete"));
});

test("minor: output carries at most the last 20 pivots", () => {
  const pts = [{ price: 7000 }];
  for (let i = 0; i < 30; i++) pts.push({ price: i % 2 ? 7000 - i : 7100 + i, pivot: i % 2 ? "LOW" : "HIGH" });
  pts.push({ price: 7050 });
  const bars = barsFromSwings(pts, 5);
  const s = buildEngine22ScannerShadowV1({ bars, evaluationTimeMs: endMs(bars), pivotRule: { minSwingPts: 0 } });
  assert.ok(s.pivotCountTotal > 20);
  assert.equal(s.pivots.length, 20);
  assert.equal(s.pivots.at(-1).price, 7000 - 29);
});
