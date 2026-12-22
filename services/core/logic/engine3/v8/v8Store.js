// Engine 3 v8 — what is kept on the server disk (never the repo):
//   ledger.json       the GO ledger: every GO that formed (LIVE), was born dead (BLOCKED) or ended (ENDED). This is how
//                     "a GO counts only at the moment it forms" survives between snapshot cycles. Losing it is safe:
//                     an earlier GO then reads "not seen live when it formed" and stays dead (never revived).
//   day/YYYY-MM-DD.jsonl  one line per change (call, GO, entry OK, negotiation, cage verdict per side) for the daily review.
// Never throws into the caller.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AFTER_CLOSE_KIND, lastTradeFrom } from "./afterClose.js";

const PERSISTENT = "/var/data/replay";
const KEEP_DAYS = 7;
export const azDate = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(0, 10);

export function v8Dir(env = process.env) {
  const explicit = String(env.ENGINE3_V8_DIR || "").trim();
  if (explicit) return explicit;
  return path.join(fs.existsSync(PERSISTENT) ? PERSISTENT : os.tmpdir(), "engine3", "v8");
}

/** The ledger (entries from the last 7 days, plus the last closed trade's midline state). [] when missing or unreadable. */
export function readLedger(dir, nowMs = Date.now()) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, "ledger.json"), "utf8"));
    const cut = nowMs - KEEP_DAYS * 86400e3;
    const all = (Array.isArray(j?.entries) ? j.entries : []).filter((e) => e && e.key);
    // the last closed trade's midline state has no time limit (afterClose.js): kept until a newer trade closes
    const lastClose = Math.max(...all.filter((e) => e.kind === AFTER_CLOSE_KIND).map((e) => Number(e.startMs)));
    return all.filter((e) => Number(e.startMs) >= cut || (e.kind === AFTER_CLOSE_KIND && Number(e.startMs) === lastClose));
  } catch { return []; }
}

/** Append updates; the latest entry per key wins on read (an ENDED after a LIVE). Atomic write. */
export function appendLedger(dir, updates, nowMs = Date.now()) {
  if (!Array.isArray(updates) || !updates.length) return true;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const entries = [...readLedger(dir, nowMs), ...updates];
    const tmp = path.join(dir, `ledger.${process.pid}.${nowMs}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify({ updatedAtMs: nowMs, entries }));
    fs.renameSync(tmp, path.join(dir, "ledger.json"));
    return true;
  } catch (err) {
    console.error("[E3 V8 LEDGER WRITE ERROR]", err?.message || err);
    return false;
  }
}

/** The last Strategy 1 PAPER trade from the journal file (read only). A broken file is "not read"; the journal's own reader turns it into an empty list. */
export function readLastPaperTrade(file, { symbol, strategyId }) {
  try {
    if (!fs.existsSync(file)) return { read: true, trade: null, missing: true };
    const all = JSON.parse(fs.readFileSync(file, "utf8")), up = (x) => String(x ?? "").trim().toUpperCase();
    if (!Array.isArray(all)) return { read: false, trade: null };
    return lastTradeFrom(all.filter((t) => up(t?.symbol) === up(symbol) && t?.strategyId === strategyId && up(t?.accountMode) === "PAPER"));
  } catch { return { read: false, trade: null }; }
}

/** Latest entry per key (what decideV8 reads). */
export function ledgerForDecision(entries) {
  const m = new Map();
  for (const e of entries) m.set(e.key, e);
  return [...m.values()];
}

/** The compact state compared between cycles for the day log. */
export function stateKey(record) {
  return JSON.stringify({
    zone: record?.zone?.id ?? null, call: record?.call ?? null, go: record?.go?.key ?? null, entryOk: record?.entryOk === true,
    negotiating: record?.facts?.zoneRead?.negotiating === true, healthy: record?.healthy === true,
    allowed: record?.allowedCalls ?? null, ai: record?.cage?.aiExceptionCalls ?? [],
  });
}

/** Write one day-log line when the state changed since the last line. */
export function logChange(dir, record, nowMs = Date.now()) {
  try {
    const dayDir = path.join(dir, "day");
    fs.mkdirSync(dayDir, { recursive: true });
    const file = path.join(dayDir, `${azDate(nowMs)}.jsonl`);
    const key = stateKey(record);
    let lastKey = null;
    try { const lines = fs.readFileSync(file, "utf8").trim().split("\n"); lastKey = JSON.parse(lines.at(-1))?.key ?? null; } catch { lastKey = null; }
    if (lastKey === key) return false;
    fs.appendFileSync(file, JSON.stringify({ atMs: nowMs, at: new Date(nowMs).toISOString(), key, call: record?.call, go: record?.go ?? null,
      entryOk: record?.entryOk, reasons: record?.reasons ?? [], zone: record?.zone ?? null, ledgerUpdates: record?.ledgerUpdates ?? [] }) + "\n");
    return true;
  } catch { return false; }
}

export function readDay(dir, date) {
  try { return fs.readFileSync(path.join(dir, "day", `${date}.jsonl`), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}
