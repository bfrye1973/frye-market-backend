// Strategies S1: AMD cycle research detector (accumulation -> sweep -> FVG -> distribution).
// Synthetic fixtures only (no market data). Research only: no Engine 6 permission, no trade instruction.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectAmdCyclesV1, sessionOf, AMD_CONFIG, AMD_EVENT_TYPES, confluenceTags } from "../logic/strategies/amd/detectAmdCyclesV1.js";
import { summarizeAmdReplay } from "../logic/strategies/amd/summarizeAmdReplayV1.js";
import { runReplay, loadReplayRootBars } from "../jobs/replayAmdCycleV1.js";
import { extractWaveReadState, buildWaveReadInputsResponse, EVENT_TYPES, SAFETY, MAX_RESPONSE_BYTES, ES_ROLL_WINDOWS } from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import { atrSeries, normalizeBars } from "../logic/strategies/amd/detectAmdCyclesV1.js";

const T0 = Date.parse("2026-11-30T15:00:00Z"); // 09:00 CT (RTH)
const M = 600000;
const mk = (rows, t0 = T0) => rows.map(([o, h, l, c], i) => ({ time: (t0 + i * M) / 1000, open: o, high: h, low: l, close: c }));
// 20 warm-up bars trending down (no accumulation), 7 range bars 4995-5005, then the scenario tail.
const WARMUP = Array.from({ length: 20 }, (_, k) => { const m = 5130 - 6 * k; return [m + 3, m + 6, m - 6, m - 3]; });
const RANGE = Array.from({ length: 7 }, (_, k) => (k % 2 ? [5002, 5003, 4995, 4999] : [5000, 5005, 4997, 5002]));
const BULL_TAIL = [
  [5000, 5002, 4993, 4999], // sweep below 4995, closes back inside (reclaim on the sweep bar)
  [4999, 5013, 4998, 5012], // displacement: body 13
  [5012, 5014, 5008, 5013], // bar 3: low 5008 > bar 1 high 5002 -> FVG 5002-5008
  [5013, 5012.5, 5007, 5010], // retest (low 5007 <= FVG high 5008)
  [5010, 5016.5, 5009, 5016], // expanding (close > FVG high); X1000 5015 hit
  [5016, 5022, 5015, 5021], // X1272 5017.75, X1618 5021.25 hit -> COMPLETE
];
const bull = () => mk([...WARMUP, ...RANGE, ...BULL_TAIL]);
const mirror = bars => bars.map(b => ({ time: b.time, open: 10000 - b.open, high: 10000 - b.low, low: 10000 - b.high, close: 10000 - b.close }));
const SWEEP_I = WARMUP.length + RANGE.length;
const closeIso = i => new Date(T0 + (i + 1) * M).toISOString();

test("bullish cycle: accumulation -> sweep -> FVG -> retest -> expansion -> targets, levels on 0.25 ticks", () => {
  const r = detectAmdCyclesV1({ bars: bull() });
  assert.equal(r.ranges.length >= 1, true);
  const rg = r.ranges[0];
  assert.deepEqual([rg.low, rg.high, rg.mid, rg.session], [4995, 5005, 5000, "RTH"]);
  assert.ok(rg.bars >= 6);
  assert.equal(r.setups.length, 1);
  const st = r.setups[0];
  assert.deepEqual([st.direction, st.session, st.state, st.endReason], ["BULLISH", "RTH", "COMPLETE", "ALL_TARGETS_HIT"]);
  assert.deepEqual([st.sweep.side, st.sweep.extreme, st.sweep.reclaimBars, st.sweep.reclaimUtc], ["LOW", 4993, 0, closeIso(SWEEP_I)]);
  assert.deepEqual([st.fvg.low, st.fvg.high, st.fvg.ce, st.fvg.structureBreak, st.fvg.formedUtc], [5002, 5008, 5005, "RANGE_HIGH", closeIso(SWEEP_I + 2)]);
  assert.deepEqual(st.targets.map(t => [t.key, t.price]), [["OPPOSITE_EDGE", 5005], ["X1000", 5015], ["X1272", 5017.75], ["X1618", 5021.25]]);
  assert.equal(st.targets[0].hit.beforeFvg, true); // the edge was taken by the displacement bar
  assert.equal(st.targets[1].hit.beforeFvg, false);
  assert.equal(st.retestUtc, closeIso(SWEEP_I + 3));
  assert.equal(st.expandingUtc, closeIso(SWEEP_I + 4));
  const types = r.events.map(e => e.type);
  assert.deepEqual([...new Set(types)], ["AMD_ACCUMULATION", "AMD_SWEEP", "AMD_FVG", "AMD_TARGET_HIT", "AMD_RETEST"]);
  for (const t of st.targets) assert.equal(t.price % 0.25, 0);
  assert.deepEqual([r.researchOnly, r.noPermissionCreated, r.noExecution, r.noTradeInstruction], [true, true, true, true]);
  assert.ok(r.events.every(e => AMD_EVENT_TYPES.includes(e.type) && typeof e.id === "string" && e.researchOnly === true));
  assert.equal(new Set(r.events.map(e => e.id)).size, r.events.length); // stable, unique ids
});

