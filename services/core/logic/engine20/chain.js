// Engine 20 — Strategy 1 full-chain backtest harness (owner Dec 20 2026; #986; docs/engines/ENGINE20.md).
//
// Research only. Never trades, never writes, never reads a clock, file or the network: every input is passed in.
// Same code as live: every decision below is the engine's own function. The harness only plays the parts that the
// live server plays between engines (Engine 26's visit / candidate ids, the Engine 10 journal, the clock):
//   Engine 3 v8   replayEngine3V8Step          (logic/engine3/v8/replay.js)       direction, GO, entryArea, stop shown
//   Engine 4 v8   engine4V8ReplayStep          (logic/engine4/v8/replay.js)       BUYERS / SELLERS from two 5m bars
//   Engine 6 v2   decideEngine6V2 + engine6V2Permission (logic/engine6/v2)        permission + market / no order
//   Engine 26B    evaluateStrategy1Geometry    (logic/engine26/strategy1)         entry, stop, P1 (80% rule), P2
//   Engine 9 v2   buildEngine9PlanV2 + advanceManagement (logic/engine9/v2)       plan, breakeven, 50% lock, exits
//   Engine 8      replayPaperFill              (logic/trading/engine8ReplayFill)  fill price + Engine 7 size (3 or 1)
//
// Point in time: Engine 3 sees completed 10m bars up to the step, Engine 4 completed 5m bars, Engine 8 / 9 completed
// 1m (or 5m) bars. The chain is evaluated on every completed 5m close. Labelled approximation: live runs every ~3 min
// (CHAIN_ON_5M_CLOSES). The ES Master reading of a 30m close is used 5 minutes after it, as live gets it.
import { replayEngine3V8Step, lineForReplay } from "../engine3/v8/replay.js";
import { nextZone, entryArea } from "../engine3/v8/rules.js";
import { lastTradeFrom } from "../engine3/v8/afterClose.js";
import { strategy1StopPrice } from "../strategy1/strategy1Stop.js";
import { lineAgainstTrade } from "../strategy1/esMasterLine.js";
import { engine4V8ReplayStep } from "../engine4/v8/replay.js";
import { decideEngine6V2, engine6V2Permission, ENGINE4_V8_RECORD_SCHEMA } from "../engine6/v2/engine6V2.js";
import { evaluateStrategy1Geometry } from "../engine26/strategy1/evaluateStrategy1Geometry.js";
import { buildEngine9PlanV2 } from "../engine9/v2/buildPlan.js";
import { advanceManagement } from "../engine9/v2/advanceManagement.js";
import { readPolicy } from "../engine9/v2/rules.js";
import { replayPaperFill } from "../trading/engine8ReplayFill.js";

export const ENGINE20_CHAIN_VERSION = "engine20.chain.v2";
export const TRADE_RULES = Object.freeze(["CODE", "AI", "BOTH"]);
const MIN = 60000, FIVE = 5 * MIN, TEN = 10 * MIN;
const MES_DOLLARS_PER_POINT = 5;
const STRATEGY = "intraday_scalp@10m";
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const sgn = (side) => (side === "SHORT" ? -1 : 1);

/** The switches the backtest models (today's live settings). Recorded with every run. */
export const BACKTEST_SWITCHES = Object.freeze({
  STRATEGY1_RISK40_SIZING_ENABLED: "1",
  ENGINE6_E4_MEMORY: "ON (60 minutes, as live)",
  ENGINE6_V2_LIVE_ENABLED: "1",
  ENGINE6_GO_LIMIT_BACKUP_ENABLED: "1", // engine6V2Permission approves nothing without it; limits are not modelled (market only)
  ENGINE8_KILL_SWITCH: "0",
  ACTIVE_MOVE: "OFF (owner Dec 20 15:15-15:17: removed from Engine 3 and Engine 6; no Engine 29 feed passed)",
});

