// services/core/tests/engine12ReplaySlimGzip.test.js
// Dec 10 2026 (Engine 11 / Engine 14): compressed, de-duplicated ES Replay
// snapshots on a 3-minute + decision-change cadence, gz-aware readers, and a
// size cap on retention. Synthetic fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

import {
  runReplayArchive,
  decideReplayCadence,
  replayDecisionFingerprint,
  compactEngine10InStrategyForReplay,
} from "../jobs/archiveEsReplaySnapshot.js";
import {
  listEsSnapshotTimes,
  resolveEsSnapshotFile,
  readEsReplaySnapshot,
  dedupeEsReplaySnapshot,
  hydrateEsReplaySnapshot,
  REPLAY_REF_KEY,
} from "../logic/replay/esReplayFiles.js";
import { listEsReplayTimes, esReplaySnapshotPath } from "../routes/replay.js";
import { lookupReplayWindow } from "../logic/investigator/lookupReplayWindow.js";
import { selectSizeCapDeletions, runReplayRetention } from "../jobs/cleanupEsReplayRetention.js";

const BIG = "x".repeat(2000);

function tradeRecord() {
  return {
    tradeId: "TRD-ES-test-1",
    status: "CLOSED",
    setup: {
      candidateId: "C1",
      confluence: {
        context: {
          reaction: {
            engine3V5: {
              canonical: { direction: "SHORT" },
              evidence: {
                oneMinute: { current: { normalized: { bars: [BIG], validBarCount: 9 }, candleFacts: [BIG], zoneRelation: [BIG], control: "SELLERS" } },
                fiveMinute: { current: { normalized: { bars: [BIG] }, candleFacts: [BIG] } },
                tenMinute: { current: { normalized: { bars: [BIG] } } },
              },
              trace: { evidence: { copy: BIG }, contact: { ok: true } },
            },
          },
        },
      },
    },
  };
}

function makeSource({ e8Status = "WAITING" } = {}) {
  const e25 = { sectorBreadth: { snapshots: [BIG, BIG] }, marketHealth: { score: 50 } };
  const journal = tradeRecord();
  return {
    ok: true,
    schema: "strategy.snapshot.test.v1",
    generatedAtUtc: "2026-07-27T20:00:00.000Z",
    snapshotTime: "2026-07-27T20:00:00.000Z",
    symbol: "ES",
    engine25Context: e25,
    strategies: {
      "intraday_scalp@10m": {
        strategyId: "intraday_scalp@10m",
        permission: { permission: "STAND_DOWN" },
        engine8PaperOrder: { status: e8Status },
        engine10JournalAttachment: { tradeId: "TRD-ES-test-1", status: "CLOSED" },
        engine10Journal: journal,
        engine10Lifecycle: journal,
        engine25Context: JSON.parse(JSON.stringify(e25)),
        strategyTimeline: { state: "SETTING_UP" },
      },
      "minor_swing@1h": { strategyId: "minor_swing@1h", engine25Context: JSON.parse(JSON.stringify(e25)) },
      "subminute_scalp@10m": { laneId: "subminute", strategyId: "subminute_scalp@10m" },
    },
  };
}

function fixture(source = makeSource()) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e12-slim-"));
  const sourceFile = path.join(root, "strategy-snapshot-es.json");
  const replayRoot = path.join(root, "replay", "es");
  fs.writeFileSync(sourceFile, JSON.stringify(source));
  return { root, sourceFile, replayRoot, markerIndexFile: path.join(replayRoot, "markers", "m.jsonl") };
}

const run = (f, iso) => runReplayArchive({ now: new Date(iso), sourceFile: f.sourceFile, replayRoot: f.replayRoot, markerIndexFile: f.markerIndexFile, everyMinutes: 3 });

