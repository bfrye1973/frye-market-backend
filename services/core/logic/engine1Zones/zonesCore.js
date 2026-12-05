// Engine 1 Zone Finder chart indicator — pure core (owner request Dec 5 2026 09:44 AZ: "make an indicator in the
// chart section. I can turn these on and off so I can test them").
//
// SHADOW / display only. Runs the Engine 1 Surveyor (scripts/research/engine1Surveyor) on closed ES 1h bars and
// keeps DERIVED LEVELS only (zone edges, midlines, round-number watch lines, air pockets). No raw bars leave the
// server. Never writes the owner zones file or the registry; never feeds a trading engine; no buy/sell wording.
//
// Prices:
//   - The Engine 11 history v2 pages are UNADJUSTED (each bar in its own contract). Roll offsets follow the Engine 11
//     export method: offset = new close - old close on the last bar both contracts traded before the switch.
//     A bar's adjustment = the sum of the offsets of every later roll up to the reference (newest) contract.
//   - CURRENT survey: every bar on the reference contract's prices (the LIVE chart's prices).
//   - REPLAY month (same as PR #609): survey time T = first bar of the first CME session of the month; the survey reads
//     only 1h bars closed by T, shifted to the contract traded at T (a constant shift known at T: no lookahead).
//     Zones are reported in that month's contract prices, with `offsetToCurrent` to draw them on today's contract.
import { surveyAsOf, cmeSession, SURVEYOR_CONFIG } from "../../../../scripts/research/engine1Surveyor/surveyor.core.js";

export const ENGINE1_ZONES_SCHEMA = "engine1.zones.indicator.v1";
export const WINDOW_PTS = 150;
const HOUR = 3600;

/** ESZ2026 -> ESZ6 (the chart / registry basis label). */
export function shortTicker(full) {
  const m = /^ES([HMUZ])(\d{4})$/.exec(String(full));
  return m ? `ES${m[1]}${m[2].slice(-1)}` : String(full);
}

/** Last common bar start (< switchMs) of the old and new contract: offset = new close - old close. */
export function rollOffsetFromBars(oldBars, newBars, switchMs) {
  const newByTime = new Map();
  for (const b of newBars) if (b.timeMs < switchMs) newByTime.set(b.timeMs, b);
  let best = null;
  for (const b of oldBars) {
    if (b.timeMs >= switchMs || !newByTime.has(b.timeMs)) continue;
    if (!best || b.timeMs > best.timeMs) best = b;
  }
  if (!best) return null;
  const n = newByTime.get(best.timeMs);
  return { offset: +(n.close - best.close).toFixed(2), atUtc: new Date(best.timeMs).toISOString() };
}

/**
 * Back-adjust a mixed-contract series to the newest contract.
 * rows: [{ time (s, bar start), open, high, low, close, volume, contract (full id), session? }] ascending.
 * offsets: { [toContract]: number|null } = offset of the roll INTO toContract.
 * Bars whose chain to the reference has an unknown offset are dropped (never mixed unadjusted).
 */
export function adjustSeries(rows, offsets, order) {
  if (!rows.length) return { bars: [], reference: null, dropped: 0, missingRolls: [] };
  const reference = rows[rows.length - 1].contract;
  const idx = new Map(order.map((c, i) => [c, i]));
  const ri = idx.get(reference);
  const adjOf = new Map();
  const missing = new Set();
  for (const c of order) {
    const ci = idx.get(c);
    if (ci > ri) continue;
    let sum = 0, ok = true;
    for (let k = ci + 1; k <= ri; k++) {
      const o = offsets[order[k]];
      if (!Number.isFinite(o)) { ok = false; missing.add(order[k]); break; }
      sum += o;
    }
    adjOf.set(c, ok ? +sum.toFixed(2) : null);
  }
  const bars = [];
  let dropped = 0;
  for (const r of rows) {
    const a = adjOf.get(r.contract);
    if (a === null || a === undefined) { dropped++; continue; }
    bars.push({ time: r.time, open: r.open + a, high: r.high + a, low: r.low + a, close: r.close + a, volume: r.volume, contract: r.contract, session: r.session || cmeSession(r.time), adj: a });
  }
  return { bars, reference, dropped, missingRolls: [...missing] };
}

/** Month -> index of the first bar of the first CME session labelled in that month. */
export function monthStarts(bars) {
  const out = new Map();
  let prev = null;
  for (let i = 0; i < bars.length; i++) {
    const s = bars[i].session;
    if (s === prev) continue;
    prev = s;
    const m = s.slice(0, 7);
    if (!out.has(m)) out.set(m, i);
  }
  return out;
}

