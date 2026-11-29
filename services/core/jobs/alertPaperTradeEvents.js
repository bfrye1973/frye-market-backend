// services/core/jobs/alertPaperTradeEvents.js
//
// Engine 28 Watchdog (#439, part 1) — phone alerts for Strategy 1 PAPER
// trades: one alert when Engine 6 approves, one when the entry fills and one
// on every exit (P1/P2/P3, or one combined alert when contracts exit together).
//
// Observer only:
// - READS the Engine 10 trade journal (the record Engine 8 fills write to)
//   and the ES strategy snapshot (Engine 6 approval).
// - Never places, cancels or retries orders; never writes the Journal.
// - Every failure is reported in this job's own JSON output and exit code 0;
//   an alert failure can never affect a trade.
// - Off unless PAPER_TRADE_ALERTS_ENABLED=1 (and PUSHOVER_ENABLED=1).
// - Dedupe: one key per event in a durable 0600 ledger (survives restarts).
//
// Alert text holds only direction, prices, contract count, points and MES $.
// All times are Arizona (America/Phoenix).

import fs from "fs";
import path from "path";
import { pathToFileURL, fileURLToPath } from "url";
import { sendPushover, pushoverConfig } from "../logic/alerts/pushover.js";
import { profitLockStop } from "../logic/engine9/profitLock.js";
import {
  defaultLedgerPath,
  readPaperTradeAlertLedger,
  writePaperTradeAlertLedger,
  prunePaperTradeAlertLedger,
  acquirePaperTradeAlertLock,
} from "../logic/alerts/paperTradeAlertLedger.js";

export const STRATEGY_ID = "intraday_scalp@10m";
export const SYMBOL = "ES";
export const MES_DOLLARS_PER_POINT = 5;
export const DEFAULT_MAX_AGE_MIN = 60;
export const DEFAULT_MAX_PER_RUN = 6;
// Each lifecycle exit call stamps its own processing time, so contracts that
// exit on the same bar are milliseconds apart. Exits of one trade within this
// window of the group's first exit become ONE combined alert. Lifecycle runs
// are 3 minutes apart, so separate cycles never merge.
export const COMBINE_WINDOW_MS = 90 * 1000;

const NON_EXIT_EVENT_TYPES = new Set(["ENTRY_FILLED", "RUNNER_ARMED", "TRADE_CLOSED"]);

