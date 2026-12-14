import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  sessionDateAz, completedBars, mergeDay, archiveTimeframe, readArchive, listArchive, archiveRoot,
  ES_BAR_ARCHIVE_SETTLE_SEC,
} from "../logic/barArchive/esBarArchive.js";
import { inArchiveWindow, runEsBarArchive, maybeRunEsBarArchive, resetEsBarArchiveSchedulerForTests } from "../jobs/archiveEsBars.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "esbars-"));
const AZ = (s) => Date.parse(`${s}-07:00`) / 1000; // "2026-12-02T07:00:00" Arizona -> epoch sec
const bar = (t, v = 100, c = 7400) => ({ time: t, open: c, high: c + 1, low: c - 1, close: c, volume: v });

test("session date: 15:00 AZ starts the next session, 14:55 belongs to today", () => {
  assert.equal(sessionDateAz(AZ("2026-12-02T14:55:00")), "2026-12-02");
  assert.equal(sessionDateAz(AZ("2026-12-02T15:00:00")), "2026-12-03");
  assert.equal(sessionDateAz(AZ("2026-12-02T23:59:00")), "2026-12-03");
  assert.equal(sessionDateAz(AZ("2026-12-03T00:05:00")), "2026-12-03");
});

test("only completed bars past the settle time are archived (forming bar never)", () => {
  const now = AZ("2026-12-02T07:10:00");
  const bars = [bar(AZ("2026-12-02T07:00:00")), bar(AZ("2026-12-02T07:05:00"))];
  // 07:00 bar closes 07:05, settled by 07:07 -> kept; 07:05 bar closes 07:10 -> not settled -> dropped
  const out = completedBars(bars, 300, now);
  assert.deepEqual(out.map((b) => b.time), [AZ("2026-12-02T07:00:00")]);
  assert.equal(ES_BAR_ARCHIVE_SETTLE_SEC, 120);
});

test("bad bars are rejected; ms timestamps are normalized", () => {
  const t = AZ("2026-12-02T07:00:00");
  const out = completedBars([{ ...bar(t), time: t * 1000 }, { ...bar(t + 300), high: 1, low: 2 }, { time: "x" }], 300, t + 3600);
  assert.equal(out.length, 1);
  assert.equal(out[0].time, t);
});

test("merge: same bar twice is counted once; a changed bar is a revision", () => {
  const a = { ...bar(1000), contract: "ESZ6" };
  const m1 = mergeDay([], [a, a]);
  assert.equal(m1.bars.length, 1); assert.equal(m1.added, 1);
  const m2 = mergeDay(m1.bars, [{ ...a }]);
  assert.equal(m2.added, 0); assert.equal(m2.revised, 0);
  const m3 = mergeDay(m1.bars, [{ ...a, volume: 999 }]);
  assert.equal(m3.revised, 1); assert.equal(m3.bars[0].volume, 999);
});

test("contract roll: a day saved as ESZ6 is never overwritten or extended by ESH7 bars", () => {
  const t0 = AZ("2026-12-11T07:30:00");
  const z = [{ ...bar(t0, 900, 7400), contract: "ESZ6" }, { ...bar(t0 + 300, 800, 7401), contract: "ESZ6" }];
  const h = [{ ...bar(t0, 40, 7464), contract: "ESH7" }, { ...bar(t0 + 300, 30, 7465), contract: "ESH7" }, { ...bar(t0 + 600, 20, 7466), contract: "ESH7" }];
  const r = mergeDay(z, h);
  assert.deepEqual(r.bars, z);
  assert.equal(r.revised, 0); assert.equal(r.added, 0); assert.equal(r.contractKept, 3);
  // a new day starts on the new contract
  const n = mergeDay([], h);
  assert.equal(n.added, 3); assert.equal(n.bars[0].contract, "ESH7");
  // same contract revisions still work
  const rv = mergeDay(z, [{ ...bar(t0, 905, 7400), contract: "ESZ6" }]);
  assert.equal(rv.revised, 1);
});

