// services/core/logic/dailyTradeReview/buildDailyTradeReview.js
//
// Engine 28 Daily Trade Review, phase 1 (issue #493). DISPLAY ONLY.
//
// For one ES session (trade date in AZ, see esSessionWindow.js) it reports:
//   - trades taken: Strategy 1 PAPER journal trades opened or closed in the
//     session. A trade's result (win/loss, points, $) counts in its CLOSING
//     session; on the opening day an overnight trade shows as CARRIED (open at
//     the close) with no result. Exits are listed per day, inside the window.
//   - tracked trades: Engine 6 approvals Engine 8 did not send (not-executed journal)
//   - approvals: contiguous cycles where Engine 6 allowed the same direction
//     (independent of the timeline episodes). Fill match: exact (Engine 8 stage
//     tradeId, then Engine 9 planId = journal openingPlan.planId) when Engine 8
//     passed; a same-direction journal entry 5 min before / 15 min after the
//     approval is only a fallback. An approval whose Engine 8 stage was BLOCKED
//     in every cycle is never matched to a fill.
//   - episodes: consecutive cycles grouped by Engine 3 direction, Engine 4
//     state, Engine 6 decision and first failing engine (Pipeline Doctor)
//   - flags: approved-not-filled, Engine 3 flips (LONG<->SHORT within 30 min),
//     zone at the approval cycles by price (owner §8 near-zone tolerance):
//     IN_ZONE / NEAR_ZONE (counts as in zone) / OUT_OF_ZONE / MIXED / UNKNOWN
//   - summary counts
//
// It never writes trading state, never places/cancels orders, and uses only
// cycles and journal events inside [session start, min(session end, now)).

import { extractJsonPaths } from "./extractJsonPaths.js";
import { ENGINE3_SHADOW_CONFIG } from "../engine3/v6/engine3ShadowConfig.js";
import {
  esSessionWindow,
  zonedWallTimeToUtc,
  azDateTime,
  isEsSessionOpenAt,
  AZ_TZ,
} from "./esSessionWindow.js";

export const REVIEW_SCHEMA = "engine28.dailyTradeReview.v1";
export const STRATEGY_ID = "intraday_scalp@10m";
export const FLIP_WINDOW_MINUTES = 30;
export const FILL_MATCH_BEFORE_MS = 5 * 60_000;
export const FILL_MATCH_AFTER_MS = 15 * 60_000;
export const TRACKED_MATCH_MS = 5 * 60_000;
// Owner-locked near-zone tolerance (STRATEGY1_OWNER_TRADING_RULES §8, Nov 30; #446):
// 15% of the zone width counts as in zone on the APPROACH side only
// (LONG: above the top, SHORT: below the bottom). Same constant as Engine 3 shadow.
export const NEAR_ZONE_PCT_OF_WIDTH = ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth;

const SNAPSHOT_PATHS = [
  ["schema"],
  ["snapshotTime"],
  ["azTime"],
  ["currentPrice"],
  ["strategies", STRATEGY_ID, "engine28APipelineDoctor"],
  ["strategies", STRATEGY_ID, "engine26LocationCandidate", "entryZoneLow"],
  ["strategies", STRATEGY_ID, "engine26LocationCandidate", "entryZoneHigh"],
  ["strategies", STRATEGY_ID, "engine26LocationCandidate", "zoneId"],
];
const DOCTOR_KEY = SNAPSHOT_PATHS[4].join(".");
const ZONE_LOW_KEY = SNAPSHOT_PATHS[5].join(".");
const ZONE_HIGH_KEY = SNAPSHOT_PATHS[6].join(".");
const ZONE_ID_KEY = SNAPSHOT_PATHS[7].join(".");

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const upper = (v) => String(v ?? "").trim().toUpperCase();
const ms = (iso) => {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? t : null;
};
const azClock = (iso) => (ms(iso) === null ? null : azDateTime(new Date(ms(iso))).clock);
const azStamp = (iso) => {
  if (ms(iso) === null) return null;
  const a = azDateTime(new Date(ms(iso)));
  return `${a.date} ${a.clock}`;
};

