// Engine 3 Zone Lab — baseline scorecard core (research only; reads data passed in, writes nothing).
// Issue: Zone Lab A1 (label engine3). Umbrella #446. Passover: docs/engines/ENGINE3.md.
//
// Pure functions, environment-agnostic (Node tests + browser pane). No network, no engine imports.
// Inputs:
//   rows: compact as-of Replay rows (same fields as phaseA pullReplayRows plus extras, see README)
//   bars: completed OHLC bars [{t (bar start, epoch s), d (duration s), o, h, l, c, v}] ascending
// Rules:
//   - No lookahead in classification: the zone and Engine 3 state used at time T come from the
//     latest snapshot at or before T. Future prices are used ONLY to score outcomes.
//   - Evidence counts are descriptive, not probabilities.
//   - R uses the existing Phase A method (scorePhaseA in ../phaseA/phaseAHarness.core.js).

import { scorePhaseA, PHASE_A_RULE, azLabel } from "../phaseA/phaseAHarness.core.js";

export const ZONE_LAB_CONFIG = Object.freeze({
  midlineBandPct: 0.15,          // midline band = midline ± 15% of zone width (research parameter, not owner-locked)
  exitConfirmMin: 10,            // an episode ends after price stays fully outside the zone this long (causal)
  sessionGapMin: 30,             // a bar gap longer than this ends the episode (session break)
  horizonsMin: [10, 30, 60],     // direction-correct checkpoints
  excursionMin: 60,              // MFE / MAE window
  aplusHoldMin: 15,              // A++: no completed close beyond the far side of the midline band for this long
  aplusRunMin: 60,               // A++: price must reach the zone edge on the trade side within this window
  aplusCallLeadMin: 5,           // an Engine 3 call less than 5 min before the midline touch still counts
  tolerances: [0.10, 0.15, 0.20],// near-zone tolerance (fraction of zone width, approach side only)
  reactionPct: 0.25,             // near-miss "reaction" = moves this fraction of zone width away before entering
  chaseLookbackMin: 60,          // outside call within this long after a same-side exit = chase
  departPct: 0.15,               // a "real departure" travels at least this fraction of width beyond the edge
  returnHorizonsMin: [60, 240, 1440],
  outlierR: 5,                   // |R| above this is reported as an outlier
});

const MIN = 60e3;
const sideOf = (dir) => (dir === "LONG" ? 1 : dir === "SHORT" ? -1 : 0);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const barEndMs = (b) => (b.t + (b.d || 300)) * 1000;
const barStartMs = (b) => b.t * 1000;

/** Sort rows by snapshot time and add ms. Rows without a snapshot time are dropped. */
export function normalizeRows(rows) {
  return rows.filter((r) => r && r.snap).map((r) => ({ ...r, ms: Date.parse(r.snap) }))
    .filter((r) => Number.isFinite(r.ms)).sort((a, b) => a.ms - b.ms);
}

/** Fresh canonical calls: transition into LONG/SHORT vs the previous snapshot (same rule as scorePhaseA). */
export function freshCalls(sortedRows) {
  const out = [];
  for (let k = 1; k < sortedRows.length; k++) {
    const a = sortedRows[k - 1], b = sortedRows[k];
    if ((b.e3 === "LONG" || b.e3 === "SHORT") && b.e3 !== a.e3) out.push(b);
  }
  return out;
}

/** Position of a price relative to a zone. */
export function positionInZone(price, lo, hi, mid, cfg = ZONE_LAB_CONFIG) {
  if (![price, lo, hi].every(Number.isFinite) || !(hi > lo)) return { pos: "UNKNOWN", dist: null, pctOfWidth: null };
  const w = hi - lo, m = Number.isFinite(mid) ? mid : (lo + hi) / 2, band = cfg.midlineBandPct * w;
  if (price > hi) return { pos: "ABOVE_ZONE", dist: r2(price - hi), pctOfWidth: r2((price - hi) / w) };
  if (price < lo) return { pos: "BELOW_ZONE", dist: r2(lo - price), pctOfWidth: r2((lo - price) / w) };
  const fromMid = price - m;
  const pos = Math.abs(fromMid) <= band ? "MIDLINE_BAND" : fromMid > 0 ? "TOP_HALF" : "BOTTOM_HALF";
  return { pos, dist: r2(fromMid), pctOfWidth: r2(fromMid / w) };
}

