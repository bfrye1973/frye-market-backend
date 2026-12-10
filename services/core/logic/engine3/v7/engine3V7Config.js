// Engine 3 v7 (SHADOW) — the ONE settings file. Spec: docs/engines/ENGINE3_REBUILD_SPEC.md.
// Zone Lab and the Backtester tune these values. Nothing here is read by live
// Engine 3 v5, Engine 4, Engine 6 or Engine 8.
//
// Every leaf value has a label in ENGINE3_V7_PROVENANCE (a test enforces it):
//   OWNER_LOCKED    owner rule (spec §4 / ENGINE3.md §4); change only with the owner
//   PRE_REGISTERED  starting value set before any replay scoring; Zone Lab tunes it
//   OWNER_OPEN      spec §9 open owner decision; the value is the spec's starting value

export const ENGINE3_V7_VERSION = "engine3.v7.shadow.v5"; // R1 (Dec 2): Path B, E22 grade-only, ladder, rule 7, rule 3 quality, EMA10, fib siren
// Revision label published on every record (R4 keeps the state version: no cold start on deploy).
export const ENGINE3_V7_REVISION = "R4";

import { ZONE_BUFFER_PCT_OF_WIDTH, ZONE_BUFFER_MIN_POINTS } from "./zoneBuffer.js";

const MIN = 60 * 1000;

