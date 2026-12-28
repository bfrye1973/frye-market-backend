// Engine 22 A10 (issue #469): wave-read inputs endpoint + event cursor. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { buildEngine22ScannerShadowV1 } from "../logic/engine22/scanner/buildEngine22ScannerShadowV1.js";
import { loadOwnerAnchors } from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {
  extractWaveReadState, buildWaveReadInputsResponse, decodeCursor, parseStrictIso, EVENT_TYPES, MAX_RESPONSE_BYTES, MAX_CURSOR_CHARS, WAVE_READ_INPUTS_SCHEMA, anchorsInUse, MAX_ANCHORS_SENT,
} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import { createWaveReadInputsHandler } from "../logic/engine22/readInputs/waveReadInputsHandlerV1.js";

const BASE = 1795000200; // synthetic seconds, aligned to 30m
const SEC = 300;
const tick = x => Math.round(x * 4) / 4;
function barsFromSwings(points, barsPerLeg = 8) {
  const closes = [points[0].price], pivotAt = new Map();
  for (let k = 1; k < points.length; k++) {
    const from = points[k - 1].price, to = points[k].price;
    for (let j = 1; j <= barsPerLeg; j++) closes.push(tick(from + (to - from) * j / barsPerLeg));
    if (points[k].pivot) pivotAt.set(closes.length - 1, points[k]);
  }
  let prev = closes[0];
  return closes.map((target, i) => {
    const p = pivotAt.get(i);
    const c = p ? (p.pivot === "HIGH" ? target - 1.5 : target + 1.5) : target;
    const o = i === 0 ? c : tick(prev + (c - prev) * 0.1);
    let h = Math.max(o, c), l = Math.min(o, c);
    if (p?.pivot === "HIGH") h = p.price;
    if (p?.pivot === "LOW") l = p.price;
    prev = c;
    return { t: BASE + i * SEC, o, h, l, c };
  });
}
// Synthetic swings: W1 7005.25 -> 7340.50, A 7223.50, B 7376.50, C in progress to 7300.
const bars5m = barsFromSwings([{ price: 7080 }, { price: 7005.25, pivot: "LOW" }, { price: 7340.5, pivot: "HIGH" },
  { price: 7223.5, pivot: "LOW" }, { price: 7376.5, pivot: "HIGH" }, { price: 7300 }]);
const asOfMs = (bars5m.at(-1).t + SEC) * 1000;
const bars10m = [];
for (let i = 0; i + 1 < bars5m.length; i += 2) {
  const a = bars5m[i], b = bars5m[i + 1];
  bars10m.push({ time: a.t, open: a.o, high: Math.max(a.h, b.h), low: Math.min(a.l, b.l), close: b.c, volume: 1 });
}
bars10m.push({ time: bars10m.at(-1).time + 600, open: 7300, high: 7400, low: 7000, close: 7301 }); // forming: must be ignored

