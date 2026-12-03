// Engine 22 A18 (owner rule 2026-12-02, docs/engine22/WAVE_RULES.md section 3): EVERY CORRECTIVE LEG
// SUBDIVIDES. legs.{A,B,C}.inner on the W2/W4 card, inner c targets + clusters, and no "leg complete" /
// "W4 complete" proposal before the leg's inner pattern is done (and C >= 1.0 x A).
// Replay of 12/02 on SYNTHETIC bars only (piecewise-linear path through the owner prices; no market data).
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {buildCorrectionInnerLegsV1, analyzeLegInnerV1, correctionContextFromCardV1, correctionEndGateV1, closedTenMinuteBars,
  A18_INNER_LEGS_FROM_UTC, LEG_STATUS} from "../logic/engine22/legs/buildCorrectionInnerLegsV1.js";

// The synthetic continuation below runs past 2026-12-03T03:49Z, when the owner W4 low (7376.00, then the 18:33Z
// recount 7318.00) takes the Submicro card off W4. This replay checks the W4 legs, so it reads the anchor file as before
// any owner W4 low: no W4-low anchors, no W5 kill rules, the overlap rule not yet decided (same as the contract-roll test).
const LIVE = (() => {
  const d = JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
  d.anchors = d.anchors.filter(a => a.cardRole !== "submicro.w4.low");
  d.transitionRules = d.transitionRules.filter(r => !r.id.startsWith("submicro-w5-"));
  const ov = d.transitionRules.find(r => r.id === "submicro-w4-overlap-20261202");
  ov.state = "CURRENT"; for (const k of ["decidedOn", "decidedAtUtc", "decisionSource", "rejectedTransitionId", "resolution"]) delete ov[k];
  for (const r of d.transitionRules) if (r.replacedFromUtc === "2026-12-03T03:49:00Z") { delete r.replacedFromUtc; delete r.replacedByRuleIds; }
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e22-a18-anchors-")), "pre-w5.json");
  fs.writeFileSync(p, JSON.stringify(d));
  return loadOwnerAnchors({filePath: p});
})();
const T = 600000, q = x => Math.round(x / 0.25) * 0.25;
const ms = iso => Date.parse(iso);
// 12/02 path (Z; AZ = Z - 7 h). Pivot = the 10m bar that starts at that time.
const PIVOTS = [
  ["2026-12-01T20:40:00Z", 7428.25], // Submicro W3 high (13:45 AZ) = W4 A start
  ["2026-12-01T21:40:00Z", 7403.00], // A inner a
  ["2026-12-01T23:30:00Z", 7420.00], // A inner b
  ["2026-12-02T07:10:00Z", 7380.50], // A low (00:10 AZ, owner)
  ["2026-12-02T09:00:00Z", 7423.75], // B inner a
  ["2026-12-02T10:30:00Z", 7405.00], // B inner b: the pullback after 7423.75 (never "C started")
  ["2026-12-02T13:30:00Z", 7438.25], // B high (06:30 AZ, owner)
  ["2026-12-02T14:40:00Z", 7393.00], // C inner a (07:40 AZ)
  ["2026-12-02T15:20:00Z", 7416.50],
  ["2026-12-02T15:40:00Z", 7406.50],
  ["2026-12-02T16:10:00Z", 7426.00],
  ["2026-12-02T16:30:00Z", 7416.00],
  ["2026-12-02T17:50:00Z", 7437.25], // C inner b (10:50 AZ), below B 7438.25
  ["2026-12-02T18:10:00Z", 7426.00],
];
// Later synthetic continuation: C inner c beyond inner a and past 1.0 x A, then a reversal.
const LATER = [["2026-12-02T19:40:00Z", 7383.00], ["2026-12-02T20:10:00Z", 7400.00], ["2026-12-02T20:30:00Z", 7392.00],
  ["2026-12-02T21:00:00Z", 7410.00], ["2026-12-02T21:20:00Z", 7401.00], ["2026-12-02T21:50:00Z", 7415.00]];
