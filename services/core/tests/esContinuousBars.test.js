// ES Master history across quarterly rolls (owner Dec 12 2026). Synthetic bars only.
import test from "node:test";
import assert from "node:assert/strict";
import { contractChain, fetchPlan, fullOfTicker, stitchContinuous } from "../logic/futuresMeter/esContinuousBars.js";
import { dailySessionOpenSec, esMasterAt, prepareBars, normalizeBars } from "../logic/futuresMeter/esMasterHistory.js";
import { switchOutMs } from "../logic/engine11/historyV2/contracts.js";

const sec = (iso) => Math.floor(Date.parse(iso) / 1000);

test("live ticker -> full contract id", () => {
  assert.equal(fullOfTicker("ESZ6", Date.parse("2026-12-12T00:00:00Z")), "ESZ2026");
  assert.equal(fullOfTicker("ESH7", Date.parse("2026-12-12T00:00:00Z")), "ESH2027");
  assert.equal(fullOfTicker("ESU5", Date.parse("2026-12-12T00:00:00Z")), "ESU2025");
  assert.equal(fullOfTicker("NQZ6"), null);
});

test("chain: calendar contracts from the warm-up start to the live contract, switch times from the Engine 11 calendar", () => {
  const chain = contractChain({ fromSec: sec("2025-05-20T00:00:00Z"), liveFull: "ESZ2026" });
  assert.deepEqual(chain.map((c) => c.ticker), ["ESM5", "ESU5", "ESZ5", "ESH6", "ESM6", "ESU6", "ESZ6"]);
  const u6 = chain.find((c) => c.full === "ESU2026");
  assert.equal(new Date(u6.endSec * 1000).toISOString(), "2026-09-13T22:00:00.000Z"); // Sun 17:00 CDT
  assert.equal(chain.at(-1).endSec, Infinity); // the live contract runs to now even if the calendar rolled
  chain.slice(1).forEach((c, i) => assert.equal(c.startSec, chain[i].endSec));
});

test("fetch plan: daily reaches the oldest contracts, 10m only the recent ones", () => {
  const fromSec = sec("2026-06-23T00:00:00Z");
  const nowSec = sec("2026-12-12T00:00:00Z");
  const chain = contractChain({ fromSec: fromSec - 400 * 86400, liveFull: "ESZ2026" });
  const plan = fetchPlan({ fromSec, nowSec, chain });
  const of = (tf) => plan.filter((p) => p.tf === tf).map((p) => p.ticker);
  assert.deepEqual(of("10m"), ["ESU6", "ESZ6"]);
  assert.deepEqual(of("30m"), ["ESM6", "ESU6", "ESZ6"]); // the Jun 14 roll difference is measured on 30m
  assert.deepEqual(of("1d"), ["ESM5", "ESU5", "ESZ5", "ESH6", "ESM6", "ESU6", "ESZ6"]);
  assert.ok(plan.every((p) => p.days > 0 && p.days <= 800));
});

// Two contracts with the new one trading +50 above the old one (carry). Same synthetic path.
function twoContracts() {
  const roll = Math.floor(switchOutMs("ESU2026") / 1000);
  const mk = (from, to, add, vol) => {
    const out = [];
    for (let t = from; t < to; t += 600) {
      const p = 6500 + (t - from) / 6000 + add;
      out.push({ time: t, open: p, high: p + 1, low: p - 1, close: p, volume: vol });
    }
    return out;
  };
  const start = roll - 10 * 86400, end = roll + 10 * 86400;
  return {
    roll,
    per: {
      ESU2026: { "10m": mk(start, end, 0, 1000) },
      ESZ2026: { "10m": mk(start, end, 50, 10) },
    },
  };
}

test("stitch: older contract shifted by the roll difference, newest prices untouched, no jump at the roll", () => {
  const { roll, per } = twoContracts();
  const chain = contractChain({ fromSec: roll - 5 * 86400, liveFull: "ESZ2026" });
  assert.deepEqual(chain.map((c) => c.full), ["ESU2026", "ESZ2026"]);
  const { bars, rolls, shifts } = stitchContinuous(chain, per);
  assert.equal(rolls.length, 1);
  assert.equal(rolls[0].diff, 50);
  assert.equal(rolls[0].measuredOn, "10m");
  assert.deepEqual(shifts, { ESU2026: 50, ESZ2026: 0 });
  const ten = bars["10m"];
  // One bar per time, old contract before the switch (its volume), new one from the switch.
  assert.equal(new Set(ten.map((b) => b.time)).size, ten.length);
  assert.ok(ten.filter((b) => b.time < roll).every((b) => b.volume === 1000));
  assert.ok(ten.filter((b) => b.time >= roll).every((b) => b.volume === 10));
  // Newest contract = live prices; the step across the roll is the normal bar-to-bar step.
  const after = ten.find((b) => b.time >= roll);
  assert.equal(after.close, per.ESZ2026["10m"].find((b) => b.time === after.time).close);
  const i = ten.indexOf(after);
  assert.ok(Math.abs(ten[i].close - ten[i - 1].close) < 1);
});

