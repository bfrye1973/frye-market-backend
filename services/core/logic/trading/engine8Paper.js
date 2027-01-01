import fs from "fs";
import path from "path";
import crypto from "crypto";
import { readPaperStore, writePaperStore, withPaperInstructionLock } from "./engine8PaperDurableStore.js";
import { fileURLToPath } from "url";
import { fetchMarketFill, recheckFreshness } from "./engine8MarketPrice.js";
import { mirrorPaperEntry, isAutomaticCanonicalTicket } from "./ironbeam/ironbeamMirror.js";
import { toStrategy1SingleContractP1Plan } from "../engine9/v1/buildOfficialManagementPlan.js";
import { sizeStrategy1ActualEntry } from "../engine7/v3/strategy1ActualEntry.js";
import { RISK40_MAX_POINTS } from "../engine7/v3/sizingRules.js";
import { stopFromFill } from "../strategy1/strategy1Stop.js";
import { goLimitEnabled } from "../engine28GoLimit/goLimitConfig.js";
import {
  createTradeJournalEntryFromEngine8Fill,
  applyEngine8ExecutionToJournal,
} from "../journal/tradeJournalStore.js";


// Test-only dependency injection. Disabled outside isolated NODE_ENV=test.
let testJournalHooks = null;
export function setPaperJournalHooksForTests(hooks) {
  if (process.env.NODE_ENV !== "test") throw new Error("TEST_HOOKS_FORBIDDEN");
  testJournalHooks = hooks;
}
function journalCreate(delivery) {
  return (process.env.NODE_ENV === "test" && testJournalHooks?.create
    ? testJournalHooks.create : createTradeJournalEntryFromEngine8Fill)(delivery);
}
function journalApply(delivery) {
  return (process.env.NODE_ENV === "test" && testJournalHooks?.apply
    ? testJournalHooks.apply : applyEngine8ExecutionToJournal)(delivery);
}
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// core/data
const DATA_DIR = path.resolve(__dirname, "../../data");
const LEDGER_FILE = "paper-idempotency-ledger.json";
const ORDERS_FILE = "paper-orders.json";
const EXEC_FILE = "paper-executions.json";

// ---- Config (env-based, safe defaults) ----
function cfg() {
  const allowlist = (process.env.ENGINE8_ALLOWLIST || "SPY,QQQ,ES")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  return {
    paperOnly: process.env.ENGINE8_PAPER_ONLY === "1",
    killSwitch: process.env.ENGINE8_KILL_SWITCH === "1",
    allowExitsOnStandDown: process.env.ENGINE8_ALLOW_EXITS_ON_STANDDOWN === "1",
    allowlist,
  };
}

function readJson(file, fallback) {
  return readPaperStore(file, fallback);
}

function writeJson(file, data) {
  writePaperStore(file, data);
}

function nowIso() {
  return new Date().toISOString();
}

