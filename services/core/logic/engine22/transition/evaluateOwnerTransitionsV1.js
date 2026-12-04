// Engine 22 A11 Part 2 (issue #479): auto-transition on owner count invalidation.
// Owner decision 2026-12-01 (Option A): when a CLOSED bar breaks the kill rule of an owner
// count, show the owner's pre-registered alternate at once as PROPOSED_PENDING_OWNER and let
// the owner confirm or reject it. Nothing is auto-confirmed.
// Research only: noExecution, noPermissionCreated. Never throws. No lookahead: a bar counts
// only once it has closed (bar start + 10m <= evaluation time), and a stored proposal is
// visible only at or after the moment it was observed.
import fs from "node:fs";
import path from "node:path";
import {getOwnerAnchors, parseOwnerAnchorAzTimeV1, PRICE_MIN, PRICE_MAX} from "../anchors/readOwnerAnchorsV1.js";
import {evaluateW3EndTestV1, makeW3EndTransition, W3_END_KIND} from "./evaluateW3EndProposalV1.js";
import {evaluateCorrectionEndV1, evaluateImpulseEndV1, evaluateInnerRetraceV1, INNER_RETRACE_FROM_UTC, legCompleteAllowedV1, A18_INNER_LEGS_FROM_UTC, innerLegsStorePath, readInnerLegsStore, mergeInnerLegsStore, writeInnerLegsStore} from "../legs/buildCorrectionInnerLegsV1.js";
import {buildW4RetracementLevelsV1, COUNT_BREAK_ZONE_LABEL, buildW3ExtensionFromW2LowV1, WAVE_MARKS} from "../wave/buildOwnerNov29LowerDegreeResearchV1.js";
// Owner degree recount 12/03: recount cards name their waves with the degree's marks ((1)-(5) / ①-⑤), never W1-W5.
const markWaves = (text, degree) => { const m = WAVE_MARKS[degree]; return typeof text === "string" && m ? text.replace(/\bW([1-5])\b/g, (x, n) => m[Number(n) - 1]) : text; };

export const OWNER_TRANSITIONS_SCHEMA = "engine22.ownerTransitions.v1";
export const TRANSITION_STATES = Object.freeze(["CURRENT", "PROPOSED_PENDING_OWNER", "CONFIRMED"]);
// States a rule can carry in owner-anchors.json. REJECTED shows as CURRENT on the cards.
export const RULE_STATES = Object.freeze(["CURRENT", "CONFIRMED", "REJECTED"]);
export const KILL_RULE_TYPES = Object.freeze(["CLOSE_ABOVE", "CLOSE_BELOW"]);
// W2_COMPLETE_W3_UP: the alternate is a completed W2 (w2Low) and a W3 UP from it.
// W2_EXTENDING: the W2 low was not the end; W2 is extending deeper (W3 not started). Shows the
//   owner's support watch levels; a confirm ends the degree's current W2-low slice.
// COUNT_INVALID: the owner count is invalid; back to a structural reference for a recount. A confirm
//   records the decision only (the owner marks the recount).
// W3_EXTENDING (A14): the owner W3 high was not the end; W3 is still extending. Shows the next
//   extension levels; a confirm ends the degree's current W3-high slice (card back to W3 UP).
// W4_EXTENDING (W5 UP, owner 12/02 20:49 AZ): the owner W4 low was not the end; W4 is still extending (C deeper).
//   Shows the remaining C levels and the floor; a confirm ends the degree's current W4-low slice (card back to W4).
export const ALTERNATE_TYPES = Object.freeze(["W2_COMPLETE_W3_UP", "W2_EXTENDING", "COUNT_INVALID", "W3_EXTENDING", "W4_EXTENDING"]);
// A14: optional per-rule watch label shown on the card while the rule watches (owner: "KILL RULE ARMED").
export const KILL_RULE_ARMED_LABEL = "KILL RULE ARMED";
// A14: automatic W3-end proposals are armed from this time (same moment as the W4 kill rules).
export const W3_END_PROPOSALS_FROM_UTC = "2026-12-02T00:00:00Z";
// Owner rule 2026-12-01 11:25 AZ: degrees nest; five Submicro waves make one Micro wave.
export const NESTING_RULE = "FIVE_SUBMICRO_WAVES_MAKE_ONE_MICRO_WAVE";
export const nestingRuleId = parentWave => `nest-submicro-w5-micro-${String(parentWave).toLowerCase()}`;
export const PROPOSED_LABEL = "ALTERNATE PROPOSED, needs owner confirm";
export const DEFAULT_TRANSITION_STORE_NAME = "engine22-owner-transitions.json";
// Per-degree watch status (review M5): is an armed kill rule watching the count now shown?
export const WATCH_STATUSES = Object.freeze(["WATCHING", "NO_KILL_RULE_REGISTERED"]);
const TIMEFRAME_MS = {"10m": 600000};
const LOWER_DEGREES = ["micro", "submicro"];
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{3})?)?Z$/;
const ID_RE = /^[a-z0-9-]+$/;
const tick = x => Math.round(x * 4) / 4;
const isTick = x => typeof x === "number" && Number.isFinite(x) && x > 0 && Number.isInteger(x * 4);
const iso = ms => new Date(ms).toISOString();
const AZ_OFFSET_MS = 7 * 3600000;
const isoMs = s => (typeof s === "string" && ISO_UTC_RE.test(s) ? Date.parse(s) : NaN);
const azText = ms => { const d = new Date(ms - AZ_OFFSET_MS).toISOString(); return `${d.slice(0, 10)} ${d.slice(11, 16)} AZ`; };

