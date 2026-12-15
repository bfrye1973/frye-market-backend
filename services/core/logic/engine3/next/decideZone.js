// NEW Engine 3 ("next") — decides LONG / SHORT / WAIT at Brian's zone from the owner's rules only.
// Core rule (owner Dec 10 18:31): above the midline longs are winning, below the midline shorts are winning; chop = NEUTRAL.
// Arriving on the EMA10 (owner 18:54–19:06): while 10m closes hold the EMA10, GO at the midline if the gap to the EMA10 is big.
// Rulebook docs/engines/ENGINE3.md §0c (owner talk-through Dec 10 2026). Built beside v7, in shadow; never routes orders.
//
// How it works (one way, everywhere):
//   * Completed candles only. Decisions are made at each completed 5m close, never every minute (owner 14:44).
//   * Stateless: the visit, zone memory, frozen ATR, last decision and the GO are rebuilt from the candles at every call,
//     by replaying every 5m close of the visit in time order. A restart can never keep an old GO alive.
//   * Windows count candles, not clock time, so after the daily halt or a weekend the candles before the close still count.
//   * Engine 22 = alert only. Engine 18 = context. Neither starts, blocks or ends a GO.
// Pure; throws only on programming errors (the caller catches).

import { NEXT_CONFIG, NEXT_VERSION } from "./nextConfig.js";
import { completed, build10m, zoneOf } from "../reader/readZone.js";
import { zoneBufferPoints } from "../v7/zoneBuffer.js";

const MIN = 60000;
const FIVE = 5 * MIN, TEN = 10 * MIN;
const ON = new Set(["yes", "true", "on", "1"]);
/** Env switch (default OFF): ENGINE3_NEXT_ENABLED = yes. Shadow only: never changes v7, Engine 6 or orders. */
export const engine3NextEnabled = (env = process.env) => ON.has(String(env?.ENGINE3_NEXT_ENABLED ?? "").trim().toLowerCase());

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const SIDES = ["LONG", "SHORT"];
const OPP = { LONG: "SHORT", SHORT: "LONG" };

/** Build 5m bars from 1m (full buckets only). */
export function build5m(b1) {
  const g = new Map();
  for (const b of b1) {
    const k = Math.floor(b.startMs / FIVE) * FIVE;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(b);
  }
  return [...g.entries()].filter(([, x]) => x.length === 5).map(([k, x]) => ({
    startMs: k, closeTimeMs: k + FIVE, open: x[0].open, high: Math.max(...x.map((y) => y.high)), low: Math.min(...x.map((y) => y.low)),
    close: x.at(-1).close, volume: x.reduce((s, y) => s + y.volume, 0),
  })).sort((a, b) => a.startMs - b.startMs);
}

// Side helpers: "beyond" = past the midline hold band on the side; "held" = on the side or within the hold band.
const beyond = (D, c, z, cfg) => (D === "LONG" ? c > z.midline + cfg.holdBandPts : c < z.midline - cfg.holdBandPts);
const held = (D, c, z, cfg) => (D === "LONG" ? c >= z.midline - cfg.holdBandPts : c <= z.midline + cfg.holdBandPts);
const inZone = (c, z) => c >= z.low && c <= z.high;
/** The first candle that closes after `ms` (candles, not clock: a halt or weekend in between is skipped). */
const nextAfter = (bars, ms) => bars.find((x) => x.closeTimeMs > ms) ?? null;

/**
 * The visit (audit #5 / #7 / N7). Touching = the 10m candle reaches the drawn zone or its buffer on the APPROACH side only
 * (§8: no buffer on the far side; unknown side = the drawn zone only). Engine 26's visit start and approach side are used
 * when given (one source); otherwise the last run of touching candles and the side of the last 10m close outside the zone
 * and both buffers (Engine 26's rule). Returns { startMs, approachSide, away } or { startMs: null }.
 */
