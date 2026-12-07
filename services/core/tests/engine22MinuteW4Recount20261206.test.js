// Engine 22: owner recount 2026-12-06 (13:26 AZ "our call is good, lets roll with that"; 14:01 AZ Submicro card choice), from
// 21:01Z. Red Micro count ① 7340.50, ② 7223.50, ③ 7428.25, ④ 7380.50, ⑤ 7437 = Minute (iii) end; Minute (iv) DOWN = regular flat
// A 7315.50, B 7433.50, C 7278.75 (end CANDIDATE). Cards: Minute (iv) one list + hard limit 6982.75; Micro ①-⑤ complete; Submicro =
// the (iv) C targets 7312.00 / 7279.00 (HIT) / 7237.00 / 7190.50. The black Micro ⑤ (cap 7532.75, kill 7315.50) and Submicro
// (1)/(2) ABC (7392.75 / 7422.50 / 7394.25, kill 7318) end at 21:01Z. Synthetic bars only. Research only: earlier views
// byte-identical, Engine 6 permission unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, validateOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, RECOUNT_1206_UTC} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, buildMinuteW4Recount1206V1, MINUTE_W4_FLOOR_FROM_UTC, MINUTE_W4_STAGE, MICRO_W5_COMPLETE_STAGE, SUBMICRO_PARENT_C_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {readSubmicroCard, normalizeEngine22Submicro, normalizeEngine22Fib} from "../logic/engine3/v7/sourceEngine22.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {planSheetSync} from "../scripts/engine22SheetRowsFromAnchors.js";
import {loadPre1206, loadPre1207, pre1207Doc} from "./fixtures/engine22PreRecount20261203.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-1206-"));
const clone = x => JSON.parse(JSON.stringify(x));
// The anchor file as it stood before the owner degree shift of 2026-12-07 (15:32Z; covered in engine22MinuteW2Recount20261207.test.js).
const fileDoc = pre1207Doc(JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8")));
const LIVE = loadPre1207(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE).anchors;
const PRE = loadPre1206(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE).anchors;
const FALLBACK = loadOwnerAnchors({filePath: path.join(tmp, "missing.json")});
const T = 600000, q = v => Math.round(v / 0.25) * 0.25, ms = iso => Date.parse(iso);
// AFTER: inside the 21:01Z-22:19Z window (before the owner's 15:19 AZ floor correction; see the floor tests at the end).
const R = ms(RECOUNT_1206_UTC), AFTER = ms("2026-12-06T22:10:00Z");
const load = doc => { const p = path.join(tmp, `d${Math.random().toString(36).slice(2)}.json`); fs.writeFileSync(p, JSON.stringify(doc)); return loadOwnerAnchors({filePath: p}); };
// Synthetic 10m tape after the publish time: chop near 7300, then (optionally) a drop to 7236.
const tape = (drop = false) => { const out = []; for (let i = 0; i < 24; i++) { const s = R + i * T; const lo = drop && i === 6 ? 7236 : 7298;
  out.push({time: s / 1000, open: 7300, high: 7303, low: lo, close: drop && i === 6 ? 7240 : 7301}); } return out; };
const lower = (t, a = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
const view = (t, a = LIVE, bars = tape()) => {
  const b = bars.filter(x => x.time * 1000 + T <= t), px = b.length ? b[b.length - 1].close : 7300;
  return applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: lower(t, a)}, currentPrice: px, bars10m: b, evaluationTimeMs: t}), bars10m: b, evaluationTimeMs: t, ownerAnchors: a});
};
const fib = (t, v, a = LIVE) => buildWaveReadInputsResponse(extractWaveReadState({snapshot: {ok: true, symbol: "ES", now: new Date(t).toISOString(),
  emaPosture: {tenMinute: {bars: []}}, strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: v}}}}, ownerAnchors: a}),
  {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"}).fibLevels;
const pt = c => Object.fromEntries(Object.entries(c).sort().map(([r, a]) => [r, [a.price, a.dateAz, a.timeAz]]));

test("anchor file: 12/06 slices from 21:01Z; earlier windows identical to the pre-12/06 file; fallback carries the same", () => {
  assert.equal(RECOUNT_1206_UTC, "2026-12-06T21:01:00Z");
  assert.deepEqual([LIVE.source, LIVE.errors], [ANCHOR_SOURCE_FILE, []]);
  for (const iso of ["2026-12-03T22:50:00Z", "2026-12-04T20:00:00Z", "2026-12-06T21:00:59Z"])
    assert.deepEqual(LIVE.cardAnchorsAt(ms(iso)), PRE.cardAnchorsAt(ms(iso)), iso);
  assert.deepEqual(pt(LIVE.cardAnchorsAt(R)), {
    "intermediate.structuralReference": [6899, "2026-11-20", null], "primary.structuralReference": [4807, "2022-01-04", null], "minor.w1.low": [6899, "2026-11-20", null],
    "micro.w1.low": [6982.75, "2026-11-25", "07:30"], "micro.w1.high": [7340.5, "2026-11-27", "01:50"], "micro.w2.low": [7223.5, "2026-11-27", "08:00"],
    "micro.w3.high": [7428.25, "2026-12-01", "13:45"], "micro.w4.low": [7380.5, "2026-12-02", "00:10"], "micro.w5.high": [7437, "2026-12-02", "06:30"],
    "minute.w1.low": [6899, "2026-11-20", null], "minute.w1.high": [7314.25, "2026-11-23", "08:30"], "minute.w2.low": [6982.75, "2026-11-25", "07:30"],
    "minute.w3.high": [7437, "2026-12-02", "06:30"], "minute.w4.a.low": [7315.5, "2026-12-03", "05:30"], "minute.w4.b.high": [7433.5, "2026-12-03", "10:30"],
    "minute.w4.c.low": [7278.75, "2026-12-04", "13:00"]});
  const now = LIVE.cardAnchorsAt(R);
  assert.deepEqual([now["minute.w3.high"].timePending, now["minute.w3.high"].ownerAlternateTimeAz, now["minute.w3.high"].feedValue.price], [true, "10:30", 7438.25]);
  assert.deepEqual([now["minute.w4.b.high"].correctionType, now["minute.w4.c.low"].waveEndStatus, now["minute.w4.c.low"].overlapAccepted], ["FLAT", "CANDIDATE", true]);
  // Retired from 21:01Z: Submicro (1) / (2) ABC, black Micro ③ 7438.25 / ④ 7318 (status SUPERSEDED, never rewritten otherwise).
  for (const r of ["submicro.w1.low", "submicro.w1.high", "submicro.w2.a.low", "submicro.w2.b.high"]) assert.equal(now[r], undefined, r);
  const byId = Object.fromEntries(fileDoc.anchors.map(a => [a.id, a]));
  for (const id of ["micro-w3-high-7438-25-recount", "micro-w4-low-7318-recount", "submicro-w1-low-7318-recount", "submicro-w1-high-7432-recount", "submicro-w2-a-low-7392-75", "submicro-w2-b-high-7422-50"])
    assert.deepEqual([byId[id].status, byId[id].supersededFromUtc], ["SUPERSEDED", RECOUNT_1206_UTC], id);
  assert.deepEqual(fileDoc.retiredRoles.map(r => [r.roles, r.fromUtc]), [[["submicro.w1.low", "submicro.w1.high"], RECOUNT_1206_UTC]]);
  for (const a of fileDoc.anchors.filter(x => x.publishFromUtc === RECOUNT_1206_UTC && x.supersededFromUtc === undefined))
    assert.deepEqual([a.status, a.decisionDate, a.sourceContract, a.basis, a.loggedInSheet.length > 0], ["OWNER_APPROVED", "2026-12-06", "ESZ6", "UNVERIFIED", true], a.id);
  // Fallback: same points at every time (structural references carry no date in the fallback).
  const noRefs = c => { const {"primary.structuralReference": p, "intermediate.structuralReference": i, ...rest} = pt(c); return rest; };
  for (const iso of ["2026-12-06T21:00:00Z", RECOUNT_1206_UTC, "2026-12-07T15:31:59Z"]) assert.deepEqual(noRefs(FALLBACK.cardAnchorsAt(ms(iso))), noRefs(LIVE.cardAnchorsAt(ms(iso))), iso);
});

test("validation fails closed on a bad 12/06 anchor (whole file falls back)", () => {
  const edit = (id, f) => d => f(d.anchors.find(a => a.id === id));
  const cases = [
    ["C above B", edit("minute-w4-c-low-7278-75", a => { a.price = 7440; }), "W4_C_LOW_OUTSIDE_W2_B:minute.w4.c.low"],
    ["C below the (ii) low", edit("minute-w4-c-low-7278-75", a => { a.price = 6980; }), "W4_C_LOW_OUTSIDE_W2_B:minute.w4.c.low"],
    ["C overlap not owner-accepted", edit("minute-w4-c-low-7278-75", a => { delete a.overlapAccepted; }), "W4_LOW_OVERLAPS_W1:minute.w4.c.low"],
    ["C before B", edit("minute-w4-c-low-7278-75", a => { a.dateAz = "2026-12-03"; a.timeAz = "09:00"; }), "W4_C_LOW_NOT_AFTER_B_HIGH:minute.w4.c.low"],
    ["flat B above 1.618 x A", edit("minute-w4-b-high-7433-50", a => { a.price = 7515; }), "FLAT_B_ABOVE_1618_OF_A:minute.w4.b.high"],
    ["B without a pattern", edit("minute-w4-b-high-7433-50", a => { delete a.correctionType; }), "CORRECTION_TYPE_INVALID:minute.w4.b.high"],
    ["A above the (iii) high", edit("minute-w4-a-low-7315-50", a => { a.price = 7440; }), "W4_A_LOW_OUTSIDE_W2_W3:minute.w4.a.low"],
    ["(iii) high not above (ii)", edit("minute-w3-high-7437", a => { a.price = 6900; }), "W3_HIGH_NOT_ABOVE_W2_LOW:minute.w3.high"],
    ["⑤ high below ④", edit("micro-w5-high-7437-red", a => { a.price = 7370; }), "W5_HIGH_NOT_ABOVE_W4_LOW:micro.w5.high"],
    ["published before the point", edit("minute-w4-c-low-7278-75", a => { a.publishFromUtc = "2026-12-04T19:00:00Z"; }), "PUBLISH_FROM_BEFORE_POINT:minute.w4.c.low"],
    ["retired role without retirement", d => { delete d.retiredRoles; }, "CARD_ROLE_NO_CURRENT:submicro.w1.low"],
    ["retirement at another time", d => { d.retiredRoles[0].fromUtc = "2026-12-06T22:00:00Z"; }, "CARD_ROLE_NO_CURRENT:submicro.w1.high"],
    ["retirement of a non-retirable role", d => { d.retiredRoles[0].roles.push("micro.w1.low"); }, "retiredRoles[0]:INVALID"],
  ];
  for (const [name, f, error] of cases) {
    const d = clone(fileDoc); f(d);
    const l = load(d);
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(l.errors.includes(error), `${name}: ${l.errors}`);
    const strip = ({anchorSource, anchorSourceErrors, ...rest}) => rest;
    assert.deepEqual(strip(lower(AFTER, l)), strip(lower(AFTER)), name);
  }
  assert.deepEqual(validateOwnerAnchors(fileDoc), {valid: true, errors: []});
});

test("Minute card: (iv) DOWN regular flat, one list (owner table), hard limit, confirm / kill, R2 overlap flagged, (v) targets", () => {
  const m = lower(AFTER).minute;
  assert.equal(m.stage, MINUTE_W4_STAGE);
  assert.deepEqual([m.activeWave, m.direction, m.headline], ["W4", "DOWN", "MINUTE (iv) DOWN — FIBS IN, MIGHT BE DONE (CANDIDATE)"]);
  // Owner one-list format: retrace of (iii) 6982.75 -> 7437 (454.25); every level checked against Math.round(v/0.25)*0.25.
  const owner = [[0.236, 7329.75], [0.382, 7263.5], [0.5, 7210], [0.618, 7156.25], [0.786, 7080]];
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), owner);
  for (const [r, p] of owner) assert.equal(q(7437 - 454.25 * r), p, String(r));
  assert.ok(m.levels.every(l => l.cConfirms === null)); // no C target within 3.00 pts of a level (blank column)
  assert.deepEqual(m.levels.map(l => l.status ?? "WATCH"), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]); // (iv) low 7278.75 reached 0.236 only
  assert.deepEqual([m.hardLimit.price, m.waveEnd.status, m.waveEnd.price, m.confirmRule.type, m.confirmRule.price, m.killRule.type, m.killRule.price],
    [6982.75, "CANDIDATE", 7278.75, "CLOSE_ABOVE", 7433.5, "CLOSE_BELOW", 7278.75]);
  assert.equal(m.killRule.alternate, "(iv) not done: C extending (next C targets 7237.00 / 7190.50)");
  assert.deepEqual([m.overlap.w1High, m.overlap.ownerAccepted, m.overlap.flag], [7314.25, true, "R2_OVERLAP_OWNER_ACCEPTED"]);
  assert.deepEqual([m.abc.a.length, m.abc.b.percentOfA, m.abc.c.length, m.abc.c.ratioOfA], [121.5, 97, 154.75, 1.27]);
  assert.deepEqual(m.waves.map(w => [w.mark, w.to?.price ?? null, w.status]),
    [["(i)", 7314.25, "COMPLETE"], ["(ii)", 6982.75, "COMPLETE"], ["(iii)", 7437, "COMPLETE"], ["(iv)", 7278.75, "END_CANDIDATE"], ["(v)", null, "NEXT"]]);
  assert.deepEqual([m.w3High.timePending, m.w3High.ownerAlternateTimeAz, m.w3High.timeAz], [true, "10:30", "06:30"]);
  // (v) UP from 7278.75 (provisional): (i) x 0.618, ((i) start -> (iii) end) x 0.618, (i) x 1.0.
  assert.equal(m.patternLabel, "REGULAR FLAT");
  assert.match(m.next.label, /^Next if \(iv\) holds: Minute \(v\) UP/);
  assert.deepEqual(m.next.levels.map(l => l.price), [7535.25, 7611.25, 7694]);
  assert.deepEqual(m.next.levels.map(l => l.price), [q(7278.75 + 415.25 * 0.618), q(7278.75 + 538 * 0.618), q(7278.75 + 415.25)]);
  assert.deepEqual([m.publishFromUtc, m.noExecution, m.noPermissionCreated, m.completionConfirmed], [RECOUNT_1206_UTC, true, true, false]);
  const mi = lower(AFTER).minor;
  assert.deepEqual([mi.innerDegree.activeWave, mi.innerDegree.activeMark], ["W4", "(iv)"]);
});

