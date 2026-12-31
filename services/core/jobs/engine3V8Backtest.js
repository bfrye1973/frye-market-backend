#!/usr/bin/env node
// Engine 3 v8 backtest job (#986, owner Dec 20 13:27: "I need the AI part included"). Research only; never trades.
// Runs on the server (Render shell) because the AI key lives only there:
//   node services/core/jobs/engine3V8Backtest.js --dry-run                      (code only + how many AI calls, free)
//   node services/core/jobs/engine3V8Backtest.js --ai --max-usd 150             (code + AI, stops at the cap)
// Options: --from 2026-10-20 --to 2026-12-18 (AZ dates) · --concurrency 6 · --out-dir <dir>
// Same code as live: every cycle is decideV8 (replayEngine3V8Step); the AI gets the live prompt, the live picture
// builder and the live parser, and may only choose from the cage's choices. Every AI answer is saved; a rerun reads the
// saved answer and spends nothing. Bars and outputs stay on the server (never in the repo).
// Price frames (owner Dec 20 12:36): raw ESZ6 up to Fri Dec 11 21:55Z, raw ESH7 from Sun Dec 13 23:00Z. Owner zones as
// committed before each session (data/engine3/backtest/zones-history-20261220.json). Engine 22: the #997 hindsight read
// (MINUTE in place of Submicro), built in-process on the live-contract bars; its prices are moved onto the trading
// contract by the ESH7−ESZ6 spread at that bar before the AI sees them (labelled).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { replayEngine3V8Step, lineForReplay } from "../logic/engine3/v8/replay.js";
import { nextZone } from "../logic/engine3/v8/rules.js";
import { strategy1StopPrice } from "../logic/strategy1/strategy1Stop.js";
import { readEsMasterRows } from "../logic/strategy1/esMasterLine.js";
import { loadIndexSides, indexesAtFrom, to30 } from "../logic/engine20/indexHistory.js";
import { buildHindsightHistoryV1 } from "../logic/engine22/backtest/buildHindsightHistoryV1.js";
import { SYSTEM_PROMPT, buildUserText, choicesOf, trimDoc, AI_CALLER_VERSION } from "../logic/engine3/v8/ai/prompt.js";
import { checkCall } from "../logic/engine3/v8/ai/parseCall.js";
import { makePictures } from "../logic/engine3/picture/makePictures.js";
import { renderPng } from "../logic/engine3/picture/renderPng.js";
import { zoneBufferPoints } from "../logic/engine3/v7/zoneBuffer.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIN = 60000, TEN = 10 * MIN;
const ROLL_LAST_ESZ6 = Date.parse("2026-12-11T22:00:00Z"), ROLL_FIRST_ESH7 = Date.parse("2026-12-13T23:00:00Z");
const arg = (a, n, d) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
const azDay = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(0, 10);
const azT = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
const r2 = (x) => Math.round(x * 100) / 100;