test("bearish cycle is the exact mirror image", () => {
  const r = detectAmdCyclesV1({ bars: mirror(bull()) });
  const st = r.setups[0];
  assert.deepEqual([st.direction, st.state, st.sweep.side, st.sweep.extreme], ["BEARISH", "COMPLETE", "HIGH", 5007]);
  assert.deepEqual([st.fvg.low, st.fvg.high, st.fvg.ce, st.fvg.structureBreak], [4992, 4998, 4995, "RANGE_LOW"]);
  assert.deepEqual(st.targets.map(t => t.price), [4995, 4985, 4982.25, 4978.75]);
});

test("a close outside the range for more than 2 bars is a break, not a sweep (no setup)", () => {
  const tail = [[5000, 5002, 4990, 4991], [4991, 4992, 4985, 4986], [4986, 4988, 4980, 4982], [4982, 4984, 4978, 4980]];
  const r = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...tail]) });
  assert.equal(r.setups.length, 0);
  assert.equal(r.ranges[0].state, "ENDED");
  assert.equal(r.ranges[0].sides.LOW.state, "FAILED");
});

test("reclaim within 2 closed bars after the sweep bar is allowed; the third is too late", () => {
  const ok = [[5000, 5001, 4993, 4994], [4994, 4996, 4992, 4993], [4993, 4999, 4992, 4998]];
  const r = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...ok]) });
  assert.deepEqual([r.setups.length, r.setups[0].sweep.reclaimBars, r.setups[0].sweep.extreme], [1, 2, 4992]);
  const late = [[5000, 5001, 4993, 4994], [4994, 4996, 4992, 4993], [4993, 4994, 4991, 4992], [4992, 4999, 4991, 4998]];
  assert.equal(detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...late]) }).setups.length, 0);
});

test("invalidation: a close beyond the sweep extreme; the FVG closed through against the move", () => {
  const beyond = [[5000, 5002, 4993, 4999], [4999, 5000, 4990, 4992]];
  const a = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...beyond]) }).setups[0];
  assert.deepEqual([a.state, a.endReason], ["INVALIDATED", "CLOSE_BEYOND_SWEEP_EXTREME"]);
  const through = [...BULL_TAIL.slice(0, 3), [5013, 5013, 5000, 5001]];
  const r = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...through]) });
  assert.deepEqual([r.setups[0].state, r.setups[0].endReason], ["INVALIDATED", "FVG_CLOSED_THROUGH"]);
  assert.ok(r.events.some(e => e.type === "AMD_INVALIDATED" && e.direction === "BULLISH" && e.reason === "FVG_CLOSED_THROUGH"));
  // The same bar closes back inside after the displacement wicked above the range: that is a HIGH-side sweep.
  assert.deepEqual(r.setups.map(x => x.direction), ["BULLISH", "BEARISH"]);
});

