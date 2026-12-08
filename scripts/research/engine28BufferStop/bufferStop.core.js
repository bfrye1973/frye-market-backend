// Engine 28 Backtester — approach-buffer stop test (owner request Dec 8 2026, via the Engine 3 Lead).
// RESEARCH ONLY. Pure functions: no network, no file access, no order authority. Nothing in the app
// imports this file.
//
// Question: for Strategy 1 entries taken in the APPROACH BUFFER (outside the drawn zone, on the
// approach side, within N% of the zone width), which stop is best?
//   S0  live stop: 0.25% beyond the far zone edge, rounded outward to the tick
//   S1  halfway stop: halfway between the far edge and the midline (LONG: bottom..mid, SHORT: top..mid)
//   S2  just beyond the far edge: bottom - 1 pt (LONG), top + 1 pt (SHORT)
// Entries INSIDE the zone keep S0 in every variant.
//
// Management (live rules, same as the PR #594 / #656 / #660 harnesses, with the halfway breakeven):
//   - P1 = target-zone near edge, or 80% of entry->edge when the midline-to-midline gap is > 80 pts
//   - before P1: once the best completed bar has gone at least halfway entry->P1, stop -> breakeven
//     (from the NEXT bar; never loosens) — owner Dec 5, services/core/logic/engine9/halfwayBreakevenState.js
//   - after P1: stop = max(breakeven, 50% of best open profit), tighten only, from the next bar
//   - P2/P3 at the target-zone midline (C1 -> P1, C2 -> P2, C3 -> P3)
//   - a bar touching the stop and a target: the STOP counts first; a gap through the stop fills at the open

export const ES_TICK = 0.25;
export const MES_DOLLARS_PER_POINT = 5;
export const WIDE_GAP_POINTS = 80; // owner Dec 7 (PR #658)
export const WIDE_GAP_PCT = 0.8;
const r2 = (x) => Number(Number(x).toFixed(2));
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export const BUFFERS = Object.freeze([
  { id: "B20", label: "20% of zone width (owner's number)", pct: 0.2, minPoints: 0 },
  { id: "B15", label: "15% of zone width, min 2 pts (locked §8 rule)", pct: 0.15, minPoints: 2 },
]);

export const STOP_VARIANTS = Object.freeze([
  { id: "S0", label: "Live: 0.25% beyond the far edge" },
  { id: "S1", label: "Halfway between the far edge and the midline" },
  { id: "S2", label: "Far edge + 1 pt" },
]);

export const sign = (d) => (d === "SHORT" ? -1 : 1);

