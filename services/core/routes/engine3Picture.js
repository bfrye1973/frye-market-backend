// Engine 3 PICTURE — server job + routes (switch ENGINE3_PICTURE_ENABLED, default OFF). Describes only; never trades.
//
// Job: at every completed 10m candle (about 45 s after the close, so the last 1m bar has arrived) it builds the
// Chart Reader's inputs for that exact close time — three pictures (5m close-up, 10m dashboard view, 1h macro), the
// market context, the zone reader story and the command-center numbers — and saves them to the server disk
// (never the repo: licensed data). Point-in-time: only bars that had closed by the 10m close are used.
//
// Routes (under /api/v1):
//   GET /engine3/picture/latest                    meta + stories (JSON)
//   GET /engine3/picture/latest/:view.png|.svg     latest picture (views: closeup5m, dashboard10m, macro1h)
//   GET /engine3/picture/saved?date=YYYY-MM-DD     list of saved moments
//   GET /engine3/picture/saved/:date/:file         one saved file (HHMM.json or HHMM_view.png)
//   GET /engine3/picture/at?at=ISO[&view=..&format=png|svg]  build any past moment on demand (last 3 days of 1m bars)

import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { makePictures, engine3PictureEnabled } from "../logic/engine3/picture/makePictures.js";
import { renderPng } from "../logic/engine3/picture/renderPng.js";
import { renderSvg } from "../logic/engine3/picture/renderSvg.js";
import { marketFromEngine25 } from "../logic/engine3/picture/market.js";
import { readZone } from "../logic/engine3/reader/readZone.js";
import { zoneBufferPoints } from "../logic/engine3/v7/zoneBuffer.js";
import { fetchFuturesBars } from "../providers/futuresOhlcProvider.js";
import { readEngine26ManualImbalanceZones } from "../logic/engine26/readManualImbalanceZones.js";
import { readRecords, recordDir } from "../logic/engine18/engine18LevelRecord.js";

