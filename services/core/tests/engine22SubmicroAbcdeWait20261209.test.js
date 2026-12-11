// Engine 22: Submicro A-B-C-D-E pattern waiting on direction (owner 2026-12-09 10:51 AZ "just update submicro saying were are abcde pattern
// waiting on direction no trades should be taken"), from 17:51Z; degree per owner 10:06 AZ (P15: Submicro, not Subminute; Subminute = (0)).
// Submicro card: points A-E (candidate), no levels / targets, two watch lines (DOWN: 10m close below E 7213; UP: through 7280.50 then
// 7295.25), kill 7190.00 unchanged. Subminute card: (0), not live. Minute card unchanged. Earlier views unchanged. Engines 3/4 shared reader:
// no expectation (fail closed); Engine 6 permission byte-identical. Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, FALLBACK_CARD_ANCHORS, TRIANGLE_1209_UTC} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, SUBMICRO_TRIANGLE_WAIT_STAGE, SUBMINUTE_NO_COUNT_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {collectStatusElementsV1, diffStatusV1} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {readSubmicroCard, normalizeEngine22Submicro} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {pre1751Doc} from "./fixtures/engine22PreRecount20261203.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-abcde-"));
const LIVE = loadOwnerAnchors();
const PRE = (() => { const p = path.join(tmp, "pre1751.json"); fs.writeFileSync(p, JSON.stringify(pre1751Doc(JSON.parse(fs.readFileSync(LIVE.filePath, "utf8"))))); return loadOwnerAnchors({filePath: p}); })();
const T = 600000, ms = s => Date.parse(s);
const PUB = ms(TRIANGLE_1209_UTC); // 17:51Z = 10:51 AZ
const START = ms("2026-12-09T16:00:00Z");
// Synthetic 10m tape from 16:00Z: chop low 7240 / close 7250 / high 7262; `marks` = {barStartIso: [low, close] | {low, close, high}}.
const tape = (marks = {}, until = "2026-12-09T23:00:00Z") => {
  const out = [], byMs = Object.fromEntries(Object.entries(marks).map(([k, v]) => [ms(k), v]));
  for (let t = START; t < ms(until); t += T) {
    const d = byMs[t], o = d === undefined ? {} : Array.isArray(d) ? {low: d[0], close: d[1]} : d;
    const low = o.low ?? 7240, close = o.close ?? 7250, high = o.high ?? Math.max(7262, close);
    out.push({time: t / 1000, open: 7250, high, low, close});
  }
  return out;
};
const upTo = (bars, t) => bars.filter(x => x.time * 1000 + T <= t);
const view = (t, bars, {anchors = LIVE, storePath = null} = {}) => {
  const b = upTo(bars, t), px = b.length ? b[b.length - 1].close : 7250;
  const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors})},
    currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath});
  return applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: anchors});
};
const cards = v => v.ownerNov29LowerDegree;
const gate = (v, bars, t) => evaluateCountGateV1({cards: cards(v), contractGuard: {status: "OK"}, bars10m: upTo(bars, t), evaluationTimeMs: t, stored: {kills: {}},
  session: () => ({open: true, openedAtMs: null})}).gate;
const deg = (g, d) => g.degreesChecked.find(x => x.degree === d);
const Q = "just update submicro saying were are abcde pattern waiting on direction no trades should be taken";
const TRI = ["submicro.tri.a.low", "submicro.tri.b.high", "submicro.tri.c.low", "submicro.tri.d.high", "submicro.tri.e.low"];
const SUBMIN = ["subminute.a.low", "subminute.b.high", "subminute.c.low", "subminute.w1.high", "subminute.w2.low"];
const rd = (v, t, bars = []) => readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: t, r6: true,
  bars10m: upTo(bars, t).map(b => ({startMs: b.time * 1000, closeTimeMs: b.time * 1000 + T, close: b.close}))});

