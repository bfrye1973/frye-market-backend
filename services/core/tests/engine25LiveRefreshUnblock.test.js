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

function harness({ present = COMMITTED, failing = new Set(), retryMs = "1800000" } = {}) {
  const files = new Set(present);
  const handlers = {};
  const calls = [];
  const fakeFs = {
    existsSync: (p) => String(p).includes("/jobs/") || files.has(path.basename(String(p))),
    mkdirSync: () => {},
    statSync: () => ({ size: 100, mtime: new Date() }),
    readFileSync: () => Buffer.from("{}"),
  };
  const fakeSpawn = (_exec, args) => {
    const name = path.basename(args[0]);
    calls.push(name);
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    queueMicrotask(() => {
      const fail = failing.has(name);
      if (!fail) for (const f of OUTPUTS[name] || []) files.add(f);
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
    process: { execPath: "node", env: { ENGINE_CRON_TOKEN: "secret", ENGINE25_LIVE_HISTORY_RETRY_MS: retryMs } },
    console: { log() {}, error() {} }, Buffer, Date, Number, Boolean, String, setTimeout, clearTimeout, Promise,
  }, { filename: "engine25Refresh.js" });
  async function request(mode = "live") {
    const req = { method: "POST", query: { mode }, header: (k) => (k === "X-ENGINE-CRON-TOKEN" ? "secret" : undefined) };
    const res = { statusCode: 200, status(s) { this.statusCode = s; return this; }, json(d) { this.body = JSON.parse(JSON.stringify(d)); return this; } };
    await handlers.POST(req, res);
    return res;
  }
  return { request, calls, files, failing };
}

test("fresh restart + history short of bars: LIVE steps all run, refresh OK, history failure is a warning", async () => {
  const h = harness({ failing: new Set(["updateEngine25HistoricalReplayFull.js"]) });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.deepEqual(h.calls, ["updateEngine25Full.js", ...LIVE_JOBS, "updateEngine25HistoricalReplayFull.js"]);
  assert.ok(res.body.warnings.includes("NON_FATAL_STEP_FAILED:engine25_historical_full_replay"));
  assert.equal(res.body.liveHistoryBootstrap.status, "FAILED");
  assert.equal(res.body.liveHistoryBootstrap.failedStep, "engine25_historical_full_replay");
  assert.match(res.body.liveHistoryBootstrap.stderrTail, /ES_DAILY_HISTORY_SHORT/);
  assert.equal(res.body.degraded.reason, "ENGINE25_HISTORY_MISSING");
  assert.ok(res.body.degraded.missingHistoryFiles.includes("engine25-composite-overlay-6mo.json"));
  const byName = Object.fromEntries(res.body.steps.map((s) => [s.name, s.required]));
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
  assert.equal(res.body.liveHistoryBootstrap.status, "SKIPPED_RETRY_COOLDOWN");
  assert.ok(res.body.degraded);
});

test("cooldown 0: history is retried, and once it succeeds degraded clears", async () => {
  const h = harness({ failing: new Set(["updateEngine25HistoricalReplayFull.js"]), retryMs: "0" });
  await h.request();
  h.failing.clear();
  h.calls.length = 0;
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.calls, [...LIVE_JOBS, "updateEngine25HistoricalReplayFull.js", "buildEngine25CompositeOverlay6mo.js"]);
  assert.equal(res.body.liveHistoryBootstrap.status, "OK");
  assert.equal(res.body.degraded, null);
  h.calls.length = 0;
  const third = await h.request();
  assert.deepEqual(h.calls, LIVE_JOBS); // nothing missing any more: plain LIVE
  assert.equal(third.body.liveHistoryBootstrap, undefined);
});

test("only history missing: no market-health bootstrap, LIVE first, history last", async () => {
  const present = [...COMMITTED, ...OUTPUTS["updateEngine25Full.js"], "engine25-intraday-macro.json"];
  const h = harness({ present });
  const res = await h.request();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.calls, [...LIVE_JOBS, "updateEngine25HistoricalReplayFull.js", "buildEngine25CompositeOverlay6mo.js"]);
  assert.equal(res.body.liveHistoryBootstrap.status, "OK");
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
