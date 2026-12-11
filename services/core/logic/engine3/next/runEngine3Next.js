// NEW Engine 3 ("next") — one live cycle inside the strategy snapshot (rulebook §0c). Pure: no network, no disk.
//
// Inputs are the objects the snapshot already has in-process: the Engine 26 candidate + handoff (the zone; Engine 3
// never picks its own), completed 1m / 5m / 10m bars, the as-of price, the Engine 22 strategy (Submicro card, alert only),
// the Engine 18 zone read (context) and Engine 26's location v3 (the visit id, visit start and approach side: one source).
// Engine 3 never reads Engine 4 (independent engines; Engine 6 checks Engine 4 itself).
//
// Outputs:
//   record     engine3.next.record.v1 — what the new engine says, for the dashboard, the daily report and the Chart Reader.
//   asV7       the same decision in the record shape Engine 6's live gate, the GO limit and the Trader View cards already
//              read (confluence.context.reaction.engine3V7). Used ONLY when ENGINE3_NEXT_LIVE_ENABLED=yes.
// Switches (default OFF): ENGINE3_NEXT_ENABLED (run + publish, shadow), ENGINE3_NEXT_LIVE_ENABLED (Engine 6 reads it).

import { decideZone, engine3NextEnabled, build5m } from "./decideZone.js";
import { NEXT_CONFIG, NEXT_VERSION } from "./nextConfig.js";
import { readLocation } from "../v7/location.js";
import { readSubmicroCard } from "../v7/sourceEngine22.js";
import { build10m } from "../reader/readZone.js";
import { zoneBufferPoints } from "../v7/zoneBuffer.js";

export const NEXT_RECORD_SCHEMA = "engine3.next.record.v1";
const MIN = 60000;
const ON = new Set(["yes", "true", "on", "1"]);
export { engine3NextEnabled };
export const engine3NextLiveEnabled = (env = process.env) => ON.has(String(env?.ENGINE3_NEXT_LIVE_ENABLED ?? "").trim().toLowerCase());

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const toStartMs = (b) => { const t = num(b?.time ?? b?.t ?? b?.startMs); return t === null || t <= 0 ? null : t < 1e12 ? t * 1000 : t; };

/** Bars in the reader's shape, completed only, de-duplicated by start time. */
export function normBars(bars, durMs, now) {
  const m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    const s = toStartMs(b), o = num(b?.open), h = num(b?.high), l = num(b?.low), c = num(b?.close);
    if (s === null || o === null || h === null || l === null || c === null || h < l || s + durMs > now) continue;
    m.set(s, { startMs: s, closeTimeMs: s + durMs, open: o, high: h, low: l, close: c, volume: num(b?.volume ?? b?.v) ?? 0 });
  }
  return [...m.values()].sort((a, b) => a.startMs - b.startMs);
}

/**
 * Price-feed check (keep list #3, Dec 3 2026 incident): the snapshot price must agree with the 1m bars. Same rule as v7:
 * forming 1m bar -> inside its range (+ recent completed 1m, ±1 pt) and within 10 pts of its close; else a fresh completed
 * 1m close (<= 2 min) within 10 pts; else unchecked. A failed check uses the 1m close and flags the mismatch.
 */