test("Submicro card = (iv) C targets: B 7433.50 - A 121.50 x 1.0 / 1.272 (HIT) / 1.618 / 2.0; Micro ①-⑤ complete", () => {
  const s = lower(AFTER).submicro;
  assert.equal(s.stage, SUBMICRO_PARENT_C_STAGE);
  assert.deepEqual([s.activeWave, s.direction, s.parentDegree, s.parentWave, s.parentLabel], ["C", "DOWN", "minute", "W4", "Minute (iv) C"]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), [[1, 7312], [1.272, 7279], [1.618, 7237], [2, 7190.5]]);
  for (const l of s.levels) assert.equal(l.price, q(7433.5 - 121.5 * l.ratio), String(l.ratio));
  assert.deepEqual(s.levels.map(l => [l.status ?? "WATCH", l.hit === true]), [["TOUCHED", false], ["TOUCHED", true], ["WATCH", false], ["WATCH", false]]);
  assert.deepEqual([s.hardLimit.price, s.killRule.price, s.confirmRule.price, s.waveEnd.status, s.waveEnd.price], [6982.75, 7278.75, 7433.5, "CANDIDATE", 7278.75]);
  assert.equal(s.w4BHigh, undefined); // the (iv) legs are parentLegs: not a Submicro W4, not a live C-down trend
  assert.deepEqual([s.parentLegs.aLow.price, s.parentLegs.bHigh.price, s.parentLegs.cLow.price], [7315.5, 7433.5, 7278.75]);
  const m = lower(AFTER).micro;
  assert.equal(m.stage, MICRO_W5_COMPLETE_STAGE);
  assert.deepEqual(m.waves.map(w => [w.mark, w.to.price, w.length]), [["①", 7340.5, 357.75], ["②", 7223.5, 117], ["③", 7428.25, 204.75], ["④", 7380.5, 47.75], ["⑤", 7437, 56.5]]);
  assert.deepEqual([m.levels, m.waveEnd.status, m.waveEnd.price, m.headline], [[], "COMPLETE", 7437, "MICRO ⑤ COMPLETE AT 7437.00 = MINUTE (iii) END — MINUTE (iv) DOWN"]);
  // Pure builder fails closed without a full count.
  const c = LIVE.cardAnchorsAt(AFTER);
  assert.equal(buildMinuteW4Recount1206V1({card: c, t: R - 1}), null);
  const {"minute.w4.c.low": gone, ...partial} = c;
  assert.equal(buildMinuteW4Recount1206V1({card: partial, t: AFTER}), null);
});

