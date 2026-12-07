// Engine 22: owner degree recount 2026-12-03 15:44 AZ (22:44Z). Ladder Primary > Intermediate > Minor > Minute > Micro >
// Submicro; five waves of one degree make one wave of the next. Minute (i) 6899 -> 7314.25, (ii) 6982.75, (iii) up = Micro
// ① 7340.50, ② 7223.50, ③ 7438.25, ④ 7318.00, ⑤ up = Submicro (1) 7432.00, (2) 7394.25, (3) next. Synthetic bars only.
// Research only: point in time (before 22:44Z byte-identical), Engine 6 permission unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, RECOUNT_UTC} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, W5_END_ZONE_STAGE, DEGREE_RECOUNT_FROM_UTC, retraceStandardLevelsV1, applyRetraceStandardV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateInnerRetraceV1} from "../logic/engine22/legs/buildCorrectionInnerLegsV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {planSheetSync} from "../scripts/engine22SheetRowsFromAnchors.js";
import {loadPreRecount, preW2AbcDoc} from "./fixtures/engine22PreRecount20261203.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-recount-"));
const clone = x => JSON.parse(JSON.stringify(x));
const fileDoc = JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
const LIVE = loadOwnerAnchors();
const PRE = loadPreRecount(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE).anchors;
const FALLBACK = loadOwnerAnchors({filePath: path.join(tmp, "missing.json")});
const T = 600000, q = v => Math.round(v / 0.25) * 0.25, ms = iso => Date.parse(iso);
const RC = ms(RECOUNT_UTC);
function tape(pivots) {
  const [t0, p0] = pivots[0];
  const out = [{time: ms(t0) / 1000, open: p0 + 1, high: p0 + 2, low: p0, close: p0 + 1.5}];
  for (let i = 1; i < pivots.length; i++) {
    const a = ms(pivots[i - 1][0]), p = pivots[i - 1][1], b = ms(pivots[i][0]), v = pivots[i][1], n = (b - a) / T;
    for (let j = 1; j <= n; j++) {
      const x0 = q(p + (v - p) * (j - 1) / n), x1 = j === n ? v : q(p + (v - p) * j / n);
      out.push({time: (a + j * T) / 1000, open: x0, high: Math.max(x0, x1), low: Math.min(x0, x1), close: x1});
    }
  }
  return out;
}
// 12/03 shape: ④ 7318 (12:10Z), wick 7315.50 (12:50Z), (1) 7432.25 (17:50Z), (2) 7394.25 (19:40Z = 12:40 AZ), then up.
const TAPE = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T12:30:00Z", 7334], ["2026-12-03T12:50:00Z", 7315.5], ["2026-12-03T17:50:00Z", 7432.25],
  ["2026-12-03T18:00:00Z", 7432], ["2026-12-03T19:40:00Z", 7394.25], ["2026-12-03T21:30:00Z", 7425], ["2026-12-03T23:30:00Z", 7440], ["2026-12-04T02:00:00Z", 7455]]);
