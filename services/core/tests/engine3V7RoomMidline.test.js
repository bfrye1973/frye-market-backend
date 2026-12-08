// Engine 3 v7 — rule 17 room check MODE (owner Dec 7 2026): CURRENT (default) | MIDLINE | OFF.
// SYNTHETIC ONLY: zone shapes and prices are made-up numbers in the shape of the Dec 6 / Dec 7 cases
// (no Replay snapshot, no licensed market bars).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ENGINE3_V7_CONFIG, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { checkEntry, strategy1Stop, normalizeRoomCheckMode } from "../logic/engine3/v7/entryChecks.js";
import { engine3V7RoomCheckMode } from "../logic/engine3/v7/runEngine3V7.js";
import { buildReactionV7 } from "../logic/traderView/engine3V7Cards.js";

const M = 60000;
const T = Date.parse("2026-12-06T23:11:30Z"); // 16:11:30 AZ
const zone = (low, high) => ({ low, high, midline: (low + high) / 2, width: high - low });
const Z = zone(7268, 7308);          // mid 7,288
const UP = zone(7335.25, 7373.25);   // mid 7,354.25
const TIGHT_UP = zone(7318.25, 7338.25); // mid 7,328.25 = 40.25 above 7,288
const dec = (direction, extra = {}) => ({ direction, heldCycles: 2, establishedAtMs: T - 20 * M, establishedPrice: direction === "LONG" ? 7300 : 7345, ...extra });
const visit = (approachSide) => ({ active: true, startedAtMs: T - 60 * M, approachSide });
function ent(d, price, { z = Z, above = null, below = null, approach = "ABOVE", on } = {}) {
  return checkEntry({ decision: d, visit: visit(approach), location: { zone: z, priceInZoneOrBand: true, nearestAbove: above, nearestBelow: below },
    zone: {}, bars1m: [], bars5m: [], bars10m: [], price, now: T, ...(on === undefined ? {} : { roomMode: on }) });
}
const codes = (e) => e.blockers.map((b) => b.code);

test("config: mode default CURRENT, labelled OWNER_LOCKED; minRoomR stays 1.5 OWNER_LOCKED; env reader + alias", () => {
  assert.equal(ENGINE3_V7_CONFIG.entry.roomCheckMode, "CURRENT");
  assert.equal(ENGINE3_V7_PROVENANCE["entry.roomCheckMode"], "OWNER_LOCKED");
  assert.equal(ENGINE3_V7_CONFIG.entry.roomMidlineToMidline, undefined, "boolean switch replaced by the mode");
  assert.equal(ENGINE3_V7_CONFIG.entry.minRoomR, 1.5);
  assert.equal(ENGINE3_V7_PROVENANCE["entry.minRoomR"], "OWNER_LOCKED");
  assert.equal(ENGINE3_V7_CONFIG.entry.tooLateR, 1.0);
  assert.equal(ENGINE3_V7_CONFIG.entry.strategy1StopPctBeyondZoneEdge, 0.0025, "stop unchanged");
  assert.equal(engine3V7RoomCheckMode({}), "CURRENT");
  for (const [v, m] of [["CURRENT", "CURRENT"], ["midline", "MIDLINE"], [" off ", "OFF"], ["Off", "OFF"], ["bogus", "CURRENT"], ["", "CURRENT"]])
    assert.equal(engine3V7RoomCheckMode({ ENGINE3_V7_ROOM_CHECK_MODE: v }), m, v);
  for (const v of ["yes", "true", "on", "1", " YES "]) assert.equal(engine3V7RoomCheckMode({ ENGINE3_V7_ROOM_MIDLINE_ENABLED: v }), "MIDLINE");
  for (const v of ["no", "off", "0", "", "maybe"]) assert.equal(engine3V7RoomCheckMode({ ENGINE3_V7_ROOM_MIDLINE_ENABLED: v }), "CURRENT");
  assert.equal(engine3V7RoomCheckMode({ ENGINE3_V7_ROOM_CHECK_MODE: "OFF", ENGINE3_V7_ROOM_MIDLINE_ENABLED: "yes" }), "OFF", "mode var wins over the alias");
  assert.equal(normalizeRoomCheckMode(undefined), "CURRENT"); assert.equal(normalizeRoomCheckMode(true), "CURRENT");
});

