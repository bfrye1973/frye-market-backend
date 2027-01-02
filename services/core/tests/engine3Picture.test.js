// Engine 3 PICTURE — all candles, market context, chart pictures. Synthetic bars only (no licensed data).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aggregate, allTimeframes, normalize1m, sessionStartMs, bucketStart, bucketEnd } from "../logic/engine3/picture/candles.js";
import { swingsOf, structureOf, legsOf, triesOf, zonesTodayOf, marketContext } from "../logic/engine3/picture/context.js";
import { makePictures, emaSeries, levelsFromEngine18, markersFromReader, nativeCandles, engine3PictureEnabled } from "../logic/engine3/picture/makePictures.js";
import { renderPng } from "../logic/engine3/picture/renderPng.js";
import { renderSvg } from "../logic/engine3/picture/renderSvg.js";
import { buildChart, spreadLabels } from "../logic/engine3/picture/chartModel.js";

const MIN = 60000;
const T0 = Date.UTC(2026, 11, 10, 14, 0); // Thu Dec 10 2026 07:00 AZ

/** 1m bars from a list of [open, high, low, close] (or a price path), oldest first, starting at start. */
function bars1m(path, start = T0, vol = 100) {
  return path.map((p, i) => {
    const [o, h, l, c] = Array.isArray(p) ? p : [p, p + 0.5, p - 0.5, p];
    return { time: (start + i * MIN) / 1000, open: o, high: h, low: l, close: c, volume: vol };
  });
}
/** A price path made of straight legs: [[from, to, minutes], ...]. */
function legs(spec) {
  const out = [];
  for (const [a, b, n] of spec) for (let i = 0; i < n; i += 1) out.push(a + ((b - a) * i) / n);
  return out;
}

test("candles: completed only; the forming candle is separate and labelled", () => {
  const b = normalize1m(bars1m(legs([[7000, 7010, 25]])));
  const now = T0 + 25 * MIN + 30000; // 07:25:30 — the 07:25 1m bar is still forming
  const r = aggregate(b, "10m", now);
  assert.equal(r.completed.length, 2); // 07:00, 07:10
  assert.ok(r.completed.every((c) => c.closeTimeMs <= now));
  assert.equal(r.forming.startMs, T0 + 20 * MIN);
  assert.equal(r.forming.formingNotCompleted, true);
  assert.equal(r.forming.bars, 5); // 07:20..07:24 only — the forming 1m bar is never used
});

test("candles: every timeframe 1m to daily is built", () => {
  const b = bars1m(legs([[7000, 7100, 600]]));
  const t = allTimeframes(b, T0 + 600 * MIN);
  for (const tf of ["1m", "5m", "10m", "15m", "30m", "1h", "4h", "1d"]) assert.ok(t[tf], tf);
  assert.equal(t["1m"].completed.length, 600);
  assert.equal(t["5m"].completed.length, 120);
  assert.equal(t["1h"].completed.length, 10);
});

test("candles: CME session starts 17:00 Chicago (16:00 Arizona in winter, 15:00 in summer)", () => {
  const winter = sessionStartMs(Date.UTC(2026, 11, 10, 17, 0));
  assert.equal(new Date(winter).toISOString(), "2026-12-09T23:00:00.000Z");
  const summer = sessionStartMs(Date.UTC(2026, 6, 15, 17, 0));
  assert.equal(new Date(summer).toISOString(), "2026-07-14T22:00:00.000Z");
  // 4h buckets line up on the session: 23:00, 03:00, 07:00 ... UTC in winter
  assert.equal(new Date(bucketStart(Date.UTC(2026, 11, 10, 5, 30), "4h")).toISOString(), "2026-12-10T03:00:00.000Z");
  assert.equal(new Date(bucketEnd(winter, "1d")).toISOString(), "2026-12-10T23:00:00.000Z");
});

test("context: a down staircase reads as lower highs + lower lows with shrinking bounces", () => {
  const path = legs([[7270, 7180, 30], [7180, 7240, 20], [7240, 7150, 30], [7150, 7180, 15], [7180, 7120, 25], [7120, 7135, 10], [7135, 7100, 15]]);
  const b = bars1m(path);
  const now = T0 + path.length * MIN;
  const t = allTimeframes(b, now);
  const sw = swingsOf(t["5m"].completed);
  const st = structureOf(sw);
  assert.equal(st.kind, "LOWER_HIGHS_LOWER_LOWS");
  const ups = legsOf(sw).filter((l) => l.dir === "UP").map((l) => l.size);
  assert.ok(ups.length >= 2 && ups.every((x, i) => i === 0 || x < ups[i - 1]), `bounces ${ups}`);
  const c = marketContext({ tfs: t, bars1m: normalize1m(b), now });
  assert.equal(c.bounces.trend, "SHRINKING");
  assert.ok(c.story.some((l) => /down staircase/.test(l)));
});

