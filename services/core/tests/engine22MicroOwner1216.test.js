// Engine 22 owner 12/16 06:17 AZ: Micro = his red (0) 7196.75 -> (A) 7038.75, (B) 7126.00, (C) END 6922.25 (ESH7). Live anchors file
// (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars (made-up prices) for the touch layer. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, MICRO_ABC_END_1216_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {cardIsLiveV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), T = Date.parse("2026-12-16T13:17:00Z"), K = 63.75;
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});

test("owner 06:17: Micro red (A)-(B)-(C), six C boxes, four green, wrong below 6922.25; Submicro unchanged", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.notEqual(build(T - 60000).micro.stage, MICRO_ABC_END_1216_STAGE);
  const r = build(T + 60000), m = r.micro;
  assert.equal(m.stage, MICRO_ABC_END_1216_STAGE);
  assert.deepEqual(m.levels.map(l => [l.price + K, l.status]), [[7028.25, "TOUCHED"], [7001.75, "TOUCHED"], [6968, "TOUCHED"], [6925, "TOUCHED"], [6907.75, "WATCH"], [6870.25, "WATCH"]]);
  assert.ok(m.levels.filter(l => l.status === "TOUCHED").every(l => l.touchEvidenceAvailable === true));
  assert.deepEqual([m.waveEnd.price + K, m.invalidation.price + K, m.killRule.ownerRemoved, cardIsLiveV1(m)], [6922.25, 6922.25, true, true]);
  assert.equal(r.submicro.stage, build(T - 60000).submicro.stage);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(m)));
  const now = T + 3600000, bar = (min, l, c) => ({time: (T + min * 60000) / 1000, open: c, high: c + 2, low: l, close: c});
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {micro: structuredClone(m)}}, bars10m: bars, evaluationTimeMs: now, currentPrice: 1}).ownerNov29LowerDegree.micro;
  assert.equal(run([bar(10, 6930, 6940)]).status, "MICRO_C_END_CANDIDATE");
  const v = run([bar(10, 6843, 6850)]); // ESZ6 6843 reaches the 1.382 box (6844.00), close below the end 6858.50
  assert.equal(v.status, "COUNT_VOID");
  assert.equal(v.levels[4].status, "TOUCHED");
});
