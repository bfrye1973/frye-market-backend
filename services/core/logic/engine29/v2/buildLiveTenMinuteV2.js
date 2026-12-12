// Engine 29 v2 — live 10m lane, SHADOW ONLY (Step 2, #792).
//
// What it fixes in the v1 legacy monitor (Dec 11 receipt scan: ~66 direction
// flips per session, 55% of readings on moves v1 itself calls not material):
//   1. Completed 10m bars only. v1 reads the still-forming bar (finding R1).
//   2. NO_MATERIAL_MOVE when ES has not moved materially, instead of a named
//      squeeze/fade label. Materiality reuses v1's existing thresholds
//      (10m >= 0.03%, 20m >= 0.05%); no new thresholds.
//   3. Anti-flip: the working direction changes only on a material 20-minute
//      move the other way. One opposite 10m bar is a PULLBACK / BOUNCE.
//      Stateless and replayable: the direction is re-derived each build by
//      walking the last completed bars from scratch.
// It reuses v1's proven consolidation detector unchanged.
//
// SHADOW: published under marketCharacter.vnext.liveTenMinute. It does not
// change v1 fields, downstreamContext.v1, the Parent MOVE, Squeeze v2 or any
// consumer. Confirmation-only; no buy/sell words.

import { detectConsolidation } from "../tacticalCharacter/buildSqueezeTransitionMonitor.js";

export const ENGINE29_V2_LIVE_SCHEMA = "engine29.vnext.liveTenMinute.v1";
export const V2_MATERIAL_10M_PCT = 0.03; // same as v1 MATERIAL_ES_10M_PCT
export const V2_MATERIAL_20M_PCT = 0.05; // same as v1 MATERIAL_ES_20M_PCT
const TEN_MIN = 10 * 60 * 1000;
const WALK_BARS = 12; // two hours of completed 10m bars

export const ENGINE29_V2_LIVE_STATES = Object.freeze({
  UNAVAILABLE: "UNAVAILABLE",
  NO_MATERIAL_MOVE: "NO_MATERIAL_MOVE",
  UP_IMPULSE: "UP_IMPULSE",
  DOWN_IMPULSE: "DOWN_IMPULSE",
  UP_HOLDING: "UP_HOLDING",
  DOWN_HOLDING: "DOWN_HOLDING",
  PULLBACK_IN_UP: "PULLBACK_IN_UP",
  BOUNCE_IN_DOWN: "BOUNCE_IN_DOWN",
  CONSOLIDATING: "CONSOLIDATING",
});

const finite = (x) => typeof x === "number" && Number.isFinite(x);
const pct = (a, b) => (finite(a) && finite(b) && a !== 0 ? ((b - a) / a) * 100 : null);

// One completion rule for v2 (finding R3): a bar whose open time + 10 min <= now.
export function completedTenMinuteBars(bars = [], now = Date.now()) {
  return (Array.isArray(bars) ? bars : [])
    .filter((b) => finite(Number(b?.time)) && finite(Number(b?.close)) && Number(b.time) + TEN_MIN <= Number(now))
    .map((b) => ({ ...b, time: Number(b.time), close: Number(b.close) }))
    .sort((a, b) => a.time - b.time);
}

function moveAt(bars, i) {
  return {
    m10: i >= 1 ? pct(bars[i - 1].close, bars[i].close) : null,
    m20: i >= 2 ? pct(bars[i - 2].close, bars[i].close) : null,
  };
}

const material10 = (m) => finite(m) && Math.abs(m) >= V2_MATERIAL_10M_PCT;
const material20 = (m) => finite(m) && Math.abs(m) >= V2_MATERIAL_20M_PCT;
const sign = (m) => (m > 0 ? "UP" : m < 0 ? "DOWN" : null);

// Stateless walk: re-derive the working direction from the last WALK_BARS bars.
export function deriveWorkingDirection(bars) {
  const start = Math.max(2, bars.length - WALK_BARS);
  let direction = null;
  let since = null;
  let flips = 0;
  for (let i = start; i < bars.length; i += 1) {
    const { m10, m20 } = moveAt(bars, i);
    let next = direction;
    if (material20(m20) && sign(m20) !== direction) next = sign(m20);           // persistent move: set / flip
    else if (!direction && material10(m10) && !(finite(m20) && sign(m20) && sign(m20) !== sign(m10))) next = sign(m10); // first material move
    if (next !== direction) {
      if (direction) flips += 1;
      direction = next;
      since = bars[i].time;
    }
  }
  return { direction, since, flipsInWindow: flips };
}