export function to10(arr) {
  return arr.map((b) => ({ startMs: b.time * 1000, closeTimeMs: b.time * 1000 + TEN, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume ?? 0 }))
    .sort((a, b) => a.startMs - b.startMs);
}
export function hourly(bars10) {
  const out = [];
  for (const b of bars10) {
    const s = Math.floor(b.time / 3600) * 3600, l = out.at(-1);
    if (l && l.time === s) { l.high = Math.max(l.high, b.high); l.low = Math.min(l.low, b.low); l.close = b.close; l.volume += b.volume ?? 0; }
    else out.push({ time: s, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume ?? 0 });
  }
  return out;
}
/** Zones as drawn that day: the version committed before the session opened (22:00Z the day before). */
export function zonesAtFactory(history) {
  const zh = history.map((v) => ({ ...v, ms: Date.parse(v.committed) })).sort((a, b) => a.ms - b.ms);
  return (ms) => {
    const d = new Date(ms); let so = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 22); if (so > ms) so -= 86400e3;
    let v = null; for (const z of zh) if (z.ms <= so) v = z; return v;
  };
}
/** Move a hindsight read's prices by `shift` (ESH7 − trading contract) so the AI sees them on the chart it is shown. */
export function shiftRead(line, shift) {
  if (!line || !shift) return line;
  const mv = (p) => (Number.isFinite(p) ? r2(p - shift) : p);
  return { ...line, levels: (line.levels ?? []).map((l) => ({ ...l, price: mv(l.price) })), nextLevel: line.nextLevel ? { ...line.nextLevel, price: mv(line.nextLevel.price) } : null,
    invalidation: line.invalidation ? { ...line.invalidation, price: mv(line.invalidation.price) } : null, priceShiftToTradingContract: shift };
}
/** First of stop or P1 on later 10m bars (rough exits; Engine 9 does the real management). */
export function firstTouch(bars, i, side, stop, p1, maxBars = 432) {
  for (let j = i + 1; j < Math.min(bars.length, i + maxBars); j++) {
    const b = bars[j];
    const hs = side === "LONG" ? b.low <= stop : b.high >= stop;
    const hp = p1 !== null && (side === "LONG" ? b.high >= p1 : b.low <= p1);
    if (hs || hp) return { outcome: hs ? (hp ? "BOTH_SAME_BAR_STOP_FIRST" : "STOP") : "P1", atMs: b.closeTimeMs };
  }
  return { outcome: "OPEN_AT_END", atMs: bars[Math.min(bars.length - 1, i + maxBars)]?.closeTimeMs ?? null };
}
export function summarize(trades) {
  const w = trades.filter((t) => t.outcome === "P1"), l = trades.filter((t) => t.outcome.startsWith("STOP") || t.outcome.startsWith("BOTH"));
  const withE22 = (t) => (t.side === "LONG" && t.e22Dir === "UP") || (t.side === "SHORT" && t.e22Dir === "DOWN");
  const part = (a) => { const ww = a.filter((t) => t.outcome === "P1"), ll = a.filter((t) => t.outcome !== "P1" && t.outcome !== "OPEN_AT_END");
    return { trades: a.length, p1: ww.length, stop: ll.length, winPct: Math.round((100 * ww.length) / Math.max(1, ww.length + ll.length)), netPts: r2(ww.reduce((s, t) => s + t.reward, 0) - ll.reduce((s, t) => s + t.risk, 0)) }; };
  return { ...part(trades), open: trades.length - w.length - l.length, withEngine22: part(trades.filter(withE22)), againstEngine22: part(trades.filter((t) => !withE22(t))) };
}

async function loadBars(symbol, resolution, from, to) {
  const { fetchFuturesAggs } = await import("../providers/futuresOhlcProvider.js");
  return fetchFuturesAggs({ resolvedSymbol: symbol, resolution, startDate: from, endDate: to, limit: 50000 });
}

