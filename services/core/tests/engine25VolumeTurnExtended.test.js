// Engine 25 Volume Turn add-on — EXTENDED stock sessions (PRE / POST), SHADOW.
// SYNTHETIC fixtures only (the shared parity fixture, shifted in time) — no market data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

import { compactV2Reading, readV2Readings, azDateHhmm, V2_EXT_SCHEMA } from "../logic/engine25/volumeTurn/readV2Inputs.js";
import { buildVolumeTurnReading, tenRowFromV2 } from "../logic/engine25/volumeTurn/buildVolumeTurn.js";
import { stockPhaseAt } from "../logic/engine25/volumeTurn/sessions.js";
import { runVolumeTurn } from "../jobs/updateEngine25VolumeTurn.js";
import { currentBody, historyBody } from "../logic/engine25/volumeTurn/readVolumeTurnFiles.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures/engine25VolumeTurn/sequenceParity.json"), "utf8"));
const B = 600_000;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const FORBIDDEN = /\b(BUY|SELL|LONG|SHORT|GO)\b/;
// Regular 14:30Z (09:30 ET) -> PRE 09:00Z (04:00 ET): same session day, same clock alignment.
const TO_PRE = -5.5 * 3_600_000;

function shifted(fx, dt) {
  const sh = (iso_) => iso(Date.parse(iso_) + dt);
  return {
    ten: fx.ten.map((r) => ({ ...r, t: r.t + dt, c: r.c + dt })),
    hourly: fx.hourly.map((h) => ({ ...h, t: h.t + dt, c: h.c + dt, hourStartUtc: sh(h.hourStartUtc), hourEndUtc: sh(h.hourEndUtc) })),
    es: fx.es.map((b) => ({ ...b, t: b.t + dt })),
  };
}
const preFx = () => shifted(FIXTURE.cases.find((c) => c.case === "SEQUENCE_COMPLETE"), TO_PRE);

function totals(row) {
  return {
    status: row.status ?? "OK", volumeBuyPct: row.volumeBuyPct, stocksUpPct: row.stocksUpPct,
    rvolDirectionalPct: row.rvolDirectionalPct ?? row.volumeBuyPct, unusualVolume: row.unusualVolume ?? 10,
    coveragePct: 20, weightedStatus: row.weightedStatus ?? "OK", lowerConfidence: true,
    metricStatus: row.metricStatus ?? { volumeBuyPct: "OK", stocksUpPct: "OK", rvolDirectionalPct: "OK" },
  };
}
function extFile(row, hourRow, phase = "PRE") {
  const f = {
    schema: V2_EXT_SCHEMA, phase, status: "OK", lowerConfidence: true, builtAtUtc: iso(row.t - 30_000),
    publication: { publishedAtUtc: iso(row.t), revision: 1 }, priorRevisions: [],
    tenMinute: { phase, candleStartUtc: iso(row.c), candleEndUtc: iso(row.c + B), durationMinutes: 10,
      views: { all: { totals: totals(row), sectorCards: [] }, sp500: { totals: totals(row) } } },
    oneHour: null,
  };
  if (hourRow) {
    f.oneHour = { phase, hourStartUtc: hourRow.hourStartUtc, hourEndUtc: hourRow.hourEndUtc, durationMinutes: 60, partial: false,
      views: { all: { totals: totals(hourRow), sectorCards: [] }, sp500: { totals: totals(hourRow) } } };
  }
  return f;
}
function fakeExtRepo(fx, nowMs, phase = "PRE") {
  const files = new Map();
  for (const r of fx.ten) {
    if (r.t > nowMs) continue;
    const hour = fx.hourly.find((h) => h.c === r.c && h.t <= nowMs) || null;
    const f = extFile(r, hour, phase);
    files.set(`data/extended/history/${azDateHhmm(r.c).date}/${azDateHhmm(r.c).hhmm}.json`, f);
    files.set("data/extended/engine25_cards_v2_extended.json", f);
  }
  return async (rel, { kind } = {}) => {
    if (kind === "dir") {
      const prefix = `${rel}/`;
      return { entries: [...files.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ name: k.slice(prefix.length), type: "file" })) };
    }
    return files.has(rel) ? { json: JSON.parse(JSON.stringify(files.get(rel))) } : { error: "V2_FETCH_FAILED", httpStatus: 404 };
  };
}
function deps(fx, dir, { failRegular = true } = {}) {
  return {
    dir,
    extendedEnabled: true,
    readV2Fn: (args) => {
      if (args.phase === "REGULAR" && failRegular) return { ok: false, reason: "V2_FETCH_FAILED", readings: [], errors: [] };
      return readV2Readings({ ...args, readFn: fakeExtRepo(fx, args.nowMs) });
    },
    readBarsFn: async ({ now }) => ({
      barsBySymbol: { ES: fx.es.filter((b) => b.t + B <= now).map((b) => ({ timeMs: b.t, open: b.c, high: b.h, low: b.l, close: b.c })) },
      sources: { ES: { symbol: "SYNTH" } }, errors: [], fetchedAt: iso(now),
    }),
    readZonesFn: () => ({ ok: true, zones: [], negotiatedZones: [] }),
  };
}

