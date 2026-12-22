// Engine 29 ES Active Move v3 (issue #937) — SHADOW ONLY. Synthetic data only.
// Every arrow of the owner rule sheet docs/engine29/rules/ES_ACTIVE_MOVE_V3.md,
// the box never stretching, no lookahead, and memory restoring after a restart.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  resolveEngine29EsActiveMoveV3,
  runActiveMoveV3Machine,
  activeMoveV3MemoryFromCard,
  tryFormBox,
  normal30mRange,
  roundNumbersNearBox,
  ACTIVE_MOVE_V3_COLOURS,
  ACTIVE_MOVE_V3_STATES,
  ENGINE29_ACTIVE_MOVE_V3_SCHEMA,
  ENGINE29_ACTIVE_MOVE_V3_MEMORY_SCHEMA,
} from "../logic/engine29/v3/esActiveMoveV3.js";
import { readEngine29ActiveMoveV3Memory, writeEngine29ActiveMoveV3Memory } from "../logic/engine29/v3/activeMoveV3Store.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { persistEngine29ActiveMoveV3Memory } from "../jobs/updateEngine29CrossMarketStress.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIN = 60 * 1000;
const M10 = 10 * MIN;
const M30 = 30 * MIN;
// Globex session open Tue Dec 8 2026 18:00 ET = 23:00Z (synthetic date).
const S = Date.parse("2026-12-08T23:00:00Z");
const always = () => true;
const iso = (t) => new Date(t).toISOString();

const k = (i, o, h, l, c) => ({ time: S + i * M10, open: o, high: h, low: l, close: c });

// The scripted session (comments = the arrow each bar should fire).
const TEN = [
  k(0, 7005, 7010, 7001, 7004),
  k(1, 7004, 7009, 7000, 7006),
  k(2, 7006, 7008, 7002, 7003),
  k(3, 7003, 7009, 7001, 7007), // 8: box 7000-7010 (width 10 <= 2 x 10)
  k(4, 7007, 7012, 7004, 7006), // rejection at the top, box does not stretch
  k(5, 7006, 7008, 6998, 7003), // rejection at the bottom
  k(6, 7003, 7015, 7003, 7014), // 1: BREAKOUT_UP (edge 7010)
  k(7, 7014, 7020, 7013, 7019),
  k(8, 7019, 7024, 7018, 7023), // 30m (bars 6-8) closes 7023 -> 2: TRENDING_UP
  k(9, 7023, 7031, 7025, 7030), // best 7031 (21 pts from the edge)
  k(10, 7030, 7030, 7017, 7018), // gave back 13 > 10.5 -> 5: FADING
  k(11, 7018, 7033, 7018, 7032), // close 7032 > best 7031 -> 7: TRENDING_UP
  k(12, 7034, 7040, 7034, 7037),
  k(13, 7037, 7039, 7035, 7036),
  k(14, 7036, 7040, 7034, 7038),
  k(15, 7038, 7039, 7034, 7035), // 6: new box 7034-7040 -> NEGOTIATING
  k(16, 7035, 7043, 7035, 7042), // 1: BREAKOUT_UP (edge 7040, close 2 pts past = margin)
  k(17, 7041, 7041, 7036, 7038), // 3: FAILED_BREAKOUT (box kept)
  k(18, 7038, 7041, 7035, 7036), // rejection at the top while FAILED
  k(19, 7036, 7039, 7035, 7037),
  k(20, 7037, 7039, 7035, 7036), // 4: 3 candles -> NEGOTIATING (same box)
  k(21, 7036, 7036, 7029, 7030), // 1: BREAKOUT_DOWN (edge 7034)
  k(22, 7030, 7031, 7025, 7026),
  k(23, 7026, 7027, 7023, 7024), // 30m (21-23) closes 7024 -> 2: TRENDING_DOWN
  k(24, 7024, 7031, 7024, 7030), // gave back 7 > 5.5 -> 5: FADING
];

// 30m bars: 24 quiet bars (range 10) before the session, then the 10m bars in threes.
function thirtyFrom(ten) {
  const out = [];
  for (let j = 24; j >= 1; j -= 1) out.push({ time: S - j * M30, open: 7000, high: 7010, low: 7000, close: 7005 });
  for (let j = 0; j * 3 + 2 < ten.length; j += 1) {
    const g = ten.slice(j * 3, j * 3 + 3);
    out.push({ time: S + j * M30, open: g[0].open, high: Math.max(...g.map((b) => b.high)), low: Math.min(...g.map((b) => b.low)), close: g[2].close });
  }
  return out;
}
const THIRTY = thirtyFrom(TEN);
const endOf = (i) => S + (i + 1) * M10; // close time of 10m bar i