test("owner anchors: Submicro A-E in force only from 17:51Z with the owner quote + time; Subminute points end then; fail closed", () => {
  assert.equal(TRIANGLE_1209_UTC, "2026-12-09T17:51:00Z");
  assert.deepEqual([LIVE.valid, LIVE.errors, PRE.valid, PRE.errors], [true, [], true, []]);
  const before = LIVE.cardAnchorsAt(PUB - 1), after = LIVE.cardAnchorsAt(PUB);
  for (const r of TRI) assert.equal(before[r], undefined, r);
  for (const r of SUBMIN) { assert.ok(before[r], r); assert.equal(after[r], undefined, r); assert.equal(FALLBACK_CARD_ANCHORS[r], undefined, r); }
  assert.deepEqual(TRI.map(r => [after[r].price, after[r].dateAz, after[r].timeAz, after[r].waveEndStatus]),
    [[7209.5, "2026-12-07", "12:50", "CANDIDATE"], [7273.25, "2026-12-08", "02:00", "CANDIDATE"], [7212.75, "2026-12-08", "09:00", "CANDIDATE"],
     [7272.25, "2026-12-08", "13:00", "CANDIDATE"], [7212, "2026-12-08", "22:00", "CANDIDATE"]]);
  for (const r of TRI) assert.deepEqual([after[r].ownerQuote, after[r].ownerQuoteAz], [Q, "2026-12-09 10:51"], r);
  assert.deepEqual([after["submicro.tri.c.low"].priceToConfirm, after["submicro.tri.e.low"].ownerSaidPrice], [true, 7213]);
  assert.deepEqual(after["submicro.tri.e.low"].watchLines, {up: {holdAbove: 7213, through: [7280.5, 7295.25]}, down: {closeBelow: 7213}});
  assert.equal(after["minute.w2.invalidation"].price, 7190); // unchanged
  // The A-B-C-D-E points end 12/11 13:05Z (owner 06:05 AZ: P14 A-B-C; engine22SubmicroP14Abc20261211.test.js).
  for (const r of TRI) assert.equal(FALLBACK_CARD_ANCHORS[r], undefined, r);
  assert.deepEqual(TRI.map(r => LIVE.cardAnchorsAt(ms("2026-12-11T13:05:00Z") - 1)[r].price), [7209.5, 7273.25, 7212.75, 7272.25, 7212]);
  const doc = JSON.parse(fs.readFileSync(LIVE.filePath, "utf8"));
  assert.ok(doc.policyDecisions.some(x => x.id === "submicro-abcde-waiting-direction-20261209" && x.decision.includes(Q)));
  const bad = (edit, code) => {
    const d = JSON.parse(JSON.stringify(doc)); edit(d);
    const f = path.join(tmp, `bad-${code}.json`); fs.writeFileSync(f, JSON.stringify(d));
    assert.ok(loadOwnerAnchors({filePath: f}).errors.includes(code), code);
  };
  bad(d => { delete d.anchors.find(x => x.cardRole === "submicro.tri.b.high").ownerQuote; }, "OWNER_QUOTE_MISSING:submicro.tri.b.high"); // P15.4
  bad(d => { d.anchors.find(x => x.cardRole === "submicro.tri.d.high").ownerQuoteAz = "10:51"; }, "OWNER_QUOTE_AZ_INVALID:submicro.tri.d.high");
  bad(d => { d.anchors.find(x => x.cardRole === "submicro.tri.c.low").watchLines = {up: {holdAbove: 7213, through: [7280.5]}, down: {closeBelow: 7213}}; }, "WATCH_LINES_INVALID:submicro.tri.c.low");
  bad(d => { d.anchors.find(x => x.cardRole === "submicro.tri.e.low").watchLines.up.through = [7295.25, 7280.5]; }, "WATCH_LINES_INVALID:submicro.tri.e.low");
});

test("before 17:51Z unchanged: cards, gate, fibLevels and Engine 3/4 reader byte-identical to the file without the 10:51 AZ change", () => {
  for (const t of [ms("2026-12-08T23:00:00Z"), PUB - 60000]) {
    const bars = tape();
    const a = view(t, bars), b = view(t, bars, {anchors: PRE});
    assert.equal(JSON.stringify(cards(a)), JSON.stringify(cards(b)));
    assert.equal(cards(a).submicro.stage, "SUPERSEDED_BY_SUBMINUTE_ABC");
    assert.equal(JSON.stringify(gate(a, bars, t)), JSON.stringify(gate(b, bars, t)));
    assert.equal(JSON.stringify(waveReadFibLevelsV1(a)), JSON.stringify(waveReadFibLevelsV1(b)));
    assert.equal(JSON.stringify(rd(a, t)), JSON.stringify(rd(b, t)));
  }
});

