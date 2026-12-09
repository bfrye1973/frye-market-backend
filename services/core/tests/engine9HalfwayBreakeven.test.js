// Owner rule (Dec 5, 2026): before P1, once price has gone at least halfway from the entry
// to P1, the stop on all open contracts moves to breakeven (from the next 1m bar on).
// Case: Dec 4 02:02 AZ LONG 7344.75, P1 7411 (66.25 pts away), high 7395.75, then stopped
// at 7306.75 (-38 x 3). Synthetic bars shaped like that day; no licensed data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  halfwayBreakevenReached, preTarget1Stop, HALFWAY_BREAKEVEN_FRACTION,
} from "../logic/engine9/profitLock.js";

const coreDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("halfway rule: pure function, both directions, never loosens", () => {
  assert.equal(HALFWAY_BREAKEVEN_FRACTION, 0.5);
  // LONG 7344.75 -> P1 7411 (66.25): halfway = 33.125 pts
  assert.equal(halfwayBreakevenReached({ entryPrice: 7344.75, target1Price: 7411, bestFavorablePoints: 33 }), false);
  assert.equal(halfwayBreakevenReached({ entryPrice: 7344.75, target1Price: 7411, bestFavorablePoints: 33.125 }), true);
  const L = { direction: "LONG", entryPrice: 7344.75, officialStopPrice: 7306.75, target1Price: 7411, env: {} };
  assert.equal(preTarget1Stop({ ...L, bestFavorablePoints: 20 }), 7306.75);
  assert.equal(preTarget1Stop({ ...L, bestFavorablePoints: 51 }), 7344.75, "Dec 4: +51 -> breakeven");
  // SHORT mirror: entry 7432.75 -> P1 7378.5 (54.25): halfway 27.125
  const S = { direction: "SHORT", entryPrice: 7432.75, officialStopPrice: 7464, target1Price: 7378.5, env: {} };
  assert.equal(preTarget1Stop({ ...S, bestFavorablePoints: 27 }), 7464);
  assert.equal(preTarget1Stop({ ...S, bestFavorablePoints: 28 }), 7432.75);
  // never loosens: an official stop already tighter than breakeven stays
  assert.equal(preTarget1Stop({ ...L, officialStopPrice: 7350, bestFavorablePoints: 60 }), 7350);
  // bad inputs -> official stop
  assert.equal(preTarget1Stop({ ...L, target1Price: null, bestFavorablePoints: 60 }), 7306.75);
  assert.equal(preTarget1Stop({ ...L, target1Price: 7344.75, bestFavorablePoints: 60 }), 7306.75);
  // P1 on the wrong side (bad plan data) never arms breakeven
  assert.equal(preTarget1Stop({ ...L, target1Price: 7300, bestFavorablePoints: 60 }), 7306.75);
  assert.equal(preTarget1Stop({ ...S, target1Price: 7500, bestFavorablePoints: 60 }), 7464);
  // already armed (durable record) keeps breakeven even with no qualifying bars in the window
  assert.equal(preTarget1Stop({ ...L, bestFavorablePoints: 0, alreadyArmed: true }), 7344.75);
  // off switch
  assert.equal(preTarget1Stop({ ...L, bestFavorablePoints: 60, env: { ENGINE9_HALFWAY_BREAKEVEN_DISABLED: "1" } }), 7306.75);
});

// ---- the real lifecycle job, run as a process with a fixed weekday clock ----
const NOW = Date.parse("2026-12-04T15:00:00Z"); // Thu 08:00 AZ, ES session open
const ENTRY_MS = Date.parse("2026-12-04T09:02:00Z"); // 02:02 AZ

function bars() {
  const out = [];
  const add = (iso, o, h, l, c) => out.push({ time: Date.parse(iso) / 1000, open: o, high: h, low: l, close: c });
  // after entry: rally to 7395.75 (still below P1 7411), then a drop to 7340 (below entry,
  // far above the 7306.75 official stop)
  let t = ENTRY_MS + 60000, p = 7345;
  for (; p < 7394; p += 1.5, t += 60000) add(new Date(t).toISOString(), p, p + 1.75, p - 0.5, p + 1.5);
  add(new Date(t).toISOString(), 7394, 7395.75, 7392, 7393); t += 60000;
  for (p = 7393; p > 7342; p -= 2, t += 60000) add(new Date(t).toISOString(), p, p + 0.5, p - 2, p - 2);
  add(new Date(t).toISOString(), 7342, 7342.5, 7340, 7341); t += 60000;
  while (t <= NOW - 60000) { add(new Date(t).toISOString(), 7341, 7342, 7340.5, 7341); t += 60000; }
  return out;
}

