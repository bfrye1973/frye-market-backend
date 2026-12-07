// Engine 28 Backtester — opposite-side evidence veto (#446). Synthetic fixtures only.
// Run: node --test scripts/research/engine28WaveVeto/waveVeto.test.js
import test from "node:test";
import assert from "node:assert/strict";
import {
  findCalls, sweepReclaim, e18Evidence, e4Evidence, lifted, evidenceForCall, decide, strategy1Plan,
  manageTrade, firstTo, waveEndEvents, scoreWaveEnd, isDaySession, parseNegZones, nextZone,
} from "./waveVeto.core.js";
import { extractWaveVetoCheck } from "./extract.js";

const Z = { lo: 1000, hi: 1040 }; // synthetic zone, midline 1020
const T0 = 1_000_000_200; // multiple of 600 -> 10m bar boundary
const bar = (i, o, h, l, c, tf = 600) => ({ time: T0 + i * tf, open: o, high: h, low: l, close: c, volume: 100 });

test("findCalls: call is the 2nd check of a run inside zone+buffer, one per run", () => {
  const chk = (k, dir, price) => ({ t: T0 + k * 180, price, dir, zone: Z });
  const calls = findCalls([chk(0, "SHORT", 1030), chk(1, "SHORT", 1029), chk(2, "SHORT", 1028), chk(3, "LONG", 1010), chk(4, "NEUTRAL", 1010)]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].dir, "SHORT");
  assert.equal(calls[0].at.price, 1029);
});

test("findCalls: engine-reported held >= 2 makes the first check the call; outside buffer is ignored", () => {
  const calls = findCalls([{ t: T0, price: 1035, dir: "LONG", held: 2, zone: Z }, { t: T0 + 180, price: 900, dir: "LONG", zone: Z }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].at.t, T0);
});

test("sweepReclaim: SHORT call, bottom swept and 10m close back inside = YES with the swept low", () => {
  const b = [bar(0, 1010, 1012, 1005, 1008), bar(1, 1008, 1009, 1004, 1006), bar(2, 1006, 1007, 1003, 1005), bar(3, 1005, 1006, 1001, 1004), bar(4, 1004, 1005, 996.5, 1003), bar(5, 1003, 1012, 1002, 1011)];
  const r = sweepReclaim({ bars10m: b, zone: Z, dir: "SHORT", atSec: T0 + 6 * 600 });
  assert.equal(r.state, "YES");
  assert.equal(r.extreme, 996.5);
});

test("sweepReclaim: no lookahead (a bar closing after the call is not used) and latest close beyond = NO", () => {
  const base = [0, 1, 2, 3, 4].map((i) => bar(i, 1010, 1012, 1005, 1008));
  const future = bar(5, 1008, 1009, 990, 1005); // closes at T0+3600
  assert.equal(sweepReclaim({ bars10m: [...base, future], zone: Z, dir: "SHORT", atSec: T0 + 3000 }).state, "UNKNOWN");
  const still = [...base, bar(5, 1008, 1009, 990, 995)];
  assert.equal(sweepReclaim({ bars10m: still, zone: Z, dir: "SHORT", atSec: T0 + 3600 }).state, "NO");
});

test("sweepReclaim mirror: LONG call, top swept and reclaimed", () => {
  const b = [0, 1, 2, 3].map((i) => bar(i, 1030, 1035, 1028, 1032));
  b.push(bar(4, 1032, 1046, 1031, 1038), bar(5, 1038, 1039, 1030, 1033));
  const r = sweepReclaim({ bars10m: b, zone: Z, dir: "LONG", atSec: T0 + 3600 });
  assert.equal(r.state, "YES");
  assert.equal(r.extreme, 1046);
});

test("e18Evidence: DEFENDED by buyers at the bottom blocks a SHORT; unread or other zone = UNKNOWN", () => {
  const check = { t: T0, e18: { read: true, zone: "NEG_1000.00_1040.00", bottom: { state: "DEFENDED", defender: "BUYERS" }, top: { state: "UNDEFENDED", defender: "SELLERS" } } };
  assert.equal(e18Evidence({ check, zone: Z, dir: "SHORT" }).state, "YES");
  assert.equal(e18Evidence({ check, zone: Z, dir: "LONG" }).state, "NO");
  assert.equal(e18Evidence({ check: { t: T0, e18: { read: false } }, zone: Z, dir: "SHORT" }).state, "UNKNOWN");
  assert.equal(e18Evidence({ check: { ...check, e18: { ...check.e18, zone: "NEG_2000.00_2040.00" } }, zone: Z, dir: "SHORT" }).state, "UNKNOWN");
});

