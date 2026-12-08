// Engine 26A location v3 (flag ENGINE26_LOCATION_V3, default OFF).
// Synthetic zones and bars only (tests/fixtures/es-smz-manual-zones-location-v3.txt).
//
// Zones: A 7010-7053.25 · B 7095-7120 listed twice · C 7200-7206 thin (2-pt floor)
//        D 7300-7340 overlaps E 7320-7360
// Buffers are the §8 buffer from logic/engine3/v7/zoneBuffer.js (never typed here).

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  resolveEngine26ALocation,
  normalizeOwnerZones,
  isEngine26LocationV3Enabled,
  legacyEngine26ZoneId,
  ENGINE26_LOCATION_V3_WICK_REQUIRES_CLOSE_IN_BAND,
} from "../logic/engine26/engine26ALocation.js";
import { buildEngine26AV3, toLegacyEngine26A } from "../logic/engine26/engine26ALegacyAdapter.js";
import { readEngine26ManualImbalanceZones } from "../logic/engine26/readManualImbalanceZones.js";
import { readLocation } from "../logic/engine3/v7/location.js";
import { ZONE_BUFFER_MIN_POINTS, ZONE_BUFFER_PCT_OF_WIDTH, zoneBufferPoints } from "../logic/engine3/v7/zoneBuffer.js";

const TICK = 0.25;
// Buffer distance rounded down to whole ticks: the last tick price inside the band.
const ticksIn = (width) => Math.floor(zoneBufferPoints(width) / TICK + 1e-9) * TICK;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ZONES_FILE = path.join(HERE, "fixtures", "es-smz-manual-zones-location-v3.txt");
const ZONES = readEngine26ManualImbalanceZones({ filePath: ZONES_FILE }).negotiatedZones;
const TEN = 600_000;
const T0 = Date.parse("2026-12-03T14:00:00.000Z");

// Completed 10m bars from closes; each bar spans close ± half. Optional
// per-bar overrides { i, low, high, close }.
function bars(closes, half = 0.5, overrides = []) {
  return closes.map((c, i) => {
    const o = overrides.find((x) => x.i === i) || {};
    return {
      time: (T0 + i * TEN) / 1000,
      open: c,
      high: o.high ?? c + half,
      low: o.low ?? c - half,
      close: o.close ?? c,
      completed: true,
    };
  });
}
// Snapshot one minute into the bar after the last completed bar.
const snapAfter = (n) => new Date(T0 + n * TEN + 60_000).toISOString();

function run(closes, price, extra = {}) {
  const b = extra.bars ?? bars(closes, extra.half ?? 0.5, extra.overrides ?? []);
  return resolveEngine26ALocation({
    negotiatedZones: ZONES,
    currentPrice: price,
    bars10m: b,
    snapshotTime: extra.snapshotTime ?? snapAfter(b.length),
    openPaperTrades: extra.openPaperTrades ?? [],
    previousLocation: extra.previousLocation ?? null,
    wickRequiresCloseInBand: extra.wickRequiresCloseInBand ?? false,
  });
}
const zoneAt = (loc, lo) => loc.zones.find((z) => z.lo === lo);

// Every value under a key containing "direction" (any case), recursively.
function directionValues(value, out = []) {
  if (Array.isArray(value)) value.forEach((v) => directionValues(v, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (/direction|bias/i.test(k) && (typeof v === "string" || v === null)) out.push(v);
      directionValues(v, out);
    }
  }
  return out;
}

test("flag ENGINE26_LOCATION_V3 is OFF by default; wick close rule OFF until owner decides", () => {
  assert.equal(isEngine26LocationV3Enabled({}), false);
  assert.equal(isEngine26LocationV3Enabled({ ENGINE26_LOCATION_V3: "NO" }), false);
  for (const v of ["1", "true", "YES", "on"]) assert.equal(isEngine26LocationV3Enabled({ ENGINE26_LOCATION_V3: v }), true);
  assert.equal(ENGINE26_LOCATION_V3_WICK_REQUIRES_CLOSE_IN_BAND, false);
});

test("1. price inside a zone -> alarm IN_ZONE", () => {
  const loc = run([7070, 7060, 7050], 7030);
  assert.equal(loc.alarm, true);
  assert.equal(loc.state, "IN_ZONE");
  assert.equal(zoneAt(loc, 7010).state, "IN_ZONE");
  assert.ok(loc.visitId?.startsWith("E26V-"));
});

