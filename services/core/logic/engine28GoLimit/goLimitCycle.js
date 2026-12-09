// One cycle of the Engine 8 GO limit working order (jobs/runGoLimitBackup.js, step 4B of run-all-engines, AFTER the
// market path). The auto-entry bridge only does a quick file read (goLimitMarketBlock, no network) so the market path
// is never delayed (Sentinel #704). Flag ENGINE6_GO_LIMIT_BACKUP_ENABLED (default OFF): OFF returns null.
//
// Reads this cycle's snapshot (Engine 6 go-limit record + Engine 8 adapter result), the store, and completed 1m bars
// (only while an order is working). Places / fills / cancels through stepWorkingOrder; a detected fill is booked
// by the protected Engine 8 route (POST /api/trading/paper/execute-retest-limit-fill), which runs the normal
// Engine 8 gateway + executor at the limit price. Watchdog alerts are fire-and-forget and never change the result.
// While an order is WORKING (or its fill is being booked) the market path is skipped: a working order counts as
// the open trade for the duplicate guard.
import { goLimitEnabled, goLimitFile } from "./goLimitConfig.js";
import { stepWorkingOrder, applyFillResult, activeOrder, alertFor, isDuplicateFillResult } from "./workingOrder.js";
import { readWorkingOrderStore, writeWorkingOrderStore, withWorkingOrderStoreLock } from "./workingOrderStore.js";

const STRATEGY_ID = "intraday_scalp@10m";
const MIN = 60000;

function coreBaseUrl(env) {
  const port = Number(env.PORT) || 10000;
  return String(env.CORE_BASE_URL || env.CORE_BASE || `http://127.0.0.1:${port}`).replace(/\/+$/, "");
}

/** Completed 1m ES bars since `sinceMs` from the same OHLC route Engine 8 uses for market fills. Never throws. */
export async function fetchBars1mDefault({ env = process.env, sinceMs, nowMs, fetchImpl = globalThis.fetch } = {}) {
  const span = Math.max(15 * MIN, (nowMs ?? Date.now()) - (sinceMs ?? 0) + 2 * MIN);
  const probe = span <= 15 * MIN ? "&fastSignalProbe=1" : "";
  const limit = Math.min(600, Math.ceil(span / MIN) + 5);
  const url = `${coreBaseUrl(env)}/api/v1/futures/ohlc?symbol=ES&timeframe=1m&limit=${limit}${probe}&debug=1`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetchImpl(url, { method: "GET", headers: { accept: "application/json", "Cache-Control": "no-store" }, signal: ctl.signal });
    if (!res?.ok) return { ok: false, bars: [], reason: `OHLC_HTTP_${res?.status ?? "ERR"}` };
    const parsed = JSON.parse(await res.text());
    const bars = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.bars) ? parsed.bars : [];
    return { ok: true, bars, contract: Array.isArray(parsed) ? null : parsed?.resolvedSymbol ?? null };
  } catch (e) {
    return { ok: false, bars: [], reason: e?.name === "AbortError" ? "OHLC_TIMEOUT" : "OHLC_REQUEST_FAILED" };
  } finally {
    clearTimeout(timer);
  }
}

/** Book a detected fill through the protected Engine 8 route. Transport failures are retryable. Never throws. */
export async function requestFillDefault({ env = process.env, goKey, fetchImpl = globalThis.fetch } = {}) {
  const secret = String(env.ENGINE8_ADMIN_SECRET || "").trim();
  if (!secret) return { ok: false, reason: "ENGINE8_ADMIN_SECRET_NOT_CONFIGURED" };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetchImpl(`${coreBaseUrl(env)}/api/trading/paper/execute-retest-limit-fill`, {
      method: "POST", headers: { accept: "application/json", "content-type": "application/json", "x-engine8-admin-secret": secret },
      body: JSON.stringify({ goKey }), signal: ctl.signal,
    });
    const raw = await res.text();
    let payload = null;
    try { payload = raw ? JSON.parse(raw) : null; } catch { payload = null; }
    if (!payload) return { ok: false, transportError: res.status >= 500, reason: `HTTP_${res.status}` };
    return payload;
  } catch {
    return { ok: false, transportError: true, reason: "FILL_ROUTE_REQUEST_FAILED" };
  } finally {
    clearTimeout(timer);
  }
}

