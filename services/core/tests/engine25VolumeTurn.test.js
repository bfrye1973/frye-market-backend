// Engine 25 Volume Turn add-on (shadow) — synthetic fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import {
  buildDivergence,
  buildVolumeTurnReading,
  finishedBarsAt,
  isStockSessionOpen,
  mergeSeries,
  sideOf,
} from "../logic/engine25/volumeTurn/buildVolumeTurn.js";
import { tagZonePosition } from "../logic/engine25/volumeTurn/zonePosition.js";
import { dropFormingBars, normalizeBars, readOwnerZones, withTimeout } from "../logic/engine25/volumeTurn/readInputs.js";
import { runVolumeTurn } from "../jobs/updateEngine25VolumeTurn.js";

// Mon Dec 14 2026, 10:00 AM Arizona = 17:00Z
const T0 = Date.parse("2026-12-14T17:00:00Z");
const MIN = 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

function ten(minOffset, vol, stocks) {
  return { timeframe: "10m", sourceTimestamp: iso(T0 + minOffset * MIN), volumeBuyPct: vol, stocksUpPct: stocks };
}

function bars(startMs, n, lows, highs, close = 100) {
  return Array.from({ length: n }, (_, i) => ({
    timeMs: startMs + i * 10 * MIN,
    open: close,
    high: highs[i],
    low: lows[i],
    close,
  }));
}

const FORBIDDEN = /\b(BUY|SELL|LONG|SHORT|GO)\b/;

test("session window is 7:30 AM to 2:00 PM Arizona, weekdays", () => {
  assert.equal(isStockSessionOpen(Date.parse("2026-12-14T14:30:00Z")), true); // 7:30 AZ
  assert.equal(isStockSessionOpen(Date.parse("2026-12-14T14:20:00Z")), false);
  assert.equal(isStockSessionOpen(Date.parse("2026-12-14T21:10:00Z")), false); // 2:10 PM
  assert.equal(isStockSessionOpen(Date.parse("2026-12-12T17:00:00Z")), false); // Saturday
});

test("series keyed by sourceTimestamp, each reading counted once", () => {
  const a = ten(0, 40, 40);
  const merged = mergeSeries([a], [{ ...a, volumeBuyPct: 99 }, ten(10, 45, 45)]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].volumeBuyPct, 40);
  assert.equal(sideOf(55), "BUYERS");
  assert.equal(sideOf(45), "SELLERS");
});

test("1H rolling over: 10m on buyers 2 readings in a row while 1H on sellers -> TURNING_TO_BUYERS", () => {
  const series = [ten(-20, 30, 35), ten(-10, 52, 54), ten(0, 58, 60)];
  const hourly = [{ sourceTimestamp: iso(T0 - 30 * MIN), volumeBuyPct: 38, stocksUpPct: 40 }];
  const r = buildVolumeTurnReading({ tenMinuteSeries: series, hourlySeries: hourly, sourceTimestamp: series[2].sourceTimestamp, now: T0 + MIN });
  assert.equal(r.read, "TURNING_TO_BUYERS");
  assert.equal(r.numbers.agreement, "STRONG");
  assert.equal(r.numbers.speed.volumeBuyPctPerReading, 14);
  assert.equal(r.strength, "HIGH"); // flip + STRONG + speed
  assert.equal(r.freshness.tenMinute, "FRESH");
  assert.equal(r.noVote, true);
  assert.doesNotMatch(JSON.stringify(r), FORBIDDEN);
});

test("only one 10m reading on the other side -> NONE", () => {
  const series = [ten(-10, 40, 40), ten(0, 58, 60)];
  const hourly = [{ sourceTimestamp: iso(T0 - 30 * MIN), volumeBuyPct: 38, stocksUpPct: 40 }];
  const r = buildVolumeTurnReading({ tenMinuteSeries: series, hourlySeries: hourly, sourceTimestamp: series[1].sourceTimestamp, now: T0 });
  assert.equal(r.read, "NONE");
});

