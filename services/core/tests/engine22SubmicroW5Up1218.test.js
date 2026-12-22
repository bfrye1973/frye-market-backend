// Engine 22 owner 12/18 ~10:57 / ~11:00 AZ (issue #475): "please update submicro right now show wave 5 could possible be done show wave 5 fibs up";
// "that was dead on ... put these in submicro now" on the Wave Reader proposal: Submicro W1-W5 UP from 7236.00 ESH7, W5 end CANDIDATE 7383.75,
// W5 boxes 7381.75 (TOUCHED) / 7403.50 / 7423.50, cap 7438.75. Submicro only. Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic bars.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, SUBMICRO_W5_UP_1218_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {applyCountGateV1, cardMustHoldLineV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_W5_UP_1218_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const bar = (ms, h, l, c) => ({time: ms / 1000, open: c, high: h, low: l, close: c});
const touch = (bars, {currentPrice = null, storePath = null} = {}) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: T + 4 * 3600000, currentPrice, storePath}).ownerNov29LowerDegree;
const S = x => x - K; // ESH7 -> stored

test("anchors load clean; decision carries the owner's words and the Wave Reader call (CANDIDATE)", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual(dec.ownerQuotes.map(q => q.az), ["2026-12-18 10:50", "2026-12-18 10:57", "2026-12-18 11:00"]);
  assert.match(dec.ownerQuote, /put these in submicro now$/);
  assert.deepEqual([dec.callBy, dec.callStatus, dec.ownerDirected, dec.degrees], ["WAVE_READER", "CANDIDATE", true, ["submicro"]]);
  const pts = ["w1.start", "w1.end", "w2.low", "w3.high", "w4.low", "w5.high"].map(r => A.document.anchors.find(x => x.cardRole === `submicro.r1218.${r}`));
  assert.deepEqual(pts.map(a => [a.price + K, a.timeAz]), [[7236, "06:40"], [7292.75, "07:50"], [7268, "08:00"], [7360, "09:10"], [7346.75, "09:20"], [7383.75, "10:20"]]);
  for (const a of pts) assert.equal(a.publishFromUtc, dec.effectiveFromUtc);
});

test("before the decision: the 12/17 Submicro card; after: Submicro W5 UP end CANDIDATE with the three W5 boxes; other degrees unchanged", () => {
  const b = build(T - 60000), r = build(T + 60000), s = r.submicro;
  assert.equal(b.submicro.stage, "SUBMICRO_A_DOWN_IN_MINUTE_II_1217");
  assert.deepEqual([s.activeWave, s.direction, s.stage, s.waveEnd.status, s.waveEnd.price + K], ["W5", "UP", "SUBMICRO_W5_UP_END_CANDIDATE_1218", "CANDIDATE", 7383.75]);
  assert.deepEqual(s.waves.map(w => w.length), [56.75, 24.75, 92, 13.25, 37]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price + K, l.status]), [[0.618, 7381.75, "TOUCHED"], [1, 7403.5, "WATCH"], [0.618, 7423.5, "WATCH"]]);
  assert.equal(s.levels[0].touchedAtUtc, "2026-12-18T17:30:00.000Z"); // the 10:20 AZ bar close, before the decision time
  assert.ok(s.levels.length <= 6 && s.levels.every(l => l.ratio <= 1.618 && l.price < s.w5MaxBelow));
  assert.equal(s.w5MaxBelow + K, 7438.75);
  assert.deepEqual([s.readerInvalidation.price + K, s.readerInvalidation.type, s.mustHold.price + K, s.endConfirm.price + K, s.endConfirm.type, s.w5Extending.price + K, s.w5Extending.type],
    [7268, "CLOSE_BELOW", 7268, 7346.75, "CLOSE_BELOW", 7383.75, "CLOSE_ABOVE"]);
  assert.equal(s.killRule.ownerRemoved, true);
  assert.deepEqual([s.next.rows.length, s.next.rows[0].levels.length], [1, 0]);
  assert.deepEqual([s.publishFromUtc, s.publishedAtUtc], [dec.effectiveFromUtc, dec.effectiveFromUtc]);
  for (const d of ["minor", "minute", "micro", "subminute"]) assert.deepEqual(r[d], b[d], d);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(s)));
});

