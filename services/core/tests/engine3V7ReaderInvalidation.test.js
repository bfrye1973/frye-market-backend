// Engine 3 v7 readSubmicroCard: a card's own readerInvalidation { price, type, label } is read first with its own side (Engine 22
// owner 12/17 18:30 AZ: Submicro A DOWN is wrong on a 10m close ABOVE the A start). Cards without it read exactly as before.
// Synthetic card and bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";

const NOW = Date.parse("2026-12-18T03:00:00Z"), PUB = "2026-12-18T01:00:00Z";
const card = extra => ({engine22WaveStrategy: {currentWavelength: {ownerNov29LowerDegree: {schema: "engine22.ownerNov29LowerDegreeResearch.v1",
  submicro: {degree: "submicro", activeWave: "A", direction: "DOWN", stage: "TEST_A_DOWN", publishFromUtc: PUB, publishedAtUtc: PUB,
    levels: [{ratio: 0.236, price: 1235.25}, {ratio: 0.382, price: 1209.5}],
    killRule: {price: 1000, type: "CLOSE_BELOW", ownerRemoved: true, label: "stop line removed"}, ...extra}}}}});
const bar = (iso, close) => ({startMs: Date.parse(iso) - 600000, closeTimeMs: Date.parse(iso), close});
const line = {price: 1276.75, type: "CLOSE_ABOVE", timeframe: "10m", label: "WRONG IF a 10m close above 1276.75"};

test("readerInvalidation CLOSE_ABOVE is the invalidation of a DOWN card; a close above cancels, a close below it does not", () => {
  const r = readSubmicroCard({...card({readerInvalidation: line}), now: NOW, bars10m: [bar("2026-12-18T01:30:00Z", 1250)]});
  assert.deepEqual([r.read, r.invalidation.price, r.invalidation.when, r.invalidation.label, r.expectation.state], [true, 1276.75, "CLOSE_ABOVE", line.label, "ACTIVE"]);
  assert.match(r.text, /invalid on a 10m close above 1276\.75/);
  const b = readSubmicroCard({...card({readerInvalidation: line}), now: NOW, bars10m: [bar("2026-12-18T01:30:00Z", 1277)]});
  assert.deepEqual([b.expectation.state, b.expectation.reason], ["CANCELLED", "INVALIDATION_BROKEN_10M_CLOSE"]);
});

test("without readerInvalidation (or with a malformed one) the card reads as before: kill line, close below", () => {
  for (const extra of [{}, {readerInvalidation: {price: 1276.75, type: "SIDEWAYS"}}, {readerInvalidation: {type: "CLOSE_ABOVE"}}]) {
    const r = readSubmicroCard({...card(extra), now: NOW, bars10m: []});
    assert.deepEqual([r.invalidation.price, r.invalidation.when], [1000, "CLOSE_BELOW"]);
  }
});