const upTo = (bars, t) => bars.filter(b => b.time * 1000 + T <= t);
const lower = (t, a = LIVE) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
const view = (t, a = LIVE, bars = TAPE) => {
  const b = upTo(bars, t), px = b.length ? b[b.length - 1].close : 7390;
  return applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: lower(t, a)}, currentPrice: px, bars10m: b, evaluationTimeMs: t}), bars10m: b, evaluationTimeMs: t, ownerAnchors: a});
};
const fib = (t, v, a = LIVE) => buildWaveReadInputsResponse(extractWaveReadState({snapshot: {ok: true, symbol: "ES", now: new Date(t).toISOString(),
  emaPosture: {tenMinute: {bars: []}}, strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: v}}}}, ownerAnchors: a}),
  {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"}).fibLevels;
const AFTER = ms("2026-12-03T23:30:00Z"); // after the owner's 16:19 AZ update (23:19Z): Submicro (2) is an ABC
const W3T = ms("2026-12-03T23:00:00Z"); // inside 22:44Z-23:19Z: the Submicro (3) card as built from (2) 7394.25

test("anchor file: recount slices from 22:44Z; superseded anchors keep their windows; fallback carries the same slices", () => {
  assert.equal(RECOUNT_UTC, "2026-12-03T22:44:00Z");
  assert.equal(DEGREE_RECOUNT_FROM_UTC, RECOUNT_UTC);
  assert.deepEqual([LIVE.source, LIVE.errors], [ANCHOR_SOURCE_FILE, []]);
  const pt = c => Object.fromEntries(Object.entries(c).sort().map(([r, a]) => [r, [a.price, a.dateAz, a.timeAz]]));
  // Before 22:44Z: exactly the pre-recount card anchors (every role, every field).
  for (const iso of ["2026-12-01T20:00:00Z", "2026-12-02T20:00:00Z", "2026-12-03T19:30:00Z", "2026-12-03T22:43:59Z"])
    assert.deepEqual(LIVE.cardAnchorsAt(ms(iso)), PRE.cardAnchorsAt(ms(iso)), iso);
  const now = LIVE.cardAnchorsAt(RC);
  assert.deepEqual(pt(now), {
    "intermediate.structuralReference": [6899, "2026-11-20", null], "micro.w1.high": [7340.5, "2026-11-27", "01:50"], "micro.w1.low": [6982.75, "2026-11-25", "07:30"],
    "micro.w2.low": [7223.5, "2026-11-27", "08:00"], "micro.w3.high": [7438.25, "2026-12-02", "06:30"], "micro.w4.low": [7318, "2026-12-03", "05:15"],
    "minor.w1.low": [6899, "2026-11-20", null], "minute.w1.high": [7314.25, "2026-11-23", "08:30"], "minute.w1.low": [6899, "2026-11-20", null],
    "minute.w2.low": [6982.75, "2026-11-25", "07:30"], "primary.structuralReference": [4807, "2022-01-04", null], "submicro.w1.high": [7432, "2026-12-03", "11:00"],
    "submicro.w1.low": [7318, "2026-12-03", "05:15"], "submicro.w2.low": [7394.25, "2026-12-03", "12:40"]});
  assert.equal(now["micro.w4.low"].ownerPointOnly, true);
  assert.equal(now["micro.w4.low"].w5KillCloseBelow, 7315.5);
  // Fallback: the same points at every time (structural references carry no date in the fallback, as before).
  const noRefs = c => { const {"primary.structuralReference": p, "intermediate.structuralReference": i, ...rest} = pt(c); return rest; };
  for (const iso of ["2026-12-03T22:43:00Z", RECOUNT_UTC, "2026-12-05T00:00:00Z"]) assert.deepEqual(noRefs(FALLBACK.cardAnchorsAt(ms(iso))), noRefs(LIVE.cardAnchorsAt(ms(iso))), iso);
  // Superseded, never rewritten: status, supersededFromUtc, successor; earlier window unchanged.
  const byId = Object.fromEntries(fileDoc.anchors.map(a => [a.id, a]));
  for (const id of ["micro-w1-low-6899", "micro-w1-high-7314-25", "micro-w2-low-6982-75", "submicro-w1-low", "submicro-w1-high", "submicro-w2-low", "submicro-w3-high",
    "submicro-w4-first-low", "submicro-w4-b-high", "submicro-w4-low", "submicro-w5-inner1-high", "minor-w1-low", "minor-w1-high", "minor-w2-low"]) {
    assert.deepEqual([byId[id].status, byId[id].supersededFromUtc, byId[id].supersededOn], ["SUPERSEDED", RECOUNT_UTC, "2026-12-03"], id);
    assert.ok(byId[byId[id].supersededBy], id);
  }
  for (const a of fileDoc.anchors.filter(x => x.publishFromUtc === RECOUNT_UTC))
    assert.deepEqual([a.status === "SUPERSEDED" ? a.supersededFromUtc : a.status, a.decisionDate, a.sourceContract, a.basis, Array.isArray(a.loggedInSheet)],
      [a.id === "submicro-w2-low-7394-25-recount" ? "2026-12-03T23:19:00Z"
        // Owner recount 2026-12-06 (21:01Z): black Micro ③ / ④ and Submicro (1) retired (engine22MinuteW4Recount20261206.test.js).
        : ["micro-w3-high-7438-25-recount", "micro-w4-low-7318-recount", "submicro-w1-low-7318-recount", "submicro-w1-high-7432-recount"].includes(a.id) ? "2026-12-06T21:01:00Z"
        // Owner point corrections 2026-12-06 15:39 AZ (22:39Z): Minute (0) time, (ii) 6983.75 (= Micro ① start).
        : ["micro-w1-low-6982-75-recount", "minute-w1-low", "minute-w2-low"].includes(a.id) ? "2026-12-06T22:39:00Z"
        // Owner degree shift 2026-12-07 (15:32Z): the old Minute (i) high moves up to Minor 1 (engine22MinuteW2Recount20261207.test.js).
        : a.id === "minute-w1-high" ? "2026-12-07T15:32:00Z"
        : "OWNER_APPROVED", "2026-12-03", "ESZ6", "UNVERIFIED", true], a.id);
});

test("validation fails closed on a bad recount anchor (whole file falls back, same cards)", () => {
  const cases = [
    ["④ above ③", d => { d.anchors.find(a => a.id === "micro-w4-low-7318-recount").price = 7440; }, "W4_POINT_LOW_OUTSIDE_W2_W3:micro.w4.low"],
    ["④ below ②", d => { d.anchors.find(a => a.id === "micro-w4-low-7318-recount").price = 7200; }, "W4_POINT_LOW_OUTSIDE_W2_W3:micro.w4.low"],
    ["④ before ③", d => { d.anchors.find(a => a.id === "micro-w4-low-7318-recount").dateAz = "2026-12-01"; }, "W4_LOW_NOT_AFTER_W3_HIGH:micro.w4.low"],
    ["point-only flag not true", d => { d.anchors.find(a => a.id === "micro-w4-low-7318-recount").ownerPointOnly = false; }, "OWNER_POINT_ONLY_INVALID:micro.w4.low"],
    ["Minute (ii) below (i) start", d => { d.anchors.find(a => a.id === "minute-w2-low").price = 6850; }, "W2_OUTSIDE_W1:minute.w2.low"],
    ["Minute (i) low time unknown not flagged", d => { delete d.anchors.find(a => a.id === "minute-w1-low").timeUnknown; }, "CARD_ROLE_TIME_MISSING:minute.w1.low"],
    ["Minor 1 start published before its date", d => { const a = d.anchors.find(x => x.id === "minor-1-start-6899-recount"); a.timeUnknown = false; a.timeAz = "12:00"; a.publishFromUtc = "2026-11-19T00:00:00Z"; }, "PUBLISH_FROM_BEFORE_POINT:minor.w1.low"],
    ["Submicro (2) outside (1)", d => { d.anchors.find(a => a.id === "submicro-w2-low-7394-25-recount").price = 7440; }, "W2_OUTSIDE_W1:submicro.w2.low"],
  ];
  for (const [name, edit, error] of cases) {
    const d = clone(fileDoc); edit(d);
    const p = path.join(tmp, `bad-${name.replace(/\W+/g, "-")}.json`); fs.writeFileSync(p, JSON.stringify(d));
    const l = loadOwnerAnchors({filePath: p});
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(l.errors.includes(error), `${name}: ${l.errors}`);
    const strip = ({anchorSource, anchorSourceErrors, ...rest}) => rest;
    assert.deepEqual(strip(lower(AFTER, l)), strip(lower(AFTER)), name);
  }
});

test("SUBMICRO card: only (1) 7432.00 / (2) 7394.25 and the W2 extension for (3); levels at or above the Micro ⑤ cap 7532.75 flagged", () => {
  for (const t of [RC, W3T]) {
    const s = lower(t).submicro;
    assert.deepEqual([s.stage, s.activeWave, s.direction, s.headline], ["W3_UP_DEVELOPING", "W3", "UP", "SUBMICRO (3) UP — (2) COMPLETE AT 7394.25 (OWNER 12/03)"]);
    assert.deepEqual([s.w1.low.price, s.w1.high.price, s.w1.length, s.w2Low.price], [7318, 7432, 114, 7394.25]);
    assert.deepEqual(s.waves.map(w => [w.mark, w.to?.price ?? null, w.status]), [["(1)", 7432, "COMPLETE"], ["(2)", 7394.25, "COMPLETE"], ["(3)", null, "NEXT"]]);
    // Established method: (2) low + (1) x ratio, Math.round(v / 0.25) * 0.25.
    const ratios = [0.382, 0.5, 0.618, 1, 1.272, 1.618, 2];
    assert.deepEqual(s.levels.map(l => l.ratio), ratios);
    assert.deepEqual(s.levels.map(l => l.price), ratios.map(r => q(7394.25 + 114 * r)));
    assert.deepEqual(s.levels.map(l => l.price), [7437.75, 7451.25, 7464.75, 7508.25, 7539.25, 7578.75, 7622.25]);
    assert.deepEqual(s.levels.filter(l => l.aboveParentCap === true).map(l => l.price), [7539.25, 7578.75, 7622.25]);
    assert.ok(s.levels.filter(l => l.price < 7532.75).every(l => l.capFlag === undefined));
    assert.deepEqual([s.parentLabel, s.parentDegree, s.parentWave, s.parentCap.below], ["Micro ⑤", "micro", "W5", 7532.75]);
    assert.deepEqual([s.structuralReference, s.levelsLabel], [7318, "W2 EXTENSION FOR (3): (2) LOW 7394.25 + (1) 114.00 x RATIO"]);
    // Removed: W5-UP / DIAGONAL / W4-low / W5 targets / inner retrace / the locked W2 retracement map.
    for (const k of ["retracementLevels", "waveStructure", "w4Low", "w4", "w4History", "w3High", "innerOwnerAnchors", "innerRetrace", "innerWaves", "targetClusters", "cap", "minimum"])
      assert.equal(s[k], undefined, k);
  }
});

test("MICRO card: ⑤ UP — ④ COMPLETE AT 7318.00; ①-④, cap below 7532.75, kill line, WHERE MICRO ⑤ ENDS from the Fib engine", () => {
  const m = lower(W3T).micro;
  assert.deepEqual([m.stage, m.activeWave, m.direction, m.headline], [W5_END_ZONE_STAGE, "W5", "UP", "MICRO ⑤ UP — ④ COMPLETE AT 7318.00 (OWNER 12/03)"]);
  assert.deepEqual(m.waves.map(w => [w.mark, w.from.price, w.to?.price ?? null, w.length, w.status]), [
    ["①", 6982.75, 7340.5, 357.75, "COMPLETE"], ["②", 7340.5, 7223.5, 117, "COMPLETE"], ["③", 7223.5, 7438.25, 214.75, "COMPLETE"],
    ["④", 7438.25, 7318, 120.25, "COMPLETE"], ["⑤", 7318, null, null, "IN_PROGRESS"]]);
  assert.deepEqual([m.parentLabel, m.parentDegree, m.parentWave], ["Minute (iii)", "minute", "W3"]);
  assert.deepEqual([m.cap.below, m.cap.rule, m.w5MaxLength], [7532.75, "W5_SHORTER_THAN_W3", 214.75]);
  assert.match(m.cap.label, /⑤ shorter than ③ 214\.75 \(③ shorter than ① 357\.75\): below 7532\.75/);
  assert.deepEqual([m.killRule.rule, m.killRule.price, m.structuralReference], ["10m close below 7315.50", 7315.5, 7315.5]);
  assert.deepEqual([m.overlap.w1High, m.overlap.label], [7340.5, "④ dipped below the ① high 7340.50 (overlap): the owner keeps the count"]);
  // ⑤ = ③ x 0.618 / 1.0 (cap) and ① x 0.618 from ④ 7318 (Fib engine, Math.round(v/0.25)*0.25).
  assert.deepEqual(m.levels.map(l => [l.basis, l.ratio, l.price, l.capFlag ?? null]), [
    ["W3", 0.618, q(7318 + 214.75 * 0.618), null], ["W3", 1, 7532.75, "AT_CAP"], ["W1", 0.618, q(7318 + 357.75 * 0.618), "ABOVE_CAP"]]);
  assert.deepEqual(m.levels.map(l => l.price), [7450.75, 7532.75, 7539]);
  assert.deepEqual([m.endZone.title, m.endZone.bound.low, m.endZone.bound.high], ["WHERE MICRO ⑤ ENDS", 7508.25, 7532.75]);
  assert.equal(m.endZone.bound.label, "Likely end zone: Submicro (3) 1.000 7508.25 up to the cap 7532.75 (below)");
  assert.match(m.nesting.label, /^Micro ⑤ end = Minute \(iii\) end/);
  assert.equal(m.innerDegree.label, "Micro ⑤ = Submicro (1)-(5) from 7318.00");
  assert.deepEqual([m.noExecution, m.noPermissionCreated], [true, true]);
});

test("MINUTE (iii) and MINOR 1 cards; Subminute unchanged", () => {
  const v = lower(AFTER);
  assert.equal(v.minute.headline, "MINUTE (iii) UP — (ii) COMPLETE AT 6982.75");
  assert.deepEqual(v.minute.waves.map(w => [w.mark, w.from.price, w.to?.price ?? null, w.status]), [["(i)", 6899, 7314.25, "COMPLETE"], ["(ii)", 7314.25, 6982.75, "COMPLETE"], ["(iii)", 6982.75, null, "IN_PROGRESS"]]);
  assert.deepEqual([v.minute.w1.high.timeAz, v.minute.w2Low.timeAz, v.minute.endNote], ["08:30", "07:30", "(iii) ends where Micro ⑤ ends (Micro ⑤ cap below 7532.75)"]);
  assert.deepEqual([v.minute.levels, v.minute.parentLabel], [[], "Minor 1"]);
  assert.equal(v.minor.headline, "MINOR 1 UP — IN PROGRESS FROM 6899 (= Minute i–v)");
  assert.deepEqual([v.minor.start.price, v.minor.parentLabel, v.minor.innerDegree.activeMark, v.minor.levels], [6899, "Intermediate (1)", "(iii)", []]);
  assert.equal(v.subminute, undefined); // the owner ladder has no Subminute: unchanged (owner to confirm)
});

test("point in time: before 22:44Z cards, touches, transitions and fibLevels are byte-identical to the pre-recount file", () => {
  for (const iso of ["2026-12-01T20:00:00Z", "2026-12-02T20:00:00Z", "2026-12-03T05:00:00Z", "2026-12-03T19:30:00Z", "2026-12-03T21:40:00Z", "2026-12-03T22:43:59Z"]) {
    const t = ms(iso), a = view(t), b = view(t, PRE);
    assert.equal(JSON.stringify(a), JSON.stringify(b), iso);
    assert.equal(JSON.stringify(fib(t, a)), JSON.stringify(fib(t, b, PRE)), iso);
    assert.equal(a.ownerNov29LowerDegree.minute, undefined, iso);
  }
  // From 22:44Z the recount shows.
  assert.equal(view(RC).ownerNov29LowerDegree.micro.stage, W5_END_ZONE_STAGE);
});

test("#562 inner retrace stops for Submicro from 22:44Z (module kept)", () => {
  const before = view(ms("2026-12-03T21:40:00Z"));
  assert.ok(before.ownerNov29LowerDegree.submicro.innerRetrace, "published before the recount");
  for (const iso of [RECOUNT_UTC, "2026-12-03T23:30:00Z", "2026-12-04T02:10:00Z"]) {
    const v = view(ms(iso));
    for (const d of ["micro", "submicro"]) {
      assert.equal(v.ownerNov29LowerDegree[d].innerRetrace, undefined, `${d} ${iso}`);
      assert.equal(v.ownerNov29LowerDegree[d].innerWaves, undefined, `${d} ${iso}`);
    }
    assert.equal(v.ownerTransitions.innerRetraceChecks, undefined, iso);
    assert.equal(fib(ms(iso), v).submicro.innerRetrace, undefined, iso);
  }
  assert.equal(typeof evaluateInnerRetraceV1, "function");
});

test("kill rules: Micro ⑤ watched (10m close below 7315.50) from 22:44Z; the Submicro W5 rule is replaced", () => {
  const v = view(W3T), o = v.ownerTransitions;
  assert.deepEqual(o.currentCountIds, {micro: "micro-w4-low-7318-recount", submicro: "submicro-w2-low-7394-25-recount"});
  const m = v.ownerNov29LowerDegree.micro, s = v.ownerNov29LowerDegree.submicro;
  assert.deepEqual([m.transitionState, m.watching, m.watchStatus, m.armedRules.map(r => [r.ruleId, r.rule, r.alternateType])],
    ["CURRENT", true, "WATCHING", [["micro-w5-below-7315-50-20261203", "10m close below 7315.50", "W4_EXTENDING"]]]);
  // Sentinel #569: the owner's "(2) must hold above 7318.00" (row 43) is a kill on the 22:44Z count too.
  assert.deepEqual([s.transitionState, s.watching, s.armedRules.map(r => [r.ruleId, r.rule, r.alternateType])],
    ["CURRENT", true, [["submicro-3-below-7318-20261203", "10m close below 7318.00", "COUNT_INVALID"]]]);
  assert.deepEqual(o.errors, []);
  // A 10m close below 7315.50 after 22:44Z proposes the alternate (owner confirms; never auto-confirmed).
  const drop = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T19:40:00Z", 7394.25], ["2026-12-03T22:40:00Z", 7400], ["2026-12-04T01:00:00Z", 7310]]);
  const k = view(ms("2026-12-04T01:10:00Z"), LIVE, drop).ownerNov29LowerDegree.micro;
  assert.deepEqual([k.stage, k.transitionState, k.ownerCountStatus, k.invalidation.closePrice, k.proposedAlternate.alternateType],
    [W5_END_ZONE_STAGE, "PROPOSED_PENDING_OWNER", "INVALIDATED", 7310, "W4_EXTENDING"]);
  const rules = Object.fromEntries(fileDoc.transitionRules.map(r => [r.id, r]));
  for (const id of ["micro-w3-from-6982-75-20261201", "submicro-w5-below-7315-50-20261203"])
    assert.deepEqual([rules[id].replacedFromUtc, rules[id].replacedByRuleIds], [RECOUNT_UTC, ["micro-w5-below-7315-50-20261203"]], id);
});

test("touches: Micro ⑤ end levels are resistance from the ④ bar (closed 10m HIGH >= level); cap watched", () => {
  const m = view(ms("2026-12-04T02:10:00Z")).ownerNov29LowerDegree.micro;
  assert.deepEqual(m.levels.map(l => [l.price, l.status]), [[7450.75, "TOUCHED"], [7532.75, "WATCH"], [7539, "WATCH"]]);
  assert.equal(m.levels[0].touchEvidenceType, "ES_10M_COMPLETED_OHLC");
  assert.equal(m.cap.status, "OK");
  const high = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T19:40:00Z", 7394.25], ["2026-12-04T00:00:00Z", 7533]]);
  assert.equal(view(ms("2026-12-04T00:20:00Z"), LIVE, high).ownerNov29LowerDegree.micro.cap.status, "REACHED_COUNT_RULE_BROKEN_OWNER_RECOUNTS");
  // Submicro (3) card (22:44Z-23:19Z): resistance from the (2) bar.
  const tall = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T19:40:00Z", 7394.25], ["2026-12-03T22:50:00Z", 7452]]);
  const s = view(ms("2026-12-03T23:10:00Z"), LIVE, tall).ownerNov29LowerDegree.submicro;
  assert.deepEqual(s.levels.slice(0, 3).map(l => [l.price, l.status]), [[7437.75, "TOUCHED"], [7451.25, "TOUCHED"], [7464.75, "WATCH"]]);
});

test("fibLevels publish the recount for all engines (micro, submicro, minute, minor); nothing before 22:44Z", () => {
  const f = fib(W3T, view(W3T));
  assert.deepEqual([f.micro.stage, f.micro.headline, f.micro.levels.map(l => [l.price, l.capFlag ?? null])],
    [W5_END_ZONE_STAGE, "MICRO ⑤ UP — ④ COMPLETE AT 7318.00 (OWNER 12/03)", [[7450.75, null], [7532.75, "AT_CAP"], [7539, "ABOVE_CAP"]]]);
  assert.deepEqual([f.micro.cap.below, f.micro.killRule.price, f.micro.endZone.bound.low, f.micro.endZone.bound.high], [7532.75, 7315.5, 7508.25, 7532.75]);
  assert.deepEqual(f.submicro.levels.map(l => [l.price, l.capFlag ?? null]), [[7437.75, null], [7451.25, null], [7464.75, null], [7508.25, null],
    [7539.25, "AT_OR_ABOVE_PARENT_CAP"], [7578.75, "AT_OR_ABOVE_PARENT_CAP"], [7622.25, "AT_OR_ABOVE_PARENT_CAP"]]);
  assert.deepEqual([f.submicro.parentCap.below, f.submicro.retracementLevels], [7532.75, undefined]);
  assert.deepEqual([f.minute.headline, f.minor.headline], ["MINUTE (iii) UP — (ii) COMPLETE AT 6982.75", "MINOR 1 UP — IN PROGRESS FROM 6899 (= Minute i–v)"]);
  const pre = fib(RC - 60000, view(RC - 60000));
  assert.deepEqual([pre.minute, pre.minor], [undefined, undefined]);
});

test("chart nodes: Micro ①-④ with the end zone, cap and kill lines; Submicro (1) / (2) with the extension lines", () => {
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...view(W3T)}});
  const mi = n.degrees.micro, sm = n.degrees.submicro;
  assert.deepEqual(mi.nodes.map(x => [x.label, x.price]), [["① start", 6982.75], ["① High", 7340.5], ["② Low", 7223.5], ["③ High", 7438.25], ["④ Low", 7318]]);
  assert.deepEqual(mi.models[0].levelLines.map(l => [l.kind, l.price]), [["W5_END_LEVEL", 7450.75], ["W5_END_LEVEL", 7532.75], ["W5_END_LEVEL", 7539],
    ["CAP", 7532.75], ["END_ZONE", 7508.25], ["INVALIDATION", 7315.5]]);
  assert.equal(mi.models[0].levelLines.at(-1).label, "⑤ kill: 10m close below 7315.50");
  assert.deepEqual(sm.nodes.map(x => [x.label, x.price]), [["(1) start", 7318], ["(1) High", 7432], ["(2) Low", 7394.25]]);
  assert.ok(mi.models[0].levelLines.every(l => l.displayOnly === true && l.noExecution === true));
});

