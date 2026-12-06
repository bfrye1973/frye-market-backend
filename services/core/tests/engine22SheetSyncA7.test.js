// Engine 22 Recorder A7 (issue #450): scheduled Master Sheet sync, dry-run append plan.
// Sheet rows: a copy of the live History tabs read 2026-12-02 (three very long cells shortened in the
// middle; prefix and the trailing "anchor <id>" token kept), plus the owner's 12/03 degree-recount rows read
// 2026-12-03 (Micro 27-32, Submicro 41-46, Minute 1-18, Minor 31-32, Intermediate 10, Start Here 9). Anchors/decisions/rules: the repo file,
// plus synthetic entries. No market data, no network.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DEFAULT_OWNER_ANCHORS_FILE} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {pre1206Doc} from "./fixtures/engine22PreRecount20261203.js";
import {
  buildAppendPlan, planDecisionAndRuleSync, decisionRows, ruleRows, rulePhase, decisionDegrees, decisionTimeAz,
  normalizeExistingRows, readExistingTabs, sheetRowStatus, decisionTabs, START_HERE_TAB, runCli, MASTER_SHEET_ID, DEFAULT_SHEET_LEDGER_FILE,
} from "../scripts/engine22SheetRowsFromAnchors.js";

const read = p => JSON.parse(readFileSync(p, "utf8"));
const SHEET_FILE = new URL("./fixtures/engine22MasterSheetHistory20261203.json", import.meta.url);
const sheet = () => read(SHEET_FILE);
// The anchor file as it stood when this Sheet copy was read (before the owner recount of 2026-12-06, 21:01Z; that change and its
// Sheet rows are covered in engine22MinuteW4Recount20261206.test.js).
const doc = () => pre1206Doc(read(DEFAULT_OWNER_ANCHORS_FILE));
const ledger = read(DEFAULT_SHEET_LEDGER_FILE);
const EMPTY_LEDGER = {decisions: {}, rules: {}};
const tmp = mkdtempSync(join(tmpdir(), "e22-a7-"));
const writeTmp = (name, obj) => { const p = join(tmp, name); writeFileSync(p, typeof obj === "string" ? obj : JSON.stringify(obj)); return p; };
const cli = argv => { let out = ""; const code = runCli(argv, {log: s => { out += s; }}); return {code, out, json: JSON.parse(out)}; };
// Simulates the Sheets connector append: rows go to the end of their tab, nothing else changes.
const applyPlan = (existing, append) => {
  const next = JSON.parse(JSON.stringify(existing));
  for (const r of append) {
    const e = next[r.tab];
    assert.equal(e.startRow + e.rows.length, r.expectedRow, `expectedRow for ${r.tab}`);
    e.rows.push(r.values);
  }
  return next;
};

const GENERIC = ["wick-extremes-all-degrees", "master-sheet-append-only", "engine22-team", "engine22-recorder", "sync-schedule-globex"];
const notStartHere = rows => rows.filter(r => r.tab !== START_HERE_TAB);