export function priceCheck(currentPrice, rawBars1m, now, { rangeTol = 1, maxDiff = 10, maxAgeMs = 2 * MIN } = {}) {
  const p = num(currentPrice);
  let forming = null;
  for (const b of Array.isArray(rawBars1m) ? rawBars1m : []) {
    const s = toStartMs(b), h = num(b?.high), l = num(b?.low), c = num(b?.close);
    if (s === null || c === null || h === null || l === null || h < l || c > h || c < l) continue;
    if (s <= now && now < s + MIN && (!forming || s > forming.s)) forming = { s, c, h, l };
  }
  const recent = normBars(rawBars1m, MIN, now).filter((b) => now - b.closeTimeMs <= maxAgeMs).slice(-5);
  const done = recent.at(-1) ?? null;
  if (p !== null && p > 0) {
    if (forming) {
      const lo = Math.min(forming.l, ...recent.map((b) => b.low)), hi = Math.max(forming.h, ...recent.map((b) => b.high));
      if (p >= lo - rangeTol && p <= hi + rangeTol && Math.abs(p - forming.c) <= maxDiff) return { price: p, source: "CURRENT_PRICE", ok: true };
      return { price: forming.c, source: "FORMING_1M_CLOSE", ok: false, mismatch: { rejectedPrice: p, usedPrice: forming.c } };
    }
    if (done) {
      if (Math.abs(p - done.close) <= maxDiff) return { price: p, source: "CURRENT_PRICE", ok: true };
      return { price: done.close, source: "LAST_COMPLETED_1M_CLOSE", ok: false, mismatch: { rejectedPrice: p, usedPrice: done.close } };
    }
    return { price: p, source: "CURRENT_PRICE", ok: false, unchecked: true };
  }
  // No snapshot price: nothing to check against, so the feed is NOT healthy (re-audit #2: fail closed). The 1m close is
  // shown for context only; no new GO and no entry while the price is missing.
  if (forming) return { price: forming.c, source: "FORMING_1M_CLOSE", ok: false, noCurrentPrice: true };
  if (done) return { price: done.close, source: "LAST_COMPLETED_1M_CLOSE", ok: false, noCurrentPrice: true };
  return { price: null, source: "UNAVAILABLE", ok: false, noCurrentPrice: true };
}

/**
 * Engine 26's visit for this zone (one source for the visit and the approach side; audit #5 / #7). Engine 26 location v3
 * publishes every active zone with visitId, visitStartedAt and approachSide (ABOVE / BELOW / UNKNOWN). Null when absent.
 */
export function engine26VisitFor(engine26Location, g) {
  const zs = Array.isArray(engine26Location?.zones) ? engine26Location.zones : [];
  const z = zs.find((x) => Math.abs(num(x.lo ?? x.low) - g.low) <= 0.01 && Math.abs(num(x.hi ?? x.high) - g.high) <= 0.01);
  if (!z || !z.visitId) return null;
  const startMs = Date.parse(z.visitStartedAt ?? "");
  const side = z.approachSide === "ABOVE" || z.approachSide === "BELOW" ? z.approachSide : null;
  return { visitId: String(z.visitId), visitStartMs: Number.isFinite(startMs) ? startMs : null, approachSide: side };
}

/** Next owner zones from the Engine 26 alarm (GO end: next zone reached). */
const zoneOf = (z) => (z && num(z.low) !== null && num(z.high) !== null ? { low: num(z.low), high: num(z.high) } : null);
/** Next zones above / below this one from the owner zone inventory (read only), when the Engine 26 alarm has none. */
export function nextZonesFromInventory(inventory, g) {
  const raw = (inventory?.negotiatedZones?.length ? inventory.negotiatedZones : inventory?.zones) || [];
  const zs = raw.map((z) => ({ low: num(z.lo ?? z.low), high: num(z.hi ?? z.high) })).filter((z) => z.low !== null && z.high !== null && z.high > z.low);
  return {
    above: zs.filter((z) => z.low > g.high).sort((a, b) => a.low - b.low)[0] ?? null,
    below: zs.filter((z) => z.high < g.low).sort((a, b) => b.high - a.high)[0] ?? null,
  };
}

/**
 * Entry timing (§0c): the 2nd candle in the trade direction after the GO (entryCandle 5m / 10m), or at the GO (AT_GO).
 * Returns { ok, candlesInDirection, needed, atMs }.
 */
