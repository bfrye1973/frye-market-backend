// Owner order ticket (owner decision Dec 10, 2026): the owner places his OWN Ironbeam orders
// from the dashboard: contract, buy/sell, size, limit (or market), a stop (required) and an
// optional target, sent as one bracket. He can then move the stop or cancel the orders.
//
// Engines never use this path. It acts only on an explicit request from the owner's dashboard,
// authenticated with OWNER_ORDER_KEY (Render env), and only when OWNER_ORDER_TICKET_ENABLED=1.
// LIVE also needs IRONBEAM_LIVE_CONFIRMED=YES. Refused while IRONBEAM_KILL_SWITCH=1.
// MES only; size capped per account (LIVE 2, DEMO 3). Never throws.
// Close part / split stops (owner Dec 21, 2026): docs/strategy1/OWNER_TICKET_CLOSE_PART_RULE_SHEET.md

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sendPushover } from "../../alerts/pushover.js";
import { createIronbeamClient, ironbeamConfig, mesExchSymFromContract, flattenOrders, ORDER_TYPE, MES_CLOSE_SANITY_MAX } from "./ironbeamOrderClient.js";
import { readRecordedFills, saveNewFills } from "./ironbeamFillRecorder.js";
import { buildOwnerTrades, buildOwnerJournal } from "./ownerTrades.js";
import { readMirrorState } from "./ironbeamMirror.js";

// Owner Dec 11, 2026: a waiting LIMIT order was invisible to the ticket for 37 minutes and then
// filled (a 3rd contract). Fail safe from now on: an order is OPEN unless Ironbeam clearly says
// it is finished. Unknown or new status names count as open.
const FINISHED = /^(FILLED|CANCELLED|CANCELED|REJECTED|EXPIRED|DONE_FOR_DAY|REPLACED|COMPLETE|ORDER_NOT_FOUND)$/;
const isMes = (o) => /^XCME:MES\./.test(String(o?.exchSym || ""));
const st = (o) => String(o?.status || "").toUpperCase();
// May still fill: everything not clearly finished. Used to COUNT orders (cap, visibility).
const isWorking = (o) => !FINISHED.test(st(o));
// Clearly live: used where an order must really be there (a stop that protects, an order that
// blocks a close). Review Dec 11: a stop being cancelled must never count as protection.
const LIVE = /^(NEW|SUBMITTED|PENDING_NEW|QUEUED_NEW|PARTIALLY_FILLED|ACCEPTED_FOR_BIDDING|PENDING_REPLACE|SUSPENDED)$/;
const isLive = (o) => LIVE.test(st(o));
const isCancelling = (o) => /^(PENDING_CANCEL|QUEUED_CANCEL)$/.test(st(o));
// Statuses asked for one by one on top of "ANY" (Ironbeam's ANY list alone missed an order).
export const OPEN_STATUS_QUERIES = Object.freeze(["NEW", "SUBMITTED", "PENDING_NEW", "QUEUED_NEW", "PARTIALLY_FILLED", "ACCEPTED_FOR_BIDDING", "PENDING_REPLACE", "SUSPENDED", "PENDING_CANCEL"]);

// Read every order: ANY plus each open status, merged by order id. Fails if ANY or NEW fails;
// other status reads that fail are reported as warnings.
const QUICK_STATUS_QUERIES = Object.freeze(["NEW", "SUBMITTED", "PENDING_NEW", "PARTIALLY_FILLED"]);
async function readOrders(c, { quick = false } = {}) {
  // The 5 s screen refresh uses the quick set; every action uses the full set.
  const names = ["ANY", ...(quick ? QUICK_STATUS_QUERIES : OPEN_STATUS_QUERIES)];
  // Two at a time, not all at once: bursts made Ironbeam answer 429 (owner Dec 16, 2026).
  const res = new Array(names.length);
  let next = 0;
  await Promise.all([0, 1].map(async () => {
    while (next < names.length) {
      const i = next++;
      res[i] = await c.getOrders(names[i]).catch(() => ({ ok: false, error: "READ_EXCEPTION" }));
    }
  }));
  const failed = names.filter((n, i) => !res[i].ok);
  if (failed.includes("ANY") || failed.includes("NEW")) return { ok: false, error: res[names.indexOf(failed.includes("ANY") ? "ANY" : "NEW")].error || "IRONBEAM_READ_FAILED" };
  const byId = new Map();
  const extra = [];
  res.forEach((r, i) => {
    if (!r.ok) return;
    for (const o of flattenOrders(r.orders)) {
      if (!o?.orderId) continue;
      const id = String(o.orderId);
      const prev = byId.get(id);
      // Prefer a row that says open over one that says finished (never hide a live order).
      // Children are already their own rows here; drop the nested copy so nothing counts twice.
      const row = { ...o };
      delete row.childOrders;
      if (!prev || (!isWorking(prev) && isWorking(row))) byId.set(id, row);
      if (i > 0 && !prev) extra.push(id);
    }
  });
  return { ok: true, orders: [...byId.values()], warnings: failed, onlyInStatusQuery: extra };
}

