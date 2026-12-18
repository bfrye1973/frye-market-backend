// Engine 3 v8 — the cage + the strict code caller (docs/engines/ENGINE3.md §00). Locked owner cases first.
// Synthetic candles only (no market data in the repo).
import test from "node:test";
import assert from "node:assert/strict";
import { decideV8, cage, readActiveMove, nextZone } from "../logic/engine3/v8/decide.js";
import { V8_CONFIG } from "../logic/engine3/v8/config.js";

const MIN = 60000, TEN = 10 * MIN, T0 = Date.UTC(2026, 11, 1, 15, 0);

/** 10m candles from a list of closes: open = previous close, 1-pt wicks. Optional per-bar overrides. */
function candles(closes, over = {}, t0 = T0) {
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c;
    return { startMs: t0 + i * TEN, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 100, ...(over[i] ?? {}) };
  });
}
const path = (points, n = 4) => {
  const out = [points[0]];
  for (let k = 1; k < points.length; k++) for (let j = 1; j <= n; j++) out.push(Math.round((points[k - 1] + (points[k] - points[k - 1]) * j / n) * 4) / 4);
  return out;
};
const nowAfter = (bars) => bars.at(-1).startMs + TEN + MIN;
const gos = (r) => r.facts.events.filter((e) => e.type === "GO");
const UP_RUNNING = { value: "UP", phase: "RUNNING" };
const UP_FADING = { value: "UP", phase: "FADING" };

const Z_TOP = { low: 7268, high: 7308, midline: 7288 };
const Z_LOW = { low: 7186, high: 7226, midline: 7206 };
const Z_DEC16 = { low: 7082, high: 7130, midline: 7106 };
const ZONES = [Z_LOW, Z_TOP, Z_DEC16];
const RUN_UP = path([7100, 7140, 7128, 7170, 7158, 7200, 7188, 7232, 7220, 7262, 7250], 4);
const TOP_TAP = [7258, 7266, 7272, 7270, 7262, 7257, 7254];
const PULLBACK = [7246, 7236, 7228, 7218, 7210, 7202, 7199];
const BUY_BACK = [7204, 7211, 7213];

// ---------- the locked owner cases ----------

