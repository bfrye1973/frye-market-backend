#!/usr/bin/env node
// Engine 20 — Strategy 1 full-chain backtest job (owner Dec 20 2026; #986; docs/engines/ENGINE20.md). Research only; never trades.
// Runs on the server (Render shell) because the bars, the AI answers and the outputs live there, never in the repo:
//   node services/core/jobs/engine20Backtest.js                       (Oct 20 – Dec 18, all three trade rules)
//   node services/core/jobs/engine20Backtest.js --from 2026-12-01 --to 2026-12-18 --rule CODE --label harness-check
// Options: --from / --to (AZ dates) · --rule CODE|AI|BOTH|ALL · --out-dir · --ai-cache-dir · --e22-file · --label
//          · --trade-event-days (no FOMC / CPI block) · --event-whole-day (the Dec 20 whole-session block instead of the Dec 10 window)
//          · --cadence LIVE_MEASURED|EVERY_1M|TEN_MINUTE_CLOSES_ONLY (default LIVE_MEASURED = live's measured pace; others for comparison)
//          · --stop-rule SHARED_11PT|LEGACY_0P25_PCT (default SHARED_11PT = live's stop; LEGACY = the pre-Dec 21 0.25% distance, comparison)
// It spends nothing: the Engine 3 AI answers are read from Engine 3's saved answers (made once by
// jobs/engine3V8Backtest.js --ai --max-usd <owner cap>); a missing answer counts as "no AI side" and is reported.
//
// Inputs (owner / Engine 11 decisions, Dec 20):
//   prices   raw contract bars: ESZ6 up to Fri Dec 11 21:55Z, ESH7 from Sun Dec 13 23:00Z (no back-adjusted levels);
//   zones    as committed before each session (data/engine3/backtest/zones-history-20261220.json; same as Engine 3's job);
//   Engine 22 the #997 hindsight read (MINUTE), built in-process exactly as Engine 3's job does, moved onto ESZ6 before the roll;
//   Engine 4 time-of-day baselines from earlier sessions of the front contract, Dec 10 / 11 / 14 left out (roll-split volume);
//   Active Move none (owner Dec 20 15:15–15:17: rule removed from Engines 3 and 6);
//   management 1m bars where a full 1m history exists, else 5m (flagged).

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { runStrategy1Chain, summarizeBacktest, eventDayLookup, eventWindowLookup, BACKTEST_SWITCHES, ENGINE20_CHAIN_VERSION, TRADE_RULES, CHECK_CADENCES, STOP_RULES } from "../logic/engine20/chain.js";
import { to10, zonesAtFactory, shiftRead } from "./engine3V8Backtest.js";
import { buildHindsightHistoryV1 } from "../logic/engine22/backtest/buildHindsightHistoryV1.js";
import { engine4V8ReplayTodTable } from "../logic/engine4/v8/replay.js";
import { sessionDateAz } from "../logic/barArchive/esBarArchive.js";
import { isExpectedGap } from "./engine9ManageTradesV2.js";
import { V8_VERSION } from "../logic/engine3/v8/config.js";
import { ENGINE4_V8_VERSION } from "../logic/engine4/v8/engine4V8Config.js";
import { ENGINE6_V2_VERSION } from "../logic/engine6/v2/engine6V2.js";
import { REPLAY_FILL_VERSION } from "../logic/trading/engine8ReplayFill.js";
import { BUILDER as ENGINE9_PLAN_BUILDER } from "../logic/engine9/v2/buildPlan.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIN = 60000, FIVE = 5 * MIN;
const ROLL_LAST_ESZ6 = Date.parse("2026-12-11T22:00:00Z"), ROLL_FIRST_ESH7 = Date.parse("2026-12-13T23:00:00Z");
const BASELINE_EXCLUDED_SESSIONS = new Set(["2026-12-10", "2026-12-11", "2026-12-14"]); // Engine 11, Dec 20
const HOLD_OUT_FROM = Date.parse("2026-12-01T07:00:00Z"); // Dec 1 – 18 = hold-out (owner plan, #986)
const arg = (a, n, d) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
const azT = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
const r2 = (x) => Math.round(x * 100) / 100;
const asSec = (b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume ?? 0 });

