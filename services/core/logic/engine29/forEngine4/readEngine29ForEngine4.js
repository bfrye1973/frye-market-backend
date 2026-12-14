// Engine 29 -> Engine 4 shadow feed: the in-process reader (issue #873).
// SHADOW ONLY, READ ONLY, EVIDENCE ONLY.
//
//   readEngine29ForEngine4({ nowMs, zone, visitId })
//
// Engine 4 calls it once per 5-min cycle. It reads Engine 29's latest saved
// v2 state from disk (the published output's vnext cards + the Levels & Traps
// and Squeeze memories) and returns buildEngine29ForEngine4()'s shape.
// - never throws (any failure -> UNAVAILABLE / UNKNOWN with a reason code);
// - no web calls, no writes; files are parsed once per change (mtime + size
//   cache), so a cycle normally costs a few stat calls;
// - works whatever ENGINE29_FOR_ENGINE4_ENABLED says (the switch only gates
//   the day file).
// Owner zones are read through Engine 26's own reader (read-only, never
// edited). The Engine 26 visit store (if present) gives the visit start when
// the caller does not pass one.
//
// Note: Engine 4 v2 has an older function of the same name
// (logic/engine4/v2/readEngine29ForEngine4.js, reads downstreamContext.v1).
// This one is a different module in Engine 29's folder; neither changes the other.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { buildEngine29ForEngine4, FEED_FRESHNESS, UNKNOWN, ENGINE29_FOR_ENGINE4_SCHEMA } from "./buildEngine29ForEngine4.js";
import { ENGINE29_LEVELS_TRAPS_FILE } from "../v2/levelsTrapsStore.js";
import { ENGINE29_SQUEEZE_FILE } from "../v2/squeezeStore.js";
import { readEngine26VisitStore } from "../../engine26/engine26VisitStore.js";
import { readEngine26ManualImbalanceZones } from "../../engine26/readManualImbalanceZones.js";
import { normalizeOwnerZones } from "../../engine26/engine26ALocation.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Same file the Engine 29 job writes (jobs/updateEngine29CrossMarketStress.js OUTPUT_FILE).
export const ENGINE29_OUTPUT_FILE = path.resolve(__dirname, "../../../data/engine29-cross-market-stress.json");
// Owner zones file Engine 26 reads (read-only; Engine 26's reader applies the roll).
export const OWNER_ZONES_FILE = path.resolve(__dirname, "../../../data/es-smz-manual-zones.txt");

export const DEFAULT_FEED_FILES = Object.freeze({
  output: ENGINE29_OUTPUT_FILE,
  levelsTraps: ENGINE29_LEVELS_TRAPS_FILE,
  squeeze: ENGINE29_SQUEEZE_FILE,
});

const MAX_JSON_BYTES = 16 * 1024 * 1024;
const cache = new Map(); // path -> { mtimeMs, size, value }

export function resetEngine29ForEngine4Cache() { cache.clear(); }

// Parsed JSON, re-read only when the file changed. null when missing / bad.
export function readJsonCached(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_JSON_BYTES) return null;
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value;
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, value });
    return value;
  } catch {
    return null;
  }
}

// Owner zones as Engine 26 builds them ({ id, lo, hi, mid }). Cached on the
// zones file's mtime; null when unreadable. Never writes the file.
let zonesCache = { key: null, value: null };
export function readOwnerZonesForFeed(file = OWNER_ZONES_FILE) {
  try {
    const st = fs.statSync(file);
    const key = `${st.mtimeMs}|${st.size}`;
    if (zonesCache.key === key) return zonesCache.value;
    // Engine 26's own reader (the production file gets Engine 26's roll adjustment).
    const inv = readEngine26ManualImbalanceZones({ filePath: file });
    const value = inv?.ok ? normalizeOwnerZones(inv.negotiatedZones || [], "ES").map((z) => ({ id: z.id, lo: z.lo, hi: z.hi, mid: z.mid })) : null;
    zonesCache = { key, value };
    return value;
  } catch {
    return null;
  }
}

function safe(fn, fallback = null) {
  try { return fn(); } catch { return fallback; }
}

function failed(nowMs, reason) {
  const u = { value: UNKNOWN, reason, candleStartUtc: null, candleCloseUtc: null, candleTf: null };
  const asOfUtc = Number.isFinite(Number(nowMs)) ? new Date(Number(nowMs)).toISOString() : null;
  return {
    schema: ENGINE29_FOR_ENGINE4_SCHEMA, shadowOnly: true, evidenceOnly: true, noVote: true, asOfUtc,
    latest: { asOfUtc, freshness: { status: FEED_FRESHNESS.UNAVAILABLE, reason, builtAtUtc: null, ageMs: null, clockSkewMs: null }, contract: null,
      activeMove: u, live10m: u, squeeze: u, inZoneRisk: u, oneHourControl: u },
    zoneVisit: { status: UNKNOWN, reason },
    zoneVisitEvents: [],
  };
}

/**
 * @param {object} p
 * @param {number} p.nowMs     Engine 4's evaluation time (ms)
 * @param {object} [p.zone]    { id|zoneId, low, high, midline, visitStartedAt? } (Engine 4's zone)
 * @param {string} [p.visitId] Engine 26 visit id (E26V-...)
 * @param {string|number} [p.visitStartedAt] visit start (else zone.visitStartedAt, else the Engine 26 visit store)
 * @param {object} [opts] test seams: files, readers, engine26Location, sessionOpen
 */
export function readEngine29ForEngine4({ nowMs, zone = null, visitId = null, visitStartedAt = null } = {}, opts = {}) {
  try {
    const files = { ...DEFAULT_FEED_FILES, ...(opts.files || {}) };
    const readJson = opts.readJson || readJsonCached;
    const engine26Location = opts.engine26Location !== undefined
      ? opts.engine26Location
      : visitId ? safe(() => (opts.readVisitStore || readEngine26VisitStore)()) : null;
    const zonesFromFile = zone || visitId ? safe(() => (opts.readOwnerZones || readOwnerZonesForFeed)()) : null;
    return buildEngine29ForEngine4({
      output: safe(() => readJson(files.output)),
      levelsTrapsMemory: safe(() => readJson(files.levelsTraps)),
      squeezeMemory: safe(() => readJson(files.squeeze)),
      engine26Location,
      zonesFromFile,
      nowMs: Number(nowMs),
      zone,
      visitId,
      visitStartedAt,
      ...(opts.sessionOpen ? { sessionOpen: opts.sessionOpen } : {}),
    });
  } catch {
    return failed(nowMs, "ENGINE29_FOR_ENGINE4_READ_ERROR");
  }
}

export default readEngine29ForEngine4;
