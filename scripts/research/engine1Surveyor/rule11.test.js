// Owner rule 11 tests (midline from the left, width from the right, dead center). SYNTHETIC ONLY.
// Run: node --test scripts/research/engine1Surveyor/rule11.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { ENGINE1_RULES as R } from "./engine1Rules.js";
import {
  visitsTo, bodyCrossProfile, midlineFromLeft, recentTurns, widthFromRight, spaceCentered, roundCentered, uncertaintyFlag, applyRule11, volumePeakIn,
} from "./rule11.core.js";
import { surveyAsOf, SURVEYOR_CONFIG as C } from "./surveyor.core.js";

const H = 3600, D = 86400, T0 = 1700000000 - (1700000000 % D);
const bar = (t, o, h, l, c, v = 100) => ({ time: t, open: o, high: h, low: l, close: c, volume: v });
// A visit at `day`: n bars whose bodies swing across `mid` (+-amp).
const visit = (day, n, mid, amp = 4, wick = 0) => Array.from({ length: n }, (_, k) => {
  const o = k % 2 ? mid + amp : mid - amp, c = k % 2 ? mid - amp : mid + amp;
  return bar(T0 + day * D + k * H, o, Math.max(o, c) + 1 + wick, Math.min(o, c) - 1 - wick, c);
});
const Z = (mid, w, extra = {}) => ({ type: "TIME", mid, low: mid - w / 2, high: mid + w / 2, strength: 0.5, evidence: {}, ...extra });

test("Rule 11 numbers come from engine1Rules.js", () => {
  assert.equal(R.midlineDeadCenter, true);
  assert.equal(R.midlineSource, "bodyCrossAllVisits");
  assert.equal(R.widthSource, "recentTurns");
  assert.equal(R.maxShiftPts, 10);
  assert.equal(C.rule11, true);
});

test("Midline from the left: centre of body crossings over older visits from both sides; wicks ignored", () => {
  const older = [...visit(0, 8, 1010), ...visit(10, 8, 1010), ...visit(20, 8, 1010, 4, 30) /* long wicks */];
  const m = midlineFromLeft(1000, older, []);
  assert.equal(m.mid, 1010);
  assert.equal(m.visits, 3);
  assert.equal(m.source, "older visits");
  // Recent bars do not move it (look LEFT).
  assert.equal(midlineFromLeft(1000, older, visit(40, 50, 1018)).mid, 1010);
  // No older visit -> recent only.
  const r = midlineFromLeft(1000, [], visit(40, 8, 1004));
  assert.equal(r.mid, 1004);
  assert.match(r.source, /recent/);
});

test("Each visit counts once: one long sideways patch does not outweigh repeated visits", () => {
  const older = [...visit(0, 200, 1000), ...visit(20, 6, 1016), ...visit(30, 6, 1016), ...visit(40, 6, 1016)];
  const m = midlineFromLeft(1008, older, []);
  assert.ok(m.mid > 1009, String(m.mid)); // raw counts would sit near 1001
  assert.equal(visitsTo(older, 988, 1028).length, 4);
  assert.ok(bodyCrossProfile(older, 988, 1028).total.every((x) => x <= 4));
});

test("Width from the right: recent turns, built evenly, clamped 35-40 (MAJOR up to 50); midline exactly centred", () => {
  // Recent pivots at mid +-15 -> 30 wide -> clamped up to 35.
  const rec = [];
  for (let k = 0; k < 10; k++) rec.push(bar(T0 + k * H, 1000, k % 4 === 1 ? 1015 : 1005, k % 4 === 3 ? 985 : 995, 1000));
  assert.ok(recentTurns(rec).length >= 2);
  const w = widthFromRight(1000, rec, "MINOR");
  assert.deepEqual([w.low, w.high, w.width], [982.5, 1017.5, 35]);
  // Wide turns at +-24: MINOR clamps to 40, MAJOR keeps 48.
  const wide = rec.map((b) => ({ ...b, high: b.high === 1015 ? 1024 : b.high, low: b.low === 985 ? 976 : b.low }));
  assert.equal(widthFromRight(1000, wide, "MINOR").width, 40);
  assert.equal(widthFromRight(1000, wide, "MAJOR").width, 48);
  assert.equal(widthFromRight(1000, [], "MINOR").width, R.maxWidth); // no turns: default 40
});

