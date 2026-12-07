// Engine 28 Backtester — retest limit orders after a missed move (#645). RESEARCH ONLY.
// Pure functions: no network, no file access, no order authority. Nothing in the app imports this.
//
// Owner design (#645, Dec 6 2026):
//   arm    : Engine 3 held LONG/SHORT 2+ checks inside an owner zone, price left the zone in the call
//            direction with no Strategy 1 entry, kill level (wave end, else midline) not broken
//   price  : inside the zone or its buffer (max(15% width, 2 pts)), on the trade side of the midline
//   fill   : a CLOSED 1m bar trades through the limit (LONG low <= limit, SHORT high >= limit)
//   volume : pullback on fading time-of-day relative volume vs the breakout leg (owner rule)
//   cancel : 10m close back beyond the midline, kill broken, target reached first, expiry
//   exits  : P1 (all 3 contracts' first target), then live rules: breakeven, then 50% lock; P2 next-zone midline

export const ES_TICK = 0.25;
const r2 = (x) => Math.round(x * 100) / 100;
const sign = (dir) => (dir === "SHORT" ? -1 : 1);
export const roundTick = (x) => r2(Math.round(x / ES_TICK) * ES_TICK);

// ---------- snapshot -> compact check record ----------
const KILL_RE = /invalid on a 10m close (below|above) ([0-9]+(?:\.[0-9]+)?)/i;

export function extractCheck(snap) {
  const st = snap?.strategies?.["intraday_scalp@10m"] || {};
  const r = st?.confluence?.context?.reaction || {};
  const h = r.engine3Strategy1Handoff || {};
  const hz = h.zone || {};
  const v7 = r.engine3V7 || null;
  const gate = r.engine3V7LiveGate || null;
  let kill = null;
  if (v7) {
    const texts = (v7.context?.sources || []).map((s) => s?.text || "");
    for (const t of texts) {
      const m = KILL_RE.exec(t);
      if (m) { kill = { side: m[1].toLowerCase(), price: Number(m[2]) }; break; }
    }
  }
  const z7 = gate?.zone || null;
  return {
    utc: snap?.snapshotTime || snap?.generatedAtUtc || null,
    price: Number(snap?.currentPrice ?? snap?.price ?? NaN),
    v5: {
      dir: h.direction || null,
      active: !!h.active,
      qualified: !!h.engine3Strategy1QualifiedForEngine6,
      quality: h.quality || null,
      zone: hz.lo != null ? { lo: Number(hz.lo), hi: Number(hz.hi) } : null,
    },
    v7: v7
      ? {
          dir: v7.direction || null,
          held: Number(v7.heldCycles || 0),
          grade: v7.grade || null,
          entryOk: v7.entryOk || null,
          visitActive: !!v7.visit?.active,
          visitId: v7.visit?.visitId || v7.visit?.lastExit?.visitId || null,
          inZoneOrBand: !!v7.location?.priceInZoneOrBand,
          zone: z7 ? { lo: Number(z7.low), hi: Number(z7.high) } : null,
          waveEnd: v7.engine22?.waveEnd ?? null,
          kill,
        }
      : null,
    gateApproved: gate ? !!gate.approved : null,
  };
}

