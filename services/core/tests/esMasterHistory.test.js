// ES Master history for the chart line (owner Dec 12 2026). Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildEsMasterHistory, buildEsMasterHistoryAsync, ES_MASTER_HISTORY_VERSION, esMasterAt, esMasterBand, mergeRows, normalizeBars, rebuildAfter, TF_SEC } from "../logic/futuresMeter/esMasterHistory.js";
import { computeEsMeterFromBars } from "../logic/futuresMeter/esMarketMeterCore.js";
import { readCache } from "../routes/esMasterHistory.js";

const T0 = Date.parse("2026-11-01T00:00:00Z") / 1000;
// Synthetic gently trending series for every timeframe, built from one 10m path.
function synth(days = 30, drift = 0.05) {
  const ten = [];
  let p = 5000;
  for (let i = 0; i < days * 144; i += 1) {
    const o = p; p = p + drift + Math.sin(i / 7) * 0.8;
    ten.push({ time: T0 + i * 600, open: o, high: Math.max(o, p) + 0.5, low: Math.min(o, p) - 0.5, close: p, volume: 100 });
  }
  const agg = (sec) => {
    const m = new Map();
    for (const b of ten) {
      const k = Math.floor(b.time / sec) * sec;
      const a = m.get(k);
      if (!a) m.set(k, { ...b, time: k });
      else { a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low); a.close = b.close; a.volume += b.volume; }
    }
    return [...m.values()];
  };
  return { "10m": ten, "30m": agg(1800), "1h": agg(3600), "4h": agg(14400), "1d": agg(86400) };
}

test("bands (owner Dec 26 2026): under 50 red, 50 to under 60 yellow, 60 and up green", () => {
  assert.equal(esMasterBand(49.99), "RED");
  assert.equal(esMasterBand(50), "YELLOW");
  assert.equal(esMasterBand(59.99), "YELLOW");
  assert.equal(esMasterBand(60), "GREEN");
  assert.equal(esMasterBand(61.99), "GREEN");
  assert.equal(esMasterBand(null), null);
});

test("one reading per completed 10m bar from the start time, and only after `after`", () => {
  const bars = synth();
  const from = T0 + 20 * 86400;
  const rows = buildEsMasterHistory(bars, { fromSec: from });
  assert.ok(rows.length > 100);
  assert.ok(rows.every((r, i) => i === 0 || r.time - rows[i - 1].time === TF_SEC["10m"]));
  assert.ok(rows[0].time >= from);
  const more = buildEsMasterHistory(bars, { fromSec: from, after: rows[50].time });
  assert.equal(more[0].time, rows[51].time);
  assert.deepEqual(more.map((r) => r.master), rows.slice(51).map((r) => r.master));
});

test("no lookahead: a reading never changes when later bars are added", () => {
  const bars = synth();
  const t = T0 + 22 * 86400 + 3 * 3600;
  const cut = Object.fromEntries(Object.entries(bars).map(([tf, b]) => [tf, b.filter((x) => x.time < t)]));
  // Bars that started before t but are still forming at t come only from the 10m bars completed by t,
  // so cutting the higher timeframes at their start time keeps the same reading.
  const full = esMasterAt(Object.fromEntries(Object.entries(bars).map(([tf, b]) => [tf, normalizeBars(b)])), t);
  const part = esMasterAt(Object.fromEntries(Object.entries(cut).map(([tf, b]) => [tf, normalizeBars(b)])), t);
  assert.equal(full.master, part.master);
});

test("at a 4h close the reading equals the meter on completed bars (nothing forming but the day)", () => {
  const bars = Object.fromEntries(Object.entries(synth()).map(([tf, b]) => [tf, normalizeBars(b)]));
  const t = T0 + 25 * 86400; // midnight UTC: every timeframe's bar has just closed
  const done = Object.fromEntries(Object.entries(bars).map(([tf, b]) => [tf, b.filter((x) => x.time + TF_SEC[tf] <= t).slice(-260)]));
  assert.equal(esMasterAt(bars, t).master, computeEsMeterFromBars(done).master.score);
});