/** As-of lookup: latest zone row at or before ms (strict, no lookahead). */
export function makeZoneAsOf(sortedRows) {
  const z = sortedRows.filter((r) => r.zid && Number.isFinite(r.zlo) && Number.isFinite(r.zhi));
  return (ms) => {
    let lo = 0, hi = z.length - 1, best = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (z[m].ms <= ms) { best = z[m]; lo = m + 1; } else hi = m - 1; }
    return best;
  };
}
export function makeRowAsOf(sortedRows) {
  return (ms) => {
    let lo = 0, hi = sortedRows.length - 1, best = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (sortedRows[m].ms <= ms) { best = sortedRows[m]; lo = m + 1; } else hi = m - 1; }
    return best;
  };
}

/** Price at ms = close of the last bar completed at or before ms. */
export function makePriceAt(bars) {
  return (ms) => {
    let lo = 0, hi = bars.length - 1, best = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (barEndMs(bars[m]) <= ms) { best = bars[m]; lo = m + 1; } else hi = m - 1; }
    return best ? best.c : null;
  };
}
const barsBetween = (bars, fromMs, toMs) => bars.filter((b) => barStartMs(b) >= fromMs && barEndMs(b) <= toMs);

/**
 * Zone episodes: entry into the authorized zone (as of bar close) until price has stayed fully
 * outside for exitConfirmMin (exit time = first fully-outside bar), the authorized zone changes,
 * or a session gap. Zone bounds are frozen at entry.
 */
export function buildEpisodes(bars, zoneAsOf, cfg = ZONE_LAB_CONFIG) {
  const eps = []; let cur = null, prevBar = null, prevZone = null;
  const close = (reason, bar) => {
    if (!cur) return;
    cur.exitMs = cur.outsideSinceMs ?? (bar ? barStartMs(bar) : cur.lastInMs);
    cur.exitReason = reason; cur.confirmMs = bar ? barEndMs(bar) : cur.exitMs;
    delete cur.outsideSinceMs; eps.push(cur); cur = null;
  };
  for (const b of bars) {
    if (prevBar && barStartMs(b) - barEndMs(prevBar) > cfg.sessionGapMin * MIN) close("SESSION_GAP", null);
    const z = zoneAsOf(barEndMs(b));
    if (cur && (!z || z.zid !== cur.zid)) close("ZONE_SWITCH", null);
    if (z) {
      const touches = b.l <= z.zhi && b.h >= z.zlo;
      if (!cur && touches) {
        const pz = prevZone && prevZone.zid === z.zid ? prevZone : z;
        const entrySide = !prevBar ? "UNKNOWN" : prevBar.c > pz.zhi ? "ABOVE" : prevBar.c < pz.zlo ? "BELOW" : "INSIDE";
        cur = { id: `${z.zid}@${b.t}`, zid: z.zid, cand: z.cand, lo: z.zlo, hi: z.zhi, mid: z.zmid ?? (z.zlo + z.zhi) / 2,
          startMs: barStartMs(b), lastInMs: barEndMs(b), entrySide, exitSide: null, bars: 0 };
      }
      if (cur) {
        const inside = b.l <= cur.hi && b.h >= cur.lo;
        if (inside) { cur.lastInMs = barEndMs(b); cur.outsideSinceMs = null; cur.bars++; cur.exitSide = null; }
        else {
          if (cur.outsideSinceMs == null) { cur.outsideSinceMs = barStartMs(b); cur.exitSide = b.l > cur.hi ? "ABOVE" : "BELOW"; }
          if (barEndMs(b) - cur.outsideSinceMs >= cfg.exitConfirmMin * MIN) close("EXIT", b);
        }
      }
    }
    prevBar = b; prevZone = z;
  }
  if (cur) { cur.exitMs = cur.outsideSinceMs ?? null; cur.exitReason = "OPEN_AT_DATA_END"; eps.push(cur); }
  return eps;
}