// ---------- owner zones ----------
export function parseNegZones(text) {
  const seen = new Set();
  const out = [];
  const re = /NEG\s+([0-9]+(?:\.[0-9]+)?)\s*-\s*([0-9]+(?:\.[0-9]+)?)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    if (!(hi > lo)) continue;
    const k = `${lo}-${hi}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ lo, hi, mid: (lo + hi) / 2 });
  }
  return out.sort((a, b) => a.lo - b.lo);
}

export const bufferPoints = (z) => Math.max(0.15 * (z.hi - z.lo), 2);
export const zoneMid = (z) => (z.lo + z.hi) / 2;

// Next owner zone beyond the entry zone in the trade direction (not overlapping it).
export function nextZone(zones, zone, dir) {
  if (dir === "LONG") return zones.filter((z) => z.lo > zone.hi).sort((a, b) => a.lo - b.lo)[0] || null;
  return zones.filter((z) => z.hi < zone.lo).sort((a, b) => b.hi - a.hi)[0] || null;
}

// ---------- calls -> missed-move cases ----------
// checks: [{ t (sec), price, dir, held?, zone:{lo,hi}, kill? }] sorted by time, ONE engine source.
// A run = consecutive checks with the same LONG/SHORT direction and same zone, price inside zone+buffer.
// Held 2+ checks when the run has 2+ checks (or the engine itself reports held >= 2).
export function findHeldRuns(checks) {
  const runs = [];
  let cur = null;
  for (const c of checks) {
    const dirOk = c.dir === "LONG" || c.dir === "SHORT";
    const z = c.zone;
    const inside = dirOk && z && c.price >= z.lo - bufferPoints(z) && c.price <= z.hi + bufferPoints(z);
    if (inside && cur && cur.dir === c.dir && cur.zone.lo === z.lo && cur.zone.hi === z.hi && c.t - cur.last.t <= 15 * 60) {
      cur.checks.push(c);
      cur.last = c;
      continue;
    }
    if (cur) runs.push(cur);
    cur = inside ? { dir: c.dir, zone: { ...z }, checks: [c], first: c, last: c } : null;
  }
  if (cur) runs.push(cur);
  return runs
    .map((r) => ({ ...r, held: Math.max(r.checks.length, ...r.checks.map((c) => c.held || 0)) }))
    .filter((r) => r.held >= 2);
}

// Departure: first completed 1m/5m/10m bar (closed after the call held 2 checks) that CLOSES beyond
// the zone + buffer in the call direction, before any close back beyond the midline against the call.
export function findDeparture({ run, bars, barSec, maxSec = 4 * 3600 }) {
  const z = run.zone;
  const buf = bufferPoints(z);
  const mid = zoneMid(z);
  const heldAt = run.checks[1]?.t ?? run.first.t;
  for (const b of bars) {
    const close = b.time + barSec;
    if (close < heldAt) continue;
    if (close > heldAt + maxSec) return null;
    if (run.dir === "LONG") {
      if (b.close < mid) return null; // call failed before leaving
      if (b.close > z.hi + buf) return { time: close, price: b.close };
    } else {
      if (b.close > mid) return null;
      if (b.close < z.lo - buf) return { time: close, price: b.close };
    }
  }
  return null;
}

// ---------- retest prices ----------
// EDGE: the trade-side zone edge; E2T: edge + 2 ticks; E2P: edge + 2 points (both toward the trade, inside the buffer);
// POC: 1m volume point of control of the breakout leg, kept only if inside zone+buffer on the trade side.
export function retestPrices({ dir, zone, poc }) {
  const edge = dir === "LONG" ? zone.hi : zone.lo;
  // The assignment says "edge + 2 ticks" (0.5 pt); the #645 example says "top + 2 (7,310)" (2 pts). Both tested.
  const out = { EDGE: edge, E2T: r2(edge + sign(dir) * 2 * ES_TICK), E2P: r2(edge + sign(dir) * 2), POC: null };
  if (poc != null) {
    const mid = zoneMid(zone);
    const buf = bufferPoints(zone);
    const ok = dir === "LONG" ? poc > mid && poc <= zone.hi + buf : poc < mid && poc >= zone.lo - buf;
    out.POC = ok ? roundTick(poc) : null;
  }
  return out;
}

// Volume POC of bars (closed, before decision time): price bucket (1 pt) with the most volume,
// volume spread evenly across each bar's range.
export function volumePoc(bars, bucket = 1) {
  const m = new Map();
  for (const b of bars) {
    const lo = Math.floor(b.low / bucket);
    const hi = Math.floor(b.high / bucket);
    const n = hi - lo + 1;
    for (let k = lo; k <= hi; k += 1) m.set(k, (m.get(k) || 0) + (b.volume || 0) / n);
  }
  let best = null;
  for (const [k, v] of m) if (!best || v > best.v) best = { k, v };
  return best ? (best.k + 0.5) * bucket : null;
}

// ---------- time-of-day relative volume ----------
// 5m slot key = minutes since midnight UTC of the bar open. Baseline = average volume of the same slot
// over up to `lookback` PRIOR sessions (sessions = distinct 17:00-CT-anchored trade dates). Only bars
// before the session of the bar in question are used (no lookahead).
export function sessionKey(sec) {
  // CME session starts 17:00 CT (= 23:00Z in winter). Shift +1h so a session maps to one UTC date.
  return new Date((sec + 3600) * 1000).toISOString().slice(0, 10);
}

export function buildTodBaseline(bars5m, lookback = 10) {
  const bySlot = new Map(); // slot -> [{session, vol}]
  for (const b of bars5m) {
    const slot = Math.floor((b.time % 86400) / 300);
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push({ session: sessionKey(b.time), vol: b.volume || 0 });
  }
  return function relVol(bar) {
    const slot = Math.floor((bar.time % 86400) / 300);
    const sess = sessionKey(bar.time);
    const prior = (bySlot.get(slot) || []).filter((x) => x.session < sess).slice(-lookback);
    if (!prior.length) return { rv: null, n: 0 };
    const avg = prior.reduce((a, x) => a + x.vol, 0) / prior.length;
    return { rv: avg > 0 ? (bar.volume || 0) / avg : null, n: prior.length };
  };
}

// Owner rule: FADING when pullback average relVol <= frac x breakout-leg average AND no single pullback
// bar above the breakout-leg average. Uses only COMPLETED 5m bars closed by `atSec`.
// Breakout leg = bars from the run start to the move extreme; pullback = bars after the extreme.
// moveFromSec: the move's extreme is searched only from the 5m bar of the departure on (the move OUT of the zone).
export function pullbackVolume({ bars5m, relVol, legStartSec, atSec, dir, frac = 0.7, minBaseline = 3, moveFromSec = legStartSec }) {
  const done = bars5m.filter((b) => b.time >= legStartSec && b.time + 300 <= atSec);
  if (done.length < 2) return { state: "UNKNOWN", reason: "FEW_BARS" };
  const from = Math.max(0, done.findIndex((b) => b.time + 300 > moveFromSec));
  if (!done.some((b) => b.time + 300 > moveFromSec)) return { state: "UNKNOWN", reason: "NO_PULLBACK_BARS" };
  let ext = from;
  for (let i = from + 1; i < done.length; i += 1) {
    if (dir === "LONG" ? done[i].high >= done[ext].high : done[i].low <= done[ext].low) ext = i;
  }
  const leg = done.slice(0, ext + 1);
  const pb = done.slice(ext + 1);
  if (!pb.length) return { state: "UNKNOWN", reason: "NO_PULLBACK_BARS" };
  const rv = (b) => relVol(b);
  const legR = leg.map(rv);
  const pbR = pb.map(rv);
  if ([...legR, ...pbR].some((x) => x.rv == null || x.n < minBaseline)) return { state: "UNKNOWN", reason: "BASELINE_SHORT" };
  const legAvg = legR.reduce((a, x) => a + x.rv, 0) / legR.length;
  const pbAvg = pbR.reduce((a, x) => a + x.rv, 0) / pbR.length;
  const pbMax = Math.max(...pbR.map((x) => x.rv));
  const fading = pbAvg <= frac * legAvg && pbMax <= legAvg;
  return {
    state: fading ? "FADING" : "RISING",
    legAvg: r2(legAvg),
    pbAvg: r2(pbAvg),
    pbMax: r2(pbMax),
    ratio: r2(pbAvg / legAvg),
    baselineSessions: Math.min(...[...legR, ...pbR].map((x) => x.n)),
  };
}

// ---------- order life: wait for fill ----------
// Walk CLOSED 1m bars after arm time. Cancels (each checked on closed bars only, in time order):
//   kill broken (10m close beyond the kill), 10m close beyond the midline against the trade,
//   P1 reached before the fill, expiry. Fill when a 1m bar trades through the limit.
// If cancel evidence and the fill touch fall in the same minute, the cancel wins (conservative), except
// a P1 touch in the same 1m bar as the fill, which cannot be ordered: counted as filled.
// volCheck (optional, owner volume rule): volCheck(sec) -> FADING | RISING | UNKNOWN using 5m bars closed
// by sec. RISING on any 5m close after arm cancels; at the touch the state must be FADING (volLenient: only
// RISING blocks; UNKNOWN, e.g. no closed pullback bar yet, may fill).
export function waitForFill({ dir, limit, armSec, expirySec, bars1m, bars10m, mid, kill, p1, volCheck = null, volLenient = false, barSec = 60 }) {
  const s = sign(dir);
  let lastVolSlot = null;
  const tenCloses = bars10m.filter((b) => b.time + 600 > armSec).map((b) => ({ t: b.time + 600, c: b.close }));
  let k = 0;
  for (const b of bars1m) {
    if (b.time < armSec) continue;
    const closeT = b.time + barSec;
    if (closeT > expirySec) return { filled: false, reason: "EXPIRED", time: expirySec };
    while (k < tenCloses.length && tenCloses[k].t <= closeT) {
      const c = tenCloses[k].c;
      if (kill != null && s * (c - kill) < 0) return { filled: false, reason: "KILL_BROKEN", time: tenCloses[k].t };
      if (s * (c - mid) < 0) return { filled: false, reason: "MIDLINE_10M_CLOSE", time: tenCloses[k].t };
      k += 1;
    }
    if (volCheck) {
      const slot = Math.floor(b.time / 300); // 5m bars closed by this 1m bar's open
      if (slot !== lastVolSlot) {
        lastVolSlot = slot;
        if (volCheck(b.time) === "RISING") return { filled: false, reason: "VOLUME_RISING", time: b.time };
      }
    }
    const touched = dir === "LONG" ? b.low <= limit : b.high >= limit;
    const p1Hit = dir === "LONG" ? b.high >= p1 : b.low <= p1;
    if (touched && volCheck) {
      const v = volCheck(b.time);
      if (v === "RISING" || (v !== "FADING" && !volLenient)) return { filled: false, reason: v === "RISING" ? "VOLUME_RISING" : "VOLUME_UNKNOWN", time: closeT };
    }
    if (touched) return { filled: true, time: closeT, barOpen: b.time, price: limit };
    if (p1Hit) return { filled: false, reason: "TARGET_FIRST", time: closeT };
  }
  return { filled: false, reason: "NO_DATA_END", time: null };
}

// ---------- trade management after the fill ----------
// 3 contracts. P1 for all (C1 exits at P1). After P1: C2/C3 stop to breakeven, then lock 50% of best
// open profit (tighten only, from the NEXT bar); C2/C3 exit at P2. Stop first when stop and target share
// a bar. Bars must START after the fill minute (fill bar is not reused).
export function manageTrade({ dir, entry, stop, p1, p2, bars, contracts = 3 }) {
  const s = sign(dir);
  let stopPx = stop;
  let p1Done = false;
  let best = 0;
  const exits = [];
  let open = contracts;
  for (const b of bars) {
    const adverse = dir === "LONG" ? b.low : b.high;
    const fav = dir === "LONG" ? b.high : b.low;
    if (s * (adverse - stopPx) <= 0) {
      exits.push({ n: open, price: stopPx, time: b.time, reason: p1Done ? (stopPx === entry ? "BREAKEVEN" : "LOCK") : "STOP" });
      open = 0;
      break;
    }
    if (!p1Done && s * (fav - p1) >= 0) {
      exits.push({ n: 1, price: p1, time: b.time, reason: "P1" });
      open -= 1;
      p1Done = true;
    }
    if (p1Done && p2 != null && s * (fav - p2) >= 0 && open > 0) {
      exits.push({ n: open, price: p2, time: b.time, reason: "P2" });
      open = 0;
      break;
    }
    best = Math.max(best, s * (fav - entry));
    if (p1Done) {
      const lock = roundTick(entry + s * Math.max(0, 0.5 * best));
      const cand = s * (lock - stopPx) > 0 ? lock : stopPx;
      stopPx = s * (cand - entry) >= 0 ? cand : entry;
    }
  }
  const last = bars[bars.length - 1];
  if (open > 0 && last) exits.push({ n: open, price: last.close, time: last.time, reason: "OPEN_MARK" });
  const pts = exits.reduce((a, e) => a + e.n * s * (e.price - entry), 0);
  return { exits, points: r2(pts), perContract: r2(pts / contracts), stoppedBeforeP1: exits[0]?.reason === "STOP", open: exits.some((e) => e.reason === "OPEN_MARK") };
}

// Result for 3 MES and 2 MES (C1 exits at P1; the rest are managed). $5 per point per MES.
export function sizeResults({ dir, entry, stop, p1, p2, bars, dpp = 5 }) {
  const r3 = manageTrade({ dir, entry, stop, p1, p2, bars, contracts: 3 });
  const r2m = manageTrade({ dir, entry, stop, p1, p2, bars, contracts: 2 });
  return { r3, r2: r2m, usd3: r2(r3.points * dpp), usd2: r2(r2m.points * dpp) };
}

export const isDaySession = (sec) => {
  // Day = 06:30-13:00 AZ (UTC-7) = 13:30-20:00Z.
  const m = Math.floor((sec % 86400) / 60);
  return m >= 13 * 60 + 30 && m < 20 * 60;
};
