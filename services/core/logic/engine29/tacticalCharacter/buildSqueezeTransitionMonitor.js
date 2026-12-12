// services/core/logic/engine29/tacticalCharacter/buildSqueezeTransitionMonitor.js
//
// Engine 29 — 10m / 20m live transition monitor v1.5
//
// Authority:
// - diagnostic only
// - never overwrites 30m, 1H, or 1W
//
// v1.4 fixes three live-session issues:
// 1) ES 10m/20m is the PRIMARY live direction/momentum anchor.
// 2) SQUEEZE_* labels are reserved for an actual parent 30m squeeze.
// 3) A confirmed 30m broad move can transition to BROAD_MOVE_NARROWING
//    when the newest 10m participation deteriorates.
// 4) Tight overlapping 10m price action can be labeled as consolidation
//    without changing 30m MOVE authority.

const EPS = 1e-9;

const MATERIAL_ES_10M_PCT = 0.03;
const MATERIAL_ES_20M_PCT = 0.05;
const MATERIAL_HEADLINE_10M_PCT = 0.03;
const MATERIAL_HEADLINE_20M_PCT = 0.05;
const MATERIAL_BREADTH_10M_PCT = 0.02;
const CONTRARY_VIX_10M_PCT = 0.10;

export const ENGINE29_SQUEEZE_MONITOR_STATES = Object.freeze({
  MONITORING: "MONITORING",

  SQUEEZE_ACCELERATING: "SQUEEZE_ACCELERATING",
  SQUEEZE_HOLDING: "SQUEEZE_HOLDING",
  SQUEEZE_WEAKENING: "SQUEEZE_WEAKENING",
  SQUEEZE_FADING: "SQUEEZE_FADING",
  SQUEEZE_FAILED: "SQUEEZE_FAILED",

  UPSIDE_MOMENTUM_ACCELERATING: "UPSIDE_MOMENTUM_ACCELERATING",
  DOWNSIDE_MOMENTUM_ACCELERATING: "DOWNSIDE_MOMENTUM_ACCELERATING",
  UPSIDE_MOMENTUM_WEAKENING: "UPSIDE_MOMENTUM_WEAKENING",
  DOWNSIDE_MOMENTUM_WEAKENING: "DOWNSIDE_MOMENTUM_WEAKENING",

  PULLBACK_WITHIN_UPSIDE_IMPULSE: "PULLBACK_WITHIN_UPSIDE_IMPULSE",
  BOUNCE_WITHIN_DOWNSIDE_IMPULSE: "BOUNCE_WITHIN_DOWNSIDE_IMPULSE",

  COUNTERTREND_BUYING_BROADENING: "COUNTERTREND_BUYING_BROADENING",
  COUNTERTREND_SELLING_BROADENING: "COUNTERTREND_SELLING_BROADENING",
  COUNTERTREND_RALLY_FADING: "COUNTERTREND_RALLY_FADING",
  COUNTERTREND_SELLOFF_FADING: "COUNTERTREND_SELLOFF_FADING",

  BROADENING_INTO_RALLY: "BROADENING_INTO_RALLY",
  BROADENING_INTO_SELLOFF: "BROADENING_INTO_SELLOFF",
  BROAD_MOVE_NARROWING: "BROAD_MOVE_NARROWING",

  CONSOLIDATING_NEAR_HIGHS: "CONSOLIDATING_NEAR_HIGHS",
  CONSOLIDATING_NEAR_LOWS: "CONSOLIDATING_NEAR_LOWS",
  RANGE_COMPRESSION: "RANGE_COMPRESSION",
});

export const ENGINE29_PARTICIPATION_STATES = Object.freeze({
  BROAD: "BROAD",
  PARTIAL: "PARTIAL",
  NARROW: "NARROW",
  MIXED: "MIXED",
  UNKNOWN: "UNKNOWN",
});

function finite(value) {
  return Number.isFinite(value);
}

function pct(from, to) {
  if (!finite(from) || !finite(to) || Math.abs(from) < EPS) return null;
  return ((to - from) / from) * 100;
}

function avg(values) {
  const good = values.filter(finite);
  return good.length
    ? good.reduce((sum, value) => sum + value, 0) / good.length
    : null;
}

function closeOf(bar) {
  return bar?.close ?? bar?.c ?? null;
}

function openOf(bar) {
  return bar?.open ?? bar?.o ?? null;
}

function highOf(bar) {
  return bar?.high ?? bar?.h ?? null;
}

function lowOf(bar) {
  return bar?.low ?? bar?.l ?? null;
}

function barTime(bar) {
  return bar?.time ?? bar?.t ?? null;
}

function moveFromBars(bars) {
  if (!Array.isArray(bars) || bars.length < 4) {
    return {
      available: false,
      move10: null,
      move20: null,
      prior10: null,
      latestClose: null,
      latestTime: null,
    };
  }

  const b0 = bars.at(-1);
  const b1 = bars.at(-2);
  const b2 = bars.at(-3);

  return {
    available: true,
    move10: pct(closeOf(b1), closeOf(b0)),
    move20: pct(closeOf(b2), closeOf(b0)),
    prior10: pct(closeOf(b2), closeOf(b1)),
    latestClose: closeOf(b0),
    latestTime: barTime(b0),
  };
}


