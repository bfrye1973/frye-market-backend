// services/core/jobs/updateEngine25VolumeTurn.js
// Volume Turn add-on (SHADOW ONLY). Plan: docs/engines/VOLUME_TURN_ADDON.md.
//
// Runs as an optional (required:false) step of the Engine 25 live refresh.
// Reads Engine 25 numbers read-only, writes ONLY its own files under
// /var/data/engine25-volume-turn/. Never changes any Engine 25 value.
// Always exits 0 and is hard-capped in time, so it can never break the refresh.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  buildDistributionTimeframeObservation,
  extractDistributionSourceTimestamp,
} from "../logic/engine25/buildDistributionPressureV2.js";
import {
  VOLUME_TURN_SCHEMA,
  arizonaParts,
  buildVolumeTurnReading,
  isStockSessionOpen,
  mergeSeries,
  toReading,
} from "../logic/engine25/volumeTurn/buildVolumeTurn.js";
import { tagZonePosition } from "../logic/engine25/volumeTurn/zonePosition.js";
import {
  readArchivedTenMinuteSnapshots,
  readFinishedTenMinuteBars,
  readHourlyPayload,
  readOwnerZones,
} from "../logic/engine25/volumeTurn/readInputs.js";

export const VOLUME_TURN_DIR =
  process.env.ENGINE25_VOLUME_TURN_DIR || "/var/data/engine25-volume-turn";
const HARD_CAP_MS = Number(process.env.ENGINE25_VOLUME_TURN_HARD_CAP_MS || 45000);
const MAX_TURNS = 400;

function readState(file) {
  try {
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    return json?.schema === VOLUME_TURN_SCHEMA ? json : null;
  } catch {
    return null;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

function observationReading(timeframe, payload) {
  const ts = extractDistributionSourceTimestamp(payload);
  const tsMs = Date.parse(String(ts || ""));
  if (!Number.isFinite(tsMs)) return null;
  // Freshness is judged by the add-on itself; evaluate the payload at its own time.
  const obs = buildDistributionTimeframeObservation({ timeframe, payload, now: tsMs });
  return toReading(obs, { timeframe });
}

// Pure-ish core, all IO injected (tested with synthetic fixtures).
export async function runVolumeTurn({
  now = Date.now(),
  dir = VOLUME_TURN_DIR,
  backendBase = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com",
  readArchiveFn = readArchivedTenMinuteSnapshots,
  readHourlyFn = readHourlyPayload,
  readBarsFn = readFinishedTenMinuteBars,
  readZonesFn = readOwnerZones,
} = {}) {
  const stateFile = path.join(dir, "state.json");
  const prev = readState(stateFile) || { schema: VOLUME_TURN_SCHEMA, tenMinute: [], hourly: [], turns: [] };
  const errors = [];
  const sessionDate = arizonaParts(now).date;

  // After the 2:00 PM AZ close, keep catching up the day's last candles for 20 minutes.
  const sessionActive =
    isStockSessionOpen(now) || isStockSessionOpen(now - 20 * 60 * 1000);

  if (!sessionActive) {
    const state = {
      ...prev,
      updatedAt: new Date(now).toISOString(),
      status: { read: "SESSION_CLOSED", at: new Date(now).toISOString() },
    };
    writeJsonAtomic(stateFile, state);
    return { ok: true, sessionClosed: true, newReadings: 0, errors };
  }

  const last10 = prev.tenMinute[prev.tenMinute.length - 1]?.sourceTimestamp || null;
  const afterTs = last10 && arizonaParts(Date.parse(last10)).date === sessionDate ? last10 : null;

  let archived = [];
  try {
    archived = await readArchiveFn({ sessionDate, afterTimestamp: afterTs });
  } catch (error) {
    errors.push(`ARCHIVE:${error?.message || error}`);
  }
  let hourlyPayload = null;
  try {
    hourlyPayload = await readHourlyFn({ backendBase });
  } catch (error) {
    errors.push(`HOURLY:${error?.message || error}`);
  }

  const new10 = archived.map((s) => observationReading("10m", s)).filter(Boolean);
  const hourReading = hourlyPayload ? observationReading("1h", hourlyPayload) : null;

  const tenMinute = mergeSeries(prev.tenMinute, new10, 120);
  const hourly = mergeSeries(prev.hourly, hourReading ? [hourReading] : [], 24);

  const done = new Set((prev.turns || []).map((t) => t.sourceTimestamp));
  const pending = tenMinute.filter(
    (r) => !done.has(r.sourceTimestamp) && arizonaParts(Date.parse(r.sourceTimestamp)).date === sessionDate
  );

  const turns = [...(prev.turns || [])];
  let barsInfo = null;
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
    const zones = readZonesFn();
    if (zones?.ok === false) errors.push(`ZONES:${zones.error || "UNAVAILABLE"}`);

    const logFile = path.join(dir, `turns-${sessionDate}.jsonl`);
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
      // A reading logged later than its candle is labelled late, never shown as new.
      reading.loggedLate = reading.freshness?.tenMinute === "STALE";
      turns.push(reading);
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(logFile, `${JSON.stringify(reading)}\n`);
    }
  }

  const latest = turns.length ? turns[turns.length - 1] : null;
  const state = {
    schema: VOLUME_TURN_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    noVote: true,
    updatedAt: new Date(now).toISOString(),
    tenMinute,
    hourly,
    turns: turns.slice(-MAX_TURNS),
    bars: barsInfo || prev.bars || null,
    status: latest
      ? {
          read: latest.read,
          strength: latest.strength,
          sourceTimestamp: latest.sourceTimestamp,
          ageMs: Math.max(0, now - Date.parse(latest.sourceTimestamp)),
          freshness: now - Date.parse(latest.sourceTimestamp) <= 15 * 60 * 1000 ? "FRESH" : "STALE",
        }
      : { read: "NONE", freshness: "UNAVAILABLE" },
    errors,
  };
  writeJsonAtomic(stateFile, state);
  return { ok: true, newReadings: pending.length, errors };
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
      console.log(`[Engine25VolumeTurn] ok newReadings=${r.newReadings} errors=${r.errors.length}`);
      process.exit(0);
    })
    .catch((error) => {
      console.warn(`[Engine25VolumeTurn] failed (shadow, non-fatal): ${error?.message || error}`);
      process.exit(0);
    });
}
