// Engine 3 SHADOW (Builder B1). Runs next to live Engine 3 v5 every cycle and
// publishes `confluence.context.reaction.engine3Shadow`. READ-ONLY: no consumer
// may read it for permission; it never changes v5, Engine 4, Engine 6, Engine 8
// or any trade.
//
// Slice B1:
// - zone-episode tracking (candidate + zone + visit), 15% approach-side tolerance
// - direction view separated from entryEligible; entryEligible=false the moment
//   price leaves the band; direction may persist as a diagnostic only
// - reuses PR #389: causal post-activation control, reclaim cancellation,
//   anchor invalidation, no same-evaluation reversal, identity reset
// - position-in-zone labels; path tag A/B/C placeholder (no logic yet)
// Fail-safe: buildEngine3Shadow never throws.

import { normalizeNegotiatedZone } from "../v5/zone/normalizeNegotiatedZone.js";
import { runEngine3V6ResearchFixture } from "./runEngine3V6ResearchFixture.js";
import { trackEngine3ZoneEpisode, positionInZone, zoneGeometry } from "./trackEngine3ZoneEpisode.js";
import { ENGINE3_SHADOW_CONFIG, ENGINE3_SHADOW_VERSION } from "./engine3ShadowConfig.js";

const SCHEMA = "engine3.shadow.v1";
const STATE_SCHEMA = "engine3.shadow.state.v1";
const dir = (x) => (x === "LONG" || x === "SHORT" ? x : "NEUTRAL");
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const iso = (ms) => (num(ms) !== null ? new Date(ms).toISOString() : null);
const MAX_ERROR_LEN = 300;

const GUARANTEES = Object.freeze({
  mode: "SHADOW_READ_ONLY",
  noPermissionCreated: true,
  noExecution: true,
  authoritativeDownstream: false,
  noEngine4Authority: true,
  noEngine6Authority: true,
  v5RemainsCanonical: true,
});

function lastBars(bars, max) {
  if (!Array.isArray(bars)) return [];
  const time = (b) => Number(b?.time ?? b?.t ?? b?.tSec);
  return [...bars].filter((b) => b && typeof b === "object" && Number.isFinite(time(b)))
    .sort((a, b) => time(a) - time(b)).slice(-max)
    .map((b) => ({ time: time(b), open: b.open, high: b.high, low: b.low, close: b.close }));
}

function emptyOutput({ evaluationTimeMs, status, reasonCodes, error = null }) {
  return {
    schema: SCHEMA,
    version: ENGINE3_SHADOW_VERSION,
    ...GUARANTEES,
    ok: error === null,
    status,
    evaluatedAt: iso(evaluationTimeMs),
    candidateId: null,
    zoneId: null,
    engine26Authorized: false,
    episode: null,
    directionView: { direction: "NEUTRAL", status: "NONE", diagnosticOnly: true },
    entryEligible: false,
    entryEligibleReasons: [status],
    position: null,
    pathTag: null,
    pathTagStatus: ENGINE3_SHADOW_CONFIG.paths.status,
    zoneLab: { e3: "NEUTRAL", direction: "NEUTRAL", entryEligible: false, episodeId: null, position: null },
    error,
    reasonCodes,
  };
}

