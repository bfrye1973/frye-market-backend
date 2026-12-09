// Engine 4 v8 — Part 3: VERDICT (Path A). Pure; never throws (the orchestrator catches).
// WATCHING -> {BUYERS|SELLERS}_DEVELOPING (bar 1, the reaction bar, any colour)
//          -> {BUYERS|SELLERS}_CONFIRMED (the NEXT distinct completed 5m bar qualifies on the same side)
// TWO_SIDED when qualifying bars on both sides fall inside the window; FADED after quiet bars.
// Keyed by visitId only (never by Engine 3's direction). Each 5m bar is processed once.

import { ENGINE4_V8_CONFIG } from "./engine4V8Config.js";
import { readBar } from "./volumeRead.js";

export const ENGINE4_V8_STATE_SCHEMA = "engine4.v8.verdict.v1";
const FIVE = 5 * 60000;

function fresh(visitId) {
  return { schema: ENGINE4_V8_STATE_SCHEMA, visitId, cursorStartMs: null, state: "WATCHING", side: null,
    bar1: null, bar2: null, paused: 0, recent: [], fade: 0, confirmedAtBarCloseMs: null, history: [], bars: [] };
}

const brief = (r) => (r ? { startMs: r.startMs, closeTimeMs: r.closeTimeMs, side: r.side, how: r.how, relVol: r.relVol ?? r.relVol20, volBasis: r.volBasis ?? null, relVol20: r.relVol20, relVolTod: r.relVolTod, close: r.close } : null);

/**
 * prior: previous verdict state; visit: Engine 4's own visit view ({active, visitId, startedAtMs});
 * bars5m: completed 5m bars (sorted); zone: {low, high, band} or null.
 */
export function updateVerdict({ prior = null, visit = null, bars5m = [], zone = null, todTable = null, wave = null, config = ENGINE4_V8_CONFIG }) {
  if (!visit?.active || !visit.visitId) {
    return { state: null, view: { state: "OFF", side: null, reason: "Not at an Engine 26 zone (no active visit)" } };
  }
  let s = prior?.schema === ENGINE4_V8_STATE_SCHEMA && prior.visitId === visit.visitId ? structuredClone(prior) : fresh(visit.visitId);
  const reads = [];
  // 5m bars of this visit: the bar whose window contains the visit start counts (the reaction bar).
  const idx = [];
  for (let i = 0; i < bars5m.length; i++) {
    const b = bars5m[i];
    if (b.closeTimeMs <= visit.startedAtMs) continue;
    if (s.cursorStartMs !== null && b.startMs <= s.cursorStartMs) continue;
    idx.push(i);
  }
  for (const i of idx.slice(-config.maxNewBarsPerCycle)) {
    const r = readBar({ bars: bars5m, i, zone, todTable, config });
    reads.push(r);
    step(s, r, config);
    s.bars = [...(s.bars ?? []), { startMs: r.startMs, closeTimeMs: r.closeTimeMs, close: r.close, side: r.side, how: r.how, qualifies: r.qualifies,
      relVol: r.relVol ?? r.relVol20, volBasis: r.volBasis ?? null, relVol20: r.relVol20, relVolTod: r.relVolTod, events: r.events ?? [], climax: r.climax ?? null }].slice(-8);
    s.cursorStartMs = r.startMs;
  }
  return { state: s, view: viewOf(s, reads, config, namedReads(s, zone, wave, config), wave) };
}

const OPP = { BUYERS: "SELLERS", SELLERS: "BUYERS" };
const hhmm = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(11, 16);
const lvl = (e) => `${e.level.toLowerCase().replace("_", " ")} ${e.price}`;

