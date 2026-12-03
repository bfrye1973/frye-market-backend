// Engine 22 Wave Analyst "eyes" (issue #520): bars.oneHour, priceAction, engine18Levels and the chart script.
// Synthetic bars only. Event ids and the cursor are unchanged; Engine 6 permission is byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { extractWaveReadState, buildWaveReadInputsResponse, MAX_RESPONSE_BYTES, fitWaveReadResponseForTest as fit } from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import { oneHourBars, fullHours, findSwings, barShape, priceActionSection, engine18LevelsSection, collectKeyLines } from "../logic/engine22/readInputs/buildWaveReadPriceActionV1.js";
import { createEngine18LevelRecordReader } from "../logic/engine22/readInputs/readEngine18LevelRecordV1.js";
import { createWaveReadInputsHandler } from "../logic/engine22/readInputs/waveReadInputsHandlerV1.js";
import { computeTradePermission } from "../logic/engine6TradePermission.js";
import { computeEngine6Permission } from "../logic/engine6Permission.js";

const TEN = 600;
const T0 = Date.parse("2026-12-02T14:00:00Z") / 1000; // 07:00 AZ, synthetic
// Bars through swing points: closes move linearly; a pivot bar's wick reaches the pivot exactly.
function barsFromSwings(points, perLeg = 4, t0 = T0) {
  const closes = [points[0].price], piv = new Map();
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1].price, b = points[k].price;
    for (let j = 1; j <= perLeg; j++) closes.push(Math.round((a + (b - a) * j / perLeg) * 4) / 4);
    if (points[k].pivot) piv.set(closes.length - 1, points[k]);
  }
  let prev = closes[0];
  return closes.map((target, i) => {
    const p = piv.get(i);
    const c = p ? (p.pivot === "HIGH" ? target - 1 : target + 1) : target;
    const o = prev;
    let h = Math.max(o, c) + 0.25, l = Math.min(o, c) - 0.25;
    if (p?.pivot === "HIGH") h = p.price;
    if (p?.pivot === "LOW") l = p.price;
    prev = c;
    return { t: (t0 + i * TEN) * 1000, o, h, l, c };
  });
}
// The 12/02 shape: after B, lows 7393 -> 7396 -> 7403 and highs 7437.25 -> 7432.75 -> 7431.50.
const LESSON = barsFromSwings([{ price: 7425 }, { price: 7437.25, pivot: "HIGH" }, { price: 7393, pivot: "LOW" }, { price: 7432.75, pivot: "HIGH" },
  { price: 7396, pivot: "LOW" }, { price: 7431.5, pivot: "HIGH" }, { price: 7403, pivot: "LOW" }, { price: 7420 }]);
const asOfOf = bars => bars.at(-1).t + TEN * 1000;
const snapBars = bars => bars.map(b => ({ time: b.t / 1000, open: b.o, high: b.h, low: b.l, close: b.c }));

