// Engine 3 MARKET READER — the AI that reads the cockpit numbers every 10 minutes during all ES futures hours and says
// whether the broad market confirms or diverges from ES (rulebook ENGINE3.md §0d, playbook docs/engine3/market/MARKET_READER.md).
// Owner Dec 11 2026 10:58–11:00 AZ. SHADOW: its read is saved and shown, it changes nothing in trading.
// Switch ENGINE3_MARKET_READER_ENABLED (default OFF); needs ENGINE3_PICTURE_ENABLED (it runs on the 10m picture moment)
// and ANTHROPIC_API_KEY (Render env only). Runaway caps: ENGINE3_MARKET_READER_MAX_PER_DAY (default 200),
// ENGINE3_MARKET_READER_MAX_USD_PER_DAY (default 15). Text only (no pictures), so a read costs about 1–3 cents.
// Fails safe: any error or cap = no read; nothing waits for it.
//
// Routes (under /api/v1):
//   GET /engine3/market-reader/latest              the latest read + budget
//   GET /engine3/market-reader/saved?date=         reads saved that day (HHMM list)
//   GET /engine3/market-reader/saved/:date/:hhmm   one saved read

import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callClaude, costUsd } from "./engine3ChartReader.js";
import { pictureDir } from "./engine3Picture.js";
import { trimDoc } from "../logic/engine3/chartReader/prompt.js";
import { marketFacts, engineFacts, changesSince, factLines } from "../logic/engine3/marketReader/inputs.js";
import { SYSTEM_PROMPT, buildUserText, checkMarketRead, MARKET_READER_VERSION } from "../logic/engine3/marketReader/prompt.js";

const ON = new Set(["yes", "true", "on", "1"]);
export const marketReaderEnabled = (env = process.env) => ON.has(String(env?.ENGINE3_MARKET_READER_ENABLED ?? "").trim().toLowerCase());
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../docs/engine3/market");
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, HHMM_RE = /^\d{4}$/;
const azStamp = (ms) => { const d = new Date(ms - 7 * 3600e3).toISOString(); return { date: d.slice(0, 10), hhmm: d.slice(11, 16).replace(":", "") }; };

/**
 * deps: fetchJson(path) -> JSON from this server's /api/v1 (or absolute path starting with "/live/"),
 *       readNode() -> strategies["intraday_scalp@10m"] of the latest strategy snapshot (or null).
 */
export function makeMarketReader({ env = process.env, deps = {}, fetchImpl = globalThis.fetch, now = () => Date.now(), log = console.log, readDocs = null } = {}) {
  const model = String(env.ENGINE3_MARKET_READER_MODEL || "claude-sonnet-5-5");
  const maxPerDay = Number(env.ENGINE3_MARKET_READER_MAX_PER_DAY || 200); // one read per 10m close is ~140 a day
  const maxUsdPerDay = Number(env.ENGINE3_MARKET_READER_MAX_USD_PER_DAY || 15);
  const effort = ["low", "medium", "high"].includes(String(env.ENGINE3_MARKET_READER_EFFORT || "").toLowerCase()) ? String(env.ENGINE3_MARKET_READER_EFFORT).toLowerCase() : "medium";
  const st = { enabled: marketReaderEnabled(env), keyPresent: !!env.ANTHROPIC_API_KEY, model, effort, day: null, readsToday: 0, usdToday: 0, reads: 0, rejected: 0, errors: 0, skippedBudget: 0, lastError: null, lastMs: null };
  let latest = null, prevFacts = null, running = false;
  const docs = readDocs || (() => ({
    examples: fs.existsSync(path.join(DOCS, "EXAMPLES.md")) ? fs.readFileSync(path.join(DOCS, "EXAMPLES.md"), "utf8") : "",
    lessons: fs.existsSync(path.join(DOCS, "LESSONS.md")) ? fs.readFileSync(path.join(DOCS, "LESSONS.md"), "utf8") : "",
  }));

  /** One read at the 10m picture moment m (alert wake-up moments are skipped: owner asked for every 10 minutes). Never throws. */
  async function onPicture(m, { save = true } = {}) {
    if (!st.enabled || !st.keyPresent || running || m?.wake) return null;
    const day = azStamp(now()).date;
    if (st.day !== day) { st.day = day; st.readsToday = 0; st.usdToday = 0; }
    if (st.readsToday >= maxPerDay || st.usdToday >= maxUsdPerDay) { st.skippedBudget += 1; return null; }
    running = true;
    const started = Date.now();
    try {
      const asOfMs = m?.pics?.asOfMs ?? now();
      const [e25, meter, hourly] = await Promise.all([
        deps.fetchJson("/engine25/full-dashboard").catch(() => null),
        deps.fetchJson("/futures/market-meter?symbol=ES").catch(() => null),
        deps.fetchJson("/live/hourly").catch(() => null),
      ]);
      const facts = marketFacts({ e25, meter, hourly, nowMs: asOfMs });
      const eng = engineFacts(await Promise.resolve(deps.readNode?.()).catch(() => null));
      if (eng.price === null && Number.isFinite(m?.pics?.price)) eng.price = m.pics.price;
      const changes = changesSince(prevFacts, facts);
      const lines = factLines(facts, eng, changes, m?.pics?.context?.story ?? []);
      const d = docs();
      const text = buildUserText({ lines, asOf: new Date(asOfMs).toISOString(), examples: trimDoc(d.examples), lessons: trimDoc(d.lessons) });
      const r = await callClaude({ apiKey: env.ANTHROPIC_API_KEY, model, system: SYSTEM_PROMPT, images: [], text, fetchImpl, effort, maxTokens: 8000 });
      const usd = costUsd(model, r.usage);
      st.readsToday += 1; st.usdToday += usd; st.reads += 1; st.lastMs = Date.now() - started; st.lastError = null;
      const check = !String(r.text || "").trim()
        ? { ok: false, status: "REJECTED", reasons: [r.stopReason === "max_tokens" ? "NO_ANSWER_RAN_OUT_OF_TOKENS" : "NO_ANSWER"], read: null, unsupportedNumbers: [] }
        : checkMarketRead(r.text, { factsText: text });
      if (!check.ok) st.rejected += 1;
      prevFacts = facts;
      const rec = {
        schema: "engine3.marketReader.read.v1", version: MARKET_READER_VERSION, shadow: true, describesOnly: true, changesTrading: false,
        asOfMs, asOf: new Date(asOfMs).toISOString(), price: eng.price, zone: eng.zone,
        model: r.model, usage: r.usage, usd: Math.round(usd * 10000) / 10000,
        status: check.status, reasons: check.reasons, unsupportedNumbers: check.unsupportedNumbers, read: check.read,
        facts, engines: eng, changes,
        raw: check.ok ? undefined : String(r.text).slice(0, 4000),
      };
      latest = rec;
      if (save) {
        const { date, hhmm } = azStamp(asOfMs);
        const dir = path.join(pictureDir(env), date);
        await fsp.mkdir(dir, { recursive: true });
        await fsp.writeFile(path.join(dir, `${hhmm}_market.json`), JSON.stringify(rec));
      }
      return rec;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      log(`[engine3-market-reader] error: ${st.lastError}`);
      return null;
    } finally { running = false; }
  }
  return { onPicture, status: () => ({ ...st, maxPerDay, maxUsdPerDay, usdToday: Math.round(st.usdToday * 100) / 100 }), latest: () => latest };
}