test("live Sheet copy: History tabs already hold every anchor, decision and rule; only Start Here rows are new", () => {
  const plan = buildAppendPlan(doc(), {existingRowsByTab: sheet(), ledger});
  assert.deepEqual(notStartHere(plan.append), []);
  // owner 2026-12-03: team/process decisions (no degree) go to "Start Here". On this copy (9 Start Here rows; row 9 = the
  // owner's 12/03 degree-ladder row, logged in the ledger) the plan puts them at rows 10-14; a live run plans from its own read.
  assert.deepEqual(plan.append.map(r => [r.tab, r.expectedRow, r.kind, r.id]), GENERIC.map((id, i) => [START_HERE_TAB, 10 + i, "decision", id]));
  for (const r of plan.append) {
    assert.equal(r.range, "'Start Here'!A:F");
    assert.equal(r.values.length, 6);
    assert.match(r.values[5], new RegExp(`^UNVERIFIED / OWNER_APPROVED · .* · decision ${r.id}$`));
  }
  assert.deepEqual(plan.append[0].values.slice(0, 5), ["2026-11-29 OWNER DECISION", "Owner decision: wick-extremes-all-degrees", "2026-11-29", "—", "—"]);
  assert.deepEqual(plan.unrouted, []);
  // idempotent: once appended, nothing more
  assert.deepEqual(buildAppendPlan(doc(), {existingRowsByTab: applyPlan(sheet(), plan.append), ledger}).append, []);
  assert.deepEqual(plan.withheld, []);
  assert.deepEqual(plan.mismatches, []);
  assert.deepEqual(plan.existingRowCounts, {"Primary History": 15, "Intermediate History": 10, "Minor History": 32, "Minute History": 18, "Micro History": 32, "Submicro History": 46, "Start Here": 9});
  const ruleSkips = plan.skipped.filter(s => s.kind === "rule").map(s => [s.id, s.tab, s.sheetRow]);
  assert.deepEqual(ruleSkips, [
    ["micro-submicro-flat-to-w3-20261201", "Micro History", 22], ["micro-submicro-flat-to-w3-20261201", "Submicro History", 31],
    ["submicro-w3-from-7223-50-20261201", "Submicro History", 34], ["micro-w3-from-6982-75-20261201", "Micro History", 27],
    ["submicro-w4-overlap-20261202", "Submicro History", 39], ["submicro-w3-extending-20261202", "Submicro History", 36],
    ["submicro-w4-flat-invalid-20261202", "Submicro History", 37], ["submicro-w5-below-w4-low-20261203", "Submicro History", 39],
    ["submicro-w5-below-7315-50-20261203", "Submicro History", 41], ["micro-w5-below-7315-50-20261203", "Micro History", 31],
    ["submicro-3-below-7318-20261203", "Submicro History", 45], ["submicro-w2-below-7318-20261203", "Submicro History", 46]]);
  // Owner degree recount 12/03: every new and superseded anchor is already in the owner's rows (loggedInSheet / ledger anchors).
  const anchorSkips = Object.fromEntries(plan.skipped.filter(x => x.kind === "anchor").map(x => [x.id, [x.reason, x.tab, x.sheetRow]]));
  assert.deepEqual(anchorSkips["micro-w4-low-7318-recount"], ["LOGGED_IN_SHEET", "Micro History", 30]);
  assert.deepEqual(anchorSkips["minute-w2-low"], ["LOGGED_IN_SHEET", "Minute History", 16]);
  assert.deepEqual(anchorSkips["submicro-w4-low"], ["LOGGED_IN_SHEET_LEDGER", "Submicro History", 41]);
  assert.deepEqual(anchorSkips["micro-w2-low-6982-75"], ["LOGGED_IN_SHEET_LEDGER", "Micro History", 27]);
  assert.deepEqual(anchorSkips["minor-w1-high"], ["LOGGED_IN_SHEET_LEDGER", "Minor History", 31]);
  // Owner 12/03 16:19 AZ: Submicro (2) ABC (rows 45-46); the (2) 7394.25 end is superseded by row 45.
  assert.deepEqual(anchorSkips["submicro-w2-a-low-7392-75"], ["LOGGED_IN_SHEET", "Submicro History", 45]);
  assert.deepEqual(anchorSkips["submicro-w2-b-high-7422-50"], ["LOGGED_IN_SHEET", "Submicro History", 46]);
  assert.deepEqual(anchorSkips["submicro-w2-low-7394-25-recount"], ["LOGGED_IN_SHEET_LEDGER", "Submicro History", 45]);
});

