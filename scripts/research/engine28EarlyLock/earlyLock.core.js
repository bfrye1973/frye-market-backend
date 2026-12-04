// Engine 28 Backtester — early profit protection (#435, owner assignment Dec 4 2026).
// RESEARCH ONLY. Pure functions: no network, no file access, no order authority.
//
// Simulates one Strategy 1 trade (3 contracts: C1 -> T1, C2 -> T2, C3 -> T3) on completed
// bars that START AFTER the entry, under the live management rules or an early-lock variant.
//
// Live rules (baseline, Engine 9 / autoManageCanonicalPaperLifecycle):
//   - protective stop = official stop
//   - C1 exits at T1; once T1 is reached the C2/C3 stop goes to breakeven and then locks
//     50% of the best open profit since entry (never worse than breakeven, tighten only)
//   - C2/C3 exit at T2/T3 (target-zone midline)
//   - a bar's extreme moves the stop only from the NEXT bar on (no same-bar lookahead)
//   - stop and target in the same bar: the STOP counts first (conservative)
//
// Variants start protecting BEFORE P1 and hand over to the live rules after P1.
// Stops only ever tighten.

export const ES_TICK = 0.25;

export const VARIANTS = Object.freeze([
  { id: "LIVE", label: "Live rules (baseline)" },
  { id: "L15", label: "At +15: BE, then lock 50%", trigger: 15, frac: 0.5 },
  { id: "L20", label: "At +20: BE, then lock 50%", trigger: 20, frac: 0.5 },
  { id: "L25", label: "At +25: BE, then lock 50%", trigger: 25, frac: 0.5 },
  { id: "L30", label: "At +30: BE, then lock 50%", trigger: 30, frac: 0.5 },
  { id: "L20-33", label: "At +20: lock 33%", trigger: 20, frac: 0.33 },
  { id: "L20-66", label: "At +20: lock 66%", trigger: 20, frac: 0.66 },
  { id: "BE20", label: "At +20: breakeven only", trigger: 20, frac: 0 },
  { id: "P1F20", label: "C1 exits at +20; C2/C3 keep live rules (lock arms at the original P1 level)", c1FixedPoints: 20 },
  // Same, but the C1 exit arms breakeven + 50% lock on C2/C3, which is what Engine 8's
  // lifecycle would do (it arms the lock on the BLOCK_1 exit, whatever its price).
  { id: "P1F20-BE", label: "C1 exits at +20, then C2/C3 BE + 50% lock", c1FixedPoints: 20, armLockOnC1Exit: true },
]);

// Not in the owner's list: hybrids checked for the "happy medium" write-up only (--exploratory).
// Found by looking at the same small sample, so they are hypotheses, not results.
export const EXPLORATORY_VARIANTS = Object.freeze([
  { id: "X-P1F20+BE30", label: "C1 at +20; C2/C3 breakeven at +30", c1FixedPoints: 20, trigger: 30, frac: 0 },
  { id: "X-P1F20+BE40", label: "C1 at +20; C2/C3 breakeven at +40", c1FixedPoints: 20, trigger: 40, frac: 0 },
  { id: "X-BE30", label: "Breakeven only at +30", trigger: 30, frac: 0 },
  { id: "X-L40-33", label: "At +40: lock 33%", trigger: 40, frac: 0.33 },
]);

// Owner addition (Dec 4 08:20 AZ): stop caps. Stop = the zone stop, but never more than N
// points from entry (a closer zone stop is kept). Crossed with the lock variants.
export const STOP_CAPS = Object.freeze([null, 15, 20, 25, 30]);
export const CAP_LOCK_IDS = Object.freeze(["LIVE", "L15", "L20", "L25", "L30", "BE20", "P1F20"]);

