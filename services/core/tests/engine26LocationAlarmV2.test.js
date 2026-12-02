// services/core/tests/engine26LocationAlarmV2.test.js
//
// Issue #506: Engine 26 location alarm V2 (flag ENGINE26_LOCATION_ALARM_V2,
// default OFF; supersedes ENGINE26_NEAR_ZONE_V1 when on).
// Synthetic fixtures only (tests/fixtures/engine26NearZoneV1Scenarios.js and
// hand-built bars below). No licensed market data.

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildEngine26A } from "../logic/engine26/buildEngine26LocationCandidate.js";
import { spawnSync } from "node:child_process";
import {
  ENGINE26_LOCATION_ALARM_PCT_OF_WIDTH,
  ENGINE26_LOCATION_ALARM_WICK_REQUIRES_CLOSE_IN_BAND,
  findOpenStrategy1Trade,
  findOpenStrategy1Trades,
  isEngine26LocationAlarmV2Enabled,
  resolveEngine26LocationAlarm,
} from "../logic/engine26/engine26LocationAlarmV2.js";
import { ENGINE3_SHADOW_CONFIG } from "../logic/engine3/v6/engine3ShadowConfig.js";
import { buildEngine26LocationReactionContext } from "../logic/engine3/engine26LocationReactionContext.js";
import { normalizeNegotiatedZone } from "../logic/engine3/v5/zone/normalizeNegotiatedZone.js";
import { buildEngine3V5Shadow } from "../logic/engine3/v5/buildEngine3V5Shadow.js";
import {
  SNAPSHOT_TIME,
  NEAR_ZONE_FIXTURE_ZONES_PATH,
  barsFromCloses,
  scenarios,
  DESCENDING_ONTO_LOWER,
} from "./fixtures/engine26NearZoneV1Scenarios.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OWNER_ZONES_FILE = path.join(HERE, "..", "data", "es-smz-manual-zones.txt");
const MEMORY = "/tmp/engine26-location-alarm-v2-test-nonexistent/memory.json";

// Fixture zones (see the scenarios file):
//   LOWER 7000.00-7053.25 width 53.25 band 7.9875 -> up to 7061.2375
//   UPPER 7095.00-7120.00 width 25.00 band 3.75   -> down to 7091.25
//   FAR   6900.00-6925.00
const LOWER = { lo: 7000, hi: 7053.25, zoneId: "LOWER" };
const UPPER = { lo: 7095, hi: 7120, zoneId: "UPPER" };
const FAR = { lo: 6900, hi: 6925, zoneId: "FAR" };
const ZONES = [LOWER, UPPER, FAR];

const sha = (value) =>
  crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Golden hashes of buildEngine26A output on origin/main (22a3a4c6, includes
// #505) before this change. `off` = both flags off; `v1` = only
// ENGINE26_NEAR_ZONE_V1 on. Regenerate only from main's builder.
const GOLDEN = {
  off: {
    "inside-lower": "6f546fda60f9941755bc5f1e8324f59c6dfd644e425dc521a9ff0c700dcd0d6f",
    "band-above-lower-no-previous": "d0d6d0b0629bf699c09de816996b4cce4312ba6bbb3042c4125d320ee59c4985",
    "band-above-lower-previous-short-upper": "6fd99f7a99b3077b650d430a1f0d46902c6e3e892c48aa0f288c96072e094179",
    "band-below-upper": "1cd78d70b28637c7ccd1855444593bdc9341f479f33ca5f699b784800ca39393",
    "between-zones": "f4cf8ddd5450e01e51f81676f85265f4685d5d9129d1bea05448d497a037196f",
    "just-outside-band": "2a966372ce9205ae5edd5298c018366f20cdc0ed605549942e949679e8d2f0f5",
    "far-side-above-lower": "e309857e761dd1132bf07bb08687de9d87abbf03d8f1ea5e53849fea22c26c1f",
    "open-trade-on-previous-short": "6fd99f7a99b3077b650d430a1f0d46902c6e3e892c48aa0f288c96072e094179",
  },
  v1: {
    "inside-lower": "ce13687e4d48a0d9dfa308891e27a949fe804bc1d2ad34d63f35eb743b86434b",
    "band-above-lower-no-previous": "ceac692ff6247fbd6fcc72f1236d3304ca1a708420df958477859d12eec2ce9c",
    "band-above-lower-previous-short-upper": "f36637d42bf984828eb4c5e1cf28cbecd99fbc6d7274bb68f2400b3c013ca237",
    "band-below-upper": "6fb2715b8cf9e1e09dea867e9bcb22a3f2a929fdeedf5ebf306c1f20af18e4c4",
    "between-zones": "52525f254658c580f9c5e3ddc937df3f8357cef5821a54b2bf0107781e9ebd36",
    "just-outside-band": "e79ba6e9d9698132bca677454708fdd6d80c4fdcc2da5e3d3699104b35e3949a",
    "far-side-above-lower": "667ba01b833c74d46e3d88d71a74603de8ee19bce838bc314f777a51490121e3",
    "open-trade-on-previous-short": "b22da9bba2dc01f86abdac0783e0d485f2b9a9af8f77ecff64cd23453f89d6b5",
  },
};

const SNAPSHOT_MS = Date.parse(SNAPSHOT_TIME);
const TEN_MIN_S = 600;
// Start (seconds) of the last 10m bar that has closed at SNAPSHOT_TIME.
const LAST_COMPLETED_START_S =
  Math.floor(SNAPSHOT_MS / 1000 / TEN_MIN_S) * TEN_MIN_S - TEN_MIN_S;

// Hand-built bars: `ranges` are [low, high] of completed bars ending at the
// last completed bar; `forming` (optional) is the forming bar's [low, high].
function bars(ranges, forming = null) {
  const first = LAST_COMPLETED_START_S - (ranges.length - 1) * TEN_MIN_S;
  const out = ranges.map(([low, high], i) => ({
    time: first + i * TEN_MIN_S,
    open: high,
    high,
    low,
    close: low,
    volume: 1000,
    completed: true,
  }));
  if (forming) {
    out.push({
      time: LAST_COMPLETED_START_S + TEN_MIN_S,
      open: forming[1],
      high: forming[1],
      low: forming[0],
      close: forming[0],
      volume: 10,
    });
  }
  return out;
}

const alarmAt = (price, barList = bars([[7075, 7078]]), extra = {}) =>
  resolveEngine26LocationAlarm({
    zones: ZONES,
    currentPrice: price,
    bars10m: barList,
    snapshotTime: SNAPSHOT_TIME,
    ...extra,
  });

function scenario(name) {
  const found = scenarios(buildEngine26A, MEMORY).find((s) => s.name === name);
  assert.ok(found, name);
  return found.input;
}

const v2 = (input, extra = {}) =>
  buildEngine26A({ ...input, ...extra, locationAlarmV2Enabled: true });

// Every value under a key containing "direction" (any case), recursively.
function directionValues(value, trail = "", out = []) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => directionValues(v, `${trail}[${i}]`, out));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const here = trail ? `${trail}.${k}` : k;
      if (/direction/i.test(k) && (typeof v === "string" || v === null)) {
        out.push([here, v]);
      }
      directionValues(v, here, out);
    }
  }
  return out;
}

