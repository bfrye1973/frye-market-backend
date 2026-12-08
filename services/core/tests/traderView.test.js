// Trader View v1 — adapter + route tests (handoff task 2).
// Display-only checks: the endpoint explains engines, never decides.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import { fileURLToPath } from "node:url";
import { buildTraderView, gearFromMasterScore, updateEngine3DirectionHistory, directionHistoryView } from "../logic/traderView/buildTraderView.js";
import { createTraderViewRouter } from "../routes/traderView.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, "fixtures/traderView/live-2026-11-24T0018Z.input.json");
const input = JSON.parse(fs.readFileSync(FIX, "utf8"));
const clone = (x) => JSON.parse(JSON.stringify(x));
const NODE = "intraday_scalp@10m";

function live() {
  const i = clone(input);
  return { snapshot: i.snapshot, meter: i.meter, nowMs: i.nowMs };
}
const node = (p) => p.snapshot.strategies[NODE];
const statuses = (v) => v.pipeline.map((p) => p.status).join(",");

/* ---------------- adapter ---------------- */

test("authority flags are always true and no permission/execution field is created", () => {
  const cases = [live(), { snapshot: null, meter: null, nowMs: input.nowMs }];
  const allowed = live();
  node(allowed).permission = { permission: "ALLOW", sizeMultiplier: 1, asOf: allowed.snapshot.now };
  cases.push(allowed);
  for (const c of cases) {
    const v = buildTraderView(c);
    assert.deepEqual(v.authority, { displayOnly: true, noPermissionCreated: true, noExecution: true, finalPermission: "Engine 6" });
    assert.equal(v.verdict.source, "Engine 6");
    for (const s of Object.values(v.sections)) assert.equal(s.authority, "DISPLAY_ONLY");
    // "sections.permission" is the contract's display section for Engine 6; anything
    // else named like a grant/execution field is forbidden anywhere in the payload.
    const keys = [];
    (function walk(o, at) {
      if (o && typeof o === "object") for (const [k, val] of Object.entries(o)) { keys.push(`${at}.${k}`); walk(val, `${at}.${k}`); }
    })(v, "$");
    const forbidden = keys.filter((p) => {
      const k = p.split(".").pop();
      if (p === "$.sections.permission") return false;
      return /^(permission|permissions|paperAllowed|allowTrade|allowed|execute|execution|order|orders|ticket|placeOrder|sizeMultiplier)$/i.test(k);
    });
    assert.deepEqual(forbidden, [], `forbidden keys created: ${forbidden}`);
  }
});

test("live 2026-11-23 shape -> NO_TRADE and READY,WAITING,WAITING,BLOCKED", () => {
  const v = buildTraderView(live());
  assert.equal(v.schema, "traderView.v1");
  assert.equal(v.verdict.state, "NO_TRADE");
  assert.equal(statuses(v), "READY,WAITING,WAITING,BLOCKED");
  assert.equal(v.freshness.status, "LIVE");
  assert.equal(v.marketDirection.gear, "N");
});

test("verdict always mirrors node.permission.permission", () => {
  for (const [perm, size, expected] of [
    ["STAND_DOWN", 0, "NO_TRADE"], ["BLOCK", 0, "NO_TRADE"], ["DENY", 1, "NO_TRADE"],
    ["NO_TRADE", 1, "NO_TRADE"], ["ALLOW", 0, "NO_TRADE"], ["ALLOW", 1, "PAPER_ALLOWED"],
  ]) {
    const p = live();
    node(p).permission = { ...node(p).permission, permission: perm, sizeMultiplier: size };
    const v = buildTraderView(p);
    assert.equal(v.verdict.state, expected, `${perm}/${size}`);
  }
});

test("price inside the zone -> checklist step 2 done", () => {
  const p = live();
  node(p).engine26LocationCandidate.currentPrice = 7310;
  const v = buildTraderView(p);
  assert.equal(v.checklist[1].done, true);
  assert.equal(v.price, 7310);
});

test("price outside the zone -> checklist step 2 not done", () => {
  assert.equal(buildTraderView(live()).checklist[1].done, false);
});

test("Engine 4 card shows Engine 4 v8 when published (independent read, never waits for Engine 3)", () => {
  const p = live();
  const vol = node(p).confluence.context.volume;
  vol.engine4V8 = { ok: true, health: { ok: true }, read: "ABSORPTION_SELLERS", readSide: "SELLERS", side: null, state: "TWO_SIDED",
    early: { side: "SELLERS", fitsWaveEnd: false }, reason: "ABSORPTION for sellers at the upper edge 7378.5", evaluatedAt: new Date().toISOString(),
    submicroContext: { available: true, wave: "B", phase: "CORRECTION", waveEndNearZone: true } };
  const w = buildTraderView(p).sections.participation;
  assert.equal(w.status, "WAITING");
  assert.equal(w.state, "ABSORPTION_SELLERS");
  assert.match(w.plainEnglish, /ABSORPTION for sellers/);
  assert.doesNotMatch(String(w.waitingFor), /Engine 3/);
  vol.engine4V8 = { ...vol.engine4V8, read: "SELLERS_CONFIRMED", side: "SELLERS", state: "CONFIRMED",
    bar1: { startMs: Date.parse("2026-12-03T14:40:00Z"), side: "SELLERS", relVol20: 4.5 }, bar2: { startMs: Date.parse("2026-12-03T14:45:00Z"), side: "SELLERS", relVol20: 4.4 } };
  const c = buildTraderView(p).sections.participation;
  assert.equal(c.status, "READY");
  assert.equal(c.label, "Sellers confirmed");
  vol.engine4V8 = { ok: true, health: { ok: true }, read: "OFF", state: "OFF", side: null, reason: "Not at an Engine 26 zone (no active visit)" };
  const off = buildTraderView(p).sections.participation;
  assert.equal(off.label, "Not at a zone");
  assert.equal(off.waitingFor, "Price to reach the zone.");
});

