// Engine 22: Subminute card (owner 2026-12-08 15:03 AZ "update strategy cards subminute", chart; WAVE_RULES P14 "label A-B-C before
// wave 1"), from 22:03Z. After the Minute (ii) low 7209.50: Subminute (A) 7212.25 / (B) 7273.25 / (C) 7212.75 (CANDIDATE), Subminute (1)
// up 7212.75 -> 7272.25, (2) down in motion (owner low so far 7250.50). Only the (2) fibs + hard limit; NEXT (3) row; P5 completion levels;
// count gate: kill 7190.00 (owner invalidation) + must hold 7212.75. The Submicro 1 / 2 count is superseded (neutral Submicro card). Earlier
// views unchanged. Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, FALLBACK_CARD_ANCHORS, SUBMINUTE_ABC_1208_UTC} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, OWNER_INVALIDATION_RESULT, SUBMINUTE_W2_STAGE, SUBMICRO_SUPERSEDED_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateCountGateV1, COUNT_GATE_DEGREES} from "../logic/engine22/gate/countGateV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {normalizeEngine22Submicro} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {pre2203Doc} from "./fixtures/engine22PreRecount20261203.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-subminute-"));
const LIVE = loadOwnerAnchors();
const PRE = (() => { const p = path.join(tmp, "pre2203.json"); fs.writeFileSync(p, JSON.stringify(pre2203Doc(JSON.parse(fs.readFileSync(LIVE.filePath, "utf8"))))); return loadOwnerAnchors({filePath: p}); })();
const T = 600000, ms = s => Date.parse(s);
const PUB = ms(SUBMINUTE_ABC_1208_UTC); // 22:03Z = 15:03 AZ
const START = ms("2026-12-08T21:40:00Z"); // bar after the owner (2) low-so-far bar (14:30 AZ bar closes 21:40Z)
// Synthetic 10m tape from 21:40Z: chop low 7252 / close 7256 / high 7262; `marks` = {barStartIso: low | [low, close] | {low, close, high}}.
const tape = (marks = {}, until = "2026-12-09T01:00:00Z") => {
  const out = [], byMs = Object.fromEntries(Object.entries(marks).map(([k, v]) => [ms(k), v]));
  for (let t = START; t < ms(until); t += T) {
    const d = byMs[t];
    const o = d === undefined ? {} : typeof d === "number" ? {low: d, close: d + 4} : Array.isArray(d) ? {low: d[0], close: d[1]} : d;
    const low = o.low ?? 7252, close = o.close ?? 7256, high = o.high ?? Math.max(7262, close);
    out.push({time: t / 1000, open: 7256, high, low, close});
  }
  return out;
};
const upTo = (bars, t) => bars.filter(x => x.time * 1000 + T <= t);
const view = (t, bars, {anchors = LIVE, storePath = null} = {}) => {
  const b = upTo(bars, t), px = b.length ? b[b.length - 1].close : 7256;
  const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors})},
    currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath});
  return applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: anchors});
};
const cards = v => v.ownerNov29LowerDegree;
const gate = (v, bars, t) => evaluateCountGateV1({cards: cards(v), contractGuard: {status: "OK"}, bars10m: upTo(bars, t), evaluationTimeMs: t, stored: {kills: {}},
  session: () => ({open: true, openedAtMs: null})}).gate;
const deg = (g, d) => g.degreesChecked.find(x => x.degree === d);
const px = list => list.map(l => [l.ratio, l.price]);