function tape(pivots) {
  const [t0, p0] = pivots[0];
  const out = [{time: ms(t0) / 1000, open: p0 - 1, high: p0, low: p0 - 1.5, close: p0 - 1}];
  for (let i = 1; i < pivots.length; i++) {
    const a = ms(pivots[i - 1][0]), p = pivots[i - 1][1], b = ms(pivots[i][0]), v = pivots[i][1], n = (b - a) / T;
    for (let j = 1; j <= n; j++) {
      const t = a + j * T;
      if (new Date(t).getUTCHours() === 22 && j !== n) continue; // daily halt
      const x0 = q(p + (v - p) * (j - 1) / n), x1 = j === n ? v : q(p + (v - p) * j / n);
      out.push({time: t / 1000, open: x0, high: Math.max(x0, x1), low: Math.min(x0, x1), close: x1});
    }
  }
  return out;
}
const TAPE = tape(PIVOTS), FULL = tape([...PIVOTS, ...LATER]);
// Live-shaped window: the last 120 closed 10m bars at t.
const win = (bars, t) => bars.filter(b => b.time * 1000 + T <= t).slice(-120);
const REPLAY = "2026-12-02T00:00:00Z"; // arm A18 for the 12/02 replay (live default: A18_INNER_LEGS_FROM_UTC)
const view = (t, bars = TAPE, from = REPLAY, storePath = null, cap = 120) => {
  const w = bars.filter(b => b.time * 1000 + T <= t).slice(-cap);
  const cw = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: 7420,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
  currentPrice: 7420, bars10m: w, evaluationTimeMs: t});
  return applyOwnerTransitionsV1({currentWavelength: cw, bars10m: w, evaluationTimeMs: t, ownerAnchors: LIVE, innerLegsFromUtc: from, storePath});
};
const J = x => JSON.parse(JSON.stringify(x));

test("rulebook values: C inner c 7392.00 / 7379.75 / 7364.00, big C 7390.50 / 7377.50 / 7361.00 / 7342.75, clusters within 3 pts", () => {
  const s = view(ms("2026-12-02T18:00:00Z")).ownerNov29LowerDegree.submicro;
  const C = s.legs.C;
  assert.equal(s.legs.activeLeg, "C");
  assert.deepEqual([C.inner.a.price, C.inner.a.timeAz, C.inner.a.confirmed, C.inner.a.length], [7393, "07:40", true, 45.25]);
  assert.deepEqual([C.inner.b.price, C.inner.b.timeAz, C.inner.b.confirmed], [7437.25, "10:50", false]);
  assert.equal(C.inner.c, null);
  assert.deepEqual(C.inner.cTargets.map(x => [x.label, x.price]), [["1.000", 7392], ["1.272", 7379.75], ["1.618", 7364]]);
  for (const x of C.inner.cTargets) assert.equal(x.price, q(7437.25 - 45.25 * x.ratio));
  assert.deepEqual(C.biggerTargets.map(x => x.price), [7390.5, 7377.5, 7361, 7342.75]);
  assert.deepEqual(C.inner.clusters.map(c => [c.innerC.price, c.bigger.price, c.distance]), [[7392, 7390.5, 1.5], [7379.75, 7377.5, 2.25], [7364, 7361, 3]]);
  assert.deepEqual([C.status, C.innerCountValid, C.vsA.cMinimum.price, C.vsA.cLengthSoFar, C.vsA.reached], [LEG_STATUS.DEVELOPING, true, 7390.5, 45.25, false]);
  // A and B are owner-marked; their inner a-b-c is read from the bars.
  assert.deepEqual([s.legs.A.status, s.legs.B.status], [LEG_STATUS.COMPLETE_OWNER_MARKED, LEG_STATUS.COMPLETE_OWNER_MARKED]);
  assert.deepEqual([s.legs.B.inner.a.price, s.legs.B.inner.b.price, s.legs.B.inner.c.price], [7423.75, 7405, 7438.25]);
  assert.equal(s.legs.A.coverage, "INCOMPLETE"); // the 120-bar window no longer holds the 12/01 W3 high: not read (fail closed)
  assert.deepEqual([s.noExecution, s.noPermissionCreated, s.legs.noPermissionCreated], [true, true, true]);
});

