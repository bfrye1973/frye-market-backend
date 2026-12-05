// Engine 1 Zone Finder chart indicator — synthetic fixtures only (no licensed data).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { adjustSeries, rollOffsetFromBars, monthStarts, surveyMonth, indicatorRecord, shortTicker } from "../logic/engine1Zones/zonesCore.js";
import { mergeLive, runReplay, runCurrent } from "../logic/engine1Zones/job.mjs";
import { makeEngine1ZonesRouter } from "../routes/engine1Zones.js";
import { FOLDER } from "../logic/engine11/historyV2/build.js";
import { planRequests, requestUrl, receiptPath } from "../logic/engine11/historyV2/acquire.js";
import { switchOutMs } from "../logic/engine11/historyV2/contracts.js";
import { ENGINE11_V2_PINS } from "../logic/engine11/historyV2/pins.js";

const sha = (b) => createHash("sha256").update(b).digest("hex");
const SPREAD = 40; // synthetic: ESZ2026 = ESU2026 + 40
const SWITCH = switchOutMs("ESU2026");

// Deterministic synthetic market: price oscillates between shelves at 6000/6080/6160 (ESU basis).
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function synthBars(fromMs, toMs, stepMs) {
  const r = rng(7), out = [];
  let p = 6080;
  for (let t = fromMs; t < toMs; t += stepMs) {
    const d = new Date(t);
    if (d.getUTCDay() === 6) continue; // weekend gap
    const shelf = [6000, 6080, 6160][Math.floor(t / (5 * 86400000)) % 3];
    p += (shelf - p) * 0.08 + (r() - 0.5) * 6;
    const o = p, c = p + (r() - 0.5) * 4;
    out.push({ ms: t, open: +o.toFixed(2), high: +(Math.max(o, c) + r() * 3).toFixed(2), low: +(Math.min(o, c) - r() * 3).toFixed(2), close: +c.toFixed(2), volume: 1000 + Math.floor(r() * 500) });
  }
  return out;
}

async function fixtureRoot() {
  const root = await mkdtemp(path.join(os.tmpdir(), "e1z-"));
  const e11 = path.join(root, "engine11"), dir = path.join(e11, "pages", FOLDER);
  await mkdir(dir, { recursive: true });
  const from = Date.parse("2026-06-01T00:00:00Z"), to = Date.parse("2026-11-28T00:00:00Z");
  const base = synthBars(from, to, 3600000);
  const rows = base.map((b) => {
    const c = b.ms < SWITCH ? "ESU2026" : "ESZ2026", k = c === "ESZ2026" ? SPREAD : 0;
    return { frame: "1h", timestampUtc: new Date(b.ms).toISOString(), sourceContract: c, sourceSessionLabel: null,
      prices: { open: b.open + k, high: b.high + k, low: b.low + k, close: b.close + k }, volume: b.volume, adjustment: 0 };
  }).reverse(); // DESC like the real pages
  const pages = [];
  for (let i = 0; i < rows.length; i += 1000) {
    const name = `${FOLDER}-1h-${String(i / 1000).padStart(4, "0")}.json`, body = JSON.stringify({ rows: rows.slice(i, i + 1000) });
    await writeFile(path.join(dir, name), body);
    pages.push({ name, sha256: sha(body), rows: Math.min(1000, rows.length - i) });
  }
  await writeFile(path.join(dir, FOLDER + "-catalog.json"), JSON.stringify({ datasetVersion: ENGINE11_V2_PINS.datasetVersion, asOf: ENGINE11_V2_PINS.asOf, frames: { "1h": { pages } } }));
  // 5m receipts around the roll for both contracts (ESZ = ESU + 40 on every common bar).
  const asOfMs = Date.parse(ENGINE11_V2_PINS.asOf);
  for (const [full, k] of [["ESU2026", 0], ["ESZ2026", SPREAD]]) {
    for (const item of planRequests(full, { asOfMs }).filter((x) => x.resolution === "5min" && x.toMs > SWITCH - 4 * 86400000 && x.fromMs < SWITCH)) {
      const url = requestUrl(item);
      const results = synthBars(item.fromMs, item.toMs, 300000).map((b) => ({ ticker: full === "ESU2026" ? "ESU6" : "ESZ6", window_start: String(BigInt(b.ms) * 1000000n), open: b.open + k, high: b.high + k, low: b.low + k, close: b.close + k, volume: b.volume }));
      const body = Buffer.from(JSON.stringify({ results }));
      const file = receiptPath(path.join(e11, "receipts"), full, "5min", url);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify({ request: url, nextUrl: null, httpStatus: 200, bodySha256: sha(body), bodyBase64: body.toString("base64") }));
    }
  }
  return { root, e11, out: path.join(root, "zones") };
}

