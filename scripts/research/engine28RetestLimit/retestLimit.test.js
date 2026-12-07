// Synthetic fixtures only. node --test scripts/research/engine28RetestLimit/retestLimit.test.js
import test from "node:test";
import assert from "node:assert/strict";
import {
  extractCheck, parseNegZones, bufferPoints, nextZone, findHeldRuns, findDeparture, retestPrices, volumePoc,
  buildTodBaseline, pullbackVolume, waitForFill, manageTrade, sizeResults, isDaySession, sessionKey,
} from "./retestLimit.core.js";

const Z = { lo: 1000, hi: 1040 }; // width 40, buffer 6, midline 1020
const bar = (time, o, h, l, c, v = 100) => ({ time, open: o, high: h, low: l, close: c, volume: v });
const T0 = 1_800_000_000 - (1_800_000_000 % 86400) + 15 * 3600; // 15:00Z on some day

test("zones: parse, buffer, next zone", () => {
  const zs = parseNegZones("  | NEG 1000.00-1040.00\n | NEG 1100-1130\nx | NEG 900-950 # c\n | NEG 1000-1040");
  assert.equal(zs.length, 3);
  assert.equal(bufferPoints(Z), 6);
  assert.equal(bufferPoints({ lo: 0, hi: 10 }), 2);
  assert.deepEqual(nextZone(zs, Z, "LONG"), { lo: 1100, hi: 1130, mid: 1115 });
  assert.deepEqual(nextZone(zs, Z, "SHORT"), { lo: 900, hi: 950, mid: 925 });
});

test("extractCheck reads v5, v7 and the wave-end kill", () => {
  const snap = {
    snapshotTime: "2026-12-06T23:20:00Z",
    currentPrice: 1045,
    strategies: { "intraday_scalp@10m": { confluence: { context: { reaction: {
      engine3Strategy1Handoff: { direction: "LONG", active: true, engine3Strategy1QualifiedForEngine6: true, zone: { lo: 1000, hi: 1040 } },
      engine3V7: { direction: "LONG", heldCycles: 3, visit: { active: true, visitId: "v1" }, location: { priceInZoneOrBand: true },
        context: { sources: [{ text: "Submicro C; invalid on a 10m close below 1010.75; next" }] } },
      engine3V7LiveGate: { approved: false, zone: { low: 1000, high: 1040 } },
    } } } } },
  };
  const r = extractCheck(snap);
  assert.equal(r.v5.dir, "LONG");
  assert.equal(r.v7.held, 3);
  assert.deepEqual(r.v7.kill, { side: "below", price: 1010.75 });
  assert.deepEqual(r.v7.zone, { lo: 1000, hi: 1040 });
  assert.equal(extractCheck({ currentPrice: 1 }).v7, null);
});

test("held runs need 2 checks inside zone+buffer with the same direction", () => {
  const ck = (t, price, dir) => ({ t, price, dir, zone: Z });
  const runs = findHeldRuns([ck(0, 1030, "LONG"), ck(180, 1035, "LONG"), ck(360, 1060, "LONG"), ck(540, 1030, "SHORT")]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].held, 2);
  assert.equal(findHeldRuns([ck(0, 1030, "LONG"), ck(180, 1030, "SHORT")]).length, 0);
  // v7 reports its own held count
  assert.equal(findHeldRuns([{ ...ck(0, 1030, "LONG"), held: 4 }]).length, 1);
});

test("departure = first close beyond zone+buffer in the call direction; midline close first = none", () => {
  const run = { dir: "LONG", zone: Z, first: { t: T0 }, checks: [{ t: T0 }, { t: T0 + 60 }] };
  const bs = [bar(T0, 1030, 1035, 1029, 1034), bar(T0 + 60, 1034, 1048, 1033, 1047), bar(T0 + 120, 1047, 1050, 1046, 1049)];
  assert.deepEqual(findDeparture({ run, bars: bs, barSec: 60 }), { time: T0 + 120, price: 1047 });
  const fail = [bar(T0, 1030, 1031, 1015, 1016), ...bs.slice(1)];
  assert.equal(findDeparture({ run, bars: fail, barSec: 60 }), null);
});

