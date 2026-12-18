// Strategies: ABC correction detector v1 (SHADOW, research only). Rule sheet: docs/strategies/ABC_DETECTOR_RULE_SHEET.md
// Our own detector, modelled on the PUBLIC description of TradingView's "ABC Model [TriggerTrades] V4" (closed source; nothing
// copied). Purpose: a fast, point-in-time "correction done" signal for the Engine 22 Wave Reader near the Submicro boxes.
// Evidence only: never changes a card (only the Engine 22 Recorder does, E7), never trades, never creates Engine 6 permission.
// Pure functions, no I/O. Closed bars only: a bar counts at bar start + tfMinutes, and every state change is stamped at the close
// of the bar that caused it. A run on any prefix of the bars gives exactly the events of the full run up to that time.
//
// Every number in ABC_CONFIG is either the owner's (from his chart) or marked GUESS (to be tested; owner approval pending).

export const ABC_SCHEMA = "strategies.abcDetector.v1";

export const ABC_CONFIG = Object.freeze({
  tfMinutes: 10,                  // base timeframe (10m main; 5m secondary)
  // Swing size: a swing point (pivot) is confirmed when price reverses at least this many points from the running extreme.
  // One ABC "degree" per value. GUESS: 18 reproduces the owner's 12/17 big ABC, 5 his small one. Owner to set.
  swingPts: Object.freeze([5, 18]),
  tick: 0.25,
  extAOfA: Object.freeze([0.10, 0.236, 0.382]),   // owner chart: +.10A / +.236A / +.382A beyond A, as a fraction of |A - 0|
  cLenOfA: Object.freeze([1.10, 1.272, 1.618]),   // owner chart: C length from B as a multiple of |A - 0|
  cMaxOfA: 1.618,                                 // owner chart: C-wave max. A CLOSE beyond it = INVALID
  htfMinutesByTf: Object.freeze({ 5: 60, 10: 60, 15: 240 }),   // HTF Sweep pairs: 5m->1h, 10m->1h, 15m->4h
  htf4hAnchorCtMinutes: 17 * 60,                  // 4h candles start at 17:00 CT (CME session open)
  triggers: Object.freeze(["MID50", "CISD", "IFVG"]),   // any enabled one triggers; all three on (GUESS)
  fvgMinTicks: 1,                                 // GUESS: smallest gap that counts as an FVG
  impulseSubRatio: 0.33,                          // GUESS: five-wave check uses swings of swingPts x 0.33
  impulseMinSubPts: 2,                            // GUESS: but never smaller than 2 points
  // Owner LOCKED 12/17 16:21 (rule sheet section 11). Both OFF by default (shadow) until the owner switches.
  cExtend: false,                 // a close past C moves C to the new extreme (re-opens the setup); only a close past the C-max cancels
  zones: null,                    // owner NEG zones [{lo,hi}] for the zone check ("C ended (zone)"); null = off
  zoneTolPts: 2,                  // GUESS: C within this many points of the near edge counts as "in the zone"
  weakWickPct: 0.5,               // GUESS: wick against the move >= 50% of the candle's range = weak
  weakVolMult: 1.5,               // GUESS: volume >= 1.5 x the 12-candle average with a close in the far half = big volume, no follow-through
  expiryBars: 36,                                 // GUESS: 6 h on 10m. SETUP_ACTIVE without a trigger, or TRIGGERED without the B target
});

export const ABC_STATUSES = Object.freeze(["BUILDING", "SETUP_ACTIVE", "TRIGGERED", "TARGET_HIT", "INVALID", "EXPIRED"]);
export const ABC_EVENT_TYPES = Object.freeze(["ABC_BUILDING", "ABC_SETUP_ACTIVE", "ABC_HTF_SWEEP", "ABC_TRIGGERED", "ABC_TARGET_HIT", "ABC_INVALID", "ABC_EXPIRED", "ABC_C_EXTENDED", "ABC_C_ENDED_ZONE"]);
export const ABC_LABELS = Object.freeze({ researchOnly: true, shadowOnly: true, noPermissionCreated: true, noExecution: true, noTradeInstruction: true, notCalibrated: true });