export function capVariants() {
  const out = [];
  for (const cap of STOP_CAPS) {
    for (const id of CAP_LOCK_IDS) {
      const base = VARIANTS.find((v) => v.id === id);
      out.push({
        ...base,
        id: `${cap == null ? "NOCAP" : `S${cap}`}+${id}`,
        label: `${cap == null ? "zone stop" : `stop cap ${cap}`} + ${base.label}`,
        stopCapPoints: cap,
        lockId: id,
      });
    }
  }
  return out;
}

// Owner addition (Dec 4 08:29 AZ): zone-width stop. Stop = pct x entry-zone width beyond the
// far edge (minimum 2 pts), rounded outward to the tick. Crossed with live, P1F20 and cap 25.
export const ZW_PCTS = Object.freeze([0.10, 0.15, 0.20]);

export function zoneWidthStop({ direction, zone, pct, minPoints = 2 }) {
  const buf = Math.max(minPoints, (zone.hi - zone.lo) * pct);
  if (direction === "SHORT") return r2(Math.ceil((zone.hi + buf) / ES_TICK - 1e-9) * ES_TICK);
  return r2(Math.floor((zone.lo - buf) / ES_TICK + 1e-9) * ES_TICK);
}

export function zwVariants() {
  const live = VARIANTS.find((v) => v.id === "LIVE");
  const p1f = VARIANTS.find((v) => v.id === "P1F20");
  const out = [];
  for (const zw of [null, ...ZW_PCTS]) {
    for (const cap of [null, 25]) {
      for (const base of [live, p1f]) {
        const stopName = `${zw == null ? "ZONE" : `ZW${Math.round(zw * 100)}`}${cap ? "+S25" : ""}`;
        out.push({ ...base, id: `${stopName}+${base.id}`, stopName, lockId: base.id, stopZoneWidthPct: zw, stopCapPoints: cap });
      }
    }
  }
  return out;
}

// Zone stop, capped at N points from entry (tighter of the two).
export function cappedStop({ direction, entryPrice, stopPrice, cap }) {
  if (cap == null) return stopPrice;
  const capPx = direction === "SHORT" ? entryPrice + cap : entryPrice - cap;
  return direction === "SHORT" ? Math.min(stopPrice, capPx) : Math.max(stopPrice, capPx);
}

const LIVE_LOCK_FRAC = 0.5;

const r2 = (x) => Number(x.toFixed(2));

export function sign(direction) {
  return direction === "SHORT" ? -1 : 1;
}

// Stop that keeps `frac` of the best open profit, rounded TOWARD entry (never more than frac).
export function lockStop({ direction, entryPrice, bestFavorablePoints, frac }) {
  const lock = Math.max(0, (bestFavorablePoints || 0) * frac);
  if (direction === "SHORT") {
    return r2(Math.ceil((entryPrice - lock) / ES_TICK - 1e-9) * ES_TICK);
  }
  return r2(Math.floor((entryPrice + lock) / ES_TICK + 1e-9) * ES_TICK);
}

// Fixed-points target rounded toward entry.
export function fixedTarget({ direction, entryPrice, points }) {
  if (direction === "SHORT") return r2(Math.ceil((entryPrice - points) / ES_TICK - 1e-9) * ES_TICK);
  return r2(Math.floor((entryPrice + points) / ES_TICK + 1e-9) * ES_TICK);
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
  // Gap through the stop fills at the open (worse), otherwise at the stop.
  if (direction === "SHORT") return bar.open > stop ? bar.open : stop;
  return bar.open < stop ? bar.open : stop;
}
function targetTouched(direction, target, bar) {
  return direction === "SHORT" ? bar.low <= target : bar.high >= target;
}

/**
 * @param {object} p
 * @param {"LONG"|"SHORT"} p.direction
 * @param {number} p.entryPrice
 * @param {number} p.stopPrice   official protective stop
 * @param {number[]} p.targets   [T1, T2, T3]
 * @param {Array<{time:number,open:number,high:number,low:number,close:number}>} p.bars
 *        completed bars, ascending, all starting at/after the entry time
 * @param {object} p.variant     one of VARIANTS
 * @param {number} [p.dollarsPerPoint=5]
 */