test("manipulation leg: a further wick before the FVG moves the sweep extreme (first value kept)", () => {
  const tail = [[5000, 5002, 4993, 4999], [4999, 5001, 4991, 4998], ...BULL_TAIL.slice(1)];
  const st = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...tail]) }).setups[0];
  assert.deepEqual([st.sweep.extremeAtReclaim, st.sweep.extreme], [4993, 4991]);
});

test("FVG rules: displacement body >= 1.0 x ATR, same direction, and no FVG across a data gap", () => {
  const small = [[5000, 5002, 4993, 4999], [5004, 5009, 5003, 5006], [5006, 5012, 5008.5, 5011]]; // body 2
  assert.equal(detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...small]) }).setups[0].fvg, null);
  const bars = bull();
  const gapped = bars.map((b, i) => (i >= SWEEP_I + 2 ? { ...b, time: b.time + 3600 } : b)); // 1 h halt before bar 3
  assert.equal(detectAmdCyclesV1({ bars: gapped }).setups[0].fvg, null);
  assert.equal(detectAmdCyclesV1({ bars }).setups[0].fvg.low, 5002);
});

test("no lookahead: a bar counts only once closed, and every prefix run agrees with the full run", () => {
  const bars = bull();
  const full = detectAmdCyclesV1({ bars });
  for (let i = SWEEP_I - 2; i < bars.length; i++) {
    const asOfMs = T0 + (i + 1) * M; // bar i has just closed
    const p = detectAmdCyclesV1({ bars, asOfMs });
    assert.deepEqual(p.events, full.events.filter(e => e.ms <= asOfMs));
    assert.equal(p.lastClosedBarUtc, new Date(T0 + i * M).toISOString());
    // 1 ms earlier, bar i is still forming and must be ignored.
    assert.equal(detectAmdCyclesV1({ bars, asOfMs: asOfMs - 1 }).barsUsed, i);
  }
  // The FVG is not visible at the close of the displacement bar (bar 3 not closed yet).
  assert.equal(detectAmdCyclesV1({ bars, asOfMs: T0 + (SWEEP_I + 2) * M }).setups[0].fvg, null);
});

test("session tags: OVERNIGHT 17:00-08:30 Chicago (DST-aware), else RTH", () => {
  assert.equal(sessionOf(Date.parse("2026-11-30T14:20:00Z")), "OVERNIGHT"); // 08:20 CST
  assert.equal(sessionOf(Date.parse("2026-11-30T14:30:00Z")), "RTH"); // 08:30 CST
  assert.equal(sessionOf(Date.parse("2026-11-30T22:50:00Z")), "RTH"); // 16:50 CST
  assert.equal(sessionOf(Date.parse("2026-11-30T23:00:00Z")), "OVERNIGHT"); // 17:00 CST
  assert.equal(sessionOf(Date.parse("2026-07-13T13:30:00Z")), "RTH"); // 08:30 CDT
  const night = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...BULL_TAIL], Date.parse("2026-12-01T02:00:00Z")) });
  assert.equal(night.setups[0].session, "OVERNIGHT");
});

