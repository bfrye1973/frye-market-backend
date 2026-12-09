// Engine 28 Gear Coach — one contract per trade across the ESZ6 -> ESH7 roll (Dec 13 2026). Sentinel #721.
// Synthetic bars and synthetic journal trades only (no market data). Prices of the two contracts are set
// 60 pts apart so a mixed window would change the reading.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import express from "express";

import { canonContract, expiryRuleContract, contractIssues, SOURCE } from "../logic/engine28GearCoach/gearCoachCore.js";
import { loadContractBars, archiveContractAt } from "../logic/engine28GearCoach/gearCoachBars.js";
import { runGearCoach } from "../logic/engine28GearCoach/gearCoachRun.js";
import { synthBars, TF_SEC } from "./fixtures/gearCoach/syntheticBars.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROLL = Date.parse("2026-12-13T23:00:00Z") / 1000; // route switches ESZ6 -> ESH7 here (synthetic)
const NOW = Date.parse("2026-12-15T18:00:00Z") / 1000;
const BASE = { ESZ6: 6900, ESH7: 6960 };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "gear-coach-roll-"));

function contractBars(contract, tf, endSec = NOW, n = 900) {
  const step = TF_SEC[tf];
  return synthBars(tf, n, Math.floor(endSec / step) * step - step, { base: BASE[contract], phase: tf.length, amp: 30 }).map((b) => ({ ...b, contract }));
}

/** Fake bar route: explicit contracts serve their own bars; root "ES" serves the contract live at NOW. */
function fakeOhlc({ serveOtherFor = null, calls = [] } = {}) {
  return async (symbol, tf) => {
    calls.push(`${symbol}:${tf}`);
    let c = symbol === "ES" ? "ESH7" : canonContract(symbol);
    if (serveOtherFor === tf) c = c === "ESZ6" ? "ESH7" : "ESZ6";
    return { resolvedSymbol: c, startDate: "2025-01-01", bars: contractBars(c, tf).map(({ contract, ...b }) => b) };
  };
}

function trade(id, entryIso, exitIso, side = "LONG") {
  return {
    tradeId: id, strategyId: "intraday_scalp@10m", accountMode: "PAPER", direction: side, status: "CLOSED",
    entry: { time: entryIso, price: 7000, qty: 3 }, summary: { realizedPoints: 10, realizedPnL: 50 },
    events: [{ eventType: "BLOCK_1_EXIT", blockId: "BLOCK_1", exitReason: "TARGET_EXIT", qtyClosed: 3, price: 7010, ts: exitIso, executionId: `${id}-x` }],
  };
}

test("contract names and the no-override rule around the Dec 2026 expiry", () => {
  assert.equal(canonContract("ESZ26"), "ESZ6");
  assert.equal(canonContract("esh7"), "ESH7");
  assert.equal(canonContract("ES"), null);
  assert.equal(expiryRuleContract(Date.parse("2026-12-11T15:00:00Z")), "ESZ6");
  assert.equal(expiryRuleContract(Date.parse("2026-12-18T14:00:00Z")), "ESH7"); // after ESZ6's last trade
  assert.deepEqual(contractIssues("ESZ6", { "10m": "ESZ6", "30m": "ESZ6", "1h": "ESZ6", "4h": "ESH7", "1d": "ESZ6" }), ["4H:CONTRACT_ESH7_NOT_ESZ6"]);
  assert.equal(contractIssues(null, {}).length, 5);
});

test("bars: every timeframe read for the trade's contract; archived 10m of another contract never merged", async () => {
  const calls = [];
  const OLD_END = NOW - 950 * 600; // archived ESZ6 bars older than the route's 10m window
  const archived = [...contractBars("ESZ6", "10m", OLD_END, 400), ...contractBars("ESH7", "10m", NOW, 300)];
  const r = await loadContractBars({ contract: "ESZ6", ohlc: fakeOhlc({ calls }), archived10m: archived });
  assert.deepEqual(calls, ["ESZ6:10m", "ESZ6:30m", "ESZ6:1h", "ESZ6:4h", "ESZ6:1d"]);
  assert.deepEqual(Object.values(r.barsContract), ["ESZ6", "ESZ6", "ESZ6", "ESZ6", "ESZ6"]);
  assert.ok(r.bars["10m"].every((b) => !b.contract || b.contract === "ESZ6"), "no ESH7 bar in the ESZ6 window");
  const z6 = new Map([...contractBars("ESZ6", "10m"), ...contractBars("ESZ6", "10m", OLD_END, 400)].map((b) => [b.time, b.close]));
  assert.ok(r.bars["10m"].length > 900, "archive extended the window");
  assert.ok(r.bars["10m"].every((b) => z6.get(b.time) === b.close), "every 10m close is the ESZ6 close");
  // The route answering with the other contract for one timeframe: those bars are dropped and the contract noted.
  const bad = await loadContractBars({ contract: "ESZ6", ohlc: fakeOhlc({ serveOtherFor: "4h" }) });
  assert.equal(bad.bars["4h"], null);
  assert.equal(bad.barsContract["4h"], "ESH7");
  const rollArchive = [...contractBars("ESZ6", "10m", ROLL, 400), ...contractBars("ESH7", "10m", NOW, 400).filter((b) => b.time >= ROLL)];
  assert.equal(archiveContractAt(rollArchive, (ROLL - 3600) * 1000), "ESZ6");
  assert.equal(archiveContractAt(rollArchive, (ROLL + 7200) * 1000), "ESH7");
});

