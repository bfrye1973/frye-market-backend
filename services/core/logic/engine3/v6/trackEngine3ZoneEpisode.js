// Engine 3 SHADOW (Builder B1): zone-episode tracker. Pure, deterministic.
//
// One episode = one visit to ONE authorized Engine 26 zone: from the first
// completed 1m bar that touches the zone (incl. the owner's 15% approach-side
// tolerance) until a completed 1m bar closes outside that band, the as-of price
// is outside that band (Lead decision, PR #466: leaving the band ends the visit
// at once; a return is a NEW visit that starts NEUTRAL), Engine 26
// authorization is lost, the candidate/zone identity changes, or a session gap.
// A visit that ended on the as-of price can only be followed by a visit whose
// first bar starts at or after that exit instant (fresh evidence only).
// Identity = candidate + zone + visit (start time of the first touching bar).
//
// No lookahead: only bars whose close time is <= evaluationTimeMs are used.
// Each completed bar is processed exactly once (lastProcessedCloseMs), so two
// evaluations of the same unchanged candle never count twice.
// No permission, no execution, no authority over any other engine.

import { ENGINE3_SHADOW_CONFIG } from "./engine3ShadowConfig.js";

const MINUTE_MS = 60000;
const STATE_SCHEMA = "engine3.shadow.episodeState.v1";
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const toNum = (x) => (x === null || x === undefined || x === "" ? null : num(Number(x)));
const round = (x) => (x === null ? null : Math.round(x * 1e6) / 1e6);

export function normalizeCompleted1mBars(bars, evaluationTimeMs, maxBars) {
  const now = num(evaluationTimeMs);
  if (now === null || !Array.isArray(bars)) return [];
  const byStart = new Map();
  for (const b of bars) {
    const t = toNum(b?.time ?? b?.t ?? b?.tSec);
    const o = toNum(b?.open), h = toNum(b?.high), l = toNum(b?.low), c = toNum(b?.close);
    if (t === null || t <= 0 || o === null || h === null || l === null || c === null) continue;
    if (h < l || o > h || o < l || c > h || c < l) continue;
    const startMs = t * 1000;
    const closeTimeMs = startMs + MINUTE_MS;
    if (closeTimeMs > now) continue; // forming or future bar: never evidence
    byStart.set(startMs, { startMs, closeTimeMs, open: o, high: h, low: l, close: c });
  }
  const sorted = [...byStart.values()].sort((a, b) => a.startMs - b.startMs);
  return Number.isInteger(maxBars) && maxBars > 0 ? sorted.slice(-maxBars) : sorted;
}

// As-of price at the evaluation instant: explicit current price, else the
// close of the 1m bar that is forming right now (start <= now < close).
export function resolveAsOfPrice({ currentPrice = null, bars1m = [], evaluationTimeMs = null } = {}) {
  const explicit = toNum(currentPrice);
  if (explicit !== null && explicit > 0) return { price: explicit, source: "CURRENT_PRICE" };
  const now = num(evaluationTimeMs);
  if (now !== null && Array.isArray(bars1m)) {
    let best = null;
    for (const b of bars1m) {
      const t = toNum(b?.time ?? b?.t ?? b?.tSec);
      const c = toNum(b?.close);
      if (t === null || c === null) continue;
      const start = t * 1000;
      if (start <= now && now < start + MINUTE_MS && (!best || start > best.start)) best = { start, c };
    }
    if (best) return { price: best.c, source: "FORMING_1M_CLOSE_AS_OF" };
  }
  return { price: null, source: "UNAVAILABLE" };
}

export function zoneGeometry(zone, cfg = ENGINE3_SHADOW_CONFIG) {
  const low = toNum(zone?.low), high = toNum(zone?.high);
  if (low === null || high === null || !(high > low)) return null;
  const width = high - low;
  const mid = toNum(zone?.midline);
  const midline = mid !== null && mid >= low && mid <= high ? mid : (low + high) / 2;
  return {
    low, high, midline, width,
    tolerance: round(width * cfg.zone.approachTolerancePctOfWidth),
    midlineHalfBand: round(width * cfg.zone.midlineBandPctOfWidth),
  };
}

const sideOfClose = (close, g) => (close > g.high ? "ABOVE" : close < g.low ? "BELOW" : "INSIDE");

// Approach side gets the tolerance; the far edge stays the real line.
export function bandFor(g, approachSide) {
  return {
    low: approachSide === "BELOW" ? round(g.low - g.tolerance) : g.low,
    high: approachSide === "ABOVE" ? round(g.high + g.tolerance) : g.high,
    approachSide: approachSide === "ABOVE" || approachSide === "BELOW" ? approachSide : "UNKNOWN",
  };
}

