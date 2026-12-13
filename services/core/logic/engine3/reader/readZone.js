// Engine 3 READER — describes what price is doing at Brian's zone. It NEVER calls LONG / SHORT and never says GO.
// Rebuild plan step 1 (rulebook docs/engines/ENGINE3.md §0, owner Dec 10 2026): read price action first, decide later.
//
// One way of reading, everywhere:
//   * Completed bars only (closeTimeMs <= now). The forming 10m candle is shown separately and labelled as forming.
//   * Who holds the midline is read ONLY from completed 10m closes (owner §10.1, §10.8), counted only from the moment
//     price arrived at the zone (the zone episode). Closes made on the way to the zone never count.
//   * 5m bars add detail (tests, sweeps) and never decide who holds the midline.
//   * Stateless: every read is rebuilt from the bars, so a restart can never change what it says.
//   * Engine 22 and Engine 18 levels are shown where they sit in the zone. They are context, never a call.
// Pure; throws only on programming errors (the caller catches).

import { READER_CONFIG, READER_VERSION } from "./readerConfig.js";
import { zoneBufferPoints } from "../v7/zoneBuffer.js";

const MIN = 60000;
const ON = new Set(["yes", "true", "on", "1"]);
/** Env switch (default OFF): ENGINE3_READER_ENABLED = yes. Display only: the reader never changes a v7 decision. */
export const engine3ReaderEnabled = (env = process.env) => ON.has(String(env?.ENGINE3_READER_ENABLED ?? "").trim().toLowerCase());
const TF_MS = { "1m": MIN, "5m": 5 * MIN, "10m": 10 * MIN };
const HOLDER = { ABOVE: "BUYERS", BELOW: "SELLERS" };
const OTHER = { ABOVE: "BELOW", BELOW: "ABOVE" };

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const fmt = (x) => (fin(x) ? x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "?");
// Arizona time (UTC-7 all year) for the plain-English story.
// Candles are named by their START time, like Brian's TradingView chart ("the 18:30 10m candle").
const az = (ms) => (fin(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) : "?");

