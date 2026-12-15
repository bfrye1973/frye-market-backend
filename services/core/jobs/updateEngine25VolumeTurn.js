// services/core/jobs/updateEngine25VolumeTurn.js
// Volume Turn add-on (SHADOW ONLY). Plan: docs/engines/VOLUME_TURN_ADDON.md.
//
// v2 (2026-12-14): reads the Engine 25 cards v2 readings (10m + 1h) read-only from the
// private data repo (INDEX_CARDS_V2_READ_TOKEN, via cardsV2Switch.readV2RepoPath). If
// v2 cannot be read -> status V2_UNAVAILABLE with the reason; v1 numbers are NEVER used.
// Adds the owner's sequence (1h weakening -> 10m burst) live, same rules as
// scripts/score_engine25_10m_turns.py (port in logic/engine25/volumeTurn/ownerSequence.js).
//
// Runs as an optional (required:false) step of the Engine 25 live refresh.
// Writes ONLY its own files under /var/data/replay/engine25-volume-turn/ (the persistent disk is mounted at /var/data/replay):
//   state.json, turns-YYYY-MM-DD.jsonl (one line per finished 10m reading, once),
//   markers-YYYY-MM-DD.json (chart markers, first-seen time kept).
// Never changes any Engine 25 value. Always exits 0 and is hard-capped in time.
// Evidence only: no vote, no trade words.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  VOLUME_TURN_SCHEMA,
  arizonaParts,
  buildVolumeTurnReading,
  hourRowFromV2,
  mergeSeries,
  tenRowFromV2,
} from "../logic/engine25/volumeTurn/buildVolumeTurn.js";
import { evaluateOwnerSequence } from "../logic/engine25/volumeTurn/ownerSequence.js";
import { tagZonePosition } from "../logic/engine25/volumeTurn/zonePosition.js";
import { readFinishedTenMinuteBars, readIndexFuturesBars, readOwnerZones } from "../logic/engine25/volumeTurn/readInputs.js";
import {
  FUTURES_ROOTS,
  FUTURES_SEQ_CFG,
  buildFuturesBaseline,
  cleanFuturesBars,
  esSessionLabel,
  futuresHourReading,
  futuresTenMinuteReading,
  globexSessionOf,
  sessionCandles,
} from "../logic/engine25/volumeTurn/futuresParticipation.js";
import { readV2Readings } from "../logic/engine25/volumeTurn/readV2Inputs.js";
import { regularSessionState, sessionOpenMs } from "../logic/engine25/cardsV2Switch.js";
import { stockPhaseAt } from "../logic/engine25/volumeTurn/sessions.js";

export const VOLUME_TURN_DIR =
  process.env.ENGINE25_VOLUME_TURN_DIR || "/var/data/replay/engine25-volume-turn";
const HARD_CAP_MS = Number(process.env.ENGINE25_VOLUME_TURN_HARD_CAP_MS || 45000);
const MAX_TURNS = 60;
const BAR_MS = 600_000;
const STALE_10M_MS = 20 * 60_000; // same limit as the live v2 switch (10m)
const CATCH_UP_MS = 20 * 60_000; // keep reading the day's last candles after the close
const EXT_BUDGET_MS = 8_000;
const FUTURES_BUDGET_MS = Number(process.env.ENGINE25_VOLUME_TURN_FUTURES_BUDGET_MS || 12_000); // futures bar read
const FUTURES_START_DEADLINE_MS = 20_000; // in stock phases the futures stream starts only before this // history backfill budget of each extended stream (job cap 45 s)

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const tms = (v) => {
  const t = Date.parse(String(v || ""));
  return Number.isFinite(t) ? t : null;
};

function readState(file) {
  try {
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    return json?.schema === VOLUME_TURN_SCHEMA ? json : null;
  } catch {
    return null;
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

// Rows for the sequence port (scorer shape): t = availability, c = 10m candle start.
function seqTenRow(r) {
  return {
    t: tms(r.availableAtUtc) ?? tms(r.sourceTimestamp),
    c: tms(r.candleStartUtc),
    status: r.status,
    weightedStatus: r.weightedStatus ?? null,
    metricStatus: r.metricStatus || {},
    unusualVolume: r.unusualVolume,
    stocksUpPct: r.stocksUpPct,
    volumeBuyPct: r.volumeBuyPct,
    rvolDirectionalPct: r.rvolDirectionalPct,
  };
}
function seqHourRow(r) {
  return {
    t: tms(r.availableAtUtc) ?? tms(r.sourceTimestamp),
    c: tms(r.candleStartUtc),
    status: r.status,
    metricStatus: r.metricStatus || {},
    durationMinutes: r.durationMinutes,
    partial: r.partial,
    stocksUpPct: r.stocksUpPct,
    volumeBuyPct: r.volumeBuyPct,
    hourStartUtc: r.hourStartUtc,
    hourEndUtc: r.sourceTimestamp,
  };
}
function esRows(bars) {
  return (Array.isArray(bars) ? bars : []).map((b) => ({ t: b.timeMs, h: b.high, l: b.low, c: b.close }));
}

// Keep the statuses the scorer needs on the stored rows (compact readers drop nothing else).
function withStatuses(row, totals) {
  if (!row) return row;
  return { ...row, metricStatus: totals?.metricStatus || {}, weightedStatus: totals?.weightedStatus ?? null };
}

// The sequence needs finished ES 10m bars up to the reading (new-extreme check). Without
// them it is UNKNOWN, never "no weakening" (reviewer #854).
export const ES_BARS_MAX_AGE_MS = 20 * 60_000;
export function sequenceInputsStatus({ reading, esBars, atMs }) {
  if (reading && reading.eligible === false) return { status: "UNAVAILABLE", reason: "V2_READING_NOT_OK" };
  if (!Array.isArray(esBars) || esBars.length === 0) return { status: "UNAVAILABLE", reason: "ES_BARS_MISSING" };
  const finished = esBars.filter((b) => b.t + BAR_MS <= atMs);
  if (!finished.length) return { status: "UNAVAILABLE", reason: "ES_BARS_MISSING" };
  const lastEnd = Math.max(...finished.map((b) => b.t + BAR_MS));
  if (atMs - lastEnd > ES_BARS_MAX_AGE_MS) return { status: "UNAVAILABLE", reason: "ES_BARS_STALE" };
  return { status: "OK", reason: null };
}

function logKeys(file) {
  const keys = new Set();
  try {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line);
        if (j?.sourceTimestamp) keys.add(j.sourceTimestamp);
      } catch {
        // ignore a bad line
      }
    }
  } catch {
    // no log yet
  }
  return keys;
}

