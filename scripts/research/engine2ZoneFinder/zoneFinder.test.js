// Engine 2 Zone Finder v1 — unit tests on SYNTHETIC fixtures only (no licensed data).
import test from "node:test";
import assert from "node:assert/strict";
import { parseZonesText, buildOwnerZoneDataset, activeAt, CURRENT_BASIS } from "./ownerZoneHistory.core.js";
import { proposeZones, scoreSnapshot, firstTouchReaction, summarizeReactions, iou, enforceMidlineGap, ownerSpacingPairs } from "./zoneFinder.core.js";
import { engine1Checklist, aggregateBars, engine1Proposals } from "./engine1Method.core.js";
import { plainLanguage } from "./runZoneFinder.mjs";

const T0 = Date.parse("2026-10-01T00:00:00Z") / 1000;

// Synthetic 1h bars: oscillate around `center`, with a dense cluster near `cluster`.
function synthBars(n, { center = 5000, cluster = 5010, seed = 7 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = [];
  for (let i = 0; i < n; i++) {
    const inCluster = i % 3 !== 0;
    const mid = inCluster ? cluster + (rnd() - 0.5) * 4 : center + (rnd() - 0.5) * 60;
    const half = 1 + rnd() * 3;
    const open = mid - half / 2;
    const close = mid + (rnd() - 0.5) * half;
    out.push({ time: T0 + i * 3600, open, high: Math.max(open, close) + half / 2, low: Math.min(open, close) - half / 2, close, volume: inCluster ? 5000 : 800 });
  }
  return out;
}

test("parse: parent+NEG, NEG-only, reversed range, typo separator, duplicate line", () => {
  const txt = [
    " 5100.25-5150.0 | NEG 5110.25-5130.00 # note",
    "                | NEG 5050.25-5070.50",
    "5020.00-4980.00 | NEG 5010.00-4990.00",
    "                | NEG 5200.50.5220.00 ",
    "                | NEG 5050.25-5070.50 ",
    "",
  ].join("\n");
  const p = parseZonesText(txt);
  assert.equal(p.zones.filter((z) => z.kind === "NEG").length, 4);
  assert.equal(p.zones.filter((z) => z.kind === "PARENT").length, 2);
  assert.equal(p.duplicates.length, 1);
  const rev = p.zones.find((z) => z.kind === "NEG" && z.lo === 4990);
  assert.equal(rev.hi, 5010);
  assert.deepEqual(rev.parent, { lo: 4980, hi: 5020 });
  assert.ok(p.zones.find((z) => z.lo === 5200.5 && z.hi === 5220));
  assert.equal(p.zones.find((z) => z.lo === 5110.25).comment, "note");
  assert.equal(p.nonEsScale, false);
  assert.equal(parseZonesText("| NEG 681.43-683.90").nonEsScale, true);
});

test("dataset: first-seen/removed times, basis shift lineage, revision, history gap, basis labels", () => {
  const v = [
    { sha: "a1", time: "2026-06-01T10:00:00Z", text: "| NEG 690.10-692.00" }, // SPY scale: skipped
    { sha: "a2", time: "2026-06-02T10:00:00Z", text: "| NEG 5000.00-5020.00\n| NEG 5100.00-5110.00\n5200.00-5300.00 | NEG 5240.00-5260.00" },
    { sha: "a3", time: "2026-06-05T10:00:00Z", text: "| NEG 5000.00-5020.00\n| NEG 5102.00-5112.00\n5200.00-5300.00 | NEG 5240.00-5260.00\n| NEG 5400.00-5420.00" },
    // roll: everything +50, one new zone
    { sha: "a4", time: "2026-09-20T10:00:00Z", text: "| NEG 5050.00-5070.00\n| NEG 5152.00-5162.00\n5250.00-5350.00 | NEG 5290.00-5310.00\n| NEG 5450.00-5470.00\n| NEG 5600.00-5610.00" },
    // re-rooted history (gap): one zone removed, one new
    { sha: "a5", time: "2026-11-24T10:00:00Z", historyGap: "ROOT_COMMIT_REROOTED_HISTORY", text: "| NEG 5050.00-5070.00\n| NEG 5152.00-5162.00\n5250.00-5350.00 | NEG 5290.00-5310.00\n| NEG 5450.00-5470.00\n| NEG 5700.00-5725.00" },
  ];
  const d = buildOwnerZoneDataset(v);
  assert.ok(d.events.some((e) => e.type === "NON_ES_SCALE_VERSION_SKIPPED" && e.sha === "a1"));
  const shift = d.events.find((e) => e.type === "BASIS_SHIFT");
  assert.equal(shift.shiftPts, 50);
  assert.equal(shift.sha, "a4");
  const rev = d.records.find((r) => r.lo === 5102);
  assert.equal(rev.link.type, "REVISION");
  assert.equal(rev.lineageFirstSeenAt, "2026-06-02T10:00:00Z");
  const shifted = d.records.find((r) => r.lo === 5050);
  assert.equal(shifted.link.type, "BASIS_SHIFT");
  assert.equal(shifted.firstSeenAt, "2026-09-20T10:00:00Z");
  assert.equal(shifted.lineageFirstSeenAt, "2026-06-02T10:00:00Z");
  assert.equal(shifted.priceBasis, CURRENT_BASIS);
  assert.equal(d.records.find((r) => r.lo === 5000).priceBasis, "UNCONFIRMED_ERA_0");
  assert.equal(d.records.find((r) => r.lo === 5000).removedAt, "2026-09-20T10:00:00Z");
  const fresh = d.records.find((r) => r.lo === 5600);
  assert.equal(fresh.link, null);
  assert.equal(fresh.removedAt, "2026-11-24T10:00:00Z");
  const gapZone = d.records.find((r) => r.lo === 5700);
  assert.equal(gapZone.firstSeenPrecision, "UPPER_BOUND_HISTORY_GAP");
  assert.equal(gapZone.possiblyDrawnAfter, "2026-09-20T10:00:00Z");
  assert.equal(d.records.filter((r) => r.kind === "PARENT").length, 2);
  assert.equal(activeAt(d.records, "2026-10-01T00:00:00Z").length, 6);
});

test("proposer: finds the dense cluster and uses no bars after asOf", () => {
  const bars = synthBars(400);
  const asOf = (T0 + 300 * 3600) * 1000;
  const p = proposeZones(bars, asOf, { tfSec: 3600 });
  assert.ok(p.length > 0);
  assert.ok(p.some((z) => z.kind === "NEG" && z.lo <= 5010 && z.hi >= 5010), "cluster near 5010 proposed");
  // Changing future bars must not change the proposals as of asOf.
  const altered = bars.map((b, i) => (i >= 300 ? { ...b, high: b.high + 500, low: b.low + 400, open: b.open + 450, close: b.close + 450, volume: 1e6 } : b));
  assert.deepEqual(proposeZones(altered, asOf, { tfSec: 3600 }), p);
});

test("scoreSnapshot: IoU match counts recall and precision by kind", () => {
  const owner = [
    { kind: "NEG", lo: 100, hi: 120, mid: 110 },
    { kind: "NEG", lo: 200, hi: 220, mid: 210 },
  ];
  const props = [
    { kind: "NEG", lo: 105, hi: 125, mid: 115 },
    { kind: "NEG", lo: 150, hi: 160, mid: 155 },
    { kind: "NEG", lo: 900, hi: 910, mid: 905 }, // outside owner span: not counted
  ];
  const s = scoreSnapshot(owner, props);
  assert.equal(s.byKind.NEG.recallHits, 1);
  assert.equal(s.byKind.NEG.proposals, 2);
  assert.equal(s.byKind.NEG.precisionHits, 1);
  assert.equal(Math.round(iou(owner[0], props[0]) * 100), 60);
});

test("reaction: first touch from above measures points away from the top edge", () => {
  const z = { lo: 100, hi: 110 };
  const t = T0;
  const bars = [
    { time: t, open: 120, high: 121, low: 115, close: 116 },
    { time: t + 300, open: 116, high: 117, low: 112, close: 113 },
    { time: t + 600, open: 113, high: 113, low: 108, close: 111 }, // touch
    { time: t + 900, open: 111, high: 114, low: 110, close: 113 },
    { time: t + 1200, open: 113, high: 118, low: 112, close: 117 },
  ];
  const r = firstTouchReaction(z, bars, t * 1000, { tfSec: 300 });
  assert.equal(r.side, "FROM_ABOVE");
  assert.equal(r.moves[10], 7); // close 117 - top edge 110
  assert.equal(r.moves[30], null); // not enough bars
  assert.equal(r.mae, -2); // low 108 vs 110
  assert.equal(r.mfe, 8);
  assert.equal(firstTouchReaction(z, bars, (t + 900) * 1000, { tfSec: 300 }), null);
  assert.equal(summarizeReactions([r]).touches, 1);
});

test("Engine 1 checklist: point in time, deterministic, ignores bars after asOf", () => {
  const bars = synthBars(500);
  const asOf = (T0 + 450 * 3600) * 1000;
  const z = { lo: 5006, hi: 5014, mid: 5010, width: 8 };
  const a = engine1Checklist(z, { bars1h: bars, asOfMs: asOf });
  assert.ok(a && typeof a.score === "number");
  assert.equal(a.checks.m10Hits7, null); // no 10m data supplied
  const altered = bars.map((b, i) => (i >= 450 ? { ...b, low: b.low - 300, close: b.close - 300, open: b.open - 300 } : b));
  assert.deepEqual(engine1Checklist(z, { bars1h: altered, asOfMs: asOf }), a);
  const four = aggregateBars(bars.slice(0, 8), 14400);
  assert.equal(four.length, 2);
  assert.equal(four[0].volume, bars.slice(0, 4).reduce((s, b) => s + b.volume, 0));
});

test("Engine 1 proposer runs read-only on synthetic bars", () => {
  const h1 = synthBars(300);
  const m30 = synthBars(600).map((b, i) => ({ ...b, time: T0 + i * 1800 }));
  const asOf = (T0 + 290 * 3600) * 1000;
  const p = engine1Proposals(asOf, { bars30m: m30, bars1h: h1 });
  assert.ok(Array.isArray(p));
  for (const z of p) assert.ok(z.hi > z.lo && (z.kind === "NEG" || z.kind === "PARENT"));
});

test("plain-language scorecard has no buy/sell wording", () => {
  const sec = {
    pooled: { NEG: { recallPct: 40, precisionPct: 50 }, PARENT: { recallPct: 0, precisionPct: 0 } },
    atDrawTime: { zonesScored: 3, foundBeforeOwner: 2, foundBeforeOwnerPct: 66.7, medianMidlineDist: 5 },
    reaction: { "5m": { ownerNeg: { touches: 1, medianMove: { "+30m": 1 }, medianMfe: 2, medianMae: -1 }, proposedNeg: { touches: 1, medianMove: { "+30m": 1 }, medianMfe: 2, medianMae: -1 } } },
  };
  const txt = plainLanguage({
    generatedAt: "2026-12-01T00:00:00Z",
    contract: "ESZ6",
    dataset: { records: 5, versions: 3, currentBasisRecords: 4 },
    proposers: { VOLUME_PROFILE: sec, ENGINE1: sec },
    engine1Features: { ownerZones: { n: 1, medianScorePct: 50 }, vpProposals: { n: 2, medianScorePct: 40 } },
    latest: { asOf: "2026-12-01T00:00:00Z", ownerActive: 4, finderOnlyNeg: 1, ownerOnlyNeg: 2 },
  });
  assert.ok(!/\b(buy|sell|long|short|entry)\b/i.test(txt));
  assert.match(txt, /Nothing here is a trade signal/);
});

test("40-pt rule: proposals keep NEG midlines >= 40 apart (strongest kept); parents untouched", () => {
  const z = (lo, hi, support, kind = "NEG") => ({ kind, lo, hi, mid: (lo + hi) / 2, support, sources: ["x"] });
  const out = enforceMidlineGap([z(7000, 7010, 1), z(7015, 7025, 3), z(7060, 7070, 1), z(6900, 7100, 1, "PARENT")]);
  const neg = out.filter((x) => x.kind === "NEG").map((x) => x.mid);
  assert.deepEqual(neg, [7020, 7065]);
  assert.equal(out.filter((x) => x.kind === "PARENT").length, 1);
  assert.deepEqual(enforceMidlineGap([z(7000, 7010, 1), z(7015, 7025, 1)], 10).filter((x) => x.kind === "NEG").length, 2);
});
test("40-pt rule: owner-file pairs closer than 40 reported (8 / 16 / 38), duplicates counted once", () => {
  const zz = [[7490, 7520], [7501.25, 7525], [7578, 7626.25], [7599, 7638], [7655.25, 7677], [7694, 7713.75], [7730.25, 7758], [7325.25, 7378.5], [7325.25, 7378.5]]
    .map(([lo, hi]) => ({ kind: "NEG", lo, hi }));
  const gaps = ownerSpacingPairs(zz).map((p) => p.gapPts).sort((a, b) => a - b);
  assert.deepEqual(gaps, [8.13, 16.38, 37.75]);
});