test("confluence tags never gate; zone tolerance 15% on the approach side; Fib within 3; Engine 18 UNAVAILABLE", () => {
  const zone = { status: "OK", active: true, zoneId: "z", low: 4980, high: 4990, midline: 4985 }; // width 10 -> 1.5 pt
  const fibLevels = { micro: { levels: [{ key: "e618", price: 4995.5 }], retracementLevels: [{ key: "r500", price: 4970 }] }, note: "x" };
  const r = detectAmdCyclesV1({ bars: bull(), context: { engine26Zone: zone, fibLevels, engine18: { status: "UNAVAILABLE" } } });
  const c = r.setups[0].sweep.confluence;
  assert.deepEqual([c.engine26Zone.status, c.engine22Fib.status, c.engine18.status, c.contextAsOfRead], ["NONE_NEAR", "TAGGED", "UNAVAILABLE", true]);
  // Engine 18: only a sweep or absorption state at the level counts, not a plain touch.
  const e18 = lines => confluenceTags({ side: "LOW", extreme: 4993, sweepHigh: 5002, sweepLow: 4993 }, { engine18: { status: "OK", mapLines: lines } }).engine18.status;
  assert.equal(e18([{ price: 4994, state: "APPROACHING" }]), "NONE_NEAR");
  assert.equal(e18([{ price: 4994, state: "SWEPT_AND_HELD" }]), "TAGGED");
  assert.equal(e18([{ price: 4994, state: "PENETRATED", absorbed: true }]), "TAGGED");
  assert.deepEqual(c.engine22Fib.levels.map(l => [l.key, l.distance]), [["e618", 2.5]]);
  // Same setup with no context at all: identical states and levels (tags only).
  const bare = detectAmdCyclesV1({ bars: bull() });
  const strip = s => ({ ...s, sweep: { ...s.sweep, confluence: null } });
  assert.deepEqual(r.setups.map(strip), bare.setups.map(strip));
  // Approach side: a LOW sweep at 4991.5 comes from above -> within zone high + 1.5.
  assert.equal(confluenceTags({ side: "LOW", extreme: 4991.5, sweepHigh: 4999, sweepLow: 4991.5 }, { engine26Zone: zone }).engine26Zone.touch, "WITHIN_TOLERANCE");
  assert.equal(confluenceTags({ side: "LOW", extreme: 4991.75, sweepHigh: 4999, sweepLow: 4991.75 }, { engine26Zone: zone }).engine26Zone.status, "NONE_NEAR");
  // ... but not below the zone low (that is the far side for a LOW sweep).
  assert.equal(confluenceTags({ side: "HIGH", extreme: 4978.5, sweepHigh: 4978.5, sweepLow: 4970 }, { engine26Zone: zone }).engine26Zone.touch, "WITHIN_TOLERANCE");
  assert.equal(confluenceTags({ side: "LOW", extreme: 4978.5, sweepHigh: 4978.5, sweepLow: 4970 }, { engine26Zone: zone }).engine26Zone.status, "NONE_NEAR");
  assert.equal(confluenceTags({ side: "LOW", extreme: 4985, sweepHigh: 4999, sweepLow: 4985 }, { engine26Zone: { ...zone, active: false } }).engine26Zone.status, "NO_ACTIVE_ZONE");
});

test("thresholds are the owner's v1 starting values", () => {
  assert.deepEqual([AMD_CONFIG.minAccumulationBars, AMD_CONFIG.maxRangeAtr, AMD_CONFIG.atrPeriod, AMD_CONFIG.sweepMinTicks, AMD_CONFIG.reclaimMaxBars,
    AMD_CONFIG.displacementBodyAtr, AMD_CONFIG.confluencePoints, AMD_CONFIG.zoneTolerancePct, AMD_CONFIG.targetRatios], [6, 1, 14, 1, 2, 1, 3, 0.15, [1, 1.272, 1.618]]);
  assert.ok(Object.isFrozen(AMD_CONFIG));
});

