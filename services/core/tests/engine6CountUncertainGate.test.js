// Issue #668: Engine 6 COUNT_UNCERTAIN gate (Rule C1). Synthetic fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { isLockedEngine6PaperPackageValid } from "../logic/engine26/strategy1/buildEngine26BPipeline.js";
import { buildEngine27StrategyDecision } from "../logic/engine27/buildStrategyDecision.js";
import {
  COUNT_UNCERTAIN,
  ENGINE22_COUNT_GATE_MAX_AGE_MS,
  ENGINE22_COUNT_GATE_STATUS_PATH,
  ENGINE6_COUNT_GATE_CONFIG,
  ENGINE6_COUNT_GATE_FLAG,
  ENGINE6_COUNT_GATE_SKIP_SCHEMA,
  annotateEngine6ShadowWithCountGate,
  applyEngine6CountGate,
  enforceEngine6CountGateOnFinalPermission,
  countGateSkipDate,
  engine6CountGateEnabled,
  readCountGateSkips,
  readEngine22CountStatus,
  recordCountGateSkip,
  resetCountGateEpisodeState,
  selectEngine6CountGatePermission,
} from "../logic/engine6/countUncertainGate.js";

const sha = (v) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const T = Date.parse("2026-12-07T21:30:00.000Z");
const M = 60 * 1000;
const ON = { [ENGINE6_COUNT_GATE_FLAG]: "YES" };
const OFF = {};
const noSkip = () => ({ written: false });

// Synthetic Engine 6 PAPER permission objects (shape of buildEngine6PaperPermission / the v7 live gate).
function approved(direction = "LONG", extra = {}) {
  return {
    engine: "engine6.paperPermission.synthetic",
    symbol: "ES", strategyId: "intraday_scalp@10m", laneId: "minute",
    decision: "FAST_INTRADAY_PAPER_ALLOW", allowed: true, paperAllowed: true, planningAllowed: true,
    ticketAllowed: false, permissionState: "FAST_INTRADAY_PAPER_ALLOW", intradayPaperLane: true,
    fastIntradayPaperAllow: true, standardPaperAllow: false, direction,
    paperLongAllowed: direction === "LONG", paperShortAllowed: direction === "SHORT",
    engine15FastLaneExcluded: true, grade: "A", targetPoints: 12,
    setupClass: "NEGOTIATED_ZONE_ROTATION", candidateId: "CAND-1", zoneId: "ZONE-1",
    realExecutionAllowed: false, executable: false, brokerExecutionAllowed: false, schwabExecutionAllowed: false,
    blockers: [], warnings: [], reasonCodes: ["FAST_INTRADAY_PAPER_ALLOW", "PAPER_ONLY_NO_REAL_EXECUTION"],
    ...extra,
  };
}
function waiting(extra = {}) {
  return {
    ...approved("NONE"), decision: "PAPER_STAND_DOWN", allowed: false, paperAllowed: false, planningAllowed: false,
    permissionState: "ENGINE3_V7_LIVE_STAND_DOWN", intradayPaperLane: false, fastIntradayPaperAllow: false,
    paperLongAllowed: false, paperShortAllowed: false, blockers: ["ENGINE3_V7_NOT_HELD"],
    reasonCodes: ["ENGINE3_V7_LIVE_STAND_DOWN"], ...extra,
  };
}
const FIXTURES = {
  "approved-long": () => approved("LONG"),
  "approved-short": () => approved("SHORT"),
  "scale-in-long": () => approved("LONG", { candidateId: "CAND-2", reasonCodes: ["FAST_INTRADAY_PAPER_ALLOW", "OPEN_TRADE_SAME_DIRECTION"] }),
  "wait": () => waiting(),
  "null": () => null,
};
// sha256(JSON.stringify(fixture)) of each synthetic input above, pinned. With the switch OFF
// (and ON + OK) the gate must return these exact bytes (and the same object).
const GOLDEN = {
  "approved-long": "051af19f249a484dfb10c0b19a0d78faaf1ed2fb40387b4956841f1c77627216",
  "approved-short": "b9166ed795c3d3933c740645615ea965b8ab2e52de55deff1248344d41447114",
  "scale-in-long": "931d9bfbd283b5b6553d9d2a2606b4fe901703feb3e293655804af8e1b421381",
  "wait": "55b21876fecd2594c65cc9d38ef6a0b38b9372379371f579281301422033862f",
  "null": "74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b",
};