test("Engine 3 LONG -> reaction READY; NEUTRAL -> WAITING", () => {
  const p = live();
  node(p).confluence.context.reaction.engine3V5.canonical.canonical.direction = "LONG";
  assert.equal(buildTraderView(p).sections.reaction.status, "READY");
  assert.equal(buildTraderView(live()).sections.reaction.status, "WAITING");
});

test("Engine 4 ADVERSE -> BLOCKED; CONFIRMED -> READY", () => {
  const p = live();
  const v1 = node(p).confluence.context.volume.engine4AuthorizedReactionParticipation.participation5m;
  v1.state = "ADVERSE";
  assert.equal(buildTraderView(p).sections.participation.status, "BLOCKED");
  v1.state = "CONFIRMED";
  assert.equal(buildTraderView(p).sections.participation.status, "READY");
});

test("Engine 6 allowed with size > 0 -> PAPER_ALLOWED; STAND_DOWN -> NO_TRADE", () => {
  const p = live();
  node(p).permission = { ...node(p).permission, permission: "ALLOW", sizeMultiplier: 1 };
  const v = buildTraderView(p);
  assert.equal(v.verdict.state, "PAPER_ALLOWED");
  assert.equal(v.sections.permission.status, "READY");
  assert.equal(buildTraderView(live()).verdict.state, "NO_TRADE");
});

test("missing engines -> UNAVAILABLE sections, no crash", () => {
  const p = live();
  p.snapshot.strategies[NODE] = {};
  delete p.snapshot.engine25Context;
  const v = buildTraderView({ ...p, meter: null });
  // Contract status stays in READY|WAITING|BLOCKED|INFO; a missing engine is state UNAVAILABLE.
  for (const k of ["location", "reaction", "participation", "permission", "structure"]) {
    assert.equal(v.sections[k].state, "UNAVAILABLE", k);
    assert.equal(v.sections[k].status, "INFO", k);
    assert.equal(v.sections[k].authority, "DISPLAY_ONLY", k);
  }
  assert.equal(v.verdict.state, "NO_TRADE");
  assert.doesNotThrow(() => buildTraderView({}));
  assert.equal(buildTraderView({}).freshness.status, "UNAVAILABLE");
});

test("snapshot older than 5 min -> STALE; exactly 5 min -> LIVE", () => {
  const p = live();
  const asOf = Date.parse(p.snapshot.now);
  assert.equal(buildTraderView({ ...p, nowMs: asOf + 5 * 60 * 1000 + 1 }).freshness.status, "STALE");
  assert.equal(buildTraderView({ ...p, nowMs: asOf + 5 * 60 * 1000 }).freshness.status, "LIVE");
});

test("gear boundaries", () => {
  const cases = { 49.9: "R", 50: "N", 61.9: "N", 62: "1", 68.9: "1", 69: "2", 89.9: "4", 90: "TURBO" };
  for (const [s, g] of Object.entries(cases)) assert.equal(gearFromMasterScore(Number(s)), g, String(s));
  assert.equal(gearFromMasterScore(null), null);
});

test("meter missing -> meterAvailable false, still a full payload", () => {
  const v = buildTraderView({ ...live(), meter: null });
  assert.equal(v.freshness.meterAvailable, false);
  assert.equal(v.marketDirection.state, "UNAVAILABLE");
  assert.equal(v.verdict.state, "NO_TRADE");
});

test("10/20 EMA flat heuristic on and off", () => {
  const on = buildTraderView(live());
  assert.equal(on.sections.marketContext.details.ema10m.flat, true);
  const p = live();
  p.snapshot.emaPosture.tenMinute.ema10 = 7230;
  assert.equal(buildTraderView(p).sections.marketContext.details.ema10m.flat, false);
});

test("Engine 22 far-level warning appears only when a level is >5% from price", () => {
  const w = buildTraderView(live()).sections.structure.details.displayWarnings || [];
  assert.ok(w.some((x) => x.code === "LEVELS_FAR_FROM_PRICE"));
  const p = live();
  const ws = node(p).engine22WaveStrategy;
  (function nearify(o) {
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) {
      if (typeof v === "number" && v > 1000) o[k] = 7270; else nearify(v);
    }
  })(ws.keyLevels || ws);
  const w2 = buildTraderView(p).sections.structure.details?.displayWarnings || [];
  assert.ok(!w2.some((x) => x.code === "LEVELS_FAR_FROM_PRICE"));
});

test("payload under 20 KB and matches the committed sample", () => {
  const v = buildTraderView(live());
  assert.ok(Buffer.byteLength(JSON.stringify(v)) < 20 * 1024);
  const sample = JSON.parse(fs.readFileSync(path.join(here, "fixtures/traderView/live-2026-11-24T0018Z.traderView.v1.json"), "utf8"));
  assert.equal(v.verdict.state, sample.verdict.state);
  assert.deepEqual(v.pipeline, sample.pipeline);
});

/* ---------------- route ---------------- */

