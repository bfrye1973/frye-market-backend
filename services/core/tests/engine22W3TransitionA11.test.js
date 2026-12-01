// Engine 22 A11 Part 1 (issue #479): owner 2026-12-01 transition. Micro + Submicro W2 complete at
// 7223.50 (2026-11-27 08:00 AZ), W3 UP. Proves only the Micro/Submicro outputs change.
// Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  loadOwnerAnchors, getOwnerAnchors, resetOwnerAnchorsCacheForTests, DEFAULT_OWNER_ANCHORS_FILE,
  ANCHOR_SOURCE_FILE, ANCHOR_SOURCE_FALLBACK, FALLBACK_CARD_ANCHORS, OPTIONAL_CARD_ROLES,
} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {buildHigherDegreeBearishProtectionV1} from "../logic/engine22/wave/buildHigherDegreeBearishProtectionV1.js";
import {buildOwnerWaveRoadmapV1} from "../logic/engine22/wave/buildOwnerWaveRoadmapV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {buildCurrentWavelength} from "../logic/engine22/wave/buildCurrentWavelength.js";

const golden = JSON.parse(fs.readFileSync(new URL("./fixtures/engine22OwnerAnchorsPreChangeGolden.json", import.meta.url), "utf8"));
const fileDoc = JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a11-"));
const writeTmp = (name, doc) => { const p = path.join(tmp, name); fs.writeFileSync(p, typeof doc === "string" ? doc : JSON.stringify(doc)); return p; };
const clone = () => JSON.parse(JSON.stringify(fileDoc));
// The anchor file as it stood on main before this change (flat A/B CANDIDATE, no W2 lows).
function preChangeDoc() {
  const d = clone();
  d.anchors = d.anchors.filter(a => !["micro-w2-low", "submicro-w2-low"].includes(a.id)).map(a => {
    if (!a.originalDecisionDate) return a;
    const {originalDecisionDate, supersededBy, supersededOn, supersededReason, ...rest} = a;
    return {...rest, status: "CANDIDATE", decisionDate: originalDecisionDate};
  });
  delete d.supersededCounts;
  return d;
}
const OLD = loadOwnerAnchors({filePath: writeTmp("pre-change.json", preChangeDoc())});
const NEW = loadOwnerAnchors();
const strip = ({anchorSource, anchorSourceErrors, ...rest}) => rest;
const DECISION = Date.parse("2026-12-01T17:54:00Z");
const AFTER = Date.parse("2026-12-01T18:00:00Z");
const NOV29 = Date.parse("2026-11-29T21:30:00Z");
const expectedW2View = JSON.parse(JSON.stringify(golden.lower));
expectedW2View.micro.w1.high.timeAz = "01:50";
expectedW2View.submicro.w1.high.timeAz = "01:50";
const lower = (t, anchors = NEW) => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: anchors});
const sec = iso => Date.parse(iso) / 1000;
const bar = (iso, low, high) => ({time: sec(iso), open: (low + high) / 2, high, low, close: (low + high) / 2});
const byKey = levels => Object.fromEntries(levels.map(l => [l.key, l]));

test("pre-change reconstruction is the main file (valid, no W2 roles)", () => {
  assert.equal(OLD.source, ANCHOR_SOURCE_FILE);
  assert.equal(OLD.cardAnchors["micro.w2.low"], undefined);
  assert.equal(NEW.source, ANCHOR_SOURCE_FILE);
  assert.deepEqual(NEW.errors, []);
});

