// Engine 3 v7 — Part 4: EVIDENCE (spec §2.4; rules 7, 8, 9, 10, 19 recognition, 21).
// Pure, never throws (the orchestrator catches). Completed bars of the CURRENT
// visit only (bars that start at/after the visit start; pre-visit and straddling
// bars are never visit evidence), plus the session zone memory from Part 3.
//
// Paths produce CANDIDATES, never directions (Part 5 decides):
//   A  normal development: completed in-visit 5m structure (higher closes /
//      higher lows, v5 heuristics) with net progress vs the pre-visit 5m ATR.
//   B  momentum (rule 9): >= 2 completed directional 1m bars after the visit
//      extreme, backed by the last completed in-visit 5m bar. Never one bar,
//      never the arrival impulse itself (needs a reaction).
//   C  pullback / retest:
//      MIDLINE_HOLD     rule 7: a completed 10m bar wicks to/through the midline
//                       band from the trade side and closes back on it, confirmed
//                       by a response bar or by repeated defense (rule 8)
//      REPEATED_DEFENSE rule 8: 3+ defended tests of one level (5m or 10m, from
//                       zone memory), latest test in this visit
//      EDGE_HOLD / BREAK_RETEST: a completed 5m bar from outside tests the edge
//                       and closes back outside (rule 5 break-retest allowed)
// Blocks: chop (rule 10) and a fast arrival in the call direction (rule 21) and a
// rejected push (rule 6) suppress A and B only. A zone broken against a LONG
// (or SHORT) switches off the midline candidates against the break (rule 5).
// Rule 19 is recognised here: a fast run into the rejection bar itself + violent midline rejection.
// SHORT = LONG on mirrored prices, so the logic is symmetric by construction.
// Each fact has one id (family|direction|tf|bar close) in one ledger.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";

const round = (x) => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null);
const SIDE = { LONG: "BUYERS", SHORT: "SELLERS" };
const flipBar = (b) => ({ ...b, open: -b.open, high: -b.low, low: -b.high, close: -b.close });
const flipG = (g) => ({ ...g, low: -g.high, high: -g.low, midline: -g.midline });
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
  const w = bars1m.filter((b) => b.startMs >= from && b.closeTimeMs <= to);
  if (w.length < 2 || atr === null) return { speed: "UNKNOWN", direction: null };
  const net = w.at(-1).close - w[0].open;
  const maxBar = Math.max(...w.map(range));
  const minPts = cfg.fastArrivalMinPctOfWidth * (visit.zoneWidth ?? 0);
  const fast = (Math.abs(net) >= cfg.fastArrivalNetAtr * atr && Math.abs(net) >= minPts) || (maxBar >= cfg.fastArrivalBarAtr * atr && maxBar >= minPts / 2);
  return { speed: fast ? "FAST" : "SLOW", direction: net > 0 ? "UP" : net < 0 ? "DOWN" : null, netPoints: round(net), atr };
}

function chopOf(v1, v5, atr, g, medianRange5m, correction, cfg) {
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
    const minChanges = correction ? cfg.correctionChopMinDirectionChanges : cfg.chopMinDirectionChanges;
    if (net <= maxNet && changes >= minChanges) { chop = true; why = correction ? "OVERLAPPING_1M_IN_CORRECTION" : "OVERLAPPING_1M"; }
  }
  const last5 = v5.at(-1);
  if (!chop && last5 && medianRange5m && range(last5) >= cfg.hugeTwoWayRangeMult * medianRange5m &&
      Math.abs(body(last5)) / range(last5) <= cfg.hugeTwoWayMaxBodyToRange) { chop = true; why = "HUGE_TWO_WAY_5M_BAR"; }
  return { chop, why };
}

// ---- LONG-view detectors (SHORT runs them on mirrored bars) ----------------
function pathA(v5, atr5, g, cfg) {
  if (v5.length < cfg.pathAMin5mBars) return null;
  const w = v5.slice(-cfg.pathAWindow5mBars);
  let hc = 0, hl = 0;
  for (let i = 1; i < w.length; i++) { if (w[i].close > w[i - 1].close) hc++; if (w[i].low > w[i - 1].low) hl++; }
  const pairs = w.length - 1, net = w.at(-1).close - w[0].open;
  const minNet = atr5 !== null ? cfg.pathAMinNetAtr5m * atr5 : 0.1 * g.width;
  if (hc / pairs < cfg.pathACloseProgression || hl / pairs < cfg.pathAStructureProgression || net < minNet) return null;
  return { path: "A", subtype: "NORMAL_DEVELOPMENT", tf: "5m", anchor: Math.min(...w.map((b) => b.low)),
    facts: [{ family: "CONTROL_5M", tf: "5m", barCloseMs: w.at(-1).closeTimeMs }] };
}

