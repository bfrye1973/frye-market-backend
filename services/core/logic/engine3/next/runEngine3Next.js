// NEW Engine 3 ("next") — one live cycle inside the strategy snapshot (rulebook §0c). Pure: no network, no disk.
//
// Inputs are the objects the snapshot already has in-process: the Engine 26 candidate + handoff (the zone; Engine 3
// never picks its own), completed 1m / 5m / 10m bars, the as-of price, the Engine 22 strategy (Submicro card, alert only),
// the Engine 18 zone read (context), the Engine 4 v8 record (rule 19 check + the visit id Engine 6 matches) and the open
// Strategy 1 PAPER trades (the GO time limit stops once filled).
//
// Outputs:
//   record     engine3.next.record.v1 — what the new engine says, for the dashboard, the daily report and the Chart Reader.
//   asV7       the same decision in the record shape Engine 6's live gate, the GO limit and the Trader View cards already
//              read (confluence.context.reaction.engine3V7). Used ONLY when ENGINE3_NEXT_LIVE_ENABLED=yes.
// Switches (default OFF): ENGINE3_NEXT_ENABLED (run + publish, shadow), ENGINE3_NEXT_LIVE_ENABLED (Engine 6 reads it).

import { decideZone, engine3NextEnabled } from "./decideZone.js";
import { NEXT_CONFIG, NEXT_VERSION } from "./nextConfig.js";
import { readLocation } from "../v7/location.js";
import { readSubmicroCard } from "../v7/sourceEngine22.js";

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
  if (forming) return { price: forming.c, source: "FORMING_1M_CLOSE", ok: true };
  if (done) return { price: done.close, source: "LAST_COMPLETED_1M_CLOSE", ok: true };
  return { price: null, source: "UNAVAILABLE", ok: false };
}

/** The open Strategy 1 PAPER trade as a fill {side, atMs} (Engine 8's record; read only). */
export function fillOf(trades) {
  for (const t of Array.isArray(trades) ? trades : []) {
    const st = String(t?.status ?? "").toUpperCase();
    if (st && st !== "OPEN") continue;
    const side = String(t?.direction ?? "").toUpperCase();
    const atMs = Date.parse(t?.entryTime ?? t?.createdAt ?? "");
    if ((side === "LONG" || side === "SHORT") && Number.isFinite(atMs)) return { side, atMs };
  }
  return null;
}

/** Engine 4 v8 as the rule 19 volume check: its confirmed side, from the bar it confirmed on, in the same visit. */
export function engine4AtFrom(v8, zoneId) {
  if (!v8 || v8.ok !== true || (zoneId && v8.zoneId && String(v8.zoneId) !== String(zoneId))) return null;
  const side = v8.side === "BUYERS" || v8.side === "SELLERS" ? v8.side : null;
  const since = num(v8.confirmedAtBarCloseMs);
  if (!side || since === null) return null;
  return (ms) => (ms >= since ? side : null);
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
  const bars = (entryCandle === "10m" ? b10 : b5).filter((b) => b.startMs >= go.startMs);
  const dir = bars.filter((b) => (go.side === "LONG" ? b.close > b.open : b.close < b.open));
  return { ok: dir.length >= 2, candlesInDirection: dir.length, needed: 2, atMs: dir[1]?.closeTimeMs ?? null };
}

