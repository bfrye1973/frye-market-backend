// Engine 6 direction rebuild — isolated SHADOW research only.
// See docs/engines/ENGINE6.md. No imports, side effects, legacy permission
// wrapper, runtime caller or production authority. All evidence is supplied
// by validated, independently sourced adapters (not implemented here).
export const INPUT_SCHEMA = "engine6.directionRebuild.input.v1";
export const RECEIPT_SCHEMA = "engine6.directionRebuild.observation.v1";
export const VARIANTS = Object.freeze({ VETO_ONLY: "VETO_ONLY", TEN_MIN_PROOF: "TEN_MIN_PROOF" });
export const SOURCES = Object.freeze({
  engine3: "ENGINE3_REBUILD",
  engine4: "ENGINE4",
  safety: "ENGINE6_ENTRY_SAFETY",
  activeMove: "ENGINE29_ACTIVE_MOVE_V2",
  liveTenMinute: "ENGINE29_LIVE_10M_V2",
});
const ID_KEYS = ["symbol", "strategyId", "contract", "candidateId", "zoneId", "visitId"];
const MARKET_KEYS = ["symbol", "contract"];
const MOVE_PHASES = new Set(["RUNNING", "FADING", "INSIDE_RANGE", "STALLED_IN_RANGE"]);
const LIVE_STATES = new Set(["IMPULSE", "HOLDING", "PULLBACK", "CONSOLIDATING", "RANGE", "NO_MOVE", "UNAVAILABLE"]);
const isObj = x => x !== null && typeof x === "object" && !Array.isArray(x);
const filled = x => typeof x === "string" && x.trim() === x && x.length > 0;
const isTime = x => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const isTradeSide = x => x === "LONG" || x === "SHORT";
const isPriceSide = x => x === "UP" || x === "DOWN";
const tradeToPrice = side => side === "LONG" ? "UP" : "DOWN";
const matches = (a, b, keys) => isObj(a) && keys.every(k => filled(a[k]) && a[k] === b[k]);

// A receipt's freshness budget is explicitly supplied by the eventual trusted
// adapter, using the producer's approved clock. Never invent a TTL here.
function receiptProblem(receipt, source, target, keys, asOfMs, needsCompleted = true) {
  if (!isObj(receipt)) return "MISSING";
  if (receipt.source !== source) return "SOURCE";
  if (!matches(receipt.identity, target, keys)) return "IDENTITY";
  if (receipt.healthy !== true || receipt.stale !== false) return "UNHEALTHY_OR_STALE";
  if (!isTime(receipt.publishedAtMs) || !isTime(receipt.validUntilMs) ||
      receipt.publishedAtMs > asOfMs || receipt.validUntilMs < receipt.publishedAtMs) return "CLOCK";
  if (receipt.validUntilMs < asOfMs) return "EXPIRED";
  if (needsCompleted && (receipt.completedEvidence !== true ||
      !isTime(receipt.lastCompletedAtMs) || receipt.lastCompletedAtMs > receipt.publishedAtMs)) return "UNCOMPLETED_OR_FUTURE_EVIDENCE";
  return null;
}

function activeMoveProblem(move, identity, asOfMs) {
  const problem = receiptProblem(move, SOURCES.activeMove, identity, MARKET_KEYS, asOfMs);
  if (problem) return problem;
  if (move.state === "NONE" && (move.phase === null || move.phase === "NEGOTIATING")) return null;
  return isPriceSide(move.state) && MOVE_PHASES.has(move.phase) ? null : "STATE";
}

function liveReadProblem(live, identity, asOfMs) {
  const problem = receiptProblem(live, SOURCES.liveTenMinute, identity, MARKET_KEYS, asOfMs);
  if (problem) return problem;
  if (!LIVE_STATES.has(live.state) || !(isPriceSide(live.direction) || live.direction === null)) return "STATE";
  return null;
}

// Trial normalization only. Engine 3 owns the break; its exact wire contract
// still needs review. No structure-break evidence is required by VETO_ONLY.
function validStructuralBreak(engine3, activeMove, identity, direction) {
  const b = engine3.structureBreak;
  return isObj(b) && b.confirmed === true && b.direction === direction &&
    b.visitId === identity.visitId && b.candidateId === identity.candidateId &&
    isTime(engine3.visitStartedAtMs) && isTime(activeMove.establishedAtMs) &&
    isTime(b.completedAtMs) && b.completedAtMs >= engine3.visitStartedAtMs &&
    b.completedAtMs >= activeMove.establishedAtMs &&
    b.completedAtMs <= engine3.lastCompletedAtMs;
}

/**
 * Returns a diagnostic observation only. All output states explicitly lack
 * execution, permission and veto authority. A positive observation cannot be
 * mapped to an actual GO until the integration and historical replay pass
 * separate owner approval and independent review.
 */
export function evaluateDirectionPermission(input) {
  return evaluate(input, VARIANTS.VETO_ONLY);
}

// Explicit research entry point. No input flag or runtime option can select
// this variant through the default evaluator.
export function evaluateTenMinuteProofResearch(input) {
  return evaluate(input, VARIANTS.TEN_MIN_PROOF);
}

