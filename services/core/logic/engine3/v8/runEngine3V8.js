// Engine 3 v8 — one cycle inside the strategy snapshot. Pure apart from the ledger it is handed (the caller reads / writes it).
// Inputs are what the snapshot already has in-process; nothing is inferred from Engine 4:
//   the zone + identity from Engine 26 (candidate / handoff / location v3) — Engine 3 never picks its own zone;
//   completed 5m bars (deep, ~50 h) -> completed 10m candles (the 10m picks the side, the next 5m confirms; the 1h trend line is built from them);
//   the Engine 22 Submicro card (the AI's first read; a killed count or no read = cage block, owner Dec 7);
//   Engine 29's feed for Engine 4 (latest.activeMove + its freshness; another contract than the price feed's = unknown);
//   the contract name from the PRICE FEED (the contract the candles come from) — never from Engine 29;
//   the owner zone inventory (next zone);
//   the last Strategy 1 PAPER trade (after it closes: the midline reaction first, afterClose.js);
//   the GO ledger (kept on disk by the caller) and this GO's fill (when Engine 8 reports one).
// Output: { record } — engine3.v8.record.v1 (decide.js). SHADOW: published for the dashboard / Engine 6 to read; nothing
// uses it for permission until Brian switches it.

import { decideV8 } from "./decide.js";
import { V8_CONFIG } from "./config.js";
import { readLocation } from "../v7/location.js";
import { readSubmicroCard } from "../v7/sourceEngine22.js";
import { readMicroCard } from "./ai/microCard.js";
import { readSecondLane } from "./ai/secondLane.js";
import { build10m } from "../reader/readZone.js";
import { engine26VisitFor } from "../next/runEngine3Next.js";

const MIN = 60000;
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const toStartMs = (b) => { const t = num(b?.time ?? b?.t ?? b?.startMs); return t === null || t <= 0 ? null : t < 1e12 ? t * 1000 : t; };

/** Completed bars of one size in the shared shape, de-duplicated, sorted. */
export function normBars(bars, durMs, now) {
  const m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    const s = toStartMs(b), o = num(b?.open), h = num(b?.high), l = num(b?.low), c = num(b?.close);
    if (s === null || o === null || h === null || l === null || c === null || h < l || s + durMs > now) continue;
    m.set(s, { startMs: s, closeTimeMs: s + durMs, open: o, high: h, low: l, close: c, volume: num(b?.volume ?? b?.v) ?? 0 });
  }
  return [...m.values()].sort((a, b) => a.startMs - b.startMs);
}

/** Owner zones from the inventory (read only): [{ low, high, id }]. */
export function zonesFromInventory(inventory) {
  const raw = (inventory?.negotiatedZones?.length ? inventory.negotiatedZones : inventory?.zones) || [];
  return raw.map((z) => ({ low: num(z.lo ?? z.low), high: num(z.hi ?? z.high), id: z.zoneId ?? z.id ?? null }))
    .filter((z) => z.low !== null && z.high !== null && z.high > z.low);
}

/** Engine 22 for the cage + the AI's first read. killed = the card's own count is cancelled / invalid. */
export function engine22ForV8(card) {
  if (!card || card.read !== true) return { countKilled: null, reason: card?.reasonIfNot ?? "ENGINE22_NOT_READ", submicro: null };
  const cancelled = card.expectation?.state === "CANCELLED";
  return {
    countKilled: cancelled,
    reason: cancelled ? card.expectation?.reason ?? "ENGINE22_COUNT_CANCELLED" : null,
    submicro: { wave: card.wave ?? null, direction: card.direction ?? null, status: card.status ?? null, complete: card.complete ?? null,
      nextLevel: card.nextLevel ?? null, levels: Array.isArray(card.levels) ? card.levels : [], invalidation: card.invalidation ?? null,
      expectedNext: card.expectedNext ?? null, publishedAt: card.publishedAt ?? null, text: card.text ?? null },
  };
}

/**
 * Active Move for the cage from Engine 29's feed for Engine 4 (the feed's own freshness is passed on). When the price feed names
 * the contract and Engine 29's feed names a different one, the reading is about another contract -> unknown (no vote).
 */