test("owner anchors: Subminute A / B / C / (1) / (2) in force only from 22:03Z; Submicro 1 / 2 points superseded then; fallback and decision present", () => {
  assert.equal(SUBMINUTE_ABC_1208_UTC, "2026-12-08T22:03:00Z");
  assert.deepEqual([LIVE.valid, LIVE.errors, PRE.valid, PRE.errors], [true, [], true, []]);
  const before = LIVE.cardAnchorsAt(PUB - 1), after = LIVE.cardAnchorsAt(PUB);
  assert.equal(before["subminute.a.low"], undefined);
  assert.deepEqual([before["submicro.s1.high"].price, before["submicro.s2.low"].price], [7273.25, 7244.75]);
  assert.deepEqual([after["submicro.s1.high"], after["submicro.s2.low"]], [undefined, undefined]);
  const p = r => [after[r].price, after[r].dateAz, after[r].timeAz];
  assert.deepEqual(["subminute.a.low", "subminute.b.high", "subminute.c.low", "subminute.w1.high", "subminute.w2.low"].map(p),
    [[7212.25, "2026-12-07", "17:00"], [7273.25, "2026-12-08", "02:00"], [7212.75, "2026-12-08", "09:00"], [7272.25, "2026-12-08", "13:00"], [7250.5, "2026-12-08", "14:30"]]);
  assert.deepEqual([after["subminute.w2.low"].runningPoint, after["subminute.w2.low"].ownerDrawn], [true, {w2: 7228, w3: 7331, w4: 7303}]);
  assert.equal(after["subminute.a.low"].ownerQuote, "update strategy cards subminute");
  assert.equal(after["minute.w2.invalidation"].price, 7190); // unchanged
  // The Subminute points end at 12/09 17:51Z (owner 12/09 10:06 AZ: Subminute = (0); engine22SubmicroAbcdeWait20261209.test.js).
  assert.equal(FALLBACK_CARD_ANCHORS["subminute.c.low"], undefined);
  assert.equal(LIVE.cardAnchorsAt(PUB)["subminute.c.low"].price, 7212.75);
  const doc = JSON.parse(fs.readFileSync(LIVE.filePath, "utf8"));
  assert.ok(doc.policyDecisions.some(x => x.id === "subminute-abc-before-wave-1-20261208" && x.decision.includes("update strategy cards subminute")));
  // Fail closed: ownerDrawn only on the running (2) point, numbers only.
  const bad = JSON.parse(JSON.stringify(doc));
  bad.anchors.find(x => x.cardRole === "subminute.c.low").ownerDrawn = {w2: 7228};
  const f = path.join(tmp, "bad.json"); fs.writeFileSync(f, JSON.stringify(bad));
  assert.ok(loadOwnerAnchors({filePath: f}).errors.includes("OWNER_DRAWN_INVALID:subminute.c.low"));
  // The Subminute points need the (ii) C low (chain): without it none is in force.
  const noC = JSON.parse(JSON.stringify(doc));
  noC.anchors = noC.anchors.filter(x => x.cardRole !== "minute.w2.c.low" && x.cardRole !== "minute.w2.invalidation");
  const g = path.join(tmp, "noC.json"); fs.writeFileSync(g, JSON.stringify(noC));
  assert.equal(loadOwnerAnchors({filePath: g}).cardAnchorsAt(PUB)["subminute.a.low"], undefined);
});

test("before 22:03Z unchanged: cards, gate and Engine 3/4 reader byte-identical to the file without the 15:03 AZ change", () => {
  for (const t of [ms("2026-12-08T16:00:00Z"), PUB - 60000]) {
    const bars = tape();
    const a = view(t, bars), b = view(t, bars, {anchors: PRE});
    assert.equal(JSON.stringify(cards(a)), JSON.stringify(cards(b)));
    assert.equal(cards(a).subminute, undefined);
    assert.equal(JSON.stringify(gate(a, bars, t)), JSON.stringify(gate(b, bars, t)));
    const r = v => readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: t, bars10m: [], r6: true});
    assert.equal(JSON.stringify(r(a)), JSON.stringify(r(b)));
    assert.equal(cards(a).submicro.stage, "W2_DOWN_AFTER_W1_UP_CANDIDATE");
  }
});

