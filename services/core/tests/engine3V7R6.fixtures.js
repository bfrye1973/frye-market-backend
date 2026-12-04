// Engine 3 v7 R6 fixtures. SYNTHETIC ONLY: a hand-made Engine 18 inZone record (engine18.inZone.v1 shape, as the
// worker publishes it since Dec 3 21:30 AZ) and hand-made bar shapes. No Replay snapshot, no licensed bars.
import { az, from10m } from "./engine3V7.fixtures.js";
import { Z5, MID5 } from "./engine3V7R5.fixtures.js";

const mir = (p) => Math.round((2 * MID5 - p) * 100) / 100;
export const CONTRACT = "ESZ6";

// The in-process object (confluence.context.liquidity.engine18ZoneRead) carrying `inZone`.
// Defaults = tonight's shape: approach from ABOVE, midline DEFENDED (buyers), BIG, buy floors 7,338.5 (held 10x) and
// 7,344.75 (BUY FLOOR · POC), a far SELL line outside the zone + buffer (must be ignored).
export function engine18ZoneRead(now, {
  ageMs = 30000, contract = CONTRACT, zone = Z5, mirror = false, mid = "DEFENDED", top = "UNDEFENDED", bottom = "UNDEFENDED",
  holder = "BUYERS", tag = "DEFENSE_IN_PROGRESS", tagLevel = "MIDLINE", tagAgeMs = 30000, minutes = null, levels = null, shadowEvents = null,
  health = null, schema = "engine18.inZone.v1", barSoFar = null, absent = false,
} = {}) {
  if (absent) return { schema: "engine18.zoneRead.v1", inZone: null };
  const p = (x) => (mirror ? mir(x) : x);
  const who = (s) => (mirror ? (s === "BUYERS" ? "SELLERS" : s === "SELLERS" ? "BUYERS" : s) : s);
  const kind = (k) => (mirror ? (k === "BUY_FLOOR" ? "SELL_WALL" : k === "SELL_WALL" ? "BUY_FLOOR" : k) : k);
  const lv = levels ?? [
    { price: 7344.75, kind: "BUY_FLOOR", heldCount: 4, state: "DEFENDED", label: "7,344.75 · BUY FLOOR · POC" },
    { price: 7338.5, kind: "BUY_FLOOR", heldCount: 10, state: "DEFENDED", label: "7,338.5 · BUY FLOOR · held 10×" },
    { price: 7420, kind: "SELL_WALL", heldCount: 3, state: "DEFENDED", label: "7,420 · SELL WALL" },
  ];
  const t = now - tagAgeMs;
  const mins = minutes ?? [
    { t: t - 120000, tag: "NEUTRAL", level: null }, { t: t - 60000, tag: "DEFENSE_IN_PROGRESS", level: tagLevel }, { t, tag, level: tagLevel },
  ];
  const h = who(holder);
  return {
    schema: "engine18.zoneRead.v1",
    inZone: {
      schema, version: 1, zoneId: `NEG:${zone.low}-${zone.high}`, engine18VisitId: "E18V:1", visitId: null, visitStartMs: now - 3600000,
      price: null, lo: zone.low, mid: zone.midline, hi: zone.high, bufferPts: 5.85, approachSide: mirror ? "BELOW" : "ABOVE",
      expectedDefender: mirror ? "SELLERS" : "BUYERS", contract, source: "RITHMIC", sizeClass: "BIG",
      votes: { TOP: mirror ? bottom : top, MIDLINE: mid, BOTTOM: mirror ? top : bottom },
      currentHolder: { MIDLINE: { side: h, leader: h === "NONE" ? null : h, heldBuyers: h === "BUYERS" ? 7 : 0, heldSellers: h === "SELLERS" ? 7 : 0, ofTests: 10,
        text: h === "NONE" ? "no held tests (midline, 60 min)" : `${h.toLowerCase()} held 7 of the last 10 (midline, 60 min)`, confidence: h === "NONE" ? 0 : 1 }, TOP: null, BOTTOM: null },
      tag, tagLevel, tagReason: `${tag} at ${tagLevel} ${p(MID5)}`, minuteCloseMs: t, absorption: null,
      counters: { DEFENSE_IN_PROGRESS: 7, DEFENSE_FAILING: 1, NEUTRAL: 2, minutes: 10, buyPct: 58, maxSweepDepth: { BOTTOM: 0, MIDLINE: 2.75, TOP: 0 } },
      sweep: { level: "MIDLINE", price: p(MID5), defender: who("BUYERS"), active: true, depthPts: 2.75, closedBack: true },
      tests: [{ level: "MIDLINE", price: p(MID5), tf: "5m", defender: who("BUYERS"), held: true, depthPts: 2.75, buyPct: 61, volPace: 1.6, endMs: t - 300000 }],
      bars5: [], barSoFar: barSoFar ?? { m5: { o: p(7350), h: p(7351), l: p(7300), c: p(7301), note: "display only" }, m10: null, note: "display only, never a final bar" },
      levels: lv.map((l) => ({ ...l, price: p(l.price), kind: kind(l.kind),
        label: mirror && l.label ? l.label.replace(/^[\d,.]+/, p(l.price).toLocaleString("en-US")).replace(/BUY FLOOR|SELL WALL/, (w) => (w === "BUY FLOOR" ? "SELL WALL" : "BUY FLOOR")) : l.label })),
      midlineBand: { lo: p(7338.9), hi: p(7350.6) }, shadowEvents: shadowEvents ?? [], minutes: mins.map((m) => ({ ...m })), minutesTotal: mins.length,
      asOfMs: now - ageMs, ageMs, health: health ?? { ok: ageMs >= 0 && ageMs <= 150000, ageMs, reason: ageMs > 150000 ? "STALE" : "OK" },
    },
  };
}

