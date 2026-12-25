// Engine 3 WAVE CHARTS — server job + routes for the Engine 22 AI bot's own four charts (owner Dec 25 2026).
// Switch ENGINE3_WAVE_CHARTS_ENABLED, default OFF: no timer, no data calls, no files. Describes only; never trades.
//
// Kept apart from Engine 3's three pictures on purpose: own timer (75 s after each 10-minute close, 30 s after Engine 3's),
// own candle calls (never Engine 3's cached ones: it asks for fewer candles), own thread for the drawing, own folder.
// Any failure here is caught here.
//
// Routes (under /api/v1):
//   GET /engine3/wave-charts/latest               JSON: time, price, wave points, liquidity lines, links
//   GET /engine3/wave-charts/latest/:chart.png    wave4h | wave1h | wave15m | wave10m
//   GET /engine3/wave-charts/saved?date=YYYY-MM-DD
//   GET /engine3/wave-charts/saved/:date/:file    HHMM.json or HHMM_<chart>.png (7 days)

import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { WAVE_CHART_NAMES, waveChartsEnabled } from "../logic/engine3/waveCharts/config.js";
import { fetchFuturesBars } from "../providers/futuresOhlcProvider.js";
import { readEngine26ManualImbalanceZones } from "../logic/engine26/readManualImbalanceZones.js";
import { readRecords, recordDir } from "../logic/engine18/engine18LevelRecord.js";
import { recordAtOrBefore, zonesNear } from "./engine3Picture.js";

const TEN = 10 * 60000;
const PERSISTENT = "/var/data/replay";
const LIMITS = Object.freeze({ "5m": 400, "10m": 400, "15m": 700, "1h": 1000 });
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FILE_RE = new RegExp(`^\\d{4}(_(${WAVE_CHART_NAMES.join("|")})\\.png|\\.json)$`);
const azStamp = (ms) => { const d = new Date(ms - 7 * 3600e3).toISOString(); return { date: d.slice(0, 10), hhmm: d.slice(11, 16).replace(":", "") }; };

export function waveChartsDir(env = process.env) {
  const explicit = String(env.ENGINE3_WAVE_CHARTS_DIR || "").trim();
  return explicit || path.join(fs.existsSync(PERSISTENT) ? PERSISTENT : os.tmpdir(), "engine3", "wave-charts");
}

/** Build + draw in a separate thread; stopped if it takes too long. */
export function drawInThread(input, { timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("../logic/engine3/waveCharts/worker.js", import.meta.url), { workerData: input });
    const timer = setTimeout(() => { reject(new Error("WAVE_CHARTS_TIMEOUT")); w.terminate(); }, timeoutMs);
    const done = (fn) => (x) => { clearTimeout(timer); fn(x); };
    w.once("message", done(resolve));
    w.once("error", done(reject));
    w.once("exit", done((code) => reject(new Error(`WAVE_CHARTS_THREAD_EXIT_${code}`)))); // no effect after a result
  });
}

export function defaultWaveChartDeps({ env = process.env, getWaveInputs } = {}) {
  return {
    fetchBars: async (tf) => (await fetchFuturesBars({ symbol: "ES", timeframe: tf, limit: LIMITS[tf] })).bars || [],
    readZones: () => readEngine26ManualImbalanceZones(),
    async readE18(nowMs) {
      const sec = Math.floor(nowMs / 1000);
      const { records } = await readRecords(recordDir(env), { from: sec - 1800, to: sec, limit: 5000 });
      return recordAtOrBefore(records, nowMs);
    },
    getWaveInputs,
    draw: drawInThread,
  };
}

/** Inputs for one moment. A missing count or missing liquidity never stops the charts: the chart says it is missing. */
export async function gather(nowMs, deps) {
  const tfs = Object.keys(LIMITS);
  const bars = await Promise.all(tfs.map((tf) => deps.fetchBars(tf)));
  const [engine18, waveInputs] = await Promise.all([
    Promise.resolve().then(() => deps.readE18(nowMs)).catch(() => null),
    Promise.resolve().then(() => deps.getWaveInputs()).catch(() => null),
  ]);
  const barsByTf = Object.fromEntries(tfs.map((tf, i) => [tf, bars[i]]));
  // Only the parts of the Engine 22 body the charts read (the whole body is ~100 KB).
  const w = waveInputs && { status: waveInputs.status, contract: waveInputs.contract, fibLevels: waveInputs.fibLevels, standDown: waveInputs.standDown, countGate: waveInputs.countGate };
  return { now: nowMs, barsByTf, zones: zonesNear(deps.readZones(), null), engine18, waveInputs: w };
}