test("from 22:03Z: Subminute card = A-B-C (candidate), (1) up, (2) in motion with only its own fibs, hard limit 7212.75, NEXT (3) row, owner drawing notes", () => {
  const s = cards(view(PUB, tape())).subminute;
  assert.deepEqual([s.degree, s.activeWave, s.direction, s.stage, s.status, s.noExecution, s.noPermissionCreated, s.publishFromUtc],
    ["subminute", "W2", "DOWN", SUBMINUTE_W2_STAGE, "W2_IN_PROGRESS", true, true, "2026-12-08T22:03:00Z"]);
  assert.equal(s.headline, "SUBMINUTE (A) 7212.25 · (B) 7273.25 · (C) 7212.75 (CANDIDATE) — (1) UP 7212.75 → 7272.25 (59.50 pts, candidate) — (2) DOWN in motion");
  assert.deepEqual([s.abc.a.price, s.abc.b.price, s.abc.c.price, s.abc.status, s.abc.a.status, s.abc.rule], [7212.25, 7273.25, 7212.75, "CANDIDATE", "CANDIDATE", "P14_ABC_BEFORE_WAVE_1"]);
  assert.deepEqual([s.w1.low.price, s.w1.high.price, s.w1.length, s.w1Status], [7212.75, 7272.25, 59.5, "CANDIDATE"]);
  // Only the (2) retracement of (1) (59.50 pts), rounded to 0.25; 0.236 reached by the owner low so far 7250.50.
  assert.deepEqual(px(s.levels), [[0.236, 7258.25], [0.382, 7249.5], [0.5, 7242.5], [0.618, 7235.5], [0.786, 7225.5]]);
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  assert.equal(s.levels[0].touchEvidenceType, "OWNER_W2_LOW_SO_FAR");
  assert.deepEqual([s.hardLimit.price, s.hardLimit.rule], [7212.75, "W2_NEVER_BEYOND_W1_START"]);
  // NEXT: (3) up = (2) low + 59.50 x 1.0 / 1.272 / 1.618 / 2.0 / 2.618 (from 7250.50); must exceed 7272.25.
  assert.deepEqual(px(s.next.levels), [[1, 7310], [1.272, 7326.25], [1.618, 7346.75], [2, 7369.5], [2.618, 7406.25]]);
  assert.deepEqual([s.next.fromLow, s.next.mustExceed.price, s.next.wave], [7250.5, 7272.25, "(3)"]);
  assert.equal(s.ownerDrawn.w2.label, "owner drawn (2) ≈ 7228 (between 0.618 7235.50 and 0.786 7225.50)");
  assert.equal(s.next.note, "owner drawn (3) ≈ 7331; owner drawn (4) ≈ 7303");
  // P5 completion levels for the (C) end.
  const c = s.completionLevels;
  assert.deepEqual([c.mustHold.price, c.bestZone.high, c.bestZone.low, c.deepest.price, c.break.price, c.confirmLine.price, c.patternDies.price, c.status, c.provisional],
    [7212.75, 7242.5, 7235.5, 7225.5, 7272.25, 7273.25, 7190, "HOLDING", false]);
  // Owner 12/08 16:43 AZ "use 7190 current line": the A-B-C dies on a close below the owner line, not below (A).
  assert.equal(c.patternDies.ownerQuote, "use 7190 current line");
  // Lines the count gate reads.
  assert.deepEqual([s.killRule.price, s.killRule.type, s.killRule.timeframe, s.killRule.armedFromUtc, s.killRule.alternate, s.killRule.ownerOverride.price],
    [7190, "CLOSE_BELOW", "10m", "2026-12-08T22:03:00Z", OWNER_INVALIDATION_RESULT, 7190]);
  // The (C) low is the wave-1 must hold for display / P5 only: named w1MustHold so the count gate never reads it.
  assert.equal(s.mustHold, undefined);
  assert.deepEqual([s.w1MustHold.price, s.w1MustHold.type, s.w1MustHold.armedFromUtc, s.w1MustHold.status, s.w1MustHold.stopsNewTrades, s.w1MustHold.displayOnly],
    [7212.75, "CLOSE_BELOW", "2026-12-08T22:03:00Z", "WATCHING", false, true]);
});