export const ENGINE20_RUN_SCHEMA = "engine20.backtest.run.v1";
export const LIMITS = Object.freeze([
  "Replay, not live: Engine 3 decides on completed 10m closes; while a GO is active Engine 6 is re-checked at live's measured pace (checkCadence in the run: back-to-back cycles of 75.5 s in RTH and 62.9 s overnight, one clock per contract segment with its phase carried across 10m closes, each cycle seeing the newest closed 1m bar; some bars are never seen alone, as in live). Live decides ~1 min after its cycle starts; the replay stamps the check at the close of the bar it saw. The harness also always checks at the 10m close (slightly optimistic).",
  "Engine 8 fills ~95 s after the bar Engine 6 saw (live fetches fresh bars at step 4); the FOMC / CPI window is checked at both moments.",
  "Before the 1m history starts, Engine 6 is re-checked at 5m closes only (ENGINE6_CHECKED_AT_5M_CLOSES_NO_1M_DATA).",
  "ENGINE22_DEGREE: MINUTE stands in for live SUBMICRO (no Submicro history; the #997 hindsight file has MINUTE and MINOR only). A bigger wave has different targets and a different kill line, so the effect is unknown in direction. Engine 3's rules that read the Submicro wave — the end-of-wave-5 lock (NOT_AT_END_OF_WAVE5, v8.3+) and the count-dead kill (ENGINE22_COUNT_OK) — run here on MINUTE waves and cannot be proven by the backtest until Submicro history exists.",
  "No Engine 26 invalidations modelled (live: built.strategy1Phase4Contract.invalidation); no inherited hard blockers (COUNT_UNCERTAIN, Engine 26 stale / terminal, kill switch): optimistic.",
  "Engine 22 = hindsight wave labels (owner wave points, #997); a point counts only after its confirmation close.",
  "Active Move rule is off (owner Dec 20); no Engine 29 input.",
  "Market orders only; a GO with price past the entry area places no order (no limits modelled).",
  "Ironbeam and owner manual exits are not simulated.",
  "One bar touching both the stop and a target: stop first (Engine 9 D1), labelled.",
  "Weeks without 1m bars are filled and managed on 5m bars (FILL_ON_5M_APPROX, 5M_MANAGEMENT).",
  "Commission and slippage not included: points and $ are gross (MES $5/pt).",
  "A trade still open at the contract roll is marked at the last ESZ6 close (CLOSED_AT_CONTRACT_ROLL).",
]);

