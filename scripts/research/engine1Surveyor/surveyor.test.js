// Engine 1 Surveyor v1 unit tests. SYNTHETIC FIXTURES ONLY (no licensed bars).
// Run: node --test scripts/research/engine1Surveyor/surveyor.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SURVEYOR_CONFIG as C, closedBarsAsOf, buildProfile, findTimeNodes, findRejectionZones, applySpacing,
  scopeFor, matchRegistry, surveyAsOf, walkForward, toShadowRecord, ownerNote, tagBasis, onBasis, recurrence, lookLeft,
} from "./surveyor.core.js";

const H = 3600;
const T0 = 1700000000 - (1700000000 % 86400);
const bar = (i, o, h, l, c, v = 1000) => ({ time: T0 + i * H, open: o, high: h, low: l, close: c, volume: v });

// Price rotates around `mid` for n bars (bodies cross mid), small ranges.
function rotate(start, n, mid, amp = 6, v = 1000) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const up = k % 2 === 0;
    const o = up ? mid - amp / 2 : mid + amp / 2;
    const c = up ? mid + amp / 2 : mid - amp / 2;
    out.push(bar(start + k, o, Math.max(o, c) + 2, Math.min(o, c) - 2, c, v));
  }
  return out;
}
// Fast trend from a to b over n bars, low volume.
function trend(start, n, a, b, v = 100) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const o = a + ((b - a) * k) / n, c = a + ((b - a) * (k + 1)) / n;
    out.push(bar(start + k, o, Math.max(o, c) + 1, Math.min(o, c) - 1, c, v));
  }
  return out;
}

test("TIME node: midline at the rotation price, edges where the profile drops off", () => {
  const B = [...trend(0, 10, 950, 1000), ...rotate(10, 60, 1000), ...trend(70, 10, 1000, 1060)];
  const nodes = findTimeNodes(buildProfile(B));
  const n = nodes.find((x) => Math.abs(x.mid - 1000) <= 5);
  assert.ok(n, JSON.stringify(nodes));
  assert.equal(n.type, "TIME");
  assert.ok(n.low >= 985 && n.low < 1000 && n.high > 1000 && n.high <= 1015, `${n.low}-${n.high}`);
  assert.ok(n.evidence.mostBodyCrossed >= 997 && n.evidence.mostBodyCrossed <= 1003);
});

test("Spacing: two nodes 160 apart through sparse volume = AIR POCKET; heavy gap volume = MISSING_ZONE", () => {
  const sparse = [...rotate(0, 60, 1000), ...trend(60, 4, 1000, 1160), ...rotate(64, 60, 1160)];
  const P1 = buildProfile(sparse);
  const r1 = applySpacing(findTimeNodes(P1), P1);
  assert.equal(r1.zones.length, 2);
  assert.equal(r1.gaps[0].label, "AIR_POCKET");
  assert.ok(r1.zones[0].airPocketBelow && r1.zones[1].airPocketAbove);
  // Same nodes but heavy two-way trade fills the gap (wide bars, big volume).
  const wide = Array.from({ length: 40 }, (_, k) => bar(64 + k, k % 2 ? 1150 : 1010, 1150, 1010, k % 2 ? 1010 : 1150, 8000));
  const heavy = [...rotate(0, 60, 1000), ...wide, ...rotate(104, 60, 1160)];
  const P2 = buildProfile(heavy);
  const r2 = applySpacing(findTimeNodes(P2), P2);
  const g = r2.gaps.find((x) => x.spacing > 85);
  assert.ok(g, JSON.stringify(r2.gaps));
  assert.equal(g.label, "MISSING_ZONE");
});

