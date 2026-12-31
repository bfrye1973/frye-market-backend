// Engine 3 — every number in one place. Rules: docs/engines/ENGINE3.md (Brian's page, Dec 30 2026).
// BRIAN = his number. MANAGER = the Manager's guess for Brian's words; it waits for his number. DATA = data safety only.
export const V8_VERSION = "engine3.v9.4";
export const V8_RECORD_SCHEMA = "engine3.v8.record.v1"; // the record's shape and address are unchanged for Engine 6 and the dashboard

export const V8_CONFIG = Object.freeze({
  emaLen10m: 10, //                 rule 3. BRIAN
  goMaxNoFillMin: 60, //            a GO lasts 60 minutes (Dec 18). BRIAN
  afterCloseMidlinePts: 10, //      after a closed trade price comes this close to the midline first (Dec 30 17:59). BRIAN
  indexRuleBlocks: false, //        rule 6 only writes down whether the indexes agree; true = it blocks new trades (Dec 31 07:15). BRIAN
  // back and forth at the midline: what a strong candle out of it is
  strongBreakMinBody: 0.6, //       share of the candle that is body. MANAGER
  strongBreakPctOfZone: 0.15, //    how far past the midline it closes. MANAGER
  // fast 1-hour move
  trendEmaLen: 10, //               BRIAN
  trendRunCloses: 10, //            closes in a row on one side (Dec 21 18:44). BRIAN
  trendMinAvgGapPts: 20, //         "gapping out on the 10 EMA": average distance over the run. MANAGER
  trendMinBars1h: 20, //            1-hour closes needed before the EMA counts. DATA
  maxBarAgeMin: 12, //              the last 10-minute close may be this old. DATA
  activeMoveMaxAgeMin: 45, //       NOT an Engine 3 rule: Engine 6 reads it here for its own Active Move check (engine6V2.js). Never remove alone.
  tick: 0.25,
});
