// Engine 28 Watchdog (#439 part 1): Strategy 1 PAPER entry / exit phone alerts.
// Synthetic fixtures only — no market data, no accounts.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

import {
  runPaperTradeAlerts,
  collectPaperTradeAlerts,
  buildAlert,
  pointsPerContract,
  fmtAz,
} from "../jobs/alertPaperTradeEvents.js";
import { readPaperTradeAlertLedger } from "../logic/alerts/paperTradeAlertLedger.js";
import {
  launchPaperTradeAlerts,
  _resetPaperTradeAlertLauncherForTests,
} from "../logic/alerts/paperTradeAlertLauncher.js";

const ENTRY_TS = "2026-11-30T15:00:00.000Z"; // 8:00 AM AZ
const NOW = Date.parse("2026-11-30T15:30:00.000Z");
const ON = { PAPER_TRADE_ALERTS_ENABLED: "1" };

function tmpLedger() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e28-watchdog-"));
  return path.join(dir, "ledger.json");
}

function baseTrade({ direction = "SHORT", entry = 7000, stop = 7017.5, targets = [6980, 6970, 6960], tradeId = "TRD-SYN-1" } = {}) {
  return {
    tradeId,
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    accountMode: "PAPER",
    assetType: "FUTURES",
    direction,
    status: "OPEN",
    entry: { time: ENTRY_TS, price: entry, qty: 3 },
    qty: { originalQty: 3, remainingQty: 3 },
    openingPlan: {
      officialStopPrice: stop,
      threeBlockManagement: {
        enabled: true,
        blocks: targets.map((t, i) => ({ blockId: `BLOCK_${i + 1}`, contracts: 1, targetPrice: t, targetId: `T${i + 1}` })),
      },
    },
    events: [{ eventType: "ENTRY_FILLED", ts: ENTRY_TS, price: entry, qtyClosed: 0, fillQuantity: 3, remainingQty: 3, executionId: `${tradeId}-E0` }],
  };
}

let seq = 0;
function exitEvent({ ts, price, qty = 1, remainingQty, blockId = null, exitReason = "TARGET_EXIT", stopReason = null, eventType }) {
  seq += 1;
  return {
    eventType: eventType || (blockId === "BLOCK_1" ? "BLOCK_1_EXIT" : blockId === "BLOCK_2" ? "BLOCK_2_EXIT" : remainingQty === 0 ? "FINAL_EXIT" : "TARGET_EXIT"),
    ts,
    price,
    qtyClosed: qty,
    fillQuantity: qty,
    remainingQty,
    blockId,
    exitReason,
    stopReason,
    executionId: `EXEC-${seq}`,
  };
}

function fakeSender({ fail = false, throws = false } = {}) {
  const calls = [];
  const send = async (msg) => {
    calls.push(msg);
    if (throws) throw new Error("network down");
    return fail ? { ok: false, error: "pushover 500" } : { ok: true, status: 200 };
  };
  return { send, calls };
}

async function run(trades, { ledgerPath, now = NOW, env = ON, send } = {}) {
  return runPaperTradeAlerts({ trades, now, env, ledgerPath, send, pushoverEnabled: true });
}

test("entry alert: direction, price, contracts, stop, targets, Arizona time", async () => {
  const ledgerPath = tmpLedger();
  const { send, calls } = fakeSender();
  const out = await run([baseTrade()], { ledgerPath, send });
  assert.equal(out.sent, 1);
  assert.equal(calls.length, 1);
  assert.match(calls[0].title, /PAPER TRADE TAKEN: SHORT 3 @ 7000\.00/);
  const m = calls[0].message;
  assert.match(m, /SHORT 3 contracts @ 7000\.00/);
  assert.match(m, /Stop: 7017\.50 \(risk 17\.50 pts\/contract, -\$262\.50 MES\)/);
  assert.match(m, /Targets: P1 6980\.00 \| P2 6970\.00 \| P3 6960\.00/);
  assert.match(m, /Filled: Mon, Nov 30, 8:00 AM AZ/);
  assert.equal(fmtAz("2026-07-01T15:00:00.000Z"), "Wed, Jul 1, 8:00 AM AZ"); // Arizona has no DST
});

