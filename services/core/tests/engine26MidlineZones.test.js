// Engine 26 midline zone geometry (ENGINE26_MIDLINE_ZONES, default OFF).
// Owner Dec 6-7 2026: trading zone = midline ± 20, reading area = midline ± 30,
// both capped halfway to the neighbour's midline; P1 = next zone's trading edge;
// stop unchanged (0.25% beyond the far DRAWN edge, owner-locked §12).
// Synthetic zones and bars only.

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildZoneGeometry,
  priceInBand,
  isEngine26MidlineZonesEnabled,
} from "../logic/engine26/zoneGeometry.js";
import { resolveEngine26ALocation, normalizeOwnerZones } from "../logic/engine26/engine26ALocation.js";
import { toLegacyEngine26A } from "../logic/engine26/engine26ALegacyAdapter.js";
import { buildEngine26BPipeline } from "../logic/engine26/strategy1/buildEngine26BPipeline.js";
import { WIDE_GAP_MIDLINE_POINTS } from "../logic/engine26/strategy1/evaluateStrategy1Geometry.js";

const TEN = 600_000;
const T0 = Date.parse("2026-12-07T14:00:00.000Z");
const bars = (closes, half = 0.5) =>
  closes.map((c, i) => ({ time: (T0 + i * TEN) / 1000, open: c, high: c + half, low: c - half, close: c, completed: true }));
const snapAfter = (n, min = 1) => new Date(T0 + n * TEN + min * 60_000).toISOString();

// Dec 6 zones: 7268-7308 (mid 7288) and 7335.25-7373.25 (mid 7354.25).
const DEC6 = [
  { lo: 7268, hi: 7308 },
  { lo: 7335.25, hi: 7373.25 },
];
// Close neighbours (mids 7300 / 7350, 50 apart) and the owner-file overlap pair.
const CLOSE = [
  { lo: 7290, hi: 7310 },
  { lo: 7340, hi: 7360 },
];
const OVERLAP = [
  { lo: 7578, hi: 7626.25 },
  { lo: 7599, hi: 7638 },
];

const geoOf = (zones) => {
  const norm = normalizeOwnerZones(zones);
  const g = buildZoneGeometry(norm);
  return norm.map((z) => ({ z, g: g.get(z.id) }));
};

function run(zones, closes, price, extra = {}) {
  const b = extra.bars ?? bars(closes, extra.half ?? 0.5);
  return resolveEngine26ALocation({
    negotiatedZones: zones,
    currentPrice: price,
    bars10m: b,
    snapshotTime: extra.snapshotTime ?? snapAfter(b.length),
    previousLocation: extra.previousLocation ?? null,
    openPaperTrades: extra.openPaperTrades ?? [],
    midlineZones: extra.midlineZones ?? true,
    ...(extra.midlineEndRule ? { midlineEndRule: extra.midlineEndRule } : {}),
  });
}

test("switch ENGINE26_MIDLINE_ZONES is OFF by default", () => {
  assert.equal(isEngine26MidlineZonesEnabled({}), false);
  assert.equal(isEngine26MidlineZonesEnabled({ ENGINE26_MIDLINE_ZONES: "no" }), false);
  for (const v of ["yes", "true", "on", "1"]) assert.equal(isEngine26MidlineZonesEnabled({ ENGINE26_MIDLINE_ZONES: v }), true);
});

test("geometry: trading zone ±20 and reading area ±30 around the midline, whatever the drawn width", () => {
  const [a, b] = geoOf(DEC6);
  assert.equal(a.g.midline, 7288);
  assert.deepEqual([a.g.tradeZone.low, a.g.tradeZone.high], [7268, 7308]);
  assert.deepEqual([a.g.readBand.low, a.g.readBand.high], [7258, 7318]);
  assert.equal(a.g.readBand.capped, false); // halfway to 7354.25 is 7321.13 > 7318
  assert.equal(b.g.midline, 7354.25);
  assert.deepEqual([b.g.tradeZone.low, b.g.tradeZone.high], [7334.25, 7374.25]);
  // P1 for a LONG from A = B's trading edge (midline - 20).
  assert.equal(a.g.nextZoneUp.tradeEdge, 7334.25);
  assert.equal(b.g.nextZoneDown.tradeEdge, 7308);
  // A thin drawn zone still gets a 40-pt trading zone.
  const [thin] = geoOf([{ lo: 7200, hi: 7206 }]);
  assert.equal(thin.g.tradeZone.high - thin.g.tradeZone.low, 40);
});

test("geometry: neighbours 50 apart -> reading areas capped halfway (7325), trading zones not", () => {
  const [a, b] = geoOf(CLOSE);
  assert.equal(a.g.readBand.high, 7325);
  assert.equal(a.g.readBand.capped, true);
  assert.equal(a.g.readBand.capReason, "HALFWAY_TO_NEXT_ZONE_UP");
  assert.equal(b.g.readBand.low, 7325);
  assert.equal(a.g.tradeZone.capped, false);
  // Halfway price belongs to the upper zone only.
  assert.equal(priceInBand(7325, a.g.readBand), false);
  assert.equal(priceInBand(7325, b.g.readBand), true);
  assert.equal(priceInBand(7324.75, a.g.readBand), true);
});

