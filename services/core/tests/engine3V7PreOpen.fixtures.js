// Engine 3 v7 pre-open brief fixtures. SYNTHETIC ONLY: made-up bars shaped from the owner's description of Dec 4-6
// 2026 (zone 7,268-7,308, midline 7,288; Submicro C wave end candidate 7,278.75, kill = 10m close below it; buyers held the
// midline into Friday's close; Sunday 16:00 AZ reopen inside the zone with a fast dip, then a run to the zone top).
// No Replay snapshot, no licensed market bars.
import { az, M, from10m, series, candidate, handoff, to5m } from "./engine3V7.fixtures.js";
import { buildEngine3V7 } from "../logic/engine3/v7/runEngine3V7.js";

export const ZP = { low: 7268, high: 7308, midline: 7288 };
export const FRI = "2026-12-04", SUN = "2026-12-06";
export const KILL = 7278.75;

// Friday 11:00-15:00 AZ (10m shapes; labelled by open time). Price comes down from above the zone, C low 7,278.75 at
// 13:00, a held 10m close above the midline 13:20 / 13:30, then buyers defend every midline test into the close.
export function friday({ mirror = false } = {}) {
  const t0 = az(FRI, "11:00");
  const s = [];
  let p = 7330;
  for (let i = 0; i < 6; i++) { const c = p - 1.5; s.push({ o: p, h: p + 0.75, l: c - 0.5, c }); p = c; } // 11:00-11:50 -> 7,321
  s.push({ o: 7321, h: 7321.5, l: 7315.5, c: 7316 });                         // 12:00
  s.push({ o: 7316, h: 7316.5, l: 7312.5, c: 7313 });                         // 12:10 (in the band above the top)
  s.push({ o: 7313, h: 7313.5, l: 7305.5, c: 7306 });                         // 12:20 into the zone
  s.push({ o: 7306, h: 7306.5, l: 7297.5, c: 7298 });                         // 12:30
  s.push({ o: 7298, h: 7298.5, l: 7289.5, c: 7290 });                         // 12:40
  s.push({ o: 7290, h: 7290.5, l: 7282.5, c: 7283 });                         // 12:50 below the midline
  s.push({ o: 7283, h: 7284, l: 7278.75, c: 7281, loMin: 4 });               // 13:00 C low 7,278.75
  s.push({ o: 7281, h: 7286.5, l: 7280.5, c: 7286 });                         // 13:10
  s.push({ o: 7286, h: 7291.5, l: 7285.5, c: 7291 });                         // 13:20 10m close above the midline band
  s.push({ o: 7291, h: 7294.5, l: 7290.5, c: 7294 });                         // 13:30 held
  s.push({ o: 7294, h: 7297, l: 7287.75, c: 7296, loMin: 3 });               // 13:40 midline test from above, held
  s.push({ o: 7296, h: 7299.5, l: 7295.5, c: 7299 });                         // 13:50
  s.push({ o: 7299, h: 7299.5, l: 7288.25, c: 7297, loMin: 4 });             // 14:00 test, held
  s.push({ o: 7297, h: 7300.5, l: 7296.5, c: 7300 });                         // 14:10
  s.push({ o: 7300, h: 7301, l: 7288, c: 7299, loMin: 5 });                   // 14:20 test, held
  s.push({ o: 7299, h: 7301.5, l: 7298.5, c: 7301 });                         // 14:30
  s.push({ o: 7301, h: 7302, l: 7287.5, c: 7300, loMin: 4 });                 // 14:40 test, held (7,300 buy floor)
  s.push({ o: 7300, h: 7301, l: 7299, c: 7300.5 });                           // 14:50 -> close 15:00
  const b1 = from10m(t0, s);
  return mirror ? mirror1m(b1) : b1;
}

// Sunday 16:00 AZ reopen. shape: "dip" (fast dip to 7,288.25 that closes back above the midline, then a run to 7,320),
// "gap" (opens 7,330, outside zone + buffer), "kill" (first bar closes below the kill 7,278.75, then back up),
// "break" (two 10m closes below the midline band: a held 10m break against the LONG).
export function sunday({ shape = "dip", mirror = false } = {}) {
  const t0 = az(SUN, "16:00");
  const run = (a, b, n) => Array.from({ length: n }, (_, i) => Math.round((a + ((b - a) * (i + 1)) / n) * 4) / 4);
  let steps;
  if (shape === "dip") {
    steps = [{ o: 7300, h: 7300.5, l: 7289.75, c: 7291 }, { c: 7293.5, l: 7288.25 }, ...run(7293.5, 7308, 8), ...run(7308, 7318, 10), ...run(7318, 7321, 12)];
  } else if (shape === "gap") {
    steps = [{ o: 7330, h: 7331, l: 7327.5, c: 7328 }, ...run(7328, 7334, 29)];
  } else if (shape === "kill") {
    steps = [{ o: 7300, h: 7300.5, l: 7276.5, c: 7278 }, { c: 7290, l: 7277.75 }, ...run(7290, 7305, 8), ...run(7305, 7312, 20)];
  } else if (shape === "killAfter") {
    // Carry re-checks pass at 16:02 (16:00 / 16:01 close above the midline); the 16:03 1m bar then closes below the kill.
    steps = [{ o: 7300, h: 7300.5, l: 7289.75, c: 7291 }, { c: 7293.5, l: 7288.25 }, { c: 7295 }, { c: 7278, l: 7277.5 }, { c: 7292 }, ...run(7292, 7300, 25)];
  } else if (shape === "break") {
    // Re-check at 16:21: 16:00 and 16:10 10m closes both below the midline band (held 10m break against the LONG).
    steps = [{ o: 7300, h: 7300.5, l: 7289.75, c: 7291 }, ...run(7291, 7284, 9), ...run(7284, 7283, 10), ...run(7283, 7284, 10)];
  } else throw new Error(`unknown shape ${shape}`);
  const b1 = series(t0, 7300, steps);
  return mirror ? mirror1m(b1) : b1;
}
const mirror1m = (b1) => b1.map((b) => ({ ...b, open: 2 * ZP.midline - b.open, high: 2 * ZP.midline - b.low, low: 2 * ZP.midline - b.high, close: 2 * ZP.midline - b.close }));
export const zoneOf = (mirror = false) => ZP; // symmetric around its midline