test("Spacing: midlines < 40 apart merge (keep the stronger); 40-60 flagged TIGHT", () => {
  const z = (mid, s, type = "TIME") => ({ type, low: mid - 10, high: mid + 10, mid, strength: s, evidence: { wickCount: 3 } });
  const P = buildProfile(rotate(0, 20, 1000));
  const r = applySpacing([z(1000, 0.9), z(1025, 0.5), z(1080, 0.6)], P);
  assert.deepEqual(r.zones.map((x) => x.mid), [1080, 1000]);
  assert.equal(r.zones[1].merged[0].mid, 1025);
  const r2 = applySpacing([z(1000, 0.9), z(1050, 0.5)], P);
  assert.equal(r2.gaps[0].label, "TIGHT_NEEDS_HEAVY_ACTION");
  assert.equal(r2.gaps[0].heavyAction, null);
});

// Three big lower wicks to ~500 on two days, bodies above ~520, then a fast move up.
function rejectionFixture(withMove = true) {
  const B = [...rotate(0, 20, 540, 4)];
  B.push(bar(20, 540, 542, 501, 522), bar(21, 522, 530, 503, 524));
  B.push(...rotate(22, 20, 530, 4));
  B.push(bar(42, 530, 532, 499, 520));
  B.push(...(withMove ? trend(43, 6, 520, 620) : rotate(43, 8, 525, 4)));
  return B;
}

test("REJECTION: >= 3 big wicks on >= 2 days + fast move away; edges wick cluster to body cluster", () => {
  const Z = findRejectionZones(rejectionFixture(true));
  const z = Z.find((x) => x.side === "LOWER");
  assert.ok(z, JSON.stringify(Z));
  assert.equal(z.type, "REJECTION");
  assert.equal(z.low, 501);   // median of wick lows 501, 503, 499
  assert.equal(z.high, 522);  // median of body bottoms 522, 524, 520
  assert.ok(z.mid >= z.low && z.mid <= z.high);
  assert.equal(z.evidence.wickCount, 3);
  assert.ok(z.evidence.fastMoveAwayPts >= 50);
  assert.equal(findRejectionZones(rejectionFixture(false)).filter((x) => x.side === "LOWER").length, 0);
});

test("No lookahead: only bars fully closed by T; future bars never change the result", () => {
  const B = [...rotate(0, 60, 1000), ...trend(60, 4, 1000, 1160), ...rotate(64, 60, 1160)];
  const T = T0 + 64 * H; // bars 0..63 closed
  assert.equal(closedBarsAsOf(B, T, H).length, 64);
  assert.equal(closedBarsAsOf(B, T - 1, H).length, 63);
  const a = surveyAsOf({ bars: B.slice(0, 64), asOfSec: T });
  const b = surveyAsOf({ bars: B, asOfSec: T });
  assert.deepEqual(a, b);
  assert.ok(!b.proposals.some((p) => Math.abs(p.mid - 1160) < 20), "1160 node is in the future");
});

test("Registry match: MATCH (mid <= 10, overlap >= 50%), BORDERLINE (10-20), none", () => {
  const reg = { zones: [
    { stableId: "E1Z-9001", kind: "NEG", status: "ACTIVE", low: 990, high: 1020, mid: 1005 },
    { stableId: "E1Z-9002", kind: "NEG", status: "ACTIVE", low: 1100, high: 1140, mid: 1120 },
    { stableId: "E1Z-9003", kind: "PARENT", status: "ACTIVE", low: 900, high: 1200, mid: 1050 },
  ] };
  assert.equal(matchRegistry({ low: 992, high: 1012, mid: 1002 }, reg).quality, "MATCH");
  const b = matchRegistry({ low: 1095, high: 1120, mid: 1107 }, reg);
  assert.equal(b.quality, "BORDERLINE");
  assert.equal(b.midOffset, -13);
  assert.equal(matchRegistry({ low: 1300, high: 1320, mid: 1310 }, reg), null);
});

test("Scope: +-150 window, extended 150 past the last zone near the edge", () => {
  const s = scopeFor(1000, [{ low: 1120, high: 1140, mid: 1130 }, { low: 990, high: 1010, mid: 1000 }]);
  assert.equal(s.low, 850);
  assert.equal(s.high, 1280);
  assert.equal(s.notes.length, 1);
});