test("without the legacy ledger every decision/rule gets a row; F starts 'UNVERIFIED / <STATUS> ·'; token at the end", () => {
  const plan = buildAppendPlan(doc(), {existingRowsByTab: sheet(), ledger: EMPTY_LEDGER});
  assert.equal(plan.append.length, 49);
  assert.equal(notStartHere(plan.append).length, 43);
  for (const r of plan.append) {
    assert.equal(r.values.length, 6);
    assert.match(r.values[5], /^UNVERIFIED \/ (OWNER_APPROVED|SUPERSEDED|REJECTED) · /);
    assert.match(r.values[5], r.kind === "decision" ? new RegExp(`· decision ${r.id}$`) : r.kind === "anchor" ? new RegExp(`· anchor ${r.id}$`) : new RegExp(`· rule ${r.id} ${r.phase}$`));
    assert.equal(r.range, `'${r.tab}'!A:F`);
  }
  assert.deepEqual(plan.append.filter(r => r.tab === "Submicro History").map(r => r.expectedRow), Array.from({length: 28}, (_, i) => 47 + i));
  assert.deepEqual(plan.append.filter(r => r.tab === "Micro History").map(r => r.expectedRow), [33, 34, 35, 36, 37, 38, 39, 40, 41]);
  const rej = plan.append.find(r => r.id === "submicro-w3-extending-20261202");
  assert.deepEqual(rej.values.slice(0, 5), ["2026-12-02 OWNER RULE CHANGE", "Kill rule FIRED — alternate REJECTED: 10m close above 7428.25", "2026-12-02", "10:25", 7428.25]);
  assert.equal(sheetRowStatus(rej.values), "REJECTED");
  const flat = plan.append.find(r => r.id === "submicro-w4-flat-invalid-20261202");
  // W5 UP (owner 12/02 20:49 AZ): the W4 kill rules are replaced; owner recount 12/03 11:33 AZ: the 7376.00 kill fired and is
  // confirmed, the overlap proposal is resolved (diagonal accepted), the 7315.50 kill is armed.
  assert.deepEqual(flat.values.slice(0, 5), ["2026-12-02 OWNER RULE CHANGE", "Kill rule REPLACED: 10m close above 7457.75", "2026-12-02", "20:49", 7457.75]);
  const w5 = plan.append.find(r => r.id === "submicro-w5-below-w4-low-20261203");
  assert.deepEqual(w5.values.slice(0, 5), ["2026-12-03 OWNER RULE CHANGE", "Kill rule FIRED — alternate CONFIRMED: 10m close below 7376.00", "2026-12-03", "11:33", 7376]);
  const ov = plan.append.find(r => r.id === "submicro-w4-overlap-20261202");
  assert.deepEqual(ov.values.slice(0, 5), ["2026-12-03 OWNER RULE CHANGE", "Kill rule FIRED — alternate REJECTED: 10m close below 7340.50", "2026-12-03", "11:33", 7340.5]);
  // Owner degree recount 12/03 15:44 AZ: the Submicro 7315.50 kill is replaced by the Micro ⑤ kill at the same price.
  const k2 = plan.append.find(r => r.id === "submicro-w5-below-7315-50-20261203");
  assert.deepEqual(k2.values.slice(0, 5), ["2026-12-03 OWNER RULE CHANGE", "Kill rule REPLACED: 10m close below 7315.50", "2026-12-03", "15:44", 7315.5]);
  const k3 = plan.append.find(r => r.id === "micro-w5-below-7315-50-20261203");
  assert.deepEqual([k3.tab, ...k3.values.slice(0, 5)], ["Micro History", "2026-12-03 OWNER RULE CHANGE", "Kill rule ARMED: 10m close below 7315.50", "2026-12-03", "15:44", 7315.5]);
  const rc = plan.append.filter(r => r.id === "owner-degree-recount-20261203").map(r => r.tab);
  assert.deepEqual(rc, ["Intermediate History", "Minor History", "Minute History", "Micro History", "Submicro History"]);
  const b = plan.append.find(r => r.id === "submicro-w4-expanded-flat-b-7438-25");
  assert.deepEqual(b.values.slice(0, 5), ["2026-12-02 OWNER DECISION", "Owner decision: submicro-w4-expanded-flat-b-7438-25", "2026-12-02", "10:20", "—"]);
  // idempotent: after appending the plan, the next run appends nothing (token dedupe)
  const after = applyPlan(sheet(), plan.append);
  assert.deepEqual(buildAppendPlan(doc(), {existingRowsByTab: after, ledger: EMPTY_LEDGER}).append, []);
});

test("new anchor, decision and rule change append once, at the end, existing rows untouched", () => {
  const d = doc();
  d.anchors.push({id: "submicro-w4-c-low-synthetic", degree: "submicro", wave: "W4 C low (synthetic)", price: 7361, dateAz: "2026-12-03", timeAz: "09:10",
    basis: "UNVERIFIED", source: "synthetic", decisionDate: "2026-12-03", status: "OWNER_APPROVED"});
  d.policyDecisions.push({id: "submicro-w4-complete-synthetic", decisionDate: "2026-12-03", decision: "Owner (11:05 AZ): synthetic W4 complete.", source: "synthetic"});
  d.transitionRules.find(r => r.id === "submicro-w4-flat-invalid-20261202").state = "REJECTED";
  Object.assign(d.transitionRules.find(r => r.id === "submicro-w4-flat-invalid-20261202"), {decidedOn: "2026-12-03", decidedAtUtc: "2026-12-03T18:00:00Z"});
  const before = sheet();
  const frozen = JSON.stringify(before);
  const all = buildAppendPlan(d, {existingRowsByTab: before, ledger});
  assert.equal(JSON.stringify(before), frozen, "Sheet copy not mutated");
  const plan = {append: notStartHere(all.append)};
  assert.deepEqual(plan.append.map(r => [r.kind, r.id, r.phase ?? null, r.expectedRow]), [
    ["anchor", "submicro-w4-c-low-synthetic", null, 47],
    ["decision", "submicro-w4-complete-synthetic", null, 48],
    ["rule", "submicro-w4-flat-invalid-20261202", "REJECTED", 49]]);
  assert.equal(plan.append[0].values[5].startsWith("UNVERIFIED / OWNER_APPROVED · "), true);
  assert.deepEqual(plan.append[2].values.slice(0, 4), ["2026-12-03 OWNER RULE CHANGE", "Kill rule FIRED — alternate REJECTED: 10m close above 7457.75", "2026-12-03", "11:00"]);
  const after = applyPlan(before, all.append);
  for (const [tab, e] of Object.entries(before)) assert.deepEqual(after[tab].rows.slice(0, e.rows.length), e.rows, `${tab}: existing rows unchanged`);
  assert.deepEqual(buildAppendPlan(d, {existingRowsByTab: after, ledger}).append, []);
});