function allStrings(value, trail = "", out = []) {
  if (Array.isArray(value)) value.forEach((v, i) => allStrings(v, `${trail}[${i}]`, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) allStrings(v, trail ? `${trail}.${k}` : k, out);
  } else if (typeof value === "string") out.push([trail, value]);
  return out;
}

test("flag parsing: default OFF, explicit on values only", () => {
  assert.equal(isEngine26LocationAlarmV2Enabled({}), false);
  assert.equal(isEngine26LocationAlarmV2Enabled({ ENGINE26_LOCATION_ALARM_V2: "" }), false);
  assert.equal(isEngine26LocationAlarmV2Enabled({ ENGINE26_LOCATION_ALARM_V2: "NO" }), false);
  for (const v of ["YES", "true", "1", "on"]) {
    assert.equal(isEngine26LocationAlarmV2Enabled({ ENGINE26_LOCATION_ALARM_V2: v }), true);
  }
});

test("band pct is the single owner-locked 15% constant", () => {
  assert.equal(ENGINE26_LOCATION_ALARM_PCT_OF_WIDTH, 0.15);
  assert.equal(
    ENGINE26_LOCATION_ALARM_PCT_OF_WIDTH,
    ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth
  );
});

test("flag OFF: output byte-identical to main (golden), V1-only output unchanged too", () => {
  delete process.env.ENGINE26_LOCATION_ALARM_V2;
  delete process.env.ENGINE26_NEAR_ZONE_V1;
  for (const s of scenarios(buildEngine26A, MEMORY)) {
    const omitted = buildEngine26A(s.input);
    assert.equal(sha(omitted), GOLDEN.off[s.name], `off golden ${s.name}`);
    const explicitOff = buildEngine26A({ ...s.input, locationAlarmV2Enabled: false });
    assert.equal(JSON.stringify(explicitOff), JSON.stringify(omitted), s.name);
    const v1Only = buildEngine26A({ ...s.input, nearZoneV1Enabled: true, locationAlarmV2Enabled: false });
    assert.equal(sha(v1Only), GOLDEN.v1[s.name], `v1 golden ${s.name}`);
    assert.equal("locationAlarm" in omitted.engine26LocationCandidate, false);
    assert.equal("locationAlarm" in omitted.engine26ReactionHandoff, false);
  }
});

