// Engine 3 v8 — the cage + the strict code caller. LIVE: Engine 6 v2 reads this record (owner Dec 18).
// Rules: docs/engines/ENGINE3.md §00 (owner-locked Dec 18 2026, "the cage and the AI").
//
// LAYER 1 — THE CAGE (`cage()`): hard locks. Neither the code caller nor a future AI caller can break them.
//   1. at the zone (Engine 26's alarm);
//   2. (the Active Move lock was REMOVED by the owner Dec 20 15:18; the Active Move is still read for the AI)
//   2b. not in the direction of an Engine 22 Submicro wave 5 at its end (owner Dec 21 07:44);
//   3. fresh data (10m candles, zone, the whole visit in view, enough 30m history for the trend line) — else WAIT;
//   4. stops / size are Engine 8's (the Strategy 1 stop is only shown);
//   5. location: the latest 10m close inside the drawn zone and no more than 25% of the width past the midline;
//      AI-only exception (owner Dec 18 11:32): with the move, LONG while price holds just above the zone top inside the
//      approach buffer (mirror SHORT just below the bottom) — listed in `cage.aiExceptionCalls`, never used by the code caller;
//   6. trend line (owner 11:33 / 11:37 / 11:39): last completed 30m close above the 30m EMA10 -> no SHORT; below -> no LONG;
//   7. Engine 22 count OK (owner Dec 7: a killed count, or no Engine 22 read, stops all new trading).
// THE STRICT CODE CALLER (live version until the AI earns the job), completed 10m candles only (5m never decides):
//   - a side TAKES the midline (it was on the other side first, then a 10m close across) and the next 10m close HOLDS
//     -> that side owns the zone. Out of a NEGOTIATION (closes switching sides) a STRONG break candle is its own confirmation;
//   - OWNERSHIP LASTS THE WHOLE ZONE STORY, NO CLOCK INSIDE THE ZONE (owner Dec 21, ENGINE3.md §00 4b): lost only when the
//     other side takes and holds the midline, price reaches the next zone, Engine 22 kills the count, or price is away from
//     the zone for more than 2 hours. Leaving and coming back within 2 hours keeps the owner (never an old GO).
//     A GO ending with no fill or a GO blocked by a lock does NOT take ownership away;
//   - FIRST GO: right after the take + hold, a 10m close on the owner's side, inside the drawn zone, no more than 25% past the midline;
//   - LATER GOs while the side still owns the zone and no GO is live: a 10m close past the midline AND past the previous 10m
//     candle's low (SHORT) / high (LONG), same checks;
//   - A GO COUNTS ONLY AT THE MOMENT IT FORMS (owner Dec 18 11:26): it must form on the latest completed candle with the cage
//     passing; it is then written to the GO ledger (the caller keeps it between calls). A GO blocked at that moment, not seen live
//     when it formed (e.g. after a restart), or ended by any rule stays dead (the side keeps the zone; the next GO needs the
//     next qualifying candle).
//   - GO ends: the other side takes and holds the midline · price reaches the next zone · Engine 22's count killed ·
//     60 min with no fill of THIS GO. One wick or one 10m close against does not end it.
// LAYER 2 — the AI slot: `facts` (Engine 22 Submicro first) + `allowedCalls`. Not active.
// Entry is judged on the last completed 10m close; `entryArea` is published so Engine 6 / 8 check LIVE price before any fill.
// Engine 3 never reads Engine 4, never sets stops or targets, never routes orders. Pure: no network, no disk.

import { strategy1StopPrice } from "../../strategy1/strategy1Stop.js";
import { V8_CONFIG, V8_VERSION, V8_RECORD_SCHEMA } from "./config.js";
import { zoneBufferPoints } from "../v7/zoneBuffer.js";

const MIN = 60000, TEN = 10 * MIN, THIRTY = 30 * MIN;
const ON = new Set(["yes", "true", "on", "1"]);
/** Switch (default OFF). Shadow only: even ON, nothing reads this record for trading until Brian wires it in. */
export const engine3V8Enabled = (env = process.env) => ON.has(String(env?.ENGINE3_V8_ENABLED ?? "").trim().toLowerCase());

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const iso = (ms) => (fin(ms) ? new Date(ms).toISOString() : null);
const OPP = { LONG: "SHORT", SHORT: "LONG" };

/** Completed 10m candles, de-duplicated, sorted. Accepts startMs or time (s or ms). Malformed candles are dropped. */
export function norm10m(bars, now) {
  const m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    let s = num(b?.startMs ?? b?.time ?? b?.t);
    if (s === null || s <= 0) continue;
    if (s < 1e12) s *= 1000;
    if (s % TEN !== 0) continue; // not on a 10m boundary -> not a 10m candle
    const o = num(b?.open), h = num(b?.high), l = num(b?.low), c = num(b?.close);
    if ([o, h, l, c].some((x) => x === null) || h < l || c > h || c < l || o > h || o < l || s + TEN > now) continue;
    m.set(s, { startMs: s, closeTimeMs: s + TEN, open: o, high: h, low: l, close: c, volume: num(b?.volume) ?? 0 });
  }
  return [...m.values()].sort((a, b) => a.startMs - b.startMs);
}

