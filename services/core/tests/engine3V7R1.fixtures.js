// Engine 3 v7 R1 test fixtures. SYNTHETIC ONLY: made-up bars shaped from sanitized descriptions
// (Engine 3D #446 test list, Reader study PR #517, PATTERN_LIBRARY Case 003 watch, the owner's
// Dec 2 Submicro card numbers as published on the card). No Replay snapshot, no licensed bars.
import { series, from10m, quiet, ramp, az } from "./engine3V7.fixtures.js";

export const ZB = { low: 7000, high: 7040, midline: 7020 };

// Powerful initial move up through the zone, no pullback: slow below, a fast drive in from below,
// then higher lows + higher closes held above the midline inside the zone (Engine 3D: "caught with no pullback").
export function powerfulMoveUp() {
  const t0 = az("2026-11-04", "05:00");
  const s = [...quiet(6985, 120, 0.75)];                                  // 05:00-06:59 well below (band 6994)
  s.push(...ramp(6987, 7016, 8).map((c) => ({ c, w: 0.4 })));           // 07:00-07:07 fast drive in from below
  s.push(...ramp(7017, 7033, 22).map((c) => ({ c, w: 0.25 })));          // 07:08-07:29 HL + HC above the midline, inside
  s.push(...quiet(7033, 10, 0.4));                                       // 07:30-07:39
  return { t0, b1: series(t0, 6985, s) };
}
// Fast arrival down into the midline, violent rejection back up and hold (no SHORT may come of it).
export function fastArrivalRejected() {
  const t0 = az("2026-11-04", "05:00");
  const s = [...quiet(7062, 120, 0.75)];                                 // above the zone (band 7046)
  s.push(...ramp(7058, 7024, 8).map((c) => ({ c, w: 0.5 })));            // 07:00-07:07 fast run down
  s.push({ c: 7019, l: 7017.5 }, { o: 7019, c: 7027, l: 7018.5 });       // 07:08 wick through the midline, 07:09 back up
  s.push(...ramp(7027.5, 7031, 12).map((c) => ({ c, w: 0.4 })));         // 07:10-07:21 holds above
  return { t0, b1: series(t0, 7062, s) };
}
// Midline consolidation: arrival from above, then an hour of two-sided trade around the midline
// (both sides reject it, no net progress).
export function midlineConsolidation() {
  const t0 = az("2026-11-04", "05:00");
  const s = [...quiet(7055, 120, 0.75)];                                 // 05:00-06:59 above (band 7046)
  s.push(...ramp(7052, 7024, 8).map((c) => ({ c, w: 0.5 })));            // 07:00-07:07 into the zone
  for (let i = 0; i < 60; i++) s.push(i % 2 ? { c: 7021.75, l: 7018.75, h: 7022.5 } : { c: 7018.25, h: 7021.25, l: 7017.5 }); // 07:08-08:07
  return { t0, b1: series(t0, 7055, s) };
}
// A sweep below the bottom edge (wick out, close back inside), then buyers take control (fresh qualification).
export function sweepThenLong() {
  const t0 = az("2026-11-04", "06:00");
  const specs = [];
  for (let i = 0; i < 4; i++) specs.push({ o: 7024, h: 7025.5, l: 7022.5, c: 7024, m: 7024.5 });    // inside, above the midline
  specs.push({ o: 7024, h: 7024.5, l: 7012, c: 7013, m: 7018 }, { o: 7013, h: 7014, l: 7005, c: 7006, m: 7009 });
  specs.push({ o: 7006, h: 7008, l: 6996, c: 7004, m: 7003, loMin: 3 });  // sweep: 5m wicks to 6,996, closes back inside
  specs.push({ o: 7004, h: 7010, l: 7003.5, c: 7009.5, m: 7007 }, { o: 7009.5, h: 7015, l: 7009, c: 7014.5, m: 7012 },
    { o: 7014.5, h: 7020, l: 7014, c: 7019.5, m: 7017 }, { o: 7019.5, h: 7025, l: 7019, c: 7024.5, m: 7022 }, { o: 7024.5, h: 7028, l: 7024, c: 7027.5, m: 7026 });
  return { t0, b1: from10m(t0, specs, 0.5) };
}

