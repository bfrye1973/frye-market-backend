// Engine 22 A12 (owner 2026-12-01: "Fib levels way off for intraday"). While W3 develops, the
// Micro/Submicro cards keep BOTH maps of the established Engine 22 method
// (microV2/buildMicroW2W3TransitionFibs): locked W2 retracement + provisional W3 extension.
// Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, DUAL_FIB_FROM_UTC} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {buildMicroW2W3TransitionFibs} from "../logic/engine22/microV2/buildMicroW2W3TransitionFibs.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {buildOwnerWaveRoadmapV1} from "../logic/engine22/wave/buildOwnerWaveRoadmapV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";

const LIVE = loadOwnerAnchors();
const FROM = Date.parse(DUAL_FIB_FROM_UTC);
const lower = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE});
const PRE = JSON.parse(fs.readFileSync(new URL("./fixtures/engine22A12PreDualFibGolden.json", import.meta.url), "utf8"));
const sec = iso => Date.parse(iso) / 1000;
const bar = (iso, low, high) => ({time: sec(iso), open: (low + high) / 2, high, low, close: (low + high) / 2});
const prices = levels => levels.map(l => l.price);

test("exact owner/manager values: Micro and Submicro, both maps, same ratios for every degree", () => {
  const l = lower(FROM);
  assert.deepEqual(prices(l.micro.retracementLevels), [7216.25, 7155.5, 7106.75, 7057.75, 6987.75]);
  assert.deepEqual(prices(l.micro.levels), [7141.5, 7190.5, 7239.25, 7398, 7511, 7654.5, 7813.25]);
  assert.deepEqual(prices(l.submicro.retracementLevels), [7261.5, 7212.5, 7173, 7133.25, 7077]);
  assert.deepEqual(prices(l.submicro.levels), [7351.5, 7391.25, 7430.75, 7558.75, 7650, 7766, 7894]);
  for (const d of ["micro", "submicro"]) {
    assert.deepEqual(l[d].retracementLevels.map(x => x.ratio), [0.236, 0.382, 0.5, 0.618, 0.786], d);
    assert.deepEqual(l[d].levels.map(x => x.ratio), [0.382, 0.5, 0.618, 1, 1.272, 1.618, 2], d); // no 2.618, no 3-level list
    assert.ok(l[d].retracementLevels.every(x => x.levelType === "W2_RETRACEMENT_LOCKED" && x.status === "WATCH"), d);
    assert.ok(l[d].levels.every(x => x.levelType === "W3_UP_EXTENSION_PROVISIONAL"), d);
    assert.equal(l[d].fibMethod, "ENGINE22_MICRO_V2_DUAL_W2_W3_TRANSITION_FIBS", d);
    assert.equal(l[d].noPermissionCreated, true, d);
  }
});

test("reuses buildMicroW2W3TransitionFibs (no second Fib engine): identical keys and prices", () => {
  const l = lower(FROM);
  for (const [d, o, h, w2] of [["micro", 6899, 7314.25, 6982.75], ["submicro", 7005.25, 7340.5, 7223.5]]) {
    const f = buildMicroW2W3TransitionFibs({canonicalState: {activeWave: "W3", origin: {price: o},
      waves: {W1: {lockedAnchor: h}, W2: {lockedAnchor: w2}, W3: {lifecycle: "DEVELOPING"}}}});
    assert.equal(l[d].fibSource, f.version);
    assert.deepEqual(l[d].levels.map(x => [x.key, x.price]), f.w3Up.levels.map(x => [x.key, x.price]), d);
    assert.deepEqual(l[d].retracementLevels.map(x => [x.key, x.price]), f.w2Down.levels.map(x => [x.key, x.price]), d);
  }
});

test("time slice: before the publish time the cards and map are byte-identical to 45b55f8", () => {
  for (const [iso, v] of Object.entries(PRE)) {
    const t = Date.parse(iso);
    const nov29 = lower(t);
    assert.deepEqual(JSON.parse(JSON.stringify(nov29)), v.nov29, iso);
    assert.deepEqual(JSON.parse(JSON.stringify(buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ownerNov29LowerDegree: nov29}}))), v.nodes, iso);
  }
  assert.equal(lower(FROM - 1).micro.retracementLevels, undefined);
  // The map nodes do not depend on the Fib levels: same after the publish time.
  const n = t => buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ownerNov29LowerDegree: lower(t)}});
  assert.deepEqual(n(FROM).degrees, n(FROM - 1).degrees);
});

