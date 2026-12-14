// Engine 25 Volume Turn add-on v2 (shadow): v2 inputs, owner sequence (parity with the
// Python scorer), job, and read-only routes. SYNTHETIC fixtures only — no market data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

import { readV2RepoPath } from "../logic/engine25/cardsV2Switch.js";
import { compactV2Reading, readV2Readings, azDateHhmm } from "../logic/engine25/volumeTurn/readV2Inputs.js";
import { buildVolumeTurnReading, hourRowFromV2, tenRowFromV2 } from "../logic/engine25/volumeTurn/buildVolumeTurn.js";
import {
  evaluateOwnerSequence,
  findBursts,
  findFlips,
  findWeakens,
  isFiring,
  median,
} from "../logic/engine25/volumeTurn/ownerSequence.js";
import { mergeMarkers, runVolumeTurn } from "../jobs/updateEngine25VolumeTurn.js";
import { currentBody, historyBody } from "../logic/engine25/volumeTurn/readVolumeTurnFiles.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = JSON.parse(
  fs.readFileSync(path.join(HERE, "fixtures/engine25VolumeTurn/sequenceParity.json"), "utf8")
);
const caseOf = (name) => FIXTURE.cases.find((c) => c.case === name);
const B = 600_000;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const FORBIDDEN = /\b(BUY|SELL|LONG|SHORT|GO)\b/;
const SECTORS = [
  "Communication Services", "Consumer Discretionary", "Consumer Staples", "Energy", "Financials",
  "Health Care", "Industrials", "Information Technology", "Materials", "Real Estate", "Utilities",
];

// ---------------------------------------------------------------- parity with the scorer

test("parity: JS port = scripts/score_engine25_10m_turns.py on the shared synthetic fixture", () => {
  for (const fx of FIXTURE.cases) {
    const w = findWeakens(fx.hourly, fx.es);
    const b = findBursts(fx.ten, fx.params.band, fx.params.confirm);
    assert.deepEqual(
      w.map((x) => ({ t: x.t, side: x.side, metric: x.metric, from: x.from, to: x.to, spanMinutes: x.spanMinutes, partialHourInSpan: x.partialHourInSpan })),
      fx.expected.weakens,
      `${fx.case} weakens`
    );
    assert.deepEqual(
      b.map((x) => ({ t: x.t, side: x.side, burstUtc: x.burstUtc, unusualVolume: x.unusualVolume, priorMedian: x.priorMedian,
        flipUtc: x.flipUtc, flipMetric: x.flipMetric, flipMetrics: x.flipMetrics, qualifyingReadings: x.qualifyingReadings })),
      fx.expected.bursts,
      `${fx.case} bursts`
    );
    assert.deepEqual(b.filter((x) => isFiring(x, w)).map((x) => x.t), fx.expected.firings, `${fx.case} firings`);
  }
});

test("flips: THIN reading and missing candle break the confirmation run; median like Python", () => {
  const rows = [[1, 60, 0], [2, 60, B], [3, 40, 2 * B], [4, 40, 3 * B, false], [5, 40, 4 * B], [6, 40, 5 * B]];
  const f = findFlips(rows, 5, 2);
  assert.equal(f.length, 1);
  assert.equal(f[0].t, 6); // the THIN row at 4 broke the run started at 3
  const gap = findFlips([[1, 60, 0], [2, 60, B], [3, 40, 2 * B], [4, 40, 4 * B], [5, 40, 5 * B]], 5, 2);
  assert.equal(gap[0].t, 5);
  assert.equal(median([3, 1, 2, 10]), 2.5);
});

// ---------------------------------------------------------------- live sequence states