test("retest prices: edge, +2 ticks, +2 pts, POC only inside zone+buffer on the trade side", () => {
  assert.deepEqual(retestPrices({ dir: "LONG", zone: Z, poc: 1043.1 }), { EDGE: 1040, E2T: 1040.5, E2P: 1042, POC: 1043 });
  assert.equal(retestPrices({ dir: "LONG", zone: Z, poc: 1050 }).POC, null); // beyond buffer
  assert.equal(retestPrices({ dir: "LONG", zone: Z, poc: 1015 }).POC, null); // wrong side of midline
  assert.deepEqual(retestPrices({ dir: "SHORT", zone: Z, poc: null }), { EDGE: 1000, E2T: 999.5, E2P: 998, POC: null });
  assert.equal(volumePoc([bar(0, 10, 12, 10, 11, 900), bar(60, 11, 20, 11, 19, 10)]), 11.5); // 1-pt buckets, volume spread over the range
});

const tens = (start, closes) => closes.map((c, i) => bar(start + i * 600, c, c, c, c));

test("fill only when a closed 1m bar at/after arm trades through the limit", () => {
  const arm = T0 + 600;
  const m1 = [bar(T0 + 540, 1045, 1046, 1039, 1044), bar(arm, 1048, 1049, 1044, 1045), bar(arm + 60, 1045, 1045, 1040.25, 1041)];
  const w = waitForFill({ dir: "LONG", limit: 1040.5, armSec: arm, expirySec: arm + 3600, bars1m: m1, bars10m: [], mid: 1020, kill: 1010, p1: 1100 });
  assert.equal(w.filled, true);
  assert.equal(w.time, arm + 120); // the pre-arm bar that touched 1039 is ignored (no lookahead)
});

test("cancels: 10m midline close, kill broken, target first, expiry", () => {
  const arm = T0;
  const quiet = Array.from({ length: 30 }, (_, i) => bar(arm + i * 60, 1050, 1051, 1049, 1050));
  const base = { dir: "LONG", limit: 1040.5, armSec: arm, expirySec: arm + 7200, bars1m: quiet, mid: 1020, kill: 1010, p1: 1100 };
  assert.equal(waitForFill({ ...base, bars10m: tens(arm, [1050, 1019]) }).reason, "MIDLINE_10M_CLOSE");
  assert.equal(waitForFill({ ...base, kill: 1030, mid: 1020, bars10m: tens(arm, [1029]) }).reason, "KILL_BROKEN");
  const up = [bar(arm, 1050, 1101, 1049, 1100), bar(arm + 60, 1100, 1100, 1030, 1035)];
  assert.equal(waitForFill({ ...base, bars1m: up, bars10m: [] }).reason, "TARGET_FIRST");
  assert.equal(waitForFill({ ...base, bars10m: [], expirySec: arm + 600 }).reason, "EXPIRED");
});

test("volume gate: RISING cancels, UNKNOWN does not fill, FADING fills", () => {
  const arm = T0;
  const m1 = [bar(arm, 1045, 1046, 1044, 1045), bar(arm + 300, 1045, 1045, 1040, 1041)];
  const base = { dir: "LONG", limit: 1040.5, armSec: arm, expirySec: arm + 3600, bars1m: m1, bars10m: [], mid: 1020, kill: 1010, p1: 1100 };
  assert.equal(waitForFill({ ...base, volCheck: () => "FADING" }).filled, true);
  assert.equal(waitForFill({ ...base, volCheck: () => "UNKNOWN" }).reason, "VOLUME_UNKNOWN");
  assert.equal(waitForFill({ ...base, volCheck: () => "RISING" }).reason, "VOLUME_RISING");
});

test("time-of-day relative volume uses prior sessions only", () => {
  const day = 86400;
  const slot = T0; // same UTC slot each day
  const b5 = [bar(slot - 2 * day, 1, 1, 1, 1, 100), bar(slot - day, 1, 1, 1, 1, 300), bar(slot, 1, 1, 1, 1, 400)];
  const rv = buildTodBaseline(b5, 10);
  assert.deepEqual(rv(b5[2]), { rv: 2, n: 2 }); // 400 / avg(100, 300); today's own bar is not in the baseline
  assert.equal(rv(b5[0]).n, 0);
  assert.ok(sessionKey(Date.parse("2026-12-06T23:10:00Z") / 1000) > sessionKey(Date.parse("2026-12-04T20:00:00Z") / 1000));
});