function startApp(opts) {
  const app = express();
  app.use("/api/v1", createTraderViewRouter({ getOpenTrade: async () => null, ...opts }));
  return new Promise((resolve) => {
    const srv = app.listen(0, "127.0.0.1", () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}` }));
  });
}

function tmpSnapshot(snapshot) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trader-view-"));
  const f = path.join(dir, "strategy-snapshot-es.json");
  fs.writeFileSync(f, JSON.stringify(snapshot));
  return f;
}
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

test("route: 200 for ES, payload < 20 KB, snapshot file unchanged", async () => {
  const file = tmpSnapshot(input.snapshot);
  const before = sha(file);
  const { srv, base } = await startApp({ snapshotFile: file, getMeter: async () => input.meter, now: () => input.nowMs });
  try {
    const r = await fetch(`${base}/api/v1/trader-view?symbol=ES`);
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.ok(Buffer.byteLength(text) < 20 * 1024);
    const v = JSON.parse(text);
    assert.equal(v.schema, "traderView.v1");
    assert.equal(v.verdict.state, "NO_TRADE");
    assert.equal(statuses(v), "READY,WAITING,WAITING,BLOCKED");
    assert.equal(r.headers.get("cache-control"), "no-store");
    // default symbol is ES
    assert.equal((await fetch(`${base}/api/v1/trader-view`)).status, 200);
  } finally {
    srv.close();
  }
  assert.equal(sha(file), before, "route must never write the snapshot");
});

test("route: non-ES symbols -> 410", async () => {
  const { srv, base } = await startApp({ snapshotFile: tmpSnapshot(input.snapshot), getMeter: async () => input.meter });
  try {
    for (const s of ["SPY", "NQ", "qqq"]) {
      const r = await fetch(`${base}/api/v1/trader-view?symbol=${s}`);
      assert.equal(r.status, 410, s);
    }
  } finally {
    srv.close();
  }
});

test("route: meter failure still returns 200 with meterAvailable false", async () => {
  const { srv, base } = await startApp({
    snapshotFile: tmpSnapshot(input.snapshot),
    getMeter: async () => { throw new Error("boom"); },
    now: () => input.nowMs,
  });
  try {
    const r = await fetch(`${base}/api/v1/trader-view?symbol=ES`);
    assert.equal(r.status, 200);
    const v = await r.json();
    assert.equal(v.freshness.meterAvailable, false);
    assert.equal(v.verdict.state, "NO_TRADE");
  } finally {
    srv.close();
  }
});

test("route: meter is cached for 15s", async () => {
  let calls = 0;
  let t = input.nowMs;
  const { srv, base } = await startApp({
    snapshotFile: tmpSnapshot(input.snapshot),
    getMeter: async () => { calls += 1; return input.meter; },
    now: () => t,
  });
  try {
    await fetch(`${base}/api/v1/trader-view?symbol=ES`);
    t += 14_000;
    await fetch(`${base}/api/v1/trader-view?symbol=ES`);
    assert.equal(calls, 1);
    t += 2_000;
    await fetch(`${base}/api/v1/trader-view?symbol=ES`);
    assert.equal(calls, 2);
  } finally {
    srv.close();
  }
});

test("route: STALE when the snapshot is older than 5 minutes", async () => {
  const { srv, base } = await startApp({
    snapshotFile: tmpSnapshot(input.snapshot),
    getMeter: async () => input.meter,
    now: () => Date.parse(input.snapshot.now) + 6 * 60 * 1000,
  });
  try {
    const v = await (await fetch(`${base}/api/v1/trader-view?symbol=ES`)).json();
    assert.equal(v.freshness.status, "STALE");
  } finally {
    srv.close();
  }
});

test("route: missing or invalid snapshot -> 503, never a fake verdict", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trader-view-"));
  const bad = path.join(dir, "bad.json");
  fs.writeFileSync(bad, "{not json");
  for (const [file, err] of [[path.join(dir, "missing.json"), "SNAPSHOT_NOT_READY"], [bad, "SNAPSHOT_INVALID_JSON"]]) {
    const { srv, base } = await startApp({ snapshotFile: file, getMeter: async () => input.meter });
    try {
      const r = await fetch(`${base}/api/v1/trader-view?symbol=ES`);
      assert.equal(r.status, 503);
      const j = await r.json();
      assert.equal(j.error, err);
      assert.equal(j.verdict, undefined);
    } finally {
      srv.close();
    }
  }
});

/* ---------------- Engine 22: authorized count vs owner research ---------------- */

const loadE22 = (f) => JSON.parse(fs.readFileSync(path.join(here, "fixtures/traderView", f), "utf8"));
const E22_V7 = loadE22("live-2026-11-24T0631Z.engine22.json");
const E22_V8 = loadE22("live-2026-11-24T0648Z.engine22-v8.json");
function withE22(fx, mut, nowIso) {
  const p = live();
  node(p).engine22WaveStrategy = clone(fx.engine22WaveStrategy);
  if (mut) mut(node(p).engine22WaveStrategy);
  p.nowMs = Date.parse(nowIso || fx.snapshotNow);
  p.snapshot.now = nowIso || fx.snapshotNow; // keep the rest of the payload LIVE
  return p;
}
const fact = (sec, label) => (sec.facts.find((f) => f.label === label) || {}).value;

test("E22 V8 live: cleared degrees, Micro W1 UP candidate, Submicro unresolved, plain English", () => {
  const s = buildTraderView(withE22(E22_V8)).sections.structure;
  assert.equal(s.status, "INFO");
  // the card reads the Micro chart first
  assert.equal(s.label, "Micro W1 UP candidate (unconfirmed); Submicro unresolved");
  assert.equal(s.details.focusDegree, "micro");
  assert.match(s.plainEnglish, /^Micro chart \(authorized, rev 8, what Engine 6 and Engine 27 read\): Micro W1 UP candidate \(unconfirmed\); Submicro unresolved\. Higher degrees: Minor, Minute and Subminute cleared \(recount pending\)\./);
  assert.equal(fact(s, "Micro"), "W1 UP candidate (unconfirmed)");
  assert.equal(fact(s, "Submicro"), "Unresolved");
  assert.equal(fact(s, "Minor / Minute / Subminute"), "Cleared (recount)");
  assert.equal(fact(s, "Primary (research)"), "W5 UP (unconfirmed)");
  assert.equal(fact(s, "Intermediate (research)"), "W1 UP candidate (unconfirmed)");

  assert.match(s.plainEnglish, /an UP candidate is not a LONG signal\. Engine 6 decides\./);
  assert.doesNotMatch(s.label + s.plainEnglish, /POSSIBLE MINOR W5/);
  // 7,313.25 stays a historical reference in details, never a fact or trigger
  assert.equal(s.details.researchWaveContext.degrees.micro.observedReferenceHigh.price, 7313.25);
  assert.equal(s.details.researchWaveContext.degrees.micro.observedReferenceHigh.verified, false);
  assert.ok(!s.facts.some((f) => String(f.value).includes("7313") || String(f.value).includes("7,313")));
  assert.equal(s.details.authorizedWaveContext.publicationRevision, 8);
  assert.equal(s.details.authorizedWaveContext.stale, false);
});

test("E22 V8: micro/submicro agree with research; the Intermediate difference is reported, not hidden", () => {
  const s = buildTraderView(withE22(E22_V8)).sections.structure;
  // authorized Intermediate (canonical degreeStates) is W3 UP; research says W1 UP candidate
  assert.equal(s.state, "RECONCILIATION_PENDING");
  assert.deepEqual(s.details.reconciliation.conflicts.map((c) => c.degree), ["intermediate"]);
  assert.match(s.plainEnglish, /Intermediate \(authorized W3 UP vs research W1 UP candidate \(unconfirmed\)\)/);
  // when they agree on every shared degree -> IN_SYNC, no false pending
  const synced = buildTraderView(withE22(E22_V8, (w) => {
    w.authorizedWorkingStructure.degrees.intermediate = { ...w.authorizedWorkingStructure.degrees.intermediate, activeWave: "W1", stage: "W1_UP_DEVELOPING_CANDIDATE" };
  })).sections.structure;
  assert.equal(synced.state, "IN_SYNC");
  assert.equal(synced.details.reconciliation.trackedIn, null);
});

test("E22 V7 (historical): old DOWN count vs research -> reconciliation pending at micro and submicro", () => {
  const s = buildTraderView(withE22(E22_V7)).sections.structure;
  assert.equal(s.state, "RECONCILIATION_PENDING");
  assert.equal(fact(s, "Micro"), "C DOWN");
  assert.equal(fact(s, "Submicro"), "W2 DOWN");
  assert.deepEqual(s.details.reconciliation.conflicts.map((c) => c.degree).sort(), ["intermediate", "micro", "submicro"]);
  assert.equal(s.details.authorizedWaveContext.publicationRevision, 7);
  assert.equal(s.details.retiredHeadline.text, E22_V7.engine22WaveStrategy.tradeContextSummary.headline);
});

test("E22 revision is read, not hardcoded", () => {
  const s = buildTraderView(withE22(E22_V8, (w) => { w.authorizedWorkingStructure.publicationRevision = 12; })).sections.structure;
  assert.match(s.plainEnglish, /rev 12,/);
});

test("E22 stale authorized count is flagged", () => {
  const later = new Date(Date.parse(E22_V8.snapshotNow) + 40 * 60 * 1000).toISOString();
  const p = withE22(E22_V8, null, later);
  const s = buildTraderView(p).sections.structure;
  assert.equal(s.details.authorizedWaveContext.stale, true);
  assert.match(s.plainEnglish, /This count is stale \(published 40 min ago\)/);
});

test("E22 research never changes the verdict, pipeline or other sections; no execution/sizing fields", () => {
  const base = buildTraderView(withE22(E22_V8));
  const up = buildTraderView(withE22(E22_V8, (w) => {
    w.currentWavelength.ownerWaveRoadmap.micro = { activeWave: "W3", direction: "UP", stage: "W3_UP_CONFIRMED", completionConfirmed: true };
    w.authorizedWorkingStructure.degrees.micro = { ...w.authorizedWorkingStructure.degrees.micro, activeWave: "W3", stage: "W3_UP_ACTIVE", completionConfirmed: true };
  }));
  assert.equal(up.verdict.state, "NO_TRADE");
  assert.deepEqual(up.verdict, base.verdict);
  assert.deepEqual(up.pipeline, base.pipeline);
  assert.deepEqual(up.checklist, base.checklist);
  for (const k of ["location", "reaction", "participation", "permission"]) assert.deepEqual(up.sections[k], base.sections[k], k);
  const txt = JSON.stringify(up.sections.structure);
  assert.doesNotMatch(txt, /"(sizeMultiplier|paperAllowed|allowTrade|execute|placeOrder|ticket)"/);
});

test("E22 authorized missing -> RECOUNT_PENDING, research never promoted", () => {
  const s = buildTraderView(withE22(E22_V8, (w) => { delete w.authorizedWorkingStructure; })).sections.structure;
  assert.equal(s.state, "RECOUNT_PENDING");
  assert.equal(fact(s, "Micro"), "Unknown");
  assert.equal(fact(s, "Submicro"), "Unknown");
  assert.match(s.label, /recount pending/i);
});

test("E22 both missing -> UNKNOWN; research missing -> no research facts", () => {
  const unk = buildTraderView(withE22(E22_V8, (w) => { delete w.authorizedWorkingStructure; delete w.currentWavelength; })).sections.structure;
  assert.equal(unk.state, "UNKNOWN");
  assert.equal(unk.label, "Wave count unknown");
  const noRes = buildTraderView(withE22(E22_V8, (w) => { delete w.currentWavelength; })).sections.structure;
  assert.equal(noRes.state, "IN_SYNC");
  assert.equal(fact(noRes, "Primary (research)"), undefined);
});

test("E22 dual context keeps the payload under 20 KB", () => {
  assert.ok(Buffer.byteLength(JSON.stringify(buildTraderView(withE22(E22_V8)))) < 20 * 1024);
});

test("a 0 price upstream (not set) becomes null, never 0", () => {
  const p = live();
  delete node(p).engine26LocationCandidate.currentPrice;
  node(p).engine22WaveStrategy.currentPrice = 0;
  p.snapshot.emaPosture.tenMinute.close = null;
  const v = buildTraderView(p);
  assert.equal(v.price, null);
  assert.equal(v.checklist[1].done, false);
  assert.deepEqual(v.sections.structure.details.displayWarnings, []);
});

/* ---------------- Engine 3 explain block (display only) ---------------- */

const E3 = loadE22("live-2026-11-24T1339Z.engine3v5.json");
function withE3(mut) {
  const p = live();
  const r = node(p).confluence.context.reaction;
  r.engine3V5 = { ...r.engine3V5, ...clone(E3.engine3V5) };
  if (mut) mut(r);
  return p;
}

test("E3 explain (live 13:39Z): real waiting reason, observed sellers vs official NEUTRAL, checks, 5m bars", () => {
  const s = buildTraderView(withE3()).sections.reaction;
  const x = s.explain;
  assert.equal(s.status, "WAITING");
  assert.equal(x.officialDirection, "NEUTRAL");
  assert.equal(x.observedControl.side, "Sellers");
  assert.equal(x.observedControl.confidence, "GOOD");
  assert.deepEqual(x.observedControl.scores, { buyers: 0, sellers: 68, mixed: 22 });
  assert.equal(x.observedControl.diagnosticOnly, true);
  assert.equal(x.whyWaiting, "Sellers are in control (sellers 68 vs buyers 0), but the reaction quality is MIXED (40). Engine 3 only sets a new direction when quality is GOOD or STRONG.");
  assert.equal(x.stillNeeds, "Quality GOOD or STRONG while sellers keep control on completed 5-minute price action.");
  // the card itself is back to its original wording; the explain data stays in the payload
  assert.equal(s.waitingFor, "A rejection or a failed break at the zone edge, confirmed on a completed 5-minute bar.");
  assert.ok(x.ruleCodes.includes("FRESH_DIRECTION_REQUIRES_GOOD_OR_STRONG_QUALITY"));
  assert.deepEqual(x.checks.map((c) => c.done), [true, true, false, false]);
  assert.deepEqual(x.lastCompleted5m && [x.lastCompleted5m.time, x.lastCompleted5m.open, x.lastCompleted5m.high, x.lastCompleted5m.low, x.lastCompleted5m.close, x.lastCompleted5m.zoneRelation],
    ["2026-11-24T13:30:00.000Z", 7163.5, 7164.75, 7153, 7157.75, "INSIDE_ZONE"]);
  assert.equal(x.lastCompleted5m.stateMachineHandoffEligible, false);
  assert.equal(x.forming5m.time, "2026-11-24T13:35:00.000Z");
  assert.equal(x.v6Shadow, null);
  assert.deepEqual(s.facts.map((f) => f.label), ["Direction", "Quality", "Readiness"]);
  assert.equal(fact(s, "Quality"), "MIXED");
});

test("E3 explain never changes status, verdict or pipeline (even strong observed sellers)", () => {
  const base = buildTraderView(live());
  const strong = buildTraderView(withE3((r) => {
    r.engine3V5.evidence.priceAction.quality = "STRONG";
    r.engine3V5.evidence.priceAction.qualityScore = 95;
  }));
  assert.equal(strong.sections.reaction.status, "WAITING");
  assert.equal(strong.sections.reaction.state, "NEUTRAL");
  assert.deepEqual(strong.verdict, base.verdict);
  assert.deepEqual(strong.pipeline, base.pipeline);
  assert.equal(strong.sections.reaction.explain.checks[2].done, true);
  assert.equal(strong.sections.reaction.explain.checks[3].done, false);
});

test("E3 explain: SHORT set -> no waiting reason; zone not eligible; contested control", () => {
  const set = buildTraderView(withE3((r) => { r.engine3V5.canonical.canonical.direction = "SHORT"; })).sections.reaction;
  assert.equal(set.explain.whyWaiting, null);
  assert.equal(set.status, "READY");
  const noZone = buildTraderView(withE3((r) => { r.engine3V5.normalizedZoneInput.eligible = false; })).sections.reaction.explain;
  assert.match(noZone.whyWaiting, /no authorized Engine 26 zone/);
  const mixed = buildTraderView(withE3((r) => {
    r.engine3V5.evidence.priceAction.controlState = "MIXED_CONTROL";
    r.engine3V5.trace.stateMachine.reasonCodes = ["ENGINE3_V5_CANONICAL_DIRECTION_NEUTRAL"];
  })).sections.reaction.explain;
  assert.equal(mixed.whyWaiting, "Buyers and sellers are contested; neither side has control yet.");
});

test("E3 v6 shadow appears only when published, with no authority", () => {
  const v = buildTraderView(withE3((r) => {
    r.engine3V6Shadow = { canonical: { canonical: { direction: "SHORT", quality: "GOOD", canonicalSource: "V6_CONVICTION_SELLERS" } } };
  }));
  const x = v.sections.reaction.explain;
  assert.deepEqual(x.v6Shadow, { sourcePath: "strategies.intraday_scalp@10m.confluence.context.reaction.engine3V6Shadow", direction: "SHORT", reason: "V6_CONVICTION_SELLERS", quality: "GOOD", authority: "SHADOW_NO_AUTHORITY" });
  assert.equal(v.sections.reaction.state, "NEUTRAL"); // v5 still decides
  assert.equal(v.verdict.state, "NO_TRADE");
});

test("E3 direction history records changes only, newest first", () => {
  const snap = (dir, at) => { const p = withE3(); node(p).confluence.context.reaction.engine3V5.canonical.canonical.direction = dir; p.snapshot.now = at; return p.snapshot; };
  let h = null;
  h = updateEngine3DirectionHistory(h, snap("NEUTRAL", "2026-11-24T13:00:00Z"), { startedAt: "2026-11-24T12:59:00Z" });
  h = updateEngine3DirectionHistory(h, snap("NEUTRAL", "2026-11-24T13:03:00Z"));
  h = updateEngine3DirectionHistory(h, snap("SHORT", "2026-11-24T13:06:00Z"));
  h = updateEngine3DirectionHistory(h, snap("SHORT", "2026-11-24T13:06:00Z"));
  h = updateEngine3DirectionHistory(h, snap("NEUTRAL", "2026-11-24T13:09:00Z"));
  assert.deepEqual(h.entries.map((e) => `${e.from}->${e.to}@${e.at}`), [
    "SHORT->NEUTRAL@2026-11-24T13:09:00Z", "NEUTRAL->SHORT@2026-11-24T13:06:00Z", "null->NEUTRAL@2026-11-24T13:00:00Z"]);
  assert.equal(h.entries[2].firstObservation, true);
  const view = directionHistoryView(h);
  assert.equal(view.since, "2026-11-24T12:59:00Z");
  assert.match(view.note, /Lost on restart/);
});

test("route: direction history flows into reaction.explain across requests", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trader-view-"));
  const file = path.join(dir, "strategy-snapshot-es.json");
  const write = (d, at) => { const p = withE3(); node(p).confluence.context.reaction.engine3V5.canonical.canonical.direction = d; p.snapshot.now = at; fs.writeFileSync(file, JSON.stringify(p.snapshot)); };
  let t = Date.parse("2026-11-24T13:10:00Z");
  const { srv, base } = await startApp({ snapshotFile: file, getMeter: async () => input.meter, now: () => t });
  try {
    write("NEUTRAL", "2026-11-24T13:09:30Z");
    await fetch(`${base}/api/v1/trader-view?symbol=ES`);
    write("SHORT", "2026-11-24T13:12:30Z"); t += 3 * 60 * 1000;
    const v = await (await fetch(`${base}/api/v1/trader-view?symbol=ES`)).json();
    const h = v.sections.reaction.explain.directionHistory;
    assert.deepEqual(h.entries.map((e) => `${e.from}->${e.to}`), ["NEUTRAL->SHORT", "null->NEUTRAL"]);
    assert.match(h.recordedBy, /Engine 3 does not publish a history/);
  } finally {
    srv.close();
  }
});

test("payload with E22 V8 + E3 explain stays under 20 KB", () => {
  const p = withE3();
  node(p).engine22WaveStrategy = clone(E22_V8.engine22WaveStrategy);
  const bytes = Buffer.byteLength(JSON.stringify(buildTraderView(p)));
  assert.ok(bytes < 20 * 1024, `payload ${bytes} bytes`);
});

test("E3 source time comes from engine3V5.canonical.snapshotTime (was blank on the card)", () => {
  const s = buildTraderView(withE3((r) => { r.engine3V5.canonical.snapshotTime = "2026-11-24T13:39:20.000Z"; })).sections.reaction;
  assert.equal(s.sourceTimestamp, "2026-11-24T13:39:20.000Z");
});

test("E3 explain: contested control wins over the quality rule (live 13:57Z bug)", () => {
  const x = buildTraderView(withE3((r) => {
    r.engine3V5.evidence.priceAction.controlState = "CONTESTED";
    r.engine3V5.evidence.priceAction.sellerScore = 15;
    r.engine3V5.evidence.priceAction.mixedScore = 78;
    r.engine3V5.evidence.priceAction.qualityScore = 11;
    r.engine3V5.trace.stateMachine.reasonCodes = ["ENGINE3_V5_DIRECTIONAL_PRICE_ACTION_CONTROL_NOT_RESOLVED", "ENGINE3_V5_FRESH_DIRECTION_QUALITY_NOT_QUALIFIED", "ENGINE3_V5_CONTROL_CONTESTED"];
  })).sections.reaction.explain;
  assert.equal(x.whyWaiting, "Buyers and sellers are contested; neither side has control yet.");
  assert.doesNotMatch(x.whyWaiting, /Mixed are in control/);
});

/* ---------------- open Strategy 1 PAPER position (Dec 1 owner request) ---------------- */

function openTradeFixture(over = {}) {
  return {
    tradeId: "TRD-TEST-OPEN-1", strategyId: NODE, accountMode: "PAPER", status: "OPEN", direction: "LONG",
    entry: { time: "2026-12-01T03:01:04.879Z", price: 7352, qty: 3 },
    qty: { originalQty: 3, remainingQty: 3 },
    openingPlan: {
      officialStopPrice: 7306.75,
      officialTargets: [{ targetId: "T1", price: 7471.25 }, { targetId: "T2", price: 7513.25 }, { targetId: "T3", price: 7513.25 }],
    },
    events: [{ eventType: "ENTRY_FILLED", fillQuantity: 3 }],
    ...over,
  };
}

test("open PAPER trade: headline TRADE TAKEN, value, stop, and 3/4/6 stand down", () => {
  const p = live();
  const v = buildTraderView({ ...p, openTrade: openTradeFixture() });
  assert.equal(v.verdict.state, "IN_TRADE");
  assert.match(v.verdict.label, /^TRADE TAKEN — LONG 3 MES$/);
  assert.match(v.verdict.plainEnglish, /AZ/);
  assert.equal(v.position.contracts, 3);
  assert.equal(v.position.entryPrice, 7352);
  assert.equal(v.position.stop.price, 7306.75);
  if (v.price != null) {
    assert.equal(v.position.pointsOpen, Math.round((v.price - 7352) * 100) / 100);
    assert.equal(v.position.dollarsOpen, Math.round((v.price - 7352) * 3 * 5 * 100) / 100);
  }
  for (const k of ["reaction", "participation", "permission"]) {
    assert.equal(v.sections[k].status, "STAND_DOWN", k);
    assert.ok(v.sections[k].liveRead, `${k} keeps its live read`);
  }
  assert.equal(v.sections.location.status === "STAND_DOWN", false);
  assert.equal(v.checklistTitle, "Trade in progress");
  assert.equal(v.checklist[0].done, true);
  assert.deepEqual(v.authority, { displayOnly: true, noPermissionCreated: true, noExecution: true, finalPermission: "Engine 6" });
});

test("after P1 exits the stop shows the 50% profit lock; short P/L sign is correct", () => {
  const p = live();
  const t = openTradeFixture({ events: [{ eventType: "ENTRY_FILLED", fillQuantity: 3 }, { blockId: "BLOCK_1", fillQuantity: 1 }], qty: { originalQty: 3, remainingQty: 2 } });
  const v = buildTraderView({ ...p, openTrade: t });
  assert.equal(v.position.contracts, 2);
  assert.equal(v.position.stop.rule, "PROFIT_LOCK_50");
  assert.equal(v.position.targets[0].status, "HIT");
  const s = buildTraderView({ ...p, openTrade: openTradeFixture({ direction: "SHORT" }) });
  if (s.price != null) assert.equal(s.position.pointsOpen, Math.round((7352 - s.price) * 100) / 100);
});

test("closed, REAL, or missing trades never show as in-trade", () => {
  const p = live();
  for (const t of [null, openTradeFixture({ status: "CLOSED" }), openTradeFixture({ accountMode: "REAL" }), openTradeFixture({ qty: { remainingQty: 0 } })]) {
    const v = buildTraderView({ ...p, openTrade: t });
    assert.notEqual(v.verdict.state, "IN_TRADE");
    assert.equal(v.position, null);
    assert.equal(v.checklistTitle, "What turns this into a trade");
  }
});

test("route passes the open trade through and survives a journal error", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tv-open-"));
  const file = path.join(dir, "snap.json");
  const p = live();
  fs.writeFileSync(file, JSON.stringify(p.snapshot));
  const call = async (getOpenTrade) => {
    const app = express();
    app.use("/api/v1", createTraderViewRouter({ snapshotFile: file, getMeter: async () => p.meter, now: () => p.nowMs, getOpenTrade }));
    const srv = app.listen(0); await new Promise((r) => srv.once("listening", r));
    try { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/v1/trader-view`); return [r.status, await r.json()]; }
    finally { srv.close(); }
  };
  const [s1, j1] = await call(async () => openTradeFixture());
  assert.equal(s1, 200); assert.equal(j1.verdict.state, "IN_TRADE");
  const [s2, j2] = await call(async () => null);
  assert.equal(s2, 200); assert.notEqual(j2.verdict.state, "IN_TRADE");
});