// Validate the pre-registered rules. Returns {valid, errors, rules} (rules = the valid ones).
export function validateTransitionRules(rules) {
  const errors = [], ok = [];
  if (rules === undefined || rules === null) return {valid: true, errors, rules: ok};
  if (!Array.isArray(rules)) return {valid: false, errors: ["TRANSITION_RULES_NOT_ARRAY"], rules: ok};
  const ids = new Set();
  rules.forEach((r, i) => {
    const at = `transitionRules[${i}]`, e = [];
    if (!r || typeof r !== "object") { errors.push(`${at}:NOT_OBJECT`); return; }
    if (typeof r.id !== "string" || !ID_RE.test(r.id)) e.push("ID_INVALID");
    else if (ids.has(r.id)) e.push("ID_DUPLICATE");
    if (!Array.isArray(r.degrees) || !r.degrees.length || !r.degrees.every(d => LOWER_DEGREES.includes(d))) e.push("DEGREES_INVALID");
    if (!RULE_STATES.includes(r.state)) e.push("STATE_INVALID");
    if (typeof r.watchFromUtc !== "string" || !ISO_UTC_RE.test(r.watchFromUtc)) e.push("WATCH_FROM_INVALID");
    const k = r.killRule;
    if (!k || !KILL_RULE_TYPES.includes(k.type) || !TIMEFRAME_MS[k.timeframe] || !isTick(k.price) || k.price < PRICE_MIN || k.price > PRICE_MAX) e.push("KILL_RULE_INVALID");
    // Owner decisions are point in time (M2): CONFIRMED/REJECTED need the decision moment.
    if (["CONFIRMED", "REJECTED"].includes(r.state) && !Number.isFinite(isoMs(r.decidedAtUtc))) e.push("DECIDED_AT_INVALID");
    // countAnchorIds: per degree, the W2-low anchor id of the count this rule watches (null = no W2
    // in force). resultAnchorIds: per degree, the W2-low anchor id a confirmation produced (M5).
    for (const key of ["countAnchorIds", "resultAnchorIds"]) {
      const m = r[key];
      if (m !== undefined && !(m && typeof m === "object" && !Array.isArray(m) && Object.entries(m).every(([d, v]) => LOWER_DEGREES.includes(d) && (v === null || (typeof v === "string" && ID_RE.test(v))))))
        e.push(`${key === "countAnchorIds" ? "COUNT" : "RESULT"}_ANCHOR_IDS_INVALID`);
    }
    const a = r.alternate;
    if (!a || !ALTERNATE_TYPES.includes(a.type) || typeof a.label !== "string" || !a.label.trim()) e.push("ALTERNATE_INVALID");
    else if (a.type === "W2_COMPLETE_W3_UP") {
      const w2 = a.w2Low;
      if (!w2 || !isTick(w2.price) || !parseOwnerAnchorAzTimeV1(w2.dateAz, w2.timeAz).timeValid) e.push("ALTERNATE_W2_LOW_INVALID");
      if (a.earlyWarningPrice !== undefined && a.earlyWarningPrice !== null && !(isTick(a.earlyWarningPrice) && a.earlyWarningPrice > (w2?.price ?? Infinity))) e.push("ALTERNATE_EARLY_WARNING_INVALID");
      if (a.supersedeOnConfirm !== undefined && !(Array.isArray(a.supersedeOnConfirm) && a.supersedeOnConfirm.every(x => typeof x === "string"))) e.push("SUPERSEDE_ON_CONFIRM_INVALID");
    } else {
      const okPrice = x => isTick(x) && x >= PRICE_MIN && x <= PRICE_MAX;
      if (!okPrice(a.structuralReference)) e.push("ALTERNATE_STRUCTURAL_REFERENCE_INVALID");
      if (a.watchLevels !== undefined && !(Array.isArray(a.watchLevels) && a.watchLevels.length <= 8 &&
        a.watchLevels.every(l => l && typeof l.key === "string" && /^[a-z0-9]+$/i.test(l.key) && typeof l.label === "string" && okPrice(l.price)))) e.push("ALTERNATE_WATCH_LEVELS_INVALID");
      if (a.type === "W2_EXTENDING" && !r.degrees.every(d => r.countAnchorIds && typeof r.countAnchorIds[d] === "string")) e.push("W2_EXTENDING_NEEDS_COUNT_ANCHOR");
      if (a.type === "W3_EXTENDING" && !r.degrees.every(d => r.countAnchorIds && typeof r.countAnchorIds[d] === "string")) e.push("W3_EXTENDING_NEEDS_COUNT_ANCHOR");
      if (a.type === "W4_EXTENDING" && !r.degrees.every(d => r.countAnchorIds && typeof r.countAnchorIds[d] === "string")) e.push("W4_EXTENDING_NEEDS_COUNT_ANCHOR");
    }
    if (r.watchLabel !== undefined && r.watchLabel !== KILL_RULE_ARMED_LABEL) e.push("WATCH_LABEL_INVALID");
    if (e.length) { errors.push(...e.map(x => `${at}:${x}`)); return; }
    ids.add(r.id);
    ok.push(r);
  });
  return {valid: errors.length === 0, errors, rules: ok};
}

export const transitionIdOf = (ruleId, barStartMs) => `${ruleId}@${iso(barStartMs)}`;
export function killRuleText(k) {
  return `${k.timeframe} close ${k.type === "CLOSE_ABOVE" ? "above" : "below"} ${k.price.toFixed(2)}`;
}

function barTimeMs(bar) {
  const raw = bar?.time ?? bar?.timestamp ?? bar?.t;
  const parsed = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  return Number.isFinite(parsed) ? (parsed < 1e11 ? parsed * 1000 : parsed) : NaN;
}

// First CLOSED bar at/after watchFromUtc whose close breaks the rule. Never looks past `now`.
export function findKillBar(rule, bars, now) {
  const k = rule.killRule, span = TIMEFRAME_MS[k.timeframe];
  const from = Date.parse(rule.watchFromUtc);
  const closed = (Array.isArray(bars) ? bars : []).map(b => ({t: barTimeMs(b), c: Number(b?.close ?? b?.c)}))
    .filter(b => Number.isFinite(b.t) && Number.isFinite(b.c) && b.t >= from && b.t + span <= now)
    .sort((a, b) => a.t - b.t);
  const hit = closed.find(b => k.type === "CLOSE_ABOVE" ? b.c > k.price : b.c < k.price);
  return hit ? {barStartMs: hit.t, observedAtMs: hit.t + span, close: hit.c} : null;
}