test("2. price in the §8 approach buffer -> alarm IN_BUFFER; just outside -> AWAY", () => {
  // Zone B 7095-7120, width 25, §8 buffer below (approach from below).
  const closes = [7070, 7080, 7085];
  const edge = 7095 - ticksIn(25); // last tick inside the buffer (inclusive)
  const inBuf = run(closes, edge);
  assert.equal(inBuf.alarm, true);
  assert.equal(inBuf.state, "IN_BUFFER");
  assert.equal(zoneAt(inBuf, 7095).bufferPts, zoneBufferPoints(25));
  assert.equal(zoneAt(inBuf, 7095).approachSide, "BELOW");
  const out = run(closes, edge - TICK); // one tick beyond
  assert.equal(out.alarm, false);
  assert.equal(out.state, "AWAY");
});

test("3. thin zone uses the 2-point minimum buffer", () => {
  // Zone C 7200-7206, width 6: pct x 6 is under the minimum -> buffer = minimum.
  assert.ok(ZONE_BUFFER_PCT_OF_WIDTH * 6 < ZONE_BUFFER_MIN_POINTS);
  const closes = [7180, 7188, 7193];
  const z = normalizeOwnerZones(ZONES).find((x) => x.lo === 7200);
  assert.equal(z.bufferPts, ZONE_BUFFER_MIN_POINTS);
  assert.equal(run(closes, 7200 - ZONE_BUFFER_MIN_POINTS).state, "IN_BUFFER");
  assert.equal(run(closes, 7200 - ZONE_BUFFER_MIN_POINTS - TICK).alarm, false);
});

test("4. approach side only: buffer above when price comes down, none below for that approach", () => {
  // Coming DOWN to zone B from above: §8 buffer above 7120 only.
  const fromAbove = [7150, 7140, 7130];
  const above = run(fromAbove, 7122);
  assert.equal(above.state, "IN_BUFFER");
  assert.equal(zoneAt(above, 7095).approachSide, "ABOVE");
  // Coming UP from below: no buffer above the zone top.
  const fromBelow = [7070, 7080, 7085];
  const loc = resolveEngine26ALocation({
    negotiatedZones: ZONES.filter((z) => z.lo === 7095),
    currentPrice: 7085,
    bars10m: bars(fromBelow),
    snapshotTime: snapAfter(3),
  });
  assert.equal(loc.alarm, false);
});

test("5. far side gets no artificial buffer: price came through and is past the far edge -> AWAY", () => {
  // Up from below, through zone B, now 2.5 pts above the top (inside where a
  // buffer WOULD be if price had come down from above).
  const closes = [7080, 7090, 7100, 7110, 7118, 7121.5];
  const loc = run(closes, 7122.5);
  const b = normalizeOwnerZones(ZONES).find((x) => x.lo === 7095);
  assert.ok(7122.5 <= b.hi + b.bufferPts, "price is within buffer distance of the far edge");
  assert.equal(loc.alarm, false);
  assert.equal(loc.state, "AWAY");
  assert.ok(loc.reasonCodes.includes("ENGINE26A_PRICE_PAST_FAR_EDGE_NO_BUFFER"));
});

test("6. completed 10m wick into the buffer -> WICK_TOUCH; close-in-band switch makes it AWAY", () => {
  // Last completed bar wicked to 7093 (zone B lower buffer) and closed 7088.
  const closes = [7070, 7080, 7088];
  const overrides = [{ i: 2, low: 7087, high: 7093, close: 7088 }];
  const wick = run(closes, 7087, { overrides });
  assert.equal(wick.alarm, true);
  assert.equal(wick.state, "WICK_TOUCH");
  const strict = run(closes, 7087, { overrides, wickRequiresCloseInBand: true });
  assert.equal(strict.alarm, false);
  // A forming (incomplete) bar's wick never counts.
  const forming = bars(closes.slice(0, 2));
  forming.push({ time: (T0 + 2 * TEN) / 1000, open: 7080, high: 7093, low: 7079, close: 7088, completed: false });
  const notYet = run(null, 7087, { bars: forming, snapshotTime: new Date(T0 + 2 * TEN + 120_000).toISOString() });
  assert.equal(notYet.alarm, false);
});

