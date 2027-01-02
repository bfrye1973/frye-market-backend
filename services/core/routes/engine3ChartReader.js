// Engine 3 CHART READER — the AI that looks at the pictures at every 10m close (rulebook §0b, playbook
// docs/engine3/CHART_READER.md). SHADOW: its read is saved and shown, it changes nothing in trading.
// Switch ENGINE3_CHART_READER_ENABLED (default OFF); also needs ENGINE3_PICTURE_ENABLED and ANTHROPIC_API_KEY (Render env only).
// Owner approved the cost Dec 10 2026 (~$60/month). Runaway caps only (owner Dec 10 12:37: don't limit while training): ENGINE3_CHART_READER_MAX_PER_DAY (default 300)
// and ENGINE3_CHART_READER_MAX_USD_PER_DAY (default 50). Fails safe: any error or cap = no read; nothing waits for it.
//
// Routes (under /api/v1):
//   GET /engine3/chart-reader/latest              the latest read + conflict flag + budget
//   GET /engine3/chart-reader/saved?date=         reads saved that day (HHMM list)
//   GET /engine3/chart-reader/saved/:date/:hhmm   one saved read

import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SYSTEM_PROMPT, buildUserText, trimDoc, CHART_READER_VERSION } from "../logic/engine3/chartReader/prompt.js";
import { checkRead } from "../logic/engine3/chartReader/parseRead.js";
import { renderPng } from "../logic/engine3/picture/renderPng.js";
import { pictureDir, metaOf } from "./engine3Picture.js";

const ON = new Set(["yes", "true", "on", "1"]);
export const chartReaderEnabled = (env = process.env) => ON.has(String(env?.ENGINE3_CHART_READER_ENABLED ?? "").trim().toLowerCase());
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../docs/engine3/chart");
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, HHMM_RE = /^\d{4}$/;
// USD per million tokens (input, output). Unknown model -> the Sonnet price (conservative enough for the cap).
export const PRICES = { "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5], "claude-opus-5-5": [4, 20] };
export const costUsd = (model, usage) => {
  const [i, o] = PRICES[model] || PRICES["claude-sonnet-5-5"];
  return ((usage?.input_tokens || 0) * i + (usage?.output_tokens || 0) * o) / 1e6;
};
const azStamp = (ms) => { const d = new Date(ms - 7 * 3600e3).toISOString(); return { date: d.slice(0, 10), hhmm: d.slice(11, 16).replace(":", "") }; };

/** One call to the Claude Messages API with the pictures (PNG) and the facts text. */
export async function callClaude({ apiKey, model, system, images, text, fetchImpl = globalThis.fetch, timeoutMs = 240000, maxTokens = 16000, effort = "high" }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ctl.signal,
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        // Thinking tokens count toward max_tokens (Dec 10 first live read spent all 1200 on thinking and wrote nothing).
        // Owner Dec 10 12:37: "dont put limits right now how much to talk" — high effort, room to think and answer.
        model, max_tokens: maxTokens, system, output_config: { effort },
        messages: [{ role: "user", content: [...images.map((b) => ({ type: "image", source: { type: "base64", media_type: "image/png", data: b.toString("base64") } })), { type: "text", text }] }],
      }),
    });
    const body = await r.json().catch(() => null);
    // The API's own error message (no key or request content in it) goes to the log, so a 400 says WHY (e.g. credit / usage limit,
    // bad parameter). The thrown code stays the same short form the saved reads and alerts already use.
    if (!r.ok) {
      const why = String(body?.error?.message ?? "").replace(/\s+/g, " ").slice(0, 300);
      if (why) console.warn(`[anthropic] HTTP ${r.status} ${body?.error?.type ?? ""}: ${why}`);
      throw new Error(`ANTHROPIC_HTTP_${r.status}${body?.error?.type ? `_${body.error.type}` : ""}`);
    }
    return { text: (body?.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n"), usage: body?.usage || {}, model: body?.model || model, stopReason: body?.stop_reason ?? null };
  } finally { clearTimeout(timer); }
}

/** Price range shown on the pictures (for the invented-number check). */
function pictureRange(pics) {
  let lo = Infinity, hi = -Infinity;
  for (const v of Object.values(pics.views)) for (const it of v.model.items) if (it.t === "text" && /^\d{4}(\.\d+)?$/.test(String(it.s))) { lo = Math.min(lo, Number(it.s)); hi = Math.max(hi, Number(it.s)); }
  return Number.isFinite(lo) ? { lo, hi } : { lo: null, hi: null };
}