function core({
  engine26LocationCandidate = null,
  engine26ReactionHandoff = null,
  bars1m = [],
  bars5m = [],
  evaluationTimeMs = null,
  currentPrice = null,
  priorState = null,
  v5Direction = "NEUTRAL",
  config = ENGINE3_SHADOW_CONFIG,
}) {
  const now = num(evaluationTimeMs);
  const prior = priorState?.schema === STATE_SCHEMA && priorState?.version === ENGINE3_SHADOW_VERSION ? priorState : null;
  if (now === null) {
    return { output: emptyOutput({ evaluationTimeMs, status: "NO_EVALUATION_TIME", reasonCodes: ["NO_EVALUATION_TIME"] }), nextState: prior };
  }
  // Never rewind: a duplicate or older evaluation changes nothing.
  if (prior && num(prior.lastEvaluatedAtMs) !== null && now <= prior.lastEvaluatedAtMs) {
    return {
      output: { ...prior.lastOutput, reasonCodes: [...(prior.lastOutput?.reasonCodes ?? []), "DUPLICATE_OR_REWOUND_EVALUATION_IGNORED"] },
      nextState: prior,
    };
  }

  // Inputs are copied; nothing passed in is ever mutated.
  const candidate = engine26LocationCandidate ? structuredClone(engine26LocationCandidate) : null;
  const handoff = engine26ReactionHandoff ? structuredClone(engine26ReactionHandoff) : null;
  const one = lastBars(bars1m, config.input.maxBars1m);
  const five = lastBars(bars5m, config.input.maxBars5m);

  const normalized = normalizeNegotiatedZone({ engine26LocationCandidate: candidate, engine26ReactionHandoff: handoff });
  const candidateId = normalized?.identity?.candidateId ?? null;
  const zoneId = normalized?.identity?.zoneId ?? null;
  const authorized = normalized?.eligible === true;
  const zone = normalized?.zone ?? null;
  const g = zoneGeometry(zone, config);

  const tracked = trackEngine3ZoneEpisode({
    priorState: prior?.episodeState ?? null,
    candidateId, zoneId, authorized, zone,
    bars1m: one, evaluationTimeMs: now,
    currentPrice: currentPrice ?? normalized?.lifecycle?.currentPrice ?? null,
    config,
  });
  const ep = tracked.view;
  const reasonCodes = [...ep.reasonCodes];

  // Reducer state belongs to exactly one visit. A new visit starts NEUTRAL
  // (fresh qualification required); the previous visit stays as context only.
  const priorReducer = prior?.reducer ?? null;
  const sameVisit = Boolean(ep.active && priorReducer?.episodeId === ep.episodeId);
  let reducerState = sameVisit ? priorReducer.state : null;
  if (ep.active && priorReducer?.episodeId && !sameVisit) reasonCodes.push("NEW_VISIT_REDUCER_RESET");

  let fixture = null;
  let preVisitExcluded = null;
  if (ep.active && authorized) {
    // Evidence clock = the later of the visit start and Engine 26 authorization:
    // no pre-visit bar can confirm anything in this visit.
    const authMs = Date.parse(handoff?.engine3AuthorizationStartedAt ?? candidate?.engine3AuthorizationStartedAt ?? "");
    const clockMs = Number.isFinite(authMs) ? Math.max(authMs, ep.startedAtMs) : ep.startedAtMs;
    // A bar that started before the visit clock is pre-visit price action even if
    // it closes after it (e.g. the 10:00-10:05 bar for a 10:03 visit). Drop such
    // straddling bars here, in the shadow layer, so #389's evidence (which keeps
    // closeTimeMs > start) only sees bars that start at/after the clock. Bars that
    // closed before the clock stay: #389 uses them only for the ATR at activation.
    const straddles = (b, durMs) => b.time * 1000 < clockMs && b.time * 1000 + durMs > clockMs;
    const visitOne = one.filter((b) => !straddles(b, 60000));
    const visitFive = five.filter((b) => !straddles(b, 300000));
    const droppedPreVisit5m = five.length - visitFive.length;
    const droppedPreVisit1m = one.length - visitOne.length;
    if (droppedPreVisit5m || droppedPreVisit1m) reasonCodes.push("PRE_VISIT_STRADDLING_BARS_EXCLUDED");
    preVisitExcluded = { bars5m: droppedPreVisit5m, bars1m: droppedPreVisit1m, evidenceClock: new Date(clockMs).toISOString() };
    fixture = runEngine3V6ResearchFixture({
      normalizedZoneInput: normalized,
      engine26LocationCandidate: candidate,
      engine26ReactionHandoff: { ...(handoff || {}), engine3AuthorizationStartedAt: new Date(clockMs).toISOString() },
      bars1m: visitOne,
      bars5m: visitFive,
      evaluationTimeMs: now,
      priorShadow: reducerState,
      v5: { canonical: { canonical: { direction: dir(v5Direction) } } },
      policy: { geometry: config.geometry, stability: config.stability },
    });
    reducerState = fixture.nextShadowState;
  }

  const priorVisitDirection = sameVisit ? dir(priorReducer?.state?.canonicalDirection) : "NEUTRAL";
  // Outside a visit the last direction is kept as a diagnostic ONLY for the same
  // candidate + zone identity. A zone/candidate change or no candidate resets it.
  const identityKey = tracked.state?.identityKey ?? null;
  const sameIdentity = Boolean(identityKey && prior?.directionView?.identityKey === identityKey);
  const carried = sameIdentity ? dir(prior?.directionView?.direction) : "NEUTRAL";
  if (!ep.active && !sameIdentity && dir(prior?.directionView?.direction) !== "NEUTRAL") reasonCodes.push("DIRECTION_RESET_IDENTITY_CHANGED");
  let direction = dir(fixture?.shadow?.canonicalDirection ?? (ep.active ? "NEUTRAL" : carried));
  // Belt-and-braces: never LONG -> SHORT (or back) inside one evaluation.
  if (fixture && priorVisitDirection !== "NEUTRAL" && direction !== "NEUTRAL" && direction !== priorVisitDirection) {
    direction = "NEUTRAL";
    reducerState = { ...reducerState, canonicalDirection: "NEUTRAL", convictionState: "INVALIDATED", invalidatedAtMs: now };
    reasonCodes.push("SAME_EVALUATION_REVERSAL_BLOCKED");
  }
  const establishedAtMs = num(reducerState?.establishedAtMs);
  const directionStatus = fixture
    ? (direction === "NEUTRAL" ? (fixture.shadow.invalidatedNow ? "INVALIDATED" : "NEUTRAL") : fixture.shadow.convictionState)
    : direction !== "NEUTRAL" ? "DIAGNOSTIC_OUTSIDE_EPISODE" : "NONE";

  // Entry eligibility: every condition must hold, checked every evaluation.
  const blockers = [];
  if (!authorized) blockers.push("ENGINE26_NOT_AUTHORIZED");
  if (!ep.active) blockers.push(ep.lastExit ? "PRICE_LEFT_ZONE_EPISODE_ENDED" : "NO_ACTIVE_ZONE_EPISODE");
  if (ep.active && !ep.priceInsideBandNow) {
    blockers.push(ep.asOfPrice === null ? "AS_OF_PRICE_UNAVAILABLE" : ep.farEdgeBreachNow ? "PRICE_BEYOND_FAR_EDGE_NOW" : "PRICE_OUTSIDE_BAND_NOW");
  }
  // After a far-edge breach (sweep) the visit holds, but the old call does not
  // come back by itself: a direction must be established after the breach.
  if (direction !== "NEUTRAL" && ep.active && ep.lastFarEdgeBreachAtMs !== null &&
      (establishedAtMs === null || establishedAtMs <= ep.lastFarEdgeBreachAtMs)) {
    blockers.push("DIRECTION_NOT_REESTABLISHED_AFTER_FAR_EDGE_BREACH");
  }
  if (direction === "NEUTRAL") blockers.push("NO_SHADOW_DIRECTION");
  if (direction !== "NEUTRAL" && ep.active && (establishedAtMs === null || establishedAtMs <= ep.startedAtMs)) {
    blockers.push("DIRECTION_NOT_ESTABLISHED_IN_THIS_VISIT");
  }
  const entryEligible = blockers.length === 0;

  const directionView = {
    direction,
    status: directionStatus,
    diagnosticOnly: !entryEligible,
    establishedAt: iso(establishedAtMs),
    establishedNow: fixture?.shadow?.establishedNow === true,
    invalidatedNow: fixture?.shadow?.invalidatedNow === true,
    reactionAnchor: num(reducerState?.reactionAnchor),
    breakoutReclaimedNow: fixture?.shadow?.breakoutBodyReclaimedNow === true,
    breakoutEdgeRetestHeldNow: fixture?.shadow?.breakoutEdgeRetestHeldNow === true,
    observedControl: fixture?.causal?.control?.controlState ?? null,
    observedQuality: fixture?.causal?.control?.quality ?? null,
    causalControlQualified: fixture?.causal?.qualified === true,
    postActivationBars5m: fixture?.causal?.postActivationBars5m ?? null,
    preVisitBarsExcluded: preVisitExcluded,
    reducerReasonCodes: fixture?.shadow?.reasonCodes ?? [],
    v5Direction: dir(v5Direction),
  };

  const lastCloseLabel = positionInZone(one.length ? Number(one.at(-1).close) : null, g);
  const output = {
    schema: SCHEMA,
    version: ENGINE3_SHADOW_VERSION,
    ...GUARANTEES,
    ok: true,
    status: entryEligible ? "ENTRY_ELIGIBLE_SHADOW" : ep.active ? "IN_EPISODE_NOT_ELIGIBLE" : "NO_ACTIVE_EPISODE",
    evaluatedAt: iso(now),
    candidateId,
    zoneId,
    engine26Authorized: authorized,
    episode: {
      episodeId: ep.episodeId,
      active: ep.active,
      visitNumber: ep.visitNumber,
      approachSide: ep.approachSide,
      startedAt: ep.startedAt,
      timeInEpisodeMs: ep.timeInEpisodeMs,
      barsInEpisode: ep.barsInEpisode,
      barsClosedInsideZone: ep.barsClosedInsideZone,
      midlineBandTouched: ep.midlineBandTouched,
      sweepBeyondFarEdge: ep.sweepBeyondFarEdge,
      farEdgeBreachNow: ep.farEdgeBreachNow,
      lastFarEdgeBreachAt: ep.lastFarEdgeBreachAt,
      band: ep.band,
      zone: ep.zone,
      lastExit: ep.lastExit,
      newCompleted1mBarsProcessed: ep.newCompleted1mBarsProcessed,
      lastProcessedBarClose: ep.lastProcessedBarClose,
    },
    directionView,
    entryEligible,
    entryEligibleReasons: entryEligible ? ["ALL_SHADOW_ENTRY_CONDITIONS_MET"] : blockers,
    position: {
      asOfPrice: ep.asOfPrice,
      asOfPriceSource: ep.asOfPriceSource,
      priceInsideBandNow: ep.priceInsideBandNow,
      now: ep.positionNow,
      lastCompleted1mClose: lastCloseLabel,
    },
    pathTag: null,
    pathTagCandidates: { A: null, B: null, C: null },
    pathTagStatus: config.paths.status,
    // Flat fields so Zone Lab can score shadow calls with its existing scorer:
    // a "call" is a transition of zoneLab.e3 into LONG/SHORT.
    zoneLab: {
      e3: entryEligible ? direction : "NEUTRAL",
      direction,
      entryEligible,
      episodeId: ep.episodeId,
      position: ep.positionNow?.position ?? null,
    },
    error: null,
    reasonCodes,
  };

  const nextState = {
    schema: STATE_SCHEMA,
    version: ENGINE3_SHADOW_VERSION,
    lastEvaluatedAtMs: now,
    episodeState: tracked.state,
    reducer: ep.active && reducerState ? { episodeId: ep.episodeId, state: reducerState } : (ep.active ? null : priorReducer),
    directionView: { direction, identityKey },
    lastOutput: output,
  };
  return { output, nextState };
}

export function buildEngine3Shadow(args = {}) {
  try {
    return core(args || {});
  } catch (error) {
    const message = String(error?.message ?? error).slice(0, MAX_ERROR_LEN);
    return {
      output: emptyOutput({
        evaluationTimeMs: args?.evaluationTimeMs ?? null,
        status: "SHADOW_ERROR_CAUGHT",
        reasonCodes: ["SHADOW_ERROR_CAUGHT"],
        error: message,
      }),
      nextState: null, // keep the stored state as it was
    };
  }
}

export default buildEngine3Shadow;
