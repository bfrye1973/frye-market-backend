// Engine 3 wave charts (owner Dec 25 2026). Synthetic candles only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { WAVE_CHART_NAMES } from "../logic/engine3/waveCharts/config.js";
import { buildWaveCharts } from "../logic/engine3/waveCharts/build.js";
import { wavesFromCards } from "../logic/engine3/waveCharts/waves.js";
import { candlesFor } from "../logic/engine3/waveCharts/bars.js";
import { sessionStartMs } from "../logic/engine3/picture/candles.js";
import { textWidth } from "../logic/engine3/picture/font5x7.js";
import { startEngine3WaveChartsJob, makeEngine3WaveChartsRouter } from "../routes/engine3WaveCharts.js";

const NOW = Date.parse("2026-03-26T10:00:00-07:00"); // Thursday
const MIN = 60000;
const open = (ms) => { const d = new Date(ms - 6 * 3600e3 + 3600e3), day = d.getUTCDay(), h = new Date(ms).getUTCHours(); // rough CME week, 21:00-22:00 UTC halt
  return !(h === 21 || day === 6 || (day === 5 && h >= 21) || (day === 0 && h < 22)); };
function bars(min, days, now = NOW) {
  const out = [], step = min * MIN;
  for (let t = Math.floor((now - days * 86400e3) / step) * step; t < now + 5 * step; t += step) {
    if (!open(t)) continue;
    const p = 5000 + 60 * Math.sin(t / 2e7) + 200 * Math.sin(t / 5e8);
    out.push({ time: t / 1000, open: p, high: p + 6, low: p - 6, close: p + 2, volume: 10 });
  }
  return out;
}
const barsByTf = { "5m": bars(5, 2), "10m": bars(10, 9), "15m": bars(15, 14), "1h": bars(60, 60) };
const zones = [4760, 4840, 4920, 5000, 5080, 5160, 5240].map((low) => ({ low, high: low + 30, midline: low + 15 }));
const at = (day, time, price) => ({ price, dateAz: day, timeAz: time });
const inputs = (over = {}) => ({
  status: "OK",
  contract: { barContract: { code: "ESM7" }, contractGuard: { status: "OK", barTranslation: { levelsPlus: 63.75 } } },
  fibLevels: {
    minute: { status: "OK", direction: "DOWN", waves: [{ mark: "(i)", from: at("2026-03-16", "08:00", 4800), to: at("2026-03-24", "09:30", 5010) }, { mark: "(ii)", from: { price: 5010, dateAz: null, timeAz: null }, to: null }] },
    micro: { status: "OK", direction: "UP", waves: [{ mark: "W", from: at("2026-03-24", "09:30", 5010), to: at("2026-03-25", "08:00", 4930) }, { mark: "X", from: at("2026-03-25", "08:00", 4930), to: null }, { mark: "Y", from: null, to: null, status: "NEXT" }] },
    submicro: { status: "OK", direction: "UP", waves: [{ mark: "a", from: at("2026-03-25", "08:00", 4930), to: at("2026-03-26", "05:00", 4960) }] },
  }, ...over,
});
const engine18 = { lines: [{ side: "BUY", price: 4998, state: "SWEPT_AND_HELD", sweepsCounted: 7 }, { side: "SELL", price: 5004.25, state: "BROKEN_FLIP", sweepsCounted: 12 }], watched: [{ id: "E22_X", price: 5000 }], profile: { poc: 5001 } };
const build = (o = {}) => buildWaveCharts({ now: NOW, barsByTf, zones, engine18, waveInputs: inputs(), ...o });

test("four charts, counted in trading days, never clock days", () => {
  const r = build();
  assert.deepEqual(Object.keys(r.charts), ["wave4h", "wave1h", "wave15m", "wave10m"]);
  assert.equal(r.meta.wave4h.tradingDays, 30);
  assert.equal(r.meta.wave1h.tradingDays, 15);
  assert.equal(r.meta.wave15m.tradingDays, 5);
  assert.equal(r.meta.wave10m.candles, 180);
});

test("no lookahead: nothing after the moment changes a chart", () => {
  const later = Object.fromEntries(Object.entries(barsByTf).map(([tf, b]) => [tf, b.map((x) => (x.time * 1000 >= NOW ? { ...x, high: 9999, close: 9999 } : x))]));
  // An hour that is still open at 10:20 holds the WHOLE hour in the feed: its high must not leak.
  const mid = NOW + 20 * MIN;
  const leak = barsByTf["1h"].map((x) => (x.time * 1000 === NOW ? { ...x, high: 9999 } : x));
  assert.deepEqual(build({ barsByTf: later }), build());
  for (const tf of ["1h", "4h"]) assert.deepEqual(candlesFor(tf, { ...barsByTf, "1h": leak }, mid), candlesFor(tf, barsByTf, mid));
});

test("4-hour candles follow the trading day", () => {
  const { completed } = candlesFor("4h", barsByTf, NOW);
  for (const c of completed.slice(1)) assert.equal((c.startMs - sessionStartMs(c.startMs)) % (4 * 3600e3), 0);
});