test("from the owner decision on: Micro + Submicro W3 UP with the owner's targets, reference and warning", () => {
  const l = lower(AFTER);
  const exp = {micro: [7581.25, 7678.5, 7802.25], submicro: [7558.75, 7650, 7766]};
  const w1 = {micro: 357.75, submicro: 335.25};
  for (const d of ["micro", "submicro"]) {
    const w = l[d];
    assert.equal(w.activeWave, "W3", d);
    assert.equal(w.direction, "UP", d);
    assert.equal(w.stage, "W3_UP_DEVELOPING", d);
    assert.equal(w.w1.length, w1[d], d);
    assert.deepEqual(w.w2Low, {price: 7223.5, dateAz: "2026-11-27", timeAz: "08:00"}, d);
    assert.equal(w.w2CompletionConfirmed, true, d);
    assert.deepEqual(w.levels.map(x => x.price), exp[d], d);
    assert.deepEqual(w.levels.map(x => x.ratio), [1, 1.272, 1.618], d);
    assert.deepEqual(w.levels.map(x => x.key), ["x1000", "x1272", "x1618"], d);
    assert.ok(w.levels.every(x => x.levelType === "W3_UP_EXTENSION_TARGET" && x.notWaveEnding === true && x.status === "WATCH"), d);
    assert.equal(w.structuralReference, 7223.5, d);
    assert.equal(w.earlyWarning, 7359.25, d);
    assert.equal(w.completionConfirmed, false, d);
    assert.equal(w.noExecution, true, d);
    assert.equal(w.noPermissionCreated, true, d);
  }
  assert.equal(l.micro.parentDegree, "minor");
  assert.equal(l.submicro.parentDegree, "micro");
  assert.equal(l.submicro.parentWave, "W3");
  assert.equal(l.micro.source, "OWNER_20261201_MICRO_W2_COMPLETE_7223_50");
  assert.equal(l.submicro.source, "OWNER_20261201_SUBMICRO_W2_COMPLETE_7223_50");
  assert.equal(l.noExecution, true);
  assert.equal(l.noPermissionCreated, true);
  assert.equal(l.engine6ApprovalUnchanged, true);
});

test("before the owner decision the card is the old W2 DOWN view exactly (no Replay backfill)", () => {
  for (const t of [NOV29, DECISION - 1, Date.parse("2026-12-01T16:10:00Z")]) {
    assert.deepEqual(strip(lower(t)), expectedW2View, new Date(t).toISOString());
    assert.deepEqual(strip(lower(t, OLD)), expectedW2View);
  }
  assert.equal(lower(DECISION).micro.stage, "W3_UP_DEVELOPING");
});

test("only Micro/Submicro change: top-level fields equal the pre-change output, higher degrees equal golden", () => {
  const a = strip(lower(AFTER)), b = strip(lower(AFTER, OLD));
  const {micro: am, submicro: as, ...aRest} = a;
  const {micro: bm, submicro: bs, ...bRest} = b;
  assert.deepEqual(aRest, bRest);
  assert.notDeepEqual(am, bm);
  assert.deepEqual(bm, expectedW2View.micro);
  const bars = {"4h": [{time: "2026-11-29T08:00:00Z", close: 7250}, {time: "2026-11-29T12:00:00Z", close: 7260}],
    "1d": [{time: "2026-11-26T00:00:00Z", close: 7250}, {time: "2026-11-27T00:00:00Z", close: 7260}]};
  const higher = anchors => strip(buildHigherDegreeBearishProtectionV1({symbol: "ES", evaluationTimeMs: Date.parse("2026-11-29T21:30:00Z"), barsByTf: bars, ownerAnchors: anchors}));
  assert.deepEqual(higher(NEW), golden.higher);
  assert.deepEqual(higher(OLD), golden.higher);
  const higherAfter = anchors => strip(buildHigherDegreeBearishProtectionV1({symbol: "ES", evaluationTimeMs: AFTER, barsByTf: bars, ownerAnchors: anchors}));
  assert.deepEqual(higherAfter(NEW), higherAfter(OLD));
});

test("buildCurrentWavelength: the whole snapshot differs from the pre-change file only in Micro/Submicro", () => {
  const run = filePath => {
    resetOwnerAnchorsCacheForTests();
    getOwnerAnchors({filePath, warn: () => {}});
    const out = buildCurrentWavelength({symbol: "ES", currentPrice: 7415.5, evaluationTimeMs: AFTER});
    resetOwnerAnchorsCacheForTests();
    return JSON.parse(JSON.stringify(out));
  };
  const a = run(DEFAULT_OWNER_ANCHORS_FILE), b = run(path.join(tmp, "pre-change.json"));
  assert.equal(a.ownerNov29LowerDegree.micro.stage, "W3_UP_DEVELOPING");
  assert.equal(b.ownerNov29LowerDegree.micro.stage, "W2_DOWN_DEVELOPING_NOT_COMPLETE");
  for (const x of [a, b]) { delete x.ownerNov29LowerDegree.micro; delete x.ownerNov29LowerDegree.submicro; }
  assert.deepEqual(a, b);
});