/* ---------------- Replay cycles ---------------- */

/** Reduce one snapshot (Buffer/string) to the fields the review uses. */
export function parseReplayCycle(raw, { date, time }) {
  const fileInstant = zonedWallTimeToUtc(date, Number(time.slice(0, 2)), Number(time.slice(2, 4)), AZ_TZ);
  const base = { date, time, fileTimeUtc: fileInstant.toISOString(), timeUtc: fileInstant.toISOString() };
  let found;
  try {
    ({ found } = extractJsonPaths(raw, SNAPSHOT_PATHS));
  } catch (err) {
    return { ...base, price: null, ok: false, reason: "SNAPSHOT_UNREADABLE", detail: String(err?.message || err) };
  }
  const doctor = found[DOCTOR_KEY];
  // Display/ordering time = the Replay file time (the HH:MM the Replay page shows).
  const common = {
    ...base,
    snapshotTimeUtc: ms(found.snapshotTime) !== null ? new Date(ms(found.snapshotTime)).toISOString() : null,
    azTime: typeof found.azTime === "string" ? found.azTime : azStamp(base.fileTimeUtc),
    price: num(found.currentPrice),
    zoneLow: num(found[ZONE_LOW_KEY]),
    zoneHigh: num(found[ZONE_HIGH_KEY]),
    zoneBoundsId: found[ZONE_ID_KEY] ?? null,
  };
  if (!doctor || typeof doctor !== "object") {
    return { ...common, ok: false, reason: "PIPELINE_DOCTOR_MISSING" };
  }
  const stages = Array.isArray(doctor.stages) ? doctor.stages : [];
  const st = Object.fromEntries(stages.filter((s) => s && s.engine).map((s) => [s.engine, s]));
  const e3 = st.engine3 || {};
  const e4 = st.engine4 || {};
  const e6 = st.engine6 || {};
  const e8 = st.engine8 || {};
  const e9 = st.engine9 || {};
  const z = st.engine26A || {};
  return {
    ...common,
    ok: true,
    pipelineStatus: doctor.pipelineStatus ?? null,
    firstFailingEngine: doctor.firstFailingEngine ?? null,
    rootCause: doctor.rootCause ?? null,
    e3Direction: e3.direction ? upper(e3.direction) : null,
    e3State: e3.state ?? null,
    e3Quality: e3.quality ?? null,
    e4State: e4.participationState ?? e4.state ?? null,
    e6Decision: e6.decision ?? null,
    e6Allowed: e6.allowed === true,
    e6Direction: e6.direction ? upper(e6.direction) : null,
    zoneStatus: z.status ?? null,
    zoneId: z.zoneId ?? null,
    e8State: e8.state ?? null,
    e8Status: e8.status ?? null,
    e8Blockers: Array.isArray(e8.blockers) ? e8.blockers.slice(0, 10) : [],
    e8OrderCreated: e8.orderCreated === true,
    e8OrderId: e8.orderId ?? null,
    e8TradeId: e8.tradeId ?? null,
    e9PlanId: e9.planId ?? null,
    candidateId: e6.candidateId ?? z.candidateId ?? null,
  };
}

/**
 * Read the session's Replay cycles. `cycleCache` (Map "date/hhmm" -> cycle) lets
 * the caller keep parsed cycles: saved snapshots do not change, so a file is
 * read at most once (unreadable files are retried next time).
 */
