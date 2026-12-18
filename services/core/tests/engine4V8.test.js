import test from "node:test";
import assert from "node:assert/strict";
import { readBar, buildTodTable, todBaseline, slotOf } from "../logic/engine4/v8/volumeRead.js";
import { updateVerdict } from "../logic/engine4/v8/verdict.js";
import { ENGINE4_V8_CONFIG } from "../logic/engine4/v8/engine4V8Config.js";
import { buildEngine4V8, runEngine4V8Cycle, resetEngine4V8TodCache } from "../logic/engine4/v8/runEngine4V8.js";
import { engine4ConfirmFromV8, buildEngine3V7LiveGateForCycle, ENGINE3_V7_LIVE_CONFIG } from "../logic/engine6/engine3V7LiveGate.js";

const MIN = 60000, FIVE = 5 * MIN;
const T0 = Date.parse("2026-12-02T14:00:00Z"); // 07:00 AZ
// 20 quiet bars (volume 1000, range 4) then the test bars
function base(n = 20, start = T0 - 20 * FIVE) {
  const out = [];
  let c = 7430;
  for (let i = 0; i < n; i++) {
    const s = start + i * FIVE;
    out.push({ startMs: s, closeTimeMs: s + FIVE, open: c, high: c + 2, low: c - 2, close: c + (i % 2 ? 0.5 : -0.5), volume: 1000 });
  }
  return out;
}
const add = (bars, o, h, l, c, v) => { const s = bars.at(-1).startMs + FIVE; bars.push({ startMs: s, closeTimeMs: s + FIVE, open: o, high: h, low: l, close: c, volume: v }); return bars; };
// Legacy fixtures exercise the original window rule; the live ALTERNATING / TWO_TO_END rules have their own tests.
const cfg = { ...ENGINE4_V8_CONFIG, volumeRule: "MEDIAN20_ONLY", twoSidedMode: "WINDOW", confirmHold: "ONE_BAR_CANCELS" };
const visitFor = (bars, id = "7420|7445|v1") => ({ active: true, visitId: id, startedAtMs: bars[20].startMs });

test("a green bar that closes low with a big upper wick reads SELLERS (colour never used)", () => {
  const bars = add(base(), 7425, 7438, 7424, 7429, 3000); // green, CLV -0.29, upper wick 64%
  const r = readBar({ bars, i: bars.length - 1, config: cfg });
  assert.equal(r.side, "SELLERS");
  assert.equal(r.qualifies, true);
});

test("never one candle: one qualifying bar is DEVELOPING only, side stays NONE", () => {
  const bars = add(base(), 7430, 7431, 7420, 7421, 3000);
  const { view } = updateVerdict({ visit: visitFor(bars), bars5m: bars, config: cfg });
  assert.equal(view.state, "SELLERS_DEVELOPING");
  assert.equal(view.side, null);
  assert.equal(view.heldCount, 1);
});

test("two adjacent qualifying bars on the same side confirm; the same bars again never count twice", () => {
  const bars = add(add(base(), 7430, 7431, 7420, 7421, 3000), 7421, 7422, 7410, 7411, 2500);
  const v = visitFor(bars);
  const one = updateVerdict({ visit: v, bars5m: bars, config: cfg });
  assert.equal(one.view.state, "SELLERS_CONFIRMED");
  assert.equal(one.view.side, "SELLERS");
  assert.equal(one.view.confirmedAtBarCloseMs, bars.at(-1).closeTimeMs);
  const again = updateVerdict({ prior: one.state, visit: v, bars5m: bars, config: cfg });
  assert.equal(again.view.newBarsRead, 0);
  assert.equal(again.view.state, "SELLERS_CONFIRMED");
});

test("low volume never qualifies (relVol < 1.0)", () => {
  const bars = add(add(base(), 7430, 7431, 7420, 7421, 900), 7421, 7422, 7410, 7411, 900);
  const { view } = updateVerdict({ visit: visitFor(bars), bars5m: bars, config: cfg });
  assert.equal(view.state, "WATCHING");
});

test("a qualifying opposite bar replaces bar 1; both sides inside the window is TWO_SIDED", () => {
  const bars = add(add(base(), 7430, 7431, 7420, 7421, 3000), 7421, 7432, 7420, 7431, 3000);
  const { view } = updateVerdict({ visit: visitFor(bars), bars5m: bars, config: cfg });
  assert.equal(view.state, "TWO_SIDED");
  assert.equal(view.side, null);
});

test("a missing 5m bar is never paired over (data gap)", () => {
  const bars = add(base(), 7430, 7431, 7420, 7421, 3000);
  const s = bars.at(-1).startMs + 2 * FIVE; // skip one bar
  bars.push({ startMs: s, closeTimeMs: s + FIVE, open: 7421, high: 7422, low: 7410, close: 7411, volume: 3000 });
  const { view } = updateVerdict({ visit: visitFor(bars), bars5m: bars, config: cfg });
  assert.equal(view.state, "SELLERS_DEVELOPING"); // the later bar starts a new count
  assert.ok(view.history.some((h) => h.event === "DEVELOPING_ENDED_DATA_GAP"));
  // live rule (ALTERNATING + TWO_TO_END) never pairs over a gap either
  const live = updateVerdict({ visit: visitFor(bars), bars5m: bars, config: { ...ENGINE4_V8_CONFIG, volumeRule: "MEDIAN20_ONLY" } }).view;
  assert.equal(live.state, "SELLERS_DEVELOPING");
});

