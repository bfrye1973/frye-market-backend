// Engine 9 consumer-golden chain runner (Stage 1b, #986).
//
// Runs ONE Strategy 1 case through the real production functions, in a fresh process with
// its own temp stores, and prints one JSON result on stdout:
//   Engine 7 preview -> Engine 9 plan -> Engine 7 position sizing -> Engine 8 canonical adapter
//   -> Engine 8 executor (CANONICAL_PAPER_EXECUTION_ROUTE) -> Engine 10 journal trade
//   -> readers of the journal trade: What-If, Trader View, Owner Exit.
// Usage: node engine9ChainRunner.mjs '<case json>'
//   case: { direction, entry, stop, p1, p2, market, risk40: "0"|"1", e7Contracts?: number }
// Synthetic prices; the mock price route serves one closed 1m bar at `market` (the fill).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

const core = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const c = JSON.parse(process.argv[2] || "{}");

const server = http.createServer((req, res) => {
  const t = Math.floor(Date.now() / 60000) * 60000 - 60000;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ ok: true, resolvedSymbol: "ESH99", bars: [{ time: t / 1000, open: c.market, high: c.market + 1, low: c.market - 1, close: c.market }] }));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e9chain-"));
Object.assign(process.env, {
  ENGINE8_PAPER_DATA_DIR: dir, TRADE_JOURNAL_DIR: path.join(dir, "journal"),
  CORE_BASE_URL: "http://127.0.0.1:" + server.address().port, ES_CONTRACT_OVERRIDE: "ESH99", NODE_ENV: "test",
  ENGINE8_PAPER_ONLY: "1", ENGINE8_ALLOWLIST: "ES", ENGINE8_CANONICAL_EXECUTOR_ENABLED: "1",
  ENGINE8_CONTINUOUS_PAPER_EXECUTION_AUTHORIZED: "1", ENGINE8_KILL_SWITCH: "0",
  ENGINE8_LIVE_TRADING_ENABLED: "0", ENGINE8_ALLOW_LIVE_FUTURES: "0",
  PUSHOVER_ENABLED: "0", PUSHOVER_APP_TOKEN: "", PUSHOVER_USER_KEY: "",
  IRONBEAM_DEMO_ORDERS_ENABLED: "0", IRONBEAM_LIVE_ORDERS_ENABLED: "0", IRONBEAM_LIVE_CONFIRMED: "",
  STRATEGY1_RISK40_SIZING_ENABLED: c.risk40 === "1" ? "1" : "0",
});
delete process.env.ENGINE8_TEST_MARKET_FILL_PRICE;

