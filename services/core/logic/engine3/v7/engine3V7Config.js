// Engine 3 v7 (SHADOW) — the ONE settings file. Spec: docs/engines/ENGINE3_REBUILD_SPEC.md.
// Zone Lab and the Backtester tune these values. Nothing here is read by live
// Engine 3 v5, Engine 4, Engine 6 or Engine 8.
//
// Every leaf value has a label in ENGINE3_V7_PROVENANCE (a test enforces it):
//   OWNER_LOCKED    owner rule (spec §4 / ENGINE3.md §4); change only with the owner
//   PRE_REGISTERED  starting value set before any replay scoring; Zone Lab tunes it
//   OWNER_OPEN      spec §9 open owner decision; the value is the spec's starting value

export const ENGINE3_V7_VERSION = "engine3.v7.shadow.v1";

const MIN = 60 * 1000;

export const ENGINE3_V7_CONFIG = Object.freeze({
  version: ENGINE3_V7_VERSION,
  tick: 0.25,

  input: Object.freeze({
    maxBars1m: 600,
    maxBars5m: 300,
    maxNewBarsPerCycle: 240,
    initialLookbackBars1m: 30,
  }),

  location: Object.freeze({
    bandPctOfWidth: 0.15,          // rule 1, owner §8 15% band
    wicksCount10m: true,           // rule 1, last completed 10m bar wick counts
    midlineBandPctOfWidth: 0.15,   // midline band = midline ± 15% of width
  }),

  engine18: Object.freeze({
    maxRecordAgeMs: 3 * MIN,
    conflictRangePctOfWidth: 0.5,
  }),

  visit: Object.freeze({
    sessionGapMs: 30 * MIN,
    minCompleted1mBarsBeforeDirection: 2, // rule 3: no direction on the first completed bar back
  }),

  zoneState: Object.freeze({
    sessionStartUtcHour: 23,       // CME ES session opens 16:00 AZ = 23:00 UTC; memory resets
    touchTolPts: 0.5,              // a wick within this of a level is a test
    closeBackMinPts: 0.25,         // a defended test closes back by at least one tick
    retestTolPctOfWidth: 0.15,     // rule 5 pullback to the broken edge
    rejectionMaxExcursionMs: 45 * MIN, // rule 6: beyond an edge this long, then back inside
    rejectionMinExcursionPctOfWidth: 0.05,
    fastArrivalRangeMult: 1.5,     // memory "speed": arrival bar range vs session median
    highVolumeMult: 1.5,           // memory "volume": test bar volume vs session median
    lowVolumeMult: 0.7,
    maxTestsPerZone: 120,
    maxZones: 4,
  }),

  evidence: Object.freeze({
    atrPeriod: 14,
    midlineHoldTimeframes: Object.freeze(["10m"]), // rule 7 (owner reads 10m)
    responseMinBodyToRange: 0.5,
    responseMinCloseLocation: 0.6,
    defenseTimeframes: Object.freeze(["5m", "10m"]), // rule 8
    defenseMinTests: 3,                              // rule 8
    defenseMaxAgeMs: 60 * MIN,
    // Path A: normal development on completed in-visit 5m bars (v5 heuristics).
    pathAMin5mBars: 3,
    pathAWindow5mBars: 5,
    pathACloseProgression: 0.67,
    pathAStructureProgression: 0.5,
    pathAMinNetAtr5m: 1.0,
    // Path B: momentum (rule 9) — never one bar, never 1m alone.
    momentumMinBars: 2,
    momentumMaxBarsAfterPivot: 6,
    momentumMinBodyToRange: 0.6,
    momentumMinCloseLocation: 0.7,
    momentumMinNetAtr: 1.25,
    momentumMinEfficiency: 0.6,
    momentumMinDirectionalShare: 0.6,
    momentumMinPreBars: 2,
    momentumNeeds5mBacking: true,
    // Path C edge retest / edge hold.
    edgeMaxDepthPctOfWidth: 0.15,
    edgeMinCloseLocation: 0.6,
    // Rule 21 arrival speed.
    arrivalWindowBars1m: 10,
    fastArrivalNetAtr: 6,
    fastArrivalBarAtr: 3,
    fastArrivalMinPctOfWidth: 0.3,
    // Rule 10 chop.
    chopWindowBars1m: 6,
    chopMaxNetAtr: 0.75,
    chopMinDirectionChanges: 3,
    correctionChopMinDirectionChanges: 2, // rule 13: in a correction chop stays NEUTRAL
    hugeTwoWayRangeMult: 2.5,
    hugeTwoWayMaxBodyToRange: 0.3,
    // Rule 19 violent midline rejection after a fast approach.
    reversalMinWickToRange: 0.4,
  }),

  decision: Object.freeze({
    holdCycles: 2,                 // rule 12
    cancelCloseTimeframe: "5m",    // rule 20
    staleAfterMs: 30 * MIN,
    pathPrecedence: Object.freeze(["C", "B", "A"]),
    conflictAction: "LOWER_GRADE", // rule 14: LOWER_GRADE | WAIT
    engine22MayLowerGrade: true,   // rule 13
    engine22MaxAgeMs: 15 * MIN,
    shortMidlineMirror: true,      // short-side A++ (research flag)
    sweepRearmBelowMidline: false, // sweep re-arm LONG below midline: no
    watchMinTests: 2,              // rule 24
    sirenMinTests: 3,
    sirenWithWaveEndMinTests: 2,
  }),

  entry: Object.freeze({
    halfZoneWaitMs: 10 * MIN,      // rule 15 wait (rule 19 skips it)
    farEdgeNoEntryPctOfWidth: 0.15, // rule 16
    minRoomR: 1.5,                 // rule 17
    capitulationRangeMult: 3,      // rule 17 capitulation spike
    trendDefinition: "OPEN_NOT_ENFORCED", // rule 17 trend: owner-open, reported only
    tooLateR: 1.0,                 // rule 22
    tooLateEma10PctOfWidth: 0.5,   // rule 22
    ema10Period: 10,               // rule 22 (10m EMA10)
    entryTimingTimeframe: "10m",   // rule 25
    stopRoundToPts: 5,             // rule 25 stop: one tick beyond the round level past the extreme
    stopTicksBeyond: 1,
  }),
});

