// Engine 3 SHADOW (Builder B1) — the one place for every shadow threshold.
// Zone Lab and the Backtester tune these values; nothing here is read by
// live Engine 3 v5, Engine 4, Engine 6 or Engine 8.
//
// Provenance of each value:
//   OWNER_LOCKED  = owner decision recorded on issue #446
//   RESEARCH      = research parameter, not an owner rule (tunable)
//   INHERITED_389 = PR #389 research defaults, carried unchanged

import { ZONE_BUFFER_PCT_OF_WIDTH, ZONE_BUFFER_MIN_POINTS } from "../v7/zoneBuffer.js";

export const ENGINE3_SHADOW_VERSION = "engine3.shadow.b1.v1";

export const ENGINE3_SHADOW_CONFIG = Object.freeze({
  version: ENGINE3_SHADOW_VERSION,

  zone: Object.freeze({
    // OWNER_LOCKED (Nov 30, #446; 2-pt minimum Dec 2 22:05 AZ, rules doc §8):
    // buffer = max(20% of zone width, 2.0 pts), approach side only,
    // touch/interaction only. Never moves stops/targets, never allows a chase.
    // Computed only by zoneBufferPoints() in ../v7/zoneBuffer.js.
    approachTolerancePctOfWidth: ZONE_BUFFER_PCT_OF_WIDTH,  // 0.20
    approachToleranceMinPoints: ZONE_BUFFER_MIN_POINTS,     // 2.0
    // RESEARCH: midline band = midline ± 15% of width (same as Zone Lab A1).
    midlineBandPctOfWidth: 0.15,
  }),

  episode: Object.freeze({
    // RESEARCH: a completed 1m close outside the band ends the visit.
    departureRule: "COMPLETED_1M_CLOSE_OUTSIDE_BAND",
    // RESEARCH: a gap between completed 1m bars longer than this ends the visit.
    sessionGapMs: 30 * 60 * 1000,
    // RESEARCH: on a fresh start (no stored state / new zone) look back at most
    // this many completed 1m bars to find the approach side and a live visit.
    initialLookbackBars: 30,
    // Bounds so one cycle can never do unbounded work.
    maxNewBarsPerCycle: 240,
  }),

  input: Object.freeze({
    maxBars1m: 600,
    maxBars5m: 300,
  }),

  // INHERITED_389: wide-zone engaged-edge lens and ATR geometry.
  geometry: Object.freeze({
    wideMultiplier: 2,
    bandFraction: 0.25,
    bandFloorPoints: 1,
    atrPeriod: 14,
    observedUncertaintyMs: 180000,
  }),

  // INHERITED_389: anchor invalidation and deterioration research policy.
  stability: Object.freeze({
    invalidationCloses1m: 2,
    deteriorationEvidenceCount: 2,
    deteriorationTimeoutMs: 720000,
  }),

  // Paths A/B/C: placeholder only in slice B1 (no recognition logic yet).
  paths: Object.freeze({
    recognitionEnabled: false,
    status: "PLACEHOLDER_B1",
  }),
});

export default ENGINE3_SHADOW_CONFIG;
