// Engine 9 v2 — management runner (docs/engines/ENGINE9.md; design v2 #986).
//
// Thin I/O around logic/engine9/v2/advanceManagement.js. Started by jobs/engine9ManagementStep.js
// (run-all step 0) only when ENGINE9_MANAGEMENT_MODE asks for it:
//   SHADOW_COMPARE   v1 manages and posts as before; v2 runs after it on its OWN shadow store, posts
//                    nothing, sends nothing, and logs what it would do next to what v1 did.
//   V2_PAPER_ACTIVE  v2 manages: posts exits to Engine 8, sends MOVE STOP alerts, drives the Ironbeam
//                    mirror. Brian switches this on, only while flat (D5).
//                    HANDOVER (owner Dec 22): a trade v2 cannot manage (see HANDOVER_STATUSES) is handed
//                    to v1 for good: v2 writes a marker, alerts once, lists it in handoverTradeIds, and the
//                    step runs v1 for those trades in the same cycle. A trade is never left unmanaged.
// Default (unset) is LEGACY_ONLY: this file is never started.
import fs from "node:fs";
import path from "node:path";
import { listTrades } from "../logic/journal/tradeJournalStore.js";
import { evaluateEsFuturesSession } from "./archiveEsReplaySnapshot.js";
import { advanceManagement } from "../logic/engine9/v2/advanceManagement.js";
import { esMasterLineAt, lineAgainstTrade, readEsMasterRows } from "../logic/strategy1/esMasterLine.js";
import { readPolicy } from "../logic/engine9/v2/rules.js";
import { readState, writeState, lockTrade, storeDir } from "../logic/engine9/v2/stateStore.js";
import { halfwayBreakevenArmedAfterMs, armHalfwayBreakeven } from "../logic/engine9/halfwayBreakevenState.js";
import { maybeAlertProfitLockMove, sendCapped } from "../logic/engine9/profitLockMoveAlert.js";
import { sendPushover } from "../logic/alerts/pushover.js";
import { syncIronbeamMirrors, runIronbeamKillSwitch } from "../logic/trading/ironbeam/ironbeamMirror.js";
import { recordIronbeamFills } from "../logic/trading/ironbeam/ironbeamFillRecorder.js";

const SYMBOL = "ES";
const STRATEGY_ID = "intraday_scalp@10m";
const BAR_LIMIT = 4000;
const MIN = 60_000;

export const MODES = Object.freeze(["LEGACY_ONLY", "SHADOW_COMPARE", "V2_PAPER_ACTIVE"]);
export function readMode(env = process.env) {
  const m = String(env.ENGINE9_MANAGEMENT_MODE || "LEGACY_ONLY").trim().toUpperCase();
  return MODES.includes(m) ? m : "LEGACY_ONLY";
}

const coreBaseUrl = (env) => String(env.CORE_BASE_URL || `http://127.0.0.1:${Number(env.PORT) || 10000}`).replace(/\/+$/, "");
const up = (v) => String(v ?? "").trim().toUpperCase();

// ESH7 / ESH27 / MESH7 -> "ESH7": compare contracts by root + month + last year digit.
export function contractKey(symbol) {
  const m = up(symbol).match(/^M?([A-Z]{1,3}?)([FGHJKMNQUVXZ])(\d{1,2})$/);
  return m ? `${m[1]}${m[2]}${m[3].slice(-1)}` : null;
}

// Every minute of [fromMs, toMs] is outside the ES session (daily break, weekend, holiday) -> expected.
export function isExpectedGap(fromMs, toMs) {
  for (let t = fromMs; t <= toMs; t += MIN) {
    if (evaluateEsFuturesSession(new Date(t))?.sessionState === "OPEN") return false;
  }
  return true;
}