export async function collectReplayCycles({ date, now = new Date(), listReplayTimes, readReplaySnapshot, cycleCache = null, yieldEvery = 1 }) {
  const session = esSessionWindow(date);
  const startMs = ms(session.startUtc);
  const endMs = Math.min(ms(session.endUtc), now.getTime());
  const cycles = [];
  let skippedClosed = 0;
  let filesRead = 0;
  let fromCache = 0;
  if (session.tradingDay) {
    const dirDates = [...new Set([azDateTime(new Date(startMs)).date, azDateTime(new Date(ms(session.endUtc) - 1)).date])];
    for (const d of dirDates) {
      const times = (await listReplayTimes(d)) || [];
      for (const t of times) {
        if (!/^\d{4}$/.test(t)) continue;
        const at = zonedWallTimeToUtc(d, Number(t.slice(0, 2)), Number(t.slice(2, 4)), AZ_TZ).getTime();
        if (at < startMs || at >= endMs) continue;
        if (!isEsSessionOpenAt(new Date(at))) {
          skippedClosed += 1;
          continue;
        }
        const key = `${d}/${t}`;
        if (cycleCache && cycleCache.has(key)) {
          cycles.push(cycleCache.get(key));
          fromCache += 1;
          continue;
        }
        const raw = await readReplaySnapshot(d, t);
        filesRead += 1;
        const c =
          raw == null
            ? { date: d, time: t, ok: false, reason: "SNAPSHOT_NOT_FOUND", timeUtc: new Date(at).toISOString(), price: null }
            : parseReplayCycle(raw, { date: d, time: t });
        if (cycleCache && c.ok) cycleCache.set(key, c);
        cycles.push(c);
        // Let the trading cycle run between files (never block the event loop for the whole walk).
        if (yieldEvery && filesRead % yieldEvery === 0) await new Promise((r) => setImmediate(r));
      }
    }
  }
  cycles.sort((a, b) => (ms(a.timeUtc) ?? 0) - (ms(b.timeUtc) ?? 0));
  return { cycles, skippedClosed, filesRead, fromCache };
}

function episodeKey(c) {
  if (!c.ok) return `MISSING|${c.reason}`;
  return [c.e3Direction, c.e4State, c.e6Allowed ? c.e6Decision : "-", c.firstFailingEngine || "NONE"].join("|");
}

function priceRange(cs) {
  const prices = cs.map((c) => c.price).filter((p) => p !== null && p !== undefined);
  return { low: prices.length ? Math.min(...prices) : null, high: prices.length ? Math.max(...prices) : null };
}

/** Group consecutive cycles with the same key into timeline episodes. */
export function buildEpisodes(cycles) {
  const groups = [];
  let cur = null;
  for (const c of cycles) {
    const key = episodeKey(c);
    if (cur && cur.key === key) {
      cur.cycles.push(c);
      continue;
    }
    cur = { key, cycles: [c] };
    groups.push(cur);
  }
  return groups.map((g, i) => {
    const cs = g.cycles;
    const first = cs[0];
    const last = cs[cs.length - 1];
    const pr = priceRange(cs);
    return {
      id: `EP-${String(i + 1).padStart(3, "0")}`,
      startUtc: first.timeUtc,
      endUtc: last.timeUtc,
      startAz: azClock(first.timeUtc),
      endAz: azClock(last.timeUtc),
      cycles: cs.length,
      priceLow: pr.low,
      priceHigh: pr.high,
      dataOk: first.ok,
      missingReason: first.ok ? null : first.reason,
      engine3Direction: first.e3Direction ?? null,
      engine3State: first.e3State ?? null,
      engine3Quality: last.e3Quality ?? null,
      engine4State: first.e4State ?? null,
      engine6Decision: first.e6Decision ?? null,
      engine6Allowed: Boolean(first.ok && first.e6Allowed),
      firstFailingEngine: first.firstFailingEngine ?? null,
      rootCause: first.rootCause ?? null,
      zoneStatuses: [...new Set(cs.map((c) => c.zoneStatus).filter(Boolean))],
      zoneId: last.zoneId ?? null,
    };
  });
}

/** Contiguous cycles where Engine 6 allowed the same direction = one approval. */
export function groupApprovalCycles(cycles) {
  const out = [];
  let cur = null;
  for (const c of cycles) {
    const allowed = c.ok && c.e6Allowed;
    const dir = allowed ? c.e6Direction || c.e3Direction : null;
    if (allowed && cur && cur.direction === dir) {
      cur.cycles.push(c);
      continue;
    }
    cur = allowed ? { direction: dir, cycles: [c] } : null;
    if (cur) out.push(cur);
  }
  return out;
}

