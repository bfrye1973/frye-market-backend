// Engine 22 Recorder: ES contract roll ESZ6 -> ESH7 (Dec 11-18 2026). Synthetic bars only.
// 1) sourceContract on every anchor, validated fail-closed; contractRoll OFF until the owner approves.
// 2) Display translation of current-degree (Micro/Submicro) levels, labelled; historical degrees untouched.
// 3) Before the switch the output is byte-identical; after it the cards carry the roll block, prices kept.
// 4) Touches and kill rules never compare ESZ6 levels with ESH7 bars: CONTRACT_MISMATCH, nothing fires.
// 5) wave-read-inputs carries the bar and anchor contracts.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {loadOwnerAnchors, validateOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {loadPreRecount} from "./fixtures/engine22PreRecount20261203.js";
import {
  normalizeEsContract, resolveBarContractV1, ownerLayerContractV1, contractGuardV1, ownerLayerInputsV1, markContractGuardV1,
  applyContractRollDisplayV1, validateContractRoll, translationLabel, FALLBACK_CONTRACT_ROLL, CONTRACT_MISMATCH,
  OWNER_CHART_NUMBERS,
} from "../logic/engine22/roll/contractRollV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {extractWaveReadState} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {anchorToRow} from "../scripts/engine22SheetRowsFromAnchors.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-roll-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, JSON.stringify(doc)); return p; };
const clone = x => JSON.parse(JSON.stringify(x));
// Owner degree recount 12/03 22:44Z: this file tests the earlier count, so it runs on the anchor file as it stood before the
// recount (fixture helper; the recount itself: engine22DegreeRecount20261203.test.js).
const PRE_DEGREE_RECOUNT = loadPreRecount(loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE);
const load = doc => loadOwnerAnchors({filePath: writeTmp(`a${Math.random().toString(36).slice(2)}.json`, doc)});
// Owner approved the roll on 2026-12-13 (+63.75; tests 'roll 12/13' at the end of this file). This file tests the roll layer as
// built (pending approval), so its baseline is the file with the roll block as it stood before that approval.
const REAL_ROLL = clone(PRE_DEGREE_RECOUNT.doc.contractRoll);
const fileDoc = clone(PRE_DEGREE_RECOUNT.doc);
Object.assign(fileDoc.contractRoll, {displaySwitchStatus: "PENDING_OWNER", barFeedSwitchUtc: null, coefficient: null, coefficientStatus: "PENDING_OWNER",
  coefficientSource: null, coefficientApprovedOn: null, translationEnabled: false});
delete fileDoc.contractRoll.ownerApproval;
// Owner 12/15 (no translation, owner chart numbers): this baseline tests the roll layer as built, without that switch.
delete fileDoc.contractRoll.ownerChartNumbers; delete fileDoc.contractRoll.ownerChartNumbersNote;
// Owner 12/14 11:09 AZ added "minute" to the display translation; this baseline keeps the roll as built (3 degrees).
fileDoc.contractRoll.translateDegrees = ["micro", "submicro", "subminute"];
delete fileDoc.contractRoll.translateDegreesNote;
const LIVE = load(fileDoc);
// Owner-approved variant (synthetic coefficient; the real one is an open owner decision).
const approvedDoc = (coefficient = 61.25) => {
  const d = clone(fileDoc);
  Object.assign(d.contractRoll, {coefficient, coefficientStatus: "OWNER_APPROVED", coefficientSource: "SYNTHETIC_TEST_SPREAD",
    coefficientApprovedOn: "2026-12-10", displaySwitchStatus: "OWNER_APPROVED", translationEnabled: true});
  return d;
};
const APPROVED = load(approvedDoc());
// The flat-invalid kill rule and the W4 card shape (tests below) are the Submicro count before the owner W4 low
// 7375.50 (W5 UP, from 2026-12-03T03:49Z). Those tests read the file without that anchor (as at this PR's merge).
const preW5 = d => {
  d.anchors = d.anchors.filter(a => a.cardRole !== "submicro.w4.low");
  d.transitionRules = d.transitionRules.filter(r => !r.id.startsWith("submicro-w5-"));
  const ov = d.transitionRules.find(r => r.id === "submicro-w4-overlap-20261202");
  ov.state = "CURRENT"; for (const k of ["decidedOn", "decidedAtUtc", "decisionSource", "rejectedTransitionId", "resolution"]) delete ov[k];
  return d;
};
const PRE_W5 = load(preW5(clone(fileDoc)));
const APPROVED_PRE_W5 = load(preW5(approvedDoc()));

const ms = iso => Date.parse(iso);
const BEFORE = ms("2026-12-02T20:00:00Z");          // today, ESZ6 everywhere
const PRE_SWITCH = ms("2026-12-13T22:50:00Z");      // 10 min before the proposed display switch
const SWITCH = ms(fileDoc.contractRoll.displaySwitchUtc); // Sun 2026-12-13 17:00 CT
const AFTER_SWITCH = ms("2026-12-14T15:00:00Z");    // display switched, feed still ESZ6 unless overridden
const FEED_ROLLED = ms("2026-12-18T15:00:00Z");     // ESZ6 last trade passed: feed bars are ESH7
const SPREAD = 62; // synthetic ESH7 - ESZ6 (bars only; not an owner value)
const NO_ENV = {};
// 10m bars ending before t (closed). ESZ6 closes around 7420; ESH7 bars are the same market + SPREAD.
const bars10m = (t, n, close, {low = close - 2, high = close + 2} = {}) =>
  Array.from({length: n}, (_, i) => ({time: (t - (n - i + 1) * 600000) / 1000, open: close, high, low, close}));
const cw = (t, anchors = LIVE, price = 7420) => ({symbol: "ES", degrees: {}, currentPrice: price,
  ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors})});