test("from 17:51Z: Submicro card = A-B-C-D-E waiting on direction, no levels / targets, two watch lines, kill 7190.00", () => {
  const s = cards(view(PUB, tape())).submicro;
  assert.equal(s.stage, SUBMICRO_TRIANGLE_WAIT_STAGE);
  assert.equal(s.headline, "SUBMICRO — A-B-C-D-E pattern, waiting on direction — no trades should be taken (owner 12/09 10:51 AZ)");
  assert.deepEqual([s.degree, s.activeWave, s.direction, s.status, s.countStatus, s.publishFromUtc], ["submicro", "TRIANGLE", null, "WAITING_DIRECTION", "CANDIDATE_OWNER_CONFIRMS", TRIANGLE_1209_UTC]);
  assert.deepEqual(s.triangle.points.map(p => [p.wave, p.price, p.timeAz, p.status]),
    [["A", 7209.5, "12:50", "CANDIDATE"], ["B", 7273.25, "02:00", "CANDIDATE"], ["C", 7212.75, "09:00", "CANDIDATE"], ["D", 7272.25, "13:00", "CANDIDATE"], ["E", 7212, "22:00", "CANDIDATE"]]);
  assert.match(s.triangle.points[2].label, /owner price to record/);
  assert.match(s.triangle.points[4].label, /owner says ~7213/);
  // Nothing to trade off: no fib list, no targets, no NEXT row, no expectation.
  assert.deepEqual([s.levels, s.targetsPublished, s.next.levels, s.expectedNext.active, s.noTrades.ownerSaid], [[], false, [], false, true]);
  assert.equal(s.retraceStandard, undefined);
  assert.equal(s.hardLimit, undefined);
  assert.equal(s.waveEnd, undefined); // the Minute (ii) C wave end runs for the Minute card only (minuteIiCInputs)
  assert.equal(s.watchLines.up.label, "UP watch: holds above E 7213.00 + 5 waves back up through 7280.50 then 7295.25 → triangle ended Minute (ii), owner recounts");
  assert.equal(s.watchLines.down.label, "DOWN watch: 10m close below E 7213.00 → triangle dead, bear case, owner recounts");
  assert.deepEqual([s.watchLines.up.status, s.watchLines.down.status, s.watchLines.down.price], ["WATCHING", "WATCHING", 7213]);
  assert.deepEqual([s.killRule.price, s.killRule.type, s.killRule.timeframe, s.killRule.armedFromUtc, s.killRule.ownerOverride.price], [7190, "CLOSE_BELOW", "10m", TRIANGLE_1209_UTC, 7190]);
  assert.deepEqual([s.ownerCardChoice.ownerQuote, s.ownerCardChoice.decidedAz, s.ownerCardChoice.principle], [Q, "2026-12-09 10:51", "P15"]);
  assert.ok(!/SUPERSEDED/.test(`${s.stage} ${s.status}`) && s.supersededBy === undefined && s.readerRedirect === undefined);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(s)) && s.noExecution === true && s.noPermissionCreated === true);
});

test("from 17:51Z: Subminute card = (0), no count, no levels, no kill line, not live; Minute card byte-identical", () => {
  for (const marks of [{}, {"2026-12-09T18:00:00Z": [7205, 7215]}, {"2026-12-09T18:00:00Z": [7200, 7204]}, {"2026-12-09T18:00:00Z": [7186, 7188]}]) {
    const bars = tape(marks), t = ms("2026-12-09T18:20:00Z");
    const v = view(t, bars), m = cards(v).subminute;
    assert.deepEqual([m.stage, m.degreeMark, m.activeWave, m.direction, m.live, m.levels, m.killRule, m.label],
      [SUBMINUTE_NO_COUNT_STAGE, "(0)", null, null, false, [], null, "Subminute (0) — no owner count (owner 12/09 10:06)"]);
    assert.equal(cards(v).subminuteExpected, undefined);
    // Minute card exactly as it would be under the 22:03Z cards (chop, wick / close between 7190 and 7209.50, close below 7190).
    assert.equal(JSON.stringify(cards(v).minute), JSON.stringify(cards(view(t, bars, {anchors: PRE})).minute), JSON.stringify(marks));
  }
});

