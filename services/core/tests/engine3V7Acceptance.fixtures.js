// Engine 3 v7 midline ACCEPTANCE fixtures. SYNTHETIC ONLY: hand-made 10m bar shapes (expanded to 1m with from10m) that
// copy the SHAPE of the owner's Dec 7 2026 miss (price held above the midline all day without testing it; sellers
// rejected the zone top). Round, invented prices; no Replay snapshot, no licensed bars.
import { az, from10m } from "./engine3V7.fixtures.js";

export const ZACC = { low: 7186, high: 7226, midline: 7206 };
const q = (p, w = 1) => ({ o: p, h: p + w, l: p - w, c: p, m: p + w / 2 });

// Dec 7 shape: approach from above (07:00-07:50 above the zone + buffer), drop into the top half at 08:00, then 10m
// closes 7,214-7,224 (all above the midline band, lows >= 7,213: the midline band 7,200-7,212 is never touched), the
// sellers rejecting the zone top 7,226 again and again (wicks to 7,227-7,228, closes back under it).
// tail(i) = extra 10m bars after the base (array of specs), e.g. a close below / a held break below.
export function dec7({ tail = [], hold = 12, start = "07:00" } = {}) {
  const t0 = az("2026-12-07", start);
  const s = [];
  for (let i = 0; i < 6; i++) s.push(q(7250, 1.5));                               // 07:00-07:50 above the zone + buffer (7,232)
  s.push({ o: 7250, h: 7250.5, l: 7219, c: 7221, m: 7232 });                       // 08:00 drop into the top half
  const body = [
    { o: 7221, h: 7227.5, l: 7218, c: 7222, m: 7224, hiMin: 3 },                    // top rejection
    { o: 7222, h: 7224, l: 7215, c: 7216.5, m: 7219 },
    { o: 7216.5, h: 7222, l: 7214, c: 7220.5, m: 7217 },
    { o: 7220.5, h: 7227.75, l: 7219, c: 7223, m: 7225, hiMin: 4 },                 // top rejection
    { o: 7223, h: 7224, l: 7215.5, c: 7217, m: 7220 },
    { o: 7217, h: 7221, l: 7213.5, c: 7219.5, m: 7216 },
    { o: 7219.5, h: 7228, l: 7218.5, c: 7222.5, m: 7225, hiMin: 4 },                // top rejection
    { o: 7222.5, h: 7223.5, l: 7215, c: 7216, m: 7219 },
    { o: 7216, h: 7220, l: 7213.25, c: 7218, m: 7215 },
    { o: 7218, h: 7227.5, l: 7217, c: 7221, m: 7224, hiMin: 3 },                    // top rejection
    { o: 7221, h: 7222, l: 7214, c: 7215, m: 7218 },
    { o: 7215, h: 7219, l: 7213, c: 7217, m: 7214.5 },
  ].slice(0, hold);
  s.push(...body, ...tail);
  return { t0, b1: from10m(t0, s) };
}
// Tail pieces. closeBelow: one 10m close below the midline band (7,203.5), then back above (7,215).
export const closeBelowThenBack = [
  { o: 7217, h: 7218, l: 7202, c: 7203.5, m: 7209 },
  { o: 7203.5, h: 7216, l: 7203, c: 7215, m: 7210 },
  { o: 7215, h: 7218, l: 7213.5, c: 7216, m: 7215 },
];
// heldBreakBelow: a 10m close below the band, the next 10m close also below = held break: sellers take the midline.
export const heldBreakBelow = [
  { o: 7217, h: 7218, l: 7202, c: 7203.5, m: 7209 },
  { o: 7203.5, h: 7205, l: 7196, c: 7198, m: 7200 },
  { o: 7198, h: 7200, l: 7193, c: 7195, m: 7196.5 },
  { o: 7195, h: 7197, l: 7192, c: 7194, m: 7195 },
];