// The owner layers exactly as buildEngine22WaveStrategy runs them (guard -> touches -> kill rules -> marks -> display).
function pipeline(t, {bars, price, anchors = LIVE, env = NO_ENV, nowMs = t + 15 * 3600000, prev = null} = {}) {
  const guard = contractGuardV1({ownerAnchors: anchors, evaluationTimeMs: t, nowMs, env});
  const inp = ownerLayerInputsV1({guard, barsByTf: {"10m": bars}, currentPrice: price, previousOwnerWavelength: prev});
  let w = applyOwnerPriceTouchesV1({currentWavelength: cw(t, anchors, price), previousWavelength: inp.previousOwnerWavelength,
    currentPrice: inp.currentPrice, bars10m: inp.bars10m, bars1d: inp.bars1d, evaluationTimeMs: t});
  w = applyOwnerTransitionsV1({currentWavelength: w, bars10m: inp.bars10m, bars5m: inp.bars5m, evaluationTimeMs: t, ownerAnchors: anchors});
  w = markContractGuardV1(w, guard);
  return {guard, w: applyContractRollDisplayV1({currentWavelength: w, ownerAnchors: anchors, evaluationTimeMs: t, guard, nowMs, env})};
}
// The pre-PR wiring (raw snapshot inputs, no guard).
function legacy(t, {bars, price, anchors = LIVE}) {
  const w = applyOwnerPriceTouchesV1({currentWavelength: cw(t, anchors, price), previousWavelength: null, currentPrice: price, bars10m: bars, bars1d: [], evaluationTimeMs: t});
  return applyOwnerTransitionsV1({currentWavelength: w, bars10m: bars, bars5m: [], evaluationTimeMs: t, ownerAnchors: anchors});
}
const walk = (x, f, p = "") => { f(x, p); if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) walk(v, f, `${p}.${k}`); };
const countKey = (x, key) => { let n = 0; walk(x, v => { if (v && typeof v === "object" && !Array.isArray(v) && key in v) n++; }); return n; };
const stripRoll = x => JSON.parse(JSON.stringify(x, (k, v) => (["displayPrice", "displayContract", "contractRoll", "contractGuard"].includes(k) ? undefined : v)));

