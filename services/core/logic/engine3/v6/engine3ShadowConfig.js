// Engine 3 SHADOW (Builder B1 + B2) — the one place for every shadow threshold.
// Zone Lab and the Backtester tune these values; nothing here is read by
// live Engine 3 v5, Engine 4, Engine 6 or Engine 8.
//
// Provenance of each value:
//   OWNER_LOCKED  = owner decision recorded on issue #446
//   RESEARCH      = research parameter, not an owner rule (tunable)
//   INHERITED_389 = PR #389 research defaults, carried unchanged
//   INHERITED_V5  = v5 heuristic baseline (audit #446 §4), not owner-approved
//   PREREG_B2     = B2 pre-registered starting value (#446 auditor grid / Lead
//                   assignment), set BEFORE any replay scoring. Zone Lab and
//                   the Backtester tune these on several weeks, never one day.
//   PENDING_OWNER = interpretation of an owner rule that the owner must confirm

export const ENGINE3_SHADOW_VERSION = "engine3.shadow.b2.v1";

export const ENGINE3_SHADOW_CONFIG = Object.freeze({
  version: ENGINE3_SHADOW_VERSION,

  zone: Object.freeze({
    // OWNER_LOCKED (Nov 30, #446): 15% of zone width, approach side only,
    // touch/interaction only. Never moves stops/targets, never allows a chase.
    approachTolerancePctOfWidth: 0.15,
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

  // ---------------------------------------------------------------- B2
  // Paths A/B/C share ONE evidence ledger and ONE reducer (B2, #446).
  paths: Object.freeze({
    recognitionEnabled: true,
    status: "B2_PATHS_A_B_C",
    // Published path tag when several paths agree (one signal, several tags).
    precedence: Object.freeze(["C", "B", "A"]),
  }),

  // Current observed control from completed in-visit 1m bars.
  control1m: Object.freeze({
    windowBars: 5,            // PREREG_B2
    minBars: 3,               // PREREG_B2
    closeProgression: 0.67,   // INHERITED_V5 (67% of pairs)
    structureProgression: 0.5,// INHERITED_V5 (50% of pairs)
    minNetAtr: 0.5,           // PREREG_B2 (net move >= 0.5 x pre-visit 1m ATR)
    fallbackNetPctOfWidth: 0.05, // PREREG_B2 (used only when ATR is unknown)
  }),

  // Pre-visit 1m ATR, frozen at the visit start (no lookahead).
  atr: Object.freeze({ period1m: 14 }),

  // Chop: overlapping, back-and-forth completed 1m bars. Suppresses A and B.
  chop: Object.freeze({
    windowBars: 6,            // PREREG_B2
    maxNetAtr: 0.75,          // PREREG_B2
    minCloseDirectionChanges: 3, // PREREG_B2
    fallbackMaxNetPctOfWidth: 0.08, // PREREG_B2 (ATR unknown)
  }),

  // Path A: normal development = inherited v5 mature control on completed
  // in-visit 5m bars (#389 causal control, GOOD/STRONG, >= 2 bars), only while
  // the current 1m control is not opposite and the visit is not chop.
  pathA: Object.freeze({
    min5mBars: 2,             // INHERITED_389
    min5mBarsAfterFarEdgeBreach: 2, // PREREG_B2 (re-arm needs fresh 5m bars)
  }),

  // Path B: strong momentum from COMPLETED 1m bars after the visit extreme.
  // Faster than A only with stronger proof; never one bar.
  pathB: Object.freeze({
    minDirectionalBars: 2,    // PREREG_B2 (two distinct completed 1m bars)
    minDirectionalShare: 0.6, // PREREG_B2 (sustained progression, not back-and-forth)
    maxBarsAfterPivot: 6,     // PREREG_B2 (slower than this is path A)
    minBodyToRange: 0.6,      // PREREG_B2 (auditor grid 0.6/0.7)
    minCloseLocation: 0.7,    // PREREG_B2 (auditor grid 0.7/0.8)
    minNetDisplacementAtr: 1.25, // PREREG_B2 (auditor grid 0.75/1.0/1.25; top = stronger proof)
    minEfficiency: 0.6,       // PREREG_B2 (auditor grid 0.6/0.75)
    minHigherLowShare: 0.5,   // INHERITED_V5 structure share
    requireAtr: true,         // fail closed without a pre-visit ATR
  }),

  // Path C: pullback/retest (A++ when it is the midline). Pullback optional.
  pathC: Object.freeze({
    minResponseBars: 2,       // PREREG_B2 (fresh control = 2 distinct bars)
    minResponseDirectionalCloses: 2, // PREREG_B2
    midlineHoldCloseTolerancePts: 0, // PREREG_B2 (no completed close beyond the midline)
    retestMaxDepthPctOfWidth: 0.15,  // PREREG_B2 (retest may dip this far back inside)
    breakLookback5mBars: 48,  // PREREG_B2 (4 h of completed 5m bars)
    shortMidlineMirrorEnabled: true, // PENDING_OWNER (short-side A++ open)
    // Owner directive Dec 1 rule 5: reaction candle on a completed bar.
    reactionMinBodyToRange: 0.5,     // PREREG_B2
    reactionMinCloseLocation: 0.6,   // PREREG_B2
    // Owner rule 5: A++ also needs Engine 4 volume on a completed bar at/after
    // the pivot. Missing volume = grade A with a pending reason (never blocks
    // direction; Engine 4 stays its own gate downstream).
    aPlusPlusMinRelVol: 1.0,         // OWNER_LOCKED (§7, Nov 30: relVol >= 1.0). The "2 cycles" part is NOT built here (Engine 4's own rule).
    // Owner update Dec 1 07:47 (B): a HELD zone-top retest on a completed 5m or
    // 30m bar = LONG via path C (mirror: held bottom retest = SHORT). Held =
    // the bar tested the edge (low within the tolerance band above the top, or
    // at most retestMaxDepthPctOfWidth back inside) and CLOSED at/above the top.
    edgeHoldTimeframesMs: Object.freeze([5 * 60000, 30 * 60000]), // owner 07:47 (5m / 30m); the last entry is the 30m bucket
    edgeHoldLookbackMs: 90 * 60 * 1000, // PREREG_B2 (untuned)
    edgeHoldMinCloseLocation: 0.6,      // PREREG_B2 (close in the upper 40% of the bar)
  }),

  // Owner update Dec 1 07:47 (C): REPEATED DEFENSE, Engine 3's own price
  // evidence. The same level inside the zone (within levelTolerancePts) is
  // tested >= minTests times over the rolling window; each test wicks through
  // on a completed 5m bar and recovers within recoveryBars5m completed 5m
  // bars with closes staying on the defended side. Engine 18's DEFENDED tag and
  // Engine 4 volume are NEVER counted here. All values PREREG_B2, untuned.
  repeatedDefense: Object.freeze({
    levelTolerancePts: 3,
    minTests: 3,
    windowMs: 24 * 60 * 60 * 1000,
    recoveryBars5m: 2,
    minRecoveryPts: 1,
    latestTestMaxAgeMs: 60 * 60 * 1000, // the latest test must be recent (and in this visit)
  }),

  // Higher-timeframe candles aggregated from completed 1m bars.
  htf: Object.freeze({
    minCoverage: 0.9, // PREREG_B2 (a bucket needs 90% of its 1m bars)
    // Owner directive Dec 1 rule 2: 30m / 1h rejection candles (evidence only).
    edgeStoryRejectionTimeframes: Object.freeze([
      Object.freeze({ label: "m30", ms: 30 * 60000 }),
      Object.freeze({ label: "h1", ms: 60 * 60000 }),
    ]),
    // Owner §7.4 (LOCKED Nov 30): SHORT needs a 10m close below the midline.
    shortMidlineCloseTimeframeMs: 10 * 60000,
  }),

  // Owner directive Dec 1 rule 2: the edge story (failed breakout/breakdown).
  edgeStory: Object.freeze({
    lookbackMs: 120 * 60 * 1000,     // PREREG_B2
    maxExcursionMs: 45 * 60 * 1000,  // PREREG_B2 (longer = a real departure, not a poke)
    minExcursionPctOfWidth: 0.05,    // PREREG_B2 (a tick-sized poke is not a story)
  }),

  // Reducer: one canonical direction per visit / qualification epoch.
  reducer: Object.freeze({
    invalidationCloses1m: 2,  // INHERITED_389 (closes beyond the reaction anchor)
    withdrawOnOpposite5mControl: true, // Lead B2: follow observed control
    withdrawOnOpposite1mControl: true, // Lead B2: follow observed control
    // Owner directive Dec 1 rule 3: no direction on the first completed bar back.
    minVisitBarsBeforeDirection: 2,
  }),

  // Entry eligibility (separate from direction). Every rule checked each cycle.
  entry: Object.freeze({
    // F3 (#446 audit): the 15% tolerance is touch-only; entry needs the as-of
    // price inside the real zone lines, except a path C broken-edge retest.
    requireInsideZone: true,
    // Owner update Dec 1 07:47: a held edge retest / repeated defense is
    // eligible within the approach tolerance (15%). Only these path C subtypes.
    edgeExceptionSubtypes: Object.freeze(["RETEST", "EDGE_HOLD", "REPEATED_DEFENSE"]),
    edgeRetestMaxBeyondPctOfWidth: 0.15, // owner Dec 1 07:47 ("eligible within tolerance")
    // Owner §7.4 mirror (Lead B2): no SHORT above the midline, no LONG below it.
    halfGateEnabled: true,
    // Sentinel #6: MIDLINE is NOT exempt (owner §7: the LONG holds at or above
    // the midline). Edge subtypes sit at the edges. SWEEP_REARM not exempt (PENDING_OWNER).
    halfGateExemptPathCSubtypes: Object.freeze(["RETEST", "EDGE_HOLD"]),
    // Sentinel #4: §2C exemptions are their own list. REPEATED_DEFENSE is NOT
    // exempt; EDGE_HOLD already needs an approach from the near side.
    farEdgeExemptPathCSubtypes: Object.freeze(["RETEST", "EDGE_HOLD"]),
    // Owner §2C (Lead B2 reading, PENDING_OWNER): no LONG near the top edge
    // after coming from below; no SHORT near the bottom edge after coming from above.
    farEdgeNoEntryPctOfWidth: 0.15,
    // Setup is stale when no new supporting evidence for this long.
    staleAfterMs: 30 * 60 * 1000, // PREREG_B2
    // Owner directive Dec 1 rule 4: SHORT only after time in the zone AND below
    // the midline and holding. OWNER-OPEN: none / 10 / 20 min not chosen yet.
    shortRuleEnabled: true,
    shortMinTimeInZoneMs: 10 * 60 * 1000, // OWNER_OPEN (default 10 min)
    // "Below the midline and holding" = the latest completed 10m bar inside the
    // visit closed below the midline (htf.shortMidlineCloseTimeframeMs, OWNER_LOCKED
    // §7.4 Nov 30) and the as-of price is at/below the midline.
    shortRuleExemptPathCSubtypes: Object.freeze(["RETEST"]), // break-retest below the zone
    // Owner update Dec 1 07:47 (A): a conflict with Engine 26's watch side or
    // Engine 18's sweep state LOWERS the grade one step (A++ -> A -> B); it
    // does not force WAIT. The shadow never labels anything STRONG.
    conflictLowersGrade: true,
  }),

  // Engine 18 location context (never evidence, never a vote here).
  engine18: Object.freeze({
    maxRecordAgeMs: 3 * 60 * 1000,      // PREREG_B2
    defenseFailingWindowMs: 5 * 60 * 1000, // PREREG_B2
    blockOnDefenseFailing: true,        // owner Nov 30: 1m full-body = early warning
    // Owner rule 6 (as updated 07:47): a DEFENDED Engine 18 level against the
    // direction, within this share of zone width beyond the edge, lowers the grade.
    conflictRangePctOfWidth: 0.5,       // PREREG_B2
  }),
});

export default ENGINE3_SHADOW_CONFIG;
