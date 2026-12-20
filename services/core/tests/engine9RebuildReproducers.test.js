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
  { todo: "v1 only: returns AMBIGUOUS_STOP_TARGET_SAME_1M_BAR on every later cycle. FIXED in v2 (engine9V2Advance / engine9V2Runner tests)" },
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
  { todo: "v1 only: INSUFFICIENT_1M_BAR_COVERAGE, no stop checked. FIXED in v2" },
  async () => {
    const r = await runLifecycle({ nowMs: NOW, trades: [oldTrade()], bars: farBelowStop(NOW - 2 * 60 * MIN) });
    const exits = stopExits(r.posts);
    assert.equal(exits.length, 1, JSON.stringify(r.parsed?.results));
    assert.equal(exits[0].fillQuantity, 3);
  });

test("J the kill switch must not stop protective exits on an open PAPER trade (D4)",
  { todo: "v1 only: validateEnvironment() fails before reading any trade. FIXED in v2 (Engine 8 must also accept exits under the kill switch: D4)" },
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

// ChatGPT review of #988 (G8 is not proof of durable restart: cycle 2 still had every bar).
// Here cycle 2's feed starts AFTER the +50 peak. Only durable state from cycle 1 can keep
// the lock at 1025 (R5, R6). v1 recomputes from bars and has none for the peak.
test("RESTART-TRUNCATED the 50% lock survives a restart whose bar feed no longer holds the peak (R6)",
  { todo: "PROVEN v1 LOOSENING (1025 -> 1024). FIXED in v2 (stored stop)" },
  async () => {
    const up = [];
    for (let p = 1000; p <= 1048; p += 2) up.push([p, p + 2, p, p + 2]); // highs to 1050, P1 1030 on the way
    const down = [];
    for (let p = 1048; p >= 1028; p -= 4) down.push([p, p, p - 4, p - 4]); // highs never back to 1050; lows to 1024
    const steps = [...up, ...down];
    const all = steps.map(([o, h, l, c], i) => bar(ENTRY_MS + (i + 1) * MIN, o, h, l, c));
    const peakIndex = up.length - 1;
    const now1 = ENTRY_MS + (peakIndex + 2) * MIN; // cycle 1 ends right after the peak bar
    const trade = makeTrade({ ...LONG, blocks: threeBlocks(1030, 1060) });
    const r1 = await runLifecycle({ nowMs: now1, trades: [trade], bars: all.filter((b) => b.time * 1000 <= now1 - MIN) });
    const p1 = r1.posts.find((p) => p.blockId === "BLOCK_1");
    assert.ok(p1, "cycle 1 books C1 at P1");

    const traded = makeTrade({
      ...LONG, blocks: threeBlocks(1030, 1060),
      events: [{ blockId: "BLOCK_1", targetId: "T1", fillQuantity: 1, fillPrice: 1030, managementAction: "MOVE_STOP_TO_BREAKEVEN", ts: new Date(now1).toISOString() }],
    });
    // Cycle 2's feed: only bars after the peak.
    const truncated = all.filter((b) => b.time * 1000 > ENTRY_MS + (peakIndex + 1) * MIN);
    const now2 = ENTRY_MS + (steps.length + 1) * MIN;
    const r2 = await runLifecycle({ nowMs: now2, trades: [traded], bars: truncated, paperFiles: r1.paperFiles });
    const exits = stopExits(r2.posts);
    assert.equal(exits.length, 1, JSON.stringify(r2.parsed?.results));
    assert.equal(exits[0].fillQuantity, 2);
    assert.equal(exits[0].fillPrice, 1025);
    assert.equal(exits[0].stopReason, "PROFIT_LOCK_STOP");
  });