export function zoneOf(g) {
  const low = num(g?.low), high = num(g?.high);
  if (low === null || high === null || !(high > low)) return null;
  const midline = num(g?.midline) ?? (low + high) / 2;
  return { low, high, midline, width: high - low, id: String(g?.id ?? g?.zoneId ?? `${low}-${high}`) };
}

/** Strategy 1 stop shown with every GO: the shared Strategy 1 rule (logic/strategy1/strategy1Stop.js) —
 *  11 points past the far edge of the zone (owner Dec 21), rounded outward to the tick. Same stop as Engine 26B. */
export function strategy1Stop(side, z, cfg = V8_CONFIG) {
  return strategy1StopPrice(side, z, { pointsPastEdge: cfg.strategy1StopPtsPastEdge, tick: cfg.tick });
}

/** The nearest other owner zone in the trade's direction. */
export function nextZone(side, z, zones) {
  const all = (Array.isArray(zones) ? zones : []).map(zoneOf).filter(Boolean);
  if (side === "LONG") return all.filter((x) => x.low > z.high).sort((a, b) => a.low - b.low)[0] ?? null;
  return all.filter((x) => x.high < z.low).sort((a, b) => b.high - a.high)[0] ?? null;
}

/** 30m trend line from completed 10m candles: complete 30m candles (3 x 10m), EMA of their closes. */
export function trendLine(bars10, cfg = V8_CONFIG) {
  const g = new Map();
  for (const b of bars10) { const k = Math.floor(b.startMs / THIRTY) * THIRTY; if (!g.has(k)) g.set(k, []); g.get(k).push(b); }
  const b30 = [...g.entries()].filter(([, x]) => x.length === 3).sort((a, b) => a[0] - b[0]).map(([k, x]) => ({ startMs: k, close: x.at(-1).close }));
  if (b30.length < cfg.trendMinBars30m) return { ok: false, reason: "NOT_ENOUGH_30M_HISTORY", bars30m: b30.length };
  const k = 2 / (cfg.trendEmaLen + 1);
  let ema = null;
  for (const b of b30) ema = ema === null ? b.close : ema + k * (b.close - ema);
  const last = b30.at(-1);
  const side = last.close > ema ? "ABOVE" : last.close < ema ? "BELOW" : "ON";
  return { ok: true, ema: r2(ema), len: cfg.trendEmaLen, last30mClose: last.close, last30mCloseTime: iso(last.startMs + THIRTY), side };
}

/** ES Active Move block from Engine 29's feed (latest.activeMove): { value, phase, reason, candleCloseUtc? }. */
export function readActiveMove(am, now = Date.now(), cfg = V8_CONFIG) {
  const value = String(am?.value ?? "UNKNOWN").toUpperCase();
  const phase = am?.phase ? String(am.phase).toUpperCase() : null;
  if (String(am?.feedStatus ?? "").toUpperCase() === "STALE") return { state: "UNKNOWN", value, phase, reason: "ENGINE29_FEED_STALE" };
  const closeMs = Date.parse(am?.candleCloseUtc ?? "");
  if (fin(closeMs) && now - closeMs > cfg.activeMoveMaxAgeMin * MIN) return { state: "UNKNOWN", value, phase, reason: "ACTIVE_MOVE_READING_TOO_OLD" };
  if (value !== "UP" && value !== "DOWN") {
    return { state: value === "NONE" ? "NOT_RUNNING" : "UNKNOWN", value, phase, reason: am?.reason ?? (value === "NONE" ? null : "NO_ACTIVE_MOVE_READING") };
  }
  const notRunning = phase ? cfg.activeMoveNotRunningPhases.includes(phase) : !cfg.activeMoveMissingPhaseIsRunning;
  return { state: notRunning ? "NOT_RUNNING" : value === "UP" ? "RUNNING_UP" : "RUNNING_DOWN", value, phase, reason: null };
}

const insideZone = (p, z) => fin(p) && p >= z.low && p <= z.high;
const withinLocation = (side, p, z, cfg) => {
  const lim = cfg.maxPastMidlinePctOfWidth * z.width;
  return side === "LONG" ? p <= z.midline + lim : p >= z.midline - lim;
};

/**
 * LAYER 1 — the cage at one moment. `price` = the latest completed 10m close.
 * @returns {{ ok, allowed: {LONG, SHORT}, aiExceptionCalls: string[], locks: Array<{name, pass, detail, side?}>, activeMove, trend }}
 */