async function save(dir, info, png) {
  const { date, hhmm } = azStamp(info.asOfMs);
  const d = path.join(dir, date);
  await fsp.mkdir(d, { recursive: true });
  for (const [k, buf] of Object.entries(png)) await fsp.writeFile(path.join(d, `${hhmm}_${k}.png`), buf);
  await fsp.writeFile(path.join(d, `${hhmm}.json`), JSON.stringify(info));
}
async function prune(dir, nowMs, keepDays = 7) {
  const cutoff = azStamp(nowMs - keepDays * 86400e3).date;
  for (const d of await fsp.readdir(dir).catch(() => [])) if (DATE_RE.test(d) && d < cutoff) await fsp.rm(path.join(dir, d), { recursive: true, force: true });
}

export function startEngine3WaveChartsJob({ env = process.env, deps, now = () => Date.now(), everyMs = 15000, settleMs = 75000, onBuilt = null, log = console.log } = {}) {
  const st = { enabled: waveChartsEnabled(env), built: 0, errors: 0, lastError: null, lastBuiltAt: null, lastMs: null, marketClosedSkips: 0 };
  const dir = waveChartsDir(env);
  let latest = null, timer = null, running = false, lastBucket = null, lastBar = null;
  async function tickOnce() {
    if (!st.enabled || running) return null;
    const bucket = Math.floor((now() - settleMs) / TEN);
    if (bucket === lastBucket) return null;
    running = true; lastBucket = bucket; // one try per 10-minute close
    const t0 = Date.now();
    try {
      const input = await gather(bucket * TEN, deps);
      const newest = input.barsByTf["10m"].at(-1)?.time ?? null;
      if (newest === null) throw new Error("NO_10M_CANDLES");
      if (latest && newest === lastBar) { st.marketClosedSkips += 1; return null; } // no new candle: market closed
      const { info, png } = await deps.draw(input);
      await save(dir, info, png);
      latest = { info, png }; lastBar = newest;
      st.built += 1; st.lastBuiltAt = new Date().toISOString(); st.lastMs = Date.now() - t0; st.lastError = null;
      await prune(dir, now());
      if (onBuilt) Promise.resolve().then(() => onBuilt(latest)).catch((e) => log(`[engine3-wave-charts] onBuilt error: ${String(e?.message || e).slice(0, 160)}`));
      return latest;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      log(`[engine3-wave-charts] error: ${st.lastError}`);
      return null;
    } finally { running = false; }
  }
  if (st.enabled) { timer = setInterval(() => { tickOnce().catch(() => {}); }, everyMs); timer.unref?.(); }
  return { enabled: st.enabled, tickOnce, latest: () => latest, status: () => ({ ...st }), stop: () => timer && clearInterval(timer) };
}

export function makeEngine3WaveChartsRouter({ env = process.env, job = () => null } = {}) {
  const router = express.Router();
  const base = "/engine3/wave-charts";
  router.use(base, (req, res, next) => (waveChartsEnabled(env) ? next() : res.json({ ok: true, enabled: false, note: "Wave charts are off (ENGINE3_WAVE_CHARTS_ENABLED)." })));
  router.get(`${base}/latest`, (req, res) => {
    const m = job()?.latest?.();
    if (!m) return res.json({ ok: true, enabled: true, status: "NOT_BUILT_YET", job: job()?.status?.() ?? null });
    return res.json({ ok: true, ...m.info, links: Object.fromEntries(WAVE_CHART_NAMES.map((k) => [k, `/api/v1${base}/latest/${k}.png`])), job: job().status() });
  });
  router.get(`${base}/latest/:file`, (req, res) => {
    const name = String(req.params.file).replace(/\.png$/, "");
    const buf = WAVE_CHART_NAMES.includes(name) ? job()?.latest?.()?.png?.[name] : null;
    if (!buf) return res.status(404).json({ ok: false, error: "NO_SUCH_CHART" });
    return res.type("image/png").set("Cache-Control", "no-store").send(Buffer.from(buf));
  });
  router.get(`${base}/saved`, async (req, res) => {
    const date = String(req.query.date || azStamp(Date.now()).date);
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const files = await fsp.readdir(path.join(waveChartsDir(env), date)).catch(() => []);
    return res.json({ ok: true, date, moments: files.filter((f) => f.endsWith(".json")).sort().map((f) => f.slice(0, 4)) });
  });
  router.get(`${base}/saved/:date/:file`, (req, res) => {
    const { date, file } = req.params;
    if (!DATE_RE.test(date) || !FILE_RE.test(file)) return res.status(400).json({ ok: false, error: "BAD_NAME" });
    const f = path.join(waveChartsDir(env), date, file);
    if (!fs.existsSync(f)) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    return res.sendFile(f);
  });
  return router;
}