const card = (now, extra = {}) =>
  resolveEngine29EsActiveMoveV3({ bars10m: TEN, bars30m: THIRTY, contract: "ESH7", now, sessionOpen: always, ...extra });

test("every arrow of the sheet fires in order on the scripted session", () => {
  const c = card(endOf(24) + MIN);
  const seq = c.transitions.map((t) => `${t.rule}:${t.from}>${t.to}`);
  assert.deepEqual(seq, [
    "8:NO_BOX_YET>NEGOTIATING",
    "1:NEGOTIATING>BREAKOUT_UP",
    "2:BREAKOUT_UP>TRENDING_UP",
    "5:TRENDING_UP>FADING",
    "7:FADING>TRENDING_UP",
    "6:TRENDING_UP>NEGOTIATING",
    "1:NEGOTIATING>BREAKOUT_UP",
    "3:BREAKOUT_UP>FAILED_BREAKOUT",
    "4:FAILED_BREAKOUT>NEGOTIATING",
    "1:NEGOTIATING>BREAKOUT_DOWN",
    "2:BREAKOUT_DOWN>TRENDING_DOWN",
    "5:TRENDING_DOWN>FADING",
  ]);
  // each transition is keyed to the finished bar that decided it
  assert.equal(c.transitions[0].at, iso(endOf(3)));
  assert.equal(c.transitions[2].timeframe, "30m");
  assert.equal(c.transitions[2].at, iso(endOf(8)));
  assert.equal(c.state, "FADING");
  assert.equal(c.colour, "yellow");
  assert.equal(c.move.direction, "DOWN");
  assert.equal(c.move.boxEdge, 7034);
  assert.equal(c.move.best, 7023);
  assert.equal(c.move.pointsFromEdgeToBest, 11);
  assert.equal(c.move.pointsNow, 4);
});

test("arrow 8: NO_BOX_YET (gray) before the first box; never a guessed box", () => {
  const c = card(endOf(2) + MIN);
  assert.equal(c.state, "NO_BOX_YET");
  assert.equal(c.colour, "gray");
  assert.equal(c.box, null);
});

test("box: 4 overlapping candles, edges = their high / low, never stretches; rejections counted", () => {
  const c = card(endOf(5) + MIN);
  assert.equal(c.state, "NEGOTIATING");
  assert.equal(c.colour, "yellow");
  assert.deepEqual([c.box.low, c.box.high], [7000, 7010]);
  assert.equal(c.box.formedAt, iso(endOf(3)));
  assert.deepEqual(c.box.formedFromBars, [0, 1, 2, 3].map((i) => iso(S + i * M10)));
  assert.equal(c.box.rejections.high, 1);
  assert.equal(c.box.rejections.low, 1);
  assert.equal(c.box.normal30mRange, 10);
  assert.equal(c.box.widthLimit, 20);
  assert.equal(c.box.heldMinutes, 20);
  // 7,000 is inside the box
  assert.deepEqual(c.box.roundNumbers.map((r) => [r.level, r.inBox]), [[7000, true]]);
  // the box after the wicks is still exactly 7000-7010 (later states too)
  const later = card(endOf(9) + MIN);
  assert.deepEqual([later.box.low, later.box.high], [7000, 7010]);
});

test("box needs all four to share a price and the width rule", () => {
  const n = 10;
  const mk = (rows) => rows.map(([h, l], i) => ({ time: S + i * M10, high: h, low: l }));
  assert.ok(tryFormBox(mk([[7010, 7000], [7009, 7001], [7008, 7002], [7009, 7001]]), n));
  // the 4th candle does not reach the common range of the others
  assert.equal(tryFormBox(mk([[7010, 7000], [7009, 7001], [7008, 7002], [7020, 7012]]), n), null);
  // overlapping but wider than 2 x normal 30m (width 21 > 20)
  assert.equal(tryFormBox(mk([[7021, 7005], [7010, 7000], [7008, 7002], [7009, 7001]]), n), null);
  // exactly 2 x is allowed ("no wider than")
  assert.ok(tryFormBox(mk([[7020, 7005], [7010, 7000], [7008, 7002], [7009, 7001]]), n));
});

