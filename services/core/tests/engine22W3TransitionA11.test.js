// Engine 22 A11 Part 1 (issue #479): owner 2026-12-01 transitions, point in time.
// - 17:54Z: Micro + Submicro W2 complete at 7223.50, W3 UP (#480 head view, kept byte-identical).
// - 18:31Z: owner degree mapping. Micro W1 6899 -> 7314.25, W2 6982.75, W3 UP (1.0/1.618/2.618);
//   Submicro W2 7223.50 inside Micro W3 (W3 developing, parent Micro W3).
// Proves only the Micro/Submicro outputs change. Synthetic bars only.
// Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {
  loadOwnerAnchors, getOwnerAnchors, resetOwnerAnchorsCacheForTests, DEFAULT_OWNER_ANCHORS_FILE,
  ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, FALLBACK_CARD_ANCHORS, OPTIONAL_CARD_ROLES,
} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {preRecountDoc} from "./fixtures/engine22PreRecount20261203.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {buildHigherDegreeBearishProtectionV1} from "../logic/engine22/wave/buildHigherDegreeBearishProtectionV1.js";
import {buildOwnerWaveRoadmapV1} from "../logic/engine22/wave/buildOwnerWaveRoadmapV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {buildCurrentWavelength} from "../logic/engine22/wave/buildCurrentWavelength.js";

const golden = JSON.parse(fs.readFileSync(new URL("./fixtures/engine22OwnerAnchorsPreChangeGolden.json", import.meta.url), "utf8"));
// Owner degree recount 12/03 22:44Z: the mutation cases below edit the file as it stood before the recount (fixture helper).
const fileDoc = preRecountDoc(JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8")));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a11-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, typeof doc === "string" ? doc : JSON.stringify(doc)); return p; };
const clone = () => JSON.parse(JSON.stringify(fileDoc));
// The anchor file on main before A11 (commit f6e885f): flat A/B CANDIDATE, no W2 lows.
const MAIN_FILE = fileURLToPath(new URL("./fixtures/engine22OwnerAnchorsMainF6e885f.json", import.meta.url));
// Outputs of the #480 head (235c33d) code + file, for byte-identity before the owner mapping (18:31Z).
const P1 = JSON.parse(fs.readFileSync(new URL("./fixtures/engine22A11Part1HeadGolden.json", import.meta.url), "utf8"));
const OLD = loadOwnerAnchors({filePath: MAIN_FILE});
const NEW = loadOwnerAnchors();
const strip = ({anchorSource, anchorSourceErrors, ...rest}) => rest;
const DECISION = Date.parse("2026-12-01T17:54:00Z");
const AFTER = Date.parse("2026-12-01T18:00:00Z"); // inside the 17:54Z-18:31Z window (#480 view)
const MAPPED = Date.parse("2026-12-01T18:31:00Z"); // owner degree mapping confirmed (11:31 AZ)
const LATER = Date.parse("2026-12-02T18:00:00Z");
const NOV29 = Date.parse("2026-11-29T21:30:00Z");
const expectedW2View = JSON.parse(JSON.stringify(golden.lower));
expectedW2View.micro.w1.high.timeAz = "01:50";
expectedW2View.submicro.w1.high.timeAz = "01:50";
const lower = (t, anchors = NEW) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors});
const sec = iso => Date.parse(iso) / 1000;
const bar = (iso, low, high) => ({time: sec(iso), open: (low + high) / 2, high, low, close: (low + high) / 2});
const byKey = levels => Object.fromEntries(levels.map(l => [l.key, l]));

const stripAll = x => JSON.parse(JSON.stringify(strip(x)));
const nodesOf = (t, anchors = NEW) => buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ownerNov29LowerDegree: lower(t, anchors)}});