test("fibLevels: Submicro published live with points / watch lines / kill line and no levels; Subminute live:false; alerts see only Submicro", () => {
  const fl = waveReadFibLevelsV1(view(PUB, tape()));
  assert.equal(fl.submicro.live, undefined);
  assert.deepEqual([fl.submicro.stage, fl.submicro.levels, fl.submicro.headline, fl.submicro.killLine.price, fl.submicro.noTrades.ownerSaid],
    [SUBMICRO_TRIANGLE_WAIT_STAGE, [], "SUBMICRO — A-B-C-D-E pattern, waiting on direction — no trades should be taken (owner 12/09 10:51 AZ)", 7190, true]);
  assert.deepEqual(fl.submicro.triangle.points.map(p => p.price), [7209.5, 7273.25, 7212.75, 7272.25, 7212]);
  assert.deepEqual([fl.submicro.watchLines.down.price, fl.submicro.watchLines.up.through, fl.submicro.watchLines.up.holdAbove], [7213, [7280.5, 7295.25], 7213]);
  assert.equal(fl.submicro.waveEnd, undefined);
  assert.deepEqual([fl.subminute.live, fl.subminute.levels, fl.subminute.noOwnerCount.degreeMark, fl.subminute.stage], [false, [], "(0)", SUBMINUTE_NO_COUNT_STAGE]);
  const el = collectStatusElementsV1(fl);
  assert.ok(el.some(e => e.id === "submicro:watchLines.down" && e.status === "WATCHING"));
  assert.ok(el.some(e => e.id === "submicro:watchLines.up" && e.status === "WATCHING"));
  assert.equal(el.filter(e => e.degree === "subminute").length, 0);
});

test("watch lines on closed 10m bars: DOWN close below 7213 = BROKEN (never before the close), wick = flag; status change alerts", () => {
  const bars = tape({"2026-12-09T18:30:00Z": [7211, 7216], "2026-12-09T19:00:00Z": [7208, 7210]});
  const store = path.join(tmp, "touch-down.json");
  const at = t => cards(view(t, bars, {storePath: store})).submicro;
  const wick = at(ms("2026-12-09T18:40:00Z"));
  assert.deepEqual([wick.watchLines.down.status, wick.watchLines.down.wickBreach.low, wick.status], ["BREACHED_BY_WICK", 7211, "WAITING_DIRECTION"]);
  assert.ok(wick.flags.some(f => f.type === "E_LINE_BREACHED_BY_WICK"));
  assert.equal(at(ms("2026-12-09T19:10:00Z") - 1).watchLines.down.status, "BREACHED_BY_WICK");
  const s = at(ms("2026-12-09T19:10:00Z") + 60000);
  assert.deepEqual([s.watchLines.down.status, s.watchLines.down.brokenAtUtc, s.watchLines.down.brokenBar.close, s.status],
    ["BROKEN", "2026-12-09T19:10:00Z", 7210, "TRIANGLE_DEAD_OWNER_RECOUNTS"]);
  assert.match(s.headline, /A-B-C-D-E DEAD \(10m close 7210\.00 below E 7213\.00\): bear case, owner recounts/);
  // Stored: still BROKEN when the bar leaves the window.
  assert.equal(cards(view(ms("2026-12-09T21:00:00Z"), [], {storePath: store})).submicro.watchLines.down.status, "BROKEN");
  // #708 status-change alert: Submicro is a live degree, its watch line change is phoned (one change, high priority class BROKEN).
  const fl = t => waveReadFibLevelsV1(view(t, bars));
  const seed = diffStatusV1({prev: null, elements: collectStatusElementsV1(fl(ms("2026-12-09T19:00:00Z"))), barCloseMs: ms("2026-12-09T19:00:00Z")});
  const d = diffStatusV1({prev: seed.next, elements: collectStatusElementsV1(fl(ms("2026-12-09T19:10:00Z"))), barCloseMs: ms("2026-12-09T19:10:00Z")});
  // (The 7208 low is also below the Minute (ii) C low 7209.50: the unchanged Minute card goes C extending and alerts on its own.)
  assert.deepEqual(d.changes.filter(c => c.degree === "submicro").map(c => [c.id, c.from, c.status, c.cls]), [["submicro:watchLines.down", "BREACHED_BY_WICK", "BROKEN", "BROKEN"]]);
  assert.deepEqual(d.changes.map(c => c.degree).sort(), ["minute", "submicro"]);
  assert.equal(d.changes.filter(c => c.degree === "subminute").length, 0);
});