let result;
try {
  const { ES_PAPER_RISK_CONFIG } = await import(core + "/config/paperRiskConfig.js");
  const { buildEngine9OfficialManagementPlan } = await import(core + "/logic/engine9/v1/buildOfficialManagementPlan.js");
  const { buildEngine7SizingPreviewV3: buildEngine7ProposedSizingPreview, buildEngine7PositionSizingCompatibilityV3: buildEngine7PositionSizingCompatibility } = await import(core + "/logic/engine7/v3/buildEngine7Sizing.js"); // same calls as jobs/buildStrategySnapshot.js (live)
  const { buildEngine8CanonicalPaperAdapter } = await import(core + "/logic/trading/engine8CanonicalPaperAdapter.js");
  const { runEngine8PaperExecution } = await import(core + "/logic/trading/runEngine8PaperExecution.js");
  const { planFromJournalTrade } = await import(core + "/logic/engine28WhatIf/whatIfCore.js");
  const { buildOpenPosition } = await import(core + "/logic/traderView/buildTraderView.js");
  const { buildOwnerExit } = await import(core + "/logic/ownerExit/ownerPaperExit.js");

  const ID = {
    laneId: "minute", strategyId: "intraday_scalp@10m", candidateId: "E26C-GOLD", zoneId: "E26Z-GOLD", symbol: "ES",
    setupClass: "NEGOTIATED_ZONE_ROTATION", setupGrade: "A+++", identitySetupKey: "NEGOTIATED_ZONE_ROTATION",
    candidateIdentityVersion: "engine26.strategy1.v2", setupType: "NEGOTIATED_ZONE_ROTATION",
  };
  const SNAP = new Date().toISOString();
  const d = c.direction;
  const cand = { ...ID, direction: d, snapshotTime: SNAP };
  const geo = {
    ...ID, direction: d, snapshotTime: SNAP, geometryReady: true, candidateIdentityPreserved: true,
    proposedEntryPrice: c.entry, proposedStopPrice: c.stop, proposedStopDistancePoints: Math.abs(c.entry - c.stop),
    target1Price: c.p1, target2Price: c.p2, target3Price: c.p2,
  };
  const perm = { ...ID, decision: "PAPER_ALLOW", direction: d, allowed: true, locked: true, snapshotTime: SNAP };
  const preview = buildEngine7ProposedSizingPreview({
    engine26ProposedGeometry: geo, engine6PaperPermission: perm, engine27MinuteReadiness: null, riskConfig: ES_PAPER_RISK_CONFIG, snapshotTime: SNAP,
  });
  const plan = buildEngine9OfficialManagementPlan({
    engine26LocationCandidate: cand, engine26ProposedGeometry: geo, engine7SizingPreview: preview,
    engine6PaperPermission: perm, engine27MinuteDecision: null, engine27MinuteFib: null, snapshotTime: SNAP,
  });
  let e7 = buildEngine7PositionSizingCompatibility({ engine7Sizing: preview, engine9OfficialManagementPlan: plan });
  // Engine 7 decides the size. A case may pin a smaller approved size (e.g. 2) to prove the
  // 40-pt rule never raises it.
  if (Number.isInteger(c.e7Contracts)) e7 = { ...e7, finalContracts: c.e7Contracts };
  const adapter = buildEngine8CanonicalPaperAdapter({
    engine26LocationCandidate: cand, engine6PaperPermission: perm, engine9OfficialManagementPlan: plan,
    engine7PositionSizing: e7, duplicateState: {}, paperExecutionEnabled: true, liveTradingEnabled: false, allowLiveFutures: false,
  });
  const exec = await runEngine8PaperExecution({ engine8PaperOrder: adapter, source: "CANONICAL_PAPER_EXECUTION_ROUTE" });
  const jf = path.join(dir, "journal", "trade-journal.json");
  const journal = fs.existsSync(jf) ? JSON.parse(fs.readFileSync(jf, "utf8")) : [];
  const trade = (Array.isArray(journal) ? journal : journal?.trades || [])[0] || null;
  result = {
    plan: { planId: plan.planId, planStatus: plan.planStatus },
    planFull: plan,
    e7: { status: e7.status, finalContracts: e7.finalContracts },
    adapter,
    exec: { status: exec.status, blocker: exec.blocker ?? null },
    trade,
    readers: trade ? {
      whatIf: planFromJournalTrade(trade),
      traderView: buildOpenPosition(trade, c.market),
      // The owner reports C1 out at P1, 2 minutes after the fill, on a bar that traded P1.
      ownerExitBlock1: (() => {
        const obsMs = Math.floor(Date.parse(trade.entry.time) / 60000) * 60000 + 2 * 60000;
        const hi = Math.max(c.p1, c.market) + 1, lo = Math.min(c.p1, c.market) - 1;
        return buildOwnerExit({
          trade, blockId: "BLOCK_1", quantity: 1, price: c.p1, observedAt: new Date(obsMs + 30000).toISOString(),
          bars: [{ timeMs: obsMs, open: c.market, high: hi, low: lo, close: c.p1 }], nowMs: obsMs + 5 * 60000,
        });
      })(),
    } : null,
  };
} catch (error) {
  result = { error: String(error?.stack || error) };
} finally {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.stdout.write("\n@@E9CHAIN@@" + JSON.stringify(result) + "\n");
process.exit(0);