test("sequence: NONE -> WEAKENING -> BURST_AFTER_WEAKENING, no lookahead", () => {
  const fx = caseOf("SEQUENCE_COMPLETE");
  const at = (s) => Date.parse(s);
  const before = evaluateOwnerSequence({ ...fx, atMs: at("2026-12-14T17:20:00Z") });
  assert.equal(before.sequence.state, "NONE");
  assert.equal(before.markers.length, 0);

  const weak = evaluateOwnerSequence({ ...fx, atMs: at("2026-12-14T17:40:00Z") });
  assert.equal(weak.sequence.state, "WEAKENING");
  assert.equal(weak.oneHourWeakening.active, true);
  assert.equal(weak.oneHourWeakening.direction, "BUYERS_FADING");
  assert.equal(weak.oneHourWeakening.pointsTowards50, 12);
  assert.equal(weak.oneHourWeakening.sinceCandleUtc, "2026-12-14T17:20:00Z");
  assert.equal(weak.tenMinBurst.active, false);
  assert.deepEqual(weak.markers.map((m) => m.type), ["WEAKENING_START"]);

  const done = evaluateOwnerSequence({ ...fx, atMs: at("2026-12-14T18:02:00Z") });
  assert.equal(done.sequence.state, "BURST_AFTER_WEAKENING");
  assert.equal(done.sequence.wrongOrder, false);
  assert.equal(done.tenMinBurst.active, true);
  assert.equal(done.tenMinBurst.candleUtc, "2026-12-14T17:50:00Z");
  assert.equal(done.tenMinBurst.flipDirection, "TO_SELLERS");
  assert.equal(done.tenMinBurst.unusualVolumeX, Math.round((40 / 11) * 100) / 100);
  const types = done.markers.map((m) => m.type).sort();
  assert.deepEqual(types, ["BURST", "SEQUENCE_COMPLETE", "WEAKENING_START"]);
  const sc = done.markers.find((m) => m.type === "SEQUENCE_COMPLETE");
  assert.equal(sc.candleStartUtc, "2026-12-14T17:50:00Z");
  assert.equal(sc.candleEndUtc, "2026-12-14T18:00:00Z");
  assert.equal(sc.numbers.minutesAfterWeaken, 30);

  // The second hour of the same weakening run (18:31) is not a new WEAKENING_START.
  const later = evaluateOwnerSequence({ ...fx, atMs: at("2026-12-14T18:40:00Z") });
  assert.equal(later.markers.filter((m) => m.type === "WEAKENING_START").length, 1);
  assert.equal(later.oneHourWeakening.hoursInRun, 2);
  assert.equal(later.tenMinBurst.active, false); // burst is older than 2 candles now
  assert.equal(later.sequence.state, "WEAKENING");
  for (const r of [before, weak, done, later]) assert.doesNotMatch(JSON.stringify(r), FORBIDDEN);
});

test("sequence: burst before the weakening -> wrongOrder, no SEQUENCE_COMPLETE", () => {
  const fx = caseOf("WRONG_ORDER");
  const r = evaluateOwnerSequence({ ...fx, atMs: Date.parse("2026-12-14T18:40:00Z") });
  assert.equal(r.sequence.state, "WEAKENING");
  assert.equal(r.sequence.wrongOrder, true);
  assert.equal(r.markers.some((m) => m.type === "SEQUENCE_COMPLETE"), false);
});

// ---------------------------------------------------------------- v2 file -> rows

function totals(vb, su, extra = {}) {
  return {
    status: "OK", volumeBuyPct: vb, stocksUpPct: su, rvolDirectionalPct: vb, unusualVolume: 10,
    coveragePct: 95, weightedStatus: "OK",
    metricStatus: { volumeBuyPct: "OK", stocksUpPct: "OK", rvolDirectionalPct: "OK" },
    ...extra,
  };
}
function sectorCards(vb, su) {
  return SECTORS.map((s) => ({ sector: s, ...totals(vb, su) }));
}