export function simulateTrade({ direction, entryPrice, stopPrice, targets, bars, variant, dollarsPerPoint = 5, entryZone = null }) {
  if (variant.stopZoneWidthPct != null) {
    if (!entryZone) throw new Error("zone-width stop needs entryZone");
    stopPrice = zoneWidthStop({ direction, zone: entryZone, pct: variant.stopZoneWidthPct });
  }
  const s = sign(direction);
  const [t1, t2, t3] = targets;
  const c1Target = variant.c1FixedPoints
    ? fixedTarget({ direction, entryPrice, points: variant.c1FixedPoints })
    : t1;
  const contracts = [
    { id: "C1", target: c1Target, open: true, exit: null },
    { id: "C2", target: t2, open: true, exit: null },
    { id: "C3", target: t3, open: true, exit: null },
  ];
  const events = [];
  let stop = cappedStop({ direction, entryPrice, stopPrice, cap: variant.stopCapPoints ?? null });
  const initialStop = stop;
  let stopReason = "PROTECTIVE_STOP";
  let best = 0; // best favorable points from completed bars before the current bar
  let p1Reached = false; // the ORIGINAL T1 level was reached (arms the live 50% lock)
  let earlyArmed = false;
  let peakOpen = 0; // best (realized + open) points across all contracts seen
  let realized = 0;
  let prev = null;
  let lastBar = null;

  for (const bar of bars) {
    if (!contracts.some((c) => c.open)) break;
    lastBar = bar;

    // 1) Stop update from the PREVIOUS completed bar only.
    if (prev) {
      best = Math.max(best, favorable(direction, entryPrice, prev));
      let next = stop;
      let reason = stopReason;
      if (!p1Reached && variant.trigger != null && best >= variant.trigger) {
        const cand = variant.frac > 0
          ? lockStop({ direction, entryPrice, bestFavorablePoints: best, frac: variant.frac })
          : entryPrice;
        if (tighter(direction, next, cand) !== next) {
          next = cand;
          reason = cand === entryPrice ? "EARLY_BREAKEVEN" : `EARLY_LOCK_${Math.round(variant.frac * 100)}`;
        }
        if (!earlyArmed) {
          earlyArmed = true;
          events.push({ time: bar.time, kind: "EARLY_PROTECTION_ON", best: r2(best), stop: next });
        }
      }
      if (p1Reached) {
        const cand = lockStop({ direction, entryPrice, bestFavorablePoints: best, frac: LIVE_LOCK_FRAC });
        const be = entryPrice;
        const floor = tighter(direction, cand, be);
        if (tighter(direction, next, floor) !== next) {
          next = floor;
          reason = floor === entryPrice ? "BREAKEVEN_STOP" : "PROFIT_LOCK_50";
        }
      }
      if (next !== stop) {
        events.push({ time: bar.time, kind: "STOP_MOVED", from: stop, to: next, reason, best: r2(best) });
        stop = next;
        stopReason = reason;
      }
    }
    prev = bar;

    // Peak open profit (realized + open contracts at this bar's favorable extreme).
    const openCount = contracts.filter((c) => c.open).length;
    peakOpen = Math.max(peakOpen, realized + openCount * favorable(direction, entryPrice, bar));

    // 2) Stop first.
    if (stopTouched(direction, stop, bar)) {
      const px = stopFill(direction, stop, bar);
      for (const c of contracts) {
        if (!c.open) continue;
        c.open = false;
        const pts = r2(s * (px - entryPrice));
        c.exit = { time: bar.time, price: px, reason: stopReason, points: pts };
        realized += pts;
        events.push({ time: bar.time, kind: "EXIT", contract: c.id, price: px, reason: stopReason, points: pts });
      }
      break;
    }

    // 3) Targets.
    for (const c of contracts) {
      if (!c.open) continue;
      if (targetTouched(direction, c.target, bar)) {
        c.open = false;
        const pts = r2(s * (c.target - entryPrice));
        const reason = c.id === "C1" && variant.c1FixedPoints ? `FIXED_+${variant.c1FixedPoints}` : `TARGET_${c.id.slice(1)}`;
        c.exit = { time: bar.time, price: c.target, reason, points: pts };
        realized += pts;
        events.push({ time: bar.time, kind: "EXIT", contract: c.id, price: c.target, reason, points: pts });
        if (c.id === "C1" && variant.armLockOnC1Exit && !p1Reached) {
          p1Reached = true;
          events.push({ time: bar.time, kind: "LOCK_ARMED_BY_C1_EXIT" });
        }
      }
    }
    if (!p1Reached && targetTouched(direction, t1, bar)) {
      p1Reached = true;
      events.push({ time: bar.time, kind: "P1_REACHED", price: t1 });
    }
  }

  // Still open at the end of the data: mark to the last close.
  let open = false;
  let mtm = 0;
  if (contracts.some((c) => c.open)) {
    open = true;
    const px = lastBar ? lastBar.close : entryPrice;
    for (const c of contracts) {
      if (!c.open) continue;
      const pts = r2(s * (px - entryPrice));
      c.exit = { time: lastBar ? lastBar.time : null, price: px, reason: "OPEN_MARK_TO_LAST_CLOSE", points: pts };
      mtm += pts;
    }
  }
  if (lastBar) best = Math.max(best, favorable(direction, entryPrice, lastBar));

  const totalPoints = r2(contracts.reduce((a, c) => a + c.exit.points, 0));
  return {
    variant: variant.id,
    open,
    contracts: contracts.map((c) => ({ id: c.id, target: c.target, ...c.exit })),
    totalPoints,
    dollars: r2(totalPoints * dollarsPerPoint),
    peakOpenPoints: r2(peakOpen),
    peakOpenDollars: r2(peakOpen * dollarsPerPoint),
    givenBackDollars: r2(Math.max(0, peakOpen - totalPoints) * dollarsPerPoint),
    mfePoints: r2(best),
    p1Reached,
    initialStop,
    // Exited on the initial (protective) stop with all three contracts.
    protectiveStopOut: contracts.every((c) => c.exit.reason === "PROTECTIVE_STOP"),
    events,
    unrealizedPoints: r2(mtm),
  };
}