export function runEngine3NextCycle({
  engine26LocationCandidate = null, engine26ReactionHandoff = null, bars1m = [], bars5m = [], bars10m = [], currentPrice = null,
  evaluationTimeMs = null, engine22WaveStrategy = null, engine18ZoneRead = null, engine4V8 = null, openTrades = [], zoneInventory = null, config = NEXT_CONFIG,
} = {}) {
  const now = num(evaluationTimeMs);
  const evaluatedAt = now !== null ? new Date(now).toISOString() : null;
  const fail = (reason, error = null) => {
    const record = { schema: NEXT_RECORD_SCHEMA, version: NEXT_VERSION, ok: false, state: "WAIT", reason, error, evaluatedAt, health: { ok: false } };
    return { record, asV7: toV7Contract({ record, location: null, now, entry: null }) };
  };
  try {
    if (now === null) return fail("NO_TIME");
    const b1 = normBars(bars1m, MIN, now), b5 = normBars(bars5m, 5 * MIN, now), b10given = normBars(bars10m, 10 * MIN, now);
    const px = priceCheck(currentPrice, bars1m, now);
    const location = readLocation({ engine26LocationCandidate, engine26ReactionHandoff, price: px.price, bars10m: b10given, now });
    const g = location.zone;
    const card = readSubmicroCard({ engine22WaveStrategy, now, bars10m: b10given });
    if (!g) {
      const record = { schema: NEXT_RECORD_SCHEMA, version: NEXT_VERSION, ok: true, state: "WAIT", reason: "NO_ENGINE26_ZONE", evaluatedAt, health: { ok: true },
        price: px.price, priceFeed: px, location };
      return { record, asV7: toV7Contract({ record, location, now, entry: null }) };
    }
    const visitStartMs = engine4V8?.zoneId && String(engine4V8.zoneId) === String(location.zoneId) ? Date.parse(engine4V8.visitStartedAt ?? "") : NaN;
    const d = decideZone({
      zone: { low: g.low, high: g.high, midline: g.midline }, bars1m: b1, bars5m: b5, bars10m: b10given, now, price: px.price,
      visitStartMs: Number.isFinite(visitStartMs) ? visitStartMs : null, card: card?.read ? card : null,
      liquidity: engine18ZoneRead ? { read: true, data: engine18ZoneRead } : null,
      engine4At: engine4AtFrom(engine4V8, location.zoneId),
      nextZoneAbove: zoneOf(location.nearestAbove) ?? nextZonesFromInventory(zoneInventory, g).above,
      nextZoneBelow: zoneOf(location.nearestBelow) ?? nextZonesFromInventory(zoneInventory, g).below,
      fill: fillOf(openTrades), priceFeedOk: px.ok || px.unchecked === true, config,
    });
    const b10 = b10given.length ? b10given : [];
    const entry = d.go ? entryTiming(d.go, b5, b10, config.entryCandle) : null;
    const record = {
      schema: NEXT_RECORD_SCHEMA, version: NEXT_VERSION, ok: d.ok !== false, shadow: true, neverRoutesOrders: true, evaluatedAt,
      health: { ok: d.ok !== false && px.price !== null, warnings: [...(px.mismatch ? ["PRICE_FEED_MISMATCH"] : []), ...(px.unchecked ? ["PRICE_FEED_UNCHECKED"] : []), ...(px.price === null ? ["NO_AS_OF_PRICE"] : [])] },
      state: d.state, reason: d.reason ?? null, price: px.price, priceFeed: px,
      zone: d.zone ?? { low: g.low, high: g.high, midline: g.midline }, zoneId: location.zoneId, candidateId: location.candidateId,
      engine26Authorized: location.engine26Authorized, priceInZoneOrBand: location.priceInZoneOrBand, approachSide: location.approachSide,
      visit: d.visit ?? null, visitId: engine4V8?.zoneId && String(engine4V8.zoneId) === String(location.zoneId) ? engine4V8.visitId ?? null : null,
      winning: d.winning ?? null, negotiating: d.negotiating === true,
      go: d.go ?? null, entry, lastGo: d.lastGo ?? null, history: d.history ?? [], waiting: d.waiting ?? null, grabChecks: d.grabChecks ?? [],
      alerts: d.alerts ?? null, context: d.context ?? null, engine22Card: card?.read ? { wave: card.wave ?? null, direction: card.direction ?? null, text: card.text ?? null } : { read: false, reason: card?.reasonIfNot ?? null },
      config: d.config ?? null,
    };
    return { record, asV7: toV7Contract({ record, location, now, entry }) };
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
  const entryOk = go && entry?.ok === true && location?.priceInZoneOrBand === true ? "yes" : "no";
  return {
    schema: "engine3.v7.record.v1", engine3Source: "next", nextSchema: NEXT_RECORD_SCHEMA,
    ok: record?.ok === true, error: record?.error ?? null, health: { ok: record?.health?.ok === true },
    evaluatedAt: record?.evaluatedAt ?? null, warnings, priceNotes: warnings.includes("PRICE_FEED_UNCHECKED") ? ["PRICE_FEED_UNCHECKED"] : [],
    direction: dir, grade: go ? "A" : "none", entryOk,
    heldCycles: go && Number.isFinite(now) ? Math.floor((now - go.startMs) / MIN) + 1 : 0,
    reason: go ? `${go.signal} ${go.side} since ${new Date(go.startMs).toISOString()}${entryOk === "yes" ? "" : ` · entry waits: ${entry?.candlesInDirection ?? 0}/${entry?.needed ?? 2} candles`}` : record?.reason ?? "WAIT",
    location: location ? {
      price: record?.price ?? null, priceInZoneOrBand: location.priceInZoneOrBand, zoneId: location.zoneId, candidateId: location.candidateId,
      zone: location.zone, engine26Authorized: location.engine26Authorized, approachSide: location.approachSide,
      priceFeedMismatch: warnings.includes("PRICE_FEED_MISMATCH") ? record?.priceFeed?.mismatch ?? true : null,
    } : { price: null },
    // The call is made under the Engine 26 candidate active now (the new engine is stateless: a different candidate = a new read).
    call: go ? { candidateId: location?.candidateId ?? null, side: go.side, signal: go.signal, atMs: go.startMs } : null,
    visit: { visitId: record?.visitId ?? null, approachSide: location?.approachSide ?? null, startedAtMs: record?.visit?.startMs ?? null },
    go: go ? { active: true, direction: go.side, startedAtMs: go.startMs, priceVsEntryArea: "INSIDE", source: "next" } : { active: false },
  };
}
