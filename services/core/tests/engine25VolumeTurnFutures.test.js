// Engine 25 Volume Turn add-on — overnight from index futures (INDEX_FUTURES source), SHADOW.
// SYNTHETIC bars only (no market data, no network).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import {
  contractMonthOf,
  mismatchedRoots,
  buildFuturesBaseline,
  cleanFuturesBars,
  contractMismatch,
  esSessionLabel,
  futuresHourReading,
  futuresTenMinuteReading,
  globexSessionOf,
} from "../logic/engine25/volumeTurn/futuresParticipation.js";
import { readIndexFuturesBars } from "../logic/engine25/volumeTurn/readInputs.js";
import { stockPhaseAt } from "../logic/engine25/volumeTurn/sessions.js";
import { runVolumeTurn, sessionLabelAt } from "../jobs/updateEngine25VolumeTurn.js";
import { currentBody, historyBody } from "../logic/engine25/volumeTurn/readVolumeTurnFiles.js";

const B = 600_000;
const H = 3_600_000;
const T = (s) => Date.parse(s);
const h0 = (dir) => historyBody({ dir, date: "2026-12-15", source: "INDEX_FUTURES" });
const FORBIDDEN = /\b(BUY|SELL|LONG|SHORT|GO)\b/;
const ROOTS = ["ES", "NQ", "RTY", "YM"];
const START = T("2026-12-14T23:00:00Z"); // Mon 18:00 ET -> Globex trade date 2026-12-15

test("Globex session: Sun 18:00 ET -> Fri 17:00 ET, daily halt 17-18 ET, trade date = ET date the session ends", () => {
  assert.equal(globexSessionOf(T("2026-12-13T22:59:00Z")).open, false); // Sun 17:59 ET
  const sun = globexSessionOf(T("2026-12-13T23:00:00Z"));
  assert.deepEqual([sun.open, sun.tradeDate, sun.slotKey, sun.startMs], [true, "2026-12-14", "1800", T("2026-12-13T23:00:00Z")]);
  const mon = globexSessionOf(T("2026-12-14T15:00:00Z"));
  assert.deepEqual([mon.tradeDate, mon.startMs], ["2026-12-14", T("2026-12-13T23:00:00Z")]);
  assert.equal(globexSessionOf(T("2026-12-14T22:00:00Z")).open, false); // Mon 17:00 ET halt
  assert.equal(globexSessionOf(T("2026-12-14T23:00:00Z")).tradeDate, "2026-12-15");
  assert.equal(globexSessionOf(T("2026-12-18T22:00:00Z")).open, false); // Fri 17:00 ET
  assert.equal(globexSessionOf(T("2026-12-19T15:00:00Z")).open, false); // Sat
});

test("session label: OVERNIGHT | PRE | REGULAR | POST; SESSION_CLOSED only when ES is closed", () => {
  const L = (s) => sessionLabelAt(T(s));
  assert.equal(L("2026-12-15T03:00:00Z"), "OVERNIGHT"); // Mon 22:00 ET
  assert.equal(L("2026-12-15T09:30:00Z"), "PRE");
  assert.equal(L("2026-12-15T15:00:00Z"), "REGULAR");
  assert.equal(L("2026-12-15T21:30:00Z"), "POST");
  assert.equal(L("2026-12-15T22:30:00Z"), "SESSION_CLOSED"); // 17:30 ET halt (POST stocks still trade)
  assert.equal(L("2026-12-15T23:30:00Z"), "POST"); // 18:30 ET: ES open, POST stocks
  assert.equal(L("2026-12-16T01:30:00Z"), "OVERNIGHT"); // 20:30 ET
  assert.equal(L("2026-12-19T15:00:00Z"), "SESSION_CLOSED"); // Saturday
  assert.equal(L("2026-12-25T15:00:00Z"), "OVERNIGHT"); // NYSE holiday: no stock phase (Globex holidays not modelled)
  assert.equal(esSessionLabel(T("2026-12-15T15:00:00Z"), stockPhaseAt(T("2026-12-15T15:00:00Z")).phase), "REGULAR");
});

