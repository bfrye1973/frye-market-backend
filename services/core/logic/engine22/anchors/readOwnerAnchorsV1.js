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

// Built-in fallback = the hard-coded card values as of 2026-11-29 (PR #441 / #443).
export const FALLBACK_CARD_ANCHORS = Object.freeze({
  "primary.structuralReference": {price: 4807, label: "Primary W1 high (W4 overlap line)", sourceId: "OWNER_20261129_PRIMARY_REF_4807"},
  "intermediate.structuralReference": {price: 6899, label: "Intermediate W1 origin (Primary W4 low)", sourceId: "OWNER_20261129_INTERMEDIATE_REF_6899"},
  "micro.w1.low": {price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30", cardNote: "MINOR W2 LOW", sourceId: "OWNER_20261129_MICRO_W1_6982_75_TO_7340_50"},
  "micro.w1.high": {price: 7340.5, dateAz: "2026-11-27", timeAz: "11:30", sourceId: "OWNER_20261129_MICRO_W1_6982_75_TO_7340_50"},
  "submicro.w1.low": {price: 7005.25, dateAz: "2026-11-25", timeAz: "09:30", sourceId: "OWNER_20261129_NOTES_SUBMICRO_W1_7005_25_TO_7340_50"},
  "submicro.w1.high": {price: 7340.5, dateAz: "2026-11-27", timeAz: "11:30", sourceId: "OWNER_20261129_NOTES_SUBMICRO_W1_7005_25_TO_7340_50"},
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{1,2}:\d{2}(\b.*)?$/;
const isText = v => typeof v === "string" && v.trim().length > 0;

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
    else if (ids.has(a.id)) errors.push(`${at}:ID_DUPLICATE`);
    else ids.add(a.id);
    if (!DEGREES.includes(a.degree)) errors.push(`${at}:DEGREE_INVALID`);
    if (!isText(a.wave)) errors.push(`${at}:WAVE_MISSING`);
    if (!(typeof a.price === "number" && Number.isFinite(a.price) && a.price > 0 && Number.isInteger(a.price * 4))) errors.push(`${at}:PRICE_INVALID`);
    if (!(a.dateAz === null || (typeof a.dateAz === "string" && DATE_RE.test(a.dateAz)))) errors.push(`${at}:DATE_INVALID`);
    if (!(a.timeAz === null || (typeof a.timeAz === "string" && TIME_RE.test(a.timeAz)))) errors.push(`${at}:TIME_INVALID`);
    if (!isText(a.basis)) errors.push(`${at}:BASIS_MISSING`);
    if (!isText(a.source)) errors.push(`${at}:SOURCE_MISSING`);
    if (!(typeof a.decisionDate === "string" && DATE_RE.test(a.decisionDate))) errors.push(`${at}:DECISION_DATE_INVALID`);
    if (!STATUSES.includes(a.status)) errors.push(`${at}:STATUS_INVALID`);
    if (a.cardRole !== undefined) {
      if (!REQUIRED_CARD_ROLES.includes(a.cardRole)) errors.push(`${at}:CARD_ROLE_UNKNOWN`);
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

// Read and validate. Never throws.
export function loadOwnerAnchors({filePath = DEFAULT_OWNER_ANCHORS_FILE, readFile = readFileSync} = {}) {
  let doc;
  try { doc = JSON.parse(readFile(filePath, "utf8")); }
  catch (err) { return fallback([err?.code === "ENOENT" ? "FILE_MISSING" : "FILE_UNREADABLE_OR_NOT_JSON"], filePath); }
  const {valid, errors} = validateOwnerAnchors(doc);
  if (!valid) return fallback(errors, filePath);
  const cardAnchors = {};
  for (const a of doc.anchors) {
    if (!a.cardRole) continue;
    cardAnchors[a.cardRole] = Object.freeze({
      price: a.price, dateAz: a.dateAz, timeAz: a.timeAz, label: a.label ?? null,
      cardNote: a.cardNote ?? null, sourceId: a.sourceId, anchorId: a.id,
    });
  }
  return {source: ANCHOR_SOURCE_FILE, valid: true, filePath, errors: [], document: doc, anchors: doc.anchors, cardAnchors: Object.freeze(cardAnchors)};
}

let cached = null;
// Cached default read for card builders (file is read once per process).
export function getOwnerAnchors() {
  if (!cached) cached = loadOwnerAnchors();
  return cached;
}
export function resetOwnerAnchorsCacheForTests() { cached = null; }

export default loadOwnerAnchors;
