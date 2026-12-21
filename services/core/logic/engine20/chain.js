// Engine 20 — Strategy 1 full-chain backtest harness (owner Dec 20 2026; #986; docs/engines/ENGINE20.md).
//
// Research only. Never trades, never writes, never reads a clock, file or the network: every input is passed in.
// Same code as live: every decision below is the engine's own function. The harness only plays the parts that the
// live server plays between engines (Engine 26's visit / candidate ids, the Engine 10 journal, the clock):
//   Engine 3 v8   replayEngine3V8Step          (logic/engine3/v8/replay.js)       direction, GO, entryArea, stop shown
//   Engine 4 v8   engine4V8ReplayStep          (logic/engine4/v8/replay.js)       BUYERS / SELLERS from two 5m bars
//   Engine 6 v2   decideEngine6V2 + engine6V2Permission (logic/engine6/v2)        permission + market / no order
//   Engine 26B    buildEngine26BPipeline       (logic/engine26/strategy1)         target zone, stop, P1 (80% rule), P2
//   Engine 9 v2   buildEngine9PlanV2 + advanceManagement (logic/engine9/v2)       plan, breakeven, 50% lock, exits
//   Engine 8      replayPaperFill              (logic/trading/engine8ReplayFill)  fill price + Engine 7 size (3 or 1)
//
// Point in time: Engine 3 sees completed 10m bars up to the step, Engine 4 completed 5m bars, Engine 8 / 9 completed
// 1m (or 5m) bars. The chain is evaluated on every completed 10m close (Engine 3's candle); while a GO is active it is
// also evaluated between 10m closes at live's MEASURED pace (Gate 1, LIVE_CADENCE below: back-to-back run-all-engines
// cycles of ~75 s, started by the Engine 6 fast 1m-bar trigger; the 3-min cron only finds the pipeline busy).
// Engine 4 is stepped through every 5m close. Before the 1m history starts: 5m closes only (labelled).
// Wiring table (every argument, live vs harness): docs/engine20/WIRING_TABLE.md.
import { replayEngine3V8Step, pickZone } from "../engine3/v8/replay.js";
import { strategy1Stop, entryArea } from "../engine3/v8/decide.js";
import { engine4V8ReplayStep } from "../engine4/v8/replay.js";
import { decideEngine6V2, engine6V2Permission, ENGINE4_V8_RECORD_SCHEMA } from "../engine6/v2/engine6V2.js";
import { buildEngine26BPipeline } from "../engine26/strategy1/buildEngine26BPipeline.js";
import { evaluateStrategy1Geometry } from "../engine26/strategy1/evaluateStrategy1Geometry.js";
import { strategy1StopPrice, STRATEGY1_STOP_RULE } from "../strategy1/strategy1Stop.js";
import { buildEngine9PlanV2 } from "../engine9/v2/buildPlan.js";
import { advanceManagement } from "../engine9/v2/advanceManagement.js";
import { readPolicy } from "../engine9/v2/rules.js";
import { replayPaperFill } from "../trading/engine8ReplayFill.js";

export const ENGINE20_CHAIN_VERSION = "engine20.chain.v1";
export const TRADE_RULES = Object.freeze(["CODE", "AI", "BOTH"]);
const MIN = 60000, FIVE = 5 * MIN, TEN = 10 * MIN;
const MES_DOLLARS_PER_POINT = 5;
const STRATEGY = "intraday_scalp@10m";
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const sgn = (side) => (side === "SHORT" ? -1 : 1);

/** The switches the backtest models (today's live settings). Recorded with every run. */
export const BACKTEST_SWITCHES = Object.freeze({
  STRATEGY1_RISK40_SIZING_ENABLED: "1",
  ENGINE6_V2_LIVE_ENABLED: "1",
  // Gate 1 (Dec 21, Engine 6 manager answer 7): the same values as live. v2.4 is market only and never reads the
  // GO-limit switch; live has it at 0 since Dec 18 13:50.
  ENGINE6_GO_LIMIT_BACKUP_ENABLED: "0",
  ENGINE6_ACTIVE_MOVE_VETO_ENABLED: "0", // live: unset (record shows activeMoveVeto: false); OFF = Engine 29 not read
  ENGINE6_E4_MEMORY_ENABLED: "0",        // live: unset = OFF (the memory code, #1013, is merged; the switch is off)
  ENGINE8_KILL_SWITCH: "0",
});