test("12/02 replay: no W4-complete proposal at the 10:50 inner b (the plain reversal test alone would have fired)", () => {
  for (let t = ms("2026-12-02T13:40:00Z"); t <= ms("2026-12-02T18:20:00Z"); t += T) {
    const v = view(t), s = v.ownerNov29LowerDegree.submicro, ce = v.ownerTransitions.correctionEndChecks.submicro;
    assert.equal(ce.status, "BLOCKED", new Date(t).toISOString());
    assert.equal(s.correctionEnd.status, "BLOCKED");
    assert.notEqual(s.legs.C.status, LEG_STATUS.COMPLETE_PENDING_OWNER);
    assert.ok(!v.ownerTransitions.transitions.some(x => /W4 END|W5 UP|W4_COMPLETE/i.test(JSON.stringify(x.alternate ?? {}))));
    assert.ok(!/W4 END PROPOSED/.test(JSON.stringify(s)));
  }
  const t = ms("2026-12-02T18:00:00Z"); // close of the 10:50 AZ bar
  const v = view(t), s = v.ownerNov29LowerDegree.submicro;
  assert.equal(s.correctionEnd.reversalTest.status, "MET"); // turn-up test met at 17:00Z: without A18 this read "W4 done at 7393"
  assert.deepEqual(s.correctionEnd.gate.reasons, ["C_INNER_PATTERN_INCOMPLETE", "C_SHORTER_THAN_1_0_A"]);
  assert.equal(s.correctionEnd.label, "SUBMICRO W4 COMPLETE NOT PROPOSED: C inner a-b-c not complete; C shorter than 1.0 x A");
  assert.deepEqual([s.transitionState, s.ownerCountStatus], ["CURRENT", "CURRENT"]);
});