function makeTransition(rule, kill) {
  return {
    id: transitionIdOf(rule.id, kill.barStartMs), ruleId: rule.id, degrees: [...rule.degrees],
    ownerCount: rule.ownerCount ?? null,
    invalidation: {
      status: "INVALIDATED", rule: killRuleText(rule.killRule), killRule: {...rule.killRule},
      barStartUtc: iso(kill.barStartMs), barStartAz: azText(kill.barStartMs),
      observedAtUtc: iso(kill.observedAtMs), observedAtAz: azText(kill.observedAtMs), closePrice: kill.close,
    },
    alternate: {type: rule.alternate.type, label: rule.alternate.label, w2Low: rule.alternate.w2Low ? {...rule.alternate.w2Low} : null,
      earlyWarningPrice: rule.alternate.earlyWarningPrice ?? null,
      ...(rule.alternate.type !== "W2_COMPLETE_W3_UP" ? {structuralReference: rule.alternate.structuralReference,
        watchLevels: (rule.alternate.watchLevels ?? []).map(l => ({...l}))} : {}),
      ...(rule.alternate.noFloor === true ? {noFloor: true} : {})},
  };
}

// Store: {schema, transitions: {<ruleId>: transition}} = the EARLIEST kill ever seen per rule (H1:
// one transition per rule, even after the kill bar has rolled out of the bar window). Fail-soft.
function readStore(filePath) {
  try {
    const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return doc?.schema === OWNER_TRANSITIONS_SCHEMA && doc.transitions && typeof doc.transitions === "object" && !Array.isArray(doc.transitions) ? doc.transitions : {};
  } catch { return {}; }
}
function writeStore(filePath, transitions) {
  try {
    fs.mkdirSync(path.dirname(filePath), {recursive: true});
    const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({schema: OWNER_TRANSITIONS_SCHEMA, transitions}));
    fs.renameSync(temp, filePath);
    return true;
  } catch (err) {
    console.warn(`[engine22 A11] transition store write failed: ${err?.message || err}`);
    return false;
  }
}
const validStored = t => t && typeof t === "object" && typeof t.id === "string" && typeof t.ruleId === "string" &&
  Number.isFinite(Date.parse(t.invalidation?.observedAtUtc)) && Number.isFinite(Date.parse(t.invalidation?.barStartUtc));

// Nesting (owner rule 12/01): when the owner-marked Submicro W5 end completes the Submicro
// sequence inside a Micro wave, propose "that Micro wave complete; next Micro wave" to the owner.
// Derived from owner anchors only (no price rule), observable from the later of the W5 end time
// and the anchor's publish time. Decisions are recorded in owner-anchors.json nestingDecisions[].
const NEXT_WAVE = {W1: "W2", W2: "W3", W3: "W4", W4: "W5", W5: "NEXT CYCLE"};
// Input: the owner-marked submicro.w5.end card anchor in force (parentWave, parentWaveStart,
// direction, publishFromUtc). A bad anchor disables only this transition (M4): the checks live
// here, not in the anchor-file validation. Decisions are point in time (decidedAtUtc, M2).
export function validateW5EndV1(w5End) {
  const e = [];
  if (!w5End) return e;
  const ps = w5End.parentWaveStart;
  const endAt = parseOwnerAnchorAzTimeV1(w5End.dateAz, w5End.timeAz), startAt = parseOwnerAnchorAzTimeV1(ps?.dateAz, ps?.timeAz);
  if (w5End.parentDegree !== "micro" || !/^W[1-5]$/.test(String(w5End.parentWave ?? ""))) e.push("W5_END_PARENT_INVALID");
  if (!isTick(w5End.price) || w5End.price < PRICE_MIN || w5End.price > PRICE_MAX) e.push("W5_END_PRICE_INVALID");
  if (!Number.isFinite(isoMs(w5End.publishFromUtc))) e.push("W5_END_PUBLISH_FROM_REQUIRED");
  if (!ps || !isTick(ps.price) || !startAt.timeValid) e.push("W5_END_PARENT_START_INVALID");
  else if (!endAt.timeValid || !(endAt.ms > startAt.ms)) e.push("W5_END_NOT_AFTER_PARENT_START");
  else if (!["UP", "DOWN"].includes(w5End.direction) || (w5End.direction === "UP" ? !(w5End.price > ps.price) : !(w5End.price < ps.price))) e.push("W5_END_WRONG_SIDE");
  else if (Number.isFinite(isoMs(w5End.publishFromUtc)) && isoMs(w5End.publishFromUtc) < endAt.ms) e.push("W5_END_PUBLISH_BEFORE_END");
  return e;
}
export function evaluateNestingV1({w5End = null, decisions = [], evaluationTimeMs = null} = {}) {
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  if (!w5End) return null;
  const errors = validateW5EndV1(w5End);
  if (errors.length) return {transition: null, decision: null, errors: errors.map(x => `submicro.w5.end:${x}`)};
  const endAt = parseOwnerAnchorAzTimeV1(w5End.dateAz, w5End.timeAz);
  const observed = Math.max(endAt.ms, isoMs(w5End.publishFromUtc));
  if (!(observed <= now)) return null;
  const parentWave = w5End.parentWave, start = w5End.parentWaveStart;
  const end = {price: w5End.price, dateAz: w5End.dateAz, timeAz: w5End.timeAz};
  const id = transitionIdOf(nestingRuleId(parentWave), endAt.ms);
  // Point in time: a decision counts only from its decidedAtUtc on.
  const decision = (Array.isArray(decisions) ? decisions : []).find(d => d?.transitionId === id && Number.isFinite(isoMs(d.decidedAtUtc)) && isoMs(d.decidedAtUtc) <= now);
  const next = NEXT_WAVE[parentWave] ?? "NEXT";
  const t = {
    id, ruleId: nestingRuleId(parentWave), kind: "NESTING", nestingRule: NESTING_RULE, degrees: ["micro"],
    ownerCount: `Micro ${parentWave} developing (from ${start.price.toFixed(2)})`,
    invalidation: {
      status: "PARENT_WAVE_COMPLETE", rule: `5 Submicro waves complete Micro ${parentWave}`, killRule: null,
      barStartUtc: iso(endAt.ms), barStartAz: azText(endAt.ms), observedAtUtc: iso(observed), observedAtAz: azText(observed), closePrice: end.price,
    },
    alternate: {type: "NEXT_PARENT_WAVE", label: `Micro ${parentWave} complete at ${end.price.toFixed(2)}; Micro ${next} next`,
      completedWave: parentWave, nextWave: next, waveStart: {price: start.price, dateAz: start.dateAz, timeAz: start.timeAz}, waveEnd: end,
      w2Low: null, earlyWarningPrice: null, direction: w5End.direction ?? "UP"},
  };
  return {transition: t, decision: decision?.state ?? null, errors: []};
}