export function detectRecentImpulseContext(bars, parent, fast) {
  const usable = (Array.isArray(bars) ? bars : [])
    .filter((bar) =>
      [closeOf(bar), barTime(bar)].every(finite)
    )
    .slice(-7);

  if (usable.length < 4) {
    return {
      available: false,
      activePullback: false,
      direction: null,
      reason: "INSUFFICIENT_RECENT_10M_BARS",
    };
  }

  // The newest bar is the current reaction. Measure the dominant move that
  // happened immediately before it so one counter-bar cannot erase the path.
  const prior = usable.slice(0, -1);
  let best = null;

  for (let i = 0; i < prior.length - 1; i += 1) {
    for (let j = i + 1; j < prior.length; j += 1) {
      const from = closeOf(prior[i]);
      const to = closeOf(prior[j]);
      const movePct = pct(from, to);

      if (!finite(movePct)) continue;

      const candidate = {
        direction: movePct > 0 ? "UP" : movePct < 0 ? "DOWN" : "FLAT",
        movePct,
        absMovePct: Math.abs(movePct),
        originClose: from,
        extremeClose: to,
        originTime: barTime(prior[i]),
        extremeTime: barTime(prior[j]),
      };

      if (
        candidate.direction !== "FLAT" &&
        (!best || candidate.absMovePct > best.absMovePct)
      ) {
        best = candidate;
      }
    }
  }

  if (!best || best.absMovePct < MATERIAL_ES_20M_PCT) {
    return {
      available: Boolean(best),
      activePullback: false,
      direction: best?.direction ?? null,
      movePct: best?.movePct ?? null,
      absMovePct: best?.absMovePct ?? null,
      reason: "NO_MATERIAL_RECENT_IMPULSE",
    };
  }

  const latestClose = closeOf(usable.at(-1));
  const priorClose = closeOf(usable.at(-2));
  const current10Pct = pct(priorClose, latestClose);
  const denominator = Math.abs(best.extremeClose - best.originClose);

  const retainedFraction =
    denominator > EPS
      ? best.direction === "UP"
        ? (latestClose - best.originClose) / denominator
        : (best.originClose - latestClose) / denominator
      : null;

  const retracementFraction =
    finite(retainedFraction)
      ? 1 - retainedFraction
      : null;

  const currentOpposesImpulse =
    finite(current10Pct) &&
    (
      (best.direction === "UP" && current10Pct < 0) ||
      (best.direction === "DOWN" && current10Pct > 0)
    );

  // Parent authority wins when present. Without a parent, the existing 30m
  // fast-tactical direction is the context owner for whether the prior impulse
  // is still the dominant short-horizon move.
  const contextAligned =
    parent?.active === true
      ? parent.direction === best.direction
      : fast?.direction === best.direction;

  // Midpoint retention is structural, not a tuned momentum threshold:
  // if more than half of the dominant impulse remains intact, one opposing
  // 10m bar is a pullback/bounce inside that impulse, not a new acceleration.
  const midpointRetained =
    finite(retainedFraction) &&
    retainedFraction >= 0.5;

  return {
    available: true,
    activePullback:
      currentOpposesImpulse &&
      contextAligned &&
      midpointRetained,
    direction: best.direction,
    movePct: best.movePct,
    absMovePct: best.absMovePct,
    originClose: best.originClose,
    extremeClose: best.extremeClose,
    originTime: best.originTime,
    extremeTime: best.extremeTime,
    latestClose,
    current10Pct,
    retainedFraction,
    retracementFraction,
    currentOpposesImpulse,
    contextAligned,
    midpointRetained,
    reason:
      currentOpposesImpulse && contextAligned && midpointRetained
        ? "COUNTER_BAR_WITHIN_RETAINED_DOMINANT_IMPULSE"
        : "RECENT_IMPULSE_NOT_PROTECTING_CURRENT_MOVE",
  };
}

