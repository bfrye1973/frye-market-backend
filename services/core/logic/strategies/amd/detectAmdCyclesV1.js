// Strategies S1 (owner 2026-12-01): AMD cycle (ICT) research detector on closed 10m ES bars.
// Accumulation -> Manipulation (sweep + reclaim) -> FVG / displacement -> Distribution (expansion).
// Built on the unreviewed Engine 22 "A13" work-in-progress (never pushed), reviewed and corrected.
//
// RESEARCH AND CONFIRMATION ONLY: never Engine 6 permission, never a buy/sell instruction, never
// touches zones, Render or Rithmic. Pure function of the bars it is given. Point in time: a bar
// counts only once closed (bar start + 10m <= asOf); every state change is stamped at the close of
// the bar that caused it; no step reads a later bar. Both directions.
//
// Thresholds are the owner's v1 starting values (passover §4). Tuning needs the owner's approval.

export const AMD_SCHEMA = "strategies.amdCycle.v1";
export const AMD_EVENT_TYPES = Object.freeze(["AMD_ACCUMULATION", "AMD_SWEEP", "AMD_SWEEP_EXTENDED", "AMD_FVG", "AMD_RETEST", "AMD_TARGET_HIT", "AMD_INVALIDATED"]);
export const BAR_MS = 600000;
const TICK = 0.25;

export const AMD_CONFIG = Object.freeze({
  // Owner spec (v1 starting values)
  atrPeriod: 14,                 // ATR(14) on closed 10m bars (simple mean of true range)
  minAccumulationBars: 6,        // >= 6 consecutive closed bars
  maxRangeAtr: 1.0,              // total high-low range <= 1.0 x ATR
  sweepMinTicks: 1,              // a wick past an edge by >= 1 tick (0.25)
  reclaimMaxBars: 2,             // a close back inside within <= 2 closed bars (20 min of clock time) after the sweep bar
  displacementBodyAtr: 1.0,      // middle FVG bar body >= 1.0 x ATR
  confluencePoints: 3,           // Fib within 3 pts of the sweep extreme (tag)
  zoneTolerancePct: 0.15,        // Engine 26 zone: 15% of zone width on the approach side (owner §8, tag)
  targetRatios: [1, 1.272, 1.618],
  // Research parameters (not owner rules; reported with every output)
  displacementAtrRef: "BAR1",    // ATR as of bar 1 of the FVG (before the displacement bar)
  fvgMaxBarsAfterSweep: 12,      // the FVG must complete within 12 x 10m = 2 h of clock time after the reclaim, else EXPIRED
  setupMaxBars: 288,             // a setup closes as EXPIRED 288 x 10m = 48 h of clock time after the reclaim
  swingStrength: 2,              // "last confirmed swing" = pivot with 2 bars each side, confirmed before the sweep
  // Sensitivity option (owner diagram 12/02, Case Study 002). NOT the owner's rule; default STRICT.
  // STRICT: reclaim within reclaimMaxBars; before the FVG, a close beyond the sweep extreme invalidates.
  // BOX:    the manipulation may stay outside the range like the diagram's "manipulation box":
  //         - a sweep may reclaim within manipulationMaxBars (and the range is ended as a break only
  //           after more than that many closes outside it);
  //         - before the FVG, a close beyond the extreme does not invalidate: the extreme follows it;
  //         - the manipulation leg (sweep start -> latest new extreme) is capped at manipulationMaxBars of
  //           clock time (a bar starting at most 12 bars after the sweep bar); a new extreme after that invalidates (MANIPULATION_TOO_LONG);
  //         - the FVG window runs from the latest new extreme;
  //         - once the FVG forms, the STRICT invalidation rules apply unchanged.
  manipulationMode: "STRICT",
  manipulationMaxBars: 12,       // BOX only: 12 x 10m = 2 h of clock time
});

const tick = v => Math.round(v / TICK) * TICK;
const r2 = v => Math.round(v * 100) / 100;
const iso = ms => new Date(ms).toISOString();
const num = x => (typeof x === "number" && Number.isFinite(x) ? x : (x != null && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null));

