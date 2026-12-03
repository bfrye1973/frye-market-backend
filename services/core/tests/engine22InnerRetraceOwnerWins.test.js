// Engine 22 hotfix (live 12/03): an owner inner anchor always wins; a wick under the owner W4 low (above the kill line)
// before the inner-1 high is the W4/C extreme, never inner 2; a rejected owner inner anchor is shown, never replaced by
// an AUTO count. Regression on the 12/03 tape shape (synthetic bars). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateInnerRetraceV1} from "../logic/engine22/legs/buildCorrectionInnerLegsV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-hotfix-"));
const clone = x => JSON.parse(JSON.stringify(x));
const fileDoc = JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
const LIVE = loadOwnerAnchors();
const T = 600000, q = v => Math.round(v / 0.25) * 0.25, ms = iso => Date.parse(iso);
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
// 12/03 shape: W4 low 7318 (bar 12:10Z, owner 05:15 AZ), a small rise, the 7315.50 wick (12:50Z), the run to 7432.25
// (17:50Z, owner inner-1 7432.00 @ 18:00Z), then the drop that confirms 7432.25 as a zigzag swing.
const TAPE = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T12:30:00Z", 7334], ["2026-12-03T12:50:00Z", 7315.5], ["2026-12-03T17:50:00Z", 7432.25],
  ["2026-12-03T18:00:00Z", 7432], ["2026-12-03T19:10:00Z", 7380], ["2026-12-03T20:00:00Z", 7398]]);
const upTo = (bars, t) => bars.filter(b => b.time * 1000 + T <= t);
const view = (t, a = LIVE) => {
  const bars = upTo(TAPE, t);
  return applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7390,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a})}, currentPrice: 7390, bars10m: bars, evaluationTimeMs: t}),
    bars10m: bars, evaluationTimeMs: t, ownerAnchors: a});
};

test("live regression: owner inner-1 7432.00 in force -> INNER2 from 7318.00, 7405.00 / 7388.50 / 7375.00 / 7361.50 / 7342.50, pivotSource OWNER", () => {
  for (const iso of ["2026-12-03T19:21:00Z", "2026-12-03T20:10:00Z", "2026-12-03T21:00:00Z"]) {
    const v = view(ms(iso)), s = v.ownerNov29LowerDegree.submicro, r = s.innerRetrace;
    assert.deepEqual([r.innerWave, r.status.startsWith("INNER2_"), r.pivotSource, r.measuredLeg.from.price, r.measuredLeg.to.price], [2, true, "OWNER", 7318, 7432], iso);
    assert.deepEqual(r.levels.map(l => l.price), [7405, 7388.5, 7375, 7361.5, 7342.5], iso);
    assert.equal(r.hardLimit.price, 7315.5, iso);
    assert.equal(r.points.inner2Low, null, iso); // the 7315.50 wick is never an inner 2
    assert.equal(r.points.inner3High, null, iso);
    // The impulse zigzag treats the wick as the W4/C extreme, not an inner wave.
    assert.deepEqual([s.innerWaves.w4Extreme.price, s.innerWaves.w4Extreme.barStartUtc, s.innerWaves.start.price], [7315.5, "2026-12-03T12:50:00.000Z", 7318], iso);
    assert.ok(!(s.innerWaves.waves ?? []).some(w => w && w.price === 7315.5), iso);
  }
  const snapshot = {ok: true, symbol: "ES", now: "2026-12-03T20:10:00Z", emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: view(ms("2026-12-03T20:10:00Z"))}}}};
  const f = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: ms("2026-12-03T20:11:00Z"), since: "2026-11-20T00:00:00Z"}).fibLevels.submicro.innerRetrace;
  assert.deepEqual([f.innerWave, f.pivotSource, f.levels.map(l => l.price), f.ownerAnchorRejected], [2, "OWNER", [7405, 7388.5, 7375, 7361.5, 7342.5], undefined]);
});

