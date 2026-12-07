// Engine 28 Backtester — P1 placement test (#435, owner approval Dec 7 2026 09:01 AZ).
// RESEARCH ONLY. Pure functions: no network, no file access, no order authority.
//
// Same management as the PR #594 harness (scripts/research/engine28EarlyLock, live Engine 9 rules):
//   - stop = official stop (0.25% past the entry zone)
//   - C1 exits at P1; once P1 is reached the runner stop goes to breakeven, then locks 50% of
//     the best open profit (never worse than breakeven, tighten only)
//   - runners exit at P2/P3 (target-zone midline)
//   - a bar's extreme moves the stop only from the NEXT bar on (no same-bar lookahead)
//   - stop and target in the same bar: the STOP counts first
// Only P1 changes between variants. `contracts` = 3 (C1, C2, C3) or 2 (C1, C2).

export const ES_TICK = 0.25;
const r2 = (x) => Number(x.toFixed(2));

export const P1_VARIANTS = Object.freeze([
  { id: "P90", label: "Live: near edge; 80% of entry->edge only when midline gap > 90", mode: "gap", gap: 90, pct: 0.8 },
  { id: "P80T", label: "Near edge; 80% of entry->edge when midline gap > 80", mode: "gap", gap: 80, pct: 0.8 },
  { id: "A80", label: "80% of entry->edge on every trade", mode: "pct", pct: 0.8 },
  { id: "A70", label: "70% of entry->edge on every trade", mode: "pct", pct: 0.7 },
]);

export function sign(direction) {
  return direction === "SHORT" ? -1 : 1;
}

// Rounded toward entry (a target never further than the rule says).
export function roundTowardEntry(direction, px) {
  return direction === "SHORT"
    ? r2(Math.ceil(px / ES_TICK - 1e-9) * ES_TICK)
    : r2(Math.floor(px / ES_TICK + 1e-9) * ES_TICK);
}

export function nearEdge(direction, targetZone) {
  return direction === "SHORT" ? targetZone.hi : targetZone.lo;
}

export function midGap(direction, entryZone, targetZone) {
  return direction === "SHORT" ? entryZone.mid - targetZone.mid : targetZone.mid - entryZone.mid;
}

/**
 * P1 under a variant. `entryZone` may be null only for "pct" variants.
 * Returns { p1, usedPct } (usedPct = false when P1 is the near edge).
 */
export function p1For({ direction, entryPrice, entryZone, targetZone, variant }) {
  const edge = nearEdge(direction, targetZone);
  let usePct = variant.mode === "pct";
  if (variant.mode === "gap") {
    if (!entryZone) throw new Error("gap rule needs the entry zone");
    usePct = midGap(direction, entryZone, targetZone) > variant.gap;
  }
  if (!usePct) return { p1: edge, usedPct: false };
  return { p1: roundTowardEntry(direction, entryPrice + variant.pct * (edge - entryPrice)), usedPct: true };
}

function favorable(direction, entryPrice, bar) {
  return direction === "SHORT" ? entryPrice - bar.low : bar.high - entryPrice;
}
function tighter(direction, a, b) {
  return direction === "SHORT" ? Math.min(a, b) : Math.max(a, b);
}
function stopTouched(direction, stop, bar) {
  return direction === "SHORT" ? bar.high >= stop : bar.low <= stop;
}
function stopFill(direction, stop, bar) {
  if (direction === "SHORT") return bar.open > stop ? bar.open : stop;
  return bar.open < stop ? bar.open : stop;
}
function targetTouched(direction, target, bar) {
  return direction === "SHORT" ? bar.low <= target : bar.high >= target;
}
export function lockStop({ direction, entryPrice, bestFavorablePoints, frac }) {
  const lock = Math.max(0, (bestFavorablePoints || 0) * frac);
  if (direction === "SHORT") return r2(Math.ceil((entryPrice - lock) / ES_TICK - 1e-9) * ES_TICK);
  return r2(Math.floor((entryPrice + lock) / ES_TICK + 1e-9) * ES_TICK);
}