test("phases: PRE 04:00-09:30, REGULAR, POST to 20:00 ET (17:00 on early-close days); none on weekends/holidays", () => {
  const p = (s) => stockPhaseAt(Date.parse(s)).phase;
  assert.equal(p("2026-12-14T08:59:00Z"), null);
  assert.equal(p("2026-12-14T09:00:00Z"), "PRE");
  assert.equal(p("2026-12-14T14:30:00Z"), "REGULAR");
  assert.equal(p("2026-12-14T21:00:00Z"), "POST");
  assert.equal(p("2026-12-15T01:00:00Z"), null);
  assert.equal(p("2026-12-24T21:30:00Z"), "POST"); // early close day: POST 13:00-17:00 ET
  assert.equal(p("2026-12-24T22:00:00Z"), null);
  assert.equal(p("2026-12-25T15:00:00Z"), null); // holiday
  assert.equal(p("2026-12-13T15:00:00Z"), null); // Sunday
});

test("extended file -> compact reading tagged by phase; a file without a phase is refused", () => {
  const fx = preFx();
  const c = compactV2Reading(extFile(fx.ten[0], null));
  assert.equal(c.phase, "PRE");
  assert.equal(c.lowerConfidence, true);
  assert.equal(tenRowFromV2(c).session, "PRE");
  const bad = extFile(fx.ten[0], null);
  delete bad.phase;
  assert.equal(compactV2Reading(bad), null);
});

test("reader: PRE reads data/extended only; latest of another phase = no reading yet", async () => {
  const fx = preFx();
  const now = fx.ten[3].t + 1;
  const seen = [];
  const readFn = fakeExtRepo(fx, now);
  const r = await readV2Readings({ nowMs: now, phase: "PRE", readFn: async (rel, o) => { seen.push(rel); return readFn(rel, o); } });
  assert.equal(r.ok, true);
  assert.equal(r.readings.length, 4);
  assert.ok(seen.every((p) => p.startsWith("data/extended/")));
  const post = await readV2Readings({ nowMs: now, phase: "POST", readFn });
  assert.deepEqual({ ok: post.ok, latest: post.latest, n: post.readings.length, other: post.latestOtherPhase }, { ok: true, latest: null, n: 0, other: "PRE" });
  assert.equal((await readV2Readings({ nowMs: now, phase: "X", readFn })).reason, "V2_BAD_PHASE");
});

test("read restarts at the phase boundary: REGULAR rows are never used for a POST reading", () => {
  const mk = (session, endIso, vb) => ({ timeframe: "10m", session, sourceTimestamp: endIso, candleStartUtc: iso(Date.parse(endIso) - B),
    runStatus: "OK", status: "OK", eligible: true, volumeBuyPct: vb, stocksUpPct: vb });
  const ten = [mk("REGULAR", "2026-12-14T20:50:00Z", 70), mk("REGULAR", "2026-12-14T21:00:00Z", 70), mk("POST", "2026-12-14T21:10:00Z", 70)];
  const hour = [{ session: "REGULAR", sourceTimestamp: "2026-12-14T21:00:00Z", eligible: true, volumeBuyPct: 30, stocksUpPct: 30 }];
  const r = buildVolumeTurnReading({ tenMinuteSeries: ten, hourlySeries: hour, sourceTimestamp: "2026-12-14T21:10:00Z", session: "POST", now: Date.parse("2026-12-14T21:11:00Z") });
  assert.equal(r.session, "POST");
  assert.equal(r.lowerConfidence, true);
  assert.equal(r.read, "NONE"); // regular 1h and regular 10m run not carried into POST
  assert.equal(r.freshness.hourly, "UNAVAILABLE");
  assert.equal(r.numbers.tenMinute.volumeSideRun, 1);
  // A POST candle evaluated as REGULAR is outside its session.
  const asReg = buildVolumeTurnReading({ tenMinuteSeries: ten, sourceTimestamp: "2026-12-14T21:10:00Z", now: Date.parse("2026-12-14T21:11:00Z") });
  assert.deepEqual([asReg.read, asReg.phaseState], ["SESSION_CLOSED", "PHASE_CLOSED"]);
});

