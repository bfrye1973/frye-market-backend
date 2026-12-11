// Engine 22: card consistency (owner 2026-12-11 07:08 AZ "tell your agents when updating cards to be consistent. why did he only leave 3
// fib extensions. he needs to leave 6 fib extensions like the rest of them"; 07:21 AZ "where are the minute 2 down new fibs too"; WAVE_RULES
// P3). Every live retracement card publishes the ladder from the one shared function: 0.236 / 0.382 / 0.5 / 0.618 / 0.786 and, from
// LADDER_SIX_BOX_1211_UTC, the 1.000 as a sixth visible entry in `levels` ("1.000 — hard limit / must hold" where it equals the hard limit;
// hardLimit kept). Earlier published views unchanged (Replay = LIVE): 5 rows + hardLimit, and the P14 C retest 3-row subset 13:05Z-14:08Z.
// Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {buildOwnerNov29LowerDegreeResearchV1, LADDER_CONSISTENCY_1211_UTC, LADDER_SIX_BOX_1211_UTC, HARD_LIMIT_LEVEL_LABEL, RETRACE_SIX_BOX_RATIOS,
  P14_ABC_FROM_UTC, retraceSixBoxLevelsV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {evaluateCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const ms = s => Date.parse(s), T = 600000;
const STANDARD = [0.236, 0.382, 0.5, 0.618, 0.786];
const FIX = ms(LADDER_CONSISTENCY_1211_UTC), SIX = ms(LADDER_SIX_BOX_1211_UTC), P14 = ms(P14_ABC_FROM_UTC);
const cardsAt = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t});
const flAt = t => waveReadFibLevelsV1({ownerNov29LowerDegree: cardsAt(t)});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-ladder6-"));

test("guard: every live retracement card — 5 standard rows + hardLimit before the switch; from the switch exactly 6 entries in levels", () => {
  assert.equal(LADDER_SIX_BOX_1211_UTC, "2026-12-11T14:50:00Z");
  assert.deepEqual([...RETRACE_SIX_BOX_RATIOS], [...STANDARD, 1]);
  const exceptions = [], checked = new Set(), checkedSix = new Set();
  for (let t = ms("2026-12-03T23:30:00Z"); t <= ms("2026-12-12T06:00:00Z"); t += 10 * 60000) {
    for (const [degree, card] of Object.entries(flAt(t))) {
      if (!card || typeof card !== "object" || card.live === false || !card.retraceStandard) continue;
      const ratios = (card.levels ?? []).map(l => l.ratio);
      const hard = card.hardLimit?.price;
      if (t >= SIX) {
        checkedSix.add(`${degree}|${card.stage}`);
        assert.equal(card.levels.length, 6, `${new Date(t).toISOString()} ${degree}`);
        assert.deepEqual(ratios, [...STANDARD, 1], `${degree}`);
        const one = card.levels[5];
        assert.equal(typeof hard, "number", degree);
        if (one.price === hard) assert.equal(one.displayLabel, HARD_LIMIT_LEVEL_LABEL, degree);
        continue;
      }
      checked.add(`${degree}|${card.stage}`);
      const full = ratios.length === 5 && STANDARD.every(r => ratios.includes(r)) && typeof hard === "number";
      if (!full) exceptions.push([new Date(t).toISOString(), degree, card.stage, ratios.join("/")]);
    }
  }
  assert.ok(checked.size >= 6, [...checked].join(", "));
  // From the switch: both live retracement cards (Submicro P14 C retest + Minute (ii)) carry the six boxes.
  assert.deepEqual([...checkedSix].sort(), ["minute|W2_END_CANDIDATE_P14_A", "submicro|P14_ABC_C_RETEST_IN_PROGRESS"]);
  // The only short card before the switch: the P14 C retest as published 13:05Z-14:08Z (point in time).
  assert.ok(exceptions.length > 0);
  for (const [at, degree, stage, ratios] of exceptions) {
    assert.deepEqual([degree, stage, ratios], ["submicro", "P14_ABC_C_RETEST_IN_PROGRESS", "0.5/0.618/0.786"], at);
    assert.ok(ms(at) >= P14 && ms(at) < FIX, at);
  }
});