const r2 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : +(+x).toFixed(2));

/** Derived levels only (no bars) from one survey result, shifted by `shift` points. */
export function indicatorRecord(survey, { shift = 0, windowOnly = false, windowPts = WINDOW_PTS } = {}) {
  const s = (x) => r2(x === null || x === undefined ? null : x + shift);
  const price = survey.price;
  let props = survey.proposals || [];
  if (windowOnly && Number.isFinite(price)) props = props.filter((p) => p.high >= price - windowPts && p.low <= price + windowPts);
  const zones = props
    .map((p) => {
      const m = p.registryMatch || null;
      return {
        proposalId: p.proposalId || `E1S-${p.type === "TIME" ? "T" : p.type === "DEPARTURE" ? "D" : "R"}-${Math.round(p.mid + shift)}`,
        stableId: p.matchedStableId || null,
        type: p.type,
        tier: p.tier || null,
        low: s(p.low), high: s(p.high), mid: s((p.low + p.high) / 2), surveyorMid: s(p.mid), // rule 11: midline = dead center
        width: r2(p.high - p.low),
        lookLeft: p.recurrenceScore === undefined ? null : r2(p.recurrenceScore),
        lookLeftEpisodes: p.recurrenceEpisodes ?? null,
        lookLeftSpanMonths: p.recurrenceSpanMonths ?? null,
        matchedOwnerZone: m ? { stableId: m.stableId || null, quality: m.quality || null, needsOwnerMatch: !!m.needsOwnerMatch, candidates: (m.candidates || []).map((c) => c.stableId) } : null,
        airPocketAbove: !!p.airPocketAbove, airPocketBelow: !!p.airPocketBelow,
      };
    })
    .sort((a, b) => b.mid - a.mid);
  const lo = Math.min(...zones.map((z) => z.low)), hi = Math.max(...zones.map((z) => z.high));
  const inRange = (a, b) => !zones.length || (b >= lo - windowPts && a <= hi + windowPts);
  const watchLines = (survey.roundNumberLevels || [])
    .filter((l) => l.status === "WATCH" || l.status === "FLAGGED_ROUND_LEVEL")
    .map((l) => ({ price: s(l.level), status: l.status, reason: l.reason || null }))
    .filter((l) => inRange(l.price, l.price));
  const airPockets = (survey.gaps || [])
    .filter((g) => g.label === "AIR_POCKET")
    .map((g) => ({ low: s(g.gapFrom), high: s(g.gapTo), gapVolumeRel: g.gapVolumeRel, borderline: !!g.borderline }))
    .filter((a) => a.high > a.low);
  return { price: s(price), scope: survey.scope ? { low: s(survey.scope.low), high: s(survey.scope.high) } : null, zones, watchLines, airPockets, notes: survey.notes || [] };
}

const withBasis = (bars, basis, shift) => bars.map((b) => ({ time: b.time, open: b.open - shift, high: b.high - shift, low: b.low - shift, close: b.close - shift, volume: b.volume, basis, offsetToCurrent: 0 }));

/** CURRENT survey on reference-contract prices (the LIVE chart's prices). */
export function surveyCurrent(adjBars, { nowSec, basis, registry = null, cfg = SURVEYOR_CONFIG }) {
  const bars = withBasis(adjBars, basis, 0);
  const left = bars.map((b) => ({ ...b, tfSec: HOUR }));
  const r = surveyAsOf({ bars, asOfSec: nowSec, basis, registry, leftBars: left, cfg });
  return { survey: r, record: indicatorRecord(r) };
}

/** REPLAY month survey (PR #609 method), zones in that month's traded contract prices. */
export function surveyMonth(adjBars, starts, month, { cfg = SURVEYOR_CONFIG } = {}) {
  const i0 = starts.get(month);
  if (i0 === undefined || i0 < 1) return null;
  const T = adjBars[i0].time;
  const adj = adjBars[i0 - 1].adj; // contract traded at T = last bar before T
  const traded = shortTicker(adjBars[i0 - 1].contract);
  const prior = adjBars.filter((b) => b.time + HOUR <= T);
  const bars = withBasis(prior, traded, adj);
  const left = bars.map((b) => ({ ...b, tfSec: HOUR }));
  const r = surveyAsOf({ bars, asOfSec: T, basis: traded, leftBars: left, cfg });
  return { T, adj, traded, survey: r, record: indicatorRecord(r, { windowOnly: true }) };
}
