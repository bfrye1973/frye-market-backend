// Engine 22 A10 (issue #469): wave-read inputs endpoint + event cursor. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildEngine22ScannerShadowV1 } from "../logic/engine22/scanner/buildEngine22ScannerShadowV1.js";
import { loadOwnerAnchors } from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {
  extractWaveReadState, buildWaveReadInputsResponse, anchorsDigest, EVENT_TYPES, MAX_RESPONSE_BYTES, WAVE_READ_INPUTS_SCHEMA,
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
const ladderLevels = (prices, touched = {}) => prices.map((price, i) => ({
  key: `r${i}`, ratio: [0.236, 0.382, 0.5][i], price, levelType: "W2_DOWN_RETRACEMENT_SUPPORT",
  status: touched[i] ? "TOUCHED" : "WATCH", touchedAt: touched[i] ?? null, touchEvidenceType: touched[i] ? "ES_10M_COMPLETED_OHLC" : null,
}));
const T_TOUCH = iso(asOfMs - 20 * 60000);
function makeSnapshot({ touched = { 1: T_TOUCH }, scanner = buildEngine22ScannerShadowV1({ bars: bars5m, evaluationTimeMs: asOfMs, degree: "submicro" }) } = {}) {
  return {
    ok: true, symbol: "ES", now: iso(asOfMs),
    emaPosture: { tenMinute: { bars: bars10m } },
    strategies: { "intraday_scalp@10m": { engine22WaveStrategy: { currentWavelength: {
      currentPrice: 7300, scannerShadow: scanner,
      ownerNov29LowerDegree: {
        micro: { activeWave: "W2", direction: "DOWN", w1: { low: { price: 6982.75 }, high: { price: 7340.5 } }, levels: ladderLevels([7256, 7204, 7161.5]) },
        submicro: { activeWave: "W2", direction: "DOWN", w1: { low: { price: 7005.25 }, high: { price: 7340.5 } }, levels: ladderLevels([7261.5, 7212.5, 7173], touched) },
      },
      ownerWaveRoadmap: { intermediate: { activeWave: "W1", direction: "UP", levels: ladderLevels([7131.75, 7275.75, 7392]) } },
    } } } },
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
const build = (opts = {}, req = {}) => buildWaveReadInputsResponse(
  extractWaveReadState({ snapshot: opts.snapshot ?? makeSnapshot(), ownerAnchors: opts.anchors === undefined ? ANCHORS : opts.anchors, engine18Feed: opts.e18 ?? null }),
  { nowMs: asOfMs + 60000, ...req });
const types = r => [...new Set(r.events.map(e => e.type))].sort();

test("returns every input section for ES with safety flags and size < 100 KB", () => {
  const r = build({}, { since: iso(asOfMs - 30 * 60000) });
  assert.equal(r.schema, WAVE_READ_INPUTS_SCHEMA);
  assert.equal(r.status, "OK");
  assert.equal(r.asOf, iso(asOfMs));
  assert.equal(r.noExecution, true); assert.equal(r.noPermissionCreated, true); assert.equal(r.researchOnly, true);
  assert.equal(r.contract.root, "ES");
  assert.equal(r.ownerAnchors.status, "OK");
  const b = r.ownerAnchors.anchors.find(a => a.id === "a2");
  assert.deepEqual([b.flags.basisVerified, b.flags.timeKnown, b.flags.priceToConfirm], [false, false, true]);
  assert.equal(r.ownerAnchors.anchors.find(a => a.id === "a1").flags.timeKnown, true);
  assert.equal(r.scannerShadow.status, "OK");
  assert.ok(r.scannerShadow.validCountTotal >= 1);
  const flat = r.scannerShadow.validCounts.find(c => c.pattern === "EXPANDED_FLAT");
  assert.ok(flat && flat.invalidation.price === 7005.25 && flat.targets.length > 0);
  assert.deepEqual(r.fibLevels.submicro.levels.map(l => l.status), ["WATCH", "TOUCHED", "WATCH"]);
  assert.equal(r.fibLevels.intermediate.status, "OK");
  assert.deepEqual(r.engine18, { status: "UNAVAILABLE", reason: "ENGINE18_NOT_ON_MAIN" });
  // Bars: H/L/C only, closed only (forming 10m bar with high 7400 is excluded).
  assert.ok(r.bars.tenMinute.length > 0 && r.bars.tenMinute.length <= 24);
  assert.deepEqual(Object.keys(r.bars.tenMinute[0]).sort(), ["c", "h", "l", "time", "timeAz"]);
  assert.ok(r.bars.tenMinute.every(x => x.h < 7400));
  assert.ok(r.bars.thirtyMinute.length > 0 && r.bars.thirtyMinute.every(x => Date.parse(x.time) + 1800000 <= asOfMs));
  assert.ok(!JSON.stringify(r).includes("volume"));
  assert.ok(r.sizeBytes < MAX_RESPONSE_BYTES && Buffer.byteLength(JSON.stringify(r)) < MAX_RESPONSE_BYTES);
  assert.deepEqual(r.eventTypes, EVENT_TYPES);
});

test("events are empty when nothing changed (since = asOf, anchors digest unchanged)", () => {
  const digest = anchorsDigest(ANCHORS.anchors);
  const r = build({ e18: e18Feed }, { since: iso(asOfMs), anchorsDigest: digest });
  assert.deepEqual(r.events, []);
  assert.equal(r.cursor.changed, false);
  assert.equal(r.cursor.nextSince, iso(asOfMs));
  assert.equal(r.cursor.ownerAnchorsDigest, digest);
});

test("events cover every type, each with a time and type, sorted, inside (since, asOf]", () => {
  const since = iso((bars5m[0].t) * 1000);
  const r = build({ e18: e18Feed }, { since, anchorsDigest: "0000000000000000" });
  assert.deepEqual(types(r), [...EVENT_TYPES].sort());
  for (const e of r.events) {
    assert.ok(EVENT_TYPES.includes(e.type));
    const ms = Date.parse(e.time);
    assert.ok(ms > Date.parse(since) && ms <= asOfMs, e.type);
    assert.ok(typeof e.timeAz === "string");
  }
  const times = r.events.map(e => Date.parse(e.time));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  // Pivot events: the four confirmed wick pivots.
  assert.deepEqual(r.events.filter(e => e.type === "NEW_CONFIRMED_PIVOT").map(e => e.pivot.price), [7005.25, 7340.5, 7223.5, 7376.5]);
  // Invalidated scanner count: the 1-2-3 impulse broke W4 below the W1 end (7340.50).
  const inv = r.events.find(e => e.type === "SCANNER_COUNT_INVALIDATED" && e.invalidationPrice === 7340.5);
  assert.ok(inv && inv.side === "BELOW");
  const breakBar = bars10m.find(b => b.time * 1000 > Date.parse(r.scannerShadow.pivots.at(-1).time) && b.low < 7340.5);
  assert.equal(inv.time, iso(breakBar.time * 1000 + 600000));
  assert.deepEqual(r.events.find(e => e.type === "FIB_LEVEL_TOUCHED"), { time: T_TOUCH, timeAz: r.events.find(e => e.type === "FIB_LEVEL_TOUCHED").timeAz, type: "FIB_LEVEL_TOUCHED", degree: "submicro", key: "r1", price: 7212.5, touchEvidenceType: "ES_10M_COMPLETED_OHLC" });
  assert.equal(r.events.filter(e => e.type.startsWith("ENGINE18_")).length, 3); // APPROACHING is not an event
  assert.equal(r.events.find(e => e.type === "OWNER_ANCHOR_CHANGED").timeBasis, "DIGEST_CHANGED_SINCE_LAST_READ");
  assert.equal(r.engine18.status, "OK");
  assert.equal(r.engine18.mapLines[0].touches, 14);
});

test("each event type appears alone when only that thing changed", () => {
  const digest = anchorsDigest(ANCHORS.anchors);
  // Fib touch only: since just before the touch, after every pivot/invalidation.
  let r = build({ snapshot: makeSnapshot({ scanner: null }) }, { since: iso(Date.parse(T_TOUCH) - 1), anchorsDigest: digest });
  assert.deepEqual(types(r), ["FIB_LEVEL_TOUCHED"]);
  // Engine 18 accept-beyond only.
  r = build({ e18: e18Feed, snapshot: makeSnapshot({ touched: {} }) }, { since: iso(asOfMs - 6 * 60000), anchorsDigest: digest });
  assert.deepEqual(types(r), ["ENGINE18_ACCEPT_BEYOND"]);
  // Owner anchor change only.
  r = build({ snapshot: makeSnapshot({ touched: {} }) }, { since: iso(asOfMs - 60000), anchorsDigest: "ffffffffffffffff" });
  assert.deepEqual(types(r), ["OWNER_ANCHOR_CHANGED"]);
  // Last pivot only: window around its confirmation time.
  const s = build({}, {}).scannerShadow;
  const last = Date.parse(s.pivots.at(-1).confirmedAt);
  r = build({ snapshot: makeSnapshot({ touched: {} }) }, { since: iso(last - 1), anchorsDigest: digest });
  assert.ok(types(r).includes("NEW_CONFIRMED_PIVOT"));
  assert.equal(r.events.filter(e => e.type === "NEW_CONFIRMED_PIVOT").length, 1);
});

test("owner anchor change without a digest falls back to AZ dates (DATE_ONLY_AZ)", () => {
  const snap = makeSnapshot({ touched: {} });
  const sameDay = { ...ANCHORS, anchors: [{ ...ANCHORS.anchors[0], decisionDate: "2026-01-01" }, { ...ANCHORS.anchors[1], decisionDate: new Date(asOfMs - 7 * 3600000).toISOString().slice(0, 10) }] };
  const r = build({ snapshot: snap, anchors: sameDay }, { since: iso(asOfMs - 60000) });
  const ev = r.events.filter(e => e.type === "OWNER_ANCHOR_CHANGED");
  assert.equal(ev.length, 1);
  assert.equal(ev[0].anchorId, "a2");
  assert.equal(ev[0].timeBasis, "DATE_ONLY_AZ");
});

test("missing or invalid since defaults to asOf - 30 min and says so; future since does not advance", () => {
  assert.equal(build({}, {}).cursor.note, "DEFAULTED_TO_ASOF_MINUS_30M");
  const bad = build({}, { since: "not-a-date" });
  assert.equal(bad.status, "OK");
  assert.equal(bad.cursor.note, "INVALID_SINCE_DEFAULTED_TO_ASOF_MINUS_30M");
  assert.equal(bad.cursor.since, iso(asOfMs - 30 * 60000));
  const fut = build({}, { since: iso(asOfMs + 3600000) });
  assert.deepEqual(fut.events, []);
  assert.equal(fut.cursor.advanced, false);
  assert.equal(fut.cursor.nextSince, iso(asOfMs + 3600000));
});

test("never throws: bad inputs return UNAVAILABLE with a reason and a non-advancing cursor", () => {
  const cases = [
    [null, "SNAPSHOT_NOT_READY"], [{ ok: false, error: "SNAPSHOT_NOT_READY" }, "SNAPSHOT_NOT_READY"],
    [{ ok: true }, "SNAPSHOT_TIME_MISSING"], [{ now: iso(asOfMs), strategies: { x: 5 } }, "CURRENT_WAVELENGTH_NOT_IN_SNAPSHOT"],
  ];
  for (const [snapshot, reason] of cases) {
    const r = buildWaveReadInputsResponse(extractWaveReadState({ snapshot, ownerAnchors: ANCHORS }), { since: "2026-11-30T00:00:00Z" });
    assert.equal(r.status, "UNAVAILABLE"); assert.equal(r.reason, reason);
    assert.deepEqual(r.events, []); assert.equal(r.cursor.nextSince, "2026-11-30T00:00:00Z"); assert.equal(r.noExecution, true);
  }
  assert.equal(extractWaveReadState({ snapshot: makeSnapshot(), symbol: "SPY" }).reason, "SYMBOL_NOT_SUPPORTED");
  // Garbage inside the wavelength: sections degrade, response still OK.
  const weird = makeSnapshot();
  weird.strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength = { scannerShadow: { pivots: "x", validCounts: [null, 3] }, ownerNov29LowerDegree: { micro: { levels: [null] } } };
  weird.emaPosture = { tenMinute: { bars: [null, { time: "bad" }] } };
  const r = build({ snapshot: weird, anchors: null, e18: { status: "OK", waveAnchorLevels: [null, { events: [null] }] } });
  assert.equal(r.status, "OK");
  assert.equal(r.ownerAnchors.status, "UNAVAILABLE");
  assert.equal(r.bars.status, "UNAVAILABLE");
  assert.equal(r.fibLevels.submicro.status, "UNAVAILABLE");
  assert.equal(buildWaveReadInputsResponse(undefined).status, "UNAVAILABLE");
});

test("oversized inputs are trimmed to stay under 100 KB", () => {
  const snap = makeSnapshot();
  const cw = snap.strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength;
  const one = cw.scannerShadow.validCounts[0];
  cw.scannerShadow.validCounts = Array.from({ length: 400 }, (_, i) => ({ ...one, id: `${one.id}#${i}`, targets: Array.from({ length: 8 }, () => ({ ratio: 1, price: 7000, basis: "x".repeat(40) })) }));
  const r = build({ snapshot: snap });
  assert.equal(r.status, "OK");
  assert.ok(Array.isArray(r.trimmed) && r.trimmed.length > 0);
  assert.ok(Buffer.byteLength(JSON.stringify(r)) < MAX_RESPONSE_BYTES);
});

test("does not mutate the snapshot", () => {
  const snap = makeSnapshot();
  const before = JSON.stringify(snap);
  build({ snapshot: snap, e18: e18Feed }, { since: iso(0) });
  assert.equal(JSON.stringify(snap), before);
});

test("handler: cached by snapshot mtime, re-reads on change, never throws, p95 < 300 ms", () => {
  let reads = 0, mtimeMs = 1;
  const text = JSON.stringify(makeSnapshot());
  const h = createWaveReadInputsHandler({
    snapshotFile: "/synthetic/strategy-snapshot-es.json",
    statFile: () => ({ mtimeMs, size: text.length }), readFile: () => { reads++; return text; },
    getAnchors: () => ANCHORS, now: () => asOfMs,
  });
  const times = [];
  for (let i = 0; i < 200; i++) {
    const t0 = process.hrtime.bigint();
    const { status, body } = h.handle({ symbol: "ES", since: iso(asOfMs - 1800000) });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    assert.equal(status, 200); assert.equal(body.status, "OK", body.reason);
  }
  assert.equal(reads, 1);
  times.sort((a, b) => a - b);
  assert.ok(times[Math.floor(times.length * 0.95)] < 300);
  mtimeMs = 2; h.handle({}); assert.equal(reads, 2);
  assert.equal(h.handle({ symbol: "spy" }).body.reason, "SYMBOL_NOT_SUPPORTED");
  const broken = createWaveReadInputsHandler({ statFile: () => { throw new Error("ENOENT"); }, getAnchors: () => { throw new Error("x"); } });
  assert.equal(broken.handle({}).body.reason, "SNAPSHOT_NOT_READY");
  const badJson = createWaveReadInputsHandler({ statFile: () => ({ mtimeMs: 1, size: 1 }), readFile: () => "{", getAnchors: () => { throw new Error("x"); }, getEngine18: () => { throw new Error("y"); } });
  assert.equal(badJson.handle({}).body.reason, "SNAPSHOT_INVALID_JSON_OR_UNREADABLE");
  assert.equal(h.handle(null).body.status, "OK");
});

test("real owner-anchors.json loads read-only and the route is mounted", () => {
  const anchors = loadOwnerAnchors();
  const r = build({ anchors });
  assert.equal(r.ownerAnchors.status, "OK");
  assert.ok(r.ownerAnchors.anchors.length > 0 && /^[0-9a-f]{16}$/.test(r.ownerAnchors.digest));
  const server = fs.readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.match(server, /app\.use\("\/api\/engine22\/wave-read-inputs",engine22WaveReadInputsRouter\)/);
});
