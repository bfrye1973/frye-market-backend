// Engine 9 v2 — trade management, one pure step (docs/engines/ENGINE9.md R4-R8, R13, states, D1/D2).
//
// advanceManagement() takes the stored state of ONE open Strategy 1 PAPER trade, the trade as the
// Engine 10 journal holds it, and the 1m bars the runner fetched, and returns the next state plus
// the exits to request from Engine 8. No I/O, no clock, no globals: the same inputs always give the
// same outputs, so it is safe to restart at any point.
//
// The design fixes the v1 root cause (#986): state is never rebuilt from a rolling bar window.
//   - Only bars AFTER the stored cursor are processed; each bar once, in time order.
//   - The stop is stored and only tightens (R6): no restart or missing data can loosen it.
//   - An unclear bar or missing bars never freeze the trade (pending owner D1 / D2 policies).
//   - The journal is the truth for what has exited: owner manual exits included.
//   - Exits are requests: they stay `pending` until the journal confirms them, and are re-sent with
//     the same stable id (Engine 8 ignores a repeat), so a lost response can never double-exit.
import {
  ES_TICK, HALFWAY_BREAKEVEN_FRACTION, PROFIT_LOCK_FRACTION, roundTowardEntry, sign, tighterStop,
} from "./rules.js";

export const STATE_VERSION = 1;
const MIN = 60_000;
const STALE_FEED_MS = 5 * MIN;

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const up = (v) => String(v ?? "").trim().toUpperCase();
// Bars are 1m in live trading. A backtest may pass 5m bars (barMs = 300000) where 1m bars don't exist;
// every time rule below (closed bar, next bar, gaps) then works in whole bars of that length.
const floorTo = (ms, barMs) => Math.floor(ms / barMs) * barMs;
const minuteOf = (ms) => floorTo(ms, MIN);

// ---------- the trade as Engine 10 records it ----------
export function readTrade(trade) {
  const direction = up(trade?.direction ?? trade?.identity?.direction);
  const plan = trade?.openingPlan || {};
  const blocks = (plan?.threeBlockManagement?.blocks || [])
    .filter((b) => b?.blockId && num(b.contracts) > 0 && num(b.targetPrice) !== null)
    .map((b, i) => ({
      blockId: String(b.blockId), targetId: b.targetId ?? null, contracts: num(b.contracts),
      targetPrice: num(b.targetPrice), afterExitAction: b.afterExitAction ?? null,
      sequence: num(b.sequence) ?? i + 1,
    }))
    .sort((a, b) => a.sequence - b.sequence);
  const events = Array.isArray(trade?.events) ? trade.events : [];
  const exitedQty = {};
  let lastEventMs = null;
  for (const e of events) {
    const q = num(e?.fillQuantity) ?? num(e?.qtyClosed) ?? 0;
    const t = Date.parse(e?.ts ?? e?.time ?? e?.timestamp ?? "");
    if (Number.isFinite(t)) lastEventMs = lastEventMs === null ? t : Math.max(lastEventMs, t);
    if (e?.blockId && q > 0) exitedQty[String(e.blockId)] = (exitedQty[String(e.blockId)] || 0) + q;
  }
  return {
    tradeId: trade?.tradeId ?? trade?.identity?.tradeId ?? null,
    planId: trade?.identity?.planId ?? plan?.planId ?? null,
    direction,
    status: up(trade?.status),
    entryPrice: num(trade?.entry?.price),
    entryMs: Date.parse(trade?.entry?.time ?? ""),
    contract: trade?.entry?.marketEntry?.contract ?? null,
    remaining: num(trade?.qty?.remainingQty),
    officialStop: num(plan?.officialStopPrice),
    blocks,
    exitedQty,
    lastEventMs,
  };
}