test("1. every anchor carries sourceContract ESZ6; roll config OFF; fallback carries the same", () => {
  assert.equal(LIVE.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(LIVE.errors, []);
  assert.ok(fileDoc.anchors.length >= 20);
  for (const a of fileDoc.anchors) assert.equal(a.sourceContract, "ESZ6", a.id);
  const r = LIVE.contractRoll;
  assert.deepEqual([r.fromContract, r.toContract, r.displaySwitchUtc, r.fromContractLastTradeUtc], ["ESZ6", "ESH7", "2026-12-13T23:00:00Z", "2026-12-18T14:30:00Z"]);
  assert.deepEqual([r.coefficient, r.coefficientStatus, r.displaySwitchStatus, r.translationEnabled], [null, "PENDING_OWNER", "PENDING_OWNER", false]);
  assert.deepEqual(r.translateDegrees, ["micro", "submicro", "subminute"]);
  assert.ok(Object.values(LIVE.contractsAt(FEED_ROLLED)).every(c => c === "ESZ6"));
  assert.equal(LIVE.contractsAt(BEFORE)["submicro.w4.b.high"], "ESZ6");
  // Fallback: same roll config (byte-equal keys/values), every built-in anchor ESZ6.
  const fb = loadOwnerAnchors({filePath: path.join(tmp, "missing.json")});
  assert.equal(fb.source, ANCHOR_SOURCE_FALLBACK);
  for (const k of Object.keys(FALLBACK_CONTRACT_ROLL)) assert.deepEqual(fileDoc.contractRoll[k], FALLBACK_CONTRACT_ROLL[k], k);
  assert.deepEqual(fb.contractRoll, FALLBACK_CONTRACT_ROLL);
  assert.ok(Object.values(fb.contractsAt(BEFORE)).every(c => c === "ESZ6"));
  // Sheet History rows name the contract (column F); compared columns A-E are unchanged.
  const row = anchorToRow(fileDoc.anchors.find(a => a.id === "submicro-w4-b-high"));
  assert.match(row.values[5], /^UNVERIFIED \/ OWNER_APPROVED · Contract ESZ6 · /);
  assert.equal(row.values[4], 7438.25);
});

test("1b. fail closed: missing / non-canonical / foreign sourceContract and bad roll configs fall back", () => {
  const bad = (mut, code) => {
    const d = clone(fileDoc); mut(d);
    const l = load(d);
    assert.equal(l.source, ANCHOR_SOURCE_FALLBACK, code);
    assert.ok(l.errors.some(e => e.includes(code)), `${code}: ${l.errors.join(",")}`);
  };
  bad(d => { delete d.anchors[3].sourceContract; }, "SOURCE_CONTRACT_INVALID");
  bad(d => { d.anchors[3].sourceContract = "ESZ26"; }, "SOURCE_CONTRACT_INVALID"); // canonical form only
  bad(d => { d.anchors[3].sourceContract = "NQZ6"; }, "SOURCE_CONTRACT_INVALID");
  bad(d => { d.anchors[3].sourceContract = "MESZ6"; }, "SOURCE_CONTRACT_INVALID"); // anchors use the ES code only
  bad(d => { d.anchors.at(-1).sourceContract = ""; }, "SOURCE_CONTRACT_INVALID");
  bad(d => { delete d.contractRoll; }, "CONTRACT_ROLL_MISSING");
  bad(d => { d.contractRoll.translationEnabled = true; }, "CONTRACT_ROLL_TRANSLATION_ENABLED_WITHOUT_OWNER_APPROVAL");
  bad(d => { d.contractRoll.coefficient = 61.1; }, "CONTRACT_ROLL_COEFFICIENT_INVALID");
  bad(d => { d.contractRoll.coefficient = 400; }, "CONTRACT_ROLL_COEFFICIENT_INVALID");
  bad(d => { Object.assign(d.contractRoll, {coefficient: 60, coefficientStatus: "OWNER_APPROVED"}); }, "CONTRACT_ROLL_COEFFICIENT_APPROVAL_INCOMPLETE");
  bad(d => { d.contractRoll.toContract = "ESZ6"; }, "CONTRACT_ROLL_SAME_CONTRACT");
  bad(d => { d.contractRoll.displaySwitchUtc = "2026-12-19T00:00:00Z"; }, "CONTRACT_ROLL_DISPLAY_SWITCH_AFTER_LAST_TRADE");
  bad(d => { d.contractRoll.translateDegrees = ["micro", "primary"]; }, "CONTRACT_ROLL_DEGREES_INVALID");
  // The approved synthetic doc is valid.
  assert.equal(APPROVED.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(validateContractRoll(approvedDoc().contractRoll), []);
  assert.deepEqual(validateOwnerAnchors(approvedDoc()).errors, []);
});

test("normalizeEsContract and the bar-feed contract (schedule, recorded switch, live env override, Replay)", () => {
  assert.deepEqual(["ESZ6", "ESZ26", "/esz26", "ESH27", "ESH7:CME", "ESF7", "NQZ6", "ESZ16", "ESZ126", "MNQZ6", "", null].map(normalizeEsContract),
    ["ESZ6", "ESZ6", "ESZ6", "ESH7", "ESH7", null, null, null, null, null, null, null]);
  // Micro E-mini codes map to the same ES month (same index, same price levels): Sentinel #529.
  assert.deepEqual(["MESZ6", "MESZ26", "MESH7", "MESH27", "/mesz26", "MESZ16"].map(normalizeEsContract), ["ESZ6", "ESZ6", "ESH7", "ESH7", "ESZ6", null]);
  const r = FALLBACK_CONTRACT_ROLL;
  const at = (t, extra = {}) => resolveBarContractV1({roll: r, evaluationTimeMs: t, nowMs: t + 3600000 * 24, env: NO_ENV, ...extra});
  assert.equal(at(BEFORE).contract, "ESZ6");
  assert.equal(at(AFTER_SWITCH).contract, "ESZ6"); // nearest settlement keeps ESZ6 until it expires
  assert.equal(at(ms("2026-12-18T14:29:59Z")).contract, "ESZ6");
  assert.equal(at(ms("2026-12-18T14:30:00Z")).contract, "ESH7");
  assert.equal(at(FEED_ROLLED).basis, "FEED_SCHEDULE_INFERRED");
  // Recorded feed switch (owner set the override at the display switch): Replay follows it.
  const rec = {...r, barFeedSwitchUtc: "2026-12-13T23:00:00Z"};
  assert.equal(resolveBarContractV1({roll: rec, evaluationTimeMs: PRE_SWITCH, nowMs: 0, env: NO_ENV}).contract, "ESZ6");
  assert.equal(resolveBarContractV1({roll: rec, evaluationTimeMs: SWITCH, nowMs: 0, env: NO_ENV}).contract, "ESH7");
  // Live: the env override the feed itself reads wins; Replay (not live) never reads today's env.
  const live = resolveBarContractV1({roll: r, evaluationTimeMs: AFTER_SWITCH, nowMs: AFTER_SWITCH + 60000, env: {ES_CONTRACT_OVERRIDE: "ESH27"}});
  assert.deepEqual([live.contract, live.basis, live.scheduleDisagrees], ["ESH7", "FEED_ENV_OVERRIDE", true]);
  assert.equal(resolveBarContractV1({roll: r, evaluationTimeMs: AFTER_SWITCH, nowMs: FEED_ROLLED, env: {ES_CONTRACT_OVERRIDE: "ESH7"}}).contract, "ESZ6");
  assert.equal(resolveBarContractV1({roll: r, evaluationTimeMs: BEFORE, nowMs: BEFORE, env: {FUTURES_ES_CONTRACT_OVERRIDE: "ESZ26"}}).contract, "ESZ6");
  // A MES override (Render) reads as the same ES month: live touches/kill rules keep running before the roll.
  for (const [code, want] of [["MESZ6", "ESZ6"], ["MESZ26", "ESZ6"], ["MESH7", "ESH7"]]) {
    const o = resolveBarContractV1({roll: r, evaluationTimeMs: BEFORE, nowMs: BEFORE, env: {ES_CONTRACT_OVERRIDE: code}});
    assert.deepEqual([o.contract, o.basis], [want, "FEED_ENV_OVERRIDE"], code);
    const g = contractGuardV1({ownerAnchors: LIVE, evaluationTimeMs: BEFORE, nowMs: BEFORE, env: {ES_CONTRACT_OVERRIDE: code}});
    assert.equal(g.status, want === "ESZ6" ? "OK" : CONTRACT_MISMATCH, code);
  }
  const junk = resolveBarContractV1({roll: r, evaluationTimeMs: BEFORE, nowMs: BEFORE, env: {ES_CONTRACT_OVERRIDE: "ESZ16"}});
  assert.deepEqual([junk.contract, junk.basis], [null, "FEED_ENV_OVERRIDE_UNRECOGNISED"]);
});

test("guard: OK while bars and owner levels share a contract; CONTRACT_MISMATCH otherwise (incl. mixed levels)", () => {
  const g = (t, extra = {}) => contractGuardV1({ownerAnchors: LIVE, evaluationTimeMs: t, nowMs: t + 86400000, env: NO_ENV, ...extra});
  assert.equal(g(BEFORE).status, "OK");
  assert.equal(g(AFTER_SWITCH).status, "OK"); // feed still ESZ6
  const after = g(FEED_ROLLED);
  assert.deepEqual([after.status, after.barContract, after.anchorContract, after.touches, after.killRules], [CONTRACT_MISMATCH, "ESH7", "ESZ6", "PAUSED", "PAUSED"]);
  assert.match(after.label, /owner levels ESZ6, bars ESH7/);
  const early = g(PRE_SWITCH, {nowMs: PRE_SWITCH, env: {ES_CONTRACT_OVERRIDE: "ESH7"}}); // owner rolls the feed early
  assert.equal(early.status, CONTRACT_MISMATCH);
  // One current-degree anchor re-read on ESH7 while the rest stay ESZ6: mixed -> mismatch on either feed.
  const d = clone(fileDoc); d.anchors.find(a => a.id === "submicro-w4-b-high").sourceContract = "ESH7";
  const mixed = load(d);
  assert.equal(ownerLayerContractV1({ownerAnchors: mixed, evaluationTimeMs: BEFORE}).status, "MIXED_OR_INVALID");
  assert.equal(contractGuardV1({ownerAnchors: mixed, evaluationTimeMs: BEFORE, nowMs: 0, env: NO_ENV}).status, CONTRACT_MISMATCH);
  // A CURRENT kill rule re-registered in ESH7 prices is part of the owner layer too.
  const d2 = clone(fileDoc); d2.transitionRules.find(x => x.state === "CURRENT").sourceContract = "ESH7";
  assert.equal(contractGuardV1({ownerAnchors: load(d2), evaluationTimeMs: BEFORE, nowMs: 0, env: NO_ENV}).status, CONTRACT_MISMATCH);
  // Every level of the owner layer re-registered in ESH7: OK against ESH7 bars, mismatch against ESZ6 bars.
  const d3 = clone(fileDoc); for (const a of d3.anchors) a.sourceContract = "ESH7"; for (const x of d3.transitionRules) x.sourceContract = "ESH7";
  const h7 = load(d3);
  assert.equal(contractGuardV1({ownerAnchors: h7, evaluationTimeMs: FEED_ROLLED, nowMs: 0, env: NO_ENV}).status, "OK");
  assert.equal(contractGuardV1({ownerAnchors: h7, evaluationTimeMs: BEFORE, nowMs: 0, env: NO_ENV}).status, CONTRACT_MISMATCH);
  // Inputs: same references when OK; nothing to compare on a mismatch.
  const bars = bars10m(BEFORE, 3, 7420), prev = {currentPrice: 7419, x: 1};
  const ok = ownerLayerInputsV1({guard: {status: "OK"}, barsByTf: {"10m": bars, "1D": bars}, currentPrice: 7420, previousOwnerWavelength: prev});
  assert.ok(ok.bars10m === bars && ok.bars1d === bars && ok.previousOwnerWavelength === prev && ok.currentPrice === 7420);
  const no = ownerLayerInputsV1({guard: after, barsByTf: {"10m": bars, "5m": bars}, currentPrice: 7480, previousOwnerWavelength: prev});
  assert.deepEqual([no.bars10m, no.bars5m, no.bars1d, no.currentPrice, no.previousOwnerWavelength], [[], [], [], null, {currentPrice: null, x: 1}]);
  assert.equal(prev.currentPrice, 7419); // input never mutated
});

test("kill rule across the switch: ESH7 bars never fire the ESZ6 7457.75 flat-invalid rule (CONTRACT_MISMATCH)", () => {
  // ESZ6 market ~7410 (below the 7457.75 kill level). After the feed rolls, the same market prints ~7472 on ESH7.
  const t = FEED_ROLLED;
  const esh7 = bars10m(t, 12, 7410 + SPREAD);
  // Control: the pre-PR wiring compares ESH7 closes with the ESZ6 level and fires a false kill.
  const raw = legacy(t, {bars: esh7, price: 7410 + SPREAD, anchors: PRE_W5});
  assert.equal(raw.ownerNov29LowerDegree.submicro.transitionState, "PROPOSED_PENDING_OWNER");
  // Guarded: no comparison, the count stays CURRENT, flagged CONTRACT_MISMATCH.
  const {guard, w} = pipeline(t, {bars: esh7, price: 7410 + SPREAD, anchors: PRE_W5});
  assert.equal(guard.status, CONTRACT_MISMATCH);
  const s = w.ownerNov29LowerDegree.submicro;
  assert.equal(s.transitionState, "CURRENT");
  assert.deepEqual(w.ownerTransitions.transitions, []);
  assert.equal(s.contractGuard.status, CONTRACT_MISMATCH);
  assert.equal(w.ownerTransitions.contractGuard.status, CONTRACT_MISMATCH);
  assert.equal(w.ownerContractGuard.barContract, "ESH7");
  // Same rule on ESZ6 bars before the roll still fires (the guard only blocks cross-contract comparisons).
  const breakEsz6 = bars10m(AFTER_SWITCH, 3, 7460);
  const fired = pipeline(AFTER_SWITCH, {bars: breakEsz6, price: 7460, anchors: PRE_W5});
  assert.equal(fired.guard.status, "OK");
  assert.equal(fired.w.ownerNov29LowerDegree.submicro.transitionState, "PROPOSED_PENDING_OWNER");
  assert.deepEqual(stripRoll(fired.w.ownerTransitions), stripRoll(legacy(AFTER_SWITCH, {bars: breakEsz6, price: 7460, anchors: PRE_W5}).ownerTransitions));
  // The reverse: ESH7 owner levels with ESZ6 bars are never compared either.
  const d3 = preW5(clone(fileDoc)); for (const a of d3.anchors) a.sourceContract = "ESH7"; for (const x of d3.transitionRules) x.sourceContract = "ESH7";
  const rev = pipeline(AFTER_SWITCH, {bars: breakEsz6, price: 7460, anchors: load(d3)});
  assert.equal(rev.guard.status, CONTRACT_MISMATCH);
  assert.equal(rev.w.ownerNov29LowerDegree.submicro.transitionState, "CURRENT");
});

test("touches across the switch: ESH7 bars/quote never mark ESZ6 Fib levels TOUCHED", () => {
  const t = FEED_ROLLED;
  // ESH7 market dips to 7385 (= ESZ6 ~7323): on ESZ6 levels this would touch the whole C-down ladder.
  const esh7 = bars10m(t, 12, 7400, {low: 7385, high: 7405});
  const touched = x => { let n = 0; walk(x, v => { if (v?.status === "TOUCHED") n++; }); return n; };
  const raw = legacy(t, {bars: esh7, price: 7390});
  const {w} = pipeline(t, {bars: esh7, price: 7390});
  const none = pipeline(t, {bars: [], price: null});
  assert.ok(touched(raw.ownerNov29LowerDegree) > touched(w.ownerNov29LowerDegree), "control: raw ESH7 bars would mark ESZ6 levels");
  assert.equal(touched(w.ownerNov29LowerDegree), touched(none.w.ownerNov29LowerDegree)); // same as no observations at all
  // A previous snapshot's ESH7 quote is dropped too (not used as a range end).
  const withPrev = pipeline(t, {bars: esh7, price: 7390, prev: {currentPrice: 7380, ownerNov29LowerDegree: null, degrees: {}}});
  assert.equal(touched(withPrev.w.ownerNov29LowerDegree), touched(none.w.ownerNov29LowerDegree));
});

test("before the switch: byte-identical to the pre-PR wiring (cards, touches, kill rules)", () => {
  for (const t of [BEFORE, ms("2026-12-10T16:00:00Z"), PRE_SWITCH]) {
    for (const bars of [bars10m(t, 12, 7410), bars10m(t, 6, 7395, {low: 7330, high: 7400}), bars10m(t, 4, 7460)]) {
      const price = bars.at(-1).close;
      const {guard, w} = pipeline(t, {bars, price, nowMs: t + 60000, env: {ES_CONTRACT_OVERRIDE: "ESZ26"}});
      assert.equal(guard.status, "OK", new Date(t).toISOString());
      assert.equal(JSON.stringify(w), JSON.stringify(legacy(t, {bars, price})), new Date(t).toISOString());
      assert.equal(countKey(w, "contractRoll") + countKey(w, "contractGuard") + countKey(w, "displayPrice"), 0);
    }
  }
  // The display layer returns the very same object before the switch, and the guard mark is a no-op when OK.
  const x = cw(PRE_SWITCH);
  assert.equal(applyContractRollDisplayV1({currentWavelength: x, ownerAnchors: APPROVED, evaluationTimeMs: PRE_SWITCH, nowMs: 0, env: NO_ENV}), x);
  assert.equal(markContractGuardV1(x, {status: "OK"}), x);
});

test("after the switch, translation OFF (pending owner): roll label on the cards, no displayPrice, prices kept", () => {
  // Display switch passed, feed still ESZ6 (no override): ESZ6 levels match ESZ6 bars; label says so.
  const a = pipeline(AFTER_SWITCH, {bars: bars10m(AFTER_SWITCH, 6, 7410), price: 7410});
  assert.equal(a.guard.status, "OK");
  const ca = a.w.ownerNov29LowerDegree.submicro.contractRoll;
  assert.deepEqual([ca.status, ca.label, ca.coefficient], ["WAITING_FOR_FEED_ROLL", "ESZ6 prices (bar feed still ESZ6)", null]);
  assert.equal(a.w.ownerNov29LowerDegree.submicro.contractGuard, undefined);
  // Feed rolled: not translated (coefficient pending), touches/kill rules paused.
  const b = pipeline(FEED_ROLLED, {bars: bars10m(FEED_ROLLED, 6, 7472), price: 7472});
  for (const d of ["micro", "submicro"]) {
    const c = b.w.ownerNov29LowerDegree[d];
    assert.equal(c.contractRoll.status, "NOT_TRANSLATED_COEFFICIENT_PENDING_OWNER", d);
    assert.equal(c.contractRoll.label, "ESZ6 prices, not translated (roll coefficient pending owner approval)");
    assert.equal(c.contractGuard.status, CONTRACT_MISMATCH);
  }
  assert.equal(countKey(b.w, "displayPrice"), 0);
  assert.deepEqual(stripRoll(b.w.ownerNov29LowerDegree), stripRoll(pipeline(FEED_ROLLED, {bars: [], price: null}).w.ownerNov29LowerDegree));
});

test("after the switch, owner-approved translation: 'translated from ESZ6 by +61.25' on Micro/Submicro only; originals kept", () => {
  const {w} = pipeline(FEED_ROLLED, {bars: bars10m(FEED_ROLLED, 6, 7472), price: 7472, anchors: APPROVED_PRE_W5});
  const plain = pipeline(FEED_ROLLED, {bars: bars10m(FEED_ROLLED, 6, 7472), price: 7472, anchors: PRE_W5}).w;
  const s = w.ownerNov29LowerDegree.submicro;
  assert.equal(s.contractRoll.status, "TRANSLATED");
  assert.equal(s.contractRoll.label, "translated from ESZ6 by +61.25");
  assert.equal(translationLabel("ESZ6", 61.25), "translated from ESZ6 by +61.25");
  assert.deepEqual([s.contractRoll.coefficient, s.contractRoll.coefficientSource, s.contractRoll.toContract], [61.25, "SYNTHETIC_TEST_SPREAD", "ESH7"]);
  // Original prices untouched (history); every price-bearing object gets displayPrice = price + 61.25 (0.25 tick).
  assert.equal(s.w4BHigh.price, 7438.25);
  assert.equal(s.w4BHigh.displayPrice, 7499.5);
  assert.equal(s.w3High.displayPrice, 7428.25 + 61.25);
  const cLevels = s.scenarios.w4AbcBuilding.cTargets.levels;
  assert.deepEqual(cLevels.map(l => l.price), [7390.5, 7377.5, 7361, 7342.75]);
  assert.deepEqual(cLevels.map(l => l.displayPrice), [7451.75, 7438.75, 7422.25, 7404]);
  let n = 0;
  walk(w.ownerNov29LowerDegree, (v, p) => {
    if (v && typeof v === "object" && typeof v.price === "number" && !p.includes("contractGuard")) {
      n++; assert.equal(v.displayPrice, Math.round((v.price + 61.25) * 4) / 4, p); assert.equal(v.displayContract, "ESH7", p);
    }
  });
  assert.ok(n > 40, `translated objects ${n}`);
  assert.equal(s.contractRoll.displayScalars.structuralReference, s.structuralReference + 61.25);
  assert.equal(s.contractRoll.displayScalars["countBreakZone.atOrBelow"], 7340.5 + 61.25);
  // Owner-approved roll (2026-12-13): the touch / kill layer now runs on the bars shifted back by the coefficient (guard OK +
  // barTranslation), so the approved output is no longer "display fields only" (tests 'roll 12/13' at the end of this file).
  assert.equal(plain.ownerContractGuard.status, CONTRACT_MISMATCH);
  // Without a recorded feed switch (barFeedSwitchUtc) the bars are never translated (Sentinel #850): still paused.
  assert.equal(w.ownerContractGuard.status, CONTRACT_MISMATCH);
  // Historical degrees (Primary / Intermediate / Minor) are never translated.
  for (const k of Object.keys(w.ownerNov29LowerDegree).filter(k => !["micro", "submicro", "contractGuard"].includes(k)))
    assert.equal(countKey(w.ownerNov29LowerDegree[k], "displayPrice"), 0, k);
  assert.equal(countKey(w.degrees, "displayPrice"), 0);
  // Negative coefficient label.
  const neg = pipeline(FEED_ROLLED, {bars: [], price: null, anchors: load(approvedDoc(-12.5))}).w.ownerNov29LowerDegree.micro.contractRoll;
  assert.equal(neg.label, "translated from ESZ6 by -12.50");
  // Approved but the feed has not rolled yet (no override): no translation (prices must match the chart's bars).
  const wait = pipeline(AFTER_SWITCH, {bars: [], price: null, anchors: APPROVED}).w.ownerNov29LowerDegree.submicro;
  assert.equal(wait.contractRoll.status, "WAITING_FOR_FEED_ROLL");
  assert.equal(countKey(wait, "displayPrice"), 0);
  // Owner sets the override at the switch (live): translated from the switch on.
  const liveNow = SWITCH + 10 * 60000;
  const liveW = pipeline(liveNow, {bars: [], price: null, anchors: APPROVED, nowMs: liveNow, env: {ES_CONTRACT_OVERRIDE: "ESH7"}}).w;
  assert.equal(liveW.ownerNov29LowerDegree.submicro.contractRoll.status, "TRANSLATED");
});

test("Engine 6: advisory and permission byte-identical with and without the roll layer (guard, labels, translation)", () => {
  const snap = x => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: x}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  for (const [t, anchors] of [[BEFORE, LIVE], [FEED_ROLLED, LIVE], [FEED_ROLLED, APPROVED]]) {
    const {w} = pipeline(t, {bars: [], price: null, anchors});
    const plain = stripRoll(w); delete plain.ownerContractGuard;
    assert.deepEqual(buildEngine6AdvisoryContext({snapshot: snap(w)}), buildEngine6AdvisoryContext({snapshot: snap(plain)}));
    assert.deepEqual(computeTradePermission({...base, engine22: w, snapshot: snap(w)}), computeTradePermission({...base, engine22: plain, snapshot: snap(plain)}));
    const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
    assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: w, snapshot: snap(w)}, setup}),
      computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: plain, snapshot: snap(plain)}, setup}));
  }
});

