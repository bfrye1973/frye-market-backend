// Owner "Today's trades" (owner Dec 16, 2026, #921): READ-ONLY view of the day's Ironbeam fills
// for the owner's order ticket. Pure functions only: no network, no disk, no orders.
//
// - Trading day = the ES session: 16:00 AZ the prior day -> 15:00 AZ (Arizona has no DST, UTC-7).
//   On a weekend (and Sunday before the 16:00 open) it shows Friday's session.
// - Fills are paired FIFO per contract into round trips. MES = $5 per point per contract, before fees.
// - How a trade closed comes from the Ironbeam order type of the exit fill's order:
//   STOP / STOP_LIMIT -> STOP, LIMIT -> TARGET, MARKET -> MANUAL_CLOSE, unknown -> OTHER.

import { fillKey } from "./ironbeamFillRecorder.js";

export const MES_USD_PER_POINT = 5;
const AZ_OFFSET_MS = -7 * 3600 * 1000;
const HOUR = 3600 * 1000;

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
const r2 = (v) => Math.round(v * 100) / 100;

// "2026-12-16T09:31:05-07:00" (Arizona wall time).
export function azIso(ms) {
  if (!Number.isFinite(ms)) return null;
  return `${new Date(ms + AZ_OFFSET_MS).toISOString().slice(0, 19)}-07:00`;
}

// The ES session that contains nowMs (or the last one, during the 15:00-16:00 break or a weekend).
export function tradingDay(nowMs = Date.now()) {
  const az = new Date(nowMs + AZ_OFFSET_MS); // fields read as UTC = Arizona wall time
  let start = Date.UTC(az.getUTCFullYear(), az.getUTCMonth(), az.getUTCDate(), 16) - AZ_OFFSET_MS;
  if (start > nowMs) start -= 24 * HOUR;
  // Sessions start Sun-Thu 16:00 AZ. A Fri/Sat 16:00 start has no trading: go back to Thursday.
  let dow = new Date(start + AZ_OFFSET_MS).getUTCDay();
  while (dow === 5 || dow === 6) { start -= 24 * HOUR; dow = new Date(start + AZ_OFFSET_MS).getUTCDay(); }
  const end = start + 23 * HOUR;
  return { startMs: start, endMs: end, startAz: azIso(start), endAz: azIso(end), label: azIso(end).slice(0, 10) };
}

// Any epoch number -> ms, by size: seconds, ms, microseconds or nanoseconds.
export function epochToMs(n) {
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1e17) return Math.round(n / 1e6); // nanoseconds
  if (n >= 1e14) return Math.round(n / 1e3); // microseconds
  if (n >= 1e11) return Math.round(n);       // milliseconds
  return Math.round(n * 1000);               // seconds
}

// Fill time in ms. Ironbeam fills (checked on a LIVE fill, Dec 16 2026): fillDate is ISO text
// (e.g. "2099-03-04T15:35:45.356+00:00") and timeOrderEvent is in NANOSECONDS
// (about 1.8e18). fillDate first; any number is scaled by size.
export function fillTimeMs(f) {
  for (const v of [f?.fillDate, f?.fillTime, f?.time, f?.timeOrderEvent]) {
    if (v === null || v === undefined || v === "") continue;
    const n = num(v);
    if (n !== null) { const ms = epochToMs(n); if (ms !== null) return ms; continue; }
    const p = Date.parse(String(v));
    if (Number.isFinite(p)) return p;
  }
  return null;
}

// "XCME:MES.H27" -> "MESH27"
export function contractOf(exchSym) {
  const m = String(exchSym || "").toUpperCase().match(/^(?:[A-Z]+:)?([A-Z0-9]+)\.([A-Z])(\d{2,4})$/);
  if (!m) return exchSym ? String(exchSym) : null;
  return `${m[1]}${m[2]}${m[3].slice(-2)}`;
}

// Ironbeam order type: "1" MARKET, "2" LIMIT, "3" STOP, "4" STOP_LIMIT (or the words).
export function orderTypeName(t) {
  const s = String(t ?? "").toUpperCase().replace(/[\s-]/g, "_");
  if (s === "1" || s === "MARKET") return "MARKET";
  if (s === "2" || s === "LIMIT") return "LIMIT";
  if (s === "3" || s === "STOP" || s === "STOP_MARKET") return "STOP";
  if (s === "4" || s === "STOP_LIMIT") return "STOP_LIMIT";
  return null;
}

export function closedByFromType(type) {
  if (type === "STOP" || type === "STOP_LIMIT") return "STOP";
  if (type === "LIMIT") return "TARGET";
  if (type === "MARKET") return "MANUAL_CLOSE";
  return "OTHER";
}

const sideOf = (f) => {
  const s = String(f?.side || "").toUpperCase();
  return s === "BUY" || s === "B" ? "BUY" : s === "SELL" || s === "S" ? "SELL" : null;
};

