// services/core/logic/engine26/turnLab/summarize.js
//
// Engine 26 Turn Lab: ES Master color at arrival, session filter, and the
// band x approach tables. Counts are descriptive, not probabilities.

export const BANDS = ["RED", "YELLOW", "GREEN"];
export const APPROACHES = ["FROM_ABOVE", "FROM_BELOW"];
export const MIN_CELL_VISITS = 10;

const AZ_OFFSET_MS = -7 * 60 * 60 * 1000; // Arizona = UTC-7, no DST

/** Owner cut-offs (Dec 12): RED < 50, YELLOW 50 to < 62, GREEN >= 62. */
export function bandFor(master) {
  const m = Number(master);
  if (master === null || master === undefined || master === "" || !Number.isFinite(m)) return null;
  if (m < 50) return "RED";
  if (m < 62) return "YELLOW";
  return "GREEN";
}

/**
 * ES Master at a 10m close (ms). Rows: [{ time (sec, 10m close), master }].
 * Exact close first; else the latest row at or before it within toleranceSec.
 * Never a row after the close (no lookahead).
 */
export function masterAt(rows, closeMs, toleranceSec = 1200) {
  const t = Math.round(closeMs / 1000);
  let best = null;
  for (const r of Array.isArray(rows) ? rows : []) {
    const rt = Number(r?.time);
    if (!Number.isFinite(rt) || rt > t || t - rt > toleranceSec) continue;
    if (!best || rt > Number(best.time)) best = r;
  }
  if (!best || !Number.isFinite(Number(best.master))) return null;
  return { time: Number(best.time), master: Number(best.master), band: bandFor(best.master), exact: Number(best.time) === t };
}

/** Arizona clock for a ms time: { date: 'YYYY-MM-DD', hhmm: 'HH:MM', minuteOfDay, weekday }. */
export function azClock(ms) {
  const d = new Date(ms + AZ_OFFSET_MS);
  const iso = d.toISOString();
  return { date: iso.slice(0, 10), hhmm: iso.slice(11, 16), minuteOfDay: d.getUTCHours() * 60 + d.getUTCMinutes(), weekday: d.getUTCDay() };
}

/** Regular session 06:30-13:00 AZ (bar START time), Mon-Fri. */
export function isRegularSession(startMs) {
  const c = azClock(startMs);
  return c.weekday >= 1 && c.weekday <= 5 && c.minuteOfDay >= 390 && c.minuteOfDay < 780;
}

const median = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : null);

/** One table cell from scored rows ({ score: {outcome, fadeMaxPts}, startMs? }). INCOMPLETE/UNSCORED excluded. days = distinct AZ dates. */
export function cell(rows, minCell = MIN_CELL_VISITS) {
  const done = rows.filter((r) => ["TURNED", "BROKE", "STALLED"].includes(r.score?.outcome));
  const n = done.length;
  const count = (o) => done.filter((r) => r.score.outcome === o).length;
  const turned = count("TURNED");
  const broke = count("BROKE");
  const stalled = count("STALLED");
  const days = new Set(done.filter((r) => Number.isFinite(r.startMs)).map((r) => azClock(r.startMs).date)).size;
  return {
    visits: n,
    days,
    turned,
    broke,
    stalled,
    turnedPct: pct(turned, n),
    brokePct: pct(broke, n),
    stalledPct: pct(stalled, n),
    medianFadePts: median(done.map((r) => r.score.fadeMaxPts)),
    small: n < minCell,
  };
}

/**
 * rows: [{ band, approach, score }] for one horizon.
 * Returns { baseline, byBand, byApproach, byBandApproach: { 'YELLOW|FROM_ABOVE': cell } }.
 */
export function summarize(rows = [], { minCell = MIN_CELL_VISITS } = {}) {
  const usable = rows.filter((r) => BANDS.includes(r.band) && APPROACHES.includes(r.approach));
  const out = { baseline: cell(usable, minCell), byBand: {}, byApproach: {}, byBandApproach: {} };
  for (const b of BANDS) out.byBand[b] = cell(usable.filter((r) => r.band === b), minCell);
  for (const a of APPROACHES) out.byApproach[a] = cell(usable.filter((r) => r.approach === a), minCell);
  for (const b of BANDS)
    for (const a of APPROACHES) out.byBandApproach[`${b}|${a}`] = cell(usable.filter((r) => r.band === b && r.approach === a), minCell);
  return out;
}
