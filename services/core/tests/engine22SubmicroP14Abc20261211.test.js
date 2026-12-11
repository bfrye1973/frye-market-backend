// Engine 22: Submicro P14 A-B-C after the Minute (ii) low (owner 2026-12-11 06:05 AZ "i agree … have them put that in submicro strategy
// card so system knows whats going on. once thats in ai bot can start doing its job"), from 13:05Z. A 6990.50 (= Minute (ii) end
// CANDIDATE) / B 7083.25 / C retest in progress; C retest levels 0.5 / 0.618 / 0.786 of A -> B; must hold A; P14 confirm above B; bear case
// (P4); one stop line = A: 10m close below 6990.50 stops new trades (P14(d), P10 / P5.5; Sentinel #726; owner to confirm vs 6982.50). The retired 7190 kill no longer applies: the count gate is OK again with a
// live owner count and no kill fired. Earlier views unchanged. Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, FALLBACK_CARD_ANCHORS, P14_1211_UTC} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, SUBMICRO_P14_C_RETEST_STAGE, MINUTE_W2_END_P14_A_STAGE, SUBMINUTE_NO_COUNT_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {evaluateStandDownV1} from "../logic/engine22/gate/standDownV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {collectStatusElementsV1, diffStatusV1} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {readSubmicroCard, normalizeEngine22Submicro, normalizeEngine22Fib} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {pre1305Doc} from "./fixtures/engine22PreRecount20261203.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-p14-"));
const LIVE = loadOwnerAnchors();
const docOf = () => JSON.parse(fs.readFileSync(LIVE.filePath, "utf8"));
const fileOf = (name, d) => { const p = path.join(tmp, name); fs.writeFileSync(p, JSON.stringify(d)); return loadOwnerAnchors({filePath: p}); };
const PRE = fileOf("pre1305.json", pre1305Doc(docOf()));
const T = 600000, ms = s => Date.parse(s);
const PUB = ms(P14_1211_UTC); // 13:05Z = 06:05 AZ
const START = ms("2026-12-11T12:00:00Z"); // B bar close (04:50 AZ bar)
const Q = "i agree … have them put that in submicro strategy card so system knows whats going on. once thats in ai bot can start doing its job.";
// Synthetic 10m tape from the B bar close: chop low 7050 / close 7060 / high 7075; `marks` = {barStartIso: [low, close] | {low, close, high}}.
const tape = (marks = {}, until = "2026-12-11T21:00:00Z", from = START) => {
  const out = [], byMs = Object.fromEntries(Object.entries(marks).map(([k, v]) => [ms(k), v]));
  for (let t = from; t < ms(until); t += T) {
    const d = byMs[t], o = d === undefined ? {} : Array.isArray(d) ? {low: d[0], close: d[1]} : d;
    out.push({time: t / 1000, open: 7060, high: o.high ?? Math.max(7075, o.close ?? 7060), low: o.low ?? 7050, close: o.close ?? 7060});
  }
  return out;
};
const upTo = (bars, t) => bars.filter(x => x.time * 1000 + T <= t);
const view = (t, bars, {anchors = LIVE, storePath = null} = {}) => {
  const b = upTo(bars, t), px = b.length ? b[b.length - 1].close : 7060;
  const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors})},
    currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath});
  return applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: anchors});
};
const cards = v => v.ownerNov29LowerDegree;
const gateRun = (v, bars, t, stored = {kills: {}}) => evaluateCountGateV1({cards: cards(v), contractGuard: {status: "OK"}, bars10m: upTo(bars, t), evaluationTimeMs: t, stored,
  session: () => ({open: true, openedAtMs: null})});
const gate = (v, bars, t, stored) => gateRun(v, bars, t, stored).gate;
const deg = (g, d) => g.degreesChecked.find(x => x.degree === d);
const rd = (v, t, bars = []) => readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: t, r6: true,
  bars10m: upTo(bars, t).map(b => ({startMs: b.time * 1000, closeTimeMs: b.time * 1000 + T, close: b.close}))});