/** Owner named reads (ENGINE4_CONTEXT_RULES.md §4), mirrored for both sides. Pure. */
export function namedReads(s, zone, wave, config = ENGINE4_V8_CONFIG) {
  const out = { trap: null, absorption: null, notAgainst: null, weakBreak: null, climax: null };
  const bars = s?.bars ?? [];
  const win = bars.slice(-config.namedReadWindowBars);
  // TRAP: a heavy edge break that closes back inside the zone within trapBars -> the opposite side.
  if (zone) {
    for (let k = Math.max(0, bars.length - 1 - config.trapBars); k < bars.length; k++) {
      const br = bars[k].events.find((e) => e.type === "BREAK");
      if (!br) continue;
      const back = bars.slice(k + 1, k + 1 + config.trapBars).find((b) => b.close >= zone.low && b.close <= zone.high);
      if (back) out.trap = { side: br.defenders, atBarCloseMs: back.closeTimeMs, text: `TRAP: heavy break ${br.direction.toLowerCase()} through the ${lvl(br)} at ${hhmm(bars[k].startMs)} closed back inside at ${hhmm(back.startMs)} -> ${br.defenders.toLowerCase()}` };
    }
  }
  for (const b of [...win].reverse()) {
    const a = b.events.find((e) => e.type === "ABSORPTION");
    if (a && !out.absorption) out.absorption = { side: a.defenders, atBarCloseMs: b.closeTimeMs, text: `ABSORPTION for ${a.defenders.toLowerCase()} at the ${lvl(a)} (${hhmm(b.startMs)}, ${b.relVol ?? b.relVol20}x normal, closed back)` };
    const w = b.events.find((e) => e.type === "WEAK_BREAK");
    if (w && !out.weakBreak) out.weakBreak = { breakSide: OPP[w.defenders], atBarCloseMs: b.closeTimeMs, text: `WEAK BREAK ${w.direction.toLowerCase()} through the ${lvl(w)} on light volume (${hhmm(b.startMs)}): not confirming ${OPP[w.defenders].toLowerCase()}` };
    if (b.climax && !out.climax) out.climax = { exhaustedSide: b.climax.moveSide, atBarCloseMs: b.closeTimeMs, text: `CLIMAX: ${b.climax.relVol20}x normal after a ${b.climax.move}-pt move (${hhmm(b.startMs)}): possible ${b.climax.moveSide.toLowerCase()} exhaustion` };
  }
  // NOT_AGAINST: light pushes into a defended level that fail, with no qualifying attacker bar in the window.
  const pushes = win.flatMap((b) => b.events.filter((e) => e.type === "LIGHT_PUSH_FAILED").map((e) => ({ ...e, b })));
  if (pushes.length) {
    const last = pushes.at(-1);
    const attackers = OPP[last.defenders];
    if (!win.some((b) => b.qualifies && b.side === attackers)) {
      const n = pushes.filter((p) => p.defenders === last.defenders).length;
      out.notAgainst = { side: last.defenders, atBarCloseMs: last.b.closeTimeMs, pushes: n,
        text: `NOT_AGAINST ${last.defenders.toLowerCase()}: ${n} light push${n > 1 ? "es" : ""} ${last.direction.toLowerCase()} into the ${lvl(last)} failed (last ${hhmm(last.b.startMs)}, ${last.b.relVol ?? last.b.relVol20}x normal)` };
    }
  }
  return out;
}

function step(s, r, config) {
  // §10.7 (research flag): a light dip into the defended midline that holds = the defenders' bar 1 (never alone a GO).
  const qual = r.qualifies ? r.side : config.lightDipCounts && r.lightDipHeld ? r.lightDipHeld : null;
  s.recent = [...s.recent, qual].slice(-config.twoSidedWindowBars);
  const log = (event) => { s.history = [...s.history, { event, atBarCloseMs: r.closeTimeMs, side: s.side }].slice(-20); };
  if (config.twoSidedMode === "ALTERNATING") return stepAlternating(s, r, qual, config, log);
  if (s.state === "TWO_SIDED" && !(s.recent.includes("BUYERS") && s.recent.includes("SELLERS"))) {
    Object.assign(s, { state: "WATCHING" }); log("TWO_SIDED_ENDED"); // both sides no longer inside the window
  }
  if (s.recent.includes("BUYERS") && s.recent.includes("SELLERS")) {
    if (s.state !== "TWO_SIDED") { Object.assign(s, { state: "TWO_SIDED", side: null, bar1: null, bar2: null, paused: 0 }); log("TWO_SIDED"); }
    return;
  }
  const startDev = () => { Object.assign(s, { state: "DEVELOPING", side: qual, bar1: brief(r), bar2: null, paused: 0, confirmedAtBarCloseMs: null }); log("DEVELOPING"); };

  if (s.state === "WATCHING" || s.state === "TWO_SIDED" || s.state === "FADED") {
    if (qual) startDev();
    return;
  }
  if (s.state === "DEVELOPING") {
    const expected = s.bar1.startMs + FIVE * (1 + s.paused);
    if (r.startMs !== expected) { // a 5m bar is missing in the data: never pair non-adjacent bars
      Object.assign(s, { state: "WATCHING", side: null, bar1: null, paused: 0 }); log("DEVELOPING_ENDED_DATA_GAP");
      if (qual) startDev();
      return;
    }
    if (qual === s.side) {
      Object.assign(s, { state: "CONFIRMED", bar2: brief(r), fade: 0, confirmedAtBarCloseMs: r.closeTimeMs }); log("CONFIRMED");
    } else if (qual) {
      startDev(); // a qualifying opposite bar becomes bar 1 of the other side
    } else if (s.paused < config.pauseBars) {
      s.paused += 1; log("DEVELOPING_PAUSED");
    } else {
      Object.assign(s, { state: "WATCHING", side: null, bar1: null, paused: 0 }); log("DEVELOPING_ENDED");
    }
    return;
  }
  if (s.state === "CONFIRMED") {
    if (qual && qual !== s.side) { log("CONFIRMED_ENDED_OPPOSITE"); startDev(); return; }
    const quiet = r.relVol !== undefined && config.volumeRule === "TOD_PRIMARY" ? (r.relVol ?? Infinity) < config.fadeRelVol
      : (r.relVol20 ?? Infinity) < config.fadeRelVol && (r.relVolTod ?? Infinity) < config.fadeRelVol;
    s.fade = quiet ? s.fade + 1 : 0;
    if (s.fade >= config.fadeBars) { Object.assign(s, { state: "FADED", side: null }); log("FADED"); }
  }
}

