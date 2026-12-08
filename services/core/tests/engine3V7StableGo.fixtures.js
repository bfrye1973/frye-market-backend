// Engine 3 v7 STABLE GO fixtures (rulebook P14, owner Dec 8 2026). SYNTHETIC ONLY: hand-made 10m bar shapes on top of the
// acceptance fixture (engine3V7Acceptance.fixtures.js), copying the SHAPE of the Dec 8 09:38-10:00 AZ miss (acceptance
// LONG inside the zone, pokes 1-4 pts above the top into the approach buffer, then a run above the buffer). Round,
// invented prices; no Replay snapshot, no licensed bars.
import { az, from10m } from "./engine3V7.fixtures.js";
import { dec7, ZACC, bufferOwner } from "./engine3V7Acceptance.fixtures.js";

export { ZACC, bufferOwner };
export const dec7Tail = (tail) => dec7({ tail });
// The base (dec7) ends at 10:10 AZ. Approach from above: zone 7,186-7,226, buffer 20% of 40 = 8 pts -> 7,226-7,234.
// Dec 8 shape tail: 10:10-10:30 pokes into the buffer (closes 7,227-7,229.5), 10:40-11:20 above the buffer
// (7,237-7,247), 11:30-11:50 back into the buffer (closes 7,230-7,231).
export const pokeThenRun = [
  { o: 7217, h: 7228, l: 7216.5, c: 7227, m: 7222 },
  { o: 7227, h: 7230.5, l: 7225, c: 7229.5, m: 7228 },
  { o: 7229.5, h: 7230.5, l: 7227, c: 7228, m: 7229 },
  { o: 7228, h: 7238, l: 7227.5, c: 7237, m: 7232 },
  { o: 7237, h: 7244, l: 7236, c: 7243, m: 7240 },
  { o: 7243, h: 7248, l: 7241, c: 7247, m: 7245 },
  { o: 7247, h: 7248, l: 7244, c: 7245, m: 7246 },
  { o: 7245, h: 7246, l: 7240, c: 7241, m: 7243 },
  { o: 7241, h: 7241.5, l: 7230, c: 7231, m: 7235 },
  { o: 7231, h: 7232.5, l: 7229, c: 7230, m: 7230.5 },
  { o: 7230, h: 7232, l: 7229, c: 7231, m: 7230.5 },
];
export const dec8 = ({ tail = pokeThenRun } = {}) => dec7({ tail });
// A wick below the midline band that closes back above (7,215): never a break.
export const wickBelow = [
  { o: 7217, h: 7219, l: 7195, c: 7215, m: 7205, loMin: 4 },
  { o: 7215, h: 7219, l: 7213.5, c: 7217, m: 7216 },
  { o: 7217, h: 7219, l: 7214, c: 7216, m: 7217 },
];
// Engine 22 Submicro card: W2 DOWN from W1 7,208 -> 7,300 (W1 top 05:00 AZ Dec 7), invalid on a 10m close below 7,208
// (the hard limit sits just above the midline band, so one 10m close at 7,203.5 kills the count without a held break).
export function card({ limit = 7208, mirror = false } = {}) {
  const p = (x) => (mirror ? 2 * ZACC.midline - x : x);
  const lv = [[0.5, 7254], [0.618, 7243], [0.786, 7228]].map(([r, x]) => ({ key: `r${Math.round(r * 1000)}`, ratio: r, label: r.toFixed(3), price: p(x), status: "WATCH", touchedAt: null }));
  const c = { degree: "submicro", activeWave: "W2", direction: mirror ? "UP" : "DOWN", stage: mirror ? "W2_UP_DEVELOPING_NOT_COMPLETE" : "W2_DOWN_DEVELOPING_NOT_COMPLETE",
    w1: { low: { price: p(limit), dateAz: "2026-12-06", timeAz: "20:00" }, high: { price: p(7300), dateAz: "2026-12-07", timeAz: "05:00" }, length: 92 },
    w2Low: null, w2CompletionConfirmed: false, levels: lv, hardLimit: { price: p(limit), label: "W2 must hold" }, killRule: { price: p(limit) }, structuralReference: p(limit),
    completionConfirmed: false, publishFromUtc: "2026-12-07T12:00:00Z", noExecution: true };
  return { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: c } } };
}
export { az, from10m };