async function http(fetchImpl, url, { method = "GET", body, secret } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetchImpl(url, {
      method,
      headers: { accept: "application/json", "content-type": "application/json", "Cache-Control": "no-store", ...(secret ? { "x-engine8-admin-secret": secret } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const raw = await res.text();
    let payload = null;
    try { payload = raw ? JSON.parse(raw) : null; } catch { payload = null; }
    return { ok: res.ok && payload?.ok !== false, status: res.status, payload };
  } catch (error) {
    return { ok: false, status: 0, payload: null, error: String(error?.message || error) };
  } finally {
    clearTimeout(timer);
  }
}

async function readBars(fetchImpl, env, symbol) {
  const r = await http(fetchImpl, `${coreBaseUrl(env)}/api/v1/futures/ohlc?symbol=${encodeURIComponent(symbol)}&timeframe=1m&limit=${BAR_LIMIT}`);
  const bars = Array.isArray(r.payload?.bars) ? r.payload.bars : Array.isArray(r.payload) ? r.payload : [];
  return { ok: r.ok && bars.length > 0, bars, resolvedSymbol: r.payload?.resolvedSymbol ?? null };
}

// Bars of the trade's own contract (design v2 item F; fixed Dec 22).
// The OHLC route returns a plain array and never says which contract it served. But a request for an
// explicit contract (symbol=ESH7) is resolved to exactly that contract or refused (502 / empty list),
// so bars back from symbol=<trade contract> ARE that contract. Trades with no recorded contract use ES.
async function feedForTrade(fetchImpl, env, trade, getFront) {
  const contract = trade?.entry?.marketEntry?.contract;
  if (!contractKey(contract)) return { ...(await getFront()), contractOk: true, contractCheck: "TRADE_CONTRACT_UNKNOWN" };
  const explicit = await readBars(fetchImpl, env, contract);
  return { ...explicit, contractOk: explicit.ok, contractCheck: explicit.ok ? "TRADE_CONTRACT_BARS" : "TRADE_CONTRACT_BARS_UNAVAILABLE", contract };
}

// Statuses where v2 did not manage the trade this cycle and the old Engine 9 can (owner Dec 22).
// Not here: SOURCE_STALE (v1 reads the same route; the alert says so), STATE_LOCKED (another run holds it,
// clears in 2 min), HOLD_* (owner policy D1/D2), PENDING_EXITS_RESENT / CLOSED_IN_JOURNAL (v2 is managing).
export const HANDOVER_STATUSES = Object.freeze(["CONTRACT_MISMATCH", "BAR_CONFLICT", "TRADE_UNREADABLE", "PLAN_UNREADABLE", "STATE_MISMATCH", "ENGINE9_V2_ERROR"]);
const handoverFile = (tradeId, env) => path.join(storeDir({ store: "active", env }), "..", "handover", `${String(tradeId).replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
function readHandover(tradeId, env) {
  try { return JSON.parse(fs.readFileSync(handoverFile(tradeId, env), "utf8")); } catch { return null; }
}
function writeHandover(tradeId, record, env) {
  const file = handoverFile(tradeId, env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(record));
}

function identityOf(trade) {
  const id = trade?.identity || {};
  return {
    tradeId: trade?.tradeId ?? id.tradeId ?? null,
    planId: id.planId ?? trade?.openingPlan?.planId ?? null,
    candidateId: id.candidateId ?? null,
    zoneId: id.zoneId ?? null,
    strategyId: trade?.strategyId ?? id.strategyId ?? null,
    symbol: trade?.symbol ?? id.symbol ?? null,
    direction: trade?.direction ?? id.direction ?? null,
    setupType: trade?.setupType ?? id.setupType ?? null,
  };
}

const ALERT_TEXT = {
  AMBIGUOUS_BAR: (a, t) => [`Engine 9: unclear 1m bar on ${t.direction} ES`, `One bar touched the stop ${a.stop} and a target; order unknown. PAPER exit booked at the stop (assumed, not a confirmed fill). Check the trade.`],
  COVERAGE_GAP: (a, t) => [`Engine 9: missing 1m bars on ${t.direction} ES`, `No bars from ${new Date(a.fromMs).toISOString()} to ${new Date(a.toMs).toISOString()}. What happened in the gap is unknown; the stored stop stays in force.`],
  CONTRACT_MISMATCH: (a, t) => [`Engine 9: no bars for the trade's contract (${t.direction} ES)`, `Trade is ${a.tradeContract}; the price route returned no bars for it.`],
  HANDED_TO_V1: (a, t) => [`Engine 9: OLD Engine 9 took over your ${t.direction} ES trade`, `The new Engine 9 could not manage it (${a.reason}). The old Engine 9 manages it from this cycle until it closes: stop, breakeven, lock and targets as before. Nothing for you to do; Engine 9 will fix the cause.`],
  SOURCE_STALE: (a, t) => [`Engine 9: price feed stale for ${t.direction} ES`, `No fresh closed 1m bar. No stop or target checks this cycle.`],
  BAR_CONFLICT: (a, t) => [`Engine 9: conflicting 1m bars for ${t.direction} ES`, `Two different bars for one minute. No stop or target checks until resolved.`],
  STATE_CORRUPT: (a, t) => [`Engine 9: management state unreadable for ${t.direction} ES`, `Using the last good copy or the plan's stop. Needs a look.`],
  EXIT_NOT_SENT: (a, t) => [`Engine 9: exit request failed for ${t.direction} ES`, `${a.effect} was not accepted (${a.reason}). It is retried every cycle. Check Engine 8.`],
  KILL_SWITCH_BLOCKS_EXIT: (a, t) => [`Engine 9: KILL SWITCH is blocking a protective exit`, `${t.direction} ES ${a.effect} at ${a.price} was refused because ENGINE8_KILL_SWITCH=1. Manage this trade by hand.`],
};

/**
 * One runner cycle. Pure dependencies are injectable for tests.
 * @returns {Promise<{ exitCode: number, summary: object }>}
 */
export async function runEngine9V2({
  mode = readMode(),
  env = process.env,
  nowMs = Date.now(),
  fetchImpl = fetch,
  send = sendPushover,
  readRows = (o) => readEsMasterRows({ ...o, fetchImpl }),
  v1Results = null, // SHADOW_COMPARE: what v1 did this cycle, for the side-by-side log
  ironbeam = { killSwitch: runIronbeamKillSwitch, recordFills: recordIronbeamFills, sync: syncIronbeamMirrors },
} = {}) {
  const active = mode === "V2_PAPER_ACTIVE";
  const store = active ? "active" : "shadow";
  const out = (exitCode, status, extra = {}) => ({ exitCode, summary: { ok: exitCode === 0, engine: "engine9.v2", mode, status, ...extra, evaluatedAt: new Date(nowMs).toISOString() } });
  if (mode === "LEGACY_ONLY") return out(0, "ENGINE9_V2_NOT_ENABLED");

  if (active) {
    // Ironbeam (#629) duties move with management: kill switch first, then the fill recorder.
    await ironbeam.killSwitch().catch(() => null);
    await Promise.race([ironbeam.recordFills().catch(() => null), new Promise((r) => setTimeout(r, 20_000).unref())]);
  }

  // Same safety checks as v1, except the kill switch no longer stops management (D4, pending):
  // Engine 8 still refuses exits while it is on, and v2 alerts loudly when that blocks a protective exit.
  if (env.ENGINE8_AUTO_PAPER_LIFECYCLE_ENABLED !== "1") return out(0, "SKIPPED", { reason: "ENGINE8_AUTO_PAPER_LIFECYCLE_DISABLED" });
  if (env.ENGINE8_PAPER_ONLY !== "1") return out(1, "ERROR", { reason: "ENGINE8_PAPER_ONLY_NOT_SET" });
  if (env.ENGINE8_CANONICAL_EXECUTOR_ENABLED !== "1") return out(1, "ERROR", { reason: "ENGINE8_CANONICAL_EXECUTOR_ENABLED_NOT_SET" });
  if (env.ENGINE8_LIVE_TRADING_ENABLED === "1" || env.ENGINE8_ALLOW_LIVE_FUTURES === "1") return out(1, "ERROR", { reason: "LIVE_EXECUTION_FLAGS_PRESENT" });
  if (env.REPLAY_MODE === "1" || env.ENGINE12_REPLAY_MODE === "1") return out(1, "ERROR", { reason: "REPLAY_EXECUTION_FORBIDDEN" });
  const secret = String(env.ENGINE8_ADMIN_SECRET || "").trim();
  if (active && !secret) return out(1, "ERROR", { reason: "ENGINE8_ADMIN_SECRET_NOT_CONFIGURED" });
  const killSwitchOn = env.ENGINE8_KILL_SWITCH === "1";

  const session = evaluateEsFuturesSession(new Date(nowMs));
  if (session?.sessionState !== "OPEN") return out(0, "SKIPPED", { reason: "ES_FUTURES_SESSION_NOT_OPEN" });

  const tradesResult = await listTrades({ symbol: SYMBOL, strategyId: STRATEGY_ID, status: "OPEN", accountMode: "PAPER" });
  if (tradesResult?.ok !== true) return out(1, "ERROR", { reason: "ENGINE10_OPEN_TRADES_READ_FAILED" });
  const trades = Array.isArray(tradesResult.trades) ? tradesResult.trades : [];
  if (trades.length === 0) {
    const ib = active ? await boundedIronbeam(ironbeam, { paperStops: {} }) : null;
    return out(0, "NO_OPEN_STRATEGY1_PAPER_TRADES", { ironbeam: ib });
  }

  const policy = readPolicy(env);
  // The 30-minute ES Master line now (Brian Dec 30: an open trade gets out when it turns against it). Not known = no exit because of it.
  const line = esMasterLineAt(await readRows({ env, nowMs }), Math.floor(nowMs / (30 * 60000)) * 30 * 60000);
  let frontFeed = null;
  const getFront = async () => (frontFeed ??= await readBars(fetchImpl, env, SYMBOL));
  const results = [];
  const paperStops = {};
  const handoverTradeIds = [];
  let attention = false;

  for (const trade of trades) {
    const identity = identityOf(trade);
    const r = { tradeId: identity.tradeId, status: null, effects: [], posted: [], alerts: [] };
    results.push(r);
    if (active && readHandover(identity.tradeId, env)) {
      r.status = "HANDED_TO_V1";
      handoverTradeIds.push(identity.tradeId);
      continue;
    }
    const release = lockTrade(identity.tradeId, { store, env }, nowMs);
    if (!release) { r.status = "STATE_LOCKED"; attention = true; continue; }
    try {
      const read = readState(identity.tradeId, { store, env });
      if (read.status === "CORRUPT" || read.status === "CORRUPT_USING_BACKUP") {
        r.alerts.push({ type: "STATE_CORRUPT", using: read.status });
        attention = true;
      }
      const seed = read.state ? undefined : { halfwayArmedAtMs: halfwayBreakevenArmedAfterMs(identity.tradeId, env) };
      const feed = await feedForTrade(fetchImpl, env, trade, getFront);
      r.contractCheck = feed.contractCheck;
      const step = advanceManagement({ state: read.state, trade, feed, nowMs, policy, isExpectedGap, seed,
        lineAgainst: lineAgainstTrade(line, { direction: identity.direction, entryMs: Date.parse(trade?.entry?.time ?? "") }) ? { color: line.color, atMs: line.atMs } : null });
      r.status = step.status;
      r.effects = step.effects;
      r.alerts.push(...step.alerts);
      r.currentStop = step.state?.currentStop ?? null;
      r.stopReason = step.state?.stopReason ?? null;
      r.flags = (step.state?.flags || []).map((f) => f.type);
      if (active && HANDOVER_STATUSES.includes(step.status)) {
        handOver(r, identity, step.status, env, nowMs, handoverTradeIds);
        continue; // nothing posted, nothing saved: the old Engine 9 owns this trade now
      }
      if (["CONTRACT_MISMATCH", "SOURCE_STALE", "BAR_CONFLICT", "HOLD_AMBIGUOUS_BAR", "HOLD_COVERAGE_GAP", "TRADE_UNREADABLE", "PLAN_UNREADABLE", "STATE_MISMATCH"].includes(step.status)) attention = true;

      if (active) {
        for (const e of step.effects) {
          const body = { ...identity, action: e.action, lifecycleEventId: e.lifecycleEventId, fillQuantity: e.fillQuantity, fillPrice: e.fillPrice,
            remainingQuantity: e.remainingQuantity, managementAction: e.managementAction, exitReason: e.exitReason, stopReason: e.stopReason,
            ...(e.blockId ? { blockId: e.blockId, targetId: e.targetId } : {}), fillBasis: e.fillBasis, engine9: "v2" };
          const res = await http(fetchImpl, `${coreBaseUrl(env)}/api/trading/paper/execute-lifecycle`, { method: "POST", body, secret });
          const reason = res.payload?.reason ?? res.payload?.status ?? res.error ?? res.status;
          r.posted.push({ lifecycleEventId: e.lifecycleEventId, ok: res.ok || res.payload?.duplicate === true, reason });
          if (!(res.ok || res.payload?.duplicate === true)) {
            attention = true;
            const blockedByKill = killSwitchOn || /KILL_SWITCH/.test(String(reason));
            r.alerts.push({ type: blockedByKill ? "KILL_SWITCH_BLOCKS_EXIT" : "EXIT_NOT_SENT", effect: e.lifecycleEventId, price: e.fillPrice, reason, timeMs: e.barTimeMs });
            break; // keep order: the rest stay pending and are re-sent next cycle
          }
        }
      }

      // Save after the posts; pending exits stay pending until the journal shows them.
      if (read.status !== "CORRUPT_USING_BACKUP" && read.status !== "CORRUPT") {
        const w = writeState(identity.tradeId, step.state, read.revision, { store, env });
        if (!w.ok) { r.alerts.push({ type: "STATE_CORRUPT", using: w.reason }); attention = true; }
      }

      if (active) {
        for (const a of r.alerts) {
          if (a.type === "BREAKEVEN_ARMED") {
            await armHalfwayBreakeven({ tradeId: identity.tradeId, direction: up(identity.direction), entryPrice: step.state.entryPrice, target1Price: a.target1Price, barTime: new Date(a.barTimeMs).toISOString(), env, send });
          } else if (ALERT_TEXT[a.type]) {
            const [title, message] = ALERT_TEXT[a.type](a, { direction: up(identity.direction) });
            await sendCapped(() => send({ title, message, priority: 1 }));
          }
        }
        if (step.state && !step.state.closed) {
          await maybeAlertProfitLockMove({ tradeId: identity.tradeId, direction: up(identity.direction), entryPrice: step.state.entryPrice, stop: step.state.currentStop, remainingQty: step.state.remaining, env, send });
        }
        const key = trade?.entry?.idempotencyKey;
        if (key && step.state?.currentStop != null) paperStops[key] = { stop: step.state.currentStop, paperStatus: step.state.closed ? "CLOSED" : "OPEN" };
      }
    } catch (error) {
      r.status = "ENGINE9_V2_ERROR";
      r.error = String(error?.message || error);
      if (active) handOver(r, identity, "ENGINE9_V2_ERROR", env, nowMs, handoverTradeIds);
      else attention = true;
    } finally {
      release();
    }
  }

  // Send the handover alerts (once per trade: the marker is written only the first time).
  if (active) {
    for (const r of results) {
      for (const a of r.alerts.filter((x) => x.type === "HANDED_TO_V1")) {
        const trade = trades.find((t) => identityOf(t).tradeId === r.tradeId);
        const [title, message] = ALERT_TEXT.HANDED_TO_V1(a, { direction: up(identityOf(trade).direction) });
        await sendCapped(() => send({ title, message, priority: 1 }));
      }
    }
  }

  // With a handover, the old Engine 9 runs after this and syncs the Ironbeam mirror for the trades it
  // manages; one sync per cycle, so v2 skips its own (Strategy 1 holds one trade at a time).
  const ib = active && handoverTradeIds.length === 0 ? await boundedIronbeam(ironbeam, { paperStops }) : null;
  if (!active) writeShadowLog(env, nowMs, results, v1Results);
  const status = handoverTradeIds.length ? "ENGINE9_V2_HANDED_TO_V1" : attention ? "ENGINE9_V2_ATTENTION_REQUIRED" : "ENGINE9_V2_OK";
  return out(active && attention ? 1 : 0, status, { openTradeCount: trades.length, handoverTradeIds, results, ironbeam: ib });
}

function handOver(r, identity, reason, env, nowMs, handoverTradeIds) {
  r.handedOver = true;
  r.effects = [];
  try {
    writeHandover(identity.tradeId, { tradeId: identity.tradeId, reason, at: new Date(nowMs).toISOString() }, env);
  } catch (error) {
    r.handoverMarkerError = String(error?.message || error); // still handed over this cycle
  }
  r.alerts.push({ type: "HANDED_TO_V1", reason });
  handoverTradeIds.push(identity.tradeId);
}

function boundedIronbeam(ironbeam, args) {
  return Promise.race([
    ironbeam.sync(args).catch(() => null),
    new Promise((r) => setTimeout(() => r([{ status: "IRONBEAM_SYNC_TIME_LIMIT" }]), 45_000).unref()),
  ]);
}

// SHADOW_COMPARE: what v2 would have done, next to what v1 did, one line per trade per cycle.
function writeShadowLog(env, nowMs, results, v1Results) {
  try {
    const file = path.join(storeDir({ store: "shadow", env }), "..", "shadow-compare.jsonl");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const v1ByTrade = new Map((v1Results?.results || []).map((x) => [x?.tradeId, x]));
    const sig = (a) => [a.action ?? (a.type === "STOP_EXIT" || String(a.type || "").startsWith("STOP_EXIT") ? "EXIT" : a.type), a.blockId ?? null, a.quantity ?? a.fillQuantity, a.fillPrice];
    const lines = results.map((r) => {
      const v1 = v1ByTrade.get(r.tradeId) || null;
      const v1Exits = (v1?.actions || []).map(sig);
      const v2Exits = (r.effects || []).filter((e) => !e.retry).map((e) => [e.action, e.blockId, e.fillQuantity, e.fillPrice]);
      return JSON.stringify({
        at: new Date(nowMs).toISOString(), tradeId: r.tradeId, v2Status: r.status, v2Stop: r.currentStop, v2StopReason: r.stopReason, v2Flags: r.flags,
        v2Exits, v1Status: v1?.status ?? null, v1Stop: v1?.effectiveStop ?? null, v1NextLockStop: v1?.nextProfitLockStop ?? null, v1Exits,
        exitsAgree: v1 ? JSON.stringify(v1Exits.map((x) => x.slice(1))) === JSON.stringify(v2Exits.map((x) => x.slice(1))) : null,
      });
    });
    fs.appendFileSync(file, lines.map((l) => `${l}\n`).join(""));
  } catch { /* the shadow log never affects trading */ }
}

// ---------- CLI ----------
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  let v1Results = null;
  if (process.env.ENGINE9_V1_RESULT_FILE) {
    try { v1Results = JSON.parse(fs.readFileSync(process.env.ENGINE9_V1_RESULT_FILE, "utf8")); } catch { v1Results = null; }
  }
  const { exitCode, summary } = await runEngine9V2({ v1Results });
  console.log(JSON.stringify(summary, null, 2));
  process.exit(exitCode);
}
