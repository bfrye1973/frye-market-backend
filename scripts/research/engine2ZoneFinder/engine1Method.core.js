// Engine 2 Zone Finder — the owner's encoded Engine 1 method, used READ-ONLY as
// (a) a second baseline proposer and (b) per-zone features.
//
// Engine 1 sources (not modified, imported or re-expressed point-in-time):
// - services/core/logic/esSmzShelvesScanner.js  (Engine 1B, ES acc/dist shelves; imported as-is)
// - services/core/logic/smzEngine.js + smzInstitutionalRubric.js (Engine 1 institutional
//   structures + pockets; SPY-tuned thresholds; imported as-is)
// - Frye-Dashboard src/indicators/smz/smartMoneyEngine.js + checklistEngine.js
//   (the 10-rule "Smart Money Zones" checklist). Re-expressed below because the
//   original lives in the frontend and some checks look at bars after the event
//   (SFP reclaim, 4h exhaustion over all bars). Here every check uses only bars
//   that closed by asOf.

import { computeShelves } from "../../../services/core/logic/esSmzShelvesScanner.js";
import { computeSmartMoneyLevels } from "../../../services/core/logic/smzEngine.js";
import { closedBarsAsOf, mergeProposals } from "./zoneFinder.core.js";

export function aggregateBars(bars, tfSec) {
  const out = [];
  let cur = null;
  for (const b of bars) {
    const t = Math.floor(b.time / tfSec) * tfSec;
    if (!cur || cur.time !== t) {
      if (cur) out.push(cur);
      cur = { time: t, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0, n: 1 };
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume || 0;
      cur.n += 1;
    }
  }
  if (cur) out.push(cur);
  return out;
}

const tick = (x) => Math.round(x * 4) / 4;

// Engine 1B ES shelves + Engine 1 (SPY-tuned) structures/pockets as shadow proposals.
export function engine1Proposals(asOfMs, { bars30m, bars1h, spyTunedLevels = true }) {
  const b30 = closedBarsAsOf(bars30m || [], asOfMs, 1800);
  const b1h = closedBarsAsOf(bars1h || [], asOfMs, 3600);
  const out = [];
  if (b30.length >= 40) {
    for (const s of computeShelves({ bars30m: b30.slice(-800), bars1h: b1h.slice(-400) }) || []) {
      const [hi, lo] = s.priceRange || [];
      if (Number.isFinite(hi) && Number.isFinite(lo) && hi > lo)
        out.push({ kind: "NEG", lo: tick(lo), hi: tick(hi), sources: [`E1B_SHELF_${s.type || "?"}`] });
    }
  }
  if (spyTunedLevels && b1h.length >= 60) {
    const b4h = aggregateBars(b1h, 14400);
    for (const z of computeSmartMoneyLevels(b30.slice(-800), b1h.slice(-500), b4h.slice(-200)) || []) {
      const [hi, lo] = z.priceRange || [];
      if (!(Number.isFinite(hi) && Number.isFinite(lo) && hi > lo)) continue;
      const kind = z.tier === "pocket" ? "NEG" : "PARENT";
      out.push({ kind, lo: tick(lo), hi: tick(hi), sources: [`E1_${String(z.tier || "zone").toUpperCase()}`] });
    }
  }
  return mergeProposals(out).map((z) => ({ ...z, asOf: new Date(asOfMs).toISOString() }));
}

const body = (b) => Math.abs(b.close - b.open);
const rng = (b) => b.high - b.low;
const bodyLo = (b) => Math.min(b.open, b.close);
const bodyHi = (b) => Math.max(b.open, b.close);
const overlaps = (b, z) => b.low <= z.hi && b.high >= z.lo;
const bodyInside = (b, z) => !(bodyHi(b) < z.lo || bodyLo(b) > z.hi);
function smaVol(bars, i, len = 20) {
  let s = 0;
  let n = 0;
  for (let k = Math.max(0, i - len + 1); k <= i; k++) {
    s += bars[k].volume || 0;
    n++;
  }
  return n ? s / n : 0;
}

export const CHECKLIST = [
  { key: "hrHits3", label: "1H wick tests >= 3", weight: 10 },
  { key: "m10Hits7", label: "10m wick tests >= 7", weight: 10 },
  { key: "wickSide", label: "Correct wick direction", weight: 10 },
  { key: "bodiesOutside", label: "Bodies stay outside zone", weight: 10 },
  { key: "effortVsResult", label: "Volume absorption (effort != result)", weight: 15 },
  { key: "sweep", label: "Liquidity sweep present", weight: 10 },
  { key: "thrust", label: "Displacement candle (4H)", weight: 10 },
  { key: "trueGap", label: "True gap magnet on 4H", weight: 10 },
  { key: "confirm4h", label: "4H promotion / confirmation", weight: 10 },
  { key: "notExhausted", label: "Zone not exhausted", weight: 5 },
];

