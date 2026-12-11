// NEW Engine 3 ("next") — decides LONG / SHORT / WAIT at Brian's zone from the owner's rules only.
// Core rule (owner Dec 10 18:31): above the midline longs are winning, below the midline shorts are winning; chop = NEUTRAL.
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
import { completed, build10m, zoneOf, episodeOf, midlineTests } from "../reader/readZone.js";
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
const HOLDER = { LONG: "BUYERS", SHORT: "SELLERS" };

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

/** Strategy 1 stop: 0.25% beyond the far edge, rounded outward to the tick (same formula as v7 / Engine 26B). */
export function strategy1Stop(D, z, cfg = NEXT_CONFIG) {
  const edge = D === "LONG" ? z.low : z.high;
  const buf = Math.max(edge * cfg.strategy1StopPct, cfg.tick);
  const t = (D === "LONG" ? edge - buf : edge + buf) / cfg.tick;
  return Number(((D === "LONG" ? Math.floor(t + 1e-9) : Math.ceil(t - 1e-9)) * cfg.tick).toFixed(2));
}

// ---------- who is winning + the GO signals (events {side, kind, atMs, detail}) ----------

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
    out.push({ atMs: n5.closeTimeMs, status, close10m: b.close, close5m: n5.close });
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
      out.push({ side: x.status, kind: "SIDE_WINNING", atMs: x.atMs, detail: { close10m: x.close10m, close5m: x.close5m } });
    prev = x.status;
  }
  return out;
}

/** Defended 10m midline tests (display only: sirens WATCH / SIREN; no longer a GO signal, owner Dec 10 18:31). */
export function defenseEvents(e10, z, approachSide, cfg) {
  const tests = midlineTests(e10, z, approachSide, "10m", { ...cfg, holdBandPts: cfg.holdBandPts });
  const count = { BUYERS: 0, SELLERS: 0 }, out = [];
  for (const t of tests) {
    if (t.lostBy) count[t.lostBy] = 0;
    if (!t.defendedBy) continue;
    count[t.defendedBy] += 1;
  }
  return { events: out, tests, count };
}

/** Edge sweep: wick past the edge, close back inside; price gets past the midline; the first pullback to it holds. */
export function sweepEvents(e5, e10, z, cfg) {
  const out = [], band = cfg.sweepPullbackBandPctOfWidth * z.width;
  const sweeps = [];
  for (const [bars] of [[e5], [e10]]) bars.forEach((b, i) => {
    if (i === 0 || !inZone(bars[i - 1].close, z) || !inZone(b.close, z)) return;
    if (b.low < z.low - cfg.tick) sweeps.push({ D: "LONG", b });
    if (b.high > z.high + cfg.tick) sweeps.push({ D: "SHORT", b });
  });
  for (const { D, b } of sweeps) {
    const post = e5.filter((x) => x.closeTimeMs > b.closeTimeMs);
    const climb = post.findIndex((x) => beyond(D, x.close, z, cfg));
    if (climb < 0) continue;
    for (const x of post.slice(climb + 1)) {
      if (!held(D, x.close, z, cfg)) break; // lost the midline before a pullback held
      const reached = D === "LONG" ? x.low <= z.midline + band : x.high >= z.midline - band;
      if (reached) { out.push({ side: D, kind: "EDGE_SWEEP", atMs: x.closeTimeMs, detail: { sweepAtMs: b.closeTimeMs, extreme: D === "LONG" ? b.low : b.high, pullbackClose: x.close } }); break; }
    }
  }
  return out;
}