test("waves: only published points, moved to the candles' contract by Engine 22's own shift", () => {
  const w = wavesFromCards(inputs(), NOW);
  assert.equal(w.contract, "ESM7");
  const [minute, micro] = w.degrees;
  assert.equal(minute.waves[0].to.price, 5073.75);
  assert.equal(minute.waves[1].running, true);
  assert.equal(minute.waves[1].to, null);
  assert.equal(minute.waves[1].from.ms, minute.waves[0].to.ms); // starts where the one before ended
  assert.deepEqual(micro.waves.map((x) => x.mark), ["W", "X"]); // the NEXT row is not drawn
});

test("a wave end after the moment is not drawn as an end", () => {
  const w = wavesFromCards(inputs(), Date.parse("2026-03-25T12:00:00-07:00"));
  assert.equal(w.degrees.find((d) => d.key === "submicro").waves[0].running, true);
});

test("no count, wrong contract or a dead count is said on the chart, never guessed", () => {
  for (const bad of [null, { status: "UNAVAILABLE" }, inputs({ contract: { contractGuard: { status: "CONTRACT_MISMATCH" } } })]) {
    const r = build({ waveInputs: bad });
    assert.equal(r.waves.degrees.length, 0);
    assert.ok(r.charts.wave1h.items.some((i) => i.t === "text" && /NO WAVE COUNT/.test(i.s)));
  }
  const dead = build({ waveInputs: inputs({ standDown: { active: true, deadDegrees: ["micro"] } }) });
  assert.ok(dead.charts.wave1h.items.some((i) => i.t === "text" && /^MICRO \(COUNT DEAD\)/.test(i.s)));
  assert.ok(build({ engine18: null }).charts.wave1h.items.some((i) => i.t === "text" && /NO LIQUIDITY LINES/.test(i.s)));
});

test("zone and liquidity labels: off the candles, not cut off, not on top of each other", () => {
  for (const m of Object.values(build().charts)) {
    const col = m.items.filter((i) => i.t === "text" && i.x === m.plotRight + 18);
    assert.ok(col.length >= 3);
    for (const l of col) assert.ok(l.x + textWidth(l.s, 2) <= m.width - 82, l.s);
    const ys = col.map((l) => l.y).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i += 1) assert.ok(ys[i] - ys[i - 1] >= 20.9);
    assert.equal(m.placed.length, m.markCount); // every mark found a spot
    for (const a of m.placed) for (const b of m.placed) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  }
});

const env = () => ({ ENGINE3_WAVE_CHARTS_ENABLED: "yes", ENGINE3_WAVE_CHARTS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "e3wc-")) });

test("switch off: no data calls, no files, route says off", async () => {
  const job = startEngine3WaveChartsJob({ env: {}, deps: new Proxy({}, { get() { throw new Error("must not be used"); } }) });
  assert.equal(job.enabled, false);
  assert.equal(await job.tickOnce(), null);
  const app = express().use("/api/v1", makeEngine3WaveChartsRouter({ env: {} }));
  const srv = app.listen(0); 
  try { assert.equal((await (await fetch(`http://127.0.0.1:${srv.address().port}/api/v1/engine3/wave-charts/latest`)).json()).enabled, false); } finally { srv.close(); }
});

test("switch on: draws in its own thread, saves, serves; a failure stays inside; a closed market is skipped", async () => {
  const { drawInThread } = await import("../routes/engine3WaveCharts.js");
  const e = env();
  let t = NOW + 80000, broken = false;
  const closed = Object.fromEntries(Object.entries(barsByTf).map(([k, b]) => [k, b.filter((x) => x.time * 1000 < NOW)]));
  const deps = { fetchBars: async (tf) => { if (broken) throw new Error("feed down"); return closed[tf]; }, readZones: () => ({ zones: zones.map((z) => ({ lo: z.low, hi: z.high, mid: z.midline })) }),
    readE18: async () => { throw new Error("no record"); }, getWaveInputs: async () => inputs(), draw: drawInThread };
  const job = startEngine3WaveChartsJob({ env: e, deps, now: () => t, log: () => {} });
  try {
    const m = await job.tickOnce();
    assert.deepEqual(Object.keys(m.png), [...WAVE_CHART_NAMES]);
    assert.equal(fs.readdirSync(path.join(e.ENGINE3_WAVE_CHARTS_DIR, "2026-03-26")).length, 5);
    const srv = express().use("/api/v1", makeEngine3WaveChartsRouter({ env: e, job: () => job })).listen(0);
    try {
      const u = `http://127.0.0.1:${srv.address().port}/api/v1/engine3/wave-charts`;
      const png = Buffer.from(await (await fetch(`${u}/latest/wave4h.png`)).arrayBuffer());
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal((await fetch(`${u}/saved/2026-03-26/1000_wave1h.png`)).status, 200);
      assert.equal((await fetch(`${u}/saved/2026-03-26/..%2Fx`)).status, 400);
    } finally { srv.close(); }
    t += 10 * MIN; assert.equal(await job.tickOnce(), null); assert.equal(job.status().marketClosedSkips, 1);
    broken = true; t += 10 * MIN; assert.equal(await job.tickOnce(), null);
    assert.equal(job.status().errors, 1);
    assert.ok(job.latest()); // the last good set stays
  } finally { job.stop(); }
});
