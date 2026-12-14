// Engine 25 LIVE refresh is never blocked by history (2026-12-14, ESZ6 -> ESH7 roll).
// Fake fs + fake spawn only: no network, no market data, no real jobs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const routeSource = fs.readFileSync(path.join(here, "../routes/engine25Refresh.js"), "utf8");

// Files committed in the repo = what exists right after a deploy/restart.
const COMMITTED = ["engine25-news-events.json", "engine25-temporary-events.json"];
const HISTORY = [
  "engine25-historical-replay-macro-distribution-breadth-6mo.json",
  "engine25-es-replay-daily-technical-6mo.json",
  "engine25-historical-distribution-pressure-6mo.json",
  "engine25-historical-breadth-participation-6mo.json",
];
const OUTPUTS = {
  "updateEngine25Full.js": [
    "engine25-data-test.json", "engine25-market-feeds-test.json", "engine25-es-technical-context.json",
    "engine25-market-health.json", "engine25-participation.json", "engine25-sector-card-breadth-snapshots.json",
    "engine25-es-zone-aware-read.json", "engine25-zone-classification.json", "engine25-context.json",
  ],
  "updateEngine25NewsEvents.js": ["engine25-news-events.json"],
  "updateEngine25IntradayMacro.js": ["engine25-intraday-macro.json"],
  "updateEngine25Participation.js": ["engine25-participation.json"],
  "snapshotEngine25SectorCardBreadth.js": ["engine25-sector-card-breadth-snapshots.json"],
  "buildEngine25EsZoneAwareRead.js": ["engine25-es-zone-aware-read.json"],
  "buildEngine25ZoneClassification.js": ["engine25-zone-classification.json"],
  "buildEngine25Context.js": ["engine25-context.json"],
  "updateEngine25HistoricalReplayFull.js": [...HISTORY, "engine25-es-zone-aware-read.json"],
  "buildEngine25CompositeOverlay6mo.js": ["engine25-composite-overlay-6mo.json"],
};
const LIVE_JOBS = [
  "updateEngine25NewsEvents.js", "updateEngine25IntradayMacro.js", "updateEngine25Participation.js",
  "snapshotEngine25SectorCardBreadth.js", "buildEngine25EsZoneAwareRead.js",
  "buildEngine25ZoneClassification.js", "buildEngine25Context.js", "updateEngine25VolumeTurn.js",
];

// Synthetic content per file: each write stamps the file with a revision number, and the
// fake jobs record which revision of their inputs they read (to check the published set agrees).
function harness({ present = COMMITTED, failing = new Set(), hanging = new Set(), retryMs = "1800000", timeouts = {}, partialReplay = false, failNth = {} } = {}) {
  const runs = {};
  const files = new Map(present.map((f) => [f, { rev: 0, mtime: 1 }]));
  let clock = 1;
  const handlers = {};
  const calls = [];
  const killed = [];
  const reads = {}; // job -> { inputFile: rev }
  const write = (f) => files.set(f, { rev: (files.get(f)?.rev ?? 0) + 1, mtime: ++clock });
  const fakeFs = {
    existsSync: (p) => String(p).includes("/jobs/") || files.has(path.basename(String(p))),
    mkdirSync: () => {},
    statSync: (p) => ({ size: 100, mtime: new Date(files.get(path.basename(String(p)))?.mtime ?? 0) }),
    readFileSync: () => Buffer.from("{}"),
  };
  const INPUTS = {
    "buildEngine25ZoneClassification.js": ["engine25-es-zone-aware-read.json"],
    "buildEngine25Context.js": ["engine25-es-zone-aware-read.json", "engine25-composite-overlay-6mo.json", "engine25-zone-classification.json"],
  };
  const fakeSpawn = (_exec, args, opts) => {
    const name = path.basename(args[0]);
    calls.push(name);
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.pid = 4242;
    child.detached = Boolean(opts?.detached);
    child.kill = (sig) => { killed.push([name, sig, child.detached]); };
    if (hanging.has(name)) return child;
    queueMicrotask(() => {
      runs[name] = (runs[name] || 0) + 1;
      const fail = failing.has(name) || failNth[name] === runs[name];
      if (INPUTS[name]) reads[name] = Object.fromEntries(INPUTS[name].map((f) => [f, files.get(f)?.rev ?? null]));
      if (!fail || (partialReplay && name === "updateEngine25HistoricalReplayFull.js")) {
        // partialReplay: steps 1-11 wrote their files, step 12 (zone-aware read) failed.
        const outs = (OUTPUTS[name] || []).filter((f) => !(fail && f === "engine25-es-zone-aware-read.json"));
        for (const f of outs) write(f);
      }
      if (fail) child.stderr.emit("data", Buffer.from("ES_DAILY_HISTORY_SHORT needed=126 got=121"));
      child.emit("close", fail ? 1 : 0);
    });
    return child;
  };
  const source = routeSource
    .replace(/^import .*;\r?\n/gm, "")
    .replace("const __filename = fileURLToPath(import.meta.url);", 'const __filename = "/test/core/routes/engine25Refresh.js";')
    .replace("export default router;", "globalThis.__handlers = router.handlers;");
  vm.runInNewContext(source, {
    express: { Router: () => ({ handlers, get: (r, fn) => { handlers.GET = fn; }, post: (r, fn) => { handlers.POST = fn; } }) },
    fs: fakeFs, path, crypto: { createHash: () => ({ update: () => ({ digest: () => "x" }) }) },
    fileURLToPath: () => "", spawn: fakeSpawn,
    resolveSystemOperatingSession: () => ({ operating: true }),
    process: { execPath: "node", env: { ENGINE_CRON_TOKEN: "secret", ENGINE25_LIVE_HISTORY_RETRY_MS: retryMs, ...timeouts } },
    console: { log() {}, error() {} }, Buffer, Date, Number, Boolean, String, setTimeout, clearTimeout, Promise,
  }, { filename: "engine25Refresh.js" });
  async function request(mode = "live") {
    const req = { method: "POST", query: { mode }, header: (k) => (k === "X-ENGINE-CRON-TOKEN" ? "secret" : undefined) };
    const res = { statusCode: 200, status(s) { this.statusCode = s; return this; }, json(d) { this.body = JSON.parse(JSON.stringify(d)); return this; } };
    await handlers.POST(req, res);
    return res;
  }
  return { request, calls, files, failing, hanging, killed, reads };
}