test("watch lines: UP close above 7280.50 = TOUCHED, then above 7295.25 = CROSSED (owner recounts; never a confirm)", () => {
  const bars = tape({"2026-12-09T19:00:00Z": {low: 7262, high: 7284, close: 7282}, "2026-12-09T20:00:00Z": {low: 7280, high: 7299, close: 7297}});
  const one = cards(view(ms("2026-12-09T19:10:00Z"), bars)).submicro;
  assert.deepEqual([one.watchLines.up.status, one.watchLines.up.touchedAt, one.status], ["TOUCHED", "2026-12-09T19:10:00Z", "WAITING_DIRECTION"]);
  const two = cards(view(ms("2026-12-09T20:10:00Z"), bars)).submicro;
  assert.deepEqual([two.watchLines.up.status, two.watchLines.up.through.map(x => x.closeAbove?.close), two.status], ["CROSSED", [7282, 7297], "UP_WATCH_CROSSED_OWNER_RECOUNTS"]);
  assert.match(two.headline, /owner recounts; no trades until then/);
  assert.equal(two.levels.length, 0);
});

test("count gate: Submicro live with the 7190.00 kill line from 17:51Z, Subminute NOT_LIVE; status unchanged (OK), KILLED below 7190", () => {
  const bars = tape(), t = PUB + 20 * 60000, v = view(t, bars), g = gate(v, bars, t), p = gate(view(t, bars, {anchors: PRE}), bars, t);
  assert.deepEqual([g.status, p.status, g.reasons], ["OK", "OK", []]);
  assert.deepEqual([deg(g, "submicro").live, deg(g, "submicro").killLine, deg(g, "submicro").watchFromUtc, deg(g, "subminute").state, deg(g, "minute").state],
    [true, 7190, TRIANGLE_1209_UTC, "NOT_LIVE", "OK"]);
  const kb = tape({"2026-12-09T18:30:00Z": [7186, 7188]}), kt = ms("2026-12-09T18:40:00Z") + 120000, kv = view(kt, kb);
  const kg = gate(kv, kb, kt);
  assert.deepEqual([kg.status, deg(kg, "submicro").state, deg(kg, "minute").state], ["KILLED", "KILLED", "KILLED"]);
  assert.deepEqual([cards(kv).submicro.killRule.firedAtUtc, cards(kv).submicro.status], ["2026-12-09T18:40:00Z", "KILLED_PARENT_C_NOT_DONE"]);
});

test("Engines 3 / 4 shared reader: no Submicro read, no expectation, no LONG / SHORT (fail closed); legacy context identical", () => {
  for (const t of [PUB, ms("2026-12-09T20:00:00Z")]) {
    const bars = tape(), v = view(t, bars), r = rd(v, t, bars);
    assert.deepEqual([r.read, r.reasonIfNot, r.text, r.expectedSide, r.expectation], [false, "SUBMICRO_CARD_SHAPE_UNKNOWN", "Submicro not read", undefined, undefined]);
    // Before (22:03Z cards) the reader followed the Subminute card (readFrom subminute); now it never reads the Subminute (0) card.
    const before = rd(view(t, bars, {anchors: PRE}), t, bars);
    assert.deepEqual([before.read, before.readFrom], [true, "subminute"]);
    const leg = x => normalizeEngine22Submicro({engine22WaveStrategy: {currentWavelength: x}, now: t});
    assert.deepEqual(leg(v), leg(view(t, bars, {anchors: PRE})));
  }
});

test("Engine 6 permission byte-identical across the 10:51 AZ change", () => {
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const t of [PUB, ms("2026-12-09T20:00:00Z")]) {
    const v = view(t, tape()), b = view(t, tape(), {anchors: PRE});
    assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
    for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
      assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
        computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
  }
});
