// Engine 29 v2 — chart events read route (issue #861). Synthetic fixtures only
// (real memory-file SHAPE, made-up prices).

import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import {
  buildEngine29ChartEvents, parseChartTime, CHART_EVENTS_MAX, ENGINE29_V2_CHART_EVENTS_SCHEMA,
} from "../logic/engine29/v2/buildChartEvents.js";
import { handleEngine29ChartEvents } from "../routes/engine29ChartEvents.js";
import { ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA } from "../logic/engine29/v2/buildEsActiveMove.js";
import { ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA } from "../logic/engine29/v2/buildLevelsTraps.js";
import { ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA } from "../logic/engine29/v2/buildSqueeze.js";

const NOW = Date.parse("2026-12-14T18:24:00.000Z");
const T = (hhmm) => `2026-12-14T${hhmm}:00.000Z`;
const plus5 = (t) => new Date(Date.parse(t) + 5 * 60 * 1000).toISOString();

const activeMoveMemory = () => ({
  schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA,
  savedAt: T("18:24"),
  move: {
    direction: "DOWN", establishedBarTime: T("16:30"), establishedAt: T("17:00"), contract: "ESH7",
    startPrice: 1000.5, startBarTime: T("14:30"), startSource: "ESTABLISHING_30M_WINDOW", bestPrice: 900, bestBarTime: T("17:30"),
  },
  rollBlock: null,
  lastEnded: null,
  history: [
    { direction: "UP", contract: "ESZ6", establishedBarTime: T("09:00"), activeFrom: T("09:30"), startPrice: 5000, endedBarTime: T("10:00"), activeUntil: T("10:30"), endReason: "CONTRACT_ROLL" },
    { direction: "UP", contract: "ESH7", establishedBarTime: T("15:00"), activeFrom: T("15:30"), startPrice: 990.25, startBarTime: null, endedBarTime: T("15:30"), activeUntil: T("16:00"), endReason: "GIVE_BACK" },
  ],
  historyKnownFrom: T("15:30"),
});

const trap = (barTime, type, level, side, extra = {}) => ({
  id: `ESH7:${level}:${side === "RESISTANCE" ? "RES" : "SUP"}:${barTime}`,
  type, barTime, barCloseTime: plus5(barTime), level, levelSources: ["h1_swing"], side,
  pokeBarTime: barTime, pokeExtreme: side === "RESISTANCE" ? level + 2 : level - 2, close: side === "RESISTANCE" ? level - 1 : level + 1,
  inZone: false, zoneIds: [], warning: null, contract: "ESH7", live: true, detectedAt: plus5(barTime),
  engine18Proof: { available: false }, move: { direction: "DOWN" },
  ...extra,
});

const levelsTrapsMemory = () => ({
  schema: ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA,
  savedAt: T("18:24"),
  contract: "ESH7",
  contractChange: null,
  lastProcessedBarTime: T("18:15"),
  pending: [], touchRuns: {}, warnings: [], recentlyCleared: [],
  events: [
    { ...trap(T("09:40"), "SELLERS_TRAPPED", 5000, "SUPPORT"), contract: "ESZ6", id: "ESZ6:5000:SUP:x" },
    trap(T("16:05"), "SELLERS_TRAPPED", 950.5, "SUPPORT", { inZone: true, warning: "SHORT_RISK" }), // before #856: no relation
    trap(T("18:00"), "REJECTED", 910.75, "SUPPORT", { relationToMove: "AGAINST_MOVE", inZone: true }),
    trap(T("18:10"), "BUYERS_TRAPPED", 920.25, "RESISTANCE", { relationToMove: "WITH_MOVE", strength: "NORMAL", inZone: true, warning: "LONG_RISK" }),
    trap(T("18:10"), "SELLERS_TRAPPED", 915, "SUPPORT", { relationToMove: "AGAINST_MOVE", strength: "WEAK", suppressedWarning: "SHORT_RISK" }),
  ],
});

const sq = (barTime, direction, from, to, close) => ({
  id: `ESH7:${direction}:x:${to}:${barTime}`, squeezeId: `ESH7:${direction}:x`, direction, from, to,
  reasons: [{ reason: to === "FAILED" ? "CLOSED_PAST_LAST_LOWER_HIGH" : "MOVE_QUALIFIES" }],
  barTime, barCloseTime: plus5(barTime),
  raw: { close, high: close + 1, low: close - 1, best: close - 2, normalRangePts: 7 },
  participation: { available: false }, engine18Proof: { available: false },
  inZone: false, zoneIds: [], warning: null, contract: "ESH7", live: true, detectedAt: plus5(barTime),
});