/* ---------------- which Engine 3 is live (ENGINE3_V7_LIVE_ENABLED, PR #515) ---------------- */

test("Engine 3 source: v5 unless Engine 6 published engine3Source v7; v7 shows its reason line", () => {
  const p = live();
  const v5 = buildTraderView(p);
  assert.equal(v5.engine3Source, "v5");
  assert.equal(v5.engine3V7Live, null);
  assert.equal(buildTraderView({ snapshot: null }).engine3Source, "v5");
  const snap = structuredClone(p.snapshot);
  const node = snap.strategies[NODE];
  node.permission = { ...(node.permission || {}), paper: { ...(node.permission?.paper || {}), engine3Source: "v7", blockers: ["ENGINE4_V7_LIVE_NOT_CONFIRMED"],
    engine3V7Live: { approved: false, direction: "SHORT", grade: "A++", entryOk: "yes", heldCycles: 3, healthWarnings: [],
      v7Reason: "Decision: SHORT A++ path C (midline hold), held 3 cycles; entry OK" } } };
  const v7 = buildTraderView({ ...p, snapshot: snap });
  assert.equal(v7.engine3Source, "v7");
  assert.equal(v7.engine3V7Live.role, "LIVE");
  assert.equal(v7.engine3V7Live.reason, "Decision: SHORT A++ path C (midline hold), held 3 cycles; entry OK");
  assert.equal(v7.engine3V7Live.approved, false);
  assert.deepEqual(v7.engine3V7Live.blockers, ["ENGINE4_V7_LIVE_NOT_CONFIRMED"]);
  // A stray field without the live block is not treated as v7.
  node.permission.paper = { engine3Source: "v7" };
  assert.equal(buildTraderView({ ...p, snapshot: snap }).engine3Source, "v5");
  // Display only: the rest of the view does not change.
  const { engine3Source: a, engine3V7Live: b, generatedAt: g1, ...rest5 } = v5;
  const plain = buildTraderView(p);
  const { engine3Source: c, engine3V7Live: d, generatedAt: g2, ...restPlain } = plain;
  assert.deepEqual(rest5, restPlain);
  void a; void b; void c; void d; void g1; void g2;
});