const wave = (status, { publishedAtUtc = new Date(T - 2 * M).toISOString(), dataAgeSec = 30, ...more } = {}) => ({
  state: "SYNTHETIC",
  countGate: { status, publishedAtUtc, dataAgeSec, reason: status === "KILLED" ? "10m close below kill line" : null,
    degree: status === "KILLED" ? "minute" : null, killLine: status === "KILLED" ? 6982.5 : null,
    killTime: status === "KILLED" ? "2026-12-07T20:10:00.000Z" : null, ...more },
});
const OK_WAVE = wave("OK");
const BLOCK_CASES = {
  killed: wave("KILLED"),
  unknown: wave("UNKNOWN"),
  "missing-wave": null,
  "missing-countGate": { state: "SYNTHETIC" },
  "missing-status": wave(undefined),
  "garbage-status": wave("MAYBE"),
  "lowercase-ok": wave("ok"),
  "number-status": wave(1),
  "stale-ok": wave("OK", { publishedAtUtc: new Date(T - 21 * M).toISOString(), dataAgeSec: 0 }),
  "ok-no-published-at": wave("OK", { publishedAtUtc: null }),
  "ok-future-published-at": wave("OK", { publishedAtUtc: new Date(T + 5 * M).toISOString() }),
  "stale-by-data-age": wave("OK", { publishedAtUtc: new Date(T - 15 * M).toISOString(), dataAgeSec: 6 * 60 }),
  "stale-overnight-old-bar": wave("OK", { publishedAtUtc: new Date(T).toISOString(), dataAgeSec: 21 * 60 }),
  "stale-bar-close-republished": wave("OK", { publishedAtUtc: new Date(T).toISOString(), dataAgeSec: 0,
    lastClosed10mBarCloseUtc: new Date(T - 25 * M).toISOString() }),
  "future-bar-close": wave("OK", { lastClosed10mBarCloseUtc: new Date(T + 10 * M).toISOString() }),
  "bad-bar-close": wave("OK", { lastClosed10mBarCloseUtc: "yesterday" }),
  "ok-missing-age": wave("OK", { dataAgeSec: null }),
  "ok-bad-data-age": wave("OK", { dataAgeSec: "x" }),
  "ok-negative-data-age": wave("OK", { dataAgeSec: -5 }),
  "killed-old-still-killed": wave("KILLED", { publishedAtUtc: new Date(T - 600 * M).toISOString() }),
  "unknown-contract-mismatch": wave("UNKNOWN", { reasons: ["CONTRACT_MISMATCH"] }),
  "countGate-not-object": { countGate: "OK" },
};

const gate = (permission, engine22WaveStrategy, env = ON, nowMs = T) =>
  selectEngine6CountGatePermission({ env, permission, engine22WaveStrategy, nowMs, price: 7250.25, recordSkip: noSkip });

test("flag parsing: default OFF, explicit yes/true/on/1 only", () => {
  assert.equal(engine6CountGateEnabled({}), false);
  for (const v of ["", "NO", "off", "0", "y", "enabled"]) assert.equal(engine6CountGateEnabled({ [ENGINE6_COUNT_GATE_FLAG]: v }), false, v);
  for (const v of ["YES", "yes", "true", "ON", "1", " on "]) assert.equal(engine6CountGateEnabled({ [ENGINE6_COUNT_GATE_FLAG]: v }), true, v);
});

test("path and max age live in single named constants", () => {
  assert.equal(ENGINE22_COUNT_GATE_STATUS_PATH, "engine22WaveStrategy.countGate.status");
  assert.equal(ENGINE6_COUNT_GATE_CONFIG.statusPath, ENGINE22_COUNT_GATE_STATUS_PATH);
  assert.equal(ENGINE22_COUNT_GATE_MAX_AGE_MS, 20 * M);
  assert.equal(ENGINE6_COUNT_GATE_CONFIG.maxAgeMs, ENGINE22_COUNT_GATE_MAX_AGE_MS);
  const src = fs.readFileSync(new URL("../logic/engine6/countUncertainGate.js", import.meta.url), "utf8");
  assert.equal(src.match(/countGate\.status/g).length, 1, "the path string appears once");
});

test("switch OFF: output byte-identical (golden) and the same object, whatever Engine 22 says", () => {
  for (const [name, f] of Object.entries(FIXTURES)) {
    assert.equal(sha(f()), GOLDEN[name], `fixture drift ${name}`);
    for (const w of [OK_WAVE, ...Object.values(BLOCK_CASES)]) {
      const input = f();
      const out = gate(input, w, OFF);
      assert.equal(out, input, `${name}: same reference`);
      assert.equal(sha(out), GOLDEN[name], `${name}: golden`);
    }
  }
});

