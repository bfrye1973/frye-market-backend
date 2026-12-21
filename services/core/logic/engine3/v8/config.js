// Engine 3 v8 — every number in one place. Labels:
//   OWNER_LOCKED   Brian decided it.
//   OWNER_START    Brian picked it as a starting setting; a test (owner-approved sheet) picks the final number.
//   CODE_SAFETY    Data-safety value chosen by the Engine 3 Manager; never makes a trade easier.
// Rules: docs/engines/ENGINE3.md §00 (the cage and the AI, owner-locked Dec 18 2026).

import { STRATEGY1_STOP_POINTS_PAST_EDGE } from "../../strategy1/strategy1Stop.js";

export const V8_VERSION = "engine3.v8.3";
export const V8_RECORD_SCHEMA = "engine3.v8.record.v1";

export const V8_CONFIG = Object.freeze({
  // Midline hold band (owner §10.1): a close within this many points of the midline counts for the side already holding. OWNER_LOCKED.
  holdBandPts: 0.5,
  // Confirmation (owner Dec 17): after a side takes the midline, this many more 10m closes must hold. OWNER_START (replay compares 0/1/2).
  heldCloses: 1,
  // Location (owner Dec 18 10:22 "start 25", 11:42 "yes"; cage lock since 11:30): a GO / a call only while the 10m close is no more
  // than this share of the zone width past the midline in the trade's direction. OWNER_START (entry test compares 10/20/30%).
  maxPastMidlinePctOfWidth: 0.25,
  // Negotiation (owner Dec 18 11:27–11:29): at the midline, the last N completed 10m closes switched sides >= M times -> NEGOTIATING. OWNER_START.
  negotiationWindowCloses: 4,
  negotiationMinSwitches: 2,
  // Strong break out of a negotiation (owner 11:29): a 10m candle closing at least this share of the zone width past the midline
  // with a full body is its own confirmation (GO on that close; Engine 4 volume still has to confirm). OWNER_START.
  strongBreakPctOfWidth: 0.15,
  strongBreakMinBodyPctOfRange: 0.6,
  // Cage trend line (owner Dec 18 11:33 / 11:39 "change the rule to 30 min 10 ema"; mirror 11:37 "vice versa"):
  // last completed 30m close above the 30m EMA10 = no SHORT; below = no LONG. OWNER_LOCKED (the replay compares EMA10 vs EMA20).
  trendEmaLen: 10,
  // Completed 30m candles needed before the trend line counts (else WAIT). CODE_SAFETY.
  trendMinBars30m: 20,
  // GO ends after this many minutes with no fill (rulebook P14 (d), owner Dec 18 10:11). OWNER_LOCKED.
  goMaxNoFillMin: 60,
  // Re-entry (owner Dec 21 10:44-11:04): a GO that ended with no fill can come back within this many minutes of when it
  // first formed, without a new midline take, on a 10m close past the midline AND past the previous candle's low (SHORT)
  // / high (LONG). Same checks as any new GO (location, cage, Engine 4 volume in Engine 6).
  reentryWindowMin: 120,
  // Missing data (owner Dec 18 10:10): the last completed 10m candle may be at most this old, else WAIT. CODE_SAFETY.
  maxBarAgeMin: 12,
  // Cage: never against a running ES Active Move (Engine 29 feed). Phases that are NOT running (do not block). OWNER_LOCKED (Dec 17).
  activeMoveNotRunningPhases: Object.freeze(["FADING", "STALLED_IN_RANGE", "INSIDE_RANGE"]),
  // An UP/DOWN Active Move with no phase counts as RUNNING. CODE_SAFETY (never makes a trade easier).
  activeMoveMissingPhaseIsRunning: true,
  // A reading older than this (its last 30m candle close) counts as unknown. CODE_SAFETY.
  activeMoveMaxAgeMin: 45,
  // Stale / unknown Active Move = no vote (owner Dec 17; Dec 18 11:42 "it will not go stale"). The 30m EMA10 lock covers the gap.
  activeMoveStaleBlocks: false,
  // Engine 22 (owner Dec 7 2026): a killed count OR missing Engine 22 data stops all new trading. OWNER_LOCKED.
  engine22MissingBlocks: true,
  // Strategy 1 stop shown with every GO: the shared rule (logic/strategy1/strategy1Stop.js) — owner Dec 21 11:29-11:33:
  // 11 points past the far edge of the zone (6 months of pokes outside the owner's zones: 11 pts survives ~90%; the old
  // 0.25% (~18.5 pts) pushed almost every trade to 1 contract). Engine 26B uses the same rule, so the two can't disagree.
  strategy1StopPtsPastEdge: STRATEGY1_STOP_POINTS_PAST_EDGE,
  tick: 0.25,
});
