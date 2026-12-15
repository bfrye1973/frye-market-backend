// Engine 29 -> Engine 4 shadow feed: append-only day file + read-only route
// bodies (issue #873). SHADOW ONLY, EVIDENCE ONLY.
//
// Day file: ${REPLAY_DATA_DIR:-/var/data}/replay/engine29-for-engine4/YYYY-MM-DD.jsonl
// (same layout rule as the ES bar archive; the date is the CME session date in
// Arizona time, as in the bar archive). One line per change:
//   { kind: "LATEST", ... }  when the latest read changed (asOf / ages ignored)
//   { kind: "EVENT",  ... }  once per (visitId, eventId); a stage change has
//                            its own eventId, so it is a new line, never an edit
// Written only when ENGINE29_FOR_ENGINE4_ENABLED=1 (default OFF), by the
// Engine 29 build (one build at a time: the Engine 29 build lock). The
// reader (readEngine29ForEngine4) works whatever the switch says.
// Lines carry no wall-clock time: everything comes from nowMs, so a replay of
// the same saved state writes the same lines.

import fs from "fs";
import path from "path";
import { sessionDateAz } from "../../barArchive/esBarArchive.js";
import { readEngine29ForEngine4, readJsonCached, DEFAULT_FEED_FILES, readOwnerZonesForFeed } from "./readEngine29ForEngine4.js";
import { buildEngine29ForEngine4, ENGINE29_FOR_ENGINE4_SCHEMA } from "./buildEngine29ForEngine4.js";
import { readStrategySnapshotFile, strategyNodeAt } from "../v2/buildFoundations.js";

export const ENGINE29_FOR_ENGINE4_LINE_SCHEMA = "engine29.forEngine4.line.v1";
export const ENGINE29_FOR_ENGINE4_SWITCH = "ENGINE29_FOR_ENGINE4_ENABLED";
export const DAY_FILE_MAX_BYTES = 16 * 1024 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function engine29ForEngine4Enabled(env = process.env) {
  return String(env?.[ENGINE29_FOR_ENGINE4_SWITCH] ?? "").trim() === "1";
}

export function engine29ForEngine4Dir(env = process.env) {
  const own = String(env?.ENGINE29_FOR_ENGINE4_DIR || "").trim();
  if (own) return own;
  const base = String(env?.REPLAY_DATA_DIR || "").trim().replace(/\/+$/, "") || "/var/data";
  return path.join(base, "replay", "engine29-for-engine4");
}

export const sessionDateOf = (ms) => sessionDateAz(Math.floor(Number(ms) / 1000));

export function dayFilePath(date, dir = engine29ForEngine4Dir()) {
  return path.join(dir, `${date}.jsonl`);
}

// The latest read without the parts that change every call (as-of time, ages).
export function latestChangeKey(latest) {
  const { asOfUtc, freshness, ...rest } = latest || {};
  const f = freshness ? { status: freshness.status, reason: freshness.reason, builtAtUtc: freshness.builtAtUtc } : null;
  return JSON.stringify({ ...rest, freshness: f });
}

const eventKey = (visitId, eventId) => `${visitId}|${eventId}`;

/** What a day file already holds: the last LATEST key and the logged events. */
export function dayFileState(lines) {
  let lastLatestKey = null;
  const events = new Set();
  for (const l of lines) {
    if (l?.kind === "LATEST") lastLatestKey = l.changeKey ?? null;
    else if (l?.kind === "EVENT") events.add(eventKey(l.visitId, l.event?.eventId));
  }
  return { lastLatestKey, events };
}

/**
 * New lines for this cycle (pure). `feeds` = buildEngine29ForEngine4 results
 * for the same nowMs (one per open Engine 26 visit; at least one, for latest).
 * `state` = dayFileState() of the file so far; it is updated in place.
 */
