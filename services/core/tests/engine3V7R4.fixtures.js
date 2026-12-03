// Engine 3 v7 R4 fixtures. SYNTHETIC ONLY: made-up 10m bar shapes (expanded to 1m with from10m) that copy the
// SHAPE of three owner misses as described in sanitized Zone Lab comments (#446) and the owner's own words.
// Prices are rounded, chosen by hand; no Replay snapshot, no licensed bars.
//   A  Dec 3 ~04:30-05:20: 10m break below the midline held by the next 10m bar, then ONE 5m close above it.
//   B  Dec 2 ~16:40-17:20: approach from above into a fib siren band at the zone top, C-low poke, reclaim.
//   C  Dec 3 ~05:00-07:10: bottom sweep closing back inside, climb above the midline, 3 sellers' rejections of
//      the top, pullback to the midline that holds, then the 2nd candle.
import { az, from10m } from "./engine3V7.fixtures.js";

// Lower zone of Dec 2-3 (an owner zone; geometry only).
export const ZR4 = { low: 7325.25, high: 7378.5, midline: 7351.875 };
const q = (p, w = 1) => ({ o: p, h: p + w, l: p - w, c: p, m: p + w / 2 });

// ---- A: SHORT kept through a single 5m close above the midline ----
// backAcross: the 04:50 10m bar closes back ABOVE the midline band instead (the held break ends there).
// holdClose: the 04:40 10m close (default 7,350.75: beyond the hold band; 7,351.5 = inside the band = not held).
export function caseA({ backAcross = false, holdClose = 7350.75 } = {}) {
  const t0 = az("2026-12-03", "02:00");
  const s = [];
  for (let i = 0; i < 12; i++) s.push(q(7392));                                  // 02:00-03:50 above the zone + buffer
  s.push({ o: 7392, h: 7392.5, l: 7371.5, c: 7372, m: 7382 });                     // 04:00 into the top half
  s.push({ o: 7372, h: 7374, l: 7360, c: 7362, m: 7366 });                         // 04:10
  s.push({ o: 7362, h: 7365, l: 7356, c: 7358, m: 7360 });                         // 04:20 still above the midline
  s.push({ o: 7358, h: 7359, l: 7341, c: 7343.75, m: 7350 });                      // 04:30 10m close below the band (break)
  s.push({ o: 7343.75, h: Math.max(7351.25, holdClose + 0.25), l: 7342, c: holdClose, m: 7348, hiMin: 8 }); // 04:40 retest, closes below: held (confirmed 04:50)
  s.push(backAcross
    ? { o: 7350.75, h: 7357, l: 7350, c: 7356.5, m: 7353.5, hiMin: 8 }             // 04:50 variant: the 10m closes back above the band
    : { o: 7350.75, h: 7355, l: 7341.5, c: 7342.5, m: 7353.5, hiMin: 3 });         // 04:50 5m closes 7,353.50 (1.6 above), 10m closes below
  s.push({ o: 7342.5, h: 7343, l: 7330, c: 7331, m: 7336 });                       // 05:00 the drop
  s.push({ o: 7331, h: 7333, l: 7318, c: 7327, m: 7322, loMin: 4 });               // 05:10 zone bottom (first target)
  s.push(q(7327, 0.75), q(7327, 0.75));                                            // 05:20-05:30
  return { t0, b1: from10m(t0, s) };
}