test("context: a ceiling tried 3 times and turned back is named", () => {
  const p = [];
  for (let k = 0; k < 3; k += 1) p.push(...legs([[7120, 7136, 10], [7136, 7120, 10]]));
  // make the touches sharp wicks that close back down
  const b = bars1m(p).map((x) => (Math.abs(x.close - 7136) < 1.7 ? { ...x, high: 7136.5, close: 7131 } : x));
  const now = T0 + p.length * MIN;
  const t = allTimeframes(b, now);
  const tries = triesOf(t["5m"].completed, now);
  const top = tries.find((x) => x.side === "HIGH");
  assert.ok(top && top.tries >= 3 && Math.abs(top.price - 7136.5) <= 1.5, JSON.stringify(tries));
});

test("context: zones today — sliced through vs held, and a wick test that held", () => {
  const zones = [{ low: 7186, high: 7226 }, { low: 7268, high: 7308 }];
  const p = legs([[7240, 7266, 20], [7266, 7240, 10], [7240, 7150, 15]]); // tests 7268 from below (wick), then slices down through 7186–7226
  const b = bars1m(p).map((x) => (x.close > 7265 ? { ...x, high: 7273.75 } : x));
  const now = T0 + p.length * MIN;
  const t = allTimeframes(b, now);
  const z = zonesTodayOf(t["5m"].completed, zones, T0, now);
  const lower = z.find((x) => x.zone.low === 7186), upper = z.find((x) => x.zone.low === 7268);
  assert.equal(lower.visits.at(-1).how, "SLICED_THROUGH");
  assert.equal(upper.tests.at(-1).from, "BELOW");
});

test("NO LOOKAHEAD: bars after `now` never change the context or any picture", () => {
  const past = legs([[7200, 7260, 120], [7260, 7210, 60]]);
  const future = legs([[7210, 7050, 120]]);
  const all = bars1m([...past, ...future]);
  const now = T0 + past.length * MIN;
  const zones = [{ low: 7186, high: 7226, midline: 7206, buffer: 8 }];
  // provider 1h bars that contain the WHOLE hour, including minutes after `now`
  const h1 = [];
  for (let h = 0; h < (past.length + future.length) / 60; h += 1) {
    const s = all.slice(h * 60, h * 60 + 60);
    h1.push({ time: s[0].time, open: s[0].open, high: Math.max(...s.map((x) => x.high)), low: Math.min(...s.map((x) => x.low)), close: s.at(-1).close, volume: 6000 });
  }
  const a = makePictures({ bars1m: bars1m(past), barsByTf: { "1h": h1.filter((x) => x.time * 1000 < now) }, now, zones });
  const b = makePictures({ bars1m: all, barsByTf: { "1h": h1 }, now, zones });
  assert.deepEqual(b.context, a.context);
  for (const k of Object.keys(a.views)) assert.deepEqual(b.views[k].model, a.views[k].model, k);
  const n = nativeCandles(h1, "1h", now, null);
  assert.ok(n.completed.every((c) => c.closeTimeMs <= now));
  assert.equal(n.forming, null); // never from the provider's whole-hour bar
});

test("pictures: three views; PNG and SVG are valid; describes only, never calls", () => {
  const p = legs([[7200, 7260, 200], [7260, 7120, 200]]);
  const now = T0 + p.length * MIN;
  const r = makePictures({ bars1m: bars1m(p), now, zones: [{ low: 7082, high: 7130, midline: 7106, buffer: 9.6, status: "BIG · FAILING" }] });
  assert.equal(r.describesOnly, true);
  assert.equal(r.neverCalls, true);
  assert.deepEqual(Object.keys(r.views).sort(), ["closeup5m", "dashboard10m", "macro1h"]);
  const png = renderPng(r.views.dashboard10m.model);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 1400);
  assert.equal(png.readUInt32BE(20), 820);
  const svg = renderSvg(r.views.closeup5m.model);
  assert.ok(svg.startsWith("<svg") && svg.includes("7106 MID"));
  const text = JSON.stringify(r.context.story).toUpperCase();
  for (const w of [" GO", "BUY NOW", "SELL NOW", "GO LONG", "GO SHORT", "CHOP"]) assert.ok(!text.includes(w), w);
});

