// Engine 22 A11 Part 2 (issue #479): auto-transition on owner count invalidation.
// Owner decision 2026-12-01 (Option A): when a CLOSED bar breaks the kill rule of an owner
// count, show the owner's pre-registered alternate at once as PROPOSED_PENDING_OWNER and let
// the owner confirm or reject it. Nothing is auto-confirmed.
// Research only: noExecution, noPermissionCreated. Never throws. No lookahead: a bar counts
// only once it has closed (bar start + 10m <= evaluation time), and a stored proposal is
// visible only at or after the moment it was observed.
import fs from "node:fs";
import path from "node:path";
import {getOwnerAnchors, parseOwnerAnchorAzTimeV1} from "../anchors/readOwnerAnchorsV1.js";

export const OWNER_TRANSITIONS_SCHEMA = "engine22.ownerTransitions.v1";
export const TRANSITION_STATES = Object.freeze(["CURRENT", "PROPOSED_PENDING_OWNER", "CONFIRMED"]);
// States a rule can carry in owner-anchors.json. REJECTED shows as CURRENT on the cards.
export const RULE_STATES = Object.freeze(["CURRENT", "CONFIRMED", "REJECTED"]);
export const KILL_RULE_TYPES = Object.freeze(["CLOSE_ABOVE", "CLOSE_BELOW"]);
export const ALTERNATE_TYPES = Object.freeze(["W2_COMPLETE_W3_UP"]);
// Owner rule 2026-12-01 11:25 AZ: degrees nest; five Submicro waves make one Micro wave.
export const NESTING_RULE = "FIVE_SUBMICRO_WAVES_MAKE_ONE_MICRO_WAVE";
export const nestingRuleId = parentWave => `nest-submicro-w5-micro-${String(parentWave).toLowerCase()}`;
export const PROPOSED_LABEL = "ALTERNATE PROPOSED, needs owner confirm";
export const DEFAULT_TRANSITION_STORE_NAME = "engine22-owner-transitions.json";
const TIMEFRAME_MS = {"10m": 600000};
const LOWER_DEGREES = ["micro", "submicro"];
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{3})?)?Z$/;
const ID_RE = /^[a-z0-9-]+$/;
const tick = x => Math.round(x * 4) / 4;
const isTick = x => typeof x === "number" && Number.isFinite(x) && x > 0 && Number.isInteger(x * 4);
const iso = ms => new Date(ms).toISOString();
const AZ_OFFSET_MS = 7 * 3600000;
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
    if (!k || !KILL_RULE_TYPES.includes(k.type) || !TIMEFRAME_MS[k.timeframe] || !isTick(k.price)) e.push("KILL_RULE_INVALID");
    const a = r.alternate;
    if (!a || !ALTERNATE_TYPES.includes(a.type) || typeof a.label !== "string" || !a.label.trim()) e.push("ALTERNATE_INVALID");
    else {
      const w2 = a.w2Low;
      if (!w2 || !isTick(w2.price) || !parseOwnerAnchorAzTimeV1(w2.dateAz, w2.timeAz).timeValid) e.push("ALTERNATE_W2_LOW_INVALID");
      if (a.earlyWarningPrice !== undefined && a.earlyWarningPrice !== null && !(isTick(a.earlyWarningPrice) && a.earlyWarningPrice > (w2?.price ?? Infinity))) e.push("ALTERNATE_EARLY_WARNING_INVALID");
      if (a.anchorsOnConfirm !== undefined && !Array.isArray(a.anchorsOnConfirm)) e.push("ANCHORS_ON_CONFIRM_INVALID");
      if (a.supersedeOnConfirm !== undefined && !(Array.isArray(a.supersedeOnConfirm) && a.supersedeOnConfirm.every(x => typeof x === "string"))) e.push("SUPERSEDE_ON_CONFIRM_INVALID");
    }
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
    alternate: {type: rule.alternate.type, label: rule.alternate.label, w2Low: {...rule.alternate.w2Low},
      earlyWarningPrice: rule.alternate.earlyWarningPrice ?? null},
  };
}