export const ENGINE3_V7_CONFIG = Object.freeze({
  version: ENGINE3_V7_VERSION,
  tick: 0.25,

  input: Object.freeze({
    maxBars1m: 600,
    maxBars5m: 300,
    maxNewBarsPerCycle: 240,
    initialLookbackBars1m: 30,
    priceMaxAgeMs: 2 * MIN,        // as-of price fallbacks (completed 1m close, last 10m close) must be this fresh
    // Dec 3 2026 feed incident (published price on ESH7, bars on ESZ6, ~+70 pts). The snapshot price is checked
    // against the 1m bars (Sentinel #543): with a FORMING 1m bar it must lie inside the high/low range of the forming
    // bar and the completed 1m bars of the last priceMaxAgeMs, +/- priceRangeTolerancePoints; with no forming bar,
    // within priceMismatchMaxPoints of the last completed 1m close (<= priceMaxAgeMs old). Otherwise it is unusable:
    // v7 uses the 1m close and warns PRICE_FEED_MISMATCH. No fresh 1m bar = no check, warning PRICE_FEED_UNCHECKED.
    priceRangeTolerancePoints: 1.0,
    priceMismatchMaxPoints: 10.0,
  }),

  location: Object.freeze({
    // rule 1, owner §8 near-zone buffer = max(20% of width, 2.0 pts), approach side only (2 pts Dec 2 22:05 AZ; 20% Dec 8 08:47 AZ)
    bandPctOfWidth: ZONE_BUFFER_PCT_OF_WIDTH,   // 0.20 (zoneBuffer.js, the one value)
    bandMinPoints: ZONE_BUFFER_MIN_POINTS,      // 2.0
    wicksCount10m: true,           // rule 1, last completed 10m bar wick counts
    approachLookback10mBars: 200,  // approach side (B1 rule): completed 10m closes read back, at most
    midlineBandPctOfWidth: 0.15,   // midline band = midline ± 15% of width
  }),

  // The v5 price-action ladder (structure.js), v5 starting values (ENGINE3.md §3, Engine 3D #446 7360078103):
  // 1m = early recognition, 5m = mature structure + zone breaks, 10m = broader structure + EMA10 travel (context).
  structure: Object.freeze({
    momentumWindow5mBars: 5,       // v5 momentum window: 5 completed 5m bars
    contactWindow5mBars: 8,        // v5 contact window: 8 completed 5m bars (weakening / opposing control look-back)
    earlyWindow1mBars: 5,          // 1m early-recognition read
    directionalCloseShare: 0.67,   // directional closes >= 67% of pairs
    structuralShare: 0.5,          // HH or HL (LH or LL) >= 50% of pairs
    rangeExpansionRatio: 1.15,     // recent avg range >= +15% vs prior avg
    rangeContractionRatio: 0.85,   // <= -15%
    heavyOverlap: 0.6,             // compression / overlap
    lowOverlap: 0.3,
    wickRejectionShare: 0.4,       // a rejection wick >= 40% of the bar range
    controlMinScore: 55,           // buyer/seller control
    controlMinAdvantage: 15,
    controlStrongScore: 75,
  }),

  engine18: Object.freeze({
    maxRecordAgeMs: 3 * MIN,
    conflictRangePctOfWidth: 0.5,
  }),

  visit: Object.freeze({
    sessionGapMs: 30 * MIN,
    minCompleted1mBarsBeforeDirection: 2, // rule 3: no direction on the first completed bar back
    exitConfirmBars1m: 2,          // R2: a visit ends when the live price AND the last 2 completed 1m closes are outside zone + band
  }),

  zoneState: Object.freeze({
    sessionResetChicagoHour: 17,   // memory resets at the CME session open, 17:00 America/Chicago (16:00 AZ winter, 15:00 AZ summer)
    touchTolPts: 0.5,              // a wick within this of a level is a test
    closeBackMinPts: 0.25,         // rule 7 / 19: a midline-hold or rejection close is back by at least one tick (a zone-memory test closing AT the level counts as held)
    // R2 (owner Dec 2): no zone states (broken / rule 5 / rule 6 removed). Midline hold band + 10m bias.
    midlineHoldBandPts: 0.5,       // a close within +-2 ticks of a level (or AT it) = HOLD for the side defending it
    midlineBiasTimeframe: "10m",   // setup timeframe for the midline bias and "contested"
    midlineBiasMinTests: 3,        // 3+ defended 10m midline tests this session = that side's bias
    midlineContestedWindowMs: 60 * MIN, // after a confirmed 10m flip, the midline is two-sided this long (until a new bias)
    fastArrivalRangeMult: 1.5,     // memory "speed": arrival bar range vs session median
    highVolumeMult: 1.5,           // memory "volume": test bar volume vs session median
    lowVolumeMult: 0.7,
    maxTestsPerZone: 120,
    // Rule 3 defense QUALITY (research hypothesis, Engine 3D chart): confidence rises over defended tests
    // 1 -> 3; from test 4 it stays (strong bounces) or falls a step per weakening test. No decay by count.
    defenseConfidenceByTest: Object.freeze([0.4, 0.7, 1.0]),
    defenseQualityFromTest: 4,
    defenseWeakeningStep: 0.34,
    defenseBounceShrinkRatio: 0.9, // a bounce < 90% of the previous one = shrinking
    defenseMinConfidence: 0.5,     // repeated defense (rule 8) needs at least this
    defensePenetrationTolPts: 1,   // DEEPER_PENETRATION only when deeper by more than this (Sentinel #519 finding 5)
    maxZones: 4,
  }),

  evidence: Object.freeze({
    atrPeriod: 14,
    midlineHoldTimeframes: Object.freeze(["10m", "5m"]), // rule 7, in priority order (owner reads 10m; R1: a 5m pivot only when no 10m hold, so a fast lift off the midline is not missed at production cadence)
    midlineResponseTimeframes: Object.freeze(["5m", "10m"]), // rule 7 response bar: next completed 5m or 10m bar
    responseMinBodyToRange: 0.5,
    responseMinCloseLocation: 0.6,
    defenseTimeframes: Object.freeze(["5m", "10m"]), // rule 8
    defenseMinTests: 3,                              // rule 8
    defenseMaxAgeMs: 60 * MIN,
    // Path A: normal development on completed in-visit 5m bars (v5 heuristics).
    pathAMin5mBars: 3,
    pathAMinNetAtr5m: 1.0,
    // Path B: momentum (rule 9) — never one bar. No pivot / pullback needed (R1).
    // Normal: one strong completed 5m bar + 2 distinct completed 1m bars after it with NEW progression
    // (closing beyond the 5m range). Exceptional: 2+ completed 1m bars before the next 5m close, stronger values.
    momentumMinBars: 2,
    momentumMinBodyToRange: 0.6,
    momentumMinCloseLocation: 0.7,
    momentumMin5mDisplacementAtr: 0.75, // 5m body vs the frozen pre-visit 5m ATR
    momentumMinEfficiency: 0.6,
    pathBMinBeyondMidlinePctOfWidth: 0.15, // Path B holds beyond the midline band (15% of width), not the midline itself
    momentumOppositeLockoutMs: 30 * MIN,   // no Path A / B while the other side had Path A / B within this window (swing chop)
    // Balance -> breakout (Sentinel #519 re-review 2): the two-sided / fast-arrival gates hold only while a
    // balance lasts; a completed 5m close beyond a tight box that holds re-opens Path A/B in that direction.
    balanceMinBars5m: 3,
    balanceMaxPctOfWidth: 0.2,
    balanceBreakMaxAgeBars5m: 3,
    exceptional1mEnabled: true,
    exceptionalMin1mBars: 2,
    exceptionalMinBodyToRange: 0.7,
    exceptionalMinCloseLocation: 0.8,
    exceptionalMinEfficiency: 0.75,
    exceptionalMinNetAtr: 3,       // net displacement of the run vs the frozen pre-visit 1m ATR
    // Fast arrival -> sustained control (R1, Sentinel #519 finding 2): the arrival flag stops blocking once
    // control has developed on STRUCTURE: every completed 1m close since the midline cross holds beyond it
    // inside the zone (>= N bars), HL and HC on most pairs, an efficient visit leg. Latched for the visit.
    sustainedControlBars1m: 3,
    sustainedControlMinShare: 0.6,
    sustainedControlMinEfficiency: 0.4,
    // Near-midline A++ (R1): pivot distance from the midline as % of zone width (research band per side).
    midlineChopCrosses5m: 3,        // R2 rule 10: 5m closes crossing the midline beyond the hold band, in the window = midline chop
    midlineChopWindow5mBars: 12,
    // R3 rule 2: Engine 22 corrective-wave end "at or near the midline band" (owner Dec 2 B 7,438.25 vs midline
    // 7,432.75 = 0.22 of the 25-pt width). OWNER_OPEN starting value; Zone Lab to score.
    waveEndNearMidlinePctOfWidth: 0.25,
    nearMidlineMaxPctOfWidth: 0.15, // FITTED near the fixtures (P3 pullbacks ~0.12 / 0.13): Zone Lab must score it
    // Contested midline (R1, Engine 3D "clean hold vs repeated cross"): completed in-visit 5m closes crossing
    // the midline this many times in the window, or both sides defending it this visit = no midline path C.
    // Path C edge retest / edge hold.
    edgeMaxDepthPctOfWidth: 0.15,
    edgeMinCloseLocation: 0.6,
    // Rule 21 arrival speed.
    arrivalWindowBars1m: 10,
    arrivalMaxAgeMs: 30 * MIN,     // R2: arrival is per approach; it stops counting 30 min after that approach started
    fastArrivalNetAtr: 6,
    fastArrivalBarAtr: 3,
    fastArrivalMinPctOfWidth: 0.3,
    // Rule 10 chop.
    chopWindowBars1m: 6,
    chopMaxNetAtr: 0.75,
    chopMinDirectionChanges: 3,     // identical with or without Engine 22 (R1: Engine 22 is grade only)
    hugeTwoWayRangeMult: 2.5,
    hugeTwoWayMaxBodyToRange: 0.3,
    // Rule 19 violent midline rejection after a fast approach.
    reversalMinWickToRange: 0.4,
    reversalRunWindowBars1m: 10,
    reversalMinRunPctOfWidth: 0.8, // rule 19: the run into the rejection covers >= 80% of the zone width
  }),

  decision: Object.freeze({
    holdCycles: 2,                 // rule 12
    staleAfterMs: 30 * MIN,
    pathPrecedence: Object.freeze(["C", "B", "A"]),
    conflictAction: "LOWER_GRADE", // rule 14: LOWER_GRADE | WAIT
    engine22MayLowerGrade: true,   // rule 13
    engine22MaxAgeMs: 15 * MIN,
    engine22WaveEndMaxAgeMs: 6 * 60 * MIN, // a wave end older than this is history for the "wave end at the zone" raise
    // R3 rule 2 (owner): A++ only at the END of a corrective wave (B, C, 2, 4). Labels are normalized
    // (case, brackets and a leading W dropped: "(b)" -> B, "W4" -> 4). Sentinel #536 finding 2.
    engine22CorrectiveWaveEndLabels: Object.freeze(["B", "C", "2", "4"]),
    ownerWavePointsNoAge: true,    // an owner-marked wave point (B) keeps the trend / label until the count changes or is killed
    shortMidlineMirror: true,      // short-side A++ (research flag)
    watchMinTests: 2,              // rule 24: WATCH at 2 rejections (Case 001 / P1)
    sirenMinTests: 3,              // SIREN at 3+
    // Midline siren filter (R1, Reader saved-days study PR #517; research, owner-open; default ON in shadow).
    sirenSuppressTwoSidedMidline: true,        // no midline siren when both sides rejected the midline this visit
    // Rule 7 (R1): weakening downgrades / holds entry; only invalidation cancels.
    weakeningWindow5mBars: 3,      // completed 5m bars since the call, read for weakening
    weakeningGradeMinSigns: 1,     // grade -1
    weakeningHoldEntryMinSigns: 2, // entry held (not cancelled)
  }),

  // Fib + zone siren (R1, owner request): Engine 22 live fib targets for the current wave (in-process).
  fibSiren: Object.freeze({
    turnRatioMin: 0.5,             // targets from 0.5 ...
    turnRatioMax: 1.272,           // ... up to 1.272
    turnExtraRatios: Object.freeze([1.618, 2]), // plus 1.618 and 2.0
    confluenceTolPts: 3,           // within ~3 pts of a zone edge, the midline, or another fib / W4 level
    approachPctOfWidth: 0.15,      // "approaching": within 15% of the zone width of the band (watch)
    strongMinLevels: 3,            // 3+ stacked levels = strong
    mergeLaterTargets: true,       // after the first band fails, the remaining in-zone targets form one band
    maxAgeMs: 15 * MIN,            // a normalized Engine 22 fib feed older than this is stale
  }),

  // R4 (owner midline rules, Dec 3; rules doc §4 / §10). Each switch can turn its rule off for Zone Lab replays.
  r4: Object.freeze({
    // Zone episode look-back for the R4 paths: completed 5m / 10m bars since the later of the session open,
    // the visit start minus this, and the last completed 10m close outside the zone + buffer (both sides).
    // Lets a visit that started late (cold start, re-entry) still see the sweep / break that began the story.
    episodeLookbackMs: 240 * MIN,
    // Rule 1 (§10.1): a completed 10m close beyond the midline hold band, held by the next completed 10m bar
    // (no close back across the band) = that side's call (path C MIDLINE_10M_BREAK_HELD); zone edge = 1st target.
    midline10mBreakHeldEnabled: true,
    // Fresh only (Sentinel #549 F1): a NEW rule 1 call only while the hold bar is the latest completed 10m bar.
    heldBreakFreshLatestPairOnly: true,
    // Rule 2: while that held break stands, the call is cancelled / flipped only by a completed 10m close back
    // across the midline band (no 5m-close, anchor, opposite-evidence or 1m cancels).
    heldBreakTenMinuteCancelOnly: true,
    // Rule 3: the 5m midline-chop count restarts after the latest held 10m break.
    heldBreakResetsMidlineChop: true,
    // Rule 4: a call in the fib-siren turn direction (siren SIREN this visit) is not cancelled by its reaction
    // anchor; only a completed 5m close beyond the band floor (LONG) / ceiling (SHORT) cancels it.
    fibSirenAnchorGuard: true,
    fibBandFloorTolPts: 3,         // floor = band low - this (the siren's own SIREN tolerance, fibSiren.confluenceTolPts)
    // Rule 5: fib-band reclaim GO: siren SIREN (now or earlier this visit), a completed 5m bar dips into the band and
    // closes back above the zone top (LONG) / below the zone bottom (SHORT) = the call (path C FIB_BAND_RECLAIM).
    fibBandReclaimEnabled: true,
    // Rule 5 timeframe. Owner Dec 8 2026 19:54 AZ ("price is not showing defense at all"): a 5m wick-and-close at the
    // band after a fast drop is a siren, not a GO. "10m" = the reclaim needs a COMPLETED 10m bar that dips into the band
    // and closes back above the zone top (mirror SHORT), and the reclaim fails on a completed 10m close back inside.
    // Switch ENGINE3_V7_FIB_RECLAIM_10M_ENABLED (default OFF = "5m", today's rule).
    fibReclaimTimeframe: "5m",
    // Rule 6: midline owner beats the edge. While buyers hold the midline from above (price above it, at least
    // this many completed 5m / 10m pullbacks into the midline band, every one closing back above), the sellers'
    // defense of the zone TOP is the target: no SHORT evidence (mirror for sellers / the bottom).
    midlineOwnerBeatsEdge: true,
    midlineOwnerMinHeldPullbacks: 1,
    // Rule 7 (§4): sweep of an edge that closes back inside, then the first pullback to the midline that holds from
    // above, then the 2nd candle = LONG (mirror). Timeframes in priority order; candle count of the owner's 2nd candle.
    sweepMidlineHoldEnabled: true,
    sweepMidlineHoldTimeframes: Object.freeze(["10m", "5m"]),
    sweepMidlineHoldCandles: 2,
    // Fresh only (Sentinel #549 F1): the rule 7 go candle must have closed within this many 10m bars of now.
    sweepMidlineHoldMaxAge10mBars: 3,
    // Rule 5 failed reclaim (Sentinel #549): after the GO, a completed 5m close back inside the zone ends the call.
    fibReclaimFailOnCloseInside: true,
  }),

  // R5 (owner §11, Dec 3 19:49 / 19:55 AZ): READ ORDER + generic level confluence (context.js, confluence.js).
  // Switch OFF (default): the record equals R4 byte for byte. ON: v7 reads, in this fixed order, (1) the Engine 22
  // Submicro card, (2) Engine 26 location, (3) Engine 18 liquidity, (4) price action, (5) Engine 4 v8 (record only),
  // publishes `context`, and turns the fib siren on from the generic confluence rule when the C-target siren is off.
  r5: Object.freeze({
    enabled: false,                // the switch (snapshot: ENGINE3_V7_READ_ORDER_ENABLED=yes)
    engine18MaxAgeMs: 150000,      // Engine 18 zone feed older than this = "Engine 18 not read" (same as the feed's own check)
    confluenceMinSources: 2,       // independent sources that must agree at one level (Submicro, Engine 26 zone, Engine 18)
    confluenceRequireSubmicroLevel: true, // a Submicro level must be one of them (owner §11.2); off = zone + Engine 18 alone may agree
    confluenceTolPts: 3,           // price is "testing" a level cluster within this of its band (same as fibSiren.confluenceTolPts)
    engine18BigSizeClasses: Object.freeze(["BIG"]), // Engine 18 size classes that count as liquidity at the midline
    engine18CancelStates: Object.freeze(["FAILING", "BROKEN"]), // an Engine 18 level in these states cancels the expectation there
    // Engine 18 level counts only for the side its defender protects (Dec 8 2026 bug fix: sellers defending 7,226 were
    // counted as LONG support). Switch ENGINE3_V7_E18_DEFENDER_MATCH_ENABLED (default OFF).
    engine18DefenderMustMatch: false,
    gradeNeedsPublishTime: true,   // the confluence grade raise (toward A++) needs a real Engine 22 card publish time <= now
    // Engine 18 vote values read in strict mode (agreed with the Engine 4 Lead, Dec 3 21:47 AZ; was r6.engine18Votes):
    // anything else = that level not read. Used by the pre-open brief's Engine 18 votes.
    engine18Votes: Object.freeze(["DEFENDED", "UNDEFENDED", "FAILING", "BROKEN", "ACCUMULATION"]),
  }),

  // R6 (Engine 18 inZone read, chop modes A/B/C, neutral visit) removed Dec 8 2026: superseded by rulebook P12 / P3
  // (chopNegotiation below). Its strict Engine 18 vote list moved to r5.engine18Votes (read by the pre-open brief).

  // CHOP = NEGOTIATION (rulebook P12; owner Dec 8 2026 17:51-17:52 AZ: "All you need to know is if price is holding above or
  // below the midline. All chop is, is price at a negotiated line"). Switch ENGINE3_V7_CHOP_NEGOTIATION_ENABLED (default OFF
  // = live unchanged + `chopNegotiationShadow`). ON: the side holding the midline on completed 10m closes (owner by defense /
  // acceptance / held 10m break, or the side of the current run) is never blocked or neutralized by chop or midline crosses;
  // chop lowers its grade at most `chopGradeSteps`. Neither side holding (50/50) + chop at the midline = NEUTRAL
  // ("negotiation at the midline: neither side holding yet").
  chopNegotiation: Object.freeze({
    enabled: false,                // the switch
    minRunCloses10m: 2,            // a run of this many completed 10m closes on one side (hold band counts for the run's side) = holding
    chopGradeSteps: 1,             // chop while a side holds lowers that side's grade at most this many steps (owner §10)
    shadow: true,                  // switch OFF: a parallel ON run publishes chopNegotiationShadow (no live effect)
  }),

  // Midline ACCEPTANCE (owner Dec 7 2026 19:22 AZ; owner §10). Switch OFF by default (env ENGINE3_V7_ACCEPTANCE_ENABLED).
  // ON: N consecutive completed 10m closes on one side of the midline (hold band applies) inside the zone episode = that
  // side owns the midline (path C MIDLINE_ACCEPTANCE, grade A; A++ only with the existing Engine 22 wave-end / turn
  // raise); while a side owns it (acceptance or the 10m defended-test bias) the opposite direction is not called
  // (NEUTRAL with the reason) until a held 10m break against the owner. OFF: shadow only (evidence.midline.acceptanceShadow).
  // Owner Dec 7 19:56 AZ (Sentinel #680 finding 3): a NEW acceptance call, and an entry on an acceptance call, only
  // while price is inside the drawn zone (low <= price <= high). In the approach buffer / beyond, acceptance keeps
  // ownership, memory and Rule B suppression, but it creates no call and gives no entry OK.
  acceptance: Object.freeze({
    enabled: false,
    acceptanceBars10m: 6,
    // Superseded by the stable GO (owner Dec 8 11:31 AZ, rulebook P9 / P14): with ENGINE3_V7_STABLE_GO_ENABLED ON this
    // special case is NOT applied (acceptance follows P9 like every other path: zone or approach-side buffer). Kept only
    // so the switch-OFF output stays as today; delete it when the stable GO is the live rule.
    callNeedsPriceInsideZone: true,
  }),

  // STABLE GO (rulebook P14; owner Dec 8 2026 11:31-11:37 AZ). Switch OFF by default (env ENGINE3_V7_STABLE_GO_ENABLED).
  // ON: once a call has entry OK, the GO stays on until a held 10m break against it, an Engine 22 kill against it, an
  // opposite call, or maxMinutes with no fill (null = no time limit). The entry checks are made once, at the start.
  // OFF: shadow only (`goShadow`).
  go: Object.freeze({
    enabled: false,
    maxMinutes: 60,
    // P14 (f) NEXT ZONE (owner Dec 8 2026 19:35 AZ: "make the go signal end ... when it hits the next zone"). Switch
    // ENGINE3_V7_GO_NEXT_ZONE_END_ENABLED (default OFF = shadow only, `go.nextZoneShadow`). ON: a GO ends when price
    // reaches a different Engine 26 zone (inside it or its approach-side buffer); any call there starts fresh.
    endAtNextZone: false,
    // "Same zone" = low and high both within this of the GO's zone (Engine 26 redraws by ticks).
    sameZoneTolPts: 0.25,
    // P14 (g) SETUP FAILED on 10m (owner Dec 8 2026 20:10 AZ: "use 10m for both starting and ending"). Switch
    // ENGINE3_V7_GO_END_ON_FAILED_SETUP_ENABLED (default OFF = shadow `go.setupFailedShadow`). ON: a GO started by a
    // fib-band reclaim ends when a COMPLETED 10m bar after the start closes back through the reclaimed line (LONG: below
    // it; SHORT: above it). 5m closes never end a GO.
    endOnFailedSetup: false,
  }),

  // Pre-open brief (owner "go", Dec 6 2026 16:49 AZ; preOpenBrief.js). Switch ENGINE3_V7_PREOPEN_BRIEF_ENABLED (default
  // OFF = the brief is built and logged, the carry is shadow only, live record unchanged). Clock in America/Chicago so DST
  // is handled: halt 16:00-17:00 CT = 15:00-16:00 AZ in winter; build 16:45 CT = 15:45 AZ.
  preOpen: Object.freeze({
    enabled: false,                // the switch
    haltStartChicagoHour: 16,      // ES daily halt start (Mon-Fri); Friday's halt runs to the Sunday reopen
    reopenChicagoHour: 17,         // reopen (= zoneState.sessionResetChicagoHour)
    buildMinutesAfterHaltStart: 45, // the brief is built at halt start + 45 min (15:45 AZ winter), or the first cycle after
    captureMaxAgeBeforeHaltMs: 30 * MIN, // v7's last pre-halt evaluation must be this close to the halt start, else CAPTURE_STALE
    closes10mBars: 6,              // candle action: last N completed 10m closes vs the midline
    swingLookback5mBars: 24,       // candle action: 5m swing high / low window (2 h)
    swingLookback10mBars: 18,      // candle action: 10m swing high / low window (3 h)
    sameZoneTolPts: 0.25,          // "same zone" = same zoneId, or low / high within this
    confirmBars1m: 2,              // the carried call re-passes on this many completed 1m bars after the reopen (= rule 3)
    decisionWindowMs: 30 * MIN,    // the carry must be decided within this after the reopen, else it expires (today's behaviour)
    killCheckTimeframes: Object.freeze(["1m", "5m", "10m"]), // a completed close beyond the kill on any of these drops the carry
  }),

  // Engine 22 wave-end state (owner "go", Dec 7 2026 14:30 AZ; waveEndState.js). Switch ENGINE3_V7_WAVE_END_STATE_ENABLED
  // (default OFF = the state is read and a parallel shadow run logs what would change; live record unchanged).
  waveEndState: Object.freeze({
    enabled: false,                // the switch: CANDIDATE (level touched, kill not broken) / CONFIRMED fill the wave-end slot
    shadow: true,                  // OFF: run the parallel shadow and publish waveEndStateShadow (no live effect)
  }),

  entry: Object.freeze({
    halfZoneWaitMs: 10 * MIN,      // rule 15 wait (rule 19 skips it)
    farEdgeNoEntryPctOfWidth: 0.15, // rule 16
    // Rule 16b held midline (owner Dec 10 2026 07:26-07:39 AZ, rulebook §10.1 "the other side wins only on a completed
    // 10m close beyond the midline that the next 10m bar holds"): no entry for a side unless the LAST TWO completed 10m
    // closes are both on that side of the midline (a close within heldMidlineTolPts of it counts for that side). Every
    // path, fast flip included. Switch ENGINE3_V7_HELD_MIDLINE_ENTRY_ENABLED (default OFF).
    heldMidlineEntry: false,
    heldMidlineCloses: 2,
    heldMidlineTolPts: 0.5,
    minRoomR: 1.5,                 // rule 17
    // Rule 17 room check MODE (owner Dec 7 2026): CURRENT (default) = room from the current price, blocks < 1.5R (as
    // before) | MIDLINE = reward this zone's midline -> the next zone's midline, risk this zone's midline -> the same
    // Strategy 1 stop, blocks < 1.5R | OFF = rule 17 never blocks (owner 17:35 AZ: "trading zone to zone"). Every mode
    // records both R values (entry.room.roomR, entry.room.midlineToMidline). MIDLINE / OFF: rule 22 "too late" blocks a
    // chase on its own (run >= tooLateR from the call vs the stop). Env: ENGINE3_V7_ROOM_CHECK_MODE (alias
    // ENGINE3_V7_ROOM_MIDLINE_ENABLED=yes -> MIDLINE).
    roomCheckMode: "CURRENT",
    roomTarget: "TARGET_ZONE_MIDLINE", // rule 17 target: next owner zone midline (Engine 26B T2/T3) | TARGET_ZONE_NEAR_EDGE (T1)
    trendDefinition: "ENGINE22_SUBMICRO_GRADE_ONLY", // rule 17 trend (R1): Engine 22 Submicro; agree +1, disagree -1, unknown 0; never blocks
    tooLateR: 1.0,                 // rule 22 (R1: geometry only): run from the call vs the stop, used when the target is unknown
    ema10Period: 10,               // 10m EMA10 travel: CONTEXT ONLY (R1), never an entry check
    entryTimingTimeframe: "10m",   // rule 25
    strategy1StopPctBeyondZoneEdge: 0.0025, // locked Strategy 1 stop (Nov 28, PR #428): R for rules 17 / 22 and scoring
    ownerCaseStopRoundToPts: 5,    // informational only: Case 001 owner stop (one tick beyond the round level past the extreme)
    ownerCaseStopTicksBeyond: 1,
  }),
});

