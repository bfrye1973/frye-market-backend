// Early profit protection backtest (#435) — unit tests. SYNTHETIC FIXTURES ONLY.
// Run: node --test scripts/research/engine28EarlyLock/earlyLock.test.js
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  VARIANTS, EXPLORATORY_VARIANTS, simulateTrade, summarize, lockStop, fixedTarget,
  parseNegZones, planFromZones, findZoneVisits,
} from "./earlyLock.core.js";

const V = Object.fromEntries([...VARIANTS, ...EXPLORATORY_VARIANTS].map((v) => [v.id, v]));
const T0 = 1700000000;
// [open, high, low, close] -> bars one minute apart
const mk = (rows) => rows.map(([o, h, l, c], i) => ({ time: T0 + i * 60, open: o, high: h, low: l, close: c }));
const LONG = { direction: "LONG", entryPrice: 100, stopPrice: 60, targets: [160, 180, 180] };

test("lockStop rounds toward entry", () => {
  assert.equal(lockStop({ direction: "LONG", entryPrice: 100, bestFavorablePoints: 21.75, frac: 0.5 }), 110.75);
  assert.equal(lockStop({ direction: "LONG", entryPrice: 100, bestFavorablePoints: 21.6, frac: 0.5 }), 110.75);
  assert.equal(lockStop({ direction: "SHORT", entryPrice: 100, bestFavorablePoints: 21.6, frac: 0.5 }), 89.25);
  assert.equal(fixedTarget({ direction: "SHORT", entryPrice: 100, points: 20 }), 80);
});

test("LIVE: stop never moves before P1 (Dec 4 shape: +51 then back through entry)", () => {
  const bars = mk([[100, 125, 99, 120], [120, 151, 118, 140], [140, 141, 95, 96], [96, 97, 80, 85]]);
  const r = simulateTrade({ ...LONG, bars, variant: V.LIVE });
  assert.equal(r.open, true);
  assert.equal(r.events.filter((e) => e.kind === "STOP_MOVED").length, 0);
  assert.equal(r.totalPoints, -45); // 3 x (85 - 100), marked to last close
  assert.equal(r.peakOpenPoints, 153);
  assert.equal(r.givenBackDollars, (153 + 45) * 5);
});

test("L20: +20 on a completed bar moves the stop on the NEXT bar to BE + 50%", () => {
  const bars = mk([[100, 121, 99, 118], [118, 119, 109, 112], [112, 113, 105, 106]]);
  const r = simulateTrade({ ...LONG, bars, variant: V.L20 });
  // bar0 best +21 -> stop 110.5 from bar1; bar1 low 109 hits it.
  const ex = r.contracts.map((c) => [c.id, c.price, c.reason]);
  assert.deepEqual(ex, [["C1", 110.5, "EARLY_LOCK_50"], ["C2", 110.5, "EARLY_LOCK_50"], ["C3", 110.5, "EARLY_LOCK_50"]]);
  assert.equal(r.totalPoints, 31.5);
});

test("no same-bar lookahead: a bar's own high does not tighten its own stop", () => {
  // bar0 +10 only. bar1 spikes to +40 and dips to 101 in the same bar: L20 is not armed yet.
  const bars = mk([[100, 110, 99, 105], [105, 140, 101, 130], [130, 131, 115, 116]]);
  const r = simulateTrade({ ...LONG, bars, variant: V.L20 });
  // armed from bar2 with best +40 -> stop 120, bar2 low 115 hits.
  assert.equal(r.contracts[0].price, 120);
  assert.equal(r.contracts[0].time, T0 + 120);
});

test("stop and target in the same bar: stop counts first", () => {
  const bars = mk([[100, 165, 55, 150]]);
  const r = simulateTrade({ ...LONG, bars, variant: V.LIVE });
  assert.ok(r.contracts.every((c) => c.price === 60 && c.reason === "PROTECTIVE_STOP"));
});

test("gap through the stop fills at the open", () => {
  const bars = mk([[100, 101, 99, 100], [50, 52, 45, 48]]);
  const r = simulateTrade({ ...LONG, bars, variant: V.LIVE });
  assert.equal(r.contracts[0].price, 50);
});