const lvl = (key, ratio, price, status = "WATCH") => ({ key, ratio, price, status, levelType: "X", touchedAt: null, touchEvidenceType: null });
const SUBMICRO_W4 = {
  activeWave: "W4", direction: "DOWN", stage: "W4_DOWN_DEVELOPING", earlyWarning: 7359.25, w2Low: { price: 7223.5 }, structuralReference: 7340.5,
  w1: { low: { price: 7005.25 }, high: { price: 7340.5 } }, w3High: { price: 7428.25 }, w3: { length: 204.75 },
  hardFloor: { price: 7340.5, label: "W1 high: W4 must not close below" },
  w4FirstLow: { price: 7380.5 }, w4BHigh: { price: 7438.25, percentOfA: 121, priceToConfirm: true, ownerSaidPrice: 7439 }, w4Pattern: "EXPANDED_FLAT",
  armedRules: [{ ruleId: "o", rule: "10m close below 7340.50", alternateType: "COUNT_INVALID", alternateLabel: "overlap" },
    { ruleId: "f", rule: "10m close above 7457.75", alternateType: "COUNT_INVALID", alternateLabel: "Flat invalid" }],
  transitionState: "CURRENT",
  levels: [lvl("r236", 0.236, 7380, "TOUCHED"), lvl("r382", 0.382, 7350)],
  scenarios: { label: "S", ownerChosenScenario: "W4_ABC_BUILDING",
    decider: { status: "OWNER_CHOSE_SCENARIO_1", rules: [{ id: "CLOSE_ABOVE_FLAT_B_MAX", price: 7457.75, rule: "10m close above 7457.75" }, { id: "CLOSE_BELOW_W1_HIGH", price: 7340.5, rule: "floor" }], events: [] },
    w4AbcBuilding: { status: "OWNER_CHOSEN", bUpLevels: [lvl("b382", 0.382, 7398.75, "TOUCHED")], bHigh: { price: 7438.25, locked: true },
      cTargets: { status: "C_DOWN_FROM_OWNER_B", levels: [lvl("c1000", 1, 7390.5), lvl("c1272", 1.272, 7377.5)] } },
    w4CompleteW5Up: { status: "NOT_CHOSEN", w5Levels: [lvl("w5", 0.382, 7458.75)] } },
};
function makeSnapshot(bars, { nowMs = asOfOf(bars), zone = true } = {}) {
  return {
    ok: true, symbol: "ES", now: new Date(nowMs).toISOString(),
    emaPosture: { tenMinute: { bars: snapBars(bars) } },
    strategies: { "intraday_scalp@10m": {
      engine22WaveStrategy: { currentWavelength: { currentPrice: bars.at(-1).c, ownerNov29LowerDegree: { submicro: structuredClone(SUBMICRO_W4) } } },
      ...(zone ? { engine26LocationCandidate: { active: true, status: "ACTIVE", zoneId: "z", location: { lo: 7420.25, hi: 7445.25, mid: 7432.75 } } } : {}),
    } },
  };
}
const E18_T = Math.floor(asOfOf(LESSON) / 1000) - 120;
const e18Record = (t, extra = {}) => ({ schema: "engine18.levelRecord.v1", t, recordedAt: t + 20, price: 7419, contract: "ESZ6",
  lines: [
    { id: "L1", side: "BUY", homeSide: "SELL", price: 7428.25, state: "FLIPPED", vote: "DEFENDED", warnings: [], strength: 2, sources: ["PROVEN", "REFERENCE"], sweepsCounted: 1, pokes: 0, underTest: false, distancePts: 9.25 },
    { id: "L2", side: "BUY", homeSide: "BUY", price: 7400, state: "SWEPT_AND_HELD", vote: "DEFENDED", warnings: [], strength: 3, sources: ["PROVEN"], sweepsCounted: 3, pokes: 1, distancePts: 19 },
    { id: "L3", side: "SELL", homeSide: "SELL", price: 7445, state: "DEFENDED", vote: "DEFENDED", defenseHistory: [{ touches: 3 }], sweepsCounted: 0 },
  ],
  watched: [{ id: "B", price: 7438.25, side: "RESISTANCE", source: "E22_WAVE_B", state: "SWEPT_AND_HELD", vote: "DEFENDED", sweepCount: 2, pokeCount: 0, sweepExtreme: 7439,
    lastSweep: { classification: "SWEEP_RECLAIMED", extreme: 7439, penetrationPts: 0.75 } }], ...extra });
const read = (state, req = {}) => buildWaveReadInputsResponse(state, { nowMs: state.asOfMs + 60000, since: "2026-12-01T00:00:00Z", ...req });

test("bars.oneHour: closed 1h buckets from closed 10m bars, open carried, partial hours flagged, forming hour excluded", () => {
  const asOf = asOfOf(LESSON);
  const hours = oneHourBars(LESSON, asOf);
  assert.ok(hours.length >= 3);
  for (const h of hours) {
    const inside = LESSON.filter(b => b.t >= h.t && b.t < h.t + 3600000);
    assert.equal(h.h, Math.max(...inside.map(b => b.h)));
    assert.equal(h.l, Math.min(...inside.map(b => b.l)));
    assert.equal(h.c, inside.at(-1).c);
    assert.equal(h.o, inside[0].t === h.t ? inside[0].o : null);
    assert.ok(h.t + 3600000 <= asOf);
  }
  // A forming hour (bars after the last full hour) is not published.
  const lastFull = Math.floor(asOf / 3600000) * 3600000;
  assert.ok(hours.every(h => h.t < lastFull));
  const r = read(extractWaveReadState({ snapshot: makeSnapshot(LESSON) }));
  assert.equal(r.bars.oneHour.length, hours.length);
  assert.deepEqual(Object.keys(r.bars.tenMinute[0]).sort(), ["c", "h", "l", "time", "timeAz"]); // unchanged shape
  // Missing 10m bars -> incomplete; no open when the hour's first bar is missing.
  const gappy = oneHourBars(LESSON.filter((_, i) => i !== 0), asOf);
  assert.deepEqual([gappy[0].t, gappy[0].o, gappy[0].n], [T0 * 1000, null, 5]);
  assert.equal(r.bars.oneHour.length > 0 && r.bars.oneHour.every(h => h.o !== undefined && h.from10mBars === 6 && !h.incomplete), true);
});