test("P1 target exit: reason, points, MES $, still open with 50% lock stop", async () => {
  const ledgerPath = tmpLedger();
  const trade = baseTrade();
  trade.events.push(exitEvent({ ts: "2026-11-30T15:20:00.000Z", price: 6980, remainingQty: 2, blockId: "BLOCK_1" }));
  const { send, calls } = fakeSender();
  await run([trade], { ledgerPath, send });
  assert.equal(calls.length, 2);
  const exit = calls[1];
  assert.equal(exit.title, "PAPER EXIT P1 SHORT: +20.00 pts (+$100.00 MES)");
  assert.match(exit.message, /P1 @ 6980\.00 - target hit: \+20\.00 pts\/contract, \+\$100\.00 MES/);
  // 50% of 20 pts = 10 -> stop 6990.00 for a SHORT from 7000
  assert.match(exit.message, /Still open: P2, P3 \(2 contracts\), stop at least 6990\.00 \(50% lock, only tightens; never worse than breakeven 7000\.00\)/);
  assert.match(exit.message, /Processed: Mon, Nov 30, 8:20 AM AZ/);
});

test("P2 target then P3 profit-lock stop: final alert has trade total", async () => {
  const ledgerPath = tmpLedger();
  const trade = baseTrade();
  trade.events.push(exitEvent({ ts: "2026-11-30T15:10:00.000Z", price: 6980, remainingQty: 2, blockId: "BLOCK_1" }));
  trade.events.push(exitEvent({ ts: "2026-11-30T15:15:00.000Z", price: 6970, remainingQty: 1, blockId: "BLOCK_2" }));
  trade.events.push(exitEvent({ ts: "2026-11-30T15:25:00.000Z", price: 6985, remainingQty: 0, exitReason: "STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" }));
  const { send, calls } = fakeSender();
  await run([trade], { ledgerPath, send });
  assert.equal(calls.length, 4);
  assert.match(calls[2].message, /P2 @ 6970\.00 - target hit: \+30\.00 pts\/contract, \+\$150\.00 MES/);
  assert.match(calls[2].message, /Still open: P3 \(1 contract\), stop at least 6985\.00 \(50% lock, only tightens/);
  assert.equal(calls[3].title, "PAPER EXIT P3 SHORT: +15.00 pts (+$75.00 MES)");
  assert.match(calls[3].message, /P3 @ 6985\.00 - 50% profit lock stop/);
  // 20 + 30 + 15 = 65 pts -> $325 MES
  assert.match(calls[3].message, /Trade closed\. Total: \+65\.00 pts, \+\$325\.00 MES/);
});

test("breakeven stop and protective stop reasons", async () => {
  const be = baseTrade({ tradeId: "TRD-BE" });
  be.events.push(exitEvent({ ts: "2026-11-30T15:10:00.000Z", price: 6980, remainingQty: 2, blockId: "BLOCK_1" }));
  be.events.push(exitEvent({ ts: "2026-11-30T15:12:00.000Z", price: 7000, qty: 2, remainingQty: 0, exitReason: "STOP_EXIT", stopReason: "BREAKEVEN_STOP" }));
  const ps = baseTrade({ tradeId: "TRD-PS" });
  ps.events.push(exitEvent({ ts: "2026-11-30T15:14:00.000Z", price: 7017.5, qty: 3, remainingQty: 0, exitReason: "STOP_EXIT", stopReason: "PROTECTIVE_STOP" }));
  const { send, calls } = fakeSender();
  await run([be, ps], { ledgerPath: tmpLedger(), send });
  const beExit = calls.find((c) => /P2\+P3/.test(c.title));
  assert.equal(beExit.title, "PAPER EXIT P2+P3 SHORT: 0.00 pts each ($0.00 MES)");
  assert.match(beExit.message, /P2\+P3 @ 7000\.00 - breakeven stop: 0\.00 pts\/contract/);
  assert.match(beExit.message, /Trade closed\. Total: \+20\.00 pts, \+\$100\.00 MES/);
  const psExit = calls.find((c) => /P1\+P2\+P3/.test(c.title));
  assert.equal(psExit.title, "PAPER EXIT P1+P2+P3 SHORT: -17.50 pts each (-$262.50 MES)");
  assert.match(psExit.message, /protective stop \(original stop\)/);
  assert.match(psExit.message, /Trade closed\. Total: -52\.50 pts, -\$262\.50 MES/);
});

test("contracts exiting together in one bar (ts ms apart) get ONE combined alert", async () => {
  const trade = baseTrade({ direction: "LONG", entry: 7000, stop: 6982.5, targets: [7020, 7030, 7040] });
  // Real lifecycle calls stamp each exit with its own processing time.
  trade.events.push(exitEvent({ ts: "2026-11-30T15:20:03.112Z", price: 7020, remainingQty: 2, blockId: "BLOCK_1" }));
  trade.events.push(exitEvent({ ts: "2026-11-30T15:20:03.487Z", price: 7030, remainingQty: 1, blockId: "BLOCK_2" }));
  const { send, calls } = fakeSender();
  const out = await run([trade], { ledgerPath: tmpLedger(), send });
  assert.equal(out.sent, 2); // entry + one combined exit
  const exit = calls[1];
  assert.equal(exit.title, "PAPER EXIT P1+P2 LONG: +$250.00 MES");
  assert.match(exit.message, /P1 @ 7020\.00 - target hit: \+20\.00 pts\/contract, \+\$100\.00 MES/);
  assert.match(exit.message, /P2 @ 7030\.00 - target hit: \+30\.00 pts\/contract, \+\$150\.00 MES/);
  // LONG lock: entry + 50% of best 30 = 7015.00
  assert.match(exit.message, /Still open: P3 \(1 contract\), stop at least 7015\.00/);
  assert.match(exit.message, /Processed: Mon, Nov 30, 8:20 AM AZ/);
});

test("exits more than 90 s apart stay separate; an already-sent exit is never re-merged", async () => {
  const ledgerPath = tmpLedger();
  const trade = baseTrade();
  trade.events.push(exitEvent({ ts: "2026-11-30T15:20:00.000Z", price: 6980, remainingQty: 2, blockId: "BLOCK_1" }));
  const first = fakeSender();
  assert.equal((await run([trade], { ledgerPath, send: first.send })).sent, 2);
  // Next exit 60 s later (e.g. a manual re-run): only P2 is sent, P1 is not repeated.
  trade.events.push(exitEvent({ ts: "2026-11-30T15:21:00.000Z", price: 6970, remainingQty: 1, blockId: "BLOCK_2" }));
  const second = fakeSender();
  assert.equal((await run([trade], { ledgerPath, send: second.send })).sent, 1);
  assert.match(second.calls[0].title, /^PAPER EXIT P2 SHORT/);
  // Two fresh exits 3 minutes apart in one run = two alerts.
  const t2 = baseTrade({ tradeId: "TRD-SEP" });
  t2.events.push(exitEvent({ ts: "2026-11-30T15:20:00.000Z", price: 6980, remainingQty: 2, blockId: "BLOCK_1" }));
  t2.events.push(exitEvent({ ts: "2026-11-30T15:23:00.000Z", price: 6970, remainingQty: 1, blockId: "BLOCK_2" }));
  const exits = collectPaperTradeAlerts([t2]).filter((i) => i.kind === "EXIT");
  assert.equal(exits.length, 2);
});

test("ledger save failure after a send stops the run (no duplicate storm)", async () => {
  const ledgerPath = tmpLedger();
  const a = baseTrade({ tradeId: "TRD-A" });
  const b = baseTrade({ tradeId: "TRD-B" });
  const c = baseTrade({ tradeId: "TRD-C" });
  const { send, calls } = fakeSender();
  const logs = [];
  const out = await runPaperTradeAlerts({
    trades: [a, b, c], now: NOW, env: ON, ledgerPath, send, pushoverEnabled: true,
    // The pre-send probe succeeds, then the disk fills up after the first send.
    writeLedger: (() => { let n = 0; return () => (n++ === 0 ? { ok: true } : { ok: false, error: "disk full" }); })(),
    log: (l) => logs.push(l),
  });
  assert.equal(calls.length, 1);
  assert.equal(out.sent, 1);
  assert.equal(out.ok, false);
  assert.match(out.ledgerError, /disk full/);
  assert.equal(out.results.filter((r) => r.status === "HELD_LEDGER_SAVE_FAILED").length, 2);
  assert.match(logs.join("\n"), /ledger save failed/);
});

test("ledger not writable before any send: nothing is sent (no duplicate per cycle)", async () => {
  const ledgerPath = tmpLedger();
  const { send, calls } = fakeSender();
  const logs = [];
  for (let i = 0; i < 3; i++) {
    const out = await runPaperTradeAlerts({
      trades: [baseTrade({ tradeId: "TRD-RO" })], now: NOW, env: ON, ledgerPath, send, pushoverEnabled: true,
      writeLedger: () => ({ ok: false, error: "read-only" }),
      log: (l) => logs.push(l),
    });
    assert.equal(out.sent, 0);
    assert.equal(out.ok, false);
    assert.ok(out.results.every((r) => r.status === "HELD_LEDGER_NOT_WRITABLE"));
  }
  assert.equal(calls.length, 0);
  assert.match(logs.join("\n"), /ledger not writable/);
});

test("LONG vs SHORT points sign", () => {
  assert.equal(pointsPerContract("LONG", 7000, 7010), 10);
  assert.equal(pointsPerContract("LONG", 7000, 6990), -10);
  assert.equal(pointsPerContract("SHORT", 7000, 6990), 10);
  assert.equal(pointsPerContract("SHORT", 7000, 7010), -10);
  const long = baseTrade({ direction: "LONG", entry: 7000, stop: 6982.5, targets: [7020, 7030, 7040] });
  long.events.push(exitEvent({ ts: "2026-11-30T15:20:00.000Z", price: 6982.5, qty: 3, remainingQty: 0, exitReason: "STOP_EXIT", stopReason: "PROTECTIVE_STOP" }));
  const items = collectPaperTradeAlerts([long]);
  const exit = buildAlert(items.find((i) => i.kind === "EXIT"));
  assert.equal(exit.title, "PAPER EXIT P1+P2+P3 LONG: -17.50 pts each (-$262.50 MES)");
});

test("no duplicates: same events across a simulated restart send nothing new", async () => {
  const ledgerPath = tmpLedger();
  const trade = baseTrade();
  trade.events.push(exitEvent({ ts: "2026-11-30T15:20:00.000Z", price: 6980, remainingQty: 2, blockId: "BLOCK_1" }));
  const first = fakeSender();
  assert.equal((await run([trade], { ledgerPath, send: first.send })).sent, 2);
  // "Restart": fresh module state is irrelevant — only the ledger file carries over.
  const second = fakeSender();
  const again = await run([JSON.parse(JSON.stringify(trade))], { ledgerPath, send: second.send, now: NOW + 3 * 60 * 1000 });
  assert.equal(again.sent, 0);
  assert.equal(second.calls.length, 0);
  // A new exit after the restart is still alerted, once.
  trade.events.push(exitEvent({ ts: "2026-11-30T15:31:00.000Z", price: 6970, remainingQty: 1, blockId: "BLOCK_2" }));
  const third = fakeSender();
  assert.equal((await run([trade], { ledgerPath, send: third.send, now: NOW + 6 * 60 * 1000 })).sent, 1);
  assert.match(third.calls[0].title, /PAPER EXIT P2 SHORT/);
  const mode = fs.statSync(ledgerPath).mode & 0o777;
  assert.equal(mode, 0o600);
});

test("Pushover failure never throws, is not recorded, and retries next cycle", async () => {
  const ledgerPath = tmpLedger();
  const trade = baseTrade();
  const failing = fakeSender({ fail: true });
  const out1 = await run([trade], { ledgerPath, send: failing.send });
  assert.equal(out1.ok, false);
  assert.equal(out1.sent, 0);
  assert.equal(out1.failed, 1);
  const throwing = fakeSender({ throws: true });
  const out2 = await run([trade], { ledgerPath, send: throwing.send });
  assert.equal(out2.sent, 0);
  assert.equal(out2.results[0].status, "SEND_FAILED_WILL_RETRY");
  const ok = fakeSender();
  assert.equal((await run([trade], { ledgerPath, send: ok.send })).sent, 1);
});

test("disabled flag (default) and Pushover off: nothing sent, no ledger written", async () => {
  const ledgerPath = tmpLedger();
  const { send, calls } = fakeSender();
  const off = await runPaperTradeAlerts({ trades: [baseTrade()], now: NOW, env: {}, ledgerPath, send, pushoverEnabled: true });
  assert.equal(off.skipped, "PAPER_TRADE_ALERTS_DISABLED");
  const noPush = await runPaperTradeAlerts({ trades: [baseTrade()], now: NOW, env: ON, ledgerPath, send, pushoverEnabled: false });
  assert.equal(noPush.skipped, "PUSHOVER_DISABLED");
  assert.equal(calls.length, 0);
  assert.equal(fs.existsSync(ledgerPath), false);
});

test("old history is never blasted: events older than the max age are marked, not sent", async () => {
  const ledgerPath = tmpLedger();
  const { send, calls } = fakeSender();
  const out = await run([baseTrade()], { ledgerPath, send, now: NOW + 5 * 60 * 60 * 1000 });
  assert.equal(out.sent, 0);
  assert.equal(out.stale, 1);
  assert.equal(calls.length, 0);
  assert.equal(readPaperTradeAlertLedger(ledgerPath).ledger.sent["TRD-SYN-1|ENTRY"].status, "STALE_NOT_SENT");
});

test("corrupt ledger: baseline everything, send nothing (no duplicates)", async () => {
  const ledgerPath = tmpLedger();
  fs.writeFileSync(ledgerPath, "{not json");
  const { send, calls } = fakeSender();
  const out = await run([baseTrade()], { ledgerPath, send });
  assert.equal(out.sent, 0);
  assert.equal(out.baselined, 1);
  assert.equal(calls.length, 0);
  assert.equal(readPaperTradeAlertLedger(ledgerPath).status, "OK");
});

test("only Strategy 1 PAPER ES futures trades alert; text has no account data", async () => {
  const live = { ...baseTrade({ tradeId: "TRD-LIVE" }), accountMode: "LIVE" };
  const other = { ...baseTrade({ tradeId: "TRD-OTHER" }), strategyId: "other@5m" };
  const items = collectPaperTradeAlerts([live, other, baseTrade()]);
  assert.deepEqual([...new Set(items.map((i) => i.tradeId))], ["TRD-SYN-1"]);
  const { send, calls } = fakeSender();
  await run([baseTrade()], { ledgerPath: tmpLedger(), send });
  assert.doesNotMatch(calls[0].message + calls[0].title, /account|balance|TRD-/i);
});

test("a held lock (overlapping run) sends nothing", async () => {
  const ledgerPath = tmpLedger();
  fs.writeFileSync(`${ledgerPath}.lock`, "{}");
  const { send, calls } = fakeSender();
  const out = await run([baseTrade()], { ledgerPath, send });
  assert.equal(out.skipped, "LOCKED");
  assert.equal(calls.length, 0);
  // A lock left by a killed run (older than 150 s) is taken over.
  const old = new Date(Date.now() - 10 * 60 * 1000);
  fs.utimesSync(`${ledgerPath}.lock`, old, old);
  assert.equal((await run([baseTrade()], { ledgerPath, send })).sent, 1);
  assert.equal(fs.existsSync(`${ledgerPath}.lock`), false);
});

test("launcher: off by default, one run in flight, never throws", () => {
  _resetPaperTradeAlertLauncherForTests();
  let spawned = 0;
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  const spawnFn = () => { spawned += 1; return child; };
  assert.equal(launchPaperTradeAlerts({ env: {}, spawnFn, log: () => {} }).reason, "DISABLED");
  assert.equal(launchPaperTradeAlerts({ env: ON, spawnFn, log: () => {} }).launched, true);
  assert.equal(launchPaperTradeAlerts({ env: ON, spawnFn, log: () => {} }).reason, "PREVIOUS_RUN_IN_FLIGHT");
  child.emit("close", 0);
  assert.equal(launchPaperTradeAlerts({ env: ON, spawnFn, log: () => {} }).launched, true);
  child.emit("close", 0);
  const boom = launchPaperTradeAlerts({ env: ON, spawnFn: () => { throw new Error("spawn failed"); }, log: () => {} });
  assert.equal(boom.launched, false);
  assert.equal(boom.reason, "LAUNCH_FAILED");
  assert.equal(spawned, 2);
});

test("scheduler wiring: launched in finally after the lock, never awaited or part of the result", () => {
  const file = fileURLToPath(new URL("../routes/runAllEngines.js", import.meta.url));
  const s = fs.readFileSync(file, "utf8");
  const finallyAt = s.lastIndexOf("} finally {");
  const lockReleased = s.indexOf("IS_RUNNING = false;", finallyAt);
  const launchAt = s.indexOf("launchPaperTradeAlerts()", finallyAt);
  assert.ok(finallyAt > 0 && lockReleased > finallyAt && launchAt > lockReleased);
  assert.doesNotMatch(s, /await\s+launchPaperTradeAlerts/);
  const okBlock = s.slice(s.indexOf("const ok ="), s.indexOf("const code ="));
  assert.doesNotMatch(okBlock, /PaperTradeAlert/i);
  // The step 4 executor call is unchanged and comes before the alert launch.
  assert.ok(s.indexOf('name: "engine8_auto_paper_execution"') < launchAt);
});

test("alert job has no order, cancel or Journal-write authority", () => {
  const file = fileURLToPath(new URL("../jobs/alertPaperTradeEvents.js", import.meta.url));
  const s = fs.readFileSync(file, "utf8");
  assert.doesNotMatch(s, /execute-lifecycle|execute-canonical|placeOrder|cancelOrder|applyEngine8ExecutionToJournal|writeJournal/);
  assert.match(s, /listTrades/);
});

// ---------------------------------------------------------------------------
// Engine 6 approval alerts (owner request Nov 29). Synthetic snapshot only.
import { collectApprovalAlerts, buildApprovalAlert } from "../jobs/alertPaperTradeEvents.js";

function approvalSnapshot({ decision = "FAST_INTRADAY_PAPER_ALLOW", allowed = true, dir = "LONG", candidateId = "E26C-TEST1", ts = "2026-11-30T15:28:00.000Z" } = {}) {
  // Live strategy-snapshot-es.json shape: no top-level price.
  return {
    ok: true, symbol: "ES", now: ts,
    strategies: {
      "intraday_scalp@10m": {
        engine26LocationCandidate: { currentPrice: 7010.25 },
        permission: {
          symbol: "ES", direction: dir, candidateId, snapshotTime: ts,
          paper: { decision, permissionState: decision, allowed, paperAllowed: allowed, direction: dir },
        },
        engine9OfficialManagementPlan: {
          candidateId, direction: dir, officialEntryPrice: 7000, officialStopPrice: 6982.5,
          officialTargets: [{ price: 7080 }, { price: 7100 }, { price: 7100 }],
        },
      },
    },
  };
}

test("Engine 6 approval: one alert with direction, price, plan and AZ time", () => {
  const items = collectApprovalAlerts(approvalSnapshot());
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].keys, ["APPROVAL|E26C-TEST1|LONG"]);
  const a = buildApprovalAlert(items[0]);
  assert.equal(a.title, "ENGINE 6 APPROVED: LONG ES (Strategy 1 PAPER)");
  assert.match(a.message, /Price now: 7010\.25/);
  assert.match(a.message, /entry 7000\.00 \| stop 6982\.50/);
  assert.match(a.message, /P1 7080\.00 \| P2 7100\.00 \| P3 7100\.00/);
  assert.match(a.message, /AZ/);
  assert.match(a.message, /will try to place/);
});

