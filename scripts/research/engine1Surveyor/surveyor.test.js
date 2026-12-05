// Engine 1 Surveyor v1 unit tests. SYNTHETIC FIXTURES ONLY (no licensed bars).
// Run: node --test scripts/research/engine1Surveyor/surveyor.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SURVEYOR_CONFIG as C, closedBarsAsOf, buildProfile, findTimeNodes, findRejectionZones, applySpacing,
  scopeFor, matchRegistry, surveyAsOf, walkForward, toShadowRecord, ownerNote, tagBasis, onBasis, recurrence, lookLeft,
  cmeSession, heavyAction, recurrenceScore, ensureMinWidth, findDepartureBases, splitWindows, unionLevels,
  multiWindowZones, scoreAgainstOwner, bigPictureAirPockets, trimToPreferredWidth, enforceEdgeGaps, applyRoundExtensions,
  roundNumberLevels, summarizeZoneHistory,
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

test("Spacing: < 40 merge; 40-60 kept only when both zones prove heavy action, else merged", () => {
  const z = (mid, s, bodies = 20) => ({ type: "TIME", low: mid - 10, high: mid + 10, mid, strength: s, evidence: { bodyCrossingsAtMid: bodies } });
  const P = buildProfile(rotate(0, 20, 1000));
  const r = applySpacing([z(1000, 0.9), z(1025, 0.5), z(1080, 0.6)], P);
  assert.deepEqual(r.zones.map((x) => x.mid), [1080, 1000]);
  assert.equal(r.zones[1].merged[0].mid, 1025);
  assert.equal(r.zones[1].merged[0].reason, "UNDER_40");
  // 50 apart, both heavy: survives the midline rule, but the owner geometry (35 wide, 40 apart
  // edge to edge = midlines >= 75) has priority -> merged on the edge gap.
  const r2 = applySpacing([z(1000, 0.9), z(1050, 0.5)], P);
  assert.equal(r2.zones.length, 1);
  assert.equal(r2.zones[0].merged[0].reason, "EDGE_GAP_UNDER_40");
  // Heavy-action label still used when geometry allows it (custom smaller geometry).
  const r2b = applySpacing([z(1000, 0.9), z(1050, 0.5)], P, { ...C, minZoneWidthPts: 0, minEdgeGapPts: 0 });
  assert.equal(r2b.gaps[0].label, "TIGHT_HEAVY_ACTION");
  assert.deepEqual(r2b.gaps[0].heavyAction, { upper: "BODY_CROSSINGS", lower: "BODY_CROSSINGS" });
  // 50 apart, the weaker has only 4 body crossings -> merged into the stronger.
  const r3 = applySpacing([z(1000, 0.9), z(1050, 0.5, 4)], P);
  assert.deepEqual(r3.zones.map((x) => x.mid), [1000]);
  assert.equal(r3.zones[0].merged[0].reason, "40_60_NO_HEAVY_ACTION");
  // A REJECTION cluster counts as heavy action.
  assert.equal(heavyAction({ type: "REJECTION", evidence: { wickCount: 3 } }), "REJECTION_WICKS");
  assert.equal(heavyAction(z(1000, 0.2)), null);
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

test("Registry: 2+ qualifying owner zones = needsOwnerMatch with all candidates (rule 3); other price basis skipped", () => {
  const reg = { zones: [
    { stableId: "A", kind: "NEG", status: "ACTIVE", low: 1490, high: 1520, mid: 1505, priceBasis: "ESZ6" },
    { stableId: "B", kind: "NEG", status: "ACTIVE", low: 1501, high: 1525, mid: 1513, priceBasis: "ESZ6" },
    { stableId: "C", kind: "NEG", status: "ACTIVE", low: 1495, high: 1515, mid: 1505, priceBasis: "ESH7" },
  ] };
  const m = matchRegistry({ low: 1495, high: 1520, mid: 1508 }, reg, C, "ESZ6");
  assert.equal(m.quality, "NEEDS_OWNER_MATCH");
  assert.equal(m.needsOwnerMatch, true);
  assert.equal(m.stableId, null);
  assert.deepEqual(m.candidates.map((c) => c.stableId).sort(), ["A", "B"]);
  assert.deepEqual(m.skippedOtherBasis, ["C"]);
  const h = matchRegistry({ low: 1495, high: 1515, mid: 1505 }, reg, C, "ESH7");
  assert.equal(h.quality, "MATCH");
  assert.equal(h.stableId, "C");
  assert.deepEqual(h.skippedOtherBasis, ["A", "B"]);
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
  assert.equal(b.needsOwnerMatch, true);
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
  assert.deepEqual(Object.keys(rec), ["proposalId", "type", "low", "high", "mid", "width", "evidence", "widthAdjusted", "tier", "windows", "geometry", "airPocketAbove", "airPocketBelow", "matchedStableId", "recurrenceMonths", "recurrenceEpisodes", "recurrenceSpanMonths", "recurrenceScore", "firstProposedAt"]);
  assert.equal(rec.matchedStableId, "E1Z-9001");
  const note = ownerNote(r).join("\n");
  assert.match(note, /FOUND E1Z-9001/);
  assert.doesNotMatch(note, /\b(buy|sell|long|short)\b/i);
  assert.match(note, /results depend on where the lookback starts/);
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
  const ll = lookLeft(L.map((b) => ({ ...b, tfSec: 4 * H, offsetToCurrent: b.basis === "NEW" ? 0 : null })), 1000, "NEW", T0 + 200 * D);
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

test("CME sessions: three wicks in one Arizona evening session = 1 session (not 2 UTC days)", () => {
  // Arizona = UTC-7. 2026-11-19 16:30, 18:00, 20:00 AZ = 23:30Z Nov 19, 01:00Z and 03:00Z Nov 20.
  const az = (h, m = 0) => Date.parse("2026-11-19T00:00:00Z") / 1000 + (h + 7) * 3600 + m * 60;
  const t = [az(16, 30), az(18), az(20)];
  assert.equal(new Set(t.map((x) => new Date(x * 1000).toISOString().slice(0, 10))).size, 2);
  assert.equal(new Set(t.map(cmeSession)).size, 1);
  assert.equal(cmeSession(t[0]), "2026-11-20");
  assert.equal(cmeSession(az(15, 59)), "2026-11-19"); // before the 16:00 AZ open
  // Same wick fixture as above but all three wicks inside one session -> no REJECTION (needs 2 sessions).
  const mk = (time, o, h, l, c) => ({ time, open: o, high: h, low: l, close: c, volume: 1000 });
  const base = az(16, 0) - 30 * H;
  const B = [];
  for (let k = 0; k < 30; k++) B.push(mk(base + k * H, 540, 543, 537, k % 2 ? 538 : 542));
  B.push(mk(t[0], 540, 542, 501, 522), mk(t[1], 522, 530, 503, 524), mk(t[2], 530, 532, 499, 520));
  for (let k = 1; k <= 6; k++) B.push(mk(t[2] + k * H, 520 + (k - 1) * 17, 520 + k * 17 + 1, 520 + (k - 1) * 17 - 1, 520 + k * 17));
  assert.equal(findRejectionZones(B).filter((z) => z.side === "LOWER").length, 0);
  assert.equal(findRejectionZones(B, { ...C, minWickDays: 1 }).filter((z) => z.side === "LOWER").length, 1);
});

test("Contract map: open-ended last segment; survey refuses when the newest bars are UNKNOWN or another contract", () => {
  const B = [...rotate(0, 30, 1000), ...rotate(30, 5, 1000)];
  const cut = T0 + 30 * H;
  const seg = [{ basis: "OLD", fromSec: 0, toSec: cut, offsetTo: {} }, { basis: "NEW", fromSec: cut, toSec: null, offsetTo: {} }];
  const tagged = tagBasis(B, seg, "NEW");
  assert.equal(tagged[tagged.length - 1].basis, "NEW");
  assert.equal(tagged[0].offsetToCurrent, null);
  // Survey on the stale basis must refuse (newest bars are on NEW, unadjusted).
  assert.throws(() => surveyAsOf({ bars: tagBasis(B, seg, "OLD"), asOfSec: T0 + 35 * H, basis: "OLD" }), /refusing to survey stale data/);
  // Newest bars outside the map = UNKNOWN -> refuse.
  const short = [{ basis: "NEW", fromSec: 0, toSec: cut, offsetTo: {} }];
  assert.throws(() => surveyAsOf({ bars: tagBasis(B, short, "NEW"), asOfSec: T0 + 35 * H, basis: "NEW" }), /UNKNOWN/);
  // UNKNOWN bars earlier in the window are counted and warned about.
  const late = [{ basis: "NEW", fromSec: T0 + 5 * H, toSec: null, offsetTo: {} }];
  const r = surveyAsOf({ bars: tagBasis(B, late, "NEW"), asOfSec: T0 + 35 * H, basis: "NEW" });
  assert.equal(r.unknownBars, 5);
  assert.match(r.warnings[0], /UNKNOWN/);
});

test("Look left: a bar without a timeframe is never treated as closed", () => {
  const D = 86400;
  const L = rotate(0, 6, 1000).map((b, k) => ({ ...b, time: T0 + 10 * D + k * 4 * H }));
  const noTf = lookLeft(L, 1000, null, T0 + 100 * D);
  assert.equal(noTf.scored.episodes, 0);
  assert.equal(noTf.excludedNoTimeframe, 6);
  const withTf = lookLeft(L.map((b) => ({ ...b, tfSec: 4 * H })), 1000, null, T0 + 100 * D);
  assert.equal(withTf.scored.episodes, 1);
  assert.equal(withTf.excludedNoTimeframe, 0);
  // Not closed by T: the last bar ends after T.
  const partial = lookLeft(L.map((b) => ({ ...b, tfSec: 4 * H })), 1000, null, L[5].time + 1);
  assert.equal(partial.scored.episodes, 1);
});

test("Look left: the longer back, the more powerful (span beats a crowded month)", () => {
  assert.ok(recurrenceScore(60, 3) > recurrenceScore(0.5, 5));
  const D = 86400;
  const ep = (day) => rotate(0, 6, 1000).map((b, k) => ({ ...b, time: T0 + day * D + k * 4 * H, tfSec: 4 * H }));
  const asOf = T0 + 1900 * D;
  const old = lookLeft([...ep(0), ...ep(730), ...ep(1890)], 1000, null, asOf).scored; // ~5 years, 3 episodes
  const recent = lookLeft([0, 4, 8, 12, 16].flatMap((d) => ep(1870 + d)), 1000, null, asOf).scored; // 5 this month
  assert.equal(old.episodes, 3);
  assert.equal(recent.episodes, 5);
  assert.ok(old.spanMonths > 60 && recent.spanMonths < 1.2);
  assert.ok(old.score > recent.score, `${old.score} vs ${recent.score}`);
  assert.ok(old.sessions >= 3);
});

test("Owner note explains a TIME midline offset from the owner's midline", () => {
  const p = { type: "TIME", low: 1392, high: 1430, mid: 1413, evidence: { profilePeak: 1414, volumeOnlyPeak: 1414, mostBodyCrossed: 1407 },
    registryMatch: { stableId: "Z", quality: "BORDERLINE", ownerLow: 1411, ownerHigh: 1443, ownerMid: 1427, midOffset: -14, candidates: [{ stableId: "Z", ownerMid: 1427, midOffset: -14 }] } };
  const note = ownerNote({ price: 1400, scope: { low: 1250, high: 1550 }, proposals: [p], gaps: [], notes: [], fromSec: T0 }).join("\n");
  assert.match(note, /CLOSE to Z/);
  assert.match(note, /1414.*1407.*all below your midline 1427/);
});

test("Look left: span = first -> last episode; one old episode scores below 3 episodes over 6 months", () => {
  const D = 86400;
  const ep = (day) => rotate(0, 6, 1000).map((b, k) => ({ ...b, time: T0 + day * D + k * 4 * H, tfSec: 4 * H }));
  const asOf = T0 + 1900 * D;
  const single = lookLeft(ep(0), 1000, null, asOf).scored; // one episode ~62 months before as-of
  const three = lookLeft([...ep(1700), ...ep(1790), ...ep(1883)], 1000, null, asOf).scored; // 3 over ~6 months
  assert.equal(single.episodes, 1);
  assert.equal(single.score, 0);
  assert.ok(single.spanMonths < 0.1, "span is first -> last episode, not to the survey time");
  assert.equal(three.episodes, 3);
  assert.ok(three.spanMonths > 5.5 && three.spanMonths < 6.5, String(three.spanMonths));
  assert.ok(three.score > single.score);
  assert.equal(recurrenceScore(60, 1), 0);
});

test("Look left: sessions are counted only from qualifying episodes", () => {
  const D = 86400;
  const real = rotate(0, 6, 1000).map((b, k) => ({ ...b, time: T0 + 10 * D + k * 4 * H, tfSec: 4 * H }));
  // One stray body cross 20 days later (1 bar, no swing turn) = not an episode, its session is not counted.
  const stray = { ...bar(0, 995, 1015, 985, 1005), time: T0 + 30 * D, tfSec: 4 * H };
  const pad = [{ ...bar(0, 1100, 1102, 1098, 1101), time: T0 + 30 * D - 8 * H, tfSec: 4 * H }, { ...bar(0, 1050, 1052, 1048, 1051), time: T0 + 30 * D - 4 * H, tfSec: 4 * H },
    { ...bar(0, 1050, 1052, 1048, 1051), time: T0 + 30 * D + 4 * H, tfSec: 4 * H }, { ...bar(0, 1100, 1102, 1098, 1101), time: T0 + 30 * D + 8 * H, tfSec: 4 * H }];
  const r = lookLeft([...real, ...pad.slice(0, 2), stray, ...pad.slice(2)], 1000, null, T0 + 60 * D).scored;
  assert.equal(r.episodes, 1);
  assert.equal(r.sessions, new Set(real.map((b) => cmeSession(b.time))).size);
});

test("Runner: bars after the assumed Mar 11 2027 roll are UNKNOWN -> exit 3", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "surveyor-test-"));
  const t0 = Date.parse("2027-04-05T14:00:00Z") / 1000;
  const synthetic = Array.from({ length: 40 }, (_, k) => ({ time: t0 + k * H, open: 100, high: 102, low: 98, close: 101, volume: 10 }));
  fs.writeFileSync(path.join(dir, "bars.json"), JSON.stringify(synthetic));
  const r = spawnSync(process.execPath, [path.join(here, "runSurveyor.mjs"), "--bars", path.join(dir, "bars.json"), "--from", "2027-04-01", "--out", path.join(dir, "out")]);
  assert.equal(r.status, 3, String(r.stderr));
  assert.match(String(r.stderr), /UNKNOWN contract/);
  // Same synthetic bars dated inside the ESH7 segment run (exit 0).
  const t1 = Date.parse("2027-02-01T14:00:00Z") / 1000;
  fs.writeFileSync(path.join(dir, "bars2.json"), JSON.stringify(synthetic.map((b, k) => ({ ...b, time: t1 + k * H }))));
  const ok = spawnSync(process.execPath, [path.join(here, "runSurveyor.mjs"), "--bars", path.join(dir, "bars2.json"), "--from", "2027-02-01", "--asof", "2027-02-03T00:00:00Z", "--out", path.join(dir, "out2")]);
  assert.equal(ok.status, 0, String(ok.stderr));
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- v1.1 owner geometry (ENGINE1.md items 8 and 10) ----
const Z = (low, high, mid, extra = {}) => ({ type: "TIME", low, high, mid, strength: 0.5, evidence: { profilePeak: mid, bodyCrossingsAtMid: 20 }, ...extra });

test("Geometry a: a zone narrower than 35 is widened symmetrically around its midline (widthAdjusted)", () => {
  const z = ensureMinWidth(Z(1010, 1030, 1022));
  assert.equal(z.low, 1004.5);
  assert.equal(z.high, 1039.5);
  assert.equal(z.high - z.low, 35);
  assert.match(z.widthAdjusted.reason, /width 20 < 35/);
  assert.equal(ensureMinWidth(Z(1000, 1040, 1020)).widthAdjusted, undefined);
  // Preferred maximum ~40: a 100-wide node is trimmed to 40 around its midline.
  const w = trimToPreferredWidth(Z(1000, 1100, 1030));
  assert.deepEqual([w.low, w.high], [1010, 1050]);
  assert.equal(w.geometry[0].step, "TRIM");
});

test("Geometry b: edge gap < 40 -> tighten toward the volume peaks (never < 35 wide), else merge keeping the stronger", () => {
  // Gap 30; each zone 45 wide with peaks away from the facing edges -> tightened to a 40 gap.
  const up = Z(1100, 1145, 1125), dn = Z(1025, 1070, 1045);
  const out = enforceEdgeGaps([up, dn]);
  assert.equal(out.length, 2);
  assert.equal(out[0].low - out[1].high, 40);
  assert.ok(out[0].high - out[0].low >= 35 && out[1].high - out[1].low >= 35);
  assert.ok(out[0].geometry.some((g) => g.step === "TIGHTEN") && out[1].geometry.some((g) => g.step === "TIGHTEN"));
  // Shift before merge: midlines 60 apart, 35-wide centred zones (gap 25) slide 7.5 each, midlines fixed.
  const s1 = Z(1100, 1135, 1117.5), s2 = { type: "REJECTION", low: 1040, high: 1075, mid: 1057.5, strength: 1, evidence: { wickCount: 4 } };
  const sh = enforceEdgeGaps([s1, s2]);
  assert.equal(sh.length, 2);
  assert.equal(sh[0].low - sh[1].high, 40);
  assert.deepEqual([sh[0].low, sh[0].high, sh[0].mid], [1107.5, 1142.5, 1117.5]);
  assert.deepEqual([sh[1].low, sh[1].high, sh[1].mid], [1032.5, 1067.5, 1057.5]);
  assert.ok(sh[0].geometry.some((g) => g.step === "SHIFT") && sh[1].geometry.some((g) => g.step === "SHIFT"));
  // Midlines 50 apart: shifting would need > 10 pts off the midline -> merged; the stronger (TIME)
  // stays, the rejection is kept as evidence.
  const t = Z(1100, 1135, 1117.5, { strength: 0.9 });
  const rj = { type: "REJECTION", low: 1050, high: 1085, mid: 1067.5, strength: 1, evidence: { wickCount: 4 } };
  const m = enforceEdgeGaps([t, rj]);
  assert.equal(m.length, 1);
  assert.equal(m[0].mid, 1117.5);
  assert.equal(m[0].merged[0].reason, "EDGE_GAP_UNDER_40");
  assert.equal(m[0].evidence.alsoRejection.wickCount, 4);
  assert.ok(m[0].geometry.some((g) => g.step === "MERGE"));
});

test("Geometry c: midline-spacing labels still reported after geometry", () => {
  const P = buildProfile(rotate(0, 20, 1000));
  const r = applySpacing([Z(1000, 1035, 1017), Z(1100, 1135, 1117)], P);
  assert.equal(r.zones.length, 2);
  assert.equal(r.gaps[0].edgeGap, 65);
  assert.equal(r.gaps[0].label, "MISSING_ZONE"); // 100 apart through heavy (synthetic) volume
});

test("Round numbers d: a 100-level within 10 pts extends the nearest edge, re-checked against the 40-pt gap", () => {
  const zs = [Z(1206, 1240, 1222), Z(1105, 1140, 1120)]; // 34 wide -> 40 after the extension (within the limit)
  applyRoundExtensions(zs);
  assert.equal(zs[0].low, 1200); // 1200 is 6 below 1206 and 60 above the next zone
  assert.equal(zs[0].geometry[0].step, "ROUND_EXTEND");
  // Extension that would leave < 40 to the neighbour is rejected and logged.
  const tight = [Z(1206, 1245, 1225), Z(1130, 1165, 1150)];
  applyRoundExtensions(tight);
  assert.equal(tight[0].low, 1206);
  assert.equal(tight[0].geometry[0].step, "ROUND_EXTEND_REJECTED");
  // Accounting: every 100 in range is IN_ZONE or FLAGGED with the nearest-edge distance.
  const lv = roundNumberLevels(tight, { low: 1050, high: 1350 });
  assert.deepEqual(lv.map((x) => x.level), [1100, 1200, 1300]);
  assert.equal(lv[1].status, "WATCH"); // extension was rejected by the 40-pt gap
  assert.equal(lv[1].nearestEdgeDistPts, 6);
  assert.equal(lv[2].status, "FLAGGED_ROUND_LEVEL");
  // A 100 inside a too-small room between two zones (< 35 + 2 x 40) = WATCH line.
  const room = roundNumberLevels([Z(1330, 1365, 1350), Z(1230, 1265, 1250)], { low: 1250, high: 1350 });
  assert.equal(room.find((x) => x.level === 1300).status, "WATCH");
  assert.match(room.find((x) => x.level === 1300).reason, /too small for its own zone/);
  assert.equal(lv[2].nearestEdgeDistPts, 55);
});

test("Round numbers d: midline candidates within 5 pts of a 100 get the logged bonus", () => {
  // Flat node 1188-1212 (bodies cross evenly) -> without the bonus the midline is off the 100.
  const B = [];
  for (let k = 0; k < 60; k++) { const c = 1190 + (k % 13) * 1.7; B.push(bar(k, c - 1, c + 4, c - 4, c + 1)); }
  const n = findTimeNodes(buildProfile(B)).find((x) => Math.abs(x.mid - 1200) < 15);
  assert.ok(n, "node near 1200");
  assert.ok(n.evidence.roundBonus, JSON.stringify(n.evidence));
  assert.equal(n.evidence.roundBonus.level, 1200);
  assert.equal(n.evidence.roundBonus.bonus, C.roundMidBonus);
  const off = findTimeNodes(buildProfile(B), { ...C, roundMidBonus: 0 }).find((x) => Math.abs(x.mid - 1200) < 15);
  assert.ok(Math.abs(n.mid - 1200) <= Math.abs(off.mid - 1200));
});

test("Range e: --range surveys a fixed price range instead of +-150 around price", () => {
  const B = [...rotate(0, 60, 1000), ...trend(60, 4, 1000, 1400), ...rotate(64, 60, 1400)];
  const r = surveyAsOf({ bars: B, asOfSec: T0 + 124 * H, range: { low: 900, high: 1100 } });
  assert.deepEqual([r.scope.low, r.scope.high], [900, 1100]);
  assert.ok(r.proposals.length >= 1 && r.proposals.every((p) => p.high >= 900 && p.low <= 1100));
  assert.ok(r.roundNumberLevels.some((x) => x.level === 1000));
  const here = path.dirname(fileURLToPath(import.meta.url));
  const bad = spawnSync(process.execPath, [path.join(here, "runSurveyor.mjs"), "--bars", "/nonexistent.json", "--from", "2026-01-01", "--range", "7550-6840", "--out", os.tmpdir()]);
  assert.notEqual(bad.status, 0);
});

test("Engine 18 zone history summary (evidence only): POC, buyPct, votes, candle turns", () => {
  const doc = { zoneId: "NEG_100_140", stableId: "E1Z-9", records: [
    { t: 1, sessionDate: "2026-12-04", contract: "ESZ6", lo: 100, hi: 140, mid: 120, profile: { poc: 118, pocVsMidPts: -2, buyPct: 55, dropOff: { top: 135 } }, turns: [{}, {}], levels: { TOP: { vote: "DEFENDED" } } },
    { t: 2, sessionDate: "2026-12-05", contract: "ESZ6", lo: 100, hi: 140, mid: 120, profile: { poc: null }, turns: [{}], levels: { TOP: { vote: "BROKEN" }, MIDLINE: { vote: "DEFENDED" } } },
  ] };
  const h = summarizeZoneHistory(doc);
  assert.equal(h.inZonePoc, 118);
  assert.equal(h.buyPct, 55);
  assert.equal(h.candleTurns, 3);
  assert.deepEqual(h.votes, { TOP: "BROKEN", MIDLINE: "DEFENDED" });
  assert.deepEqual(h.sessions, ["2026-12-04", "2026-12-05"]);
  assert.equal(summarizeZoneHistory({ records: [] }), null);
});

// ---- v1.2 owner decisions (Dec 4 22:12-22:19 AZ) ----
// Owner's current chart zones (answer key, Dec 4 2026). Owner-drawn levels, not market data.
export const OWNER_CHART_ZONES_2026_12_04 = [
  { low: 7490, high: 7525.5 }, { low: 7395.75, high: 7432 }, { low: 7336.5, high: 7371.25 },
  { low: 7247, high: 7280 }, { low: 7159.25, high: 7205.75 }, { low: 7002.75, high: 7040 },
];

test("Answer key: scoreAgainstOwner = midline within 10 pts + overlap, per owner zone", () => {
  const props = [
    { low: 7495, high: 7530, mid: 7510, type: "TIME" },     // hit 7490-7525.5 (mid 7507.75)
    { low: 7385, high: 7425, mid: 7405, type: "TIME" },     // 7395.75-7432 mid 7413.875: -8.9 hit
    { low: 7255, high: 7290, mid: 7290, type: "TIME" },     // 7247-7280 mid 7263.5: +26.5 miss
    { low: 7000, high: 7040, mid: 7019, type: "REJECTION" },
  ];
  const r = scoreAgainstOwner(props, OWNER_CHART_ZONES_2026_12_04);
  assert.equal(r.total, 6);
  assert.equal(r.hits, 3);
  assert.equal(r.rows[3].hit, false);
  assert.equal(r.rows[3].midOffset, 26.5);
  assert.equal(r.rows[4].nearest.mid, 7290); // nothing near 7182.5: nearest reported, not a hit
  assert.equal(r.rows[4].hit, false);
  // Midline error on the answer key (locked rules 2 and 5).
  assert.equal(r.midlineError.avgAbsFound, +((Math.abs(7510 - 7507.75) + Math.abs(7405 - 7413.875) + Math.abs(7019 - 7021.375)) / 3).toFixed(2));
  assert.equal(r.midlineError.perZone.length, 6);
});

test("Departure bases: tight 1-5 bar base then a move >= 3x its height, repeated on 2 sessions", () => {
  const D = 86400;
  const mk = (t, o, h, l, c) => ({ time: t, open: o, high: h, low: l, close: c, volume: 100 });
  const B = [];
  for (const day of [0, 2]) {
    const t0 = T0 + day * D + 15 * H;
    B.push(mk(t0, 1003, 1006, 1000, 1004), mk(t0 + H, 1004, 1007, 1001, 1005)); // base 1000-1007 (7 pts)
    for (let k = 1; k <= 4; k++) B.push(mk(t0 + (1 + k) * H, 1005 + (k - 1) * 10, 1006 + k * 10, 1004 + (k - 1) * 10, 1005 + k * 10)); // +40
    for (let k = 1; k <= 6; k++) B.push(mk(t0 + (5 + k) * H, 1045 - (k - 1) * 7, 1046 - (k - 1) * 7, 1038 - k * 7, 1045 - k * 7)); // back down
  }
  const d = findDepartureBases(B);
  const lv = d.find((x) => Math.abs(x.mid - 1003.5) <= 3);
  assert.ok(lv, JSON.stringify(d));
  assert.equal(lv.type, "DEPARTURE");
  assert.equal(lv.evidence.sessions, 2);
  assert.equal(findDepartureBases(B.slice(0, 12)).filter((x) => Math.abs(x.mid - 1003.5) <= 3).length, 0, "one session only");
});

test("Multi-window: recent 20 sessions / ~6 months / all; union within 10 pts; a recent-only zone is kept as MINOR", () => {
  const D = 86400;
  // Long ago: heavy rotation at 1000 (big-profile node). Recently: rotation at 1150 only.
  const old = rotate(0, 120, 1000).map((b, k) => ({ ...b, time: T0 + k * H }));
  const gap = trend(0, 30, 1000, 1150).map((b, k) => ({ ...b, time: T0 + 200 * D + k * H }));
  const recent = rotate(0, 60, 1150).map((b, k) => ({ ...b, time: T0 + 205 * D + Math.floor(k / 2) * D + (k % 2) * H }));
  const B = [...old, ...gap, ...recent];
  const asOf = B[B.length - 1].time + H;
  const W = splitWindows(B, asOf);
  assert.ok(W.recent.length < W.medium.length && W.medium.length < W.all.length);
  const mw = multiWindowZones(B, asOf, { low: 900, high: 1250 });
  const z1150 = mw.zones.find((z) => Math.abs(z.mid - 1150) <= 10);
  const z1000 = mw.zones.find((z) => Math.abs(z.mid - 1000) <= 10);
  assert.ok(z1150 && z1000, JSON.stringify(mw.zones.map((z) => [z.mid, z.windows])));
  assert.ok(z1150.windows.includes("recent"));
  // No look-left input -> MAJOR is never granted (Sentinel #602).
  assert.equal(z1000.tier, "UNSCORED");
  assert.match(z1000.tierReason, /no look-left input/);
  // With look-left input (two episodes months apart at 1000) the all-history node becomes MAJOR.
  const left = [...old, ...rotate(0, 12, 1000).map((b, k) => ({ ...b, time: T0 + 120 * D + k * H }))].map((b) => ({ ...b, tfSec: H }));
  const mwL = multiWindowZones(B, asOf, { low: 900, high: 1250 }, { ...C, majorMinLookLeftScore: 1 }, left, null);
  const z1000L = mwL.zones.find((z) => Math.abs(z.mid - 1000) <= 10);
  assert.equal(z1000L.tier, "MAJOR", z1000L.tierReason);
  assert.equal(mwL.zones.find((z) => Math.abs(z.mid - 1150) <= 10).tier, "MINOR");
  assert.ok(z1150.evidence.edgesFrom.startsWith("recent"));
  const u = unionLevels([{ window: "all", type: "TIME", mid: 1005 }, { window: "recent", type: "REJECTION", mid: 1000 }, { window: "medium", type: "TIME", mid: 1030 }]);
  assert.equal(u.length, 2);
  assert.equal(u[0].primary.window, "recent");
  // Survey keeps both zones (never deleted for the big picture) and reports big-picture air pockets.
  const r = surveyAsOf({ bars: B, asOfSec: asOf, range: { low: 900, high: 1250 } });
  assert.ok(r.proposals.some((p) => Math.abs(p.mid - 1150) <= 10) && r.proposals.some((p) => Math.abs(p.mid - 1000) <= 10));
  assert.ok(Array.isArray(r.bigPictureAirPockets));
});

test("Width: MAJOR zone may keep volume edges up to 50 (logged); others trimmed to 40", () => {
  const maj = trimToPreferredWidth(Z(1000, 1048, 1024, { tier: "MAJOR" }));
  assert.deepEqual([maj.low, maj.high], [1000, 1048]);
  assert.equal(maj.geometry[0].step, "WIDE_MAJOR");
  const maj2 = trimToPreferredWidth(Z(1000, 1080, 1030, { tier: "MAJOR" }));
  assert.equal(maj2.high - maj2.low, 50);
  const min = trimToPreferredWidth(Z(1000, 1048, 1024, { tier: "MINOR" }));
  assert.equal(min.high - min.low, 40);
});

test("Big-picture air pockets: >= 40 pts of profile volume below 0.30 of the peak", () => {
  const B = [...rotate(0, 60, 1000), ...trend(60, 3, 1000, 1150), ...rotate(63, 60, 1150)];
  const P = buildProfile(B);
  const a = bigPictureAirPockets(P, { low: 950, high: 1200 }, "all");
  assert.ok(a.some((x) => x.low > 1005 && x.high < 1145 && x.high - x.low >= 40), JSON.stringify(a));
});

test("Round numbers: an extension that would break the width limit is rejected -> WATCH line", () => {
  // 1105-1145 is already 40 wide; 1100 is 5 below its low edge -> 45 wide > 40 -> rejected.
  const zs = [Z(1105, 1145, 1125), Z(1000, 1035, 1017)];
  applyRoundExtensions(zs);
  assert.equal(zs[0].low, 1105);
  const rej = zs[0].geometry.find((g) => g.step === "ROUND_EXTEND_REJECTED");
  assert.match(rej.reason, /45 wide \(> 40\)/);
  const lv = roundNumberLevels(zs, { low: 1050, high: 1150 }).find((x) => x.level === 1100);
  assert.equal(lv.status, "WATCH");
  // A MAJOR zone may extend up to 50.
  const maj = [Z(1105, 1145, 1125, { tier: "MAJOR" }), Z(1000, 1035, 1017)];
  applyRoundExtensions(maj);
  assert.equal(maj[0].low, 1100);
});

test("Engine 18 zone history is cut at the survey time (no records after --asof)", () => {
  const doc = { zoneId: "NEG_100_140", records: [
    { t: 1000, sessionDate: "2026-12-04", profile: { poc: 118, buyPct: 55 }, turns: [{}], levels: { TOP: { vote: "DEFENDED" } } },
    { t: 2000, sessionDate: "2026-12-05", profile: { poc: 131, buyPct: 70 }, turns: [{}, {}], levels: { TOP: { vote: "BROKEN" } } },
  ], profile5d: { poc: 131 } };
  const cut = summarizeZoneHistory(doc, 1500);
  assert.equal(cut.records, 1);
  assert.equal(cut.inZonePoc, 118);
  assert.equal(cut.buyPct, 55);
  assert.equal(cut.candleTurns, 1);
  assert.deepEqual(cut.votes, { TOP: "DEFENDED" });
  assert.equal(cut.droppedAfterAsOf, 1);
  assert.equal(cut.profile5dPoc, null);
  assert.equal(summarizeZoneHistory(doc, 500), null);
  assert.equal(summarizeZoneHistory(doc).records, 2);
});

test("Zones are never retired: a proposal formed earlier but not redrawn at the end is kept (RETAINED_NOT_REDRAWN)", () => {
  // Early: rotation at 1000 forms a node. Later: heavy rotation at 1150 dominates and price stays there.
  const B = [...rotate(0, 40, 1000), ...trend(40, 3, 1000, 1150), ...rotate(43, 400, 1150, 6, 5000)];
  const r = walkForward({ bars: B, fromSec: T0, toSec: T0 + 443 * H, stepSec: 10 * H, range: { low: 900, high: 1250 } });
  const all = [...r.proposals, ...(r.retainedProposals || [])];
  assert.ok(all.some((p) => Math.abs(p.mid - 1000) <= 10), JSON.stringify({ p: r.proposals.map((x) => x.mid), k: r.retainedProposals }));
  for (const k of r.retainedProposals) { assert.equal(k.status, "RETAINED_NOT_REDRAWN"); assert.ok(k.sessionsSeen >= C.retainMinSessions); }
  for (const k of r.transientProposals) { assert.equal(k.status, "TRANSIENT"); assert.ok(k.sessionsSeen < C.retainMinSessions); }
  assert.equal(C.neverRetire, true);
  // Retained vs transient split by sessions lived (>= 5 CME sessions).
  const r2 = walkForward({ bars: B, fromSec: T0, toSec: T0 + 443 * H, stepSec: 10 * H, range: { low: 900, high: 1250 }, cfg: { ...C, retainMinSessions: 1000 } });
  assert.equal(r2.retainedProposals.length, 0);
  assert.equal(r2.transientProposals.length, r.retainedProposals.length + r.transientProposals.length);
});
