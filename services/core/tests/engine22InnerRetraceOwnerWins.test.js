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

const loadDoc = (name, edit) => { const d = clone(fileDoc); edit(d); const p = path.join(tmp, name); fs.writeFileSync(p, JSON.stringify(d)); return loadOwnerAnchors({filePath: p}); };
const synthetic = (id, role, price, timeAz, publishFromUtc, extra = {}) => ({id, degree: "submicro", wave: `synthetic ${role}`, cardRole: role, price,
  dateAz: "2026-12-03", timeAz, basis: "UNVERIFIED", sourceContract: "ESZ6", source: "synthetic", sourceId: `SYN_${id}`, decisionDate: "2026-12-03",
  status: "OWNER_APPROVED", publishFromUtc, ...extra});

test("Sentinel #566/#567: per degree; a file-level inner error is hidden only while the file's in-force inner anchors equal the fallback's", () => {
  const now = ms("2026-12-03T20:10:00Z");
  const card = view(now).ownerNov29LowerDegree.submicro, bars = upTo(TAPE, now);
  const ev = extra => evaluateInnerRetraceV1({card, innerWaves: card.innerWaves, bars10m: bars, evaluationTimeMs: now, ...extra});
  // Another degree's rejected inner anchor never blocks Submicro.
  const other = ev({anchorErrors: ["W5_INNER1_NOT_ABOVE_W4_LOW:micro.w5.inner1.high"], rejectedInnerAt: (t, deg) => ({differs: deg !== "submicro", inForce: [], pending: [], fileErrors: ["W5_INNER1_NOT_ABOVE_W4_LOW:micro.w5.inner1.high"]})});
  assert.deepEqual([other.status.startsWith("INNER2_"), other.pivotSource, other.ownerAnchorRejected], [true, "OWNER", undefined]);
  // Without the rejected-file information (older caller) a tagged inner error always counts (never hidden).
  assert.equal(ev({anchorErrors: ["X:submicro.w5.inner2.low"]}).status, "OWNER_ANCHOR_REJECTED");
  assert.equal(ev({anchorErrors: ["X:submicro.w5.inner2.low"], rejectedInnerAt: () => ({differs: false, inForce: ["X:submicro.w5.inner2.low"], pending: [], fileErrors: []})}).status.startsWith("INNER2_"), true);
});

test("probe S4: valid owner inner-2 7380 (published 20:30Z) + bad inner-3 W5_INNER3_NOT_ABOVE_INNER1 (published 22:00Z) -> OWNER_ANCHOR_REJECTED from 20:30Z, never an AUTO count", () => {
  const l = loadDoc("s4.json", d => d.anchors.push(
    synthetic("s4-i2", "submicro.w5.inner2.low", 7380, "12:10", "2026-12-03T20:30:00Z"),
    synthetic("s4-i3", "submicro.w5.inner3.high", 7420, "14:50", "2026-12-03T22:00:00Z")));
  assert.equal(l.source, "FALLBACK_BUILT_IN");
  assert.ok(l.errors.includes("W5_INNER3_NOT_ABOVE_INNER1:submicro.w5.inner3.high"), String(l.errors));
  // 20:20Z: the file's in-force inner anchors (inner 1 only) equal the fallback's -> the owner count shows.
  const a = view(ms("2026-12-03T20:20:00Z"), l).ownerNov29LowerDegree.submicro.innerRetrace;
  assert.deepEqual([a.status.startsWith("INNER2_"), a.pivotSource, a.ownerAnchorRejected], [true, "OWNER", undefined]);
  // 20:50Z / 21:40Z (the Sentinel probe times; before: INNER2_RETRACE_ZONE_ACTIVE from AUTO) and 22:10Z: the file has the
  // owner inner 2 in force (the fallback has not) -> rejected and shown, no AUTO count.
  for (const iso of ["2026-12-03T20:50:00Z", "2026-12-03T21:40:00Z", "2026-12-03T22:10:00Z"]) {
    const v = view(ms(iso), l), r = v.ownerNov29LowerDegree.submicro.innerRetrace;
    assert.deepEqual([r.status, r.levels, r.pivotSource], ["OWNER_ANCHOR_REJECTED", [], undefined], iso);
    // Sentinel #567 info: the inner-3 error is a reason only once its slice is in force (22:00Z); before, it is pending.
    const e3 = "W5_INNER3_NOT_ABOVE_INNER1:submicro.w5.inner3.high", live = iso >= "2026-12-03T22:00:00Z";
    assert.deepEqual(r.ownerAnchorRejected.map(x => x.reason), live ? [e3] : ["ANCHOR_FILE_REJECTED: errors only in later slices"], iso);
    assert.deepEqual(r.ownerAnchorPending, live ? undefined : [e3], iso);
    if (!live) assert.match(r.label, /also pending: W5_INNER3_NOT_ABOVE_INNER1/);
    assert.equal(v.ownerTransitions.innerRetraceChecks.submicro.status, "OWNER_ANCHOR_REJECTED", iso);
  }
});