// --- Fix 2 (owner Dec 7 19:56 AZ, Sentinel #680 finding 3): acceptance call only while price is INSIDE the drawn zone. ---
// The approach buffer above the top (approach from above): 7,226-7,232 (15% of 40 = 6 pts).
// intoBufferAbove: after the base, three 10m bars up into the buffer (closes 7,229-7,230, lows above the top), then back
// inside the zone (closes 7,217-7,219).
export const intoBufferAbove = [
  { o: 7217, h: 7230.5, l: 7216.5, c: 7229.5, m: 7224 },
  { o: 7229.5, h: 7231, l: 7227, c: 7230, m: 7229 },
  { o: 7230, h: 7231, l: 7227.5, c: 7229, m: 7230 },
  { o: 7229, h: 7229.5, l: 7216.5, c: 7218, m: 7222 },
  { o: 7218, h: 7221, l: 7216, c: 7219, m: 7218 },
  { o: 7219, h: 7221, l: 7216.5, c: 7217.5, m: 7219 },
];
// bufferOwner: approach from above, then the buyers' 6 closes all IN THE BUFFER (above the zone top, never inside the
// zone), then down inside the zone. Acceptance owns the midline in the buffer; the call may only come inside.
export function bufferOwner() {
  const t0 = az("2026-12-07", "07:00");
  const s = [];
  for (let i = 0; i < 6; i++) s.push(q(7250, 1.5));                               // 07:00-07:50 above the zone + buffer
  s.push({ o: 7250, h: 7250.5, l: 7228.5, c: 7230, m: 7238 });                     // 08:00 down into the buffer
  for (let i = 0; i < 8; i++) s.push({ o: 7230, h: 7231.5, l: 7227.5, c: i % 2 ? 7230 : 7229, m: 7229.5 }); // 08:10-09:20 buffer
  s.push({ o: 7229, h: 7229.5, l: 7217, c: 7219, m: 7222 });                       // 09:30 back inside the zone
  for (let i = 0; i < 5; i++) s.push({ o: 7219, h: 7222, l: 7216.5, c: i % 2 ? 7218 : 7220, m: 7219 });
  return { t0, b1: from10m(t0, s) };
}
// exitAndBack: after the base, a 10m close above the zone + buffer (7,240 > 7,232), then back inside: a new episode
// (the acceptance run restarts, no owner until 6 new closes).
export const exitAndBack = [
  { o: 7217, h: 7241, l: 7216.5, c: 7240, m: 7230 },
  { o: 7240, h: 7241, l: 7238, c: 7239, m: 7240 },
  { o: 7239, h: 7239.5, l: 7218, c: 7220, m: 7228 },
  { o: 7220, h: 7223, l: 7216, c: 7218, m: 7219 },
  { o: 7218, h: 7222, l: 7215.5, c: 7219, m: 7218 },
];
// sellersDefendMidline: after the base (buyers own by acceptance, LONG held), price sinks to the midline and the
// sellers defend it from below three times on 10m (closes 7,205.6-7,205.8: at/under the midline, within the hold band,
// so the buyers' acceptance run is not broken) = the sellers' 10m defended-test bias.
export const sellersDefendMidline = [
  { o: 7217, h: 7218, l: 7205.5, c: 7205.8, m: 7210 },
  { o: 7205.8, h: 7206.25, l: 7203, c: 7205.7, m: 7204.5, hiMin: 2 },
  { o: 7205.7, h: 7206.25, l: 7203, c: 7205.6, m: 7204.5, hiMin: 2 },
  { o: 7205.6, h: 7206.25, l: 7203, c: 7205.7, m: 7204.5, hiMin: 2 },
  { o: 7205.7, h: 7206.25, l: 7203, c: 7205.6, m: 7204.5, hiMin: 2 },
];
// Dec 6 23:26-like (shape only): the Dec 7 shape moved up 82 pts to a 7,268-7,308 zone (midline 7,288) and mirrored:
// approach from below, the sellers hold 10m closes 7,271-7,279 below the midline, the buyers reject the zone bottom.
// The SHORT acceptance price sits 3-11 pts above the zone bottom: INSIDE the drawn zone.
export const ZDEC6 = { low: 7268, high: 7308, midline: 7288 };
export function dec6Bottom({ tail = [] } = {}) {
  const fx = dec7({ tail });
  const up = fx.b1.map((b) => ({ ...b, open: b.open + 82, high: b.high + 82, low: b.low + 82, close: b.close + 82 }));
  return { t0: fx.t0, b1: up.map((b) => ({ ...b, open: 2 * ZDEC6.midline - b.open, high: 2 * ZDEC6.midline - b.low, low: 2 * ZDEC6.midline - b.high, close: 2 * ZDEC6.midline - b.close })) };
}
// sessionGap: the Dec 7 shape from 13:00 AZ (buyers own by acceptance from the 15:00 close), the CME maintenance
// break (no bars 15:00-16:00 AZ), then the new session from 16:00 with closes still above the midline. The visit ends on
// the session gap; the new visit's acceptance run starts again from the 16:00 bars (no owner until 6 new closes).
export function sessionGap() {
  const fx = dec7({ start: "13:00", tail: Array.from({ length: 8 }, (_, i) => ({ o: 7217, h: 7221, l: 7213.5, c: i % 2 ? 7218 : 7217, m: 7215 })) });
  const lo = az("2026-12-07", "15:00") / 1000, hi = az("2026-12-07", "16:00") / 1000;
  return { t0: fx.t0, b1: fx.b1.filter((b) => b.time < lo || b.time >= hi) };
}