// Engine 22 Submicro card (shape of currentWavelength.ownerNov29LowerDegree.submicro): Minute (iv) C DOWN, wave end
// CANDIDATE at 7,278.75 (C 1.272), kill = 10m close below 7,278.75, published 13:20 AZ Friday. Mirror: C UP.
export function card({ mirror = false, publish = "2026-12-04T20:20:00Z", killPrice = KILL, cancelled = false } = {}) {
  const p = (x) => (mirror ? 2 * ZP.midline - x : x);
  const m = {
    degree: "submicro", activeWave: "C", direction: mirror ? "UP" : "DOWN", stage: "C_DEVELOPING", parentDegree: "minute", parentWave: "(iv)",
    fibMethod: "C_1272", levels: [{ key: "c1272", ratio: 1.272, label: "1.272", price: p(7278.75), status: "TOUCHED", touchedAtUtc: "2026-12-04T20:10:00Z" }],
    killRule: { price: p(killPrice) }, completionConfirmed: false, waveEnd: { status: "CANDIDATE", price: p(7278.75), publishedAtUtc: publish },
    publishedAtUtc: publish, publishFromUtc: publish, expectedNext: { wave: "(v)", direction: mirror ? "DOWN" : "UP", label: "Minute (v) UP" },
    ...(cancelled ? { ownerCountStatus: "INVALIDATED_CONFIRMED" } : {}), noExecution: true,
  };
  return { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: m } } };
}

// Evaluation times: Friday every minute 11:00:30-14:59:30, two halt cycles (15:05, 15:46: the brief is built), then
// Sunday every minute 16:00:30-16:40:30. `sundayFrom` lets a test start Sunday later (server down at the reopen).
export function times({ fridayFrom = "11:00", fridayTo = "14:59", sundayFrom = "16:00", sundayTo = "16:40", haltCycles = ["15:05", "15:46"] } = {}) {
  const out = [];
  const add = (day, a, b) => { for (let t = az(day, a); t <= az(day, b); t += M) out.push(t + 30000); };
  add(FRI, fridayFrom, fridayTo);
  for (const h of haltCycles) out.push(az(FRI, h) + 30000);
  add(SUN, sundayFrom, sundayTo);
  return out;
}

// Whole v7 over Friday + halt + Sunday. Bars are fed as production does (completed + forming; v7 filters).
// stripPreOpen: drop the pre-open state before every cycle (= v7 with no brief ever built), for the OFF comparison.
export function runWeekend({ shape = "dip", mirror = false, enabled = false, config, cardOpts = {}, timesOpts = {}, extra = null, fridayBars = null, extraBars = [], stripPreOpen = false } = {}) {
  const b1 = [...(fridayBars ?? friday({ mirror })), ...extraBars, ...sunday({ shape, mirror })].sort((x, y) => x.time - y.time);
  const b5 = to5m(b1);
  const zone = zoneOf(mirror);
  let state = null;
  const outs = [];
  for (const now of times(timesOpts)) {
    if (stripPreOpen && state) { const { preOpen, ...rest } = state; state = rest; }
    const args = { engine26LocationCandidate: candidate(zone), engine26ReactionHandoff: handoff(), bars1m: b1.filter((b) => b.time * 1000 < now), bars5m: b5.filter((b) => b.time * 1000 < now),
      evaluationTimeMs: now, priorState: state, engine22WaveStrategy: card({ mirror, ...cardOpts }), preOpenBriefEnabled: enabled, ...(extra ? extra(now) : {}) };
    if (config) args.config = config;
    const r = buildEngine3V7(args);
    state = r.nextState ?? state;
    outs.push({ now, day: new Date(now - 7 * 3600000).toISOString().slice(0, 10), hhmm: new Date(now - 7 * 3600000).toISOString().slice(11, 16), ...r.output });
  }
  return { outs, state };
}
export const onSunday = (outs) => outs.filter((o) => o.day === SUN);
export const firstCall = (outs, dir) => outs.find((o) => o.direction === dir && o.entryOk === "yes") ?? null;
export { M, az };