const squeezeMemory = () => ({
  schema: ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA,
  savedAt: T("18:24"),
  contract: "ESH7",
  contractChange: null,
  lastProcessedBarTime: T("18:15"),
  current: null, warnings: [], recentlyCleared: [], history: [],
  events: [
    sq(T("10:25"), "DOWN", "NONE", "ACTIVE", 940),
    sq(T("10:30"), "DOWN", "ACTIVE", "AT_RISK", 942.75),
    sq(T("10:55"), "DOWN", "AT_RISK", "FAILED", 948.5),
  ],
});

test("compact list: traps + squeeze transitions, one contract, oldest first", () => {
  const out = buildEngine29ChartEvents({
    activeMoveMemory: activeMoveMemory(), levelsTrapsMemory: levelsTrapsMemory(), squeezeMemory: squeezeMemory(), now: NOW,
  });
  assert.equal(out.schema, ENGINE29_V2_CHART_EVENTS_SCHEMA);
  assert.equal(out.shadowOnly, true);
  assert.equal(out.evidenceOnly, true);
  assert.equal(out.contract, "ESH7");
  // ESZ6 event dropped (prices of two contracts never mixed).
  assert.equal(out.events.length, 7);
  assert.ok(out.events.every((e) => e.contract === "ESH7"));
  const times = out.events.map((e) => Date.parse(e.t));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.deepEqual(out.counts, { SQUEEZE_ACTIVE: 1, SQUEEZE_AT_RISK: 1, SQUEEZE_FAILED: 1, SELLERS_TRAPPED: 2, REJECTED: 1, BUYERS_TRAPPED: 1 });

  const bt = out.events.find((e) => e.type === "BUYERS_TRAPPED");
  assert.deepEqual(
    { t: bt.t, tClose: bt.tClose, price: bt.price, direction: bt.direction, relationToMove: bt.relationToMove, inZone: bt.inZone, state: bt.state, warning: bt.warning },
    { t: T("18:10"), tClose: T("18:15"), price: 920.25, direction: "DOWN", relationToMove: "WITH_MOVE", inZone: true, state: null, warning: "LONG_RISK" },
  );
  const weak = out.events.find((e) => e.type === "SELLERS_TRAPPED" && e.t === T("18:10"));
  assert.equal(weak.relationToMove, "AGAINST_MOVE");
  assert.equal(weak.strength, "WEAK");
  assert.equal(weak.warning, null); // suppressed warnings are not re-shown
  const old = out.events.find((e) => e.t === T("16:05"));
  assert.equal(old.relationToMove, null); // pre-#856 event: unknown, not guessed

  const failed = out.events.find((e) => e.state === "FAILED");
  assert.deepEqual(
    { type: failed.type, direction: failed.direction, from: failed.from, price: failed.price, high: failed.high, low: failed.low, reasons: failed.reasons },
    { type: "SQUEEZE", direction: "DOWN", from: "AT_RISK", price: 948.5, high: 949.5, low: 947.5, reasons: ["CLOSED_PAST_LAST_LOWER_HIGH"] },
  );
  // No trade words anywhere in the list.
  assert.doesNotMatch(JSON.stringify(out), /"(BUY|SELL|LONG|SHORT|GO)"/);
});

test("active move segments: ended + current, other contract dropped, known-from kept", () => {
  const out = buildEngine29ChartEvents({ activeMoveMemory: activeMoveMemory(), levelsTrapsMemory: levelsTrapsMemory(), now: NOW });
  assert.equal(out.activeMove.available, true);
  assert.equal(out.activeMove.knownFrom, T("15:30"));
  assert.equal(out.activeMove.asOf, T("18:24"));
  assert.equal(out.activeMove.current, "DOWN");
  assert.equal(out.activeMove.stale, false);
  assert.deepEqual(out.activeMove.segments, [
    { direction: "UP", from: T("15:30"), until: T("16:00"), startPrice: 990.25, endReason: "GIVE_BACK", contract: "ESH7" },
    // current move: active from the close of the 30m bar that established it
    { direction: "DOWN", from: T("17:00"), until: null, startPrice: 1000.5, endReason: null, contract: "ESH7" },
  ]);
});

test("from / to window filters by event bar time (inclusive)", () => {
  const out = buildEngine29ChartEvents({
    levelsTrapsMemory: levelsTrapsMemory(), squeezeMemory: squeezeMemory(),
    from: Date.parse(T("10:30")), to: Date.parse(T("18:00")), now: NOW,
  });
  assert.deepEqual(out.events.map((e) => e.t), [T("10:30"), T("10:55"), T("16:05"), T("18:00")]);
  assert.deepEqual(out.window, { from: T("10:30"), to: T("18:00") });
});