test("owner anchors: P14 A / B and the one stop line in force only from 13:05Z with the owner quote; 7209.50 / 7190 / A-B-C-D-E end", () => {
  assert.equal(P14_1211_UTC, "2026-12-11T13:05:00Z");
  assert.deepEqual([LIVE.valid, LIVE.errors, PRE.valid, PRE.errors], [true, [], true, []]);
  const before = LIVE.cardAnchorsAt(PUB - 1), after = LIVE.cardAnchorsAt(PUB);
  for (const r of ["submicro.p14.a.low", "submicro.p14.b.high", "minute.w2.stop.line"]) { assert.equal(before[r], undefined, r); assert.deepEqual([after[r].ownerQuote, after[r].ownerQuoteAz], [Q, "2026-12-11 06:05"], r); }
  assert.deepEqual([after["submicro.p14.a.low"].price, after["submicro.p14.a.low"].dateAz, after["submicro.p14.a.low"].timeAz, after["submicro.p14.a.low"].waveEndStatus], [6990.5, "2026-12-11", "01:20", "CANDIDATE"]);
  assert.deepEqual([after["submicro.p14.b.high"].price, after["submicro.p14.b.high"].timeAz], [7083.25, "04:50"]);
  const sl = after["minute.w2.stop.line"];
  assert.deepEqual([sl.price, sl.lineType, sl.ownerToConfirm, sl.ownerAlternatePrice], [6990.5, "INVALIDATION_10M_CLOSE_BELOW", true, 6982.5]);
  for (const r of ["minute.w2.c.low", "minute.w2.invalidation", "submicro.tri.a.low", "submicro.tri.e.low"]) { assert.ok(before[r], r); assert.equal(after[r], undefined, r); }
  assert.equal(FALLBACK_CARD_ANCHORS["minute.w2.stop.line"].price, 6990.5);
  assert.ok(docOf().policyDecisions.find(x => x.id === "submicro-p14-abc-after-minute-ii-low-20261211").decision.includes("0.5 7037.00"));
  assert.ok(docOf().policyDecisions.some(x => x.id === "submicro-p14-abc-after-minute-ii-low-20261211" && x.decision.includes(Q)));
  const d = docOf(); delete d.anchors.find(x => x.cardRole === "submicro.p14.b.high").ownerQuote;
  assert.ok(fileOf("noquote.json", d).errors.includes("OWNER_QUOTE_MISSING:submicro.p14.b.high")); // P15.4
});

test("before 13:05Z unchanged: cards, gate, fibLevels and Engine 3/4 reader byte-identical to the file without the 06:05 AZ change", () => {
  for (const t of [ms("2026-12-10T20:00:00Z"), PUB - 60000]) {
    const bars = tape({}, "2026-12-11T21:00:00Z", ms("2026-12-10T18:00:00Z"));
    const a = view(t, bars), b = view(t, bars, {anchors: PRE});
    assert.equal(JSON.stringify(cards(a)), JSON.stringify(cards(b)));
    assert.equal(JSON.stringify(gate(a, bars, t)), JSON.stringify(gate(b, bars, t)));
    assert.equal(JSON.stringify(waveReadFibLevelsV1(a)), JSON.stringify(waveReadFibLevelsV1(b)));
    assert.equal(JSON.stringify(rd(a, t)), JSON.stringify(rd(b, t)));
  }
});