// Store: {schema, transitions: {<id>: transition}}. Fail-soft; never throws.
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
  } catch { return false; }
}
const validStored = t => t && typeof t === "object" && typeof t.id === "string" && typeof t.ruleId === "string" &&
  Number.isFinite(Date.parse(t.invalidation?.observedAtUtc)) && Number.isFinite(Date.parse(t.invalidation?.barStartUtc));

// Nesting (owner rule 12/01): when the owner-marked Submicro W5 end completes the Submicro
// sequence inside a Micro wave, propose "that Micro wave complete; next Micro wave" to the owner.
// Derived from owner anchors only (no price rule), observable from the later of the W5 end time
// and the anchor's publish time. Decisions are recorded in owner-anchors.json nestingDecisions[].
const NEXT_WAVE = {W1: "W2", W2: "W3", W3: "W4", W4: "W5", W5: "NEXT CYCLE"};
// Input: the owner-marked submicro.w5.end card anchor (parentWave, parentWaveStart, direction).
export function evaluateNestingV1({w5End = null, decisions = [], evaluationTimeMs = null} = {}) {
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  if (!w5End || !isTick(w5End.price) || !w5End.parentWaveStart || !/^W[1-5]$/.test(String(w5End.parentWave ?? ""))) return null;
  const endAt = parseOwnerAnchorAzTimeV1(w5End.dateAz, w5End.timeAz);
  if (!endAt.timeValid) return null;
  const published = w5End.publishFromUtc ? Date.parse(w5End.publishFromUtc) : endAt.ms;
  const observed = Math.max(endAt.ms, Number.isFinite(published) ? published : Infinity);
  if (!(observed <= now)) return null;
  const parentWave = w5End.parentWave, start = w5End.parentWaveStart;
  const end = {price: w5End.price, dateAz: w5End.dateAz, timeAz: w5End.timeAz};
  const id = transitionIdOf(nestingRuleId(parentWave), endAt.ms);
  const decision = (Array.isArray(decisions) ? decisions : []).find(d => d?.transitionId === id);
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
  return {transition: t, decision: decision?.state ?? null};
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
function alternateCard(transition, w1Length) {
  if (transition.kind === "NESTING") return nestingAlternateCard(transition);
  const w2 = transition.alternate.w2Low;
  return {
    label: PROPOSED_LABEL, transitionId: transition.id, ownerConfirmRequired: true, confirmed: false,
    alternateLabel: transition.alternate.label, invalidation: transition.invalidation,
    activeWave: "W3", direction: "UP", stage: "W3_UP_PROPOSED_PENDING_OWNER",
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
export function evaluateOwnerTransitionsV1({rules = [], bars10m = [], evaluationTimeMs = null, storePath = null} = {}) {
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  const {rules: valid, errors} = validateTransitionRules(rules);
  const disk = typeof storePath === "string" && path.isAbsolute(storePath) ? readStore(storePath) : {};
  const updates = {};
  const transitions = [];
  const degrees = Object.fromEntries(LOWER_DEGREES.map(d => [d, {transitionState: "CURRENT", transitionId: null}]));
  for (const rule of valid) {
    if (rule.state === "CONFIRMED") {
      for (const d of rule.degrees) if (degrees[d].transitionState !== "PROPOSED_PENDING_OWNER") degrees[d] = {transitionState: "CONFIRMED", transitionId: rule.confirmedTransitionId ?? rule.id,
        confirmedOn: rule.decidedOn ?? null, ruleId: rule.id};
      continue;
    }
    if (rule.state === "REJECTED") continue; // owner rejected: the owner count stays CURRENT
    // CURRENT rule: look for a kill in the bars, else a stored kill that is visible now.
    const kill = findKillBar(rule, bars10m, now);
    let t = kill ? makeTransition(rule, kill) : null;
    if (!t) {
      const stored = Object.values(disk).filter(x => validStored(x) && x.ruleId === rule.id &&
        Date.parse(x.invalidation.observedAtUtc) <= now && Date.parse(x.invalidation.barStartUtc) >= Date.parse(rule.watchFromUtc))
        .sort((a, b) => Date.parse(a.invalidation.barStartUtc) - Date.parse(b.invalidation.barStartUtc));
      t = stored[0] ? structuredClone(stored[0]) : null;
    }
    if (!t) continue;
    t.transitionState = "PROPOSED_PENDING_OWNER";
    transitions.push(t);
    updates[t.id] = t;
    for (const d of rule.degrees) if (degrees[d].transitionState !== "PROPOSED_PENDING_OWNER")
      degrees[d] = {transitionState: "PROPOSED_PENDING_OWNER", transitionId: t.id, ruleId: rule.id};
  }
  if (Object.keys(updates).some(id => JSON.stringify(disk[id]) !== JSON.stringify(updates[id])) && typeof storePath === "string" && path.isAbsolute(storePath))
    writeStore(storePath, {...disk, ...updates});
  return {schema: OWNER_TRANSITIONS_SCHEMA, evaluatedAt: iso(now), transitions, degrees, errors,
    noExecution: true, noPermissionCreated: true, engine6PermissionUnchanged: true};
}

// Snapshot layer: adds `ownerTransitions` and per-degree `transitionState` on the Nov 29
// Micro/Submicro cards. Input is never mutated. Never throws.
export function applyOwnerTransitionsV1({currentWavelength = null, bars10m = [], evaluationTimeMs = null, storePath = null, ownerAnchors = null} = {}) {
  try {
    if (!currentWavelength || typeof currentWavelength !== "object") return currentWavelength;
    const anchors = ownerAnchors ?? getOwnerAnchors();
    const rules = anchors?.document?.transitionRules ?? [];
    const result = evaluateOwnerTransitionsV1({rules, bars10m, evaluationTimeMs, storePath});
    const root = structuredClone(currentWavelength);
    // Nesting rule: Submicro W5 complete -> propose the next Micro wave (owner confirms).
    const nest = evaluateNestingV1({w5End: anchors?.cardAnchors?.["submicro.w5.end"] ?? null,
      decisions: anchors?.document?.nestingDecisions ?? [], evaluationTimeMs});
    if (nest) {
      if (nest.decision === "CONFIRMED") {
        if (result.degrees.micro.transitionState !== "PROPOSED_PENDING_OWNER")
          result.degrees.micro = {transitionState: "CONFIRMED", transitionId: nest.transition.id, ruleId: nest.transition.ruleId, kind: "NESTING"};
      } else if (nest.decision !== "REJECTED" && result.degrees.micro.transitionState !== "PROPOSED_PENDING_OWNER") {
        const t = {...nest.transition, transitionState: "PROPOSED_PENDING_OWNER"};
        result.transitions.push(t);
        result.degrees.micro = {transitionState: "PROPOSED_PENDING_OWNER", transitionId: t.id, ruleId: t.ruleId, kind: "NESTING"};
      }
    }
    root.ownerTransitions = result;
    const nov29 = root.ownerNov29LowerDegree;
    if (nov29 && typeof nov29 === "object") {
      for (const d of LOWER_DEGREES) {
        const card = nov29[d];
        if (!card || typeof card !== "object") continue;
        const s = result.degrees[d];
        card.transitionState = s.transitionState;
        card.transitionId = s.transitionId;
        if (s.transitionState === "PROPOSED_PENDING_OWNER") {
          const t = result.transitions.find(x => x.id === s.transitionId);
          card.ownerCountStatus = "INVALIDATED";
          card.invalidation = t.invalidation;
          card.proposedAlternate = alternateCard(t, Number(card.w1?.length));
        } else {
          card.ownerCountStatus = "CURRENT";
          card.proposedAlternate = null;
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