function relationToParent(direction, parent) {
  const p = parent?.active === true && (parent.direction === "UP" || parent.direction === "DOWN") ? parent.direction : null;
  if (!p) return "NO_PARENT";
  if (!direction) return "NO_LIVE_DIRECTION";
  return direction === p ? "WITH_PARENT" : "AGAINST_PARENT";
}

export function buildEngine29LiveTenMinuteV2({ esBars = [], now = Date.now(), parent = null } = {}) {
  const S = ENGINE29_V2_LIVE_STATES;
  const bars = completedTenMinuteBars(esBars, now);
  const base = { schema: ENGINE29_V2_LIVE_SCHEMA, shadowOnly: true, authority: "DIAGNOSTIC_SHADOW_ONLY", completedBarsOnly: true };
  if (bars.length < 4) {
    return { ...base, state: S.UNAVAILABLE, direction: null, reason: "INSUFFICIENT_COMPLETED_10M_BARS", completedBars: bars.length };
  }

  const last = bars.length - 1;
  const { m10, m20 } = moveAt(bars, last);
  const walk = deriveWorkingDirection(bars);
  const direction = walk.direction;

  const parentDir = parent?.active === true ? parent.direction : null;
  const consolidation = detectConsolidation(
    bars.map((b) => ({ ...b, open: Number(b.open ?? b.close), high: Number(b.high ?? b.close), low: Number(b.low ?? b.close) })),
    { active: Boolean(parentDir), direction: parentDir || null },
    { direction: null }
  );

  let state;
  let reason;
  if (consolidation?.active === true) {
    state = S.CONSOLIDATING; reason = consolidation.reason;
  } else if (!direction && !material10(m10) && !material20(m20)) {
    state = S.NO_MATERIAL_MOVE; reason = "ES_10M_AND_20M_NOT_MATERIAL";
  } else if (direction === "UP") {
    if (material10(m10) && m10 > 0) { state = S.UP_IMPULSE; reason = "MATERIAL_10M_WITH_DIRECTION"; }
    else if (material10(m10) && m10 < 0) { state = S.PULLBACK_IN_UP; reason = "MATERIAL_10M_AGAINST_DIRECTION_NO_20M_CONFIRMATION"; }
    else { state = S.UP_HOLDING; reason = "DIRECTION_HELD_NO_MATERIAL_10M"; }
  } else if (direction === "DOWN") {
    if (material10(m10) && m10 < 0) { state = S.DOWN_IMPULSE; reason = "MATERIAL_10M_WITH_DIRECTION"; }
    else if (material10(m10) && m10 > 0) { state = S.BOUNCE_IN_DOWN; reason = "MATERIAL_10M_AGAINST_DIRECTION_NO_20M_CONFIRMATION"; }
    else { state = S.DOWN_HOLDING; reason = "DIRECTION_HELD_NO_MATERIAL_10M"; }
  } else {
    state = S.NO_MATERIAL_MOVE; reason = "NO_WORKING_DIRECTION";
  }

  return {
    ...base,
    state,
    direction,
    directionSince: walk.since ? new Date(walk.since).toISOString() : null,
    relationToParent: relationToParent(direction, parent),
    reason,
    metrics: {
      es10mPct: m10,
      es20mPct: m20,
      material10m: material10(m10),
      material20m: material20(m20),
      thresholds: { material10mPct: V2_MATERIAL_10M_PCT, material20mPct: V2_MATERIAL_20M_PCT },
      directionFlipsLast2h: walk.flipsInWindow,
    },
    latestCompletedBarTime: new Date(bars[last].time).toISOString(),
    completedBars: bars.length,
    consolidation: consolidation?.active === true
      ? { active: true, state: consolidation.state, rangePct: consolidation.rangePct, efficiency: consolidation.efficiency }
      : { active: false },
  };
}

// Single squeeze verdict (Step 2): Squeeze v2 is the only verdict; the legacy
// squeeze character is diagnostic only. Pure projection, no new logic.
export function buildEngine29SqueezeVerdictV2({ squeezeCampaign = null, legacyCharacter = null } = {}) {
  return {
    schema: "engine29.vnext.squeezeVerdict.v1",
    shadowOnly: true,
    source: "SQUEEZE_V2",
    state: squeezeCampaign?.state ?? "NO_ACTIVE_SQUEEZE",
    direction: squeezeCampaign?.direction ?? null,
    counterToParent: squeezeCampaign?.counterToParent ?? null,
    dataDegraded: squeezeCampaign?.dataDegraded === true,
    legacyDiagnostic: legacyCharacter
      ? { type: legacyCharacter?.type ?? null, direction: legacyCharacter?.squeeze?.direction ?? null, note: "legacy squeeze character, diagnostic only" }
      : null,
  };
}

export default buildEngine29LiveTenMinuteV2;
