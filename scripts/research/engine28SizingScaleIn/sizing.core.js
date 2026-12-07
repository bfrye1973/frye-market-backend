// Engine 28 Backtester — $300 sizing + scale-in test (#435, owner approval Dec 7 2026 10:48 AZ).
// RESEARCH ONLY. Pure functions: no network, no file access, no order authority.
//
// Management is the live Engine 9 rule set, same conventions as the PR #594 / #656 harness:
//   - stop = official stop (0.25% past the far zone edge)
//   - C1 exits at P1; C2/C3 at P2/P3 (target-zone midline)
//   - after P1: stop = max(breakeven, 50% of best open profit), tighten only
//   - a bar's extreme moves the lock stop only from the NEXT bar (no same-bar lookahead)
//   - stop and target in the same bar: the STOP counts first; a gap through a stop fills at the open
// Added here:
//   - start with `startContracts` (C1..Cn)
//   - optional scale-in: the first time open profit reaches +trigger pts BEFORE P1, the stop on all
//     open contracts moves to the original entry and contracts are added up to 3 at entry +/- trigger.
//     Added contracts keep the numbering (C2/C3 -> P2/P3) and the same stop and targets.
//   - trigger bar: if the original stop is touched in that bar the stop counts first (no add).
//     Whether the new breakeven stop is hit later in the SAME bar is judged by the usual OHLC path
//     (sameBar "path": open nearer the low -> O-L-H-C, else O-H-L-C; only the part of the bar after
//     the trigger can hit the new stop), or worst case (sameBar "worst": any touch of the entry in
//     that bar stops the trade out after the add). Later bars use the normal rules.

const ES_TICK = 0.25;
const r2 = (x) => Number(x.toFixed(2));
const sign = (d) => (d === "SHORT" ? -1 : 1);

export const DOLLARS_PER_POINT = 5;
export const RISK_BUDGET = 300;
export const MAX_CONTRACTS = 3;

export const VARIANTS = Object.freeze([
  { id: "V0", label: "Fixed 3 MES (live)", sizing: "fixed" },
  { id: "V1", label: "$300 sizing, skip if 0", sizing: "risk", zero: "skip" },
  { id: "V1b", label: "$300 sizing, 1 MES if 0", sizing: "risk", zero: "one" },
  { id: "V2a", label: "$300 sizing + scale-in at +20", sizing: "risk", zero: "skip", trigger: 20 },
  { id: "V2", label: "$300 sizing + scale-in at +30", sizing: "risk", zero: "skip", trigger: 30 },
  { id: "V2b", label: "$300 sizing + scale-in at +40", sizing: "risk", zero: "skip", trigger: 40 },
]);

/** Contracts at entry for a variant. 0 = skip. */
export function contractsFor(variant, stopPoints, dpp = DOLLARS_PER_POINT) {
  if (variant.sizing === "fixed") return MAX_CONTRACTS;
  const n = Math.min(MAX_CONTRACTS, Math.floor(RISK_BUDGET / (stopPoints * dpp) + 1e-9));
  if (n > 0) return n;
  return variant.zero === "one" ? 1 : 0;
}

function fav(d, entry, bar) {
  return d === "SHORT" ? entry - bar.low : bar.high - entry;
}
function tighter(d, a, b) {
  return d === "SHORT" ? Math.min(a, b) : Math.max(a, b);
}
function stopTouched(d, stop, bar) {
  return d === "SHORT" ? bar.high >= stop : bar.low <= stop;
}
function stopFill(d, stop, bar) {
  if (d === "SHORT") return bar.open > stop ? bar.open : stop;
  return bar.open < stop ? bar.open : stop;
}
function touched(d, px, bar) {
  return d === "SHORT" ? bar.low <= px : bar.high >= px;
}
function lockStop(d, entry, best) {
  const lock = Math.max(0, best * 0.5);
  if (d === "SHORT") return r2(Math.ceil((entry - lock) / ES_TICK - 1e-9) * ES_TICK);
  return r2(Math.floor((entry + lock) / ES_TICK + 1e-9) * ES_TICK);
}

/** After the trigger inside its bar, does price come back to the (breakeven) stop? */
export function sameBarStopAfterTrigger(d, stop, bar, mode = "path") {
  if (mode === "worst") return stopTouched(d, stop, bar);
  const lowFirst = bar.open - bar.low <= bar.high - bar.open; // O-L-H-C
  if (d === "LONG") return lowFirst ? bar.close <= stop : bar.low <= stop; // trigger is near the high
  return lowFirst ? bar.high >= stop : bar.close >= stop; // SHORT: trigger is near the low
}

/**
 * @param {object} p
 * @param {"LONG"|"SHORT"} p.direction
 * @param {number} p.entryPrice
 * @param {number} p.stopPrice
 * @param {number[]} p.targets [P1, P2, P3]
 * @param {Array<{time,open,high,low,close}>} p.bars completed bars at/after entry, ascending
 * @param {number} p.startContracts 1..3
 * @param {number|null} [p.trigger] scale-in trigger in points (null = no scale-in)
 */