/** Server deps: this server's own routes and the ES strategy snapshot file. */
export function defaultMarketReaderDeps({ port, fetchImpl = globalThis.fetch, snapshotFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data/strategy-snapshot-es.json") } = {}) {
  return {
    fetchJson: (p) => fetchImpl(p.startsWith("/live/") ? `http://127.0.0.1:${port}${p}` : `http://127.0.0.1:${port}/api/v1${p}`).then((r) => r.json()),
    readNode: async () => {
      try { return JSON.parse(await fsp.readFile(snapshotFile, "utf8"))?.strategies?.["intraday_scalp@10m"] ?? null; } catch { return null; }
    },
  };
}

export function makeEngine3MarketReaderRouter({ env = process.env, reader: readerOrGetter = null } = {}) {
  const router = express.Router();
  const getReader = () => (typeof readerOrGetter === "function" ? readerOrGetter() : readerOrGetter);
  const off = (res) => res.json({ ok: true, enabled: false, note: "Market Reader is off (ENGINE3_MARKET_READER_ENABLED)." });
  router.get("/engine3/market-reader/latest", (req, res) => {
    if (!marketReaderEnabled(env)) return off(res);
    const r = getReader();
    return res.json({ ok: true, enabled: true, status: r?.status?.() ?? null, read: r?.latest?.() ?? null });
  });
  router.get("/engine3/market-reader/saved", async (req, res) => {
    if (!marketReaderEnabled(env)) return off(res);
    const date = String(req.query.date || azStamp(Date.now()).date);
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const d = path.join(pictureDir(env), date);
    const files = fs.existsSync(d) ? (await fsp.readdir(d)).filter((f) => /^\d{4}_market\.json$/.test(f)).sort() : [];
    return res.json({ ok: true, date, reads: files.map((f) => f.slice(0, 4)) });
  });
  router.get("/engine3/market-reader/saved/:date/:hhmm", async (req, res) => {
    if (!marketReaderEnabled(env)) return off(res);
    const { date, hhmm } = req.params;
    if (!DATE_RE.test(date) || !HHMM_RE.test(hhmm)) return res.status(400).json({ ok: false, error: "BAD_NAME" });
    const f = path.join(pictureDir(env), date, `${hhmm}_market.json`);
    if (!fs.existsSync(f)) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    return res.type("application/json").send(await fsp.readFile(f, "utf8"));
  });
  return router;
}
