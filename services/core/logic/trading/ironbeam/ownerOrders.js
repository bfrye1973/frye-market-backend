// Owner order ticket (owner decision Dec 10, 2026): the owner places his OWN Ironbeam orders
// from the dashboard: contract, buy/sell, size, limit (or market), a stop (required) and an
// optional target, sent as one bracket. He can then move the stop or cancel the orders.
//
// Engines never use this path. It acts only on an explicit request from the owner's dashboard,
// authenticated with OWNER_ORDER_KEY (Render env), and only when OWNER_ORDER_TICKET_ENABLED=1.
// LIVE also needs IRONBEAM_LIVE_CONFIRMED=YES. Refused while IRONBEAM_KILL_SWITCH=1.
// MES only; size capped per account (LIVE 2, DEMO 3). Never throws.

import crypto from "node:crypto";
import { sendPushover } from "../../alerts/pushover.js";
import { createIronbeamClient, mesExchSymFromContract, flattenOrders, ORDER_TYPE } from "./ironbeamOrderClient.js";

const WORKING = /^(NEW|SUBMITTED|PENDING_NEW|QUEUED_NEW|PARTIALLY_FILLED|ACCEPTED_FOR_BIDDING|PENDING_REPLACE)$/;
const isMes = (o) => /^XCME:MES\./.test(String(o?.exchSym || ""));
const isWorking = (o) => WORKING.test(String(o?.status || "").toUpperCase());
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

const client = (env, acc, fetchImpl) =>
  createIronbeamClient({ env, account: acc, purpose: "OWNER_TICKET", ...(fetchImpl ? { fetchImpl } : {}) });

// Price of the contract on the ticket, so the owner sees he is on the right future.
// Same session as the status read (no extra login). Never fails the status: a bad
// contract or an empty quote just comes back with a reason.
async function contractQuote(c, contract) {
  const code = String(contract || "").trim().toUpperCase();
  if (!code) return null;
  if (!/^MES[FGHJKMNQUVXZ]\d{1,2}$/.test(code)) return { contract: code, ok: false, error: "CONTRACT_NOT_MES" };
  const symbol = mesExchSymFromContract(code);
  const q = await c.getQuotes([symbol]);
  if (!q.ok) return { contract: code, symbol, ok: false, error: q.error || "QUOTE_READ_FAILED" };
  const row = q.quotes.find((x) => String(x?.s || "").toUpperCase() === symbol) || null;
  if (!row) return { contract: code, symbol, ok: false, error: "NO_QUOTE_YET" };
  return { contract: code, symbol, ok: true, last: num(row.l), bid: num(row.b), ask: num(row.a), high: num(row.hi), low: num(row.lo) };
}