export function activeMoveForV8(feed, contract = null) {
  const am = feed?.latest?.activeMove ?? null;
  if (!am) return { value: "UNKNOWN", reason: feed ? "ENGINE29_FEED_HAS_NO_ACTIVE_MOVE" : "ENGINE29_FEED_NOT_READ" };
  const e29 = feed?.latest?.contract ?? feed?.contract ?? null;
  if (contract && e29 && String(e29).toUpperCase() !== String(contract).toUpperCase()) {
    return { value: "UNKNOWN", reason: `ENGINE29_CONTRACT_${String(e29).toUpperCase()}_NOT_PRICE_FEED_${String(contract).toUpperCase()}` };
  }
  return { ...am, feedStatus: feed?.latest?.freshness?.status ?? null };
}

export function runEngine3V8Cycle({
  engine26LocationCandidate = null, engine26ReactionHandoff = null, engine26Location = null,
  bars5m = [], bars10m = [], currentPrice = null, evaluationTimeMs = null,
  engine22WaveStrategy = null, engine29Feed = null, zoneInventory = null, ledger = [], fill = null, lastTrade = null, market = null,
  contract = null, contractSource = null,
} = {}, cfg = V8_CONFIG) {
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  // 10m candles: from the deep completed 5m history (full pairs only); else the 10m bars given.
  const b5 = normBars(bars5m, 5 * MIN, now);
  const b10 = b5.length ? build10m(b5, 5 * MIN) : normBars(bars10m, 10 * MIN, now);
  const price = num(currentPrice) ?? b10.at(-1)?.close ?? null;
  const location = readLocation({ engine26LocationCandidate, engine26ReactionHandoff, price, bars10m: b10, now });
  const g = location?.zone ?? null;
  const zone = g ? { low: g.low, high: g.high, midline: g.midline, id: location.zoneId ?? null } : null;
  const visit = g ? engine26VisitFor(engine26Location, g) : null;
  const card = readSubmicroCard({ engine22WaveStrategy, now, bars10m: b10 });
  // micro: a fact for the AI bot only (owner Dec 22 08:05); decide.js reads countKilled and submicro, never micro or secondLane.
  let micro; try { micro = readMicroCard({ engine22WaveStrategy, now, bars10m: b10 }); } catch { micro = { read: false, reason: "MICRO_CARD_READ_FAILED" }; }
  // secondLane: Engine 22's own 10-minute count, also a fact for the AI bot only (owner Dec 22 12:10).
  let secondLane; try { secondLane = readSecondLane({ engine22WaveStrategy, now }); } catch { secondLane = { submicro: { read: false, reason: "SECOND_LANE_READ_FAILED" }, micro: { read: false, reason: "SECOND_LANE_READ_FAILED" } }; }
  const engine22 = { ...engine22ForV8(card), micro, secondLane };
  const record = decideV8({
    zone,
    zones: zonesFromInventory(zoneInventory),
    bars10m: b10,
    bars5m: b5, // the 5m candle after a 10m close confirms it (owner Dec 21 14:11)
    now,
    // Engine 26's location rule (zone or its approach-side buffer, live price); null -> decideV8 uses the last 10m candle.
    atZone: typeof location?.priceInZoneOrBand === "boolean" ? location.priceInZoneOrBand : null,
    activeMove: activeMoveForV8(engine29Feed, contract),
    engine22,
    fill,
    lastTrade,
    ledger,
    market,
    // The contract comes from the PRICE FEED (the contract the candles are from), never from Engine 29 (Engine 6 Manager, Dec 18).
    identity: { contract: contract ?? null, contractSource: contract ? contractSource ?? "PRICE_FEED" : "PRICE_FEED_DID_NOT_NAME_IT", candidateId: location?.candidateId ?? null,
      zoneId: location?.zoneId ?? null, visitId: visit?.visitId ?? null },
  }, cfg);
  return { record: { ...record, engine26: { authorized: location?.engine26Authorized ?? null, priceInZoneOrBand: location?.priceInZoneOrBand ?? null,
    approachSide: visit?.approachSide ?? null, visitStartMs: visit?.visitStartMs ?? null } } };
}