/** Markers: keyed once; the first time a marker was seen is kept (point in time). */
export function mergeMarkers(existing = [], incoming = [], seenAtUtc) {
  const byKey = new Map();
  for (const m of existing) if (m?.key) byKey.set(m.key, m);
  for (const m of incoming) {
    if (!m?.key || byKey.has(m.key)) continue;
    byKey.set(m.key, { ...m, firstSeenAtUtc: seenAtUtc });
  }
  return [...byKey.values()].sort(
    (a, b) => String(a.candleStartUtc).localeCompare(String(b.candleStartUtc)) || String(a.type).localeCompare(String(b.type))
  );
}

// v2 status of one stream. REGULAR keeps its original rules; PRE / POST use the same
// rules on their own phase window (WAITING_FIRST_CANDLE until the phase's first candle).
function v2StatusFor({ v2, nowMs, latestTenRow, phase = "REGULAR" }) {
  if (!v2.ok) return { status: "V2_UNAVAILABLE", reason: v2.reason || "V2_ERROR" };
  const latest = v2.latest;
  let open = false;
  let openMs = null;
  if (phase === "REGULAR") {
    open = regularSessionState(nowMs) === "OPEN";
    openMs = open ? sessionOpenMs(nowMs) : null;
  } else {
    const p = stockPhaseAt(nowMs);
    open = p.phase === phase;
    openMs = open ? p.startMs : null;
  }
  if (!latest) {
    // Extended latest file holds another phase (or nothing) yet.
    if (open && nowMs - (openMs + BAR_MS) > STALE_10M_MS) return { status: "V2_UNAVAILABLE", reason: "V2_STALE" };
    return { status: open ? "WAITING_FIRST_CANDLE" : "V2_UNAVAILABLE", reason: open ? null : "V2_NO_READING_FOR_PHASE" };
  }
  const endMs = tms(latest?.candleEndUtc);
  if (latest?.runStatus !== "OK") return { status: "V2_UNAVAILABLE", reason: `V2_STATUS_NOT_OK:${latest?.runStatus ?? "MISSING"}` };
  if (open) {
    if (endMs === null || endMs <= openMs) {
      // No candle of today yet: wait until the first candle + the stale limit.
      if (nowMs - (openMs + BAR_MS) > STALE_10M_MS) return { status: "V2_UNAVAILABLE", reason: "V2_STALE" };
      return { status: "WAITING_FIRST_CANDLE", reason: null };
    }
    if (nowMs - endMs > STALE_10M_MS) return { status: "V2_UNAVAILABLE", reason: "V2_STALE" };
  }
  if (latestTenRow && latestTenRow.eligible === false) {
    return { status: "V2_UNAVAILABLE", reason: `V2_READING_NOT_OK:${latestTenRow.status ?? "UNKNOWN"}` };
  }
  return { status: "OK", reason: null };
}

// File names per stream. REGULAR keeps its original names (unchanged).
export function streamFiles(dir, phase, sessionDate) {
  const tag = phase === "REGULAR" ? "" : `${phase}-`;
  return {
    logFile: path.join(dir, `turns-${tag}${sessionDate}.jsonl`),
    markersFile: path.join(dir, `markers-${tag}${sessionDate}.json`),
  };
}

function streamActive(phase, now) {
  if (phase === "REGULAR") {
    return regularSessionState(now) === "OPEN" || regularSessionState(now - CATCH_UP_MS) === "OPEN";
  }
  return stockPhaseAt(now).phase === phase || stockPhaseAt(now - CATCH_UP_MS).phase === phase;
}

/**
 * One stock-cards stream (REGULAR, PRE or POST) for one run. Same logic for every phase;
 * each phase has its own series, log, markers and sequence (restart at every phase
 * boundary, #805). Returns the stream's state body (without the file write).
 */