function pathB(v1, v5, atr, approach, cfg) {
  if (atr === null || !v1.length) return null;
  let p = 0;
  for (let i = 0; i < v1.length; i++) if (v1[i].low <= v1[p].low) p = i;
  if (!(approach === "ABOVE" || p >= cfg.momentumMinPreBars)) return null; // a reaction, not the arrival impulse
  const piv = v1[p], post = v1.slice(p + 1);
  if (post.length < cfg.momentumMinBars || post.length > cfg.momentumMaxBarsAfterPivot) return null;
  const dirBars = post.filter((b) => range(b) > 0 && body(b) > 0 && body(b) / range(b) >= cfg.momentumMinBodyToRange && closeLoc(b) >= cfg.momentumMinCloseLocation);
  if (dirBars.length < cfg.momentumMinBars || dirBars.length / post.length < cfg.momentumMinDirectionalShare) return null;
  const last = post.at(-1);
  if (last.close - piv.low < cfg.momentumMinNetAtr * atr || !(last.close > piv.high)) return null;
  let len = 0, prev = post[0].open;
  for (const b of post) { len += Math.abs(b.close - prev); prev = b.close; }
  if (len <= 0 || (last.close - post[0].open) / len < cfg.momentumMinEfficiency) return null;
  if (cfg.momentumNeeds5mBacking) {
    const b5 = v5.at(-1);
    if (!b5 || b5.closeTimeMs <= piv.startMs || !(b5.close > b5.open)) return null; // never 1m alone
  }
  return { path: "B", subtype: "MOMENTUM", tf: "1m", anchor: piv.low,
    facts: dirBars.map((b) => ({ family: "MOMENTUM_1M", tf: "1m", barCloseMs: b.closeTimeMs })) };
}

function midlineHold(vt, v5, g, approach, defenseOk, tf, cfg, tol) {
  const mid = g.midline, hb = g.midlineHalfBand;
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
    // A response moves AWAY from the level: it does not touch the midline again.
    const isResp = (r) => r && r.low > b.low && r.low > mid + tol && r.close > r.open && r.close > b.close && range(r) > 0 &&
      body(r) / range(r) >= cfg.responseMinBodyToRange && closeLoc(r) >= cfg.responseMinCloseLocation;
    const nextOf = (list) => list.find((x) => x.startMs >= b.closeTimeMs);
    const r = cfg.midlineResponseTimeframes.map((t) => (t === tf ? vt[i + 1] : t === "5m" ? nextOf(v5) : null)).filter(isResp)
      .sort((x, y) => x.closeTimeMs - y.closeTimeMs)[0];
    const response = Boolean(r);
    const defense = defenseOk(b.closeTimeMs);
    if (!response && !defense) continue;
    const facts = [{ family: "MIDLINE_HOLD", tf, barCloseMs: b.closeTimeMs }];
    if (response) facts.push({ family: "RESPONSE", tf, barCloseMs: r.closeTimeMs });
    if (defense) facts.push({ family: "DEFENSE", tf: defense.tf, barCloseMs: defense.lastTestCloseMs });
    const cand = { path: "C", subtype: "MIDLINE_HOLD", tf, level: "MIDLINE", anchor: b.low, facts, confirmedBy: response ? "RESPONSE_BAR" : "REPEATED_DEFENSE" };
    // The real rejection pivot is the bar that went deepest toward / through the
    // midline (ties: the latest). A bar that only reached the band edge never wins
    // over one that reached the midline, and it is never the cancel anchor then.
    if (!best || b.low < best.anchor || (b.low === best.anchor)) best = cand;
  }
  return best;
}