test("retired: no card or fibLevels after 21:01Z carries the black Micro ⑤ / Submicro (1)-(2) lines; before 21:01Z unchanged", () => {
  const v = view(AFTER), f = fib(AFTER, v);
  const L = v.ownerNov29LowerDegree;
  for (const d of ["micro", "submicro", "minute", "minor"]) {
    const txt = JSON.stringify({card: L[d], fib: f[d]});
    for (const gone of ["7532.75", "7392.75", "7422.5", "7394.25", "7508.25"]) assert.ok(!txt.includes(gone), `${d} still shows ${gone}`);
    for (const k of [L[d]?.killRule?.price, L[d]?.hardLimit?.price, f[d]?.killRule?.price, f[d]?.hardLimit?.price]) assert.ok(![7315.5, 7318].includes(k), `${d} kill/limit ${k}`);
  }
  // Old kill rules no longer cover any degree after 21:01Z (their count anchors are not in force).
  assert.deepEqual([L.micro.watching, L.submicro.watching, L.micro.transitionState, L.submicro.transitionState], [false, false, "CURRENT", "CURRENT"]);
  // Before 21:01Z: cards, touches, transitions and fibLevels byte-identical to the pre-12/06 file.
  for (const iso of ["2026-12-04T20:00:00Z", "2026-12-06T21:00:00Z"]) {
    const t = ms(iso);
    assert.deepEqual(lower(t), {...lower(t, PRE), anchorSource: ANCHOR_SOURCE_FILE});
    const bars = [{time: (t - 2 * T) / 1000, open: 7300, high: 7303, low: 7298, close: 7301}];
    assert.deepEqual(JSON.stringify(view(t, LIVE, bars)), JSON.stringify(view(t, PRE, bars)), iso);
  }
});