test("flag ON supersedes ENGINE26_NEAR_ZONE_V1 and leaves the general parent unchanged", () => {
  for (const s of scenarios(buildEngine26A, MEMORY)) {
    const onlyV2 = v2(s.input);
    const both = v2(s.input, { nearZoneV1Enabled: true });
    const c = both.engine26LocationCandidate;
    assert.equal("nearZoneV1" in c, false, s.name);
    assert.equal(c.locationAlarm.supersededNearZoneV1, true);
    assert.equal(onlyV2.engine26LocationCandidate.locationAlarm.supersededNearZoneV1, false);
    const strip = (o) => {
      const copy = structuredClone(o);
      delete copy.engine26LocationCandidate.locationAlarm.supersededNearZoneV1;
      return copy;
    };
    assert.deepEqual(strip(both), strip(onlyV2), s.name);
    // GENERAL_PARENT is a separate contract: not changed by this flag.
    const off = buildEngine26A(s.input);
    assert.deepEqual(onlyV2.engine26GeneralLocation, off.engine26GeneralLocation, s.name);
  }
});

test("band, price ABOVE a zone: zoneHigh + 15% inclusive, one tick beyond is out", () => {
  // band 7.9875: 7061.00 in (7.75 out), 7061.25 out (8.00).
  const inBand = alarmAt(7061);
  assert.equal(inBand.atZone.zoneId, "LOWER");
  assert.equal(inBand.atZone.alarm, "NEAR_ZONE");
  assert.equal(inBand.atZone.relation, "ABOVE_ZONE");
  assert.equal(inBand.atZone.source, "LIVE_PRICE");
  assert.equal(inBand.atZone.distanceToEdgePoints, 7.75);
  assert.equal(inBand.atZone.bandPoints, 7.99);
  assert.equal(inBand.atZone.bandEdge, 7061.24);
  assert.equal(alarmAt(7061.25).atZone, null);
  assert.equal(alarmAt(7061.25).state, "NONE");
});

test("band, price BELOW a zone: zoneLow - 15% inclusive, beyond is out", () => {
  // band 3.75 exactly: 7091.25 in, 7091.00 out.
  const inBand = alarmAt(7091.25);
  assert.equal(inBand.atZone.zoneId, "UPPER");
  assert.equal(inBand.atZone.alarm, "NEAR_ZONE");
  assert.equal(inBand.atZone.relation, "BELOW_ZONE");
  assert.equal(inBand.atZone.bandEdge, 7091.25);
  assert.equal(alarmAt(7091).atZone, null);
});

test("inside a zone is AT_ZONE; past a zone and its band is reported as outside", () => {
  const inside = alarmAt(7040);
  assert.equal(inside.state, "AT_ZONE");
  assert.equal(inside.atZone.relation, "INSIDE");
  assert.equal(inside.containingZoneId, "LOWER");
  // Broke down through LOWER, now 2 points below it: band on the side price is
  // on (below) still alarms; Engine 3 decides sweep vs break.
  const justBelow = alarmAt(6998, bars([[6996, 6999]]));
  assert.equal(justBelow.atZone.zoneId, "LOWER");
  assert.equal(justBelow.atZone.relation, "BELOW_ZONE");
  assert.equal(justBelow.atZone.alarm, "NEAR_ZONE");
  // 9 points below (band 7.99): outside, no alarm, plain BELOW_ZONE relation.
  const beyond = alarmAt(6991, bars([[6989, 6991.5]]));
  assert.equal(beyond.state, "NONE");
  const lower = beyond.zones.find((z) => z.zoneId === "LOWER");
  assert.equal(lower.relation, "BELOW_ZONE");
  assert.equal(lower.alarm, null);
});

test("wick touch: last completed 10m bar reaching the band or the zone fires", () => {
  // Live price 7065 is outside LOWER's band (11.75 out).
  assert.equal(alarmAt(7065, bars([[7063, 7068]])).state, "NONE");
  const bandWick = alarmAt(7065, bars([[7058, 7068]]));
  assert.equal(bandWick.atZone.zoneId, "LOWER");
  assert.equal(bandWick.atZone.alarm, "NEAR_ZONE");
  assert.equal(bandWick.atZone.source, "COMPLETED_BAR_WICK");
  assert.equal(bandWick.atZone.liveTouch, null);
  assert.equal(bandWick.atZone.wickTouch, "NEAR_ZONE");
  const zoneWick = alarmAt(7065, bars([[7052, 7068]]));
  assert.equal(zoneWick.atZone.alarm, "AT_ZONE");
  assert.equal(zoneWick.atZone.source, "COMPLETED_BAR_WICK");
  // Only the most recent completed bar counts: an older wick does not.
  assert.equal(alarmAt(7065, bars([[7052, 7068], [7063, 7068]])).state, "NONE");
  // Band edge for wicks is inclusive (7061.2375): 7061.25 low is out.
  assert.equal(alarmAt(7065, bars([[7061.25, 7068]])).state, "NONE");
  assert.equal(alarmAt(7065, bars([[7061, 7068]])).atZone.zoneId, "LOWER");
});

