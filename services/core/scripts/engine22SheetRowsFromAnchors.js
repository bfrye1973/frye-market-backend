#!/usr/bin/env node
// Engine 22 Recorder: turn owner anchors into Master Sheet "[Degree] History" rows (A:F).
// Columns: A Model/Source · B Wave/Anchor · C Date (AZ) · D Time (AZ) · E ES Price · F Evidence/Status
// PRINTS rows as JSON only. It never calls Google. The Engine 22 Manager appends the rows
// with the Sheets connector (append only, never edit an existing row, read back after writing).
// Research only: noExecution, noPermissionCreated.
//
// Usage:
//   node services/core/scripts/engine22SheetRowsFromAnchors.js [--since YYYY-MM-DD] [--file anchors.json] [--existing existing.json]
// --existing: JSON object {"<Tab name>": [[A,B,C,D,E,F], ...]} of rows already in the sheet;
//             a row is skipped if that tab already has it (same decision date in column A plus same
//             anchor date, HH:MM and price; or a row this script wrote for the same anchor id and column A).
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";

export const SHEET_HISTORY_COLUMNS = ["Model / Source", "Wave / Anchor", "Date (AZ)", "Time (AZ)", "ES Price", "Evidence / Status"];
export const SCANNER_LABEL = "SCANNER PROPOSAL / UNCONFIRMED";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const historyTabFor = degree => `${degree.charAt(0).toUpperCase()}${degree.slice(1)} History`;

export function modelLabel(anchor) {
  const d = anchor.decisionDate;
  switch (anchor.status) {
    case "OWNER_APPROVED": return `${d} OWNER DECISION`;
    case "CANDIDATE": return `${d} OWNER RESEARCH / PENDING PRICE BASIS`;
    case "PENDING_OWNER_CONFIRMATION": return `${d} OWNER RESEARCH / PENDING OWNER CONFIRMATION`;
    case "SUPERSEDED": return `${d} OWNER DECISION (SUPERSEDED)`;
    case "SCANNER_PROPOSAL": return `${d} ${SCANNER_LABEL}`;
    default: return `${d} ${anchor.status}`;
  }
}

export function evidenceText(anchor) {
  const head = anchor.status === "SCANNER_PROPOSAL" ? SCANNER_LABEL : `${anchor.basis} / ${anchor.status}`;
  const parts = [head];
  if (anchor.note) parts.push(anchor.note);
  if (anchor.replaces !== undefined) parts.push(`Replaces ${anchor.replaces}.`);
  if (anchor.supersededBy) parts.push(`Superseded by ${anchor.supersededBy}.`);
  for (const flag of anchor.reviewFlags ?? []) parts.push(`REVIEW: ${flag}`);
  parts.push(`Source: ${anchor.source}`);
  parts.push(`anchor ${anchor.id}`);
  return parts.join(" · ");
}

export function anchorToRow(anchor) {
  return {
    tab: historyTabFor(anchor.degree),
    anchorId: anchor.id,
    values: [
      modelLabel(anchor),
      anchor.wave,
      anchor.dateAz ?? "UNKNOWN",
      anchor.timeAz ?? "UNKNOWN",
      anchor.price,
      evidenceText(anchor),
    ],
  };
}

const norm = v => String(v ?? "").replace(/,/g, "").trim().toUpperCase();
const normPrice = v => { const n = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(n) ? String(n) : norm(v); };
// Sheet times vary ("8:00", "12:00 AZ", "12:30 (CONFIRM AM/PM)"): compare HH:MM only.
// Blank, "—", "-" and "UNKNOWN" all mean an unknown time.
const normTime = v => {
  const m = String(v ?? "").match(/(\d{1,2}):(\d{2})/);
  if (m) return `${m[1].padStart(2, "0")}:${m[2]}`;
  const t = norm(v);
  return ["", "—", "-", "UNKNOWN"].includes(t) ? "UNKNOWN" : t;
};
const decisionPrefix = a => { const m = String(a ?? "").match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : ""; };
// Match on: same tab, same decision date (column A prefix), same anchor date, time and price.
// This recognises rows already written by hand on the decision day even if their wording differs.
const pointKey = (tab, v) => [tab, decisionPrefix(v[0]), norm(v[2]), normTime(v[3]), normPrice(v[4])].join("|");
// Rows written by this script carry "anchor <id>" in column F; match on tab + id + column A (status + date).
const idKey = (tab, v) => { const m = String(v[5] ?? "").match(/anchor (\S+)$/); return m ? [tab, m[1], norm(v[0])].join("|") : null; };

// Pure: anchors -> History rows. Never mutates its input.
export function sheetRowsFromAnchors(anchors, {since = null, existingRowsByTab = null, statuses = null} = {}) {
  if (!Array.isArray(anchors)) throw new TypeError("anchors must be an array");
  if (since !== null && !DATE_RE.test(String(since))) throw new RangeError("since must be YYYY-MM-DD");
  const existing = new Set();
  for (const [tab, rows] of Object.entries(existingRowsByTab ?? {})) {
    for (const r of rows ?? []) {
      if (!Array.isArray(r)) continue;
      existing.add(pointKey(tab, r));
      const k = idKey(tab, r);
      if (k) existing.add(k);
    }
  }
  const out = [];
  for (const anchor of anchors) {
    if (since !== null && !(String(anchor.decisionDate) >= since)) continue;
    if (statuses && !statuses.includes(anchor.status)) continue;
    const row = anchorToRow(anchor);
    const keys = [pointKey(row.tab, row.values), idKey(row.tab, row.values)];
    if (keys.some(k => existing.has(k))) continue;
    keys.forEach(k => existing.add(k));
    out.push(row);
  }
  return out;
}

export function parseArgs(argv) {
  const opts = {since: null, file: DEFAULT_OWNER_ANCHORS_FILE, existing: null};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--since") opts.since = argv[++i] ?? null;
    else if (a === "--file") opts.file = argv[++i];
    else if (a === "--existing") opts.existing = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

export function runCli(argv, {log = s => process.stdout.write(s + "\n")} = {}) {
  const opts = parseArgs(argv);
  const loaded = loadOwnerAnchors({filePath: opts.file});
  // Fail closed: never produce sheet rows from a missing or invalid anchor file.
  if (!loaded.valid) {
    log(JSON.stringify({ok: false, anchorSource: loaded.source, errors: loaded.errors, rows: []}, null, 2));
    return 1;
  }
  const existingRowsByTab = opts.existing ? JSON.parse(readFileSync(opts.existing, "utf8")) : null;
  const rows = sheetRowsFromAnchors(loaded.anchors, {since: opts.since, existingRowsByTab});
  log(JSON.stringify({
    ok: true, anchorSource: loaded.source, since: opts.since, columns: SHEET_HISTORY_COLUMNS,
    rowCount: rows.length, rows, appendOnly: true, noGoogleWrite: true, noExecution: true, noPermissionCreated: true,
  }, null, 2));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { process.exitCode = runCli(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 2; }
}
