// Engine 28 — GO limit backup REPLAY (owner Dec 8 2026). RESEARCH ONLY: nothing in the app imports this file.
//
// Replays recorded Replay checks through the LIVE code of this PR:
//   Engine 3 v7 stable GO step (services/core/logic/engine3/v7/stableGo.js, #696)
//   Engine 6 GO limit evaluation (services/core/logic/engine28GoLimit/engine6GoLimit.js)
//   Engine 8 working order (services/core/logic/engine28GoLimit/workingOrder.js)
// and manages every simulated fill with the live Strategy 1 rules (copied, not imported, from the Backtester
// harness #697 bufferStop.core.js): §12 stop 0.25% beyond the far edge, P1 near edge of the next owner zone
// (80% of entry->edge when midline-to-midline > 80 pts), halfway-to-P1 breakeven, 50% lock after P1, P2/P3 at the
// target-zone midline, stop first in a shared bar. Completed bars only; no lookahead.
//
// Rebuilt, not recorded (stated in the report): the GO is rebuilt from the recorded per-minute Engine 3 v7 call
// (direction + entryOk) because the go record only exists from Dec 8 16:59 AZ; Engine 22 kill end is not
// available in the compact records (GO ends only on held 10m break / opposite call / 60-min limit); buffer 20%
// throughout; Engine 4 = recorded Engine 4 v8 side; MARKET entries = recorded live-gate approvals.
import { stepGo } from "../../../services/core/logic/engine3/v7/stableGo.js";
import { evaluateGoLimit } from "../../../services/core/logic/engine28GoLimit/engine6GoLimit.js";
import { stepWorkingOrder, applyFillResult, activeOrder, emptyStore } from "../../../services/core/logic/engine28GoLimit/workingOrder.js";
import { zoneBufferPoints } from "../../../services/core/logic/engine3/v7/zoneBuffer.js";

export const ES_TICK = 0.25;
export const MES_DOLLARS_PER_POINT = 5;
const WIDE_GAP_POINTS = 80;
const WIDE_GAP_PCT = 0.8;
const MIN = 60000;
const r2 = (x) => Number(Number(x).toFixed(2));
const sign = (d) => (d === "SHORT" ? -1 : 1);