function makePaperOrderId() {
  return `PAPER-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
}

function normalizeSymbol(sym) {
  return String(sym || "").trim().toUpperCase();
}

function toNumberOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function clampQty(qty) {
  const n = Number(qty);
  // Never silently round a manual quantity into a different instruction.
  if (!Number.isSafeInteger(n) || n <= 0) return 0;
  return n;
}

function normalizeAssetType(ticket) {
  return String(ticket?.assetType || "EQUITY").trim().toUpperCase();
}

function normalizeIntent(ticket) {
  return String(ticket?.intent || "").trim().toUpperCase() || null;
}

function normalizeDirection(ticket) {
  return (
    String(
      ticket?.direction ||
        ticket?.signalEvent?.direction ||
        ticket?.engine5?.bias ||
        ""
    )
      .trim()
      .toUpperCase() || null
  );
}

function isExitSide(side) {
  const s = String(side || "").toUpperCase();
  return (
    s.includes("SELL_TO_CLOSE") ||
    s.includes("BUY_TO_CLOSE") ||
    s.includes("CLOSE") ||
    s.includes("EXIT") ||
    s.includes("REDUCE")
  );
}

function inferRightFromDirection(direction) {
  if (direction === "LONG") return "CALL";
  if (direction === "SHORT") return "PUT";
  return null;
}

function normalizeOptionPrice(option = {}) {
  return (
    toNumberOrNull(option?.midPrice) ??
    toNumberOrNull(option?.avgPrice) ??
    toNumberOrNull(option?.premium) ??
    null
  );
}

function inferAtmStrike(ticket) {
  const price =
    toNumberOrNull(ticket?.signalEvent?.signalPrice) ??
    toNumberOrNull(ticket?.entry?.price) ??
    toNumberOrNull(ticket?.entry?.intendedMidpoint) ??
    toNumberOrNull(ticket?.engine5?.targets?.entryTarget);

  if (price == null) return null;
  return Math.round(price);
}

/**
 * Automatic options-entry path for Engine 15 / signal automation:
 * - intent = ENTRY
 * - assetType = OPTION
 * - direction = LONG | SHORT
 *
 * Force:
 * - side = BUY_TO_OPEN
 * - action = NEW_ENTRY
 * - LONG => CALL
 * - SHORT => PUT
 * - 0DTE (today)
 * - ATM strike
 * - premium comes from option.midPrice / option.avgPrice / option.premium
 */
function normalizeAutomationOptionContract(ticket) {
  const assetType = normalizeAssetType(ticket);
  const intent = normalizeIntent(ticket);
  const direction = normalizeDirection(ticket);

  if (
    !(
      assetType === "OPTION" &&
      intent === "ENTRY" &&
      (direction === "LONG" || direction === "SHORT")
    )
  ) {
    return null;
  }

  const normalizedPremium = normalizeOptionPrice(ticket?.option || {});

  return {
    right: inferRightFromDirection(direction),
    expiration:
      String(ticket?.option?.expiration || "").trim() ||
      nowIso().slice(0, 10), // 0DTE = today
    strike: toNumberOrNull(ticket?.option?.strike) ?? inferAtmStrike(ticket),
    contractSymbol:
      String(ticket?.option?.contractSymbol || "").trim() || null,
    midPrice: normalizedPremium,
  };
}

function normalizeOption(ticket) {
  const assetType = normalizeAssetType(ticket);
  if (assetType !== "OPTION") return null;

  const autoOption = normalizeAutomationOptionContract(ticket);
  if (autoOption) return autoOption;

  const normalizedPremium = normalizeOptionPrice(ticket?.option || {});

  return {
    right: String(ticket?.option?.right || "").trim().toUpperCase() || null,
    expiration: String(ticket?.option?.expiration || "").trim() || null,
    strike: toNumberOrNull(ticket?.option?.strike),
    contractSymbol:
      String(ticket?.option?.contractSymbol || "").trim() || null,
    midPrice: normalizedPremium,
  };
}

function normalizeSide(ticket) {
  const explicit = String(ticket?.side || "").trim().toUpperCase();
  if (explicit) return explicit;

  const assetType = normalizeAssetType(ticket);
  const intent = normalizeIntent(ticket);
  const direction = normalizeDirection(ticket);

  if (
    assetType === "OPTION" &&
    intent === "ENTRY" &&
    (direction === "LONG" || direction === "SHORT")
  ) {
    return "BUY_TO_OPEN";
  }

  if (
    assetType === "FUTURES" &&
    intent === "ENTRY" &&
    (direction === "LONG" || direction === "SHORT")
  ) {
    return direction === "LONG" ? "BUY" : "SELL";
  }

  return "";
}
function normalizeAction(ticket, side) {
  const explicit = String(ticket?.action || "").trim().toUpperCase();
  if (explicit) return explicit;

  const assetType = normalizeAssetType(ticket);
  const intent = normalizeIntent(ticket);
  const direction = normalizeDirection(ticket);

  if (
    assetType === "OPTION" &&
    intent === "ENTRY" &&
    (direction === "LONG" || direction === "SHORT")
  ) {
    return "NEW_ENTRY";
  }

  if (
    assetType === "FUTURES" &&
    intent === "ENTRY" &&
    (direction === "LONG" || direction === "SHORT")
  ) {
    return "NEW_ENTRY";
  }

  return isExitSide(side) ? "EXIT" : "NEW_ENTRY";
}
function normalizeQty(ticket) {
  const assetType = normalizeAssetType(ticket);
  const intent = normalizeIntent(ticket);
  const direction = normalizeDirection(ticket);

  if (
    assetType === "OPTION" &&
    intent === "ENTRY" &&
    (direction === "LONG" || direction === "SHORT")
  ) {
    return clampQty(ticket?.contracts ?? ticket?.qty ?? 3);
  }

  if (
    assetType === "FUTURES" &&
    intent === "ENTRY" &&
    (direction === "LONG" || direction === "SHORT")
  ) {
    return clampQty(ticket?.contracts ?? ticket?.qty);
  }

  return clampQty(ticket?.qty);
}
// -------------------- Strategy 1: apply Engine 7's ACTUAL size --------------------
// One place where an Engine 7 ACTUAL result is applied to the ticket Engine 8 will fill:
//  - quantity = Engine 7's count (1 or 3; a planned 1 can go back to 3);
//  - 1 contract -> every plan copy on the ticket becomes Engine 9's P1-only plan
//    (toStrategy1SingleContractP1Plan), and order targets T2/T3 carry 0 contracts;
//  - the ticket's risk basis (read by the journal) = Engine 7's ACTUAL numbers, never planned risk rescaled;
//  - the planned Engine 7 preview copies (engine7, engine7PositionSizing) stay as they were: PLANNED.
// Fails closed: a size change with no Engine 9 plan, or a plan that doesn't hold exactly Engine 7's count,
// is never filled. Pure: returns a new ticket.
// Every management copy on the ticket must hold exactly Engine 7's count, one contract per block.
// Only copies that exist are checked; target lists are checked only where they carry contract counts.
// Counts only, never labels or prices, so a normal Engine 9 plan always passes.
function planCopiesDisagree(ticket, contracts) {
  const blockCopies = [
    ["threeBlockManagement", ticket?.threeBlockManagement?.blocks],
    ["blocks", ticket?.blocks],
    ["engine9OfficialManagementPlan", ticket?.engine9OfficialManagementPlan?.threeBlockManagement?.blocks],
    ["openingPlan", ticket?.openingPlan?.threeBlockManagement?.blocks],
    ["sourceSignal.engine9OfficialManagementPlan", ticket?.sourceSignal?.engine9OfficialManagementPlan?.threeBlockManagement?.blocks],
  ];
  const problems = [];
  for (const [name, blocks] of blockCopies) {
    if (!Array.isArray(blocks) || blocks.length === 0) continue;
    const counts = blocks.map((b) => Number(b?.contracts));
    const total = counts.reduce((n, c) => n + (Number.isFinite(c) ? c : 0), 0);
    if (total !== contracts || blocks.length !== contracts || counts.some((c) => c !== 1)) {
      problems.push(`${name}:${blocks.length}_BLOCKS_${total}_CONTRACTS`);
    }
  }
  const targetCopies = [
    ["targets", ticket?.targets],
    ["officialTargets", ticket?.officialTargets],
    ["engine9OfficialManagementPlan.officialTargets", ticket?.engine9OfficialManagementPlan?.officialTargets],
  ];
  for (const [name, targets] of targetCopies) {
    if (!Array.isArray(targets) || targets.length === 0) continue;
    if (!targets.every((t) => Number.isFinite(Number(t?.contracts)))) continue;
    const total = targets.reduce((n, t) => n + Number(t.contracts), 0);
    if (total !== contracts) problems.push(`${name}:${total}_CONTRACTS`);
  }
  return problems;
}

export function withEngine7ActualSize(ticket, actual, risk40AtEntry = null) {
  const contracts = actual.contracts;
  const hasPlan = Array.isArray(ticket?.threeBlockManagement?.blocks) && ticket.threeBlockManagement.blocks.length > 0;
  // RISK40 entries are always managed by Engine 9's plan (ChatGPT review #987, finding 1): no plan, no fill.
  if (!hasPlan) {
    return {
      ok: false,
      reason: actual.singleContractP1Only ? "RISK40_SINGLE_CONTRACT_NEEDS_ENGINE9_PLAN" : "RISK40_NEEDS_ENGINE9_PLAN",
      message: "40-point rule: the ticket has no Engine 9 management plan for Engine 7's size; no fill was booked.",
    };
  }

  let next = structuredClone(ticket);
  if (actual.singleContractP1Only) {
    const p1Only = (plan) => (plan && typeof plan === "object" ? toStrategy1SingleContractP1Plan(plan) : plan);
    next = p1Only(next); // the ticket's own threeBlockManagement / officialTargets
    next.engine9OfficialManagementPlan = p1Only(next.engine9OfficialManagementPlan);
    next.openingPlan = p1Only(next.openingPlan);
    if (next.sourceSignal?.engine9OfficialManagementPlan) {
      next.sourceSignal = { ...next.sourceSignal, engine9OfficialManagementPlan: p1Only(next.sourceSignal.engine9OfficialManagementPlan) };
    }
    if (Array.isArray(next.threeBlockManagement?.blocks)) next.blocks = structuredClone(next.threeBlockManagement.blocks);
    if (Array.isArray(next.targets)) {
      next.targets = next.targets.map((t) => ({ ...t, contracts: String(t?.targetId ?? t?.id ?? "") === "T1" ? 1 : 0 }));
    }
    for (const key of ["engine9OfficialManagementPlan", "openingPlan"]) if (next[key] === undefined) delete next[key];
  }

  const problems = planCopiesDisagree(next, contracts);
  if (problems.length > 0) {
    const planned = next.threeBlockManagement.blocks.reduce((n, b) => n + Math.max(0, Math.floor(Number(b?.contracts) || 0)), 0);
    return {
      ok: false,
      reason: "REJECTED_SIZE_PLAN_MISMATCH",
      message: `40-point rule: Engine 7 sized ${contracts} contract(s) but the plan on the ticket does not match (${problems.join(", ")}); no fill was booked.`,
      details: { plannedContracts: planned, planProblems: problems },
    };
  }

  next.qty = contracts;
  if (next.contracts !== undefined) next.contracts = contracts;
  if (next.requestedQuantity !== undefined) next.requestedQuantity = contracts;

  next.engine7ActualSizing = actual;
  next.engine7FinalContracts = contracts;
  next.rawRiskPerContract = actual.rawRiskPerContract;
  next.estimatedSlippageRiskPerContract = actual.slippageRiskPerContract;
  next.effectiveRiskPerContract = actual.estimatedRiskPerContract;
  next.estimatedTotalRiskDollars = actual.totalRiskEstimated;
  next.frozenOpeningRiskDollars = actual.totalRiskEstimated;
  if (risk40AtEntry) next.risk40AtEntry = risk40AtEntry;
  return { ok: true, ticket: next };
}

// -------------------- Public API --------------------

export async function getTradingStatus() {
  const c = cfg();
  return {
    ok: true,
    engine: "engine8-paper",
    paperOnly: c.paperOnly,
    killSwitch: c.killSwitch,
    allowExitsOnStandDown: c.allowExitsOnStandDown,
    allowlist: c.allowlist,
    ts: nowIso(),
  };
}

export async function getRiskStatus() {
  const c = cfg();
  return {
    ok: true,
    killSwitch: c.killSwitch,
    paperOnly: c.paperOnly,
    allowExitsOnStandDown: c.allowExitsOnStandDown,
    allowlist: c.allowlist,
    ts: nowIso(),
  };
}

export async function listPaperOrders() {
  const orders = readJson(ORDERS_FILE, []);
  return { ok: true, orders };
}

export async function listPaperExecutions() {
  const executions = readJson(EXEC_FILE, []);
  return { ok: true, executions };
}

export async function cancelPaperOrder(body) {
  const orderId = String(body?.orderId || "").trim();
  if (!orderId) return {ok:false,rejected:true,reason:"MISSING_ORDER_ID"};
  // Cancellation modifies the shared PAPER orders file and must not overwrite
  // a concurrently appended fill/order from another process.
  return withPaperInstructionLock("__ENGINE8_PAPER_GLOBAL_WRITE__", () =>
    cancelPaperOrderLocked(body));
}

async function cancelPaperOrderLocked(body) {
  const orderId = String(body?.orderId || "").trim();
  if (!orderId) {
    return { ok: false, rejected: true, reason: "MISSING_ORDER_ID" };
  }

  const orders = readJson(ORDERS_FILE, []);
  const idx = orders.findIndex((o) => o.orderId === orderId);

  if (idx === -1) {
    return { ok: false, rejected: true, reason: "ORDER_NOT_FOUND", orderId };
  }

  if (orders[idx].status === "filled") {
    return {
      ok: false,
      rejected: true,
      reason: "CANNOT_CANCEL_FILLED",
      orderId,
    };
  }

  orders[idx].status = "canceled";
  orders[idx].canceledAt = nowIso();
  writeJson(ORDERS_FILE, orders);

  return { ok: true, orderId, status: "canceled" };
}

export async function executeTradeTicket(ticket) {
  const key = String(ticket?.idempotencyKey || "").trim();
  if (!key) return { ok: false, rejected: true, reason: "MISSING_IDEMPOTENCY_KEY" };
  // Serialize the shared JSON-ledger read/modify/write across ALL processes and keys.
  // Owner decision (#425, Dec 3): futures entries are MARKET orders filled at the real
  // market price. Read it before taking the write lock; it is re-checked for freshness
  // inside the lock, right before the fill.
  let marketFill = null;
  if (isFuturesEntryTicket(ticket)) {
    // GO limit backup: a RETEST_LIMIT entry fills at its limit on the bar that traded through it, never at market.
    marketFill = isRetestLimitTicket(ticket) ? retestLimitFillOf(ticket) : await fetchMarketFill();
  }
  return withPaperInstructionLock("__ENGINE8_PAPER_GLOBAL_WRITE__", () =>
    withPaperInstructionLock(key, () => executeTradeTicketLocked(ticket, marketFill)));
}

// A futures ENTRY on any path (canonical intent ENTRY, or action NEW_ENTRY on the admin
// /api/trading/execute route) is a MARKET entry. Exits and reductions are not.
function isFuturesMarketEntry(ticket, action) {
  const intent = normalizeIntent(ticket);
  const act = String(action || "").toUpperCase();
  const isExitLike = (v) => v === "EXIT" || v === "REDUCE";
  return (
    normalizeAssetType(ticket) === "FUTURES" &&
    (act === "NEW_ENTRY" || intent === "ENTRY") &&
    !isExitLike(act) &&
    !isExitLike(intent)
  );
}

// GO limit backup (ENGINE6_GO_LIMIT_BACKUP_ENABLED, default OFF). Only the retest-limit fill route builds such a
// ticket. Fill price = the limit, fill time = the close of the completed 1m bar that traded through it.
function isRetestLimitTicket(ticket) {
  return String(ticket?.entryType || "").toUpperCase() === "RETEST_LIMIT";
}

function retestLimitFillOf(ticket) {
  const f = ticket?.limitFill;
  const price = toNumberOrNull(f?.price);
  const closeMs = Date.parse(f?.barCloseTime ?? "");
  if (!goLimitEnabled(process.env)) return { ok: false, reason: "RETEST_LIMIT_DISABLED" };
  if (price === null || price <= 0 || !Number.isFinite(closeMs)) return { ok: false, reason: "RETEST_LIMIT_FILL_INVALID" };
  return {
    ok: true, price, source: "RETEST_LIMIT_1M_BAR_TRADED_THROUGH", contract: f?.contract ?? null,
    barOpenTime: f?.barOpenTime ?? null, barCloseTime: new Date(closeMs).toISOString(),
    observedAt: nowIso(), ageSeconds: Math.round((Date.now() - closeMs) / 1000),
  };
}

function isFuturesEntryTicket(ticket) {
  const side = normalizeSide(ticket);
  if (!side) return false;
  return isFuturesMarketEntry(ticket, normalizeAction(ticket, side));
}

function testCrashAt(stage) {
  if (process.env.NODE_ENV === "test" && process.env.ENGINE8_PAPER_TEST_CRASH_AT === stage) {
    process.exit(92); // deliberately skips JS finally handlers to model process termination
  }
}

async function executeTradeTicketLocked(ticket, marketFillObservation = null) {
  const c = cfg();

  const idempotencyKey = String(ticket?.idempotencyKey || "").trim();
  if (!idempotencyKey) {
    return { ok: false, rejected: true, reason: "MISSING_IDEMPOTENCY_KEY" };
  }

  const symbol = normalizeSymbol(ticket?.symbol);
  if (!symbol) {
    return {
      ok: false,
      rejected: true,
      reason: "MISSING_SYMBOL",
      idempotencyKey,
    };
  }

  if (!c.allowlist.includes(symbol)) {
    return {
      ok: false,
      rejected: true,
      reason: "SYMBOL_NOT_ALLOWED",
      symbol,
      idempotencyKey,
    };
  }

  const strategyId = String(ticket?.strategyId || "").trim();
  if (!strategyId) {
    return {
      ok: false,
      rejected: true,
      reason: "MISSING_STRATEGY_ID",
      idempotencyKey,
      symbol,
    };
  }

  const side = normalizeSide(ticket);
  if (!side) {
    return {
      ok: false,
      rejected: true,
      reason: "MISSING_SIDE",
      idempotencyKey,
      symbol,
    };
  }

  const action = normalizeAction(ticket, side);
  let qty = normalizeQty(ticket);

  if (qty <= 0) {
    return {
      ok: false,
      rejected: true,
      reason: "SIZE_ZERO_OR_MISSING_QTY",
      idempotencyKey,
      symbol,
    };
  }

  // This executor is intrinsically PAPER-only, regardless of environment flags.
  if (
    ticket?.paper === false || ticket?.real === true || ticket?.live === true ||
    ["REAL", "LIVE"].includes(String(ticket?.accountMode || "").toUpperCase()) ||
    ["REAL", "LIVE"].includes(String(ticket?.executionMode || ticket?.mode || "").toUpperCase())
  ) {
    return {
      ok: false,
      rejected: true,
      reason: "PAPER_ONLY_ENFORCED",
      idempotencyKey,
      symbol,
    };
  }

  const ledger = readJson(LEDGER_FILE, {});
  if (ledger[idempotencyKey]) {
    if (ledger[idempotencyKey].journalStatus === "ORDER_RESERVED") {
      return { ok: false, rejected: true, duplicate: true,
        reason: "ORIGINAL_PAPER_EXECUTION_RESERVED_REQUIRES_RECONCILIATION", idempotencyKey };
    }
    return {
      ok: true,
      duplicate: true,
      idempotencyKey,
      result: ledger[idempotencyKey],
    };
  }

  const exitIntent =
    action === "EXIT" || action === "REDUCE" || isExitSide(side);

  if (c.killSwitch) {
    const rej = {
      ok: false,
      rejected: true,
      reason: "KILL_SWITCH",
      idempotencyKey,
      symbol,
    };
    ledger[idempotencyKey] = rej;
    writeJson(LEDGER_FILE, ledger);
    return rej;
  }

  const engine6perm = String(ticket?.engine6?.permission || "").toUpperCase();
  if (engine6perm === "STAND_DOWN") {
    if (!(c.allowExitsOnStandDown && exitIntent)) {
      const rej = {
        ok: false,
        rejected: true,
        reason: "ENGINE6_STAND_DOWN",
        idempotencyKey,
        symbol,
        exitIntent,
      };
      ledger[idempotencyKey] = rej;
      writeJson(LEDGER_FILE, ledger);
      return rej;
    }
  }

  const orderId =
  String(ticket?.orderId || "").trim() ||
  makePaperOrderId();
  const orderType = String(ticket?.orderType || "MARKET").toUpperCase();
  const timeInForce = String(ticket?.timeInForce || "DAY").toUpperCase();

  const intendedMid = toNumberOrNull(
    ticket?.entry?.intendedMidpoint ??
      ticket?.entry?.price ??
      ticket?.signalEvent?.signalPrice ??
      ticket?.engine5?.targets?.entryTarget
  );

  const assetType = normalizeAssetType(ticket);
  const option = normalizeOption(ticket);
  const intent = normalizeIntent(ticket);
  const direction = normalizeDirection(ticket);

  // Automatic option entry now REQUIRES premium input so avgPrice is authoritative
  if (
    assetType === "OPTION" &&
    intent === "ENTRY" &&
    (direction === "LONG" || direction === "SHORT") &&
    (option?.midPrice == null || option?.midPrice <= 0)
  ) {
    return {
      ok: false,
      rejected: true,
      reason: "MISSING_OPTION_MIDPRICE",
      message:
        "Automatic option entry requires option.midPrice (or option.avgPrice / option.premium) so avgPrice is non-null.",
      idempotencyKey,
      symbol,
      strategyId,
    };
  }

// The plan's entry price is kept for review only; it is never the fill.
const plannedEntryPrice =
  assetType === "FUTURES" ? toNumberOrNull(ticket?.entry?.price) : null;

const futuresMarketEntry =
  isFuturesMarketEntry(ticket, action);

let marketFill = null;

if (futuresMarketEntry) {
  // Fail closed and visibly: no fresh market price -> no fill, no fallback to the plan.
  // Not written to the ledger, so the next cycle can retry once a fresh price exists.
  marketFill = isRetestLimitTicket(ticket) ? marketFillObservation : recheckFreshness(marketFillObservation);
  if (!marketFill || marketFill.ok !== true) {
    return {
      ok: false,
      rejected: true,
      reason: marketFill?.reason || "MARKET_PRICE_UNAVAILABLE",
      detail: marketFill?.detail ?? null,
      message:
        "PAPER market entry needs a fresh last-closed 1m ES price of the live contract; no fill was booked and the plan price is never used.",
      plannedEntryPrice,
      idempotencyKey,
      symbol,
      strategyId,
    };
  }
}

const fillPrice =
  assetType === "OPTION"
    ? option?.midPrice ?? null
    : futuresMarketEntry
      ? marketFill.price
      : assetType === "FUTURES"
        ? plannedEntryPrice
        : intendedMid;

if (assetType === "FUTURES" && (fillPrice == null || fillPrice <= 0)) {
  return {
    ok: false,
    rejected: true,
    reason: "MISSING_FUTURES_FILL_PRICE",
    idempotencyKey,
    symbol,
    strategyId,
  };
}

// Strategy 1's stop: 40 points from the price we got in at (Brian Dec 30 2026; logic/strategy1/strategy1Stop.js), whatever the size
// switch says. Everything after this (size, Engine 9, the journal, the Ironbeam copy) reads this one stop. No stop = no fill.
if (futuresMarketEntry && String(ticket?.strategyId || strategyId || "") === "intraday_scalp@10m") {
  const withStop = stopFromFill(ticket, direction, fillPrice);
  if (!withStop) {
    return { ok: false, rejected: true, reason: "STRATEGY1_NO_VALID_STOP_AT_ENTRY", message: "Strategy 1: the 40-point stop could not be set from the fill; no fill was booked.",
      idempotencyKey, symbol, strategyId, fillPrice };
  }
  ticket = withStop;
}

// Strategy 1 40-point rule (owner Dec 9; Dec 19 14:15 / 18:47–18:49 AZ; rule sheet docs/engines/ENGINE7.md).
// Engine 7 sizes the trade at the REAL entry (market fill, or the limit price for a limit order):
// <= 40.00 pts -> 3 contracts (P1/P2/P3); > 40.00 -> 1 contract, P1 only; no valid stop -> no fill.
// Engine 8 does no sizing: it asks Engine 7 once, orders exactly that count with the matching Engine 9
// plan (fail closed on a mismatch), and records Engine 7's ACTUAL result on the ticket.
// Switch STRATEGY1_RISK40_SIZING_ENABLED=1 only; OFF = unchanged.
let risk40AtEntry = null;
let engine7ActualSizing = null;
if (
  process.env.STRATEGY1_RISK40_SIZING_ENABLED === "1" &&
  futuresMarketEntry &&
  String(ticket?.strategyId || strategyId || "") === "intraday_scalp@10m"
) {
  const stopPrice = toNumberOrNull(ticket?.stop?.price);
  engine7ActualSizing = sizeStrategy1ActualEntry({ direction, entryPrice: fillPrice, stopPrice });
  const refuse = (reason, message, extra = {}) => ({
    ok: false, rejected: true, reason, message, idempotencyKey, symbol, strategyId,
    fillPrice, stopPrice, riskPoints: engine7ActualSizing.riskPoints, contracts: engine7ActualSizing.contracts, ...extra,
  });
  if (engine7ActualSizing.ok !== true) {
    return refuse("RISK40_NO_VALID_STOP_AT_ENTRY",
      "40-point rule: Engine 7 could not size this trade at the real entry (no valid stop on the right side); no fill was booked.",
      { engine7Reasons: engine7ActualSizing.reasons });
  }
  risk40AtEntry = {
    riskPoints: engine7ActualSizing.riskPoints,
    maxPoints: RISK40_MAX_POINTS,
    entryPrice: fillPrice,
    stopPrice,
    contractsBefore: qty,
    contracts: engine7ActualSizing.contracts,
    singleContract: engine7ActualSizing.singleContractP1Only,
    decidedBy: "ENGINE7_ACTUAL",
  };
  const sized = withEngine7ActualSize(ticket, engine7ActualSizing, risk40AtEntry);
  if (!sized.ok) return refuse(sized.reason, sized.message, sized.details);
  ticket = sized.ticket;
  qty = engine7ActualSizing.contracts;
  console.log(JSON.stringify({ event: "ENGINE8_RISK40_AT_ENTRY", ...risk40AtEntry, idempotencyKey }));
}

// Review metadata: plan vs real fill, and stop distance / risk recomputed from the fill.
let marketEntry = null;
if (futuresMarketEntry) {
  const stopPrice = toNumberOrNull(ticket?.stop?.price);
  const pointValue = toNumberOrNull(ticket?.engine7?.dollarsPerPoint ?? ticket?.engine7?.pointValue);
  const stopDistancePoints =
    stopPrice === null ? null : Math.abs(fillPrice - stopPrice);
  const entryDeviationPoints =
    plannedEntryPrice === null ? null : Math.round((fillPrice - plannedEntryPrice) * 100) / 100;
  marketEntry = {
    orderType: isRetestLimitTicket(ticket) ? "LIMIT" : "MARKET",
    ...(isRetestLimitTicket(ticket) ? { entryType: "RETEST_LIMIT", limitPrice: fillPrice, goKey: ticket?.goKey ?? null } : {}),
    requestedOrderType: orderType,
    fillPrice,
    plannedEntryPrice,
    entryDeviationPoints,
    stopPrice,
    stopDistancePointsFromFill: stopDistancePoints,
    // Strategy 1 with RISK40: Engine 7's gross risk at the fill. Otherwise the fill record as before.
    riskDollarsAtFill: engine7ActualSizing
      ? engine7ActualSizing.totalRiskGross
      : stopDistancePoints === null || pointValue === null ? null : Math.round(stopDistancePoints * pointValue * qty * 100) / 100,
    pointValue,
    priceSource: marketFill.source,
    contract: marketFill.contract,
    barOpenTime: marketFill.barOpenTime,
    barCloseTime: marketFill.barCloseTime,
    priceObservedAt: marketFill.observedAt,
    priceAgeSeconds: marketFill.ageSeconds,
  };
  if (entryDeviationPoints !== null && Math.abs(entryDeviationPoints) > 3) {
    console.warn(JSON.stringify({
      event: "ENGINE8_MARKET_FILL_DIFFERS_FROM_PLAN",
      fillPrice, plannedEntryPrice, entryDeviationPoints, symbol, strategyId,
    }));
  }
}

  testCrashAt("BEFORE_RESERVATION");
  // Reserve the instruction identity on durable storage before any fill records.
  // An interruption fails closed rather than issuing another simulated fill.
  ledger[idempotencyKey] = {
    ok: false, paper: true, status: "reserved",
    orderId, executionId: String(ticket?.executionId || orderId),
    idempotencyKey, journalStatus: "ORDER_RESERVED",
    reservedAt: nowIso(),
  };
  writeJson(LEDGER_FILE, ledger);
  testCrashAt("AFTER_RESERVATION");

  const filledAt = marketEntry?.entryType === "RETEST_LIMIT" && marketFill?.barCloseTime ? marketFill.barCloseTime : nowIso();

  const order = {
    orderId,
    idempotencyKey,
    ts: filledAt,
    paper: true,
    symbol,
    strategyId,
    timeframe: String(ticket?.timeframe || ""),
    assetType,
    action,
    side: String(side).toUpperCase(),
    orderType: marketEntry ? marketEntry.orderType : orderType,
    timeInForce,
    qty,
    intendedMidpoint: intendedMid,
    stop: toNumberOrNull(ticket?.stop?.price),
    takeProfit: toNumberOrNull(ticket?.takeProfit?.price),
    engine6: ticket?.engine6 || null,
    engine7: ticket?.engine7 || null,
    engine7ActualSizing: ticket?.engine7ActualSizing || null,
    engine5: ticket?.engine5 || null,
    signalEvent: ticket?.signalEvent || null,
    entry: ticket?.entry || null,
    targets: Array.isArray(ticket?.targets) ? ticket.targets : [],
    blocks: Array.isArray(ticket?.blocks) ? ticket.blocks : [],
    sourceSignal: ticket?.sourceSignal || null,
    option: assetType === "OPTION" ? option : null,
    status: "filled",
    filledQty: qty,
    avgPrice: fillPrice,
    filledAt,
    plannedEntryPrice: marketEntry ? plannedEntryPrice : undefined,
    fillPrice: marketEntry ? fillPrice : undefined,
    marketEntry,
  };

  const orders = readJson(ORDERS_FILE, []);
  orders.unshift(order);
  writeJson(ORDERS_FILE, orders);
  testCrashAt("AFTER_ORDER_RECORD");

  const executions = readJson(EXEC_FILE, []);
  executions.unshift({
    ts: filledAt,
    ok: true,
    orderId,
    idempotencyKey,
    symbol,
    strategyId,
    action,
    side: order.side,
    qty,
    filledQty: qty,
    avgPrice: fillPrice,
    assetType: order.assetType,
    option,
    entry: ticket?.entry || null,
    targets: Array.isArray(ticket?.targets) ? ticket.targets : [],
    blocks: Array.isArray(ticket?.blocks) ? ticket.blocks : [],
    ourceSignal: ticket?.sourceSignal || null,
    option: assetType === "OPTION" ? option : null,
    signalEvent: ticket?.signalEvent || null,
    status: "filled",
    plannedEntryPrice: marketEntry ? plannedEntryPrice : undefined,
    marketEntry,
  });
  writeJson(EXEC_FILE, executions);
  testCrashAt("AFTER_EXECUTION_RECORD");

  const result = {
    ok: true,
    rejected: false,
    orderId,
    action,
    status: "filled",
    filledQty: qty,
    avgPrice: fillPrice,
    fillPrice: marketEntry ? fillPrice : undefined,
    plannedEntryPrice: marketEntry ? plannedEntryPrice : undefined,
    marketEntry,
    idempotencyKey,
    paper: true,
    assetType: order.assetType,
    entry: ticket?.entry || null,
    targets: Array.isArray(ticket?.targets) ? ticket.targets : [],
    blocks: Array.isArray(ticket?.blocks) ? ticket.blocks : [],
    sourceSignal: ticket?.sourceSignal || null,
    option: assetType === "OPTION" ? option : null,
    filledAt,
  };

  // Commit the exact fill and original ticket BEFORE contacting Engine 10.
  // Recovery replays only this immutable Journal delivery, never an order.
  result.journalStatus = "JOURNAL_PENDING";
  result.executionId = String(ticket?.executionId || orderId);
  ledger[idempotencyKey] = {
    ...result,
    journalDelivery: { ticket, order, result: { ...result }, action },
  };
  writeJson(LEDGER_FILE, ledger);
  testCrashAt("AFTER_FILL_LEDGER");

try {
  let journalResult = null;

  if (action === "NEW_ENTRY") {
    journalResult =
      await journalCreate({
        ticket,
        order,
        result,
      });
  } else if (action === "REDUCE" || action === "EXIT") {
    journalResult =
      await journalApply({
        ticket,
        order,
        result,
      });
  }

  if (journalResult?.tradeId) {
    result.tradeId = journalResult.tradeId;
  }

  if (journalResult) {
    const journalCompleted =
      journalResult?.ok === true &&
      Boolean(
        journalResult?.tradeId
      );

  result.journal = {
    ok:
      journalResult?.ok === true,

  tradeId:
    journalResult?.tradeId ||
    null,

  duplicate:
    journalResult?.duplicate ===
    true,

  created:
    journalResult?.created ===
    true,

  updated:
    journalResult?.updated ===
    true,

  status:
    journalResult?.status ||
    null,

  remainingQty:
    journalResult?.remainingQty ??
    null,

  journalCompleted,
};
  }
} catch (err) {
  console.error(
    "[engine8->journal] journal sync failed:",
    err?.stack || err
  );

  result.journal = {
    ok: false,
    tradeId: null,
    status: null,
    remainingQty: null,
    journalCompleted: false,
    error: "JOURNAL_SYNC_FAILED",
  };
}

  // A failed status write must not be reported as a completed delivery.
  testCrashAt("AFTER_JOURNAL_ACK");
  const completed = result.journal?.ok === true && Boolean(result.journal?.tradeId);
  result.journalStatus = completed ? "JOURNAL_COMPLETE" : "JOURNAL_PENDING";
  const currentLedger = readJson(LEDGER_FILE, {});
  if (currentLedger[idempotencyKey]?.orderId !== orderId) {
    throw new Error("ENGINE8_PAPER_FILL_IDENTITY_LOST");
  }
  currentLedger[idempotencyKey] = {
    ...result,
    journalDelivery: completed ? null : { ticket, order, result: { ...result }, action },
  };
  writeJson(LEDGER_FILE, currentLedger);

  // Ironbeam mirror (#629): copy a Strategy 1 PAPER entry to the enabled Ironbeam accounts.
  // Off unless an account switch is on; fire-and-forget; never changes the PAPER result.
  // Only automatic trades from the canonical executor; manual/test PAPER trades never.
  // Never chase (#629): a RETEST_LIMIT fill booked more than 2 min after its real fill bar closed is not copied.
  const retestTooOldForMirror =
    marketEntry?.entryType === "RETEST_LIMIT" && Date.now() - Date.parse(filledAt) > 2 * 60 * 1000;
  if (retestTooOldForMirror && strategyId === "intraday_scalp@10m" && isAutomaticCanonicalTicket(ticket)) {
    result.ironbeamMirror = { skipped: true, reason: "RETEST_LIMIT_FILL_OLDER_THAN_2_MIN_NEVER_CHASE", fillBarClose: filledAt };
    console.warn(JSON.stringify({ event: "ENGINE8_IRONBEAM_MIRROR_SKIPPED", reason: result.ironbeamMirror.reason, paperKey: idempotencyKey, fillBarClose: filledAt }));
  }
  if (!retestTooOldForMirror && marketEntry && strategyId === "intraday_scalp@10m" && isAutomaticCanonicalTicket(ticket)) {
    const targets = Array.isArray(ticket?.targets) ? ticket.targets : Array.isArray(ticket?.officialTargets) ? ticket.officialTargets : [];
    const priceOf = (id, i) => toNumberOrNull((targets.find((t) => String(t?.targetId) === id) || targets[i])?.price);
    Promise.resolve(mirrorPaperEntry({
      paperKey: idempotencyKey,
      direction,
      contract: marketEntry.contract && marketEntry.contract !== "TEST" ? marketEntry.contract : process.env.ES_CONTRACT_OVERRIDE,
      stop: toNumberOrNull(ticket?.stop?.price),
      p1: priceOf("T1", 0),
      p2: priceOf("T2", 1),
      p3: priceOf("T3", 2),
      // 40-point rule: never copy more contracts than PAPER holds (1 = P1 only).
      // Only with the switch on (OFF = Ironbeam sizes exactly as before).
      paperContracts: process.env.STRATEGY1_RISK40_SIZING_ENABLED === "1" && Number.isInteger(Number(qty)) && Number(qty) > 0 ? Number(qty) : null,
      // A RETEST_LIMIT fill is dated at its real fill bar close, so the never-chase age check (2 min) runs on it.
      paperFilledAt: filledAt,
    })).catch(() => null);
  }

  return result;
}

const journalRetriesInFlight = new Set();

// Admin route calls this ONLY for a pre-existing persisted fill.
// No new order, execution, or fill is constructed during reconciliation.
export async function retryPaperJournalDelivery({ idempotencyKey } = {}) {
  const key = String(idempotencyKey || "").trim();
  if (!key) return { ok: false, rejected: true, reason: "MISSING_IDEMPOTENCY_KEY" };
  return withPaperInstructionLock("__ENGINE8_PAPER_GLOBAL_WRITE__", () =>
    withPaperInstructionLock(key, () => retryPaperJournalDeliveryLocked(key)));
}

async function retryPaperJournalDeliveryLocked(idempotencyKey) {
  const key = String(idempotencyKey || "").trim();
  if (!key) return { ok: false, rejected: true, reason: "MISSING_IDEMPOTENCY_KEY" };
  if (journalRetriesInFlight.has(key)) {
    return { ok: false, rejected: true, reason: "JOURNAL_RETRY_IN_PROGRESS" };
  }
  journalRetriesInFlight.add(key);
  try {
  const ledger = readJson(LEDGER_FILE, {});
  const original = ledger[key];
  if (!original || original.status !== "filled" || original.paper !== true) {
    return { ok: false, rejected: true, reason: "PERSISTED_PAPER_FILL_NOT_FOUND" };
  }
  if (original.journalStatus === "JOURNAL_COMPLETE" && original.journal?.tradeId) {
    return { ok: true, duplicate: true, journalStatus: "JOURNAL_COMPLETE", orderId: original.orderId, tradeId: original.journal.tradeId };
  }
  const delivery = original.journalDelivery;
  if (!delivery?.ticket || !delivery?.order || !delivery?.result || delivery.order.orderId !== original.orderId) {
    return { ok: false, rejected: true, reason: "ORIGINAL_JOURNAL_DELIVERY_UNAVAILABLE" };
  }
  let journal;
  try {
    journal = delivery.action === "NEW_ENTRY"
      ? await journalCreate(delivery)
      : await journalApply(delivery);
  } catch (error) {
    return { ok: false, journalStatus: "JOURNAL_PENDING", reason: "JOURNAL_RETRY_FAILED" };
  }
  if (journal?.ok !== true || !journal?.tradeId) {
    return { ok: false, journalStatus: "JOURNAL_PENDING", reason: "ENGINE10_ACKNOWLEDGMENT_MISSING" };
  }
  // Re-read to protect against replacing unrelated ledger entries.
  const latest = readJson(LEDGER_FILE, {});
  if (latest[key]?.orderId !== original.orderId) {
    return { ok: false, journalStatus: "JOURNAL_PENDING", reason: "PAPER_IDENTITY_CHANGED" };
  }
  latest[key] = {
    ...latest[key], tradeId: journal.tradeId,
    journal: { ...journal, journalCompleted: true },
    journalStatus: "JOURNAL_COMPLETE", journalDelivery: null,
  };
  writeJson(LEDGER_FILE, latest);
  return { ok: true, orderId: original.orderId, executionId: original.executionId,
    idempotencyKey: key, tradeId: journal.tradeId, journalStatus: "JOURNAL_COMPLETE" };
  } finally { journalRetriesInFlight.delete(key); }
}

// Read-only interruption classification. No lock deletion and no fill replay.
export function inspectPaperInstructionRecovery({ idempotencyKey } = {}) {
  const key = String(idempotencyKey || "").trim();
  if (!key) return { ok:false, reason:"MISSING_IDEMPOTENCY_KEY" };
  const ledger = readJson(LEDGER_FILE, {});
  const saved = ledger[key] || null;
  const matchesOrder = readJson(ORDERS_FILE, []).filter(order => order?.idempotencyKey === key);
  const matchesExecution = readJson(EXEC_FILE, []).filter(fill => fill?.idempotencyKey === key);
  const conflicting = matchesOrder.length > 1 || matchesExecution.length > 1;
  const orderId = saved?.orderId || matchesOrder[0]?.orderId || matchesExecution[0]?.orderId || null;
  const identitiesMatch = matchesOrder.every(v => v.orderId === orderId) &&
    matchesExecution.every(v => v.orderId === orderId);
  let state = "AMBIGUOUS_FAIL_CLOSED";
  if (!conflicting && identitiesMatch) {
    if (!saved && matchesOrder.length === 0 && matchesExecution.length === 0) state = "NO_RESERVATION_FOUND";
    else if (saved?.journalStatus === "ORDER_RESERVED") {
      state = matchesOrder.length === 0 && matchesExecution.length === 0
        ? "RESERVED_WITHOUT_RECORDED_FILL" : "PARTIAL_OR_UNACKNOWLEDGED_FILL_RECORDING";
    } else if (saved?.status === "filled" &&
      matchesOrder.length === 1 && matchesExecution.length === 1 &&
      saved.orderId === orderId && saved.paper === true) {
      state = saved.journalStatus === "JOURNAL_COMPLETE" && saved.journal?.tradeId
        ? "JOURNAL_COMPLETE" : saved.journalStatus === "JOURNAL_PENDING" && saved.journalDelivery
          ? "JOURNAL_ONLY_RETRY_ELIGIBLE" : "AMBIGUOUS_FAIL_CLOSED";
    }
  }
  return { ok:true, state, idempotencyKey:key, orderId,
    orderRecords:matchesOrder.length, fillRecords:matchesExecution.length,
    journalTradeId:saved?.journal?.tradeId || null,
    requiresReconciliation:state !== "JOURNAL_COMPLETE" && state !== "NO_RESERVATION_FOUND",
    mayCreateNewFill:false };
}