test("probe S2: bad inner-2 slice in force 20:30-22:00Z (superseded), valid current inner-2 from 22:00Z -> rejected from 20:30Z on, owner count before", () => {
  const l = loadDoc("s2-i2.json", d => d.anchors.push(
    synthetic("s2-i2-bad", "submicro.w5.inner2.low", 7300, "12:10", "2026-12-03T20:30:00Z", {status: "SUPERSEDED", supersededFromUtc: "2026-12-03T22:00:00Z"}),
    synthetic("s2-i2-good", "submicro.w5.inner2.low", 7380, "12:10", "2026-12-03T22:00:00Z")));
  assert.equal(l.source, "FALLBACK_BUILT_IN");
  assert.ok(l.errors.includes("W5_INNER2_OUTSIDE_INNER1:submicro.w5.inner2.low"), String(l.errors));
  // Before either slice: equal to the fallback -> owner count.
  const pre = view(ms("2026-12-03T20:20:00Z"), l).ownerNov29LowerDegree.submicro.innerRetrace;
  assert.deepEqual([pre.status.startsWith("INNER2_"), pre.pivotSource, pre.ownerAnchorRejected], [true, "OWNER", undefined]);
  // While the bad slice is in force (the old publish-time window hid it here) and after the valid slice takes over (the
  // fallback still lacks the owner inner 2, so an AUTO count would be wrong): rejected.
  for (const iso of ["2026-12-03T20:50:00Z", "2026-12-03T21:40:00Z", "2026-12-03T22:10:00Z"]) {
    const r = view(ms(iso), l).ownerNov29LowerDegree.submicro.innerRetrace;
    assert.deepEqual([r.status, r.levels, r.pivotSource], ["OWNER_ANCHOR_REJECTED", [], undefined], iso);
    // The bad slice is the reason while it is in force; after 22:00Z it is over, so the reason is the generic file rejection.
    const e = "W5_INNER2_OUTSIDE_INNER1:submicro.w5.inner2.low";
    assert.deepEqual(r.ownerAnchorRejected.map(x => x.reason), [iso < "2026-12-03T22:00:00Z" ? e : `ANCHOR_FILE_REJECTED: ${e}`], iso);
  }
});

test("an inner anchor with an unparseable publish time is never hidden behind the fallback", () => {
  const l = loadDoc("badpub.json", d => d.anchors.push(synthetic("bp-i2", "submicro.w5.inner2.low", 7380, "12:10", "not-a-time")));
  assert.equal(l.source, "FALLBACK_BUILT_IN");
  assert.ok(l.errors.some(e => e.endsWith(":submicro.w5.inner2.low")), String(l.errors));
  assert.equal(l.rejectedInnerAt(ms("2026-12-03T20:10:00Z"), "submicro").differs, true);
  assert.equal(l.rejectedInnerAt(ms("2026-12-03T20:10:00Z"), "micro").differs, false);
  assert.equal(view(ms("2026-12-03T20:10:00Z"), l).ownerNov29LowerDegree.submicro.innerRetrace.status, "OWNER_ANCHOR_REJECTED");
});