/** Last bar (open time sec or startMs) that has closed by nowMs, from bars sorted by time. */
function lastClosedIndex(bars, nowMs, barMs, timeOf) {
  let lo = 0, hi = bars.length - 1, a = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (timeOf(bars[m]) + barMs <= nowMs) { a = m; lo = m + 1; } else hi = m - 1; }
  return a;
}
const t10 = (b) => b.startMs;
const tSec = (b) => b.time * 1000;

/** Engine 26's job in live, done by the harness: the visit and candidate ids Engines 3, 4 and 6 share. */
export function visitIds(zone, startedAtMs) {
  const key = `${zone.low}-${zone.high}`;
  return { zoneId: zone.id ?? key, visitId: `E20V-${key}-${startedAtMs}`, candidateId: `E20C-${key}-${startedAtMs}` };
}

/** Engine 4 replay output -> the engine4V8 record Engine 6 reads (fields copied, never decided here). */
export function engine4ForEngine6(step, { ids, visit, nowMs }) {
  const s = step?.nextState ?? {};
  const confirmed = step?.side === "BUYERS" || step?.side === "SELLERS";
  return {
    ok: true, schema: ENGINE4_V8_RECORD_SCHEMA, health: { ok: true }, visitActive: Boolean(visit?.active), evaluatedAt: new Date(nowMs).toISOString(),
    side: step?.side ?? null, read: step?.read ?? null, state: step?.state ?? null,
    candidateId: ids.candidateId, zoneId: ids.zoneId, visitId: ids.visitId,
    visitStartedAt: visit?.startedAtMs ? new Date(visit.startedAtMs).toISOString() : null,
    confirmedAtBarCloseMs: confirmed ? s.confirmedAtBarCloseMs ?? null : null,
    bar1: confirmed ? s.bar1 ?? null : null, bar2: confirmed ? s.bar2 ?? null : null,
    lastConfirmedBySide: step?.lastConfirmedBySide ? Object.fromEntries(Object.entries(step.lastConfirmedBySide).map(([k, x]) => [k, x ? { ...x, candidateId: ids.candidateId, zoneId: ids.zoneId, visitId: ids.visitId } : null])) : null, // Engine 4 memory facts
  };
}

/** Engine 26B geometry + Engine 9 plan for a GO (live objects, built with the harness's ids). */
export function buildTradePlan({ side, zone, targetZone, stop, ids, nowMs }) {
  const identity = { laneId: "minute", strategyId: STRATEGY, symbol: "ES", setupClass: "NEGOTIATED_ZONE_ROTATION",
    setupGrade: "ENGINE20_REPLAY", identitySetupKey: `${ids.zoneId}|${side}|${nowMs}`, candidateIdentityVersion: ENGINE20_CHAIN_VERSION,
    candidateId: ids.candidateId, zoneId: ids.zoneId };
  const snapshotTime = new Date(nowMs).toISOString();
  const entryZone = { low: zone.low, high: zone.high, midline: zone.midline };
  const tz = { low: targetZone.low, high: targetZone.high, midline: targetZone.midline ?? (targetZone.low + targetZone.high) / 2 };
  const candidate = { ...identity, snapshotTime, direction: side, entryZone, targetZone: tz, locationInvalidationBoundary: stop };
  const paper = { ...identity, allowed: true, paperAllowed: true, locked: true, direction: side, decision: "FAST_INTRADAY_PAPER_ALLOW" };
  const geometry = evaluateStrategy1Geometry({ symbol: "ES", strategyId: STRATEGY, permission: { paper },
    engine26LocationCandidate: candidate, engine26GeometryHandoff: { ...candidate } });
  const plan = geometry ? buildEngine9PlanV2({ engine26LocationCandidate: candidate, engine26ProposedGeometry: geometry, engine6PaperPermission: paper, snapshotTime }) : null;
  return { geometry, plan };
}