export function visitOf(b10, z, { approachSide = null, visitStartMs = null } = {}) {
  const sideFromCloses = (before) => {
    let side = null;
    for (const b of before) { if (b.close > z.high + z.buffer) side = "ABOVE"; else if (b.close < z.low - z.buffer) side = "BELOW"; }
    return side;
  };
  const touches = (b, side) => b.high >= z.low - (side === "BELOW" ? z.buffer : 0) && b.low <= z.high + (side === "ABOVE" ? z.buffer : 0);
  if (fin(visitStartMs)) {
    const startMs = Math.floor(visitStartMs / TEN) * TEN;
    const side = approachSide ?? sideFromCloses(b10.filter((b) => b.closeTimeMs <= startMs));
    const after = b10.filter((b) => b.startMs >= startMs);
    return { startMs, approachSide: side, away: after.length ? !touches(after.at(-1), side) : false };
  }
  for (let i = b10.length - 1; i >= 0; i--) {
    const side = approachSide ?? sideFromCloses(b10.slice(0, i));
    if (!touches(b10[i], side)) continue;
    let j = i;
    while (j > 0 && touches(b10[j - 1], approachSide ?? sideFromCloses(b10.slice(0, j - 1)))) j--;
    const startMs = b10[j].startMs;
    return { startMs, approachSide: approachSide ?? sideFromCloses(b10.slice(0, j)), away: i !== b10.length - 1 };
  }
  return { startMs: null, approachSide: null, away: false };
}

/** Strategy 1 stop: 0.25% beyond the far edge, rounded outward to the tick (same formula as v7 / Engine 26B). */
export function strategy1Stop(D, z, cfg = NEXT_CONFIG) {
  const edge = D === "LONG" ? z.low : z.high;
  const buf = Math.max(edge * cfg.strategy1StopPct, cfg.tick);
  const t = (D === "LONG" ? edge - buf : edge + buf) / cfg.tick;
  return Number(((D === "LONG" ? Math.floor(t + 1e-9) : Math.ceil(t - 1e-9)) * cfg.tick).toFixed(2));
}

// ---------- who is winning = the GO signal (owner Dec 10 18:47: edge sweep and liquidity grab dropped; the rule covers them) ----------

/**
 * WHO IS WINNING (owner Dec 10 18:31–18:37 AZ: "above the midline longs are winning, below the midline shorts are winning").
 * Read on completed candles: each completed 10m close and the 5m close right after it (the next 5m candle, by candle not
 * clock). Both above the midline -> LONG winning; both below -> SHORT winning; one above and one below -> CHOP (negotiation
 * at the midline: NEUTRAL + alert). A close within the 0.5-pt hold band counts for the side already winning (§10.1); with
 * nobody winning it is NEUTRAL. Returns [{ atMs, status, close10m, close5m }] in time order (atMs = the 5m close).
 */
export function whoIsWinning(e5, e10, z, cfg) {
  const out = [];
  let holder = null;
  const sideOf = (c) => (c > z.midline + cfg.holdBandPts ? "ABOVE" : c < z.midline - cfg.holdBandPts ? "BELOW" : "AT");
  for (const b of e10) {
    const n5 = nextAfter(e5, b.closeTimeMs);
    if (!n5) continue;
    const v = (c) => { const x = sideOf(c); return x !== "AT" ? x : holder === "LONG" ? "ABOVE" : holder === "SHORT" ? "BELOW" : "AT"; };
    const a = v(b.close), c = v(n5.close);
    const status = a === "ABOVE" && c === "ABOVE" ? "LONG" : a === "BELOW" && c === "BELOW" ? "SHORT"
      : (a === "ABOVE" && c === "BELOW") || (a === "BELOW" && c === "ABOVE") ? "CHOP" : "NEUTRAL";
    if (status === "LONG" || status === "SHORT") holder = status;
    else if (status === "CHOP") holder = null;
    out.push({ atMs: n5.closeTimeMs, status, close10m: b.close, close5m: n5.close, close10mAtMs: b.closeTimeMs });
  }
  return out;
}
const statusAt = (timeline, t) => { let s = null; for (const x of timeline) { if (x.atMs > t) break; s = x; } return s; };