test("bars.oneHour and swings are point in time: more bars never change what was published earlier", () => {
  const early = LESSON.slice(0, 20), asOfEarly = asOfOf(early);
  const a = oneHourBars(early, asOfEarly), b = oneHourBars(LESSON, asOfOf(LESSON));
  assert.deepEqual(b.slice(0, a.length), a);
  const sa = findSwings(early, 2, 600000), sb = findSwings(LESSON, 2, 600000).filter(s => s.confirmedMs <= asOfEarly);
  assert.deepEqual(sb, sa);
  for (const s of findSwings(LESSON, 2, 600000)) assert.ok(s.confirmedMs >= s.t + 3 * 600000); // confirmed 2 closed bars later
});

// Seeded random walk (synthetic), 10m bars starting mid-hour so windows begin with partial hours.
function walk(n, seed = 7) {
  let x = seed, p = 7400;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = p, c = Math.round((p + (rnd() - 0.5) * 12) * 4) / 4;
    out.push({ t: (T0 + 1200 + i * TEN) * 1000, o, h: Math.max(o, c) + Math.round(rnd() * 12) / 4, l: Math.min(o, c) - Math.round(rnd() * 12) / 4, c });
    p = c;
  }
  return out;
}
test("sliding 120-bar window: 1h and 10m swings always exist with the full history, same labels (partial hours excluded)", () => {
  const all = walk(400);
  let windows = 0, rows1h = 0, rows10 = 0, partialEdges = 0;
  const key = s => `${s.type}|${s.t}`;
  for (let end = 130; end <= all.length; end++) {
    const asOf = all[end - 1].t + TEN * 1000 + 60000; // one minute into the next bar
    const win = all.slice(end - 120, end), hist = all.slice(0, end);
    const hours = oneHourBars(win, asOf);
    if (hours[0]?.n < 6) partialEdges++;
    const full1h = new Map(findSwings(fullHours(oneHourBars(hist, asOf)), 1, 3600000).map(s => [key(s), s]));
    const pa = priceActionSection({ closed10m: win, oneHour: hours, fib: {} });
    for (const s of pa.swings.oneHour.swings) {
      const g = full1h.get(`${s.type}|${Date.parse(s.time)}`);
      assert.ok(g, `false 1h swing ${s.type} ${s.price} ${s.time}`);
      if (s.label !== "FIRST") assert.equal(s.label, g.label);
      rows1h++;
    }
    const full10 = new Map(findSwings(hist, 2, 600000).map(s => [key(s), s]));
    for (const s of findSwings(win, 2, 600000)) {
      const g = full10.get(key(s));
      assert.ok(g, "false 10m swing");
      if (s.label !== "FIRST") assert.equal(s.label, g.label);
      rows10++;
    }
    windows++;
  }
  assert.ok(windows > 250 && rows1h > 0 && rows10 > 0 && partialEdges > 0);
  // Without the full-hours rule the partial oldest bucket does create swings that full history does not have.
  let falseWithPartial = 0;
  for (let end = 130; end <= all.length; end++) {
    const asOf = all[end - 1].t + TEN * 1000;
    const full1h = new Set(findSwings(fullHours(oneHourBars(all.slice(0, end), asOf)), 1, 3600000).map(key));
    for (const s of findSwings(oneHourBars(all.slice(end - 120, end), asOf), 1, 3600000)) if (!full1h.has(key(s))) falseWithPartial++;
  }
  assert.ok(falseWithPartial > 0, "fixture must exercise the partial-edge case");
});

