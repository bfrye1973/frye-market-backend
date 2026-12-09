// Engine 3 v7 — Part 4: EVIDENCE (spec §2.4; rules 7, 8, 9, 10, 19 recognition, 21).
// Pure, never throws (the orchestrator catches). Completed bars of the CURRENT
// visit only (bars that start at/after the visit start; pre-visit and straddling
// bars are never visit evidence), plus the session zone memory from Part 3.
//
// Paths produce CANDIDATES, never directions (Part 5 decides):
//   A  normal development: completed in-visit 5m structure (v5 ladder, structure.js:
//      higher closes + HH or HL) with net progress vs the pre-visit 5m ATR.
//   B  momentum (rule 9, R1): one strong completed 5m bar + 2 distinct completed 1m
//      bars after it with NEW progression (closing beyond its range), or an
//      exceptional 2+ completed 1m run (stronger values). Never one bar. No pivot /
//      pullback needed. Holds beyond the midline inside the zone.
//   C  pullback / retest:
//      MIDLINE_HOLD     rule 7: a completed 10m bar wicks to/through the midline
//                       band from the trade side and closes back on it, confirmed
//                       by a response bar or by repeated defense (rule 8)
//      REPEATED_DEFENSE rule 8: 3+ defended tests of one level (5m or 10m, from
//                       zone memory), latest test in this visit
//      EDGE_HOLD        a completed 5m bar from outside tests the edge and closes back outside
//      MIDLINE_BIAS_DEFENSE (R2) rule 7: the 10m midline bias side (3+ defences) holds / rejects the
//                       midline again inside the hold band: the call; the other direction is forbidden
// Blocks: chop (rule 10, incl. R2 midline chop) and a fast arrival in the call direction (rule 21) suppress A
// and B only. R1: the fast-arrival block lifts once control has developed (higher lows + higher closes held
// beyond the midline inside the zone); fast arrival -> rejection stays rule 19. Chop never depends on Engine 22.
// R2: no zone-broken / rejected-push blocks; a sweep is evidence only.
// Rule 19 is recognised here: a fast run into the rejection bar itself + violent midline rejection.
// SHORT = LONG on mirrored prices, so the logic is symmetric by construction.
// Each fact has one id (family|direction|tf|bar close) in one ledger.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { inZoneOrApproachBand } from "./zoneBuffer.js";
import { readStructure, readLadder } from "./structure.js";
import { waveEndUsableForGrade } from "./decision.js";
import { episodeBars, heldBreakLong, midlineOwnerLong, sweepMidlineHoldLong, fibReclaimLong, flipBar, flipG } from "./midlineR4.js";
import { readAcceptance, ACCEPTANCE_SUBTYPE } from "./midlineAcceptance.js";
import { midlineHolder, holderText, NEGOTIATION_REASON } from "./chopNegotiation.js";

const round = (x) => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null);
const SIDE = { LONG: "BUYERS", SHORT: "SELLERS" };
const flipSide = (s) => (s === "ABOVE" ? "BELOW" : s === "BELOW" ? "ABOVE" : s);
const range = (b) => b.high - b.low;
const closeLoc = (b) => (range(b) > 0 ? (b.close - b.low) / range(b) : 0);
const body = (b) => b.close - b.open;

export function atrBefore(bars, beforeMs, period) {
  const old = bars.filter((b) => b.closeTimeMs <= beforeMs);
  if (old.length < period + 1) return null;
  let sum = 0;
  for (let i = old.length - period; i < old.length; i++) {
    const c = old[i], p = old[i - 1];
    sum += Math.max(range(c), Math.abs(c.high - p.close), Math.abs(c.low - p.close));
  }
  return sum > 0 ? round(sum / period) : null;
}

function arrivalOf(bars1m, visit, atr, cfg) {
  if (!visit?.active) return { speed: "UNKNOWN", direction: null };
  const from = visit.startedAtMs - cfg.arrivalWindowBars1m * 60000, to = visit.startedAtMs + 3 * 60000;
  let w = bars1m.filter((b) => b.startMs >= from && b.closeTimeMs <= to);
  // R2 rule 4: the approach is the move INTO the zone from its side. From above it starts at the highest bar of
  // the look-back (from below, the lowest), so a pop out and back measures the return leg, not the pop.
  if (visit.approachSide === "ABOVE" || visit.approachSide === "BELOW") {
    const pre = w.filter((b) => b.closeTimeMs <= visit.startedAtMs);
    if (pre.length) {
      const ext = pre.reduce((a, b) => (visit.approachSide === "ABOVE" ? (b.high >= a.high ? b : a) : (b.low <= a.low ? b : a)));
      w = w.filter((b) => b.startMs >= ext.startMs);
    }
  }
  if (w.length < 2 || atr === null) return { speed: "UNKNOWN", direction: null };
  const net = w.at(-1).close - w[0].open;
  const maxBar = Math.max(...w.map(range));
  const minPts = cfg.fastArrivalMinPctOfWidth * (visit.zoneWidth ?? 0);
  const fast = (Math.abs(net) >= cfg.fastArrivalNetAtr * atr && Math.abs(net) >= minPts) || (maxBar >= cfg.fastArrivalBarAtr * atr && maxBar >= minPts / 2);
  return { speed: fast ? "FAST" : "SLOW", direction: net > 0 ? "UP" : net < 0 ? "DOWN" : null, netPoints: round(net), atr };
}

function chopOf(v1, v5, atr, g, medianRange5m, cfg) {
  const w = v1.slice(-cfg.chopWindowBars1m);
  let chop = false, why = null;
  if (w.length >= cfg.chopWindowBars1m) {
    const net = Math.abs(w.at(-1).close - w[0].open);
    let changes = 0, prev = 0;
    for (let i = 1; i < w.length; i++) {
      const sgn = Math.sign(w[i].close - w[i - 1].close);
      if (sgn !== 0 && prev !== 0 && sgn !== prev) changes++;
      if (sgn !== 0) prev = sgn;
    }
    const maxNet = atr !== null ? cfg.chopMaxNetAtr * atr : 0.08 * g.width;
    if (net <= maxNet && changes >= cfg.chopMinDirectionChanges) { chop = true; why = "OVERLAPPING_1M"; }
  }
  const last5 = v5.at(-1);
  if (!chop && last5 && medianRange5m && range(last5) >= cfg.hugeTwoWayRangeMult * medianRange5m &&
      Math.abs(body(last5)) / range(last5) <= cfg.hugeTwoWayMaxBodyToRange) { chop = true; why = "HUGE_TWO_WAY_5M_BAR"; }
  return { chop, why };
}

// ---- LONG-view detectors (SHORT runs them on mirrored bars) ----------------
function pathA(v5, atr5, g, cfg, config) {
  if (v5.length < cfg.pathAMin5mBars) return null;
  const w = v5.slice(-config.structure.momentumWindow5mBars);
  const net = w.at(-1).close - w[0].open;
  const minNet = atr5 !== null ? cfg.pathAMinNetAtr5m * atr5 : 0.1 * g.width;
  if (!readStructure(w, config).upProgress || net < minNet) return null;
  return { path: "A", subtype: "NORMAL_DEVELOPMENT", tf: "5m", anchor: Math.min(...w.map((b) => b.low)),
    facts: [{ family: "CONTROL_5M", tf: "5m", barCloseMs: w.at(-1).closeTimeMs }] };
}

