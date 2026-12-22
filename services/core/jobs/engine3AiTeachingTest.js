#!/usr/bin/env node
// Engine 3 AI teaching test (owner Dec 21 19:15 "yes"): the live teaching against the next one, on the same past moments.
// THE RAILS ARE OFF in this test, for both: LONG, SHORT and WAIT are always offered and the code's own call is not shown, so
// neither can copy the answer or be saved by the cage. An answer that is not usable counts as wrong.
// What it can show: does the new teaching follow Brian's rules better. NOT: does it read fibs by itself (the new one is handed the
// wave state, that is the point of it) or does it make money. Research only: it reads bars, asks the AI, scores the answers, writes one result file. It never trades and
// changes nothing live. The AI key is only on the server, so it runs in the Render shell:
//   node services/core/jobs/engine3AiTeachingTest.js --dry-run                 (free: builds every moment, checks the facts)
//   node services/core/jobs/engine3AiTeachingTest.js --max-usd 3 --repeat 3    (asks both teachings; the cap is the TOTAL for this out-dir)
// Every answer is saved; a rerun uses the saved answers and spends nothing.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { replayEngine3V8Step } from "../logic/engine3/v8/replay.js";
import { SYSTEM_PROMPT, buildUserText, choicesOf, trimDoc, AI_CALLER_VERSION } from "../logic/engine3/v8/ai/prompt.js";
import { nextSystemPrompt, nextUserText, NEXT_AI_CALLER_VERSION } from "../logic/engine3/v8/ai/next/prompt.js";
import { checkCall, extractJson } from "../logic/engine3/v8/ai/parseCall.js";
import { makePictures } from "../logic/engine3/picture/makePictures.js";
import { renderPng } from "../logic/engine3/picture/renderPng.js";
import { zoneBufferPoints } from "../logic/engine3/v7/zoneBuffer.js";
import { esMasterFacts } from "../logic/engine3/v8/ai/esMaster.js";
import { hourly } from "./engine3V8Backtest.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOCS = path.resolve(HERE, "../../../docs/engine3/v8ai");
const FAILED_CALL_USD = 0.05; // a failed or unpriced question may still have cost money: count more than a normal one (~$0.02)
const MIN = 60000, FIVE = 5 * MIN, TEN = 10 * MIN;
const arg = (a, n, d) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
export const azMs = (s) => Date.parse(`${s.replace(" ", "T")}:00-07:00`);
const r4 = (x) => Math.round(x * 10000) / 10000;

export const MOMENTS_FILE = path.join(HERE, "..", "data", "engine3", "ai-teaching-moments-20261221.json");
const QUIZ = `

FOR THIS READ: the choices are NOT pre-checked by code. If a rule blocks a side, the answer is WAIT.

ONE EXTRA THING FOR THIS READ: add a key "quiz" to your JSON object, with exactly these fields:
"quiz": { "wave": "<the Submicro wave, e.g. W3>", "nearEnd": <true if this wave is near its end, else false>, "nextLevel": <the next level not hit yet, a number, or null if none>, "longsOpen": <true if Engine 22 and the 1h allow looking for new LONGS now, before looking at candles or room>, "shortsOpen": <the same for new SHORTS> }`;

/** The Engine 22 card in force at `now`, as a hindsight line; a level counts as hit from the close of the first 10m bar that reached it. */
export function cardAt(cards, now, bars10) {
  const c = cards.filter((x) => azMs(x.fromAz) <= now).sort((a, b) => azMs(a.fromAz) - azMs(b.fromAz)).at(-1);
  if (!c) return null;
  const from = azMs(c.waveStartAz), up = c.direction === "UP";
  const since = bars10.filter((b) => b.startMs >= from && b.closeTimeMs <= now);
  const levels = c.levels.map(([key, ratio, price]) => {
    const hit = since.find((b) => (up ? b.high >= price : b.low <= price));
    return { key, ratio, price, touched: !!hit, touchedAt: hit ? new Date(hit.closeTimeMs).toISOString() : null };
  });
  const nx = levels.find((l) => !l.touched) ?? null;
  return { read: true, countKilled: false, degree: "SUBMICRO", wave: c.wave, direction: c.direction, status: "DEVELOPING", complete: false, levels,
    nextLevel: nx ? { ratio: nx.ratio, price: nx.price } : null, invalidation: { price: c.kill, when: up ? "CLOSE_BELOW" : "CLOSE_ABOVE" }, barCloseUtc: new Date(now).toISOString() };
}

