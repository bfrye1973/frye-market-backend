// NEW Engine 3 ("next") — decides LONG / SHORT / WAIT at Brian's zone from the owner's rules only.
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

// ---------- the five GO signals (each returns events {side, kind, atMs, detail}) ----------

/** 1. Breaks and holds. "10m+5m": a 10m close crosses past the midline, the 5m close 5 min later holds past it. */
export function breakEvents(e5, e10, z, approachSide, cfg) {
  const out = [];
  const mode = cfg.breakConfirm;
  const first = (bars, tfMs) => {
    // Crossing closes on one timeframe: a close past the band on side D whose previous close (or the approach side) was not.
    const xs = [];
    let prevSide = approachSide === "ABOVE" ? "LONG" : approachSide === "BELOW" ? "SHORT" : null;
    for (const b of bars) {
      for (const D of SIDES) if (beyond(D, b.close, z, cfg) && prevSide !== D) xs.push({ D, b, tfMs });
      if (beyond("LONG", b.close, z, cfg)) prevSide = "LONG";
      else if (beyond("SHORT", b.close, z, cfg)) prevSide = "SHORT";
    }
    return xs;
  };
  if (mode === "10m+5m") {
    for (const { D, b } of first(e10, TEN)) {
      const c5 = nextAfter(e5, b.closeTimeMs); // the next 5m candle, by candle not clock (weekend / halt safe)
      if (c5 && beyond(D, c5.close, z, cfg)) out.push({ side: D, kind: "BREAK_HOLD", atMs: c5.closeTimeMs, detail: { close10m: b.close, close5m: c5.close, mode } });
    }
  } else {
    const bars = mode === "5m+5m" ? e5 : e10, step = mode === "5m+5m" ? FIVE : TEN;
    for (const { D, b } of first(bars, step)) {
      const n = nextAfter(bars, b.closeTimeMs);
      if (n && beyond(D, n.close, z, cfg)) out.push({ side: D, kind: "BREAK_HOLD", atMs: n.closeTimeMs, detail: { closes: [b.close, n.close], mode } });
    }
  }
  return out;
}

/** 2. Defends: 3 defended 10m midline tests by one side (a lost test resets that side). */
export function defenseEvents(e10, z, approachSide, cfg) {
  const tests = midlineTests(e10, z, approachSide, "10m", { ...cfg, holdBandPts: cfg.holdBandPts });
  const count = { BUYERS: 0, SELLERS: 0 }, out = [];
  for (const t of tests) {
    if (t.lostBy) count[t.lostBy] = 0;
    if (!t.defendedBy) continue;
    count[t.defendedBy] += 1;
    if (count[t.defendedBy] === cfg.defenseTestsToHold)
      out.push({ side: t.defendedBy === "BUYERS" ? "LONG" : "SHORT", kind: "DEFENSE", atMs: t.atMs, detail: { tests: count[t.defendedBy] } });
  }
  return { events: out, tests, count };
}

/** 3. Edge sweep: wick past the edge, close back inside; price gets past the midline; the first pullback to it holds. */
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

/** 4. Liquidity grab (rule 19): fast 5m run through the midline, close back, two 5m closes on the side, Engine 4 agrees. */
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

