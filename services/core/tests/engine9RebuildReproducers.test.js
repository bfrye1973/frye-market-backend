// Engine 9 rebuild — known v1 failures (audit claude/ENGINE9_FULL_CODE_AUDIT_2026-12-19.md, #986).
//
// Each test asserts the behaviour the v2 rebuild must have and is marked `todo`:
// it runs and reports today, but does not fail CI until v2 lands. When v2 fixes a case,
// remove its `todo` so it becomes a locked test. Expected behaviours follow the PENDING
// owner decisions D1, D2, D4 in docs/engines/ENGINE9.md; if Brian decides otherwise,
// change the expectation here first.
import test from "node:test";
import assert from "node:assert/strict";
import { runLifecycle, makeTrade, threeBlocks, bar } from "./helpers/engine9LifecycleHarness.js";

const NOW = Date.parse("2099-01-07T17:00:00Z"); // Wed 10:00 AZ, session open
const ENTRY_MS = Date.parse("2099-01-07T16:00:00Z");
const MIN = 60000;
const LONG = { direction: "LONG", entryMs: ENTRY_MS, entryPrice: 1000, stop: 950 };

// Bars far below the stop from `fromMs` to NOW-1m.
function farBelowStop(fromMs) {
  const out = [];
  for (let t = fromMs; t <= NOW - MIN; t += MIN) out.push(bar(t, 900, 902, 898, 900));
  return out;
}
const stopExits = (posts) => posts.filter((p) => p.exitReason === "STOP_EXIT");
// Entered 5 hours before NOW with no exit since; the feed only covers the last 2 hours.
const oldTrade = () => makeTrade({ ...LONG, entryMs: NOW - 5 * 60 * MIN, blocks: threeBlocks(1030, 1060) });

test("R1 one ambiguous 1m bar must not freeze the trade (D1: stop first, labelled assumed)",
  { todo: "v1 returns AMBIGUOUS_STOP_TARGET_SAME_1M_BAR on every later cycle and never exits" },
  async () => {
    const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
    // First bar spans both the stop (950) and P1 (1030), opening between them.
    const bars = [bar(ENTRY_MS + MIN, 1000, 1031, 949, 990), ...farBelowStop(ENTRY_MS + 2 * MIN)];
    const r = await runLifecycle({ nowMs: NOW, trades: [trade], bars });
    const exits = stopExits(r.posts);
    assert.equal(exits.length, 1, JSON.stringify(r.parsed?.results));
    assert.equal(exits[0].fillQuantity, 3);
    assert.equal(exits[0].fillPrice, 950);
    assert.equal(exits[0].fillBasis, "AMBIGUOUS_STOP_FIRST_ASSUMED");
  });

test("R2 a trade older than the 1m bar window must keep its stop (D2: gap recorded, stop enforced on later bars)",
  { todo: "v1 returns INSUFFICIENT_1M_BAR_COVERAGE and checks no stop" },
  async () => {
    const r = await runLifecycle({ nowMs: NOW, trades: [oldTrade()], bars: farBelowStop(NOW - 2 * 60 * MIN) });
    const exits = stopExits(r.posts);
    assert.equal(exits.length, 1, JSON.stringify(r.parsed?.results));
    assert.equal(exits[0].fillQuantity, 3);
  });

test("J the kill switch must not stop protective exits on an open PAPER trade (D4)",
  { todo: "v1 validateEnvironment() fails before reading any trade when ENGINE8_KILL_SWITCH=1" },
  async () => {
    const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
    const r = await runLifecycle({
      nowMs: NOW, trades: [trade], bars: farBelowStop(ENTRY_MS + MIN), env: { ENGINE8_KILL_SWITCH: "1" },
    });
    const exits = stopExits(r.posts);
    assert.equal(exits.length, 1, r.out + r.err);
    assert.equal(exits[0].fillQuantity, 3);
  });

// Sanity: the cases above are real failures today, not harness problems.
test("R1/R2/J harness sanity: v1 today returns the documented statuses", async () => {
  const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
  const r1 = await runLifecycle({
    nowMs: NOW, trades: [trade], bars: [bar(ENTRY_MS + MIN, 1000, 1031, 949, 990), ...farBelowStop(ENTRY_MS + 2 * MIN)],
  });
  assert.equal(r1.parsed?.results?.[0]?.status, "AMBIGUOUS_STOP_TARGET_SAME_1M_BAR");
  assert.equal(r1.posts.length, 0);

  const r2 = await runLifecycle({ nowMs: NOW, trades: [oldTrade()], bars: farBelowStop(NOW - 2 * 60 * MIN) });
  assert.equal(r2.parsed?.results?.[0]?.status, "INSUFFICIENT_1M_BAR_COVERAGE");
  assert.equal(r2.posts.length, 0);

  const rJ = await runLifecycle({
    nowMs: NOW, trades: [trade], bars: farBelowStop(ENTRY_MS + MIN), env: { ENGINE8_KILL_SWITCH: "1" },
  });
  assert.equal(rJ.code, 1);
  assert.match(rJ.out, /ENGINE8_KILL_SWITCH_ACTIVE/);
  assert.equal(rJ.posts.length, 0);
});
