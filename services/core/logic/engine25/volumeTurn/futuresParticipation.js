// services/core/logic/engine25/volumeTurn/futuresParticipation.js
// Volume Turn add-on (SHADOW): "futures participation" from the 4 index futures
// (ES, NQ, RTY, YM), every finished 10m candle and every clock hour of the CME Globex session.
// Pure functions only. Evidence only: no vote, no trade words. Rules (draft, owner review):
// docs/engines/VOLUME_TURN_ADDON.md "Overnight from index futures (Part B)".
//
// Per instrument and 10m candle: direction = close vs the previous 10m close of the same
// Globex session (contiguous), first candle of the session = close vs open; volume vs its
// own same-time-of-day baseline (Engine 4 Session Clock idea: like with like — 02:10 ET is
// compared with 02:10 ET of earlier sessions only).
// Across the 4: instrumentsUpPct (up / (up + down)), upVolumeSharePct (RVOL-weighted up share)
// and compositeRvol (median RVOL). 1h = clock hours of the session, built from the 10m bars.

import { parseExplicitFuturesContract } from "../../../providers/futuresContractSelection.js";

export const FUTURES_ROOTS = Object.freeze(["ES", "NQ", "RTY", "YM"]);
export const BAR_MS = 600_000;
export const HOUR_MS = 3_600_000;

export const FUTURES_CFG = Object.freeze({
  baselineSessions: 20,
  baselineMinSessions: 5,
  rollGuardShare: 0.5, // a baseline session counts only if its total volume >= 50 % of the latest complete session's
  minInstruments: 3, // a reading needs >= 3 of the 4 with a finished bar (ES always required)
  weightMin: 0.25,
  weightMax: 4.0,
});

// Owner-sequence rule shapes on futures metrics (ownerSequence.js cfg keys).
export const FUTURES_SEQ_CFG = Object.freeze({
  weakenMetrics: ["instrumentsUpPct", "upVolumeSharePct"],
  burstFlipMetrics: ["upVolumeSharePct", "instrumentsUpPct"],
  unusualKey: "compositeRvol",
  burstFloor: 1.0, // compositeRvol 1.0 = normal for this time of day
});

const ET_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23", weekday: "short",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function etParts(ms) {
  const p = {};
  for (const { type, value } of ET_FMT.formatToParts(new Date(ms))) p[type] = value;
  return { day: `${p.year}-${p.month}-${p.day}`, wd: WD[p.weekday], minute: Number(p.hour) * 60 + Number(p.minute) };
}

function addDays(day, n) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/**
 * CME Globex weekly session for ES (Sun 18:00 ET -> Fri 17:00 ET, daily halt 17:00-18:00 ET).
 * { open, tradeDate (ET date the session ends), slotKey "HHMM" ET, startMs }.
 * Exchange holidays are not modelled: a closed holiday shows up as missing bars (STALE),
 * never as "no turn".
 */
export function globexSessionOf(ms) {
  if (!Number.isFinite(ms)) return { open: false, tradeDate: null, slotKey: null };
  const { day, wd, minute } = etParts(ms);
  const hh = String(Math.floor(minute / 60)).padStart(2, "0");
  const mm = String(minute % 60).padStart(2, "0");
  const slotKey = `${hh}${mm}`;
  const evening = minute >= 18 * 60;
  let open;
  if (wd === 6) open = false;
  else if (wd === 0) open = evening;
  else if (wd === 5) open = minute < 17 * 60;
  else open = !(minute >= 17 * 60 && minute < 18 * 60);
  if (!open) return { open: false, tradeDate: null, slotKey };
  const tradeDate = evening ? addDays(day, 1) : day;
  const base = Math.floor(ms / 60_000) * 60_000 - minute * 60_000; // ET midnight of `day`
  const startMs = evening ? base + 18 * 60 * 60_000 : base - 6 * 60 * 60_000; // 18:00 ET the day before
  return { open: true, tradeDate, slotKey, startMs };
}

/** Session label of a moment: SESSION_CLOSED only when ES itself is closed. */
export function esSessionLabel(ms, stockPhase) {
  if (!globexSessionOf(ms).open) return "SESSION_CLOSED";
  return stockPhase || "OVERNIGHT";
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round2 = (x) => (isNum(x) ? Math.round(x * 100) / 100 : null);
function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return null;
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/** Finished, valid 10m bars of one instrument: [{ t (start ms), o, h, l, c, v }]. */
export function cleanFuturesBars(rows, nowMs) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : [])
    .map((b) => ({ t: Number(b?.t), o: Number(b?.o), h: Number(b?.h), l: Number(b?.l), c: Number(b?.c), v: Number(b?.v) }))
    .filter((b) => [b.t, b.o, b.h, b.l, b.c].every(Number.isFinite) && b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c))
    .filter((b) => b.t % BAR_MS === 0 && b.t + BAR_MS <= nowMs && globexSessionOf(b.t).open)
    .filter((b) => (seen.has(b.t) ? false : seen.add(b.t)))
    .sort((a, b) => a.t - b.t);
}