test("geometry: midlines < 40 apart -> trading zones meet halfway (owner-file overlap pair)", () => {
  const [a, b] = geoOf(OVERLAP);
  assert.equal(a.g.midline, 7602.13); // exact 7602.125
  assert.equal(b.g.midline, 7618.5);
  assert.equal(a.g.tradeZone.high, 7610.31);
  assert.equal(b.g.tradeZone.low, 7610.31);
  assert.equal(a.g.tradeZone.capped, true);
  // Every price belongs to at most one zone's reading area.
  for (let p = 7570; p <= 7650; p += 0.25) {
    assert.ok(!(priceInBand(p, a.g.readBand) && priceInBand(p, b.g.readBand)), `price ${p} in both`);
  }
});

test("26A midline: breakout past the drawn top stays in the visit up to midline + 30 (far-side rule retired)", () => {
  // Up from 7250 into 7268-7308 and breaking out to 7314 then 7317 (Dec 6 shape).
  const up = [7250, 7262, 7280, 7300, 7310];
  const inVisit = run(DEC6, up, 7314);
  assert.equal(inVisit.midlineZones, true);
  assert.equal(inVisit.alarm, true);
  assert.equal(inVisit.state, "IN_READ_BAND");
  const v1 = inVisit.visitId;
  const later = run(DEC6, [...up, 7316], 7317, { previousLocation: inVisit, snapshotTime: snapAfter(6) });
  assert.equal(later.visitId, v1);
  // Back to 7311: still the same visit (did not start from zero).
  const back = run(DEC6, [...up, 7316, 7312], 7311, { previousLocation: later, snapshotTime: snapAfter(7) });
  assert.equal(back.visitId, v1);
  assert.equal(back.state, "IN_READ_BAND");
  // Buffer mode (switch OFF) loses it at 7314 (far side, no buffer).
  const off = run(DEC6, up, 7314, { midlineZones: false });
  assert.equal(off.alarm, false);
  assert.ok(off.reasonCodes.includes("ENGINE26A_PRICE_PAST_FAR_EDGE_NO_BUFFER"));
  // ...but publishes the midline view as a shadow.
  assert.equal(off.midlineShadow.alarm, true);
  assert.equal(off.midlineShadow.shadowOnly, true);
});

test("26A midline: the visit ends only after a completed 10m bar lies fully outside the reading area", () => {
  // Live price steps out to 7320 (area ends 7318) inside the same bar: held, same visit.
  const inside = run(DEC6, [7250, 7262, 7280, 7300, 7312], 7314);
  const stepOut = run(DEC6, [7250, 7262, 7280, 7300, 7312], 7320, { previousLocation: inside, snapshotTime: snapAfter(5, 3) });
  assert.equal(stepOut.alarm, true);
  assert.equal(stepOut.state, "HELD_LAST_10M_BAR_IN_READ_BAND");
  assert.equal(stepOut.visitId, inside.visitId);
  // Next bar completes fully outside (7319.5-7320.5): visit over.
  const out = run(DEC6, [7250, 7262, 7280, 7300, 7312, 7320], 7320, { previousLocation: stepOut, snapshotTime: snapAfter(6) });
  assert.equal(out.alarm, false);
  assert.equal(out.visitId, null);
  // Literal live-price rule (reference): it would have ended at once.
  const live = run(DEC6, [7250, 7262, 7280, 7300, 7312], 7320, { previousLocation: inside, snapshotTime: snapAfter(5, 3), midlineEndRule: "LIVE_PRICE" });
  assert.equal(live.alarm, false);
});

test("26A midline: a 10m wick never STARTS a visit", () => {
  const away = run(DEC6, [7322.5, 7322, 7322], 7322);
  assert.equal(away.alarm, false);
  // Last completed bar wicked back into the band, live price outside: still AWAY.
  // Gap between the two reading areas is 7318 - 7324.25.
  const b = bars([7322.5, 7322, 7322]);
  b[2] = { ...b[2], low: 7316, close: 7322 };
  const wick = run(DEC6, null, 7322, { bars: b, previousLocation: away, snapshotTime: snapAfter(3, 2) });
  assert.equal(wick.alarm, false);
  assert.equal(wick.nearestBelow.midline, 7288);
  assert.equal(wick.nearestAbove.midline, 7354.25);
});

test("26A midline: hand-off at the halfway line -> new visit for the neighbour with handoffFrom", () => {
  const first = run(CLOSE, [7290, 7300, 7310, 7318], 7320);
  assert.equal(first.zones.length, 1);
  assert.equal(first.zones[0].midline, 7300);
  const next = run(CLOSE, [7290, 7300, 7310, 7318, 7323], 7330, { previousLocation: first, snapshotTime: snapAfter(5) });
  assert.equal(next.zones.length, 1);
  assert.equal(next.zones[0].midline, 7350);
  assert.notEqual(next.visitId, first.visitId);
  assert.equal(next.handoffFrom.zoneId, first.zones[0].id);
  assert.equal(next.handoffFrom.neighbour, true);
  assert.ok(next.reasonCodes.includes("ENGINE26A_HANDOFF_AT_HALFWAY"));
});

