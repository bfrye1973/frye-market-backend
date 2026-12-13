// Engine 22: card consistency (owner 2026-12-11 07:08 AZ "tell your agents when updating cards to be consistent. why did he only leave 3
// fib extensions. he needs to leave 6 fib extensions like the rest of them"; 07:21 AZ "where are the minute 2 down new fibs too"; WAVE_RULES
// P3). From ONE switch time (owner decision card-ladder-six-box-20261211 in the anchors file, effectiveFromUtc 2026-12-11T16:30:00Z, set
// at/after deploy — Sentinel #765) every live retracement card shows six boxes from the shared ladder; before it every view equals main
// (Submicro P14 3 rows, Minute 5 reference rows). The hard-limit row is display only: Engine 3 / 4 readers never take it, and keep their
// earlier level set (readerRatios). Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, cardLadderSixBoxFromUtcV1, CARD_LADDER_SIX_BOX_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, LADDER_SIX_BOX_1211_UTC, HARD_LIMIT_LEVEL_LABEL, P14_ABC_FROM_UTC,
  retraceSixBoxLevelsV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {evaluateCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {collectStatusElementsV1, diffStatusV1, changeIsHigh, changeText} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readOwnerSubmicroCard} from "../logic/engine4/v8/context.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const ms = s => Date.parse(s), T = 600000;
const STANDARD = [0.236, 0.382, 0.5, 0.618, 0.786];
const LIVE = loadOwnerAnchors();
const SIX = ms(cardLadderSixBoxFromUtcV1(LIVE)), P14 = ms(P14_ABC_FROM_UTC);
const cardsAt = (t, ownerAnchors = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors});
const flAt = t => waveReadFibLevelsV1({ownerNov29LowerDegree: cardsAt(t)});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-ladder6-"));

test("one switch time from the anchors file (owner decision, effectiveFromUtc 16:30Z); configurable; fallback = 16:30Z", () => {
  const doc = JSON.parse(fs.readFileSync(LIVE.filePath, "utf8"));
  const d = doc.policyDecisions.find(x => x.id === CARD_LADDER_SIX_BOX_DECISION_ID);
  assert.equal(d.effectiveFromUtc, "2026-12-11T16:30:00Z");
  assert.ok(d.decision.includes("he needs to leave 6 fib extensions like the rest of them") && d.decision.includes("where are the minute 2 down new fibs too"));
  assert.deepEqual([cardLadderSixBoxFromUtcV1(LIVE), LADDER_SIX_BOX_1211_UTC, cardLadderSixBoxFromUtcV1(null)], Array(3).fill("2026-12-11T16:30:00Z"));
  // Moving the decision moves the switch (nothing else hard-codes it).
  const p = path.join(tmp, "anchors-1800.json");
  fs.writeFileSync(p, JSON.stringify({...doc, policyDecisions: doc.policyDecisions.map(x => x.id === CARD_LADDER_SIX_BOX_DECISION_ID ? {...x, effectiveFromUtc: "2026-12-11T18:00:00Z"} : x)}));
  const moved = loadOwnerAnchors({filePath: p});
  assert.equal(cardsAt(ms("2026-12-11T17:00:00Z"), moved).submicro.levels.length, 3);
  assert.equal(cardsAt(ms("2026-12-11T18:00:00Z"), moved).submicro.levels.length, 6);
});