/** Strategy 1 PAPER journal trades (read only), to confirm a fill Engine 8 answered as a duplicate. Never throws. */
export async function readJournalDefault({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetchImpl(`${coreBaseUrl(env)}/api/v1/trade-journal?strategyId=${encodeURIComponent(STRATEGY_ID)}&accountMode=PAPER`, { headers: { accept: "application/json" }, signal: ctl.signal });
    if (!res?.ok) return { ok: false };
    const body = JSON.parse(await res.text());
    return Array.isArray(body?.trades) ? { ok: true, trades: body.trades } : { ok: false };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

async function sendAlertDefault(alert) {
  const { sendPushover } = await import("../alerts/pushover.js");
  return sendPushover({ title: alert.title, message: alert.message, priority: alert.priority });
}

const withTimeout = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))]);

/**
 * Quick, synchronous check for the auto-entry bridge: is a limit WORKING (or its fill being booked)? Then it counts
 * as the open trade and the market path is skipped. File read only. An unreadable store never blocks.
 */
export function goLimitMarketBlock({ env = process.env, file = goLimitFile(env), readStore = readWorkingOrderStore, snapshot = null } = {}) {
  if (!goLimitEnabled(env)) return null;
  try {
    const read = readStore(file);
    const act = read.status === "CORRUPT" ? null : activeOrder(read.store);
    // Sentinel #704: a WORKING order that this cycle's Engine 6 record already cancels (its GO ended or was replaced)
    // does not block an approved MARKET entry in the same cycle; step 4B then cancels it (a fill found there would
    // meet Engine 8's own duplicate guard). A fill being booked (FILL_PENDING) always blocks.
    const decision = snapshot?.strategies?.[STRATEGY_ID]?.confluence?.context?.reaction?.engine6GoLimit ?? null;
    const cancelledNow = act?.status === "WORKING" && decision?.action === "RETEST_LIMIT_CANCEL"
      && (decision.goKey === act.goKey || decision.cancelReason === "GO_REPLACED");
    return { blockMarket: Boolean(act) && !cancelledNow, active: act ? { goKey: act.goKey, status: act.status, limitPrice: act.limitPrice } : null,
      storeStatus: read.status, ...(cancelledNow ? { ignoredCancelledThisCycle: { goKey: act.goKey, reason: decision.cancelReason ?? null } } : {}) };
  } catch {
    return { blockMarket: false, active: null, storeStatus: "ERROR" };
  }
}

/**
 * @param marketOrderCreated true when the market path booked an entry earlier in this cycle (then nothing is placed)
 * @returns null when the flag is OFF; else { enabled, blockMarket, events, active, decisionAction, storeStatus, ... }
 */