/** Outcome of one call in points: direction correct at checkpoints, MFE, MAE. */
export function scoreCallPath(dir, entry, ms, bars, priceAt, cfg = ZONE_LAB_CONFIG) {
  const s = sideOf(dir); const out = { at: {}, mfe: null, mae: null };
  const lastEnd = bars.length ? barEndMs(bars[bars.length - 1]) : 0;
  for (const h of cfg.horizonsMin) {
    const t = ms + h * MIN;
    if (t > lastEnd) { out.at[h] = { verdict: "NO_DATA", move: null }; continue; }
    const p = priceAt(t); const mv = p == null ? null : (p - entry) * s;
    out.at[h] = { verdict: mv == null ? "NO_DATA" : mv > 0 ? "RIGHT" : mv < 0 ? "WRONG" : "FLAT", move: r2(mv) };
  }
  const win = barsBetween(bars, ms, ms + cfg.excursionMin * MIN);
  if (win.length) {
    out.mfe = r2(Math.max(0, ...win.map((b) => (s > 0 ? b.h - entry : entry - b.l))));
    out.mae = r2(Math.max(0, ...win.map((b) => (s > 0 ? entry - b.l : b.h - entry))));
  }
  return out;
}

/**
 * Phase A R for an arbitrary entry, by calling scorePhaseA itself on a two-row tape
 * (so stop/target/horizon stay byte-identical to the existing method).
 */
export function phaseAR(dir, entry, ms, zone, bars5, zoneList = []) {
  const snap0 = new Date(ms - 60e3).toISOString(), snap1 = new Date(ms).toISOString();
  const base = { day: "x", cand: zone.cand ?? null, zid: zone.zid ?? "z", zlo: zone.lo, zhi: zone.hi, zmid: zone.mid, price: entry };
  const extra = zoneList.map((z, i) => ({ ...base, tm: `z${i}`, snap: new Date(ms - 120e3 - i).toISOString(), zid: `zl${i}`, zlo: z.lo, zhi: z.hi, e3: null }));
  const rows = [...extra, { ...base, tm: "a", snap: snap0, e3: null }, { ...base, tm: "b", snap: snap1, e3: dir }];
  const res = scorePhaseA(rows, bars5);
  return res.e3Calls[0]?.R ?? null;
}

