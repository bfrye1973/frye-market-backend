// Engine 3 v7 — Engine 26 midline zones reader (ENGINE26_MIDLINE_ZONES, Engine 26 PR #666; owner Dec 6-7 2026).
// ON (Engine 26 publishes midlineZones: true): reading area (midline ± 30) = "in the zone or band", trading zone
// (midline ± 20) = midline band label + rule 16; Engine 26 owns the visit (its id, its 10m end rule); HELD = call kept,
// no new entry. OFF: unchanged + readBandShadow record. Stop / targets / room stay on the DRAWN zone.
// SYNTHETIC ONLY: made-up prices in the shape of the Dec 6 cases (no Replay snapshot, no licensed bars).
import test from "node:test";
import assert from "node:assert/strict";

import { buildEngine3V7 } from "../logic/engine3/v7/runEngine3V7.js";
import { readLocation } from "../logic/engine3/v7/location.js";
import { decide } from "../logic/engine3/v7/decision.js";
import { checkEntry } from "../logic/engine3/v7/entryChecks.js";
import { priceInBand as v7PriceInBand, rangeOverlapsBand as v7RangeOverlapsBand, inEntryBuffer, entryBufferBand } from "../logic/engine3/v7/readBand.js";
import { ENGINE3_V7_CONFIG, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { buildZoneGeometry, priceInBand, rangeOverlapsBand } from "../logic/engine26/zoneGeometry.js";
import { resolveEngine26ALocation, normalizeOwnerZones } from "../logic/engine26/engine26ALocation.js";
import { toLegacyEngine26A } from "../logic/engine26/engine26ALegacyAdapter.js";

const M = 60000;
const T0 = Date.parse("2026-12-06T22:00:00Z"); // 15:00 AZ (synthetic)
const DEC6 = [{ lo: 7268, hi: 7308 }, { lo: 7335.25, hi: 7373.25 }];
const CLOSE = [{ lo: 7290, hi: 7310 }, { lo: 7340, hi: 7360 }];

// Minute closes from [minuteIndex, price] anchors (linear), 1m bars open = previous close, +/- 0.5 wicks.
function path(anchors) {
  const closes = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [m0, p0] = anchors[i], [m1, p1] = anchors[i + 1];
    for (let m = m0; m < m1; m++) closes.push(Math.round((p0 + ((p1 - p0) * (m - m0)) / (m1 - m0)) * 4) / 4);
  }
  closes.push(anchors.at(-1)[1]);
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c;
    return { time: (T0 + i * M) / 1000, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.5, close: c };
  });
}
function agg(b1, mins) {
  const out = new Map();
  for (const b of b1) {
    const k = Math.floor((b.time * 1000) / (mins * M)) * mins * M;
    const a = out.get(k);
    if (!a) out.set(k, { time: k / 1000, open: b.open, high: b.high, low: b.low, close: b.close, n: 1 });
    else { a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low); a.close = b.close; a.n += 1; }
  }
  return [...out.values()].filter((a) => a.n === mins).map(({ n, ...r }) => r);
}

// Walk minute by minute: Engine 26 (real code, switch on/off) -> adapter -> Engine 3 v7. Snapshot 30 s into minute i.
function walk(zones, b1, { on, from = 0, to = b1.length - 1 }) {
  let prevLoc = null, state = null;
  const outs = [];
  for (let i = from; i <= to; i++) {
    const now = T0 + i * M + 30000;
    const visible = b1.slice(0, i + 1); // minute i is forming
    const done = visible.slice(0, i);
    const b10 = agg(done, 10).map((b) => ({ ...b, completed: true }));
    const price = visible.at(-1).close;
    const loc = resolveEngine26ALocation({ negotiatedZones: zones, currentPrice: price, bars10m: b10, snapshotTime: new Date(now).toISOString(), previousLocation: prevLoc, midlineZones: on });
    const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(zones), snapshotTime: new Date(now).toISOString() });
    prevLoc = loc;
    const r = buildEngine3V7({ engine26LocationCandidate: legacy.engine26LocationCandidate, engine26ReactionHandoff: legacy.engine26ReactionHandoff,
      bars1m: visible, bars5m: agg(done, 5), currentPrice: price, evaluationTimeMs: now, priorState: state });
    state = r.nextState;
    outs.push({ i, price, loc, legacy, out: r.output });
  }
  return outs;
}

// Dec 6 shape: up from 7,240 into 7,268-7,308, rotate, break out to 7,314-7,317, then 7,319, back to 7,300.
const DEC6_UP = path([[0, 7240], [10, 7262], [20, 7285], [35, 7295], [45, 7305], [50, 7314], [58, 7317], [61, 7319], [62, 7319], [70, 7300]]);