export async function runGoLimitCycle({ snapshot = null, env = process.env, nowMs = Date.now(), file = goLimitFile(env),
  readStore = readWorkingOrderStore, writeStore = writeWorkingOrderStore, withLock = withWorkingOrderStoreLock, fetchBars1m = fetchBars1mDefault,
  requestFill = requestFillDefault, readJournal = readJournalDefault, sendAlert = sendAlertDefault, marketOrderCreated = false,
  logger = (l) => console.error(l) } = {}) {
  if (!goLimitEnabled(env)) return null;
  const report = { enabled: true, blockMarket: false, events: [], active: null, decisionAction: null, storeStatus: null, barsRead: null, error: null };
  let run;
  try {
    run = await withLock(file, async () => {
      const strat = snapshot?.strategies?.[STRATEGY_ID] ?? null;
      const decision = strat?.confluence?.context?.reaction?.engine6GoLimit ?? null;
      const engine8PaperOrder = strat?.engine8PaperOrder ?? null;
      report.decisionAction = decision?.action ?? null;
      const read = readStore(file);
      report.storeStatus = read.status;
      if (read.status === "CORRUPT") {
        // Unknown working state: place nothing, and never stop an approved market trade on our own bad file.
        report.error = "GO_LIMIT_STORE_UNREADABLE";
        logger("[E8 GO LIMIT] store unreadable; no working orders placed this cycle");
        return;
      }
      let store = read.store;
      let version = read.version ?? 0;
      const save = (s) => {
        const w = writeStore(s, file, { expectedVersion: version });
        if (!w?.ok) throw Object.assign(new Error(w?.conflict ? "GO_LIMIT_STORE_CONFLICT" : `GO_LIMIT_STORE_WRITE_FAILED ${w?.reason ?? ""}`), { storeConflict: true });
        version = w.version;
        store = { ...s, version };
      };
      const killSwitch = String(env.ENGINE8_KILL_SWITCH || "") === "1";
      const openTradeDirection = decision?.openTradeDirection ?? (marketOrderCreated ? "MARKET_ENTRY_THIS_CYCLE" : null);
      let bars1m = [];
      const act = activeOrder(store);
      if (act?.status === "WORKING" && !killSwitch) {
        const since = Math.max(act.placedAtMs ?? 0, act.lastCheckedBarOpenMs ?? 0);
        const got = await fetchBars1m({ env, sinceMs: since, nowMs });
        bars1m = got?.bars ?? [];
        report.barsRead = got?.ok === true ? bars1m.length : got?.reason ?? "BARS_UNAVAILABLE";
      }
      const step = stepWorkingOrder({ store, decision, engine8PaperOrder, bars1m, nowMs, killSwitch, openTradeDirection });
      if (step.error) report.error = step.error;
      let events = [...step.events];
      if (step.changed) save(step.store);
      if (step.fillRequest) {
        const result = await requestFill({ env, goKey: step.fillRequest });
        const journalCheck = isDuplicateFillResult(result) ? await readJournal({ env }) : null;
        const applied = applyFillResult({ store, goKey: step.fillRequest, result, nowMs, journalCheck });
        report.fillResult = { ok: result?.ok === true, status: result?.status ?? null, reason: result?.reason ?? result?.blocker ?? null, tradeId: result?.tradeId ?? null,
          duplicate: isDuplicateFillResult(result), journalChecked: journalCheck ? journalCheck.ok === true : null };
        if (applied.changed) save(applied.store);
        events = events.concat(applied.events);
      }
      // Watchdog alerts (owner): working, filled, cancelled, fill unknown. Fire-and-forget, deduped, never fail the cycle.
      if (String(env.PAPER_TRADE_ALERTS_ENABLED || "") === "1") {
        let next = store;
        for (const ev of events) {
          const o = next.orders?.[ev.goKey];
          if (!o || (o.alerted ?? []).includes(ev.type)) continue;
          const a = alertFor(ev.type, o);
          if (!a) continue;
          await withTimeout(sendAlert(a), 5000);
          next = { ...next, orders: { ...next.orders, [ev.goKey]: { ...o, alerted: [...(o.alerted ?? []), ev.type] } } };
        }
        if (next !== store) { try { save(next); } catch { /* alert memory only */ } }
      }
      const now = activeOrder(store);
      report.events = events.map((e) => e.type);
      report.blockMarket = Boolean(now);
      report.active = now ? { goKey: now.goKey, status: now.status, side: now.side, limitPrice: now.limitPrice, expiresAtMs: now.expiresAtMs } : null;
    });
  } catch (e) {
    report.error = e?.storeConflict ? String(e.message) : `GO_LIMIT_CYCLE_ERROR: ${String(e?.message ?? e).slice(0, 200)}`;
  }
  if (run && run.locked === false) report.busy = true; // another run holds the store: it does this cycle's work
  if (run?.locked === false || report.error) {
    try { const r = readStore(file); report.blockMarket = r.status !== "CORRUPT" && Boolean(activeOrder(r.store)); } catch { report.blockMarket = false; }
  }
  return report;
}