test("before 19:21Z (no owner inner-1 yet): AUTO inner 1 = 7432.25 measured from the owner W4 low 7318.00, still INNER2; nothing before 19:20Z", () => {
  assert.equal(view(ms("2026-12-03T19:19:59Z")).ownerNov29LowerDegree.submicro.innerRetrace, undefined);
  const r = view(ms("2026-12-03T19:20:30Z")).ownerNov29LowerDegree.submicro.innerRetrace;
  assert.deepEqual([r.innerWave, r.pivotSource, r.measuredLeg.from.price, r.measuredLeg.to.price, r.points.inner2Low], [2, "AUTO", 7318, 7432.25, null]);
  assert.deepEqual(r.levels.map(l => l.price), [7405.25, 7388.5, 7375.25, 7361.75, 7342.5]);
});

test("owner anchor rejected -> visible ownerAnchorRejected, no AUTO count; AUTO points at or before an owner point are never used", () => {
  const card = view(ms("2026-12-03T20:10:00Z")).ownerNov29LowerDegree.submicro;
  const bars = upTo(TAPE, ms("2026-12-03T20:10:00Z")), now = ms("2026-12-03T20:10:00Z");
  // Owner inner-1 time before the W4 low: rejected, shown, no levels.
  const bad = evaluateInnerRetraceV1({card: {...card, innerOwnerAnchors: {inner1High: {...card.innerOwnerAnchors.inner1High, timeAz: "05:00"}}}, innerWaves: card.innerWaves, bars10m: bars, evaluationTimeMs: now});
  assert.deepEqual([bad.status, bad.levels, bad.ownerAnchorRejected.map(x => x.reason)], ["OWNER_ANCHOR_REJECTED", [], ["OWNER_INNER1_NOT_ABOVE_AND_AFTER_W4_LOW"]]);
  // A file-level rejection of an inner anchor is surfaced too.
  const fileRej = evaluateInnerRetraceV1({card, innerWaves: card.innerWaves, bars10m: bars, evaluationTimeMs: now, anchorErrors: ["W5_INNER1_NOT_ABOVE_W4_LOW:submicro.w5.inner1.high"]});
  assert.deepEqual([fileRej.status, fileRej.ownerAnchorRejected[0].reason], ["OWNER_ANCHOR_REJECTED", "W5_INNER1_NOT_ABOVE_W4_LOW:submicro.w5.inner1.high"]);
  // Zigzag points that sit at or before the owner inner-1 are ignored (the live bug: 7315.50 as inner 2, 7432.25 as inner 3).
  const fakeWaves = {...card.innerWaves, w4Extreme: undefined, waves: [{wave: 1, price: 7334, barStartUtc: "2026-12-03T12:30:00.000Z", confirmed: true},
    {wave: 2, price: 7315.5, barStartUtc: "2026-12-03T12:50:00.000Z", confirmed: true}, {wave: 3, price: 7432.25, barStartUtc: "2026-12-03T17:50:00.000Z", confirmed: true}, null, null]};
  const r = evaluateInnerRetraceV1({card, innerWaves: fakeWaves, bars10m: bars, evaluationTimeMs: now});
  assert.deepEqual([r.innerWave, r.pivotSource, r.levels.map(l => l.price), r.points.inner2Low, r.points.inner3High], [2, "OWNER", [7405, 7388.5, 7375, 7361.5, 7342.5], null, null]);
  // Wave-read inputs carry the rejection.
  const vv = clone(view(now)); vv.ownerNov29LowerDegree.submicro.innerRetrace = bad;
  const snapshot = {ok: true, symbol: "ES", now: new Date(now).toISOString(), emaPosture: {tenMinute: {bars: []}}, strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: vv}}}};
  const f = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: now + 60000, since: "2026-11-20T00:00:00Z"}).fibLevels.submicro.innerRetrace;
  assert.deepEqual([f.status, f.ownerAnchorRejected, f.levels], ["OWNER_ANCHOR_REJECTED", [{anchorId: "submicro-w5-inner1-high", reason: "OWNER_INNER1_NOT_ABOVE_AND_AFTER_W4_LOW"}], []]);
});