function text(v) {
  return String(v ?? "").trim();
}
function upper(v) {
  return text(v).toUpperCase();
}
function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function round2(n) {
  return Math.round(n * 100) / 100;
}
function envInt(env, name, fallback, min, max) {
  const n = Number(env?.[name]);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export function fmtPrice(v) {
  const n = num(v);
  return n === null ? "NA" : n.toFixed(2);
}
export function fmtPoints(v) {
  const n = num(v);
  if (n === null) return "NA";
  const r = round2(n);
  return `${r > 0 ? "+" : r < 0 ? "-" : ""}${Math.abs(r).toFixed(2)}`;
}
export function fmtUsd(v) {
  const n = num(v);
  if (n === null) return "NA";
  const r = round2(n);
  return `${r > 0 ? "+" : r < 0 ? "-" : ""}$${Math.abs(r).toFixed(2)}`;
}
export function fmtAz(value) {
  const ms = Date.parse(String(value || ""));
  if (!Number.isFinite(ms)) return "time NA";
  const s = new Date(ms).toLocaleString("en-US", {
    timeZone: "America/Phoenix",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${s} AZ`;
}

export function isStrategy1PaperTrade(trade) {
  return (
    upper(trade?.accountMode) === "PAPER" &&
    text(trade?.strategyId ?? trade?.identity?.strategyId) === STRATEGY_ID &&
    upper(trade?.symbol ?? trade?.identity?.symbol).replace(/^\//, "") === SYMBOL &&
    upper(trade?.assetType) === "FUTURES" &&
    text(trade?.tradeId)
  );
}

function direction(trade) {
  return upper(trade?.direction ?? trade?.identity?.direction);
}

// Points per contract, positive = profit. LONG: exit - entry. SHORT: entry - exit.
export function pointsPerContract(dir, entryPrice, exitPrice) {
  const e = num(entryPrice);
  const x = num(exitPrice);
  if (e === null || x === null) return null;
  return round2(dir === "SHORT" ? e - x : x - e);
}

function planBlocks(trade) {
  const blocks =
    trade?.openingPlan?.threeBlockManagement?.blocks ||
    trade?.strategy1Provenance?.threeBlockManagement?.blocks;
  return Array.isArray(blocks) ? blocks : [];
}

function targetList(trade) {
  const blocks = planBlocks(trade);
  if (blocks.length > 0) {
    return blocks.map((b, i) => ({ label: `P${i + 1}`, price: num(b?.targetPrice) }));
  }
  const targets = Array.isArray(trade?.openingPlan?.officialTargets) ? trade.openingPlan.officialTargets : [];
  return targets.map((t, i) => ({ label: `P${i + 1}`, price: num(t?.price ?? t?.targetPrice ?? t) }));
}

function blockLabel(blockId) {
  const m = /^BLOCK_(\d+)$/.exec(upper(blockId));
  return m ? `P${m[1]}` : null;
}

function isExitEvent(event) {
  if (NON_EXIT_EVENT_TYPES.has(upper(event?.eventType))) return false;
  const qty = num(event?.qtyClosed ?? event?.fillQuantity);
  return qty !== null && qty > 0;
}

function exitEventId(event, index) {
  const id = text(event?.executionId) || text(event?.idempotencyKey) || text(event?.orderId);
  if (id) return id;
  return [upper(event?.eventType), text(event?.ts), upper(event?.blockId), text(event?.qtyClosed ?? event?.fillQuantity), index].join("~");
}

export function exitReasonText(event) {
  const exitReason = upper(event?.exitReason);
  const stopReason = upper(event?.stopReason);
  if (exitReason === "STOP_EXIT" || stopReason) {
    if (stopReason === "PROFIT_LOCK_STOP") return "50% profit lock stop";
    if (stopReason === "BREAKEVEN_STOP") return "breakeven stop";
    if (stopReason === "PROTECTIVE_STOP") return "protective stop (original stop)";
    return "stop";
  }
  if (exitReason === "TARGET_EXIT" || /^BLOCK_\d+_EXIT$/.test(upper(event?.eventType)) || upper(event?.eventType) === "TARGET_EXIT") {
    return "target hit";
  }
  return `other exit (${text(event?.exitReason) || text(event?.eventType) || "reason not recorded"})`;
}

// Walk the trade's exits in Journal order and give each one its contract
// labels (P1/P2/P3), points per contract and the state after it.
export function describeExits(trade) {
  const dir = direction(trade);
  const entryPrice = num(trade?.entry?.price);
  const originalQty = Math.floor(num(trade?.qty?.originalQty) ?? num(trade?.entry?.qty) ?? 0);
  const events = Array.isArray(trade?.events) ? trade.events : [];
  const out = [];
  let exitedCount = 0;
  let p1Exited = false;
  let bestFavorable = 0;
  events.forEach((event, index) => {
    if (!isExitEvent(event)) return;
    const qty = Math.floor(num(event?.qtyClosed ?? event?.fillQuantity));
    let labels = null;
    const single = blockLabel(event?.blockId);
    if (single && qty === 1) labels = [single];
    if (!labels && Array.isArray(event?.contractAllocations) && event.contractAllocations.length === qty) {
      const fromAlloc = event.contractAllocations.map((a) => blockLabel(a?.blockId));
      if (fromAlloc.every(Boolean)) labels = fromAlloc;
    }
    if (!labels) labels = Array.from({ length: qty }, (_, i) => `P${exitedCount + i + 1}`);
    exitedCount += qty;
    if (labels.includes("P1")) p1Exited = true;
    const pts = pointsPerContract(dir, entryPrice, event?.price);
    if (pts !== null && pts > bestFavorable) bestFavorable = pts;
    const reportedRemaining = num(event?.remainingQty);
    const remainingAfter = reportedRemaining !== null ? reportedRemaining : Math.max(0, originalQty - exitedCount);
    out.push({
      eventId: exitEventId(event, index),
      ts: text(event?.ts),
      price: num(event?.price),
      qty,
      labels,
      reason: exitReasonText(event),
      pointsPerContract: pts,
      mesDollars: pts === null ? null : round2(pts * MES_DOLLARS_PER_POINT * qty),
      remainingAfter,
      exitedCountAfter: exitedCount,
      p1ExitedAfter: p1Exited,
      bestFavorableAfter: bestFavorable,
    });
  });
  return out;
}

// A MINIMUM for the stop on the contracts still open. After P1 exits the
// lifecycle monitor locks 50% of the best 1-minute bar extreme, never worse
// than breakeven. The best exit price is only a floor on that extreme, so the
// real stop is equal or tighter than the value shown. Before P1: the frozen
// official stop.
export function remainingStop(trade, exitState) {
  const dir = direction(trade);
  const entryPrice = num(trade?.entry?.price);
  const officialStop = num(trade?.openingPlan?.officialStopPrice);
  if (exitState?.p1ExitedAfter && entryPrice !== null) {
    const stop = profitLockStop({ direction: dir, entryPrice, bestFavorablePoints: exitState.bestFavorableAfter });
    if (stop === entryPrice) return { price: stop, text: `stop at least breakeven ${fmtPrice(stop)} (50% lock, only tightens)` };
    return { price: stop, text: `stop at least ${fmtPrice(stop)} (50% lock, only tightens; never worse than breakeven ${fmtPrice(entryPrice)})` };
  }
  return { price: officialStop, text: `stop ${fmtPrice(officialStop)} (original stop)` };
}

export function buildEntryAlert(trade) {
  const dir = direction(trade);
  const qty = num(trade?.entry?.qty) ?? num(trade?.qty?.originalQty);
  const entryPrice = num(trade?.entry?.price);
  const stop = num(trade?.openingPlan?.officialStopPrice);
  const risk = entryPrice !== null && stop !== null ? round2(Math.abs(entryPrice - stop)) : null;
  const targets = targetList(trade);
  const title = `PAPER TRADE TAKEN: ${dir} ${qty ?? "NA"} @ ${fmtPrice(entryPrice)}`;
  const lines = [
    "Strategy 1 PAPER entry filled",
    `${dir} ${qty ?? "NA"} contracts @ ${fmtPrice(entryPrice)}`,
    `Stop: ${fmtPrice(stop)}${risk !== null ? ` (risk ${risk.toFixed(2)} pts/contract, ${fmtUsd(-risk * MES_DOLLARS_PER_POINT * (qty || 0))} MES)` : ""}`,
    `Targets: ${targets.length ? targets.map((t) => `${t.label} ${fmtPrice(t.price)}`).join(" | ") : "NA"}`,
    `Filled: ${fmtAz(trade?.entry?.time)}`,
  ];
  return { title, message: lines.join("\n") };
}

// group: exits of one trade processed together (within COMBINE_WINDOW_MS), sent as one alert.
export function buildExitAlert(trade, group, allExits) {
  const dir = direction(trade);
  const entryPrice = num(trade?.entry?.price);
  const originalQty = Math.floor(num(trade?.qty?.originalQty) ?? num(trade?.entry?.qty) ?? 0);
  const last = group[group.length - 1];
  const labels = group.flatMap((g) => g.labels);
  const groupUsd = group.reduce((s, g) => (g.mesDollars === null || s === null ? null : s + g.mesDollars), 0);
  const samePoints = group.every((g) => g.pointsPerContract === group[0].pointsPerContract);
  const headline = samePoints
    ? `${fmtPoints(group[0].pointsPerContract)} pts${labels.length > 1 ? " each" : ""} (${fmtUsd(groupUsd)} MES)`
    : `${fmtUsd(groupUsd)} MES`;
  const title = `PAPER EXIT ${labels.join("+")} ${dir}: ${headline}`;
  const lines = [`Strategy 1 PAPER ${dir} exit (entry ${fmtPrice(entryPrice)})`];
  for (const g of group) {
    lines.push(
      `${g.labels.join("+")} @ ${fmtPrice(g.price)} - ${g.reason}: ${fmtPoints(g.pointsPerContract)} pts/contract, ${fmtUsd(g.mesDollars)} MES`
    );
  }
  if (last.remainingAfter > 0) {
    const openLabels = Array.from({ length: Math.max(0, originalQty - last.exitedCountAfter) }, (_, i) => `P${last.exitedCountAfter + i + 1}`);
    const openText = openLabels.length === last.remainingAfter ? `${openLabels.join(", ")} (${last.remainingAfter} contract${last.remainingAfter === 1 ? "" : "s"})` : `${last.remainingAfter} contract${last.remainingAfter === 1 ? "" : "s"}`;
    lines.push(`Still open: ${openText}, ${remainingStop(trade, last).text}`);
  } else {
    const upTo = allExits.slice(0, allExits.indexOf(last) + 1);
    const totalPts = upTo.reduce((s, g) => (g.pointsPerContract === null || s === null ? null : s + g.pointsPerContract * g.qty), 0);
    const totalUsd = totalPts === null ? null : totalPts * MES_DOLLARS_PER_POINT;
    lines.push(`Trade closed. Total: ${fmtPoints(totalPts)} pts, ${fmtUsd(totalUsd)} MES (all contracts)`);
  }
  // Journal ts = when Engine 8 processed the exit, not the 1-minute bar time.
  lines.push(`Processed: ${fmtAz(last.ts)}`);
  return { title, message: lines.join("\n") };
}

// Every alertable event across the Strategy 1 PAPER trades, oldest first.
// Each item carries the ledger keys it covers (a combined exit covers several).
// isSent(key): exits already alerted are left out BEFORE grouping, so a later
// exit is never merged into (and never re-sends) an alert already delivered.
export function collectPaperTradeAlerts(trades, { isSent = () => false } = {}) {
  const items = [];
  for (const trade of Array.isArray(trades) ? trades : []) {
    if (!isStrategy1PaperTrade(trade)) continue;
    const tradeId = text(trade.tradeId);
    if (num(trade?.entry?.price) !== null && text(trade?.entry?.time)) {
      items.push({ kind: "ENTRY", tradeId, ts: text(trade.entry.time), keys: [`${tradeId}|ENTRY`], trade });
    }
    const exits = describeExits(trade);
    const keyOf = (g) => `${tradeId}|EXIT|${g.eventId}`;
    const pending = exits.filter((g) => !isSent(keyOf(g)));
    let i = 0;
    while (i < pending.length) {
      const firstMs = Date.parse(pending[i].ts);
      const group = [pending[i]];
      while (i + group.length < pending.length) {
        const nextMs = Date.parse(pending[i + group.length].ts);
        if (!Number.isFinite(firstMs) || !Number.isFinite(nextMs) || Math.abs(nextMs - firstMs) > COMBINE_WINDOW_MS) break;
        group.push(pending[i + group.length]);
      }
      items.push({ kind: "EXIT", tradeId, ts: group[group.length - 1].ts, firstTs: group[0].ts, keys: group.map(keyOf), group, exits, trade });
      i += group.length;
    }
  }
  items.sort((a, b) => (Date.parse(a.ts) || 0) - (Date.parse(b.ts) || 0) || (a.kind === "ENTRY" ? -1 : 1));
  return items;
}

// ---------------------------------------------------------------------------
// Engine 6 approval alerts (owner request Nov 29, 2026). Read from the ES
// strategy snapshot the scheduler writes each cycle; one alert per approved
// candidate. Same decisions the Engine 8 adapter treats as approval.
export const ENGINE6_ALLOW_DECISIONS = new Set(["FAST_INTRADAY_PAPER_ALLOW", "PAPER_ALLOW"]);

export function collectApprovalAlerts(snapshot) {
  const st = snapshot?.strategies?.[STRATEGY_ID];
  const perm = st?.permission;
  const paper = perm?.paper || {};
  // Match what the Engine 8 adapter reads: paper.decision, paper.allowed, paper.direction.
  const decision = upper(paper.decision);
  if (!st || paper.allowed !== true || !ENGINE6_ALLOW_DECISIONS.has(decision)) return [];
  if (upper(perm?.symbol || SYMBOL) !== SYMBOL) return [];
  const candidateId = text(perm?.candidateId || st?.engine9OfficialManagementPlan?.candidateId);
  const dir = upper(paper.direction || perm?.direction || st?.engine9OfficialManagementPlan?.direction);
  if (!candidateId || !["LONG", "SHORT"].includes(dir)) return [];
  const ts = text(perm?.snapshotTime || perm?.asOf || snapshot?.now || snapshot?.generatedAt);
  return [{
    kind: "APPROVAL",
    tradeId: candidateId,
    ts,
    keys: [`APPROVAL|${candidateId}|${dir}`],
    approval: {
      direction: dir,
      decision,
      // Live strategy snapshot has no top-level price; use the same sources the Replay archiver uses.
      price: [
        snapshot?.currentPrice, snapshot?.price, st?.currentPrice, st?.price,
        st?.engine26LocationCandidate?.currentPrice, st?.engine27TraderDecision?.currentPrice,
        st?.engine27IntradayDecision?.currentPrice, st?.confluence?.price,
        st?.context?.meta?.current_price, st?.context?.meta?.currentPrice,
      ].map(num).find((v) => v !== null) ?? null,
      engine8Status: text(st?.engine8PaperOrder?.status),
      plan: st?.engine9OfficialManagementPlan || null,
      geometry: st?.engine26ProposedGeometry || null,
      setupType: text(perm?.setupType),
    },
  }];
}

export function buildApprovalAlert(item) {
  const a = item.approval;
  const plan = a.plan || {};
  const geo = a.geometry || {};
  const entry = num(plan.officialEntryPrice ?? geo.proposedEntryPrice);
  const stop = num(plan.officialStopPrice ?? geo.proposedStopPrice);
  const targets = Array.isArray(plan.officialTargets) && plan.officialTargets.length
    ? plan.officialTargets.map((t) => num(t?.price)).filter((v) => v !== null)
    : [geo.target1Price, geo.target2Price, geo.target3Price].map(num).filter((v) => v !== null);
  const lines = [
    `Engine 6 approved a ${a.direction} Strategy 1 PAPER trade.`,
    a.price !== null ? `Price now: ${fmtPrice(a.price)}` : null,
    entry !== null ? `Plan: entry ${fmtPrice(entry)}${stop !== null ? ` | stop ${fmtPrice(stop)}` : ""}` : "Plan: waiting for Engine 9",
    targets.length ? `Targets: ${targets.map((t, i) => `P${i + 1} ${fmtPrice(t)}`).join(" | ")}` : null,
    "Engine 8 will try to place the limit order. The TRADE TAKEN alert confirms the fill; if none comes, check why.",
    `Seen approved: ${fmtAz(item.ts)}`,
  ].filter(Boolean);
  return { title: `ENGINE 6 APPROVED: ${a.direction} ES (Strategy 1 PAPER)`, message: lines.join("\n") };
}

export function buildAlert(item) {
  if (item.kind === "APPROVAL") return buildApprovalAlert(item);
  return item.kind === "ENTRY" ? buildEntryAlert(item.trade) : buildExitAlert(item.trade, item.group, item.exits);
}

export async function runPaperTradeAlerts({
  trades = [],
  snapshot = null,
  journalOk = true,
  now = Date.now(),
  env = process.env,
  ledgerPath = defaultLedgerPath(env),
  send = sendPushover,
  pushoverEnabled = pushoverConfig().enabled,
  writeLedger = writePaperTradeAlertLedger,
  log = (line) => console.error(line),
} = {}) {
  if (String(env.PAPER_TRADE_ALERTS_ENABLED || "") !== "1") {
    return { ok: true, sent: 0, skipped: "PAPER_TRADE_ALERTS_DISABLED" };
  }
  if (!pushoverEnabled) {
    return { ok: true, sent: 0, skipped: "PUSHOVER_DISABLED" };
  }
  const maxAgeMs = envInt(env, "PAPER_TRADE_ALERTS_MAX_AGE_MIN", DEFAULT_MAX_AGE_MIN, 5, 24 * 60) * 60 * 1000;
  const maxPerRun = envInt(env, "PAPER_TRADE_ALERTS_MAX_PER_RUN", DEFAULT_MAX_PER_RUN, 1, 20);

  const lock = acquirePaperTradeAlertLock(ledgerPath, { nowMs: now });
  if (!lock.ok) return { ok: lock.reason === "LOCKED", sent: 0, skipped: lock.reason, error: lock.error };

  try {
    const read = readPaperTradeAlertLedger(ledgerPath);
    let ledger = read.ledger;
    const items = [
      ...collectApprovalAlerts(snapshot),
      ...collectPaperTradeAlerts(trades, { isSent: (k) => Boolean(ledger.sent[k]) }),
    ].sort((a, b) => (Date.parse(a.ts) || 0) - (Date.parse(b.ts) || 0));
    const recordedAtUtc = new Date(now).toISOString();
    const mark = (item, status) => {
      for (const key of item.keys) ledger.sent[key] = { status, tradeId: item.tradeId, eventTs: item.ts, recordedAtUtc };
    };

    // A corrupt ledger cannot prove what was sent: mark everything seen and
    // send nothing this run, rather than risk duplicates.
    if (read.status === "CORRUPT" && !journalOk) {
      // Cannot baseline entry/exit keys without the journal: leave the corrupt
      // ledger for the next good run to baseline everything.
      return { ok: false, sent: 0, ledgerStatus: "CORRUPT", skipped: "JOURNAL_UNAVAILABLE_FOR_BASELINE" };
    }
    if (read.status === "CORRUPT") {
      for (const item of items) mark(item, "BASELINED_AFTER_CORRUPT_LEDGER");
      const w = writeLedger(ledgerPath, ledger, now);
      return { ok: w.ok, sent: 0, baselined: items.length, ledgerStatus: "CORRUPT", error: w.ok ? undefined : w.error };
    }

    const results = [];
    let sent = 0;
    let stale = 0;
    let changed = false;
    let ledgerSaveFailed = null;

    // Prove the ledger can be saved BEFORE the first send of this run. If the
    // disk is read-only or full, send nothing (avoids one duplicate per cycle).
    if (items.some((item) => !item.keys.every((k) => ledger.sent[k]))) {
      const probe = writeLedger(ledgerPath, ledger, now);
      if (!probe.ok) {
        const error = probe.error || "ledger_write_failed";
        try { log(`[paper-trade-alerts] ledger not writable; sending nothing this run: ${error}`); } catch { /* diagnostic only */ }
        for (const item of items) {
          if (!item.keys.every((k) => ledger.sent[k])) {
            results.push({ kind: item.kind, tradeId: item.tradeId, status: "HELD_LEDGER_NOT_WRITABLE" });
          }
        }
        return { ok: false, sent: 0, stale: 0, failed: 0, results, ledgerError: error };
      }
    }
    for (const item of items) {
      if (ledgerSaveFailed) {
        results.push({ kind: item.kind, tradeId: item.tradeId, status: "HELD_LEDGER_SAVE_FAILED" });
        continue;
      }
      if (item.keys.every((k) => ledger.sent[k])) continue;
      const tsMs = Date.parse(item.firstTs || item.ts);
      if (!Number.isFinite(tsMs) || now - tsMs > maxAgeMs) {
        mark(item, "STALE_NOT_SENT");
        stale += 1;
        changed = true;
        continue;
      }
      if (sent >= maxPerRun) {
        results.push({ kind: item.kind, tradeId: item.tradeId, status: "DEFERRED_MAX_PER_RUN" });
        continue;
      }
      let result;
      try {
        const { title, message } = buildAlert(item);
        result = await send({ title, message, url: "https://frye-dashboard.onrender.com/" });
      } catch (error) {
        result = { ok: false, error: String(error?.message || error) };
      }
      if (!result?.ok || result?.skipped) {
        results.push({ kind: item.kind, tradeId: item.tradeId, status: "SEND_FAILED_WILL_RETRY", error: result?.error || result?.skipped || "send_failed" });
        continue;
      }
      mark(item, "SENT");
      sent += 1;
      // Persist after every send so a killed run cannot resend this event.
      const w = writeLedger(ledgerPath, ledger, now);
      results.push({ kind: item.kind, tradeId: item.tradeId, status: "SENT", ledgerWrite: w.ok ? "OK" : w.error });
      changed = !w.ok;
      if (!w.ok) {
        // Cannot prove what was sent: stop for this run rather than risk a
        // string of duplicates. Unsent events stay pending for the next run.
        ledgerSaveFailed = w.error || "ledger_write_failed";
        try { log(`[paper-trade-alerts] ledger save failed after send; holding remaining alerts this run: ${ledgerSaveFailed}`); } catch { /* diagnostic only */ }
      }
    }

    const pruned = prunePaperTradeAlertLedger(ledger, now);
    ledger = pruned.ledger;
    let ledgerError;
    if (changed || pruned.removed > 0 || read.status === "MISSING") {
      const w = writeLedger(ledgerPath, ledger, now);
      if (!w.ok) ledgerError = w.error;
    }
    if (ledgerSaveFailed && !ledgerError) ledgerError = ledgerSaveFailed;
    const failed = results.filter((r) => r.status === "SEND_FAILED_WILL_RETRY").length;
    return { ok: failed === 0 && !ledgerError, sent, stale, failed, results, ledgerError };
  } catch (error) {
    return { ok: false, sent: 0, error: String(error?.message || error) };
  } finally {
    lock.release();
  }
}

async function main() {
  let out;
  try {
    if (String(process.env.PAPER_TRADE_ALERTS_ENABLED || "") !== "1") {
      out = { ok: true, sent: 0, skipped: "PAPER_TRADE_ALERTS_DISABLED" };
    } else {
      const { listTrades } = await import("../logic/journal/tradeJournalStore.js");
      const listed = await listTrades({ symbol: SYMBOL, strategyId: STRATEGY_ID, accountMode: "PAPER" });
      let snapshot = null;
      try {
        const snapPath = process.env.PAPER_TRADE_ALERTS_SNAPSHOT_FILE ||
          path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "strategy-snapshot-es.json");
        snapshot = JSON.parse(fs.readFileSync(snapPath, "utf8"));
      } catch { snapshot = null; /* approval alerts skipped this run */ }
      out = await runPaperTradeAlerts({
        trades: listed?.ok === true ? listed.trades : [],
        snapshot,
        journalOk: listed?.ok === true,
      });
      if (listed?.ok !== true) out = { ...out, ok: false, journalError: "ENGINE10_JOURNAL_READ_FAILED" };
    }
  } catch (error) {
    out = { ok: false, sent: 0, error: String(error?.message || error) };
  }
  console.log(JSON.stringify({ job: "engine28_watchdog_paper_trade_alerts", observerOnly: true, ...out, evaluatedAt: new Date().toISOString() }));
  // Observer: always exit 0 so nothing upstream can treat an alert problem as a trading failure.
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
