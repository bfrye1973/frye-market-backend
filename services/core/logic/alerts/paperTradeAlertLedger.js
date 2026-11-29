// services/core/logic/alerts/paperTradeAlertLedger.js
//
// Engine 28 Watchdog (#439) — durable dedupe ledger for Strategy 1 PAPER
// entry / exit phone alerts. One key per alerted event, so the same event is
// never sent twice, including across restarts.
//
// Storage: the persistent Render disk (/var/data/replay) when present,
// otherwise the OS temp dir (never the repo). Files are written 0600 with an
// atomic temp-file rename. A small lock file stops two alert runs from
// overlapping.
//
// This module has no trading, order or Journal authority.

import fs from "fs";
import os from "os";
import path from "path";

const PERSISTENT_DIR = "/var/data/replay";
const LEDGER_NAME = "engine28-paper-trade-alerts-ledger.json";
export const LEDGER_VERSION = 1;
export const DEFAULT_LOCK_STALE_MS = 150 * 1000;
export const DEFAULT_PRUNE_DAYS = 30;

export function defaultLedgerPath(env = process.env) {
  const explicit = String(env.PAPER_TRADE_ALERTS_LEDGER_FILE || "").trim();
  if (explicit) return explicit;
  const dir = fs.existsSync(PERSISTENT_DIR) ? PERSISTENT_DIR : os.tmpdir();
  return path.join(dir, LEDGER_NAME);
}

function emptyLedger() {
  return { version: LEDGER_VERSION, sent: {}, updatedAtUtc: null };
}

// Returns { status: "OK" | "MISSING" | "CORRUPT", ledger }.
// CORRUPT means the file exists but cannot be trusted; the caller must not
// resend old events on the strength of an empty ledger.
export function readPaperTradeAlertLedger(filePath) {
  try {
    if (!fs.existsSync(filePath)) return { status: "MISSING", ledger: emptyLedger() };
    const json = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!json || typeof json !== "object" || !json.sent || typeof json.sent !== "object") {
      return { status: "CORRUPT", ledger: emptyLedger() };
    }
    return {
      status: "OK",
      ledger: { version: LEDGER_VERSION, sent: { ...json.sent }, updatedAtUtc: json.updatedAtUtc ?? null },
    };
  } catch {
    return { status: "CORRUPT", ledger: emptyLedger() };
  }
}

export function writePaperTradeAlertLedger(filePath, ledger, nowMs = Date.now()) {
  const tempPath = `${filePath}.tmp-${process.pid}-${nowMs}`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const body = { ...ledger, version: LEDGER_VERSION, updatedAtUtc: new Date(nowMs).toISOString() };
    fs.writeFileSync(tempPath, JSON.stringify(body, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    fs.chmodSync(tempPath, 0o600);
    fs.renameSync(tempPath, filePath);
    return { ok: true };
  } catch (error) {
    try { fs.unlinkSync(tempPath); } catch { /* nothing to clean */ }
    return { ok: false, error: String(error?.message || error) };
  }
}

// Drops keys older than pruneDays. Safe because events older than the alert
// max-age window are never sent anyway.
export function prunePaperTradeAlertLedger(ledger, nowMs = Date.now(), pruneDays = DEFAULT_PRUNE_DAYS) {
  const cutoff = nowMs - pruneDays * 24 * 60 * 60 * 1000;
  const sent = {};
  let removed = 0;
  for (const [key, value] of Object.entries(ledger?.sent || {})) {
    const ms = Date.parse(value?.recordedAtUtc || "");
    if (Number.isFinite(ms) && ms < cutoff) { removed += 1; continue; }
    sent[key] = value;
  }
  return { ledger: { ...ledger, sent }, removed };
}

// Exclusive lock file. A lock older than staleMs is from a killed run and is
// taken over. Assumes a single backend instance on one disk (Render today):
// the stale-lock takeover is not race-proof across several hosts, and the
// launcher already keeps at most one run in flight per process.
export function acquirePaperTradeAlertLock(filePath, { nowMs = Date.now(), staleMs = DEFAULT_LOCK_STALE_MS } = {}) {
  const lockPath = `${filePath}.lock`;
  try {
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  } catch { /* open below reports the real error */ }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockPath, "wx", 0o600);
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date(nowMs).toISOString() }));
      fs.closeSync(fd);
      return { ok: true, release: () => { try { fs.unlinkSync(lockPath); } catch { /* already gone */ } } };
    } catch (error) {
      if (error?.code !== "EEXIST") return { ok: false, reason: "LOCK_ERROR", error: String(error?.message || error) };
      let ageMs = 0;
      // Wall clock, not the caller's (possibly simulated) time: mtime is wall clock.
      try { ageMs = Date.now() - fs.statSync(lockPath).mtimeMs; } catch { continue; }
      if (ageMs < staleMs) return { ok: false, reason: "LOCKED" };
      try { fs.unlinkSync(lockPath); } catch { /* raced; retry once */ }
    }
  }
  return { ok: false, reason: "LOCKED" };
}