/**
 * @param {object} p
 * @param {"LONG"|"SHORT"} p.direction
 * @param {number} p.entryPrice
 * @param {number} p.stopPrice
 * @param {number[]} p.targets  [P1, P2, P3]
 * @param {Array<{time,open,high,low,close}>} p.bars completed bars starting at/after entry, ascending
 * @param {number} [p.contracts=3]
 * @param {number} [p.dollarsPerPoint=5]
 */
export function simulateTrade({ direction, entryPrice, stopPrice, targets, bars, contracts: n = 3, dollarsPerPoint = 5 }) {
  const s = sign(direction);
  const legs = targets.slice(0, n).map((target, i) => ({ id: `C${i + 1}`, target, open: true, exit: null }));
  const events = [];
  let stop = stopPrice;
  let stopReason = "PROTECTIVE_STOP";
  let best = 0;
  let p1Reached = false;
  let peakOpen = 0;
  let realized = 0;
  let prev = null;
  let lastBar = null;
  for (const bar of bars) {
    if (!legs.some((c) => c.open)) break;
    lastBar = bar;
    if (prev) {
      best = Math.max(best, favorable(direction, entryPrice, prev));
      if (p1Reached) {
        const floor = tighter(direction, lockStop({ direction, entryPrice, bestFavorablePoints: best, frac: 0.5 }), entryPrice);
        if (tighter(direction, stop, floor) !== stop) {
          const reason = floor === entryPrice ? "BREAKEVEN_STOP" : "PROFIT_LOCK_50";
          events.push({ time: bar.time, kind: "STOP_MOVED", from: stop, to: floor, reason, best: r2(best) });
          stop = floor;
          stopReason = reason;
        }
      }
    }
    prev = bar;
    const openCount = legs.filter((c) => c.open).length;
    peakOpen = Math.max(peakOpen, realized + openCount * favorable(direction, entryPrice, bar));
    if (stopTouched(direction, stop, bar)) {
      const px = stopFill(direction, stop, bar);
      for (const c of legs) {
        if (!c.open) continue;
        c.open = false;
        const pts = r2(s * (px - entryPrice));
        c.exit = { time: bar.time, price: px, reason: stopReason, points: pts };
        realized += pts;
        events.push({ time: bar.time, kind: "EXIT", contract: c.id, price: px, reason: stopReason, points: pts });
      }
      break;
    }
    for (const c of legs) {
      if (!c.open || !targetTouched(direction, c.target, bar)) continue;
      c.open = false;
      const pts = r2(s * (c.target - entryPrice));
      c.exit = { time: bar.time, price: c.target, reason: `TARGET_${c.id.slice(1)}`, points: pts };
      realized += pts;
      events.push({ time: bar.time, kind: "EXIT", contract: c.id, price: c.target, reason: c.exit.reason, points: pts });
    }
    if (!p1Reached && targetTouched(direction, targets[0], bar)) {
      p1Reached = true;
      events.push({ time: bar.time, kind: "P1_REACHED", price: targets[0] });
    }
  }
  let open = false;
  if (legs.some((c) => c.open)) {
    open = true;
    const px = lastBar ? lastBar.close : entryPrice;
    for (const c of legs) {
      if (!c.open) continue;
      c.exit = { time: lastBar ? lastBar.time : null, price: px, reason: "OPEN_MARK_TO_LAST_CLOSE", points: r2(s * (px - entryPrice)) };
    }
  }
  const totalPoints = r2(legs.reduce((a, c) => a + c.exit.points, 0));
  return {
    open,
    contracts: legs.map((c) => ({ id: c.id, target: c.target, ...c.exit })),
    totalPoints,
    dollars: r2(totalPoints * dollarsPerPoint),
    peakOpenDollars: r2(peakOpen * dollarsPerPoint),
    givenBackDollars: r2(Math.max(0, peakOpen - totalPoints) * dollarsPerPoint),
    p1Reached,
    events,
  };
}

/**
 * Summary of one variant against the live baseline (P90), both keyed by trade key.
 * - P1 hit rate: share of trades whose P1 was reached
 * - missed->hit: baseline missed P1, variant reached it
 * - big winner: baseline reached P1 and finished positive; shortened = variant made less on it
 */