test("Engine 6 permission byte-identical with the recount (research context only)", () => {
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

test("Sheet ledger anchors: an owner row records a supersede only when present, same status, and dated the supersede day", () => {
  const a = fileDoc.anchors.find(x => x.id === "submicro-w4-low");
  const row = ["2026-12-03 OWNER DECISION (DEGREE RECOUNT)", "SUPERSEDES rows 33-40", "2026-12-03", "15:44", "—", "UNVERIFIED / OWNER_APPROVED · recount"];
  const filler = () => ["x", "x", "x", "x", "x", "x"];
  const sheet = r41 => ({"Submicro History": [...Array.from({length: 40}, filler), r41]});
  const L = {[a.id]: [{tab: "Submicro History", row: 41, status: "SUPERSEDED"}]};
  assert.deepEqual(planSheetSync([a], {existingRowsByTab: sheet(row), ledgerAnchors: L}).skipped,
    [{anchorId: a.id, reason: "LOGGED_IN_SHEET_LEDGER", tab: "Submicro History", sheetRow: 41}]);
  assert.equal(planSheetSync([a], {existingRowsByTab: sheet(["2026-12-02 OWNER DECISION", ...row.slice(1)]), ledgerAnchors: L}).rows.length, 1, "other date");
  assert.equal(planSheetSync([a], {existingRowsByTab: {"Submicro History": Array.from({length: 40}, filler)}, ledgerAnchors: L}).rows.length, 1, "row not read");
  assert.equal(planSheetSync([a], {existingRowsByTab: sheet(row), ledgerAnchors: {[a.id]: [{tab: "Submicro History", row: 41, status: "OWNER_APPROVED"}]}}).rows.length, 1, "status");
});

// ---- Owner 12/03 16:19 AZ (from 23:19Z): Submicro (2) is NOT complete — zigzag ABC down, C in progress (Submicro rows 45-46) ----
const ABC = ms("2026-12-03T23:19:00Z");
const ABC_PRE_STD = ms("2026-12-03T23:25:00Z"); // after the (2) ABC update, before the owner one-list standard (23:29Z)
const STD = ms("2026-12-03T23:29:00Z");
const PRE_ABC = (() => { const p = path.join(tmp, "pre-abc.json"); fs.writeFileSync(p, JSON.stringify(preW2AbcDoc(fileDoc))); return loadOwnerAnchors({filePath: p}); })();
// (1) 7432 (18:00Z), A 7392.75 (19:30Z), B 7422.50 (21:00Z), C: inner a 7396, inner b 7408, inner c 7378, then the turn up (below B).
const CTAPE = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T18:00:00Z", 7432], ["2026-12-03T19:30:00Z", 7392.75], ["2026-12-03T21:00:00Z", 7422.5],
  ["2026-12-03T21:50:00Z", 7396], ["2026-12-03T22:30:00Z", 7408], ["2026-12-03T23:40:00Z", 7378], ["2026-12-04T00:40:00Z", 7398], ["2026-12-04T01:10:00Z", 7390],
  ["2026-12-04T02:30:00Z", 7412], ["2026-12-04T03:00:00Z", 7404], ["2026-12-04T04:00:00Z", 7418]]);