// ---------------------------------------------------------------- synthetic bars
// dirs(root, t) -> +1 / -1 / 0 ; vol(root, t) -> volume. Price walks by 1 point per candle.
function makeBars(fromMs, toMs, dirs, vol) {
  const out = Object.fromEntries(ROOTS.map((r) => [r, []]));
  const px = { ES: 7000, NQ: 26000, RTY: 2600, YM: 48000 };
  for (let t = fromMs; t < toMs; t += B) {
    if (!globexSessionOf(t).open) continue;
    for (const r of ROOTS) {
      const d = dirs(r, t);
      const o = px[r];
      const c = o + d;
      px[r] = c;
      out[r].push({ time: t / 1000, open: o, high: Math.max(o, c) + 0.25, low: Math.min(o, c) - 0.25, close: c, volume: vol(r, t) });
    }
  }
  return out;
}

// Scenario (ET, session from Mon 18:00): 18:00-21:00 all four up (normal volume) ->
// 21:00-22:00 ES and NQ still up (ES new highs), RTY and YM down -> 22:00, 22:10 all four
// down (3x volume on the first two). Expected: 1h weakening (TOP) at the 22:00 hour, then a 10m burst with a
// confirmed flip to the other side -> BURST_AFTER_WEAKENING.
const W21 = START + 3 * H;
const W22 = START + 4 * H;
const dirs = (r, t) => {
  if (t < START) return (t / B) % 2 ? 1 : -1; // history: flat-ish
  if (t < W21) return 1;
  if (t < W22) return r === "ES" || r === "NQ" ? 1 : -1;
  return -1; // from 22:00 ET all four down (3x volume on the first two candles only)
};
const vol = (r, t) => (t >= W22 && t < W22 + 2 * B ? 300 : 100);
const HISTORY_FROM = START - 35 * 86_400_000;
const ALL = makeBars(HISTORY_FROM, START + 6 * H, dirs, vol);

function fakeFutures({ contracts = { ES: "ESH7", NQ: "NQH7", RTY: "RTYH7", YM: "YMH7" }, fail = false, calls = [] } = {}) {
  return async ({ now, days }) => {
    calls.push(days);
    if (fail) return { byRoot: {}, errors: ["FUTURES_ES:Polygon futures aggs 503 detail"], days };
    // Same shape as readIndexFuturesBars (finished bars only; the forming candle dropped).
    const byRoot = {};
    const from = now - days * 86_400_000;
    for (const r of ROOTS) {
      byRoot[r] = {
        contract: contracts[r],
        bars: ALL[r].filter((b) => b.time * 1000 >= from && b.time * 1000 + B <= now)
          .map((b) => ({ t: b.time * 1000, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume })),
      };
    }
    return { byRoot, errors: [], days };
  };
}

test("reader: shared resolver per root, finished bars only, errors as codes", async () => {
  const now = START + 2 * B + 30_000; // 18:20:30 ET: the 18:20 candle is still forming
  const seen = [];
  const r = await readIndexFuturesBars({
    now, days: 1,
    resolveFn: async (root) => { seen.push(root); if (root === "YM") throw Object.assign(new Error("x"), { code: "CONTRACT_OVERRIDE_EXPIRED" }); return { resolvedSymbol: `${root}H7` }; },
    futuresFn: async ({ resolvedSymbol }) => ALL[resolvedSymbol.slice(0, -2)].filter((b) => b.time * 1000 <= now),
  });
  assert.deepEqual(seen.sort(), ["ES", "NQ", "RTY", "YM"]);
  assert.equal(r.byRoot.ES.contract, "ESH7");
  assert.ok(r.byRoot.ES.bars.every((b) => b.t + B <= now));
  assert.deepEqual(r.errors, ["FUTURES_YM:CONTRACT_OVERRIDE_EXPIRED"]);
});

test("baseline: same ET slot only, roll guard drops thin pre-roll sessions, >= 5 sessions", () => {
  const bars = [];
  for (let d = 1; d <= 8; d += 1) {
    const s = START - d * 86_400_000; // 18:00 ET of earlier days (weekend sessions do not exist)
    if (!globexSessionOf(s).open) continue;
    const thin = d > 5; // older sessions = pre-roll deferred month (tiny volume)
    bars.push({ t: s, o: 1, h: 1, l: 1, c: 1, v: thin ? 2 : 100 + d });
  }
  const b = buildFuturesBaseline(bars, "2026-12-15");
  assert.ok(b.sessionsDropped >= 3);
  assert.deepEqual(b.slots, {}); // only 4 post-roll sessions (< 5): no baseline, RVOL stays null
  const b2 = buildFuturesBaseline(bars, "2026-12-15", { baselineSessions: 20, baselineMinSessions: 3, rollGuardShare: 0.5 });
  assert.ok(b2.slots["1800"] > 100);
});

