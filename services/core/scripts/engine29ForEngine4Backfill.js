// Engine 29 -> Engine 4 feed: BACKFILL, run on the server (issue #873 section 7).
// READ ONLY on every source; 0 data calls; writes only its own backfill file.
//
//   node services/core/scripts/engine29ForEngine4Backfill.js --date 2026-12-14 [--write] [--contract ESH7]
//
// What it can rebuild (point in time, same day-file line shape, `backfill: true`):
//   - zoneVisitEvents: from the Levels & Traps and Squeeze event logs Engine 29
//     keeps on the disk (each event has its candle and first-published time),
//     with the Engine 26 visits (visitId E26V-..., start, zone) read from the
//     saved ES Replay snapshots (/var/data/replay/es/<date>/HHMM.json, every ~3
//     min). An event is listed for a visit only if, at that snapshot's time, its
//     candle had finished and it had been published.
// What it cannot rebuild: the `latest` blocks (Active Move, Live 10m, Squeeze,
//   in-zone risk, 1h control). Engine 29 never saved its v2 cards per build
//   (only the latest output and the v1 downstreamContext receipts), so the one
//   LATEST line of a backfilled day reads UNKNOWN (NOT_REBUILDABLE_NO_SAVED_V2_CARDS).
// Limits (reported in the summary): the event logs keep the last 500 events
//   each, so older days may be gone; events logged before the two-stage rule
//   (#868/#870) have no stage; only one contract is listed (default: the log's
//   contract, ESH7 now) and prices are never translated.
//
// Default: dry run (prints counts). --write writes
//   ${REPLAY_DATA_DIR:-/var/data}/replay/engine29-for-engine4-backfill/<date>.jsonl
// (never the live day-file folder) and refuses to overwrite an existing file.
// Evidence only: no buy / sell / GO words, no vote.

import fs from "fs";
import path from "path";
import { readEngine29LevelsTrapsMemory } from "../logic/engine29/v2/levelsTrapsStore.js";
import { readEngine29SqueezeMemory } from "../logic/engine29/v2/squeezeStore.js";
import { normalizeEsContract } from "../logic/engine22/roll/contractRollV1.js";
import { resolveFeedZone, zoneVisitEventsFromLogs, UNKNOWN, FEED_FRESHNESS } from "../logic/engine29/forEngine4/buildEngine29ForEngine4.js";
import { readOwnerZonesForFeed } from "../logic/engine29/forEngine4/readEngine29ForEngine4.js";
import { ENGINE29_FOR_ENGINE4_LINE_SCHEMA, openEngine26Visits, sessionDateOf } from "../logic/engine29/forEngine4/engine29ForEngine4DayFile.js";

const STRATEGY_ID = "intraday_scalp@10m";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseArgs(argv) {
  const a = { date: null, write: false, contract: null, replayRoot: null, outDir: null };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === "--date") a.date = argv[++i];
    else if (k === "--write") a.write = true;
    else if (k === "--contract") a.contract = argv[++i];
    else if (k === "--replay-root") a.replayRoot = argv[++i];
    else if (k === "--out-dir") a.outDir = argv[++i];
  }
  return a;
}

const base = (env) => String(env.REPLAY_DATA_DIR || "").trim().replace(/\/+$/, "") || "/var/data";

// The ES Replay snapshots of one AZ calendar folder, oldest first: { nowMs, engine26Location }.
export function readReplayVisits(dir) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => /^\d{4}\.json$/.test(n)).sort(); } catch { return []; }
  const out = [];
  for (const n of names) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, n), "utf8"));
      const nowMs = Date.parse(j?.snapshotTime ?? j?.generatedAtUtc ?? "");
      const loc = j?.strategies?.[STRATEGY_ID]?.engine26Location ?? null;
      if (Number.isFinite(nowMs)) out.push({ nowMs, engine26Location: loc });
    } catch { /* a bad snapshot is skipped */ }
  }
  return out.sort((x, y) => x.nowMs - y.nowMs);
}