test("rule phases come from the rule's own fields; a new phase is a new row, an old phase is not repeated", () => {
  const base = {id: "r1", degrees: ["micro"], killRule: {timeframe: "10m", type: "CLOSE_BELOW", price: 7000}, ownerCount: "c", alternate: {label: "alt"},
    watchFromUtc: "2026-12-03T15:00:00Z", registeredOn: "2026-12-03", state: "CURRENT"};
  assert.deepEqual(rulePhase(base), {phase: "ARMED", status: "OWNER_APPROVED", atUtc: "2026-12-03T15:00:00Z", eventDate: "2026-12-03"});
  assert.equal(rulePhase({...base, replacedFromUtc: "2026-12-04T00:00:00Z"}).phase, "REPLACED");
  assert.equal(rulePhase({...base, replacedFromUtc: "2026-12-04T00:00:00Z"}).eventDate, "2026-12-03"); // 17:00 AZ on 12/03
  assert.equal(rulePhase({...base, state: "CONFIRMED", decidedOn: "2026-12-04"}).status, "OWNER_APPROVED");
  const armed = {"Micro History": {startRow: 1, rows: [ruleRows(base)[0].values]}};
  assert.deepEqual(planDecisionAndRuleSync({transitionRules: [base]}, {existingRowsByTab: armed}).rows, []);
  const confirmed = {...base, state: "CONFIRMED", decidedOn: "2026-12-04", decidedAtUtc: "2026-12-04T16:00:00Z"};
  const out = planDecisionAndRuleSync({transitionRules: [confirmed]}, {existingRowsByTab: armed}).rows;
  assert.deepEqual(out.map(r => [r.phase, r.values[2], r.values[3]]), [["CONFIRMED", "2026-12-04", "09:00"]]);
  assert.deepEqual(planDecisionAndRuleSync({transitionRules: [{...base, degrees: []}]}, {existingRowsByTab: armed}).unrouted, [{kind: "rule", id: "r1", reason: "NO_DEGREE_TAB"}]);
});

test("legacy ledger only skips when that row is in the read and its column A carries the event date", () => {
  const d = doc();
  const only = {policyDecisions: d.policyDecisions.filter(p => p.id === "submicro-w4-expanded-flat-b-7438-25"), transitionRules: []};
  assert.equal(planDecisionAndRuleSync(only, {existingRowsByTab: sheet(), ledger}).rows.length, 0);
  // row 36 not in the read (partial read) -> appended, never assumed
  const partial = sheet(); partial["Submicro History"].rows.length = 35;
  assert.equal(planDecisionAndRuleSync(only, {existingRowsByTab: partial, ledger}).rows.length, 1);
  // ledger points at a row of another date -> appended
  const wrong = {decisions: {"submicro-w4-expanded-flat-b-7438-25": [{tab: "Submicro History", row: 34}]}};
  assert.equal(planDecisionAndRuleSync(only, {existingRowsByTab: sheet(), ledger: wrong}).rows.length, 1);
});