test("roll offset = new close - old close on the last common bar before the switch", () => {
  const S = 10_000;
  const r = rollOffsetFromBars([{ timeMs: 8000, close: 100 }, { timeMs: 9000, close: 101 }, { timeMs: 10000, close: 999 }],
    [{ timeMs: 8000, close: 140 }, { timeMs: 9000, close: 142 }, { timeMs: 10000, close: 1 }], S);
  assert.equal(r.offset, 41);
  assert.equal(rollOffsetFromBars([{ timeMs: 1, close: 1 }], [{ timeMs: 2, close: 1 }], S), null);
});

test("adjustSeries back-adjusts to the newest contract and drops bars without a known offset", () => {
  const order = ["ESM2026", "ESU2026", "ESZ2026"];
  const rows = [{ time: 1, open: 1, high: 2, low: 0, close: 1, contract: "ESM2026" }, { time: 2, open: 10, high: 11, low: 9, close: 10, contract: "ESU2026" }, { time: 3, open: 50, high: 51, low: 49, close: 50, contract: "ESZ2026" }];
  const a = adjustSeries(rows, { ESU2026: 5, ESZ2026: 40 }, order);
  assert.deepEqual(a.bars.map((b) => b.adj), [45, 40, 0]);
  assert.equal(a.bars[1].close, 50);
  const b = adjustSeries(rows, { ESU2026: null, ESZ2026: 40 }, order);
  assert.equal(b.dropped, 1);
  assert.deepEqual(b.missingRolls, ["ESU2026"]);
  assert.equal(shortTicker("ESZ2026"), "ESZ6");
});

test("mergeLive appends only bars after the history; next-contract offset from common 1h bars", () => {
  const S = switchOutMs("ESZ2026") / 1000;
  const hist = [{ time: S - 7200, close: 100, contract: "ESZ2026" }, { time: S - 3600, close: 101, contract: "ESZ2026" }];
  const offsets = {};
  const live = { contract: "ESH2027", bars: [{ time: S - 3600, close: 131 }, { time: S + 3600, close: 135 }] };
  const m = mergeLive(hist, live, offsets);
  assert.equal(offsets.ESH2027, 30);
  assert.equal(m.rows.length, 3);
  assert.equal(m.rows[2].contract, "ESH2027");
});

test("replay + current from synthetic Engine 11 pages: derived levels only, traded-contract prices, no lookahead", async () => {
  const fx = await fixtureRoot();
  try {
    const idx = await runReplay({ engine11Root: fx.e11, outRoot: fx.out, from: "2026-07", to: "2026-11" });
    assert.equal(idx.complete, true);
    assert.equal(idx.missingRolls.length, 0);
    assert.ok(idx.months.length >= 4);
    const aug = JSON.parse(await readFile(path.join(fx.out, "replay", "2026-08.json"), "utf8"));
    assert.equal(aug.contract, "ESU6");
    assert.equal(aug.offsetToCurrent, SPREAD);
    const oct = JSON.parse(await readFile(path.join(fx.out, "replay", "2026-10.json"), "utf8"));
    assert.equal(oct.contract, "ESZ6");
    assert.equal(oct.offsetToCurrent, 0);
    for (const doc of [aug, oct]) {
      const txt = JSON.stringify(doc);
      assert.ok(!/"open"|"close"|"volume"|"bars"/.test(txt), "no raw bars in the output");
      for (const z of doc.zones) { assert.ok(z.low < z.mid && z.mid < z.high); assert.ok(["TIME", "REJECTION", "DEPARTURE"].includes(z.type)); }
    }
    // Reused when nothing changed.
    assert.equal((await runReplay({ engine11Root: fx.e11, outRoot: fx.out, from: "2026-07", to: "2026-11" })).reused, true);
    const cur = await runCurrent({ engine11Root: fx.e11, outRoot: fx.out, port: null, nowMs: Date.parse("2026-11-28T00:00:00Z") });
    assert.equal(cur.basis, "ESZ6");
    assert.equal(cur.live.ok, false);
    assert.ok(Array.isArray(cur.zones) && Array.isArray(cur.watchLines) && Array.isArray(cur.airPockets));
  } finally { await rm(fx.root, { recursive: true, force: true }); }
});