// ---------- rule math (same results as v1 logic/engine9/profitLock.js) ----------
const favorable = (direction, entry, bar) => (direction === "SHORT" ? entry - bar.low : bar.high - entry);
export function profitLockStop(direction, entry, best) {
  return roundTowardEntry(direction, entry + sign(direction) * Math.max(0, best || 0) * PROFIT_LOCK_FRACTION);
}
function halfwayReached(direction, entry, p1, best) {
  if (p1 === null || !(sign(direction) * (p1 - entry) > 0)) return false;
  return (best || 0) >= Math.abs(p1 - entry) * HALFWAY_BREAKEVEN_FRACTION;
}
const stopHit = (d, stop, bar) => (d === "LONG" ? bar.low <= stop : bar.high >= stop);
const stopAtOpen = (d, stop, bar) => (d === "LONG" ? bar.open <= stop : bar.open >= stop);
const targetHit = (d, t, bar) => (d === "LONG" ? bar.high >= t : bar.low <= t);
const targetAtOpen = (d, t, bar) => (d === "LONG" ? bar.open >= t : bar.open <= t);

function stopReasonOf(s) {
  if (s.lockArmed && s.currentStop !== s.entryPrice) return "PROFIT_LOCK_STOP";
  if (s.currentStop === s.entryPrice) return "BREAKEVEN_STOP";
  return "PROTECTIVE_STOP";
}

// ---------- bars ----------
// Closed, valid, de-duplicated, in time order. A minute with two different OHLC rows is a conflict.
export function cleanBars(rawBars, nowMs, barMs = MIN) {
  const byMinute = new Map();
  const problems = [];
  for (const b of Array.isArray(rawBars) ? rawBars : []) {
    const timeMs = num(b?.timeMs) ?? (num(b?.time) !== null ? (num(b.time) > 1e12 ? num(b.time) : num(b.time) * 1000) : null);
    const bar = { timeMs: timeMs === null ? null : floorTo(timeMs, barMs), open: num(b?.open), high: num(b?.high), low: num(b?.low), close: num(b?.close) };
    if (bar.timeMs === null || [bar.open, bar.high, bar.low, bar.close].some((v) => v === null) || bar.high < bar.low) {
      problems.push({ type: "BAR_INVALID", bar: b });
      continue;
    }
    if (bar.timeMs + barMs > nowMs) continue; // still forming
    const prev = byMinute.get(bar.timeMs);
    if (prev && (prev.open !== bar.open || prev.high !== bar.high || prev.low !== bar.low || prev.close !== bar.close)) {
      problems.push({ type: "BAR_CONFLICT", timeMs: bar.timeMs });
      continue;
    }
    byMinute.set(bar.timeMs, bar);
  }
  return { bars: [...byMinute.values()].sort((a, b) => a.timeMs - b.timeMs), problems };
}

// ---------- state ----------
export function newState(t) {
  const p1 = t.blocks[0]?.targetPrice ?? null;
  const s = {
    stateVersion: STATE_VERSION,
    tradeId: t.tradeId,
    planId: t.planId,
    contract: t.contract,
    direction: t.direction,
    entryPrice: t.entryPrice,
    entryMs: t.entryMs,
    officialStop: t.officialStop,
    target1Price: p1,
    cursorMs: null,
    bestFavorablePoints: 0,
    bestFavorableAtMs: null,
    currentStop: t.officialStop,
    stopReason: "PROTECTIVE_STOP",
    halfwayArmedAtBarMs: null,
    lockArmed: false,
    exitedBlocks: [],
    remaining: t.remaining,
    pending: [],
    flags: [],
    closed: false,
    bootstrap: null,
  };
  s.stopReason = stopReasonOf(s);
  return s;
}

function addFlag(s, flag, alerts) {
  const key = `${flag.type}:${flag.fromMs ?? flag.timeMs ?? ""}`;
  if (s.flags.some((f) => f.key === key)) return;
  s.flags.push({ key, ...flag });
  alerts.push({ type: flag.type, ...flag });
}