test("(2) ABC anchors from 23:19Z: owner A 7392.75 @ 12:30 / B 7422.50 @ 14:00 (feed values in the source); the (2) 7394.25 slice ends at 23:19Z", () => {
  const before = LIVE.cardAnchorsAt(ABC - 1), at = LIVE.cardAnchorsAt(ABC);
  assert.deepEqual([before["submicro.w2.low"].price, before["submicro.w2.a.low"]], [7394.25, undefined]);
  assert.deepEqual([at["submicro.w2.low"], at["submicro.w2.a.low"].price, at["submicro.w2.a.low"].timeAz, at["submicro.w2.b.high"].price, at["submicro.w2.b.high"].timeAz, at["submicro.w2.b.high"].correctionType],
    [undefined, 7392.75, "12:30", 7422.5, "14:00", "ZIGZAG"]);
  const byId = Object.fromEntries(fileDoc.anchors.map(a => [a.id, a]));
  assert.match(byId["submicro-w2-a-low-7392-75"].source, /feed low 7394\.25 @ 12:40/);
  assert.match(byId["submicro-w2-b-high-7422-50"].source, /feed high 7422\.25 @ 14:20/);
  assert.deepEqual(byId["submicro-w2-low-7394-25-recount"].supersededFromUtc, "2026-12-03T23:19:00Z");
  const noRefs = c => Object.fromEntries(Object.entries(c).filter(([r]) => !r.includes("structuralReference")).map(([r, a]) => [r, [a.price, a.dateAz, a.timeAz]]));
  assert.deepEqual(noRefs(FALLBACK.cardAnchorsAt(ABC)), noRefs(at));
  // Fail closed (whole file falls back, same cards).
  for (const [name, edit, error] of [
    ["A above (1) high", d => { d.anchors.find(a => a.id === "submicro-w2-a-low-7392-75").price = 7440; }, "W2_A_LOW_OUTSIDE_W1:submicro.w2.a.low"],
    ["A before (1) high", d => { d.anchors.find(a => a.id === "submicro-w2-a-low-7392-75").timeAz = "10:30"; }, "W2_A_LOW_NOT_AFTER_W1_HIGH:submicro.w2.a.low"],
    ["zigzag B above the A start", d => { d.anchors.find(a => a.id === "submicro-w2-b-high-7422-50").price = 7433; }, "ZIGZAG_B_NOT_BELOW_A_START:submicro.w2.b.high"],
    ["B before A", d => { d.anchors.find(a => a.id === "submicro-w2-b-high-7422-50").timeAz = "12:00"; }, "W2_B_HIGH_NOT_AFTER_A_LOW:submicro.w2.b.high"],
  ]) {
    const d = clone(fileDoc); edit(d);
    const p = path.join(tmp, `abc-${name.replace(/\W+/g, "-")}.json`); fs.writeFileSync(p, JSON.stringify(d));
    const l = loadOwnerAnchors({filePath: p});
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(l.errors.includes(error), `${name}: ${l.errors}`);
  }
});

