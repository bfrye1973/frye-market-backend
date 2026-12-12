// Engine 29 Step 0 (#792) — tests for the read-only Step 0 scripts (rev 2: ChatGPT F01–F04).
// Synthetic contexts only.

import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

import {
  extractCohorts, readReceiptDir, validateOutPath, sessionDayOf, buildSessionCalendar,
  sourceDateRange, readEsReplay,
} from "../qa/engine29Step0/extractReplayCohorts.js";
import { classify, scanText } from "../qa/engine29Step0/inventoryDependencies.js";

const MIN = 60 * 1000;
// Session "2026-12-08" (Tue): opens Mon Dec 7 18:00 ET = 23:00Z, closes Tue 17:00 ET = 22:00Z.
const OPEN = Date.parse("2026-12-07T23:00:00Z");
const CLOSE = Date.parse("2026-12-08T22:00:00Z");

function ctx(ms, { parent = "NO_ACTIVE_MOVE", dir = null, live = "MONITORING", liveDir = "FLAT",
  notMaterial = false, squeeze = "NO_ACTIVE_SQUEEZE", trap = "NO_ACTIVE_TRAP", degraded = true } = {}) {
  return {
    schema: "engine29.downstreamContext.v1",
    timestamp: new Date(ms).toISOString(),
    dataDegraded: degraded,
    degradedGroups: degraded ? ["ratesDuration"] : [],
    engine26ZoneId: trap === "NO_ACTIVE_TRAP" ? null : "Z1",
    lanes: {
      parentMove: { state: parent, direction: dir, parent: { reason: "R" }, dataDegraded: false },
      liveTenMinute: { state: live, direction: liveDir, dataDegraded: false,
        reasonCodes: notMaterial ? ["ES_10M_MOVE_NOT_MATERIAL"] : [] },
      squeeze: { campaign: { state: squeeze, direction: null }, dataDegraded: false },
      liquidity: { state: "NO_LIQUIDITY_EVENT", dataDegraded: false },
      trap: { state: trap, side: "NONE", dataDegraded: false },
      ratesDuration: { dataDegraded: degraded },
    },
  };
}

function fill(fromMs, toMs, step = 3 * MIN, opts = {}) {
  const out = [];
  for (let t = fromMs; t < toMs; t += step) out.push(ctx(t, opts));
  return out;
}

const day = (r, d) => r.days.find((x) => x.sessionDay === d);

// ---------- F01 coverage ----------

test("calendar: session day = ET close date; Tue session is 1,380 open minutes", () => {
  assert.equal(sessionDayOf(OPEN), "2026-12-08");
  assert.equal(sessionDayOf(CLOSE - MIN), "2026-12-08");
  assert.equal(sessionDayOf(CLOSE + 61 * MIN), "2026-12-09"); // after the daily break
  const cal = buildSessionCalendar("2026-12-08", "2026-12-08");
  const s = cal.days.get("2026-12-08");
  assert.equal(s.openMinutes, 1380);
  assert.equal(new Date(s.openMs).toISOString(), "2026-12-07T23:00:00.000Z");
  assert.equal(new Date(s.closeMs).toISOString(), "2026-12-08T22:00:00.000Z");
});

test("F01: full session at 3-min cadence (crossing UTC midnight) is VERIFIED_COMPLETE", () => {
  const r = extractCohorts(fill(OPEN + MIN, CLOSE), { from: "2026-12-08", to: "2026-12-08" });
  const d = day(r, "2026-12-08");
  assert.equal(d.coverage.status, "VERIFIED_COMPLETE_AT_CADENCE");
  assert.deepEqual(d.coverage.gapsOverTolerance, []);
  assert.equal(d.coverage.expectedObservations, 460);
});

test("F01: a lone receipt is PARTIAL, never complete", () => {
  const r = extractCohorts([ctx(OPEN + 600 * MIN)], { from: "2026-12-08", to: "2026-12-08" });
  const d = day(r, "2026-12-08");
  assert.equal(d.coverage.status, "PARTIAL");
  assert.deepEqual(d.coverage.gapsOverTolerance.map((g) => g.kind), ["LEADING", "TRAILING"]);
});