test("job: PRE stream runs the owner sequence on its own files; REGULAR untouched", async () => {
  const fx = preFx();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtx-"));
  const d = deps(fx, dir);
  const r1 = await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T12:12:00Z") }); // 07:12 ET
  assert.equal(r1.sessionClosed, true); // REGULAR is closed
  assert.equal(r1.extendedNewReadings, 19);
  await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T12:32:00Z") });
  let state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.session, "PRE");
  assert.equal(state.status.read, "SESSION_CLOSED"); // REGULAR block keeps SESSION_CLOSED (frontends)
  assert.equal(state.regularPhase, "PHASE_CLOSED");
  assert.equal(state.status.phaseState, "PHASE_CLOSED");
  assert.deepEqual(state.tenMinute ?? [], []); // REGULAR series empty: no PRE row in it
  const pre = state.phases.PRE;
  assert.equal(pre.session, "PRE");
  assert.equal(pre.lowerConfidence, true);
  assert.equal(pre.status.sequence.state, "BURST_AFTER_WEAKENING");
  assert.ok(pre.tenMinute.every((r) => r.session === "PRE"));
  assert.deepEqual(fs.readdirSync(dir).sort(), ["markers-PRE-2026-12-14.json", "state.json", "turns-PRE-2026-12-14.jsonl"]);
  const markers = JSON.parse(fs.readFileSync(path.join(dir, "markers-PRE-2026-12-14.json"), "utf8"));
  assert.equal(markers.session, "PRE");
  assert.deepEqual(markers.markers.map((m) => m.type).sort(), ["BURST", "SEQUENCE_COMPLETE", "WEAKENING_START"]);
  assert.ok(markers.markers.every((m) => m.session === "PRE"));
  assert.doesNotMatch(JSON.stringify(state), FORBIDDEN);

  const cur = currentBody({ dir, nowMs: Date.parse("2026-12-14T12:35:00Z") });
  assert.equal(cur.currentStockPhase, "PRE");
  assert.equal(cur.phaseStatus.PRE, "OK");
  assert.equal(cur.markersBySession.PRE.markers.length, 3);
  assert.deepEqual([cur.markersBySession.PRE.markersFile, cur.markersBySession.POST.markersFile, cur.markersBySession.POST.markersReason],
    ["OK", "NOT_FOUND", "MARKERS_NOT_FOUND"]);
  assert.equal(cur.markers.length, 0); // REGULAR markers unchanged (none)
  const stale = currentBody({ dir, nowMs: Date.parse("2026-12-14T13:10:00Z") });
  assert.equal(stale.phaseStatus.PRE, "STALE");
  const h = historyBody({ dir, date: "2026-12-14", session: "pre" });
  assert.equal(h.body.session, "PRE");
  assert.equal(h.body.readings.length, 21);
  assert.ok(h.body.readings.every((x) => x.session === "PRE"));
  assert.equal(historyBody({ dir, date: "2026-12-14" }).body.reason, "NO_READINGS_FOR_DATE"); // REGULAR log
  assert.equal(historyBody({ dir, date: "2026-12-14", session: "NIGHT" }).code, 400);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("job: extended v2 unreadable -> PRE says V2_UNAVAILABLE, never NONE; disabled -> no extended files", async () => {
  const fx = preFx();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtx-"));
  const d = deps(fx, dir);
  d.readV2Fn = async () => ({ ok: false, reason: "V2_FETCH_FAILED", readings: [], errors: [] });
  await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T12:12:00Z") });
  const state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.phases.PRE.status.read, "V2_UNAVAILABLE");
  assert.equal(state.phases.PRE.status.reason, "V2_FETCH_FAILED");
  assert.equal(state.phases.PRE.sequenceStatus.status, "UNAVAILABLE");
  fs.rmSync(dir, { recursive: true, force: true });

  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtx-"));
  await runVolumeTurn({ ...deps(fx, dir2), extendedEnabled: false, now: Date.parse("2026-12-14T12:12:00Z") });
  assert.deepEqual(fs.readdirSync(dir2), ["state.json"]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir2, "state.json"), "utf8")).phases, undefined);
  fs.rmSync(dir2, { recursive: true, force: true });
});