/** Missed A++: midline pullback that held and then ran to the trade-side edge, with no Engine 3 call. */
export function findAplus(ep, bars, rowAsOf, calls, cfg = ZONE_LAB_CONFIG) {
  const w = ep.hi - ep.lo, band = cfg.midlineBandPct * w, out = [];
  const epBars = bars.filter((b) => barStartMs(b) >= ep.startMs && barStartMs(b) < (ep.exitMs ?? Infinity));
  for (const dir of ["LONG", "SHORT"]) {
    const s = sideOf(dir); let armed = ep.entrySide === (s > 0 ? "ABOVE" : "BELOW");
    for (let i = 0; i < epBars.length; i++) {
      const b = epBars[i];
      // armed once price has been on the trade side of the band (top half for LONG)
      if (s > 0 ? b.c > ep.mid + band : b.c < ep.mid - band) armed = true;
      const touched = s > 0 ? b.l <= ep.mid + band && b.l >= ep.mid - band : b.h >= ep.mid - band && b.h <= ep.mid + band;
      if (!armed || !touched) continue;
      const touchMs = barStartMs(b), runEnd = touchMs + cfg.aplusRunMin * MIN;
      const after = bars.filter((x) => barStartMs(x) > touchMs && barStartMs(x) <= runEnd);
      let held = true, ranMs = null;
      for (const x of after) {
        const broke = s > 0 ? x.c < ep.mid - band : x.c > ep.mid + band;
        if (broke && barEndMs(x) <= touchMs + cfg.aplusHoldMin * MIN) { held = false; break; }
        if (broke) break; // failed before the run completed
        if (s > 0 ? x.h >= ep.hi : x.l <= ep.lo) { ranMs = barEndMs(x); break; }
      }
      if (!held || ranMs == null) continue;
      const rowAtTouch = rowAsOf(touchMs);
      const alreadyHeld = rowAtTouch?.e3 === dir;
      const caught = calls.find((c) => c.e3 === dir && c.ms > touchMs - cfg.aplusCallLeadMin * MIN && c.ms <= ranMs);
      const touchPrice = s > 0 ? b.l : b.h;
      const runPts = Math.max(...after.filter((x) => barStartMs(x) <= runEnd).map((x) => (s > 0 ? x.h - touchPrice : touchPrice - x.l)));
      out.push({ dir, touchMs, touchAz: azLabel(touchMs), ranMs, minutesToEdge: Math.round((ranMs - touchMs) / MIN),
        status: caught ? "CAUGHT" : alreadyHeld ? "ALREADY_HELD" : "MISSED", callAz: caught ? azLabel(caught.ms) : null,
        e3AtTouch: rowAtTouch?.e3 ?? null, runPts60: r2(runPts), mirrorPendingOwner: dir === "SHORT" });
      break; // first qualifying A++ per direction per episode
    }
  }
  return out;
}

/** Return rate after real departures (same zone bounds, regardless of later authorization). */
export function departureReturns(episodes, bars, cfg = ZONE_LAB_CONFIG) {
  const lastEnd = bars.length ? barEndMs(bars[bars.length - 1]) : 0;
  return episodes.filter((e) => e.exitReason === "EXIT" && e.exitSide).map((e) => {
    const w = e.hi - e.lo, s = e.exitSide === "ABOVE" ? 1 : -1; let maxBeyond = 0, returnMs = null;
    for (const b of bars) {
      if (barStartMs(b) < e.exitMs) continue;
      if (b.l <= e.hi && b.h >= e.lo) { returnMs = barStartMs(b); break; }
      maxBeyond = Math.max(maxBeyond, s > 0 ? b.h - e.hi : e.lo - b.l);
    }
    const real = maxBeyond >= cfg.departPct * w;
    const byHorizon = {};
    for (const h of cfg.returnHorizonsMin) {
      const t = e.exitMs + h * MIN;
      byHorizon[h] = returnMs != null && returnMs <= t ? "RETURNED" : t > lastEnd ? "CENSORED" : "NO_RETURN";
    }
    return { id: e.id, exitSide: e.exitSide, real, beyondPts: r2(maxBeyond), beyondPctWidth: r2(maxBeyond / w),
      minutesToReturn: returnMs != null ? Math.round((returnMs - e.exitMs) / MIN) : null, byHorizon };
  });
}