test("replay summary: counts with sample sizes, after-FVG hits, MFE/MAE; replay-root loader", () => {
  const bars = [...bull(), ...mirror(mk([...WARMUP, ...RANGE, ...BULL_TAIL], T0 + 40 * M))];
  const [{ summary: s }] = runReplay({ bars, maxRangeAtrList: [1] });
  assert.equal(s.all.sweeps, 2);
  assert.equal(s.all.fvgSetups, 2);
  assert.equal(s.all.smallSample, true);
  assert.deepEqual(Object.keys(s.byDirectionSession).sort(), ["BEARISH/OVERNIGHT", "BULLISH/RTH"]);
  assert.deepEqual([s.all.targets.OPPOSITE_EDGE.hitBeforeFvg, s.all.targets.X1000.hitAfterFvg, s.all.targets.X1000.openAtFvg], [2, 2, 2]);
  assert.equal(s.all.retested, 2);
  const row = s.rows.find(x => x.direction === "BULLISH");
  // From the FVG bar close 5013: best high 5022 (+9), worst low 5007 (-6).
  assert.deepEqual([row.mfe, row.mae, row.zoneTag], [9, 6, "UNAVAILABLE"]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "amd-root-"));
  try {
    fs.mkdirSync(path.join(dir, "2026-11-30"));
    const b = bull();
    fs.writeFileSync(path.join(dir, "2026-11-30", "0900.json"), JSON.stringify({ emaPosture: { tenMinute: { completedBars: b.slice(0, 20) } } }));
    fs.writeFileSync(path.join(dir, "2026-11-30", "1200.json"), JSON.stringify({ marketMeter: { layers: { emaPosture: { tenMinute: { bars: b.slice(10) } } } } }));
    assert.equal(loadReplayRootBars(dir).length, b.length);
    assert.equal(summarizeAmdReplay(detectAmdCyclesV1({ bars: loadReplayRootBars(dir) }), b).all.fvgSetups, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- wave-read-inputs amdCycle section ----------
const snapshotWith = (bars, now) => ({ ok: true, symbol: "ES", now: new Date(now).toISOString(), emaPosture: { tenMinute: { bars } },
  strategies: { "intraday_scalp@10m": { engine22WaveStrategy: { currentWavelength: { currentPrice: 5020 } } } } });

test("wave-read-inputs: amdCycle section and AMD_* events (research only, stable ids, observable at bar close)", () => {
  const bars = bull();
  const now = T0 + bars.length * M;
  const st = extractWaveReadState({ snapshot: snapshotWith(bars, now), ownerAnchors: null });
  const r = buildWaveReadInputsResponse(st, { nowMs: now, since: new Date(T0).toISOString() });
  const a = r.amdCycle;
  assert.deepEqual([a.status, a.researchOnly, a.noPermissionCreated, a.noTradeInstruction, a.barsWithoutOpen], ["OK", true, true, true, 0]);
  assert.equal(a.rules.maxRangeAtr, 1);
  assert.deepEqual(a.recent.map(x => [x.direction, x.state]), [["BULLISH", "COMPLETE"]]);
  for (const t of AMD_EVENT_TYPES) assert.ok(EVENT_TYPES.includes(t));
  const amd = r.events.filter(e => e.type.startsWith("AMD_"));
  assert.deepEqual([...new Set(amd.map(e => e.type))], ["AMD_ACCUMULATION", "AMD_SWEEP", "AMD_FVG", "AMD_TARGET_HIT", "AMD_RETEST"]);
  assert.equal(amd.find(e => e.type === "AMD_FVG").time, closeIso(SWEEP_I + 2));
  assert.deepEqual([r.researchOnly, r.noPermissionCreated, r.engine6ApprovalUnchanged], [SAFETY.researchOnly, true, true]);
  // Cursor: a second read with the returned cursor delivers nothing new.
  const again = buildWaveReadInputsResponse(st, { nowMs: now, cursor: r.cursor.nextCursor });
  assert.equal(again.events.filter(e => e.type.startsWith("AMD_")).length, 0);
});

test("wave-read-inputs: amdCycle fails soft (no bars -> UNAVAILABLE; missing opens are counted, never guessed)", () => {
  const now = T0 + 60 * M;
  const none = buildWaveReadInputsResponse(extractWaveReadState({ snapshot: snapshotWith([], now), ownerAnchors: null }), { nowMs: now });
  assert.deepEqual([none.status, none.amdCycle.status, none.amdCycle.reason], ["OK", "UNAVAILABLE", "NO_CLOSED_10M_BARS_IN_SNAPSHOT"]);
  const noOpen = bull().map(({ open, ...b }) => b);
  const r = buildWaveReadInputsResponse(extractWaveReadState({ snapshot: snapshotWith(noOpen, T0 + noOpen.length * M), ownerAnchors: null }), { nowMs: now });
  assert.equal(r.amdCycle.barsWithoutOpen, noOpen.length);
  assert.equal(r.amdCycle.recent.length + r.amdCycle.active.length, 1);
  assert.ok([...r.amdCycle.recent, ...r.amdCycle.active].every(s => s.fvg === null)); // no body -> no displacement claimed
});

// ---------- review fixes (#500 PASS WITH FIXES) ----------
test("M1: a data gap ends the active range (GAP_INTERRUPTED); a wick after the halt is not a sweep of the old range", () => {
  const bars = mk([...WARMUP, ...RANGE]);
  const after = mk([[5000, 5002, 4993, 4999], ...BULL_TAIL.slice(1)], T0 + (bars.length + 6) * M); // 1 h halt
  const r = detectAmdCyclesV1({ bars: [...bars, ...after] });
  assert.equal(r.ranges[0].state, "GAP_INTERRUPTED");
  // Knowable only when the first bar after the halt closes (review of e702d36); the last bar before the gap is kept.
  const reopenClose = new Date(T0 + (bars.length + 7) * M).toISOString();
  assert.equal(r.ranges[0].endedUtc, reopenClose);
  assert.equal(r.ranges[0].lastBarBeforeGapUtc, closeIso(bars.length - 1));
  assert.equal(r.setups.length, 0);
  // A cut inside the halt still shows the range as not ended; the full run's end is later than the cut.
  for (const cut of [T0 + (bars.length + 1) * M, T0 + (bars.length + 4) * M, T0 + (bars.length + 7) * M - 1]) {
    const p = detectAmdCyclesV1({ bars: [...bars, ...after], asOfMs: cut });
    assert.equal(p.ranges[0].endedUtc, null);
    assert.ok(Date.parse(r.ranges[0].endedUtc) > cut);
  }
});

test("M1: windows are clock time; a lapsed FVG window expires at the deadline, even across a weekend", () => {
  const pre = mk([...WARMUP, ...RANGE, [5000, 5002, 4993, 4999]]); // sweep + reclaim, then the data stops
  const reclaimClose = T0 + pre.length * M;
  const weekend = mk([[4999, 5000, 4985, 4986]], reclaimClose + 48 * 3600000); // closes below the sweep extreme
  const r = detectAmdCyclesV1({ bars: [...pre, ...weekend] });
  const st = r.setups[0];
  assert.deepEqual([st.state, st.endReason, st.endUtc], ["EXPIRED", "NO_FVG_IN_TIME", new Date(reclaimClose + 2 * 3600000).toISOString()]);
  assert.equal(r.events.filter(e => e.type === "AMD_INVALIDATED").length, 0); // not invalidated after it lapsed
  // Point in time with no new bar: at asOf after the deadline the setup is EXPIRED; before it, still waiting.
  assert.equal(detectAmdCyclesV1({ bars: pre, asOfMs: reclaimClose + 2 * 3600000 }).setups[0].state, "EXPIRED");
  assert.equal(detectAmdCyclesV1({ bars: pre, asOfMs: reclaimClose + 2 * 3600000 - 1 }).setups[0].state, "AWAITING_FVG");
});

test("M1: the reopen jump after a gap is left out of the true range", () => {
  const a = mk([[100, 101, 99, 100], [100, 101, 99, 100]]);
  const b = mk([[130, 131, 129, 130]], T0 + 6 * M);
  const atr = atrSeries(normalizeBars([...a, ...b]), 1);
  assert.deepEqual(atr, [2, 2, 2]); // not 31
});

test("M2: contract basis on every setup; ranges/setups touching the Dec 11-18 roll window are flagged", () => {
  const contract = { code: null, basis: "FRONT_CONTRACT_UNVERIFIED", rollWindows: ES_ROLL_WINDOWS };
  const out = detectAmdCyclesV1({ bars: bull(), contract });
  assert.deepEqual(out.setups[0].contract, { code: null, basis: "FRONT_CONTRACT_UNVERIFIED", rollWindow: "OUTSIDE" });
  const inside = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...BULL_TAIL], Date.parse("2026-12-15T15:00:00Z")), contract });
  assert.equal(inside.setups[0].contract.rollWindow, "INSIDE_ROLL_WINDOW");
  assert.deepEqual(inside.setups[0].contract.roll, { from: "2026-12-11", to: "2026-12-18", fromContract: "ESZ26", toContract: "ESH27" });
  // Dec 11 00:00 AZ = 07:00Z: a range starting 06:00Z spans the boundary.
  const span = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...BULL_TAIL], Date.parse("2026-12-11T07:00:00Z") - 27 * M), contract });
  assert.equal(span.setups[0].contract.rollWindow, "SPANS_ROLL_BOUNDARY");
  assert.equal(span.ranges[0].contract.rollWindow, "SPANS_ROLL_BOUNDARY");
  assert.equal(detectAmdCyclesV1({ bars: bull() }).setups[0].contract.rollWindow, "UNKNOWN");
  // Wave-read: the section carries the snapshot's contract basis.
  const now = T0 + bull().length * M;
  const r = buildWaveReadInputsResponse(extractWaveReadState({ snapshot: snapshotWith(bull(), now) }), { nowMs: now });
  assert.deepEqual([r.amdCycle.recent[0].contract.basis, r.amdCycle.recent[0].contract.rollWindow], ["FRONT_CONTRACT_UNVERIFIED", "OUTSIDE"]);
});

