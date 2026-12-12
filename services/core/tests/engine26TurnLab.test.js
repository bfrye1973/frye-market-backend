// Engine 26 Turn Lab (research only). Synthetic bars and zones only.
import test from "node:test";
import assert from "node:assert/strict";

import { findVisits, scoreVisit, summarize, masterAt, bandFor, isRegularSession, azClock } from "../logic/engine26/turnLab/index.js";
import { basisAt, basisShift, renderReport } from "../scripts/engine26TurnLab.mjs";

const T0 = Date.UTC(2026, 10, 2, 14, 0); // Mon Nov 2 2026 07:00 AZ
const M10 = 10 * 60 * 1000;
// bar k starts at T0 + k*10m; time in seconds like the feed
const bar = (k, o, h, l, c) => ({ time: (T0 + k * M10) / 1000, open: o, high: h, low: l, close: c });
const flat = (k, p) => bar(k, p, p + 1, p - 1, p);
const ZONE = { lo: 100, hi: 120 }; // width 20 -> buffer max(3, 2) = 3
const timeline = (zones = [ZONE], fromMs = T0 - 86400000) => [{ fromMs, label: "test", negotiatedZones: zones }];

test("visit from above: wick into the approach buffer starts it, run ends on first non-touch bar", () => {
  const bars = [flat(0, 140), flat(1, 135), bar(2, 130, 131, 122.5, 125), bar(3, 125, 126, 110, 112), flat(4, 130), flat(5, 140)];
  const { visits } = findVisits({ bars, zoneTimeline: timeline() });
  assert.equal(visits.length, 1);
  const v = visits[0];
  assert.equal(v.approach, "FROM_ABOVE");
  assert.equal(v.startIndex, 2);
  assert.equal(v.barsInVisit, 2);
  assert.equal(v.bufferPts, 3);
  assert.equal(v.arrivalCloseMs, T0 + 3 * M10);
});

test("buffer is on the approach side only; from below uses the bottom buffer", () => {
  // From below: closes under 97 (lo - 3). A wick to 97.5 touches the bottom buffer.
  const bars = [flat(0, 80), flat(1, 85), bar(2, 90, 97.5, 89, 92)];
  const { visits } = findVisits({ bars, zoneTimeline: timeline() });
  assert.equal(visits.length, 1);
  assert.equal(visits[0].approach, "FROM_BELOW");
  // From above, a wick to 97.5 is under the zone: below the far edge, no buffer there; it touched the zone body though.
  const above = [flat(0, 140), bar(1, 140, 141, 122.9, 124)];
  assert.equal(findVisits({ bars: above, zoneTimeline: timeline() }).visits.length, 1); // 122.9 <= 123 buffer top
  const miss = [flat(0, 140), bar(1, 140, 141, 123.5, 124)];
  assert.equal(findVisits({ bars: miss, zoneTimeline: timeline() }).visits.length, 0);
});

test("no earlier close outside the zone = approach UNKNOWN (no buffer)", () => {
  const bars = [bar(0, 110, 112, 108, 111)];
  const { visits } = findVisits({ bars, zoneTimeline: timeline() });
  assert.equal(visits.length, 1);
  assert.equal(visits[0].approach, "UNKNOWN");
  assert.equal(scoreVisit(visits[0], []).outcome, "UNSCORED");
});

test("point in time: a touch before the zone was in the file is skipped", () => {
  const bars = [flat(0, 140), bar(1, 130, 131, 118, 125), flat(2, 140), flat(3, 140), bar(4, 130, 131, 118, 125)];
  const addedAt = T0 + 3 * M10; // zone added after bar 1 closed
  const { visits, skipped } = findVisits({ bars, zoneTimeline: [{ fromMs: T0 - 86400000, negotiatedZones: [] }, { fromMs: addedAt, label: "later", negotiatedZones: [ZONE] }] });
  assert.equal(visits.length, 1);
  assert.equal(visits[0].startIndex, 4);
  assert.equal(visits[0].zoneFile, "later");
  assert.equal(skipped.zoneNotInFileAtStart, 1);
});

test("start window limits where visits start; identical zone lines counted once", () => {
  const bars = [flat(0, 140), bar(1, 130, 131, 118, 125), flat(2, 140), bar(3, 130, 131, 118, 125)];
  const tl = timeline([ZONE, { ...ZONE }]);
  assert.equal(findVisits({ bars, zoneTimeline: tl }).visits.length, 2);
  const { visits, skipped } = findVisits({ bars, zoneTimeline: tl, startFromMs: T0 + 2 * M10 });
  assert.equal(visits.length, 1);
  assert.equal(skipped.outsideWindow, 1);
});