/**
 * Baseline per instrument: { slotKey: median volume } over the last `baselineSessions`
 * complete Globex sessions before `tradeDate` that pass the roll guard (session total
 * volume >= rollGuardShare x the latest complete session's total). After a contract roll
 * the new front month's thin pre-roll sessions drop out; fewer than `baselineMinSessions`
 * sessions -> no baseline for that slot (RVOL null, never 1).
 */
export function buildFuturesBaseline(bars, tradeDate, cfg = FUTURES_CFG) {
  const bySession = new Map();
  for (const b of bars) {
    const s = globexSessionOf(b.t);
    if (!s.open || s.tradeDate >= tradeDate || !isNum(b.v) || b.v < 0) continue;
    if (!bySession.has(s.tradeDate)) bySession.set(s.tradeDate, { total: 0, slots: {} });
    const e = bySession.get(s.tradeDate);
    e.total += b.v;
    e.slots[s.slotKey] = b.v;
  }
  const dates = [...bySession.keys()].sort();
  if (!dates.length) return { slots: {}, sessionsUsed: 0, sessionsDropped: 0 };
  const latestTotal = bySession.get(dates[dates.length - 1]).total;
  const kept = dates.filter((d) => bySession.get(d).total >= cfg.rollGuardShare * latestTotal).slice(-cfg.baselineSessions);
  const slots = {};
  const keys = new Set(kept.flatMap((d) => Object.keys(bySession.get(d).slots)));
  for (const k of keys) {
    const vals = kept.map((d) => bySession.get(d).slots[k]).filter(isNum);
    if (vals.length >= cfg.baselineMinSessions) {
      const m = median(vals);
      if (m > 0) slots[k] = m;
    }
  }
  return { slots, sessionsUsed: kept.length, sessionsDropped: dates.length - kept.length, latestSession: dates[dates.length - 1] };
}

function dirOf(cur, ref) {
  if (!isNum(ref)) return "UNKNOWN";
  return cur > ref ? "UP" : cur < ref ? "DOWN" : "UNCHANGED";
}

function aggregate(items, cfg) {
  const withDir = items.filter((x) => x.dir === "UP" || x.dir === "DOWN");
  const up = withDir.filter((x) => x.dir === "UP").length;
  const down = withDir.length - up;
  const weighted = items.filter((x) => (x.dir === "UP" || x.dir === "DOWN") && isNum(x.rvol));
  const wUp = weighted.filter((x) => x.dir === "UP").reduce((a, x) => a + clamp(x.rvol, cfg.weightMin, cfg.weightMax) * (x.w ?? 1), 0);
  const wAll = weighted.reduce((a, x) => a + clamp(x.rvol, cfg.weightMin, cfg.weightMax) * (x.w ?? 1), 0);
  return { up, down, directional: withDir.length, wUp, wAll, weightedCount: weighted.length };
}

/**
 * One 10m futures participation reading for candle start `candleMs`.
 * barsByRoot: { ES: [...clean bars], NQ, RTY, YM }; baselines: { ES: {slots}, ... };
 * contracts: { ES: "ESH7", ... }.
 */