const trade = {
  tradeId: "TRD-DEC4", strategyId: "intraday_scalp@10m", symbol: "ES", direction: "LONG",
  status: "OPEN", accountMode: "PAPER", assetType: "FUTURES",
  identity: { planId: "E9P-DEC4", candidateId: "CAND-DEC4", zoneId: "Z1", strategyId: "intraday_scalp@10m", symbol: "ES", direction: "LONG" },
  entry: { time: new Date(ENTRY_MS).toISOString(), price: 7344.75, qty: 3, fillStatus: "FILLED" },
  qty: { originalQty: 3, remainingQty: 3 },
  openingPlan: {
    planId: "E9P-DEC4", engine9PlanStatus: "OFFICIAL_PLAN_READY", officialEntryPrice: 7344.75, officialStopPrice: 7306.75,
    threeBlockManagement: { enabled: true, blocks: [
      { blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: 7411, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
      { blockId: "BLOCK_2", targetId: "T2", contracts: 1, targetPrice: 7424.5, afterExitAction: "ARM_RUNNER_MANAGEMENT" },
      { blockId: "BLOCK_3", targetId: "T3", contracts: 1, targetPrice: 7424.5, afterExitAction: "CLOSE_REMAINDER" },
    ] },
  },
  events: [],
};

async function runLifecycle(extraEnv, { seedArmed = false, seedState = null, barsFn = bars } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e9-halfway-"));
  if (seedArmed || seedState) {
    fs.mkdirSync(path.join(dir, "paper", "engine9"), { recursive: true });
    fs.writeFileSync(path.join(dir, "paper", "engine9", "halfway-breakeven-armed.json"),
      JSON.stringify(seedState || { "TRD-DEC4": { armedAt: "2026-12-04T10:00:00Z", barTime: "2026-12-04T10:00:00.000Z" } }));
  }
  fs.mkdirSync(path.join(dir, "journal"));
  fs.writeFileSync(path.join(dir, "journal", "trade-journal.json"), JSON.stringify([trade]));
  const preload = path.join(dir, "fixed-clock.mjs");
  fs.writeFileSync(preload, `const R=Date; const N=${NOW};
globalThis.Date = class extends R { constructor(...a){ super(...(a.length?a:[N])); } static now(){ return N; } };`);
  const posts = [];
  const data = barsFn();
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url.startsWith("/api/v1/futures/ohlc")) return res.end(JSON.stringify({ ok: true, resolvedSymbol: "ESZ6", bars: data }));
      if (req.url.startsWith("/api/trading/paper/execute-lifecycle")) {
        const b = JSON.parse(body);
        posts.push(b);
        return res.end(JSON.stringify({ ok: true, remainingQty: b.remainingQuantity, journalRemainingQty: b.remainingQuantity }));
      }
      res.statusCode = 404; res.end("{}");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const env = {
      ...process.env, TRADE_JOURNAL_DIR: path.join(dir, "journal"), ENGINE8_PAPER_DATA_DIR: path.join(dir, "paper"),
      CORE_BASE_URL: "http://127.0.0.1:" + server.address().port, ENGINE8_PAPER_ONLY: "1", ENGINE8_ADMIN_SECRET: "test-secret",
      ENGINE8_AUTO_PAPER_LIFECYCLE_ENABLED: "1", ENGINE8_CANONICAL_EXECUTOR_ENABLED: "1", ENGINE8_LIVE_TRADING_ENABLED: "0", ENGINE8_ALLOW_LIVE_FUTURES: "0", ENGINE8_KILL_SWITCH: "0", REPLAY_MODE: "0", ENGINE12_REPLAY_MODE: "0", ...extraEnv,
    };
    const child = spawn(process.execPath, ["--import", preload, "jobs/autoManageCanonicalPaperLifecycle.js"], { cwd: coreDir, env });
    let out = "", err = "";
    child.stdout.on("data", (x) => (out += x));
    child.stderr.on("data", (x) => (err += x));
    const code = await new Promise((r) => child.on("exit", r));
    const parsed = (() => { try { return JSON.parse(out.slice(out.indexOf("{\n"))); } catch { return null; } })();
    const stateFile = path.join(dir, "paper", "engine9", "halfway-breakeven-armed.json");
    const armedState = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : null;
    return { code, out, err, parsed, posts, armedState };
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("Dec 4 shape: halfway to P1 reached -> exit all 3 at breakeven, not the -38 stop", async () => {
  const r = await runLifecycle({});
  assert.ok(r.parsed, r.out + r.err);
  assert.equal(r.posts.length, 1, JSON.stringify(r.parsed));
  const exit = r.posts[0];
  assert.equal(exit.action, "EXIT");
  assert.equal(exit.exitReason, "STOP_EXIT");
  assert.equal(exit.stopReason, "BREAKEVEN_STOP");
  assert.equal(exit.fillQuantity, 3);
  assert.equal(exit.fillPrice, 7344.75, "stopped at breakeven (entry)");
  assert.ok(r.armedState?.["TRD-DEC4"], "breakeven recorded durably");
  assert.equal((r.out.match(/ENGINE9_HALFWAY_BREAKEVEN_ARMED/g) || []).length, 1, "one MOVE STOP alert");
});

test("durable: once armed, breakeven holds even if the high left the 1m bar window", async () => {
  // bars that never reach halfway, then dip below entry
  const flat = () => {
    const out = []; let t = ENTRY_MS + 60000;
    for (; t <= NOW - 60000; t += 60000) out.push({ time: t / 1000, open: 7350, high: 7352, low: 7348, close: 7350 });
    out[out.length - 5] = { ...out[out.length - 5], low: 7340, close: 7341 };
    return out;
  };
  const notArmed = await runLifecycle({}, { barsFn: flat });
  assert.equal(notArmed.posts.length, 0, "not armed: official stop 7306.75 untouched");
  const armed = await runLifecycle({}, { barsFn: flat, seedArmed: true });
  assert.equal(armed.posts.length, 1, JSON.stringify(armed.parsed));
  assert.equal(armed.posts[0].stopReason, "BREAKEVEN_STOP");
  assert.equal(armed.posts[0].fillPrice, 7344.75);
  assert.equal((armed.out.match(/ENGINE9_HALFWAY_BREAKEVEN_ARMED/g) || []).length, 0, "no second alert");
});

test("off switch restores the old behaviour: stop stays at 7306.75, nothing exits", async () => {
  const r = await runLifecycle({ ENGINE9_HALFWAY_BREAKEVEN_DISABLED: "1" });
  assert.ok(r.parsed, r.out + r.err);
  assert.equal(r.posts.length, 0, JSON.stringify(r.parsed));
  assert.equal(r.parsed.results[0].effectiveStop, 7306.75);
});

test("two cycles: an early dip below entry BEFORE halfway is never turned into a backdated breakeven exit", async () => {
  // 02:03 dip to 7343 (below entry), climb to halfway (7378+) by ~02:20, then hold ~7360
  const shape = () => {
    const out = []; let t = ENTRY_MS + 60000;
    out.push({ time: t / 1000, open: 7345, high: 7346, low: 7343, close: 7345.5 }); t += 60000;
    for (let p = 7346; p < 7380; p += 2, t += 60000) out.push({ time: t / 1000, open: p, high: p + 2, low: p - 0.5, close: p + 2 });
    for (; t <= NOW - 60000; t += 60000) out.push({ time: t / 1000, open: 7360, high: 7362, low: 7358, close: 7360 });
    return out;
  };
  const cycle1 = await runLifecycle({}, { barsFn: shape });
  assert.equal(cycle1.posts.length, 0, "cycle 1: no exit " + JSON.stringify(cycle1.parsed));
  const rec = cycle1.armedState?.["TRD-DEC4"];
  assert.ok(rec?.barTime, "armed with the arming bar time");
  assert.ok(Date.parse(rec.barTime) > ENTRY_MS + 60000, "arming bar is after the early dip");
  const cycle2 = await runLifecycle({}, { barsFn: shape, seedState: cycle1.armedState });
  assert.equal(cycle2.posts.length, 0, "cycle 2 replays the same bars: still no exit " + JSON.stringify(cycle2.parsed));
  assert.equal(cycle2.parsed.results[0].effectiveStop, 7344.75, "stop is breakeven now");
});

test("owner Dec 9: halfway moves the stop to the entry zone midline, not breakeven", async () => {
  const { preTarget1Stop } = await import("../logic/engine9/profitLock.js");
  // Dec 9: LONG filled 7227 (market), midline 7206, P1 7255.5, official stop 7168.
  const D = { direction: "LONG", entryPrice: 7227, officialStopPrice: 7168, target1Price: 7255.5, entryZoneMidline: 7206 };
  assert.equal(preTarget1Stop({ ...D, bestFavorablePoints: 10 }), 7168, "not halfway yet");
  assert.equal(preTarget1Stop({ ...D, bestFavorablePoints: 16.25 }), 7206, "halfway -> midline 7206");
  assert.equal(preTarget1Stop({ ...D, bestFavorablePoints: 0, alreadyArmed: true }), 7206, "armed stays at midline");
  // Fill below the midline: midline would be tighter than breakeven -> breakeven.
  assert.equal(preTarget1Stop({ ...D, entryPrice: 7200, bestFavorablePoints: 40 }), 7200);
  // SHORT mirror: filled 7180, midline 7200, official 7240, P1 7140.
  const S2 = { direction: "SHORT", entryPrice: 7180, officialStopPrice: 7240, target1Price: 7140, entryZoneMidline: 7200 };
  assert.equal(preTarget1Stop({ ...S2, bestFavorablePoints: 20 }), 7200);
  // Never looser than the official stop.
  assert.equal(preTarget1Stop({ ...D, officialStopPrice: 7210, bestFavorablePoints: 20 }), 7210);
});