export function simulateSized({ direction, entryPrice, stopPrice, targets, bars, startContracts, trigger = null, sameBar = "path", dollarsPerPoint = DOLLARS_PER_POINT }) {
  const d = direction;
  const s = sign(d);
  const legs = [];
  const addLeg = (i, fillPrice, time) => legs.push({ id: `C${i + 1}`, target: targets[i], fill: fillPrice, fillTime: time, open: true, exit: null });
  for (let i = 0; i < startContracts; i += 1) addLeg(i, entryPrice, bars[0]?.time ?? null);
  const events = [];
  let stop = stopPrice;
  let stopReason = "PROTECTIVE_STOP";
  let best = 0;
  let p1Reached = false;
  let triggered = false;
  let scaledIn = 0;
  let addPrice = null;
  let prev = null;
  let lastBar = null;
  const exitLeg = (c, px, time, reason) => {
    c.open = false;
    const pts = r2(s * (px - c.fill));
    c.exit = { time, price: px, reason, points: pts };
    events.push({ time, kind: "EXIT", contract: c.id, price: px, reason, points: pts });
  };
  for (const bar of bars) {
    if (!legs.some((c) => c.open)) break;
    lastBar = bar;
    if (prev) {
      best = Math.max(best, fav(d, entryPrice, prev));
      if (p1Reached) {
        const floor = tighter(d, lockStop(d, entryPrice, best), entryPrice);
        if (tighter(d, stop, floor) !== stop) {
          stop = floor;
          stopReason = floor === entryPrice ? "BREAKEVEN_STOP" : "PROFIT_LOCK_50";
          events.push({ time: bar.time, kind: "STOP_MOVED", to: floor, reason: stopReason });
        }
      }
    }
    prev = bar;
    // 1) current stop first
    if (stopTouched(d, stop, bar)) {
      const px = stopFill(d, stop, bar);
      for (const c of legs) if (c.open) exitLeg(c, px, bar.time, stopReason);
      break;
    }
    // 2) scale-in trigger (before P1 only)
    // (when P1 is no further than the trigger, P1 always comes first: no scale-in)
    if (trigger != null && !triggered && !p1Reached && s * (targets[0] - entryPrice) > trigger) {
      const trigPx = r2(entryPrice + s * trigger);
      if (touched(d, trigPx, bar)) {
        triggered = true;
        stop = tighter(d, stop, entryPrice);
        stopReason = "BREAKEVEN_STOP";
        const have = legs.length;
        for (let i = have; i < MAX_CONTRACTS; i += 1) addLeg(i, trigPx, bar.time);
        scaledIn = MAX_CONTRACTS - have;
        addPrice = scaledIn ? trigPx : null;
        events.push({ time: bar.time, kind: "SCALE_IN", price: trigPx, added: scaledIn });
        if (sameBarStopAfterTrigger(d, stop, bar, sameBar)) {
          for (const c of legs) if (c.open) exitLeg(c, stop, bar.time, "BREAKEVEN_STOP_SAME_BAR");
          break;
        }
      }
    }
    // 3) targets
    for (const c of legs) {
      if (c.open && touched(d, c.target, bar)) exitLeg(c, c.target, bar.time, `TARGET_${c.id.slice(1)}`);
    }
    if (!p1Reached && touched(d, targets[0], bar)) {
      p1Reached = true;
      events.push({ time: bar.time, kind: "P1_REACHED", price: targets[0] });
    }
  }
  let open = false;
  if (legs.some((c) => c.open)) {
    open = true;
    const px = lastBar ? lastBar.close : entryPrice;
    for (const c of legs) if (c.open) c.exit = { time: lastBar?.time ?? null, price: px, reason: "OPEN_MARK_TO_LAST_CLOSE", points: r2(s * (px - c.fill)) };
  }
  const totalPoints = r2(legs.reduce((a, c) => a + c.exit.points, 0));
  return {
    open,
    startContracts,
    finalContracts: legs.length,
    scaledIn,
    addPrice,
    riskAtEntryDollars: r2(startContracts * Math.abs(entryPrice - stopPrice) * dollarsPerPoint),
    riskAfterAddDollars: scaledIn ? r2(scaledIn * trigger * dollarsPerPoint) : null,
    p1Reached,
    contracts: legs.map((c) => ({ id: c.id, target: c.target, fill: c.fill, ...c.exit })),
    totalPoints,
    dollars: r2(totalPoints * dollarsPerPoint),
    events,
  };
}

/** results: [{ key, entrySec, skipped, dollars, scaledIn }] in any order. */
export function summarize(results) {
  const taken = results.filter((r) => !r.skipped).sort((a, b) => a.entrySec - b.entrySec);
  const wins = taken.filter((r) => r.dollars > 0);
  const losses = taken.filter((r) => r.dollars <= 0);
  const avg = (a) => (a.length ? a.reduce((x, r) => x + r.dollars, 0) / a.length : 0);
  let eq = 0;
  let peak = 0;
  let mdd = 0;
  for (const r of taken) {
    eq += r.dollars;
    peak = Math.max(peak, eq);
    mdd = Math.max(mdd, peak - eq);
  }
  return {
    trades: results.length,
    taken: taken.length,
    skipped: results.length - taken.length,
    scaledIn: taken.filter((r) => r.scaledIn > 0).length,
    open: taken.filter((r) => r.open).length,
    netDollars: r2(eq),
    winRate: taken.length ? r2((wins.length / taken.length) * 100) : 0,
    wins: wins.length,
    avgWin: r2(avg(wins)),
    avgLoss: r2(avg(losses)),
    largestLoss: r2(Math.min(0, ...taken.map((r) => r.dollars))),
    maxDrawdown: r2(mdd),
  };
}