test("from 13:05Z: Submicro card = P14 A-B-C, C retest levels of A -> B, must hold A, P14 confirm, bear case, stop line (owner to confirm)", () => {
  const s = cards(view(PUB, tape())).submicro;
  assert.equal(s.stage, SUBMICRO_P14_C_RETEST_STAGE);
  assert.equal(s.headline, "SUBMICRO — P14 A-B-C after the Minute (ii) low: A 6990.50 · B 7083.25 · C retest in progress (higher low due) — CANDIDATE");
  assert.deepEqual([s.activeWave, s.direction, s.status, s.countStatus, s.publishFromUtc], ["C", "DOWN", "C_RETEST_IN_PROGRESS", "CANDIDATE_OWNER_CONFIRMS", P14_1211_UTC]);
  assert.deepEqual([s.abc.a.price, s.abc.a.timeAz, s.abc.b.price, s.abc.b.timeAz, s.abc.c.status, s.abc.status], [6990.5, "01:20", 7083.25, "04:50", "IN_PROGRESS", "CANDIDATE"]);
  // One list: retrace of A -> B (92.75). 0.5 = 7036.875 -> 7037.00 by the established 0.25 rounding of the Fib engine.
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price, l.status]), [[0.5, 7037, "WATCH"], [0.618, 7026, "WATCH"], [0.786, 7010.25, "WATCH"]]);
  assert.deepEqual([s.abLeg.length, s.hardLimit.price, s.w1MustHold.price, s.w1MustHold.stopsNewTrades], [92.75, 6990.5, 6990.5, true]);
  assert.match(s.w1MustHold.label, /10m close below = pattern dead, Minute \(ii\) still running/);
  assert.deepEqual([s.abc.confirm.price, s.abc.confirm.type, s.abc.confirm.status, s.abc.confirm.ownerConfirms], [7083.25, "FIVE_WAVES_UP_AND_CLOSE_ABOVE", "NOT_YET", true]);
  assert.match(s.abc.confirm.label, /Wave 1 starts at C, never at A/);
  assert.deepEqual([s.bearCase.principle, s.bearCase.status, s.bearCase.weakensOn.price], ["P4", "ACTIVE", 7083.25]);
  assert.equal(s.bearCase.label, "Bear case: Minute (ii) still running (C extending); a 10m close above B 7083.25 weakens it");
  assert.deepEqual([s.killRule.price, s.killRule.type, s.killRule.timeframe, s.killRule.armedFromUtc, s.killRule.ownerToConfirm, s.killRule.status, s.killRule.stopLine.structuralHardLimit],
    [6990.5, "CLOSE_BELOW", "10m", P14_1211_UTC, true, "OWNER_TO_CONFIRM", 6982.5]);
  assert.equal(s.killRule.label, "STOP-NEW-TRADES LINE: 10m close below 6990.50 (A, the must hold) — owner to confirm (6990.50 vs 6982.50) = pattern dead — Minute (ii) still running: no new trades until the owner recounts");
  assert.deepEqual([s.expectedNext.wave, s.expectedNext.direction, s.next.levels], ["W1", "UP", []]);
  assert.ok(!/A-B-C-D-E|waiting on direction|7190/i.test(JSON.stringify({h: s.headline, l: s.levelsLabel, k: s.killRule.label}))); // stale content gone
  assert.equal(s.triangle, undefined);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(s)) && s.noExecution === true && s.noPermissionCreated === true);
});

test("from 13:05Z: Minute card = (ii) end CANDIDATE 6990.50 (P14 A), hard limit / kill 6982.50 unchanged, (iii) not started; Subminute (0)", () => {
  const v = view(PUB, tape()), m = cards(v).minute;
  assert.equal(m.stage, MINUTE_W2_END_P14_A_STAGE);
  assert.equal(m.headline, "MINUTE (ii) END CANDIDATE 6990.50 (P14 A) — (iii) NOT STARTED UNTIL THE P14 CONFIRM");
  assert.deepEqual([m.activeWave, m.status, m.waveEnd.status, m.waveEnd.price, m.waveEnd.publishedAtUtc, m.hardLimit.price, m.killRule.price], ["W2", "CANDIDATE", "CANDIDATE", 6990.5, P14_1211_UTC, 6982.5, 6982.5]);
  assert.deepEqual(m.waves.slice(2).map(w => [w.mark, w.to?.price ?? null, w.status]), [["(ii)", 6990.5, "END_CANDIDATE"], ["(iii)", null, "NOT_STARTED"]]);
  assert.deepEqual([m.mustHold.price, m.mustHold.stopsNewTrades, m.mustHold.ownerToConfirm, m.mustHold.armedFromUtc], [6990.5, true, true, P14_1211_UTC]);
  assert.deepEqual([m.confirmRule.price, m.next.status, m.next.levels], [7083.25, "W3_NOT_STARTED", []]);
  assert.ok(m.levels.every(l => l.status === "TOUCHED" && l.touchEvidenceType === "OWNER_P14_A_LOW"));
  assert.equal(m.w2CLowSoFar, undefined);
  const sm = cards(v).subminute;
  assert.deepEqual([sm.stage, sm.degreeMark, sm.live, sm.levels, sm.killRule], [SUBMINUTE_NO_COUNT_STAGE, "(0)", false, [], null]);
});

