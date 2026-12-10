// Engine 3 READER — the one settings file (rebuild plan step 1, rulebook docs/engines/ENGINE3.md §0, owner Dec 10 2026).
// Every number is labelled: OWNER = Brian's written rule (owner rules doc / rulebook) · GUESS = starting value, to be
// checked against Brian's chart in step 2 (never left untested).

export const READER_VERSION = "engine3.reader.v1";

export const READER_CONFIG = Object.freeze({
  tick: 0.25,
  // OWNER §10.1: "A close at or within a hair of the midline counts as the defenders holding." (R2 hold band, ±2 ticks)
  holdBandPts: 0.5,
  // OWNER §10.1: "The other side wins only on a completed 10m close beyond the midline that the next 10m bar holds."
  heldBreakCloses: 2,
  // OWNER §10.8 rule A: 6 completed 10m closes in a row on one side = that side owns the midline (only inside the zone).
  acceptanceCloses: 6,
  // OWNER (rulebook, midline bias): 3+ defended 10m midline tests = that side holds the midline by defense.
  defenseTestsToHold: 3,
  // A defended test closes back on the defender's side by at least one tick (GUESS: v7 closeBackMinPts).
  closeBackMinPts: 0.25,
  // Timeframes that count as a midline / edge test. 10m = Brian's setup timeframe (OWNER); 5m tests are shown as
  // detail and never decide who holds the midline.
  testTimeframes: Object.freeze(["10m", "5m"]),
  ownershipTimeframe: "10m",
  // Bounces: a bounce smaller than this share of the previous one = shrinking (GUESS: v7 defenseBounceShrinkRatio).
  bounceShrinkRatio: 0.9,
  // Arrival speed: price travelled at least this share of the zone width in the window before entering = FAST (GUESS).
  fastArrivalPctOfWidth: 0.8,
  arrivalWindowMin: 30,
  // Base: the last N completed 10m bars inside the zone + buffer, overlapping at least this share = base building (GUESS).
  baseBars10m: 3,
  baseMinOverlap: 0.5,
  // How much history is shown (display only).
  showCloses10m: 12,
  showCandles10m: 6,
  maxEventsShown: 8,
});

export const READER_PROVENANCE = Object.freeze({
  holdBandPts: "OWNER", heldBreakCloses: "OWNER", acceptanceCloses: "OWNER", defenseTestsToHold: "OWNER",
  ownershipTimeframe: "OWNER", testTimeframes: "OWNER",
  closeBackMinPts: "GUESS", bounceShrinkRatio: "GUESS", fastArrivalPctOfWidth: "GUESS", arrivalWindowMin: "GUESS",
  baseBars10m: "GUESS", baseMinOverlap: "GUESS",
});