// ---- copied from scripts/research/engine28BufferStop/bufferStop.core.js (#697) ----
export function roundOutward(direction, px) {
  return direction === "SHORT" ? r2(Math.ceil(px / ES_TICK - 1e-9) * ES_TICK) : r2(Math.floor(px / ES_TICK + 1e-9) * ES_TICK);
}
export function parseNegZones(text) {
  const seen = new Set();
  const out = [];
  const re = /NEG\s+([0-9]+(?:\.[0-9]+)?)\s*-\s*([0-9]+(?:\.[0-9]+)?)/g;
  let m;
  while ((m = re.exec(String(text || ""))) !== null) {
    const lo = Number(m[1]); const hi = Number(m[2]);
    if (!(hi > lo)) continue;
    const k = `${lo}-${hi}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ lo, hi, mid: (lo + hi) / 2 });
  }
  return out.sort((a, b) => a.lo - b.lo);
}
export function liveStop(direction, zone) {
  return direction === "SHORT" ? roundOutward("SHORT", zone.hi * 1.0025) : roundOutward("LONG", zone.lo * 0.9975);
}
export function targetZoneFor(direction, entryPrice, zone, zones) {
  if (direction === "LONG") return zones.filter((z) => z.lo > zone.hi && z.lo > entryPrice).sort((a, b) => a.lo - b.lo)[0] || null;
  return zones.filter((z) => z.hi < zone.lo && z.hi < entryPrice).sort((a, b) => b.hi - a.hi)[0] || null;
}
export function liveTargets(direction, entryPrice, zone, targetZone) {
  const edge = direction === "SHORT" ? targetZone.hi : targetZone.lo;
  const gap = direction === "SHORT" ? zone.mid - targetZone.mid : targetZone.mid - zone.mid;
  const p1 = gap > WIDE_GAP_POINTS ? roundOutward(direction === "SHORT" ? "SHORT" : "LONG", entryPrice + WIDE_GAP_PCT * (edge - entryPrice)) : edge;
  return [p1, targetZone.mid, targetZone.mid];
}
const fav = (d, entry, bar) => (d === "SHORT" ? entry - bar.low : bar.high - entry);
const tighter = (d, a, b) => (d === "SHORT" ? Math.min(a, b) : Math.max(a, b));
const stopTouched = (d, stop, bar) => (d === "SHORT" ? bar.high >= stop : bar.low <= stop);
const stopFill = (d, stop, bar) => (d === "SHORT" ? (bar.open > stop ? bar.open : stop) : bar.open < stop ? bar.open : stop);
const touched = (d, px, bar) => (d === "SHORT" ? bar.low <= px : bar.high >= px);
function lockStop(d, entry, best) {
  const lock = Math.max(0, best * 0.5);
  return d === "SHORT" ? r2(Math.ceil((entry - lock) / ES_TICK - 1e-9) * ES_TICK) : r2(Math.floor((entry + lock) / ES_TICK + 1e-9) * ES_TICK);
}
/** Live management on completed 1m bars that START at/after the fill time (ascending). */
export function simulateTrade({ direction: d, entryPrice, stopPrice, targets, bars, contracts = 3 }) {
  const s = sign(d);
  const legs = targets.slice(0, contracts).map((target, i) => ({ id: `C${i + 1}`, target, open: true, exit: null }));
  const p1 = targets[0];
  const p1Dist = s * (p1 - entryPrice);
  let stop = stopPrice, stopReason = "PROTECTIVE_STOP", best = 0, p1Reached = false, beArmed = false, prev = null, lastBar = null;
  for (const bar of bars) {
    if (!legs.some((c) => c.open)) break;
    lastBar = bar;
    if (prev) {
      best = Math.max(best, fav(d, entryPrice, prev));
      if (p1Reached) {
        const floor = tighter(d, lockStop(d, entryPrice, best), entryPrice);
        if (tighter(d, stop, floor) !== stop) { stop = floor; stopReason = floor === entryPrice ? "BREAKEVEN_STOP" : "PROFIT_LOCK_50"; }
      } else if (!beArmed && p1Dist > 0 && best >= p1Dist * 0.5) {
        beArmed = true;
        if (tighter(d, stop, entryPrice) !== stop) { stop = entryPrice; stopReason = "BREAKEVEN_STOP"; }
      }
    }
    prev = bar;
    if (stopTouched(d, stop, bar)) {
      const px = stopFill(d, stop, bar);
      for (const c of legs) if (c.open) { c.open = false; c.exit = { time: bar.time, price: px, reason: stopReason, points: r2(s * (px - entryPrice)) }; }
      break;
    }
    for (const c of legs) {
      if (!c.open || !touched(d, c.target, bar)) continue;
      c.open = false;
      c.exit = { time: bar.time, price: c.target, reason: `TARGET_${c.id.slice(1)}`, points: r2(s * (c.target - entryPrice)) };
    }
    if (!p1Reached && touched(d, p1, bar)) p1Reached = true;
  }
  let open = false;
  if (legs.some((c) => c.open)) {
    open = true;
    const px = lastBar ? lastBar.close : entryPrice;
    for (const c of legs) if (c.open) c.exit = { time: lastBar ? lastBar.time : null, price: px, reason: "OPEN_MARK_TO_LAST_CLOSE", points: r2(s * (px - entryPrice)) };
  }
  const totalPoints = r2(legs.reduce((a, c) => a + c.exit.points, 0));
  return { open, totalPoints, dollars: r2(totalPoints * MES_DOLLARS_PER_POINT), p1Reached, protectiveStopHit: legs.some((c) => c.exit.reason === "PROTECTIVE_STOP"),
    exitTimeSec: Math.max(...legs.map((c) => c.exit.time ?? 0)), exits: legs.map((c) => c.exit.reason) };
}
// ---- end of copy ----

/** Approach side at time t from completed 1m closes: the last close outside zone + band. */
export function approachSideAt(bars1m, tMs, zone, band) {
  for (let i = bars1m.length - 1; i >= 0; i--) {
    const b = bars1m[i];
    if ((b.time + 60) * 1000 > tMs) continue;
    if (b.close > zone.hi + band) return "ABOVE";
    if (b.close < zone.lo - band) return "BELOW";
    if ((b.time + 60) * 1000 < tMs - 24 * 3600e3) break;
  }
  return null;
}

/** Start of the current visit (last entry into zone + band from outside) from completed 1m closes. */
export function visitStartAt(bars1m, tMs, zone, band) {
  let start = null;
  for (let i = bars1m.length - 1; i >= 0; i--) {
    const b = bars1m[i];
    if ((b.time + 60) * 1000 > tMs) continue;
    const inside = b.close >= zone.lo - band && b.close <= zone.hi + band;
    if (!inside) break;
    start = b.time;
    if ((b.time + 60) * 1000 < tMs - 24 * 3600e3) break;
  }
  return start;
}

/** Bars (ascending, `time` = open sec) completed by tMs. Binary search on a sorted array. */
export function completedBy(bars, tMs, barSec) {
  let lo = 0, hi = bars.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if ((bars[m].time + barSec) * 1000 <= tMs) lo = m + 1; else hi = m; }
  return bars.slice(0, lo);
}

/**
 * Walk the checks. Returns { limits: [...], markets: [...], gos: n }.
 * @param checks [{ tMs, price, dir, entryOk, held, zone:{lo,hi}|null, e4dir, gateApproved }] ascending
 * @param zonesAt (tMs) -> owner zones [{lo,hi,mid}]
 */
export function replayGoLimit({ checks, bars1m, bars5m, bars10m, todTable = null, zonesAt, maxMinutes = 60 }) {
  let goState = null;
  let store = emptyStore();
  let trade = null; // { dir, entryType, entry, fillMs, exitMs, result }
  const limits = [];
  const markets = [];
  let gos = 0;
  const byKey = new Map();
  const goSeen = new Map(); // goKey -> actions / blockers seen while the GO was active
  const tradeDirAt = (t) => (trade && t < trade.exitMs ? trade.dir : null);
  for (const c of checks) {
    const t = c.tMs;
    const openDir = tradeDirAt(t);
    const zone = c.zone ? { lo: c.zone.lo, hi: c.zone.hi, mid: (c.zone.lo + c.zone.hi) / 2 } : null;
    const band = zone ? zoneBufferPoints(zone.hi - zone.lo) : null;
    const b1 = completedBy(bars1m, t, 60);
    const g = zone ? { low: zone.lo, high: zone.hi, midline: zone.mid, band } : null;
    const bufferSide = zone ? approachSideAt(b1, t, zone, band) : null;
    const vs = zone ? visitStartAt(b1, t, zone, band) : null;
    const startOk = c.entryOk === "yes" && (c.dir === "LONG" || c.dir === "SHORT") && Boolean(g);
    const run = stepGo({ prior: goState, now: t, price: c.price, call: { direction: c.dir, grade: "A", heldCycles: c.held ?? 0, call: null },
      startOk, g, bufferSide, visitId: zone ? `${zone.lo}|${zone.hi}|${vs ?? "?"}` : null, bars10m: completedBy(bars10m, t, 600).map((b) => ({ ...b, startMs: b.time * 1000, closeTimeMs: (b.time + 600) * 1000 })),
      killed: { killed: false, when: null, reason: null }, openTradeDirection: openDir, maxMinutes });
    if (run.record.active && run.record.startedThisCycle) gos += 1;
    goState = run.state;
    const v7 = { ok: true, health: { ok: true }, evaluatedAt: new Date(t).toISOString(), go: run.record };
    const engine4V8 = { side: c.e4dir === "LONG" ? "BUYERS" : c.e4dir === "SHORT" ? "SELLERS" : null };
    const decision = evaluateGoLimit({ v7, engine4V8, bars5m: completedBy(bars5m, t, 300), todTable, openTradeDirection: openDir, store, evaluationTimeMs: t });
    if (decision.goKey && decision.goActive) {
      const seen = goSeen.get(decision.goKey) ?? { side: decision.side, actions: new Set(), blockers: new Set() };
      seen.actions.add(decision.action);
      for (const b of decision.blockers) seen.blockers.add(b);
      goSeen.set(decision.goKey, seen);
    }

    // MARKET path (unchanged): recorded live-gate approval, nothing open, no working order. Fill = last 1m close (#627).
    if (!openDir && !activeOrder(store) && c.gateApproved && (c.dir === "LONG" || c.dir === "SHORT") && zone) {
      const last = b1.at(-1);
      const tz = last ? targetZoneFor(c.dir, last.close, zone, zonesAt(t)) : null;
      if (last && tz) {
        const targets = liveTargets(c.dir, last.close, zone, tz);
        const result = simulateTrade({ direction: c.dir, entryPrice: last.close, stopPrice: liveStop(c.dir, zone), targets, bars: bars1m.filter((b) => b.time * 1000 >= t) });
        trade = { dir: c.dir, entryType: "MARKET", entry: last.close, fillMs: t, exitMs: result.open ? Infinity : (result.exitTimeSec + 60) * 1000, result };
        markets.push({ tMs: t, dir: c.dir, entry: last.close, zone, targets, result });
      }
    }

    // Engine 8: adapter result for an ALLOW (stop / targets from the limit; no target zone -> not READY).
    let order8 = null;
    if (decision.action === "RETEST_LIMIT_ALLOW" && zone) {
      const tz = targetZoneFor(decision.side, decision.limitPrice, zone, zonesAt(t));
      const ready = Boolean(tz);
      order8 = { status: "RETEST_LIMIT_WORKING_REQUESTED", executable: false, officialStopPrice: liveStop(decision.side, zone),
        officialTargets: tz ? liveTargets(decision.side, decision.limitPrice, zone, tz).map((p, i) => ({ targetId: `T${i + 1}`, price: p })) : [],
        retestLimit: { goKey: decision.goKey, side: decision.side, limitPrice: decision.limitPrice, visitId: decision.visitId, expiresAtMs: decision.expiresAtMs,
          adapterStatus: ready ? "READY_TO_CREATE_PAPER_ORDER" : "BLOCKED_NO_TARGET_ZONE", adapterExecutable: ready } };
    }
    const step = stepWorkingOrder({ store, decision, engine8PaperOrder: order8, bars1m: b1.slice(-90), nowMs: t, killSwitch: false, openTradeDirection: tradeDirAt(t) });
    store = step.store;
    for (const ev of step.events) {
      const o = store.orders[ev.goKey];
      if (ev.type === "PLACED") { const rec = { goKey: o.goKey, side: o.side, limitPrice: o.limitPrice, placedAtMs: o.placedAtMs, stop: o.stop, targets: o.frozenOrder.officialTargets.map((x) => x.price), zone, status: "WORKING", startPrice: c.price }; limits.push(rec); byKey.set(o.goKey, rec); }
      if (ev.type === "CANCELLED") Object.assign(byKey.get(ev.goKey) ?? {}, { status: "CANCELLED", cancelReason: o.cancelReason, endMs: t });
    }
    if (step.fillRequest) {
      const o = store.orders[step.fillRequest];
      const applied = applyFillResult({ store, goKey: o.goKey, result: { ok: true, fillCreated: true, tradeId: `SIM-${o.goKey}` }, nowMs: t });
      store = applied.store;
      const rec = byKey.get(o.goKey);
      const result = simulateTrade({ direction: o.side, entryPrice: o.limitPrice, stopPrice: o.stop, targets: rec.targets, bars: bars1m.filter((b) => b.time * 1000 >= o.fill.barCloseMs) });
      Object.assign(rec, { status: "FILLED", fillMs: o.fill.barCloseMs, result, falseFill: result.protectiveStopHit && !result.p1Reached });
      trade = { dir: o.side, entryType: "RETEST_LIMIT", entry: o.limitPrice, fillMs: o.fill.barCloseMs, exitMs: result.open ? Infinity : (result.exitTimeSec + 60) * 1000, result };
    }
  }
  return { limits, markets, gos, goSeen };
}