/** 5. Acceptance: 6 10m closes in a row on one side of the midline, counting only closes inside the zone. */
export function acceptanceEvents(e10, z, cfg) {
  const out = [];
  let run = { side: null, n: 0 };
  for (const b of e10) {
    if (!inZone(b.close, z)) { run = { side: null, n: 0 }; continue; }
    const s = beyond("LONG", b.close, z, cfg) ? "LONG" : beyond("SHORT", b.close, z, cfg) ? "SHORT" : "AT";
    if (s === "AT") { if (run.side) run.n += 1; }
    else if (s === run.side) run.n += 1;
    else run = { side: s, n: 1 };
    if (run.side && run.n === cfg.acceptanceCloses10m) out.push({ side: run.side, kind: "ACCEPTANCE", atMs: b.closeTimeMs, detail: { closes: run.n } });
  }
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
  const ep = episodeOf(b10, z, visitStartMs);
  if (!fin(ep.startMs)) return { ...base, ok: true, state: "WAIT", reason: "NOT_AT_ZONE", zone: { low: z.low, high: z.high, midline: z.midline } };
  const e10 = b10.filter((b) => b.startMs >= ep.startMs), e5 = b5.filter((b) => b.startMs >= ep.startMs);

  // Signals over the whole visit (each knows its own time; only used at or after it).
  const defense = defenseEvents(e10, z, ep.approachSide, cfg);
  const grabs = grabEvents(e5, z, cfg, engine4At);
  const events = [...breakEvents(e5, e10, z, ep.approachSide, cfg), ...defense.events, ...sweepEvents(e5, e10, z, cfg),
    ...grabs.filter((g) => g.passed), ...acceptanceEvents(e10, z, cfg)].sort((a, b) => a.atMs - b.atMs);
  const used = new Set();
  const key = (e) => `${e.kind}:${e.side}:${e.atMs}`;

  // Replay every 5m close of the visit, in time order (stateless rebuild of the GO).
  const history = [];
  let go = null, last = null;
  const firstClose = e5[0]?.closeTimeMs ?? null;
  for (const c of e5) {
    const t = c.closeTimeMs, p = c.close;
    const valid = (D) => events.filter((e) => e.side === D && e.atMs <= t && !used.has(key(e)) && t - e.atMs <= cfg.signalMaxAgeMin * MIN
      && !e5.some((x, i) => x.closeTimeMs > e.atMs && x.closeTimeMs <= t && i > 0 && beyond(OPP[D], x.close, z, cfg) && beyond(OPP[D], e5[i - 1].close, z, cfg) && e5[i - 1].closeTimeMs > e.atMs));
    const cand = {};
    for (const D of SIDES) {
      const ev = valid(D).at(-1);
      if (!ev) continue;
      const blocks = blocksAt(D, ev.kind, t, p, e5, e10, z, ep.approachSide, cfg);
      if (t === firstClose) blocks.push({ code: "FIRST_BAR_BACK", rule: 3, text: "no call on the first bar back at the zone" });
      if (!priceFeedOk && t === e5.at(-1).closeTimeMs) blocks.push({ code: "PRICE_FEED_BAD", rule: "data", text: "price feed does not match the 1m bars" });
      cand[D] = { event: ev, blocks };
    }
    const ready = SIDES.filter((D) => cand[D] && !cand[D].blocks.length);
    // End the open GO.
    if (go) {
      const D = go.side, since = e5.filter((x) => x.closeTimeMs > go.startMs && x.closeTimeMs <= t);
      const lastN = since.slice(-cfg.goEndCloses5m);
      let end = null;
      if (lastN.length === cfg.goEndCloses5m && lastN.every((x) => beyond(OPP[D], x.close, z, cfg))) end = "TWO_5M_CLOSES_PAST_MIDLINE_AGAINST";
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
    last = { atMs: t, price: p, candidates: cand };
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
  const state = go ? `GO_${go.side}` : "WAIT";
  const why = (cd) => (cd ? { signal: cd.event.kind, signalAtMs: cd.event.atMs, blocks: cd.blocks } : null);
  return {
    ...base, ok: true, state,
    zone: { low: z.low, high: z.high, midline: z.midline, width: r2(z.width), buffer: r2(z.buffer) },
    visit: { startMs: ep.startMs, approachSide: ep.approachSide, closes10m: e10.length, closes5m: e5.length, decidedAtMs: last?.atMs ?? null },
    go: go ? { ...go, entryCandle: cfg.entryCandle } : null,
    lastGo: history.at(-1) ?? null,
    history,
    waiting: go ? null : { LONG: why(last?.candidates?.LONG), SHORT: why(last?.candidates?.SHORT) },
    grabChecks: grabs.slice(-3),
    alerts: { engine22: e22, sirens, rule19Watch: e22.active === true },
    context: { price: p, ema10Travel10m: travel, ema10Direction: travel === null ? null : travel > 0 ? "UP" : travel < 0 ? "DOWN" : "FLAT",
      atrAtVisit10m: r2(atrOf(before, cfg.atrBars)), engine18Levels: liquidity?.read ? (liquidity.data?.levels ?? []).length : null },
    config: { breakConfirm: cfg.breakConfirm, entryCandle: cfg.entryCandle },
  };
}