/**
 * Owner (Dec 3/6): two adjacent qualifying bars on the same side after the other side's last bar = CONFIRMED;
 * no waiting for old bars to leave a window. TWO_SIDED only when the sides alternate bar by bar (B,S,B / S,B,S),
 * and even then the newest bar stays bar 1 of its side, so the next same-side bar confirms.
 */
function stepAlternating(s, r, qual, config, log) {
  const adjacent = (a) => a && r.startMs === a.startMs + FIVE;
  const rq = s.recent;
  const alternating = rq.length >= 3 && rq.every(Boolean) && rq.at(-1) !== rq.at(-2) && rq.at(-2) !== rq.at(-3);
  const dev = (state) => { Object.assign(s, { state, side: qual, bar1: brief(r), bar2: null, paused: 0, confirmedAtBarCloseMs: null }); log(state); };
  if (s.state === "CONFIRMED") {
    if (config.confirmHold === "TWO_TO_END") {
      // Two bars to start, two bars to end (owner Dec 8; same principle as Engine 3's stable GO).
      // One opposite qualifying bar = "being tested" (display only); a 2nd adjacent one = the other side confirms.
      if (qual && qual !== s.side) {
        if (s.tested && s.tested.side === qual && r.startMs === s.tested.bar.startMs + FIVE) {
          const bar1 = s.tested.bar;
          Object.assign(s, { state: "CONFIRMED", side: qual, bar1, bar2: brief(r), fade: 0, tested: null, absorbed: null, lastSideBarMs: r.closeTimeMs, confirmedAtBarCloseMs: r.closeTimeMs });
          log("CONFIRMED_OPPOSITE_TOOK_OVER");
        } else { s.tested = { side: qual, bar: brief(r) }; log("BEING_TESTED"); }
        return;
      }
      // Owner §10.7 (Dec 8, switch attackEndsOnAbsorption): the confirmed side pushed into a level, got ABSORBED there
      // (heavy, no follow-through), then failed again at the same level within absorbWindowBars = its attack is over.
      if (config.attackEndsOnAbsorption) {
        const ev = (r.events || []).filter((e) => e.defenders && e.defenders !== s.side);
        const absorbed = ev.find((e) => e.type === "ABSORPTION");
        const failed = s.absorbed && ev.find((e) => ["ABSORPTION", "PUSH_FAILED", "LIGHT_PUSH_FAILED"].includes(e.type) && e.level === s.absorbed.level);
        if (failed && r.startMs > s.absorbed.barStartMs && r.startMs - s.absorbed.barStartMs <= (config.absorbWindowBars ?? 3) * FIVE) {
          Object.assign(s, { state: "WATCHING", side: null, tested: null, absorbed: null, bar1: null, bar2: null });
          log("ATTACK_ABSORBED_THEN_FAILED"); return;
        }
        if (absorbed && !s.absorbed) s.absorbed = { level: absorbed.level, price: absorbed.price, barStartMs: r.startMs };
        else if (s.absorbed && r.startMs - s.absorbed.barStartMs > (config.absorbWindowBars ?? 3) * FIVE) s.absorbed = null;
      }
      if (qual === s.side) { s.lastSideBarMs = r.closeTimeMs; s.tested = null; }
      else if (s.tested && r.startMs !== s.tested.bar.startMs) s.tested = null; // the test was not followed up
      if (Number.isFinite(config.confirmHoldMaxMs) && r.closeTimeMs - (s.lastSideBarMs ?? s.confirmedAtBarCloseMs) >= config.confirmHoldMaxMs) {
        Object.assign(s, { state: "WATCHING", side: null, tested: null }); log("CONFIRMED_EXPIRED"); return;
      }
    } else if (qual && qual !== s.side) { log("CONFIRMED_ENDED_OPPOSITE"); dev(alternating ? "TWO_SIDED" : "DEVELOPING"); return; }
    const quiet = config.volumeRule === "TOD_PRIMARY" ? (r.relVol ?? Infinity) < config.fadeRelVol
      : (r.relVol20 ?? Infinity) < config.fadeRelVol && (r.relVolTod ?? Infinity) < config.fadeRelVol;
    s.fade = quiet ? s.fade + 1 : 0;
    if (s.fade >= config.fadeBars) { Object.assign(s, { state: "FADED", side: null, tested: null }); log("FADED"); }
    return;
  }
  if ((s.state === "DEVELOPING" || s.state === "TWO_SIDED") && s.side && qual === s.side && adjacent(s.bar1)) {
    Object.assign(s, { state: "CONFIRMED", bar2: brief(r), fade: 0, tested: null, absorbed: null, lastSideBarMs: r.closeTimeMs, confirmedAtBarCloseMs: r.closeTimeMs }); log("CONFIRMED");
    return;
  }
  if (qual) { dev(alternating ? "TWO_SIDED" : "DEVELOPING"); return; }
  if (s.state === "DEVELOPING" || s.state === "TWO_SIDED") { Object.assign(s, { state: "WATCHING", side: null, bar1: null, paused: 0 }); log("DEVELOPING_ENDED"); }
}