function ticketFor({ side, goKey, stop, plan, filledKeys }) {
  return {
    idempotencyKey: goKey, strategyId: STRATEGY, direction: side, qty: 3, stop: { price: stop },
    threeBlockManagement: plan.threeBlockManagement, blocks: plan.threeBlockManagement.blocks,
    officialTargets: plan.officialTargets, engine9OfficialManagementPlan: plan, openingPlan: plan,
    openTrade: null, filledKeys,
  };
}

/** MFE / MAE in points from the management bars between entry and exit. */
function excursions(side, entry, bars) {
  let mfe = 0, mae = 0;
  for (const b of bars) {
    mfe = Math.max(mfe, sgn(side) * ((side === "SHORT" ? b.low : b.high) - entry));
    mae = Math.max(mae, -sgn(side) * ((side === "SHORT" ? b.high : b.low) - entry));
  }
  return { mfePoints: r2(mfe), maePoints: r2(mae) };
}

/**
 * Run the chain over contract segments.
 * @param segments   [{ contract, fromMs, toMs, bars10m:[{startMs,closeTimeMs,o,h,l,c,volume}], bars5m:[same], mgmtBars1m:[{time(sec),...}],
 *                     mgmtBars5m:[{time(sec),...}], oneMinuteFromMs }]  — raw prices of that contract, sorted
 * @param zonesAt    (ms) => { zones:[{low,high}], sha }        zones as drawn that day
 * @param esMasterRows ES Master history rows [{ time, master }] (the 30-minute line: yellow = Strategy 1's turn). None = no trade.
 * @param lineExit   true (live rule): an open trade gets out when the line turns against it; false only to compare
 * @param e22At      (ms, contract) => hindsight line or null    (#997, prices on this contract)
 * @param todTableAt (ms) => Engine 4 time-of-day table built from sessions before that day
 * @param aiAt       (ms, zone) => { aiSide } | null              saved Engine 3 AI answers (never called here)
 * @param tradeRule  CODE (live: the code GO trades) | AI (the AI's side) | BOTH (code GO when the AI agrees)
 */