/** Liquidity grab (rule 19): fast 5m run through the midline, close back, two 5m closes on the side, Engine 4 agrees. */
export function grabEvents(e5, z, cfg, engine4At = null) {
  const out = [];
  e5.forEach((w, i) => {
    for (const D of SIDES) {
      const through = D === "LONG" ? w.low < z.midline - cfg.holdBandPts : w.high > z.midline + cfg.holdBandPts;
      if (!through || !beyond(D, w.close, z, cfg)) continue;
      const run = e5.slice(Math.max(0, i - cfg.grabRunBars5m + 1), i + 1);
      const runPts = D === "LONG" ? Math.max(...run.map((b) => b.high)) - w.low : w.high - Math.min(...run.map((b) => b.low));
      const fast = runPts >= cfg.grabRunPctOfWidth * z.width;
      const next = e5.slice(i + 1, i + 3);
      const two = next.length === 2 && next.every((b) => beyond(D, b.close, z, cfg));
      if (!fast || !two) continue;
      const atMs = next[1].closeTimeMs;
      const e4 = typeof engine4At === "function" ? engine4At(atMs) : null;
      const e4ok = !cfg.grabNeedsEngine4 || e4 === HOLDER[D];
      out.push({ side: D, kind: "LIQUIDITY_GRAB", atMs, passed: e4ok,
        detail: { runPts: r2(runPts), wick: D === "LONG" ? w.low : w.high, engine4: e4 ?? "MISSING", checks: { fastRun: true, wickBack: true, twoCloses: true, engine4: e4ok } } });
    }
  });
  return out;
}

// ---------- blocks ----------

