// Engine 9 test harness: runs the REAL Strategy 1 PAPER management job
// (jobs/autoManageCanonicalPaperLifecycle.js) as a child process with:
//   - a fixed clock (Date / Date.now),
//   - a temp Engine 10 journal holding the given open trade(s),
//   - a mock HTTP server for the 1m ES bars and the Engine 8 lifecycle route.
// Synthetic prices only (no licensed data). Used by the Engine 9 golden and
// reproducer tests so the v1 job and the v2 rebuild are judged on the same cases.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const CORE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const JOB = "jobs/autoManageCanonicalPaperLifecycle.js";

// Bar helper: t = bar open time in ms.
export const bar = (t, open, high, low, close) => ({ time: t / 1000, open, high, low, close });

// One Strategy 1 PAPER trade in the shape Engine 10 stores.
export function makeTrade({
  tradeId = "TRD-E9",
  direction = "LONG",
  entryMs,
  entryPrice,
  stop,
  blocks,
  qty = 3,
  events = [],
}) {
  const identity = {
    planId: `E9P-${tradeId}`, candidateId: `CAND-${tradeId}`, zoneId: "Z1",
    strategyId: "intraday_scalp@10m", symbol: "ES", direction,
  };
  const remaining = qty - events.reduce((n, e) => n + (Number(e.fillQuantity) || 0), 0);
  return {
    tradeId, strategyId: "intraday_scalp@10m", symbol: "ES", direction,
    status: "OPEN", accountMode: "PAPER", assetType: "FUTURES",
    identity,
    entry: { time: new Date(entryMs).toISOString(), price: entryPrice, qty, fillStatus: "FILLED" },
    qty: { originalQty: qty, remainingQty: remaining },
    openingPlan: {
      planId: identity.planId, engine9PlanStatus: "OFFICIAL_PLAN_READY",
      officialEntryPrice: entryPrice, officialStopPrice: stop,
      threeBlockManagement: { enabled: true, blocks },
    },
    events,
  };
}

// Today's Strategy 1 3-block plan: C1 at P1, C2 + C3 at the same midline (P2 = P3).
export function threeBlocks(p1, p2) {
  return [
    { blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: p1, afterExitAction: "MOVE_STOP_TO_BREAKEVEN" },
    { blockId: "BLOCK_2", targetId: "T2", contracts: 1, targetPrice: p2, afterExitAction: "HOLD_FINAL_CONTRACT_TO_MIDLINE" },
    { blockId: "BLOCK_3", targetId: "T3", contracts: 1, targetPrice: p2, afterExitAction: "CLOSE_REMAINDER" },
  ];
}

// 40-pt rule (R9): 1 contract, P1 only.
export function oneBlock(p1) {
  return [{ blockId: "BLOCK_1", targetId: "T1", contracts: 1, targetPrice: p1, afterExitAction: "CLOSE_REMAINDER" }];
}

/**
 * Run the job once.
 * @param {object} o
 * @param {number} o.nowMs           fixed clock
 * @param {object[]} o.trades        open trades in the journal
 * @param {object[]} o.bars          1m bars served by the mock OHLC route
 * @param {object} [o.env]           extra env (e.g. ENGINE8_KILL_SWITCH)
 * @param {string} [o.job]            job file (default: v1 28A job; tests also run the step dispatcher)
 * @param {function} [o.onLifecycle]  (body) => reply for the Engine 8 lifecycle route (default ok)
 * @param {object} [o.paperFiles]    { "engine9/x.json": object } seeded under ENGINE8_PAPER_DATA_DIR
 * @param {string} [o.feedContract]  the contract the mock route serves for ES (default ESH99)
 * @param {object[]} [o.esMasterRows] ES Master history rows [{ time (sec), master }] (default none = the line is not known)
 * @returns {{code:number, parsed:object|null, out:string, err:string, posts:object[], paperFiles:object}}
 */