// Position labels (same names and midline band as Zone Lab A1).
export function positionInZone(price, g) {
  const p = num(price);
  if (p === null || !g) return { position: "UNKNOWN", distanceFromMidline: null, pctOfWidth: null };
  if (p > g.high) return { position: "ABOVE_ZONE", distanceOutside: round(p - g.high), pctOfWidth: round((p - g.high) / g.width) };
  if (p < g.low) return { position: "BELOW_ZONE", distanceOutside: round(g.low - p), pctOfWidth: round((g.low - p) / g.width) };
  const fromMid = p - g.midline;
  const position = Math.abs(fromMid) <= g.midlineHalfBand ? "MIDLINE_BAND" : fromMid > 0 ? "TOP_HALF" : "BOTTOM_HALF";
  return { position, distanceFromMidline: round(fromMid), pctOfWidth: round(fromMid / g.width) };
}

const insideBand = (price, band) => num(price) !== null && price >= band.low && price <= band.high;

function closeEpisode(active, atMs, reason, exitSide = null) {
  return {
    episodeId: active.episodeId,
    visitNumber: active.visitNumber,
    approachSide: active.approachSide,
    startedAtMs: active.startedAtMs,
    endedAtMs: atMs,
    exitReason: reason,
    exitSide,
    barsInEpisode: active.barsInEpisode,
    midlineBandTouched: active.midlineBandTouched,
  };
}

// Is leaving on `side` a far-edge move for a visit approached from `approach`?
// UNKNOWN approach: no tolerance on either side, both edges are real lines.
const isFarSide = (approach, side) =>
  approach === "ABOVE" ? side === "BELOW" : approach === "BELOW" ? side === "ABOVE" : true;

// Approach side for a new visit: last completed close outside the zone; else the
// side price left on (as-of exit); else the touching bar's own open.
function approachFor(state, b, g) {
  if (state.lastCloseSide === "ABOVE" || state.lastCloseSide === "BELOW") return state.lastCloseSide;
  if (state.exitApproachSide === "ABOVE" || state.exitApproachSide === "BELOW") return state.exitApproachSide;
  const openSide = sideOfClose(b.open, g);
  return openSide === "INSIDE" ? "UNKNOWN" : openSide;
}