test("a replay month does not change when later bars change (no lookahead)", () => {
  const bars = synthBars(Date.parse("2026-06-01T00:00:00Z"), Date.parse("2026-09-30T00:00:00Z"), 3600000)
    .map((b) => ({ time: b.ms / 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, contract: "ESU2026", adj: 0, session: new Date(b.ms + 7 * 3600000).toISOString().slice(0, 10) }));
  const starts = monthStarts(bars);
  const a = surveyMonth(bars, starts, "2026-08");
  const T = a.T;
  const changed = bars.map((b) => (b.time >= T ? { ...b, high: b.high + 300, close: b.close + 250, open: b.open + 250, low: b.low + 200 } : b));
  const b = surveyMonth(changed, starts, "2026-08");
  assert.deepEqual(a.record, b.record);
});

test("indicatorRecord keeps only levels and shifts them", () => {
  const rec = indicatorRecord({ price: 100, proposals: [{ type: "TIME", tier: "MINOR", low: 80, high: 115, mid: 98, recurrenceScore: 3.2 }], gaps: [{ label: "AIR_POCKET", gapFrom: 115, gapTo: 200, gapVolumeRel: 0.1 }], roundNumberLevels: [{ level: 200, status: "WATCH" }, { level: 100, status: "IN_ZONE" }] }, { shift: 10 });
  assert.equal(rec.zones[0].mid, 107.5); // rule 11: dead center of 90–125
  assert.equal(rec.zones[0].surveyorMid, 108);
  assert.equal(rec.zones[0].width, 35);
  assert.deepEqual(rec.watchLines.map((w) => w.price), [210]);
  assert.deepEqual(rec.airPockets[0], { low: 125, high: 210, gapVolumeRel: 0.1, borderline: false });
});

async function call(router, url) {
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; },
      type() { return this; }, json(b) { resolve({ status: this.statusCode, body: b }); }, send(b) { resolve({ status: this.statusCode, body: JSON.parse(b) }); } };
    const u = new URL(url, "http://x");
    router.handle({ method: "GET", url, path: u.pathname, query: Object.fromEntries(u.searchParams) }, res, () => resolve({ status: 404, body: null }));
  });
}

test("endpoints: off by default, read-only files when on, month validated", async () => {
  const files = { "/z/current.json": '{"zones":[]}', "/z/replay/2026-08.json": '{"month":"2026-08"}', "/z/replay/index.json": '{"months":[]}' };
  const read = async (f) => { if (files[f] === undefined) throw Error("ENOENT"); return files[f]; };
  const off = makeEngine1ZonesRouter({ env: {}, root: "/z", read });
  assert.equal((await call(off, "/engine1/zones")).status, 404);
  const on = makeEngine1ZonesRouter({ env: { ENGINE1_ZONES_ENABLED: "true" }, root: "/z", read });
  assert.deepEqual((await call(on, "/engine1/zones")).body, { zones: [] });
  assert.equal((await call(on, "/engine1/zones/replay?month=2026-08")).body.month, "2026-08");
  assert.deepEqual((await call(on, "/engine1/zones/replay/months")).body, { months: [] });
  assert.equal((await call(on, "/engine1/zones/replay?month=../x")).status, 400);
  assert.equal((await call(on, "/engine1/zones/replay?month=2021-01")).status, 503);
});