/**
 * How often live re-checks Engine 6 while a GO is active (Gate 1, measured Dec 21 2026 from the Render logs of
 * frye-market-backend-1; `[run-all-engines] END build_es_strategy_snapshot` = the moment Engine 6 v2 decides):
 *   RTH Dec 16 / 17 / 18 / 21, 389 gaps between Engine 6 decisions: median 75.5 s, p10 66.9 s, p90 100.0 s;
 *   overnight Dec 21 03:00-08:00Z: median 62.9 s, p90 70.3 s.
 * Live mechanics (routes/runAllEngines.js, logic/engine6/engine6FastBarTrigger.js): one pipeline at a time
 * (ALREADY_RUNNING otherwise). The fast trigger polls every 10 s and dispatches a cycle for each newly completed ES 1m
 * bar; a cycle takes longer than a minute, so cycles run back to back and some bars are never seen on their own
 * (ES_FAST_BAR_PIPELINE_BUSY, then the next cycle sees a newer bar). The `*\/3` cron finds the pipeline busy.
 * Model (deterministic: the same inputs give the same check times):
 *   - cycles run all session, not only during a GO: the clock starts at the segment's start and its phase carries
 *     across 10m closes, so which bars are never seen alone drifts as in live;
 *   - a cycle lasts the measured median for its session (RTH 9:30-16:00 ET Mon-Fri: 75.5 s; otherwise 62.9 s); the
 *     next cycle starts when it ends and sees every bar closed by then (bars only: never a bar that closes later);
 *     if no new 1m bar has closed, it waits for the next 1m close (or a cron tick, which sees nothing new);
 *   - a check's time is the close of the newest bar its cycle sees (inputs = bars closed by then);
 *   - the harness also checks at every 10m close (Engine 3's candle; manager's Gate 1 rule). Live may see that bar
 *     only inside a later cycle: slightly optimistic, named (WIRING_TABLE T1).
 * Engine 8 fills later in the same cycle (step 4, after the snapshot) and fetches its own fresh 1m bars
 * (engine8Paper.js -> fetchMarketFill, nowMs = Date.now()): measured, the snapshot ends a median 94.6 s (Dec 21; Dec 18:
 * 110 s; p90 117 / 140 s) after the close of the newest bar the cycle could see. So live fills at the close of a LATER
 * 1m bar than Engine 6 saw: fillLagMs (the fill sees only bars closed by check + fillLagMs, never beyond).
 */
export const LIVE_CADENCE = Object.freeze({
  kind: "LIVE_MEASURED", bySession: true, cycleMsRth: 75500, cycleMsOvernight: 62900, cronMs: 3 * MIN, pollMs: 10000, fillLagMs: 95000,
  measured: Object.freeze({ fillLagMedianMs: 94600, fillLagP90Ms: 117300, rthMedianMs: 75500, rthP10Ms: 66900, rthP90Ms: 100000, overnightMedianMs: 62900, overnightP90Ms: 70300, gaps: 389,
    days: "2026-12-16, 12-17, 12-18, 12-21 (RTH) + 12-21 03:00-08:00Z (overnight)" }),
  source: "Render logs, frye-market-backend-1: gaps between '[run-all-engines] END build_es_strategy_snapshot' lines; fast-bar receipts ES_FAST_BAR_PIPELINE_DISPATCHED / _BUSY",
});
/** Other cadences, for comparison runs only (labelled in the run). */
export const CHECK_CADENCES = Object.freeze({
  LIVE_MEASURED: LIVE_CADENCE,
  EVERY_1M: Object.freeze({ kind: "EVERY_1M", fillLagMs: 0, source: "upper bound: every 1m close, filled at the bar Engine 6 saw (faster than live)" }),
  TEN_MINUTE_CLOSES_ONLY: Object.freeze({ kind: "TEN_MINUTE_CLOSES_ONLY", fillLagMs: 0, source: "the pre-Gate-1 harness (slower than live)" }),
});

// New York offset per UTC hour (cached; DST from the runtime's time-zone data).
const ET_OFFSET = new Map();
const ET_FMT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
function etLocalMs(ms) {
  const h = Math.floor(ms / 3600e3);
  let off = ET_OFFSET.get(h);
  if (off === undefined) {
    const p = Object.fromEntries(ET_FMT.formatToParts(new Date(h * 3600e3)).map((x) => [x.type, x.value]));
    off = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - h * 3600e3;
    ET_OFFSET.set(h, off);
  }
  return ms + off;
}
/** Regular trading hours: 9:30-16:00 New York time, Monday-Friday. */
export function isRthMs(ms) {
  const local = etLocalMs(ms), d = new Date(local), m = d.getUTCHours() * 60 + d.getUTCMinutes(), wd = d.getUTCDay();
  return wd >= 1 && wd <= 5 && m >= 570 && m < 960;
}
/** The cycle length the cadence gives for a cycle starting at ms. */
export function cycleMsAt(cadence, ms) {
  if (cadence?.bySession) return isRthMs(ms) ? Number(cadence.cycleMsRth) : Number(cadence.cycleMsOvernight);
  return Number(cadence?.cycleMs) > 0 ? Number(cadence.cycleMs) : MIN;
}

/**
 * Live's cycle clock (LIVE_MEASURED), anchored at anchorMs. checksIn(fromMs, untilMs) returns the check times t with
 * fromMs < t < untilMs (each a 1m close) and advances the clock through them; calls must move forward in time.
 */