function edgeRetest(v5, g, approach, brokenUp, cfg) {
  if (!(approach === "ABOVE" || brokenUp)) return null;
  const depth = cfg.edgeMaxDepthPctOfWidth * g.width;
  let best = null;
  v5.forEach((b, i) => {
    const ok = b.open >= g.high && b.low <= g.high + g.band && b.low >= g.high - depth && b.close >= g.high && closeLoc(b) >= cfg.edgeMinCloseLocation;
    // Held = the next completed 5m bar also closes outside; no later close back inside.
    if (ok && v5[i + 1] && !v5.slice(i + 1).some((x) => x.close < g.high)) {
      best = { path: "C", subtype: brokenUp ? "BREAK_RETEST" : "EDGE_HOLD", tf: "5m", level: "TOP", anchor: b.low,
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
  return { direction: dir, path: c.path, subtype: c.subtype, tf: c.tf, level: c.level ?? null,
    anchor: round(dir === "LONG" ? c.anchor : -c.anchor), facts, confirmedBy: c.confirmedBy ?? null,
    earliestEvidenceCloseMs: Math.min(...t), latestEvidenceCloseMs: Math.max(...t), ...extra };
}

export function buildEvidence({
  g = null, visit = null, zone = null, bars1m = [], bars5m = [], bars10m = [], price = null, now = null,
  engine22 = null, frozen = null, config = ENGINE3_V7_CONFIG,
} = {}) {
  const cfg = config.evidence, zc = config.zoneState;
  const empty = { candidates: { LONG: [], SHORT: [] }, ledger: [], arrival: { speed: "UNKNOWN" }, chop: { chop: false }, rule19: { LONG: null, SHORT: null }, blocks: {}, latestBarCloseMs: null };
  if (!g || !visit?.active || !Number.isFinite(now)) return empty;
  const inVisit = (b) => b.startMs >= visit.startedAtMs && b.closeTimeMs <= now;
  const v1 = bars1m.filter(inVisit), v5 = bars5m.filter(inVisit), v10 = bars10m.filter(inVisit);
  // Arrival and the pre-visit ATRs are frozen at the visit start (stored in the
  // state), so the 120-bar production window cannot lose them mid-visit.
  const fz = frozen?.visitId === visit.visitId ? frozen : { visitId: visit.visitId, atr1: null, atr5: null, arrival: null };
  const atr1 = fz.atr1 ?? atrBefore(bars1m, visit.startedAtMs, cfg.atrPeriod);
  const atr5 = fz.atr5 ?? atrBefore(bars5m, visit.startedAtMs, cfg.atrPeriod);
  const arrivalDone = now >= visit.startedAtMs + 3 * 60000;
  const arrival = fz.arrival ?? arrivalOf(bars1m, { ...visit, zoneWidth: g.width }, atr1, cfg);
  const frozenNext = { visitId: visit.visitId, atr1, atr5, arrival: fz.arrival ?? (arrivalDone ? arrival : null) };
  const correction = engine22?.available === true && engine22.phase === "CORRECTION";
  const chop = chopOf(v1, v5, atr1, g, zone?.medianRange5m ?? null, correction, cfg);
  const tfBars = { "5m": v5, "10m": v10 };

  // Rule 6: an unresolved rejected push blocks A/B in the push direction.
  const rej = zone?.rejection;
  const rejActive = rej && !bars5m.some((b) => b.closeTimeMs > rej.atMs && b.closeTimeMs <= now && (rej.direction === "UP" ? b.close > rej.edge : b.close < rej.edge));
  const brk = zone?.brk ?? null; // includes a reclaimed break still waiting for the rule 5 retest
  const blocks = {
    LONG: { chop: chop.chop, fastArrival: arrival.speed === "FAST" && arrival.direction === "UP", rejectedPush: Boolean(rejActive && rej.direction === "UP"), midlineOffBrokenAgainst: brk?.direction === "DOWN" },
    SHORT: { chop: chop.chop, fastArrival: arrival.speed === "FAST" && arrival.direction === "DOWN", rejectedPush: Boolean(rejActive && rej.direction === "DOWN"), midlineOffBrokenAgainst: brk?.direction === "UP" },
  };

  const candidates = { LONG: [], SHORT: [] };
  const rule19 = { LONG: null, SHORT: null };
  for (const dir of ["LONG", "SHORT"]) {
    const L = dir === "LONG";
    const gv = L ? g : flipG(g);
    const fb = (xs) => (L ? xs : xs.map(flipBar));
    const approach = L ? visit.approachSide : flipSide(visit.approachSide);
    const bl = blocks[dir];
    const abBlocked = bl.chop || bl.fastArrival || bl.rejectedPush;
    // Repeated-defense lookup for this side (from zone memory, rule 8).
    const defenseAt = (level, sinceMs = null) => {
      let best = null;
      for (const tf of cfg.defenseTimeframes) {
        const d = zone?.defense?.[`${tf}|${level}`];
        if (!d || d.side !== SIDE[dir] || d.count < cfg.defenseMinTests) continue;
        if (d.lastTestStartMs < visit.startedAtMs || now - d.lastTestCloseMs > cfg.defenseMaxAgeMs) continue;
        if (sinceMs !== null && d.lastTestCloseMs < sinceMs) continue;
        if (!best || d.count > best.count) best = { ...d, tf, level };
      }
      return best;
    };

    if (!abBlocked) {
      const a = pathA(fb(v5), L ? atr5 : atr5, gv, cfg);
      if (a) candidates[dir].push(finalize(dir, a));
      const b = pathB(fb(v1), fb(v5), atr1, approach, cfg);
      if (b) candidates[dir].push(finalize(dir, b));
    }
    if (L || config.decision.shortMidlineMirror) {
      for (const tf of cfg.midlineHoldTimeframes) {
        if (bl.midlineOffBrokenAgainst) break;
        const m = midlineHold(fb(tfBars[tf] ?? []), fb(v5), gv, approach, (since) => defenseAt("MIDLINE", since), tf, cfg, zc.touchTolPts);
        if (m) candidates[dir].push(finalize(dir, m));
      }
    }
    for (const level of ["MIDLINE", "TOP", "BOTTOM"]) {
      if (level === "MIDLINE" && bl.midlineOffBrokenAgainst) continue;
      const d = defenseAt(level);
      if (!d) continue;
      const lp = level === "MIDLINE" ? g.midline : level === "TOP" ? g.high : g.low;
      if (Number.isFinite(price) && (L ? price < lp : price > lp)) continue; // price must still be on the defenders' side
      candidates[dir].push(finalize(dir, { path: "C", subtype: "REPEATED_DEFENSE", tf: d.tf, level, anchor: L ? d.lastExtreme : -d.lastExtreme,
        facts: [{ family: "DEFENSE", tf: d.tf, barCloseMs: d.lastTestCloseMs }] }, { defenseCount: d.count, levelPrice: lp }));
    }
    const brokenView = L ? brk?.direction === "UP" : brk?.direction === "DOWN";
    const e = edgeRetest(fb(v5), gv, approach, brokenView, cfg);
    if (e) candidates[dir].push(finalize(dir, e, { level: L ? "TOP" : "BOTTOM" }));
    // Rule 19 (mirror view: a fast approach against this direction rejected at the midline).
    const b1v = fb(bars1m.filter((b) => b.closeTimeMs <= now));
    for (const tf of ["5m", "10m"]) {
      const r = reversal19(fb(tfBars[tf]), b1v, gv, atr1, tf, cfg, zc.closeBackMinPts, zc.touchTolPts);
      if (r && (!rule19[dir] || r.rejectionCloseMs > rule19[dir].rejectionCloseMs)) {
        rule19[dir] = { direction: dir, cancels: L ? "SHORT" : "LONG", ...r, extreme: round(L ? r.extreme : -r.extreme) };
      }
    }
    if (rule19[dir]?.holdConfirmedCloseMs) {
      candidates[dir].push(finalize(dir, { path: "C", subtype: "FAST_REVERSAL", tf: rule19[dir].tf, level: "MIDLINE", anchor: L ? rule19[dir].extreme : -rule19[dir].extreme,
        facts: [{ family: "REVERSAL_19", tf: rule19[dir].tf, barCloseMs: rule19[dir].rejectionCloseMs }, { family: "REVERSAL_19_HOLD", tf: rule19[dir].tf, barCloseMs: rule19[dir].holdConfirmedCloseMs }] }, { fastFlip: true }));
    }
  }

  const ledger = new Map();
  for (const dir of ["LONG", "SHORT"]) for (const c of candidates[dir]) for (const f of c.facts) {
    if (!ledger.has(f.id)) ledger.set(f.id, { id: f.id, family: f.family, direction: f.direction, tf: f.tf, barCloseMs: f.barCloseMs, usedBy: [c.subtype] });
    else if (!ledger.get(f.id).usedBy.includes(c.subtype)) ledger.get(f.id).usedBy.push(c.subtype);
  }
  return {
    candidates,
    ledger: [...ledger.values()].sort((a, b) => a.barCloseMs - b.barCloseMs || a.id.localeCompare(b.id)),
    arrival, chop, rule19, blocks,
    atr1m: atr1, atr5m: atr5, frozen: frozenNext,
    visitBars: { "1m": v1.length, "5m": v5.length, "10m": v10.length },
    latestBarCloseMs: v1.length ? v1.at(-1).closeTimeMs : null,
  };
}

export default buildEvidence;