test("forming bar never counts (unflagged last bar, or completed:true closing after the snapshot)", () => {
  // Forming bar wicks into LOWER; the last completed bar does not.
  const forming = alarmAt(7065, bars([[7063, 7068]], [7040, 7066]));
  assert.equal(forming.state, "NONE");
  assert.equal(forming.lastCompletedBar.low, 7063);
  // A bar marked completed:true that closes after the snapshot is also ignored.
  const lying = bars([[7063, 7068]]);
  lying.push({ time: LAST_COMPLETED_START_S + TEN_MIN_S, open: 7066, high: 7066, low: 7040, close: 7050, volume: 1, completed: true });
  assert.equal(alarmAt(7065, lying).state, "NONE");
  // Future bars (lookahead) are ignored.
  const future = bars([[7063, 7068]]);
  future.push({ time: LAST_COMPLETED_START_S + 3 * TEN_MIN_S, open: 7050, high: 7050, low: 7040, close: 7045, volume: 1, completed: true });
  assert.equal(alarmAt(7065, future).state, "NONE");
});

test("nearest above and below, with distances; the zone price is in is excluded", () => {
  const between = alarmAt(7075);
  assert.equal(between.nearestBelow.zoneId, "LOWER");
  assert.equal(between.nearestBelow.distancePoints, 21.75);
  assert.equal(between.nearestAbove.zoneId, "UPPER");
  assert.equal(between.nearestAbove.distancePoints, 20);
  assert.equal(between.selectedZoneId, "UPPER");
  assert.equal(between.selectionRule, "NEAREST_ZONE_NO_ALARM");
  assert.equal(between.candidateActive, false);
  assert.equal(between.zones.length, 3);
  const inside = alarmAt(7040, bars([[7038, 7042]]));
  assert.equal(inside.nearestBelow.zoneId, "FAR");
  assert.equal(inside.nearestBelow.distancePoints, 115);
  assert.equal(inside.nearestAbove.zoneId, "UPPER");
  assert.equal(inside.nearestAbove.distancePoints, 55);
  const top = alarmAt(7200, bars([[7198, 7202]]));
  assert.equal(top.nearestAbove, null);
  assert.equal(top.nearestBelow.zoneId, "UPPER");
});

test("several zones in range: every one is listed, AT before NEAR, live before wick", () => {
  // Two close zones: A 7100-7110 (band 1.5), B 7112-7132 (band 3).
  const A = { lo: 7100, hi: 7110, zoneId: "A" };
  const B = { lo: 7112, hi: 7132, zoneId: "B" };
  const both = resolveEngine26LocationAlarm({
    zones: [B, A], currentPrice: 7111, bars10m: bars([[7110.5, 7111.5]]), snapshotTime: SNAPSHOT_TIME,
  });
  assert.equal(both.alarms.length, 2);
  assert.deepEqual(both.alarms.map((a) => a.zoneId), ["A", "B"]); // 1 vs 1: lower zone first
  assert.ok(both.reasonCodes.includes("ENGINE26_LOCATION_ALARM_V2_SEVERAL_ZONES_IN_RANGE"));
  // Inside B with a wick into A's band: AT_ZONE (B) first.
  const inB = resolveEngine26LocationAlarm({
    zones: [A, B], currentPrice: 7113, bars10m: bars([[7111, 7114]]), snapshotTime: SNAPSHOT_TIME,
  });
  assert.equal(inB.atZone.zoneId, "B");
  assert.equal(inB.atZone.alarm, "AT_ZONE");
  assert.equal(inB.alarms.find((a) => a.zoneId === "A").alarm, "NEAR_ZONE");
  // Live NEAR on A (1.4 out, band 1.5) vs wick-only NEAR on a narrow zone C
  // (7112.5-7114.5, band 0.3; 1.1 out, wick high 7112.3): live first, even
  // though C is closer.
  const C = { lo: 7112.5, hi: 7114.5, zoneId: "C" };
  const liveFirst = resolveEngine26LocationAlarm({
    zones: [C, A], currentPrice: 7111.4, bars10m: bars([[7111.3, 7112.3]]), snapshotTime: SNAPSHOT_TIME,
  });
  assert.deepEqual(liveFirst.alarms.map((a) => [a.zoneId, a.source]), [
    ["A", "LIVE_PRICE_AND_COMPLETED_BAR_WICK"],
    ["C", "COMPLETED_BAR_WICK"],
  ]);
});

test("builder: alarm wakes Engine 3 (active, INSIDE_LOCATION); no alarm keeps it asleep", () => {
  const near = v2(scenario("band-above-lower-no-previous"));
  const c = near.engine26LocationCandidate;
  assert.equal(c.active, true);
  assert.equal(c.status, "INSIDE_LOCATION");
  assert.equal(c.entryZoneLow, 7000);
  assert.equal(c.entryZoneHigh, 7053.25);
  assert.equal(c.nearZone, true);
  assert.equal(c.bandPoints, 7.99);
  assert.equal(c.locationAlarm.state, "NEAR_ZONE");
  assert.equal(c.strategyEligibility.eligible, true);
  assert.equal(c.candidateIdentityVersion, "engine26.strategy1.v2");
  // Target is not chosen by Engine 26 (no direction); 26B picks it after Engine 6.
  assert.equal(c.targetZone, null);
  assert.ok(c.approvedNegotiatedZoneInventory.length >= 2);
  assert.equal(near.engine26ReactionHandoff.authorizeEngine3Evaluation, true);
  assert.equal(near.engine26ReactionHandoff.locationAlarm.atZone.low, 7000);

  const away = v2(scenario("between-zones"));
  assert.equal(away.engine26LocationCandidate.active, false);
  assert.equal(away.engine26LocationCandidate.status, "LOCATION_DETECTED");
  assert.equal(away.engine26LocationCandidate.locationAlarm.state, "NONE");
  assert.equal(away.engine26ReactionHandoff.authorizeEngine3Evaluation, false);
});