export function entryTiming(go, b5, b10, entryCandle = NEXT_CONFIG.entryCandle) {
  if (!go) return { ok: false, candlesInDirection: 0, needed: 2, atMs: null };
  if (entryCandle === "AT_GO") return { ok: true, candlesInDirection: 0, needed: 0, atMs: go.startMs };
  // The 2nd of TWO CANDLES IN A ROW in the trade direction after the GO (owner Dec 10 20:04).
  const bars = (entryCandle === "10m" ? b10 : b5).filter((b) => b.startMs >= go.startMs);
  const dir = (b) => (go.side === "LONG" ? b.close > b.open : b.close < b.open);
  let run = 0, best = 0;
  for (const b of bars) {
    run = dir(b) ? run + 1 : 0;
    best = Math.max(best, run);
    if (run >= 2) return { ok: true, candlesInDirection: 2, needed: 2, atMs: b.closeTimeMs };
  }
  return { ok: false, candlesInDirection: run, needed: 2, atMs: null };
}

/**
 * ON HOLD (owner Dec 10 21:14: "hold off on that limit order stuff"): not published; a ride enters at market at the GO.
 * Ride entry plan (owner Dec 10 20:04–20:05): a limit at the midline; if not filled within one 5m candle, a market order only
 * if price is still inside the zone; outside the zone = no trade. Engine 3 publishes it; Engine 6 / 8 place the order.
 * The 5 minutes count from when the limit is actually PLACED (re-audit N03), which only Engine 6 / 8 know.
 */
export function rideEntryPlan(go, zone) {
  if (!go || go.signal !== "EMA10_RIDE") return null;
  return { type: "LIMIT_AT_MIDLINE_THEN_MARKET_IN_ZONE", side: go.side, limitPrice: zone.midline, goAtMs: go.startMs,
    fallbackAfterLimitPlacedMin: 5, marketOnlyIfInZone: { low: zone.low, high: zone.high }, noChaseOutsideZone: true };
}