async function runStockStream({ phase, prev, now, dir, readV2Fn, readBarsFn, readZonesFn, env, sessionDate, errors, barsCache, budgetMs }) {
  const { logFile, markersFile } = streamFiles(dir, phase, sessionDate);

  // Today's rows only (a new session starts clean).
  const todayOf = (r) => arizonaParts(tms(r.sourceTimestamp)).date === sessionDate;
  const prevTen = (prev.tenMinute || []).filter(todayOf);
  const prevHour = (prev.hourly || []).filter(todayOf);
  const haveCandles = new Set(prevTen.map((r) => r.candleStartUtc));

  let v2;
  try {
    v2 = await readV2Fn({ nowMs: now, haveCandles, sessionDateAz: sessionDate, env, phase, ...(budgetMs ? { budgetMs } : {}) });
  } catch (error) {
    v2 = { ok: false, reason: "V2_ERROR", readings: [], errors: [String(error?.message || error)] };
  }
  errors.push(...(v2.errors || []).map((e) => (phase === "REGULAR" ? e : `${phase}:${e}`)));

  const new10 = [];
  const new1h = [];
  for (const c of v2.ok ? v2.readings : []) {
    if ((c.phase ?? "REGULAR") !== phase) continue; // never mix phases
    const r10 = withStatuses(tenRowFromV2(c), c.tenMinute?.all);
    if (r10) new10.push(r10);
    const r1 = withStatuses(hourRowFromV2(c), c.oneHour?.all);
    if (r1) new1h.push(r1);
  }
  const tenMinute = mergeSeries(prevTen, new10, 80);
  const hourly = mergeSeries(prevHour, new1h, 12);
  const latestTenRow = tenMinute.length ? tenMinute[tenMinute.length - 1] : null;
  const v2Status = v2StatusFor({ v2, nowMs: now, latestTenRow, phase });

  const done = new Set((prev.turns || []).map((t) => t.sourceTimestamp));
  const pending = new10.filter((r) => !done.has(r.sourceTimestamp) && todayOf(r));
  pending.sort((a, b) => tms(a.sourceTimestamp) - tms(b.sourceTimestamp));

  const turns = (prev.turns || []).filter((t) => todayOf(t));
  let barsInfo = prev.bars || null;
  let esForSeq = [];
  let seqNow = prev.ownerSequence || null;

  if (pending.length) {
    // One bar fetch per run that has new finished 10m readings (shared by the streams of a run).
    let bars = { barsBySymbol: {}, sources: {}, errors: [] };
    if (!barsCache.value) {
      try {
        barsCache.value = await readBarsFn({ now });
      } catch (error) {
        barsCache.error = `BARS:${error?.message || error}`;
        barsCache.value = { barsBySymbol: {}, sources: {}, errors: [] };
      }
      if (barsCache.error) errors.push(barsCache.error);
      errors.push(...(barsCache.value.errors || []).map((e) => `BARS:${e}`));
    }
    bars = barsCache.value;
    barsInfo = { sources: bars.sources || {}, fetchedAt: bars.fetchedAt || null };
    esForSeq = esRows(bars.barsBySymbol?.ES);
    const zones = readZonesFn();
    if (zones?.ok === false) errors.push(`ZONES:${zones.error || "UNAVAILABLE"}`);

    // As the scorer: only readings whose v2 run status is OK exist for the sequence.
    const seqTen = tenMinute.filter((r) => r.runStatus === "OK").map(seqTenRow).filter((r) => r.t !== null && r.c !== null);
    const seqHour = hourly.filter((r) => r.runStatus === "OK").map(seqHourRow).filter((r) => r.t !== null && r.c !== null);
    const logged = logKeys(logFile);
    for (const r of pending) {
      const reading = buildVolumeTurnReading({
        tenMinuteSeries: tenMinute,
        hourlySeries: hourly,
        sourceTimestamp: r.sourceTimestamp,
        barsBySymbol: bars.barsBySymbol || {},
        zones,
        tagZone: tagZonePosition,
        now,
        session: phase,
      });
      // Owner sequence as it stood when this reading became available (no lookahead).
      const atMs = Math.max(tms(r.availableAtUtc) ?? tms(r.sourceTimestamp), tms(r.sourceTimestamp));
      let seqStatus = sequenceInputsStatus({ reading: r, esBars: esForSeq, atMs });
      let seq = null;
      if (seqStatus.status === "OK") {
        try {
          seq = evaluateOwnerSequence({ ten: seqTen, hourly: seqHour, es: esForSeq, atMs });
        } catch (error) {
          errors.push(`SEQUENCE_ERROR:${error?.message || error}`);
          seqStatus = { status: "UNAVAILABLE", reason: "SEQUENCE_ERROR" };
        }
      }
      reading.sequenceStatus = { ...seqStatus, asOfCandleUtc: r.candleStartUtc };
      // UNAVAILABLE -> unknown (null), never "no weakening".
      reading.oneHourWeakening = seq ? seq.oneHourWeakening : null;
      reading.tenMinBurst = seq ? seq.tenMinBurst : null;
      reading.sequence = seq ? seq.sequence : null;
      if (seq) reading.sequenceCounts = seq.counts;
      seqNow = seq
        ? { ...seq, markers: undefined, sequenceStatus: reading.sequenceStatus }
        : { oneHourWeakening: null, tenMinBurst: null, sequence: null, sequenceStatus: reading.sequenceStatus };
      reading.candleStartUtc = r.candleStartUtc;
      reading.availableAtUtc = r.availableAtUtc ?? null;
      reading.v2Status = v2Status.status;
      // A reading logged later than its candle is labelled late, never shown as new.
      reading.loggedLate = reading.freshness?.tenMinute === "STALE";
      turns.push(reading);
      // Idempotent log: a candle already in the day's log is never written again.
      if (!logged.has(reading.sourceTimestamp)) {
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(logFile, `${JSON.stringify(reading)}\n`);
        logged.add(reading.sourceTimestamp);
      }
    }

    // Markers as of the latest available reading (only when the sequence could be read).
    try {
      const last = pending[pending.length - 1];
      const atLatest = Math.max(...pending.map((r) => tms(r.availableAtUtc) ?? tms(r.sourceTimestamp)));
      const st = seqNow?.sequenceStatus || { status: "UNAVAILABLE", reason: "SEQUENCE_ERROR" };
      const prevMarkers = readJson(markersFile, { markers: [] }).markers || [];
      let markers = prevMarkers;
      if (st.status === "OK") {
        const seqLatest = evaluateOwnerSequence({ ten: seqTen, hourly: seqHour, es: esForSeq, atMs: atLatest });
        const tagged = seqLatest.markers.map((m) => ({ ...m, session: phase, source: "STOCK_CARDS_V2" }));
        markers = mergeMarkers(prevMarkers, tagged, iso(now));
      }
      writeJsonAtomic(markersFile, {
        schema: "engine25.volumeTurn.markers.v1",
        sessionDate,
        ...(phase === "REGULAR" ? {} : { session: phase, lowerConfidence: true }),
        shadowOnly: true,
        evidenceOnly: true,
        updatedAt: iso(now),
        sequenceStatus: { status: st.status, reason: st.reason ?? null, asOfCandleUtc: last.candleStartUtc },
        markers,
      });
    } catch (error) {
      errors.push(`MARKERS_ERROR:${error?.message || error}`);
    }
  }

  turns.sort((a, b) => tms(a.sourceTimestamp) - tms(b.sourceTimestamp));
  const latest = turns.length ? turns[turns.length - 1] : null;
  const stale = latest ? now - tms(latest.sourceTimestamp) > 15 * 60_000 : true;
  return {
    pending: pending.length,
    v2Status,
    body: {
      v2: {
        status: v2Status.status,
        reason: v2Status.reason,
        latestCandleStartUtc: v2.latest?.candleStartUtc ?? null,
        latestAvailableAtUtc: v2.latest?.availableAtUtc ?? null,
        checkedAt: iso(now),
      },
      tenMinute,
      hourly,
      turns: turns.slice(-MAX_TURNS),
      bars: barsInfo,
      // v2 not OK -> no carried-forward sequence (Sentinel #854); only its last as-of time.
      ownerSequence: v2Status.status === "OK" ? seqNow : null,
      lastOwnerSequenceAsOfCandleUtc: seqNow?.sequenceStatus?.asOfCandleUtc ?? prev.lastOwnerSequenceAsOfCandleUtc ?? null,
      sequenceStatus: v2Status.status === "OK"
        ? seqNow?.sequenceStatus ?? { status: "UNAVAILABLE", reason: "NO_READING_YET", asOfCandleUtc: null }
        : { status: "UNAVAILABLE", reason: v2Status.status, asOfCandleUtc: seqNow?.sequenceStatus?.asOfCandleUtc ?? null },
      status: v2Status.status !== "OK"
        ? {
            read: v2Status.status,
            v2Status: v2Status.status,
            reason: v2Status.reason,
            lastReading: latest
              ? { read: latest.read, sourceTimestamp: latest.sourceTimestamp, freshness: stale ? "STALE" : "FRESH" }
              : null,
          }
        : latest
          ? {
              read: latest.read,
              strength: latest.strength,
              v2Status: "OK",
              sourceTimestamp: latest.sourceTimestamp,
              candleStartUtc: latest.candleStartUtc ?? null,
              ageMs: Math.max(0, now - tms(latest.sourceTimestamp)),
              freshness: stale ? "STALE" : "FRESH",
              sequenceStatus: latest.sequenceStatus ?? { status: "UNAVAILABLE", reason: "SEQUENCE_ERROR" },
              oneHourWeakening: latest.oneHourWeakening ?? null,
              tenMinBurst: latest.tenMinBurst ?? null,
              sequence: latest.sequence ?? null,
            }
          : { read: "NONE", v2Status: "OK", freshness: "UNAVAILABLE" },
    },
  };
}

