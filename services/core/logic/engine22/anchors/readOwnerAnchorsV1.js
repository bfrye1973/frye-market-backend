// Engine 22 Recorder: reader + validator for the single owner-anchor file.
// Research only. Fails closed: if the file is missing or invalid, callers get the
// built-in fallback values (identical to the values cards showed before the file
// existed) and `source` says FALLBACK_BUILT_IN.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

export const OWNER_ANCHORS_SCHEMA = "engine22.ownerAnchors.v1";
export const DEFAULT_OWNER_ANCHORS_FILE = fileURLToPath(new URL("../../../data/engine22/owner-anchors.json", import.meta.url));
export const ANCHOR_SOURCE_FILE = "OWNER_ANCHORS_FILE";
export const ANCHOR_SOURCE_FALLBACK = "FALLBACK_BUILT_IN";

export const DEGREES = ["primary", "intermediate", "minor", "minute", "subminute", "micro", "submicro"];
export const STATUSES = ["OWNER_APPROVED", "CANDIDATE", "PENDING_OWNER_CONFIRMATION", "SUPERSEDED", "SCANNER_PROPOSAL"];
// Card roles the dashboard needs. Each must exist exactly once with status OWNER_APPROVED.
export const REQUIRED_CARD_ROLES = [
  "primary.structuralReference", "intermediate.structuralReference",
  "micro.w1.low", "micro.w1.high", "submicro.w1.low", "submicro.w1.high",
];
const ROLES_NEEDING_LABEL = ["primary.structuralReference", "intermediate.structuralReference"];
// Optional card roles (A11, owner 2026-12-01): a completed W2 low. When present it must be
// OWNER_APPROVED and valid; the Micro/Submicro cards then switch to W3 UP from publishFromUtc on.
export const OPTIONAL_CARD_ROLES = ["micro.w2.low", "submicro.w2.low"];
const W2_ROLES = [["micro.w2.low", "micro.w1.low", "micro.w1.high"], ["submicro.w2.low", "submicro.w1.low", "submicro.w1.high"]];
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{3})?)?Z$/;