test("config: read band keys labelled; geometry from Engine 26 only", () => {
  assert.equal(ENGINE3_V7_CONFIG.location.followEngine26ReadBand, true);
  assert.equal(ENGINE3_V7_CONFIG.location.readBandHeldBlocksEntry, true);
  assert.equal(ENGINE3_V7_CONFIG.location.tradeZoneForMidlineBandAndRule16, true);
  assert.equal(ENGINE3_V7_CONFIG.location.readBandWatchOnlyNoEntry, true);
  assert.equal(ENGINE3_V7_PROVENANCE["location.readBandWatchOnlyNoEntry"], "OWNER_LOCKED");
  assert.equal(ENGINE3_V7_CONFIG.location.readBandEntryApproachBuffer, true);
  assert.equal(ENGINE3_V7_PROVENANCE["location.readBandEntryApproachBuffer"], "OWNER_LOCKED");
  for (const k of ["followEngine26ReadBand", "readBandHeldBlocksEntry", "tradeZoneForMidlineBandAndRule16", "readBandWatchOnlyNoEntry", "readBandEntryApproachBuffer"]) assert.ok(ENGINE3_V7_PROVENANCE[`location.${k}`], k);
  // No ±20 / ±30 numbers in v7 config.
  assert.ok(!JSON.stringify(ENGINE3_V7_CONFIG).match(/"(tradeHalfWidth|readHalfWidth)"/));
});

test("v7's inside tests equal Engine 26's (half-open at a capped halfway line) on a price grid", () => {
  const g = buildZoneGeometry(normalizeOwnerZones(CLOSE));
  for (const geo of g.values()) for (const b of [geo.readBand, geo.tradeZone]) {
    for (let p = 7250; p <= 7400; p += 0.25) {
      assert.equal(v7PriceInBand(p, b), priceInBand(p, b), `price ${p}`);
      assert.equal(v7RangeOverlapsBand(p - 3, p, b), rangeOverlapsBand(p - 3, p, b), `range ${p}`);
    }
  }
});

test("Dec 6 breakout shape ON: 7,314-7,317 stays in the reading area (7,258-7,318), same Engine 26 visit; OFF drops it", () => {
  const on = walk(DEC6, DEC6_UP, { on: true, from: 0, to: 60 });
  const off = walk(DEC6, DEC6_UP, { on: false, from: 0, to: 60 });
  const at = (outs, p) => outs.filter((o) => o.price >= p && o.price <= 7318);
  const brk = at(on, 7314);
  assert.ok(brk.length >= 5);
  const id = brk[0].out.visit.visitId;
  for (const o of brk) {
    assert.equal(o.out.visit.active, true, `minute ${o.i}`);
    assert.equal(o.out.visit.visitId, id, "one visit through the breakout");
    assert.equal(o.out.location.priceInZoneOrBand, true);
    assert.equal(o.out.location.readBand.engine26State, "IN_READ_BAND");
    assert.deepEqual(o.out.location.readBand.readBand, { low: 7258, high: 7318, capped: false, capReason: null });
    assert.deepEqual(o.out.location.readBand.tradeZone, { low: 7268, high: 7308 });
    assert.ok(!o.out.entryEligibility.blockers.includes("PRICE_OUTSIDE_ZONE_AND_BAND"));
    assert.ok(!o.out.reasonCodes.includes("CALL_CLEARED_LEFT_ZONE_AND_BAND_RULE2"));
  }
  // The visit id IS Engine 26's visit id (one id for Engines 3 / 4 / 6 / 8), shown in the neutral record source.
  const e26 = brk[0].legacy.engine26LocationCandidate.engine26LocationV3.zones[0].visitId;
  assert.match(e26, /^E26V-/);
  assert.equal(id, e26);
  assert.equal(brk[0].out.visit.engine26VisitId, e26);
  assert.equal(brk[0].out.visit.source, "ENGINE26_MIDLINE_ZONES");
  // OFF: price past the drawn top (far side, no buffer) = no Engine 26 zone, the v7 visit ends.
  const offBrk = at(off, 7314);
  assert.ok(offBrk.every((o) => o.out.visit.active === false || o.out.location.priceInZoneOrBand !== true));
  assert.ok(offBrk.some((o) => o.out.visit.active === false));
  // OFF records what the midline view would have said (shadow only) and never a live readBand block.
  for (const o of off) assert.equal(o.out.location.readBand, undefined);
  const sh = offBrk.find((o) => o.out.readBandShadow)?.out.readBandShadow;
  assert.ok(sh);
  assert.equal(sh.shadowOnly, true); assert.equal(sh.liveEffect, false);
  // Reading area above the trading zone (7,308): watch only, so the midline view would block an entry here too.
  assert.equal(sh.state, "IN_READ_BAND"); assert.equal(sh.inReadBand, true); assert.equal(sh.inTradeZone, false); assert.equal(sh.wouldBlock, true);
  // ON (owner + Lead Dec 7): the visit continues and the LONG call is kept at 7,314-7,318, but no entry (watch only).
  for (const o of brk) {
    assert.equal(o.out.direction, "LONG", `minute ${o.i}`);
    assert.equal(o.out.entryOk, "no");
    assert.ok(o.out.entryEligibility.blockers.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), `minute ${o.i}`);
    assert.equal(o.out.location.readBand.watchOnly, true);
    assert.equal(o.out.location.readBand.inTradeZone, false);
  }
  // Inside the trading zone the watch-only blocker is never set.
  for (const o of on.filter((x) => x.out.location.readBand?.inTradeZone === true)) {
    assert.ok(!o.out.entryEligibility.blockers.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), `minute ${o.i}`);
    assert.equal(o.out.location.readBand.watchOnly, false);
  }
});

