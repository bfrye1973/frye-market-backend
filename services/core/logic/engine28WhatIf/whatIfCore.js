// Engine 28 What-If Log — pure core (owner decision Dec 7 2026, 12:00 AZ). SHADOW — not traded.
//
// Strategy 1 keeps trading fixed 3 MES with the live stops/targets. For every Strategy 1 PAPER
// journal trade this module works out, from completed 1m ES bars, what alternative rules would
// have done. Pure functions: no network, no file access, no order, journal or trading authority.
//
// Logic reused from the Backtester research harness (PRs #594 / #656 / #659, not imported so this
// does not depend on them being merged):
//   - stop first when a bar touches the stop and a target; a gap through a stop fills at the open
//   - a bar's extreme moves a stop only from the NEXT bar (no same-bar lookahead)
//   - after P1: stop = max(breakeven, 50% of best open profit), tighten only
//   - scale-in trigger bar: the current stop counts first; whether the new breakeven stop is hit
//     later in the same bar uses the OHLC path (open nearer the low -> O-L-H-C, else O-H-L-C)
// Live management also kept in every variant: halfway-to-P1 breakeven (owner Dec 5, PR #626),
// unless the live off switch ENGINE9_HALFWAY_BREAKEVEN_DISABLED=1 is set.

import { zoneBufferPoints, ZONE_BUFFER_PCT_OF_WIDTH, ZONE_BUFFER_MIN_POINTS } from "../engine3/v7/zoneBuffer.js";

export const WHAT_IF_SCHEMA = "engine28WhatIf.v1";
export const WHAT_IF_LABEL = "SHADOW — not traded";
export const STRATEGY1_ID = "intraday_scalp@10m";
export const ES_TICK = 0.25;
export const MES_DOLLARS_PER_POINT = 5;
export const RISK_BUDGET = 300;
export const MAX_CONTRACTS = 3;
export const ADD_TRIGGER_POINTS = 40;
export const EDGE_PCT = 0.2;
export const ZW_STOP_PCT = 0.15;
export const ZW_STOP_MIN_POINTS = 2;

// Journal trades the Backtester (#659) found with wrong fill prices; flagged and left out of totals.
export const KNOWN_BAD_FILL = Object.freeze([
  "TRD-ES-intraday_scalp_10m-2026-11-30T11-00-57-315Z-2231",
  "TRD-ES-intraday_scalp_10m-2026-12-01T03-01-04-879Z-fc92",
  "TRD-ES-intraday_scalp_10m-2026-12-02T15-26-11-679Z-461a",
  "TRD-ES-intraday_scalp_10m-2026-12-03T06-01-10-126Z-6f94",
]);

export const VARIANTS = Object.freeze([
  { id: "LIVE", label: "Live trade (read from the journal)" },
  { id: "SIZE300_ADD40", label: "$300 sizing (max 3, skip if 0) + add to 3 at +40 before P1", sizing: "risk", zero: "skip", addTrigger: ADD_TRIGGER_POINTS, stop: "live" },
  { id: "SIZE300_ONLY", reportAs: "V1b", label: "$300 sizing (max 3), 1 MES if the stop is over 60 pts, no adds", sizing: "risk", zero: "one", stop: "live" },
  { id: "EDGE20_HALFSTOP", label: "3 MES; entry within 20% of zone width of the near edge -> stop halfway midline to far edge", sizing: "fixed", stop: "edge20" },
  { id: "ZW15_STOP", label: "3 MES; stop 15% of zone width (min 2 pts) beyond the far edge", sizing: "fixed", stop: "zw15" },
  // Owner Dec 8 2026 17:18 AZ (via the Engine 3 Lead; #697 definition). Not the same rule as EDGE20_HALFSTOP.
  { id: "BUFFER_HALFSTOP", label: "3 MES; entry in the approach buffer (outside the zone, approach side, within 20% of its width, min 2 pts) -> stop halfway between the far edge and the midline; other entries keep the live stop", sizing: "fixed", stop: "bufferHalf" },
]);

const r2 = (x) => Number(Number(x).toFixed(2));
const sign = (d) => (d === "SHORT" ? -1 : 1);
const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export function roundOutward(direction, px) {
  // Stop side: SHORT stops round up, LONG stops round down (away from entry).
  return direction === "SHORT"
    ? r2(Math.ceil(px / ES_TICK - 1e-9) * ES_TICK)
    : r2(Math.floor(px / ES_TICK + 1e-9) * ES_TICK);
}