export function makeChartReader({ env = process.env, fetchImpl = globalThis.fetch, now = () => Date.now(), log = console.log, readDocs = null } = {}) {
  const model = String(env.ENGINE3_CHART_READER_MODEL || "claude-sonnet-5-5");
  const maxPerDay = Number(env.ENGINE3_CHART_READER_MAX_PER_DAY || 300); // one read per 10m close is ~140 a day
  const maxUsdPerDay = Number(env.ENGINE3_CHART_READER_MAX_USD_PER_DAY || 50); // owner Dec 10: don't limit while training; this only stops a runaway
  const effort = ["low", "medium", "high"].includes(String(env.ENGINE3_CHART_READER_EFFORT || "").toLowerCase()) ? String(env.ENGINE3_CHART_READER_EFFORT).toLowerCase() : "high";
  const st = { enabled: chartReaderEnabled(env), keyPresent: !!env.ANTHROPIC_API_KEY, model, effort, day: null, readsToday: 0, usdToday: 0, reads: 0, rejected: 0, errors: 0, skippedBudget: 0, lastError: null, lastMs: null };
  let latest = null, running = false;
  const docs = readDocs || (() => ({
    examples: fs.existsSync(path.join(DOCS, "EXAMPLES.md")) ? fs.readFileSync(path.join(DOCS, "EXAMPLES.md"), "utf8") : "",
    lessons: fs.existsSync(path.join(DOCS, "LESSONS.md")) ? fs.readFileSync(path.join(DOCS, "LESSONS.md"), "utf8") : "",
  }));

  /** Read one picture moment. Returns the saved record or null. Never throws. */
  async function onPicture(m, { save = true } = {}) {
    if (!st.enabled || !st.keyPresent || running) return null;
    const day = azStamp(now()).date;
    if (st.day !== day) { st.day = day; st.readsToday = 0; st.usdToday = 0; }
    if (st.readsToday >= maxPerDay || st.usdToday >= maxUsdPerDay) { st.skippedBudget += 1; return null; }
    running = true;
    const started = Date.now();
    try {
      const meta = metaOf(m, "");
      const d = docs();
      const text = buildUserText({ meta, examples: trimDoc(d.examples), lessons: trimDoc(d.lessons) });
      const images = ["closeup5m", "dashboard10m", "macro1h"].filter((v) => m.pics.views[v]).map((v) => renderPng(m.pics.views[v].model));
      const r = await callClaude({ apiKey: env.ANTHROPIC_API_KEY, model, system: SYSTEM_PROMPT, images, text, fetchImpl, effort });
      const usd = costUsd(model, r.usage);
      st.readsToday += 1; st.usdToday += usd; st.reads += 1; st.lastMs = Date.now() - started; st.lastError = null;
      const { lo, hi } = pictureRange(m.pics);
      const check = !String(r.text || "").trim()
        ? { ok: false, status: "REJECTED", reasons: [r.stopReason === "max_tokens" ? "NO_ANSWER_RAN_OUT_OF_TOKENS" : "NO_ANSWER"], read: null, conflict: null, unsupportedNumbers: [] }
        : checkRead(r.text, { factsText: text, lo, hi, codeHolder: meta.reader?.midline?.holder?.side ?? null });
      if (!check.ok) st.rejected += 1;
      const rec = {
        schema: "engine3.chartReader.read.v1", version: CHART_READER_VERSION, shadow: true, describesOnly: true, changesTrading: false,
        asOfMs: m.pics.asOfMs, asOf: new Date(m.pics.asOfMs).toISOString(), price: m.pics.price, zone: meta.zone, wake: m.wake ?? null,
        model: r.model, usage: r.usage, usd: Math.round(usd * 10000) / 10000,
        status: check.status, reasons: check.reasons, unsupportedNumbers: check.unsupportedNumbers,
        read: check.read, conflict: check.conflict, codeHolder: meta.reader?.midline?.holder ?? null,
        raw: check.ok ? undefined : String(r.text).slice(0, 4000),
      };
      latest = rec;
      if (save) {
        const { date, hhmm } = azStamp(m.pics.asOfMs);
        const dir = path.join(pictureDir(env), date);
        await fsp.mkdir(dir, { recursive: true });
        await fsp.writeFile(path.join(dir, `${hhmm}_read.json`), JSON.stringify(rec));
      }
      return rec;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      log(`[engine3-chart-reader] error: ${st.lastError}`);
      return null;
    } finally { running = false; }
  }
  return { onPicture, status: () => ({ ...st, maxPerDay, maxUsdPerDay, usdToday: Math.round(st.usdToday * 100) / 100 }), latest: () => latest };
}

export function makeEngine3ChartReaderRouter({ env = process.env, reader: readerOrGetter = null } = {}) {
  const router = express.Router();
  const getReader = () => (typeof readerOrGetter === "function" ? readerOrGetter() : readerOrGetter);
  const off = (res) => res.json({ ok: true, enabled: false, note: "Chart Reader is off (ENGINE3_CHART_READER_ENABLED)." });
  router.get("/engine3/chart-reader/latest", (req, res) => {
    if (!chartReaderEnabled(env)) return off(res);
    const r = getReader();
    return res.json({ ok: true, enabled: true, status: r?.status?.() ?? null, read: r?.latest?.() ?? null });
  });
  router.get("/engine3/chart-reader/saved", async (req, res) => {
    if (!chartReaderEnabled(env)) return off(res);
    const date = String(req.query.date || azStamp(Date.now()).date);
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const d = path.join(pictureDir(env), date);
    const files = fs.existsSync(d) ? (await fsp.readdir(d)).filter((f) => /^\d{4}_read\.json$/.test(f)).sort() : [];
    return res.json({ ok: true, date, reads: files.map((f) => f.slice(0, 4)) });
  });
  router.get("/engine3/chart-reader/saved/:date/:hhmm", async (req, res) => {
    if (!chartReaderEnabled(env)) return off(res);
    const { date, hhmm } = req.params;
    if (!DATE_RE.test(date) || !HHMM_RE.test(hhmm)) return res.status(400).json({ ok: false, error: "BAD_NAME" });
    const f = path.join(pictureDir(env), date, `${hhmm}_read.json`);
    if (!fs.existsSync(f)) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    return res.type("application/json").send(await fsp.readFile(f, "utf8"));
  });
  return router;
}
