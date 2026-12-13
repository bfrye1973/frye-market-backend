import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { recordIronbeamFills, readRecordedFills, fillKey } from "../logic/trading/ironbeam/ironbeamFillRecorder.js";

const FILLS = [
  { side: "BUY", fillQuantity: 1, fillPrice: 7052.5, timeOrderEvent: 1796977500000, orderId: "A", exchSym: "XCME:MES.H27" },
  { side: "SELL", fillQuantity: 1, fillPrice: 7116.75, timeOrderEvent: 1796998000000, orderId: "B", exchSym: "XCME:MES.H27" },
];
function env() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e8-fills-"));
  return { ENGINE8_PAPER_DATA_DIR: dir, IRONBEAM_LIVE_USERNAME: "L", IRONBEAM_LIVE_PASSWORD: "p", IRONBEAM_LIVE_API_KEY: "k" };
}

test("saves each fill once, keeps it after Ironbeam stops showing it, reads at most every 5 min", async () => {
  const e = env();
  let shown = [FILLS[0]], reads = 0;
  const clientFor = () => ({ getFills: async () => { reads++; return { ok: true, fills: shown }; } });
  const t0 = Date.parse("2026-12-11T14:00:00Z");
  let r = await recordIronbeamFills({ env: e, clientFor, nowMs: t0 });
  assert.deepEqual(r, [{ account: "LIVE", seen: 1, added: 1, total: 1 }]);
  r = await recordIronbeamFills({ env: e, clientFor, nowMs: t0 + 60_000 });
  assert.equal(r[0].skipped, "RECENT");
  shown = FILLS; // same fill again plus a new one
  r = await recordIronbeamFills({ env: e, clientFor, nowMs: t0 + 6 * 60_000 });
  assert.equal(r[0].added, 1);
  shown = []; // after the 15:00 break Ironbeam shows nothing
  await recordIronbeamFills({ env: e, clientFor, nowMs: t0 + 20 * 60_000 });
  const saved = Object.values(readRecordedFills(e, "LIVE").fills).map((f) => [f.side, f.fillPrice]);
  assert.deepEqual(saved, [["BUY", 7052.5], ["SELL", 7116.75]]);
  assert.equal(reads, 3);
});

test("no login configured -> nothing read; a read failure saves nothing", async () => {
  const e = { ENGINE8_PAPER_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "e8-fills-")) };
  assert.deepEqual(await recordIronbeamFills({ env: e, clientFor: () => { throw new Error("should not be called"); } }), []);
  const e2 = env();
  const r = await recordIronbeamFills({ env: e2, clientFor: () => ({ getFills: async () => ({ ok: false, error: "IRONBEAM_AUTH_FAILED" }) }) });
  assert.equal(r[0].error, "IRONBEAM_AUTH_FAILED");
  assert.deepEqual(readRecordedFills(e2, "LIVE").fills, {});
});

test("fill key prefers Ironbeam's id", () => {
  assert.equal(fillKey({ fillId: "F9", orderId: "A" }), "id:F9");
  assert.match(fillKey(FILLS[0]), /^o:A:/);
});
