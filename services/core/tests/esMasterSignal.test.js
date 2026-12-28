// ES Master Signal (shadow, owner Dec 27 2026). Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import { esMasterAt, normalizeBars, TF_SEC } from "../logic/futuresMeter/esMasterHistory.js";
import { buildEsMasterSignalRawAsync, smoothSignal } from "../logic/futuresMeter/esMasterSignal.js";

const T0 = Date.parse("2026-11-01T00:00:00Z") / 1000;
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
const norm = (bars) => Object.fromEntries(Object.entries(bars).map(([tf, b]) => [tf, normalizeBars(b)]));

test("closed candles only: a spike inside a forming 1h / 4h candle does not move the reading", () => {
  const bars = synth();
  const t = T0 + 22 * 86400 + 3 * 3600 + 1200; // 20 min into an hour
  const base = esMasterAt(norm(bars), t, { closedOnly: true }).master;
  // A big spike in the 10m bars of the forming hour changes the live reading but not the closed-only one.
  const spiked = JSON.parse(JSON.stringify(bars));
  for (const b of spiked["10m"]) if (b.time >= t - 1200 && b.time < t) { b.close += 40; b.high += 40; }
  const live = esMasterAt(norm(bars), t).master;
  const liveSpiked = esMasterAt(norm(spiked), t).master;
  const closedSpiked = esMasterAt(norm(spiked), t, { closedOnly: true });
  assert.notEqual(live, liveSpiked);
  // only the 10m part can see the spike; the higher parts are unchanged
  const closedBase = esMasterAt(norm(bars), t, { closedOnly: true });
  for (const tf of ["30m", "1h", "4h", "1d"]) assert.equal(closedSpiked.lights[tf], closedBase.lights[tf]);
  assert.ok(Number.isFinite(base));
});

test("closedOnly is off by default: ES Master readings unchanged", () => {
  const bars = norm(synth());
  const t = T0 + 22 * 86400 + 3 * 3600 + 1200;
  assert.equal(esMasterAt(bars, t).master, esMasterAt(bars, t, {}).master);
});

test("raw rows: one per completed 10m bar, incremental with `after`", async () => {
  const bars = synth();
  const from = T0 + 20 * 86400;
  const rows = await buildEsMasterSignalRawAsync(bars, { fromSec: from });
  assert.ok(rows.length > 100);
  assert.ok(rows.every((r, i) => i === 0 || r.time - rows[i - 1].time === TF_SEC["10m"]));
  const more = await buildEsMasterSignalRawAsync(bars, { fromSec: from, after: rows[50].time });
  assert.equal(more[0].time, rows[51].time);
});

test("signal = average of the last 3 raw readings", () => {
  const s = smoothSignal([{ time: 1, raw: 60 }, { time: 2, raw: 48 }, { time: 3, raw: 54 }, { time: 4, raw: 66 }]);
  assert.deepEqual(s.map((r) => r.signal), [60, 54, 54, 56]);
});