/**
 * Price test against the active zone at one cycle (owner §8 near-zone rule).
 * IN_ZONE inside the lines; NEAR_ZONE inside the approach-side band (counts as
 * in zone); OUT_OF_ZONE beyond the band or beyond the far edge; UNKNOWN without
 * zone bounds, price or direction.
 */
export function zoneCheck({ price, low, high, direction }) {
  const p = num(price);
  const lo = num(low);
  const hi = num(high);
  const dir = upper(direction);
  if (p === null || lo === null || hi === null || hi < lo || (dir !== "LONG" && dir !== "SHORT")) {
    return { zone: "UNKNOWN", price: p, zoneLow: lo, zoneHigh: hi, band: null, distancePoints: null, side: null };
  }
  const width = round2(hi - lo);
  const band = round2(width * NEAR_ZONE_PCT_OF_WIDTH);
  const base = { price: p, zoneLow: lo, zoneHigh: hi, width, band, approachSide: dir === "LONG" ? "ABOVE" : "BELOW" };
  if (p >= lo && p <= hi) return { ...base, zone: "IN_ZONE", distancePoints: 0, side: "INSIDE" };
  const side = p > hi ? "ABOVE" : "BELOW";
  const distancePoints = round2(side === "ABOVE" ? p - hi : lo - p);
  const near = side === base.approachSide && distancePoints <= band;
  return { ...base, zone: near ? "NEAR_ZONE" : "OUT_OF_ZONE", distancePoints, side };
}

/** Zone judgment for one approval: each approval cycle's price vs that cycle's zone. */
export function zoneAtApproval(cs, direction) {
  const checks = cs.map((c) =>
    zoneCheck({ price: c.price, low: c.zoneLow, high: c.zoneHigh, direction: c.e6Direction || direction })
  );
  const known = checks.filter((k) => k.zone !== "UNKNOWN");
  const unknownCycles = checks.length - known.length;
  if (!known.length) return { zone: "UNKNOWN", outOfZone: null, zoneCheck: checks[0] || null, zoneUnknownCycles: unknownCycles };
  const outs = known.filter((k) => k.zone === "OUT_OF_ZONE");
  const zone = outs.length === known.length ? "OUT_OF_ZONE" : outs.length ? "MIXED" : known.some((k) => k.zone === "NEAR_ZONE") ? "NEAR_ZONE" : "IN_ZONE";
  // Show the farthest cycle (worst case) for the distance text.
  const worst = known.reduce((w, k) => ((k.distancePoints ?? 0) > (w.distancePoints ?? 0) ? k : w), known[0]);
  return {
    zone,
    outOfZone: zone === "OUT_OF_ZONE" ? true : zone === "MIXED" ? null : false,
    zoneCheck: worst,
    zoneUnknownCycles: unknownCycles,
  };
}

/** LONG<->SHORT changes of Engine 3 direction (NEUTRAL gaps ignored) within the window. */
export function findEngine3Flips(cycles, windowMinutes = FLIP_WINDOW_MINUTES) {
  const flips = [];
  let lastDir = null;
  let lastAt = null;
  for (const c of cycles) {
    if (!c.ok) continue;
    const d = c.e3Direction;
    if (d !== "LONG" && d !== "SHORT") continue;
    const t = ms(c.timeUtc);
    if (lastDir && d !== lastDir) {
      const gap = (t - ms(lastAt)) / 60_000;
      if (gap <= windowMinutes) {
        flips.push({
          from: lastDir,
          to: d,
          fromLastUtc: lastAt,
          toUtc: c.timeUtc,
          fromLastAz: azClock(lastAt),
          toAz: azClock(c.timeUtc),
          gapMinutes: round2(gap),
          price: c.price,
        });
      }
    }
    lastDir = d;
    lastAt = c.timeUtc;
  }
  // Flip-flop windows: flips no more than `windowMinutes` apart.
  const windows = [];
  for (const f of flips) {
    const w = windows[windows.length - 1];
    if (w && (ms(f.toUtc) - ms(w.endUtc)) / 60_000 <= windowMinutes) {
      w.endUtc = f.toUtc;
      w.endAz = f.toAz;
      w.flips += 1;
    } else {
      windows.push({ startUtc: f.fromLastUtc, startAz: f.fromLastAz, endUtc: f.toUtc, endAz: f.toAz, flips: 1 });
    }
  }
  return { flips, windows, windowMinutes };
}