export function makeEngine6CheckClock({ cadence = LIVE_CADENCE, anchorMs }) {
  const cronMs = Number(cadence?.cronMs) > 0 ? Number(cadence.cronMs) : 3 * MIN;
  let start = anchorMs, seen = Math.floor(anchorMs / MIN) * MIN;
  const peek = () => {
    let st = start;
    for (;;) {
      const s = st + cycleMsAt(cadence, st);          // the running cycle is over
      const newest = Math.floor(s / MIN) * MIN;       // newest 1m bar closed by then
      if (newest > seen) return { start: s, t: newest };
      const nextBar = seen + MIN, nextCron = Math.ceil(s / cronMs) * cronMs;
      if (nextCron < nextBar) { st = nextCron; continue; } // a cron cycle: no new bar, same inputs -> not a new check
      return { start: nextBar, t: nextBar };
    }
  };
  return {
    checksIn(fromMs, untilMs) {
      const out = [];
      for (let guard = 0; guard < 5e6; guard++) {
        const n = peek();
        if (n.t >= untilMs) break;
        start = n.start; seen = n.t;
        if (n.t > fromMs) out.push(n.t);
      }
      return out;
    },
  };
}

/**
 * Engine 6 check times strictly after the 10m close `fromMs` and before `untilMs` (the next 10m close), for a GO that
 * stays active. Each time is a 1m (or 5m) bar close: the check sees bars closed by then and nothing later.
 * Before oneMinuteFromMs there are no 1m bars: 5m closes only (label ENGINE6_CHECKED_AT_5M_CLOSES_NO_1M_DATA).
 * `clock` (from makeEngine6CheckClock) carries live's cycle phase across calls; without it the clock starts at fromMs.
 */
export function engine6CheckTimes({ fromMs, untilMs, cadence = LIVE_CADENCE, oneMinuteFromMs = -Infinity, clock = null }) {
  const kind = cadence?.kind ?? "LIVE_MEASURED";
  if (kind === "TEN_MINUTE_CLOSES_ONLY") return [];
  if (kind !== "LIVE_MEASURED" && kind !== "EVERY_1M") throw new Error(`unknown check cadence ${kind}`);
  const oneMin = typeof oneMinuteFromMs === "number" && !Number.isNaN(oneMinuteFromMs) ? oneMinuteFromMs : Infinity;
  const out = [];
  let t = fromMs;
  while (t + MIN < oneMin) { t += FIVE; if (t >= untilMs) return out; out.push(t); } // no 1m bars yet: 5m closes only
  if (kind === "EVERY_1M") { for (t += MIN; t < untilMs; t += MIN) out.push(t); return out; }
  return [...out, ...(clock ?? makeEngine6CheckClock({ cadence, anchorMs: fromMs })).checksIn(t, untilMs)];
}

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

/** May the AI's side trade? Only a call Engine 3's cage allows: record.allowedCalls, or the AI's exception call in cage.aiExceptionCalls. */
export function aiSideAllowed(ai, record) {
  const side = ai?.aiSide;
  if (Array.isArray(record?.allowedCalls) && record.allowedCalls.includes(side)) return true;
  const ex = ai?.aiException ?? ai?.aiCall ?? null;
  return Boolean(ex && Array.isArray(record?.cage?.aiExceptionCalls) && record.cage.aiExceptionCalls.includes(ex) && String(ex).startsWith(side));
}

/** Engine 4 replay output -> the engine4V8 record Engine 6 reads (fields copied, never decided here). */
export function engine4ForEngine6(step, { ids, visit, nowMs }) {
  const s = step?.nextState ?? {};
  const confirmed = step?.side === "BUYERS" || step?.side === "SELLERS";
  return {
    // schema: live Engine 4 v8 records carry it, and Engine 6 v2.4 (#972) refuses a record without it (Gate 0, Dec 21).
    ok: true, schema: ENGINE4_V8_RECORD_SCHEMA, health: { ok: true }, visitActive: Boolean(visit?.active), evaluatedAt: new Date(nowMs).toISOString(),
    side: step?.side ?? null, read: step?.read ?? null, state: step?.state ?? null,
    candidateId: ids.candidateId, zoneId: ids.zoneId, visitId: ids.visitId,
    visitStartedAt: visit?.startedAtMs ? new Date(visit.startedAtMs).toISOString() : null,
    confirmedAtBarCloseMs: confirmed ? s.confirmedAtBarCloseMs ?? null : null,
    bar1: confirmed ? s.bar1 ?? null : null, bar2: confirmed ? s.bar2 ?? null : null,
    lastConfirmedBySide: step?.lastConfirmedBySide ? Object.fromEntries(Object.entries(step.lastConfirmedBySide).map(([k, x]) => [k, x ? { ...x, candidateId: ids.candidateId, zoneId: ids.zoneId, visitId: ids.visitId } : null])) : null, // Engine 4 memory facts
  };
}

/**
 * Stop rule for a run (owner Dec 21: "pass the old number in as a backtest setting; use the shared rule for 11").
 *   SHARED_11PT      (default) live's own path: Engine 26B -> strategy1StopPrice (11 pts past the far edge, outward to 0.25).
 *   LEGACY_0P25_PCT  comparison only: the old distance, 0.25% of the far edge, passed to the SAME shared function as
 *                    pointsPastEdge (it rounds outward); Engine 26B's own evaluateStrategy1Geometry then builds the geometry
 *                    with that stop as its input. No stop rule is copied into the harness.
 */