test("HELD (7,319, last completed 10m bar inside): visit kept, call kept, no new entry", () => {
  const on = walk(DEC6, DEC6_UP, { on: true, from: 0, to: 62 });
  const held = on.filter((o) => o.out.location.readBand?.engine26State === "HELD_LAST_10M_BAR_IN_READ_BAND");
  assert.ok(held.some((o) => o.price === 7319), "Engine 26 holds the visit at 7,319");
  // The call made before the breakout (synthetic path) is still published through the breakout and the hold.
  assert.ok(on.filter((o) => o.i >= 40).every((o) => o.out.direction === "LONG"));
  const brk = on.find((o) => o.price >= 7314);
  for (const o of held) {
    assert.ok(o.price > 7318, `price ${o.price} is outside the reading area`);
    assert.equal(o.out.visit.active, true);
    assert.equal(o.out.visit.visitId, brk.out.visit.visitId, "same visit");
    assert.equal(o.out.visit.held, true);
    assert.equal(o.out.location.priceInZoneOrBand, false, "Engine 6 in-zone check blocks too");
    assert.equal(o.out.location.alarm, "NEAR_ZONE");
    assert.equal(o.out.entryOk, "no");
    assert.ok(!o.out.reasonCodes.includes("CALL_CLEARED_LEFT_ZONE_AND_BAND_RULE2"));
  }
  // Decision: a held LONG call is kept while HELD (OFF / old rule 2 would clear it).
  const T = T0 + 62 * M + 30000;
  const prior = { schema: "engine3.v7.decision.v1" };
  const base = decide({ prior: null, visit: { active: true, visitId: "V", firstBarBack: false, newBarCloseMs: null }, location: { price: 7319, priceInZoneOrBand: true, zone: { low: 7268, high: 7308, midline: 7288 } }, evidence: null, now: T });
  const st = { ...base.state, held: "LONG", heldCycles: 3, path: "C", subtype: "MIDLINE_HOLD", establishedAtMs: T - 20 * M, establishedPrice: 7300, lastBarCloseMs: T - 30000 };
  const g = { low: 7268, high: 7308, midline: 7288, width: 40, band: 6 };
  const v = { active: true, visitId: "V", firstBarBack: false, newBarCloseMs: T - 30000 };
  const kept = decide({ prior: st, visit: { ...v, readBandMode: true, readBandHeld: true }, location: { price: 7319, priceInZoneOrBand: false, zone: g }, evidence: null, now: T });
  assert.equal(kept.direction, "LONG");
  assert.ok(kept.reasonCodes.includes("READ_BAND_HELD_CALL_KEPT"));
  const cleared = decide({ prior: st, visit: { ...v, outsideUnconfirmed: false }, location: { price: 7319, priceInZoneOrBand: false, zone: g }, evidence: null, now: T });
  assert.equal(cleared.direction, "WAIT");
  void prior;
  // Entry checks: HELD blocker (rule 2), not the generic outside-band one.
  const rbHeld = { mode: "MIDLINE", engine26State: "HELD_LAST_10M_BAR_IN_READ_BAND", held: true, readBand: { low: 7258, high: 7318 }, tradeZone: { low: 7268, high: 7308 } };
  const gOn = { ...g, readBandMode: { midline: 7288, tradeZone: { low: 7268, high: 7308 }, readBand: { low: 7258, high: 7318 } } };
  const e = checkEntry({ decision: { direction: "LONG", heldCycles: 3, establishedAtMs: T - 20 * M, establishedPrice: 7300 }, visit: { active: true, startedAtMs: T - 60 * M, approachSide: "BELOW", readBandHeld: true },
    location: { zone: gOn, priceInZoneOrBand: false, readBand: rbHeld }, zone: {}, price: 7319, now: T });
  const codes = e.blockers.map((b) => b.code);
  assert.ok(codes.includes("HELD_OUTSIDE_READ_BAND_NO_ENTRY"));
  assert.ok(!codes.includes("PRICE_OUTSIDE_ZONE_AND_BAND"));
  assert.equal(e.entryOk, false);
});

