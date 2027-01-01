// Strategy 1: do the indexes agree with the trade? (docs/engines/ENGINE3.md §1 rule 6; Brian, Dec 30 2026 16:58, 17:06, 17:23)
// Stock hours: 5 of 8 on the trade's side (Engine 21's own 30-minute card: ES SPY QQQ IWM DIA NVDA MDY, VIX in reverse).
// Every other hour: 3 of 5 futures indexes (ES NQ YM RTY EMD), read with Engine 21's own candle and EMA functions.
// It only writes the answer down (Brian, Dec 31 2026 07:15: "index rule do not block trades yet"); engine3/v8/config.js indexRuleBlocks turns blocking on.
// Finished 30-minute candles only. An index without the latest finished candle does not count. Pure except readIndexAlignment.
import { FRAMES, latestFinishedCandle, readSymbol, summarize } from "../engine21AlignmentV1.js";
import { segmentAt } from "../engine4/v8/marketClock.js";

const FRAME = FRAMES["30m"];
export const INDEX_RULES = Object.freeze({
  DAY: Object.freeze({ need: 5, total: 8, words: "indexes" }),
  NIGHT: Object.freeze({ need: 3, total: 5, words: "night indexes" }),
});
export const NIGHT_SYMBOLS = Object.freeze(["ES", "NQ", "YM", "RTY", "EMD"]);

/** DAY = the stock market is open (9:30 to 16:00 New York), NIGHT = every other hour. */
export const indexSetAt = (nowMs) => (segmentAt(nowMs) === "REGULAR" ? "DAY" : "NIGHT");
const closeOf = (nowMs) => (latestFinishedCandle(nowMs, FRAME) + FRAME) * 1000;

/** One read for the decision from Engine 21's summary shape ({ bullCount, bearCount, noDataCount, total, symbols }). */
export function indexRead(set, frame, closeMs) {
  if (!frame || frame.total !== INDEX_RULES[set].total) return { ok: false, set, reason: "INDEXES_NOT_READ" };
  return { ok: true, set, need: INDEX_RULES[set].need, total: frame.total, bull: frame.bullCount, bear: frame.bearCount, noData: frame.noDataCount, atMs: closeMs,
    symbols: (frame.symbols ?? []).map((s) => ({ symbol: s.symbol, side: s.marketSide })), reason: null };
}

/** The lock for one side. */
export function indexLock(side, idx) {
  const n = side === "LONG" ? idx?.bull : idx?.bear, ok = idx?.ok === true;
  return { name: "INDEXES_AGREE", side, pass: ok && n >= idx.need,
    detail: ok ? `${n} of ${idx.total} ${INDEX_RULES[idx.set].words} are ${side === "LONG" ? "bullish" : "bearish"}, needs ${idx.need}${idx.noData ? ` (${idx.noData} without data)` : ""}` : `the indexes are not known yet${idx?.reason ? ` (${idx.reason})` : ""}` };
}

/** The answer kept with every record and every GO: agreed true / false, null = not known. */
export function indexCheck(side, idx) {
  const { pass, detail } = indexLock(side, idx);
  return { agreed: idx?.ok === true ? pass : null, detail };
}

/** The live read. Anything missing or late = ok false = not known; the next cycle asks again. */
export async function readIndexAlignment({ env = process.env, fetchImpl = globalThis.fetch, nowMs = Date.now(), timeoutMs = 20000 } = {}) {
  const set = indexSetAt(nowMs), closeMs = closeOf(nowMs), last = latestFinishedCandle(nowMs, FRAME);
  const base = String(env.CORE_BASE_URL || `http://127.0.0.1:${Number(env.PORT) || 8080}`).replace(/\/+$/, "");
  const get = async (p) => { const r = await fetchImpl(base + p, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) }); if (!r.ok) throw new Error(`HTTP_${r.status}`); return r.json(); };
  try {
    if (set === "DAY") {
      const f = (await get("/api/v1/engine21-alignment/v1"))?.frames?.["30m"];
      return Date.parse(f?.candleClose ?? "") === closeMs ? indexRead(set, f, closeMs) : { ok: false, set, reason: "INDEXES_NOT_IN_YET" };
    }
    const rows = await Promise.all(NIGHT_SYMBOLS.map(async (symbol) => {
      let bars = [];
      try { bars = await get(`/api/v1/futures/ohlc?symbol=${symbol}&timeframe=10m&limit=1000`); } catch { bars = []; } // one missing feed = that index does not count
      return readSymbol({ symbol }, Array.isArray(bars) ? bars : [], last, FRAME);
    }));
    return indexRead(set, summarize(rows), closeMs);
  } catch (e) { return { ok: false, set, reason: `INDEXES_NOT_READ ${String(e?.message ?? e).slice(0, 60)}` }; }
}