test("7. price leaves -> visit ends (alarm false, no visit id, no active zone)", () => {
  const visit = run([7070, 7060, 7050], 7030);
  assert.equal(visit.alarm, true);
  const left = run([7070, 7060, 7050, 7040, 7062, 7075], 7076);
  assert.equal(left.alarm, false);
  assert.equal(left.visitId, null);
  assert.deepEqual(left.zones, []);
  assert.equal(left.nearestBelow.lo, 7010);
  assert.equal(left.nearestAbove.lo, 7095);
});

test("8. visit identity: same id across cycles and after a restart; re-entry -> new id", () => {
  const visitCloses = [7070, 7060, 7050];
  const c1 = run(visitCloses, 7045);
  // Later cycle, same visit (one more bar inside).
  const c2 = run([...visitCloses, 7040], 7038);
  assert.equal(c2.visitId, c1.visitId);
  assert.equal(c2.visitStartedAt, c1.visitStartedAt);
  // Restart: no previous cycle passed in -> same id (derived from bars).
  const c2restart = run([...visitCloses, 7040], 7038, { previousLocation: null });
  assert.equal(c2restart.visitId, c1.visitId);
  // Leave, then re-enter -> new id.
  const leaveAndBack = [...visitCloses, 7040, 7070, 7080, 7065, 7055];
  const c3 = run(leaveAndBack, 7050);
  assert.equal(c3.alarm, true);
  assert.notEqual(c3.visitId, c1.visitId);
  // Re-entry visit is stable within itself.
  const c4 = run([...leaveAndBack, 7045], 7044);
  assert.equal(c4.visitId, c3.visitId);
});

test("8b. visit longer than the bar window carries the start from the previous cycle", () => {
  const all = [7040, 7041, 7042, 7043];
  const first = run(all, 7043);
  // The window now starts at the second bar (first bar dropped out).
  const shifted = bars(all).slice(1);
  const next = run(null, 7043, { bars: shifted, previousLocation: first, snapshotTime: snapAfter(4) });
  assert.equal(next.visitId, first.visitId);
  assert.ok(next.reasonCodes.includes("ENGINE26A_VISIT_START_CARRIED_FROM_PREVIOUS_CYCLE"));
});

test("8c. leave and re-enter inside the same 10m bar -> new visit id; restart can only fall back to the older id", () => {
  const closes = [7070, 7060, 7056];
  // Bar 2 (completed) touched zone A's upper buffer. Cycle 1: in the buffer.
  const t1 = new Date(T0 + 3 * TEN + 60_000).toISOString();
  const t2 = new Date(T0 + 3 * TEN + 120_000).toISOString();
  const t3 = new Date(T0 + 3 * TEN + 180_000).toISOString();
  const b = bars(closes, 0.5, [{ i: 2, low: 7055, high: 7065, close: 7064 }]);
  const strict = { bars: b, wickRequiresCloseInBand: true };
  const c1 = run(null, 7057, { ...strict, snapshotTime: t1 });
  assert.equal(c1.alarm, true);
  const off = run(null, 7064, { ...strict, snapshotTime: t2, previousLocation: c1 });
  assert.equal(off.alarm, false);
  const back = run(null, 7056, { ...strict, snapshotTime: t3, previousLocation: off });
  assert.equal(back.alarm, true);
  assert.notEqual(back.visitId, c1.visitId);
  assert.ok(back.reasonCodes.includes("ENGINE26A_REENTRY_SAME_BAR_NEW_VISIT"));
  // Next cycle keeps the new visit.
  const later = run(null, 7055.5, { ...strict, snapshotTime: new Date(T0 + 3 * TEN + 240_000).toISOString(), previousLocation: back });
  assert.equal(later.visitId, back.visitId);
  // Restart (no previous): re-derived from bars -> the OLDER id (Engine 8 already refuses it), never a third id.
  const restart = run(null, 7055.5, { ...strict, snapshotTime: new Date(T0 + 3 * TEN + 240_000).toISOString() });
  assert.equal(restart.visitId, c1.visitId);
});

test("9. overlapping zones -> both reported, no winner in the v3 object", () => {
  const loc = run([7280, 7290, 7310], 7330);
  assert.equal(loc.alarm, true);
  assert.deepEqual(loc.zones.map((z) => [z.lo, z.hi]), [[7300, 7340], [7320, 7360]]);
  assert.ok(loc.reasonCodes.includes("ENGINE26A_SEVERAL_ZONES_ACTIVE_ALL_REPORTED"));
  assert.equal("primaryZone" in loc, false);
  assert.equal("atZone" in loc, false);
});

