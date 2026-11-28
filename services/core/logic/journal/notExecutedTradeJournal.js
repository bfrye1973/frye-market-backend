// Engine 10 — Not-executed trade Journal.
//
// Records trades Engine 6 approved that were not executed because of an
// engine error (first case: Engine 8's leftover acceptance-test lock, Nov 2026).
// Owner rules (Nov 28, 2026): these trades are tracked in the Journal, and
// engines do not block trades — a missed approved trade is an engine error.
//
// These are not fills. They live in their own file, are never read by the
// fill journal, and are excluded from verified fill stats and from Engine 12
// verification. Each record says who reconstructed it and from what evidence.

import fs from "fs";
import path from "path";

export const RECORD_TYPE = "ENGINE6_APPROVED_NOT_EXECUTED";
const FILE_NAME = "not-executed-trades.json";
// Earlier name of this file (Nov 28 first release); imported once if present.
const LEGACY_FILE_NAME = "blocked-trades.json";
const DIRECTIONS = new Set(["LONG", "SHORT"]);
const STATUSES = new Set(["OPEN", "CLOSED"]);

function journalDir() {
  return process.env.TRADE_JOURNAL_DIR || "/var/data/replay/journal";
}

export function notExecutedTradesPath(dir = journalDir()) {
  return path.join(dir, FILE_NAME);
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round2(n) {
  return Number(n.toFixed(2));
}

function readFileTrades(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(parsed?.trades) ? parsed.trades : [];
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

function migrateLegacy(t) {
  const { blockedBy, blockReason, ...rest } = t;
  return {
    ...rest,
    tradeId: String(t.tradeId || "").replace(/^BLOCKED-/, "MISSED-"),
    recordType: RECORD_TYPE,
    failedEngine: t.failedEngine ?? blockedBy ?? null,
    failureReason: t.failureReason ?? blockReason ?? null,
  };
}

function readAll(file) {
  const current = readFileTrades(file);
  if (current) return current;
  const legacy = readFileTrades(path.join(path.dirname(file), LEGACY_FILE_NAME));
  return legacy ? legacy.map(migrateLegacy) : [];
}

function writeAll(file, trades) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify({ schema: "engine10.notExecutedTrades.v1", trades }, null, 2));
  fs.renameSync(tmp, file);
}

