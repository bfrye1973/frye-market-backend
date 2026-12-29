// Engine 22 Recorder (issue #450): owner-anchor file, reader fail-closed, cards unchanged, sheet rows.
// Synthetic bars only; the golden fixture was produced by the pre-change (hard-coded) builders.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {
  loadOwnerAnchors, validateOwnerAnchors, getOwnerAnchors, resetOwnerAnchorsCacheForTests, DEFAULT_OWNER_ANCHORS_FILE,
  ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, FALLBACK_CARD_ANCHORS, REQUIRED_CARD_ROLES,
} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildHigherDegreeBearishProtectionV1} from "../logic/engine22/wave/buildHigherDegreeBearishProtectionV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {
  sheetRowsFromAnchors, planSheetSync, sheetRowStatus, anchorToRow, runCli, SHEET_HISTORY_COLUMNS, SCANNER_LABEL,
} from "../scripts/engine22SheetRowsFromAnchors.js";

const golden = JSON.parse(readFileSync(new URL("./fixtures/engine22OwnerAnchorsPreChangeGolden.json", import.meta.url), "utf8"));
// Owner 2026-11-30 ("use feed times"): W1 high time 11:30 -> ~01:50 AZ. The ONLY intended card-output
// change vs the pre-change golden is micro/submicro w1.high.timeAz; every price and level is unchanged.
const expectedLower = JSON.parse(JSON.stringify(golden.lower));
expectedLower.micro.w1.high.timeAz = "01:50";
expectedLower.submicro.w1.high.timeAz = "01:50";
const fileDoc = JSON.parse(readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
const now = Date.parse("2026-11-29T21:30:00Z");
const bars = {"4h": [{time: "2026-11-29T08:00:00Z", close: 7250}, {time: "2026-11-29T12:00:00Z", close: 7260}],
  "1d": [{time: "2026-11-26T00:00:00Z", close: 7250}, {time: "2026-11-27T00:00:00Z", close: 7260}]};
const strip = ({anchorSource, anchorSourceErrors, ...rest}) => rest;
const higher = ownerAnchors => buildHigherDegreeBearishProtectionV1({symbol: "ES", evaluationTimeMs: now, barsByTf: bars, ownerAnchors});
const lower = ownerAnchors => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: now, ownerAnchors});
const tmp = mkdtempSync(join(tmpdir(), "e22-anchors-"));
const writeTmp = (name, content) => { const p = join(tmp, name); writeFileSync(p, content); return p; };
const clone = () => JSON.parse(JSON.stringify(fileDoc));
// Owner degree recount 2026-12-03 15:44 AZ (from 22:44Z): an anchor as it stood before the recount superseded it.
const RECOUNT_UTC = "2026-12-03T22:44:00Z";
const preRecount = a => {
  if (a.supersededFromUtc !== RECOUNT_UTC) return a;
  const {supersededFromUtc, supersededOn, supersededBy, supersededReason, ...rest} = a;
  return {...rest, status: "OWNER_APPROVED"};
};