test("guard: before the switch every view = main (5 rows + hardLimit; P14 card 3 rows); from the switch exactly 6 entries", () => {
  const short = [], checked = new Set(), checkedSix = new Set();
  for (let t = ms("2026-12-03T23:30:00Z"); t <= ms("2026-12-12T06:00:00Z"); t += 10 * 60000) {
    for (const [degree, card] of Object.entries(flAt(t))) {
      if (!card || typeof card !== "object" || card.live === false || !card.retraceStandard) continue;
      // Owner 12/11 10:46 AZ: the red (B) card also shows the c-up fib boxes (redAc.*, display only) ahead of its six-box ladder.
      const cUp = (card.levels ?? []).filter(l => String(l?.key ?? "").startsWith("redAc."));
      if (cUp.length) assert.ok(cUp.length === 6 && cUp.every(l => l.displayOnly === true), degree);
      const lv = (card.levels ?? []).filter(l => !String(l?.key ?? "").startsWith("redAc."));
      const ratios = lv.map(l => l.ratio), hard = card.hardLimit?.price;
      assert.equal(typeof hard, "number", degree);
      if (t >= SIX) {
        checkedSix.add(`${degree}|${card.stage}`);
        assert.deepEqual(ratios, [...STANDARD, 1], `${new Date(t).toISOString()} ${degree}`);
        assert.deepEqual([lv[5].price, lv[5].displayLabel, lv[5].isHardLimit, lv[5].displayOnly], [hard, HARD_LIMIT_LEVEL_LABEL, true, true], degree);
        assert.ok(lv.slice(0, 5).every(l => l.displayOnly === undefined), degree);
        continue;
      }
      checked.add(`${degree}|${card.stage}`);
      if (!(ratios.length === 5 && STANDARD.every(r => ratios.includes(r)))) short.push([t, degree, card.stage, ratios.join("/")]);
    }
  }
  assert.ok(checked.size >= 6, [...checked].join(", "));
  // From the red (A) a-b-c switch (owner 12/11 10:28 AZ) the Submicro red (B) card shows the same six boxes.
  assert.deepEqual([...checkedSix].sort(), ["minute|W2_END_CANDIDATE_P14_A", "submicro|P14_ABC_C_RETEST_IN_PROGRESS", "submicro|SUBMICRO_RED_B_DOWN_AFTER_RED_A_ABC"]);
  // The P14 C retest card as published on main (13:05Z until the switch): 0.5 / 0.618 / 0.786.
  assert.ok(short.length > 0);
  for (const [t, degree, stage, ratios] of short) {
    assert.deepEqual([degree, stage, ratios], ["submicro", "P14_ABC_C_RETEST_IN_PROGRESS", "0.5/0.618/0.786"]);
    assert.ok(t >= P14 && t < SIX);
  }
});

test("before the switch = main: Submicro 3 rows / main labels; Minute 5 reference rows, no NEXT row, no candidate block, no readerRatios", () => {
  const c = cardsAt(SIX - 60000), s = c.submicro, m = c.minute;
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), [[0.5, 7037], [0.618, 7026], [0.786, 7010.25]]);
  assert.equal(s.levelsLabel, "C RETEST LEVELS (retrace of A 6990.50 -> B 7083.25, 92.75): 0.5 7037.00 / 0.618 7026.00 / 0.786 7010.25; MUST HOLD A 6990.50");
  assert.deepEqual(s.retraceStandard, {fromUtc: P14_ABC_FROM_UTC, ratios: [0.5, 0.618, 0.786], label: "One list: the C retest of A -> B + must hold A"});
  assert.equal(s.readerRatios, undefined);
  assert.deepEqual([m.levels.length, m.levelsLabel, m.next, m.w2EndCandidate], [5, "(ii) RETRACE OF (i) (reference; all reached by A 6990.50); HARD LIMIT 6982.50",
    {status: "W3_NOT_STARTED", levels: [], label: "(iii) not started until the P14 confirm (owner confirms)"}, undefined]);
  assert.deepEqual(m.retraceStandard.ratios, STANDARD);
});

test("shared ladder: W2 1.000 at the impulse start = hard limit (display only); W4 sixth box capped at the hard limit, never beyond", () => {
  const six = retraceSixBoxLevelsV1({impulseStart: 6982.5, impulseEnd: 7438.25, hardLimit: 6982.5, levelType: "W2_RETRACEMENT_OF_W1"});
  assert.deepEqual(six.map(l => [l.key, l.ratio, l.price]), [["r236", 0.236, 7330.75], ["r382", 0.382, 7264.25], ["r500", 0.5, 7210.5],
    ["r618", 0.618, 7156.5], ["r786", 0.786, 7080], ["r1000", 1, 6982.5]]);
  assert.deepEqual([six[5].displayLabel, six[5].isHardLimit, six[5].displayOnly], [HARD_LIMIT_LEVEL_LABEL, true, true]);
  // W4: W3 7000 -> 7100, hard limit = W1 top 7040 (shallower than the 1.000 at 7000): sixth box = 7040 at 0.6, never 7000.
  const w4 = retraceSixBoxLevelsV1({impulseStart: 7000, impulseEnd: 7100, hardLimit: 7040, levelType: "W4_RETRACEMENT_OF_W3"});
  assert.deepEqual([w4.length, w4[5].key, w4[5].ratio, w4[5].price, w4[5].isHardLimit, w4[5].displayOnly, w4[5].uncappedPrice], [6, "rHardLimit", 0.6, 7040, true, true, 7000]);
  assert.ok(w4.every(l => l.price !== 7000));
  assert.match(w4[5].displayLabel, /^0\.600 — hard limit \/ must hold/);
  // A standard row exactly at the hard limit is flagged too.
  const at = retraceSixBoxLevelsV1({impulseStart: 7000, impulseEnd: 7100, hardLimit: 7050});
  assert.deepEqual([at[2].ratio, at[2].displayOnly, at[2].isHardLimit, at[5].key], [0.5, true, true, "rHardLimit"]);
});

