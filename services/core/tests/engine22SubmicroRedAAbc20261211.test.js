// Engine 22: Submicro red (A) a-b-c, red (B) down now (owner 2026-12-11 10:27-10:29 AZ "now i need you to put this abc in submicro now — A low
// 12/11 2:00am 6990. A high 12/11 5:00 am 7082.25. B low 12/11 8:00am 7035.25" + "c might of stopped at 7126.50" / "put these numbers in now").
// From the switch (decision submicro-red-a-abc-20261211, effectiveFromUtc 18:20Z). Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, submicroRedAAbcFromUtcV1} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, SUBMICRO_RED_B_STAGE, SUBMICRO_P14_C_RETEST_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {collectStatusElementsV1, diffStatusV1} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {preRedAAbcDoc} from "./fixtures/engine22PreRecount20261203.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-reda-"));
const LIVE = loadOwnerAnchors();
const docOf = () => JSON.parse(fs.readFileSync(LIVE.filePath, "utf8"));
const fileOf = (name, d) => { const p = path.join(tmp, name); fs.writeFileSync(p, JSON.stringify(d)); return loadOwnerAnchors({filePath: p}); };
const MAIN = fileOf("main.json", preRedAAbcDoc(docOf()));
const T = 600000, ms = s => Date.parse(s);
const SW = ms("2026-12-11T18:20:00Z");
const START = ms("2026-12-11T12:00:00Z");
// Synthetic 10m tape: chop low 7100 / close 7110 / high 7120; marks = {barStartIso: [low, close]}.
const tape = (marks = {}, until = "2026-12-11T22:00:00Z") => {
  const out = [], byMs = Object.fromEntries(Object.entries(marks).map(([k, v]) => [ms(k), v]));
  for (let t = START; t < ms(until); t += T) { const d = byMs[t]; out.push({time: t / 1000, open: 7110, high: 7120, low: d ? d[0] : 7100, close: d ? d[1] : 7110}); }
  return out;
};
const upTo = (bars, t) => bars.filter(x => x.time * 1000 + T <= t);
const view = (t, bars, {anchors = LIVE, storePath = null} = {}) => {
  const b = upTo(bars, t), px = b.length ? b[b.length - 1].close : 7110;
  const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors})},
    currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath});
  return applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: anchors});
};
const cards = v => v.ownerNov29LowerDegree;
const gate = (v, bars, t) => evaluateCountGateV1({cards: cards(v), contractGuard: {status: "OK"}, bars10m: upTo(bars, t), evaluationTimeMs: t, stored: {kills: {}},
  session: () => ({open: true, openedAtMs: null})}).gate;
const deg = (g, d) => g.degreesChecked.find(x => x.degree === d);
const rd = (v, t, bars = []) => readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: t, r6: true,
  bars10m: upTo(bars, t).map(b => ({startMs: b.time * 1000, closeTimeMs: b.time * 1000 + T, close: b.close}))});

const rb = x => (Array.isArray(x) ? x.filter(l => !String(l?.key ?? "").startsWith("redAc.")) : x);

test("anchors: a / a end / b / c end with the owner quotes, in force from the switch only; decision dated", () => {
  assert.deepEqual([LIVE.valid, LIVE.errors, MAIN.valid, MAIN.errors], [true, [], true, []]);
  assert.equal(submicroRedAAbcFromUtcV1(LIVE), "2026-12-11T18:20:00Z");
  const before = LIVE.cardAnchorsAt(SW - 1), after = LIVE.cardAnchorsAt(SW);
  const want = {"submicro.ra.a.low": [6990, "02:00"], "submicro.ra.a.high": [7082.25, "05:00"], "submicro.ra.b.low": [7035.25, "08:00"], "submicro.ra.c.high": [7126.5, "09:30"]};
  for (const [r, [p, tm]] of Object.entries(want)) { assert.equal(before[r], undefined, r); assert.deepEqual([after[r].price, after[r].timeAz], [p, tm], r); assert.ok(after[r].ownerQuote && after[r].ownerQuoteAz, r); }
  assert.deepEqual([after["submicro.ra.c.high"].ownerQuoteAz, after["submicro.ra.c.high"].ownerTargets, after["submicro.ra.c.high"].feedPrice], ["2026-12-11 10:29", {redB: 7008.25, redC: 7164}, 7128.75]);
  assert.match(after["submicro.ra.a.low"].ownerQuote, /A low 12\/11 2:00am 6990/);
  assert.ok(docOf().policyDecisions.some(x => x.id === "submicro-red-a-abc-20261211" && x.effectiveFromUtc === "2026-12-11T18:20:00Z"));
  const d = docOf(); delete d.anchors.find(x => x.cardRole === "submicro.ra.b.low").ownerQuote;
  assert.ok(fileOf("noquote.json", d).errors.includes("OWNER_QUOTE_MISSING:submicro.ra.b.low"));
});