test("C retest: running low from closed 10m bars since B touches the levels at the bar close (never before) and persists", () => {
  const b1 = "2026-12-11T14:00:00Z", b2 = "2026-12-11T15:00:00Z", bars = tape({[b1]: [7035, 7040], [b2]: [7024, 7030]});
  const store = path.join(tmp, "touch-c.json");
  const early = cards(view(ms(b1) + T - 1, bars, {storePath: store})).submicro;
  assert.deepEqual([early.cLowSoFar?.price ?? null, early.levels[0].status], [7050, "WATCH"]); // the chop low 7050 since B
  const s = cards(view(ms(b2) + T, bars, {storePath: store})).submicro;
  assert.deepEqual([s.cLowSoFar.price, s.cLowSoFar.closeUtc, s.abc.c.lowSoFar], [7024, "2026-12-11T15:10:00Z", 7024]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.status, l.touchedAt ?? null]), [[0.5, "TOUCHED", "2026-12-11T14:10:00Z"], [0.618, "TOUCHED", "2026-12-11T15:10:00Z"], [0.786, "WATCH", null]]);
  assert.equal(s.levels[0].touchEvidenceType, "ES_10M_COMPLETED_OHLC");
  const later = cards(view(ms("2026-12-11T20:00:00Z"), [], {storePath: store})).submicro;
  assert.deepEqual([later.cLowSoFar.price, later.levels[1].status], [7024, "TOUCHED"]);
});

test("must hold A = stop line: wick = flag only (gate OK); 10m close 6988 below A = gate KILLED, P16 stand-down, Engine 3 LONG cancelled", () => {
  const wb = tape({"2026-12-11T14:00:00Z": [6988, 6995]}), wt = ms("2026-12-11T14:10:00Z");
  const wv = view(wt, wb), w = cards(wv).submicro;
  assert.deepEqual([w.w1MustHold.status, w.w1MustHold.wickBreach.low, w.status], ["BREACHED_BY_WICK", 6988, "C_RETEST_IN_PROGRESS"]);
  assert.equal(gate(wv, wb, wt + 120000).status, "OK"); // a wick never stops trading
  const cb = tape({"2026-12-11T14:00:00Z": [6986, 6988]}), ct = ms("2026-12-11T14:10:00Z"), t2 = ct + 120000;
  const v = view(t2, cb), s = cards(v).submicro;
  assert.deepEqual([s.w1MustHold.status, s.w1MustHold.brokenAtUtc, s.abc.status, s.countVoid.reason, s.levels, s.bearCase.status, s.killRule.firedAtUtc, s.status],
    ["BROKEN", "2026-12-11T14:10:00Z", "DEAD", "P14_CLOSE_BELOW_A", [], "IN_FORCE", "2026-12-11T14:10:00Z", "KILLED_STOP_LINE_PATTERN_DEAD"]);
  assert.match(s.headline, /^STOP LINE 6990\.50 BROKEN \(10m close 6988\.00\) — pattern dead — Minute \(ii\) still running/);
  assert.deepEqual([cards(v).minute.waveEnd.status, cards(v).minute.mustHold.status, cards(v).minute.status], ["NOT_DONE", "BROKEN", "W2_STILL_RUNNING_STOP_LINE_BROKEN"]);
  // Rule C1 (P10 / P5.5): no new trades.
  const g = gate(v, cb, t2);
  assert.deepEqual([g.status, deg(g, "submicro").state, deg(g, "minute").state, deg(g, "submicro").killClose], ["KILLED", "KILLED", "KILLED", 6988]);
  // P16: stand-down starts (dead degrees, emergency block).
  const sd = evaluateStandDownV1({countGate: g, cards: cards(v), bars10m: upTo(cb, t2), currentPrice: 6988, evaluationTimeMs: t2, env: {}}).standDown;
  assert.deepEqual([sd.active, sd.status], [true, "KILLED"]);
  assert.ok(sd.deadDegrees.includes("submicro") && sd.deadDegrees.includes("minute"), JSON.stringify(sd.deadDegrees));
  // Engines 3 / 4: the LONG expectation is cancelled.
  const r = rd(v, t2, cb);
  assert.deepEqual([r.expectation.state, r.expectedSide], ["CANCELLED", null]);
});