test("F01: late start and early end are flagged as LEADING / TRAILING gaps", () => {
  const late = extractCohorts(fill(OPEN + 120 * MIN, CLOSE), { from: "2026-12-08", to: "2026-12-08" });
  const g1 = day(late, "2026-12-08").coverage;
  assert.equal(g1.status, "PARTIAL");
  assert.equal(g1.gapsOverTolerance[0].kind, "LEADING");
  assert.equal(g1.gapsOverTolerance[0].openSessionMinutes, 120);
  const early = extractCohorts(fill(OPEN + MIN, CLOSE - 90 * MIN), { from: "2026-12-08", to: "2026-12-08" });
  const g2 = day(early, "2026-12-08").coverage;
  assert.equal(g2.status, "PARTIAL");
  assert.equal(g2.gapsOverTolerance.at(-1).kind, "TRAILING");
});

test("F01: interior gap over tolerance is reported with open-session minutes", () => {
  const rows = [...fill(OPEN + MIN, OPEN + 300 * MIN), ...fill(OPEN + 320 * MIN, CLOSE)];
  const d = day(extractCohorts(rows, { from: "2026-12-08", to: "2026-12-08" }), "2026-12-08");
  assert.equal(d.coverage.status, "PARTIAL");
  const g = d.coverage.gapsOverTolerance.find((x) => x.kind === "INTERIOR");
  assert.ok(g && g.openSessionMinutes >= 20);
});

test("F01: daily Globex break and Friday close → Sunday reopen do not create false gaps", () => {
  const thuOpen = Date.parse("2026-12-09T23:00:00Z"); const thuClose = Date.parse("2026-12-10T22:00:00Z");
  const friOpen = Date.parse("2026-12-10T23:00:00Z"); const friClose = Date.parse("2026-12-11T22:00:00Z");
  const monOpen = Date.parse("2026-12-13T23:00:00Z"); const monClose = Date.parse("2026-12-14T22:00:00Z");
  const rows = [...fill(thuOpen + MIN, thuClose), ...fill(friOpen + MIN, friClose), ...fill(monOpen + MIN, monClose)];
  const r = extractCohorts(rows, { from: "2026-12-10", to: "2026-12-14" });
  assert.equal(day(r, "2026-12-10").coverage.status, "VERIFIED_COMPLETE_AT_CADENCE");
  assert.equal(day(r, "2026-12-11").coverage.status, "VERIFIED_COMPLETE_AT_CADENCE");
  assert.equal(day(r, "2026-12-12").coverage.status, "NO_GLOBEX_SESSION");
  assert.equal(day(r, "2026-12-13").coverage.status, "NO_GLOBEX_SESSION");
  assert.equal(day(r, "2026-12-14").coverage.status, "VERIFIED_COMPLETE_AT_CADENCE");
});

test("F01/F04: a session day in range with no data is MISSING and reports null, not zero events", () => {
  const r = extractCohorts(fill(OPEN + MIN, CLOSE), { from: "2026-12-08", to: "2026-12-09" });
  const d = day(r, "2026-12-09");
  assert.equal(d.coverage.status, "MISSING");
  assert.equal(d.parentTransitions, null);
  assert.equal(d.live, null);
  assert.equal(d.evidence, "NO_DATA");
});

test("F01: transitions are series-wide across UTC midnight and flips are counted once", () => {
  const rows = [
    ctx(OPEN + 30 * MIN, { liveDir: "UP" }),
    ctx(OPEN + 33 * MIN, { liveDir: "DOWN", notMaterial: true }),
    ctx(OPEN + 63 * MIN, { liveDir: "DOWN", parent: "DOWNSIDE_MOVE_ACTIVE", dir: "DOWN" }), // 00:03Z next UTC day
    ctx(OPEN + 66 * MIN, { liveDir: "UP" }),
  ];
  const d = day(extractCohorts(rows, { from: "2026-12-08", to: "2026-12-08" }), "2026-12-08");
  assert.equal(d.live.directionFlips, 2);
  assert.deepEqual(d.parentTransitions.map((t) => t.state), ["NO_ACTIVE_MOVE", "DOWNSIDE_MOVE_ACTIVE", "NO_ACTIVE_MOVE"]);
  assert.equal(d.live.notMaterialShare, 0.25);
});

