// Engine 22 A12 (owner 2026-12-01: "Fib levels way off for intraday"). While W3 develops, the
// Micro/Submicro cards keep BOTH maps of the established Engine 22 method
// (microV2/buildMicroW2W3TransitionFibs): locked W2 retracement + provisional W3 extension.
// Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {preRecountDoc} from "./fixtures/engine22PreRecount20261203.js";
import {buildOwnerNov29LowerDegreeResearchV1, DUAL_FIB_FROM_UTC} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {buildMicroW2W3TransitionFibs} from "../logic/engine22/microV2/buildMicroW2W3TransitionFibs.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {buildOwnerWaveRoadmapV1} from "../logic/engine22/wave/buildOwnerWaveRoadmapV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";

// A14: from 2026-12-02T00:00Z the live Submicro card is W4 DOWN (owner W3 high 7428.25). These A12 tests
// exercise a W3 card at later times, so they read the live file without the W3-high card role.
const LIVE = (() => {
  // Owner degree recount 12/03 22:44Z: the file as it stood before the recount (fixture helper).
  const doc = preRecountDoc(loadOwnerAnchors().document);
  for (const a of doc.anchors) if (typeof a.cardRole === "string" && a.cardRole.endsWith(".w3.high")) delete a.cardRole;
  const p = `${fs.mkdtempSync(`${os.tmpdir()}/e22-a12-`)}/owner-anchors-w3.json`;
  fs.writeFileSync(p, JSON.stringify(doc));
  return loadOwnerAnchors({filePath: p});
})();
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

test("M1: production-shaped input (120 closed 10m bars ending 12/01 22:00Z, no W2 bars): W2-anchor greens Micro r236-r786, Submicro r236", () => {
  const now = Date.parse("2026-12-01T22:00:00Z");
  const start = now - 120 * 600000;
  // The live window: 120 bars in the W3 rally, all well above both W2 lows.
  const bars = Array.from({length: 120}, (_, i) => {
    const t = new Date(start + i * 600000).toISOString();
    const mid = 7380 + 20 * Math.sin(i / 9);
    return bar(t, mid - 6, mid + 6);
  });
  const out = applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7392, ownerNov29LowerDegree: lower(now),
    ownerWaveRoadmap: buildOwnerWaveRoadmapV1({symbol: "ES", evaluationTimeMs: now})}, currentPrice: 7392, bars10m: bars, evaluationTimeMs: now});
  const m = out.ownerNov29LowerDegree.micro.retracementLevels, s2 = out.ownerNov29LowerDegree.submicro.retracementLevels;
  assert.deepEqual(m.map(x => [x.key, x.status, x.touchEvidenceType]), ["r236", "r382", "r500", "r618", "r786"].map(k => [k, "TOUCHED", "OWNER_W2_LOW_ANCHOR"]));
  assert.deepEqual(s2.map(x => [x.key, x.status]), [["r236", "TOUCHED"], ["r382", "WATCH"], ["r500", "WATCH"], ["r618", "WATCH"], ["r786", "WATCH"]]);
  assert.equal(s2[0].touchEvidenceType, "OWNER_W2_LOW_ANCHOR");
  assert.deepEqual([m[4].touchEvidence.w2Low, m[4].touchPhase, m[4].touchEvidenceAvailable], [6982.75, "W2", true]);
  // Visible only from the W2 low's publish time: a Replay before Micro W2 6982.75 (18:31Z) has no card W3 at all,
  // and a card whose anchor is not yet visible gets no anchor touch.
  const early = lower(now);
  early.micro.retracementLevels = early.micro.retracementLevels.map(x => x.ownerAnchorTouch ? {...x, ownerAnchorTouch: {...x.ownerAnchorTouch, visibleFromUtc: "2026-12-02T00:00:00Z"}} : x);
  const e = applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7392, ownerNov29LowerDegree: early}, currentPrice: 7392, bars10m: bars, evaluationTimeMs: now});
  assert.ok(e.ownerNov29LowerDegree.micro.retracementLevels.every(x => x.status === "WATCH"));
});