test("builder: no direction emitted anywhere (candidate, handoffs), all scenarios", () => {
  for (const s of scenarios(buildEngine26A, MEMORY)) {
    const out = v2(s.input);
    for (const part of ["engine26LocationCandidate", "engine26ReactionHandoff", "engine26GeometryHandoff"]) {
      const found = directionValues(out[part]).filter(([, v]) => v === "LONG" || v === "SHORT");
      assert.deepEqual(found, [], `${s.name} ${part}`);
      // No LONG/SHORT token in any string either (reason codes included).
      const tokens = allStrings(out[part]).filter(([, v]) => /(^|_)(LONG|SHORT)(_|$)/.test(v));
      assert.deepEqual(tokens, [], `${s.name} ${part} strings`);
    }
    const c = out.engine26LocationCandidate;
    assert.equal(c.directionBias, "NEUTRAL");
    assert.equal(c.directionSource, "ENGINE26_LOCATION_ALARM_V2_NO_DIRECTION");
    assert.equal(c.locationAlarm.direction, null);
    assert.equal(c.locationAlarm.directionAuthority, "ENGINE3");
    assert.equal(c.contactState, null);
    assert.equal(c.chainArmed, false);
  }
});

test("builder: no favourite zone; a previous SHORT child on another zone is ignored (Dec 1-2 shape)", () => {
  const out = v2(scenario("band-above-lower-previous-short-upper"));
  const c = out.engine26LocationCandidate;
  assert.equal(c.entryZoneLow, 7000);
  assert.equal(c.status, "INSIDE_LOCATION");
  assert.equal(c.directionBias, "NEUTRAL");
  assert.equal(c.priorZoneId, null);
  // Wick version: live 7065 (outside band), last completed bar low 7058.
  const wick = v2(scenario("band-above-lower-previous-short-upper"), {
    currentPrice: 7065,
    bars10m: bars([[7062, 7070], [7058, 7066]], [7064, 7066]),
  });
  assert.equal(wick.engine26LocationCandidate.entryZoneLow, 7000);
  assert.equal(wick.engine26LocationCandidate.locationAlarm.atZone.source, "COMPLETED_BAR_WICK");
  assert.equal(wick.engine26ReactionHandoff.authorizeEngine3Evaluation, true);
});

test("builder: open Strategy 1 trade keeps its entry zone until it closes", () => {
  const input = scenario("open-trade-on-previous-short");
  const out = v2(input);
  const c = out.engine26LocationCandidate;
  // Trade zone (UPPER) kept; the alarm still reports LOWER.
  assert.equal(c.entryZoneLow, 7095);
  assert.equal(c.active, true);
  assert.equal(c.status, "OBSERVING_ZONE_REACTION");
  assert.equal(c.directionBias, "NEUTRAL");
  assert.equal(c.locationAlarm.openTradeZone.keptForManagement, true);
  assert.equal(c.locationAlarm.selectionRule, "OPEN_STRATEGY1_TRADE_ZONE_KEPT");
  assert.equal(c.locationAlarm.atZone.low, 7000);
  // Trade closed: the alarm zone becomes the candidate.
  const closed = v2({ ...input, openPaperTrades: [{ ...input.openPaperTrades[0], status: "CLOSED" }] });
  assert.equal(closed.engine26LocationCandidate.entryZoneLow, 7000);
  assert.equal(closed.engine26LocationCandidate.locationAlarm.openTradeZone, null);
  // LIVE / other strategies are never treated as the Strategy 1 PAPER trade.
  assert.equal(findOpenStrategy1Trade({ openPaperTrades: [{ ...input.openPaperTrades[0], accountMode: "LIVE" }], symbol: "ES", strategyId: "intraday_scalp@10m" }), null);
  assert.equal(findOpenStrategy1Trade({ openPaperTrades: [{ ...input.openPaperTrades[0], strategyId: "other" }], symbol: "ES", strategyId: "intraday_scalp@10m" }), null);
  // Trade id in identity / setup shapes is read too.
  const t = findOpenStrategy1Trade({ openPaperTrades: [{ symbol: "ES", strategyId: "intraday_scalp@10m", status: "OPEN", accountMode: "PAPER", identity: { zoneId: "Z1", candidateId: "C1" } }], symbol: "ES", strategyId: "intraday_scalp@10m" });
  assert.equal(t.zoneId, "Z1");
  assert.equal(t.candidateId, "C1");
});