test("F04: sampled mode is SAMPLED_UNVERIFIED, lower-bound evidence, no gap claims", () => {
  const r = extractCohorts(fill(OPEN + MIN, CLOSE, 90 * MIN), { from: "2026-12-08", to: "2026-12-08", sampleStride: 30 });
  const d = day(r, "2026-12-08");
  assert.equal(d.coverage.status, "SAMPLED_UNVERIFIED");
  assert.equal(d.coverage.gapsOverTolerance, null);
  assert.equal(d.evidence, "SAMPLED_LOWER_BOUND_INEXACT_TIMES");
  assert.equal(r.transitionTimesExact, false);
});

test("F04: rejected contexts are counted by reason; duplicate timestamps counted", () => {
  const a = ctx(OPEN + 10 * MIN);
  const r = extractCohorts([a, { ...a }, null, { schema: "x", timestamp: a.timestamp }, { schema: a.schema, timestamp: "bad" }],
    { from: "2026-12-08", to: "2026-12-08" });
  assert.deepEqual(r.contextsRejectedByReason, { NULL_OR_UNREADABLE: 1, BAD_SCHEMA: 1, BAD_TIMESTAMP: 1 });
  assert.equal(r.contextsAccepted, 2);
  assert.equal(r.duplicateTimestamps, 1);
});

// ---------- F02 safe reader ----------

function receiptName(ms) {
  return `${new Date(ms).toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.json`;
}

function makeRoot() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "e29r-"));
  const root = path.join(base, "engine29");
  fs.mkdirSync(path.join(root, "2026-12-08"), { recursive: true });
  const outside = path.join(base, "outside");
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "secret.json"), JSON.stringify({ secret: "do-not-read" }));
  return { base, root, outside };
}

test("F02: reader accepts only exact receipt names, rejects symlinks, outside paths, oversize and bad JSON", () => {
  const { root, outside } = makeRoot();
  const dir = path.join(root, "2026-12-08");
  const good = ctx(Date.parse("2026-12-08T15:00:00Z"));
  fs.writeFileSync(path.join(dir, receiptName(Date.parse("2026-12-08T15:00:00Z"))), JSON.stringify(good));
  fs.writeFileSync(path.join(dir, "notes.json"), JSON.stringify({ x: 1 }));                                   // bad name
  fs.symlinkSync(path.join(outside, "secret.json"), path.join(dir, receiptName(Date.parse("2026-12-08T15:03:00Z")))); // symlinked file
  fs.writeFileSync(path.join(dir, receiptName(Date.parse("2026-12-08T15:06:00Z"))), "{not json");               // parse error
  fs.writeFileSync(path.join(dir, receiptName(Date.parse("2026-12-08T15:09:00Z"))), "x".repeat(2048));          // over the 1 KiB test bound
  fs.writeFileSync(path.join(dir, receiptName(Date.parse("2026-12-07T15:09:00Z"))), JSON.stringify(good));      // name's day ≠ directory
  fs.symlinkSync(outside, path.join(root, "2026-12-09"));                                                        // symlinked day dir
  fs.mkdirSync(path.join(root, "not-a-day"));

  const read = readReceiptDir(root, { from: "2026-12-08", to: "2026-12-10", maxBytes: 1024 });
  assert.equal(read.contexts.length, 1);
  assert.deepEqual(read.contexts[0], good);
  assert.ok(!JSON.stringify(read).includes("do-not-read"), "content outside the root must never be read or echoed");
  const d8 = read.perDay["2026-12-08"];
  assert.equal(d8.directoryPresent, true);
  assert.equal(d8.accepted, 1);
  assert.equal(d8.filesSeen, 6);
  assert.deepEqual(d8.rejectedByReason, { BAD_FILE_NAME: 2, NON_REGULAR_FILE: 1, PARSE_ERROR: 1, FILE_TOO_LARGE: 1 });
  assert.equal(read.perDay["2026-12-09"].rejectedByReason.UNSAFE_DAY_DIRECTORY, 1);
  assert.equal(read.perDay["2026-12-10"].directoryPresent, false);
  assert.equal(read.rejections.BAD_DAY_NAME, 1);
});