function viewOf(s, reads, config, named = {}, wave = null) {
  const state = s.state === "DEVELOPING" || s.state === "CONFIRMED" ? `${s.side}_${s.state}` : s.state;
  const fmt = (b) => (b ? `${new Date(b.startMs - 7 * 3600e3).toISOString().slice(11, 16)} AZ ${b.side} ${b.relVol ?? b.relVol20 ?? "-"}× normal for this time${b.volBasis ? ` (${String(b.volBasis).toLowerCase().replace(/_/g, " ")})` : ""} [${b.how}]` : "");
  const reason = s.state === "CONFIRMED" ? `${state}: ${fmt(s.bar1)} + ${fmt(s.bar2)}${s.tested ? `; being tested by ${String(s.tested.side).toLowerCase()} (${fmt(s.tested.bar)})` : ""}`
    : s.state === "DEVELOPING" ? `${state}: bar 1 ${fmt(s.bar1)}; waiting for the next completed 5m bar`
    : s.state === "TWO_SIDED" ? "TWO_SIDED: qualifying volume on both sides; no side"
    : s.state === "FADED" ? "FADED: volume went quiet after confirmation"
    : "WATCHING: at the zone, no qualifying volume bar yet";
  // Published read (owner §4 order): CONFIRMED > TRAP > ABSORPTION > DEVELOPING > NOT_AGAINST > state.
  let read = state, readSide = s.state === "CONFIRMED" ? s.side : null, readText = reason;
  if (s.state !== "CONFIRMED") {
    if (named.trap) { read = `TRAP_FOR_${named.trap.side}`; readSide = named.trap.side; readText = named.trap.text; }
    else if (named.absorption) { read = `ABSORPTION_${named.absorption.side}`; readSide = named.absorption.side; readText = named.absorption.text; }
    else if (s.state === "DEVELOPING") { readSide = s.side; }
    else if (named.notAgainst) { read = `NOT_AGAINST_${named.notAgainst.side}`; readSide = named.notAgainst.side; readText = named.notAgainst.text; }
  }
  // A++ early flag (owner §5): an early volume read for one side that fits a wave end at this zone.
  const earlyReads = ["DEVELOPING", "TRAP_FOR_", "ABSORPTION_", "NOT_AGAINST_"];
  const earlySide = earlyReads.some((x) => read.includes(x)) ? readSide : null;
  const fitsWaveEnd = Boolean(earlySide && wave?.available && wave.waveEndNearZone && wave.expectedNextSide === earlySide);
  const flags = [named.weakBreak?.text, named.climax?.text].filter(Boolean);
  const fullReason = [readText, ...flags.filter((f) => f !== readText), wave?.summary ?? "Submicro: not read (volume alone)",
    fitsWaveEnd ? `fits the Engine 22 wave end: early ${earlySide.toLowerCase()} for A++` : null].filter(Boolean).join("; ");
  return {
    read, readSide, early: { side: earlySide, fitsWaveEnd },
    named,
    state, side: s.state === "CONFIRMED" ? s.side : null,
    developingSide: s.state === "DEVELOPING" ? s.side : null,
    heldCount: s.state === "CONFIRMED" ? 2 : s.state === "DEVELOPING" ? 1 : 0,
    confirmedAtBarCloseMs: s.state === "CONFIRMED" ? s.confirmedAtBarCloseMs : null,
    beingTestedBy: s.state === "CONFIRMED" && s.tested ? s.tested.side : null,
    bar1: s.bar1, bar2: s.state === "CONFIRMED" ? s.bar2 : null,
    newBarsRead: reads.length, lastReads: reads.slice(-3), history: s.history.slice(-8), reason: fullReason,
  };
}
