// 40-point rule (owner Dec 9, built Dec 19; moved to the fill in #987): the size-vs-plan check runs at the
// fill on Engine 7's ACTUAL size, not before it. Synthetic prices; no orders are created here.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const core = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const B = (n) => ({ blockId: `BLOCK_${n}`, targetId: `T${n}`, contracts: 1, targetPrice: 1030 + n });
function prepare({ finalContracts, blocks, flag }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r40-prep-"));
  try {
    fs.writeFileSync(path.join(dir, "paper-orders.json"), "[]");
    fs.writeFileSync(path.join(dir, "engine8-paper-acceptance-state.json"), JSON.stringify({ acceptanceTradeCompleted: false, newPaperOrdersAllowed: true }));
    const order = {
      status: "READY_TO_CREATE_PAPER_ORDER", executable: true, paperOnly: true, realExecutionAllowed: false,
      brokerExecutionAllowed: false, schwabExecutionAllowed: false, candidateId: "C-R40", planId: "P-R40", zoneId: "Z",
      strategyId: "intraday_scalp@10m", symbol: "ES", direction: "LONG", setupType: "NEGOTIATED_ZONE_ROTATION",
      snapshotTime: "2099-01-07T17:00:00Z", finalContracts, officialEntryPrice: 1000, officialStopPrice: 950,
      officialStopDistancePoints: 50, threeBlockManagement: { enabled: true, blocks },
    };
    const code = `import {prepareEngine8PaperExecution} from "./logic/trading/engine8PaperExecutor.js";
      const r = await prepareEngine8PaperExecution({ engine8PaperOrder: ${JSON.stringify(order)} });
      console.log(JSON.stringify({ status: r.status, reasonCodes: r.reasonCodes, orderCreated: r.orderCreated, dup: r.duplicateState }));`;
    const res = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: core, encoding: "utf8",
      env: { ...process.env, ENGINE8_PAPER_DATA_DIR: dir, ENGINE8_LIVE_TRADING_ENABLED: "0", ENGINE8_ALLOW_LIVE_FUTURES: "0",
        STRATEGY1_RISK40_SIZING_ENABLED: flag ? "1" : "0", ENGINE8_CONTINUOUS_PAPER_EXECUTION_AUTHORIZED: "1", TRADE_JOURNAL_DIR: dir } });
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test("switch ON: 1 contract with a 1-block plan is prepared", () => {
  assert.equal(prepare({ finalContracts: 1, blocks: [B(1)], flag: true }).status, "READY_FOR_PAPER_EXECUTION_CALL");
});
test("switch ON: 3 contracts with a 3-block plan is prepared", () => {
  assert.equal(prepare({ finalContracts: 3, blocks: [B(1), B(2), B(3)], flag: true }).status, "READY_FOR_PAPER_EXECUTION_CALL");
});
// #987: the size is decided at the fill by Engine 7 (ACTUAL, real entry) and checked against the
// Engine 9 plan there (strategy1Risk40RealEntry.test.js). The planned count before the fill is only a
// preview, so it is no longer compared with the plan here (a planned 1 can still become 3 at the fill).
test("switch ON: planned 1 with a 3-block plan is prepared (size decided at the fill)", () => {
  const r = prepare({ finalContracts: 1, blocks: [B(1), B(2), B(3)], flag: true });
  assert.equal(r.status, "READY_FOR_PAPER_EXECUTION_CALL");
});
test("switch ON: planned 3 with a 1-block plan is prepared (the fill check refuses a real mismatch)", () => {
  assert.equal(prepare({ finalContracts: 3, blocks: [B(1)], flag: true }).status, "READY_FOR_PAPER_EXECUTION_CALL");
});
test("switch OFF: unchanged (no size/plan check)", () => {
  assert.equal(prepare({ finalContracts: 1, blocks: [B(1), B(2), B(3)], flag: false }).status, "READY_FOR_PAPER_EXECUTION_CALL");
});