export function validateNotExecutedTrade(input = {}) {
  const errors = [];
  const direction = String(input.direction || "").toUpperCase();
  const status = String(input.status || "").toUpperCase();
  const entryPrice = num(input.entryPrice);
  const dollarsPerPoint = num(input.dollarsPerPoint);
  const tradeId = String(input.tradeId || "").trim();

  if (!/^MISSED-[A-Za-z0-9-]{4,80}$/.test(tradeId)) errors.push("INVALID_TRADE_ID");
  if (!DIRECTIONS.has(direction)) errors.push("INVALID_DIRECTION");
  if (!STATUSES.has(status)) errors.push("INVALID_STATUS");
  if (entryPrice == null) errors.push("INVALID_ENTRY_PRICE");
  if (dollarsPerPoint == null || dollarsPerPoint <= 0) errors.push("INVALID_DOLLARS_PER_POINT");
  if (!input.approvalTime || Number.isNaN(Date.parse(input.approvalTime))) errors.push("INVALID_APPROVAL_TIME");
  if (!input.failedEngine) errors.push("FAILED_ENGINE_REQUIRED");
  if (!input.reconstructedBy) errors.push("RECONSTRUCTED_BY_REQUIRED");

  const legs = Array.isArray(input.legs) ? input.legs : [];
  if (legs.length < 1 || legs.length > 10) errors.push("INVALID_LEGS");

  const sign = direction === "SHORT" ? -1 : 1;
  const normalizedLegs = legs.map((leg, i) => {
    const contracts = num(leg.contracts) ?? 1;
    const exitPrice = num(leg.exitPrice);
    const open = exitPrice == null;
    if (contracts <= 0) errors.push(`INVALID_LEG_CONTRACTS_${i + 1}`);
    if (status === "CLOSED" && open) errors.push(`CLOSED_TRADE_LEG_${i + 1}_HAS_NO_EXIT`);
    const pointsPerContract = open || entryPrice == null ? null : round2(sign * (exitPrice - entryPrice));
    return {
      leg: leg.leg || `C${i + 1}`,
      contracts,
      exitPrice,
      exitTime: leg.exitTime ?? null,
      exitReason: leg.exitReason ?? null,
      pointsPerContract,
      points: pointsPerContract == null ? null : round2(pointsPerContract * contracts),
    };
  });

  if (errors.length) return { ok: false, errors };

  const closedPoints = normalizedLegs.reduce((s, l) => s + (l.points ?? 0), 0);
  const record = {
    tradeId,
    recordType: RECORD_TYPE,
    executed: false,
    excludedFromVerifiedStats: true,
    excludedFromEngine12Verification: true,
    strategyId: input.strategyId ?? null,
    symbol: input.symbol ?? null,
    direction,
    status,
    approvalTime: new Date(input.approvalTime).toISOString(),
    approvedBy: input.approvedBy ?? "engine6",
    failedEngine: String(input.failedEngine),
    failureReason: input.failureReason ?? null,
    planId: input.planId ?? null,
    candidateId: input.candidateId ?? null,
    entryPrice,
    entryTime: input.entryTime ?? null,
    stopPrice: num(input.stopPrice),
    dollarsPerPoint,
    contracts: normalizedLegs.reduce((s, l) => s + l.contracts, 0),
    legs: normalizedLegs,
    realizedPoints: round2(closedPoints),
    realizedDollars: round2(closedPoints * dollarsPerPoint),
    reconstructedBy: String(input.reconstructedBy),
    evidence: input.evidence ?? null,
    notes: input.notes ?? null,
  };
  return { ok: true, record };
}

// Insert or replace by tradeId (lets an OPEN trade be updated when it closes).
export function upsertNotExecutedTrade(input, { file = notExecutedTradesPath(), now = new Date() } = {}) {
  const v = validateNotExecutedTrade(input);
  if (!v.ok) return v;
  const trades = readAll(file);
  const idx = trades.findIndex((t) => t.tradeId === v.record.tradeId);
  const record = {
    ...v.record,
    createdAt: idx >= 0 ? trades[idx].createdAt : now.toISOString(),
    updatedAt: now.toISOString(),
  };
  if (idx >= 0) trades[idx] = record;
  else trades.push(record);
  trades.sort((a, b) => String(a.approvalTime).localeCompare(String(b.approvalTime)));
  writeAll(file, trades);
  return { ok: true, action: idx >= 0 ? "UPDATED" : "CREATED", trade: record };
}

export function listNotExecutedTrades({ file = notExecutedTradesPath() } = {}) {
  const trades = readAll(file);
  const byFailedEngine = {};
  for (const t of trades) {
    const b = (byFailedEngine[t.failedEngine] ||= { trades: 0, realizedPoints: 0, realizedDollars: 0 });
    b.trades += 1;
    b.realizedPoints = round2(b.realizedPoints + (t.realizedPoints || 0));
    b.realizedDollars = round2(b.realizedDollars + (t.realizedDollars || 0));
  }
  return {
    ok: true,
    recordType: RECORD_TYPE,
    note: "Approved by Engine 6, not executed because of an engine error. Not fills; excluded from verified stats.",
    count: trades.length,
    open: trades.filter((t) => t.status === "OPEN").length,
    totals: {
      realizedPoints: round2(trades.reduce((s, t) => s + (t.realizedPoints || 0), 0)),
      realizedDollars: round2(trades.reduce((s, t) => s + (t.realizedDollars || 0), 0)),
    },
    byFailedEngine,
    trades,
  };
}