test("12/02 lesson shape: swings labelled HL/LH with the sequence text", () => {
  const sw = findSwings(LESSON, 2, 600000);
  assert.deepEqual(sw.filter(s => s.type === "LOW").map(s => [s.price, s.label]), [[7393, "FIRST"], [7396, "HL"], [7403, "HL"]]);
  assert.deepEqual(sw.filter(s => s.type === "HIGH").map(s => [s.price, s.label]), [[7437.25, "FIRST"], [7432.75, "LH"], [7431.5, "LH"]]);
  const r = read(extractWaveReadState({ snapshot: makeSnapshot(LESSON) }));
  const ten = r.priceAction.swings.tenMinute;
  assert.equal(ten.sequence, "lower highs 7437.25 → 7432.75 → 7431.50; higher lows 7393.00 → 7396.00 → 7403.00");
  assert.deepEqual([ten.lowsRun.label, ten.lowsRun.count, ten.highsRun.label, ten.highsRun.count], ["HL", 2, "LH", 2]);
  assert.equal(ten.pivotRule, "WICK_FRACTAL_2_EACH_SIDE");
});

test("bar shape: wick rejection ratios and close location; null without an open", () => {
  assert.deepEqual(barShape({ o: 7404, h: 7406, l: 7394, c: 7405 }),
    { o: 7404, h: 7406, l: 7394, c: 7405, range: 12, closeLocation: 0.917, upperWickRatio: 0.083, lowerWickRatio: 0.833 });
  const noOpen = barShape({ o: null, h: 7406, l: 7394, c: 7400 });
  assert.deepEqual([noOpen.closeLocation, noOpen.upperWickRatio, noOpen.lowerWickRatio, noOpen.openMissing], [0.5, null, null, true]);
  assert.equal(barShape({ o: 7400, h: 7400, l: 7400, c: 7400 }).flatBar, true);
  const r = read(extractWaveReadState({ snapshot: makeSnapshot(LESSON) }));
  const rows = r.priceAction.bars.tenMinute;
  assert.equal(rows.length, r.bars.tenMinute.length);
  assert.deepEqual(rows.map(x => x.time), r.bars.tenMinute.map(x => x.time));
  assert.ok(rows.every(x => x.closeLocation >= 0 && x.closeLocation <= 1 && x.lowerWickRatio >= 0 && x.upperWickRatio >= 0));
  assert.equal(r.priceAction.bars.oneHour.length, r.bars.oneHour.length);
});

test("zone position, nearest Fib level and owner key lines (B high, hard floor, invalidation)", () => {
  const r = read(extractWaveReadState({ snapshot: makeSnapshot(LESSON) }));
  const pa = r.priceAction;
  assert.equal(pa.reference.price, LESSON.at(-1).c); // 7420
  assert.deepEqual([pa.engine26Zone.relation, pa.engine26Zone.position, pa.engine26Zone.outsideBy, pa.engine26Zone.distanceToMidline], ["BELOW", null, 0.25, -12.75]);
  const inside = priceActionSection({ closed10m: [{ t: 0, o: 7430, h: 7434, l: 7429, c: 7432.75 }], oneHour: [], engine26Zone: { status: "OK", low: 7420.25, high: 7445.25, midline: 7432.75 }, fib: {} });
  assert.deepEqual([inside.engine26Zone.relation, inside.engine26Zone.position, inside.engine26Zone.vsMidline], ["INSIDE", 0.5, "AT"]);
  // Nearest live level: C 1.0 7390.50 is below; W3 history / NOT_CHOSEN W5 / locked B-up are not candidates.
  assert.deepEqual([pa.fib.nearestBelow.price, pa.fib.nearestBelow.map, pa.fib.nearestAbove], [7390.5, "scenarios.w4AbcBuilding.cTargets", null]);
  const kinds = Object.fromEntries(pa.keyLines.map(k => [k.kind === "INVALIDATION" ? `INV ${k.price}` : k.kind, k.distance]));
  assert.deepEqual(kinds, { W3_HIGH: 8.25, W4_A_LOW: -39.5, B_HIGH: 18.25, HARD_FLOOR: -79.5, EARLY_WARNING: -60.75, "INV 7457.75": 37.75 });
  assert.equal(pa.keyLines.find(k => k.kind === "B_HIGH").priceToConfirm, true);
  assert.equal(collectKeyLines({ submicro: { status: "UNAVAILABLE" } }).length, 0);
  assert.deepEqual([pa.researchOnly, pa.noPermissionCreated], [true, true]);
});