test("LIVE after P1: BE then 50% lock on C2/C3, tighten only", () => {
  const bars = mk([[100, 161, 99, 150], [150, 170, 140, 165], [165, 166, 134, 135]]);
  const r = simulateTrade({ ...LONG, bars, variant: V.LIVE });
  assert.equal(r.contracts[0].price, 160); // C1 at T1
  // bar1 stop = lock 50% of +61 = 130.5 (from bar0); bar2 stop = 50% of +70 = 135 -> hit
  assert.equal(r.contracts[1].price, 135);
  assert.equal(r.contracts[1].reason, "PROFIT_LOCK_50");
});

test("BE20: breakeven only, no trailing before P1", () => {
  const bars = mk([[100, 150, 99, 140], [140, 141, 100, 101]]);
  const r = simulateTrade({ ...LONG, bars, variant: V.BE20 });
  assert.ok(r.contracts.every((c) => c.price === 100 && c.reason === "EARLY_BREAKEVEN"));
});

test("P1F20: C1 banks +20; C2/C3 keep the original stop until the original P1", () => {
  const bars = mk([[100, 125, 99, 120], [120, 121, 90, 95], [95, 96, 55, 60]]);
  const r = simulateTrade({ ...LONG, bars, variant: V.P1F20 });
  assert.deepEqual(r.contracts.map((c) => c.price), [120, 60, 60]);
  const rb = simulateTrade({ ...LONG, bars, variant: V["P1F20-BE"] });
  assert.deepEqual(rb.contracts.map((c) => c.price), [120, 112.5, 112.5]); // C1 exit arms BE + 50% lock
});

test("SHORT mirror of L20", () => {
  const bars = mk([[100, 101, 79, 82], [82, 91, 81, 90]]);
  const r = simulateTrade({ direction: "SHORT", entryPrice: 100, stopPrice: 140, targets: [40, 20, 20], bars, variant: V.L20 });
  assert.equal(r.contracts[0].price, 89.5);
  assert.equal(r.totalPoints, 31.5);
});

test("summarize: drawdown, wins, big winners cut (kept < half of baseline)", () => {
  const base = [
    { key: "a", dollars: 1000, p1Reached: true, givenBackDollars: 0, open: false },
    { key: "b", dollars: -300, p1Reached: false, givenBackDollars: 200, open: false },
    { key: "c", dollars: 600, p1Reached: true, givenBackDollars: 0, open: false },
  ];
  const variant = [
    { key: "a", dollars: 400, givenBackDollars: 0, open: false },
    { key: "b", dollars: 50, givenBackDollars: 0, open: false },
    { key: "c", dollars: 500, givenBackDollars: 0, open: false },
  ];
  const map = new Map(base.map((r) => [r.key, r]));
  const sb = summarize(base, map);
  assert.equal(sb.netDollars, 1300);
  assert.equal(sb.maxDrawdownDollars, 300);
  const sv = summarize(variant, map);
  assert.equal(sv.bigWinners, 2);
  assert.equal(sv.bigWinnersCut, 1);
  assert.equal(sv.losersImproved, 1);
  assert.equal(sv.winRate, 100);
});

test("zones: parse unique NEG zones; plan uses 0.25% stop, edge P1, 80% P1 on wide gaps", () => {
  const z = parseNegZones("7000-7100 | NEG 100.00-140.00 # x\n | NEG 300-320\n | NEG 100.00-140.00\n | NEG 180-200");
  assert.deepEqual(z.map((x) => [x.lo, x.hi]), [[100, 140], [180, 200], [300, 320]]);
  const narrow = planFromZones({ direction: "LONG", entryPrice: 130, zone: z[0], zones: z });
  assert.equal(narrow.stop, 99.75);
  assert.deepEqual(narrow.targets, [180, 190, 190]);
  const zw = parseNegZones("NEG 100-140 NEG 300-320");
  const wide = planFromZones({ direction: "LONG", entryPrice: 130, zone: zw[0], zones: zw });
  assert.equal(wide.wide, true);
  assert.equal(wide.targets[0], 266); // 130 + 0.8 * (300 - 130)
  const short = planFromZones({ direction: "SHORT", entryPrice: 185, zone: z[1], zones: z });
  assert.equal(short.stop, 200.5);
  assert.deepEqual(short.targets, [140, 120, 120]);
});

