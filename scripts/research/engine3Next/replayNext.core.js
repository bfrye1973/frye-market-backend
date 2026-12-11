// NEW Engine 3 ("next") replay — research only (rulebook §0c). Re-audit #2 / #3 (N01, N02, N06, F16): the replay now uses
// the SAME code as live everywhere it can, so old-data results follow the live rules:
//   * Visits come from Engine 26's own location v3 code (resolveEngine26ALocation), stepped at every 5m close with the
//     completed 10m bars and the previous cycle, exactly like the snapshot. Visit start, visit id and approach side are
//     Engine 26's. A visit ends when Engine 26's visit id for the zone ends.
//   * GOs are rebuilt by decideZone at the visit end (stateless, so it equals what it said live, candle by candle).
//   * Entry = what live allows (entryOk): only inside the same Engine 26 visit (after it the visit id changes, so live
//     cannot enter either; this is why the GO living on after price leaves the zone does not add entries) and with price
//     in the zone or its approach-side buffer at the entry.
//   * Entry modes: LIVE (what the live engine does: SIDE_WINNING = 2nd of two 5m candles IN A ROW, live entryTiming;
//     EMA10_RIDE = market at the GO, owner Dec 10 21:14), plus references MARKET, CANDLE_5M, CANDLE_10M (live entryTiming),
//     LIMIT_MID and RIDE_LIMIT_PLAN (the on-hold ride limit -> market-in-zone order, idealized).
// IDEALIZED: limit placement time is assumed = the GO (live it is when Engine 6 / 8 place it, after Engine 4). Stop 0.25% beyond the far edge;
// target = near edge of the next zone, else 2R; one session max. No fees.
// No lookahead: Engine 26 and Engine 3 only see candles closed by each 5m close; future candles only score outcomes.

import { decideZone, build5m, strategy1Stop } from "../../../services/core/logic/engine3/next/decideZone.js";
import { NEXT_CONFIG } from "../../../services/core/logic/engine3/next/nextConfig.js";
import { entryTiming, engine26VisitFor } from "../../../services/core/logic/engine3/next/runEngine3Next.js";
import { zoneBufferPoints } from "../../../services/core/logic/engine3/v7/zoneBuffer.js";
import { resolveEngine26ALocation } from "../../../services/core/logic/engine26/engine26ALocation.js";

const MIN = 60000;
export const ENTRY_MODES = ["LIVE", "MARKET", "CANDLE_5M", "CANDLE_10M", "LIMIT_MID", "RIDE_LIMIT_PLAN"];
const E26_BARS = 300; // 10m bars handed to Engine 26 per step (50 hours), keeps the replay fast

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

/**
 * Visits from Engine 26's own code (F16 / N06: one rule, live and replay). Steps every 5m close: Engine 26 gets the
 * completed 10m bars, the 5m close as the price and its previous output. Returns
 * [{ zone, visitId, startMs, approachSide, lastMs }] where lastMs = the last 5m close the visit id was still on.
 */
export function findVisits(b5, b10, zones) {
  const byId = new Map();
  let prev = null, j = 0;
  const done10 = [];
  for (const c of b5) {
    const t = c.closeTimeMs;
    while (j < b10.length && b10[j].closeTimeMs <= t) done10.push(b10[j++]);
    const bars10m = done10.slice(-E26_BARS).map((b) => ({ time: b.startMs, high: b.high, low: b.low, close: b.close, completed: true }));
    const loc = resolveEngine26ALocation({ negotiatedZones: zones.map((z) => ({ lo: z.low, hi: z.high })), currentPrice: c.close,
      snapshotTime: new Date(t).toISOString(), bars10m, previousLocation: prev });
    prev = loc;
    for (const z of zones) {
      const v = engine26VisitFor(loc, z);
      if (!v || !Number.isFinite(v.visitStartMs)) continue;
      const cur = byId.get(v.visitId);
      if (cur) cur.lastMs = t;
      else byId.set(v.visitId, { zone: z, visitId: v.visitId, startMs: v.visitStartMs, approachSide: v.approachSide, lastMs: t });
    }
  }
  return [...byId.values()].sort((a, b) => a.startMs - b.startMs);
}

const nextZones = (zones, z) => ({ above: zones.find((x) => x.low > z.high) ?? null, below: [...zones].reverse().find((x) => x.high < z.low) ?? null });

/** In the drawn zone or its buffer on the approach side (live inZoneOrBand). */
const inZoneOrBand = (p, z, side) => (p >= z.low && p <= z.high) || (side === "ABOVE" && p > z.high && p <= z.high + z.buffer)
  || (side === "BELOW" && p < z.low && p >= z.low - z.buffer);

/**
 * Ride order (owner B, Dec 10 20:05): limit at the midline for one 5m candle; then market only inside the zone; no chase.
 * IDEALIZED (audit #4): the limit is assumed placed AT THE GO; live, the 5 minutes count from when Engine 6 / 8 actually
 * place it (after Engine 4 confirms), so live fills can be later or missed. Nothing fills after the GO or the visit ended.
 */