/* ---------------- Journal ---------------- */

function tradeOpenMs(t) {
  return ms(t?.entry?.time) ?? ms(t?.summary?.openTime) ?? ms(t?.createdAt);
}
function tradeCloseMs(t) {
  return upper(t?.status) === "CLOSED" ? ms(t?.summary?.closeTime) : null;
}

/**
 * One journal trade -> display row for a session window [startMs, endMs).
 * Whole-trade points/$ only when the trade closed inside the window.
 */
export function summarizeTrade(trade, { dollarsPerPoint, startMs = -Infinity, endMs = Infinity, sessionFinished = true } = {}) {
  const entryPrice = num(trade?.entry?.price);
  const direction = upper(trade?.direction);
  const sign = direction === "SHORT" ? -1 : 1;
  const all = [];
  for (const e of Array.isArray(trade?.events) ? trade.events : []) {
    const qty = num(e?.qtyClosed);
    const price = num(e?.price);
    if (!qty || qty <= 0 || price === null) continue;
    const t = ms(e.ts);
    if (t !== null && t >= endMs) continue; // not yet happened at the review time / later session
    const perContract = entryPrice === null ? null : round2(sign * (price - entryPrice));
    const reason = e.exitReason || e.stopReason || e.reason || e.eventType || null;
    all.push({
      label: e.blockId ? e.blockId.replace("BLOCK_", "P") : e.targetId || e.eventType || null,
      eventType: e.eventType ?? null,
      timeUtc: e.ts ?? null,
      timeAz: azStamp(e.ts),
      price,
      contracts: qty,
      reason,
      ownerAdjustment: upper(e.exitReason) === "OWNER_ADJUSTMENT" || upper(reason) === "OWNER_ADJUSTMENT",
      pointsPerContract: perContract,
      points: perContract === null ? null : round2(perContract * qty),
      inSession: t === null || t >= startMs,
    });
  }
  const closeMs = tradeCloseMs(trade);
  const closedInWindow = closeMs !== null && closeMs >= startMs && closeMs < endMs;
  const sessionStatus = closedInWindow ? "CLOSED" : sessionFinished ? "CARRIED" : "OPEN";
  const exits = all.filter((x) => x.inSession);
  const priorExits = all.filter((x) => !x.inSession);
  const perContract = all.map((x) => x.pointsPerContract).filter((p) => p !== null);
  const totalAll = all.length ? round2(all.reduce((s, x) => s + (x.points ?? 0), 0)) : num(trade?.summary?.realizedPoints);
  const totalPoints = closedInWindow ? totalAll : null;
  const actualPoints = closedInWindow && perContract.length ? Math.max(...perContract) : null;
  const dollars = totalPoints !== null && dollarsPerPoint ? round2(totalPoints * dollarsPerPoint) : null;
  return {
    tradeId: trade?.tradeId ?? null,
    status: upper(trade?.status) || null,
    sessionStatus,
    direction: direction || null,
    symbol: trade?.symbol ?? null,
    instrument: dollarsPerPoint === 5 ? "MES" : trade?.symbol ?? null,
    contracts: num(trade?.entry?.qty) ?? num(trade?.qty?.originalQty),
    entry: {
      timeUtc: trade?.entry?.time ?? null,
      timeAz: azStamp(trade?.entry?.time),
      price: entryPrice,
      inSession: (tradeOpenMs(trade) ?? -Infinity) >= startMs,
    },
    stopPrice: num(trade?.openingPlan?.officialStopPrice),
    exits,
    priorSessionExits: priorExits.length,
    actualPoints,
    totalPoints,
    // Points closed so far inside this window (informational for CARRIED/OPEN rows).
    sessionClosedPoints: exits.length ? round2(exits.reduce((s, x) => s + (x.points ?? 0), 0)) : 0,
    dollarsPerPoint: dollarsPerPoint ?? null,
    dollars,
    result: closedInWindow ? (totalPoints > 0 ? "WIN" : totalPoints < 0 ? "LOSS" : "BREAKEVEN") : sessionStatus,
    ownerAdjusted: all.some((x) => x.ownerAdjustment),
  };
}

