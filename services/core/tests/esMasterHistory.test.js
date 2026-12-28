// ES Master history for the chart line (owner Dec 12 2026). Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import { buildEsMasterHistory, esMasterAt, esMasterBand, normalizeBars, TF_SEC } from "../logic/futuresMeter/esMasterHistory.js";
import { computeEsMeterFromBars } from "../logic/futuresMeter/esMarketMeterCore.js";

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