export function runEngine3NextCycle({
  engine26LocationCandidate = null, engine26ReactionHandoff = null, bars1m = [], bars5m = [], bars10m = [], currentPrice = null,
  evaluationTimeMs = null, engine22WaveStrategy = null, engine18ZoneRead = null, engine26Location = null, zoneInventory = null, config = NEXT_CONFIG,
} = {}) {
  const now = num(evaluationTimeMs);
  const evaluatedAt = now !== null ? new Date(now).toISOString() : null;
  const fail = (reason, error = null) => {
    const record = { schema: NEXT_RECORD_SCHEMA, version: NEXT_VERSION, ok: false, state: "WAIT", reason, error, evaluatedAt, health: { ok: false } };
    return { record, asV7: toV7Contract({ record, location: null, now, entry: null }) };
  };
  try {
    if (now === null) return fail("NO_TIME");
    const b1 = normBars(bars1m, MIN, now), b10given = normBars(bars10m, 10 * MIN, now);
    const b5given = normBars(bars5m, 5 * MIN, now);
    const b5 = b5given.length ? b5given : build5m(b1); // the same rebuilt 5m the decision uses (re-audit N08)
    const px = priceCheck(currentPrice, bars1m, now);
    const location = readLocation({ engine26LocationCandidate, engine26ReactionHandoff, price: px.price, bars10m: b10given, now });
    const g = location.zone;
    const card = readSubmicroCard({ engine22WaveStrategy, now, bars10m: b10given });
    if (!g) {
      const record = { schema: NEXT_RECORD_SCHEMA, version: NEXT_VERSION, ok: true, state: "WAIT", reason: "NO_ENGINE26_ZONE", evaluatedAt, health: { ok: true },
        price: px.price, priceFeed: px, location };
      return { record, asV7: toV7Contract({ record, location, now, entry: null }) };
    }
    // One source for the visit and the approach side: Engine 26 (audit #5 / #7); else the location read's side.
    const e26Visit = engine26VisitFor(engine26Location, g);
    const approachSide = e26Visit?.approachSide ?? (location.approachSide === "ABOVE" || location.approachSide === "BELOW" ? location.approachSide : null);
    const d = decideZone({
      zone: { low: g.low, high: g.high, midline: g.midline }, bars1m: b1, bars5m: b5, bars10m: b10given, now, price: px.price,
      visitStartMs: e26Visit?.visitStartMs ?? null, approachSide, card: card?.read ? card : null,
      liquidity: engine18ZoneRead ? { read: true, data: engine18ZoneRead } : null,
      nextZoneAbove: zoneOf(location.nearestAbove) ?? nextZonesFromInventory(zoneInventory, g).above,
      nextZoneBelow: zoneOf(location.nearestBelow) ?? nextZonesFromInventory(zoneInventory, g).below,
      priceFeedOk: px.ok || (px.unchecked === true && px.price !== null), config,
    });
    const b10 = b10given.length ? b10given : build10m(b5, 5 * MIN); // the same rebuilt 10m the decision used (audit F17)
    // A ride GO is taken at the midline right away (owner 19:03: "just go ahead and take the trade once it hits midline").
    const entry = d.go ? entryTiming(d.go, b5, b10, d.go.signal === "EMA10_RIDE" ? "AT_GO" : config.entryCandle) : null;
    // Price in the zone or its buffer on the SAME approach side the decision used (audit F03: one geometry).
    const buf = zoneBufferPoints(g.high - g.low) ?? 0;
    const p = px.price;
    const inZoneOrBand = p !== null && ((p >= g.low && p <= g.high) || (approachSide === "ABOVE" && p > g.high && p <= g.high + buf)
      || (approachSide === "BELOW" && p < g.low && p >= g.low - buf));
    const record = {
      schema: NEXT_RECORD_SCHEMA, version: NEXT_VERSION, ok: d.ok !== false, shadow: true, neverRoutesOrders: true, evaluatedAt,
      health: { ok: d.ok !== false && px.price !== null && d.stale !== true && d.historyShort !== true && !px.mismatch && !px.noCurrentPrice,
        warnings: [...(d.stale ? ["STALE_DATA"] : []), ...(d.historyShort ? ["HISTORY_SHORT"] : []), ...(px.mismatch ? ["PRICE_FEED_MISMATCH"] : []),
          ...(px.unchecked ? ["PRICE_FEED_UNCHECKED"] : []), ...(px.noCurrentPrice ? ["NO_CURRENT_PRICE"] : []), ...(px.price === null ? ["NO_AS_OF_PRICE"] : [])] },
      state: d.state, reason: d.reason ?? null, price: px.price, priceFeed: px,
      zone: d.zone ?? { low: g.low, high: g.high, midline: g.midline }, zoneId: location.zoneId, candidateId: location.candidateId,
      engine26Authorized: location.engine26Authorized, priceInZoneOrBand: inZoneOrBand, approachSide,
      visit: d.visit ?? null, visitId: e26Visit?.visitId ?? null, visitStartMs: e26Visit?.visitStartMs ?? null,
      winning: d.winning ?? null, negotiating: d.negotiating === true,
      // Ride limit plan ON HOLD (owner Dec 10 21:14): not published, so nothing downstream acts on it. rideEntryPlan() is kept for later.
      go: d.go ?? null, entry, entryPlan: null, lastGo: d.lastGo ?? null, history: d.history ?? [], waiting: d.waiting ?? null, 
      alerts: d.alerts ?? null, context: d.context ?? null, engine22Card: card?.read ? { wave: card.wave ?? null, direction: card.direction ?? null, text: card.text ?? null } : { read: false, reason: card?.reasonIfNot ?? null },
      config: d.config ?? null,
    };
    const asV7 = toV7Contract({ record, location: { ...location, priceInZoneOrBand: inZoneOrBand, approachSide }, now, entry });
    record.entryOk = asV7.entryOk; // the full entry answer (timing + same visit + price in zone), for the dashboard (audit F19)
    return { record, asV7 };
  } catch (e) {
    return fail("ENGINE3_NEXT_ERROR", String(e?.message ?? e).slice(0, 200));
  }
}

