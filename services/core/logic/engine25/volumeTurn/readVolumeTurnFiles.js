// services/core/logic/engine25/volumeTurn/readVolumeTurnFiles.js
// Read-only bodies for GET /live/engine25-volume-turn and
// GET /live/engine25-volume-turn/history?date=YYYY-MM-DD (Volume Turn add-on, SHADOW).
// Reads only the add-on's own files; never writes; never throws; size-capped.
// Evidence only: no vote, no trade words.

import fs from "fs";
import path from "path";
import { regularSessionState } from "../cardsV2Switch.js";
import { stockPhaseAt } from "./sessions.js";
import { esSessionLabel, globexSessionOf } from "./futuresParticipation.js";

export const EXTENDED_SESSIONS = Object.freeze(["PRE", "POST"]);
const SESSIONS = new Set(["REGULAR", ...EXTENDED_SESSIONS]);
// history?source=INDEX_FUTURES&date=<Globex trade date> reads the futures stream's log.

export const DEFAULT_VOLUME_TURN_DIR = "/var/data/replay/engine25-volume-turn";
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const AZ_OFFSET_MS = -7 * 60 * 60 * 1000;
export const STATE_STALE_MS = 20 * 60_000;
const CODE_RE = /^[A-Z][A-Z0-9_]*$/;
const REASON_KEYS = new Set(["errors", "reason", "reasonCodes", "error"]);

/** "BARS:ES:fetch failed: ECONNRESET at ..." -> "BARS:ES". Codes only, never provider text. */
export function codeOnly(text) {
  const parts = String(text ?? "").split(":").map((x) => x.trim());
  const codes = [];
  for (const p of parts) {
    if (CODE_RE.test(p)) codes.push(p);
    else break;
  }
  return codes.length ? codes.join(":") : "ERROR";
}

/** Deep copy where every errors / reason / reasonCodes / error value is reduced to codes. */
export function sanitizeForRoute(value, key = null) {
  if (Array.isArray(value)) {
    if (key && REASON_KEYS.has(key)) return value.map((v) => (typeof v === "string" ? codeOnly(v) : sanitizeForRoute(v)));
    return value.map((v) => sanitizeForRoute(v));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = sanitizeForRoute(v, k);
    return out;
  }
  if (typeof value === "string" && key && REASON_KEYS.has(key)) return codeOnly(value);
  return value;
}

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

function markersFileFor(dir, date, session = "REGULAR") {
  const tag = session === "REGULAR" ? "" : `${session}-`;
  const m = readJsonCapped(path.join(dir, `markers-${tag}${date}.json`));
  // markersFile: OK | NOT_FOUND | READ_FAILED | FILE_TOO_LARGE, so a reader can tell
  // "no markers file" (unknown) from "a file with no markers".
  const markersFile = m.error || "OK";
  return {
    markers: Array.isArray(m.json?.markers) ? sanitizeForRoute(m.json.markers) : [],
    sequenceStatus: m.json?.sequenceStatus ? sanitizeForRoute(m.json.sequenceStatus) : null,
    markersFile,
    markersReason: markersFile === "OK" ? null : `MARKERS_${markersFile}`,
  };
}
function markersFor(dir, date) {
  return markersFileFor(dir, date).markers;
}

// Compact per-reading line for the history route (no sector arrays).
function compactTurn(t) {
  return {
    sourceTimestamp: t?.sourceTimestamp ?? null,
    session: t?.session ?? "REGULAR",
    source: t?.source === "INDEX_FUTURES" ? "INDEX_FUTURES" : "STOCK_CARDS_V2",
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
    sequenceStatus: t?.sequenceStatus ?? null,
    reasonCodes: Array.isArray(t?.reasonCodes) ? t.reasonCodes.map(codeOnly) : [],
  };
}

