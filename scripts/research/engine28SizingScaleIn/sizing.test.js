// Synthetic fixtures only. node --test scripts/research/engine28SizingScaleIn/sizing.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { VARIANTS, contractsFor, simulateSized, summarize, sameBarStopAfterTrigger } from "./sizing.core.js";

const V = Object.fromEntries(VARIANTS.map((v) => [v.id, v]));
let t0 = 1000;
const bar = (open, high, low, close) => ({ time: (t0 += 60), open, high, low, close });

test("$300 sizing: floor(300 / (stop x 5)), capped at 3; 0 -> skip (V1) or 1 (V1b)", () => {
  assert.equal(contractsFor(V.V0, 100), 3);
  assert.equal(contractsFor(V.V1, 15), 3); // 300/75 = 4 -> cap 3
  assert.equal(contractsFor(V.V1, 20), 3);
  assert.equal(contractsFor(V.V1, 25), 2);
  assert.equal(contractsFor(V.V1, 38), 1);
  assert.equal(contractsFor(V.V1, 60), 1);
  assert.equal(contractsFor(V.V1, 60.25), 0);
  assert.equal(contractsFor(V.V1b, 60.25), 1);
  assert.equal(contractsFor(V.V2, 61), 0);
});

test("no scale-in: 1 MES to P1 is just the C1 leg", () => {
  const bars = [bar(100, 105, 99, 104), bar(104, 151, 103, 150)];
  const r = simulateSized({ direction: "LONG", entryPrice: 100, stopPrice: 60, targets: [150, 180, 180], bars, startContracts: 1 });
  assert.equal(r.dollars, 250);
  assert.equal(r.scaledIn, 0);
  assert.equal(r.open, false);
});

test("scale-in at +30: stop to entry, add 2 at +30, C2/C3 go to P2; later reversal costs 2 x 30 x $5", () => {
  const bars = [bar(100, 110, 95, 108), bar(108, 131, 107, 128), bar(128, 129, 99, 100)];
  const r = simulateSized({ direction: "LONG", entryPrice: 100, stopPrice: 60, targets: [150, 180, 180], bars, startContracts: 1, trigger: 30 });
  assert.equal(r.scaledIn, 2);
  assert.equal(r.addPrice, 130);
  assert.equal(r.riskAfterAddDollars, 300);
  assert.deepEqual(r.contracts.map((c) => c.points), [0, -30, -30]);
  assert.equal(r.dollars, -300);
});

test("scale-in winner: C1 at P1, then the 50% lock on the added runners (SHORT)", () => {
  const bars = [bar(200, 201, 185, 186), bar(186, 187, 150, 151), bar(151, 152, 140, 141), bar(141, 160, 141, 158)];
  const r = simulateSized({ direction: "SHORT", entryPrice: 200, stopPrice: 240, targets: [150, 110, 110], bars, startContracts: 1, trigger: 20 });
  assert.equal(r.addPrice, 180);
  assert.equal(r.p1Reached, true);
  // C1 +50 at P1. Best before bar 4 = 60 -> lock stop 170; bar 4 high 160 < 170 -> still open, marked 158.
  assert.equal(r.open, true);
  assert.deepEqual(r.contracts.map((c) => c.points), [50, 22, 22]);
});

test("original stop in the trigger bar counts first: no add", () => {
  const bars = [bar(100, 131, 59, 120)];
  const r = simulateSized({ direction: "LONG", entryPrice: 100, stopPrice: 60, targets: [150, 180, 180], bars, startContracts: 1, trigger: 30 });
  assert.equal(r.scaledIn, 0);
  assert.equal(r.dollars, -200);
});

test("no scale-in when P1 is no further than the trigger", () => {
  const bars = [bar(100, 126, 99, 125), bar(125, 135, 120, 130)];
  const r = simulateSized({ direction: "LONG", entryPrice: 100, stopPrice: 60, targets: [125, 180, 180], bars, startContracts: 1, trigger: 30 });
  assert.equal(r.scaledIn, 0);
  assert.equal(r.p1Reached, true);
});

test("same-bar path rule vs worst case", () => {
  // LONG, open near the low: O-L-H-C. Low before the trigger, close above entry -> no stop (path), stop (worst).
  const b = { open: 99, high: 131, low: 98, close: 120 };
  assert.equal(sameBarStopAfterTrigger("LONG", 100, b, "path"), false);
  assert.equal(sameBarStopAfterTrigger("LONG", 100, b, "worst"), true);
  // LONG, open near the high: O-H-L-C -> low after the trigger hits the entry.
  assert.equal(sameBarStopAfterTrigger("LONG", 100, { open: 125, high: 131, low: 98, close: 105 }, "path"), true);
  // SHORT mirror, open near the high: O-H-L-C -> after the low only the close matters.
  assert.equal(sameBarStopAfterTrigger("SHORT", 200, { open: 201, high: 202, low: 169, close: 185 }, "path"), false);
});

test("summary: skipped trades excluded, drawdown from the equity curve in time order", () => {
  const s = summarize([
    { entrySec: 1, dollars: 100, scaledIn: 0 },
    { entrySec: 2, dollars: -150, scaledIn: 2 },
    { entrySec: 3, dollars: -50, scaledIn: 0 },
    { entrySec: 4, skipped: true, dollars: 0, scaledIn: 0 },
    { entrySec: 5, dollars: 300, scaledIn: 1 },
  ]);
  assert.equal(s.taken, 4);
  assert.equal(s.skipped, 1);
  assert.equal(s.scaledIn, 2);
  assert.equal(s.netDollars, 200);
  assert.equal(s.winRate, 50);
  assert.equal(s.largestLoss, -150);
  assert.equal(s.maxDrawdown, 200);
});
