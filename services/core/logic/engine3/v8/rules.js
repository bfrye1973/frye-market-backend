// Engine 3 — Brian's rules 1 to 4 (docs/engines/ENGINE3.md §1). Pure. Judged on the last completed 10-minute candle.
//   1 the candle closed inside the zone · 2 below the midline (SHORT) / above it (LONG) · 3 below / above the 10-minute 10 EMA ·
//   4 Engine 22's Submicro is going down (SHORT) / up (LONG).
// Rule 5 (the 40-point stop) is logic/strategy1/strategy1Stop.js. Nothing else may be added here without Brian's word on that page.
import { V8_CONFIG } from "./config.js";

const MIN = 60000;
export const SIDES = Object.freeze(["LONG", "SHORT"]);
export const OPP = Object.freeze({ LONG: "SHORT", SHORT: "LONG" });
export const fin = (x) => typeof x === "number" && Number.isFinite(x);
export const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
export const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);

/** Completed candles of one size, de-duplicated, sorted. Accepts startMs or time (s or ms). A malformed candle is dropped. */
export function completed(bars, now, minutes) {
  const size = minutes * MIN, m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    let s = num(b?.startMs ?? b?.time ?? b?.t);
    if (s === null || s <= 0) continue;
    if (s < 1e12) s *= 1000;
    const o = num(b?.open), h = num(b?.high), l = num(b?.low), c = num(b?.close);
    if (s % size !== 0 || s + size > now || [o, h, l, c].some((x) => x === null) || h < l || o > h || o < l || c > h || c < l) continue;
    m.set(s, { startMs: s, closeTimeMs: s + size, open: o, high: h, low: l, close: c, volume: num(b?.volume ?? b?.v) ?? 0 });
  }
  return [...m.values()].sort((a, b) => a.startMs - b.startMs);
}

/** 10-minute candles from completed 5-minute ones. Half a candle is never used. */
export function tenFromFive(five) {
  const at = new Map(five.map((b) => [b.startMs, b])), out = [];
  for (const a of five) {
    const b = at.get(a.startMs + 5 * MIN);
    if (a.startMs % (10 * MIN) !== 0 || !b) continue;
    out.push({ startMs: a.startMs, closeTimeMs: b.closeTimeMs, open: a.open, high: Math.max(a.high, b.high), low: Math.min(a.low, b.low), close: b.close, volume: a.volume + b.volume });
  }
  return out;
}

export function zoneOf(g) {
  const a = num(g?.low ?? g?.lo), b = num(g?.high ?? g?.hi);
  if (a === null || b === null || a === b) return null;
  const low = Math.min(a, b), high = Math.max(a, b), m = num(g?.midline ?? g?.mid);
  return { low, high, midline: m !== null && m > low && m < high ? m : (low + high) / 2, width: r2(high - low), id: String(g?.id ?? g?.zoneId ?? `${low}-${high}`) };
}

/** The EMA of the closes at every candle (same order). */
export function emaOf(bars, len) {
  const k = 2 / (len + 1);
  let e = null;
  return bars.map((b) => (e = e === null ? b.close : e + k * (b.close - e)));
}

export const insideZone = (price, z) => fin(price) && !!z && price >= z.low && price <= z.high;
export const rightSideOfMidline = (side, price, z) => fin(price) && !!z && (side === "SHORT" ? price < z.midline : price > z.midline);
export const rightSideOfEma = (side, price, ema) => fin(price) && fin(ema) && (side === "SHORT" ? price < ema : price > ema);

/** Rules 1 to 3 on one candle: the part a past candle can be judged on. */
export const candleFits = (side, bar, ema, z) => insideZone(bar.close, z) && rightSideOfMidline(side, bar.close, z) && rightSideOfEma(side, bar.close, ema);

/** Where Submicro is going: "LONG" (up), "SHORT" (down), or null (dead, not read, finished, or no direction). */
export function submicroSide(engine22) {
  const s = engine22?.countKilled === false ? engine22.submicro : null;
  if (!s || s.complete === true) return null;
  const d = String(s.direction ?? "").toUpperCase();
  return d === "UP" ? "LONG" : d === "DOWN" ? "SHORT" : null;
}

/** Rules 1 to 4 for one side, each with a plain reason. */
export function fourRules(side, { z, bar, ema, engine22 }, cfg = V8_CONFIG) {
  const p = bar?.close ?? null, S = side === "SHORT", s = engine22?.submicro ?? null, going = submicroSide(engine22);
  const words = s?.wave ? `Submicro ${s.wave} ${String(s.direction ?? "?").toLowerCase()}${s.complete ? ", finished" : ""}` : "Submicro not read";
  return [
    { rule: 1, name: "AT_THE_ZONE", side, pass: insideZone(p, z), detail: z ? `10m close ${p}, zone ${z.low}–${z.high}` : "no zone" },
    { rule: 2, name: "RIGHT_SIDE_OF_MIDLINE", side, pass: rightSideOfMidline(side, p, z), detail: z ? `10m close ${p}, needs to be ${S ? "below" : "above"} the midline ${z.midline}` : "no zone" },
    { rule: 3, name: "RIGHT_SIDE_OF_10M_EMA", side, pass: rightSideOfEma(side, p, ema), detail: fin(ema) ? `10m close ${p}, needs to be ${S ? "below" : "above"} the 10 EMA ${r2(ema)}` : `the ${cfg.emaLen10m} EMA is not ready` },
    { rule: 4, name: "WITH_SUBMICRO", side, pass: going === side, detail: `${words}; needs to be going ${S ? "down" : "up"}` },
  ];
}

/** Where a live entry is allowed: inside the zone, on the trade's side of the midline. Engine 6 checks the LIVE price here. */
export const entryArea = (side, z, cfg = V8_CONFIG) => (side === "LONG"
  ? { low: r2(Math.floor(z.midline / cfg.tick) * cfg.tick + cfg.tick), high: z.high }
  : { low: z.low, high: r2(Math.ceil(z.midline / cfg.tick) * cfg.tick - cfg.tick) });

/** The nearest other owner zone in the trade's direction (targets in the backtests). */
export function nextZone(side, z, zones) {
  const all = (Array.isArray(zones) ? zones : []).map(zoneOf).filter(Boolean);
  return side === "LONG" ? all.filter((x) => x.low > z.high).sort((a, b) => a.low - b.low)[0] ?? null
    : all.filter((x) => x.high < z.low).sort((a, b) => b.high - a.high)[0] ?? null;
}