/** Session label of the moment: OVERNIGHT | PRE | REGULAR | POST, SESSION_CLOSED only when ES is closed. */
export function sessionLabelAt(now) {
  return esSessionLabel(now, stockPhaseAt(now).phase);
}
/** Primary source of a session (stock cards in stock phases, index futures overnight). */
export function primarySourceOf(session) {
  if (session === "OVERNIGHT") return "INDEX_FUTURES";
  if (session === "SESSION_CLOSED") return null;
  return "STOCK_CARDS_V2";
}

// ---------------------------------------------------------------------------- INDEX_FUTURES
const FUTURES_SETTLE_MS = 2 * 60_000; // a candle is read >= 2 min after it ends (provider lag)
const FUTURES_RETRY_MS = 15 * 60_000; // a THIN / UNAVAILABLE candle is re-read until 15 min after its end
const FUTURES_BASELINE_DAYS = 40; // calendar days fetched once per session for the baseline
const FUTURES_MAX_10M = 160; // one Globex session = 138 candles
const FUTURES_MAX_1H = 24;

function futuresSeqTen(r) {
  return {
    t: tms(r.availableAtUtc), c: tms(r.candleStartUtc), status: r.status, weightedStatus: r.weightedStatus,
    metricStatus: r.metricStatus || {}, compositeRvol: r.compositeRvol,
    instrumentsUpPct: r.instrumentsUpPct, upVolumeSharePct: r.upVolumeSharePct,
  };
}
function futuresSeqHour(r) {
  return {
    t: tms(r.availableAtUtc), c: tms(r.candleStartUtc), status: r.status, metricStatus: r.metricStatus || {},
    durationMinutes: r.durationMinutes, partial: r.partial, instrumentsUpPct: r.instrumentsUpPct,
    upVolumeSharePct: r.upVolumeSharePct, hourStartUtc: r.hourStartUtc, hourEndUtc: r.hourEndUtc,
  };
}
// Futures row -> the add-on's read rows (same keys as the stock read; see buildVolumeTurnReading).
function futuresReadRow(r, timeframe) {
  const ok = r.status === "OK" && r.metricStatus?.instrumentsUpPct === "OK" && r.metricStatus?.upVolumeSharePct === "OK";
  return {
    timeframe,
    session: r.session,
    sourceTimestamp: timeframe === "10m" ? r.candleEndUtc : r.hourEndUtc,
    candleStartUtc: r.candleStartUtc,
    hourStartUtc: r.hourStartUtc ?? null,
    availableAtUtc: r.availableAtUtc,
    runStatus: "OK",
    status: r.status,
    eligible: ok && r.upVolumeSharePct !== null && r.instrumentsUpPct !== null,
    volumeBuyPct: r.upVolumeSharePct,
    stocksUpPct: r.instrumentsUpPct,
    unusualVolume: r.compositeRvol ?? null,
    partial: false,
  };
}