export function detectConsolidation(bars, parent, fast) {
  const usable = (Array.isArray(bars) ? bars : [])
    .filter((bar) =>
      [openOf(bar), highOf(bar), lowOf(bar), closeOf(bar)].every(finite)
    );

  const windowSize = 6;
  const contextSize = 12;

  if (usable.length < windowSize) {
    return {
      active: false,
      state: null,
      reason: "INSUFFICIENT_10M_BARS",
      windowSize,
    };
  }

  const recent = usable.slice(-windowSize);
  const contextBars = usable.slice(-Math.min(contextSize, usable.length));

  const recentHigh = Math.max(...recent.map(highOf));
  const recentLow = Math.min(...recent.map(lowOf));
  const contextHigh = Math.max(...contextBars.map(highOf));
  const contextLow = Math.min(...contextBars.map(lowOf));

  const firstClose = closeOf(recent[0]);
  const latestClose = closeOf(recent.at(-1));
  const mid = (recentHigh + recentLow) / 2;

  const rangePct =
    finite(mid) && Math.abs(mid) > EPS
      ? ((recentHigh - recentLow) / mid) * 100
      : null;

  const netMovePct =
    finite(firstClose) && finite(latestClose)
      ? Math.abs(pct(firstClose, latestClose) ?? 0)
      : null;

  let pathTravelPct = 0;
  let pathSteps = 0;

  for (let i = 1; i < recent.length; i += 1) {
    const step = pct(closeOf(recent[i - 1]), closeOf(recent[i]));
    if (!finite(step)) continue;
    pathTravelPct += Math.abs(step);
    pathSteps += 1;
  }

  const efficiency =
    pathSteps > 0 && pathTravelPct > EPS && finite(netMovePct)
      ? netMovePct / pathTravelPct
      : null;

  let overlaps = 0;
  let overlapPairs = 0;

  for (let i = 1; i < recent.length; i += 1) {
    const prevHigh = highOf(recent[i - 1]);
    const prevLow = lowOf(recent[i - 1]);
    const curHigh = highOf(recent[i]);
    const curLow = lowOf(recent[i]);

    if (![prevHigh, prevLow, curHigh, curLow].every(finite)) continue;

    overlapPairs += 1;
    if (Math.min(prevHigh, curHigh) >= Math.max(prevLow, curLow)) {
      overlaps += 1;
    }
  }

  const overlapFraction =
    overlapPairs > 0 ? overlaps / overlapPairs : null;

  const tightRange = finite(rangePct) && rangePct <= 0.22;
  const lowNetDisplacement = finite(netMovePct) && netMovePct <= 0.10;
  const lowEfficiency = finite(efficiency) && efficiency <= 0.45;
  const repeatedOverlap =
    finite(overlapFraction) && overlapFraction >= 0.60;

  const active =
    tightRange &&
    lowNetDisplacement &&
    lowEfficiency &&
    repeatedOverlap;

  const parentDirection =
    parent?.direction === "UP" || parent?.direction === "DOWN"
      ? parent.direction
      : fast?.direction === "UP" || fast?.direction === "DOWN"
        ? fast.direction
        : "NEUTRAL";

  const distanceFromContextHighPct =
    finite(contextHigh) && finite(latestClose)
      ? Math.max(0, ((contextHigh - latestClose) / contextHigh) * 100)
      : null;

  const distanceFromContextLowPct =
    finite(contextLow) && finite(latestClose)
      ? Math.max(0, ((latestClose - contextLow) / contextLow) * 100)
      : null;

  const nearHigh =
    active &&
    parentDirection === "UP" &&
    finite(distanceFromContextHighPct) &&
    distanceFromContextHighPct <= 0.18;

  const nearLow =
    active &&
    parentDirection === "DOWN" &&
    finite(distanceFromContextLowPct) &&
    distanceFromContextLowPct <= 0.18;

  const state = !active
    ? null
    : nearHigh
      ? ENGINE29_SQUEEZE_MONITOR_STATES.CONSOLIDATING_NEAR_HIGHS
      : nearLow
        ? ENGINE29_SQUEEZE_MONITOR_STATES.CONSOLIDATING_NEAR_LOWS
        : ENGINE29_SQUEEZE_MONITOR_STATES.RANGE_COMPRESSION;

  return {
    active,
    state,
    parentDirection,
    windowSize,
    recentHigh,
    recentLow,
    contextHigh,
    contextLow,
    latestClose,
    rangePct,
    netMovePct,
    pathTravelPct,
    efficiency,
    overlapFraction,
    tightRange,
    lowNetDisplacement,
    lowEfficiency,
    repeatedOverlap,
    nearHigh,
    nearLow,
    distanceFromContextHighPct,
    distanceFromContextLowPct,
    reason: active
      ? "TIGHT_OVERLAPPING_10M_RANGE"
      : "NO_QUALIFIED_10M_CONSOLIDATION",
  };
}

function symbolMove(entry) {
  return moveFromBars(entry?.liveMonitor?.bars);
}

function buildMoves(symbols) {
  const result = {};
  for (const [symbol, entry] of Object.entries(symbols || {})) {
    result[symbol] = symbolMove(entry);
  }
  return result;
}

function block(moves, names) {
  const available = names
    .map((symbol) => ({ symbol, ...moves[symbol] }))
    .filter((item) => item.available);

  return {
    symbols: available,
    availableCount: available.length,
    move10: avg(available.map((item) => item.move10)),
    move20: avg(available.map((item) => item.move20)),
    prior10: avg(available.map((item) => item.prior10)),
  };
}

function resolveDirection(primaryMove) {
  const composite = avg([
    primaryMove?.move10,
    primaryMove?.move20,
  ]);

  if (!finite(composite)) return "FLAT";
  if (composite > 0.015) return "UP";
  if (composite < -0.015) return "DOWN";
  return "FLAT";
}

function directionalMagnitude(value, direction) {
  if (!finite(value)) return null;
  if (direction === "UP") return value;
  if (direction === "DOWN") return -value;
  return 0;
}

function materiallyAligned(value, direction, minimumPct) {
  const magnitude = directionalMagnitude(value, direction);
  return finite(magnitude) && magnitude >= minimumPct;
}

function aligned(value, direction) {
  if (!finite(value)) return false;
  if (direction === "UP") return value > 0;
  if (direction === "DOWN") return value < 0;
  return false;
}

function opposing(value, direction) {
  if (!finite(value)) return false;
  if (direction === "UP") return value < 0;
  if (direction === "DOWN") return value > 0;
  return false;
}

function momentumWeakening(current10, prior10, direction) {
  if (!finite(current10) || !finite(prior10)) return false;
  if (direction === "UP") return current10 < prior10;
  if (direction === "DOWN") return current10 > prior10;
  return false;
}