test("Replay before the switch = main (byte-identical cards); from the switch the red (B) card", () => {
  for (const t of [ms("2026-12-11T13:05:00Z"), ms("2026-12-11T16:30:00Z"), SW - 60000]) {
    assert.deepEqual(buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE}),
      {...buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: MAIN})}, new Date(t).toISOString());
  }
  assert.equal(cards(view(SW - 60000, tape())).submicro.stage, SUBMICRO_P14_C_RETEST_STAGE);
});

test("card at the switch: a-b-c, c = 1.0 x a TAGGED, six boxes, owner notes, NEXT (C), stop line unchanged; Minute only its inside text", () => {
  const b = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: SW, ownerAnchors: LIVE});
  const m0 = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: SW, ownerAnchors: MAIN});
  const s = b.submicro;
  assert.deepEqual([s.stage, s.activeWave, s.direction, s.countStatus], [SUBMICRO_RED_B_STAGE, "B", "DOWN", "CANDIDATE_OWNER_CONFIRMS"]);
  assert.deepEqual([s.abc.a.price, s.abc.a.end.price, s.abc.a.length, s.abc.b.price, s.abc.c.price, s.redA.status], [6990, 7082.25, 92.25, 7035.25, 7126.5, "CANDIDATE"]);
  assert.deepEqual(s.abc.c.targets.map(x => [x.price, x.status]), [[7127.5, "TAGGED"], [7152.5, "NOT_TAGGED"], [7162.75, "NOT_TAGGED"], [7184.5, "NOT_TAGGED"]]);
  assert.match(s.redA.label, /red \(A\) end CANDIDATE 7126\.50/);
  assert.deepEqual(rb(s.levels).map(l => [l.ratio, l.price]), [[0.236, 7094.25], [0.382, 7074.25], [0.5, 7058.25], [0.618, 7042.25], [0.786, 7019.25], [1, 6990]]);
  assert.deepEqual([rb(s.levels)[5].isHardLimit, rb(s.levels)[5].displayOnly, s.hardLimit.price, s.readerRatios], [true, true, 6990, [0.5, 0.618, 0.786]]);
  assert.ok(rb(s.levels).slice(0, 5).every(l => l.displayOnly === undefined));
  assert.deepEqual(s.ownerNotes.map(n => n.price), [7008.25, 7164]);
  assert.deepEqual([s.next.rows[0].mark, s.next.rows[0].direction, s.next.rows[0].ownerTarget, s.next.rows[0].numbersPublished], ["(C)", "UP", 7164, false]);
  assert.deepEqual(s.killRule, m0.submicro.killRule); // count gate reads the same line
  assert.deepEqual([s.killRule.price, s.killRule.armedFromUtc], [6982.5, "2026-12-11T12:00:00Z"]);
  assert.equal(b.minute.innerDegree.label, "Submicro red (A) up 6990.00 → 7126.50 (candidate), red (B) down now");
  assert.deepEqual({...b.minute, innerDegree: null}, {...m0.minute, innerDegree: null});
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(s)));
});

test("Engine 3 / 4 reader: LONG expectation at readerRatios only (same design as the P14 card), invalid on a 10m close below 6990.00", () => {
  const v = view(SW, tape()), r = rd(v, SW);
  assert.deepEqual([r.read, r.wave, r.direction, r.corrective, r.expectedSide, r.expectation.state], [true, "B", "DOWN", true, "LONG", "ACTIVE"]);
  assert.deepEqual(r.levels.map(l => l.price), [7058.25, 7042.25, 7019.25]);
  assert.deepEqual([r.invalidation.price, r.invalidation.when], [6990, "CLOSE_BELOW"]);
  // Main at the same time: also LONG (the P14 C-retest card) — the side does not change.
  assert.equal(rd(view(SW, tape(), {anchors: MAIN}), SW).expectedSide, "LONG");
});