test("agreement WEAK and SPLIT", () => {
  const hourly = [{ sourceTimestamp: iso(T0 - 30 * MIN), volumeBuyPct: 60, stocksUpPct: 60 }];
  const weak = [ten(-10, 45, 55), ten(0, 44, 56)];
  const w = buildVolumeTurnReading({ tenMinuteSeries: weak, hourlySeries: hourly, sourceTimestamp: weak[1].sourceTimestamp, now: T0 });
  assert.equal(w.numbers.agreement, "WEAK");
  assert.equal(w.read, "TURNING_TO_SELLERS");

  const hourlyMixed = [{ sourceTimestamp: iso(T0 - 30 * MIN), volumeBuyPct: 60, stocksUpPct: 40 }];
  const split = [ten(-10, 45, 55), ten(0, 44, 56)];
  const s = buildVolumeTurnReading({ tenMinuteSeries: split, hourlySeries: hourlyMixed, sourceTimestamp: split[1].sourceTimestamp, now: T0 });
  assert.equal(s.numbers.agreement, "SPLIT");
  assert.equal(s.read, "NONE");
});

test("no lookahead: later readings and unfinished bars are ignored", () => {
  const series = [ten(-20, 30, 35), ten(-10, 52, 54), ten(0, 58, 60), ten(10, 20, 20)];
  const hourly = [
    { sourceTimestamp: iso(T0 - 30 * MIN), volumeBuyPct: 38, stocksUpPct: 40 },
    { sourceTimestamp: iso(T0 + 5 * MIN), volumeBuyPct: 70, stocksUpPct: 70 }, // future
  ];
  const r = buildVolumeTurnReading({ tenMinuteSeries: series, hourlySeries: hourly, sourceTimestamp: series[2].sourceTimestamp, now: T0 + 30 * MIN });
  assert.equal(r.read, "TURNING_TO_BUYERS");
  assert.equal(r.numbers.hourly.volumeBuyPct, 38);
  assert.equal(r.freshness.tenMinute, "STALE");

  const b = bars(T0 - 30 * MIN, 4, [1, 1, 1, 1], [2, 2, 2, 2]);
  assert.equal(finishedBarsAt(b, T0).length, 3); // bar starting at T0 is not finished
  assert.equal(dropFormingBars(b, T0 + 5 * MIN).length, 3);
});

test("divergence: ES new 10m low not confirmed by QQQ/RSP, VIX no new high -> count 3 of 4", () => {
  const start = T0 - 70 * MIN; // 7 finished bars before T0
  const flat = [10, 10, 10, 10, 10, 10, 10];
  const es = bars(start, 7, [10, 10, 10, 10, 10, 10, 9], [12, 12, 12, 12, 12, 12, 12]);
  const qqq = bars(start, 7, flat, [12, 12, 12, 12, 12, 12, 12]);
  const rsp = bars(start, 7, flat, [12, 12, 12, 12, 12, 12, 12]);
  const mdy = bars(start, 7, [10, 10, 10, 10, 10, 10, 8], [12, 12, 12, 12, 12, 12, 12]);
  const vix = bars(start, 7, flat, [20, 20, 20, 20, 20, 20, 19]);
  const d = buildDivergence({ barsBySymbol: { ES: es, QQQ: qqq, RSP: rsp, MDY: mdy, VIX: vix }, atMs: T0 });
  assert.equal(d.esEvent, "NEW_LOW");
  assert.equal(d.count, 3);
  assert.equal(d.checks.MDY.notConfirming, false);
  assert.equal(d.checks.VIX.watched, "NEW_HIGH");

  // A symbol whose last bar is not the same bar as ES is not counted.
  const d2 = buildDivergence({ barsBySymbol: { ES: es, QQQ: qqq.slice(0, 6) }, atMs: T0 });
  assert.equal(d2.checks.QQQ.available, false);
});