export function roundOutward(direction, px) {
  // Stop side: a SHORT stop rounds up, a LONG stop rounds down (away from entry).
  return direction === "SHORT" ? r2(Math.ceil(px / ES_TICK - 1e-9) * ES_TICK) : r2(Math.floor(px / ES_TICK + 1e-9) * ES_TICK);
}
export function roundTowardEntry(direction, px) {
  // Target side: never further than the rule says.
  return direction === "SHORT" ? r2(Math.ceil(px / ES_TICK - 1e-9) * ES_TICK) : r2(Math.floor(px / ES_TICK + 1e-9) * ES_TICK);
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

/** Buffer width in points for a zone. */
export function bufferPoints(zone, buffer) {
  return Math.max(buffer.pct * (zone.hi - zone.lo), buffer.minPoints || 0);
}

/**
 * Where an entry sits against its zone, for one direction:
 *   INSIDE  between the lines (inclusive)
 *   BUFFER  outside, on the approach side (LONG above the top, SHORT below the bottom), within the buffer
 *   OUTSIDE anything else (beyond the buffer, or on the far side)
 */
export function entryLocation({ direction, entryPrice, zone, buffer }) {
  if (entryPrice >= zone.lo && entryPrice <= zone.hi) return { where: "INSIDE", distance: 0 };
  const dist = direction === "SHORT" ? zone.lo - entryPrice : entryPrice - zone.hi;
  if (dist > 0 && dist <= bufferPoints(zone, buffer) + 1e-9) return { where: "BUFFER", distance: r2(dist) };
  return { where: "OUTSIDE", distance: r2(dist) };
}

/** Stop for a variant. Entries not in the buffer keep S0. */
export function stopFor({ variant, direction, entryPrice, zone, where }) {
  const s0 = direction === "SHORT" ? roundOutward("SHORT", zone.hi * 1.0025) : roundOutward("LONG", zone.lo * 0.9975);
  if (variant === "S0" || where !== "BUFFER") return { stop: s0, rule: "S0" };
  let px;
  if (variant === "S1") px = direction === "SHORT" ? (zone.hi + zone.mid) / 2 : (zone.lo + zone.mid) / 2;
  else if (variant === "S2") px = direction === "SHORT" ? zone.hi + 1 : zone.lo - 1;
  else throw new Error(`unknown variant ${variant}`);
  const stop = roundOutward(direction, px);
  if (!(sign(direction) * (entryPrice - stop) > 0)) return { stop: s0, rule: "S0_FALLBACK_STOP_WRONG_SIDE" };
  return { stop, rule: variant };
}

export function nearEdge(direction, targetZone) {
  return direction === "SHORT" ? targetZone.hi : targetZone.lo;
}
export function midGap(direction, entryZone, targetZone) {
  return direction === "SHORT" ? entryZone.mid - targetZone.mid : targetZone.mid - entryZone.mid;
}
/** Live P1 rule (owner Nov 28, threshold 80 since Dec 7). */
export function liveP1({ direction, entryPrice, entryZone, targetZone }) {
  const edge = nearEdge(direction, targetZone);
  if (midGap(direction, entryZone, targetZone) > WIDE_GAP_POINTS) {
    return { p1: roundTowardEntry(direction, entryPrice + WIDE_GAP_PCT * (edge - entryPrice)), rule: "80PCT_WIDE_GAP" };
  }
  return { p1: edge, rule: "NEAR_EDGE" };
}
/** Next owner zone beyond the entry zone in the trade direction. */
export function targetZoneFor(direction, entryPrice, zone, zones) {
  if (direction === "LONG") return zones.filter((z) => z.lo > zone.hi && z.lo > entryPrice).sort((a, b) => a.lo - b.lo)[0] || null;
  return zones.filter((z) => z.hi < zone.lo && z.hi < entryPrice).sort((a, b) => b.hi - a.hi)[0] || null;
}

// ---------------- bar simulation ----------------

const fav = (d, entry, bar) => (d === "SHORT" ? entry - bar.low : bar.high - entry);
const tighter = (d, a, b) => (d === "SHORT" ? Math.min(a, b) : Math.max(a, b));
const stopTouched = (d, stop, bar) => (d === "SHORT" ? bar.high >= stop : bar.low <= stop);
const stopFill = (d, stop, bar) => (d === "SHORT" ? (bar.open > stop ? bar.open : stop) : bar.open < stop ? bar.open : stop);
const touched = (d, px, bar) => (d === "SHORT" ? bar.low <= px : bar.high >= px);

export function lockStop(d, entry, best) {
  const lock = Math.max(0, best * 0.5);
  return d === "SHORT" ? r2(Math.ceil((entry - lock) / ES_TICK - 1e-9) * ES_TICK) : r2(Math.floor((entry + lock) / ES_TICK + 1e-9) * ES_TICK);
}

/**
 * Simulate one trade on completed bars that start at/after the entry (ascending).
 * @param {object} p
 * @param {"LONG"|"SHORT"} p.direction
 * @param {number} p.entryPrice
 * @param {number} p.stopPrice
 * @param {number[]} p.targets [P1, P2, P3]
 * @param {Array<{time,open,high,low,close}>} p.bars
 * @param {number} [p.contracts=3]
 * @param {boolean} [p.halfwayBreakeven=true]
 */
export function simulateTrade({ direction, entryPrice, stopPrice, targets, bars, contracts = 3, halfwayBreakeven = true, dollarsPerPoint = MES_DOLLARS_PER_POINT }) {
  const d = direction;
  const s = sign(d);
  const legs = targets.slice(0, contracts).map((target, i) => ({ id: `C${i + 1}`, target, open: true, exit: null }));
  const events = [];
  const p1 = targets[0];
  const p1Dist = s * (p1 - entryPrice);
  let stop = stopPrice;
  let stopReason = "PROTECTIVE_STOP";
  let best = 0;
  let worst = 0;
  let p1Reached = false;
  let beArmed = false;
  let prev = null;
  let lastBar = null;
  for (const bar of bars) {
    if (!legs.some((c) => c.open)) break;
    lastBar = bar;
    if (prev) {
      // Stops move only from what COMPLETED bars showed (no same-bar lookahead).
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
    worst = Math.max(worst, d === "SHORT" ? bar.high - entryPrice : entryPrice - bar.low);
    // 1) stop first
    if (stopTouched(d, stop, bar)) {
      const px = stopFill(d, stop, bar);
      for (const c of legs) {
        if (!c.open) continue;
        c.open = false;
        c.exit = { time: bar.time, price: px, reason: stopReason, points: r2(s * (px - entryPrice)) };
        events.push({ time: bar.time, kind: "EXIT", contract: c.id, price: px, reason: stopReason, points: c.exit.points });
      }
      break;
    }
    // 2) targets
    for (const c of legs) {
      if (!c.open || !touched(d, c.target, bar)) continue;
      c.open = false;
      c.exit = { time: bar.time, price: c.target, reason: `TARGET_${c.id.slice(1)}`, points: r2(s * (c.target - entryPrice)) };
      events.push({ time: bar.time, kind: "EXIT", contract: c.id, price: c.target, reason: c.exit.reason, points: c.exit.points });
    }
    if (!p1Reached && touched(d, p1, bar)) {
      p1Reached = true;
      events.push({ time: bar.time, kind: "P1_REACHED", price: p1 });
    }
  }
  let open = false;
  if (legs.some((c) => c.open)) {
    open = true;
    const px = lastBar ? lastBar.close : entryPrice;
    for (const c of legs) if (c.open) c.exit = { time: lastBar ? lastBar.time : null, price: px, reason: "OPEN_MARK_TO_LAST_CLOSE", points: r2(s * (px - entryPrice)) };
  }
  const totalPoints = r2(legs.reduce((a, c) => a + c.exit.points, 0));
  const stoppedAtLoss = legs.some((c) => c.exit.reason === "PROTECTIVE_STOP");
  return {
    open,
    stopPrice,
    stopPoints: r2(Math.abs(entryPrice - stopPrice)),
    contracts: legs.map((c) => ({ id: c.id, target: c.target, ...c.exit })),
    totalPoints,
    dollars: r2(totalPoints * dollarsPerPoint),
    p1Reached,
    halfwayBreakevenArmed: beArmed,
    protectiveStopHit: stoppedAtLoss,
    maxAdversePoints: r2(worst),
    exitTime: Math.max(...legs.map((c) => c.exit.time ?? 0)),
    events,
  };
}

// ---------------- summary ----------------

/**
 * One variant's totals over a list of results (each has .key, .dollars, .open, .protectiveStopHit),
 * compared with S0 results keyed the same way.
 *   winners stopped out = trades that WON under S0 but hit the variant's protective stop
 *   losers saved        = trades that LOST under S0 (protective stop) and finished > 0 under the variant
 */
export function summarize(results, s0ByKey) {
  const closed = results.filter((r) => !r.open);
  const n = closed.length;
  const wins = closed.filter((r) => r.dollars > 0);
  const losses = closed.filter((r) => r.dollars < 0);
  let winnersStoppedOut = 0;
  let winnersStoppedOutDollars = 0;
  let losersSaved = 0;
  for (const r of closed) {
    const b = s0ByKey?.get(r.key);
    if (!b || b.open) continue;
    if (b.dollars > 0 && r.protectiveStopHit) {
      winnersStoppedOut += 1;
      winnersStoppedOutDollars += b.dollars - r.dollars;
    }
    if (b.dollars < 0 && r.dollars > 0) losersSaved += 1;
  }
  return {
    trades: results.length,
    open: results.length - n,
    netDollars: r2(closed.reduce((a, r) => a + r.dollars, 0)),
    wins: wins.length,
    breakevens: closed.filter((r) => r.dollars === 0).length,
    losses: losses.length,
    winRate: n ? r2((wins.length / n) * 100) : null,
    winnersStoppedOut,
    winnersStoppedOutDollars: r2(winnersStoppedOutDollars),
    losersSaved,
    avgLoss: losses.length ? r2(losses.reduce((a, r) => a + r.dollars, 0) / losses.length) : 0,
    largestLoss: losses.length ? r2(Math.min(...losses.map((r) => r.dollars))) : 0,
    avgStopPoints: n ? r2(closed.reduce((a, r) => a + r.stopPoints, 0) / n) : null,
  };
}

// ---------------- Replay checks (source c) ----------------

/** Snapshot -> compact check record (only what this backtest needs; as published at that time). */
export function extractCheck(snap) {
  const st = snap?.strategies?.["intraday_scalp@10m"] || {};
  const ctx = st?.confluence?.context || {};
  const r = ctx.reaction || {};
  const h = r.engine3Strategy1Handoff || {};
  const hz = h.zone || {};
  const v7 = r.engine3V7 || null;
  const gate = r.engine3V7LiveGate || null;
  const e4a = ctx.volume?.engine4AuthorizedReactionParticipation || null;
  const z7 = gate?.zone || null;
  return {
    utc: snap?.snapshotTime || snap?.generatedAtUtc || null,
    price: num(snap?.currentPrice ?? snap?.price),
    v5: {
      dir: h.direction || null,
      qualified: !!h.engine3Strategy1QualifiedForEngine6,
      zone: num(hz.lo ?? hz.low) != null ? { lo: num(hz.lo ?? hz.low), hi: num(hz.hi ?? hz.high) } : null,
    },
    e4v5: e4a
      ? { confirmed: e4a.participationConfirmed === true, dir: e4a.intendedDirection || e4a.direction || null, hardBlocked: e4a.hardBlocked === true }
      : null,
    v7: v7 ? { dir: v7.direction || null, held: num(v7.heldCycles) || 0, entryOk: v7.entryOk || null } : null,
    gate: gate
      ? {
          approved: !!gate.approved,
          zone: z7 ? { lo: num(z7.low), hi: num(z7.high) } : null,
          e4confirmed: gate.engine4?.confirmed === true,
          e4dir: gate.engine4?.direction || null,
        }
      : null,
  };
}

const DIRS = new Set(["LONG", "SHORT"]);

/**
 * Engine 3 held calls with Engine 4 confirmation, one per call episode (first qualifying check).
 *   v7: direction LONG/SHORT, heldCycles >= 2, live-gate Engine 4 (v8) confirmed in the same direction.
 *   v5: handoff LONG/SHORT and qualified on this check and the previous check (2+ checks held),
 *       Engine 4 authorized participation confirmed, not hard-blocked, direction same or NEUTRAL.
 * An episode ends when the engine's direction changes or goes non-directional; a new call needs a new episode.
 * `checks` = ascending by utc. Returns [{ utc, price, direction, engine, zone }].
 */
export function findHeldConfirmedCalls(checks, { requireEngine4 = true } = {}) {
  const out = [];
  let prev = null;
  let episodeV7 = null; // direction of the current v7 episode that already produced a call
  let episodeV5 = null;
  for (const c of checks) {
    if (!c || c.missing) { prev = c; continue; }
    const v7dir = DIRS.has(c.v7?.dir) ? c.v7.dir : null;
    if (episodeV7 && v7dir !== episodeV7) episodeV7 = null;
    const v5q = DIRS.has(c.v5?.dir) && c.v5.qualified ? c.v5.dir : null;
    if (episodeV5 && v5q !== episodeV5) episodeV5 = null;

    const e4v7ok = !requireEngine4 || (c.gate?.e4confirmed && (c.gate.e4dir === v7dir || c.gate.e4dir == null));
    const zone7 = c.gate?.zone || c.v7?.zone || null;
    if (v7dir && !episodeV7 && c.v7.held >= 2 && e4v7ok && zone7) {
      out.push({ utc: c.utc, price: c.price, direction: v7dir, engine: "v7", zone: zone7 });
      episodeV7 = v7dir;
    }
    const prevV5 = prev && !prev.missing && DIRS.has(prev.v5?.dir) && prev.v5.qualified ? prev.v5.dir : null;
    const e4 = c.e4v5;
    const e4v5ok = !requireEngine4 || (e4 && e4.confirmed && !e4.hardBlocked && (e4.dir === v5q || e4.dir === "NEUTRAL" || e4.dir == null));
    if (v5q && !episodeV5 && prevV5 === v5q && e4v5ok && c.v5.zone) {
      out.push({ utc: c.utc, price: c.price, direction: v5q, engine: "v5", zone: c.v5.zone });
      episodeV5 = v5q;
    }
    prev = c;
  }
  return out;
}

/** Does a check need Engine 4 (a directional Engine 3 read with price in or near the zone)? Used to skip fetches. */
export function needsEngine4(check, widestBuffer = BUFFERS[0]) {
  const near = (zone, dir) => {
    if (!zone || !DIRS.has(dir) || check.price == null) return false;
    const z = { lo: zone.lo, hi: zone.hi };
    const b = Math.max(bufferPoints(z, widestBuffer), 2);
    return check.price >= z.lo - b && check.price <= z.hi + b;
  };
  return near(check.v5?.zone, check.v5?.dir) || near(check.v7?.zone || check.gate?.zone, check.v7?.dir);
}
