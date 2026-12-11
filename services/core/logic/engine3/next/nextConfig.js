// NEW Engine 3 ("next") — the one settings file. Rulebook docs/engines/ENGINE3.md §0c (owner talk-through Dec 10 2026).
// Every number is labelled: OWNER = Brian's rule · GUESS = starting value, measured by the replay before it is trusted ·
// TEST = the owner asked the replay to compare the options; the default is the owner's first pick.

export const NEXT_VERSION = "engine3.next.v1";

export const NEXT_CONFIG = Object.freeze({
  tick: 0.25,
  holdBandPts: 0.5,                 // OWNER §10.1 hold band (a close within 2 ticks of the midline = held)
  // Who is winning (owner Dec 10 18:31-18:37): the last 10m close + the 5m close after it, both above the midline = LONG,
  // both below = SHORT, split = CHOP (NEUTRAL + alert). Replaces held break / 3 defended tests / acceptance as GO signals.
  // Edge sweep (§4): the pullback reaches the midline band and closes on the side. Band = share of the width (GUESS).
  sweepPullbackBandPctOfWidth: 0.15,
  // Liquidity grab (rule 19, owner Dec 10): fast run on 5m through the midline, wick through + close back, two 5m closes on
  // the side, Engine 4 volume agrees. Fast = the run over the last N 5m bars is at least this share of the width (GUESS).
  grabRunBars5m: 3,
  grabRunPctOfWidth: 0.5,
  grabNeedsEngine4: true,           // OWNER: Engine 4 volume is one of the four checks
  // Blocks.
  farEdgeNoEntryPctOfWidth: 0.15,   // rule 16 (v7 value, PRE_REGISTERED there)
  // Edge sweep / liquidity grab only: how long the signal can still start a GO (GUESS = the GO window; OPEN, question 11).
  signalMaxAgeMin: 60,
  // GO end (owner 18:32-18:37): the other side winning; chop; next zone; 60 min with no fill. Leaving the zone never ends it.
  goMaxMinutesNoFill: 60,           // v7 value (PRE_REGISTERED there)
  // Entry (owner 14:28 "let's test this"): 2nd candle in the trade direction. TEST: "5m" vs "10m"; plus a limit at the midline.
  entryCandle: "5m",
  strategy1StopPct: 0.0025,         // OWNER-LOCKED Strategy 1 stop: 0.25% beyond the far edge
  // Alerts. Engine 22 fib "very close" to the midline = the zone buffer max(20% width, 2 pts) (owner 14:41).
  sirenWatchTests: 2,               // display only (OPEN): WATCH at 2 defended tests, SIREN at 3
  sirenTests: 3,
  ema10TravelBars: 3,               // EMA10 travel (owner 13:55: market direction): change over the last N 10m bars
  atrBars: 14,                      // frozen ATR at the visit start (10m)
});
