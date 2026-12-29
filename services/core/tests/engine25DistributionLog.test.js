import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { mergeHistory, rebuiltRows } from "../routes/engine25DistributionHistory.js";
import { toLogRow, recordDistributionV2, readDistributionLog, SLOT_MS } from "../logic/engine25/distributionV2Log.js";

const dp = (card) => ({
  schema: "engine25.distributionPressure.v2", rawPressure: card, pressureLabel: "HIGH", integratedState: "X",
  observations: { "4h": { pressure: card, available: true, freshnessState: "FRESH", sourceTimestamp: "2026-12-29T18:00:00Z" }, "1h": { pressure: 50, available: true } },
});

test("records one row per 10-minute slot and reads it back (owner Dec 29 2026)", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlog-")), "log.jsonl");
  const t0 = Math.floor(Date.parse("2026-12-29T18:00:00Z") / SLOT_MS) * SLOT_MS;
  assert.equal(recordDistributionV2(dp(84), { now: t0 + 1000, file }).written, true);
  assert.equal(recordDistributionV2(dp(85), { now: t0 + 5 * 60e3, file }).written, false); // same slot
  assert.equal(recordDistributionV2(dp(70), { now: t0 + SLOT_MS + 1000, file }).written, true);
  const rows = readDistributionLog({ file });
  assert.deepEqual(rows.map((r) => r.card), [84, 70]);
  assert.equal(rows[0].tf["4h"].pressure, 84);
  assert.equal(readDistributionLog({ file, fromMs: t0 + SLOT_MS }).length, 1);
});

test("never throws and ignores non-v2 objects", () => {
  const notADir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dlog-")), "plain-file");
  fs.writeFileSync(notADir, "x");
  const bad = path.join(notADir, "x.jsonl"); // parent is a file: every write fails
  assert.equal(toLogRow({ schema: "old" }), null);
  assert.equal(recordDistributionV2(null, { file: bad }).written, false);
  assert.equal(recordDistributionV2(dp(50), { file: bad }).written, false);
  assert.deepEqual(readDistributionLog({ file: bad }), []);
});

test("history = rebuilt Oct 28 - Dec 29 rows, then live rows take over", () => {
  const rb = rebuiltRows();
  assert.ok(rb.length > 800 && rb.every((r) => r.card >= 0 && r.card <= 100));
  const live = [{ t: rb[rb.length - 1].t - 1000, card: 50 }];
  const m = mergeHistory(rb, live);
  assert.equal(m[m.length - 1].source, "live");
  assert.ok(m.every((r, i) => i === 0 || r.t >= m[i - 1].t));
});
