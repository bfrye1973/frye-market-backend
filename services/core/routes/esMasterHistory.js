// services/core/routes/esMasterHistory.js
//
// GET /api/v1/futures/es-master-history            ES Master every 10 minutes since Jun 23 2026
// GET /api/v1/futures/es-master-history?from=ISO   (not earlier than Jun 23 2026)
// GET /api/v1/futures/es-master-history/signal     ES Master Signal (shadow, owner Dec 27 2026): closed candles
//                                                   only + 3-reading average (logic/futuresMeter/esMasterSignal.js)
//
// For the chart's "ES Master" line (owner Dec 12 2026). DISPLAY ONLY: no engine or trade reads it. The Engine 3 AI bot (shadow,
// changes no trade) reads it as a fact (owner Dec 21 19:39).
// Readings are rebuilt with the live formula (logic/futuresMeter/esMasterHistory.js) from one continuous
// ES series, back-adjusted at each quarterly roll (logic/futuresMeter/esContinuousBars.js), kept in
// memory and on the persistent disk, and extended at most every 5 minutes.

import express from "express";
import fs from "node:fs";
import path from "node:path";
import {
  buildEsMasterHistoryAsync,
  DEFAULT_HISTORY_FROM,
  ES_MASTER_HISTORY_VERSION,
  normalizeBars,
  TF_SEC,
} from "../logic/futuresMeter/esMasterHistory.js";
import { buildEsMasterSignalRawAsync, ES_MASTER_SIGNAL_VERSION, smoothSignal } from "../logic/futuresMeter/esMasterSignal.js";
import { contractChain, fetchPlan, fullOfTicker, stitchContinuous, WARMUP_DAYS } from "../logic/futuresMeter/esContinuousBars.js";

const router = express.Router();
export default router;

const REFRESH_MS = 5 * 60 * 1000;
const FROM_SEC = Math.floor(Date.parse(DEFAULT_HISTORY_FROM) / 1000);
const MAX_WARMUP_SEC = Math.max(...Object.values(WARMUP_DAYS)) * 86400;

function cacheFile(env = process.env) {
  const base = String(env.REPLAY_DATA_DIR || "").trim();
  return base ? path.join(base, "es-master", "history-10m.json") : null;
}

function signalCacheFile(env = process.env) {
  const base = String(env.REPLAY_DATA_DIR || "").trim();
  return base ? path.join(base, "es-master", "signal-10m.json") : null;
}

function readCache(file, version = ES_MASTER_HISTORY_VERSION) {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    return j?.version === version && Array.isArray(j.rows) ? j.rows : null;
  } catch {
    return null;
  }
}

function writeCache(file, rows, version = ES_MASTER_HISTORY_VERSION) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version, savedAt: new Date().toISOString(), rows }));
    fs.renameSync(tmp, file);
  } catch {}
}

function baseUrl(env = process.env) {
  const port = Number(env.PORT) || 8080;
  return String(env.CORE_BASE_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, "");
}