export function cage({ z, price, atZone, healthy, health = [], activeMove, trend, engine22 = null, now = Date.now() }, cfg = V8_CONFIG) {
  const am = readActiveMove(activeMove, now, cfg);
  const e22 = engine22Status(engine22, cfg);
  const locks = [
    { name: "ENGINE22_COUNT_OK", pass: e22.ok, detail: e22.detail },
    { name: "AT_THE_ZONE", pass: !!atZone, detail: atZone ? "Engine 26: price at the zone" : "price is not at the zone" },
    { name: "FRESH_DATA", pass: !!healthy, detail: healthy ? "10m candles, zone and visit in view" : health.join(", ") },
    { name: "TREND_LINE_READY", pass: !!trend?.ok, detail: trend?.ok ? `30m EMA${trend.len} ${trend.ema}` : (trend?.reason ?? "no trend line") },
  ];
  // Owner Dec 20 15:18: the "never against a running ES Active Move" lock is REMOVED (Engine 6 removed it too).
  // The Active Move is still read: shown in the facts for the AI, and used by the AI-only hold-outside exception below.
  const lim = r2(cfg.maxPastMidlinePctOfWidth * (z?.width ?? 0));
  for (const side of ["LONG", "SHORT"]) {
    locks.push({ name: "NOT_AGAINST_30M_EMA", side, pass: !!trend?.ok && trend.side !== (side === "SHORT" ? "ABOVE" : "BELOW"),
      detail: trend?.ok ? `last 30m close ${trend.last30mClose} is ${trend.side} the 30m EMA${trend.len} ${trend.ema}` : "trend line not ready" });
    locks.push({ name: "LOCATION", side, pass: !!z && insideZone(price, z) && withinLocation(side, price, z, cfg),
      detail: z ? `10m close ${price}: inside ${z.low}–${z.high} and no more than ${lim} pts past the midline ${z.midline}` : "no zone" });
  }
  // Owner Dec 21 07:44 (live: GO LONG at 07:20 while Submicro W5 UP had already reached its 1.0 target -> price fell):
  // no new trade in the direction of a wave 5 that has reached its 1.0 target (or is marked complete). Waits for the correction.
  const w5 = wave5AtTarget(engine22);
  for (const side of ["LONG", "SHORT"]) {
    const blocks = w5.atTarget && w5.side === side;
    locks.push({ name: "NOT_AT_END_OF_WAVE5", side, pass: !blocks,
      detail: w5.atTarget ? `Engine 22 Submicro W5 ${w5.direction} ${w5.why} — no new ${w5.side}; wait for the correction` : (w5.detail ?? "not at the end of a wave 5") });
  }
  const base = locks.filter((l) => !l.side).every((l) => l.pass);
  const sideOk = (s) => base && locks.filter((l) => l.side === s).every((l) => l.pass);
  // AI-only exception (owner 11:32): with the move, holding just outside the zone inside the approach buffer.
  const aiExceptionCalls = [];
  if (base && z && fin(price)) {
    const buf = zoneBufferPoints(z.width) ?? 0;
    const ok = (s, name) => locks.find((l) => l.side === s && l.name === name)?.pass === true;
    // "with the move" = the Active Move RUNNING in that direction (owner 11:32), plus the 30m trend line on the same side
    if (price > z.high && price <= z.high + buf && am.state === "RUNNING_UP" && ok("LONG", "NOT_AGAINST_30M_EMA") && trend?.side === "ABOVE") aiExceptionCalls.push("LONG_HOLDING_ABOVE_ZONE");
    if (price < z.low && price >= z.low - buf && am.state === "RUNNING_DOWN" && ok("SHORT", "NOT_AGAINST_30M_EMA") && trend?.side === "BELOW") aiExceptionCalls.push("SHORT_HOLDING_BELOW_ZONE");
  }
  return { ok: base, allowed: { LONG: sideOk("LONG"), SHORT: sideOk("SHORT") }, aiExceptionCalls, activeMove: am, trend, engine22: e22, locks };
}

/** Wave 5 at its end (owner Dec 21): Submicro W5 marked complete, or its 1.0 (or higher) projection already touched. */
export function wave5AtTarget(engine22) {
  const sm = engine22?.submicro ?? null;
  if (!sm || String(sm.wave ?? "").toUpperCase() !== "W5") return { atTarget: false, detail: sm?.wave ? `Submicro ${sm.wave}` : "no Submicro read" };
  const direction = String(sm.direction ?? "").toUpperCase();
  const side = direction === "UP" ? "LONG" : direction === "DOWN" ? "SHORT" : null;
  if (!side) return { atTarget: false, detail: "W5 without a direction" };
  const hit = (Array.isArray(sm.levels) ? sm.levels : []).filter((l) => l?.touched === true && Number(l.ratio) >= 1).sort((a, b) => Number(b.ratio) - Number(a.ratio))[0] ?? null;
  if (sm.complete === true) return { atTarget: true, side, direction, why: "is complete" };
  if (hit) return { atTarget: true, side, direction, why: `reached its ${Number(hit.ratio)} target ${hit.price}` };
  return { atTarget: false, side, direction, detail: `W5 ${direction} has not reached its 1.0 target` };
}