export function trackEngine3ZoneEpisode({
  priorState = null,
  candidateId = null,
  zoneId = null,
  authorized = false,
  zone = null,
  bars1m = [],
  evaluationTimeMs = null,
  currentPrice = null,
  config = ENGINE3_SHADOW_CONFIG,
} = {}) {
  const now = num(evaluationTimeMs);
  const g = zoneGeometry(zone, config);
  const reasonCodes = [];
  const ids = candidateId && zoneId ? { candidateId: String(candidateId), zoneId: String(zoneId) } : null;
  const identityKey = ids && g ? `${ids.candidateId}|${ids.zoneId}|${g.low}|${g.high}` : null;

  const prior = priorState?.schema === STATE_SCHEMA ? priorState : null;
  const sameIdentity = Boolean(prior && identityKey && prior.identityKey === identityKey);
  let state;
  let lastExit = prior?.lastExit ?? null;
  if (sameIdentity) {
    state = { ...prior, active: prior.active ? { ...prior.active } : null };
  } else {
    if (prior?.active) {
      lastExit = closeEpisode(prior.active, now, "IDENTITY_CHANGED");
      reasonCodes.push("EPISODE_ENDED_IDENTITY_CHANGED");
    }
    if (prior && identityKey && prior.identityKey !== identityKey) reasonCodes.push("ZONE_IDENTITY_RESET");
    state = {
      schema: STATE_SCHEMA, identityKey, candidateId: ids?.candidateId ?? null, zoneId: ids?.zoneId ?? null,
      lastProcessedCloseMs: null, lastCloseSide: null, visitCount: 0, active: null,
      noRestartBeforeMs: null, exitApproachSide: null,
    };
  }
  state.lastExit = lastExit;

  if (now === null || !g || !ids) {
    if (state.active) {
      state.lastExit = closeEpisode(state.active, now, "ZONE_OR_IDENTITY_UNAVAILABLE");
      state.active = null;
    }
    return finish(state, g, now, null, ["ZONE_OR_IDENTITY_UNAVAILABLE", ...reasonCodes], { newBars: 0 });
  }

  // Bars not yet processed for this identity. A rewound/duplicate evaluation
  // sees no new bars and changes nothing.
  const all = normalizeCompleted1mBars(bars1m, now, config.input.maxBars1m);
  const coldStart = state.lastProcessedCloseMs === null;
  let fresh = coldStart
    ? all.slice(-config.episode.initialLookbackBars)
    : all.filter((b) => b.closeTimeMs > state.lastProcessedCloseMs);
  if (coldStart && fresh.length && all.length > fresh.length) {
    // Cold start: the last completed bar before the lookback window seeds the
    // approach side, so the first visit also gets the approach-side tolerance.
    state.lastCloseSide = sideOfClose(all[all.length - fresh.length - 1].close, g);
  }
  if (fresh.length > config.episode.maxNewBarsPerCycle) {
    fresh = fresh.slice(-config.episode.maxNewBarsPerCycle);
    reasonCodes.push("NEW_BARS_TRUNCATED_TO_BOUND");
  }

  if (!authorized && state.active) {
    state.lastExit = closeEpisode(state.active, now, "ENGINE26_AUTHORIZATION_LOST");
    state.active = null;
    reasonCodes.push("EPISODE_ENDED_AUTHORIZATION_LOST");
  }

  for (const b of fresh) {
    if (state.active && b.startMs - state.active.lastBarCloseMs > config.episode.sessionGapMs) {
      state.lastExit = closeEpisode(state.active, state.active.lastBarCloseMs, "SESSION_GAP");
      state.active = null;
      reasonCodes.push("EPISODE_ENDED_SESSION_GAP");
    }
    const restartAllowed = num(state.noRestartBeforeMs) === null || b.startMs >= state.noRestartBeforeMs;
    if (!state.active && authorized && restartAllowed) {
      const approach = approachFor(state, b, g);
      const band = bandFor(g, approach);
      if (b.high >= band.low && b.low <= band.high) {
        state.noRestartBeforeMs = null;
        state.exitApproachSide = null;
        state.visitCount += 1;
        state.active = {
          episodeId: `${ids.candidateId}|${ids.zoneId}|${new Date(b.startMs).toISOString()}`,
          visitNumber: state.visitCount,
          approachSide: band.approachSide,
          band,
          startedAtMs: b.startMs,
          knownAtMs: b.closeTimeMs,
          barsInEpisode: 0,
          barsClosedInsideZone: 0,
          midlineBandTouched: false,
          sweepBeyondFarEdge: false,
          lastBarCloseMs: b.closeTimeMs,
          // F2 (#446 audit): a visit found while scanning back on a cold start
          // (no stored state) is reconstructed, not observed live.
          provenance: coldStart ? "RECONSTRUCTED_COLD_START" : "OBSERVED_LIVE",
        };
        reasonCodes.push("EPISODE_STARTED");
      }
    }
    if (state.active) {
      const a = state.active;
      a.barsInEpisode += 1;
      a.lastBarCloseMs = b.closeTimeMs;
      if (b.close >= g.low && b.close <= g.high) a.barsClosedInsideZone += 1;
      if (b.high >= g.midline - g.midlineHalfBand && b.low <= g.midline + g.midlineHalfBand) a.midlineBandTouched = true;
      const farBeyond = a.approachSide === "ABOVE" ? b.low < g.low : a.approachSide === "BELOW" ? b.high > g.high : false;
      if (farBeyond && insideBand(b.close, a.band)) a.sweepBeyondFarEdge = true;
      // A completed bar that traded beyond the far edge is a breach too, so the
      // result does not depend on whether a cycle happened to land on the wick.
      const breached = (isFarSide(a.approachSide, "BELOW") && b.low < g.low) || (isFarSide(a.approachSide, "ABOVE") && b.high > g.high);
      if (breached) a.lastFarEdgeBreachAtMs = Math.max(num(a.lastFarEdgeBreachAtMs) ?? -Infinity, b.closeTimeMs);
      if (!insideBand(b.close, a.band)) {
        const exitSide = b.close > a.band.high ? "ABOVE" : "BELOW";
        const farEdge = (a.approachSide === "ABOVE" && exitSide === "BELOW") || (a.approachSide === "BELOW" && exitSide === "ABOVE");
        state.lastExit = closeEpisode(a, b.closeTimeMs, farEdge ? "CLOSED_BEYOND_FAR_EDGE" : "CLOSED_OUTSIDE_BAND", exitSide);
        state.active = null;
        reasonCodes.push("EPISODE_ENDED_PRICE_LEFT");
      }
    }
    state.lastCloseSide = sideOfClose(b.close, g);
    state.lastProcessedCloseMs = b.closeTimeMs;
  }

  const asOf = resolveAsOfPrice({ currentPrice, bars1m, evaluationTimeMs: now });
  // As-of price outside the band (Lead decisions, PR #466 N1):
  // - beyond the APPROACH side (past the 15% tolerance): the visit ends at once
  //   (no chasing); a return is a new visit that starts NEUTRAL.
  // - beyond the FAR edge (the real line): a wick there may still close back
  //   inside = sweep, the zone holds. The visit and its approach side are KEPT;
  //   entry eligibility is blocked now and until a direction is established
  //   after the breach. Only a COMPLETED 1m close beyond the far edge ends it.
  //   With an UNKNOWN approach both edges are real lines and behave as far edges.
  let farEdgeBreachNow = false;
  if (state.active && asOf.price !== null && !insideBand(asOf.price, state.active.band)) {
    const a = state.active;
    const exitSide = asOf.price > a.band.high ? "ABOVE" : "BELOW";
    if (isFarSide(a.approachSide, exitSide)) {
      farEdgeBreachNow = true;
      a.lastFarEdgeBreachAtMs = Math.max(num(a.lastFarEdgeBreachAtMs) ?? -Infinity, now);
      reasonCodes.push("FAR_EDGE_BREACH_AS_OF_VISIT_KEPT");
    } else {
      state.lastExit = closeEpisode(a, now, "PRICE_OUTSIDE_BAND_AS_OF", exitSide);
      state.active = null;
      state.noRestartBeforeMs = now;
      state.exitApproachSide = exitSide; // left on the approach side: same side
      reasonCodes.push("EPISODE_ENDED_PRICE_OUTSIDE_BAND_AS_OF");
    }
  }
  return finish(state, g, now, asOf, reasonCodes, { newBars: fresh.length, farEdgeBreachNow });
}

