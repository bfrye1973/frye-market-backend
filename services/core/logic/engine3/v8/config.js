// Engine 3 v8 — every number in one place. Labels:
//   OWNER_LOCKED   Brian decided it.
//   OWNER_START    Brian picked it as a starting setting; a test (owner-approved sheet) picks the final number.
//   CODE_SAFETY    Data-safety value chosen by the Engine 3 Manager; never makes a trade easier.
// Rules: docs/engines/ENGINE3.md §00 (the cage and the AI, owner-locked Dec 18 2026 10:53 AZ).

export const V8_VERSION = "engine3.v8.0";
export const V8_RECORD_SCHEMA = "engine3.v8.record.v1";

export const V8_CONFIG = Object.freeze({
  // Midline hold band (owner §10.1): a close within this many points of the midline counts for the side already holding. OWNER_LOCKED.
  holdBandPts: 0.5,
  // Confirmation (owner Dec 17): after a side takes the midline, this many more 10m closes must hold. OWNER_START (replay compares 0/1/2).
  heldCloses: 1,
  // GO location limit (owner Dec 18 10:22 "start 25"): a GO only while the 10m close is no more than this share of the zone
  // width past the midline in the trade's direction. OWNER_START (entry test compares 10/20/30%).
  maxPastMidlinePctOfWidth: 0.25,
  // GO ends after this many minutes with no fill (rulebook P14 (d), owner Dec 18 10:11). OWNER_LOCKED.
  goMaxNoFillMin: 60,
  // Missing data (owner Dec 18 10:10): the last completed 10m candle may be at most this old, else WAIT. CODE_SAFETY.
  maxBarAgeMin: 12,
  // Cage lock 2 (owner Dec 18 10:53): never against a running ES Active Move (Engine 29 feed).
  // Phases that are NOT "running" (the lock does not block): OWNER_LOCKED (Dec 17: fading / ended / stale / unknown do not block).
  activeMoveNotRunningPhases: Object.freeze(["FADING", "STALLED_IN_RANGE", "INSIDE_RANGE"]),
  // An UP/DOWN Active Move with no phase on the card (cards built before #913) is treated as RUNNING. CODE_SAFETY (never makes a trade easier).
  activeMoveMissingPhaseIsRunning: true,
  // What a stale / unknown Active Move does. OWNER DECISION PENDING: Dec 17 rule = "no vote" (does not block). The Engine 3 Manager
  // asked Brian (Dec 18) whether, now that the AI-less code has no other trend check, it should be WAIT instead. Until he answers,
  // the Dec 17 rule stands.
  activeMoveStaleBlocks: false,
  // Strategy 1 stop (owner-locked, Engine 8 owns it): 0.25% beyond the far edge. Shown only; Engine 3 never sets stops.
  strategy1StopPct: 0.0025,
  tick: 0.25,
});