test("26A midline: overlap pair -> only one zone active at a time", () => {
  for (const p of [7600, 7610, 7610.31, 7611, 7620]) {
    const out = run(OVERLAP, [7560, 7580, 7600], p);
    assert.equal(out.zones.length, 1, `price ${p}`);
  }
});

test("adapter: switch OFF -> 26B inventory has no trading edges (P1 unchanged); alarm block carries geometry for Engine 3", () => {
  const loc = run(DEC6, [7250, 7262, 7280, 7290], 7290, { midlineZones: false });
  const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(DEC6), snapshotTime: snapAfter(4) });
  assert.equal(legacy.engine26GeometryHandoff.approvedNegotiatedZoneInventory[0].tradeZone, undefined);
  assert.equal(legacy.engine26LocationCandidate.entryZone.tradeZone, undefined);
  assert.equal(legacy.engine26LocationCandidate.locationAlarm.midlineZones, false);
  assert.equal(legacy.engine26LocationCandidate.locationAlarm.atZone.tradeZone.low, 7268);
  assert.equal(legacy.engine26LocationCandidate.locationAlarm.midlineShadow.shadowOnly, true);
});

function pipeline(direction, legacy) {
  return buildEngine26BPipeline({
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    permission: {
      paper: {
        allowed: true,
        paperAllowed: true,
        locked: true,
        direction,
        candidateId: legacy.engine26LocationCandidate.candidateId,
        zoneId: legacy.engine26LocationCandidate.zoneId,
      },
    },
    engine26LocationCandidate: legacy.engine26LocationCandidate,
    engine26GeometryHandoff: legacy.engine26GeometryHandoff,
  });
}

test("26B targets and stop are IDENTICAL with the switch on or off (owner Dec 7 16:44: P1 stays on the drawn edge)", () => {
  const cases = [
    { zones: DEC6, closes: [7250, 7262, 7280, 7290], price: 7290 },                 // gap 66.25: P1 = drawn edge 7335.25
    { zones: [{ lo: 7268, hi: 7308 }, { lo: 7400, hi: 7420 }], closes: [7250, 7262, 7280, 7290], price: 7290 }, // gap 122 > 80: wide-gap 80%
    { zones: OVERLAP, closes: [7560, 7580, 7600], price: 7600 },                   // drawn overlap pair
  ];
  for (const c of cases) {
    for (const dir of ["LONG", "SHORT"]) {
      const out = {};
      for (const on of [false, true]) {
        const loc = run(c.zones, c.closes, c.price, { midlineZones: on });
        const legacy = toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(c.zones), snapshotTime: snapAfter(c.closes.length) });
        // 26B never sees the ±20 / ±30 numbers.
        assert.equal(legacy.engine26LocationCandidate.entryZone?.tradeZone, undefined);
        assert.equal(legacy.engine26GeometryHandoff.approvedNegotiatedZoneInventory.some((z) => z.tradeZone), false);
        const g = pipeline(dir, legacy);
        out[on] = g && {
          stop: g.proposedStopPrice,
          entry: g.proposedEntryPrice,
          p1: g.target1Price,
          p2: g.target2Price,
          p3: g.target3Price,
          wide: g.wideGapTarget1Applied ?? null,
          target: [g.targetStopGeometry?.targetZone?.low ?? null, g.targetStopGeometry?.targetZone?.high ?? null],
        };
      }
      assert.deepEqual(out[true], out[false], `${dir} ${JSON.stringify(c.zones)}`);
    }
  }
  // Spot check: drawn near edge and the 80-pt wide gap still apply.
  const loc = run(DEC6, [7250, 7262, 7280, 7290], 7290);
  const g = pipeline("LONG", toLegacyEngine26A({ location: loc, inventory: normalizeOwnerZones(DEC6), snapshotTime: snapAfter(4) }));
  assert.equal(g.target1Price, 7335.25);
  assert.equal(WIDE_GAP_MIDLINE_POINTS, 80);
});

test("adapter: HELD_LAST_10M_BAR_IN_READ_BAND shows as NEAR_ZONE on the alarm (Engine 3 Lead, Dec 7)", () => {
  const inside = run(DEC6, [7250, 7262, 7280, 7300, 7312], 7314);
  const held = run(DEC6, [7250, 7262, 7280, 7300, 7312], 7320, { previousLocation: inside, snapshotTime: snapAfter(5, 3) });
  assert.equal(held.state, "HELD_LAST_10M_BAR_IN_READ_BAND");
  const legacy = toLegacyEngine26A({ location: held, inventory: normalizeOwnerZones(DEC6), snapshotTime: snapAfter(5, 3) });
  assert.equal(legacy.engine26LocationCandidate.locationAlarm.state, "NEAR_ZONE");
  assert.equal(legacy.engine26LocationCandidate.locationAlarm.atZone.source, "HELD_LAST_10M_BAR_IN_READ_BAND");
  assert.equal(legacy.engine26LocationCandidate.active, true);
});