test("12/02 replay: B's inner b (pullback after 7423.75) is never called C started", () => {
  for (let t = ms("2026-12-02T09:10:00Z"); t <= ms("2026-12-02T13:30:00Z"); t += T) {
    const s = view(t).ownerNov29LowerDegree.submicro, at = new Date(t).toISOString();
    assert.notEqual(s.legs.activeLeg, "C", at);
    assert.equal(s.legs.C.status, LEG_STATUS.NOT_STARTED, at);
    assert.ok(!/C (DOWN )?STARTED|C_LEG"/i.test(JSON.stringify(s.legs)), at);
    if (s.scenarios) { // A15 dual view (from 11:55Z): C targets wait for a B high; no C-leg decider
      assert.ok(["AWAITING_B_HIGH", "B_NOT_COMPLETE_INNER_PATTERN"].includes(s.scenarios.w4AbcBuilding.cTargets.status), at);
      assert.deepEqual(s.scenarios.w4AbcBuilding.cTargets.levels, [], at);
      assert.notEqual(s.scenarios.decider.status, "SCENARIO_1_C_LEG", at);
    }
  }
  // Before the owner's A low (11:55Z) the active leg is A; its inner a-b-c done -> A COMPLETE proposed (owner confirms).
  const pre = view(ms("2026-12-02T10:40:00Z")).ownerNov29LowerDegree.submicro.legs;
  assert.deepEqual([pre.activeLeg, pre.A.status, pre.A.inner.c.price], ["A", LEG_STATUS.COMPLETE_PENDING_OWNER, 7380.5]);
  assert.match(pre.A.completeProposal.label, /W4 LEG A COMPLETE PROPOSED 7380\.50/);
  // From the owner A low: B active, the pullback to 7405 is B's inner b.
  const b1 = view(ms("2026-12-02T12:00:00Z")).ownerNov29LowerDegree.submicro.legs;
  assert.deepEqual([b1.activeLeg, b1.B.status, b1.B.inner.a.price, b1.B.inner.b.price, b1.B.inner.b.confirmed], ["B", LEG_STATUS.INNER_C_IN_PROGRESS, 7423.75, 7405, true]);
  assert.deepEqual(b1.B.inner.cTargets.map(x => x.price), [7448.25, 7460, 7475]);
  assert.equal(b1.B.completeProposal, undefined);
  // Without A18 the A15 dual view read the 7423.75 swing as "B high" with C targets; with A18 they wait for B's inner c.
  const sc = view(ms("2026-12-02T12:00:00Z")).ownerNov29LowerDegree.submicro.scenarios.w4AbcBuilding;
  const old = view(ms("2026-12-02T12:00:00Z"), TAPE, "2099-01-01T00:00:00Z").ownerNov29LowerDegree.submicro.scenarios.w4AbcBuilding;
  assert.deepEqual([old.cTargets.status, old.bHigh.price], ["B_HIGH_CONFIRMED", 7423.75]);
  assert.deepEqual([sc.cTargets.status, sc.cTargets.levels, sc.bHigh.innerLegGate], ["B_NOT_COMPLETE_INNER_PATTERN", [], "B_INNER_PATTERN_INCOMPLETE"]);
  assert.equal(sc.cTargets.provisionalLevels.length, 4);
});

test("C's inner b above the B high = inner count invalid (gate stays blocked)", () => {
  const t = ms("2026-12-02T18:30:00Z");
  const bars = [...TAPE, {time: ms("2026-12-02T18:20:00Z") / 1000, open: 7427, high: 7439, low: 7426, close: 7432}];
  const s = view(t, bars).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.legs.C.innerCountValid, s.legs.C.innerCountInvalidReason, s.legs.C.innerCountInvalidAt.price], [false, "C_INNER_B_ABOVE_B_HIGH", 7439]);
  assert.equal(s.correctionEnd.status, "BLOCKED");
  assert.ok(s.correctionEnd.gate.reasons.includes("C_INNER_B_ABOVE_B_HIGH"));
});

test("gate opens only after C's inner c passes inner a, reaches 1.0 x A and reverses; then a proposal (owner confirms)", () => {
  const seen = [];
  for (let t = ms("2026-12-02T18:20:00Z"); t <= ms("2026-12-02T22:00:00Z"); t += T) {
    const s = view(t, FULL).ownerNov29LowerDegree.submicro;
    seen.push([new Date(t).toISOString().slice(11, 16), s.legs.C.status, s.correctionEnd.status]);
  }
  const first = st => seen.find(x => x[2] === st)?.[0] ?? null;
  assert.equal(first("PROPOSED_NEEDS_OWNER_CONFIRM"), "21:50"); // hold swing 7401.00 confirmed at 21:50Z
  assert.ok(seen.filter(x => x[0] < "21:50").every(x => x[2] !== "PROPOSED_NEEDS_OWNER_CONFIRM"));
  const s = view(ms("2026-12-02T21:50:00Z"), FULL).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.legs.C.status, s.legs.C.inner.c.price, s.legs.C.vsA.reached, s.correctionEnd.gate.allowed], [LEG_STATUS.COMPLETE_PENDING_OWNER, 7383, true, true]);
  assert.equal(s.correctionEnd.label, "SUBMICRO W4 END PROPOSED 7383.00 — W5 UP (needs owner confirm)");
  assert.equal(s.transitionState, "CURRENT"); // a proposal on the card only: never auto-confirmed, no count change
  // Point in time: an earlier view never sees later bars.
  for (const iso of ["2026-12-02T18:00:00Z", "2026-12-02T20:00:00Z", "2026-12-02T21:40:00Z"])
    assert.deepEqual(J(view(ms(iso), FULL)), J(view(ms(iso), FULL.filter(b => b.time * 1000 + T <= ms(iso)))), iso);
});

