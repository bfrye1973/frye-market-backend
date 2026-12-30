// Engine 3 v8 — every number in one place. Labels:
//   OWNER_LOCKED   Brian decided it.
//   OWNER_START    Brian picked it as a starting setting; a test (owner-approved sheet) picks the final number.
//   CODE_SAFETY    Data-safety value chosen by the Engine 3 Manager; never makes a trade easier.
// Rules: docs/engines/ENGINE3.md §00 (the cage and the AI, owner-locked Dec 18 2026).

import { STRATEGY1_STOP_POINTS_PAST_EDGE } from "../../strategy1/strategy1Stop.js";

export const V8_VERSION = "engine3.v8.8";
export const V8_RECORD_SCHEMA = "engine3.v8.record.v1";

export const V8_CONFIG = Object.freeze({
  // Midline hold band (owner §10.1): a close within this many points of the midline counts for the side already holding. OWNER_LOCKED.
  holdBandPts: 0.5,
  // Confirmation (owner Dec 17): after a side takes the midline, this many more 10m closes must hold. OWNER_START (replay compares 0/1/2).
  heldCloses: 1,
  // Confirmation (owner Dec 21 14:11-14:27): the 10m EMA the close has to be on the right side of. OWNER_LOCKED.
  confirmEmaLen: 10,
  // "Full body" of the 10m turn candle: same share as the strong break (Dec 18). OWNER_START.
  confirmMinBodyPctOfRange: 0.6,
  // Room to the far edge of the zone for a new entry (points; at most half of a thin zone). Engine 3 Manager's start number, told to
  // the owner Dec 21 14:20. Replaces the 25%-past-the-midline limit. With the midline side (§00 4c item 0) the entry area is midline -> far edge minus this. OWNER_START.
  minRoomPts: 10,
  // Negotiation (owner Dec 18 11:27–11:29): at the midline, the last N completed 10m closes switched sides >= M times -> NEGOTIATING. OWNER_START.
  negotiationWindowCloses: 4,
  negotiationMinSwitches: 2,
  // Strong break out of a negotiation (owner 11:29): a 10m candle closing at least this share of the zone width past the midline
  // with a full body ends the negotiation at once (that side owns the zone; a GO still needs the confirmation). OWNER_START.
  strongBreakPctOfWidth: 0.15,
  strongBreakMinBodyPctOfRange: 0.6,
  // 1h trend line (owner Dec 21 13:53 "Take out that 30 minute 10 EMA", 18:44 "Make it 10 ... closes in a row", was 6): after 10
  // straight 1h closes on one side of the 1h EMA10, no trade against it; off on the first 1h close on the other side. OWNER_LOCKED.
  // Only a FAST move counts (owner 18:48 "price gapping out on 10 ema ... barely gapping out ... not considered price is moving
  // fast"): the last 10 closes must be on average this many points away from the EMA10. The number is the Manager's start value.
  trendMinAvgGapPts: 20,
  trendEmaLen: 10,
  trendRunCloses: 10,
  // Completed 1h closes needed before the trend line counts (else WAIT). CODE_SAFETY.
  trendMinBars1h: 20,
  // GO ends after this many minutes with no fill (rulebook P14 (d), owner Dec 18 10:11). OWNER_LOCKED.
  goMaxNoFillMin: 60,
  // Zone story (owner Dec 21 12:30-12:33): price that leaves the zone and comes back within this many minutes keeps the
  // same story: whoever owned the zone still owns it (never an old GO). Longer away = a new story. OWNER_LOCKED.
  awayFromZoneMaxMin: 120,
  // Missing data (owner Dec 18 10:10): the last completed 10m candle may be at most this old, else WAIT. CODE_SAFETY.
  maxBarAgeMin: 12,
  // Cage: never against a running ES Active Move (Engine 29 feed). Phases that are NOT running (do not block). OWNER_LOCKED (Dec 17).
  activeMoveNotRunningPhases: Object.freeze(["FADING", "STALLED_IN_RANGE", "INSIDE_RANGE"]),
  // An UP/DOWN Active Move with no phase counts as RUNNING. CODE_SAFETY (never makes a trade easier).
  activeMoveMissingPhaseIsRunning: true,
  // A reading older than this (its last 30m candle close) counts as unknown. CODE_SAFETY.
  activeMoveMaxAgeMin: 45,
  // Stale / unknown Active Move = no vote (owner Dec 17; Dec 18 11:42 "it will not go stale"). 
  activeMoveStaleBlocks: false,
  // Engine 22 (owner Dec 7 2026): a killed count OR missing Engine 22 data stops all new trading. OWNER_LOCKED.
  engine22MissingBlocks: true,
  // Strategy 1 stop shown with every GO: the shared rule (logic/strategy1/strategy1Stop.js) — owner Dec 21 11:29-11:33:
  // 11 points past the far edge of the zone (6 months of pokes outside the owner's zones: 11 pts survives ~90%; the old
  // 0.25% (~18.5 pts) pushed almost every trade to 1 contract). Engine 26B uses the same rule, so the two can't disagree.
  strategy1StopPtsPastEdge: STRATEGY1_STOP_POINTS_PAST_EDGE,
  tick: 0.25,
});
