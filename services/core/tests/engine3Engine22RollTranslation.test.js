// Engine 3 shared Engine 22 reader: contract-roll translation (owner Dec 14 2026). A Submicro card that Engine 22 marks
// TRANSLATED (owner-approved coefficient, into the bar contract) is read on Engine 22's displayPrice / displayScalars;
// anything else still fails closed. Synthetic card only (made-up prices, no market data).
import test from "node:test";
import assert from "node:assert/strict";
import { readSubmicroCard, translateRolledCard } from "../logic/engine3/v7/sourceEngine22.js";

const COEF = 50;
const roll = (over = {}) => ({ schema: "engine22.contractRoll.v1", status: "TRANSLATED", fromContract: "ESZ0", toContract: "ESH1",
  barContract: "ESH1", anchorContract: "ESZ0", coefficient: COEF, coefficientStatus: "OWNER_APPROVED",
  displayScalars: { structuralReference: 1000 + COEF }, ...over });
const p = (x) => ({ price: x, displayPrice: x + COEF });

function card({ withRoll = true, rollOver = {}, dropDisplay = false } = {}) {
  const levels = [[0.618, 1100], [1, 1080], [1.618, 1050]].map(([ratio, price]) => ({ key: `c.${ratio}`, ratio, ...p(price), status: "UNTOUCHED" }));
  if (dropDisplay) delete levels[1].displayPrice;
  const submicro = { degree: "submicro", activeWave: "C", direction: "DOWN", publishFromUtc: "2030-01-02T10:00:00Z",
    levels, hardLimit: { ...p(1000), label: "HARD LIMIT 1000.00" }, structuralReference: 1000,
    abc: { a: { ...p(1120), from: p(1150) } }, ...(withRoll ? { contractRoll: roll(rollOver) } : {}) };
  return { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro } } };
}
const now = Date.parse("2030-01-02T12:00:00Z");

test("translated, owner-approved card is read on the display prices", () => {
  const r = readSubmicroCard({ engine22WaveStrategy: card(), now, bars10m: [] });
  assert.equal(r.read, true);
  assert.deepEqual(r.levels.map((l) => l.price), [1150, 1130, 1100]);
  assert.equal(r.invalidation.price, 1050);
  assert.equal(r.contractRoll.translated, true);
  assert.equal(r.contractRoll.coefficient, COEF);
  assert.match(r.invalidation.label, /label in ESZ0 prices; read here in ESH1/);
  assert.equal(r.expectedSide, "LONG");
});

test("the kill line is checked on the translated price (a close above the raw line but below the translated one cancels)", () => {
  const bar = (close) => ({ startMs: now - 20 * 60000, closeTimeMs: now - 10 * 60000, close });
  const between = readSubmicroCard({ engine22WaveStrategy: card(), now, bars10m: [bar(1020)] });
  assert.equal(between.expectation.state, "CANCELLED"); // 1020 < 1050 (translated) -> broken
  const above = readSubmicroCard({ engine22WaveStrategy: card(), now, bars10m: [bar(1060)] });
  assert.equal(above.expectation.state, "ACTIVE");
});

test("not translated / not approved / wrong contract / missing displayPrice still fail closed", () => {
  const r1 = readSubmicroCard({ engine22WaveStrategy: card({ rollOver: { status: "PENDING" } }), now });
  assert.equal(r1.reasonIfNot, "ENGINE22_CONTRACT_MISMATCH");
  const r2 = readSubmicroCard({ engine22WaveStrategy: card({ rollOver: { coefficientStatus: "PROPOSED" } }), now });
  assert.equal(r2.reasonIfNot, "ENGINE22_ROLL_NOT_OWNER_APPROVED");
  const r3 = readSubmicroCard({ engine22WaveStrategy: card({ rollOver: { toContract: "ESM1" } }), now });
  assert.equal(r3.reasonIfNot, "ENGINE22_ROLL_CONTRACTS_DO_NOT_MATCH");
  const r4 = readSubmicroCard({ engine22WaveStrategy: card({ dropDisplay: true }), now });
  assert.equal(r4.reasonIfNot, "ENGINE22_ROLL_TRANSLATION_INCOMPLETE");
  const r5 = readSubmicroCard({ engine22WaveStrategy: card({ rollOver: { displayScalars: {} } }), now });
  assert.equal(r5.reasonIfNot, "ENGINE22_ROLL_TRANSLATION_INCOMPLETE");
});

test("a card without a roll reads exactly as before (raw prices)", () => {
  const r = readSubmicroCard({ engine22WaveStrategy: card({ withRoll: false }), now });
  assert.equal(r.read, true);
  assert.equal(r.contractRoll, undefined);
  assert.deepEqual(r.levels.map((l) => l.price), [1100, 1080, 1050]);
});

test("translateRolledCard never mutates the input card", () => {
  const w = card();
  const before = JSON.stringify(w);
  const m = w.currentWavelength.ownerNov29LowerDegree.submicro;
  const t = translateRolledCard({ m, m0: m, roll: m.contractRoll });
  assert.equal(t.ok, true);
  assert.equal(t.m.abc.a.from.price, 1150 + COEF);
  assert.equal(JSON.stringify(w), before);
});
