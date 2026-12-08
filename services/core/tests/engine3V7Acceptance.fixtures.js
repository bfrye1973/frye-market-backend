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
export function dec7({ tail = [], hold = 12 } = {}) {
  const t0 = az("2026-12-07", "07:00");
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
