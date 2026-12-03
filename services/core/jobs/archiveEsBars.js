// Daily ES bar archive job (1m / 5m / 10m). Research data only; no trading impact.
//
// Schedule: in-process, once per Arizona session day during the CME maintenance break
// (14:05–14:55 AZ), when the trading cycle is idle. Off unless ES_BAR_ARCHIVE_ENABLED=yes.
// The OHLC source keeps 1m for 3 days, so a missed day (or a weekend) is still recovered
// by the next run. One provider request per timeframe, run one at a time.

import { fetchFuturesBars } from "../providers/futuresOhlcProvider.js";
import {
  archiveRoot, archiveTimeframe, ES_BAR_ARCHIVE_TIMEFRAMES,
} from "../logic/barArchive/esBarArchive.js";

const LIMITS = { "1m": 5000, "5m": 3000, "10m": 3000 };
let lastRunSessionKey = null;
let running = false;

export function esBarArchiveEnabled(env = process.env) {
  return ["YES", "TRUE", "ON", "1"].includes(String(env.ES_BAR_ARCHIVE_ENABLED ?? "").trim().toUpperCase());
}

/** True inside the 14:05–14:55 Arizona maintenance window (Mon–Fri). */
export function inArchiveWindow(nowMs = Date.now()) {
  const az = new Date(nowMs - 7 * 3600 * 1000);
  const day = az.getUTCDay();
  const min = az.getUTCHours() * 60 + az.getUTCMinutes();
  return day >= 1 && day <= 5 && min >= 14 * 60 + 5 && min <= 14 * 60 + 55;
}

export async function runEsBarArchive({ env = process.env, nowMs = Date.now(), fetchBars = fetchFuturesBars } = {}) {
  const root = archiveRoot(env);
  if (!root) return { ok: false, error: "REPLAY_DATA_DIR_NOT_SET" };
  const nowSec = Math.floor(nowMs / 1000);
  const results = [];
  for (const tf of Object.keys(ES_BAR_ARCHIVE_TIMEFRAMES)) {
    try {
      const r = await fetchBars({ symbol: "ES", timeframe: tf, limit: LIMITS[tf] });
      results.push(archiveTimeframe({ root, tf, bars: r?.bars || [], contract: r?.resolvedSymbol || null, nowSec }));
    } catch (e) {
      results.push({ tf, ok: false, error: String(e?.message || e).slice(0, 200) });
    }
  }
  return { ok: results.every((r) => r.ok), root, ranAt: new Date(nowMs).toISOString(), results };
}

/** Called on a timer; runs at most once per Arizona date inside the window. Never throws. */
export async function maybeRunEsBarArchive({ env = process.env, nowMs = Date.now(), logger = console, fetchBars = fetchFuturesBars } = {}) {
  try {
    if (!esBarArchiveEnabled(env) || running || !inArchiveWindow(nowMs)) return null;
    const key = new Date(nowMs - 7 * 3600 * 1000).toISOString().slice(0, 10);
    if (lastRunSessionKey === key) return null;
    running = true;
    lastRunSessionKey = key;
    const out = await runEsBarArchive({ env, nowMs, fetchBars });
    logger.log?.(`[ES BAR ARCHIVE] ${out.ok ? "ok" : "partial"} ${JSON.stringify(out.results.map((r) => ({ tf: r.tf, ok: r.ok, n: r.completedBars, err: r.error })))}`);
    return out;
  } catch (e) {
    logger.error?.("[ES BAR ARCHIVE ERROR]", e);
    return null;
  } finally {
    running = false;
  }
}

export function resetEsBarArchiveSchedulerForTests() { lastRunSessionKey = null; running = false; }