test("contract roll: archive run after the roll keeps old ESZ6 files and starts ESH7 files", () => {
  const root = tmp(); const t0 = AZ("2026-12-11T07:30:00"); const t1 = AZ("2026-12-14T07:30:00");
  archiveTimeframe({ root, tf: "5m", bars: [bar(t0, 900, 7400)], contract: "ESZ6", nowSec: t0 + 3600 });
  const out = archiveTimeframe({ root, tf: "5m", bars: [bar(t0, 40, 7464), bar(t1, 700, 7470)], contract: "ESH7", nowSec: t1 + 3600 });
  const back = readArchive({ root, tf: "5m" });
  assert.deepEqual(back.map((b) => [b.contract, b.volume]), [["ESZ6", 900], ["ESH7", 700]]);
  assert.equal(out.days.find((d) => d.sessionDate === "2026-12-11").contractKept, 1);
});

test("archive writes per-session files, is idempotent, and reads back in order", () => {
  const root = tmp();
  const now = AZ("2026-12-03T14:10:00");
  const bars = [bar(AZ("2026-12-02T14:50:00")), bar(AZ("2026-12-02T15:00:00")), bar(AZ("2026-12-03T07:00:00"))];
  const r1 = archiveTimeframe({ root, tf: "5m", bars, contract: "ESZ6", nowSec: now });
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.days.map((d) => d.sessionDate), ["2026-12-02", "2026-12-03"]);
  const r2 = archiveTimeframe({ root, tf: "5m", bars, contract: "ESZ6", nowSec: now });
  assert.equal(r2.days.reduce((s, d) => s + d.added + d.revised, 0), 0);
  const back = readArchive({ root, tf: "5m", from: "2026-12-02", to: "2026-12-03" });
  assert.equal(back.length, 3);
  assert.ok(back.every((b, i) => i === 0 || b.time > back[i - 1].time));
  assert.equal(back[0].contract, "ESZ6");
  assert.deepEqual(listArchive({ root })["5m"], ["2026-12-02", "2026-12-03"]);
  assert.deepEqual(readArchive({ root, tf: "5m", from: "2026-12-03", to: "2026-12-03" }).length, 2);
});

test("no REPLAY_DATA_DIR -> no root, job refuses", async () => {
  assert.equal(archiveRoot({}), null);
  const out = await runEsBarArchive({ env: {}, fetchBars: async () => ({ bars: [] }) });
  assert.equal(out.ok, false);
});

test("window: Mon-Fri 14:05-14:55 AZ only", () => {
  assert.equal(inArchiveWindow(AZ("2026-12-02T14:10:00") * 1000), true);   // Wednesday
  assert.equal(inArchiveWindow(AZ("2026-12-02T14:00:00") * 1000), false);
  assert.equal(inArchiveWindow(AZ("2026-12-02T07:00:00") * 1000), false);
  assert.equal(inArchiveWindow(AZ("2026-12-05T14:10:00") * 1000), false);  // Saturday
});

test("scheduler: off by default; runs once per day when enabled; a fetch error never throws", async () => {
  resetEsBarArchiveSchedulerForTests();
  const now = AZ("2026-12-02T14:10:00") * 1000;
  assert.equal(await maybeRunEsBarArchive({ env: { REPLAY_DATA_DIR: tmp() }, nowMs: now, logger: {} }), null);
  const env = { REPLAY_DATA_DIR: tmp(), ES_BAR_ARCHIVE_ENABLED: "yes" };
  const fake = async ({ timeframe }) => ({ resolvedSymbol: "ESZ6", bars: [bar(AZ("2026-12-02T07:00:00"))], timeframe });
  const first = await maybeRunEsBarArchive({ env, nowMs: now, logger: {}, fetchBars: fake });
  assert.ok(first && first.ok && first.results.length === 3);
  assert.equal(await maybeRunEsBarArchive({ env, nowMs: now + 600000, logger: {}, fetchBars: fake }), null);
  const broken = await runEsBarArchive({ env, nowMs: now, fetchBars: async () => { throw new Error("provider down"); } });
  assert.equal(broken.ok, false);
  assert.equal(broken.results[0].error, "provider down");
});
