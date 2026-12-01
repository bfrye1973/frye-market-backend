// services/core/logic/dailyTradeReview/buildDailyTradeReview.js
//
// Engine 28 Daily Trade Review, phase 1 (issue #493). DISPLAY ONLY.
//
// For one ES session (trade date in AZ, see esSessionWindow.js) it reports:
//   - trades taken: Strategy 1 PAPER journal trades opened or closed in the session
//   - tracked trades: Engine 6 approvals Engine 8 did not send (not-executed journal)
//   - episodes: consecutive Replay cycles grouped by Engine 3 direction, Engine 4
//     state, Engine 6 decision and first failing engine (Pipeline Doctor)
//   - flags: approved-not-filled, Engine 3 flips (LONG<->SHORT within 30 min),
//     out-of-zone approvals (Engine 26A not INSIDE_LOCATION when Engine 6 allowed)
//   - summary counts
//
// It never writes trading state, never places/cancels orders, and uses only
// cycles inside the session window (no lookahead: a cycle's row uses only that
// cycle's own snapshot; an approval is linked to a trade only from journal
// facts timed at or before the end of that approval).

import { extractJsonPaths } from "./extractJsonPaths.js";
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
// An approval is "filled" when a journal entry in the same direction lands
// within this window of the approval episode (Engine 8 runs in the same cycle).
export const FILL_MATCH_BEFORE_MS = 5 * 60_000;
export const FILL_MATCH_AFTER_MS = 15 * 60_000;

const SNAPSHOT_PATHS = [
  ["schema"],
  ["snapshotTime"],
  ["azTime"],
  ["currentPrice"],
  ["strategies", STRATEGY_ID, "engine28APipelineDoctor"],
];
const DOCTOR_KEY = SNAPSHOT_PATHS[4].join(".");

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
  const base = { date, time, fileTimeUtc: fileInstant.toISOString() };
  let found;
  try {
    ({ found } = extractJsonPaths(raw, SNAPSHOT_PATHS));
  } catch (err) {
    return { ...base, timeUtc: base.fileTimeUtc, price: null, ok: false, reason: "SNAPSHOT_UNREADABLE", detail: String(err?.message || err) };
  }
  const doctor = found[DOCTOR_KEY];
  // Display/ordering time = the Replay file time (the HH:MM the Replay page shows).
  const common = {
    ...base,
    timeUtc: base.fileTimeUtc,
    snapshotTimeUtc: ms(found.snapshotTime) !== null ? new Date(ms(found.snapshotTime)).toISOString() : null,
    azTime: typeof found.azTime === "string" ? found.azTime : azStamp(base.fileTimeUtc),
    price: num(found.currentPrice),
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
    candidateId: e6.candidateId ?? z.candidateId ?? null,
  };
}

function episodeKey(c) {
  if (!c.ok) return `MISSING|${c.reason}`;
  return [c.e3Direction, c.e4State, c.e6Allowed ? c.e6Decision : "-", c.firstFailingEngine || "NONE"].join("|");
}