test("point in time: before the A18 arming time the snapshot is byte-identical (no legs, no correctionEndChecks)", () => {
  assert.equal(A18_INNER_LEGS_FROM_UTC, "2026-12-03T00:00:00Z");
  for (const iso of ["2026-12-02T12:00:00Z", "2026-12-02T18:00:00Z", "2026-12-02T23:59:59Z"]) {
    const t = ms(iso), live = view(t, TAPE, A18_INNER_LEGS_FROM_UTC), never = view(t, TAPE, "2099-01-01T00:00:00Z");
    assert.deepEqual(J(live), J(never), iso);
    assert.equal(live.ownerTransitions.correctionEndChecks, undefined);
    assert.equal(live.ownerNov29LowerDegree.submicro.legs, undefined);
  }
  // From the arming time the live default publishes the legs.
  const after = view(ms("2026-12-03T00:00:00Z"), TAPE, A18_INNER_LEGS_FROM_UTC).ownerNov29LowerDegree.submicro;
  assert.equal(after.legs.activeLeg, "C");
});

test("generic: mirrored (up) correction gives mirrored legs; W2 card context; no context for a W3 card", () => {
  const M = 15000, mir = PIVOTS.map(([t, p]) => [t, M - p]);
  const ctx = dir => ({degree: "test", wave: "W2", direction: dir, parentLength: 204.75, bigger: {A: [], B: [], C: []},
    aStart: {price: dir === "DOWN" ? 7428.25 : M - 7428.25, ms: ms("2026-12-01T20:45:00Z")},
    aEnd: {price: dir === "DOWN" ? 7380.5 : M - 7380.5, ms: ms("2026-12-02T07:10:00Z")},
    bEnd: {price: dir === "DOWN" ? 7438.25 : M - 7438.25, ms: ms("2026-12-02T13:30:00Z")}});
  const t = ms("2026-12-02T18:00:00Z");
  const dn = buildCorrectionInnerLegsV1({context: ctx("DOWN"), bars10m: TAPE, evaluationTimeMs: t});
  const up = buildCorrectionInnerLegsV1({context: ctx("UP"), bars10m: tape(mir), evaluationTimeMs: t});
  assert.deepEqual(up.C.inner.cTargets.map(x => x.price), dn.C.inner.cTargets.map(x => M - x.price));
  assert.deepEqual([up.C.inner.a.price, up.C.inner.b.price, up.C.status], [M - 7393, M - 7437.25, dn.C.status]);
  assert.deepEqual(up.C.biggerTargets.map(x => x.price), [M - 7390.5, M - 7377.5, M - 7361, M - 7342.75]);
  assert.equal(correctionEndGateV1(up).allowed, false);
  const w2 = correctionContextFromCardV1({degree: "micro", stage: "W2_DOWN_DEVELOPING_NOT_COMPLETE", direction: "DOWN",
    w1: {high: {price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50"}, length: 335.25}, levels: [{label: "0.382", price: 7212.5}]});
  assert.deepEqual([w2.wave, w2.aStart.price, w2.aEnd, w2.bigger.A[0].price], ["W2", 7340.5, null, 7212.5]);
  assert.equal(correctionContextFromCardV1({stage: "W3_UP_DEVELOPING", direction: "UP"}), null);
  // A leg without bars covering its start is not read (fail closed) and blocks the gate.
  const L = analyzeLegInnerV1({leg: "C", dir: -1, start: {price: 7438.25, ms: ms("2026-12-02T13:30:00Z")}, bars: closedTenMinuteBars(TAPE.slice(-5), t), minSwing: 11.25});
  assert.deepEqual([L.coverage, L.inner], ["INCOMPLETE", null]);
});

test("outputs: wave-read-inputs carries legs + correctionEnd; Engine 6 permission byte-identical", () => {
  const t = ms("2026-12-02T18:00:00Z");
  const a = view(t), b = view(t, TAPE, "2099-01-01T00:00:00Z");
  const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: []}},
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: a}}}};
  const r = buildWaveReadInputsResponse(extractWaveReadState({snapshot, ownerAnchors: LIVE}), {nowMs: t + 60000, since: "2026-11-20T00:00:00Z"});
  const f = r.fibLevels.submicro;
  assert.deepEqual([f.legs.activeLeg, f.legs.C.inner.a.price, f.legs.C.inner.b.price, f.correctionEnd.status], ["C", 7393, 7437.25, "BLOCKED"]);
  assert.deepEqual(f.legs.C.inner.cTargets.map(x => x.price), [7392, 7379.75, 7364]);
  assert.equal(f.legs.C.inner.clusters.length, 3);
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  assert.deepEqual(buildEngine6AdvisoryContext({snapshot: snap(a)}), buildEngine6AdvisoryContext({snapshot: snap(b)}));
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: a, snapshot: snap(a)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: a, snapshot: snap(a)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: b, snapshot: snap(b)}, setup}));
});

