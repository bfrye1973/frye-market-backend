// Engine 28 Backtester — should an Engine 3 call be blocked or downgraded when the OTHER side shows
// price/volume evidence at the edge? (#446, owner redirect Dec 6 2026 20:11 AZ). RESEARCH ONLY.
// Pure functions: no network, no files, no order authority. Nothing in the app imports this.
//
// Evidence of the other side at the edge (SHORT call -> buyers at the zone BOTTOM; LONG -> sellers at the TOP):
//   (a) E18   Engine 18 says that edge is DEFENDED by the other side (snapshot at the call; UNKNOWN if not published)
//   (b) E4    Engine 4 v8 absorption for the other side, >= 2x time-of-day volume, bar closed in the last 60 min
//   (c) SWEEP owner §10.4: in the last 6 completed 10m bars price traded beyond that edge and a 10m close came back inside
// Lift: a completed 10m close beyond the swept / defended extreme after the evidence (before the call) cancels it.
// Variants: P0 no change · P1 block when 2 of (a,b,c) · P2 block when any 1 · P3 downgrade to B (tag only).
//
// Side table (owner: "wave counts haven't been that accurate"): Engine 22 Submicro "C at its end levels" accuracy.

export const ES_TICK = 0.25;
const r2 = (x) => Math.round(x * 100) / 100;
export const sign = (dir) => (dir === "SHORT" ? -1 : 1);
export const roundTick = (x) => r2(Math.round(x / ES_TICK) * ES_TICK);
export const zoneMid = (z) => (z.lo + z.hi) / 2;
export const bufferPoints = (z) => Math.max(0.15 * (z.hi - z.lo), 2);

export const isDaySession = (sec) => {
  // Day = 06:30-13:00 AZ (UTC-7) = 13:30-20:00Z.
  const m = Math.floor((sec % 86400) / 60);
  return m >= 13 * 60 + 30 && m < 20 * 60;
};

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

export function nextZone(zones, zone, dir) {
  if (dir === "LONG") return zones.filter((z) => z.lo > zone.hi).sort((a, b) => a.lo - b.lo)[0] || null;
  return zones.filter((z) => z.hi < zone.lo).sort((a, b) => b.hi - a.hi)[0] || null;
}

// ---------- calls ----------
// checks: [{ t, price, dir, held?, zone:{lo,hi} }] sorted, one engine source. A run = consecutive checks with the
// same LONG/SHORT and zone, price inside zone+buffer, gaps <= 15 min. The CALL is the first check at which the run
// has been held 2+ checks (or the engine reports held >= 2). Entry = that check's price and time.
export function findCalls(checks) {
  const calls = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    let n = 0;
    for (const c of cur.checks) {
      n += 1;
      if (n >= 2 || (c.held || 0) >= 2) {
        calls.push({ dir: cur.dir, zone: cur.zone, at: c, first: cur.checks[0], checks: cur.checks });
        break;
      }
    }
  };
  for (const c of checks) {
    const dirOk = c.dir === "LONG" || c.dir === "SHORT";
    const z = c.zone;
    const inside = dirOk && z && c.price >= z.lo - bufferPoints(z) && c.price <= z.hi + bufferPoints(z);
    if (inside && cur && cur.dir === c.dir && cur.zone.lo === z.lo && cur.zone.hi === z.hi && c.t - cur.checks.at(-1).t <= 15 * 60) {
      cur.checks.push(c);
      continue;
    }
    flush();
    cur = inside ? { dir: c.dir, zone: { ...z }, checks: [c] } : null;
  }
  flush();
  return calls;
}

// ---------- evidence ----------
// The edge the OTHER side defends against this call, and who defends it.
export const otherSide = (dir) => (dir === "SHORT" ? { edge: "bottom", who: "BUYERS" } : { edge: "top", who: "SELLERS" });
const edgePrice = (zone, dir) => (dir === "SHORT" ? zone.lo : zone.hi);

// (c) §10.4 sweep-and-reclaim of the other side's edge in the last `n` completed 10m bars closed by atSec.
export function sweepReclaim({ bars10m, zone, dir, atSec, n = 6 }) {
  const done = bars10m.filter((b) => b.time + 600 <= atSec).slice(-n);
  if (done.length < n) return { state: "UNKNOWN", reason: "FEW_10M_BARS" };
  const edge = edgePrice(zone, dir);
  const s = sign(dir); // SHORT call: other side = buyers below -> "beyond" = lower
  const beyondEdge = (px) => (s < 0 ? px < edge : px > edge);
  const far = (b) => (s < 0 ? b.low : b.high);
  // Episodes: a sweep starts on a bar trading beyond the edge; its extreme grows until a 10m close back inside
  // (reclaim), then it is fixed. A later 10m close beyond that fixed extreme = the sweep FAILED (lift); a new
  // sweep can start after it. YES only when the latest episode is reclaimed, not failed, and the last close is inside.
  let ep = null;
  let failed = 0;
  for (const b of done) {
    if (ep && ep.reclaimSec != null && (s < 0 ? b.close < ep.extreme : b.close > ep.extreme)) {
      failed += 1;
      ep = null;
    }
    if (!ep && beyondEdge(far(b))) ep = { extreme: far(b), sinceSec: b.time + 600, reclaimSec: null };
    else if (ep && ep.reclaimSec == null) ep.extreme = s < 0 ? Math.min(ep.extreme, far(b)) : Math.max(ep.extreme, far(b));
    if (ep && ep.reclaimSec == null && !beyondEdge(b.close)) ep.reclaimSec = b.time + 600;
  }
  if (!ep) return failed ? { state: "NO", reason: "LIFTED_10M_CLOSE_BEYOND" } : { state: "NO" };
  if (ep.reclaimSec == null || beyondEdge(done.at(-1).close)) return { state: "NO", reason: "NOT_RECLAIMED" };
  return { state: "YES", extreme: ep.extreme, sinceSec: ep.sinceSec, reclaimSec: ep.reclaimSec };
}