test("A8 touches: retracement = support from the W1 high (W2-era touches stay green); extension = resistance from the W2 low", () => {
  const now = Date.parse("2026-12-02T18:00:00Z");
  const pk = () => ({degrees: {}, currentPrice: 7380, ownerNov29LowerDegree: lower(now), ownerWaveRoadmap: buildOwnerWaveRoadmapV1({symbol: "ES", evaluationTimeMs: now})});
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: pk(), currentPrice: 7380, bars10m: bars, evaluationTimeMs: now});
  const bars = [
    bar("2026-11-24T16:00:00Z", 7050, 7100), // Micro W2 (after the 11/23 W1 high): lows reach 7057.75 (0.618)
    bar("2026-11-27T15:00:00Z", 7223.5, 7260), // Submicro W2 low bar: 7261.50 / 7223.50 area
    bar("2026-12-01T16:00:00Z", 7400, 7422), // W3 rally
  ];
  const out = run(bars);
  const m = out.ownerNov29LowerDegree.micro, s = out.ownerNov29LowerDegree.submicro;
  const st = levels => levels.map(x => x.status);
  assert.deepEqual(st(m.retracementLevels), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH"]); // 7216.25..7057.75 hit in W2
  assert.equal(m.retracementLevels[3].touchEvidenceType, "ES_10M_COMPLETED_OHLC");
  assert.deepEqual(st(m.levels), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]); // up to 7398.00
  assert.deepEqual(st(s.retracementLevels), ["TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH"]); // 7261.50 hit by the W2-low bar
  assert.deepEqual(st(s.levels), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]); // 7351.50 / 7391.25
  // A retracement bar before the W1 high never counts; an unfinished bar never counts.
  const early = run([bar("2026-11-23T15:20:00Z", 7000, 7100)]).ownerNov29LowerDegree.micro;
  assert.ok(early.retracementLevels.every(x => x.status === "WATCH"));
  const forming = run([bar("2026-12-02T17:55:00Z", 7000, 7100)]).ownerNov29LowerDegree.micro;
  assert.ok(forming.retracementLevels.every(x => x.status === "WATCH"));
  assert.equal(out.touchLayerError, undefined);
});

test("wave-read-inputs publishes both maps (and FIB events for retracement touches)", () => {
  const now = Date.parse("2026-12-02T18:00:00Z");
  const cw = applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7380, ownerNov29LowerDegree: lower(now)}, currentPrice: 7380,
    bars10m: [bar("2026-11-24T16:00:00Z", 7050, 7100)], evaluationTimeMs: now});
  const snapshot = {ok: true, symbol: "ES", now: new Date(now).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}};
  const r = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: now + 60000, since: "2026-11-20T00:00:00Z"});
  assert.deepEqual(r.fibLevels.micro.retracementLevels.map(x => x.price), [7216.25, 7155.5, 7106.75, 7057.75, 6987.75]);
  assert.deepEqual(r.fibLevels.micro.levels.map(x => x.price), [7141.5, 7190.5, 7239.25, 7398, 7511, 7654.5, 7813.25]);
  assert.equal(r.fibLevels.micro.fibMethod, "ENGINE22_MICRO_V2_DUAL_W2_W3_TRANSITION_FIBS");
  assert.ok(r.events.some(e => e.type === "FIB_LEVEL_TOUCHED" && e.key === "r618" && e.price === 7057.75));
});

test("Engine 6 advisory and the transition layer are unaffected by the Fib maps", () => {
  const snap = cw => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}});
  const cw = t => applyOwnerTransitionsV1({currentWavelength: {symbol: "ES", degrees: {}, ownerNov29LowerDegree: lower(t)}, bars10m: [], evaluationTimeMs: t, ownerAnchors: LIVE});
  const a = buildEngine6AdvisoryContext({snapshot: snap(cw(FROM))}), b = buildEngine6AdvisoryContext({snapshot: snap(cw(FROM - 1))});
  assert.deepEqual(a.wave.ownerLowerDegreeTransition.micro, b.wave.ownerLowerDegreeTransition.micro);
  assert.deepEqual([a.noPermissionCreated, a.noEntryVeto, a.noExecution], [true, true, true]);
});
