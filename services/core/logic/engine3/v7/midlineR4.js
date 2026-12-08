// Engine 3 v7 — R4 (owner midline rules, Dec 3; rules doc §4 / §10, OWNER-LOCKED). Pure, never throws on
// valid bars (the orchestrator catches). Completed bars only (closeTimeMs <= now); no lookahead.
// Every detector works in the LONG view; SHORT runs it on mirrored prices (evidence.js), so both directions
// are symmetric by construction.
//
//   episodeBars       the zone episode for the R4 paths: completed 5m / 10m bars since the later of the session
//                     open, visit start - r4.episodeLookbackMs, and the last completed 10m close outside the zone
//                     + buffer (both sides); never later than the visit start. A visit that started late (cold
//                     start, re-entry after a sweep) still sees the sweep / break that began the story.
//   heldBreakLong     rule 1 (§10.1): a completed 10m close above the midline hold band (the previous 10m close
//                     was not above it), held by the next completed 10m bar (it also closes above the band; a
//                     close back inside the band is not held). It STANDS until a later completed 10m close below
//                     the band (rule 2). `latestPair`: the hold bar is the latest completed 10m bar (fresh).
//   midlineOwnerLong  rule 6: buyers hold the midline from above: price above the midline and, since the last
//                     completed 5m / 10m close below the band, at least N pullbacks into the midline band
//                     (15% of the width) from above, every one closing back above (within the hold band = held).
//                     A standing held 10m break above the midline counts as holding it too.
//   sweepMidlineHoldLong rule 7 (§4): a 5m / 10m bar (after a close inside) sweeps the zone bottom and closes back inside; price then
//                     climbs above the midline band; the FIRST pullback into the midline band that holds from
//                     above; then the 2nd candle (the pullback bar counts as the 1st if it is a trade candle, as
//                     rule 25): qualifies once the candles before the owner's 2nd candle have completed.
//   fibReclaimLong    rule 5: siren SIREN (now or earlier this visit) for a LONG turn; a completed 5m bar dips into
//                     the band and closes back above the zone top. Kept while no completed 5m close below the band
//                     floor and price is not below it.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { sessionOf } from "./zoneState.js";
import { readingAreaEdges } from "./readBand.js";

export const flipBar = (b) => ({ ...b, open: -b.open, high: -b.low, low: -b.high, close: -b.close });
const flipBand = (b) => (b ? { ...b, low: -b.high, high: -b.low, cappedLow: b.cappedHigh === true, cappedHigh: b.cappedLow === true } : b);
export const flipG = (g) => ({ ...g, low: -g.high, high: -g.low, midline: -g.midline,
  // Engine 26 midline zones ON only: mirror its bands too (absent when OFF, so OFF is unchanged).
  ...(g?.readBandMode ? { readBandMode: { ...g.readBandMode, midline: -g.readBandMode.midline, readBand: flipBand(g.readBandMode.readBand), tradeZone: flipBand(g.readBandMode.tradeZone) } } : {}) });
const byClose = (a, b) => a.closeTimeMs - b.closeTimeMs || a.startMs - b.startMs;

export function episodeBars({ g, visit, bars5m = [], bars10m = [], now, config = ENGINE3_V7_CONFIG }) {
  if (!g || !visit?.active || !Number.isFinite(now)) return { startMs: null, e5: [], e10: [] };
  const sess = sessionOf(now, config).startMs;
  const lb = Math.max(Number.isFinite(sess) ? sess : -Infinity, visit.startedAtMs - config.r4.episodeLookbackMs);
  // Engine 26 midline zones ON: outside = beyond the reading area (no §8 buffer); OFF: zone ± buffer (unchanged).
  const ra = readingAreaEdges(g);
  const lo = ra ? ra.low : g.low - g.band, hi = ra ? ra.high : g.high + g.band;
  const out10 = bars10m.filter((b) => b.closeTimeMs <= now && b.startMs >= lb && b.closeTimeMs <= visit.startedAtMs && (b.close < lo || b.close > hi)).at(-1);
  const startMs = Math.min(visit.startedAtMs, Math.max(lb, out10 ? out10.closeTimeMs : -Infinity));
  const keep = (b) => b.startMs >= startMs && b.closeTimeMs <= now;
  return { startMs, e5: bars5m.filter(keep), e10: bars10m.filter(keep) };
}