test("sweep below the bottom from above (7,265 under 7,268): ON stays in the visit; OFF drops it", () => {
  const b1 = path([[0, 7345], [10, 7325], [20, 7300], [30, 7280], [36, 7266], [40, 7265], [44, 7272], [50, 7280]]);
  const on = walk(DEC6, b1, { on: true });
  const off = walk(DEC6, b1, { on: false });
  const sweepOn = on.filter((o) => o.price < 7268 && o.i >= 35);
  assert.ok(sweepOn.length >= 3);
  const firstIn = on.find((o) => o.out.visit.active && o.out.location.zone?.low === 7268);
  for (const o of sweepOn) {
    assert.equal(o.out.visit.active, true, `ON minute ${o.i}`);
    assert.equal(o.out.visit.visitId, firstIn.out.visit.visitId);
    assert.equal(o.out.location.priceInZoneOrBand, true);
    assert.equal(o.out.location.readBand.engine26State, "IN_READ_BAND");
  }
  // OFF: came from above (buffer above the top), 7,265 is past the FAR edge: not in zone or band.
  const sweepOff = off.filter((o) => o.price < 7268 && o.i >= 35);
  assert.ok(sweepOff.every((o) => o.out.location.priceInZoneOrBand !== true));
  assert.ok(sweepOff.some((o) => o.out.visit.active === false));
});

test("capped reading area between tight neighbours + hand-off at halfway = new visit, handoffFrom in the reason", () => {
  const b1 = path([[0, 7300], [10, 7318], [14, 7323], [16, 7326], [20, 7330], [24, 7332]]);
  const on = walk(CLOSE, b1, { on: true });
  const a = on.find((o) => o.price >= 7318 && o.price < 7325);
  assert.deepEqual(a.out.location.readBand.readBand, { low: 7270, high: 7325, capped: true, capReason: "HALFWAY_TO_NEXT_ZONE_UP" });
  const b = on.find((o) => o.price >= 7326);
  assert.equal(b.out.location.zone.low, 7340, "zone B");
  assert.notEqual(b.out.visit.visitId, a.out.visit.visitId, "new visit");
  assert.equal(b.out.visit.handoffFrom?.midline, 7300);
  assert.ok(b.out.reasonCodes.includes("VISIT_ENDED_ZONE_CHANGED") || on.some((o) => o.i <= b.i && o.out.reasonCodes.includes("VISIT_ENDED_ZONE_CHANGED")));
  assert.match(b.out.reason, /handed off from the zone at midline 7300 \(context only\)/);
});

test("stop, targets (room inputs) identical with the switch on or off", () => {
  const T = T0 + 60 * M;
  const g = { low: 7268, high: 7308, midline: 7288, width: 40, band: 6, key: "7268|7308" };
  const gOn = { ...g, readBandMode: { midline: 7288, tradeZone: { low: 7268, high: 7308 }, readBand: { low: 7258, high: 7318 } } };
  const rb = { mode: "MIDLINE", engine26State: "IN_READ_BAND", readBand: { low: 7258, high: 7318 }, tradeZone: { low: 7268, high: 7308 } };
  const up = { low: 7335.25, high: 7373.25 }, down = { low: 7186, high: 7226 };
  for (const dir of ["LONG", "SHORT"]) for (const p of [7262, 7290, 7306, 7314]) for (const mode of ["CURRENT", "MIDLINE", "OFF"]) {
    const d = { direction: dir, heldCycles: 3, establishedAtMs: T - 20 * M, establishedPrice: 7290 };
    const run = (on) => checkEntry({ decision: d, visit: { active: true, startedAtMs: T - 60 * M, approachSide: "BELOW" },
      location: { zone: on ? gOn : g, priceInZoneOrBand: true, nearestAbove: up, nearestBelow: down, ...(on ? { readBand: rb } : {}) }, zone: {}, price: p, now: T, roomMode: mode });
    const a = run(false), b = run(true);
    assert.equal(b.stop, a.stop, `${dir} ${p} stop`);
    assert.deepEqual(b.room, a.room, `${dir} ${p} ${mode} room`);
    assert.deepEqual(b.tooLate, a.tooLate);
  }
});

test("rule 16 and the midline band label use the trading zone (midline ± 20) when ON", () => {
  const T = T0 + 60 * M;
  const g = { low: 7200, high: 7206, midline: 7203, width: 6, band: 2 };
  const gOn = { ...g, readBandMode: { midline: 7203, tradeZone: { low: 7183, high: 7223 }, readBand: { low: 7173, high: 7233 } } };
  const rb = { mode: "MIDLINE", engine26State: "IN_TRADE_ZONE", readBand: { low: 7173, high: 7233 }, tradeZone: { low: 7183, high: 7223 } };
  const d = { direction: "LONG", heldCycles: 3, establishedAtMs: T - 20 * M, establishedPrice: 7204 };
  const run = (on, p) => checkEntry({ decision: d, visit: { active: true, startedAtMs: T - 60 * M, approachSide: "BELOW" },
    location: { zone: on ? gOn : g, priceInZoneOrBand: true, ...(on ? { readBand: rb } : {}) }, zone: {}, price: p, now: T, roomMode: "OFF" }).blockers.map((x) => x.code);
  assert.ok(run(false, 7206).includes("NO_LONG_INTO_TOP_FROM_BELOW"), "OFF: drawn top 7206 - 0.9");
  assert.ok(!run(true, 7206).includes("NO_LONG_INTO_TOP_FROM_BELOW"), "ON: trading top 7223 - 6");
  assert.ok(run(true, 7218).includes("NO_LONG_INTO_TOP_FROM_BELOW"));
});