test("from 22:03Z: Submicro card neutral (superseded), Minute (iii) card unchanged apart from the inner-degree label", () => {
  const v = view(PUB, tape()), before = view(PUB - 60000, tape());
  const sm = cards(v).submicro;
  assert.deepEqual([sm.stage, sm.activeWave, sm.direction, sm.levels, sm.next.levels, sm.readerRedirect, sm.killRule, sm.hardLimit, sm.mustHold],
    [SUBMICRO_SUPERSEDED_STAGE, null, null, [], [], "subminute", undefined, undefined, undefined]);
  assert.equal(sm.headline, "Submicro: owner count superseded by Subminute A-B-C (owner 12/08 15:03); Submicro waves inside Subminute (2) not labelled");
  // The Minute (ii) C wave end of #662 rides along unchanged (scope, leg id, price).
  assert.deepEqual([sm.waveEnd.scope, sm.waveEnd.legId, sm.waveEnd.price], [cards(before).submicro.waveEnd.scope, cards(before).submicro.waveEnd.legId, cards(before).submicro.waveEnd.price]);
  const m = cards(v).minute, mb = cards(before).minute;
  assert.equal(m.stage, mb.stage);
  assert.deepEqual([px(m.levels), m.mustHold.price, m.killRule.price, m.headline], [px(mb.levels), 7190, 6982.5, mb.headline]);
  assert.equal(m.innerDegree.degree, "subminute");
});

test("(2) running low on closed 10m bars: 0.382 / 0.5 touched at the bar close (never before), NEXT recomputed, completion TOUCHED", () => {
  const bars = tape({"2026-12-08T22:30:00Z": [7241, 7246]});
  const early = cards(view(ms("2026-12-08T22:40:00Z") - 1, bars)).subminute;
  assert.deepEqual(early.levels.map(l => l.status), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]);
  const s = cards(view(ms("2026-12-08T22:40:00Z"), bars)).subminute;
  assert.deepEqual(s.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH"]);
  assert.deepEqual([s.levels[1].touchedAt, s.levels[1].touchEvidenceType, s.w2LowRunning.price], ["2026-12-08T22:40:00Z", "ES_10M_COMPLETED_OHLC", 7241]);
  assert.deepEqual(px(s.next.levels), [[1, 7300.5], [1.272, 7316.75], [1.618, 7337.25], [2, 7360], [2.618, 7396.75]]);
  assert.equal(s.next.label, "NEXT: Subminute (3) up from the (2) low 7241.00 = low + 59.50 x RATIO (recomputed from the running low)");
  assert.deepEqual([s.completionLevels.status, s.completionLevels.runningLow], ["TOUCHED", 7241]);
  // Deeper than 0.786 (still above the must hold) = DEEP.
  const d = cards(view(ms("2026-12-08T22:40:00Z"), tape({"2026-12-08T22:30:00Z": [7220, 7224]}))).subminute;
  assert.equal(d.completionLevels.status, "DEEP");
});

test("wick below 7212.75 (close held): display must hold BREACHED_BY_WICK flag, NEXT hidden; gate OK", () => {
  const bars = tape({"2026-12-08T23:00:00Z": [7211, 7216]});
  const t = ms("2026-12-08T23:10:00Z");
  const v = view(t, bars), s = cards(v).subminute;
  assert.deepEqual([s.w1MustHold.status, s.w1MustHold.wickBreach.low, s.status, s.next.levels, s.next.notValid, s.completionLevels.status],
    ["BREACHED_BY_WICK", 7211, "MUST_HOLD_BREACHED_BY_WICK", [], true, "BREACHED_BY_WICK"]);
  assert.ok(s.flags.some(f => f.type === "MUST_HOLD_BREACHED_BY_WICK" && f.line === 7212.75));
  const g = gate(v, bars, t);
  assert.deepEqual([g.status, deg(g, "subminute").state, deg(g, "subminute").mustHold], ["OK", "OK", undefined]);
});