// (a) Engine 18 at the call check. UNKNOWN when not read or read for another zone.
export function e18Evidence({ check, zone, dir }) {
  const e = check?.e18;
  if (!e || !e.read) return { state: "UNKNOWN", reason: "NOT_PUBLISHED" };
  if (e.zone) {
    const m = /([0-9.]+)_([0-9.]+)/.exec(e.zone);
    if (m && (Math.abs(Number(m[1]) - zone.lo) > 0.5 || Math.abs(Number(m[2]) - zone.hi) > 0.5)) return { state: "UNKNOWN", reason: "OTHER_ZONE" };
  }
  const os = otherSide(dir);
  const lv = e[os.edge];
  if (!lv || !lv.state) return { state: "UNKNOWN", reason: "EDGE_NOT_VOTED" };
  const yes = lv.state === "DEFENDED" && (!lv.defender || lv.defender === os.who);
  return yes ? { state: "YES", extreme: edgePrice(zone, dir), sinceSec: check.t - 3600 } : { state: "NO", vote: lv.state };
}

// (b) Engine 4 v8 absorption for the other side, >= minRelVol x time-of-day, bar closed in [atSec-windowSec, atSec].
export function e4Evidence({ checks, dir, atSec, windowSec = 3600, minRelVol = 2 }) {
  const win = checks.filter((c) => c.t <= atSec && c.t >= atSec - windowSec);
  const read = win.filter((c) => c.e4?.read);
  if (!read.length) return { state: "UNKNOWN", reason: "NOT_PUBLISHED" };
  const os = otherSide(dir);
  let best = null;
  for (const c of read) {
    const a = c.e4.absorption;
    if (!a || a.side !== os.who || a.atMs == null) continue;
    const s = a.atMs / 1000;
    if (s > atSec || s < atSec - windowSec) continue;
    if (!(a.relVol >= minRelVol)) continue;
    if (!best || s < best.sinceSec) best = { sinceSec: s, relVol: a.relVol };
  }
  return best ? { state: "YES", ...best } : { state: "NO" };
}

// Lift: a completed 10m close beyond `extreme` (other side's direction) after sinceSec and by atSec.
export function lifted({ bars10m, dir, extreme, sinceSec, atSec }) {
  const s = sign(dir);
  return bars10m.some((b) => b.time + 600 > sinceSec && b.time + 600 <= atSec && (s < 0 ? b.close < extreme : b.close > extreme));
}

// All three evidence reads for one call, lift applied. The extreme for every YES is the further of the edge and
// any swept extreme (owner: "10m close beyond the swept or defended extreme").
export function evidenceForCall({ call, checksAll, bars10m }) {
  const { dir, zone } = call;
  const atSec = call.at.t;
  const c = sweepReclaim({ bars10m, zone, dir, atSec });
  const a = e18Evidence({ check: call.at, zone, dir });
  const b = e4Evidence({ checks: checksAll, dir, atSec });
  const s = sign(dir);
  const ext = c.state === "YES" ? (s < 0 ? Math.min(c.extreme, zone.lo) : Math.max(c.extreme, zone.hi)) : edgePrice(zone, dir);
  for (const e of [a, b]) {
    // (c) carries its own lift (failed sweep) inside sweepReclaim.
    if (e.state !== "YES") continue;
    if (lifted({ bars10m, dir, extreme: ext, sinceSec: e.sinceSec ?? atSec - 3600, atSec })) {
      e.state = "NO";
      e.reason = "LIFTED_10M_CLOSE_BEYOND";
    }
  }
  return { a, b, c, extreme: ext };
}

// Variant decision. Returns { action: PASS|BLOCK|TAG_B, couldChange } where couldChange = an UNKNOWN input
// could flip the decision with full data.
export function decide(ev, variant) {
  const st = [ev.a.state, ev.b.state, ev.c.state];
  const yes = st.filter((x) => x === "YES").length;
  const unk = st.filter((x) => x === "UNKNOWN").length;
  const need = variant === "P1" ? 2 : 1;
  if (variant === "P0") return { action: "PASS", couldChange: false };
  const hit = yes >= need;
  const couldChange = !hit && yes + unk >= need;
  if (variant === "P3") return { action: hit ? "TAG_B" : "PASS", couldChange };
  return { action: hit ? "BLOCK" : "PASS", couldChange };
}