async function loadBars(symbol, resolution, from, to) {
  const { fetchFuturesAggs } = await import("../providers/futuresOhlcProvider.js");
  return fetchFuturesAggs({ resolvedSymbol: symbol, resolution, startDate: from, endDate: to, limit: 50000 });
}
/** 1m bars in 7-day pieces (provider limit 50,000 rows a call), one request at a time (be gentle with production). */
export async function load1m(load, symbol, from, to, failed = []) {
  const out = []; let d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    const e = new Date(Math.min(end.getTime(), d.getTime() + 6 * 86400e3));
    const piece = `${symbol} ${d.toISOString().slice(0, 10)}..${e.toISOString().slice(0, 10)}`;
    // The provider's endDate stops at the START of that day, so ask one day further: no day is ever skipped (overlap is de-duplicated).
    const askTo = new Date(e.getTime() + 86400e3).toISOString().slice(0, 10);
    try { out.push(...(await load(symbol, "1min", d.toISOString().slice(0, 10), askTo))); }
    catch (err) { failed.push({ piece, error: String(err?.message || err).slice(0, 160) }); } // that piece is managed on 5m; reported with the run
    d = new Date(e.getTime() + 86400e3);
  }
  const seen = new Set();
  return out.filter((b) => (seen.has(b.time) ? false : seen.add(b.time))).sort((a, b) => a.time - b.time);
}
/** 1m bars per session day (so a short or missing day is visible in the run). */
export function perSessionCounts(bars) {
  const m = {};
  for (const b of bars) { const d = sessionDateAz(b.time); m[d] = (m[d] ?? 0) + 1; }
  return m;
}
/** From when on is there a full 1m history to the end? (every weekday session after it has >= 600 1m bars; a short holiday session still counts) */
export function oneMinuteFrom(bars1m, fromMs, toMs) {
  const perDay = new Map();
  for (const b of bars1m) { const d = sessionDateAz(b.time); perDay.set(d, (perDay.get(d) ?? 0) + 1); }
  const days = [];
  for (let t = fromMs; t <= toMs; t += 86400e3) { const d = sessionDateAz(t / 1000); const wd = new Date(`${d}T12:00:00Z`).getUTCDay(); if (wd !== 0 && wd !== 6 && !days.includes(d)) days.push(d); }
  let start = null;
  const lastWithBars = Math.max(-1, ...days.map((d, i) => ((perDay.get(d) ?? 0) > 0 ? i : -1)));
  for (let i = lastWithBars; i >= 0; i--) { if ((perDay.get(days[i]) ?? 0) >= 600) start = days[i]; else break; }
  return start === null ? Infinity : Date.parse(`${start}T15:00:00-07:00`) - 86400e3; // the session opens 15:00 AZ the day before
}

