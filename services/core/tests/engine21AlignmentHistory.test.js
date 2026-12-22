import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeRecorder, readHistoryDay } from "../logic/engine21AlignmentHistory.js";

const at = (h, m, s = 0) => Date.UTC(2026, 11, 22, h, m, s);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "e21-"));
// Synthetic 10m bars, rising, from days before up to `end` (UTC ms).
const bars = (end, step = 1) => {
  const last = Math.floor(end / 600_000) * 600;
  return Array.from({ length: 900 }, (_, i) => ({ time: last - (899 - i) * 600, close: 5000 + step * i }));
};
const day = (dir, tf) => readHistoryDay({ dir, date: "2026-12-22", tf }).rows;

test("saves each closed candle once, back to the start of Dec 22 AZ, then live", async () => {
  const dir = tmp();
  let t = at(8, 1);
  const tick = makeRecorder({ dir, now: () => t, getBars: async () => bars(t) });
  await tick();
  // 07:00-08:00 UTC: closes 07:10..08:00 (6) and 07:30, 08:00 (2)
  assert.deepEqual([day(dir, "10m").length, day(dir, "30m").length], [6, 2]);
  assert.equal(await tick(), 0);
  assert.deepEqual(day(dir, "10m").map((r) => r.recordedAs).slice(-2), ["REBUILT", "LIVE"]);
  t = at(8, 11);
  assert.equal(await tick(), 1);
  const row = day(dir, "10m").at(-1);
  assert.equal(row.candleClose, "2026-12-22T08:10:00.000Z");
  assert.equal(row.symbols.length, 8);
  assert.deepEqual([row.symbols[0].marketSide, row.symbols[7].marketSide], ["BULL", "BEAR"]);
});

test("after a restart it does not repeat rows and re-saves a cut-off line", async () => {
  const dir = tmp();
  const t = at(8, 1);
  const make = () => makeRecorder({ dir, now: () => t, getBars: async () => bars(t) });
  await make()();
  assert.equal(await make()(), 0);
  const file = path.join(dir, "2026-12-22.jsonl");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").trimEnd().slice(0, -40));
  assert.equal(await make()(), 1);
  assert.equal(readHistoryDay({ dir, date: "2026-12-22" }).count, 8);
});

test("a rebuilt reading never sees later bars", async () => {
  const dir = tmp();
  const t = at(9, 1);
  const crash = bars(t).map((b) => (b.time >= at(8, 0) / 1000 ? { ...b, close: 1 } : b));
  await makeRecorder({ dir, now: () => t, getBars: async () => crash })();
  const rows = day(dir, "10m");
  assert.equal(rows.find((r) => r.candleClose.includes("08:00")).symbols[0].marketSide, "BULL");
  assert.equal(rows.find((r) => r.candleClose.includes("08:10")).symbols[0].marketSide, "BEAR");
});

test("a failed feed is retried, not saved as a gap", async () => {
  const dir = tmp();
  const t = at(8, 1);
  let down = true;
  const getBars = async (p) => {
    if (down && p.includes("QQQ")) throw new Error("down");
    return bars(t);
  };
  const tick = makeRecorder({ dir, now: () => t, getBars });
  assert.equal(await tick(), 0);
  down = false;
  assert.equal(await tick(), 8);
});

test("a late symbol gets 3 minutes, then is saved as NO_DATA; all markets closed saves nothing", async () => {
  const dir = tmp();
  let t = at(7, 11);
  const getBars = async (p) => (p.includes("MDY") ? bars(at(6, 0)) : bars(t));
  const tick = makeRecorder({ dir, now: () => t, getBars });
  assert.equal(await tick(), 0);
  t = at(7, 14);
  assert.equal(await tick(), 1);
  assert.equal(day(dir, "10m")[0].symbols[6].marketSide, "NO_DATA");

  const closed = tmp();
  assert.equal(await makeRecorder({ dir: closed, now: () => t, getBars: async () => bars(at(1, 0)) })(), 0);
  assert.equal(day(closed).length, 0);
});

test("history route input is checked", () => {
  assert.equal(readHistoryDay({ dir: tmp(), date: "../../etc" }).ok, false);
  assert.equal(readHistoryDay({ dir: tmp(), tf: "5m" }).ok, false);
});