test("10m close below 7212.75 (above 7190): C extending, Subminute count void, owner to set the new (C) — NOT a gate kill (owner 12/08 16:43 AZ)", () => {
  for (const [lo, cl] of [[7212.5, 7212.5], [7205, 7208]]) { // above and below (A) 7212.25: both only void, never a kill
    const bars = tape({"2026-12-08T23:00:00Z": [lo, cl]});
    const close = ms("2026-12-08T23:10:00Z");
    const v = view(close, bars), s = cards(v).subminute;
    assert.deepEqual([s.w1MustHold.status, s.w1MustHold.brokenAtUtc, s.status, s.expectedNext.active, s.levels, s.next.levels, s.countVoid.notAKill, s.killRule.firedAtUtc],
      ["BROKEN", "2026-12-08T23:10:00Z", "SUBMINUTE_COUNT_VOID_C_EXTENDING", false, [], [], true, undefined]);
    assert.equal(s.headline, `SUBMINUTE COUNT VOID — (C) EXTENDING (C low so far ${lo.toFixed(2)}); owner to set the new (C)`);
    assert.equal(s.voidedLevels.length, 5);
    assert.equal(s.abc.patternDead, undefined);
    assert.equal(s.completionLevels.status, "BROKEN");
    const g = gate(v, bars, close);
    assert.deepEqual([g.status, deg(g, "subminute").state, deg(g, "minute").state], ["OK", "OK", "OK"]);
    assert.equal(deg(gate(v, bars, close + 120000), "subminute").state, "OK");
  }
});

test("10m close below 7190: Subminute kill fired, Minute must hold BROKEN (one evaluation drives both); gate KILLED on both", () => {
  const bars = tape({"2026-12-08T23:00:00Z": [7187, 7189]});
  const close = ms("2026-12-08T23:10:00Z");
  const v = view(close, bars), s = cards(v).subminute, m = cards(v).minute;
  assert.deepEqual([s.killRule.firedAtUtc, s.killRule.firedBar.close, s.status], ["2026-12-08T23:10:00Z", 7189, "KILLED_PARENT_C_NOT_DONE"]);
  assert.match(s.headline, /^OWNER INVALIDATION 7190\.00 BROKEN — Minute \(ii\) C not done \/ count wrong, owner to recount/);
  assert.deepEqual([m.mustHold.status, m.status], ["BROKEN", "C_NOT_DONE"]);
  assert.deepEqual([s.abc.status, s.abc.patternDead.close], ["DEAD", 7189]); // the owner line kills the A-B-C
  const g = gate(v, bars, close);
  assert.deepEqual([g.status, deg(g, "minute").state, deg(g, "subminute").state, deg(g, "submicro").state], ["KILLED", "KILLED", "KILLED", "NOT_LIVE"]);
});

test("close above B 7273.25 after the (2) low: P14 confirm line seen (5 up + owner confirm still needed); completion CROSSED; never confirmed", () => {
  const bars = tape({"2026-12-08T23:30:00Z": {low: 7262, high: 7276, close: 7274}});
  const s = cards(view(ms("2026-12-08T23:40:00Z"), bars)).subminute;
  assert.deepEqual([s.abc.confirm.status, s.abc.confirm.closeAbove.close, s.completionLevels.status, s.abc.status], ["CLOSE_ABOVE_B_SEEN", 7274, "CROSSED", "CANDIDATE"]);
});