// Rule 1 (LONG view). `all10` = every completed 10m bar (for the close before the episode's first bar).
export function heldBreakLong({ e10, all10 = [], g, now, config = ENGINE3_V7_CONFIG }) {
  const hb = config.zoneState.midlineHoldBandPts, mid = g.midline;
  const above = (b) => b.close > mid + hb, below = (b) => b.close < mid - hb;
  const prevOf = (b) => all10.filter((x) => x.closeTimeMs <= b.startMs).at(-1) ?? null;
  let found = null;
  for (let i = 0; i < e10.length - 1; i++) {
    const b = e10[i], n = e10[i + 1];
    // Held = the next completed 10m close is ALSO beyond the band (R3 / owner: a close at or within the hold band of
    // the midline is the defenders holding, not a held break).
    if (n.closeTimeMs > now || !above(b) || !above(n)) continue;
    const p = i > 0 ? e10[i - 1] : prevOf(b);
    if (!p || above(p)) continue; // a break crosses: the 10m close before it was not above the band
    found = { i, b, n };
  }
  if (!found) return null;
  const later = e10.slice(found.i + 2).filter((x) => x.closeTimeMs <= now);
  const backAt = later.find(below);
  const holding = backAt ? later.filter((x) => x.closeTimeMs < backAt.closeTimeMs) : later;
  return {
    breakCloseMs: found.b.closeTimeMs, confirmCloseMs: found.n.closeTimeMs, breakClose: found.b.close, holdClose: found.n.close,
    standing: !backAt, endedAtMs: backAt ? backAt.closeTimeMs : null,
    lastHoldCloseMs: holding.length ? holding.at(-1).closeTimeMs : found.n.closeTimeMs,
    latestPair: found.i + 1 === e10.filter((x) => x.closeTimeMs <= now).length - 1,
  };
}

// Rule 6 (LONG view). `opposingBreak` = the mirror held break (SHORT side) in real orientation, if standing.
export function midlineOwnerLong({ e5, e10, g, price, ownBreak = null, opposingBreak = null, config = ENGINE3_V7_CONFIG }) {
  const hb = config.zoneState.midlineHoldBandPts, mid = g.midline;
  if (!Number.isFinite(price) || !(price > mid)) return null;
  if (ownBreak?.standing) return { source: "HELD_10M_BREAK", heldPullbacks: null, sinceMs: ownBreak.confirmCloseMs };
  if (opposingBreak?.standing) return null;
  const all = [...e5.map((b) => ({ ...b, tf: "5m" })), ...e10.map((b) => ({ ...b, tf: "10m" }))].sort(byClose);
  const lost = all.filter((b) => b.close < mid - hb).at(-1);
  const after = all.filter((b) => !lost || b.startMs >= lost.closeTimeMs);
  // A pullback comes back to the band AFTER price got away from it (a high beyond the midline band, closing above
  // the hold band): one per 10m window, so a 10m bar and its 5m half are never counted twice.
  const windows = new Set();
  let awayAtMs = null;
  for (const b of after) {
    if (awayAtMs !== null && b.startMs >= awayAtMs && b.open >= mid && b.low <= mid + g.midlineHalfBand) windows.add(Math.floor(b.startMs / 600000));
    if (awayAtMs === null && b.high > mid + g.midlineHalfBand && b.close > mid + hb) awayAtMs = b.closeTimeMs;
  }
  if (windows.size < config.r4.midlineOwnerMinHeldPullbacks) return null;
  return { source: "HELD_PULLBACKS", heldPullbacks: windows.size, sinceMs: lost ? lost.closeTimeMs : null };
}

