// services/core/logic/engine25/volumeTurn/readVolumeTurnFiles.js
// Read-only bodies for GET /live/engine25-volume-turn and
// GET /live/engine25-volume-turn/history?date=YYYY-MM-DD (Volume Turn add-on, SHADOW).
// Reads only the add-on's own files; never writes; never throws; size-capped.
// Evidence only: no vote, no trade words.

import fs from "fs";
import path from "path";

export const DEFAULT_VOLUME_TURN_DIR = "/var/data/engine25-volume-turn";
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const AZ_OFFSET_MS = -7 * 60 * 60 * 1000;

function dirOf(dir) {
  return dir || process.env.ENGINE25_VOLUME_TURN_DIR || DEFAULT_VOLUME_TURN_DIR;
}

function readJsonCapped(file) {
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_FILE_BYTES) return { error: "FILE_TOO_LARGE" };
    return { json: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (error) {
    return { error: error?.code === "ENOENT" ? "NOT_FOUND" : "READ_FAILED" };
  }
}

export function azDate(ms) {
  return new Date(ms + AZ_OFFSET_MS).toISOString().slice(0, 10);
}

function markersFor(dir, date) {
  const m = readJsonCapped(path.join(dir, `markers-${date}.json`));
  return Array.isArray(m.json?.markers) ? m.json.markers : [];
}

// Compact per-reading line for the history route (no sector arrays).
function compactTurn(t) {
  return {
    sourceTimestamp: t?.sourceTimestamp ?? null,
    candleStartUtc: t?.candleStartUtc ?? null,
    availableAtUtc: t?.availableAtUtc ?? null,
    read: t?.read ?? null,
    strength: t?.strength ?? null,
    v2Status: t?.v2Status ?? null,
    loggedLate: Boolean(t?.loggedLate),
    volumeBuyPct: t?.numbers?.tenMinute?.volumeBuyPct ?? null,
    stocksUpPct: t?.numbers?.tenMinute?.stocksUpPct ?? null,
    unusualVolume: t?.numbers?.tenMinute?.unusualVolume ?? null,
    hourlyVolumeBuyPct: t?.numbers?.hourly?.volumeBuyPct ?? null,
    hourlyStocksUpPct: t?.numbers?.hourly?.stocksUpPct ?? null,
    oneHourWeakening: t?.oneHourWeakening ?? null,
    tenMinBurst: t?.tenMinBurst ?? null,
    sequence: t?.sequence ?? null,
    reasonCodes: Array.isArray(t?.reasonCodes) ? t.reasonCodes : [],
  };
}

/** GET /live/engine25-volume-turn */
export function currentBody({ dir, nowMs = Date.now() } = {}) {
  const d = dirOf(dir);
  const s = readJsonCapped(path.join(d, "state.json"));
  const today = azDate(nowMs);
  if (s.error) {
    return { ok: false, reason: `STATE_${s.error}`, shadowOnly: true, evidenceOnly: true, date: today, markers: markersFor(d, today) };
  }
  const state = s.json || {};
  const date = state.sessionDate && DATE_RE.test(state.sessionDate) ? state.sessionDate : today;
  return {
    ok: true,
    shadowOnly: true,
    evidenceOnly: true,
    date,
    state,
    markers: markersFor(d, date),
  };
}

/** GET /live/engine25-volume-turn/history?date=YYYY-MM-DD */
export function historyBody({ dir, date } = {}) {
  const ds = String(date || "");
  if (!DATE_RE.test(ds) || !Number.isFinite(Date.parse(`${ds}T12:00:00Z`))) {
    return { code: 400, body: { ok: false, reason: "BAD_DATE", expected: "YYYY-MM-DD" } };
  }
  const d = dirOf(dir);
  const markers = markersFor(d, ds);
  const readings = [];
  const file = path.join(d, `turns-${ds}.jsonl`);
  let reason = null;
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_FILE_BYTES) reason = "FILE_TOO_LARGE";
    else {
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          readings.push(compactTurn(JSON.parse(line)));
        } catch {
          // skip a bad line
        }
      }
    }
  } catch (error) {
    reason = error?.code === "ENOENT" ? "NO_READINGS_FOR_DATE" : "READ_FAILED";
  }
  return {
    code: 200,
    body: { ok: true, shadowOnly: true, evidenceOnly: true, date: ds, markers, readings, reason },
  };
}