const iso = ms => new Date(ms).toISOString();
const ladderLevels = (prices, touched = {}, evidence = "ES_10M_COMPLETED_OHLC") => prices.map((price, i) => ({
  key: `r${i}`, ratio: [0.236, 0.382, 0.5][i], price, levelType: "W2_DOWN_RETRACEMENT_SUPPORT",
  status: touched[i] !== undefined ? "TOUCHED" : "WATCH", touchedAt: touched[i] ?? null,
  touchEvidenceType: touched[i] !== undefined ? (touched[i] === null ? "OWNER_CHART_OBSERVATION" : evidence) : null,
}));
const T_TOUCH = iso(asOfMs - 20 * 60000);
const defaultScanner = buildEngine22ScannerShadowV1({ bars: bars5m, evaluationTimeMs: asOfMs, degree: "submicro" });
function makeSnapshot({ touched = { 1: T_TOUCH }, scanner = defaultScanner, nowMs = asOfMs, evidence } = {}) {
  return {
    ok: true, symbol: "ES", now: iso(nowMs),
    emaPosture: { tenMinute: { bars: bars10m } },
    strategies: { "intraday_scalp@10m": { engine22WaveStrategy: { currentWavelength: {
      currentPrice: 7300, scannerShadow: scanner,
      ownerNov29LowerDegree: {
        micro: { activeWave: "W2", direction: "DOWN", w1: { low: { price: 6982.75 }, high: { price: 7340.5 } }, levels: ladderLevels([7256, 7204, 7161.5]) },
        submicro: { activeWave: "W2", direction: "DOWN", w1: { low: { price: 7005.25 }, high: { price: 7340.5 } }, levels: ladderLevels([7261.5, 7212.5, 7173], touched, evidence) },
      },
      ownerWaveRoadmap: { intermediate: { activeWave: "W1", direction: "UP", levels: ladderLevels([7131.75, 7275.75, 7392]) } },
    } }, engine26LocationCandidate: { location: { displayFuturesContractCode: "ESZ26", sourceFuturesContractCode: "ESZ26" } } } },
  };
}
const ANCHORS = {
  source: "OWNER_ANCHORS_FILE", errors: [], document: { updatedAz: "2026-11-30" },
  anchors: [
    { id: "a1", degree: "submicro", wave: "W1 low", cardRole: "submicro.w1.low", price: 7005.25, dateAz: "2026-11-25", timeAz: "07:30", basis: "UNVERIFIED", status: "OWNER_APPROVED", decisionDate: "2026-11-29" },
    { id: "a2", degree: "submicro", wave: "W2 B", price: 7376.5, dateAz: "2026-11-30", timeAz: null, basis: "UNVERIFIED", status: "CANDIDATE", priceToConfirm: true, decisionDate: "2026-11-30" },
  ],
};
const e18Feed = {
  status: "OK", asOf: iso(asOfMs), source: "SYNTHETIC",
  waveAnchorLevels: [{ anchorId: "a2", label: "Submicro W2 B high", price: 7376.5, state: "SWEPT_AND_HELD", sweepCount: 2, absorbed: true, events: [
    { time: iso(asOfMs - 25 * 60000), type: "SWEPT_AND_HELD", price: 7379.5 },
    { time: iso(asOfMs - 15 * 60000), type: "RECLAIMED", price: 7376 },
    { time: iso(asOfMs - 5 * 60000), type: "ACCEPTED_BEYOND", price: 7380 },
    { time: iso(asOfMs - 4 * 60000), type: "APPROACHING", price: 7370 },
  ] }],
  mapLines: [{ side: "BUY", price: 7348, state: "SWEPT_AND_HELD", touches: 14 }],
  profileNodes: [{ type: "POC", price: 7350 }, { type: "LVN", price: 7320 }],
};
const stateOf = (opts = {}) => extractWaveReadState({ snapshot: opts.snapshot ?? makeSnapshot(), ownerAnchors: opts.anchors === undefined ? ANCHORS : opts.anchors, engine18Feed: opts.e18 ?? null });
const read = (state, req = {}) => buildWaveReadInputsResponse(state, { nowMs: state?.asOfMs ? state.asOfMs + 60000 : Date.now(), ...req });
const build = (opts = {}, req = {}) => read(stateOf(opts), req);
const types = r => [...new Set(r.events.map(e => e.type))].sort();
const SINCE_START = iso(bars5m[0].t * 1000);

test("returns every input section for ES with safety flags, contract cross-ref and size < 100 KB", () => {
  const r = build({}, { since: iso(asOfMs - 30 * 60000) });
  assert.equal(r.schema, WAVE_READ_INPUTS_SCHEMA);
  assert.equal(r.status, "OK");
  assert.equal(r.asOf, iso(asOfMs));
  assert.equal(r.noExecution, true); assert.equal(r.noPermissionCreated, true); assert.equal(r.researchOnly, true);
  assert.equal(r.contract.basis, "FRONT_CONTRACT_UNVERIFIED");
  assert.equal(r.contract.code, null);
  assert.deepEqual([r.contract.zoneContractCrossRef.code, r.contract.zoneContractCrossRef.basis], ["ESZ26", "ENGINE26_LOCATION_CONTRACT"]);
  assert.equal(r.contract.rollWindow.inRollWindow, false);
  assert.equal(r.ownerAnchors.status, "OK");
  const b = r.ownerAnchors.anchors.find(a => a.id === "a2");
  assert.deepEqual([b.flags.basisVerified, b.flags.timeKnown, b.flags.priceToConfirm], [false, false, true]);
  assert.equal(r.ownerAnchors.anchors.find(a => a.id === "a1").flags.timeKnown, true);
  assert.equal(r.scannerShadow.status, "OK");
  const flat = r.scannerShadow.validCounts.find(c => c.pattern === "EXPANDED_FLAT");
  assert.ok(flat && flat.invalidation.price === 7005.25 && flat.targets.length > 0);
  assert.deepEqual(r.fibLevels.submicro.levels.map(l => l.status), ["WATCH", "TOUCHED", "WATCH"]);
  assert.equal(r.fibLevels.intermediate.status, "OK");
  assert.deepEqual(r.engine18, { status: "UNAVAILABLE", reason: "ENGINE18_NOT_ON_MAIN" });
  assert.ok(r.bars.tenMinute.length > 0 && r.bars.tenMinute.length <= 24);
  assert.deepEqual(Object.keys(r.bars.tenMinute[0]).sort(), ["c", "h", "l", "time", "timeAz"]);
  assert.ok(r.bars.tenMinute.every(x => x.h < 7400)); // forming bar excluded
  assert.ok(r.bars.thirtyMinute.length > 0 && r.bars.thirtyMinute.every(x => Date.parse(x.time) + 1800000 <= asOfMs));
  assert.ok(!JSON.stringify(r).includes("volume"));
  assert.ok(r.sizeBytes < MAX_RESPONSE_BYTES && Buffer.byteLength(JSON.stringify(r)) < MAX_RESPONSE_BYTES);
  assert.deepEqual(r.eventTypes, EVENT_TYPES);
  assert.ok(decodeCursor(r.cursor.nextCursor));
});