export function roundTowardEntry(direction, px) {
  return direction === "SHORT"
    ? r2(Math.ceil(px / ES_TICK - 1e-9) * ES_TICK)
    : r2(Math.floor(px / ES_TICK + 1e-9) * ES_TICK);
}

/** Contracts at entry. 0 = skip. */
export function contractsFor(variant, stopPoints) {
  if (variant.sizing !== "risk") return MAX_CONTRACTS;
  if (!(stopPoints > 0)) return 0;
  const n = Math.min(MAX_CONTRACTS, Math.floor(RISK_BUDGET / (stopPoints * MES_DOLLARS_PER_POINT) + 1e-9));
  if (n > 0) return n;
  return variant.zero === "one" ? 1 : 0;
}

// ---------------- zones ----------------

export function parseNegZones(text) {
  const seen = new Set();
  const out = [];
  const re = /NEG\s+([0-9]+(?:\.[0-9]+)?)\s*-\s*([0-9]+(?:\.[0-9]+)?)/g;
  let m;
  while ((m = re.exec(String(text || ""))) !== null) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    if (!(hi > lo)) continue;
    const k = `${lo}-${hi}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ lo, hi, mid: (lo + hi) / 2 });
  }
  return out.sort((a, b) => a.lo - b.lo);
}

/** Live Strategy 1 stop rule (owner Nov 28): 0.25% beyond the far edge, rounded outward. */
export function liveZoneStop(direction, zone) {
  return direction === "SHORT" ? roundOutward("SHORT", zone.hi * 1.0025) : roundOutward("LONG", zone.lo * 0.9975);
}

function zoneFrom(obj) {
  if (!obj || typeof obj !== "object") return null;
  const lo = num(obj.lo ?? obj.low ?? obj.zoneLow ?? obj.bottom);
  const hi = num(obj.hi ?? obj.high ?? obj.zoneHigh ?? obj.top);
  if (lo === null || hi === null || !(hi > lo)) return null;
  return { lo, hi, mid: (lo + hi) / 2 };
}

/**
 * Entry and target zone of a trade. Order:
 *   1. zones carried on the journal openingPlan (entryZone / targetZone), if present;
 *   2. the owner zones file: the zone whose live 0.25% stop equals the trade's official stop and
 *      that sits next to the entry (inside, or within 15% of its width on the approach side; BUFFER_HALFSTOP: the
 *      shared 20% buffer, min 2 pts);
 *      target zone = the zone whose midline rounds to P2, else the next zone beyond.
 * Returns { entryZone, targetZone, source } or { entryZone: null, reason }.
 */
export function resolveZones({ direction, entryPrice, officialStop, p2, openingPlan, ownerZones, nearBand = "LEGACY_15" }) {
  const planEntry = zoneFrom(openingPlan?.entryZone);
  if (planEntry) {
    return { entryZone: planEntry, targetZone: zoneFrom(openingPlan?.targetZone), source: "JOURNAL_OPENING_PLAN" };
  }
  const zones = Array.isArray(ownerZones) ? ownerZones : [];
  if (!zones.length) return { entryZone: null, targetZone: null, source: null, reason: "NO_OWNER_ZONES" };
  // Near = inside, or within 15% of the width + 1 pt (original matching, used by EDGE20 / ZW15). nearBand "BUFFER20"
  // (BUFFER_HALFSTOP only, Sentinel #705): the shared §8 buffer (20%, min 2 pts) + 1 pt, so a full-buffer entry finds its zone.
  const near = (z) => {
    const band = nearBand === "BUFFER20" ? zoneBufferPoints(z.hi - z.lo, ZONE_BUFFER_PCT_OF_WIDTH, ZONE_BUFFER_MIN_POINTS) ?? 0 : 0.15 * (z.hi - z.lo);
    return entryPrice >= z.lo - band - 1 && entryPrice <= z.hi + band + 1;
  };
  const entryZone = zones.find((z) => officialStop !== null && Math.abs(liveZoneStop(direction, z) - officialStop) <= 0.5 && near(z)) || null;
  if (!entryZone) return { entryZone: null, targetZone: null, source: null, reason: "ENTRY_ZONE_NOT_FOUND_IN_OWNER_ZONES" };
  const beyond = direction === "LONG"
    ? zones.filter((z) => z.lo > entryZone.hi).sort((a, b) => a.lo - b.lo)
    : zones.filter((z) => z.hi < entryZone.lo).sort((a, b) => b.hi - a.hi);
  const byP2 = p2 === null ? null : beyond.find((z) => Math.abs(roundTowardEntry(direction, z.mid) - p2) <= 0.5);
  return { entryZone, targetZone: byP2 || beyond[0] || null, source: "OWNER_ZONES_FILE_STOP_MATCH" };
}

/** EDGE20_HALFSTOP stop. Returns { stop, rule } (rule says which branch applied). */
export function edge20Stop({ direction, entryPrice, liveStop, zone }) {
  const w = zone.hi - zone.lo;
  const nearEdge = direction === "SHORT" ? zone.lo : zone.hi;
  const farEdge = direction === "SHORT" ? zone.hi : zone.lo;
  if (Math.abs(entryPrice - nearEdge) <= EDGE_PCT * w + 1e-9) {
    const stop = roundOutward(direction, (zone.mid + farEdge) / 2);
    const valid = direction === "SHORT" ? stop > entryPrice : stop < entryPrice;
    if (valid) return { stop, rule: "EDGE_ENTRY_HALF_STOP" };
  }
  return { stop: liveStop, rule: "LIVE_STOP" };
}

/**
 * Where an entry sits against its zone (owner §8 buffer, the one shared value in engine3/v7/zoneBuffer.js):
 *   INSIDE  between the lines (inclusive)
 *   BUFFER  outside, on the approach side (LONG above the top, SHORT below the bottom), within the buffer
 *   OUTSIDE anything else (beyond the buffer, or on the far side)
 */
export function bufferEntryLocation({ direction, entryPrice, zone }) {
  const buffer = zoneBufferPoints(zone.hi - zone.lo, ZONE_BUFFER_PCT_OF_WIDTH, ZONE_BUFFER_MIN_POINTS);
  if (entryPrice >= zone.lo && entryPrice <= zone.hi) return { where: "INSIDE", distance: 0, buffer };
  const distance = r2(direction === "SHORT" ? zone.lo - entryPrice : entryPrice - zone.hi);
  return { where: distance > 0 && buffer !== null && distance <= buffer + 1e-9 ? "BUFFER" : "OUTSIDE", distance, buffer };
}

/**
 * BUFFER_HALFSTOP stop (owner Dec 8; #697 S1): only for an entry in the approach buffer, stop = halfway between the
 * far edge and the midline (LONG: zone bottom..midline, SHORT: zone top..midline), rounded outward. Every other
 * entry keeps the live stop. Returns { stop, rule, where }.
 */
export function bufferHalfStop({ direction, entryPrice, liveStop, zone }) {
  const loc = bufferEntryLocation({ direction, entryPrice, zone });
  if (loc.where === "BUFFER") {
    const farEdge = direction === "SHORT" ? zone.hi : zone.lo;
    const stop = roundOutward(direction, (farEdge + zone.mid) / 2);
    const valid = direction === "SHORT" ? stop > entryPrice : stop < entryPrice;
    if (valid) return { stop, rule: "BUFFER_ENTRY_HALF_STOP", where: loc.where };
  }
  return { stop: liveStop, rule: "LIVE_STOP", where: loc.where };
}

/** ZW15_STOP stop: 15% of zone width (min 2 pts) beyond the far edge, rounded outward. */
export function zw15Stop({ direction, zone }) {
  const d = Math.max(ZW_STOP_PCT * (zone.hi - zone.lo), ZW_STOP_MIN_POINTS);
  return direction === "SHORT" ? roundOutward("SHORT", zone.hi + d) : roundOutward("LONG", zone.lo - d);
}

// ---------------- bar simulation ----------------

const fav = (d, entry, bar) => (d === "SHORT" ? entry - bar.low : bar.high - entry);
const tighter = (d, a, b) => (d === "SHORT" ? Math.min(a, b) : Math.max(a, b));
const stopTouched = (d, stop, bar) => (d === "SHORT" ? bar.high >= stop : bar.low <= stop);
const stopFill = (d, stop, bar) => (d === "SHORT" ? (bar.open > stop ? bar.open : stop) : (bar.open < stop ? bar.open : stop));
const touched = (d, px, bar) => (d === "SHORT" ? bar.low <= px : bar.high >= px);

export function lockStop(d, entry, best) {
  const lock = Math.max(0, best * 0.5);
  return d === "SHORT"
    ? r2(Math.ceil((entry - lock) / ES_TICK - 1e-9) * ES_TICK)
    : r2(Math.floor((entry + lock) / ES_TICK + 1e-9) * ES_TICK);
}

/** After a scale-in trigger inside its bar, does price come back to the breakeven stop? */
export function sameBarStopAfterTrigger(d, stop, bar) {
  const lowFirst = bar.open - bar.low <= bar.high - bar.open; // O-L-H-C
  if (d === "LONG") return lowFirst ? bar.close <= stop : bar.low <= stop;
  return lowFirst ? bar.high >= stop : bar.close >= stop;
}

/**
 * Simulate one variant on completed bars at/after entry (ascending).
 * targets = [P1, P2, P2] (C1 -> P1, C2/C3 -> P2).
 */
export function simulate({ direction, entryPrice, stopPrice, targets, bars, startContracts, addTrigger = null, halfwayBreakeven = true }) {
  const d = direction;
  const s = sign(d);
  const legs = [];
  const addLeg = (i, fill, time) => legs.push({ id: `C${i + 1}`, target: targets[Math.min(i, targets.length - 1)], fill, fillTime: time, open: true, exit: null });
  for (let i = 0; i < startContracts; i += 1) addLeg(i, entryPrice, bars[0]?.time ?? null);
  const events = [];
  const p1 = targets[0];
  const p1Dist = s * (p1 - entryPrice);
  let stop = stopPrice;
  let stopReason = "PROTECTIVE_STOP";
  let best = 0;
  let p1Reached = false;
  let beArmed = false;
  let triggered = false;
  let scaledIn = 0;
  let addPrice = null;
  let prev = null;
  let lastBar = null;
  const exitLeg = (c, px, time, reason) => {
    c.open = false;
    c.exit = { time, price: px, reason, points: r2(s * (px - c.fill)) };
    events.push({ time, kind: "EXIT", contract: c.id, price: px, reason });
  };
  for (const bar of bars) {
    if (!legs.some((c) => c.open)) break;
    lastBar = bar;
    if (prev) {
      best = Math.max(best, fav(d, entryPrice, prev));
      if (p1Reached) {
        const floor = tighter(d, lockStop(d, entryPrice, best), entryPrice);
        if (tighter(d, stop, floor) !== stop) {
          stop = floor;
          stopReason = floor === entryPrice ? "BREAKEVEN_STOP" : "PROFIT_LOCK_50";
          events.push({ time: bar.time, kind: "STOP_MOVED", to: floor, reason: stopReason });
        }
      } else if (halfwayBreakeven && !beArmed && p1Dist > 0 && best >= p1Dist * 0.5) {
        beArmed = true;
        if (tighter(d, stop, entryPrice) !== stop) {
          stop = entryPrice;
          stopReason = "BREAKEVEN_STOP";
          events.push({ time: bar.time, kind: "STOP_MOVED", to: entryPrice, reason: "HALFWAY_TO_P1_BREAKEVEN" });
        }
      }
    }
    prev = bar;
    // 1) current stop first
    if (stopTouched(d, stop, bar)) {
      const px = stopFill(d, stop, bar);
      for (const c of legs) if (c.open) exitLeg(c, px, bar.time, stopReason);
      break;
    }
    // 2) scale-in trigger, before P1 only (if P1 is no further than the trigger, P1 comes first)
    if (addTrigger != null && !triggered && !p1Reached && p1Dist > addTrigger) {
      const trigPx = r2(entryPrice + s * addTrigger);
      if (touched(d, trigPx, bar)) {
        triggered = true;
        const fill = s * (bar.open - trigPx) > 0 ? bar.open : trigPx; // gap past the trigger fills at the open
        stop = tighter(d, stop, entryPrice);
        stopReason = "BREAKEVEN_STOP";
        const have = legs.length;
        for (let i = have; i < MAX_CONTRACTS; i += 1) addLeg(i, fill, bar.time);
        scaledIn = MAX_CONTRACTS - have;
        addPrice = scaledIn ? fill : null;
        events.push({ time: bar.time, kind: "SCALE_IN", price: fill, added: scaledIn, stopTo: stop });
        if (sameBarStopAfterTrigger(d, stop, bar)) {
          for (const c of legs) if (c.open) exitLeg(c, stop, bar.time, "BREAKEVEN_STOP_SAME_BAR");
          break;
        }
      }
    }
    // 3) targets
    for (const c of legs) if (c.open && touched(d, c.target, bar)) exitLeg(c, c.target, bar.time, c.id === "C1" ? "TARGET_P1" : "TARGET_P2");
    if (!p1Reached && touched(d, p1, bar)) {
      p1Reached = true;
      events.push({ time: bar.time, kind: "P1_REACHED", price: p1 });
    }
  }
  let open = false;
  if (legs.some((c) => c.open)) {
    open = true;
    const px = lastBar ? lastBar.close : entryPrice;
    for (const c of legs) if (c.open) c.exit = { time: lastBar?.time ?? null, price: px, reason: "OPEN_MARK_TO_LAST_CLOSE", points: r2(s * (px - c.fill)) };
  }
  const totalPoints = r2(legs.reduce((a, c) => a + c.exit.points, 0));
  return {
    status: open ? "OPEN" : "CLOSED",
    startContracts,
    finalContracts: legs.length,
    scaledIn,
    addPrice,
    stopPrice,
    stopPoints: r2(Math.abs(entryPrice - stopPrice)),
    riskAtEntryDollars: r2(startContracts * Math.abs(entryPrice - stopPrice) * MES_DOLLARS_PER_POINT),
    p1Reached,
    halfwayBreakevenArmed: beArmed,
    contracts: legs.map((c) => ({ id: c.id, target: c.target, fill: c.fill, ...c.exit })),
    totalPoints,
    dollars: r2(totalPoints * MES_DOLLARS_PER_POINT),
    events: events.slice(0, 40),
    lastBarTime: lastBar?.time ?? null,
  };
}

// ---------------- trade -> record ----------------

/** Plan facts from a journal trade. Returns { ok, plan } or { ok: false, reason }. */
export function planFromJournalTrade(trade) {
  const direction = String(trade?.direction || trade?.identity?.direction || "").toUpperCase();
  const entryPrice = num(trade?.entry?.price);
  const entryMs = Date.parse(trade?.entry?.time);
  const op = trade?.openingPlan || {};
  const officialStop = num(op.officialStopPrice);
  const blocks = Array.isArray(op?.threeBlockManagement?.blocks) ? op.threeBlockManagement.blocks : [];
  const tgt = (i) => num(blocks[i]?.targetPrice) ?? num(op?.officialTargets?.[i]?.price ?? op?.officialTargets?.[i]?.targetPrice);
  const p1 = tgt(0);
  const p2 = tgt(1) ?? tgt(2);
  if (direction !== "LONG" && direction !== "SHORT") return { ok: false, reason: "NO_DIRECTION" };
  if (entryPrice === null || !Number.isFinite(entryMs)) return { ok: false, reason: "NO_ENTRY" };
  if (officialStop === null) return { ok: false, reason: "NO_OFFICIAL_STOP" };
  if (p1 === null || p2 === null) return { ok: false, reason: "NO_P1_P2" };
  const s = sign(direction);
  if (!(s * (entryPrice - officialStop) > 0)) return { ok: false, reason: "STOP_ON_WRONG_SIDE" };
  if (!(s * (p1 - entryPrice) > 0) || !(s * (p2 - entryPrice) > 0)) return { ok: false, reason: "TARGET_ON_WRONG_SIDE" };
  // Bars that START at or after the fill (the fill's own minute is partly before entry).
  return { ok: true, plan: { direction, entryPrice, entryMs, entrySec: Math.ceil(entryMs / 1000), officialStop, p1, p2, openingPlan: op } };
}

/** LIVE: what actually happened, read from the journal (no recompute). */
export function liveFromJournalTrade(trade) {
  const status = String(trade?.status || "").toUpperCase() || null;
  const realizedPoints = num(trade?.summary?.realizedPoints);
  let dollars = num(trade?.summary?.realizedPnL);
  let dollarsSource = "journal summary.realizedPnL (gross)";
  if (dollars === null && realizedPoints !== null) {
    dollars = r2(realizedPoints * (num(trade?.riskBasis?.dollarsPerPoint) || MES_DOLLARS_PER_POINT));
    dollarsSource = "journal summary.realizedPoints x MES $/pt";
  }
  const exits = (Array.isArray(trade?.events) ? trade.events : [])
    .filter((e) => num(e?.eventRealizedPoints) !== null)
    .map((e) => ({ time: e.eventTime || e.time || e.timestamp || null, type: e.eventType || null, price: num(e.exitPrice ?? e.price), points: num(e.eventRealizedPoints), dollars: num(e.eventRealizedPnL), reason: e.exitReason || e.reason || null }))
    .slice(0, 10);
  return {
    status: status === "CLOSED" ? "CLOSED" : "OPEN",
    journalStatus: status,
    result: trade?.result ?? null,
    contracts: num(trade?.entry?.qty),
    realizedPoints,
    dollars,
    dollarsSource,
    exits,
  };
}

function variantStop(variant, plan, zones, bufferZones = zones) {
  if (variant.stop === "live") return { stop: plan.officialStop, rule: "LIVE_STOP" };
  if (variant.stop === "bufferHalf") {
    if (!bufferZones?.entryZone) return { unavailable: bufferZones?.reason || "ENTRY_ZONE_UNKNOWN" };
    return bufferHalfStop({ direction: plan.direction, entryPrice: plan.entryPrice, liveStop: plan.officialStop, zone: bufferZones.entryZone });
  }
  if (!zones.entryZone) return { unavailable: zones.reason || "ENTRY_ZONE_UNKNOWN" };
  if (variant.stop === "edge20") return edge20Stop({ direction: plan.direction, entryPrice: plan.entryPrice, liveStop: plan.officialStop, zone: zones.entryZone });
  if (variant.stop === "zw15") return { stop: zw15Stop({ direction: plan.direction, zone: zones.entryZone }), rule: "ZW15" };
  return { unavailable: "UNKNOWN_STOP_RULE" };
}

/**
 * Bars check: the first bar must start within 10 min of the fill, and any gap > 70 min must be the
 * daily/weekend close. Otherwise the outcome is UNKNOWN (never guessed).
 */
export function barCoverage(bars, entrySec) {
  if (!bars.length) return { ok: false, reason: "NO_1M_BARS_AFTER_ENTRY" };
  if (bars[0].time - entrySec > 600) return { ok: false, reason: "FIRST_1M_BAR_TOO_LATE" };
  for (let i = 1; i < bars.length; i += 1) {
    const gap = bars[i].time - bars[i - 1].time;
    if (gap <= 70 * 60) continue;
    if (marketClosedGap(bars[i - 1].time, bars[i].time)) continue;
    return { ok: false, reason: "1M_BAR_GAP", gapFrom: bars[i - 1].time, gapTo: bars[i].time };
  }
  return { ok: true };
}

/** True when [a, b] is the CME daily break (<= 75 min) or the weekend close (Fri -> Sun evening). */
export function marketClosedGap(aSec, bSec) {
  const gap = bSec - aSec;
  if (gap <= 75 * 60) return true;
  const a = new Date(aSec * 1000);
  const b = new Date(bSec * 1000);
  const weekend = (a.getUTCDay() === 5 || a.getUTCDay() === 6) && (b.getUTCDay() === 0 || b.getUTCDay() === 1) && gap <= 3 * 86400;
  return weekend;
}

/**
 * Bars for one trade from ONE contract. Bars may carry `contract`. If the window after entry holds more
 * than one known contract, the entry contract is the one whose bar nearest the fill opens closest to the
 * fill price; only its bars are used. `rolledAt` = time after which only the other contract printed
 * (> 15 min), so an open variant there cannot be finished on the entry contract.
 */
export function contractBars(bars, plan) {
  const after = (bars || []).filter((b) => b.time >= plan.entrySec).sort((a, b) => a.time - b.time);
  const known = [...new Set(after.map((b) => b.contract).filter(Boolean))];
  const dedupe = (list) => { const m = new Map(); for (const b of list) if (!m.has(b.time) || (b.contract && !m.get(b.time).contract)) m.set(b.time, b); return [...m.values()].sort((a, b) => a.time - b.time); };
  if (known.length <= 1) return { bars: dedupe(after), contract: known[0] || null, rule: known.length ? "SINGLE_CONTRACT" : "CONTRACT_NOT_TAGGED", rolledAt: null };
  let best = null;
  for (const c of known) {
    const first = after.find((b) => b.contract === c && b.time <= plan.entrySec + 600);
    if (!first) continue;
    const d = Math.abs(first.open - plan.entryPrice);
    if (!best || d < best.d) best = { c, d };
  }
  if (!best) return { bars: [], contract: null, rule: "ENTRY_CONTRACT_UNKNOWN", rolledAt: null };
  const own = after.filter((b) => b.contract === best.c);
  const lastOwn = own.length ? own[own.length - 1].time : null;
  const lastAny = after[after.length - 1].time;
  const rolledAt = lastOwn != null && lastAny - lastOwn > 15 * 60 ? lastOwn : null;
  return { bars: dedupe(own), contract: best.c, rule: "ENTRY_CONTRACT_BY_FILL_PRICE", rolledAt };
}

/**
 * One What-If record for one journal trade.
 * @param {object} p.trade journal trade
 * @param {Array} p.bars completed 1m bars, ascending (any range; filtered here)
 * @param {Array} p.ownerZones parsed owner zones (read-only)
 * @param {object} [p.frozenZones] zones resolved on an earlier run (kept so later zone edits do not rewrite history)
 */
export function buildWhatIfRecord({ trade, bars, ownerZones, frozenZones = null, frozenBufferZones = null, onlyVariants = null, halfwayBreakeven = true, nowIso = new Date().toISOString() }) {
  const base = { label: WHAT_IF_LABEL, schema: WHAT_IF_SCHEMA, tradeId: trade?.tradeId ?? null, computedAt: nowIso };
  base.knownBadFill = KNOWN_BAD_FILL.includes(base.tradeId);
  base.live = liveFromJournalTrade(trade);
  const pf = planFromJournalTrade(trade);
  if (!pf.ok) return { ...base, status: "UNKNOWN", reason: pf.reason, variants: {} };
  const plan = pf.plan;
  const zones = frozenZones?.entryZone
    ? frozenZones
    : resolveZones({ direction: plan.direction, entryPrice: plan.entryPrice, officialStop: plan.officialStop, p2: plan.p2, openingPlan: plan.openingPlan, ownerZones });
  // BUFFER_HALFSTOP alone may use the wider 20% match when the original match finds no zone (frozen once found).
  const bufferZones = zones.entryZone ? zones
    : frozenBufferZones?.entryZone ? frozenBufferZones
      : resolveZones({ direction: plan.direction, entryPrice: plan.entryPrice, officialStop: plan.officialStop, p2: plan.p2, openingPlan: plan.openingPlan, ownerZones, nearBand: "BUFFER20" });
  if (!zones.entryZone && bufferZones.entryZone) base.zonesBufferHalfstop = { entryZone: bufferZones.entryZone, targetZone: bufferZones.targetZone || null, source: `${bufferZones.source}_BUFFER20` };
  Object.assign(base, {
    direction: plan.direction,
    entryTime: new Date(plan.entryMs).toISOString(),
    entryPrice: plan.entryPrice,
    liveStop: plan.officialStop,
    p1: plan.p1,
    p2: plan.p2,
    zones: { entryZone: zones.entryZone || null, targetZone: zones.targetZone || null, source: zones.source || null, reason: zones.entryZone ? null : zones.reason || null },
    management: { halfwayBreakeven, profitLockAfterP1: "max(breakeven, 50% of best), tighten only", stopFirstSameBar: true, firstBar: "first 1m bar starting at/after the fill" },
  });
  // One contract per trade (never mix contracts across a roll).
  const pick = contractBars(bars, plan);
  const after = pick.bars;
  base.bars = { count: after.length, first: after[0]?.time ?? null, last: after[after.length - 1]?.time ?? null, contract: pick.contract, contractRule: pick.rule, coverage: "OK" };
  const variants = {};
  for (const v of VARIANTS) {
    if (v.id === "LIVE") continue;
    if (Array.isArray(onlyVariants) && !onlyVariants.includes(v.id)) continue;
    const head = { id: v.id, reportAs: v.reportAs || null, label: v.label, shadow: WHAT_IF_LABEL };
    const st = variantStop(v, plan, zones, bufferZones);
    if (st.unavailable) { variants[v.id] = { ...head, status: "UNAVAILABLE", reason: st.unavailable }; continue; }
    const stopPoints = r2(Math.abs(plan.entryPrice - st.stop));
    const n = contractsFor(v, stopPoints);
    if (n === 0) { variants[v.id] = { ...head, status: "SKIPPED", reason: "SIZE_0_AT_300_RISK", stopPrice: st.stop, stopPoints, startContracts: 0, dollars: 0, totalPoints: 0 }; continue; }
    const sim = simulate({ direction: plan.direction, entryPrice: plan.entryPrice, stopPrice: st.stop, targets: [plan.p1, plan.p2, plan.p2], bars: after, startContracts: n, addTrigger: v.addTrigger ?? null, halfwayBreakeven });
    // Bar gaps matter only from the entry to this variant's simulated exit (a later halt is irrelevant).
    const used = sim.lastBarTime == null ? [] : after.filter((b) => b.time <= sim.lastBarTime);
    const cov = barCoverage(used, plan.entrySec);
    if (!cov.ok) {
      variants[v.id] = { ...head, status: "UNKNOWN", reason: cov.reason, stopPrice: st.stop, stopPoints, startContracts: n };
      if (base.bars.coverage === "OK") base.bars.coverage = cov.reason;
      continue;
    }
    if (sim.status === "OPEN" && pick.rolledAt != null) {
      // Entry contract stopped printing (roll) while this variant was still open: cannot continue on it.
      variants[v.id] = { ...head, status: "UNAVAILABLE_CONTRACT_ROLL", reason: `entry contract ${pick.contract} has no bars after the roll; other contract continues`, stopPrice: st.stop, stopPoints, startContracts: n, markedAtLastEntryContractBar: { totalPoints: sim.totalPoints, dollars: sim.dollars, time: sim.lastBarTime } };
      continue;
    }
    variants[v.id] = { ...head, stopRule: st.rule, ...(st.where ? { entryWhere: st.where } : {}), ...sim };
  }
  const settled = Object.values(variants).every((x) => !["OPEN", "UNKNOWN", "UNAVAILABLE_CONTRACT_ROLL"].includes(x.status));
  return { ...base, status: "OK", final: base.live.status === "CLOSED" && settled, variants };
}

// ---------------- totals ----------------

/** Running totals per variant over trades whose LIVE trade is closed (known bad fills left out). Variants still open are reported apart. */
export function summarize(records) {
  const rows = records.filter((r) => r && r.status === "OK" && r.live?.status === "CLOSED" && !r.knownBadFill);
  const out = {};
  for (const v of VARIANTS) {
    const taken = [];
    let skipped = 0, scaledIn = 0, reducedSize = 0, stillOpen = 0, unknown = 0, openMark = 0, bufferEntries = 0;
    for (const r of rows) {
      if (v.id === "LIVE") {
        if (r.live.dollars !== null) taken.push(r.live.dollars); else unknown += 1;
        continue;
      }
      const x = r.variants?.[v.id];
      if (!x || x.status === "UNAVAILABLE" || x.status === "UNKNOWN") { unknown += 1; continue; }
      if (x.status === "SKIPPED") { skipped += 1; continue; }
      if (x.status === "UNAVAILABLE_CONTRACT_ROLL") { unknown += 1; continue; }
      if (x.status === "OPEN") { stillOpen += 1; openMark += x.dollars || 0; continue; } // reported apart, not in net $ / win rate
      if (x.stopRule === "BUFFER_ENTRY_HALF_STOP") bufferEntries += 1;
      if (x.scaledIn > 0) scaledIn += 1;
      if (x.startContracts < MAX_CONTRACTS) reducedSize += 1;
      taken.push(x.dollars);
    }
    const wins = taken.filter((d) => d > 0).length;
    out[v.id] = {
      id: v.id,
      reportAs: v.reportAs || null,
      label: v.label,
      trades: rows.length,
      taken: taken.length,
      netDollars: r2(taken.reduce((a, d) => a + d, 0)),
      wins,
      winRatePct: taken.length ? r2((wins / taken.length) * 100) : null,
      largestLoss: taken.length ? r2(Math.min(0, ...taken)) : null,
      skipped,
      scaledIn,
      reducedSize,
      open: { count: stillOpen, markDollarsAtLastClose: r2(openMark), note: "still open after the live trade closed; not in net $ or win rate" },
      unknownOrUnavailable: unknown,
      ...(v.stop === "bufferHalf" ? { bufferEntries, bufferEntriesNote: "closed trades that entered in the approach buffer (the only ones whose stop differs from LIVE); owner re-test at 20-30" } : {}),
    };
  }
  return out;
}
