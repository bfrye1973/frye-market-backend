// Engine 9 v2 runner + run-all step dispatcher, end to end with the REAL jobs (synthetic bars,
// mock Engine 8 route, temp journal). Proves the three modes:
//   LEGACY_ONLY (default)  v1 exactly as before.
//   SHADOW_COMPARE         v1 posts; v2 posts nothing and logs what it would do (agreeing with v1).
//   V2_PAPER_ACTIVE        v2 manages: same exits as v1 on the golden cases, fixes R1 / R2 / J,
//                          never double-exits, alerts when Engine 8 refuses.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { runLifecycle, makeTrade, threeBlocks, bar, outcome, CORE_DIR } from "./helpers/engine9LifecycleHarness.js";

const STEP = path.join(CORE_DIR, "jobs", "engine9ManagementStep.js");
const NOW = Date.parse("2099-01-07T17:00:00Z");
const ENTRY_MS = Date.parse("2099-01-07T16:00:00Z");
const MIN = 60000;
const LONG = { direction: "LONG", entryMs: ENTRY_MS, entryPrice: 1000, stop: 950 };

function g2Bars() {
  const out = [];
  let t = ENTRY_MS + MIN;
  for (let p = 1000; p <= 1048; p += 2, t += MIN) out.push(bar(t, p, p + 2, p, p + 2));
  for (let p = 1050; p >= 1026; p -= 4, t += MIN) out.push(bar(t, p, p, p - 4, p - 4));
  for (; t <= NOW - MIN; t += MIN) out.push(bar(t, 1022, 1022.25, 1021.75, 1022));
  return out;
}
const farBelow = (from) => { const o = []; for (let t = from; t <= NOW - MIN; t += MIN) o.push(bar(t, 900, 902, 898, 900)); return o; };
const G2_OUTCOME = [
  ["REDUCE", "BLOCK_1", 1, 1030, null],
  ["EXIT", null, 2, 1025, "PROFIT_LOCK_STOP"],
];
const brief = (posts) => outcome(posts).map((p) => [p.action, p.blockId, p.fillQuantity, p.fillPrice, p.stopReason]);

test("LEGACY_ONLY (switch unset): the step runs v1 exactly as before", async () => {
  const r = await runLifecycle({ job: STEP, nowMs: NOW, trades: [makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) })], bars: g2Bars() });
  assert.deepEqual(brief(r.posts), G2_OUTCOME, r.out + r.err);
  assert.ok(r.posts.every((p) => p.lifecycleEventId.startsWith("AUTO_")), "v1 ids");
  assert.equal(r.code, 0);
  assert.ok(!Object.keys(r.paperFiles).some((f) => f.startsWith("engine9/v2")), "v2 wrote nothing");
});

test("SHADOW_COMPARE: v1 posts; v2 posts nothing, keeps its own store and logs agreement", async () => {
  const r = await runLifecycle({ job: STEP, nowMs: NOW, trades: [makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) })], bars: g2Bars(), env: { ENGINE9_MANAGEMENT_MODE: "SHADOW_COMPARE" } });
  assert.deepEqual(brief(r.posts), G2_OUTCOME, r.out + r.err);
  assert.ok(r.posts.every((p) => p.lifecycleEventId.startsWith("AUTO_")), "only v1 posted");
  assert.equal(r.code, 0);
  const files = Object.keys(r.paperFiles);
  assert.ok(files.some((f) => f.startsWith(path.join("engine9", "v2", "shadow"))), files.join(","));
  assert.ok(!files.some((f) => f.startsWith(path.join("engine9", "v2", "active"))));
  const log = r.paperFiles[path.join("engine9", "v2", "shadow-compare.jsonl")];
  assert.equal(log.length, 1);
  assert.equal(log[0].exitsAgree, true, JSON.stringify(log[0]));
  assert.deepEqual(log[0].v2Exits, [["REDUCE", "BLOCK_1", 1, 1030], ["EXIT", null, 2, 1025]]);
});