test("W3 targets turn TOUCHED on a completed 10m HIGH >= level after 7223.50's time only", () => {
  const now = Date.parse("2026-12-02T18:00:00Z");
  const pk = () => ({degrees: {}, currentPrice: 7415.5,
    ownerNov29LowerDegree: lower(now), ownerWaveRoadmap: buildOwnerWaveRoadmapV1({symbol: "ES", evaluationTimeMs: now})});
  const run = (bars, price = 7415.5) => applyOwnerPriceTouchesV1({currentWavelength: pk(), currentPrice: price, bars10m: bars, evaluationTimeMs: now});
  // HIGH 7560 after the W2 low: Submicro 1.000 (7558.75) touched, Micro 1.000 (7581.25) not.
  const hit = run([bar("2026-12-02T15:00:00Z", 7500, 7560)]);
  const s = byKey(hit.ownerNov29LowerDegree.submicro.levels), m = byKey(hit.ownerNov29LowerDegree.micro.levels);
  assert.equal(s.x1000.status, "TOUCHED");
  assert.equal(s.x1000.touchEvidenceType, "ES_10M_COMPLETED_OHLC");
  assert.equal(s.x1000.touchedAt, "2026-12-02T15:00:00.000Z");
  assert.equal(s.x1000.touchEvidence.rule, "BAR_HIGH_AT_OR_ABOVE_LEVEL");
  assert.equal(s.x1272.status, "WATCH");
  assert.equal(m.x1000.status, "WATCH");
  assert.equal(hit.touchLayerError, undefined);
  // Exactly at the level counts (>=).
  assert.equal(byKey(run([bar("2026-12-02T15:00:00Z", 7500, 7558.75)]).ownerNov29LowerDegree.submicro.levels).x1000.status, "TOUCHED");
  // A bar that starts before the W2 low time (2026-11-27 15:00Z) never counts (synthetic).
  assert.equal(byKey(run([bar("2026-11-27T14:50:00Z", 7500, 7600)]).ownerNov29LowerDegree.submicro.levels).x1000.status, "WATCH");
  assert.equal(byKey(run([bar("2026-11-27T15:00:00Z", 7500, 7600)]).ownerNov29LowerDegree.submicro.levels).x1000.status, "TOUCHED");
  // An unfinished bar (start + 10m > now) does not count; a LOW never touches resistance.
  assert.equal(byKey(run([bar("2026-12-02T17:55:00Z", 7500, 7600)]).ownerNov29LowerDegree.submicro.levels).x1000.status, "WATCH");
  const lows = run([bar("2026-12-02T15:00:00Z", 7200, 7300)]);
  assert.ok(lows.ownerNov29LowerDegree.submicro.levels.every(l => l.status === "WATCH"));
  // The old W2 support seeds (0.236 owner chart observation) do not carry into the W3 ladder.
  assert.ok(run([]).ownerNov29LowerDegree.micro.levels.every(l => l.status === "WATCH" && l.touchEvidenceType === null));
});

test("Intermediate touch ladder is identical before/after the change (only Micro/Submicro ladders differ)", () => {
  const now = Date.parse("2026-12-02T18:00:00Z");
  const bars = [bar("2026-12-01T16:00:00Z", 7380, 7416), bar("2026-12-02T15:00:00Z", 7500, 7560)];
  const run = anchors => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, currentPrice: 7415.5,
    ownerNov29LowerDegree: lower(now, anchors), ownerWaveRoadmap: buildOwnerWaveRoadmapV1({symbol: "ES", evaluationTimeMs: now})},
    currentPrice: 7415.5, bars10m: bars, evaluationTimeMs: now});
  const a = run(NEW), b = run(OLD);
  assert.deepEqual(a.ownerWaveRoadmap, b.ownerWaveRoadmap);
  assert.equal(b.ownerNov29LowerDegree.micro.levels[0].levelType, "W2_DOWN_RETRACEMENT_SUPPORT");
  assert.equal(a.ownerNov29LowerDegree.micro.levels[0].levelType, "W3_UP_EXTENSION_TARGET");
});

test("map: W2 low 7223.50 node for Micro/Submicro after the decision; other degrees unchanged", () => {
  const nodes = t => buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ownerNov29LowerDegree: lower(t)}});
  const old = t => buildEngine22WorkingWaveNodesV1({currentWavelength: {symbol: "ES", degrees: {}, ownerNov29LowerDegree: lower(t, OLD)}});
  const a = nodes(AFTER);
  for (const d of ["micro", "submicro"]) {
    const n = a.degrees[d].nodes;
    const w2 = n.find(x => x.anchorField === "w2Low");
    assert.equal(w2.price, 7223.5, d);
    assert.equal(w2.marketAtUtc, "2026-11-27T15:00:00.000Z", d);
    assert.equal(w2.ownerArizonaTime, "2026-11-27 08:00 AZ", d);
    assert.equal(w2.sourcePath, `currentWavelength.ownerNov29LowerDegree.${d}`, d);
    assert.equal(w2.presentationAllowed, true, d);
    assert.equal(w2.plotAllowed, false, d);
    assert.equal(w2.waveCompletionConfirmed, false, d);
    assert.equal(w2.noExecution, true, d);
    assert.deepEqual(n.map(x => x.label), ["W1 Low", "W1 High", "W2 Low (W2 complete)"], d);
  }
  assert.equal(a.degrees.micro.nodes[1].marketAtUtc, "2026-11-27T08:50:00.000Z");
  // Before the decision: identical to the pre-change output.
  assert.deepEqual(nodes(DECISION - 1), old(DECISION - 1));
  const b = old(AFTER);
  for (const d of ["primary", "intermediate", "minor", "minute", "subminute"]) assert.deepEqual(a.degrees[d], b.degrees[d], d);
  assert.equal(a.noExecution, true);
  assert.equal(a.noPermissionCreated, true);
});