const TEN = 10 * 60000;
const PERSISTENT = "/var/data/replay";
const VIEWS = ["closeup5m", "dashboard10m", "macro1h"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FILE_RE = /^\d{4}(_(closeup5m|dashboard10m|macro1h)\.png|\.json)$/;

export function pictureDir(env = process.env) {
  const explicit = String(env.ENGINE3_PICTURE_DIR || "").trim();
  if (explicit) return explicit;
  return path.join(fs.existsSync(PERSISTENT) ? PERSISTENT : os.tmpdir(), "engine3", "pictures");
}
const azStamp = (ms) => { const d = new Date(ms - 7 * 3600e3).toISOString(); return { date: d.slice(0, 10), hhmm: d.slice(11, 16).replace(":", "") }; };

/** Owner zones within ±150 pts of price (read-only), as {low, high, midline, buffer}. */
export function zonesNear(inventory, price, within = 150) {
  const raw = (inventory?.negotiatedZones?.length ? inventory.negotiatedZones : inventory?.zones) || [];
  const seen = new Set(), out = [];
  for (const z of raw) {
    const low = Number(z.lo), high = Number(z.hi);
    if (!(high > low)) continue;
    const key = `${low}|${high}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (Number.isFinite(price) && (high < price - within || low > price + within)) continue;
    out.push({ low, high, midline: Number.isFinite(Number(z.mid)) ? Number(z.mid) : (low + high) / 2, buffer: zoneBufferPoints(high - low) ?? 0 });
  }
  return out.sort((a, b) => a.low - b.low);
}

/** Engine 18 level record at or before `now` (from the per-minute records on disk). */
export function recordAtOrBefore(records, nowMs) {
  let best = null;
  for (const r of records || []) if (Number.isFinite(r?.t) && r.t * 1000 <= nowMs && (!best || r.t > best.t)) best = r;
  return best;
}

/**
 * Build one moment. deps: { fetchBars(tf, limit) -> bars[], readZones() -> inventory, readE18(nowMs) -> record|null,
 * fetchMarket() -> market|null (live only) }.
 */
export async function buildMoment({ nowMs, deps, live = false }) {
  const [b1, b1h] = await Promise.all([deps.fetchBars("1m", 5000), deps.fetchBars("1h", 400)]);
  const price = [...b1].map((b) => ({ ms: (b.time > 1e12 ? b.time : b.time * 1000), c: b.close })).filter((b) => b.ms + 60000 <= nowMs).at(-1)?.c ?? null;
  const zones = zonesNear(deps.readZones(), price);
  const zone = zones.find((z) => price >= z.low - z.buffer && price <= z.high + z.buffer) || null;
  let reader = null;
  if (zone) { try { reader = readZone({ zone, bars1m: b1, bars5m: [], bars10m: [], price, now: nowMs }); } catch (e) { reader = { ok: false, error: String(e?.message || e) }; } }
  const engine18 = await deps.readE18(nowMs).catch(() => null);
  const market = live && deps.fetchMarket ? await deps.fetchMarket().catch(() => null) : null;
  // Optional Engine 22 wave layer (live only; deps.waveOverlay is set only when ENGINE22_WAVE_OVERLAY_ENABLED is on).
  const waveOverlay = live && deps.waveOverlay ? await Promise.resolve().then(() => deps.waveOverlay(nowMs)).catch(() => null) : null;
  const pics = makePictures({ bars1m: b1, barsByTf: { "1h": b1h }, now: nowMs, price, zones, engine18, reader, market, ...(waveOverlay ? { overlay: waveOverlay } : {}) });
  return { pics, reader, zone, engine18At: engine18?.t ? engine18.t * 1000 : null, ...(waveOverlay ? { waveOverlay } : {}) };
}

export function metaOf(m, base) {
  const url = typeof base === "function" ? base : (v, f) => `${base}/${v}.${f}`;
  const { pics, reader, zone, engine18At } = m;
  return {
    ok: true, schema: "engine3.picture.meta.v1", describesOnly: true, neverCalls: true, asOfMs: pics.asOfMs,
    asOf: new Date(pics.asOfMs).toISOString(), price: pics.price, zone: zone ? { low: zone.low, high: zone.high, midline: zone.midline } : null,
    engine18RecordAt: engine18At, candlesCount: pics.candlesCount,
    story: { context: pics.context.story, reader: reader?.story ?? null, market: pics.market?.story ?? null },
    market: pics.market, context: pics.context, reader,
    ...(m.waveOverlay ? { waveOverlay: m.waveOverlay } : {}),
    views: Object.fromEntries(Object.keys(pics.views).map((v) => [v, { png: url(v, "png"), svg: url(v, "svg"), candles: pics.views[v].candles }])),
  };
}

async function saveMoment(dir, m) {
  const { date, hhmm } = azStamp(m.pics.asOfMs);
  const d = path.join(dir, date);
  await fsp.mkdir(d, { recursive: true });
  for (const [v, x] of Object.entries(m.pics.views)) await fsp.writeFile(path.join(d, `${hhmm}_${v}.png`), renderPng(x.model));
  await fsp.writeFile(path.join(d, `${hhmm}.json`), JSON.stringify(metaOf(m, (v, f) => (f === "png" ? `/api/v1/engine3/picture/saved/${date}/${hhmm}_${v}.png` : null))));
  return { date, hhmm };
}

async function prune(dir, nowMs, keepDays = 7) {
  if (!fs.existsSync(dir)) return;
  const cutoff = azStamp(nowMs - keepDays * 86400e3).date;
  for (const d of await fsp.readdir(dir)) if (DATE_RE.test(d) && d < cutoff) await fsp.rm(path.join(dir, d), { recursive: true, force: true });
}

/** Live dependencies: bars from the provider (cached 50 s), owner zones (read-only), Engine 18 per-minute records, and
 * the command-center numbers from this server's own Engine 25 + market-meter routes. */
export function defaultPictureDeps({ env = process.env, port = env.PORT || 3000, fetchImpl = globalThis.fetch } = {}) {
  const cache = new Map();
  return {
    async fetchBars(tf, limit) {
      const c = cache.get(tf);
      if (c && Date.now() - c.at < 50000) return c.bars;
      const r = await fetchFuturesBars({ symbol: "ES", timeframe: tf, limit });
      cache.set(tf, { at: Date.now(), bars: r.bars || [] });
      return r.bars || [];
    },
    readZones: () => readEngine26ManualImbalanceZones(),
    async readE18(nowMs) {
      const sec = Math.floor(nowMs / 1000);
      const { records } = await readRecords(recordDir(env), { from: sec - 1800, to: sec, limit: 5000 });
      return recordAtOrBefore(records, nowMs);
    },
    async fetchMarket() {
      const base = `http://127.0.0.1:${port}/api/v1`;
      const [e25, meter] = await Promise.all([
        fetchImpl(`${base}/engine25/full-dashboard`).then((r) => r.json()),
        fetchImpl(`${base}/futures/market-meter?symbol=ES`).then((r) => r.json()).catch(() => null),
      ]);
      return marketFromEngine25(e25, meter);
    },
  };
}