/** The v8 record at the moment: the real code stepped at every 5m close from `warmupH` hours before, so a GO forms live. */
export function recordAt({ moment, cards, bars5, zones, contract = "ESH7", warmupH = 8 }) {
  const now = azMs(moment.timeAz) + 2000;
  const b5 = bars5.map((b) => ({ ...b, startMs: b.time * 1000, closeTimeMs: b.time * 1000 + FIVE }));
  const pair = new Map();
  for (const b of b5) { const k = Math.floor(b.startMs / TEN) * TEN; pair.set(k, [...(pair.get(k) ?? []), b]); }
  const b10 = [...pair].filter(([, g]) => g.length === 2).map(([k, g]) => ({ startMs: k, closeTimeMs: k + TEN, open: g[0].open, high: Math.max(g[0].high, g[1].high),
    low: Math.min(g[0].low, g[1].low), close: g[1].close, volume: (g[0].volume ?? 0) + (g[1].volume ?? 0) })).sort((a, b) => a.startMs - b.startMs);
  let state = null, record = null;
  for (const b of b5) {
    const t = b.closeTimeMs + 2000;
    if (t < now - warmupH * 3600e3 || t > now) continue;
    const step = replayEngine3V8Step({ state, bars10m: b10.filter((x) => x.closeTimeMs <= t).slice(-300), bars5m: b5.filter((x) => x.closeTimeMs <= t).slice(-600), zones,
      engine22Line: cardAt(cards, t, b10), contract, nowMs: t });
    state = step.nextState; record = step.record;
  }
  return { now, record, b10 };
}

/** The record as both teachings see it in the test: every call offered, the code's own call and its GO events hidden. */
export const railsOff = (record) => ({ ...record, call: null, reasons: [], allowedCalls: ["WAIT", "LONG", "SHORT"], cage: { ...record.cage, aiExceptionCalls: [] },
  facts: { ...record.facts, events: (record.facts?.events ?? []).filter((e) => !/^GO/.test(e.type)) } });

/** One answer against the right read. Every field counts the same; the call is also counted on its own. */
export function score(answer, right) {
  if (answer?.valid === false) return { fields: { wave: false, nearEnd: false, nextLevel: false, longsOpen: false, shortsOpen: false, call: false }, points: 0, of: 6 };
  const q = answer?.quiz ?? {}, num = (x) => (x === null || x === undefined || x === "" ? null : Number(x));
  const near = (a, b) => (b === null ? a === null : a !== null && Math.abs(a - b) <= 0.25);
  const f = { wave: String(q.wave ?? "").toUpperCase().replace(/^(WAVE )?(\d)$/, "W$2") === right.wave, nearEnd: q.nearEnd === right.nearEnd, nextLevel: near(num(q.nextLevel), right.nextLevel),
    longsOpen: q.longsOpen === right.longsOpen, shortsOpen: q.shortsOpen === right.shortsOpen, call: answer?.call === right.call };
  return { fields: f, points: Object.values(f).filter(Boolean).length, of: Object.keys(f).length };
}

const readZones = () => fs.readFileSync(path.join(HERE, "..", "data", "es-smz-manual-zones.txt"), "utf8").split("\n").map((l) => l.match(/NEG\s+([\d.]+)-([\d.]+)/)).filter(Boolean)
  .map((m) => ({ low: Number(m[1]), high: Number(m[2]), id: `${m[1]}-${m[2]}` }));
const rd = (f) => (fs.existsSync(path.join(DOCS, f)) ? fs.readFileSync(path.join(DOCS, f), "utf8") : "");

export function teachings() {
  const examples = trimDoc(rd("EXAMPLES.md")), lessons = trimDoc(rd("LESSONS.md")), nextExamples = trimDoc(rd("next/EXAMPLES.md"));
  const teaching = rd("next/TEACHING.md");
  if (!teaching.trim()) throw new Error("next/TEACHING.md is missing");
  return [
    { id: "LIVE", version: AI_CALLER_VERSION, system: SYSTEM_PROMPT, text: (record, esMaster = null) => buildUserText({ record, examples, lessons, esMaster }) + QUIZ },
    { id: "NEXT", version: NEXT_AI_CALLER_VERSION, system: nextSystemPrompt(teaching), text: (record, esMaster = null) => nextUserText({ record, examples: nextExamples, lessons, esMaster }) + QUIZ },
  ];
}