/** Engine 22 count state for the cage: killed -> blocks; not read -> blocks (owner Dec 7) unless the setting says otherwise. */
export function engine22Status(engine22, cfg = V8_CONFIG) {
  if (engine22?.countKilled === true) return { ok: false, state: "KILLED", detail: `Engine 22 count killed${engine22?.reason ? ` (${engine22.reason})` : ""}` };
  if (engine22?.countKilled === false) return { ok: true, state: "OK", detail: "Engine 22 count OK" };
  return cfg.engine22MissingBlocks
    ? { ok: false, state: "NOT_READ", detail: `no Engine 22 read${engine22?.reason ? ` (${engine22.reason})` : ""} — owner Dec 7: no new trading` }
    : { ok: true, state: "NOT_READ", detail: "no Engine 22 read (no vote)" };
}

/** The entry area for a side: inside the drawn zone and no more than 25% past the midline. Engine 6 / 8 check LIVE price here. */
export function entryArea(side, z, cfg = V8_CONFIG) {
  const lim = cfg.maxPastMidlinePctOfWidth * z.width;
  return side === "LONG" ? { low: z.low, high: r2(Math.min(z.high, z.midline + lim)) } : { low: r2(Math.max(z.low, z.midline - lim)), high: z.high };
}

const overlaps = (b, z) => b.high >= z.low && b.low <= z.high;
const sideOf = (c, z, cfg) => (c > z.midline + cfg.holdBandPts ? "ABOVE" : c < z.midline - cfg.holdBandPts ? "BELOW" : "AT");
const holds = (side, c, z, cfg) => (side === "LONG" ? c >= z.midline - cfg.holdBandPts : c <= z.midline + cfg.holdBandPts);
const onSide = (side, c, z, cfg) => (side === "LONG" ? c > z.midline + cfg.holdBandPts : c < z.midline - cfg.holdBandPts);
/** Strong break (owner 11:29): full body in the break's direction, closing at least 15% of the width past the midline. */
export function strongBreak(side, b, z, cfg = V8_CONFIG) {
  const range = b.high - b.low, body = Math.abs(b.close - b.open);
  const past = side === "LONG" ? b.close - z.midline : z.midline - b.close;
  const dirOk = side === "LONG" ? b.close > b.open : b.close < b.open;
  return dirOk && range > 0 && body / range >= cfg.strongBreakMinBodyPctOfRange && past >= cfg.strongBreakPctOfWidth * z.width;
}
export const goKey = (z, side, startMs) => `${z.id}|${side}|${startMs}`;

/** The code caller's own checks for a GO on one completed 10m candle (the cage is checked when it forms). */
export function codeChecks(side, bar, z, cfg = V8_CONFIG) {
  const lim = r2(cfg.maxPastMidlinePctOfWidth * z.width);
  return [
    { name: "CLOSES_ON_OWNER_SIDE", pass: onSide(side, bar.close, z, cfg), detail: `10m close ${bar.close} vs midline ${z.midline}` },
    { name: "INSIDE_DRAWN_ZONE", pass: insideZone(bar.close, z), detail: `10m close ${bar.close} vs zone ${z.low}–${z.high}` },
    { name: "NEAR_MIDLINE", pass: withinLocation(side, bar.close, z, cfg), detail: `no more than ${lim} pts past the midline ${z.midline}` },
  ];
}
// A fill counts only for THIS GO and only if it happened inside the GO's 60-min window (a later fill cannot save an expired GO).
const filledThis = (fill, go, cfg = V8_CONFIG) => {
  if (!(fill && fill.filled === true && go && num(fill.goStartMs) === go.startMs)) return false;
  const at = num(fill.filledAtMs);
  return at !== null && at >= go.startMs && at <= go.startMs + cfg.goMaxNoFillMin * MIN;
};
const view10 = (b) => ({ start: iso(b.startMs), open: b.open, high: b.high, low: b.low, close: b.close });