const strongBar = (b, minBody, minLoc) => range(b) > 0 && body(b) > 0 && body(b) / range(b) >= minBody && closeLoc(b) >= minLoc;
const progresses = (xs, hh = false) => xs.every((b, i) => i === 0 || (b.close > xs[i - 1].close && b.low > xs[i - 1].low && (!hh || b.high > xs[i - 1].high)));
const efficiency = (xs, from) => { let len = 0, prev = from; for (const b of xs) { len += Math.abs(b.close - prev); prev = b.close; } return len > 0 ? (xs.at(-1).close - from) / len : 0; };

// R1 Path B (LONG view). Holds beyond the midline inside the zone; later bars must hold the run.
function pathB(v1, v5, atr1, atr5, g, cfg) {
  const last = v1.at(-1);
  // Holds beyond the midline band (not just the midline) inside the zone.
  if (!last || atr1 === null || !(last.close > g.midline + cfg.pathBMinBeyondMidlinePctOfWidth * g.width && last.close <= g.high)) return null;
  const holds = (run) => v1.filter((b) => b.startMs > run.at(-1).startMs).every((b) => b.close >= run[0].close);
  // Normal: one strong completed 5m bar + the 2 distinct completed 1m bars right after it (never nested
  // in it), each a higher close + higher low, the 2nd closing beyond the 5m range (NEW progression).
  for (const b5 of v5.slice(-2).reverse()) {
    const minDisp = atr5 !== null ? cfg.momentumMin5mDisplacementAtr * atr5 : 0.1 * g.width; // same fallback as path A
    if (!strongBar(b5, cfg.momentumMinBodyToRange, cfg.momentumMinCloseLocation) || body(b5) < minDisp) continue;
    const two = v1.filter((b) => b.startMs >= b5.closeTimeMs).slice(0, cfg.momentumMinBars);
    if (two.length < cfg.momentumMinBars || !two.every((b) => body(b) > 0) || !progresses(two) || two[0].close <= b5.close || two.at(-1).close <= b5.high) continue;
    if (efficiency(two, b5.close) < cfg.momentumMinEfficiency || !holds(two)) continue;
    return { path: "B", subtype: "MOMENTUM", mode: "5M_PLUS_2X1M", tf: "5m", anchor: b5.low,
      facts: [{ family: "MOMENTUM_5M", tf: "5m", barCloseMs: b5.closeTimeMs }, ...two.map((b) => ({ family: "MOMENTUM_1M", tf: "1m", barCloseMs: b.closeTimeMs }))] };
  }
  // Exceptional (owner-open): 2+ completed 1m bars, may qualify before the next 5m close, stronger values:
  // HH + HL + HC every bar, strong bodies closing near the high, efficient, real displacement vs the frozen ATR.
  if (!cfg.exceptional1mEnabled) return null;
  const recent = v1.slice(-5);
  for (let end = recent.length; end >= cfg.exceptionalMin1mBars; end--) {
    for (let start = 0; start <= end - cfg.exceptionalMin1mBars; start++) {
      const run = recent.slice(start, end);
      if (!run.every((b) => strongBar(b, cfg.exceptionalMinBodyToRange, cfg.exceptionalMinCloseLocation)) || !progresses(run, true)) continue;
      if (run.at(-1).close - run[0].open < cfg.exceptionalMinNetAtr * atr1 || efficiency(run, run[0].open) < cfg.exceptionalMinEfficiency || !holds(run)) continue;
      return { path: "B", subtype: "MOMENTUM", mode: "EXCEPTIONAL_1M", tf: "1m", anchor: run[0].low,
        facts: run.map((b) => ({ family: "MOMENTUM_1M_EXCEPTIONAL", tf: "1m", barCloseMs: b.closeTimeMs })) };
    }
  }
  return null;
}

// Fast arrival -> sustained control (LONG view, Sentinel #519 finding 2): judged on STRUCTURE since price
// crossed the midline in this visit, not on N perfect bars: every completed 1m close since the cross stays
// beyond the midline inside the zone (at least N bars), higher lows and higher closes on most pairs (a small
// counter bar does not break it), and the visit's leg is efficient. Once developed it is latched for the
// visit (Part 4 `frozen`) while price stays beyond the midline; rule 19 / invalidations act in Decision.
function sustainedControl(v1, g, cfg, config) {
  let k = v1.length;
  while (k > 0 && v1[k - 1].close > g.midline && v1[k - 1].close <= g.high) k--;
  const w = v1.slice(k);
  if (w.length < cfg.sustainedControlBars1m) return false;
  const s = readStructure(w, config);
  return s.hl / s.pairs >= cfg.sustainedControlMinShare && s.hc / s.pairs >= cfg.sustainedControlMinShare &&
    efficiency(v1, v1[0].open) >= cfg.sustainedControlMinEfficiency;
}

// Balance -> breakout (LONG view, Sentinel #519 re-reviews 2 and 3): 3+ completed in-visit 5m bars form a tight
// box (range <= balanceMaxPctOfWidth of the zone width) that sits above the midline, or the break closes beyond
// the midline band; a completed 5m bar closes beyond the box high with an up body, the NEXT completed 5m bar also
// closes beyond it (follow-through), and every completed 1m close since holds beyond the box. Then the
// heavy-overlap gate and the fast-arrival block no longer apply in that direction. A contested midline is
// never lifted. The box is carried on the call: a completed close back into it cancels (Decision, rule 7).
function balanceBreakout(v1, v5, g, cfg) {
  for (let k = v5.length - 2; k >= Math.max(cfg.balanceMinBars5m, v5.length - 1 - cfg.balanceBreakMaxAgeBars5m); k--) {
    const brk = v5[k];
    let hi = -Infinity, lo = Infinity, n = 0;
    for (let j = k - 1; j >= 0; j--) {
      const h = Math.max(hi, v5[j].high), l = Math.min(lo, v5[j].low);
      if (h - l > cfg.balanceMaxPctOfWidth * g.width) break;
      hi = h; lo = l; n++;
    }
    if (n < cfg.balanceMinBars5m || !(brk.close > hi && brk.close > brk.open)) continue;
    if (!(lo > g.midline || brk.close > g.midline + cfg.pathBMinBeyondMidlinePctOfWidth * g.width)) continue; // one side, or beyond the band
    if (!(v5[k + 1].close > hi)) continue; // follow-through: a 2nd completed 5m close beyond the box
    if (!v1.filter((b) => b.startMs >= brk.closeTimeMs).every((b) => b.close > hi)) continue;
    return { boxHigh: hi, boxLow: lo, boxBars: n, breakCloseMs: brk.closeTimeMs };
  }
  return null;
}