test("roll window flag is on Dec 11-18 2026 (AZ)", () => {
  const r = build({ snapshot: makeSnapshot({ nowMs: Date.parse("2026-12-12T18:00:00Z") }) });
  assert.equal(r.contract.rollWindow.inRollWindow, true);
  assert.deepEqual([r.contract.rollWindow.window.from, r.contract.rollWindow.window.to], ["2026-12-11", "2026-12-18"]);
});

test("events are empty when nothing changed (second read with the returned cursor)", () => {
  const st = stateOf({ e18: e18Feed });
  const first = read(st, { since: SINCE_START });
  assert.ok(first.events.length > 0);
  const second = read(st, { cursor: first.cursor.nextCursor });
  assert.deepEqual(second.events, []);
  assert.equal(second.cursor.changed, false);
  assert.equal(second.cursor.mode, "CURSOR");
  assert.equal(second.cursor.nextSince, iso(asOfMs));
  // A first read whose since is the snapshot asOf also has no events.
  assert.deepEqual(read(st, { since: iso(asOfMs) }).events, []);
});

// A11: a synthetic owner-count transition (timed) and a confirmed rule (timeless) in the snapshot.
function withTransitions() {
  const snap = makeSnapshot();
  const t = { id: "synthetic-rule@" + iso(asOfMs - 20 * 60000), ruleId: "synthetic-rule", degrees: ["submicro"], transitionState: "PROPOSED_PENDING_OWNER",
    invalidation: { rule: "10m close above 7380.00", closePrice: 7381, barStartUtc: iso(asOfMs - 20 * 60000), observedAtUtc: iso(asOfMs - 10 * 60000) },
    alternate: { label: "synthetic alternate", w2Low: { price: 7223.5 } } };
  snap.strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength.ownerTransitions = { transitions: [t],
    degrees: { micro: { transitionState: "CONFIRMED", transitionId: "older-rule@2026-11-01T16:00:00.000Z", ruleId: "older-rule" }, submicro: { transitionState: "PROPOSED_PENDING_OWNER", transitionId: t.id } } };
  return snap;
}

test("events cover every type, each with id, time and type; delivered exactly once", () => {
  const st = stateOf({ e18: e18Feed, snapshot: withTransitions() });
  const r = read(st, { since: SINCE_START });
  // Timed types on a first read (owner anchors and confirmed transitions are the baseline on a first read).
  // AMD_* (Strategies S1) are covered by strategiesAmdCycleS1.test.js; this synthetic tape has no AMD cycle.
  assert.deepEqual(types(r), EVENT_TYPES.filter(t => !["OWNER_ANCHOR_CHANGED", "TRANSITION_CONFIRMED"].includes(t) && !t.startsWith("AMD_")).sort());
  assert.ok(st._candidates.some(e => e.type === "TRANSITION_CONFIRMED" && e.ms === null));
  for (const e of r.events) {
    assert.ok(EVENT_TYPES.includes(e.type) && typeof e.id === "string" && typeof e.timeAz === "string");
    const ms = Date.parse(e.time);
    assert.ok(ms > Date.parse(SINCE_START) && ms <= asOfMs, e.type);
  }
  const times = r.events.map(e => Date.parse(e.time));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.equal(new Set(r.events.map(e => e.id)).size, r.events.length);
  assert.deepEqual(r.events.filter(e => e.type === "NEW_CONFIRMED_PIVOT").map(e => e.pivot.price), [7005.25, 7340.5, 7223.5, 7376.5]);
  const inv = r.events.find(e => e.type === "SCANNER_COUNT_INVALIDATED" && e.invalidationPrice === 7340.5);
  assert.ok(inv && inv.side === "BELOW" && inv.timeBasis === "SCANNER_BREACH_BAR_CLOSE");
  const fibEv = r.events.find(e => e.type === "FIB_LEVEL_TOUCHED");
  assert.equal(fibEv.time, iso(Date.parse(T_TOUCH) + 600000)); // observable at the bar close
  assert.equal(fibEv.barStart, T_TOUCH);
  assert.equal(fibEv.source, "CLOSED_BAR");
  assert.equal(r.events.filter(e => e.type.startsWith("ENGINE18_")).length, 3); // APPROACHING is not an event
  // Owner anchor change: a later snapshot with an edited anchor, read with the cursor.
  const changed = { ...ANCHORS, anchors: [ANCHORS.anchors[0], { ...ANCHORS.anchors[1], price: 7379.5, status: "OWNER_APPROVED" }] };
  const r2 = read(stateOf({ e18: e18Feed, anchors: changed }), { cursor: r.cursor.nextCursor });
  assert.deepEqual(types(r2), ["OWNER_ANCHOR_CHANGED"]);
  assert.equal(r2.events[0].anchorId, "a2");
  assert.equal(r2.events[0].timeIsFirstSeen, true);
  const r3 = read(stateOf({ e18: e18Feed, anchors: changed }), { cursor: r2.cursor.nextCursor });
  assert.deepEqual(r3.events, []); // emitted once
});

