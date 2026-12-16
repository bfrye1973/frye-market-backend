// Engine 22 owner 12/16 08:25 AZ: Primary 4 END CANDIDATE 6922.25 (ESH7); Intermediate / Minor / Minute up from it, Submicro first leg.
// Live anchors file (stored ESZ6 = ESH7 - 63.75 on the lower-degree cards); synthetic 10m bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, P4_END_1216_STAGES} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {buildOwnerWaveRoadmapV1} from "../logic/engine22/wave/buildOwnerWaveRoadmapV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {cardHealthV1} from "../logic/engine22/health/cardHealthV1.js";

const A = loadOwnerAnchors(), T = Date.parse("2026-12-16T15:25:00Z"), K = 63.75;
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});

test("roadmap: Primary 4 end candidate 6922.25 (point in time), Intermediate origin 6922.25, boxes of 7968.75 -> 6922.25", () => {
  const before = buildOwnerWaveRoadmapV1({evaluationTimeMs: T - 60000}), r = buildOwnerWaveRoadmapV1({evaluationTimeMs: T + 60000});
  assert.equal(before.primary.ownerMarkedW4Low.price, 6899);
  assert.deepEqual([r.primary.ownerMarkedW4Low.price, r.primary.ownerMarkedW4Low.status, r.primary.w4Abc.fullerCBox.price], [6922.25, "END_CANDIDATE", 6881.25]);
  assert.equal(r.intermediate.originLowCandidate.price, 6922.25);
  assert.deepEqual(r.intermediate.levels.map(l => l.price), [7169.25, 7322, 7445.5, 7569, 7744.75, 7968.75]);
  assert.equal(r.primary.stage, before.primary.stage);
});

test("cards: Minor / Minute up candidates, Submicro leg-1 pullback, six boxes, ALIVE; Micro unchanged", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  const b = build(T - 60000), r = build(T + 60000);
  assert.notEqual(b.minute.stage, P4_END_1216_STAGES.minute);
  assert.deepEqual(r.minor.levels.map(l => l.price + K), [7059, 7143.75, 7212.25, 7280.5, 7378, 7502]);
  assert.deepEqual(r.minute.levels.map(l => l.price + K), [6987, 7027, 7059.5, 7092, 7138, 7196.75]);
  assert.deepEqual(r.submicro.levels.map(l => l.price + K), [6995.25, 6981.25, 6970, 6958.75, 6942.75, 6922.25]);
  assert.equal(r.micro.stage, b.micro.stage);
  assert.deepEqual([r.submicro.activeWave, r.submicro.direction, r.submicro.w1.length], ["W2", "DOWN", 95.5]); // shared reader shape
  for (const d of ["minor", "minute", "submicro"]) {
    assert.equal(r[d].invalidation.price + K, 6922.25);
    assert.equal(r[d].killRule.ownerRemoved, true);
    assert.equal(cardHealthV1(r[d]).state, "ALIVE", d);
    assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(r[d])));
  }
});

test("touch layer: highs touch Minor/Minute boxes, lows after the leg-1 high touch Submicro boxes; close below 6922.25 = dead", () => {
  const r = build(T + 60000), now = T + 3600000;
  const bar = (iso, h, l, c) => ({time: Date.parse(iso) / 1000, open: c, high: h, low: l, close: c});
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {minor: structuredClone(r.minor), minute: structuredClone(r.minute), submicro: structuredClone(r.submicro)}},
    bars10m: bars, evaluationTimeMs: now, currentPrice: 1}).ownerNov29LowerDegree;
  const a = run([bar("2026-12-16T09:30:00Z", 6954, 6930, 6950), bar("2026-12-16T15:10:00Z", 6935, 6900, 6915)]); // ESZ6 frame
  assert.deepEqual(a.minute.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.deepEqual(a.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.equal(a.minute.countDead, undefined);
  const d = run([bar("2026-12-16T15:30:00Z", 6870, 6850, 6852)]);
  assert.equal(d.minute.status, "COUNT_DEAD");
  assert.equal(cardHealthV1(d.minute).state, "DEAD");
});