test("e4Evidence: buyer absorption >= 2x in the last hour; 1.5x or old or future = NO; no read = UNKNOWN", () => {
  const at = T0 + 3600;
  const mk = (t, atMs, rv, side = "BUYERS") => ({ t, e4: { read: true, absorption: { side, atMs, relVol: rv } } });
  assert.equal(e4Evidence({ checks: [mk(at - 60, (at - 300) * 1000, 4.2)], dir: "SHORT", atSec: at }).state, "YES");
  assert.equal(e4Evidence({ checks: [mk(at - 60, (at - 300) * 1000, 1.5)], dir: "SHORT", atSec: at }).state, "NO");
  assert.equal(e4Evidence({ checks: [mk(at - 60, (at - 5000) * 1000, 4)], dir: "SHORT", atSec: at }).state, "NO");
  assert.equal(e4Evidence({ checks: [mk(at + 60, (at + 30) * 1000, 4)], dir: "SHORT", atSec: at }).state, "UNKNOWN");
  assert.equal(e4Evidence({ checks: [mk(at - 60, (at - 300) * 1000, 4, "SELLERS")], dir: "SHORT", atSec: at }).state, "NO");
  assert.equal(e4Evidence({ checks: [{ t: at - 60, e4: { read: false } }], dir: "SHORT", atSec: at }).state, "UNKNOWN");
});

test("lift: a 10m close beyond the swept extreme after the evidence cancels it", () => {
  const b = [0, 1, 2, 3].map((i) => bar(i, 1010, 1012, 1005, 1008));
  // bar 4 sweeps to 996 and closes back inside (extreme fixed at 996); bar 5 closes 994 = below the swept low.
  b.push(bar(4, 1008, 1009, 996, 1003), bar(5, 1003, 1004, 993, 994), bar(6, 994, 999, 993, 998));
  assert.equal(lifted({ bars10m: b, dir: "SHORT", extreme: 996, sinceSec: T0 + 3000, atSec: T0 + 4200 }), true);
  const call = { dir: "SHORT", zone: Z, at: { t: T0 + 4200, price: 1006, e18: { read: true, zone: "NEG_1000.00_1040.00", bottom: { state: "DEFENDED", defender: "BUYERS" } } } };
  const ev = evidenceForCall({ call, checksAll: [], bars10m: b });
  assert.equal(ev.c.state, "NO"); // failed sweep; the new break below is not reclaimed
  // A failed sweep that is then reclaimed again by a later bar starts a NEW episode (YES with the new low).
  const again = [...b, bar(7, 998, 1006, 997, 1004)];
  const r2 = sweepReclaim({ bars10m: again, zone: Z, dir: "SHORT", atSec: T0 + 4800 });
  assert.equal(r2.state, "YES");
  assert.equal(r2.extreme, 993);
  // Engine 18 still says DEFENDED, but a 10m close below the edge in the last hour lifts it too.
  assert.equal(ev.a.state, "NO");
  assert.equal(ev.a.reason, "LIFTED_10M_CLOSE_BEYOND");
  // Without the failed close, Engine 18 DEFENDED stands.
  const ok = [0, 1, 2, 3, 4, 5].map((i) => bar(i, 1010, 1012, 1005, 1008));
  assert.equal(evidenceForCall({ call: { ...call, at: { ...call.at, t: T0 + 3600 } }, checksAll: [], bars10m: ok }).a.state, "YES");
});

test("decide: P1 needs 2, P2 any 1, P3 tags only; UNKNOWN marks couldChange", () => {
  const ev = (a, b, c) => ({ a: { state: a }, b: { state: b }, c: { state: c } });
  assert.equal(decide(ev("YES", "NO", "NO"), "P1").action, "PASS");
  assert.equal(decide(ev("YES", "YES", "NO"), "P1").action, "BLOCK");
  assert.equal(decide(ev("YES", "NO", "NO"), "P2").action, "BLOCK");
  assert.equal(decide(ev("YES", "NO", "NO"), "P3").action, "TAG_B");
  assert.equal(decide(ev("YES", "YES", "YES"), "P0").action, "PASS");
  assert.equal(decide(ev("YES", "UNKNOWN", "NO"), "P1").couldChange, true);
  assert.equal(decide(ev("NO", "NO", "NO"), "P2").couldChange, false);
});

test("strategy1Plan: 0.25% stop rounded outward, P1 next edge, 80% on wide gaps, P2 target midline", () => {
  const p = strategy1Plan({ dir: "SHORT", entry: 1010, zone: Z, target: { lo: 940, hi: 960 } });
  assert.equal(p.stop, 1042.75); // 1040 + 2.6 -> ceil to tick
  assert.equal(p.p1, 960);
  assert.equal(p.p2, 950);
  assert.equal(p.wide, false);
  const w = strategy1Plan({ dir: "LONG", entry: 1030, zone: Z, target: { lo: 1150, hi: 1170 } });
  assert.equal(w.wide, true);
  assert.equal(w.p1, 1126); // 1030 + 0.8 * 120 = 1126, rounded toward entry
  assert.equal(w.stop, 997.5);
});