test("F02: symlinked or missing root is refused; max-files bound truncates and says so", () => {
  const { base, root } = makeRoot();
  fs.symlinkSync(root, path.join(base, "link"));
  assert.deepEqual(readReceiptDir(path.join(base, "link")).rejections, { ROOT_UNSAFE: 1 });
  assert.deepEqual(readReceiptDir(path.join(base, "missing")).rejections, { ROOT_MISSING: 1 });
  const dir = path.join(root, "2026-12-08");
  for (let i = 0; i < 3; i += 1) {
    const ms = Date.parse("2026-12-08T15:00:00Z") + i * 3 * MIN;
    fs.writeFileSync(path.join(dir, receiptName(ms)), JSON.stringify(ctx(ms)));
  }
  const read = readReceiptDir(root, { from: "2026-12-08", to: "2026-12-08", maxFiles: 2 });
  assert.equal(read.contexts.length, 2);
  assert.equal(read.truncated, true);
  assert.equal(read.perDay["2026-12-08"].rejectedByReason.NOT_READ_MAX_FILES, 1);
});

test("F02/F03: reader writes nothing to the receipt root", () => {
  const { root } = makeRoot();
  const dir = path.join(root, "2026-12-08");
  const ms = Date.parse("2026-12-08T15:00:00Z");
  fs.writeFileSync(path.join(dir, receiptName(ms)), JSON.stringify(ctx(ms)));
  const snapshot = () => fs.readdirSync(dir).map((n) => [n, fs.statSync(path.join(dir, n)).mtimeMs]).sort();
  const before = snapshot();
  readReceiptDir(root, { from: "2026-12-08", to: "2026-12-08" });
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(fs.readdirSync(root).sort(), ["2026-12-08"]);
});

// ---------- F05 session days vs source dates ----------

function writeReceipts(root, contexts) {
  for (const c of contexts) {
    const ms = Date.parse(c.timestamp);
    const folder = path.join(root, new Date(ms).toISOString().slice(0, 10)); // UTC folder, as production writes
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, receiptName(ms)), JSON.stringify(c));
  }
}

function runReceipts(root, fromSession, toSession) {
  const src = sourceDateRange(fromSession, toSession, "UTC");
  const read = readReceiptDir(root, { from: src.from, to: src.to });
  return { src, report: extractCohorts(read.contexts, { from: fromSession, to: toSession,
    provenance: { sourceDates: src, perDay: read.perDay, rejections: read.rejections } }) };
}

test("F05 (EST): session 2026-12-08 reads the 2026-12-07 UTC folder; 23:03Z opening receipt is kept; out-of-session receipts excluded", () => {
  const { root } = makeRoot();
  const rows = [
    ...fill(OPEN + 3 * MIN, CLOSE),                          // 23:03Z Dec 7 … 21:57Z Dec 8
    ctx(Date.parse("2026-12-07T21:00:00Z")),                 // Dec 7 session (before the break)
    ctx(Date.parse("2026-12-08T23:03:00Z")),                 // Dec 9 session (after the break)
  ];
  writeReceipts(root, rows);
  const { src, report } = runReceipts(root, "2026-12-08", "2026-12-08");
  assert.deepEqual([src.from, src.to], ["2026-12-07", "2026-12-08"]);
  const d = day(report, "2026-12-08");
  assert.equal(d.coverage.firstObservation, "2026-12-07T23:03:00.000Z");
  assert.equal(d.coverage.lastObservation, "2026-12-08T21:57:00.000Z");
  assert.equal(d.coverage.status, "VERIFIED_COMPLETE_AT_CADENCE");
  assert.equal(report.outsideRequestedSessions, 2);
  assert.deepEqual(report.days.map((x) => x.sessionDay), ["2026-12-08"]);
  // Provenance stays per UTC source folder, not attached to the session day.
  assert.ok(report.perSourceDate["2026-12-07"].accepted >= 19);
  assert.ok(report.perSourceDate["2026-12-08"].accepted >= 440);
  assert.equal(d.coverage.files, undefined);
});

test("F05 (EDT): summer session opens 22:00Z the previous UTC day and is fully read", () => {
  const { root } = makeRoot();
  const open = Date.parse("2026-07-13T22:00:00Z");   // Mon 18:00 EDT
  const close = Date.parse("2026-07-14T21:00:00Z");  // Tue 17:00 EDT
  const cal = buildSessionCalendar("2026-07-14", "2026-07-14").days.get("2026-07-14");
  assert.equal(new Date(cal.openMs).toISOString(), "2026-07-13T22:00:00.000Z");
  writeReceipts(root, fill(open + 3 * MIN, close));
  const { src, report } = runReceipts(root, "2026-07-14", "2026-07-14");
  assert.deepEqual([src.from, src.to], ["2026-07-13", "2026-07-14"]);
  const d = day(report, "2026-07-14");
  assert.equal(d.coverage.firstObservation, "2026-07-13T22:03:00.000Z");
  assert.equal(d.coverage.status, "VERIFIED_COMPLETE_AT_CADENCE");
});

