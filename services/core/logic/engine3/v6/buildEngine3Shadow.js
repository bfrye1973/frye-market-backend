// Engine 3 SHADOW (Builder B1 + B2). Runs next to live Engine 3 v5 every cycle
// and publishes `confluence.context.reaction.engine3Shadow`. READ-ONLY: no
// consumer may read it for permission; it never changes v5, Engine 4, Engine 6,
// Engine 8 or any trade.
//
// Slice B1: zone-episode tracking (candidate + zone + visit), 15% approach-side
// tolerance, entryEligible separate from direction, PR #389 reuse.
// Slice B2 (#446): paths A/B/C on ONE evidence ledger and ONE reducer
// (buildEngine3ShadowEvidence + reduceEngine3ShadowDirection); the direction
// follows the current observed control in the visit (B1's "hold" is now a
// diagnostic of the inherited #389 reducer only); entry gates in
// resolveEngine3ShadowEntry (inside-zone, midline half gate, §2C, 5m break,
// Engine 18 early warning, stale); grade A++ / A / B.
// Fail-safe: buildEngine3Shadow never throws.

import { normalizeNegotiatedZone } from "../v5/zone/normalizeNegotiatedZone.js";
import { runEngine3V6ResearchFixture } from "./runEngine3V6ResearchFixture.js";
import { trackEngine3ZoneEpisode, positionInZone, zoneGeometry } from "./trackEngine3ZoneEpisode.js";
import { ENGINE3_SHADOW_CONFIG, ENGINE3_SHADOW_VERSION } from "./engine3ShadowConfig.js";
import { buildEngine3ShadowEvidence, normalizeCompletedBars, atrBefore, zoneBreakState, detectEdgeStory } from "./buildEngine3ShadowEvidence.js";
import { reduceEngine3ShadowDirection, emptyReducerState } from "./reduceEngine3ShadowDirection.js";
import { resolveEngine3ShadowEntry } from "./resolveEngine3ShadowEntry.js";
import { normalizeEngine18LocationContext } from "./engine3ShadowEngine18Location.js";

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

