// The ES Master history route end to end, on a made-up feed and a fake clock (Engine 19, Dec 31 2026). No network.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import router from "../routes/esMasterHistory.js";
import { TF_SEC } from "../logic/futuresMeter/esMasterHistory.js";

delete process.env.REPLAY_DATA_DIR; // never touch a real saved history with made-up readings

const CLOSE = Date.parse("2026-06-24T15:00:00Z") / 1000; // a 10m close, soon after the history starts
const OPEN = CLOSE - 600, FIXED = CLOSE - 1200;          // FIXED = the candle the feed corrects later
const DAYS = { "10m": 12, "30m": 20, "1h": 35, "4h": 90, "1d": 420 };
const price = (t) => 6000 + 40 * Math.sin(t / 9000) + 15 * Math.sin(t / 2300);

function reply(tf, now, corrected) {
  const sec = TF_SEC[tf], out = [];
  for (let t = Math.floor((now - DAYS[tf] * 86400) / sec) * sec; t < now; t += sec) {
    const o = price(t), c = price(t + sec);
    out.push({ time: t, open: o, high: Math.max(o, c) + 2, low: Math.min(o, c) - 2, close: c, volume: 100 });
  }
  if (tf === "10m") for (const b of out) {
    if (b.time + sec > now || (b.time === FIXED && !corrected)) { b.close += 80; b.high += 80; } // still forming, or wrong at first
  }
  return out;
}

test("route: no reading for a candle that closes during the fetch; the next refresh adds it and repairs a corrected one", async () => {
  let corrected = false, crossTo = null;
  const setNow = (sec) => mock.timers.setTime(sec * 1000);
  mock.timers.enable({ apis: ["Date"], now: (CLOSE - 2) * 1000 });
  mock.method(globalThis, "fetch", async (url) => {
    const q = new URL(url).searchParams;
    if (q.get("debug") === "1") return { ok: true, json: async () => ({ resolvedSymbol: "ESU6" }) };
    const bars = reply(q.get("timeframe"), Date.now() / 1000, corrected);
    if (q.get("timeframe") === "10m" && crossTo) setNow(crossTo); // the candle closes right after its bars were read
    return { ok: true, json: async () => bars };
  });
  const server = express().use("/h", router).listen(0);
  const get = () => new Promise((ok, no) => http.get({ port: server.address().port, path: "/h", agent: false }, (res) => {
    let s = ""; res.on("data", (d) => { s += d; }); res.on("end", () => ok(JSON.parse(s)));
  }).on("error", no));
  try {
    crossTo = CLOSE + 1;
    const a = await get();
    assert.equal(a.ok, true, a.error);
    assert.equal(a.version, "esMasterHistory.v4");
    assert.equal(a.partial, false);
    assert.equal(a.rows.at(-1).time, OPEN); // not CLOSE: its bars were read while it was still forming

    corrected = true; crossTo = null;
    setNow(CLOSE + 400);
    let b = await get(); // answers from memory and refreshes behind it
    for (let i = 0; i < 200 && b.rows.at(-1).time < CLOSE; i += 1) { await new Promise((r) => setTimeout(r, 20)); b = await get(); }
    assert.equal(b.rows.at(-1).time, CLOSE);
    assert.equal(b.rows.length, a.rows.length + 1);
    assert.equal(new Set(b.rows.map((r) => r.time)).size, b.rows.length);
    const at = (j, t) => j.rows.find((r) => r.time === t).master;
    assert.notEqual(at(b, FIXED + 600), at(a, FIXED + 600));  // the corrected candle's reading was repaired
    assert.equal(at(b, FIXED), at(a, FIXED));                 // the one before it did not move
  } finally {
    server.close(); mock.restoreAll(); mock.timers.reset();
  }
});