test("run across the roll: each trade rebuilt on its own contract; an exit after the roll stays on the entry contract", async () => {
  const before = trade("TRD-Z6", "2026-12-11T15:00:00Z", "2026-12-14T16:00:00Z"); // opened on ESZ6, closed after the roll
  const after = trade("TRD-H7", "2026-12-14T16:30:00Z", "2026-12-15T15:00:00Z", "SHORT"); // opened on ESH7
  const archived = [...contractBars("ESZ6", "10m", ROLL, 600), ...contractBars("ESH7", "10m", NOW, 300)];
  const asked = [];
  const ohlc = fakeOhlc();
  const loadRebuildInputs = async (c) => { asked.push(c); const r = await loadContractBars({ contract: c, ohlc, archived10m: archived }); return { ...r, distributionHistory: null, replayEngine25At: () => null }; };
  const log = await runGearCoach({ trades: [before, after], nowMs: NOW * 1000, from: "2026-12-01T00:00:00Z", loadRebuildInputs,
    captureLive: async () => { throw new Error("no live"); }, archiveContractAt: (ms) => archiveContractAt(archived, ms) });
  assert.deepEqual(asked.sort(), ["ESH7", "ESZ6"]);
  assert.equal(log.tradeContracts["TRD-Z6"].contract, "ESZ6");
  assert.equal(log.tradeContracts["TRD-Z6"].source, "BAR_ARCHIVE_AT_ENTRY");
  assert.equal(log.tradeContracts["TRD-H7"].contract, "ESH7");
  const recs = Object.values(log.records);
  assert.equal(recs.length, 4);
  for (const r of recs) {
    const want = r.tradeId === "TRD-Z6" ? "ESZ6" : "ESH7";
    assert.equal(r.tradeContract, want, r.key);
    assert.deepEqual(Object.values(r.barsContract), [want, want, want, want, want], r.key);
    assert.ok(!(r.approxReasons || []).some((x) => x.includes("CONTRACT")), r.key);
  }
  // The ESZ6 exit after the roll equals a rebuild from ESZ6 bars alone.
  const z6Exit = recs.find((r) => r.tradeId === "TRD-Z6" && r.event === "BLOCK_1");
  const onlyZ6 = await runGearCoach({ trades: [before], nowMs: NOW * 1000, from: "2026-12-01T00:00:00Z", captureLive: async () => { throw new Error("no"); },
    prevLog: { records: {}, tradeContracts: { "TRD-Z6": { contract: "ESZ6", source: "TEST" } } },
    loadRebuildInputs: async (c) => ({ ...(await loadContractBars({ contract: c, ohlc, archived10m: archived.filter((b) => b.contract === "ESZ6") })), distributionHistory: null, replayEngine25At: () => null }) });
  assert.equal(Object.values(onlyZ6.records).find((r) => r.event === "BLOCK_1").masterScore, z6Exit.masterScore);
});

test("a timeframe served from another contract makes the record APPROX", async () => {
  const t = trade("TRD-Z6", "2026-12-11T15:00:00Z", "2026-12-11T18:00:00Z");
  const ohlc = fakeOhlc({ serveOtherFor: "4h" });
  const log = await runGearCoach({ trades: [t], nowMs: NOW * 1000, from: "2026-12-01T00:00:00Z", captureLive: async () => { throw new Error("no"); },
    loadRebuildInputs: async (c) => ({ ...(await loadContractBars({ contract: c, ohlc })), distributionHistory: null, replayEngine25At: () => null }) });
  const recs = Object.values(log.records);
  assert.equal(log.tradeContracts["TRD-Z6"].source, "EXPIRY_RULE");
  assert.ok(recs.length && recs.every((r) => r.source === SOURCE.APPROX));
  assert.ok(recs.every((r) => r.approxReasons.includes("4H:CONTRACT_ESH7_NOT_ESZ6") && r.barsContract["4h"] === "ESH7"));
});