test("zone visits: approach side sets direction; uses completed bars only", () => {
  const zones = parseNegZones("NEG 100-140 NEG 200-220");
  const bars = [
    { time: 0, open: 160, high: 162, low: 150, close: 155 }, // outside zone + band (band 6)
    { time: 600, open: 155, high: 156, low: 138, close: 139 }, // touches from above -> LONG @139
  ];
  const v = findZoneVisits({ bars, barSeconds: 600, zonesAt: () => zones });
  assert.equal(v.length, 1);
  assert.equal(v[0].direction, "LONG");
  assert.equal(v[0].entryPrice, 139);
  assert.equal(v[0].entryTime, 1200); // decided at the bar close
  // A bar that closes through the far edge is a break, not an entry.
  const brk = [bars[0], { time: 600, open: 155, high: 156, low: 90, close: 95 }];
  assert.equal(findZoneVisits({ bars: brk, barSeconds: 600, zonesAt: () => zones }).length, 0);
});

test("repo hygiene: this folder holds code and docs only (no bar or journal data)", () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  for (const f of fs.readdirSync(dir)) {
    assert.match(f, /\.(js|mjs|md)$/, `unexpected file ${f}`);
  }
});

test("stop caps: never more than N from entry; a closer zone stop is kept", async () => {
  const { cappedStop, capVariants } = await import("./earlyLock.core.js");
  assert.equal(cappedStop({ direction: "LONG", entryPrice: 100, stopPrice: 60, cap: 20 }), 80);
  assert.equal(cappedStop({ direction: "LONG", entryPrice: 100, stopPrice: 90, cap: 20 }), 90);
  assert.equal(cappedStop({ direction: "SHORT", entryPrice: 100, stopPrice: 140, cap: 25 }), 125);
  assert.equal(cappedStop({ direction: "LONG", entryPrice: 100, stopPrice: 60, cap: null }), 60);
  const cv = capVariants();
  assert.equal(cv.length, 35);
  // Shakeout: dips 22 below entry, then runs to the targets.
  const bars = mk([[100, 101, 78, 90], [90, 185, 89, 180]]);
  const capped = simulateTrade({ ...LONG, bars, variant: cv.find((v) => v.id === "S20+LIVE") });
  assert.equal(capped.protectiveStopOut, true);
  assert.equal(capped.totalPoints, -60);
  const zone = simulateTrade({ ...LONG, bars, variant: cv.find((v) => v.id === "NOCAP+LIVE") });
  assert.equal(zone.totalPoints, 60 + 80 + 80);
});

test("ZW15: Dec 4 check (zone 7325.25-7364.25 -> 7319.25), min 2 pts, SHORT mirror, cap 25 on top", async () => {
  const { zoneWidthStop, zwVariants } = await import("./earlyLock.core.js");
  assert.equal(zoneWidthStop({ direction: "LONG", zone: { lo: 7325.25, hi: 7364.25 }, pct: 0.15 }), 7319.25);
  assert.equal(zoneWidthStop({ direction: "LONG", zone: { lo: 100, hi: 108 }, pct: 0.15 }), 98);
  assert.equal(zoneWidthStop({ direction: "SHORT", zone: { lo: 100, hi: 140 }, pct: 0.15 }), 146);
  const zv = zwVariants();
  assert.equal(zv.length, 16);
  const v = zv.find((x) => x.id === "ZW20+S25+LIVE");
  // zone 0-100, width 100 -> ZW20 stop at -20 (120 from entry 100); cap 25 -> 75.
  const r = simulateTrade({ direction: "LONG", entryPrice: 100, stopPrice: -1, targets: [160, 180, 180],
    bars: mk([[100, 101, 70, 72]]), variant: v, entryZone: { lo: 0, hi: 100 } });
  assert.equal(r.initialStop, 75);
});