export const ENGINE3_V7_PROVENANCE = Object.freeze({
  version: "PRE_REGISTERED",
  tick: "OWNER_LOCKED",
  "input.maxBars1m": "PRE_REGISTERED",
  "input.maxBars5m": "PRE_REGISTERED",
  "input.maxNewBarsPerCycle": "PRE_REGISTERED",
  "input.initialLookbackBars1m": "PRE_REGISTERED",
  "input.priceMaxAgeMs": "PRE_REGISTERED",
  "input.priceRangeTolerancePoints": "PRE_REGISTERED",
  "input.priceMismatchMaxPoints": "PRE_REGISTERED",
  "location.bandPctOfWidth": "OWNER_LOCKED",
  "location.bandMinPoints": "OWNER_LOCKED",
  "location.wicksCount10m": "OWNER_LOCKED",
  "location.approachLookback10mBars": "PRE_REGISTERED",
  "location.midlineBandPctOfWidth": "PRE_REGISTERED",
  "structure.momentumWindow5mBars": "PRE_REGISTERED",
  "structure.contactWindow5mBars": "PRE_REGISTERED",
  "structure.earlyWindow1mBars": "PRE_REGISTERED",
  "structure.directionalCloseShare": "PRE_REGISTERED",
  "structure.structuralShare": "PRE_REGISTERED",
  "structure.rangeExpansionRatio": "PRE_REGISTERED",
  "structure.rangeContractionRatio": "PRE_REGISTERED",
  "structure.heavyOverlap": "PRE_REGISTERED",
  "structure.lowOverlap": "PRE_REGISTERED",
  "structure.wickRejectionShare": "PRE_REGISTERED",
  "structure.controlMinScore": "PRE_REGISTERED",
  "structure.controlMinAdvantage": "PRE_REGISTERED",
  "structure.controlStrongScore": "PRE_REGISTERED",
  "engine18.maxRecordAgeMs": "PRE_REGISTERED",
  "engine18.conflictRangePctOfWidth": "PRE_REGISTERED",
  "visit.sessionGapMs": "PRE_REGISTERED",
  "visit.minCompleted1mBarsBeforeDirection": "OWNER_LOCKED",
  "visit.exitConfirmBars1m": "PRE_REGISTERED",
  "zoneState.sessionResetChicagoHour": "OWNER_OPEN",
  "zoneState.touchTolPts": "PRE_REGISTERED",
  "zoneState.closeBackMinPts": "PRE_REGISTERED",
  "zoneState.midlineHoldBandPts": "OWNER_LOCKED",
  "zoneState.midlineBiasTimeframe": "OWNER_LOCKED",
  "zoneState.midlineBiasMinTests": "OWNER_LOCKED",
  "zoneState.midlineContestedWindowMs": "PRE_REGISTERED",
  "zoneState.fastArrivalRangeMult": "PRE_REGISTERED",
  "zoneState.highVolumeMult": "PRE_REGISTERED",
  "zoneState.lowVolumeMult": "PRE_REGISTERED",
  "zoneState.maxTestsPerZone": "PRE_REGISTERED",
  "zoneState.defenseConfidenceByTest": "PRE_REGISTERED",
  "zoneState.defenseQualityFromTest": "PRE_REGISTERED",
  "zoneState.defenseWeakeningStep": "PRE_REGISTERED",
  "zoneState.defenseBounceShrinkRatio": "PRE_REGISTERED",
  "zoneState.defenseMinConfidence": "PRE_REGISTERED",
  "zoneState.defensePenetrationTolPts": "PRE_REGISTERED",
  "zoneState.maxZones": "PRE_REGISTERED",
  "evidence.atrPeriod": "PRE_REGISTERED",
  "evidence.midlineHoldTimeframes": "PRE_REGISTERED",
  "evidence.midlineResponseTimeframes": "PRE_REGISTERED",
  "evidence.waveEndNearMidlinePctOfWidth": "OWNER_OPEN",
  "evidence.responseMinBodyToRange": "PRE_REGISTERED",
  "evidence.responseMinCloseLocation": "PRE_REGISTERED",
  "evidence.defenseTimeframes": "OWNER_LOCKED",
  "evidence.defenseMinTests": "OWNER_LOCKED",
  "evidence.defenseMaxAgeMs": "PRE_REGISTERED",
  "evidence.pathAMin5mBars": "PRE_REGISTERED",
  "evidence.pathAMinNetAtr5m": "PRE_REGISTERED",
  "evidence.momentumMinBars": "OWNER_LOCKED",
  "evidence.momentumMinBodyToRange": "PRE_REGISTERED",
  "evidence.momentumMinCloseLocation": "PRE_REGISTERED",
  "evidence.momentumMin5mDisplacementAtr": "PRE_REGISTERED",
  "evidence.momentumMinEfficiency": "PRE_REGISTERED",
  "evidence.pathBMinBeyondMidlinePctOfWidth": "PRE_REGISTERED",
  "evidence.momentumOppositeLockoutMs": "PRE_REGISTERED",
  "evidence.balanceMinBars5m": "PRE_REGISTERED",
  "evidence.balanceMaxPctOfWidth": "PRE_REGISTERED",
  "evidence.balanceBreakMaxAgeBars5m": "PRE_REGISTERED",
  "evidence.exceptional1mEnabled": "OWNER_OPEN",
  "evidence.exceptionalMin1mBars": "OWNER_LOCKED",
  "evidence.exceptionalMinBodyToRange": "PRE_REGISTERED",
  "evidence.exceptionalMinCloseLocation": "PRE_REGISTERED",
  "evidence.exceptionalMinEfficiency": "PRE_REGISTERED",
  "evidence.exceptionalMinNetAtr": "PRE_REGISTERED",
  "evidence.sustainedControlBars1m": "PRE_REGISTERED",
  "evidence.sustainedControlMinShare": "PRE_REGISTERED",
  "evidence.sustainedControlMinEfficiency": "PRE_REGISTERED",
  "evidence.midlineChopCrosses5m": "PRE_REGISTERED",
  "evidence.midlineChopWindow5mBars": "PRE_REGISTERED",
  "evidence.nearMidlineMaxPctOfWidth": "OWNER_OPEN",
  "evidence.edgeMaxDepthPctOfWidth": "PRE_REGISTERED",
  "evidence.edgeMinCloseLocation": "PRE_REGISTERED",
  "evidence.arrivalWindowBars1m": "PRE_REGISTERED",
  "evidence.arrivalMaxAgeMs": "OWNER_LOCKED",
  "evidence.fastArrivalNetAtr": "PRE_REGISTERED",
  "evidence.fastArrivalBarAtr": "PRE_REGISTERED",
  "evidence.fastArrivalMinPctOfWidth": "PRE_REGISTERED",
  "evidence.chopWindowBars1m": "PRE_REGISTERED",
  "evidence.chopMaxNetAtr": "PRE_REGISTERED",
  "evidence.chopMinDirectionChanges": "PRE_REGISTERED",
  "evidence.hugeTwoWayRangeMult": "PRE_REGISTERED",
  "evidence.hugeTwoWayMaxBodyToRange": "PRE_REGISTERED",
  "evidence.reversalMinWickToRange": "PRE_REGISTERED",
  "evidence.reversalRunWindowBars1m": "PRE_REGISTERED",
  "evidence.reversalMinRunPctOfWidth": "PRE_REGISTERED",
  "decision.holdCycles": "OWNER_LOCKED",
  "decision.staleAfterMs": "PRE_REGISTERED",
  "decision.pathPrecedence": "PRE_REGISTERED",
  "decision.conflictAction": "OWNER_OPEN",
  "decision.engine22MayLowerGrade": "OWNER_OPEN",
  "decision.engine22MaxAgeMs": "PRE_REGISTERED",
  "decision.engine22WaveEndMaxAgeMs": "PRE_REGISTERED",
  "decision.engine22CorrectiveWaveEndLabels": "OWNER_LOCKED",
  "decision.ownerWavePointsNoAge": "OWNER_OPEN",
  "decision.shortMidlineMirror": "OWNER_OPEN",
  "decision.watchMinTests": "PRE_REGISTERED",
  "decision.sirenMinTests": "PRE_REGISTERED",
  "decision.sirenSuppressTwoSidedMidline": "OWNER_OPEN",
  "decision.weakeningWindow5mBars": "PRE_REGISTERED",
  "decision.weakeningGradeMinSigns": "PRE_REGISTERED",
  "decision.weakeningHoldEntryMinSigns": "PRE_REGISTERED",
  "fibSiren.turnRatioMin": "OWNER_LOCKED",
  "fibSiren.turnRatioMax": "OWNER_LOCKED",
  "fibSiren.turnExtraRatios": "OWNER_LOCKED",
  "fibSiren.confluenceTolPts": "OWNER_OPEN",
  "fibSiren.approachPctOfWidth": "PRE_REGISTERED",
  "fibSiren.strongMinLevels": "PRE_REGISTERED",
  "fibSiren.mergeLaterTargets": "PRE_REGISTERED",
  "fibSiren.maxAgeMs": "PRE_REGISTERED",
  "r4.episodeLookbackMs": "PRE_REGISTERED",
  "r4.midline10mBreakHeldEnabled": "OWNER_LOCKED",
  "r4.heldBreakFreshLatestPairOnly": "PRE_REGISTERED",
  "r4.sweepMidlineHoldMaxAge10mBars": "PRE_REGISTERED",
  "r4.fibReclaimFailOnCloseInside": "OWNER_OPEN",
  "r4.heldBreakTenMinuteCancelOnly": "OWNER_LOCKED",
  "r4.heldBreakResetsMidlineChop": "OWNER_LOCKED",
  "r4.fibSirenAnchorGuard": "OWNER_LOCKED",
  "r4.fibBandFloorTolPts": "PRE_REGISTERED",
  "r4.fibBandReclaimEnabled": "OWNER_LOCKED",
  "r4.fibReclaimTimeframe": "OWNER_LOCKED",
  "r4.midlineOwnerBeatsEdge": "OWNER_LOCKED",
  "r4.midlineOwnerMinHeldPullbacks": "PRE_REGISTERED",
  "r4.sweepMidlineHoldEnabled": "OWNER_LOCKED",
  "r4.sweepMidlineHoldTimeframes": "PRE_REGISTERED",
  "r4.sweepMidlineHoldCandles": "OWNER_LOCKED",
  "r5.enabled": "OWNER_OPEN",
  "r5.engine18MaxAgeMs": "PRE_REGISTERED",
  "r5.confluenceMinSources": "PRE_REGISTERED",
  "r5.confluenceRequireSubmicroLevel": "OWNER_OPEN",
  "r5.confluenceTolPts": "PRE_REGISTERED",
  "r5.engine18BigSizeClasses": "PRE_REGISTERED",
  "r5.engine18CancelStates": "OWNER_LOCKED",
  "r5.engine18DefenderMustMatch": "OWNER_LOCKED",
  "r5.gradeNeedsPublishTime": "OWNER_LOCKED",
  "r5.engine18Votes": "OWNER_LOCKED",
  "chopNegotiation.enabled": "OWNER_LOCKED",
  "chopNegotiation.minRunCloses10m": "PRE_REGISTERED",
  "chopNegotiation.chopGradeSteps": "OWNER_LOCKED",
  "chopNegotiation.shadow": "PRE_REGISTERED",
  "acceptance.enabled": "OWNER_LOCKED",
  "acceptance.acceptanceBars10m": "PRE_REGISTERED",
  "acceptance.callNeedsPriceInsideZone": "OWNER_LOCKED",
  "go.enabled": "OWNER_LOCKED",
  "go.maxMinutes": "PRE_REGISTERED",
  "go.endAtNextZone": "OWNER_LOCKED",
  "go.sameZoneTolPts": "PRE_REGISTERED",
  "go.endOnFailedSetup": "OWNER_LOCKED",
  "preOpen.enabled": "OWNER_OPEN",
  "preOpen.haltStartChicagoHour": "OWNER_LOCKED",
  "preOpen.reopenChicagoHour": "OWNER_LOCKED",
  "preOpen.buildMinutesAfterHaltStart": "OWNER_LOCKED",
  "preOpen.captureMaxAgeBeforeHaltMs": "PRE_REGISTERED",
  "preOpen.closes10mBars": "PRE_REGISTERED",
  "preOpen.swingLookback5mBars": "PRE_REGISTERED",
  "preOpen.swingLookback10mBars": "PRE_REGISTERED",
  "preOpen.sameZoneTolPts": "PRE_REGISTERED",
  "preOpen.confirmBars1m": "PRE_REGISTERED",
  "preOpen.decisionWindowMs": "PRE_REGISTERED",
  "preOpen.killCheckTimeframes": "PRE_REGISTERED",
  "waveEndState.enabled": "OWNER_OPEN",
  "waveEndState.shadow": "PRE_REGISTERED",
  "entry.halfZoneWaitMs": "OWNER_OPEN",
  "entry.farEdgeNoEntryPctOfWidth": "PRE_REGISTERED",
  "entry.heldMidlineEntry": "OWNER_LOCKED",
  "entry.heldMidlineCloses": "OWNER_LOCKED",
  "entry.heldMidlineTolPts": "PRE_REGISTERED",
  "entry.minRoomR": "OWNER_LOCKED",
  "entry.roomCheckMode": "OWNER_LOCKED",
  "entry.roomTarget": "OWNER_OPEN",
  "entry.trendDefinition": "OWNER_LOCKED",
  "entry.tooLateR": "PRE_REGISTERED",
  "entry.ema10Period": "OWNER_LOCKED",
  "entry.entryTimingTimeframe": "OWNER_LOCKED",
  "entry.strategy1StopPctBeyondZoneEdge": "OWNER_LOCKED",
  "entry.ownerCaseStopRoundToPts": "OWNER_OPEN",
  "entry.ownerCaseStopTicksBeyond": "OWNER_OPEN",
});

export default ENGINE3_V7_CONFIG;