async function loadEsMasterRows(env, nowMs) {
  const { readEsMasterRows } = await import("../routes/engine3V8Ai.js");
  return readEsMasterRows({ env, nowMs, timeoutMs: 60000 });
}

async function loadBars() {
  const { fetchFuturesAggs } = await import("../providers/futuresOhlcProvider.js");
  return fetchFuturesAggs({ resolvedSymbol: "ESH7", resolution: "5min", startDate: "2026-12-13", endDate: "2026-12-23", limit: 50000 });
}

export async function runTeachingTest({ argv = process.argv.slice(2), env = process.env, log = console.log, load = loadBars, ask = null, zones = null, data = null, loadEsMaster = loadEsMasterRows, now = Date.now() } = {}) {
  const dry = argv.includes("--dry-run"), maxUsd = Number(arg(argv, "--max-usd", "0")), repeat = Math.max(1, Number(arg(argv, "--repeat", "3")));
  const outDir = arg(argv, "--out-dir", "/var/data/replay/engine3/v8/teaching-test");
  const { cards, moments } = data ?? JSON.parse(fs.readFileSync(MOMENTS_FILE, "utf8"));
  const bars5 = [...(await load())].filter((b) => b.time * 1000 + FIVE <= now).sort((a, b) => a.time - b.time);
  const zs = zones ?? readZones();
  const esRows = await loadEsMaster(env, azMs(moments.map((m) => m.timeAz).sort().at(0)) + 86400e3); // six days back from the day after the first moment
  const built = moments.map((m) => ({ m, ...recordAt({ moment: m, cards, bars5, zones: zs }) }));
  const bad = [], noEs = built.filter((b) => !esMasterFacts(esRows, b.now)).map((b) => b.m.id);
  for (const { m, record } of built) {
    const choices = record ? choicesOf(record) : [];
    log(`${m.timeAz} ${m.id}: price ${record?.facts?.price ?? "n/a"} · code ${record?.call ?? "n/a"} · choices ${choices.join("/")} · right ${m.right.call}`);
    if (!record?.healthy) bad.push(`${m.id}: no healthy record (${(record?.health ?? []).join(", ") || "not at a zone"})`);
    else if (!choices.includes(m.right.call)) bad.push(`${m.id}: the right call ${m.right.call} is not one the live rules allow there`);
  }
  if (bad.length) throw new Error(`MOMENTS_NOT_USABLE: ${bad.join(" | ")}`);
  log(noEs.length ? `ES MASTER NOT READ for ${noEs.length} of ${built.length} moments: ${noEs.join(", ")} (wait a minute and try again)` : `ES Master read for all ${built.length} moments`);
  if (dry) return { dry: true, moments: built.length, calls: built.length * repeat * 2, noEsMaster: noEs, built };
  if (noEs.length) throw new Error(`ES_MASTER_NOT_READ: ${noEs.join(", ")}. Nothing was asked, nothing was spent.`);
  if (!(maxUsd > 0)) throw new Error("--max-usd <owner cap> is needed");
  if (!ask && !env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY missing");
  const model = String(env.ENGINE3_V8_AI_MODEL || "claude-sonnet-5-5"), effort = String(env.ENGINE3_V8_AI_EFFORT || "high").toLowerCase();
  const { callClaude, costUsd } = ask ? {} : await import("../routes/engine3ChartReader.js");
  const askAi = ask ?? (async (p) => { const r = await callClaude({ apiKey: env.ANTHROPIC_API_KEY, model, effort, maxTokens: 8000, ...p }); return { text: r.text, usd: costUsd(model, r.usage) }; });
  const cache = path.join(outDir, "answers"); fs.mkdirSync(cache, { recursive: true });
  // the money spent in this out-dir, over every run; written after each question, so a rerun can never spend the cap again
  const spendFile = path.join(outDir, "spent.json"), before = fs.existsSync(spendFile) ? Number(JSON.parse(fs.readFileSync(spendFile, "utf8")).usd) || 0 : 0;
  const rows = []; let usd = before, stopped = false; const errors = [];
  const spend = (x) => { usd += x; fs.writeFileSync(spendFile, JSON.stringify({ usd: r4(usd) })); };
  for (const { m, record: real, now: at, b10 } of built) {
    const record = railsOff(real);
    const cut = (a, span) => a.filter((b) => b.time * 1000 + span <= at && b.time * 1000 >= at - 6 * 86400e3);
    const ten = b10.map((b) => ({ time: b.startMs / 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }));
    const pics = makePictures({ bars1m: [], barsByTf: { "5m": cut(bars5, FIVE), "10m": cut(ten, TEN), "1h": hourly(cut(ten, TEN)) }, now: at, price: record.facts.price,
      zones: zs.map((z) => ({ low: z.low, high: z.high, midline: (z.low + z.high) / 2, buffer: zoneBufferPoints(z.high - z.low) ?? 0 })) });
    const images = ["closeup5m", "dashboard10m", "macro1h"].filter((v) => pics.views[v]).map((v) => renderPng(pics.views[v].model));
    for (const t of teachings()) for (let k = 1; k <= repeat; k++) {
      const text = t.text(record, esMasterFacts(esRows, at));
      // a changed teaching, moment or model is a new question; the same question is never paid for twice
      const id = crypto.createHash("sha256").update(JSON.stringify([model, effort, t.system, text, k])).digest("hex").slice(0, 16);
      const f = path.join(cache, `${m.id}_${t.id}_${k}_${id}.json`);
      let raw = null;
      if (fs.existsSync(f)) raw = JSON.parse(fs.readFileSync(f, "utf8")).text;
      else {
        if (stopped || usd >= maxUsd) { stopped = true; continue; }
        try { const r = await askAi({ system: t.system, images, text }); spend(r.usd ?? FAILED_CALL_USD); raw = r.text; fs.writeFileSync(f, JSON.stringify({ text: raw, usd: r.usd ?? 0 })); }
        catch (e) { spend(FAILED_CALL_USD); errors.push(`${m.id} ${t.id} ${k}: ${String(e?.message || e).slice(0, 160)}`); if (errors.length >= 5 && !rows.length) stopped = true; continue; }
      }
      const chk = checkCall(raw, choicesOf(record)), j = extractJson(raw);
      const s = score({ valid: chk.ok, call: chk.call, quiz: j?.quiz }, m.right);
      rows.push({ moment: m.id, timeAz: m.timeAz, teaching: t.id, k, call: chk.call, valid: chk.ok, right: m.right.call, ...s, quiz: j?.quiz ?? null, reason: chk.read?.reason ?? null });
    }
  }
  const sum = (id) => { const a = rows.filter((r) => r.teaching === id), n = a.length || 1, pct = (f) => Math.round(100 * a.filter(f).length / n);
    return { answers: a.length, notUsable: a.filter((r) => !r.valid).length, callRightPct: pct((r) => r.fields.call), tradeMomentsRight: `${a.filter((r) => r.right !== "WAIT" && r.fields.call).length}/${a.filter((r) => r.right !== "WAIT").length}`, waitMomentsRight: `${a.filter((r) => r.right === "WAIT" && r.fields.call).length}/${a.filter((r) => r.right === "WAIT").length}`,
      nearEndRightPct: pct((r) => r.fields.nearEnd), nextLevelRightPct: pct((r) => r.fields.nextLevel),
      sidesRightPct: pct((r) => r.fields.longsOpen && r.fields.shortsOpen), allRightPct: pct((r) => r.points === r.of) }; };
  const result = { schema: "engine3.aiTeachingTest.v1", ranAt: new Date(now).toISOString(), model, repeat, expected: built.length * repeat * 2, complete: rows.length === built.length * repeat * 2,
    stoppedAtCap: stopped, usdThisRun: r4(usd - before), usdTotal: r4(usd), errors, summary: { LIVE: sum("LIVE"), NEXT: sum("NEXT") }, rows };
  fs.writeFileSync(path.join(outDir, "result.json"), JSON.stringify(result, null, 1));
  log(`\n${"moment".padEnd(20)} right  | LIVE teaching        | NEXT teaching`);
  for (const { m } of built) { const c = (id) => rows.filter((r) => r.moment === m.id && r.teaching === id).map((r) => `${r.valid ? r.call : "NOT USABLE"}${r.fields.call ? "" : "✗"} ${r.points}/${r.of}`).join(", "); log(`${m.id.padEnd(20)} ${m.right.call.padEnd(6)} | ${c("LIVE").padEnd(34)} | ${c("NEXT")}`); }
  log(JSON.stringify(result.summary, null, 1)); log(`complete ${result.complete} · spent $${result.usdThisRun} this run, $${result.usdTotal} in total · errors ${errors.length} · ${path.join(outDir, "result.json")}`);
  if (errors.length) log(errors.slice(0, 5).join("\n"));
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runTeachingTest().catch((e) => { console.error(e.message); process.exit(1); });
