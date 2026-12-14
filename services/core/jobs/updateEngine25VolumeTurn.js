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
import { readFinishedTenMinuteBars, readOwnerZones } from "../logic/engine25/volumeTurn/readInputs.js";
import { readV2Readings } from "../logic/engine25/volumeTurn/readV2Inputs.js";
import { regularSessionState, sessionOpenMs } from "../logic/engine25/cardsV2Switch.js";

export const VOLUME_TURN_DIR =
  process.env.ENGINE25_VOLUME_TURN_DIR || "/var/data/replay/engine25-volume-turn";
const HARD_CAP_MS = Number(process.env.ENGINE25_VOLUME_TURN_HARD_CAP_MS || 45000);
const MAX_TURNS = 60;
const BAR_MS = 600_000;
const STALE_10M_MS = 20 * 60_000; // same limit as the live v2 switch (10m)
const CATCH_UP_MS = 20 * 60_000; // keep reading the day's last candles after the close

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

function v2StatusFor({ v2, nowMs, latestTenRow }) {
  if (!v2.ok) return { status: "V2_UNAVAILABLE", reason: v2.reason || "V2_ERROR" };
  const latest = v2.latest;
  const endMs = tms(latest?.candleEndUtc);
  const session = regularSessionState(nowMs);
  if (latest?.runStatus !== "OK") return { status: "V2_UNAVAILABLE", reason: `V2_STATUS_NOT_OK:${latest?.runStatus ?? "MISSING"}` };
  if (session === "OPEN") {
    const openMs = sessionOpenMs(nowMs);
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

// Pure-ish core, all IO injected (tested with synthetic fixtures).
export async function runVolumeTurn({
  now = Date.now(),
  dir = VOLUME_TURN_DIR,
  readV2Fn = readV2Readings,
  readBarsFn = readFinishedTenMinuteBars,
  readZonesFn = readOwnerZones,
  env,
} = {}) {
  const stateFile = path.join(dir, "state.json");
  const prevRaw = readState(stateFile) || { schema: VOLUME_TURN_SCHEMA, tenMinute: [], hourly: [], turns: [] };
  const errors = [];
  const sessionDate = arizonaParts(now).date;
  // A new session never carries yesterday's sequence.
  const prev = prevRaw.sessionDate && prevRaw.sessionDate !== sessionDate
    ? { ...prevRaw, ownerSequence: null, sequenceStatus: null }
    : prevRaw;
  const markersFile = path.join(dir, `markers-${sessionDate}.json`);

  const sessionActive =
    regularSessionState(now) === "OPEN" || regularSessionState(now - CATCH_UP_MS) === "OPEN";

  if (!sessionActive) {
    writeJsonAtomic(stateFile, {
      ...prev,
      schema: VOLUME_TURN_SCHEMA,
      updatedAt: iso(now),
      status: { ...(prev.status || {}), read: "SESSION_CLOSED", v2Status: "SESSION_CLOSED", at: iso(now) },
    });
    return { ok: true, sessionClosed: true, newReadings: 0, errors };
  }

  // Today's rows only (a new session starts clean).
  const todayOf = (r) => arizonaParts(tms(r.sourceTimestamp)).date === sessionDate;
  const prevTen = (prev.tenMinute || []).filter(todayOf);
  const prevHour = (prev.hourly || []).filter(todayOf);
  const haveCandles = new Set(prevTen.map((r) => r.candleStartUtc));

  let v2;
  try {
    v2 = await readV2Fn({ nowMs: now, haveCandles, sessionDateAz: sessionDate, env });
  } catch (error) {
    v2 = { ok: false, reason: "V2_ERROR", readings: [], errors: [String(error?.message || error)] };
  }
  errors.push(...(v2.errors || []));

  const new10 = [];
  const new1h = [];
  for (const c of v2.ok ? v2.readings : []) {
    const r10 = withStatuses(tenRowFromV2(c), c.tenMinute?.all);
    if (r10) new10.push(r10);
    const r1 = withStatuses(hourRowFromV2(c), c.oneHour?.all);
    if (r1) new1h.push(r1);
  }
  const tenMinute = mergeSeries(prevTen, new10, 80);
  const hourly = mergeSeries(prevHour, new1h, 12);
  const latestTenRow = tenMinute.length ? tenMinute[tenMinute.length - 1] : null;
  const v2Status = v2StatusFor({ v2, nowMs: now, latestTenRow });

  const done = new Set((prev.turns || []).map((t) => t.sourceTimestamp));
  const pending = new10.filter((r) => !done.has(r.sourceTimestamp) && todayOf(r));
  pending.sort((a, b) => tms(a.sourceTimestamp) - tms(b.sourceTimestamp));

  const turns = (prev.turns || []).filter((t) => todayOf(t));
  let barsInfo = prev.bars || null;
  let esForSeq = [];
  let seqNow = prev.ownerSequence || null;

  if (pending.length) {
    // One bar fetch per run that has new finished 10m readings.
    let bars = { barsBySymbol: {}, sources: {}, errors: [] };
    try {
      bars = await readBarsFn({ now });
    } catch (error) {
      errors.push(`BARS:${error?.message || error}`);
    }
    errors.push(...(bars.errors || []).map((e) => `BARS:${e}`));
    barsInfo = { sources: bars.sources || {}, fetchedAt: bars.fetchedAt || null };
    esForSeq = esRows(bars.barsBySymbol?.ES);
    const zones = readZonesFn();
    if (zones?.ok === false) errors.push(`ZONES:${zones.error || "UNAVAILABLE"}`);

    // As the scorer: only readings whose v2 run status is OK exist for the sequence.
    const seqTen = tenMinute.filter((r) => r.runStatus === "OK").map(seqTenRow).filter((r) => r.t !== null && r.c !== null);
    const seqHour = hourly.filter((r) => r.runStatus === "OK").map(seqHourRow).filter((r) => r.t !== null && r.c !== null);
    const logFile = path.join(dir, `turns-${sessionDate}.jsonl`);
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
        markers = mergeMarkers(prevMarkers, seqLatest.markers, iso(now));
      }
      writeJsonAtomic(markersFile, {
        schema: "engine25.volumeTurn.markers.v1",
        sessionDate,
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
  const state = {
    schema: VOLUME_TURN_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    noVote: true,
    source: "engine25-cards-v2",
    sessionDate,
    updatedAt: iso(now),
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
    errors,
  };
  writeJsonAtomic(stateFile, state);
  return { ok: true, newReadings: pending.length, v2Status: v2Status.status, errors };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const guard = setTimeout(() => {
    console.warn(`[Engine25VolumeTurn] hard cap ${HARD_CAP_MS}ms reached; exiting 0 (shadow)`);
    process.exit(0);
  }, HARD_CAP_MS);
  guard.unref();
  runVolumeTurn()
    .then((r) => {
      console.log(`[Engine25VolumeTurn] ok v2=${r.v2Status || "-"} newReadings=${r.newReadings} errors=${r.errors.length}`);
      process.exit(0);
    })
    .catch((error) => {
      console.warn(`[Engine25VolumeTurn] failed (shadow, non-fatal): ${error?.message || error}`);
      process.exit(0);
    });
}