// Bars that START after the evaluation instant are future data: drop them
// BEFORE taking the last `max`, so a supplied future tail can never push real
// history out of the window (no lookahead either way).
function lastBars(bars, max, nowMs = null) {
  if (!Array.isArray(bars)) return [];
  const time = (b) => Number(b?.time ?? b?.t ?? b?.tSec);
  const notFuture = (b) => !Number.isFinite(nowMs) || time(b) * 1000 <= nowMs;
  return [...bars].filter((b) => b && typeof b === "object" && Number.isFinite(time(b)) && notFuture(b))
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
    shadowState: "UNAVAILABLE",
    conviction: null,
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
    grade: null,
    zoneLab: {
      e3: "NEUTRAL", direction: "NEUTRAL", entryEligible: false, path: null, grade: null,
      episodeId: null, position: null, version: ENGINE3_SHADOW_VERSION,
      scoreable: false, unscoreableReason: status,
    },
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
  engine18Record = null,
  engine4Volume = null,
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
      output: {
        ...prior.lastOutput,
        reasonCodes: [...(prior.lastOutput?.reasonCodes ?? []), "DUPLICATE_OR_REWOUND_EVALUATION_IGNORED"],
        // F4/F7 (#446 audit): a repeated output is not a new observation.
        zoneLab: { ...(prior.lastOutput?.zoneLab ?? {}), scoreable: false, unscoreableReason: "DUPLICATE_OR_REWOUND_EVALUATION" },
      },
      nextState: prior,
    };
  }

  // Inputs are copied; nothing passed in is ever mutated.
  const candidate = engine26LocationCandidate ? structuredClone(engine26LocationCandidate) : null;
  const handoff = engine26ReactionHandoff ? structuredClone(engine26ReactionHandoff) : null;
  const one = lastBars(bars1m, config.input.maxBars1m, now);
  const five = lastBars(bars5m, config.input.maxBars5m, now);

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
  // `inherited389` = the #389 reducer (diagnostic + causal control for path A);
  // `b2` = the B2 reducer that owns the published direction.
  const priorReducer = prior?.reducer ?? null;
  const sameVisit = Boolean(ep.active && priorReducer?.episodeId === ep.episodeId);
  let reducerState = sameVisit ? priorReducer.state : null;
  if (ep.active && priorReducer?.episodeId && !sameVisit) reasonCodes.push("NEW_VISIT_REDUCER_RESET");

  // Completed bars (no forming bar, no future bar) for the B2 evidence library.
  const all1m = normalizeCompletedBars(one, 60000, now, config.input.maxBars1m);
  const all5m = normalizeCompletedBars(five, 300000, now, config.input.maxBars5m);

  let fixture = null;
  let preVisitExcluded = null;
  let evidenceClock = null;
  let visit1m = [], visit5m = [];
  if (ep.active && authorized) {
    // Evidence clock = the later of the visit start and Engine 26 authorization:
    // no pre-visit bar can confirm anything in this visit.
    const declaredRaw = handoff?.engine3AuthorizationStartedAt ?? candidate?.engine3AuthorizationStartedAt ?? null;
    const authMs = Date.parse(declaredRaw ?? "");
    const declaredValid = Number.isFinite(authMs) && authMs <= now;
    const clockMs = declaredValid ? Math.max(authMs, ep.startedAtMs) : ep.startedAtMs;
    // F1 (#446 audit): publish the clock's provenance. The #389 fixture input is
    // the shadow's visit clock, NOT an Engine 26 timestamp; the original
    // Engine 26 field is reported unchanged next to it.
    evidenceClock = {
      at: new Date(clockMs).toISOString(),
      source: declaredValid && authMs >= ep.startedAtMs ? "ENGINE26_DECLARED_AUTHORIZATION" : "VISIT_START_OBSERVED_FROM_COMPLETED_1M",
      engine26DeclaredAuthorizationStartedAt: declaredRaw,
      engine26DeclaredStatus: declaredRaw === null ? "MISSING" : !Number.isFinite(authMs) ? "UNPARSEABLE" : authMs > now ? "FUTURE_IGNORED" : "VALID",
      fixtureClockSubstitutedByShadow: true,
      episodeProvenance: ep.provenance,
    };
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
      priorShadow: reducerState?.inherited389 ?? null,
      v5: { canonical: { canonical: { direction: dir(v5Direction) } } },
      policy: { geometry: config.geometry, stability: config.stability },
    });
    visit1m = all1m.filter((b) => b.startMs >= clockMs);
    visit5m = all5m.filter((b) => b.startMs >= clockMs);
  }

  // ---- B2: one evidence ledger -> one reducer -> entry gates ----------------
  const breakState = zoneBreakState(all5m, g, config.pathC);
  const edgeStory = detectEdgeStory({ bars1m: all1m, bars5m: all5m, g, breakState, evaluationTimeMs: now, config });
  let b2 = sameVisit ? (priorReducer?.state?.b2 ?? null) : null;
  let evidence = null;
  let reduced = null;
  if (ep.active && authorized) {
    if (!b2) b2 = { ...emptyReducerState(ep.episodeId), atr1m: atrBefore(all1m, ep.startedAtMs, config.atr.period1m) };
    evidence = buildEngine3ShadowEvidence({
      g, approachSide: ep.approachSide, visit1m, visit5m, all5m, atr1m: b2.atr1m,
      causal: fixture?.causal ?? null, lastFarEdgeBreachAtMs: ep.lastFarEdgeBreachAtMs, edgeStory,
      all1m, visitStartMs: ep.startedAtMs, evaluationTimeMs: now, config,
    });
    reduced = reduceEngine3ShadowDirection({
      priorState: b2, episodeId: ep.episodeId, evidence, visit1m, evaluationTimeMs: now,
      lastFarEdgeBreachAtMs: ep.lastFarEdgeBreachAtMs, config,
    });
    b2 = { ...reduced.state, atr1m: b2.atr1m };
    reasonCodes.push(...reduced.reasonCodes.map((r) => `B2_${r}`));
  }

  // Owner directive Dec 1 rule 1: outside the zone = no live call. Outside a
  // visit the published direction is NEUTRAL (WAIT / OUT_OF_ZONE); the last
  // visit's direction is kept only as `lastVisitDirection` (diagnostic, same
  // candidate + zone identity), never as a qualified call.
  const identityKey = tracked.state?.identityKey ?? null;
  const sameIdentity = Boolean(identityKey && prior?.directionView?.identityKey === identityKey);
  const carried = sameIdentity ? dir(prior?.directionView?.lastVisitDirection ?? prior?.directionView?.direction) : "NEUTRAL";
  if (!ep.active && !sameIdentity && dir(prior?.directionView?.lastVisitDirection ?? prior?.directionView?.direction) !== "NEUTRAL") reasonCodes.push("DIRECTION_RESET_IDENTITY_CHANGED");
  // Sentinel #9: nothing stored is published while Engine 26 has not authorized.
  const direction = ep.active && authorized ? dir(b2?.direction) : "NEUTRAL";
  const lastVisitDirection = ep.active ? direction : carried;
  const establishedAtMs = num(b2?.establishedAtMs);

  // Engine 26 watch side (owner rule 6) and Engine 18 location (if wired).
  // Sentinel #8: live Engine 26 leaves expectedReversalDirection /
  // expectedReactionDirection null outside a promoted contact and sets
  // directionBias (published as tradeDirectionBias / expectedReactionDirection
  // in the compact candidate). Take the first field that names a side.
  const sideOf = (x) => {
    const v = String(x ?? "").toUpperCase();
    return ["LONG", "BULLISH", "BUY", "UP"].includes(v) ? "LONG" : ["SHORT", "BEARISH", "SELL", "DOWN"].includes(v) ? "SHORT" : null;
  };
  const watchFields = [
    ["expectedReactionDirection", candidate?.expectedReactionDirection],
    ["expectedReversalDirection", candidate?.expectedReversalDirection],
    ["directionBias", candidate?.directionBias],
    ["tradeDirectionBias", candidate?.tradeDirectionBias],
    ["handoff.expectedReactionDirection", handoff?.expectedReactionDirection],
  ];
  const watchHit = watchFields.find(([, v]) => sideOf(v));
  const engine26WatchSide = watchHit ? sideOf(watchHit[1]) : "NEUTRAL";
  const engine26WatchSideSource = watchHit ? watchHit[0] : null;
  const engine18 = normalizeEngine18LocationContext({ engine18Record, g, evaluationTimeMs: now, config });

  // Owner rule 5: Engine 4 volume on a completed bar at/after the A++ pivot.
  const e4RelVol = num(engine4Volume?.relVol);
  const e4BarMs = num(engine4Volume?.completedBarTimeSec) !== null ? engine4Volume.completedBarTimeSec * 1000 : null;
  const isMidlineC = b2?.path === "C" && b2?.subtype === "MIDLINE";
  // Engine 4 publishes the latest completed 5m bar only, so a confirmation is
  // remembered for this setup (same pivot) once seen.
  const volumeNow = isMidlineC && e4RelVol !== null && e4BarMs !== null && e4BarMs + 300000 <= now &&
    e4BarMs + 300000 > num(b2?.pivotStartMs) && e4RelVol >= config.pathC.aPlusPlusMinRelVol;
  if (volumeNow && b2) b2 = { ...b2, aPlusPlusVolume: { pivotStartMs: b2.pivotStartMs, relVol: e4RelVol, barMs: e4BarMs } };
  const volumeConfirmed = !isMidlineC ? true : volumeNow || (b2?.aPlusPlusVolume?.pivotStartMs === b2?.pivotStartMs && b2?.aPlusPlusVolume != null);
  const nextReducerState = ep.active && fixture ? { inherited389: fixture.nextShadowState, b2 } : null;
  const entry = resolveEngine3ShadowEntry({
    authorized, ep, g, reducer: b2 ? { ...b2, direction, volumeConfirmed } : { direction },
    breakState: evidence?.breakState ?? null, engine18, engine26WatchSide, visit1m, evaluationTimeMs: now, config,
  });
  const entryEligible = entry.entryEligible;
  const blockers = entry.blockers;
  const conflict = (reduced?.reasonCodes ?? []).includes("CONFLICTING_EVIDENCE_NEUTRAL");
  const shadowState = !ep.active ? "OUT_OF_ZONE"
    : entryEligible ? direction
    : conflict ? "MIXED"
    : edgeStory.active ? "REJECTION"
    : "WAIT";

  const directionStatus = !ep.active ? (lastVisitDirection !== "NEUTRAL" ? "WAIT_OUT_OF_ZONE_LAST_VISIT_DIAGNOSTIC" : "WAIT_OUT_OF_ZONE")
    : direction === "NEUTRAL" ? (reduced?.withdrawnNow ? "WITHDRAWN" : "NEUTRAL")
    : "ESTABLISHED";

  const directionView = {
    direction,
    status: directionStatus,
    diagnosticOnly: !entryEligible,
    lastVisitDirection,
    establishedAt: iso(establishedAtMs),
    establishedNow: reduced?.establishedNow === true,
    withdrawnNow: reduced?.withdrawnNow === true,
    rearmedNow: reduced?.rearmedNow === true,
    withdrawReason: b2?.withdrawReason ?? null,
    qualificationEpoch: b2?.epoch ?? 0,
    reactionAnchor: num(b2?.anchor),
    observedControl: evidence?.observed5m ?? fixture?.causal?.control?.controlState ?? null,
    observedControl1m: evidence?.observed1m ?? null,
    observedControl5m: evidence?.observed5m ?? null,
    observedQuality: fixture?.causal?.control?.quality ?? null,
    causalControlQualified: fixture?.causal?.qualified === true,
    postActivationBars5m: fixture?.causal?.postActivationBars5m ?? null,
    chop: evidence?.chop ?? null,
    preVisitBarsExcluded: preVisitExcluded,
    evidenceClock,
    inherited389: fixture ? {
      direction: dir(fixture.shadow?.canonicalDirection),
      convictionState: fixture.shadow?.convictionState ?? null,
      breakoutReclaimedNow: fixture.shadow?.breakoutBodyReclaimedNow === true,
      breakoutEdgeRetestHeldNow: fixture.shadow?.breakoutEdgeRetestHeldNow === true,
      reasonCodes: fixture.shadow?.reasonCodes ?? [],
      readiness: fixture.readiness ? { status: fixture.readiness.status ?? null, reasonCodes: fixture.readiness.reasonCodes ?? [] } : null,
      diagnosticOnly: true,
    } : null,
    reducerReasonCodes: reduced?.reasonCodes ?? [],
    v5Direction: dir(v5Direction),
  };

  const pathTag = direction !== "NEUTRAL" ? (b2?.path ?? null) : null;
  const grade = entry.grade;
  const lastCloseLabel = positionInZone(one.length ? Number(one.at(-1).close) : null, g);
  const output = {
    schema: SCHEMA,
    version: ENGINE3_SHADOW_VERSION,
    ...GUARANTEES,
    ok: true,
    status: entryEligible ? "ENTRY_ELIGIBLE_SHADOW" : ep.active ? "IN_EPISODE_NOT_ELIGIBLE" : "NO_ACTIVE_EPISODE",
    shadowState,
    conviction: entryEligible ? "NORMAL" : null, // the shadow never labels a call STRONG
    evaluatedAt: iso(now),
    candidateId,
    zoneId,
    engine26Authorized: authorized,
    engine26WatchSide,
    engine26WatchSideSource,
    episode: {
      episodeId: ep.episodeId,
      active: ep.active,
      visitNumber: ep.visitNumber,
      approachSide: ep.approachSide,
      provenance: ep.provenance,
      startedAt: ep.startedAt,
      timeInEpisodeMs: ep.timeInEpisodeMs,
      barsInEpisode: ep.barsInEpisode,
      completedBarsInVisitEvidence: visit1m.length,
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
    pathTag,
    pathSubtype: direction !== "NEUTRAL" ? (b2?.subtype ?? null) : null,
    supportingPaths: direction !== "NEUTRAL" ? (b2?.supportingPaths ?? []) : [],
    // Subtypes with fresh evidence in THIS evaluation (Sentinel #1); exemptions use only these.
    currentPathSubtypes: direction !== "NEUTRAL" ? (b2?.currentSubtypes ?? []) : [],
    pathTagStatus: config.paths.status,
    grade,
    gradeBeforeConflicts: entry.cleanGrade,
    gradeConflicts: entry.conflicts,
    gradePendingOwner: direction === "SHORT" && b2?.gradePendingOwner === true,
    aPlusPlusVolume: isMidlineC ? {
      confirmed: volumeConfirmed, relVol: b2?.aPlusPlusVolume?.relVol ?? e4RelVol, completedBarTime: iso(b2?.aPlusPlusVolume?.barMs ?? e4BarMs),
      source: engine4Volume?.source ?? null, reason: volumeConfirmed ? "ENGINE4_VOLUME_ON_COMPLETED_BAR" : "ENGINE4_VOLUME_NOT_CONFIRMED_GRADE_A",
    } : null,
    edgeStory: edgeStory.active ?? null,
    evidence: evidence ? {
      candidates: {
        LONG: evidence.candidates.LONG.map((c) => ({ path: c.path, subtype: c.subtype, latestEvidenceAt: iso(c.latestEvidenceCloseMs), metrics: c.metrics })),
        SHORT: evidence.candidates.SHORT.map((c) => ({ path: c.path, subtype: c.subtype, latestEvidenceAt: iso(c.latestEvidenceCloseMs), metrics: c.metrics })),
      },
      ledger: evidence.ledger.slice(-40).map((f) => ({ id: f.id, family: f.family, kind: f.kind, direction: f.direction, paths: f.paths, barClose: iso(f.barCloseMs) })),
      breakState: evidence.breakState,
      atr1mPreVisit: b2?.atr1m ?? null,
    } : null,
    location: { engine18 },
    // Flat fields so Zone Lab can score shadow calls with its existing scorer:
    // a "call" is a transition of zoneLab.e3 into LONG/SHORT.
    zoneLab: {
      e3: entryEligible ? direction : "NEUTRAL",
      direction,
      entryEligible,
      path: entryEligible ? pathTag : null,
      grade: entryEligible ? grade : null,
      state: shadowState,
      episodeId: ep.episodeId,
      position: ep.positionNow?.position ?? null,
      version: ENGINE3_SHADOW_VERSION,
      episodeProvenance: ep.provenance,
      scoreable: true,
      unscoreableReason: null,
    },
    error: null,
    reasonCodes,
  };

  const nextState = {
    schema: STATE_SCHEMA,
    version: ENGINE3_SHADOW_VERSION,
    lastEvaluatedAtMs: now,
    episodeState: tracked.state,
    reducer: ep.active && nextReducerState ? { episodeId: ep.episodeId, state: nextReducerState } : (ep.active ? null : priorReducer),
    directionView: { direction, lastVisitDirection, identityKey },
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