test("walkForward keeps proposalId and firstProposedAt; shadow record shape", () => {
  const B = [...trend(0, 10, 950, 1000), ...rotate(10, 80, 1000)];
  const reg = { zones: [{ stableId: "E1Z-9001", kind: "NEG", status: "ACTIVE", low: 990, high: 1010, mid: 1000 }] };
  const r = walkForward({ bars: B, fromSec: T0, toSec: T0 + 90 * H, registry: reg });
  const p = r.proposals.find((x) => x.type === "TIME");
  assert.ok(p.proposalId.startsWith("E1S-T-"));
  assert.ok(Date.parse(p.firstProposedAt) < (T0 + 90 * H) * 1000);
  const rec = toShadowRecord(p);
  assert.deepEqual(Object.keys(rec), ["proposalId", "type", "low", "high", "mid", "evidence", "airPocketAbove", "airPocketBelow", "matchedStableId", "recurrenceMonths", "firstProposedAt"]);
  assert.equal(rec.matchedStableId, "E1Z-9001");
  const note = ownerNote(r).join("\n");
  assert.match(note, /FOUND E1Z-9001/);
  assert.doesNotMatch(note, /\b(buy|sell|long|short)\b/i);
});

test("Price basis: other contracts never mixed unadjusted; known offset is applied", () => {
  const B = [bar(0, 10, 11, 9, 10), bar(1, 20, 21, 19, 20), bar(2, 30, 31, 29, 30)];
  const seg = [
    { basis: "OLD", fromSec: 0, toSec: T0 + 1 * H, offsetToCurrent: null },
    { basis: "MID", fromSec: T0 + 1 * H, toSec: T0 + 2 * H, offsetToCurrent: 5 },
    { basis: "NEW", fromSec: T0 + 2 * H, toSec: Infinity, offsetToCurrent: 0 },
  ];
  const t = onBasis(tagBasis(B, seg), "NEW");
  assert.deepEqual(t.map((b) => b.close), [25, 30]);
  assert.equal(t[0].adjustedFrom, "MID");
});

test("Look left: recurrence counts separate episodes/months, OHLC only; unadjusted contracts reported, not scored", () => {
  const D = 86400;
  const mk = (day, n, mid, basis) => rotate(0, n, mid).map((b, k) => ({ ...b, time: T0 + day * D + k * 4 * H, volume: 0, basis }));
  const L = [...mk(0, 6, 1000, "OLD"), ...mk(40, 6, 1000, "NEW"), ...mk(75, 6, 1003, "NEW"), ...mk(80, 6, 1200, "NEW")];
  const r = recurrence(L.filter((b) => b.basis === "NEW"), 1000);
  assert.equal(r.episodes, 2);
  assert.equal(r.months, 2);
  const ll = lookLeft(L.map((b) => ({ ...b, offsetToCurrent: b.basis === "NEW" ? 0 : null })), 1000, "NEW", T0 + 200 * D);
  assert.equal(ll.scored.episodes, 2);
  assert.equal(ll.unadjusted[0].basis, "OLD");
  assert.equal(ll.unadjusted[0].flag, "UNADJUSTED_CONTRACT_NOT_SCORED");
  assert.equal(ll.unadjusted[0].episodes, 1);
});

test("Runner refuses an --out folder inside the repo", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const r = spawnSync(process.execPath, [path.join(here, "runSurveyor.mjs"), "--bars", "/nonexistent.json", "--from", "2026-01-01", "--out", here]);
  assert.equal(r.status, 2);
  assert.match(String(r.stderr), /outside the repository/);
});

test("Config keeps the owner thresholds", () => {
  assert.equal(C.mergeBelowPts, 40);
  assert.equal(C.heavyActionBelowPts, 60);
  assert.equal(C.normalMaxPts, 85);
  assert.equal(C.airPocketMaxRel, 0.3);
  assert.equal(C.windowPts, 150);
});