/** GET /live/engine25-volume-turn */
export function currentBody({ dir, nowMs = Date.now() } = {}) {
  const d = dirOf(dir);
  const s = readJsonCapped(path.join(d, "state.json"));
  const today = azDate(nowMs);
  if (s.error) {
    const mf0 = markersFileFor(d, today);
    return {
      ok: false, reason: `STATE_${s.error}`, shadowOnly: true, evidenceOnly: true, date: today,
      markers: mf0.markers, markersFile: mf0.markersFile, markersReason: mf0.markersReason,
    };
  }
  const state = sanitizeForRoute(s.json || {});
  const date = state.sessionDate && DATE_RE.test(state.sessionDate) ? state.sessionDate : today;
  // Age the state: during the session a state not updated for 20 min is STALE.
  const updatedMs = Date.parse(String(state.updatedAt || ""));
  const ageMs = Number.isFinite(updatedMs) ? Math.max(0, nowMs - updatedMs) : null;
  const sessionOpen = regularSessionState(nowMs) === "OPEN";
  const stale = sessionOpen && (ageMs === null || ageMs > STATE_STALE_MS);
  const mf = markersFileFor(d, date);
  return {
    ok: true,
    shadowOnly: true,
    evidenceOnly: true,
    status: stale ? "STALE" : "OK",
    staleReason: stale ? "STATE_NOT_UPDATED" : null,
    stateAgeMs: ageMs,
    date,
    state,
    sequenceStatus: state.sequenceStatus ?? mf.sequenceStatus ?? null,
    markers: mf.markers,
    markersFile: mf.markersFile,
    markersReason: mf.markersReason,
    ...extendedBody({ d, date, state, nowMs }),
    ...futuresBody({ d, state, nowMs }),
  };
}

// Session of the moment (read time): SESSION_CLOSED only when ES itself is closed. INDEX_FUTURES
// stream freshness: STALE when not updated for 20 min while ES is open (never "no turn").
function futuresBody({ d, state, nowMs }) {
  const esSession = esSessionLabel(nowMs, stockPhaseAt(nowMs).phase);
  const f = state?.futures && typeof state.futures === "object" ? state.futures : null;
  if (!f) return { esSession };
  const upd = Date.parse(String(f.updatedAt || ""));
  const age = Number.isFinite(upd) ? Math.max(0, nowMs - upd) : null;
  const esOpen = globexSessionOf(nowMs).open;
  // The stream's own state: STALE when not updated, its unknown reads (FUTURES_UNAVAILABLE,
  // WAITING_FIRST_CANDLE, UNKNOWN, ...) pass through; OK only when it read OK and is fresh.
  const futuresStatus = streamStatus({ stream: f, open: esOpen, nowMs, closedLabel: "SESSION_CLOSED" });
  const futuresReason = futuresStatus === "OK" ? null : codeOnly(f.status?.reason || f.sequenceStatus?.reason || futuresStatus);
  const td = typeof f.tradeDate === "string" && DATE_RE.test(f.tradeDate) ? f.tradeDate : null;
  return {
    esSession,
    futuresStatus,
    futuresReason,
    ...(f.lowerConfidence ? { futuresLowerConfidence: true } : {}),
    futuresStateAgeMs: age,
    ...(() => {
      const fm = td ? markersFileFor(d, td, "FUTURES") : { markers: [], markersFile: "NOT_FOUND", markersReason: "MARKERS_NOT_FOUND" };
      return { futuresMarkers: fm.markers, futuresMarkersFile: fm.markersFile, futuresMarkersReason: fm.markersReason };
    })(),
  };
}