export const STOP_RULES = Object.freeze({
  SHARED_11PT: Object.freeze({ kind: "SHARED_11PT", rule: STRATEGY1_STOP_RULE, source: "logic/strategy1/strategy1Stop.js via Engine 26B (live)" }),
  LEGACY_0P25_PCT: Object.freeze({ kind: "LEGACY_0P25_PCT", pctOfFarEdge: 0.0025, source: "comparison: 0.25% of the far edge as pointsPastEdge to strategy1StopPrice (pre Dec 21 rule)" }),
});
export function legacyStopPointsPastEdge(side, zone, pct = STOP_RULES.LEGACY_0P25_PCT.pctOfFarEdge) {
  const edge = side === "LONG" ? Math.min(zone.low, zone.high) : Math.max(zone.low, zone.high);
  return edge * pct;
}

/**
 * Engine 26B geometry + Engine 9 plan for a GO (live objects, built with the harness's ids). Gate 1: the target zone and
 * the stop come from live's own 26B entry point (buildEngine26BPipeline -> buildEngine26BTargetStopGeometry, the
 * day's owner zones as the approved inventory), as in buildStrategySnapshot.js; the trade's stop is the Engine 9
 * plan's officialStopPrice. `targetZone` / `stop` are accepted only for old callers and ignored by the 26B step.
 */
export function buildTradePlan({ side, zone, zones = [], ids, nowMs, stopRule = "SHARED_11PT" }) {
  if (!STOP_RULES[stopRule]) throw new Error(`stopRule must be one of ${Object.keys(STOP_RULES).join(", ")}`);
  const identity = { laneId: "minute", strategyId: STRATEGY, symbol: "ES", setupClass: "NEGOTIATED_ZONE_ROTATION",
    setupGrade: "ENGINE20_REPLAY", identitySetupKey: `${ids.zoneId}|${side}|${nowMs}`, candidateIdentityVersion: ENGINE20_CHAIN_VERSION,
    candidateId: ids.candidateId, zoneId: ids.zoneId };
  const snapshotTime = new Date(nowMs).toISOString();
  const entryZone = { low: zone.low, high: zone.high, midline: zone.midline, id: ids.zoneId, zoneId: ids.zoneId };
  const inventory = (Array.isArray(zones) ? zones : []).map((z) => ({ low: z.low, high: z.high, midline: z.midline ?? (z.low + z.high) / 2, id: z.id ?? null, zoneId: z.id ?? null }));
  const candidate = { ...identity, snapshotTime, direction: side, entryZone, approvedNegotiatedZoneInventory: inventory };
  const paper = { ...identity, allowed: true, paperAllowed: true, locked: true, direction: side, decision: "FAST_INTRADAY_PAPER_ALLOW" };
  let geometry = buildEngine26BPipeline({ symbol: "ES", strategyId: STRATEGY, permission: { paper },
    engine26LocationCandidate: candidate, engine26GeometryHandoff: { ...candidate } });
  let tsg = geometry?.targetStopGeometry ?? null;
  if (stopRule === "LEGACY_0P25_PCT" && geometry) {
    // the old distance through the shared function, then Engine 26B's own geometry step with that stop as its input
    const legacyStop = strategy1StopPrice(side, zone, { pointsPastEdge: legacyStopPointsPastEdge(side, zone) });
    tsg = { ...tsg, locationInvalidationBoundary: legacyStop, locationStopReference: legacyStop, stopRule: "LEGACY_0P25_PCT" };
    const c = { ...candidate, targetZone: tsg.targetZone ?? null, locationInvalidationBoundary: legacyStop, locationStopReference: legacyStop };
    const g = evaluateStrategy1Geometry({ symbol: "ES", strategyId: STRATEGY, permission: { paper }, engine26LocationCandidate: c, engine26GeometryHandoff: { ...c } });
    geometry = g ? { ...geometry, ...g, targetStopGeometry: tsg, stopRule: "LEGACY_0P25_PCT" } : null;
  }
  const planCandidate = { ...candidate, targetZone: tsg?.targetZone ?? null, locationInvalidationBoundary: tsg?.locationInvalidationBoundary ?? null };
  const plan = geometry ? buildEngine9PlanV2({ engine26LocationCandidate: planCandidate, engine26ProposedGeometry: geometry, engine6PaperPermission: paper, snapshotTime }) : null;
  return { geometry, plan, targetZone: tsg?.targetZone ?? null, stop: plan?.officialStopPrice ?? null };
}

function ticketFor({ side, goKey, stop, plan, filledKeys }) {
  return {
    idempotencyKey: goKey, strategyId: STRATEGY, direction: side, qty: 3, stop: { price: stop },
    threeBlockManagement: plan.threeBlockManagement, blocks: plan.threeBlockManagement.blocks,
    officialTargets: plan.officialTargets, engine9OfficialManagementPlan: plan, openingPlan: plan,
    openTrade: null, filledKeys,
  };
}

/**
 * The harness's Strategy 1 journal in the shape Engine 6 v2 reads from the live PAPER journal (listTrades):
 * one entry per trade the harness opened, closed or still open, with its direction and entry time.
 */
