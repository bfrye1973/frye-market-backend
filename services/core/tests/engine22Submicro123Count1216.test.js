// Engine 22 owner 12/16 ~12:20 AZ: Submicro (1)-(2)-(3) UP count straight from the Primary 4 end candidate, with the W3 UP fibs.
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, SUBMICRO_123_1216_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, P4_END_1216_STAGES} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {cardHealthV1} from "../logic/engine22/health/cardHealthV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_123_1216_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});

test("anchors file loads clean; old 12/15 Submicro anchors are superseded at the decision time", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  const old = A.document.anchors.filter(a => /^submicro-(o1215|s1215)-/.test(a.id));
  assert.equal(old.length, 7);
  for (const a of old) assert.deepEqual([a.status, a.supersededFromUtc], ["SUPERSEDED", dec.effectiveFromUtc], a.id);
  assert.ok(A.cardAnchorsAt(T - 60000)["submicro.o1215.a.start"]);
  assert.equal(A.cardAnchorsAt(T + 60000)["submicro.o1215.a.start"], undefined);
});

test("before the decision: the bot-read first-leg Submicro, byte for byte the earlier view", () => {
  const b = build(T - 60000);
  assert.equal(b.submicro.stage, P4_END_1216_STAGES.submicro);
});

test("after: Submicro (1)-(2)-(3) W3 UP card; fibs from the engine's own math match the owner numbers (ESH7 = stored + 63.75)", () => {
  const r = build(T + 60000).submicro;
  assert.deepEqual([r.degree, r.activeWave, r.direction, r.stage, r.w1.length], ["submicro", "W3", "UP", "W3_UP_DEVELOPING", 95.5]);
  assert.deepEqual([r.w1.low.price, r.w1.high.price, r.w2Low.price], [6858.5, 6954, 6885]);
  assert.deepEqual(r.levels.map(l => l.price + K), [6985.25, 6996.5, 7007.75, 7044.25, 7070.25, 7103.25]);
  assert.deepEqual(r.retracementLevels.map(l => l.price + K), [6995.25, 6981.25, 6970, 6958.75, 6942.75]);
  assert.deepEqual(r.levels.map(l => l.ratio), [0.382, 0.5, 0.618, 1, 1.272, 1.618]);
  // owner 12/16 12:41 AZ (E7.7): six boxes max, Submicro cap 1.618 (2.0 dropped); publish time = the decision time
  assert.ok(r.levels.length <= 6 && r.retracementLevels.length <= 6);
  assert.ok([...r.levels, ...r.retracementLevels].every(l => l.ratio <= 1.618));
  assert.deepEqual([r.publishFromUtc, r.publishedAtUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc]);
  assert.equal(r.levels[0].levelType, "W3_UP_EXTENSION_PROVISIONAL");
  assert.equal(r.retracementLevels[0].levelType, "W2_RETRACEMENT_LOCKED");
  assert.deepEqual(r.waves.map(w => [w.mark, w.status]), [["(1)", "COMPLETE"], ["(2)", "COMPLETE"], ["(3)", "DEVELOPING"]]);
  // kill / must-hold semantics: wrong = 10m close below the (2) low; Micro (C) end 6858.50 stays; stop line stays OFF
  assert.equal(r.invalidation.price, 6885);
  assert.equal(r.parentMustHold.price, 6858.5);
  assert.equal(r.killRule.price, 6858.5);
  assert.equal(r.killRule.ownerRemoved, true);
  assert.equal(cardHealthV1(r).state, "ALIVE");
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(r)));
});

test("other cards unchanged by the decision (Micro, Minor, Minute)", () => {
  const b = build(T - 60000), r = build(T + 60000);
  for (const d of ["micro", "minor", "minute"]) assert.deepEqual(r[d], b[d], d);
});

test("touch layer: boxes reached by completed 10m bars turn TOUCHED; a 10m close below the (2) low = count dead; a wick alone is not", () => {
  const r = build(T + 60000), now = T + 4 * 3600000;
  const bar = (iso, h, l, c) => ({time: Date.parse(iso) / 1000, open: c, high: h, low: l, close: c});
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {schema: r.schema, submicro: structuredClone(r.submicro)}},
    bars10m: bars, evaluationTimeMs: now, currentPrice: 1}).ownerNov29LowerDegree.submicro;
  const up = bar("2026-12-16T21:10:00Z", 6935, 6925, 6930); // ESZ6 frame: high 6935 reaches extension 0.382 6921.50 and 0.5 6932.75
  const a = run([up]);
  assert.deepEqual(a.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.equal(a.retracementLevels.length, 5);
  assert.equal(a.countDead, undefined);
  const wick = run([up, bar("2026-12-16T21:20:00Z", 6900, 6870, 6890)]); // low 6870 below 6885, close 6890 above
  assert.equal(wick.countDead, undefined);
  assert.equal(wick.status, "SUBMICRO_3_UP_DEVELOPING");
  const dead = run([up, bar("2026-12-16T21:20:00Z", 6900, 6870, 6880)]); // close 6880 below the (2) low 6885
  assert.equal(dead.status, "COUNT_DEAD");
  assert.equal(dead.countDead.line, 6885);
  assert.equal(cardHealthV1(dead).state, "DEAD");
});
