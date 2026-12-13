// Engine 29 v2 — missing-bar stale labels count Globex trading time only
// (issue #848, live finding: Active Move DATA STALE at the Sunday open with
// missingSessionBars: 98 because isEsGlobexSessionOpen's result object was
// read as "open" for every slot, weekend included). SHADOW ONLY. Synthetic data.
import assert from "node:assert/strict";
import test from "node:test";

import { missingSessionSlots, globexOpenAt } from "../logic/engine29/v2/finishedBars.js";
import { isEsGlobexSessionOpen } from "../logic/engine29/isEsGlobexSessionOpen.js";
import { resolveEngine29EsActiveMove } from "../logic/engine29/v2/buildEsActiveMove.js";
import { buildEngine29LiveTenMinuteCard } from "../logic/engine29/v2/buildLiveTenMinuteCard.js";
import { buildEngine29LiveTenMinuteV2 } from "../logic/engine29/v2/buildLiveTenMinuteV2.js";

const MIN = 60 * 1000;
// December: ET = UTC-5. Fri Dec 11, Sun Dec 13, Mon Dec 14 2026.
const ET = (date, hm) => Date.parse(`2026-12-${date}T${hm}:00-05:00`);
const bar = (time, c) => ({ time, open: c, high: c + 1, low: c - 1, close: c });

test("gate: the real isEsGlobexSessionOpen object is read by .open, never as truthy", () => {
  assert.equal(globexOpenAt(isEsGlobexSessionOpen, ET("12", "12:00")), false, "Saturday");
  assert.equal(globexOpenAt(isEsGlobexSessionOpen, ET("14", "17:30")), false, "daily break");
  assert.equal(globexOpenAt(isEsGlobexSessionOpen, ET("14", "10:00")), true);
  assert.equal(globexOpenAt(() => true, 0), true);
  assert.equal(globexOpenAt(() => ({}), 0), false);
});

test("weekend: last 30m bar Fri 16:30 ET, Sunday 18:20 ET (16:20 AZ) -> nothing missing", () => {
  assert.equal(missingSessionSlots(ET("11", "16:30"), ET("13", "18:20"), "30m"), 0, "was 98");
  // Sunday 18:31: the 18:00 slot has finished and is missing
  assert.equal(missingSessionSlots(ET("11", "16:30"), ET("13", "18:31"), "30m"), 1);
  assert.equal(missingSessionSlots(ET("11", "16:50"), ET("13", "18:05"), "10m"), 0);
  assert.equal(missingSessionSlots(ET("11", "16:50"), ET("13", "18:23"), "10m"), 2, "18:00 and 18:10 slots");
});

test("daily break: 17:00-18:00 ET slots are never missing", () => {
  assert.equal(missingSessionSlots(ET("14", "16:30"), ET("14", "18:20"), "30m"), 0);
  assert.equal(missingSessionSlots(ET("14", "16:50"), ET("14", "18:05"), "10m"), 0);
  assert.equal(missingSessionSlots(ET("14", "16:00"), ET("14", "18:20"), "30m"), 1, "the 16:30 slot is still a trading slot");
});

test("Active Move card (default gate): not DATA STALE at the Sunday open", () => {
  const bars30m = [0, 1, 2, 3].map((i) => bar(ET("11", "15:00") + i * 30 * MIN, 7000 + i));
  const card = resolveEngine29EsActiveMove({ parent: null, bars30m, contract: "ESH7", now: ET("13", "18:20") });
  assert.equal(card.freshness.missingSessionBars, 0);
  assert.notEqual(card.staleReason, "FINISHED_30M_BARS_MISSING");
  // a real gap inside the session is still caught
  const later = resolveEngine29EsActiveMove({ parent: null, bars30m, contract: "ESH7", now: ET("13", "19:05") });
  assert.equal(later.freshness.missingSessionBars, 2);
  assert.equal(later.staleReason, "FINISHED_30M_BARS_MISSING");
});

test("Live 10m card (default gate): not stale at the Sunday open or after the daily break", () => {
  const fri = Array.from({ length: 12 }, (_, i) => bar(ET("11", "15:00") + i * 10 * MIN, 7000 + i));
  const atOpen = ET("13", "18:05");
  const read = buildEngine29LiveTenMinuteV2({ esBars: fri, now: atOpen });
  const c = buildEngine29LiveTenMinuteCard({ read, activeMove: { state: "NONE", stale: false }, now: atOpen });
  assert.equal(c.freshness.missingSessionBars, 0);
  assert.notEqual(c.staleReason, "FINISHED_10M_BARS_MISSING");
  const mon = Array.from({ length: 12 }, (_, i) => bar(ET("14", "15:00") + i * 10 * MIN, 7000 + i));
  const afterBreak = ET("14", "18:05");
  const c2 = buildEngine29LiveTenMinuteCard({ read: buildEngine29LiveTenMinuteV2({ esBars: mon, now: afterBreak }), activeMove: { state: "NONE", stale: false }, now: afterBreak });
  assert.equal(c2.freshness.missingSessionBars, 0);
});