// What is open in the account right now (positions + working MES orders), plus the price of
// the contract typed on the ticket when one is given.
export async function ownerStatus({ account: a, contract, env = process.env, fetchImpl } = {}) {
  try {
    const acc = account(a);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    const c = client(env, acc, fetchImpl);
    const [p, o] = [await c.getPositions(), await c.getOrders("ANY")];
    if (!p.ok || !o.ok) return { ok: false, error: p.error || o.error || "IRONBEAM_READ_FAILED" };
    let quote = null;
    try { quote = await contractQuote(c, contract); } catch { quote = { ok: false, error: "QUOTE_EXCEPTION" }; }
    return {
      ok: true,
      account: acc,
      quote,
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

// Place: { account, contract ("MESH27"), side BUY|SELL, quantity, entryType LIMIT|MARKET,
//          limitPrice, stopPrice, targetPrice? }
export async function ownerPlaceOrder(req = {}, { env = process.env, send = sendPushover, fetchImpl } = {}) {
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
    const c = client(env, acc, fetchImpl);
    const r = await c.placeEntryWithStop({ exchSym, side, quantity: num(req.quantity) ?? 1, entryType, limitPrice, stopLoss: stop, takeProfit: target });
    const summary = `${side} ${num(req.quantity) ?? 1} ${req.contract} ${entryType}${limitPrice !== null ? ` @ ${limitPrice}` : ""} | stop ${stop}${target !== null ? ` | target ${target}` : ""}`;
    console.log(JSON.stringify({ event: "OWNER_ORDER_TICKET_PLACE", account: acc, ok: r.ok, error: r.error ?? null, summary }));
    await notify(send, r.ok ? `Ironbeam ${acc}: your order sent` : `Ironbeam ${acc}: your order REFUSED`, r.ok ? summary : `${summary}\n${r.error}`);
    return r.ok ? { ok: true, account: acc, orderId: r.orderId, summary } : { ok: false, error: r.error, detail: r.data ?? null, summary };
  } catch {
    return { ok: false, error: "OWNER_PLACE_EXCEPTION" };
  }
}

// Move every working MES stop in the account to stopPrice (owner's choice: up or down).
export async function ownerMoveStop(req = {}, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    const blocked = precheck(env, acc);
    if (blocked) return blocked;
    const price = num(req.stopPrice);
    if (price === null || Math.abs(price * 4 - Math.round(price * 4)) > 1e-9) return { ok: false, error: "STOP_PRICE_MUST_BE_ON_0.25_TICK" };
    const c = client(env, acc, fetchImpl);
    const o = await c.getOrders("ANY");
    if (!o.ok) return { ok: false, error: o.error };
    const stops = flattenOrders(o.orders).filter((x) => x.orderId && isMes(x) && isWorking(x) && isStop(x));
    if (stops.length === 0) return { ok: false, error: "NO_WORKING_STOP" };
    const results = [];
    for (const s of stops) {
      const r = await c.moveStop({ orderId: s.orderId, quantity: Math.max(1, Math.abs(num(s.quantity) || 1)), stopPrice: price });
      results.push({ orderId: s.orderId, from: num(s.stopPrice), ok: r.ok, error: r.error ?? null });
    }
    const allOk = results.every((x) => x.ok);
    await notify(send, `Ironbeam ${acc}: stop ${allOk ? "moved" : "move FAILED"}`, `Stop -> ${price} (${results.filter((x) => x.ok).length}/${results.length})`);
    return { ok: allOk, account: acc, stopPrice: price, results };
  } catch {
    return { ok: false, error: "OWNER_MOVE_STOP_EXCEPTION" };
  }
}

// Cancel every working MES order in the account (does not close a filled position).
export async function ownerCancelAll(req = {}, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const c = client(env, acc, fetchImpl);
    const o = await c.getOrders("ANY");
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
export async function ownerCancelGroup(req = {}, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const id = String(req.orderId || "").trim();
    if (!id) return { ok: false, error: "ORDER_ID_REQUIRED" };
    const c = client(env, acc, fetchImpl);
    const o = await c.getOrders("ANY");
    if (!o.ok) return { ok: false, error: o.error };
    const group = flattenOrders(o.orders).filter((x) => x.orderId && isMes(x) && isWorking(x)
      && (String(x.orderId) === id || String(x.parentOrderId ?? "") === id));
    if (group.length === 0) return { ok: false, error: "NO_WORKING_ORDER_WITH_THAT_ID" };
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

// Close position (owner Dec 11, 2026): cancel every working MES order first (so no stop or
// target is left behind), then sell/buy at market to flatten each MES position.
// Allowed even while the kill switch is on (it only reduces risk).
export async function ownerClosePosition(req = {}, { env = process.env, send = sendPushover, fetchImpl } = {}) {
  try {
    const acc = account(req.account);
    if (!acc) return { ok: false, error: "ACCOUNT_MUST_BE_DEMO_OR_LIVE" };
    if (env.OWNER_ORDER_TICKET_ENABLED !== "1") return { ok: false, error: "OWNER_ORDER_TICKET_DISABLED" };
    const c = client(env, acc, fetchImpl);
    const o = await c.getOrders("ANY");
    if (!o.ok) return { ok: false, error: o.error };
    const work = flattenOrders(o.orders).filter((x) => x.orderId && isMes(x) && isWorking(x));
    const cancelled = [];
    for (const w of work) cancelled.push({ orderId: w.orderId, ok: (await c.cancelOrder(w.orderId)).ok });
    // Re-check: never flatten while an order is still working (it could open a new position).
    const o2 = await c.getOrders("ANY");
    const still = o2.ok ? flattenOrders(o2.orders).filter((x) => x.orderId && isMes(x) && isWorking(x)) : null;
    if (!still || still.length > 0) {
      await notify(send, `Ironbeam ${acc}: close NOT done`, `${still ? still.length : "?"} order(s) could not be cancelled. Position left open.`);
      return { ok: false, error: "ORDERS_STILL_WORKING", cancelled };
    }
    const p = await c.getPositions();
    if (!p.ok) return { ok: false, error: p.error, cancelled };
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
    await notify(send, `Ironbeam ${acc}: position ${ok ? "CLOSED" : "close FAILED"}`,
      closed.length ? closed.map((x) => `${x.side ?? ""} ${x.quantity ?? ""} ${x.symbol} ${x.ok ? "closed at market" : x.error}`).join("\n") : "No open position.");
    return { ok, account: acc, cancelled, closed };
  } catch {
    return { ok: false, error: "OWNER_CLOSE_EXCEPTION" };
  }
}