/* ---------------- Engine 26A location v3 card (owner wording Dec 3) ---------------- */

function withV3(v3) {
  const p = live();
  node(p).engine26Location = { engine: "engine26.location.v3", reasonCodes: [], ...v3 };
  return p;
}
const ZA = { id: "E26Z-A", lo: 7420.25, hi: 7445.25, mid: 7432.75, width: 25, bufferPts: 3.75 };
const ZB = { id: "E26Z-B", lo: 7325.25, hi: 7378.5, mid: 7351.88, width: 53.25, bufferPts: 7.99 };

test("Engine 26 v3 card: alarm on -> GO, Engines 3, 4 & 6 working (not a trade permission)", () => {
  const v = buildTraderView(withV3({ alarm: true, state: "IN_BUFFER", price: 7418, visitId: "E26V-x", zones: [{ ...ZA, state: "IN_BUFFER", approachSide: "BELOW" }] }));
  const s = v.sections.location;
  assert.equal(s.sourceEngine, "Engine 26");
  assert.equal(s.status, "READY");
  assert.equal(s.label, "GO — Engines 3, 4 & 6 working");
  assert.match(s.plainEnglish, /Engine 6 decides if a trade can go/);
  assert.ok(s.facts.some((f) => f.label === "Zone" && f.value.startsWith("7,420.25–7,445.25")));
  assert.equal(s.details.noDirection, true);
  assert.equal(v.sections.permission.label === "GO — Engines 3, 4 & 6 working", false);
});