function gitSha() { try { return process.env.RENDER_GIT_COMMIT || execSync("git rev-parse HEAD", { cwd: HERE, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return null; } }

export async function runEngine20Backtest({ argv = process.argv.slice(2), log = console.log, load = loadBars } = {}) {
  const fromAz = arg(argv, "--from", "2026-10-20"), toAz = arg(argv, "--to", "2026-12-18");
  const ruleArg = String(arg(argv, "--rule", "ALL")).toUpperCase();
  const rules = ruleArg === "ALL" ? [...TRADE_RULES] : [ruleArg];
  if (!rules.every((r) => TRADE_RULES.includes(r))) throw new Error(`--rule must be ${TRADE_RULES.join(" | ")} | ALL`);
  const outDir = arg(argv, "--out-dir", "/var/data/replay/engine20/runs");
  const aiDir = arg(argv, "--ai-cache-dir", "/var/data/replay/engine3/v8/backtest/ai-cache");
  const label = arg(argv, "--label", null);
  const e22File = arg(argv, "--e22-file", "/var/data/replay/engine22/backtest/hindsight-minute-minor-2026-10-20_2026-12-18.jsonl");
  const FROM = Date.parse(`${fromAz}T07:00:00Z`), TO = Date.parse(`${toAz}T07:00:00Z`) + 86400e3;

  // ---- bars (raw contract prices; never written to the repo) ----
  log("[engine20] loading bars…");
  const z5 = await load("ESZ6", "5min", "2026-09-01", "2026-12-12"), z10 = await load("ESZ6", "10min", "2026-08-15", "2026-12-12");
  const h5 = await load("ESH7", "5min", "2026-12-01", "2026-12-20"), h10 = await load("ESH7", "10min", "2026-08-15", "2026-12-20");
  const oneMinuteFailures = [];
  const z1 = await load1m(load, "ESZ6", fromAz, "2026-12-12", oneMinuteFailures), h1 = await load1m(load, "ESH7", "2026-12-13", toAz, oneMinuteFailures);
  if (oneMinuteFailures.length) log(`[engine20] 1m pieces missing (5m used there): ${oneMinuteFailures.map((f) => f.piece).join("; ")}`);
  const to5 = (arr) => arr.map((b) => ({ ...to10([b])[0], closeTimeMs: b.time * 1000 + FIVE })).sort((a, b) => a.startMs - b.startMs);

  // ---- Engine 22 hindsight read (same build as Engine 3's job) ----
  // The reviewed file Engine 22 wrote on the server (#997; sha256 recorded with the run). If it is missing, build it the same way.
  let lines, e22Source;
  if (fs.existsSync(e22File)) {
    const text = fs.readFileSync(e22File, "utf8");
    lines = text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    e22Source = { file: e22File, sha256: crypto.createHash("sha256").update(text).digest("hex") };
  } else {
    const ownerDoc = JSON.parse(fs.readFileSync(path.join(HERE, "..", "data", "engine22", "backtest", "owner-wave-points-20261220.json"), "utf8"));
    ({ lines } = buildHindsightHistoryV1({ ownerDoc, bars: h10.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })) }));
    e22Source = { file: null, builtInProcess: true };
  }
  const e22 = lines.filter((l) => l.degree === "MINUTE").map((l) => ({ ms: Date.parse(l.barCloseUtc), l })).sort((a, b) => a.ms - b.ms);
  const e22Raw = (ms) => { let lo = 0, hi = e22.length - 1, a = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (e22[m].ms <= ms) { a = e22[m].l; lo = m + 1; } else hi = m - 1; } return a; };
  const h7Close = new Map(to10(h10).map((b) => [b.closeTimeMs, b.close]));
  const z6Close = new Map(to10(z10).map((b) => [b.closeTimeMs, b.close]));
  const e22At = (ms, contract) => contract === "ESZ6" && h7Close.has(ms) && z6Close.has(ms) ? shiftRead(e22Raw(ms), r2(h7Close.get(ms) - z6Close.get(ms))) : e22Raw(ms);

  // ---- zones as drawn that day ----
  const zh = JSON.parse(fs.readFileSync(path.join(HERE, "..", "data", "engine3", "backtest", "zones-history-20261220.json"), "utf8")).versions;
  const zonesAt = zonesAtFactory(zh);

  // ---- Engine 4 baselines: front-contract 5m volume from earlier sessions, roll-split days left out ----
  const front5 = [...z5.filter((b) => b.time * 1000 + FIVE <= ROLL_LAST_ESZ6), ...h5.filter((b) => b.time * 1000 >= ROLL_FIRST_ESH7)]
    .filter((b) => !BASELINE_EXCLUDED_SESSIONS.has(sessionDateAz(b.time))).map((b) => ({ time: b.time, volume: b.volume ?? 0 }));
  const todCache = new Map();
  const todTableAt = (ms) => {
    const d = sessionDateAz(ms / 1000);
    if (!todCache.has(d)) todCache.set(d, engine4V8ReplayTodTable(front5, Date.parse(`${d}T15:00:00-07:00`) - 86400e3));
    return todCache.get(d);
  };

  // ---- saved Engine 3 AI answers (read only; this job never calls the AI) ----
  const aiFiles = fs.existsSync(aiDir) ? new Set(fs.readdirSync(aiDir)) : new Set();
  const aiAt = (ms, z) => {
    const f = `${azT(ms).slice(0, 10)}_${azT(ms).slice(11).replace(":", "")}_${z.low}-${z.high}.json`;
    if (!aiFiles.has(f)) return null;
    try { const a = JSON.parse(fs.readFileSync(path.join(aiDir, f), "utf8")); return a?.error ? null : a; } catch { return null; }
  };

  const segments = [
    { contract: "ESZ6", fromMs: FROM, toMs: Math.min(TO, ROLL_LAST_ESZ6), isLast: TO <= ROLL_LAST_ESZ6,
      bars10m: to10(z10).filter((b) => b.closeTimeMs <= ROLL_LAST_ESZ6), bars5m: to5(z5).filter((b) => b.closeTimeMs <= ROLL_LAST_ESZ6),
      mgmtBars1m: z1.map(asSec), mgmtBars5m: z5.map(asSec), oneMinuteFromMs: oneMinuteFrom(z1, FROM, Math.min(TO, ROLL_LAST_ESZ6)) },
    { contract: "ESH7", fromMs: Math.max(FROM, ROLL_FIRST_ESH7), toMs: TO, isLast: true,
      bars10m: to10(h10), bars5m: to5(h5), mgmtBars1m: h1.map(asSec), mgmtBars5m: h5.map(asSec), oneMinuteFromMs: oneMinuteFrom(h1, Math.max(FROM, ROLL_FIRST_ESH7), TO) },
  ].filter((s) => s.fromMs < s.toMs);

  // ---- FOMC / CPI days: no new trades (owner Dec 20 18:03 AZ); --trade-event-days turns it off for a comparison ----
  const eventDoc = JSON.parse(fs.readFileSync(path.join(HERE, "..", "data", "engine20", "event-days-2026.json"), "utf8"));
  const skipEventDays = !argv.includes("--trade-event-days");
  // Gate 1 (Engine 6 manager answer 13): the owner's Dec 10 rule is a time window around the release (CPI: 1 h before
  // 8:30 ET to 9:30 ET; FOMC: 1 h before 2:00 PM ET to the next weekday 9:30 ET). --event-whole-day = the Dec 20 session block.
  const wholeDay = argv.includes("--event-whole-day");
  const eventMode = !skipEventDays ? "OFF" : wholeDay ? "WHOLE_SESSION_DAY" : "WINDOW";
  const eventDayAt = eventMode === "WHOLE_SESSION_DAY" ? eventDayLookup(eventDoc.days, (ms) => sessionDateAz(ms / 1000)) : () => null;
  const eventWindowAt = eventMode === "WINDOW" ? eventWindowLookup(eventDoc.days.map((d) => ({ date: d.sessionDate, event: d.event }))) : null;
  const cadenceName = String(arg(argv, "--cadence", "LIVE_MEASURED")).toUpperCase();
  const checkCadence = CHECK_CADENCES[cadenceName];
  if (!checkCadence) throw new Error(`--cadence must be ${Object.keys(CHECK_CADENCES).join(" | ")}`);
  const stopRule = String(arg(argv, "--stop-rule", "SHARED_11PT")).toUpperCase();
  if (!STOP_RULES[stopRule]) throw new Error(`--stop-rule must be ${Object.keys(STOP_RULES).join(" | ")}`);

  const results = {};
  for (const rule of rules) {
    log(`[engine20] running trade rule ${rule}…`);
    const out = runStrategy1Chain({ segments, zonesAt, e22At, todTableAt, aiAt, tradeRule: rule, isExpectedGap, eventDayAt, eventWindowAt, checkCadence, stopRule });
    const testTrades = out.trades.filter((t) => Date.parse(t.entryTimeUtc) < HOLD_OUT_FROM);
    const holdTrades = out.trades.filter((t) => Date.parse(t.entryTimeUtc) >= HOLD_OUT_FROM);
    const testVisits = out.visits.filter((v) => Date.parse(v.startUtc) < HOLD_OUT_FROM);
    results[rule] = {
      summary: { all: summarizeBacktest(out.trades, out.visits), test: summarizeBacktest(testTrades, testVisits),
        holdOut: summarizeBacktest(holdTrades, out.visits.filter((v) => Date.parse(v.startUtc) >= HOLD_OUT_FROM)) },
      trades: out.trades, visits: out.visits, counters: out.counters,
    };
    log(`[engine20] ${rule}: ${out.trades.length} trades, ${results[rule].summary.all.points} pts, $${results[rule].summary.all.dollars}`);
  }

  const createdAt = new Date().toISOString();
  const runId = `E20R-${createdAt.replace(/[-:]/g, "").slice(0, 15)}${label ? `-${String(label).replace(/[^a-zA-Z0-9-]/g, "")}` : ""}`;
  const run = {
    schema: ENGINE20_RUN_SCHEMA, runId, createdAt, label, strategy: "STRATEGY_1", window: { from: fromAz, to: toAz, holdOutFrom: "2026-12-01" },
    gitSha: gitSha(), versions: { chain: ENGINE20_CHAIN_VERSION, engine3: V8_VERSION, engine4: ENGINE4_V8_VERSION, engine6: ENGINE6_V2_VERSION, engine8: REPLAY_FILL_VERSION, engine9Plan: ENGINE9_PLAN_BUILDER },
    switches: { ...BACKTEST_SWITCHES, STOP_RULE: stopRule, FOMC_CPI_NO_NEW_TRADES: eventMode === "WINDOW" ? "WINDOW (owner Dec 10 rule)" : eventMode === "WHOLE_SESSION_DAY" ? "WHOLE_SESSION_DAY (owner Dec 20; --event-whole-day)" : "OFF (--trade-event-days)" },
    checkCadence: { ...checkCadence, appliesTo: "Engine 6 re-checks between 10m closes while a GO is active" },
    stopRule: STOP_RULES[stopRule],
    eventDays: eventMode === "OFF" ? [] : eventDoc.days,
    limits: [...LIMITS,
      eventMode === "WINDOW" ? `No new trades in the FOMC / CPI window (owner Dec 10 rule: CPI 1 h before 8:30 ET to 9:30 ET; FOMC 1 h before 2:00 PM ET to the next weekday 9:30 ET): ${eventDoc.days.map((d) => `${d.sessionDate} ${d.event}`).join(", ")}. Open trades are not closed (Engine 8's part, not built). Backtest rule; live has no such block yet.`
        : eventMode === "WHOLE_SESSION_DAY" ? `No new trades on FOMC / CPI session days: ${eventDoc.days.map((d) => `${d.sessionDate} ${d.event}`).join(", ")} (backtest rule; live has no such block yet).`
        : "FOMC / CPI days traded (--trade-event-days).",
      checkCadence.kind !== "LIVE_MEASURED" ? `COMPARISON RUN: Engine 6 cadence ${checkCadence.kind}, not live's measured pace.` : null,
      stopRule === "SHARED_11PT" ? "Stop: the shared Strategy 1 rule (11 pts past the far edge, outward to 0.25; owner Dec 21), through Engine 26B as live."
        : "COMPARISON RUN: stop = the pre-Dec 21 distance (0.25% of the far edge) passed to the shared strategy1StopPrice; not live's stop. Engine 3's shown stop (display only) stays the shared rule."].filter(Boolean),
    data: {
      esz6: { bars10m: z10.length, bars5m: z5.length, bars1m: z1.length, oneMinuteFrom: Number.isFinite(segments[0]?.oneMinuteFromMs) ? new Date(segments[0].oneMinuteFromMs).toISOString() : "NONE (5m management)" },
      esh7: { bars10m: h10.length, bars5m: h5.length, bars1m: h1.length, oneMinuteFrom: Number.isFinite(segments.at(-1)?.oneMinuteFromMs) ? new Date(segments.at(-1).oneMinuteFromMs).toISOString() : "NONE (5m management)" },
      oneMinutePiecesMissing: oneMinuteFailures,
      oneMinuteBarsPerSession: perSessionCounts([...z1, ...h1]),
      engine22Lines: e22.length, engine22Source: e22Source, zoneVersions: zh.length, aiAnswersSaved: aiFiles.size,
    },
    rules: results,
  };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${runId}.json`), JSON.stringify(run));
  const idxFile = path.join(outDir, "index.json");
  const idx = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, "utf8")) : { runs: [] };
  idx.runs = [{ runId, createdAt, label, window: run.window, gitSha: run.gitSha,
    headline: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { trades: v.summary.all.trades, points: v.summary.all.points, dollars: v.summary.all.dollars, winPct: v.summary.all.winPct }])) },
  ...idx.runs.filter((r) => r.runId !== runId)].slice(0, 100);
  fs.writeFileSync(idxFile, JSON.stringify(idx, null, 1));
  log(`[engine20] saved ${path.join(outDir, `${runId}.json`)}`);
  return run;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runEngine20Backtest().then(() => process.exit(0)).catch((e) => { console.error(`[ENGINE20 BACKTEST] FAILED ${e?.message || e}`); process.exit(1); });
}
