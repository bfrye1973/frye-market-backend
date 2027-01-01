// services/core/routes/esMasterHistory.js
//
// GET /api/v1/futures/es-master-history            ES Master every 10 minutes since Jun 23 2026
// GET /api/v1/futures/es-master-history?from=ISO   (not earlier than Jun 23 2026)
// GET /api/v1/futures/es-master-history?variant=novolume   research copy with the volume part left out (owner Dec 29 2026)
//
// For the chart's "ES Master" line (owner Dec 12 2026). It gives no trade permission by itself. Engine 3 reads it for Strategy 1:
// new trades only while the 30-minute line is yellow (docs/engines/ENGINE3.md §0; owner Dec 30 2026), and as a fact for the AI bot.
// Readings are rebuilt with the live formula (logic/futuresMeter/esMasterHistory.js) from one continuous
// ES series, back-adjusted at each quarterly roll (logic/futuresMeter/esContinuousBars.js), kept in
// memory and on disk, and refreshed at most every 5 minutes. Finished 10m candles only; each refresh also
// rebuilds the last hour, so a late or corrected candle repairs itself (Dec 31 2026).

import express from "express";
import fs from "node:fs";
import path from "node:path";
import {
  buildEsMasterHistoryAsync,
  DEFAULT_HISTORY_FROM,
  ES_MASTER_HISTORY_VERSION,
  mergeRows,
  normalizeBars,
  rebuildAfter,
  TF_SEC,
} from "../logic/futuresMeter/esMasterHistory.js";
import { contractChain, fetchPlan, fullOfTicker, stitchContinuous, WARMUP_DAYS } from "../logic/futuresMeter/esContinuousBars.js";

const router = express.Router();
export default router;

const REFRESH_MS = 5 * 60 * 1000;
const FROM_SEC = Math.floor(Date.parse(DEFAULT_HISTORY_FROM) / 1000);
const MAX_WARMUP_SEC = Math.max(...Object.values(WARMUP_DAYS)) * 86400;

const VARIANTS = Object.freeze({
  full: { file: "history-10m.json", version: ES_MASTER_HISTORY_VERSION, noVolume: false },
  novolume: { file: "history-10m-novolume.json", version: `${ES_MASTER_HISTORY_VERSION}+novolume`, noVolume: true },
});
export function variantOf(q) {
  return String(q || "").toLowerCase() === "novolume" ? "novolume" : "full";
}

function cacheFile(variant, env = process.env) {
  const base = String(env.REPLAY_DATA_DIR || "").trim();
  return base ? path.join(base, "es-master", VARIANTS[variant].file) : null;
}

export function readCache(file, variant) {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    return j?.version === VARIANTS[variant].version && Array.isArray(j.rows) ? j.rows : null;
  } catch {
    return null;
  }
}

function writeCache(file, rows, variant) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: VARIANTS[variant].version, savedAt: new Date().toISOString(), rows }));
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
  // nowSec was taken before the bars were fetched: only candles closed by then are finished in `bars`.
  return { bars, nowSec, coveredFromSec, contracts: { chain: chain.map((c) => c.ticker), rolls, shifts, failures } };
}

const newState = () => ({ rows: null, builtAt: 0, building: null, error: null, partial: false, contracts: null, coveredFrom: null });
const states = { full: newState(), novolume: newState() };

async function refresh(variant = "full", env = process.env) {
  const state = states[variant];
  if (state.building) return state.building;
  state.building = (async () => {
    try {
      const file = cacheFile(variant, env);
      if (!state.rows && file) state.rows = readCache(file, variant);
      // Rows built while an older contract was unavailable are rebuilt from scratch once it is back.
      const { bars, nowSec, coveredFromSec, contracts } = await loadBars(env);
      const partial = coveredFromSec > FROM_SEC;
      const have = state.partial && !partial ? [] : state.rows || [];
      const fresh = await buildEsMasterHistoryAsync(bars, { fromSec: coveredFromSec, after: rebuildAfter(have), nowSec, noVolume: VARIANTS[variant].noVolume });
      state.rows = mergeRows(have, fresh);
      state.partial = partial;
      state.contracts = contracts;
      state.coveredFrom = new Date(coveredFromSec * 1000).toISOString();
      state.builtAt = Date.now();
      state.error = null;
      if (fresh.length && file && !partial) writeCache(file, state.rows, variant);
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
    const variant = variantOf(req.query.variant);
    const state = states[variant];
    // The first full build (six months, ~30 bar requests) can take a minute or two: wait up to 20 s,
    // then answer BUILDING; the chart polls every minute. Later refreshes run in the background.
    if (!state.rows || Date.now() - state.builtAt > REFRESH_MS) {
      const p = refresh(variant);
      if (!state.rows) await Promise.race([p, new Promise((r) => setTimeout(r, 20000))]);
    }
    const fromReq = Date.parse(String(req.query.from || ""));
    const fromSec = Number.isFinite(fromReq) ? Math.max(FROM_SEC, Math.floor(fromReq / 1000)) : FROM_SEC;
    const rows = (state.rows || []).filter((r) => r.time >= fromSec);
    res.set("Cache-Control", "no-store");
    res.json({
      ok: rows.length > 0,
      version: VARIANTS[variant].version,
      variant,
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