const CONSISTENCY = ["buildEngine25EsZoneAwareRead.js", "buildEngine25ZoneClassification.js", "buildEngine25Context.js"];
const HISTORY_OK = ["updateEngine25HistoricalReplayFull.js", "buildEngine25CompositeOverlay6mo.js", ...CONSISTENCY];

const REPLAY_FILES = HISTORY;

test("fresh restart + history short of bars: LIVE steps all run, refresh OK, history failure is a warning", async () => {
  const h = harness({ failing: new Set(["updateEngine25HistoricalReplayFull.js"]) });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  // Replay wrote nothing: composite has no inputs, no consistency rebuild needed.
  assert.deepEqual(h.calls, ["updateEngine25Full.js", ...LIVE_JOBS, "updateEngine25HistoricalReplayFull.js"]);
  assert.ok(res.body.warnings.includes("NON_FATAL_STEP_FAILED:engine25_historical_full_replay"));
  const b = res.body.liveHistoryBootstrap;
  assert.equal(b.status, "FAILED");
  assert.equal(b.replay.status, "FAILED");
  assert.match(b.replay.stderrTail, /ES_DAILY_HISTORY_SHORT/);
  assert.equal(b.composite.status, "SKIPPED_REPLAY_FILES_MISSING");
  assert.equal(b.consistencyRefresh.status, "NOT_NEEDED");
  assert.deepEqual(res.body.degraded.reasons, ["ENGINE25_HISTORY_MISSING"]);
  assert.equal(res.body.degraded.marketHealthMissing, false);
  assert.ok(res.body.degraded.missingHistoryFiles.includes("engine25-composite-overlay-6mo.json"));
  const byName = Object.fromEntries(res.body.steps.map((x) => [x.name, x.required]));
  assert.equal(byName.engine25_full_market_health, false);
  assert.equal(byName.engine25_historical_full_replay, false);
  assert.equal(byName.engine25_context, true);
});

test("after a history failure the next LIVE refresh skips history (cooldown) and stays OK", async () => {
  const h = harness({ failing: new Set(["updateEngine25HistoricalReplayFull.js"]) });
  await h.request();
  h.calls.length = 0;
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.calls, LIVE_JOBS);
  assert.equal(res.body.liveHistoryBootstrap.replay.status, "SKIPPED_RETRY_COOLDOWN");
  assert.equal(res.body.liveHistoryBootstrap.status, "SKIPPED");
  assert.ok(res.body.degraded);
});