function momentumAccelerating(current10, prior10, direction) {
  if (!finite(current10) || !finite(prior10)) return false;
  if (direction === "UP") return current10 > prior10 && current10 > 0;
  if (direction === "DOWN") return current10 < prior10 && current10 < 0;
  return false;
}

function participationFor({ direction, headline10, breadth10 }) {
  if (
    direction === "FLAT" ||
    !finite(headline10) ||
    !finite(breadth10)
  ) {
    return ENGINE29_PARTICIPATION_STATES.UNKNOWN;
  }

  const h = directionalMagnitude(headline10, direction);
  const b = directionalMagnitude(breadth10, direction);

  if (!finite(h) || h <= 0) {
    return ENGINE29_PARTICIPATION_STATES.MIXED;
  }

  if (!finite(b) || b <= 0) {
    return ENGINE29_PARTICIPATION_STATES.NARROW;
  }

  const ratio = b / Math.max(Math.abs(h), EPS);

  if (ratio >= 0.8) return ENGINE29_PARTICIPATION_STATES.BROAD;
  if (ratio >= 0.5) return ENGINE29_PARTICIPATION_STATES.PARTIAL;
  return ENGINE29_PARTICIPATION_STATES.NARROW;
}

function contraryVix(vix10, direction) {
  if (!finite(vix10)) return false;
  if (direction === "UP") return vix10 >= CONTRARY_VIX_10M_PCT;
  if (direction === "DOWN") return vix10 <= -CONTRARY_VIX_10M_PCT;
  return false;
}

function normalizeParentMove(parentMoveCharacter) {
  const parent =
    typeof parentMoveCharacter === "object"
      ? parentMoveCharacter?.parent ||
        parentMoveCharacter?.directionalMoveParent ||
        null
      : null;

  const legacyMoveCharacter =
    typeof parentMoveCharacter === "string"
      ? parentMoveCharacter
      : parentMoveCharacter?.moveCharacter ?? null;

  const parentActive =
    parent?.active === true &&
    (parent?.direction === "UP" || parent?.direction === "DOWN");

  const direction = parentActive
    ? parent.direction
    : typeof parentMoveCharacter === "object"
      ? parentMoveCharacter?.direction ?? null
      : null;

  const state = parentActive
    ? direction === "UP"
      ? "UPSIDE_MOVE_ACTIVE"
      : "DOWNSIDE_MOVE_ACTIVE"
    : legacyMoveCharacter === "UPSIDE_MOVE_ACTIVE" ||
        legacyMoveCharacter === "DOWNSIDE_MOVE_ACTIVE"
      ? legacyMoveCharacter
      : "NO_ACTIVE_MOVE";

  const squeeze =
    typeof parentMoveCharacter === "object"
      ? parentMoveCharacter?.character?.squeeze || null
      : null;

  const broadConfirmation =
    typeof parentMoveCharacter === "object"
      ? parentMoveCharacter?.character?.broadConfirmation || null
      : null;

  return {
    moveCharacter: state,
    direction:
      parentActive
        ? direction
        : state === "UPSIDE_MOVE_ACTIVE"
          ? "UP"
          : state === "DOWNSIDE_MOVE_ACTIVE"
            ? "DOWN"
            : "FLAT",
    active:
      parentActive ||
      state === "UPSIDE_MOVE_ACTIVE" ||
      state === "DOWNSIDE_MOVE_ACTIVE",

    squeezeActive: squeeze?.active === true,
    squeezeDirection: squeeze?.active === true
      ? squeeze?.direction ?? null
      : null,

    broadMoveActive:
      broadConfirmation?.confirmed === true,

    source: parent ? "CANONICAL_PARENT" : "LEGACY_PARENT_COMPATIBILITY",
  };
}

function normalizeFastTacticalState(fastTacticalState) {
  const state =
    typeof fastTacticalState === "string"
      ? fastTacticalState
      : fastTacticalState?.state ?? null;

  const s = String(state || "").toUpperCase();

  let direction = "NEUTRAL";

  if (
    s.includes("BUYING_PRESSURE") ||
    s.includes("BROAD_MOVE_UP") ||
    s.includes("UPSIDE_SQUEEZE") ||
    s.includes("RECOVERY_ATTEMPT")
  ) {
    direction = "UP";
  } else if (
    s.includes("SELLING_PRESSURE") ||
    s.includes("BROAD_MOVE_DOWN") ||
    s.includes("DOWNSIDE_SQUEEZE")
  ) {
    direction = "DOWN";
  }

  return {
    state,
    direction,
    broadMove:
      s.includes("BROAD_MOVE_UP") ||
      s.includes("BROAD_MOVE_DOWN"),
  };
}

