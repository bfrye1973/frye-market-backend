#!/usr/bin/env node
// Engine 22 Recorder: turn owner anchors into Master Sheet "[Degree] History" rows (A:F).
// Columns: A Model/Source · B Wave/Anchor · C Date (AZ) · D Time (AZ) · E ES Price · F Evidence/Status
// PRINTS rows as JSON only. It never calls Google. The Engine 22 Manager appends the rows
// with the Sheets connector (append only, never edit an existing row, read back after writing).
// Research only: noExecution, noPermissionCreated.
//
// Usage:
//   node services/core/scripts/engine22SheetRowsFromAnchors.js [--since YYYY-MM-DD] [--file anchors.json] [--existing existing.json] [--transitions ownerTransitions.json]
// --existing: JSON object {"<Tab name>": [[A,B,C,D,E,F], ...]} of rows already in the sheet;
//             or {"<Tab name>": {"startRow": <live row of first entry>, "rows": [...]}}. Each anchor is
//             compared with the LATEST row for its point; see planSheetSync. Mismatches carry `sheetRow`
//             (1-based live row) and `arrayIndex`. Anchors with timeConflict: true are in `skipped`.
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
// Wave wording varies between hand-written and generated rows ("Micro W1 low — wick (= Minor W2 low)",
// "W1 starting low", "W1 low (wick)"). Canonical label: drop parentheses, degree names and the words
// starting/ending/start/end; keep a sub-wave after a dash ("W2 — A ending low" -> "W2 A LOW") but drop
// commentary after a dash ("W1 low — wick low" -> "W1 LOW").
const DEGREE_WORDS = /\b(PRIMARY|INTERMEDIATE|MINOR|MINUTE|SUBMINUTE|MICRO|SUBMICRO)\b/g;
const FILLER_WORDS = /\b(STARTING|ENDING|START|END)\b/g;
export const waveCore = v => {
  const parts = norm(String(v ?? "").replace(/\([^)]*\)/g, " ")).split(/\s[—–-]\s/);
  const kept = [parts[0], ...parts.slice(1).filter(p => /^\s*([A-EWXYZ]|W\d)\b/.test(p))];
  return kept.join(" ").replace(DEGREE_WORDS, " ").replace(FILLER_WORDS, " ").replace(/\s+/g, " ").trim();
};
// Dates: 2026-11-25, 11/25/2026, 11-25-2026 -> 2026-11-25. Blank, "—", "UNKNOWN" -> UNKNOWN.
export const normDate = v => {
  const t = norm(v);
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return ["", "—", "-", "UNKNOWN"].includes(t) ? "UNKNOWN" : t;
};
// Status class of an existing Sheet row. Status is read only from explicit labels, never from a
// word that merely appears in the evidence text:
//   1. Column F status prefix "<BASIS> / <STATUS> ·" (rows written by this script and hand rows
//      such as "UNVERIFIED / CANDIDATE · ...").
//   2. Column A labels: SCANNER PROPOSAL, SUPERSEDED, "pending/awaiting/needs/requested ... owner
//      confirmation" (-> PENDING_OWNER_CONFIRMATION), RESEARCH / CANDIDATE.
//   3. Column F standalone "CANDIDATE." token at the start of a sentence (manager rows such as
//      "Owner approved 11/30; ... resolved. CANDIDATE."). "was CANDIDATE in row 23" does not count.
//   4. Column A approval labels: "OWNER DECISION…", "OWNER APPROVED…", or exactly
//      "[date] OWNER CONFIRMATION" / "OWNER CONFIRMED".
const F_STATUS_PREFIX = /^\s*[A-Z][A-Z_ ]*\/\s*(OWNER_APPROVED|CANDIDATE|PENDING_OWNER_CONFIRMATION|SUPERSEDED)\s*(·|$)/;
const PENDING_CONFIRMATION = /\b(PENDING|AWAITING|AWAITS|NEEDS|NEED|REQUESTED|REQUEST|TO CONFIRM|UNCONFIRMED)\b[^]*\bCONFIRM|\bCONFIRM[A-Z]*\b[^]*\b(PENDING|AWAITING|NEEDED|REQUESTED|REQUIRED)\b/;
const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2}\s+)?/;
const F_CANDIDATE_TOKEN = /(^|[.;·]\s+|[.;·]$)CANDIDATE\s*(\.|;|·|$)/;
export function sheetRowStatus(v) {
  const a = norm(v[0]), fRaw = String(v[5] ?? "");
  const head = fRaw.match(F_STATUS_PREFIX);
  if (head) return head[1];
  if (a.includes("SCANNER PROPOSAL") || fRaw.trim().startsWith("SCANNER PROPOSAL")) return "SCANNER_PROPOSAL";
  if (a.includes("SUPERSEDED")) return "SUPERSEDED";
  if (a.includes("CONFIRM") && PENDING_CONFIRMATION.test(a)) return "PENDING_OWNER_CONFIRMATION";
  if (a.includes("RESEARCH") || a.includes("CANDIDATE")) return "CANDIDATE";
  if (F_CANDIDATE_TOKEN.test(fRaw.trim())) return "CANDIDATE";
  const label = a.replace(DATE_PREFIX, "");
  if (/^OWNER (DECISION|APPROVED)\b/.test(label) || /^OWNER CONFIRM(ATION|ED)$/.test(label)) return "OWNER_APPROVED";
  return "UNKNOWN";
}