// Merge live + recorded fills, de-duplicate by fillKey, keep the trading day, sort by time.
// liveFills come from Ironbeam's current session (a fill without a time is kept there);
// a recorded fill without a time can't be placed in a day and is left out (counted).
export function mergeFills({ liveFills = [], recordedFills = {}, day, orderTypes = new Map() }) {
  const byKey = new Map();
  let noTime = 0, badRows = 0, liveOutside = 0;
  const add = (f, fromLive) => {
    if (!f || typeof f !== "object") { badRows++; return; }
    const k = fillKey(f);
    if (byKey.has(k)) { if (fromLive) byKey.get(k).live = true; return; }
    const ms = fillTimeMs(f);
    if (ms === null && !fromLive) { noTime++; return; }
    if (ms !== null && (ms < day.startMs || ms >= day.endMs)) { if (fromLive) liveOutside++; return; }
    const side = sideOf(f);
    const qty = Math.abs(num(f.fillQuantity ?? f.quantity) ?? 0);
    const price = num(f.fillPrice ?? f.price ?? f.avgFillPrice);
    if (!side || !(qty > 0) || price === null) { badRows++; return; }
    const oid = f.orderId != null ? String(f.orderId) : null;
    const known = oid ? orderTypes.get(oid) : null;
    const type = known?.type ?? orderTypeName(f.orderType);
    byKey.set(k, { key: k, timeMs: ms, side, qty, price, exchSym: f.exchSym ?? null, orderId: oid, orderType: type, parentOrderId: known?.parentOrderId ?? null, live: fromLive });
  };
  for (const f of Array.isArray(liveFills) ? liveFills : []) add(f, true);
  for (const f of Object.values(recordedFills && typeof recordedFills === "object" ? recordedFills : {})) add(f, false);
  const list = [...byKey.values()].sort((a, b) => (a.timeMs ?? Infinity) - (b.timeMs ?? Infinity));
  return { list, noTime, badRows, liveOutside };
}

// FIFO round trips per contract. Returns trades (closed and open remainders), fills with a role
// (ENTRY / STOP / TARGET / MANUAL_CLOSE / OTHER) and the summary.
export function pairTrades(list) {
  const lots = new Map(); // contract -> [{ side, qty, price, timeMs, fill }]
  const trades = [];
  const roles = new Map();
  for (const f of list) {
    const c = contractOf(f.exchSym) || "?";
    const q = lots.get(c) || [];
    lots.set(c, q);
    let left = f.qty;
    while (left > 0 && q.length && q[0].side !== f.side) {
      const lot = q[0];
      const n = Math.min(left, lot.qty);
      const long = lot.side === "BUY";
      const pts = long ? f.price - lot.price : lot.price - f.price;
      const closedBy = closedByFromType(f.orderType);
      // One entry fill closed by one exit fill = one row (a 3-lot stopped out together is one row).
      const prev = trades[trades.length - 1];
      if (prev && !prev.open && prev._entry === lot.fill.key && prev._exit === f.key) {
        prev.qty += n;
      } else {
        trades.push({ contract: c, side: long ? "LONG" : "SHORT", qty: n, entryTimeAz: azIso(lot.timeMs), entryPrice: lot.price, entryOrderId: lot.fill.orderId,
          exitTimeAz: azIso(f.timeMs), exitPrice: f.price, exitOrderId: f.orderId, exitOrderType: f.orderType, closedBy, pointsEach: r2(pts), open: false, _entry: lot.fill.key, _exit: f.key, _exitMs: f.timeMs, _exitLiveNoTime: f.timeMs == null && f.live });
      }
      roles.set(f.key, closedBy);
      lot.qty -= n; left -= n;
      if (lot.qty === 0) q.shift();
    }
    if (left > 0) { q.push({ side: f.side, qty: left, price: f.price, timeMs: f.timeMs, fill: f }); if (!roles.has(f.key)) roles.set(f.key, "ENTRY"); }
  }
  for (const [c, q] of lots) {
    for (const lot of q) {
      trades.push({ contract: c, side: lot.side === "BUY" ? "LONG" : "SHORT", qty: lot.qty, entryTimeAz: azIso(lot.timeMs), entryPrice: lot.price, entryOrderId: lot.fill.orderId,
        exitTimeAz: null, exitPrice: null, exitOrderId: null, exitOrderType: null, closedBy: null, pointsEach: null, open: true, _entryMs: lot.timeMs });
    }
  }
  for (const t of trades) {
    delete t._entry; delete t._exit;
    t.points = t.open ? null : r2(t.pointsEach * t.qty);
    t.pnlUsd = t.open ? null : r2(t.pointsEach * t.qty * MES_USD_PER_POINT);
    t.result = t.open ? "OPEN" : t.pnlUsd > 0 ? "WIN" : t.pnlUsd < 0 ? "LOSS" : "FLAT";
  }
  trades.sort((a, b) => String(a.entryTimeAz ?? "~").localeCompare(String(b.entryTimeAz ?? "~")) || String(a.exitTimeAz ?? "~").localeCompare(String(b.exitTimeAz ?? "~")));
  const fills = list.map((f) => ({ timeAz: azIso(f.timeMs), timeMs: f.timeMs, side: f.side, qty: f.qty, price: f.price, contract: contractOf(f.exchSym), orderId: f.orderId, orderType: f.orderType, role: roles.get(f.key) || "ENTRY", fromIronbeamNow: f.live }));
  return { trades, fills, summary: summarize(trades) };
}

