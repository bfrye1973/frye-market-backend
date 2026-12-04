// Engine 6 vNext: event-driven, shadow-only Strategy 1 permission observer.
// This module DOES NOT emit an official trading permission or place orders.
// Upstream publishers must deliver the *independently computed* E3 v7 and E4 v8
// records; the current 3-minute snapshot job is not such an event publisher.
// Reuse the exact existing Engine 3 v7 + Engine 4 v8 live gate. No new strategy rules.
import {
  ENGINE3_V7_LIVE_CONFIG,
  buildEngine3V7LiveGateForCycle,
  applyEngine3V7LivePermission,
} from "./engine3V7LiveGate.js";

const STRATEGY = "intraday_scalp@10m";
const SYMBOL = "ES";
const TYPES = new Set(["engine26", "engine3", "engine4", "basePermission"]);
const clean = v => typeof v === "string" ? v.trim() : "";
const validTime = s => typeof s === "string" && Number.isFinite(Date.parse(s));
const identity = obj => ({
  candidateId: clean(obj?.candidateId),
  zoneId: clean(obj?.zoneId),
});
const same = (a, b) => Boolean(a.candidateId && a.zoneId
  && a.candidateId === b.candidateId && a.zoneId === b.zoneId);
const unique = list => [...new Set(list.filter(Boolean))];

function eventTimestamp(type, payload) {
  if (type === "engine3" || type === "engine4") return payload?.evaluatedAt;
  if (type === "engine26") return payload?.snapshotTime ?? payload?.evaluatedAt;
  return payload?.evaluatedAt ?? payload?.snapshotTime;
}

// SHADOW observation only; never interpreted as canonical Engine 6 ALLOW.
export function evaluateEngine6ImmediateShadow({
  candidate = null,
  engine3 = null,
  engine4 = null,
  basePermission = null,
  evaluationTimeMs = Date.now(),
  maxAgeMs = 180000,
  maxSkewMs = 180000,
} = {}) {
  const blockers = [];
  const now = Number(evaluationTimeMs);
  const c = identity(candidate), e3 = identity(engine3?.location), e4 = identity(engine4);
  const baseId = identity(basePermission);
  const ages = {};
  if (!Number.isFinite(now)) blockers.push("E6_EVENT_CLOCK_INVALID");
  if (!candidate || !engine3 || !engine4 || !basePermission) blockers.push("E6_EVENT_INPUT_MISSING");
  if (!c.candidateId || !c.zoneId) blockers.push("E6_EVENT_CANDIDATE_IDENTITY_MISSING");
  if (!same(c, e3)) blockers.push("E6_EVENT_ENGINE3_IDENTITY_MISMATCH");
  if (!same(c, e4)) blockers.push("E6_EVENT_ENGINE4_IDENTITY_MISMATCH");
  if (!same(c, baseId)) blockers.push("E6_EVENT_BASE_PERMISSION_IDENTITY_MISMATCH");
  if (candidate?.strategyId !== STRATEGY || candidate?.symbol !== SYMBOL)
    blockers.push("E6_EVENT_STRATEGY_MISMATCH");
  if (candidate?.candidateInvalidated === true || candidate?.invalidated === true
      || candidate?.locationInvalidated === true || candidate?.objectiveCompletedAt
      || candidate?.targetTouchedAt || candidate?.releaseReason)
    blockers.push("E6_EVENT_TERMINAL_OR_INVALIDATED");
  if (basePermission?.engine15FastLaneExcluded !== true ||
      basePermission?.strategyId !== STRATEGY || basePermission?.symbol !== SYMBOL)
    blockers.push("E6_EVENT_BASE_PERMISSION_NOT_CANONICAL");
  const clocks = [
    ["engine26", candidate?.snapshotTime ?? candidate?.evaluatedAt],
    ["engine3", engine3?.evaluatedAt],
    ["engine4", engine4?.evaluatedAt],
    ["basePermission", basePermission?.evaluatedAt ?? basePermission?.snapshotTime],
  ];
  const stamps = [];
  for (const [key, value] of clocks) {
    if (!validTime(value)) {
      blockers.push(`E6_EVENT_${key.toUpperCase()}_TIMESTAMP_MISSING`);
      continue;
    }
    const at = Date.parse(value);
    stamps.push(at);
    ages[key] = now - at;
    if (now - at > maxAgeMs || at - now > 1000)
      blockers.push(`E6_EVENT_${key.toUpperCase()}_STALE_OR_FUTURE`);
  }
  if (stamps.length === clocks.length && Math.max(...stamps) - Math.min(...stamps) > maxSkewMs)
    blockers.push("E6_EVENT_ASOF_SKEW");
  if (blockers.length) return {
    schema: "engine6.immediateShadow.v1", shadowOnly: true, allowed: false,
    decision: "WAIT", blockers: unique(blockers), candidateId: c.candidateId || null,
    zoneId: c.zoneId || null, measuredAt: Number.isFinite(now) ? new Date(now).toISOString() : null, ages,
  };
  const confluence = { context: {
    reaction: { engine3V7: engine3 },
    volume: { engine4V8: engine4 },
  } };
  const gate = buildEngine3V7LiveGateForCycle({
    confluence, engine26LocationCandidate: candidate, evaluationTimeMs: now,
    config: { ...ENGINE3_V7_LIVE_CONFIG, engine4Source: "v8" },
  });
  // This uses the existing safety checks. The output MUST NOT be published to
  // snapshot.permission or the auto-executor by this observer.
  const read = applyEngine3V7LivePermission({
    basePaper: basePermission, gate, engine26LocationCandidate: candidate,
  });
  return {
    schema: "engine6.immediateShadow.v1",
    shadowOnly: true,
    allowed: read.allowed === true,
    decision: read.allowed === true ? "WOULD_ALLOW" : "WAIT",
    direction: read.allowed === true ? read.direction : null,
    blockers: unique([...(gate.blockers ?? []), ...(read.blockers ?? [])]),
    reasonCodes: read.reasonCodes ?? [],
    gateVersion: gate.version,
    candidateId: c.candidateId, zoneId: c.zoneId,
    measuredAt: new Date(now).toISOString(), ages,
  };
}