test("engine18Levels: point in time, flipped, counts, stale and UNAVAILABLE reasons", () => {
  const asOf = asOfOf(LESSON);
  const later = e18Record(E18_T + 300, { lines: [] }); // after asOf: never used
  const lateWrite = { ...e18Record(E18_T + 60, { lines: [] }), recordedAt: Math.floor(asOf / 1000) + 30 }; // bar before asOf, written after
  const s = engine18LevelsSection({ status: "OK", records: [e18Record(E18_T), lateWrite, later] }, asOf);
  assert.equal(s.status, "OK");
  assert.equal(s.recordTime, new Date(E18_T * 1000).toISOString());
  const by = Object.fromEntries(s.levels.map(l => [l.id, l]));
  assert.deepEqual([by.L1.side, by.L1.level, by.L1.state, by.L1.flipped, by.L1.flippedFrom], ["BUY", 7428.25, "FLIPPED", true, ["SELL"]]);
  assert.equal(by.L1.text, "BUY 7428.25 · flipped (was SELL) · swept 1× · vote DEFENDED");
  assert.deepEqual([by.L2.stateText, by.L2.sweptCount, by.L2.pokeCount, by.L2.flipped, by.L2.defendedCount], ["swept & held", 3, 1, false, null]);
  assert.equal(by.L3.defendedCount, 3);
  assert.deepEqual([by.B.kind, by.B.sweptCount, by.B.lastSweep.classification], ["WATCHED", 2, "SWEEP_RECLAIMED"]);
  assert.equal(engine18LevelsSection({ status: "OK", records: [e18Record(E18_T - 3600)] }, asOf).reason, "ENGINE18_RECORD_STALE");
  assert.equal(engine18LevelsSection({ status: "OK", records: [later] }, asOf).reason, "NO_ENGINE18_RECORD_AT_OR_BEFORE_ASOF");
  assert.equal(engine18LevelsSection(null, asOf).status, "UNAVAILABLE");
  assert.equal(read(extractWaveReadState({ snapshot: makeSnapshot(LESSON) })).engine18Levels.status, "UNAVAILABLE");
});

test("Engine 18 level record reader is read-only: files byte-identical after reading; missing dir -> UNAVAILABLE", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-e18-"));
  const day = new Date(E18_T * 1000).toISOString().slice(0, 10);
  const file = path.join(dir, `${day}.jsonl`);
  fs.writeFileSync(file, `${JSON.stringify(e18Record(E18_T - 60))}\n{partial\n${JSON.stringify(e18Record(E18_T))}\n`);
  const before = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const mtime = fs.statSync(file).mtimeMs;
  const reader = createEngine18LevelRecordReader({ dir, now: () => E18_T * 1000 + 30000 });
  const feed = await reader();
  assert.deepEqual([feed.status, feed.records.length, feed.latestT], ["OK", 2, E18_T]);
  assert.equal(createHash("sha256").update(fs.readFileSync(file)).digest("hex"), before);
  assert.equal(fs.statSync(file).mtimeMs, mtime);
  assert.deepEqual(fs.readdirSync(dir), [`${day}.jsonl`]);
  // Parse cache by file size: same size -> same records; an append (size change) is picked up.
  assert.deepEqual((await reader()).records, feed.records);
  fs.appendFileSync(file, `${JSON.stringify(e18Record(E18_T + 60))}\n`);
  assert.deepEqual([(await reader()).records.length, (await reader()).latestT], [3, E18_T + 60]);
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").split("\n").slice(0, 3).join("\n") + "\n"); // restore 2 records
  const none = await createEngine18LevelRecordReader({ dir: path.join(dir, "missing") })();
  assert.equal(none.status, "UNAVAILABLE");
  // Through the handler: the levels section comes from the injected reader.
  const snapFile = path.join(dir, "snap.json");
  fs.writeFileSync(snapFile, JSON.stringify(makeSnapshot(LESSON)));
  const h = createWaveReadInputsHandler({ snapshotFile: snapFile, getAnchors: () => null, getEngine18Levels: reader, now: () => asOfOf(LESSON) + 60000 });
  const { body } = await h.handle({ symbol: "ES" });
  assert.deepEqual([body.status, body.engine18Levels.status, body.engine18Levels.levels.length], ["OK", "OK", 4]);
  assert.equal(body.engine18Levels.recordTime, new Date(E18_T * 1000).toISOString());
});