// W3 UP targets for the alternate: alternate W2 low + the degree's W1 length x ratio.
const W3_RATIOS = [1, 1.272, 1.618];
const RETRACE_RATIOS = [0.236, 0.382, 0.5, 0.618];
function nestingAlternateCard(transition) {
  const a = transition.alternate, s = a.waveStart.price, e = a.waveEnd.price, len = e - s;
  const corrective = ["W2", "W4"].includes(a.nextWave);
  return {
    label: PROPOSED_LABEL, transitionId: transition.id, ownerConfirmRequired: true, confirmed: false,
    alternateLabel: a.label, invalidation: transition.invalidation, kind: "NESTING", nestingRule: transition.nestingRule,
    activeWave: a.nextWave, direction: corrective ? (len > 0 ? "DOWN" : "UP") : (len > 0 ? "UP" : "DOWN"),
    stage: `${a.nextWave.replace(/\s+/g, "_")}_PROPOSED_PENDING_OWNER`,
    completedWave: {wave: a.completedWave, start: {...a.waveStart}, end: {...a.waveEnd}},
    w2Low: null,
    levels: corrective ? RETRACE_RATIOS.map(ratio => ({
      key: "q" + String(Math.round(ratio * 1000)).padStart(4, "0"), ratio, label: ratio.toFixed(3),
      price: tick(e - len * ratio), status: "WATCH", provisional: true,
      levelType: `${a.nextWave}_RETRACEMENT_PROPOSED`, notWaveEnding: true, ownerConfirmRequired: true,
    })) : [],
    structuralReference: corrective ? s : e, earlyWarning: null,
    noExecution: true, noPermissionCreated: true,
  };
}
// A14: W3-end proposal -> W4 DOWN view (proposed): W4 retracement of W2 low -> proposed W3 high, overlap floor.
function w3EndAlternateCard(transition, card) {
  const a = transition.alternate, hi = a.w3High.price, w2 = card?.w2Low?.price, floor = card?.w1?.high?.price ?? null;
  const levels = Number.isFinite(w2) ? (buildW4RetracementLevelsV1({w2Low: w2, w3High: hi, overlapLine: floor}) ?? []) : [];
  return {
    label: PROPOSED_LABEL, transitionId: transition.id, ownerConfirmRequired: true, confirmed: false,
    alternateLabel: a.label, alternateType: a.type, kind: W3_END_KIND, invalidation: transition.invalidation,
    activeWave: "W4", direction: "DOWN", stage: "W4_DOWN_PROPOSED_PENDING_OWNER",
    w3High: {...a.w3High}, w2Low: null,
    levels: levels.map(l => ({...l, levelType: "W4_DOWN_RETRACEMENT_PROPOSED", ownerConfirmRequired: true})),
    hardFloor: floor === null ? null : {price: floor, label: "W1 high: W4 must not close below", rule: "W4_MUST_NOT_OVERLAP_W1"},
    countBreakZone: floor === null ? null : {atOrBelow: floor, label: COUNT_BREAK_ZONE_LABEL},
    structuralReference: floor, earlyWarning: null,
    noExecution: true, noPermissionCreated: true,
  };
}
function alternateCard(transition, w1Length, card = null) {
  if (transition.kind === "NESTING") return nestingAlternateCard(transition);
  if (transition.kind === W3_END_KIND) return w3EndAlternateCard(transition, card);
  const at = transition.alternate;
  if (at.type === "W3_EXTENDING") return {
    label: PROPOSED_LABEL, transitionId: transition.id, ownerConfirmRequired: true, confirmed: false,
    alternateLabel: at.label, alternateType: at.type, invalidation: transition.invalidation,
    activeWave: "W3", direction: "UP", stage: "W3_EXTENDING_PROPOSED_PENDING_OWNER", w2Low: null,
    levels: (at.watchLevels ?? []).map(l => ({key: l.key, ratio: Number.isFinite(l.ratio) ? l.ratio : null, label: l.label, price: l.price,
      status: "WATCH", provisional: true, levelType: "W3_EXTENSION_NEXT_PROPOSED", notWaveEnding: true, ownerConfirmRequired: true})),
    structuralReference: at.structuralReference ?? null, earlyWarning: null,
    noExecution: true, noPermissionCreated: true,
  };
  if (at.type === "W4_EXTENDING") return {
    label: PROPOSED_LABEL, transitionId: transition.id, ownerConfirmRequired: true, confirmed: false,
    alternateLabel: at.label, alternateType: at.type, invalidation: transition.invalidation,
    activeWave: "W4", direction: "DOWN", stage: "W4_EXTENDING_PROPOSED_PENDING_OWNER", w2Low: null,
    levels: (at.watchLevels ?? []).map(l => ({key: l.key, ratio: Number.isFinite(l.ratio) ? l.ratio : null, label: l.label, price: l.price,
      status: "WATCH", provisional: true, levelType: "W4_C_DEEPER_WATCH_PROPOSED", notWaveEnding: true, ownerConfirmRequired: true})),
    // Owner recount 12/03 (diagonal): a rule may say there is no floor (owner recounts).
    hardFloor: at.noFloor === true ? null : {price: at.structuralReference ?? null, label: "W1 high: W4 must not close below", rule: "W4_MUST_NOT_OVERLAP_W1"},
    ...(at.noFloor === true ? {noFloor: true, recountProposed: true} : {}),
    structuralReference: at.structuralReference ?? null, earlyWarning: null,
    noExecution: true, noPermissionCreated: true,
  };
  if (at.type === "W2_EXTENDING" || at.type === "COUNT_INVALID") return {
    label: PROPOSED_LABEL, transitionId: transition.id, ownerConfirmRequired: true, confirmed: false,
    alternateLabel: at.label, alternateType: at.type, invalidation: transition.invalidation,
    activeWave: at.type === "W2_EXTENDING" ? "W2" : null, direction: at.type === "W2_EXTENDING" ? "DOWN" : null,
    stage: `${at.type}_PROPOSED_PENDING_OWNER`, w2Low: null,
    levels: (at.watchLevels ?? []).map(l => ({key: l.key, ratio: Number.isFinite(l.ratio) ? l.ratio : null, label: l.label, price: l.price,
      status: "WATCH", provisional: true, levelType: "ALTERNATE_SUPPORT_WATCH_PROPOSED", notWaveEnding: true, ownerConfirmRequired: true})),
    structuralReference: at.structuralReference ?? null, earlyWarning: null,
    noExecution: true, noPermissionCreated: true,
  };
  const w2 = transition.alternate.w2Low;
  return {
    label: PROPOSED_LABEL, transitionId: transition.id, ownerConfirmRequired: true, confirmed: false,
    alternateLabel: transition.alternate.label, invalidation: transition.invalidation,
    alternateType: "W2_COMPLETE_W3_UP", activeWave: "W3", direction: "UP", stage: "W3_UP_PROPOSED_PENDING_OWNER",
    w2Low: {...w2},
    levels: Number.isFinite(w1Length) ? W3_RATIOS.map(ratio => ({
      key: "p" + String(Math.round(ratio * 1000)).padStart(4, "0"), ratio, label: ratio.toFixed(3),
      price: tick(w2.price + w1Length * ratio), status: "WATCH", provisional: true,
      levelType: "W3_UP_EXTENSION_TARGET_PROPOSED", notWaveEnding: true, ownerConfirmRequired: true,
    })) : [],
    structuralReference: w2.price, earlyWarning: transition.alternate.earlyWarningPrice,
    noExecution: true, noPermissionCreated: true,
  };
}