test("Engine 4 v8 path (readLocation without the opt-in) is unchanged by Engine 26's switch", () => {
  const b1 = DEC6_UP;
  const on = walk(DEC6, b1, { on: true, from: 52, to: 52 })[0];
  const c = on.legacy.engine26LocationCandidate, h = on.legacy.engine26ReactionHandoff;
  const now = T0 + 52 * M + 30000;
  const args = { engine26LocationCandidate: c, engine26ReactionHandoff: h, price: on.price, bars10m: agg(b1.slice(0, 52), 10).map((b) => ({ ...b, startMs: b.time * 1000, closeTimeMs: b.time * 1000 + 10 * M })), now };
  const plain = readLocation(args);
  assert.equal(plain.readBand, undefined);
  assert.equal(plain.readBandShadow, undefined);
  assert.equal(plain.zone.readBandMode, undefined);
  const v7 = readLocation({ ...args, readBandMode: true });
  assert.equal(v7.readBand.mode, "MIDLINE");
  assert.equal(v7.priceInZoneOrBand, true);
});

test("OFF: the shadow never changes the live record (output minus readBandShadow = output with no midline shadow published)", () => {
  const b1 = path([[0, 7240], [10, 7262], [20, 7285], [40, 7300], [50, 7290]]);
  let prevLoc = null, sA = null, sB = null, seen = 0;
  for (let i = 0; i < b1.length; i++) {
    const now = T0 + i * M + 30000;
    const visible = b1.slice(0, i + 1), done = visible.slice(0, i);
    const b10 = agg(done, 10).map((b) => ({ ...b, completed: true }));
    const loc = resolveEngine26ALocation({ negotiatedZones: DEC6, currentPrice: visible.at(-1).close, bars10m: b10, snapshotTime: new Date(now).toISOString(), previousLocation: prevLoc, midlineZones: false });
    prevLoc = loc;
    const L = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(DEC6), snapshotTime: new Date(now).toISOString() });
    const strip = (x) => (x ? { ...x, locationAlarm: { ...x.locationAlarm, midlineShadow: null } } : x);
    const common = { bars1m: visible, bars5m: agg(done, 5), currentPrice: visible.at(-1).close, evaluationTimeMs: now };
    const a = buildEngine3V7({ ...common, engine26LocationCandidate: L.engine26LocationCandidate, engine26ReactionHandoff: L.engine26ReactionHandoff, priorState: sA });
    const b = buildEngine3V7({ ...common, engine26LocationCandidate: strip(L.engine26LocationCandidate), engine26ReactionHandoff: strip(L.engine26ReactionHandoff), priorState: sB });
    sA = a.nextState; sB = b.nextState;
    if (a.output.readBandShadow) seen += 1;
    const { readBandShadow, ...restA } = a.output;
    const strippedState = (s) => JSON.stringify({ ...s, lastOutput: { ...s.lastOutput, readBandShadow: undefined } });
    assert.equal(JSON.stringify(restA), JSON.stringify(b.output), `minute ${i}`);
    assert.equal(strippedState(a.nextState), strippedState(b.nextState));
    assert.equal(b.output.readBandShadow, undefined);
  }
  assert.ok(seen > 0);
});

test("context line (R5): 'trading zone a–b, reading area c–d (capped)' when ON", () => {
  const b1 = path([[0, 7300], [10, 7318], [14, 7322]]);
  let prevLoc = null, st = null, out = null;
  for (let i = 0; i < b1.length; i++) {
    const now = T0 + i * M + 30000;
    const visible = b1.slice(0, i + 1), done = visible.slice(0, i);
    const loc = resolveEngine26ALocation({ negotiatedZones: CLOSE, currentPrice: visible.at(-1).close, bars10m: agg(done, 10).map((b) => ({ ...b, completed: true })), snapshotTime: new Date(now).toISOString(), previousLocation: prevLoc, midlineZones: true });
    prevLoc = loc;
    const L = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(CLOSE), snapshotTime: new Date(now).toISOString() });
    const r = buildEngine3V7({ engine26LocationCandidate: L.engine26LocationCandidate, engine26ReactionHandoff: L.engine26ReactionHandoff, bars1m: visible, bars5m: agg(done, 5),
      currentPrice: visible.at(-1).close, evaluationTimeMs: now, priorState: st, r5Enabled: true });
    st = r.nextState; out = r.output;
  }
  const line = out.context?.sources?.find((s) => s.source === "ENGINE26_LOCATION")?.text;
  assert.ok(line, "R5 context published");
  assert.match(line, /trading zone 7280–7320, reading area 7270–7325 \(capped: halfway to next zone up\)/);
});

