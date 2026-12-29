// ES Master meter refactor (Engine 28 Gear Coach, Dec 9 2026): the live route's output must stay byte-identical.
// Golden hashes were taken from the route BEFORE the formula moved to esMarketMeterCore.js, with the same
// synthetic bars and a fixed clock. Synthetic bars only (no market data).
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import router from "../routes/futuresMarketMeter.js";
import { computeEsMeterFromBars, computeTimeframeMeter, TF_CONFIG } from "../logic/futuresMeter/esMarketMeterCore.js";
import { synthBars } from "./fixtures/gearCoach/syntheticBars.js";

const NOW = Date.parse("2099-01-07T18:00:00Z");
const GOLDEN = {
  normal: { sha256: "8abae8b78e3274698ac2572d14e83de3f4b75f1794f487db05b0addbb3d2f44c", bytes: 5625 },
  fail4h: { sha256: "888efb04153f2f34b98ddec13375652672f894d1e6f0d5c8c60bfa7749d83f5d", bytes: 4885 },
  short: { sha256: "6f1cadc990b17b208a6fe2ec34b8c41c26418b72a6004334464f729699f69676", bytes: 4820 },
};

async function routeBody(mode) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = new URL(String(url));
    if (u.pathname === "/api/v1/futures/ohlc") {
      const tf = u.searchParams.get("timeframe");
      if (tf === "4h" && mode === "fail4h") return new Response("boom", { status: 502 });
      const n = tf === "1d" && mode === "short" ? 40 : Number(u.searchParams.get("limit"));
      return new Response(JSON.stringify(synthBars(tf, n, Math.floor(NOW / 1000) - 7200, { phase: tf.length })), { status: 200 });
    }
    return realFetch(url, opts);
  };
  const app = express();
  app.use("/m", router);
  const server = app.listen(0);
  mock.timers.enable({ apis: ["Date"], now: NOW });
  try {
    const r = await realFetch(`http://127.0.0.1:${server.address().port}/m?symbol=ES`);
    return await r.text();
  } finally {
    mock.timers.reset();
    globalThis.fetch = realFetch;
    server.close();
  }
}

for (const mode of Object.keys(GOLDEN)) {
  test(`live route output byte-identical to before the refactor (${mode})`, async () => {
    const text = await routeBody(mode);
    assert.equal(text.length, GOLDEN[mode].bytes);
    assert.equal(crypto.createHash("sha256").update(text).digest("hex"), GOLDEN[mode].sha256);
    if (mode === "normal") {
      const j = JSON.parse(text);
      assert.ok(Number.isFinite(j.master.score));
      for (const tf of Object.keys(TF_CONFIG)) assert.equal(j.lights[tf].ok, true, tf);
    }
  });
}

test("shared pure function gives the route's lights and master for the same bars", async () => {
  const j = JSON.parse(await routeBody("normal"));
  const barsByTf = {};
  for (const tf of Object.keys(TF_CONFIG)) barsByTf[tf] = synthBars(tf, 260, Math.floor(NOW / 1000) - 7200, { phase: tf.length });
  const m = computeEsMeterFromBars(barsByTf);
  assert.equal(m.master.score, j.master.score);
  for (const tf of Object.keys(TF_CONFIG)) {
    assert.equal(m.lights[tf].score, j.lights[tf].score, tf);
    assert.equal(m.lights[tf].state, j.lights[tf].state, tf);
    assert.equal(m.lights[tf].reason, j.lights[tf].reason, tf);
  }
  assert.equal(computeTimeframeMeter("10m", barsByTf["10m"].slice(0, 59)).reason, "INSUFFICIENT_BARS");
});

test("noVolume copy (owner Dec 29 2026): volume left out, default unchanged", () => {
  const barsByTf = {};
  for (const tf of Object.keys(TF_CONFIG)) barsByTf[tf] = synthBars(tf, 260, Math.floor(NOW / 1000) - 7200, { phase: tf.length });
  const normal = computeEsMeterFromBars(barsByTf);
  assert.deepEqual(computeEsMeterFromBars(barsByTf, {}).master, normal.master); // no option = the live formula
  const nv = computeEsMeterFromBars(barsByTf, { noVolume: true });
  for (const tf of Object.keys(TF_CONFIG)) assert.equal(nv.lights[tf].components.liquidity, 0);
  // Same bars with very different volume: the no-volume reading does not move, the normal one does.
  const loud = Object.fromEntries(Object.entries(barsByTf).map(([tf, bars]) => [tf, bars.map((b, i) => ({ ...b, volume: i > bars.length - 4 ? b.volume * 20 : b.volume }))]));
  assert.equal(computeEsMeterFromBars(loud, { noVolume: true }).master.score, nv.master.score);
  assert.notEqual(computeEsMeterFromBars(loud).master.score, normal.master.score);
  assert.ok(nv.master.score >= 0 && nv.master.score <= 100);
});