test("Engines 3 / 4 shared reader: after 22:03Z reads the Subminute (2) (redirect); invalidation 7190.00; a close below 7212.75 = count void -> no LONG", () => {
  const read = (t, bars) => readSubmicroCard({engine22WaveStrategy: {currentWavelength: view(t, bars)}, now: t, bars10m: upTo(bars, t).map(b => ({startMs: b.time * 1000, closeTimeMs: b.time * 1000 + T, close: b.close})), r6: true});
  const r = read(PUB, tape());
  assert.deepEqual([r.read, r.readFrom, r.wave, r.direction, r.expectedSide, r.expectation.state, r.invalidation.price, r.nextLevel.price],
    [true, "subminute", "W2", "DOWN", "LONG", "ACTIVE", 7190, 7249.5]);
  assert.equal(r.invalidation.countVoidLine, 7212.75);
  assert.match(r.source, /ownerNov29LowerDegree\.subminute$/);
  assert.equal(r.headline, "SUBMINUTE W2 DOWN DEVELOPING — W2 LOW NOT ESTABLISHED");
  assert.equal(r.waveEnd.scope, "MINUTE_W2_C"); // kept wave end still read from the Submicro card
  const broken = read(ms("2026-12-08T23:10:00Z"), tape({"2026-12-08T23:00:00Z": [7212.5, 7212.5]}));
  assert.deepEqual([broken.expectation.state, broken.expectation.reason, broken.expectedSide, broken.invalidation.brokenAt], ["CANCELLED", "ENGINE22_SUBMINUTE_COUNT_VOID", null, null]);
  const killed = read(ms("2026-12-08T23:10:00Z"), tape({"2026-12-08T23:00:00Z": [7187, 7189]}));
  assert.deepEqual([killed.expectation.reason, killed.invalidation.brokenAt], ["INVALIDATION_BROKEN_10M_CLOSE", "2026-12-08T23:10:00.000Z"]);
  // Neutral Submicro card without a readable Subminute card: not read (no expectation).
  const v = view(PUB, tape());
  const noSub = {...v, ownerNov29LowerDegree: {...cards(v), subminute: null}};
  assert.equal(readSubmicroCard({engine22WaveStrategy: {currentWavelength: noSub}, now: PUB, r6: true}).reasonIfNot, "SUBMICRO_SUPERSEDED_SUBMINUTE_CARD_NOT_READABLE");
  // The older normalizer (Engine 3 rule 13 / Engine 4 submicroContext) gives the same answer as before 22:03Z.
  const norm = t => { const x = normalizeEngine22Submicro({engine22WaveStrategy: {currentWavelength: view(t, tape())}, now: t}); delete x.seen; return x; };
  assert.deepEqual(norm(PUB), norm(PUB - 60000));
});

test("count gate: Subminute checked in ladder order; owner Subminute expected but card missing = UNKNOWN (stand down)", () => {
  assert.deepEqual([...COUNT_GATE_DEGREES], ["minor", "minute", "subminute", "micro", "submicro"]);
  const bars = tape(), t = PUB + 20 * 60000, v = view(t, bars);
  const g = gate(v, bars, t);
  assert.deepEqual([g.status, deg(g, "subminute").killLine, deg(g, "subminute").watchFromUtc, deg(g, "subminute").mustHold],
    ["OK", 7190, "2026-12-08T22:03:00Z", undefined]);
  const missing = evaluateCountGateV1({cards: {...cards(v), subminute: null}, contractGuard: {status: "OK"}, bars10m: upTo(bars, t), evaluationTimeMs: t, stored: {kills: {}},
    session: () => ({open: true, openedAtMs: null})}).gate;
  assert.deepEqual([missing.status, missing.reasons], ["UNKNOWN", ["OWNER_CARD_MISSING:subminute"]]);
});

test("Engine 6 permission byte-identical across the 15:03 AZ change", () => {
  const v = view(PUB, tape()), b = view(PUB - 60000, tape());
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
});

// ---- Sentinel #701 fixes ----
import {markContractGuardV1, applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";

test("Sentinel #701-1: redirected read fails closed on the card's own state (count void / kill fired), also with no bars or bars one behind", () => {
  const bars = tape({"2026-12-08T23:00:00Z": [7212.5, 7212.5]});
  const close = ms("2026-12-08T23:10:00Z"), v = view(close, bars);
  const rd = b => readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: close, bars10m: b, r6: true});
  const behind = upTo(bars, close - T).map(b => ({startMs: b.time * 1000, closeTimeMs: b.time * 1000 + T, close: b.close}));
  for (const r of [rd([]), rd(behind)]) assert.deepEqual([r.read, r.expectation.state, r.expectation.reason, r.expectedSide], [true, "CANCELLED", "ENGINE22_SUBMINUTE_COUNT_VOID", null]);
  // Kill fired / A-B-C dead / broken status without a time: also cancelled.
  const pack = cards(v), m = pack.subminute;
  const with_ = sm => readSubmicroCard({engine22WaveStrategy: {currentWavelength: {...v, ownerNov29LowerDegree: {...pack, subminute: sm}}}, now: close, bars10m: [], r6: true}).expectation.reason;
  const clean = {...m, w1MustHold: {...m.w1MustHold, status: "WATCHING", brokenAtUtc: undefined}, countVoid: undefined, status: "W2_IN_PROGRESS"};
  assert.equal(with_({...clean, killRule: {...m.killRule, firedAtUtc: "2026-12-08T23:10:00Z"}}), "ENGINE22_SUBMINUTE_KILL_FIRED");
  assert.equal(with_({...clean, status: "SUBMINUTE_COUNT_VOID_C_EXTENDING"}), "ENGINE22_SUBMINUTE_COUNT_BROKEN");
  assert.equal(with_({...clean, killRule: {...m.killRule, firedAtUtc: "2026-12-08T23:20:00Z"}}), null); // fired after now: not seen yet
});