test("Case 001 (Dec 16 23:05 / Dec 17 00:05): price comes up from BELOW the zone, never reaches the midline -> no SHORT", () => {
  const closes = [...path([6940, 6970, 6958, 6990, 6978, 7010, 6998, 7030, 7018, 7050, 7038, 7070, 7060]), 7066, 7072, 7076, 7079, 7078, 7077, 7075.5, 7076.5];
  const bars = candles(closes, { [closes.length - 4]: { high: 7083.75 }, [closes.length - 1]: { high: 7083.5 } });
  const r = decideV8({ zone: Z_DEC16, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT");
  assert.equal(gos(r).length, 0);
  assert.ok(r.reasons.includes("NO_SIDE_HAS_TAKEN_THE_MIDLINE"));
  assert.deepEqual(r.allowedCalls, ["WAIT", "LONG"], "the cage would not let any caller (code or AI) say SHORT");
});

test("Case 001 cage: even if sellers had taken and held the midline, a running UP Active Move blocks the SHORT", () => {
  const closes = [...path([7040, 7080, 7070, 7110]), 7114, 7100, 7098];
  const bars = candles(closes);
  const r = decideV8({ zone: Z_DEC16, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.ok(gos(r).some((e) => e.side === "SHORT"), "the code caller's own rules say SHORT");
  assert.equal(r.call, "WAIT", "the cage blocks it");
  assert.equal(r.go.blockedByCage, true);
  assert.ok(r.reasons.some((x) => x.includes("NOT_AGAINST_RUNNING_ACTIVE_MOVE")));
  // with the move fading, the same SHORT stands
  const r2 = decideV8({ zone: Z_DEC16, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_FADING });
  assert.equal(r2.call, "SHORT");
});

test("Case 002 (Dec 17 tap): up move stalls under the TOP zone midline -> no SHORT up top", () => {
  const bars = candles([...RUN_UP, ...TOP_TAP], { [RUN_UP.length + 2]: { high: 7276.75 } });
  const r = decideV8({ zone: Z_TOP, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT");
  assert.equal(gos(r).length, 0);
  assert.equal(r.facts.zoneRead.owner, null, "nobody took the 7288 midline");
});

test("Case 002: pullback to the zone below — sellers' take is caged (up move running); buyers take it back and hold -> GO LONG", () => {
  const bars = candles([...RUN_UP, ...TOP_TAP, ...PULLBACK, ...BUY_BACK]);
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.ok(r.facts.events.some((e) => e.type === "OWNS_MIDLINE" && e.side === "SHORT"), "sellers took and held 7206 first");
  assert.equal(r.call, "LONG");
  assert.equal(r.entryOk, true);
  assert.deepEqual(r.allowedCalls, ["WAIT", "LONG"]);
  // one step earlier (sellers own it), the cage keeps the code at WAIT
  const early = candles([...RUN_UP, ...TOP_TAP, ...PULLBACK]);
  const e = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: early, now: nowAfter(early), activeMove: UP_RUNNING });
  assert.equal(e.call, "WAIT");
});

test("Case 003 (Dec 17 night): price holds the TOP of the zone and never reaches the midline -> the strict code caller WAITs (this is the AI's call)", () => {
  const hold = [7228.75, 7233, 7228.25, 7231, 7230.5, 7223.5, 7226.25, 7227.25, 7221.25, 7222.5, 7219.75, 7221.5, 7225, 7228.75, 7231.25, 7238.25];
  const bars = candles([...RUN_UP, 7246, 7238, 7232, ...hold], { [RUN_UP.length + 3 + 10]: { low: 7218.5 } });
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT");
  assert.ok(r.reasons.includes("NO_SIDE_HAS_TAKEN_THE_MIDLINE"));
  assert.deepEqual(r.allowedCalls, ["WAIT", "LONG"], "the cage leaves LONG open for the AI");
});

// ---------- the strict code caller ----------

test("Confirmation: one 10m close across the midline is not enough — it must hold on the next 10m close", () => {
  const bars = candles([...RUN_UP, ...TOP_TAP, ...PULLBACK, 7204, 7211]);
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT");
  assert.ok(r.reasons.some((x) => x.startsWith("WAITING_FOR_HOLD: LONG")));
});

test("Location: hold close more than 25% of the width past the midline -> WAIT; a later retest near the midline -> GO", () => {
  const base = [...RUN_UP, ...TOP_TAP, ...PULLBACK, 7204, 7212, 7219]; // 25% of 40 = 10 -> LONG at or below 7216
  let bars = candles(base);
  let r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT");
  assert.ok(r.reasons.some((x) => x.includes("NEAR_MIDLINE")));
  bars = candles([...base, 7212]);
  r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.equal(r.call, "LONG");
});

test("GO ends when price reaches the next zone", () => {
  const bars = candles([...RUN_UP, ...TOP_TAP, ...PULLBACK, ...BUY_BACK, 7230, 7248, 7262, 7270]);
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING, fill: { filled: true } });
  assert.equal(r.call, "WAIT");
  assert.equal(r.go.lastEnded.reason, "REACHED_NEXT_ZONE");
});

test("GO stays on when price leaves the zone in its direction; no new entry outside; ends after 60 min with no fill", () => {
  const closes = [...RUN_UP, ...TOP_TAP, ...PULLBACK, ...BUY_BACK, 7230, 7234];
  let bars = candles(closes);
  let r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING, fill: { filled: true } });
  assert.equal(r.call, "LONG");
  assert.equal(r.entryOk, false);
  bars = candles([...closes, 7232, 7233, 7231, 7232]);
  r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING, fill: null });
  assert.equal(r.call, "WAIT");
  assert.equal(r.go.lastEnded.reason, "NO_FILL_60_MIN");
});