// Build a synthetic v2 reading file (shape of scripts/engine25_10m_v2.py output).
function v2File(row, hourRow = null, runStatus = "OK") {
  const t = { ...totals(row.volumeBuyPct, row.stocksUpPct), status: row.status, unusualVolume: row.unusualVolume,
    rvolDirectionalPct: row.rvolDirectionalPct, metricStatus: row.metricStatus, weightedStatus: row.weightedStatus };
  const f = {
    schema: "engine25.indexCardsV2Shadow@2", status: runStatus, builtAtUtc: iso(row.t - 30_000),
    publication: { publishedAtUtc: iso(row.t), revision: 1 }, priorRevisions: [],
    tenMinute: { candleStartUtc: iso(row.c), candleEndUtc: iso(row.c + B), durationMinutes: 10,
      views: { all: { totals: t, sectorCards: sectorCards(row.volumeBuyPct, row.stocksUpPct) }, sp500: { totals: totals(55, 55) } } },
    oneHour: null,
  };
  if (hourRow) {
    f.oneHour = { hourStartUtc: hourRow.hourStartUtc, hourEndUtc: hourRow.hourEndUtc, durationMinutes: 60, partial: false,
      views: { all: { totals: { ...totals(hourRow.volumeBuyPct, hourRow.stocksUpPct), metricStatus: hourRow.metricStatus }, sectorCards: sectorCards(hourRow.volumeBuyPct, hourRow.stocksUpPct) },
        sp500: { totals: totals(50, 50) } } };
  }
  return f;
}

test("v2 reading -> rows: first published totals, sectors, THIN not eligible", () => {
  const fx = caseOf("SEQUENCE_COMPLETE");
  const f = v2File(fx.ten[5], fx.hourly[0]);
  f.priorRevisions = [{ status: "OK", publication: { publishedAtUtc: iso(fx.ten[5].t - 1000), revision: 1 },
    tenMinute: { views: { all: { totals: totals(51, 52) } } }, oneHour: null }];
  f.publication.revision = 2;
  const c = compactV2Reading(f);
  assert.equal(c.firstRevisionUsed, true);
  assert.equal(c.availableAtUtc, iso(fx.ten[5].t - 1000));
  assert.equal(c.tenMinute.all.volumeBuyPct, 51);
  assert.equal(c.revision, 1);
  assert.equal(c.latestRevision, 2);
  // First revision has no sector cards and no oneHour: left null, never taken from revision 2.
  assert.equal(c.tenMinute.sectors, null);
  assert.equal(c.oneHour, null);
  const r10 = tenRowFromV2(c);
  assert.equal(r10.sourceTimestamp, iso(fx.ten[5].c + B));
  assert.equal(r10.eligible, true);
  assert.equal(r10.sectors, null);
  assert.equal(r10.revision, 1);
  assert.equal(hourRowFromV2(c), null);

  // Unrevised file: sectors and hour come from the file itself (it IS the first revision).
  const plain = compactV2Reading(v2File(fx.ten[5], fx.hourly[0]));
  assert.equal(plain.tenMinute.sectors.length, 11);
  assert.equal(plain.revision, 1);
  assert.equal(hourRowFromV2(plain).sourceTimestamp, fx.hourly[0].hourEndUtc);
  assert.equal(hourRowFromV2(plain).sectors.length, 11);

  // A value missing in the first revision stays null even if a later revision has it.
  const g = v2File(fx.ten[5]);
  g.priorRevisions = [{ status: "OK", publication: { publishedAtUtc: iso(fx.ten[5].t - 1000), revision: 1 },
    tenMinute: { views: { all: { totals: { ...totals(51, 52), unusualVolume: null } } } } }];
  assert.equal(compactV2Reading(g).tenMinute.all.unusualVolume, null);

  const thin = compactV2Reading(v2File(fx.ten[3])); // 15:00Z candle is THIN in the fixture
  assert.equal(tenRowFromV2(thin).eligible, false);
  const lowCov = compactV2Reading(v2File(fx.ten[4], null, "LOW_COVERAGE"));
  assert.equal(tenRowFromV2(lowCov).eligible, false);
  assert.equal(compactV2Reading({ schema: "other" }), null);
});