test("first read without a cursor is a baseline for owner anchors (no repeats all day)", () => {
  const st = stateOf();
  for (let i = 0; i < 3; i++) assert.equal(read(st, { since: iso(asOfMs - 60000) }).events.filter(e => e.type === "OWNER_ANCHOR_CHANGED").length, 0);
});

test("B1 reviewer case: 17:05 read, 17:00-17:10 bar touches, 17:12 snapshot -> touch delivered once", () => {
  const t = h => Date.parse(`2026-11-30T${h}:00Z`);
  const a = read(stateOf({ snapshot: makeSnapshot({ nowMs: t("17:05"), touched: {} }) }), { since: iso(t("16:35")) });
  assert.equal(a.events.filter(e => e.type === "FIB_LEVEL_TOUCHED").length, 0);
  assert.equal(a.cursor.nextSince, iso(t("17:05")));
  const snapB = makeSnapshot({ nowMs: t("17:12"), touched: { 0: iso(t("17:00")) } });
  // Time cursor: the touch is dated at the bar close (17:10) > 17:05, so it is not skipped.
  const bySince = read(stateOf({ snapshot: snapB }), { since: a.cursor.nextSince });
  assert.deepEqual(bySince.events.filter(e => e.type === "FIB_LEVEL_TOUCHED").map(e => e.time), [iso(t("17:10"))]);
  // Id cursor: delivered once, then never again.
  const b = read(stateOf({ snapshot: snapB }), { cursor: a.cursor.nextCursor });
  assert.deepEqual(b.events.map(e => [e.type, e.key]), [["FIB_LEVEL_TOUCHED", "r0"]]);
  const c = read(stateOf({ snapshot: makeSnapshot({ nowMs: t("17:42"), touched: { 0: iso(t("17:00")) } }) }), { cursor: b.cursor.nextCursor });
  assert.deepEqual(c.events, []);
});

test("late-observed event (feed lag): the id cursor still delivers it", () => {
  const t = h => Date.parse(`2026-11-30T${h}:00Z`);
  const a = read(stateOf({ snapshot: makeSnapshot({ nowMs: t("17:22"), touched: {} }) }), { since: iso(t("17:00")) });
  // The 17:00 bar touch (observable 17:10) first shows up in the 17:32 snapshot.
  const snapLate = makeSnapshot({ nowMs: t("17:32"), touched: { 2: iso(t("17:00")) } });
  assert.equal(read(stateOf({ snapshot: snapLate }), { since: a.cursor.nextSince }).events.filter(e => e.type === "FIB_LEVEL_TOUCHED").length, 0); // time cursor misses it
  const b = read(stateOf({ snapshot: snapLate }), { cursor: a.cursor.nextCursor });
  assert.deepEqual(b.events.map(e => [e.type, e.key, e.time]), [["FIB_LEVEL_TOUCHED", "r2", iso(t("17:10"))]]);
});

test("intrabar touches are labeled LIVE_PRICE and dated at the snapshot price time", () => {
  const r = build({ snapshot: makeSnapshot({ touched: { 1: T_TOUCH }, evidence: "ES_CURRENT_PRICE" }) }, { since: SINCE_START });
  const e = r.events.find(x => x.type === "FIB_LEVEL_TOUCHED");
  assert.deepEqual([e.source, e.time], ["LIVE_PRICE", T_TOUCH]);
});

test("S1: capped events never advance past undelivered ones; the rest follow exactly once", () => {
  const st = stateOf({ e18: e18Feed });
  const all = read(st, { since: SINCE_START }).events.map(e => e.id);
  const got = [];
  let r = read(st, { since: SINCE_START, limit: 3 });
  assert.equal(r.cursor.moreAvailable, true);
  assert.equal(r.cursor.nextSince, r.events.at(-1).time);
  got.push(...r.events.map(e => e.id));
  for (let i = 0; i < 20 && r.cursor.moreAvailable; i++) {
    r = read(st, { cursor: r.cursor.nextCursor, limit: 3 });
    got.push(...r.events.map(e => e.id));
  }
  assert.equal(r.cursor.moreAvailable, false);
  assert.deepEqual(got, all);
});

test("S2: trimming works on a copy; the cached state keeps full data", () => {
  const snap = makeSnapshot();
  const cw = snap.strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength;
  const one = cw.scannerShadow.validCounts[0];
  cw.scannerShadow = { ...cw.scannerShadow, validCounts: Array.from({ length: 400 }, (_, i) => ({ ...one, id: `${one.id}#${i}`, targets: Array.from({ length: 8 }, () => ({ ratio: 1, price: 7000, basis: "x".repeat(40) })) })) };
  const st = stateOf({ snapshot: snap });
  const r1 = read(st), r2 = read(st);
  for (const r of [r1, r2]) {
    assert.equal(r.status, "OK");
    assert.ok(Array.isArray(r.trimmed) && r.trimmed.length > 0);
    assert.ok(Buffer.byteLength(JSON.stringify(r)) < MAX_RESPONSE_BYTES);
  }
  assert.equal(st.scannerShadow.validCounts.length, 400);
  assert.equal(st.scannerShadow.validCounts[0].targets.length, 8);
  // A normal-size state read afterwards returns full data with no trim flag.
  const normal = build();
  assert.equal(normal.trimmed, undefined);
  assert.equal(normal.bars.tenMinute.length, Math.min(24, normal.bars.tenMinute.length));
  assert.equal(normal.scannerShadow.validCounts.length, normal.scannerShadow.validCountTotal);
});

