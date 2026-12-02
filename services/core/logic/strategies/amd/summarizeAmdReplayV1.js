// Strategies S1: AMD cycle replay statistics (research only; descriptive counts, not probabilities).
// Pure functions over detectAmdCyclesV1 output and the same closed bars. No I/O.
import { normalizeBars, BAR_MS } from "./detectAmdCyclesV1.js";

const r2 = v => Math.round(v * 100) / 100;
const median = xs => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (n, d) => (d ? r2((100 * n) / d) : null);
export const TARGET_KEYS = Object.freeze(["OPPOSITE_EDGE", "X1000", "X1272", "X1618"]);

// One row per setup (every confirmed sweep). MFE/MAE: points from the close of the bar that formed the
// FVG (the first moment the full setup was knowable), over the bars after it until the setup ended
// (invalidated / complete / expired) or the data ended. Not an entry; no fills, no costs.
export function setupOutcomes(result, rawBars) {
  const bars = normalizeBars(rawBars, result.asOf ? Date.parse(result.asOf) : null);
  const idxByClose = new Map(bars.map((b, i) => [b.t + BAR_MS, i]));
  return result.setups.map(st => {
    const bear = st.direction === "BEARISH";
    const row = {
      id: st.id, direction: st.direction, session: st.session, state: st.state, endReason: st.endReason,
      sweepUtc: st.sweep.reclaimUtc, sweepExtreme: st.sweep.extreme, rangeHeight: st.range.height,
      zoneTag: st.sweep.confluence?.engine26Zone?.status ?? "UNAVAILABLE",
      fibTag: st.sweep.confluence?.engine22Fib?.status ?? "UNAVAILABLE",
      engine18Tag: st.sweep.confluence?.engine18?.status ?? "UNAVAILABLE",
      contractBasis: st.contract?.basis ?? "UNKNOWN", rollWindow: st.contract?.rollWindow ?? "UNKNOWN",
      fvg: !!st.fvg, retested: !!st.retestUtc, invalidated: st.state === "INVALIDATED",
      targets: {}, mfe: null, mae: null, mfeMaeBars: 0,
    };
    for (const k of TARGET_KEYS) {
      const t = st.targets?.find(x => x.key === k);
      row.targets[k] = t?.hit ? { minutesFromSweep: t.hit.minutesFromSweep, beforeFvg: t.hit.beforeFvg } : null;
    }
    if (st.fvg) {
      const i0 = idxByClose.get(Date.parse(st.fvg.formedUtc));
      // Last bar that closed at or before the end (an expiry can fall inside a data gap).
      const endMs = st.endUtc ? Date.parse(st.endUtc) : Infinity;
      let iEnd = bars.length - 1;
      while (iEnd >= 0 && bars[iEnd].t + BAR_MS > endMs) iEnd--;
      if (Number.isInteger(i0) && Number.isInteger(iEnd)) {
        const ref = st.fvg.closeAtFormation;
        let mfe = 0, mae = 0;
        for (let j = i0 + 1; j <= iEnd; j++) {
          const fav = bear ? ref - bars[j].l : bars[j].h - ref, adv = bear ? bars[j].h - ref : ref - bars[j].l;
          mfe = Math.max(mfe, fav); mae = Math.max(mae, adv);
        }
        row.mfeMaeBars = Math.max(0, iEnd - i0);
        if (row.mfeMaeBars > 0) { row.mfe = r2(mfe); row.mae = r2(mae); }
      }
    }
    return row;
  });
}

// Aggregate one group of outcome rows. Percentages of FVG setups (targets exist only once the FVG forms).
export function aggregate(rows) {
  const withFvg = rows.filter(r => r.fvg);
  const out = {
    sweeps: rows.length, fvgSetups: withFvg.length, fvgRatePct: pct(withFvg.length, rows.length),
    retested: withFvg.filter(r => r.retested).length, retestPct: pct(withFvg.filter(r => r.retested).length, withFvg.length),
    invalidated: withFvg.filter(r => r.invalidated).length,
    targets: {},
    mfeMedian: median(withFvg.map(r => r.mfe)), maeMedian: median(withFvg.map(r => r.mae)),
    smallSample: withFvg.length < 30,
  };
  for (const k of TARGET_KEYS) {
    const hits = withFvg.filter(r => r.targets[k]);
    out.targets[k] = { hits: hits.length, pct: pct(hits.length, withFvg.length), medianMinutesFromSweep: median(hits.map(r => r.targets[k].minutesFromSweep)),
      hitBeforeFvg: hits.filter(r => r.targets[k].beforeFvg).length };
    // Not yet reached when the FVG formed (the only hits the setup could still "predict"):
    const open = withFvg.filter(r => !r.targets[k]?.beforeFvg), later = open.filter(r => r.targets[k]);
    out.targets[k].openAtFvg = open.length; out.targets[k].hitAfterFvg = later.length; out.targets[k].pctAfterFvg = pct(later.length, open.length);
  }
  return out;
}

export function summarizeAmdReplay(result, rawBars) {
  const rows = setupOutcomes(result, rawBars);
  const by = f => {
    const g = {};
    for (const r of rows) (g[f(r)] ||= []).push(r);
    return Object.fromEntries(Object.entries(g).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, aggregate(v)]));
  };
  return {
    schema: "strategies.amdReplaySummary.v1", barsUsed: result.barsUsed, firstBarUtc: result.firstBarUtc, lastClosedBarUtc: result.lastClosedBarUtc,
    config: result.config, ranges: result.ranges.length,
    rangesGapInterrupted: result.ranges.filter(r => r.state === "GAP_INTERRUPTED").length,
    setupsTouchingRollWindow: rows.filter(r => r.rollWindow === "INSIDE_ROLL_WINDOW" || r.rollWindow === "SPANS_ROLL_BOUNDARY").length,
    all: aggregate(rows),
    byDirectionSession: by(r => `${r.direction}/${r.session}`),
    byEndReason: Object.fromEntries(Object.entries(rows.reduce((g, r) => ((g[`${r.state}/${r.endReason}`] = (g[`${r.state}/${r.endReason}`] || 0) + 1), g), {})).sort()),
    byZoneTag: by(r => r.zoneTag), byFibTag: by(r => r.fibTag), byEngine18Tag: by(r => r.engine18Tag),
    rows,
    note: "Descriptive counts from one replay window; not probabilities. smallSample = fewer than 30 FVG setups in the group.",
    researchOnly: true, noPermissionCreated: true,
  };
}