test("normal 30m candle = average of the last 24 finished 30m bars; fewer = no box", () => {
  assert.equal(normal30mRange(THIRTY, S), 10);
  assert.equal(normal30mRange(THIRTY.slice(1), S), null);
  // 22 bars before the session + 1 finished in it = 23 at the 4th candle's close: no box
  const c = resolveEngine29EsActiveMoveV3({ bars10m: TEN, bars30m: THIRTY.slice(2), contract: "ESH7", now: endOf(3) + MIN, sessionOpen: always });
  assert.equal(c.state, "NO_BOX_YET");
});

test("arrow 1 then no 30m confirmation yet: BREAKOUT_UP (green), not confirmed", () => {
  const c = card(endOf(6) + MIN);
  assert.equal(c.state, "BREAKOUT_UP");
  assert.equal(c.colour, "green");
  assert.equal(c.move.boxEdge, 7010);
  assert.equal(c.move.confirmedBy30mAt, null);
  const t = card(endOf(8) + MIN);
  assert.equal(t.state, "TRENDING_UP");
  assert.equal(t.move.confirmedBy30mAt, iso(endOf(8)));
  assert.equal(t.move.best, 7024);
  assert.equal(t.move.pointsFromEdgeToBest, 14);
  assert.equal(t.move.pointsNow, 13);
});

test("arrow 3: FAILED_BREAKOUT keeps the box; arrow 4 after 3 finished 10m candles", () => {
  const f = card(endOf(17) + MIN);
  assert.equal(f.state, "FAILED_BREAKOUT");
  assert.equal(f.colour, "yellow");
  assert.deepEqual([f.box.low, f.box.high], [7034, 7040]);
  assert.equal(f.failed.direction, "UP");
  assert.equal(card(endOf(19) + MIN).state, "FAILED_BREAKOUT");
  const n = card(endOf(20) + MIN);
  assert.equal(n.state, "NEGOTIATING");
  assert.deepEqual([n.box.low, n.box.high], [7034, 7040]);
  assert.equal(n.box.rejections.high, 1); // the bar-18 wick while FAILED
});

test("arrow 6: a new box during a move uses only candles after the breakout candle", () => {
  // Breakout candle that overlaps the 3 candles before it: no instant new box.
  const ten = [
    k(0, 7005, 7010, 7001, 7004), k(1, 7004, 7009, 7000, 7006), k(2, 7006, 7008, 7002, 7003), k(3, 7003, 7009, 7001, 7007),
    k(4, 7007, 7009, 7004, 7008), k(5, 7008, 7009, 7005, 7008), k(6, 7008, 7013, 7006, 7012),
  ];
  const c = resolveEngine29EsActiveMoveV3({ bars10m: ten, bars30m: thirtyFrom(ten), contract: "ESH7", now: S + 7 * M10 + MIN, sessionOpen: always });
  assert.equal(c.state, "BREAKOUT_UP");
});

test("no lookahead: a forming bar and future bars change nothing", () => {
  const now = endOf(9) + MIN;
  const base = card(now);
  const forming = { time: S + 10 * M10, open: 7030, high: 7100, low: 6900, close: 6950 };
  const future = TEN.slice(10).concat(forming);
  const withMore = resolveEngine29EsActiveMoveV3({ bars10m: [...TEN.slice(0, 10), ...future], bars30m: thirtyFrom(TEN.concat([forming])), contract: "ESH7", now, sessionOpen: always });
  assert.deepEqual(JSON.parse(JSON.stringify(withMore)), JSON.parse(JSON.stringify(base)));
  // a 30m bar is applied only at its own close: at the close of bar 7 the 30m (6-8) is not used
  assert.equal(card(endOf(7) + MIN).state, "BREAKOUT_UP");
});