// S3: last pivot HIGH on a 5m bar at the start of a 10m bucket; the very next 5m bar breaks the 1-2-3 count.
function s3Bars() {
  let bars = barsFromSwings([{ price: 7080 }, { price: 7005.25, pivot: "LOW" }, { price: 7340.5, pivot: "HIGH" },
    { price: 7223.5, pivot: "LOW" }, { price: 7376.5, pivot: "HIGH" }]);
  if (bars.length % 2 === 0) bars = [{ ...bars[0], t: bars[0].t - SEC }, ...bars]; // pivot bar start on a 10m boundary
  const pivotIdx = bars.length - 1;
  let t = bars.at(-1).t, low = 7330;
  bars.push({ t: t += SEC, o: 7370, h: 7372, l: 7330, c: 7336 }); // breaks below the W1 end 7340.50
  for (let i = 0; i < 6; i++) { low -= 0.5; bars.push({ t: t += SEC, o: low + 6, h: low + 8, l: low, c: low + 4 }); }
  return { bars, pivotT: bars[pivotIdx].t };
}
test("S3: the 5m bar right after the pivot breaks the count -> event at that 5m bar's close", () => {
  const { bars, pivotT } = s3Bars();
  assert.equal((pivotT * 1000) % 600000, 0);
  const now = (bars.at(-1).t + SEC) * 1000;
  const scanner = buildEngine22ScannerShadowV1({ bars, evaluationTimeMs: now, degree: "submicro" });
  assert.equal(scanner.pivots.at(-1).price, 7376.5);
  const tenM = [];
  for (let i = 0; i + 1 < bars.length; i += 2) tenM.push({ time: bars[i].t, high: Math.max(bars[i].h, bars[i + 1].h), low: Math.min(bars[i].l, bars[i + 1].l), close: bars[i + 1].c });
  const mk = sc => { const s = makeSnapshot({ nowMs: now, scanner: sc, touched: {} }); s.emaPosture.tenMinute.bars = tenM; return s; };
  const r = build({ snapshot: mk(scanner) }, { since: iso(pivotT * 1000) });
  const ev = r.events.find(e => e.type === "SCANNER_COUNT_INVALIDATED" && e.invalidationPrice === 7340.5);
  assert.ok(ev, "event present");
  assert.equal(ev.time, iso((pivotT + 2 * SEC) * 1000)); // breach bar (pivot + 5m) closes at pivot + 10m
  assert.equal(ev.timeBasis, "SCANNER_BREACH_BAR_CLOSE");
  // Older snapshot without the scanner stamp: 10m fallback includes the bucket that holds the pivot bar.
  const unstamped = structuredClone(scanner);
  for (const c of unstamped.rejectedCounts) if (c.rulesBroken?.[0]) { delete c.rulesBroken[0].breachObservedAtT; delete c.rulesBroken[0].breachBarT; delete c.rulesBroken[0].breachObservedAtAz; }
  const f = build({ snapshot: mk(unstamped) }, { since: iso(pivotT * 1000) }).events.find(e => e.type === "SCANNER_COUNT_INVALIDATED" && e.invalidationPrice === 7340.5);
  assert.ok(f, "fallback event present");
  assert.equal(f.timeBasis, "FIRST_CLOSED_10M_BAR_THROUGH_PRICE");
  assert.equal(f.time, iso(pivotT * 1000 + 600000));
});

test("since must be strict ISO-8601 with Z/offset; '0' and local dates are rejected", () => {
  for (const bad of ["0", "12/1/2026", "2026-11-30", "2026-11-30T10:00:00"]) {
    const r = build({}, { since: bad });
    assert.equal(r.status, "OK");
    assert.deepEqual(r.cursor.notes, ["INVALID_SINCE_DEFAULTED_TO_ASOF_MINUS_30M"]);
    assert.equal(r.cursor.since, iso(asOfMs - 30 * 60000));
  }
  assert.equal(build({}, {}).cursor.notes[0], "SINCE_DEFAULTED_TO_ASOF_MINUS_30M");
  assert.equal(build({}, { since: "2026-11-30T10:00:00+02:00" }).cursor.notes, undefined);
  assert.equal(build({}, { cursor: "!!bad!!" }).cursor.notes[0], "INVALID_CURSOR_TREATED_AS_FIRST_READ");
});