test("(B) touches from closed 10m bars after the red (A) end bar; persisted", () => {
  const bars = tape({"2026-12-11T18:40:00Z": [7040, 7050]}), store = path.join(tmp, "touch.json");
  const s0 = cards(view(ms("2026-12-11T18:40:00Z") + T - 1, bars, {storePath: store})).submicro;
  assert.equal(rb(s0.levels)[3].status, "WATCH");
  const s = cards(view(ms("2026-12-11T18:50:00Z"), bars, {storePath: store})).submicro;
  assert.deepEqual([s.bLowSoFar.price, s.bLowSoFar.closeUtc], [7040, "2026-12-11T18:50:00Z"]);
  assert.deepEqual(rb(s.levels).map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH"]);
  assert.equal(rb(s.levels)[3].touchedAt, "2026-12-11T18:50:00Z");
});

test("10m close below 6990.00 = (A)-(B)-(C) void: no levels, reader CANCELLED, gate OK (no stop)", () => {
  const bars = tape({"2026-12-11T18:40:00Z": [6986, 6989]}), t = ms("2026-12-11T18:50:00Z") + 60000, v = view(t, bars), s = cards(v).submicro;
  assert.deepEqual([s.w1MustHold.status, s.abc.status, s.countVoid.reason, rb(s.levels), s.status], ["BROKEN", "VOID", "RED_B_CLOSE_BELOW_RED_A_START", [], "RED_ABC_VOID_MINUTE_II_RUNNING"]);
  assert.equal(rd(v, t, bars).expectation.state, "CANCELLED");
  const g = gate(v, bars, t);
  assert.deepEqual([g.status, deg(g, "submicro").state, deg(g, "minute").state], ["OK", "OK", "OK"]);
});

test("10m close below 6982.50 = stop line: gate KILLED, card and Minute count dead", () => {
  const bars = tape({"2026-12-11T18:40:00Z": [6979, 6981]}), t = ms("2026-12-11T18:50:00Z") + 120000, v = view(t, bars);
  const s = cards(v).submicro, m = cards(v).minute;
  assert.deepEqual([s.status, s.killRule.firedAtUtc, s.expectedNext.active, m.status], ["KILLED_MINUTE_II_HARD_LIMIT", "2026-12-11T18:50:00Z", false, "COUNT_DEAD"]);
  const g = gate(v, bars, t);
  assert.deepEqual([g.status, deg(g, "submicro").state, deg(g, "minute").state], ["KILLED", "KILLED", "KILLED"]);
  assert.equal(rd(v, t, bars).expectation.state, "CANCELLED");
});

test("no alert burst at the switch: (B) rows reached by bars before the switch seed silently", () => {
  const bars = tape({"2026-12-11T17:00:00Z": [7040, 7050]});
  const fl = t => waveReadFibLevelsV1(view(t, bars));
  const seed = diffStatusV1({prev: null, elements: collectStatusElementsV1(fl(SW - 10 * 60000)), barCloseMs: SW - 10 * 60000});
  const d1 = diffStatusV1({prev: seed.next, elements: collectStatusElementsV1(fl(SW)), barCloseMs: SW});
  const d2 = diffStatusV1({prev: d1.next, elements: collectStatusElementsV1(fl(SW + T)), barCloseMs: SW + T});
  assert.deepEqual([...d1.changes, ...d2.changes].filter(c => c.degree === "submicro").map(c => c.id), []);
});

test("Sentinel #775-1: P4 bear case on the red (B) card — weakened above 7126.50, in force below 6990.00", () => {
  const s = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: SW, ownerAnchors: LIVE}).submicro;
  assert.deepEqual([s.bearCase.principle, s.bearCase.status, s.bearCase.wave, s.bearCase.weakensOn.price, s.bearCase.weakensOn.type, s.bearCase.deadOn.price],
    ["P4", "ACTIVE", "(A)-(B)-(C) fails, Minute (ii) still running", 7126.5, "CLOSE_ABOVE", 6990]);
  const up = tape({"2026-12-11T18:40:00Z": [7110, 7130]});
  assert.equal(cards(view(ms("2026-12-11T18:50:00Z"), up)).submicro.bearCase.status, "WEAKENED");
});

