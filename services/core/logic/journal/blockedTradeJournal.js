// Engine 10 — Blocked-trade Journal.
//
// Records trades that Engine 6 approved but that never executed because a
// downstream engine (so far: Engine 8) blocked them. Owner decision Nov 28,
// 2026: these trades must be tracked in the Journal.
//
// These are NOT fills. They are kept in their own file, are never read by the
// real/paper fill journal, and are excluded from verified fill statistics and
// from Engine 12 verification. Each record says who reconstructed it and from
// what evidence.

import fs from "fs";
import path from "path";

export const RECORD_TYPE = "ENGINE6_APPROVED_DOWNSTREAM_BLOCKED";
const FILE_NAME = "blocked-trades.json";
const DIRECTIONS = new Set(["LONG", "SHORT"]);
const STATUSES = new Set(["OPEN", "CLOSED"]);

function journalDir() {
  return process.env.TRADE_JOURNAL_DIR || "/var/data/replay/journal";
}

export function blockedTradesPath(dir = journalDir()) {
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

function readAll(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(parsed?.trades) ? parsed.trades : [];
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

function writeAll(file, trades) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify({ schema: "engine10.blockedTrades.v1", trades }, null, 2));
  fs.renameSync(tmp, file);
}

export function validateBlockedTrade(input = {}) {
  const errors = [];
  const direction = String(input.direction || "").toUpperCase();
  const status = String(input.status || "").toUpperCase();
  const entryPrice = num(input.entryPrice);
  const dollarsPerPoint = num(input.dollarsPerPoint);
  const tradeId = String(input.tradeId || "").trim();

  if (!/^BLOCKED-[A-Za-z0-9-]{4,80}$/.test(tradeId)) errors.push("INVALID_TRADE_ID");
  if (!DIRECTIONS.has(direction)) errors.push("INVALID_DIRECTION");
  if (!STATUSES.has(status)) errors.push("INVALID_STATUS");
  if (entryPrice == null) errors.push("INVALID_ENTRY_PRICE");
  if (dollarsPerPoint == null || dollarsPerPoint <= 0) errors.push("INVALID_DOLLARS_PER_POINT");
  if (!input.approvalTime || Number.isNaN(Date.parse(input.approvalTime))) errors.push("INVALID_APPROVAL_TIME");
  if (!input.blockedBy) errors.push("BLOCKED_BY_REQUIRED");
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
    blockedBy: String(input.blockedBy),
    blockReason: input.blockReason ?? null,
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
export function upsertBlockedTrade(input, { file = blockedTradesPath(), now = new Date() } = {}) {
  const v = validateBlockedTrade(input);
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

export function listBlockedTrades({ file = blockedTradesPath() } = {}) {
  const trades = readAll(file);
  const byBlocker = {};
  for (const t of trades) {
    const b = (byBlocker[t.blockedBy] ||= { trades: 0, realizedPoints: 0, realizedDollars: 0 });
    b.trades += 1;
    b.realizedPoints = round2(b.realizedPoints + (t.realizedPoints || 0));
    b.realizedDollars = round2(b.realizedDollars + (t.realizedDollars || 0));
  }
  return {
    ok: true,
    recordType: RECORD_TYPE,
    note: "Approved by Engine 6 but never executed. Not fills. Excluded from verified stats.",
    count: trades.length,
    open: trades.filter((t) => t.status === "OPEN").length,
    totals: {
      realizedPoints: round2(trades.reduce((s, t) => s + (t.realizedPoints || 0), 0)),
      realizedDollars: round2(trades.reduce((s, t) => s + (t.realizedDollars || 0), 0)),
    },
    byBlocker,
    trades,
  };
}