// Sentinel F1: the 120-bar window slides past the C start (12/02 13:30Z) around 12/03 10:40Z, before RTH.
// Inner pivots persist as point-in-time checkpoints (closed bars only) next to the transition store.
const CHOP = [];
for (let t = ms("2026-12-02T22:10:00Z"), i = 0; t <= ms("2026-12-03T18:30:00Z"); t += 2 * T, i++) CHOP.push([new Date(t).toISOString(), i % 2 ? 7415 : 7409]);
const LONG = tape([...PIVOTS, ...LATER, ...CHOP]);
const tmpStore = name => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e22-a18-")), name, "transitions.json");
const liveRuns = (storePath, until) => { for (let t = ms("2026-12-02T13:40:00Z"); t <= until; t += 3 * T) view(t, LONG, REPLAY, storePath); };
const strip = L => { const {coverage, ...rest} = J(L); return rest; };

test("F1: after the window slides past the C start, inner a/b/c, targets and the gate carry over from the store", () => {
  const sp = tmpStore("live"), T1 = ms("2026-12-03T13:00:00Z");
  liveRuns(sp, ms("2026-12-03T14:00:00Z"));
  const legsFile = sp.replace(/\.json$/, "") + "-inner-legs.json";
  const doc = JSON.parse(fs.readFileSync(legsFile, "utf8"));
  assert.equal(doc.schema, "engine22.innerLegsStore.v1");
  for (const [k, v] of Object.entries(doc.legs)) if (Array.isArray(v)) for (const c of v) assert.ok(c.barMs + T <= ms("2026-12-03T14:00:00Z"), k);
  const w = LONG.filter(b => b.time * 1000 + T <= T1).slice(-120);
  assert.ok(w[0].time * 1000 > ms("2026-12-02T13:30:00Z")); // the window no longer holds the C start
  const s = view(T1, LONG, REPLAY, sp).ownerNov29LowerDegree.submicro;
  const all = view(T1, LONG, REPLAY, null, 100000).ownerNov29LowerDegree.submicro; // every bar since 12/01: reference
  assert.equal(s.legs.C.coverage, "STORE_RESUMED");
  assert.equal(all.legs.C.coverage, "FULL");
  assert.deepEqual(strip(s.legs.C), strip(all.legs.C));
  assert.deepEqual([s.legs.C.inner.a.price, s.legs.C.inner.b.price, s.legs.C.inner.c.price, s.legs.C.status], [7393, 7437.25, 7383, LEG_STATUS.COMPLETE_PENDING_OWNER]);
  assert.deepEqual(s.legs.C.inner.cTargets.map(x => x.price), [7392, 7379.75, 7364]);
  assert.equal(s.correctionEnd.status, "PROPOSED_NEEDS_OWNER_CONFIRM");
  assert.equal(s.correctionEnd.label, all.correctionEnd.label);
  // Later, the C low 7383.00 (19:40Z) has left the window too: the stored MET test carries the proposal.
  liveRuns(sp, ms("2026-12-03T18:00:00Z"));
  const s2 = view(ms("2026-12-03T18:00:00Z"), LONG, REPLAY, sp).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s2.legs.C.coverage, s2.legs.C.inner.c.price, s2.correctionEnd.status, s2.correctionEnd.reversalTest.fromStore], ["STORE_RESUMED", 7383, "PROPOSED_NEEDS_OWNER_CONFIRM", true]);
  // B and A are owner-ended: they resume from their final checkpoints.
  assert.deepEqual([s2.legs.B.coverage, s2.legs.B.inner.b.price], ["STORE_RESUMED", 7405]);
  // Without the store: not read (fail closed), gate blocked.
  const bare = view(T1, LONG, REPLAY).ownerNov29LowerDegree.submicro;
  assert.deepEqual([bare.legs.C.coverage, bare.legs.C.inner, bare.correctionEnd.status], ["INCOMPLETE", null, "BLOCKED"]);
});

