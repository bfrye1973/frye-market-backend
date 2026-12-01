// Engine 3 SHADOW (Builder B2): the ONE reducer for paths A/B/C. Pure.
//
// Input: the visit's evidence (candidates per direction from the shared
// ledger, current observed 1m/5m control, chop, break state) and the reducer
// state of THIS visit (a new visit starts NEUTRAL). Output: LONG/SHORT/NEUTRAL.
//
// Rules (owner + Lead, #446):
// - Direction follows the CURRENT observed control in the visit: a held
//   direction is withdrawn to NEUTRAL when completed 5m or 1m control turns
//   opposite, when opposite evidence qualifies, when the reaction anchor is
//   broken (completed 1m closes), or when the zone breaks against it (5m).
// - No same-evaluation reversal: a withdrawal ends the evaluation at NEUTRAL;
//   the next direction needs evidence newer than the withdrawal bar.
// - Only a NEW completed 1m bar can establish or withdraw. Re-evaluating the
//   same unchanged candles changes nothing (never two confirmations).
// - Conflict (LONG and SHORT candidates together) and chop stay NEUTRAL.
// - After a far-edge breach the old call is diagnostic only: a fresh
//   qualification epoch needs evidence that closed after the breach (F5).
// - Several agreeing paths = one signal with several path tags.

import { ENGINE3_SHADOW_CONFIG } from "./engine3ShadowConfig.js";
import { oppositeOf } from "./buildEngine3ShadowEvidence.js";

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const dir = (x) => (x === "LONG" || x === "SHORT" ? x : "NEUTRAL");

export function emptyReducerState(episodeId = null) {
  return {
    episodeId,
    direction: "NEUTRAL",
    path: null,
    subtype: null,
    supportingPaths: [],
    currentSubtypes: [],
    anchor: null,
    pivotStartMs: null,
    establishedAtMs: null,
    establishedBarCloseMs: null,
    epoch: 0,
    lastBarCloseMs: null,
    lastSupportCloseMs: null,
    withdrawnBarCloseMs: null,
    withdrawReason: null,
    gradePendingOwner: false,
    observed5mAtEstablish: null,
    directionChanges: 0,
  };
}

function pick(cands, precedence) {
  const order = (p) => { const i = precedence.indexOf(p); return i < 0 ? 99 : i; };
  return [...cands].sort((a, b) => order(a.path) - order(b.path) || b.latestEvidenceCloseMs - a.latestEvidenceCloseMs)[0];
}

// Subtypes with a candidate in THIS evaluation whose evidence is recent.
function currentSubtypesOf(cands, now, config) {
  return [...new Set(cands.filter((c) => now - c.latestEvidenceCloseMs <= config.entry.staleAfterMs).map((c) => c.subtype))].sort();
}

