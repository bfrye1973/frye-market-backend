// Engine 3 v8 — after a trade closes, wait for the midline (docs/engines/ENGINE3.md §00 item 8).
// Owner Dec 22 2026 09:36 AZ: "When we close out of a short or a long, before we get into another call, price has to hit the
// midline and see how price reacts around the midline before we can make another move."
//
// States (from the last Strategy 1 PAPER trade and completed candles; nothing else decides):
//   NORMAL    no closed trade waits (none yet, a trade is open, or the reaction is done and price moved on) -> both sides open
//   WAITING   the whole trade is closed and price has not hit this zone's midline since            -> no call, either side
//   WATCHING  price hit the midline after the close; no side has won it                            -> no call, either side
//   DONE      a side won it -> only the side that won it last, for the rest of this zone story; every other lock still applies
// Hit = after the close, price trades at or through the midline on a completed 5m candle. In the candle the trade closed in, only
//   the way from the exit price to that candle's close counts, and only if the candle really traded at the exit price (an exit can
//   be booked late).
// Won = a 10m close past the midline (same band as the owner read) after the hit, and the next 5m close on the same side.
//   "Won" is the Manager's start rule: the owner is still watching what the reaction should be.
// No clock. WAITING and DONE are kept in the GO ledger (kind AFTER_CLOSE), so a restart never clears them. A journal that cannot be
// read = no call (never "no trades"). Pure: no network, no disk.

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const ms = (x) => { const t = typeof x === "number" ? x : Date.parse(x ?? ""); return Number.isFinite(t) ? t : null; };
const price = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

export const AFTER_CLOSE_KIND = "AFTER_CLOSE";
export const AFTER_CLOSE_LOCK = "MIDLINE_AFTER_CLOSED_TRADE";

/**
 * The latest filled Strategy 1 PAPER trade from the journal's trades (read only).
 * @param nowMs  replays only: the trade as it was at that moment. Live leaves it out: a trade the journal shows as closed IS
 *               closed, also when it closed after this cycle started.
 * @returns {{ read: boolean, trade: null | { tradeId, side, open, closedAtMs, exitPrice } }} read false = the list was not given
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
  return { read: true, trade: { tradeId: String(t.tradeId), side: t.direction ?? null, open, closedAtMs: open ? null : closedAtMs, exitPrice: open ? null : price(exits.at(-1)?.price) } };
}

/** First time price hit the midline after the close, or null. */
function midlineHit(trade, z, five, band) {
  for (let i = 0; i < five.length; i++) {
    const b = five[i];
    if (b.closeTimeMs <= trade.closedAtMs) continue;
    if (b.startMs < trade.closedAtMs) {
      const x = trade.exitPrice;
      if (x !== null && x >= b.low && x <= b.high && (Math.abs(x - z.midline) <= band || (Math.min(x, b.close) <= z.midline && Math.max(x, b.close) >= z.midline))) return trade.closedAtMs;
      continue;
    }
    // a jump over the midline between two candles in a row went through it too (from a close after the trade closed)
    const p = five[i - 1], c = p && p.closeTimeMs === b.startMs && p.closeTimeMs >= trade.closedAtMs ? p.close : b.open;
    if (Math.min(b.low, c) <= z.midline && Math.max(b.high, c) >= z.midline) return b.startMs;
  }
  return null;
}

/**
 * The rule at one moment.
 * @param lastTrade    lastTradeFrom(...); null = not given (a replay without trades): the rule is off and says so
 * @param z            the current zone { id, low, high, midline }, or null
 * @param ten / five   completed 10m / 5m candles, sorted
 * @param storyStartMs start of the current zone story
 * @param book         the GO ledger (Map key -> entry); reads only kind AFTER_CLOSE
 * @returns {{ state, winner, detail, closedAtMs, hitAtMs, wonAtMs, tradeId, updates }}
 */