const iso = ms => new Date(ms).toISOString();
const roundTick = (x, tick) => Math.round(x / tick) * tick;
const fix = x => Number(x.toFixed(4));

export function toMs(t) {
  if (t == null) return NaN;
  if (typeof t === "number") return t < 1e12 ? t * 1000 : t;
  if (/^\d+$/.test(String(t))) return toMs(Number(t));
  return Date.parse(t);
}

export function normalizeBars(bars, tfMinutes = 10, asOf = null) {
  const tfMs = tfMinutes * 60000;
  const asOfMs = asOf == null ? Infinity : toMs(asOf);
  const seen = new Map();
  for (const b of bars || []) {
    const t = toMs(b?.time ?? b?.t ?? b?.tSec);
    const o = Number(b?.open), h = Number(b?.high), l = Number(b?.low), c = Number(b?.close);
    if (!Number.isFinite(t) || ![h, l, c].every(Number.isFinite) || h < l) continue;
    if (t + tfMs > asOfMs) continue;                         // not closed yet at asOf
    const v = Number(b?.volume ?? b?.v);
    seen.set(t, { t, open: Number.isFinite(o) ? o : null, high: h, low: l, close: c, volume: Number.isFinite(v) ? v : null, closeMs: t + tfMs, contract: b?.contract ?? null });
  }
  return [...seen.values()].sort((a, b) => a.t - b.t);
}