test("builder: lifecycle start carries over only for the same zone and state", () => {
  const input = scenario("band-above-lower-no-previous");
  const first = v2(input).engine26LocationCandidate;
  const later = "2026-07-15T18:34:00.000Z";
  const second = v2({ ...input, snapshotTime: later, previousLocationCandidate: first }).engine26LocationCandidate;
  assert.equal(second.candidateLifecycleStartTime, first.candidateLifecycleStartTime);
  assert.equal(second.candidateId, first.candidateId);
  const moved = v2({ ...scenario("between-zones"), snapshotTime: later, previousLocationCandidate: first }).engine26LocationCandidate;
  assert.equal(moved.candidateLifecycleStartTime, later);
});

test("Engine 3 works with no Engine 26 direction (no Engine 3 change needed)", () => {
  const out = v2(scenario("band-above-lower-no-previous"));
  const handoff = out.engine26ReactionHandoff;
  // v5 / v6 zone input: eligible without a direction.
  const normalized = normalizeNegotiatedZone({
    engine26LocationCandidate: out.engine26LocationCandidate,
    engine26ReactionHandoff: handoff,
  });
  assert.equal(normalized.eligible, true);
  // Live paperScalpReaction location context: a confirmed LONG or SHORT from
  // Engine 3's own price action is accepted (no "conflicts with candidate").
  for (const direction of ["LONG", "SHORT"]) {
    const ctx = buildEngine26LocationReactionContext({
      engine26ReactionHandoff: handoff,
      reactionInput: { direction, state: direction === "LONG" ? "RECLAIMED_LEVEL" : "LOST_LEVEL", quality: "A", confirmed: true, currentPrice: 7058.5 },
    });
    assert.equal(ctx.state, "REACTION_CONFIRMED", direction);
    assert.equal(ctx.blocker, null);
  }
});

test("owner zones file untouched; V2 never reads or writes Engine 26 memory", () => {
  const before = fs.readFileSync(OWNER_ZONES_FILE);
  const beforeStat = fs.statSync(OWNER_ZONES_FILE).mtimeMs;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e26v2-"));
  const memoryFile = path.join(dir, "memory.json");
  const memoryBody = JSON.stringify({ schema: "engine26.negotiatedZoneMemory.v1", records: { sentinel: { direction: "SHORT" } } });
  fs.writeFileSync(memoryFile, memoryBody);
  for (const s of scenarios(buildEngine26A, MEMORY)) {
    v2(s.input, { memoryFilePath: memoryFile, persistMemory: true });
  }
  v2({ ...scenario("inside-lower"), manualZonesFilePath: undefined, memoryFilePath: memoryFile, persistMemory: true });
  assert.equal(fs.readFileSync(memoryFile, "utf8"), memoryBody);
  assert.deepEqual(fs.readFileSync(OWNER_ZONES_FILE), before);
  assert.equal(fs.statSync(OWNER_ZONES_FILE).mtimeMs, beforeStat);
  const src = fs.readFileSync(path.join(HERE, "..", "logic", "engine26", "engine26LocationAlarmV2.js"), "utf8");
  assert.equal(/writeFile|appendFile|createWriteStream|from "node:fs"|from "fs"/.test(src), false);
  assert.ok(fs.existsSync(NEAR_ZONE_FIXTURE_ZONES_PATH));
  assert.ok(DESCENDING_ONTO_LOWER.length > 0 && typeof barsFromCloses === "function");
});

test("unflagged last bar counts once its 10 minutes have ended; completed:false never counts", () => {
  // No forming bar in the array: the last bar (wick into LOWER's band) has
  // closed at the snapshot time, so it is the last completed bar.
  const noForming = bars([[7063, 7068], [7058, 7066]]).map(({ completed, ...b }) => b);
  const a = alarmAt(7065, noForming);
  assert.equal(a.atZone?.zoneId, "LOWER");
  assert.equal(a.lastCompletedBar.low, 7058);
  // Same bar explicitly marked completed:false: ignored, the older bar is used.
  const flaggedOpen = noForming.map((b, i) => (i === noForming.length - 1 ? { ...b, completed: false } : b));
  assert.equal(alarmAt(7065, flaggedOpen).state, "NONE");
  // Unflagged last bar still inside its 10 minutes: ignored.
  const early = alarmAt(7065, noForming, { snapshotTime: new Date(Date.parse(SNAPSHOT_TIME) - 5 * 60 * 1000).toISOString() });
  assert.notEqual(early.lastCompletedBar?.low, 7058);
});

// ---- Sentinel #507 fixes -------------------------------------------------

const AWAY_BARS = () => barsFromCloses([7076, 7075, 7074, 7075, 7076]);

// Visit 1 at LOWER, leave (price between zones), visit 2 at LOWER again.
function threeCycles() {
  const base = scenario("inside-lower");
  const visit1 = v2(base).engine26LocationCandidate;
  const away = v2({ ...base, currentPrice: 7075, bars10m: AWAY_BARS(), previousLocationCandidate: visit1 }).engine26LocationCandidate;
  const visit2Time = "2026-07-15T18:31:30.000Z";
  const visit2 = v2({ ...base, snapshotTime: visit2Time, previousLocationCandidate: away });
  return { base, visit1, away, visit2: visit2.engine26LocationCandidate, visit2Out: visit2 };
}