/** Blocks for side D at time t (p = last 5m close). Returns [{code, rule, text}]. */
export function blocksAt(D, kind, t, p, e5, e10, z, approachSide, cfg) {
  const out = [];
  const tens = e10.filter((b) => b.closeTimeMs <= t);
  // Rule 15 half-zone: no SHORT in the top half / LONG in the bottom half before a 10m close across the midline.
  if (D === "LONG" ? p < z.midline : p > z.midline) {
    const last = tens.at(-1);
    if (!(last && (D === "LONG" ? last.close > z.midline : last.close < z.midline)))
      out.push({ code: D === "LONG" ? "NO_LONG_BOTTOM_HALF" : "NO_SHORT_TOP_HALF", rule: 15, text: `${D === "LONG" ? "bottom" : "top"} half: needs a 10m close ${D === "LONG" ? "above" : "below"} the midline first` });
  }
  // Rule 16: no LONG into the top from below, no SHORT into the bottom from above.
  const far = cfg.farEdgeNoEntryPctOfWidth * z.width;
  if (D === "LONG" && approachSide !== "ABOVE" && p >= z.high - far) out.push({ code: "NO_LONG_INTO_TOP_FROM_BELOW", rule: 16, text: "no LONG into the top of the zone from below" });
  if (D === "SHORT" && approachSide !== "BELOW" && p <= z.low + far) out.push({ code: "NO_SHORT_INTO_BOTTOM_FROM_ABOVE", rule: 16, text: "no SHORT into the bottom of the zone from above" });
  // Rule 16b held midline (owner 14:40): the last 10m close + the 5m close after it are on the side. Rule 19 skips it.
  if (kind !== "LIQUIDITY_GRAB") {
    const pair = [...tens].reverse().map((b) => ({ b, c5: nextAfter(e5.filter((x) => x.closeTimeMs <= t), b.closeTimeMs) })).find((x) => x.c5);
    if (!pair || !held(D, pair.b.close, z, cfg) || !held(D, pair.c5.close, z, cfg))
      out.push({ code: "MIDLINE_NOT_HELD", rule: "16b", text: "the last 10m close and the 5m close after it did not hold the midline" });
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
function atrOf(bars, n) {
  const tr = bars.slice(1).map((b, i) => Math.max(b.high - b.low, Math.abs(b.high - bars[i].close), Math.abs(b.low - bars[i].close)));
  const last = tr.slice(-n);
  return last.length ? last.reduce((s, x) => s + x, 0) / last.length : null;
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
    wakes: ["CHART_READER", "ENGINE22_ZONE_LEARNER"], rule19Watch: true };
}

// ---------- the decision ----------

/**
 * Decide at Brian's zone. Inputs: zone {low, high, midline?}, bars (1m and/or 5m, 10m optional), now, optional price,
 * visitStartMs, Engine 22 card, Engine 18 liquidity, engine4At(ms) -> "BUYERS" | "SELLERS" | "NONE" | null,
 * nextZoneAbove / nextZoneBelow {low, high}, fill {side, atMs} (Engine 8's filled trade, for the time limit),
 * priceFeedOk (false = bad price, no new GO).
 */
export function decideZone({ zone = null, bars1m = [], bars5m = [], bars10m = [], now = null, price = null, visitStartMs = null,
  card = null, liquidity = null, engine4At = null, nextZoneAbove = null, nextZoneBelow = null, fill = null, priceFeedOk = true,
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
  // The visit: the run of 10m candles that touched the zone area. A GO outlives the visit (owner 18:32: leaving the zone
  // does not end a GO), so when price has left, the last visit in the window is still replayed to now.
  let ep = episodeOf(b10, z, visitStartMs);
  let away = false;
  if (!fin(ep.startMs)) {
    const lastTouch = [...b10].reverse().findIndex((b) => b.high >= z.low - z.buffer && b.low <= z.high + z.buffer);
    if (lastTouch < 0) return { ...base, ok: true, state: "WAIT", reason: "NOT_AT_ZONE", zone: { low: z.low, high: z.high, midline: z.midline } };
    ep = episodeOf(b10.slice(0, b10.length - lastTouch), z, visitStartMs);
    away = true;
  }
  const e10 = b10.filter((b) => b.startMs >= ep.startMs), e5 = b5.filter((b) => b.startMs >= ep.startMs);
  // In the zone or its approach-side buffer (§8: 15%, min 2 pts, approach side only; unknown side = the drawn zone only).
  const atZone = (px) => (px >= z.low && px <= z.high)
    || (ep.approachSide === "ABOVE" && px > z.high && px <= z.high + z.buffer)
    || (ep.approachSide === "BELOW" && px < z.low && px >= z.low - z.buffer);

  // Who is winning, and the signals (each knows its own time; only used at or after it).
  const timeline = whoIsWinning(e5, e10, z, cfg);
  const defense = defenseEvents(e10, z, ep.approachSide, cfg);
  const grabs = grabEvents(e5, z, cfg, engine4At);
  const events = [...winningEvents(timeline), ...sweepEvents(e5, e10, z, cfg), ...grabs.filter((g) => g.passed)].sort((a, b) => a.atMs - b.atMs);
  const used = new Set();
  const key = (e) => `${e.kind}:${e.side}:${e.atMs}`;

  // Replay every 5m close of the visit to now, in time order (stateless rebuild of the GO).
  const history = [];
  let go = null, last = null;
  const firstClose = e5[0]?.closeTimeMs ?? null;
  for (const c of e5) {
    const t = c.closeTimeMs, p = c.close;
    const st = statusAt(timeline, t)?.status ?? null;
    // A signal is usable while its side is not losing: never during chop or while the other side is winning.
    const valid = (D) => events.filter((e) => e.side === D && e.atMs <= t && !used.has(key(e)) && st !== "CHOP" && st !== OPP[D]
      && (e.kind === "SIDE_WINNING" ? st === D : t - e.atMs <= cfg.signalMaxAgeMin * MIN));
    const cand = {};
    for (const D of SIDES) {
      const ev = valid(D).at(-1);
      if (!ev) continue;
      const blocks = blocksAt(D, ev.kind, t, p, e5, e10, z, ep.approachSide, cfg);
      if (!atZone(p)) blocks.push({ code: "NOT_AT_ZONE", rule: "0c", text: "a GO starts only with price in the zone or its approach-side buffer" });
      if (t === firstClose) blocks.push({ code: "FIRST_BAR_BACK", rule: 3, text: "no call on the first bar back at the zone" });
      if (!priceFeedOk && t === e5.at(-1).closeTimeMs) blocks.push({ code: "PRICE_FEED_BAD", rule: "data", text: "price feed does not match the 1m bars" });
      cand[D] = { event: ev, blocks };
    }
    const ready = SIDES.filter((D) => cand[D] && !cand[D].blocks.length);
    // End the open GO (owner 18:32–18:37): the other side winning; chop at the midline (GO off, NEUTRAL + alert);
    // still in force until the owner answers: next zone reached, 60 min with no fill. Leaving the zone never ends it.
    if (go) {
      const D = go.side, since = e5.filter((x) => x.closeTimeMs > go.startMs && x.closeTimeMs <= t);
      const now5 = statusAt(timeline, t);
      const fresh = now5 && now5.atMs > go.startMs ? now5.status : null;
      let end = null;
      if (fresh === "CHOP") end = "CHOP_NEGOTIATION";
      else if (fresh === OPP[D]) end = "OTHER_SIDE_WINNING";
      const nz = D === "LONG" ? nextZoneAbove : nextZoneBelow;
      if (!end && nz && since.some((x) => (D === "LONG" ? x.high >= Number(nz.low) : x.low <= Number(nz.high)))) end = "NEXT_ZONE_REACHED";
      if (!end && ready.includes(OPP[D])) end = "OPPOSITE_CALL";
      const filled = fill && fill.side === D && fin(fill.atMs) && fill.atMs >= go.startMs && fill.atMs <= t;
      if (!end && !filled && t - go.startMs >= cfg.goMaxMinutesNoFill * MIN) end = "TIME_LIMIT_NO_FILL";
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
  const defended = defense.count;
  const sirens = SIDES.map((D) => {
    const n = defended[HOLDER[D]];
    return n >= cfg.sirenTests ? { side: D, level: "SIREN", tests: n } : n >= cfg.sirenWatchTests ? { side: D, level: "WATCH", tests: n } : null;
  }).filter(Boolean);
  const e22 = engine22Alert(card, z);
  const nowStatus = statusAt(timeline, last?.atMs ?? now)?.status ?? null;
  const negotiation = nowStatus === "CHOP"
    ? { active: true, text: "Negotiation at the midline: a big move is likely soon.", wakes: ["CHART_READER"] } : { active: false };
  const state = go ? `GO_${go.side}` : "WAIT";
  const why = (cd) => (cd ? { signal: cd.event.kind, signalAtMs: cd.event.atMs, blocks: cd.blocks } : null);
  return {
    ...base, ok: true, state,
    zone: { low: z.low, high: z.high, midline: z.midline, width: r2(z.width), buffer: r2(z.buffer) },
    visit: { startMs: ep.startMs, approachSide: ep.approachSide, closes10m: e10.length, closes5m: e5.length, decidedAtMs: last?.atMs ?? null, priceLeftZone: away },
    winning: nowStatus === "LONG" || nowStatus === "SHORT" ? nowStatus : "NEUTRAL", negotiating: nowStatus === "CHOP",
    go: go ? { ...go, entryCandle: cfg.entryCandle } : null,
    lastGo: history.at(-1) ?? null,
    history,
    waiting: go ? null : { LONG: why(last?.candidates?.LONG), SHORT: why(last?.candidates?.SHORT) },
    grabChecks: grabs.slice(-3),
    alerts: { engine22: e22, negotiation, sirens, rule19Watch: e22.active === true },
    context: { price: p, ema10Travel10m: travel, ema10Direction: travel === null ? null : travel > 0 ? "UP" : travel < 0 ? "DOWN" : "FLAT",
      atrAtVisit10m: r2(atrOf(before, cfg.atrBars)), engine18Levels: liquidity?.read ? (liquidity.data?.levels ?? []).length : null },
    config: { entryCandle: cfg.entryCandle },
  };
}