test("10m and 1h readings: direction, RVOL-weighted up share, statuses, contract mismatch", () => {
  const now = W22 + 3 * B;
  const barsByRoot = Object.fromEntries(ROOTS.map((r) => [r, cleanFuturesBars(ALL[r].map((b) => ({ t: b.time * 1000, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume })), now)]));
  const baselines = Object.fromEntries(ROOTS.map((r) => [r, buildFuturesBaseline(barsByRoot[r], "2026-12-15")]));
  const contracts = { ES: "ESH7", NQ: "NQH7", RTY: "RTYH7", YM: "YMH7" };
  const first = futuresTenMinuteReading({ candleMs: START, barsByRoot, baselines, contracts });
  assert.equal(first.instruments.ES.refKind, "BAR_OPEN");
  assert.deepEqual([first.status, first.instrumentsUpPct, first.upVolumeSharePct, first.compositeRvol], ["OK", 100, 100, 1]);
  const mixed = futuresTenMinuteReading({ candleMs: W21 + B, barsByRoot, baselines, contracts });
  assert.deepEqual([mixed.instrumentsUpPct, mixed.upVolumeSharePct], [50, 50]);
  const burst = futuresTenMinuteReading({ candleMs: W22, barsByRoot, baselines, contracts });
  assert.deepEqual([burst.instrumentsUpPct, burst.upVolumeSharePct, burst.compositeRvol], [0, 0, 3]);
  assert.equal(burst.contractMonthMismatch, false);
  // ES missing -> UNAVAILABLE (values null, never 50); only 2 of 4 -> THIN.
  const noEs = futuresTenMinuteReading({ candleMs: W22, barsByRoot: { ...barsByRoot, ES: [] }, baselines, contracts });
  assert.deepEqual([noEs.status, noEs.instrumentsUpPct], ["UNAVAILABLE", null]);
  const two = futuresTenMinuteReading({ candleMs: W22, barsByRoot: { ...barsByRoot, RTY: [], YM: [] }, baselines, contracts });
  assert.equal(two.status, "THIN");
  assert.equal(contractMismatch({ ES: "ESH7", NQ: "NQZ6", RTY: "RTYH7", YM: "YMH7" }), true);
  const h22 = futuresHourReading({ hourEndMs: W22, barsByRoot, baselines, contracts });
  assert.deepEqual([h22.status, h22.instrumentsUpPct, h22.upVolumeSharePct, h22.durationMinutes], ["OK", 50, 50, 60]);
  const h19 = futuresHourReading({ hourEndMs: START + H, barsByRoot, baselines, contracts });
  assert.equal(h19.instruments.ES.refKind, "BAR_OPEN");
  assert.equal(h19.instrumentsUpPct, 100);
});