test("touches: owner C low marks 1.0 / 1.272; a later closed 10m low at 7236 touches 1.618 (C extending), never the live quote", () => {
  const s = view(AFTER).ownerNov29LowerDegree.submicro;
  assert.deepEqual(s.levels.map(l => [l.price, l.status, l.touchEvidenceType ?? null, l.touchedAt ?? null]), [
    [7312, "TOUCHED", "OWNER_C_LOW", "2026-12-04T20:10:00Z"], [7279, "TOUCHED", "OWNER_C_LOW", "2026-12-04T20:10:00Z"], [7237, "WATCH", null, null], [7190.5, "WATCH", null, null]]);
  const dropAt = R + 7 * T; // the 7236 bar closes at R + 7 x 10m (22:11Z, before the 22:19Z floor correction)
  const before = view(dropAt - 1, LIVE, tape(true)).ownerNov29LowerDegree.submicro, after = view(dropAt, LIVE, tape(true)).ownerNov29LowerDegree.submicro;
  assert.deepEqual([before.levels[2].status, after.levels[2].status, after.levels[2].touchEvidenceType, after.levels[3].status], ["WATCH", "TOUCHED", "ES_10M_COMPLETED_OHLC", "WATCH"]);
});

test("outputs: wave-read-inputs fibLevels, chart nodes, Engine 3/4 shared Submicro reader, Engine 6 advisory", () => {
  const v = view(AFTER), f = fib(AFTER, v);
  assert.deepEqual([f.minute.stage, f.minute.levels.map(l => l.price), f.minute.hardLimit.price, f.minute.waveEnd.status, f.minute.confirmRule.price, f.minute.overlapFlag],
    [MINUTE_W4_STAGE, [7329.75, 7263.5, 7210, 7156.25, 7080], 6982.75, "CANDIDATE", 7433.5, "R2_OVERLAP_OWNER_ACCEPTED"]);
  assert.deepEqual(f.minute.next.levels.map(l => l.price), [7535.25, 7611.25, 7694]);
  assert.deepEqual([f.submicro.stage, f.submicro.activeWave, f.submicro.levels.map(l => [l.price, l.status]), f.submicro.killRule.price, f.submicro.cLow],
    [SUBMICRO_PARENT_C_STAGE, "C", [[7312, "TOUCHED"], [7279, "TOUCHED"], [7237, "WATCH"], [7190.5, "WATCH"]], 7278.75, {price: 7278.75, length: 154.75, ratioOfA: 1.27}]);
  assert.deepEqual([f.micro.stage, f.micro.levels], [MICRO_W5_COMPLETE_STAGE, []]);
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...v}});
  assert.deepEqual(n.degrees.micro.nodes.map(x => [x.label, x.price]), [["① start", 6982.75], ["① High", 7340.5], ["② Low", 7223.5], ["③ High", 7428.25], ["④ Low", 7380.5], ["⑤ High", 7437]]);
  assert.deepEqual(n.degrees.submicro.nodes.map(x => [x.label, x.price]), [["Minute (iv) A Low", 7315.5], ["Minute (iv) B High", 7433.5], ["Minute (iv) C Low (end candidate)", 7278.75]]);
  assert.deepEqual(n.degrees.submicro.levelLines.map(l => [l.kind, l.price]), [["C_TARGET", 7312], ["C_TARGET", 7279], ["C_TARGET", 7237], ["C_TARGET", 7190.5], ["INVALIDATION", 7278.75], ["CONFIRM", 7433.5]]);
  assert.ok(n.degrees.submicro.levelLines.every(l => l.displayOnly === true && l.noExecution === true));
  // Engine 3 / Engine 4 shared reader (unchanged code): what they read from the new card.
  const ews = {currentWavelength: v};
  const c = readSubmicroCard({engine22WaveStrategy: ews, now: AFTER, bars10m: [], r6: true});
  assert.deepEqual([c.read, c.wave, c.direction, c.corrective, c.complete, c.nextLevel, c.invalidation.price, c.invalidation.when, c.expectedSide, c.expectation.state, c.waveEnd.status, c.waveEnd.aPlusPlusEligible],
    [true, "C", "DOWN", true, false, {ratio: 1.618, price: 7237}, 6982.75, "CLOSE_BELOW", "LONG", "ACTIVE", "CANDIDATE", false]);
  assert.deepEqual(c.levels.map(l => [l.ratio, l.price, l.touched]), [[1, 7312, true], [1.272, 7279, true], [1.618, 7237, false], [2, 7190.5, false]]);
  assert.equal(readSubmicroCard({engine22WaveStrategy: ews, now: R - 1, bars10m: []}).reasonIfNot, "SUBMICRO_CARD_FROM_THE_FUTURE");
  const ctx = normalizeEngine22Submicro({engine22WaveStrategy: ews, now: AFTER, seen: {}});
  assert.deepEqual([ctx.phase, ctx.wave, ctx.trendDirection], ["CORRECTION", "B_OR_UNKNOWN", null]); // a C end CANDIDATE is not a live C-down trend
  assert.equal(normalizeEngine22Fib({engine22WaveStrategy: ews, now: AFTER}).reason, "ENGINE22_FIB_NOT_IN_SNAPSHOT");
  const adv = buildEngine6AdvisoryContext({snapshot: {strategies: {"intraday_scalp@10m": {engine22WaveStrategy: ews}}}}).wave.ownerLowerDegreeTransition;
  assert.deepEqual([adv.micro.stage, adv.micro.activeWave, adv.submicro.stage, adv.submicro.activeWave, adv.submicro.direction, adv.noEntryPermission],
    [MICRO_W5_COMPLETE_STAGE, "W5", SUBMICRO_PARENT_C_STAGE, "C", "DOWN", true]);
});

test("Engine 6 permission byte-identical with the 12/06 recount (research context only)", () => {
  const v = view(AFTER), b = view(AFTER, PRE);
  assert.notEqual(JSON.stringify(v.ownerNov29LowerDegree), JSON.stringify(b.ownerNov29LowerDegree));
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
});