// --- time helpers (DST-aware, America/Chicago) ---
const ctFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const offCache = new Map();
export function ctOffsetMs(ms) {
  const hourKey = Math.floor(ms / 3600000);
  if (offCache.has(hourKey)) return offCache.get(hourKey);
  const p = Object.fromEntries(ctFmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  const off = local - Math.floor(ms / 60000) * 60000;
  offCache.set(hourKey, off);
  return off;
}
export function sessionOf(ms) {
  const local = new Date(ms + ctOffsetMs(ms));
  const mins = local.getUTCHours() * 60 + local.getUTCMinutes();
  return mins >= 17 * 60 || mins < 8 * 60 + 30 ? "OVERNIGHT" : "RTH";
}
export function htfBucket(ms, htfMinutes, cfg = ABC_CONFIG) {
  const anchor = htfMinutes === 240 ? cfg.htf4hAnchorCtMinutes : 0;
  const localMin = Math.floor((ms + ctOffsetMs(ms)) / 60000);
  return Math.floor((localMin - anchor) / htfMinutes);
}

// --- incremental zigzag: a pivot is confirmed when price reverses >= thr points from the running extreme ---
export function createZigzag(thr) {
  return { thr, dir: 0, hi: null, lo: null, ext: null, pivots: [] };
}
// Returns the pivot confirmed by this bar (or null). A bar that makes a new extreme never also confirms a reversal (unknown order
// inside the bar). Ties keep the earlier bar.
export function stepZigzag(z, bar, i) {
  if (z.dir === 0) {
    if (!z.hi || bar.high > z.hi.price) z.hi = { price: bar.high, idx: i };
    if (!z.lo || bar.low < z.lo.price) z.lo = { price: bar.low, idx: i };
    if (z.hi.price - z.lo.price >= z.thr && z.hi.idx !== z.lo.idx) {
      if (z.hi.idx > z.lo.idx) { z.dir = 1; z.ext = { ...z.hi }; return pushPivot(z, "L", z.lo, i); }
      z.dir = -1; z.ext = { ...z.lo }; return pushPivot(z, "H", z.hi, i);
    }
    return null;
  }
  if (z.dir === 1) {
    if (bar.high > z.ext.price) { z.ext = { price: bar.high, idx: i }; return null; }
    if (bar.low <= z.ext.price - z.thr) { const p = pushPivot(z, "H", z.ext, i); z.dir = -1; z.ext = { price: bar.low, idx: i }; return p; }
    return null;
  }
  if (bar.low < z.ext.price) { z.ext = { price: bar.low, idx: i }; return null; }
  if (bar.high >= z.ext.price + z.thr) { const p = pushPivot(z, "L", z.ext, i); z.dir = 1; z.ext = { price: bar.high, idx: i }; return p; }
  return null;
}
function pushPivot(z, type, at, confirmedIdx) {
  const p = { type, price: at.price, idx: at.idx, confirmedIdx };
  z.pivots.push(p);
  return p;
}
export function zigzagPivots(bars, thr, from = 0, to = bars.length - 1) {
  const z = createZigzag(thr);
  for (let i = from; i <= to; i++) stepZigzag(z, bars[i], i);
  return z.pivots;
}

// --- strength piece: a clean five-wave impulse into point 0 (from the swing point before 0) ---
export function fiveWaveImpulse(bars, startPivot, zeroPivot, subThr) {
  if (!startPivot || !zeroPivot || zeroPivot.idx - startPivot.idx < 4) return false;
  const d = Math.sign(zeroPivot.price - startPivot.price);
  if (!d) return false;
  const inner = zigzagPivots(bars, subThr, startPivot.idx, zeroPivot.idx).filter(p => p.idx > startPivot.idx && p.idx < zeroPivot.idx);
  const seq = [{ type: startPivot.type, price: startPivot.price }];
  for (const p of [...inner, { type: zeroPivot.type, price: zeroPivot.price }]) {
    const last = seq[seq.length - 1];
    if (last.type === p.type) { if ((p.type === "H" && p.price >= last.price) || (p.type === "L" && p.price <= last.price)) seq[seq.length - 1] = p; }
    else seq.push(p);
  }
  if (seq.length !== 6) return false;
  const [p0, p1, p2, p3, p4, p5] = seq.map(p => p.price);
  const w1 = d * (p1 - p0), w3 = d * (p3 - p2), w5 = d * (p5 - p4);
  if (!(w1 > 0 && w3 > 0 && w5 > 0)) return false;
  if (d * (p2 - p0) <= 0) return false;           // wave 2 never beyond the start of wave 1
  if (w3 < w1 && w3 < w5) return false;          // wave 3 not the shortest
  if (d * (p4 - p1) <= 0) return false;           // wave 4 does not overlap wave 1
  if (d * (p5 - p3) <= 0) return false;           // wave 5 makes a new extreme
  return true;
}

// --- HTF candles from the base bars ---
function htfCandleBefore(bars, idx, htfMinutes, cfg) {
  const key = htfBucket(bars[idx].t, htfMinutes, cfg);
  let c = null;
  for (let j = idx - 1; j >= 0; j--) {
    const k = htfBucket(bars[j].t, htfMinutes, cfg);
    if (k === key) continue;
    if (c && k !== c.key) break;
    if (!c) c = { key: k, high: -Infinity, low: Infinity, open: null, close: bars[j].close, first: j };
    c.high = Math.max(c.high, bars[j].high); c.low = Math.min(c.low, bars[j].low); c.open = bars[j].open; c.first = j;
  }
  return c;
}
// The last two HTF candles that are fully closed at the close of bar idx.
function lastClosedHtf(bars, idx, htfMinutes, cfg) {
  const out = [];
  const curKey = htfBucket(bars[idx].closeMs, htfMinutes, cfg);   // the HTF candle that is open at this bar's close
  let cur = null;
  for (let j = idx; j >= 0 && out.length < 3; j--) {
    const k = htfBucket(bars[j].t, htfMinutes, cfg);
    if (k >= curKey) continue;
    if (!cur || cur.key !== k) { if (cur) out.push(cur); cur = { key: k, high: -Infinity, low: Infinity, open: null, close: bars[j].close }; }
    cur.high = Math.max(cur.high, bars[j].high); cur.low = Math.min(cur.low, bars[j].low); cur.open = bars[j].open;
  }
  if (cur && out.length < 3) out.push(cur);
  return out; // newest first
}
export function htfBias(bars, idx, htfMinutes, cfg = ABC_CONFIG) {
  const [last, prev] = lastClosedHtf(bars, idx, htfMinutes, cfg);
  if (!last || !prev) return "UNKNOWN";
  if (last.close > prev.high) return "BULLISH";
  if (last.close < prev.low) return "BEARISH";
  return "NEUTRAL";
}

// --- the detector ---
export function detectAbcSetupsV1({ bars, tfMinutes = ABC_CONFIG.tfMinutes, config = {}, asOf = null, contractCode = null, rollWindows = [] } = {}) {
  const cfg = { ...ABC_CONFIG, ...config, tfMinutes };
  const B = normalizeBars(bars, tfMinutes, asOf);
  const htfMin = cfg.htfMinutesByTf[tfMinutes] ?? 60;
  const tick = cfg.tick;
  const setups = [], events = [];
  const degrees = [...cfg.swingPts].map(thr => ({ thr, z: createZigzag(thr) }));

  const emit = (s, type, i, extra = {}) => {
    const { key, ...rest } = extra;
    const ev = { id: `${s.id}:${type}${extra.target ? ":" + extra.target : ""}${key != null ? ":" + key : ""}`, type, setupId: s.id, timeUtc: iso(B[i].closeMs), barStartUtc: iso(B[i].t), side: s.side, swingPts: s.swingPts, ...rest };
    events.push(ev); s.events.push(ev);
  };
  const pt = (price, idx) => ({ price, barStartUtc: iso(B[idx].t), idx });

  for (let i = 0; i < B.length; i++) {
    const bar = B[i];
    for (const deg of degrees) {
      const piv = stepZigzag(deg.z, bar, i);
      if (piv && deg.z.pivots.length >= 3) {
        const ps = deg.z.pivots, n = ps.length;
        const Z = ps[n - 3], A = ps[n - 2], Bp = ps[n - 1];
        // any older setup of this degree still BUILDING ends: its C reversed before crossing A
        for (const s of setups) if (s.swingPts === deg.thr && s.status === "BUILDING") close(s, "INVALID", "SUPERSEDED_C_DID_NOT_CROSS_A", i);
        const up = Z.type === "L";                     // 0 low -> A high -> B low -> C up = ABC UP (bearish setup)
        if ((up && Bp.price > Z.price) || (!up && Bp.price < Z.price)) {
          const sgn = up ? 1 : -1;
          const lenA = Math.abs(A.price - Z.price);
          const s = {
            id: `ABC:${tfMinutes}m:${deg.thr}:${up ? "UP" : "DOWN"}:${iso(B[Z.idx].t)}:${iso(B[A.idx].t)}:${iso(B[Bp.idx].t)}`,
            schema: ABC_SCHEMA, tfMinutes, swingPts: deg.thr, sgn,
            direction: up ? "UP" : "DOWN", side: up ? "BEARISH" : "BULLISH",
            points: { zero: pt(Z.price, Z.idx), a: pt(A.price, A.idx), b: pt(Bp.price, Bp.idx), c: null },
            lenA, cPrice: null, cIdx: null, status: "BUILDING", statusReason: null,
            createdAtUtc: iso(bar.closeMs), activeIdx: null, triggerIdx: null,
            checks: { abcFormed: false, htfSweep: { ok: false, level: null, htfMinutes: htfMin, atUtc: null }, trigger: { ok: false, kinds: [], atUtc: null, closePrice: null }, zoneEnd: { ok: false, zone: null, signs: [], atUtc: null, c: null } },
            strongImpulse: n >= 4 ? fiveWaveImpulse(B, ps[n - 4], Z, Math.max(cfg.impulseMinSubPts, deg.thr * cfg.impulseSubRatio)) : false,
            fvgs: [], targetsHit: [], cExtensions: 0, htfBias: null, againstBias: null, session: null,
            contract: contractTag(B[Z.idx].t, bar.closeMs, contractCode, rollWindows),
            events: [], done: false,
          };
          // C so far: the extreme since B, up to this bar
          for (let j = Bp.idx + 1; j <= i; j++) updateC(s, j);
          setups.push(s);
          emit(s, "ABC_BUILDING", i, { zero: Z.price, a: A.price, b: Bp.price });
        }
      }
    }
    for (const s of setups) if (!s.done && s.createdAtUtc <= iso(bar.closeMs)) stepSetup(s, i);
  }

  function updateC(s, j) {
    const ext = s.sgn > 0 ? B[j].high : B[j].low;
    if (s.cPrice == null || s.sgn * (ext - s.cPrice) > 0) { s.cPrice = ext; s.cIdx = j; }
    // FVGs in the C direction inside the B -> C leg (bar 1 at or after B)
    if (j - 2 >= s.points.b.idx) {
      const b1 = B[j - 2], b3 = B[j];
      const gap = s.sgn > 0 ? b3.low - b1.high : b1.low - b3.high;
      if (gap >= cfg.fvgMinTicks * tick - 1e-9) s.fvgs.push({ edge: s.sgn > 0 ? b1.high : b1.low, far: s.sgn > 0 ? b3.low : b3.high, formedIdx: j });
    }
  }
  // Rule sheet 11 zone check: C inside an owner NEG zone (not past its midline) + a weak candle at or after C -> "C ended (zone)".
  function zoneCheck(s, i) {
    if (!Array.isArray(cfg.zones) || !cfg.zones.length || s.cPrice == null || s.checks.zoneEnd.ok) return;
    const sg = s.sgn, c = s.cPrice;
    const z = cfg.zones.find(q => {
      const near = sg > 0 ? q.lo : q.hi, mid = (q.lo + q.hi) / 2;
      return sg * (c - (near - sg * cfg.zoneTolPts)) >= 0 && sg * (c - mid) < 0;
    });
    if (!z) return;
    const signs = [];
    const k = s.cIdx, cb = B[k], range = cb.high - cb.low;
    const wick = sg > 0 ? cb.high - Math.max(cb.open ?? cb.close, cb.close) : Math.min(cb.open ?? cb.close, cb.close) - cb.low;
    if (range > 0 && wick / range >= cfg.weakWickPct) signs.push("WICK");
    const prior = B.slice(Math.max(0, k - 12), k).map(b => b.volume).filter(Number.isFinite);
    const avg = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : null;
    const farHalf = range > 0 && sg * (cb.close - (cb.low + cb.high) / 2) < 0;
    if (avg && Number.isFinite(cb.volume) && cb.volume >= cfg.weakVolMult * avg && farHalf) signs.push("BIG_VOLUME_NO_FOLLOW_THROUGH");
    if (i > k) { const nb = B[k + 1]; if (sg * (nb.high - cb.high) <= 0 && sg * (nb.low - cb.low) <= 0 && sg * (nb.close - (nb.open ?? nb.close)) < 0) signs.push("NO_NEW_EXTREME"); }
    if (!signs.length) return;
    s.checks.zoneEnd = { ok: true, zone: { lo: z.lo, hi: z.hi, mid: (z.lo + z.hi) / 2 }, signs, atUtc: iso(B[i].closeMs), c };
    emit(s, "ABC_C_ENDED_ZONE", i, { c, zone: `${z.lo}-${z.hi}`, signs: signs.join("+") });
  }
  function close(s, status, reason, i) {
    s.status = status; s.statusReason = reason; s.done = true;
    emit(s, status === "EXPIRED" ? "ABC_EXPIRED" : "ABC_INVALID", i, { reason });
  }
  function levelsOf(s) {
    const b = s.points.b.price, a = s.points.a.price, z = s.points.zero.price, c = s.cPrice, sg = s.sgn;
    // 50% of C, rounded to the tick toward B (owner chart: 7247.625 -> 7247.50 on an up C)
    const midRaw = b + (c - b) / 2;
    const mid = sg > 0 ? Math.floor(midRaw / tick) * tick : Math.ceil(midRaw / tick) * tick;
    return {
      mid50C: fix(mid), inv: b, waveBTarget: b, pointZeroTarget: z,
      extA: Object.fromEntries(cfg.extAOfA.map(k => [String(k), fix(roundTick(a + sg * k * s.lenA, tick))])),
      cLen: Object.fromEntries(cfg.cLenOfA.map(k => [String(k), fix(roundTick(b + sg * k * s.lenA, tick))])),
      cMax: fix(roundTick(b + sg * cfg.cMaxOfA * s.lenA, tick)),
    };
  }
  function cisdLevel(s) {
    // CISD: the open of the run of candles that delivered price into C (consecutive candles closing in the C direction, ending at
    // or before the C candle). A close back past that open is a change in the state of delivery.
    let j = s.cIdx;
    const dirOk = k => B[k].open != null && s.sgn * (B[k].close - B[k].open) > 0;
    while (j > s.points.b.idx && !dirOk(j)) j--;
    if (!dirOk(j)) return null;
    while (j - 1 > s.points.b.idx && dirOk(j - 1)) j--;
    return B[j].open;
  }
  function stepSetup(s, i) {
    const bar = B[i], sg = s.sgn;
    if (s.status === "BUILDING" || s.status === "SETUP_ACTIVE") {
      if (i > s.points.b.idx && iso(bar.closeMs) > s.createdAtUtc) updateC(s, i);
      zoneCheck(s, i);
      const L = levelsOf(s);
      // C beyond its max on a close: not an ABC any more
      if (sg * (bar.close - L.cMax) > 0) return close(s, "INVALID", "C_BEYOND_MAX_1618", i);
      if (s.status === "BUILDING") {
        if (sg * (bar.close - L.inv) < 0) return close(s, "INVALID", "CLOSED_BEYOND_INV_B", i);
        if (sg * (s.cPrice - s.points.a.price) > 0) {
          s.status = "SETUP_ACTIVE"; s.activeIdx = i; s.checks.abcFormed = true;
          s.htfBias = htfBias(B, i, htfMin, cfg);
          s.againstBias = (s.side === "BULLISH" && s.htfBias === "BEARISH") || (s.side === "BEARISH" && s.htfBias === "BULLISH");
          s.session = sessionOf(bar.t);
          emit(s, "ABC_SETUP_ACTIVE", i, { c: s.cPrice, htfBias: s.htfBias, againstBias: s.againstBias });
        } else return;
      }
      // HTF Sweep: C traded past the prior HTF candle's high (bearish) / low (bullish), then a close back inside
      const prior = htfCandleBefore(B, s.cIdx, htfMin, cfg);
      if (prior) {
        const lvl = sg > 0 ? prior.high : prior.low;
        let ok = false;
        if (sg * (s.cPrice - lvl) > 0) for (let j = s.cIdx; j <= i; j++) if (sg * (B[j].close - lvl) < 0) { ok = true; break; }
        const prev = s.checks.htfSweep;
        const newly = ok && !(prev.ok && prev.level === lvl);
        s.checks.htfSweep = { ok, level: lvl, htfMinutes: htfMin, atUtc: ok ? (newly ? iso(bar.closeMs) : prev.atUtc) : null };
        if (newly) emit(s, "ABC_HTF_SWEEP", i, { level: lvl, c: s.cPrice, key: `${lvl}:${iso(B[s.cIdx].t)}` });
      }
      // Trigger
      const kinds = [];
      if (cfg.triggers.includes("MID50") && sg * (bar.close - L.mid50C) < 0) kinds.push("MID50");
      if (cfg.triggers.includes("CISD")) { const lv = cisdLevel(s); if (lv != null && sg * (bar.close - lv) < 0) kinds.push("CISD"); }
      if (cfg.triggers.includes("IFVG") && s.fvgs.some(f => f.formedIdx <= s.cIdx && f.formedIdx < i && sg * (bar.close - f.edge) < 0)) kinds.push("IFVG");
      if (kinds.length) {
        s.status = "TRIGGERED"; s.triggerIdx = i;
        s.checks.trigger = { ok: true, kinds, atUtc: iso(bar.closeMs), closePrice: bar.close };
        s.points.c = pt(s.cPrice, s.cIdx);
        s.levelsAtTrigger = levelsOf(s);
        s.strengthAtTrigger = strengthOf(s);
        emit(s, "ABC_TRIGGERED", i, { kinds, c: s.cPrice, close: bar.close, strength: s.strengthAtTrigger.score });
      } else if (i - s.activeIdx >= cfg.expiryBars) return close(s, "EXPIRED", "NO_TRIGGER_IN_TIME", i);
      if (s.status !== "TRIGGERED") return;
    }
    // TRIGGERED / TARGET_HIT
    const L = s.levelsAtTrigger;
    if (sg * (bar.close - s.points.c.price) > 0) {
      if (s.status === "TARGET_HIT") { s.done = true; return; }
      if (!cfg.cExtend) return close(s, "INVALID", "CLOSED_BEYOND_C", i);
      // Rule sheet 11: C keeps moving. Re-open the setup with C at the newest extreme since the old C (wicks included).
      const oldC = s.cPrice;
      for (let j = s.cIdx + 1; j <= i; j++) updateC(s, j);
      s.status = "SETUP_ACTIVE"; s.points.c = null; s.levelsAtTrigger = null; s.strengthAtTrigger = null; s.triggerIdx = null;
      s.activeIdx = i; s.cExtensions += 1;
      s.checks.trigger = { ok: false, kinds: [], atUtc: null, closePrice: null };
      s.checks.zoneEnd = { ok: false, zone: null, signs: [], atUtc: null, c: null };
      emit(s, "ABC_C_EXTENDED", i, { from: oldC, c: s.cPrice, key: s.cExtensions });
      if (sg * (bar.close - levelsOf(s).cMax) > 0) return close(s, "INVALID", "C_BEYOND_MAX_1618", i);
      zoneCheck(s, i);
      return;
    }
    const hit = lvl => (sg > 0 ? bar.low <= lvl : bar.high >= lvl);
    if (!s.targetsHit.includes("WAVE_B") && hit(L.waveBTarget)) { s.targetsHit.push("WAVE_B"); s.status = "TARGET_HIT"; emit(s, "ABC_TARGET_HIT", i, { target: "WAVE_B", level: L.waveBTarget }); }
    if (s.targetsHit.includes("WAVE_B") && !s.targetsHit.includes("POINT_0") && hit(L.pointZeroTarget)) { s.targetsHit.push("POINT_0"); emit(s, "ABC_TARGET_HIT", i, { target: "POINT_0", level: L.pointZeroTarget }); s.done = true; return; }
    if (i - s.triggerIdx >= cfg.expiryBars) {
      if (s.status === "TARGET_HIT") { s.done = true; return; }
      return close(s, "EXPIRED", "NO_TARGET_IN_TIME", i);
    }
  }
  function strengthOf(s) {
    const fvg = s.fvgs.some(f => f.formedIdx <= s.cIdx);
    const parts = { abcStructure: true, fvgConfluence: fvg, htfSweep: !!s.checks.htfSweep.ok, strongImpulse: !!s.strongImpulse };
    return { score: Object.values(parts).filter(Boolean).length, ...parts, smt: "NOT_BUILT" };
  }

  const out = setups.map(s => {
    const cNow = s.points.c || (s.cPrice != null ? { ...pt(s.cPrice, s.cIdx), provisional: true } : null);
    const view = {
      id: s.id, schema: s.schema, tfMinutes, swingPts: s.swingPts, direction: s.direction, side: s.side,
      points: { zero: strip(s.points.zero), a: strip(s.points.a), b: strip(s.points.b), c: cNow ? { ...strip(cNow), provisional: !s.points.c } : null },
      levels: s.levelsAtTrigger || (s.cPrice != null ? levelsOf(s) : null),
      checks: s.checks, strength: s.strengthAtTrigger || (s.cPrice != null ? strengthOf(s) : null),
      htfBias: s.htfBias, againstBias: s.againstBias, status: s.status, statusReason: s.statusReason, targetsHit: s.targetsHit, cExtensions: s.cExtensions,
      session: s.session || sessionOf(B[s.points.b.idx].t), contract: s.contract, createdAtUtc: s.createdAtUtc,
      events: s.events.map(e => e.id),
    };
    return view;
  });
  events.sort((a, b) => (a.timeUtc < b.timeUtc ? -1 : a.timeUtc > b.timeUtc ? 1 : 0));
  return { schema: ABC_SCHEMA, ...ABC_LABELS, asOfUtc: B.length ? iso(B[B.length - 1].closeMs) : null, barsUsed: B.length, tfMinutes, htfMinutes: htfMin, config: cfg, setups: out, events };
}

// Owner NEG zones from the zones text file ("... | NEG 7268.00-7308.00"). Read only.
export function parseNegZones(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/NEG\s+(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g)) {
    const a = Number(m[1]), b = Number(m[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && b > a) out.push({ lo: a, hi: b });
  }
  return out;
}

function strip(p) { if (!p) return p; const { idx, ...rest } = p; return rest; }

export function contractTag(fromMs, toMs, contractCode, rollWindows = []) {
  let rollWindow = "OUTSIDE";
  for (const w of rollWindows || []) {
    const a = Date.parse(w.from + "T00:00:00Z"), b = Date.parse(w.to + "T23:59:59Z");
    const inA = fromMs >= a && fromMs <= b, inB = toMs >= a && toMs <= b;
    if ((fromMs < a && toMs >= a) || (fromMs <= b && toMs > b)) rollWindow = "SPANS_ROLL_BOUNDARY";
    else if (inA || inB) rollWindow = rollWindow === "SPANS_ROLL_BOUNDARY" ? rollWindow : "INSIDE_ROLL_WINDOW";
  }
  return { code: contractCode || null, basis: contractCode ? "AS_LABELED" : "UNVERIFIED", rollWindow };
}

// Match score against an answer key (the owner's TradingView ABC Model): same 0/A/B/C within tolTicks and tolBars, same levels.
export function matchScoreV1(setup, ref, { tolTicks = 2, tolBars = 1, tick = ABC_CONFIG.tick, tfMinutes = 10 } = {}) {
  const pts = ["zero", "a", "b", "c"], out = { points: {}, levels: {} };
  let n = 0, ok = 0;
  for (const k of pts) {
    if (!ref?.points?.[k]) continue;
    n++;
    const mine = setup?.points?.[k];
    const dPx = mine ? Math.abs(mine.price - ref.points[k].price) / tick : null;
    const dBars = mine && ref.points[k].barStartUtc ? Math.abs(Date.parse(mine.barStartUtc) - Date.parse(ref.points[k].barStartUtc)) / (tfMinutes * 60000) : 0;
    const m = mine != null && dPx <= tolTicks && dBars <= tolBars;
    if (m) ok++;
    out.points[k] = { match: m, mine: mine?.price ?? null, ref: ref.points[k].price, ticksOff: dPx, barsOff: mine ? dBars : null };
  }
  for (const [k, v] of Object.entries(ref?.levels || {})) {
    n++;
    const mine = k.startsWith("extA.") ? setup?.levels?.extA?.[k.slice(5)] : setup?.levels?.[k];
    const m = mine != null && Math.abs(mine - v) / tick <= tolTicks;
    if (m) ok++;
    out.levels[k] = { match: m, mine: mine ?? null, ref: v };
  }
  return { score: n ? fix(ok / n) : 0, matched: ok, of: n, ...out };
}