test("missing / foreign memory files are labelled, never break the list", () => {
  const out = buildEngine29ChartEvents({ activeMoveMemory: { schema: "other" }, levelsTrapsMemory: null, squeezeMemory: squeezeMemory(), now: NOW });
  assert.deepEqual(out.activeMove, { available: false, reason: "MEMORY_SCHEMA_DIFFERS", segments: [] });
  assert.equal(out.sources.levelsTraps.reason, "NO_MEMORY_FILE");
  assert.equal(out.events.length, 3);
  const none = buildEngine29ChartEvents({ now: NOW });
  assert.equal(none.events.length, 0);
  assert.equal(none.contract, null);
});

test("stale memory is labelled stale (never shown as new)", () => {
  const out = buildEngine29ChartEvents({ activeMoveMemory: activeMoveMemory(), squeezeMemory: squeezeMemory(), now: NOW + 60 * 60 * 1000 });
  assert.equal(out.activeMove.stale, true);
  assert.equal(out.sources.squeeze.stale, true);
});

test("bounded size: newest kept, truncated set", () => {
  const big = levelsTrapsMemory();
  const sqBig = squeezeMemory();
  const base = Date.parse(T("00:00"));
  big.events = Array.from({ length: 600 }, (_, i) => trap(new Date(base + i * 60_000).toISOString(), "REJECTED", 900 + i, "SUPPORT"));
  sqBig.events = Array.from({ length: 600 }, (_, i) => sq(new Date(base + i * 60_000 + 30_000).toISOString(), "UP", "NONE", "WATCH", 900));
  const out = buildEngine29ChartEvents({ levelsTrapsMemory: big, squeezeMemory: sqBig, now: NOW });
  assert.equal(out.events.length, CHART_EVENTS_MAX);
  assert.equal(out.truncated, true);
  assert.equal(out.events.at(-1).source, "SQUEEZE");
});

test("contract can be asked for", () => {
  const out = buildEngine29ChartEvents({ levelsTrapsMemory: levelsTrapsMemory(), contract: "esz6", now: NOW });
  assert.equal(out.contract, "ESZ6");
  assert.equal(out.events.length, 1);
  assert.equal(out.events[0].price, 5000);
});

test("parseChartTime: ISO, seconds, ms, empty, bad", () => {
  assert.equal(parseChartTime(""), null);
  assert.equal(parseChartTime(undefined), null);
  assert.equal(parseChartTime(T("10:00")), Date.parse(T("10:00")));
  assert.equal(parseChartTime(String(Date.parse(T("10:00")) / 1000)), Date.parse(T("10:00")));
  assert.equal(parseChartTime(String(Date.parse(T("10:00")))), Date.parse(T("10:00")));
  assert.ok(Number.isNaN(parseChartTime("yesterday-ish")));
});

test("route handler: 400 on bad window, reader errors isolated, read-only", () => {
  assert.equal(handleEngine29ChartEvents({ from: "nope" }, { readers: {}, now: NOW }).status, 400);
  assert.equal(handleEngine29ChartEvents({ from: T("12:00"), to: T("11:00") }, { readers: {}, now: NOW }).status, 400);
  const boom = () => { throw new Error("disk"); };
  const r = handleEngine29ChartEvents({}, { readers: { activeMove: boom, levelsTraps: () => levelsTrapsMemory(), squeeze: boom }, now: NOW });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.data.activeMove.available, false);
  assert.equal(r.body.data.events.length, 4);
});

test("route reads the real store files (env override) and never writes them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29chart-"));
  const files = {
    ENGINE29_ACTIVE_MOVE_FILE: [path.join(dir, "am.json"), activeMoveMemory()],
    ENGINE29_LEVELS_TRAPS_FILE: [path.join(dir, "lt.json"), levelsTrapsMemory()],
    ENGINE29_SQUEEZE_FILE: [path.join(dir, "sq.json"), squeezeMemory()],
  };
  for (const [k, [p, v]] of Object.entries(files)) { fs.writeFileSync(p, JSON.stringify(v)); process.env[k] = p; }
  const before = Object.values(files).map(([p]) => fs.readFileSync(p, "utf8"));
  // Fresh module instances so the store paths pick up the env override.
  const am = await import(`../logic/engine29/v2/activeMoveStore.js?t=${Date.now()}`);
  const lt = await import(`../logic/engine29/v2/levelsTrapsStore.js?t=${Date.now()}`);
  const sqs = await import(`../logic/engine29/v2/squeezeStore.js?t=${Date.now()}`);
  const r = handleEngine29ChartEvents({}, {
    readers: { activeMove: () => am.readEngine29ActiveMoveMemory(), levelsTraps: () => lt.readEngine29LevelsTrapsMemory(), squeeze: () => sqs.readEngine29SqueezeMemory() },
    now: NOW,
  });
  assert.equal(r.body.data.events.length, 7);
  assert.equal(r.body.data.activeMove.segments.length, 2);
  assert.deepEqual(Object.values(files).map(([p]) => fs.readFileSync(p, "utf8")), before);
  for (const k of Object.keys(files)) delete process.env[k];
});