// Status of one stream as the route shows it. Open phase: no state / not updated for 20 min ->
// STALE; the stream's own unknown states (V2_UNAVAILABLE, WAITING_FIRST_CANDLE, ...) pass through;
// OK only when the stream itself read OK and is fresh. Closed phase: PHASE_CLOSED.
const STREAM_OK_READS = new Set(["TURNING_TO_BUYERS", "TURNING_TO_SELLERS", "NONE"]);
export function streamStatus({ stream, open, nowMs, closedLabel = "PHASE_CLOSED" }) {
  if (!open) return stream ? closedLabel : "NO_STATE";
  if (!stream) return "STALE";
  const upd = Date.parse(String(stream.updatedAt || ""));
  const age = Number.isFinite(upd) ? Math.max(0, nowMs - upd) : null;
  if (age === null || age > STATE_STALE_MS) return "STALE";
  const read = stream.status?.read;
  if (!STREAM_OK_READS.has(read)) return codeOnly(read || "UNKNOWN");
  if (stream.status?.freshness === "STALE") return "STALE";
  if (stream.sequenceStatus && stream.sequenceStatus.status !== "OK") return `SEQUENCE_${codeOnly(stream.sequenceStatus.reason || "UNAVAILABLE")}`;
  return "OK";
}

// Extended stock sessions (PRE / POST): own markers and own freshness, never merged into
// the REGULAR markers / status above. A phase state not updated for 20 min while its phase
// is open is STALE (never read as "no turn").
function extendedBody({ d, date, state, nowMs }) {
  const phases = state?.phases && typeof state.phases === "object" ? state.phases : null;
  if (!phases) return {};
  const current = stockPhaseAt(nowMs).phase;
  const markersBySession = {};
  const phaseStatus = {};
  for (const s of EXTENDED_SESSIONS) {
    const mf = markersFileFor(d, date, s);
    // Each session carries its own markers-file status: a missing / unreadable file is unknown, never "no turn".
    markersBySession[s] = { markers: mf.markers, markersFile: mf.markersFile, markersReason: mf.markersReason };
    phaseStatus[s] = streamStatus({ stream: phases[s], open: current === s, nowMs });
  }
  return { currentStockPhase: current, markersBySession, phaseStatus };
}

/** GET /live/engine25-volume-turn/history?date=YYYY-MM-DD */
// session: REGULAR (default, unchanged) | PRE | POST.
export function historyBody({ dir, date, session, source } = {}) {
  const ds = String(date || "");
  if (!DATE_RE.test(ds) || !Number.isFinite(Date.parse(`${ds}T12:00:00Z`))) {
    return { code: 400, body: { ok: false, reason: "BAD_DATE", expected: "YYYY-MM-DD" } };
  }
  const futures = String(source || "").toUpperCase() === "INDEX_FUTURES";
  if (source && !futures && String(source).toUpperCase() !== "STOCK_CARDS_V2") {
    return { code: 400, body: { ok: false, reason: "BAD_SOURCE", expected: ["STOCK_CARDS_V2", "INDEX_FUTURES"] } };
  }
  const sess = futures ? "FUTURES" : session === undefined || session === null || session === "" ? "REGULAR" : String(session).toUpperCase();
  if (!futures && !SESSIONS.has(sess)) {
    return { code: 400, body: { ok: false, reason: "BAD_SESSION", expected: [...SESSIONS] } };
  }
  const d = dirOf(dir);
  const mf = markersFileFor(d, ds, sess);
  const markers = mf.markers;
  const readings = [];
  const seen = new Set(); // dedupe by candle: the first logged line for a candle wins
  const file = path.join(d, `turns-${sess === "REGULAR" ? "" : `${sess}-`}${ds}.jsonl`);
  let reason = null;
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_FILE_BYTES) reason = "FILE_TOO_LARGE";
    else {
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          const row = compactTurn(JSON.parse(line));
          const k = row.candleStartUtc || row.sourceTimestamp;
          if (k && seen.has(k)) continue;
          if (k) seen.add(k);
          readings.push(sanitizeForRoute(row));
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
    body: {
      ok: true, shadowOnly: true, evidenceOnly: true, date: ds,
      ...(futures ? { source: "INDEX_FUTURES", tradeDate: ds } : sess === "REGULAR" ? {} : { session: sess, lowerConfidence: true }),
      sequenceStatus: mf.sequenceStatus, markers, markersFile: mf.markersFile, markersReason: mf.markersReason,
      readings, reason,
    },
  };
}