test("never throws: every UNAVAILABLE response carries an unchanged cursor", () => {
  const cases = [
    [null, "SNAPSHOT_NOT_READY"], [{ ok: false, error: "SNAPSHOT_NOT_READY" }, "SNAPSHOT_NOT_READY"],
    [{ ok: true }, "SNAPSHOT_TIME_MISSING"], [{ now: iso(asOfMs), strategies: { x: 5 } }, "CURRENT_WAVELENGTH_NOT_IN_SNAPSHOT"],
  ];
  for (const [snapshot, reason] of cases) {
    const r = buildWaveReadInputsResponse(extractWaveReadState({ snapshot, ownerAnchors: ANCHORS }), { since: "2026-11-30T00:00:00Z", cursor: "AQAAAAA" });
    assert.equal(r.status, "UNAVAILABLE"); assert.equal(r.reason, reason);
    assert.deepEqual(r.events, []); assert.equal(r.noExecution, true);
    assert.deepEqual([r.cursor.nextSince, r.cursor.nextCursor, r.cursor.advanced], ["2026-11-30T00:00:00Z", "AQAAAAA", false]);
  }
  assert.equal(extractWaveReadState({ snapshot: makeSnapshot(), symbol: "SPY" }).reason, "SYMBOL_NOT_SUPPORTED");
  const weird = makeSnapshot();
  weird.strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength = { scannerShadow: { pivots: "x", validCounts: [null, 3] }, ownerNov29LowerDegree: { micro: { levels: [null] } } };
  weird.emaPosture = { tenMinute: { bars: [null, { time: "bad" }] } };
  const r = build({ snapshot: weird, anchors: null, e18: { status: "OK", waveAnchorLevels: [null, { events: [null] }] } });
  assert.equal(r.status, "OK");
  assert.equal(r.ownerAnchors.status, "UNAVAILABLE");
  assert.equal(r.bars.status, "UNAVAILABLE");
  assert.equal(r.fibLevels.submicro.status, "UNAVAILABLE");
  const u = buildWaveReadInputsResponse(undefined);
  assert.equal(u.status, "UNAVAILABLE");
  assert.equal(u.cursor.advanced, false);
});

test("does not mutate the snapshot", () => {
  const snap = makeSnapshot();
  const before = JSON.stringify(snap);
  build({ snapshot: snap, e18: e18Feed }, { since: iso(0) });
  assert.equal(JSON.stringify(snap), before);
});

test("handler: cached by mtime, size cap, last good state on a partial write, never throws, p95 < 300 ms", async () => {
  let reads = 0, mtimeMs = 1, text = JSON.stringify(makeSnapshot()), size = text.length;
  const h = createWaveReadInputsHandler({
    snapshotFile: "/synthetic/strategy-snapshot-es.json", maxSnapshotBytes: 10 * 1024 * 1024,
    statFile: async () => ({ mtimeMs, size }), readFile: async () => { reads++; return text; },
    getAnchors: () => ANCHORS, now: () => asOfMs,
  });
  const times = [];
  for (let i = 0; i < 200; i++) {
    const t0 = process.hrtime.bigint();
    const { status, body } = await h.handle({ symbol: "ES", since: iso(asOfMs - 1800000) });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    assert.equal(status, 200); assert.equal(body.status, "OK", body.reason);
  }
  assert.equal(reads, 1);
  times.sort((a, b) => a - b);
  assert.ok(times[Math.floor(times.length * 0.95)] < 300);
  // Partial write: unreadable JSON -> last good state, flagged stale; next good write is picked up.
  mtimeMs = 2; text = "{\"ok\":tr";
  const stale = (await h.handle({})).body;
  assert.deepEqual([stale.status, stale.stale, stale.staleReason], ["OK", true, "SNAPSHOT_READ_FAILED_SERVING_LAST_GOOD"]);
  text = JSON.stringify(makeSnapshot()); mtimeMs = 3;
  const fresh = (await h.handle({})).body;
  assert.equal(fresh.stale, undefined);
  // Size cap.
  size = 11 * 1024 * 1024; mtimeMs = 4;
  const big = (await h.handle({ since: "2026-11-30T00:00:00Z" })).body;
  assert.deepEqual([big.status, big.reason, big.cursor.nextSince], ["UNAVAILABLE", "SNAPSHOT_TOO_LARGE", "2026-11-30T00:00:00Z"]);
  size = text.length;
  const spy = (await h.handle({ symbol: "spy", cursor: "AQAAAAA" })).body;
  assert.deepEqual([spy.reason, spy.cursor.nextCursor], ["SYMBOL_NOT_SUPPORTED", "AQAAAAA"]);
  const broken = createWaveReadInputsHandler({ statFile: async () => { throw new Error("ENOENT"); }, getAnchors: () => { throw new Error("x"); } });
  assert.equal((await broken.handle({})).body.reason, "SNAPSHOT_NOT_READY");
  const badJson = createWaveReadInputsHandler({ statFile: async () => ({ mtimeMs: 1, size: 1 }), readFile: async () => "{", getAnchors: () => { throw new Error("x"); }, getEngine18: () => { throw new Error("y"); } });
  assert.equal((await badJson.handle({})).body.reason, "SNAPSHOT_INVALID_JSON_OR_UNREADABLE");
  assert.equal((await h.handle(null)).body.status, "OK");
  assert.equal((await h.handle({ since: ["a"], cursor: { $gt: 1 } })).body.status, "OK");
});