// ---- Owner + Engine 3 Lead Dec 7: reading area = WATCH ONLY; new entries only inside the trading zone (midline ± 20).
const TW = T0 + 60 * M;
const G40 = { low: 7268, high: 7308, midline: 7288, width: 40, band: 8 };
const RB40 = { midline: 7288, tradeZone: { low: 7268, high: 7308 }, readBand: { low: 7258, high: 7318 } };
function entryAt({ dir, price, g = G40, geo = RB40, approachSide = dir === "LONG" ? "BELOW" : "ABOVE", subtype = "MIDLINE_HOLD", on = true }) {
  const inRead = v7PriceInBand(price, geo.readBand), inTrade = v7PriceInBand(price, geo.tradeZone);
  const rb = { mode: "MIDLINE", engine26State: inTrade ? "IN_TRADE_ZONE" : inRead ? "IN_READ_BAND" : "AWAY", held: false, readBand: geo.readBand, tradeZone: geo.tradeZone };
  const r = checkEntry({ decision: { direction: dir, subtype, heldCycles: 3, establishedAtMs: TW - 20 * M, establishedPrice: price },
    visit: { active: true, startedAtMs: TW - 60 * M, approachSide, readBandMode: on, readBandHeld: false },
    location: { zone: on ? { ...g, readBandMode: geo } : g, priceInZoneOrBand: on ? inRead : true, ...(on ? { readBand: rb } : {}) }, zone: {}, price, now: TW, roomMode: "OFF" });
  return { ok: r.entryOk, codes: r.blockers.map((b) => b.code) };
}

// Owner Dec 8 08:47 AZ: entries also inside the approach-side buffer just outside the trading zone =
// max(20% of the DRAWN width, 2 pts) (one config value: location.bandPctOfWidth / bandMinPoints). 40-pt zone: 8 pts.
test("entry buffer uses the one §8 config value (20%, min 2 pts) on the drawn width", () => {
  assert.equal(ENGINE3_V7_CONFIG.location.bandPctOfWidth, 0.2);
  const g = { ...G40, readBandMode: RB40 };
  assert.deepEqual(entryBufferBand(g, "ABOVE", ENGINE3_V7_CONFIG), { pts: 8, side: "ABOVE", low: 7308, high: 7316 });
  assert.deepEqual(entryBufferBand(g, "BELOW", ENGINE3_V7_CONFIG), { pts: 8, side: "BELOW", low: 7260, high: 7268 });
  assert.equal(entryBufferBand(g, "UNKNOWN", ENGINE3_V7_CONFIG).low, null);
  // A tuned config moves it (Zone Lab / Backtester): 15% = 6 pts.
  const c15 = { ...ENGINE3_V7_CONFIG, location: { ...ENGINE3_V7_CONFIG.location, bandPctOfWidth: 0.15 } };
  assert.equal(entryBufferBand(g, "ABOVE", c15).high, 7314);
  assert.equal(inEntryBuffer(7315, g, "ABOVE", c15), false);
  assert.equal(inEntryBuffer(7315, g, "ABOVE", ENGINE3_V7_CONFIG), true);
  // Switch the buffer off (research): trading zone only again.
  assert.equal(inEntryBuffer(7311, g, "ABOVE", { ...ENGINE3_V7_CONFIG, location: { ...ENGINE3_V7_CONFIG.location, readBandEntryApproachBuffer: false } }), false);
  // Thin drawn zone: the 2-pt minimum.
  const gThin = { low: 7286, high: 7290, midline: 7288, width: 4, readBandMode: RB40 };
  assert.equal(entryBufferBand(gThin, "ABOVE", ENGINE3_V7_CONFIG).pts, 2);
});

test("LONG approached from above (40-pt zone): +7 over the top = entry allowed (buffer); +9 = watch only; far side watch only", () => {
  for (const p of [7308.25, 7311, 7315, 7316]) { // 7316 = +8 (inclusive)
    const r = entryAt({ dir: "LONG", price: p, approachSide: "ABOVE" });
    assert.equal(r.ok, true, `${p} ${r.codes}`);
    assert.ok(!r.codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"));
  }
  for (const p of [7316.25, 7317, 7317.75]) { // +9 and the rest of the reading area
    const r = entryAt({ dir: "LONG", price: p, approachSide: "ABOVE" });
    assert.equal(r.ok, false, `${p}`);
    assert.ok(r.codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), `${p} ${r.codes}`);
    assert.ok(!r.codes.includes("PRICE_OUTSIDE_ZONE_AND_BAND"));
  }
  // Far side: the same prices with the zone approached from below = watch only (no buffer there).
  for (const p of [7308.25, 7311, 7315]) assert.ok(entryAt({ dir: "LONG", price: p, approachSide: "BELOW" }).codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), `${p}`);
  // Unknown approach side: no buffer (fail closed).
  assert.ok(entryAt({ dir: "LONG", price: 7311, approachSide: "UNKNOWN" }).codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"));
  for (const p of [7290, 7296, 7300, 7308]) assert.equal(entryAt({ dir: "LONG", price: p, approachSide: "ABOVE" }).ok, true, `${p}`);
});