test("writes a compressed, de-duplicated snapshot that reads back in the old shape", () => {
  const f = fixture();
  const r = run(f, "2026-07-27T20:18:00.000Z"); // 13:18 AZ, scheduled minute
  assert.equal(r.replayWritten, true);
  assert.ok(r.file.endsWith("1318.json.gz"));
  assert.equal(r.cadenceReason, "SCHEDULED_EVERY_3_MIN");

  const stored = JSON.parse(zlib.gunzipSync(fs.readFileSync(r.file)));
  const lane = stored.strategies["intraday_scalp@10m"];
  assert.deepEqual(lane.engine25Context, { [REPLAY_REF_KEY]: "root.engine25Context" });
  assert.deepEqual(lane.engine10Lifecycle, { [REPLAY_REF_KEY]: "engine10Journal" });
  // Engine 3 raw arrays are compacted inside the trade record; the decision survives.
  const e3 = lane.engine10Journal.setup.confluence.context.reaction.engine3V5;
  assert.equal(e3.evidence.oneMinute.current.normalized, undefined);
  assert.equal(e3.evidence.oneMinute.current.control, "SELLERS");
  assert.equal(e3.trace.evidence, undefined);
  assert.match(lane.engine10Journal.replayRecordVersion.sha256OfFullRecord, /^[0-9a-f]{64}$/);
  assert.equal(lane.engine10Journal.replayRecordVersion.tradeId, "TRD-ES-test-1");

  const full = readEsReplaySnapshot(r.file);
  const h = full.strategies["intraday_scalp@10m"];
  assert.deepEqual(h.engine25Context, full.engine25Context);
  assert.deepEqual(h.engine10Lifecycle, h.engine10Journal);
  assert.deepEqual(full.strategies["minor_swing@1h"].engine25Context, full.engine25Context);
});

test("cadence: every 3 minutes, plus any decision change; no overwrite of plain files", () => {
  const f = fixture();
  assert.equal(run(f, "2026-07-27T20:18:00.000Z").replayWritten, true);
  const skip = run(f, "2026-07-27T20:19:00.000Z");
  assert.equal(skip.replayWritten, false);
  assert.equal(skip.reason, "REPLAY_CADENCE_NOT_DUE");

  fs.writeFileSync(f.sourceFile, JSON.stringify(makeSource({ e8Status: "FILLED" })));
  const changed = run(f, "2026-07-27T20:20:00.000Z");
  assert.equal(changed.replayWritten, true);
  assert.equal(changed.cadenceReason, "DECISION_CHANGED");

  // An existing plain file for a minute is never replaced.
  const day = path.join(f.replayRoot, "2026-07-27");
  fs.writeFileSync(path.join(day, "1321.json"), JSON.stringify({ old: true }));
  const dup = run(f, "2026-07-27T20:21:00.000Z");
  assert.equal(dup.replayWritten, false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(day, "1321.json"), "utf8")).old, true);
});

test("decideReplayCadence and fingerprint units", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e12-cad-"));
  const stateFile = path.join(dir, "s.json");
  const a = replayDecisionFingerprint(makeSource());
  const b = replayDecisionFingerprint(makeSource({ e8Status: "FILLED" }));
  assert.notEqual(a, b);
  assert.equal(decideReplayCadence({ timeHHMM: "0931", fingerprint: a, stateFile, everyMinutes: 3 }).write, true); // no state yet
  fs.writeFileSync(stateFile, JSON.stringify({ fingerprint: a }));
  assert.equal(decideReplayCadence({ timeHHMM: "0931", fingerprint: a, stateFile, everyMinutes: 3 }).write, false);
  assert.equal(decideReplayCadence({ timeHHMM: "0933", fingerprint: a, stateFile, everyMinutes: 3 }).write, true);
  assert.equal(decideReplayCadence({ timeHHMM: "0931", fingerprint: b, stateFile, everyMinutes: 3 }).write, true);
});