// Point-in-time Engine 1 checklist for any zone (owner or proposed).
// side: zone below the last close = "bull" (accumulation), above = "bear".
export function engine1Checklist(zone, { bars1h, bars10m = null, asOfMs, lookbackDays = 20 }) {
  const from = asOfMs / 1000 - lookbackDays * 86400;
  const h1 = closedBarsAsOf(bars1h, asOfMs, 3600).filter((b) => b.time >= from);
  if (h1.length < 20) return null;
  const last = h1.at(-1).close;
  const side = zone.hi < last ? "bull" : zone.lo > last ? "bear" : last >= zone.mid ? "bull" : "bear";
  const h4 = aggregateBars(h1, 14400).filter((b) => b.time + 14400 <= asOfMs / 1000);
  const m10 = bars10m ? closedBarsAsOf(bars10m, asOfMs, 600).filter((b) => b.time >= from) : null;

  const wickTests = (bars) => bars.filter((b) => overlaps(b, zone) && !bodyInside(b, zone)).length;
  const touch1h = h1.filter((b) => overlaps(b, zone));
  const c = {};
  c.hrHits3 = wickTests(h1) >= 3;
  c.m10Hits7 = m10 && m10.length ? wickTests(m10) >= 7 : null;
  const rightWick = touch1h.filter((b) => (side === "bull" ? bodyLo(b) > zone.lo : bodyHi(b) < zone.hi)).length;
  c.wickSide = touch1h.length > 0 && rightWick / touch1h.length >= 0.5;
  c.bodiesOutside = touch1h.length > 0 && touch1h.filter((b) => bodyInside(b, zone)).length <= Math.ceil(touch1h.length * 0.3);
  c.effortVsResult = h1.some((b, i) => {
    if (!overlaps(b, zone) || rng(b) <= 0) return false;
    const v = smaVol(h1, i);
    const closeSide = side === "bull" ? b.close >= b.low + 0.5 * rng(b) : b.close <= b.low + 0.5 * rng(b);
    return v > 0 && b.volume / v >= 1.2 && body(b) / rng(b) <= 0.35 && closeSide;
  });
  // SFP: takes a 5-bar swing extreme at/near the zone and closes back within 3 bars (all closed by asOf).
  c.sweep = false;
  for (let i = 5; i < h1.length && !c.sweep; i++) {
    const prior = h1.slice(i - 5, i);
    const b = h1[i];
    if (side === "bull") {
      const pl = Math.min(...prior.map((x) => x.low));
      if (b.low < pl && pl <= zone.hi + zone.width && pl >= zone.lo - zone.width)
        for (let j = i; j <= Math.min(i + 3, h1.length - 1); j++) if (h1[j].close >= pl) c.sweep = true;
    } else {
      const ph = Math.max(...prior.map((x) => x.high));
      if (b.high > ph && ph >= zone.lo - zone.width && ph <= zone.hi + zone.width)
        for (let j = i; j <= Math.min(i + 3, h1.length - 1); j++) if (h1[j].close <= ph) c.sweep = true;
    }
  }
  c.thrust = false;
  for (let i = Math.max(1, h4.length - 20); i < h4.length; i++) {
    const w = h4.slice(Math.max(0, i - 19), i + 1);
    const avgR = w.reduce((s, x) => s + rng(x), 0) / w.length;
    const v = smaVol(h4, i);
    const away = side === "bull" ? h4[i].close > zone.hi : h4[i].close < zone.lo;
    if (rng(h4[i]) >= 2 * avgR && v > 0 && h4[i].volume / v >= 1.5 && away) c.thrust = true;
  }
  c.trueGap = false;
  for (let i = 1; i < h4.length; i++) {
    const p = h4[i - 1];
    const b = h4[i];
    const gap = side === "bull" && b.low > p.high ? { lo: p.high, hi: b.low } : side === "bear" && b.high < p.low ? { lo: b.high, hi: p.low } : null;
    if (!gap) continue;
    const filled = h4.slice(i + 1).some((x) => x.low <= gap.lo && x.high >= gap.hi);
    if (!filled) c.trueGap = true;
  }
  c.confirm4h = h4.filter((b) => overlaps(b, zone) && !bodyInside(b, zone)).length >= 2;
  // Exhausted = a completed 4H body closed through the far edge (opened at/inside, closed beyond).
  c.notExhausted = !h4.some((b) => (side === "bull" ? b.open >= zone.lo && b.close < zone.lo : b.open <= zone.hi && b.close > zone.hi));
  let score = 0;
  let possible = 0;
  for (const k of CHECKLIST) {
    if (c[k.key] == null) continue;
    possible += k.weight;
    if (c[k.key]) score += k.weight;
  }
  return { side, checks: c, score, possible, scorePct: possible ? Math.round((100 * score) / possible) : null };
}
