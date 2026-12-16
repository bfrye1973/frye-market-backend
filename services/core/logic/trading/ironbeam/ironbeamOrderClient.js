// Engine 8: Ironbeam API v2 order client for REAL Strategy 1 trading (owner decision Dec 5,
// 2026, issue #629). Demo first; live only with an explicit double confirmation.
//
// Safety:
// - Nothing is sent unless that account's switch is on (see ironbeamConfig).
// - LIVE needs IRONBEAM_LIVE_ORDERS_ENABLED=1 AND IRONBEAM_LIVE_CONFIRMED=YES.
// - Hard cap: 2 contracts per order. MES only.
// - Credentials come only from the environment (Render). They are never logged or returned.
// - Every call is bounded in time and returns { ok, status, data | error }; it never throws.
//
// API (docs.ironbeamapi.com, v2.1):
//   POST /auth {username,password,apiKey} -> {token}; Authorization: Bearer <token>
//   POST /order/{accountId}/place   {exchSym, side BUY|SELL, quantity, orderType "1" MARKET |
//        "2" LIMIT | "3" STOP | "4" STOP_LIMIT, duration "0" DAY | "1" GTC, limitPrice,
//        stopPrice, stopLoss, takeProfit, waitForOrderId} -> {orderId, strategyId, status, message}
//   PUT  /order/{accountId}/update/{orderId} {orderId, quantity, stopPrice, limitPrice, ...}
//   DELETE /order/{accountId}/cancel/{orderId}
//   GET  /order/{accountId}/{orderStatus}  (ANY, NEW, FILLED, ...)
//   GET  /account/{accountId}/positions, GET /account/{accountId}/fills
// Brackets: "The quantity is the same for all orders in the bracket", so Strategy 1 uses two
// 1-contract brackets (A: take-profit P1, B: take-profit P2) with the same stop.

// Owner (Dec 7, 2026): DEMO copies PAPER exactly (3 MES: P1, P2, P3); LIVE (real money) is
// 2 MES (P1, P2). These caps are hard limits per account.
export const IRONBEAM_CONTRACTS = Object.freeze({ DEMO: 3, LIVE: 2 });
// The owner's own ticket (owner Dec 15, 2026): max 3 MES on LIVE and DEMO. The automatic
// Strategy 1 mirror keeps IRONBEAM_CONTRACTS above.
export const OWNER_TICKET_CONTRACTS = Object.freeze({ DEMO: 3, LIVE: 3 });
export const IRONBEAM_MAX_CONTRACTS = 3; // largest cap of any account
const DEMO_BASE = "https://demo.ironbeamapi.com/v2";
const LIVE_BASE = "https://live.ironbeamapi.com/v2";
const TIMEOUT_MS = 8000;
export const ORDER_TYPE = Object.freeze({ MARKET: "1", LIMIT: "2", STOP: "3", STOP_LIMIT: "4" });
const DURATION = Object.freeze({ DAY: "0", GTC: "1" });
// Closing or protecting an EXISTING position is never capped at the entry size (owner Dec 11,
// 2026: a 3-lot LIVE short could not be closed because of the 2-contract entry cap). Only a
// sanity limit, so a bad read can never send a huge order.
export const MES_CLOSE_SANITY_MAX = 20;
const READBACK_TRIES = 4;
const READBACK_WAIT_MS = Number(process.env.NODE_ENV === "test" ? 0 : 1000);
const sleepMs = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

