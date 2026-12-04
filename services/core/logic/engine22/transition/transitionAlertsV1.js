// Engine 22 A11 Part 2: one Pushover alert per proposed owner-count transition.
// Behind ENGINE22_TRANSITION_ALERTS_ENABLED (default OFF). Uses the existing
// logic/alerts/pushover.js, so PUSHOVER_ENABLED=1 and the Pushover keys (Render env only,
// never in the repo) are needed too. Deduped by transition id (memory + small state file).
// Never throws. Research only: the alert asks the owner to confirm a wave label; it is not a
// trade signal and creates no Engine 6 permission.
import fs from "node:fs";
import path from "node:path";
import {sendPushover} from "../../alerts/pushover.js";

export const TRANSITION_ALERTS_FLAG = "ENGINE22_TRANSITION_ALERTS_ENABLED";
export const DEFAULT_REPO_URL = "https://github.com/bfrye1973/frye-market-backend";
export const ISSUE_BODY_MARKER = "Engine 22 transition:";
export const PUSHOVER_URL_MAX = 512; // Pushover limit for the supplementary URL
export const MAX_SEND_ATTEMPTS = 3;
export const LIVE_WINDOW_MS = 30 * 60000; // never alert from a Replay / past evaluation
const AZ_OFFSET_MS = 7 * 3600000;
const azHm = ms => new Date(ms - AZ_OFFSET_MS).toISOString().slice(11, 16);
const p2 = x => (typeof x === "number" && Number.isFinite(x) ? x.toFixed(2) : "?");

export function transitionAlertsEnabled(env = process.env) {
  return ["1", "true", "yes", "on"].includes(String(env?.[TRANSITION_ALERTS_FLAG] ?? "").trim().toLowerCase());
}