test("wave-read-inputs: contract of the bars and of the anchors, guard and roll status", () => {
  const read = (t, anchors = LIVE) => {
    const {w} = pipeline(t, {bars: bars10m(t, 6, 7410), price: 7410, anchors});
    const snapshot = {ok: true, symbol: "ES", now: new Date(t).toISOString(), strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: w}}}};
    return extractWaveReadState({snapshot, ownerAnchors: anchors}).contract;
  };
  const before = read(BEFORE);
  assert.deepEqual(before.barContract, {code: "ESZ6", basis: "FEED_SCHEDULE_INFERRED", live: false});
  assert.deepEqual(before.anchorContract, {code: "ESZ6", status: "SINGLE", contracts: ["ESZ6"]});
  assert.deepEqual(before.contractGuard, {status: "OK"});
  assert.deepEqual([before.roll.fromContract, before.roll.toContract, before.roll.translationEnabled, before.roll.coefficient], ["ESZ6", "ESH7", false, null]);
  assert.equal(before.code, null); // existing fields keep their meaning
  assert.equal(before.basis, "FRONT_CONTRACT_UNVERIFIED");
  const after = read(FEED_ROLLED);
  assert.equal(after.barContract.code, "ESH7");
  assert.equal(after.anchorContract.code, "ESZ6");
  assert.equal(after.contractGuard.status, CONTRACT_MISMATCH);
  assert.equal(after.rollWindow.inRollWindow, true);
  // Bar contract unknown (unrecognised live override): same status as the snapshot guard, CONTRACT_MISMATCH.
  const live = BEFORE;
  const env = {ES_CONTRACT_OVERRIDE: "ESZ16"};
  const snapGuard = contractGuardV1({ownerAnchors: LIVE, evaluationTimeMs: live, nowMs: live, env});
  assert.equal(snapGuard.status, CONTRACT_MISMATCH);
  const w = markContractGuardV1(cw(live), snapGuard);
  const unk = extractWaveReadState({snapshot: {ok: true, symbol: "ES", now: new Date(live).toISOString(),
    strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: w}}}}, ownerAnchors: LIVE}).contract;
  assert.deepEqual(unk.contractGuard, {status: CONTRACT_MISMATCH, touches: "PAUSED", killRules: "PAUSED"});
  assert.equal(unk.barContract.code, null);
  const appr = read(FEED_ROLLED, APPROVED);
  assert.deepEqual([appr.roll.translationEnabled, appr.roll.coefficient], [true, 61.25]);
});