test("a new visit starts fresh (state keyed by visitId, never by Engine 3 direction)", () => {
  const bars = add(add(base(), 7430, 7431, 7420, 7421, 3000), 7421, 7422, 7410, 7411, 2500);
  const one = updateVerdict({ visit: visitFor(bars, "A"), bars5m: bars, config: cfg });
  const other = updateVerdict({ prior: one.state, visit: { ...visitFor(bars, "B"), startedAtMs: bars.at(-1).closeTimeMs }, bars5m: bars, config: cfg });
  assert.equal(other.view.state, "WATCHING");
  const none = updateVerdict({ prior: one.state, visit: { active: false }, bars5m: bars, config: cfg });
  assert.equal(none.view.state, "OFF");
});

test("dual rule: time-of-day floor 0.75 blocks a bar that is big vs 20 bars but thin for its time of day", () => {
  const bars = add(base(), 7430, 7431, 7420, 7421, 3000);
  const b = bars.at(-1);
  const hist = [];
  for (let d = 1; d <= 8; d++) hist.push({ time: (b.startMs - d * 86400e3) / 1000, volume: 10000 });
  const table = buildTodTable(hist);
  assert.equal(todBaseline(table, b.startMs).value, 10000);
  const r = readBar({ bars, i: bars.length - 1, todTable: table, config: ENGINE4_V8_CONFIG });
  assert.equal(r.relVolTod, 0.3);
  assert.equal(r.qualifies, false);
  assert.equal(r.rules.MEDIAN20_ONLY, true);
});

test("session slot: 15:00 AZ belongs to the next session", () => {
  // 22:00Z Dec 2 = 17:00 NY = the daily halt; 23:05Z = 18:05 NY = next session (Dec 3), overnight.
  assert.deepEqual(slotOf(Date.parse("2026-12-02T23:05:00Z")), { slot: "18:05", session: "2026-12-03", segment: "OVERNIGHT" });
});

test("orchestrator never throws on garbage input and reports health", () => {
  resetEngine4V8TodCache();
  const r = runEngine4V8Cycle({ args: { evaluationTimeMs: "x", bars5m: "nope" }, load: () => ({ found: false, reasonCode: "NO_STATE" }), save: () => ({ saved: true }), env: {}, readArchiveFn: () => [] });
  assert.equal(r.output.side ?? null, null);
  assert.ok(r.output.health);
});

test("orchestrator does not accept or use Engine 3 direction", () => {
  resetEngine4V8TodCache();
  const bars = add(add(base(), 7430, 7431, 7420, 7421, 3000), 7421, 7422, 7410, 7411, 2500);
  const now = bars.at(-1).closeTimeMs + 30000;
  const args = { evaluationTimeMs: now, bars5m: bars.map((b) => ({ time: b.startMs / 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })),
    engine26LocationCandidate: { candidateId: "c1", zoneId: "z1", entryZoneLow: 7405, entryZoneHigh: 7440 }, currentPrice: 7411 };
  const a = buildEngine4V8(args, { env: {}, readArchiveFn: () => [] });
  const b = buildEngine4V8({ ...args, engine3Direction: "LONG", v7: { direction: "LONG" } }, { env: {}, readArchiveFn: () => [] });
  assert.equal(JSON.stringify({ ...a.output, evaluatedAt: 0 }), JSON.stringify({ ...b.output, evaluatedAt: 0 }));
  assert.equal(a.output.readsEngine3Direction, false);
});

test("gate: v8 confirms only in the same visit, fresh and healthy; BUYERS -> LONG, SELLERS -> SHORT", () => {
  const now = Date.parse("2026-12-02T15:10:00Z");
  const v8 = { ok: true, health: { ok: true }, evaluatedAt: new Date(now).toISOString(), state: "SELLERS_CONFIRMED", side: "SELLERS", visitId: "z|t1" };
  const v7 = { visit: { visitId: "z|t1" } };
  const ok = engine4ConfirmFromV8({ v8, v7, evaluationTimeMs: now });
  assert.equal(ok.confirmed, true); assert.equal(ok.direction, "SHORT");
  assert.ok(engine4ConfirmFromV8({ v8, v7: { visit: { visitId: "z|t2" } }, evaluationTimeMs: now }).blockers.includes("ENGINE4_V8_VISIT_NOT_V7_VISIT"));
  assert.ok(engine4ConfirmFromV8({ v8: { ...v8, side: null, state: "SELLERS_DEVELOPING" }, v7, evaluationTimeMs: now }).blockers.includes("ENGINE4_V8_NOT_CONFIRMED"));
  assert.ok(engine4ConfirmFromV8({ v8, v7, evaluationTimeMs: now + 10 * MIN }).blockers.includes("ENGINE4_V8_STALE"));
  assert.ok(engine4ConfirmFromV8({ v8: { ...v8, health: { ok: false } }, v7, evaluationTimeMs: now }).blockers.includes("ENGINE4_V8_UNHEALTHY"));
  assert.ok(engine4ConfirmFromV8({ v8: null, v7, evaluationTimeMs: now }).blockers.includes("ENGINE4_V8_MISSING"));
});