export function summarize(results, baseByKey) {
  const n = results.length;
  const wins = results.filter((r) => r.dollars > 0);
  const losses = results.filter((r) => r.dollars <= 0);
  const avg = (a) => (a.length ? a.reduce((x, r) => x + r.dollars, 0) / a.length : 0);
  let missedToHit = 0;
  let hitToMissed = 0;
  let bigWinners = 0;
  let shortened = 0;
  let shortenedDollars = 0;
  for (const r of results) {
    const b = baseByKey.get(r.key);
    if (!b) continue;
    if (!b.p1Reached && r.p1Reached) missedToHit += 1;
    if (b.p1Reached && !r.p1Reached) hitToMissed += 1;
    if (b.p1Reached && b.dollars > 0) {
      bigWinners += 1;
      if (r.dollars < b.dollars - 0.01) {
        shortened += 1;
        shortenedDollars += b.dollars - r.dollars;
      }
    }
  }
  return {
    trades: n,
    open: results.filter((r) => r.open).length,
    netDollars: r2(results.reduce((a, r) => a + r.dollars, 0)),
    p1Hits: results.filter((r) => r.p1Reached).length,
    p1HitRate: n ? r2((results.filter((r) => r.p1Reached).length / n) * 100) : 0,
    missedToHit,
    hitToMissed,
    givenBackDollars: r2(results.reduce((a, r) => a + r.givenBackDollars, 0)),
    bigWinners,
    shortened,
    shortenedDollars: r2(shortenedDollars),
    winRate: n ? r2((wins.length / n) * 100) : 0,
    avgWin: r2(avg(wins)),
    avgLoss: r2(avg(losses)),
  };
}

// ---------- zone-visit proxy (copied unchanged in behaviour from the PR #594 harness) ----------

export function parseNegZones(text) {
  const seen = new Set();
  const out = [];
  const re = /NEG\s+([0-9]+(?:\.[0-9]+)?)\s*-\s*([0-9]+(?:\.[0-9]+)?)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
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

export function zoneStop(direction, zone) {
  return direction === "SHORT"
    ? r2(Math.ceil((zone.hi * 1.0025) / ES_TICK - 1e-9) * ES_TICK)
    : r2(Math.floor((zone.lo * 0.9975) / ES_TICK + 1e-9) * ES_TICK);
}

export function targetZoneFor(direction, entryPrice, zone, zones) {
  if (direction === "LONG") return zones.filter((z) => z.lo > zone.hi && z.lo > entryPrice).sort((a, b) => a.lo - b.lo)[0] || null;
  return zones.filter((z) => z.hi < zone.lo && z.hi < entryPrice).sort((a, b) => b.hi - a.hi)[0] || null;
}

export function findZoneVisits({ bars, barSeconds, zonesAt, bandPct = 0.15, minP1Points = 5 }) {
  const out = [];
  const live = P1_VARIANTS[0];
  for (let i = 1; i < bars.length; i += 1) {
    const prev = bars[i - 1];
    const bar = bars[i];
    const closeTime = bar.time + barSeconds;
    const zones = zonesAt(closeTime);
    for (const z of zones) {
      const band = (z.hi - z.lo) * bandPct;
      let direction = null;
      if (prev.close > z.hi + band && bar.low <= z.hi + band && bar.close >= z.lo && bar.close <= z.hi + band) direction = "LONG";
      else if (prev.close < z.lo - band && bar.high >= z.lo - band && bar.close <= z.hi && bar.close >= z.lo - band) direction = "SHORT";
      if (!direction) continue;
      const entryPrice = bar.close;
      const tz = targetZoneFor(direction, entryPrice, z, zones);
      if (!tz) continue;
      const stop = zoneStop(direction, z);
      const { p1 } = p1For({ direction, entryPrice, entryZone: z, targetZone: tz, variant: live });
      if (Math.abs(p1 - entryPrice) < minP1Points) continue;
      if (sign(direction) * (entryPrice - stop) <= 0) continue;
      const mid = roundTowardEntry(direction, tz.mid);
      out.push({ entryTime: closeTime, direction, entryPrice, zone: z, targetZone: tz, stop, targets: [p1, mid, mid] });
    }
  }
  return out.sort((a, b) => a.entryTime - b.entryTime);
}