test("L3: AMD_SWEEP_EXTENDED carries the new invalidation level; AMD_FVG carries the current extreme", () => {
  const tail = [[5000, 5002, 4993, 4999], [4999, 5001, 4991, 4998], ...BULL_TAIL.slice(1)];
  const r = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...tail]) });
  const x = r.events.filter(e => e.type === "AMD_SWEEP_EXTENDED");
  assert.equal(x.length, 1);
  assert.deepEqual([x[0].sweep.extreme, x[0].sweep.extremeAtReclaim, x[0].invalidation.level], [4991, 4993, 4991]);
  const f = r.events.find(e => e.type === "AMD_FVG");
  assert.deepEqual([f.sweepExtreme, f.invalidation.closeBeyond, f.invalidation.fvgClosedThrough], [4991, 4991, 5001]); // bar 1 = the extending bar (high 5001)
  assert.ok(EVENT_TYPES.includes("AMD_SWEEP_EXTENDED"));
});

test("L4: near the size cap, amdCycle is trimmed first", () => {
  const bars = bull();
  const now = T0 + bars.length * M;
  const st = extractWaveReadState({ snapshot: snapshotWith(bars, now) });
  const big = { ...st, scannerShadow: { status: "OK", validCounts: Array.from({ length: 400 }, (_, i) => ({ id: `c${i}`, targets: Array.from({ length: 8 }, () => ({ ratio: 1, price: 7000, basis: "x".repeat(40) })) })) } };
  const r = buildWaveReadInputsResponse(big, { nowMs: now });
  assert.equal(r.status, "OK");
  assert.equal(r.trimmed[0], "amdCycle");
  assert.ok(Buffer.byteLength(JSON.stringify(r)) < MAX_RESPONSE_BYTES);
});