test("event ids and cursor are unchanged by the new sections", () => {
  const snap = makeSnapshot(LESSON);
  const base = extractWaveReadState({ snapshot: snap });
  const withE18 = extractWaveReadState({ snapshot: snap, engine18LevelFeed: { status: "OK", records: [e18Record(E18_T)] } });
  // Same candidates as a state with the new sections removed.
  const stripped = { ...base }; delete stripped.priceAction; delete stripped.engine18Levels;
  for (const req of [{}, { since: "2026-12-02T14:00:00Z" }]) {
    const a = read(base, req), b = read(withE18, req), c = read(stripped, req);
    assert.deepEqual(a.events, b.events); assert.deepEqual(a.events, c.events);
    assert.equal(a.cursor.nextCursor, b.cursor.nextCursor); assert.equal(a.cursor.nextCursor, c.cursor.nextCursor);
    const next = read(withE18, { cursor: b.cursor.nextCursor });
    assert.deepEqual(next.events, read(base, { cursor: a.cursor.nextCursor }).events);
  }
  assert.deepEqual(base._candidates.map(e => e.id), withE18._candidates.map(e => e.id));
});

// Main's body = the response with the #520 sections removed. Trimming must never cut an existing section earlier.
const mainBody = r => { const c = structuredClone(r); delete c.priceAction; delete c.engine18Levels; delete c.sizeBytes; delete c.trimmed;
  if (c.bars) { delete c.bars.oneHour; delete c.bars.oneHourSource; } return c; };
const bigCounts = n => ({ status: "OK", validCounts: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, targets: Array.from({ length: 8 }, () => ({ ratio: 1, price: 7000, basis: "x".repeat(40) })) })) });
test("size cap: the new sections fit; when trimming is needed they shrink, stub and go before any existing section is cut", () => {
  const st = extractWaveReadState({ snapshot: makeSnapshot(LESSON), engine18LevelFeed: { status: "OK", records: [e18Record(E18_T)] } });
  const r = read(st);
  assert.equal(r.trimmed, undefined);
  assert.ok(Buffer.byteLength(JSON.stringify(r)) < MAX_RESPONSE_BYTES);
  // Way over the cap (main trims too): AMD first, then the eyes are removed before bars; later steps as on main.
  const big = structuredClone(st); big.scannerShadow = bigCounts(400);
  const t = read(big);
  assert.equal(t.status, "OK");
  assert.deepEqual(t.trimmed.slice(0, 8), ["amdCycle", "priceActionBars", "priceActionSwings", "oneHour", "engine18Levels", "eyesStub", "eyesRemoved", "bars"]);
  assert.equal("priceAction" in t, false); assert.equal("oneHour" in t.bars, false);
  const full = r; // untrimmed body with every section
  const withCounts = n => { const b = structuredClone(full); delete b.sizeBytes; b.scannerShadow = bigCounts(n); return b; };
  const stripEyes = b => { const c = structuredClone(b); delete c.priceAction; delete c.engine18Levels; delete c.bars.oneHour; delete c.bars.oneHourSource; return c; };
  const EYE_STEPS = new Set(["priceActionBars", "priceActionSwings", "oneHour", "engine18Levels", "eyesStub", "eyesRemoved"]);
  const m = fit(stripEyes(withCounts(400))), t2 = fit(withCounts(400));
  assert.deepEqual(t2.trimmed.filter(x => !EYE_STEPS.has(x)), m.trimmed);
  assert.deepEqual(mainBody(t2), mainBody(m));
  assert.equal(st.priceAction.bars.tenMinute.length, r.priceAction.bars.tenMinute.length); // cached state untouched
  // Sweep the size boundary: for every size, existing sections are trimmed exactly as without the eyes.
  let stubbed = 0, removed = 0, eyesOnly = 0;
  for (let n = 60; n <= 300; n += 2) {
    const a = fit(withCounts(n)), z = fit(stripEyes(withCounts(n)));
    assert.deepEqual((a.trimmed || []).filter(x => !EYE_STEPS.has(x)), z.trimmed || [], `n=${n}`);
    assert.deepEqual(mainBody(a), mainBody(z), `n=${n}`);
    if (a.priceAction?.status === "TRIMMED") { stubbed++; assert.equal(a.engine18Levels.status, "TRIMMED"); }
    if (a.trimmed?.includes("eyesRemoved")) removed++;
    if (a.trimmed?.length && !z.trimmed?.length) eyesOnly++;
  }
  assert.ok(stubbed > 0 && removed > 0 && eyesOnly > 0, JSON.stringify({ stubbed, removed, eyesOnly }));
});