// Session + source on every futures marker; loggedLate when the marker's reading was first
// computed > 15 min after its candle ended (e.g. backfill on a session's first run).
function markerSessionTag(m, source) {
  const c = tms(m.candleStartUtc);
  const late = tms(m.availableAtUtc) - tms(m.candleEndUtc) > FUTURES_RETRY_MS;
  return { ...m, source, session: esSessionLabel(c, stockPhaseAt(c).phase), loggedLate: late };
}

/**
 * INDEX_FUTURES stream: futures participation 10m + 1h, the #802 read and the owner
 * sequence (futures metric names), point in time. Runs in every Globex hour; restarts at
 * each Globex session (trade date). Returns the stream body or null when ES is closed.
 */
async function runFuturesStream({ prev, now, dir, readFuturesFn, errors, budgetMs = FUTURES_BUDGET_MS }) {
  const { tradeDate, candles } = sessionCandles(now);
  if (!tradeDate) return null;
  const sameSession = prev && prev.tradeDate === tradeDate ? prev : { tenMinute: [], hourly: [], turns: [] };
  const baseFile = path.join(dir, `futures-baseline-${tradeDate}.json`);
  let baseline = readJson(baseFile, null);

  // Bars: a 40-day fetch when the session's baseline is missing (also serves this run), else 3 days.
  let res;
  let readFailure = null;
  let timer;
  try {
    // Bounded: a slow provider never holds the run (the REGULAR state is already written).
    res = await Promise.race([
      readFuturesFn({ now, days: baseline ? 3 : FUTURES_BASELINE_DAYS }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ byRoot: {}, errors: ["FUTURES_READ_TIMEOUT"], timedOut: true }), budgetMs);
      }),
    ]);
  } catch (error) {
    res = { byRoot: {}, errors: [`FUTURES_READ:${error?.message || error}`] };
  } finally {
    clearTimeout(timer);
  }
  if (res?.timedOut) readFailure = "FUTURES_READ_TIMEOUT";
  errors.push(...(res.errors || []));
  const contracts = {};
  const barsByRoot = {};
  for (const root of FUTURES_ROOTS) {
    const r = res.byRoot?.[root];
    if (!r) continue;
    contracts[root] = r.contract;
    barsByRoot[root] = cleanFuturesBars(r.bars, now);
  }
  // A baseline built on other contracts (roll) is rebuilt.
  const sameContracts = baseline && FUTURES_ROOTS.every((k) => !contracts[k] || baseline.contracts?.[k] === contracts[k]);
  if (!baseline || !sameContracts) {
    if (res.days >= FUTURES_BASELINE_DAYS || !baseline) {
      baseline = { schema: "engine25.volumeTurn.futuresBaseline.v1", tradeDate, builtAtUtc: iso(now), contracts, roots: {} };
      for (const root of FUTURES_ROOTS) {
        if (barsByRoot[root]?.length) baseline.roots[root] = buildFuturesBaseline(barsByRoot[root], tradeDate);
      }
      if (Object.keys(baseline.roots).length) writeJsonAtomic(baseFile, baseline);
    } else {
      // Contracts changed mid-session: no baseline until the next run's long fetch.
      try { fs.unlinkSync(baseFile); } catch { /* ignore */ }
      baseline = { contracts, roots: {}, status: "CONTRACT_CHANGED" };
    }
  }
  const baselines = baseline?.roots || {};
  const baselineInfo = Object.fromEntries(
    FUTURES_ROOTS.map((k) => [k, baselines[k] ? { sessionsUsed: baselines[k].sessionsUsed, sessionsDropped: baselines[k].sessionsDropped, slots: Object.keys(baselines[k].slots || {}).length } : null])
  );

  const have10 = new Map((sameSession.tenMinute || []).map((r) => [r.candleStartUtc, r]));
  const have1h = new Map((sameSession.hourly || []).map((r) => [r.hourEndUtc, r]));
  const added10 = [];
  const added1h = [];
  const finalOrRetry = (row, endMs) => row.status === "OK" || now - endMs > FUTURES_RETRY_MS;
  for (const c of candles) {
    const endMs = c + BAR_MS;
    if (endMs + FUTURES_SETTLE_MS > now) continue;
    const key = iso(c);
    if (have10.has(key)) continue;
    const row = futuresTenMinuteReading({ candleMs: c, barsByRoot, baselines, contracts });
    if (!finalOrRetry(row, endMs)) continue; // not stored yet: re-read next run
    const stored = { ...row, session: esSessionLabel(c, stockPhaseAt(c).phase), source: "INDEX_FUTURES", availableAtUtc: iso(now),
      firstComputedLate: now - endMs > FUTURES_RETRY_MS, loggedLate: now - endMs > FUTURES_RETRY_MS,
      ...(row.contractMonthMismatch ? { lowerConfidence: true } : {}) };
    have10.set(key, stored);
    added10.push(stored);
    // Clock hour ending with this candle (whole hour inside this Globex session).
    if ((endMs / 60_000) % 60 === 0) {
      const hourStart = endMs - 3_600_000;
      if (globexSessionOf(hourStart).tradeDate === tradeDate && !have1h.has(iso(endMs))) {
        const h = futuresHourReading({ hourEndMs: endMs, barsByRoot, baselines, contracts });
        const hs = { ...h, session: esSessionLabel(c, stockPhaseAt(c).phase), source: "INDEX_FUTURES", availableAtUtc: iso(now),
          loggedLate: now - endMs > FUTURES_RETRY_MS, ...(h.contractMonthMismatch ? { lowerConfidence: true } : {}) };
        have1h.set(iso(endMs), hs);
        added1h.push(hs);
      }
    }
  }
  const tenMinute = [...have10.values()].sort((a, b) => tms(a.candleStartUtc) - tms(b.candleStartUtc)).slice(-FUTURES_MAX_10M);
  const hourly = [...have1h.values()].sort((a, b) => tms(a.hourEndUtc) - tms(b.hourEndUtc)).slice(-FUTURES_MAX_1H);

  // Reads + owner sequence for each newly stored candle, at its availability time.
  const esForSeq = (barsByRoot.ES || []).map((b) => ({ t: b.t, h: b.h, l: b.l, c: b.c }));
  const seqTen = tenMinute.map(futuresSeqTen).filter((r) => r.t !== null && r.c !== null);
  const seqHour = hourly.map(futuresSeqHour).filter((r) => r.t !== null && r.c !== null);
  const readTen = tenMinute.map((r) => futuresReadRow(r, "10m"));
  const readHour = hourly.map((r) => futuresReadRow(r, "1h"));
  const barsForRead = Object.fromEntries(
    Object.entries(barsByRoot).map(([k, bars]) => [k, bars.map((b) => ({ timeMs: b.t, open: b.o, high: b.h, low: b.l, close: b.c }))])
  );
  const logFile = path.join(dir, `turns-FUTURES-${tradeDate}.jsonl`);
  const markersFile = path.join(dir, `markers-FUTURES-${tradeDate}.json`);
  const logged = logKeys(logFile);
  const turns = [...(sameSession.turns || [])];
  let seqNow = sameSession.ownerSequence || null;
  for (const r of added10) {
    const reading = buildVolumeTurnReading({
      tenMinuteSeries: readTen, hourlySeries: readHour, sourceTimestamp: r.candleEndUtc,
      barsBySymbol: barsForRead, now, session: r.session, source: "INDEX_FUTURES",
    });
    if (r.contractMonthMismatch) {
      reading.lowerConfidence = true;
      reading.reasonCodes = [...(reading.reasonCodes || []), "CONTRACT_MONTH_MISMATCH"];
    }
    reading.numbers = { ...(reading.numbers || {}), futures: r, metricKeys: { volumeBuyPct: "upVolumeSharePct", stocksUpPct: "instrumentsUpPct", unusualVolume: "compositeRvol" } };
    const atMs = tms(r.availableAtUtc);
    let seqStatus = r.status !== "OK"
      ? { status: "UNAVAILABLE", reason: `FUTURES_READING_${r.status}` }
      : sequenceInputsStatus({ esBars: esForSeq, atMs });
    let seq = null;
    if (seqStatus.status === "OK") {
      try {
        seq = evaluateOwnerSequence({ ten: seqTen, hourly: seqHour, es: esForSeq, atMs, cfg: FUTURES_SEQ_CFG });
      } catch (error) {
        errors.push(`FUTURES_SEQUENCE_ERROR:${error?.message || error}`);
        seqStatus = { status: "UNAVAILABLE", reason: "SEQUENCE_ERROR" };
      }
    }
    reading.sequenceStatus = { ...seqStatus, asOfCandleUtc: r.candleStartUtc };
    reading.oneHourWeakening = seq ? seq.oneHourWeakening : null;
    reading.tenMinBurst = seq ? seq.tenMinBurst : null;
    reading.sequence = seq ? seq.sequence : null;
    if (seq) reading.sequenceCounts = seq.counts;
    seqNow = seq
      ? { ...seq, markers: undefined, sequenceStatus: reading.sequenceStatus }
      : { oneHourWeakening: null, tenMinBurst: null, sequence: null, sequenceStatus: reading.sequenceStatus };
    reading.candleStartUtc = r.candleStartUtc;
    reading.availableAtUtc = r.availableAtUtc;
    reading.loggedLate = Boolean(r.firstComputedLate);
    turns.push(reading);
    if (!logged.has(reading.sourceTimestamp)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(logFile, `${JSON.stringify(reading)}\n`);
      logged.add(reading.sourceTimestamp);
    }
  }
  if (added10.length) {
    try {
      const st = seqNow?.sequenceStatus || { status: "UNAVAILABLE", reason: "SEQUENCE_ERROR" };
      const prevMarkers = readJson(markersFile, { markers: [] }).markers || [];
      let markers = prevMarkers;
      if (st.status === "OK") {
        const atLatest = Math.max(...added10.map((r) => tms(r.availableAtUtc)));
        const seqLatest = evaluateOwnerSequence({ ten: seqTen, hourly: seqHour, es: esForSeq, atMs: atLatest, cfg: FUTURES_SEQ_CFG });
        markers = mergeMarkers(prevMarkers, seqLatest.markers.map((m) => markerSessionTag(m, "INDEX_FUTURES")), iso(now));
      }
      writeJsonAtomic(markersFile, {
        schema: "engine25.volumeTurn.markers.v1", tradeDate, source: "INDEX_FUTURES", shadowOnly: true, evidenceOnly: true,
        updatedAt: iso(now),
        sequenceStatus: { status: st.status, reason: st.reason ?? null, asOfCandleUtc: added10[added10.length - 1].candleStartUtc },
        markers,
      });
    } catch (error) {
      errors.push(`FUTURES_MARKERS_ERROR:${error?.message || error}`);
    }
  }

  turns.sort((a, b) => tms(a.sourceTimestamp) - tms(b.sourceTimestamp));
  const latest = turns.length ? turns[turns.length - 1] : null;
  const lastEnd = tenMinute.length ? tms(tenMinute[tenMinute.length - 1].candleEndUtc) : null;
  const esOpen = globexSessionOf(now).open;
  // Freshness: during the Globex session the newest stored candle must be <= 20 min old.
  let status;
  if (!Object.keys(barsByRoot).length || !barsByRoot.ES?.length) status = { read: "FUTURES_UNAVAILABLE", reason: readFailure || "ES_BARS_MISSING" };
  else if (esOpen && (lastEnd === null || now - lastEnd > STALE_10M_MS) && now - (candles[0] ?? now) > STALE_10M_MS) status = { read: "FUTURES_UNAVAILABLE", reason: "FUTURES_STALE" };
  else if (!latest) status = { read: "WAITING_FIRST_CANDLE" };
  else {
    const stale = now - tms(latest.sourceTimestamp) > STALE_10M_MS;
    status = {
      read: latest.read, strength: latest.strength, sourceTimestamp: latest.sourceTimestamp, candleStartUtc: latest.candleStartUtc,
      ...(latest.read === "UNKNOWN" ? { reason: (latest.reasonCodes || [])[0] || "FUTURES_READING_NOT_OK" } : {}),
      ...(latest.lowerConfidence ? { lowerConfidence: true } : {}),
      session: latest.session, freshness: stale ? "STALE" : "FRESH", ageMs: Math.max(0, now - tms(latest.sourceTimestamp)),
      sequenceStatus: latest.sequenceStatus, oneHourWeakening: latest.oneHourWeakening ?? null,
      tenMinBurst: latest.tenMinBurst ?? null, sequence: latest.sequence ?? null,
    };
  }
  const usable = status.read !== "FUTURES_UNAVAILABLE";
  return {
    source: "INDEX_FUTURES",
    session: sessionLabelAt(now),
    tradeDate,
    updatedAt: iso(now),
    contracts,
    contractMonthMismatch: tenMinute.length ? tenMinute[tenMinute.length - 1].contractMonthMismatch : null,
    baseline: { builtAtUtc: baseline?.builtAtUtc ?? null, status: baseline?.status ?? (Object.keys(baselines).length ? "OK" : "MISSING"), roots: baselineInfo },
    tenMinute,
    hourly,
    turns: turns.slice(-MAX_TURNS),
    ownerSequence: usable ? seqNow : null,
    lowerConfidence: Boolean(tenMinute.length && tenMinute[tenMinute.length - 1].contractMonthMismatch),
    sequenceStatus: usable
      ? seqNow?.sequenceStatus ?? { status: "UNAVAILABLE", reason: "NO_READING_YET", asOfCandleUtc: null }
      : { status: "UNAVAILABLE", reason: status.reason, asOfCandleUtc: seqNow?.sequenceStatus?.asOfCandleUtc ?? null },
    status,
    newReadings: added10.length,
  };
}