test("Submicro P14 from the switch: 6 boxes (1.000 = A 6990.50, display only); readers keep 0.5 / 0.618 / 0.786 (readerRatios)", () => {
  const s = cardsAt(SIX).submicro;
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), [[0.236, 7061.25], [0.382, 7047.75], [0.5, 7037], [0.618, 7026], [0.786, 7010.25], [1, 6990.5]]);
  assert.deepEqual([s.levels[5].displayLabel, s.levels[5].displayOnly, s.hardLimit.price, s.readerRatios, s.retraceStandard.ratios], [HARD_LIMIT_LEVEL_LABEL, true, 6990.5, [0.5, 0.618, 0.786], [...STANDARD, 1]]);
  assert.equal(s.levelsLabel, "C RETEST LEVELS (retrace of A 6990.50 -> B 7083.25, 92.75): 0.236 7061.25 / 0.382 7047.75 / 0.5 7037.00 / 0.618 7026.00 / 0.786 7010.25 / 1.000 6990.50 (hard limit / must hold A)");
});

test("Minute (ii) from the switch: 6 boxes of (i) 6982.50 -> 7438.25, (ii) end CANDIDATE 6990.50 (depth 0.98), one NEXT row, no invented numbers", () => {
  const m = cardsAt(SIX).minute;
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price, l.status]), [[0.236, 7330.75, "TOUCHED"], [0.382, 7264.25, "TOUCHED"], [0.5, 7210.5, "TOUCHED"],
    [0.618, 7156.5, "TOUCHED"], [0.786, 7080, "TOUCHED"], [1, 6982.5, "WATCH"]]);
  assert.deepEqual([m.levels[5].displayLabel, m.levels[5].isStopLine, m.levels[5].displayOnly, m.hardLimit.price, m.mustHold.price], [HARD_LIMIT_LEVEL_LABEL, true, true, 6982.5, 6982.5]);
  assert.equal(m.levelsLabel, "(ii) RETRACE OF (i) 6982.50 -> 7438.25 (455.75): 0.236 7330.75 / 0.382 7264.25 / 0.5 7210.50 / 0.618 7156.50 / 0.786 7080.00 / 1.000 6982.50 (hard limit / stop line); (ii) end CANDIDATE 6990.50 (depth 0.98)");
  assert.deepEqual([m.w2EndCandidate.price, m.w2EndCandidate.depth, m.waveEnd.price, m.waveEnd.status], [6990.5, 0.98, 6990.5, "CANDIDATE"]);
  assert.deepEqual([m.next.rows.length, m.next.rows[0].row, m.next.rows[0].label, m.next.rows[0].numbersPublished, m.next.levels],
    [1, "NEXT", "(iii) targets publish from C after the P14 confirm (wave 1 starts at C)", false, []]);
  assert.doesNotMatch(m.next.label, /\d{4}/);
});