test("levels and markers: Engine 18 labels like the dashboard; reader events become markers", () => {
  const lv = levelsFromEngine18({ lines: [{ side: "SELL", price: 7136.5, sources: ["REFERENCE", "PROFILE", "PROVEN"], state: "DEFENDED", sweepsCounted: 1 }], profile: { poc: 7200 } });
  assert.equal(lv[0].label, "SELL 7136.5 · defended · swept 1×");
  assert.equal(lv[1].kind, "POC");
  const e22 = levelsFromEngine18({ watched: [{ id: "E22_MICRO_W2_A", price: 7223.5, state: "BROKEN_FLIP" }, { id: "E22_MICRO_W2_B", price: 7374.5, state: "ARMED" }, { id: "OTHER", price: 7000 }] });
  assert.deepEqual(e22.map((x) => x.label), ["A 7223.5 · broken earlier (E22)", "B 7374.5 · armed (E22)"]);
  const mk = markersFromReader({
    edges: [{ tf: "10m", kind: "SWEEP", edge: "TOP", startMs: T0, extreme: 7136 }, { tf: "5m", kind: "SWEEP", edge: "TOP", startMs: T0, extreme: 7136 }],
    midline: { events: [{ kind: "HELD_BREAK", side: "SELLERS", startMs: T0 + 10 * MIN, closes: [7101, 7097.5] }] },
  });
  assert.equal(mk.length, 2);
  assert.equal(mk[1].label, "SELLERS TAKE MID");
});

test("chart: labels never overlap; EMA matches the textbook formula; switch is OFF by default", () => {
  const s = spreadLabels([{ y: 100 }, { y: 101 }, { y: 102 }], 20, 0, 1000);
  assert.ok(s[1].y - s[0].y >= 20 && s[2].y - s[1].y >= 20);
  const e = emaSeries([1, 2, 3].map((c, i) => ({ startMs: i, close: c })), 2);
  // closes 1, 2, 3, period 2 (k = 2/3): 1 -> 1.6667 -> 2.5556; the warm-up value is hidden
  assert.equal(e.length, 2);
  assert.ok(Math.abs(e.at(-1).v - 2.5556) < 0.001);
  assert.equal(engine3PictureEnabled({}), false);
  assert.equal(engine3PictureEnabled({ ENGINE3_PICTURE_ENABLED: "yes" }), true);
  const empty = buildChart({ candles: [], tfMs: MIN, fromMs: 0, toMs: MIN, title: "x" });
  assert.ok(empty.items.some((i) => i.t === "text" && /NO CANDLES/.test(i.s)));
});