test("routes report the markers file status (OK / NOT_FOUND / FILE_TOO_LARGE / READ_FAILED)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtm-"));
  const now = Date.parse("2026-12-14T18:00:00Z");
  // No state, no markers file -> NOT_FOUND (unknown), not "no markers".
  let cur = currentBody({ dir, nowMs: now });
  assert.deepEqual([cur.markersFile, cur.markersReason], ["NOT_FOUND", "MARKERS_NOT_FOUND"]);
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ sessionDate: "2026-12-14", updatedAt: "2026-12-14T17:55:00Z", status: { read: "NONE" } }));
  cur = currentBody({ dir, nowMs: now });
  assert.deepEqual([cur.markersFile, cur.markersReason, cur.markers], ["NOT_FOUND", "MARKERS_NOT_FOUND", []]);
  let h = historyBody({ dir, date: "2026-12-14" });
  assert.deepEqual([h.body.markersFile, h.body.markersReason], ["NOT_FOUND", "MARKERS_NOT_FOUND"]);
  // A file with no markers -> OK and [].
  fs.writeFileSync(path.join(dir, "markers-2026-12-14.json"), JSON.stringify({ markers: [] }));
  cur = currentBody({ dir, nowMs: now });
  assert.deepEqual([cur.markersFile, cur.markersReason, cur.markers], ["OK", null, []]);
  // Unparseable -> READ_FAILED; extended session file the same way.
  fs.writeFileSync(path.join(dir, "markers-PRE-2026-12-14.json"), "{not json");
  h = historyBody({ dir, date: "2026-12-14", session: "PRE" });
  assert.deepEqual([h.body.markersFile, h.body.markersReason], ["READ_FAILED", "MARKERS_READ_FAILED"]);
  // Too large -> FILE_TOO_LARGE (size cap 8 MB, never read).
  fs.writeFileSync(path.join(dir, "markers-POST-2026-12-14.json"), Buffer.alloc(8 * 1024 * 1024 + 1, 32));
  h = historyBody({ dir, date: "2026-12-14", session: "POST" });
  assert.deepEqual([h.body.markersFile, h.body.markers], ["FILE_TOO_LARGE", []]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("phaseStatus carries the stream's own unknown state, never OK for an unreadable stream", async () => {
  const fx = preFx();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtx-"));
  const d = deps(fx, dir);
  d.readV2Fn = async () => ({ ok: false, reason: "V2_FETCH_FAILED", readings: [], errors: [] });
  await runVolumeTurn({ ...d, now: Date.parse("2026-12-14T12:12:00Z") });
  const cur = currentBody({ dir, nowMs: Date.parse("2026-12-14T12:13:00Z") });
  assert.equal(cur.phaseStatus.PRE, "V2_UNAVAILABLE");
  assert.equal(cur.phaseStatus.POST, "NO_STATE");
  assert.equal(cur.markersBySession.PRE.markersFile, "NOT_FOUND");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("REGULAR state is written before the extended streams: a hanging PRE read never drops it", async () => {
  const fx = preFx();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e25vtx-"));
  const d = deps(fx, dir);
  d.readV2Fn = (args) => (args.phase === "REGULAR"
    ? Promise.resolve({ ok: false, reason: "V2_FETCH_FAILED", readings: [], errors: [] })
    : new Promise(() => {})); // PRE never answers
  const now = Date.parse("2026-12-14T14:45:00Z"); // 09:45 ET: REGULAR open, PRE in catch-up
  const run = runVolumeTurn({ ...d, now });
  await new Promise((r) => setTimeout(r, 100));
  const state = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  assert.equal(state.session, "REGULAR");
  assert.equal(state.status.read, "V2_UNAVAILABLE");
  assert.equal(state.updatedAt, "2026-12-14T14:45:00Z");
  void run; // left pending on purpose (the job's hard cap ends it in production)
  fs.rmSync(dir, { recursive: true, force: true });
});