test("stitch: a roll whose difference cannot be measured fails (never stitched blind)", () => {
  const { roll, per } = twoContracts();
  const chain = contractChain({ fromSec: roll - 5 * 86400, liveFull: "ESZ2026" });
  per.ESZ2026["10m"] = per.ESZ2026["10m"].filter((b) => b.time >= roll); // no common bar before the switch
  assert.throws(() => stitchContinuous(chain, per), /ROLL_DIFF_UNMEASURED/);
});

test("stitch: daily bars belong to the contract selected when their session opens", () => {
  const roll = Math.floor(switchOutMs("ESU2026") / 1000); // Sun Sep 13 2026 22:00 UTC
  const day = (label, close) => ({ time: sec(`${label}T00:00:00Z`), open: close, high: close + 5, low: close - 5, close, volume: 1 });
  const per = {
    ESU2026: { "1d": [day("2026-09-10", 6500), day("2026-09-13", 6510)] },
    ESZ2026: { "1d": [day("2026-09-10", 6550), day("2026-09-13", 6560)] },
  };
  const chain = contractChain({ fromSec: roll - 5 * 86400, liveFull: "ESZ2026" });
  const { bars, rolls } = stitchContinuous(chain, per);
  assert.equal(rolls[0].measuredOn, "1d");
  assert.equal(rolls[0].diff, 50);
  // Label Sep 10 (Friday session) = old contract shifted +50; label Sep 13 (Monday session, opens at the switch) = new.
  assert.deepEqual(bars["1d"].map((b) => b.close), [6550, 6560]);
});

test("daily label -> session open (17:00 Chicago on the label day)", () => {
  assert.equal(new Date(dailySessionOpenSec(sec("2026-12-09T00:00:00Z")) * 1000).toISOString(), "2026-12-09T23:00:00.000Z");
  assert.equal(new Date(dailySessionOpenSec(sec("2026-07-01T00:00:00Z")) * 1000).toISOString(), "2026-07-01T22:00:00.000Z");
  assert.equal(dailySessionOpenSec(sec("2026-07-01T05:00:00Z")), sec("2026-07-01T05:00:00Z")); // not a label: unchanged
});

// 100 days of 10m bars on the ES schedule (23:00 -> 22:00 UTC, Mon-Fri sessions) and Polygon-style
// daily bars (label = 00:00 UTC of the session-open day).
function esLike() {
  const ten = [];
  const start = sec("2026-08-16T23:00:00Z"); // a Sunday open
  let p = 6800;
  for (let t = start, i = 0; t < start + 105 * 86400; t += 600, i += 1) {
    const d = new Date(t * 1000);
    const h = d.getUTCHours(), dow = d.getUTCDay();
    if (h === 22) continue; // daily halt
    if (dow === 6 || (dow === 5 && h >= 22) || (dow === 0 && h < 23)) continue; // weekend
    const o = p; p += Math.sin(i / 9) * 2 + 0.05;
    ten.push({ time: t, open: o, high: Math.max(o, p) + 1, low: Math.min(o, p) - 1, close: p, volume: 100 });
  }
  const days = new Map();
  for (const b of ten) {
    const label = Math.floor((b.time + 3600) / 86400) * 86400 - 86400; // session opened the day before at 23:00
    const a = days.get(label);
    if (!a) days.set(label, { ...b, time: label });
    else { a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low); a.close = b.close; a.volume += b.volume; }
  }
  const agg = (s) => {
    const m = new Map();
    for (const b of ten) {
      const k = Math.floor(b.time / s) * s;
      const a = m.get(k);
      if (!a) m.set(k, { ...b, time: k });
      else { a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low); a.close = b.close; a.volume += b.volume; }
    }
    return [...m.values()];
  };
  return { "10m": ten, "30m": agg(1800), "1h": agg(3600), "4h": agg(14400), "1d": [...days.values()] };
}

test("no lookahead from daily labels: a mid-session reading ignores the day's finished daily bar", () => {
  const raw = esLike();
  const t = sec("2026-11-26T18:00:00Z"); // Thursday session (opened Wed 23:00 UTC, label Wed Nov 25)
  // Remove every bar not yet started at t, and the daily bar of the session still running.
  const cut = Object.fromEntries(Object.entries(raw).map(([tf, b]) => [tf, b.filter((x) => (tf === "1d" ? dailySessionOpenSec(x.time) + 86400 <= t : x.time < t))]));
  const full = esMasterAt(prepareBars(raw), t);
  const part = esMasterAt(prepareBars(cut), t);
  assert.equal(full.master, part.master);
  assert.ok(Number.isFinite(full.lights["1d"]));
  assert.equal(full.lights["1d"], part.lights["1d"]);
  // The old (face-value label) timing would read the finished Thursday bar at 18:00 Thursday.
  const naive = esMasterAt(Object.fromEntries(Object.entries(raw).map(([tf, b]) => [tf, normalizeBars(b)])), t);
  assert.notEqual(naive.lights["1d"], full.lights["1d"]);
});