test("file and main fixture load; main has no W2 roles", () => {
  assert.equal(OLD.source, ANCHOR_SOURCE_FILE);
  assert.equal(OLD.cardAnchors["micro.w2.low"], undefined);
  assert.equal(NEW.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(NEW.errors, []);
});

test("byte-identical before the mapping: main view before 17:54Z, the #480 head view 17:54Z-18:31Z", () => {
  for (const [iso, v] of Object.entries(P1)) {
    const t = Date.parse(iso);
    const a = lower(t);
    // The #480 head output had no anchorSource diff; compare everything.
    assert.deepEqual(JSON.parse(JSON.stringify(a)), v.nov29, iso);
    assert.deepEqual(JSON.parse(JSON.stringify(nodesOf(t))), v.nodes, iso);
  }
  for (const t of [NOV29, DECISION - 1]) assert.deepEqual(strip(lower(t)), expectedW2View);
  assert.equal(lower(MAPPED - 1).micro.w2Low.price, 7223.5);
});

test("from the owner mapping (18:31Z): Micro W3 UP from 6982.75 (W1 6899 -> 7314.25), Submicro W3 inside Micro W3", () => {
  const l = lower(MAPPED);
  const m = l.micro, s = l.submicro;
  assert.deepEqual([m.activeWave, m.direction, m.stage], ["W3", "UP", "W3_UP_DEVELOPING"]);
  assert.deepEqual(m.w1, {low: {price: 6899, dateAz: "2026-11-20", timeAz: null, note: "WICK LOW, TIME UNKNOWN"}, high: {price: 7314.25, dateAz: "2026-11-23", timeAz: "08:30"}, length: 415.25});
  assert.deepEqual(m.w2Low, {price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30"});
  assert.deepEqual(m.levels.map(x => x.price), [7398, 7654.5, 8069.75]);
  assert.deepEqual(m.levels.map(x => x.ratio), [1, 1.618, 2.618]);
  assert.deepEqual(m.levels.map(x => x.key), ["x1000", "x1618", "x2618"]);
  assert.equal(m.structuralReference, 6982.75);
  assert.equal(m.earlyWarning, null); // not set by the owner
  assert.deepEqual([m.parentDegree, m.parentWave, m.parentLabel, m.parentConfirmed], ["minor", null, "Minor (owner to confirm)", false]);
  assert.equal(m.source, "OWNER_20261201_MICRO_W2_6982_75_MAPPING");
  assert.equal(m.supersedes.supersededCount, null);
  // Submicro: unchanged levels/reference/warning; parent now from the owner.
  assert.deepEqual(s.w2Low, {price: 7223.5, dateAz: "2026-11-27", timeAz: "08:00"});
  assert.deepEqual(s.levels.map(x => x.price), [7558.75, 7650, 7766]);
  assert.deepEqual([s.structuralReference, s.earlyWarning], [7223.5, 7359.25]);
  assert.deepEqual([s.parentDegree, s.parentWave, s.parentLabel, s.parentConfirmed], ["micro", "W3", "Micro W3", true]);
  assert.deepEqual(s.w1, {low: {price: 7005.25, dateAz: "2026-11-25", timeAz: "09:30"}, high: {price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50"}, length: 335.25});
  // Only the parent fields differ for Submicro vs the #480 view.
  const before = JSON.parse(JSON.stringify(lower(MAPPED - 1).submicro));
  const after = JSON.parse(JSON.stringify(s));
  for (const k of ["parentDegree", "parentWave", "parentLabel", "parentConfirmed"]) { delete before[k]; delete after[k]; }
  assert.deepEqual(after, before);
  for (const w of [m, s]) assert.deepEqual([w.noExecution, w.noPermissionCreated, w.completionConfirmed], [true, true, false]);
  assert.equal(l.engine6ApprovalUnchanged, true);
});

test("only Micro/Submicro change: higher degrees equal golden; top-level fields equal main's", () => {
  for (const t of [MAPPED, LATER]) {
    const {micro: am, submicro: as, ...aRest} = strip(lower(t));
    const {micro: bm, submicro: bs, ...bRest} = strip(lower(t, OLD));
    assert.deepEqual(aRest, bRest);
  }
  const bars = {"4h": [{time: "2026-11-29T08:00:00Z", close: 7250}, {time: "2026-11-29T12:00:00Z", close: 7260}],
    "1d": [{time: "2026-11-26T00:00:00Z", close: 7250}, {time: "2026-11-27T00:00:00Z", close: 7260}]};
  const higher = (anchors, t) => strip(buildHigherDegreeBearishProtectionV1({symbol: "ES", evaluationTimeMs: t, barsByTf: bars, ownerAnchors: anchors}));
  assert.deepEqual(higher(NEW, NOV29), golden.higher);
  for (const t of [AFTER, MAPPED, LATER]) assert.deepEqual(higher(NEW, t), higher(OLD, t));
});

test("buildCurrentWavelength: the whole snapshot differs from main's file only in Micro/Submicro", () => {
  const run = (filePath, t) => {
    resetOwnerAnchorsCacheForTests();
    getOwnerAnchors({filePath, warn: () => {}});
    const out = buildCurrentWavelength({symbol: "ES", currentPrice: 7415.5, evaluationTimeMs: t});
    resetOwnerAnchorsCacheForTests();
    return JSON.parse(JSON.stringify(out));
  };
  for (const t of [AFTER, MAPPED, LATER]) {
    const a = run(DEFAULT_OWNER_ANCHORS_FILE, t), b = run(MAIN_FILE, t);
    assert.equal(a.ownerNov29LowerDegree.micro.stage, "W3_UP_DEVELOPING");
    assert.equal(b.ownerNov29LowerDegree.micro.stage, "W2_DOWN_DEVELOPING_NOT_COMPLETE");
    for (const x of [a, b]) { delete x.ownerNov29LowerDegree.micro; delete x.ownerNov29LowerDegree.submicro; }
    assert.deepEqual(a, b);
  }
  const before = run(DEFAULT_OWNER_ANCHORS_FILE, DECISION - 1), main = run(MAIN_FILE, DECISION - 1);
  assert.deepEqual(before, main); // byte-identical before the first decision
});

test("W3 targets TOUCHED on a completed 10m HIGH >= level from the W2 low's bar on (Micro: 7398.00 already exceeded)", () => {
  const now = Date.parse("2026-12-01T21:29:00Z"); // before the A12 dual-Fib maps (2026-12-01T21:30Z)
  const pk = () => ({degrees: {}, currentPrice: 7380,
    ownerNov29LowerDegree: lower(now), ownerWaveRoadmap: buildOwnerWaveRoadmapV1({symbol: "ES", evaluationTimeMs: now})});
  const run = (bars, price = 7380) => applyOwnerPriceTouchesV1({currentWavelength: pk(), currentPrice: price, bars10m: bars, evaluationTimeMs: now});
  // Micro 1.000 = 7398.00: the 12/01 rally above it (closed bar HIGH 7422) -> TOUCHED.
  const hit = run([bar("2026-12-01T16:00:00Z", 7400, 7422)]);
  const m = byKey(hit.ownerNov29LowerDegree.micro.levels), s = byKey(hit.ownerNov29LowerDegree.submicro.levels);
  assert.equal(m.x1000.status, "TOUCHED");
  assert.equal(m.x1000.touchEvidenceType, "ES_10M_COMPLETED_OHLC");
  assert.equal(m.x1000.touchEvidence.rule, "BAR_HIGH_AT_OR_ABOVE_LEVEL");
  assert.equal(m.x1618.status, "WATCH");
  assert.equal(s.x1000.status, "WATCH");
  assert.equal(hit.touchLayerError, undefined);
  // Exactly at the level counts; one tick below does not.
  assert.equal(byKey(run([bar("2026-12-01T16:00:00Z", 7390, 7398)]).ownerNov29LowerDegree.micro.levels).x1000.status, "TOUCHED");
  assert.equal(byKey(run([bar("2026-12-01T16:00:00Z", 7390, 7397.75)]).ownerNov29LowerDegree.micro.levels).x1000.status, "WATCH");
  // Micro window starts at its W2 low bar (2026-11-25 14:30Z); Submicro at 7223.50's bar (11-27 15:00Z).
  assert.equal(byKey(run([bar("2026-11-25T14:20:00Z", 7390, 7600)]).ownerNov29LowerDegree.micro.levels).x1000.status, "WATCH");
  assert.equal(byKey(run([bar("2026-11-25T14:30:00Z", 7390, 7600)]).ownerNov29LowerDegree.micro.levels).x1000.status, "TOUCHED");
  assert.equal(byKey(run([bar("2026-11-27T14:50:00Z", 7500, 7600)]).ownerNov29LowerDegree.submicro.levels).x1000.status, "WATCH");
  assert.equal(byKey(run([bar("2026-11-27T15:00:00Z", 7500, 7600)]).ownerNov29LowerDegree.submicro.levels).x1000.status, "TOUCHED");
  // Unfinished bar does not count; a LOW never touches resistance.
  assert.equal(byKey(run([bar("2026-12-01T21:25:00Z", 7500, 7600)]).ownerNov29LowerDegree.submicro.levels).x1000.status, "WATCH");
  assert.ok(run([bar("2026-12-01T15:00:00Z", 7000, 7300)]).ownerNov29LowerDegree.submicro.levels.every(l => l.status === "WATCH"));
  // Old W2 support seeds do not carry into the W3 ladders.
  assert.ok(run([]).ownerNov29LowerDegree.submicro.levels.every(l => l.touchEvidenceType !== "OWNER_CHART_OBSERVATION"));
});

test("Intermediate touch ladder is identical with main's file (only Micro/Submicro ladders differ)", () => {
  const now = LATER;
  const bars = [bar("2026-12-01T16:00:00Z", 7380, 7416), bar("2026-12-02T15:00:00Z", 7500, 7560)];
  const run = anchors => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7415.5,
    ownerNov29LowerDegree: lower(now, anchors), ownerWaveRoadmap: buildOwnerWaveRoadmapV1({symbol: "ES", evaluationTimeMs: now})},
    currentPrice: 7415.5, bars10m: bars, evaluationTimeMs: now});
  const a = run(NEW), b = run(OLD);
  assert.deepEqual(a.ownerWaveRoadmap, b.ownerWaveRoadmap);
  assert.equal(a.ownerNov29LowerDegree.micro.levels[0].levelType, "W3_UP_EXTENSION_PROVISIONAL"); // A12 maps from 21:30Z
});

test("map after the mapping: Micro W1 high + W2 low 6982.75, Submicro W1 + W2 7223.50; other degrees unchanged", () => {
  const a = nodesOf(MAPPED), b = nodesOf(MAPPED, OLD);
  const micro = a.degrees.micro.nodes, sub = a.degrees.submicro.nodes;
  // Micro W1 low (6899) has no owner time: no map node (never invented).
  assert.deepEqual(micro.map(n => [n.label, n.price, n.marketAtUtc]), [["W1 High", 7314.25, "2026-11-23T15:30:00.000Z"], ["W2 Low", 6982.75, "2026-11-25T14:30:00.000Z"]]);
  assert.deepEqual(sub.map(n => [n.label, n.price]), [["W1 Low", 7005.25], ["W1 High", 7340.5], ["W2 Low", 7223.5]]);
  for (const n of [...micro, ...sub]) assert.deepEqual([n.plotAllowed, n.presentationAllowed, n.noExecution], [false, true, true]);
  for (const d of ["primary", "intermediate", "minor", "minute", "subminute"]) assert.deepEqual(a.degrees[d], b.degrees[d], d);
  assert.equal(a.noPermissionCreated, true);
});

test("point-in-time slices are validated; a non-approved W2 low is ignored for that degree only (M2)", () => {
  const role = (doc, r, i = -1) => doc.anchors.filter(a => a.cardRole === r).at(i);
  const cases = [];
  let d = clone(); role(d, "micro.w2.low").price = 6850; cases.push(["belowOrigin", d, "W2_OUTSIDE_W1:micro.w2.low"]);
  d = clone(); role(d, "submicro.w2.low").price = 7350; cases.push(["aboveHigh", d, "W2_OUTSIDE_W1:submicro.w2.low"]);
  d = clone(); role(d, "micro.w2.low").dateAz = "2026-11-22"; cases.push(["beforeW1High", d, "W2_NOT_AFTER_W1_HIGH:micro.w2.low"]);
  d = clone(); role(d, "submicro.w2.low").earlyWarningPrice = 7200; cases.push(["warnBelow", d, "EARLY_WARNING_INVALID:submicro.w2.low"]);
  d = clone(); role(d, "submicro.w2.low").publishFromUtc = "2026-12-01"; cases.push(["badFrom", d, "anchors[" + d.anchors.indexOf(role(d, "submicro.w2.low")) + "]:PUBLISH_FROM_INVALID"]);
  d = clone(); role(d, "micro.w2.low").w3TargetRatios = [1, 0.5]; cases.push(["ratios", d, "W3_TARGET_RATIOS_INVALID:micro.w2.low"]);
  d = clone(); role(d, "micro.w1.low").publishFromUtc = "2026-12-01T18:40:00Z"; cases.push(["gap", d, "CARD_ROLE_SLICES_NOT_CONTIGUOUS:micro.w1.low"]);
  d = clone(); delete role(d, "micro.w1.high", 0).supersededFromUtc; cases.push(["twoCurrent", d, `anchors[${d.anchors.indexOf(role(d, "micro.w1.high"))}]:CARD_ROLE_DUPLICATE`]);
  d = clone(); role(d, "micro.w1.high", 0).status = "OWNER_APPROVED"; cases.push(["sliceStatus", d, `anchors[${d.anchors.indexOf(role(d, "micro.w1.high", 0))}]:SUPERSEDED_FROM_NEEDS_SUPERSEDED_STATUS`]);
  d = clone(); delete role(d, "micro.w1.low").timeUnknown; cases.push(["noTimeFlag", d, "CARD_ROLE_TIME_MISSING:micro.w1.low"]);
  for (const [name, doc, error] of cases) {
    const loaded = loadOwnerAnchors({filePath: writeTmp(`slice-${name}.json`, doc)});
    assert.equal(loaded.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(loaded.errors.includes(error), `${name}: ${loaded.errors}`);
    // Fallback carries the same slices: same cards at every time.
    for (const t of [NOV29, AFTER, MAPPED, LATER]) assert.deepEqual(strip(lower(t, loaded)), strip(lower(t)), `${name} @${t}`);
  }
  // M2: a current W2 low that is not owner-approved -> that degree keeps its earlier view; file still loads.
  for (const status of ["CANDIDATE", "REJECTED"]) {
    d = clone(); role(d, "micro.w2.low").status = status;
    const l = loadOwnerAnchors({filePath: writeTmp(`m2-${status}.json`, d)});
    assert.equal(l.source, ANCHOR_SOURCE_FILE, status);
    assert.deepEqual(l.errors, [], status);
    const card = lower(LATER, l);
    assert.equal(card.micro.stage, "W2_DOWN_DEVELOPING_NOT_COMPLETE", status); // W1 6899 -> 7314.25, W2 not set
    assert.equal(card.micro.w1.low.price, 6899, status);
    assert.equal(card.submicro.stage, lower(LATER).submicro.stage, status); // Submicro unaffected (W4 DOWN from 12/02 00:00Z, A14)
    assert.equal(lower(AFTER, l).micro.w2Low.price, 7223.5, status); // the 17:54Z slice is history, still in force then
  }
});

test("Sheet dry run vs owner rows (Micro 22-26, Submicro 31-40): no duplicate rows", async () => {
  const {planSheetSync} = await import("../scripts/engine22SheetRowsFromAnchors.js");
  // Synthetic copies of the row shapes the owner appended on 12/01.
  const ex = {
    "Micro History": {startRow: 22, rows: [
      ["2026-12-01 OWNER DECISION", "W2 ending low (W2 complete)", "2026-11-27", "8:00", "7223.5", "UNVERIFIED / OWNER_APPROVED · Micro W2 ended at 7223.50."],
      ["2026-12-01 OWNER DECISION (MAPPING)", "W1 low", "2026-11-20", "UNKNOWN", "6899", "UNVERIFIED / OWNER_APPROVED · teal = Micro."],
      ["2026-12-01 OWNER DECISION (MAPPING)", "W1 high", "2026-11-23", "8:30", "7314.25", "UNVERIFIED / OWNER_APPROVED · Micro W1 high."],
      ["2026-12-01 OWNER DECISION (MAPPING)", "W2 ending low", "2026-11-25", "7:30", "6982.75", "UNVERIFIED / OWNER_APPROVED · Micro W2 low."],
      ["2026-12-01 OWNER DECISION (MAPPING)", "W2 = 7223.50 (row 22) — SUPERSEDED", "2026-11-27", "8:00", "7223.5", "UNVERIFIED / SUPERSEDED · Row 22 replaced by mapping."],
    ]},
    "Submicro History": {startRow: 25, rows: [
      ["2026-11-30 OWNER DECISION (TIME CORRECTION)", "W1 high — time corrected", "2026-11-27", "~01:50", "7340.5", "Owner approved feed times 11/30."],
      ["2026-11-30 OWNER DECISION (TIME CORRECTION)", "W2 (expanded flat) — A ending low", "2026-11-27", "8:00", "7223.5", "Owner approved 11/30. CANDIDATE."],
      ["2026-11-30 OWNER DECISION (TIME CORRECTION)", "W2 (expanded flat) — B ending high", "2026-11-30", "0:30", "7376.5", "Owner approved feed time. CANDIDATE."],
      ["2026-11-29 OWNER DECISION", "W1 low", "2026-11-25", "9:30", "7005.25", "UNVERIFIED / OWNER_APPROVED · notes · anchor submicro-w1-low"],
      ["2026-11-30 OWNER RESEARCH / PENDING PRICE BASIS", "W2 (expanded flat) — B ending high (time corrected)", "2026-11-30", "1:00", "7376.5", "UNVERIFIED / CANDIDATE · 11/30."],
      ["2026-11-30 OWNER RESEARCH / ENGINE 18 EVIDENCE", "W2 (expanded flat) — B extension high (liquidity sweep)", "2026-11-30", "11:18–11:23", "7379.5", "UNVERIFIED / CANDIDATE · sweep."],
      ["2026-12-01 OWNER DECISION", "W2 expanded flat — INVALIDATED", "2026-12-01", "9:00", "7415.5", "UNVERIFIED / SUPERSEDED · flat invalidated."],
      ["2026-12-01 OWNER DECISION", "W2 ending low (W2 complete)", "2026-11-27", "8:00", "7223.5", "UNVERIFIED / OWNER_APPROVED · Submicro W2."],
      ["2026-12-01 OWNER DECISION (MAPPING)", "Submicro inside Micro W3 — W3 developing", "2026-12-01", "11:31", "—", "UNVERIFIED / OWNER_APPROVED · mapping."],
      // Row 34 (owner 12/01 ~17:00 AZ): Submicro W3 high, written by the Recorder from the anchor.
      ["2026-12-01 OWNER DECISION", "W3 high (W3 complete; W4 DOWN started)", "2026-12-01", "13:45", "7428.25", "UNVERIFIED / OWNER_APPROVED · W3 high. · anchor submicro-w3-high"],
      // Row 35 (owner 12/02 04:51-04:55 AZ, A15): Submicro W4 first low 7380.50, dual scenario (price approved, label open).
      ["2026-12-02 OWNER DECISION (DUAL SCENARIO)", "W4 first low: W4 wave A low OR W4 low (two scenarios)", "2026-12-02", "0:10", "7380.5", "UNVERIFIED / OWNER_APPROVED (price) · two scenarios. · anchor submicro-w4-first-low"],
      // Row 36 (owner 12/02 10:20 AZ, A16): Submicro W4 wave B high 7438.25 (owner said 7439), expanded flat, C down.
      ["2026-12-02 OWNER DECISION", "W4 wave B high (expanded flat; C down next)", "2026-12-02", "6:30", "7438.25", "UNVERIFIED / OWNER_APPROVED · B high. · anchor submicro-w4-b-high"],
      // Row 37 (owner 12/02 20:49 AZ, W5 UP): Submicro W4 low 7375.50, W4 complete (as the Navigator wrote it, no token).
      ["2026-12-02 OWNER DECISION", "W4 low (W4 complete; W5 UP started)", "2026-12-02", "16:50", "7375.5", "UNVERIFIED / OWNER_APPROVED · W4 low, W5 up."],
      // Row 38 (owner close-out 12/02 21:57 AZ): W4 low 7376.00 @ 17:00 AZ (owner value; feed wick 7375.50 @ 16:50).
      ["2026-12-02 OWNER DECISION (CLOSE-OUT)", "W4 CLOSED (W4 complete; W5 UP active) — supersedes row 37 price/time", "2026-12-02", "17:00", "7376", "UNVERIFIED / OWNER_APPROVED · close-out."],
      // Row 39 (owner recount 12/03 11:33 AZ): W4 low 7318.00 @ 05:15 AZ, diagonal; records the 7376.00 supersede.
      ["2026-12-03 OWNER DECISION (RECOUNT)", "W4 low REVISED — C ended deeper (W4 complete; W5 UP) — supersedes row 38", "2026-12-03", "5:15", "7318", "UNVERIFIED / OWNER_APPROVED · recount, diagonal."],
      // Row 40 (owner 12/03 12:21 AZ): W5 inner 1 high 7432.00 @ 11:00 AZ.
      ["2026-12-03 OWNER DECISION", "W5 inner wave 1 high (inner 1 complete; inner 2 DOWN started)", "2026-12-03", "11:00", "7432", "UNVERIFIED / OWNER_APPROVED · inner 1."],
    ]},
  };
  const lower2 = fileDoc.anchors.filter(a => ["micro", "submicro"].includes(a.degree));
  const plan = planSheetSync(lower2, {existingRowsByTab: ex});
  assert.deepEqual(plan.rows, []);
  assert.deepEqual(plan.mismatches, []);
  assert.deepEqual(plan.skipped.map(s => [s.anchorId, s.sheetRow]).sort(), [
    ["micro-w1-high", 26], ["micro-w1-high-7314-25", 24], ["micro-w1-low", 26], ["micro-w1-low-6899", 23], ["micro-w2-low", 26],
    ["micro-w2-low-6982-75", 25], ["submicro-w2-flat-a-low", 31], ["submicro-w2-flat-b-high", 31], ["submicro-w2-low", 32], ["submicro-w3-high", 34], ["submicro-w4-first-low", 35], ["submicro-w4-b-high", 36], ["submicro-w4-low-7376", 39], ["submicro-w4-low", 39], ["submicro-w5-inner1-high", 40]].sort());
});
