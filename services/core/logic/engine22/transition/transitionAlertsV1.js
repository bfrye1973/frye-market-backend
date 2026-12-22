// Engine 22 A11 Part 2: one Pushover alert per proposed owner-count transition.
// Behind ENGINE22_TRANSITION_ALERTS_ENABLED (default OFF). Uses the existing
// logic/alerts/pushover.js, so PUSHOVER_ENABLED=1 and the Pushover keys (Render env only,
// never in the repo) are needed too. Deduped by transition id (memory + small state file).
// Never throws. Research only: the alert asks the owner to confirm a wave label; it is not a
// trade signal and creates no Engine 6 permission.
import fs from "node:fs";
import path from "node:path";
import {sendPushover} from "../../alerts/pushover.js";
import {COUNT_GATE_ALERT_KIND, buildCountGateAlert, countGateEvents} from "../gate/countGateV1.js";
import {STATUS_CHANGE_KIND, statusChangeEventsV1} from "./statusChangeAlertsV1.js";
import {STANDDOWN_EXTREME_KIND, STANDDOWN_REMINDER_KIND, standDownEventsPathFromAlerts, standDownEventsV1, recordStandDownReceiptV1, refreshStandDownAckV1} from "../gate/standDownV1.js";
import {getPushoverReceipt} from "../../alerts/pushover.js";
import {BOT_LANE_ALERT_KIND} from "../lanes/buildTwoLaneCardsV1.js";
export {STATUS_CHANGE_KIND};

export const TRANSITION_ALERTS_FLAG = "ENGINE22_TRANSITION_ALERTS_ENABLED";
export const DEFAULT_REPO_URL = "https://github.com/bfrye1973/frye-market-backend";
export const ISSUE_BODY_MARKER = "Engine 22 transition:";
export const PUSHOVER_URL_MAX = 512; // Pushover limit for the supplementary URL
export const MAX_SEND_ATTEMPTS = 3;
export const LIVE_WINDOW_MS = 30 * 60000; // never alert from a Replay / past evaluation
const AZ_OFFSET_MS = 7 * 3600000;
const azHm = ms => new Date(ms - AZ_OFFSET_MS).toISOString().slice(11, 16);
const p2 = x => (typeof x === "number" && Number.isFinite(x) ? x.toFixed(2) : "?");

export const E6_RETRY_SEC = 120; // owner 12/15: the dead-count alarm repeats every 2 min until Acknowledge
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

// Owner 12/06 10:25 AZ: phone priority for Engine 22 alerts. ENGINE22_ALERT_PRIORITY unset -> no priority is passed (the
// Pushover default applies, exactly as before). 2 = Emergency (repeats every RETRY s until acknowledged or EXPIRE s pass).
export function engine22AlertPriorityConfig(env = process.env) {
  const raw = env?.ENGINE22_ALERT_PRIORITY;
  const num = (v, d) => { const n = Number(v); return v === undefined || v === null || v === "" || !Number.isFinite(n) ? d : n; };
  const set = raw !== undefined && raw !== null && String(raw).trim() !== "" && Number.isInteger(Number(raw));
  const priority = set ? Number(raw) : 0;
  return { set, priority, retrySec: num(env?.ENGINE22_ALERT_RETRY_SEC, 60), expireSec: num(env?.ENGINE22_ALERT_EXPIRE_SEC, 3600) };
}
// Extra fields for sendPushover: none when the env priority is not set (byte-identical to before).
export function alertPriorityFields(env = process.env) {
  const c = engine22AlertPriorityConfig(env);
  if (!c.set) return {};
  return c.priority === 2 ? { priority: 2, retry: c.retrySec, expire: c.expireSec } : { priority: c.priority };
}
export function alertLogLine(result, id, priorityShown, receipt) {
  return `[engine22 alert] ${result} ${String(id ?? "?").slice(0, 160)} priority=${priorityShown} receipt=${receipt || "none"}`;
}

