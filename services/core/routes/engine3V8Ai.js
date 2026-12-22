// Engine 3 v8 — the AI CALLER (docs/engines/ENGINE3.md §00 Layer 2; owner Dec 18 13:12 AZ: "i agree with a lets do that").
// At each 10m picture moment, when Engine 3 v8 says price is at a zone, the AI makes the full call (LONG / SHORT / WAIT) from
// v8's facts + the chart pictures, choosing only from what the cage allows. SHADOW: saved and shown next to the code's call;
// it changes nothing in trading. Cost approved by Brian Dec 18 (~$0.04 a read, ~$1–3 a day); caps stop a runaway.
// Switch ENGINE3_V8_AI_ENABLED (default OFF); also needs ENGINE3_V8_ENABLED, ENGINE3_PICTURE_ENABLED and ANTHROPIC_API_KEY.
//
// Routes (under /api/v1):
//   GET /engine3/v8/ai/latest            the latest AI call + the code's call at that moment + budget
//   GET /engine3/v8/ai/day?date=         every AI call that day with the code's call next to it (agree / disagree)

import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SYSTEM_PROMPT, buildUserText, choicesOf, trimDoc, AI_CALLER_VERSION, AI_CALL_SCHEMA } from "../logic/engine3/v8/ai/prompt.js";
import { checkCall } from "../logic/engine3/v8/ai/parseCall.js";
import { engine3V8Enabled } from "../logic/engine3/v8/decide.js";
import { v8Dir, azDate } from "../logic/engine3/v8/v8Store.js";
import { readV8FromSnapshot } from "./engine3V8.js";
import { callClaude, costUsd } from "./engine3ChartReader.js";
import { renderPng } from "../logic/engine3/picture/renderPng.js";
import { esMasterFacts } from "../logic/engine3/v8/ai/esMaster.js";

const ON = new Set(["yes", "true", "on", "1"]);
export const engine3V8AiEnabled = (env = process.env) => ON.has(String(env?.ENGINE3_V8_AI_ENABLED ?? "").trim().toLowerCase());
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../docs/engine3/v8ai");
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIN = 60000;
const hhmmAz = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(11, 16).replace(":", "");