// ---- BOX manipulation sensitivity (owner diagram 12/02, Case Study 002 shape). Default stays STRICT. ----
// After the first sweep and reclaim, price closes below the sweep extreme and chops below the range
// (the diagram's "manipulation box"), then displaces up through the range high and leaves an FVG.
const BOX_TAIL = [
  [5000, 5002, 4993, 4999], // first sweep below 4995, closes back inside (setup confirmed)
  [4999, 5000, 4990, 4991], // closes below the sweep extreme: STRICT invalidates; BOX extends to 4990
  [4991, 4993, 4986, 4988], // new extreme 4986
  [4988, 4992, 4987, 4991],
  [4991, 4996, 4990, 4995], // bar 1: high 4996
  [4995, 5012, 4994, 5011], // displacement: body 16, closes above the range high 5005
  [5011, 5013, 5000, 5012], // bar 3: low 5000 > 4996 -> FVG 4996-5000
  [5012, 5012, 4999, 5004], // retest
  [5004, 5030, 5003, 5029], // X1000 5015, X1272 5017.75, X1618 5021.25
];
const BOX_I = WARMUP.length + RANGE.length;
const boxBars = () => mk([...WARMUP, ...RANGE, ...BOX_TAIL]);

test("BOX sensitivity: default is STRICT, so the owner's v1 rules are unchanged", () => {
  assert.deepEqual([AMD_CONFIG.manipulationMode, AMD_CONFIG.manipulationMaxBars], ["STRICT", 12]);
  const st = detectAmdCyclesV1({ bars: boxBars() }).setups.find(s => s.direction === "BULLISH");
  assert.deepEqual([st.state, st.endReason, st.fvg], ["INVALIDATED", "CLOSE_BEYOND_SWEEP_EXTREME", null]);
});