test("SUBMICRO (2) DOWN — ABC, C IN PROGRESS: A / B, C targets, (2) retracements, hard limit, kill, early warning; before 23:19Z unchanged", () => {
  const s = lower(ABC_PRE_STD).submicro;
  assert.deepEqual([s.stage, s.activeWave, s.direction, s.headline, s.parentLabel], ["W2_DOWN_DEVELOPING_NOT_COMPLETE", "W2", "DOWN", "SUBMICRO (2) DOWN — ABC, C IN PROGRESS", "Micro ⑤"]);
  assert.deepEqual([s.abc.a.start, s.abc.a.end, s.abc.a.length, s.abc.b.price, s.w2Pattern], [7432, 7392.75, 39.25, 7422.5, "ZIGZAG"]);
  assert.deepEqual(s.cTargets.levels.map(l => [l.ratio, l.price]), [[1, 7383.25], [1.272, 7372.5], [1.618, 7359], [2, 7344]]);
  assert.deepEqual(s.cTargets.levels.map(l => l.price), [1, 1.272, 1.618, 2].map(r => q(7422.5 - 39.25 * r)));
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), [[0.382, 7388.5], [0.5, 7375], [0.618, 7361.5]]);
  assert.deepEqual([s.hardLimit.price, s.killRule.rule, s.earlyWarning, s.earlyWarningRule.price], [7318, "10m close below 7318.00", 7359, 7359]);
  assert.match(s.hardLimit.label, /\(2\) must hold above the \(1\) start 7318\.00/);
  assert.deepEqual([s.next.status, s.next.levels], ["AWAITING_C_END", []]);
  assert.equal(s.retracementLevels, undefined);
  // Point in time: 22:44Z-23:19Z keeps the (3) levels from (2) 7394.25 as built; every view before 23:19Z is the pre-update one.
  assert.deepEqual(lower(ABC - 1).submicro.levels.map(l => l.price), [7437.75, 7451.25, 7464.75, 7508.25, 7539.25, 7578.75, 7622.25]);
  for (const iso of ["2026-12-03T20:10:00Z", "2026-12-03T22:44:00Z", "2026-12-03T23:00:00Z", "2026-12-03T23:18:59Z"]) {
    const t = ms(iso);
    assert.equal(JSON.stringify(view(t)), JSON.stringify(view(t, PRE_ABC)), iso);
    assert.equal(JSON.stringify(fib(t, view(t))), JSON.stringify(fib(t, view(t, PRE_ABC), PRE_ABC)), iso);
  }
});