export function runStrategy1Chain({ segments = [], zonesAt, e22At, todTableAt, esMasterRows = [], lineExit = true, aiAt = () => null, tradeRule = "CODE",
  switches = BACKTEST_SWITCHES, policy = readPolicy({}), isExpectedGap = () => false, eventDayAt = () => null } = {}) {
  if (!TRADE_RULES.includes(tradeRule)) throw new Error(`tradeRule must be one of ${TRADE_RULES.join(", ")}`);
  const env6 = { ENGINE6_GO_LIMIT_BACKUP_ENABLED: switches.ENGINE6_GO_LIMIT_BACKUP_ENABLED, ENGINE8_KILL_SWITCH: switches.ENGINE8_KILL_SWITCH };
  const built = { blockers: [], countGate: { status: "OK" }, strategy1Phase4Contract: { invalidation: { candidateInvalidated: false, locationInvalidated: false } } };
  const visits = [], trades = [], counters = { cycles: 0, aiMissing: 0 };
  const filledKeys = new Set();
  const journal = []; // the replay's own trades in the journal's shape (Engine 3: after a closed trade; Engine 6: one entry per GO)
  let open = null; // { trade, state, mgmt, barMs, row }

  const finish = (row, status, extra = {}) => Object.assign(row, { status, ...extra });

  // Engine 9 + the journal: process management bars up to nowMs; book exits as Engine 10 would.
  const manage = (nowMs, line = null) => {
    if (!open) return;
    const { trade, mgmt, barMs } = open;
    const entryMs = Date.parse(trade.entry.time);
    const lo = Math.max(0, lastClosedIndex(mgmt, entryMs, barMs, tSec) - 2);
    const hi = lastClosedIndex(mgmt, nowMs, barMs, tSec);
    if (hi < 0) return;
    const bars = mgmt.slice(lo, hi + 1);
    const lineAgainst = lineExit && lineAgainstTrade(line, { direction: trade.direction, entryMs }) ? { color: line.color, atMs: line.atMs } : null;
    for (let guard = 0; guard < 10; guard++) {
      const step = advanceManagement({ state: open.state, trade, feed: { bars, contractOk: true }, nowMs, policy, isExpectedGap, barMs, lineAgainst });
      open.state = step.state;
      for (const a of step.alerts ?? []) open.row.flags.push(a.type);
      if (step.status === "CLOSED_IN_JOURNAL") break;
      if (!step.effects?.length) break;
      for (const e of step.effects) {
        if (e.retry) continue;
        const ts = new Date(Math.min(nowMs, (e.barTimeMs ?? nowMs) + barMs)).toISOString();
        trade.events.push({ ts, blockId: e.blockId ?? `STOP_${trade.events.length}`, fillQuantity: e.fillQuantity, fillPrice: e.fillPrice, exitReason: e.exitReason, fillBasis: e.fillBasis, stopReason: e.stopReason });
        trade.qty.remainingQty = e.remainingQuantity;
        open.row.exits.push({ timeUtc: ts, qty: e.fillQuantity, price: e.fillPrice, reason: e.exitReason, basis: e.fillBasis, stopReason: e.stopReason ?? null, blockId: e.blockId ?? null });
        if (e.fillBasis === "AMBIGUOUS_STOP_FIRST_ASSUMED") open.row.flags.push("STOP_FIRST_ASSUMED");
      }
      if (trade.qty.remainingQty <= 0) { trade.status = "CLOSED"; }
    }
    if (trade.qty.remainingQty <= 0) closeTrade("CLOSED");
  };

  const closeTrade = (status, markPrice = null, markMs = null) => {
    const { trade, row, mgmt, barMs } = open;
    if (status !== "CLOSED" && trade.qty.remainingQty > 0 && markPrice !== null) {
      row.exits.push({ timeUtc: new Date(markMs).toISOString(), qty: trade.qty.remainingQty, price: markPrice, reason: status, basis: "MARK_TO_LAST_CLOSE" });
    }
    const entry = row.entryPrice;
    const points = row.exits.reduce((s, x) => s + sgn(row.side) * (x.price - entry) * x.qty, 0);
    const lastExitMs = Math.max(...row.exits.map((x) => Date.parse(x.timeUtc)));
    const held = mgmt.filter((b) => tSec(b) >= Date.parse(row.entryTimeUtc) && tSec(b) + barMs <= lastExitMs);
    Object.assign(row, {
      status, exitTimeUtc: new Date(lastExitMs).toISOString(), points: r2(points), dollars: r2(points * MES_DOLLARS_PER_POINT),
      r: row.riskPoints > 0 ? r2(points / (row.riskPoints * row.contracts)) : null,
      reachedP1: row.exits.some((x) => x.blockId === "BLOCK_1" && x.reason === "TARGET_EXIT"),
      reachedP2: row.exits.some((x) => (x.blockId === "BLOCK_2" || x.blockId === "BLOCK_3") && x.reason === "TARGET_EXIT"),
      breakevenExit: row.exits.some((x) => x.stopReason === "BREAKEVEN_STOP"),
      minutesInTrade: Math.round((lastExitMs - Date.parse(row.entryTimeUtc)) / MIN),
      ...excursions(row.side, entry, held),
    });
    row.flags = [...new Set(row.flags)];
    trades.push(row);
    Object.assign(journal.at(-1), { status: "CLOSED", summary: { openTime: row.entryTimeUtc, closeTime: row.exitTimeUtc }, events: row.exits.map((x) => ({ qtyClosed: x.qty, ts: x.timeUtc, price: x.price })) });
    open = null;
  };

  for (const seg of segments) {
    const { contract, bars10m, bars5m } = seg;
    let e3State = null, visit = null, e4Prior = null, e4LastMs = null, visitRow = null;
    const endVisit = (endMs) => { if (visitRow) { visitRow.endUtc = new Date(endMs).toISOString(); visits.push(visitRow); } visit = null; visitRow = null; e4Prior = null; e4LastMs = null; };

    for (let q = 0; q < bars5m.length; q++) {
      const now = bars5m[q].startMs + FIVE, i = lastClosedIndex(bars10m, now, TEN, t10);
      if (i < 0) continue;
      if (now < seg.fromMs || now > seg.toMs) continue;
      counters.cycles++;
      const ten = bars10m.slice(Math.max(0, i - 299), i + 1), line = lineForReplay(esMasterRows, ten, now);
      manage(now, line);

      const zv = zonesAt(now);
      const zones = (zv?.zones ?? []).map((z) => ({ low: z.low, high: z.high, id: `Z${z.low}-${z.high}` }));
      const { record, nextState } = replayEngine3V8Step({ state: e3State, bars10m: ten, bars5m: bars5m.slice(Math.max(0, q - 599), q + 1), zones,
        engine22Line: e22At(now, contract), line, lastTrade: lastTradeFrom(journal, now), contract, nowMs: now });
      e3State = nextState;

      // ---- the visit (Engine 26's role) ----
      if (!record) { endVisit(now); continue; }
      const z = record.zone;
      if (!visit || visit.zoneKey !== `${z.low}-${z.high}`) {
        endVisit(now);
        const startedAtMs = now - TEN; // the 10m candle that put price at the zone
        visit = { active: true, zoneKey: `${z.low}-${z.high}`, startedAtMs, ids: visitIds(z, startedAtMs) };
        visitRow = { visitId: visit.ids.visitId, contract, zone: { low: z.low, high: z.high, midline: z.midline }, startUtc: new Date(startedAtMs).toISOString(),
          endUtc: null, zonesVersion: zv?.sha ?? null, engine3Gos: [], engine4Sides: [], aiSides: [], traded: false, tradeId: null, saidNo: null };
        e4LastMs = startedAtMs;
      }
      const ids = visit.ids;
      const v8 = { ...record, identity: { ...record.identity, candidateId: ids.candidateId, zoneId: ids.zoneId, visitId: ids.visitId } };

      // ---- Engine 4: every 5m close since the last step ----
      let e4 = null;
      for (let t = e4LastMs + FIVE; t <= now; t += FIVE) {
        const j = lastClosedIndex(bars5m, t, FIVE, t10);
        const step = engine4V8ReplayStep({ prior: e4Prior, visit: { active: true, visitId: ids.visitId, startedAtMs: visit.startedAtMs },
          zone: { low: z.low, high: z.high, midline: z.midline }, bars5m: bars5m.slice(Math.max(0, j - 299), j + 1), todTable: todTableAt(t), nowMs: t });
        e4Prior = step.nextState; e4 = step;
      }
      e4LastMs = now;
      if (e4?.side && visitRow.engine4Sides.at(-1) !== e4.side) visitRow.engine4Sides.push(e4.side);
      const go = record.go?.active ? record.go : null;
      const ai = aiAt(now, z);
      if (go && !visitRow.engine3Gos.some((g) => g.key === go.key)) visitRow.engine3Gos.push({ key: go.key, side: go.side, atUtc: new Date(go.startMs).toISOString(), aiAtGo: ai?.aiSide ?? "NONE" });
      if (!ai && record.healthy === true && Array.isArray(record.allowedCalls) && record.allowedCalls.length > 1) counters.aiMissing++;
      if (ai?.aiSide) visitRow.aiSides.push({ atUtc: new Date(now).toISOString(), side: ai.aiSide });

      // ---- which call trades (tradeRule) ----
      let callGo = null;
      if (tradeRule === "CODE") callGo = go;
      else if (tradeRule === "BOTH") callGo = go && ai?.aiSide === go.side ? go : null;
      else if (ai?.aiSide === "LONG" || ai?.aiSide === "SHORT") {
        // AI run: the AI's side at this 10m moment acts as the GO for this cycle only (labelled AI_GO_THIS_CYCLE).
        callGo = { active: true, side: ai.aiSide, key: `${ids.zoneId}|${ai.aiSide}|${now}|AI`, startMs: now, stopShown: strategy1StopPrice(ai.aiSide, bars10m[i].close), how: "AI_GO_THIS_CYCLE" };
      }
      const say = (engine, reasons) => { visitRow.saidNo = { engine, reasons: [].concat(reasons).filter(Boolean).slice(0, 6), atUtc: new Date(now).toISOString() }; };
      if (open) { say("ONE_TRADE_AT_A_TIME", [callGo ? "GO_WHILE_A_TRADE_WAS_OPEN" : "A_TRADE_WAS_OPEN"]); continue; }
      const eventDay = eventDayAt(now); // owner Dec 20: no new trades on FOMC / CPI days (backtest rule)
      if (callGo && eventDay) { say("EVENT_DAY", [`NO_TRADE_ON_${eventDay.event}_DAY`, eventDay.sessionDate]); continue; }
      if (!callGo && ["E6", "E8", "E9", "EVENT_DAY"].includes(visitRow.saidNo?.engine)) continue; // a refused GO stays the visit's answer
      if (!callGo) { say(tradeRule === "CODE" ? "E3" : tradeRule === "AI" ? "E3_AI" : "E3+AI", [`call ${record.call ?? "WAIT"}`, ...(record.reasons ?? [])].map(String)); continue; }
      if (filledKeys.has(callGo.key)) { say("E8", ["GO_ALREADY_FILLED_ONCE"]); continue; }

      // ---- Engine 6 (market only; the backtest never models a limit) ----
      const e3For6 = tradeRule === "AI" ? { ...v8, go: callGo, entryOk: true, entryArea: entryArea(callGo.side, z) } : v8;
      const mgmtIs1m = Number.isFinite(seg.oneMinuteFromMs) && now >= seg.oneMinuteFromMs;
      const mgmt = mgmtIs1m ? seg.mgmtBars1m : seg.mgmtBars5m, barMs = mgmtIs1m ? MIN : FIVE;
      const li = lastClosedIndex(mgmt, now, barMs, tSec);
      const livePrice = li >= 0 && now - (tSec(mgmt[li]) + barMs) <= barMs ? mgmt[li].close : null;
      const e4For6 = engine4ForEngine6(e4, { ids, visit, nowMs: now });
      const candidate = { candidateId: ids.candidateId, zoneId: ids.zoneId, active: true };
      const d6 = decideEngine6V2({ engine3V8: e3For6, engine4V8: e4For6, engine29Feed: null, candidate, livePrice, strategyTrades: journal,
        openTradeDirection: null, killSwitch: false, nowMs: now, e4Memory: true });
      if (d6.action === "LIMIT_ALLOW") { say("E6", ["LIMIT_NOT_MODELLED_MARKET_ONLY", `price ${livePrice} past entry area`]); continue; }
      if (d6.action !== "MARKET_ALLOW") { say("E6", d6.reasons); continue; }
      const perm = engine6V2Permission({ env: env6, built, record: d6, engine26LocationCandidate: candidate, engine3V8: e3For6, nowMs: now });
      if (perm.engine6V2?.approved !== true) { say("E6", perm.blockers); continue; }

      // ---- Engine 26B + Engine 9 plan ----
      const target = nextZone(callGo.side, z, zones);
      if (!target) { say("E26B", ["NO_NEXT_ZONE_IN_DIRECTION"]); continue; }
      const stop = callGo.stopShown; // the planned stop; Engine 8 sets the real one from the fill
      const { geometry, plan } = buildTradePlan({ side: callGo.side, zone: z, targetZone: target, stop, ids, nowMs: now });
      if (!geometry?.geometryReady) { say("E26B", [geometry?.status ?? "NO_GEOMETRY"]); continue; }
      if (!plan?.managementReady) { say("E9", [plan?.planStatus, ...(plan?.blockers ?? [])]); continue; }

      // ---- Engine 8 fill (Engine 7 sizes inside it) ----
      const fill = replayPaperFill({ ticket: ticketFor({ side: callGo.side, goKey: callGo.key, stop, plan, filledKeys }),
        bars1m: mgmt.slice(Math.max(0, li - 30), li + 1), asOf: now, contract, barMinutes: barMs / MIN, switches: { STRATEGY1_RISK40_SIZING_ENABLED: switches.STRATEGY1_RISK40_SIZING_ENABLED } });
      if (!fill.filled) { say("E8", fill.reasons); continue; }
      filledKeys.add(callGo.key);
      const openingPlan = { ...fill.ticket.engine9OfficialManagementPlan, threeBlockManagement: fill.ticket.threeBlockManagement };
      const tradeId = `E20T-${trades.length + 1}-${now}`;
      const trade = { tradeId, direction: callGo.side, status: "OPEN", entry: fill.entry, qty: { remainingQty: fill.contracts }, openingPlan, events: [] };
      const row = {
        tradeId, tradeRule, contract, side: callGo.side, goKey: callGo.key, goHow: callGo.how ?? null, visitId: ids.visitId,
        zone: { low: z.low, high: z.high, midline: z.midline }, targetZone: { low: target.low, high: target.high },
        entryTimeUtc: fill.time, entryPrice: fill.price, stop: fill.ticket.stop.price, contracts: fill.contracts, riskPoints: fill.engine7ActualSizing.riskPoints,
        p1: geometry.target1Price, p2: geometry.target2Price, p1Rule: geometry.target1Rule ?? null,
        engine4Side: e4?.side ?? null, engine22: record.facts?.engine22?.submicro?.wave ?? null, aiSide: ai?.aiSide ?? null,
        aiAtCodeGo: visitRow.engine3Gos.find((g) => g.key === callGo.key)?.aiAtGo ?? null,
        mgmtBars: barMs === MIN ? "1m" : "5m", approximations: [...fill.approximations, "CHAIN_ON_5M_CLOSES", ...(barMs === FIVE ? ["5M_MANAGEMENT"] : [])],
        reasons: { engine6: d6.reasons, engine8: fill.reasons }, exits: [], flags: [],
      };
      visitRow.traded = true; visitRow.tradeId = tradeId; visitRow.saidNo = null;
      open = { trade, state: null, mgmt, barMs, row };
      journal.push({ tradeId, direction: callGo.side, status: "OPEN", openedAt: fill.time, entry: { time: fill.time }, events: [] });
    }
    endVisit(seg.toMs);
    // A trade still open at the end of the contract (the roll, or the window end) is marked at the last close.
    if (open) {
      const { mgmt, barMs } = open;
      manage(seg.toMs);
      if (open) {
        const li = lastClosedIndex(mgmt, seg.toMs, barMs, tSec);
        closeTrade(seg.isLast ? "OPEN_AT_WINDOW_END" : "CLOSED_AT_CONTRACT_ROLL", li >= 0 ? mgmt[li].close : open.row.entryPrice, li >= 0 ? tSec(mgmt[li]) + barMs : seg.toMs);
      }
    }
  }
  return { version: ENGINE20_CHAIN_VERSION, tradeRule, switches, visits, trades, counters };
}