// Nov 30 P3 (owner A++, Reader study): three midline pullbacks that held, zone 7,295.75-7,334.50.
// 05:00 low 7,319.75 (near), 06:30 low 7,320.25 (near), 08:30 wick through to 7,314.50 (exact).
// SHAPES ASSUMED around the sanitized lows/closes; price leaves above the band between them.
export const NOV30Z = { low: 7295.75, high: 7334.5, midline: 7315.125 };
export function nov30ThreePullbacks() {
  const t0 = az("2026-11-30", "04:00");
  const q = (p) => ({ o: p, h: p + 1.5, l: p - 1.5, c: p, m: p + 0.5 });
  const specs = [q(7350), q(7350), q(7350), q(7350)];                                   // 04:00-04:30 above
  specs.push({ o: 7350, h: 7350.5, l: 7337.5, c: 7338, m: 7344 }, { o: 7338, h: 7338.5, l: 7329.5, c: 7330, m: 7334 }); // 04:40-04:50 slow in
  specs.push({ o: 7330, h: 7331, l: 7319.75, c: 7324, m: 7322, loMin: 8 });            // 05:00 pullback held (near)
  specs.push({ o: 7324, h: 7330, l: 7323.5, c: 7329.5, m: 7327.5, w: 0.25 });          // 05:10 response
  specs.push({ o: 7329.5, h: 7335, l: 7329, c: 7334.5, m: 7332 }, { o: 7334.5, h: 7345, l: 7334, c: 7344, m: 7338 });
  specs.push(q(7350), q(7350), q(7350));                                               // 05:40-06:00 above
  specs.push({ o: 7350, h: 7350.5, l: 7337.5, c: 7338, m: 7344 }, { o: 7338, h: 7338.5, l: 7328.5, c: 7329, m: 7333 }); // 06:10-06:20
  specs.push({ o: 7329, h: 7330, l: 7320.25, c: 7324.5, m: 7322.5, loMin: 7 });        // 06:30 pullback held (near)
  specs.push({ o: 7324.5, h: 7331, l: 7324, c: 7330.5, m: 7328, w: 0.25 });            // 06:40 response
  specs.push({ o: 7330.5, h: 7334, l: 7330, c: 7333.5, m: 7332 }, { o: 7333.5, h: 7342, l: 7333, c: 7341.5, m: 7337 });
  specs.push({ o: 7341.5, h: 7353, l: 7341, c: 7352, m: 7346 }, q(7355), q(7355), q(7355), q(7355), q(7355)); // 07:10-08:00 above
  specs.push({ o: 7355, h: 7355.5, l: 7341.5, c: 7342, m: 7348 }, { o: 7342, h: 7342.5, l: 7332.5, c: 7333, m: 7337 }); // 08:10-08:20
  specs.push({ o: 7333, h: 7339.5, l: 7314.5, c: 7339, m: 7322, loMin: 3, v: 3000 });  // 08:30 wick through the midline (exact), high volume
  specs.push({ o: 7339, h: 7340.25, l: 7338.75, c: 7340.25, m: 7340, w: 0.25 });       // 08:40 grind (entry ~7,338.75)
  specs.push({ o: 7340.25, h: 7350, l: 7340, c: 7349, m: 7344 });                     // 08:50 leaves
  return { t0, b1: from10m(t0, specs) };
}

// Defense quality fixtures (10m bars): buyers defend 7,420.25 three times (Case 002 shape), bounces
// ~12 -> 10.5 -> 5.5 with lower highs, then a 4th test; and a strong version (bounces hold / grow).
export function defenseBars({ weakening = true } = {}) {
  const t = Date.parse("2026-12-02T18:00:00Z"), M10 = 10 * 60000;
  const b = (i, o, h, l, c) => ({ startMs: t + i * M10, closeTimeMs: t + (i + 1) * M10, open: o, high: h, low: l, close: c, volume: 1000 });
  const L = 7420.25;
  const peaks = weakening ? [7432.25, 7430.75, 7425.75] : [7432.25, 7432.5, 7434.5];
  const out = [b(0, 7428, 7429, 7426, 7427)];
  let i = 1;
  for (const pk of peaks) {
    out.push(b(i++, 7425, 7425.5, L - 0.25, L + 1));     // a test from above, held (close back above)
    out.push(b(i++, L + 1, pk, L + 0.75, pk - 0.5));      // the bounce
    out.push(b(i++, pk - 0.5, pk - 0.25, L + 3, L + 3.5)); // back down toward the level
  }
  out.push(b(i++, L + 3.5, L + 4, L - 0.25, L + 1));      // 4th test, held
  return out;
}

// Tonight's Engine 22 Submicro card (owner 12/02, numbers as published on the card): W4 expanded flat,
// C down from B 7,438.25 (A 7,428.25 -> 7,380.50). In the in-process shape v7 reads.
export const CARD_ZONE = { low: 7325.25, high: 7378.5, midline: 7351.875 };
// The card as built carries no publish time on w4BHigh. `bPublishFromUtc` adds one (the owner entered the B at
// 10:25 AZ = 17:25Z on Dec 2), for tests that need the B known from a real publish time (Sentinel #536 finding 1).
export const CARD_B_PUBLISHED_UTC = "2026-12-02T17:25:00Z";
export function cardWaveStrategy({ bPublishFromUtc = null } = {}) {
  return { currentWavelength: { ownerNov29LowerDegree: { submicro: {
    stage: "W4_DOWN_DEVELOPING", activeWave: "W4", direction: "DOWN", w4ActiveSubwave: "C", w4CDown: true,
    levels: [{ key: "r236", ratio: 0.236, price: 7380 }, { key: "r382", ratio: 0.382, price: 7350 }, { key: "r500", ratio: 0.5, price: 7326 }, { key: "r618", ratio: 0.618, price: 7301.75 }],
    earlyWarning: 7359.25, hardFloor: { price: 7340.5 }, w4FirstLow: { price: 7380.5 },
    w4BHigh: { price: 7438.25, dateAz: "2026-12-02", timeAz: "06:30", ...(bPublishFromUtc ? { publishFromUtc: bPublishFromUtc } : {}) },
    scenarios: {
      decider: { rules: [{ id: "CLOSE_ABOVE_FLAT_B_MAX", price: 7457.75 }, { id: "CLOSE_BELOW_W1_HIGH", price: 7340.5 }] },
      w4AbcBuilding: { cTargets: { status: "C_DOWN_FROM_OWNER_B", fibMethod: "W4_C_DOWN_B_HIGH_MINUS_A_LENGTH_TIMES_RATIO",
        levels: [{ key: "c1000", ratio: 1, price: 7390.5 }, { key: "c1272", ratio: 1.272, price: 7377.5 }, { key: "c1618", ratio: 1.618, price: 7361 }, { key: "c2000", ratio: 2, price: 7342.75 }],
        confluence: [{ price: 7350, label: "W4 0.382" }, { price: 7359.25, label: "Owner early warning" }, { price: 7378.5, label: "Engine 26 zone top (12/02)" }] } },
    },
  } } } };
}