test("close above B 7083.25: P14 confirm line seen (5 up + owner confirm still needed), bear case weakened; never confirmed", () => {
  const bars = tape({"2026-12-11T16:00:00Z": {low: 7070, high: 7088, close: 7086}}), t = ms("2026-12-11T16:10:00Z");
  const s = cards(view(t, bars)).submicro;
  assert.deepEqual([s.abc.confirm.status, s.abc.confirm.closeAbove.close, s.bearCase.status, s.abc.status, s.completionConfirmed], ["CLOSE_ABOVE_B_SEEN", 7086, "WEAKENED", "CANDIDATE", false]);
});

test("count gate: the retired 7190 kill no longer applies — OK again from 13:05Z (live owner count, no kill); one-line stop line change", () => {
  // 12/09: a 10m close below 7190 kills the 12/09 cards (the gate store keeps it).
  const k = tape({"2026-12-09T20:00:00Z": [7186, 7188]}, "2026-12-09T21:00:00Z", ms("2026-12-09T19:00:00Z"));
  const kt = ms("2026-12-09T20:30:00Z"), kr = gateRun(view(kt, k), k, kt);
  assert.equal(kr.gate.status, "KILLED");
  const stored = {kills: kr.store.kills};
  const bars = tape();
  // Same store: still KILLED just before 13:05Z (the 7190 lines are still on the cards) ...
  const pre = gate(view(PUB - 60000, bars), bars, PUB - 60000, stored);
  assert.equal(pre.status, "KILLED");
  // ... and OK from 13:05Z: the new owner count has new lines (stop line 6982.50 from 13:05Z), none fired. Rule C1: trades allowed again.
  const g = gate(view(PUB, bars), bars, PUB, stored);
  assert.deepEqual([g.status, g.reasons], ["OK", []]);
  assert.deepEqual([deg(g, "submicro").live, deg(g, "submicro").killLine, deg(g, "submicro").watchFromUtc, deg(g, "minute").state, deg(g, "minute").mustHold.price, deg(g, "subminute").state],
    [true, 6990.5, P14_1211_UTC, "OK", 6990.5, "NOT_LIVE"]);
  // One-line change: the owner picks the hard limit 6982.50 -> both lines move; a close at 6988 then no longer stops, 6981 does.
  const d = docOf(); d.anchors.find(x => x.cardRole === "minute.w2.stop.line").price = 6982.5;
  const ALT = fileOf("stop6982.json", d), alt = cards(view(PUB, bars, {anchors: ALT}));
  assert.deepEqual([alt.submicro.killRule.price, alt.minute.mustHold.price, alt.minute.killRule.price], [6982.5, 6982.5, 6982.5]);
  assert.match(alt.submicro.killRule.label, /^STOP-NEW-TRADES LINE: 10m close below 6982\.50 \(Minute \(ii\) hard limit\)/);
  const ab = tape({"2026-12-11T14:00:00Z": [6986, 6988]}), at = ms("2026-12-11T14:10:00Z") + 120000;
  assert.equal(gate(view(at, ab, {anchors: ALT}), ab, at).status, "OK");
  const xb = tape({"2026-12-11T14:00:00Z": [6979, 6981]}), xv = view(at, xb, {anchors: ALT}), xg = gate(xv, xb, at);
  assert.deepEqual([xg.status, deg(xg, "submicro").state, deg(xg, "minute").state, cards(xv).submicro.status, cards(xv).minute.mustHold.status],
    ["KILLED", "KILLED", "KILLED", "KILLED_MINUTE_II_HARD_LIMIT", "BROKEN"]);
});