test("gate for the cycle reads engine4V8 (not the v2 stand-in) and blocks when it is missing", () => {
  assert.equal(ENGINE3_V7_LIVE_CONFIG.engine4Source, "v8");
  const now = Date.now();
  const g = buildEngine3V7LiveGateForCycle({ confluence: { context: { reaction: { engine3V7: { direction: "SHORT", visit: { visitId: "a" } } }, volume: {} } }, evaluationTimeMs: now });
  assert.equal(g.approved, false);
  assert.ok(g.blockers.includes("ENGINE4_V8_MISSING"));
  assert.equal(g.engine4.source, "engine4.v8");
});

// ---- owner §8 buffer: Engine 4 v8 uses the same approach-side buffer as Engine 3 v7 (added on rebase onto #539) ----
test("v8 location uses the v7 approach-side buffer: approach side from completed 10m closes, far side not widened", () => {
  resetEngine4V8TodCache();
  // 6-pt zone 7400-7406 -> buffer 2.0 pts (owner min). Price came down from above (10m closes above 7408).
  const cand = { candidateId: "c6", zoneId: "z6", entryZone: { low: 7400, high: 7406 } };
  const t10 = T0 - 30 * 10 * MIN;
  const bars10m = Array.from({ length: 12 }, (_, i) => ({ time: (t10 + i * 10 * MIN) / 1000, open: 7412, high: 7413, low: 7410, close: 7411, volume: 500 }));
  const now = T0 + 30000;
  const b5 = base(20, T0 - 20 * FIVE).map((b) => ({ time: b.startMs / 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }));
  const near = buildEngine4V8({ evaluationTimeMs: now, bars5m: b5, bars10m, engine26LocationCandidate: cand, currentPrice: 7407.5 }, { env: {}, readArchiveFn: () => [] });
  assert.equal(near.output.zone.band, 2);
  assert.equal(near.output.bufferSide, "ABOVE");
  assert.equal(near.output.visitActive, true, "1.5 pts above the top on the approach side is at the zone");
  resetEngine4V8TodCache();
  const far = buildEngine4V8({ evaluationTimeMs: now, bars5m: b5, bars10m, engine26LocationCandidate: cand, currentPrice: 7398.5 }, { env: {}, readArchiveFn: () => [] });
  assert.equal(far.output.visitActive, false, "1.5 pts below the far edge is outside");
});

// ---- owner context rules (claude/ENGINE4_CONTEXT_RULES.md): named reads, both sides (mirror) ----
import { namedReads } from "../logic/engine4/v8/verdict.js";
import { readWaveContext } from "../logic/engine4/v8/context.js";

const ZONE = { low: 7420, high: 7445, midline: 7432.5, band: 3.75 };
const P0 = 7432.5; // mirror axis = midline, so the mirrored zone is the same zone
const mirrorBar = (b) => ({ ...b, open: 2 * P0 - b.open, close: 2 * P0 - b.close, high: 2 * P0 - b.low, low: 2 * P0 - b.high });
const flip = { BUYERS: "SELLERS", SELLERS: "BUYERS" };
// quiet bars below the midline inside the zone, then the scenario bars
function scen(extra) {
  const bars = [];
  for (let i = 0; i < 20; i++) { const s = T0 + i * FIVE; bars.push({ startMs: s, closeTimeMs: s + FIVE, open: 7428, high: 7430, low: 7426, close: 7428, volume: 1000 }); } // doji: no side
  for (const [o, h, l, c, v] of extra) add(bars, o, h, l, c, v);
  return bars;
}
function runScen(bars) {
  return updateVerdict({ visit: { active: true, visitId: "z|v", startedAtMs: bars[0].startMs }, bars5m: bars, zone: ZONE, config: cfg }).view;
}
function bothSides(name, extra, check) {
  test(`${name} (sellers side and mirrored buyers side)`, () => {
    check(runScen(scen(extra)), "SELLERS");
    check(runScen(scen(extra).map(mirrorBar)), "BUYERS");
  });
}

bothSides("NOT_AGAINST: light pushes into the midline that fail -> not against the defenders",
  [[7429, 7433, 7428, 7430, 700], [7430, 7433.5, 7429, 7430.5, 650]],
  (v, side) => { assert.equal(v.read, `NOT_AGAINST_${side}`); assert.equal(v.readSide, side); assert.equal(v.side, null); });

bothSides("ABSORPTION: heavy volume pokes through the midline and closes back -> the defenders",
  [[7429, 7436, 7428, 7430, 4000]],
  (v, side) => { assert.equal(v.read, `ABSORPTION_${side}`); assert.equal(v.readSide, side); });

bothSides("TRAP: a heavy break above the zone that closes back inside within 2 bars -> the other side",
  [[7440, 7452, 7439, 7450, 3000], [7450, 7451, 7438, 7440, 1500]],
  (v, side) => { assert.equal(v.named.trap?.side, side); });

bothSides("WEAK BREAK: a light-volume break of the edge is flagged and never confirms the break side",
  [[7442, 7449, 7441, 7448, 600], [7448, 7450, 7446, 7449, 600]],
  (v, side) => { assert.ok(v.named.weakBreak); assert.equal(v.named.weakBreak.breakSide, flip[side]); assert.notEqual(v.side, flip[side]); });