test("F05: without the expanded folder range the opening hour would be lost (guards the regression)", () => {
  const { root } = makeRoot();
  writeReceipts(root, fill(OPEN + 3 * MIN, CLOSE));
  const naive = readReceiptDir(root, { from: "2026-12-08", to: "2026-12-08" });
  const r = extractCohorts(naive.contexts, { from: "2026-12-08", to: "2026-12-08" });
  const g = day(r, "2026-12-08").coverage;
  assert.equal(g.status, "PARTIAL");
  assert.equal(g.gapsOverTolerance[0].kind, "LEADING");
});

test("F05 (HTTP): ES Replay Arizona dates are mapped from the session; opening snapshot kept, prior session excluded", async () => {
  const src = sourceDateRange("2026-12-08", "2026-12-08", "America/Phoenix");
  assert.deepEqual([src.from, src.to], ["2026-12-07", "2026-12-08"]); // opens 16:00 AZ Dec 7
  const az = { "2026-12-07": { "1000": "2026-12-07T17:00:00Z", "1603": "2026-12-07T23:03:00Z" },
    "2026-12-08": { "0800": "2026-12-08T15:00:00Z", "1457": "2026-12-08T21:57:00Z" } };
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(url);
    const u = new URL(url);
    const date = u.searchParams.get("date");
    const time = u.searchParams.get("time");
    const body = u.pathname.endsWith("/times")
      ? { ok: true, times: Object.keys(az[date] || {}) }
      : { engine29DownstreamContext: ctx(Date.parse(az[date][time])) };
    return { ok: true, status: 200, json: async () => body };
  };
  const read = await readEsReplay("http://x/api/v1", { from: src.from, to: src.to, stride: 1, fetchImpl });
  assert.ok(requested.some((u) => u.includes("date=2026-12-07")));
  const r = extractCohorts(read.contexts, { from: "2026-12-08", to: "2026-12-08", sampleStride: 1 });
  const d = day(r, "2026-12-08");
  assert.equal(d.coverage.firstObservation, "2026-12-07T23:03:00.000Z");
  assert.equal(r.outsideRequestedSessions, 1);
  assert.equal(read.http.statusCounts[200], 6);
});

// ---------- F03 output path ----------

test("F03: --out is refused in receipts mode and under /var/data", () => {
  assert.deepEqual(validateOutPath(null, { receiptsRoot: "/var/data/replay/engine29" }), { ok: true });
  assert.equal(validateOutPath("/tmp/x.json", { receiptsRoot: "/var/data/replay/engine29" }).reason, "OUT_REFUSED_IN_RECEIPTS_MODE");
  assert.equal(validateOutPath("/var/data/x.json").reason, "OUT_REFUSED_UNDER_VAR_DATA");
  assert.equal(validateOutPath("/var/data/replay/engine29/x.json").reason, "OUT_REFUSED_UNDER_VAR_DATA");
  assert.deepEqual(validateOutPath("/tmp/report.json"), { ok: true });
});

// ---------- inventory scanner ----------

test("step0 inventory: field, file and import detection", () => {
  const src = `import { x } from "../logic/engine29/downstreamContext.js";
    const a = engine29?.marketCharacter?.move?.parent;
    const b = e29.lanes.thirtyMinute.state;
    fs.readFileSync("engine29-cross-market-stress.json");`;
  const s = scanText(src);
  assert.deepEqual(s.imports, ["../logic/engine29/downstreamContext.js"]);
  assert.ok(s.fields.includes("engine29.marketCharacter.move.parent"));
  assert.ok(s.fields.includes("e29.lanes.thirtyMinute.state"));
  assert.deepEqual(s.files, ["engine29-cross-market-stress.json"]);
  assert.equal(classify("services/core/tests/x.test.js"), "TEST");
  assert.equal(classify("services/core/logic/engine29/a.js"), "ENGINE29_INTERNAL");
  assert.equal(classify("src/pages/engine29/A.jsx"), "FRONTEND");
  assert.equal(classify("services/core/jobs/buildStrategySnapshot.js"), "CONSUMER");
});