// Rule 7 (LONG view). Returns the candidate core (or null) on the first timeframe in priority order that qualifies.
export function sweepMidlineHoldLong({ e5, e10, g, now = null, config = ENGINE3_V7_CONFIG }) {
  const hb = config.zoneState.midlineHoldBandPts, mid = g.midline;
  const all = [...e5, ...e10].sort(byClose);
  // A sweep: the bar before it (same timeframe) closed inside the zone; it wicks below the bottom and closes back inside.
  const sweepsOf = (xs) => xs.filter((b, i) => i > 0 && xs[i - 1].close >= g.low && xs[i - 1].close <= g.high && b.low < g.low && b.close >= g.low && b.close <= g.high);
  const sw = [...sweepsOf(e5), ...sweepsOf(e10)].sort(byClose).at(-1);
  if (!sw) return null;
  const post = all.filter((b) => b.closeTimeMs > sw.closeTimeMs);
  const firstClimb = post.find((b) => b.close > mid + hb);
  if (!firstClimb) return null;
  const lastFail = post.filter((b) => b.closeTimeMs > firstClimb.closeTimeMs && b.close < mid - hb).at(-1);
  const climb = lastFail ? post.find((b) => b.closeTimeMs > lastFail.closeTimeMs && b.close > mid + hb) : firstClimb;
  if (!climb) return null;
  // Price got away from the midline band after the climb; the pullback comes back to it after that.
  const away = post.find((b) => b.closeTimeMs >= climb.closeTimeMs && b.high > mid + g.midlineHalfBand && b.close > mid + hb);
  if (!away) return null;
  const maxAgeMs = config.r4.sweepMidlineHoldMaxAge10mBars * 600000;
  for (const tf of config.r4.sweepMidlineHoldTimeframes) {
    const vt = tf === "10m" ? e10 : e5;
    const after = vt.filter((b) => b.startMs >= away.closeTimeMs);
    const pi = after.findIndex((b) => b.open >= mid && b.low <= mid + g.midlineHalfBand);
    if (pi < 0) continue;
    const pb = after[pi];
    const green = (b) => b.close > b.open;
    const need = Math.max(1, config.r4.sweepMidlineHoldCandles - 1); // candles before the owner's 2nd candle
    const trade = after.slice(pi).filter(green);
    if (trade.length < need) continue;
    const go = trade[need - 1];
    if (Number.isFinite(now) && now - go.closeTimeMs > maxAgeMs) continue; // old setup: no fresh call (Sentinel #549 F1)
    return {
      path: "C", subtype: "SWEEP_MIDLINE_HOLD", tf, level: "MIDLINE", anchor: pb.low,
      facts: [{ family: "EDGE_SWEEP", tf: sw.closeTimeMs - sw.startMs === 600000 ? "10m" : "5m", barCloseMs: sw.closeTimeMs },
        { family: "MIDLINE_PULLBACK_HELD", tf, barCloseMs: pb.closeTimeMs },
        ...(go.closeTimeMs !== pb.closeTimeMs ? [{ family: "TRADE_CANDLE", tf, barCloseMs: go.closeTimeMs }] : [])],
      sweep: { atMs: sw.closeTimeMs, extreme: sw.low }, pullbackLow: pb.low, latestCloseMs: go.closeTimeMs,
    };
  }
  return null;
}

// Rule 5 (LONG view). `band` = { low, high } in LONG-view prices; `sinceMs` = first SIREN seen this visit.
export function fibReclaimLong({ v5, g, band, sinceMs, price, config = ENGINE3_V7_CONFIG }) {
  if (!band || !Number.isFinite(band.low) || !Number.isFinite(band.high)) return null;
  const floor = band.low - config.r4.fibBandFloorTolPts;
  if (!Number.isFinite(price) || price < floor) return null;
  // "Closes BACK above": the bar traded inside the zone (low under the top) and inside the band, then closed above the top.
  const bars = v5.filter((b) => b.closeTimeMs >= sinceMs - 5 * 60000 && b.low <= band.high && b.low < g.high && b.close > g.high);
  const r = bars.at(-1);
  if (!r) return null;
  if (v5.some((b) => b.closeTimeMs > r.closeTimeMs && (b.close < floor || (config.r4.fibReclaimFailOnCloseInside && b.close < g.high)))) return null;
  return { path: "C", subtype: "FIB_BAND_RECLAIM", tf: "5m", level: "TOP", anchor: Math.min(r.low, floor),
    facts: [{ family: "FIB_BAND_RECLAIM", tf: "5m", barCloseMs: r.closeTimeMs }], band: { low: band.low, high: band.high } };
}