test("switch ON + OK: byte-identical to OFF, same object", () => {
  for (const [name, f] of Object.entries(FIXTURES)) {
    const input = f();
    const out = gate(input, OK_WAVE);
    assert.equal(out, input, name);
    assert.equal(sha(out), GOLDEN[name], name);
    assert.equal(JSON.stringify(out), JSON.stringify(gate(f(), OK_WAVE, OFF)), name);
  }
  // Evidence 19 min old (newest closed 10m bar), published now: still inside the 20 min bound.
  const okOldBars = wave("OK", { publishedAtUtc: new Date(T).toISOString(), dataAgeSec: 19 * 60 });
  const p = approved("LONG");
  assert.equal(gate(p, okOldBars), p);
  // Edge of the 20-minute window is still fresh.
  const edge = wave("OK", { publishedAtUtc: new Date(T - 20 * M).toISOString(), dataAgeSec: 0 });
  const edgeBar = wave("OK", { publishedAtUtc: new Date(T).toISOString(), lastClosed10mBarCloseUtc: new Date(T - 20 * M).toISOString() });
  const q = approved("LONG");
  assert.equal(gate(q, edgeBar), q);
  const input = approved("SHORT");
  assert.equal(gate(input, edge), input);
});

test("switch ON + KILLED / UNKNOWN / missing / garbage / stale: no new LONG, no new SHORT, reason COUNT_UNCERTAIN", () => {
  for (const [caseName, w] of Object.entries(BLOCK_CASES)) {
    for (const dir of ["LONG", "SHORT"]) {
      const input = approved(dir);
      const before = JSON.stringify(input);
      const out = gate(input, w);
      assert.notEqual(out, input, caseName);
      assert.equal(JSON.stringify(input), before, `${caseName}: input not mutated`);
      for (const k of ["allowed", "paperAllowed", "planningAllowed", "ticketAllowed", "intradayPaperLane",
        "fastIntradayPaperAllow", "standardPaperAllow", "paperLongAllowed", "paperShortAllowed",
        "executable", "realExecutionAllowed", "brokerExecutionAllowed", "schwabExecutionAllowed"]) {
        assert.equal(out[k], false, `${caseName} ${dir} ${k}`);
      }
      assert.equal(out.decision, "PAPER_STAND_DOWN");
      assert.equal(out.direction, "NONE");
      assert.equal(out.reason, COUNT_UNCERTAIN);
      assert.ok(out.blockers.includes(COUNT_UNCERTAIN));
      assert.ok(out.reasonCodes.includes(COUNT_UNCERTAIN));
      assert.equal(out.countGate.wouldHaveAllowed, true);
      assert.equal(out.countGate.wouldHaveDirection, dir);
      assert.notEqual(out.countGate.status, "OK");
      // Fast-lane routing and identity are kept so the snapshot reports an Engine 6 STAND_DOWN.
      assert.equal(out.engine15FastLaneExcluded, true);
      assert.equal(out.candidateId, input.candidateId);
    }
  }
  const k = gate(approved("LONG"), BLOCK_CASES.killed).countGate;
  assert.deepEqual([k.status, k.degree, k.killLine, k.killTime], ["KILLED", "minute", 6982.5, "2026-12-07T20:10:00.000Z"]);
  assert.equal(gate(approved(), BLOCK_CASES["stale-ok"]).countGate.statusProblem, "STALE");
  assert.equal(gate(approved(), BLOCK_CASES["stale-bar-close-republished"]).countGate.statusProblem, "STALE");
  assert.equal(gate(approved(), BLOCK_CASES["ok-missing-age"]).countGate.statusProblem, "EVIDENCE_AGE_MISSING");
  assert.equal(gate(approved(), BLOCK_CASES["future-bar-close"]).countGate.statusProblem, "EVIDENCE_TIME_IN_FUTURE");
  assert.equal(gate(approved(), BLOCK_CASES["killed-old-still-killed"]).countGate.status, "KILLED");
  assert.equal(gate(approved(), BLOCK_CASES["garbage-status"]).countGate.statusProblem, "STATUS_UNRECOGNIZED");
  assert.equal(gate(approved(), BLOCK_CASES["missing-wave"]).countGate.statusProblem, "STATUS_MISSING");
});