test("W2 low role is validated (fails closed) and the fallback carries the owner's W2 low", () => {
  const role = (doc, r) => doc.anchors.find(a => a.cardRole === r);
  const cases = [];
  let d = clone(); role(d, "micro.w2.low").price = 6950; cases.push(["belowOrigin", d, "W2_OUTSIDE_W1:micro.w2.low"]);
  d = clone(); role(d, "submicro.w2.low").price = 7350; cases.push(["aboveHigh", d, "W2_OUTSIDE_W1:submicro.w2.low"]);
  d = clone(); role(d, "micro.w2.low").timeAz = "01:00"; cases.push(["beforeW1High", d, "W2_NOT_AFTER_W1_HIGH:micro.w2.low"]);
  d = clone(); role(d, "micro.w2.low").status = "CANDIDATE"; cases.push(["candidate", d, "CARD_ROLE_NOT_OWNER_APPROVED:micro.w2.low"]);
  d = clone(); role(d, "micro.w2.low").earlyWarningPrice = 7200; cases.push(["warnBelow", d, "EARLY_WARNING_INVALID:micro.w2.low"]);
  d = clone(); role(d, "micro.w2.low").earlyWarningPrice = 7359.3; cases.push(["warnTick", d, "EARLY_WARNING_INVALID:micro.w2.low"]);
  d = clone(); role(d, "submicro.w2.low").publishFromUtc = "2026-12-01"; cases.push(["badFrom", d, "PUBLISH_FROM_INVALID:submicro.w2.low"]);
  d = clone(); role(d, "submicro.w2.low").publishFromUtc = "2026-11-27T14:00:00Z"; cases.push(["fromBeforeW2", d, "PUBLISH_FROM_BEFORE_W2:submicro.w2.low"]);
  d = clone(); role(d, "micro.w2.low").timeAz = null; cases.push(["noTime", d, "CARD_ROLE_TIME_MISSING:micro.w2.low"]);
  d = clone(); role(d, "micro.w2.low").degree = "submicro"; cases.push(["degree", d, "CARD_ROLE_DEGREE_MISMATCH:micro.w2.low"]);
  d = clone(); d.anchors.push({...role(d, "micro.w2.low"), id: "micro-w2-low-dup"}); cases.push(["dupRole", d, `anchors[${d.anchors.length - 1}]:CARD_ROLE_DUPLICATE`]);
  for (const [name, doc, error] of cases) {
    const loaded = loadOwnerAnchors({filePath: writeTmp(`w2-${name}.json`, doc)});
    assert.equal(loaded.source, ANCHOR_SOURCE_FALLBACK, name);
    assert.ok(loaded.errors.includes(error), `${name}: ${loaded.errors}`);
    assert.deepEqual(strip(lower(AFTER, loaded)), strip(lower(AFTER)), name); // fallback == file
  }
  for (const r of OPTIONAL_CARD_ROLES) {
    for (const k of ["price", "dateAz", "timeAz", "earlyWarningPrice", "publishFromUtc", "sourceId"]) assert.equal(NEW.cardAnchors[r][k], FALLBACK_CARD_ANCHORS[r][k], `${r}.${k}`);
  }
  // Without a W2 low role the card stays the W2 DOWN view at any time.
  d = clone(); d.anchors = d.anchors.filter(a => !a.cardRole?.endsWith("w2.low"));
  const noW2 = loadOwnerAnchors({filePath: writeTmp("no-w2.json", d)});
  assert.equal(noW2.source, ANCHOR_SOURCE_FILE);
  assert.equal(lower(AFTER, noW2).micro.stage, "W2_DOWN_DEVELOPING_NOT_COMPLETE");
});