test("Sheet: owner rows already logged (Minute 19-23, Micro 33-37) are not appended again; the black ③ / ④ supersede rows are", () => {
  // Copy of the owner rows read 2026-12-06 (A:E; F shortened), padded from row 1.
  const pad = n => Array.from({length: n}, (_, i) => [`filler ${i + 1}`, "—", "—", "—", "—", "—"]);
  const minute = [...pad(18),
    ["2026-12-06 OWNER DECISION (RECOUNT)", "Minute (iii) high (iii complete; (iv) DOWN started)", "2026-12-02", "6:30", "7437", "UNVERIFIED / OWNER_APPROVED · Owner 12/06 10:35 AZ"],
    ["2026-12-06 OWNER DECISION (MINUTE iv)", "Minute (iv) A low", "2026-12-03", "5:30", "7315.5", "UNVERIFIED / OWNER_APPROVED · A = 121.50"],
    ["2026-12-06 OWNER DECISION (MINUTE iv)", "Minute (iv) B high", "2026-12-03", "10:30", "7433.5", "UNVERIFIED / OWNER_APPROVED · regular flat"],
    ["2026-12-06 OWNER DECISION (MINUTE iv)", "Minute (iv) C low = (iv) end CANDIDATE", "2026-12-04", "13:00", "7278.75", "CANDIDATE / OWNER_APPROVED · C = 1.27 x A"],
    ["2026-12-06 OWNER NOTE", "Minute (iii) top time/price", "2026-12-02", "6:30 or 10:30 (owner to confirm)", "7437", "time pending owner"]];
  const micro = [...pad(32),
    ["2026-12-06 OWNER DECISION (RED = ACTUAL)", "Micro ① high (inside Minute iii)", "2026-11-27", "~01:50", "7340.5", "UNVERIFIED / OWNER_APPROVED · red ①"],
    ["2026-12-06 OWNER DECISION (RED = ACTUAL)", "Micro ② low", "2026-11-27", "8:00", "7223.5", "UNVERIFIED / OWNER_APPROVED · Same as black ②."],
    ["2026-12-06 OWNER DECISION (RED = ACTUAL)", "Micro ③ high", "2026-12-01", "13:45", "7428.25", "UNVERIFIED / OWNER_APPROVED · 204.75"],
    ["2026-12-06 OWNER DECISION (RED = ACTUAL)", "Micro ④ low", "2026-12-02", "0:10", "7380.5", "UNVERIFIED / OWNER_APPROVED · no overlap"],
    ["2026-12-06 OWNER DECISION (RED = ACTUAL)", "Micro ⑤ high = Minute (iii) end", "2026-12-02", "6:30", "7437", "UNVERIFIED / OWNER_APPROVED · owner value 7437"],
    ["2026-12-06 SUPERSEDED (BLACK = WHAT WE THOUGHT)", "Black Micro count rows 30-33", "2026-12-03", "—", "—", "SUPERSEDED · black ③ / ④ / ⑤"]];
  // The 21:01Z change only (the 22:39Z owner point corrections are logged in Minute History rows 25-27).
  const ids = fileDoc.anchors.filter(a => (a.publishFromUtc === RECOUNT_1206_UTC && a.supersededFromUtc === undefined) || a.supersededFromUtc === RECOUNT_1206_UTC)
    .filter(a => a.degree !== "submicro");
  const plan = planSheetSync(ids, {existingRowsByTab: {"Minute History": minute, "Micro History": micro}});
  // Micro row 38 records the black count in words (no "supersedes row N" on an OWNER_APPROVED row), so the two SUPERSEDED status
  // rows are appended (append-only, never an edit).
  assert.deepEqual(plan.rows.map(r => [r.anchorId, r.tab, r.values[0]]), [
    ["micro-w3-high-7438-25-recount", "Micro History", "2026-12-03 OWNER DECISION (SUPERSEDED)"],
    ["micro-w4-low-7318-recount", "Micro History", "2026-12-03 OWNER DECISION (SUPERSEDED)"]]);
  assert.deepEqual(plan.skipped.map(s => s.sheetRow).sort((x, y) => x - y), [20, 21, 22, 35, 36]);
});

// ---- Owner correction 2026-12-06 15:19 AZ (from 22:19Z): a wave 4's hard limit is the wave 1 top, not the wave 3 start ----
// POST: after the floor fix, before the owner point corrections (22:39Z; see the last test).
const FIX = ms("2026-12-06T22:19:00Z"), POST = ms("2026-12-06T22:30:00Z");
test("floor fix: from 22:19Z the (iv) floor / kill = C low 7278.75 (count dead below); (i) top 7314.25 passed; no 6982.75 hard limit", () => {
  assert.equal(MINUTE_W4_FLOOR_FROM_UTC, "2026-12-06T22:19:00Z");
  const m = lower(POST).minute, s = lower(POST).submicro;
  assert.deepEqual([m.hardLimit.price, m.floor.price, m.killRule.price, m.killRule.alternate, m.killRule.alternateType], [7278.75, 7278.75, 7278.75, "Count dead: owner to recount", "COUNT_DEAD"]);
  assert.deepEqual([m.w1TopLimit.price, m.w1TopLimit.passedBy, m.w1TopLimit.status], [7314.25, 35.5, "PASSED_OWNER_ACCEPTED_OVERLAP"]);
  assert.deepEqual(m.levels.map(l => [l.price, l.status ?? "WATCH"]), [[7329.75, "TOUCHED"], [7263.5, "BELOW_FLOOR"], [7210, "BELOW_FLOOR"], [7156.25, "BELOW_FLOOR"], [7080, "BELOW_FLOOR"]]);
  assert.ok(m.levels.filter(l => l.belowFloor).every(l => l.floorLabel === "below the C low: count dead" && l.live === false));
  assert.deepEqual(m.bearCase.levels.map(l => l.price), [7210, 6982.75]);
  // 6982.75 survives only as the (iii) start (waves) and the bear case; never as a hard limit / kill / structural reference.
  for (const x of [m.hardLimit, m.floor, m.killRule, s.hardLimit, s.killRule]) assert.ok(!JSON.stringify(x).includes("6982.75"));
  assert.notEqual(m.structuralReference, 6982.75);
  assert.deepEqual([m.confirmRule.price, m.next.levels.map(l => l.price)], [7433.5, [7535.25, 7611.25, 7694]]);
  // Submicro: only 1.0 (reached) and 1.272 (HIT) stay live; 1.618 / 2.0 move to belowFloorLevels.
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), [[1, 7312], [1.272, 7279]]);
  assert.deepEqual(s.belowFloorLevels.map(l => [l.ratio, l.price, l.status, l.floorLabel]), [[1.618, 7237, "BELOW_FLOOR", "below the floor: not valid"], [2, 7190.5, "BELOW_FLOOR", "below the floor: not valid"]]);
  assert.deepEqual([s.hardLimit.price, s.killRule.alternate], [7278.75, "Count dead: owner to recount"]);
  // Before 22:19Z: unchanged (6982.75 hard limit, C extending, four live targets).
  const pre = lower(FIX - 1);
  assert.deepEqual([pre.minute.hardLimit.price, pre.submicro.levels.length, pre.submicro.belowFloorLevels, pre.minute.killRule.alternate],
    [6982.75, 4, undefined, "(iv) not done: C extending (next C targets 7237.00 / 7190.50)"]);
});