/** "One side winning" GO signals: each time the status turns LONG or SHORT. */
export function winningEvents(timeline) {
  const out = [];
  let prev = null;
  for (const x of timeline) {
    if ((x.status === "LONG" || x.status === "SHORT") && prev !== x.status)
      out.push({ side: x.status, kind: "SIDE_WINNING", atMs: x.atMs, detail: { close10m: x.close10m, close5m: x.close5m, close10mAtMs: x.close10mAtMs } });
    prev = x.status;
  }
  return out;
}

/**
 * The EMA10 ride (owner Dec 10 18:54–19:06). Price arrives in the zone moving in one direction with the last completed 10m
 * close before the visit on that side of the 10m EMA10 -> riding that direction. It holds while completed 10m closes stay
 * on that side; the first 10m close across the EMA10 ends it (NEUTRAL, then the midline rule reads what comes after).
 * The GO (owner 19:03–19:06): when price HITS THE MIDLINE during the ride and the gap between the midline and the 10m EMA10
 * is big (>= 1x the 10m ATR: a lot of momentum) -> GO at the midline. A small gap -> no ride GO; the midline rule reads it.
 * Returns { side, startMs, endMs, emaAtStart, hit (first), hits: [{ atMs, ema, atr, gap, big }] } or null.
 */
export function emaRide(b10, e5, z, ep, cfg) {
  const side = ep.approachSide === "BELOW" ? "LONG" : ep.approachSide === "ABOVE" ? "SHORT" : null;
  if (!side) return null;
  const e = ema(b10.map((b) => b.close), cfg.rideEmaBars);
  const at = new Map(b10.map((b, i) => [b.closeTimeMs, e[i]]));
  const onSide = (b) => (side === "LONG" ? b.close > at.get(b.closeTimeMs) : b.close < at.get(b.closeTimeMs));
  const before = b10.filter((b) => b.closeTimeMs <= ep.startMs);
  const last = before.at(-1);
  if (!last || before.length < cfg.rideEmaBars || !onSide(last)) return null;
  const cross = b10.find((b) => b.closeTimeMs > ep.startMs && !onSide(b));
  const endMs = cross ? cross.closeTimeMs : null;
  // A midline hit = a completed 5m candle of the ride that reaches the midline AND closes holding past it on the ride's
  // side (owner 20:04: a wick to the midline that is rejected does not count). The FIRST hit decides big / small gap.
  // A ride GO starts only ON a hit candle (owner Dec 10 20:52 "yes"): if that candle is blocked, the GO waits for price to
  // come back to the midline and hold it again (a later hit, still with a big gap); it never starts later away from it.
  const atr = atrOf(before, cfg.atrBars); // frozen at the visit start (§0c memory)
  const hits = e5.filter((x) => x.startMs >= ep.startMs && (endMs === null || x.closeTimeMs <= endMs)
    && x.low <= z.midline + cfg.holdBandPts && x.high >= z.midline - cfg.holdBandPts
    && (side === "LONG" ? x.close > z.midline + cfg.holdBandPts : x.close < z.midline - cfg.holdBandPts)).map((h) => {
    const done = b10.filter((b) => b.closeTimeMs <= h.startMs);
    const emaNow = done.length ? at.get(done.at(-1).closeTimeMs) : null;
    const gap = emaNow === null ? null : side === "LONG" ? z.midline - emaNow : emaNow - z.midline;
    return { atMs: h.closeTimeMs, ema: r2(emaNow), atr: r2(atr), gap: r2(gap), big: fin(gap) && fin(atr) && atr > 0 && gap >= cfg.rideBigGapAtr * atr };
  });
  const hit = hits[0] ?? null;
  return { side, startMs: ep.startMs, endMs, emaAtStart: r2(at.get(last.closeTimeMs)), hit, hits };
}

// ---------- blocks ----------