test("readers see plain and compressed files the same way", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e12-read-"));
  // routes/replay.js resolves ES days under <dataDir>/replay/es
  const day = path.join(dataDir, "replay", "es", "2026-12-09");
  fs.mkdirSync(day, { recursive: true });
  const snap = { schema: "engine12.multiStrategyReplay.v1", engine25Context: { a: 1 }, strategies: { s: { engine25Context: { a: 1 } } } };
  fs.writeFileSync(path.join(day, "0900.json"), JSON.stringify(snap));
  fs.writeFileSync(path.join(day, "0903.json.gz"), zlib.gzipSync(JSON.stringify(dedupeEsReplaySnapshot(snap))));

  assert.deepEqual(listEsSnapshotTimes(day), ["0900", "0903"]);
  assert.ok(resolveEsSnapshotFile(day, "0903").endsWith(".json.gz"));
  assert.deepEqual(readEsReplaySnapshot(resolveEsSnapshotFile(day, "0903")), snap);
  assert.deepEqual(readEsReplaySnapshot(resolveEsSnapshotFile(day, "0900")), snap);

  assert.deepEqual(listEsReplayTimes(dataDir, "2026-12-09"), ["0900", "0903"]);
  assert.ok(esReplaySnapshotPath(dataDir, "2026-12-09", "0903").endsWith("0903.json.gz"));

  const look = lookupReplayWindow({ root: path.join(dataDir, "replay", "es"), date: "2026-12-09", time: "0904", windowMinutes: 5 });
  assert.equal(look.ok, true);
  assert.equal(look.selection.selectedTime, "0903");
  assert.equal(look.provenance.replayRelativePath, "2026-12-09/0903.json.gz");
  assert.deepEqual(look.replay, snap);
});

test("hydrate leaves old files (no references) untouched", () => {
  const old = { strategies: { s: { engine25Context: { real: true }, engine10Lifecycle: { x: 1 }, engine10Journal: { x: 2 } } } };
  assert.deepEqual(hydrateEsReplaySnapshot(JSON.parse(JSON.stringify(old))), old);
});

test("compactEngine10InStrategyForReplay keeps the record and its version", () => {
  const rec = tradeRecord();
  const out = compactEngine10InStrategyForReplay({ engine10Journal: rec, engine10Lifecycle: rec });
  assert.equal(out.engine10Journal, out.engine10Lifecycle);
  assert.equal(out.engine10Journal.status, "CLOSED");
  assert.equal(out.engine10Journal.replayRecordVersion.engine3RawEvidenceCompacted, true);
  assert.ok(JSON.stringify(out).length < JSON.stringify(rec).length / 2);
});

test("size cap: oldest days first, never the newest two", () => {
  const dated = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"].map((name) => ({ name, bytes: 10 }));
  assert.deepEqual(selectSizeCapDeletions({ dated, totalBytes: 40, capBytes: 25 }).map((d) => d.name), ["2026-12-01", "2026-12-02"]);
  assert.deepEqual(selectSizeCapDeletions({ dated, totalBytes: 40, capBytes: 5 }).map((d) => d.name), ["2026-12-01", "2026-12-02"]);
  assert.deepEqual(selectSizeCapDeletions({ dated, totalBytes: 40, capBytes: 50 }), []);
});

test("retention dry run lists size-cap folders inside the 14-day window", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e12-ret-"));
  for (const d of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]) {
    fs.mkdirSync(path.join(root, d));
    fs.writeFileSync(path.join(root, d, "0900.json.gz"), Buffer.alloc(1000));
  }
  const prev = process.env.ES_REPLAY_MAX_BYTES;
  process.env.ES_REPLAY_MAX_BYTES = "2500";
  try {
    const r = runReplayRetention({ now: new Date("2026-12-10T15:00:00Z"), replayRoot: root, dryRun: true, updateHealth: false });
    assert.equal(r.deletionAllowed, false);
    assert.deepEqual(r.sizeCapDirectories.map((d) => d.name), ["2026-12-07", "2026-12-08"]);
    for (const d of ["2026-12-07", "2026-12-08"]) assert.ok(fs.existsSync(path.join(root, d)));
  } finally {
    if (prev === undefined) delete process.env.ES_REPLAY_MAX_BYTES; else process.env.ES_REPLAY_MAX_BYTES = prev;
  }
});