test("A8 touches: extension = resistance from the W2 low; L1: after the W2 low a retracement hit is W3_PULLBACK, below the W2 low is BELOW_W2_LOW", () => {
  const now = Date.parse("2026-12-02T18:00:00Z");
  const pk = (strip = false) => {
    const nov29 = lower(now);
    if (strip) for (const d of ["micro", "submicro"]) nov29[d].retracementLevels = nov29[d].retracementLevels.map(({ownerAnchorTouch, ...x}) => x);
    return {degrees: {}, currentPrice: 7380, ownerNov29LowerDegree: nov29, ownerWaveRoadmap: buildOwnerWaveRoadmapV1({symbol: "ES", evaluationTimeMs: now})};
  };
  const run = (bars, strip) => applyOwnerPriceTouchesV1({currentWavelength: pk(strip), currentPrice: 7380, bars10m: bars, evaluationTimeMs: now});
  const out = run([bar("2026-11-27T15:00:00Z", 7223.5, 7260), bar("2026-12-01T16:00:00Z", 7400, 7422)]);
  const m = out.ownerNov29LowerDegree.micro, s = out.ownerNov29LowerDegree.submicro;
  const st = levels => levels.map(x => x.status);
  assert.deepEqual(st(m.levels), ["TOUCHED", "TOUCHED", "TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]); // up to 7398.00
  assert.deepEqual(st(s.levels), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH", "WATCH", "WATCH"]); // 7351.50 / 7391.25
  // Submicro: a bar after the W2-low bar reaching 7212.50 / 7173.00 is below the W2 low 7223.50 -> count break, not green.
  const brk = run([bar("2026-12-02T15:00:00Z", 7170, 7240)]).ownerNov29LowerDegree.submicro.retracementLevels;
  assert.deepEqual(brk.map(x => [x.key, x.status]), [["r236", "TOUCHED"], ["r382", "BELOW_W2_LOW"], ["r500", "BELOW_W2_LOW"], ["r618", "WATCH"], ["r786", "WATCH"]]);
  assert.equal(brk[1].countBreak, true);
  assert.equal(brk[0].touchEvidenceType, "OWNER_W2_LOW_ANCHOR"); // the W2 touch stays the W2 touch
  // Without the anchor (generic ladder): a hit at/above the W2 low after the W2-low bar is a W3 pullback.
  const pb = run([bar("2026-12-02T15:00:00Z", 7250, 7270)], true).ownerNov29LowerDegree.submicro.retracementLevels;
  assert.deepEqual([pb[0].status, pb[0].touchPhase], ["TOUCHED", "W3_PULLBACK"]);
  const w2era = run([bar("2026-11-27T15:00:00Z", 7223.5, 7260)], true).ownerNov29LowerDegree.submicro.retracementLevels;
  assert.deepEqual([w2era[0].status, w2era[0].touchPhase], ["TOUCHED", "W2"]);
  // Unfinished bar never counts.
  assert.ok(run([bar("2026-12-02T17:55:00Z", 7100, 7240)], true).ownerNov29LowerDegree.submicro.retracementLevels.every(x => x.status === "WATCH"));
  assert.equal(out.touchLayerError, undefined);
});

test("wave-read-inputs publishes both maps, statuses and the anchor/phase labels", () => {
  const now = Date.parse("2026-12-02T18:00:00Z");
  const cw = applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7380, ownerNov29LowerDegree: lower(now)}, currentPrice: 7380,
    bars10m: [bar("2026-12-02T15:00:00Z", 7170, 7240)], evaluationTimeMs: now});
  const snapshot = {ok: true, symbol: "ES", now: new Date(now).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}};
  const st = extractWaveReadState({snapshot, ownerAnchors: LIVE});
  const r = buildWaveReadInputsResponse(st, {nowMs: now + 60000, since: "2026-11-20T00:00:00Z"});
  assert.deepEqual(r.fibLevels.micro.retracementLevels.map(x => [x.price, x.status]), [7216.25, 7155.5, 7106.75, 7057.75, 6987.75].map(p => [p, "TOUCHED"]));
  assert.deepEqual(r.fibLevels.micro.levels.map(x => x.price), [7141.5, 7190.5, 7239.25, 7398, 7511, 7654.5, 7813.25]);
  assert.deepEqual(r.fibLevels.submicro.retracementLevels.map(x => x.status), ["TOUCHED", "BELOW_W2_LOW", "BELOW_W2_LOW", "WATCH", "WATCH"]);
  assert.equal(r.fibLevels.micro.fibMethod, "ENGINE22_MICRO_V2_DUAL_W2_W3_TRANSITION_FIBS");
  // Anchor touches are timeless events (first seen by the cursor), labeled OWNER_W2_LOW_ANCHOR.
  const ev = st._candidates.find(e => e.type === "FIB_LEVEL_TOUCHED" && e.key === "r618" && e.degree === "micro");
  assert.deepEqual([ev.source, ev.ms, ev.touchPhase], ["OWNER_W2_LOW_ANCHOR", null, "W2"]);
});