/** Blocks for side D at time t (p = last 5m close). Returns [{code, rule, text}]. */
export function blocksAt(D, t, p, e5, e10, z, approachSide, cfg, { ride = false } = {}) {
  const out = [];
  const tens = e10.filter((b) => b.closeTimeMs <= t);
  // Rule 15 half-zone: no SHORT in the top half / LONG in the bottom half before a 10m close across the midline.
  // Rules 15 and 16b are midline rules: not used during the EMA10 ride (owner 18:54–19:00).
  if (!ride && (D === "LONG" ? p < z.midline : p > z.midline)) {
    const last = tens.at(-1);
    if (!(last && (D === "LONG" ? last.close > z.midline : last.close < z.midline)))
      out.push({ code: D === "LONG" ? "NO_LONG_BOTTOM_HALF" : "NO_SHORT_TOP_HALF", rule: 15, text: `${D === "LONG" ? "bottom" : "top"} half: needs a 10m close ${D === "LONG" ? "above" : "below"} the midline first` });
  }
  // Rule 16: no LONG into the top from below, no SHORT into the bottom from above.
  const far = cfg.farEdgeNoEntryPctOfWidth * z.width;
  if (D === "LONG" && approachSide !== "ABOVE" && p >= z.high - far) out.push({ code: "NO_LONG_INTO_TOP_FROM_BELOW", rule: 16, text: "no LONG into the top of the zone from below" });
  if (D === "SHORT" && approachSide !== "BELOW" && p <= z.low + far) out.push({ code: "NO_SHORT_INTO_BOTTOM_FROM_ABOVE", rule: 16, text: "no SHORT into the bottom of the zone from above" });
  // Rule 16b held midline (owner 14:40; audit F01): the NEWEST completed 10m close and the 5m close right after it are
  // on the side. If that 5m candle has not closed yet, wait (never fall back to an older pair).
  if (!ride) {
    const newest = tens.at(-1);
    const c5 = newest ? nextAfter(e5.filter((x) => x.closeTimeMs <= t), newest.closeTimeMs) : null;
    if (!newest || !c5) out.push({ code: "MIDLINE_WAIT_FOR_5M", rule: "16b", text: "waiting for the 5m close after the newest 10m close" });
    else if (!held(D, newest.close, z, cfg) || !held(D, c5.close, z, cfg))
      out.push({ code: "MIDLINE_NOT_HELD", rule: "16b", text: "the newest 10m close and the 5m close after it did not hold the midline" });
  }
  return out;
}

// ---------- context and alerts ----------

function ema(values, n) {
  if (!values.length) return [];
  const k = 2 / (n + 1), out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}
/** ATR over exactly n true ranges (needs n + 1 bars). Fewer bars = null, so no ride GO on a partial ATR (re-audit #2). */
function atrOf(bars, n) {
  if (bars.length < n + 1) return null;
  const tr = bars.slice(1).map((b, i) => Math.max(b.high - b.low, Math.abs(b.high - bars[i].close), Math.abs(b.low - bars[i].close)));
  return tr.slice(-n).reduce((s, x) => s + x, 0) / n;
}

/** Engine 22 alert (owner 14:41): a Submicro fib level within the zone buffer of the midline. Alert only. */
export function engine22Alert(card, z) {
  const buf = zoneBufferPoints(z.width) ?? 0;
  const lv = (Array.isArray(card?.levels) ? card.levels : []).map((l) => ({ price: Number(l.price), ratio: l.ratio ?? null }))
    .filter((l) => fin(l.price) && Math.abs(l.price - z.midline) <= buf);
  if (!lv.length) return { active: false };
  const best = lv.sort((a, b) => Math.abs(a.price - z.midline) - Math.abs(b.price - z.midline))[0];
  return { active: true, price: best.price, ratio: best.ratio, distancePts: r2(Math.abs(best.price - z.midline)), withinPts: r2(buf),
    wave: card?.wave ?? card?.label ?? null, direction: card?.direction ?? null,
    text: `Engine 22 ${best.ratio ?? "fib"} ${best.price} is ${r2(Math.abs(best.price - z.midline))} pts from the midline: watch this level and what price does.`,
    wakes: ["CHART_READER", "ENGINE22_ZONE_LEARNER"] };
}

// ---------- the decision ----------