export function reduceEngine3ShadowDirection({
  priorState = null,
  episodeId = null,
  evidence = null,
  visit1m = [],
  evaluationTimeMs = null,
  lastFarEdgeBreachAtMs = null,
  config = ENGINE3_SHADOW_CONFIG,
} = {}) {
  const now = num(evaluationTimeMs);
  const s = priorState && priorState.episodeId === episodeId ? { ...priorState } : emptyReducerState(episodeId);
  const reasonCodes = [];
  const latest = num(evidence?.latestBarCloseMs);
  const newBar = latest !== null && (s.lastBarCloseMs === null || latest > s.lastBarCloseMs);
  const breach = num(lastFarEdgeBreachAtMs);
  let establishedNow = false, withdrawnNow = false, rearmedNow = false;

  if (!evidence || now === null) return { state: s, establishedNow, withdrawnNow, rearmedNow, reasonCodes: ["NO_EVIDENCE"] };
  if (!newBar) {
    reasonCodes.push("NO_NEW_COMPLETED_BAR_NO_CHANGE");
    return { state: s, establishedNow, withdrawnNow, rearmedNow, reasonCodes };
  }

  const cands = evidence.candidates ?? { LONG: [], SHORT: [] };
  const D = dir(s.direction);

  if (D !== "NEUTRAL") {
    const opp = oppositeOf(D);
    const withdraw = [];
    // Anchor: N completed 1m closes beyond the reaction anchor after establishment.
    const n = config.reducer.invalidationCloses1m;
    const after = visit1m.filter((b) => b.closeTimeMs > (s.establishedBarCloseMs ?? -Infinity));
    const tail = after.slice(-n);
    if (num(s.anchor) !== null && tail.length >= n &&
        tail.every((b) => (D === "LONG" ? b.close < s.anchor : b.close > s.anchor))) withdraw.push("ANCHOR_BROKEN_COMPLETED_1M");
    const oppCtl = D === "LONG" ? "SELLERS" : "BUYERS";
    // 5m control lags (it reads the whole visit): only a CHANGE to opposite
    // control on a completed 5m bar after establishment withdraws. Control that
    // was already opposite when the faster path B/C call was made does not.
    if (config.reducer.withdrawOnOpposite5mControl && evidence.observed5m === oppCtl && s.observed5mAtEstablish !== oppCtl &&
        num(evidence.observed5mAtMs) !== null && evidence.observed5mAtMs > (s.establishedBarCloseMs ?? -Infinity)) withdraw.push("OPPOSITE_5M_CONTROL_OBSERVED");
    if (config.reducer.withdrawOnOpposite1mControl && evidence.observed1m === oppCtl) withdraw.push("OPPOSITE_1M_CONTROL_OBSERVED");
    if ((cands[opp] ?? []).some((c) => c.latestEvidenceCloseMs > (s.establishedBarCloseMs ?? -Infinity))) withdraw.push("OPPOSITE_EVIDENCE_QUALIFIED");
    const brk = evidence.breakState?.active;
    if (brk && ((D === "LONG" && brk.direction === "DOWN") || (D === "SHORT" && brk.direction === "UP")) &&
        brk.atMs > (s.establishedBarCloseMs ?? -Infinity)) withdraw.push("ZONE_BROKEN_AGAINST_DIRECTION_5M");

    if (withdraw.length) {
      Object.assign(s, {
        direction: "NEUTRAL", path: null, subtype: null, supportingPaths: [], anchor: null, currentSubtypes: [],
        establishedAtMs: null, establishedBarCloseMs: null, gradePendingOwner: false,
        withdrawnBarCloseMs: latest, withdrawReason: withdraw[0], directionChanges: s.directionChanges + 1,
      });
      withdrawnNow = true;
      reasonCodes.push("DIRECTION_WITHDRAWN_TO_NEUTRAL", ...withdraw);
    } else {
      const same = cands[D] ?? [];
      // Sentinel #1: publish the path of THIS evaluation's evidence. With no
      // same-direction candidate now, the old tag stays for display only and
      // currentSubtypes is empty (no exemption can use it).
      s.currentSubtypes = currentSubtypesOf(same, now, config);
      if (same.length) {
        const best = pick(same, config.paths.precedence);
        s.lastSupportCloseMs = Math.max(num(s.lastSupportCloseMs) ?? -Infinity, ...same.map((c) => c.latestEvidenceCloseMs));
        s.supportingPaths = [...new Set(same.map((c) => c.path))].sort();
        // Fresh qualification epoch after a far-edge breach: evidence must be post-breach.
        const needsRearm = breach !== null && (s.establishedAtMs === null || s.establishedAtMs <= breach);
        const post = same.filter((c) => c.earliestEvidenceCloseMs >= breach);
        if (needsRearm && post.length) {
          const r = pick(post, config.paths.precedence);
          Object.assign(s, { path: r.path, subtype: r.subtype, anchor: r.anchor, pivotStartMs: r.pivotStartMs ?? null, establishedAtMs: now,
            establishedBarCloseMs: r.latestEvidenceCloseMs, epoch: s.epoch + 1, gradePendingOwner: r.gradePendingOwner === true,
            observed5mAtEstablish: evidence.observed5m ?? null });
          rearmedNow = true;
          reasonCodes.push("REARMED_AFTER_FAR_EDGE_BREACH");
        } else if (!needsRearm && (best.path !== s.path || best.subtype !== s.subtype)) {
          // Same signal, re-tagged to the evidence present now (e.g. A then C,
          // or REPEATED_DEFENSE gone and only B left).
          Object.assign(s, { path: best.path, subtype: best.subtype, pivotStartMs: best.pivotStartMs ?? s.pivotStartMs ?? null, gradePendingOwner: best.gradePendingOwner === true });
          reasonCodes.push("PATH_RETAGGED_SAME_SIGNAL");
        }
        reasonCodes.push("DIRECTION_SUPPORTED");
      } else {
        reasonCodes.push("DIRECTION_HELD_NO_NEW_SUPPORT", "PATH_TAG_NOT_CURRENT");
      }
    }
  } else {
    const fresh = (c) =>
      (s.withdrawnBarCloseMs === null || c.latestEvidenceCloseMs > s.withdrawnBarCloseMs) &&
      (breach === null || c.earliestEvidenceCloseMs >= breach);
    const longs = (cands.LONG ?? []).filter(fresh);
    const shorts = (cands.SHORT ?? []).filter(fresh);
    if (longs.length && shorts.length) {
      reasonCodes.push("CONFLICTING_EVIDENCE_NEUTRAL");
    } else if ((longs.length || shorts.length) && visit1m.length < config.reducer.minVisitBarsBeforeDirection) {
      reasonCodes.push("EPISODE_CLOCK_TOO_EARLY_NO_DIRECTION_ON_FIRST_BAR_BACK");
    } else if (longs.length || shorts.length) {
      const d = longs.length ? "LONG" : "SHORT";
      const list = longs.length ? longs : shorts;
      const best = pick(list, config.paths.precedence);
      Object.assign(s, {
        direction: d, path: best.path, subtype: best.subtype,
        supportingPaths: [...new Set(list.map((c) => c.path))].sort(),
        anchor: best.anchor, pivotStartMs: best.pivotStartMs ?? null, establishedAtMs: now, establishedBarCloseMs: best.latestEvidenceCloseMs,
        lastSupportCloseMs: Math.max(...list.map((c) => c.latestEvidenceCloseMs)),
        epoch: s.epoch + 1, withdrawReason: null, gradePendingOwner: best.gradePendingOwner === true,
        observed5mAtEstablish: evidence.observed5m ?? null,
        directionChanges: s.directionChanges + 1,
        currentSubtypes: currentSubtypesOf(list, now, config),
      });
      establishedNow = true;
      reasonCodes.push("DIRECTION_ESTABLISHED", `PATH_${best.path}_${best.subtype}`);
    } else {
      reasonCodes.push(evidence.chop?.chop ? "CHOP_NEUTRAL" : "NO_QUALIFIED_CANDIDATE");
    }
  }
  s.lastBarCloseMs = latest;
  return { state: s, establishedNow, withdrawnNow, rearmedNow, reasonCodes };
}

export default reduceEngine3ShadowDirection;