export function futuresTenMinuteReading({ candleMs, barsByRoot = {}, baselines = {}, contracts = {}, cfg = FUTURES_CFG }) {
  const sess = globexSessionOf(candleMs);
  const instruments = {};
  const items = [];
  // Roll mismatch: an instrument on another contract month than ES keeps its direction but is
  // left out of the RVOL-weighted metrics (its volume vs baseline is distorted by the roll).
  const excluded = new Set(mismatchedRoots(contracts) || []);
  for (const root of FUTURES_ROOTS) {
    const bars = barsByRoot[root] || [];
    const cur = bars.find((b) => b.t === candleMs);
    if (!cur) {
      instruments[root] = { contract: contracts[root] ?? null, state: "NO_CURRENT_CANDLE" };
      continue;
    }
    const firstOfSession = candleMs === sess.startMs;
    const prev = bars.find((b) => b.t === candleMs - BAR_MS);
    const prevSame = prev && globexSessionOf(prev.t).tradeDate === sess.tradeDate ? prev : null;
    const dir = firstOfSession ? dirOf(cur.c, cur.o) : dirOf(cur.c, prevSame?.c);
    const base = baselines[root]?.slots?.[sess.slotKey];
    const rvol = isNum(base) && base > 0 && isNum(cur.v) ? cur.v / base : null;
    instruments[root] = {
      contract: contracts[root] ?? null, state: "OK", dir, refKind: firstOfSession ? "BAR_OPEN" : "PREV_CANDLE",
      volume: isNum(cur.v) ? cur.v : null, rvol: round2(rvol),
      ...(excluded.has(root) ? { excludedFromWeighted: "CONTRACT_MONTH_MISMATCH" } : {}),
    };
    items.push({ root, dir, rvol: excluded.has(root) ? null : rvol });
  }
  const observed = items.length;
  const esOk = instruments.ES?.state === "OK";
  const a = aggregate(items, cfg);
  const rvols = items.map((x) => x.rvol).filter(isNum);
  const status = !esOk || observed < 2 ? "UNAVAILABLE" : observed < cfg.minInstruments ? "THIN" : "OK";
  const metricStatus = {
    instrumentsUpPct: status === "UNAVAILABLE" ? "UNAVAILABLE" : a.directional >= cfg.minInstruments ? "OK" : a.directional ? "THIN" : "NO_EVENTS",
    upVolumeSharePct: status === "UNAVAILABLE" ? "UNAVAILABLE" : a.weightedCount >= cfg.minInstruments ? "OK" : "BASELINE_COVERAGE_LOW",
  };
  const compositeOk = status !== "UNAVAILABLE" && rvols.length >= cfg.minInstruments;
  return {
    candleStartUtc: new Date(candleMs).toISOString().replace(/\.\d{3}Z$/, "Z"),
    candleEndUtc: new Date(candleMs + BAR_MS).toISOString().replace(/\.\d{3}Z$/, "Z"),
    tradeDate: sess.tradeDate,
    slotKeyEt: sess.slotKey,
    status,
    weightedStatus: compositeOk ? "OK" : "BASELINE_COVERAGE_LOW",
    metricStatus,
    observed,
    up: a.up,
    down: a.down,
    instrumentsUpPct: status === "UNAVAILABLE" || !a.directional ? null : round2((100 * a.up) / a.directional),
    upVolumeSharePct: status === "UNAVAILABLE" || !(a.wAll > 0) ? null : round2((100 * a.wUp) / a.wAll),
    compositeRvol: compositeOk ? round2(median(rvols)) : null,
    instruments,
    contractMonthMismatch: contractMismatch(contracts),
    ...(excluded.size ? { lowerConfidence: true, excludedFromWeighted: [...excluded] } : {}),
  };
}

/** Contract month of a symbol: { month, yearDigit } (ESH7, NQH27, MESZ26 ...) or null. */
export function contractMonthOf(symbol) {
  const p = parseExplicitFuturesContract(symbol);
  if (!p) return null;
  return { month: p.monthCode, yearDigit: p.yearCode.slice(-1) };
}

/** Roots (NQ / RTY / YM) on a different contract month than ES (e.g. during a roll); null if ES unknown. */
export function mismatchedRoots(contracts = {}) {
  const es = contractMonthOf(contracts.ES);
  if (!es) return null;
  return FUTURES_ROOTS.slice(1).filter((r) => {
    if (!contracts[r]) return false;
    const m = contractMonthOf(contracts[r]);
    return !m || m.month !== es.month || m.yearDigit !== es.yearDigit;
  });
}

/** True when NQ / RTY / YM are not on the same contract month as ES; null when ES is unknown. */
export function contractMismatch(contracts = {}) {
  const r = mismatchedRoots(contracts);
  return r === null ? null : r.length > 0;
}

/**
 * One 1h reading for the clock hour ending at `hourEndMs` (ET :00), from the 10m bars.
 * Per instrument: hour direction = last close of the hour vs last close of the previous hour
 * (both hours need their final 10m candle; first hour of the session: close vs the hour's open).
 * upVolumeSharePct = RVOL-weighted share of up 10m candles inside the hour, over the 4.
 */