test("V2_PAPER_ACTIVE: same golden exits as v1, stable v2 ids, state saved; a second cycle never re-exits", async () => {
  const env = { ENGINE9_MANAGEMENT_MODE: "V2_PAPER_ACTIVE" };
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const r1 = await runLifecycle({ job: STEP, nowMs: NOW, trades: [trade], bars: g2Bars(), env });
  assert.deepEqual(brief(r1.posts), G2_OUTCOME, r1.out + r1.err);
  assert.deepEqual(r1.posts.map((p) => p.lifecycleEventId), ["E9V2_BLOCK_1_TARGET_EXIT", "E9V2_STOP_EXIT"]);
  assert.equal(r1.posts[0].planId, trade.openingPlan.planId);
  assert.equal(r1.code, 0, r1.out);
  const stateFile = path.join("engine9", "v2", "active", `${trade.tradeId}.json`);
  assert.equal(r1.paperFiles[stateFile].currentStop, 1025);

  // Next cycle, journal not updated yet (Engine 10 slow): the SAME ids are re-sent, nothing new.
  const r2 = await runLifecycle({ job: STEP, nowMs: NOW + MIN, trades: [trade], bars: g2Bars(), env, paperFiles: r1.paperFiles });
  assert.deepEqual(r2.posts.map((p) => p.lifecycleEventId), ["E9V2_BLOCK_1_TARGET_EXIT", "E9V2_STOP_EXIT"]);
  // Journal now shows the trade closed: nothing is sent.
  const closed = { ...trade, status: "OPEN", qty: { ...trade.qty, remainingQty: 0 } };
  const r3 = await runLifecycle({ job: STEP, nowMs: NOW + 2 * MIN, trades: [closed], bars: g2Bars(), env, paperFiles: r2.paperFiles });
  assert.equal(r3.posts.length, 0, r3.out);
});

test("V2_PAPER_ACTIVE fixes R1 (ambiguous bar), R2 (old trade) and J (kill switch)", async () => {
  const env = { ENGINE9_MANAGEMENT_MODE: "V2_PAPER_ACTIVE" };
  const r1 = await runLifecycle({ job: STEP, nowMs: NOW, env, trades: [makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) })],
    bars: [bar(ENTRY_MS + MIN, 1000, 1031, 949, 990), ...farBelow(ENTRY_MS + 2 * MIN)] });
  assert.deepEqual(brief(r1.posts), [["EXIT", null, 3, 950, "PROTECTIVE_STOP"]], r1.out);
  assert.equal(r1.posts[0].fillBasis, "AMBIGUOUS_STOP_FIRST_ASSUMED");

  const old = makeTrade({ ...LONG, entryMs: NOW - 5 * 60 * MIN, blocks: threeBlocks(1030, 1060) });
  const r2 = await runLifecycle({ job: STEP, nowMs: NOW, env, trades: [old], bars: farBelow(NOW - 2 * 60 * MIN) });
  assert.deepEqual(brief(r2.posts), [["EXIT", null, 3, 900, "PROTECTIVE_STOP"]], r2.out);

  const rJ = await runLifecycle({ job: STEP, nowMs: NOW, env: { ...env, ENGINE8_KILL_SWITCH: "1" }, trades: [makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) })], bars: farBelow(ENTRY_MS + MIN) });
  assert.deepEqual(brief(rJ.posts), [["EXIT", null, 3, 900, "PROTECTIVE_STOP"]], rJ.out);
});

test("V2_PAPER_ACTIVE: Engine 8 refuses (kill switch) -> loud alert, step fails, exit stays pending and is re-sent", async () => {
  const env = { ENGINE9_MANAGEMENT_MODE: "V2_PAPER_ACTIVE", ENGINE8_KILL_SWITCH: "1" };
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const refuse = () => ({ ok: false, rejected: true, status: "REJECTED_KILL_SWITCH_ACTIVE", reason: "ENGINE8_KILL_SWITCH" });
  const r1 = await runLifecycle({ job: STEP, nowMs: NOW, env, trades: [trade], bars: farBelow(ENTRY_MS + MIN), onLifecycle: refuse });
  assert.equal(r1.code, 1);
  assert.match(r1.out, /KILL_SWITCH_BLOCKS_EXIT/);
  const r2 = await runLifecycle({ job: STEP, nowMs: NOW + MIN, env, trades: [trade], bars: farBelow(ENTRY_MS + MIN), paperFiles: r1.paperFiles });
  assert.deepEqual(r2.posts.map((p) => p.lifecycleEventId), ["E9V2_STOP_EXIT"]);
});

test("V2_PAPER_ACTIVE: bars from the wrong contract -> no exits, loud", async () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  trade.entry.marketEntry = { contract: "ESM98" }; // feed serves ESH99 for every request
  const r = await runLifecycle({ job: STEP, nowMs: NOW, env: { ENGINE9_MANAGEMENT_MODE: "V2_PAPER_ACTIVE" }, trades: [trade], bars: farBelow(ENTRY_MS + MIN) });
  assert.equal(r.posts.length, 0);
  assert.equal(r.code, 1);
  assert.match(r.out, /CONTRACT_MISMATCH/);
});
