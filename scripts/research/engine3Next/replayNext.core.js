// NEW Engine 3 ("next") replay — research only (rulebook §0c; owner Dec 10 14:28 "let's test this", 14:50 "build the new
// engine and replay"). Finds every visit to an owner zone, rebuilds the new engine's GOs at the visit end (stateless, so
// that equals what it said live, minute by minute), then measures four ways to get in:
//   MARKET     at the GO (reference)        CANDLE_5M  2nd 5m candle in the trade direction
//   CANDLE_10M 2nd 10m candle in direction  LIMIT_MID  limit at the midline, placed when the GO fires
// For each: entry, minutes after the GO, Strategy 1 stop size, and the first-touch result
// (stop 0.25% beyond the far edge; target = near edge of the next zone, else 2R; one session max). No fees.
// No lookahead: the engine only sees candles closed by each 5m close; future candles only score outcomes.

import { decideZone, build5m, strategy1Stop } from "../../../services/core/logic/engine3/next/decideZone.js";
import { NEXT_CONFIG } from "../../../services/core/logic/engine3/next/nextConfig.js";
import { zoneBufferPoints } from "../../../services/core/logic/engine3/v7/zoneBuffer.js";

const MIN = 60000;
export const ENTRY_MODES = ["MARKET", "CANDLE_5M", "CANDLE_10M", "LIMIT_MID"];

export function norm1m(raw, stepMs = MIN) {
  return (Array.isArray(raw) ? raw : raw?.bars ?? []).map((b) => {
    const startMs = b.startMs ?? (b.time > 1e12 ? b.time : b.time * 1000);
    return { startMs, closeTimeMs: startMs + stepMs, open: +b.open, high: +b.high, low: +b.low, close: +b.close, volume: +b.volume || 0 };
  }).filter((b) => [b.open, b.high, b.low, b.close].every(Number.isFinite)).sort((a, b) => a.startMs - b.startMs);
}

export function parseZones(text) {
  return [...String(text).matchAll(/NEG\s+([\d.]+)-([\d.]+)/g)].map((m) => ({ low: +m[1], high: +m[2] }))
    .map((z) => ({ ...z, buffer: zoneBufferPoints(z.high - z.low) ?? 0 })).sort((a, b) => a.low - b.low);
}

const zoneAt = (zones, p) => zones.find((z) => p >= z.low - z.buffer && p <= z.high + z.buffer) ?? null;

/**
 * Visits (re-audit F16, same rule as live): touching = the 5m close is in the drawn zone or its buffer on the APPROACH side
 * only (the side of the last close outside the zone and both buffers; unknown = drawn zone only). Halts and weekends do
 * NOT split a visit (candles, not clock). Research only.
 */
export function findVisits(b5, zones) {
  const out = [];
  const side = new Map();
  let cur = null;
  const inArea = (z, c) => {
    const sd = side.get(z) ?? null;
    return (c >= z.low && c <= z.high) || (sd === "ABOVE" && c > z.high && c <= z.high + z.buffer) || (sd === "BELOW" && c < z.low && c >= z.low - z.buffer);
  };
  for (const b of b5) {
    const z = zones.find((x) => inArea(x, b.close)) ?? null;
    if (cur && z !== cur.zone) { out.push(cur); cur = null; }
    if (z && !cur) cur = { zone: z, startMs: b.startMs, lastMs: b.closeTimeMs };
    if (cur) cur.lastMs = b.closeTimeMs;
    for (const x of zones) { if (b.close > x.high + x.buffer) side.set(x, "ABOVE"); else if (b.close < x.low - x.buffer) side.set(x, "BELOW"); }
  }
  if (cur) out.push(cur);
  return out;
}

const nextZones = (zones, z) => ({ above: zones.find((x) => x.low > z.high) ?? null, below: [...zones].reverse().find((x) => x.high < z.low) ?? null });

/** Entry for one GO and one mode, or null. GO alive = start .. its end (no time limit, owner Dec 10 18:44). */
export function entryFor(mode, go, z, b1, b5, b10) {
  const D = go.side, endMs = go.endMs ?? Infinity;
  const dir = (b) => (D === "LONG" ? b.close > b.open : b.close < b.open);
  if (mode === "MARKET") return { atMs: go.startMs, price: go.startPrice };
  if (mode === "CANDLE_5M" || mode === "CANDLE_10M") {
    const bars = (mode === "CANDLE_5M" ? b5 : b10).filter((b) => b.startMs >= go.startMs && b.closeTimeMs <= endMs);
    const second = bars.filter(dir)[1];
    return second ? { atMs: second.closeTimeMs, price: second.close } : null;
  }
  const mid = (z.low + z.high) / 2;
  const f = b1.find((b) => b.startMs >= go.startMs && b.startMs < endMs && (D === "LONG" ? b.low <= mid : b.high >= mid));
  if (!f) return null;
  return { atMs: f.closeTimeMs, price: D === "LONG" ? Math.min(mid, f.open) : Math.max(mid, f.open) };
}