/** ES Master readings of the last ~6 days from our own history route. A slow or failed read never stops the call: the bot is told "not read". */
export async function readEsMasterRows({ env = process.env, fetchImpl = globalThis.fetch, nowMs = Date.now(), timeoutMs = 8000 } = {}) {
  const base = String(env.CORE_BASE_URL || `http://127.0.0.1:${Number(env.PORT) || 8080}`).replace(/\/+$/, "");
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${base}/api/v1/futures/es-master-history?from=${new Date(nowMs - 6 * 86400e3).toISOString()}`, { headers: { accept: "application/json" }, signal: ac.signal });
    const j = res.ok ? await res.json() : null;
    return Array.isArray(j?.rows) ? j.rows : [];
  } catch { return []; } finally { clearTimeout(t); }
}

/** Is this v8 record one the AI should call on? (at the zone, healthy, fresh for this picture moment) */
export function shouldCall(record, pictureAsOfMs) {
  if (!record || record.schema !== "engine3.v8.record.v1") return { yes: false, why: "NO_V8_RECORD" };
  if (record.healthy !== true) return { yes: false, why: "V8_NOT_HEALTHY" };
  const atZone = (record.cage?.locks ?? []).find((l) => l.name === "AT_THE_ZONE")?.pass === true;
  if (!atZone) return { yes: false, why: "NOT_AT_A_ZONE" };
  if (Number.isFinite(pictureAsOfMs) && Math.abs(pictureAsOfMs - Number(record.asOfMs)) > 15 * MIN) return { yes: false, why: "V8_RECORD_NOT_FROM_THIS_MOMENT" };
  return { yes: true, why: null };
}

export function makeEngine3V8AiCaller({ env = process.env, fetchImpl = globalThis.fetch, readRecord = () => readV8FromSnapshot().record, log = console.log, readDocs = null, readEsMaster = () => readEsMasterRows({ env }), esMasterRetryMs = 5000 } = {}) {
  const model = String(env.ENGINE3_V8_AI_MODEL || "claude-sonnet-5-5");
  const maxPerDay = Number(env.ENGINE3_V8_AI_MAX_PER_DAY || 150); // at zones only; one per 10m close
  const maxUsdPerDay = Number(env.ENGINE3_V8_AI_MAX_USD_PER_DAY || 10); // owner OK ~$1–3/day; this only stops a runaway
  const effort = ["low", "medium", "high"].includes(String(env.ENGINE3_V8_AI_EFFORT || "").toLowerCase()) ? String(env.ENGINE3_V8_AI_EFFORT).toLowerCase() : "high";
  const st = { enabled: engine3V8AiEnabled(env) && engine3V8Enabled(env), keyPresent: !!env.ANTHROPIC_API_KEY, model, effort, day: null,
    callsToday: 0, usdToday: 0, calls: 0, invalid: 0, errors: 0, skipped: {}, lastError: null, lastMs: null };
  let latest = null, running = false;
  const docs = readDocs || (() => ({
    examples: fs.existsSync(path.join(DOCS, "EXAMPLES.md")) ? fs.readFileSync(path.join(DOCS, "EXAMPLES.md"), "utf8") : "",
    lessons: fs.existsSync(path.join(DOCS, "LESSONS.md")) ? fs.readFileSync(path.join(DOCS, "LESSONS.md"), "utf8") : "",
  }));
  const skip = (why) => { st.skipped[why] = (st.skipped[why] || 0) + 1; return null; };

  /** One picture moment (from the Engine 3 picture job). Returns the saved call or null. Never throws. */
  async function onPicture(m, { save = true } = {}) {
    if (!st.enabled || !st.keyPresent) return null;
    if (running) return skip("BUSY");
    const pAsOf = Number(m?.pics?.asOfMs);
    let record = null;
    try { record = readRecord(); } catch { record = null; }
    const gate = shouldCall(record, pAsOf);
    if (!gate.yes) return skip(gate.why);
    const day = azDate(pAsOf || Date.now());
    if (st.day !== day) { st.day = day; st.callsToday = 0; st.usdToday = 0; }
    if (st.callsToday >= maxPerDay || st.usdToday >= maxUsdPerDay) return skip("BUDGET_CAP");
    running = true;
    const started = Date.now();
    try {
      const d = docs();
      const choices = choicesOf(record);
      let esMaster = null;
      // the history route answers with what it has and refreshes in the background: when that was too old, ask once more
      for (let k = 0; k < 2 && !esMaster; k++) {
        if (k) await new Promise((ok) => setTimeout(ok, esMasterRetryMs));
        try { esMaster = esMasterFacts(await readEsMaster(), Number(record.asOfMs)); } catch { esMaster = null; }
      }
      const text = buildUserText({ record, examples: trimDoc(d.examples), lessons: trimDoc(d.lessons), esMaster });
      const views = m?.pics?.views ?? {};
      const images = ["closeup5m", "dashboard10m", "macro1h"].filter((v) => views[v]).map((v) => renderPng(views[v].model));
      const r = await callClaude({ apiKey: env.ANTHROPIC_API_KEY, model, system: SYSTEM_PROMPT, images, text, fetchImpl, effort, maxTokens: 8000 });
      const usd = costUsd(model, r.usage);
      st.callsToday += 1; st.usdToday += usd; st.calls += 1; st.lastMs = Date.now() - started; st.lastError = null;
      const check = String(r.text || "").trim() ? checkCall(r.text, choices)
        : { ok: false, status: "REJECTED", call: "WAIT", side: null, exception: null, read: null, reasons: [r.stopReason === "max_tokens" ? "NO_ANSWER_RAN_OUT_OF_TOKENS" : "NO_ANSWER"] };
      if (!check.ok) st.invalid += 1;
      const codeCall = record.call ?? "WAIT";
      const rec = {
        schema: AI_CALL_SCHEMA, version: AI_CALLER_VERSION, shadow: true, changesTrading: false,
        asOfMs: record.asOfMs, asOf: record.asOf, pictureAsOfMs: pAsOf || null, zone: record.zone, identity: record.identity ?? null, price: record.facts?.price ?? null,
        esMaster, choices, aiCall: check.call, aiSide: check.side, aiException: check.exception, status: check.status, reasons: check.reasons, read: check.read,
        codeCall, agree: check.call === codeCall, model: r.model, usage: r.usage, usd: Math.round(usd * 10000) / 10000,
        raw: check.ok ? undefined : String(r.text || "").slice(0, 4000),
      };
      latest = rec;
      if (save) {
        const dir = path.join(v8Dir(env), "ai", day);
        await fsp.mkdir(dir, { recursive: true });
        await fsp.writeFile(path.join(dir, `${hhmmAz(record.asOfMs)}.json`), JSON.stringify(rec));
      }
      return rec;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      log(`[engine3-v8-ai] error: ${st.lastError}`);
      return null;
    } finally { running = false; }
  }
  return { onPicture, status: () => ({ ...st, maxPerDay, maxUsdPerDay, usdToday: Math.round(st.usdToday * 100) / 100 }), latest: () => latest };
}

export function makeEngine3V8AiRouter({ env = process.env, caller: callerOrGetter = null } = {}) {
  const router = express.Router();
  const getCaller = () => (typeof callerOrGetter === "function" ? callerOrGetter() : callerOrGetter);
  router.get("/engine3/v8/ai/latest", (req, res) => {
    if (!engine3V8AiEnabled(env)) return res.json({ ok: true, enabled: false, note: "Engine 3 v8 AI caller is off (ENGINE3_V8_AI_ENABLED)." });
    const c = getCaller();
    return res.json({ ok: true, enabled: true, shadow: true, status: c?.status?.() ?? null, call: c?.latest?.() ?? null });
  });
  router.get("/engine3/v8/ai/day", async (req, res) => {
    const date = String(req.query.date || azDate(Date.now()));
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const dir = path.join(v8Dir(env), "ai", date);
    const files = fs.existsSync(dir) ? (await fsp.readdir(dir)).filter((f) => /^\d{4}\.json$/.test(f)).sort() : [];
    const calls = [];
    for (const f of files) { try { calls.push(JSON.parse(await fsp.readFile(path.join(dir, f), "utf8"))); } catch { /* skip a bad file */ } }
    const slim = calls.map((c) => ({ hhmm: hhmmAz(c.asOfMs), zone: c.zone ? `${c.zone.low}-${c.zone.high}` : null, price: c.price, ai: c.aiCall, exception: c.aiException,
      code: c.codeCall, agree: c.agree, status: c.status, confidence: c.read?.confidence ?? null, reason: c.read?.reason ?? null }));
    return res.json({ ok: true, date, shadow: true, calls: slim.length, disagree: slim.filter((c) => !c.agree).length, rows: slim });
  });
  return router;
}

export default makeEngine3V8AiRouter;
