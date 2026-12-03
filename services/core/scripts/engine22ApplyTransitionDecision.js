#!/usr/bin/env node
// Engine 22 A11 Part 2: apply the owner's `confirm` / `reject` to a proposed transition.
// Run by .github/workflows/engine22-transition-confirm.yml on issue comments. It only edits
// services/core/data/engine22/owner-anchors.json in the checkout; the workflow then opens a PR
// labeled for owner merge. Never merges, never deploys, never touches a secret.
//
// Acts only when: the comment author AND the issue author are the owner, the issue is not a
// PR, and the comment body is exactly `confirm` or `reject` (surrounding whitespace and letter
// case ignored, nothing else). The issue supplies only the transition id; the anchor changes
// come from the rule pre-registered in owner-anchors.json.
import {readFileSync, writeFileSync, appendFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {validateOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE, parseOwnerAnchorAzTimeV1} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {validateTransitionRules, transitionIdOf, nestingRuleId} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {parseW3EndRuleId, W3_END_RULE_PREFIX} from "../logic/engine22/transition/evaluateW3EndProposalV1.js";

// Contract roll (Dec 2026): a new anchor carries the contract of the prices it came from. Kill rules and
// W3-end tests only fire when the bars and the owner levels are in the same contract (roll guard), so
// the first defined of: the rule's sourceContract, the related anchor's, the roll's fromContract.
const contractOf = (doc, ...cands) => cands.find(c => typeof c === "string" && c) ?? doc?.contractRoll?.fromContract ?? "ESZ6";

export const OWNER_LOGIN = "bfrye1973";
export const OWNER_MERGE_LABEL = "owner-merge";
const MARKER_RE = /Engine 22 transition:\s*([a-z0-9-]+@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)/;
const TITLE_RE = /^E22 transition ([a-z0-9-]+@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\s*$/;
const AZ_OFFSET_MS = 7 * 3600000;

export function parseDecisionComment(body) {
  if (typeof body !== "string") return null;
  const t = body.trim().toLowerCase();
  return t === "confirm" || t === "reject" ? t : null;
}

export function isOwnerEvent({commentAuthor, issueAuthor, isPullRequest} = {}) {
  return commentAuthor === OWNER_LOGIN && issueAuthor === OWNER_LOGIN && !isPullRequest;
}

export function parseTransitionId({title = "", body = ""} = {}) {
  const fromBody = MARKER_RE.exec(String(body ?? ""))?.[1] ?? null;
  const fromTitle = TITLE_RE.exec(String(title ?? "").trim())?.[1] ?? null;
  if (fromBody && fromTitle && fromBody !== fromTitle) return null; // ambiguous: do nothing
  return fromBody ?? fromTitle;
}

const azDate = ms => new Date(ms - AZ_OFFSET_MS).toISOString().slice(0, 10);
const priceId = p => p.toFixed(2).replace(".", "_");

// Pure: returns {ok, doc, errors, summary}. Never mutates the input document.
export function applyTransitionDecision(input, {transitionId, decision, decidedAtMs, issueNumber = null} = {}) {
  const errors = [];
  if (!["confirm", "reject"].includes(decision)) return {ok: false, errors: ["DECISION_INVALID"]};
  if (typeof transitionId !== "string" || !transitionId.includes("@")) return {ok: false, errors: ["TRANSITION_ID_INVALID"]};
  if (!Number.isFinite(decidedAtMs)) return {ok: false, errors: ["DECIDED_AT_INVALID"]};
  const doc = structuredClone(input);
  const [ruleId, barIso] = transitionId.split("@");
  const barMs = Date.parse(barIso);
  if (ruleId.startsWith("nest-")) return applyNestingDecision(doc, {ruleId, barMs, transitionId, decision, decidedAtMs, issueNumber});
  if (ruleId.startsWith(W3_END_RULE_PREFIX)) return applyW3EndDecision(doc, {ruleId, barMs, transitionId, decision, decidedAtMs, issueNumber});
  const rule = (doc.transitionRules ?? []).find(r => r.id === ruleId);
  if (!rule) return {ok: false, errors: ["RULE_NOT_FOUND"]};
  if (validateTransitionRules([rule]).errors.length) return {ok: false, errors: ["RULE_INVALID"]};
  if (rule.state !== "CURRENT") return {ok: false, errors: [`RULE_ALREADY_${rule.state}`]};
  if (!Number.isFinite(barMs) || transitionIdOf(ruleId, barMs) !== transitionId || barMs < Date.parse(rule.watchFromUtc) || barMs > decidedAtMs)
    return {ok: false, errors: ["TRANSITION_BAR_INVALID"]};
  const day = azDate(decidedAtMs), decidedIso = new Date(decidedAtMs).toISOString();
  const source = `Owner ${decision} ${day}; issue #${issueNumber ?? "?"}; transition ${transitionId}`;
  rule.state = decision === "confirm" ? "CONFIRMED" : "REJECTED";
  rule.decidedOn = day;
  rule.decidedAtUtc = decidedIso;
  rule.decisionSource = source;
  rule[decision === "confirm" ? "confirmedTransitionId" : "rejectedTransitionId"] = transitionId;
  const changed = [];
  if (decision === "confirm" && rule.alternate.type !== "W2_COMPLETE_W3_UP") {
    // W2_EXTENDING: the W2 low was not the end -> the degree's CURRENT W2-low slice ends at the
    // decision (card back to W2 developing from then on). COUNT_INVALID: decision recorded only; the
    // owner marks the recount. Earlier slices and card roles are never changed.
    for (const degree of rule.degrees) {
      if (rule.alternate.type === "W3_EXTENDING") {
        // A14: the owner W3 high was not the end -> its CURRENT slice ends at the decision (card back to W3 UP).
        const prev = doc.anchors.find(a => a.cardRole === `${degree}.w3.high` && a.supersededFromUtc === undefined && a.status === "OWNER_APPROVED");
        if (!prev || prev.id !== rule.countAnchorIds?.[degree]) { errors.push(`COUNT_ANCHOR_NOT_CURRENT:${degree}`); continue; }
        prev.status = "SUPERSEDED";
        prev.supersededFromUtc = decidedIso;
        prev.supersededBy = rule.id;
        prev.supersededOn = day;
        prev.supersededReason = `Owner confirmed transition ${transitionId}: ${rule.alternate.label}.`;
        changed.push(prev.id);
      }
      if (rule.alternate.type === "W4_EXTENDING") {
        // W5 UP: the owner W4 low was not the end -> its CURRENT slice ends at the decision (card back to W4).
        const prev = doc.anchors.find(a => a.cardRole === `${degree}.w4.low` && a.supersededFromUtc === undefined && a.status === "OWNER_APPROVED");
        if (!prev || prev.id !== rule.countAnchorIds?.[degree]) { errors.push(`COUNT_ANCHOR_NOT_CURRENT:${degree}`); continue; }
        prev.status = "SUPERSEDED";
        prev.supersededFromUtc = decidedIso;
        prev.supersededBy = rule.id;
        prev.supersededOn = day;
        prev.supersededReason = `Owner confirmed transition ${transitionId}: ${rule.alternate.label}.`;
        changed.push(prev.id);
      }
      if (rule.alternate.type === "W2_EXTENDING") {
        const prev = doc.anchors.find(a => a.cardRole === `${degree}.w2.low` && a.supersededFromUtc === undefined && a.status === "OWNER_APPROVED");
        if (!prev || prev.id !== rule.countAnchorIds?.[degree]) { errors.push(`COUNT_ANCHOR_NOT_CURRENT:${degree}`); continue; }
        prev.status = "SUPERSEDED";
        prev.supersededFromUtc = decidedIso;
        prev.supersededBy = rule.id;
        prev.supersededOn = day;
        prev.supersededReason = `Owner confirmed transition ${transitionId}: ${rule.alternate.label}.`;
        changed.push(prev.id);
      }
    }
    // W3_EXTENDING: the count shown after the decision is the W2-low count again.
    const w2Current = d => doc.anchors.find(a => a.cardRole === `${d}.w2.low` && a.supersededFromUtc === undefined && a.status === "OWNER_APPROVED")?.id ?? null;
    // W4_EXTENDING: the count shown after the decision is the W3-high (W4) count again.
    const w3Current = d => doc.anchors.find(a => a.cardRole === `${d}.w3.high` && a.supersededFromUtc === undefined && a.status === "OWNER_APPROVED")?.id ?? null;
    rule.resultAnchorIds = Object.fromEntries(rule.degrees.map(d => [d, rule.alternate.type === "W2_EXTENDING" ? null
      : rule.alternate.type === "W3_EXTENDING" ? w2Current(d) : rule.alternate.type === "W4_EXTENDING" ? w3Current(d) : (rule.countAnchorIds?.[d] ?? null)]));
  }
  if (decision === "confirm" && rule.alternate.type === "W2_COMPLETE_W3_UP") {
    const alt = rule.alternate;
    const newIds = [];
    for (const degree of rule.degrees) {
      const role = `${degree}.w2.low`;
      const id = `${degree}-w2-low-${day}`;
      if (doc.anchors.some(a => a.id === id)) { errors.push(`ANCHOR_EXISTS:${id}`); continue; }
      // Point in time (review M1): supersede the CURRENT slice of the role (never an older one) from
      // the decision moment; it keeps its card role so Replay before the decision still shows it.
      const prev = doc.anchors.find(a => a.cardRole === role && a.supersededFromUtc === undefined && a.status === "OWNER_APPROVED");
      if (prev) {
        // decisionDate is left alone (it feeds past cards); supersededOn records the day.
        prev.status = "SUPERSEDED";
        prev.supersededFromUtc = decidedIso;
        prev.supersededBy = id;
        prev.supersededOn = day;
        changed.push(prev.id);
      }
      const w2At = parseOwnerAnchorAzTimeV1(alt.w2Low.dateAz, alt.w2Low.timeAz);
      if (!(w2At.ms <= decidedAtMs)) { errors.push(`W2_AFTER_DECISION:${id}`); continue; }
      doc.anchors.push({
        id, degree, wave: "W2 low (W2 complete; W3 UP)", cardRole: role,
        price: alt.w2Low.price, dateAz: alt.w2Low.dateAz, timeAz: alt.w2Low.timeAz, basis: "UNVERIFIED",
        sourceContract: contractOf(doc, rule.sourceContract, prev?.sourceContract),
        source, sourceId: `OWNER_${day.replaceAll("-", "")}_${degree.toUpperCase()}_W2_COMPLETE_${priceId(alt.w2Low.price)}`,
        decisionDate: day, status: "OWNER_APPROVED",
        ...(alt.earlyWarningPrice != null ? {earlyWarningPrice: alt.earlyWarningPrice} : {}),
        publishFromUtc: decidedIso, // = the superseded slice's supersededFromUtc (contiguous)
        transitionId, note: `Owner confirmed transition ${transitionId}: ${alt.label}.`,
      });
      newIds.push(id);
    }
    for (const sid of alt.supersedeOnConfirm ?? []) {
      const a = doc.anchors.find(x => x.id === sid);
      if (!a) { errors.push(`SUPERSEDE_TARGET_MISSING:${sid}`); continue; }
      if (a.status === "SUPERSEDED") continue;
      // decisionDate is left alone (it feeds past cards); supersededOn records the day (re-review M1).
      a.status = "SUPERSEDED";
      a.supersededBy = newIds.join(",") || null;
      a.supersededOn = day;
      // A card-role anchor keeps its role and ends at the decision moment (never deleted).
      if (a.cardRole && a.supersededFromUtc === undefined) a.supersededFromUtc = decidedIso;
      changed.push(sid);
    }
    // The count this confirmation produced (per degree), so the CONFIRMED state never carries over
    // to a later count (review M5).
    rule.resultAnchorIds = Object.fromEntries(rule.degrees.map((d, i) => [d, newIds.find(x => x.startsWith(`${d}-w2-low-`)) ?? null]));
    changed.push(...newIds);
  }
  doc.updatedAz = day;
  const v = validateOwnerAnchors(doc);
  const vr = validateTransitionRules(doc.transitionRules);
  errors.push(...v.errors, ...vr.errors);
  if (errors.length) return {ok: false, errors};
  return {ok: true, doc, errors: [], summary: {ruleId, transitionId, decision, state: rule.state, decidedOn: day, changedAnchors: changed}};
}

// Nesting rule (owner 12/01: 5 Submicro waves = 1 Micro wave). The transition comes from the
// owner-marked submicro.w5.end anchor. Confirm: record the decision and add the Micro wave-end
// anchor (OWNER_APPROVED, no card role; the owner marks the next Micro wave's card anchors).
// Reject: record the decision only.
function applyNestingDecision(doc, {ruleId, barMs, transitionId, decision, decidedAtMs, issueNumber}) {
  const end = doc.anchors.find(a => a.cardRole === "submicro.w5.end" && a.status === "OWNER_APPROVED");
  if (!end) return {ok: false, errors: ["W5_END_ANCHOR_NOT_FOUND"]};
  const endAt = parseOwnerAnchorAzTimeV1(end.dateAz, end.timeAz);
  if (nestingRuleId(end.parentWave) !== ruleId || !endAt.timeValid || endAt.ms !== barMs || transitionIdOf(ruleId, barMs) !== transitionId || barMs > decidedAtMs)
    return {ok: false, errors: ["TRANSITION_BAR_INVALID"]};
  doc.nestingDecisions = Array.isArray(doc.nestingDecisions) ? doc.nestingDecisions : [];
  if (doc.nestingDecisions.some(d => d.transitionId === transitionId)) return {ok: false, errors: ["NESTING_ALREADY_DECIDED"]};
  const day = azDate(decidedAtMs);
  const source = `Owner ${decision} ${day}; issue #${issueNumber ?? "?"}; transition ${transitionId}`;
  doc.nestingDecisions.push({transitionId, state: decision === "confirm" ? "CONFIRMED" : "REJECTED", decidedOn: day,
    decidedAtUtc: new Date(decidedAtMs).toISOString(), decisionSource: source, nestingRule: "FIVE_SUBMICRO_WAVES_MAKE_ONE_MICRO_WAVE"});
  const changed = [];
  if (decision === "confirm") {
    const wave = String(end.parentWave);
    const id = `micro-${wave.toLowerCase()}-end-${day}`;
    if (doc.anchors.some(a => a.id === id)) return {ok: false, errors: [`ANCHOR_EXISTS:${id}`]};
    doc.anchors.push({id, degree: "micro", wave: `${wave} ${end.direction === "DOWN" ? "low" : "high"} (${wave} complete; 5 Submicro waves)`,
      price: end.price, dateAz: end.dateAz, timeAz: end.timeAz, basis: "UNVERIFIED", sourceContract: contractOf(doc, end.sourceContract), source,
      sourceId: `OWNER_${day.replaceAll("-", "")}_MICRO_${wave}_END_${priceId(end.price)}`, decisionDate: day, status: "OWNER_APPROVED",
      transitionId, note: `Owner confirmed: Micro ${wave} complete (nesting rule). Next Micro wave anchors to be marked by the owner.`});
    changed.push(id);
  }
  doc.updatedAz = day;
  const errors = [...validateOwnerAnchors(doc).errors, ...validateTransitionRules(doc.transitionRules).errors];
  if (errors.length) return {ok: false, errors};
  return {ok: true, doc, errors: [], summary: {ruleId, transitionId, decision, state: decision === "confirm" ? "CONFIRMED" : "REJECTED", decidedOn: day, changedAnchors: changed}};
}

// A14: automatic W3-end proposal (id w3-end-<degree>-<price>@<bar start>). Confirm: record the decision
// and add the owner W3-high anchor (card role <degree>.w3.high, from the decision on; time = the 10m bar
// start of the high, AZ). Reject: record the decision only (that proposal is not shown again).
function applyW3EndDecision(doc, {ruleId, barMs, transitionId, decision, decidedAtMs, issueNumber}) {
  const parsed = parseW3EndRuleId(ruleId);
  if (!parsed || !Number.isFinite(barMs) || transitionIdOf(ruleId, barMs) !== transitionId || barMs > decidedAtMs) return {ok: false, errors: ["TRANSITION_BAR_INVALID"]};
  doc.w3EndDecisions = Array.isArray(doc.w3EndDecisions) ? doc.w3EndDecisions : [];
  if (doc.w3EndDecisions.some(d => d.transitionId === transitionId)) return {ok: false, errors: ["W3_END_ALREADY_DECIDED"]};
  const {degree, price} = parsed, role = `${degree}.w3.high`;
  if (doc.anchors.some(a => a.cardRole === role && a.supersededFromUtc === undefined && a.status === "OWNER_APPROVED")) return {ok: false, errors: ["W3_HIGH_ALREADY_MARKED"]};
  const day = azDate(decidedAtMs), decidedIso = new Date(decidedAtMs).toISOString();
  const source = `Owner ${decision} ${day}; issue #${issueNumber ?? "?"}; transition ${transitionId}`;
  doc.w3EndDecisions.push({transitionId, state: decision === "confirm" ? "CONFIRMED" : "REJECTED", decidedOn: day, decidedAtUtc: decidedIso, decisionSource: source});
  const changed = [];
  if (decision === "confirm") {
    const az = new Date(barMs - AZ_OFFSET_MS).toISOString();
    const id = `${degree}-w3-high-${day}`;
    if (doc.anchors.some(a => a.id === id)) return {ok: false, errors: [`ANCHOR_EXISTS:${id}`]};
    doc.anchors.push({id, degree, wave: "W3 high (W3 complete; W4 DOWN started)", cardRole: role, price,
      dateAz: az.slice(0, 10), timeAz: az.slice(11, 16), basis: "UNVERIFIED",
      sourceContract: contractOf(doc, doc.anchors.find(a => a.cardRole === `${degree}.w2.low` && a.supersededFromUtc === undefined && a.status === "OWNER_APPROVED")?.sourceContract), source,
      sourceId: `OWNER_${day.replaceAll("-", "")}_${degree.toUpperCase()}_W3_HIGH_${priceId(price)}`, decisionDate: day, status: "OWNER_APPROVED",
      publishFromUtc: decidedIso, transitionId,
      note: `Owner confirmed the automatic W3-end proposal ${transitionId}: W3 complete at ${price.toFixed(2)}, W4 DOWN. Time = start of the 10m bar that made the high.`});
    changed.push(id);
  }
  doc.updatedAz = day;
  const errors = [...validateOwnerAnchors(doc).errors, ...validateTransitionRules(doc.transitionRules).errors];
  if (errors.length) return {ok: false, errors};
  return {ok: true, doc, errors: [], summary: {ruleId, transitionId, decision, state: decision === "confirm" ? "CONFIRMED" : "REJECTED", decidedOn: day, changedAnchors: changed}};
}

export function runFromEnv(env = process.env, {filePath = DEFAULT_OWNER_ANCHORS_FILE, log = s => process.stdout.write(s + "\n"), nowMs = Date.now()} = {}) {
  const decision = parseDecisionComment(env.COMMENT_BODY);
  const owner = isOwnerEvent({commentAuthor: env.COMMENT_AUTHOR, issueAuthor: env.ISSUE_AUTHOR, isPullRequest: env.IS_PULL_REQUEST === "true"});
  if (!owner || !decision) { log(JSON.stringify({ok: false, ignored: true, reason: !owner ? "NOT_OWNER" : "NOT_EXACT_DECISION"})); return {ok: false, ignored: true}; }
  const transitionId = parseTransitionId({title: env.ISSUE_TITLE, body: env.ISSUE_BODY});
  if (!transitionId) { log(JSON.stringify({ok: false, reason: "NO_TRANSITION_ID"})); return {ok: false}; }
  const doc = JSON.parse(readFileSync(filePath, "utf8"));
  const res = applyTransitionDecision(doc, {transitionId, decision, decidedAtMs: nowMs, issueNumber: env.ISSUE_NUMBER ?? null});
  if (!res.ok) { log(JSON.stringify({ok: false, transitionId, errors: res.errors})); return res; }
  writeFileSync(filePath, JSON.stringify(res.doc, null, 2) + "\n");
  const s = res.summary;
  const out = {
    ok: true, ...s,
    branch: `engine22-transition-${decision}-${s.ruleId}-${s.decidedOn}`.slice(0, 120),
    title: `Engine 22: owner ${decision}s transition ${s.transitionId}`,
  };
  log(JSON.stringify(out));
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `ok=true\nbranch=${out.branch}\ntitle=${out.title}\ndecision=${decision}\n`);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = runFromEnv();
  process.exitCode = res.ok || res.ignored ? 0 : 1;
}