// Evaluate the rules against closed bars. Pure apart from the optional store file.
// Returns {schema, transitions[], degrees{micro,submicro}: {transitionState, transitionId, ...}, errors}.
// Rule state at a moment: an owner decision counts only from decidedAtUtc on (M2).
export function ruleStateAt(rule, now) {
  if (["CONFIRMED", "REJECTED"].includes(rule.state) && !(isoMs(rule.decidedAtUtc) <= now)) return "CURRENT";
  return rule.state;
}
// Does the rule watch / describe the count now shown for this degree? Without currentCountIds
// (pure callers) every rule matches; a rule without countAnchorIds/resultAnchorIds matches too.
const idMatch = (map, d, current) => current === undefined || !map || !(d in map) || map[d] === (current[d] ?? null);

// Evaluate the rules against closed bars. Pure apart from the optional store file.
// currentCountIds: {micro, submicro} = anchor id of the W2 low in force (null = none), from the cards.
// Returns {schema, transitions[], degrees{micro,submicro}: {transitionState, transitionId, watching,
// watchStatus, ...}, errors}.
export function evaluateOwnerTransitionsV1({rules = [], bars10m = [], evaluationTimeMs = null, storePath = null, currentCountIds = undefined} = {}) {
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  const {rules: valid, errors} = validateTransitionRules(rules);
  const persist = typeof storePath === "string" && path.isAbsolute(storePath);
  const disk = persist ? readStore(storePath) : {};
  const updates = {};
  const transitions = [];
  const degrees = Object.fromEntries(LOWER_DEGREES.map(d => [d, {transitionState: "CURRENT", transitionId: null,
    watching: false, watchStatus: "NO_KILL_RULE_REGISTERED", watchRuleId: null}]));
  const setState = (d, s) => { if (degrees[d].transitionState !== "PROPOSED_PENDING_OWNER") degrees[d] = {...degrees[d], ...s}; };
  for (const rule of valid) {
    const state = ruleStateAt(rule, now);
    if (state === "CONFIRMED") {
      // Only for the count the confirmation produced (an older confirmation never carries over).
      for (const d of rule.degrees) if (idMatch(rule.resultAnchorIds, d, currentCountIds))
        setState(d, {transitionState: "CONFIRMED", transitionId: rule.confirmedTransitionId ?? rule.id, confirmedOn: rule.decidedOn ?? null, ruleId: rule.id});
      continue;
    }
    if (state === "REJECTED") continue; // owner rejected: the owner count stays CURRENT, no longer watched by this rule
    if (!(Date.parse(rule.watchFromUtc) <= now)) continue;
    const covers = rule.degrees.filter(d => idMatch(rule.countAnchorIds, d, currentCountIds));
    if (!covers.length) continue;
    for (const d of covers) if (!degrees[d].watching) degrees[d] = {...degrees[d], watching: true, watchStatus: "WATCHING", watchRuleId: rule.id};
    // A14: rules that carry a watch label list every armed kill rule on the degree (older rules: unchanged output).
    if (rule.watchLabel) for (const d of covers) degrees[d] = {...degrees[d], watchLabel: rule.watchLabel,
      armedRules: [...(degrees[d].armedRules ?? []), {ruleId: rule.id, rule: killRuleText(rule.killRule), alternateType: rule.alternate.type, alternateLabel: rule.alternate.label}]};
    // H1: one transition per rule = the earliest kill seen (found in the bars or stored before).
    const found = findKillBar(rule, bars10m, now);
    const fromBars = found ? makeTransition(rule, found) : null;
    const stored = [disk[rule.id], ...Object.values(disk).filter(x => x?.ruleId === rule.id)]
      .filter(x => validStored(x) && x.ruleId === rule.id && Date.parse(x.invalidation.barStartUtc) >= Date.parse(rule.watchFromUtc))
      .sort((a, b) => Date.parse(a.invalidation.barStartUtc) - Date.parse(b.invalidation.barStartUtc))[0] ?? null;
    const visibleStored = stored && Date.parse(stored.invalidation.observedAtUtc) <= now ? stored : null;
    const bar = x => Date.parse(x.invalidation.barStartUtc);
    let t = [fromBars, visibleStored].filter(Boolean).sort((a, b) => bar(a) - bar(b))[0] ?? null;
    if (!t) continue;
    t = structuredClone(t);
    // Keep the earliest kill ever seen for this rule (a Replay run never replaces an earlier one).
    if (!stored || bar(t) < bar(stored)) updates[rule.id] = t;
    t.transitionState = "PROPOSED_PENDING_OWNER";
    transitions.push(t);
    for (const d of covers) setState(d, {transitionState: "PROPOSED_PENDING_OWNER", transitionId: t.id, ruleId: rule.id});
  }
  if (persist && Object.keys(updates).length) {
    const next = Object.fromEntries(Object.entries(disk).filter(([k, v]) => !(v?.ruleId && updates[v.ruleId] && k !== v.ruleId)));
    writeStore(storePath, {...next, ...updates});
  }
  return {schema: OWNER_TRANSITIONS_SCHEMA, evaluatedAt: iso(now), transitions, degrees, errors,
    noExecution: true, noPermissionCreated: true, engine6PermissionUnchanged: true};
}