test("readers: Engine 3 v7 reads W5 UP, invalid on a 10m close below 7268.00; Engine 29 3 levels; count gate must hold close below 7268.00", () => {
  const t = T + 60000, cw = shown(build(t), t);
  assert.deepEqual(cw.ownerNov29LowerDegree.submicro.levels.map(l => l.displayPrice), [7381.75, 7403.5, 7423.5]);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.map(l => l.price), r.invalidation.price, r.invalidation.when, r.expectation.state],
      ["W5", "UP", [7381.75, 7403.5, 7423.5], 7268, "CLOSE_BELOW", "ACTIVE"]);
    assert.equal(r.levels[0].touched, true);
    if (r6) assert.deepEqual([r.waveEnd.status, r.waveEnd.price, r.complete], ["CANDIDATE", 7383.75, false]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "W5", 3]);
  assert.deepEqual([cardMustHoldLineV1(build(t).submicro).type, cardMustHoldLineV1(build(t).submicro).price + K], ["CLOSE_BELOW", 7268]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.equal(g.degreesChecked.find(x => x.degree === "submicro").live, true);
});

test("touches: bars before the decision time (and a live price) change nothing; no submicro A8 store entry", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-w5-")), storePath = path.join(dir, "touches.json");
  const p = touch([bar(T - 1200000, S(7430), S(7250), S(7420)), bar(T - 600000, S(7425), S(7260), S(7265))], {currentPrice: S(7440), storePath});
  assert.deepEqual(p.submicro.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH"]);
  assert.deepEqual([p.submicro.highSoFar, p.submicro.countDead, p.submicro.w5Extending.status], [undefined, undefined, "WATCHING"]);
  const saved = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, "utf8")) : {};
  assert.deepEqual(Object.keys(saved.models ?? {}).filter(k => /submicro/i.test(k)), []);
  fs.rmSync(dir, {recursive: true, force: true});
});

test("lines after the decision: high to 7404 touches 7403.50; close above 7383.75 = still extending (not dead); close below W4 = confirm met; close below 7268 = dead, Engine 3 cancels", () => {
  const x = touch([bar(T, S(7404), S(7380), S(7390))]);
  assert.deepEqual(x.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH"]);
  assert.deepEqual([x.submicro.status, x.submicro.w5Extending.status, x.submicro.highSoFar.price + K, x.submicro.countDead], ["SUBMICRO_W5_EXTENDING", "BROKEN", 7404, undefined]);
  const c = touch([bar(T, S(7360), S(7340), S(7345))]);
  assert.deepEqual([c.submicro.status, c.submicro.endConfirm.status, c.submicro.waveEnd.status, c.submicro.countDead], ["SUBMICRO_W5_END_CONFIRM_MET_OWNER_TO_CONFIRM", "MET", "CANDIDATE", undefined]);
  const wick = touch([bar(T, S(7360), S(7260), S(7350))]); // wick below W2 and W4, close above both
  assert.deepEqual([wick.submicro.countDead, wick.submicro.endConfirm.status], [undefined, "WATCHING"]);
  const d = touch([bar(T, S(7300), S(7250), S(7260))]);
  assert.deepEqual([d.submicro.status, d.submicro.countDead.reason, d.submicro.readerInvalidation.status], ["COUNT_DEAD", "SUBMICRO_W5_CLOSE_BELOW_W2", "BROKEN"]);
  const now = T + 4 * 3600000, r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: shown(d, now)}, now, r6: true});
  assert.equal(r.expectation.state, "CANCELLED");
});

// Owner 12/21 09:33 AZ (decision submicro-w5-six-fibs-20261221): "put all 6 fibs in submicro ... yes and merge it now". From its switch time
// the same card shows six W5 boxes (ascending; W1 x 1.618 = LAST box / ceiling) and a second structural line (10m close above 7438.75).
const six = A.document.policyDecisions.find(d => d.id === "submicro-w5-six-fibs-20261221");
const T6 = Date.parse(six.effectiveFromUtc);
const touch6 = (bars, evalMs = T6 + 4 * 3600000) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T6 + 60000))},
  bars10m: bars, evaluationTimeMs: evalMs}).ownerNov29LowerDegree;