test("floor fix outputs: Engine 3/4 reader invalidation 7278.75, no next level 7237 / 7190.50; a close below cancels LONG; fibLevels; chart; Engine 6 identical", () => {
  const v = view(POST), ews = {currentWavelength: v};
  const c = readSubmicroCard({engine22WaveStrategy: ews, now: POST, bars10m: [], r6: true});
  assert.deepEqual([c.invalidation.price, c.invalidation.when, c.nextLevel, c.levels.map(l => l.price), c.expectedSide, c.expectation.state],
    [7278.75, "CLOSE_BELOW", null, [7312, 7279], "LONG", "ACTIVE"]);
  const bar = t => ({startMs: t - T, closeTimeMs: t, close: 7270});
  const dead = readSubmicroCard({engine22WaveStrategy: ews, now: POST, bars10m: [bar(POST - T)], r6: true});
  assert.deepEqual([dead.expectation.state, dead.expectation.reason, dead.expectedSide], ["CANCELLED", "INVALIDATION_BROKEN_10M_CLOSE", null]);
  const f = fib(POST, v);
  assert.deepEqual(f.minute.levels.map(l => l.status), ["TOUCHED", "BELOW_FLOOR", "BELOW_FLOOR", "BELOW_FLOOR", "BELOW_FLOOR"]);
  assert.deepEqual([f.minute.hardLimit.price, f.minute.floor.price, f.minute.w1TopLimit.price, f.submicro.hardLimit.price, f.submicro.killRule.alternate],
    [7278.75, 7278.75, 7314.25, 7278.75, "Count dead: owner to recount"]);
  assert.deepEqual(f.submicro.belowFloorLevels.map(l => [l.price, l.status]), [[7237, "BELOW_FLOOR"], [7190.5, "BELOW_FLOOR"]]);
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...v}});
  assert.deepEqual(n.degrees.submicro.levelLines.map(l => [l.kind, l.price]), [["C_TARGET", 7312], ["C_TARGET", 7279], ["INVALIDATION", 7278.75], ["CONFIRM", 7433.5]]);
  assert.equal(n.degrees.submicro.levelLines.find(l => l.kind === "INVALIDATION").label, "Minute (iv) floor: 10m close below 7278.75 = count dead");
  const b = view(POST, PRE);
  const snap = x => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: x}}}});
  const setup = {zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, engine5: {total: 72}};
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
});

test("chart (owner 15:36 AZ, with the floor fix): Minute (0)-(iii) + (iv) A / B / C nodes; Submicro lines only; retired Minute 7671 model hidden", () => {
  const legacy = {selectionStatus: "RESEARCH_ONLY", degree: "minute", version: "engine22.minuteW1FormingNov9Research.v1",
    anchors: {w1EndingHigh: 7671, w1EndingHighLocalTime: "2026-11-11 08:00 AZ"}};
  const cw = t => ({symbol: "ES", ...view(t), degrees: {minute: {ownerMinuteW1FormingNov9Research: legacy}}});
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: cw(POST)});
  // Before the owner gave the (0) time (22:39Z) there is no (0) node (no invented time).
  assert.deepEqual(n.degrees.minute.nodes.map(x => [x.label, x.price, x.ownerArizonaTime]), [
    ["(i)", 7314.25, "2026-11-23 08:30 AZ"], ["(ii)", 6982.75, "2026-11-25 07:30 AZ"],
    ["(iii)", 7437, "2026-12-02 06:30 AZ"], ["(iv) A", 7315.5, "2026-12-03 05:30 AZ"], ["(iv) B", 7433.5, "2026-12-03 10:30 AZ"],
    ["(iv) C = (iv) end (CANDIDATE)", 7278.75, "2026-12-04 13:00 AZ"]]);
  assert.ok(n.degrees.minute.nodes.every(x => x.sourcePath === "currentWavelength.ownerNov29LowerDegree.minute" && x.waveCompletionConfirmed === false && x.noExecution === true));
  assert.deepEqual(n.degrees.submicro.nodes, []);
  assert.deepEqual(n.degrees.submicro.levelLines.map(l => l.kind), ["C_TARGET", "C_TARGET", "INVALIDATION", "CONFIRM"]);
  assert.deepEqual(n.degrees.micro.nodes.map(x => x.price), [6982.75, 7340.5, 7223.5, 7428.25, 7380.5, 7437]);
  // Before the floor fix: the old view (legacy Minute 7671 shown, Submicro (iv) leg nodes) is unchanged.
  const pre = buildEngine22WorkingWaveNodesV1({currentWavelength: cw(FIX - 60000)});
  assert.deepEqual(pre.degrees.minute.nodes.map(x => [x.label, x.price]), [["W1 ending high", 7671]]);
  assert.deepEqual(pre.degrees.submicro.nodes.map(x => x.price), [7315.5, 7433.5, 7278.75]);
});