test("real owner-anchors.json loads read-only and the route is mounted", () => {
  const anchors = loadOwnerAnchors();
  const r = build({ anchors });
  assert.equal(r.ownerAnchors.status, "OK");
  assert.ok(r.ownerAnchors.anchors.length > 0 && /^[0-9a-f]{16}$/.test(r.ownerAnchors.digest));
  const server = fs.readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.match(server, /app\.use\("\/api\/engine22\/wave-read-inputs",engine22WaveReadInputsRouter\)/);
});

test("S4: a section missing for one snapshot does not cause re-delivery on recovery", () => {
  const T = asOfMs;
  const first = read(stateOf({ snapshot: makeSnapshot({ nowMs: T }) }), { since: SINCE_START });
  const pivots = first.events.filter(e => e.type === "NEW_CONFIRMED_PIVOT");
  assert.ok(pivots.length >= 3);
  assert.ok(first.events.some(e => e.type === "FIB_LEVEL_TOUCHED"));
  // Next snapshot: scanner UNAVAILABLE (no 5m bars) and the Fib ladder missing.
  const gap = makeSnapshot({ nowMs: T + 5 * 60000, scanner: null });
  delete gap.strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength.ownerNov29LowerDegree;
  const mid = read(stateOf({ snapshot: gap }), { cursor: first.cursor.nextCursor });
  assert.deepEqual(mid.events, []);
  assert.equal(mid.scannerShadow.status, "UNAVAILABLE");
  // Recovery: same pivots and touch are back -> 0 duplicates.
  const back = read(stateOf({ snapshot: makeSnapshot({ nowMs: T + 10 * 60000 }) }), { cursor: mid.cursor.nextCursor });
  assert.deepEqual(back.events, []);
  // Anchors (untimed) missing for one snapshot are carried too.
  const noAnchors = read(stateOf({ snapshot: makeSnapshot({ nowMs: T + 15 * 60000 }), anchors: null }), { cursor: back.cursor.nextCursor });
  const anchorsBack = read(stateOf({ snapshot: makeSnapshot({ nowMs: T + 20 * 60000 }) }), { cursor: noAnchors.cursor.nextCursor });
  assert.deepEqual(anchorsBack.events, []);
  // Carried ids expire after 48 h of absence.
  const d = decodeCursor(mid.cursor.nextCursor);
  assert.ok([...d.seen.values()].some(v => v === 5)); // absent 5 minutes
});

const fakeCandidates = (n, fromMs, extra = {}) => Array.from({ length: n }, (_, i) => {
  const id = `SYN:${i}`;
  return { id, ms: fromMs + i * 1000, type: "NEW_CONFIRMED_PIVOT", hash: createHash("sha256").update(id).digest().subarray(0, 4), ...extra };
});
test("M7: the cursor token is capped at build time; dropped ids are covered by a floor (no duplicates)", () => {
  const base = stateOf();
  const st = { ...base, _candidates: fakeCandidates(900, asOfMs - 3600000) };
  let r1 = read(st, { since: SINCE_START, limit: 1000 });
  const got = r1.events.map(e => e.id);
  for (let i = 0; i < 20 && r1.cursor.moreAvailable; i++) { r1 = read(st, { cursor: r1.cursor.nextCursor, limit: 1000 }); got.push(...r1.events.map(e => e.id)); }
  assert.equal(got.length, 900);
  assert.equal(new Set(got).size, 900);
  assert.ok(r1.cursor.nextCursor.length <= MAX_CURSOR_CHARS);
  assert.ok(r1.cursor.droppedIds > 0 && r1.cursor.floor);
  const r2 = read(st, { cursor: r1.cursor.nextCursor, limit: 1000 });
  assert.deepEqual(r2.cursor.notes, undefined); // still a valid cursor (no fallback to SINCE)
  assert.equal(r2.cursor.mode, "CURSOR");
  assert.deepEqual(r2.events, []);
  // A genuinely new event after the floor is still delivered.
  const st3 = { ...base, _candidates: [...st._candidates, ...fakeCandidates(1, asOfMs - 1000).map(e => ({ ...e, id: "NEW", hash: createHash("sha256").update("NEW").digest().subarray(0, 4) }))] };
  assert.deepEqual(read(st3, { cursor: r2.cursor.nextCursor }).events.map(e => e.id), ["NEW"]);
});