test("fix 1: candidateId is one per alarm visit (stable within, new on revisit)", () => {
  const { base, visit1, away, visit2 } = threeCycles();
  assert.equal(visit1.zoneId, visit2.zoneId);
  assert.notEqual(visit1.candidateId, visit2.candidateId);
  assert.notEqual(away.candidateId, visit1.candidateId);
  // Same visit, later cycle: same id.
  const same = v2({ ...base, snapshotTime: "2026-07-15T18:34:00.000Z", previousLocationCandidate: visit2 }).engine26LocationCandidate;
  assert.equal(same.candidateId, visit2.candidateId);
  assert.equal(same.candidateLifecycleStartTime, visit2.candidateLifecycleStartTime);
});

test("fix 1: open-trade zone keeps the trade's candidateId while the trade is open", () => {
  const input = scenario("open-trade-on-previous-short");
  const out = v2(input).engine26LocationCandidate;
  assert.equal(out.candidateId, input.openPaperTrades[0].candidateId);
  const later = v2({ ...input, snapshotTime: "2026-07-15T18:40:00.000Z", previousLocationCandidate: out }).engine26LocationCandidate;
  assert.equal(later.candidateId, input.openPaperTrades[0].candidateId);
});

function engine8Duplicate(dir, candidateId) {
  const script = `import { getEngine8DuplicateState } from "./logic/trading/engine8DuplicateState.js";
const r = getEngine8DuplicateState({ strategyId: "intraday_scalp@10m", candidateId: ${JSON.stringify(candidateId)}, planId: "PLAN-NEW" });
console.log(JSON.stringify({ candidateAlreadyOrdered: r.candidateAlreadyOrdered, openTradeForStrategy: r.openTradeForStrategy }));`;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: path.join(HERE, ".."),
    encoding: "utf8",
    env: { ...process.env, ENGINE8_PAPER_DATA_DIR: dir, TRADE_JOURNAL_DIR: dir },
  });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout.trim().split("\n").pop());
}