// ---- Owner point corrections 2026-12-06 15:39 AZ (from 22:39Z; Minute History rows 25-27) ----
test("owner corrections 22:39Z: (0) 6899 @ 14:00, (ii) 6983.75 @ 07:00, (iii) = ⑤ 7437.25 @ 10:00; every number rechecked", () => {
  const T2 = ms("2026-12-06T22:39:00Z"), AT = ms("2026-12-06T23:00:00Z");
  const c = LIVE.cardAnchorsAt(AT);
  assert.deepEqual(["minute.w1.low", "minute.w2.low", "minute.w3.high", "micro.w5.high", "micro.w1.low"].map(r => [c[r].price, c[r].dateAz, c[r].timeAz]),
    [[6899, "2026-11-20", "14:00"], [6983.75, "2026-11-25", "07:00"], [7437.25, "2026-12-02", "10:00"], [7437.25, "2026-12-02", "10:00"], [6983.75, "2026-11-25", "07:00"]]);
  const noRefs = x => Object.fromEntries(Object.entries(x).filter(([r]) => !r.includes("structuralReference")).map(([r, a]) => [r, [a.price, a.dateAz, a.timeAz]]));
  assert.deepEqual(noRefs(FALLBACK.cardAnchorsAt(AT)), noRefs(c));
  assert.equal(LIVE.cardAnchorsAt(T2 - 1)["minute.w2.low"].price, 6982.75); // earlier window unchanged
  const L = lower(AT), m = L.minute, s = L.submicro;
  assert.equal(m.w3.length, 453.5);
  const table = [[0.236, 7330.25], [0.382, 7264], [0.5, 7210.5], [0.618, 7157], [0.786, 7080.75]];
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price]), table);
  for (const [r, p] of table) assert.equal(q(7437.25 - 453.5 * r), p, String(r));
  assert.deepEqual(m.levels.map(l => l.status ?? "WATCH"), ["TOUCHED", "BELOW_FLOOR", "BELOW_FLOOR", "BELOW_FLOOR", "BELOW_FLOOR"]);
  assert.deepEqual([m.abc.a.length, m.abc.b.percentOfA, m.abc.c.ratioOfA], [121.75, 97, 1.27]);
  assert.deepEqual([m.hardLimit.price, m.w1TopLimit.price, m.killRule.price, m.killRule.alternate], [7278.75, 7314.25, 7278.75, "Count dead: owner to recount"]);
  assert.deepEqual(m.next.levels.map(l => l.price), [7535.25, 7611.5, 7694]);
  assert.deepEqual(m.next.levels.map(l => l.price), [q(7278.75 + 415.25 * 0.618), q(7278.75 + 538.25 * 0.618), q(7278.75 + 415.25)]);
  assert.deepEqual(m.bearCase.levels.map(l => l.price), [7210.5, 6983.75]);
  // Submicro C targets: B 7433.50 - A 121.75 x ratio; 1.272 = the C low exactly (C confirms); 1.618 / 2.0 below the floor.
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price, l.hitLabel ?? null]), [[1, 7311.75, null], [1.272, 7278.75, "C confirms (1.272 × A at 7278.75)"]]);
  assert.deepEqual(s.belowFloorLevels.map(l => [l.ratio, l.price]), [[1.618, 7236.5], [2, 7190]]);
  for (const l of [...s.levels, ...s.belowFloorLevels]) assert.equal(l.price, q(7433.5 - 121.75 * l.ratio));
  assert.deepEqual(L.micro.waves.map(w => [w.mark, w.to.price, w.length]), [["①", 7340.5, 356.75], ["②", 7223.5, 117], ["③", 7428.25, 204.75], ["④", 7380.5, 47.75], ["⑤", 7437.25, 56.75]]);
  // Engine 3/4 shared reader and the chart after the corrections.
  const v = view(AT);
  const rc = readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: AT, bars10m: [], r6: true});
  assert.deepEqual([rc.invalidation.price, rc.nextLevel, rc.levels.map(l => [l.price, l.touched])], [7278.75, null, [[7311.75, true], [7278.75, true]]]);
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...v}});
  assert.deepEqual(n.degrees.minute.nodes.map(x => [x.label, x.price, x.ownerArizonaTime]), [
    ["(0)", 6899, "2026-11-20 14:00 AZ"], ["(i)", 7314.25, "2026-11-23 08:30 AZ"], ["(ii)", 6983.75, "2026-11-25 07:00 AZ"], ["(iii)", 7437.25, "2026-12-02 10:00 AZ"],
    ["(iv) A", 7315.5, "2026-12-03 05:30 AZ"], ["(iv) B", 7433.5, "2026-12-03 10:30 AZ"], ["(iv) C = (iv) end (CANDIDATE)", 7278.75, "2026-12-04 13:00 AZ"]]);
  assert.deepEqual(n.degrees.micro.nodes.map(x => x.price), [6983.75, 7340.5, 7223.5, 7428.25, 7380.5, 7437.25]);
});

test("Sentinel #640 follow-ups: Micro ⑤ label owner-set from 22:39Z; card publishedAtUtc follows content (Submicro keeps 21:01Z for Engine 3/4)", () => {
  const pre = lower(ms("2026-12-06T22:30:00Z")), post = lower(ms("2026-12-06T23:00:00Z")), first = lower(ms("2026-12-06T22:00:00Z"));
  assert.equal(pre.micro.waveEnd.label, "Micro ⑤ high 7437.00 = Minute (iii) end (time 06:30 kept; owner to confirm 06:30 vs 10:30)");
  assert.equal(post.micro.waveEnd.label, "Micro ⑤ high 7437.25 = Minute (iii) end (12/02 10:00 AZ, owner-set)");
  assert.deepEqual([first.minute.publishedAtUtc, pre.minute.publishedAtUtc, post.minute.publishedAtUtc, post.micro.publishedAtUtc, post.micro.waveEnd.publishedAtUtc],
    ["2026-12-06T21:01:00Z", "2026-12-06T22:19:00Z", "2026-12-06T22:39:00Z", "2026-12-06T22:39:00Z", "2026-12-06T22:39:00Z"]);
  assert.deepEqual([post.submicro.publishedAtUtc, post.submicro.contentUpdatedAtUtc, pre.submicro.contentUpdatedAtUtc], ["2026-12-06T21:01:00Z", "2026-12-06T22:39:00Z", "2026-12-06T22:19:00Z"]);
  assert.equal(post.minute.publishFromUtc, "2026-12-06T21:01:00Z");
});