test("manageTrade: P1 then breakeven/50% lock; stop first when both in one bar", () => {
  const b = (h, l, c, i) => ({ time: T0 + i * 60, open: c, high: h, low: l, close: c });
  const r = manageTrade({ dir: "SHORT", entry: 1010, stop: 1043, p1: 960, p2: 950, bars: [b(1012, 990, 995, 0), b(996, 958, 970, 1), b(990, 970, 985, 2)] });
  assert.deepEqual(r.exits.map((e) => e.reason), ["P1", "LOCK"]);
  assert.equal(r.points, 50 + 2 * (1010 - 984)); // best 52 -> lock 1010-26 = 984
  const s = manageTrade({ dir: "SHORT", entry: 1010, stop: 1043, p1: 960, p2: 950, bars: [b(1050, 955, 1000, 0)] });
  assert.equal(s.first, "STOP");
  assert.equal(s.points, -99);
});

test("firstTo: +20/-20 first, same bar counts as loss", () => {
  const b = (h, l, i) => ({ time: T0 + i * 60, high: h, low: l, close: l });
  assert.equal(firstTo({ dir: "LONG", entry: 1000, bars: [b(1010, 995, 0), b(1021, 1000, 1)] }).result, "WIN");
  assert.equal(firstTo({ dir: "LONG", entry: 1000, bars: [b(1025, 975, 0)] }).result, "LOSS");
  assert.equal(firstTo({ dir: "SHORT", entry: 1000, bars: [b(1005, 995, 0)] }).result, "OPEN");
});

test("wave-end side table: one event per card; cancelled cards skipped; 1.618 kill from A and B", () => {
  const card = { corrective: true, wave: "C", next: "UP", expState: "ACTIVE", levels: [{ ratio: 1, touched: true }, { ratio: 1.272, touched: false }], kill: { price: 980 }, bPrice: 1100, aLen: 100 };
  const ev = waveEndEvents([{ t: T0, price: 1000, e22: card }, { t: T0 + 60, price: 999, e22: card }, { t: T0 + 120, price: 990, e22: { ...card, bPrice: 1101, expState: "CANCELLED" } }]);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].kill1618, 938.25);
  const bars10m = [bar(0, 1000, 1004, 985, 1002), bar(1, 1002, 1016, 1001, 1015)];
  const bars1m = [...Array(20)].map((_, i) => ({ time: T0 + i * 60, high: i < 12 ? 1004 : 1016, low: 985, close: 1000 }));
  assert.equal(scoreWaveEnd({ ev: ev[0], kill: 980, bars: bars1m, bars10m }).result, "RIGHT");
  const killed = [bar(0, 1000, 1001, 970, 975)];
  assert.equal(scoreWaveEnd({ ev: ev[0], kill: 980, bars: bars1m.map((b) => ({ ...b, high: 1001 })), bars10m: killed }).result, "KILLED");
});

test("extract: compact record keeps v7 call, Engine 18 edges, Engine 4 absorption, Engine 22 card", () => {
  const snap = {
    snapshotTime: "2026-01-01T00:00:00Z",
    currentPrice: 1005,
    strategies: {
      "intraday_scalp@10m": {
        confluence: {
          context: {
            reaction: {
              engine3V7: {
                direction: "SHORT", heldCycles: 2, grade: "A",
                engine18: { liquidity: { read: true, data: { zoneId: "NEG_1000.00_1040.00", levels: [{ level: "BOTTOM", price: 1000, state: "DEFENDED", defender: "BUYERS" }] } } },
                engine22: { submicroCard: { read: true, wave: "C", direction: "DOWN", corrective: true, levels: [{ ratio: 1, price: 1001, touched: true }], invalidation: { price: 995 }, expectedNext: { direction: "UP" }, expectation: { state: "ACTIVE" }, legs: { a: { length: 50 }, b: { price: 1060 } } } },
              },
              engine3V7LiveGate: { zone: { low: 1000, high: 1040 } },
            },
            volume: { engine4V8: { read: "ABSORPTION_BUYERS", named: { absorption: { side: "BUYERS", atBarCloseMs: 5000, text: "ABSORPTION (3.1x normal)" } }, lastReads: [] } },
          },
        },
      },
    },
  };
  const r = extractWaveVetoCheck(snap);
  assert.equal(r.v7.dir, "SHORT");
  assert.deepEqual(r.v7.zone, { lo: 1000, hi: 1040 });
  assert.equal(r.e18.bottom.state, "DEFENDED");
  assert.equal(r.e4.absorption.relVol, 3.1);
  assert.equal(r.e22.next, "UP");
  assert.equal(extractWaveVetoCheck({}).e18.read, false);
});

test("helpers: day session, owner zone parse, next zone", () => {
  assert.equal(isDaySession(Date.parse("2026-12-04T14:00:00Z") / 1000), true);
  assert.equal(isDaySession(Date.parse("2026-12-07T01:00:00Z") / 1000), false);
  const zones = parseNegZones("NEG 1000 - 1040\nNEG 940-960\nNEG 1000-1040\nPOS 1-2");
  assert.equal(zones.length, 2);
  assert.deepEqual(nextZone(zones, Z, "SHORT"), { lo: 940, hi: 960, mid: 950 });
  assert.equal(nextZone(zones, Z, "LONG"), null);
});