// Dec 3 21:30 shape: LONG reclaim off the midline after two-way 5m closes across it (midline chop), buyers defending.
// 5m closes (two per 10m spec: m, c). 19:30-19:50 above the zone; 20:00 into the band; 20:10-20:30 whipsaw across the
// midline band (closes 7,342 / 7,348 / 7,342.5 / 7,349: 3+ crosses beyond the 0.5 hold band); then the reclaim + rally.
export function chopReclaim() {
  const t0 = az("2026-12-03", "19:00");
  const q = (p, w = 1) => ({ o: p, h: p + w, l: p - w, c: p, m: p + w / 2 });
  const s = [];
  for (let i = 0; i < 3; i++) s.push(q(7398, 1.5));                                     // 19:00-19:20
  s.push({ o: 7398, h: 7398.5, l: 7372, c: 7374, m: 7386 });                            // 19:30 fast drop
  s.push({ o: 7374, h: 7375, l: 7360.5, c: 7362, m: 7363, loMin: 4 });                  // 19:40 into the top band
  s.push({ o: 7362, h: 7362.5, l: 7350, c: 7352, m: 7356 });                            // 19:50
  s.push({ o: 7352, h: 7352.5, l: 7341.5, c: 7349, m: 7343.5, loMin: 4 });              // 20:00 wick through the midline, back above
  s.push({ o: 7349, h: 7350, l: 7341, c: 7348, m: 7342 });                              // 20:10 5m 7,342 (below) / 7,348 (above)
  s.push({ o: 7348, h: 7349.5, l: 7341.5, c: 7349, m: 7342.5 });                         // 20:20 again
  s.push({ o: 7349, h: 7356, l: 7348.5, c: 7355.5, m: 7352.5 });                        // 20:30 follow-through
  s.push({ o: 7355.5, h: 7360, l: 7355, c: 7359.5, m: 7357.5 });                        // 20:40
  s.push(q(7359.5, 0.75), q(7359.5, 0.75));                                             // 20:50-21:00
  return { t0, b1: from10m(t0, s) };
}