test("history succeeds: zone-aware, classification and context are rebuilt in the same request and agree with composite", async () => {
  const h = harness();
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.calls, ["updateEngine25Full.js", ...LIVE_JOBS, ...HISTORY_OK]);
  const b = res.body.liveHistoryBootstrap;
  assert.deepEqual([b.status, b.replay.status, b.composite.status, b.consistencyRefresh.status], ["OK", "OK", "OK", "OK"]);
  assert.equal(res.body.degraded, null);
  // The last builds of classification and context read the CURRENT zone-aware and composite files.
  const rev = (f) => h.files.get(f).rev;
  assert.equal(h.reads["buildEngine25ZoneClassification.js"]["engine25-es-zone-aware-read.json"], rev("engine25-es-zone-aware-read.json"));
  assert.deepEqual(h.reads["buildEngine25Context.js"], {
    "engine25-es-zone-aware-read.json": rev("engine25-es-zone-aware-read.json"),
    "engine25-composite-overlay-6mo.json": rev("engine25-composite-overlay-6mo.json"),
    "engine25-zone-classification.json": rev("engine25-zone-classification.json"),
  });
  // And context is written after zone-aware, composite and classification.
  const mt = (f) => h.files.get(f).mtime;
  for (const f of ["engine25-es-zone-aware-read.json", "engine25-composite-overlay-6mo.json", "engine25-zone-classification.json"]) {
    assert.ok(mt("engine25-context.json") > mt(f), f);
  }
});

test("replay fails late (files written, step 12 failed): composite still runs, cooldown only on replay", async () => {
  const h = harness({ failing: new Set(["updateEngine25HistoricalReplayFull.js"]), partialReplay: true });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.calls, ["updateEngine25Full.js", ...LIVE_JOBS, ...HISTORY_OK]);
  const b = res.body.liveHistoryBootstrap;
  assert.equal(b.replay.status, "FAILED");
  assert.equal(b.composite.status, "OK");
  assert.equal(b.consistencyRefresh.status, "OK");
  assert.equal(res.body.degraded, null); // every history file exists, live set rebuilt
  // Composite missing again later: it runs (no cooldown on it); replay files present -> replay not needed.
  h.files.delete("engine25-composite-overlay-6mo.json");
  h.calls.length = 0;
  const again = await h.request();
  assert.deepEqual(h.calls, [...LIVE_JOBS, "buildEngine25CompositeOverlay6mo.js", ...CONSISTENCY]);
  assert.equal(again.body.liveHistoryBootstrap.replay.status, "NOT_NEEDED");
});

test("composite failure cools down only the composite", async () => {
  const present = [...COMMITTED, ...OUTPUTS["updateEngine25Full.js"], "engine25-intraday-macro.json", ...REPLAY_FILES];
  const h = harness({ present, failing: new Set(["buildEngine25CompositeOverlay6mo.js"]) });
  const first = await h.request();
  assert.equal(first.body.liveHistoryBootstrap.composite.status, "FAILED");
  h.calls.length = 0;
  h.files.delete(REPLAY_FILES[1]); // a replay file goes missing: replay is NOT on cooldown
  const second = await h.request();
  assert.equal(second.body.liveHistoryBootstrap.composite.status, "SKIPPED_RETRY_COOLDOWN");
  assert.ok(h.calls.includes("updateEngine25HistoricalReplayFull.js"));
  assert.ok(!h.calls.includes("buildEngine25CompositeOverlay6mo.js"));
});

test("cooldown 0: history is retried, and once it succeeds degraded clears", async () => {
  const h = harness({ failing: new Set(["updateEngine25HistoricalReplayFull.js"]), retryMs: "0" });
  await h.request();
  h.failing.clear();
  h.calls.length = 0;
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.calls, [...LIVE_JOBS, ...HISTORY_OK]);
  assert.equal(res.body.liveHistoryBootstrap.status, "OK");
  assert.equal(res.body.degraded, null);
  h.calls.length = 0;
  const third = await h.request();
  assert.deepEqual(h.calls, LIVE_JOBS); // nothing missing any more: plain LIVE
  assert.equal(third.body.liveHistoryBootstrap, undefined);
});

test("only history missing (incl. the 3 replay files not in REQUIRED_FILES): no market-health bootstrap, history retried", async () => {
  const all = Object.values(OUTPUTS).flat();
  const present = [...COMMITTED, ...all].filter((f) => f !== "engine25-historical-distribution-pressure-6mo.json");
  const h = harness({ present });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.calls, [...LIVE_JOBS, "updateEngine25HistoricalReplayFull.js", ...CONSISTENCY]);
  assert.equal(res.body.liveHistoryBootstrap.replay.status, "OK");
  assert.equal(res.body.liveHistoryBootstrap.composite.status, "NOT_NEEDED");
  assert.equal(res.body.degraded, null);
});

test("market-health bootstrap failing with no market-health file: non-fatal, degraded MARKET_HEALTH_MISSING", async () => {
  const h = harness({ failing: new Set(["updateEngine25Full.js", "updateEngine25HistoricalReplayFull.js"]) });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.warnings.includes("NON_FATAL_STEP_FAILED:engine25_full_market_health"));
  assert.ok(res.body.degraded.reasons.includes("MARKET_HEALTH_MISSING"));
  assert.equal(res.body.degraded.marketHealthMissing, true);
  assert.ok(res.body.warnings.includes("ENGINE25_LIVE_DEGRADED:MARKET_HEALTH_MISSING"));
});