test("restart: memory saved to its own file restores the machine; build-by-build = one rebuild", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29amv3-"));
  const file = path.join(dir, "mem.json");
  let last = null;
  for (let i = 0; i < TEN.length; i += 1) {
    const now = endOf(i) + 2 * MIN;
    const c = card(now, { priorMemory: readEngine29ActiveMoveV3Memory(file) });
    if (i > 0) assert.equal(c.recovery, null, `memory used at bar ${i}`);
    assert.equal(persistEngine29ActiveMoveV3Memory(c, (m) => writeEngine29ActiveMoveV3Memory(m, file)).written, true);
    last = c;
  }
  const mem = readEngine29ActiveMoveV3Memory(file);
  assert.equal(mem.schema, ENGINE29_ACTIVE_MOVE_V3_MEMORY_SCHEMA);
  const rebuilt = card(endOf(24) + 2 * MIN);
  assert.equal(rebuilt.recovery.rebuiltFromSessionBars, true);
  assert.deepEqual(rebuilt.transitions, last.transitions);
  assert.equal(rebuilt.state, last.state);
  // file lost mid-session: same answer, labelled
  fs.rmSync(file);
  const lost = card(endOf(24) + 2 * MIN, { priorMemory: readEngine29ActiveMoveV3Memory(file) });
  assert.equal(lost.recovery.why, "NO_MEMORY");
  assert.deepEqual(lost.transitions, last.transitions);
  // memory from another contract or from the future is not used
  assert.equal(card(endOf(24) + 2 * MIN, { priorMemory: { ...mem, contract: "ESZ6" } }).recovery.why, "CONTRACT_CHANGED");
  assert.equal(card(endOf(10) + 2 * MIN, { priorMemory: mem }).recovery.why, "MEMORY_FROM_THE_FUTURE");
  // unreadable file = no memory
  fs.writeFileSync(file, "{not json");
  assert.equal(readEngine29ActiveMoveV3Memory(file), null);
});

test("the memory is never in the published JSON", () => {
  const c = card(endOf(24) + MIN);
  assert.ok(activeMoveV3MemoryFromCard(c));
  assert.equal(JSON.stringify(c).includes("\"machine\""), false);
  assert.equal(Object.keys(c).includes("_memory"), false);
});

test("arrow 8 at a new Globex session: the machine restarts in NO_BOX_YET", () => {
  const nextSession = S + 24 * 60 * MIN; // next 18:00 ET
  const prior = activeMoveV3MemoryFromCard(card(endOf(24) + MIN));
  const c = resolveEngine29EsActiveMoveV3({ bars10m: TEN, bars30m: THIRTY, contract: "ESH7", now: nextSession + 2 * MIN, priorMemory: prior, sessionOpen: always });
  // no bar of the new session yet (and the old ones are long gone) -> NO_DATA shown, machine restarted
  assert.equal(c.state, "NO_DATA");
  assert.equal(c.machineState, "NO_BOX_YET");
  assert.equal(c.box, null);
  assert.equal(c.recovery.why, "NEW_SESSION");
  assert.deepEqual(c.transitions, []);
});

test("CLOSED and NO_DATA are gray and keep the machine state underneath", () => {
  const closed = card(endOf(24) + MIN, { sessionOpen: () => ({ open: false }) });
  assert.equal(closed.state, "CLOSED");
  assert.equal(closed.colour, "gray");
  assert.equal(closed.machineState, "FADING");
  const stale = card(endOf(24) + 25 * MIN);
  assert.equal(stale.state, "NO_DATA");
  assert.equal(stale.reason, "STALE_10M_BARS");
  assert.equal(stale.machineState, "FADING");
  const none = resolveEngine29EsActiveMoveV3({ bars10m: [], bars30m: [], contract: "ESH7", now: S, sessionOpen: always });
  assert.equal(none.state, "NO_DATA");
  const noContract = resolveEngine29EsActiveMoveV3({ bars10m: TEN, bars30m: THIRTY, contract: null, now: endOf(5), sessionOpen: always });
  assert.equal(noContract.reason, "CONTRACT_UNKNOWN");
});

test("colours follow the sheet; no trade words anywhere on the card", () => {
  assert.deepEqual(ACTIVE_MOVE_V3_COLOURS, {
    NO_BOX_YET: "gray", NEGOTIATING: "yellow", BREAKOUT_UP: "green", BREAKOUT_DOWN: "red", TRENDING_UP: "green",
    TRENDING_DOWN: "red", FADING: "yellow", FAILED_BREAKOUT: "yellow", CLOSED: "gray", NO_DATA: "gray",
  });
  assert.deepEqual(Object.keys(ACTIVE_MOVE_V3_STATES).sort(), Object.keys(ACTIVE_MOVE_V3_COLOURS).sort());
  for (let i = 0; i < TEN.length; i += 1) {
    const c = card(endOf(i) + MIN);
    assert.equal(c.colour, ACTIVE_MOVE_V3_COLOURS[c.state]);
    assert.doesNotMatch(JSON.stringify(c), /\b(buy|sell|long|short|GO)\b/i);
  }
});