/**
 * Engine 3 v8 decision.
 *   zone        the owner zone Engine 26 gives { low, high, midline?, id? }
 *   zones       all owner zones (only to find the next zone)
 *   bars10m     10m candles (completed ones are used). Must reach back before the zone visit started (else WAIT) and give
 *               at least 20 complete 30m candles for the trend line (~10 h; pass ~2 days).
 *   now         ms
 *   atZone      Engine 26's location alarm (boolean). When not given: the last 10m candle touches the zone +/- its buffer.
 *   activeMove  Engine 29 feed latest.activeMove { value, phase, reason, candleCloseUtc }
 *   engine22    { countKilled: boolean|null, submicro?: card } — killed ends a GO; the card is the AI's first read (shown)
 *   fill        { goStartMs, filled, filledAtMs } — counts only for the GO that started at goStartMs, filled inside its 60 min
 *   identity    { contract, candidateId, zoneId, visitId } from Engine 26 / the feed — passed through for Engine 6 (never inferred)
 *   ledger      GO ledger kept by the caller: [{ key, side, startMs, status: LIVE|BLOCKED|ENDED, reason, atMs }]
 *   market      shown only (ES Master, Live 10m, 1h...). Engine 6 owns those locks.
 * Returns the record; the caller appends `ledgerUpdates` to its ledger.
 */