export async function runEngine3V8Backtest({ argv = process.argv.slice(2), env = process.env, log = console.log, load = loadBars } = {}) {
  const fromAz = arg(argv, "--from", "2026-10-20"), toAz = arg(argv, "--to", "2026-12-18");
  const useAi = argv.includes("--ai"), maxUsd = Number(arg(argv, "--max-usd", "0")), conc = Math.max(1, Number(arg(argv, "--concurrency", "3")));
  const outDir = arg(argv, "--out-dir", "/var/data/replay/engine3/v8/backtest");
  const cacheDir = path.join(outDir, "ai-cache");
  if (useAi && !(maxUsd > 0)) throw new Error("--ai needs --max-usd <owner cap>");
  if (useAi && !env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY missing");
  const FROM = Date.parse(`${fromAz}T07:00:00Z`), TO = Date.parse(`${toAz}T07:00:00Z`) + 86400e3;

  // bars: raw contract prices, never written to the repo
  const [z5, z10, h5, h10] = await Promise.all([
    load("ESZ6", "5min", "2026-09-01", "2026-12-12"), load("ESZ6", "10min", "2026-08-15", "2026-12-12"),
    load("ESH7", "5min", "2026-12-08", "2026-12-20"), load("ESH7", "10min", "2026-08-15", "2026-12-20")]);
  const S = {
    ESZ6: { b10: to10(z10).filter((b) => b.closeTimeMs <= ROLL_LAST_ESZ6), raw5: z5, raw10: z10 },
    ESH7: { b10: to10(h10), raw5: h5, raw10: h10 },
  };
  const ownerDoc = JSON.parse(fs.readFileSync(path.join(HERE, "..", "data", "engine22", "backtest", "owner-wave-points-20261220.json"), "utf8"));
  const { lines } = buildHindsightHistoryV1({ ownerDoc, bars: h10.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })) });
  const e22 = lines.filter((l) => l.degree === "MINUTE").map((l) => ({ ms: Date.parse(l.barCloseUtc), l })).sort((a, b) => a.ms - b.ms);
  const e22At = (ms) => { let lo = 0, hi = e22.length - 1, a = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (e22[m].ms <= ms) { a = e22[m].l; lo = m + 1; } else hi = m - 1; } return a; };
  const h7Close = new Map(S.ESH7.b10.map((b) => [b.closeTimeMs, b.close]));
  const zonesAt = zonesAtFactory(JSON.parse(fs.readFileSync(path.join(HERE, "..", "data", "engine3", "backtest", "zones-history-20261220.json"), "utf8")).versions);
  const docsDir = path.resolve(HERE, "../../../docs/engine3/v8ai");
  const rd = (f) => (fs.existsSync(path.join(docsDir, f)) ? fs.readFileSync(path.join(docsDir, f), "utf8") : "");
  const examples = trimDoc(rd("EXAMPLES.md")), lessons = trimDoc(rd("LESSONS.md"));

  // pass 1: the code, every 10m close in the window
  const rows = await readEsMasterRows({ env, fromMs: FROM - 6 * 86400e3, timeoutMs: 60000 });
  if (!rows.length) throw new Error("ES_MASTER_HISTORY_NOT_READ: without the line no call can form");
  const indexesAt = indexesAtFrom(await loadIndexSides({ base: env.CORE_BASE_URL || `http://127.0.0.1:${Number(env.PORT) || 8080}`, es30: to30(h10.map((b) => ({ ...b, time: b.time > 1e11 ? b.time / 1000 : b.time }))) }));
  const cycles = [];
  for (const contract of ["ESZ6", "ESH7"]) {
    const s = S[contract]; let state = null;
    for (let i = 0; i < s.b10.length; i++) {
      const now = s.b10[i].closeTimeMs;
      if (now < FROM || now > TO) continue;
      if (contract === "ESZ6" ? now > ROLL_LAST_ESZ6 : now < ROLL_FIRST_ESH7) continue;
      const zv = zonesAt(now);
      const shift = contract === "ESZ6" && h7Close.has(now) ? r2(h7Close.get(now) - s.b10[i].close) : 0;
      const line = shiftRead(e22At(now), shift);
      const { record, nextState } = replayEngine3V8Step({ state, bars10m: s.b10.slice(Math.max(0, i - 399), i + 1), zones: zv.zones, engine22Line: line, line: lineForReplay(rows, s.b10.slice(Math.max(0, i - 299), i + 1), now, 0), indexes: indexesAt(now), contract, nowMs: now });
      state = nextState;
      if (record) cycles.push({ contract, i, now, record, zones: zv.zones, zonesVersion: zv.sha, shift });
    }
  }
  const aiCycles = cycles.filter((c) => c.record.healthy === true && choicesOf(c.record).length > 1);
  log(JSON.stringify({ window: [fromAz, toAz], zoneCycles: cycles.length, aiCallsNeeded: aiCycles.length }));

  // pass 2: the AI (only where it has a real choice; WAIT-only moments need no call), cached
  let usd = 0, calls = 0, cached = 0, stopped = false, errors = 0, lastError = null;
  const errorKinds = {};
  if (useAi) {
    // one run at a time: a second start would double the spend (owner run Dec 20 13:55 started twice)
    fs.mkdirSync(outDir, { recursive: true });
    const lock = path.join(outDir, "run.lock");
    try { const old = JSON.parse(fs.readFileSync(lock, "utf8")); try { process.kill(old.pid, 0); throw new Error(`ANOTHER_RUN_IS_GOING pid ${old.pid} — stop it first (kill ${old.pid})`); } catch (e) { if (String(e.message).startsWith("ANOTHER_RUN")) throw e; } } catch (e) { if (String(e.message).startsWith("ANOTHER_RUN")) throw e; }
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    process.on("exit", () => { try { fs.unlinkSync(lock); } catch { /* gone */ } });
    const { callClaude, costUsd } = await import("../routes/engine3ChartReader.js");
    const model = String(env.ENGINE3_V8_AI_MODEL || "claude-sonnet-5-5");
    const effort = String(env.ENGINE3_V8_AI_EFFORT || "high").toLowerCase();
    fs.mkdirSync(cacheDir, { recursive: true });
    let k = 0;
    const work = async () => {
      while (k < aiCycles.length && !stopped) {
        const c = aiCycles[k++];
        const key = `${azDay(c.now)}_${azT(c.now).slice(11).replace(":", "")}_${c.record.zone.low}-${c.record.zone.high}.json`;
        const f = path.join(cacheDir, key);
        if (fs.existsSync(f)) { c.ai = JSON.parse(fs.readFileSync(f, "utf8")); cached++; continue; }
        if (usd >= maxUsd) { stopped = true; break; }
        const s = S[c.contract], cut = (a) => a.filter((b) => b.time * 1000 + 0 < c.now && b.time * 1000 >= c.now - 6 * 86400e3);
        const b5 = cut(s.raw5).filter((b) => b.time * 1000 + 5 * MIN <= c.now), b10 = cut(s.raw10).filter((b) => b.time * 1000 + TEN <= c.now);
        const zones = c.zones.map((z) => ({ low: z.low, high: z.high, midline: (z.low + z.high) / 2, buffer: zoneBufferPoints(z.high - z.low) ?? 0 }));
        const pics = makePictures({ bars1m: [], barsByTf: { "5m": b5, "10m": b10, "1h": hourly(b10) }, now: c.now, price: c.record.facts?.price ?? null, zones });
        const images = ["closeup5m", "dashboard10m", "macro1h"].filter((v) => pics.views[v]).map((v) => renderPng(pics.views[v].model));
        const choices = choicesOf(c.record);
        try {
          // retry on rate limits / overload / timeouts (429, 5xx, 529, abort): 4 tries with a growing wait
          let r = null;
          for (let attempt = 0; ; attempt++) {
            try { r = await callClaude({ apiKey: env.ANTHROPIC_API_KEY, model, system: SYSTEM_PROMPT, images, text: buildUserText({ record: c.record, examples, lessons }), effort, maxTokens: 8000 }); break; }
            catch (e) { const m = String(e?.message || e); if (attempt >= 3 || !/HTTP_(429|5\d\d)|abort/i.test(m)) throw e; await new Promise((ok) => setTimeout(ok, 15000 * (attempt + 1))); }
          }
          const cost = costUsd(model, r.usage); usd += cost; calls++;
          const chk = String(r.text || "").trim() ? checkCall(r.text, choices) : { ok: false, call: "WAIT", side: null, read: null, reasons: ["NO_ANSWER"] };
          c.ai = { version: AI_CALLER_VERSION, model: r.model, choices, aiCall: chk.call, aiSide: chk.side, ok: chk.ok, reasons: chk.reasons,
            confidence: chk.read?.confidence ?? null, reason: chk.read?.reason ?? null, usd: Math.round(cost * 10000) / 10000 };
          fs.writeFileSync(f, JSON.stringify(c.ai));
        } catch (e) {
          const m = String(e?.message || e).slice(0, 200); c.ai = { error: m }; errors++; lastError = m;
          const kind = m.split(" ")[0]; errorKinds[kind] = (errorKinds[kind] ?? 0) + 1;
          if (errors <= 5) log(`[engine3 backtest] AI ERROR at ${azT(c.now)}: ${m}`);
          if (errors >= 20 && calls === 0) { stopped = true; log(`[engine3 backtest] STOPPED: the first ${errors} AI calls all failed (${m}). Nothing was spent.`); }
          continue;
        }
        if ((calls + cached) % 25 === 0) log(`[engine3 backtest] AI ${calls + cached}/${aiCycles.length} spent $${r2(usd)} errors ${errors}`);
      }
    };
    await Promise.all(Array.from({ length: conc }, work));
  } else {
    for (const c of aiCycles) { const f = path.join(cacheDir, `${azDay(c.now)}_${azT(c.now).slice(11).replace(":", "")}_${c.record.zone.low}-${c.record.zone.high}.json`); if (fs.existsSync(f)) { c.ai = JSON.parse(fs.readFileSync(f, "utf8")); cached++; } }
  }

  // trades, one at a time: CODE = a GO on the candle it forms; AI = the AI's LONG/SHORT (cage re-checked by its choices)
  const run = (pick) => {
    const out = []; let busyUntil = 0;
    for (const c of cycles) {
      const side = pick(c); if (!side || c.now < busyUntil) continue;
      const s = S[c.contract], z = c.record.zone, stop = strategy1StopPrice(side, s.b10[c.i].close), nz = nextZone(side, z, c.zones);
      const p1 = nz ? (side === "LONG" ? nz.low : nz.high) : null, entry = s.b10[c.i].close;
      const ft = firstTouch(s.b10, c.i, side, stop, p1);
      busyUntil = ft.atMs ?? Infinity;
      out.push({ timeAz: azT(c.now), contract: c.contract, side, zone: `${z.low}-${z.high}`, entry, stop, risk: r2(Math.abs(entry - stop)), p1, reward: p1 === null ? null : r2(Math.abs(p1 - entry)),
        outcome: ft.outcome, outcomeAz: ft.atMs ? azT(ft.atMs) : null, e22: c.record.facts?.engine22?.submicro?.wave ?? null, e22Dir: c.record.facts?.engine22?.submicro?.direction ?? null,
        aiReason: c.ai?.reason ?? null, zonesVersion: c.zonesVersion });
    }
    return out;
  };
  const codeTrades = run((c) => (c.record.go?.active && c.record.go.startMs === c.now ? c.record.go.side : null));
  const aiTrades = run((c) => (c.ai?.aiSide === "LONG" || c.ai?.aiSide === "SHORT" ? c.ai.aiSide : null));
  const bothTrades = run((c) => (c.record.go?.active && c.record.go.startMs === c.now && c.ai?.aiSide === c.record.go.side ? c.record.go.side : null));
  const split = (t) => ({ test: summarize(t.filter((x) => x.timeAz < "2026-11-30")), holdOut: summarize(t.filter((x) => x.timeAz >= "2026-11-30")), all: summarize(t) });
  const summary = { label: "hindsight wave labels · rough exits (P1 or stop first, 10m bars) · no Engine 4 / Active Move", window: [fromAz, toAz],
    zoneCycles: cycles.length, aiCallsNeeded: aiCycles.length, aiAnswered: aiCycles.filter((c) => c.ai && !c.ai.error).length, aiCallsMadeNow: calls, aiFromCache: cached,
    usdSpentNow: r2(usd), stopped, aiErrors: errors, aiErrorKinds: errorKinds, lastAiError: lastError, code: split(codeTrades), ai: split(aiTrades), codeGoAndAiAgrees: split(bothTrades) };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(outDir, "trades.json"), JSON.stringify({ codeTrades, aiTrades, bothTrades }, null, 1));
  log(JSON.stringify(summary, null, 2));
  return { summary, codeTrades, aiTrades, bothTrades };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runEngine3V8Backtest().catch((e) => { console.error(`[ENGINE3 BACKTEST] FAILED ${e?.message || e}`); process.exit(1); });
}
