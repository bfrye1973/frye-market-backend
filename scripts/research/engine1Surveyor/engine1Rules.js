// Engine 1 owner-locked rules (Dec 4 2026, owner: "lock these rules in now and change code so you
// don't forget"). ONE frozen source of truth for every locked number. Each value is restated in
// docs/engines/ENGINE1.md, section "Owner-locked rules (Dec 4 2026)"; engine1Rules.test.js fails
// if the doc and this file disagree. Change a value only with the owner, in both places, in one PR.
export const ENGINE1_RULES = Object.freeze({
  // Rule 2 — midline error is Engine 1's main score; target average error (pts). Measured on closed
  // errorTf candles: a defense = a close inside midline +- midlineBandPctOfWidth x width that holds
  // (within holdTolPts of the midline or on the defender's side); fight = median defended close.
  midlineTargetErr: 3,
  // Rule 2 (owner, Dec 5 00:18 AZ) — Engine 1's PRIMARY measure is whole-zone: where defended closed
  // 10m closes and heavy completed 5m turns land anywhere inside the zone, volume-weighted. The band
  // measures below are kept as Engine 3/4-matched evidence.
  wholeZoneMeasure: true,
  errorTf: "10m",
  midlineBandPctOfWidth: 0.15,
  holdTolPts: 0.5,
  // Rule 2 (Engine 4 method) — fightPriceVolW: volume-weighted price of completed volWTf bars with
  // relVol >= minRelVol that turn at or cross the midline; touch = within
  // max(touchMinPts, touchAtrMult x ATR(atrPeriod)) on volWTf bars.
  volWTf: "5m",
  minRelVol: 1,
  touchMinPts: 0.25,
  touchAtrMult: 0.1,
  atrPeriod: 14,
  baselineSessions: 20,  // relVol / ATR baseline = prior 20 sessions of the same timeframe
  turnPivotBars: 1,      // a "turn" = 5m pivot low/high over +-1 bar (separate from a "touch")
  // Rule 3 — nudge: fight on the same side by >= nudgeMinPts on >= nudgeMinVisits separate visits.
  nudgeMinPts: 5,
  nudgeMinVisits: 3,
  // Rule 3 — a midline never changes during a visit: an approved change applies only with price
  // outside the zone + max(approachBufferPctOfWidth x width, approachBufferMinPts).
  applyOnlyOutsideZone: true,
  approachBufferPctOfWidth: 0.15,
  approachBufferMinPts: 2,
  // Rule 4 — confidence tag: CONFIRMED avg error <= confirmedMaxErr over >= nudgeMinVisits visits;
  // UNCERTAIN avg error > uncertainErr or a consistent one-side miss; NEW < nudgeMinVisits visits.
  confirmedMaxErr: 3,
  uncertainErr: 5,
  // Rule 6 — zones are never retired by code (only the owner removes one from his file).
  neverRetire: true,
  // Rule 7 — geometry: width >= minWidth, max maxWidth by default, MAJOR up to majorMaxWidth;
  // edge to edge >= minEdgeGap; tighten -> shift -> merge last.
  minWidth: 35,
  maxWidth: 40,
  majorMaxWidth: 50,
  minEdgeGap: 40,
  // Rule 8 — round numbers: a 100 within roundExtendPts of an edge extends it (if the rules hold,
  // else WATCH line); midline candidates within roundBonusPts of a 100 get a bonus.
  roundExtendPts: 10,
  roundBonusPts: 5,
  // Rule 11 (owner, Dec 5 12:14 AZ) — midline from the LEFT (center of all price action: price most
  // crossed by candle bodies over every older visit, from either side); width from the RIGHT (recent
  // turns), built evenly; midline always dead center; tighten evenly, shift the whole zone <= maxShiftPts.
  midlineDeadCenter: true,
  midlineSource: "bodyCrossAllVisits",
  widthSource: "recentTurns",
  maxShiftPts: 10,
  // Rule 12 (owner, Dec 5 14:41 AZ, PROVISIONAL until re-tested ~Dec 26 2026): a 100-level inside any
  // zone sits >= roundInsidePts inside both edges; widen evenly, else shift whole zone <= roundShiftMaxPts, else flag.
  roundInsidePts: 8,
  roundShiftMaxPts: 5,
  roundRuleProvisional: true,
  // Rule 13 (owner, Dec 5 14:51 AZ): Engine 1 may edit the owner zones file at any time, except while a
  // trade is active (whole file frozen); parser + locked-rule checks before, owner note after.
  zoneFileEditAllowed: true,
  zoneFileFrozenDuringActiveTrade: true,
  noEditZonePriceIsIn: true, // owner Dec 5 14:55 AZ, for now: zone + approach buffer is locked while price is in it
  // Rule 14 (owner, Dec 5 15:19 AZ): Learner auto-adds a lesson when the same miss repeats this many times.
  autoLessonMinRepeats: 3,
  // Rule 15 (owner, Dec 15 2026): never shift owner zones on a contract roll; file = owner's TradingView numbers.
  shiftZonesOnRoll: false,
});