// Two accounts, each with its own login and its own on/off switch:
//   DEMO: IRONBEAM_DEMO_USERNAME / _PASSWORD / _API_KEY [/ _ACCOUNT_ID],
//         on with IRONBEAM_DEMO_ORDERS_ENABLED=1
//   LIVE: IRONBEAM_LIVE_USERNAME / _PASSWORD / _API_KEY [/ _ACCOUNT_ID],
//         on only with IRONBEAM_LIVE_ORDERS_ENABLED=1 AND IRONBEAM_LIVE_CONFIRMED=YES
// The account ID defaults to the username (Ironbeam logs in with the account number).
// Never reads the generic LIVE_TRADING_ENABLED setting.
// purpose "OWNER_TICKET" (owner Dec 10, 2026): the owner's own orders from the dashboard
// ticket. Separate switch OWNER_ORDER_TICKET_ENABLED=1 (LIVE also needs IRONBEAM_LIVE_CONFIRMED=YES),
// independent of the automatic PAPER mirror switches.
export function ironbeamConfig(env = process.env, account = "DEMO", purpose = "MIRROR") {
  const acc = String(account).toUpperCase() === "LIVE" ? "LIVE" : "DEMO";
  const k = (name) => env[`IRONBEAM_${acc}_${name}`];
  const ownerTicket = purpose === "OWNER_TICKET";
  const enabled = ownerTicket
    ? env.OWNER_ORDER_TICKET_ENABLED === "1" && (acc === "DEMO" || env.IRONBEAM_LIVE_CONFIRMED === "YES")
    : acc === "LIVE"
      ? env.IRONBEAM_LIVE_ORDERS_ENABLED === "1" && env.IRONBEAM_LIVE_CONFIRMED === "YES"
      : env.IRONBEAM_DEMO_ORDERS_ENABLED === "1";
  return {
    account: acc,
    mode: acc,
    enabled,
    contracts: ownerTicket ? OWNER_TICKET_CONTRACTS[acc] : IRONBEAM_CONTRACTS[acc],
    purpose: ownerTicket ? "OWNER_TICKET" : "MIRROR",
    liveRequestedButNotConfirmed: !ownerTicket && acc === "LIVE" && env.IRONBEAM_LIVE_ORDERS_ENABLED === "1" && env.IRONBEAM_LIVE_CONFIRMED !== "YES",
    baseUrl: String(env[`IRONBEAM_${acc}_BASE_URL_OVERRIDE`] || (acc === "LIVE" ? LIVE_BASE : DEMO_BASE)).replace(/\/+$/, ""),
    accountId: String(k("ACCOUNT_ID") || k("USERNAME") || "").trim(),
    hasCredentials: Boolean(k("USERNAME") && k("PASSWORD") && k("API_KEY")),
  };
}