test("F1 point in time: a later store never changes an earlier view; covered views ignore the store", () => {
  const late = tmpStore("late"), early = tmpStore("early"), T1 = ms("2026-12-03T11:30:00Z");
  liveRuns(late, ms("2026-12-03T15:00:00Z"));
  liveRuns(early, T1 - 3 * T);
  const a = view(T1, LONG, REPLAY, late).ownerNov29LowerDegree.submicro, b = view(T1, LONG, REPLAY, early).ownerNov29LowerDegree.submicro;
  assert.equal(a.legs.C.coverage, "STORE_RESUMED");
  assert.deepEqual(J(a.correctionEnd), J(b.correctionEnd));
  // While the window still holds the C start, the store changes nothing (earlier slices byte-identical).
  for (const iso of ["2026-12-02T18:00:00Z", "2026-12-02T21:50:00Z", "2026-12-03T09:00:00Z"]) {
    const t = ms(iso);
    assert.deepEqual(J(view(t, LONG, REPLAY, late).ownerNov29LowerDegree.submicro.legs.C), J(view(t, LONG).ownerNov29LowerDegree.submicro.legs.C), iso);
  }
  // A store from earlier runs cannot show a pivot before its confirm time: inner b 7437.25 is confirmed at the
  // close of the bar that reversed it, never earlier.
  const cb = view(ms("2026-12-03T12:00:00Z"), LONG, REPLAY, late).ownerNov29LowerDegree.submicro.legs.C.inner.b;
  assert.ok(Date.parse(cb.confirmedAtUtc) > ms("2026-12-02T17:50:00Z"));
});

test("label follows direction: a mirrored (up) W4 proposes W5 DOWN", async () => {
  const {evaluateCorrectionEndV1} = await import("../logic/engine22/legs/buildCorrectionInnerLegsV1.js");
  const M = 15000, mir = [...PIVOTS, ...LATER].map(([t, p]) => [t, M - p]);
  const card = {degree: "submicro", stage: "W4_DOWN_DEVELOPING", direction: "UP", w3High: {price: M - 7428.25, dateAz: "2026-12-01", timeAz: "13:45"},
    w3: {length: 204.75}, w4FirstLow: {price: M - 7380.5, dateAz: "2026-12-02", timeAz: "00:10"}, w4BHigh: {price: M - 7438.25, dateAz: "2026-12-02", timeAz: "06:30"}, levels: []};
  const r = evaluateCorrectionEndV1({card, bars10m: tape(mir), evaluationTimeMs: ms("2026-12-02T21:50:00Z")});
  assert.equal(r.correctionEnd.label, `SUBMICRO W4 END PROPOSED ${(M - 7383).toFixed(2)} — W5 DOWN (needs owner confirm)`);
});
