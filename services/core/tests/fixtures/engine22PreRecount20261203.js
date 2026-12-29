// Engine 22 tests: the owner-anchor file as it stood BEFORE the owner degree recount of 2026-12-03 15:44 AZ (22:44Z).
// Scenario tests written for the earlier counts (Micro W3 from 6982.75, Submicro W1-W5 / diagonal / W5 inner) run on it, so
// they keep testing what they were written for; the recount itself is covered in engine22DegreeRecount20261203.test.js.
// Pure: returns a new document; the input is not mutated.
export const RECOUNT_UTC = "2026-12-03T22:44:00Z";
// Owner 12/03 16:19 AZ: Submicro (2) is an ABC (from 23:19Z).
export const W2_ABC_UTC = "2026-12-03T23:19:00Z";
const RECOUNT_DAY = [RECOUNT_UTC, W2_ABC_UTC];
export const RECOUNT_DECISION_IDS = ["degree-ladder-and-chart-colours-20261203", "owner-degree-recount-20261203", "submicro-2-zigzag-abc-c-down-20261203"];
export const W2_ABC_DECISION_IDS = ["submicro-2-zigzag-abc-c-down-20261203"];
export const W2_ABC_RULE_IDS = ["submicro-w2-below-7318-20261203"];
export const RECOUNT_SUPERSEDED_COUNT_ID = "submicro-w5-diagonal-and-micro-w3-from-6982-75";
// Owner recount 2026-12-06 (21:01Z): Micro red count, Minute (iv), Submicro (1)/(2) retired. Tests of the earlier counts run on
// the file as it stood before it (pre1206Doc); the 12/06 change is covered in engine22MinuteW4Recount20261206.test.js.
export const RECOUNT_1206_UTC = "2026-12-06T21:01:00Z";
// Owner point corrections 2026-12-06 15:39 AZ (22:39Z), stripped together with the 12/06 recount.
export const POINTS_1206_UTC = "2026-12-06T22:39:00Z";
const DAY_1206 = [RECOUNT_1206_UTC, POINTS_1206_UTC];
export const RECOUNT_1206_DECISION_IDS = ["owner-recount-minute-iv-20261206", "submicro-card-minute-iv-c-targets-20261206", "minute-iv-hard-limit-w1-top-20261206", "minute-points-correction-20261206", "minute-chart-labels-20261206"];
export const RECOUNT_1206_SUPERSEDED_COUNT_ID = "micro-5-up-from-7318-and-submicro-1-2";
// Sheet rows the 12/06 change added to loggedInSheet of earlier anchors (Micro History rows 33-34).
const ROWS_1206 = new Set(["Micro History#33", "Micro History#34"]);
// Owner degree shift 2026-12-07 08:18-08:34 AZ (15:32Z): Minute (i) 6982.50 -> 7438.25, Minute (ii) DOWN candidate, Minor 1 / 2.
// Tests of the 12/06 count run on the file as it stood before it (pre1207Doc); the 12/07 change is covered in
// engine22MinuteW2Recount20261207.test.js.
export const RECOUNT_1207_UTC = "2026-12-07T15:32:00Z";
export const RECOUNT_1207_DECISION_IDS = ["minute-ii-degree-shift-20261207", "minute-ii-lines-approved-20261207"];
// Owner 09:04 AZ (16:04Z): everything uses 6982.50 (Minor 2 low, Micro ① start). Stripped together with the 12/07 shift.
export const POINTS_1207_UTC = "2026-12-07T16:04:00Z";
export const POINTS_1207_DECISION_IDS = ["low-6982-50-everywhere-20261207"];
// Owner 2026-12-08 06:12 AZ (13:12Z): Minute (ii) C end candidate 7209.50, Submicro 1 high 7273.25, Submicro 2 low so far 7244.75. Tests of
// the 12/07 count run on the file as it stood before it (pre1312Doc); the 12/08 change is covered in
// engine22MinuteIiiSubmicro2Cards20261208.test.js.
export const RECOUNT_1208_UTC = "2026-12-08T13:12:00Z";
export const RECOUNT_1208_DECISION_IDS = ["minute-iii-submicro-1-2-20261208"];
// Owner 2026-12-08 08:41 AZ (15:41Z): owner invalidation 7190.00 (override of the 7209.50 line). Stripped first (pre1541Doc); covered in
// engine22OwnerInvalidation7190.test.js.
export const OWNER_INVALIDATION_1208_UTC = "2026-12-08T15:41:00Z";
export const OWNER_INVALIDATION_1208_DECISION_IDS = ["minute-w2-owner-invalidation-7190-20261208"];
// Owner 2026-12-08 15:03 AZ (22:03Z): Subminute A-B-C + (1) / (2); Submicro 1 / 2 points superseded. Stripped first (pre2203Doc); covered in
// engine22SubminuteAbc20261208.test.js.
export const SUBMINUTE_ABC_1208_UTC = "2026-12-08T22:03:00Z";
export const SUBMINUTE_ABC_1208_DECISION_IDS = ["subminute-abc-before-wave-1-20261208"];
// Owner 2026-12-09 10:51 AZ (17:51Z): Submicro A-B-C-D-E waiting on direction; Subminute (0) (its points end). Stripped first
// (pre1751Doc); covered in engine22SubmicroAbcdeWait20261209.test.js.
export const TRIANGLE_1209_UTC = "2026-12-09T17:51:00Z";
export const TRIANGLE_1209_DECISION_IDS = ["submicro-abcde-waiting-direction-20261209"];
// Owner 2026-12-11 06:05 AZ (13:05Z): Submicro P14 A-B-C after the Minute (ii) low, one stop line; the 12/08-12/09 C low / 7190 / A-B-C-D-E
// end. Stripped first (pre1305Doc); covered in engine22SubmicroP14Abc20261211.test.js.
export const P14_1211_UTC = "2026-12-11T13:05:00Z";
// Owner 06:43 AZ (13:43Z) confirmation of the stop line 6982.50 is stripped with it.
export const STOP_LINE_1211_UTC = "2026-12-11T13:43:00Z";
export const P14_1211_DECISION_IDS = ["submicro-p14-abc-after-minute-ii-low-20261211", "stop-line-parent-hard-limit-20261211"];
// Six-box card ladder decision (owner 12/11 07:08 / 07:21 AZ, #765; effectiveFromUtc 16:30Z) is stripped with the P14 day too.
export const LADDER6_1211_DECISION_IDS = ["card-ladder-six-box-20261211"];
// Submicro red (A) a-b-c (owner 12/11 10:27-10:29 AZ; switch = decision effectiveFromUtc) is stripped with the P14 day too (by role, so a
// moved switch time needs no fixture change); covered in engine22SubmicroRedAAbc20261211.test.js.
export const RED_A_ABC_1211_DECISION_IDS = ["submicro-red-a-abc-20261211"];
// Owner 12/14 Micro (A)/(B) + Submicro c-down (switch = decision effectiveFromUtc) is stripped with it (by role); covered in
// engine22MicroAbSubmicroC20261214.test.js.
// Owner 12/15 Minute (ii) not done (minute.ii1215.* + its decision) is stripped with it too; covered in engine22MinuteIi1215.test.js.
export const MICRO_AB_1214_DECISION_IDS = ["micro-ab-submicro-c-20261214", "stop-line-off-20261214", "minute-ii-not-done-20261215", "micro-submicro-bot-count-20261215", "submicro-owner-abc-20261215", "micro-owner-abc-20261216", "primary4-end-candidate-20261216", "submicro-123-count-20261216", "minute-ii-submicro-a-20261217", "submicro-w5-up-20261218", "minute-ii-20261218", "minute-i-tied-submicro-20261219", "submicro-w5-six-fibs-20261221", "submicro-card-simple-20261221", "submicro-w5-complete-a-down-20261222", "minute-i-end-submicro-six-20261222", "micro-intraday-ruler-20261222", "micro-b-submicro-abc-20261222", "micro-c-submicro-a-20261222", "micro-b-submicro-c-20261223", "count-line-7510-20261224", "minute3-micro3-submicro5-20261227", "submicro-c-micro-w4-20261229"];
export function preMicroAb1214Doc(doc) {
  const d = JSON.parse(JSON.stringify(doc));
  d.anchors = d.anchors.filter(a => !/^(micro\.ab\.|submicro\.cb\.|minute\.w2\.end\.1214$|micro\.b\.low\.1214b$|minute\.ii1215\.|submicro\.s1215\.|micro\.m1215\.|submicro\.o1215\.|micro\.o1216\.|submicro\.o1216\.|minute\.r1217\.|submicro\.r1218\.|minute\.r1218\.|submicro\.r1222\.|micro\.r1222\.|submicro\.r1223\.|minute\.r1227\.|micro\.r1227\.|submicro\.r1227\.|micro\.r1229\.|submicro\.r1229\.)/.test(String(a.cardRole ?? "")));
  d.policyDecisions = d.policyDecisions.filter(p => !MICRO_AB_1214_DECISION_IDS.includes(p.id));
  return d;
}
export function preRedAAbcDoc(doc) {
  const d = preMicroAb1214Doc(doc);
  d.anchors = d.anchors.filter(a => !String(a.cardRole ?? "").startsWith("submicro.ra."));
  d.policyDecisions = d.policyDecisions.filter(p => !RED_A_ABC_1211_DECISION_IDS.includes(p.id));
  return d;
}
export function pre1305Doc(doc) {
  const d = preRedAAbcDoc(doc);
  const day = [P14_1211_UTC, STOP_LINE_1211_UTC];
  d.anchors = d.anchors.filter(a => !day.includes(a.publishFromUtc)).map(a => {
    if (a.supersededFromUtc !== P14_1211_UTC) return a;
    const {supersededFromUtc, supersededNote, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.policyDecisions = d.policyDecisions.filter(p => !P14_1211_DECISION_IDS.includes(p.id) && !LADDER6_1211_DECISION_IDS.includes(p.id));
  return d;
}
export function pre1751Doc(doc) {
  const d = pre1305Doc(doc);
  d.anchors = d.anchors.filter(a => a.publishFromUtc !== TRIANGLE_1209_UTC).map(a => {
    if (a.supersededFromUtc !== TRIANGLE_1209_UTC) return a;
    const {supersededFromUtc, supersededNote, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.policyDecisions = d.policyDecisions.filter(p => !TRIANGLE_1209_DECISION_IDS.includes(p.id));
  return d;
}
export function pre2203Doc(doc) {
  const d = pre1751Doc(doc);
  d.anchors = d.anchors.filter(a => a.publishFromUtc !== SUBMINUTE_ABC_1208_UTC).map(a => {
    if (a.supersededFromUtc !== SUBMINUTE_ABC_1208_UTC) return a;
    const {supersededFromUtc, supersededNote, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.policyDecisions = d.policyDecisions.filter(p => !SUBMINUTE_ABC_1208_DECISION_IDS.includes(p.id));
  return d;
}
export function pre1541Doc(doc) {
  const d = pre2203Doc(doc);
  d.anchors = d.anchors.filter(a => a.publishFromUtc !== OWNER_INVALIDATION_1208_UTC).map(a => {
    if (a.supersededFromUtc !== OWNER_INVALIDATION_1208_UTC) return a;
    const {supersededFromUtc, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.policyDecisions = d.policyDecisions.filter(p => !OWNER_INVALIDATION_1208_DECISION_IDS.includes(p.id));
  return d;
}
export function pre1312Doc(doc) {
  const d = pre1541Doc(doc);
  d.anchors = d.anchors.filter(a => a.publishFromUtc !== RECOUNT_1208_UTC).map(a => {
    if (a.supersededFromUtc !== RECOUNT_1208_UTC) return a;
    const {supersededFromUtc, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.policyDecisions = d.policyDecisions.filter(p => !RECOUNT_1208_DECISION_IDS.includes(p.id));
  return d;
}
export function pre1604Doc(doc) {
  const d = pre1312Doc(doc);
  d.anchors = d.anchors.filter(a => a.publishFromUtc !== POINTS_1207_UTC).map(a => {
    if (a.supersededFromUtc !== POINTS_1207_UTC) return a;
    const {supersededFromUtc, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.policyDecisions = d.policyDecisions.filter(p => !POINTS_1207_DECISION_IDS.includes(p.id));
  return d;
}
export function loadPre1604(loadOwnerAnchors, liveFilePath) {
  const doc = pre1604Doc(JSON.parse(fs.readFileSync(liveFilePath, "utf8")));
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e22-pre-1604-")), "owner-anchors.pre-1604.json");
  fs.writeFileSync(filePath, JSON.stringify(doc, null, 2) + "\n");
  return {doc, anchors: loadOwnerAnchors({filePath}), filePath};
}
export function pre1207Doc(doc) {
  const d = pre1604Doc(doc);
  d.anchors = d.anchors.filter(a => a.publishFromUtc !== RECOUNT_1207_UTC).map(a => {
    if (a.supersededFromUtc !== RECOUNT_1207_UTC) return a;
    const {supersededFromUtc, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.policyDecisions = d.policyDecisions.filter(p => !RECOUNT_1207_DECISION_IDS.includes(p.id));
  d.updatedAz = "2026-12-06";
  return d;
}
export function loadPre1207(loadOwnerAnchors, liveFilePath) {
  const doc = pre1207Doc(JSON.parse(fs.readFileSync(liveFilePath, "utf8")));
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e22-pre-1207-")), "owner-anchors.pre-1207.json");
  fs.writeFileSync(filePath, JSON.stringify(doc, null, 2) + "\n");
  return {doc, anchors: loadOwnerAnchors({filePath}), filePath};
}
export function pre1206Doc(doc) {
  const d = pre1207Doc(doc);
  d.anchors = d.anchors.filter(a => !DAY_1206.includes(a.publishFromUtc)).map(a => {
    const out = {...a};
    if (Array.isArray(out.loggedInSheet)) out.loggedInSheet = out.loggedInSheet.filter(x => !ROWS_1206.has(`${x.tab}#${x.row}`));
    if (!DAY_1206.includes(out.supersededFromUtc)) return out;
    const {supersededFromUtc, supersededBy, ...rest} = out;
    return {...rest, status: "OWNER_APPROVED"};
  });
  delete d.retiredRoles;
  d.policyDecisions = d.policyDecisions.filter(p => !RECOUNT_1206_DECISION_IDS.includes(p.id));
  d.supersededCounts = d.supersededCounts.filter(c => c.id !== RECOUNT_1206_SUPERSEDED_COUNT_ID);
  d.updatedAz = "2026-12-03";
  return d;
}
export function preRecountDoc(doc) {
  const d = pre1206Doc(doc);
  d.anchors = d.anchors.filter(a => !RECOUNT_DAY.includes(a.publishFromUtc)).map(a => {
    if (a.supersededFromUtc !== RECOUNT_UTC) return a;
    const {supersededFromUtc, supersededOn, supersededBy, supersededReason, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.transitionRules = d.transitionRules.filter(r => !RECOUNT_DAY.includes(r.watchFromUtc) && !W2_ABC_RULE_IDS.includes(r.id)).map(r => {
    if (r.replacedFromUtc !== RECOUNT_UTC) return r;
    const {replacedFromUtc, replacedByRuleIds, ...rest} = r;
    return rest;
  });
  d.policyDecisions = d.policyDecisions.filter(p => !RECOUNT_DECISION_IDS.includes(p.id));
  d.supersededCounts = d.supersededCounts.filter(c => c.id !== RECOUNT_SUPERSEDED_COUNT_ID);
  d.updatedAz = "2026-12-02";
  return d;
}
// The file as it stood before the owner's 16:19 AZ update (23:19Z): the degree recount without the Submicro (2) ABC.
export function preW2AbcDoc(doc) {
  const d = pre1206Doc(doc);
  d.anchors = d.anchors.filter(a => a.publishFromUtc !== W2_ABC_UTC).map(a => {
    if (a.supersededFromUtc !== W2_ABC_UTC) return a;
    const {supersededFromUtc, supersededOn, supersededBy, supersededReason, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.transitionRules = d.transitionRules.filter(r => !W2_ABC_RULE_IDS.includes(r.id)).map(r => {
    if (r.replacedFromUtc !== W2_ABC_UTC) return r;
    const {replacedFromUtc, replacedByRuleIds, ...rest} = r;
    return rest;
  });
  d.policyDecisions = d.policyDecisions.filter(p => !W2_ABC_DECISION_IDS.includes(p.id));
  return d;
}
// Loads the pre-recount document through the real reader (written to a temp file): {doc, anchors, filePath}.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
export function loadPreRecount(loadOwnerAnchors, liveFilePath) {
  const doc = preRecountDoc(JSON.parse(fs.readFileSync(liveFilePath, "utf8")));
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e22-pre-recount-")), "owner-anchors.pre-recount.json");
  fs.writeFileSync(filePath, JSON.stringify(doc, null, 2) + "\n");
  return {doc, anchors: loadOwnerAnchors({filePath}), filePath};
}
// Loads the file as it stood before the owner recount of 2026-12-06 (21:01Z): {doc, anchors, filePath}.
export function loadPre1206(loadOwnerAnchors, liveFilePath) {
  const doc = pre1206Doc(JSON.parse(fs.readFileSync(liveFilePath, "utf8")));
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e22-pre-1206-")), "owner-anchors.pre-1206.json");
  fs.writeFileSync(filePath, JSON.stringify(doc, null, 2) + "\n");
  return {doc, anchors: loadOwnerAnchors({filePath}), filePath};
}