test("Dec 6 shape LONG @ 7,311.5: CURRENT blocked at ~0.69R (current price), MIDLINE passes at ~1.73R", () => {
  assert.equal(strategy1Stop("LONG", Z), 7249.75);
  const off = ent(dec("LONG"), 7311.5, { above: UP });
  assert.deepEqual(codes(off), ["ROOM_TO_TARGET_BELOW_1_5R"]);
  assert.equal(off.room.roomR, 0.692308); // (7354.25 - 7311.5) / (7311.5 - 7249.75)
  assert.deepEqual(off.room.midlineToMidline, { mode: "CURRENT", fromMidline: 7288, toMidline: 7354.25, rewardPts: 66.25, riskPts: 38.25, roomR: 1.732026, wouldBlock: false });
  assert.equal(off.room.rule17Basis, undefined);
  assert.equal(off.tooLate.basis, "RR_NOW_VS_TARGET");
  const on = ent(dec("LONG"), 7311.5, { above: UP, on: "MIDLINE" });
  assert.equal(on.entryOk, true, JSON.stringify(on.blockers));
  assert.equal(on.room.rule17Basis, "MIDLINE_TO_MIDLINE");
  assert.equal(on.room.roomR, 0.692308, "current-price R still recorded");
  assert.equal(on.room.midlineToMidline.roomR, 1.732026);
  assert.equal(on.room.midlineToMidline.mode, "MIDLINE");
  assert.equal(on.tooLate.basis, "RUN_FROM_CALL_VS_STOP");
  assert.equal(on.tooLate.rrNow, 0.692308); assert.equal(on.tooLate.rrNowBelowMinRoomR, true); assert.equal(on.tooLate.late, false);
  // Config switch gives the same result as the argument.
  const cfg = { ...ENGINE3_V7_CONFIG, entry: { ...ENGINE3_V7_CONFIG.entry, roomCheckMode: "MIDLINE" } };
  const viaCfg = checkEntry({ decision: dec("LONG"), visit: visit("ABOVE"), location: { zone: Z, priceInZoneOrBand: true, nearestAbove: UP }, zone: {}, price: 7311.5, now: T, config: cfg });
  assert.deepEqual(viaCfg, on);
});

test("tight pair (next midline ~40 pts away): MIDLINE still blocks (1.05R)", () => {
  const on = ent(dec("LONG"), 7300, { above: TIGHT_UP, on: "MIDLINE" });
  assert.deepEqual(codes(on), ["ROOM_TO_TARGET_BELOW_1_5R"]);
  assert.equal(on.room.midlineToMidline.roomR, 1.052288);
  assert.match(on.blockers[0].text, /room 1\.052288R midline→midline < 1\.5R/);
  assert.equal(ent(dec("LONG"), 7300, { above: TIGHT_UP }).room.midlineToMidline.wouldBlock, true);
});

test("SHORT mirror: zone 7,335.25-7,373.25 @ 7,331, next zone 7,268-7,308 below: CURRENT blocked ~0.71R, MIDLINE passes ~1.77R; tight pair blocks", () => {
  assert.equal(strategy1Stop("SHORT", UP), 7391.75);
  const off = ent(dec("SHORT"), 7331, { z: UP, below: Z, approach: "BELOW" });
  assert.deepEqual(codes(off), ["ROOM_TO_TARGET_BELOW_1_5R"]);
  assert.equal(off.room.roomR, 0.707819);
  const on = ent(dec("SHORT"), 7331, { z: UP, below: Z, approach: "BELOW", on: "MIDLINE" });
  assert.equal(on.entryOk, true, JSON.stringify(on.blockers));
  assert.deepEqual(on.room.midlineToMidline, { mode: "MIDLINE", fromMidline: 7354.25, toMidline: 7288, rewardPts: 66.25, riskPts: 37.5, roomR: 1.766667, wouldBlock: false });
  const tight = ent(dec("SHORT"), 7331, { z: UP, below: zone(7294, 7314), approach: "BELOW", on: "MIDLINE" }); // mid 7,304 = 50.25 below
  assert.deepEqual(codes(tight), ["ROOM_TO_TARGET_BELOW_1_5R"]);
  assert.equal(tight.room.midlineToMidline.roomR, 1.34);
});

test("next zone unknown: not blocking in every mode", () => {
  for (const on of [undefined, "CURRENT", "MIDLINE", "OFF"]) {
    const e = ent(dec("LONG"), 7311.5, { on });
    assert.equal(e.entryOk, true, JSON.stringify(e.blockers));
    assert.equal(e.room.source, "UNKNOWN_NOT_BLOCKING");
    assert.equal(e.room.midlineToMidline.roomR, null); assert.equal(e.room.midlineToMidline.wouldBlock, false);
  }
  // A next zone that is not beyond price is ignored exactly as today.
  assert.equal(ent(dec("LONG"), 7311.5, { above: zone(7305, 7340), on: "MIDLINE" }).room.midlineToMidline.roomR, null);
});