/** First touch after entry: stop or target, max 1380 1m bars (one session). */
export function outcome(D, entry, stop, target, b1) {
  const risk = Math.abs(entry.price - stop);
  const after = b1.filter((b) => b.startMs >= entry.atMs).slice(0, 1380);
  for (const b of after) {
    const hitStop = D === "LONG" ? b.low <= stop : b.high >= stop;
    const hitTgt = D === "LONG" ? b.high >= target : b.low <= target;
    if (hitStop) return { result: "STOP", r: -1, atMs: b.closeTimeMs };
    if (hitTgt) return { result: "TARGET", r: Math.round((Math.abs(target - entry.price) / risk) * 100) / 100, atMs: b.closeTimeMs };
  }
  const lastC = after.at(-1)?.close ?? entry.price;
  return { result: "OPEN", r: Math.round((((D === "LONG" ? 1 : -1) * (lastC - entry.price)) / risk) * 100) / 100, atMs: after.at(-1)?.closeTimeMs ?? null };
}

/** Run the replay for one break mode. Returns GO rows (each with all four entries). */
// raw5m: run on 5m bars only (older days with no 1m saved); fills and outcomes are then checked on 5m bars (coarser).
export function replay(raw1m, zones, { engine4At = null, raw5m = null } = {}) {
  const b1 = raw5m ? norm1m(raw5m, 5 * MIN) : norm1m(raw1m), b5 = raw5m ? b1 : build5m(b1);
  const b10 = [];
  for (let i = 0; i + 1 < b5.length; i++) if (b5[i].startMs % (10 * MIN) === 0 && b5[i + 1].startMs === b5[i].startMs + 5 * MIN)
    b10.push({ startMs: b5[i].startMs, closeTimeMs: b5[i + 1].closeTimeMs, open: b5[i].open, high: Math.max(b5[i].high, b5[i + 1].high), low: Math.min(b5[i].low, b5[i + 1].low), close: b5[i + 1].close, volume: b5[i].volume + b5[i + 1].volume });
  const cfg = { ...NEXT_CONFIG };
  const rows = [];
  for (const v of findVisits(b5, zones)) {
    const from = v.startMs - 3 * 24 * 60 * MIN;
    const win5 = b5.filter((b) => b.startMs >= from && b.closeTimeMs <= v.lastMs);
    const win10 = b10.filter((b) => b.startMs >= from && b.closeTimeMs <= v.lastMs);
    const nz = nextZones(zones, v.zone);
    const r = decideZone({ zone: v.zone, bars5m: win5, bars10m: win10, now: v.lastMs, visitStartMs: v.startMs, engine4At,
      nextZoneAbove: nz.above, nextZoneBelow: nz.below, config: cfg });
    const gos = [...(r.history ?? []), ...(r.go ? [{ ...r.go, endReason: "VISIT_ENDED_STILL_ON" }] : [])].filter((g) => g.startMs >= v.startMs);
    for (const go of gos) {
      const z = v.zone, D = go.side, stop = strategy1Stop(D, z, cfg);
      const nzT = D === "LONG" ? nz.above?.low : nz.below?.high;
      const entries = {};
      for (const m of ENTRY_MODES) {
        const e = entryFor(m, go, z, b1, b5, b10);
        if (!e) { entries[m] = { filled: false }; continue; }
        const risk = Math.abs(e.price - stop);
        const target = Number.isFinite(nzT) ? nzT : D === "LONG" ? e.price + 2 * risk : e.price - 2 * risk;
        entries[m] = { filled: true, atMs: e.atMs, price: e.price, minutesAfterGo: Math.round((e.atMs - go.startMs) / MIN),
          stopPts: Math.round(risk * 100) / 100, target, ...outcome(D, e, stop, target, b1) };
      }
      rows.push({ zone: `${z.low}-${z.high}`, side: D, signal: go.signal, startMs: go.startMs, startPrice: go.startPrice, endReason: go.endReason, entries });
    }
  }
  return rows;
}

/** Totals per entry mode. */
export function summarize(rows) {
  const out = {};
  for (const m of ENTRY_MODES) {
    const f = rows.map((r) => r.entries[m]).filter((e) => e?.filled);
    const avg = (k) => (f.length ? Math.round((f.reduce((s, e) => s + e[k], 0) / f.length) * 100) / 100 : null);
    out[m] = { gos: rows.length, filled: f.length, targets: f.filter((e) => e.result === "TARGET").length, stops: f.filter((e) => e.result === "STOP").length,
      open: f.filter((e) => e.result === "OPEN").length, totalR: Math.round(f.reduce((s, e) => s + e.r, 0) * 100) / 100, avgR: avg("r"),
      avgStopPts: avg("stopPts"), avgMinutesAfterGo: avg("minutesAfterGo") };
  }
  return out;
}