test("10. duplicate zone lines -> one logical zone (owner file untouched)", () => {
  const before = fs.readFileSync(ZONES_FILE, "utf8");
  const zones = normalizeOwnerZones(ZONES);
  assert.equal(zones.filter((z) => z.lo === 7095 && z.hi === 7120).length, 1);
  assert.equal(zones.length, 5);
  const loc = run([7070, 7080, 7100], 7105);
  assert.equal(loc.zones.length, 1);
  assert.ok(loc.reasonCodes.includes("ENGINE26A_DUPLICATE_ZONE_LINES_COUNTED_ONCE"));
  assert.equal(fs.readFileSync(ZONES_FILE, "utf8"), before);
});

test("11. open PAPER trade keeps its zone and its own candidateId until it closes", () => {
  const zoneId = legacyEngine26ZoneId("ES", 7095, 7120);
  const trade = {
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    status: "OPEN",
    accountMode: "PAPER",
    tradeId: "T-1",
    candidateId: "E26C-TRADE-1",
    zoneId,
  };
  // Price has moved well away from zone B.
  const loc = run([7120, 7140, 7160], 7170, { openPaperTrades: [trade] });
  assert.equal(loc.alarm, false);
  assert.equal(loc.openTradeZoneId, zoneId);
  const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(ZONES), snapshotTime: snapAfter(3) });
  assert.equal(legacy.engine26LocationCandidate.active, true);
  assert.equal(legacy.engine26LocationCandidate.candidateId, "E26C-TRADE-1");
  assert.equal(legacy.engine26LocationCandidate.zoneId, zoneId);
  // Trade closed -> zone no longer kept.
  const closed = run([7120, 7140, 7160], 7170, { openPaperTrades: [{ ...trade, status: "CLOSED" }] });
  assert.equal(closed.openTradeZoneId, null);
});

test("12. no direction anywhere (v3 object and every legacy object)", () => {
  const cases = [
    run([7070, 7060, 7050], 7030),
    run([7070, 7080, 7085], 7092),
    run([7280, 7290, 7310], 7330),
    run([7070, 7060, 7050, 7040, 7062, 7075], 7076),
  ];
  for (const loc of cases) {
    const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(ZONES), snapshotTime: snapAfter(3) });
    for (const v of directionValues({ loc, legacy })) {
      assert.ok(![
        "LONG", "SHORT", "BULLISH", "BEARISH", "BUY", "SELL", "UP", "DOWN",
      ].includes(String(v).toUpperCase()), `direction leaked: ${v}`);
    }
    assert.equal(legacy.engine26LocationCandidate.targetZone ?? null, null);
    assert.equal(legacy.engine26LocationCandidate.completionBoundary ?? null, null);
  }
});

test("adapter: Engine 3 v7 reads the alarm, Engine 6 identity version kept, 26B gets the zone inventory", () => {
  const loc = run([7070, 7080, 7085], 7092);
  const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(ZONES), snapshotTime: snapAfter(3) });
  const c = legacy.engine26LocationCandidate;
  assert.equal(c.candidateIdentityVersion, "engine26.strategy1.v2");
  assert.equal(c.candidateId, loc.visitId);
  assert.equal(c.entryZone.low, 7095);
  assert.equal(legacy.engine26GeometryHandoff.approvedNegotiatedZoneInventory.length, 5);
  const v7 = readLocation({
    engine26LocationCandidate: c,
    engine26ReactionHandoff: legacy.engine26ReactionHandoff,
    price: 7092,
    bars10m: bars([7070, 7080, 7085]).map((b) => ({ ...b, closeTimeMs: b.time * 1000 + TEN })),
    now: Date.parse(snapAfter(3)),
  });
  assert.equal(v7.source, "ENGINE26_ALARM_V2");
  assert.equal(v7.alarm, "NEAR_ZONE");
  assert.equal(v7.engine26Authorized, true);
  assert.equal(v7.engine26WatchSide, "NEUTRAL");
  assert.equal(v7.priceInZoneOrBand, true);
  // Alarm off -> legacy waiting contract (inactive, no ids), nearest zones still visible.
  const off = toLegacyEngine26A({ location: run([7070, 7075, 7076], 7076), inventory: [], snapshotTime: snapAfter(3) });
  assert.equal(off.engine26LocationCandidate.active, false);
  assert.equal(off.engine26LocationCandidate.candidateId, null);
  assert.equal(off.engine26ReactionHandoff.authorizeEngine3Evaluation ?? false, false);
  assert.equal(off.engine26LocationCandidate.locationAlarm.nearestAbove.low, 7095);
});