// Synthetic tape: three (ii) bars on the way down; optional chop from the B bar close (low 7065 / close 7070); optional C-leg bar.
const tapeAt = (until, {extra = true, chop = true, cBar = null} = {}) => {
  const out = [];
  if (extra) out.push({time: ms("2026-12-03T15:00:00Z") / 1000, open: 7345, high: 7350, low: 7325, close: 7340}, // 0.236 touched (wick), held on close
    {time: ms("2026-12-04T15:00:00Z") / 1000, open: 7300, high: 7305, low: 7250, close: 7255},                      // 0.236 + 0.382 broken on close
    {time: ms("2026-12-05T15:00:00Z") / 1000, open: 7220, high: 7225, low: 7210.5, close: 7210.5});                // 0.5 touched exactly, close not below
  if (chop) for (let t = ms("2026-12-11T12:00:00Z"); t < until; t += T) if (!cBar || t !== ms(cBar.at)) out.push({time: t / 1000, open: 7070, high: 7078, low: 7065, close: 7070});
  if (cBar) out.push({time: ms(cBar.at) / 1000, open: 7030, high: 7035, low: cBar.low, close: cBar.close});
  return out.filter(x => x.time * 1000 + T <= until).sort((a, b) => a.time - b.time);
};
const view = (t, o = {}) => applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7070,
  ownerNov29LowerDegree: cardsAt(t)}, currentPrice: 7070, bars10m: tapeAt(t, o), evaluationTimeMs: t, storePath: o.storePath ?? null});