export async function runLifecycle({ nowMs, trades, bars, env = {}, paperFiles = {}, job = JOB, onLifecycle = null, feedContract = "ESH99", preloadExtra = "", esMasterRows = [] }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e9-life-"));
  const paperDir = path.join(dir, "paper");
  for (const [rel, value] of Object.entries(paperFiles)) {
    const file = path.join(paperDir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value));
  }
  fs.mkdirSync(path.join(dir, "journal"));
  fs.writeFileSync(path.join(dir, "journal", "trade-journal.json"), JSON.stringify(trades));
  const preload = path.join(dir, "fixed-clock.mjs");
  fs.writeFileSync(preload, `const R=Date; const N=${nowMs};
globalThis.Date = class extends R { constructor(...a){ super(...(a.length?a:[N])); } static now(){ return N; } };\n${preloadExtra}`);

  const posts = [];
  const ohlcRequests = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url.startsWith("/api/v1/futures/ohlc")) {
        // Same shape as the LIVE route (checked Dec 22): a plain array, no contract field.
        // symbol=ES and symbol=<feedContract> -> the bars; another contract -> [] (200); junk -> 502.
        const sym = String(new URL(req.url, "http://x").searchParams.get("symbol") || "").toUpperCase();
        const key = (x) => { const m = String(x).toUpperCase().match(/^M?([A-Z]{1,3}?)([FGHJKMNQUVXZ])(\d{1,2})$/); return m ? `${m[1]}${m[2]}${m[3].slice(-1)}` : null; };
        ohlcRequests.push(sym);
        if (sym === "ES" || (key(sym) && key(sym) === key(feedContract))) return res.end(JSON.stringify(bars));
        if (key(sym)) return res.end("[]");
        res.statusCode = 502;
        return res.end(JSON.stringify({ ok: false, error: "upstream_error", detail: `Could not resolve futures contract for ${sym}` }));
      }
      if (req.url.startsWith("/api/trading/paper/execute-lifecycle")) {
        const b = JSON.parse(body);
        posts.push(b);
        const reply = onLifecycle ? onLifecycle(b) : null;
        return res.end(JSON.stringify(reply ?? { ok: true, remainingQty: b.remainingQuantity, journalRemainingQty: b.remainingQuantity }));
      }
      if (req.url.startsWith("/api/v1/futures/es-master-history")) return res.end(JSON.stringify({ ok: true, rows: esMasterRows }));
      res.statusCode = 404;
      res.end("{}");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const childEnv = {
      ...process.env,
      TRADE_JOURNAL_DIR: path.join(dir, "journal"),
      ENGINE8_PAPER_DATA_DIR: paperDir,
      CORE_BASE_URL: "http://127.0.0.1:" + server.address().port,
      ENGINE8_PAPER_ONLY: "1",
      ENGINE8_ADMIN_SECRET: "test-secret",
      ENGINE8_AUTO_PAPER_LIFECYCLE_ENABLED: "1",
      ENGINE8_CANONICAL_EXECUTOR_ENABLED: "1",
      ENGINE8_LIVE_TRADING_ENABLED: "0",
      ENGINE8_ALLOW_LIVE_FUTURES: "0",
      ENGINE8_KILL_SWITCH: "0",
      REPLAY_MODE: "0",
      ENGINE12_REPLAY_MODE: "0",
      PUSHOVER_ENABLED: "0",
      PUSHOVER_APP_TOKEN: "",
      PUSHOVER_USER_KEY: "",
      // Ironbeam never reachable from tests: no accounts on, no credentials.
      IRONBEAM_KILL_SWITCH: "0",
      IRONBEAM_DEMO_ORDERS_ENABLED: "0",
      IRONBEAM_LIVE_ORDERS_ENABLED: "0",
      IRONBEAM_LIVE_CONFIRMED: "",
      IRONBEAM_DEMO_USERNAME: "",
      IRONBEAM_LIVE_USERNAME: "",
      IRONBEAM_ACCOUNTS: "",
      ...env,
    };
    const child = spawn(process.execPath, ["--import", preload, job], { cwd: CORE_DIR, env: childEnv });
    let out = "";
    let err = "";
    child.stdout.on("data", (x) => (out += x));
    child.stderr.on("data", (x) => (err += x));
    const code = await new Promise((r) => child.on("exit", r));
    // The job prints its summary as the last pretty JSON object.
    let parsed = null;
    const start = out.lastIndexOf("\n{\n");
    for (const at of [start + 1, out.indexOf("{\n")]) {
      if (at < 0 || parsed) continue;
      try { parsed = JSON.parse(out.slice(at)); } catch { parsed = null; }
    }
    const filesOut = {};
    const walk = (d) => {
      if (!fs.existsSync(d)) return;
      for (const name of fs.readdirSync(d)) {
        const p = path.join(d, name);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".json")) filesOut[path.relative(paperDir, p)] = JSON.parse(fs.readFileSync(p, "utf8"));
        else if (p.endsWith(".jsonl")) filesOut[path.relative(paperDir, p)] = fs.readFileSync(p, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      }
    };
    walk(paperDir);
    return { code, parsed, out, err, posts, ohlcRequests, paperFiles: filesOut };
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The fields of an Engine 8 lifecycle post that define the trading outcome.
export function outcome(posts) {
  return posts.map((p) => ({
    action: p.action,
    blockId: p.blockId ?? null,
    targetId: p.targetId ?? null,
    fillQuantity: p.fillQuantity,
    fillPrice: p.fillPrice,
    remainingQuantity: p.remainingQuantity,
    exitReason: p.exitReason,
    stopReason: p.stopReason ?? null,
  }));
}