test("A18 legs run on the owner A / B: C subdivides; (2) complete only after C's inner a-b-c and C >= 1.0 x A; then (3) levels from the C low", () => {
  const early = view(ms("2026-12-04T00:00:00Z"), LIVE, CTAPE).ownerNov29LowerDegree.submicro;
  assert.deepEqual([early.legs.wave, early.legs.activeLeg, early.legs.aLength, early.legs.A.end.price, early.legs.B.end.price], ["W2", "C", 39.25, 7392.75, 7422.5]);
  assert.deepEqual(early.legs.C.biggerTargets.map(l => l.price), [7383.25, 7372.5, 7359, 7344]);
  assert.equal(early.correctionEnd.status, "BLOCKED");
  assert.deepEqual(early.next.levels, []);
  const v = view(ms("2026-12-04T04:10:00Z"), LIVE, CTAPE), s = v.ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.legs.C.inner.a.price, s.legs.C.inner.b.price, s.legs.C.inner.c.price, s.legs.C.vsA.reached], [7396, 7408, 7378, true]);
  assert.deepEqual([s.correctionEnd.status, s.correctionEnd.label], ["PROPOSED_NEEDS_OWNER_CONFIRM", "SUBMICRO (2) END PROPOSED 7378.00 — (3) UP (needs owner confirm)"]);
  assert.deepEqual([s.next.status, s.next.cLow], ["C_END_PROPOSED_NEEDS_OWNER_CONFIRM", 7378]);
  assert.deepEqual(s.next.levels.map(l => l.price), [0.382, 0.5, 0.618, 1, 1.272, 1.618, 2].map(r => q(7378 + 114 * r)));
  assert.deepEqual(s.next.levels.filter(l => l.aboveParentCap).map(l => l.price), [7562.5, 7606]);
  const f = fib(ms("2026-12-04T04:10:00Z"), v);
  assert.deepEqual([f.submicro.next.status, f.submicro.next.levels.map(l => [l.price, l.capFlag ?? null]).slice(-3)],
    ["C_END_PROPOSED_NEEDS_OWNER_CONFIRM", [[7523, null], [7562.5, "AT_OR_ABOVE_PARENT_CAP"], [7606, "AT_OR_ABOVE_PARENT_CAP"]]]);
  // One-list standard (from 23:29Z): no C target list for other engines; the tags sit on the retracement levels.
  assert.deepEqual([f.submicro.abc.a.end, f.submicro.cTargets, f.submicro.hardLimit.price, f.submicro.earlyWarningRule.price], [7392.75, undefined, 7318, 7359]);
});