test("guard: the picture module never touches the network or v5 / v6 code", () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../logic/engine3/picture");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = fs.readFileSync(path.join(dir, f), "utf8").replace('xmlns="http://www.w3.org/2000/svg"', ""); // the SVG namespace is not a network call
    assert.ok(!/\bfetch\(|node-fetch|https?:\/\/|from\s+["']node:(http|https|net)["']/.test(src), `${f} must not use the network`);
    assert.ok(!/engine3\/v5|engine3\/v6|\/v5\/|\/v6\//.test(src), `${f} must not import v5/v6`);
  }
});

// ---- server job + routes (stand-in data; no network, no licensed data)
import os from "node:os";
import express from "express";
import { startEngine3PictureJob, makeEngine3PictureRouter, zonesNear, recordAtOrBefore, buildMoment } from "../routes/engine3Picture.js";
import { marketFromEngine25 } from "../logic/engine3/picture/market.js";

function fakeDeps(pathPts, start = T0) {
  const b1 = bars1m(pathPts, start);
  return {
    fetchBars: async (tf) => (tf === "1m" ? b1 : []),
    readZones: () => ({ negotiatedZones: [{ lo: 7082, hi: 7130, mid: 7106 }, { lo: 7186, hi: 7226, mid: 7206 }, { lo: 7600, hi: 7650, mid: 7625 }] }),
    readE18: async () => ({ t: Math.floor(start / 1000), lines: [{ side: "SELL", price: 7136.5, sources: ["PROVEN"], state: "DEFENDED" }], profile: { poc: 7200 } }),
    fetchMarket: async () => ({ story: ["Market health 32/100 — Risk-Off."] }),
  };
}

test("server: zones near price only (±150), Engine 18 record at or before the moment", () => {
  const z = zonesNear({ negotiatedZones: [{ lo: 7082, hi: 7130, mid: 7106 }, { lo: 7600, hi: 7650 }] }, 7100);
  assert.deepEqual(z.map((x) => x.low), [7082]);
  assert.ok(z[0].buffer > 0);
  assert.equal(recordAtOrBefore([{ t: 100 }, { t: 200 }, { t: 300 }], 250000).t, 200);
  assert.equal(recordAtOrBefore([{ t: 300 }], 250000), null);
});

test("server: the job builds once per completed 10m candle, saves PNGs + JSON, and the routes serve them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3pic-"));
  const env = { ENGINE3_PICTURE_ENABLED: "yes", ENGINE3_PICTURE_DIR: dir };
  const pathPts = legs([[7200, 7140, 200], [7140, 7110, 100]]);
  let clock = T0 + 300 * MIN + 50000; // 07:00 + 5h, 50 s after a 10m close
  const job = startEngine3PictureJob({ env, deps: fakeDeps(pathPts), now: () => clock, everyMs: 1e9, log: () => {} });
  const m = await job.tickOnce();
  assert.ok(m, "built");
  assert.equal(m.pics.asOfMs, T0 + 300 * MIN); // exactly the 10m close — nothing after it
  assert.equal(await job.tickOnce(), null); // same candle: not built twice
  clock += 10 * MIN;
  assert.ok(await job.tickOnce(), "next candle builds");
  const day = fs.readdirSync(dir)[0];
  const files = fs.readdirSync(path.join(dir, day));
  assert.ok(files.includes("1200_dashboard10m.png") && files.includes("1200.json"), files.join(","));
  job.stop();

  const app = express();
  app.use("/api/v1", makeEngine3PictureRouter({ env, job: () => job }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api/v1/engine3/picture`;
  try {
    const meta = await (await fetch(`${base}/latest`)).json();
    assert.equal(meta.describesOnly, true);
    assert.ok(meta.story.context.length > 3 && meta.story.reader.length > 0);
    const png = Buffer.from(await (await fetch(`${base}/latest/closeup5m.png`)).arrayBuffer());
    assert.equal(png[1], 0x50);
    const saved = await (await fetch(`${base}/saved?date=${day}`)).json();
    assert.deepEqual(saved.moments, ["1200", "1210"]);
    const bad = await fetch(`${base}/saved/${day}/..%2F..%2Fetc%2Fpasswd`);
    assert.equal(bad.status, 400);
  } finally { srv.close(); }
});

test("server: everything is off unless ENGINE3_PICTURE_ENABLED=yes", async () => {
  const job = startEngine3PictureJob({ env: {}, deps: fakeDeps([7100]), log: () => {} });
  assert.equal(job.enabled, false);
  assert.equal(await job.tickOnce(), null);
  const app = express();
  app.use("/api/v1", makeEngine3PictureRouter({ env: {}, job }));
  const srv = app.listen(0);
  try {
    const r = await (await fetch(`http://127.0.0.1:${srv.address().port}/api/v1/engine3/picture/latest`)).json();
    assert.equal(r.enabled, false);
  } finally { srv.close(); }
});

test("market: command-center numbers are passed through exactly", () => {
  const m = marketFromEngine25({
    ok: true, generatedAtUtc: new Date(T0).toISOString(), headline: { score: 32, label: "Risk-Off" },
    participationArtifact: { participation: { stockVolume: { intraday: { advancingVolume: 39, decliningVolume: 61 } }, distributionPressure: { score: 0, label: "DISTRIBUTION_PRESSURE_EXTREME" }, breadth: { inputs: { intraday: { totalNetHighsLows: -1159 } } } } },
    narratorEvidence: { participation: { evidence: [{ label: "advancingCount", value: 190 }, { label: "decliningCount", value: 1349 }] }, sectors: { combinedState: "SECTOR_BREADTH_WEAK", evidence: [{ label: "oneHourStrongSectors", value: [] }, { label: "oneHourWeakSectors", value: [1, 2, 3, 4, 5, 6, 7, 8] }] } },
  }, { master: { score: 32.57 } }, { nowMs: T0 + 5 * MIN });
  assert.equal(m.marketHealth.score, 32);
  assert.equal(m.stockVolume.buyPct, 39);
  assert.equal(m.breadth.upPct, 12);
  assert.equal(m.sectors.weak, 8);
  assert.equal(m.ageMin, 5);
  assert.ok(m.story.some((l) => /Risk-Off/.test(l)));
});

test("owner Dec 16: picture labels show Engine 18's defended count like the dashboard", () => {
  const lv = levelsFromEngine18({ lines: [
    { side: "BUY", price: 6000, state: "SWEPT_AND_HELD", sweepsCounted: 2, defendedTouches: 3, underTest: true },
    { side: "SELL", price: 6100, state: "DEFENDED", defendedTouches: null },
  ] });
  assert.equal(lv[0].label, "BUY 6000 · swept & held · defended 3× · swept 2× · under test");
  assert.equal(lv[1].label, "SELL 6100 · defended");
});