test("M8: 200 events too large for one response fall back to smaller pages, all delivered once", () => {
  const base = stateOf();
  const st = { ...base, _candidates: fakeCandidates(200, asOfMs - 3600000, { note: "x".repeat(1200) }) };
  let r = read(st, { since: SINCE_START });
  assert.equal(r.status, "OK");
  assert.ok(r.cursor.pageLimit < 200 && r.cursor.moreAvailable);
  assert.ok(Buffer.byteLength(JSON.stringify(r)) < MAX_RESPONSE_BYTES);
  const got = r.events.map(e => e.id);
  for (let i = 0; i < 20 && r.cursor.moreAvailable; i++) { r = read(st, { cursor: r.cursor.nextCursor }); assert.equal(r.status, "OK"); got.push(...r.events.map(e => e.id)); }
  assert.equal(got.length, 200);
  assert.equal(new Set(got).size, 200);
});

test("M9: impossible dates and times in since are rejected (round trip)", () => {
  for (const bad of ["2026-02-31T00:00:00Z", "2026-11-31T10:00:00Z", "2026-11-30T24:00:00Z", "2026-11-30T10:60:00Z", "2026-11-30T10:00:00+15:00"]) {
    assert.ok(Number.isNaN(parseStrictIso(bad)), bad);
    assert.deepEqual(build({}, { since: bad }).cursor.notes, ["INVALID_SINCE_DEFAULTED_TO_ASOF_MINUS_30M"]);
  }
  assert.equal(parseStrictIso("2028-02-29T10:00:00Z"), Date.parse("2028-02-29T10:00:00Z"));
  assert.equal(parseStrictIso("2026-11-30T10:00:00.5-07:00"), Date.parse("2026-11-30T17:00:00.5Z"));
});

// ---------- 12/28: the anchor history grew until the whole read was refused (RESPONSE_TOO_LARGE) ----------
const history = n => ({ ...ANCHORS, anchors: Array.from({ length: n }, (_, i) => ({ id: `old-card-anchor-with-a-long-id-${i}`, degree: i % 50 === 0 ? "minor" : i % 2 ? "submicro" : "micro",
  wave: `Submicro W${i % 5 + 1} end = the start of the next wave (owner chart, 10m bar low) number ${i}`, cardRole: `submicro.r${i}.w2.low`, price: 7000 + i / 4, dateAz: "2026-12-01", timeAz: "07:30",
  basis: "OWNER_CHART_10M_WICK", status: i % 2 === 0 ? "SUPERSEDED" : "OWNER_APPROVED", decisionDate: "2026-12-01", sourceId: `OWNER_20261201_SOME_LONG_SOURCE_NAME_${i}` })) });
test("a long anchor history never gets the read refused, and nothing else is cut for it", () => {
  for (const n of [138, 300, 1500]) {
    const r = build({ anchors: history(n) });
    assert.equal(r.status, "OK", `${n}: ${r.reason}`);
    assert.equal(r.trimmed, undefined, `${n}: ${r.trimmed}`);
    assert.ok(Buffer.byteLength(JSON.stringify(r)) < MAX_RESPONSE_BYTES);
    assert.equal(r.ownerAnchors.anchors.length, Math.min(MAX_ANCHORS_SENT, n / 2));
    assert.equal(r.ownerAnchors.anchorsLeftOut.retired, n / 2);
  }
});
test("anchors in use: retired ones out, every bigger-degree one and the newest small ones in, file order kept; the AI reader's list is the same as before", () => {
  const all = Array.from({ length: 200 }, (_, i) => ({ id: `x${i}`, degree: i < 3 ? ["primary", "intermediate", "minor"][i] : "micro", status: i % 3 === 2 && i > 3 ? "SUPERSEDED" : i % 7 ? "OWNER_APPROVED" : "CANDIDATE", flags: { superseded: i % 3 === 2 && i > 3 } }));
  const out = anchorsInUse({ status: "OK", digest: "d", anchors: all }), forAi = list => list.filter(a => !a.flags.superseded).slice(-25).map(a => a.id);
  assert.deepEqual(out.anchors.slice(0, 3).map(a => a.id), ["x0", "x1", "x2"]);
  assert.equal(out.anchors.length, 3 + MAX_ANCHORS_SENT);
  assert.ok(out.anchors.every(a => a.status !== "SUPERSEDED"));
  assert.deepEqual(forAi(out.anchors), forAi(all));
  assert.equal(all.length, 200, "the cached state is not changed");
  const short = { status: "OK", anchors: all.slice(0, 5) };
  assert.equal(anchorsInUse(short), short, "nothing to leave out: the same section");
  assert.equal(anchorsInUse(undefined), undefined);
});
test("a retired anchor is still reported once as changed, and the digest still covers the full list", () => {
  const before = build(), after = { ...ANCHORS, anchors: [ANCHORS.anchors[0], { ...ANCHORS.anchors[1], status: "SUPERSEDED" }] };
  const r = build({ anchors: after }, { cursor: before.cursor.nextCursor });
  assert.deepEqual(r.events.filter(e => e.type === "OWNER_ANCHOR_CHANGED").map(e => [e.anchorId, e.status]), [["a2", "SUPERSEDED"]]);
  assert.deepEqual(r.ownerAnchors.anchors.map(a => a.id), ["a1"]);
  assert.notEqual(r.ownerAnchors.digest, before.ownerAnchors.digest);
});
