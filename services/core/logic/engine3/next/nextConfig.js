// NEW Engine 3 ("next") — the one settings file. Rulebook docs/engines/ENGINE3.md §0c (owner talk-through Dec 10 2026).
// Every number is labelled: OWNER = Brian's rule · GUESS = starting value, measured by the replay before it is trusted ·
// TEST = the owner asked the replay to compare the options; the default is the owner's first pick.

export const NEXT_VERSION = "engine3.next.v1";

export const NEXT_CONFIG = Object.freeze({
  tick: 0.25,
  holdBandPts: 0.5,                 // OWNER §10.1 hold band (a close within 2 ticks of the midline = held)
  // Breaks and holds (owner 14:39-14:40): one 10m close past the midline, then the next 5m close holds. TEST: "5m+5m", "10m+10m".
  breakConfirm: "10m+5m",
  defenseTestsToHold: 3,            // OWNER rule 8: 3 defended 10m midline tests
  acceptanceCloses10m: 6,           // OWNER §10.8: 6 10m closes in a row, inside the zone only (one hour, for now)
  // Edge sweep (§4): the pullback reaches the midline band and closes on the side. Band = share of the width (GUESS).
  sweepPullbackBandPctOfWidth: 0.15,
  // Liquidity grab (rule 19, owner Dec 10): fast run on 5m through the midline, wick through + close back, two 5m closes on
  // the side, Engine 4 volume agrees. Fast = the run over the last N 5m bars is at least this share of the width (GUESS).
  grabRunBars5m: 3,
  grabRunPctOfWidth: 0.5,
  grabNeedsEngine4: true,           // OWNER: Engine 4 volume is one of the four checks
  // Blocks.
  farEdgeNoEntryPctOfWidth: 0.15,   // rule 16 (v7 value, PRE_REGISTERED there)
  // A signal can start a GO for this long after it happened, while still valid (GUESS = the GO window).
  signalMaxAgeMin: 60,
  // GO end (owner 14:20-14:22): two 5m closes in a row past the midline against it; next zone; opposite call; time, no fill.
  goEndCloses5m: 2,
  goMaxMinutesNoFill: 60,           // v7 value (PRE_REGISTERED there)
  // Entry (owner 14:28 "let's test this"): 2nd candle in the trade direction. TEST: "5m" vs "10m"; plus a limit at the midline.
  entryCandle: "5m",
  strategy1StopPct: 0.0025,         // OWNER-LOCKED Strategy 1 stop: 0.25% beyond the far edge
  // Alerts. Engine 22 fib "very close" to the midline = the zone buffer max(20% width, 2 pts) (owner 14:41).
  sirenWatchTests: 2,               // case 001: WATCH at 2 defended tests, SIREN at 3
  sirenTests: 3,
  ema10TravelBars: 3,               // EMA10 travel (owner 13:55: market direction): change over the last N 10m bars
  atrBars: 14,                      // frozen ATR at the visit start (10m)
});