test("Start Here not read (tab missing or read failed): its decision rows are withheld, never appended", () => {
  const s = sheet(); delete s[START_HERE_TAB];
  const plan = buildAppendPlan(doc(), {existingRowsByTab: s, ledger});
  assert.deepEqual(plan.append, []);
  assert.deepEqual(plan.withheld.map(w => [w.tab, w.id, w.reason]), [...GENERIC, "degree-ladder-and-chart-colours-20261203"].map(id => [START_HERE_TAB, id, "TAB_NOT_READ"]));
  // a read with no values (failed, or a substituted empty tab) is rejected: never "values: []" instead
  s[START_HERE_TAB] = {range: "'Start Here'!A1:F500", majorDimension: "ROWS"};
  assert.deepEqual(buildAppendPlan(doc(), {existingRowsByTab: s, ledger}).tabsRejected, [{tab: START_HERE_TAB, reason: "NO_VALUES"}]);
});

test("rows for a tab that was not read are withheld (fail closed), not appended", () => {
  const s = sheet(); delete s["Submicro History"];
  const plan = buildAppendPlan(doc(), {existingRowsByTab: s, ledger});
  assert.equal(plan.append.some(r => r.tab === "Submicro History"), false);
  assert.ok(plan.withheld.length > 0);
  assert.ok(plan.withheld.every(w => w.tab === "Submicro History" && w.reason === "TAB_NOT_READ"));
});

test("decision degree routing and owner-time parsing", () => {
  assert.deepEqual(decisionDegrees({id: "micro-submicro-w2-complete-w3-up"}), ["micro", "submicro"]);
  assert.deepEqual(decisionDegrees({id: "engine22-team"}), []);
  assert.deepEqual(decisionDegrees({id: "x", degrees: ["minor", "bogus"]}), ["minor"]);
  assert.equal(decisionTimeAz("Owner (10:20 AZ): B topped"), "10:20");
  assert.equal(decisionTimeAz("Owner (~17:00 AZ): W3 high"), "17:00");
  assert.equal(decisionTimeAz("Owner (04:51-04:55 AZ): W4 low"), "04:51");
  assert.equal(decisionTimeAz("Owner degree mapping (12/01 11:31 AZ): teal"), "11:31");
  assert.equal(decisionTimeAz("Micro W2 complete at 7223.50 (2026-11-27 08:00 AZ)"), "—"); // pivot time, not the call time
  assert.deepEqual(decisionRows({id: "engine22-team", decisionDate: "2026-11-30", decision: "x", source: "y"}).map(r => r.tab), [START_HERE_TAB]);
  assert.deepEqual(decisionTabs({id: "micro-submicro-w2-complete-w3-up"}), ["Micro History", "Submicro History"]);
  assert.deepEqual(decisionTabs({id: "x", degrees: []}), [START_HERE_TAB]);
});

test("connector get_values responses are accepted as-is (read from row 1)", () => {
  const n = normalizeExistingRows({"Micro History": {range: "'Micro History'!A1:F500", values: [["a"], ["b"]]}, "Minor History": [["h"]]});
  assert.deepEqual(n, {"Micro History": {startRow: 1, rows: [["a"], ["b"]]}, "Minor History": {startRow: 1, rows: [["h"]]}});
  assert.deepEqual(readExistingTabs({"Micro History": {range: "Micro History!A1:F500", values: []}}).rejected, []);
});

// Sentinel HOLD @4e83833: every bad read of a tab must withhold that tab's rows, never plan duplicates.
const badRead = (name, entry, reason) => test(`fail closed: ${name} -> Submicro rows withheld (${reason})`, () => {
  const s = sheet(); s["Submicro History"] = typeof entry === "function" ? entry() : entry;
  const plan = buildAppendPlan(doc(), {existingRowsByTab: s, ledger});
  assert.deepEqual(notStartHere(plan.append), []);
  assert.deepEqual(plan.tabsRejected, [{tab: "Submicro History", reason}]);
  assert.ok(plan.withheld.length > 0);
  assert.ok(plan.withheld.every(w => w.tab === "Submicro History" && w.reason === reason));
});
badRead("connector error object", {error: "PERMISSION_DENIED"}, "NO_VALUES");
badRead("empty-range response without values", {range: "'Submicro History'!A1:F500", majorDimension: "ROWS"}, "NO_VALUES");
badRead("rows not an array", {startRow: 1, rows: "x"}, "NO_VALUES");
badRead("null entry", null, "NOT_A_READ");
badRead("range of another tab", () => ({range: "'Micro History'!A1:F500", values: sheet()["Micro History"].rows}), "RANGE_TAB_MISMATCH");
badRead("read starting at row 20", () => ({range: "'Submicro History'!A20:F500", values: sheet()["Submicro History"].rows.slice(19)}), "NOT_FROM_ROW_1");
badRead("startRow 20", () => ({startRow: 20, rows: sheet()["Submicro History"].rows.slice(19)}), "NOT_FROM_ROW_1");
badRead("read cut off at the 500-row cap", () => ({range: "'Submicro History'!A1:F500", values: Array.from({length: 500}, (_, i) => sheet()["Submicro History"].rows[i] ?? ["x"])}), "READ_CAP_REACHED");
badRead("plain array at the cap", () => Array.from({length: 500}, () => ["x"]), "READ_CAP_REACHED");
badRead("read cut off at its own range end", () => ({range: "'Submicro History'!A1:F36", values: sheet()["Submicro History"].rows}), "READ_CAP_REACHED");
badRead("empty values array (substituted for a failed read)", {range: "'Submicro History'!A1:F500", values: []}, "EMPTY_READ");
badRead("empty rows array", {startRow: 1, rows: []}, "EMPTY_READ");
badRead("empty plain array", [], "EMPTY_READ");
badRead("unparseable range", () => ({range: "Submicro History", values: sheet()["Submicro History"].rows}), "RANGE_UNPARSEABLE");