test("job: overnight weakening then burst -> BURST_AFTER_WEAKENING from INDEX_FUTURES, point in time", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  const calls = [];
  const deps = {
    dir, futuresEnabled: true, readFuturesFn: fakeFutures({ calls }),
    readV2Fn: async () => ({ ok: false, reason: "V2_FETCH_FAILED", readings: [], errors: [] }),
    readBarsFn: async () => { throw new Error("stock bars must not be read overnight"); },
    readZonesFn: () => ({ ok: true, zones: [], negotiatedZones: [] }),
  };
  const states = [];
  for (let now = START + 5 * 60_000; now <= W22 + 3 * B + 5 * 60_000; now += 10 * 60_000) {
    await runVolumeTurn({ ...deps, now });
    states.push(JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8")));
  }
  assert.equal(calls[0], 40); // first run builds the session baseline
  assert.ok(calls.slice(1).every((d) => d === 3));
  const st = states[states.length - 1];
  assert.equal(st.session, "OVERNIGHT");
  assert.equal(st.source, "INDEX_FUTURES");
  assert.equal(st.status.read, "SESSION_CLOSED"); // REGULAR block (frontends #324/#329); ES itself is open:
  assert.equal(st.regularPhase, "PHASE_CLOSED");
  const f = st.futures;
  assert.equal(f.source, "INDEX_FUTURES");
  assert.equal(f.tradeDate, "2026-12-15");
  assert.equal(f.contractMonthMismatch, false);
  assert.equal(f.status.sequence.state, "BURST_AFTER_WEAKENING");
  assert.equal(f.status.oneHourWeakening.direction, "BUYERS_FADING");
  assert.equal(f.status.tenMinBurst.flipDirection, "TO_SELLERS");
  assert.equal(f.status.session, "OVERNIGHT");
  // Before the 22:00 hour finished there was no weakening (no lookahead).
  const before = states.find((s) => s.updatedAt === new Date(W22 - 5 * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z"));
  assert.notEqual(before.futures.status.sequence?.state, "BURST_AFTER_WEAKENING");
  assert.equal(before.futures.status.oneHourWeakening?.active ?? false, false);
  // Every 10m candle stored once, each with availability >= candle end + 2 min.
  assert.equal(new Set(f.tenMinute.map((r) => r.candleStartUtc)).size, f.tenMinute.length);
  assert.ok(f.tenMinute.every((r) => Date.parse(r.availableAtUtc) >= Date.parse(r.candleEndUtc) + 2 * 60_000));
  const lines = fs.readFileSync(path.join(dir, "turns-FUTURES-2026-12-15.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(new Set(lines.map((l) => l.sourceTimestamp)).size, lines.length);
  assert.ok(lines.every((l) => l.source === "INDEX_FUTURES"));
  const mk = JSON.parse(fs.readFileSync(path.join(dir, "markers-FUTURES-2026-12-15.json"), "utf8")).markers;
  assert.deepEqual(mk.map((m) => m.type).sort(), ["BURST", "SEQUENCE_COMPLETE", "WEAKENING_START"]);
  assert.ok(mk.every((m) => m.source === "INDEX_FUTURES" && m.session === "OVERNIGHT"));
  assert.doesNotMatch(JSON.stringify(st), FORBIDDEN);
  assert.doesNotMatch(JSON.stringify(mk), FORBIDDEN);
  assert.deepEqual(fs.readdirSync(dir).sort(), [
    "futures-baseline-2026-12-15.json", "markers-FUTURES-2026-12-15.json", "state.json", "turns-FUTURES-2026-12-15.jsonl",
  ]);

  const nowR = W22 + 3 * B + 6 * 60_000;
  const cur = currentBody({ dir, nowMs: nowR });
  assert.deepEqual([cur.esSession, cur.futuresStatus, cur.futuresMarkers.length, cur.futuresMarkersFile], ["OVERNIGHT", "OK", 3, "OK"]);
  assert.equal(h0(dir).body.markersFile, "OK");
  assert.equal(currentBody({ dir, nowMs: nowR + 30 * 60_000 }).futuresStatus, "STALE");
  const h = historyBody({ dir, date: "2026-12-15", source: "INDEX_FUTURES" });
  assert.equal(h.body.source, "INDEX_FUTURES");
  assert.equal(h.body.readings.length, lines.length);
  assert.ok(h.body.readings.every((r) => r.source === "INDEX_FUTURES"));
  assert.equal(historyBody({ dir, date: "2026-12-15", source: "X" }).code, 400);

  // ES halt (after the catch-up): SESSION_CLOSED, sequence cleared.
  await runVolumeTurn({ ...deps, now: T("2026-12-15T22:40:00Z") });
  const closed = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(closed.session, "SESSION_CLOSED");
  assert.equal(closed.source, null);
  assert.equal(closed.futures.status.read, "SESSION_CLOSED");
  assert.equal(closed.futures.ownerSequence, null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("job: futures unreadable -> FUTURES_UNAVAILABLE and sequence UNAVAILABLE, never 'no turn'; roll mismatch labelled", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  const base = {
    dir, futuresEnabled: true,
    readV2Fn: async () => ({ ok: false, reason: "V2_FETCH_FAILED", readings: [], errors: [] }),
    readBarsFn: async () => ({ barsBySymbol: {}, errors: [] }),
    readZonesFn: () => ({ ok: true, zones: [], negotiatedZones: [] }),
  };
  await runVolumeTurn({ ...base, readFuturesFn: fakeFutures({ fail: true }), now: START + H });
  let st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(st.futures.status.read, "FUTURES_UNAVAILABLE");
  assert.equal(st.futures.sequenceStatus.status, "UNAVAILABLE");
  assert.equal(st.futures.ownerSequence, null);
  assert.deepEqual(st.errors, ["FUTURES_ES"].map((x) => `${x}:Polygon futures aggs 503 detail`));
  const cur = currentBody({ dir, nowMs: START + H });
  assert.deepEqual(cur.state.errors, ["FUTURES_ES"]); // route: codes only
  assert.deepEqual([cur.futuresStatus, cur.futuresReason], ["FUTURES_UNAVAILABLE", "ES_BARS_MISSING"]); // never OK
  fs.rmSync(dir, { recursive: true, force: true });

  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  await runVolumeTurn({ ...base, dir: dir2, readFuturesFn: fakeFutures({ contracts: { ES: "ESH7", NQ: "NQZ6", RTY: "RTYZ6", YM: "YMZ6" } }), now: START + H });
  st = JSON.parse(fs.readFileSync(path.join(dir2, "state.json"), "utf8"));
  assert.equal(st.futures.contractMonthMismatch, true);
  assert.deepEqual(st.futures.contracts, { ES: "ESH7", NQ: "NQZ6", RTY: "RTYZ6", YM: "YMZ6" });
  fs.rmSync(dir2, { recursive: true, force: true });
});

test("disabled futures stream writes nothing of its own", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  await runVolumeTurn({ dir, now: START + 3 * H, readV2Fn: async () => ({ ok: false, readings: [] }), readZonesFn: () => ({ ok: true }) });
  assert.deepEqual(fs.readdirSync(dir), ["state.json"]);
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(st.futures, undefined);
  assert.equal(st.session, "OVERNIGHT");
  fs.rmSync(dir, { recursive: true, force: true });
});

const baseDeps = (dir) => ({
  dir, futuresEnabled: true,
  readV2Fn: async () => ({ ok: false, reason: "V2_FETCH_FAILED", readings: [], errors: [] }),
  readBarsFn: async () => ({ barsBySymbol: {}, errors: [] }),
  readZonesFn: () => ({ ok: true, zones: [], negotiatedZones: [] }),
});

test("slow futures provider: bounded, REGULAR state written first, futures says FUTURES_READ_TIMEOUT", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  const t0 = Date.now();
  await runVolumeTurn({ ...baseDeps(dir), readFuturesFn: () => new Promise(() => {}), futuresBudgetMs: 50, now: START + 3 * H });
  assert.ok(Date.now() - t0 < 2000);
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.deepEqual([st.futures.status.read, st.futures.status.reason], ["FUTURES_UNAVAILABLE", "FUTURES_READ_TIMEOUT"]);
  assert.equal(st.futures.ownerSequence, null);
  fs.rmSync(dir, { recursive: true, force: true });

  // REGULAR hours with no time left: the futures stream is skipped; the REGULAR state is written.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  let calls = 0;
  let tick = 0;
  await runVolumeTurn({
    ...baseDeps(dir2), now: T("2026-12-15T15:00:00Z"),
    readFuturesFn: async () => { calls += 1; return { byRoot: {}, errors: [] }; },
    clock: () => (tick += 30_000), // every clock read is 30 s later: past the 20 s start deadline
  });
  assert.equal(calls, 0);
  const st2 = JSON.parse(fs.readFileSync(path.join(dir2, "state.json"), "utf8"));
  assert.deepEqual([st2.session, st2.status.read, st2.errors.includes("FUTURES:SKIPPED_NO_TIME")], ["REGULAR", "V2_UNAVAILABLE", true]);
  fs.rmSync(dir2, { recursive: true, force: true });
});

test("a THIN futures candle reads UNKNOWN with a futures reason, never NONE or V2_READING_NOT_OK", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  const thin = async ({ now, days }) => {
    const r = await fakeFutures()({ now, days });
    for (const k of ["RTY", "YM"]) r.byRoot[k].bars = r.byRoot[k].bars.filter((b) => b.t < W21); // RTY/YM stop at 21:00 ET
    return r;
  };
  const now = W21 + 3 * B + 30 * 60_000; // candles after 21:00 are > 15 min old -> stored THIN
  await runVolumeTurn({ ...baseDeps(dir), readFuturesFn: thin, now });
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.deepEqual([st.futures.status.read, st.futures.status.reason], ["UNKNOWN", "FUTURES_READING_THIN"]);
  const last = st.futures.turns[st.futures.turns.length - 1];
  assert.deepEqual([last.read, last.reasonCodes[0], last.sequenceStatus.reason], ["UNKNOWN", "FUTURES_READING_THIN", "FUTURES_READING_THIN"]);
  assert.ok(!JSON.stringify(st.futures).includes("V2_READING_NOT_OK"));
  const cur = currentBody({ dir, nowMs: now });
  assert.deepEqual([cur.futuresStatus, cur.futuresReason], ["UNKNOWN", "FUTURES_READING_THIN"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("roll mismatch: robust contract-month parse; mismatched roots out of RVOL-weighted metrics; lowerConfidence", async () => {
  assert.deepEqual(contractMonthOf("NQH27"), { month: "H", yearDigit: "7" });
  assert.deepEqual(mismatchedRoots({ ES: "ESH7", NQ: "NQH27", RTY: "RTYH7", YM: "YMH7" }), []);
  assert.deepEqual(mismatchedRoots({ ES: "ESH7", NQ: "NQZ6", RTY: "RTYH7", YM: "YMH7" }), ["NQ"]);
  assert.equal(contractMismatch({ NQ: "NQZ6" }), null);
  const now = W22 + 3 * B;
  const barsByRoot = Object.fromEntries(ROOTS.map((r) => [r, cleanFuturesBars(ALL[r].map((b) => ({ t: b.time * 1000, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume })), now)]));
  const baselines = Object.fromEntries(ROOTS.map((r) => [r, buildFuturesBaseline(barsByRoot[r], "2026-12-15")]));
  const contracts = { ES: "ESH7", NQ: "NQZ6", RTY: "RTYH7", YM: "YMH7" };
  const r = futuresTenMinuteReading({ candleMs: W21 + B, barsByRoot, baselines, contracts });
  assert.equal(r.lowerConfidence, true);
  assert.deepEqual(r.excludedFromWeighted, ["NQ"]);
  assert.equal(r.instruments.NQ.excludedFromWeighted, "CONTRACT_MONTH_MISMATCH");
  assert.equal(r.instrumentsUpPct, 50); // direction still counts all four
  assert.equal(r.upVolumeSharePct, 33.33); // ES up vs RTY, YM down; NQ (up) left out
  const h = futuresHourReading({ hourEndMs: W22, barsByRoot, baselines, contracts });
  assert.deepEqual([h.lowerConfidence, h.upVolumeSharePct], [true, 33.33]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  await runVolumeTurn({ ...baseDeps(dir), readFuturesFn: fakeFutures({ contracts }), now: W21 + 2 * B + 5 * 60_000 });
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(st.futures.lowerConfidence, true);
  assert.ok(st.futures.turns.every((t) => t.lowerConfidence === true && t.reasonCodes.includes("CONTRACT_MONTH_MISMATCH")));
  assert.equal(currentBody({ dir, nowMs: W21 + 2 * B + 6 * 60_000 }).futuresLowerConfidence, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("first run of a session backfills: 10m rows, hourly rows and markers are labelled late", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtf-"));
  const now = W22 + 3 * B + 5 * 60_000; // one run, after the whole scenario
  await runVolumeTurn({ ...baseDeps(dir), readFuturesFn: fakeFutures(), now });
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.ok(st.futures.tenMinute[0].loggedLate);
  assert.ok(st.futures.hourly.length >= 4 && st.futures.hourly.every((h) => h.loggedLate === true));
  const mk = JSON.parse(fs.readFileSync(path.join(dir, "markers-FUTURES-2026-12-15.json"), "utf8")).markers;
  assert.ok(mk.length > 0 && mk.filter((m) => Date.parse(m.candleEndUtc) < now - 15 * 60_000).every((m) => m.loggedLate === true));
  fs.rmSync(dir, { recursive: true, force: true });
});