test("shared ladder: retraceSixBoxLevelsV1 = the 5 standard rows + 1.000 at the impulse start (hard-limit label only where equal)", () => {
  const six = retraceSixBoxLevelsV1({impulseStart: 6982.5, impulseEnd: 7438.25, hardLimit: 6982.5, levelType: "W2_RETRACEMENT_OF_W1"});
  assert.deepEqual(six.map(l => [l.key, l.ratio, l.price]), [["r236", 0.236, 7330.75], ["r382", 0.382, 7264.25], ["r500", 0.5, 7210.5],
    ["r618", 0.618, 7156.5], ["r786", 0.786, 7080], ["r1000", 1, 6982.5]]);
  assert.deepEqual([six[5].displayLabel, six[5].isHardLimit, six[5].label], [HARD_LIMIT_LEVEL_LABEL, true, "1.000"]);
  const w4 = retraceSixBoxLevelsV1({impulseStart: 7000, impulseEnd: 7100, hardLimit: 7040});
  assert.deepEqual([w4[5].price, w4[5].displayLabel, w4[5].isHardLimit], [7000, "1.000", undefined]);
});

test("Submicro P14 C retest from the switch: 6 boxes A 6990.50 -> B 7083.25; 1.000 = A (hard limit / must hold); 14:08Z-switch = 5 rows", () => {
  const s = cardsAt(SIX).submicro;
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), [[0.236, 7061.25], [0.382, 7047.75], [0.5, 7037], [0.618, 7026], [0.786, 7010.25], [1, 6990.5]]);
  assert.deepEqual([s.levels[5].displayLabel, s.levels[5].levelType, s.hardLimit.price, s.retraceStandard.ratios], [HARD_LIMIT_LEVEL_LABEL, "P14_C_RETEST_OF_A_TO_B", 6990.5, [...STANDARD, 1]]);
  assert.equal(s.levelsLabel, "C RETEST LEVELS (retrace of A 6990.50 -> B 7083.25, 92.75): 0.236 7061.25 / 0.382 7047.75 / 0.5 7037.00 / 0.618 7026.00 / 0.786 7010.25 / 1.000 6990.50 (hard limit / must hold A)");
  const before = cardsAt(SIX - 60000).submicro;
  assert.deepEqual(before.levels.map(l => l.ratio), STANDARD);
  assert.equal(before.levelsLabel, "C RETEST LEVELS (retrace of A 6990.50 -> B 7083.25, 92.75): 0.236 7061.25 / 0.382 7047.75 / 0.5 7037.00 / 0.618 7026.00 / 0.786 7010.25; MUST HOLD A 6990.50");
  assert.deepEqual(cardsAt(FIX - 60000).submicro.levels.map(l => l.ratio), [0.5, 0.618, 0.786]);
});

test("Minute (ii) from the switch: 6 boxes of (i) 6982.50 -> 7438.25 (455.75), (ii) end CANDIDATE 6990.50 (depth 0.98), one NEXT row, no invented numbers", () => {
  const m = cardsAt(SIX).minute;
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price, l.status]), [[0.236, 7330.75, "TOUCHED"], [0.382, 7264.25, "TOUCHED"], [0.5, 7210.5, "TOUCHED"],
    [0.618, 7156.5, "TOUCHED"], [0.786, 7080, "TOUCHED"], [1, 6982.5, "WATCH"]]);
  assert.deepEqual([m.levels[5].displayLabel, m.levels[5].isStopLine, m.hardLimit.price, m.mustHold.price], [HARD_LIMIT_LEVEL_LABEL, true, 6982.5, 6982.5]);
  assert.equal(m.levelsLabel, "(ii) RETRACE OF (i) 6982.50 -> 7438.25 (455.75): 0.236 7330.75 / 0.382 7264.25 / 0.5 7210.50 / 0.618 7156.50 / 0.786 7080.00 / 1.000 6982.50 (hard limit / stop line); (ii) end CANDIDATE 6990.50 (depth 0.98)");
  assert.deepEqual([m.w2EndCandidate.price, m.w2EndCandidate.depth, m.waveEnd.price, m.waveEnd.status], [6990.5, 0.98, 6990.5, "CANDIDATE"]);
  assert.equal(m.next.rows.length, 1);
  assert.deepEqual([m.next.rows[0].row, m.next.rows[0].label, m.next.rows[0].numbersPublished, m.next.levels], ["NEXT", "(iii) targets publish from C after the P14 confirm (wave 1 starts at C)", false, []]);
  assert.doesNotMatch(m.next.label, /\d{4}/);
  assert.deepEqual(m.retraceStandard.ratios, [...STANDARD, 1]);
  // Before the switch: what was published (5 rows, reference label, no NEXT row).
  const b = cardsAt(SIX - 60000).minute;
  assert.deepEqual([b.levels.length, b.levelsLabel, b.next.rows, b.w2EndCandidate], [5, "(ii) RETRACE OF (i) (reference; all reached by A 6990.50); HARD LIMIT 6982.50", undefined, undefined]);
});