// Finished candles only (Strategy 2 -> Engine 19 order, Dec 30 2026).
const OPEN = T0 + 22 * 86400 + 3 * 3600; // start of the 10m candle under test
const CLOSE = OPEN + 600;
// What the feed returns at `now`, with the forming candle half built (far from where it will close).
function feedAt(full, now) {
  const out = Object.fromEntries(Object.entries(full).map(([tf, b]) => [tf, b.filter((x) => x.time < now)]));
  const ten = out["10m"], last = ten.at(-1);
  if (last.time + 600 > now) ten[ten.length - 1] = { ...last, high: last.high + 80, close: last.close + 80, volume: 40 };
  return out;
}

test("the candle still forming gets no reading; at exactly its close it gets one, equal to the finished candle's", async () => {
  const full = synth(), fromSec = CLOSE - 3 * 3600;
  const finished = buildEsMasterHistory(full, { fromSec }).find((r) => r.time === CLOSE);
  for (const [now, n] of [[OPEN + 240, 0], [CLOSE - 1, 0], [CLOSE, 1]]) {
    const bars = feedAt(full, now);
    const rows = buildEsMasterHistory(bars, { fromSec, nowSec: now });
    assert.deepEqual(await buildEsMasterHistoryAsync(bars, { fromSec, nowSec: now, chunk: 3 }), rows);
    assert.ok(rows.length > 10 && rows.every((r) => r.time <= now));
    assert.equal(rows.filter((r) => r.time === CLOSE).length, n);
    if (n) assert.deepEqual(rows.at(-1), finished);
  }
  // The bug this guards: without the cut-off the half-built candle gives a different reading.
  const bad = buildEsMasterHistory(feedAt(full, OPEN + 240), { fromSec, nowSec: CLOSE }).at(-1);
  assert.equal(bad.time, CLOSE);
  assert.notEqual(bad.master, finished.master);
});

test("a refresh rebuilds the last hour: a corrected candle changes its row, no time appears twice", () => {
  const full = synth(), fromSec = CLOSE - 6 * 3600, nowSec = CLOSE;
  const truth = buildEsMasterHistory(full, { fromSec, nowSec });
  const wrong = structuredClone(full);
  const i = wrong["10m"].findIndex((b) => b.time === OPEN - 1200);
  wrong["10m"][i].close += 60; wrong["10m"][i].high += 60;
  const saved = buildEsMasterHistory(wrong, { fromSec, nowSec });
  assert.notDeepEqual(saved, truth);
  const next = nowSec + 600;
  const fresh = buildEsMasterHistory(full, { fromSec, after: rebuildAfter(saved), nowSec: next });
  assert.equal(fresh.length, 7); // the last 6 saved rows and the new one
  const rows = mergeRows(saved, fresh);
  assert.deepEqual(rows, buildEsMasterHistory(full, { fromSec, nowSec: next }));
  assert.equal(new Set(rows.map((r) => r.time)).size, rows.length);
});

test("a refresh with missing candles never drops saved rows", () => {
  const saved = [1, 2, 3].map((time) => ({ time, master: 50 }));
  assert.equal(rebuildAfter(saved), -Infinity);
  assert.deepEqual(mergeRows(saved, []), saved);
  assert.deepEqual(mergeRows(saved, [{ time: 3, master: 51 }, { time: 4, master: 52 }]).map((r) => r.master), [50, 50, 51, 52]);
});

test("a saved v3 file is ignored, for both copies; a v4 file is read", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "es-master-"));
  try {
    const file = path.join(dir, "h.json"), rows = [{ time: 1, master: 50 }];
    const read = (version, variant) => { fs.writeFileSync(file, JSON.stringify({ version, rows })); return readCache(file, variant); };
    assert.equal(ES_MASTER_HISTORY_VERSION, "esMasterHistory.v4");
    assert.equal(read("esMasterHistory.v3", "full"), null);
    assert.equal(read("esMasterHistory.v3+novolume", "novolume"), null);
    assert.deepEqual(read("esMasterHistory.v4", "full"), rows);
    assert.deepEqual(read("esMasterHistory.v4+novolume", "novolume"), rows);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
