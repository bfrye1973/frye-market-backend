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
    note: "As W2: may not go beyond W1 origin" });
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