test("trimmed Engine 18 levels keep the 10 nearest the price", () => {
  const lines = Array.from({ length: 16 }, (_, i) => ({ id: `X${i}`, side: i % 2 ? "BUY" : "SELL", price: 7300 + i * 10, state: "DEFENDED" }));
  const st = extractWaveReadState({ snapshot: makeSnapshot(LESSON), engine18LevelFeed: { status: "OK", records: [e18Record(E18_T, { lines, watched: [] })] } });
  const ref = st.priceAction.reference.price; // 7420
  // Find a size where the e18 step applies but the stub does not.
  const full = read(st);
  let hit = null;
  for (let n = 40; n <= 300 && !hit; n += 1) {
    const b = structuredClone(full); delete b.sizeBytes; b.scannerShadow = bigCounts(n);
    const r = fit(b);
    if (r.trimmed?.includes("engine18Levels") && !r.trimmed.includes("eyesStub")) hit = r;
  }
  assert.ok(hit, "a size where only the Engine 18 trim applies");
  const got = hit.engine18Levels.levels.map(l => l.level);
  const want = [...st.engine18Levels.levels].sort((a, b) => Math.abs(a.level - ref) - Math.abs(b.level - ref)).slice(0, 10).map(l => l.level);
  assert.deepEqual(got, want);
});

test("Engine 6 permission byte-identical; the snapshot is not mutated by the wave read", () => {
  const snap = makeSnapshot(LESSON);
  const before = JSON.stringify(snap);
  const cw = snap.strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength;
  const base = { engine5: { total: 72 }, marketMeter: { eod: { risk: "MIXED", psi: 50, state: "NEUTRAL" }, h4: { state: "EXPANDING" }, h1: { state: "NEUTRAL" } },
    zoneContext: { zoneType: "NEGOTIATED", withinZone: true, flags: {} }, intent: { action: "NEW_ENTRY" }, strategyType: "SCALP" };
  const perm = () => JSON.stringify([computeTradePermission({ ...base, engine22: cw, snapshot: snap }),
    computeEngine6Permission({ strategyId: "intraday_scalp@10m", market: { engine22: cw, snapshot: snap }, setup: { zoneContext: base.zoneContext, engine5: base.engine5 } })]);
  const p0 = perm();
  read(extractWaveReadState({ snapshot: snap, engine18LevelFeed: { status: "OK", records: [e18Record(E18_T)] } }));
  assert.equal(JSON.stringify(snap), before);
  assert.equal(perm(), p0);
});

const SCRIPT = fileURLToPath(new URL("../scripts/engine22DrawWaveReadChart.py", import.meta.url));
const hasMpl = spawnSync("python3", ["-I", "-c", "import matplotlib"], { encoding: "utf8" }).status === 0;
test("chart script: wave-read-inputs JSON -> PNG with python3 -I", { skip: hasMpl ? false : "python3 + matplotlib not installed" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-chart-"));
  const input = path.join(dir, "in.json"), out = path.join(dir, "out.png");
  const r = read(extractWaveReadState({ snapshot: makeSnapshot(LESSON), engine18LevelFeed: { status: "OK", records: [e18Record(E18_T)] } }));
  fs.writeFileSync(input, JSON.stringify(r));
  const run = spawnSync("python3", ["-I", SCRIPT, input, out], { encoding: "utf8", cwd: dir });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual([...fs.readFileSync(out).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const bad = path.join(dir, "bad.json");
  fs.writeFileSync(bad, JSON.stringify({ status: "UNAVAILABLE", reason: "SNAPSHOT_NOT_READY" }));
  assert.equal(spawnSync("python3", ["-I", SCRIPT, bad, path.join(dir, "x.png")], { encoding: "utf8" }).status, 1);
});