export function rideEntry(go, z, b1, endMs) {
  const mid = (z.low + z.high) / 2, D = go.side, placed = go.startMs, deadline = placed + 5 * MIN;
  const f = b1.find((b) => b.startMs >= placed && b.closeTimeMs <= Math.min(deadline, endMs) && (D === "LONG" ? b.low <= mid : b.high >= mid));
  if (f) return { atMs: f.closeTimeMs, price: D === "LONG" ? Math.min(mid, f.open) : Math.max(mid, f.open), how: "LIMIT", idealizedPlacementAtGo: true };
  const atDl = b1.find((b) => b.closeTimeMs === deadline) ?? b1.filter((b) => b.closeTimeMs <= deadline).at(-1);
  if (!atDl || deadline > endMs || atDl.close < z.low || atDl.close > z.high) return null; // GO / visit over, or outside the zone: no trade
  return { atMs: atDl.closeTimeMs, price: atDl.close, how: "MARKET_IN_ZONE", idealizedPlacementAtGo: true };
}

/** Entry for one GO and one mode, or null. Entry only inside the visit and with price in the zone or approach buffer. */
export function entryFor(mode, go, z, b1, b5, b10, visit = { lastMs: Infinity, approachSide: null }) {
  const endMs = Math.min(go.endMs ?? Infinity, visit.lastMs);
  const ok = (e) => (e && e.atMs <= endMs && inZoneOrBand(e.price, z, visit.approachSide) ? e : null);
  if (mode === "LIVE") {
    // Ride = market at the GO (owner Dec 10 21:14: limit order on hold). rideEntry() kept as a reference mode.
    mode = go.signal === "EMA10_RIDE" ? "MARKET" : NEXT_CONFIG.entryCandle === "10m" ? "CANDLE_10M" : "CANDLE_5M";
  }
  if (mode === "RIDE_LIMIT_PLAN") return go.signal === "EMA10_RIDE" ? rideEntry(go, z, b1, endMs) : null; // on hold, reference only
  if (mode === "MARKET") return ok({ atMs: go.startMs, price: go.startPrice });
  if (mode === "CANDLE_5M" || mode === "CANDLE_10M") {
    const bars = mode === "CANDLE_5M" ? b5 : b10;
    const t = entryTiming(go, bars.filter((b) => b.closeTimeMs <= endMs), bars.filter((b) => b.closeTimeMs <= endMs), mode === "CANDLE_5M" ? "5m" : "10m");
    if (!t.ok) return null;
    const bar = bars.find((b) => b.closeTimeMs === t.atMs);
    return ok({ atMs: t.atMs, price: bar.close });
  }
  const mid = (z.low + z.high) / 2, D = go.side;
  const f = b1.find((b) => b.startMs >= go.startMs && b.closeTimeMs <= endMs && (D === "LONG" ? b.low <= mid : b.high >= mid));
  return f ? { atMs: f.closeTimeMs, price: D === "LONG" ? Math.min(mid, f.open) : Math.max(mid, f.open) } : null;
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

/** Run the replay. Returns GO rows (each with every entry mode). */
// raw5m: run on 5m bars only (older days with no 1m saved); fills and outcomes are then checked on 5m bars (coarser).
export function replay(raw1m, zones, { raw5m = null } = {}) {
  const b1 = raw5m ? norm1m(raw5m, 5 * MIN) : norm1m(raw1m), b5 = raw5m ? b1 : build5m(b1);
  const b10 = [];
  for (let i = 0; i + 1 < b5.length; i++) if (b5[i].startMs % (10 * MIN) === 0 && b5[i + 1].startMs === b5[i].startMs + 5 * MIN)
    b10.push({ startMs: b5[i].startMs, closeTimeMs: b5[i + 1].closeTimeMs, open: b5[i].open, high: Math.max(b5[i].high, b5[i + 1].high), low: Math.min(b5[i].low, b5[i + 1].low), close: b5[i + 1].close, volume: b5[i].volume + b5[i + 1].volume });
  const cfg = { ...NEXT_CONFIG };
  const rows = [];
  for (const v of findVisits(b5, b10, zones)) {
    const from = v.startMs - 3 * 24 * 60 * MIN;
    const win5 = b5.filter((b) => b.startMs >= from && b.closeTimeMs <= v.lastMs);
    const win10 = b10.filter((b) => b.startMs >= from && b.closeTimeMs <= v.lastMs);
    const nz = nextZones(zones, v.zone);
    const r = decideZone({ zone: v.zone, bars5m: win5, bars10m: win10, now: v.lastMs, price: win5.at(-1)?.close ?? null,
      visitStartMs: v.startMs, approachSide: v.approachSide, nextZoneAbove: nz.above, nextZoneBelow: nz.below, config: cfg });
    const gos = [...(r.history ?? []), ...(r.go ? [{ ...r.go, endReason: "VISIT_ENDED_STILL_ON" }] : [])].filter((g) => g.startMs > v.startMs);
    for (const go of gos) {
      const z = v.zone, D = go.side, stop = strategy1Stop(D, z, cfg);
      const nzT = D === "LONG" ? nz.above?.low : nz.below?.high;
      const entries = {};
      for (const m of ENTRY_MODES) {
        const e = entryFor(m, go, z, b1, b5, b10, v);
        if (!e) { entries[m] = { filled: false }; continue; }
        const risk = Math.abs(e.price - stop);
        const target = Number.isFinite(nzT) ? nzT : D === "LONG" ? e.price + 2 * risk : e.price - 2 * risk;
        entries[m] = { filled: true, atMs: e.atMs, price: e.price, how: e.how ?? null, minutesAfterGo: Math.round((e.atMs - go.startMs) / MIN),
          stopPts: Math.round(risk * 100) / 100, target, ...outcome(D, e, stop, target, b1) };
      }
      rows.push({ zone: `${z.low}-${z.high}`, visitId: v.visitId, side: D, signal: go.signal, startMs: go.startMs, startPrice: go.startPrice, endReason: go.endReason, entries });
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
