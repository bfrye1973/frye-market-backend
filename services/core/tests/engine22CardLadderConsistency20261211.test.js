// Engine 22: card consistency (owner 2026-12-11 07:08 AZ "tell your agents when updating cards to be consistent. why did he only leave 3
// fib extensions. he needs to leave 6 fib extensions like the rest of them"; WAVE_RULES P3). Every live retracement card publishes the
// full standard ladder from the one shared function (retraceStandardLevelsV1): 0.236 / 0.382 / 0.5 / 0.618 / 0.786 + the 1.0 = hard limit.
// Fails if any card builder hand-picks a subset. The only exception is what the P14 C retest card published 13:05Z-14:08Z on 12/11 (kept
// for Replay, point in time). Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {buildOwnerNov29LowerDegreeResearchV1, LADDER_CONSISTENCY_1211_UTC, P14_ABC_FROM_UTC} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const ms = s => Date.parse(s), T = 600000;
const STANDARD = [0.236, 0.382, 0.5, 0.618, 0.786];
const FIX = ms(LADDER_CONSISTENCY_1211_UTC), P14 = ms(P14_ABC_FROM_UTC);
const cardsAt = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t});
const flAt = t => waveReadFibLevelsV1({ownerNov29LowerDegree: cardsAt(t)});

test("every live retracement card (every degree, every recount since the 12/03 owner standard) publishes the 6 standard rows", () => {
  const exceptions = [], checked = new Set();
  for (let t = ms("2026-12-03T23:30:00Z"); t <= ms("2026-12-12T06:00:00Z"); t += 30 * 60000) {
    const fl = flAt(t);
    for (const [degree, card] of Object.entries(fl)) {
      if (!card || typeof card !== "object" || card.live === false || !card.retraceStandard) continue;
      checked.add(`${degree}|${card.stage}`);
      const ratios = (card.levels ?? []).map(l => l.ratio);
      const full = STANDARD.every(r => ratios.includes(r)) && typeof card.hardLimit?.price === "number";
      if (!full) exceptions.push([new Date(t).toISOString(), degree, card.stage, ratios.join("/")]);
    }
  }
  // Every retracement card era was looked at (W2 / W4 / Subminute / P14 C retest ...).
  assert.ok(checked.size >= 6, [...checked].join(", "));
  assert.ok(checked.has("submicro|P14_ABC_C_RETEST_IN_PROGRESS"));
  // The only short card: the P14 C retest as published 13:05Z-14:08Z on 12/11 (point in time; fixed from the owner's 07:08 AZ message).
  assert.ok(exceptions.length > 0);
  for (const [at, degree, stage, ratios] of exceptions) {
    assert.deepEqual([degree, stage, ratios], ["submicro", "P14_ABC_C_RETEST_IN_PROGRESS", "0.5/0.618/0.786"], at);
    assert.ok(ms(at) >= P14 && ms(at) < FIX, at);
  }
});

test("P14 C retest card from 14:08Z: full ladder of A 6990.50 -> B 7083.25 (92.75) + 1.0 = A (must hold)", () => {
  assert.equal(LADDER_CONSISTENCY_1211_UTC, "2026-12-11T14:08:00Z");
  const s = cardsAt(FIX).submicro;
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price, l.levelType]), [[0.236, 7061.25, "P14_C_RETEST_OF_A_TO_B"], [0.382, 7047.75, "P14_C_RETEST_OF_A_TO_B"],
    [0.5, 7037, "P14_C_RETEST_OF_A_TO_B"], [0.618, 7026, "P14_C_RETEST_OF_A_TO_B"], [0.786, 7010.25, "P14_C_RETEST_OF_A_TO_B"]]);
  assert.deepEqual([s.hardLimit.price, s.retraceStandard.ratios], [6990.5, STANDARD]);
  assert.equal(s.levelsLabel, "C RETEST LEVELS (retrace of A 6990.50 -> B 7083.25, 92.75): 0.236 7061.25 / 0.382 7047.75 / 0.5 7037.00 / 0.618 7026.00 / 0.786 7010.25; MUST HOLD A 6990.50");
  // Same layout as the other live retracement card (Minute (ii) retrace): 5 standard rows + hard limit.
  const f = flAt(FIX);
  assert.deepEqual([f.submicro.levels.length, f.minute.levels.length, typeof f.submicro.hardLimit.price, typeof f.minute.hardLimit.price], [5, 5, "number", "number"]);
  // Before 14:08Z: what was published (3 rows).
  assert.deepEqual(cardsAt(FIX - 60000).submicro.levels.map(l => l.ratio), [0.5, 0.618, 0.786]);
});

// Synthetic tape from the B bar close: chop low 7065 (above 0.236) / close 7070.
const tape = until => { const out = []; for (let t = ms("2026-12-11T12:00:00Z"); t < until; t += T) out.push({time: t / 1000, open: 7070, high: 7078, low: 7065, close: 7070}); return out; };
const view = t => { const b = tape(t).filter(x => x.time * 1000 + T <= t);
  return applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7070, ownerNov29LowerDegree: cardsAt(t)}, currentPrice: 7070, bars10m: b, evaluationTimeMs: t, storePath: null}); };

test("Engine 3 / 4 shared reader: gains the 0.236 / 0.382 rows; next level 7037.00 -> 7061.25; side, expectation and invalidation unchanged", () => {
  const rd = t => readSubmicroCard({engine22WaveStrategy: {currentWavelength: view(t)}, now: t, r6: true, bars10m: []});
  const before = rd(FIX - 60000), after = rd(FIX);
  assert.deepEqual(before.levels.map(l => l.price), [7037, 7026, 7010.25]);
  assert.deepEqual(after.levels.map(l => [l.ratio, l.price, l.touched]), [[0.236, 7061.25, false], [0.382, 7047.75, false], [0.5, 7037, false], [0.618, 7026, false], [0.786, 7010.25, false]]);
  assert.deepEqual([before.nextLevel.price, after.nextLevel.price], [7037, 7061.25]);
  for (const k of ["wave", "direction", "corrective", "status", "expectedSide", "invalidation", "expectation", "expectedNext"]) assert.deepEqual(after[k], before[k], k);
  assert.match(after.text, /levels 0\.236 7061\.25 next \/ 0\.382 7047\.75 \/ 0\.5 7037\.00/);
});

test("Engine 6 permission byte-identical across the 14:08Z card-consistency switch", () => {
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  const v = view(FIX), b = view(FIX - 60000);
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
});