/**
 * The new decision in the record shape the existing readers use (Engine 6 live gate, GO limit, Trader View cards).
 * direction = the GO side; entryOk = "yes" once the entry timing is met while the GO is on and price is in the zone or
 * the approach buffer; heldCycles = minutes the GO has been on + 1 (the gate's owner-locked "holds 2 cycles").
 */
export function toV7Contract({ record, location, now, entry }) {
  const go = record?.go ?? null;
  const dir = go ? go.side : "WAIT";
  const warnings = record?.health?.warnings ?? [];
  // A GO allows a new entry only in the Engine 26 visit it started in (audit #6: a GO from before this visit / candidate
  // never authorizes an entry under it). Unknown visit start = no entry.
  const sameVisit = go && Number.isFinite(record?.visitStartMs) && go.startMs > record.visitStartMs; // exact (audit F02)
  // Healthy data is part of the entry answer (re-audit N10): stale data, short history or a bad / missing price = "no".
  const healthy = record?.ok === true && record?.health?.ok === true;
  // Owner Dec 10 21:14: the ride limit order is ON HOLD; a ride GO enters like the other GOs, a market order at the GO
  // (price still must be in the zone or its approach buffer, same visit, healthy data; Engine 4 + Engine 6 still gate it).
  const entryOk = go && sameVisit && healthy && entry?.ok === true && location?.priceInZoneOrBand === true ? "yes" : "no";
  return {
    schema: "engine3.v7.record.v1", engine3Source: "next", nextSchema: NEXT_RECORD_SCHEMA,
    ok: record?.ok === true, error: record?.error ?? null, health: { ok: record?.health?.ok === true },
    evaluatedAt: record?.evaluatedAt ?? null, warnings, priceNotes: warnings.includes("PRICE_FEED_UNCHECKED") ? ["PRICE_FEED_UNCHECKED"] : [],
    // No grades in the new engine (owner Dec 10 19:15: "drop the grades"); Zone Lab learns how to grade from outcomes.
    direction: dir, grade: null, entryOk,
    heldCycles: go && Number.isFinite(now) ? Math.floor((now - go.startMs) / MIN) + 1 : 0,
    reason: go ? `${go.signal} ${go.side} since ${new Date(go.startMs).toISOString()}${entryOk === "yes" ? "" : !sameVisit ? " · no entry: the GO started before this Engine 26 visit" : !healthy ? ` · no entry: data not healthy (${warnings.join(", ") || "error"})` : location?.priceInZoneOrBand !== true ? " · no entry: price is not in the zone or its buffer" : ` · entry waits: ${entry?.candlesInDirection ?? 0}/${entry?.needed ?? 2} candles`}` : record?.reason ?? "WAIT",
    location: location ? {
      price: record?.price ?? null, priceInZoneOrBand: location.priceInZoneOrBand, zoneId: location.zoneId, candidateId: location.candidateId,
      zone: location.zone, engine26Authorized: location.engine26Authorized, approachSide: location.approachSide,
      priceFeedMismatch: warnings.includes("PRICE_FEED_MISMATCH") ? record?.priceFeed?.mismatch ?? true : null,
    } : { price: null },
    // The call carries the Engine 26 visit; only a GO that started in this visit can make entryOk yes (above).
    call: go ? { candidateId: location?.candidateId ?? null, visitId: record?.visitId ?? null, side: go.side, signal: go.signal, atMs: go.startMs, inThisVisit: sameVisit === true } : null,
    visit: { visitId: record?.visitId ?? null, approachSide: location?.approachSide ?? null, startedAtMs: record?.visit?.startMs ?? null },
    go: go ? { active: true, direction: go.side, startedAtMs: go.startMs, priceVsEntryArea: "INSIDE", source: "next" } : { active: false },
    entryPlan: record?.entryPlan ?? null,
  };
}