test("Sentinel #775-2: after the switch a close 6990.25 moves neither card; 6989.75 voids both on the same bar", () => {
  const t = ms("2026-12-11T18:50:00Z") + 60000;
  const b1 = tape({"2026-12-11T18:40:00Z": [6990, 6990.25]}), v1 = view(t, b1), s1 = cards(v1).submicro, m1 = cards(v1).minute;
  assert.deepEqual([s1.status, s1.w1MustHold.status, s1.countVoid, rb(s1.levels).length, s1.p14History.abc.status, m1.waveEnd.status, m1.status],
    ["RED_B_DOWN_IN_PROGRESS", "WATCHING", undefined, 6, "CANDIDATE", "CANDIDATE", "CANDIDATE"]);
  assert.equal(rd(v1, t, b1).expectation.state, "ACTIVE");
  const b2 = tape({"2026-12-11T18:40:00Z": [6989, 6989.75]}), v2 = view(t, b2), s2 = cards(v2).submicro, m2 = cards(v2).minute;
  assert.deepEqual([s2.status, s2.countVoid.since, s2.bearCase.status, m2.waveEnd.status, m2.waveEnd.statusChangedAtUtc, m2.status],
    ["RED_ABC_VOID_MINUTE_II_RUNNING", "2026-12-11T18:50:00Z", "IN_FORCE", "NOT_DONE", "2026-12-11T18:50:00Z", "W2_STILL_RUNNING"]);
  const g = gate(v2, b2, t);
  assert.deepEqual([g.status, deg(g, "submicro").state, deg(g, "minute").state], ["OK", "OK", "OK"]);
  // Before the switch nothing changes: the P14 card voids on a close below 6990.50.
  const pre = tape({"2026-12-11T17:00:00Z": [6990, 6990.25]}), tp = ms("2026-12-11T17:10:00Z") + 60000, vp = view(tp, pre);
  assert.deepEqual([cards(vp).submicro.stage, cards(vp).submicro.abc.status, cards(vp).minute.waveEnd.status], [SUBMICRO_P14_C_RETEST_STAGE, "VOID", "NOT_DONE"]);
});

test("Sentinel #775-3: owner-note and feed labels come from the anchor values", () => {
  const d = docOf(), c = d.anchors.find(x => x.cardRole === "submicro.ra.c.high");
  c.ownerTargets = {redB: 7010, redC: 7170}; c.feedPrice = 7129;
  const s = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: SW, ownerAnchors: fileOf("notes.json", d)}).submicro;
  assert.deepEqual(s.ownerNotes.map(n => n.label), ["Owner (B) target ~7010.00 (chart note; between 0.786 7019.25 and 1.000 6990.00)", "Owner (C) target ~7170.00 (chart note)"]);
  assert.match(s.feedValues.label, /c end 7129\.00 \(owner 7126\.50\)/);
  assert.match(s.next.label, /~7170\.00/);
});

test("owner 10:46 AZ: c-up fib boxes shown first, display only; Engine 3 reader set unchanged", () => {
  const s = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: SW, ownerAnchors: LIVE}).submicro;
  const c = s.levels.filter(l => String(l.key).startsWith("redAc."));
  assert.deepEqual(c.map(l => [l.ratio, l.price, l.status, l.displayOnly]), [[0.618, 7092.25, "TOUCHED", true], [0.786, 7107.75, "TOUCHED", true], [1, 7127.5, "TAGGED", true],
    [1.272, 7152.5, "WATCH", true], [1.382, 7162.75, "WATCH", true], [1.618, 7184.5, "WATCH", true]]);
  assert.deepEqual(s.levels.slice(0, 6), c);
  assert.ok(c.every(l => l.ratio <= 1.618)); // P3 intraday rule: no 2.000 / 2.618 on Submicro / Micro
  const r = rd(view(SW, tape()), SW);
  assert.deepEqual([r.expectedSide, r.levels.map(l => l.price)], ["LONG", [7058.25, 7042.25, 7019.25]]);
});

test("Sentinel #776-1: (B) touches never mark the c-up rows (no false TOUCHED / alert above the red (A) end)", () => {
  const v = view(SW + 60 * 60000, tape());
  const c = cards(v).submicro.levels.filter(l => String(l.key).startsWith("redAc."));
  assert.deepEqual(c.map(l => l.status), ["TOUCHED", "TOUCHED", "TAGGED", "WATCH", "WATCH", "WATCH"]);
  assert.ok(c.every(l => l.touchEvidence?.list !== "RED_B_RETRACE"));
});

test("owner 11:39 AZ: a closed 10m high at a c-up fib turns that row TOUCHED (green); not before the bar closes; readers unchanged", () => {
  const bars = tape().map(x => (x.time * 1000 === SW + 20 * 60000 ? {...x, high: 7153} : x));
  const before = cards(view(SW + 25 * 60000, bars)).submicro.levels.filter(l => String(l.key).startsWith("redAc."));
  assert.deepEqual(before.map(l => l.status), ["TOUCHED", "TOUCHED", "TAGGED", "WATCH", "WATCH", "WATCH"]);
  const v = view(SW + 30 * 60000, bars);
  const c = cards(v).submicro.levels.filter(l => String(l.key).startsWith("redAc."));
  assert.deepEqual(c.map(l => l.status), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH"]);
  assert.equal(c[3].touchedAtUtc, new Date(SW + 30 * 60000).toISOString());
  assert.equal(c[3].touchEvidence.list, "RED_A_C_UP");
  assert.equal(rd(v, SW + 30 * 60000).expectedSide, "LONG");
});