/** Session-day blackout from a list like data/engine20/event-days-2026.json; sessionDateOf(ms) -> "YYYY-MM-DD". */
export function eventDayLookup(days = [], sessionDateOf) {
  const m = new Map(days.map((d) => [d.sessionDate, d]));
  return (ms) => m.get(sessionDateOf(ms)) ?? null;
}

/** The owner's results sheet: plain numbers, describe only. */
export function summarizeBacktest(trades = [], visits = []) {
  const closed = trades.filter((t) => Number.isFinite(t.points));
  const wins = closed.filter((t) => t.points > 0), losses = closed.filter((t) => t.points < 0), flat = closed.filter((t) => t.points === 0);
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const grossWon = sum(wins, (t) => t.points), grossLost = -sum(losses, (t) => t.points);
  let equity = 0, peak = 0, maxDd = 0, streak = 0, longest = 0;
  const curve = [];
  for (const t of [...closed].sort((a, b) => Date.parse(a.exitTimeUtc) - Date.parse(b.exitTimeUtc))) {
    equity += t.points; peak = Math.max(peak, equity); maxDd = Math.max(maxDd, peak - equity);
    streak = t.points < 0 ? streak + 1 : 0; longest = Math.max(longest, streak);
    curve.push({ timeUtc: t.exitTimeUtc, tradeId: t.tradeId, points: r2(equity), dollars: r2(equity * MES_DOLLARS_PER_POINT) });
  }
  const rs = closed.map((t) => t.r).filter(Number.isFinite);
  const n = closed.length;
  const bucket = n < 30 ? "TOO_FEW_TO_JUDGE (< 30 trades)" : n < 100 ? "EARLY_READ (30-99 trades)" : "MEANINGFUL (100+ trades)";
  const part = (a) => ({ trades: a.length, wins: a.filter((t) => t.points > 0).length, losses: a.filter((t) => t.points < 0).length, points: r2(sum(a, (t) => t.points)), dollars: r2(sum(a, (t) => t.points) * MES_DOLLARS_PER_POINT) });
  const overnight = (t) => { const h = (new Date(t.entryTimeUtc).getUTCHours() + 17) % 24; const m = new Date(t.entryTimeUtc).getUTCMinutes(); const hm = h * 60 + m; return hm < 6 * 60 + 30 || hm >= 13 * 60; }; // AZ: RTH 06:30–13:00
  const noTrade = visits.filter((v) => !v.traded);
  const byEngine = {};
  for (const v of noTrade) { const k = v.saidNo?.engine ?? "NO_GO_SEEN"; byEngine[k] = (byEngine[k] ?? 0) + 1; }
  return {
    trades: n, wins: wins.length, losses: losses.length, scratches: flat.length,
    winPct: n ? Math.round((100 * wins.length) / n) : null,
    points: r2(sum(closed, (t) => t.points)), dollars: r2(sum(closed, (t) => t.points) * MES_DOLLARS_PER_POINT),
    expectancyPoints: n ? r2(sum(closed, (t) => t.points) / n) : null,
    averageR: rs.length ? r2(rs.reduce((s, x) => s + x, 0) / rs.length) : null,
    profitFactor: grossLost > 0 ? r2(grossWon / grossLost) : wins.length ? "NO_LOSSES" : null,
    averageWinPoints: wins.length ? r2(grossWon / wins.length) : null, averageLossPoints: losses.length ? r2(-grossLost / losses.length) : null,
    maxDrawdownPoints: r2(maxDd), maxDrawdownDollars: r2(maxDd * MES_DOLLARS_PER_POINT), longestLosingStreak: longest,
    worstTrades: [...closed].sort((a, b) => a.points - b.points).slice(0, 5).map((t) => ({ tradeId: t.tradeId, entryTimeUtc: t.entryTimeUtc, side: t.side, points: t.points, dollars: t.dollars })),
    reachedP1Pct: n ? Math.round((100 * closed.filter((t) => t.reachedP1).length) / n) : null,
    reachedP2Pct: n ? Math.round((100 * closed.filter((t) => t.reachedP2).length) / n) : null,
    breakevenExitPct: n ? Math.round((100 * closed.filter((t) => t.breakevenExit).length) / n) : null,
    averageMinutesInTrade: n ? Math.round(sum(closed, (t) => t.minutesInTrade ?? 0) / n) : null,
    splits: { long: part(closed.filter((t) => t.side === "LONG")), short: part(closed.filter((t) => t.side === "SHORT")),
      overnight: part(closed.filter(overnight)), regularHours: part(closed.filter((t) => !overnight(t))),
      threeContracts: part(closed.filter((t) => t.contracts === 3)), oneContract: part(closed.filter((t) => t.contracts === 1)) },
    zoneVisits: visits.length, visitsTraded: visits.length - noTrade.length, visitsNoTrade: noTrade.length, noTradeByEngine: byEngine,
    sampleSize: bucket, equityCurve: curve,
  };
}