async function getJson(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 45000);
  try {
    const res = await fetch(url, { headers: { accept: "application/json" }, signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// Bars of a finished contract segment never change: kept in memory, fetched once per process.
const finishedBars = new Map(); // `${ticker}:${tf}` -> bars

async function liveContract(env) {
  // The contract the live meter reads now (ES -> env override or nearest; same resolver as the chart).
  const r = await getJson(`${baseUrl(env)}/api/v1/futures/ohlc?symbol=ES&timeframe=1d&limit=1&debug=1`);
  const full = fullOfTicker(r?.resolvedSymbol);
  if (!full) throw new Error(`LIVE_CONTRACT_UNKNOWN ${r?.resolvedSymbol}`);
  return full;
}

/**
 * Continuous back-adjusted bars for every timeframe from the warm-up start to now (esContinuousBars.js).
 * A contract that cannot be fetched cuts the chain there: older contracts are dropped and the result
 * says from when the readings are complete (`coveredFromSec`), never stitched across a hole.
 */
async function loadBars(env = process.env) {
  const nowSec = Math.floor(Date.now() / 1000);
  const liveFull = await liveContract(env);
  let chain = contractChain({ fromSec: FROM_SEC - MAX_WARMUP_SEC, liveFull });
  const plan = fetchPlan({ fromSec: FROM_SEC, nowSec, chain });
  const per = {};
  const failures = [];
  for (const item of plan) {
    const seg = chain.find((c) => c.full === item.full);
    const key = `${item.ticker}:${item.tf}`;
    const finished = seg.endSec < nowSec - 86400;
    let bars = finished ? finishedBars.get(key) : null;
    if (!bars) {
      try {
        const r = await getJson(`${baseUrl(env)}/api/v1/futures/ohlc?symbol=${item.ticker}&timeframe=${item.tf}&limit=50000&days=${item.days}`);
        bars = normalizeBars(Array.isArray(r) ? r : r?.bars);
        if (!bars.length) throw new Error("NO_BARS");
        if (finished) finishedBars.set(key, bars);
      } catch (err) {
        failures.push({ contract: item.ticker, tf: item.tf, error: String(err?.message || err).slice(0, 200) });
        continue;
      }
    }
    (per[item.full] ||= {})[item.tf] = bars;
  }
  // Cut the chain after the newest contract with any failed timeframe it was needed for. The first
  // contract left then also uses its own bars from before its switch-in (what the live meter reads),
  // and readings start 14 days after that switch-in: never less than the single-contract feed gave.
  const failedIdx = Math.max(-1, ...failures.map((f) => chain.findIndex((c) => c.ticker === f.contract)));
  if (failedIdx === chain.length - 1) throw new Error(`LIVE_CONTRACT_BARS_FAILED ${failures.map((f) => `${f.contract} ${f.tf}`).join(", ")}`);
  let coveredFromSec = FROM_SEC;
  if (failedIdx >= 0) {
    chain = chain.slice(failedIdx + 1);
    coveredFromSec = Math.max(FROM_SEC, chain[0].startSec + 14 * 86400);
    chain[0] = { ...chain[0], startSec: -Infinity };
    const first = chain[0];
    for (const tf of Object.keys(TF_SEC)) {
      const days = Math.min(800, Math.ceil((nowSec - (coveredFromSec - WARMUP_DAYS[tf] * 86400)) / 86400) + 1);
      const r = await getJson(`${baseUrl(env)}/api/v1/futures/ohlc?symbol=${first.ticker}&timeframe=${tf}&limit=50000&days=${days}`);
      (per[first.full] ||= {})[tf] = normalizeBars(Array.isArray(r) ? r : r?.bars);
    }
  }
  const { bars, rolls, shifts } = stitchContinuous(chain, per);
  return { bars, coveredFromSec, contracts: { chain: chain.map((c) => c.ticker), rolls, shifts, failures } };
}

const state = { rows: null, builtAt: 0, building: null, error: null, partial: false, contracts: null, coveredFrom: null, signalRaw: null, signalError: null };

async function refresh(env = process.env) {
  if (state.building) return state.building;
  state.building = (async () => {
    try {
      const file = cacheFile(env);
      if (!state.rows && file) state.rows = readCache(file);
      // Rows built while an older contract was unavailable are rebuilt from scratch once it is back.
      const { bars, coveredFromSec, contracts } = await loadBars(env);
      const partial = coveredFromSec > FROM_SEC;
      const have = state.partial && !partial ? [] : state.rows || [];
      const after = have.length ? have[have.length - 1].time : -Infinity;
      const fresh = await buildEsMasterHistoryAsync(bars, { fromSec: coveredFromSec, after });
      state.rows = [...have, ...fresh];
      state.partial = partial;
      state.contracts = contracts;
      state.coveredFrom = new Date(coveredFromSec * 1000).toISOString();
      state.builtAt = Date.now();
      state.error = null;
      if (fresh.length && file && !partial) writeCache(file, state.rows);
      // ES Master Signal (shadow): built after the master rows, from the same bars; its own cache.
      try {
        const sfile = signalCacheFile(env);
        if (!state.signalRaw && sfile) state.signalRaw = readCache(sfile, ES_MASTER_SIGNAL_VERSION);
        const shave = partial ? [] : state.signalRaw || [];
        const safter = shave.length ? shave[shave.length - 1].time : -Infinity;
        const sfresh = await buildEsMasterSignalRawAsync(bars, { fromSec: coveredFromSec, after: safter });
        state.signalRaw = [...shave, ...sfresh];
        state.signalError = null;
        if (sfresh.length && sfile && !partial) writeCache(sfile, state.signalRaw, ES_MASTER_SIGNAL_VERSION);
      } catch (err) {
        state.signalError = err?.message || String(err);
      }
    } catch (err) {
      state.error = err?.message || String(err);
    } finally {
      state.building = null;
    }
  })();
  return state.building;
}

router.get("/", async (req, res) => {
  try {
    // The first full build (six months, ~30 bar requests) can take a minute or two: wait up to 20 s,
    // then answer BUILDING; the chart polls every minute. Later refreshes run in the background.
    if (!state.rows || Date.now() - state.builtAt > REFRESH_MS) {
      const p = refresh();
      if (!state.rows) await Promise.race([p, new Promise((r) => setTimeout(r, 20000))]);
    }
    const fromReq = Date.parse(String(req.query.from || ""));
    const fromSec = Number.isFinite(fromReq) ? Math.max(FROM_SEC, Math.floor(fromReq / 1000)) : FROM_SEC;
    const rows = (state.rows || []).filter((r) => r.time >= fromSec);
    res.set("Cache-Control", "no-store");
    res.json({
      ok: rows.length > 0,
      version: ES_MASTER_HISTORY_VERSION,
      authority: "DISPLAY_ONLY",
      bands: { RED: "under 50", YELLOW: "50 to under 60", GREEN: "60 and up" },
      stepSec: TF_SEC["10m"],
      from: new Date(fromSec * 1000).toISOString(),
      lastTime: rows.length ? new Date(rows[rows.length - 1].time * 1000).toISOString() : null,
      count: rows.length,
      approxCount: rows.filter((r) => r.approx).length,
      // Bars: one continuous ES series, back-adjusted at each quarterly roll (Engine 11 calendar).
      contracts: state.contracts,
      coveredFrom: state.coveredFrom,
      partial: state.partial,
      error: rows.length ? state.error : state.error || (state.building ? "BUILDING" : "NO_ROWS"),
      rows,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || String(err) });
  }
});

router.get("/signal", async (req, res) => {
  try {
    if (!state.rows || Date.now() - state.builtAt > REFRESH_MS) {
      const p = refresh();
      if (!state.signalRaw) await Promise.race([p, new Promise((r) => setTimeout(r, 20000))]);
    }
    const fromReq = Date.parse(String(req.query.from || ""));
    const fromSec = Number.isFinite(fromReq) ? Math.max(FROM_SEC, Math.floor(fromReq / 1000)) : FROM_SEC;
    const rows = smoothSignal(state.signalRaw || []).filter((r) => r.time >= fromSec);
    res.set("Cache-Control", "no-store");
    res.json({
      ok: rows.length > 0,
      version: ES_MASTER_SIGNAL_VERSION,
      authority: "DISPLAY_ONLY_SHADOW",
      how: "ES Master formula with closed 30m/1h/4h/daily candles only; signal = average of the last 3 readings (30 min).",
      stepSec: TF_SEC["10m"],
      from: new Date(fromSec * 1000).toISOString(),
      lastTime: rows.length ? new Date(rows[rows.length - 1].time * 1000).toISOString() : null,
      count: rows.length,
      error: rows.length ? state.signalError : state.signalError || (state.building ? "BUILDING" : "NO_ROWS"),
      rows,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || String(err) });
  }
});