test("kill (10m close below 7318.00) and early warning (10m close below 7359.00); no W3-end proposal on a broken count", () => {
  const v = view(AFTER), s = v.ownerNov29LowerDegree.submicro;
  assert.deepEqual(v.ownerTransitions.currentCountIds.submicro, "submicro-w2-b-high-7422-50");
  assert.deepEqual([s.watching, s.armedRules.map(r => [r.ruleId, r.rule, r.alternateType])], [true, [["submicro-w2-below-7318-20261203", "10m close below 7318.00", "COUNT_INVALID"]]]);
  assert.equal(s.earlyWarningRule.status, "WATCHING");
  const deep = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T19:30:00Z", 7392.75], ["2026-12-03T21:00:00Z", 7422.5], ["2026-12-04T00:00:00Z", 7355]]);
  const w = view(ms("2026-12-04T00:10:00Z"), LIVE, deep).ownerNov29LowerDegree.submicro;
  assert.deepEqual([w.transitionState, w.earlyWarningRule.status, w.earlyWarningRule.triggeredBy.close < 7359], ["CURRENT", "TRIGGERED", true]);
  const broke = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T19:30:00Z", 7392.75], ["2026-12-03T21:00:00Z", 7422.5], ["2026-12-04T01:00:00Z", 7310]]);
  const k = view(ms("2026-12-04T01:10:00Z"), LIVE, broke).ownerNov29LowerDegree.submicro;
  assert.deepEqual([k.transitionState, k.ownerCountStatus, k.proposedAlternate.alternateType], ["PROPOSED_PENDING_OWNER", "INVALIDATED", "COUNT_INVALID"]);
  // The 22:44Z (3) card: broken -> no W3-end proposal (PROPOSED pending; and after an owner-confirmed COUNT_INVALID).
  const b3 = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T19:40:00Z", 7394.25], ["2026-12-03T22:40:00Z", 7315], ["2026-12-03T22:50:00Z", 7312]]);
  const p = view(ms("2026-12-03T23:00:00Z"), LIVE, b3);
  assert.deepEqual([p.ownerNov29LowerDegree.submicro.transitionState, p.ownerTransitions.w3EndChecks.submicro], ["PROPOSED_PENDING_OWNER", {status: "SKIPPED", reason: "OTHER_PROPOSAL_PENDING"}]);
  const d = clone(fileDoc), r = d.transitionRules.find(x => x.id === "submicro-3-below-7318-20261203");
  Object.assign(r, {state: "CONFIRMED", decidedOn: "2026-12-03", decidedAtUtc: "2026-12-03T22:55:00Z"});
  const cp = path.join(tmp, "confirmed-invalid.json"); fs.writeFileSync(cp, JSON.stringify(d));
  const c = view(ms("2026-12-03T23:00:00Z"), loadOwnerAnchors({filePath: cp}), b3);
  assert.deepEqual(c.ownerTransitions.w3EndChecks.submicro, {status: "SKIPPED", reason: "COUNT_INVALID_RECOUNT_PENDING"});
  assert.ok(!c.ownerTransitions.transitions.some(t => t.kind === "W3_END"));
});

test("MICRO end zone stays as built (from Submicro (2) 7394.25) with a re-measure note from 23:19Z; chart nodes for the (2) ABC", () => {
  assert.equal(lower(W3T).micro.endZone.remeasure, undefined);
  const m = lower(AFTER).micro;
  assert.deepEqual(m.levels.map(l => l.price), [7450.75, 7532.75, 7539]);
  assert.deepEqual([m.endZone.bound.low, m.endZone.bound.high, m.endZone.bound.asBuilt], [7508.25, 7532.75, true]);
  assert.equal(m.endZone.remeasure.label, "Re-measured once Submicro (3) starts (Submicro (2) is an ABC, C in progress; owner 12/03 16:19 AZ)");
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...view(ABC_PRE_STD)}});
  assert.deepEqual(n.degrees.submicro.nodes.map(x => [x.label, x.price]), [["(1) start", 7318], ["(1) High", 7432], ["(2) A Low", 7392.75], ["(2) B High", 7422.5]]);
  assert.deepEqual(n.degrees.submicro.models[0].levelLines.filter(l => l.kind === "C_TARGET").map(l => l.price), [7383.25, 7372.5, 7359, 7344]);
  assert.deepEqual(n.degrees.submicro.models[0].levelLines.filter(l => ["EARLY_WARNING", "INVALIDATION"].includes(l.kind)).map(l => [l.kind, l.price]), [["EARLY_WARNING", 7359], ["INVALIDATION", 7318]]);
});

// ---- Owner standard 12/03 16:29 AZ (from 23:29Z; every degree, every W2/W4): ONE list for other engines ----
test("one-list standard: (2) retracement of (1) 0.236-0.786 + hard limit 7318.00; C targets only tag the nearest level within 3.00 pts", () => {
  const s = lower(AFTER).submicro;
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price, l.cConfirms?.label ?? null]), [
    [0.236, 7405, null], [0.382, 7388.5, null],
    [0.5, 7375, "C confirms (1.272 × A at 7372.50)"], [0.618, 7361.5, "C confirms (1.618 × A at 7359.00)"],
    // Rule: 2.0 × A 7344.00 is 1.50 from 0.786 7342.50 (within 3.00) -> tagged (owner table to confirm).
    [0.786, 7342.5, "C confirms (2.0 × A at 7344.00)"]]);
  assert.deepEqual(s.levels.map(l => l.price), [0.236, 0.382, 0.5, 0.618, 0.786].map(r => q(7432 - 114 * r)));
  assert.deepEqual([s.hardLimit.price, s.cTargets.internalOnly, s.retraceStandard.confirmPoints], [7318, true, 3]);
  // Before the standard (23:19Z-23:29Z) the card is as built; a C tag needs B in force.
  assert.deepEqual(lower(STD - 1).submicro.levels.map(l => l.price), [7388.5, 7375, 7361.5]);
  const d = clone(fileDoc); d.anchors = d.anchors.filter(a => a.id !== "submicro-w2-b-high-7422-50");
  d.transitionRules = d.transitionRules.filter(r => r.id !== "submicro-w2-below-7318-20261203");
  const p = path.join(tmp, "no-b.json"); fs.writeFileSync(p, JSON.stringify(d));
  const noB = lower(AFTER, loadOwnerAnchors({filePath: p})).submicro;
  assert.deepEqual([noB.headline, noB.levels.length, noB.levels.every(l => l.cConfirms === null)], ["SUBMICRO (2) DOWN — ABC, B IN PROGRESS", 5, true]);
  // fibLevels: each level has cConfirms {ratio, price} or null; no second C list; hard limit published.
  const f = fib(AFTER, view(AFTER)).submicro;
  assert.deepEqual(f.levels.map(l => [l.ratio, l.price, l.cConfirms && [l.cConfirms.ratio, l.cConfirms.price]]), [
    [0.236, 7405, null], [0.382, 7388.5, null], [0.5, 7375, [1.272, 7372.5]], [0.618, 7361.5, [1.618, 7359]], [0.786, 7342.5, [2, 7344]]]);
  assert.deepEqual([f.cTargets, f.hardLimit.price, f.retraceStandard.confirmPoints], [undefined, 7318, 3]);
  // Chart: one set of retracement lines (tags in the label), no C lines.
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...view(AFTER)}});
  const lines = n.degrees.submicro.models[0].levelLines;
  assert.deepEqual(lines.filter(l => l.kind === "C_TARGET"), []);
  assert.equal(lines.find(l => l.price === 7375).label, "(2) retrace 0.500 — C confirms (1.272 × A at 7372.50)");
  // Engine 6 permission unchanged with the standard.
  const v = view(AFTER), b = view(AFTER, PRE);
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const setup = {zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, engine5: {total: 72}};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: v, snapshot: snap(v)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: b, snapshot: snap(b)}, setup}));
});