/** The job. Returns {enabled, stop, tickOnce, status, latest}. Never throws into the caller. */
export function startEngine3PictureJob({ env = process.env, deps, now = () => Date.now(), everyMs = 30000, settleMs = 45000, log = console.log, onBuilt = null } = {}) {
  const st = { enabled: engine3PictureEnabled(env), dir: pictureDir(env), lastBucket: null, built: 0, errors: 0, lastError: null, lastBuiltAt: null, lastMs: null };
  let latest = null, timer = null, running = false;
  async function tickOnce() {
    if (!st.enabled || running) return null;
    const t = now(), bucket = Math.floor((t - settleMs) / TEN);
    if (bucket === st.lastBucket) return null;
    running = true;
    const started = Date.now();
    try {
      const m = await buildMoment({ nowMs: bucket * TEN, deps, live: true }); // the 10m close that happened settleMs ago
      latest = m;
      await saveMoment(st.dir, m);
      st.lastBucket = bucket; st.built += 1; st.lastBuiltAt = new Date().toISOString(); st.lastMs = Date.now() - started; st.lastError = null;
      if (st.built === 1 || st.built % 6 === 0) await prune(st.dir, t);
      // Chart Reader (shadow) reads the new pictures in the background; the picture job never waits for it.
      if (onBuilt) Promise.resolve().then(() => onBuilt(m)).catch((e) => log(`[engine3-picture] onBuilt error: ${String(e?.message || e).slice(0, 160)}`));
      return m;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      st.lastBucket = bucket; // one try per 10m close; the next close tries again
      log(`[engine3-picture] error: ${st.lastError}`);
      return null;
    } finally { running = false; }
  }
  /** Extra moment now (owner Dec 10 14:42: an Engine 22 alert wakes the Chart Reader). Latest completed minute, saved, then onBuilt. */
  async function wakeNow(reason = "WAKE") {
    if (!st.enabled) return null;
    const minute = Math.floor((now() - settleMs) / 60000) * 60000;
    const m = await buildMoment({ nowMs: minute, deps, live: true });
    m.wake = reason;
    latest = m;
    await saveMoment(st.dir, m);
    st.wakes = (st.wakes || 0) + 1;
    if (onBuilt) Promise.resolve().then(() => onBuilt(m)).catch((e) => log(`[engine3-picture] onBuilt error: ${String(e?.message || e).slice(0, 160)}`));
    return m;
  }
  if (st.enabled) { timer = setInterval(() => { tickOnce().catch(() => {}); }, everyMs); timer.unref?.(); }
  return { enabled: st.enabled, deps, stop: () => timer && clearInterval(timer), tickOnce, wakeNow, status: () => ({ ...st }), latest: () => latest };
}

export function makeEngine3PictureRouter({ env = process.env, job: jobOrGetter = null, deps = null } = {}) {
  const router = express.Router();
  const getJob = () => (typeof jobOrGetter === "function" ? jobOrGetter() : jobOrGetter);
  const off = (res) => res.json({ ok: true, enabled: false, note: "Engine 3 pictures are off (ENGINE3_PICTURE_ENABLED)." });
  const sendView = (res, model, format) => {
    if (format === "svg") return res.type("image/svg+xml").send(renderSvg(model));
    return res.type("image/png").set("Cache-Control", "no-store").send(renderPng(model));
  };
  router.get("/engine3/picture/latest", (req, res) => {
    if (!engine3PictureEnabled(env)) return off(res);
    const m = getJob()?.latest?.();
    if (!m) return res.json({ ok: true, enabled: true, status: "NOT_BUILT_YET", job: getJob()?.status?.() ?? null });
    return res.json({ ...metaOf(m, "/api/v1/engine3/picture/latest"), job: getJob().status() });
  });
  router.get("/engine3/picture/latest/:file", (req, res) => {
    if (!engine3PictureEnabled(env)) return off(res);
    const [view, format] = String(req.params.file).split(".");
    const m = getJob()?.latest?.();
    if (!m || !VIEWS.includes(view) || !m.pics.views[view]) return res.status(404).json({ ok: false, error: "NO_SUCH_PICTURE" });
    return sendView(res, m.pics.views[view].model, format);
  });
  router.get("/engine3/picture/saved", async (req, res) => {
    if (!engine3PictureEnabled(env)) return off(res);
    const date = String(req.query.date || azStamp(Date.now()).date);
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const d = path.join(pictureDir(env), date);
    const files = fs.existsSync(d) ? (await fsp.readdir(d)).filter((f) => f.endsWith(".json")).sort() : [];
    return res.json({ ok: true, date, moments: files.map((f) => f.slice(0, 4)) });
  });
  router.get("/engine3/picture/saved/:date/:file", (req, res) => {
    if (!engine3PictureEnabled(env)) return off(res);
    const { date, file } = req.params;
    if (!DATE_RE.test(date) || !FILE_RE.test(file)) return res.status(400).json({ ok: false, error: "BAD_NAME" });
    const f = path.join(pictureDir(env), date, file);
    if (!fs.existsSync(f)) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    return res.sendFile(f);
  });
  router.get("/engine3/picture/at", async (req, res) => {
    if (!engine3PictureEnabled(env)) return off(res);
    const at = Date.parse(String(req.query.at || ""));
    if (!Number.isFinite(at) || at > Date.now() || at < Date.now() - 3 * 86400e3) return res.status(400).json({ ok: false, error: "at must be an ISO time within the last 3 days" });
    try {
      const m = await buildMoment({ nowMs: at, deps: deps || getJob()?.deps, live: false });
      const view = String(req.query.view || "");
      if (view) {
        if (!m.pics.views[view]) return res.status(404).json({ ok: false, error: "NO_SUCH_VIEW" });
        return sendView(res, m.pics.views[view].model, String(req.query.format || "png"));
      }
      const q = encodeURIComponent(new Date(at).toISOString());
      return res.json(metaOf(m, (v, f) => `/api/v1/engine3/picture/at?at=${q}&view=${v}&format=${f}`));
    } catch (e) {
      return res.status(500).json({ ok: false, error: String(e?.message || e).slice(0, 200) });
    }
  });
  return router;
}