// A synchronous coalescer for E3/E4 publishers in one process.
// Delivery, shared storage, restarts, and cross-worker serialization are
// intentionally NOT claimed as implemented by this module.
export function createEngine6ImmediateShadowCoordinator({
  now = () => Date.now(),
  onObservation = () => {},
  evaluate = evaluateEngine6ImmediateShadow,
} = {}) {
  const state = new Map();
  const seen = new Map();
  let sequence = 0;
  function publish({ type, payload, receivedAtMs = now() } = {}) {
    if (!TYPES.has(type) || !payload || typeof payload !== "object") {
      return { accepted: false, reason: "INVALID_EVENT" };
    }
    const id = type === "engine3" ? identity(payload.location) : identity(payload);
    const t = eventTimestamp(type, payload);
    if (!id.candidateId || !id.zoneId || !validTime(t)) {
      return { accepted: false, reason: "MISSING_EVENT_PROVENANCE" };
    }
    const key = `${id.candidateId}|${id.zoneId}`;
    const envelopeKey = `${type}|${key}`;
    const last = seen.get(envelopeKey);
    const at = Date.parse(t);
    if (last !== undefined && at <= last) {
      return { accepted: false, reason: "DUPLICATE_OR_OUT_OF_ORDER" };
    }
    seen.set(envelopeKey, at);
    // Bound state; do not carry a prior candidate's GO to a new candidate.
    if (!state.has(key) && state.size >= 32) {
      const oldest = state.keys().next().value;
      state.delete(oldest);
      for (const k of seen.keys()) if (k.endsWith(`|${oldest}`)) seen.delete(k);
    }
    const current = state.get(key) ?? {};
    current[type] = payload;
    state.set(key, current);
    if (Object.keys(current).length < 4) {
      return { accepted: true, evaluated: false, reason: "WAITING_FOR_EVENT_PAIR" };
    }
    const result = evaluate({
      candidate: current.engine26, engine3: current.engine3,
      engine4: current.engine4, basePermission: current.basePermission,
      evaluationTimeMs: receivedAtMs,
    });
    const observation = Object.freeze({
      ...result, eventSequence: ++sequence, trigger: type,
      eventReceivedAt: new Date(receivedAtMs).toISOString(),
    });
    onObservation(observation); // Shadow-only callback, not an executor.
    return { accepted: true, evaluated: true, observation };
  }
  return { publish, clear: () => { state.clear(); seen.clear(); } };
}