test("six fibs: decision carries the owner's words; switch time after the 12/18 card; before it the three boxes, after it six in order", () => {
  assert.deepEqual([six.ownerQuoteAz, six.degrees, six.status], ["2026-12-21 09:33", ["submicro"], "OWNER_APPROVED"]);
  assert.match(six.ownerQuote, /put all 6 fibs in submicro/);
  assert.ok(T6 > T);
  const b = build(T6 - 60000), r = build(T6 + 60000), s = r.submicro;
  assert.deepEqual(b.submicro.levels.map(l => l.price + K), [7381.75, 7403.5, 7423.5]);
  assert.equal(b.submicro.ceilingLine, undefined);
  assert.deepEqual(s.levels.map(l => [l.key, l.ratio, l.price + K]), [["w5.w1x0382", 0.382, 7368.5], ["w5.w1x0618", 0.618, 7381.75], ["w5.w1x1000", 1, 7403.5],
    ["w5.w1x1272", 1.272, 7419], ["w5.w0w3x0618", 0.618, 7423.5], ["w5.w1x1618", 1.618, 7438.5]]);
  assert.ok(s.levels.every((l, i, a) => i === 0 || a[i - 1].price < l.price));
  assert.ok(s.levels.length === 6 && s.levels.every(l => l.ratio <= 1.618 && l.price < s.w5MaxBelow && l.displayOnly !== true));
  assert.deepEqual([s.levels[5].lastBox, s.levels[5].ceiling], [true, true]);
  assert.match(s.levels[5].label, /LAST box \/ ceiling/);
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]); // the W5 end candidate high 7383.75
  // Ceiling = second structural line; the W2 count-dead line is unchanged.
  assert.deepEqual([s.ceilingLine.price + K, s.ceilingLine.type, s.ceilingLine.timeframe, s.ceilingLine.status, s.ceilingLine.alertOnly], [7438.75, "CLOSE_ABOVE", "10m", "WATCHING", true]);
  assert.match(s.ceilingLine.label, /Count wrong on a 10m close above .* \(W5 would exceed W3\) — owner recounts; alert, not a stop\./);
  assert.deepEqual(s.invalidationLines.map(l => [l.price + K, l.type]), [[7268, "CLOSE_BELOW"], [7438.75, "CLOSE_ABOVE"]]);
  assert.deepEqual([s.readerInvalidation, s.mustHold, s.invalidation, s.countDeadLine, s.killRule], [b.submicro.readerInvalidation, b.submicro.mustHold, b.submicro.invalidation, b.submicro.countDeadLine, b.submicro.killRule]);
  assert.deepEqual([s.publishFromUtc, s.publishedAtUtc, s.ownerDecision.id, s.levelsUpdate.id], [six.effectiveFromUtc, six.effectiveFromUtc, dec.id, six.id]);
  for (const d of ["minor", "minute", "micro", "subminute"]) assert.deepEqual(r[d], b[d], d);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(s)));
});

test("six fibs readers: Engine 3 v7 reads six levels and the W2 line; Engine 29 six levels", () => {
  const t = T6 + 60000, cw = shown(build(t), t);
  assert.deepEqual(cw.ownerNov29LowerDegree.submicro.levels.map(l => l.displayPrice), [7368.5, 7381.75, 7403.5, 7419, 7423.5, 7438.5]);
  assert.equal(cw.ownerNov29LowerDegree.submicro.ceilingLine.displayPrice, 7438.75);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.map(l => l.price), r.invalidation.price, r.invalidation.when], ["W5", "UP", [7368.5, 7381.75, 7403.5, 7419, 7423.5, 7438.5], 7268, "CLOSE_BELOW"]);
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "W5", 6]);
});

test("six fibs touches: a 7434.50 high touches through 7423.50, not 7438.50; the removed ceiling rule (owner 12/21 20:24) never fires, W2 line unchanged", () => {
  const x = touch6([bar(T + 600000, S(7434.5), S(7400), S(7404))]);
  assert.deepEqual(x.submicro.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH"]);
  assert.deepEqual([x.submicro.ceilingLine.status, x.submicro.countWrong], ["WATCHING", undefined]);
  // P1.2 caps W5 only when W3 < W1 (here W3 92.00 > W1 56.75): a 10m close above 7438.75 is no count-wrong alert, even on the #1020 view.
  const c = touch6([bar(T6 + 600000, S(7445), S(7420), S(7440))]);
  assert.deepEqual([c.submicro.status, c.submicro.ceilingLine.status, c.submicro.countWrong, c.submicro.levels[5].status],
    ["SUBMICRO_W5_EXTENDING", "WATCHING", undefined, "TOUCHED"]);
  assert.deepEqual([c.submicro.readerInvalidation.status, c.submicro.countDead], ["WATCHING", undefined]);
});

// Owner 12/21 20:23-20:24 AZ (decision submicro-card-simple-20261221): "Why did you make these cards so confusing? It's confusing Engine 3's
// AI bot." / "Rewrite the submicro card like the rest so its easy to read and not confusing bots". From its switch time the card reads like
// the MINOR card: plain title, PARENT, NEXT, one levels box, plain box labels, ONE structural line; no W5 ceiling anywhere.
const simple = A.document.policyDecisions.find(d => d.id === "submicro-card-simple-20261221");
const TS = Date.parse(simple.effectiveFromUtc);
const touchS = (bars, evalMs = TS + 4 * 3600000) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(TS + 60000))},
  bars10m: bars, evaluationTimeMs: evalMs}).ownerNov29LowerDegree;
