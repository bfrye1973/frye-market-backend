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
//             a row is skipped only if that tab already has the same content (wave core label, date,
//             HH:MM, price and status). Any changed value or status is a new row plus a `mismatches`
//             entry. Anchors with timeConflict: true are listed in `skipped`, never synced.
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
// Wave wording varies between hand-written and generated rows ("W1 low — wick low (supersedes row 26)"
// vs "W1 low (wick)"): compare the core label = text without parentheses, cut at the first dash.
export const waveCore = v => norm(String(v ?? "").replace(/\([^)]*\)/g, " ").split(/\s[—–-]\s/)[0]).replace(/\s+/g, " ").trim();
// Status class of an existing Sheet row, read from column A (and the generated F head).
export function sheetRowStatus(v) {
  const a = norm(v[0]), f = norm(v[5]);
  if (a.includes("SCANNER PROPOSAL") || f.startsWith("SCANNER PROPOSAL")) return "SCANNER_PROPOSAL";
  if (a.includes("SUPERSEDED") || f.includes("/ SUPERSEDED ·")) return "SUPERSEDED";
  if (a.includes("PENDING OWNER CONFIRMATION")) return "PENDING_OWNER_CONFIRMATION";
  if (a.includes("RESEARCH") || a.includes("CANDIDATE") || f.includes("/ CANDIDATE ·")) return "CANDIDATE";
  if (a.includes("OWNER DECISION") || a.includes("OWNER APPROVED") || f.includes("/ OWNER_APPROVED ·")) return "OWNER_APPROVED";
  return "UNKNOWN";
}
const pointKey = (tab, v) => [tab, waveCore(v[1]), norm(v[2]), normTime(v[3]), normPrice(v[4])].join("|");
// Full row content: wave, date, time, price AND status. Any change to one of them is a new row.
const contentKey = (tab, v, status) => `${pointKey(tab, v)}|${status}`;
// Rows written by this script carry "anchor <id>" at the end of column F.
const rowAnchorId = v => { const m = String(v[5] ?? "").match(/anchor ([a-z0-9-]+)$/); return m ? m[1] : null; };
const FIELDS = [["wave", 1, waveCore], ["dateAz", 2, norm], ["timeAz", 3, normTime], ["price", 4, normPrice]];

// Pure: anchors (+ rows already in the Sheet) -> append plan. Never mutates input, never edits a row.
// rows:       new History rows to APPEND.
// mismatches: existing Sheet rows that disagree with the file (status or value). A new row is
//             appended for each; the old row is left as is (append-only record of the change).
// skipped:    anchors not synced (timeConflict: true) until the owner resolves them.
export function planSheetSync(anchors, {since = null, existingRowsByTab = null, statuses = null} = {}) {
  if (!Array.isArray(anchors)) throw new TypeError("anchors must be an array");
  if (since !== null && !DATE_RE.test(String(since))) throw new RangeError("since must be YYYY-MM-DD");
  const contents = new Set(), byPoint = new Map(), byId = new Map();
  const index = (tab, values, rowIndex) => {
    const status = sheetRowStatus(values);
    contents.add(contentKey(tab, values, status));
    const ref = {tab, rowIndex, values, status};
    byPoint.set(pointKey(tab, values), ref); // latest row wins
    const id = rowAnchorId(values);
    if (id) byId.set(`${tab}|${id}`, ref);
  };
  for (const [tab, rows] of Object.entries(existingRowsByTab ?? {})) {
    (rows ?? []).forEach((r, i) => { if (Array.isArray(r)) index(tab, r, i); });
  }
  const rows = [], mismatches = [], skipped = [];
  for (const anchor of anchors) {
    if (since !== null && !(String(anchor.decisionDate) >= since)) continue;
    if (statuses && !statuses.includes(anchor.status)) continue;
    if (anchor.timeConflict === true) { skipped.push({anchorId: anchor.id, reason: "TIME_CONFLICT_OWNER_TO_CONFIRM"}); continue; }
    const row = anchorToRow(anchor);
    if (contents.has(contentKey(row.tab, row.values, anchor.status))) continue; // already recorded
    const ref = byPoint.get(pointKey(row.tab, row.values)) ?? byId.get(`${row.tab}|${anchor.id}`) ?? null;
    if (ref) {
      const differs = FIELDS.filter(([, i, f]) => f(ref.values[i]) !== f(row.values[i])).map(([name]) => name);
      if (ref.status !== anchor.status) differs.push("status");
      mismatches.push({
        anchorId: anchor.id, tab: row.tab, kind: differs.includes("status") && differs.length === 1 ? "STATUS_DIFFERS" : "VALUE_CHANGED",
        fields: differs, sheetStatus: ref.status, fileStatus: anchor.status,
        sheetRowIndex: ref.rowIndex, sheetRow: ref.values, action: "APPEND_NEW_ROW_NEVER_EDIT",
      });
    }
    rows.push(row);
    index(row.tab, row.values, null);
  }
  return {rows, mismatches, skipped};
}

// Rows only (see planSheetSync for mismatches and skipped anchors).
export function sheetRowsFromAnchors(anchors, opts = {}) {
  return planSheetSync(anchors, opts).rows;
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
  const {rows, mismatches, skipped} = planSheetSync(loaded.anchors, {since: opts.since, existingRowsByTab});
  log(JSON.stringify({
    ok: true, anchorSource: loaded.source, since: opts.since, columns: SHEET_HISTORY_COLUMNS,
    rowCount: rows.length, rows, mismatches, skipped, appendOnly: true, noGoogleWrite: true, noExecution: true, noPermissionCreated: true,
  }, null, 2));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { process.exitCode = runCli(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 2; }
}