test("Minute rows: status from closed 10m bars (TOUCHED / BROKEN_ON_CLOSE), stored once final; hard-limit row wick only; fibLevels carries it", () => {
  const store = path.join(tmp, "minute-ladder.json"), t = SIX + 30 * 60000;
  const m = view(t, {chop: false, storePath: store}).ownerNov29LowerDegree.minute;
  assert.deepEqual(m.levels.map(l => [l.ratio, l.status, l.touchedAt ?? null, l.brokenOnClose?.closeUtc ?? null, l.touchEvidenceType]), [
    [0.236, "BROKEN_ON_CLOSE", "2026-12-03T15:10:00Z", "2026-12-04T15:10:00Z", "ES_10M_COMPLETED_OHLC"],
    [0.382, "BROKEN_ON_CLOSE", "2026-12-04T15:10:00Z", "2026-12-04T15:10:00Z", "ES_10M_COMPLETED_OHLC"],
    [0.5, "TOUCHED", "2026-12-05T15:10:00Z", null, "ES_10M_COMPLETED_OHLC"],
    [0.618, "TOUCHED", "2026-12-11T08:30:00Z", null, "OWNER_P14_A_LOW"],
    [0.786, "TOUCHED", "2026-12-11T08:30:00Z", null, "OWNER_P14_A_LOW"],
    [1, "WATCH", null, null, null]]);
  const later = view(t + 60 * 60000, {extra: false, chop: false, storePath: store}).ownerNov29LowerDegree.minute;
  assert.deepEqual(later.levels.map(l => l.status), ["BROKEN_ON_CLOSE", "BROKEN_ON_CLOSE", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH"]);
  const f = waveReadFibLevelsV1(view(t, {chop: false, storePath: store})).minute;
  assert.deepEqual(f.levels.map(l => l.status), ["BROKEN_ON_CLOSE", "BROKEN_ON_CLOSE", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH"]);
  assert.deepEqual([f.levels[5].displayLabel, f.levels[5].isHardLimit, f.levels[5].displayOnly, f.levels[0].brokenOnClose.close], [HARD_LIMIT_LEVEL_LABEL, true, true, 7255]);
  assert.deepEqual([f.w2EndCandidate.price, f.w2EndCandidate.depth, f.nextRows.length, f.nextRows[0].numbersPublished], [6990.5, 0.98, 1, false]);
  // Before the switch the touch layer leaves the Minute rows as on main.
  assert.deepEqual(view(SIX - 60000).ownerNov29LowerDegree.minute.levels.map(l => [l.status, l.touchEvidenceType]), Array(5).fill(["TOUCHED", "OWNER_P14_A_LOW"]));
});

const rd = (t, o = {}) => readSubmicroCard({engine22WaveStrategy: {currentWavelength: view(t, {extra: false, ...o})}, now: t, r6: true, bars10m: []});
test("Engine 3 readSubmicroCard: identical across the switch (0.5 / 0.618 / 0.786); 0.786 touched -> nextLevel null as on main", () => {
  const before = rd(SIX - 60000), after = rd(SIX);
  assert.deepEqual(after.levels.map(l => [l.ratio, l.price]), [[0.5, 7037], [0.618, 7026], [0.786, 7010.25]]);
  assert.deepEqual([after.nextLevel, after.invalidation, after.expectedSide, after.text, after.expectation], [before.nextLevel, before.invalidation, before.expectedSide, before.text, before.expectation]);
  assert.deepEqual(after.levels, before.levels);
  assert.equal(after.text, "Submicro C DOWN developing; levels 0.5 7037.00 next / 0.618 7026.00 / 0.786 7010.25; invalid on a 10m close below 6990.50; next: NEXT IMPULSE UP after C completes");
  // C leg reaches 7005 (below 0.786, close 7020 above A): every reader level touched -> no next level (the 1.000 = A is never "next").
  const cBar = {at: new Date(SIX - 3 * T).toISOString(), low: 7005, close: 7020};
  const b2 = rd(SIX - 60000, {cBar}), a2 = rd(SIX + T, {cBar});
  assert.deepEqual([b2.nextLevel ?? null, a2.nextLevel ?? null], [null, null]);
  assert.ok(a2.levels.every(l => l.touched));
  assert.deepEqual([a2.invalidation.price, a2.expectedSide], [b2.invalidation.price, b2.expectedSide]);
});

test("Engine 4 v8: zone 6985-6995 (holds the 1.000 = A 6990.50) -> waveEndNearZone false as on main; zone at 0.786 unchanged", () => {
  const e4 = (t, zone) => readOwnerSubmicroCard({engine22WaveStrategy: {currentWavelength: view(t, {extra: false})}, zone, now: t, bars10m: []});
  const z = {low: 6985, high: 6995, band: 0};
  assert.deepEqual([e4(SIX - 60000, z).waveEndNearZone, e4(SIX, z).waveEndNearZone, e4(SIX, z).fibNearZone], [false, false, []]);
  const z786 = {low: 7008, high: 7012, band: 0};
  assert.deepEqual(e4(SIX, z786), e4(SIX - 60000, z786));
  assert.equal(e4(SIX, z786).waveEndPrice, 7010.25);
});

test("count gate unchanged across the switch (same bars, same evaluation time)", () => {
  const t = SIX + 20 * 60000, bars = tapeAt(t, {extra: false});
  const g = v => evaluateCountGateV1({cards: v.ownerNov29LowerDegree, contractGuard: {status: "OK"}, bars10m: bars, evaluationTimeMs: t, stored: {kills: {}},
    session: () => ({open: true, openedAtMs: null})});
  assert.deepEqual(g(view(t, {extra: false})), g(view(SIX - 60000, {extra: false})));
});

test("#708: BROKEN_ON_CLOSE tracked at normal priority; rows broken on older closes are seeded silently at the switch / deploy", () => {
  const pre = SIX - T, post = SIX + T;
  const fl = t => waveReadFibLevelsV1(view(t, {chop: false}));
  const seed = diffStatusV1({prev: null, elements: collectStatusElementsV1(fl(pre)), barCloseMs: pre});
  const d = diffStatusV1({prev: seed.next, elements: collectStatusElementsV1(fl(post)), barCloseMs: post});
  assert.deepEqual(d.changes.map(c => [c.id, c.status]), []);
  assert.equal(d.next.elements["minute:levels.[r236]"], "BROKEN_ON_CLOSE||");
  // A fresh close below a row after the last processed bar: one normal-priority line.
  const f2 = fl(post + T), row = f2.minute.levels.find(l => l.key === "r618");
  Object.assign(row, {status: "BROKEN_ON_CLOSE", touchEvidenceType: "ES_10M_COMPLETED_OHLC", brokenOnClose: {closeUtc: new Date(post + T).toISOString(), barStartUtc: new Date(post).toISOString(), close: 7150}});
  const d2 = diffStatusV1({prev: d.next, elements: collectStatusElementsV1(f2), barCloseMs: post + T});
  assert.deepEqual(d2.changes.map(c => [c.id, c.from, c.status, c.cls, changeIsHigh(c)]), [["minute:levels.[r618]", "TOUCHED", "BROKEN_ON_CLOSE", "LEVEL", false]]);
  assert.equal(changeText(d2.changes[0]), "level 0.618 7156.50 broken on a 10m close (7150.00)");
});

test("Engine 6 permission byte-identical across the switch", () => {
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  const x = view(SIX), y = view(SIX - 60000);
  assert.deepEqual(computeTradePermission({...base, engine22: x, snapshot: snap(x)}), computeTradePermission({...base, engine22: y, snapshot: snap(y)}));
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: x, snapshot: snap(x)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: y, snapshot: snap(y)}, setup}), strategyId);
});