function evaluate(input, variant) {
  const reasons = [];
  let candidateDirection = null;
  let independentDirection = null;
  let evidenceSource = null;
  let marketVote = "ABSTAINS";
  let marketEvidence = null;
  const asOfMs = isTime(input?.asOfMs) ? input.asOfMs : null;
  const finish = (wouldAllow = false) => Object.freeze({
    schema: RECEIPT_SCHEMA,
    variant,
    asOfMs,
    shadowOnly: true,
    noPermissionCreated: true,
    noExecution: true,
    noEntryVeto: true,
    decision: wouldAllow ? "WOULD_ALLOW" : "WOULD_STAND_DOWN",
    candidateDirection,
    independentDirection,
    evidenceSource,
    marketVote,
    marketEvidence,
    reasonCodes: Object.freeze([...reasons]),
  });
  if (!isObj(input) || input.schema !== INPUT_SCHEMA || asOfMs === null) {
    reasons.push("INPUT_SCHEMA_OR_CLOCK_INVALID");
    return finish();
  }
  const { identity, engine3, engine4, safety, activeMove, liveTenMinute } = input;
  if (!isObj(identity) || !ID_KEYS.every(k => filled(identity[k])) ||
      identity.symbol !== "ES" || identity.strategyId !== "intraday_scalp@10m") {
    reasons.push("STRATEGY_OR_IDENTITY_INVALID");
    return finish();
  }

  // Independent qualifying sources and every pre-existing safety decision
  // must be current, same candidate, same visit. No earlier GO lock can
  // substitute for a denied (or missing) safety receipt.
  for (const [key, receipt, needsCompleted] of [
    ["engine3", engine3, true], ["engine4", engine4, true], ["safety", safety, false],
  ]) {
    const problem = receiptProblem(receipt, SOURCES[key], identity, ID_KEYS, asOfMs, needsCompleted);
    if (problem) reasons.push(`${key.toUpperCase()}_${problem}`);
  }
  if (reasons.length) return finish();

  if (engine3.go !== true || engine3.entryOk !== true || !isTradeSide(engine3.direction)) {
    reasons.push("ENGINE3_NO_ELIGIBLE_GO");
  } else {
    candidateDirection = engine3.direction;
  }
  if (engine4.confirmed !== true || !isTradeSide(engine4.direction)) {
    reasons.push("ENGINE4_NO_CONFIRMED_SIDE");
  } else if (candidateDirection !== null && engine4.direction !== candidateDirection) {
    reasons.push("ENGINE3_ENGINE4_DIRECTION_MISMATCH");
  }
  if (safety.validated !== true || safety.clear !== true) reasons.push("EXISTING_SAFETY_NOT_CLEAR");
  if (reasons.length) return finish();

  const desired = tradeToPrice(candidateDirection);
  const moveProblem = activeMoveProblem(activeMove, identity, asOfMs);
  const liveProblem = liveReadProblem(liveTenMinute, identity, asOfMs);
  // Keep diagnostics even when the unused source is stale. Unavailable data
  // casts neither a positive vote nor a directional veto.
  marketEvidence = Object.freeze({
    activeMove: moveProblem ? null : Object.freeze({ state: activeMove.state, phase: activeMove.phase }),
    activeMoveUnavailable: moveProblem,
    liveTenMinute: liveProblem ? null : Object.freeze({ state: liveTenMinute.state, direction: liveTenMinute.direction }),
    liveTenMinuteUnavailable: liveProblem,
  });

  // Fresh RUNNING parent is authoritative for the research direction read.
  // Do not wait for an additional candle or the lagging pullback display.
  // No market score, additional volume filter, or automatic trade caller.
  if (!moveProblem && activeMove.phase === "RUNNING") {
    independentDirection = activeMove.state;
    evidenceSource = SOURCES.activeMove;
    if (independentDirection !== desired) {
      marketVote = "OPPOSES";
      reasons.push("OPPOSES_RUNNING_ACTIVE_MOVE");
      return finish();
    }
    marketVote = "SUPPORTS";
    reasons.push("ALIGNED_WITH_RUNNING_ACTIVE_MOVE");
    return finish(true);
  }

  // The default abstains outside a fresh RUNNING move. This is not positive
  // market confirmation: E3/E4 and inherited safety already qualified.
  reasons.push(moveProblem ? "ACTIVE_MOVE_UNAVAILABLE" : "NO_RUNNING_MOVE");
  if (variant === VARIANTS.VETO_ONLY) return finish(true);

  // Variant D only: ask for additional 10m proof. Never used by the default.
  // RANGE can carry a direction field, but it is not directional proof.
  if (liveProblem || !["IMPULSE", "HOLDING"].includes(liveTenMinute.state) ||
      !isPriceSide(liveTenMinute.direction)) {
    reasons.push("WAIT_FOR_FRESH_DIRECTION_EVIDENCE");
    return finish();
  }
  independentDirection = liveTenMinute.direction;
  evidenceSource = SOURCES.liveTenMinute;
  if (independentDirection !== desired) {
    marketVote = "OPPOSES";
    reasons.push("LIVE_10M_DIRECTION_DISAGREES");
    return finish();
  }
  // Only a known, current non-running parent on the other side constitutes
  // the reversal case here. Engine 3 owns structural-break evidence; E6
  // never re-implements pivots or adds another 30m candle wait.
  if (!moveProblem && isPriceSide(activeMove.state) && activeMove.state !== desired &&
      !validStructuralBreak(engine3, activeMove, identity, candidateDirection)) {
    reasons.push("WAIT_FOR_ENGINE3_CONFIRMED_STRUCTURE_BREAK");
    return finish();
  }
  marketVote = "SUPPORTS";
  reasons.push("ALIGNED_WITH_FRESH_LIVE_10M");
  return finish(true);
}