// Session tag (owner): OVERNIGHT = 17:00-08:30 America/Chicago (DST-aware), else RTH.
const CT = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function sessionOf(ms) {
  const [h, m] = CT.format(new Date(ms)).split(":").map(Number);
  const mins = h * 60 + m;
  return mins >= 17 * 60 || mins < 8 * 60 + 30 ? "OVERNIGHT" : "RTH";
}

// Closed, de-duplicated, time-sorted bars. Times may be seconds, ms or ISO strings.
export function normalizeBars(raw, asOfMs = null) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).map(b => {
    const t0 = b?.time ?? b?.t ?? b?.tSec ?? b?.timestamp;
    const t = typeof t0 === "string" && !/^\d+(\.\d+)?$/.test(t0) ? Date.parse(t0) : Number(t0);
    const ms = Number.isFinite(t) ? (t < 1e11 ? t * 1000 : t) : NaN;
    return { t: ms, o: num(b?.open ?? b?.o), h: num(b?.high ?? b?.h), l: num(b?.low ?? b?.l), c: num(b?.close ?? b?.c) };
  }).filter(b => Number.isFinite(b.t) && b.h !== null && b.l !== null && b.c !== null && b.l <= b.h &&
      (!Number.isFinite(asOfMs) || b.t + BAR_MS <= asOfMs))
    .sort((a, b) => a.t - b.t)
    .filter(b => (seen.has(b.t) ? false : (seen.add(b.t), true)));
}

export function atrSeries(bars, period) {
  const out = new Array(bars.length).fill(null), trs = [];
  for (let i = 0; i < bars.length; i++) {
    // After a data gap (halt, weekend, missing bars) the reopen jump is left out of the true range.
    const b = bars[i], p = i > 0 && b.t - bars[i - 1].t === BAR_MS ? bars[i - 1] : null;
    trs.push(p ? Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c)) : b.h - b.l);
    if (trs.length >= period) out[i] = trs.slice(-period).reduce((a, x) => a + x, 0) / period;
  }
  return out;
}

// Last swing high/low whose pivot is confirmed (k bars each side) by bars that close before `before`.
function lastSwing(bars, before, k, kind) {
  for (let i = before - 1 - k; i >= k; i--) {
    const v = kind === "LOW" ? bars[i].l : bars[i].h;
    let ok = true;
    for (let j = 1; j <= k && ok; j++) ok = kind === "LOW" ? (bars[i - j].l > v && bars[i + j].l > v) : (bars[i - j].h < v && bars[i + j].h < v);
    if (ok) return { price: v, at: iso(bars[i].t), confirmedAtUtc: iso(bars[i + k].t + BAR_MS) };
  }
  return null;
}

