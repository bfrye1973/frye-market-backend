// Engine 22 card builder: the live strategy with the switch off and on, on a copy in a temp folder. Off = the output has no trace of the new
// cards. On = exactly one new field, and every live field is byte for byte the same. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22switch-"));
Object.assign(process.env, {ENGINE22_WAVE_RUNTIME_STATE_DISABLE_WRITE: "1", ENGINE22_MICRO_RUNTIME_STATE_PATH: path.join(dir, "micro.json"), ENGINE22_WAVE_RUNTIME_STATE_PATH: path.join(dir, "wave.json"),
  ENGINE22_MICRO_REPLAY_ROOT: dir, ENGINE22_MICRO_V2_STATE_DIR: path.join(dir, "v2"), ENGINE22_TRANSITION_ALERTS_ENABLED: ""});
// The old engine reads its September state from the server's own folder; point that one path at the copy in this repo.
const SERVER = "/opt/render/project/src/services/core/", here = p => (typeof p === "string" && p.startsWith(SERVER) ? new URL(`../${p.slice(SERVER.length)}`, import.meta.url).pathname : p);
for (const f of ["readFileSync", "existsSync"]) { const real = fs[f]; fs[f] = (p, ...a) => real(here(p), ...a); }
const {buildEngine22WaveStrategy} = await import("../logic/engine22/wave/buildEngine22WaveStrategy.js");
test.after(() => fs.rmSync(dir, {recursive: true, force: true}));

const now = Date.parse("2026-12-23T04:01:30Z"), CANDLE = 600000;
const bars10m = Array.from({length: 24}, (_, i) => ({time: (Date.parse("2026-12-23T00:00:00Z") + i * CANDLE) / 1000, open: 7370, high: 7372, low: 7368, close: 7370, volume: 1}));
const run = (value, extra = {}) => buildEngine22WaveStrategy({symbol: "ES", marketType: "FUTURES", strategyId: "intraday_scalp@10m", tf: "10m", currentPrice: 7370, barsByTf: {"10m": bars10m}, engine2State: {}, evaluationTimeMs: now, nowMs: now + 90 * 60000,
  snapshotNow: new Date(now).toISOString(), engine22AiWaveRead: null, ownerPriceTouchStorePath: null, env: {...(value === undefined ? {} : {ENGINE22_CARD_BUILDER_SHADOW: value})}, ...extra});

test("switch off: no new field; switch on: one new field, everything else identical", () => {
  const plain = run(undefined), off = run("off"), on = run("on");
  assert.equal("waveCardsShadow" in plain, false);
  assert.equal(JSON.stringify(plain), JSON.stringify(off));
  assert.ok(on.currentWavelength, "the live cards were built");
  assert.equal(on.waveCardsShadow.shadow, true);
  assert.equal(on.waveCardsShadow.cards.micro.wave, "C");
  assert.equal(on.waveCardsShadow.memory.status, "REPLAY", "an old moment never touches the live memory");
  const {waveCardsShadow, ...rest} = on;
  assert.equal(JSON.stringify(rest), JSON.stringify(plain));
});
test("switch on with broken inputs never stops the strategy", () => {
  const p = run("on", {barsByTf: {"10m": [{time: "x"}, null, 5]}, currentPrice: NaN});
  assert.ok(p.currentWavelength);
  assert.equal(p.waveCardsShadow.shadow, true);
});
