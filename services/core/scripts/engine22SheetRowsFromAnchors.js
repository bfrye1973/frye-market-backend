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
//
// A7 scheduled sync (see docs/engine22/SHEET_SYNC.md):
//   node services/core/scripts/engine22SheetRowsFromAnchors.js --dry-run --existing sheet-rows.json
// prints ONE deterministic JSON append plan covering anchors, owner decisions (policyDecisions) and
// rule changes (transitionRules), deduped against the rows already in the Sheet. --existing is
// required in --dry-run (fail closed: without the Sheet read every row would look new).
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
  // Contract roll (Dec 2026): the contract the price was read on, on every row.
  if (anchor.sourceContract) parts.push(`Contract ${anchor.sourceContract}`);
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
const F_STATUS_PREFIX = /^\s*[A-Z][A-Z_ ]*\/\s*(OWNER_APPROVED|CANDIDATE|PENDING_OWNER_CONFIRMATION|SUPERSEDED|REJECTED)\s*(·|$)/;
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

// A later owner row that records a SUPERSEDED anchor's supersede (owner recount 12/03, Submicro History row 39 "...
// — supersedes row 38"). Accepted only when (a) that row's status is OWNER_APPROVED, (b) its "supersedes row N" names
// one of this anchor's own logged rows that is present in the read, and (c) it is the row named with
// recordsStatus: "SUPERSEDED" in loggedInSheet. Otherwise the SUPERSEDED row is appended as normal (Sentinel #538 M1).
function recordsSupersede(anchor, entry, loggedList, present, byRow) {
  if (anchor.status !== "SUPERSEDED" || entry.recordsStatus !== "SUPERSEDED") return false;
  const values = byRow.get(`${entry.tab}|${entry.row}`);
  if (sheetRowStatus(values) !== "OWNER_APPROVED") return false;
  const m = String(values[1] ?? "").match(/\bsupersedes row (\d+)\b/i);
  if (!m) return false;
  const n = Number(m[1]);
  return n !== entry.row && loggedList.some(l => l !== entry && l.recordsStatus === undefined && l.tab === entry.tab && l.row === n && present(l));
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
// ledgerAnchors (sheet-sync-ledger.json `anchors`): {"<anchor id>": [{tab, row, status}]} = a hand-written owner row (no anchor
// token) that already records this anchor's status (e.g. the 12/03 degree recount rows that supersede older rows). The anchor
// is skipped only when that row is present in the read, the ledger status equals the anchor's status, and the row's column A
// starts with the anchor's event date (supersededOn for a SUPERSEDED anchor, else decisionDate).
export function planSheetSync(anchors, {since = null, existingRowsByTab = null, statuses = null, ledgerAnchors = null} = {}) {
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
    const loggedList = Array.isArray(anchor.loggedInSheet) ? anchor.loggedInSheet : [];
    const present = l => l && l.tab === historyTabFor(anchor.degree) && Number.isInteger(l.row) && byRow.has(`${l.tab}|${l.row}`);
    const logged = loggedList.find(l => present(l) && (l.recordsStatus === undefined
      ? sheetRowStatus(byRow.get(`${l.tab}|${l.row}`)) === anchor.status
      : recordsSupersede(anchor, l, loggedList, present, byRow)));
    if (logged) { skipped.push({anchorId: anchor.id, reason: "LOGGED_IN_SHEET", tab: logged.tab, sheetRow: logged.row}); continue; }
    const eventDate = String((anchor.status === "SUPERSEDED" ? anchor.supersededOn : null) ?? anchor.decisionDate ?? "");
    const ledgerHit = (Array.isArray(ledgerAnchors?.[anchor.id]) ? ledgerAnchors[anchor.id] : []).find(l => l && l.status === anchor.status && eventDate
      && present(l) && String(byRow.get(`${l.tab}|${l.row}`)[0] ?? "").trim().startsWith(eventDate));
    if (ledgerHit) { skipped.push({anchorId: anchor.id, reason: "LOGGED_IN_SHEET_LEDGER", tab: ledgerHit.tab, sheetRow: ledgerHit.row}); continue; }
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

// ---- A7: owner decisions and rule changes -> History rows ----------------------------------------
export const MASTER_SHEET_ID = "1oLsBV4Hbzg-6jApd2k960XU_CTxmCQwAxFcot4yQKJc";
export const DEFAULT_SHEET_LEDGER_FILE = fileURLToPath(new URL("../data/engine22/sheet-sync-ledger.json", import.meta.url));
const SHEET_DEGREES = ["primary", "intermediate", "minor", "minute", "subminute", "micro", "submicro"];
const azDateTime = isoUtc => (Number.isFinite(Date.parse(isoUtc)) ? azParts(isoUtc) : [null, null]);
const NONE = "—";

// Degrees of an owner decision: an explicit `degrees` array wins; otherwise the degree words in its id
// ("micro-submicro-w2-..." -> micro, submicro). Team/process decisions name no degree: they go to the
// "Start Here" tab (owner 2026-12-03), same A:F layout, same `decision <id>` token.
export function decisionDegrees(decision) {
  if (Array.isArray(decision?.degrees)) return decision.degrees.filter(d => SHEET_DEGREES.includes(d));
  const words = String(decision?.id ?? "").split("-");
  return SHEET_DEGREES.filter(d => words.includes(d));
}
// Time of the owner's call, only from the leading "Owner ... (<time> AZ)" header:
// "Owner (10:20 AZ): ..." / "Owner (~17:00 AZ)" / "Owner (04:51-04:55 AZ)" / "Owner degree mapping (12/01 11:31 AZ)".
// Pivot times elsewhere in the text are never used; no header -> "—".
export function decisionTimeAz(text) {
  const head = String(text ?? "").match(/^Owner[^(:]*\(([^)]*)\)/);
  const m = head && head[1].match(/~?(\d{1,2}):(\d{2})(?:\s*[-–]\s*\d{1,2}:\d{2})?\s*AZ\b/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : NONE;
}
export const START_HERE_TAB = "Start Here";
export const decisionTabs = decision => {
  const degrees = decisionDegrees(decision);
  return degrees.length ? degrees.map(historyTabFor) : [START_HERE_TAB];
};
export function decisionRows(decision) {
  const id = decision.id;
  return decisionTabs(decision).map(tab => ({
    tab, kind: "decision", id,
    values: [
      `${decision.decisionDate} OWNER DECISION`,
      `Owner decision: ${id}`,
      decision.decisionDate,
      decisionTimeAz(decision.decision),
      NONE,
      ["UNVERIFIED / OWNER_APPROVED", decision.decision, `Source: ${decision.source}`, `decision ${id}`].join(" · "),
    ],
  }));
}

// Rule phase, from the rule's own fields (never inferred from prices):
//   CONFIRMED / REJECTED  owner decided the alternate          -> OWNER_APPROVED / REJECTED
//   REPLACED              CURRENT but replacedFromUtc is set    -> SUPERSEDED
//   ARMED                 CURRENT and watched                   -> OWNER_APPROVED
export function rulePhase(rule) {
  if (rule.state === "CONFIRMED") return {phase: "CONFIRMED", status: "OWNER_APPROVED", atUtc: rule.decidedAtUtc, eventDate: rule.decidedOn};
  if (rule.state === "REJECTED") return {phase: "REJECTED", status: "REJECTED", atUtc: rule.decidedAtUtc, eventDate: rule.decidedOn};
  if (rule.replacedFromUtc) return {phase: "REPLACED", status: "SUPERSEDED", atUtc: rule.replacedFromUtc, eventDate: azDateTime(rule.replacedFromUtc)[0]};
  return {phase: "ARMED", status: "OWNER_APPROVED", atUtc: rule.watchFromUtc, eventDate: rule.registeredOn ?? azDateTime(rule.watchFromUtc)[0]};
}
const KILL_TEXT = {CLOSE_ABOVE: "close above", CLOSE_BELOW: "close below"};
const PHASE_TEXT = {ARMED: "Kill rule ARMED", REPLACED: "Kill rule REPLACED", CONFIRMED: "Kill rule FIRED — alternate CONFIRMED", REJECTED: "Kill rule FIRED — alternate REJECTED"};
export function ruleRows(rule) {
  const {phase, status, atUtc, eventDate} = rulePhase(rule);
  const k = rule.killRule ?? {};
  const [dateAz, timeAz] = azDateTime(atUtc);
  const parts = [`UNVERIFIED / ${status}`, `RULE ${phase}`, `Count: ${rule.ownerCount}`, `Alternate: ${rule.alternate?.label ?? rule.alternate?.type ?? "n/a"}`];
  if (rule.replaces) parts.push(`Replaces rule ${rule.replaces}.`);
  if (Array.isArray(rule.replacedByRuleIds) && phase === "REPLACED") parts.push(`Replaced by ${rule.replacedByRuleIds.join(", ")}.`);
  if (rule.note) parts.push(rule.note);
  parts.push(`Source: ${rule.decisionSource ?? rule.registeredSource ?? "owner-anchors.json"}`);
  parts.push(`rule ${rule.id} ${phase}`);
  return (Array.isArray(rule.degrees) ? rule.degrees : []).filter(d => SHEET_DEGREES.includes(d)).map(degree => ({
    tab: historyTabFor(degree), kind: "rule", id: rule.id, phase,
    values: [
      `${eventDate ?? dateAz ?? "UNKNOWN"} OWNER RULE CHANGE`,
      `${PHASE_TEXT[phase]}: ${k.timeframe ?? "10m"} ${KILL_TEXT[k.type] ?? k.type ?? ""} ${Number.isFinite(k.price) ? k.price.toFixed(2) : ""}`.replace(/\s+/g, " ").trim(),
      dateAz ?? eventDate ?? "UNKNOWN",
      timeAz ?? NONE,
      Number.isFinite(k.price) ? k.price : NONE,
      parts.join(" · "),
    ],
  }));
}

// Existing Sheet rows per tab, checked before use. A tab counts as READ only when its rows are a real
// read of that tab from row 1 that was not cut off; anything else is REJECTED and its rows are withheld
// (fail closed: an unread tab cannot be deduped). Accepted shapes:
//   [[A..F], ...]                                   (rows from row 1)
//   {startRow: 1, rows: [...]}
//   {range: "'Tab'!A1:F500", values: [...]}         (Sheets connector get_values response as-is)
// Rejected: no rows/values array (error object, empty-range response), range of another tab, read not
// starting at row 1, row count at the read cap (default 500, or the range's last row).
// rejectEmpty (used by buildAppendPlan): an empty values/rows array is EMPTY_READ. Every Master Sheet
// tab the sync writes already has title/header rows (History rows 1-4, Start Here rows 1-8), so an
// empty read of one of them is a failed or wrong read, never a real empty tab.
export const DEFAULT_READ_CAP = 500;
const rangeParts = range => {
  const m = String(range).match(/^(?:'((?:[^']|'')*)'|([^!]+))!\$?[A-Z]+\$?(\d+)(?::\$?[A-Z]+\$?(\d+))?$/);
  if (!m) return null;
  return {tab: m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2], first: Number(m[3]), last: m[4] ? Number(m[4]) : null};
};
export function readExistingTabs(existing, {readCap = DEFAULT_READ_CAP, rejectEmpty = false} = {}) {
  const tabs = {}, rejected = [];
  if (!existing || typeof existing !== "object" || Array.isArray(existing)) return {tabs, rejected: [{tab: null, reason: "EXISTING_NOT_OBJECT"}]};
  for (const tab of Object.keys(existing).sort()) {
    const entry = existing[tab];
    const reject = reason => rejected.push({tab, reason});
    if (Array.isArray(entry)) {
      if (rejectEmpty && entry.length === 0) { reject("EMPTY_READ"); continue; }
      if (entry.length >= readCap) { reject("READ_CAP_REACHED"); continue; }
      tabs[tab] = {startRow: 1, rows: entry}; continue;
    }
    if (!entry || typeof entry !== "object") { reject("NOT_A_READ"); continue; }
    const rows = Array.isArray(entry.rows) ? entry.rows : (Array.isArray(entry.values) ? entry.values : null);
    if (!rows) { reject("NO_VALUES"); continue; }
    if (rejectEmpty && rows.length === 0) { reject("EMPTY_READ"); continue; }
    let startRow = entry.startRow, cap = readCap;
    if (entry.range !== undefined) {
      const r = rangeParts(entry.range);
      if (!r) { reject("RANGE_UNPARSEABLE"); continue; }
      if (r.tab !== tab) { reject("RANGE_TAB_MISMATCH"); continue; }
      if (startRow !== undefined && startRow !== r.first) { reject("NOT_FROM_ROW_1"); continue; }
      startRow = r.first;
      if (r.last !== null) cap = r.last - r.first + 1;
    }
    if (startRow === undefined) startRow = 1;
    if (startRow !== 1) { reject("NOT_FROM_ROW_1"); continue; }
    if (rows.length >= cap) { reject("READ_CAP_REACHED"); continue; }
    tabs[tab] = {startRow: 1, rows};
  }
  return {tabs, rejected};
}
export const normalizeExistingRows = (existing, opts) => readExistingTabs(existing, opts).tabs;

const tokenOf = v => String(v?.[5] ?? "").match(/(?:·\s*|^)(decision \S+|rule \S+ (?:ARMED|REPLACED|CONFIRMED|REJECTED))\s*$/)?.[1] ?? null;
const rowToken = r => (r.kind === "decision" ? `decision ${r.id}` : `rule ${r.id} ${r.phase}`);

// Pure: decisions + rules (+ Sheet rows + legacy ledger) -> rows to append, skipped, unrouted.
// A row is skipped when its tab already holds the same token ("decision <id>" / "rule <id> <PHASE>" at
// the end of column F), or when the ledger names a hand-written row (written before A7, no token) that
// is present in the read and whose column A starts with the event date.
export function planDecisionAndRuleSync({policyDecisions = [], transitionRules = []} = {}, {existingRowsByTab = null, ledger = null, since = null} = {}) {
  if (since !== null && !DATE_RE.test(String(since))) throw new RangeError("since must be YYYY-MM-DD");
  const existing = normalizeExistingRows(existingRowsByTab);
  const seen = new Set(), byRow = new Map();
  for (const [tab, {startRow, rows}] of Object.entries(existing)) rows.forEach((r, i) => {
    if (!Array.isArray(r)) return;
    byRow.set(`${tab}|${startRow + i}`, r);
    const t = tokenOf(r); if (t) seen.add(`${tab}|${t}`);
  });
  const logged = (entries, tab, eventDate, phase) => (Array.isArray(entries) ? entries : []).find(l => {
    if (!l || l.tab !== tab || !Number.isInteger(l.row) || (phase && l.phase !== phase)) return false;
    const r = byRow.get(`${tab}|${l.row}`);
    return Array.isArray(r) && String(r[0] ?? "").trim().startsWith(String(eventDate));
  });
  const rows = [], skipped = [], unrouted = [];
  const consider = (row, eventDate, ledgerEntries) => {
    const key = `${row.tab}|${rowToken(row)}`;
    if (seen.has(key)) { skipped.push({kind: row.kind, id: row.id, tab: row.tab, reason: "TOKEN_IN_SHEET"}); return; }
    const hit = logged(ledgerEntries, row.tab, eventDate, row.phase);
    if (hit) { skipped.push({kind: row.kind, id: row.id, tab: row.tab, reason: "LOGGED_IN_SHEET", sheetRow: hit.row}); return; }
    seen.add(key);
    rows.push(row);
  };
  for (const d of Array.isArray(policyDecisions) ? policyDecisions : []) {
    if (since !== null && !(DATE_RE.test(String(d.decisionDate)) && d.decisionDate >= since)) continue;
    const out = decisionRows(d);
    if (out.length === 0) { unrouted.push({kind: "decision", id: d.id, reason: "NO_DEGREE_TAB"}); continue; }
    for (const r of out) consider(r, d.decisionDate, ledger?.decisions?.[d.id]);
  }
  for (const rule of Array.isArray(transitionRules) ? transitionRules : []) {
    const {eventDate} = rulePhase(rule);
    if (since !== null && !(DATE_RE.test(String(eventDate)) && eventDate >= since)) continue; // undated never passes
    const out = ruleRows(rule);
    if (out.length === 0) { unrouted.push({kind: "rule", id: rule.id, reason: "NO_DEGREE_TAB"}); continue; }
    for (const r of out) consider(r, eventDate, ledger?.rules?.[rule.id]);
  }
  return {rows, skipped, unrouted};
}

// One append plan for the scheduled sync: anchors first, then decisions, then rules (file order),
// each row with the live Sheet row it is expected to land on (for the read-back).
export function buildAppendPlan(doc, {existingRowsByTab, ledger = null, since = null, readCap = DEFAULT_READ_CAP} = {}) {
  const {tabs: existing, rejected} = readExistingTabs(existingRowsByTab, {readCap, rejectEmpty: true});
  const rejectReason = Object.fromEntries(rejected.filter(r => r.tab !== null).map(r => [r.tab, r.reason]));
  const a = planSheetSync(doc.anchors ?? [], {since, existingRowsByTab: existing, ledgerAnchors: ledger?.anchors ?? null});
  const dr = planDecisionAndRuleSync(doc, {existingRowsByTab: existing, ledger, since});
  const nextRow = Object.fromEntries(Object.entries(existing).map(([tab, e]) => [tab, e.startRow + e.rows.length]));
  // Fail closed: a row for a tab that was not read cannot be deduped, so it is withheld, not appended.
  const all = [...a.rows.map(r => ({tab: r.tab, kind: "anchor", id: r.anchorId, values: r.values})),
    ...dr.rows.map(r => ({tab: r.tab, kind: r.kind, id: r.id, ...(r.phase ? {phase: r.phase} : {}), values: r.values}))];
  const append = [], withheld = [];
  for (const r of all) {
    if (!(r.tab in nextRow)) { withheld.push({kind: r.kind, id: r.id, tab: r.tab, reason: rejectReason[r.tab] ?? "TAB_NOT_READ"}); continue; }
    append.push({tab: r.tab, range: `'${r.tab}'!A:F`, expectedRow: nextRow[r.tab]++, kind: r.kind, id: r.id, ...(r.phase ? {phase: r.phase} : {}), values: r.values});
  }
  return {
    append, withheld, tabsRejected: rejected, mismatches: a.mismatches,
    skipped: [...a.skipped.map(({anchorId, ...rest}) => ({kind: "anchor", id: anchorId, ...rest})), ...dr.skipped],
    unrouted: dr.unrouted,
    existingRowCounts: Object.fromEntries(Object.entries(existing).map(([tab, e]) => [tab, e.rows.length])),
  };
}

export function parseArgs(argv) {
  const opts = {since: null, file: DEFAULT_OWNER_ANCHORS_FILE, existing: null, transitions: null, dryRun: false, ledger: DEFAULT_SHEET_LEDGER_FILE};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--since") opts.since = argv[++i] ?? null;
    else if (a === "--file") opts.file = argv[++i];
    else if (a === "--existing") opts.existing = argv[++i];
    else if (a === "--transitions") opts.transitions = argv[++i];
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--ledger") opts.ledger = argv[++i];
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
  if (opts.dryRun) return runDryRun(opts, loaded, log);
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

// A7 --dry-run: deterministic append plan (no clock, no network). Same input -> byte-identical output.
function runDryRun(opts, loaded, log) {
  const fail = errors => { log(JSON.stringify({ok: false, mode: "dry-run", errors, append: []}, null, 2)); return 1; };
  if (!opts.existing) return fail(["EXISTING_SHEET_ROWS_REQUIRED"]);
  let existingRowsByTab, ledger;
  try { existingRowsByTab = JSON.parse(readFileSync(opts.existing, "utf8")); } catch { return fail(["EXISTING_SHEET_ROWS_UNREADABLE"]); }
  if (!existingRowsByTab || typeof existingRowsByTab !== "object" || Array.isArray(existingRowsByTab) || Object.keys(existingRowsByTab).length === 0) return fail(["EXISTING_SHEET_ROWS_EMPTY"]);
  try { ledger = JSON.parse(readFileSync(opts.ledger, "utf8")); } catch { return fail(["SHEET_LEDGER_UNREADABLE"]); }
  const plan = buildAppendPlan(loaded.document, {existingRowsByTab, ledger, since: opts.since});
  log(JSON.stringify({
    ok: true, mode: "dry-run", spreadsheetId: MASTER_SHEET_ID, anchorSource: loaded.source,
    anchorsUpdatedAz: loaded.document.updatedAz ?? null, since: opts.since, columns: SHEET_HISTORY_COLUMNS,
    existingRowCounts: plan.existingRowCounts, appendCount: plan.append.length, append: plan.append,
    withheld: plan.withheld, tabsRejected: plan.tabsRejected, mismatches: plan.mismatches, skipped: plan.skipped, unrouted: plan.unrouted,
    appendOnly: true, noGoogleWrite: true, noExecution: true, noPermissionCreated: true,
  }, null, 2));
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { process.exitCode = runCli(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 2; }
}