test("probe S2b: a bad earlier inner-1 slice superseded by the good 7432 slice -> rejected while the bad slice is in force, owner count after", () => {
  const l = loadDoc("s2.json", d => {
    const good = d.anchors.find(a => a.id === "submicro-w5-inner1-high");
    good.publishFromUtc = "2026-12-03T20:00:00Z";
    d.anchors.push(synthetic("s2-i1-bad", "submicro.w5.inner1.high", 7300, "11:00", "2026-12-03T19:21:00Z",
      {status: "SUPERSEDED", supersededFromUtc: "2026-12-03T20:00:00Z"}));
  });
  assert.equal(l.source, "FALLBACK_BUILT_IN");
  assert.ok(l.errors.includes("W5_INNER1_NOT_ABOVE_W4_LOW:submicro.w5.inner1.high"), String(l.errors));
  const bad = view(ms("2026-12-03T19:40:00Z"), l).ownerNov29LowerDegree.submicro.innerRetrace;
  assert.deepEqual([bad.status, bad.levels], ["OWNER_ANCHOR_REJECTED", []]);
  const good = view(ms("2026-12-03T20:10:00Z"), l).ownerNov29LowerDegree.submicro.innerRetrace;
  assert.deepEqual([good.status.startsWith("INNER2_"), good.pivotSource, good.levels.map(x => x.price)], [true, "OWNER", [7405, 7388.5, 7375, 7361.5, 7342.5]]);
});

test("L1: per-anchor errors of an inner anchor carry its role and reach the degree filter", () => {
  const l = loadDoc("l1.json", d => d.anchors.push(synthetic("l1-i2", "submicro.w5.inner2.low", 7380.1, "13:30", "2026-12-03T20:40:00Z")));
  const e = l.errors.find(x => x.includes("PRICE_INVALID"));
  assert.match(e, /^anchors\[\d+\]:PRICE_INVALID:submicro\.w5\.inner2\.low$/);
  const r = view(ms("2026-12-03T20:50:00Z"), l).ownerNov29LowerDegree.submicro.innerRetrace;
  assert.equal(r.status, "OWNER_ANCHOR_REJECTED");
  assert.ok(r.ownerAnchorRejected.some(x => x.reason === e));
  // Other roles keep their old error text.
  const k = loadDoc("l1b.json", d => { d.anchors.find(a => a.id === "submicro-w4-b-high").price = 7438.1; });
  assert.ok(k.errors.some(x => /^anchors\[\d+\]:PRICE_INVALID$/.test(x)), String(k.errors));
});

// Sentinel #567 2nd review (probe2): any file rejection blocks a degree whose in-force "<degree>.w5.*" anchors differ from the
// fallback, whatever the error tags; a Micro-only error never blocks Submicro while Submicro equals the fallback.
const good2 = () => synthetic("p2-i2", "submicro.w5.inner2.low", 7380, "12:10", "2026-12-03T20:30:00Z");
const microBadI1 = () => synthetic("p2-mi1", "micro.w5.inner1.high", 7400, null, "2026-12-03T19:30:00Z", {degree: "micro"});
const sub = (l, iso) => view(ms(iso), l).ownerNov29LowerDegree.submicro.innerRetrace;
const ownerCount = r => [r.status.startsWith("INNER2_"), r.pivotSource, r.ownerAnchorRejected];
for (const [name, edit, reason] of [
  ["Micro time missing + valid Submicro inner 2", d => d.anchors.push(good2(), microBadI1()), "ANCHOR_FILE_REJECTED: CARD_ROLE_TIME_MISSING:micro.w5.inner1.high"],
  ["duplicate micro.w1.low slice + valid Submicro inner 2", d => { const x = d.anchors.find(a => a.cardRole === "micro.w1.low"); d.anchors.push(good2(), {...x, id: x.id + "-dup"}); },
    "ANCHOR_FILE_REJECTED: CARD_ROLE_SLICES_NOT_CONTIGUOUS:micro.w1.low"],
  ["SCHEMA_MISMATCH + valid Submicro inner 2", d => { d.schema = "bad"; d.anchors.push(good2()); }, "ANCHOR_FILE_REJECTED: SCHEMA_MISMATCH"],
  ["OWNER_PROPOSED (invalid status) Submicro inner 2", d => d.anchors.push({...good2(), status: "OWNER_PROPOSED"}), /^anchors\[\d+\]:STATUS_INVALID:submicro\.w5\.inner2\.low$/],
  ["typo'd role submicro.w5.inner2.lo", d => d.anchors.push({...good2(), cardRole: "submicro.w5.inner2.lo"}), /^anchors\[\d+\]:CARD_ROLE_UNKNOWN:submicro\.w5\.inner2\.lo$/],
]) test(`probe2 ${name}: owner count before 20:30Z, OWNER_ANCHOR_REJECTED from 20:30Z (never AUTO)`, () => {
  const l = loadDoc(`p2-${name.replace(/\W+/g, "-")}.json`, edit);
  assert.equal(l.source, "FALLBACK_BUILT_IN");
  assert.deepEqual(ownerCount(sub(l, "2026-12-03T20:10:00Z")), [true, "OWNER", undefined]);
  for (const iso of ["2026-12-03T20:30:00Z", "2026-12-03T20:50:00Z", "2026-12-03T22:10:00Z"]) {
    const r = sub(l, iso);
    assert.deepEqual([r.status, r.levels, r.pivotSource, r.ownerAnchorRejected.length], ["OWNER_ANCHOR_REJECTED", [], undefined, 1], iso);
    if (typeof reason === "string") assert.equal(r.ownerAnchorRejected[0].reason, reason, iso); else assert.match(r.ownerAnchorRejected[0].reason, reason, iso);
  }
});

