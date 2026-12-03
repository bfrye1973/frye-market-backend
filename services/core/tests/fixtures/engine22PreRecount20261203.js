// Engine 22 tests: the owner-anchor file as it stood BEFORE the owner degree recount of 2026-12-03 15:44 AZ (22:44Z).
// Scenario tests written for the earlier counts (Micro W3 from 6982.75, Submicro W1-W5 / diagonal / W5 inner) run on it, so
// they keep testing what they were written for; the recount itself is covered in engine22DegreeRecount20261203.test.js.
// Pure: returns a new document; the input is not mutated.
export const RECOUNT_UTC = "2026-12-03T22:44:00Z";
export const RECOUNT_DECISION_IDS = ["degree-ladder-and-chart-colours-20261203", "owner-degree-recount-20261203"];
export const RECOUNT_SUPERSEDED_COUNT_ID = "submicro-w5-diagonal-and-micro-w3-from-6982-75";
export function preRecountDoc(doc) {
  const d = JSON.parse(JSON.stringify(doc));
  d.anchors = d.anchors.filter(a => a.publishFromUtc !== RECOUNT_UTC).map(a => {
    if (a.supersededFromUtc !== RECOUNT_UTC) return a;
    const {supersededFromUtc, supersededOn, supersededBy, supersededReason, ...rest} = a;
    return {...rest, status: "OWNER_APPROVED"};
  });
  d.transitionRules = d.transitionRules.filter(r => r.watchFromUtc !== RECOUNT_UTC).map(r => {
    if (r.replacedFromUtc !== RECOUNT_UTC) return r;
    const {replacedFromUtc, replacedByRuleIds, ...rest} = r;
    return rest;
  });
  d.policyDecisions = d.policyDecisions.filter(p => !RECOUNT_DECISION_IDS.includes(p.id));
  d.supersededCounts = d.supersededCounts.filter(c => c.id !== RECOUNT_SUPERSEDED_COUNT_ID);
  d.updatedAz = "2026-12-02";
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