// Built-in fallback = the hard-coded card values as of 2026-11-29 (PR #441 / #443), with the
// owner's 2026-11-30 W1 high time correction (11:30 -> ~01:50 AZ, ES 10m feed) so a fallback never
// brings back the superseded time.
export const FALLBACK_CARD_ANCHORS = Object.freeze({
  "primary.structuralReference": {price: 4807, label: "Primary W1 high (W4 overlap line)", sourceId: "OWNER_20261129_PRIMARY_REF_4807"},
  "intermediate.structuralReference": {price: 6899, label: "Intermediate W1 origin (Primary W4 low)", sourceId: "OWNER_20261129_INTERMEDIATE_REF_6899"},
  "micro.w1.low": {price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30", cardNote: "MINOR W2 LOW", sourceId: "OWNER_20261129_MICRO_W1_6982_75_TO_7340_50"},
  "micro.w1.high": {price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50", sourceId: "OWNER_20261129_MICRO_W1_6982_75_TO_7340_50"},
  "submicro.w1.low": {price: 7005.25, dateAz: "2026-11-25", timeAz: "09:30", sourceId: "OWNER_20261129_NOTES_SUBMICRO_W1_7005_25_TO_7340_50"},
  "submicro.w1.high": {price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50", sourceId: "OWNER_20261129_NOTES_SUBMICRO_W1_7005_25_TO_7340_50"},
  // Owner 2026-12-01 (issue #479): W2 complete at 7223.50, W3 UP. In the fallback too, so a
  // fallback never brings back the superseded "W2 developing" state.
  "micro.w2.low": {price: 7223.5, dateAz: "2026-11-27", timeAz: "08:00", earlyWarningPrice: 7359.25, publishFromUtc: "2026-12-01T17:54:00Z", sourceId: "OWNER_20261201_MICRO_W2_COMPLETE_7223_50"},
  "submicro.w2.low": {price: 7223.5, dateAz: "2026-11-27", timeAz: "08:00", earlyWarningPrice: 7359.25, publishFromUtc: "2026-12-01T17:54:00Z", sourceId: "OWNER_20261201_SUBMICRO_W2_COMPLETE_7223_50"},
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z0-9-]+$/;
// Sane ES price band (index points). Catches typos such as 48070 for 4807.
export const PRICE_MIN = 1000;
export const PRICE_MAX = 20000;
// W1 pairs: low and high are named by price extreme, so low < high for both up and
// down waves (a down W1 runs high -> low; the same inequality holds).
const W1_PAIRS = [["micro.w1.low", "micro.w1.high"], ["submicro.w1.low", "submicro.w1.high"]];
// Card anchors whose note the cards display ("MINOR W2 LOW" on the Micro W1 low).
const ROLES_NEEDING_CARD_NOTE = ["micro.w1.low"];
const ROLES_NEEDING_TIME = ["micro.w1.low", "micro.w1.high", "submicro.w1.low", "submicro.w1.high"];
const TIME_RE = /^\d{1,2}:\d{2}(\b.*)?$/;
const isText = v => typeof v === "string" && v.trim().length > 0;
// Shared AZ date/time parser for anchor consumers (Engine 22 A8 touch window).
// Same format rules as validation: DATE_RE (YYYY-MM-DD) and TIME_RE (H:MM or HH:MM,
// optional trailing text such as " AZ"; " AM"/" PM" is honoured). Arizona = UTC-7, no DST.
// Never throws. Returns {dateValid, dayStartMs, nextDayStartMs, timeValid, ms}.
const AZ_OFFSET_MS = 7 * 3600000;
export function parseOwnerAnchorAzTimeV1(dateAz, timeAz) {
  const out = {dateValid: false, dayStartMs: null, nextDayStartMs: null, timeValid: false, ms: null};
  if (typeof dateAz !== "string" || !DATE_RE.test(dateAz)) return out;
  const [y, mo, d] = dateAz.split("-").map(Number);
  const utcMidnight = Date.UTC(y, mo - 1, d);
  const check = new Date(utcMidnight);
  // Reject calendar rollover (2026-02-31 must not become 2026-03-03).
  if (!Number.isFinite(utcMidnight) || check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return out;
  out.dateValid = true;
  out.dayStartMs = utcMidnight + AZ_OFFSET_MS;
  out.nextDayStartMs = out.dayStartMs + 86400000;
  if (typeof timeAz !== "string" || !TIME_RE.test(timeAz.trim())) return out;
  const m = /^(\d{1,2}):(\d{2})(.*)$/.exec(timeAz.trim());
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const meridiem = /\b(AM|PM)\b/i.exec(m[3] || "");
  if (meridiem) {
    if (hour < 1 || hour > 12) return out;
    hour = (hour % 12) + (meridiem[1].toUpperCase() === "PM" ? 12 : 0);
  }
  if (hour > 23 || minute > 59) return out;
  out.timeValid = true;
  out.ms = out.dayStartMs + (hour * 60 + minute) * 60000;
  return out;
}

export function validateOwnerAnchors(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return {valid: false, errors: ["DOCUMENT_NOT_OBJECT"]};
  if (doc.schema !== OWNER_ANCHORS_SCHEMA) errors.push("SCHEMA_MISMATCH");
  if (doc.noExecution !== true || doc.noPermissionCreated !== true) errors.push("RESEARCH_FLAGS_MISSING");
  if (!Array.isArray(doc.anchors) || doc.anchors.length === 0) return {valid: false, errors: [...errors, "ANCHORS_MISSING"]};
  const ids = new Set();
  const roles = new Map();
  doc.anchors.forEach((a, i) => {
    const at = `anchors[${i}]`;
    if (!a || typeof a !== "object") { errors.push(`${at}:NOT_OBJECT`); return; }
    if (!isText(a.id)) errors.push(`${at}:ID_MISSING`);
    else if (!ID_RE.test(a.id)) errors.push(`${at}:ID_FORMAT_INVALID`);
    else if (ids.has(a.id)) errors.push(`${at}:ID_DUPLICATE`);
    else ids.add(a.id);
    if (!DEGREES.includes(a.degree)) errors.push(`${at}:DEGREE_INVALID`);
    if (!isText(a.wave)) errors.push(`${at}:WAVE_MISSING`);
    if (!(typeof a.price === "number" && Number.isFinite(a.price) && a.price > 0 && Number.isInteger(a.price * 4))) errors.push(`${at}:PRICE_INVALID`);
    else if (a.price < PRICE_MIN || a.price > PRICE_MAX) errors.push(`${at}:PRICE_OUT_OF_RANGE`);
    if (!(a.dateAz === null || (typeof a.dateAz === "string" && DATE_RE.test(a.dateAz)))) errors.push(`${at}:DATE_INVALID`);
    if (!(a.timeAz === null || (typeof a.timeAz === "string" && TIME_RE.test(a.timeAz)))) errors.push(`${at}:TIME_INVALID`);
    if (!isText(a.basis)) errors.push(`${at}:BASIS_MISSING`);
    if (!isText(a.source)) errors.push(`${at}:SOURCE_MISSING`);
    if (!(typeof a.decisionDate === "string" && DATE_RE.test(a.decisionDate))) errors.push(`${at}:DECISION_DATE_INVALID`);
    if (!STATUSES.includes(a.status)) errors.push(`${at}:STATUS_INVALID`);
    if (a.timeConflict !== undefined && typeof a.timeConflict !== "boolean") errors.push(`${at}:TIME_CONFLICT_NOT_BOOLEAN`);
    // priceToConfirm flags an owner price question; it never blocks the sync or the cards.
    if (a.priceToConfirm !== undefined && typeof a.priceToConfirm !== "boolean") errors.push(`${at}:PRICE_TO_CONFIRM_NOT_BOOLEAN`);
    if (a.cardNote !== undefined && a.cardNote !== null && !isText(a.cardNote)) errors.push(`${at}:CARD_NOTE_NOT_TEXT`);
    if (a.cardRole !== undefined) {
      if (!REQUIRED_CARD_ROLES.includes(a.cardRole) && !OPTIONAL_CARD_ROLES.includes(a.cardRole)) errors.push(`${at}:CARD_ROLE_UNKNOWN`);
      else if (roles.has(a.cardRole)) errors.push(`${at}:CARD_ROLE_DUPLICATE`);
      else roles.set(a.cardRole, a);
    }
  });
  for (const role of REQUIRED_CARD_ROLES) {
    const a = roles.get(role);
    if (!a) { errors.push(`CARD_ROLE_MISSING:${role}`); continue; }
    if (a.status !== "OWNER_APPROVED") errors.push(`CARD_ROLE_NOT_OWNER_APPROVED:${role}`);
    if (!isText(a.sourceId)) errors.push(`CARD_ROLE_SOURCE_ID_MISSING:${role}`);
    if (ROLES_NEEDING_LABEL.includes(role) && !isText(a.label)) errors.push(`CARD_ROLE_LABEL_MISSING:${role}`);
    if (a.degree !== role.split(".")[0]) errors.push(`CARD_ROLE_DEGREE_MISMATCH:${role}`);
    if (a.dateAz === null || a.dateAz === undefined) errors.push(`CARD_ROLE_DATE_MISSING:${role}`);
    if (ROLES_NEEDING_TIME.includes(role) && (a.timeAz === null || a.timeAz === undefined)) errors.push(`CARD_ROLE_TIME_MISSING:${role}`);
    if (a.timeConflict === true) errors.push(`CARD_ROLE_TIME_CONFLICT:${role}`);
    if (ROLES_NEEDING_CARD_NOTE.includes(role) && !isText(a.cardNote)) errors.push(`CARD_ROLE_CARD_NOTE_MISSING:${role}`);
  }
  for (const [lowRole, highRole] of W1_PAIRS) {
    const low = roles.get(lowRole), high = roles.get(highRole);
    if (!low || !high || typeof low.price !== "number" || typeof high.price !== "number") continue;
    if (!(high.price - low.price > 0)) errors.push(`W1_LENGTH_NOT_POSITIVE:${lowRole.split(".")[0]}`);
  }
  // Completed W2 lows (optional roles). Hard rule: W2 never goes beyond W1's origin.
  for (const [w2Role, lowRole, highRole] of W2_ROLES) {
    const w2 = roles.get(w2Role);
    if (!w2) continue;
    if (w2.status !== "OWNER_APPROVED") errors.push(`CARD_ROLE_NOT_OWNER_APPROVED:${w2Role}`);
    if (!isText(w2.sourceId)) errors.push(`CARD_ROLE_SOURCE_ID_MISSING:${w2Role}`);
    if (w2.degree !== w2Role.split(".")[0]) errors.push(`CARD_ROLE_DEGREE_MISMATCH:${w2Role}`);
    if (w2.timeConflict === true) errors.push(`CARD_ROLE_TIME_CONFLICT:${w2Role}`);
    const w2At = parseOwnerAnchorAzTimeV1(w2.dateAz, w2.timeAz);
    if (!w2At.timeValid) errors.push(`CARD_ROLE_TIME_MISSING:${w2Role}`);
    const low = roles.get(lowRole), high = roles.get(highRole);
    if (low && high && typeof w2.price === "number" && !(w2.price > low.price && w2.price < high.price)) errors.push(`W2_OUTSIDE_W1:${w2Role}`);
    const highAt = high ? parseOwnerAnchorAzTimeV1(high.dateAz, high.timeAz) : null;
    if (w2At.timeValid && highAt?.timeValid && !(w2At.ms > highAt.ms)) errors.push(`W2_NOT_AFTER_W1_HIGH:${w2Role}`);
    const ew = w2.earlyWarningPrice;
    if (ew !== undefined && ew !== null && !(typeof ew === "number" && Number.isInteger(ew * 4) && ew >= PRICE_MIN && ew <= PRICE_MAX && ew > w2.price)) errors.push(`EARLY_WARNING_INVALID:${w2Role}`);
    const from = typeof w2.publishFromUtc === "string" && ISO_UTC_RE.test(w2.publishFromUtc) ? Date.parse(w2.publishFromUtc) : NaN;
    if (!Number.isFinite(from)) errors.push(`PUBLISH_FROM_INVALID:${w2Role}`);
    else if (w2At.timeValid && from < w2At.ms) errors.push(`PUBLISH_FROM_BEFORE_W2:${w2Role}`);
  }
  return {valid: errors.length === 0, errors};
}

function fallback(errors, filePath) {
  return {
    source: ANCHOR_SOURCE_FALLBACK, valid: false, filePath, errors,
    document: null, anchors: [],
    cardAnchors: FALLBACK_CARD_ANCHORS,
  };
}

// Read and validate. Never throws. `warn` (optional) gets one line when falling back.
export function loadOwnerAnchors({filePath = DEFAULT_OWNER_ANCHORS_FILE, readFile = readFileSync, warn = null} = {}) {
  const fail = errors => {
    if (typeof warn === "function") warn(`[engine22] owner-anchors ${ANCHOR_SOURCE_FALLBACK}: ${errors.join(", ")} (${filePath})`);
    return fallback(errors, filePath);
  };
  let doc;
  try { doc = JSON.parse(readFile(filePath, "utf8")); }
  catch (err) { return fail([err?.code === "ENOENT" ? "FILE_MISSING" : "FILE_UNREADABLE_OR_NOT_JSON"]); }
  const {valid, errors} = validateOwnerAnchors(doc);
  if (!valid) return fail(errors);
  const cardAnchors = {};
  for (const a of doc.anchors) {
    if (!a.cardRole) continue;
    cardAnchors[a.cardRole] = Object.freeze({
      price: a.price, dateAz: a.dateAz, timeAz: a.timeAz, label: a.label ?? null,
      cardNote: a.cardNote ?? null, sourceId: a.sourceId, anchorId: a.id,
      ...(OPTIONAL_CARD_ROLES.includes(a.cardRole) ? {earlyWarningPrice: a.earlyWarningPrice ?? null, publishFromUtc: a.publishFromUtc} : {}),
    });
  }
  return {source: ANCHOR_SOURCE_FILE, valid: true, filePath, errors: [], document: doc, anchors: doc.anchors, cardAnchors: Object.freeze(cardAnchors)};
}

let cached = null;
// Cached default read for card builders: the file is read once per process, so an
// edit takes effect after a deploy/restart. Logs a single warning line on fallback.
export function getOwnerAnchors({filePath = DEFAULT_OWNER_ANCHORS_FILE, warn = msg => console.warn(msg)} = {}) {
  if (!cached) cached = loadOwnerAnchors({filePath, warn});
  return cached;
}
export function resetOwnerAnchorsCacheForTests() { cached = null; }

export default loadOwnerAnchors;