test("display fields from the engine22.countGate.v1 shape (reasons, degreesChecked)", () => {
  const w = { countGate: { schema: "engine22.countGate.v1", status: "KILLED", reasons: ["MINUTE_KILLED"], label: "Count gate KILLED: minute",
    publishedAtUtc: new Date(T - M).toISOString(), dataAgeSec: 120,
    degreesChecked: [{ degree: "minor", state: "OK", killLine: 6899 }, { degree: "minute", state: "KILLED", killLine: 6982.5, killedAtUtc: "2026-12-07T20:10:00Z" }] } };
  const g = gate(approved("SHORT"), w).countGate;
  assert.deepEqual([g.status, g.reason, g.degree, g.killLine, g.killTime, g.dataAgeSec],
    ["KILLED", "Count gate KILLED: minute", "minute", 6982.5, "2026-12-07T20:10:00Z", 120]);
});

test("scale-in is a new approval: blocked while the count is uncertain", () => {
  const out = gate(FIXTURES["scale-in-long"](), BLOCK_CASES.killed);
  assert.equal(out.allowed, false);
  assert.equal(out.paperLongAllowed, false);
  assert.equal(out.reason, COUNT_UNCERTAIN);
});

test("a WAIT / blocked input is never turned into an allow (same object back)", () => {
  for (const w of [OK_WAVE, ...Object.values(BLOCK_CASES)]) {
    const input = waiting();
    const out = gate(input, w);
    assert.equal(out, input);
    assert.equal(out.allowed, false);
    assert.equal(gate(null, w), null);
    assert.equal(gate(undefined, w), undefined);
  }
});

test("point in time: freshness is judged at the decision time only", () => {
  const w = wave("OK", { publishedAtUtc: new Date(T).toISOString(), dataAgeSec: 0 });
  // Published at T: at T-5min it is a future record (not yet available) -> UNKNOWN.
  assert.equal(readEngine22CountStatus({ engine22WaveStrategy: w, nowMs: T - 5 * M }).effectiveStatus, "UNKNOWN");
  assert.equal(readEngine22CountStatus({ engine22WaveStrategy: w, nowMs: T - 5 * M }).statusProblem, "PUBLISHED_AT_IN_FUTURE");
  assert.equal(readEngine22CountStatus({ engine22WaveStrategy: w, nowMs: T }).effectiveStatus, "OK");
  assert.equal(readEngine22CountStatus({ engine22WaveStrategy: w, nowMs: T + 20 * M }).effectiveStatus, "OK");
  assert.equal(readEngine22CountStatus({ engine22WaveStrategy: w, nowMs: T + 20 * M + 1 }).effectiveStatus, "UNKNOWN");
  assert.equal(readEngine22CountStatus({ engine22WaveStrategy: w, nowMs: null }).effectiveStatus, "UNKNOWN");
  // Same input, same decision time -> same output (no wall clock inside the decision).
  assert.equal(JSON.stringify(gate(approved(), BLOCK_CASES.killed)), JSON.stringify(gate(approved(), BLOCK_CASES.killed)));
});