test("consistency rebuild failing is reported as LIVE_SET_MAY_DISAGREE (refresh still OK)", async () => {
  // Context succeeds in the LIVE steps (1st run) and fails in the rebuild after history (2nd run).
  const h = harness({ failNth: { "buildEngine25Context.js": 2 } });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.liveHistoryBootstrap.consistencyRefresh.status, "FAILED");
  assert.deepEqual(res.body.liveHistoryBootstrap.consistencyRefresh.failedSteps, ["engine25_context_after_history"]);
  assert.deepEqual(res.body.degraded.reasons, ["LIVE_SET_MAY_DISAGREE"]);
});

test("hanging bootstrap steps are killed by their own timeouts (process group), refresh OK, lock released", async () => {
  const h = harness({
    hanging: new Set(["updateEngine25Full.js", "updateEngine25HistoricalReplayFull.js"]),
    timeouts: { ENGINE25_LIVE_MARKET_HEALTH_TIMEOUT_MS: "30", ENGINE25_LIVE_HISTORY_REPLAY_TIMEOUT_MS: "30", ENGINE25_LIVE_COMPOSITE_TIMEOUT_MS: "30" },
  });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  // Fake process has no kill(): falls back to child.kill; children were spawned detached (own group).
  assert.deepEqual(h.killed, [
    ["updateEngine25Full.js", "SIGKILL", true],
    ["updateEngine25HistoricalReplayFull.js", "SIGKILL", true],
  ]);
  assert.equal(res.body.liveHistoryBootstrap.replay.status, "TIMEOUT");
  assert.ok(res.body.warnings.includes("NON_FATAL_STEP_FAILED:engine25_full_market_health"));
  const codes = Object.fromEntries(res.body.steps.map((x) => [x.name, x.code]));
  assert.equal(codes.engine25_full_market_health, 124);
  assert.equal(codes.engine25_historical_full_replay, 124);
  // Lock released: a second request runs (not ALREADY_RUNNING).
  h.hanging.clear();
  const next = await h.request();
  assert.equal(next.body.skipped, undefined);
  assert.equal(next.statusCode, 200);
});

test("hanging composite is killed by its timeout", async () => {
  const present = [...COMMITTED, ...OUTPUTS["updateEngine25Full.js"], "engine25-intraday-macro.json", ...REPLAY_FILES];
  const h = harness({ present, hanging: new Set(["buildEngine25CompositeOverlay6mo.js"]), timeouts: { ENGINE25_LIVE_COMPOSITE_TIMEOUT_MS: "30" } });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.liveHistoryBootstrap.composite.status, "TIMEOUT");
  assert.deepEqual(h.killed, [["buildEngine25CompositeOverlay6mo.js", "SIGKILL", true]]);
});

test("source: required LIVE steps have no timeout; only the shadow step and the bootstrap steps do", () => {
  const live = routeSource.match(/const LIVE_STEPS = \[([\s\S]*?)\n\];/)[1];
  assert.equal((live.match(/timeoutMs:/g) || []).length, 1);
  assert.match(live, /engine25_volume_turn_shadow[\s\S]*timeoutMs: 50000/);
  for (const name of ["LIVE_BOOTSTRAP_MARKET_HEALTH_STEP", "LIVE_REPLAY_STEP", "LIVE_COMPOSITE_STEP"]) {
    const block = routeSource.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\};`))[1];
    assert.match(block, /required: false/);
    assert.match(block, /timeoutMs: LIVE_[A-Z_]+_TIMEOUT_MS/);
    assert.match(block, /killGroup: true/);
  }
});

test("market-health bootstrap failing is non-fatal", async () => {
  const h = harness({ failing: new Set(["updateEngine25Full.js"]) });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.warnings.includes("NON_FATAL_STEP_FAILED:engine25_full_market_health"));
});

test("a REQUIRED live step failing still fails the LIVE refresh (unchanged)", async () => {
  const h = harness({ failing: new Set(["buildEngine25Context.js"]) });
  const res = await h.request();
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.failedStep, "engine25_context");
});

test("nothing missing: exactly the LIVE steps, no bootstrap fields", async () => {
  const all = Object.values(OUTPUTS).flat();
  const h = harness({ present: [...COMMITTED, ...all] });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.calls, LIVE_JOBS);
  assert.equal(res.body.liveHistoryBootstrap, undefined);
});

test("FULL refresh still treats history as required (unchanged)", async () => {
  const h = harness({ failing: new Set(["updateEngine25HistoricalReplayFull.js"]) });
  const res = await h.request("full");
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.failedStep, "engine25_historical_full_replay");
});