test("fix 1: Engine 8 duplicate guard: a closed trade at zone Z does not block a new visit at Z; a same-visit duplicate still does", () => {
  const { visit1, visit2 } = threeCycles();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e26v2-e8-"));
  try {
    // Visit 1 traded and closed (order + journal record carry visit 1's id).
    fs.writeFileSync(path.join(dir, "paper-orders.json"), JSON.stringify([
      { candidateId: visit1.candidateId, planId: "PLAN-1", strategyId: "intraday_scalp@10m", status: "CLOSED" },
    ]));
    fs.writeFileSync(path.join(dir, "trade-journal.json"), JSON.stringify([
      { tradeId: "T1", candidateId: visit1.candidateId, symbol: "ES", strategyId: "intraday_scalp@10m", status: "CLOSED", accountMode: "PAPER" },
    ]));
    fs.writeFileSync(path.join(dir, "engine8-paper-acceptance-state.json"), JSON.stringify({ acceptanceTradeCompleted: false, newPaperOrdersAllowed: true }));
    const sameVisit = engine8Duplicate(dir, visit1.candidateId);
    assert.equal(sameVisit.candidateAlreadyOrdered, true);
    const newVisit = engine8Duplicate(dir, visit2.candidateId);
    assert.equal(newVisit.candidateAlreadyOrdered, false);
    assert.equal(newVisit.openTradeForStrategy, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("fix 2: wick rule switch: wick-only touch needs the bar to CLOSE in the zone or band when on", () => {
  assert.equal(ENGINE26_LOCATION_ALARM_WICK_REQUIRES_CLOSE_IN_BAND, false); // owner Dec 2 design until the owner decides
  const on = (price, barList) => alarmAt(price, barList, { wickRequiresCloseInBand: true });
  // Bar wicked to 7058 (LOWER band) but closed at 7066 (outside the 7061.24 edge).
  const wickedOut = [{ time: LAST_COMPLETED_START_S, open: 7068, high: 7068, low: 7058, close: 7066, volume: 1, completed: true }];
  assert.equal(alarmAt(7066, wickedOut).atZone?.zoneId, "LOWER");
  assert.equal(on(7066, wickedOut).state, "NONE");
  // Same wick, bar closed at 7060 (inside the band): counts with the switch on.
  const closedIn = [{ time: LAST_COMPLETED_START_S, open: 7068, high: 7068, low: 7058, close: 7060, volume: 1, completed: true }];
  assert.equal(on(7065, closedIn).atZone?.source, "COMPLETED_BAR_WICK");
  // Live-price touches are never affected by the switch.
  assert.equal(on(7059, wickedOut).atZone?.source, "LIVE_PRICE");
  assert.equal(on(7066, wickedOut).wickRequiresCloseInBand, true);
});

test("fix 5: zone midline is tick-rounded", () => {
  const a = resolveEngine26LocationAlarm({ zones: [{ lo: 7000, hi: 7053.25, zoneId: "L" }], currentPrice: 7040, bars10m: [], snapshotTime: SNAPSHOT_TIME });
  assert.equal(a.zones[0].midline, 7026.75); // 7026.625 -> nearest tick
  assert.equal(a.zones[0].midline % 0.25, 0);
});

test("fix 7: open-trade zone missing from inventory keeps the trade's stored bounds; >1 open trade handled", () => {
  const input = scenario("open-trade-on-previous-short");
  const trade = {
    symbol: "ES", strategyId: "intraday_scalp@10m", status: "OPEN", accountMode: "PAPER",
    tradeId: "T-OLD", identity: { zoneId: "E26Z-not-in-inventory", candidateId: "C-OLD" },
    setup: { confluence: { context: { reaction: { engine3V5: { normalizedZoneInput: { zone: { low: 7130, high: 7150 } } } } } } },
    createdAt: "2026-07-15T17:00:00.000Z",
  };
  const out = v2({ ...input, openPaperTrades: [trade] }).engine26LocationCandidate;
  assert.equal(out.entryZoneLow, 7130);
  assert.equal(out.entryZoneHigh, 7150);
  assert.equal(out.active, true);
  assert.equal(out.candidateId, "C-OLD");
  assert.equal(out.locationAlarm.openTradeZone.zoneFromTradeRecord, true);
  assert.equal(out.locationAlarm.openTradeZone.keptForManagement, true);
  // No stored bounds and not in inventory: reported, candidate follows the alarm.
  const bare = v2({ ...input, openPaperTrades: [{ ...trade, setup: {} }] }).engine26LocationCandidate;
  assert.equal(bare.locationAlarm.openTradeZone.inInventory, false);
  assert.ok(bare.locationAlarm.reasonCodes.includes("ENGINE26_LOCATION_ALARM_V2_OPEN_TRADE_ZONE_NOT_IN_INVENTORY"));
  // Two open trades on different zones: the most recently opened one is kept.
  const newer = { ...input.openPaperTrades[0], tradeId: "T-NEW", createdAt: "2026-07-15T18:00:00.000Z" };
  const both = findOpenStrategy1Trades({ openPaperTrades: [newer, trade], symbol: "ES", strategyId: "intraday_scalp@10m" });
  assert.equal(both.multiple, true);
  assert.equal(both.selected.tradeId, "T-NEW");
  const two = v2({ ...input, openPaperTrades: [trade, newer] }).engine26LocationCandidate;
  assert.equal(two.entryZoneLow, 7095);
  assert.equal(two.locationAlarm.openTradeZone.multipleOpenTrades, true);
  assert.equal(two.locationAlarm.openTradeZone.otherOpenTrades[0].tradeId, "T-OLD");
});

test("fix 3 (probe, Engine 3 v5 unchanged): a new visit id is seen as an identity change but v5 does not reset on it", () => {
  // Documents current v5 behaviour for #446: the prior direction survives a
  // new candidate id when completed 5m control still supports it
  // (SAME_SIDE_PRICE_ACTION_CONTROL); with no support (flat bars) it is
  // released to NEUTRAL, same as within one visit.
  const { visit1, visit2Out } = threeCycles();
  const T = Math.floor(Date.parse(SNAPSHOT_TIME) / 1000);
  const series = (n, step, from, inc) => Array.from({ length: n }, (_, i) => {
    const o = from + i * inc;
    return { time: Math.floor(T / step) * step - (n - i) * step, open: o, high: o + inc + 0.5, low: o - 0.25, close: o + inc, volume: 500 + i * 10 };
  });
  const run = (prev, b1, b5) => buildEngine3V5Shadow({
    engine26LocationCandidate: visit2Out.engine26LocationCandidate,
    engine26ReactionHandoff: visit2Out.engine26ReactionHandoff,
    bars1m: b1, bars5m: b5, bars10m: [], evaluationTimeMs: Date.parse(SNAPSHOT_TIME),
    previousCanonical: prev, shadowMode: false,
  }).canonical.canonical;
  const priorLongOldVisit = { direction: "LONG", candidateId: visit1.candidateId };
  const flat = run(priorLongOldVisit, series(120, 60, 7040, 0), series(40, 300, 7040, 0));
  assert.equal(flat.direction, "NEUTRAL");
  const supported = run(priorLongOldVisit, series(120, 60, 7020, 0.1), series(40, 300, 7020, 0.5));
  assert.equal(supported.direction, "LONG");
  assert.equal(supported.canonicalSource, "SAME_SIDE_PRICE_ACTION_CONTROL");
  const fresh = run({ direction: "NEUTRAL", candidateId: null }, series(120, 60, 7020, 0.1), series(40, 300, 7020, 0.5));
  assert.equal(fresh.canonicalSource, "PRICE_ACTION_CONTROL");
});