// ---- B: fib siren band 7,377.5-7,380.5 at the zone top (approach from above; floor 7,374.5) ----
// B1: price sits in the band above the top (edge-hold LONG), the C-low poke closes the 17:00 5m bar under the
// call's anchor but above the band floor, then the 17:05 bar reclaims the top.
// pokeClose: the 17:00 5m close (default 7,376.5: under the call's anchor, above the band floor 7,374.5).
export function caseB1({ pokeClose = 7376.5 } = {}) {
  const t0 = az("2026-12-02", "14:00");
  const s = [];
  for (let i = 0; i < 13; i++) s.push(q(7395, 2.5));                             // 14:00-16:00 above the zone + buffer
  s.push({ o: 7395, h: 7395.5, l: 7380.5, c: 7381.5, m: 7387 });                   // 16:10 fast drop into the band
  s.push({ o: 7381.5, h: 7382.5, l: 7379.25, c: 7380.5, m: 7380 });                // 16:20 sits in the band above the top
  s.push({ o: 7380.5, h: 7382, l: 7379.5, c: 7381, m: 7380.25 });                  // 16:30
  s.push({ o: 7381, h: 7382, l: 7379, c: 7380, m: 7381 });                         // 16:40
  s.push({ o: 7380, h: 7381.5, l: 7378.75, c: 7380.5, m: 7379.5, loMin: 3 });      // 16:50
  s.push({ o: 7380.5, h: 7386, l: Math.min(7375.5, pokeClose - 0.5), c: 7385.75, m: pokeClose, loMin: 3 }); // 17:00 5m closes 7,376.5 (C low 7,375.5), 17:05 reclaims 7,385.75
  s.push({ o: 7385.75, h: 7386.25, l: 7383, c: 7384, m: 7385 });                   // 17:10
  s.push(q(7384.5, 1), q(7384.5, 1));                                              // 17:20-17:30
  return { t0, b1: from10m(t0, s) };
}
// B2: fast drop through the band into the zone top (no call), two-way just under the top (C low 7,375.5), then the
// 17:00 5m bar dips to 7,376.25 and closes back above the zone top = the reclaim GO.
// failClose: the 17:10 5m close (default 7,385: holds above the top; 7,377 = back inside the zone, above the floor).
export function caseB2({ failClose = null } = {}) {
  const t0 = az("2026-12-02", "14:00");
  const s = [];
  for (let i = 0; i < 14; i++) s.push(q(7395, 2.5));                             // 14:00-16:10 above the zone + buffer
  s.push({ o: 7394, h: 7394.5, l: 7377.25, c: 7378, m: 7385 });                    // 16:20 fast drop into the zone top
  s.push({ o: 7378, h: 7378.4, l: 7376.5, c: 7377.75, m: 7377.5, w: 0.5 });        // 16:30 two-way under the top
  s.push({ o: 7377.75, h: 7378.4, l: 7375.5, c: 7378, m: 7376.5, loMin: 4, w: 0.5 }); // 16:40 C low 7,375.5
  s.push({ o: 7378, h: 7378.4, l: 7376.25, c: 7377.75, m: 7377, w: 0.5 });         // 16:50
  s.push({ o: 7377.75, h: 7386, l: 7376.25, c: 7385, m: 7385.75, loMin: 0 });      // 17:00 5m dips to 7,376.25, closes 7,385.75 (reclaim)
  s.push(failClose === null ? { o: 7385, h: 7386.25, l: 7383.5, c: 7384.5, m: 7385 }   // 17:10
    : { o: 7385, h: 7386.25, l: failClose - 0.5, c: failClose + 1, m: failClose, loMin: 4 }); // 17:10 variant: 5m closes back inside the zone
  s.push(q(7384.5, 1), q(7384.5, 1));                                              // 17:20-17:30
  return { t0, b1: from10m(t0, s) };
}
// Engine 22 fib feed (normalized interface): C leg DOWN, targets at 7,380.5 (1.0) and 7,377.5 (1.272).
export const fibB = (now, mirror = false, mid = ZR4.midline) => ({
  engine22Fib: { asOfMs: now, legDirection: mirror ? "UP" : "DOWN", wave: "C",
    targets: [{ ratio: 1, price: mirror ? 2 * mid - 7380.5 : 7380.5 }, { ratio: 1.272, price: mirror ? 2 * mid - 7377.5 : 7377.5 }], refs: [], kills: [] },
});

// ---- C: bottom sweep, climb, 3 sellers' rejections of the top, midline pullback that holds, 2nd candle ----
// tail: number of flat 10m bars at 7,366 after 06:50 (above the midline, never touching the top).
export function caseC({ tail = 2 } = {}) {
  const t0 = az("2026-12-03", "02:00");
  const s = [];
  for (let i = 0; i < 18; i++) s.push(q(7335, 0.75));                            // 02:00-04:50 bottom half, quiet
  s.push({ o: 7335, h: 7335.5, l: 7316, c: 7330, m: 7321, loMin: 4 });             // 05:00 sweep of 7,325.25, 10m closes back inside
  s.push({ o: 7330, h: 7342.5, l: 7329.5, c: 7342, m: 7336 });                     // 05:10 climb
  s.push({ o: 7342, h: 7356.5, l: 7341.5, c: 7356, m: 7350 });                     // 05:20 10m close above the midline band
  s.push({ o: 7356, h: 7362, l: 7355.5, c: 7361, m: 7359 });                       // 05:30 away from the midline band
  s.push({ o: 7361, h: 7368.5, l: 7360.5, c: 7368, m: 7365 });                     // 05:40
  s.push({ o: 7368, h: 7378.75, l: 7367.5, c: 7371, m: 7374, hiMin: 3 });          // 05:50 top test 1 (sellers)
  s.push({ o: 7371, h: 7378.75, l: 7368, c: 7370, m: 7374, hiMin: 7 });            // 06:00 top test 2
  s.push({ o: 7370, h: 7379, l: 7368.5, c: 7369, m: 7375, hiMin: 2 });             // 06:10 top test 3
  s.push({ o: 7369, h: 7369.5, l: 7361.5, c: 7362, m: 7366 });                     // 06:20 pullback starts
  s.push({ o: 7362, h: 7362.5, l: 7353.5, c: 7357.5, m: 7355, loMin: 6 });         // 06:30 pullback into the midline band, holds above
  s.push({ o: 7357.5, h: 7364, l: 7357, c: 7363.5, m: 7360 });                     // 06:40 1st trade candle
  s.push({ o: 7363.5, h: 7366.5, l: 7363, c: 7366, m: 7365 });                     // 06:50 2nd candle (the owner's entry candle)
  for (let i = 0; i < tail; i++) s.push(q(7366, 0.75));                          // 07:00-... flat above the midline
  return { t0, b1: from10m(t0, s) };
}