test("CLIMAX: extreme volume after an extended move is flagged as exhaustion, both sides", () => {
  const up = scen([[7428, 7432, 7427, 7431, 1000], [7431, 7436, 7430, 7435, 1000], [7435, 7440, 7434, 7439, 1000], [7439, 7444, 7438, 7443, 1000], [7443, 7448, 7442, 7447, 1000], [7447, 7452, 7446, 7451, 5000]]);
  const v = runScen(up);
  assert.equal(v.named.climax?.exhaustedSide, "BUYERS");
  assert.equal(runScen(up.map(mirrorBar)).named.climax?.exhaustedSide, "SELLERS");
});

test("A++ early flag: an early read only 'fits the wave end' when Engine 22 expects that side next at this zone", () => {
  const bars = scen([[7429, 7433, 7428, 7430, 700], [7430, 7433.5, 7429, 7430.5, 650]]);
  const fit = updateVerdict({ visit: { active: true, visitId: "z|v", startedAtMs: bars[0].startMs }, bars5m: bars, zone: ZONE, config: cfg,
    wave: { available: true, waveEndNearZone: true, expectedNextSide: "SELLERS", summary: "Submicro: wave B ending" } }).view;
  assert.deepEqual(fit.early, { side: "SELLERS", fitsWaveEnd: true });
  assert.match(fit.reason, /wave B ending/);
  const noFit = updateVerdict({ visit: { active: true, visitId: "z|v", startedAtMs: bars[0].startMs }, bars5m: bars, zone: ZONE, config: cfg,
    wave: { available: true, waveEndNearZone: true, expectedNextSide: "BUYERS", summary: "x" } }).view;
  assert.equal(noFit.early.fitsWaveEnd, false);
});

test("Submicro missing or broken: volume is read alone and the reason says so", () => {
  const w = readWaveContext({ engine22WaveStrategy: null, zone: ZONE, now: Date.now() });
  assert.equal(w.available, false);
  assert.match(w.summary, /volume read alone/);
  const broken = readWaveContext({ engine22WaveStrategy: { currentWavelength: { ownerNov29LowerDegree: { submicro: { ownerCountStatus: "INVALIDATED_CONFIRMED" } } } }, zone: ZONE, now: Date.now() });
  assert.equal(broken.countHealth, "BROKEN_WAITING_FOR_OWNER");
});

test("gate early A++ rule is OFF by default; when ON, A++ + early same-side read confirms, an opposite CONFIRMED always blocks", () => {
  const now = Date.parse("2026-12-02T15:10:00Z");
  const base8 = { ok: true, health: { ok: true }, evaluatedAt: new Date(now).toISOString(), visitId: "z|t1" };
  const v7 = { direction: "SHORT", grade: "A++", visit: { visitId: "z|t1" } };
  const early = { ...base8, side: null, read: "NOT_AGAINST_SELLERS", early: { side: "SELLERS", fitsWaveEnd: true } };
  assert.equal(engine4ConfirmFromV8({ v8: early, v7, evaluationTimeMs: now }).confirmed, false);
  const ON = { ...ENGINE3_V7_LIVE_CONFIG, engine4EarlyGoAplusplus: true };
  const ok = engine4ConfirmFromV8({ v8: early, v7, evaluationTimeMs: now, config: ON });
  assert.equal(ok.confirmed, true); assert.equal(ok.mode, "EARLY_APLUSPLUS"); assert.equal(ok.direction, "SHORT");
  assert.equal(engine4ConfirmFromV8({ v8: early, v7: { ...v7, grade: "A" }, evaluationTimeMs: now, config: ON }).confirmed, false);
  // the early read must fit the Engine 22 wave end at this zone (default)
  assert.equal(engine4ConfirmFromV8({ v8: { ...early, early: { side: "SELLERS", fitsWaveEnd: false } }, v7, evaluationTimeMs: now, config: ON }).confirmed, false);
  const opp = engine4ConfirmFromV8({ v8: { ...base8, side: "BUYERS", early: { side: "SELLERS" } }, v7, evaluationTimeMs: now, config: ON });
  assert.equal(opp.confirmed, false); assert.ok(opp.blockers.includes("ENGINE4_V8_OPPOSITE_CONFIRMED"));
});

test("owner Submicro card: (2) C down into the zone = sellers' move, buyers expected next, wave end at the zone", () => {
  const Z = { low: 7325.25, high: 7364.25, band: 5.85 };
  const submicro = { activeWave: "W2", direction: "DOWN", stage: "W2_DOWN_DEVELOPING_NOT_COMPLETE", ownerCountStatus: "CURRENT",
    abc: { a: { start: 7432, end: 7392.75 }, b: { price: 7422.5 }, c: { status: "IN_PROGRESS" } }, killRule: { price: 7318 }, hardLimit: { price: 7318 },
    levels: [{ ratio: 0.382, price: 7388.5, status: "TOUCHED", touchedAt: "2026-12-04T02:20:00.000Z" }, { ratio: 0.618, price: 7361.5, status: "TOUCHED", touchedAt: "2026-12-04T02:30:00.000Z" }, { ratio: 0.786, price: 7342.5, status: "WATCH" }] };
  const w = readWaveContext({ engine22WaveStrategy: { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro } } }, zone: Z, now: Date.now() });
  assert.equal(w.available, true);
  assert.equal(w.wave, "(2) C"); assert.equal(w.phase, "CORRECTION");
  assert.equal(w.moveSide, "SELLERS"); assert.equal(w.expectedNextSide, "BUYERS");
  assert.equal(w.waveEndNearZone, true); assert.equal(w.waveEndPrice, 7342.5);
  assert.equal(w.killPrice, 7318);
  assert.match(w.summary, /next: buyers/);
  const imp = readWaveContext({ engine22WaveStrategy: { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: { ...submicro, activeWave: "W3", direction: "UP", levels: [] } } } }, zone: Z, now: Date.now() });
  assert.equal(imp.phase, "IMPULSE"); assert.equal(imp.expectedNextSide, "BUYERS"); assert.equal(imp.waveEndNearZone, false);
  const bad = readWaveContext({ engine22WaveStrategy: { currentWavelength: { ownerNov29LowerDegree: { submicro: { ...submicro, ownerCountStatus: "INVALIDATED_CONFIRMED" } } } }, zone: Z, now: Date.now() });
  assert.equal(bad.available, false); assert.equal(bad.countHealth, "BROKEN_WAITING_FOR_OWNER");
});