test("probe2: a Micro-only error never blocks Submicro while Submicro equals the fallback", () => {
  const l = loadDoc("p2-micro-only.json", d => d.anchors.push(microBadI1()));
  assert.deepEqual(l.errors, ["CARD_ROLE_TIME_MISSING:micro.w5.inner1.high"]);
  for (const iso of ["2026-12-03T20:10:00Z", "2026-12-03T20:50:00Z", "2026-12-03T22:10:00Z"]) {
    assert.deepEqual(ownerCount(sub(l, iso)), [true, "OWNER", undefined], iso);
    assert.equal(l.rejectedInnerAt(ms(iso), "submicro").differs, false, iso);
  }
  assert.equal(l.rejectedInnerAt(ms("2026-12-03T20:10:00Z"), "micro").differs, true);
});

test("M1: a current inner anchor with a valid but unapproved status still counts as different in a rejected file", () => {
  const l = loadDoc("p2-candidate.json", d => { d.schema = "bad"; d.anchors.push({...good2(), status: "CANDIDATE"}); });
  assert.equal(l.rejectedInnerAt(ms("2026-12-03T20:10:00Z"), "submicro").differs, false);
  assert.equal(l.rejectedInnerAt(ms("2026-12-03T20:50:00Z"), "submicro").differs, true);
  assert.equal(sub(l, "2026-12-03T20:50:00Z").status, "OWNER_ANCHOR_REJECTED");
});

test("reasons come only from slices in force now; a slice already over gives no reason of its own", () => {
  const l = loadDoc("p2-pending.json", d => d.anchors.push(
    synthetic("pp-i2-bad", "submicro.w5.inner2.low", 7300, "12:10", "2026-12-03T21:00:00Z", {status: "SUPERSEDED", supersededFromUtc: "2026-12-03T22:00:00Z"}),
    synthetic("pp-i2-good", "submicro.w5.inner2.low", 7380, "12:10", "2026-12-03T22:00:00Z")));
  const e = "W5_INNER2_OUTSIDE_INNER1:submicro.w5.inner2.low";
  assert.deepEqual(l.rejectedInnerAt(ms("2026-12-03T20:50:00Z"), "submicro"), {differs: false, inForce: [], pending: [e], fileErrors: []});
  assert.deepEqual(l.rejectedInnerAt(ms("2026-12-03T21:10:00Z"), "submicro"), {differs: true, inForce: [e], pending: [], fileErrors: [e]});
  const after = l.rejectedInnerAt(ms("2026-12-03T22:10:00Z"), "submicro");
  assert.deepEqual([after.differs, after.inForce, after.pending], [true, [], []]);
  assert.equal(sub(l, "2026-12-03T22:10:00Z").ownerAnchorRejected[0].reason, `ANCHOR_FILE_REJECTED: ${e}`);
});
