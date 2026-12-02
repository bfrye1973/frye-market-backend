// Engine 22 A17 (owner 2026-12-02): Submicro chart nodes for the W4 expanded flat — W4 (a) Low, W4 (b) High
// (owner said 7439) and the active C-leg lines (C targets, hard floor, flat invalid). Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {collectPublishedWorkingNodeEventsV1} from "../logic/engine22/history/collectPublishedWorkingNodeEventsV1.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a17-"));
const fileDoc = JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
const LIVE = loadOwnerAnchors();
// Pre-A16 file (no owner B high): the map as it was before the owner chose the flat.
const preDoc = (() => { const d = JSON.parse(JSON.stringify(fileDoc)); d.anchors = d.anchors.filter(a => a.id !== "submicro-w4-b-high"); return d; })();
const prePath = path.join(tmp, "pre.json"); fs.writeFileSync(prePath, JSON.stringify(preDoc));
const PRE = loadOwnerAnchors({filePath: prePath});
const PUB = Date.parse("2026-12-02T17:25:00Z");
const cw = (t, a = LIVE) => ({symbol: "ES", degrees: {}, currentPrice: 7395, ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a})});
const nodes = (t, a = LIVE, wave = cw(t, a)) => buildEngine22WorkingWaveNodesV1({currentWavelength: wave, symbol: "ES"});
const J = x => JSON.parse(JSON.stringify(x));

test("from 17:25Z: W4 (a) Low 7380.50 and W4 (b) High 7438.25 (owner said 7439) join the Submicro nodes; journal contract kept", () => {
  const p = nodes(PUB + 60000), s = p.degrees.submicro;
  assert.deepEqual(s.nodes.map(n => [n.label, n.price, n.ownerArizonaTime]), [
    ["W1 Low", 7005.25, "2026-11-25 09:30 AZ"], ["W1 High", 7340.5, "2026-11-27 01:50 AZ"], ["W2 Low", 7223.5, "2026-11-27 08:00 AZ"],
    ["W3 High", 7428.25, "2026-12-01 13:45 AZ"], ["W4 (a) Low", 7380.5, "2026-12-02 00:10 AZ"], ["W4 (b) High (owner said 7439)", 7438.25, "2026-12-02 06:30 AZ"]]);
  assert.deepEqual(s.nodes.slice(-2).map(n => n.marketAtUtc), ["2026-12-02T07:10:00.000Z", "2026-12-02T13:30:00.000Z"]);
  for (const n of s.nodes) assert.deepEqual([n.waveCompletionConfirmed, n.approvalStatus, n.plotAllowed, n.noExecution], [false, "RESEARCH", false, true]);
  const m = s.models.find(x => x.modelVersion.endsWith(".w4ExpandedFlat"));
  assert.ok(m, "own model version");
  assert.deepEqual([m.scenarioStatus, m.displayLabel], ["RESEARCH_ONLY", "W4 expanded flat — C down"]);
  // The wave-history journal accepts the packet (never throws) and records the two new nodes.
  const events = collectPublishedWorkingNodeEventsV1({directory: fs.mkdtempSync(path.join(tmp, "j-")), packet: p, publishedAt: new Date(PUB + 60000).toISOString()});
  assert.ok(events.some(e => /W4 \(a\) Low/.test(e.label)) && events.some(e => /W4 \(b\) High/.test(e.label)));
  assert.equal(p.noPermissionCreated, true);
});

test("C-leg lines: 7390.50 / 7377.50 / 7361.00 / 7342.75, hard floor 7340.50, flat invalid 7457.75, labelled W4 expanded flat — C down", () => {
  const s = nodes(PUB + 60000).degrees.submicro;
  assert.equal(s.levelLinesLabel, "W4 expanded flat — C down");
  assert.deepEqual(s.levelLines.map(l => [l.kind, l.label, l.price]), [
    ["C_TARGET", "W4 expanded flat — C down 1.000", 7390.5], ["C_TARGET", "W4 expanded flat — C down 1.272", 7377.5],
    ["C_TARGET", "W4 expanded flat — C down 1.618", 7361], ["C_TARGET", "W4 expanded flat — C down 2.000", 7342.75],
    ["HARD_FLOOR", "Hard floor (W1 high): W4 must not close below", 7340.5], ["INVALIDATION", "Flat invalid (1.618 x A): 10m close above", 7457.75]]);
  for (const l of s.levelLines) assert.deepEqual([l.displayOnly, l.noExecution], [true, true]);
  // Line status follows the A8 touch layer (closed 10m lows after the B bar); the fingerprint changes with it.
  const t = PUB + 60000;
  const touched = applyOwnerPriceTouchesV1({currentWavelength: cw(t), currentPrice: 7395, evaluationTimeMs: t,
    bars10m: [{time: Date.parse("2026-12-02T16:00:00Z") / 1000, open: 7400, high: 7402, low: 7389.75, close: 7392}]});
  const p2 = nodes(t, LIVE, touched);
  assert.equal(p2.degrees.submicro.levelLines[0].status, "TOUCHED");
  assert.notEqual(p2.fingerprint, nodes(t).fingerprint);
});

test("earlier slices byte-identical; other degrees untouched; Engine 6 permission identical", () => {
  for (const iso of ["2026-12-01T21:00:00Z", "2026-12-02T11:55:00Z", "2026-12-02T17:24:59Z"]) {
    const t = Date.parse(iso);
    assert.deepEqual(J(nodes(t)), J(nodes(t, PRE)), iso);
    assert.equal(nodes(t).degrees.submicro.levelLines, undefined, iso);
  }
  const after = nodes(PUB + 60000), pre = nodes(PUB + 60000, PRE);
  for (const d of ["primary", "intermediate", "minor", "minute", "subminute", "micro"]) assert.deepEqual(J(after.degrees[d]), J(pre.degrees[d]), d);
  const snap = (c, w) => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c, workingWaveNodes: w}}}});
  const a = cw(PUB + 60000), b = cw(PUB + 60000, PRE);
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: a, snapshot: snap(a, after)}), computeTradePermission({...base, engine22: b, snapshot: snap(b, pre)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  assert.deepEqual(computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: a, snapshot: snap(a, after)}, setup}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: b, snapshot: snap(b, pre)}, setup}));
});