test("TURNED: approach-side wick reaches max(15, 0.5 x width) from the near edge", () => {
  const bars = [flat(0, 140), bar(1, 130, 131, 119, 121), bar(2, 121, 128, 118, 126), bar(3, 126, 135.25, 125, 134)];
  const { visits, bars: nb } = findVisits({ bars, zoneTimeline: timeline() });
  const s = scoreVisit(visits[0], nb, { horizonMinutes: 180 });
  assert.equal(s.turnPts, 15);
  assert.equal(s.outcome, "TURNED");
  assert.equal(s.minutesToEvent, 20);
  assert.equal(s.fadeMaxPts, 15.25);
  assert.equal(s.againstMaxPts, 2);
});

test("first bar uses its close, not its wick (the wick may come before the touch)", () => {
  const bars = [flat(0, 140), bar(1, 140, 150, 119, 121), flat(2, 121), flat(3, 121), flat(4, 121), flat(5, 121), flat(6, 121), flat(7, 121), flat(8, 121)];
  const { visits, bars: nb } = findVisits({ bars, zoneTimeline: timeline() });
  const s = scoreVisit(visits[0], nb, { horizonMinutes: 60 });
  assert.equal(s.outcome, "STALLED");
  assert.equal(s.fadeMaxPts, 2); // later bars' high 122 - 120
});

test("BROKE: a close 2+ pts beyond the far edge before any turn; wide zone uses 0.5 x width", () => {
  const wide = { lo: 100, hi: 140 }; // width 40 -> turn 20
  const bars = [flat(0, 80), bar(1, 85, 101, 84, 99), bar(2, 99, 115, 98, 114), bar(3, 114, 143, 113, 142)];
  const { visits, bars: nb } = findVisits({ bars, zoneTimeline: timeline([wide]) });
  const s = scoreVisit(visits[0], nb, { horizonMinutes: 180 });
  assert.equal(visits[0].approach, "FROM_BELOW");
  assert.equal(s.turnPts, 20);
  assert.equal(s.outcome, "BROKE");
  // close 141.5 is only 1.5 beyond: not a break
  const nb2 = [...nb.slice(0, 3), { ...nb[3], close: 141.5, low: 113 }];
  assert.equal(scoreVisit(visits[0], nb2, { horizonMinutes: 30 }).outcome, "INCOMPLETE");
});

test("same bar reaches the turn and closes through = BROKE, flagged", () => {
  const bars = [flat(0, 140), bar(1, 130, 131, 119, 121), bar(2, 121, 136, 96, 97)];
  const { visits, bars: nb } = findVisits({ bars, zoneTimeline: timeline() });
  const s = scoreVisit(visits[0], nb, { horizonMinutes: 60 });
  assert.equal(s.outcome, "BROKE");
  assert.equal(s.sameBarConflict, true);
});

test("horizon: events after the window do not count; data ending early = INCOMPLETE", () => {
  const bars = [flat(0, 140), bar(1, 130, 131, 119, 121)];
  for (let k = 2; k < 10; k++) bars.push(flat(k, 121));
  bars.push(bar(10, 121, 140, 120, 138)); // turn at 90 min after the first bar's close
  const { visits, bars: nb } = findVisits({ bars, zoneTimeline: timeline() });
  assert.equal(scoreVisit(visits[0], nb, { horizonMinutes: 60 }).outcome, "STALLED");
  assert.equal(scoreVisit(visits[0], nb, { horizonMinutes: 180 }).outcome, "TURNED"); // event inside the window counts
  assert.equal(scoreVisit(visits[0], nb.slice(0, 10), { horizonMinutes: 180 }).outcome, "INCOMPLETE"); // no event, bars end early
});

test("ES Master: owner cut-offs and no reading after the close", () => {
  assert.equal(bandFor(49.99), "RED");
  assert.equal(bandFor(50), "YELLOW");
  assert.equal(bandFor(61.99), "YELLOW");
  assert.equal(bandFor(62), "GREEN");
  assert.equal(bandFor(null), null);
  const close = T0 + M10;
  const rows = [{ time: close / 1000 - 600, master: 40 }, { time: close / 1000 + 600, master: 70 }];
  assert.deepEqual(masterAt(rows, close), { time: close / 1000 - 600, master: 40, band: "RED", exact: false });
  assert.equal(masterAt([{ time: close / 1000 + 600, master: 70 }], close), null);
  assert.equal(masterAt([{ time: close / 1000 - 3600, master: 55 }], close), null); // too old
  assert.equal(masterAt([{ time: close / 1000, master: 55 }], close).band, "YELLOW");
});