export const ENGINE3_V7_PROVENANCE = Object.freeze({
  version: "PRE_REGISTERED",
  tick: "OWNER_LOCKED",
  "input.maxBars1m": "PRE_REGISTERED",
  "input.maxBars5m": "PRE_REGISTERED",
  "input.maxNewBarsPerCycle": "PRE_REGISTERED",
  "input.initialLookbackBars1m": "PRE_REGISTERED",
  "location.bandPctOfWidth": "OWNER_LOCKED",
  "location.wicksCount10m": "OWNER_LOCKED",
  "location.midlineBandPctOfWidth": "PRE_REGISTERED",
  "engine18.maxRecordAgeMs": "PRE_REGISTERED",
  "engine18.conflictRangePctOfWidth": "PRE_REGISTERED",
  "visit.sessionGapMs": "PRE_REGISTERED",
  "visit.minCompleted1mBarsBeforeDirection": "OWNER_LOCKED",
  "zoneState.sessionStartUtcHour": "PRE_REGISTERED",
  "zoneState.touchTolPts": "PRE_REGISTERED",
  "zoneState.closeBackMinPts": "PRE_REGISTERED",
  "zoneState.retestTolPctOfWidth": "OWNER_OPEN",
  "zoneState.rejectionMaxExcursionMs": "PRE_REGISTERED",
  "zoneState.rejectionMinExcursionPctOfWidth": "PRE_REGISTERED",
  "zoneState.fastArrivalRangeMult": "PRE_REGISTERED",
  "zoneState.highVolumeMult": "PRE_REGISTERED",
  "zoneState.lowVolumeMult": "PRE_REGISTERED",
  "zoneState.maxTestsPerZone": "PRE_REGISTERED",
  "zoneState.maxZones": "PRE_REGISTERED",
  "evidence.atrPeriod": "PRE_REGISTERED",
  "evidence.midlineHoldTimeframes": "PRE_REGISTERED",
  "evidence.responseMinBodyToRange": "PRE_REGISTERED",
  "evidence.responseMinCloseLocation": "PRE_REGISTERED",
  "evidence.defenseTimeframes": "OWNER_LOCKED",
  "evidence.defenseMinTests": "OWNER_LOCKED",
  "evidence.defenseMaxAgeMs": "PRE_REGISTERED",
  "evidence.pathAMin5mBars": "PRE_REGISTERED",
  "evidence.pathAWindow5mBars": "PRE_REGISTERED",
  "evidence.pathACloseProgression": "PRE_REGISTERED",
  "evidence.pathAStructureProgression": "PRE_REGISTERED",
  "evidence.pathAMinNetAtr5m": "PRE_REGISTERED",
  "evidence.momentumMinBars": "OWNER_LOCKED",
  "evidence.momentumMaxBarsAfterPivot": "PRE_REGISTERED",
  "evidence.momentumMinBodyToRange": "PRE_REGISTERED",
  "evidence.momentumMinCloseLocation": "PRE_REGISTERED",
  "evidence.momentumMinNetAtr": "PRE_REGISTERED",
  "evidence.momentumMinEfficiency": "PRE_REGISTERED",
  "evidence.momentumMinDirectionalShare": "PRE_REGISTERED",
  "evidence.momentumMinPreBars": "PRE_REGISTERED",
  "evidence.momentumNeeds5mBacking": "OWNER_OPEN",
  "evidence.edgeMaxDepthPctOfWidth": "PRE_REGISTERED",
  "evidence.edgeMinCloseLocation": "PRE_REGISTERED",
  "evidence.arrivalWindowBars1m": "PRE_REGISTERED",
  "evidence.fastArrivalNetAtr": "PRE_REGISTERED",
  "evidence.fastArrivalBarAtr": "PRE_REGISTERED",
  "evidence.fastArrivalMinPctOfWidth": "PRE_REGISTERED",
  "evidence.chopWindowBars1m": "PRE_REGISTERED",
  "evidence.chopMaxNetAtr": "PRE_REGISTERED",
  "evidence.chopMinDirectionChanges": "PRE_REGISTERED",
  "evidence.correctionChopMinDirectionChanges": "PRE_REGISTERED",
  "evidence.hugeTwoWayRangeMult": "PRE_REGISTERED",
  "evidence.hugeTwoWayMaxBodyToRange": "PRE_REGISTERED",
  "evidence.reversalMinWickToRange": "PRE_REGISTERED",
  "decision.holdCycles": "OWNER_LOCKED",
  "decision.cancelCloseTimeframe": "PRE_REGISTERED",
  "decision.staleAfterMs": "PRE_REGISTERED",
  "decision.pathPrecedence": "PRE_REGISTERED",
  "decision.conflictAction": "OWNER_OPEN",
  "decision.engine22MayLowerGrade": "OWNER_OPEN",
  "decision.engine22MaxAgeMs": "PRE_REGISTERED",
  "decision.shortMidlineMirror": "OWNER_OPEN",
  "decision.sweepRearmBelowMidline": "OWNER_OPEN",
  "decision.watchMinTests": "PRE_REGISTERED",
  "decision.sirenMinTests": "PRE_REGISTERED",
  "decision.sirenWithWaveEndMinTests": "PRE_REGISTERED",
  "entry.halfZoneWaitMs": "OWNER_OPEN",
  "entry.farEdgeNoEntryPctOfWidth": "PRE_REGISTERED",
  "entry.minRoomR": "OWNER_LOCKED",
  "entry.capitulationRangeMult": "PRE_REGISTERED",
  "entry.trendDefinition": "OWNER_OPEN",
  "entry.tooLateR": "PRE_REGISTERED",
  "entry.tooLateEma10PctOfWidth": "PRE_REGISTERED",
  "entry.ema10Period": "OWNER_LOCKED",
  "entry.entryTimingTimeframe": "OWNER_LOCKED",
  "entry.stopRoundToPts": "OWNER_OPEN",
  "entry.stopTicksBeyond": "OWNER_OPEN",
});

export default ENGINE3_V7_CONFIG;