export function newDayFileLines({ feeds, nowMs, date, state }) {
  const out = [];
  const first = feeds[0];
  if (!first) return out;
  const key = latestChangeKey(first.latest);
  if (key !== state.lastLatestKey) {
    out.push({ schema: ENGINE29_FOR_ENGINE4_LINE_SCHEMA, kind: "LATEST", date, writtenAtUtc: new Date(nowMs).toISOString(), changeKey: key, latest: first.latest });
    state.lastLatestKey = key;
  }
  for (const f of feeds) {
    if (f.zoneVisit?.status !== "OK") continue;
    for (const e of f.zoneVisitEvents || []) {
      if (!e.eventId || !e.candleStartUtc || sessionDateOf(Date.parse(e.candleStartUtc)) !== date) continue;
      const k = eventKey(e.visitId, e.eventId);
      if (state.events.has(k)) continue;
      state.events.add(k);
      out.push({ schema: ENGINE29_FOR_ENGINE4_LINE_SCHEMA, kind: "EVENT", date, writtenAtUtc: new Date(nowMs).toISOString(),
        visitId: e.visitId, zoneId: e.zoneId, zone: { low: f.zoneVisit.zoneLow, high: f.zoneVisit.zoneHigh, midline: f.zoneVisit.zoneMidline,
          visitStartedAt: f.zoneVisit.visitStartedAt }, event: e });
    }
  }
  return out;
}

export function readDayFileLines(file) {
  try {
    const st = fs.statSync(file);
    if (st.size > DAY_FILE_MAX_BYTES) return { lines: [], error: "FILE_TOO_LARGE" };
    const lines = [];
    for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
      if (!raw.trim()) continue;
      try { lines.push(JSON.parse(raw)); } catch { /* a torn line is skipped */ }
    }
    return { lines, error: null };
  } catch (error) {
    return { lines: [], error: error?.code === "ENOENT" ? "NOT_FOUND" : "READ_FAILED" };
  }
}

/** Open Engine 26 visits at nowMs from the strategy snapshot (read-only). */
export function openEngine26Visits(engine26Location) {
  const zones = Array.isArray(engine26Location?.zones) ? engine26Location.zones : [];
  return zones.filter((z) => typeof z?.visitId === "string" && z.visitId.startsWith("E26V-") && z.visitStartedAt)
    .map((z) => ({ visitId: z.visitId, visitStartedAt: z.visitStartedAt, zone: { id: z.id ?? null, low: z.lo ?? z.low ?? null, high: z.hi ?? z.high ?? null, midline: z.midline ?? z.mid ?? null } }));
}

/**
 * One cycle's feeds (pure): latest + one per open visit. Same function the
 * live writer and the replay / backfill use.
 */
export function feedsForCycle({ nowMs, output, levelsTrapsMemory, squeezeMemory, engine26Location, zonesFromFile, sessionOpen }) {
  const common = { output, levelsTrapsMemory, squeezeMemory, engine26Location, zonesFromFile, nowMs, ...(sessionOpen ? { sessionOpen } : {}) };
  const visits = openEngine26Visits(engine26Location);
  if (!visits.length) return [buildEngine29ForEngine4(common)];
  return visits.map((v) => buildEngine29ForEngine4({ ...common, zone: v.zone, visitId: v.visitId, visitStartedAt: v.visitStartedAt }));
}

/** Replay (pure): saved cycle states in time order -> the day file lines. */
export function replayDayFileLines(states, { date, priorLines = [] } = {}) {
  const state = dayFileState(priorLines);
  const out = [];
  for (const s of states) {
    if (sessionDateOf(s.nowMs) !== date) continue;
    out.push(...newDayFileLines({ feeds: feedsForCycle(s), nowMs: s.nowMs, date, state }));
  }
  return out;
}