test("skip log: one record per blocked approval episode, durable outside Replay", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e6-count-gate-"));
  const logs = [];
  const opts = (nowMs) => ({ nowMs, dir, logger: (l) => logs.push(l) });
  const run = (perm, w, nowMs) => recordCountGateSkip(applyEngine6CountGate({ permission: perm, engine22WaveStrategy: w, nowMs, price: 7250.25 }), opts(nowMs));
  resetCountGateEpisodeState();
  try {
    // Episode 1: LONG on CAND-1, blocked on both Engine 6 passes and the next 3 cycles.
    assert.equal(run(approved("LONG"), BLOCK_CASES.killed, T).written, true);
    assert.equal(run(approved("LONG"), BLOCK_CASES.killed, T).written, false);
    for (let i = 1; i <= 3; i++) assert.equal(run(approved("LONG"), BLOCK_CASES.killed, T + i * 3 * M).written, false);
    // WAIT cycles are not approvals: nothing written.
    assert.equal(run(waiting(), BLOCK_CASES.killed, T + 10 * M).written, false);
    // Episode 2: SHORT approval on another candidate.
    assert.equal(run(approved("SHORT", { candidateId: "CAND-9" }), BLOCK_CASES.unknown, T + 12 * M).written, true);
    // The first LONG again later the same day, same Engine 22 revision: same episode.
    assert.equal(run(approved("LONG"), BLOCK_CASES.killed, T + 60 * M).written, false);

    const recs = readCountGateSkips(countGateSkipDate(new Date(T).toISOString()), { dir });
    assert.equal(recs.length, 2);
    assert.equal(logs.length, 2);
    const r = recs[0];
    assert.equal(r.schema, ENGINE6_COUNT_GATE_SKIP_SCHEMA);
    assert.equal(r.direction, "LONG");
    assert.equal(r.price, 7250.25);
    assert.equal(r.candidateId, "CAND-1");
    assert.equal(r.zoneId, "ZONE-1");
    assert.equal(r.evaluatedAtUtc, new Date(T).toISOString());
    assert.deepEqual([r.engine22.status, r.engine22.degree, r.engine22.killLine], ["KILLED", "minute", 6982.5]);
    assert.equal(recs[1].direction, "SHORT");
    assert.equal(recs[1].engine22.status, "UNKNOWN");

    // New process: every key already in today's file is known, not just the last line.
    resetCountGateEpisodeState();
    assert.equal(run(approved("LONG"), BLOCK_CASES.killed, T + 63 * M).written, false, "first key (not the last line)");
    assert.equal(run(approved("SHORT", { candidateId: "CAND-9" }), BLOCK_CASES.unknown, T + 63 * M).written, false);
    assert.equal(readCountGateSkips(countGateSkipDate(new Date(T).toISOString()), { dir }).length, 2);

    // A new Engine 22 status revision (statusSinceUtc) is a new episode for the same candidate.
    const rev2 = wave("KILLED", { publishedAtUtc: new Date(T + 63 * M).toISOString(), statusSinceUtc: "2026-12-07T22:30:00Z" });
    assert.equal(run(approved("LONG"), rev2, T + 63 * M + 1000).written, true);
    assert.equal(run(approved("LONG"), rev2, T + 63 * M + 2000).written, false);
    assert.equal(readCountGateSkips(countGateSkipDate(new Date(T).toISOString()), { dir }).at(-1).engine22.statusSinceUtc, "2026-12-07T22:30:00Z");
    // An approval that goes through (OK) writes nothing.
    const freshOk = wave("OK", { publishedAtUtc: new Date(T + 63 * M).toISOString() });
    assert.equal(run(approved("LONG"), freshOk, T + 64 * M).reason, "NOT_BLOCKED");
  } finally {
    resetCountGateEpisodeState();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("skip log failures never break the gate", () => {
  resetCountGateEpisodeState();
  const result = applyEngine6CountGate({ permission: approved(), engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T });
  const r = recordCountGateSkip(result, { nowMs: T, dir: "/nonexistent", writer: () => { throw new Error("disk"); } });
  assert.equal(r.written, false);
  const out = selectEngine6CountGatePermission({ env: ON, permission: approved(), engine22WaveStrategy: BLOCK_CASES.killed,
    nowMs: T, recordSkip: () => { throw new Error("boom"); } });
  assert.equal(out.allowed, false);
  resetCountGateEpisodeState();
});

test("skip log directory is outside the Replay retention tree", async () => {
  const { DEFAULT_ENGINE6_COUNT_GATE_SKIP_LOG_DIR, countGateSkipLogDir } = await import("../logic/engine6/countUncertainGate.js");
  assert.ok(!DEFAULT_ENGINE6_COUNT_GATE_SKIP_LOG_DIR.includes("/replay/"));
  assert.equal(countGateSkipLogDir({ ENGINE6_COUNT_GATE_SKIP_LOG_DIR: "/tmp/x" }), "/tmp/x");
});

test("snapshot wiring: one call, right after selectEngine6PaperPermission, wrapping it", () => {
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  assert.equal(src.match(/selectEngine6CountGatePermission\(\{/g).length, 1);
  assert.equal(src.match(/selectEngine6PaperPermission\(\{/g).length, 1);
  assert.ok(/const engine6PaperPermission =\s*selectEngine6CountGatePermission\(\{\s*env: process\.env,\s*permission: selectEngine6PaperPermission\(\{\s*env: process\.env,\s*built: engine6PaperPermissionBuilt,\s*confluence,\s*engine26LocationCandidate,\s*\}\),\s*engine22WaveStrategy,/.test(src));
  // Final word: after the approved-permission lock, before Engine 26B / ticket suppression.
  const lockAt = src.indexOf("applyEngine6ApprovedPaperPermissionLock(recalculatedPermission);");
  const enforceAt = src.indexOf("enforceEngine6CountGateOnFinalPermission({", lockAt);
  assert.ok(lockAt > 0 && enforceAt > lockAt);
  assert.equal(src.match(/enforceEngine6CountGateOnFinalPermission\(\{/g).length, 2, "raw + final");
  assert.ok(src.indexOf("if (finalPermission?.paper?.allowed !== true) {", enforceAt) > enforceAt);
  assert.ok(src.indexOf("buildEngine26BPipeline({", enforceAt) > enforceAt);
  assert.ok(src.indexOf("scalp.engine8PaperOrder =") > enforceAt);
  assert.equal(src.lastIndexOf("applyEngine6ApprovedPaperPermissionLock(", src.indexOf("buildEngine26BPipeline({", enforceAt)), lockAt, "no lock applied after the final enforcement");
  // The gate stays out of Engine 8, 7B and the Engine 3 live gate.
  for (const f of ["../jobs/autoExecuteCanonicalPaperTrade.js", "../jobs/autoManageCanonicalPaperLifecycle.js", "../logic/engine6/engine3V7LiveGate.js"]) {
    assert.ok(!fs.readFileSync(new URL(f, import.meta.url), "utf8").includes("countUncertainGate"), f);
  }
});

// ---------------------------------------------------------------- the lock cannot resurrect a GO
// The real lock helpers, taken from buildStrategySnapshot.js (that file runs the builder on import).
function realLockHelpers() {
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  const a = src.indexOf("let engine6ApprovedPaperPermissionLock = null;");
  const b = src.indexOf("let finalPermissionRaw =", a);
  assert.ok(a > 0 && b > a);
  const body = src.slice(a, b) + "\nreturn { rememberEngine6ApprovedPaperPermission, applyEngine6ApprovedPaperPermissionLock };";
  return new Function("nowIso", body)(() => "2026-12-07T21:30:00.000Z");
}
// Top-level Strategy 1 permission as the fast-lane path publishes it.
const topLevel = (paper) => ({
  engine: "engine6.finalFromEngine15.v1", permission: paper?.allowed === true ? "REDUCE" : "STAND_DOWN",
  sizeMultiplier: paper?.allowed === true ? 0.5 : 0, executable: false, watchOnly: paper?.allowed !== true,
  setupEligible: paper?.allowed === true, direction: paper?.direction ?? "NONE", authority: "Engine 6 Fast Lane",
  paper, reasonCodes: ["ENGINE6_FAST_LANE_PERMISSION_AUTHORITY"],
});
// processStrategy order: pass 1 (gated) -> remember -> final recalc (gated) -> remember -> lock -> final enforce.
function cycle({ pass1Wave, finalWave, finalPaper = approved("LONG"), env = ON }) {
  const { rememberEngine6ApprovedPaperPermission: remember, applyEngine6ApprovedPaperPermissionLock: lock } = realLockHelpers();
  const p1 = topLevel(gate(approved("LONG"), pass1Wave, env));
  remember(p1);
  const recalculated = topLevel(gate(finalPaper, finalWave, env, T + 2000));
  remember(recalculated);
  const locked = lock(recalculated);
  const final = enforceEngine6CountGateOnFinalPermission({ env, permission: locked, engine22WaveStrategy: finalWave,
    nowMs: T + 2500, recordSkip: noSkip });
  return { p1, locked, final };
}

test("lock restore: a KILLED / UNKNOWN count cannot be overridden by the approved-permission lock", () => {
  // Pass 1 sees OK (lock recorded); by the final recalculation the status is KILLED / stale.
  // The real lock restores FAST_INTRADAY_PAPER_ALLOW; the final enforcement takes it away again.
  for (const finalWave of [BLOCK_CASES.killed, BLOCK_CASES.unknown, BLOCK_CASES["missing-countGate"], BLOCK_CASES["stale-ok"]]) {
    const { locked, final } = cycle({ pass1Wave: OK_WAVE, finalWave, finalPaper: waiting() });
    assert.equal(locked.paper.allowed, true, "the lock really restores a GO");
    assert.equal(final.paper.allowed, false);
    assert.equal(final.paper.paperAllowed, false);
    assert.equal(final.paper.decision, "PAPER_STAND_DOWN");
    assert.equal(final.paper.reason, COUNT_UNCERTAIN);
    assert.equal(final.permission, "STAND_DOWN");
    assert.equal(final.sizeMultiplier, 0);
    assert.equal(final.executable, false);
    assert.equal(final.setupEligible, false);
    assert.equal(final.direction, "NONE");
    // The real Engine 26B package check (Engine 26B -> Engine 7/9 -> Engine 8): restored lock is valid, final is not.
    assert.equal(isLockedEngine6PaperPackageValid(locked), true);
    assert.equal(isLockedEngine6PaperPackageValid(final), false);
    assert.equal(buildEngine27StrategyDecision({ lane: { laneId: "minute" }, sourceStrategy: { permission: final } }).permissionContext.engine6Allowed, false);
  }
  // KILLED on both passes: nothing approved, nothing locked, final denied.
  const both = cycle({ pass1Wave: BLOCK_CASES.killed, finalWave: BLOCK_CASES.killed });
  assert.equal(both.p1.paper.allowed, false);
  assert.equal(both.locked.paper.allowed, false);
  assert.ok(!(both.locked.paper.reasonCodes || []).includes("ENGINE6_APPROVED_PERMISSION_LOCK_ACTIVE"));
  assert.equal(both.final.permission, "STAND_DOWN");
});

test("lock path with switch OFF or count OK: final permission is the same object (baseline)", () => {
  for (const [env, w] of [[OFF, BLOCK_CASES.killed], [ON, OK_WAVE]]) {
    const { locked, final } = cycle({ pass1Wave: w, finalWave: w, env });
    assert.equal(final, locked);
    assert.equal(final.paper.allowed, true);
  }
  // Enforcement on a non-approving final permission returns it unchanged.
  const wait = topLevel(waiting());
  assert.equal(enforceEngine6CountGateOnFinalPermission({ env: ON, permission: wait, engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T, recordSkip: noSkip }), wait);
  assert.equal(enforceEngine6CountGateOnFinalPermission({ env: ON, permission: null, engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T }), null);
});

test("open trades are not touched: the gate only reads/changes the new-entry permission object", () => {
  const src = fs.readFileSync(new URL("../logic/engine6/countUncertainGate.js", import.meta.url), "utf8")
    .split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"); // code only, not comments
  for (const word of ["stopPrice", "breakeven", "profitLock", "engine9", "engine8", "closeTrade", "fetch(", "placeOrder"]) {
    assert.ok(!src.includes(word), word);
  }
});

test("fast 1m trigger + 3m cron overlap: same inputs give the same decision and one skip record", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e6-count-gate-overlap-"));
  resetCountGateEpisodeState();
  try {
    const a = applyEngine6CountGate({ permission: approved("SHORT"), engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T, price: 7250 });
    const b = applyEngine6CountGate({ permission: approved("SHORT"), engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T, price: 7250 });
    assert.equal(JSON.stringify(a.permission), JSON.stringify(b.permission));
    let n = 0;
    for (const [r, t] of [[a, T], [b, T + 30 * 1000], [a, T + 60 * 1000]]) n += recordCountGateSkip(r, { nowMs: t, dir, logger: () => {} }).written ? 1 : 0;
    // Separate processes (each snapshot run starts fresh): the day file seeds the episode.
    resetCountGateEpisodeState();
    n += recordCountGateSkip(b, { nowMs: T + 90 * 1000, dir, logger: () => {} }).written ? 1 : 0;
    assert.equal(n, 1);
  } finally {
    resetCountGateEpisodeState();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("immediate shadow: switch ON labels it pre-count-gate; OFF returns the same object", () => {
  const shadow = { schema: "engine6.immediateShadow.synthetic", decision: "WOULD_ALLOW" };
  assert.equal(annotateEngine6ShadowWithCountGate({ env: OFF, shadow, officialPaper: null }), shadow);
  const blockedPaper = gate(approved(), BLOCK_CASES.killed);
  const out = annotateEngine6ShadowWithCountGate({ env: ON, shadow, officialPaper: blockedPaper });
  assert.equal(out.decision, "WOULD_ALLOW");
  assert.equal(out.countGate.shadowIsPreCountGate, true);
  assert.equal(out.countGate.officialBlockedByCountGate, true);
  assert.equal(out.countGate.status, "KILLED");
});

test("rollback: switching OFF again restores baseline bytes (no leftover restriction)", () => {
  const input = approved("LONG");
  assert.notEqual(gate(input, BLOCK_CASES.killed, ON), input);
  const back = gate(input, BLOCK_CASES.killed, OFF);
  assert.equal(back, input);
  assert.equal(sha(back), GOLDEN["approved-long"]);
});

test("skip log size cap: past the day cap nothing more is written; the block is unchanged", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e6-count-gate-cap-"));
  resetCountGateEpisodeState();
  const logs = [];
  const config = { ...ENGINE6_COUNT_GATE_CONFIG, maxSkipRecordsPerDay: 2 };
  try {
    const out = [];
    for (let i = 0; i < 4; i++) {
      const r = applyEngine6CountGate({ permission: approved("LONG", { candidateId: `C${i}` }), engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T });
      assert.equal(r.permission.allowed, false);
      out.push(recordCountGateSkip(r, { nowMs: T, dir, config, logger: (l) => logs.push(l) }).reason);
    }
    assert.deepEqual(out, ["NEW_EPISODE", "NEW_EPISODE", "DAY_CAP", "DAY_CAP"]);
    assert.equal(logs.filter((l) => l.includes("day cap")).length, 1);
    resetCountGateEpisodeState();
    const r = applyEngine6CountGate({ permission: approved("LONG", { candidateId: "C9" }), engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T });
    const bytesCfg = { ...ENGINE6_COUNT_GATE_CONFIG, maxSkipLogBytesPerDay: 10 };
    assert.equal(recordCountGateSkip(r, { nowMs: T, dir, config: bytesCfg, logger: () => {} }).reason, "DAY_CAP");
  } finally {
    resetCountGateEpisodeState();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("staleAfterSec from Engine 22 is used when present, never looser than 20 min", () => {
  const at = (staleAfterSec, ageMin) => readEngine22CountStatus({ nowMs: T, engine22WaveStrategy: wave("OK", {
    publishedAtUtc: new Date(T).toISOString(), lastClosed10mBarCloseUtc: new Date(T - ageMin * M).toISOString(), staleAfterSec }) });
  assert.equal(at(1200, 19).effectiveStatus, "OK");
  assert.equal(at(1200, 21).effectiveStatus, "UNKNOWN");
  assert.equal(at(600, 11).effectiveStatus, "UNKNOWN", "stricter Engine 22 value wins");
  assert.equal(at(600, 11).maxAgeSecUsed, 600);
  assert.equal(at(3600, 25).effectiveStatus, "UNKNOWN", "never looser than the 20-min bound");
  assert.equal(at(null, 19).maxAgeSecUsed, 1200);
  assert.equal(at("x", 19).maxAgeSecUsed, 1200);
});

test("reopen: blocked until the first post-open 10m bar closes", () => {
  // Globex reopen 22:00Z; the newest closed bar before the open is from Friday.
  const open = Date.parse("2026-12-06T23:00:00.000Z");
  const friday = Date.parse("2026-12-04T21:50:00.000Z");
  const w = (bar, pub) => wave("OK", { publishedAtUtc: new Date(pub).toISOString(), lastClosed10mBarCloseUtc: new Date(bar).toISOString(), staleAfterSec: 1200 });
  assert.equal(readEngine22CountStatus({ engine22WaveStrategy: w(friday, open + 5 * M), nowMs: open + 5 * M }).effectiveStatus, "UNKNOWN");
  assert.equal(readEngine22CountStatus({ engine22WaveStrategy: w(open + 10 * M, open + 11 * M), nowMs: open + 11 * M }).effectiveStatus, "OK");
});

test("standard Engine 15 lane: blocked at check 1, the final check stamps the top level STAND_DOWN", () => {
  // Standard lane paper (not the fast lane) and the readyLike top level (ALLOW, executable, LONG).
  const stdPaper = approved("LONG", { decision: "STANDARD_PAPER_ALLOW", fastIntradayPaperAllow: false, standardPaperAllow: true,
    intradayPaperLane: false, engine15FastLaneExcluded: false });
  const paper = gate(stdPaper, BLOCK_CASES.killed);
  assert.equal(paper.allowed, false);
  const readyLike = { engine: "engine6.finalFromEngine15.v1", permission: "ALLOW", sizeMultiplier: 1, executable: true,
    watchOnly: false, direction: "LONG", paper, reasonCodes: ["ENGINE15_READY_CONFIRMED"] };
  // Before the fix, Engine 27 read this as an Engine 6 approval.
  assert.equal(buildEngine27StrategyDecision({ lane: { laneId: "minute" }, sourceStrategy: { permission: readyLike } }).permissionContext.engine6Allowed, true);
  const final = enforceEngine6CountGateOnFinalPermission({ env: ON, permission: readyLike, engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T, recordSkip: noSkip });
  assert.equal(final.permission, "STAND_DOWN");
  assert.equal(final.executable, false);
  assert.equal(final.direction, "NONE");
  assert.equal(final.sizeMultiplier, 0);
  assert.equal(final.paper, paper, "paper kept as check 1 left it");
  assert.equal(buildEngine27StrategyDecision({ lane: { laneId: "minute" }, sourceStrategy: { permission: final } }).permissionContext.engine6Allowed, false);
  assert.equal(isLockedEngine6PaperPackageValid(final), false);
  // Same top level, switch OFF: unchanged object.
  assert.equal(enforceEngine6CountGateOnFinalPermission({ env: OFF, permission: readyLike, engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T }), readyLike);
  // A top level whose paper was never touched by the gate (no countGate block) is unchanged when not approving.
  const plain = { ...readyLike, paper: waiting() };
  assert.equal(enforceEngine6CountGateOnFinalPermission({ env: ON, permission: plain, engine22WaveStrategy: BLOCK_CASES.killed, nowMs: T, recordSkip: noSkip }), plain);
});
