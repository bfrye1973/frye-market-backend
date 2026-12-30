// Engine 3 v8 — the cage + the strict code caller. LIVE: Engine 6 v2 reads this record (owner Dec 18).
// Rules: docs/engines/ENGINE3.md §00 (owner-locked Dec 18 2026, "the cage and the AI").
//
// LAYER 1 — THE CAGE (`cage()`): hard locks. Neither the code caller nor the AI caller can break them.
//   1. at the zone (Engine 26's alarm);
//   2. fresh data (10m candles, zone, the whole visit in view, enough 1h history) — else WAIT;
//   3. Engine 22 count OK (killed or not read = no new trade, either side);
//   4. 10m EMA side: the last 10m close below the 10m EMA10 for a SHORT, above it for a LONG (owner Dec 21 14:22);
//   5. location: the last 10m close inside the drawn zone with room left to the far edge;
//   5b. midline side (owner Dec 30 13:10): the last 10m close below the midline for a SHORT, above it for a LONG;
//   6. 1h EMA10 (owner Dec 21 13:53 and 18:44, replaces the 30m EMA10): after 10 straight 1h closes above it no SHORT, below it no
//      LONG; off on the first 1h close on the other side, until a new run of 10. Only a fast move: on average 20 pts away from the EMA10;
//   7. end of wave 5 (owner Dec 21 07:44, 14:14-14:17): no trade in its direction, and none against it until one 1h close
//      on the other side of the 1h EMA10 after the target was reached ("if not u will get chopped out").
//   8. after a closed trade (owner Dec 22 09:36): no call until price hits the midline and a side wins it (afterClose.js).
//   AI-only exception (owner Dec 18 11:32): holding just outside the zone with a running move (`cage.aiExceptionCalls`).
// THE CODE CALLER (docs/engines/ENGINE3.md §00 4c, owner Dec 21 14:11-14:27, midline side Dec 30). A GO is a CONFIRMATION on the
// trade's side of the midline (price does not have to touch the midline first):
//   0. the 10m close is below the midline for a SHORT, above it for a LONG (cage lock 5b);
//   1. the 10m close is on the trade's side of the 10m EMA10;
//   2. that 10m candle closes past the previous 10m candle's low (SHORT) / high (LONG) with a full body;
//   3. the next 5m candle closes further the same way. The 10m picks the side; the 5m only confirms it.
//   - No GO and no entry while NEGOTIATING (owner Dec 21 12:37).
//   - The GO's start is the 10m close (`startMs`); it forms when the 5m candle closes (`confirmedAtMs`).
//   - A GO COUNTS ONLY AT THE MOMENT IT FORMS (owner Dec 18 11:26): before the next 10m close, with the cage passing; it is written
//     to the GO ledger. Blocked then, not seen live, or ended = dead for good.
//   - GO ends: the other side takes and holds the midline after it started · an opposite GO forms · the next zone · Engine 22
//     kill · 60 min with no fill · the trade closed after it started. One wick or one 10m close against does not end it (but it stops new entries, lock 4).
//   - Who owns the zone (take + hold of the midline) is still read for the whole zone story (§00 4b): shown, used for the GO end
//     above and for the AI's facts. It no longer starts a GO.
// LAYER 2 — the AI slot: `facts` (Engine 22 Submicro first) + `allowedCalls`. Not active.
// Entry is judged on the last completed 10m close; `entryArea` is published so Engine 6 / 8 check LIVE price before any fill.
// Engine 3 never reads Engine 4, never sets stops or targets, never routes orders. Pure: no network, no disk.

import { strategy1StopPrice } from "../../strategy1/strategy1Stop.js";
import { V8_CONFIG, V8_VERSION, V8_RECORD_SCHEMA } from "./config.js";
import { zoneBufferPoints } from "../v7/zoneBuffer.js";
import { afterClose, afterCloseAllows, AFTER_CLOSE_LOCK } from "./afterClose.js";

const MIN = 60000, FIVE = 5 * MIN, TEN = 10 * MIN, HOUR = 60 * MIN;
const ON = new Set(["yes", "true", "on", "1"]);
/** Switch (default OFF). Shadow only: even ON, nothing reads this record for trading until Brian wires it in. */
export const engine3V8Enabled = (env = process.env) => ON.has(String(env?.ENGINE3_V8_ENABLED ?? "").trim().toLowerCase());

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const iso = (ms) => (fin(ms) ? new Date(ms).toISOString() : null);
const OPP = { LONG: "SHORT", SHORT: "LONG" };