/**
 * Connects the genuine Strategy 1 snapshot publishers to the shadow event
 * coordinator. Each upstream record is taken from the current processStrategy
 * result rather than fixture or previous Replay. Only additive output:
 * NEVER write this record to permission.paper or Engine8's adapter.
 *
 * Inputs are evaluated once per existing snapshot build. THIS DOES NOT
 * accelerate upstream delivery; it is the instrumentation bridge needed before
 * a durable cross-worker push transport can safely replace batch scheduling.
 */
export function observeEngine6ImmediateShadowFromStrategy({
  strategy = null,
  nowMs = Date.now(),
  onObservation = () => {},
  evaluator = evaluateEngine6ImmediateShadow,
} = {}) {
  try {
    const candidate = strategy?.engine26LocationCandidate ?? null;
    const engine3 = strategy?.confluence?.context?.reaction?.engine3V7 ?? null;
    const engine4 = strategy?.confluence?.context?.volume?.engine4V8 ?? null;
    const sourceBase = strategy?.permission?.paper ?? null;

    // An Engine6 permission is an output of this snapshot build, not a
    // separately timestamped independent market observation. Label the
    // envelope timestamp explicitly as the snapshot publication time.
    const basePermission = sourceBase
      ? { ...sourceBase, evaluatedAt: new Date(nowMs).toISOString() }
      : null;
    const coordinator = createEngine6ImmediateShadowCoordinator({
      now: () => nowMs,
      evaluate: evaluator,
      onObservation,
    });
    const published = [
      ["engine26", candidate],
      ["engine3", engine3],
      ["engine4", engine4],
      ["basePermission", basePermission],
    ];
    const accepted = [];
    const missing = [];
    for (const [type, payload] of published) {
      if (!payload) {
        missing.push(type);
        continue;
      }
      const p = coordinator.publish({ type, payload, receivedAtMs: nowMs });
      accepted.push({ type, accepted: p.accepted, reason: p.reason ?? null });
      if (p.evaluated && p.observation) {
        return {
          ...p.observation,
          source: "CURRENT_COMPLETED_STRATEGY_SNAPSHOT",
          basePermissionTimestampType: "SNAPSHOT_OBSERVED_AT",
          officialPermissionUnaffected: true,
          eventPublishersConnected: "BATCH_IN_PROCESS_ONLY",
        };
      }
    }
    return {
      schema: "engine6.immediateShadow.v1", shadowOnly: true,
      allowed: false, decision: "WAIT", candidateId: candidate?.candidateId ?? null,
      zoneId: candidate?.zoneId ?? null,
      blockers: ["E6_SHADOW_INPUT_PAIR_INCOMPLETE"],
      missingInputs: missing, publicationResults: accepted,
      measuredAt: new Date(nowMs).toISOString(),
      source: "CURRENT_COMPLETED_STRATEGY_SNAPSHOT",
      officialPermissionUnaffected: true,
      eventPublishersConnected: "BATCH_IN_PROCESS_ONLY",
    };
  } catch (e) {
    return {
      schema: "engine6.immediateShadow.v1", shadowOnly: true,
      allowed: false, decision: "WAIT", blockers: ["E6_SHADOW_BRIDGE_ERROR"],
      error: String(e?.message ?? e).slice(0,160),
      officialPermissionUnaffected: true,
      eventPublishersConnected: "BATCH_IN_PROCESS_ONLY",
    };
  }
}