// ---- Sentinel #569 follow-ups ----
test("one-list standard, down impulse: each level = tick(low + length x ratio) directly (no one-tick mirror error)", () => {
  let n = 0;
  for (let lo = 7000; lo < 7004; lo += 0.25) for (let len = 40; len < 140; len += 0.25) {
    const L = retraceStandardLevelsV1({impulseStart: lo + len, impulseEnd: lo});
    assert.deepEqual(L.map(l => l.price), [0.236, 0.382, 0.5, 0.618, 0.786].map(r => q(lo + len * r)), `${lo} ${len}`);
    n++;
  }
  assert.equal(n, 6400);
  // Up impulse unchanged (the engine's locked map: high - length x ratio).
  assert.deepEqual(retraceStandardLevelsV1({impulseStart: 7318, impulseEnd: 7432}).map(l => l.price), [7405, 7388.5, 7375, 7361.5, 7342.5]);
});

test("one-list standard, W4 branch: retracement of W3, hard limit = the W4 floor, C tags only with the owner B in force", () => {
  const w4 = {degree: "submicro", stage: "W4_DOWN_DEVELOPING", w2Low: {price: 7223.5}, w3High: {price: 7428.25},
    hardFloor: {price: 7340.5, label: "W1 high: W4 must not close below"}, levels: [{key: "r236", price: 7380}],
    scenarios: {w4AbcBuilding: {cTargets: {levels: [1, 1.272, 1.618, 2].map(r => ({ratio: r, price: q(7438.25 - 47.75 * r)}))}}}};
  assert.equal(applyRetraceStandardV1(w4, STD - 1), w4); // before the standard: unchanged
  const noB = applyRetraceStandardV1(w4, STD);
  const want = [0.236, 0.382, 0.5, 0.618, 0.786].map(r => q(7428.25 - 204.75 * r));
  assert.deepEqual(noB.levels.map(l => [l.price, l.cConfirms]), want.map(p => [p, null]));
  assert.deepEqual([noB.hardLimit.price, noB.retraceStandard.confirmPoints], [7340.5, 3]);
  const withB = applyRetraceStandardV1({...w4, w4BHigh: {price: 7438.25}}, STD);
  // C 1.272 x A 7377.50 is 2.50 from 0.236 7380.00; C 1.0 / 1.618 / 2.0 are more than 3.00 from every level.
  assert.deepEqual(withB.levels.filter(l => l.cConfirms).map(l => [l.ratio, l.price, l.cConfirms.ratio, l.cConfirms.price, l.cConfirms.label]),
    [[0.236, 7380, 1.272, 7377.5, "C confirms (1.272 × A at 7377.50)"]]);
  // End to end: a Micro W4 card (file without the ④ point) after 23:29Z carries the standard; fibLevels cConfirms null (no B).
  const d = clone(fileDoc); d.anchors = d.anchors.filter(a => a.id !== "micro-w4-low-7318-recount");
  d.transitionRules = d.transitionRules.filter(r => r.id !== "micro-w5-below-7315-50-20261203");
  const p = path.join(tmp, "micro-w4.json"); fs.writeFileSync(p, JSON.stringify(d));
  const l = loadOwnerAnchors({filePath: p});
  const mi = lower(AFTER, l).micro;
  assert.deepEqual([mi.stage, mi.levels.map(x => x.price), mi.hardLimit.price], ["W4_DOWN_DEVELOPING", [0.236, 0.382, 0.5, 0.618, 0.786].map(r => q(7438.25 - 214.75 * r)), 7340.5]);
  const f = fib(AFTER, view(AFTER, l), l).micro;
  assert.deepEqual([f.levels.length, f.levels.every(x => x.cConfirms === null), f.hardLimit.price, f.retraceStandard.confirmPoints], [5, true, 7340.5, 3]);
});

test("22:44Z-23:19Z window: a 10m close below 7318.00 is covered by the 22:44Z rule, and stays covered after 23:19Z", () => {
  const brk = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T19:40:00Z", 7394.25], ["2026-12-03T22:50:00Z", 7325], ["2026-12-03T23:00:00Z", 7312],
    ["2026-12-03T23:10:00Z", 7330], ["2026-12-03T23:50:00Z", 7340]]);
  const inWin = view(ms("2026-12-03T23:10:00Z"), LIVE, brk).ownerNov29LowerDegree.submicro;
  assert.deepEqual([inWin.transitionState, inWin.proposedAlternate.alternateType, inWin.invalidation.closePrice < 7318],
    ["PROPOSED_PENDING_OWNER", "COUNT_INVALID", true]);
  assert.match(inWin.transitionId, /^submicro-3-below-7318-20261203@/);
  const after = view(ms("2026-12-03T23:40:00Z"), LIVE, brk).ownerNov29LowerDegree.submicro;
  assert.deepEqual([after.stage, after.transitionState, after.invalidation.barStartUtc], ["W2_DOWN_DEVELOPING_NOT_COMPLETE", "PROPOSED_PENDING_OWNER", inWin.invalidation.barStartUtc]);
  assert.match(after.transitionId, /^submicro-w2-below-7318-20261203@/);
  // Before 22:44Z nothing watches 7318.00 on the old count (earlier views unchanged).
  assert.equal(view(ms("2026-12-03T22:43:00Z"), LIVE, brk).ownerNov29LowerDegree.submicro.transitionState, view(ms("2026-12-03T22:43:00Z"), PRE, brk).ownerNov29LowerDegree.submicro.transitionState);
});