// Prefilled "new issue" link: the owner taps it, submits the issue, then comments `confirm` or
// `reject`. The confirm Action reads only the transition id from the issue; the anchor changes
// come from the rule pre-registered in owner-anchors.json.
export function confirmIssueUrl(transition, {repoUrl = DEFAULT_REPO_URL} = {}) {
  const title = `E22 transition ${transition.id}`;
  const body = [
    `${ISSUE_BODY_MARKER} ${transition.id}`,
    `${transition.kind === "NESTING" ? "Completed" : transition.kind === "W3_END" ? "Test passed" : "Broke"}: ${transition.invalidation.rule} (${transition.invalidation.barStartAz}, ${p2(transition.invalidation.closePrice)})`,
    `Proposed: ${transition.alternate.label}`,
    "Reply with one comment: confirm or reject",
  ].join("\n");
  const full = `${repoUrl}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  if (full.length <= PUSHOVER_URL_MAX) return full;
  const short = `${repoUrl}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(`${ISSUE_BODY_MARKER} ${transition.id}`)}`;
  return short.length <= PUSHOVER_URL_MAX ? short : `${repoUrl}/issues`;
}

// Owner 12/03 12:20 AZ: one alert per W5 inner-retrace proposal event (e.g. INNER2_COMPLETE_PROPOSED). Research only.
export function buildInnerRetraceAlert(ev) {
  const D = String(ev.degree ?? "").charAt(0).toUpperCase() + String(ev.degree ?? "").slice(1);
  return {
    title: `Engine 22: ${D} W5 inner ${ev.innerWave} complete proposed`,
    message: [
      `${D} W5: ${ev.label}.`,
      `Measured: ${ev.measuredLeg}.`,
      ...(Array.isArray(ev.nextTargets) && ev.nextTargets.length ? [`Inner ${ev.innerWave + 1} targets (provisional): ${ev.nextTargets.map(p2).join(" / ")}.`] : []),
      "Proposal for the owner and other engines; nothing is confirmed.",
      "Research only, not a trade signal.",
    ].join("\n"),
    url: `${DEFAULT_REPO_URL}/issues`,
  };
}
// Message: degree, what broke (price/time), proposed count, key levels, confirm link.
export function buildTransitionAlert(transition, cards = {}, opts = {}) {
  if (transition?.kind === "INNER_RETRACE") return buildInnerRetraceAlert(transition);
  const inv = transition.invalidation;
  const degrees = transition.degrees.map(d => d.charAt(0).toUpperCase() + d.slice(1)).join(" + ");
  const levelLines = transition.degrees.map(d => {
    const alt = cards?.[d]?.proposedAlternate;
    const targets = Array.isArray(alt?.levels) && alt.levels.length ? alt.levels.map(l => p2(l.price)).join(" / ") : "n/a";
    const what = alt?.kind === "NESTING" ? `${alt.activeWave} levels` : alt?.kind === "W3_END" ? "W4 levels" : alt?.alternateType === "W2_EXTENDING" ? "W2 support watch"
      : alt?.alternateType === "W3_EXTENDING" ? "next levels" : alt?.alternateType === "COUNT_INVALID" ? "levels" : "W3 targets";
    return `${d.charAt(0).toUpperCase() + d.slice(1)} ${what}: ${targets}`;
  });
  const w3End = transition.kind === "W3_END";
  const message = [
    w3End ? `${degrees}: W3 end test passed.` : `${degrees}: owner count broken.`,
    w3End
      ? `Test: ${inv.rule}; W3 high ${p2(inv.closePrice)} (${inv.barStartAz} bar), seen ${azHm(Date.parse(inv.observedAtUtc))} AZ.`
      : transition.kind === "NESTING"
      ? `Completed: ${inv.rule} (Submicro W5 end ${p2(inv.closePrice)} at ${inv.barStartAz}).`
      : `Broke: ${inv.rule}, close ${p2(inv.closePrice)} on the ${inv.barStartAz} bar (closed ${azHm(Date.parse(inv.observedAtUtc))} AZ).`,
    `Proposed: ${transition.alternate.label}.`,
    transition.kind === "NESTING"
      ? `Nesting rule: 5 Submicro waves make 1 Micro wave. Micro ${transition.alternate.completedWave} ${p2(transition.alternate.waveStart?.price)} -> ${p2(transition.alternate.waveEnd?.price)}.`
      : w3End ? `Hard floor (W1 high) ${p2(transition.alternate.structuralReference)}: W4 must not close below.`
      : transition.alternate.w2Low
        ? `W2 low ${p2(transition.alternate.w2Low?.price)}; early warning ${p2(transition.alternate.earlyWarningPrice)}.`
        : `Structural reference ${p2(transition.alternate.structuralReference)}.`,
    ...levelLines,
    "Needs your confirm. Open the link, submit the issue, then comment confirm or reject.",
    "Research only, not a trade signal.",
  ].join("\n");
  const title = transition.kind === "NESTING" ? `Engine 22: ${degrees} wave complete?` : w3End ? `Engine 22: ${degrees} W3 end proposed` : `Engine 22: ${degrees} count broken`;
  return {title, message, url: confirmIssueUrl(transition, opts)};
}

// Durable dedupe (review M3). State file {schema, sent: {<ruleId>: {status, transitionId, attempts,
// lastAttemptAt, nextAttemptAt}}} written with write-then-rename; a failed write is logged. Before each
// attempt the run claims "<ruleId>.attempt<N>" with O_EXCL, so two concurrent snapshot runs can never
// both send the same attempt. Dedupe key = ruleId (one alert per rule's transition, H1).
export const BACKOFF_BASE_MS = 5 * 60000;
function readSent(filePath) {
  try {
    const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return doc && typeof doc.sent === "object" && !Array.isArray(doc.sent) ? doc.sent : {};
  } catch (err) {
    if (err?.code !== "ENOENT") console.warn(`[engine22 A11] alert state unreadable (${filePath}): ${err?.message || err}`);
    return {};
  }
}
function writeSent(filePath, sent) {
  try {
    fs.mkdirSync(path.dirname(filePath), {recursive: true});
    const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({schema: "engine22.transitionAlerts.v2", sent}));
    fs.renameSync(temp, filePath);
    return true;
  } catch (err) {
    console.warn(`[engine22 A11] alert state write failed (${filePath}): ${err?.message || err}`);
    return false;
  }
}
const safeKey = k => String(k).replace(/[^a-z0-9-]/gi, "_").slice(0, 120);
// O_EXCL claim; true = this run owns the attempt. No state path -> memory-only claim.
function claim(statePath, key, attempt, nowMs) {
  if (typeof statePath !== "string" || !path.isAbsolute(statePath)) return true;
  const dir = `${statePath}.claims`;
  try {
    fs.mkdirSync(dir, {recursive: true});
    const fd = fs.openSync(path.join(dir, `${safeKey(key)}.attempt${attempt}`), "wx");
    fs.writeSync(fd, JSON.stringify({pid: process.pid, at: new Date(nowMs).toISOString()}));
    fs.closeSync(fd);
    return true;
  } catch (err) {
    if (err?.code !== "EEXIST") console.warn(`[engine22 A11] alert claim failed: ${err?.message || err}`);
    return false; // another run holds this attempt (or the claim could not be made): do not send
  }
}

// Recovery from the claim files alone (state file missing or not written): the highest claimed
// attempt counts as made at its claim time; a "<key>.sent" marker (written right after a successful
// send) means SENT. So a restart never resends a sent alert and never blocks forever (re-review).
function claimsState(statePath, key) {
  if (typeof statePath !== "string" || !path.isAbsolute(statePath)) return null;
  const dir = `${statePath}.claims`, k = safeKey(key);
  try {
    const names = fs.readdirSync(dir);
    if (names.includes(`${k}.sent`)) return {status: "SENT", attempts: 0};
    let max = 0, at = null;
    for (const n of names) {
      const m = n.startsWith(`${k}.attempt`) ? /\.attempt(\d+)$/.exec(n) : null;
      if (!m || Number(m[1]) <= max) continue;
      max = Number(m[1]);
      try { at = Date.parse(JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")).at); } catch { at = null; }
      if (!Number.isFinite(at)) try { at = fs.statSync(path.join(dir, n)).mtimeMs; } catch { at = Date.now(); }
    }
    return max ? {status: "CLAIMED", attempts: max, nextAttemptAt: new Date(at + BACKOFF_BASE_MS * 2 ** (max - 1)).toISOString()} : null;
  } catch { return null; }
}
function markSent(statePath, key) {
  if (typeof statePath !== "string" || !path.isAbsolute(statePath)) return;
  try { fs.writeFileSync(path.join(`${statePath}.claims`, `${safeKey(key)}.sent`), "", {flag: "wx"}); }
  catch (err) { if (err?.code !== "EEXIST") console.warn(`[engine22 A11] alert sent-marker write failed: ${err?.message || err}`); }
}

// Owner 12/03 19:09 AZ: before an INNER2_COMPLETE_PROPOSED (and INNER4_COMPLETE_PROPOSED) push, ask Engine 18 for an open alertable confluence cluster
// (>= 4 source types including an owner SMZ zone) that contains the last closed 10m close. If one is found Engine 18 sends
// the combined "WAVE END LIKELY" alert, so ours is skipped (SKIPPED_E18_COMBINED, kept in the dedupe so it never sends
// later). Engine 18 unreachable, slow or unreadable -> fail open: ours is sent as before.
export const E18_COMBINED_EVENT_STATUSES = Object.freeze(["INNER2_COMPLETE_PROPOSED", "INNER4_COMPLETE_PROPOSED"]); // owner 12/03: inner 4 too
export const E18_COMBINED_MIN_TYPES = 4;
export const E18_CONFLUENCE_TIMEOUT_MS = 3000;
export const SKIPPED_E18_COMBINED = "SKIPPED_E18_COMBINED";
export function e18ConfluenceUrl(env = process.env) {
  return env?.ENGINE22_E18_CONFLUENCE_URL || `${env?.CORE_BASE || "http://127.0.0.1:10000"}/api/v1/engine18/confluence?days=1`;
}
// Pure: the open alertable cluster whose band [lo, hi] contains the close, or null.
export function findE18CombinedCluster(confluence, close) {
  if (typeof close !== "number" || !Number.isFinite(close)) return null;
  for (const c of Array.isArray(confluence?.open) ? confluence.open : []) {
    const types = Array.isArray(c?.types) ? c.types : [];
    const lo = Number(c?.lo), hi = Number(c?.hi);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    if (new Set(types).size >= E18_COMBINED_MIN_TYPES && types.includes("OWNER_ZONE") && close >= lo && close <= hi) return c;
  }
  return null;
}
export async function checkE18CombinedV1({close, env = process.env, fetchImpl = globalThis.fetch, timeoutMs = E18_CONFLUENCE_TIMEOUT_MS} = {}) {
  if (typeof close !== "number" || !Number.isFinite(close)) return {combined: false, failOpen: true, reason: "NO_LAST_CLOSE"};
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  let timer = null;
  try {
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => { try { ctl?.abort(); } catch {} rej(new Error("TIMEOUT")); }, timeoutMs); });
    const res = await Promise.race([fetchImpl(e18ConfluenceUrl(env), {headers: {accept: "application/json"}, ...(ctl ? {signal: ctl.signal} : {})}), timeout]);
    if (!res?.ok) return {combined: false, failOpen: true, reason: `HTTP_${res?.status ?? "ERROR"}`};
    const body = await Promise.race([res.json(), timeout]);
    const c = findE18CombinedCluster(body, close);
    return c ? {combined: true, clusterId: c.id ?? null, band: [c.lo, c.hi], types: c.types} : {combined: false, reason: "NO_ALERTABLE_CLUSTER_AT_CLOSE"};
  } catch (err) {
    return {combined: false, failOpen: true, reason: String(err?.message || err).slice(0, 80)};
  } finally { if (timer) clearTimeout(timer); }
}

const memorySent = new Map(); // ruleId -> record
const inFlight = new Set();
export function resetTransitionAlertsForTests() { memorySent.clear(); inFlight.clear(); }

// Sends at most one alert per rule. Returns a summary; never throws.
export async function dispatchTransitionAlertsV1({
  ownerTransitions = null, cards = null, env = process.env, send = sendPushover,
  statePath = null, evaluationTimeMs = null, nowMs = Date.now(), repoUrl = DEFAULT_REPO_URL,
  lastClose = null, checkE18Combined = checkE18CombinedV1, log = console.log,
} = {}) {
  const out = {enabled: transitionAlertsEnabled(env), sent: [], skipped: [], failed: []};
  try {
    if (!out.enabled) return out;
    if (!Number.isFinite(evaluationTimeMs) || Math.abs(nowMs - evaluationTimeMs) > LIVE_WINDOW_MS) { out.skipped.push({reason: "NOT_LIVE_EVALUATION"}); return out; }
    const persist = typeof statePath === "string" && path.isAbsolute(statePath);
    const seen = new Set();
    // W5 inner-retrace proposals ride the same path (one alert per event id; never a transition state).
    const innerEvents = (Array.isArray(ownerTransitions?.innerRetraceEvents) ? ownerTransitions.innerRetraceEvents : [])
      .filter(e => e && typeof e.id === "string").map(e => ({...e, ruleId: `inner-retrace:${e.id}`, transitionState: "PROPOSED_PENDING_OWNER"}));
    for (const t of [...(Array.isArray(ownerTransitions?.transitions) ? ownerTransitions.transitions : []), ...innerEvents]) {
      if (t?.transitionState !== "PROPOSED_PENDING_OWNER" || typeof t.id !== "string") continue;
      const key = typeof t.ruleId === "string" ? t.ruleId : t.id;
      if (seen.has(key)) { out.skipped.push({id: t.id, reason: "SAME_RULE"}); continue; }
      seen.add(key);
      const disk = persist ? readSent(statePath) : {};
      // Most advanced of: state file, memory, claim files (a claim beyond the recorded attempts = made, outcome unknown).
      const recorded = disk[key] ?? memorySent.get(key);
      const claimed = persist ? claimsState(statePath, key) : null;
      const prior = recorded?.status === SKIPPED_E18_COMBINED ? recorded : recorded?.status === "SENT" || claimed?.status === "SENT" ? {status: "SENT"}
        : claimed && claimed.attempts > (recorded?.attempts ?? 0) ? claimed : recorded;
      if (prior?.status === "SENT" || prior?.status === SKIPPED_E18_COMBINED) { out.skipped.push({id: t.id, reason: prior.status === "SENT" ? "ALREADY_SENT" : SKIPPED_E18_COMBINED}); continue; }
      if ((prior?.attempts ?? 0) >= MAX_SEND_ATTEMPTS) { out.skipped.push({id: t.id, reason: "MAX_ATTEMPTS"}); continue; }
      if (prior?.nextAttemptAt && Date.parse(prior.nextAttemptAt) > nowMs) { out.skipped.push({id: t.id, reason: "BACKOFF"}); continue; }
      if (inFlight.has(key)) { out.skipped.push({id: t.id, reason: "IN_FLIGHT"}); continue; }
      const attempt = (prior?.attempts ?? 0) + 1;
      if (!claim(statePath, key, attempt, nowMs)) { out.skipped.push({id: t.id, reason: "CLAIMED_BY_OTHER_RUN"}); continue; }
      inFlight.add(key);
      try {
        if (t.kind === "INNER_RETRACE" && E18_COMBINED_EVENT_STATUSES.includes(t.status)) {
          let chk;
          try { chk = await checkE18Combined({close: lastClose, env}); } catch (err) { chk = {combined: false, failOpen: true, reason: String(err?.message || err).slice(0, 80)}; }
          if (chk?.combined) {
            const rec = {transitionId: t.id, attempts: attempt, lastAttemptAt: new Date(nowMs).toISOString(), status: SKIPPED_E18_COMBINED,
              e18ClusterId: chk.clusterId ?? null, lastClose};
            out.skipped.push({id: t.id, reason: SKIPPED_E18_COMBINED, e18ClusterId: chk.clusterId ?? null});
            try { log(`[engine22 A11] ${SKIPPED_E18_COMBINED} ${t.id} cluster=${chk.clusterId ?? "?"} close=${lastClose}`); } catch {}
            memorySent.set(key, rec); markSent(statePath, key);
            if (persist) { const latest = readSent(statePath); if (!writeSent(statePath, {...latest, [key]: rec})) out.stateWriteFailed = true; }
            continue;
          }
          if (chk?.failOpen) (out.e18FailOpen ??= []).push({id: t.id, reason: chk.reason ?? null});
        }
        let res;
        try { res = await send(buildTransitionAlert(t, cards ?? {}, {repoUrl})); } catch (err) { res = {ok: false, error: String(err?.message || err)}; }
        const base = {transitionId: t.id, attempts: attempt, lastAttemptAt: new Date(nowMs).toISOString()};
        let rec;
        if (res?.ok && !res.skipped) { rec = {...base, status: "SENT"}; out.sent.push(t.id); markSent(statePath, key); }
        else if (res?.skipped) {
          // Pushover itself disabled: not counted; release the claim so a later enable can send.
          out.skipped.push({id: t.id, reason: `PUSHOVER_${String(res.skipped).toUpperCase()}`});
          if (persist) try { fs.rmSync(path.join(`${statePath}.claims`, `${safeKey(key)}.attempt${attempt}`), {force: true}); } catch {}
          continue;
        } else {
          rec = {...base, status: "FAILED", error: String(res?.error ?? "unknown").slice(0, 200),
            nextAttemptAt: new Date(nowMs + BACKOFF_BASE_MS * 2 ** (attempt - 1)).toISOString()};
          out.failed.push(t.id);
        }
        memorySent.set(key, rec);
        if (persist) {
          const latest = readSent(statePath); // re-read: another rule may have been written meanwhile
          if (!writeSent(statePath, {...latest, [key]: rec})) out.stateWriteFailed = true;
        }
      } finally { inFlight.delete(key); }
    }
  } catch (err) {
    out.error = String(err?.message || err);
  }
  return out;
}
