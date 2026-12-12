// services/core/routes/esMasterHistory.js
//
// GET /api/v1/futures/es-master-history            ES Master every 10 minutes since Oct 23 2026
// GET /api/v1/futures/es-master-history?from=ISO   (not earlier than Oct 23 2026)
//
// For the chart's "ES Master" line (owner Dec 12 2026). DISPLAY ONLY: no engine or trade reads it.
// Readings are rebuilt from saved ES bars with the live formula (logic/futuresMeter/esMasterHistory.js),
// kept in memory and on the persistent disk, and extended at most every 5 minutes.

import express from "express";
import fs from "node:fs";
import path from "node:path";
import { archiveRoot, readArchive, sessionDateAz } from "../logic/barArchive/esBarArchive.js";
import {
  buildEsMasterHistory,
  DEFAULT_HISTORY_FROM,
  ES_MASTER_HISTORY_VERSION,
  TF_SEC,
} from "../logic/futuresMeter/esMasterHistory.js";

const router = express.Router();
export default router;

const REFRESH_MS = 5 * 60 * 1000;
const FROM_SEC = Math.floor(Date.parse(DEFAULT_HISTORY_FROM) / 1000);
// Bars to ask the OHLC route for, and how many days back: everything since FROM plus room for the
// 260-bar warm-up of the slower timeframes (the route's own default windows are shorter).
const OHLC_LIMIT = { "10m": 50000, "30m": 50000, "1h": 50000, "4h": 50000, "1d": 50000 };
const WARMUP_DAYS = { "10m": 6, "30m": 12, "1h": 20, "4h": 0, "1d": 0 };
function lookbackDays(tf) {
  if (!WARMUP_DAYS[tf]) return null; // 4h and 1d: the route's default window is already long enough
  return Math.ceil((Date.now() / 1000 - FROM_SEC) / 86400) + WARMUP_DAYS[tf];
}

function cacheFile(env = process.env) {
  const base = String(env.REPLAY_DATA_DIR || "").trim();
  return base ? path.join(base, "es-master", "history-10m.json") : null;
}

function readCache(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    return j?.version === ES_MASTER_HISTORY_VERSION && Array.isArray(j.rows) ? j.rows : null;
  } catch {
    return null;
  }
}

function writeCache(file, rows) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: ES_MASTER_HISTORY_VERSION, savedAt: new Date().toISOString(), rows }));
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

async function loadBars(env = process.env) {
  const base = baseUrl(env);
  const bars = {};
  for (const tf of Object.keys(TF_SEC)) {
    const days = lookbackDays(tf);
    const r = await getJson(`${base}/api/v1/futures/ohlc?symbol=ES&timeframe=${tf}&limit=${OHLC_LIMIT[tf]}${days ? `&days=${days}` : ""}`);
    bars[tf] = Array.isArray(r) ? r : Array.isArray(r?.bars) ? r.bars : [];
  }
  // The route keeps 14 days of 10m bars; the disk archive (completed bars) goes back further.
  const root = archiveRoot(env);
  if (root) {
    const archived = readArchive({ root, tf: "10m", from: sessionDateAz(FROM_SEC - 5 * 86400) });
    bars["10m"] = [...archived, ...bars["10m"]];
  }
  return bars;
}

const state = { rows: null, builtAt: 0, building: null, error: null };

async function refresh(env = process.env) {
  if (state.building) return state.building;
  state.building = (async () => {
    try {
      const file = cacheFile(env);
      if (!state.rows && file) state.rows = readCache(file);
      const have = state.rows || [];
      const after = have.length ? have[have.length - 1].time : -Infinity;
      const bars = await loadBars(env);
      const fresh = buildEsMasterHistory(bars, { fromSec: FROM_SEC, after });
      state.rows = [...have, ...fresh];
      state.builtAt = Date.now();
      state.error = null;
      if (fresh.length && file) writeCache(file, state.rows);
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
    if (!state.rows || Date.now() - state.builtAt > REFRESH_MS) await refresh();
    const fromReq = Date.parse(String(req.query.from || ""));
    const fromSec = Number.isFinite(fromReq) ? Math.max(FROM_SEC, Math.floor(fromReq / 1000)) : FROM_SEC;
    const rows = (state.rows || []).filter((r) => r.time >= fromSec);
    res.set("Cache-Control", "no-store");
    res.json({
      ok: rows.length > 0,
      version: ES_MASTER_HISTORY_VERSION,
      authority: "DISPLAY_ONLY",
      bands: { RED: "under 50", YELLOW: "50 to under 62", GREEN: "62 and up" },
      stepSec: TF_SEC["10m"],
      from: new Date(fromSec * 1000).toISOString(),
      lastTime: rows.length ? new Date(rows[rows.length - 1].time * 1000).toISOString() : null,
      count: rows.length,
      error: rows.length ? null : state.error || "NO_ROWS",
      rows,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err?.message || String(err) });
  }
});