/** Group consecutive cycles with the same key into episodes. */
export function buildEpisodes(cycles) {
  const out = [];
  let cur = null;
  for (const c of cycles) {
    const key = episodeKey(c);
    if (cur && cur.key === key) {
      cur.cycles.push(c);
      continue;
    }
    cur = { key, cycles: [c] };
    out.push(cur);
  }
  return out.map((e, i) => {
    const cs = e.cycles;
    const first = cs[0];
    const last = cs[cs.length - 1];
    const prices = cs.map((c) => c.price).filter((p) => p !== null);
    const zoneStatuses = [...new Set(cs.map((c) => c.zoneStatus).filter(Boolean))];
    const approved = first.ok && first.e6Allowed;
    return {
      id: `EP-${String(i + 1).padStart(3, "0")}`,
      startUtc: first.timeUtc || first.fileTimeUtc,
      endUtc: last.timeUtc || last.fileTimeUtc,
      startAz: azClock(first.timeUtc || first.fileTimeUtc),
      endAz: azClock(last.timeUtc || last.fileTimeUtc),
      cycles: cs.length,
      priceLow: prices.length ? Math.min(...prices) : null,
      priceHigh: prices.length ? Math.max(...prices) : null,
      dataOk: first.ok,
      missingReason: first.ok ? null : first.reason,
      engine3Direction: first.e3Direction ?? null,
      engine3State: first.e3State ?? null,
      engine3Quality: last.e3Quality ?? null,
      engine4State: first.e4State ?? null,
      engine6Decision: first.e6Decision ?? null,
      engine6Allowed: approved,
      engine6Direction: first.e6Direction ?? null,
      firstFailingEngine: first.firstFailingEngine ?? null,
      rootCause: first.rootCause ?? null,
      zoneStatuses,
      zoneId: last.zoneId ?? null,
      engine8Status: approved ? first.e8Status ?? null : null,
      engine8Blockers: approved ? first.e8Blockers || [] : [],
    };
  });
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

/** One journal trade -> display row (points per contract, total points, MES $). */
export function summarizeTrade(trade, { dollarsPerPoint }) {
  const entryPrice = num(trade?.entry?.price);
  const direction = upper(trade?.direction);
  const sign = direction === "SHORT" ? -1 : 1;
  const exits = [];
  for (const e of Array.isArray(trade?.events) ? trade.events : []) {
    const qty = num(e?.qtyClosed);
    const price = num(e?.price);
    if (!qty || qty <= 0 || price === null) continue;
    const perContract = entryPrice === null ? null : round2(sign * (price - entryPrice));
    const reason = e.exitReason || e.stopReason || e.reason || e.eventType || null;
    exits.push({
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
    });
  }
  const sumPoints = exits.reduce((s, x) => s + (x.points ?? 0), 0);
  const storedPoints = num(trade?.summary?.realizedPoints);
  const totalPoints = exits.length ? round2(sumPoints) : storedPoints;
  const perContract = exits.map((x) => x.pointsPerContract).filter((p) => p !== null);
  const actualPoints = perContract.length ? Math.max(...perContract) : null;
  const status = upper(trade?.status) || null;
  const dollars = totalPoints !== null && dollarsPerPoint ? round2(totalPoints * dollarsPerPoint) : null;
  return {
    tradeId: trade?.tradeId ?? null,
    status,
    direction: direction || null,
    symbol: trade?.symbol ?? null,
    instrument: dollarsPerPoint === 5 ? "MES" : trade?.symbol ?? null,
    contracts: num(trade?.entry?.qty) ?? num(trade?.qty?.originalQty),
    remainingContracts: num(trade?.qty?.remainingQty),
    entry: {
      timeUtc: trade?.entry?.time ?? null,
      timeAz: azStamp(trade?.entry?.time),
      price: entryPrice,
    },
    stopPrice: num(trade?.openingPlan?.officialStopPrice),
    exits,
    actualPoints,
    totalPoints,
    dollarsPerPoint: dollarsPerPoint ?? null,
    dollars,
    journalRealizedPoints: storedPoints,
    journalRealizedPnL: num(trade?.summary?.realizedPnL),
    result: status === "CLOSED" ? (totalPoints > 0 ? "WIN" : totalPoints < 0 ? "LOSS" : "BREAKEVEN") : "OPEN",
    ownerAdjusted: exits.some((x) => x.ownerAdjustment),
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
 */
export async function buildDailyTradeReview({
  date,
  now = new Date(),
  listReplayTimes,
  readReplaySnapshot,
  loadTrades = async () => [],
  loadNotExecuted = async () => [],
  dollarsPerPointFor = () => null,
  yieldEvery = 1,
} = {}) {
  const session = esSessionWindow(date);
  const startMs = ms(session.startUtc);
  const endMs = Math.min(ms(session.endUtc), now.getTime());
  const finished = now.getTime() >= ms(session.endUtc);

  // ---- Replay cycles inside [start, min(end, now)) ----
  const dirDates = [...new Set([azDateTime(new Date(startMs)).date, azDateTime(new Date(ms(session.endUtc) - 1)).date])];
  const cycles = [];
  let skippedClosed = 0;
  let filesRead = 0;
  if (session.tradingDay) {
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
        const raw = await readReplaySnapshot(d, t);
        filesRead += 1;
        cycles.push(raw == null ? { date: d, time: t, ok: false, reason: "SNAPSHOT_NOT_FOUND", timeUtc: new Date(at).toISOString(), price: null } : parseReplayCycle(raw, { date: d, time: t }));
        // Let the trading cycle run between files (never block the event loop for the whole walk).
        if (yieldEvery && filesRead % yieldEvery === 0) await new Promise((r) => setImmediate(r));
      }
    }
  }
  cycles.sort((a, b) => (ms(a.timeUtc) ?? 0) - (ms(b.timeUtc) ?? 0));

  // ---- Journal: Strategy 1 PAPER trades opened or closed in the session ----
  const allTrades = (await loadTrades()) || [];
  const s1 = allTrades.filter(
    (t) => upper(t?.accountMode) === "PAPER" && String(t?.strategyId || "") === STRATEGY_ID
  );
  const inSession = (m) => m !== null && m >= startMs && m < endMs;
  const sessionTrades = s1
    .filter((t) => inSession(tradeOpenMs(t)) || inSession(tradeCloseMs(t)))
    .sort((a, b) => (tradeOpenMs(a) ?? 0) - (tradeOpenMs(b) ?? 0));
  const tradesTaken = sessionTrades.map((t) => summarizeTrade(t, { dollarsPerPoint: dollarsPerPointFor(t) }));

  const notExecuted = ((await loadNotExecuted()) || [])
    .filter((t) => inSession(ms(t?.approvalTime)))
    .map((t) => ({
      tradeId: t.tradeId,
      direction: t.direction,
      status: t.status,
      approvalTimeUtc: t.approvalTime,
      approvalTimeAz: azStamp(t.approvalTime),
      failedEngine: t.failedEngine,
      failureReason: t.failureReason,
      entryPrice: num(t.entryPrice),
      contracts: num(t.contracts),
      realizedPoints: num(t.realizedPoints),
      realizedDollars: num(t.realizedDollars),
      legs: Array.isArray(t.legs) ? t.legs : [],
    }));

  // ---- Episodes and flags ----
  const episodes = buildEpisodes(cycles);
  const approvals = [];
  for (const ep of episodes) {
    if (!ep.engine6Allowed) continue;
    const aStart = ms(ep.startUtc);
    const aEnd = ms(ep.endUtc);
    const dir = ep.engine6Direction || ep.engine3Direction;
    const filledBy = s1.find((t) => {
      const o = tradeOpenMs(t);
      return o !== null && upper(t.direction) === dir && o >= aStart - FILL_MATCH_BEFORE_MS && o <= aEnd + FILL_MATCH_AFTER_MS;
    });
    const openTrade = s1.find((t) => {
      const o = tradeOpenMs(t);
      const c = tradeCloseMs(t);
      return o !== null && o < aStart - FILL_MATCH_BEFORE_MS && (c === null || c > aStart);
    });
    const outOfZone = !ep.zoneStatuses.includes("INSIDE_LOCATION");
    const downstreamFailed = Boolean(ep.firstFailingEngine);
    const outcome = filledBy ? "FILLED" : downstreamFailed ? "NOT_FILLED" : "NO_FILL_FOUND";
    const a = {
      episodeId: ep.id,
      startAz: ep.startAz,
      endAz: ep.endAz,
      startUtc: ep.startUtc,
      direction: dir,
      price: ep.priceLow,
      engine6Decision: ep.engine6Decision,
      outcome,
      tradeId: filledBy?.tradeId ?? null,
      refusedBy: filledBy ? null : ep.firstFailingEngine,
      refusalRootCause: filledBy ? null : ep.rootCause,
      engine8Status: ep.engine8Status,
      engine8Blockers: ep.engine8Blockers,
      openTradeAtApproval: openTrade
        ? { tradeId: openTrade.tradeId, direction: upper(openTrade.direction), entryPrice: num(openTrade?.entry?.price) }
        : null,
      zoneStatuses: ep.zoneStatuses,
      outOfZone,
    };
    ep.flags = { approvedNotFilled: outcome !== "FILLED", outOfZone, filledTradeId: a.tradeId };
    approvals.push(a);
  }
  for (const ep of episodes) if (!ep.flags) ep.flags = { approvedNotFilled: false, outOfZone: false, filledTradeId: null };

  const flips = findEngine3Flips(cycles);
  for (const ep of episodes) {
    const s = ms(ep.startUtc);
    ep.flags.engine3Flip = flips.flips.some((f) => ms(f.toUtc) === s);
  }

  // ---- Summary ----
  const closed = tradesTaken.filter((t) => t.status === "CLOSED");
  const sum = (xs, k) => round2(xs.reduce((s, x) => s + (num(x[k]) ?? 0), 0));
  const summary = {
    trades: tradesTaken.length,
    wins: closed.filter((t) => t.result === "WIN").length,
    losses: closed.filter((t) => t.result === "LOSS").length,
    openTrades: tradesTaken.filter((t) => t.status !== "CLOSED").length,
    actualPoints: sum(tradesTaken, "actualPoints"),
    totalPoints: sum(tradesTaken, "totalPoints"),
    dollars: sum(tradesTaken, "dollars"),
    approvals: approvals.length,
    approvalsNotFilled: approvals.filter((a) => a.outcome !== "FILLED").length,
    outOfZoneApprovals: approvals.filter((a) => a.outOfZone).length,
    engine3Flips: flips.flips.length,
    trackedNotExecuted: notExecuted.length,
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
      cyclesRead: filesRead,
      cyclesWithDoctor: cycles.filter((c) => c.ok).length,
      cyclesMissingDoctor: cycles.filter((c) => !c.ok).length,
      skippedClosedMarket: skippedClosed,
      firstCycleAz: cycles[0]?.azTime ?? null,
      lastCycleAz: cycles[cycles.length - 1]?.azTime ?? null,
    },
    definitions: {
      approval: "Engine 6 stage allowed=true in the Pipeline Doctor (consecutive cycles = one approval).",
      approvedNotFilled: "Engine 6 allowed, no Strategy 1 PAPER journal entry in that direction within 5 min before / 15 min after; refusal from the Pipeline Doctor's first failing engine.",
      engine3Flip: `Engine 3 direction LONG<->SHORT (NEUTRAL ignored) with at most ${FLIP_WINDOW_MINUTES} minutes between the last cycle of the old direction and the first of the new one.`,
      outOfZone: "Engine 6 approval while Engine 26A location status was not INSIDE_LOCATION.",
      actualPoints: "Best per-contract move of the trade's exits.",
    },
    summary,
    tradesTaken,
    trackedNotExecuted: notExecuted,
    approvals,
    engine3Flips: flips,
    episodes,
    lessons: { status: "PHASE_2_PENDING", owner: "Coach (#438)", items: [] },
  };
}