test("zone position: top / middle / bottom, negotiated first, outside -> nearest", () => {
  const zones = {
    zones: [{ id: "Z1", lo: 100, hi: 130 }],
    negotiatedZones: [{ id: "N1", lo: 110, hi: 120 }],
  };
  assert.equal(tagZonePosition({ price: 101, zones }).zone.position, "BOTTOM");
  assert.equal(tagZonePosition({ price: 129, zones }).zone.position, "TOP");
  const neg = tagZonePosition({ price: 115, zones });
  assert.equal(neg.zone.zoneKind, "NEGOTIATED");
  assert.equal(neg.zone.position, "MIDDLE");
  assert.equal(neg.parentZone.position, "MIDDLE");
  const out = tagZonePosition({ price: 140, zones });
  assert.equal(out.inZone, false);
  assert.equal(out.nearestBelow.distancePts, 10);
  assert.equal(tagZonePosition({ price: null, zones }).available, false);
});

test("bounded readers: timeout rejects; zone read errors are contained; bars normalized", async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20, "x"), /VOLUME_TURN_TIMEOUT/);
  const z = readOwnerZones(() => {
    throw new Error("boom");
  });
  assert.equal(z.ok, false);
  const nb = normalizeBars([{ time: 1700000000, open: 1, high: 2, low: 0.5, close: 1.5 }], "s");
  assert.equal(nb[0].timeMs, 1700000000000);
});

function snapshot(minOffset, advVolShare) {
  // 11 sector cards, synthetic numbers, same shape as the 10m archive snapshot.
  const cards = Array.from({ length: 11 }, (_, i) => ({
    sector: [
      "Information Technology", "Materials", "Health Care", "Communication Services", "Real Estate",
      "Energy", "Consumer Staples", "Consumer Discretionary", "Financials", "Utilities", "Industrials",
    ][i],
    up: advVolShare,
    down: 100 - advVolShare,
    nh: 5,
    nl: 5,
    breadth_pct: 50,
    momentum_pct: 50,
    advancingVolume: advVolShare,
    decliningVolume: 100 - advVolShare,
    unchangedVolume: 0,
    stocksScanned: 100,
    stocksWithVolume: 100,
  }));
  return { sourceTimestamp: iso(T0 + minOffset * MIN), sectorCards: cards };
}

test("job: writes only its own files, logs each finished reading once, survives failing readers", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vt-"));
  const archive = [snapshot(-20, 30), snapshot(-10, 52), snapshot(0, 58)];
  const deps = {
    dir,
    readArchiveFn: async ({ afterTimestamp }) =>
      archive.filter((s) => !afterTimestamp || Date.parse(s.sourceTimestamp) > Date.parse(afterTimestamp)),
    readHourlyFn: async () => ({ ...snapshot(-40, 38) }),
    readBarsFn: async () => {
      throw new Error("bars down");
    },
    readZonesFn: () => ({ ok: true, zones: [], negotiatedZones: [] }),
  };
  const r1 = await runVolumeTurn({ ...deps, now: T0 + 2 * MIN });
  assert.equal(r1.newReadings, 3);
  const state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.status.read, "TURNING_TO_BUYERS");
  assert.equal(state.turns.length, 3);
  assert.ok(state.errors.some((e) => e.startsWith("BARS:")));

  const r2 = await runVolumeTurn({ ...deps, now: T0 + 4 * MIN });
  assert.equal(r2.newReadings, 0);
  const lines = fs.readFileSync(path.join(dir, "turns-2026-12-14.jsonl"), "utf8").trim().split("\n");
  assert.equal(lines.length, 3);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["state.json", "turns-2026-12-14.jsonl"]);

  const closed = await runVolumeTurn({ ...deps, now: Date.parse("2026-12-12T17:00:00Z") });
  assert.equal(closed.sessionClosed, true);
  fs.rmSync(dir, { recursive: true, force: true });
});