// Ledger of every order the ticket sent (owner's disk). Until Ironbeam shows it finished it counts
// as OPEN, even when Ironbeam's lists don't show it. The owner can dismiss one after checking.
function ledgerFile(env, acc) {
  return path.join(path.resolve(env.ENGINE8_PAPER_DATA_DIR || "/var/data/replay/engine8-paper"), "ironbeam", `owner-sent-${acc.toLowerCase()}.json`);
}
function readLedger(env, acc) {
  try { const v = JSON.parse(fs.readFileSync(ledgerFile(env, acc), "utf8")); return Array.isArray(v?.sent) ? v.sent : []; } catch { return []; }
}
function writeLedger(env, acc, sent) {
  try {
    const f = ledgerFile(env, acc);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ sent }, null, 2));
    fs.renameSync(tmp, f);
    return true;
  } catch { return false; }
}
// Match the ledger against what Ironbeam shows: finished -> drop; visible open -> keep quietly;
// not visible -> "unconfirmed" (still counts as open).
function reconcileLedger(env, acc, orders) {
  const sent = readLedger(env, acc);
  if (!sent.length) return [];
  const byId = new Map(orders.map((o) => [String(o.orderId), o]));
  const keep = [], unconfirmed = [];
  for (const e of sent) {
    const o = e.orderId ? byId.get(String(e.orderId)) : null;
    if (o && !isWorking(o)) continue; // filled or cancelled: done
    keep.push(e);
    if (!o) unconfirmed.push(e);
  }
  if (keep.length !== sent.length) writeLedger(env, acc, keep);
  return unconfirmed;
}
const isStop = (o) => String(o?.orderType) === ORDER_TYPE.STOP || String(o?.orderType).toUpperCase() === "STOP";

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Constant-time key check. No key configured -> the ticket is closed.
export function ownerKeyOk(provided, env = process.env) {
  const want = String(env.OWNER_ORDER_KEY || "");
  const got = String(provided || "");
  if (want.length < 8 || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

function account(a) {
  const s = String(a || "").toUpperCase();
  return s === "LIVE" ? "LIVE" : s === "DEMO" ? "DEMO" : null;
}

function precheck(env, acc) {
  if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
  if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
  if (env.IRONBEAM_KILL_SWITCH === "1") return { ok: false, error: "KILL_SWITCH_ON" };
  if (acc === "LIVE" && env.IRONBEAM_LIVE_CONFIRMED !== "YES") return { ok: false, error: "LIVE_NOT_CONFIRMED" };
  return null;
}

async function notify(send, title, message) {
  try { await Promise.resolve(send({ title, message, priority: 0 })).catch(() => null); } catch { /* observational */ }
}

// LONG / SHORT / null for an Ironbeam position row.
function posSide(pos) {
  const t = String(pos?.side || pos?.positionSide || "").toUpperCase();
  if (t === "LONG" || t === "BUY") return "LONG";
  if (t === "SHORT" || t === "SELL") return "SHORT";
  if (t) return null; // a side we don't recognise: never guess
  const q = Number(pos?.quantity);
  return q > 0 ? "LONG" : q < 0 ? "SHORT" : null;
}
const isEntry = (o) => !o.parentOrderId && !isStop(o);

// Everything open in MES: positions, entry orders still waiting, and stop coverage.
// Fails closed (ok:false) when Ironbeam can't be read.
async function exposure(c, env = null, acc = null) {
  const [p, o] = [await c.getPositions(), await readOrders(c)];
  if (!p.ok || !o.ok) return { ok: false, error: p.error || o.error || "IRONBEAM_READ_FAILED" };
  const positions = p.positions.filter((x) => isMes(x) && Number(x.quantity) !== 0)
    .map((x) => ({ exchSym: x.exchSym, side: posSide(x), quantity: Math.abs(Number(x.quantity)), price: num(x.price) }));
  const allMes = o.orders.filter((x) => x.orderId && isMes(x));
  const working = allMes.filter((x) => isWorking(x));
  const unconfirmed = env && acc ? reconcileLedger(env, acc, o.orders) : [];
  return { ok: true, positions, working, allMes, unconfirmed, warnings: o.warnings || [] };
}

// One owner action at a time per account (review Dec 11): place / protect / close / cancel /
// move never interleave, so two clicks (two tabs, phone + desktop) can't both pass the cap or
// a Protect stop can't land after a Close.
const locks = new Map();
function oneAtATime(acc, fn) {
  const prev = locks.get(acc) || Promise.resolve();
  // Any action makes the shared status read stale: clear it before and after.
  const wrapped = async () => { statusCache.clear(); clearSharedReads(acc); try { return await fn(); } finally { statusCache.clear(); clearSharedReads(acc); } };
  const run = prev.then(wrapped, wrapped);
  locks.set(acc, run.catch(() => null));
  return run;
}

// Orders the ticket just sent, counted toward the cap for a short while in case Ironbeam's
// order list doesn't show them yet (a quick resend must not slip past the cap).
const RECENT_MS = 20000;
const recent = new Map();
function recentWaiting(acc, working, nowMs = Date.now()) {
  const list = (recent.get(acc) || []).filter((r) => nowMs - r.at < RECENT_MS);
  recent.set(acc, list);
  const seen = new Set(working.map((x) => String(x.orderId)));
  return list.filter((r) => !r.orderId || !seen.has(String(r.orderId)));
}
export function _resetOwnerTicketMemory() { recent.clear(); locks.clear(); statusCache.clear(); fillsCache.clear(); dashCache.clear(); reads.clear(); }

// A stop protects the POSITION only when it is not the stop of an entry still waiting to fill.
function protectingStops(working, stopSide, exchSym) {
  const workingIds = new Set(working.map((x) => String(x.orderId)));
  return working.filter((x) => isStop(x) && isLive(x) && String(x.side).toUpperCase() === stopSide
    && (!exchSym || !x.exchSym || String(x.exchSym) === exchSym)
    && (!x.parentOrderId || !workingIds.has(String(x.parentOrderId))));
}

// One logged-in client per account, reused (a fresh login on every 5 s refresh could trip
// Ironbeam). Tests pass fetchImpl and always get a fresh client.
const clients = new Map();
function client(env, acc, fetchImpl) {
  if (fetchImpl) return createIronbeamClient({ env, account: acc, purpose: "OWNER_TICKET", fetchImpl });
  const k = acc;
  const hit = clients.get(k);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.c;
  const c = createIronbeamClient({ env, account: acc, purpose: "OWNER_TICKET" });
  clients.set(k, { c, at: Date.now() });
  return c;
}

// Shared Ironbeam reads (owner Dec 16, 2026: the ticket and the Ironbeam panel together made
// Ironbeam answer 429). One read per account per kind, shared by the ticket, the panel and every
// tab for ttlMs. Balance and fills: if Ironbeam is busy, the last good read (max 60 s old) comes
// back marked stale. Positions, orders and quotes are NEVER served stale (the ticket must not show
// old data as fresh — review Dec 16). Actions read Ironbeam fresh (exposure()) and wipe these.
const reads = new Map();
const STALE_MAX_MS = 60000;
function sharedRead(key, ttlMs, fn, { bypass = false, allowStale = true } = {}) {
  if (bypass) return fn();
  const e = reads.get(key) || {};
  if (e.p && Date.now() - e.at < ttlMs) return e.p;
  const p = Promise.resolve().then(fn).catch(() => ({ ok: false, error: "READ_EXCEPTION" })).then((r) => {
    if (r?.ok) { e.good = { r, at: Date.now() }; return r; }
    if (allowStale && e.good && Date.now() - e.good.at <= STALE_MAX_MS) {
      return { ...e.good.r, stale: true, staleSec: Math.round((Date.now() - e.good.at) / 1000), staleReason: r?.error || "IRONBEAM_READ_FAILED" };
    }
    return r;
  });
  e.p = p; e.at = Date.now();
  reads.set(key, e);
  return p;
}
function clearSharedReads(acc) {
  // After an action nothing from before it may be shown, not even as "stale" (review Dec 16).
  for (const k of [...reads.keys()]) if (k.startsWith(`${acc}|`)) reads.delete(k);
}
// Positions + orders, shared by the ticket and the panel (3 s).
function readBook(c, acc, bypass) {
  return sharedRead(`${acc}|book`, 3000, async () => {
    const p = await c.getPositions();
    if (!p.ok) return { ok: false, error: p.error || "IRONBEAM_READ_FAILED" };
    const o = await readOrders(c, { quick: true });
    if (!o.ok) return { ok: false, error: o.error || "IRONBEAM_READ_FAILED" };
    return { ok: true, positions: p.positions, orders: o.orders, warnings: o.warnings || [] };
  }, { bypass, allowStale: false });
}
function readQuotes(c, acc, symbols, bypass) {
  const syms = [...new Set(symbols)].sort();
  return sharedRead(`${acc}|quotes|${syms.join(",")}`, 3000, () => c.getQuotes(syms), { bypass, allowStale: false });
}

// Price of the contract on the ticket, so the owner sees he is on the right future.
// Same session as the status read (no extra login). Never fails the status: a bad
// contract or an empty quote just comes back with a reason.
async function contractQuote(c, contract, acc = "X", bypass = true) {
  const code = String(contract || "").trim().toUpperCase();
  if (!code) return null;
  if (!/^MES[FGHJKMNQUVXZ]\d{1,2}$/.test(code)) return { contract: code, ok: false, error: "CONTRACT_NOT_MES" };
  const symbol = mesExchSymFromContract(code);
  const q = await readQuotes(c, acc, [symbol], bypass);
  if (!q.ok) return { contract: code, symbol, ok: false, error: q.error || "QUOTE_READ_FAILED" };
  const row = q.quotes.find((x) => String(x?.s || "").toUpperCase() === symbol) || null;
  if (!row) return { contract: code, symbol, ok: false, error: "NO_QUOTE_YET" };
  return { contract: code, symbol, ok: true, last: num(row.l), bid: num(row.b), ask: num(row.a), high: num(row.hi), low: num(row.lo) };
}

// What is open in the account right now (positions + working MES orders), plus the price of
// the contract typed on the ticket when one is given.
// Several tabs refreshing every 5 s share one read (3 s), so Ironbeam isn't hammered.
const statusCache = new Map();
export async function ownerStatus(args = {}) {
  if (args.fetchImpl) return statusNow(args);
  const k = `${String(args.account).toUpperCase()}|${String(args.contract || "").toUpperCase()}`;
  const hit = statusCache.get(k);
  if (hit && Date.now() - hit.at < 3000) return hit.p;
  const p = statusNow(args);
  statusCache.set(k, { at: Date.now(), p });
  return p;
}
async function statusNow({ account: a, contract, env = process.env, fetchImpl } = {}) {
  try {
    const acc = account(a);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    const c = client(env, acc, fetchImpl);
    const bypass = !!fetchImpl;
    const book = await readBook(c, acc, bypass);
    if (!book.ok) return { ok: false, error: book.error || "IRONBEAM_READ_FAILED" };
    const p = { ok: true, positions: book.positions }, o = { ok: true, orders: book.orders, warnings: book.warnings };
    const unconfirmed = reconcileLedger(env, acc, o.orders).map((e) => ({ orderId: e.orderId, sentAt: e.sentAt, side: e.side, qty: e.qty, contract: e.contract, entryType: e.entryType, limitPrice: e.limitPrice, stop: e.stop, target: e.target, unclear: e.unclear }));
    let quote = null;
    try { quote = await contractQuote(c, contract, acc, bypass); } catch { quote = { ok: false, error: "QUOTE_EXCEPTION" }; }
    // Open P/L per position (owner Dec 11, 2026): last price vs average price, MES $5/pt.
    const open = p.positions.filter((x) => isMes(x) && Number(x.quantity) !== 0);
    let lastBySym = {};
    try {
      const syms = [...new Set(open.map((x) => String(x.exchSym)))];
      if (syms.length) {
        const q = await readQuotes(c, acc, syms, bypass);
        if (q.ok) for (const r of q.quotes) { const l = num(r.l); lastBySym[String(r?.s || "").toUpperCase()] = l !== null && l > 0 ? l : null; }
      }
    } catch { lastBySym = {}; }
    const pnl = open.map((x) => {
      const side = posSide(x), qty = Math.abs(Number(x.quantity)), avg = num(x.price);
      const last = lastBySym[String(x.exchSym).toUpperCase()] ?? null;
      const pts = last !== null && avg !== null && side ? (side === "LONG" ? last - avg : avg - last) : null;
      return { symbol: x.exchSym, side, quantity: qty, avgPrice: avg, last, pointsEach: pts, openPnlUsd: pts === null ? null : Math.round(pts * qty * 5 * 100) / 100 };
    });
    const totalOpenPnlUsd = pnl.length && pnl.every((x) => x.openPnlUsd !== null) ? pnl.reduce((n, x) => n + x.openPnlUsd, 0) : (pnl.length ? null : 0);
    // Protection as the backend counts it (only clearly-live stops not belonging to a waiting
    // entry, same contract) — the page shows this, not its own count (review Dec 16).
    let protection = null;
    try {
      const ex = { positions: p.positions.filter((x) => isMes(x) && Number(x.quantity) !== 0), working: o.orders.filter((x) => x.orderId && isMes(x) && isWorking(x)) };
      const pos = ex.positions[0];
      if (pos) {
        const side = posSide(pos);
        const stopSide = side === "LONG" ? "SELL" : "BUY";
        const stops = protectingStops(ex.working, stopSide, pos.exchSym);
        const ids = new Set(ex.working.map((x) => String(x.orderId)));
        const tgts = ex.working.filter((x) => !isStop(x) && String(x.side).toUpperCase() === stopSide && x.parentOrderId && !ids.has(String(x.parentOrderId)) && (!x.exchSym || x.exchSym === pos.exchSym));
        const qty = Math.abs(Number(pos.quantity));
        const covered = stops.reduce((n, x) => n + Math.abs(num(x.quantity) || 0), 0);
        protection = { side, quantity: qty, covered, protectedAll: covered >= qty, stopPrice: stops.length ? num(stops[0].stopPrice) : null,
          targetPrice: tgts.length ? num(tgts[0].limitPrice) : null, stopPrices: [...new Set(stops.map((x) => num(x.stopPrice)))] };
      }
    } catch { protection = null; }
    return {
      ok: true,
      account: acc,
      protection,
      quote,
      readAt: new Date().toISOString(),
      stale: !!book.stale, staleSec: book.staleSec ?? null, staleReason: book.staleReason ?? null,
      readWarnings: o.warnings || [],
      unconfirmed,
      pnl,
      totalOpenPnlUsd,
      ticketEnabled: env.OWNER_ORDER_TICKET_ENABLED === "1",
      killSwitch: env.IRONBEAM_KILL_SWITCH === "1",
      positions: p.positions.filter((x) => isMes(x) && Number(x.quantity) !== 0)
        .map((x) => ({ symbol: x.exchSym, side: x.side ?? null, quantity: Math.abs(Number(x.quantity)), price: num(x.price) })),
      workingOrders: flattenOrders(o.orders).filter((x) => x.orderId && isMes(x) && isWorking(x))
        .map((x) => ({ orderId: x.orderId, parentOrderId: x.parentOrderId ?? null, symbol: x.exchSym, type: x.orderType, side: x.side, quantity: num(x.quantity), stopPrice: num(x.stopPrice) || null, limitPrice: num(x.limitPrice) || null })),
    };
  } catch {
    return { ok: false, error: "OWNER_STATUS_EXCEPTION" };
  }
}

// Today's trades (owner Dec 16, 2026, #921). READ-ONLY: Ironbeam's fills for the current
// session (getFills) + the order list (for order types), merged with the fills saved by the
// fill recorder, paired FIFO into round trips. Never places, changes or cancels anything.
// If Ironbeam can't be read, the recorded fills alone come back with source RECORDED_ONLY and
// a reason. Never throws. Several tabs share one read for 5 s (one cached login per account).
const fillsCache = new Map();
const FILLS_CACHE_MS = 5000;
export async function ownerFills(args = {}) {
  if (args.fetchImpl || args.clientImpl) return fillsNow(args);
  const k = String(args.account).toUpperCase();
  const hit = fillsCache.get(k);
  if (hit && Date.now() - hit.at < FILLS_CACHE_MS) return hit.p;
  const p = fillsNow(args);
  fillsCache.set(k, { at: Date.now(), p });
  return p;
}
async function fillsNow({ account: a, env = process.env, fetchImpl, clientImpl, nowMs } = {}) {
  const acc = account(a);
  if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  let recorded = {};
  try { recorded = readRecordedFills(env, acc).fills || {}; } catch { recorded = {}; }
  let liveFills = [], orders = [], source = "IRONBEAM+RECORDED", reason = null;
  const warnings = [];
  try {
    const c = clientImpl || client(env, acc, fetchImpl);
    const bypass = !!(fetchImpl || clientImpl);
    const f = await sharedRead(`${acc}|fills`, 15000, () => c.getFills(), { bypass });
    if (f?.ok) {
      liveFills = Array.isArray(f.fills) ? f.fills : [];
      if (f.stale) warnings.push(`FILLS_STALE_${f.staleSec}S:${f.staleReason}`);
      // Order types: the shared book read already has every order (no extra Ironbeam call).
      const o = bypass ? await c.getOrders("ANY").catch(() => ({ ok: false, error: "READ_EXCEPTION" }))
        : await readBook(c, acc, false).then((b) => (b.ok ? { ok: true, orders: b.orders } : b));
      if (o?.ok) orders = flattenOrders(o.orders);
      else warnings.push(`ORDER_TYPES_UNAVAILABLE:${o?.error || "IRONBEAM_READ_FAILED"}`);
      // Save what we read so the journal never misses a fill the page saw (review Dec 16).
      if (!fetchImpl && !clientImpl && liveFills.length) {
        const sv = saveNewFills({ env, account: acc, fills: liveFills, orders: o?.ok ? o.orders : null, nowMs: now });
        if (sv.ok) recorded = sv.fills; else warnings.push("FILL_SAVE_FAILED");
      }
    } else { source = "RECORDED_ONLY"; reason = f?.error || "IRONBEAM_READ_FAILED"; }
  } catch { source = "RECORDED_ONLY"; reason = "IRONBEAM_READ_EXCEPTION"; liveFills = []; orders = []; }
  try {
    const out = buildOwnerTrades({ liveFills, recordedFills: recorded, orders, nowMs: now });
    return { ok: true, account: acc, source, reason, readAt: new Date(now).toISOString(), ...out, warnings: [...warnings, ...out.warnings] };
  } catch {
    return { ok: true, account: acc, source: "RECORDED_ONLY", reason: "TRADES_BUILD_EXCEPTION", readAt: new Date(now).toISOString(), session: null, fills: [], trades: [],
      summary: { trades: 0, wins: 0, losses: 0, flat: 0, netPoints: 0, netUsd: 0, openQty: 0, beforeFees: true }, warnings };
  }
}

// ---- Ironbeam page (owner Dec 16, 2026): account, deposits, journal, one dashboard read ----
// All READ-ONLY at Ironbeam. Deposits are the owner's own number, kept on our disk (never GitHub).
function depositsFile(env, acc) {
  return path.join(path.resolve(env.ENGINE8_PAPER_DATA_DIR || "/var/data/replay/engine8-paper"), "ironbeam", `owner-deposits-${acc.toLowerCase()}.json`);
}
export function readOwnerDeposits(env = process.env, a = "LIVE") {
  const acc = account(a);
  if (!acc) return null;
  try { const v = JSON.parse(fs.readFileSync(depositsFile(env, acc), "utf8")); return Number.isFinite(Number(v?.total)) ? { total: Number(v.total), updatedAt: v.updatedAt ?? null } : null; } catch { return null; }
}
export async function ownerSetDeposits(req = {}, { env = process.env } = {}) {
  const acc = account(req.account);
  if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
  const total = num(req.total);
  if (total === null || total < 0 || total > 10_000_000) return { ok: false, error: "DEPOSITS_TOTAL_INVALID" };
  try {
    const f = depositsFile(env, acc);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp-${process.pid}`;
    const v = { total: Math.round(total * 100) / 100, updatedAt: new Date().toISOString() };
    fs.writeFileSync(tmp, JSON.stringify(v));
    fs.renameSync(tmp, f);
    dashCache.clear();
    return { ok: true, account: acc, ...v };
  } catch { return { ok: false, error: "DEPOSITS_WRITE_FAILED" }; }
}

const bnum = (b, k) => (b && b[k] !== undefined ? num(b[k]) : null);
// Account value now and at the start of the day. Today's P/L (after fees) = value now - value at
// the start of the day - cash added today. Since start = value now - deposits (owner's number).
export async function ownerAccount({ account: a, env = process.env, fetchImpl, clientImpl } = {}) {
  const acc = account(a);
  if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
  try {
    const c = clientImpl || client(env, acc, fetchImpl);
    const bypass = !!(fetchImpl || clientImpl);
    const now = await sharedRead(`${acc}|bal-now`, 15000, () => c.getBalance("CURRENT_OPEN"), { bypass });
    const sod = await sharedRead(`${acc}|bal-sod`, 10 * 60 * 1000, () => c.getBalance("START_OF_DAY"), { bypass });
    if (!now?.ok || !now.balance) return { ok: false, error: now?.error || "BALANCE_READ_FAILED" };
    const b = now.balance, s0 = sod?.ok ? sod.balance : null;
    // Same measure for both reads (review Dec 16): netLiquidity when both have it, else totalEquity.
    const field = bnum(b, "netLiquidity") !== null && (!s0 || bnum(s0, "netLiquidity") !== null) ? "netLiquidity" : "totalEquity";
    const value = bnum(b, field);
    const startValue = s0 ? bnum(s0, field) : null;
    const added = bnum(b, "cashAddedToday") ?? 0;
    const mi = b.marginInfo || {};
    const margin = num(mi.marginOW?.initialTotalMargin ?? mi.marginO?.initialTotalMargin ?? mi.marginOWI?.initialTotalMargin);
    const dep = readOwnerDeposits(env, acc);
    const r2 = (v) => (v === null ? null : Math.round(v * 100) / 100);
    return {
      ok: true, account: acc,
      stale: !!now.stale, staleSec: now.staleSec ?? null,
      // Owner Dec 16, 2026: show the Ironbeam account number on the panel. Read from the Render
      // setting at run time, never written in code or on GitHub.
      accountNumber: (() => { try { return ironbeamConfig(env, acc, "OWNER_TICKET").accountId || null; } catch { return null; } })(),
      value: r2(value), cash: r2(bnum(b, "cashBalance")), openPnl: r2(bnum(b, "openTradeEquity")),
      todayPnl: value !== null && startValue !== null ? r2(value - startValue - added) : null,
      todayPnlReason: startValue === null ? (sod?.error || "START_OF_DAY_BALANCE_UNAVAILABLE") : null,
      startOfDayValue: r2(startValue), cashAddedToday: r2(added), marginUsed: r2(margin),
      deposits: dep?.total ?? null, depositsUpdatedAt: dep?.updatedAt ?? null,
      sinceStart: value !== null && dep ? r2(value - dep.total) : null,
    };
  } catch { return { ok: false, error: "ACCOUNT_READ_EXCEPTION" }; }
}

// Every trade ever recorded for the account (the journal).
export async function ownerJournal({ account: a, env = process.env } = {}) {
  const acc = account(a);
  if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
  try {
    const rec = readRecordedFills(env, acc);
    return { ok: true, account: acc, ...buildOwnerJournal({ recordedFills: rec.fills || {}, orderTypes: rec.orderTypes || {} }) };
  } catch { return { ok: false, error: "JOURNAL_BUILD_EXCEPTION" }; }
}

// One read for the Ironbeam page: position + orders (status), account, today's trades, journal.
// Shared by tabs for 4 s. Never throws; each part reports its own error.
const dashCache = new Map();
export async function ownerDashboard(args = {}) {
  const acc = account(args.account);
  if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
  if (!args.fetchImpl) {
    const hit = dashCache.get(acc);
    if (hit && Date.now() - hit.at < 4000) return hit.p;
  }
  const p = (async () => {
    const safe = (pr) => Promise.resolve(pr).catch(() => ({ ok: false, error: "READ_EXCEPTION" }));
    const [status, acct, today, journal] = await Promise.all([
      safe(ownerStatus({ account: acc, env: args.env, fetchImpl: args.fetchImpl })),
      safe(ownerAccount({ account: acc, env: args.env, fetchImpl: args.fetchImpl })),
      safe(ownerFills({ account: acc, env: args.env, fetchImpl: args.fetchImpl })),
      safe(ownerJournal({ account: acc, env: args.env })),
    ]);
    // A missed fill makes the journal think a position is open when Ironbeam says flat (or the
    // other way round). Say so instead of trusting it (review Dec 16).
    const warnings = [];
    try {
      if (status?.ok && journal?.ok) {
        const ib = {};
        for (const x of status.positions || []) ib[String(x.symbol || "").replace(/^XCME:/, "").replace(".", "")] = (posSide(x) === "SHORT" ? -1 : 1) * Math.abs(Number(x.quantity) || 0);
        const jr = {};
        for (const t of (journal.trades || []).filter((t) => t.open)) jr[t.contract] = (jr[t.contract] || 0) + (t.side === "SHORT" ? -1 : 1) * t.qty;
        for (const c of new Set([...Object.keys(ib), ...Object.keys(jr)])) {
          if ((ib[c] || 0) !== (jr[c] || 0)) warnings.push(`JOURNAL_DIFFERS_FROM_IRONBEAM:${c}:journal ${jr[c] || 0} vs Ironbeam ${ib[c] || 0}`);
        }
      }
    } catch { /* observational */ }
    return { ok: true, account: acc, readAt: new Date().toISOString(), status, accountInfo: acct, today, journal, warnings };
  })();
  if (!args.fetchImpl) dashCache.set(acc, { at: Date.now(), p });
  return p;
}

// Place: { account, contract ("MESH27"), side BUY|SELL, quantity, entryType LIMIT|MARKET,
//          limitPrice, stopPrice, targetPrice? }
export async function ownerPlaceOrder(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => placeOrderNow(req, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function placeOrderNow(req, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    const blocked = precheck(env, acc);
    if (blocked) return blocked;
    // Only micro contracts, typed as MES + month + year (e.g. MESH27); never the big ES.
    const exchSym = /^MES[FGHJKMNQUVXZ]\d{1,2}$/.test(String(req.contract || "").trim().toUpperCase()) ? mesExchSymFromContract(req.contract) : null;
    if (!exchSym) return { ok: false, error: "CONTRACT_NOT_MES" };
    const side = String(req.side || "").toUpperCase();
    if (side !== "BUY" && side !== "SELL") return { ok: false, error: "SIDE_MUST_BE_BUY_OR_SELL" };
    const entryType = String(req.entryType || "LIMIT").toUpperCase();
    // Prices exactly as the owner typed them; each must be on the 0.25 MES tick.
    const onTick = (v) => v !== null && Math.abs(v * 4 - Math.round(v * 4)) < 1e-9;
    const limitPrice = entryType === "LIMIT" ? num(req.limitPrice) : null;
    const stop = num(req.stopPrice);
    const target = num(req.targetPrice);
    if (entryType === "LIMIT" && !onTick(limitPrice)) return { ok: false, error: "LIMIT_PRICE_MUST_BE_ON_0.25_TICK" };
    if (!onTick(stop)) return { ok: false, error: "STOP_PRICE_MUST_BE_ON_0.25_TICK" };
    if (target !== null && !onTick(target)) return { ok: false, error: "TARGET_PRICE_MUST_BE_ON_0.25_TICK" };
    const qty = num(req.quantity);
    if (!(qty >= 1) || !Number.isInteger(qty)) return { ok: false, error: "SIZE_MUST_BE_A_WHOLE_NUMBER_1_OR_MORE" };
    const c = client(env, acc, fetchImpl);
    // Owner Dec 11, 2026: the cap is on the TOTAL (open position + entry orders still waiting +
    // this order), not per order. And an order against an open position is refused: closing
    // goes through CLOSE POSITION, so no stop or target is left behind.
    const ex = await exposure(c, env, acc);
    if (!ex.ok) return { ok: false, error: "CANNOT_READ_OPEN_POSITION", detail: ex.error };
    const want = side === "BUY" ? "LONG" : "SHORT";
    if (ex.positions.some((x) => x.side && x.side !== want)) return { ok: false, error: "OPPOSITE_TO_OPEN_POSITION_USE_CLOSE_POSITION" };
    if (ex.positions.some((x) => !x.side)) return { ok: false, error: "POSITION_SIDE_UNKNOWN" };
    const waiting = ex.working.filter((x) => isEntry(x) && String(x.side).toUpperCase() !== (side === "BUY" ? "SELL" : "BUY"));
    if (ex.working.some((x) => isEntry(x) && String(x.side).toUpperCase() === (side === "BUY" ? "SELL" : "BUY"))) return { ok: false, error: "OPPOSITE_ENTRY_ORDER_WORKING_CANCEL_IT_FIRST" };
    const cap = ironbeamConfig(env, acc, "OWNER_TICKET").contracts;
    const unconf = ex.unconfirmed; // every MES contract counts (Z26/H27 roll week)
    if (unconf.some((x) => x.side !== side)) return { ok: false, error: "UNCONFIRMED_OPPOSITE_ORDER_CHECK_IRONBEAM" };
    const justSent = recentWaiting(acc, ex.working).filter((r) => !unconf.some((u) => u.orderId && String(u.orderId) === String(r.orderId)));
    if (justSent.some((x) => x.side !== side)) return { ok: false, error: "OPPOSITE_ENTRY_ORDER_WORKING_CANCEL_IT_FIRST" };
    const open = ex.positions.reduce((n, x) => n + x.quantity, 0) + waiting.reduce((n, x) => n + Math.abs(num(x.quantity) || 0), 0)
      + justSent.reduce((n, x) => n + x.qty, 0) + unconf.reduce((n, x) => n + (num(x.qty) || 0), 0);
    if (open + qty > cap) return { ok: false, error: "TOTAL_OVER_CAP", cap, alreadyOpen: open, room: Math.max(0, cap - open) };
    // Owner Dec 22 2026 07:34: every contract gets its own bracket (its own stop and target, linked
    // by Ironbeam), so each one can be moved or closed on its own. N contracts = N 1-contract orders.
    // Stops at the first refused or unclear answer; the ones already sent stand (each is protected).
    const summary = `${side} ${qty} ${req.contract} ${entryType}${limitPrice !== null ? ` @ ${limitPrice}` : ""} | stop ${stop}${target !== null ? ` | target ${target}` : ""} | ${qty} separate 1-contract orders`;
    const sent = [];
    let last = null;
    for (let i = 0; i < qty; i++) {
      const r = await c.placeEntryWithStop({ exchSym, side, quantity: 1, entryType, limitPrice, stopLoss: stop, takeProfit: target });
      last = r;
      if (r.ok || r.unclear) {
        const l = recent.get(acc) || []; l.push({ at: Date.now(), qty: 1, side, orderId: r.orderId ?? null }); recent.set(acc, l);
        const led = readLedger(env, acc);
        led.push({ orderId: r.orderId ?? null, sentAt: new Date().toISOString(), side, qty: 1, exchSym, contract: String(req.contract).toUpperCase(), entryType, limitPrice, stop, target, unclear: Boolean(r.unclear) });
        if (!writeLedger(env, acc, led)) {
          console.log(JSON.stringify({ event: "OWNER_ORDER_TICKET_LEDGER_WRITE_FAILED", account: acc }));
          await notify(send, `Ironbeam ${acc}: order sent but NOT recorded`, "The ticket could not save its own record of this order. If Ironbeam hides it, the ticket won't count it. Check Ironbeam before sending another.");
        }
      }
      console.log(JSON.stringify({ event: "OWNER_ORDER_TICKET_PLACE", account: acc, ok: r.ok, error: r.error ?? null, orderId: r.orderId ?? null, part: `${i + 1}/${qty}`, summary }));
      if (!r.ok) break;
      sent.push(r.orderId ?? null);
    }
    if (sent.length === qty) {
      await notify(send, `Ironbeam ${acc}: your order sent`, summary);
      return { ok: true, account: acc, orderId: sent[0], orderIds: sent, summary };
    }
    const done = `${sent.length} of ${qty} sent`;
    if (last?.unclear) {
      await notify(send, `Ironbeam ${acc}: your order MAY HAVE BEEN SENT`, `${summary}\n${done}; contract ${sent.length + 1}: no clear answer (${last.error}). Check open orders before sending again.`);
      return { ok: false, error: "UNCLEAR_MAY_HAVE_BEEN_SENT_CHECK_BEFORE_RESENDING", detail: last.error, sent: sent.length, orderIds: sent, summary };
    }
    await notify(send, `Ironbeam ${acc}: your order ${sent.length ? "PARTLY " : ""}REFUSED`, `${summary}\n${done}. ${last?.error ?? ""}`);
    return { ok: false, error: sent.length ? "PARTLY_SENT" : last?.error, detail: last?.data ?? null, sent: sent.length, orderIds: sent, summary };
  } catch {
    return { ok: false, error: "OWNER_PLACE_EXCEPTION" };
  }
}

// Move every working MES stop in the account to stopPrice (owner's choice: up or down).
export async function ownerMoveStop(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => moveStopNow(req, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function moveStopNow(req, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    const blocked = precheck(env, acc);
    if (blocked) return blocked;
    const price = num(req.stopPrice);
    if (price === null || Math.abs(price * 4 - Math.round(price * 4)) > 1e-9) return { ok: false, error: "STOP_PRICE_MUST_BE_ON_0.25_TICK" };
    const c = client(env, acc, fetchImpl);
    const o = await readOrders(c);
    if (!o.ok) return { ok: false, error: o.error };
    const stops = flattenOrders(o.orders).filter((x) => x.orderId && isMes(x) && isWorking(x) && isStop(x));
    if (stops.length === 0) return { ok: false, error: "NO_WORKING_STOP" };
    const results = [];
    for (const s of stops) {
      const sq = Math.abs(num(s.quantity) || 0);
      if (!(sq >= 1)) { results.push({ orderId: s.orderId, from: num(s.stopPrice), ok: false, error: "ORDER_SIZE_UNREADABLE" }); continue; }
      const r = await c.moveStop({ orderId: s.orderId, quantity: sq, stopPrice: price });
      results.push({ orderId: s.orderId, from: num(s.stopPrice), ok: r.ok, error: r.error ?? null });
    }
    const allOk = results.every((x) => x.ok);
    console.log(JSON.stringify({ event: "OWNER_ORDER_TICKET_MOVE_STOPS", account: acc, ok: allOk, stopPrice: price, results }));
    await notify(send, `Ironbeam ${acc}: stop ${allOk ? "moved" : "move FAILED"}`, `Stop -> ${price} (${results.filter((x) => x.ok).length}/${results.length})`);
    return { ok: allOk, account: acc, stopPrice: price, results };
  } catch {
    return { ok: false, error: "OWNER_MOVE_STOP_EXCEPTION" };
  }
}

// The owner checked Ironbeam and an unconfirmed ticket order is not there: drop it from the ledger.
export async function ownerDismissSent(req = {}, { env = process.env } = {}) {
  const acc = account(req.account);
  if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
  const id = String(req.orderId ?? "");
  const sent = readLedger(env, acc);
  const keep = sent.filter((e) => String(e.orderId ?? "") !== id || (req.sentAt && e.sentAt !== req.sentAt));
  if (keep.length === sent.length) return { ok: false, error: "NOT_IN_LEDGER" };
  statusCache.clear();
  return writeLedger(env, acc, keep) ? { ok: true, removed: sent.length - keep.length } : { ok: false, error: "LEDGER_WRITE_FAILED" };
}

// Edit ONE order (owner Dec 11, 2026): move the stop or the target of one contract without
// touching the others. The stop must stay on the losing side of price, the target on the
// winning side, so an edit can never fill straight away by mistake. Size never changes.
export async function ownerEditOrder(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => editOrderNow(req, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function editOrderNow(req, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    const blocked = precheck(env, acc);
    if (blocked) return blocked;
    const id = String(req.orderId || "").trim();
    const price = num(req.price);
    if (!id) return { ok: false, error: "ORDER_ID_REQUIRED" };
    if (price === null || Math.abs(price * 4 - Math.round(price * 4)) > 1e-9) return { ok: false, error: "PRICE_MUST_BE_ON_0.25_TICK" };
    const c = client(env, acc, fetchImpl);
    const ex = await exposure(c, env, acc);
    if (!ex.ok) return { ok: false, error: ex.error };
    const o = ex.working.find((x) => String(x.orderId) === id);
    if (!o) return { ok: false, error: "NO_WORKING_ORDER_WITH_THAT_ID" };
    const kind = isStop(o) ? "STOP" : String(o.orderType).toUpperCase() === "LIMIT" || String(o.orderType) === ORDER_TYPE.LIMIT ? "LIMIT" : null;
    if (!kind) return { ok: false, error: "ONLY_STOP_OR_LIMIT_CAN_BE_EDITED" };
    const qty = Math.abs(num(o.quantity) || 0);
    if (!(qty >= 1)) return { ok: false, error: "ORDER_SIZE_UNREADABLE_NOTHING_CHANGED" };
    const q = await c.getQuotes([o.exchSym]).catch(() => null);
    const row = q?.ok ? q.quotes.find((x) => String(x?.s || "").toUpperCase() === String(o.exchSym).toUpperCase()) : null;
    const last = row ? num(row.l) : null, bid = row ? num(row.b) : null, ask = row ? num(row.a) : null;
    const known = [last, bid, ask].filter((v) => v !== null);
    if (!known.length) return { ok: false, error: "NO_PRICE_TO_CHECK_TRY_AGAIN_IN_15S" };
    const hi = Math.max(...known), lo = Math.min(...known);
    const buy = String(o.side).toUpperCase() === "BUY";
    const ids = new Set(ex.working.map((x) => String(x.orderId)));
    // An entry's stop/target may carry a held status while the entry waits: look at all of them.
    const DONE = /^(CANCELLED|CANCELED|FILLED|REJECTED|EXPIRED|DONE_FOR_DAY)$/;
    const kids = ex.allMes.filter((x) => String(x.parentOrderId ?? "") === String(o.orderId) && !DONE.test(String(x.status || "").toUpperCase()));
    const parent = o.parentOrderId && ids.has(String(o.parentOrderId)) ? ex.working.find((x) => String(x.orderId) === String(o.parentOrderId)) : null;
    const role = kind === "STOP" ? "STOP" : !o.parentOrderId ? "ENTRY" : "TARGET";
    // Never marketable on either side of the quote: BUY stop above all of last/bid/ask, SELL stop
    // below all; BUY limit below all, SELL limit above all.
    if (kind === "STOP" && (buy ? !(price > hi) : !(price < lo))) return { ok: false, error: buy ? "BUY_STOP_MUST_BE_ABOVE_PRICE" : "SELL_STOP_MUST_BE_BELOW_PRICE", price: buy ? hi : lo };
    if (kind === "LIMIT" && (buy ? !(price < lo) : !(price > hi))) return { ok: false, error: `${buy ? "BUY" : "SELL"}_${role}_MUST_BE_${buy ? "BELOW" : "ABOVE"}_PRICE`, price: buy ? lo : hi };
    // Keep a waiting bracket in order (review Dec 11): entry strictly between its stop and target;
    // a waiting entry's stop/target stay on the right side of the entry.
    if (role === "ENTRY") {
      const st = kids.find((x) => isStop(x)), tg = kids.find((x) => !isStop(x));
      if (!st) return { ok: false, error: "ENTRY_STOP_NOT_FOUND_NOTHING_CHANGED" };
      const sp = st ? num(st.stopPrice) : null, tp = tg ? num(tg.limitPrice) : null;
      if (sp !== null && (buy ? !(price > sp) : !(price < sp))) return { ok: false, error: "ENTRY_WOULD_PASS_ITS_OWN_STOP", stop: sp };
      if (tp !== null && (buy ? !(price < tp) : !(price > tp))) return { ok: false, error: "ENTRY_WOULD_PASS_ITS_OWN_TARGET", target: tp };
    }
    if (parent) {
      const ep = num(parent.limitPrice);
      if (ep !== null && ep > 0) {
        // Child side is opposite the entry: SELL stop / SELL target belong to a BUY entry.
        if (role === "STOP" && (buy ? !(price > ep) : !(price < ep))) return { ok: false, error: "STOP_WOULD_PASS_ITS_ENTRY", entry: ep };
        if (role === "TARGET" && (buy ? !(price < ep) : !(price > ep))) return { ok: false, error: "TARGET_WOULD_PASS_ITS_ENTRY", entry: ep };
      }
    }
    const from = kind === "STOP" ? num(o.stopPrice) : num(o.limitPrice);
    const r = kind === "STOP" ? await c.moveStop({ orderId: o.orderId, quantity: qty, stopPrice: price }) : await c.moveLimit({ orderId: o.orderId, quantity: qty, limitPrice: price });
    const summary = `${role.toLowerCase()} ${o.side} ${qty} ${from} -> ${price}`;
    console.log(JSON.stringify({ event: "OWNER_ORDER_TICKET_EDIT", account: acc, ok: r.ok, error: r.error ?? null, summary }));
    await notify(send, `Ironbeam ${acc}: ${r.ok ? "order moved" : "move FAILED"}`, r.ok ? summary : `${summary}\n${r.error}`);
    return r.ok ? { ok: true, account: acc, orderId: o.orderId, kind, from, price, summary } : { ok: false, error: r.error, summary };
  } catch {
    return { ok: false, error: "OWNER_EDIT_EXCEPTION" };
  }
}

// Cancel every working MES order in the account (does not close a filled position).
export async function ownerCancelAll(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => cancelAllNow(req, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function cancelAllNow(req, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const c = client(env, acc, fetchImpl);
    const o = await readOrders(c);
    if (!o.ok) return { ok: false, error: o.error };
    const work = flattenOrders(o.orders).filter((x) => x.orderId && isMes(x) && isWorking(x));
    const results = [];
    for (const w of work) results.push({ orderId: w.orderId, ok: (await c.cancelOrder(w.orderId)).ok });
    await notify(send, `Ironbeam ${acc}: orders cancelled`, `${results.filter((x) => x.ok).length}/${results.length} cancelled`);
    return { ok: results.every((x) => x.ok), account: acc, results };
  } catch {
    return { ok: false, error: "OWNER_CANCEL_EXCEPTION" };
  }
}

// Cancel ONE order group (owner Dec 11, 2026): the order with this id plus its stop/target
// children (orders whose parentOrderId is this id). Other orders are left alone.
export async function ownerCancelGroup(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => cancelGroupNow(req, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function cancelGroupNow(req, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const id = String(req.orderId || "").trim();
    if (!id) return { ok: false, error: "ORDER_ID_REQUIRED" };
    const c = client(env, acc, fetchImpl);
    const ex = await exposure(c, env, acc);
    if (!ex.ok) return { ok: false, error: ex.error };
    const group = ex.working.filter((x) => String(x.orderId) === id || String(x.parentOrderId ?? "") === id);
    if (group.length === 0) return { ok: false, error: "NO_WORKING_ORDER_WITH_THAT_ID" };
    // Cancelling a stop that protects an open position needs the owner's explicit OK.
    if (ex.positions.some((pos) => !pos.side)) return { ok: false, error: "POSITION_SIDE_UNKNOWN" };
    const protects = ex.positions.some((pos) => {
      const prot = protectingStops(ex.working, pos.side === "LONG" ? "SELL" : "BUY", pos.exchSym).map((x) => String(x.orderId));
      return group.some((g) => prot.includes(String(g.orderId)));
    });
    if (protects && req.confirmNoStop !== true) return { ok: false, error: "THIS_IS_YOUR_POSITION_STOP_CONFIRM_TO_CANCEL" };
    const seen = new Set();
    const results = [];
    for (const w of group) {
      if (seen.has(String(w.orderId))) continue;
      seen.add(String(w.orderId));
      results.push({ orderId: w.orderId, ok: (await c.cancelOrder(w.orderId)).ok });
    }
    await notify(send, `Ironbeam ${acc}: one order cancelled`, `group ${id}: ${results.filter((x) => x.ok).length}/${results.length} cancelled`);
    return { ok: results.every((x) => x.ok), account: acc, orderId: id, results };
  } catch {
    return { ok: false, error: "OWNER_CANCEL_GROUP_EXCEPTION" };
  }
}

// Protect position (owner Dec 11, 2026): one STOP for the part of the open position that has
// no stop yet, at the owner's price. Risk reducing: allowed even with the kill switch on.
// The stop must be on the losing side of the current price (above it for a short).
export async function ownerProtectPosition(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => protectNow(req, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function protectNow(req, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const price = num(req.stopPrice);
    if (price === null || Math.abs(price * 4 - Math.round(price * 4)) > 1e-9) return { ok: false, error: "STOP_PRICE_MUST_BE_ON_0.25_TICK" };
    const c = client(env, acc, fetchImpl);
    const ex = await exposure(c, env, acc);
    if (!ex.ok) return { ok: false, error: ex.error };
    if (ex.positions.length === 0) return { ok: false, error: "NO_OPEN_POSITION" };
    if (ex.positions.length > 1) return { ok: false, error: "MORE_THAN_ONE_MES_POSITION" };
    const pos = ex.positions[0];
    if (!pos.side) return { ok: false, error: "POSITION_SIDE_UNKNOWN" };
    const stopSide = pos.side === "LONG" ? "SELL" : "BUY";
    const covered = protectingStops(ex.working, stopSide, pos.exchSym).reduce((n, x) => n + Math.abs(num(x.quantity) || 0), 0);
    const need = pos.quantity - covered;
    if (need <= 0) return { ok: false, error: "ALREADY_FULLY_PROTECTED_USE_MOVE_STOP", covered, position: pos.quantity };
    if (need > MES_CLOSE_SANITY_MAX) return { ok: false, error: "QUANTITY_OVER_SANITY_LIMIT" };
    const q = await c.getQuotes([pos.exchSym]).catch(() => null);
    const row = q?.ok ? q.quotes.find((x) => String(x?.s || "").toUpperCase() === pos.exchSym) : null;
    const mkt = row ? (num(row.l) ?? num(row.a) ?? num(row.b)) : null;
    if (mkt === null) return { ok: false, error: "NO_PRICE_TO_CHECK_STOP_TRY_AGAIN_IN_15S" };
    if (pos.side === "SHORT" ? !(price > mkt) : !(price < mkt)) {
      return { ok: false, error: pos.side === "SHORT" ? "STOP_MUST_BE_ABOVE_PRICE_FOR_A_SHORT" : "STOP_MUST_BE_BELOW_PRICE_FOR_A_LONG", price: mkt };
    }
    const r = await c.placeProtectiveStop({ exchSym: pos.exchSym, side: stopSide, quantity: need, stopPrice: price });
    const summary = `STOP ${stopSide} ${need} @ ${price} for ${pos.side} ${pos.quantity} ${pos.exchSym}`;
    console.log(JSON.stringify({ event: "OWNER_ORDER_TICKET_PROTECT", account: acc, ok: r.ok, error: r.error ?? null, summary }));
    await notify(send, `Ironbeam ${acc}: ${r.ok ? "position protected" : "protect FAILED"}`, r.ok ? summary : `${summary}\n${r.error}`);
    return r.ok ? { ok: true, account: acc, orderId: r.orderId, quantity: need, stopPrice: price, summary } : { ok: false, error: r.error, summary };
  } catch {
    return { ok: false, error: "OWNER_PROTECT_EXCEPTION" };
  }
}

// Close position (owner Dec 11, 2026): cancel every working MES order first (so no stop or
// target is left behind), then sell/buy at market to flatten each MES position.
// Allowed even while the kill switch is on (it only reduces risk).
export async function ownerClosePosition(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => closeNow(req, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function closeNow(req, { env = process.env, send = sendPushover, fetchImpl, pollMs = 1200, polls = 5 } = {}) {
  try {
    const acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const c = client(env, acc, fetchImpl);
    // Check BEFORE cancelling anything that every position can be closed (owner Dec 11, 2026:
    // a close once cancelled the stop and then could not close a 3-lot). If not, touch nothing.
    const pre = await exposure(c, env, acc);
    if (!pre.ok) return { ok: false, error: pre.error };
    if (pre.positions.some((x) => !x.side)) return { ok: false, error: "POSITION_SIDE_UNKNOWN_NOTHING_CHANGED" };
    if (pre.positions.some((x) => x.quantity > MES_CLOSE_SANITY_MAX)) return { ok: false, error: "QUANTITY_OVER_SANITY_LIMIT_NOTHING_CHANGED" };
    // Cancel every order that may still fill (not those already being cancelled).
    const work = pre.working.filter((x) => !isCancelling(x));
    const cancelled = [];
    for (const w of work) cancelled.push({ orderId: w.orderId, status: w.status ?? null, ok: (await c.cancelOrder(w.orderId)).ok });
    // Re-check a few times (Ironbeam answers a cancel with PENDING_CANCEL for a moment). Only a
    // clearly LIVE order blocks the close; rows still cancelling or with an odd status don't.
    let still = null, cancelling = [];
    for (let i = 0; i < polls; i++) {
      if (i > 0 && pollMs > 0) await new Promise((r) => setTimeout(r, pollMs));
      const o2 = await readOrders(c);
      if (!o2.ok) { still = null; continue; }
      const mes = o2.orders.filter((x) => x.orderId && isMes(x));
      still = mes.filter((x) => isLive(x));
      cancelling = mes.filter((x) => isCancelling(x));
      if (still.length === 0 && cancelling.length === 0) break;
      if (still.length === 0 && i >= 2) break; // only cancelling rows left after ~2.5 s: go
    }
    // From here some stops may already be cancelled: any failure is reported as NO STOP.
    const openAtStart = pre.positions.length > 0;
    const noStop = async (why) => {
      if (openAtStart) await notify(send, `Ironbeam ${acc}: CLOSE FAILED — POSITION MAY HAVE NO STOP`, why);
      return { ok: false, error: openAtStart ? "CLOSE_FAILED_POSITION_OPEN_NO_STOP" : "CLOSE_FAILED_ORDERS_PARTLY_CANCELLED", detail: why, cancelled };
    };
    if (!still || still.length > 0) return noStop(`${still ? still.length : "?"} order(s) could not be cancelled; position not closed. Check Ironbeam now.`);
    const p = await c.getPositions();
    if (!p.ok) return noStop(`Could not re-read the position (${p.error}). Check Ironbeam now.`);
    const closed = [];
    for (const pos of p.positions.filter((x) => isMes(x) && Number(x.quantity) !== 0)) {
      const qty = Math.abs(Number(pos.quantity));
      const sideTxt = String(pos.side || pos.positionSide || "").toUpperCase();
      const isLong = sideTxt === "LONG" || sideTxt === "BUY" || (!sideTxt && Number(pos.quantity) > 0);
      const isShort = sideTxt === "SHORT" || sideTxt === "SELL" || (!sideTxt && Number(pos.quantity) < 0);
      if (!isLong && !isShort) { closed.push({ symbol: pos.exchSym, ok: false, error: "POSITION_SIDE_UNKNOWN" }); continue; }
      const r = await c.placeFlattenOrder({ exchSym: pos.exchSym, side: isLong ? "SELL" : "BUY", quantity: qty });
      closed.push({ symbol: pos.exchSym, side: isLong ? "LONG" : "SHORT", quantity: qty, ok: r.ok, error: r.error ?? null });
    }
    const ok = closed.every((x) => x.ok);
    if (ok && cancelling.length) await notify(send, `Ironbeam ${acc}: closed — ${cancelling.length} order(s) still cancelling`, "Position closed at market, but a stop or order was still being cancelled. If it fills before the cancel lands it could open a NEW position. Check Ironbeam now.");
    if (!ok) {
      await notify(send, `Ironbeam ${acc}: CLOSE FAILED — POSITION OPEN WITH NO STOP`, closed.filter((x) => !x.ok).map((x) => `${x.symbol} ${x.error}`).join("\n"));
      return { ok: false, error: "CLOSE_FAILED_POSITION_OPEN_NO_STOP", account: acc, cancelled, closed };
    }
    await notify(send, `Ironbeam ${acc}: position ${ok ? "CLOSED" : "close FAILED"}`,
      closed.length ? closed.map((x) => `${x.side ?? ""} ${x.quantity ?? ""} ${x.symbol} ${x.ok ? "closed at market" : x.error}`).join("\n") : "No open position.");
    return { ok, account: acc, cancelled, closed };
  } catch {
    return { ok: false, error: "CLOSE_FAILED_POSITION_OPEN_NO_STOP", detail: "OWNER_CLOSE_EXCEPTION" };
  }
}

// Close PART of a position, or split its stop into one stop per contract (owner Dec 21, 2026:
// "sell one independently" + "change stops on each contract independently").
// Rule sheet: docs/strategy1/OWNER_TICKET_CLOSE_PART_RULE_SHEET.md
// closeQty 0 = split only (no market order). Every check runs before anything changes; the new
// stops are sized from Ironbeam's re-read position, one 1-contract stop per contract left, so the
// existing per-order Move can move each contract's stop alone. The target is not put back.
// Risk reducing: allowed with the kill switch on.
export async function ownerClosePart(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => closePartNow({ ...req, mode: "CLOSE" }, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
export async function ownerSplitStops(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => closePartNow({ ...req, mode: "SPLIT", quantity: 0 }, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function closePartNow(req, { env = process.env, send = sendPushover, fetchImpl, pollMs = 1200, polls = 5 } = {}) {
  let cancelled = [], touched = false, acc = null;
  try {
    acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const split = req.mode === "SPLIT";
    const n = split ? 0 : Number(req.quantity);
    if (!split && !(Number.isInteger(n) && n >= 1)) return { ok: false, error: "QUANTITY_MUST_BE_A_WHOLE_NUMBER_1_OR_MORE" };
    // Review Dec 21: never touch the Engine 8 Strategy 1 mirror's orders (it manages its own stops).
    const MIRROR_ACTIVE = new Set(["PLACING", "OPEN", "PARTIAL", "ATTENTION"]);
    if (Object.values(readMirrorState(env, acc).trades || {}).some((t) => MIRROR_ACTIVE.has(String(t?.status)))) return { ok: false, error: "ENGINE8_MIRROR_TRADE_OPEN_ON_THIS_ACCOUNT_NOTHING_CHANGED" };
    const c = client(env, acc, fetchImpl);
    const ex = await exposure(c, env, acc);
    if (!ex.ok) return { ok: false, error: ex.error };
    if (ex.positions.length === 0) return { ok: false, error: "NO_OPEN_POSITION" };
    if (ex.positions.length > 1) return { ok: false, error: "MORE_THAN_ONE_MES_POSITION_NOTHING_CHANGED" };
    const pos = ex.positions[0];
    if (!pos.side) return { ok: false, error: "POSITION_SIDE_UNKNOWN_NOTHING_CHANGED" };
    if (pos.quantity > MES_CLOSE_SANITY_MAX) return { ok: false, error: "QUANTITY_OVER_SANITY_LIMIT_NOTHING_CHANGED" };
    if (split && pos.quantity < 2) return { ok: false, error: "ONE_CONTRACT_NOTHING_TO_SPLIT" };
    if (!split && n >= pos.quantity) return { ok: false, error: "USE_CLOSE_POSITION_TO_CLOSE_ALL", position: pos.quantity };
    if (ex.working.some((x) => isEntry(x) && isLive(x))) return { ok: false, error: "AN_ENTRY_ORDER_IS_WAITING_CANCEL_IT_FIRST_NOTHING_CHANGED" };
    const stopSide = pos.side === "LONG" ? "SELL" : "BUY";
    const stops = protectingStops(ex.working, stopSide, pos.exchSym);
    if (stops.length === 0) return { ok: false, error: "NO_STOP_ON_POSITION_USE_PROTECT_FIRST_NOTHING_CHANGED" };
    // One price per contract covered. Keep the tightest stops (closest to price) for what stays.
    const prices = [];
    for (const s of stops) {
      const q = Math.abs(num(s.quantity) || 0), sp = num(s.stopPrice);
      if (!(q >= 1) || sp === null) return { ok: false, error: "STOP_SIZE_OR_PRICE_UNREADABLE_NOTHING_CHANGED" };
      for (let i = 0; i < q; i++) prices.push(sp);
    }
    prices.sort((a, b) => (pos.side === "SHORT" ? a - b : b - a)); // tightest first
    const q = await c.getQuotes([pos.exchSym]).catch(() => null);
    const row = q?.ok ? q.quotes.find((x) => String(x?.s || "").toUpperCase() === pos.exchSym) : null;
    const known = row ? [num(row.l), num(row.b), num(row.a)].filter((v) => v !== null) : [];
    if (!known.length) return { ok: false, error: "NO_PRICE_TRY_AGAIN_IN_15S_NOTHING_CHANGED" };
    const hi = Math.max(...known), lo = Math.min(...known);
    if (prices.some((sp) => (pos.side === "SHORT" ? !(sp > hi) : !(sp < lo)))) return { ok: false, error: "A_STOP_IS_AT_OR_PAST_PRICE_NOTHING_CHANGED", price: pos.side === "SHORT" ? hi : lo };

    // From here orders change. Cancel the position's stop and target orders (every working MES order:
    // no entry is waiting, checked above) with the same re-check as CLOSE POSITION.
    touched = true;
    const work = ex.working.filter((x) => !isCancelling(x));
    for (const w of work) cancelled.push({ orderId: w.orderId, ok: (await c.cancelOrder(w.orderId)).ok });
    // Review Dec 21 #3: wait until every old order is really gone (not live, not still cancelling).
    // A stop still cancelling could fill on top of the new ones and flip the position.
    let still = null, cancelling = null;
    for (let i = 0; i < polls; i++) {
      if (i > 0 && pollMs > 0) await new Promise((r) => setTimeout(r, pollMs));
      const o2 = await readOrders(c);
      if (!o2.ok) { still = null; continue; }
      const mes = o2.orders.filter((x) => x.orderId && isMes(x));
      still = mes.filter((x) => isLive(x));
      cancelling = mes.filter((x) => isCancelling(x));
      if (still.length === 0 && cancelling.length === 0) break;
    }
    if (!still || still.length > 0 || !cancelling || cancelling.length > 0) {
      await notify(send, `Ironbeam ${acc}: ${split ? "split" : "close part"} NOT done — CHECK STOPS NOW`, `${still ? still.length : "?"} live / ${cancelling ? cancelling.length : "?"} still-cancelling order(s). Nothing was bought or sold and no new stop was placed. Your position may have NO STOP: use Protect position or Ironbeam now.`);
      return { ok: false, error: "OLD_STOP_NOT_GONE_NO_NEW_STOP_CHECK_IRONBEAM", cancelled };
    }
    // Review Dec 21 #1: re-read the position after the cancels (a stop may have filled meanwhile).
    const readPos = async () => {
      const p = await c.getPositions();
      if (!p.ok) return null;
      const mine = p.positions.filter((x) => isMes(x) && Number(x.quantity) !== 0);
      if (mine.length > 1) return { qty: null, side: null, many: true };
      if (!mine.length) return { qty: 0, side: null };
      return { qty: Math.abs(Number(mine[0].quantity)), side: posSide(mine[0]), exchSym: mine[0].exchSym };
    };
    let now = null;
    for (let i = 0; i < polls && !now; i++) { if (i > 0 && pollMs > 0) await new Promise((r) => setTimeout(r, pollMs)); now = await readPos(); }
    const noStop = async (error, why, extra = {}) => {
      await notify(send, `Ironbeam ${acc}: POSITION MAY HAVE NO STOP`, `${why} Check Ironbeam now.`);
      return { ok: false, error, cancelled, ...extra };
    };
    if (!now) return noStop("POSITION_MAY_HAVE_NO_STOP_CHECK_IRONBEAM", "Could not re-read the position after cancelling the stop.");
    if (now.many || (now.qty > 0 && (now.side !== pos.side || now.exchSym !== pos.exchSym))) return noStop("POSITION_CHANGED_NO_STOP_PLACED_CHECK_IRONBEAM", `Expected ${pos.side} ${pos.exchSym}; Ironbeam now shows something else.`);
    // Only send the market order when the position is still what the owner saw.
    const changed = now.qty !== pos.quantity;
    let fill = null, maxStops = now.qty;
    if (!split && !changed) {
      fill = await c.placeFlattenOrder({ exchSym: pos.exchSym, side: stopSide, quantity: n }).catch(() => ({ ok: false, unclear: true, error: "FLATTEN_EXCEPTION" }));
      // Review Dec 21 #2: unless Ironbeam clearly refused the order, never put more stops back than
      // the contracts that should be left (fewer stops = owner tops up with Protect; more = a flip).
      if (fill.ok || fill.unclear) maxStops = pos.quantity - n;
    }
    let left = null;
    for (let i = 0; i < polls; i++) {
      if (i > 0 && pollMs > 0) await new Promise((r) => setTimeout(r, pollMs));
      const r = await readPos();
      if (!r) continue;
      left = r;
      if (r.many || (r.qty > 0 && r.side !== pos.side)) break;
      if (split || !fill || !(fill.ok || fill.unclear) || r.qty <= maxStops) break;
    }
    if (!left) return noStop("POSITION_MAY_HAVE_NO_STOP_CHECK_IRONBEAM", "Could not re-read the position after the market order.", { fill });
    if (left.many || (left.qty > 0 && left.side !== pos.side)) return noStop("POSITION_CHANGED_NO_STOP_PLACED_CHECK_IRONBEAM", `Ironbeam shows ${left.side} ${left.qty} after the close.`, { fill });
    const stopCount = Math.min(left.qty, maxStops);
    const keep = prices.slice(0, stopCount);
    while (keep.length < stopCount) keep.push(prices[prices.length - 1]);
    const placed = [];
    for (const sp of keep) {
      const r = await c.placeProtectiveStop({ exchSym: pos.exchSym, side: stopSide, quantity: 1, stopPrice: sp }).catch(() => ({ ok: false, error: "STOP_EXCEPTION" }));
      placed.push({ stopPrice: sp, ok: r.ok, orderId: r.orderId ?? null, error: r.error ?? null });
    }
    const stopsOk = placed.every((x) => x.ok);
    const short = left.qty - placed.filter((x) => x.ok).length; // contracts with no stop
    const closedOk = split || (Boolean(fill?.ok) && left.qty === pos.quantity - n);
    const what = split ? "split" : changed ? `NOT closed (position changed from ${pos.quantity} to ${now.qty} before the order)` : fill?.ok ? `closed ${n} of` : `close of ${n} ${fill?.unclear ? "UNCLEAR" : "REFUSED"} for`;
    const summary = `${what} ${pos.side} ${pos.quantity} ${pos.exchSym}; Ironbeam shows ${left.qty} left; ${placed.filter((x) => x.ok).length} stop(s) ${keep.join(", ") || "none"} (1 each); target removed`;
    console.log(JSON.stringify({ event: split ? "OWNER_ORDER_TICKET_SPLIT_STOPS" : "OWNER_ORDER_TICKET_CLOSE_PART", account: acc, ok: stopsOk && closedOk && short === 0, summary, fillError: fill?.error ?? null, placed }));
    if (short > 0) {
      await notify(send, `Ironbeam ${acc}: ${short} CONTRACT(S) WITH NO STOP`, `${summary}\nUse Protect position or Ironbeam now.`);
      return { ok: false, error: "SOME_CONTRACTS_HAVE_NO_STOP_USE_PROTECT", unprotected: short, summary, placed, fill, left: left.qty, cancelled };
    }
    if (!closedOk) {
      await notify(send, `Ironbeam ${acc}: close part NOT done`, summary);
      return { ok: false, error: "CLOSE_NOT_DONE_STOPS_ON_WHAT_IS_LEFT", summary, placed, fill, left: left.qty, cancelled };
    }
    await notify(send, `Ironbeam ${acc}: ${split ? "stops split" : `closed ${n}`}`, summary);
    return { ok: true, account: acc, closed: n, left: left.qty, stops: keep, summary, placed };
  } catch {
    if (touched) await notify(send, `Ironbeam ${acc}: POSITION MAY HAVE NO STOP`, "Close part / split stopped part-way. Check Ironbeam now.");
    return { ok: false, error: touched ? "POSITION_MAY_HAVE_NO_STOP_CHECK_IRONBEAM" : "OWNER_CLOSE_PART_EXCEPTION", cancelled };
  }
}

// Close ONE contract by its own bracket (owner Dec 22 2026 08:31: "if I make a trade for 3
// contracts, I can independently change each one ... profit taking, stop losses, all that").
// Cancels only that contract's stop + target, closes 1 at market, and leaves every other
// contract's stop and target exactly as they are. Rule sheet: docs/strategy1/OWNER_TICKET_CLOSE_PART_RULE_SHEET.md
export async function ownerCloseOne(req = {}, opts = {}) {
  const acc = account(req.account);
  return acc ? oneAtATime(acc, () => closeOneNow(req, opts)) : { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
}
async function closeOneNow(req, { env = process.env, send = sendPushover, fetchImpl, pollMs = 1200, polls = 5 } = {}) {
  let touched = false, acc = null;
  try {
    acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const id = String(req.orderId || "").trim();
    if (!id) return { ok: false, error: "ORDER_ID_REQUIRED" };
    const MIRROR_ACTIVE = new Set(["PLACING", "OPEN", "PARTIAL", "ATTENTION"]);
    if (Object.values(readMirrorState(env, acc).trades || {}).some((t) => MIRROR_ACTIVE.has(String(t?.status)))) return { ok: false, error: "ENGINE8_MIRROR_TRADE_OPEN_ON_THIS_ACCOUNT_NOTHING_CHANGED" };
    const c = client(env, acc, fetchImpl);
    const ex = await exposure(c, env, acc);
    if (!ex.ok) return { ok: false, error: ex.error };
    if (ex.positions.length !== 1) return { ok: false, error: ex.positions.length ? "MORE_THAN_ONE_MES_POSITION_NOTHING_CHANGED" : "NO_OPEN_POSITION" };
    const pos = ex.positions[0];
    if (!pos.side) return { ok: false, error: "POSITION_SIDE_UNKNOWN_NOTHING_CHANGED" };
    const stopSide = pos.side === "LONG" ? "SELL" : "BUY";
    const group = ex.working.filter((x) => String(x.orderId) === id || String(x.parentOrderId ?? "") === id);
    if (group.some((x) => isEntry(x) && isLive(x))) return { ok: false, error: "ENTRY_NOT_FILLED_USE_CANCEL_NOTHING_CHANGED" };
    const prot = new Set(protectingStops(ex.working, stopSide, pos.exchSym).map((x) => String(x.orderId)));
    const stops = group.filter((x) => prot.has(String(x.orderId)));
    if (stops.length !== 1 || Math.abs(num(stops[0].quantity) || 0) !== 1) return { ok: false, error: "NOT_A_ONE_CONTRACT_BRACKET_USE_CLOSE_N_NOTHING_CHANGED" };
    if (group.some((x) => String(x.side).toUpperCase() !== stopSide)) return { ok: false, error: "GROUP_HAS_WRONG_SIDE_ORDER_NOTHING_CHANGED" };
    const stopPrice = num(stops[0].stopPrice);

    touched = true;
    for (const w of group.filter((x) => !isCancelling(x))) await c.cancelOrder(w.orderId);
    // Only this group's orders must be gone (not live, not still cancelling).
    const ids = new Set(group.map((x) => String(x.orderId)));
    let gone = false;
    for (let i = 0; i < polls && !gone; i++) {
      if (i > 0 && pollMs > 0) await new Promise((r) => setTimeout(r, pollMs));
      const o2 = await readOrders(c);
      if (!o2.ok) continue;
      const mine = o2.orders.filter((x) => ids.has(String(x.orderId)));
      gone = !mine.some((x) => isLive(x) || isCancelling(x));
    }
    if (!gone) {
      await notify(send, `Ironbeam ${acc}: close 1 NOT done — CHECK THAT CONTRACT'S STOP`, `Its stop/target could not be confirmed cancelled. Nothing was bought or sold. Check Ironbeam now.`);
      return { ok: false, error: "OLD_STOP_NOT_GONE_NOTHING_SENT_CHECK_IRONBEAM" };
    }
    const readPos = async () => {
      const p = await c.getPositions();
      if (!p.ok) return null;
      const mine = p.positions.filter((x) => isMes(x) && Number(x.quantity) !== 0);
      if (mine.length > 1) return { many: true };
      return mine.length ? { qty: Math.abs(Number(mine[0].quantity)), side: posSide(mine[0]), exchSym: mine[0].exchSym } : { qty: 0, side: null };
    };
    let now = null;
    for (let i = 0; i < polls && !now; i++) { if (i > 0 && pollMs > 0) await new Promise((r) => setTimeout(r, pollMs)); now = await readPos(); }
    if (!now || now.many || (now.qty > 0 && (now.side !== pos.side || now.exchSym !== pos.exchSym))) {
      await notify(send, `Ironbeam ${acc}: close 1 stopped — CHECK NOW`, "The position could not be read or changed after cancelling that contract's stop. Nothing was bought or sold.");
      return { ok: false, error: "POSITION_UNCLEAR_NOTHING_SENT_CHECK_IRONBEAM" };
    }
    if (now.qty !== pos.quantity) {
      // Review Dec 22: only call it "already closed" when THIS contract's own stop or target shows FILLED.
      const o3 = await readOrders(c);
      const ownFilled = o3.ok && o3.orders.some((x) => ids.has(String(x.orderId)) && /FILL/i.test(String(x.status || "")) && !/PART/i.test(String(x.status || "")));
      if (ownFilled && now.qty === pos.quantity - 1) {
        await notify(send, `Ironbeam ${acc}: that contract already closed`, `Its own stop/target filled before the close was sent (${pos.quantity} -> ${now.qty}). Nothing was sent.`);
        return { ok: true, alreadyClosed: true, left: now.qty };
      }
      // Something else changed (another contract's stop/target filled). This contract is still open
      // and its stop was cancelled: put it back, but never more stops than uncovered contracts.
      let putBack = null;
      if (now.qty > 0 && o3.ok && stopPrice !== null) {
        const working = o3.orders.filter((x) => x.orderId && isMes(x) && isWorking(x));
        const covered = protectingStops(working, stopSide, pos.exchSym).reduce((n, x) => n + Math.abs(num(x.quantity) || 0), 0);
        if (now.qty - covered >= 1) putBack = await c.placeProtectiveStop({ exchSym: pos.exchSym, side: stopSide, quantity: 1, stopPrice }).catch(() => ({ ok: false }));
      }
      await notify(send, `Ironbeam ${acc}: close 1 NOT sent — CHECK STOPS NOW`, `Position changed ${pos.quantity} -> ${now.qty} while cancelling (another order filled). ${putBack?.ok ? `That contract's stop was put back at ${stopPrice} (target removed).` : "That contract may have NO STOP: use Protect position."}`);
      return { ok: false, error: putBack?.ok ? "POSITION_CHANGED_NOTHING_SENT_STOP_PUT_BACK_CHECK" : "POSITION_CHANGED_NOTHING_SENT_CHECK_MAY_HAVE_NO_STOP", left: now.qty };
    }
    const fill = await c.placeFlattenOrder({ exchSym: pos.exchSym, side: stopSide, quantity: 1 }).catch(() => ({ ok: false, unclear: true, error: "FLATTEN_EXCEPTION" }));
    let left = null;
    for (let i = 0; i < polls; i++) {
      if (i > 0 && pollMs > 0) await new Promise((r) => setTimeout(r, pollMs));
      const r = await readPos();
      if (!r || r.many) continue;
      left = r;
      if (r.qty === pos.quantity - 1 || !(fill.ok || fill.unclear)) break;
    }
    if (left && left.qty === pos.quantity - 1) {
      await notify(send, `Ironbeam ${acc}: closed 1 contract`, `${pos.side} ${pos.quantity} -> ${left.qty}. The other contracts keep their own stops and targets.`);
      return { ok: true, account: acc, closed: 1, left: left.qty };
    }
    if (!fill.ok && !fill.unclear && left && left.qty === pos.quantity) {
      // Clearly refused: put that contract's stop back (target is not put back).
      const r = stopPrice !== null ? await c.placeProtectiveStop({ exchSym: pos.exchSym, side: stopSide, quantity: 1, stopPrice }).catch(() => ({ ok: false })) : { ok: false };
      await notify(send, `Ironbeam ${acc}: close 1 REFUSED${r.ok ? " — stop put back" : " — CONTRACT HAS NO STOP"}`, `${fill.error || "refused"}. ${r.ok ? `Stop ${stopPrice} put back on that contract; its target was removed.` : "Use Protect position now."}`);
      return { ok: false, error: r.ok ? "CLOSE_REFUSED_STOP_PUT_BACK" : "CLOSE_REFUSED_CONTRACT_HAS_NO_STOP_USE_PROTECT", detail: fill.error ?? null };
    }
    await notify(send, `Ironbeam ${acc}: close 1 UNCLEAR — CHECK NOW`, `Ironbeam did not confirm the close (${fill.error || "position unchanged"}). If that contract is still open it has NO STOP: use Protect position.`);
    return { ok: false, error: "CLOSE_UNCLEAR_CHECK_POSITION_MAY_HAVE_NO_STOP", detail: fill.error ?? null };
  } catch {
    if (touched) await notify(send, `Ironbeam ${acc}: close 1 stopped part-way — CHECK NOW`, "One contract may have no stop. Check Ironbeam.");
    return { ok: false, error: touched ? "CLOSE_ONE_STOPPED_PART_WAY_CHECK_IRONBEAM" : "OWNER_CLOSE_ONE_EXCEPTION" };
  }
}