export function afterClose({ lastTrade = null, z = null, ten = [], five = [], storyStartMs = null, book = new Map(), now = Date.now(), holdBandPts = 0.5 } = {}) {
  const out = (state, detail, x = {}) => ({ state, winner: null, detail, closedAtMs: null, hitAtMs: null, wonAtMs: null, tradeId: null, updates: [], ...x });
  if (!lastTrade) return out("NOT_GIVEN", "no trade list given: the rule is not applied");
  const saved = [...book.values()].filter((e) => e?.kind === AFTER_CLOSE_KIND && fin(e.startMs)).sort((a, b) => a.startMs - b.startMs).at(-1) ?? null;
  // not read, or a journal file that is gone although a trade was saved: never "no trades", and never an older result
  if (!lastTrade.read || (lastTrade.missing === true && saved)) return out("NOT_READ", "the paper trades could not be read: no call");
  let t = lastTrade.trade ?? null;
  if (t && !t.open && !fin(t.closedAtMs)) return out("NOT_READ", "the last trade is closed but its close time is missing: no call", { tradeId: t.tradeId });
  // the journal is empty or older than what was already saved: the saved close still counts
  if (saved && (!t || (!t.open && t.closedAtMs < saved.startMs))) t = { tradeId: saved.tradeId, side: saved.side, open: false, closedAtMs: saved.startMs, exitPrice: price(saved.exitPrice) };
  if (!t) return out("NORMAL", "no closed trade");
  if (t.open) return out("NORMAL", "a trade is open", { tradeId: t.tradeId });

  const key = `${AFTER_CLOSE_KIND}|${t.tradeId}`, e = book.get(key) ?? null;
  const entry = { kind: AFTER_CLOSE_KIND, key, tradeId: t.tradeId, side: t.side, startMs: t.closedAtMs, exitPrice: t.exitPrice };
  const base = { tradeId: t.tradeId, closedAtMs: t.closedAtMs };
  const done = e?.status === "DONE" ? e : null;
  const updates = e ? [] : [{ ...entry, status: "WAITING", reason: "TRADE_CLOSED", atMs: now }];
  // the reaction was done in another zone, or in an earlier story of this one: normal rules
  // the same zone = the same drawn prices, also when its id changed
  const over = (d) => !z || !(d.zoneId === z.id || (d.zoneLow === z.low && d.zoneHigh === z.high)) || (fin(storyStartMs) && d.wonAtMs < storyStartMs);
  if (done && over(done)) return out("NORMAL", "the midline reaction after the last closed trade is done", { ...base, winner: null, hitAtMs: done.hitAtMs, wonAtMs: done.wonAtMs });
  if (!z) return out("WAITING", "a trade closed: price has to hit the midline first", { ...base, updates });

  const side = (c) => (c > z.midline + holdBandPts ? "LONG" : c < z.midline - holdBandPts ? "SHORT" : null);
  const hitAtMs = done?.hitAtMs ?? midlineHit(t, z, five, holdBandPts);
  let winner = done?.winner ?? null, wonAtMs = done?.wonAtMs ?? null;
  if (hitAtMs !== null) {
    const next = new Map(five.map((b) => [b.startMs, b]));
    for (const b of ten) {
      if (b.closeTimeMs <= hitAtMs) continue;
      const s = side(b.close), n = next.get(b.closeTimeMs);
      if (s && n && side(n.close) === s) { winner = s; wonAtMs = n.closeTimeMs; }
    }
  }
  const mid = z.midline;
  if (winner) {
    if (!done || done.winner !== winner) updates.splice(0, updates.length, { ...entry, status: "DONE", reason: "MIDLINE_REACTION", zoneId: z.id, zoneLow: z.low ?? null, zoneHigh: z.high ?? null, winner, hitAtMs, wonAtMs, atMs: now });
    return out("DONE", `after the last closed trade ${winner === "SHORT" ? "sellers" : "buyers"} won the midline ${mid}: only ${winner}`, { ...base, winner, hitAtMs, wonAtMs, updates });
  }
  if (hitAtMs !== null) return out("WATCHING", `price hit the midline ${mid} after the last trade closed; no side has won it yet`, { ...base, hitAtMs, updates });
  return out("WAITING", `a trade closed: price has to hit the midline ${mid} first`, { ...base, updates });
}

/** Is a new call on this side open? */
export const afterCloseAllows = (ac, side) => !ac || ac.state === "NORMAL" || ac.state === "NOT_GIVEN" || (ac.state === "DONE" && ac.winner === side);