/**
 * One management step for one trade.
 * @param {object} o
 * @param {object|null} o.state        stored state (null = first time this trade is seen)
 * @param {object} o.trade             the Engine 10 journal trade (OPEN, PAPER, Strategy 1)
 * @param {object} o.feed              { bars, resolvedSymbol, contractOk } from the runner
 * @param {number} o.nowMs
 * @param {object} o.policy            readPolicy() from rules.js
 * @param {function} [o.isExpectedGap] (fromMs, toMs) => true if every minute in the gap is outside the ES session
 * @param {number} [o.barMs]          bar length: 60000 (live, default) or 300000 (backtest weeks without 1m bars)
 * @param {object} [o.seed]            first-time only, used only when the bars from entry are missing:
 *                                     { stop, halfwayArmedAtMs } from v1 / Ironbeam (tightest known)
 * @param {object|null} [o.lineAgainst] { color, atMs } when the 30-minute ES Master line turned against this trade
 *                                     (logic/strategy1/esMasterLine.js, Brian Dec 30 2026 14:21): get out, all contracts
 * @returns {{ state, effects, alerts, status, reasons }}
 */
export function advanceManagement({ state, trade, feed, nowMs, policy, isExpectedGap = () => false, seed = {}, barMs = MIN, lineAgainst = null }) {
  const t = readTrade(trade);
  const alerts = [];
  const reasons = [];
  if (!["LONG", "SHORT"].includes(t.direction) || t.entryPrice === null || !Number.isFinite(t.entryMs)) {
    return { state, effects: [], alerts: [{ type: "TRADE_UNREADABLE", tradeId: t.tradeId }], status: "TRADE_UNREADABLE", reasons: ["NO_DIRECTION_OR_ENTRY"] };
  }
  if (t.officialStop === null || !(sign(t.direction) * (t.entryPrice - t.officialStop) > 0) || t.blocks.length === 0) {
    return { state, effects: [], alerts: [{ type: "PLAN_UNREADABLE", tradeId: t.tradeId }], status: "PLAN_UNREADABLE", reasons: ["NO_VALID_STOP_OR_BLOCKS"] };
  }

  const first = !state;
  const s = first ? newState(t) : structuredClone(state);
  if (first) s.barMs = barMs;
  if (s.stateVersion !== STATE_VERSION || s.tradeId !== t.tradeId || (s.barMs ?? MIN) !== barMs) {
    return { state, effects: [], alerts: [{ type: "STATE_MISMATCH", tradeId: t.tradeId }], status: "STATE_MISMATCH", reasons: ["STATE_VERSION_OR_TRADE_MISMATCH"] };
  }

  // 1. The journal is the truth: confirm pending exits, apply exits booked elsewhere (owner, Engine 8).
  // `journalExited` = confirmed by Engine 10. `exited` also holds exits Engine 9 already requested,
  // so they are never requested twice from new bars; only the journal confirms a pending request.
  const journalExited = new Set(t.blocks.filter((b) => (t.exitedQty[b.blockId] || 0) > 0).map((b) => b.blockId));
  const exited = new Set([...s.exitedBlocks, ...journalExited]);
  if (journalExited.has(t.blocks[0].blockId) && !s.lockArmed && t.blocks.length > 1) {
    s.lockArmed = true; // R5: C1 out at P1 (whoever booked it) arms the 50% lock
    s.currentStop = tighterStop(t.direction, s.currentStop, s.entryPrice);
  }
  s.exitedBlocks = [...exited];
  if (t.remaining !== null) s.remaining = t.remaining;
  const journalClosed = t.status === "CLOSED" || (t.remaining !== null && t.remaining <= 0);
  s.pending = s.pending.filter((p) => !(journalClosed || (p.blockId && journalExited.has(p.blockId))));
  if (journalClosed) {
    s.closed = true;
    s.stopReason = stopReasonOf(s);
    return { state: s, effects: [], alerts, status: "CLOSED_IN_JOURNAL", reasons };
  }
  if (s.pending.length > 0) {
    // Not confirmed yet: send the same requests again (same ids; Engine 8 ignores repeats). No new bars.
    return { state: s, effects: s.pending.map((p) => ({ ...p, retry: true })), alerts, status: "PENDING_EXITS_RESENT", reasons: ["WAITING_FOR_JOURNAL_CONFIRMATION"] };
  }

  // 2. The feed.
  if (feed?.contractOk === false) {
    addFlag(s, { type: "CONTRACT_MISMATCH", tradeContract: t.contract, feedContract: feed?.resolvedSymbol ?? null, timeMs: minuteOf(nowMs) }, alerts);
    return { state: s, effects: [], alerts, status: "CONTRACT_MISMATCH", reasons: ["BARS_NOT_FROM_TRADE_CONTRACT"] };
  }
  const { bars, problems } = cleanBars(feed?.bars, nowMs, barMs);
  if (problems.some((p) => p.type === "BAR_CONFLICT")) {
    addFlag(s, { type: "BAR_CONFLICT", timeMs: problems.find((p) => p.type === "BAR_CONFLICT").timeMs }, alerts);
    return { state: s, effects: [], alerts, status: "BAR_CONFLICT", reasons: ["TWO_DIFFERENT_BARS_FOR_ONE_MINUTE"] };
  }
  const latest = bars.length ? bars[bars.length - 1].timeMs : null;
  // Stale = more than 5 minutes of OPEN market with no new closed bar. Minutes when ES is closed
  // (daily break, weekend, holiday) never count, so the first cycles after the reopen are not stale.
  const staleFromMs = latest === null ? null : latest + barMs;
  const staleToMs = nowMs - STALE_FEED_MS;
  if (latest === null || (staleToMs > staleFromMs && !isExpectedGap(staleFromMs, staleToMs))) {
    addFlag(s, { type: "SOURCE_STALE", timeMs: minuteOf(nowMs), latestBarMs: latest }, alerts);
    return { state: s, effects: [], alerts, status: "SOURCE_STALE", reasons: ["NO_FRESH_CLOSED_1M_BAR"] };
  }

  // 3. First time: where to start, and is the history complete?
  const firstEligibleMs = floorTo(t.entryMs, barMs) + barMs; // the fill's own bar is partly before entry
  if (first) {
    const afterEntry = bars.filter((b) => b.timeMs >= firstEligibleMs);
    const verified = afterEntry.length > 0 && afterEntry[0].timeMs === firstEligibleMs;
    s.bootstrap = verified ? "BOOTSTRAP_VERIFIED" : "BOOTSTRAP_UNVERIFIED";
    if (!verified) {
      // The bars from entry are gone (e.g. trade older than the source window). Start from the tightest
      // known stop (seed), never invent the missing extremes, alert, then manage the bars that exist (D2).
      addFlag(s, { type: "COVERAGE_GAP", fromMs: firstEligibleMs, toMs: (afterEntry[0]?.timeMs ?? latest + barMs) - barMs, outcome: "EXECUTION_OUTCOME_UNKNOWN", at: "BOOTSTRAP" }, alerts);
      // Seeds (v1's durable breakeven record, a known tighter stop) fill in ONLY what the missing bars
      // would have shown: a breakeven armed before the first bar we still have. Never looser.
      const firstAvailableMs = afterEntry[0]?.timeMs ?? latest + barMs;
      const seedArm = num(seed?.halfwayArmedAtMs);
      if (seedArm !== null && seedArm < firstAvailableMs) {
        s.halfwayArmedAtBarMs = seedArm;
        s.currentStop = tighterStop(t.direction, s.currentStop, s.entryPrice);
      }
      if (num(seed?.stop) !== null) s.currentStop = tighterStop(t.direction, s.currentStop, num(seed.stop));
      s.stopReason = stopReasonOf(s);
      if (policy.coverageGap === "HOLD") return { state: s, effects: [], alerts, status: "HOLD_COVERAGE_GAP", reasons: ["BOOTSTRAP_UNVERIFIED"] };
      s.cursorMs = (afterEntry[0]?.timeMs ?? latest + barMs) - barMs;
    } else {
      s.cursorMs = firstEligibleMs - barMs;
    }
  }

  // Bars already covered by the journal's last booked event (exits Engine 9 did not request in this
  // state, e.g. booked by v1 before cutover) only build the best-profit record (v1 parity).
  const replayUntilMs = first && t.lastEventMs !== null ? floorTo(t.lastEventMs, barMs) + barMs : null;

  const effects = [];
  const p1 = t.blocks[0].targetPrice;
  const lastBlock = t.blocks[t.blocks.length - 1];
  let status = "OK";

  const afterBar = (bar) => {
    // A bar's extreme moves the stop from the NEXT bar on (R7).
    const fav = favorable(t.direction, s.entryPrice, bar);
    if (fav > s.bestFavorablePoints) { s.bestFavorablePoints = fav; s.bestFavorableAtMs = bar.timeMs; }
    let candidate;
    if (s.lockArmed) candidate = profitLockStop(t.direction, s.entryPrice, s.bestFavorablePoints);
    else if (s.halfwayArmedAtBarMs !== null) candidate = s.entryPrice;
    else if (policy.halfwayBreakevenEnabled && halfwayReached(t.direction, s.entryPrice, p1, s.bestFavorablePoints)) {
      // Breakeven only when it is tighter than the official stop (always true for a valid plan).
      if (sign(t.direction) * (s.entryPrice - s.officialStop) > 0) {
        s.halfwayArmedAtBarMs = bar.timeMs;
        alerts.push({ type: "BREAKEVEN_ARMED", barTimeMs: bar.timeMs, stop: s.entryPrice, target1Price: p1 });
      }
      candidate = s.entryPrice;
    } else candidate = s.officialStop;
    s.currentStop = tighterStop(t.direction, s.currentStop, candidate);
    s.stopReason = stopReasonOf(s);
    s.cursorMs = bar.timeMs;
  };

  const stopExit = (bar, fillPrice, fillBasis) => {
    effects.push({
      lifecycleEventId: "E9V2_STOP_EXIT", action: "EXIT", blockId: null, targetId: null,
      fillQuantity: s.remaining, fillPrice, remainingQuantity: 0, managementAction: "CLOSE_REMAINDER",
      exitReason: "STOP_EXIT", stopReason: stopReasonOf(s), fillBasis, barTimeMs: bar.timeMs,
    });
    s.remaining = 0;
    s.closed = true;
  };

  for (const bar of bars) {
    if (bar.timeMs <= s.cursorMs) continue;
    if (s.remaining <= 0 || s.closed) break;

    // Missing minutes inside the trade (not a session break) -> D2.
    if (bar.timeMs > s.cursorMs + barMs && !isExpectedGap(s.cursorMs + barMs, bar.timeMs - barMs)) {
      addFlag(s, { type: "COVERAGE_GAP", fromMs: s.cursorMs + barMs, toMs: bar.timeMs - barMs, outcome: "EXECUTION_OUTCOME_UNKNOWN" }, alerts);
      if (policy.coverageGap === "HOLD") { status = "HOLD_COVERAGE_GAP"; break; }
    }

    if (replayUntilMs !== null && bar.timeMs < replayUntilMs) { afterBar(bar); continue; }

    const stop = s.currentStop;
    const pendingBlocks = t.blocks.filter((b) => !exited.has(b.blockId));
    const touched = pendingBlocks.filter((b) => targetHit(t.direction, b.targetPrice, bar));
    const hit = stopHit(t.direction, stop, bar);
    const gapStop = stopAtOpen(t.direction, stop, bar);
    const openTargets = touched.filter((b) => targetAtOpen(t.direction, b.targetPrice, bar));

    if (hit && touched.length > 0 && !gapStop && openTargets.length === 0) {
      // D1: the bar does not show which came first.
      const flag = { type: "AMBIGUOUS_BAR", timeMs: bar.timeMs, bar, stop, targets: touched.map((b) => [b.blockId, b.targetPrice]) };
      addFlag(s, flag, alerts);
      if (policy.ambiguousBar === "HOLD") { status = "HOLD_AMBIGUOUS_BAR"; break; }
      stopExit(bar, stop, "AMBIGUOUS_STOP_FIRST_ASSUMED");
      s.cursorMs = bar.timeMs;
      break;
    }
    if (gapStop) { stopExit(bar, bar.open, "GAP_AT_OPEN"); s.cursorMs = bar.timeMs; break; }

    if (touched.length > 0) {
      for (const b of touched) {
        if (s.remaining <= 0) break;
        const isLast = b.blockId === lastBlock.blockId;
        const quantity = isLast ? s.remaining : Math.min(b.contracts, s.remaining);
        const remainingAfter = Math.max(0, s.remaining - quantity);
        effects.push({
          lifecycleEventId: `E9V2_${b.blockId}_TARGET_EXIT`, action: remainingAfter === 0 ? "EXIT" : "REDUCE",
          blockId: b.blockId, targetId: b.targetId, fillQuantity: quantity, fillPrice: b.targetPrice,
          remainingQuantity: remainingAfter, managementAction: b.afterExitAction, exitReason: "TARGET_EXIT",
          stopReason: null, fillBasis: "TARGET_TOUCHED", barTimeMs: bar.timeMs,
        });
        exited.add(b.blockId);
        s.remaining = remainingAfter;
        if (b.blockId === t.blocks[0].blockId && s.remaining > 0) {
          s.lockArmed = true; // R5 arms by rule (C1 out at P1), not by label
          s.currentStop = tighterStop(t.direction, s.currentStop, s.entryPrice);
        }
      }
      s.exitedBlocks = [...exited];
      // A target already reached at the open is known to come before a later stop in the same bar.
      if (s.remaining > 0 && openTargets.length > 0 && stopHit(t.direction, s.currentStop, bar)) {
        stopExit(bar, s.currentStop, "TARGET_AT_OPEN_THEN_STOP");
      }
      if (s.remaining <= 0) { s.closed = true; s.cursorMs = bar.timeMs; break; }
      afterBar(bar);
      continue;
    }
    if (hit) { stopExit(bar, stop, "STOP_TOUCHED"); s.cursorMs = bar.timeMs; break; }
    afterBar(bar);
  }

  // R15: the line turned against us. Stops and targets the bars already show come first; whatever is left goes out at the last closed bar.
  if (lineAgainst && status === "OK" && !s.closed && s.remaining > 0) {
    const bar = bars[bars.length - 1];
    effects.push({
      lifecycleEventId: "E9V2_LINE_TURNED_EXIT", action: "EXIT", blockId: null, targetId: null,
      fillQuantity: s.remaining, fillPrice: bar.close, remainingQuantity: 0, managementAction: "CLOSE_REMAINDER",
      exitReason: "LINE_TURNED_EXIT", stopReason: null, fillBasis: "LAST_CLOSED_BAR", barTimeMs: bar.timeMs,
    });
    alerts.push({ type: "LINE_TURNED_EXIT", color: lineAgainst.color, atMs: lineAgainst.atMs, price: bar.close });
    s.remaining = 0;
    s.closed = true;
  }

  s.pending = effects.map((e) => ({ ...e }));
  s.stopReason = stopReasonOf(s);
  if (status === "OK" && effects.length) status = "EXITS_REQUESTED";
  return { state: s, effects, alerts, status, reasons };
}

// The stop Ironbeam and the owner's MOVE STOP text should follow this cycle (only tighter than PAPER's).
export function nextStopFor(state) {
  if (!state || state.closed) return null;
  return state.currentStop;
}

export const _test = { profitLockStop, halfwayReached, cleanBars, ES_TICK };
