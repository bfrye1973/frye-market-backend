// Strategies: chart route for our ABC detector. SYNTHETIC bars only (no market data in the repo).
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { makeAbcDetectorRouter, chartViewOfAbc } from "../routes/strategiesAbcDetector.js";
import { detectAbcSetupsV1 } from "../logic/strategies/abcDetectorV1.js";

const T0 = Date.parse("2026-11-30T15:00:00Z"), M = 600000, q = x => Math.round(x * 4) / 4;
function walk(points, step = 3) {
  const bars = []; let prev = points[0];
  for (const p of points.slice(1)) {
    const n = Math.max(1, Math.ceil(Math.abs(p - prev) / step));
    for (let k = 1; k <= n; k++) {
      const c = k === n ? p : q(prev + ((p - prev) * k) / n), o = bars.length ? bars[bars.length - 1].close : points[0];
      bars.push({ time: (T0 + bars.length * M) / 1000, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c });
    }
    prev = p;
  }
  return bars;
}
const BARS = walk([5030, 5000, 5069, 5048.5, 5077.25, 5040, 4995]);
const END = T0 + BARS.length * M;

test("chart view keeps 0/A/B/C, 50% of C, Inv and status; drops setups older than the window", () => {
  const r = detectAbcSetupsV1({ bars: BARS, tfMinutes: 10, config: { swingPts: [10] } });
  const v = chartViewOfAbc(r, { nowMs: END, hours: 24 });
  const s = v.find(x => x.direction === "UP" || x.side === "BEARISH") || v[0];
  assert.ok(s, "one setup");
  assert.equal(s.points.a.price, 5069);
  assert.equal(s.points.b.price, 5048.5);
  assert.equal(s.inv, 5048.5);
  assert.ok(Number.isFinite(s.mid50C));
  assert.equal(chartViewOfAbc(r, { nowMs: END + 48 * 3600e3, hours: 12 }).length, 0);
});

test("route: GET returns evidence-only chart setups from injected bars, never a trade instruction", async () => {
  const app = express();
  app.use("/x", makeAbcDetectorRouter({ fetchBars: async () => ({ bars: BARS }), now: () => END }));
  const srv = app.listen(0); const port = srv.address().port;
  try {
    const j = await (await fetch(`http://127.0.0.1:${port}/x?tf=10m&hours=24`)).json();
    assert.equal(j.evidenceOnly, true); assert.equal(j.noExecution, true); assert.equal(j.noTradeInstruction, true);
    assert.ok(Array.isArray(j.setups) && j.setups.length > 0);
    const one = await (await fetch(`http://127.0.0.1:${port}/x?tf=10m&hours=24&per=1`)).json();
    assert.ok(one.setups.length <= j.setups.length && one.setups.length >= 1);
    const v2 = await (await fetch(`http://127.0.0.1:${port}/x?tf=10m&hours=24&rules=v2`)).json();
    assert.equal(v2.rules, "v2"); assert.equal(j.rules, "v1");
    assert.ok(!/\b(buy|sell|long|short)\b/i.test(JSON.stringify(j.setups.map(s => [s.status, s.statusReason]))));
  } finally { srv.close(); }
});