function summarize(trades) {
  const closed = trades.filter((t) => !t.open);
  return {
    trades: closed.length,
    wins: closed.filter((t) => t.result === "WIN").length,
    losses: closed.filter((t) => t.result === "LOSS").length,
    flat: closed.filter((t) => t.result === "FLAT").length,
    netPoints: r2(closed.reduce((n, t) => n + t.points, 0)),
    netUsd: r2(closed.reduce((n, t) => n + t.pnlUsd, 0)),
    openQty: trades.filter((t) => t.open).reduce((n, t) => n + t.qty, 0),
    beforeFees: true,
  };
}

// Order id -> { type, parentOrderId } from Ironbeam's order list (flattened).
export function orderTypeMap(orders = []) {
  const m = new Map();
  for (const o of Array.isArray(orders) ? orders : []) {
    if (!o?.orderId) continue;
    m.set(String(o.orderId), { type: orderTypeName(o.orderType), parentOrderId: o.parentOrderId != null ? String(o.parentOrderId) : null });
  }
  return m;
}

// Today (owner Dec 23, 2026): fills are paired over ALL saved fills, the same way as the
// Journal, so a trade opened yesterday and closed today is one trade (not a fake LONG made of
// last night's stop-out + this morning's new entry). Today shows the trades CLOSED in today's
// session (full P/L of the trade), the ones still open, and today's fills.
export function buildOwnerTrades({ liveFills = [], recordedFills = {}, orders = [], nowMs = Date.now() } = {}) {
  const day = tradingDay(nowMs);
  const types = orderTypeMap(orders);
  const m = mergeFills({ liveFills, recordedFills, day, orderTypes: types }); // today only: warnings
  const allFills = mergeFills({ liveFills, recordedFills, day: { startMs: -Infinity, endMs: Infinity }, orderTypes: types });
  const paired = pairTrades(allFills.list);
  const inDay = (ms) => ms !== null && ms !== undefined && ms >= day.startMs && ms < day.endMs;
  // A live Ironbeam fill with no time is from today's session (Ironbeam lists the current session only).
  const trades = paired.trades.filter((t) => t.open || inDay(t._exitMs) || t._exitLiveNoTime);
  // An open lot from before today's session usually means an exit fill was never recorded.
  const oldOpen = trades.filter((t) => t.open && t._entryMs != null && t._entryMs < day.startMs);
  const out = { trades, fills: paired.fills.filter((f) => inDay(f.timeMs) || (f.timeMs == null && f.fromIronbeamNow)), summary: summarize(trades) };
  const warnings = [];
  if (m.noTime) warnings.push(`RECORDED_FILLS_WITHOUT_TIME_SKIPPED:${m.noTime}`);
  if (m.badRows) warnings.push(`UNREADABLE_FILLS_SKIPPED:${m.badRows}`);
  // Ironbeam's fill list is the current session only: one landing outside today means its time
  // was read wrong. Never drop it silently (Dec 16: nanosecond times dropped every fill).
  if (m.liveOutside) warnings.push(`IRONBEAM_FILLS_OUTSIDE_TODAY:${m.liveOutside}`);
  if (oldOpen.length) warnings.push(`OPEN_FROM_BEFORE_TODAY:${oldOpen.reduce((n, t) => n + t.qty, 0)}_CHECK_IRONBEAM_POSITION`);
  for (const t of out.trades) { delete t._exitMs; delete t._exitLiveNoTime; delete t._entryMs; }
  for (const f of out.fills) delete f.timeMs;
  return { session: { startAz: day.startAz, endAz: day.endAz, day: day.label }, ...out, warnings };
}

// Journal (owner Dec 16, 2026): EVERY trade ever recorded for the account (not just today),
// from the fill recorder's saved fills, paired FIFO per contract. Order types come from the
// recorder's saved map plus the current order list. Pure; no network.
export function buildOwnerJournal({ recordedFills = {}, liveFills = [], orderTypes = {}, orders = [] } = {}) {
  const types = orderTypeMap(orders);
  for (const [id, t] of Object.entries(orderTypes || {})) if (!types.has(id)) types.set(id, { type: t?.type ?? null, parentOrderId: t?.parentOrderId ?? null });
  const all = { startMs: -Infinity, endMs: Infinity };
  const m = mergeFills({ liveFills, recordedFills, day: all, orderTypes: types });
  const out = pairTrades(m.list);
  const warnings = [];
  if (m.noTime) warnings.push(`RECORDED_FILLS_WITHOUT_TIME_SKIPPED:${m.noTime}`);
  if (m.badRows) warnings.push(`UNREADABLE_FILLS_SKIPPED:${m.badRows}`);
  const firstFill = m.list.find((f) => f.timeMs != null);
  for (const t of out.trades) { delete t._exitMs; delete t._exitLiveNoTime; delete t._entryMs; }
  return { firstFillAz: firstFill ? azIso(firstFill.timeMs) : null, fillCount: m.list.length, trades: out.trades, summary: out.summary, warnings };
}