/* ---------------- Review ---------------- */

/**
 * Build the review. Inputs are injected so tests use synthetic fixtures:
 *   listReplayTimes(dateYmd) -> ["HHMM", ...]      (AZ-named replay files)
 *   readReplaySnapshot(dateYmd, hhmm) -> Buffer|string|null
 *   loadTrades() -> journal trades (Strategy 1 PAPER filter applied here)
 *   loadNotExecuted() -> not-executed journal trades
 *   dollarsPerPointFor(trade) -> number|null        (effectiveDollarsPerPoint)
 *   replay: optional result of collectReplayCycles (the route caches it)
 */
export async function buildDailyTradeReview({
  date,
  now = new Date(),
  listReplayTimes,
  readReplaySnapshot,
  loadTrades = async () => [],
  loadNotExecuted = async () => [],
  dollarsPerPointFor = () => null,
  replay = null,
  yieldEvery = 1,
} = {}) {
  const session = esSessionWindow(date);
  const startMs = ms(session.startUtc);
  const endMs = Math.min(ms(session.endUtc), now.getTime());
  const finished = now.getTime() >= ms(session.endUtc);
  const rp = replay || (await collectReplayCycles({ date, now, listReplayTimes, readReplaySnapshot, yieldEvery }));
  const cycles = rp.cycles.filter((c) => ms(c.timeUtc) >= startMs && ms(c.timeUtc) < endMs);

  // ---- Journal ----
  const allTrades = (await loadTrades()) || [];
  const s1 = allTrades.filter((t) => upper(t?.accountMode) === "PAPER" && String(t?.strategyId || "") === STRATEGY_ID);
  const inWin = (m) => m !== null && m >= startMs && m < endMs;
  const knownOpenMs = (t) => {
    const o = tradeOpenMs(t);
    return o !== null && o < endMs ? o : null;
  };
  const sessionTrades = s1
    .filter((t) => inWin(knownOpenMs(t)) || inWin(tradeCloseMs(t)))
    .sort((a, b) => (tradeOpenMs(a) ?? 0) - (tradeOpenMs(b) ?? 0));
  const tradesTaken = sessionTrades.map((t) =>
    summarizeTrade(t, { dollarsPerPoint: dollarsPerPointFor(t), startMs, endMs, sessionFinished: finished })
  );

  const tracked = ((await loadNotExecuted()) || [])
    .filter((t) => inWin(ms(t?.approvalTime)))
    .map((t) => ({
      tradeId: t.tradeId,
      direction: upper(t.direction),
      status: t.status,
      approvalTimeUtc: t.approvalTime,
      approvalTimeAz: azStamp(t.approvalTime),
      failedEngine: t.failedEngine,
      failureReason: t.failureReason ?? null,
      entryPrice: num(t.entryPrice),
      contracts: num(t.contracts),
      realizedPoints: num(t.realizedPoints),
      realizedDollars: num(t.realizedDollars),
      legs: Array.isArray(t.legs) ? t.legs : [],
      matchedApprovalId: null,
    }));

  // ---- Approvals (contiguous Engine 6 allowed + direction) ----
  const approvals = groupApprovalCycles(cycles).map((g, i) => {
    const cs = g.cycles;
    const first = cs[0];
    const last = cs[cs.length - 1];
    const aStart = ms(first.timeUtc);
    const aEnd = ms(last.timeUtc);
    const pr = priceRange(cs);
    const e8Passed = cs.some((c) => c.e8State === "PASS" || c.e8OrderCreated || c.e8TradeId);
    const tradeIds = new Set(cs.map((c) => c.e8TradeId).filter(Boolean));
    const planIds = new Set(cs.map((c) => c.e9PlanId).filter(Boolean));
    let filledBy = null;
    let fillMatch = null;
    if (e8Passed) {
      filledBy = s1.find((t) => tradeIds.has(t.tradeId));
      if (filledBy) fillMatch = "ENGINE8_TRADE_ID";
      if (!filledBy) {
        filledBy = s1.find((t) => planIds.has(t?.openingPlan?.planId) && upper(t.direction) === g.direction);
        if (filledBy) fillMatch = "ENGINE9_PLAN_ID";
      }
      if (!filledBy) {
        filledBy = s1.find((t) => {
          const o = tradeOpenMs(t);
          return o !== null && o < endMs && upper(t.direction) === g.direction && o >= aStart - FILL_MATCH_BEFORE_MS && o <= aEnd + FILL_MATCH_AFTER_MS;
        });
        if (filledBy) fillMatch = "TIME_WINDOW_FALLBACK";
      }
    }
    const blockedCycle = cs.find((c) => c.firstFailingEngine) || null;
    const openTrade = s1.find((t) => {
      const o = tradeOpenMs(t);
      const c = tradeCloseMs(t);
      return o !== null && o < aStart && t !== filledBy && (c === null || c > aStart);
    });
    const id = `AP-${String(i + 1).padStart(2, "0")}`;
    const trackedMatch = tracked.find(
      (t) => !t.matchedApprovalId && t.direction === g.direction && ms(t.approvalTimeUtc) >= aStart - TRACKED_MATCH_MS && ms(t.approvalTimeUtc) <= aEnd + TRACKED_MATCH_MS
    );
    if (trackedMatch && !filledBy) trackedMatch.matchedApprovalId = id;
    const zone = zoneAtApproval(cs, g.direction);
    const outcome = filledBy ? "FILLED" : blockedCycle ? "NOT_FILLED" : "NO_FILL_FOUND";
    return {
      id,
      startUtc: first.timeUtc,
      endUtc: last.timeUtc,
      startAz: azClock(first.timeUtc),
      endAz: azClock(last.timeUtc),
      cycles: cs.length,
      direction: g.direction,
      priceLow: pr.low,
      priceHigh: pr.high,
      price: first.price ?? null,
      engine6Decision: first.e6Decision,
      outcome,
      tradeId: filledBy?.tradeId ?? null,
      fillMatch,
      refusedBy: filledBy ? null : blockedCycle?.firstFailingEngine ?? null,
      refusalRootCause: filledBy ? null : blockedCycle?.rootCause ?? null,
      engine8Status: (blockedCycle || first).e8Status ?? null,
      engine8Blockers: filledBy ? [] : (blockedCycle || first).e8Blockers || [],
      openTradeAtApproval: openTrade
        ? { tradeId: openTrade.tradeId, direction: upper(openTrade.direction), entryPrice: num(openTrade?.entry?.price) }
        : null,
      trackedTradeId: !filledBy && trackedMatch ? trackedMatch.tradeId : null,
      engine26AStatuses: [...new Set(cs.map((c) => c.zoneStatus).filter(Boolean))],
      ...zone,
    };
  });

  // ---- Timeline episodes + flags ----
  const episodes = buildEpisodes(cycles);
  const flips = findEngine3Flips(cycles);
  for (const ep of episodes) {
    const s = ms(ep.startUtc);
    const e = ms(ep.endUtc);
    const a = approvals.find((x) => ms(x.startUtc) <= e && ms(x.endUtc) >= s && ep.engine6Allowed);
    ep.approvalId = a?.id ?? null;
    ep.flags = {
      approvedNotFilled: Boolean(a && a.outcome !== "FILLED"),
      outOfZone: Boolean(a && a.outOfZone === true),
      filledTradeId: a?.tradeId ?? null,
      engine3Flip: flips.flips.some((f) => ms(f.toUtc) === s),
    };
  }

  // ---- Summary (results only for trades CLOSED in this session) ----
  const closed = tradesTaken.filter((t) => t.sessionStatus === "CLOSED");
  const sum = (xs, k) => round2(xs.reduce((s, x) => s + (num(x[k]) ?? 0), 0));
  const summary = {
    trades: tradesTaken.length,
    closedTrades: closed.length,
    wins: closed.filter((t) => t.result === "WIN").length,
    losses: closed.filter((t) => t.result === "LOSS").length,
    carriedTrades: tradesTaken.filter((t) => t.sessionStatus === "CARRIED").length,
    openTrades: tradesTaken.filter((t) => t.sessionStatus === "OPEN").length,
    actualPoints: sum(closed, "actualPoints"),
    totalPoints: sum(closed, "totalPoints"),
    dollars: sum(closed, "dollars"),
    approvals: approvals.length,
    approvalsNotFilled: approvals.filter((a) => a.outcome !== "FILLED").length,
    outOfZoneApprovals: approvals.filter((a) => a.outOfZone === true).length,
    nearZoneApprovals: approvals.filter((a) => a.zone === "NEAR_ZONE").length,
    zoneUnknownApprovals: approvals.filter((a) => a.zone === "UNKNOWN").length,
    engine3Flips: flips.flips.length,
    trackedNotExecuted: tracked.length,
  };

  return {
    ok: true,
    schema: REVIEW_SCHEMA,
    mode: "DISPLAY_ONLY_PAPER",
    strategyId: STRATEGY_ID,
    date,
    session: { ...session, finished, reviewedThroughUtc: new Date(endMs).toISOString() },
    generatedAt: now.toISOString(),
    coverage: {
      cyclesRead: cycles.length,
      cyclesWithDoctor: cycles.filter((c) => c.ok).length,
      cyclesMissingDoctor: cycles.filter((c) => !c.ok).length,
      skippedClosedMarket: rp.skippedClosed,
      firstCycleAz: cycles[0]?.azTime ?? null,
      lastCycleAz: cycles[cycles.length - 1]?.azTime ?? null,
    },
    definitions: {
      approval: "Contiguous cycles where Engine 6 allowed the same direction (Pipeline Doctor engine6 stage).",
      fill: "Exact: Engine 8 stage tradeId, then Engine 9 planId = journal openingPlan.planId (only when Engine 8 passed). Fallback: same-direction journal entry 5 min before to 15 min after the approval.",
      engine3Flip: `Engine 3 direction LONG<->SHORT (NEUTRAL ignored) with at most ${FLIP_WINDOW_MINUTES} minutes between the last cycle of the old direction and the first of the new one.`,
      zone: `Owner §8: each approval cycle's price vs that cycle's Engine 26 zone (entryZoneLow/High). IN_ZONE inside the lines; NEAR_ZONE within ${NEAR_ZONE_PCT_OF_WIDTH * 100}% of the zone width on the approach side (LONG above the top, SHORT below the bottom) — counts as in zone; OUT_OF_ZONE beyond that band or beyond the far edge; MIXED when cycles disagree; UNKNOWN without zone bounds or price.`,
      tradeResult: "A trade's win/loss, points and $ count in the session where it closed; on the opening day an overnight trade shows as CARRIED.",
      actualPoints: "Best per-contract move of the trade's exits.",
    },
    summary,
    tradesTaken,
    trackedNotExecuted: tracked,
    approvals,
    engine3Flips: flips,
    episodes,
    lessons: { status: "PHASE_2_PENDING", owner: "Coach (#438)", items: [] },
  };
}
