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
    `${transition.kind === "NESTING" ? "Completed" : "Broke"}: ${transition.invalidation.rule} (${transition.invalidation.barStartAz}, ${p2(transition.invalidation.closePrice)})`,
    `Proposed: ${transition.alternate.label}`,
    "Reply with one comment: confirm or reject",
  ].join("\n");
  const full = `${repoUrl}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  if (full.length <= PUSHOVER_URL_MAX) return full;
  const short = `${repoUrl}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(`${ISSUE_BODY_MARKER} ${transition.id}`)}`;
  return short.length <= PUSHOVER_URL_MAX ? short : `${repoUrl}/issues`;
}

// Message: degree, what broke (price/time), proposed count, key levels, confirm link.
export function buildTransitionAlert(transition, cards = {}, opts = {}) {
  const inv = transition.invalidation;
  const degrees = transition.degrees.map(d => d.charAt(0).toUpperCase() + d.slice(1)).join(" + ");
  const levelLines = transition.degrees.map(d => {
    const alt = cards?.[d]?.proposedAlternate;
    const targets = Array.isArray(alt?.levels) && alt.levels.length ? alt.levels.map(l => p2(l.price)).join(" / ") : "n/a";
    const what = alt?.kind === "NESTING" ? `${alt.activeWave} levels` : "W3 targets";
    return `${d.charAt(0).toUpperCase() + d.slice(1)} ${what}: ${targets}`;
  });
  const message = [
    `${degrees}: owner count broken.`,
    transition.kind === "NESTING"
      ? `Completed: ${inv.rule} (Submicro W5 end ${p2(inv.closePrice)} at ${inv.barStartAz}).`
      : `Broke: ${inv.rule}, close ${p2(inv.closePrice)} on the ${inv.barStartAz} bar (closed ${azHm(Date.parse(inv.observedAtUtc))} AZ).`,
    `Proposed: ${transition.alternate.label}.`,
    transition.kind === "NESTING"
      ? `Nesting rule: 5 Submicro waves make 1 Micro wave. Micro ${transition.alternate.completedWave} ${p2(transition.alternate.waveStart?.price)} -> ${p2(transition.alternate.waveEnd?.price)}.`
      : `W2 low ${p2(transition.alternate.w2Low?.price)}; early warning ${p2(transition.alternate.earlyWarningPrice)}.`,
    ...levelLines,
    "Needs your confirm. Open the link, submit the issue, then comment confirm or reject.",
    "Research only, not a trade signal.",
  ].join("\n");
  const title = transition.kind === "NESTING" ? `Engine 22: ${degrees} wave complete?` : `Engine 22: ${degrees} count broken`;
  return {title, message, url: confirmIssueUrl(transition, opts)};
}

function readSent(filePath) {
  try {
    const doc = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return doc && typeof doc.sent === "object" && !Array.isArray(doc.sent) ? doc.sent : {};
  } catch { return {}; }
}
function writeSent(filePath, sent) {
  try {
    fs.mkdirSync(path.dirname(filePath), {recursive: true});
    const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({schema: "engine22.transitionAlerts.v1", sent}));
    fs.renameSync(temp, filePath);
  } catch { /* fail soft */ }
}

const memorySent = new Map(); // id -> {status, attempts}
const inFlight = new Set();
export function resetTransitionAlertsForTests() { memorySent.clear(); inFlight.clear(); }

// Sends at most one alert per transition id. Returns a summary; never throws.
export async function dispatchTransitionAlertsV1({
  ownerTransitions = null, cards = null, env = process.env, send = sendPushover,
  statePath = null, evaluationTimeMs = null, nowMs = Date.now(), repoUrl = DEFAULT_REPO_URL,
} = {}) {
  const out = {enabled: transitionAlertsEnabled(env), sent: [], skipped: [], failed: []};
  try {
    if (!out.enabled) return out;
    if (!Number.isFinite(evaluationTimeMs) || Math.abs(nowMs - evaluationTimeMs) > LIVE_WINDOW_MS) { out.skipped.push({reason: "NOT_LIVE_EVALUATION"}); return out; }
    const disk = typeof statePath === "string" && path.isAbsolute(statePath) ? readSent(statePath) : {};
    for (const t of Array.isArray(ownerTransitions?.transitions) ? ownerTransitions.transitions : []) {
      if (t?.transitionState !== "PROPOSED_PENDING_OWNER" || typeof t.id !== "string") continue;
      const prior = memorySent.get(t.id) ?? disk[t.id];
      if (prior?.status === "SENT") { out.skipped.push({id: t.id, reason: "ALREADY_SENT"}); continue; }
      if ((prior?.attempts ?? 0) >= MAX_SEND_ATTEMPTS) { out.skipped.push({id: t.id, reason: "MAX_ATTEMPTS"}); continue; }
      if (inFlight.has(t.id)) { out.skipped.push({id: t.id, reason: "IN_FLIGHT"}); continue; }
      inFlight.add(t.id);
      try {
        const alert = buildTransitionAlert(t, cards ?? {}, {repoUrl});
        let res;
        try { res = await send(alert); } catch (err) { res = {ok: false, error: String(err?.message || err)}; }
        const attempts = (prior?.attempts ?? 0) + 1;
        if (res?.ok && !res.skipped) {
          const rec = {status: "SENT", attempts, sentAt: new Date(nowMs).toISOString()};
          memorySent.set(t.id, rec); disk[t.id] = rec; out.sent.push(t.id);
        } else if (res?.skipped) {
          out.skipped.push({id: t.id, reason: `PUSHOVER_${String(res.skipped).toUpperCase()}`}); // not counted as an attempt
        } else {
          const rec = {status: "FAILED", attempts, error: String(res?.error ?? "unknown").slice(0, 200)};
          memorySent.set(t.id, rec); disk[t.id] = rec; out.failed.push(t.id);
        }
      } finally { inFlight.delete(t.id); }
    }
    if ((out.sent.length || out.failed.length) && typeof statePath === "string" && path.isAbsolute(statePath)) writeSent(statePath, disk);
  } catch (err) {
    out.error = String(err?.message || err);
  }
  return out;
}