import { readLiquidityContext } from "../logic/engine4/v8/liquidity.js";
test("Engine 18 liquidity: sellers heading into a BIG midline defended by buyers = hard to break (context only)", () => {
  const now = Date.parse("2026-12-04T03:00:00Z");
  const Z = { low: 7325.25, high: 7364.25, midline: 7344.75, band: 5.85 };
  const feed = { asOfMs: now - 30000, zones: [{ zone: { low: 7325.25, high: 7364.25, midline: 7344.75 }, sizeClass: "BIG", levels: {
    TOP: { price: 7364.25, e4: { defendingSide: "SELLERS", status: "UNTESTED" } },
    MIDLINE: { price: 7344.75, e4: { defendingSide: "BUYERS", status: "UNTESTED" }, vote: "DEFENDED" },
    BOTTOM: { price: 7325.25, e4: { defendingSide: "BUYERS", status: "UNTESTED" } } } }] };
  const l = readLiquidityContext({ feed, zone: Z, price: 7350, moveSide: "SELLERS", now });
  assert.equal(l.available, true); assert.equal(l.sizeClass, "BIG");
  assert.equal(l.ahead.level, "MIDLINE"); assert.equal(l.ahead.price, 7344.75);
  assert.equal(l.tough, true); assert.match(l.summary, /hard for sellers to break/);
  assert.equal(readLiquidityContext({ feed: { ...feed, zones: [{ ...feed.zones[0], sizeClass: "NORMAL" }] }, zone: Z, price: 7350, moveSide: "SELLERS", now }).tough, false);
  assert.equal(readLiquidityContext({ feed: { ...feed, asOfMs: now - 10 * 60000 }, zone: Z, price: 7350, moveSide: "SELLERS", now }).reason, "ENGINE18_FEED_STALE");
  assert.equal(readLiquidityContext({ feed: null, zone: Z, price: 7350, moveSide: "SELLERS", now }).available, false);
});

test("Engine 18 votes fail closed: unknown value = not read, and FAILING / unknown never 'hard to break'", () => {
  const now = Date.parse("2026-12-04T03:00:00Z");
  const Z = { low: 7325.25, high: 7364.25, midline: 7344.75, band: 5.85 };
  const mk = (vote) => ({ asOfMs: now - 30000, zones: [{ zone: { low: 7325.25, high: 7364.25 }, sizeClass: "BIG", levels: {
    TOP: { price: 7364.25, vote: "DISTRIBUTION_RECLAIMED" }, MIDLINE: { price: 7344.75, e4: { defendingSide: "BUYERS" }, vote } } }] });
  const a = readLiquidityContext({ feed: mk("FAILING"), zone: Z, price: 7350, moveSide: "SELLERS", now });
  assert.equal(a.tough, false);
  const top = a.levels.find((l) => l.level === "UPPER_EDGE");
  assert.equal(top.vote, null); assert.equal(top.engine18Read, false); assert.equal(top.voteRaw, "DISTRIBUTION_RECLAIMED");
  const b = readLiquidityContext({ feed: mk("SOMETHING_NEW"), zone: Z, price: 7350, moveSide: "SELLERS", now });
  assert.equal(b.tough, false); assert.match(b.summary, /Engine 18 not read/);
  assert.equal(readLiquidityContext({ feed: mk("DEFENDED"), zone: Z, price: 7350, moveSide: "SELLERS", now }).tough, true);
});

test("Engine 22 proposes an alternate count (expectation CANCELLED) = count broken, no next side, volume alone", () => {
  const submicro = { activeWave: "W2", direction: "DOWN", ownerCountStatus: "CURRENT", transitionState: "PROPOSED_PENDING_OWNER",
    killRule: { price: 7318 }, hardLimit: { price: 7318 }, levels: [] };
  const ws = { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro } } };
  const w = readWaveContext({ engine22WaveStrategy: ws, zone: { low: 7325.25, high: 7364.25, band: 5.85 }, now: Date.now() });
  assert.equal(w.countHealth, "BROKEN_WAITING_FOR_OWNER"); assert.equal(w.expectedNextSide, null); assert.equal(w.available, false);
  assert.match(w.summary, /count broken \(engine22 count broken alternate proposed\)/);
});