function buildGuardrails({
  direction,
  es,
  headline,
  breadth,
  leadership,
  credit,
  financials,
  vix,
}) {
  const es10Material = materiallyAligned(
    es.move10,
    direction,
    MATERIAL_ES_10M_PCT
  );

  const es20Material = materiallyAligned(
    es.move20,
    direction,
    MATERIAL_ES_20M_PCT
  );

  const headline10Material = materiallyAligned(
    headline.move10,
    direction,
    MATERIAL_HEADLINE_10M_PCT
  );

  const headline20Material = materiallyAligned(
    headline.move20,
    direction,
    MATERIAL_HEADLINE_20M_PCT
  );

  const breadth10Material = materiallyAligned(
    breadth.move10,
    direction,
    MATERIAL_BREADTH_10M_PCT
  );

  const leadershipOpposing = opposing(
    leadership.move10,
    direction
  );

  const leadershipWeakening = momentumWeakening(
    leadership.move10,
    leadership.prior10,
    direction
  );

  const creditConfirming = aligned(credit.move10, direction);
  const financialsConfirming = aligned(financials.move10, direction);
  const vixContrary = contraryVix(vix.move10, direction);

  return {
    es10Material,
    es20Material,
    headline10Material,
    headline20Material,
    breadth10Material,
    leadershipOpposing,
    leadershipWeakening,
    creditConfirming,
    financialsConfirming,
    vixContrary,

    broadeningEligible:
      es10Material &&
      es20Material &&
      headline10Material &&
      headline20Material &&
      breadth10Material &&
      !leadershipOpposing &&
      !leadershipWeakening &&
      creditConfirming &&
      financialsConfirming &&
      !vixContrary,
  };
}

function resolveContext(direction, parent) {
  if (direction === "FLAT") return "NO_LIVE_DIRECTION";
  if (parent?.active !== true) return "NO_ACTIVE_PARENT";
  if (parent?.direction === direction) return "ALIGNED_WITH_PARENT";
  return "COUNTERTREND_TO_PARENT";
}

function legacyContextFromParent(contextVsParent) {
  if (contextVsParent === "ALIGNED_WITH_PARENT") return "ALIGNED_WITH_30M";
  if (contextVsParent === "COUNTERTREND_TO_PARENT") return "COUNTERTREND_TO_30M";
  if (contextVsParent === "NO_ACTIVE_PARENT") return "FAST_NEUTRAL";
  return "NO_LIVE_DIRECTION";
}

function resolveState({
  direction,
  participation,
  es,
  headline,
  breadth,
  leadership,
  guardrails,
  parent,
  fast,
  contextVsParent,
  consolidation,
  recentImpulse,
}) {
  if (
    consolidation?.active &&
    consolidation?.state &&
    !parent.squeezeActive
  ) {
    return consolidation.state;
  }

  if (direction === "FLAT") {
    return ENGINE29_SQUEEZE_MONITOR_STATES.MONITORING;
  }

  const esAligned10 = aligned(es.move10, direction);
  const esAligned20 = aligned(es.move20, direction);
  const esOpposing10 = opposing(es.move10, direction);

  const breadthOpposing10 = opposing(breadth.move10, direction);
  const leadershipOpposing10 = opposing(leadership.move10, direction);

  const esWeakening = momentumWeakening(
    es.move10,
    es.prior10,
    direction
  );

  const esAccelerating = momentumAccelerating(
    es.move10,
    es.prior10,
    direction
  );

  // 1) SQUEEZE semantics only when a real parent 30m squeeze exists.
  if (parent.squeezeActive) {
    if (
      esOpposing10 &&
      breadthOpposing10 &&
      (leadershipOpposing10 || guardrails.vixContrary)
    ) {
      return ENGINE29_SQUEEZE_MONITOR_STATES.SQUEEZE_FAILED;
    }

    if (esOpposing10) {
      return ENGINE29_SQUEEZE_MONITOR_STATES.SQUEEZE_FADING;
    }

    if (
      !guardrails.es10Material ||
      !guardrails.es20Material ||
      esWeakening ||
      guardrails.leadershipWeakening ||
      guardrails.vixContrary
    ) {
      return ENGINE29_SQUEEZE_MONITOR_STATES.SQUEEZE_WEAKENING;
    }

    if (
      esAligned10 &&
      esAligned20 &&
      participation === ENGINE29_PARTICIPATION_STATES.NARROW &&
      esAccelerating
    ) {
      return ENGINE29_SQUEEZE_MONITOR_STATES.SQUEEZE_ACCELERATING;
    }

    return ENGINE29_SQUEEZE_MONITOR_STATES.SQUEEZE_HOLDING;
  }

  // 2) Broad-move narrowing.
  if (
    (parent.broadMoveActive || fast.broadMove) &&
    contextVsParent === "ALIGNED_WITH_PARENT" &&
    (
      participation === ENGINE29_PARTICIPATION_STATES.NARROW ||
      participation === ENGINE29_PARTICIPATION_STATES.PARTIAL ||
      !guardrails.creditConfirming ||
      !guardrails.financialsConfirming ||
      guardrails.leadershipWeakening
    )
  ) {
    return ENGINE29_SQUEEZE_MONITOR_STATES.BROAD_MOVE_NARROWING;
  }

  // 3) Countertrend broadening / fading.
  if (
    contextVsParent === "COUNTERTREND_TO_PARENT" &&
    participation === ENGINE29_PARTICIPATION_STATES.BROAD &&
    guardrails.broadeningEligible
  ) {
    return direction === "UP"
      ? ENGINE29_SQUEEZE_MONITOR_STATES.COUNTERTREND_BUYING_BROADENING
      : ENGINE29_SQUEEZE_MONITOR_STATES.COUNTERTREND_SELLING_BROADENING;
  }

  if (
    contextVsParent === "COUNTERTREND_TO_PARENT" &&
    (
      !guardrails.es10Material ||
      !guardrails.es20Material ||
      esOpposing10
    )
  ) {
    return direction === "UP"
      ? ENGINE29_SQUEEZE_MONITOR_STATES.COUNTERTREND_RALLY_FADING
      : ENGINE29_SQUEEZE_MONITOR_STATES.COUNTERTREND_SELLOFF_FADING;
  }

  // 4) Preserve the dominant recent path when a single opposing 10m bar
  // is still only a pullback/bounce and more than half of that impulse remains.
  if (
    contextVsParent === "NO_ACTIVE_PARENT" &&
    recentImpulse?.activePullback === true
  ) {
    return recentImpulse.direction === "UP"
      ? ENGINE29_SQUEEZE_MONITOR_STATES.PULLBACK_WITHIN_UPSIDE_IMPULSE
      : ENGINE29_SQUEEZE_MONITOR_STATES.BOUNCE_WITHIN_DOWNSIDE_IMPULSE;
  }

  // 5) Broadening when 10m agrees with 30m/neutral context.
  if (
    contextVsParent !== "COUNTERTREND_TO_PARENT" &&
    participation === ENGINE29_PARTICIPATION_STATES.BROAD &&
    guardrails.broadeningEligible
  ) {
    return direction === "UP"
      ? ENGINE29_SQUEEZE_MONITOR_STATES.BROADENING_INTO_RALLY
      : ENGINE29_SQUEEZE_MONITOR_STATES.BROADENING_INTO_SELLOFF;
  }

  // 6) Non-squeeze momentum semantics.
  if (
    esAligned20 &&
    (
      !guardrails.es10Material ||
      esWeakening ||
      guardrails.leadershipWeakening ||
      guardrails.vixContrary
    )
  ) {
    return direction === "UP"
      ? ENGINE29_SQUEEZE_MONITOR_STATES.UPSIDE_MOMENTUM_WEAKENING
      : ENGINE29_SQUEEZE_MONITOR_STATES.DOWNSIDE_MOMENTUM_WEAKENING;
  }

  if (
    esAligned10 &&
    esAligned20 &&
    guardrails.es10Material &&
    esAccelerating
  ) {
    return direction === "UP"
      ? ENGINE29_SQUEEZE_MONITOR_STATES.UPSIDE_MOMENTUM_ACCELERATING
      : ENGINE29_SQUEEZE_MONITOR_STATES.DOWNSIDE_MOMENTUM_ACCELERATING;
  }

  return ENGINE29_SQUEEZE_MONITOR_STATES.MONITORING;
}