// ---------- Strategy 1 plan (live rules) ----------
// Stop 0.25% beyond the entry zone's far edge, rounded outward; P1 next zone near edge, 80% of the way from entry
// when midline-to-midline > 90 pts (rounded toward entry); P2 target zone midline.
export function strategy1Plan({ dir, entry, zone, target }) {
  const s = sign(dir);
  const edge = dir === "LONG" ? zone.lo : zone.hi;
  const buf = Math.max(edge * 0.0025, ES_TICK);
  const raw = dir === "LONG" ? edge - buf : edge + buf;
  const stop = r2((dir === "LONG" ? Math.floor(raw / ES_TICK + 1e-9) : Math.ceil(raw / ES_TICK - 1e-9)) * ES_TICK);
  if (!target) return { stop, p1: null, p2: null, wide: false };
  const near = dir === "LONG" ? target.lo : target.hi;
  const wide = Math.abs(zoneMid(target) - zoneMid(zone)) > 90;
  let p1 = near;
  if (wide) {
    const x = entry + 0.8 * (near - entry);
    p1 = r2((s > 0 ? Math.floor(x / ES_TICK + 1e-9) : Math.ceil(x / ES_TICK - 1e-9)) * ES_TICK);
  }
  const p2 = roundTick(zoneMid(target));
  return { stop, p1, p2: s * (p2 - p1) > 0 ? p2 : null, wide };
}

// 3 contracts: C1 at P1; after P1 the rest go to breakeven, then lock 50% of the best open profit (tighten only,
// from the next bar); exit at P2. Stop first when stop and target share a bar. Bars start AFTER the entry bar.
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
    if (!p1Done && p1 != null && s * (fav - p1) >= 0) {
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
  return { exits, points: r2(pts), first: exits[0]?.reason || null, open: exits.some((e) => e.reason === "OPEN_MARK") };
}

// Simple outcome: +X or -X points first (bars after entry). Same bar both -> LOSS (conservative).
export function firstTo({ dir, entry, bars, pts = 20 }) {
  const s = sign(dir);
  for (const b of bars) {
    const up = s * ((dir === "LONG" ? b.high : b.low) - entry) >= pts;
    const dn = s * ((dir === "LONG" ? b.low : b.high) - entry) <= -pts;
    if (dn) return { result: "LOSS", time: b.time };
    if (up) return { result: "WIN", time: b.time };
  }
  return { result: "OPEN", time: null };
}

// ---------- side table: Engine 22 "C at its end levels" ----------
// An event = first check where the Submicro card is a corrective C, its 1.0 or 1.272 level is touched, it names the
// next direction (UP/DOWN) and its expectation is not CANCELLED. One event per card identity (B price, A length, next).
export function waveEndEvents(checks) {
  const out = [];
  const seen = new Set();
  for (const c of checks) {
    const w = c.e22;
    if (!w || !w.corrective || w.wave !== "C" || !(w.next === "UP" || w.next === "DOWN")) continue;
    if (w.expState === "CANCELLED") continue;
    const touched = (w.levels || []).filter((l) => l.touched && (Math.abs(l.ratio - 1) < 1e-6 || Math.abs(l.ratio - 1.272) < 1e-6));
    if (!touched.length) continue;
    const key = `${w.bPrice}|${w.aLen}|${w.next}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Kill as published; the EXTENDING kill = the 1.618 level (B -/+ 1.618 x A), only when A and B are published.
    const s = w.next === "UP" ? -1 : 1; // C runs opposite to next
    const k1618 = w.bPrice != null && w.aLen != null ? roundTick(w.bPrice + s * 1.618 * w.aLen) : null;
    out.push({ t: c.t, price: c.price, next: w.next, kill: w.kill?.price ?? null, kill1618: k1618, touched: touched.map((l) => l.ratio), key });
  }
  return out;
}

// Did price move >= movePts in `next` before a completed 10m close beyond `kill`? Uses bars after the event.
export function scoreWaveEnd({ ev, kill, bars, bars10m, movePts = 15 }) {
  if (kill == null) return { result: "NO_KILL" };
  const s = ev.next === "UP" ? 1 : -1;
  const closes = bars10m.filter((b) => b.time + 600 > ev.t).map((b) => ({ t: b.time + 600, c: b.close }));
  let k = 0;
  for (const b of bars) {
    if (b.time < ev.t) continue;
    while (k < closes.length && closes[k].t <= b.time) {
      if (s * (closes[k].c - kill) < 0) return { result: "KILLED", time: closes[k].t };
      k += 1;
    }
    if (s * ((s > 0 ? b.high : b.low) - ev.price) >= movePts) return { result: "RIGHT", time: b.time };
  }
  return { result: "OPEN" };
}