test("anchor file is valid and holds every Nov 29 - Dec 1 owner decision", () => {
  const loaded = loadOwnerAnchors();
  assert.equal(loaded.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(loaded.errors, []);
  // As the anchors stood before the 12/03 degree recount (checked separately below).
  const byId = Object.fromEntries(loaded.anchors.map(a => [a.id, preRecount(a)]));
  const expect = {
    "primary-structural-reference": [4807, "OWNER_APPROVED"], "intermediate-structural-reference": [6899, "OWNER_APPROVED"],
    "minor-w1-low": [6899, "OWNER_APPROVED"], "minor-w1-high": [7314.25, "OWNER_APPROVED"], "minor-w2-low": [6982.75, "OWNER_APPROVED"],
    // Owner mapping 2026-12-01 11:31 AZ: the 11/29 Micro W1 is the Submicro W1 (superseded from 18:31Z).
    "micro-w1-low": [6982.75, "SUPERSEDED"], "micro-w1-high": [7340.5, "SUPERSEDED"],
    "micro-w1-low-6899": [6899, "OWNER_APPROVED"], "micro-w1-high-7314-25": [7314.25, "OWNER_APPROVED"], "micro-w2-low-6982-75": [6982.75, "OWNER_APPROVED"],
    "submicro-w1-low": [7005.25, "OWNER_APPROVED"], "submicro-w1-high": [7340.5, "OWNER_APPROVED"],
    "minor-w1-low-body-6933-75": [6933.75, "SUPERSEDED"],
    // Owner 2026-12-01 (issue #479): expanded flat superseded; Micro + Submicro W2 complete at 7223.50.
    "submicro-w2-flat-a-low": [7223.5, "SUPERSEDED"], "submicro-w2-flat-b-high": [7376.5, "SUPERSEDED"],
    "micro-w2-low": [7223.5, "SUPERSEDED"], "submicro-w2-low": [7223.5, "OWNER_APPROVED"],
  };
  for (const [id, [price, status]] of Object.entries(expect)) {
    assert.equal(byId[id]?.price, price, id);
    assert.equal(byId[id].status, status, id);
    assert.equal(byId[id].basis, "UNVERIFIED", id);
    assert.ok(["2026-11-29", "2026-11-30", "2026-12-01"].includes(byId[id].decisionDate), id);
    assert.ok(byId[id].source.length > 0, id);
  }
  assert.equal(byId["submicro-w2-flat-a-low"].dateAz, "2026-11-27");
  assert.equal(byId["submicro-w2-flat-a-low"].timeAz, "08:00");
  assert.equal(byId["submicro-w2-flat-b-high"].dateAz, "2026-11-30");
  assert.equal(byId["submicro-w2-flat-b-high"].timeAz, "01:00");
  assert.equal(byId["submicro-w2-flat-b-high"].priceToConfirm, true);
  assert.equal(byId["submicro-w2-flat-b-high"].price, 7376.5);
  assert.equal(byId["intermediate-structural-reference"].timeAz, null);
  assert.equal(byId["submicro-w2-flat-a-low"].timeConflict, false);
  assert.equal(byId["submicro-w2-flat-b-high"].timeConflict, false);
  assert.equal(byId["micro-w1-high"].timeAz, "01:50");
  assert.equal(byId["submicro-w1-high"].timeSource, "ES_10M_FEED_APPROX_OWNER_APPROVED");
  assert.equal(byId["primary-structural-reference"].confirmedOn, "2026-11-30");
  for (const id of ["submicro-w2-flat-a-low", "submicro-w2-flat-b-high"]) {
    assert.equal(byId[id].supersededBy, "submicro-w2-low", id);
    assert.equal(byId[id].supersededOn, "2026-12-01", id);
    assert.equal(byId[id].originalDecisionDate, "2026-11-30", id);
  }
  for (const id of ["micro-w2-low", "submicro-w2-low"]) {
    assert.equal(byId[id].dateAz, "2026-11-27", id);
    assert.equal(byId[id].timeAz, "08:00", id);
    assert.equal(byId[id].earlyWarningPrice, 7359.25, id);
    assert.equal(byId[id].decisionDate, "2026-12-01", id);
  }
  for (const id of ["micro-w1-low", "micro-w1-high", "micro-w2-low"]) assert.equal(byId[id].supersededFromUtc, "2026-12-01T18:31:00Z", id);
  for (const id of ["micro-w1-low-6899", "micro-w1-high-7314-25", "micro-w2-low-6982-75"]) assert.equal(byId[id].publishFromUtc, "2026-12-01T18:31:00Z", id);
  assert.deepEqual(byId["micro-w2-low-6982-75"].w3TargetRatios, [1, 1.618, 2.618]);
  assert.equal(byId["micro-w1-low-6899"].timeUnknown, true);
  assert.equal(byId["submicro-w2-low"].parentLabel, "Micro W3");
  assert.equal(byId["micro-w2-low"].cardRole, "micro.w2.low");
  assert.equal(byId["submicro-w2-low"].cardRole, "submicro.w2.low");
  assert.deepEqual(fileDoc.supersededCounts.map(c => [c.id, c.status, c.invalidation?.rule ?? null, c.invalidation?.closePrice ?? null]),
    [["submicro-micro-w2-expanded-flat", "SUPERSEDED", "10m close above 7412.75", 7415.5],
     // Owner degree recount 12/03 15:44 AZ: a re-degree, not a kill (no invalidation).
     ["submicro-w5-diagonal-and-micro-w3-from-6982-75", "SUPERSEDED", null, null],
     // Owner recount 12/06 (21:01Z): black Micro ⑤ / Submicro (1)-(2) killed 12/04 (close prices not recorded).
     ["micro-5-up-from-7318-and-submicro-1-2", "SUPERSEDED", "10m close below 7318.00 (Submicro) / 7315.50 (Micro)", null]]);
  assert.equal(fileDoc.noExecution, true);
  assert.equal(fileDoc.noPermissionCreated, true);
});

test("file-driven cards equal the pre-change golden output exactly (no value changed)", () => {
  const h = higher(null), l = lower(null);
  assert.equal(h.anchorSource, ANCHOR_SOURCE_FILE);
  assert.equal(l.anchorSource, ANCHOR_SOURCE_FILE);
  assert.deepEqual(strip(h), golden.higher);
  assert.deepEqual(strip(l), expectedLower);
  // Explicit values, as a second check
  assert.equal(h.degrees.intermediate.structuralReference, 6899);
  assert.equal(h.degrees.intermediate.structuralReferenceLabel, "Intermediate W1 origin (Primary W4 low)");
  assert.equal(h.degrees.intermediate.structuralReferenceSource, "OWNER_20261129_INTERMEDIATE_REF_6899");
  assert.equal(h.degrees.primary.structuralReference, 4807);
  assert.equal(h.degrees.primary.structuralReferenceLabel, "Primary W1 high (W4 overlap line)");
  assert.equal(h.degrees.primary.structuralReferenceSource, "OWNER_20261129_PRIMARY_REF_4807");
  assert.deepEqual(l.micro.w1, {low: {price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30", note: "MINOR W2 LOW"},
    high: {price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50"}, length: 357.75});
  assert.deepEqual(l.micro.levels.map(x => x.price), [7256, 7203.75, 7161.75, 7119.5, 7059.25, 6982.75]);
  assert.deepEqual(l.submicro.w1, {low: {price: 7005.25, dateAz: "2026-11-25", timeAz: "09:30"},
    high: {price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50"}, length: 335.25});
  assert.deepEqual(l.submicro.levels.map(x => x.price), [7261.5, 7212.5, 7173, 7133.25, 7077, 7005.25]);
  assert.equal(l.micro.source, "OWNER_20261129_MICRO_W1_6982_75_TO_7340_50");
  assert.equal(l.submicro.source, "OWNER_20261129_NOTES_SUBMICRO_W1_7005_25_TO_7340_50");
});

test("fallback values equal the file values and the golden output", () => {
  const fb = loadOwnerAnchors({filePath: join(tmp, "does-not-exist.json")});
  assert.equal(fb.source, ANCHOR_SOURCE_FALLBACK);
  assert.deepEqual(fb.errors, ["FILE_MISSING"]);
  const h = higher(fb), l = lower(fb);
  assert.equal(h.anchorSource, ANCHOR_SOURCE_FALLBACK);
  assert.equal(l.anchorSource, ANCHOR_SOURCE_FALLBACK);
  assert.deepEqual(h.anchorSourceErrors, ["FILE_MISSING"]);
  assert.deepEqual(strip(h), golden.higher);
  assert.deepEqual(strip(l), expectedLower);
  const file = getOwnerAnchors();
  for (const role of REQUIRED_CARD_ROLES) {
    // Owner recount 12/06 (21:01Z): the Submicro (1) roles are retired (retiredRoles) in the file and in the fallback alike.
    if (["submicro.w1.low", "submicro.w1.high"].includes(role)) { assert.equal(file.cardAnchors[role], undefined, role); assert.equal(FALLBACK_CARD_ANCHORS[role], undefined, role); continue; }
    assert.equal(file.cardAnchors[role].price, FALLBACK_CARD_ANCHORS[role].price, role);
    assert.equal(file.cardAnchors[role].sourceId, FALLBACK_CARD_ANCHORS[role].sourceId, role);
  }
});

test("reader fails closed on invalid files and says the source is a fallback", () => {
  const cases = {
    notJson: ["{oops", "FILE_UNREADABLE_OR_NOT_JSON"],
    wrongSchema: [JSON.stringify({...clone(), schema: "x"}), "SCHEMA_MISMATCH"],
    noFlags: [JSON.stringify({...clone(), noExecution: false}), "RESEARCH_FLAGS_MISSING"],
  };
  const badPrice = clone(); badPrice.anchors[0].price = 4807.1; cases.badPrice = [JSON.stringify(badPrice), "anchors[0]:PRICE_INVALID"];
  const badTime = clone(); badTime.anchors[0].timeAz = "noon"; cases.badTime = [JSON.stringify(badTime), "anchors[0]:TIME_INVALID"];
  const noBasis = clone(); delete noBasis.anchors[1].basis; cases.noBasis = [JSON.stringify(noBasis), "anchors[1]:BASIS_MISSING"];
  const dup = clone(); dup.anchors[1].id = dup.anchors[0].id; cases.dup = [JSON.stringify(dup), "anchors[1]:ID_DUPLICATE"];
  const missingRole = clone(); missingRole.anchors = missingRole.anchors.filter(a => a.cardRole !== "micro.w1.high");
  cases.missingRole = [JSON.stringify(missingRole), "CARD_ROLE_MISSING:micro.w1.high"];
  const candidateRole = clone(); candidateRole.anchors.find(a => a.cardRole === "primary.structuralReference").status = "CANDIDATE";
  cases.candidateRole = [JSON.stringify(candidateRole), "CARD_ROLE_NOT_OWNER_APPROVED:primary.structuralReference"];
  const noLabel = clone(); delete noLabel.anchors.find(a => a.cardRole === "intermediate.structuralReference").label;
  cases.noLabel = [JSON.stringify(noLabel), "CARD_ROLE_LABEL_MISSING:intermediate.structuralReference"];
  for (const [name, [content, error]] of Object.entries(cases)) {
    const loaded = loadOwnerAnchors({filePath: writeTmp(`${name}.json`, content)});
    assert.equal(loaded.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(loaded.errors.includes(error), `${name}: ${loaded.errors}`);
    assert.deepEqual(strip(higher(loaded)), golden.higher, name);
    assert.deepEqual(strip(lower(loaded)), expectedLower, name);
  }
  assert.deepEqual(validateOwnerAnchors(null), {valid: false, errors: ["DOCUMENT_NOT_OBJECT"]});
});

test("a valid changed file flows to the cards (file is the source of truth)", () => {
  const doc = clone();
  doc.anchors.find(a => a.cardRole === "submicro.w1.low").price = 7010; // synthetic
  const loaded = loadOwnerAnchors({filePath: writeTmp("changed.json", JSON.stringify(doc))});
  assert.equal(loaded.source, ANCHOR_SOURCE_FILE);
  const l = lower(loaded);
  assert.equal(l.submicro.structuralReference, 7010);
  assert.equal(l.micro.structuralReference, 6982.75);
});

test("sheet rows: A:F History layout, one row per anchor, tab by degree", () => {
  const rows = fileDoc.anchors.map(anchorToRow);
  // One row per anchor, except a SUPERSEDED anchor on the same point and status as an earlier SUPERSEDED row (review only, no
  // duplicate; degree recount 12/03): Submicro W2 7223.50 vs the flat A low, Micro W2 6982.75 vs the 11/29 Micro W1 low.
  // Owner recount 12/06: the retired Submicro (1) 7318 / 7432 points match the earlier SUPERSEDED Submicro W4 low 7318 / W5 inner 1
  // 7432 rows (same point, same status): review only.
  const reviewOnly = ["submicro-w2-low", "micro-w2-low-6982-75", "submicro-w1-low-7318-recount", "submicro-w1-high-7432-recount",
    // 12/06 15:39 AZ: Micro ① start 6982.75 superseded by 6983.75; same point / status as the earlier SUPERSEDED Micro W2 6982.75 row.
    "micro-w1-low-6982-75-recount",
    // 12/11 06:05 AZ: the Submicro A-B-C-D-E B 7273.25 (12/08 02:00) ends; same point / status as the SUPERSEDED Submicro 1 high row.
    "submicro-tri-b-high-7273-25",
    // 12/15 16:08 AZ: the owner Submicro (B) 7126.00 (12/15 00:20) sits on the 14:59 bot-count Submicro A start point (same point / status).
    "submicro-o1215-b-end-7062-25",
    // 12/16 06:17 AZ: the owner Micro (0)/(A)/(B) sit on the 12/15 Submicro (A)/(B) points (same point / status).
    "micro-o1216-a-start-7133-00", "micro-o1216-a-end-6975-00", "micro-o1216-b-end-7062-25",
    // 12/18 12:04 AZ: the new Minute (i) start / (1) / (2) / (3) points sit on the 12/17 Minute points (same point / status).
    "minute-r1218-i-start-6858-50", "minute-r1218-w1-start-6885-00", "minute-r1218-w1-end-6994-75", "minute-r1218-w2-low-6955-75", "minute-r1218-w3-high-7213-00",
    // 12/27 11:47 AZ: the Minute W1 start / W1 end / W2 and the Micro / Submicro W2 points sit on the 12/18 / 12/22 / 12/23 points (same point / status).
    "minute-r1227-w1-start-6858-50", "minute-r1227-w1-end-7213-00", "minute-r1227-w2-low-7154-75", "micro-r1227-w2-low-7280-50", "submicro-r1227-w2-low-7290-00"];
  assert.deepEqual(sheetRowsFromAnchors(fileDoc.anchors).map(r => r.anchorId), fileDoc.anchors.filter(a => !a.timeConflict && !reviewOnly.includes(a.id)).map(a => a.id));
  assert.equal(SHEET_HISTORY_COLUMNS.length, 6);
  for (const r of rows) assert.equal(r.values.length, 6);
  const byId = Object.fromEntries(rows.map(r => [r.anchorId, r]));
  assert.equal(byId["intermediate-structural-reference"].tab, "Intermediate History");
  assert.deepEqual(byId["intermediate-structural-reference"].values.slice(0, 5),
    ["2026-11-29 OWNER DECISION", "W1 UP origin (= owner-marked Primary W4 low)", "2026-11-20", "UNKNOWN", 6899]);
  assert.deepEqual(byId["submicro-w2-flat-b-high"].values.slice(0, 5),
    ["2026-12-01 OWNER DECISION (SUPERSEDED)", "W2 (expanded flat) — B ending high", "2026-11-30", "01:00", 7376.5]);
  assert.match(byId["submicro-w2-flat-b-high"].values[5], /^UNVERIFIED \/ SUPERSEDED · /);
  assert.match(byId["submicro-w2-flat-b-high"].values[5], /Superseded by submicro-w2-low\./);
  assert.deepEqual(anchorToRow(preRecount(fileDoc.anchors.find(a => a.id === "submicro-w2-low"))).values.slice(0, 5),
    ["2026-12-01 OWNER DECISION", "W2 low (W2 complete; W3 UP)", "2026-11-27", "08:00", 7223.5]);
  // Owner degree recount 12/03: the Submicro W2 7223.50 is Micro ② from 22:44Z (status row, never an edit).
  assert.deepEqual(byId["submicro-w2-low"].values.slice(0, 2), ["2026-12-01 OWNER DECISION (SUPERSEDED)", "W2 low (W2 complete; W3 UP)"]);
  assert.match(byId["submicro-w2-low"].values[5], /Superseded by micro-w2-low-7223-50-recount\./);
  assert.equal(byId["micro-w2-low"].tab, "Micro History");
  assert.match(byId["submicro-w2-flat-b-high"].values[5], /anchor submicro-w2-flat-b-high$/);
  assert.equal(byId["minor-w1-low-body-6933-75"].values[0], "2026-11-29 OWNER DECISION (SUPERSEDED)");
});

test("sheet rows: since filter, scanner label, existing-row skip, pure", () => {
  const anchors = [
    {id: "s1", degree: "submicro", wave: "C low", price: 7187.25, dateAz: "2026-12-01", timeAz: "09:10", basis: "UNVERIFIED",
      source: "synthetic scanner", decisionDate: "2026-12-01", status: "SCANNER_PROPOSAL"},
    {id: "o1", degree: "micro", wave: "W1 high", price: 7000, dateAz: "2026-11-27", timeAz: "08:00", basis: "UNVERIFIED",
      source: "synthetic", decisionDate: "2026-11-29", status: "OWNER_APPROVED"},
  ];
  const before = JSON.stringify(anchors);
  const since = sheetRowsFromAnchors(anchors, {since: "2026-11-30"});
  assert.deepEqual(since.map(r => r.anchorId), ["s1"]);
  assert.equal(since[0].values[0], `2026-12-01 ${SCANNER_LABEL}`);
  assert.match(since[0].values[5], new RegExp(`^${SCANNER_LABEL} · `));
  // existing hand-written row (different wording, "8:00", "7,000.00") is recognised; never duplicated
  const existing = {"Micro History": [["2026-11-29 OWNER DECISION (REVISED)", "W1 high — wording differs (hand)", "2026-11-27", "8:00", "7,000.00", "hand note"]]};
  assert.deepEqual(sheetRowsFromAnchors(anchors, {existingRowsByTab: existing}).map(r => r.anchorId), ["s1"]);
  // unknown time written as "—" in the sheet matches UNKNOWN
  const unknown = [{...anchors[1], timeAz: null}];
  assert.equal(sheetRowsFromAnchors(unknown, {existingRowsByTab: {"Micro History": [["2026-11-29 OWNER DECISION", "W1 high", "2026-11-27", "—", "7000", "y"]]}}).length, 0);
  // a row written by this script earlier is recognised by anchor id
  const written = {"Submicro History": [anchorToRow(anchors[0]).values]};
  assert.deepEqual(sheetRowsFromAnchors(anchors, {existingRowsByTab: written}).map(r => r.anchorId), ["o1"]);
  // a later decision date for the same point is a new row (append-only change record)
  const changed = [{...anchors[1], decisionDate: "2026-12-02", status: "SUPERSEDED"}];
  assert.equal(sheetRowsFromAnchors(changed, {existingRowsByTab: existing}).length, 1);
  assert.equal(JSON.stringify(anchors), before);
  assert.throws(() => sheetRowsFromAnchors(anchors, {since: "Nov 30"}), RangeError);
});

test("CLI prints JSON rows; fails closed (no rows) on an invalid file", () => {
  let out = "";
  assert.equal(runCli(["--since", "2026-11-30"], {log: s => { out += s; }}), 0);
  const parsed = JSON.parse(out);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.noGoogleWrite, true);
  assert.deepEqual(parsed.rows.map(r => r.anchorId), ["micro-w1-low", "micro-w1-high", "submicro-w2-flat-a-low", "submicro-w2-flat-b-high", "micro-w2-low",
    "micro-w1-low-6899", "micro-w1-high-7314-25", "submicro-w3-high", "submicro-w4-first-low", "submicro-w4-b-high", "submicro-w4-low-7376", "submicro-w4-low", "submicro-w5-inner1-high",
    "minute-w1-low", "minute-w1-high", "minute-w2-low", "minor-1-start-6899-recount", "micro-w1-high-7340-50-recount", "micro-w2-low-7223-50-recount",
    "micro-w3-high-7438-25-recount", "micro-w4-low-7318-recount", "submicro-w2-low-7394-25-recount",
    "submicro-w2-a-low-7392-75", "submicro-w2-b-high-7422-50",
    // Owner recount 12/06 (21:01Z): Micro red ③-⑤ and Minute (iii) / (iv) legs.
    "micro-w3-high-7428-25-red", "micro-w4-low-7380-50-red", "micro-w5-high-7437-red", "minute-w3-high-7437", "minute-w4-a-low-7315-50",
    "minute-w4-b-high-7433-50", "minute-w4-c-low-7278-75",
    // Owner point corrections 12/06 15:39 AZ.
    "minute-w1-low-6899-1400", "minute-w2-low-6983-75", "micro-w1-low-6983-75", "minute-w3-high-7437-25", "micro-w5-high-7437-25",
    // Owner degree shift 12/07 (15:32Z): Minute (i) / (ii) legs, Micro ⑤ 7438.25, Minor 1 / 2.
    "minute-w1-low-6982-50", "minute-w1-high-7438-25", "minute-w2-a-low-7315-50", "minute-w2-b-high-7433-50", "micro-w5-high-7438-25",
    "minor-w1-high-7314-25", "minor-w2-low-6983-75",
    // Owner 09:04 AZ (16:04Z): everything uses 6982.50.
    "minor-w2-low-6982-50", "micro-w1-low-6982-50",
    // Owner 12/08 06:12 AZ (13:12Z): Minute (ii) C end candidate, Submicro 1 high, Submicro 2 low so far.
    "minute-w2-c-low-7209-50", "submicro-s1-high-7273-25", "submicro-s2-low-7244-75",
    // Owner 12/08 08:41 AZ (15:41Z): owner invalidation 7190.00 (override of the 7209.50 line).
    "minute-w2-invalidation-7190",
    // Owner 12/08 15:03 AZ (22:03Z): Subminute A-B-C, (1) high, (2) low so far.
    "subminute-a-low-7212-25", "subminute-b-high-7273-25", "subminute-c-low-7212-75", "subminute-w1-high-7272-25", "subminute-w2-low-7250-50",
    // Owner 12/09 10:51 AZ (17:51Z): Submicro A-B-C-D-E (B 7273.25 = same point / status as the superseded Submicro 1 high: review only).
    "submicro-tri-a-low-7209-50", "submicro-tri-c-low-7212-75", "submicro-tri-d-high-7272-25", "submicro-tri-e-low-7212",
    // Owner 12/11 06:05 AZ (13:05Z): Submicro P14 A / B, the one stop line.
    "submicro-p14-a-low-6990-50", "submicro-p14-b-high-7083-25", "minute-w2-stop-line-6982-50-to-confirm", "minute-w2-stop-line-6982-50",
    // Owner 12/11 10:27-10:29 AZ: Submicro red (A) a-b-c (a start / a end / b / c end).
    "submicro-ra-a-low-6990-00", "submicro-ra-a-high-7082-25", "submicro-ra-b-low-7035-25", "submicro-ra-c-high-7126-50",
    "micro-ab-a-low-6991-50", "micro-ab-a-high-7133-00", "submicro-cb-a-low-7074-75", "submicro-cb-b-high-7130-25", "minute-w2-end-1214-6988-75", "micro-b-low-1214b-6975-00",
    "minute-ii1215-i-low-6898-00", "minute-ii1215-i-high-7438-25", "minute-ii1215-low-so-far-6920-75",
    "submicro-s1215-a-high-7062-25", "submicro-s1215-a-low-6920-75", "submicro-s1215-b-high-6959-00", "micro-m1215-high-7062-25", "micro-m1215-low-so-far-6893-75",
    "submicro-o1215-a-start-7133-00", "submicro-o1215-a-end-6975-00", "submicro-o1215-c-end-6893-75", "micro-o1216-c-end-6858-50",
    "submicro-o1216-w1-start-6858-50", "submicro-o1216-w1-end-6954-00", "submicro-o1216-w2-low-6885-00",
    "minute-r1217-i-start-6858-50", "minute-r1217-w1-start-6885-00", "minute-r1217-w1-end-6994-75", "minute-r1217-w2-low-6955-75", "minute-r1217-w3-high-7065-75",
    "minute-r1217-w4-low-7036-75", "minute-r1217-i-end-7213-00",
    "submicro-r1218-w1-start-7172-25", "submicro-r1218-w1-end-7229-00", "submicro-r1218-w2-low-7204-25", "submicro-r1218-w3-high-7296-25",
    "submicro-r1218-w4-low-7283-00", "submicro-r1218-w5-high-7320-00", "minute-r1218-w4-low-7154-75", "minute-r1218-i-end-7320-00", "submicro-r1222-w5-high-7370-75",
    "micro-r1222-a-end-7280-50", "submicro-r1222-a-end-7323-00", "submicro-r1222-b-end-7304-25",
    "micro-r1222-b-end-7335-00", "submicro-r1223-b-end-7290-00",
    "micro-r1227-w1-end-7370-75", "submicro-r1227-w1-end-7335-00",
    "submicro-r1229-a-start-7436-00", "submicro-r1229-a-end-7377-25", "submicro-r1229-b-end-7424-25"]); // no Sheet read given: every 12/01-12/11 change is proposed
  assert.deepEqual(parsed.skipped, []);
  // Same point as an earlier row (date/time/price): a new status -> its own row, reported for review; the same status (both
  // SUPERSEDED after the 12/03 degree recount) -> review only, no duplicate row.
  assert.deepEqual(parsed.mismatches.map(m => [m.anchorId, m.kind, m.sheetStatus, m.fileStatus, m.action]),
    [["submicro-w2-low", "WAVE_LABEL_DIFFERS", "SUPERSEDED", "SUPERSEDED", "REVIEW_ONLY_NO_ROW"],
     ["micro-w2-low-6982-75", "WAVE_LABEL_DIFFERS", "SUPERSEDED", "SUPERSEDED", "REVIEW_ONLY_NO_ROW"],
     ["micro-w1-low-6982-75-recount", "WAVE_LABEL_DIFFERS", "SUPERSEDED", "SUPERSEDED", "REVIEW_ONLY_NO_ROW"],
     ["micro-w1-high-7340-50-recount", "STATUS_DIFFERS", "SUPERSEDED", "OWNER_APPROVED", "APPEND_NEW_ROW_NEVER_EDIT"],
     ["micro-w2-low-7223-50-recount", "STATUS_DIFFERS", "SUPERSEDED", "OWNER_APPROVED", "APPEND_NEW_ROW_NEVER_EDIT"],
     // 12/06: the retired Submicro (1) points match earlier SUPERSEDED rows with the same status -> review only.
     ["submicro-w1-low-7318-recount", "WAVE_LABEL_DIFFERS", "SUPERSEDED", "SUPERSEDED", "REVIEW_ONLY_NO_ROW"],
     ["submicro-w1-high-7432-recount", "WAVE_LABEL_DIFFERS", "SUPERSEDED", "SUPERSEDED", "REVIEW_ONLY_NO_ROW"],
     // 12/07: Minute (ii) A / B sit on the same points as the retired (iv) A / B (planned SUPERSEDED above): new status -> own row.
     ["minute-w2-a-low-7315-50", "STATUS_DIFFERS", "SUPERSEDED", "OWNER_APPROVED", "APPEND_NEW_ROW_NEVER_EDIT"],
     ["minute-w2-b-high-7433-50", "STATUS_DIFFERS", "SUPERSEDED", "OWNER_APPROVED", "APPEND_NEW_ROW_NEVER_EDIT"],
     // 12/09: Submicro B 7273.25 (12/08 02:00) sits on the superseded Submicro 1 high point; both SUPERSEDED since 12/11: review only.
     ["submicro-tri-b-high-7273-25", "WAVE_LABEL_DIFFERS", "SUPERSEDED", "SUPERSEDED", "REVIEW_ONLY_NO_ROW"],
     // 12/15 16:08: the owner Submicro (B) 7126.00 = the 14:59 bot-count A start point (both owner approved): review only.
     ["submicro-o1215-b-end-7062-25", "WAVE_LABEL_DIFFERS", "SUPERSEDED", "SUPERSEDED", "REVIEW_ONLY_NO_ROW"],
     ["micro-o1216-a-start-7133-00", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     ["micro-o1216-a-end-6975-00", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     ["micro-o1216-b-end-7062-25", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     // 12/18 12:04: the new Minute (0) and (3) points sit on 12/17 Minute points with another wave name (both owner approved): review only.
     ["minute-r1218-w1-start-6885-00", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     ["minute-r1218-w3-high-7213-00", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     // 12/27 11:47: the Minute W1 start / W1 end / W2 and the Micro / Submicro W2 points sit on earlier points with another wave name (both owner approved): review only.
     ["minute-r1227-w1-start-6858-50", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     ["minute-r1227-w1-end-7213-00", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     ["minute-r1227-w2-low-7154-75", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     ["micro-r1227-w2-low-7280-50", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"],
     ["submicro-r1227-w2-low-7290-00", "WAVE_LABEL_DIFFERS", "OWNER_APPROVED", "OWNER_APPROVED", "REVIEW_ONLY_NO_ROW"]]);
  out = "";
  assert.equal(runCli(["--file", writeTmp("bad.json", "{")], {log: s => { out += s; }}), 1);
  assert.deepEqual(JSON.parse(out), {ok: false, anchorSource: ANCHOR_SOURCE_FALLBACK, errors: ["FILE_UNREADABLE_OR_NOT_JSON"], rows: []});
});

// ---- Review fixes (PR #451 review at 5d0204c) ----
const base = {id: "submicro-w2-flat-a-low", degree: "submicro", wave: "W2 (expanded flat) — A ending low", price: 7223.5,
  dateAz: "2026-11-30", timeAz: "08:00", basis: "UNVERIFIED", source: "synthetic", decisionDate: "2026-11-30", status: "CANDIDATE"};
const sheetWith = a => ({"Submicro History": [anchorToRow(a).values]});

test("same-day corrections emit a new row (price, time, CANDIDATE->OWNER_APPROVED) and are reported", () => {
  const written = sheetWith(base);
  assert.equal(planSheetSync([base], {existingRowsByTab: written}).rows.length, 0); // identical content: skip
  for (const [name, change, fields] of [
    ["price", {price: 7217.5}, ["price"]],
    ["time", {timeAz: "12:00"}, ["timeAz"]],
    ["status", {status: "OWNER_APPROVED"}, ["status"]],
  ]) {
    const plan = planSheetSync([{...base, ...change}], {existingRowsByTab: written});
    assert.equal(plan.rows.length, 1, name);
    assert.equal(plan.mismatches.length, 1, name);
    assert.deepEqual(plan.mismatches[0].fields, fields, name);
    assert.equal(plan.mismatches[0].action, "APPEND_NEW_ROW_NEVER_EDIT", name);
    assert.equal(plan.mismatches[0].arrayIndex, 0, name);
    assert.equal(plan.mismatches[0].sheetRow, 1, name);
    assert.deepEqual(written["Submicro History"][0], anchorToRow(base).values, `${name}: existing row untouched`);
  }
  const st = planSheetSync([{...base, status: "OWNER_APPROVED"}], {existingRowsByTab: written});
  assert.equal(st.mismatches[0].kind, "STATUS_DIFFERS");
  assert.equal(st.rows[0].values[0], "2026-11-30 OWNER DECISION");
});

test("status mismatches with hand-written Sheet rows are listed (Sheet CANDIDATE vs file OWNER_APPROVED)", () => {
  const existing = {"Submicro History": [
    ["2026-11-29 OWNER RESEARCH / PENDING PRICE BASIS", "W1 low", "2026-11-25", "9:30", "7005.25", "UNVERIFIED / CANDIDATE · notes"],
  ]};
  const anchor = preRecount(fileDoc.anchors.find(a => a.id === "submicro-w1-low")); // as it stood before the 12/03 recount
  const plan = planSheetSync([anchor], {existingRowsByTab: existing});
  assert.equal(plan.rows.length, 1);
  assert.deepEqual(plan.mismatches.map(m => [m.anchorId, m.kind, m.sheetStatus, m.fileStatus]),
    [["submicro-w1-low", "STATUS_DIFFERS", "CANDIDATE", "OWNER_APPROVED"]]);
  assert.equal(sheetRowStatus(["2026-11-29 OWNER DECISION (REVISED)", "", "", "", "", "supersedes row 26"]), "OWNER_APPROVED");
  assert.equal(sheetRowStatus(["2026-11-29 OWNER DECISION (SUPERSEDED)", "", "", "", "", ""]), "SUPERSEDED");
  assert.equal(sheetRowStatus([`2026-12-01 ${SCANNER_LABEL}`, "", "", "", "", ""]), "SCANNER_PROPOSAL");
});

test("anchors with timeConflict are never synced", () => {
  const plan = planSheetSync([{...base, timeConflict: true}]);
  assert.deepEqual(plan.rows, []);
  assert.deepEqual(plan.skipped, [{anchorId: base.id, reason: "TIME_CONFLICT_OWNER_TO_CONFIRM"}]);
});

test("semantic validation falls back with errors listed", () => {
  const role = (doc, r) => doc.anchors.find(a => a.cardRole === r);
  const cases = [];
  let d = clone(); role(d, "micro.w1.low").price = 7400; cases.push(["lowAboveHigh", d, "W1_LENGTH_NOT_POSITIVE:micro"]);
  d = clone(); role(d, "submicro.w1.high").price = 7005.25; cases.push(["zeroLength", d, "W1_LENGTH_NOT_POSITIVE:submicro"]);
  d = clone(); role(d, "primary.structuralReference").price = 48070; cases.push(["primary48070", d, `anchors[${d.anchors.indexOf(role(d, "primary.structuralReference"))}]:PRICE_OUT_OF_RANGE`]);
  d = clone(); role(d, "micro.w1.high").dateAz = null; cases.push(["nullDate", d, "CARD_ROLE_DATE_MISSING:micro.w1.high"]);
  d = clone(); role(d, "submicro.w1.low").timeAz = null; cases.push(["nullTime", d, "CARD_ROLE_TIME_MISSING:submicro.w1.low"]);
  d = clone(); role(d, "micro.w1.low").degree = "primary"; cases.push(["degreeRole", d, "CARD_ROLE_DEGREE_MISMATCH:micro.w1.low"]);
  d = clone(); role(d, "micro.w1.low").cardNote = 5; cases.push(["cardNoteNumber", d, `anchors[${d.anchors.indexOf(role(d, "micro.w1.low"))}]:CARD_NOTE_NOT_TEXT`]);
  d = clone(); role(d, "micro.w1.low").timeConflict = true; cases.push(["cardTimeConflict", d, "CARD_ROLE_TIME_CONFLICT:micro.w1.low"]);
  d = clone(); d.anchors[0].id = "Primary Ref"; cases.push(["idFormat", d, "anchors[0]:ID_FORMAT_INVALID"]);
  for (const [name, doc, error] of cases) {
    const loaded = loadOwnerAnchors({filePath: writeTmp(`sem-${name}.json`, JSON.stringify(doc))});
    assert.equal(loaded.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(loaded.errors.includes(error), `${name}: ${loaded.errors}`);
    assert.deepEqual(strip(higher(loaded)), golden.higher, name);
    assert.deepEqual(strip(lower(loaded)), expectedLower, name);
  }
});

test("fallback logs exactly one warning line; valid file logs none", () => {
  const lines = [];
  resetOwnerAnchorsCacheForTests();
  const fb = getOwnerAnchors({filePath: join(tmp, "missing.json"), warn: m => lines.push(m)});
  getOwnerAnchors({warn: m => lines.push(m)}); // cached: no second read or warning
  assert.equal(fb.source, ANCHOR_SOURCE_FALLBACK);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /FALLBACK_BUILT_IN: FILE_MISSING/);
  resetOwnerAnchorsCacheForTests();
  const ok = getOwnerAnchors({warn: m => lines.push(m)});
  assert.equal(ok.source, ANCHOR_SOURCE_FILE);
  assert.equal(lines.length, 1);
});

// ---- Re-review fixes (PR #451 re-review at 752b81b) ----
const w2 = {id: "minor-w2-low", degree: "minor", wave: "W2 low", price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30",
  basis: "UNVERIFIED", source: "synthetic", decisionDate: "2026-12-03", status: "CANDIDATE"};
const handRows = [
  ["MINOR HISTORY", "", "", "", "", ""], ["note", "", "", "", "", ""], ["note", "", "", "", "", ""],
  ["Model / Source", "Wave / Anchor", "Date (AZ)", "Time (AZ)", "ES Price", "Original Evidence / Status"],
  ["2026-11-29 OWNER RESEARCH / PENDING PRICE BASIS", "W2 low", "2026-11-25", "7:30", "6982.75", "UNVERIFIED / CANDIDATE · notes"],
  ["2026-11-30 OWNER DECISION", "W2 low", "2026-11-25", "7:30", "6982.75", "approved"],
];

test("R1: compared with the LATEST row for the point, so a demotion emits a status row + mismatch", () => {
  const plan = planSheetSync([w2], {existingRowsByTab: {"Minor History": handRows}});
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].values[0], "2026-12-03 OWNER RESEARCH / PENDING PRICE BASIS");
  assert.deepEqual(plan.mismatches.map(m => [m.kind, m.sheetStatus, m.fileStatus, m.sheetRow]),
    [["STATUS_DIFFERS", "OWNER_APPROVED", "CANDIDATE", 6]]);
  // approved anchor vs same history: latest already approved -> nothing
  assert.deepEqual(planSheetSync([{...w2, status: "OWNER_APPROVED"}], {existingRowsByTab: {"Minor History": handRows}}),
    {rows: [], mismatches: [], skipped: []});
  // idempotent: after appending the planned row, a second run is empty
  const after = {"Minor History": [...handRows, plan.rows[0].values]};
  assert.deepEqual(planSheetSync([w2], {existingRowsByTab: after}), {rows: [], mismatches: [], skipped: []});
});

test("R2: wave wording and date formats are normalized; a near-match is reported, not duplicated", () => {
  const micro = {id: "micro-w1-low", degree: "micro", wave: "W1 low", price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30",
    basis: "UNVERIFIED", source: "synthetic", decisionDate: "2026-11-29", status: "OWNER_APPROVED"};
  for (const [wave, date] of [["Micro W1 low", "2026-11-25"], ["W1 starting low", "11/25/2026"], ["W1 low — wick (= Minor W2 low)", "11-25-2026"]]) {
    const ex = {"Micro History": [["2026-11-29 OWNER DECISION", wave, date, "7:30 AZ", "6,982.75", "x"]]};
    assert.deepEqual(planSheetSync([micro], {existingRowsByTab: ex}), {rows: [], mismatches: [], skipped: []}, wave);
  }
  // different label for the same date/time/price: mismatch only, no duplicate row
  const near = {"Micro History": [["2026-11-29 OWNER DECISION", "W2 origin", "11/25/2026", "07:30", "6982.75", "x"]]};
  const plan = planSheetSync([micro], {existingRowsByTab: near});
  assert.deepEqual(plan.rows, []);
  assert.deepEqual(plan.mismatches.map(m => [m.kind, m.action, m.sheetRow]), [["WAVE_LABEL_DIFFERS", "REVIEW_ONLY_NO_ROW", 1]]);
  // near-match with a different status: the status change is still appended
  const nearCand = {"Micro History": [["2026-11-29 OWNER RESEARCH / PENDING PRICE BASIS", "W2 origin", "2026-11-25", "07:30", "6982.75", "x"]]};
  const p2 = planSheetSync([micro], {existingRowsByTab: nearCand});
  assert.equal(p2.rows.length, 1);
  assert.deepEqual(p2.mismatches[0].fields, ["wave", "status"]);
  // sub-waves after a dash stay distinct
  const flatA = {...base, timeAz: "08:00"};
  const asB = {"Submicro History": [["2026-11-30 OWNER RESEARCH / PENDING PRICE BASIS", "W2 (expanded flat) — B ending high", "2026-11-30", "08:00", "7223.5", "x"]]};
  assert.equal(planSheetSync([flatA], {existingRowsByTab: asB}).mismatches[0].kind, "WAVE_LABEL_DIFFERS");
});

test("R3: cardNote is required on the Micro W1 low card anchor", () => {
  const d = clone(); delete d.anchors.find(a => a.cardRole === "micro.w1.low").cardNote;
  const loaded = loadOwnerAnchors({filePath: writeTmp("no-card-note.json", JSON.stringify(d))});
  assert.equal(loaded.source, ANCHOR_SOURCE_FALLBACK);
  assert.ok(loaded.errors.includes("CARD_ROLE_CARD_NOTE_MISSING:micro.w1.low"), String(loaded.errors));
  assert.equal(lower(loaded).micro.w1.low.note, "MINOR W2 LOW");
});

test("R4: mismatches carry the live 1-based Sheet row and the array index", () => {
  const rowsOnly = handRows.slice(4); // as if read from A5:F
  const plan = planSheetSync([w2], {existingRowsByTab: {"Minor History": {startRow: 5, rows: rowsOnly}}});
  assert.equal(plan.mismatches[0].sheetRow, 6);
  assert.equal(plan.mismatches[0].arrayIndex, 1);
  const fromTop = planSheetSync([w2], {existingRowsByTab: {"Minor History": handRows}});
  assert.equal(fromTop.mismatches[0].sheetRow, 6);
  assert.equal(fromTop.mismatches[0].arrayIndex, 5);
});

test("the only card-output change vs pre-change code is the owner's W1 high time correction", () => {
  const l = strip(lower(null));
  const patched = JSON.parse(JSON.stringify(l));
  patched.micro.w1.high.timeAz = golden.lower.micro.w1.high.timeAz;
  patched.submicro.w1.high.timeAz = golden.lower.submicro.w1.high.timeAz;
  assert.deepEqual(patched, golden.lower);
  assert.equal(golden.lower.micro.w1.high.timeAz, "11:30");
  assert.deepEqual(strip(higher(null)), golden.higher); // Intermediate/Primary unchanged
});

test("Nov 30 manager-written Sheet rows are recognised: no duplicates", () => {
  // Synthetic copies of the row shapes the manager appended (time "~01:50", "0:30", A "TIME CORRECTION").
  const ex = {
    "Micro History": {startRow: 21, rows: [["2026-11-30 OWNER DECISION (TIME CORRECTION)", "W1 high — time corrected", "2026-11-27", "~01:50", "7340.5", "Owner approved feed times."]]},
    "Submicro History": {startRow: 25, rows: [
      ["2026-11-30 OWNER DECISION (TIME CORRECTION)", "W1 high — time corrected", "2026-11-27", "~01:50", "7340.5", "Owner approved feed times."],
      ["2026-11-30 OWNER DECISION (TIME CORRECTION)", "W2 (expanded flat) — A ending low", "2026-11-27", "8:00", "7223.5", "Owner approved 11/30. CANDIDATE."],
      ["2026-11-30 OWNER DECISION (TIME CORRECTION)", "W2 (expanded flat) — B ending high", "2026-11-30", "0:30", "7376.5", "Owner approved feed time. CANDIDATE."],
      ["2026-11-30 OWNER RESEARCH / PENDING PRICE BASIS", "W2 (expanded flat) — B ending high (time corrected)", "2026-11-30", "1:00", "7376.5", "UNVERIFIED / CANDIDATE · Owner 11/30 10:51 AZ: B top at 1:00 AM (replaces 00:30). Price 7376.50 vs 7374.50 pending owner."],
    ]},
    "Primary History": {startRow: 15, rows: [["2026-11-30 OWNER CONFIRMATION", "Structural reference — W1 high (W4 overlap line)", "2022-01-04", "—", "4807", "Owner confirmed 4807."]]},
  };
  const ids = ["micro-w1-high", "submicro-w1-high", "submicro-w2-flat-a-low", "submicro-w2-flat-b-high", "primary-structural-reference"];
  // The flat A/B anchors as they stood on Nov 30 (CANDIDATE); the file now has them SUPERSEDED (owner 2026-12-01).
  const nov30 = a => {
    if (!a.originalDecisionDate) return a;
    const {supersededFromUtc, supersededOn, supersededBy, supersededReason, ...rest} = a;
    return {...rest, status: a.id.startsWith("submicro-w2-flat") ? "CANDIDATE" : "OWNER_APPROVED", decisionDate: a.originalDecisionDate};
  };
  const plan = planSheetSync(fileDoc.anchors.filter(a => ids.includes(a.id)).map(preRecount).map(nov30), {existingRowsByTab: ex});
  assert.deepEqual(plan, {rows: [], mismatches: [], skipped: []});
  // File before the 12/03 degree recount: the supersede is a new append-only status row per flat anchor, never an edit.
  const now = planSheetSync(fileDoc.anchors.filter(a => ids.includes(a.id)).map(preRecount), {existingRowsByTab: ex});
  // (Without the 12/01 Sheet rows in this read; the A11 test covers the owner's rows 22-26 / 31-33.)
  assert.deepEqual(now.rows.map(r => [r.anchorId, r.values[0]]),
    [["micro-w1-high", "2026-12-01 OWNER DECISION (SUPERSEDED)"], ["submicro-w2-flat-a-low", "2026-12-01 OWNER DECISION (SUPERSEDED)"], ["submicro-w2-flat-b-high", "2026-12-01 OWNER DECISION (SUPERSEDED)"]]);
  assert.deepEqual(now.mismatches.map(m => [m.anchorId, m.kind, m.sheetStatus, m.fileStatus]),
    [["micro-w1-high", "STATUS_DIFFERS", "OWNER_APPROVED", "SUPERSEDED"], ["submicro-w2-flat-a-low", "STATUS_DIFFERS", "CANDIDATE", "SUPERSEDED"], ["submicro-w2-flat-b-high", "STATUS_DIFFERS", "CANDIDATE", "SUPERSEDED"]]);
  assert.equal(sheetRowStatus(ex["Submicro History"].rows[1]), "CANDIDATE");
  assert.equal(sheetRowStatus(ex["Primary History"].rows[0]), "OWNER_APPROVED");
});

// ---- N1 (PR #451 review 7285936646): status only from explicit labels ----
test("N1: CANDIDATE in column F counts only as a status label, never as any mention", () => {
  const row = (a, f) => [a, "W2 low", "2026-11-25", "07:30", "6982.75", f];
  assert.equal(sheetRowStatus(row("2026-12-01 OWNER DECISION", "Owner approved; was CANDIDATE in row 23.")), "OWNER_APPROVED");
  assert.equal(sheetRowStatus(row("2026-12-01 OWNER DECISION", "Previously a CANDIDATE, now approved")), "OWNER_APPROVED");
  assert.equal(sheetRowStatus(row("2026-12-01 OWNER DECISION", "UNVERIFIED / CANDIDATE · HOLD: notes")), "CANDIDATE");
  assert.equal(sheetRowStatus(row("2026-11-30 OWNER DECISION (TIME CORRECTION)", "Owner approved 11/30; now after W1 high (~01:50), so A/W1 order resolved. CANDIDATE.")), "CANDIDATE");
  assert.equal(sheetRowStatus(row("2026-11-30 OWNER DECISION (TIME CORRECTION)", "Owner approved feed time 11/30: 12:30 AM AZ. CANDIDATE. C targets unchanged: 7259.50.")), "CANDIDATE");
  assert.equal(sheetRowStatus(row("2026-12-01 OWNER DECISION", "CANDIDATE. Owner to confirm.")), "CANDIDATE");
  // hidden-disagreement repro: file CANDIDATE, latest Sheet row approved -> new row + mismatch
  const anchor = {id: "minor-w2-low", degree: "minor", wave: "W2 low", price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30",
    basis: "UNVERIFIED", source: "synthetic", decisionDate: "2026-12-02", status: "CANDIDATE"};
  const plan = planSheetSync([anchor], {existingRowsByTab: {"Minor History": [row("2026-12-01 OWNER DECISION", "Owner approved; was CANDIDATE in row 23.")]}});
  assert.equal(plan.rows.length, 1);
  assert.deepEqual(plan.mismatches.map(m => [m.kind, m.sheetStatus, m.fileStatus]), [["STATUS_DIFFERS", "OWNER_APPROVED", "CANDIDATE"]]);
});

test("N1: OWNER CONFIRMATION is approval only as the exact column A label", () => {
  const row = a => [a, "Structural reference", "2022-01-04", "—", "4807", "note"];
  assert.equal(sheetRowStatus(row("2026-11-30 OWNER CONFIRMATION")), "OWNER_APPROVED");
  assert.equal(sheetRowStatus(row("OWNER CONFIRMED")), "OWNER_APPROVED");
  for (const a of ["2026-12-01 AWAITING OWNER CONFIRMATION", "2026-12-01 OWNER CONFIRMATION REQUESTED",
    "2026-12-01 NEEDS OWNER CONFIRMATION", "2026-12-01 PENDING OWNER CONFIRMATION", "OWNER CONFIRMATION PENDING"]) {
    assert.equal(sheetRowStatus(row(a)), "PENDING_OWNER_CONFIRMATION", a);
  }
  assert.equal(sheetRowStatus(row("2026-12-01 OWNER CONFIRMATION OF SOMETHING")), "UNKNOWN"); // not exact: never approved
  // an approved anchor vs an "awaiting confirmation" latest row is reported, not hidden
  const anchor = {id: "primary-structural-reference", degree: "primary", wave: "Structural reference", price: 4807, dateAz: "2022-01-04",
    timeAz: null, basis: "UNVERIFIED", source: "synthetic", decisionDate: "2026-11-29", status: "OWNER_APPROVED"};
  const plan = planSheetSync([anchor], {existingRowsByTab: {"Primary History": [row("2026-12-01 AWAITING OWNER CONFIRMATION")]}});
  assert.equal(plan.mismatches[0].sheetStatus, "PENDING_OWNER_CONFIRMATION");
  assert.equal(plan.rows.length, 1);
});

test("B high 01:00 with priceToConfirm syncs (not blocked) and a bad flag type fails closed", () => {
  const b = fileDoc.anchors.find(a => a.id === "submicro-w2-flat-b-high");
  assert.equal(planSheetSync([b]).rows.length, 1);
  assert.deepEqual(planSheetSync([b]).skipped, []);
  const d = clone(); d.anchors.find(a => a.id === "submicro-w2-flat-b-high").priceToConfirm = "yes";
  const loaded = loadOwnerAnchors({filePath: writeTmp("bad-price-flag.json", JSON.stringify(d))});
  assert.equal(loaded.source, ANCHOR_SOURCE_FALLBACK);
  assert.ok(loaded.errors.some(e => e.endsWith(":PRICE_TO_CONFIRM_NOT_BOOLEAN")));
});

test("owner 12/01 ~17:00 AZ: Submicro W3 high 7428.25, W4 started; card role submicro.w3.high from 12/02 00:00Z (A14)", () => {
  const loaded = loadOwnerAnchors();
  assert.equal(loaded.source, ANCHOR_SOURCE_FILE);
  const a = preRecount(loaded.anchors.find(x => x.id === "submicro-w3-high"));
  assert.equal(a.status, "OWNER_APPROVED");
  // Owner degree recount 12/03: 7428.25 stays the card's W3 high until 22:44Z, then it is history (Micro ③ is 7438.25).
  assert.deepEqual([loaded.anchors.find(x => x.id === "submicro-w3-high").status, loaded.anchors.find(x => x.id === "submicro-w3-high").supersededFromUtc], ["SUPERSEDED", RECOUNT_UTC]);
  assert.equal(a.degree, "submicro");
  assert.equal(a.price, 7428.25);
  assert.deepEqual([a.dateAz, a.timeAz, a.parentLabel], ["2026-12-01", "13:45", "Micro W3"]);
  // A14: card role submicro.w3.high (optional role, point in time from publishFromUtc 2026-12-02T00:00Z).
  assert.equal(a.cardRole, "submicro.w3.high");
  assert.equal(a.publishFromUtc, "2026-12-02T00:00:00Z");
  // Facts: W3 length, W5 cap, W4 retracement map rounded with the playbook rule.
  const round = v => Math.round(v / 0.25) * 0.25;
  const w3 = a.price - a.w3Origin;
  assert.equal(w3, 204.75);
  assert.ok(w3 < a.w1Length);
  assert.equal(a.w5MustBeShorterThan, w3);
  for (const l of a.w4RetracementLevels) assert.equal(l.price, round(a.price - w3 * l.ratio));
  assert.deepEqual(a.w4RetracementLevels.map(l => l.price), [7380, 7350, 7326]); // 0.5 = 7325.875 -> 7326.00
  assert.equal(a.w4OverlapLine, 7340.5);
  assert.equal(a.earlyWarningPrice, 7359.25);
  assert.equal(a.confluenceOutcome.flag, "HIGH_CONFLUENCE");
  assert.equal(a.confluenceOutcome.fibLevel.price - a.price, a.confluenceOutcome.pivotDistanceToFib);
  // The W2 low stays (until the 12/03 22:44Z degree recount); before 00:00Z no W3-high role is in force (earlier cards unchanged).
  const preRc = loaded.cardAnchorsAt(Date.parse("2026-12-03T22:43:00Z"));
  assert.equal(preRc["submicro.w2.low"].price, 7223.5);
  assert.equal(preRc["submicro.w3.high"].price, 7428.25);
  assert.equal(loaded.cardAnchors["submicro.w3.high"], undefined); // history from 22:44Z (Micro ③ 7438.25)
  assert.ok(!Object.keys(loaded.cardAnchorsAt(Date.parse("2026-12-01T23:59:59Z"))).some(r => r.includes("w3")));
  // Sheet: logged in Submicro History row 34, so the sync plan skips it when that row is read back.
  const row = anchorToRow(a);
  const rows = Array(33).fill(null).map(() => ["x", "x", "x", "x", "x", "x"]);
  rows.push(row.values);
  const plan = planSheetSync([a], {existingRowsByTab: {"Submicro History": rows}});
  assert.deepEqual(plan.rows, []);
  assert.deepEqual(plan.skipped, [{anchorId: "submicro-w3-high", reason: "LOGGED_IN_SHEET", tab: "Submicro History", sheetRow: 34}]);
});