function buildReasons({
  direction,
  participation,
  es,
  headline,
  leadership,
  guardrails,
  parent,
  fast,
  contextVsParent,
  consolidation,
  recentImpulse,
}) {
  const reasons = [];

  reasons.push("ES_10M_PRIMARY_ANCHOR");

  if (consolidation?.active) {
    reasons.push("ES_10M_CONSOLIDATION_ACTIVE");
    if (consolidation.nearHigh) reasons.push("ES_10M_CONSOLIDATING_NEAR_HIGHS");
    if (consolidation.nearLow) reasons.push("ES_10M_CONSOLIDATING_NEAR_LOWS");
  }

  if (recentImpulse?.available) {
    reasons.push(
      `RECENT_DOMINANT_IMPULSE_${recentImpulse.direction || "UNKNOWN"}`
    );
  }

  if (recentImpulse?.activePullback) {
    reasons.push(
      recentImpulse.direction === "UP"
        ? "CURRENT_10M_PULLBACK_WITHIN_RETAINED_UPSIDE_IMPULSE"
        : "CURRENT_10M_BOUNCE_WITHIN_RETAINED_DOWNSIDE_IMPULSE"
    );
  }

  if (parent.squeezeActive) reasons.push("PARENT_30M_SQUEEZE_ACTIVE");
  if (parent.broadMoveActive) reasons.push("PARENT_30M_BROAD_MOVE_ACTIVE");

  if (fast.state) {
    reasons.push(`PARENT_30M_STATE_${String(fast.state).toUpperCase()}`);
  }

  if (contextVsParent === "COUNTERTREND_TO_PARENT") {
    reasons.push("LIVE_10M_COUNTERTREND_TO_PARENT");
    reasons.push("LIVE_10M_COUNTERTREND_TO_30M");
  }

  if (contextVsParent === "ALIGNED_WITH_PARENT") {
    reasons.push("LIVE_10M_ALIGNED_WITH_PARENT");
    reasons.push("LIVE_10M_ALIGNED_WITH_30M");
  }

  if (participation === ENGINE29_PARTICIPATION_STATES.NARROW) {
    reasons.push("HEADLINE_MOVE_OUTRUNNING_BREADTH");
  } else if (
    participation === ENGINE29_PARTICIPATION_STATES.PARTIAL
  ) {
    reasons.push("BREADTH_PARTIALLY_PARTICIPATING");
  } else if (
    participation === ENGINE29_PARTICIPATION_STATES.BROAD
  ) {
    reasons.push("BREADTH_BROADENING_WITH_MOVE");
  }

  if (!guardrails.es10Material) {
    reasons.push("ES_10M_MOVE_NOT_MATERIAL");
  }

  if (!guardrails.es20Material) {
    reasons.push("ES_20M_PERSISTENCE_NOT_MATERIAL");
  }

  if (aligned(headline.move10, direction)) {
    reasons.push("HEADLINE_CONFIRMING_ES");
  } else if (opposing(headline.move10, direction)) {
    reasons.push("HEADLINE_DIVERGING_FROM_ES");
  }

  if (aligned(leadership.move10, direction)) {
    reasons.push("LEADERSHIP_SUPPORTING_MOVE");
  } else if (opposing(leadership.move10, direction)) {
    reasons.push("LEADERSHIP_OPPOSING_MOVE");
  }

  if (guardrails.creditConfirming) {
    reasons.push("CREDIT_SUPPORTING_MOVE");
  } else {
    reasons.push("CREDIT_NOT_CONFIRMING_MOVE");
  }

  if (guardrails.financialsConfirming) {
    reasons.push("FINANCIALS_SUPPORTING_MOVE");
  } else {
    reasons.push("FINANCIALS_NOT_CONFIRMING_MOVE");
  }

  if (guardrails.vixContrary) {
    reasons.push(
      direction === "UP"
        ? "VIX_RISING_AGAINST_UP_MOVE"
        : "VIX_FALLING_AGAINST_DOWN_MOVE"
    );
  }

  if (momentumWeakening(es.move10, es.prior10, direction)) {
    reasons.push("ES_MOMENTUM_WEAKENING");
  }

  if (momentumAccelerating(es.move10, es.prior10, direction)) {
    reasons.push("ES_MOMENTUM_ACCELERATING");
  }

  return reasons;
}