const TITLE = "SUBMICRO W5 UP — developing from W4 7346.75; end confirmed only on a 10m close below W4 7346.75 + owner's yes · ESH7 prices (translated from ESZ6 by +63.75)";
const rollTag = c => `${c.contractRoll.toContract || "ESH7"} prices (${c.contractRoll.label})`; // the tag the dashboard appends to the title
const ESH7 = s => s.replace(/\b([67]\d{3}\.\d{2})\b/g, m => (Math.round((Number(m) + K) * 4) / 4).toFixed(2)); // the dashboard's text translation

test("plain card: decision carries the owner's words; before the switch the #1020 card, after it six boxes on ONE ruler (W1 from W4) with plain labels", () => {
  assert.deepEqual([simple.ownerQuoteAz, simple.degrees, simple.status, simple.ownerQuotes.map(q => q.az)], ["2026-12-21 20:24", ["submicro"], "OWNER_APPROVED", ["2026-12-21 20:23", "2026-12-21 20:24", "2026-12-21 20:44"]]);
  assert.match(simple.ownerQuotes[2].quote, /Yes, that's what it should've been the entire time/);
  assert.match(simple.decision, /W1 x 1\.382 7425\.25/);
  assert.match(simple.ownerQuote, /Rewrite the submicro card like the rest/);
  assert.match(simple.decision, /P1\.2 caps W5 only when W3 is shorter than W1; here W3 92\.00 > W1 56\.75/);
  assert.equal(six.cardSimplifiedBy, simple.id);
  assert.ok(TS > T6);
  const b = build(TS - 60000).submicro, r = build(TS + 60000), s = r.submicro;
  assert.ok(b.ceilingLine && /LAST box \/ ceiling/.test(b.levels[5].label)); // earlier view unchanged
  const same = [0, 1, 2, 3, 5]; // box 5 changes ruler (owner 20:44); the other five are unchanged
  assert.deepEqual(same.map(i => [s.levels[i].key, s.levels[i].ratio, s.levels[i].price, s.levels[i].status]), same.map(i => [b.levels[i].key, b.levels[i].ratio, b.levels[i].price, b.levels[i].status]));
  assert.deepEqual([b.levels[4].key, b.levels[4].price + K], ["w5.w0w3x0618", 7423.5]);
  assert.deepEqual([s.levels[4].key, s.levels[4].ratio, s.levels[4].basis, s.levels[4].price + K, s.levels[4].price], ["w5.w1x1382", 1.382, "W1", 7425.25, Math.round((s.w4Low.price + s.w1.length * 1.382) * 4) / 4]);
  assert.deepEqual(s.levels.map(l => l.price + K), [7368.5, 7381.75, 7403.5, 7419, 7425.25, 7438.5]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.basis]), [[0.382, "W1"], [0.618, "W1"], [1, "W1"], [1.272, "W1"], [1.382, "W1"], [1.618, "W1"]]); // one ruler
  assert.ok(s.levels.every((l, i, a) => i === 0 || (a[i - 1].ratio < l.ratio && a[i - 1].price < l.price)));
  assert.deepEqual(s.levels.map(l => l.label), ["W1 × 0.382", "W1 × 0.618", "W1 × 1.000", "W1 × 1.272", "W1 × 1.382", "W1 × 1.618 — last box"]);
  assert.deepEqual(Object.keys(s.levels[0]).sort(), Object.keys(b.levels[0]).sort()); // same level field shape
  assert.ok(s.levels.length === 6 && s.levels.every(l => l.ratio <= 1.618 && l.displayOnly !== true && l.ceiling === undefined));
  assert.deepEqual([s.degree, s.activeWave, s.direction, s.stage, s.status], [b.degree, b.activeWave, b.direction, b.stage, b.status]);
  assert.deepEqual([s.readerInvalidation, s.mustHold, s.invalidation, s.countDeadLine, s.killRule, s.structuralReference, s.structuralReferenceLabel],
    [b.readerInvalidation, b.mustHold, b.invalidation, b.countDeadLine, b.killRule, b.structuralReference, b.structuralReferenceLabel]);
  assert.deepEqual([s.publishFromUtc, s.publishedAtUtc, s.ownerDecision.id, s.cardUpdate.id], [simple.effectiveFromUtc, simple.effectiveFromUtc, dec.id, simple.id]);
  for (const d of ["minor", "minute", "micro", "subminute"]) assert.deepEqual(r[d], build(TS - 60000)[d], d);
});