test("adapter: overlap -> legacy fields use the zone visit that started first", () => {
  // Enter D (7300-7340) first, then price moves into the overlap with E.
  const loc = run([7280, 7290, 7305, 7315, 7325], 7330);
  assert.equal(loc.zones.length, 2);
  const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(ZONES), snapshotTime: snapAfter(5) });
  assert.equal(legacy.engine26LocationCandidate.entryZone.low, 7300);
  assert.ok(legacy.engine26LocationCandidate.reasonCodes.includes("ENGINE26A_COMPAT_FIRST_STARTED_ZONE_VISIT"));
});

test("adapter: overlap that starts on the same bar -> legacy fields unresolved (fail closed), never a synthetic zone", () => {
  // Price jumps into the D/E overlap: both visits start on the same (forming) bar.
  const loc = run([7280, 7285, 7288], 7330);
  assert.equal(loc.alarm, true);
  assert.deepEqual(loc.zones.map((z) => [z.lo, z.hi]), [[7300, 7340], [7320, 7360]]);
  assert.equal(loc.zones[0].visitStartedAt, loc.zones[1].visitStartedAt);
  const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(ZONES), snapshotTime: snapAfter(3) });
  const c = legacy.engine26LocationCandidate;
  assert.equal(c.active, false);
  assert.equal(c.candidateId, null);
  assert.equal(c.zoneId, null);
  assert.equal(c.entryZone, null);
  assert.equal(legacy.engine26ReactionHandoff.authorizeEngine3Evaluation ?? false, false);
  assert.equal(legacy.engine26GeometryHandoff.entryZone, null);
  assert.ok(c.reasonCodes.includes("ENGINE26A_COMPAT_OVERLAP_UNRESOLVED"));
  assert.equal(c.locationAlarm.unresolvedOverlap, true);
  assert.equal(c.locationAlarm.atZone, null);
  assert.equal(c.locationAlarm.alarms.length, 2);
  // Every zone anywhere in the output is a real owner zone.
  const real = new Set(normalizeOwnerZones(ZONES).map((z) => `${z.lo}|${z.hi}`));
  const seen = [];
  (function walk(v) {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === "object") {
      const lo = v.lo ?? v.low, hi = v.hi ?? v.high;
      if (typeof lo === "number" && typeof hi === "number" && ("zoneId" in v || "id" in v)) seen.push(`${lo}|${hi}`);
      Object.values(v).forEach(walk);
    }
  })({ loc, legacy });
  assert.ok(seen.length > 0);
  for (const z of seen) assert.ok(real.has(z), `synthetic zone ${z}`);
  assert.doesNotMatch(JSON.stringify(legacy), /OVERLAP_OUTER_EDGES|E26Z-OVERLAP/);
});

function engine8Duplicate(dir, candidateId) {
  const script = `import { getEngine8DuplicateState } from "./logic/trading/engine8DuplicateState.js";
const r = getEngine8DuplicateState({ strategyId: "intraday_scalp@10m", candidateId: ${JSON.stringify(candidateId)}, planId: "PLAN-NEW" });
console.log(JSON.stringify({ candidateAlreadyOrdered: r.candidateAlreadyOrdered }));`;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: path.join(HERE, ".."),
    encoding: "utf8",
    env: { ...process.env, ENGINE8_PAPER_DATA_DIR: dir, TRADE_JOURNAL_DIR: dir },
  });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout.trim().split("\n").pop());
}