import { segmentAt, marketClock } from "../logic/engine4/v8/marketClock.js";
test("market clock: Sunday open, overnight, pre-market, regular (07:30 AZ in winter, 06:30 AZ in summer), post-close, halt, weekend", () => {
  const at = (iso) => segmentAt(Date.parse(iso));
  assert.equal(at("2026-12-06T22:59:00Z"), "CLOSED");       // Sun 15:59 AZ
  assert.equal(at("2026-12-06T23:00:00Z"), "SUNDAY_OPEN");  // Sun 16:00 AZ = 18:00 NY
  assert.equal(at("2026-12-07T05:00:00Z"), "OVERNIGHT");    // Mon 00:00 NY
  assert.equal(at("2026-12-07T13:00:00Z"), "PREMARKET");    // 08:00 NY = 06:00 AZ
  assert.equal(at("2026-12-07T14:29:00Z"), "PREMARKET");
  assert.equal(at("2026-12-07T14:30:00Z"), "REGULAR");      // 09:30 NY = 07:30 AZ (winter)
  assert.equal(at("2026-07-06T13:30:00Z"), "REGULAR");      // 09:30 EDT = 06:30 AZ (summer)
  assert.equal(at("2026-12-07T21:00:00Z"), "POST_CLOSE");   // 16:00 NY = 14:00 AZ
  assert.equal(at("2026-12-07T22:00:00Z"), "HALT");         // 17:00 NY = 15:00 AZ
  assert.equal(at("2026-12-07T23:00:00Z"), "OVERNIGHT");    // 18:00 NY = 16:00 AZ (weeknight reopen)
  assert.equal(at("2026-12-11T22:00:00Z"), "CLOSED");       // Fri 17:00 NY
  const c = marketClock(Date.parse("2026-12-07T14:00:00Z"));
  assert.equal(c.esOpen, true); assert.equal(c.regularOpen, false); assert.equal(c.next.segment, "REGULAR"); assert.match(c.text, /07:30 AZ/);
});

test("TOD_PRIMARY: Sunday-open bars are judged against the same time on past sessions, never against Friday's day session", () => {
  const MIN = 60000, mk = (ms, v, close, o, h, l) => ({ startMs: ms, closeTimeMs: ms + 5 * MIN, open: o ?? close - 1, high: h ?? close + 0.5, low: l ?? close - 3, close, volume: v });
  // history: 5 prior weeknight sessions, 18:05 NY slot ~800 contracts
  const hist = [];
  for (const d of ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]) hist.push({ time: Date.parse(`${d}T23:05:00Z`) / 1000, volume: 800 });
  const todTable = buildTodTable(hist);
  // Friday day-session bars (huge), then the Sunday 18:00/18:05 NY bars (light but normal for the time)
  const bars = [];
  let t = Date.parse("2026-12-04T19:20:00Z");
  for (let k = 0; k < 20; k++, t += 5 * MIN) bars.push(mk(t, 20000, 7300 + (k % 2)));
  bars.push(mk(Date.parse("2026-12-06T23:00:00Z"), 1700, 7302, 7300, 7303, 7296));
  bars.push(mk(Date.parse("2026-12-06T23:05:00Z"), 1541, 7310, 7302, 7311, 7299.75));
  const r = readBar({ bars, i: bars.length - 1, zone: null, todTable });
  assert.ok(r.relVol20 < 0.2, "the old 20-bar measure calls it tiny");
  assert.equal(r.volBasis, "WEEKDAY_SLOT_UNTIL_ENOUGH_SUNDAYS");
  assert.ok(r.relVol > 1.9 && r.relVol < 1.95);
  assert.equal(r.side, "BUYERS"); assert.equal(r.qualifies, true);
});

test("twoSidedMode ALTERNATING: 2 adjacent same-side bars after the other side's last = CONFIRMED (no 3-bar window wait)", () => {
  const MIN = 60000, t0 = Date.parse("2026-12-07T19:50:00Z");
  const zone = { low: 7186, high: 7226, midline: 7206, band: 6 };
  // seller bar, then two buyer bars (all heavy): WINDOW = TWO_SIDED, ALTERNATING = BUYERS_CONFIRMED on the 2nd buyer bar
  const mk = (k, o, h, l, c, v) => ({ startMs: t0 + k * 5 * MIN, closeTimeMs: t0 + (k + 1) * 5 * MIN, open: o, high: h, low: l, close: c, volume: v });
  const bars = [];
  for (let k = 0; k < 20; k++) bars.push(mk(k, 7215, 7217, 7213, 7215 + (k % 2 ? 0.5 : -0.5), 1000));
  bars.push(mk(20, 7215, 7215.25, 7209.5, 7210.5, 3000));   // sellers, heavy
  bars.push(mk(21, 7210.75, 7218.5, 7209.75, 7216.5, 3000)); // buyers, heavy
  bars.push(mk(22, 7216.75, 7222, 7215, 7220.75, 3000));    // buyers, heavy
  const visit = { active: true, visitId: "V", startedAtMs: bars[20].startMs - 1 };
  const run = (mode) => updateVerdict({ prior: null, visit, bars5m: bars, zone, todTable: null, config: { ...ENGINE4_V8_CONFIG, volumeRule: "DUAL_20BAR_AND_TOD_FLOOR", twoSidedMode: mode, confirmHold: "ONE_BAR_CANCELS" } }).view;
  assert.equal(run("WINDOW").state, "TWO_SIDED");
  const alt = run("ALTERNATING");
  assert.equal(alt.state, "BUYERS_CONFIRMED");
  // alternating sides B,S,B = TWO_SIDED, and the newest bar is still bar 1 of its side
  const alt2 = [...bars.slice(0, 20), mk(20, 7215, 7218, 7214.5, 7217.75, 3000), mk(21, 7217.5, 7218, 7212, 7212.5, 3000), mk(22, 7212.5, 7219, 7212, 7218.5, 3000)];
  const v2 = updateVerdict({ prior: null, visit: { ...visit, startedAtMs: alt2[20].startMs - 1 }, bars5m: alt2, zone, todTable: null, config: { ...ENGINE4_V8_CONFIG, volumeRule: "DUAL_20BAR_AND_TOD_FLOOR", twoSidedMode: "ALTERNATING", confirmHold: "ONE_BAR_CANCELS" } }).view;
  assert.equal(v2.state, "TWO_SIDED");
});