/** Append this cycle's lines (switch ON only). Never throws. */
export function appendEngine29ForEngine4DayFile({ nowMs, env = process.env, dir = engine29ForEngine4Dir(env), inputs = null } = {}) {
  if (!engine29ForEngine4Enabled(env)) return { written: false, reason: "SWITCH_OFF" };
  try {
    const now = Number(nowMs);
    if (!Number.isFinite(now)) return { written: false, reason: "NO_EVALUATION_TIME" };
    const s = inputs || loadCycleInputs(now);
    const date = sessionDateOf(now);
    const file = dayFilePath(date, dir);
    const prior = readDayFileLines(file);
    if (prior.error && prior.error !== "NOT_FOUND") return { written: false, reason: `DAY_FILE_${prior.error}` };
    const lines = newDayFileLines({ feeds: feedsForCycle({ ...s, nowMs: now }), nowMs: now, date, state: dayFileState(prior.lines) });
    if (!lines.length) return { written: false, reason: "NO_CHANGE", file };
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(""), "utf8");
    return { written: true, lines: lines.length, file };
  } catch (error) {
    return { written: false, reason: "WRITE_FAILED", error: String(error?.message || error).slice(0, 200) };
  }
}

// Live inputs from disk (read-only): Engine 29's files + the strategy
// snapshot's Engine 26 location (point in time) + the owner zones via Engine 26.
export function loadCycleInputs(nowMs, files = DEFAULT_FEED_FILES) {
  let engine26Location = null;
  try {
    const snap = strategyNodeAt(readStrategySnapshotFile(), nowMs);
    engine26Location = snap.node?.engine26Location ?? null;
  } catch { engine26Location = null; }
  return {
    output: readJsonCached(files.output),
    levelsTrapsMemory: readJsonCached(files.levelsTraps),
    squeezeMemory: readJsonCached(files.squeeze),
    engine26Location,
    zonesFromFile: readOwnerZonesForFeed(),
  };
}

// ---------- read-only route bodies ----------

const EVENTS_IN_CURRENT = 20;

/** GET /live/engine29-for-engine4[?visitId=&visitStartedAt=&zoneId=&low=&high=&midline=] */
export function engine29ForEngine4CurrentBody(query = {}, { nowMs = Date.now(), env = process.env, read = readEngine29ForEngine4 } = {}) {
  const q = (k) => (typeof query?.[k] === "string" && query[k].trim() ? query[k].trim() : null);
  const zone = q("zoneId") || q("low") ? { id: q("zoneId"), low: q("low"), high: q("high"), midline: q("midline") } : null;
  const feed = read({ nowMs, zone, visitId: q("visitId"), visitStartedAt: q("visitStartedAt") });
  const date = sessionDateOf(nowMs);
  const day = readDayFileLines(dayFilePath(date, engine29ForEngine4Dir(env)));
  const events = day.lines.filter((l) => l.kind === "EVENT");
  return {
    ok: true,
    schema: ENGINE29_FOR_ENGINE4_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    switchOn: engine29ForEngine4Enabled(env),
    servedAt: new Date(nowMs).toISOString(),
    feed,
    today: { date, lines: day.lines.length, dayFile: day.error ?? "OK", eventLines: events.length, lastEvents: events.slice(-EVENTS_IN_CURRENT) },
  };
}

/** GET /live/engine29-for-engine4/history?date=YYYY-MM-DD */
export function engine29ForEngine4HistoryBody({ date } = {}, { env = process.env } = {}) {
  const ds = String(date || "");
  if (!DATE_RE.test(ds) || !Number.isFinite(Date.parse(`${ds}T12:00:00Z`))) {
    return { code: 400, body: { ok: false, reason: "BAD_DATE", expected: "YYYY-MM-DD" } };
  }
  const day = readDayFileLines(dayFilePath(ds, engine29ForEngine4Dir(env)));
  // Counted once: the first LATEST line per change key run and the first line per event.
  const seen = new Set();
  const lines = day.lines.filter((l) => {
    if (l.kind !== "EVENT") return true;
    const k = eventKey(l.visitId, l.event?.eventId);
    return !seen.has(k) && seen.add(k);
  });
  return {
    code: 200,
    body: { ok: day.error === null || day.error === "NOT_FOUND", reason: day.error, shadowOnly: true, evidenceOnly: true, date: ds,
      latestLines: lines.filter((l) => l.kind === "LATEST").length, eventLines: lines.filter((l) => l.kind === "EVENT").length, lines },
  };
}