function displayFor({
  state,
  direction,
  participation,
  es,
  headline,
  guardrails,
  parent,
  fast,
  contextVsParent,
  consolidation,
  recentImpulse,
}) {
  const why = [];

  why.push(
    `ES is the primary 10-minute anchor (${finite(es.move10) ? es.move10.toFixed(3) : "—"}% over 10m).`
  );

  if (fast.state) {
    why.push(`The 30-minute tactical state is ${fast.state}.`);
  }

  if (recentImpulse?.activePullback) {
    const moveText = finite(recentImpulse.movePct)
      ? Math.abs(recentImpulse.movePct).toFixed(3)
      : "—";
    const retainedText = finite(recentImpulse.retainedFraction)
      ? (recentImpulse.retainedFraction * 100).toFixed(0)
      : "—";
    why.push(
      `The prior dominant ES 10-minute impulse was ${recentImpulse.direction} (${moveText}%), and about ${retainedText}% of that move is still retained.`
    );
  }

  if (consolidation?.active) {
    const rangeText = finite(consolidation.rangePct)
      ? consolidation.rangePct.toFixed(3)
      : "—";
    why.push(
      `Recent 10-minute bars are overlapping inside a compressed ${rangeText}% range.`
    );
  }

  if (contextVsParent === "COUNTERTREND_TO_PARENT") {
    why.push(
      `The live ES ${direction === "UP" ? "upside" : "downside"} move is running against the canonical 30-minute parent direction.`
    );
  }

  if (participation === ENGINE29_PARTICIPATION_STATES.NARROW) {
    why.push("Breadth is not keeping pace with the ES/headline move.");
  } else if (
    participation === ENGINE29_PARTICIPATION_STATES.PARTIAL
  ) {
    why.push("Breadth is only partially participating.");
  } else if (
    participation === ENGINE29_PARTICIPATION_STATES.BROAD
  ) {
    why.push("Breadth is participating broadly with the move.");
  }

  if (opposing(headline.move10, direction)) {
    why.push("SPY/QQQ are diverging from the live ES direction.");
  }

  if (!guardrails.creditConfirming) {
    why.push("High-yield credit is not confirming the move.");
  }

  if (!guardrails.financialsConfirming) {
    why.push("Financials are not confirming the move.");
  }

  if (guardrails.leadershipWeakening) {
    why.push("Tech and semiconductor leadership are losing momentum.");
  }

  if (guardrails.vixContrary) {
    why.push(
      direction === "UP"
        ? "VIX is rising against the upside move."
        : "VIX is falling against the downside move."
    );
  }

  const headlineText = {
    SQUEEZE_ACCELERATING: `The ${direction === "UP" ? "upside" : "downside"} squeeze is accelerating.`,
    SQUEEZE_HOLDING: `The ${direction === "UP" ? "upside" : "downside"} squeeze is holding.`,
    SQUEEZE_WEAKENING: `The ${direction === "UP" ? "upside" : "downside"} squeeze is weakening.`,
    SQUEEZE_FADING: `The ${direction === "UP" ? "upside" : "downside"} squeeze is fading.`,
    SQUEEZE_FAILED: `The ${direction === "UP" ? "upside" : "downside"} squeeze has failed.`,

    UPSIDE_MOMENTUM_ACCELERATING: "Upside momentum is accelerating.",
    DOWNSIDE_MOMENTUM_ACCELERATING: "Downside momentum is accelerating.",
    UPSIDE_MOMENTUM_WEAKENING: "Upside momentum is weakening.",
    DOWNSIDE_MOMENTUM_WEAKENING: "Downside momentum is weakening.",

    PULLBACK_WITHIN_UPSIDE_IMPULSE:
      "ES is pulling back inside a still-dominant upside impulse.",
    BOUNCE_WITHIN_DOWNSIDE_IMPULSE:
      "ES is bouncing inside a still-dominant downside impulse.",

    COUNTERTREND_BUYING_BROADENING:
      "Countertrend buying is broadening, but 30-minute authority has not turned bullish.",
    COUNTERTREND_SELLING_BROADENING:
      "Countertrend selling is broadening, but 30-minute authority has not turned bearish.",
    COUNTERTREND_RALLY_FADING:
      "The countertrend rally is fading before 30-minute authority has turned bullish.",
    COUNTERTREND_SELLOFF_FADING:
      "The countertrend selloff is fading before 30-minute authority has turned bearish.",

    BROADENING_INTO_RALLY:
      "The upside move is broadening into a healthier rally.",
    BROADENING_INTO_SELLOFF:
      "The downside move is broadening into a healthier selloff.",

    BROAD_MOVE_NARROWING:
      "The 30-minute broad move is losing fresh 10-minute participation.",

    CONSOLIDATING_NEAR_HIGHS:
      "ES is consolidating near the highs after the upside move.",
    CONSOLIDATING_NEAR_LOWS:
      "ES is consolidating near the lows after the downside move.",
    RANGE_COMPRESSION:
      "ES is consolidating in a compressed 10-minute range.",

    MONITORING:
      "The live monitor does not yet have a decisive transition.",
  }[state] || "The live monitor does not yet have a decisive transition.";

  return {
    headline: headlineText,
    why,
    summary: why.length
      ? `${headlineText} ${why.join(" ")}`
      : headlineText,
  };
}