test("confirmHold TWO_TO_END: one opposite bar = being tested, two = the other side takes over; 60-min refreshable limit", () => {
  // Regular session (10:50 ET start) so the 1.0x regular-hours level applies; after hours has its own test below.
  const MIN = 60000, t0 = Date.parse("2026-12-07T15:50:00Z");
  const zone = { low: 7186, high: 7226, midline: 7206, band: 6 };
  const mk = (k, o, h, l, c, v) => ({ startMs: t0 + k * 5 * MIN, closeTimeMs: t0 + (k + 1) * 5 * MIN, open: o, high: h, low: l, close: c, volume: v });
  const base = []; for (let k = 0; k < 20; k++) base.push(mk(k, 7215, 7217, 7213, 7215 + (k % 2 ? 0.5 : -0.5), 1000));
  const B = (k) => mk(k, 7214, 7220, 7213.5, 7219.5, 3000), S = (k) => mk(k, 7219, 7219.5, 7213, 7213.5, 3000), Q = (k) => mk(k, 7216, 7216.5, 7215.5, 7216, 1000);
  const cfg = { ...ENGINE4_V8_CONFIG, volumeRule: "DUAL_20BAR_AND_TOD_FLOOR", twoSidedMode: "ALTERNATING", confirmHold: "TWO_TO_END" };
  const run = (tail, c = cfg) => updateVerdict({ prior: null, visit: { active: true, visitId: "V", startedAtMs: tail[0].startMs - 1 }, bars5m: [...base, ...tail], zone, todTable: null, config: c }).view;
  const tested = run([B(20), B(21), S(22)]);
  assert.equal(tested.state, "BUYERS_CONFIRMED"); assert.equal(tested.beingTestedBy, "SELLERS");
  assert.equal(run([B(20), B(21), S(22)], { ...cfg, confirmHold: "ONE_BAR_CANCELS" }).state, "SELLERS_DEVELOPING");
  assert.equal(run([B(20), B(21), S(22), mk(23, 7213.5, 7214, 7208, 7208.5, 3000)]).state, "SELLERS_CONFIRMED");
  assert.equal(run([B(20), B(21), S(22), Q(23)]).beingTestedBy, null);
  // 60 minutes with no new buyers bar (12 bars of normal-but-sideless volume) = expired
  const flat = []; for (let k = 22; k < 34; k++) flat.push(mk(k, 7216, 7216.5, 7215.5, 7216, 1000));
  assert.equal(run([B(20), B(21), ...flat]).state, "WATCHING");
});

import { engine4Engine26VisitEnabled, engine26VisitForZone, useEngine26Visit } from "../logic/engine4/v8/engine26Visit.js";
test("Engine 26 visit: Engine 4 takes Engine 26's visit id + start (switch default OFF), sticky over a one-cycle dropout", () => {
  const loc = { zones: [{ id: "z1", lo: 6988, hi: 7034, visitId: "E26V-dac0", visitStartedAt: "2026-12-11T02:50:00.000Z", approachSide: "ABOVE" }] };
  const zone = { low: 6988, high: 7034 };
  const e26 = engine26VisitForZone(loc, zone);
  assert.deepEqual(e26, { visitId: "E26V-dac0", startedAtMs: Date.parse("2026-12-11T02:50:00.000Z"), approachSide: "ABOVE" });
  assert.equal(engine26VisitForZone(loc, { low: 7186, high: 7226 }), null);
  const own = { active: true, visitId: "6988|7034|2026-12-11T01:26:00.000Z", startedAtMs: Date.parse("2026-12-11T01:26:00.000Z") };
  const a = useEngine26Visit(own, e26);
  assert.equal(a.view.visitId, "E26V-dac0"); assert.equal(a.view.startedAtMs, e26.startedAtMs); assert.equal(a.source, "ENGINE26_VISIT");
  const blip = useEngine26Visit(own, null, a.link);
  assert.equal(blip.view.visitId, "E26V-dac0"); assert.equal(blip.source, "ENGINE26_VISIT_HELD");
  assert.equal(useEngine26Visit({ ...own, visitId: "NEW" }, null, a.link).view.visitId, "NEW");
  assert.equal(engine4Engine26VisitEnabled({}), false);
  assert.equal(engine4Engine26VisitEnabled({ ENGINE4_V8_ENGINE26_VISIT_ENABLED: "yes" }), true);
});