// Aggregate one variant across trades (trades in time order). `baseline` = LIVE results by key.
export function summarize(results, baselineByKey) {
  const n = results.length;
  const wins = results.filter((r) => r.dollars > 0);
  const losses = results.filter((r) => r.dollars <= 0);
  const net = results.reduce((a, r) => a + r.dollars, 0);
  let cum = 0;
  let peak = 0;
  let maxDd = 0;
  for (const r of results) {
    cum += r.dollars;
    peak = Math.max(peak, cum);
    maxDd = Math.max(maxDd, peak - cum);
  }
  let bigWinners = 0;
  let cut = 0;
  let savedLosers = 0;
  for (const r of results) {
    const b = baselineByKey ? baselineByKey.get(r.key) : null;
    if (!b) continue;
    // Big winner = the baseline trade reached P1. Cut short = the variant kept less than
    // half of the baseline profit on that trade.
    if (b.p1Reached && b.dollars > 0) {
      bigWinners += 1;
      if (r.dollars < b.dollars * 0.5) cut += 1;
    }
    if (b.dollars <= 0 && r.dollars > b.dollars + 0.01) savedLosers += 1;
  }
  const avg = (arr) => (arr.length ? arr.reduce((a, r) => a + r.dollars, 0) / arr.length : 0);
  return {
    trades: n,
    netDollars: r2(net),
    winRate: n ? r2((wins.length / n) * 100) : 0,
    avgWin: r2(avg(wins)),
    avgLoss: r2(avg(losses)),
    givenBackDollars: r2(results.reduce((a, r) => a + r.givenBackDollars, 0)),
    bigWinners,
    bigWinnersCut: cut,
    losersImproved: savedLosers,
    maxDrawdownDollars: r2(maxDd),
    open: results.filter((r) => r.open).length,
  };
}