test("#802 read on v2 rows: a THIN reading breaks the 2-in-a-row run", () => {
  const T = Date.parse("2026-12-14T17:00:00Z");
  const row = (k, vb, su, eligible = true) => ({ sourceTimestamp: iso(T + k * B), volumeBuyPct: vb, stocksUpPct: su, eligible });
  const hourly = [{ sourceTimestamp: iso(T - 3 * B), volumeBuyPct: 38, stocksUpPct: 40, eligible: true }];
  const ok = [row(-2, 30, 35), row(-1, 52, 54), row(0, 58, 60)];
  assert.equal(buildVolumeTurnReading({ tenMinuteSeries: ok, hourlySeries: hourly, sourceTimestamp: ok[2].sourceTimestamp, now: T + 60_000 }).read, "TURNING_TO_BUYERS");
  const thin = [row(-2, 30, 35), row(-1, 52, 54, false), row(0, 58, 60)];
  assert.equal(buildVolumeTurnReading({ tenMinuteSeries: thin, hourlySeries: hourly, sourceTimestamp: thin[2].sourceTimestamp, now: T + 60_000 }).read, "NONE");
  const latestThin = buildVolumeTurnReading({ tenMinuteSeries: thin, hourlySeries: hourly, sourceTimestamp: thin[1].sourceTimestamp, now: T });
  assert.deepEqual(latestThin.reasonCodes, ["V2_READING_NOT_OK"]);
  const hourThin = [{ ...hourly[0], eligible: false }];
  const r = buildVolumeTurnReading({ tenMinuteSeries: ok, hourlySeries: hourThin, sourceTimestamp: ok[2].sourceTimestamp, now: T + 60_000 });
  assert.equal(r.read, "NONE");
  assert.equal(r.freshness.hourly, "NOT_OK");
});

// ---------------------------------------------------------------- reader (fake fetch, no network)

test("readV2RepoPath: token required, path checked, token never returned", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    if (url.includes("/contents/data/history/2026-12-14?")) {
      return { ok: true, status: 200, text: async () => JSON.stringify([{ name: "1020.json", type: "file" }]) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ hello: 1 }) };
  };
  const env = { INDEX_CARDS_V2_READ_TOKEN: "synthetic-test-token" };
  assert.deepEqual(await readV2RepoPath("data/x.json", { env: {}, fetchImpl }), { error: "V2_TOKEN_MISSING" });
  assert.deepEqual(await readV2RepoPath("../secrets", { env, fetchImpl }), { error: "V2_INVALID_FILE" });
  assert.deepEqual(await readV2RepoPath("data/../x", { env, fetchImpl }), { error: "V2_INVALID_FILE" });
  const f = await readV2RepoPath("data/engine25_cards_v2.json", { env, fetchImpl });
  assert.deepEqual(f, { json: { hello: 1 } });
  const d = await readV2RepoPath("data/history/2026-12-14", { env, fetchImpl, kind: "dir" });
  assert.deepEqual(d.entries, [{ name: "1020.json", type: "file" }]);
  assert.match(calls[0].url, /frye-market-data\/contents\/data\/engine25_cards_v2\.json\?ref=engine25-cards-v2$/);
  assert.doesNotMatch(JSON.stringify([f, d]), /synthetic-test-token/);
  const slow = await readV2RepoPath("data/x.json", { env, timeoutMs: 500, fetchImpl: () => new Promise(() => {}) });
  assert.deepEqual(slow, { error: "V2_FETCH_TIMEOUT" });
  const bad = await readV2RepoPath("data/x.json", { env, fetchImpl: async () => ({ ok: false, status: 404 }) });
  assert.equal(bad.error, "V2_FETCH_FAILED");
});

// Fake private repo from the fixture: files visible only once "published" (t <= now).
function fakeRepo(fx, nowMs, { failLatest = false } = {}) {
  const files = new Map();
  for (const r of fx.ten) {
    if (r.t > nowMs) continue;
    const hour = fx.hourly.find((h) => h.c === r.c && h.t <= nowMs) || null;
    const f = v2File(r, hour);
    files.set(`data/history/${azDateHhmm(r.c).date}/${azDateHhmm(r.c).hhmm}.json`, f);
    files.set("data/engine25_cards_v2.json", f);
  }
  return async (rel, { kind } = {}) => {
    if (failLatest) return { error: "V2_FETCH_FAILED", httpStatus: 503 };
    if (kind === "dir") {
      const prefix = `${rel}/`;
      return { entries: [...files.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ name: k.slice(prefix.length), type: "file" })) };
    }
    return files.has(rel) ? { json: JSON.parse(JSON.stringify(files.get(rel))) } : { error: "V2_FETCH_FAILED", httpStatus: 404 };
  };
}