test("end to end: with the switch ON, Engine 4's published visitId is Engine 26's, so Engine 6's visit check passes against the new Engine 3", () => {
  resetEngine4V8TodCache();
  const cand = { candidateId: "c6", zoneId: "z6", entryZone: { low: 7400, high: 7406 } };
  const t10 = T0 - 30 * 10 * MIN;
  const bars10m = Array.from({ length: 12 }, (_, i) => ({ time: (t10 + i * 10 * MIN) / 1000, open: 7412, high: 7413, low: 7410, close: 7411, volume: 500 }));
  const now = T0 + 30000;
  const b5 = base(20, T0 - 20 * FIVE).map((b) => ({ time: b.startMs / 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }));
  const engine26Location = { zones: [{ id: "z6", lo: 7400, hi: 7406, visitId: "E26V-test", visitStartedAt: new Date(T0 - 15 * MIN).toISOString(), approachSide: "ABOVE" }] };
  const args = { evaluationTimeMs: now, bars5m: b5, bars10m, engine26LocationCandidate: cand, currentPrice: 7403, engine26Location };
  const off = buildEngine4V8(args, { env: {}, readArchiveFn: () => [] });
  assert.notEqual(off.output.visitId, "E26V-test");
  resetEngine4V8TodCache();
  const on = buildEngine4V8(args, { env: { ENGINE4_V8_ENGINE26_VISIT_ENABLED: "yes" }, readArchiveFn: () => [] });
  assert.equal(on.output.visitId, "E26V-test");
  assert.equal(on.output.visitSource, "ENGINE26_VISIT");
  assert.equal(on.output.visitStartedAt, new Date(T0 - 15 * MIN).toISOString());
  assert.equal(on.nextState.engine26VisitLink.visitId, "E26V-test");
});

test("record publishes the last completed 5m bars of the visit (side, volume vs normal, counted or not) for the card", () => {
  const MIN = 60000, t0 = Date.parse("2026-12-11T18:00:00Z");
  const zone = { low: 7082, high: 7130, midline: 7106, band: 7.2 };
  const mk = (k, o, h, l, c, v) => ({ startMs: t0 + k * 5 * MIN, closeTimeMs: t0 + (k + 1) * 5 * MIN, open: o, high: h, low: l, close: c, volume: v });
  const bars = []; for (let k = 0; k < 20; k++) bars.push(mk(k, 7110, 7112, 7108, 7110 + (k % 2 ? 0.5 : -0.5), 1000));
  bars.push(mk(20, 7110, 7110.5, 7101, 7101.5, 1500), mk(21, 7101.5, 7102, 7096, 7096.5, 1500));
  const v = updateVerdict({ prior: null, visit: { active: true, visitId: "V", startedAtMs: bars[20].startMs }, bars5m: bars, zone, todTable: null,
    config: { ...ENGINE4_V8_CONFIG, volumeRule: "DUAL_20BAR_AND_TOD_FLOOR" } }).view;
  assert.equal(v.recentBars.length, 2);
  assert.deepEqual(v.recentBars.map((b) => [b.side, b.qualifies]), [["SELLERS", true], ["SELLERS", true]]);
  assert.ok(v.recentBars[0].relVol >= 1);
});

import { minRelVolFor, readBar as readBarAH } from "../logic/engine4/v8/volumeRead.js";

test("after hours a bar needs 1.3x normal; the regular session keeps 1.0x (owner Dec 18)", () => {
  const at = (iso) => Date.parse(iso);
  assert.equal(minRelVolFor(at("2026-12-17T07:00:00Z")), 1.3);  // 00:00 AZ overnight
  assert.equal(minRelVolFor(at("2026-12-13T23:05:00Z")), 1.3);  // Sunday open
  assert.equal(minRelVolFor(at("2026-12-15T13:45:00Z")), 1.3);  // pre-market 08:45 ET
  assert.equal(minRelVolFor(at("2026-12-15T21:15:00Z")), 1.3);  // post-close 16:15 ET
  assert.equal(minRelVolFor(at("2026-12-15T15:00:00Z")), 1.0);  // regular 10:00 ET
  const MIN = 60000;
  const mkBars = (t0, lastVol) => {
    const b = []; for (let k = 0; k < 20; k++) b.push({ startMs: t0 + k * 5 * MIN, closeTimeMs: t0 + (k + 1) * 5 * MIN, open: 7100, high: 7102, low: 7098, close: 7100 + (k % 2 ? 0.5 : -0.5), volume: 1000 });
    b.push({ startMs: t0 + 20 * 5 * MIN, closeTimeMs: t0 + 21 * 5 * MIN, open: 7100, high: 7104, low: 7099.5, close: 7103.5, volume: lastVol });
    return b;
  };
  const cfg = { ...ENGINE4_V8_CONFIG, volumeRule: "MEDIAN20_ONLY" };
  // Dec 17 00:00 AZ style: 1.11x after hours no longer counts; 1.62x does
  const night = Date.parse("2026-12-17T05:20:00Z");
  assert.equal(readBarAH({ bars: mkBars(night, 1110), i: 20, config: cfg }).qualifies, false);
  assert.equal(readBarAH({ bars: mkBars(night, 1620), i: 20, config: cfg }).qualifies, true);
  assert.equal(readBarAH({ bars: mkBars(night, 1110), i: 20, config: cfg }).minRelVol, 1.3);
  // same 1.11x in the regular session still counts
  const day = Date.parse("2026-12-15T15:00:00Z");
  assert.equal(readBarAH({ bars: mkBars(day, 1110), i: 20, config: cfg }).qualifies, true);
});