export function harnessJournal(trades = [], open = null) {
  return [...trades, ...(open?.row ? [open.row] : [])].map((r) => ({
    tradeId: r.tradeId, strategyId: STRATEGY, accountMode: "PAPER", direction: r.side,
    status: r === open?.row ? "OPEN" : "CLOSED", entry: { entryTime: r.entryTimeUtc },
  }));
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
 * @param e22At      (ms, contract) => hindsight line or null    (#997, prices on this contract)
 * @param todTableAt (ms) => Engine 4 time-of-day table built from sessions before that day
 * @param aiAt       (ms, zone) => { aiSide } | null              saved Engine 3 AI answers (never called here)
 * @param tradeRule  CODE (live: the code GO trades) | AI (the AI's side) | BOTH (code GO when the AI agrees)
 */
export function runStrategy1Chain({ segments = [], zonesAt, e22At, todTableAt, aiAt = () => null, tradeRule = "CODE",
  switches = BACKTEST_SWITCHES, policy = readPolicy({}), isExpectedGap = () => false, eventDayAt = () => null, eventWindowAt = null,
  checkCadence = LIVE_CADENCE, stopRule = "SHARED_11PT" } = {}) {
  if (!STOP_RULES[stopRule]) throw new Error(`stopRule must be one of ${Object.keys(STOP_RULES).join(", ")}`);
  // Owner Dec 10 rule (Gate 1, Engine 6 manager answer 13): a time window around the release. The older whole-day
  // eventDayAt is still accepted for old callers and acts as a window covering the whole session.
  if (!eventWindowAt) eventWindowAt = (ms) => eventDayAt(ms);
  const cadenceKind = checkCadence?.kind ?? "LIVE_MEASURED";
  const fillLagMs = Number(checkCadence?.fillLagMs) > 0 ? Number(checkCadence.fillLagMs) : 0;
  const sec = (ms) => `${Math.round(Number(ms) / 100) / 10}S`;
  const cadenceLabel = cadenceKind === "LIVE_MEASURED" ? (checkCadence.bySession
      ? `ENGINE6_CHECKED_LIVE_MEASURED_RTH_${sec(checkCadence.cycleMsRth)}_OVERNIGHT_${sec(checkCadence.cycleMsOvernight)}`
      : `ENGINE6_CHECKED_LIVE_MEASURED_CYCLE_${sec(checkCadence.cycleMs)}`)
    : cadenceKind === "EVERY_1M" ? "ENGINE6_CHECKED_EVERY_1M_WHILE_GO" : "ENGINE6_CHECKED_AT_10M_CLOSES_ONLY";
  if (!TRADE_RULES.includes(tradeRule)) throw new Error(`tradeRule must be one of ${TRADE_RULES.join(", ")}`);
  const env6 = { ENGINE6_GO_LIMIT_BACKUP_ENABLED: switches.ENGINE6_GO_LIMIT_BACKUP_ENABLED, ENGINE8_KILL_SWITCH: switches.ENGINE8_KILL_SWITCH };
  const built = { blockers: [], countGate: { status: "OK" }, strategy1Phase4Contract: { invalidation: { candidateInvalidated: false, locationInvalidated: false } } };
  const visits = [], trades = [], counters = { cycles: 0, aiMissing: 0 };
  const filledKeys = new Set();
  let open = null; // { trade, state, mgmt, barMs, row }

  const finish = (row, status, extra = {}) => Object.assign(row, { status, ...extra });

  // Engine 9 + the journal: process management bars up to nowMs; book exits as Engine 10 would.
  const manage = (nowMs) => {
    if (!open) return;
    const { trade, mgmt, barMs } = open;
    const entryMs = Date.parse(trade.entry.time);
    const lo = Math.max(0, lastClosedIndex(mgmt, entryMs, barMs, tSec) - 2);
    const hi = lastClosedIndex(mgmt, nowMs, barMs, tSec);
    if (hi < 0) return;
    const bars = mgmt.slice(lo, hi + 1);
    for (let guard = 0; guard < 10; guard++) {
      const step = advanceManagement({ state: open.state, trade, feed: { bars, contractOk: true }, nowMs, policy, isExpectedGap, barMs });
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
    open = null;
  };

  for (const seg of segments) {
    const { contract, bars10m, bars5m } = seg;
    let e3State = null, visit = null, e4Prior = null, e4LastMs = null, e4Last = null, visitRow = null;
    // live's cycle clock runs all session: one per segment, anchored at its start (deterministic), phase carried
    const clock = cadenceKind === "LIVE_MEASURED" ? makeEngine6CheckClock({ cadence: checkCadence, anchorMs: seg.fromMs }) : null;
    const endVisit = (endMs) => { if (visitRow) { visitRow.endUtc = new Date(endMs).toISOString(); visits.push(visitRow); } visit = null; visitRow = null; e4Prior = null; e4LastMs = null; e4Last = null; };

    for (let i = 0; i < bars10m.length; i++) {
      const now = bars10m[i].closeTimeMs;
      if (now < seg.fromMs || now > seg.toMs) continue;
      counters.cycles++;
      manage(now);

      const zv = zonesAt(now);
      const zones = (zv?.zones ?? []).map((z) => ({ low: z.low, high: z.high, id: `Z${z.low}-${z.high}` }));
      const { record, nextState } = replayEngine3V8Step({ state: e3State, bars10m: bars10m.slice(Math.max(0, i - 399), i + 1), zones,
        engine22Line: e22At(now, contract), engine29Row: null, contract, nowMs: now });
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
      const advanceE4 = (toMs) => {
        for (let t = e4LastMs + FIVE; t <= toMs; t += FIVE) {
          const j = lastClosedIndex(bars5m, t, FIVE, t10);
          const step = engine4V8ReplayStep({ prior: e4Prior, visit: { active: true, visitId: ids.visitId, startedAtMs: visit.startedAtMs },
            zone: { low: z.low, high: z.high, midline: z.midline }, bars5m: bars5m.slice(Math.max(0, j - 299), j + 1), todTable: todTableAt(t), nowMs: t });
          e4Prior = step.nextState; e4 = step; e4Last = step; e4LastMs = t;
          if (step?.side && visitRow.engine4Sides.at(-1) !== step.side) visitRow.engine4Sides.push(step.side);
        }
        if (!e4) e4 = e4Last; // between 5m closes Engine 4's last read still stands (live publishes it every cycle)
      };
      advanceE4(now);
      const go = record.go?.active ? record.go : null;
      const ai = aiAt(now, z);
      if (go && !visitRow.engine3Gos.some((g) => g.key === go.key)) visitRow.engine3Gos.push({ key: go.key, side: go.side, atUtc: new Date(go.startMs).toISOString(), aiAtGo: ai?.aiSide ?? "NONE" });
      if (!ai && record.healthy === true && Array.isArray(record.allowedCalls) && record.allowedCalls.length > 1) counters.aiMissing++;
      if (ai?.aiSide) visitRow.aiSides.push({ atUtc: new Date(now).toISOString(), side: ai.aiSide });

      // ---- which call trades (tradeRule) ----
      let callGo = null, aiRefused = null;
      if (tradeRule === "CODE") callGo = go;
      else if (tradeRule === "BOTH") callGo = go && ai?.aiSide === go.side ? go : null;
      else if ((ai?.aiSide === "LONG" || ai?.aiSide === "SHORT") && !aiSideAllowed(ai, record)) {
        // the AI may only choose from Engine 3's cage (record.allowedCalls, or one of cage.aiExceptionCalls)
        aiRefused = `AI_SIDE_${ai.aiSide}_NOT_IN_ALLOWED_CALLS`;
        counters.aiNotAllowed = (counters.aiNotAllowed ?? 0) + 1;
        visit.aiGo = null;
      } else if (ai?.aiSide === "LONG" || ai?.aiSide === "SHORT") {
        // AI run — RESEARCH ONLY, NOT LIVE: live has no AI trade path (Engine 3 v8's record.ai.slot is EMPTY; the AI
        // caller, routes/engine3V8Ai.js, is display-only). The AI's side at this 10m moment acts as the GO for this cycle
        // only (AI_GO_THIS_CYCLE), shaped the way a real Engine 3 GO is so Engine 6's receipt checks it like one
        // (engine6V2.js engine3Receipt: key = zoneId|side|startMs, call = GO side). Engine 3's other checks
        // (healthy, the Engine 22 count lock, completed 10m evidence) stay the code's own record.
        // The AI GO starts at the first cycle of this visit where the AI said this side and keeps that start (and key)
        // while the AI keeps the side, so one AI GO is one GO: filledKeys and GO_ALREADY_TRADED hold as for a code GO.
        if (visit.aiGo?.side !== ai.aiSide) visit.aiGo = { side: ai.aiSide, startMs: now };
        const st = visit.aiGo.startMs;
        callGo = { active: true, side: ai.aiSide, key: `${ids.zoneId}|${ai.aiSide}|${st}`, startMs: st, stopShown: strategy1Stop(ai.aiSide, z), how: "AI_GO_RESEARCH_ONLY_NOT_LIVE" };
      } else if (tradeRule === "AI") visit.aiGo = null; // the AI dropped its side: a later side is a new AI GO

      // ---- Engines 6 -> 26B/9 -> 7/8 at one check time t (live re-checks every ~1 min while a GO is active) ----
      const tryEnter = (t) => {
        const say = (engine, reasons) => { visitRow.saidNo = { engine, reasons: [].concat(reasons).filter(Boolean).slice(0, 6), atUtc: new Date(t).toISOString() }; };
        if (open) { say("ONE_TRADE_AT_A_TIME", [callGo ? "GO_WHILE_A_TRADE_WAS_OPEN" : "A_TRADE_WAS_OPEN"]); return false; }
        // the window is checked at the check and at the fill (Engine 8 fills fillLagMs later in the cycle)
        const ev = eventWindowAt(t) ?? (fillLagMs > 0 ? eventWindowAt(t + fillLagMs) : null);
        if (callGo && ev) { say("EVENT_WINDOW", [`NO_NEW_TRADE_${ev.event}_WINDOW`, ev.sessionDate]); return false; }
        if (!callGo) { say(tradeRule === "CODE" ? "E3" : tradeRule === "AI" ? "E3_AI" : "E3+AI", [aiRefused, `call ${record.call ?? "WAIT"}`, ...(record.reasons ?? [])].filter(Boolean).map(String)); return false; }
        if (filledKeys.has(callGo.key)) { say("E8", ["GO_ALREADY_FILLED_ONCE"]); return false; }

        // Engine 3's record as live publishes it at this cycle: rebuilt every cycle from the same completed 10m bars,
        // so only its time stamp moves (Engine 6 manager, Gate 1 answer 12).
        const v8t = { ...v8, asOfMs: t };
        const e3For6 = tradeRule === "AI" ? { ...v8t, call: callGo.side, go: callGo, entryOk: true, entryArea: entryArea(callGo.side, z) } : v8t;
        const mgmtIs1m = Number.isFinite(seg.oneMinuteFromMs) && t >= seg.oneMinuteFromMs;
        const mgmt = mgmtIs1m ? seg.mgmtBars1m : seg.mgmtBars5m, barMs = mgmtIs1m ? MIN : FIVE;
        const li = lastClosedIndex(mgmt, t, barMs, tSec);
        const livePrice = li >= 0 && t - (tSec(mgmt[li]) + barMs) <= barMs ? mgmt[li].close : null;
        // Engine 26's candidate is active only while price is inside the visit's zone + buffer (Engine 6 manager, Gate 1
        // answer 9); the harness's visit rule is Engine 3 v8 replay's pickZone, applied to this check's price.
        const priceAtZone = livePrice !== null && pickZone({ zones: [z], last: { close: livePrice, high: livePrice, low: livePrice }, priorZone: null }).atZone === true;
        const activeNow = visit?.active === true && priceAtZone;
        if (!activeNow) counters.candidateInactiveChecks = (counters.candidateInactiveChecks ?? 0) + 1;
        const e4For6 = engine4ForEngine6(e4, { ids, visit: { ...visit, active: activeNow }, nowMs: t });
        const candidate = { candidateId: ids.candidateId, zoneId: ids.zoneId, active: activeNow };
        // Gate 0 (Dec 21): the inputs live gives Engine 6 (buildStrategySnapshot.js, Engine 6 v2 block): the PAPER
        // journal (here: every trade the harness opened), the open trade's direction, and the two live switches.
        const d6 = decideEngine6V2({ engine3V8: e3For6, engine4V8: e4For6, engine29Feed: null, candidate, livePrice, store: null,
          strategyTrades: harnessJournal(trades, open), openTradeDirection: open?.trade?.direction ?? null, killSwitch: false, nowMs: t,
          activeMoveVeto: switches.ENGINE6_ACTIVE_MOVE_VETO_ENABLED === "1", e4Memory: switches.ENGINE6_E4_MEMORY_ENABLED === "1" });
        counters.engine6Checks = (counters.engine6Checks ?? 0) + 1;
        if (d6.action === "LIMIT_ALLOW") { say("E6", ["LIMIT_NOT_MODELLED_MARKET_ONLY", `price ${livePrice} past entry area`]); return false; }
        if (d6.action !== "MARKET_ALLOW") {
          if ((d6.reasons ?? []).some((r) => String(r).startsWith("PRICE_PAST_ENTRY_AREA"))) counters.stoodDownPastEntryArea = (counters.stoodDownPastEntryArea ?? 0) + 1;
          say("E6", d6.reasons); return false;
        }
        // Gate 0: live (engine3V7LiveGate.js) also passes this cycle's Engine 3 v8 record; the clock is the replay clock.
        const perm = engine6V2Permission({ env: env6, built, record: d6, engine26LocationCandidate: candidate, engine3V8: e3For6, nowMs: t });
        if (perm.engine6V2?.approved !== true) { say("E6", perm.blockers); return false; }

        // ---- Engine 26B + Engine 9 plan (live's 26B entry point picks the target zone and the stop) ----
        const { geometry, plan, targetZone: target, stop } = buildTradePlan({ side: callGo.side, zone: z, zones, ids, nowMs: t, stopRule });
        if (!target) { say("E26B", [geometry?.targetStopGeometry?.status ?? "NO_NEXT_ZONE_IN_DIRECTION"]); return false; }
        if (!geometry?.geometryReady) { say("E26B", [geometry?.status ?? "NO_GEOMETRY"]); return false; }
        if (!plan?.managementReady) { say("E9", [plan?.planStatus, ...(plan?.blockers ?? [])]); return false; }

        // ---- Engine 8 fill (Engine 7 sizes inside it), later in the same cycle (fillLagMs; live fetches fresh bars) ----
        const fillAt = t + fillLagMs;
        const lf = lastClosedIndex(mgmt, fillAt, barMs, tSec);
        const fill = replayPaperFill({ ticket: ticketFor({ side: callGo.side, goKey: callGo.key, stop, plan, filledKeys }),
          bars1m: mgmt.slice(Math.max(0, lf - 30), lf + 1), asOf: fillAt, contract, barMinutes: barMs / MIN, switches: { STRATEGY1_RISK40_SIZING_ENABLED: switches.STRATEGY1_RISK40_SIZING_ENABLED } });
        if (!fill.filled) { say("E8", fill.reasons); return false; }
        filledKeys.add(callGo.key);
        const openingPlan = { ...fill.ticket.engine9OfficialManagementPlan, threeBlockManagement: fill.ticket.threeBlockManagement };
        const tradeId = `E20T-${trades.length + 1}-${t}`;
        const trade = { tradeId, direction: callGo.side, status: "OPEN", entry: fill.entry, qty: { remainingQty: fill.contracts }, openingPlan, events: [] };
        const row = {
          tradeId, tradeRule, contract, side: callGo.side, goKey: callGo.key, goHow: callGo.how ?? null, visitId: ids.visitId,
          zone: { low: z.low, high: z.high, midline: z.midline }, targetZone: { low: target.low, high: target.high },
          entryTimeUtc: fill.time, entryPrice: fill.price, stop, stopRule, stopEngine3Shown: callGo.stopShown ?? strategy1Stop(callGo.side, z), contracts: fill.contracts, riskPoints: fill.engine7ActualSizing.riskPoints,
          p1: geometry.target1Price, p2: geometry.target2Price, p1Rule: geometry.target1Rule ?? null,
          engine4Side: e4?.side ?? null, engine4Source: d6.engine4Source ?? null, engine22: record.facts?.engine22?.submicro?.wave ?? null, aiSide: ai?.aiSide ?? null,
          aiAtCodeGo: visitRow.engine3Gos.find((g) => g.key === callGo.key)?.aiAtGo ?? null,
          checkedAtUtc: new Date(t).toISOString(), minutesAfter10mClose: Math.round((t - now) / MIN),
          mgmtBars: barMs === MIN ? "1m" : "5m", checkCadence: barMs === MIN ? cadenceKind : "5M_CLOSES_NO_1M_DATA",
          approximations: [...fill.approximations, barMs === MIN ? cadenceLabel : "ENGINE6_CHECKED_AT_5M_CLOSES_NO_1M_DATA",
            fillLagMs > 0 ? `ENGINE8_FILLS_${Math.round(fillLagMs / 1000)}S_AFTER_THE_BAR_ENGINE6_SAW` : "ENGINE8_FILLS_AT_THE_BAR_ENGINE6_SAW", ...(barMs === FIVE ? ["5M_MANAGEMENT"] : [])],
          reasons: { engine6: d6.reasons, engine8: fill.reasons }, exits: [], flags: [],
        };
        visitRow.traded = true; visitRow.tradeId = tradeId; visitRow.saidNo = null;
        open = { trade, state: null, mgmt, barMs, row };
        return true;
      };

      // The 10m close itself, then live's measured pace (checkCadence; 5m closes before the 1m data starts) until the
      // next 10m close, while a GO is active. Engine 3's record only changes at 10m closes; Engine 4 at 5m closes. An open
      // trade is managed at each check (live: Engine 9 is step 0 of every cycle); once it closes, the GO can still enter.
      if (tryEnter(now) || !callGo) continue;
      const nextClose = bars10m[i + 1]?.closeTimeMs ?? now + TEN;
      for (const t of engine6CheckTimes({ fromMs: now, untilMs: Math.min(nextClose, seg.toMs + 1), cadence: checkCadence, clock,
        oneMinuteFromMs: Number.isFinite(seg.oneMinuteFromMs) ? seg.oneMinuteFromMs : Infinity })) {
        manage(t);
        if (open) continue;
        advanceE4(t);
        if (tryEnter(t)) break;
      }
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
  return { version: ENGINE20_CHAIN_VERSION, tradeRule, switches, checkCadence, stopRule: STOP_RULES[stopRule], visits, trades, counters };
}

/** UTC ms of a wall-clock time in New York (DST handled by the runtime's time-zone data). */
export function nyTimeMs(dateYmd, hh, mm = 0) {
  const guess = Date.parse(`${dateYmd}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const asNy = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  return guess + (guess - asNy);
}

/**
 * Owner's Dec 10 rule as a time window (Engine 6 manager, Gate 1 answer 13). No NEW trades:
 *   CPI  (8:30 AM ET release): from 1 h before the release until 9:30 AM ET the same day;
 *   FOMC (2:00 PM ET decision): from 1 h before the decision until 9:30 AM ET the next weekday.
 * days: [{ date: "YYYY-MM-DD" (the release's calendar date), event: "CPI"|"FOMC" }] (sessionDate accepted as the date).
 * Open trades are NOT closed here (that is Engine 8's part of the rule, not built yet); the run labels it.
 */
export function eventWindowLookup(days = []) {
  const nextWeekday = (ymd) => { let t = Date.parse(`${ymd}T12:00:00Z`) + 86400e3; while ([0, 6].includes(new Date(t).getUTCDay())) t += 86400e3; return new Date(t).toISOString().slice(0, 10); };
  const wins = days.map((d) => {
    const date = d.date ?? d.sessionDate; const ev = String(d.event).toUpperCase();
    const release = ev === "FOMC" ? nyTimeMs(date, 14, 0) : nyTimeMs(date, 8, 30);
    const endMs = ev === "FOMC" ? nyTimeMs(nextWeekday(date), 9, 30) : nyTimeMs(date, 9, 30);
    return { event: ev, sessionDate: date, fromMs: release - 3600e3, toMs: endMs };
  });
  return (ms) => wins.find((w) => ms >= w.fromMs && ms < w.toMs) ?? null;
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