function midlineHold(vt, v5, g, approach, defenseOk, tf, cfg, tol) {
  const mid = g.midline, hb = cfg.nearMidlineMaxPctOfWidth * g.width;
  let best = null;
  for (let i = 0; i < vt.length; i++) {
    const b = vt[i];
    // Reached the midline band from the trade side; an open or close exactly AT the
    // midline counts as a hold for the defenders (same as zone memory).
    if (!(b.low <= mid + hb && b.close >= mid && b.open >= mid)) continue;
    const fromTradeSide = approach === "ABOVE" || vt.slice(0, i).some((x) => x.close > mid + hb) || v5.some((x) => x.closeTimeMs <= b.startMs && x.close > mid + hb);
    if (!fromTradeSide) continue;
    if (v5.some((x) => x.closeTimeMs > b.closeTimeMs && x.close < mid)) continue; // the hold failed
    // Response = the next completed bar after the pivot: the next 5m bar or the next
    // bar of the pivot's timeframe (config), whichever qualifies first.
    // A response moves AWAY from the level: it does not touch the midline again, and makes no lower low (R2: an
    // equal low is a held retest, Nov 30 06:40).
    const isResp = (r) => r && r.low >= b.low && r.low > mid + tol && r.close > r.open && r.close > b.close && range(r) > 0 &&
      body(r) / range(r) >= cfg.responseMinBodyToRange && closeLoc(r) >= cfg.responseMinCloseLocation;
    const nextOf = (list) => list.find((x) => x.startMs >= b.closeTimeMs);
    const r = cfg.midlineResponseTimeframes.map((t) => (t === tf ? vt[i + 1] : t === "5m" ? nextOf(v5) : null)).filter(isResp)
      .sort((x, y) => x.closeTimeMs - y.closeTimeMs)[0];
    const response = Boolean(r);
    const defense = defenseOk(b.closeTimeMs);
    // R1 near-midline: a pivot that stayed above the midline (beyond the touch tolerance) is MIDLINE_NEAR and
    // needs renewed control (a response bar that failed to let the opposite side progress), never memory alone.
    const touch = b.low <= mid + tol ? "EXACT" : "NEAR";
    if (!response && (!defense || touch === "NEAR")) continue;
    const facts = [{ family: "MIDLINE_HOLD", tf, barCloseMs: b.closeTimeMs }];
    if (response) facts.push({ family: "RESPONSE", tf, barCloseMs: r.closeTimeMs });
    if (defense) facts.push({ family: "DEFENSE", tf: defense.tf, barCloseMs: defense.lastTestCloseMs });
    const cand = { path: "C", subtype: "MIDLINE_HOLD", tf, level: "MIDLINE", anchor: b.low, facts, confirmedBy: response ? "RESPONSE_BAR" : "REPEATED_DEFENSE",
      midlineTouch: touch, midlineDistancePctOfWidth: round(Math.max(0, b.low - mid) / g.width) };
    // The real rejection pivot is the bar that went deepest toward / through the
    // midline (ties: the latest). A bar that only reached the band edge never wins
    // over one that reached the midline, and it is never the cancel anchor then.
    if (!best || b.low < best.anchor || (b.low === best.anchor)) best = cand;
  }
  return best;
}

function edgeRetest(v5, g, approach, cfg) {
  if (approach !== "ABOVE") return null;
  const depth = cfg.edgeMaxDepthPctOfWidth * g.width;
  let best = null;
  v5.forEach((b, i) => {
    const ok = b.open >= g.high && b.low <= g.high + g.band && b.low >= g.high - depth && b.close >= g.high && closeLoc(b) >= cfg.edgeMinCloseLocation;
    // Held = the next completed 5m bar also closes outside; no later close back inside.
    if (ok && v5[i + 1] && !v5.slice(i + 1).some((x) => x.close < g.high)) {
      best = { path: "C", subtype: "EDGE_HOLD", tf: "5m", level: "TOP", anchor: b.low,
        facts: [{ family: "EDGE_HOLD", tf: "5m", barCloseMs: b.closeTimeMs }, { family: "EDGE_HOLD_CONFIRM", tf: "5m", barCloseMs: v5[i + 1].closeTimeMs }] };
    }
  });
  return best;
}

// Rule 19 (LONG view): a FAST run down INTO the rejection (the 1m bars right
// before the rejection bar's extreme), a wick to/through the midline, and a
// completed close back above it. A normal pullback is never a fast run.
function reversal19(vt, b1v, g, atr, tf, cfg, back, tol) {
  if (atr === null) return null;
  const mid = g.midline;
  const minRun = Math.max(cfg.fastArrivalNetAtr * atr, cfg.reversalMinRunPctOfWidth * g.width);
  let out = null;
  vt.forEach((b, i) => {
    const wick = Math.min(b.open, b.close) - b.low;
    if (!(b.low <= mid + tol && b.close >= mid + back && range(b) > 0 && wick / range(b) >= cfg.reversalMinWickToRange)) return;
    const inBar = b1v.filter((x) => x.startMs >= b.startMs && x.closeTimeMs <= b.closeTimeMs);
    const ext = inBar.reduce((k, x) => (k === null || x.low < k.low ? x : k), null);
    if (!ext) return;
    const runBars = b1v.filter((x) => x.startMs >= b.startMs - cfg.reversalRunWindowBars1m * 60000 && x.startMs <= ext.startMs);
    if (runBars.length < 2) return;
    const run = runBars[0].open - ext.low;
    if (run < minRun) return;
    const n = vt[i + 1];
    out = { tf, rejectionCloseMs: b.closeTimeMs, extreme: b.low, runPoints: round(run),
      holdConfirmedCloseMs: n && n.close > mid && n.low >= b.low ? n.closeTimeMs : null };
  });
  return out;
}

function finalize(dir, c, extra = {}) {
  const facts = c.facts.map((f) => ({ ...f, direction: dir, id: `${f.family}|${dir}|${f.tf}|${f.barCloseMs}` }));
  const t = facts.map((f) => f.barCloseMs);
  return { direction: dir, path: c.path, subtype: c.subtype, mode: c.mode ?? null, tf: c.tf, level: c.level ?? null,
    midlineTouch: c.midlineTouch ?? null, midlineDistancePctOfWidth: c.midlineDistancePctOfWidth ?? null,
    anchor: round(dir === "LONG" ? c.anchor : -c.anchor), facts, confirmedBy: c.confirmedBy ?? null,
    earliestEvidenceCloseMs: Math.min(...t), latestEvidenceCloseMs: Math.max(...t), ...extra };
}

const r4tol = (config) => config.r4.fibBandFloorTolPts;