/** Pure: day-file lines from the event logs and the saved visits. */
export function backfillLines({ date, snapshots, levelsTrapsEvents, squeezeEvents, zonesFromFile, contract }) {
  const lines = [];
  const seen = new Set();
  const stats = { snapshots: 0, snapshotsWithVisit: 0, visits: new Set(), events: 0, eventsWithoutStage: 0 };
  const latestUnknown = { value: UNKNOWN, reason: "NOT_REBUILDABLE_NO_SAVED_V2_CARDS", candleStartUtc: null, candleCloseUtc: null, candleTf: null };
  lines.push({
    schema: ENGINE29_FOR_ENGINE4_LINE_SCHEMA, kind: "LATEST", date, backfill: true, writtenAtUtc: null, changeKey: "BACKFILL_UNKNOWN",
    latest: { asOfUtc: null, freshness: { status: FEED_FRESHNESS.UNAVAILABLE, reason: "NOT_REBUILDABLE_NO_SAVED_V2_CARDS" }, contract,
      activeMove: latestUnknown, live10m: latestUnknown, squeeze: latestUnknown, inZoneRisk: latestUnknown, oneHourControl: latestUnknown },
  });
  for (const s of snapshots) {
    if (sessionDateOf(s.nowMs) !== date) continue;
    stats.snapshots += 1;
    const visits = openEngine26Visits(s.engine26Location);
    if (visits.length) stats.snapshotsWithVisit += 1;
    for (const v of visits) {
      stats.visits.add(v.visitId);
      const zone = resolveFeedZone({ zone: v.zone, visitId: v.visitId, visitStartedAt: v.visitStartedAt, engine26Location: s.engine26Location, zonesFromFile });
      const { events } = zoneVisitEventsFromLogs({ levelsTrapsEvents, squeezeEvents, nowMs: s.nowMs, visitId: v.visitId, zone, contract });
      for (const e of events) {
        if (sessionDateOf(Date.parse(e.candleStartUtc)) !== date) continue;
        const k = `${e.visitId}|${e.eventId}`;
        if (seen.has(k)) continue;
        seen.add(k);
        stats.events += 1;
        if (e.type === "TRAP" && !e.stage) stats.eventsWithoutStage += 1;
        lines.push({ schema: ENGINE29_FOR_ENGINE4_LINE_SCHEMA, kind: "EVENT", date, backfill: true, writtenAtUtc: new Date(s.nowMs).toISOString(),
          visitId: e.visitId, zoneId: e.zoneId, zone: { low: zone.low, high: zone.high, midline: zone.midline, visitStartedAt: zone.visitStartedAt }, event: e });
      }
    }
  }
  return { lines, stats: { ...stats, visits: stats.visits.size } };
}

export function runBackfill(argv = process.argv.slice(2), env = process.env) {
  const a = parseArgs(argv);
  if (!a.date || !DATE_RE.test(a.date)) return { ok: false, reason: "USAGE: --date YYYY-MM-DD [--write] [--contract ESH7]" };
  const lt = readEngine29LevelsTrapsMemory();
  const sq = readEngine29SqueezeMemory();
  const contract = normalizeEsContract(a.contract) ?? normalizeEsContract(lt?.contract) ?? null;
  const replayRoot = a.replayRoot || path.join(base(env), "replay", "es");
  // A CME session date (AZ) starts at 15:00 AZ the day before: read both AZ folders.
  const prev = new Date(Date.parse(`${a.date}T12:00:00Z`) - 86400e3).toISOString().slice(0, 10);
  const snapshots = [...readReplayVisits(path.join(replayRoot, prev)), ...readReplayVisits(path.join(replayRoot, a.date))];
  const ltEvents = Array.isArray(lt?.events) ? lt.events : [];
  const sqEvents = Array.isArray(sq?.events) ? sq.events : [];
  const oldest = (evs) => evs.map((e) => e?.barTime).filter(Boolean).sort()[0] ?? null;
  const { lines, stats } = backfillLines({ date: a.date, snapshots, levelsTrapsEvents: ltEvents, squeezeEvents: sqEvents, zonesFromFile: readOwnerZonesForFeed(), contract });
  const summary = {
    ok: true, date: a.date, contract, dryRun: !a.write,
    sources: { levelsTrapsLog: ltEvents.length, oldestTrapLogBar: oldest(ltEvents), squeezeLog: sqEvents.length, oldestSqueezeLogBar: oldest(sqEvents), replaySnapshots: snapshots.length },
    ...stats,
    latestRebuilt: false,
  };
  if (!a.write) return summary;
  const outDir = a.outDir || path.join(base(env), "replay", "engine29-for-engine4-backfill");
  const file = path.join(outDir, `${a.date}.jsonl`);
  if (fs.existsSync(file)) return { ...summary, ok: false, reason: "BACKFILL_FILE_EXISTS", file };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(""), { encoding: "utf8", flag: "wx" });
  return { ...summary, written: lines.length, file };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isDirectRun) {
  const r = runBackfill();
  console.log(JSON.stringify(r, null, 2));
  if (!r.ok) process.exitCode = 1;
}