test("wiring: buildEngine22WaveStrategy feeds the touch and kill-rule layers only through the contract guard", () => {
  const src = fs.readFileSync(fileURLToPath(new URL("../logic/engine22/wave/buildEngine22WaveStrategy.js", import.meta.url)), "utf8");
  const block = src.slice(src.indexOf("contractGuard = contractGuardV1("), src.indexOf("dispatchTransitionAlertsV1({"));
  assert.match(block, /ownerLayerInputsV1\(\{guard:contractGuard/);
  for (const k of ["previousWavelength:ownerIn.previousOwnerWavelength", "currentPrice:ownerIn.currentPrice", "bars10m:ownerIn.bars10m", "bars1d:ownerIn.bars1d", "bars5m:ownerIn.bars5m"])
    assert.ok(block.includes(k), k);
  assert.ok(!/bars10m:context\.barsByTf/.test(block));
  assert.match(block, /markContractGuardV1\(currentWavelength, contractGuard\)/);
  assert.match(block, /applyContractRollDisplayV1\(/);
});

// ---- Owner-approved roll 2026-12-13 (+63.75): bar translation for the touch / kill / gate layer ----
const K = 63.75;
const FEED_SWITCH = "2026-12-13T22:57:00Z";
const approvedK = () => { const d = approvedDoc(K); d.contractRoll.barFeedSwitchUtc = FEED_SWITCH; return d; };
const APPROVED_K = load(approvedK());
const APPROVED_K_PRE_W5 = load(preW5(approvedK()));
const shiftUp = bars => bars.map(b => ({...b, open: b.open + K, high: b.high + K, low: b.low + K, close: b.close + K}));

test("roll 12/15: the live file = owner chart numbers (translation OFF, no shift, guard OK on the live bars)", () => {
  const real = loadOwnerAnchors();
  assert.equal(real.source, ANCHOR_SOURCE_FILE, real.errors.join(","));
  const r = real.contractRoll;
  assert.deepEqual([r.fromContract, r.toContract, r.coefficient, r.translationEnabled, r.ownerChartNumbers, r.barFeedSwitchUtc],
    ["ESZ6", "ESH7", 63.75, false, true, "2026-12-13T22:57:00Z"]);
  assert.equal(REAL_ROLL.coefficient, 63.75);
  // Live, feed on ESH7: guard OK, no bar translation; levels read as the owner's chart numbers in the bar contract.
  const now = ms("2026-12-15T15:10:00Z");
  const g = contractGuardV1({ownerAnchors: real, evaluationTimeMs: now, nowMs: now, env: {ES_CONTRACT_OVERRIDE: "ESH7"}});
  assert.deepEqual([g.status, g.priceMode, g.barContract, g.anchorContract, g.barTranslation, g.barWindow.barsFromUtc],
    ["OK", OWNER_CHART_NUMBERS, "ESH7", "ESH7", undefined, "2026-12-13T22:57:00Z"]);
  // Live with no override (schedule guess): still OK, no shift (nothing to translate).
  assert.equal(contractGuardV1({ownerAnchors: real, evaluationTimeMs: now, nowMs: now, env: NO_ENV}).status, "OK");
  // Replay of the same time: same guard (Replay = LIVE).
  const rp = contractGuardV1({ownerAnchors: real, evaluationTimeMs: now, nowMs: now + 86400000, env: NO_ENV});
  assert.deepEqual([rp.status, rp.priceMode, rp.barTranslation], ["OK", OWNER_CHART_NUMBERS, undefined]);
  // Before the feed switch: plain ESZ6 vs ESZ6, exactly as before.
  const pre = contractGuardV1({ownerAnchors: real, evaluationTimeMs: ms("2026-12-13T22:40:00Z"), nowMs: ms("2026-12-14T15:00:00Z"), env: NO_ENV});
  assert.deepEqual([pre.status, pre.priceMode, pre.barTranslation, pre.anchorContract], ["OK", undefined, undefined, "ESZ6"]);
  // The six 12/14 points the owner gave in ESH7 prices are stored at those prices.
  const byId = Object.fromEntries(real.document.anchors.map(a => [a.id, a]));
  assert.deepEqual(["micro-ab-a-low-6991-50", "micro-ab-a-high-7133-00", "submicro-cb-a-low-7074-75", "submicro-cb-b-high-7130-25",
    "minute-w2-end-1214-6988-75", "micro-b-low-1214b-6975-00"].map(id => [byId[id].price, byId[id].sourceContract]),
    [[7055.25, "ESH7"], [7196.75, "ESH7"], [7138.5, "ESH7"], [7194, "ESH7"], [7052.5, "ESH7"], [7038.75, "ESH7"]]);
  // Chart numbers and translation are exclusive.
  assert.ok(validateContractRoll({...clone(r), translationEnabled: true}).includes("CONTRACT_ROLL_CHART_NUMBERS_WITH_TRANSLATION"));
});

test("roll 12/15: chart-number inputs = raw bars and quote, only bars after the feed switch, no previous quote; cards carry no displayPrice", () => {
  const guard = {status: "OK", priceMode: OWNER_CHART_NUMBERS, barWindow: {barsFromUtc: FEED_SWITCH}};
  const sw = Date.parse(FEED_SWITCH) / 1000;
  const bars = [{time: sw - 600, open: 7000, high: 7001, low: 6999, close: 7000}, {time: sw + 180, open: 7160, high: 7170.5, low: 7150.25, close: 7165}];
  const inp = ownerLayerInputsV1({guard, barsByTf: {"10m": bars}, currentPrice: 7182.75, previousOwnerWavelength: {currentPrice: 7180, x: 1}});
  assert.deepEqual(inp.bars10m, [bars[1]]);
  assert.equal(inp.currentPrice, 7182.75);
  assert.deepEqual(inp.previousOwnerWavelength, {currentPrice: null, x: 1});
  const real = loadOwnerAnchors(), t = ms("2026-12-15T15:10:00Z");
  const cw = {ownerNov29LowerDegree: {micro: {levels: [{price: 7126.25}]}, submicro: {levels: []}}};
  const out = applyContractRollDisplayV1({currentWavelength: cw, ownerAnchors: real, evaluationTimeMs: t, nowMs: t, env: NO_ENV});
  const m = out.ownerNov29LowerDegree.micro;
  assert.deepEqual([m.contractRoll.status, m.contractRoll.barContract, m.contractRoll.anchorContract, m.levels[0].displayPrice, m.levels[0].price],
    [OWNER_CHART_NUMBERS, "ESH7", "ESH7", undefined, 7126.25]);
});

test("roll 12/13: inputs shifted back by the coefficient; only bars that started after the feed switch; no previous quote", () => {
  const guard = {status: "OK", barTranslation: {subtract: K, barsFromUtc: FEED_SWITCH}};
  const sw = Date.parse(FEED_SWITCH) / 1000;
  const bars = [{time: sw - 600, open: 7000, high: 7001, low: 6999, close: 7000}, // Friday-window bar: dropped (Sentinel #850 S3)
    {time: sw + 180, open: 7160, high: 7170.5, low: 7150.25, close: 7165, volume: 9}, {t: (sw + 780) * 1000, o: 7100, h: 7101, l: 7099, c: 7100.75},
    {open: 1, high: 1, low: 1, close: 1}]; // no time: dropped
  const inp = ownerLayerInputsV1({guard, barsByTf: {"10m": bars, "5m": bars}, currentPrice: 7182.75, previousOwnerWavelength: {currentPrice: 7180, x: 1}});
  assert.equal(inp.bars10m.length, 2);
  assert.deepEqual(inp.bars10m[0], {time: sw + 180, open: 7096.25, high: 7106.75, low: 7086.5, close: 7101.25, volume: 9});
  assert.deepEqual(inp.bars10m[1], {t: (sw + 780) * 1000, o: 7036.25, h: 7037.25, l: 7035.25, c: 7037});
  assert.equal(inp.bars5m.length, 2);
  assert.equal(inp.currentPrice, 7119);
  assert.deepEqual(inp.previousOwnerWavelength, {currentPrice: null, x: 1}); // Sentinel #850 S2
  assert.equal(bars[1].open, 7160); // inputs not mutated
  // No translation -> exactly the previous behaviour (same references).
  const b10 = [];
  assert.equal(ownerLayerInputsV1({guard: {status: "OK"}, barsByTf: {"10m": b10}, currentPrice: 1}).bars10m, b10);
});

test("roll 12/13 (Sentinel #850 S1): a live run with no feed override never translates (schedule guess) -> CONTRACT_MISMATCH", () => {
  const t = ms("2026-12-15T15:00:00Z");
  const g = contractGuardV1({ownerAnchors: APPROVED_K, evaluationTimeMs: t, nowMs: t, env: NO_ENV});
  assert.equal(g.status, CONTRACT_MISMATCH);
  assert.equal(g.barTranslation, undefined);
  const withEnv = contractGuardV1({ownerAnchors: APPROVED_K, evaluationTimeMs: t, nowMs: t, env: {ES_CONTRACT_OVERRIDE: "ESH7"}});
  assert.equal(withEnv.status, "OK"); assert.equal(withEnv.barTranslation.barsFromUtc, FEED_SWITCH);
  // Override back on ESZ6: plain match, no translation.
  const z = contractGuardV1({ownerAnchors: APPROVED_K, evaluationTimeMs: t, nowMs: t, env: {ES_CONTRACT_OVERRIDE: "ESZ6"}});
  assert.equal(z.status, "OK"); assert.equal(z.barTranslation, undefined);
});

test("roll 12/13: ESH7 bars translated back = the same market on ESZ6 bars (kill rule and touches)", () => {
  const t = FEED_ROLLED;
  // Kill rule CLOSE_ABOVE 7457.75 (ESZ6). ESH7 7472 = ESZ6 7408.25: no fire (raw ESH7 would fire falsely).
  const quiet = pipeline(t, {bars: bars10m(t, 12, 7472), price: 7472, anchors: APPROVED_K_PRE_W5});
  assert.equal(quiet.guard.status, "OK");
  assert.equal(quiet.w.ownerNov29LowerDegree.submicro.transitionState, "CURRENT");
  // ESH7 closes at 7460 + 63.75 = ESZ6 7460: fires exactly like ESZ6 bars at 7460 with the plain (pending) file.
  const esz6Break = bars10m(t, 3, 7460);
  const fired = pipeline(t, {bars: shiftUp(esz6Break), price: 7460 + K, anchors: APPROVED_K_PRE_W5});
  assert.equal(fired.w.ownerNov29LowerDegree.submicro.transitionState, "PROPOSED_PENDING_OWNER");
  const ref = legacy(t, {bars: esz6Break, price: 7460, anchors: PRE_W5});
  assert.deepEqual(stripRoll(fired.w.ownerTransitions), stripRoll(ref.ownerTransitions));
  // Touches: an ESH7 dip to 7385 is ESZ6 7321.25 -> same TOUCHED set as ESZ6 bars at those prices.
  const touchedKeys = x => { const out = []; walk(x, (v, p) => { if (v?.status === "TOUCHED") out.push(p); }); return out.sort(); };
  const esz6 = bars10m(t, 12, 7400 - K, {low: 7385 - K, high: 7405 - K});
  const a = pipeline(t, {bars: shiftUp(esz6), price: 7390, anchors: APPROVED_K});
  const b = legacy(t, {bars: esz6, price: 7390 - K, anchors: LIVE});
  assert.deepEqual(touchedKeys(a.w.ownerNov29LowerDegree), touchedKeys(b.ownerNov29LowerDegree));
  assert.ok(touchedKeys(a.w.ownerNov29LowerDegree).length > 0);
});

test("roll 12/14: the live file translates Minute for display too (owner 11:09 AZ); Minor / Intermediate / Primary never", () => {
  const real = loadOwnerAnchors();
  assert.deepEqual(real.contractRoll.translateDegrees, ["micro", "submicro", "subminute", "minute"]);
});