// Snapshot layer: adds `ownerTransitions` and per-degree `transitionState` on the Nov 29
// Micro/Submicro cards. Input is never mutated. Never throws.
// innerLegsFromUtc: A18 arming time (default A18_INNER_LEGS_FROM_UTC); Replay tests may pass an earlier one.
export function applyOwnerTransitionsV1({currentWavelength = null, bars10m = [], bars5m = [], evaluationTimeMs = null, storePath = null, ownerAnchors = null,
  innerLegsFromUtc = A18_INNER_LEGS_FROM_UTC, innerRetraceFromUtc = INNER_RETRACE_FROM_UTC} = {}) {
  try {
    if (!currentWavelength || typeof currentWavelength !== "object") return currentWavelength;
    const anchors = ownerAnchors ?? getOwnerAnchors();
    const rules = anchors?.document?.transitionRules ?? [];
    const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
    // Anchors in force at the evaluation time (point in time), incl. the W2 low that defines each count.
    const card = typeof anchors?.cardAnchorsAt === "function" ? anchors.cardAnchorsAt(now) : (anchors?.cardAnchors ?? {});
    // A14: while an owner W3 high is in force, the degree's count is the W3-high count (W4 kill rules);
    // the rules registered on the W2-low count no longer watch it.
    // W5 UP (owner 12/02 20:49 AZ): while an owner W4 low is in force, the count is the W4-low count (W5 kill rule).
    // Owner 12/03 16:19 AZ: a W2 marked by its legs (no W2 low yet) is the B-high (else A-low) count.
    const currentCountIds = Object.fromEntries(LOWER_DEGREES.map(d => [d, card[`${d}.w4.low`]?.anchorId ?? card[`${d}.w3.high`]?.anchorId ?? card[`${d}.w2.low`]?.anchorId ??
      card[`${d}.w2.b.high`]?.anchorId ?? card[`${d}.w2.a.low`]?.anchorId ?? null]));
    const result = evaluateOwnerTransitionsV1({rules, bars10m, evaluationTimeMs: now, storePath, currentCountIds});
    result.currentCountIds = currentCountIds;
    const root = structuredClone(currentWavelength);
    // Nesting rule: Submicro W5 complete -> propose the next Micro wave (owner confirms).
    const nest = evaluateNestingV1({w5End: card["submicro.w5.end"] ?? null,
      decisions: anchors?.document?.nestingDecisions ?? [], evaluationTimeMs: now});
    if (nest?.errors?.length) result.errors.push(...nest.errors); // only this transition is disabled (M4)
    // A confirmed COUNT_INVALID with the recount pending is final for Micro until the owner marks the
    // recount: a nesting proposal never replaces it.
    const microRule = result.degrees.micro.transitionState === "CONFIRMED" ? rules.find(r => r?.id === result.degrees.micro.ruleId) : null;
    const recountPending = microRule?.alternate?.type === "COUNT_INVALID";
    if (nest?.transition && recountPending) result.errors.push("NESTING_SKIPPED:MICRO_COUNT_INVALID_RECOUNT_PENDING");
    if (nest?.transition && !recountPending) {
      if (nest.decision === "CONFIRMED") {
        if (result.degrees.micro.transitionState !== "PROPOSED_PENDING_OWNER")
          result.degrees.micro = {...result.degrees.micro, transitionState: "CONFIRMED", transitionId: nest.transition.id, ruleId: nest.transition.ruleId, kind: "NESTING"};
      } else if (nest.decision !== "REJECTED" && result.degrees.micro.transitionState !== "PROPOSED_PENDING_OWNER") {
        const t = {...nest.transition, transitionState: "PROPOSED_PENDING_OWNER"};
        result.transitions.push(t);
        result.degrees.micro = {...result.degrees.micro, transitionState: "PROPOSED_PENDING_OWNER", transitionId: t.id, ruleId: t.ruleId, kind: "NESTING"};
      }
    }
    // A14: automatic W3-end proposal (owner confirms; never auto-confirmed). Only for a degree whose card
    // is still W3_UP_DEVELOPING (no owner W3 high in force) and that has no other proposal pending.
    const nov29In = root.ownerNov29LowerDegree;
    const w3EndDecisions = Array.isArray(anchors?.document?.w3EndDecisions) ? anchors.document.w3EndDecisions : [];
    // Armed from W3_END_PROPOSALS_FROM_UTC (A14); earlier evaluations are unchanged (byte-identical).
    const w3EndArmed = now >= Date.parse(W3_END_PROPOSALS_FROM_UTC);
    if (w3EndArmed) result.w3EndChecks = {};
    if (w3EndArmed && nov29In && typeof nov29In === "object") for (const d of LOWER_DEGREES) {
      const c = nov29In[d];
      if (c?.stage !== "W3_UP_DEVELOPING") continue;
      if (result.degrees[d].transitionState === "PROPOSED_PENDING_OWNER") { result.w3EndChecks[d] = {status: "SKIPPED", reason: "OTHER_PROPOSAL_PENDING"}; continue; }
      // A broken count the owner confirmed invalid (recount pending) never gets a W3-end proposal.
      const conf = result.degrees[d].transitionState === "CONFIRMED" ? rules.find(r => r?.id === result.degrees[d].ruleId) : null;
      if (conf?.alternate?.type === "COUNT_INVALID") { result.w3EndChecks[d] = {status: "SKIPPED", reason: "COUNT_INVALID_RECOUNT_PENDING"}; continue; }
      // Nesting (5 Submicro = 1 Micro): while a Submicro sequence subdivides Micro W3, Micro W3 cannot end.
      const sub = nov29In.submicro;
      if (d === "micro" && sub?.parentDegree === "micro" && sub?.parentWave === "W3" && sub?.parentConfirmed === true) {
        result.w3EndChecks[d] = {status: "SKIPPED", reason: "NESTED_SUBMICRO_SEQUENCE_INSIDE_MICRO_W3"}; continue;
      }
      const test = evaluateW3EndTestV1({card: c, bars10m, bars5m, evaluationTimeMs: now});
      const {h, observedAtMs, ...shown} = test;
      result.w3EndChecks[d] = shown;
      if (test.status !== "MET") continue;
      const t = makeW3EndTransition(d, c, test);
      if (c.recountFromUtc) t.alternate = {...t.alternate, label: markWaves(t.alternate.label, d)};
      const decided = w3EndDecisions.find(x => x?.transitionId === t.id && Number.isFinite(isoMs(x.decidedAtUtc)) && isoMs(x.decidedAtUtc) <= now);
      if (decided) { result.w3EndChecks[d].decision = decided.state; continue; }
      t.transitionState = "PROPOSED_PENDING_OWNER";
      result.transitions.push(t);
      result.degrees[d] = {...result.degrees[d], transitionState: "PROPOSED_PENDING_OWNER", transitionId: t.id, ruleId: t.ruleId, kind: W3_END_KIND};
    }
    // A18 (owner rule 2026-12-02, WAVE_RULES.md section 3): every corrective leg subdivides. For a developing
    // W2/W4 card: legs.{A,B,C}.inner from closed 10m bars, and the correction-end check. A "W2/W4 complete"
    // proposal is BLOCKED until every leg's inner pattern is done and C >= 1.0 x A; even then it is a
    // proposal only (owner confirms by marking the C low; never auto-confirmed, no transition state).
    const legsArmed = now >= Date.parse(innerLegsFromUtc);
    const legViews = {}, impulseViews = {};
    if (legsArmed) result.correctionEndChecks = {};
    // Inner pivots persist next to the transition store (checkpoints from closed bars), so a leg stays
    // readable after its start bar leaves the 10m window (Sentinel F1).
    const legPath = legsArmed ? innerLegsStorePath(storePath) : null;
    const legStore = legPath ? readInnerLegsStore(legPath) : {};
    const legUpdates = {};
    if (legsArmed && nov29In && typeof nov29In === "object") for (const d of LOWER_DEGREES) {
      let v = null;
      try { v = evaluateCorrectionEndV1({card: nov29In[d], bars10m, evaluationTimeMs: now, store: legStore, updates: legUpdates}); }
      catch (e) { result.errors.push(`INNER_LEGS_ERROR:${d}:${String(e?.message || e).slice(0, 120)}`); }
      if (!v) {
        // W5 UP: an impulse card reads its inner 1-2-3-4-5 (same engine method and store); W5 end = proposal only.
        let iv = null;
        try { iv = evaluateImpulseEndV1({card: nov29In[d], bars10m, evaluationTimeMs: now, store: legStore, updates: legUpdates}); }
        catch (e) { result.errors.push(`INNER_WAVES_ERROR:${d}:${String(e?.message || e).slice(0, 120)}`); }
        if (iv) {
          impulseViews[d] = iv;
          (result.impulseEndChecks ??= {})[d] = {status: iv.w5End.status, label: iv.w5End.label, reasons: iv.w5End.reasons,
            innerStatus: iv.innerWaves.status, activeInnerWave: iv.innerWaves.activeInnerWave};
          // Owner 12/03 12:20 AZ: inner retrace (inner 2 / inner 4) from the owner or AUTO inner point; proposals only.
          let ir = null;
          if (now >= Date.parse(innerRetraceFromUtc)) try { ir = evaluateInnerRetraceV1({card: nov29In[d], innerWaves: iv.innerWaves, bars10m, evaluationTimeMs: now, store: legStore, updates: legUpdates, anchorErrors: nov29In.anchorSourceErrors ?? []}); }
          catch (e) { result.errors.push(`INNER_RETRACE_ERROR:${d}:${String(e?.message || e).slice(0, 120)}`); }
          if (ir) {
            impulseViews[d].innerRetrace = ir;
            (result.innerRetraceChecks ??= {})[d] = {status: ir.status, label: ir.label, innerWave: ir.innerWave, pivotSource: ir.pivotSource ?? null,
              ...(ir.ownerAnchorRejected ? {ownerAnchorRejected: ir.ownerAnchorRejected} : {})};
            if (ir.proposal) (result.innerRetraceEvents ??= []).push({id: ir.proposal.eventId, kind: "INNER_RETRACE", degree: d, innerWave: ir.innerWave,
              status: ir.status, label: ir.proposal.label, proposedLow: ir.proposal.proposedLow, measuredLeg: ir.measuredLeg.label,
              nextTargets: (ir.nextTargets?.levels ?? []).map(l => l.price), noExecution: true, noPermissionCreated: true});
          }
        }
        continue;
      }
      legViews[d] = v;
      const {status, label, gate, reversalTest} = v.correctionEnd;
      result.correctionEndChecks[d] = {status, label, gate, reversalTest, activeLeg: v.legs.activeLeg};
    }
    if (legPath && Object.keys(legUpdates).length) writeInnerLegsStore(legPath, mergeInnerLegsStore(legStore, legUpdates));
    root.ownerTransitions = result;
    const nov29 = root.ownerNov29LowerDegree;
    if (nov29 && typeof nov29 === "object") {
      for (const d of LOWER_DEGREES) {
        const card = nov29[d];
        if (!card || typeof card !== "object") continue;
        const s = result.degrees[d];
        card.transitionState = s.transitionState;
        card.transitionId = s.transitionId;
        card.watching = s.watching;
        card.watchStatus = s.watchStatus;
        if (s.watchLabel) { card.watchLabel = s.watchLabel; card.armedRules = s.armedRules; }
        if (impulseViews[d]) { card.innerWaves = impulseViews[d].innerWaves; card.w5End = impulseViews[d].w5End;
          if (impulseViews[d].innerRetrace) card.innerRetrace = impulseViews[d].innerRetrace; }
        if (legViews[d]) {
          card.legs = legViews[d].legs; card.correctionEnd = legViews[d].correctionEnd;
          if (card.recountFromUtc) card.correctionEnd = {...card.correctionEnd, label: markWaves(card.correctionEnd.label, d)};
          // Owner 12/03 16:19 AZ: a W2 marked by its legs (recount card). When the correction end is proposed, publish the
          // wave-3 W2 extension from the proposed C low (flagged at/above the parent cap); the owner confirms the low.
          if (card.recountFromUtc && card.cTargets && card.next && card.correctionEnd.status === "PROPOSED_NEEDS_OWNER_CONFIRM") {
            const C = card.legs.C, cLow = C?.inner?.c?.price ?? C?.extremeSoFar?.price ?? null;
            const pc = nov29.micro?.stage === "W5_UP_END_ZONE" && d === "submicro" && Number.isFinite(nov29.micro?.cap?.below) ? nov29.micro.cap.below : null;
            const lv = Number.isFinite(cLow) ? buildW3ExtensionFromW2LowV1({w1Low: card.w1?.low?.price, w1High: card.w1?.high?.price, w2Low: cLow, cap: pc,
              capLabel: pc === null ? null : `at or above the Micro ⑤ cap ${pc.toFixed(2)}`}) : [];
            if (lv.length) card.next = {status: "C_END_PROPOSED_NEEDS_OWNER_CONFIRM", cLow,
              label: `C end proposed ${cLow.toFixed(2)} (needs owner confirm): wave-3 W2 extension from the C low x W1 ${Number(card.w1.length).toFixed(2)}`, levels: lv,
              ...(pc === null ? {} : {parentCap: pc})};
          }
          // Early warning (not a kill): first closed 10m close beyond the line after the B-high bar.
          const ew = card.earlyWarningRule;
          if (ew && ew.type === "CLOSE_BELOW" && Number.isFinite(ew.price)) {
            const bMs = parseOwnerAnchorAzTimeV1(card.w2BHigh?.dateAz, card.w2BHigh?.timeAz);
            const hit = (Array.isArray(bars10m) ? bars10m : []).map(b => ({t: barTimeMs(b), c: Number(b?.close ?? b?.c)}))
              .filter(b => Number.isFinite(b.t) && Number.isFinite(b.c) && b.t + 600000 <= now && (!bMs.timeValid || b.t > bMs.ms) && b.c < ew.price)
              .sort((x, y) => x.t - y.t)[0] ?? null;
            card.earlyWarningRule = {...ew, status: hit ? "TRIGGERED" : "WATCHING", ...(hit ? {triggeredBy: {barStartUtc: iso(hit.t), close: hit.c, observedAtUtc: iso(hit.t + 600000)}} : {})};
          }
          // A18: in the A15 dual view (owner has not marked B), a confirmed swing inside B is not the B high until
          // B's inner a-b-c is done: the pullback after B's inner a is B's inner b, never the start of C.
          const s1 = card.scenarios?.w4AbcBuilding;
          if (s1 && !s1.bOwner && s1.bHigh && !s1.bHigh.locked && !legCompleteAllowedV1(card.legs.B)) {
            s1.cTargets = {...s1.cTargets, status: "B_NOT_COMPLETE_INNER_PATTERN", provisionalLevels: s1.cTargets?.levels ?? [], levels: [],
              label: "C targets wait until B's inner a-b-c is done (owner rule 12/02): the pullback inside B is B's inner b, not C"};
            s1.bHigh = {...s1.bHigh, innerLegGate: "B_INNER_PATTERN_INCOMPLETE",
              label: `B high so far ${s1.bHigh.price.toFixed(2)} (B not complete: inner pattern not done)`};
          }
        }
        if (s.transitionState === "PROPOSED_PENDING_OWNER") {
          const t = result.transitions.find(x => x.id === s.transitionId);
          card.ownerCountStatus = t.kind === W3_END_KIND ? "W3_END_PROPOSED" : "INVALIDATED";
          card.invalidation = t.invalidation;
          card.proposedAlternate = alternateCard(t, Number(card.w1?.length), card);
        } else {
          card.ownerCountStatus = "CURRENT";
          card.proposedAlternate = null;
          // Owner-confirmed COUNT_INVALID / W2_EXTENDING (follow-up to #481): from the decision on, and
          // only while the count it was confirmed on is still the one shown (resultAnchorIds), keep the
          // confirmed alternate on the card. A recount (new W2-low slice) ends it.
          const rule = s.transitionState === "CONFIRMED" ? rules.find(r => r?.id === s.ruleId) : null;
          const type = rule?.alternate?.type;
          if (type === "COUNT_INVALID" || type === "W2_EXTENDING") {
            card.confirmedAlternate = {
              alternateType: type, label: rule.alternate.label, transitionId: s.transitionId,
              decidedOn: rule.decidedOn ?? null, decidedAtUtc: rule.decidedAtUtc ?? null,
              structuralReference: rule.alternate.structuralReference ?? null,
              watchLevels: (rule.alternate.watchLevels ?? []).map(l => ({key: l.key, ratio: Number.isFinite(l.ratio) ? l.ratio : null, label: l.label,
                price: l.price, status: "WATCH", provisional: true, levelType: "OWNER_CONFIRMED_WATCH_LEVEL", notWaveEnding: true})),
              recountPending: type === "COUNT_INVALID", noExecution: true, noPermissionCreated: true,
            };
            if (type === "COUNT_INVALID") {
              // The owner count is invalid: no W3 targets until the owner marks a recount.
              card.ownerCountStatus = "INVALIDATED_CONFIRMED";
              card.invalidatedCountLevels = Array.isArray(card.levels) ? card.levels : [];
              card.levels = [];
              if (Array.isArray(card.retracementLevels)) { card.invalidatedRetracementLevels = card.retracementLevels; card.retracementLevels = []; }
              card.structuralReference = rule.alternate.structuralReference;
              card.structuralReferenceLabel = "Owner structural reference after the count was invalidated (recount pending)";
              card.earlyWarning = null;
            }
          }
        }
      }
      nov29.transitionStates = Object.fromEntries(LOWER_DEGREES.map(d => [d, result.degrees[d].transitionState]));
    }
    return root;
  } catch (error) {
    const message = String(error?.message || error);
    console.warn(`[engine22 A11] transition layer error: ${message}`);
    try { return {...currentWavelength, transitionLayerError: message}; } catch { return currentWavelength; }
  }
}

export function defaultTransitionStorePath(touchStorePath) {
  if (process.env.ENGINE22_TRANSITION_STATE_PATH) return process.env.ENGINE22_TRANSITION_STATE_PATH;
  if (typeof touchStorePath === "string" && path.isAbsolute(touchStorePath)) return path.join(path.dirname(touchStorePath), DEFAULT_TRANSITION_STORE_NAME);
  return null;
}