test("identity: Engine 8 refuses a second order in the same visit, allows a legitimate revisit", () => {
  const visit1 = run([7070, 7060, 7050], 7045);
  const sameVisitLater = run([7070, 7060, 7050, 7040], 7038);
  const revisit = run([7070, 7060, 7050, 7040, 7070, 7080, 7065, 7055], 7050);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e26v3-e8-"));
  try {
    fs.writeFileSync(path.join(dir, "paper-orders.json"), JSON.stringify([
      { candidateId: visit1.visitId, planId: "PLAN-1", strategyId: "intraday_scalp@10m", status: "CLOSED" },
    ]));
    fs.writeFileSync(path.join(dir, "trade-journal.json"), JSON.stringify([
      { tradeId: "T1", candidateId: visit1.visitId, symbol: "ES", strategyId: "intraday_scalp@10m", status: "CLOSED", accountMode: "PAPER" },
    ]));
    fs.writeFileSync(path.join(dir, "engine8-paper-acceptance-state.json"), JSON.stringify({ acceptanceTradeCompleted: false, newPaperOrdersAllowed: true }));
    assert.equal(engine8Duplicate(dir, sameVisitLater.visitId).candidateAlreadyOrdered, true);
    assert.equal(engine8Duplicate(dir, revisit.visitId).candidateAlreadyOrdered, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("buildEngine26AV3 returns the same four keys as buildEngine26A plus engine26Location", () => {
  const out = buildEngine26AV3({
    currentPrice: 7030,
    snapshotTime: snapAfter(3),
    bars10m: bars([7070, 7060, 7050]),
    manualZonesFilePath: ZONES_FILE,
  });
  assert.deepEqual(Object.keys(out).sort(), [
    "engine26GeneralLocation",
    "engine26GeometryHandoff",
    "engine26Location",
    "engine26LocationCandidate",
    "engine26ReactionHandoff",
  ]);
  assert.equal(out.engine26Location.engine, "engine26.location.v3");
  assert.equal(out.engine26LocationCandidate.engine26LocationV3.visitId, out.engine26Location.visitId);
});

test("open trade in another zone: Engine 3 reads the zone PRICE is in; trade identity kept (Dec 7 09:30-12:48 bug)", () => {
  // Short opened at zone B (7095-7120); price has fallen into zone A (7010-7053.25).
  const tradeZoneId = legacyEngine26ZoneId("ES", 7095, 7120);
  const trade = {
    symbol: "ES", strategyId: "intraday_scalp@10m", status: "OPEN", accountMode: "PAPER",
    tradeId: "T-SHORT", candidateId: "E26V-TRADE", zoneId: tradeZoneId,
  };
  for (const midlineZones of [false, true]) {
    const loc = resolveEngine26ALocation({
      negotiatedZones: ZONES, currentPrice: 7040, bars10m: bars([7080, 7060, 7045]),
      snapshotTime: snapAfter(3), openPaperTrades: [trade], midlineZones,
    });
    assert.equal(loc.alarm, true, `alarm (midline ${midlineZones})`);
    assert.equal(loc.zones[0].lo, 7010);
    assert.equal(loc.openTradeZoneId, tradeZoneId);
    const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(ZONES), snapshotTime: snapAfter(3) });
    const c = legacy.engine26LocationCandidate;
    // Trade identity stays (Engines 6/8/9).
    assert.equal(c.candidateId, "E26V-TRADE");
    assert.equal(c.zoneId, tradeZoneId);
    // Alarm block = the zone price is in.
    assert.equal(c.locationAlarm.atZone.low, 7010);
    assert.equal(c.locationAlarm.state, "AT_ZONE");
    const v7 = readLocation({
      engine26LocationCandidate: c, engine26ReactionHandoff: legacy.engine26ReactionHandoff,
      price: 7040, bars10m: bars([7080, 7060, 7045]).map((b) => ({ ...b, closeTimeMs: b.time * 1000 + TEN })),
      now: Date.parse(snapAfter(3)),
    });
    assert.equal(v7.zone.low, 7010, `Engine 3 zone (midline ${midlineZones})`);
    assert.equal(v7.alarm, "AT_ZONE");
    // Engine 3's zone differs from the trade candidate's zone -> Engine 6 cannot approve a 2nd trade.
    assert.notEqual(v7.zoneId, c.zoneId);
  }
  // Trade open, price at no zone: alarm block empty (no stale trade-zone alarm).
  const away = resolveEngine26ALocation({
    negotiatedZones: ZONES, currentPrice: 7075, bars10m: bars([7076, 7075, 7075]),
    snapshotTime: snapAfter(3), openPaperTrades: [trade],
  });
  const awayLegacy = toLegacyEngine26A({ location: away, inventory: normalizeOwnerZones(ZONES), snapshotTime: snapAfter(3) });
  assert.equal(awayLegacy.engine26LocationCandidate.candidateId, "E26V-TRADE");
  assert.equal(awayLegacy.engine26LocationCandidate.locationAlarm.atZone, null);
  assert.equal(awayLegacy.engine26LocationCandidate.locationAlarm.state, "NONE");
});
