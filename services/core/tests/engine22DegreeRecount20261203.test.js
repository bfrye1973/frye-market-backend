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
import {buildOwnerNov29LowerDegreeResearchV1, W5_END_ZONE_STAGE, DEGREE_RECOUNT_FROM_UTC} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateInnerRetraceV1} from "../logic/engine22/legs/buildCorrectionInnerLegsV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {planSheetSync} from "../scripts/engine22SheetRowsFromAnchors.js";
import {loadPreRecount} from "./fixtures/engine22PreRecount20261203.js";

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
const AFTER = ms("2026-12-03T23:30:00Z");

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
    assert.deepEqual([a.status, a.decisionDate, a.sourceContract, a.basis, Array.isArray(a.loggedInSheet)], ["OWNER_APPROVED", "2026-12-03", "ESZ6", "UNVERIFIED", true], a.id);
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
  for (const t of [RC, AFTER]) {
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
  const m = lower(AFTER).micro;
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
  const v = view(AFTER), o = v.ownerTransitions;
  assert.deepEqual(o.currentCountIds, {micro: "micro-w4-low-7318-recount", submicro: "submicro-w2-low-7394-25-recount"});
  const m = v.ownerNov29LowerDegree.micro, s = v.ownerNov29LowerDegree.submicro;
  assert.deepEqual([m.transitionState, m.watching, m.watchStatus, m.armedRules.map(r => [r.ruleId, r.rule, r.alternateType])],
    ["CURRENT", true, "WATCHING", [["micro-w5-below-7315-50-20261203", "10m close below 7315.50", "W4_EXTENDING"]]]);
  assert.deepEqual([s.transitionState, s.watching, s.watchStatus], ["CURRENT", false, "NO_KILL_RULE_REGISTERED"]);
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
  const s = view(ms("2026-12-04T02:10:00Z")).ownerNov29LowerDegree.submicro;
  assert.deepEqual(s.levels.slice(0, 2).map(l => [l.price, l.status]), [[7437.75, "TOUCHED"], [7451.25, "TOUCHED"]]);
});

test("fibLevels publish the recount for all engines (micro, submicro, minute, minor); nothing before 22:44Z", () => {
  const f = fib(AFTER, view(AFTER));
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
  const n = buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ...view(AFTER)}});
  const mi = n.degrees.micro, sm = n.degrees.submicro;
  assert.deepEqual(mi.nodes.map(x => [x.label, x.price]), [["① start", 6982.75], ["① High", 7340.5], ["② Low", 7223.5], ["③ High", 7438.25], ["④ Low", 7318]]);
  assert.deepEqual(mi.models[0].levelLines.map(l => [l.kind, l.price]), [["W5_END_LEVEL", 7450.75], ["W5_END_LEVEL", 7532.75], ["W5_END_LEVEL", 7539],
    ["CAP", 7532.75], ["END_ZONE", 7508.25], ["INVALIDATION", 7315.5]]);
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
