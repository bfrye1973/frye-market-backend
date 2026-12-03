// Engine 22 Scorer (A2, issue #455): append-only JSONL forecast ledger for Fib level scores.
// Only FINAL outcomes are written, once per (record id, config hash). Existing lines are never
// rewritten or deleted. Pending outcomes are recomputed on each run and never stored.
// Default path is on the Render disk next to the other Engine 22 state; nothing goes to GitHub.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const LEDGER_SCHEMA = "engine22.scorer.ledger.v1";
export const DEFAULT_LEDGER_PATH = process.env.ENGINE22_FIB_SCORE_LEDGER_PATH || "/var/data/replay/engine22-fib-score-ledger.jsonl";

export function configHash(config) {
  return crypto.createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 12);
}

export function readLedger(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const out = [];
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r && r.schema === LEDGER_SCHEMA) out.push(r); } catch { /* a bad line is skipped, never repaired */ }
  }
  return out;
}

const ledgerKey = r => `${r.kind}|${r.recordId}|${r.configHash}`;

/** Append new final records; returns {appended, skipped}. Never rewrites existing lines. */
export function appendFinalRecords(filePath, records, {nowIso = new Date().toISOString(), dryRun = false} = {}) {
  const existing = new Set(readLedger(filePath).map(ledgerKey));
  const fresh = [];
  for (const r of records) {
    if (!r || !r.final) continue;
    const rec = {schema: LEDGER_SCHEMA, recordedAtUtc: nowIso, ...r};
    const k = ledgerKey(rec);
    if (existing.has(k)) continue;
    existing.add(k);
    fresh.push(rec);
  }
  if (!dryRun && fresh.length) {
    fs.mkdirSync(path.dirname(filePath), {recursive: true});
    fs.appendFileSync(filePath, fresh.map(r => JSON.stringify(r)).join("\n") + "\n");
  }
  return {appended: fresh.length, skipped: records.filter(r => r && r.final).length - fresh.length, records: fresh};
}