function deps(fx, dir, opts = {}) {
  return {
    dir,
    readV2Fn: (args) => readV2Readings({ ...args, readFn: fakeRepo(fx, args.nowMs, opts) }),
    readBarsFn: async ({ now }) => ({
      barsBySymbol: { ES: fx.es.filter((b) => b.t + B <= now).map((b) => ({ timeMs: b.t, open: b.c, high: b.h, low: b.l, close: b.c })) },
      sources: { ES: { symbol: "SYNTH", count: fx.es.length } },
      errors: [],
      fetchedAt: iso(now),
    }),
    readZonesFn: () => ({ ok: true, zones: [], negotiatedZones: [] }),
  };
}

test("job: v2 readings in, sequence + markers out, each reading logged once, own files only", async () => {
  const fx = caseOf("SEQUENCE_COMPLETE");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vt2-"));
  const d = deps(fx, dir);

  // First run mid-session: backfills the whole morning from history.
  const r1 = await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T17:42:00Z") });
  assert.equal(r1.v2Status, "OK");
  assert.equal(r1.newReadings, 19); // 14:30Z..17:30Z candles
  let state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.source, "STOCK_CARDS_V2"); // primary source of the REGULAR session (Part B)
  assert.equal(state.inputs, "engine25-cards-v2");
  assert.equal(state.status.sequence.state, "WEAKENING");
  assert.equal(state.status.oneHourWeakening.direction, "BUYERS_FADING");

  // Next runs: the 17:40 and 17:50 candles.
  await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T17:52:00Z") });
  const r3 = await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T18:02:00Z") });
  assert.equal(r3.newReadings, 1);
  const r4 = await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T18:04:00Z") });
  assert.equal(r4.newReadings, 0);
  state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.status.sequence.state, "BURST_AFTER_WEAKENING");
  assert.equal(state.status.tenMinBurst.flipDirection, "TO_SELLERS");
  assert.equal(state.v2.status, "OK");

  const lines = fs.readFileSync(path.join(dir, "turns-2026-12-14.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 21);
  assert.equal(new Set(lines.map((l) => l.sourceTimestamp)).size, 21);
  const markers = JSON.parse(fs.readFileSync(path.join(dir, "markers-2026-12-14.json"), "utf8")).markers;
  assert.deepEqual(markers.map((m) => m.type).sort(), ["BURST", "SEQUENCE_COMPLETE", "WEAKENING_START"]);
  const ws = markers.find((m) => m.type === "WEAKENING_START");
  assert.equal(ws.firstSeenAtUtc, "2026-12-14T17:42:00Z"); // first seen time kept
  assert.deepEqual(fs.readdirSync(dir).sort(), ["markers-2026-12-14.json", "state.json", "turns-2026-12-14.jsonl"]);
  assert.doesNotMatch(JSON.stringify(state), FORBIDDEN);
  assert.doesNotMatch(JSON.stringify(markers), FORBIDDEN);

  // Routes (read-only bodies).
  const cur = currentBody({ dir, nowMs: Date.parse("2026-12-14T18:05:00Z") });
  assert.equal(cur.ok, true);
  assert.equal(cur.markers.length, 3);
  assert.equal(cur.state.status.sequence.state, "BURST_AFTER_WEAKENING");
  const hist = historyBody({ dir, date: "2026-12-14" });
  assert.equal(hist.code, 200);
  assert.equal(hist.body.readings.length, 21);
  assert.equal(hist.body.markers.length, 3);
  assert.equal(historyBody({ dir, date: "2026-12-1" }).code, 400);
  assert.equal(historyBody({ dir, date: "2026-12-13" }).body.reason, "NO_READINGS_FOR_DATE");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("job: v2 unreadable -> V2_UNAVAILABLE with reason, never v1; stale and closed labelled", async () => {
  const fx = caseOf("SEQUENCE_COMPLETE");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vt2-"));
  const r = await runVolumeTurn({ ...deps(fx, dir, { failLatest: true }), now: Date.parse("2026-12-14T17:42:00Z") });
  assert.equal(r.v2Status, "V2_UNAVAILABLE");
  assert.equal(r.newReadings, 0);
  let state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.status.read, "V2_UNAVAILABLE");
  assert.equal(state.status.reason, "V2_FETCH_FAILED");
  assert.equal(state.turns.length, 0);

  // Stale: latest v2 candle ends 17:40Z but it is now 18:30Z (v2 stopped publishing).
  const d = deps(fx, dir);
  d.readV2Fn = (args) => readV2Readings({ ...args, readFn: fakeRepo(fx, Date.parse("2026-12-14T17:42:00Z")) });
  const s = await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T18:30:00Z") });
  assert.equal(s.v2Status, "V2_UNAVAILABLE");
  state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.status.reason, "V2_STALE");
  assert.equal(state.status.lastReading.freshness, "STALE");

  const closed = await runVolumeTurn({ ...deps(fx, dir), now: Date.parse("2026-12-12T17:00:00Z") }); // Saturday
  assert.equal(closed.sessionClosed, true);
  fs.rmSync(dir, { recursive: true, force: true });

  const none = currentBody({ dir: path.join(os.tmpdir(), "e25vt2-missing-dir"), nowMs: Date.now() });
  assert.equal(none.ok, false);
  assert.equal(none.reason, "STATE_NOT_FOUND");
});

