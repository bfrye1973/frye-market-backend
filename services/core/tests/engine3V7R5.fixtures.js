// Engine 3 v7 R5 fixtures (read order + generic confluence). SYNTHETIC ONLY: hand-made 10m bar shapes (expanded to
// 1m with from10m) copying the SHAPE of the Dec 3 evening drop described by the owner (19:35-20:30 AZ), a hand-made
// Engine 22 Submicro card of the same SHAPE as the dashboard card (W2 DOWN developing, retracement of W1), and a
// hand-made Engine 18 zone-feed record. No Replay snapshot, no licensed bars.
import { az, from10m } from "./engine3V7.fixtures.js";

// Lower owner zone of Dec 3 evening (geometry only): buffer = max(15% x 39, 2) = 5.85.
export const Z5 = { low: 7325.25, high: 7364.25, midline: 7344.75 };
export const MID5 = Z5.midline;
const q = (p, w = 1) => ({ o: p, h: p + w, l: p - w, c: p, m: p + w / 2 });
const mir = (p) => Math.round((2 * MID5 - p) * 100) / 100;

// ---- the drop into the zone top at the W2 0.618, then hold / reclaim ----
// variant: "reclaim" (default) = the 20:00 5m bar dips into the band and closes back above the zone top;
//          "kill" = the 19:50 10m bar closes below the W2 invalidation 7,318 (count killed), then a reclaim attempt;
//          "midline" = the 19:50 10m closes through the top band, the 20:00 10m bar wicks through the midline to 7,341.5
//                      and closes back above it (7,349), then follow-through.
export function dec3Evening({ variant = "reclaim" } = {}) {
  const t0 = az("2026-12-03", "17:00");
  const s = [];
  for (let i = 0; i < 15; i++) s.push(q(7398, 1.5));                              // 17:00-19:20 above the zone + buffer
  s.push({ o: 7398, h: 7398.5, l: 7372, c: 7374, m: 7386 });                         // 19:30 fast drop
  if (variant === "kill") {
    s.push({ o: 7374, h: 7375, l: 7338, c: 7340, m: 7355 });                         // 19:40 straight through the zone top
    s.push({ o: 7340, h: 7341, l: 7312, c: 7315, m: 7325, loMin: 8 });               // 19:50 10m close 7,315 < 7,318: W2 count killed
    s.push({ o: 7315, h: 7369, l: 7314.5, c: 7367, m: 7340 });                       // 20:00 snap back above the top
    s.push(q(7367, 1), q(7367, 1), q(7367, 1));
  } else if (variant === "midline") {
    s.push({ o: 7374, h: 7375, l: 7360.5, c: 7362, m: 7363, loMin: 4 });             // 19:40 into the top band (0.618 7,361.5)
    s.push({ o: 7362, h: 7362.5, l: 7350, c: 7352, m: 7356 });                       // 19:50 10m close 7,352: through the top band
    s.push({ o: 7352, h: 7352.5, l: 7341.5, c: 7349, m: 7343.5, loMin: 4 });         // 20:00 wicks through the midline (0.786 7,342.5), closes back above
    s.push({ o: 7349, h: 7356, l: 7348.5, c: 7355.5, m: 7352.5 });                   // 20:10 follow-through
    s.push({ o: 7355.5, h: 7360, l: 7355, c: 7359.5, m: 7357.5 });                   // 20:20
    s.push(q(7359.5, 0.75), q(7359.5, 0.75));
  } else {
    s.push({ o: 7374, h: 7375, l: 7360.5, c: 7362, m: 7363, loMin: 4 });             // 19:40 into the top band (0.618 7,361.5 = zone top)
    s.push({ o: 7362, h: 7363.5, l: 7359.25, c: 7362.75, m: 7360.5, w: 0.5 });       // 19:50 holds in the band
    s.push({ o: 7362.75, h: 7369, l: 7360.75, c: 7368, m: 7366.5, loMin: 0 });       // 20:00 5m dips to 7,360.75, closes 7,366.5 above the top (reclaim)
    s.push({ o: 7368, h: 7370, l: 7366.5, c: 7369.5, m: 7369 });                     // 20:10
    s.push(q(7369.5, 1), q(7369.5, 1));                                              // 20:20-20:30
  }
  return { t0, b1: from10m(t0, s) };
}

// ---- Engine 22 Submicro card (shape of currentWavelength.ownerNov29LowerDegree.submicro) ----
// W2 DOWN developing, W1 7,318 (05:15 AZ) -> 7,432 (11:00 AZ); retracement 0.236 7,405 / 0.382 7,388.5 / 0.5 7,375 /
// 0.618 7,361.5 / 0.786 7,342.5; invalid on a 10m close below 7,318. publish: card publish time (UTC ISO) or null.
export function submicroCard({ publish = "2026-12-03T23:19:00Z", mirror = false, wave = "W2", stage = "W2_DOWN_DEVELOPING_NOT_COMPLETE", ownerCountStatus = null } = {}) {
  const p = (x) => (mirror ? mir(x) : x);
  const lv = [[0.236, 7405], [0.382, 7388.5], [0.5, 7375], [0.618, 7361.5], [0.786, 7342.5]]
    .map(([r, x]) => ({ key: `r${Math.round(r * 1000)}`, ratio: r, label: r.toFixed(3), price: p(x), status: "WATCH", touchedAt: null }));
  const card = {
    degree: "submicro", activeWave: wave, direction: mirror ? "UP" : "DOWN", stage: mirror ? stage.replace("DOWN", "UP") : stage,
    parentDegree: "micro", parentWave: "W5", parentLabel: "Micro ⑤",
    w1: { low: { price: p(7318), dateAz: "2026-12-03", timeAz: "05:15" }, high: { price: p(7432), dateAz: "2026-12-03", timeAz: "11:00" }, length: 114 },
    w2Low: null, w2CompletionConfirmed: false, fibMethod: "W2_DOWN_W1_HIGH_MINUS_W1_LENGTH_TIMES_RATIO", levels: lv,
    hardLimit: { price: p(7318), label: "W2 must hold above the W1 start 7318.00" }, killRule: { price: p(7318) }, structuralReference: p(7318),
    completionConfirmed: false, next: { label: "W3 extension from the W2 low once W2 ends" },
    ...(publish ? { publishFromUtc: publish } : {}), ...(ownerCountStatus ? { ownerCountStatus } : {}),
    noExecution: true,
  };
  return { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: card } } };
}

// ---- Engine 18 zone feed (what the snapshot passes as args.engine18Feed) ----
// mid: the midline vote ("UNDEFENDED" = the chart's "mid · BIG · UNDEFENDED"); top / bottom: edge votes.
export function engine18Feed(now, { ageMs = 30000, sizeClass = "BIG", mid = "UNDEFENDED", top = "UNDEFENDED", bottom = "UNDEFENDED", mirror = false, zone = Z5 } = {}) {
  const w = (v) => ({ vote: v, voteWarnings: /FAILING/.test(v) ? ["DEFENSE_FAILING"] : [], sweepsCounted: 0 });
  return { asOfMs: now - ageMs, zoneRead: null,
    negZones: [{ id: `NEG:${zone.low}-${zone.high}`, lo: zone.low, hi: zone.high, mid: zone.midline, sizeClass,
      edges: { mid: { price: zone.midline, ...w(mid) }, high: { price: zone.high, ...w(mirror ? bottom : top) }, low: { price: zone.low, ...w(mirror ? top : bottom) } } }] };
}