// Confluence tags for a sweep: TAGS ONLY, never gates. The context is the caller's read (the live
// wave-read sections); it is not point in time for older sweeps, so it is labeled contextAsOfRead.
export function confluenceTags({ side, extreme, sweepHigh, sweepLow }, ctx, cfg = AMD_CONFIG) {
  const out = { engine26Zone: { status: "UNAVAILABLE" }, engine22Fib: { status: "UNAVAILABLE" }, engine18: { status: "UNAVAILABLE" }, contextAsOfRead: true };
  const z = ctx?.engine26Zone;
  if (z?.status === "OK" && z.active === true && num(z.low) !== null && num(z.high) !== null) {
    const tol = r2((z.high - z.low) * cfg.zoneTolerancePct);
    // Approach side: a LOW-side sweep comes down into the zone from above (tolerance above the zone
    // high); a HIGH-side sweep comes up from below (tolerance below the zone low).
    const lo = side === "HIGH" ? z.low - tol : z.low, hi = side === "LOW" ? z.high + tol : z.high;
    const touches = sweepHigh >= lo && sweepLow <= hi;
    const inside = sweepHigh >= z.low && sweepLow <= z.high;
    out.engine26Zone = { status: touches ? "TAGGED" : "NONE_NEAR", zoneId: z.zoneId ?? null, low: z.low, high: z.high, midline: z.midline ?? null,
      tolerancePoints: tol, ...(touches ? { touch: inside ? "INSIDE_ZONE" : "WITHIN_TOLERANCE" } : {}) };
  } else if (z?.status === "OK") out.engine26Zone = { status: "NO_ACTIVE_ZONE" };
  if (ctx?.fibLevels && typeof ctx.fibLevels === "object") {
    const fibs = [];
    for (const [degree, f] of Object.entries(ctx.fibLevels)) {
      if (!f || typeof f !== "object") continue;
      for (const map of ["levels", "retracementLevels"]) for (const l of Array.isArray(f[map]) ? f[map] : []) {
        const p = num(l?.price);
        if (p !== null && Math.abs(p - extreme) <= cfg.confluencePoints) fibs.push({ degree, map, key: l.key ?? null, price: p, distance: r2(Math.abs(p - extreme)) });
      }
    }
    out.engine22Fib = fibs.length ? { status: "TAGGED", levels: fibs.sort((a, b) => a.distance - b.distance).slice(0, 4) } : { status: "NONE_NEAR" };
  }
  const e18 = ctx?.engine18;
  if (e18?.status === "OK") {
    // Only lines whose state is a sweep or absorption count (not plain touches or approaches).
    const liq = x => x?.absorbed === true || /SWEEP|SWEPT|ABSORB/i.test(String(x?.state ?? ""));
    const lines = [...(e18.mapLines ?? []), ...(e18.waveAnchorLevels ?? [])].filter(x => num(x?.price) !== null && Math.abs(x.price - extreme) <= cfg.confluencePoints && liq(x));
    out.engine18 = lines.length ? { status: "TAGGED", lines: lines.slice(0, 4).map(x => ({ price: x.price, state: x.state ?? null, side: x.side ?? null, absorbed: x.absorbed ?? null })) } : { status: "NONE_NEAR" };
  }
  return out;
}

const overlaps = (b, lo, hi) => Math.min(b.h, hi) - Math.max(b.l, lo) > 0;