test("Engine 6 permission byte-identical with and without the inner-retrace fields", () => {
  const v = view(ms("2026-12-03T20:10:00Z")), b = clone(v);
  delete b.ownerNov29LowerDegree.submicro.innerRetrace; delete b.ownerTransitions.innerRetraceChecks; delete b.ownerTransitions.innerRetraceEvents;
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  assert.deepEqual(buildEngine6AdvisoryContext({snapshot: snap(v)}), buildEngine6AdvisoryContext({snapshot: snap(b)}));
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: v, snapshot: snap(v)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: b, snapshot: snap(b)}, setup}));
});

test("Sentinel #566: rejections are per degree and only once the rejected anchor would be in force", () => {
  const now = ms("2026-12-03T20:10:00Z");
  const card = view(now).ownerNov29LowerDegree.submicro, bars = upTo(TAPE, now);
  const ev = extra => evaluateInnerRetraceV1({card, innerWaves: card.innerWaves, bars10m: bars, evaluationTimeMs: now, ...extra});
  // Another degree's rejected inner anchor never blocks Submicro.
  const other = ev({anchorErrors: ["W5_INNER1_NOT_ABOVE_W4_LOW:micro.w5.inner1.high"]});
  assert.deepEqual([other.status.startsWith("INNER2_"), other.pivotSource, other.ownerAnchorRejected], [true, "OWNER", undefined]);
  // A rejected Submicro anchor published later than the evaluation is ignored until its publish time.
  const err = "W5_INNER2_OUTSIDE_INNER1:submicro.w5.inner2.low", pub = {"submicro.w5.inner2.low": "2026-12-03T23:00:00Z"};
  assert.equal(ev({anchorErrors: [err], rejectedInnerPublishFrom: pub}).ownerAnchorRejected, undefined);
  const later = evaluateInnerRetraceV1({card, innerWaves: card.innerWaves, bars10m: bars, evaluationTimeMs: ms("2026-12-03T23:00:00Z"), anchorErrors: [err], rejectedInnerPublishFrom: pub});
  assert.deepEqual([later.status, later.ownerAnchorRejected.map(x => x.reason)], ["OWNER_ANCHOR_REJECTED", [err]]);
  // End to end: a file with a bad future Submicro inner-2 anchor falls back (owner values kept); the rejection shows only from
  // that anchor's publish time, and the fallback exposes the publish times.
  const d = clone(fileDoc);
  d.anchors.push({id: "submicro-w5-inner2-low-bad", degree: "submicro", wave: "W5 inner 2 low (bad)", cardRole: "submicro.w5.inner2.low", price: 7300,
    dateAz: "2026-12-03", timeAz: "14:00", basis: "UNVERIFIED", sourceContract: "ESZ6", source: "synthetic", sourceId: "SYNTHETIC_BAD_I2",
    decisionDate: "2026-12-03", status: "OWNER_APPROVED", publishFromUtc: "2026-12-03T22:00:00Z"});
  const p = path.join(tmp, "bad-i2.json"); fs.writeFileSync(p, JSON.stringify(d));
  const l = loadOwnerAnchors({filePath: p});
  assert.equal(l.source, "FALLBACK_BUILT_IN");
  assert.ok(l.errors.includes("W5_INNER2_OUTSIDE_INNER1:submicro.w5.inner2.low"), String(l.errors));
  assert.deepEqual(l.rejectedInnerPublishFrom, {"submicro.w5.inner1.high": "2026-12-03T19:21:00Z", "submicro.w5.inner2.low": "2026-12-03T22:00:00Z"});
  const before = view(now, l).ownerNov29LowerDegree.submicro.innerRetrace;
  assert.deepEqual([before.status.startsWith("INNER2_"), before.pivotSource, before.ownerAnchorRejected], [true, "OWNER", undefined]);
  const after = view(ms("2026-12-03T22:10:00Z"), l);
  assert.equal(after.ownerNov29LowerDegree.submicro.innerRetrace.status, "OWNER_ANCHOR_REJECTED");
  assert.deepEqual(after.ownerTransitions.innerRetraceChecks.submicro.ownerAnchorRejected.map(x => x.reason), ["W5_INNER2_OUTSIDE_INNER1:submicro.w5.inner2.low"]);
});