test("markers merge: keyed once, first seen kept", () => {
  const a = [{ key: "K1", type: "BURST", candleStartUtc: "2026-12-14T17:50:00Z", firstSeenAtUtc: "T1" }];
  const out = mergeMarkers(a, [{ key: "K1", type: "BURST", candleStartUtc: "2026-12-14T17:50:00Z" },
    { key: "K0", type: "WEAKENING_START", candleStartUtc: "2026-12-14T17:20:00Z" }], "T2");
  assert.deepEqual(out.map((m) => [m.key, m.firstSeenAtUtc]), [["K0", "T2"], ["K1", "T1"]]);
});

// ---------------------------------------------------------------- review fixes (#854)

test("ES bars missing or stale -> sequence UNAVAILABLE (unknown), never 'no weakening'", async () => {
  const fx = caseOf("SEQUENCE_COMPLETE");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vt2-"));
  const d = deps(fx, dir);
  d.readBarsFn = async () => { throw new Error("provider said: secret-ish detail 503"); };
  await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T17:42:00Z") });
  const state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.status.v2Status, "OK");
  assert.deepEqual(
    { s: state.status.sequenceStatus.status, r: state.status.sequenceStatus.reason },
    { s: "UNAVAILABLE", r: "ES_BARS_MISSING" }
  );
  assert.equal(state.status.oneHourWeakening, null);
  assert.equal(state.status.tenMinBurst, null);
  assert.equal(state.status.sequence, null);
  assert.equal(state.sequenceStatus.reason, "ES_BARS_MISSING");
  const mk = JSON.parse(fs.readFileSync(path.join(dir, "markers-2026-12-14.json"), "utf8"));
  assert.equal(mk.sequenceStatus.status, "UNAVAILABLE");
  assert.deepEqual(mk.markers, []);
  const line = JSON.parse(fs.readFileSync(path.join(dir, "turns-2026-12-14.jsonl"), "utf8").trim().split("\n").pop());
  assert.equal(line.sequenceStatus.reason, "ES_BARS_MISSING");
  assert.equal(line.sequence, null);

  // Route: reason codes only, never the provider's text.
  const body = currentBody({ dir, nowMs: Date.parse("2026-12-14T17:43:00Z") });
  assert.equal(body.sequenceStatus.reason, "ES_BARS_MISSING");
  assert.ok(body.state.errors.includes("BARS"));
  assert.doesNotMatch(JSON.stringify(body), /secret-ish|provider said|503/);
  fs.rmSync(dir, { recursive: true, force: true });

  // Stale ES bars: last finished bar 40 min before the reading.
  const { sequenceInputsStatus } = await import("../jobs/updateEngine25VolumeTurn.js");
  const at = Date.parse("2026-12-14T17:41:30Z");
  assert.equal(sequenceInputsStatus({ reading: { eligible: true }, esBars: [{ t: at - 50 * 60_000 }], atMs: at }).reason, "ES_BARS_STALE");
  assert.equal(sequenceInputsStatus({ reading: { eligible: true }, esBars: [{ t: at - 15 * 60_000 }], atMs: at }).status, "OK");
  assert.equal(sequenceInputsStatus({ reading: { eligible: false }, esBars: [{ t: at - 15 * 60_000 }], atMs: at }).reason, "V2_READING_NOT_OK");
});

