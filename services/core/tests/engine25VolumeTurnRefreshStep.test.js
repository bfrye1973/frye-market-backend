// Volume Turn add-on (shadow): its live-refresh step runs LAST, after every required
// step, with its own timeout, and can never fail or delay the refresh. Fake spawn only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const routeSource = fs.readFileSync(path.join(here, "../routes/engine25Refresh.js"), "utf8");

function harness({ hangVolumeTurn = false, timeoutMs = 50 } = {}) {
  const handlers = {};
  const calls = [];
  const killed = [];
  const fakeFs = {
    existsSync: () => true,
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
    child.kill = (sig) => { killed.push([name, sig]); };
    if (!(hangVolumeTurn && name === "updateEngine25VolumeTurn.js")) queueMicrotask(() => child.emit("close", 0));
    return child;
  };
  const source = routeSource
    .replace(/^import .*;\r?\n/gm, "")
    .replace("const __filename = fileURLToPath(import.meta.url);", 'const __filename = "/test/core/routes/engine25Refresh.js";')
    .replace("timeoutMs: 50000,", `timeoutMs: ${timeoutMs},`)
    .replace("export default router;", "globalThis.__handlers = router.handlers;");
  vm.runInNewContext(source, {
    express: { Router: () => ({ handlers, get: (r, fn) => { handlers.GET = fn; }, post: (r, fn) => { handlers.POST = fn; } }) },
    fs: fakeFs, path, crypto: { createHash: () => ({ update: () => ({ digest: () => "x" }) }) },
    fileURLToPath: () => "", spawn: fakeSpawn,
    resolveSystemOperatingSession: () => ({ operating: true }),
    process: { execPath: "node", env: { ENGINE_CRON_TOKEN: "secret" } },
    console: { log() {}, error() {} }, Buffer, Date, Number, Boolean, String, setTimeout, clearTimeout, Promise,
  }, { filename: "engine25Refresh.js" });
  async function live() {
    const req = { method: "POST", query: { mode: "live" }, header: (k) => (k === "X-ENGINE-CRON-TOKEN" ? "secret" : undefined) };
    const res = { statusCode: 200, status(s) { this.statusCode = s; return this; }, json(d) { this.body = JSON.parse(JSON.stringify(d)); return this; } };
    await handlers.POST(req, res);
    return res;
  }
  return { live, calls, killed };
}

test("volume turn step runs last, after every required live step", async () => {
  const h = harness();
  const res = await h.live();
  assert.equal(res.statusCode, 200);
  assert.equal(h.calls[h.calls.length - 1], "updateEngine25VolumeTurn.js");
  assert.equal(h.calls.filter((c) => c === "updateEngine25VolumeTurn.js").length, 1);
  const steps = res.body.steps;
  assert.equal(steps[steps.length - 1].name, "engine25_volume_turn_shadow");
  assert.equal(steps[steps.length - 1].required, false);
});

test("a hanging volume turn step is killed by its own timeout; refresh still OK", async () => {
  const h = harness({ hangVolumeTurn: true, timeoutMs: 50 });
  const res = await h.live();
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.deepEqual(h.killed, [["updateEngine25VolumeTurn.js", "SIGKILL"]]);
  assert.ok(res.body.warnings.includes("NON_FATAL_STEP_FAILED:engine25_volume_turn_shadow"));
  assert.equal(res.body.steps.at(-1).code, 124);
});

test("source: timeout only on the shadow step", () => {
  assert.equal((routeSource.match(/timeoutMs: \d+/g) || []).length, 1);
  assert.match(routeSource, /name: "engine25_context",[\s\S]*name: "engine25_volume_turn_shadow"[\s\S]*timeoutMs: 50000/);
});
