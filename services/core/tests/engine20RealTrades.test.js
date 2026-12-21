// Engine 20 — Gate 2a (#986, game plan Dec 21): the 11 real Strategy 1 PAPER trades (Nov 30 – Dec 17 2026), management
// only, under today's Engine 9 v2 rules. The machine must reproduce the Engine 9 v2 proof (#993; #986 comment 7891043803):
// +57.0 pts in total, and each trade's exits.
//
// No market data in the repo. The fixture holds only the journal facts (entry, stop, plan blocks) and the favourable
// excursions that drive Engine 9 (derived from the server's 1m archive). The test builds synthetic 1m bars through those
// points and calls the real `advanceManagement`, one closed bar per step like the live runner, booking each exit as the
// Engine 10 journal does. No rule is copied here.
//
// Optional real-data check (server / local only, never CI): set ENGINE20_PROOF_DIR to a folder holding `journal.json`
// (GET /api/v1/trade-journal?accountMode=PAPER) and `bars1m.json` (GET /api/v1/es-bar-archive?tf=1m&from=2026-11-29&to=2026-12-18).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { advanceManagement } from "../logic/engine9/v2/advanceManagement.js";
import { readPolicy } from "../logic/engine9/v2/rules.js";
import { isExpectedGap } from "../jobs/engine9ManageTradesV2.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures", "engine20", "real-paper-trades-20261130-20261217.json"), "utf8"));
const MIN = 60000, TICK = 0.25;
const sgn = (d) => (d === "SHORT" ? -1 : 1);
const r2 = (x) => Math.round(x * 100) / 100;

/** Synthetic 1m bars: the fill's own minute, then one tick per bar through the favourable-excursion points. */
function syntheticBars(t) {
  const entryMin = Math.floor(Date.parse(t.entry.time) / MIN) * MIN;
  const px = (fav) => t.entry.price + sgn(t.direction) * fav;
  const closes = [];
  for (let k = 1; k < t.favorablePath.length; k++) {
    const a = t.favorablePath[k - 1], b = t.favorablePath[k];
    const n = Math.round(Math.abs(b - a) / TICK);
    for (let j = 1; j <= n; j++) closes.push(px(a + ((b - a) * j) / n));
  }
  const bars = [{ time: entryMin / 1000, open: t.entry.price, high: t.entry.price, low: t.entry.price, close: t.entry.price }];
  for (const c of closes) {
    const o = bars.at(-1).close;
    bars.push({ time: bars.at(-1).time + 60, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c });
  }
  for (let i = 0; i < 5; i++) { const c = bars.at(-1).close; bars.push({ time: bars.at(-1).time + 60, open: c, high: c, low: c, close: c }); }
  return bars;
}

/** Live-runner loop: one call per closed 1m bar; exits booked in the journal shape, the journal is the truth. */
function manage(t, bars) {
  const trade = {
    tradeId: t.tradeId, direction: t.direction, status: "OPEN",
    entry: { price: t.entry.price, time: t.entry.time, marketEntry: { contract: t.entry.contract } },
    qty: { remainingQty: t.originalQty },
    openingPlan: { officialStopPrice: t.officialStopPrice, threeBlockManagement: { blocks: t.blocks.map((b, i) => ({ ...b, sequence: i + 1 })) } },
    events: [],
  };
  const firstEligible = Math.floor(Date.parse(t.entry.time) / MIN) * MIN + MIN;
  const policy = readPolicy({});
  let state = null;
  const exits = [], flags = [];
  for (let i = 0; i < bars.length && trade.qty.remainingQty > 0; i++) {
    if (bars[i].time * 1000 < firstEligible) continue;
    const nowMs = bars[i].time * 1000 + MIN;
    const step = advanceManagement({ state, trade, feed: { bars: bars.slice(Math.max(0, i - 3000), i + 1), contractOk: true }, nowMs, policy, isExpectedGap, barMs: MIN });
    state = step.state;
    for (const a of step.alerts ?? []) if (a.type !== "BREAKEVEN_ARMED") flags.push(a.type);
    for (const e of step.effects ?? []) {
      if (e.retry) continue;
      trade.events.push({ ts: new Date(nowMs).toISOString(), blockId: e.blockId, fillQuantity: e.fillQuantity, fillPrice: e.fillPrice, exitReason: e.exitReason });
      trade.qty.remainingQty = e.remainingQuantity;
      exits.push({ blockId: e.blockId, qty: e.fillQuantity, price: e.fillPrice, exitReason: e.exitReason, stopReason: e.stopReason ?? null });
    }
    if (trade.qty.remainingQty <= 0) trade.status = "CLOSED";
  }
  const points = r2(exits.reduce((s, x) => s + sgn(t.direction) * (x.price - t.entry.price) * x.qty, 0));
  return { exits, points, flags, remaining: trade.qty.remainingQty };
}

test("Gate 2a: the fixture is the 11 real PAPER trades, Nov 30 – Dec 17, with the journal's plan", () => {
  assert.equal(FIX.trades.length, 11);
  assert.equal(FIX.trades[0].entry.time, "2026-11-30T11:00:57.315Z");
  assert.equal(FIX.trades.at(-1).entry.time, "2026-12-17T07:05:54.830Z");
  for (const t of FIX.trades) {
    assert.ok(sgn(t.direction) * (t.entry.price - t.officialStopPrice) > 0, `${t.tradeId}: stop on the right side`);
    assert.equal(t.blocks[0].blockId, "BLOCK_1");
  }
});

for (const t of FIX.trades) {
  test(`Gate 2a: ${t.entry.time.slice(0, 16)}Z ${t.direction} ${t.entry.price} x${t.originalQty} -> ${t.expected.points} pts (real advanceManagement)`, () => {
    const got = manage(t, syntheticBars(t));
    assert.equal(got.remaining, 0, "the trade closes");
    assert.deepEqual(got.flags, [], "no Engine 9 v2 flags (gaps, ambiguous bars, contract)");
    assert.deepEqual(got.exits, t.expected.exits);
    assert.equal(got.points, t.expected.points);
  });
}

test("Gate 2a: total over the 11 trades = +57.0 pts (Engine 9 v2 proof, #993)", () => {
  const total = r2(FIX.trades.reduce((s, t) => s + manage(t, syntheticBars(t)).points, 0));
  assert.equal(total, 57.0);
  assert.equal(FIX.expectedTotalPoints, 57.0);
});

const PROOF_DIR = process.env.ENGINE20_PROOF_DIR;
test("Gate 2a on the real 1m archive (only with ENGINE20_PROOF_DIR; never in CI)", { skip: !PROOF_DIR && "ENGINE20_PROOF_DIR not set" }, () => {
  const journal = JSON.parse(fs.readFileSync(path.join(PROOF_DIR, "journal.json"), "utf8")).trades;
  const all = JSON.parse(fs.readFileSync(path.join(PROOF_DIR, "bars1m.json"), "utf8")).bars;
  let total = 0;
  for (const t of FIX.trades) {
    assert.ok(journal.some((j) => j.tradeId === t.tradeId), `${t.tradeId} in the journal`);
    const entryMs = Date.parse(t.entry.time);
    const bars = all.filter((b) => b.contract === t.entry.contract && b.time * 1000 >= entryMs - 5 * MIN);
    const got = manage(t, bars);
    assert.deepEqual(got.exits, t.expected.exits, t.tradeId);
    assert.deepEqual(got.flags, [], t.tradeId);
    total += got.points;
  }
  assert.equal(r2(total), 57.0);
});