test("Sentinel #701-2: contract roll — guard and display cover the Subminute card; reader fails closed on a contract mismatch", () => {
  const v = view(PUB, tape());
  const guard = {status: "CONTRACT_MISMATCH", barContract: "ESH7", anchorContract: "ESZ6"};
  const marked = markContractGuardV1(v, guard);
  assert.deepEqual([cards(marked).subminute.contractGuard.status, cards(marked).submicro.contractGuard.status], ["CONTRACT_MISMATCH", "CONTRACT_MISMATCH"]);
  const rd = w => readSubmicroCard({engine22WaveStrategy: {currentWavelength: w}, now: PUB, r6: true});
  assert.deepEqual([rd(marked).read, rd(marked).reasonIfNot], [false, "ENGINE22_CONTRACT_MISMATCH"]);
  // The roll as it stood 12/13-12/15 (translation ON); owner 12/15 turned it off (owner chart numbers, engine22ContractRollEsz6Esh7.test.js).
  const d1214 = JSON.parse(JSON.stringify(LIVE.document));
  delete d1214.contractRoll.ownerChartNumbers; delete d1214.contractRoll.ownerChartNumbersNote; d1214.contractRoll.translationEnabled = true;
  const p1214 = path.join(tmp, "anchors-roll-1214.json"); fs.writeFileSync(p1214, JSON.stringify(d1214));
  const shown = applyContractRollDisplayV1({currentWavelength: v, ownerAnchors: loadOwnerAnchors({filePath: p1214}), evaluationTimeMs: ms("2026-12-14T00:00:00Z"), guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6"}});
  // Owner approved the roll on 2026-12-13 (+63.75): the Subminute card is translated for display (prices kept).
  assert.equal(cards(shown).subminute.contractRoll.status, "TRANSLATED");
  // Owner 12/14 (Engine 3 #860): a TRANSLATED, owner-approved card is read on its displayPrice (the prices on the owner's card).
  const rs = readSubmicroCard({engine22WaveStrategy: {currentWavelength: shown}, now: PUB, r6: true});
  assert.equal(rs.reasonIfNot, null);
  assert.equal(rs.contractRoll.translated, true);
  // Same contract: read as before.
  assert.equal(rd(v).read, true);
});

test("Sentinel #701-4: close above B / CROSSED stored (60 s rule) and kept when the bar leaves the window", () => {
  const store = path.join(tmp, "touch-subminute.json");
  const bars = tape({"2026-12-08T23:30:00Z": {low: 7262, high: 7276, close: 7274}});
  const close = ms("2026-12-08T23:40:00Z");
  view(close + 30000, bars, {storePath: store});
  assert.ok(!fs.readFileSync(store, "utf8").includes('"close":7274')); // not stored before close + 60 s
  view(close + 60000, bars, {storePath: store});
  assert.ok(fs.readFileSync(store, "utf8").includes('"close":7274'));
  const later = cards(view(ms("2026-12-09T03:00:00Z"), [], {storePath: store})).subminute;
  assert.deepEqual([later.abc.confirm.status, later.completionLevels.status], ["CLOSE_ABOVE_B_SEEN", "CROSSED"]);
});

test("Sentinel #701-5: Subminute kill never fires before its armedFromUtc (22:03Z); the Minute must hold still breaks", () => {
  const bars = tape({"2026-12-08T21:40:00Z": [7187, 7189]}); // closes 21:50Z, before 22:03Z
  const v = view(ms("2026-12-08T22:10:00Z"), bars), s = cards(v).subminute;
  assert.equal(s.killRule.firedAtUtc, undefined);
  assert.equal(cards(v).minute.mustHold.status, "BROKEN");
});