/** Near-zone tolerance study: approach-side near misses (reactions caught) and outside calls admitted. */
export function toleranceStudy(bars, zoneAsOf, calls, episodes, priceAt, bars5, cfg = ZONE_LAB_CONFIG, zoneList = []) {
  const res = {};
  for (const tol of cfg.tolerances) {
    const near = []; let open = null;
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i], p = bars[i - 1], z = zoneAsOf(barEndMs(b));
      if (!z) { open = null; continue; }
      const w = z.zhi - z.zlo, band = tol * w;
      const aboveNear = b.l > z.zhi && b.l <= z.zhi + band && b.l < p.l;   // coming down toward the top
      const belowNear = b.h < z.zlo && b.h >= z.zlo - band && b.h > p.h;   // coming up toward the bottom
      if (!aboveNear && !belowNear) { open = null; continue; }
      if (open && open.zid === z.zid) continue;                          // one event per approach
      const dir = aboveNear ? "LONG" : "SHORT", s = sideOf(dir), ext = aboveNear ? b.l : b.h, ms = barEndMs(b);
      // outcome: did price react away by reactionPct*width before entering the zone (within 60 min)?
      let verdict = "NO_REACTION";
      for (const x of bars) {
        if (barStartMs(x) < ms) continue; if (barStartMs(x) > ms + 60 * MIN) break;
        if (x.l <= z.zhi && x.h >= z.zlo) { verdict = "ENTERED_ZONE"; break; }
        if ((s > 0 ? x.h - ext : ext - x.l) >= cfg.reactionPct * w) { verdict = "REACTED"; break; }
      }
      const path = scoreCallPath(dir, b.c, ms, bars, priceAt, cfg);
      const R = bars5 ? phaseAR(dir, b.c, ms, { zid: z.zid, cand: z.cand, lo: z.zlo, hi: z.zhi, mid: z.zmid }, bars5, zoneList) : null;
      near.push({ az: azLabel(ms), dir, zid: z.zid, gapPctWidth: r2((aboveNear ? b.l - z.zhi : z.zlo - b.h) / w), verdict, path, R });
      open = { zid: z.zid };
    }
    // Engine 3 calls made outside the zone but within the band on the side price is on
    const admitted = calls.filter((c) => c.where && (c.where.pos === "ABOVE_ZONE" || c.where.pos === "BELOW_ZONE") && c.where.pctOfWidth <= tol)
      .map((c) => {
        const side = c.where.pos === "ABOVE_ZONE" ? "ABOVE" : "BELOW";
        const recentExit = episodes.some((e) => e.zid === c.zid && e.exitSide === side && e.exitMs != null && c.ms >= e.exitMs && c.ms - e.exitMs <= cfg.chaseLookbackMin * MIN);
        const awayFromZone = (side === "ABOVE" && c.e3 === "LONG") || (side === "BELOW" && c.e3 === "SHORT");
        return { ...c, kind: recentExit && awayFromZone ? "CHASE" : awayFromZone ? "APPROACH_REACTION" : "INTO_ZONE" };
      });
    res[tol] = { nearMisses: near, admittedCalls: admitted };
  }
  return res;
}

/** Aggregate helpers. */
const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : null);
export function summarizeCalls(calls, cfg = ZONE_LAB_CONFIG) {
  const s = { calls: calls.length, byDir: { LONG: 0, SHORT: 0 }, byPos: {}, at: {}, mfeAvg: null, maeAvg: null, R: null };
  for (const c of calls) { s.byDir[c.e3] = (s.byDir[c.e3] || 0) + 1; s.byPos[c.where?.pos || "UNKNOWN"] = (s.byPos[c.where?.pos || "UNKNOWN"] || 0) + 1; }
  for (const h of cfg.horizonsMin) {
    const v = calls.map((c) => c.path?.at?.[h]?.verdict).filter((x) => x && x !== "NO_DATA");
    const right = v.filter((x) => x === "RIGHT").length;
    s.at[h] = { scored: v.length, right, wrong: v.filter((x) => x === "WRONG").length, rightPct: pct(right, v.length) };
  }
  const m = calls.filter((c) => c.path?.mfe != null);
  if (m.length) { s.mfeAvg = r2(m.reduce((a, c) => a + c.path.mfe, 0) / m.length); s.maeAvg = r2(m.reduce((a, c) => a + c.path.mae, 0) / m.length); }
  const rs = calls.map((c) => c.R?.r).filter(Number.isFinite);
  if (rs.length) {
    const sorted = [...rs].sort((a, b) => a - b), ex = rs.filter((r) => Math.abs(r) <= cfg.outlierR);
    s.R = { scored: rs.length, wins: rs.filter((r) => r > 0).length, stops: calls.filter((c) => c.R?.how === "stop").length,
      net: r2(rs.reduce((a, b) => a + b, 0)), netExOutliers: r2(ex.reduce((a, b) => a + b, 0)), outliers: rs.length - ex.length,
      median: sorted[Math.floor(sorted.length / 2)], maxR: sorted[sorted.length - 1] };
  }
  return s;
}

