// Engine 22 owner 12/16 ~14:30 AZ: "tell the recorder to close wave 3 at 7056 can create fibs for wave 4 update is asap"; 15:05 AZ: "7058.50".
// Submicro (3) end CANDIDATE 7058.50 ESH7 -> (4) DOWN six boxes, hard limit = the (1) top. Live anchors file (stored ESZ6 = ESH7 - 63.75);
// synthetic 10m bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, SUBMICRO_W3_CLOSE_1216_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {cardHealthV1} from "../logic/engine22/health/cardHealthV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_W3_CLOSE_1216_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});

test("anchors file loads clean; decision carries the owner's words and time", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual([dec.ownerQuote, dec.ownerQuoteAz], ["7058.50", "2026-12-16 15:05"]);
  assert.deepEqual([dec.ownerQuoteEarlier, dec.ownerQuoteEarlierAz], ["tell the recorder to close wave 3 at 7056 can create fibs for wave 4 update is asap", "2026-12-16 14:30"]);
  const a = A.document.anchors.find(x => x.cardRole === "submicro.o1216.w3.high");
  assert.deepEqual([a.price, a.ownerPrice, a.ownerPriceContract, a.price + K, a.feedPrice + K, a.waveEndStatus], [6994.75, 7058.5, "ESH7", 7058.5, 7058.5, "CANDIDATE"]);
  assert.deepEqual([a.ownerQuote, a.ownerQuoteAz], ["7058.50", "2026-12-16 15:05"]);
  assert.equal(a.publishFromUtc, dec.effectiveFromUtc);
});

test("before the decision: the (3) UP card, unchanged", () => {
  const b = build(T - 60000).submicro;
  assert.deepEqual([b.activeWave, b.direction, b.stage], ["W3", "UP", "W3_UP_DEVELOPING"]);
  assert.equal(b.submicroW3Close1216, undefined);
});

test("after: Submicro (4) DOWN, six boxes from the shared ladder; hard limit = (1) top, sixth box capped there", () => {
  const r = build(T + 60000).submicro;
  assert.deepEqual([r.degree, r.activeWave, r.direction, r.stage], ["submicro", "W4", "DOWN", "W4_DOWN_DEVELOPING"]);
  assert.deepEqual([r.w3High.price + K, r.w3End.status, r.w3End.feedValue.price + K, r.w3.length], [7058.5, "CANDIDATE", 7058.5, 109.75]);
  // same numbers as the one shared function (P3 card consistency)
  const shared = retraceSixBoxLevelsV1({impulseStart: 6885, impulseEnd: 6994.75, hardLimit: 6954, levelType: "W4_RETRACEMENT_OF_W3"});
  assert.deepEqual(r.levels.map(l => [l.ratio, l.price]), shared.map(l => [l.ratio, l.price]));
  assert.deepEqual(r.levels.map(l => l.price + K), [7032.5, 7016.5, 7003.75, 6990.75, 6972.25, 7017.75]);
  assert.deepEqual(r.levels.map(l => l.ratio), [0.236, 0.382, 0.5, 0.618, 0.786, 0.371]);
  assert.equal(r.levels.length, 6);
  const hl = r.levels[5];
  assert.deepEqual([hl.isHardLimit, hl.displayOnly, hl.cappedAtHardLimit, hl.uncappedPrice + K], [true, true, true, 6948.75]);
  // boxes below the (1) top are display only (count break zone); 0.236 is the only live box
  assert.deepEqual(r.levels.map(l => l.displayOnly === true), [false, true, true, true, true, true]);
  assert.ok(r.levels.slice(1, 5).every(l => l.countBreakZone === true));
  assert.deepEqual([r.hardLimit.price + K, r.hardLimit.type, r.invalidation.price + K], [7017.75, "CLOSE_BELOW", 7017.75]);
  assert.equal(r.parentMustHold.price + K, 6922.25);
  assert.equal(r.killRule.ownerRemoved, true); // stop line unchanged (OFF)
  // NEXT = (5) UP, display only, no invented numbers
  assert.deepEqual([r.next.rows.length, r.next.rows[0].wave, r.next.rows[0].direction, r.next.rows[0].levels.length], [1, "W5", "UP", 0]);
  assert.deepEqual([r.publishFromUtc, r.publishedAtUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc]);
  assert.ok(r.levels.every(l => l.ratio <= 1.618));
  assert.equal(cardHealthV1(r).state === "DEAD", false);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(r)));
});

test("other degrees unchanged by the decision", () => {
  const b = build(T - 60000), r = build(T + 60000);
  for (const d of ["micro", "minor", "minute"]) assert.deepEqual(r[d], b[d], d);
});

test("touch layer: a 10m low reaching a box = TOUCHED; a wick below the (1) top is not a kill; a 10m close below it = count dead", () => {
  const r = build(T + 60000), now = T + 4 * 3600000;
  const bar = (iso, h, l, c) => ({time: Date.parse(iso) / 1000, open: c, high: h, low: l, close: c});
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {schema: r.schema, submicro: structuredClone(r.submicro)}},
    bars10m: bars, evaluationTimeMs: now, currentPrice: 1}).ownerNov29LowerDegree.submicro;
  // ESZ6 frame (synthetic): low 6960 reaches 0.236 (6968.75) only; wick 6950 below the (1) top 6954 but close 6958 above it
  const a = run([bar("2026-12-16T22:30:00Z", 6975, 6960, 6970), bar("2026-12-16T22:40:00Z", 6965, 6950, 6958)]);
  assert.equal(a.levels[0].status, "TOUCHED");
  assert.equal(a.w4LowSoFar.price, 6950);
  assert.equal(a.countDead, undefined);
  const d = run([bar("2026-12-16T22:30:00Z", 6960, 6945, 6950)]);
  assert.equal(d.countDead.reason, "SUBMICRO_W4_CLOSE_BELOW_W1_TOP");
  assert.equal(d.status, "COUNT_DEAD");
});