// Point = same wave label, date, time and price. Near = same date, time and price, any wave label.
const nearKey = (tab, v) => [tab, normDate(v[2]), normTime(v[3]), normPrice(v[4])].join("|");
const pointKey = (tab, v) => `${nearKey(tab, v)}|${waveCore(v[1])}`;
// Rows written by this script carry "anchor <id>" at the end of column F.
const rowAnchorId = v => { const m = String(v[5] ?? "").match(/anchor ([a-z0-9-]+)$/); return m ? m[1] : null; };
const FIELDS = [["wave", 1, waveCore], ["dateAz", 2, normDate], ["timeAz", 3, normTime], ["price", 4, normPrice]];
const later = (a, b) => (!a ? b : !b ? a : (b.arrayIndex > a.arrayIndex ? b : a));

// existingRowsByTab: {"<Tab>": [[A..F], ...]} (assumed read from row 1, header rows included) or
//                    {"<Tab>": {startRow: <live row of the first array entry>, rows: [[A..F], ...]}}.
// Mismatches report `sheetRow` (1-based live Sheet row = startRow + arrayIndex) and `arrayIndex` (0-based).
//
// Pure: anchors (+ rows already in the Sheet) -> append plan. Never mutates input, never edits a row.
// Each anchor is compared with the LATEST Sheet row for its point (or anchor id):
//   same content and status -> nothing; any change (incl. a demotion) -> new row + mismatch.
// No point match but a near match (same date/time/price, different wave wording) -> mismatch
//   WAVE_LABEL_DIFFERS and no row (avoids a duplicate); if the status also differs a status row is added.
// skipped: anchors with timeConflict: true are never synced.
export function planSheetSync(anchors, {since = null, existingRowsByTab = null, statuses = null} = {}) {
  if (!Array.isArray(anchors)) throw new TypeError("anchors must be an array");
  if (since !== null && !DATE_RE.test(String(since))) throw new RangeError("since must be YYYY-MM-DD");
  const byPoint = new Map(), byNear = new Map(), byId = new Map(), next = new Map(), byRow = new Map();
  const index = (tab, values, arrayIndex, startRow) => {
    const ref = {tab, arrayIndex, sheetRow: startRow + arrayIndex, values, status: sheetRowStatus(values)};
    for (const [map, key] of [[byPoint, pointKey(tab, values)], [byNear, nearKey(tab, values)]]) map.set(key, later(map.get(key), ref));
    const id = rowAnchorId(values);
    if (id) byId.set(`${tab}|${id}`, later(byId.get(`${tab}|${id}`), ref));
  };
  for (const [tab, entry] of Object.entries(existingRowsByTab ?? {})) {
    const rows = Array.isArray(entry) ? entry : (entry?.rows ?? []);
    const startRow = Array.isArray(entry) ? 1 : (Number.isInteger(entry?.startRow) ? entry.startRow : 1);
    rows.forEach((r, i) => { if (Array.isArray(r)) { index(tab, r, i, startRow); byRow.set(`${tab}|${startRow + i}`, r); } });
    next.set(tab, {startRow, length: rows.length});
  }
  const rows = [], mismatches = [], skipped = [];
  const mismatch = (anchor, row, ref, kind, fields, action) => mismatches.push({
    anchorId: anchor.id, tab: row.tab, kind, fields, sheetStatus: ref.status, fileStatus: anchor.status,
    sheetRow: ref.sheetRow, arrayIndex: ref.arrayIndex, sheetValues: ref.values, action,
  });
  const append = row => {
    const pos = next.get(row.tab) ?? {startRow: 1, length: 0};
    index(row.tab, row.values, pos.length, pos.startRow); // a planned row becomes the latest for its point
    next.set(row.tab, {...pos, length: pos.length + 1});
    rows.push(row);
  };
  for (const anchor of anchors) {
    if (since !== null && !(String(anchor.decisionDate) >= since)) continue;
    if (statuses && !statuses.includes(anchor.status)) continue;
    if (anchor.timeConflict === true) { skipped.push({anchorId: anchor.id, reason: "TIME_CONFLICT_OWNER_TO_CONFIRM"}); continue; }
    // A11: the owner/manager already logged this anchor's current status in a named Sheet row
    // (e.g. Submicro History row 31 records the flat A/B supersede). Skip only when that live row
    // is present in the read and states the same status.
    const logged = (Array.isArray(anchor.loggedInSheet) ? anchor.loggedInSheet : []).find(l =>
      l && l.tab === historyTabFor(anchor.degree) && Number.isInteger(l.row) && byRow.has(`${l.tab}|${l.row}`) &&
      sheetRowStatus(byRow.get(`${l.tab}|${l.row}`)) === anchor.status);
    if (logged) { skipped.push({anchorId: anchor.id, reason: "LOGGED_IN_SHEET", tab: logged.tab, sheetRow: logged.row}); continue; }
    const row = anchorToRow(anchor);
    const ref = later(byPoint.get(pointKey(row.tab, row.values)), byId.get(`${row.tab}|${anchor.id}`));
    if (ref) {
      const fields = FIELDS.filter(([, i, f]) => f(ref.values[i]) !== f(row.values[i])).map(([name]) => name);
      if (ref.status !== anchor.status) fields.push("status");
      if (fields.length === 0) continue; // latest row already says this
      mismatch(anchor, row, ref, fields.length === 1 && fields[0] === "status" ? "STATUS_DIFFERS" : "VALUE_CHANGED", fields, "APPEND_NEW_ROW_NEVER_EDIT");
      append(row);
      continue;
    }
    const near = byNear.get(nearKey(row.tab, row.values));
    if (near) {
      if (near.status === anchor.status) { mismatch(anchor, row, near, "WAVE_LABEL_DIFFERS", ["wave"], "REVIEW_ONLY_NO_ROW"); continue; }
      mismatch(anchor, row, near, "STATUS_DIFFERS", ["wave", "status"], "APPEND_NEW_ROW_NEVER_EDIT");
      append(row);
      continue;
    }
    append(row);
  }
  return {rows, mismatches, skipped};
}