test("mirror: SHORT approached from below: -7 under the bottom = entry allowed; -9 = watch only; far side watch only", () => {
  for (const p of [7267.75, 7264, 7261, 7260]) {
    const r = entryAt({ dir: "SHORT", price: p, approachSide: "BELOW" });
    assert.equal(r.ok, true, `${p} ${r.codes}`);
  }
  for (const p of [7259.75, 7259, 7258]) {
    const r = entryAt({ dir: "SHORT", price: p, approachSide: "BELOW" });
    assert.equal(r.ok, false, `${p}`);
    assert.ok(r.codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), `${p} ${r.codes}`);
  }
  for (const p of [7267.75, 7264, 7261]) assert.ok(entryAt({ dir: "SHORT", price: p, approachSide: "ABOVE" }).codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), `${p}`);
  for (const p of [7286, 7280, 7276, 7268]) assert.equal(entryAt({ dir: "SHORT", price: p, approachSide: "BELOW" }).ok, true, `${p}`);
});

test("entry buffer never reaches past the reading area (capped / narrower read band); HELD stays no entry", () => {
  // Reading area capped at 7312 (halfway line, half-open): buffer 7308-7316 is cut at 7312.
  const geoC = { midline: 7288, tradeZone: { low: 7268, high: 7308 }, readBand: { low: 7258, high: 7312, cappedHigh: true } };
  const g = { ...G40, readBandMode: geoC };
  assert.equal(inEntryBuffer(7311.75, g, "ABOVE", ENGINE3_V7_CONFIG), true);
  assert.equal(inEntryBuffer(7312, g, "ABOVE", ENGINE3_V7_CONFIG), false);
  assert.equal(entryAt({ dir: "LONG", price: 7311.75, geo: geoC, approachSide: "ABOVE" }).ok, true);
  const out = entryAt({ dir: "LONG", price: 7313, geo: geoC, approachSide: "ABOVE" });
  assert.ok(out.codes.includes("PRICE_OUTSIDE_ZONE_AND_BAND"), out.codes.join());
  // Capped trading zone: its excluded top line is not "inside", but it is in the buffer when the reading area goes on.
  const geoT = { midline: 7288, tradeZone: { low: 7268, high: 7304, cappedHigh: true }, readBand: { low: 7258, high: 7318 } };
  assert.equal(inEntryBuffer(7304, { ...G40, readBandMode: geoT }, "ABOVE", ENGINE3_V7_CONFIG), true);
  // HELD: no entry even inside the buffer.
  const rb = { mode: "MIDLINE", engine26State: "HELD_LAST_10M_BAR_IN_READ_BAND", held: true, readBand: RB40.readBand, tradeZone: RB40.tradeZone };
  const r = checkEntry({ decision: { direction: "LONG", subtype: "MIDLINE_HOLD", heldCycles: 3, establishedAtMs: TW - 20 * M, establishedPrice: 7311 },
    visit: { active: true, startedAtMs: TW - 60 * M, approachSide: "ABOVE", readBandMode: true, readBandHeld: true },
    location: { zone: { ...G40, readBandMode: RB40 }, priceInZoneOrBand: true, readBand: rb }, zone: {}, price: 7311, now: TW, roomMode: "OFF" });
  assert.ok(r.blockers.some((b) => b.code === "HELD_OUTSIDE_READ_BAND_NO_ENTRY"));
});

test("drawn zone narrower / wider than ± 20: other paths gate on the trading zone + buffer; acceptance entries also need the drawn zone", () => {
  // Narrow drawn zone 7278-7298 (20 pts, buffer 4), trading zone 7268-7308. At 7302: inside ± 20, outside the drawn top.
  const gN = { low: 7278, high: 7298, midline: 7288, width: 20, band: 4 };
  const hold = entryAt({ dir: "LONG", price: 7302, g: gN, approachSide: "ABOVE" });
  assert.ok(!hold.codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), "non-acceptance: trading zone is the gate");
  const acc = entryAt({ dir: "LONG", price: 7302, g: gN, approachSide: "ABOVE", subtype: "MIDLINE_ACCEPTANCE" });
  assert.ok(acc.codes.includes("ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE"), "acceptance: drawn zone still required (#680)");
  assert.ok(!acc.codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"));
  // Buffer from the DRAWN width: 4 pts past the trading zone (7312), not 8.
  assert.equal(entryAt({ dir: "LONG", price: 7311.5, g: gN, approachSide: "ABOVE" }).ok, true);
  assert.ok(entryAt({ dir: "LONG", price: 7313, g: gN, approachSide: "ABOVE" }).codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"));
  // Wide drawn zone 7258-7318 (60 pts, buffer 12, cut at the reading area 7318): trading zone still 7268-7308.
  const gW = { low: 7258, high: 7318, midline: 7288, width: 60, band: 12 };
  const geoW = { midline: 7288, tradeZone: { low: 7268, high: 7308 }, readBand: { low: 7258, high: 7318 } };
  for (const subtype of ["MIDLINE_HOLD", "MIDLINE_ACCEPTANCE"]) {
    const up = entryAt({ dir: "LONG", price: 7312, g: gW, geo: geoW, approachSide: "ABOVE", subtype });
    assert.equal(up.ok, true, `${subtype}: approach-side buffer, inside the drawn zone ${up.codes}`);
    const far = entryAt({ dir: "LONG", price: 7312, g: gW, geo: geoW, approachSide: "BELOW", subtype });
    assert.ok(far.codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), `${subtype}: far side = watch only`);
    assert.ok(!far.codes.includes("ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE"));
  }
  // Acceptance call in the buffer but outside the drawn zone: #680 still blocks.
  const accBuf = entryAt({ dir: "LONG", price: 7313, approachSide: "ABOVE", subtype: "MIDLINE_ACCEPTANCE" });
  assert.ok(accBuf.codes.includes("ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE") && !accBuf.codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), accBuf.codes.join());
});

