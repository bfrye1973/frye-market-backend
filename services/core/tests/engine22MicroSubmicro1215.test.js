// Engine 22 owner 12/15 14:59 AZ: Submicro = bot count (A 7126.00 -> 6984.50, B 7022.75, C down; ESH7) and Micro = drop running.
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars (made-up prices) for the touch layer. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, SUBMICRO_C_1215_STAGE, MICRO_DOWN_1215_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {cardIsLiveV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), T = Date.parse("2026-12-15T21:59:00Z"), K = 63.75;
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});

test("cards from the decision time: Submicro C down six boxes (ESH7 6935.25 .. 6793.75), wrong above B; Micro drop running; stop line off", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.notEqual(build(T - 60000).submicro.stage, SUBMICRO_C_1215_STAGE);
  const r = build(T + 60000), s = r.submicro, m = r.micro;
  assert.deepEqual([s.stage, m.stage], [SUBMICRO_C_1215_STAGE, MICRO_DOWN_1215_STAGE]);
  assert.deepEqual(s.levels.map(l => l.price + K), [6935.25, 6911.5, 6881.25, 6842.75, 6827.25, 6793.75]);
  assert.equal(s.invalidation.price + K, 7022.75);
  assert.equal(m.lowSoFar.price + K, 6957.5);
  assert.deepEqual([s.killRule.ownerRemoved, m.killRule.ownerRemoved, cardIsLiveV1(s), cardIsLiveV1(m)], [true, true, true, true]);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify({s, m})));
});

test("touch layer: a lower low updates the C low and touches boxes; a 10m close above B voids the Submicro count", () => {
  const r = build(T + 60000), now = T + 3 * 3600000;
  const bar = (min, l, c) => ({time: (T + min * 60000) / 1000, open: c, high: c + 2, low: l, close: c});
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {micro: structuredClone(r.micro), submicro: structuredClone(r.submicro)}},
    bars10m: bars, evaluationTimeMs: now, currentPrice: bars.at(-1).close}).ownerNov29LowerDegree;
  const a = run([bar(10, 6880, 6885)]); // ESZ6 frame: 6880 = ESH7 6943.75, below the 0.618 box (6871.50 ESZ6)? no: above it
  assert.equal(a.submicro.cLowSoFar.price, 6880);
  assert.equal(a.micro.lowSoFar.price, 6880);
  const b = run([bar(10, 6866, 6870)]); // reaches the 0.618 box 6871.50 (ESZ6)
  assert.equal(b.submicro.levels[0].status, "TOUCHED");
  const c = run([bar(10, 6950, 6962)]); // close above B 6959.00 (ESZ6)
  assert.equal(c.submicro.status, "COUNT_VOID");
});

test("owner 16:08: Submicro = his blue (A) 7196.75 -> 7038.75, (B) 7126.00, (C) END 6957.50; six C boxes; wrong below 6957.50", async () => {
  const {SUBMICRO_ABC_END_1215B_STAGE} = await import("../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js");
  const T2 = Date.parse("2026-12-15T23:08:00Z");
  assert.equal(build(T2 - 60000).submicro.stage, SUBMICRO_C_1215_STAGE);
  const s = build(T2 + 60000).submicro;
  assert.equal(s.stage, SUBMICRO_ABC_END_1215B_STAGE);
  assert.deepEqual(s.levels.map(l => [l.price + K, l.status]), [[7028.25, "TOUCHED"], [7001.75, "TOUCHED"], [6968, "TOUCHED"], [6925, "WATCH"], [6907.75, "WATCH"], [6870.25, "WATCH"]]);
  assert.deepEqual([s.waveEnd.price + K, s.invalidation.price + K, s.killRule.ownerRemoved, cardIsLiveV1(s)], [6957.5, 6957.5, true, true]);
  const now = T2 + 3600000, bar = (min, l, c) => ({time: (T2 + min * 60000) / 1000, open: c, high: c + 2, low: l, close: c});
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {submicro: structuredClone(s)}}, bars10m: bars, evaluationTimeMs: now, currentPrice: 1}).ownerNov29LowerDegree.submicro;
  assert.equal(run([bar(10, 6895, 6900)]).status, "SUBMICRO_C_END_CANDIDATE");
  const v = run([bar(10, 6858.5, 6890)]); // overnight low (ESZ6 6858.50 = ESH7 6922.25)
  assert.equal(v.status, "COUNT_VOID");
  assert.deepEqual(v.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH"]);
  assert.deepEqual([v.levels[0].touchEvidenceAvailable, v.levels[3].touchEvidenceType], [true, "ES_10M_COMPLETED_OHLC"]);
});