test("Engines 3 / 4 shared reader: reads the Submicro C retest again — LONG expected side after C, invalidation A 6990.50", () => {
  const bars = tape(), t = ms("2026-12-11T14:00:00Z"), v = view(t, bars), r = rd(v, t, bars);
  assert.deepEqual([r.read, r.source.endsWith(".submicro"), r.readFrom, r.wave, r.direction, r.corrective, r.status, r.expectedSide, r.expectation.state],
    [true, true, undefined, "C", "DOWN", true, "DEVELOPING", "LONG", "ACTIVE"]);
  assert.equal(r.headline, "SUBMICRO C DOWN DEVELOPING — C LOW NOT ESTABLISHED");
  assert.deepEqual(r.levels.map(l => [l.ratio, l.price, l.touched]), [[0.5, 7037, false], [0.618, 7026, false], [0.786, 7010.25, false]]);
  assert.deepEqual([r.nextLevel.price, r.invalidation.price, r.invalidation.when, r.waveStartAt, r.expectedNext.wave, r.expectedNext.direction],
    [7037, 6990.5, "CLOSE_BELOW", "2026-12-11T13:05:00.000Z", "NEXT_IMPULSE", "UP"]);
  // Before 13:05Z (the broken A-B-C-D-E card) the reader read nothing.
  assert.deepEqual([rd(view(PUB - 60000, bars), PUB - 60000).read, rd(view(PUB - 60000, bars), PUB - 60000).reasonIfNot], [false, "SUBMICRO_CARD_SHAPE_UNKNOWN"]);
  // Legacy context and fib siren unchanged.
  const pv = view(t, bars, {anchors: PRE});
  assert.deepEqual(normalizeEngine22Submicro({engine22WaveStrategy: {currentWavelength: v}, now: t}), normalizeEngine22Submicro({engine22WaveStrategy: {currentWavelength: pv}, now: t}));
  assert.deepEqual(normalizeEngine22Fib({engine22WaveStrategy: {currentWavelength: v}, now: t}), normalizeEngine22Fib({engine22WaveStrategy: {currentWavelength: pv}, now: t}));
});

test("fibLevels + #708 alerts: Submicro live (levels, must hold, A-B-C, stop line, bear case); a level touch alerts; Subminute silent", () => {
  const bars = tape({"2026-12-11T14:00:00Z": [7035, 7040]});
  const fl = t => waveReadFibLevelsV1(view(t, bars));
  const f = fl(ms("2026-12-11T14:10:00Z"));
  assert.equal(f.submicro.live, undefined);
  assert.deepEqual([f.submicro.stage, f.submicro.hardLimit.price, f.submicro.w1MustHold.price, f.submicro.stopLine.price, f.submicro.stopLine.ownerToConfirm, f.submicro.bearCase.status, f.submicro.abcStatus.confirm.price],
    [SUBMICRO_P14_C_RETEST_STAGE, 6990.5, 6990.5, 6990.5, true, "ACTIVE", 7083.25]);
  assert.deepEqual([f.subminute.live, f.minute.waveEnd.status, f.minute.waveEnd.price], [false, "CANDIDATE", 6990.5]);
  const seed = diffStatusV1({prev: null, elements: collectStatusElementsV1(fl(ms("2026-12-11T14:00:00Z"))), barCloseMs: ms("2026-12-11T14:00:00Z")});
  const d = diffStatusV1({prev: seed.next, elements: collectStatusElementsV1(f), barCloseMs: ms("2026-12-11T14:10:00Z")});
  assert.deepEqual(d.changes.map(c => [c.id, c.status]), [["submicro:levels.[r500]", "TOUCHED"]]);
});

test("Engine 6 permission byte-identical across the 06:05 AZ change", () => {
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const t of [PUB, ms("2026-12-11T16:00:00Z")]) {
    const v = view(t, tape()), b = view(t, tape(), {anchors: PRE});
    assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
    for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
      assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
        computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
  }
});
