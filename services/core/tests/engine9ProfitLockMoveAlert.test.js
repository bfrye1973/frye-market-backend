// Owner request (Dec 5): phone "MOVE STOP" alerts for the 50% profit lock after P1, so the
// owner's hand-placed Schwab trade follows PAPER. Synthetic data; no network.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { maybeAlertProfitLockMove, MIN_STEP_POINTS } from "../logic/engine9/profitLockMoveAlert.js";
import { profitLockStop } from "../logic/engine9/profitLock.js";

const coreDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("alerts only beyond breakeven, only every >= 2 pts tighter, durable per trade, both directions", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e9-plalert-"));
  const env = { ENGINE8_PAPER_DATA_DIR: dir };
  const sent = [];
  const send = async (m) => { sent.push(m); return { ok: true }; };
  const L = { tradeId: "T1", direction: "LONG", entryPrice: 7344.75, remainingQty: 2, env, send };
  try {
    assert.equal(MIN_STEP_POINTS, 2);
    assert.equal(await maybeAlertProfitLockMove({ ...L, stop: 7306.75 }), null, "official stop: no alert");
    assert.equal(await maybeAlertProfitLockMove({ ...L, stop: 7344.75 }), null, "breakeven: covered by other alerts");
    assert.equal((await maybeAlertProfitLockMove({ ...L, stop: 7346.5 })).alerted, false, "+1.75 from breakeven: too small");
    assert.equal((await maybeAlertProfitLockMove({ ...L, stop: 7347 })).alerted, true);
    assert.equal(sent.at(-1).title, "MOVE STOP: LONG ES to 7347.00");
    assert.equal(sent.at(-1).priority, 1);
    assert.match(sent.at(-1).message, /locks \+2\.25 pts/);
    assert.equal((await maybeAlertProfitLockMove({ ...L, stop: 7348.5 })).alerted, false, "+1.5 since last alert");
    assert.equal((await maybeAlertProfitLockMove({ ...L, stop: 7370.25 })).alerted, true);
    assert.equal((await maybeAlertProfitLockMove({ ...L, stop: 7370.25 })).alerted, false, "same level never repeats");
    assert.equal(await maybeAlertProfitLockMove({ ...L, stop: 7380, remainingQty: 0 }), null, "trade closed: no alert");
    const S = { tradeId: "T2", direction: "SHORT", entryPrice: 7432.75, remainingQty: 2, env, send };
    assert.equal((await maybeAlertProfitLockMove({ ...S, stop: 7420 })).alerted, true);
    assert.equal(sent.at(-1).title, "MOVE STOP: SHORT ES to 7420.00");
    assert.equal(await maybeAlertProfitLockMove({ ...S, stop: 7440 }), null, "beyond entry the wrong way: no alert");
    assert.equal(sent.length, 3);
    // failed or hung sends never throw, never block > 3 s, and the level is retried next cycle
    assert.equal((await maybeAlertProfitLockMove({ ...L, stop: 7400, send: () => { throw new Error("x"); } })).alerted, false);
    const t0 = Date.now();
    assert.equal((await maybeAlertProfitLockMove({ ...L, stop: 7400, send: () => new Promise(() => {}) })).alerted, false);
    assert.ok(Date.now() - t0 < 3500, "hung send capped at 3 s");
    assert.equal((await maybeAlertProfitLockMove({ ...L, stop: 7400 })).alerted, true, "retried after failures");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// The real lifecycle job: P1 already filled, price keeps rising -> one MOVE STOP alert.
const NOW = Date.parse("2026-12-07T16:00:00Z");
const ENTRY_MS = Date.parse("2026-12-07T15:00:00Z");
test("lifecycle job after P1: profit lock tightens -> MOVE STOP alert line, no exit", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e9-plalert-job-"));
  fs.mkdirSync(path.join(dir, "journal"));
  const trade = {
    tradeId: "TRD-PL", strategyId: "intraday_scalp@10m", symbol: "ES", direction: "LONG", status: "OPEN", accountMode: "PAPER", assetType: "FUTURES",
    identity: { planId: "E9P-PL", candidateId: "C-PL", strategyId: "intraday_scalp@10m", symbol: "ES", direction: "LONG" },
    entry: { time: new Date(ENTRY_MS).toISOString(), price: 7344.75, qty: 3, fillStatus: "FILLED" },
    qty: { originalQty: 3, remainingQty: 2 },
    events: [{ eventType: "BLOCK_1_EXIT", blockId: "BLOCK_1", fillQuantity: 1, managementAction: "MOVE_STOP_TO_BREAKEVEN", ts: new Date(ENTRY_MS + 10 * 60000).toISOString() }],
    openingPlan: { planId: "E9P-PL", engine9PlanStatus: "OFFICIAL_PLAN_READY", officialEntryPrice: 7344.75, officialStopPrice: 7306.75,
      threeBlockManagement: { enabled: true, blocks: [
        { blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: 7360, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
        { blockId: "BLOCK_2", targetId: "T2", contracts: 1, targetPrice: 7430, afterExitAction: "ARM_RUNNER_MANAGEMENT" },
        { blockId: "BLOCK_3", targetId: "T3", contracts: 1, targetPrice: 7430, afterExitAction: "CLOSE_REMAINDER" } ] } },
  };
  fs.writeFileSync(path.join(dir, "journal", "trade-journal.json"), JSON.stringify([trade]));
  const preload = path.join(dir, "clock.mjs");
  fs.writeFileSync(preload, `const R=Date;const N=${NOW};globalThis.Date=class extends R{constructor(...a){super(...(a.length?a:[N]));}static now(){return N;}};`);
  const bars = [];
  // steady climb from 7346 (never back to breakeven); P2 7430 not reached
  for (let t = ENTRY_MS + 60000, p = 7346; t <= NOW - 60000; t += 60000, p = Math.min(p + 1, 7400)) bars.push({ time: t / 1000, open: p, high: p + 1, low: p - 0.5, close: p + 0.5 });
  const posts = [];
  const server = http.createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url.startsWith("/api/v1/futures/ohlc")) return res.end(JSON.stringify({ ok: true, bars }));
      if (req.url.startsWith("/api/v1/futures/es-master-history")) return res.end(JSON.stringify({ ok: true, rows: [] }));
      posts.push(JSON.parse(b || "{}"));
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const env = { ...process.env, TRADE_JOURNAL_DIR: path.join(dir, "journal"), ENGINE8_PAPER_DATA_DIR: path.join(dir, "paper"),
      CORE_BASE_URL: "http://127.0.0.1:" + server.address().port, ENGINE8_PAPER_ONLY: "1", ENGINE8_ADMIN_SECRET: "s",
      ENGINE8_AUTO_PAPER_LIFECYCLE_ENABLED: "1", ENGINE8_CANONICAL_EXECUTOR_ENABLED: "1", ENGINE8_LIVE_TRADING_ENABLED: "0",
      ENGINE8_ALLOW_LIVE_FUTURES: "0", ENGINE8_KILL_SWITCH: "0", REPLAY_MODE: "0", ENGINE12_REPLAY_MODE: "0" };
    const child = spawn(process.execPath, ["--import", preload, "jobs/autoManageCanonicalPaperLifecycle.js"], { cwd: coreDir, env });
    let out = "", err = "";
    child.stdout.on("data", (x) => (out += x)); child.stderr.on("data", (x) => (err += x));
    await new Promise((r) => child.on("exit", r));
    assert.equal(posts.length, 0, "no exit: price kept rising " + out + err);
    const alerts = out.split("\n").filter((l) => l.includes("ENGINE9_PROFIT_LOCK_MOVE_ALERT"));
    assert.equal(alerts.length, 1, out + err);
    const a = JSON.parse(alerts[0]);
    assert.equal(a.tradeId, "TRD-PL");
    // the alert gives the stop PAPER uses on the NEXT bar: 50% of the best high incl. the last bar
    const best = Math.max(...bars.filter((b) => b.time * 1000 >= ENTRY_MS).map((b) => b.high)) - 7344.75;
    assert.equal(a.stop, profitLockStop({ direction: "LONG", entryPrice: 7344.75, bestFavorablePoints: best }));
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