// The degree's published levels for the alert body (one list, C tags on the levels they confirm): kill line, hard limit and
// the active retracement / target levels of the card. "none published" when the card has none.
const LEVEL_INVALID = new Set(["BELOW_W2_LOW", "LIVE_BELOW_W2_LOW", "BROKEN"]);
const ratioTxt = r => (typeof r === "number" && Number.isFinite(r) ? (Number.isInteger(r) ? r.toFixed(1) : String(r)) : null);
export function cardLevelsText(card) {
  if (!card || typeof card !== "object") return "none published";
  const parts = [];
  const kill = card.killRule;
  if (kill && typeof kill.price === "number") parts.push(`kill ${kill.rule ?? `10m close through ${p2(kill.price)}`}`);
  const hard = card.hardLimit ?? card.hardFloor ?? null;
  if (hard && typeof hard.price === "number") parts.push(`hard limit ${p2(hard.price)}`);
  const lv = (Array.isArray(card.levels) ? card.levels : [])
    .filter(l => typeof l?.price === "number" && Number.isFinite(l.price) && !LEVEL_INVALID.has(l.status) && l.capFlag !== "ABOVE_CAP")
    .map(l => {
      const c = l.cConfirms && typeof l.cConfirms.price === "number" ? ` (C confirms ${ratioTxt(l.cConfirms.ratio) ?? "C"}×A ${p2(l.cConfirms.price)})` : "";
      return `${ratioTxt(l.ratio) ?? l.key ?? "level"} ${p2(l.price)}${c}${l.capFlag === "AT_CAP" ? " (cap)" : ""}`;
    });
  if (lv.length) parts.push(lv.join(" / "));
  return parts.length ? parts.join(" · ") : "none published";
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
// Owner 12/07 13:03 AZ ("build the wave end alert") wave-end CANDIDATE alerts used to be a hard-coded scope list (Minute (ii) C only).
// Retired 12/08 (owner "start phone alerts", no band-aids): every wave end, level, must hold and confirm line of every published degree
// now alerts from its status change (statusChangeAlertsV1.js), including the Minute (ii) C card.
// Message: degree, what broke (price/time), proposed count, key levels, confirm link.
export function buildTransitionAlert(transition, cards = {}, opts = {}) {
  if (transition?.kind === "INNER_RETRACE") return buildInnerRetraceAlert(transition);
  if (transition?.kind === STATUS_CHANGE_KIND) return {...transition.alert, url: `${opts.repoUrl ?? DEFAULT_REPO_URL}/issues`};
  if (transition?.kind === COUNT_GATE_ALERT_KIND) return buildCountGateAlert(transition);
  if (transition?.kind === BOT_LANE_ALERT_KIND) return {...transition.alert, url: `${opts.repoUrl ?? DEFAULT_REPO_URL}/issues`};
  if (transition?.kind === STANDDOWN_REMINDER_KIND || transition?.kind === STANDDOWN_EXTREME_KIND) return {...transition.alert, url: `${opts.repoUrl ?? DEFAULT_REPO_URL}/issues`};
  const inv = transition.invalidation;
  const degrees = transition.degrees.map(d => d.charAt(0).toUpperCase() + d.slice(1)).join(" + ");
  const levelLines = transition.degrees.map(d => {
    const alt = cards?.[d]?.proposedAlternate;
    // No alternate levels (e.g. COUNT_INVALID): the degree's published levels (kill, hard limit, one list with C tags).
    const targets = Array.isArray(alt?.levels) && alt.levels.length ? alt.levels.map(l => p2(l.price)).join(" / ") : cardLevelsText(cards?.[d]);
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

const memorySent = new Map(); // ruleId -> record
const inFlight = new Set();
export function resetTransitionAlertsForTests() { memorySent.clear(); inFlight.clear(); }

// Sends at most one alert per rule (status changes: per degree + closed 10m bar). Returns a summary; never throws.
export async function dispatchTransitionAlertsV1({
  ownerTransitions = null, cards = null, countGate = null, fibLevels = null, standDown = null, laneEvents = null, env = process.env, send = sendPushover,
  statePath = null, evaluationTimeMs = null, nowMs = Date.now(), repoUrl = DEFAULT_REPO_URL, log = console.log, getReceipt = getPushoverReceipt,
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
    // Status changes (P5 / P6 / P14) of every published degree, one alert per degree per settled closed 10m bar, at most one per
    // PUSHOVER_MIN_INTERVAL_SEC (default 60 s; a skipped one stays queued and is retried on a later snapshot).
    // Done = sent, or every send attempt used (the queue drops it with a log line).
    const isDone = id => {
      const rec = (persist ? readSent(statePath)[id] : undefined) ?? memorySent.get(id);
      const cl = persist ? claimsState(statePath, id) : null;
      if (rec?.status === "SENT" || cl?.status === "SENT") return "SENT";
      return Math.max(rec?.attempts ?? 0, cl?.attempts ?? 0) >= MAX_SEND_ATTEMPTS ? "GAVE_UP" : null;
    };
    const statusEvents = fibLevels ? statusChangeEventsV1({fibLevels, countGate, evaluationTimeMs, nowMs, isDone, log,
      statePath: persist ? statePath.replace(/\.json$/, "") + "-status.json" : null}).map(e => ({...e, ruleId: e.id, transitionState: "PROPOSED_PENDING_OWNER"})) : [];
    // P16 stand-down reminders + new extremes (owner 12/10): ENGINE22_STANDDOWN_REMINDERS_ENABLED (default on with this switch).
    const sentAtMs = id => {
      const rec = (persist ? readSent(statePath)[id] : undefined) ?? memorySent.get(id);
      return rec?.status === "SENT" ? Date.parse(rec.lastAttemptAt ?? "") : NaN;
    };
    // E6 (owner 12/15): did the owner acknowledge the last emergency alarm of this episode?
    const sdPath = persist ? standDownEventsPathFromAlerts(statePath) : null;
    if (standDown?.active) await refreshStandDownAckV1({statePath: sdPath, getReceipt, nowMs, log});
    const standDownEvents = standDown ? standDownEventsV1({standDown, evaluationTimeMs, nowMs, isDone, sentAtMs, env, log,
      statePath: persist ? standDownEventsPathFromAlerts(statePath) : null}).map(e => ({...e, ruleId: e.id, transitionState: "PROPOSED_PENDING_OWNER"})) : [];
    const minGapMs = Math.max(0, Number.isFinite(Number(env?.PUSHOVER_MIN_INTERVAL_SEC)) && String(env?.PUSHOVER_MIN_INTERVAL_SEC ?? "").trim() !== "" ? Number(env.PUSHOVER_MIN_INTERVAL_SEC) : 60) * 1000;
    // Rule C1 count gate (owner 12/07): one alert per status episode into KILLED or UNKNOWN (id = episode), never for OK.
    const gateEvents = countGateEvents(countGate).filter(e => !(Date.parse(e.publishedAtUtc ?? "") > evaluationTimeMs));
    // Two-lane cards (owner 12/22): one line per NEW bot-lane disagreement (id = the disagreement), normal priority, same switch.
    const botLaneEvents = (Array.isArray(laneEvents) ? laneEvents : []).filter(e => e?.kind === BOT_LANE_ALERT_KIND && typeof e.id === "string" && e.alert);
    for (const t of [...(Array.isArray(ownerTransitions?.transitions) ? ownerTransitions.transitions : []), ...innerEvents, ...gateEvents, ...standDownEvents, ...statusEvents, ...botLaneEvents]) {
      if (t?.transitionState !== "PROPOSED_PENDING_OWNER" || typeof t.id !== "string") continue;
      const key = typeof t.ruleId === "string" ? t.ruleId : t.id;
      if (seen.has(key)) { out.skipped.push({id: t.id, reason: "SAME_RULE"}); continue; }
      seen.add(key);
      const disk = persist ? readSent(statePath) : {};
      if (t.kind === STATUS_CHANGE_KIND) {
        const isWe = ([k, r]) => k.startsWith(`${STATUS_CHANGE_KIND}:`) && r?.status === "SENT" && Number.isFinite(Date.parse(r.lastAttemptAt ?? ""));
        const last = Math.max(0, ...[...Object.entries(disk), ...memorySent.entries()].filter(isWe).map(([, r]) => Date.parse(r.lastAttemptAt)));
        const recordedSent = (disk[key] ?? memorySent.get(key))?.status === "SENT";
        if (!recordedSent && last && nowMs - last < minGapMs) { out.skipped.push({id: t.id, reason: "MIN_INTERVAL"}); continue; }
      }
      // Most advanced of: state file, memory, claim files (a claim beyond the recorded attempts = made, outcome unknown).
      const recorded = disk[key] ?? memorySent.get(key);
      const claimed = persist ? claimsState(statePath, key) : null;
      const prior = recorded?.status === "SENT" || claimed?.status === "SENT" ? {status: "SENT"}
        : claimed && claimed.attempts > (recorded?.attempts ?? 0) ? claimed : recorded;
      if (prior?.status === "SENT") { out.skipped.push({id: t.id, reason: "ALREADY_SENT"}); continue; }
      if ((prior?.attempts ?? 0) >= MAX_SEND_ATTEMPTS) { out.skipped.push({id: t.id, reason: "MAX_ATTEMPTS"}); continue; }
      if (prior?.nextAttemptAt && Date.parse(prior.nextAttemptAt) > nowMs) { out.skipped.push({id: t.id, reason: "BACKOFF"}); continue; }
      if (inFlight.has(key)) { out.skipped.push({id: t.id, reason: "IN_FLIGHT"}); continue; }
      const attempt = (prior?.attempts ?? 0) + 1;
      if (!claim(statePath, key, attempt, nowMs)) { out.skipped.push({id: t.id, reason: "CLAIMED_BY_OTHER_RUN"}); continue; }
      inFlight.add(key);
      try {
        let res;
        // Owner 12/08: line broken / wave end / confirm line / count gate / transitions at ENGINE22_ALERT_PRIORITY; a level reached or a
        // wick past a line at normal priority (0).
        // E6 (owner 12/15): a dead-count reminder is an emergency alarm (repeats every 2 min until Acknowledge, within its interval)
        // until the owner acknowledges; after that a high-priority reminder (sound, no repeat).
        const pf = t.kind === STANDDOWN_REMINDER_KIND
          ? (t.escalate === true ? {priority: 2, retry: E6_RETRY_SEC, expire: Math.max(60, Math.round((Number(t.intervalMin) || 30) * 60))} : {priority: 1})
          : (t.kind === STATUS_CHANGE_KIND && t.high !== true) || t.kind === BOT_LANE_ALERT_KIND ? (engine22AlertPriorityConfig(env).set ? {priority: 0} : {}) : alertPriorityFields(env);
        try { res = await send({...buildTransitionAlert(t, cards ?? {}, {repoUrl}), ...pf}); } catch (err) { res = {ok: false, error: String(err?.message || err)}; }
        // One line per send attempt (never the token or the user key).
        try { log(alertLogLine(res?.ok && !res.skipped ? "SENT" : res?.skipped ? "SKIPPED" : "FAILED", t.id, pf.priority ?? "default", res?.receipt)); } catch {}
        const base = {transitionId: t.id, attempts: attempt, lastAttemptAt: new Date(nowMs).toISOString()};
        let rec;
        if (res?.ok && !res.skipped) {
          rec = {...base, status: "SENT"}; out.sent.push(t.id); markSent(statePath, key);
          if (t.kind === STANDDOWN_REMINDER_KIND && t.escalate === true && res.receipt) recordStandDownReceiptV1({statePath: sdPath, episodeKey: t.episodeKey, receipt: res.receipt, nowMs});
        }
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

// Owner 12/06 10:25 AZ: one TEST alert on boot (ENGINE22_ALERT_TEST_ONCE=YES and PUSHOVER_ENABLED=1) at the configured
// Engine 22 priority, so the owner can check the phone (Emergency: tap Acknowledge). Deduped per AZ day by a marker file
// created with O_EXCL: restarts the same day never re-send. A marker that cannot be written -> nothing is sent. Never throws.
export const TEST_ONCE_TITLE = "Engine 22 TEST alert";
export const TEST_ONCE_MESSAGE = "Tap Acknowledge to stop. Research only.";
export const DEFAULT_TEST_ONCE_STATE_DIR = "/var/data/replay/engine22-alert-test";
export async function sendEngine22TestAlertOnce({env = process.env, send = sendPushover, stateDir = null, nowMs = Date.now(), log = console.log} = {}) {
  const pf = alertPriorityFields(env);
  const say = (result, receipt = null, why = null) => { try { log(`${alertLogLine(result, "TEST_ONCE", pf.priority ?? "default", receipt)}${why ? ` reason=${why}` : ""}`); } catch {} };
  try {
    if (String(env?.ENGINE22_ALERT_TEST_ONCE ?? "").trim().toUpperCase() !== "YES") return {sent: false, reason: "TEST_ONCE_OFF"};
    if (String(env?.PUSHOVER_ENABLED ?? "0") !== "1") { say("SKIPPED", null, "PUSHOVER_DISABLED"); return {sent: false, reason: "PUSHOVER_DISABLED"}; }
    const day = new Date(nowMs - AZ_OFFSET_MS).toISOString().slice(0, 10);
    const dir = stateDir ?? env?.ENGINE22_ALERT_TEST_STATE_DIR ?? DEFAULT_TEST_ONCE_STATE_DIR;
    const marker = path.join(dir, `engine22-alert-test-once-${day}.marker`);
    let fd;
    let mkdirFailed = false;
    try { fs.mkdirSync(dir, {recursive: true}); } catch { mkdirFailed = true; }
    try { if (mkdirFailed) throw new Error("STATE_DIR"); fd = fs.openSync(marker, "wx"); }
    catch (err) {
      const why = !mkdirFailed && err?.code === "EEXIST" ? "ALREADY_SENT_TODAY" : "MARKER_UNWRITABLE";
      say("SKIPPED", null, why);
      return {sent: false, reason: why, marker};
    }
    let res;
    try { res = await send({title: TEST_ONCE_TITLE, message: TEST_ONCE_MESSAGE, ...pf}); } catch (err) { res = {ok: false, error: String(err?.message || err)}; }
    const result = res?.ok && !res.skipped ? "SENT" : res?.skipped ? "SKIPPED" : "FAILED";
    try { fs.writeSync(fd, JSON.stringify({at: new Date(nowMs).toISOString(), result, priority: pf.priority ?? null, receipt: res?.receipt ?? null})); fs.closeSync(fd); } catch {}
    say(result, res?.receipt ?? null);
    return {sent: result === "SENT", result, receipt: res?.receipt ?? null, marker};
  } catch (err) {
    say("FAILED", null, "TEST_ONCE_ERROR");
    return {sent: false, reason: "TEST_ONCE_ERROR"};
  }
}