/** Completed candles of one size, de-duplicated, sorted. Accepts startMs or time (s or ms). Malformed candles are dropped. */
function normCandles(bars, now, size) {
  const m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    let s = num(b?.startMs ?? b?.time ?? b?.t);
    if (s === null || s <= 0) continue;
    if (s < 1e12) s *= 1000;
    if (s % size !== 0) continue; // not on this size's boundary -> not a candle of this size
    const o = num(b?.open), h = num(b?.high), l = num(b?.low), c = num(b?.close);
    if ([o, h, l, c].some((x) => x === null) || h < l || c > h || c < l || o > h || o < l || s + size > now) continue;
    m.set(s, { startMs: s, closeTimeMs: s + size, open: o, high: h, low: l, close: c, volume: num(b?.volume) ?? 0 });
  }
  return [...m.values()].sort((a, b) => a.startMs - b.startMs);
}
export const norm10m = (bars, now) => normCandles(bars, now, TEN);
export const norm5m = (bars, now) => normCandles(bars, now, FIVE);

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

/** 1h trend from completed 10m candles: 1h closes (the hour's last 10m candle), EMA10 of them, and the fast-move rule: cfg.trendRunCloses
 *  closes in a row on one side, on average cfg.trendMinAvgGapPts away from the EMA. lastAboveMs / lastBelowMs = the latest 1h
 *  close on each side (the wave 5 turn reads them). */
export function trendLine(bars10, cfg = V8_CONFIG) {
  const b1h = bars10.filter((b) => b.closeTimeMs % HOUR === 0);
  if (b1h.length < cfg.trendMinBars1h) return { ok: false, reason: "NOT_ENOUGH_1H_HISTORY", bars1h: b1h.length };
  const k = 2 / (cfg.trendEmaLen + 1);
  let ema = null, side = null, run = 0, active = null, avgGap = null, lastAboveMs = null, lastBelowMs = null;
  const gaps = [];
  for (const b of b1h) {
    ema = ema === null ? b.close : ema + k * (b.close - ema);
    const s = b.close > ema ? "ABOVE" : b.close < ema ? "BELOW" : "ON";
    run = s === side ? run + 1 : 1;
    side = s;
    if (s === "ABOVE") lastAboveMs = b.closeTimeMs; else if (s === "BELOW") lastBelowMs = b.closeTimeMs;
    gaps.push(Math.abs(b.close - ema));
    const g = gaps.slice(-Math.min(run, cfg.trendRunCloses));
    avgGap = g.reduce((a, x) => a + x, 0) / g.length;
    if (active && s !== "ON" && s !== active) active = null;
    if (s !== "ON" && run >= cfg.trendRunCloses && avgGap >= cfg.trendMinAvgGapPts) active = s;
  }
  const last = b1h.at(-1);
  return { ok: true, ema: r2(ema), len: cfg.trendEmaLen, last1hClose: last.close, last1hCloseTime: iso(last.closeTimeMs), side, runCloses: run, avgGapPts: r2(avgGap), lastAboveMs, lastBelowMs,
    blocks: active === "ABOVE" ? "SHORT" : active === "BELOW" ? "LONG" : null };
}