// "ESZ6" / "MESZ6" / "ESZ26" -> "XCME:MES.Z26". Returns null if it can't map.
export function mesExchSymFromContract(contract) {
  const m = String(contract || "").trim().toUpperCase().match(/^M?ES([FGHJKMNQUVXZ])(\d{1,2})$/);
  if (!m) return null;
  const yy = m[2].length === 1 ? `2${m[2]}` : m[2];
  return `XCME:MES.${m[1]}${yy}`;
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function createIronbeamClient({ env = process.env, account = "DEMO", purpose = "MIRROR", fetchImpl = globalThis.fetch, sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const cfg = ironbeamConfig(env, account, purpose);
  const cred = (name) => env[`IRONBEAM_${cfg.account}_${name}`];
  let token = null;

  async function httpOnce(method, path, body, { auth = true } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const headers = { "Content-Type": "application/json", accept: "application/json" };
      if (auth) headers.Authorization = `Bearer ${token}`;
      const res = await fetchImpl(`${cfg.baseUrl}${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal,
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
      let retryAfterMs = null;
      try { const raw = res.headers?.get?.("retry-after"); const h = raw === null || raw === undefined || String(raw).trim() === "" ? NaN : Number(raw); if (Number.isFinite(h) && h >= 0) retryAfterMs = h * 1000; } catch { /* no header */ }
      return { ok: res.ok, status: res.status, data, retryAfterMs };
    } catch (e) {
      return { ok: false, status: null, error: e?.name === "AbortError" ? "IRONBEAM_TIMEOUT" : "IRONBEAM_REQUEST_FAILED" };
    } finally {
      clearTimeout(timer);
    }
  }

  // 429 = Ironbeam is busy: wait (Retry-After, max 3 s; else 1 s then 2 s) and retry up to 2
  // times — for reads, updates and cancels only. A new order (POST .../place) is NEVER resent
  // automatically: the owner re-clicks through the fresh cap check (review Dec 16).
  const RETRY_429_WAITS_MS = [1000, 2000];
  async function http(method, path, body, opts) {
    let r = await httpOnce(method, path, body, opts);
    const isPlace = String(method).toUpperCase() === "POST" && /\/place(\?|$)/.test(String(path));
    for (let i = 0; !isPlace && r.status === 429 && i < RETRY_429_WAITS_MS.length; i++) {
      await sleepImpl(Math.min(3000, r.retryAfterMs ?? RETRY_429_WAITS_MS[i]));
      r = await httpOnce(method, path, body, opts);
    }
    return r;
  }

  // riskReducing: reads, cancels and kill-switch flattens. Allowed with credentials even when
  // the orders switch is off, so IRONBEAM_KILL_SWITCH=1 always works. New entries and stop
  // moves need the switch (and both live switches on LIVE).
  function guard(riskReducing = false) {
    if (!riskReducing && !cfg.enabled) return { ok: false, error: "IRONBEAM_ORDERS_DISABLED" };
    if (!riskReducing && cfg.liveRequestedButNotConfirmed) return { ok: false, error: "IRONBEAM_LIVE_NOT_CONFIRMED" };
    if (!cfg.accountId) return { ok: false, error: "IRONBEAM_ACCOUNT_ID_MISSING" };
    if (!cfg.hasCredentials) return { ok: false, error: "IRONBEAM_CREDENTIALS_MISSING" };
    return null;
  }

  // One login at a time per client (review Dec 16): parallel reads share a single POST /auth.
  let loginInFlight = null;
  function login() {
    if (loginInFlight) return loginInFlight;
    loginInFlight = (async () => {
      const r = await http("POST", "/auth", {
        username: cred("USERNAME"), password: cred("PASSWORD"), apiKey: cred("API_KEY"),
      }, { auth: false });
      if (!r.ok || !r.data?.token) return { ok: false, status: r.status, error: "IRONBEAM_AUTH_FAILED" };
      token = r.data.token;
      return { ok: true };
    })().finally(() => { loginInFlight = null; });
    return loginInFlight;
  }

  // Authenticated call with one re-login on 401.
  async function call(method, path, body, { riskReducing = false } = {}) {
    const blocked = guard(riskReducing);
    if (blocked) return blocked;
    if (!token) {
      const l = await login();
      if (!l.ok) return l;
    }
    const usedToken = token;
    let r = await http(method, path, body);
    if (r.status === 401) {
      // Another call may already have logged in again: reuse that token instead of a new login.
      if (token === usedToken) {
        const l = await login();
        if (!l.ok) return l;
      }
      r = await http(method, path, body);
    }
    if (r.ok) return { ok: true, status: r.status, data: r.data };
    // Timeout, network error or 5xx: Ironbeam may still have accepted the request.
    const unclear = r.status === null || r.status === undefined || r.status >= 500;
    return { ok: false, status: r.status, data: r.data, unclear, error: r.error || `IRONBEAM_HTTP_${r.status}` };
  }

  const acct = () => encodeURIComponent(cfg.accountId);

  return {
    config: () => ({ ...cfg }),

    // One 1-contract MARKET bracket: stop-loss + take-profit held together at Ironbeam.
    async placeMarketBracket({ exchSym, side, quantity = 1, stopLoss, takeProfit }) {
      const qty = num(quantity);
      if (!exchSym || !/^XCME:MES\./.test(exchSym)) return { ok: false, error: "IRONBEAM_SYMBOL_NOT_MES" };
      if (side !== "BUY" && side !== "SELL") return { ok: false, error: "IRONBEAM_SIDE_INVALID" };
      if (!(qty >= 1) || qty > cfg.contracts || !Number.isInteger(qty)) return { ok: false, error: "IRONBEAM_QUANTITY_OVER_CAP" };
      const sl = num(stopLoss), tp = num(takeProfit);
      if (sl === null || tp === null) return { ok: false, error: "IRONBEAM_BRACKET_PRICES_MISSING" };
      // A BUY's stop must be below and target above (mirror for SELL), never a reversed bracket.
      if (side === "BUY" ? !(sl < tp) : !(sl > tp)) return { ok: false, error: "IRONBEAM_BRACKET_PRICES_REVERSED" };
      const r = await call("POST", `/order/${acct()}/place`, {
        accountId: cfg.accountId, exchSym, side, quantity: qty, orderType: ORDER_TYPE.MARKET,
        duration: DURATION.GTC, stopLoss: sl, takeProfit: tp, waitForOrderId: true,
      });
      if (!r.ok) return r;
      return { ok: true, orderId: r.data?.orderId ?? null, strategyId: r.data?.strategyId ?? null, status: r.data?.status ?? null, message: r.data?.message ?? null };
    },

    // Owner ticket entry: MARKET or LIMIT, with a stop (required) and an optional target,
    // held together at Ironbeam as one bracket.
    async placeEntryWithStop({ exchSym, side, quantity = 1, entryType = "LIMIT", limitPrice = null, stopLoss, takeProfit = null }) {
      const qty = num(quantity);
      if (!exchSym || !/^XCME:MES\./.test(exchSym)) return { ok: false, error: "IRONBEAM_SYMBOL_NOT_MES" };
      if (side !== "BUY" && side !== "SELL") return { ok: false, error: "IRONBEAM_SIDE_INVALID" };
      if (!(qty >= 1) || qty > cfg.contracts || !Number.isInteger(qty)) return { ok: false, error: "IRONBEAM_QUANTITY_OVER_CAP" };
      const type = String(entryType).toUpperCase();
      if (type !== "LIMIT" && type !== "MARKET") return { ok: false, error: "IRONBEAM_ENTRY_TYPE_INVALID" };
      const lp = num(limitPrice), sl = num(stopLoss), tp = num(takeProfit);
      if (sl === null) return { ok: false, error: "IRONBEAM_STOP_REQUIRED" };
      if (type === "LIMIT" && lp === null) return { ok: false, error: "IRONBEAM_LIMIT_PRICE_REQUIRED" };
      if (type === "LIMIT" && (side === "BUY" ? !(sl < lp) : !(sl > lp))) return { ok: false, error: "IRONBEAM_STOP_WRONG_SIDE_OF_ENTRY" };
      if (tp !== null && (side === "BUY" ? !(sl < tp) : !(sl > tp))) return { ok: false, error: "IRONBEAM_BRACKET_PRICES_REVERSED" };
      if (tp !== null && type === "LIMIT" && (side === "BUY" ? !(tp > lp) : !(tp < lp))) return { ok: false, error: "IRONBEAM_TARGET_WRONG_SIDE_OF_ENTRY" };
      const body = {
        accountId: cfg.accountId, exchSym, side, quantity: qty,
        orderType: type === "LIMIT" ? ORDER_TYPE.LIMIT : ORDER_TYPE.MARKET,
        duration: DURATION.GTC, stopLoss: sl, waitForOrderId: true,
      };
      if (type === "LIMIT") body.limitPrice = lp;
      if (tp !== null) body.takeProfit = tp;
      const r = await call("POST", `/order/${acct()}/place`, body);
      if (!r.ok) return r;
      return { ok: true, orderId: r.data?.orderId ?? null, strategyId: r.data?.strategyId ?? null, status: r.data?.status ?? null, message: r.data?.message ?? null };
    },

    // Plain MARKET order with no bracket: only for flattening (kill switch / emergency).
    async placeFlattenOrder({ exchSym, side, quantity }) {
      const qty = num(quantity);
      if (!exchSym || !/^XCME:MES\./.test(exchSym)) return { ok: false, error: "IRONBEAM_SYMBOL_NOT_MES" };
      if (side !== "BUY" && side !== "SELL") return { ok: false, error: "IRONBEAM_SIDE_INVALID" };
      if (!(qty >= 1) || qty > MES_CLOSE_SANITY_MAX || !Number.isInteger(qty)) return { ok: false, error: "IRONBEAM_QUANTITY_OVER_CAP" };
      const r = await call("POST", `/order/${acct()}/place`, {
        accountId: cfg.accountId, exchSym, side, quantity: qty, orderType: ORDER_TYPE.MARKET, duration: DURATION.DAY, waitForOrderId: true,
      }, { riskReducing: true });
      if (!r.ok) return r;
      return { ok: true, orderId: r.data?.orderId ?? null };
    },

    // A plain STOP order (GTC) that protects an existing position. Risk reducing, so allowed
    // like a close. Quantity comes from the position, never above the sanity limit.
    async placeProtectiveStop({ exchSym, side, quantity, stopPrice }) {
      const qty = num(quantity), sp = num(stopPrice);
      if (!exchSym || !/^XCME:MES\./.test(exchSym)) return { ok: false, error: "IRONBEAM_SYMBOL_NOT_MES" };
      if (side !== "BUY" && side !== "SELL") return { ok: false, error: "IRONBEAM_SIDE_INVALID" };
      if (!(qty >= 1) || qty > MES_CLOSE_SANITY_MAX || !Number.isInteger(qty)) return { ok: false, error: "IRONBEAM_QUANTITY_OVER_CAP" };
      if (sp === null) return { ok: false, error: "IRONBEAM_STOP_REQUIRED" };
      const r = await call("POST", `/order/${acct()}/place`, {
        accountId: cfg.accountId, exchSym, side, quantity: qty, orderType: ORDER_TYPE.STOP, stopPrice: sp, duration: DURATION.GTC, waitForOrderId: true,
      }, { riskReducing: true });
      if (!r.ok) return r;
      return { ok: true, orderId: r.data?.orderId ?? null };
    },

    async getOrders(orderStatus = "ANY") {
      const r = await call("GET", `/order/${acct()}/${encodeURIComponent(orderStatus)}`, undefined, { riskReducing: true });
      if (!r.ok) return r;
      const orders = Array.isArray(r.data?.orders) ? r.data.orders : Array.isArray(r.data) ? r.data : [];
      return { ok: true, orders };
    },

    // Move a working STOP order (a bracket's stop child) and read it back.
    async moveStop({ orderId, quantity, stopPrice }) {
      const sp = num(stopPrice), q = num(quantity);
      // Moving a stop never changes its size, so only the sanity limit applies (a 3-lot stop must move).
      if (!orderId || sp === null || !(q >= 1) || q > MES_CLOSE_SANITY_MAX) return { ok: false, error: "IRONBEAM_MOVE_STOP_INPUT_INVALID" };
      const r = await call("PUT", `/order/${acct()}/update/${encodeURIComponent(orderId)}`, { orderId: String(orderId), quantity: q, stopPrice: sp });
      if (!r.ok) return r;
      // Ironbeam can take a moment to show the new price (owner Dec 15: a stop that DID move was
      // reported "NOT moved"). Read back up to 4 times over ~3 s before calling it unconfirmed.
      let found = null, confirmed = false, readOk = false;
      for (let i = 0; i < READBACK_TRIES && !confirmed; i++) {
        if (i > 0) await sleepMs(READBACK_WAIT_MS);
        const back = await this.getOrders("ANY");
        if (!back.ok) continue;
        readOk = true;
        found = flattenOrders(back.orders).find((o) => String(o?.orderId) === String(orderId));
        confirmed = Boolean(found) && num(found.stopPrice) === sp && (num(found.quantity) === null || Math.abs(num(found.quantity)) === q) && !["CANCELLED", "REJECTED", "ORDER_NOT_FOUND"].includes(String(found.status || "").toUpperCase());
      }
      if (!readOk) return { ok: false, error: "IRONBEAM_MOVE_STOP_READBACK_FAILED" };
      return confirmed ? { ok: true, orderId, stopPrice: sp } : { ok: false, error: "IRONBEAM_MOVE_STOP_NOT_CONFIRMED", observed: found ? { status: found.status ?? null, stopPrice: num(found.stopPrice) } : null };
    },

    // Move a working LIMIT order (a bracket's target) and read it back. Size never changes.
    async moveLimit({ orderId, quantity, limitPrice }) {
      const lp = num(limitPrice), q = num(quantity);
      if (!orderId || lp === null || !(q >= 1) || q > MES_CLOSE_SANITY_MAX) return { ok: false, error: "IRONBEAM_MOVE_LIMIT_INPUT_INVALID" };
      const r = await call("PUT", `/order/${acct()}/update/${encodeURIComponent(orderId)}`, { orderId: String(orderId), quantity: q, limitPrice: lp });
      if (!r.ok) return r;
      let found = null, confirmed = false, readOk = false;
      for (let i = 0; i < READBACK_TRIES && !confirmed; i++) {
        if (i > 0) await sleepMs(READBACK_WAIT_MS);
        const back = await this.getOrders("ANY");
        if (!back.ok) continue;
        readOk = true;
        found = flattenOrders(back.orders).find((o) => String(o?.orderId) === String(orderId));
        confirmed = Boolean(found) && num(found.limitPrice) === lp && (num(found.quantity) === null || Math.abs(num(found.quantity)) === q) && !["CANCELLED", "REJECTED", "ORDER_NOT_FOUND"].includes(String(found.status || "").toUpperCase());
      }
      if (!readOk) return { ok: false, error: "IRONBEAM_MOVE_LIMIT_READBACK_FAILED" };
      return confirmed ? { ok: true, orderId, limitPrice: lp } : { ok: false, error: "IRONBEAM_MOVE_LIMIT_NOT_CONFIRMED", observed: found ? { status: found.status ?? null, limitPrice: num(found.limitPrice) } : null };
    },

    async cancelOrder(orderId) {
      if (!orderId) return { ok: false, error: "IRONBEAM_ORDER_ID_MISSING" };
      return call("DELETE", `/order/${acct()}/cancel/${encodeURIComponent(orderId)}`, undefined, { riskReducing: true });
    },

    async getPositions() {
      const r = await call("GET", `/account/${acct()}/positions`, undefined, { riskReducing: true });
      if (!r.ok) return r;
      return { ok: true, positions: Array.isArray(r.data?.positions) ? r.data.positions : [] };
    },

    // Market quotes for up to 10 symbols ("XCME:MES.Z26"). Read only. Ironbeam may return an
    // empty list on the first call for a symbol it has not subscribed yet.
    async getQuotes(exchSyms = []) {
      const syms = exchSyms.filter(Boolean).slice(0, 10);
      if (!syms.length) return { ok: false, error: "IRONBEAM_SYMBOL_MISSING" };
      const r = await call("GET", `/market/quotes?symbols=${encodeURIComponent(syms.join(","))}`, undefined, { riskReducing: true });
      if (!r.ok) return r;
      const list = r.data?.Quotes ?? r.data?.quotes;
      return { ok: true, quotes: Array.isArray(list) ? list : [] };
    },

    // Account balance (read only). balanceType CURRENT_OPEN (now) or START_OF_DAY.
    // Fields: cashBalance, cashBalanceAvailable, openTradeEquity, totalEquity, cashAddedToday,
    // netLiquidity, netLiquidityAvailable, marginInfo {...}.
    async getBalance(balanceType = "CURRENT_OPEN") {
      const t = balanceType === "START_OF_DAY" ? "START_OF_DAY" : "CURRENT_OPEN";
      const r = await call("GET", `/account/${acct()}/balance?balanceType=${t}`, undefined, { riskReducing: true });
      if (!r.ok) return r;
      // Envelope not documented exactly: accept {balances:[...]}, {balance:{...}}, [...] or the row itself.
      const list = Array.isArray(r.data) ? r.data : Array.isArray(r.data?.balances) ? r.data.balances : null;
      const pick = (rows) => rows.find((x) => String(x?.currencyCode ?? x?.currency ?? "USD").toUpperCase() === "USD") ?? rows[0];
      const b = list ? (list.length ? pick(list) : null) : (r.data?.balance ?? r.data);
      const hasValue = b && typeof b === "object" && (b.netLiquidity !== undefined || b.totalEquity !== undefined);
      return hasValue ? { ok: true, balance: b } : { ok: false, error: "IRONBEAM_BALANCE_SHAPE_UNKNOWN" };
    },

    async getFills() {
      const r = await call("GET", `/account/${acct()}/fills`, undefined, { riskReducing: true });
      if (!r.ok) return r;
      return { ok: true, fills: Array.isArray(r.data?.fills) ? r.data.fills : Array.isArray(r.data) ? r.data : [] };
    },
  };
}

// MES trades in 0.25 steps; Ironbeam rejects other prices. LONG rounds down, SHORT rounds up:
// targets end a hair closer (easier to fill) and the stop a hair looser (never stopped out
// before PAPER would be). Same rule for every later stop move.
export const MES_TICK = 0.25;
export function toMesTick(price, direction) {
  const p = num(price);
  if (p === null) return null;
  const ticks = p / MES_TICK;
  const near = Math.round(ticks);
  const t = Math.abs(ticks - near) < 1e-9 ? near : direction === "SHORT" ? Math.ceil(ticks) : Math.floor(ticks);
  return Math.round(t * MES_TICK * 100) / 100;
}

// Strategy 1 entry: one 1-contract bracket per target, same stop (DEMO: P1, P2, P3;
// LIVE: P1, P2). If a later bracket fails after the first was placed, returns partial.
export async function placeStrategy1Brackets(client, { direction, contract, stop, targets }) {
  const exchSym = mesExchSymFromContract(contract);
  if (!exchSym) return { ok: false, error: "IRONBEAM_CONTRACT_UNMAPPED" };
  const side = direction === "LONG" ? "BUY" : direction === "SHORT" ? "SELL" : null;
  if (!side) return { ok: false, error: "IRONBEAM_DIRECTION_INVALID" };
  stop = toMesTick(stop, direction);
  const tps = (Array.isArray(targets) ? targets : []).map((t) => toMesTick(t, direction));
  if (stop === null || tps.length === 0 || tps.some((t) => t === null)) return { ok: false, error: "IRONBEAM_PRICE_MISSING" };
  const placed = [];
  for (let i = 0; i < tps.length; i++) {
    const r = await client.placeMarketBracket({ exchSym, side, quantity: 1, stopLoss: stop, takeProfit: tps[i] });
    if (!r.ok) {
      return i === 0
        ? { ok: false, error: r.error, stage: "BRACKET_1", unclear: Boolean(r.unclear), exchSym, placed }
        : { ok: false, error: r.error, stage: `BRACKET_${i + 1}`, partial: true, unclear: Boolean(r.unclear), exchSym, placed };
    }
    placed.push({ orderId: r.orderId, takeProfit: tps[i] });
  }
  return { ok: true, exchSym, side, placed };
}

// Orders as one flat list: top-level orders plus their nested childOrders.
export function flattenOrders(orders) {
  const list = Array.isArray(orders) ? orders : [];
  // Children inherit the parent's symbol and id when Ironbeam leaves them out.
  return list.flatMap((o) => [o, ...(Array.isArray(o?.childOrders) ? o.childOrders : []).map((c) => ({
    ...c,
    exchSym: c?.exchSym ?? o?.exchSym,
    parentOrderId: c?.parentOrderId ?? o?.orderId,
  }))]);
}

// Find the working STOP child of a bracket parent.
export function findBracketStopChild(orders, parentOrderId) {
  const list = Array.isArray(orders) ? orders : [];
  const fromChildren = list
    .filter((o) => String(o?.orderId) === String(parentOrderId))
    .flatMap((o) => (Array.isArray(o?.childOrders) ? o.childOrders : []));
  const all = [...fromChildren, ...list.filter((o) => String(o?.parentOrderId) === String(parentOrderId))];
  return all.find((o) => String(o?.orderType) === ORDER_TYPE.STOP || String(o?.orderType).toUpperCase() === "STOP") || null;
}