test("a new trade takes the route's contract at entry; frozen contracts win over later reads", async () => {
  const fresh = trade("TRD-NEW", new Date((NOW - 600) * 1000).toISOString(), new Date((NOW - 300) * 1000).toISOString());
  const ohlc = fakeOhlc();
  const load = async (c) => ({ ...(await loadContractBars({ contract: c, ohlc })), distributionHistory: null, replayEngine25At: () => null });
  const log = await runGearCoach({ trades: [fresh], nowMs: NOW * 1000, from: "2026-12-01T00:00:00Z", captureLive: async () => { throw new Error("no"); }, loadRebuildInputs: load, currentContract: async () => "ESH7" });
  assert.deepEqual({ c: log.tradeContracts["TRD-NEW"].contract, s: log.tradeContracts["TRD-NEW"].source }, { c: "ESH7", s: "ROUTE_AT_ENTRY" });
  const old = trade("TRD-OLD", "2026-12-11T15:00:00Z", "2026-12-11T18:00:00Z");
  const kept = await runGearCoach({ trades: [old], nowMs: NOW * 1000, from: "2026-12-01T00:00:00Z", captureLive: async () => { throw new Error("no"); }, loadRebuildInputs: load,
    prevLog: { records: {}, tradeContracts: { "TRD-OLD": { contract: "ESZ6", source: "ROUTE_AT_ENTRY" } } }, archiveContractAt: () => "ESH7" });
  assert.equal(kept.tradeContracts["TRD-OLD"].contract, "ESZ6");
  assert.ok(Object.values(kept.records).every((r) => r.tradeContract === "ESZ6"));
});

test("job: a rebuild after a corrupt log reads each trade's contract (side file) for all five timeframes", async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "gear-coach-log.json"), "{ not json");
  fs.writeFileSync(path.join(dir, "trade-contracts.json"), JSON.stringify({ records: {}, tradeContracts: { "TRD-Z6": { contract: "ESZ6", source: "ROUTE_AT_ENTRY" } } }));
  const calls = [];
  const app = express();
  app.get("/api/v1/trade-journal", (_q, res) => res.json({ trades: [trade("TRD-Z6", "2026-11-30T15:00:00Z", "2026-12-01T16:00:00Z")] }));
  app.get("/api/v1/futures/ohlc", async (q, res) => res.json(await fakeOhlc({ calls })(String(q.query.symbol), String(q.query.timeframe))));
  const server = app.listen(0);
  try {
    const job = path.join(here, "../logic/engine28GearCoach/job.mjs");
    const code = await new Promise((resolve) => {
      const c = spawn(process.execPath, [job], { env: { PATH: process.env.PATH, ENGINE28_GEAR_COACH_ENABLED: "true", ENGINE28_GEAR_COACH_DIR: dir, ENGINE28_GEAR_COACH_FROM: "2026-11-25T00:00:00Z", CORE_BASE_URL: `http://127.0.0.1:${server.address().port}` }, stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      c.stderr.on("data", (d) => { err += d; });
      c.on("close", (code) => { if (code) console.error(err); resolve(code); });
    });
    assert.equal(code, 0);
  } finally { server.close(); }
  assert.ok(fs.existsSync(path.join(dir, "gear-coach-log.json.corrupt")));
  assert.deepEqual(calls.sort(), ["ESZ6:10m", "ESZ6:1d", "ESZ6:1h", "ESZ6:30m", "ESZ6:4h"]);
  const log = JSON.parse(fs.readFileSync(path.join(dir, "gear-coach-log.json"), "utf8"));
  assert.equal(Object.keys(log.records).length, 2);
  for (const r of Object.values(log.records)) {
    assert.equal(r.tradeContract, "ESZ6");
    assert.equal(r.contractSource, "ROUTE_AT_ENTRY");
    assert.deepEqual(Object.values(r.barsContract), ["ESZ6", "ESZ6", "ESZ6", "ESZ6", "ESZ6"]);
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "trade-contracts.json"), "utf8")).tradeContracts["TRD-Z6"].contract, "ESZ6");
});