/** The 10m EMA10 at every completed 10m candle (same order as the candles). */
export function ema10m(bars10, cfg = V8_CONFIG) {
  const k = 2 / (cfg.confirmEmaLen + 1);
  let e = null;
  return bars10.map((b) => (e = e === null ? b.close : e + k * (b.close - e)));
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
/** The one midline-side rule (owner Dec 30 2026, §00 4c item 0): SHORT below the midline, LONG above it. On it = neither. */
export const onMidlineSide = (side, p, z) => fin(p) && !!z && (side === "SHORT" ? p < z.midline : p > z.midline);
/** Room to the far edge (never more than half of a thin zone). */
const roomPts = (z, cfg) => Math.min(cfg.minRoomPts, z.width / 2);
const hasRoom = (side, p, z, cfg) => (side === "LONG" ? z.high - p >= roomPts(z, cfg) : p - z.low >= roomPts(z, cfg));

/**
 * LAYER 1 — the cage at one moment. `price` = the latest completed 10m close.
 * @returns {{ ok, allowed: {LONG, SHORT}, aiExceptionCalls: string[], locks: Array<{name, pass, detail, side?}>, activeMove, trend }}
 */
export function cage({ z, price, atZone, healthy, health = [], activeMove, trend, ema = null, engine22 = null, afterTrade = null, now = Date.now() }, cfg = V8_CONFIG) {
  const am = readActiveMove(activeMove, now, cfg);
  const e22 = engine22Status(engine22, cfg);
  const locks = [
    { name: "ENGINE22_COUNT_OK", pass: e22.ok, detail: e22.detail },
    { name: "AT_THE_ZONE", pass: !!atZone, detail: atZone ? "Engine 26: price at the zone" : "price is not at the zone" },
    { name: "FRESH_DATA", pass: !!healthy, detail: healthy ? "10m candles, zone and visit in view" : health.join(", ") },
    { name: "TREND_LINE_READY", pass: !!trend?.ok, detail: trend?.ok ? `1h EMA${trend.len} ${trend.ema}` : (trend?.reason ?? "no trend line") },
  ];
  // Owner Dec 20 15:18: the "never against a running ES Active Move" lock is REMOVED (Engine 6 removed it too).
  // The Active Move is still read: shown in the facts for the AI, and used by the AI-only hold-outside exception below.
  const w5 = wave5AtTarget(engine22);
  for (const side of ["LONG", "SHORT"]) {
    locks.push({ name: "RIGHT_SIDE_OF_10M_EMA", side, pass: fin(ema) && fin(price) && (side === "SHORT" ? price < ema : price > ema),
      detail: fin(ema) ? `last 10m close ${price} vs the 10m EMA${cfg.confirmEmaLen} ${r2(ema)}` : "10m EMA not ready" });
    locks.push({ name: "LOCATION", side, pass: !!z && insideZone(price, z) && hasRoom(side, price, z, cfg),
      detail: z ? `10m close ${price}: inside ${z.low}–${z.high} with at least ${r2(roomPts(z, cfg))} pts to the far edge` : "no zone" });
    locks.push({ name: "RIGHT_SIDE_OF_MIDLINE", side, pass: onMidlineSide(side, price, z),
      detail: z ? `10m close ${price} vs the midline ${z.midline}: SHORT only below it, LONG only above it` : "no zone" });
    locks.push({ name: "NOT_AGAINST_1H_EMA", side, pass: !!trend?.ok && trend.blocks !== side,
      detail: trend?.ok ? `last 1h close ${trend.last1hClose} is ${trend.side} the 1h EMA${trend.len} ${trend.ema} (${trend.runCloses} in a row, ${trend.avgGapPts} pts away on average; a fast move is ${cfg.trendRunCloses} in a row and ${cfg.trendMinAvgGapPts} pts); the rule blocks ${trend.blocks ?? "nothing"}` : "1h line not ready" });
    // Wave 5 at its target (owner Dec 21): nothing in its direction; against it only once a 1h candle has closed across the
    // 1h EMA10 since the target was reached. One such close is enough: the block does not come back (owner 18:42). No touch time:
    // the latest 1h close decides.
    locks.push({ name: "NOT_AT_END_OF_WAVE5", side, pass: !(w5.atTarget && w5.side === side),
      detail: w5.atTarget ? `Engine 22 Submicro W5 ${w5.direction} ${w5.why} — no new ${w5.side}; wait for the correction` : (w5.detail ?? "not at the end of a wave 5") });
    const acrossMs = w5.side === "LONG" ? trend?.lastBelowMs : trend?.lastAboveMs;
    const turned = !!trend?.ok && (fin(w5.atTargetMs) ? fin(acrossMs) && acrossMs > w5.atTargetMs : trend.side === (w5.side === "LONG" ? "BELOW" : "ABOVE"));
    locks.push({ name: "WAVE5_NEEDS_1H_TURN", side, pass: !(w5.atTarget && w5.side === OPP[side]) || turned,
      detail: w5.atTarget ? `W5 ${w5.direction} is almost done: a ${OPP[w5.side]} ${turned ? "is open, a 1h candle closed" : "waits for a 1h close"} ${w5.side === "LONG" ? "below" : "above"} the 1h EMA10` : "no wave 5 at its end" });
    locks.push({ name: AFTER_CLOSE_LOCK, side, pass: afterCloseAllows(afterTrade, side), detail: afterTrade?.detail ?? "no trade list given: the rule is not applied" });
  }
  const base = locks.filter((l) => !l.side).every((l) => l.pass);
  const sideOk = (s) => base && locks.filter((l) => l.side === s).every((l) => l.pass);
  // AI-only exception (owner 11:32): with the move, holding just outside the zone inside the approach buffer.
  const aiExceptionCalls = [];
  if (base && z && fin(price)) {
    const buf = zoneBufferPoints(z.width) ?? 0;
    const ok = (s, name) => locks.find((l) => l.side === s && l.name === name)?.pass === true;
    // "with the move" = the Active Move RUNNING in that direction (owner 11:32), plus the last 1h close on the same side of the 1h EMA10
    if (price > z.high && price <= z.high + buf && am.state === "RUNNING_UP" && ok("LONG", "NOT_AT_END_OF_WAVE5") && ok("LONG", AFTER_CLOSE_LOCK) && trend?.side === "ABOVE") aiExceptionCalls.push("LONG_HOLDING_ABOVE_ZONE");
    if (price < z.low && price >= z.low - buf && am.state === "RUNNING_DOWN" && ok("SHORT", "NOT_AT_END_OF_WAVE5") && ok("SHORT", AFTER_CLOSE_LOCK) && trend?.side === "BELOW") aiExceptionCalls.push("SHORT_HOLDING_BELOW_ZONE");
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
  // when its first 1.0-or-higher target was touched (Engine 22's own touch time)
  const times = (Array.isArray(sm.levels) ? sm.levels : []).filter((l) => l?.touched === true && Number(l.ratio) >= 1).map((l) => Date.parse(l.touchedAt ?? "")).filter(fin);
  const atTargetMs = times.length ? Math.min(...times) : null;
  if (sm.complete === true) return { atTarget: true, side, direction, atTargetMs, why: "is complete" };
  if (hit) return { atTarget: true, side, direction, atTargetMs, why: `reached its ${Number(hit.ratio)} target ${hit.price}` };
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

/** The entry area for a side: from the midline (one tick past it) toward the far edge, with room left to that edge. Engine 6 / 8 check LIVE price here. */
export function entryArea(side, z, cfg = V8_CONFIG) {
  const room = roomPts(z, cfg);
  return side === "LONG" ? { low: r2(z.midline + cfg.tick), high: r2(z.high - room) } : { low: r2(z.low + room), high: r2(z.midline - cfg.tick) };
}

const overlaps = (b, z) => b.high >= z.low && b.low <= z.high;
const sideOf = (c, z, cfg) => (c > z.midline + cfg.holdBandPts ? "ABOVE" : c < z.midline - cfg.holdBandPts ? "BELOW" : "AT");
const holds = (side, c, z, cfg) => (side === "LONG" ? c >= z.midline - cfg.holdBandPts : c <= z.midline + cfg.holdBandPts);
/** Strong break (owner 11:29): full body in the break's direction, closing at least 15% of the width past the midline. */
export function strongBreak(side, b, z, cfg = V8_CONFIG) {
  const range = b.high - b.low, body = Math.abs(b.close - b.open);
  const past = side === "LONG" ? b.close - z.midline : z.midline - b.close;
  const dirOk = side === "LONG" ? b.close > b.open : b.close < b.open;
  return dirOk && range > 0 && body / range >= cfg.strongBreakMinBodyPctOfRange && past >= cfg.strongBreakPctOfWidth * z.width;
}
export const goKey = (z, side, startMs) => `${z.id}|${side}|${startMs}`;

/**
 * CONFIRMATION on one completed 10m candle (owner Dec 21 14:11-14:27, ENGINE3.md §00 4c). `next5` = the completed 5m candle that
 * opened at this 10m close, or null while it has not closed.
 * @returns {{ side, checks, waiting5m, confirmed }} side = the side of the 10m EMA the close is on
 */
export function confirmation(b, prev, ema, next5, cfg = V8_CONFIG) {
  const side = !fin(ema) || b.close === ema ? null : b.close < ema ? "SHORT" : "LONG";
  // The previous candle must be the one right before this one: a missing candle (or the halt) is never bridged.
  if (!side || !prev || prev.closeTimeMs !== b.startMs) return { side, checks: [], waiting5m: false, confirmed: false };
  const S = side === "SHORT", range = b.high - b.low, body = S ? b.open - b.close : b.close - b.open;
  const checks = [
    { name: "TURN_CANDLE", pass: S ? b.close < prev.low : b.close > prev.high, detail: `10m close ${b.close} vs the previous candle's ${S ? `low ${prev.low}` : `high ${prev.high}`}` },
    { name: "FULL_BODY", pass: range > 0 && body / range >= cfg.confirmMinBodyPctOfRange, detail: `body ${range > 0 ? Math.round(Math.max(0, body) / range * 100) : 0}% of the candle` },
    { name: "FOLLOW_THROUGH_5M", pass: !!next5 && (S ? next5.close < b.close : next5.close > b.close), detail: next5 ? `next 5m close ${next5.close} vs the 10m close ${b.close}` : "the next 5m candle has not closed yet" },
  ];
  const tenOk = checks[0].pass && checks[1].pass;
  return { side, checks, waiting5m: tenOk && !next5, confirmed: tenOk && checks[2].pass };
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
 *               at least 20 completed 1h closes for the trend line (~20 h; pass ~2 days).
 *   bars5m      5m candles (completed ones are used): the one after a 10m close confirms it. None = no GO can form.
 *   now         ms
 *   atZone      Engine 26's location alarm (boolean). When not given: the last 10m candle touches the zone +/- its buffer.
 *   activeMove  Engine 29 feed latest.activeMove { value, phase, reason, candleCloseUtc }
 *   engine22    { countKilled: boolean|null, submicro?: card } — killed ends a GO; the card is the AI's first read (shown)
 *   fill        { goStartMs, filled, filledAtMs } — counts only for the GO that started at goStartMs, filled inside its 60 min
 *   lastTrade   lastTradeFrom(journal trades) (afterClose.js): after it closes, no call until the midline reaction. null = rule off
 *   identity    { contract, candidateId, zoneId, visitId } from Engine 26 / the feed — passed through for Engine 6 (never inferred)
 *   ledger      GO ledger kept by the caller: [{ key, side, startMs, status: LIVE|BLOCKED|ENDED, reason, atMs }]
 *   market      shown only (ES Master, Live 10m, 1h...). Engine 6 owns those locks.
 * Returns the record; the caller appends `ledgerUpdates` to its ledger.
 */
export function decideV8({ zone = null, zones = [], bars10m = [], bars5m = [], now = Date.now(), atZone = null, activeMove = null,
  engine22 = null, fill = null, lastTrade = null, ledger = [], market = null, identity = null } = {}, cfg = V8_CONFIG) {
  const z = zoneOf(zone);
  const bars = norm10m(bars10m, now);
  const emas = ema10m(bars, cfg);
  const five = norm5m(bars5m, now), fiveAt = new Map(five.map((b) => [b.startMs, b]));
  const book = new Map((Array.isArray(ledger) ? ledger : []).filter((e) => e && e.key).map((e) => [e.key, e]));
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
  const after = afterClose({ lastTrade, z, ten: bars, five, storyStartMs: S >= 0 ? bars[S].startMs : null, book, now, holdBandPts: cfg.holdBandPts });
  const cg = cage({ z, price, atZone: atZoneNow, healthy, health, activeMove, trend, ema: emas.at(-1) ?? null, engine22, afterTrade: after, now }, cfg);

  const base = { schema: V8_RECORD_SCHEMA, version: V8_VERSION, shadow: true, asOfMs: now, asOf: iso(now), healthy, health, zone: z, cage: cg,
    identity: { contract: identity?.contract ?? null, contractSource: identity?.contractSource ?? null, candidateId: identity?.candidateId ?? null, zoneId: identity?.zoneId ?? z?.id ?? null, visitId: identity?.visitId ?? null },
    lastCompleted10mCloseUtc: last ? iso(last.closeTimeMs) : null,
    ai: { slot: "EMPTY", note: "An AI caller may later read `facts` (Engine 22 Submicro first) and choose only from `allowedCalls` / `cage.aiExceptionCalls`; the cage is re-checked on its answer. Not active." } };
  const factsBase = { price, engine22: engine22 ?? null, activeMove: cg.activeMove, trend, ema10m: r2(emas.at(-1)),
    afterTrade: { state: after.state, winner: after.winner, detail: after.detail, tradeId: after.tradeId, closedAt: iso(after.closedAtMs), hitAt: iso(after.hitAtMs), wonAt: iso(after.wonAtMs) },
    market: market ? { ...market, note: "shown only — not Engine 3 locks (owner #960: ES Master 50–61 deferred; no range-day / Live 10m lock by default)" } : null };
  const ledgerUpdates = [...after.updates];
  // The one place an end is written (once per GO), and the one way to end every open GO in every zone (side: only that side).
  const saveEnd = ({ key, side, startMs }, reason, atMs) => {
    if (book.get(key)?.status === "ENDED") return;
    const dead = { key, side, startMs, status: "ENDED", reason, atMs };
    ledgerUpdates.push(dead); book.set(key, dead);
  };
  const endAllOpen = (reason, atMs, side = null) => { for (const e of [...book.values()]) if (e.status === "LIVE" && (!side || e.side === side)) saveEnd(e, reason, atMs); };
  // Engine 22 kill (owner Dec 7 / Dec 21 13:15 "we can't take a trade. It doesn't matter what side we're on"): every open GO,
  // in every zone, is ended in the ledger at once (dead for good), also while price is away from its zone or the data is not
  // healthy. The cage blocks every new GO, both sides, while the count is killed.
  if (engine22?.countKilled === true) endAllOpen("ENGINE22_COUNT_KILLED", now);
  // A GO from before the trade closed is finished with it: the next call has to form after the midline reaction (owner Dec 22).
  if (fin(after.closedAtMs)) for (const e of [...book.values()]) if (e.status === "LIVE" && e.startMs < after.closedAtMs) saveEnd(e, "TRADE_CLOSED", Math.min(after.closedAtMs, now));
  if (!healthy || L < 0) {
    return { ...base, call: "WAIT", reasons: [...health, ...(healthy ? ["NOT_AT_THE_ZONE"] : [])], go: { active: false }, entryOk: false,
      allowedCalls: ["WAIT"], ledgerUpdates, facts: { ...factsBase, last10m: bars.slice(-12).map(view10) } };
  }

  const events = [];
  const arrived = sideOf(bars[S - 1].close, z, cfg);
  let lastSide = arrived === "AT" ? null : arrived;
  let owner = null, ownerSinceMs = null, lastHeldMs = null, pending = null, go = null, ended = null, lastChecks = null, negotiating = false;
  const closesSides = [];
  const own = (side, b, how) => {
    if (owner !== side) { owner = side; ownerSinceMs = b.closeTimeMs; }
    lastHeldMs = b.closeTimeMs; // the owner proved it again (take + hold / strong break); ownerSinceMs stays the first time
    closesSides.length = 0; // a take + hold or a strong break ends the negotiation: count crossings from here
    events.push({ atMs: b.closeTimeMs, type: "OWNS_MIDLINE", side, close: b.close, how });
  };
  const loseOwner = (atMs, why) => {
    if (owner) events.push({ atMs, type: "LOST_THE_ZONE", side: owner, reason: why });
    owner = null; ownerSinceMs = null; lastHeldMs = null; pending = null;
  };
  // Ending a GO (owner Dec 21, §00 4b): the side keeps the zone; only reaching the next zone ends it. An Engine 22 kill
  // ends the GO and blocks every new trade (the cage), but does not change who owns the zone (owner 13:15).
  const LOSES_ZONE = new Set(["REACHED_NEXT_ZONE"]);
  // Every end is written to the ledger, whatever the reason: a dead GO never depends on the candles or the zone list being
  // read the same way again next cycle.
  const endGo = (why, atMs) => {
    saveEnd(go, why, atMs);
    ended = { side: go.side, startMs: go.startMs, endMs: atMs, reason: why };
    events.push({ atMs, type: "GO_ENDED", side: go.side, reason: why });
    go = null;
    if (LOSES_ZONE.has(why)) loseOwner(atMs, why);
  };

  // A GO counts only at the moment it forms (latest candle, cage passing -> LIVE in the ledger) or if the ledger says LIVE.
  // One path for every GO. A dead GO stays dead; the next GO needs the next confirmation.
  const formGo = (side, b, isLast, next5) => {
    const how = "CONFIRMATION_10M_EMA";
    const key = goKey(z, side, b.closeTimeMs), e = book.get(key);
    const mk = () => ({ key, side, startMs: b.closeTimeMs, startPrice: b.close, confirmedAtMs: b.closeTimeMs + FIVE, how });
    // an opposite GO that really formed ends the open one
    const start = () => { if (go) endGo("OPPOSITE_GO_FORMED", b.closeTimeMs + FIVE); go = mk(); events.push({ atMs: b.closeTimeMs + FIVE, type: "GO", side, close: b.close, how }); };
    if (e?.status === "LIVE" || e?.status === "ENDED") {
      start();
      // lived, then ended: replayed so the end is shown, never revived
      if (e.status === "ENDED" && num(e.atMs) !== null && e.atMs <= b.closeTimeMs + FIVE) endGo(e.reason ?? "ENDED_IN_LEDGER", e.atMs);
    } else if (e) {
      events.push({ atMs: b.closeTimeMs + FIVE, type: "GO_DEAD", side, reason: e.reason, how });
    } else if (isLast && cg.allowed[side] && insideZone(next5?.close, z)) {
      start();
      endAllOpen("OPPOSITE_GO_FORMED", b.closeTimeMs + FIVE, OPP[side]); // also one still open in another zone
      ledgerUpdates.push({ key, side, startMs: b.closeTimeMs, status: "LIVE", reason: "FORMED_WITH_CAGE_OK", atMs: now });
    } else {
      const failed = cg.locks.filter((l) => !l.pass && (!l.side || l.side === side)).map((l) => l.name);
      const reason = isLast ? `BLOCKED_BY_CAGE: ${(failed.length ? failed : ["5M_CLOSE_OUTSIDE_ZONE"]).join(", ")}` : "NOT_SEEN_LIVE_WHEN_IT_FORMED";
      events.push({ atMs: b.closeTimeMs + FIVE, type: "GO_DEAD", side, reason, how });
      ledgerUpdates.push({ key, side, startMs: b.closeTimeMs, status: "BLOCKED", reason, atMs: now });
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
    // also when the owner takes it back: its hold or strong break ends the negotiation the same way
    if (takeSide) {
      events.push({ atMs: b.closeTimeMs, type: "TOOK_MIDLINE", side: takeSide, close: b.close });
      if (cfg.heldCloses <= 0) { pending = null; own(takeSide, b, "TAKE"); }
      else if (wasNegotiating && strongBreak(takeSide, b, z, cfg)) { pending = null; own(takeSide, b, "STRONG_BREAK_OUT_OF_NEGOTIATION"); }
      else pending = { side: takeSide, idx: i, held: 0 };
    }
    if (s !== "AT") { lastSide = s; closesSides.push(s); }
    // negotiation: inside the zone, the last N closes switched sides of the midline >= M times since a side last took and held it
    const w = closesSides.slice(-cfg.negotiationWindowCloses);
    let sw = 0;
    for (let k = 1; k < w.length; k++) if (w[k] !== w[k - 1]) sw++;
    const nowNeg = insideZone(b.close, z) && sw >= cfg.negotiationMinSwitches;
    if (nowNeg && !negotiating) events.push({ atMs: b.closeTimeMs, type: "NEGOTIATING", note: "Negotiation at the midline, big move likely soon" });
    negotiating = nowNeg;

    // 3) GO ends (candle rules + ends already written to the ledger)
    if (go) {
      const nz = nextZone(go.side, z, zones);
      const e = book.get(go.key);
      if (owner === OPP[go.side] && lastHeldMs > go.startMs) endGo("OTHER_SIDE_TOOK_AND_HELD_MIDLINE", b.closeTimeMs);
      else if (nz && (go.side === "LONG" ? b.high >= nz.low : b.low <= nz.high)) endGo("REACHED_NEXT_ZONE", b.closeTimeMs);
      else if (!filledThis(fill, go, cfg) && b.closeTimeMs - go.startMs >= cfg.goMaxNoFillMin * MIN) endGo("NO_FILL_60_MIN", b.closeTimeMs);
      else if (e && e.status === "ENDED" && num(e.atMs) !== null && e.atMs <= b.closeTimeMs) endGo(e.reason ?? "ENDED_IN_LEDGER", e.atMs);
    }

    if (!go && owner) {
      const nz = nextZone(owner, z, zones);
      if (nz && (owner === "LONG" ? b.high >= nz.low : b.low <= nz.high)) loseOwner(b.closeTimeMs, "REACHED_NEXT_ZONE");
    }

    // 4) GO start (§00 4c): a confirmation on this candle, on the side the cage allows (midline side included). Not while negotiating.
    // a GO the ledger ended before this candle's 5m close (e.g. a kill between candles) is over before a new one can form
    if (go) { const e = book.get(go.key); if (e?.status === "ENDED" && num(e.atMs) !== null && e.atMs <= Math.min(now, b.closeTimeMs + FIVE)) endGo(e.reason ?? "ENDED_IN_LEDGER", e.atMs); }
    const next5 = fiveAt.get(b.closeTimeMs) ?? null;
    const c = confirmation(b, bars[i - 1], emas[i], next5, cfg);
    if (isLast) lastChecks = { side: c.side, atMs: b.closeTimeMs, waiting5m: c.waiting5m, checks: c.checks };
    // A GO that really formed is in the ledger: it stays a fact even if the feed later revises a candle.
    const formed = ["LONG", "SHORT"].find((x) => ["LIVE", "ENDED"].includes(book.get(goKey(z, x, b.closeTimeMs))?.status));
    if (formed) { if (go?.side !== formed) formGo(formed, b, isLast, next5); }
    else if (c.confirmed && !negotiating && go?.side !== c.side) formGo(c.side, b, isLast, next5);
  }

  // at "now", between candles: ends in the ledger (an Engine 22 kill, above) and the no-fill clock
  // a GO the ledger already ended (e.g. by an Engine 22 kill between candles) stays dead, even if the kill has cleared
  if (go) { const e = book.get(go.key); if (e?.status === "ENDED" && num(e.atMs) !== null && e.atMs <= now) endGo(e.reason ?? "ENDED_IN_LEDGER", e.atMs); }
  if (go && !filledThis(fill, go, cfg) && now - go.startMs >= cfg.goMaxNoFillMin * MIN) endGo("NO_FILL_60_MIN", now);

  const reasons = [];
  if (!go && ["WAITING", "WATCHING", "NOT_READ"].includes(after.state)) reasons.push(`AFTER_CLOSED_TRADE: ${after.detail}`);
  if (pending) reasons.push(`WAITING_FOR_HOLD: ${pending.side} took the midline, needs ${cfg.heldCloses} more 10m close holding`);
  if (negotiating) reasons.push("NEGOTIATING: price is going back and forth at the midline — NEUTRAL, big move likely soon");
  if (!go) {
    if (!atZoneNow) reasons.push("NOT_AT_THE_ZONE");
    const hm = (ms) => (fin(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) + " AZ" : "?");
    const who = (s) => (s === "SHORT" ? "Sellers" : "Buyers");
    if (lastChecks?.side) {
      const S = lastChecks.side === "SHORT";
      if (lastChecks.waiting5m) reasons.push(`WAITING_FOR_5M: ${lastChecks.side} turn on the last 10m candle; the next 5m candle has to close ${S ? "lower" : "higher"} than ${last.close}`);
      else if (lastChecks.checks.some((x) => !x.pass)) reasons.push(`NO_CONFIRMATION: price is ${S ? "below" : "above"} the 10m EMA10, ${lastChecks.side} not yet — ${lastChecks.checks.filter((x) => !x.pass).map((x) => x.detail).join("; ")}`);
    }
    reasons.push(owner ? `${who(owner)} own the zone since ${hm(ownerSinceMs)}` : "NO_SIDE_HAS_TAKEN_THE_MIDLINE");
    // the latest GO event of the visit, as it really happened
    const lastGoEv = events.filter((e) => e.type === "GO_DEAD" || e.type === "GO_ENDED").at(-1);
    if (lastGoEv?.type === "GO_ENDED") reasons.push(`last GO ${lastGoEv.side} ended at ${hm(lastGoEv.atMs)} (${lastGoEv.reason})`);
    else if (lastGoEv) reasons.push(`last GO ${lastGoEv.side} at ${hm(lastGoEv.atMs)} was not taken (${lastGoEv.reason})`);
  }

  const call = go ? go.side : "WAIT";
  const entryOk = call !== "WAIT" && cg.allowed[call] && !negotiating;
  const allowedCalls = ["WAIT", ...["LONG", "SHORT"].filter((s) => cg.allowed[s])];
  return {
    ...base,
    call,
    reasons: call === "WAIT" ? reasons : [`GO ${call}: 10m close ${go.startPrice} ${call === "LONG" ? "above" : "below"} the midline and the 10m EMA10 and past the previous candle's ${call === "LONG" ? "high" : "low"}, and the next 5m candle followed through; the cage passed when it formed`,
      ...(entryOk ? [] : [`no new entry now: ${[...cg.locks.filter((l) => !l.pass && (!l.side || l.side === call)).map((l) => l.name), ...(negotiating ? ["NEGOTIATING"] : [])].join(", ")}`])],
    go: go ? { active: true, key: go.key, side: go.side, startMs: go.startMs, start: iso(go.startMs), confirmedAtMs: go.confirmedAtMs, startPrice: go.startPrice,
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
