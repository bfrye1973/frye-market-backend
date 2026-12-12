// services/core/logic/engine25/volumeTurn/readInputs.js
// Volume Turn add-on (SHADOW): read-only input readers, each bounded by a timeout.
// - Engine 25 10m snapshots from the data-archive-10min branch (own gap-free series)
// - Engine 25 1h payload from /live/hourly (same numbers Engine 25 publishes)
// - Finished 10m bars: QQQ, RSP, MDY, I:VIX (UVXY fallback) via Polygon, ES via
//   the futures provider. Existing key, no new service. The forming bar is dropped.
// - Owner zones via the Engine 26 reader (read-only).
// Nothing here writes anything.

import { fetchPolygonAggregatesPaginated } from "../../../providers/polygonAggsProvider.js";
import {
  resolveFuturesContract,
  fetchFuturesAggs,
} from "../../../providers/futuresOhlcProvider.js";
import { readEngine26ManualImbalanceZones } from "../../engine26/readManualImbalanceZones.js";
import { VOLUME_TURN_CONFIG, arizonaParts } from "./buildVolumeTurn.js";

const REPO = "bfrye1973/frye-market-backend";
const ARCHIVE_BRANCH = "data-archive-10min";
const ARCHIVE_ROOT = "data/engine25-10m-history";
const ARCHIVE_FILE = "engine25_10m_snapshot.json";

export const DEFAULT_TIMEOUT_MS = 8000;

export function withTimeout(promise, ms = DEFAULT_TIMEOUT_MS, label = "read") {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`VOLUME_TURN_TIMEOUT ${label} ${ms}ms`)), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

export async function fetchJsonBounded(url, ms = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(`VOLUME_TURN_HTTP_${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// HHMMSS archive dir (Arizona time) -> comparable to a sourceTimestamp.
function dirAfter(dirName, sessionDate, afterMs) {
  if (!/^\d{6}$/.test(dirName)) return false;
  if (afterMs === null) return true;
  const iso = `${sessionDate}T${dirName.slice(0, 2)}:${dirName.slice(2, 4)}:${dirName.slice(4, 6)}-07:00`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > afterMs;
}

// Archived Engine 25 10m snapshots for one Arizona session date, newer than afterTimestamp.
export async function readArchivedTenMinuteSnapshots({
  sessionDate,
  afterTimestamp = null,
  fetchJsonFn = fetchJsonBounded,
  maxSnapshots = 48,
} = {}) {
  if (!sessionDate) return [];
  const afterMs = afterTimestamp ? Date.parse(afterTimestamp) : null;
  const listing = await fetchJsonFn(
    `https://api.github.com/repos/${REPO}/contents/${ARCHIVE_ROOT}/${sessionDate}?ref=${ARCHIVE_BRANCH}`
  );
  const dirs = (Array.isArray(listing) ? listing : [])
    .filter((item) => item?.type === "dir" && dirAfter(String(item?.name), sessionDate, Number.isFinite(afterMs) ? afterMs : null))
    .map((item) => String(item.name))
    .sort()
    .slice(-maxSnapshots);

  const out = [];
  for (const dir of dirs) {
    try {
      const snap = await fetchJsonFn(
        `https://raw.githubusercontent.com/${REPO}/${ARCHIVE_BRANCH}/${ARCHIVE_ROOT}/${sessionDate}/${dir}/${ARCHIVE_FILE}`
      );
      if (snap?.sourceTimestamp && Array.isArray(snap?.sectorCards)) out.push(snap);
    } catch {
      // skip one bad snapshot; the rest still count
    }
  }
  return out;
}

export async function readHourlyPayload({ backendBase, fetchJsonFn = fetchJsonBounded } = {}) {
  const base = String(backendBase || "").replace(/\/+$/, "");
  return fetchJsonFn(`${base}/live/hourly`);
}

export function normalizeBars(rows = [], timeUnit = "ms") {
  return (Array.isArray(rows) ? rows : [])
    .map((b) => {
      const t = Number(b?.time);
      const timeMs = timeUnit === "s" ? t * 1000 : t;
      const bar = {
        timeMs,
        open: Number(b?.open),
        high: Number(b?.high),
        low: Number(b?.low),
        close: Number(b?.close),
      };
      return [bar.timeMs, bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) ? bar : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.timeMs - b.timeMs);
}

export function dropFormingBars(bars = [], nowMs = Date.now(), barMs = VOLUME_TURN_CONFIG.barMs) {
  return bars.filter((b) => b.timeMs + barMs <= nowMs);
}

const POLYGON_SYMBOLS = Object.freeze([
  { key: "QQQ", symbol: "QQQ" },
  { key: "RSP", symbol: "RSP" },
  { key: "MDY", symbol: "MDY" },
  { key: "VIX", symbol: "I:VIX", fallback: "UVXY" },
]);

// One call per symbol (plus a UVXY fallback only if I:VIX fails), today only.
export async function readFinishedTenMinuteBars({
  now = Date.now(),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  polygonFn = fetchPolygonAggregatesPaginated,
  resolveEsFn = resolveFuturesContract,
  futuresFn = fetchFuturesAggs,
} = {}) {
  const day = arizonaParts(now).date;
  const barsBySymbol = {};
  const sources = {};
  const errors = [];

  const polygonOne = async ({ key, symbol, fallback }) => {
    for (const sym of [symbol, fallback].filter(Boolean)) {
      try {
        const res = await withTimeout(
          polygonFn({ symbol: sym, multiplier: 10, timespan: "minute", from: day, to: day, maxPages: 2 }),
          timeoutMs,
          sym
        );
        barsBySymbol[key] = dropFormingBars(normalizeBars(res?.bars, "ms"), now);
        sources[key] = { symbol: sym, isProxy: sym !== symbol, count: barsBySymbol[key].length };
        return;
      } catch (error) {
        errors.push(`${key}:${sym}:${error?.message || error}`);
      }
    }
  };

  const esOne = async () => {
    try {
      const resolver = await withTimeout(resolveEsFn("ES"), timeoutMs, "ES_RESOLVE");
      const nextDay = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
      const rows = await withTimeout(
        futuresFn({ resolvedSymbol: resolver.resolvedSymbol, resolution: "10min", startDate: day, endDate: nextDay, limit: 200 }),
        timeoutMs,
        "ES"
      );
      barsBySymbol.ES = dropFormingBars(normalizeBars(rows, "s"), now);
      sources.ES = { symbol: resolver.resolvedSymbol, isProxy: false, count: barsBySymbol.ES.length };
    } catch (error) {
      errors.push(`ES:${error?.message || error}`);
    }
  };

  await Promise.all([...POLYGON_SYMBOLS.map(polygonOne), esOne()]);
  return { barsBySymbol, sources, errors, fetchedAt: new Date(now).toISOString() };
}

export function readOwnerZones(readFn = readEngine26ManualImbalanceZones) {
  try {
    const result = readFn();
    return {
      ok: result?.ok !== false,
      zones: Array.isArray(result?.zones) ? result.zones : [],
      negotiatedZones: Array.isArray(result?.negotiatedZones) ? result.negotiatedZones : [],
    };
  } catch (error) {
    return { ok: false, zones: [], negotiatedZones: [], error: error?.message || String(error) };
  }
}