// ---- Engine 3 Lead 12/06 16:09 AZ (from 23:09Z): the Minute (iv) C wave end as its own state on the Submicro card ----
test("C wave end state: CANDIDATE 7278.75 'C 1.272', first-touch bar 12/04 13:20 AZ, first published 21:59:13Z; END_CANDIDATE; (v) UP active; kill / confirm", () => {
  const S = ms("2026-12-06T23:09:00Z"), AT = ms("2026-12-06T23:30:00Z");
  const s = lower(AT).submicro;
  assert.deepEqual([s.status, s.waveEnd.status, s.waveEnd.price, s.waveEnd.level, s.waveEnd.touchedAt, s.waveEnd.publishFromUtc, s.waveEnd.publishedAtUtc],
    ["END_CANDIDATE", "CANDIDATE", 7278.75, "C 1.272", "2026-12-04T20:20:00Z", "2026-12-06T21:59:13Z", "2026-12-06T21:59:13Z"]);
  assert.deepEqual([s.expectedNext.wave, s.expectedNext.degree, s.expectedNext.direction, s.expectedNext.active], ["(v)", "minute", "UP", true]);
  assert.deepEqual([s.kill.price, s.kill.timeframe, s.kill.type, s.confirm.price, s.confirm.timeframe, s.confirm.type], [7278.75, "10m", "CLOSE_BELOW", 7433.5, "10m", "CLOSE_ABOVE"]);
  assert.ok(Date.parse(s.waveEnd.publishFromUtc) <= AT && Date.parse(s.waveEnd.touchedAt) < Date.parse(s.waveEnd.publishFromUtc));
  // Convention: touchedAt = 10m bar start, observedAtUtc = that bar's close; the 1.272 ladder level uses the same bar.
  assert.deepEqual([s.waveEnd.observedAtUtc, s.waveEnd.touchBar], ["2026-12-04T20:30:00Z", {startUtc: "2026-12-04T20:20:00Z", low: 7278.25, source: "ES_BAR_ARCHIVE_10M_ESZ6"}]);
  const v = view(AT).ownerNov29LowerDegree.submicro;
  assert.deepEqual(v.levels.map(l => [l.price, l.touchedAt, l.touchObservedAtUtc ?? null]),
    [[7311.75, "2026-12-04T20:10:00Z", null], [7278.75, "2026-12-04T20:20:00Z", "2026-12-04T20:30:00Z"]]);
  const vPre = view(S - 60000).ownerNov29LowerDegree.submicro; // before 23:09Z: unchanged
  assert.deepEqual(vPre.levels.map(l => l.touchedAt), ["2026-12-04T20:10:00Z", "2026-12-04T20:10:00Z"]);
  // Before 23:09Z: unchanged (no card status, no kill / confirm, the #639 waveEnd).
  const pre = lower(S - 1).submicro;
  assert.deepEqual([pre.status, pre.kill, pre.confirm, pre.waveEnd.publishedAtUtc, pre.waveEnd.level, pre.expectedNext], [undefined, undefined, undefined, "2026-12-06T21:01:00Z", undefined, undefined]);
  // The Minute / Micro cards are not touched by this change.
  assert.deepEqual(lower(AT).minute, {...lower(AT).minute});
});

test("C wave end transitions on closed 10m bars after the first touch: CONFIRMED > 7433.50, KILLED < 7278.75; stored, never reverts; Engine 3/4 reads", () => {
  const AT = ms("2026-12-06T23:40:00Z"), t0 = ms("2026-12-06T23:00:00Z");
  const run = (closes, t, storePath = null, previous = null) => {
    const bars = closes.map((c, i) => ({time: (t0 + i * T) / 1000, open: 7300, high: Math.max(7300, c), low: Math.min(7300, c), close: c}));
    const b = bars.filter(x => x.time * 1000 + T <= t);
    const cw = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7300, ownerNov29LowerDegree: lower(t)},
      currentPrice: 7300, bars10m: b, evaluationTimeMs: t, storePath, previousWavelength: previous});
    return {cw, b};
  };
  const read = (cw, t, b, r6) => readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6,
    bars10m: b.map(x => ({startMs: x.time * 1000, closeTimeMs: x.time * 1000 + T, close: x.close}))});
  // Candidate: no decisive close.
  let {cw, b} = run([7300, 7320], AT);
  let s = cw.ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.waveEnd.status, s.status], ["CANDIDATE", "END_CANDIDATE"]);
  let c = read(cw, AT, b, true);
  assert.deepEqual([c.wave, c.status, c.complete, c.invalidation.price, c.expectedSide, c.expectation.state, c.waveEnd.status, c.waveEnd.publishedAt, c.waveEnd.aPlusPlusEligible],
    ["C", "DEVELOPING", false, 7278.75, "LONG", "ACTIVE", "CANDIDATE", "2026-12-06T21:59:13.000Z", false]);
  // Confirmed: the 23:10Z bar closes 7440 (> 7433.50) -> CONFIRMED at its close (23:20Z), never earlier.
  ({cw, b} = run([7300, 7440], AT));
  s = cw.ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.waveEnd.status, s.waveEnd.statusChangedAtUtc, s.waveEnd.publishedAtUtc, s.status, s.expectedNext.active, s.expectedNext.after],
    ["CONFIRMED", "2026-12-06T23:20:00.000Z", "2026-12-06T23:20:00.000Z", "END_CONFIRMED", true, "NOW"]);
  c = read(cw, AT, b, true);
  assert.deepEqual([c.status, c.complete, c.waveEnd.status, c.waveEnd.aPlusPlusEligible, c.expectedSide, c.expectation.state], ["COMPLETE", true, "CONFIRMED", true, "LONG", "ACTIVE"]);
  assert.equal(run([7300, 7440], ms("2026-12-06T23:19:59Z")).cw.ownerNov29LowerDegree.submicro.waveEnd.status, "CANDIDATE");
  // Killed: a close 7270 (< 7278.75) -> KILLED, count dead; Engine 3/4 expectation CANCELLED by the same close.
  ({cw, b} = run([7300, 7270], AT));
  s = cw.ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.waveEnd.status, s.status, s.expectedNext.active, s.expectedNext.label], ["KILLED", "COUNT_DEAD", false, "None — count dead, owner to recount"]);
  c = read(cw, AT, b, true);
  assert.deepEqual([c.expectation.state, c.expectation.reason, c.expectedSide, c.complete], ["CANCELLED", "INVALIDATION_BROKEN_10M_CLOSE", null, false]);
  // Stored: once seen, the event survives the bar rolling out of the window.
  const store = path.join(tmp, "e22-cend-store.json");
  run([7300, 7270], AT, store);
  const later = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7300, ownerNov29LowerDegree: lower(AT + 3 * T)},
    currentPrice: 7300, bars10m: [], evaluationTimeMs: AT + 3 * T, storePath: store});
  assert.equal(later.ownerNov29LowerDegree.submicro.waveEnd.status, "KILLED");
  // Engine 6 permission identical with the new state.
  const v = view(AT), base = view(ms("2026-12-06T23:08:00Z"));
  const snap = x => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: x}}}});
  const setup = {zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, engine5: {total: 72}};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: v, snapshot: snap(v)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: base, snapshot: snap(base)}, setup}));
});