test("round numbers: any 100-level inside the box or within 15 pts", () => {
  assert.deepEqual(roundNumbersNearBox({ low: 6990, high: 7018 }).map((r) => r.level), [7000]);
  assert.deepEqual(roundNumbersNearBox({ low: 7016, high: 7040 }), []); // 7,000 is 16 pts away
  assert.deepEqual(roundNumbersNearBox({ low: 7014, high: 7040 }).map((r) => [r.level, r.inBox, r.ptsOutside]), [[7000, false, 14]]);
  assert.deepEqual(roundNumbersNearBox({ low: 7088, high: 7095 }).map((r) => r.level), [7100]);
});

test("built from scratch: no old move / Parent / range / v1 tactical code is imported", () => {
  const src = fs.readFileSync(path.join(__dirname, "../logic/engine29/v3/esActiveMoveV3.js"), "utf8");
  const imports = src.split("\n").filter((l) => l.startsWith("import "));
  for (const bad of ["buildEsActiveMove", "resolveDirectionalMoveParent", "rangeDetector", "tacticalCharacter", "activeMoveStore"]) {
    assert.equal(imports.some((l) => l.includes(bad)), false, bad);
  }
});

test("pure machine: same bars twice give the same transitions", () => {
  const a = runActiveMoveV3Machine({ bars10m: TEN, bars30m: THIRTY, sessionStart: S, now: endOf(24) });
  const b = runActiveMoveV3Machine({ bars10m: TEN, bars30m: THIRTY, sessionStart: S, now: endOf(24) });
  assert.deepEqual(a, b);
});

// ---------- lane isolation + job ----------

const NOW = Date.parse("2026-12-10T15:03:00Z");
const buildArgs = (deps = {}, extra = {}) => ({
  now: NOW,
  marketDataBundle: { symbols: {}, summary: {} },
  structureBundle: { symbols: {} },
  groupBundle: { groups: {}, summary: {} },
  moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT", stale: false, reason: "NO_ACTIVE_PARENT_AND_NO_QUALIFIED_30M_CANDIDATE" } },
  engine25Participation: { available: false },
  deps: {
    buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP", dataQuality: { tenMinuteAvailable: true } }),
    buildSqueezeV2Observation: async () => ({ available: false }),
    readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }),
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESZ6", bars: [] }), readSnapshot: () => null }),
    loadStocksV2: async () => ({ loaded: false, reason: "TEST", readings: [] }),
    ...deps,
  },
  ...extra,
});

test("lane isolation: a throwing v3 lane never breaks the build or changes v1 / the old card", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs());
  const broken = await buildEngine29CrossMarketStress(buildArgs({ buildActiveMoveV3: () => { throw new Error("boom"); } }));
  assert.equal(healthy.marketCharacter.vnext.cards.activeMoveV3.schema, ENGINE29_ACTIVE_MOVE_V3_SCHEMA);
  const v3 = broken.marketCharacter.vnext.cards.activeMoveV3;
  assert.equal(v3.available, false);
  assert.equal(v3.unavailableReason, "LANE_BUILD_ERROR");
  assert.equal(v3.lane, "vnextActiveMoveV3");
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  assert.deepEqual(broken.marketCharacter.vnext.cards.activeMove, healthy.marketCharacter.vnext.cards.activeMove);
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.equal(persistEngine29ActiveMoveV3Memory(v3, () => { throw new Error("must not write"); }).reason, "CARD_UNAVAILABLE_MEMORY_HELD");
});

test("the build passes the prior v3 memory to the lane", async () => {
  let seen = null;
  const prior = { schema: ENGINE29_ACTIVE_MOVE_V3_MEMORY_SCHEMA, contract: "ESH7" };
  await buildEngine29CrossMarketStress(buildArgs({ buildActiveMoveV3: (a) => { seen = a; return { schema: ENGINE29_ACTIVE_MOVE_V3_SCHEMA }; } }, { priorActiveMoveV3: prior }));
  assert.equal(seen.priorMemory, prior);
  assert.ok(Array.isArray(seen.bars10m));
  assert.ok(Array.isArray(seen.bars30m));
});