test("pullback volume FADING vs RISING (70%, no pullback bar above the leg average)", () => {
  const day = 86400;
  const mk = (vols, highs) => vols.map((v, i) => bar(T0 + i * 300, 0, highs[i], highs[i] - 5, highs[i] - 1, v));
  const prior = [];
  for (let d = 1; d <= 3; d += 1) for (let i = 0; i < 4; i += 1) prior.push(bar(T0 - d * day + i * 300, 0, 0, 0, 0, 100));
  const fade = mk([200, 200, 100, 100], [1050, 1060, 1055, 1050]);
  const rvF = buildTodBaseline([...prior, ...fade]);
  assert.equal(pullbackVolume({ bars5m: fade, relVol: rvF, legStartSec: T0, atSec: T0 + 1200, dir: "LONG", frac: 0.7 }).state, "FADING");
  const rise = mk([200, 200, 100, 250], [1050, 1060, 1055, 1050]);
  const rvR = buildTodBaseline([...prior, ...rise]);
  assert.equal(pullbackVolume({ bars5m: rise, relVol: rvR, legStartSec: T0, atSec: T0 + 1200, dir: "LONG", frac: 0.7 }).state, "RISING");
  // too few prior sessions -> UNKNOWN
  const rvU = buildTodBaseline(fade);
  assert.equal(pullbackVolume({ bars5m: fade, relVol: rvU, legStartSec: T0, atSec: T0 + 1200, dir: "LONG" }).state, "UNKNOWN");
});

test("management: stop first in a shared bar; P1 then breakeven/lock; P2", () => {
  const e = 1040;
  const stopFirst = manageTrade({ dir: "LONG", entry: e, stop: 1017, p1: 1080, p2: 1100, bars: [bar(0, 1040, 1085, 1016, 1050)] });
  assert.equal(stopFirst.exits[0].reason, "STOP");
  assert.equal(stopFirst.points, -69);
  const win = manageTrade({ dir: "LONG", entry: e, stop: 1017, p1: 1080, p2: 1100, bars: [bar(0, 1040, 1081, 1039, 1080), bar(60, 1080, 1101, 1079, 1100)] });
  assert.deepEqual(win.exits.map((x) => x.reason), ["P1", "P2"]);
  assert.equal(win.points, 40 + 60 * 2);
  const be = manageTrade({ dir: "LONG", entry: e, stop: 1017, p1: 1080, p2: 1100, bars: [bar(0, 1040, 1081, 1039, 1080), bar(60, 1080, 1080, 1055, 1056)] });
  assert.equal(be.exits[1].reason, "LOCK"); // 50% of +41 best = 1060.5 lock
  assert.equal(be.exits[1].price, 1060.5);
  const s = sizeResults({ dir: "LONG", entry: e, stop: 1017, p1: 1080, p2: 1100, bars: [bar(0, 1040, 1081, 1039, 1080), bar(60, 1080, 1101, 1079, 1100)] });
  assert.equal(s.usd3, (40 + 120) * 5);
  assert.equal(s.usd2, (40 + 60) * 5);
  // short mirror
  const sh = manageTrade({ dir: "SHORT", entry: 1000, stop: 1023, p1: 960, p2: 940, bars: [bar(0, 1000, 1001, 959, 960)] });
  assert.equal(sh.exits[0].reason, "P1");
});

test("day session = 06:30-13:00 AZ", () => {
  const d = Date.parse("2026-12-04T00:00:00Z") / 1000;
  assert.equal(isDaySession(d + 13 * 3600 + 30 * 60), true); // 06:30 AZ
  assert.equal(isDaySession(d + 20 * 3600), false); // 13:00 AZ
  assert.equal(isDaySession(d + 9 * 3600), false); // 02:00 AZ
});
