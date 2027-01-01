// Engine 20 — the index rule (logic/strategy1/indexAlignment.js) at any past moment, from saved 30-minute candles.
// Point in time: a candle counts only after it finished. The stock feed cuts its candles from the minute of the request, so they can sit
// some minutes off the live card's; that is why "latest" here means finished within the last 45 minutes.
import { INDEX_RULES, NIGHT_SYMBOLS, indexRead, indexSetAt } from "../strategy1/indexAlignment.js";
import { summarize } from "../engine21AlignmentV1.js";

const MIN = 60000, FRAME_MS = 30 * MIN, WARM = 60;
export const DAY_SYMBOLS = Object.freeze(["ES", "SPY", "QQQ", "IWM", "DIA", "NVDA", "MDY", "VIX"]);

/** 30-minute bars [{ time (sec, start), close }] -> the side at each candle's end (Engine 21's rule). */
export function sidesOf(bars, inverse = false) {
  const out = []; let a = null, b = null;
  [...bars].filter((x) => Number(x?.close) > 0 && Number.isFinite(Number(x?.time))).sort((x, y) => x.time - y.time).forEach((x, i) => {
    const c = Number(x.close); a = a === null ? c : c * (2 / 11) + a * (9 / 11); b = b === null ? c : c * (2 / 21) + b * (19 / 21);
    const t = a > b && c > b ? 1 : a < b && c < b ? -1 : 0;
    if (i + 1 >= WARM) out.push({ endMs: Number(x.time) * 1000 + FRAME_MS, side: t === 0 ? "NEUTRAL" : (t > 0) !== inverse ? "BULL" : "BEAR" });
  });
  return out;
}

/** 10-minute bars -> 30-minute bars (start time in seconds, last close). */
export function to30(bars10) { const m = new Map(); for (const b of [...bars10].sort((x, y) => x.time - y.time)) m.set(Math.floor(b.time / 1800) * 1800, b.close); return [...m].map(([time, close]) => ({ time, close })); }

/** @param sides { day: { SPY: sidesOf(...), ... }, night: { ES: sidesOf(...), ... } } @returns (nowMs) => the same read as live */
export function indexesAtFrom(sides) {
  const at = (rows, now) => { let lo = 0, hi = (rows?.length ?? 0) - 1, r = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (rows[m].endMs <= now) { r = rows[m]; lo = m + 1; } else hi = m - 1; } return r && now - r.endMs < 45 * MIN ? r.side : "NO_DATA"; };
  return (nowMs) => {
    const set = indexSetAt(nowMs), group = set === "DAY" ? sides.day : sides.night;
    const read = indexRead(set, summarize((set === "DAY" ? DAY_SYMBOLS : NIGHT_SYMBOLS).map((symbol) => ({ symbol, marketSide: at(group?.[symbol], nowMs) }))), Math.floor(nowMs / FRAME_MS) * FRAME_MS);
    return read.noData > INDEX_RULES[set].total - INDEX_RULES[set].need ? { ok: false, set, reason: "NO_INDEX_HISTORY" } : read;
  };
}

/** Load the history from our own routes. ES comes from the caller's own ES bars (both contracts). */
export async function loadIndexSides({ base, es30, fetchImpl = globalThis.fetch }) {
  const get = async (p) => { try { const r = await fetchImpl(base.replace(/\/+$/, "") + p, { signal: AbortSignal.timeout(90000) }); const j = r.ok ? await r.json() : []; return Array.isArray(j) ? j : []; } catch { return []; } };
  const es = sidesOf(es30), day = { ES: es }, night = { ES: es };
  for (const s of DAY_SYMBOLS.slice(1)) day[s] = sidesOf(await get(`/api/v1/ohlc?symbol=${s === "VIX" ? "I%3AVIX" : s}&timeframe=30m&limit=5000`), s === "VIX");
  for (const s of NIGHT_SYMBOLS.slice(1)) night[s] = sidesOf(await get(`/api/v1/futures/ohlc?symbol=${s}&timeframe=30m&limit=5000&days=120`));
  return { day, night };
}