/**
 * Decide at Brian's zone. Inputs: zone {low, high, midline?}, bars (1m and/or 5m, 10m optional), now, optional price,
 * visitStartMs + approachSide (Engine 26's, one source), Engine 22 card, Engine 18 liquidity,
 * nextZoneAbove / nextZoneBelow {low, high},
 * priceFeedOk (false = bad price, no new GO).
 */
export function decideZone({ zone = null, bars1m = [], bars5m = [], bars10m = [], now = null, price = null, visitStartMs = null, approachSide = null,
  card = null, liquidity = null, nextZoneAbove = null, nextZoneBelow = null, priceFeedOk = true,
  config = NEXT_CONFIG } = {}) {
  const cfg = config;
  const base = { schema: NEXT_VERSION, shadow: true, neverRoutesOrders: true, asOfMs: now };
  const z = zoneOf(zone);
  if (!z || !fin(now)) return { ...base, ok: false, state: "WAIT", reason: !z ? "NO_ZONE" : "NO_TIME" };
  const b1 = completed(bars1m, "1m", now);
  let b5 = completed(bars5m, "5m", now);
  if (!b5.length) b5 = build5m(b1);
  let b10 = completed(bars10m, "10m", now);
  if (!b10.length) b10 = b5.length ? build10m(b5, FIVE) : build10m(b1, MIN);
  // The visit (one source: Engine 26's visit start + approach side when given). A GO outlives the visit (owner 18:32:
  // leaving the zone does not end a GO), so when price has left, the last visit in the window is still replayed to now.
  const ep = visitOf(b10, z, { approachSide, visitStartMs });
  if (!fin(ep.startMs)) return { ...base, ok: true, state: "WAIT", reason: "NOT_AT_ZONE", zone: { low: z.low, high: z.high, midline: z.midline } };
  const away = ep.away;
  // Authorization starts at the exact Engine 26 visit start (audit F02); candles before it are context only and can
  // never create a GO. Without Engine 26, the visit's first 10m candle.
  const authMs = fin(visitStartMs) ? visitStartMs : ep.startMs;
  const e10 = b10.filter((b) => b.startMs >= ep.startMs), e5 = b5.filter((b) => b.startMs >= ep.startMs);
  // Stale data (§0c): the newest completed 5m candle is older than staleAfterMin -> no new GO now, record unhealthy.
  const stale = !b5.length || now - b5.at(-1).closeTimeMs > cfg.staleAfterMin * MIN;
  // Short history (re-audit N07): the 5m candles do not reach back to the Engine 26 visit start, so the GO cannot be
  // rebuilt in full. No new GO now and the record is unhealthy (no state file, no time limit: just no guessing).
  const historyShort = fin(visitStartMs) && (!b5.length || b5[0].startMs > visitStartMs);
  // In the zone or its approach-side buffer (§8: 15%, min 2 pts, approach side only; unknown side = the drawn zone only).
  const atZone = (px) => (px >= z.low && px <= z.high)
    || (ep.approachSide === "ABOVE" && px > z.high && px <= z.high + z.buffer)
    || (ep.approachSide === "BELOW" && px < z.low && px >= z.low - z.buffer);

  // The EMA10 ride (if any) comes first; the midline rule then reads FRESH from the handoff (audit F05): its timeline
  // starts empty at the EMA10 cross or the small-gap midline hit, so nothing it saw during the ride carries over, and no
  // negotiation alert is shown while riding (audit F06: the midline is not used during the ride).
  const ride = emaRide(b10, e5, z, ep, cfg);
  const rideGo = cfg.rideGivesGo !== false && ride?.hit?.big === true && ride.hit.atMs > authMs;
  // Owner Dec 15: with rideGivesGo false the ride is a watch alert only and the midline rule reads the whole visit.
  const rideWatchOnly = cfg.rideGivesGo === false;
  const handoffMs = !ride ? null : rideGo ? ride.endMs : ride.hit ? Math.min(ride.hit.atMs, ride.endMs ?? Infinity) : ride.endMs;
  const midFrom = !ride || rideWatchOnly ? -Infinity : handoffMs === null ? Infinity : handoffMs;
  const timeline = whoIsWinning(e5.filter((x) => x.closeTimeMs > midFrom), e10.filter((x) => x.closeTimeMs > midFrom), z, cfg);
  const rideHits = rideGo ? ride.hits.filter((h) => h.big && h.atMs > authMs) : [];
  const events = [...rideHits.map((h) => ({ side: ride.side, kind: "EMA10_RIDE", atMs: h.atMs, detail: { atMidline: z.midline, ...h } })),
    ...winningEvents(timeline).filter((e) => e.detail.close10mAtMs > authMs)];
  const used = new Set();
  const key = (e) => `${e.kind}:${e.side}:${e.atMs}`;

  // Replay every 5m close of the visit to now, in time order (stateless rebuild of the GO).
  const history = [];
  let go = null, last = null;
  for (const c of e5) {
    const t = c.closeTimeMs, p = c.close;
    const st = statusAt(timeline, t)?.status ?? null;
    // A side's GO signal is usable while that side is still winning (never during chop or while the other side wins).
    const riding = ride && (ride.endMs === null || t < ride.endMs);
    const valid = (D) => events.filter((e) => e.side === D && e.atMs <= t && !used.has(key(e))
      && (e.kind === "EMA10_RIDE" ? riding && e.atMs === t : st === D)); // a ride GO only on its own midline candle
    const cand = {};
    for (const D of SIDES) {
      const ev = valid(D).at(-1);
      if (!ev) continue;
      const blocks = blocksAt(D, t, p, e5, e10, z, ep.approachSide, cfg, { ride: ev.kind === "EMA10_RIDE" });
      if (!atZone(p)) blocks.push({ code: "NOT_AT_ZONE", rule: "0c", text: "a GO starts only with price in the zone or its approach-side buffer" });
      if (t <= authMs) blocks.push({ code: "BEFORE_VISIT_START", rule: "0c", text: "candles before the Engine 26 visit start are context only" });
      const nz = D === "LONG" ? nextZoneAbove : nextZoneBelow;
      if (nz && (D === "LONG" ? c.high >= Number(nz.low) : c.low <= Number(nz.high)))
        blocks.push({ code: "NEXT_ZONE_ALREADY_REACHED", rule: "0c", text: "this candle already reached the next zone" });
      if (!priceFeedOk && t === e5.at(-1).closeTimeMs) blocks.push({ code: "PRICE_FEED_BAD", rule: "data", text: "price feed does not match the 1m bars" });
      if (stale && t === e5.at(-1).closeTimeMs) blocks.push({ code: "STALE_DATA", rule: "data", text: `the last 5m candle is more than ${cfg.staleAfterMin} min old` });
      if (historyShort && t === e5.at(-1).closeTimeMs) blocks.push({ code: "HISTORY_SHORT", rule: "data", text: "the 5m candles do not reach back to the visit start" });
      cand[D] = { event: ev, blocks };
    }
    const ready = SIDES.filter((D) => cand[D] && !cand[D].blocks.length);
    // End the open GO (owner 18:32–18:37): the other side winning; chop at the midline (GO off, NEUTRAL + alert);
    // price reaches the next zone (owner 18:44). No time limit (owner 18:44). Leaving the zone never ends it.
    if (go) {
      const D = go.side, since = e5.filter((x) => x.closeTimeMs > go.startMs && x.closeTimeMs <= t);
      const now5 = statusAt(timeline, t);
      const fresh = now5 && now5.atMs > go.startMs ? now5.status : null;
      let end = null;
      if (go.signal === "EMA10_RIDE") { if (ride.endMs !== null && t >= ride.endMs) end = "EMA10_CROSSED"; }
      else if (fresh === "CHOP") end = "CHOP_NEGOTIATION";
      else if (fresh === OPP[D]) end = "OTHER_SIDE_WINNING";
      const nz = D === "LONG" ? nextZoneAbove : nextZoneBelow;
      if (!end && nz && since.some((x) => (D === "LONG" ? x.high >= Number(nz.low) : x.low <= Number(nz.high)))) end = "NEXT_ZONE_REACHED";
      if (!end && ready.includes(OPP[D])) end = "OPPOSITE_CALL";
      if (end) { go.endMs = t; go.endReason = end; history.push(go); go = null; }
    }
    // Start a GO.
    if (!go && ready.length === 1) {
      const D = ready[0], ev = cand[D].event;
      used.add(key(ev));
      go = { side: D, signal: ev.kind, signalAtMs: ev.atMs, startMs: t, startPrice: p, detail: ev.detail, stop: strategy1Stop(D, z, cfg), endMs: null, endReason: null };
    }
    last = { atMs: t, price: p, candidates: cand, status: st };
  }

  // Context and alerts (now).
  const p = fin(price) ? price : b1.at(-1)?.close ?? e5.at(-1)?.close ?? null;
  const before = b10.filter((b) => b.closeTimeMs <= ep.startMs);
  const e10c = ema(b10.map((b) => b.close), 10);
  const travel = e10c.length > cfg.ema10TravelBars ? r2(e10c.at(-1) - e10c.at(-1 - cfg.ema10TravelBars)) : null;
  const e22 = engine22Alert(card, z);
  const nowStatus = statusAt(timeline, last?.atMs ?? now)?.status ?? null;
  const negotiation = nowStatus === "CHOP"
    ? { active: true, text: "Negotiation at the midline: a big move is likely soon.", wakes: ["CHART_READER"] } : { active: false };
  const last10 = e10.at(-1);
  const against = go && last10 && last10.closeTimeMs > go.startMs && (go.side === "LONG" ? last10.close < last10.open : last10.close > last10.open);
  const warning = against ? { active: true, text: `${go.side === "LONG" ? "Red" : "Green"} 10m candle against the ${go.side}: ${go.side === "LONG" ? "sellers" : "buyers"} may be stepping in (still ${go.side}).` } : { active: false };
  // Owner Dec 15: ride = heads-up only ("start looking", no GO).
  const rideWatch = rideWatchOnly && ride && ride.endMs === null
    ? { active: true, side: ride.side, text: `Price is riding ${ride.side === "SHORT" ? "below" : "above"} the 10m EMA10: watch for a ${ride.side}. No GO until ${ride.side === "SHORT" ? "sellers" : "buyers"} win the midline (10m close + next 5m close ${ride.side === "SHORT" ? "below" : "above"} ${z.midline}).` }
    : { active: false };
  const state = go ? `GO_${go.side}` : "WAIT";
  const why = (cd) => (cd ? { signal: cd.event.kind, signalAtMs: cd.event.atMs, blocks: cd.blocks } : null);
  return {
    ...base, ok: true, state, stale, historyShort,
    zone: { low: z.low, high: z.high, midline: z.midline, width: r2(z.width), buffer: r2(z.buffer) },
    visit: { startMs: ep.startMs, approachSide: ep.approachSide, closes10m: e10.length, closes5m: e5.length, decidedAtMs: last?.atMs ?? null, priceLeftZone: away },
    winning: nowStatus === "LONG" || nowStatus === "SHORT" ? nowStatus : "NEUTRAL", negotiating: nowStatus === "CHOP",
    go: go ? { ...go, entryCandle: cfg.entryCandle } : null,
    lastGo: history.at(-1) ?? null,
    history,
    waiting: go ? null : { LONG: why(last?.candidates?.LONG), SHORT: why(last?.candidates?.SHORT) },
    alerts: { engine22: e22, negotiation, warning, rideWatch },
    ride: ride ? { side: ride.side, endedAtMs: ride.endMs, emaAtStart: ride.emaAtStart, active: ride.endMs === null, midlineHit: ride.hit } : null,
    context: { price: p, ema10Travel10m: travel, ema10Direction: travel === null ? null : travel > 0 ? "UP" : travel < 0 ? "DOWN" : "FLAT",
      atrAtVisit10m: r2(atrOf(before, cfg.atrBars)), engine18Levels: liquidity?.read ? (liquidity.data?.levels ?? []).length : null },
    config: { entryCandle: cfg.entryCandle },
  };
}