// Runs the state machines over closed bars.
// One accumulation range is tracked at a time. Each edge can be swept once; each confirmed sweep
// becomes its own setup (a sweep of the range LOW sets up a BULLISH cycle, of the HIGH a BEARISH one).
// context = { engine26Zone, fibLevels, engine18 } for tags only.
// contract = { code, basis, rollWindows: [{ from, to, fromContract, toContract }] } (AZ dates, inclusive).
export function detectAmdCyclesV1({ bars: rawBars = [], asOfMs = null, config = {}, context = null, contract = null } = {}) {
  const cfg = { ...AMD_CONFIG, ...config };
  const BOX = cfg.manipulationMode === "BOX";
  const reclaimWin = BOX ? cfg.manipulationMaxBars : cfg.reclaimMaxBars;
  const bars = normalizeBars(rawBars, asOfMs);
  const atr = atrSeries(bars, cfg.atrPeriod);
  const contiguous = k => k > 0 && bars[k].t - bars[k - 1].t === BAR_MS;
  // Windows are clock time measured from bar starts (a 10m bar = 600000 ms), so a halt or weekend counts.
  const elapsed = (a, b) => bars[b].t - bars[a].t;
  const rollWins = (Array.isArray(contract?.rollWindows) ? contract.rollWindows : []).map(w => ({ ...w,
    fromMs: Date.parse(`${w.from}T07:00:00Z`), toMs: Date.parse(`${w.to}T07:00:00Z`) + 86400000 })) // AZ = UTC-7
    .filter(w => Number.isFinite(w.fromMs) && Number.isFinite(w.toMs));
  const contractTag = (fromMs, toMs) => {
    const hit = rollWins.find(w => fromMs < w.toMs && toMs > w.fromMs);
    return { code: contract?.code ?? null, basis: contract?.basis ?? "UNKNOWN",
      rollWindow: !rollWins.length ? "UNKNOWN" : hit ? (fromMs < hit.fromMs || toMs > hit.toMs ? "SPANS_ROLL_BOUNDARY" : "INSIDE_ROLL_WINDOW") : "OUTSIDE",
      ...(hit ? { roll: { from: hit.from, to: hit.to, fromContract: hit.fromContract ?? null, toContract: hit.toContract ?? null } } : {}) };
  };
  const ranges = [], setups = [], events = [];
  const closeMs = k => bars[k].t + BAR_MS;
  const closeAt = k => iso(closeMs(k));
  const ev = (type, owner, k, extra = {}) => {
    const { idSuffix, ...rest } = extra;
    events.push({ id: `AMD:${type}:${owner.direction ?? "RANGE"}:${owner.rangeStartUtc ?? owner.startUtc}:${iso(bars[k].t)}${idSuffix ? ":" + idSuffix : ""}`,
      type, setupId: owner.id, ms: closeMs(k), barStart: iso(bars[k].t), direction: owner.direction ?? null,
      session: owner.session ?? sessionOf(bars[k].t), researchOnly: true, ...rest });
  };
  const rangeOf = (a, b) => { let h = -Infinity, l = Infinity; for (let k = a; k <= b; k++) { h = Math.max(h, bars[k].h); l = Math.min(l, bars[k].l); } return { h, l }; };
  const rangePub = r => ({ startUtc: r.startUtc, endUtc: r.endUtc, high: r.high, low: r.low, mid: r.mid, height: r2(r.high - r.low), bars: r.bars, atr: r.atr, session: r.session });
  let runStart = null, R = null;
  const live = [];

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], A = atr[i];
    for (const st of [...live]) step(st, i);
    // A data gap (> 10 min between bars: daily halt, weekend, missing bars) ends the active range.
    if (R && !contiguous(i)) {
      for (const sd of Object.values(R.sides)) if (sd.state === "PENDING") sd.state = "GAP_INTERRUPTED";
      // Knowable only when the first bar after the gap closes (stamped there); the last bar before the gap is kept too.
      R.state = "GAP_INTERRUPTED"; R.endedUtc = closeAt(i); R.lastBarBeforeGapUtc = closeAt(i - 1); R = null; runStart = null;
    }
    // ---- 1. ACCUMULATION (only while no range is active) ----
    if (!R) {
      // Each bar must overlap the prior range of the run, and the run cannot span a data gap.
      if (runStart === null || !contiguous(i)) runStart = i;
      else { const p = rangeOf(runStart, i - 1); if (!overlaps(b, p.l, p.h)) runStart = i; }
      if (A === null) continue;
      while (runStart < i && (() => { const r = rangeOf(runStart, i); return r.h - r.l > cfg.maxRangeAtr * A; })()) runStart++;
      const r = rangeOf(runStart, i);
      if (i - runStart + 1 >= cfg.minAccumulationBars && r.h - r.l <= cfg.maxRangeAtr * A) {
        R = { id: `AMD:${iso(bars[runStart].t)}`, startUtc: iso(bars[runStart].t), endUtc: closeAt(i), high: r.h, low: r.l, mid: tick((r.h + r.l) / 2),
          bars: i - runStart + 1, atr: r2(A), session: sessionOf(bars[runStart].t), state: "ACCUMULATING", sides: {}, outsideCloses: 0 };
        ranges.push(R);
        ev("AMD_ACCUMULATION", R, i, { range: rangePub(R) });
      }
      continue;
    }
    // ---- 2. MANIPULATION (sweep + reclaim) on the active range ----
    for (const [side, ext] of [["HIGH", b.h - R.high], ["LOW", R.low - b.l]]) {
      if (ext >= cfg.sweepMinTicks * TICK && !R.sides[side]) R.sides[side] = { state: "PENDING", startIndex: i, extreme: side === "HIGH" ? b.h : b.l };
    }
    const inside = b.c <= R.high && b.c >= R.low;
    for (const side of ["HIGH", "LOW"]) {
      const sd = R.sides[side];
      if (!sd || sd.state !== "PENDING") continue;
      sd.extreme = side === "HIGH" ? Math.max(sd.extreme, b.h) : Math.min(sd.extreme, b.l);
      if (inside) {
        sd.state = "CONFIRMED";
        const direction = side === "HIGH" ? "BEARISH" : "BULLISH";
        const seg = rangeOf(sd.startIndex, i);
        const st = { id: `${R.id}:${direction}`, rangeStartUtc: R.startUtc, direction, session: sessionOf(bars[sd.startIndex].t), state: "AWAITING_FVG",
          range: rangePub(R),
          sweep: { side, extreme: sd.extreme, extremeAtReclaim: sd.extreme, extendedUtc: null, startUtc: iso(bars[sd.startIndex].t), reclaimUtc: closeAt(i), reclaimBars: i - sd.startIndex,
            confluence: confluenceTags({ side, extreme: sd.extreme, sweepHigh: seg.h, sweepLow: seg.l }, context, cfg) },
          swing: lastSwing(bars, sd.startIndex, cfg.swingStrength, direction === "BEARISH" ? "LOW" : "HIGH"),
          fvg: null, targets: null, retestUtc: null, expandingUtc: null, endUtc: null, endReason: null,
          _sweepStart: sd.startIndex, _sweep: i };
        setups.push(st); live.push(st);
        ev("AMD_SWEEP", st, i, { sweep: { side, extreme: sd.extreme, extremeAtReclaim: sd.extreme, extendedUtc: null, startUtc: st.sweep.startUtc, reclaimUtc: st.sweep.reclaimUtc }, range: st.range });
      } else if (elapsed(sd.startIndex, i) >= reclaimWin * BAR_MS) sd.state = "FAILED";
    }
    // The range ends after more than reclaimMaxBars (BOX: manipulationMaxBars) consecutive closes outside it (a break, not a sweep).
    R.outsideCloses = inside ? 0 : R.outsideCloses + 1;
    if (inside && R.sides.HIGH?.state !== "PENDING" && R.sides.LOW?.state !== "PENDING") { R.endUtc = closeAt(i); R.bars++; }
    if (R.outsideCloses > reclaimWin) { R.state = "ENDED"; R.endedUtc = closeAt(i); R = null; runStart = i; }
  }

  function step(st, k) {
    if (k <= st._sweep) return;
    const bk = bars[k], bear = st.direction === "BEARISH";
    const finish = (state, reason, endMs = closeMs(k)) => {
      st.state = state; st.endUtc = iso(endMs); st.endReason = reason;
      if (state === "INVALIDATED") ev("AMD_INVALIDATED", st, k, { reason });
      live.splice(live.indexOf(st), 1);
    };
    // Clock-time windows first: a deadline that lapsed during a data gap (halt, weekend) expires the
    // setup at the deadline itself, before the first bar after the gap is read.
    const since = bars[k].t - bars[st._sweep].t, deadline = w => closeMs(st._sweep) + w;
    // BOX: the FVG window runs from the latest new extreme of the manipulation leg.
    const fvgRef = BOX ? (st._lastExt ?? st._sweep) : st._sweep;
    if (st.state === "AWAITING_FVG" && bars[k].t - bars[fvgRef].t > cfg.fvgMaxBarsAfterSweep * BAR_MS)
      return finish("EXPIRED", "NO_FVG_IN_TIME", closeMs(fvgRef) + cfg.fvgMaxBarsAfterSweep * BAR_MS);
    if (st.state !== "AWAITING_FVG" && since > cfg.setupMaxBars * BAR_MS)
      return finish("EXPIRED", "SETUP_MAX_BARS", deadline(cfg.setupMaxBars * BAR_MS));
    // Invalidation: a CLOSE beyond the sweep extreme (BOX: only once the FVG has formed).
    const closedBeyond = bear ? bk.c > st.sweep.extreme : bk.c < st.sweep.extreme;
    if (closedBeyond && !(BOX && st.state === "AWAITING_FVG")) return finish("INVALIDATED", "CLOSE_BEYOND_SWEEP_EXTREME");
    if (st.state === "AWAITING_FVG") {
      // Until the FVG forms, a further wick beyond the extreme (closing back) is still the manipulation
      // leg: the sweep extreme follows it (extremeAtReclaim keeps the first value). BOX: closes too.
      const ext = bear ? Math.max(st.sweep.extreme, bk.h) : Math.min(st.sweep.extreme, bk.l);
      if (ext !== st.sweep.extreme) {
        if (BOX && bars[k].t - bars[st._sweepStart].t > cfg.manipulationMaxBars * BAR_MS) return finish("INVALIDATED", "MANIPULATION_TOO_LONG");
        st._lastExt = k;
        st.sweep.extreme = ext; st.sweep.extendedUtc = closeAt(k);
        ev("AMD_SWEEP_EXTENDED", st, k, { sweep: { side: st.sweep.side, extreme: ext, extremeAtReclaim: st.sweep.extremeAtReclaim },
          invalidation: BOX ? { rule: "MANIPULATION_TOO_LONG", capUtc: iso(bars[st._sweepStart].t + (cfg.manipulationMaxBars + 1) * BAR_MS), afterFvg: "CLOSE_BEYOND_SWEEP_EXTREME", level: ext }
            : { rule: "CLOSE_BEYOND_SWEEP_EXTREME", level: ext } });
      }
      // ---- 3. FVG / DISPLACEMENT: 3 contiguous bars, bar 1 at or after the sweep bar ----
      if (k - 2 < st._sweepStart || !contiguous(k) || !contiguous(k - 1)) return;
      const b1 = bars[k - 2], b2 = bars[k - 1], b3 = bk;
      const A = cfg.displacementAtrRef === "BAR3" ? atr[k] : atr[k - 2];
      const gap = bear ? b1.l > b3.h : b1.h < b3.l;
      if (!gap || A === null || b2.o === null) return;
      const body = Math.abs(b2.c - b2.o);
      const dirOk = bear ? b2.c < b2.o : b2.c > b2.o; // the displacement bar moves away from the sweep
      if (!dirOk || body < cfg.displacementBodyAtr * A) return;
      // Structure break: a close (sweep bar .. bar 3) beyond the opposite range edge or the last confirmed swing.
      let broke = null;
      for (let j = st._sweepStart; j <= k && broke === null; j++) {
        const c = bars[j].c;
        if (bear ? c < st.range.low : c > st.range.high) broke = { j, level: bear ? "RANGE_LOW" : "RANGE_HIGH" };
        else if (st.swing && (bear ? c < st.swing.price : c > st.swing.price)) broke = { j, level: bear ? "SWING_LOW" : "SWING_HIGH" };
      }
      if (!broke) return;
      const lo = bear ? b3.h : b1.h, hi = bear ? b1.l : b3.l;
      st.fvg = { low: lo, high: hi, ce: tick((lo + hi) / 2), bar1Utc: iso(b1.t), formedUtc: closeAt(k), displacementBody: r2(body), atr: r2(A),
        structureBreak: broke.level, structureBreakUtc: closeAt(broke.j), closeAtFormation: bk.c };
      const height = st.range.high - st.range.low, edge = bear ? st.range.low : st.range.high, sign = bear ? -1 : 1;
      st.targets = [{ key: "OPPOSITE_EDGE", ratio: 0, price: tick(edge), hit: null },
        ...cfg.targetRatios.map(r => ({ key: `X${String(Math.round(r * 1000)).padStart(4, "0")}`, ratio: r, price: tick(edge + sign * height * r), hit: null }))];
      st.state = "AWAITING_FVG_RETEST"; st._fvg = k;
      ev("AMD_FVG", st, k, { fvg: { low: lo, high: hi, ce: st.fvg.ce, structureBreak: broke.level }, sweepExtreme: st.sweep.extreme,
        invalidation: { closeBeyond: st.sweep.extreme, fvgClosedThrough: bear ? hi : lo }, targets: st.targets.map(t => ({ key: t.key, price: t.price })) });
      // Targets already reached from the reclaim up to and including the FVG bar (the setup was not yet
      // knowable) are recorded with beforeFvg: true.
      for (let j = st._sweep + 1; j <= k; j++) markTargets(st, j, true);
      if (st.targets.every(t => t.hit)) finish("COMPLETE", "ALL_TARGETS_HIT");
      return;
    }
    // ---- 4. DISTRIBUTION ----
    if (bear ? bk.c > st.fvg.high : bk.c < st.fvg.low) return finish("INVALIDATED", "FVG_CLOSED_THROUGH");
    if (st.state === "AWAITING_FVG_RETEST" && (bear ? bk.h >= st.fvg.low : bk.l <= st.fvg.high)) {
      st.state = "RETESTED"; st.retestUtc = closeAt(k);
      ev("AMD_RETEST", st, k, { fvg: { low: st.fvg.low, high: st.fvg.high, ce: st.fvg.ce } });
    } else if (st.state === "RETESTED" && (bear ? bk.c < st.fvg.low : bk.c > st.fvg.high)) {
      st.state = "EXPANDING"; st.expandingUtc = closeAt(k);
    }
    markTargets(st, k, false);
    if (st.targets.every(t => t.hit)) return finish("COMPLETE", "ALL_TARGETS_HIT");
    if (since >= cfg.setupMaxBars * BAR_MS) return finish("EXPIRED", "SETUP_MAX_BARS");
  }
  function markTargets(st, k, beforeFvg) {
    const bk = bars[k], bear = st.direction === "BEARISH";
    for (const t of st.targets) if (!t.hit && (bear ? bk.l <= t.price : bk.h >= t.price)) {
      t.hit = { atUtc: closeAt(k), minutesFromSweep: Math.round((closeMs(k) - closeMs(st._sweep)) / 60000), beforeFvg, beforeRetest: !st.retestUtc };
      ev("AMD_TARGET_HIT", st, Math.max(k, st._fvg), { idSuffix: t.key, target: { key: t.key, price: t.price }, ...(beforeFvg ? { beforeFvg: true } : {}) });
    }
  }

  // Clock time also runs with no new bar (weekend, halt): at asOf, a lapsed window expires the setup.
  if (Number.isFinite(asOfMs)) for (const st of [...live]) {
    const w = (st.state === "AWAITING_FVG" ? cfg.fvgMaxBarsAfterSweep : cfg.setupMaxBars) * BAR_MS;
    const dl = closeMs(st.state === "AWAITING_FVG" && BOX ? (st._lastExt ?? st._sweep) : st._sweep) + w;
    if (dl <= asOfMs) { st.state = "EXPIRED"; st.endReason = st.fvg ? "SETUP_MAX_BARS" : "NO_FVG_IN_TIME"; st.endUtc = iso(dl); live.splice(live.indexOf(st), 1); }
  }
  const lastMs = bars.length ? bars.at(-1).t + BAR_MS : null;
  for (const st of setups) st.contract = contractTag(Date.parse(st.rangeStartUtc), st.endUtc ? Date.parse(st.endUtc) : lastMs);
  for (const r of ranges) r.contract = contractTag(Date.parse(r.startUtc), r.endedUtc ? Date.parse(r.endedUtc) : lastMs);
  const pub = x => Object.fromEntries(Object.entries(x).filter(([key]) => !key.startsWith("_")));
  return {
    schema: AMD_SCHEMA, asOf: Number.isFinite(asOfMs) ? iso(asOfMs) : null, barsUsed: bars.length,
    barsWithoutOpen: bars.filter(x => x.o === null).length,
    firstBarUtc: bars[0] ? iso(bars[0].t) : null, lastClosedBarUtc: bars.at(-1) ? iso(bars.at(-1).t) : null,
    config: cfg,
    ranges: ranges.map(r => ({ ...rangePub(r), state: r.state, endedUtc: r.endedUtc ?? null, ...(r.lastBarBeforeGapUtc ? { lastBarBeforeGapUtc: r.lastBarBeforeGapUtc } : {}), contract: r.contract,
      sides: Object.fromEntries(Object.entries(r.sides).map(([key, v]) => [key, { state: v.state, extreme: v.extreme }])) })),
    setups: setups.map(pub), active: live.map(pub), activeRange: R ? rangePub(R) : null, events,
    researchOnly: true, noExecution: true, noPermissionCreated: true, noTradeInstruction: true,
  };
}
export default detectAmdCyclesV1;