// Pure-ish core, all IO injected (tested with synthetic fixtures).
// extendedEnabled: also run the PRE / POST streams (default false here; the CLI turns it on
// unless ENGINE25_VOLUME_TURN_EXTENDED_ENABLED=0).
export async function runVolumeTurn({
  now = Date.now(),
  dir = VOLUME_TURN_DIR,
  readV2Fn = readV2Readings,
  readBarsFn = readFinishedTenMinuteBars,
  readZonesFn = readOwnerZones,
  env,
  extendedEnabled = false,
  futuresEnabled = false,
  readFuturesFn = readIndexFuturesBars,
  futuresBudgetMs = FUTURES_BUDGET_MS,
  clock = () => Date.now(),
} = {}) {
  const stateFile = path.join(dir, "state.json");
  const prevRaw = readState(stateFile) || { schema: VOLUME_TURN_SCHEMA, tenMinute: [], hourly: [], turns: [] };
  const errors = [];
  const sessionDate = arizonaParts(now).date;
  // A new session never carries yesterday's sequence.
  const prev = prevRaw.sessionDate && prevRaw.sessionDate !== sessionDate
    ? { ...prevRaw, ownerSequence: null, sequenceStatus: null }
    : prevRaw;
  const barsCache = { value: null, error: null };
  const common = { now, dir, readV2Fn, readBarsFn, readZonesFn, env, sessionDate, errors, barsCache };
  const startedAt = clock();
  const session = sessionLabelAt(now);
  const top = { session, source: primarySourceOf(session), inputs: "engine25-cards-v2" };

  // 1) REGULAR first (unchanged logic); its state is WRITTEN before any other stream runs, so a
  //    slow extended / futures read (or the job's hard cap) can never drop the regular reading.
  //    Top-level tenMinute / hourly / turns / ownerSequence / status are the REGULAR stream only.
  const regularActive = streamActive("REGULAR", now);
  const keep = {
    ...(prev.phases && typeof prev.phases === "object" ? { phases: { ...prev.phases } } : {}),
    ...(prev.futures && typeof prev.futures === "object" ? { futures: prev.futures } : {}),
  };
  let state;
  let regResult = null;
  if (regularActive) {
    regResult = await runStockStream({ ...common, phase: "REGULAR", prev });
    state = {
      schema: VOLUME_TURN_SCHEMA,
      shadowOnly: true,
      evidenceOnly: true,
      noVote: true,
      sessionDate,
      updatedAt: iso(now),
      ...regResult.body,
      ...top,
      regularPhase: "OPEN",
      ...keep,
      errors,
    };
  } else {
    state = {
      ...prev,
      schema: VOLUME_TURN_SCHEMA,
      updatedAt: iso(now),
      ...top,
      // The REGULAR block keeps read SESSION_CLOSED (frontends #324 / #329 read it as closed /
      // unknown). `regularPhase` says it is the stock phase that is closed; `session` says
      // whether ES itself is closed (SESSION_CLOSED only then).
      regularPhase: "PHASE_CLOSED",
      ...keep,
      errors,
      status: { ...(prev.status || {}), read: "SESSION_CLOSED", v2Status: "SESSION_CLOSED", phaseState: "PHASE_CLOSED", at: iso(now) },
    };
  }
  writeJsonAtomic(stateFile, state);

  // 2) Extended streams (PRE / POST): own series, files, sequence; each writes its own section.
  let extNew = 0;
  if (extendedEnabled) {
    const phases = state.phases ? { ...state.phases } : {};
    for (const phase of ["PRE", "POST"]) {
      const prevStream = phases[phase] && phases[phase].sessionDate === sessionDate
        ? phases[phase]
        : { tenMinute: [], hourly: [], turns: [] };
      if (!streamActive(phase, now)) {
        if (phases[phase]) phases[phase] = { ...phases[phase], active: false };
        continue;
      }
      try {
        const r = await runStockStream({ ...common, phase, prev: prevStream, budgetMs: EXT_BUDGET_MS });
        extNew += r.pending;
        phases[phase] = {
          session: phase,
          source: "STOCK_CARDS_V2",
          lowerConfidence: true,
          active: true,
          sessionDate,
          updatedAt: iso(now),
          ...r.body,
        };
      } catch (error) {
        errors.push(`${phase}:STREAM_ERROR:${error?.message || error}`);
      }
      state = { ...state, phases: { ...phases }, errors };
      writeJsonAtomic(stateFile, state);
    }
    if (!state.phases) {
      state = { ...state, phases };
      writeJsonAtomic(stateFile, state);
    }
  }

  // 3) INDEX_FUTURES stream: always when it is the session's source (OVERNIGHT) or ES is in the
  //    catch-up after the halt; in stock phases only when the run still has time
  //    (elapsed < FUTURES_START_DEADLINE_MS). Its bar read is bounded (futuresBudgetMs).
  let futNew = 0;
  if (futuresEnabled) {
    let futures = state.futures;
    const esActive = globexSessionOf(now).open || globexSessionOf(now - CATCH_UP_MS).open;
    const needed = session === "OVERNIGHT" || !globexSessionOf(now).open;
    const fits = clock() - startedAt < FUTURES_START_DEADLINE_MS;
    if (esActive && (needed || fits)) {
      try {
        const f = await runFuturesStream({ prev: futures, now, dir, readFuturesFn, errors, budgetMs: futuresBudgetMs });
        if (f) {
          futNew = f.newReadings;
          delete f.newReadings;
          futures = f;
        }
      } catch (error) {
        errors.push(`FUTURES:STREAM_ERROR:${error?.message || error}`);
      }
    } else if (!esActive && futures) {
      futures = { ...futures, session: "SESSION_CLOSED", updatedAt: iso(now), ownerSequence: null,
        status: { read: "SESSION_CLOSED", reason: "ES_CLOSED" } };
    } else if (esActive) {
      errors.push("FUTURES:SKIPPED_NO_TIME"); // stays as last written; the route ages it (STALE)
    }
    state = { ...state, ...(futures ? { futures } : {}), errors };
    writeJsonAtomic(stateFile, state);
  }

  if (!regularActive) {
    return { ok: true, sessionClosed: true, newReadings: 0, extendedNewReadings: extNew, futuresNewReadings: futNew, errors };
  }
  return { ok: true, newReadings: regResult.pending, extendedNewReadings: extNew, futuresNewReadings: futNew, v2Status: regResult.v2Status.status, errors };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const guard = setTimeout(() => {
    console.warn(`[Engine25VolumeTurn] hard cap ${HARD_CAP_MS}ms reached; exiting 0 (shadow)`);
    process.exit(0);
  }, HARD_CAP_MS);
  guard.unref();
  runVolumeTurn({
    extendedEnabled: process.env.ENGINE25_VOLUME_TURN_EXTENDED_ENABLED !== "0",
    futuresEnabled: process.env.ENGINE25_VOLUME_TURN_FUTURES_ENABLED !== "0",
  })
    .then((r) => {
      console.log(`[Engine25VolumeTurn] ok v2=${r.v2Status || "-"} newReadings=${r.newReadings} ext=${r.extendedNewReadings ?? 0} futures=${r.futuresNewReadings ?? 0} errors=${r.errors.length}`);
      process.exit(0);
    })
    .catch((error) => {
      console.warn(`[Engine25VolumeTurn] failed (shadow, non-fatal): ${error?.message || error}`);
      process.exit(0);
    });
}