test("regular session 06:30-13:00 AZ on weekdays", () => {
  assert.equal(azClock(T0).hhmm, "07:00");
  assert.equal(isRegularSession(T0), true);
  assert.equal(isRegularSession(Date.UTC(2026, 10, 2, 13, 20)), false); // 06:20 AZ
  assert.equal(isRegularSession(Date.UTC(2026, 10, 2, 13, 30)), true); // 06:30 AZ
  assert.equal(isRegularSession(Date.UTC(2026, 10, 2, 20, 0)), false); // 13:00 AZ
  assert.equal(isRegularSession(Date.UTC(2026, 10, 1, 15, 0)), false); // Sunday
});

test("summarize: band x approach cells, INCOMPLETE excluded, small cells flagged", () => {
  const r = (band, approach, outcome, fade, day = 0) => ({ band, approach, startMs: T0 + day * 86400000, score: { outcome, fadeMaxPts: fade } });
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => r("YELLOW", "FROM_ABOVE", i < 6 ? "TURNED" : i < 8 ? "BROKE" : "STALLED", i, i % 3)),
    r("RED", "FROM_BELOW", "TURNED", 30),
    r("RED", "FROM_BELOW", "INCOMPLETE", 5),
    r(null, "FROM_BELOW", "TURNED", 5),
  ];
  const s = summarize(rows);
  const y = s.byBandApproach["YELLOW|FROM_ABOVE"];
  assert.deepEqual([y.visits, y.turned, y.broke, y.stalled, y.turnedPct, y.small, y.days], [10, 6, 2, 2, 60, false, 3]);
  assert.equal(y.medianFadePts, 4.5);
  assert.equal(s.byBandApproach["RED|FROM_BELOW"].visits, 1);
  assert.equal(s.byBandApproach["RED|FROM_BELOW"].small, true);
  assert.equal(s.baseline.visits, 11);
  assert.equal(s.byBandApproach["GREEN|FROM_ABOVE"].turnedPct, null);
});

test("contract basis: owner file before Sep 29 2026 is ESU6 prices (+67.50 to ESZ6); unknown offsets fail closed", () => {
  assert.equal(basisAt(Date.parse("2026-09-15T19:46:38Z")), "ESU6");
  assert.equal(basisAt(Date.parse("2026-09-29T18:25:04Z")), "ESZ6");
  assert.equal(basisAt(Date.parse("2026-05-20T00:00:00Z")), "UNKNOWN");
  assert.equal(basisShift("ESU6", "ESZ6"), 67.5);
  assert.equal(basisShift("ESZ6", "ESU6"), -67.5);
  assert.equal(basisShift("ESZ6", "ESZ6"), 0);
  assert.equal(basisShift("ESZ6", "ESH7"), null);
  assert.equal(basisShift("ESZ6", "ESH7", { "ESZ6>ESH7": 60 }), 60);
});

test("report renders tables and a visit list without bar prices", () => {
  const bars = [flat(0, 140), bar(1, 130, 131, 119, 121), bar(2, 121, 136, 118, 134)];
  const { visits, bars: nb } = findVisits({ bars, zoneTimeline: timeline() });
  const v = visits[0];
  const scores = Object.fromEntries([60, 180, 360].map((h) => [h, scoreVisit(v, nb, { horizonMinutes: h })]));
  const rows = [{ ...v, contract: "ESZ6", master: 55, band: "YELLOW", rth: true, scores }];
  const meta = { generated: "2026-12-12T00:00:00Z", from: "a", to: "b", masterFrom: "x", masterTo: "y", masterCount: 1, masterVersion: "t", contracts: [{ code: "ESZ6", bars: 3, shift: "ESZ6 +0" }], zoneCommits: 1, firstZoneCommit: "z", shallow: false, found: 1, unknown: 0, noMaster: 0, incomplete3h: 1, skipped: { zoneNotInFileAtStart: 0 } };
  const { markdown, all3 } = renderReport({ rows, meta });
  assert.match(markdown, /## Main table — 3 hours, all sessions/);
  assert.match(markdown, /1,2026-11-02 07:10,ESZ6,100,120,FROM_ABOVE,55.0,YELLOW,Y,2,/);
  assert.equal(all3.baseline.visits, 1);
  assert.equal(all3.baseline.turned, 1);
  assert.doesNotMatch(markdown, /\b131\b|\b136\b/); // no bar prices in the report
});