// ---------- zone-visit proxy sample (same plan rules as Strategy 1) ----------

// Parse the owner zone file text: returns unique NEG zones {lo, hi, mid}.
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

function roundTowardEntry(direction, px) {
  return direction === "SHORT"
    ? r2(Math.ceil(px / ES_TICK - 1e-9) * ES_TICK)
    : r2(Math.floor(px / ES_TICK + 1e-9) * ES_TICK);
}

// Strategy 1 plan from zones: stop 0.25% beyond the far edge (outward to tick); P1 at the
// target-zone near edge, or 80% of the way from entry when midline-to-midline > 90 pts;
// P2/P3 at the target-zone midline.
export function planFromZones({ direction, entryPrice, zone, zones }) {
  if (direction === "LONG") {
    const stop = r2(Math.floor((zone.lo * (1 - 0.0025)) / ES_TICK + 1e-9) * ES_TICK);
    const tz = zones.filter((z) => z.lo > zone.hi && z.lo > entryPrice).sort((a, b) => a.lo - b.lo)[0];
    if (!tz) return null;
    const wide = tz.mid - zone.mid > 90;
    const p1 = wide ? roundTowardEntry("LONG", entryPrice + 0.8 * (tz.lo - entryPrice)) : tz.lo;
    const mid = roundTowardEntry("LONG", tz.mid);
    return { stop, targets: [p1, mid, mid], targetZone: tz, wide };
  }
  const stop = r2(Math.ceil((zone.hi * (1 + 0.0025)) / ES_TICK - 1e-9) * ES_TICK);
  const tz = zones.filter((z) => z.hi < zone.lo && z.hi < entryPrice).sort((a, b) => b.hi - a.hi)[0];
  if (!tz) return null;
  const wide = zone.mid - tz.mid > 90;
  const p1 = wide ? roundTowardEntry("SHORT", entryPrice - 0.8 * (entryPrice - tz.hi)) : tz.hi;
  const mid = roundTowardEntry("SHORT", tz.mid);
  return { stop, targets: [p1, mid, mid], targetZone: tz, wide };
}

/**
 * Zone-visit entries on completed detection bars (no lookahead).
 * A visit starts when the previous bar CLOSED outside zone+band and this bar touches the zone
 * or the 15% approach-side band. Direction = approach side (from above -> LONG, from below ->
 * SHORT). Entry = this bar's close, only if it closes inside the zone or band (not through the
 * far edge). `zonesAt(timeSec)` returns the owner NEG zones in force at that time.
 */
export function findZoneVisits({ bars, barSeconds, zonesAt, bandPct = 0.15, minP1Points = 5 }) {
  const out = [];
  for (let i = 1; i < bars.length; i += 1) {
    const prev = bars[i - 1];
    const bar = bars[i];
    const closeTime = bar.time + barSeconds;
    const zones = zonesAt(closeTime);
    for (const z of zones) {
      const band = (z.hi - z.lo) * bandPct;
      let direction = null;
      if (prev.close > z.hi + band && bar.low <= z.hi + band && bar.close >= z.lo && bar.close <= z.hi + band) {
        direction = "LONG";
      } else if (prev.close < z.lo - band && bar.high >= z.lo - band && bar.close <= z.hi && bar.close >= z.lo - band) {
        direction = "SHORT";
      }
      if (!direction) continue;
      const entryPrice = bar.close;
      const plan = planFromZones({ direction, entryPrice, zone: z, zones });
      if (!plan) continue;
      if (Math.abs(plan.targets[0] - entryPrice) < minP1Points) continue;
      if (sign(direction) * (entryPrice - plan.stop) <= 0) continue;
      out.push({ entryTime: closeTime, direction, entryPrice, zone: z, ...plan });
    }
  }
  return out.sort((a, b) => a.entryTime - b.entryTime);
}