test("v2 not OK after a completed sequence -> sequence cleared, never shown active", async () => {
  const fx = caseOf("SEQUENCE_COMPLETE");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vt2-"));
  await runVolumeTurn({ ...deps(fx, dir), now: Date.parse("2026-12-14T18:02:00Z") });
  let state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.status.sequence.state, "BURST_AFTER_WEAKENING");
  await runVolumeTurn({ ...deps(fx, dir, { failLatest: true }), now: Date.parse("2026-12-14T18:04:00Z") });
  state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.status.read, "V2_UNAVAILABLE");
  assert.equal(state.ownerSequence, null);
  assert.equal(state.status.sequence, undefined);
  assert.deepEqual(
    { s: state.sequenceStatus.status, r: state.sequenceStatus.reason, a: state.sequenceStatus.asOfCandleUtc },
    { s: "UNAVAILABLE", r: "V2_UNAVAILABLE", a: "2026-12-14T17:50:00Z" }
  );
  assert.doesNotMatch(JSON.stringify({ status: state.status, ownerSequence: state.ownerSequence }), /BURST_AFTER_WEAKENING/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("route ages the state: STALE after 20 min in session, OK outside it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vt2-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ sessionDate: "2026-12-14", updatedAt: "2026-12-14T17:00:00Z", status: { read: "NONE" } }));
  const fresh = currentBody({ dir, nowMs: Date.parse("2026-12-14T17:10:00Z") });
  assert.equal(fresh.status, "OK");
  const stale = currentBody({ dir, nowMs: Date.parse("2026-12-14T17:25:00Z") });
  assert.equal(stale.status, "STALE");
  assert.equal(stale.staleReason, "STATE_NOT_UPDATED");
  const closed = currentBody({ dir, nowMs: Date.parse("2026-12-14T23:30:00Z") }); // after the close
  assert.equal(closed.status, "OK");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("logging is idempotent: lost state does not duplicate lines; history dedupes by candle", async () => {
  const fx = caseOf("SEQUENCE_COMPLETE");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vt2-"));
  await runVolumeTurn({ ...deps(fx, dir), now: Date.parse("2026-12-14T17:42:00Z") });
  fs.rmSync(path.join(dir, "state.json")); // e.g. crash before the state write
  await runVolumeTurn({ ...deps(fx, dir), now: Date.parse("2026-12-14T17:44:00Z") });
  const file = path.join(dir, "turns-2026-12-14.jsonl");
  const lines = fs.readFileSync(file, "utf8").trim().split("\n");
  assert.equal(lines.length, 19);
  fs.appendFileSync(file, `${lines[0]}\n`); // a duplicate written by any other path
  const hist = historyBody({ dir, date: "2026-12-14" });
  assert.equal(hist.body.readings.length, 19);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("codeOnly keeps reason codes and drops provider text", async () => {
  const { codeOnly, sanitizeForRoute } = await import("../logic/engine25/volumeTurn/readVolumeTurnFiles.js");
  assert.equal(codeOnly("BARS:ES:VOLUME_TURN_TIMEOUT ES 8000ms"), "BARS:ES");
  assert.equal(codeOnly("V2_STATUS_NOT_OK:LOW_COVERAGE"), "V2_STATUS_NOT_OK:LOW_COVERAGE");
  assert.equal(codeOnly("fetch failed"), "ERROR");
  const s = sanitizeForRoute({ zone: { reason: "ZONE_TAG_ERROR:boom at x.js:1" }, errors: ["SEQUENCE_ERROR:TypeError: x"], read: "NONE" });
  assert.deepEqual(s, { zone: { reason: "ZONE_TAG_ERROR" }, errors: ["SEQUENCE_ERROR"], read: "NONE" });
});
