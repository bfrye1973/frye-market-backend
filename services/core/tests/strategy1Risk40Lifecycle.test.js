// 40-point rule, Engine 8 trade manager (owner Dec 9, built Dec 19): a 1-contract Strategy 1
// trade with a P1-only plan is managed (stop and P1), not skipped. Synthetic 2099 prices.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const coreDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NOW = Date.parse("2099-01-07T17:00:00Z"); // Wed 10:00 AZ
const ENTRY_MS = Date.parse("2099-01-07T16:00:00Z");

function makeTrade({ qty, blocks }) {
  return {
    tradeId: "TRD-R40", strategyId: "intraday_scalp@10m", symbol: "ES", direction: "LONG",
    status: "OPEN", accountMode: "PAPER", assetType: "FUTURES",
    identity: { planId: "E9P-R40", candidateId: "CAND-R40", zoneId: "Z1", strategyId: "intraday_scalp@10m", symbol: "ES", direction: "LONG" },
    entry: { time: new Date(ENTRY_MS).toISOString(), price: 1000, qty, fillStatus: "FILLED" },
    qty: { originalQty: qty, remainingQty: qty },
    openingPlan: { planId: "E9P-R40", engine9PlanStatus: "OFFICIAL_PLAN_READY", officialEntryPrice: 1000, officialStopPrice: 950,
      threeBlockManagement: { enabled: true, blocks } },
    events: [],
  };
}
const ONE_BLOCK = [{ blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: 1030, afterExitAction: "CLOSE_REMAINDER" }];

// Steady climb from 1000 to past P1 (1030), never near the 950 stop.
function climb() {
  const out = []; let t = ENTRY_MS + 60000, p = 1000;
  for (; t <= NOW - 60000; t += 60000, p += 0.75) out.push({ time: t / 1000, open: p, high: p + 1, low: p - 0.5, close: p + 0.75 });
  return out;
}
// Drop straight to the stop before any halfway move.
function drop() {
  const out = []; let t = ENTRY_MS + 60000, p = 999;
  for (; t <= NOW - 60000; t += 60000, p -= 1.5) out.push({ time: t / 1000, open: p, high: p + 0.5, low: p - 1.5, close: p - 1.5 });
  return out;
}

async function runLifecycle(extraEnv, { tradeObj, barsFn, seedArmed = false, seedState = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r40-life-"));
  if (seedArmed || seedState) {
    fs.mkdirSync(path.join(dir, "paper", "engine9"), { recursive: true });
    fs.writeFileSync(path.join(dir, "paper", "engine9", "halfway-breakeven-armed.json"),
      JSON.stringify(seedState || { "TRD-DEC4": { armedAt: "2026-12-04T10:00:00Z", barTime: "2026-12-04T10:00:00.000Z" } }));
  }
  fs.mkdirSync(path.join(dir, "journal"));
  fs.writeFileSync(path.join(dir, "journal", "trade-journal.json"), JSON.stringify([tradeObj]));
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
      if (req.url.startsWith("/api/v1/futures/ohlc")) return res.end(JSON.stringify({ ok: true, resolvedSymbol: "ESH99", bars: data }));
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

test("1 contract, P1-only plan: managed, exits 1 contract at P1 (1030)", async () => {
  const r = await runLifecycle({}, { tradeObj: makeTrade({ qty: 1, blocks: ONE_BLOCK }), barsFn: climb });
  assert.ok(r.parsed, r.out + r.err);
  assert.notEqual(r.parsed.results[0].status, "SKIPPED_INVALID_THREE_BLOCK_PLAN", JSON.stringify(r.parsed));
  assert.equal(r.posts.length, 1, JSON.stringify(r.parsed));
  assert.equal(r.posts[0].action, "EXIT");
  assert.equal(r.posts[0].fillQuantity, 1);
  assert.equal(r.posts[0].fillPrice, 1030);
  assert.equal(r.posts[0].remainingQuantity, 0);
});

test("1 contract, P1-only plan: the stop still works (950)", async () => {
  const r = await runLifecycle({}, { tradeObj: makeTrade({ qty: 1, blocks: ONE_BLOCK }), barsFn: drop });
  assert.ok(r.parsed, r.out + r.err);
  assert.equal(r.posts.length, 1, JSON.stringify(r.parsed));
  assert.equal(r.posts[0].exitReason, "STOP_EXIT");
  assert.equal(r.posts[0].fillQuantity, 1);
  assert.equal(r.posts[0].fillPrice, 950);
});

test("a 1-block plan on a 3-contract trade is still refused (never manages the wrong size)", async () => {
  const r = await runLifecycle({}, { tradeObj: makeTrade({ qty: 3, blocks: ONE_BLOCK }), barsFn: climb });
  assert.ok(r.parsed, r.out + r.err);
  assert.equal(r.posts.length, 0, JSON.stringify(r.parsed));
});