test("BOX sensitivity: a manipulation box below the range is followed, then FVG, retest and targets", () => {
  const st = detectAmdCyclesV1({ bars: boxBars(), config: { manipulationMode: "BOX" } }).setups.find(s => s.direction === "BULLISH");
  assert.deepEqual([st.state, st.endReason], ["COMPLETE", "ALL_TARGETS_HIT"]);
  assert.deepEqual([st.sweep.extremeAtReclaim, st.sweep.extreme, st.sweep.extendedUtc], [4993, 4986, closeIso(BOX_I + 2)]);
  assert.deepEqual([st.fvg.low, st.fvg.high, st.fvg.ce, st.fvg.structureBreak, st.fvg.formedUtc], [4996, 5000, 4998, "RANGE_HIGH", closeIso(BOX_I + 6)]);
  assert.equal(st.retestUtc, closeIso(BOX_I + 7));
  assert.deepEqual(st.targets.map(t => [t.key, t.price, !!t.hit]), [["OPPOSITE_EDGE", 5005, true], ["X1000", 5015, true], ["X1272", 5017.75, true], ["X1618", 5021.25, true]]);
});

test("BOX sensitivity: once the FVG forms, a close beyond the extreme invalidates as in STRICT", () => {
  const tail = [...BOX_TAIL.slice(0, 7), [5012, 5012, 4984, 4985]]; // closes below 4986 after the FVG
  const st = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, ...tail]), config: { manipulationMode: "BOX" } }).setups.find(s => s.direction === "BULLISH");
  assert.deepEqual([st.state, st.endReason], ["INVALIDATED", "CLOSE_BEYOND_SWEEP_EXTREME"]);
});

test("BOX sensitivity: a manipulation leg longer than 12 bars (2 h) is invalidated", () => {
  const down = Array.from({ length: 13 }, (_, k) => { const l = 4990 - k; return [l + 2, l + 3, l, l + 1]; });
  const st = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, BOX_TAIL[0], ...down]), config: { manipulationMode: "BOX" } }).setups.find(s => s.direction === "BULLISH");
  assert.deepEqual([st.state, st.endReason], ["INVALIDATED", "MANIPULATION_TOO_LONG"]);
  // Boundary (review of 6b65856): a new extreme on a bar starting exactly 12 bars after the sweep bar is
  // still inside the box, the same as the reclaim window; the 13th is too long.
  const st12 = detectAmdCyclesV1({ bars: mk([...WARMUP, ...RANGE, BOX_TAIL[0], ...down.slice(0, 12)]), config: { manipulationMode: "BOX" } }).setups.find(s => s.direction === "BULLISH");
  assert.notEqual(st12.endReason, "MANIPULATION_TOO_LONG");
  assert.equal(st12.sweep.extreme, 4979);
  const ext = detectAmdCyclesV1({ bars: boxBars(), config: { manipulationMode: "BOX" } }).events.find(e => e.type === "AMD_SWEEP_EXTENDED");
  assert.deepEqual([ext.invalidation.rule, ext.invalidation.afterFvg], ["MANIPULATION_TOO_LONG", "CLOSE_BEYOND_SWEEP_EXTREME"]);
});

test("BOX sensitivity: no lookahead; every prefix run agrees with the full run", () => {
  const bars = boxBars(), config = { manipulationMode: "BOX" };
  const full = detectAmdCyclesV1({ bars, config });
  for (let i = BOX_I - 2; i < bars.length; i++) {
    const asOfMs = T0 + (i + 1) * M;
    assert.deepEqual(detectAmdCyclesV1({ bars, asOfMs, config }).events, full.events.filter(e => e.ms <= asOfMs));
  }
});