test("switch off: the watch-only rule never applies (no readBand on location)", () => {
  for (const [dir, p] of [["LONG", 7312], ["SHORT", 7262]]) {
    const r = entryAt({ dir, price: p, on: false });
    assert.ok(!r.codes.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"), `${dir} ${p}`);
  }
});

// Zone 7,186-7,226 (mid 7,206): enter from below, hold above the midline 70 min inside the zone (acceptance), step into
// the reading area above the top (7,227-7,233) for 20 min, come back to 7,217-7,219.
const Z1207 = [{ lo: 7186, hi: 7226 }, { lo: 7268, hi: 7308 }, { lo: 7120, hi: 7150 }];
const ACC_PATH = path([[0, 7180], [10, 7196], [20, 7212], [30, 7214], [40, 7211], [50, 7215], [60, 7212], [70, 7216], [80, 7213], [90, 7215], [95, 7231], [115, 7233], [120, 7219], [135, 7217]]);
function walkAcc(on, acc) {
  let prevLoc = null, st = null; const outs = [];
  for (let i = 0; i < ACC_PATH.length; i++) {
    const now = T0 + i * M + 30000, vis = ACC_PATH.slice(0, i + 1), done = vis.slice(0, i), price = vis.at(-1).close;
    const loc = resolveEngine26ALocation({ negotiatedZones: Z1207, currentPrice: price, bars10m: agg(done, 10).map((b) => ({ ...b, completed: true })), snapshotTime: new Date(now).toISOString(), previousLocation: prevLoc, midlineZones: on });
    prevLoc = loc;
    const L = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(Z1207), snapshotTime: new Date(now).toISOString() });
    const r = buildEngine3V7({ engine26LocationCandidate: L.engine26LocationCandidate, engine26ReactionHandoff: L.engine26ReactionHandoff, bars1m: vis, bars5m: agg(done, 5), currentPrice: price, evaluationTimeMs: now, priorState: st, acceptanceEnabled: acc });
    st = r.nextState; outs.push({ i, price, out: r.output });
  }
  return outs;
}

test("acceptance (#680) keeps counting and owning in the reading area; Rule B holds; no acceptance entry outside the drawn zone", () => {
  const on = walkAcc(true, true);
  const accEntry = on.find((o) => o.out.subtype === "MIDLINE_ACCEPTANCE" && o.out.entryOk === "yes" && o.price <= 7226);
  assert.ok(accEntry, "acceptance LONG with entry OK inside the zone");
  const read = on.filter((o) => o.price > 7226 && o.out.location.readBand?.engine26State === "IN_READ_BAND");
  assert.ok(read.length >= 15);
  const first = read[0].out.evidence.midline.acceptanceShadow.closesInRow;
  for (const o of read) {
    assert.equal(o.out.visit.active, true, `minute ${o.i}`);
    assert.equal(o.out.visit.visitId, accEntry.out.visit.visitId, "same visit");
    assert.equal(o.out.direction, "LONG", "call kept");
    assert.equal(o.out.entryOk, "no");
    assert.ok(o.out.entryEligibility.blockers.includes("READ_BAND_WATCH_ONLY_NO_ENTRY"));
    const a = o.out.evidence.midline.acceptance;
    assert.equal(a.owner?.side, "BUYERS", `minute ${o.i}: buyers still own (acceptance)`);
    // Rule B: no SHORT candidate survives while buyers own.
    assert.equal(o.out.evidence.candidates.SHORT.length, 0);
    // No new acceptance call / entry outside the drawn zone.
    assert.ok(!(o.out.subtype === "MIDLINE_ACCEPTANCE" && o.out.entryOk === "yes"));
  }
  assert.ok(read.at(-1).out.evidence.midline.acceptanceShadow.closesInRow > first, "10m closes in the reading area keep counting");
  // Back inside the trading zone: the acceptance call returns.
  assert.ok(on.some((o) => o.i > read.at(-1).i && o.out.subtype === "MIDLINE_ACCEPTANCE" && o.price <= 7226));
});