test("corrupt ledger + journal unavailable: no baseline write, nothing sent", async () => {
  const ledgerPath = tmpLedger();
  fs.writeFileSync(ledgerPath, "{not json");
  const { send, calls } = fakeSender();
  const out = await runPaperTradeAlerts({ trades: [], snapshot: approvalSnapshot(), journalOk: false, now: NOW, env: ON, ledgerPath, send, pushoverEnabled: true });
  assert.equal(calls.length, 0);
  assert.equal(out.skipped, "JOURNAL_UNAVAILABLE_FOR_BASELINE");
  assert.equal(fs.readFileSync(ledgerPath, "utf8"), "{not json");
});

test("Engine 6 approval: watch / not-allowed / missing snapshot send nothing", () => {
  assert.equal(collectApprovalAlerts(approvalSnapshot({ decision: "PAPER_WATCH_FAST" })).length, 0);
  assert.equal(collectApprovalAlerts(approvalSnapshot({ allowed: false })).length, 0);
  assert.equal(collectApprovalAlerts(null).length, 0);
  assert.equal(collectApprovalAlerts({ strategies: {} }).length, 0);
});

test("Engine 6 approval: alerted once per candidate across cycles and restarts", async () => {
  const ledgerPath = tmpLedger();
  const snap = approvalSnapshot();
  const first = fakeSender();
  const r1 = await runPaperTradeAlerts({ trades: [], snapshot: snap, now: NOW, env: ON, ledgerPath, send: first.send, pushoverEnabled: true });
  assert.equal(r1.sent, 1);
  assert.match(first.calls[0].title, /^ENGINE 6 APPROVED/);
  const second = fakeSender();
  const r2 = await runPaperTradeAlerts({ trades: [], snapshot: snap, now: NOW + 180000, env: ON, ledgerPath, send: second.send, pushoverEnabled: true });
  assert.equal(r2.sent, 0);
  // A new candidate is a new approval.
  const third = fakeSender();
  const r3 = await runPaperTradeAlerts({ trades: [], snapshot: approvalSnapshot({ candidateId: "E26C-TEST2", dir: "SHORT" }), now: NOW + 360000, env: ON, ledgerPath, send: third.send, pushoverEnabled: true });
  assert.equal(r3.sent, 1);
  assert.match(third.calls[0].title, /SHORT/);
});