export function decideV8({ zone = null, zones = [], bars10m = [], now = Date.now(), atZone = null, activeMove = null,
  engine22 = null, fill = null, ledger = [], market = null, identity = null } = {}, cfg = V8_CONFIG) {
  const z = zoneOf(zone);
  const bars = norm10m(bars10m, now);
  const last = bars.at(-1) ?? null;
  const health = [];
  if (!z) health.push("NO_ZONE");
  if (!last) health.push("NO_10M_CANDLES");
  else if (now - last.closeTimeMs > cfg.maxBarAgeMin * MIN) health.push("STALE_10M_CANDLES");

  // the zone story (owner Dec 21, §00 4b): the latest run of 10m candles touching the drawn zone, joined with earlier runs
  // when price was away from the zone for no more than cfg.awayFromZoneMaxMin (it remembers who owns the zone, never an
  // old GO). It must start inside the window we were given.
  let L = -1, S = -1;
  if (z && last) {
    for (let i = bars.length - 1; i >= 0; i--) if (overlaps(bars[i], z)) { L = i; break; }
    S = L;
    while (S > 0) {
      if (overlaps(bars[S - 1], z)) { S--; continue; }
      let p = S - 1;
      while (p >= 0 && !overlaps(bars[p], z)) p--;
      if (p < 0 || bars[S].startMs - bars[p].closeTimeMs > cfg.awayFromZoneMaxMin * MIN) break;
      S = p;
    }
    if (L >= 0 && S === 0) health.push("VISIT_START_NOT_IN_WINDOW");
  }
  const healthy = health.length === 0;
  const price = last?.close ?? null;
  const buf = z ? zoneBufferPoints(z.width) ?? 0 : 0;
  const atZoneNow = typeof atZone === "boolean" ? atZone : !!(z && last && last.high >= z.low - buf && last.low <= z.high + buf);
  const trend = last ? trendLine(bars, cfg) : { ok: false, reason: "NO_10M_CANDLES" };
  const cg = cage({ z, price, atZone: atZoneNow, healthy, health, activeMove, trend, engine22, now }, cfg);

  const base = { schema: V8_RECORD_SCHEMA, version: V8_VERSION, shadow: true, asOfMs: now, asOf: iso(now), healthy, health, zone: z, cage: cg,
    identity: { contract: identity?.contract ?? null, contractSource: identity?.contractSource ?? null, candidateId: identity?.candidateId ?? null, zoneId: identity?.zoneId ?? z?.id ?? null, visitId: identity?.visitId ?? null },
    lastCompleted10mCloseUtc: last ? iso(last.closeTimeMs) : null,
    ai: { slot: "EMPTY", note: "An AI caller may later read `facts` (Engine 22 Submicro first) and choose only from `allowedCalls` / `cage.aiExceptionCalls`; the cage is re-checked on its answer. Not active." } };
  const factsBase = { price, engine22: engine22 ?? null, activeMove: cg.activeMove, trend,
    market: market ? { ...market, note: "shown only — not Engine 3 locks (owner #960: ES Master 50–61 deferred; no range-day / Live 10m lock by default)" } : null };
  if (!healthy || L < 0) {
    return { ...base, call: "WAIT", reasons: [...health, ...(healthy ? ["NOT_AT_THE_ZONE"] : [])], go: { active: false }, entryOk: false,
      allowedCalls: ["WAIT"], ledgerUpdates: [], facts: { ...factsBase, last10m: bars.slice(-12).map(view10) } };
  }

  const book = new Map((Array.isArray(ledger) ? ledger : []).filter((e) => e && e.key).map((e) => [e.key, e]));
  const ledgerUpdates = [];
  const events = [];
  const arrived = sideOf(bars[S - 1].close, z, cfg);
  let lastSide = arrived === "AT" ? null : arrived;
  let owner = null, ownerSinceMs = null, pending = null, go = null, ended = null, lastChecks = null, negotiating = false;
  const fresh = { LONG: false, SHORT: false };
  const closesSides = [];
  let ownerHow = null;
  let goEndIdx = -1; // a later GO needs a candle after the one where the last GO ended
  const own = (side, b, how) => {
    owner = side; ownerSinceMs = b.closeTimeMs; ownerHow = how; fresh[side] = true; fresh[OPP[side]] = false;
    events.push({ atMs: b.closeTimeMs, type: "OWNS_MIDLINE", side, close: b.close, how });
  };
  // An Engine 22 kill while a side owns the zone is written to the ledger (keyed by when that ownership started) so the
  // zone stays lost on every later call, even when the kill clears (owner Dec 21, §00 4b).
  const zoneLostKey = (side, sinceMs) => `${z.id}|ZONE_LOST|${side}|${sinceMs}`;
  const zoneLostAt = () => { const e = owner ? book.get(zoneLostKey(owner, ownerSinceMs)) : null; return e ? num(e.atMs) : null; };
  const loseOwner = (atMs, why) => {
    if (owner) events.push({ atMs, type: "LOST_THE_ZONE", side: owner, reason: why });
    owner = null; ownerSinceMs = null; ownerHow = null; pending = null; fresh.LONG = fresh.SHORT = false;
  };
  // Ending a GO (owner Dec 21, §00 4b): the side keeps the zone, unless the GO ended because the zone or the count is gone.
  const KEEPS_ZONE = new Set(["NO_FILL_60_MIN", "OTHER_SIDE_TOOK_AND_HELD_MIDLINE"]);
  const endGo = (why, atMs, idx) => {
    ended = { side: go.side, startMs: go.startMs, endMs: atMs, reason: why };
    events.push({ atMs, type: "GO_ENDED", side: go.side, reason: why });
    go = null; goEndIdx = idx ?? goEndIdx;
    if (!KEEPS_ZONE.has(why)) loseOwner(atMs, why);
  };

  // A GO counts only at the moment it forms (latest candle, cage passing -> LIVE in the ledger) or if the ledger says LIVE.
  // One path for every GO (first or later). A dead GO stays dead; the side keeps the zone (§00 4b).
  const formGo = (side, b, i, isLast, how) => {
    const key = goKey(z, side, b.closeTimeMs), e = book.get(key);
    const mk = () => ({ key, side, startMs: b.closeTimeMs, startPrice: b.close, how });
    if (e?.status === "LIVE" || e?.status === "ENDED") {
      go = mk();
      events.push({ atMs: b.closeTimeMs, type: "GO", side, close: b.close, how });
      // lived, then ended: replayed so the end is shown, never revived
      if (e.status === "ENDED" && num(e.atMs) !== null && e.atMs <= b.closeTimeMs) endGo(e.reason ?? "ENDED_IN_LEDGER", e.atMs, i);
    } else if (e) {
      events.push({ atMs: b.closeTimeMs, type: "GO_DEAD", side, reason: e.reason, how });
      goEndIdx = i;
    } else if (isLast && cg.allowed[side]) {
      go = mk();
      events.push({ atMs: b.closeTimeMs, type: "GO", side, close: b.close, how });
      ledgerUpdates.push({ key, side, startMs: b.closeTimeMs, status: "LIVE", reason: "FORMED_WITH_CAGE_OK", atMs: now });
    } else {
      const reason = isLast ? `BLOCKED_BY_CAGE: ${cg.locks.filter((l) => !l.pass && (!l.side || l.side === side)).map((l) => l.name).join(", ")}` : "NOT_SEEN_LIVE_WHEN_IT_FORMED";
      events.push({ atMs: b.closeTimeMs, type: "GO_DEAD", side, reason, how });
      ledgerUpdates.push({ key, side, startMs: b.closeTimeMs, status: "BLOCKED", reason, atMs: now });
      goEndIdx = i;
    }
  };

  for (let i = S; i < bars.length; i++) {
    const b = bars[i], s = sideOf(b.close, z, cfg), isLast = i === bars.length - 1;
    const wasNegotiating = negotiating;
    // 1) confirmation of a pending take
    if (pending && i > pending.idx) {
      if (holds(pending.side, b.close, z, cfg)) { pending.held++; if (pending.held >= cfg.heldCloses) { own(pending.side, b, "TAKE_AND_HOLD"); pending = null; } }
      else { events.push({ atMs: b.closeTimeMs, type: "TAKE_FAILED", side: pending.side, close: b.close }); pending = null; }
    }
    // 2) a new take: a 10m close across the midline from the other side (a strong break out of a negotiation owns at once)
    const takeSide = s === "ABOVE" && lastSide === "BELOW" ? "LONG" : s === "BELOW" && lastSide === "ABOVE" ? "SHORT" : null;
    if (takeSide && takeSide !== owner) {
      events.push({ atMs: b.closeTimeMs, type: "TOOK_MIDLINE", side: takeSide, close: b.close });
      if (cfg.heldCloses <= 0) { pending = null; own(takeSide, b, "TAKE"); }
      else if (wasNegotiating && strongBreak(takeSide, b, z, cfg)) { pending = null; own(takeSide, b, "STRONG_BREAK_OUT_OF_NEGOTIATION"); }
      else pending = { side: takeSide, idx: i, held: 0 };
    }
    if (s !== "AT") { lastSide = s; closesSides.push(s); }
    // negotiation: inside the zone, the last N closes switched sides of the midline >= M times (a fresh ownership ends it)
    const w = closesSides.slice(-cfg.negotiationWindowCloses);
    let sw = 0;
    for (let k = 1; k < w.length; k++) if (w[k] !== w[k - 1]) sw++;
    const nowNeg = insideZone(b.close, z) && sw >= cfg.negotiationMinSwitches && ownerSinceMs !== b.closeTimeMs;
    if (nowNeg && !negotiating) events.push({ atMs: b.closeTimeMs, type: "NEGOTIATING", note: "Negotiation at the midline, big move likely soon" });
    negotiating = nowNeg;

    // 2b) the zone was lost to an Engine 22 kill (ledger) -> the owner is gone from that moment
    { const at = zoneLostAt(); if (at !== null && at <= b.closeTimeMs) { if (go) endGo("ENGINE22_COUNT_KILLED", at, i); loseOwner(at, "ENGINE22_COUNT_KILLED"); } }

    // 3) GO ends (candle rules + ends already written to the ledger)
    if (go) {
      const nz = nextZone(go.side, z, zones);
      const e = book.get(go.key);
      if (owner === OPP[go.side]) endGo("OTHER_SIDE_TOOK_AND_HELD_MIDLINE", b.closeTimeMs, i);
      else if (nz && (go.side === "LONG" ? b.high >= nz.low : b.low <= nz.high)) endGo("REACHED_NEXT_ZONE", b.closeTimeMs, i);
      else if (!filledThis(fill, go, cfg) && b.closeTimeMs - go.startMs >= cfg.goMaxNoFillMin * MIN) endGo("NO_FILL_60_MIN", b.closeTimeMs, i);
      else if (e && e.status === "ENDED" && num(e.atMs) !== null && e.atMs <= b.closeTimeMs) endGo(e.reason ?? "ENDED_IN_LEDGER", e.atMs, i);
    }

    if (!go && owner) {
      const nz = nextZone(owner, z, zones);
      if (nz && (owner === "LONG" ? b.high >= nz.low : b.low <= nz.high)) loseOwner(b.closeTimeMs, "REACHED_NEXT_ZONE");
    }

    // 4) GO start (§00 4b). FIRST GO: right after the take + hold, a close that passes the code checks.
    //    LATER GO: the side still owns the zone, no GO live, a close past the midline AND past the previous candle's low
    //    (SHORT) / high (LONG), after the candle where the last GO ended. Same checks, same formGo path.
    if (!go && owner && fresh[owner]) {
      const checks = codeChecks(owner, b, z, cfg);
      lastChecks = { side: owner, atMs: b.closeTimeMs, checks };
      if (checks.every((c) => c.pass)) { fresh[owner] = false; formGo(owner, b, i, isLast, ownerHow); }
    } else if (!go && owner && !fresh[owner] && i > goEndIdx && i > S && !pending && !negotiating) {
      const prev = bars[i - 1];
      const turned = owner === "SHORT" ? b.close < prev.low : b.close > prev.high;
      if (turned && onSide(owner, b.close, z, cfg)) {
        const checks = codeChecks(owner, b, z, cfg);
        lastChecks = { side: owner, atMs: b.closeTimeMs, checks, later: true };
        if (checks.every((c) => c.pass)) formGo(owner, b, i, isLast, "OWNER_STILL_HOLDS_ZONE");
      }
    }
  }

  // at "now": Engine 22 kill and the no-fill clock between candles — written to the ledger so the GO can never come back
  const endNow = (reason) => { ledgerUpdates.push({ key: go.key, side: go.side, startMs: go.startMs, status: "ENDED", reason, atMs: now }); endGo(reason, now, bars.length - 1); };
  // a GO the ledger already ended (e.g. by an Engine 22 kill between candles) stays dead, even if the kill has cleared
  if (go) { const e = book.get(go.key); if (e?.status === "ENDED" && num(e.atMs) !== null && e.atMs <= now) endGo(e.reason ?? "ENDED_IN_LEDGER", e.atMs, bars.length - 1); }
  { const at = zoneLostAt(); if (at !== null && at <= now) loseOwner(at, "ENGINE22_COUNT_KILLED"); }
  if (engine22?.countKilled === true && (go || owner)) {
    const side = owner, since = ownerSinceMs;
    if (go) endNow("ENGINE22_COUNT_KILLED");
    if (side) ledgerUpdates.push({ key: zoneLostKey(side, since), kind: "ZONE_LOST", side, startMs: since, status: "ZONE_LOST", reason: "ENGINE22_COUNT_KILLED", atMs: now });
    loseOwner(now, "ENGINE22_COUNT_KILLED");
  }
  if (go && !filledThis(fill, go, cfg) && now - go.startMs >= cfg.goMaxNoFillMin * MIN) endNow("NO_FILL_60_MIN");

  const reasons = [];
  if (pending) reasons.push(`WAITING_FOR_HOLD: ${pending.side} took the midline, needs ${cfg.heldCloses} more 10m close holding`);
  if (negotiating) reasons.push("NEGOTIATING: price is going back and forth at the midline — NEUTRAL, big move likely soon");
  if (!go) {
    if (!atZoneNow) reasons.push("NOT_AT_THE_ZONE");
    const hm = (ms) => (fin(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) + " AZ" : "?");
    const who = (s) => (s === "SHORT" ? "Sellers" : "Buyers");
    if (!owner && !pending) reasons.push("NO_SIDE_HAS_TAKEN_THE_MIDLINE");
    else if (owner && !fresh[owner]) reasons.push(`${who(owner)} own the zone since ${hm(ownerSinceMs)}; next GO ${owner} on a 10m close ${owner === "SHORT" ? `below the midline ${z.midline} and below the previous candle's low` : `above the midline ${z.midline} and above the previous candle's high`} (no more than ${r2(cfg.maxPastMidlinePctOfWidth * z.width)} pts past the midline)`);
    // why the owner's last candle was not a GO (first GO: any check so far; later GO: the latest candle only)
    const showChecks = owner && lastChecks && lastChecks.side === owner && (fresh[owner] || lastChecks.atMs === last.closeTimeMs);
    if (showChecks) for (const c of lastChecks.checks) if (!c.pass) reasons.push(`${lastChecks.side} not yet: ${c.name} — ${c.detail}`);
    // the latest GO event of the visit, as it really happened
    const lastGoEv = events.filter((e) => e.type === "GO_DEAD" || e.type === "GO_ENDED").at(-1);
    if (lastGoEv?.type === "GO_ENDED") reasons.push(`last GO ${lastGoEv.side} ended at ${hm(lastGoEv.atMs)} (${lastGoEv.reason})`);
    else if (lastGoEv) reasons.push(`last GO ${lastGoEv.side} at ${hm(lastGoEv.atMs)} was not taken (${lastGoEv.reason})`);
  }

  const call = go ? go.side : "WAIT";
  const entryOk = call !== "WAIT" && cg.allowed[call];
  const allowedCalls = ["WAIT", ...["LONG", "SHORT"].filter((s) => cg.allowed[s])];
  return {
    ...base,
    call,
    reasons: call === "WAIT" ? reasons : [go.how === "OWNER_STILL_HOLDS_ZONE"
        ? `GO ${call}: ${call === "LONG" ? "buyers" : "sellers"} still own the zone (since ${iso(ownerSinceMs)}) — 10m close past the midline and past the previous candle's ${call === "LONG" ? "high" : "low"}; the cage passed`
        : `GO ${call}: ${call === "LONG" ? "buyers" : "sellers"} took and held the midline; the cage passed when it formed`,
      ...(entryOk ? [] : [`no new entry now: ${cg.locks.filter((l) => !l.pass && (!l.side || l.side === call)).map((l) => l.name).join(", ")}`])],
    go: go ? { active: true, key: go.key, side: go.side, startMs: go.startMs, start: iso(go.startMs), startPrice: go.startPrice,
      how: go.how ?? null, ageMin: Math.round((now - go.startMs) / MIN), stopShown: strategy1Stop(go.side, z, cfg), lastEnded: ended } : { active: false, lastEnded: ended },
    entryArea: go ? entryArea(go.side, z, cfg) : null,
    entryOk,
    entryRule: "market at the GO while the cage allows the side; Engine 6 / 8 must check LIVE price is inside `entryArea` before any fill; size by the 40-pt rule (Engine 8)",
    allowedCalls,
    ledgerUpdates,
    facts: {
      ...factsBase,
      last10m: bars.slice(-12).map(view10),
      zoneRead: { visitStartMs: bars[S].startMs, atZoneNow, arrivedFrom: arrived === "ABOVE" ? "ABOVE_MIDLINE" : arrived === "BELOW" ? "BELOW_MIDLINE" : "AT_MIDLINE",
        owner, ownerSinceMs, pending: pending ? { side: pending.side, held: pending.held } : null, negotiating,
        ownerSince: iso(ownerSinceMs),
        priceVsMidline: r2(price - z.midline), half: price > z.midline ? "TOP" : price < z.midline ? "BOTTOM" : "MIDLINE", lastChecks },
      events: events.slice(-15).map((e) => ({ ...e, at: iso(e.atMs) })),
    },
  };
}