test("rule 22 in MIDLINE: a real chase (run >= 1R from the call) still blocks TOO_LATE; a small run does not", () => {
  // Call at 7,280: R = 7,280 - 7,249.75 = 30.25; price 7,311.5 ran 31.5 = 1.04R.
  const chase = ent(dec("LONG", { establishedPrice: 7280 }), 7311.5, { above: UP, on: "MIDLINE" });
  assert.ok(codes(chase).includes("TOO_LATE"), JSON.stringify(chase.blockers));
  assert.equal(chase.blockers.find((b) => b.code === "TOO_LATE").rule, 22);
  assert.equal(chase.tooLate.late, true); assert.equal(chase.tooLate.runR, 1.041322);
  assert.equal(chase.entryOk, false);
  assert.ok(!codes(chase).includes("ROOM_TO_TARGET_BELOW_1_5R"), "rule 17 passes midline->midline; rule 22 is what stops the chase");
  // SHORT chase mirror: call at 7,360, R = 31.75; price 7,326 ran 34 = 1.07R.
  const sChase = ent(dec("SHORT", { establishedPrice: 7360 }), 7326, { z: UP, below: Z, approach: "BELOW", on: "MIDLINE" });
  assert.ok(codes(sChase).includes("TOO_LATE"));
  // Small run from the call (Dec 6 shape, call at 7,300): no TOO_LATE.
  assert.ok(!codes(ent(dec("LONG"), 7311.5, { above: UP, on: "MIDLINE" })).includes("TOO_LATE"));
  // CURRENT: rule 22 exactly as before (target known -> R:R now, no separate TOO_LATE blocker).
  const off = ent(dec("LONG", { establishedPrice: 7280 }), 7311.5, { above: UP });
  assert.deepEqual(codes(off), ["ROOM_TO_TARGET_BELOW_1_5R"]);
  assert.equal(off.tooLate.late, true); assert.equal(off.tooLate.rrNowBelowMinRoomR, undefined);
});

test("CURRENT: entry record shape unchanged except the added room.midlineToMidline shadow block", () => {
  const off = ent(dec("LONG"), 7311.5, { above: UP });
  const exp = ent(dec("LONG"), 7311.5, { above: UP, on: "CURRENT" });
  assert.deepEqual(off, exp);
  assert.deepEqual(Object.keys(off.room), ["target", "targetRule", "riskPts", "roomR", "roomRNearEdgeT1", "roomRMidlineT2", "source", "midlineToMidline"]);
  assert.deepEqual(Object.keys(off.tooLate), ["runR", "rrNow", "basis", "late"]);
  assert.deepEqual(Object.keys(off).sort(), ["blockers", "ema10", "entryOk", "room", "scoring", "stop", "timing", "tooLate", "trend"]);
});

test("orchestrator: env read only in runEngine3V7Cycle, only when not CURRENT; buildEngine3V7 passes args.roomCheckMode", () => {
  const src = fs.readFileSync(new URL("../logic/engine3/v7/runEngine3V7.js", import.meta.url), "utf8");
  assert.match(src, /const envMode = args\?\.roomCheckMode === undefined \? engine3V7RoomCheckMode\(process\.env\) : null;/);
  assert.match(src, /const roomEnv = envMode && envMode !== "CURRENT" \? \{ roomCheckMode: envMode \} : \{\};/);
  assert.match(src, /roomMode: args\.roomCheckMode === undefined \? undefined : normalizeRoomCheckMode\(args\.roomCheckMode\)/);
  const snap = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  assert.ok(!/ROOM_MIDLINE|ROOM_CHECK_MODE/.test(snap), "no snapshot change: the cycle reads the env var itself");
});

// ---------- Mode OFF (owner 17:35 AZ Dec 7: "remove the room block, I am just trading zone to zone") ----------

test("OFF: Dec 6 16:11 shape (0.69R) and a tight pair both pass rule 17; both R values still recorded", () => {
  const d6 = ent(dec("LONG"), 7311.5, { above: UP, on: "OFF" });
  assert.equal(d6.entryOk, true, JSON.stringify(d6.blockers));
  assert.equal(d6.room.roomR, 0.692308);
  assert.deepEqual(d6.room.midlineToMidline, { mode: "OFF", fromMidline: 7288, toMidline: 7354.25, rewardPts: 66.25, riskPts: 38.25, roomR: 1.732026, wouldBlock: false });
  assert.equal(d6.room.rule17Basis, "OFF_NOT_BLOCKING"); assert.equal(d6.room.currentWouldBlock, true);
  assert.equal(d6.tooLate.basis, "RUN_FROM_CALL_VS_STOP"); assert.equal(d6.tooLate.late, false); assert.equal(d6.tooLate.rrNowBelowMinRoomR, true);
  const tight = ent(dec("LONG"), 7300, { above: TIGHT_UP, on: "OFF" });
  assert.equal(tight.entryOk, true, JSON.stringify(tight.blockers));
  assert.equal(tight.room.midlineToMidline.roomR, 1.052288); assert.equal(tight.room.midlineToMidline.wouldBlock, true);
  const sTight = ent(dec("SHORT"), 7331, { z: UP, below: zone(7294, 7314), approach: "BELOW", on: "OFF" });
  assert.equal(sTight.entryOk, true, JSON.stringify(sTight.blockers));
  // Config route gives the same result as the argument.
  const cfg = { ...ENGINE3_V7_CONFIG, entry: { ...ENGINE3_V7_CONFIG.entry, roomCheckMode: "OFF" } };
  assert.deepEqual(checkEntry({ decision: dec("LONG"), visit: visit("ABOVE"), location: { zone: Z, priceInZoneOrBand: true, nearestAbove: UP }, zone: {}, price: 7311.5, now: T, config: cfg }), d6);
});

