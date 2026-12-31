// Engine 3 — after a trade closes, price comes within 10 points of the midline first (docs/engines/ENGINE3.md §2). Pure.
// Brian, Dec 22 2026 09:36: "When we close out of a short or a long, before we get into another call, price has to hit the midline
// and see how price reacts around the midline before we can make another move."
// Brian, Dec 30 2026 17:59: "it needs to come within 10 points of midline" (price often turns just short of it: 7359 against 7354.25).
// It opens for either side; the reaction is rule 2 itself (a 10m close below / above the midline after it). No time limit.
// Hit = after the close, a completed 5m candle trades within 10 points of the midline (config.js) of the zone price is at. In the candle the trade
// closed in, only the way from the exit price to that candle's close counts. The state is kept in the GO list, so a restart never
// clears it. Trades that cannot be read = no call.
import { V8_CONFIG } from "./config.js";
import { fin, num } from "./rules.js";

const ms = (x) => { const t = typeof x === "number" ? x : Date.parse(x ?? ""); return Number.isFinite(t) ? t : null; };
export const AFTER_CLOSE_KIND = "AFTER_CLOSE";

/**
 * The latest filled Strategy 1 PAPER trade from the journal's trades (read only).
 * @param nowMs replays only: the trade as it was at that moment
 * @returns {{ read: boolean, trade: null | { tradeId, side, open, closedAtMs, exitPrice } }}
 */
export function lastTradeFrom(trades, nowMs = null) {
  if (!Array.isArray(trades)) return { read: false, trade: null };
  const rows = trades.map((t) => ({ t, at: ms(t?.entry?.time) ?? ms(t?.summary?.openTime) })).filter((x) => x.t?.tradeId && x.at !== null && (nowMs === null || x.at <= nowMs));
  const t = rows.sort((a, b) => a.at - b.at).at(-1)?.t ?? null;
  if (!t) return { read: true, trade: null };
  const exits = (Array.isArray(t.events) ? t.events : []).filter((e) => Number(e?.qtyClosed) > 0);
  const closed = String(t.status ?? "").toUpperCase() === "CLOSED";
  const closedAtMs = closed ? ms(t.summary?.closeTime) ?? ms(exits.at(-1)?.ts) ?? ms(t.updatedAt) : null;
  const open = !closed || (nowMs !== null && closedAtMs !== null && closedAtMs > nowMs);
  return { read: true, trade: { tradeId: String(t.tradeId), side: t.direction ?? null, open, closedAtMs: open ? null : closedAtMs, exitPrice: open ? null : num(exits.at(-1)?.price) } };
}

/** First time price came within `pts` of the midline after the close, or null. */
function midlineHit(trade, mid, five, pts) {
  const reached = (a, b) => Math.min(a, b) <= mid + pts && Math.max(a, b) >= mid - pts;
  for (let i = 0; i < five.length; i++) {
    const b = five[i];
    if (b.closeTimeMs <= trade.closedAtMs) continue;
    if (b.startMs < trade.closedAtMs) {
      const x = trade.exitPrice;
      if (x !== null && x >= b.low && x <= b.high && reached(x, b.close)) return b.closeTimeMs;
      continue;
    }
    const p = five[i - 1], from = p && p.closeTimeMs === b.startMs && p.closeTimeMs >= trade.closedAtMs ? p.close : b.open; // a jump over it counts
    if (reached(Math.min(b.low, from), Math.max(b.high, from))) return b.closeTimeMs;
  }
  return null;
}

/**
 * @param lastTrade lastTradeFrom(...); null = not given (a replay without trades): the rule is off and says so
 * @param book      the GO list (Map key -> entry); reads only kind AFTER_CLOSE
 * @returns {{ open, state, detail, tradeId, closedAtMs, hitAtMs, updates }} open = a new call may form
 */
export function afterClose({ lastTrade = null, z = null, five = [], book = new Map(), now = Date.now() } = {}, cfg = V8_CONFIG) {
  const out = (open, state, detail, x = {}) => ({ open, state, detail, tradeId: null, closedAtMs: null, hitAtMs: null, updates: [], ...x });
  if (!lastTrade) return out(true, "NOT_GIVEN", "no trade list given: the rule is not applied");
  const saved = [...book.values()].filter((e) => e?.kind === AFTER_CLOSE_KIND && fin(e.startMs)).sort((a, b) => a.startMs - b.startMs).at(-1) ?? null;
  if (!lastTrade.read || (lastTrade.missing === true && saved)) return out(false, "NOT_READ", "the paper trades could not be read: no call");
  let t = lastTrade.trade ?? null;
  if (t && !t.open && !fin(t.closedAtMs)) return out(false, "NOT_READ", "the last trade is closed but its close time is missing: no call", { tradeId: t.tradeId });
  // the journal is empty or older than what was already saved: the saved close still counts
  if (saved && (!t || (!t.open && t.closedAtMs < saved.startMs))) t = { tradeId: saved.tradeId, side: saved.side, open: false, closedAtMs: saved.startMs, exitPrice: num(saved.exitPrice) };
  if (!t) return out(true, "NORMAL", "no closed trade");
  if (t.open) return out(true, "TRADE_OPEN", "a trade is open", { tradeId: t.tradeId });

  const key = `${AFTER_CLOSE_KIND}|${t.tradeId}`, e = book.get(key) ?? null, base = { tradeId: t.tradeId, closedAtMs: t.closedAtMs };
  const entry = { kind: AFTER_CLOSE_KIND, key, tradeId: t.tradeId, side: t.side, startMs: t.closedAtMs, exitPrice: t.exitPrice };
  if (e?.status === "DONE") return out(true, "DONE", `price came within ${cfg.afterCloseMidlinePts} points of the midline after the last closed trade`, { ...base, hitAtMs: num(e.hitAtMs) });
  const hitAtMs = z ? midlineHit(t, z.midline, five, cfg.afterCloseMidlinePts) : null;
  if (hitAtMs !== null) return out(true, "DONE", `price came within ${cfg.afterCloseMidlinePts} points of the midline after the last closed trade`, { ...base, hitAtMs, updates: [{ ...entry, status: "DONE", reason: "MIDLINE_HIT", hitAtMs, atMs: now }] });
  return out(false, "WAITING", `a trade closed: price has to come within ${cfg.afterCloseMidlinePts} points of the midline${z ? ` ${z.midline}` : ""} first`, { ...base, updates: e ? [] : [{ ...entry, status: "WAITING", reason: "TRADE_CLOSED", atMs: now }] });
}