test("--since: undated decisions and rules never pass the filter", () => {
  const r = planDecisionAndRuleSync({transitionRules: [{id: "x", degrees: ["micro"], state: "CURRENT", killRule: {price: 7000}}],
    policyDecisions: [{id: "micro-undated", decision: "d", source: "s"}]}, {existingRowsByTab: {"Micro History": []}, since: "2026-12-01"});
  assert.deepEqual(r.rows, []);
  // without --since they are still planned (dates shown as UNKNOWN)
  assert.equal(planDecisionAndRuleSync({transitionRules: [{id: "x", degrees: ["micro"], state: "CURRENT", killRule: {price: 7000}}]}, {existingRowsByTab: {"Micro History": []}}).rows[0].values[0], "UNKNOWN OWNER RULE CHANGE");
});

test("CLI --dry-run: deterministic JSON, needs the Sheet read, never writes", () => {
  const existing = writeTmp("sheet.json", sheet());
  const pre = writeTmp("anchors-pre-1206.json", doc()); // the file this Sheet copy belongs to
  const a = cli(["--dry-run", "--existing", existing, "--file", pre]);
  const b = cli(["--dry-run", "--existing", existing, "--file", pre]);
  assert.equal(a.code, 0);
  assert.equal(a.out, b.out, "byte-identical output for the same input");
  assert.equal(a.json.mode, "dry-run");
  assert.equal(a.json.spreadsheetId, MASTER_SHEET_ID);
  assert.equal(a.json.appendCount, 5); // the five Start Here decisions
  assert.equal(a.json.noGoogleWrite, true);
  // connector-shaped input works too and gives the same plan
  const raw = Object.fromEntries(Object.entries(sheet()).map(([tab, e]) => [tab, {range: `'${tab}'!A1:F500`, values: e.rows}]));
  assert.equal(cli(["--dry-run", "--existing", writeTmp("raw.json", raw), "--file", pre]).out, a.out);
  const withEmpty = cli(["--dry-run", "--existing", existing, "--file", pre, "--ledger", writeTmp("ledger.json", EMPTY_LEDGER)]);
  assert.equal(withEmpty.json.appendCount, 49);
  // fail closed
  assert.deepEqual([cli(["--dry-run"]).code, cli(["--dry-run"]).json.errors], [1, ["EXISTING_SHEET_ROWS_REQUIRED"]]);
  assert.deepEqual(cli(["--dry-run", "--existing", writeTmp("empty.json", {})]).json.errors, ["EXISTING_SHEET_ROWS_EMPTY"]);
  assert.deepEqual(cli(["--dry-run", "--existing", writeTmp("bad.json", "{")]).json.errors, ["EXISTING_SHEET_ROWS_UNREADABLE"]);
  const errTab = cli(["--dry-run", "--file", pre, "--existing", writeTmp("errtab.json", {...sheet(), "Submicro History": {error: "PERMISSION_DENIED"}})]).json;
  assert.deepEqual([errTab.appendCount, errTab.tabsRejected], [5, [{tab: "Submicro History", reason: "NO_VALUES"}]]);
  const badAnchors = cli(["--dry-run", "--existing", existing, "--file", writeTmp("badanchors.json", "{")]);
  assert.equal(badAnchors.code, 1);
  assert.deepEqual(badAnchors.json.rows, []);
});