test("OFF: a real chase (>= 1.0R run from the call) is still blocked by rule 22 TOO_LATE, LONG and SHORT", () => {
  const chase = ent(dec("LONG", { establishedPrice: 7280 }), 7311.5, { above: UP, on: "OFF" });
  assert.deepEqual(codes(chase), ["TOO_LATE"]);
  assert.equal(chase.blockers[0].rule, 22); assert.equal(chase.tooLate.runR, 1.041322); assert.equal(chase.entryOk, false);
  const sChase = ent(dec("SHORT", { establishedPrice: 7360 }), 7326, { z: UP, below: Z, approach: "BELOW", on: "OFF" });
  assert.deepEqual(codes(sChase), ["TOO_LATE"]);
  // Just under 1.0R: no block. Call 7,280 (R 30.25), price 7,310 ran 30 = 0.99R.
  assert.equal(ent(dec("LONG", { establishedPrice: 7280 }), 7310, { above: UP, on: "OFF" }).entryOk, true);
});

test("OFF: rule 16 (no LONG into the top from below / SHORT into the bottom from above) still blocks", () => {
  const l = ent(dec("LONG", { establishedPrice: 7302 }), 7303, { above: UP, approach: "BELOW", on: "OFF" });
  assert.ok(codes(l).includes("NO_LONG_INTO_TOP_FROM_BELOW"), JSON.stringify(l.blockers));
  const sh = ent(dec("SHORT", { establishedPrice: 7340 }), 7339, { z: UP, below: Z, approach: "ABOVE", on: "OFF" });
  assert.ok(codes(sh).includes("NO_SHORT_INTO_BOTTOM_FROM_ABOVE"), JSON.stringify(sh.blockers));
});

test("CURRENT: same blockers and rule 17 / 22 records as the old OFF switch (today's rule)", () => {
  for (const [d, p, o] of [[dec("LONG"), 7311.5, { above: UP }], [dec("LONG"), 7300, { above: TIGHT_UP }], [dec("LONG", { establishedPrice: 7280 }), 7311.5, { above: UP }],
    [dec("SHORT"), 7331, { z: UP, below: Z, approach: "BELOW" }], [dec("LONG"), 7311.5, {}]]) {
    const a = ent(d, p, o), b = ent(d, p, { ...o, on: "CURRENT" }), c = ent(d, p, { ...o, on: "nonsense" });
    assert.deepEqual(a, b); assert.deepEqual(a, c);
    assert.equal(a.room.rule17Basis, undefined); assert.equal(a.room.currentWouldBlock, undefined);
    assert.deepEqual(Object.keys(a.tooLate), ["runR", "rrNow", "basis", "late"]);
  }
});

test("Trader View: Room line shows both R values and the mode; absent when no R is known", () => {
  const section = (x) => ({ ...x, facts: (x.facts || []).filter(Boolean) });
  const rec = (mode) => ({ ok: true, direction: "LONG", grade: "A", entryOk: "no", heldCycles: 2, location: { price: 7311.5, zone: Z },
    entry: { blockers: [], stop: 7249.75, room: { ...ent(dec("LONG"), 7311.5, { above: UP, on: mode }).room } } });
  const card = (r) => buildReactionV7({ node: { confluence: { context: { reaction: { engine3V7: r } } } }, section, nowMs: T });
  const fact = (r) => Object.fromEntries(card(r).facts.map((x) => [x.label, x.value])).Room;
  assert.equal(fact(rec("OFF")), "0.69R from price · 1.73R midline→midline · room check off (zone to zone)");
  assert.equal(fact(rec("CURRENT")), "0.69R from price · 1.73R midline→midline · room check from price");
  assert.equal(fact(rec("MIDLINE")), "0.69R from price · 1.73R midline→midline · room check midline to midline");
  assert.equal(card(rec("OFF")).details.room.rule17Basis, "OFF_NOT_BLOCKING");
  const none = rec("OFF"); none.entry.room = { target: null, roomR: null, midlineToMidline: { mode: "OFF", roomR: null } };
  assert.equal(fact(none), undefined);
  assert.equal(card(none).details.room, undefined);
});
