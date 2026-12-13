// Engine 29 v2 — 10m shape detectors (moved here from the legacy live
// monitor, #844). Code unchanged: tight overlapping 10m range
// (consolidation) and the dominant recent impulse before the newest bar.
// The legacy file tacticalCharacter/buildSqueezeTransitionMonitor.js
// re-exports both, so v1 output is byte-identical (v1 golden).
// Pure functions of the bars passed in; no lookahead of their own (callers
// pass finished bars). Confirmation-only; no buy/sell words.

const EPS = 1e-9;

const MATERIAL_ES_20M_PCT = 0.05; // same as the legacy monitor's MATERIAL_ES_20M_PCT

// Same strings as ENGINE29_SQUEEZE_MONITOR_STATES in the legacy monitor.
export const TEN_MINUTE_CONSOLIDATION_STATES = Object.freeze({
  CONSOLIDATING_NEAR_HIGHS: "CONSOLIDATING_NEAR_HIGHS",
  CONSOLIDATING_NEAR_LOWS: "CONSOLIDATING_NEAR_LOWS",
  RANGE_COMPRESSION: "RANGE_COMPRESSION",
});

function finite(value) {
  return Number.isFinite(value);
}

function pct(from, to) {
  if (!finite(from) || !finite(to) || Math.abs(from) < EPS) return null;
  return ((to - from) / from) * 100;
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
      ? TEN_MINUTE_CONSOLIDATION_STATES.CONSOLIDATING_NEAR_HIGHS
      : nearLow
        ? TEN_MINUTE_CONSOLIDATION_STATES.CONSOLIDATING_NEAR_LOWS
        : TEN_MINUTE_CONSOLIDATION_STATES.RANGE_COMPRESSION;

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