test("Spacing: tighten both edges evenly first (midline stays centred)", () => {
  // 40-wide zones, mids 78 apart: gap 38 -> tighten evenly by 2 each side's facing edge (4 width total).
  const out = spaceCentered([Z(1078, 40), Z(1000, 40)], (z) => z.strength);
  assert.equal(out.length, 2);
  assert.equal(out[0].low - out[1].high, 40);
  for (const z of out) { assert.equal(z.mid, (z.low + z.high) / 2); assert.ok(z.high - z.low >= 35); }
  assert.deepEqual([out[0].mid, out[1].mid], [1078, 1000]);
  assert.ok(out[0].geometry.some((g) => g.step === "TIGHTEN_EVEN"));
});

test("Spacing: then shift the whole zone (edges + midline) <= 10; merge last", () => {
  // Mids 65 apart, 35 wide: gap 30 -> each zone shifts 5 (midline moves with it).
  const s = spaceCentered([Z(1065, 35), Z(1000, 35)], (z) => z.strength);
  assert.equal(s.length, 2);
  assert.deepEqual([s[0].mid, s[1].mid], [1070, 995]);
  assert.ok(s[0].geometry.some((g) => g.step === "SHIFT_ZONE"));
  // Mids 50 apart: needs 25 of shift (> 2 x 10) -> merge, keep the stronger.
  const m = spaceCentered([Z(1050, 35, { strength: 0.9 }), Z(1000, 35, { strength: 0.2 })], (z) => z.strength);
  assert.equal(m.length, 1);
  assert.equal(m[0].mid, 1050);
  assert.ok(m[0].geometry.some((g) => g.step === "MERGE"));
});

test("Round numbers: included only by widening evenly within limits; otherwise WATCH (logged)", () => {
  const a = roundCentered([Z(1210, 35)]); // 1200 is 7.5 below 1192.5? no: low 1192.5 -> 1200 inside already
  assert.ok(a[0].low <= 1200);
  const b = roundCentered([Z(1225, 35)]); // low 1207.5, 1200 is 7.5 below -> widen evenly to 50 > 40 -> WATCH
  assert.equal(b[0].low, 1207.5);
  assert.equal(b[0].geometry[0].step, "ROUND_EXTEND_REJECTED");
  const c = roundCentered([Z(1219.5, 35)]); // low 1202, 1200 is 2 below -> widen evenly to 39
  assert.deepEqual([c[0].low, c[0].high, c[0].mid], [1200, 1239, 1219.5]);
  const maj = roundCentered([Z(1225, 35, { tier: "MAJOR" })]); // MAJOR cap 50 allows 50
  assert.deepEqual([maj[0].low, maj[0].high], [1200, 1250]);
});

test("UNCERTAIN when the volume peak or fight price is > 5 pts off the midline (warning only, no move)", () => {
  const z = Z(1000, 40);
  assert.equal(uncertaintyFlag(z, 1004, 998).tag, null);
  const u = uncertaintyFlag(z, 1007, null);
  assert.equal(u.tag, "UNCERTAIN");
  assert.match(u.reasons[0], /volume peak/);
  assert.equal(uncertaintyFlag(z, null, 993).tag, "UNCERTAIN");
  assert.equal(volumePeakIn([bar(0, 1000, 1002, 998, 1001, 500), bar(1, 1010, 1012, 1008, 1011, 50)], 980, 1020), 998);
  const out = applyRule11([Z(1000, 40)], { older: visit(0, 8, 1000), recent: [], volumeBars: [bar(0, 1010, 1012, 1008, 1011, 999)] });
  assert.equal(out[0].mid, 1000);
  assert.equal(out[0].midlineConfidence, "UNCERTAIN");
});

test("Survey with rule 11: midline dead center; no lookahead (future bars change nothing)", () => {
  const B = [];
  for (let d = 0; d < 60; d++) B.push(...visit(d, 6, 1000 + (d % 3) * 2));
  const asOf = T0 + 50 * D;
  const a = surveyAsOf({ bars: B.filter((b) => b.time + H <= asOf), asOfSec: asOf, range: { low: 900, high: 1100 } });
  const b = surveyAsOf({ bars: B, asOfSec: asOf, range: { low: 900, high: 1100 } });
  assert.deepEqual(a.proposals.map((p) => [p.low, p.high, p.mid]), b.proposals.map((p) => [p.low, p.high, p.mid]));
  assert.ok(b.proposals.length >= 1);
  for (const p of b.proposals) assert.equal(p.mid, (p.low + p.high) / 2);
});