// Synthetic tape: three (ii) bars on the way down + chop from the B bar close (low 7065 / close 7070).
const tapeAt = (until, extra = true, chop = true) => {
  const out = [];
  if (extra) out.push({time: ms("2026-12-03T15:00:00Z") / 1000, open: 7345, high: 7350, low: 7325, close: 7340}, // 0.236 touched (wick), held on close
    {time: ms("2026-12-04T15:00:00Z") / 1000, open: 7300, high: 7305, low: 7250, close: 7255},                      // 0.236 + 0.382 broken on close
    {time: ms("2026-12-05T15:00:00Z") / 1000, open: 7220, high: 7225, low: 7210.5, close: 7210.5});                // 0.5 touched exactly, close not below
  if (chop) for (let t = ms("2026-12-11T12:00:00Z"); t < until; t += T) out.push({time: t / 1000, open: 7070, high: 7078, low: 7065, close: 7070});
  return out.filter(x => x.time * 1000 + T <= until);
};
const view = (t, {extra = true, chop = true, storePath = null} = {}) => applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7070,
  ownerNov29LowerDegree: cardsAt(t)}, currentPrice: 7070, bars10m: tapeAt(t, extra, chop), evaluationTimeMs: t, storePath});

test("Minute rows: status from closed 10m bars (TOUCHED / BROKEN_ON_CLOSE), stored once final; no bar evidence = owner A low", () => {
  const store = path.join(tmp, "minute-ladder.json"), t = SIX + 30 * 60000;
  const m = view(t, {chop: false, storePath: store}).ownerNov29LowerDegree.minute;
  assert.deepEqual(m.levels.map(l => [l.ratio, l.status, l.touchedAt ?? null, l.brokenOnClose?.closeUtc ?? null, l.touchEvidenceType]), [
    [0.236, "BROKEN_ON_CLOSE", "2026-12-03T15:10:00Z", "2026-12-04T15:10:00Z", "ES_10M_COMPLETED_OHLC"],
    [0.382, "BROKEN_ON_CLOSE", "2026-12-04T15:10:00Z", "2026-12-04T15:10:00Z", "ES_10M_COMPLETED_OHLC"],
    [0.5, "TOUCHED", "2026-12-05T15:10:00Z", null, "ES_10M_COMPLETED_OHLC"],
    [0.618, "TOUCHED", "2026-12-11T08:30:00Z", null, "OWNER_P14_A_LOW"],
    [0.786, "TOUCHED", "2026-12-11T08:30:00Z", null, "OWNER_P14_A_LOW"],
    [1, "WATCH", null, null, null]]);
  // The (ii) bars leave the window: the stored close events keep the rows (never revert).
  const later = view(t + 60 * 60000, {extra: false, chop: false, storePath: store}).ownerNov29LowerDegree.minute;
  assert.deepEqual(later.levels.map(l => l.status), ["BROKEN_ON_CLOSE", "BROKEN_ON_CLOSE", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH"]);
  // fibLevels carries the same rows (status, 1.000 label, the break), the (ii) end candidate and the one NEXT row.
  const f = waveReadFibLevelsV1(view(t, {chop: false, storePath: store})).minute;
  assert.deepEqual(f.levels.map(l => l.status), ["BROKEN_ON_CLOSE", "BROKEN_ON_CLOSE", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH"]);
  assert.deepEqual([f.levels[5].displayLabel, f.levels[5].isHardLimit, f.levels[5].isStopLine, f.levels[0].brokenOnClose.close], [HARD_LIMIT_LEVEL_LABEL, true, true, 7255]);
  assert.deepEqual([f.w2EndCandidate.price, f.w2EndCandidate.depth, f.nextRows.length, f.nextRows[0].numbersPublished], [6990.5, 0.98, 1, false]);
  // Chop below 7080 after B (close 7070): 0.5 / 0.618 / 0.786 close-broken from closed bars too (the 1.000 still WATCH).
  assert.deepEqual(view(t).ownerNov29LowerDegree.minute.levels.map(l => l.status), [...Array(5).fill("BROKEN_ON_CLOSE"), "WATCH"]);
  // Before the switch the Minute rows are untouched by this layer (5 rows, owner A low evidence only).
  const pre = view(SIX - 60000).ownerNov29LowerDegree.minute;
  assert.deepEqual(pre.levels.map(l => [l.status, l.touchEvidenceType]), Array(5).fill(["TOUCHED", "OWNER_P14_A_LOW"]));
});

test("Engine 3 readSubmicroCard across the switch: 6 levels, next 0.236 7061.25; side, invalidation, expectation unchanged", () => {
  const rd = t => readSubmicroCard({engine22WaveStrategy: {currentWavelength: view(t, {extra: false})}, now: t, r6: true, bars10m: []});
  const before = rd(SIX - 60000), after = rd(SIX);
  assert.deepEqual(before.levels.map(l => l.ratio), STANDARD);
  assert.deepEqual(after.levels.map(l => [l.ratio, l.price, l.touched]), [[0.236, 7061.25, false], [0.382, 7047.75, false], [0.5, 7037, false],
    [0.618, 7026, false], [0.786, 7010.25, false], [1, 6990.5, false]]);
  assert.deepEqual([before.nextLevel.price, after.nextLevel.price, after.nextLevel.ratio], [7061.25, 7061.25, 0.236]);
  assert.deepEqual([after.expectedSide, after.invalidation?.price ?? after.invalidation], [before.expectedSide, before.invalidation?.price ?? before.invalidation]);
  for (const k of ["read", "wave", "direction", "corrective", "status", "expectedSide", "invalidation", "expectation", "expectedNext"]) assert.deepEqual(after[k], before[k], k);
  assert.match(after.text, /levels 0\.236 7061\.25 next \/ 0\.382 7047\.75 \/ 0\.5 7037\.00 \/ 0\.618 7026\.00 \/ 0\.786 7010\.25 \/ 1(\.0+)? 6990\.50/);
});

test("count gate unchanged across the switch (same bars, same evaluation time)", () => {
  const t = SIX + 20 * 60000, bars = tapeAt(t, false);
  const g = v => evaluateCountGateV1({cards: v.ownerNov29LowerDegree, contractGuard: {status: "OK"}, bars10m: bars, evaluationTimeMs: t, stored: {kills: {}},
    session: () => ({open: true, openedAtMs: null})});
  const a = g(view(SIX - 60000, {extra: false})), b = g(view(t, {extra: false}));
  assert.equal(b.gate.status ?? b.gate.state, a.gate.status ?? a.gate.state);
  assert.deepEqual(b, a);
});

test("Engine 6 permission byte-identical across the switch", () => {
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const [x, y] of [[view(SIX), view(SIX - 60000)], [view(FIX), view(FIX - 60000)]]) {
    assert.deepEqual(computeTradePermission({...base, engine22: x, snapshot: snap(x)}), computeTradePermission({...base, engine22: y, snapshot: snap(y)}));
    for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
      assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: x, snapshot: snap(x)}, setup}),
        computeEngine6Permission({strategyId, market: {engine22: y, snapshot: snap(y)}, setup}), strategyId);
  }
});