test("persist: a write error never throws", () => {
  const c = card(endOf(5) + MIN);
  assert.deepEqual(persistEngine29ActiveMoveV3Memory(c, () => {}), { written: true });
  assert.deepEqual(persistEngine29ActiveMoveV3Memory(c, () => { throw new Error("disk full"); }), { written: false, reason: "WRITE_FAILED" });
  assert.deepEqual(persistEngine29ActiveMoveV3Memory(null, () => {}), { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" });
});

test("arrow 1 margin (owner Dec 22 2026): close must be max(2 pts, 10% of box width) past the edge", () => {
  const base = [
    k(0, 7005, 7010, 7001, 7004), k(1, 7004, 7009, 7000, 7006), k(2, 7006, 7008, 7002, 7003), k(3, 7003, 7009, 7001, 7007),
  ]; // box 7000-7010, width 10 -> margin max(2, 1) = 2
  const run = (bar) => {
    const ten = [...base, bar];
    return resolveEngine29EsActiveMoveV3({ bars10m: ten, bars30m: thirtyFrom(ten), contract: "ESH7", now: S + 5 * M10 + MIN, sessionOpen: always });
  };
  // 1.75 pts past the top: stays NEGOTIATING, box does not move
  const n = run(k(4, 7007, 7012, 7006, 7011.75));
  assert.equal(n.state, "NEGOTIATING");
  assert.deepEqual([n.box.low, n.box.high], [7000, 7010]);
  // exactly 2 pts past: BREAKOUT_UP
  assert.equal(run(k(4, 7007, 7013, 7006, 7012)).state, "BREAKOUT_UP");
  // 1.75 below the bottom: NEGOTIATING; 2 below: BREAKOUT_DOWN
  assert.equal(run(k(4, 7003, 7004, 6997, 6998.25)).state, "NEGOTIATING");
  assert.equal(run(k(4, 7003, 7004, 6997, 6998)).state, "BREAKOUT_DOWN");
});

test("breakoutMarginPts: 10% of a wide box beats 2 pts", async () => {
  const { breakoutMarginPts } = await import("../logic/engine29/v3/esActiveMoveV3.js");
  assert.equal(breakoutMarginPts({ low: 7000, high: 7010 }), 2);
  assert.equal(breakoutMarginPts({ low: 7000, high: 7030 }), 3);
});

test("arrow 9 (owner Dec 22 2026): FADING or FAILED_BREAKOUT breaks the other way past the other edge", () => {
  const base = [
    k(0, 7005, 7010, 7001, 7004), k(1, 7004, 7009, 7000, 7006), k(2, 7006, 7008, 7002, 7003), k(3, 7003, 7009, 7001, 7007),
  ]; // box 7000-7010, margin 2
  const run = (extra) => {
    const ten = [...base, ...extra];
    return resolveEngine29EsActiveMoveV3({ bars10m: ten, bars30m: thirtyFrom(ten), contract: "ESH7", now: S + ten.length * M10 + MIN, sessionOpen: always });
  };
  // FAILED_BREAKOUT (up failed) -> close 2 below the bottom -> BREAKOUT_DOWN, same box
  const f = run([k(4, 7007, 7014, 7006, 7013), k(5, 7013, 7013, 7004, 7005), k(6, 7005, 7006, 6996, 6998)]);
  assert.equal(f.state, "BREAKOUT_DOWN");
  assert.deepEqual([f.box.low, f.box.high], [7000, 7010]);
  assert.equal(f.transitions.at(-1).rule, 9);
  // ... but 1.75 below stays FAILED_BREAKOUT
  assert.equal(run([k(4, 7007, 7014, 7006, 7013), k(5, 7013, 7013, 7004, 7005), k(6, 7005, 7006, 6997, 6998.25)]).state, "FAILED_BREAKOUT");
  // FADING (up move gave back > half, still above the box) -> close 2 below the bottom -> BREAKOUT_DOWN
  const g = run([k(4, 7007, 7014, 7006, 7013), k(5, 7013, 7030, 7013, 7028), k(6, 7028, 7028, 7012, 7013), k(7, 7013, 7013, 6996, 6998)]);
  assert.equal(g.transitions.find((x) => x.to === "FADING") != null, true);
  assert.equal(g.state, "BREAKOUT_DOWN");
  assert.equal(g.transitions.at(-1).rule, 9);
});