/** Normalize bars to {startMs, closeTimeMs, open, high, low, close, volume}; completed only; oldest first. */
export function completed(bars, tf, now) {
  const step = TF_MS[tf];
  const out = [];
  for (const b of Array.isArray(bars) ? bars : []) {
    if (!b) continue;
    const startMs = fin(b.startMs) ? b.startMs : fin(b.time) ? b.time * 1000 : null;
    if (startMs === null) continue;
    const closeTimeMs = fin(b.closeTimeMs) ? b.closeTimeMs : startMs + step;
    if (closeTimeMs > now) continue;
    const o = Number(b.open), h = Number(b.high), l = Number(b.low), c = Number(b.close);
    if (![o, h, l, c].every(Number.isFinite)) continue;
    out.push({ startMs, closeTimeMs, open: o, high: h, low: l, close: c, volume: Number(b.volume) || 0 });
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

/** Build 10m bars from 1m or 5m bars (only full buckets, so a 10m bar is never half-built). */
export function build10m(bars, tfMs) {
  const per = (10 * MIN) / tfMs, groups = new Map();
  for (const b of bars) {
    const k = Math.floor(b.startMs / (10 * MIN)) * 10 * MIN;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(b);
  }
  return [...groups.entries()].filter(([, g]) => g.length === per).map(([k, g]) => ({
    startMs: k, closeTimeMs: k + 10 * MIN, open: g[0].open, high: Math.max(...g.map((x) => x.high)),
    low: Math.min(...g.map((x) => x.low)), close: g.at(-1).close, volume: g.reduce((s, x) => s + x.volume, 0),
  })).sort((a, b) => a.startMs - b.startMs);
}

export function zoneOf(g) {
  const low = Number(g?.low), high = Number(g?.high);
  if (!fin(low) || !fin(high) || !(high > low)) return null;
  const width = high - low;
  const midline = fin(Number(g?.midline)) ? Number(g.midline) : (low + high) / 2;
  return { low, high, midline, width, buffer: zoneBufferPoints(width) ?? 0 };
}

const sideOf = (close, z, cfg) => (close > z.midline + cfg.holdBandPts ? "ABOVE" : close < z.midline - cfg.holdBandPts ? "BELOW" : "AT");
const touchesArea = (b, z) => b.high >= z.low - z.buffer && b.low <= z.high + z.buffer;

export function whereIs(price, z, cfg = READER_CONFIG) {
  if (!fin(price) || !z) return "UNKNOWN";
  if (price > z.high + z.buffer) return "ABOVE_ZONE";
  if (price > z.high) return "IN_BUFFER_ABOVE";
  if (price < z.low - z.buffer) return "BELOW_ZONE";
  if (price < z.low) return "IN_BUFFER_BELOW";
  if (Math.abs(price - z.midline) <= cfg.holdBandPts) return "AT_MIDLINE";
  return price > z.midline ? "TOP_HALF" : "BOTTOM_HALF";
}

/**
 * The zone episode: the last unbroken run of completed 10m bars that touched the zone + buffer, ending at the latest
 * completed 10m bar. A visit start from the caller is used when it is later (never earlier) than that run's start.
 * Returns { startMs, approachSide, before } — before = the 10m bars just before the episode (the way in).
 */
export function episodeOf(b10, z, visitStartMs = null) {
  let i = b10.length - 1;
  if (i < 0 || !touchesArea(b10[i], z)) return { startMs: null, approachSide: null, before: [] };
  while (i > 0 && touchesArea(b10[i - 1], z)) i--;
  let startMs = b10[i].startMs;
  if (fin(visitStartMs) && visitStartMs > startMs) startMs = Math.floor(visitStartMs / (10 * MIN)) * 10 * MIN;
  const before = b10.filter((b) => b.closeTimeMs <= startMs).slice(-6);
  const lastBefore = before.at(-1);
  const firstIn = b10.find((b) => b.startMs >= startMs);
  const approachSide = lastBefore ? (lastBefore.close > z.high ? "ABOVE" : lastBefore.close < z.low ? "BELOW" : null)
    : firstIn ? (firstIn.open > z.midline ? "ABOVE" : "BELOW") : null;
  return { startMs, approachSide, before };
}

/** Midline tests on one timeframe: a bar that reaches the midline hold band from one side and how it closed. */
export function midlineTests(bars, z, startSide, tf, cfg = READER_CONFIG) {
  const out = [];
  let prev = startSide;
  bars.forEach((b, i) => {
    const s = sideOf(b.close, z, cfg);
    if (prev === "ABOVE" && b.low <= z.midline + cfg.holdBandPts) {
      const held = b.close >= z.midline - cfg.holdBandPts;
      out.push({ tf, atMs: b.closeTimeMs, startMs: b.startMs, from: "ABOVE", pierced: b.low < z.midline - cfg.holdBandPts, extreme: b.low,
        close: b.close, defendedBy: held ? "BUYERS" : null, lostBy: held ? null : "BUYERS",
        bounce: held ? r2(Math.max(b.close, ...bars.slice(i + 1, i + 3).map((x) => x.high)) - z.midline) : null });
    } else if (prev === "BELOW" && b.high >= z.midline - cfg.holdBandPts) {
      const held = b.close <= z.midline + cfg.holdBandPts;
      out.push({ tf, atMs: b.closeTimeMs, startMs: b.startMs, from: "BELOW", pierced: b.high > z.midline + cfg.holdBandPts, extreme: b.high,
        close: b.close, defendedBy: held ? "SELLERS" : null, lostBy: held ? null : "SELLERS",
        bounce: held ? r2(z.midline - Math.min(b.close, ...bars.slice(i + 1, i + 3).map((x) => x.low))) : null });
    }
    if (s !== "AT") prev = s;
  });
  return out;
}

/** Bounce trend of the last 3 defended tests by one side: GROWING / SHRINKING / MIXED / null. */
function bounceTrend(tests, cfg) {
  const b = tests.map((t) => t.bounce).filter(fin).slice(-3);
  if (b.length < 2) return null;
  const shrink = b.every((x, i) => i === 0 || x < b[i - 1] * cfg.bounceShrinkRatio);
  const grow = b.every((x, i) => i === 0 || x > b[i - 1]);
  return { trend: shrink ? "SHRINKING" : grow ? "GROWING" : "MIXED", bounces: b };
}

/**
 * Who holds the midline — completed 10m closes of the episode only (owner §10.1 / §10.8), in time order:
 *   held break (a close beyond the band on the other side + the next close also beyond) -> that side holds it (it is
 *   also the ONLY way the holder changes); 6 closes in a row on one side -> that side holds it (acceptance), if nobody
 *   holds it yet; 3 defended 10m tests by one side -> that side holds it (defense), if nobody holds it yet.
 * A close within the hold band counts for the side of the current run.
 */
export function midlineHolder(e10, z, approachSide, tests10, cfg = READER_CONFIG) {
  let holder = null, run = { side: null, count: 0 }, pending = null;
  let lastSide = approachSide ?? null;
  const events = [];
  const defended = { BUYERS: 0, SELLERS: 0 };
  for (const b of e10) {
    const s = sideOf(b.close, z, cfg);
    for (const t of tests10.filter((x) => x.atMs === b.closeTimeMs)) {
      if (t.defendedBy) defended[t.defendedBy] += 1;
      if (t.lostBy) defended[t.lostBy] = 0;
    }
    if (s === "AT") { if (run.side) run.count += 1; }
    else if (s === run.side) run.count += 1;
    else run = { side: s, count: 1 };
    if (s !== "AT") {
      if (pending && pending.side === s) {
        const side = HOLDER[s], changed = holder?.side !== side;
        events.push({ kind: "HELD_BREAK", side, atMs: b.closeTimeMs, startMs: b.startMs, firstStartMs: pending.startMs, closes: [pending.close, b.close], changedHolder: changed });
        holder = { side, how: "HELD_BREAK", sinceMs: b.closeTimeMs, sinceCandleStartMs: b.startMs };
        defended[HOLDER[OTHER[s]]] = 0;
        pending = null;
      } else if (pending && pending.side !== s) {
        events.push({ kind: "BREAK_FAILED", side: HOLDER[pending.side], atMs: b.closeTimeMs, startMs: b.startMs, closes: [pending.close, b.close] });
        pending = null;
      } else if (lastSide && s !== lastSide) {
        pending = { side: s, close: b.close, atMs: b.closeTimeMs, startMs: b.startMs };
      }
      lastSide = s;
    }
    if (!holder && run.side && run.side !== "AT" && run.count >= cfg.acceptanceCloses)
      holder = { side: HOLDER[run.side], how: "ACCEPTANCE", sinceMs: b.closeTimeMs, sinceCandleStartMs: b.startMs };
    for (const side of ["BUYERS", "SELLERS"]) {
      if (!holder && defended[side] >= cfg.defenseTestsToHold) holder = { side, how: "DEFENSE", sinceMs: b.closeTimeMs, sinceCandleStartMs: b.startMs };
    }
  }
  return { holder, run, pendingBreak: pending ? { side: HOLDER[pending.side], atMs: pending.atMs, startMs: pending.startMs, close: pending.close } : null,
    defendedTests10m: defended, events };
}

/** Edge events: sweeps (wick beyond, close back inside) and held breaks (close beyond + next close beyond). */
export function edgeEvents(bars, z, tf, cfg = READER_CONFIG) {
  const out = [];
  bars.forEach((b, i) => {
    const n = bars[i + 1];
    if (b.low < z.low - cfg.tick && b.close >= z.low)
      out.push({ tf, kind: "SWEEP", edge: "BOTTOM", atMs: b.closeTimeMs, startMs: b.startMs, extreme: b.low, close: b.close, defenders: "BUYERS" });
    if (b.high > z.high + cfg.tick && b.close <= z.high)
      out.push({ tf, kind: "SWEEP", edge: "TOP", atMs: b.closeTimeMs, startMs: b.startMs, extreme: b.high, close: b.close, defenders: "SELLERS" });
    if (tf === "10m" && n && b.close < z.low && n.close < z.low && !(bars[i - 1] && bars[i - 1].close < z.low))
      out.push({ tf, kind: "HELD_BREAK", edge: "BOTTOM", atMs: n.closeTimeMs, startMs: n.startMs, closes: [b.close, n.close] });
    if (tf === "10m" && n && b.close > z.high && n.close > z.high && !(bars[i - 1] && bars[i - 1].close > z.high))
      out.push({ tf, kind: "HELD_BREAK", edge: "TOP", atMs: n.closeTimeMs, startMs: n.startMs, closes: [b.close, n.close] });
  });
  return out;
}

function arrivalOf(b1, z, ep, cfg) {
  if (!fin(ep.startMs) || !b1.length) return null;
  const win = b1.filter((b) => b.startMs >= ep.startMs - cfg.arrivalWindowMin * MIN && b.startMs < ep.startMs + 10 * MIN);
  if (win.length < 2) return null;
  const from = win[0].open, to = win.at(-1).close;
  const points = r2(to - from);
  const fast = Math.abs(points) >= cfg.fastArrivalPctOfWidth * z.width;
  return { fromSide: ep.approachSide, points, windowMin: cfg.arrivalWindowMin + 10, speed: fast ? "FAST" : "NORMAL" };
}

function baseOf(e10, z, cfg) {
  const last = e10.slice(-cfg.baseBars10m);
  if (last.length < cfg.baseBars10m || !last.every((b) => touchesArea(b, z))) return { building: false, bars: last.length };
  const hi = Math.max(...last.map((b) => b.high)), lo = Math.min(...last.map((b) => b.low));
  const ovHi = Math.min(...last.map((b) => b.high)), ovLo = Math.max(...last.map((b) => b.low));
  const overlap = hi > lo ? Math.max(0, ovHi - ovLo) / (hi - lo) : 1;
  return { building: overlap >= cfg.baseMinOverlap, overlap: r2(overlap), range: r2(hi - lo), bars: last.length };
}

// NEGOTIATED PRICE (owner Dec 10 2026 10:03 AZ — never call it "chop"): nobody holds the midline yet and price goes back
// and forth around it, or builds a base in the zone: buyers and sellers are battling, or a big institution is quietly
// buying (or selling) here. Price may move fast once it's done. Described only; never a reason to stop reading.
function negotiationOf(own, e10, z, base, cfg) {
  if (own.holder || e10.length < 2) return { active: false };
  const recent = e10.slice(-4).map((b) => sideOf(b.close, z, cfg));
  const bothSides = recent.includes("ABOVE") && recent.includes("BELOW");
  const atMid = recent.filter((s) => s === "AT").length >= 2;
  const why = bothSides ? "10m closes on both sides of the midline" : atMid ? "10m closes sitting on the midline" : base.building ? "a base building in the zone" : null;
  return why ? { active: true, why, sinceMs: e10.at(-Math.min(4, e10.length)).startMs,
    text: "Negotiated price: buyers and sellers are battling at the midline, or a big institution may be quietly buying (or selling) in this zone. Price can move fast once it's done." } : { active: false };
}

const colorOf = (b) => (b.close > b.open ? "GREEN" : b.close < b.open ? "RED" : "DOJI");

function candlesOf(b10, b1, now, cfg) {
  const last = b10.slice(-cfg.showCandles10m).map((b) => ({ atMs: b.closeTimeMs, startMs: b.startMs, open: b.open, high: b.high, low: b.low, close: b.close, color: colorOf(b) }));
  let streak = null;
  for (const c of [...last].reverse()) {
    if (!streak) streak = { color: c.color, count: 1 };
    else if (c.color === streak.color) streak.count += 1;
    else break;
  }
  const startMs = Math.floor(now / (10 * MIN)) * 10 * MIN;
  const inBar = b1.filter((b) => b.startMs >= startMs);
  const forming = inBar.length ? {
    startMs, minutes: inBar.length, open: inBar[0].open, high: Math.max(...inBar.map((b) => b.high)),
    low: Math.min(...inBar.map((b) => b.low)), last: inBar.at(-1).close, movePts: r2(inBar.at(-1).close - inBar[0].open),
    color: colorOf({ open: inBar[0].open, close: inBar.at(-1).close }), formingNotCompleted: true,
  } : null;
  return { last, streak, forming };
}

function levelsOf(z, card, liquidity) {
  const near = (p) => (Math.abs(p - z.high) <= 2 ? "TOP" : Math.abs(p - z.low) <= 2 ? "BOTTOM" : Math.abs(p - z.midline) <= 2 ? "MIDLINE" : "INSIDE");
  const e22 = (Array.isArray(card?.levels) ? card.levels : [])
    .map((l) => ({ price: Number(l.price), ratio: l.ratio ?? null, touched: Boolean(l.touched) }))
    .filter((l) => fin(l.price) && l.price >= z.low - z.buffer && l.price <= z.high + z.buffer)
    .map((l) => ({ ...l, at: near(l.price) }));
  const e18 = (liquidity?.read ? liquidity.data?.levels ?? [] : [])
    .map((l) => ({ level: l.level ?? null, price: Number(l.price), state: l.state ?? null, defender: l.defender ?? null, protects: l.protects ?? null, sizeClass: l.sizeClass ?? null }))
    .filter((l) => fin(l.price));
  return { engine22: { read: Boolean(card), wave: card?.wave ?? card?.label ?? null, direction: card?.direction ?? null, levels: e22 },
    engine18: { read: Boolean(liquidity?.read), levels: e18 } };
}

const WHERE_TEXT = {
  ABOVE_ZONE: "above the zone", IN_BUFFER_ABOVE: "in the buffer above the zone", TOP_HALF: "in the top half of the zone",
  AT_MIDLINE: "at the midline", BOTTOM_HALF: "in the bottom half of the zone", IN_BUFFER_BELOW: "in the buffer below the zone",
  BELOW_ZONE: "below the zone", UNKNOWN: "unknown",
};

function storyOf(r) {
  const z = r.zone, lines = [];
  const arr = r.arrival ? `; arrived from ${String(r.arrival.fromSide ?? "?").toLowerCase()} ${r.arrival.speed === "FAST" ? `FAST (${r.arrival.points > 0 ? "+" : ""}${r.arrival.points} pts)` : "at a normal pace"}` : "";
  lines.push(`Price ${fmt(r.location.price)} is ${WHERE_TEXT[r.location.where]} ${fmt(z.low)}–${fmt(z.high)} (midline ${fmt(z.midline)})${r.episode.startMs ? `, at the zone since the ${az(r.episode.startMs)} 10m candle` : ""}${arr}.`);
  if (!r.episode.startMs) { lines.push("Not at a zone: nothing to read."); return lines; }
  const m = r.midline, h = m.holder;
  const runTxt = m.run.side && m.run.side !== "AT" ? `${m.run.count} 10m close${m.run.count === 1 ? "" : "s"} in a row ${m.run.side.toLowerCase()} the midline` : "no run yet";
  if (h) {
    const how = h.how === "HELD_BREAK" ? "held break" : h.how === "ACCEPTANCE" ? `acceptance (${r.config.acceptanceCloses}+ closes on its side)` : `defense (${r.config.defenseTestsToHold}+ defended 10m tests)`;
    lines.push(`Midline: ${h.side} hold it since the ${az(h.sinceCandleStartMs)} 10m candle by ${how}; now ${runTxt}.`);
  } else lines.push(`Midline: nobody holds it yet; ${runTxt}.`);
  if (r.negotiation?.active) lines.push(`${r.negotiation.text} (${r.negotiation.why}).`);
  if (m.pendingBreak) lines.push(`Watch: the ${az(m.pendingBreak.startMs)} 10m candle closed ${m.pendingBreak.side === "BUYERS" ? "above" : "below"} the midline (${fmt(m.pendingBreak.close)}); the next 10m close decides if it holds.`);
  const lastEv = m.events.at(-1);
  if (lastEv?.kind === "BREAK_FAILED") lines.push(`A break by ${lastEv.side} failed: the ${az(lastEv.startMs)} 10m candle closed back (${lastEv.closes.map(fmt).join(" → ")}).`);
  for (const side of ["BUYERS", "SELLERS"]) {
    const t = m.tests10m.filter((x) => x.defendedBy === side);
    if (!t.length) continue;
    const bt = m.bounceTrend[side];
    lines.push(`Midline tests (10m): ${side.toLowerCase()} defended ${t.length} time${t.length === 1 ? "" : "s"}${bt ? `, bounces ${bt.trend.toLowerCase()} (${bt.bounces.join(" → ")})` : ""}.`);
  }
  const lost = m.tests10m.filter((x) => x.lostBy).at(-1);
  if (lost) lines.push(`Last lost test: ${lost.lostBy.toLowerCase()} lost the midline on the ${az(lost.startMs)} 10m candle (close ${fmt(lost.close)}).`);
  for (const e of r.edges.slice(-3)) {
    if (e.kind === "SWEEP") lines.push(`${e.edge === "BOTTOM" ? "Bottom" : "Top"} swept by the ${az(e.startMs)} ${e.tf} candle (${fmt(e.extreme)}), closed back inside → ${e.defenders.toLowerCase()} defended the ${e.edge === "BOTTOM" ? "floor" : "ceiling"}.`);
    else lines.push(`${e.edge === "BOTTOM" ? "Bottom" : "Top"} broken and held, confirmed by the ${az(e.startMs)} 10m candle (closes ${e.closes.map(fmt).join(", ")}).`);
  }
  const c = r.candles10m;
  if (c.streak) lines.push(`10m candles: last ${c.streak.count} ${c.streak.color.toLowerCase()}${c.forming ? `; forming candle ${c.forming.color.toLowerCase()} ${c.forming.movePts > 0 ? "+" : ""}${c.forming.movePts} pts after ${c.forming.minutes} min (not completed)` : ""}.`);
  lines.push(r.base.building ? `Base: building (last ${r.base.bars} 10m bars overlap ${Math.round(r.base.overlap * 100)}%).` : "Base: none yet.");
  const e22 = r.levels.engine22.levels.filter((l) => l.at !== "INSIDE" || l.touched);
  if (e22.length) lines.push(`Engine 22: ${e22.map((l) => `${l.ratio ?? ""} ${fmt(l.price)}${l.touched ? " touched" : ""} (${l.at.toLowerCase()})`).join("; ")}.`);
  const e18 = r.levels.engine18.levels.filter((l) => l.state && l.state !== "UNDEFENDED");
  if (e18.length) lines.push(`Engine 18: ${e18.map((l) => `${String(l.level ?? "").toLowerCase()} ${fmt(l.price)} ${String(l.state).toLowerCase()}${l.defender ? ` by ${String(l.defender).toLowerCase()}` : ""}`).join("; ")}.`);
  return lines;
}

/**
 * Read the zone. Inputs: zone {low, high, midline?}, completed or raw bars (1m / 5m / 10m; 10m is built from 1m or 5m
 * when not given), price, now, optional visitStartMs, Engine 22 card, Engine 18 liquidity read.
 */
export function readZone({ zone = null, bars1m = [], bars5m = [], bars10m = [], price = null, now = null, visitStartMs = null,
  card = null, liquidity = null, config = READER_CONFIG } = {}) {
  const cfg = config;
  const base = { schema: READER_VERSION, describesOnly: true, neverCalls: true, asOfMs: now, asOf: fin(now) ? new Date(now).toISOString() : null };
  const z = zoneOf(zone);
  if (!z || !fin(now)) return { ...base, ok: false, reason: !z ? "NO_ZONE" : "NO_TIME", story: ["No zone to read."] };
  const b1 = completed(bars1m, "1m", now), b5 = completed(bars5m, "5m", now);
  let b10 = completed(bars10m, "10m", now);
  if (!b10.length) b10 = b5.length ? build10m(b5, 5 * MIN) : build10m(b1, MIN);
  const p = fin(price) ? price : b1.at(-1)?.close ?? b5.at(-1)?.close ?? b10.at(-1)?.close ?? null;
  const ep = episodeOf(b10, z, visitStartMs);
  const e10 = fin(ep.startMs) ? b10.filter((b) => b.startMs >= ep.startMs) : [];
  const e5 = fin(ep.startMs) ? b5.filter((b) => b.startMs >= ep.startMs) : [];
  const tests10m = midlineTests(e10, z, ep.approachSide, "10m", cfg);
  const tests5m = midlineTests(e5, z, ep.approachSide, "5m", cfg);
  const own = midlineHolder(e10, z, ep.approachSide, tests10m, cfg);
  const edges = [...edgeEvents(e10, z, "10m", cfg), ...edgeEvents(e5, z, "5m", cfg)].sort((a, b) => a.atMs - b.atMs);
  const r = {
    ...base, ok: true,
    zone: { low: z.low, high: z.high, midline: z.midline, width: r2(z.width), buffer: r2(z.buffer) },
    location: { price: p, where: whereIs(p, z, cfg) },
    episode: { startMs: ep.startMs, start: fin(ep.startMs) ? new Date(ep.startMs).toISOString() : null, approachSide: ep.approachSide, closes10m: e10.length },
    arrival: arrivalOf(b1, z, ep, cfg),
    midline: {
      holder: own.holder, run: own.run, pendingBreak: own.pendingBreak, events: own.events.slice(-cfg.maxEventsShown),
      defendedTests10m: own.defendedTests10m,
      closes10m: e10.slice(-cfg.showCloses10m).map((b) => ({ atMs: b.closeTimeMs, startMs: b.startMs, close: b.close, side: sideOf(b.close, z, cfg) })),
      tests10m: tests10m.slice(-cfg.maxEventsShown), tests5m: tests5m.slice(-cfg.maxEventsShown),
      bounceTrend: { BUYERS: bounceTrend(tests10m.filter((t) => t.defendedBy === "BUYERS"), cfg), SELLERS: bounceTrend(tests10m.filter((t) => t.defendedBy === "SELLERS"), cfg) },
      timeframe: cfg.ownershipTimeframe,
    },
    edges: edges.slice(-cfg.maxEventsShown),
    candles10m: candlesOf(b10, b1, now, cfg),
    base: baseOf(e10, z, cfg),
    levels: levelsOf(z, card, liquidity),
    negotiation: null,
    config: { acceptanceCloses: cfg.acceptanceCloses, defenseTestsToHold: cfg.defenseTestsToHold, heldBreakCloses: cfg.heldBreakCloses, holdBandPts: cfg.holdBandPts },
  };
  r.negotiation = negotiationOf(own, e10, z, r.base, cfg);
  r.story = storyOf(r);
  return r;
}