test("Engine 6 advisory and the transition layer are unaffected by the Fib maps", () => {
  const snap = cw => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: cw}}}});
  const cw = t => applyOwnerTransitionsV1({currentWavelength: {symbol: "ES", degrees: {}, ownerNov29LowerDegree: lower(t)}, bars10m: [], evaluationTimeMs: t, ownerAnchors: LIVE});
  const a = buildEngine6AdvisoryContext({snapshot: snap(cw(FROM))}), b = buildEngine6AdvisoryContext({snapshot: snap(cw(FROM - 1))});
  assert.deepEqual(a.wave.ownerLowerDegreeTransition.micro, b.wave.ownerLowerDegreeTransition.micro);
  assert.deepEqual([a.noPermissionCreated, a.noEntryVeto, a.noExecution], [true, true, true]);
});

test("re-review: BELOW_W2_LOW is stored from a closed bar and does not flicker; a live-quote break is transient LIVE_BELOW_W2_LOW", async () => {
  const {mkdtempSync} = await import("node:fs");
  const {tmpdir} = await import("node:os");
  const path = await import("node:path");
  const storePath = path.join(mkdtempSync(path.join(tmpdir(), "a12-flicker-")), "touches.json");
  const win = (end, brkAt) => Array.from({length: 120}, (_, k) => { const t = end - (120 - k) * 600000; return {time: t / 1000, open: 7375, high: 7395, low: t === brkAt ? 7200 : 7355, close: 7375}; });
  const brkAt = Date.parse("2026-12-02T15:00:00Z");
  let prev = null;
  const step = (iso, price, bars) => {
    const now = Date.parse(iso);
    const o = applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: price, ownerNov29LowerDegree: lower(now)}, previousWavelength: prev,
      currentPrice: price, bars10m: bars ?? win(now, brkAt), evaluationTimeMs: now, storePath});
    prev = o;
    return o.ownerNov29LowerDegree.submicro.retracementLevels.find(x => x.key === "r382");
  };
  assert.equal(step("2026-12-02T15:05:00Z", 7380).status, "WATCH"); // the break bar has not closed yet
  for (const iso of ["2026-12-02T16:00:00Z", "2026-12-03T10:00:00Z", "2026-12-03T15:10:00Z", "2026-12-04T10:00:00Z"]) {
    const l = step(iso, 7380); // the break bar leaves the 120-bar window after 12/03 11:00Z
    assert.deepEqual([l.status, l.touchedAt, l.countBreak], ["BELOW_W2_LOW", "2026-12-02T15:00:00.000Z", true], iso);
  }
  // A fresh store: a live-quote-only break is transient and never stored.
  const storePath2 = path.join(mkdtempSync(path.join(tmpdir(), "a12-live-")), "touches.json");
  const calm = now => win(now, -1);
  const live = t => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7205, ownerNov29LowerDegree: lower(t)}, currentPrice: 7205,
    bars10m: calm(t), evaluationTimeMs: t, storePath: storePath2}).ownerNov29LowerDegree.submicro.retracementLevels.find(x => x.key === "r382");
  const t1 = Date.parse("2026-12-04T10:00:00Z");
  assert.deepEqual([live(t1).status, live(t1).touchEvidenceType], ["LIVE_BELOW_W2_LOW", "ES_CURRENT_PRICE"]);
  const after = applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7380, ownerNov29LowerDegree: lower(t1 + 600000)}, currentPrice: 7380,
    bars10m: calm(t1 + 600000), evaluationTimeMs: t1 + 600000, storePath: storePath2}).ownerNov29LowerDegree.submicro.retracementLevels.find(x => x.key === "r382");
  assert.equal(after.status, "WATCH");
});

test("re-review: fail closed when the W2 low price is missing (no green W3_PULLBACK below it)", () => {
  const now = Date.parse("2026-12-02T18:00:00Z");
  const nov29 = lower(now);
  nov29.submicro = {...nov29.submicro, w2Low: {...nov29.submicro.w2Low, price: undefined},
    retracementLevels: nov29.submicro.retracementLevels.map(({ownerAnchorTouch, ...x}) => x)};
  const out = applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7380, ownerNov29LowerDegree: nov29}, currentPrice: 7380,
    bars10m: [bar("2026-12-02T15:00:00Z", 7170, 7240)], evaluationTimeMs: now});
  const lv = out.ownerNov29LowerDegree.submicro.retracementLevels;
  assert.ok(lv.every(x => x.status !== "TOUCHED" || x.touchPhase !== "W3_PULLBACK"));
  assert.deepEqual(lv.slice(0, 3).map(x => [x.status, x.touchPhase]), [["WATCH", "W2_LOW_UNKNOWN"], ["WATCH", "W2_LOW_UNKNOWN"], ["WATCH", "W2_LOW_UNKNOWN"]]);
});