export function futuresHourReading({ hourEndMs, barsByRoot = {}, baselines = {}, contracts = {}, cfg = FUTURES_CFG }) {
  const hourStart = hourEndMs - HOUR_MS;
  const lastCandle = hourEndMs - BAR_MS;
  const sess = globexSessionOf(hourStart);
  const excluded = new Set(mismatchedRoots(contracts) || []);
  const instruments = {};
  const dirItems = [];
  const volItems = [];
  for (const root of FUTURES_ROOTS) {
    const bars = (barsByRoot[root] || []).filter((b) => globexSessionOf(b.t).tradeDate === sess.tradeDate);
    const inHour = bars.filter((b) => b.t >= hourStart && b.t < hourEndMs);
    const last = inHour.find((b) => b.t === lastCandle);
    if (!inHour.length) {
      instruments[root] = { contract: contracts[root] ?? null, state: "NO_CURRENT_CANDLE" };
      continue;
    }
    let dir = "UNKNOWN";
    let refKind = "ENDPOINT_MISSING";
    if (last) {
      if (hourStart <= sess.startMs) {
        dir = dirOf(last.c, inHour[0].o);
        refKind = "BAR_OPEN";
      } else {
        const prevEnd = bars.find((b) => b.t === hourStart - BAR_MS);
        dir = dirOf(last.c, prevEnd?.c);
        refKind = prevEnd ? "PREV_HOUR" : "PREV_HOUR_ENDPOINT_MISSING";
      }
    }
    // 10m candles inside the hour, each with its own direction and RVOL.
    for (const b of inHour) {
      const prev = bars.find((x) => x.t === b.t - BAR_MS);
      const first = b.t === sess.startMs;
      const d = first ? dirOf(b.c, b.o) : dirOf(b.c, prev?.c);
      const base = baselines[root]?.slots?.[globexSessionOf(b.t).slotKey];
      const rvol = isNum(base) && base > 0 && isNum(b.v) ? b.v / base : null;
      volItems.push({ root, dir: d, rvol: excluded.has(root) ? null : rvol });
    }
    instruments[root] = { contract: contracts[root] ?? null, state: last ? "OK" : "ENDPOINT_MISSING", dir, refKind, candles: inHour.length };
    if (last) dirItems.push({ root, dir });
  }
  const withEnd = dirItems.length;
  const esOk = instruments.ES?.state === "OK";
  const status = !esOk || withEnd < 2 ? "UNAVAILABLE" : withEnd < cfg.minInstruments ? "THIN" : "OK";
  const d = aggregate(dirItems, cfg);
  const v = aggregate(volItems, cfg);
  const rootsWeighted = new Set(volItems.filter((x) => isNum(x.rvol) && (x.dir === "UP" || x.dir === "DOWN")).map((x) => x.root));
  return {
    hourStartUtc: new Date(hourStart).toISOString().replace(/\.\d{3}Z$/, "Z"),
    hourEndUtc: new Date(hourEndMs).toISOString().replace(/\.\d{3}Z$/, "Z"),
    candleStartUtc: new Date(lastCandle).toISOString().replace(/\.\d{3}Z$/, "Z"),
    tradeDate: sess.tradeDate,
    durationMinutes: 60,
    partial: false,
    status,
    metricStatus: {
      instrumentsUpPct: status === "UNAVAILABLE" ? "UNAVAILABLE" : d.directional >= cfg.minInstruments ? "OK" : d.directional ? "THIN" : "NO_EVENTS",
      upVolumeSharePct: status === "UNAVAILABLE" ? "UNAVAILABLE" : rootsWeighted.size >= cfg.minInstruments ? "OK" : "BASELINE_COVERAGE_LOW",
    },
    up: d.up,
    down: d.down,
    instrumentsUpPct: status === "UNAVAILABLE" || !d.directional ? null : round2((100 * d.up) / d.directional),
    upVolumeSharePct: status === "UNAVAILABLE" || !(v.wAll > 0) ? null : round2((100 * v.wUp) / v.wAll),
    instruments,
    contractMonthMismatch: contractMismatch(contracts),
    ...(excluded.size ? { lowerConfidence: true, excludedFromWeighted: [...excluded] } : {}),
  };
}

/** Finished 10m candle starts of the current Globex session up to nowMs (newest last). */
export function sessionCandles(nowMs) {
  const last = Math.floor(nowMs / BAR_MS) * BAR_MS - BAR_MS;
  const s = globexSessionOf(last);
  if (!s.open) return { tradeDate: null, candles: [] };
  const out = [];
  for (let t = s.startMs; t <= last; t += BAR_MS) if (globexSessionOf(t).open) out.push(t);
  return { tradeDate: s.tradeDate, candles: out };
}