test("plain card text: title, parent, next, levels box and the one line read as the owner asked; no ceiling field or wording", () => {
  const t = TS + 60000, cw = shown(build(t), t), s = cw.ownerNov29LowerDegree.submicro;
  const title = `${ESH7(s.headline)} · ${rollTag(s)}`;
  assert.equal(title, TITLE);
  assert.ok(title.length <= TITLE.length && title.slice(0, 200).includes("end confirmed only on a 10m close below W4 7346.75"));
  assert.equal(ESH7(s.parentLabel), "MINUTE (i) UP — ends when Submicro W5 ends (owner 12/19)");
  assert.equal(ESH7(s.next.label), "Correction down after W5 — owner's next count");
  assert.equal(ESH7(s.levelsLabel), "SUBMICRO W5 UP — PROJECTIONS FROM W4 7346.75");
  assert.equal(ESH7(s.structuralReferenceLabel), "COUNT DEAD on a 10m close below W2 7268.00: owner recounts (alert; not a stop)");
  for (const k of ["ceilingLine", "invalidationLines", "w5MaxBelow", "countWrong"]) assert.equal(s[k], undefined, k);
  const txt = JSON.stringify({h: s.headline, p: s.parentLabel, n: s.next, e: s.expectedNext, l: s.levelsLabel, lv: s.levels, x: s.structuralReferenceLabel});
  assert.ok(!/W5 < W3|ceiling|must stay below|nothing at or above|STILL EXTENDING|END CANDIDATE|7438\.75/i.test(ESH7(txt)), ESH7(txt));
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(s)));
});

test("plain card readers: Engine 3 v7 reads 6 levels, W5 UP, the 7268.00 line; Engine 29 6 levels", () => {
  const t = TS + 60000, cw = shown(build(t), t);
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.deepEqual([r.wave, r.direction, r.levels.map(l => l.price), r.invalidation.price, r.invalidation.when], ["W5", "UP", [7368.5, 7381.75, 7403.5, 7419, 7425.25, 7438.5], 7268, "CLOSE_BELOW"]);
    assert.deepEqual(r.levels.map(l => l.ratio), [0.382, 0.618, 1, 1.272, 1.382, 1.618]);
    assert.equal(r.expectation.state, "ACTIVE");
  }
  const e = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
  assert.deepEqual([e.available, e.wave, e.levelCount], [true, "W5", 6]);
});

test("plain card touches: the 12/21 07:30 AZ high 7434.50 touches through 7425.25 (W1 x 1.382), not 7438.50", () => {
  const x = touchS([bar(TS - 13 * 3600000, S(7434.5), S(7400), S(7404))]).submicro;
  assert.deepEqual(x.levels.map(l => [l.price + K, l.status]), [[7368.5, "TOUCHED"], [7381.75, "TOUCHED"], [7403.5, "TOUCHED"], [7419, "TOUCHED"], [7425.25, "TOUCHED"], [7438.5, "WATCH"]]);
  assert.equal(x.levels[4].touchEvidence.rule, "BAR_HIGH_AT_OR_ABOVE_LEVEL");
});

test("plain card touches: a 10m close above 7438.75 is NOT count wrong and NOT a kill; title stays plain; W2 close still = count dead", () => {
  const c = touchS([bar(TS + 600000, S(7445), S(7420), S(7440))]).submicro;
  assert.deepEqual([c.status, c.countWrong, c.countDead, c.readerInvalidation.status, c.ceilingLine, c.levels[5].status],
    ["SUBMICRO_W5_EXTENDING", undefined, undefined, "WATCHING", undefined, "TOUCHED"]);
  assert.equal(ESH7(c.headline), TITLE.split(" · ESH7")[0]);
  const t = TS + 4 * 3600000, cw = shown({...build(TS + 60000), submicro: c}, t);
  const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6: true,
    bars10m: [{startMs: TS + 600000, closeTimeMs: TS + 1200000, open: 7440, high: 7445, low: 7420, close: 7440}]});
  assert.deepEqual([r.read, r.expectation.state], [true, "ACTIVE"]);
  const d = touchS([bar(TS + 600000, S(7300), S(7260), S(7267))]).submicro;
  assert.deepEqual([d.status, d.countDead.reason, d.readerInvalidation.status], ["COUNT_DEAD", "SUBMICRO_W5_CLOSE_BELOW_W2", "BROKEN"]);
});