function finish(state, g, now, asOf, reasonCodes, { newBars, farEdgeBreachNow = false }) {
  const a = state.active;
  const band = a?.band ?? (g ? bandFor(g, state.lastCloseSide === "INSIDE" ? "UNKNOWN" : state.lastCloseSide) : null);
  const price = asOf?.price ?? null;
  const priceInsideBandNow = Boolean(band && insideBand(price, band));
  const view = {
    active: Boolean(a),
    episodeId: a?.episodeId ?? null,
    visitNumber: a?.visitNumber ?? null,
    approachSide: a?.approachSide ?? null,
    startedAt: a ? new Date(a.startedAtMs).toISOString() : null,
    startedAtMs: a?.startedAtMs ?? null,
    timeInEpisodeMs: a && now !== null ? Math.max(0, now - a.startedAtMs) : null,
    provenance: a ? (a.provenance ?? "OBSERVED_LIVE") : null,
    barsInEpisode: a?.barsInEpisode ?? 0,
    barsClosedInsideZone: a?.barsClosedInsideZone ?? 0,
    midlineBandTouched: a?.midlineBandTouched ?? false,
    sweepBeyondFarEdge: a?.sweepBeyondFarEdge ?? false,
    farEdgeBreachNow: Boolean(a && farEdgeBreachNow),
    lastFarEdgeBreachAtMs: num(a?.lastFarEdgeBreachAtMs) ?? null,
    lastFarEdgeBreachAt: num(a?.lastFarEdgeBreachAtMs) !== null ? new Date(a.lastFarEdgeBreachAtMs).toISOString() : null,
    band: band ? { low: band.low, high: band.high, approachSide: band.approachSide } : null,
    zone: g ? { low: g.low, high: g.high, midline: g.midline, width: round(g.width), tolerancePoints: g.tolerance, midlineHalfBandPoints: g.midlineHalfBand } : null,
    asOfPrice: price,
    asOfPriceSource: asOf?.source ?? "UNAVAILABLE",
    priceInsideBandNow,
    positionNow: positionInZone(price, g),
    newCompleted1mBarsProcessed: newBars,
    lastProcessedBarClose: state.lastProcessedCloseMs !== null ? new Date(state.lastProcessedCloseMs).toISOString() : null,
    lastExit: state.lastExit
      ? { ...state.lastExit, endedAt: state.lastExit.endedAtMs !== null ? new Date(state.lastExit.endedAtMs).toISOString() : null }
      : null,
    reasonCodes,
  };
  return { state, view };
}

export default trackEngine3ZoneEpisode;