/**
 * Full baseline scorecard.
 * @param rows   compact Replay rows
 * @param bars   base bars for episodes/paths (5m where available, 10m earlier), each with d
 * @param bars5  bars passed to scorePhaseA for R (default = bars)
 */
export function buildScorecard(rows, bars, { bars5 = bars, cfg = ZONE_LAB_CONFIG } = {}) {
  const sorted = normalizeRows(rows);
  const zoneAsOf = makeZoneAsOf(sorted), rowAsOf = makeRowAsOf(sorted), priceAt = makePriceAt(bars);
  const live = sorted.filter((r) => r.shadow !== true), shadow = sorted.filter((r) => r.shadow === true);
  const episodes = buildEpisodes(bars, zoneAsOf, cfg);
  // R by the existing method, joined by snapshot key
  const phaseA = scorePhaseA(live, bars5, { ...PHASE_A_RULE });
  const rByKey = Object.fromEntries(phaseA.e3Calls.map((c) => [c.snapshot, c]));
  const calls = freshCalls(live).map((c) => {
    const z = c.zid ? { zid: c.zid, lo: c.zlo, hi: c.zhi, mid: c.zmid } : null;
    const where = z ? positionInZone(c.price, z.lo, z.hi, z.mid, cfg) : { pos: "NO_ZONE", dist: null, pctOfWidth: null };
    const ep = episodes.find((e) => e.zid === c.zid && c.ms >= e.startMs && c.ms <= (e.confirmMs ?? e.exitMs ?? Infinity));
    const path = Number.isFinite(c.price) ? scoreCallPath(c.e3, c.price, c.ms, bars, priceAt, cfg) : null;
    const pa = rByKey[`${c.day} ${c.tm}`];
    return { key: `${c.day} ${c.tm}`, day: c.day, az: azLabel(c.ms), ms: c.ms, e3: c.e3, quality: c.e3q, price: c.price, zid: c.zid,
      where, episodeId: ep?.id ?? null, late: where.pos === "ABOVE_ZONE" || where.pos === "BELOW_ZONE", path, R: pa?.R ?? null,
      q6: c.q6, e6: c.e6, bias: c.bias };
  });
  // flip-flops per episode
  const epStats = episodes.map((e) => {
    const ec = calls.filter((c) => c.episodeId === e.id);
    let flips = 0; for (let k = 1; k < ec.length; k++) if (ec[k].e3 !== ec[k - 1].e3) flips++;
    const aplus = findAplus(e, bars, rowAsOf, calls, cfg);
    return { id: e.id, day: azLabel(e.startMs).slice(0, 5), startAz: azLabel(e.startMs), exitAz: e.exitMs ? azLabel(e.exitMs) : null,
      minutes: e.exitMs ? Math.round((e.exitMs - e.startMs) / MIN) : null, entrySide: e.entrySide, exitSide: e.exitSide, exitReason: e.exitReason,
      widthPts: r2(e.hi - e.lo), calls: ec.length, flips, aplus };
  });
  const returns = departureReturns(episodes, bars, cfg);
  const zoneList = Object.values(Object.fromEntries(live.filter((r) => r.zid && Number.isFinite(r.zlo)).map((r) => [r.zid, { lo: r.zlo, hi: r.zhi }])));
  const tol = toleranceStudy(bars, zoneAsOf, calls, episodes, priceAt, bars5, cfg, zoneList);
  const aplusAll = epStats.flatMap((e) => e.aplus.map((a) => ({ ...a, episodeId: e.id })));
  const retSum = (list) => Object.fromEntries(cfg.returnHorizonsMin.map((h) => {
    const v = list.map((x) => x.byHorizon[h]).filter((x) => x !== "CENSORED"), ret = v.filter((x) => x === "RETURNED").length;
    return [h, { departures: v.length, returned: ret, returnPct: pct(ret, v.length), neverReturnedPct: pct(v.length - ret, v.length) }];
  }));
  const tolSum = Object.fromEntries(Object.entries(tol).map(([k, v]) => {
    const nm = v.nearMisses, ad = v.admittedCalls;
    const kinds = ["CHASE", "APPROACH_REACTION", "INTO_ZONE"];
    return [k, {
      nearMisses: nm.length, reacted: nm.filter((x) => x.verdict === "REACTED").length, enteredAnyway: nm.filter((x) => x.verdict === "ENTERED_ZONE").length,
      nearMissPaths: summarizeCalls(nm.map((x) => ({ e3: x.dir, where: { pos: "NEAR" }, path: x.path, R: x.R })), cfg),
      admitted: Object.fromEntries(kinds.map((kd) => [kd, summarizeCalls(ad.filter((x) => x.kind === kd), cfg)])),
    }];
  }));
  const days = [...new Set(calls.map((c) => c.day))].sort();
  const daily = days.map((d) => {
    const dc = calls.filter((c) => c.day === d), de = epStats.filter((e) => e.day === d.slice(5));
    return { day: d, ...summarizeCalls(dc, cfg), late: dc.filter((c) => c.late).length, episodes: de.length,
      flips: de.reduce((a, e) => a + e.flips, 0), missedAplus: de.flatMap((e) => e.aplus).filter((a) => a.status === "MISSED").length };
  });
  return {
    schema: "engine3.zoneLab.baseline.v1", cfg,
    provenance: { replay: "VERIFIED_AS_OF", bars: "RETROSPECTIVE_REST_ARRIVAL_FINALITY_CONTRACT_UNKNOWN", R: "scorePhaseA (PR #390) unchanged" },
    summary: {
      snapshots: rows.length, liveRows: live.length, shadowRows: shadow.length,
      shadow: shadow.length ? "PRESENT_NOT_SCORED_IN_A1" : "NO_SHADOW_ENGINE3_IN_REPLAY",
      calls: summarizeCalls(calls, cfg),
      inEpisode: calls.filter((c) => c.episodeId).length,
      late: { total: calls.filter((c) => c.late).length, summary: summarizeCalls(calls.filter((c) => c.late), cfg) },
      inZone: summarizeCalls(calls.filter((c) => !c.late && c.where.pos !== "NO_ZONE"), cfg),
      episodes: { total: episodes.length, withCalls: epStats.filter((e) => e.calls > 0).length,
        withFlips: epStats.filter((e) => e.flips > 0).length, flips: epStats.reduce((a, e) => a + e.flips, 0),
        maxFlips: Math.max(0, ...epStats.map((e) => e.flips)) },
      aplus: { opportunities: aplusAll.length,
        long: { total: aplusAll.filter((a) => a.dir === "LONG").length, missed: aplusAll.filter((a) => a.dir === "LONG" && a.status === "MISSED").length,
          caught: aplusAll.filter((a) => a.dir === "LONG" && a.status === "CAUGHT").length, alreadyHeld: aplusAll.filter((a) => a.dir === "LONG" && a.status === "ALREADY_HELD").length },
        shortMirror: { total: aplusAll.filter((a) => a.dir === "SHORT").length, missed: aplusAll.filter((a) => a.dir === "SHORT" && a.status === "MISSED").length,
          caught: aplusAll.filter((a) => a.dir === "SHORT" && a.status === "CAUGHT").length, alreadyHeld: aplusAll.filter((a) => a.dir === "SHORT" && a.status === "ALREADY_HELD").length } },
      returns: { all: retSum(returns), realDepartures: retSum(returns.filter((x) => x.real)) },
      tolerance: tolSum,
      phaseA: phaseA.summary.e3,
    },
    daily, episodes: epStats, calls, returns, tolerance: tol, aplus: aplusAll,
  };
}
