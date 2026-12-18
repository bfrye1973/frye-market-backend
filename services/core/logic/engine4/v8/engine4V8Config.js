// Engine 4 v8 — settings. Spec: claude.ai Project doc claude/ENGINE4_REBUILD_SPEC.md (v5) +
// measurements #1/#2 (Dec 2). Every value is labelled (see ENGINE4_V8_LABELS).

export const ENGINE4_V8_VERSION = "engine4.v8.participation.v1";

export const ENGINE4_V8_CONFIG = Object.freeze({
  barsRequired: 2,          // two distinct completed 5m bars, never one candle
  minRelVol: 1.0,           // relVol >= 1.0 on both bars (regular session)
  // After hours (owner Dec 18): a bar needs >= 1.3x normal for its time. Half of all bars are above 1.0x by definition;
  // big overnight moves started on ~1.5-2x (Dec 6-18 test). Regular session keeps minRelVol.
  afterHoursMinRelVol: 1.3,
  afterHoursSegments: Object.freeze(["SUNDAY_OPEN", "OVERNIGHT", "PREMARKET", "POST_CLOSE"]),
  // Volume rule for a bar to qualify:
  //  DUAL_20BAR_AND_TOD_FLOOR: >= minRelVol vs the 20-bar median AND >= todFloor vs time of day
  //  TOD_ONLY: >= minRelVol vs time of day (20-bar fallback when no history)
  //  MEDIAN20_ONLY: >= minRelVol vs the 20-bar median
  //  TOD_PRIMARY (owner Dec 6): >= minRelVol vs the SAME TIME on past sessions (Sunday open vs past Sunday opens);
  //    no time-of-day history yet -> vs the prior bars of the same session and segment, never across a break.
  volumeRule: "TOD_PRIMARY",
  // WINDOW (live): TWO_SIDED while both sides qualified in the last twoSidedWindowBars bars.
  // ALTERNATING (owner Dec 3/6 proposal, research): 2 adjacent same-side bars after the other side's last = CONFIRMED.
  twoSidedMode: "ALTERNATING",   // LIVE (owner Dec 8)
  // ONE_BAR_CANCELS (live) | TWO_TO_END (owner Dec 8, research, with ALTERNATING): a confirmation stays until the other
  // side confirms with 2 adjacent bars, volume fades, the visit ends, or confirmHoldMaxMs passes since the last same-side bar.
  confirmHold: "TWO_TO_END",     // LIVE (owner Dec 8)
  confirmHoldMaxMs: 60 * 60 * 1000,
  lightDipCounts: false,    // §10.7 research flag: a light dip into the defended midline that holds counts as bar 1
  midlineBandPct: 0.15,     // midline band = ±15% of the zone width (shared with Engines 3 / 18)
  todMinSundays: 3,         // Sunday-open bars compare with past Sunday opens once 3 exist; weekday slot until then
  segMinBars: 6,            // same-segment fallback needs 6 prior bars in that session + segment
  todFloor: 0.75,
  median20Bars: 20,
  median20MinBars: 10,
  todSessions: 10,          // same 5m slot, last 10 valid sessions
  todMinSessions: 5,
  excludedSessions: ["2026-11-27", "2026-11-28", "2026-12-24", "2026-12-25", "2026-12-31", "2027-01-01"],
  // side of a bar (colour never used)
  clv: 0.2,
  wick: 0.40,
  minRangeAtr: 0.3,
  atrBars: 14,
  defenseRelVol: 1.5,       // vs the 20-bar median
  defenseWick: 0.50,
  // zone contact + named reads (owner ENGINE4_CONTEXT_RULES.md §3–4)
  levelTouchAtr: 0.1,       // a bar "reaches" a level within max(0.25 pt, 0.1 ATR)
  climaxRelVol: 3.0,        // vs the 20-bar median
  climaxMoveAtr: 2.0,       // after a move of >= 2 ATR over the lookback
  climaxLookbackBars: 6,
  namedReadWindowBars: 3,   // NOT_AGAINST / ABSORPTION / TRAP look back this many completed 5m bars
  trapBars: 2,              // a heavy break that closes back inside within this many bars = TRAP
  // verdict
  twoSidedWindowBars: 3,
  fadeRelVol: 1.0,          // owner Dec 8 LIVE: 2 bars below normal (was 0.7) end a confirmation; a dead read no longer blocks
  fadeBars: 2,
  pauseBars: 0,             // non-qualifying bars allowed between bar 1 and bar 2 (0 = next bar only)
  maxBarAgeMs: 10 * 60 * 1000, // newest completed 5m bar must have closed within this
  maxBars5m: 300,
  maxNewBarsPerCycle: 60,
});

export const ENGINE4_V8_LABELS = Object.freeze({
  barsRequired: "OWNER_LOCKED", minRelVol: "OWNER_LOCKED",
  afterHoursMinRelVol: "OWNER (Dec 18: 1.3x after hours)", afterHoursSegments: "OWNER (Dec 18: every part of the day except the regular session)",
  volumeRule: "OWNER (Dec 6: always compare with the same time of day; never quiet hours vs day session)",
  confirmHold: "OWNER (Dec 8: TWO_TO_END live)", confirmHoldMaxMs: "ENGINE3_LEAD (60 min from the last same-side bar, refreshable)",
  twoSidedMode: "OWNER (Dec 8: ALTERNATING live)", lightDipCounts: "RESEARCH (owner rule §10.7)", midlineBandPct: "SHARED (Engine 3 / 18)",
  todMinSundays: "ENGINE4_LEAD_DEFAULT (owner to confirm)", segMinBars: "ENGINE4_LEAD_DEFAULT",
  todFloor: "PRE_REGISTERED (0.70/0.75/0.80 identical on Dec 2 cases)",
  median20Bars: "PRE_REGISTERED", median20MinBars: "PRE_REGISTERED",
  todSessions: "OWNER", todMinSessions: "OWNER", excludedSessions: "PRE_REGISTERED",
  clv: "PRE_REGISTERED", wick: "PRE_REGISTERED", minRangeAtr: "PRE_REGISTERED", atrBars: "PRE_REGISTERED",
  defenseRelVol: "PRE_REGISTERED", defenseWick: "PRE_REGISTERED",
  twoSidedWindowBars: "PRE_REGISTERED", fadeRelVol: "OWNER (Dec 8: 1.0, two bars below normal)", fadeBars: "PRE_REGISTERED",
  pauseBars: "OWNER_OPEN (Engine 3 Lead proposes 1; owner rules §4 lean to pause)",
  levelTouchAtr: "PRE_REGISTERED", climaxRelVol: "PRE_REGISTERED", climaxMoveAtr: "PRE_REGISTERED", climaxLookbackBars: "PRE_REGISTERED",
  namedReadWindowBars: "PRE_REGISTERED", trapBars: "OWNER (rules §4: 1–2 bars)",
  maxBarAgeMs: "PRE_REGISTERED", maxBars5m: "PRE_REGISTERED", maxNewBarsPerCycle: "PRE_REGISTERED",
});