test("GO ends only when the other side takes AND holds the midline (one close against is not enough)", () => {
  const head = [...RUN_UP, ...TOP_TAP, ...PULLBACK, ...BUY_BACK];
  let bars = candles([...head, 7203]);
  let r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING, fill: { filled: true } });
  assert.equal(r.call, "LONG");
  bars = candles([...head, 7203, 7201]);
  r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING, fill: { filled: true } });
  assert.equal(r.go.lastEnded?.reason, "OTHER_SIDE_TOOK_AND_HELD_MIDLINE");
  assert.equal(r.call, "WAIT", "and the cage keeps a SHORT out while the up move runs");
});

test("Engine 22 count killed ends the GO", () => {
  const bars = candles([...RUN_UP, ...TOP_TAP, ...PULLBACK, ...BUY_BACK]);
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING, engine22: { countKilled: true } });
  assert.equal(r.call, "WAIT");
  assert.equal(r.go.lastEnded.reason, "ENGINE22_COUNT_KILLED");
});

// ---------- the cage ----------

test("Fresh data only: stale candles or no zone -> WAIT and nothing allowed", () => {
  const bars = candles([...RUN_UP, ...TOP_TAP, ...PULLBACK, ...BUY_BACK]);
  let r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars) + 30 * MIN, activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT");
  assert.ok(r.health.includes("STALE_10M_CANDLES"));
  assert.deepEqual(r.allowedCalls, ["WAIT"]);
  r = decideV8({ zone: null, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT");
  assert.deepEqual(r.allowedCalls, ["WAIT"]);
});

test("Only completed 10m candles count (a forming candle is ignored; 5m candles are never an input)", () => {
  const bars = candles([...RUN_UP, ...TOP_TAP, ...PULLBACK, ...BUY_BACK]);
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: bars.at(-1).startMs + 5 * MIN, activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT", "the hold candle has not closed yet");
});

test("Not at the zone -> nothing allowed", () => {
  const bars = candles([...RUN_UP, ...TOP_TAP]);
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: nowAfter(bars), activeMove: UP_RUNNING });
  assert.deepEqual(r.allowedCalls, ["WAIT"]);
});

test("Active Move reading: running / not running / unknown", () => {
  assert.equal(readActiveMove(UP_RUNNING).state, "RUNNING_UP");
  assert.equal(readActiveMove({ value: "DOWN", phase: "RUNNING" }).state, "RUNNING_DOWN");
  for (const phase of ["FADING", "STALLED_IN_RANGE", "INSIDE_RANGE"]) assert.equal(readActiveMove({ value: "UP", phase }).state, "NOT_RUNNING");
  assert.equal(readActiveMove({ value: "UP" }).state, "RUNNING_UP", "missing phase counts as running (never makes a trade easier)");
  assert.equal(readActiveMove({ value: "NONE" }).state, "NOT_RUNNING");
  assert.equal(readActiveMove({ value: "UNKNOWN", reason: "FEED_STALE" }).state, "UNKNOWN");
  assert.equal(readActiveMove(null).state, "UNKNOWN");
});

test("Unknown Active Move = no vote (owner Dec 17) until Brian decides otherwise; the setting is one switch", () => {
  const c = cage({ atZone: true, healthy: true, activeMove: { value: "UNKNOWN", reason: "FEED_STALE" } });
  assert.deepEqual(c.allowed, { LONG: true, SHORT: true });
  const strict = cage({ atZone: true, healthy: true, activeMove: { value: "UNKNOWN" } }, { ...V8_CONFIG, activeMoveStaleBlocks: true });
  assert.deepEqual(strict.allowed, { LONG: false, SHORT: false });
});

test("Running DOWN Active Move blocks a LONG (mirror)", () => {
  const c = cage({ atZone: true, healthy: true, activeMove: { value: "DOWN", phase: "RUNNING" } });
  assert.deepEqual(c.allowed, { LONG: false, SHORT: true });
});

test("nextZone picks the nearest owner zone in the trade's direction", () => {
  assert.equal(nextZone("LONG", Z_LOW, ZONES).low, 7268);
  assert.equal(nextZone("SHORT", Z_LOW, ZONES).high, 7130);
});