// Rows only (see planSheetSync for mismatches and skipped anchors).
export function sheetRowsFromAnchors(anchors, opts = {}) {
  return planSheetSync(anchors, opts).rows;
}

// A11: History rows for owner-count transitions (from the snapshot's `ownerTransitions`, e.g. the
// wave-read endpoint). Per degree: one OWNER COUNT INVALIDATED row (kill bar close price) and one
// ALTERNATE PROPOSED row (alternate W2 low), both UNCONFIRMED until the owner confirms (the
// confirmation then arrives as normal anchor rows). Deduped by "transition <id>" in column F.
export const TRANSITION_LABEL = "TRANSITION PROPOSED / UNCONFIRMED";
const AZ_MS = 7 * 3600000;
const azParts = isoUtc => { const d = new Date(Date.parse(isoUtc) - AZ_MS).toISOString(); return [d.slice(0, 10), d.slice(11, 16)]; };
export function transitionRows(ownerTransitions, {existingRowsByTab = null} = {}) {
  const rows = [];
  const seen = new Set();
  for (const [tab, entry] of Object.entries(existingRowsByTab ?? {})) {
    for (const r of (Array.isArray(entry) ? entry : (entry?.rows ?? []))) {
      const m = Array.isArray(r) ? String(r[5] ?? "").match(/transition (\S+) (INVALIDATED|PROPOSED)$/) : null;
      if (m) seen.add(`${tab}|${m[1]}|${m[2]}`);
    }
  }
  for (const t of Array.isArray(ownerTransitions?.transitions) ? ownerTransitions.transitions : []) {
    const inv = t?.invalidation;
    if (typeof t?.id !== "string" || !inv || !Number.isFinite(Date.parse(inv.barStartUtc))) continue;
    const [barDate, barTime] = azParts(inv.barStartUtc);
    for (const degree of Array.isArray(t.degrees) ? t.degrees : []) {
      const tab = historyTabFor(degree);
      const day = azParts(inv.observedAtUtc)[0];
      const add = (kind, values) => { if (!seen.has(`${tab}|${t.id}|${kind}`)) { seen.add(`${tab}|${t.id}|${kind}`); rows.push({tab, transitionId: t.id, values}); } };
      add("INVALIDATED", [`${day} ${TRANSITION_LABEL}`, `Owner count INVALIDATED — ${t.ownerCount ?? t.ruleId}`, barDate, barTime, inv.closePrice,
        `${TRANSITION_LABEL} · Kill rule: ${inv.rule} (closed bar) · transition ${t.id} INVALIDATED`]);
      const w2 = t.alternate?.w2Low;
      add("PROPOSED", [`${day} ${TRANSITION_LABEL}`, `ALTERNATE PROPOSED — ${t.alternate?.label ?? "alternate"} (needs owner confirm)`, w2?.dateAz ?? "UNKNOWN", w2?.timeAz ?? "UNKNOWN", w2?.price ?? t.alternate?.structuralReference ?? "",
        `${TRANSITION_LABEL} · Early warning ${t.alternate?.earlyWarningPrice ?? "n/a"} · transition ${t.id} PROPOSED`]);
    }
  }
  return rows;
}

export function parseArgs(argv) {
  const opts = {since: null, file: DEFAULT_OWNER_ANCHORS_FILE, existing: null, transitions: null};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--since") opts.since = argv[++i] ?? null;
    else if (a === "--file") opts.file = argv[++i];
    else if (a === "--existing") opts.existing = argv[++i];
    else if (a === "--transitions") opts.transitions = argv[++i];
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
  // --transitions <file>: JSON of a snapshot's ownerTransitions (or {ownerTransitions: ...}).
  const tDoc = opts.transitions ? JSON.parse(readFileSync(opts.transitions, "utf8")) : null;
  const tRows = tDoc ? transitionRows(tDoc.ownerTransitions ?? tDoc, {existingRowsByTab}) : [];
  log(JSON.stringify({
    ok: true, anchorSource: loaded.source, since: opts.since, columns: SHEET_HISTORY_COLUMNS,
    rowCount: rows.length, rows, mismatches, skipped, ...(tDoc ? {transitionRows: tRows} : {}), appendOnly: true, noGoogleWrite: true, noExecution: true, noPermissionCreated: true,
  }, null, 2));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { process.exitCode = runCli(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 2; }
}