export function buildEvidence({
  g = null, visit = null, zone = null, bars1m = [], bars5m = [], bars10m = [], price = null, now = null,
  engine22 = null, frozen = null, fibSiren = null, config = ENGINE3_V7_CONFIG, acceptanceEnabled = false, stableGoEnabled = false,
  chopNegotiationEnabled = false,
} = {}) {
  const cfg = config.evidence, zc = config.zoneState;
  const empty = { candidates: { LONG: [], SHORT: [] }, ledger: [], arrival: { speed: "UNKNOWN" }, chop: { chop: false }, rule19: { LONG: null, SHORT: null }, blocks: {}, latestBarCloseMs: null,
    ladder: null, observedControl: { side: "NONE", tf: null } };
  if (!g || !visit?.active || !Number.isFinite(now)) return empty;
  const inVisit = (b) => b.startMs >= visit.startedAtMs && b.closeTimeMs <= now;
  const v1 = bars1m.filter(inVisit), v5 = bars5m.filter(inVisit), v10 = bars10m.filter(inVisit);
  // The pre-visit ATRs are frozen at the visit start (stored in the state), so the 120-bar production window
  // cannot lose them mid-visit. R2: the ARRIVAL is per approach, never frozen from the visit start: it is
  // classified for the latest approach into the zone + band (after the last completed 1m close outside it) and
  // stops counting `arrivalMaxAgeMs` after that approach started.
  const fz = frozen?.visitId === visit.visitId ? frozen : { visitId: visit.visitId, atr1: null, atr5: null, arrival: null, controlDeveloped: null, pathB: null, pathBSeenMs: null, siren: null };
  const atr1 = fz.atr1 ?? atrBefore(bars1m, visit.startedAtMs, cfg.atrPeriod);
  const atr5 = fz.atr5 ?? atrBefore(bars5m, visit.startedAtMs, cfg.atrPeriod);
  // Owner §8: the buffer is on the visit's approach (buffer) side only; a close beyond the far edge is outside.
  const outside = (c) => !inZoneOrApproachBand(c, g, visit.bufferSide);
  const lastOut = bars1m.filter((b) => b.closeTimeMs <= now && b.startMs >= visit.startedAtMs && outside(b.close)).at(-1);
  const approachStartMs = lastOut ? lastOut.closeTimeMs : visit.startedAtMs;
  const approachSide = lastOut ? (lastOut.close > g.high ? "ABOVE" : "BELOW") : visit.approachSide ?? null;
  const approachKey = `${visit.visitId}|${approachStartMs}`;
  const arrivalDone = now >= approachStartMs + 3 * 60000;
  const kept = fz.arrival?.approachKey === approachKey ? fz.arrival : null;
  let arrival = kept ?? { ...arrivalOf(bars1m, { ...visit, startedAtMs: approachStartMs, approachSide, zoneWidth: g.width }, atr1, cfg), approachKey, approachStartMs, approachSide };
  const arrivalExpired = now - approachStartMs > cfg.arrivalMaxAgeMs;
  const frozenNext = { visitId: visit.visitId, atr1, atr5, arrival: kept ?? (arrivalDone ? arrival : null), controlDeveloped: { ...(fz.controlDeveloped ?? {}) }, pathB: { ...(fz.pathB ?? {}) }, pathBSeenMs: { ...(fz.pathBSeenMs ?? {}) },
    siren: fz.siren ?? null };
  // R4 rules 4 / 5: the fib siren is latched per visit while it is SIREN ("is or was SIREN in this visit");
  // the latest SIREN band is kept. Heads-up input only, computed causally before this part.
  // Sentinel #549 F3: the memory is cleared when Engine 22 kills the count, or when a completed in-visit 5m close goes
  // beyond the latched band floor (turn LONG) / ceiling (turn SHORT): that band is invalidated.
  let sirenCleared = null;
  if (frozenNext.siren && (fibSiren?.reason === "COUNT_KILLED_10M_CLOSE" || fibSiren?.reason === "ENGINE22_COUNT_INVALID")) sirenCleared = "ENGINE22_COUNT_KILLED";
  else if (frozenNext.siren) {
    const t = r4tol(config), sl = frozenNext.siren;
    if (v5.some((b) => b.closeTimeMs > sl.firstAtMs - 5 * 60000 && (sl.turn === "LONG" ? b.close < sl.low - t : b.close > sl.high + t))) sirenCleared = "BAND_INVALIDATED_5M_CLOSE";
  }
  if (sirenCleared) frozenNext.siren = null;
  if (!sirenCleared && fibSiren?.state === "SIREN" && (fibSiren.turnDirection === "LONG" || fibSiren.turnDirection === "SHORT") && Number.isFinite(fibSiren.band?.low) && Number.isFinite(fibSiren.band?.high)) {
    const same = frozenNext.siren?.turn === fibSiren.turnDirection;
    frozenNext.siren = { turn: fibSiren.turnDirection, low: fibSiren.band.low, high: fibSiren.band.high,
      firstAtMs: same ? frozenNext.siren.firstAtMs : now, lastAtMs: now,
      // R5 generic confluence: the line a reclaim must close back beyond (the agreeing level's far side). The
      // C-target siren has none: its reclaim line stays the zone edge (R4 rule 5, unchanged).
      ...(Number.isFinite(fibSiren.reclaimLine) ? { reclaimLine: fibSiren.reclaimLine } : {}) };
  }
  // R4 zone episode (completed bars; a late visit start still sees the sweep / break that began the story).
  const r4 = config.r4;
  const ep = episodeBars({ g, visit, bars5m, bars10m, now, config });
  const all10 = bars10m.filter((b) => b.closeTimeMs <= now);
  const hbL = heldBreakLong({ e10: ep.e10, all10, g, now, config });
  const hbS = heldBreakLong({ e10: ep.e10.map(flipBar), all10: all10.map(flipBar), g: flipG(g), now, config });
  // 5m midline crosses beyond the hold band in the last midlineChopWindow5mBars completed in-visit 5m bars up to `toMs`.
  const crossesUpTo = (toMs, fromMs = -Infinity) => {
    let n = 0, prev = 0;
    for (const b of v5.filter((x) => x.closeTimeMs <= toMs && x.closeTimeMs > fromMs).slice(-cfg.midlineChopWindow5mBars)) {
      const sd = b.close > g.midline + zc.midlineHoldBandPts ? 1 : b.close < g.midline - zc.midlineHoldBandPts ? -1 : 0;
      if (sd !== 0 && prev !== 0 && sd !== prev) n++;
      if (sd !== 0) prev = sd;
    }
    return n;
  };
  // A held break that came out of an already established 5m midline chop (rule 10 at its confirming 10m close) is
  // not a break of the midline but more of the same two-way trade: it is published (inChop) but gives no call, no
  // chop reset and no 10m-only cancel rule (Builder interpretation: swing chop, Sentinel #519-1 fixture).
  const usable = (x) => (x ? { ...x, inChop: crossesUpTo(x.confirmCloseMs) >= cfg.midlineChopCrosses5m } : null);
  const hbAll = { LONG: usable(hbL), SHORT: usable(hbS) };
  const heldBreak = { LONG: r4.midline10mBreakHeldEnabled && hbAll.LONG && !hbAll.LONG.inChop ? hbAll.LONG : null,
    SHORT: r4.midline10mBreakHeldEnabled && hbAll.SHORT && !hbAll.SHORT.inChop ? hbAll.SHORT : null };
  const negOn = chopNegotiationEnabled === true; // chop negotiation (P12); the held-break rules above are unchanged (P3)
  // Rule 3 reset point: the latest STANDING held break only (Sentinel #549 minor).
  const latestBreakConfirmMs = Math.max(-Infinity, ...[heldBreak.LONG, heldBreak.SHORT].filter((x) => x?.standing).map((x) => x.confirmCloseMs));
  const owner = !r4.midlineOwnerBeatsEdge ? { LONG: null, SHORT: null } : {
    LONG: midlineOwnerLong({ e5: ep.e5, e10: ep.e10, g, price, ownBreak: heldBreak.LONG, opposingBreak: heldBreak.SHORT, config }),
    SHORT: midlineOwnerLong({ e5: ep.e5.map(flipBar), e10: ep.e10.map(flipBar), g: flipG(g), price: Number.isFinite(price) ? -price : null, ownBreak: heldBreak.SHORT, opposingBreak: heldBreak.LONG, config }),
  };
  if (arrivalExpired) arrival = { ...arrival, speed: arrival.speed === "FAST" ? "FAST_EXPIRED" : arrival.speed };
  // Chop never reads Engine 22 (R1: Engine 22 is grade only; `engine22` is not used in this part).
  const chop = chopOf(v1, v5, atr1, g, zone?.medianRange5m ?? null, cfg);
  const ladder = readLadder({ v1, v5, v10, config });
  const tfBars = { "5m": v5, "10m": v10 };

  // R2 midline (owner): the 10m bias (Part 3) decides direction; the opposite direction is forbidden until a
  // completed 10m close beyond the band is held by the next 10m bar (the bias then ends). Contested (two-sided)
  // only after such a confirmed flip, until a new bias forms (5m readings never make it two-sided).
  const bias = zone?.bias ?? null;
  const biasDir = bias ? (bias.side === "SELLERS" ? "SHORT" : "LONG") : null;
  const flip = zone?.lastBiasFlip ?? null;
  // Rule 10 midline chop (R2, NOT "contested"): completed in-visit 5m closes crossing the midline BEYOND the hold
  // band 3+ times in the last midlineChopWindow5mBars (12) bars = two-way trade AT the midline: no fresh qualification of any path (held calls
  // are not cancelled by it). Closes within the band never count (owner: they are holds).
  // R4 rule 3: the count restarts after the latest held 10m break (5m bars closing after its confirming 10m bar).
  const crosses = crossesUpTo(now, r4.heldBreakResetsMidlineChop && Number.isFinite(latestBreakConfirmMs) ? latestBreakConfirmMs : -Infinity);
  const midlineChop = crosses >= cfg.midlineChopCrosses5m;
  const midline = { chop5m: midlineChop, crosses5m: crosses, bias: bias ? { side: bias.side, direction: biasDir, sinceMs: bias.sinceMs, tests: bias.tests ?? null, flipPending: bias.pendingFlipMs !== null } : null,
    lastFlip: flip, contested: !bias && Boolean(flip) && now - flip.atMs <= zc.midlineContestedWindowMs,
    forbidden: biasDir ? (biasDir === "SHORT" ? "LONG" : "SHORT") : null,
    // R4: held 10m breaks (rule 1/2), chop reset point (rule 3), midline owner (rule 6), episode start.
    heldBreak, heldBreakInChop: { LONG: hbAll.LONG?.inChop ? hbAll.LONG : null, SHORT: hbAll.SHORT?.inChop ? hbAll.SHORT : null }, chopResetAfterMs: r4.heldBreakResetsMidlineChop && Number.isFinite(latestBreakConfirmMs) ? latestBreakConfirmMs : null,
    owner: { LONG: owner.LONG ? { side: "BUYERS", ...owner.LONG } : null, SHORT: owner.SHORT ? { side: "SELLERS", ...owner.SHORT } : null },
    episodeStartMs: ep.startMs };
  // Midline ACCEPTANCE (owner Dec 7, midlineAcceptance.js). Always read (shadow); it acts only with the switch ON.
  // The 10m defended-test bias, when it exists, stays the owner ("keep that"); acceptance applies only without one or
  // when it agrees. Rule B for the bias side is the existing `forbiddenByMidlineBias`.
  const acc = readAcceptance({ e10: ep.e10, g, now, config });
  const accOwner = acc.owner && (!bias || bias.side === acc.owner.side) ? acc.owner : null;
  const accDir = accOwner ? (accOwner.side === "BUYERS" ? "LONG" : "SHORT") : null;
  const accSideOk = accDir !== null && Number.isFinite(price) && (accDir === "LONG" ? price >= g.midline - zc.midlineHoldBandPts : price <= g.midline + zc.midlineHoldBandPts);
  // Owner Dec 7 19:56 (Sentinel #680 F3): the acceptance CALL needs price inside the drawn zone (v7 zone geometry `g`,
  // low <= price <= high). Outside it (approach buffer or beyond) ownership, memory and Rule B stay; no call.
  const accPriceInZone = Number.isFinite(price) && price >= g.low && price <= g.high;
  // Stable GO ON (owner Dec 8, P9 / P14): no in-zone special case for the acceptance call; entry is P9's job (entry checks).
  const accZoneOk = stableGoEnabled || config.acceptance.callNeedsPriceInsideZone === false || accPriceInZone;
  const accCallBlockedOutsideZone = accDir !== null && accSideOk && !accZoneOk;
  const accSuppressDir = accOwner && !bias ? (accDir === "LONG" ? "SHORT" : "LONG") : null;
  const accKeep = accSuppressDir ? { pathB: frozenNext.pathB[accSuppressDir] ?? null, seen: frozenNext.pathBSeenMs[accSuppressDir] } : null;
  // Chop negotiation (switch ON only): which side holds the midline on completed 10m closes. That side's candidates are
  // never blocked by chop (rule 10 1m / huge two-way bar, 5m midline chop, contested, heavy overlap, swing-chop lockout).
  const holder = negOn ? midlineHolder({ bias, acceptance: acc, accOwner, heldBreak, config }) : null;
  const free = (d) => negOn && holder.direction === d;
  // Latched per visit while the latest close stays beyond the midline (inside the zone).
  const lastC = v1.at(-1)?.close;
  const beyond = { LONG: lastC > g.midline && lastC <= g.high, SHORT: lastC < g.midline && lastC >= g.low };
  const sustained = {};
  for (const [d, now1] of [["LONG", () => sustainedControl(v1, g, cfg, config)], ["SHORT", () => sustainedControl(v1.map(flipBar), flipG(g), cfg, config)]]) {
    if (!beyond[d]) frozenNext.controlDeveloped[d] = null;
    sustained[d] = beyond[d] && (Boolean(frozenNext.controlDeveloped[d]) || now1());
    if (sustained[d] && !frozenNext.controlDeveloped[d]) frozenNext.controlDeveloped[d] = v1.at(-1).closeTimeMs;
  }
  // Path B / A never qualify in a two-sided range (Sentinel #519 finding 1): a contested midline (below) or
  // heavily overlapping completed 5m bars.
  const bo = { LONG: balanceBreakout(v1, v5, g, cfg), SHORT: (() => { const r = balanceBreakout(v1.map(flipBar), v5.map(flipBar), flipG(g), cfg);
    return r ? { ...r, boxHigh: -r.boxLow, boxLow: -r.boxHigh } : null; })() };
  for (const d of ["LONG", "SHORT"]) if (bo[d]) { sustained[d] = true; }
  const l5 = ladder["5m"];
  const overlapGate = l5.pairs >= 2 && l5.heavyOverlap && !l5.upProgress && !l5.downProgress;
  const blocks = {
    LONG: { chop: chop.chop, midlineChop, twoSided: midline.contested || midlineChop || (overlapGate && !bo.LONG), balanceBreakout: bo.LONG, fastArrival: arrival.speed === "FAST" && arrival.direction === "UP", controlDeveloped: sustained.LONG, forbiddenByMidlineBias: midline.forbidden === "LONG", midlineOwnedByOtherSide: Boolean(owner.SHORT) },
    SHORT: { chop: chop.chop, midlineChop, twoSided: midline.contested || midlineChop || (overlapGate && !bo.SHORT), balanceBreakout: bo.SHORT, fastArrival: arrival.speed === "FAST" && arrival.direction === "DOWN", controlDeveloped: sustained.SHORT, forbiddenByMidlineBias: midline.forbidden === "SHORT", midlineOwnedByOtherSide: Boolean(owner.LONG) },
  };

  const candidates = { LONG: [], SHORT: [] };
  const rule19 = { LONG: null, SHORT: null };
  for (const dir of ["LONG", "SHORT"]) {
    const L = dir === "LONG";
    const gv = L ? g : flipG(g);
    const fb = (xs) => (L ? xs : xs.map(flipBar));
    const approach = L ? visit.approachSide : flipSide(visit.approachSide);
    const bl = blocks[dir];
    const fr = free(dir); // chop negotiation ON + this side holds the midline: chop never blocks it (OFF: always false)
    if (bl.forbiddenByMidlineBias) continue; // R2: the side that has not defended the midline gets nothing
    // Acceptance (switch ON): the owner's side gets the MIDLINE_ACCEPTANCE call while price is on its side of the
    // midline (hold band counts). Never blocked by arrival / chop / contested (a 10m read; entry checks still apply).
    // Evidence time = the latest completed 10m close of the run (one new fact per 10m bar, never re-counted).
    if (acceptanceEnabled && accDir === dir && accSideOk && accZoneOk) {
      const f = [{ family: "MIDLINE_ACCEPTANCE", tf: "10m", barCloseMs: accOwner.sinceMs },
        ...(acc.lastCloseMs > accOwner.sinceMs ? [{ family: "MIDLINE_ACCEPTANCE_HOLD", tf: "10m", barCloseMs: acc.lastCloseMs }] : [])];
      candidates[dir].push(finalize(dir, { path: "C", subtype: ACCEPTANCE_SUBTYPE, tf: "10m", level: "MIDLINE", anchor: L ? g.midline : -g.midline, facts: f },
        { acceptance: { ownerSource: accOwner.source, closesInRow: acc.closesInRow, sinceMs: accOwner.sinceMs, flipPending: acc.flipPendingMs !== null } }));
    }
    // R4 rule 1 (§10.1): a held 10m break of the midline (standing) = this side's call. Like rule 2, a 5m / 1m poke back
    // over the midline does not remove it (only a completed 10m close back across ends the break). Never blocked by
    // chop / arrival / contested (the break IS the flip). The zone edge ahead is the first target (published; rule 17
    // room is unchanged); once a completed 1m bar reaches it, the break gives no new call.
    const hbD = heldBreak[dir];
    const hold = zc.midlineHoldBandPts;
    // The first target (the zone edge ahead) reached by a completed 1m bar since `sinceMs`: that story's call is done
    // (a call already held stays; no new call from the same break / sweep after its target).
    const targetHit = (sinceMs) => bars1m.some((b) => b.closeTimeMs > sinceMs && b.closeTimeMs <= now && (L ? b.high >= g.high : b.low <= g.low));
    // Sentinel #549 F1/F2: only a FRESH break calls (its hold bar is the latest completed 10m bar), and its evidence
    // time is the hold bar's close (never refreshed), so after a cancel the same break cannot call again.
    if (hbD?.standing && (!r4.heldBreakFreshLatestPairOnly || hbD.latestPair) && !targetHit(hbD.confirmCloseMs)) {
      const f = [{ family: "MIDLINE_10M_BREAK", tf: "10m", barCloseMs: hbD.breakCloseMs }, { family: "MIDLINE_10M_BREAK_HOLD", tf: "10m", barCloseMs: hbD.confirmCloseMs }];
      candidates[dir].push(finalize(dir, { path: "C", subtype: "MIDLINE_10M_BREAK_HELD", tf: "10m", level: "MIDLINE", anchor: L ? g.midline : -g.midline, facts: f },
        { firstTarget: L ? g.high : g.low, heldBreak: { breakCloseMs: hbD.breakCloseMs, confirmCloseMs: hbD.confirmCloseMs } }));
    }
    // R4 rule 7 (§4): edge sweep closing back inside, then the first midline pullback that holds from this side, then
    // the 2nd candle. Reads the zone episode (late visit start safe). Not blocked by arrival / contested; midline chop
    // (after the rule 3 reset) blocks it like the other midline paths.
    if (r4.sweepMidlineHoldEnabled && (fr || !midlineChop)) {
      const sm = sweepMidlineHoldLong({ e5: fb(ep.e5), e10: fb(ep.e10), g: gv, now, config });
      if (sm && !targetHit(sm.latestCloseMs) && Number.isFinite(price) && (L ? price >= g.midline - hold : price <= g.midline + hold)) candidates[dir].push(finalize(dir, sm, { firstTarget: L ? g.high : g.low }));
    }
    // R4 rule 5: fib-band reclaim GO (siren SIREN now or earlier this visit, turn = this direction).
    const sr = frozenNext.siren;
    if (r4.fibBandReclaimEnabled && sr?.turn === dir) {
      const band = L ? { low: sr.low, high: sr.high } : { low: -sr.high, high: -sr.low };
      const line = Number.isFinite(sr.reclaimLine) ? sr.reclaimLine : null; // R5: reclaim the agreeing level itself
      const edge = line === null || line === (L ? g.high : g.low);
      const frTf = r4.fibReclaimTimeframe === "10m" ? "10m" : "5m";
      const fr = fibReclaimLong({ v5: fb(frTf === "10m" ? v10 : v5), tf: frTf, g: edge ? gv : { ...gv, high: L ? line : -line }, band, sinceMs: sr.firstAtMs, price: Number.isFinite(price) ? (L ? price : -price) : null, config });
      if (fr) candidates[dir].push(finalize(dir, edge ? fr : { ...fr, level: line === g.midline ? "MIDLINE" : "BAND" },
        { fibBand: { low: sr.low, high: sr.high }, ...(line !== null ? { reclaimLine: line } : {}) }));
    }
    const abBlocked = (!fr && (bl.chop || bl.twoSided)) || (bl.fastArrival && !bl.controlDeveloped);
    // Repeated-defense lookup for this side (from zone memory, rule 8).
    const defenseAt = (level, sinceMs = null) => {
      let best = null;
      for (const tf of cfg.defenseTimeframes) {
        const d = zone?.defense?.[`${tf}|${level}`];
        if (!d || d.side !== SIDE[dir] || d.count < cfg.defenseMinTests) continue;
        if ((d.quality?.confidence ?? 1) < zc.defenseMinConfidence) continue; // rule 3 quality: a wearing-out defense no longer qualifies
        if (d.lastTestStartMs < visit.startedAtMs || now - d.lastTestCloseMs > cfg.defenseMaxAgeMs) continue;
        if (sinceMs !== null && d.lastTestCloseMs < sinceMs) continue;
        if (!best || d.count > best.count) best = { ...d, tf, level };
      }
      return best;
    };

    const boxOf = bo[dir] ? { boxHigh: bo[dir].boxHigh, boxLow: bo[dir].boxLow } : null;
    // Swing chop (Sentinel #519): no Path A / B while the OTHER side had Path A / B in the window.
    const oppSeen = frozenNext.pathBSeenMs[L ? "SHORT" : "LONG"];
    const oppLock = !fr && Number.isFinite(oppSeen) && now - oppSeen <= cfg.momentumOppositeLockoutMs;
    const twoSidedHere = !fr && bl.twoSided;
    // A qualified Path B stays evidence (same fact ids, never re-counted) while it holds: price beyond the
    // midline inside the zone, no completed 1m close back through its anchor (or back into its breakout box).
    // Chop blocks FRESH qualification only; a two-sided midline, the other-side lock, a rejected push or an
    // unlifted fast arrival also stop the kept evidence.
    const kept = frozenNext.pathB[dir];
    const holds = (c) => beyond[dir] && !v1.some((x) => x.closeTimeMs > c.latestEvidenceCloseMs &&
      (L ? x.close < c.anchor || (c.breakoutBox && x.close <= c.breakoutBox.boxHigh) : x.close > c.anchor || (c.breakoutBox && x.close >= c.breakoutBox.boxLow)));
    const keptOk = kept && !oppLock && !twoSidedHere && !(bl.fastArrival && !bl.controlDeveloped) && holds(kept);
    if (!abBlocked && !oppLock) {
      const a = pathA(fb(v5), atr5, gv, cfg, config);
      if (a) { candidates[dir].push(finalize(dir, a, { breakoutBox: boxOf })); frozenNext.pathBSeenMs[dir] = Math.max(frozenNext.pathBSeenMs[dir] ?? 0, ...a.facts.map((f) => f.barCloseMs)); }
    }
    // Under chop only: Path B evidence whose bars all closed BEFORE the chop window is existing evidence (same
    // answer at any cadence), not fresh qualification. Every other gate still applies.
    const chopStart = v1.length >= cfg.chopWindowBars1m ? v1.at(-cfg.chopWindowBars1m).startMs : -Infinity;
    const onlyChop = bl.chop && !bl.twoSided && !(bl.fastArrival && !bl.controlDeveloped);
    let b = (!abBlocked || onlyChop) && !oppLock ? pathB(fb(v1), fb(v5), atr1, atr5, gv, cfg) : null;
    if (b && abBlocked && !(Math.max(...b.facts.map((f) => f.barCloseMs)) <= chopStart)) b = null;
    if (b) {
      const fin = finalize(dir, b, { breakoutBox: boxOf });
      candidates[dir].push(fin); frozenNext.pathB[dir] = fin;
      frozenNext.pathBSeenMs[dir] = Math.max(frozenNext.pathBSeenMs[dir] ?? 0, ...b.facts.map((f) => f.barCloseMs));
    } else if (keptOk) candidates[dir].push({ ...kept, keptFromEarlierCycle: true });
    else if (!kept || !holds(kept) || oppLock || twoSidedHere) frozenNext.pathB[dir] = null;
    if (L || config.decision.shortMidlineMirror) {
      for (const tf of cfg.midlineHoldTimeframes) {
        if (!fr && (midline.contested || midlineChop)) break;
        const m = midlineHold(fb(tfBars[tf] ?? []), fb(v5), gv, approach, (since) => defenseAt("MIDLINE", since), tf, cfg, zc.touchTolPts);
        if (m) { candidates[dir].push(finalize(dir, m)); break; } // first timeframe in priority order wins
      }
    }
    for (const level of ["MIDLINE", "TOP", "BOTTOM"]) {
      if (level === "MIDLINE" && !fr && (midline.contested || midlineChop)) continue;
      const d = defenseAt(level);
      if (!d) continue;
      const lp = level === "MIDLINE" ? g.midline : level === "TOP" ? g.high : g.low;
      if (Number.isFinite(price) && (L ? price < lp : price > lp)) continue; // price must still be on the defenders' side
      candidates[dir].push(finalize(dir, { path: "C", subtype: "REPEATED_DEFENSE", tf: d.tf, level, anchor: L ? d.lastExtreme : -d.lastExtreme,
        facts: [{ family: "DEFENSE", tf: d.tf, barCloseMs: d.lastTestCloseMs }] }, { defenseCount: d.count, levelPrice: lp }));
    }
    // R2 midline bias call: the bias side's latest completed setup-timeframe rejection / hold at the midline in
    // this visit, price still on that side (or at it) = the call (path C, never blocked by the arrival or chop).
    if (biasDir === dir && (fr || !midlineChop)) {
      const t = (zone?.tests ?? []).filter((x) => x.tf === zc.midlineBiasTimeframe && x.level === "MIDLINE" && x.defended && x.winner === bias.side &&
        x.fromSide === (bias.side === "SELLERS" ? "BELOW" : "ABOVE") && x.barStartMs >= visit.startedAtMs && x.barCloseMs <= now).at(-1);
      // Sentinel #534 (1): the bias call needs price on the defenders' side of the midline (AT counts).
      const sideOk = Number.isFinite(price) && (L ? price >= g.midline : price <= g.midline);
      if (t && sideOk) candidates[dir].push(finalize(dir, { path: "C", subtype: "MIDLINE_BIAS_DEFENSE", tf: t.tf, level: "MIDLINE", anchor: L ? t.extreme : -t.extreme,
        facts: [{ family: "MIDLINE_BIAS_DEFENSE", tf: t.tf, barCloseMs: t.barCloseMs }] }, { biasTests: bias.tests ?? null }));
    }
    // R3 rule 2 (owner "A++ GO"): Engine 22 Submicro has published (by now) a corrective-wave end at or near the
    // midline, and price confirms: a completed midline test defended by this side from its own side, no completed
    // 5m close beyond the band since, price on the defenders' side. GO on that FIRST rejection (no 3 defences).
    // Engine 22 alone never calls: no defended test = no candidate.
    // Sentinel #536: the wave end needs a real publish time <= now (a first-seen time is not one: replay lookahead)
    // and must end a CORRECTIVE wave (B, C, 2, 4). The next direction must be published (never guessed from the
    // side of the midline the wave end is on).
    const we = engine22?.available ? engine22.waveEnd : null;
    if (we && Number.isFinite(we.price) && waveEndUsableForGrade(we, now, config) && (fr || (!midlineChop && !midline.contested))) {
      const nd = engine22.expectedNextDirection === "DOWN" ? "SHORT" : engine22.expectedNextDirection === "UP" ? "LONG" : null;
      if (nd === dir && Math.abs(we.price - g.midline) <= cfg.waveEndNearMidlinePctOfWidth * g.width) {
        const hb = zc.midlineHoldBandPts;
        const ts = (zone?.tests ?? []).filter((x) => x.level === "MIDLINE" && x.defended && x.winner === SIDE[dir] && x.fromSide === (L ? "ABOVE" : "BELOW") &&
          x.barStartMs >= visit.startedAtMs && x.barCloseMs <= now);
        const t = ts.at(-1);
        // Anchor = the real rejection pivot: the deepest defended test this visit (as midlineHold does).
        const pivot = ts.length ? (L ? Math.min(...ts.map((x) => x.extreme)) : Math.max(...ts.map((x) => x.extreme))) : null;
        const broke = t && bars5m.some((b) => b.closeTimeMs > t.barCloseMs && b.closeTimeMs <= now && (L ? b.close < g.midline - hb : b.close > g.midline + hb));
        const sideOk = Number.isFinite(price) && (L ? price >= g.midline : price <= g.midline);
        if (t && !broke && sideOk) candidates[dir].push(finalize(dir, { path: "C", subtype: "WAVE_END_REJECTION", tf: t.tf, level: "MIDLINE", anchor: L ? pivot : -pivot,
          facts: [{ family: "MIDLINE_REJECTION", tf: t.tf, barCloseMs: t.barCloseMs }] }, { engine22WaveEnd: { price: we.price, wave: we.wave ?? null, atMs: we.atMs } }));
      }
    }
    // Edge retest reads the near-zone buffer, so it keys on the visit's buffer side (owner §8), mirrored for SHORT.
    const e = edgeRetest(fb(v5), gv, L ? visit.bufferSide : flipSide(visit.bufferSide), cfg);
    if (e) candidates[dir].push(finalize(dir, e, { level: L ? "TOP" : "BOTTOM" }));
    // Rule 19 (mirror view: a fast approach against this direction rejected at the midline).
    const b1v = fb(bars1m.filter((b) => b.closeTimeMs <= now));
    for (const tf of ["5m", "10m"]) {
      const r = reversal19(fb(tfBars[tf]), b1v, gv, atr1, tf, cfg, zc.closeBackMinPts, zc.touchTolPts);
      if (r && (!rule19[dir] || r.rejectionCloseMs > rule19[dir].rejectionCloseMs)) {
        rule19[dir] = { direction: dir, cancels: L ? "SHORT" : "LONG", ...r, extreme: round(L ? r.extreme : -r.extreme) };
      }
    }
    if (rule19[dir]?.holdConfirmedCloseMs && (fr || (!midline.contested && !midlineChop))) {
      candidates[dir].push(finalize(dir, { path: "C", subtype: "FAST_REVERSAL", tf: rule19[dir].tf, level: "MIDLINE", anchor: L ? rule19[dir].extreme : -rule19[dir].extreme,
        facts: [{ family: "REVERSAL_19", tf: rule19[dir].tf, barCloseMs: rule19[dir].rejectionCloseMs }, { family: "REVERSAL_19_HOLD", tf: rule19[dir].tf, barCloseMs: rule19[dir].holdConfirmedCloseMs }] }, { fastFlip: true }));
    }
  }

  // R4 rule 6: while the other side holds the midline (price beyond it, every pullback into the midline band held),
  // this side's defense of the far edge (sellers at the TOP while buyers hold; buyers at the BOTTOM while sellers
  // hold) is the owner's TARGET: it is not evidence for this side, so it can neither call nor cancel / conflict
  // with the owner's evidence. It counts again once the midline is lost.
  for (const dir of ["LONG", "SHORT"]) {
    if (!blocks[dir].midlineOwnedByOtherSide) continue;
    const edge = dir === "SHORT" ? "TOP" : "BOTTOM";
    const before = candidates[dir].length;
    candidates[dir] = candidates[dir].filter((c) => c.level !== edge);
    blocks[dir].farEdgeDefenseIsTarget = before !== candidates[dir].length;
  }

  // Acceptance Rule B (switch ON): while a side owns the midline by acceptance, the other direction is not called. Its
  // candidates (e.g. sellers rejecting the zone TOP, a 5m path A, rule 19) are removed and published as `suppressed`
  // (Decision: NEUTRAL with the reason, or a one-step grade cut on the owner's call); they leave no path B memory.
  const wouldSuppress = accSuppressDir ? candidates[accSuppressDir].map((c) => ({ subtype: c.subtype, path: c.path, level: c.level, tf: c.tf, latestEvidenceCloseMs: c.latestEvidenceCloseMs })) : [];
  const rule19Suppressed = accSuppressDir ? rule19[accSuppressDir] : null;
  if (acceptanceEnabled && accSuppressDir) {
    candidates[accSuppressDir] = [];
    rule19[accSuppressDir] = null;
    frozenNext.pathB[accSuppressDir] = accKeep.pathB;
    frozenNext.pathBSeenMs[accSuppressDir] = accKeep.seen;
    if (accKeep.seen === undefined) delete frozenNext.pathBSeenMs[accSuppressDir];
  }
  const accView = { side: acc.side, closesInRow: acc.closesInRow, need: config.acceptance.acceptanceBars10m,
    owner: accOwner ? { ...accOwner } : null, rawOwner: acc.owner ? { ...acc.owner } : null, keptBiasOwner: Boolean(bias),
    flipPending: acc.flipPendingMs !== null, flipPendingMs: acc.flipPendingMs, lastResetMs: acc.lastResetMs, lastCloseMs: acc.lastCloseMs,
    priceInZone: accPriceInZone, callBlockedOutsideZone: accCallBlockedOutsideZone };
  midline.acceptanceShadow = { enabled: acceptanceEnabled, ...accView, wouldOwn: accOwner?.side ?? null,
    wouldCall: accDir !== null && accSideOk && accZoneOk && !blocks[accDir].forbiddenByMidlineBias ? accDir : null,
    wouldSuppress: accSuppressDir ? { direction: accSuppressDir, candidates: wouldSuppress, rule19: Boolean(rule19Suppressed) } : null,
    liveEffect: acceptanceEnabled };
  if (acceptanceEnabled) midline.acceptance = { ...accView, ownerDirection: accDir, suppressedDirection: accSuppressDir, suppressed: wouldSuppress };
  // Chop negotiation (switch ON only). Neither side holding (50/50) + chop AT the midline (5m crosses or contested) = no new
  // call from either side: the candidates are withheld (published) and Decision says NEUTRAL with the negotiation reason.
  if (negOn) {
    const chopNow = { oneMinute: chop.chop === true, midline5m: midlineChop, contested: midline.contested === true, overlap5m: overlapGate === true };
    const chopSeen = Object.values(chopNow).some(Boolean);
    const fiftyFifty = !holder.direction;
    const atMidline = midlineChop || midline.contested === true;
    let withheld = [];
    if (fiftyFifty && atMidline) {
      withheld = ["LONG", "SHORT"].flatMap((d) => candidates[d].map((c) => ({ direction: d, subtype: c.subtype, path: c.path, level: c.level, tf: c.tf, latestEvidenceCloseMs: c.latestEvidenceCloseMs })));
      candidates.LONG = []; candidates.SHORT = [];
    }
    midline.negotiation = { enabled: true, holder: holder.direction, source: holder.source, closesInRow: holder.closesInRow, runSide: holder.side,
      text: holderText(holder), chop: chopNow, chopSeen, fiftyFifty, negotiating: fiftyFifty && atMidline,
      ...(fiftyFifty && atMidline ? { reason: NEGOTIATION_REASON } : {}), withheld };
  }

  const ledger = new Map();
  for (const dir of ["LONG", "SHORT"]) for (const c of candidates[dir]) for (const f of c.facts) {
    if (!ledger.has(f.id)) ledger.set(f.id, { id: f.id, family: f.family, direction: f.direction, tf: f.tf, barCloseMs: f.barCloseMs, usedBy: [c.subtype] });
    else if (!ledger.get(f.id).usedBy.includes(c.subtype)) ledger.get(f.id).usedBy.push(c.subtype);
  }
  return {
    candidates,
    ledger: [...ledger.values()].sort((a, b) => a.barCloseMs - b.barCloseMs || a.id.localeCompare(b.id)),
    arrival, chop, rule19, blocks, ladder, observedControl: ladder.observedControl, midline,
    atr1m: atr1, atr5m: atr5, frozen: frozenNext, fibSirenLatch: frozenNext.siren, fibSirenCleared: sirenCleared,
    visitBars: { "1m": v1.length, "5m": v5.length, "10m": v10.length },
    latestBarCloseMs: v1.length ? v1.at(-1).closeTimeMs : null,
  };
}

export default buildEvidence;