test("Engine 26 v3 card: alarm off -> WAIT with nearest zones and buffer distance", () => {
  const v = buildTraderView(withV3({
    alarm: false, state: "AWAY", price: 7407.5, zones: [],
    nearestAbove: { ...ZA, state: "AWAY", approachSide: "BELOW" },
    nearestBelow: { ...ZB, state: "AWAY", approachSide: "ABOVE" },
  }));
  const s = v.sections.location;
  assert.equal(s.status, "WAITING");
  assert.equal(s.label, "WAIT — not at a zone");
  const above = s.facts.find((f) => f.label === "Nearest above").value;
  assert.match(above, /7,420\.25–7,445\.25 · buffer starts 7,416\.50 \(9\.00 pts away\)/);
  assert.match(s.facts.find((f) => f.label === "Nearest below").value, /buffer starts 7,386\.49/);
});

test("Engine 26 card without v3 (flag off) is unchanged", () => {
  const base = buildTraderView(live());
  const p = live(); delete node(p).engine26Location;
  assert.deepEqual(buildTraderView(p).sections.location, base.sections.location);
});

test("Engine 26 v3 card, midline zones ON: GO in the reading area, WAIT shows where each reading area starts", () => {
  const go = buildTraderView(withV3({
    midlineZones: true, alarm: true, state: "IN_READ_BAND", price: 7314,
    zones: [{ id: "E26Z-A", lo: 7268, hi: 7308, mid: 7288, midline: 7288, bufferPts: 6, state: "IN_READ_BAND",
      tradeZone: { low: 7268, high: 7308 }, readBand: { low: 7258, high: 7318 } }],
  })).sections.location;
  assert.equal(go.label, "GO — Engines 3, 4 & 6 working");
  assert.match(go.plainEnglish, /reading area \(midline ± 30\)/);
  assert.match(go.facts[0].value, /trading 7,268\.00–7,308\.00 · reading 7,258\.00–7,318\.00/);
  const wait = buildTraderView(withV3({
    midlineZones: true, alarm: false, state: "AWAY", price: 7321, zones: [],
    nearestAbove: { lo: 7335.25, hi: 7373.25, midline: 7354.25, readBand: { low: 7324.25, high: 7384.25 } },
  })).sections.location;
  assert.match(wait.facts.find((f) => f.label === "Nearest above").value, /reading area starts 7,324\.25 \(3\.25 pts away\)/);
});
