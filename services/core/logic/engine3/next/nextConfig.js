// NEW Engine 3 ("next") — the one settings file. Rulebook docs/engines/ENGINE3.md §0c (owner talk-through Dec 10 2026).
// Every number is labelled: OWNER = Brian's rule · GUESS = starting value, measured by the replay before it is trusted ·
// TEST = the owner asked the replay to compare the options; the default is the owner's first pick.

export const NEXT_VERSION = "engine3.next.v1";

export const NEXT_CONFIG = Object.freeze({
  tick: 0.25,
  holdBandPts: 0.5,                 // OWNER §10.1 hold band (a close within 2 ticks of the midline = held)
  // Who is winning (owner Dec 10 18:31-18:37): the last 10m close + the 5m close after it, both above the midline = LONG,
  // both below = SHORT, split = CHOP (NEUTRAL + alert). Replaces held break / 3 defended tests / acceptance as GO signals.
  // EMA10 ride (owner 18:54–19:06): the 10m EMA10; ride while 10m closes stay on the side, a cross ends it.
  rideEmaBars: 10,
  // GO when price hits the midline during the ride and midline-to-EMA10 gap >= this x the 10m ATR (GUESS, owner OK 19:06:
  // "I like it, build it that way"; the daily reviews say if it should be higher or lower).
  rideBigGapAtr: 1.0,
  // Owner Dec 15 07:54 AZ: the ride never gives a GO by itself. Price below (above) the 10m EMA10 going hard = "watch for a
  // SHORT (LONG)" alert only; the GO still comes only from who is winning the midline (10m close + next 5m close past it).
  // Cause: 07:40 ride GO SHORT while price was above the midline; price swept under the midline to the zone bottom and back.
  rideGivesGo: false,
  // Stale data (owner 19:40 "you decide"): no new GO when the last completed 5m candle is older than this.
  staleAfterMin: 10,
  // Blocks.
  farEdgeNoEntryPctOfWidth: 0.15,   // rule 16 (v7 value, PRE_REGISTERED there)
  // GO end (owner 18:32-18:44): the other side winning; chop; price reaches the next zone. No time limit (owner 18:44).
  // Leaving the zone never ends it.
  // Entry (owner 14:28 "let's test this"): 2nd candle in the trade direction. TEST: "5m" vs "10m"; plus a limit at the midline.
  entryCandle: "5m",
  strategy1StopPct: 0.0025,         // OWNER-LOCKED Strategy 1 stop: 0.25% beyond the far edge
  // Alerts. Engine 22 fib "very close" to the midline = the shared zone buffer max(15% width, 2 pts) (owner 14:41 / 17:31).
  ema10TravelBars: 3,               // EMA10 travel (owner 13:55: market direction): change over the last N 10m bars
  atrBars: 14,                      // frozen ATR at the visit start (10m)
});