export function buildEngine29SqueezeTransitionMonitor(
  marketDataBundle,
  {
    parentMoveCharacter = null,
    fastTacticalState = null,
    esLiveMonitor = null,
  } = {}
) {
  const moves = buildMoves(marketDataBundle?.symbols);

  const es = moveFromBars(esLiveMonitor?.bars);

  const headline = block(moves, ["SPY", "QQQ"]);
  const breadth = block(moves, ["RUT", "IWM", "MDY", "RSP"]);
  const leadership = block(moves, ["SOX", "SMH", "XLK"]);
  const credit = block(moves, ["HYG", "JNK"]);
  const financials = block(moves, ["XLF", "KRE"]);
  const vix = block(moves, ["VIX"]);

  // ES is primary. Only fall back to headline if ES 10m is unavailable.
  const primary = es.available ? es : headline;
  const anchor = es.available ? "ES" : "SPY_QQQ_FALLBACK";

  const direction = resolveDirection(primary);

  const parent = normalizeParentMove(parentMoveCharacter);
  const fast = normalizeFastTacticalState(fastTacticalState);
  const consolidation = detectConsolidation(
    esLiveMonitor?.bars,
    parent,
    fast
  );

  const recentImpulse = detectRecentImpulseContext(
    esLiveMonitor?.bars,
    parent,
    fast
  );

  const participation = participationFor({
    direction,
    headline10: headline.move10,
    breadth10: breadth.move10,
  });

  const guardrails = buildGuardrails({
    direction,
    es: primary,
    headline,
    breadth,
    leadership,
    credit,
    financials,
    vix,
  });

  const contextVsParent = resolveContext(direction, parent);
  const context = legacyContextFromParent(contextVsParent);

  const state = resolveState({
    direction,
    participation,
    es: primary,
    headline,
    breadth,
    leadership,
    guardrails,
    parent,
    fast,
    contextVsParent,
    consolidation,
    recentImpulse,
  });

  const reasonCodes = buildReasons({
    direction,
    participation,
    es: primary,
    headline,
    leadership,
    guardrails,
    parent,
    fast,
    contextVsParent,
    consolidation,
    recentImpulse,
  });

  const display = displayFor({
    state,
    direction,
    participation,
    es: primary,
    headline,
    guardrails,
    parent,
    fast,
    contextVsParent,
    consolidation,
    recentImpulse,
  });

  return {
    version: "engine29.squeezeTransitionMonitor.v1.6.recentImpulseContext",
    generatedAt:
      marketDataBundle?.generatedAt ||
      new Date().toISOString(),

    timeframe: "10m",
    persistenceWindow: "20m",
    authority: "DIAGNOSTIC_ONLY",
    anchor,

    state,
    direction,
    participation,
    // Legacy compatibility label retained for current frontend consumers.
    context,
    // Canonical MOVE v2 relationship is always measured against parent direction.
    contextVsParent,

    parentMove: parent,
    fastTacticalContext: fast,

    guardrails: {
      ...guardrails,
      thresholds: {
        materialEs10mPct: MATERIAL_ES_10M_PCT,
        materialEs20mPct: MATERIAL_ES_20M_PCT,
        materialHeadline10mPct: MATERIAL_HEADLINE_10M_PCT,
        materialHeadline20mPct: MATERIAL_HEADLINE_20M_PCT,
        materialBreadth10mPct: MATERIAL_BREADTH_10M_PCT,
        contraryVix10mPct: CONTRARY_VIX_10M_PCT,
      },
    },

    metrics: {
      es: primary,
      consolidation,
      recentImpulse,
      headline,
      breadth,
      leadership,
      credit,
      financials,
      vix,

      headlineBreadthGap:
        finite(headline.move10) && finite(breadth.move10)
          ? headline.move10 - breadth.move10
          : null,

      leadershipBreadthGap:
        finite(leadership.move10) && finite(breadth.move10)
          ? leadership.move10 - breadth.move10
          : null,
    },

    reasonCodes,
    display,
    symbolMoves: moves,
  };
}
