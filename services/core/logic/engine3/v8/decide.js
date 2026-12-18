// Engine 3 v8 — the strict code caller inside the cage. SHADOW: not wired to Engine 6 or orders.
// Rules: docs/engines/ENGINE3.md §00 (owner-locked Dec 18 2026 10:53 AZ: "the cage and the AI").
//
// LAYER 1 — THE CAGE (hard locks; an AI caller can never break them; `cage()` below):
//   1. price is at the zone Engine 26 gives (Engine 3 never picks its own);
//   2. never against a running ES Active Move (Engine 29): running UP -> no SHORT, running DOWN -> no LONG;
//   3. fresh data only (missing / stale 10m candles or no zone -> WAIT);
//   4. stops and size are Engine 8's (Engine 3 only shows the Strategy 1 stop).
// THE STRICT CODE CALLER (live version until the AI earns the job), completed 10m candles only (5m never decides):
//   - the visit = the latest run of 10m candles touching the DRAWN zone (the buffer is for watching only);
//   - a side TAKES the midline (it was on the other side first, then a 10m close across) and the next 10m close HOLDS;
//   - GO when that close is inside the drawn zone, no more than 25% of the width past the midline, and the cage allows the side;
//   - the GO ends on: the other side taking and holding the midline; price reaching the next zone; Engine 22's count killed;
//     60 min with no fill. One wick or one 10m close against does not end it.
// LAYER 2 — THE AI SLOT: `facts` + `allowedCalls` are what an AI caller will read later; it can only choose from allowedCalls.
// Market locks other than the Active Move (ES Master, range, Live 10m) are Engine 6's: shown in `facts.market`, never decided here.
// Engine 3 never reads Engine 4, never sets stops or targets, never routes orders. Stateless and pure: everything is rebuilt
// from the candles at every call, so a restart can never keep an old GO alive.

import { V8_CONFIG, V8_VERSION, V8_RECORD_SCHEMA } from "./config.js";
import { zoneBufferPoints } from "../v7/zoneBuffer.js";

const MIN = 60000, TEN = 10 * MIN;
const ON = new Set(["yes", "true", "on", "1"]);
/** Switch (default OFF). Shadow only: even ON, nothing reads this record for trading until Brian wires it in. */
export const engine3V8Enabled = (env = process.env) => ON.has(String(env?.ENGINE3_V8_ENABLED ?? "").trim().toLowerCase());

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const OPP = { LONG: "SHORT", SHORT: "LONG" };

/** Completed 10m candles in one shape, de-duplicated, sorted. Accepts startMs or time (seconds or ms). */
export function norm10m(bars, now) {
  const m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    let s = num(b?.startMs ?? b?.time ?? b?.t);
    if (s === null || s <= 0) continue;
    if (s < 1e12) s *= 1000;
    const o = num(b?.open), h = num(b?.high), l = num(b?.low), c = num(b?.close);
    if ([o, h, l, c].some((x) => x === null) || h < l || s + TEN > now) continue;
    m.set(s, { startMs: s, closeTimeMs: s + TEN, open: o, high: h, low: l, close: c, volume: num(b?.volume) ?? 0 });
  }
  return [...m.values()].sort((a, b) => a.startMs - b.startMs);
}

export function zoneOf(g) {
  const low = num(g?.low), high = num(g?.high);
  if (low === null || high === null || !(high > low)) return null;
  const midline = num(g?.midline) ?? (low + high) / 2;
  return { low, high, midline, width: high - low, id: g?.id ?? g?.zoneId ?? null };
}

/** Strategy 1 stop (shown only; Engine 8 owns it): 0.25% beyond the far edge, rounded outward to the tick. */
export function strategy1Stop(side, z, cfg = V8_CONFIG) {
  const edge = side === "LONG" ? z.low : z.high;
  const t = (side === "LONG" ? edge - edge * cfg.strategy1StopPct : edge + edge * cfg.strategy1StopPct) / cfg.tick;
  return Number(((side === "LONG" ? Math.floor(t + 1e-9) : Math.ceil(t - 1e-9)) * cfg.tick).toFixed(2));
}

/** The nearest other owner zone in the trade's direction (for "price reaches the next zone"). */
export function nextZone(side, z, zones) {
  const all = (Array.isArray(zones) ? zones : []).map(zoneOf).filter(Boolean);
  if (side === "LONG") return all.filter((x) => x.low > z.high).sort((a, b) => a.low - b.low)[0] ?? null;
  return all.filter((x) => x.high < z.low).sort((a, b) => b.high - a.high)[0] ?? null;
}

/**
 * Read the ES Active Move block from Engine 29's feed (`/live/engine29-for-engine4` latest.activeMove):
 * { value: UP|DOWN|NONE|UNKNOWN, phase, reason }. Returns { state: "RUNNING_UP"|"RUNNING_DOWN"|"NOT_RUNNING"|"UNKNOWN", ... }.
 */
export function readActiveMove(am, cfg = V8_CONFIG) {
  const value = String(am?.value ?? "UNKNOWN").toUpperCase();
  const phase = am?.phase ? String(am.phase).toUpperCase() : null;
  if (value !== "UP" && value !== "DOWN") {
    return { state: value === "NONE" ? "NOT_RUNNING" : "UNKNOWN", value, phase, reason: am?.reason ?? (value === "NONE" ? null : "NO_ACTIVE_MOVE_READING") };
  }
  const notRunning = phase ? cfg.activeMoveNotRunningPhases.includes(phase) : !cfg.activeMoveMissingPhaseIsRunning;
  return { state: notRunning ? "NOT_RUNNING" : value === "UP" ? "RUNNING_UP" : "RUNNING_DOWN", value, phase, reason: null };
}

/**
 * LAYER 1 — the cage. Which sides may be called right now, and why not. Used by the code caller AND (later) to check any AI call.
 * @returns {{ ok: boolean, allowed: { LONG: boolean, SHORT: boolean }, locks: Array<{ name, pass, detail, side? }> }}
 */
export function cage({ atZone, healthy, health = [], activeMove }, cfg = V8_CONFIG) {
  const am = readActiveMove(activeMove, cfg);
  const locks = [
    { name: "AT_THE_ZONE", pass: !!atZone, detail: atZone ? "price is at the zone" : "price is not at the zone" },
    { name: "FRESH_DATA", pass: !!healthy, detail: healthy ? "10m candles and zone fresh" : health.join(", ") },
  ];
  const amUnknown = am.state === "UNKNOWN";
  const amBlocksAll = amUnknown && cfg.activeMoveStaleBlocks;
  locks.push({ name: "NOT_AGAINST_RUNNING_ACTIVE_MOVE", side: "SHORT", pass: am.state !== "RUNNING_UP" && !amBlocksAll,
    detail: `Active Move ${am.value}${am.phase ? " " + am.phase : ""}${amUnknown ? ` (${am.reason ?? "unknown"} — ${cfg.activeMoveStaleBlocks ? "blocks" : "no vote"})` : ""}` });
  locks.push({ name: "NOT_AGAINST_RUNNING_ACTIVE_MOVE", side: "LONG", pass: am.state !== "RUNNING_DOWN" && !amBlocksAll,
    detail: locks.at(-1).detail });
  const base = locks.filter((l) => !l.side).every((l) => l.pass);
  const allowed = {
    LONG: base && locks.filter((l) => l.side === "LONG").every((l) => l.pass),
    SHORT: base && locks.filter((l) => l.side === "SHORT").every((l) => l.pass),
  };
  return { ok: base, allowed, activeMove: am, locks };
}

const overlaps = (b, z) => b.high >= z.low && b.low <= z.high;
const insideZone = (p, z) => fin(p) && p >= z.low && p <= z.high;
const sideOf = (c, z, cfg) => (c > z.midline + cfg.holdBandPts ? "ABOVE" : c < z.midline - cfg.holdBandPts ? "BELOW" : "AT");
const holds = (side, c, z, cfg) => (side === "LONG" ? c >= z.midline - cfg.holdBandPts : c <= z.midline + cfg.holdBandPts);
const withinLocation = (side, p, z, cfg) => {
  const lim = cfg.maxPastMidlinePctOfWidth * z.width;
  return side === "LONG" ? p <= z.midline + lim : p >= z.midline - lim;
};

/** The code caller's own checks for a side on one completed 10m candle (the cage is checked separately). */
export function codeChecks(side, bar, z, cfg = V8_CONFIG) {
  const lim = r2(cfg.maxPastMidlinePctOfWidth * z.width);
  return [
    { name: "INSIDE_DRAWN_ZONE", pass: insideZone(bar.close, z), detail: `10m close ${bar.close} vs zone ${z.low}–${z.high}` },
    { name: "NEAR_MIDLINE", pass: withinLocation(side, bar.close, z, cfg),
      detail: `no more than ${lim} pts (${cfg.maxPastMidlinePctOfWidth * 100}% of width) past the midline ${z.midline}` },
  ];
}

/**
 * Engine 3 v8 decision.
 *   zone        the owner zone Engine 26 gives { low, high, midline?, id? }
 *   atZone      Engine 26's location alarm (price in the zone or its approach-side buffer) — cage lock 1. When not given,
 *               the last completed 10m candle touching the zone +/- the shared buffer max(15% of width, 2 pts) is used.
 *   zones       all owner zones (only to find the next zone in the trade's direction)
 *   bars10m     10m candles (completed ones are used)
 *   now         ms
 *   price       as-of price (optional; the last 10m close otherwise) — only for "entry OK now"
 *   activeMove  Engine 29 feed block latest.activeMove { value, phase, reason } — cage lock 2
 *   engine22    { countKilled: boolean|null } — killed ends a GO
 *   fill        { filled: boolean } for the current GO — unknown counts as not filled (the 60-min rule fails safe)
 *   market      shown only (ES Master, Live 10m, 1h, squeeze, trap...) for the AI slot and Engine 6. Never decides here.
 */
export function decideV8({ zone = null, zones = [], bars10m = [], now = Date.now(), price = null, atZone = null, activeMove = null,
  engine22 = null, fill = null, market = null } = {}, cfg = V8_CONFIG) {
  const z = zoneOf(zone);
  const bars = norm10m(bars10m, now);
  const last = bars.at(-1) ?? null;
  const health = [];
  if (!z) health.push("NO_ZONE");
  if (!last) health.push("NO_10M_CANDLES");
  else if (now - last.closeTimeMs > cfg.maxBarAgeMin * MIN) health.push("STALE_10M_CANDLES");
  const healthy = health.length === 0;

  const base = { schema: V8_RECORD_SCHEMA, version: V8_VERSION, shadow: true, asOfMs: now, asOf: new Date(now).toISOString(), healthy, health, zone: z,
    ai: { slot: "EMPTY", note: "An AI caller may later read `facts` and choose only from `allowedCalls`; `cage` is re-checked on its answer. Not active." } };
  if (!z || !last) {
    const cg = cage({ atZone: false, healthy: false, health, activeMove }, cfg);
    return { ...base, call: "WAIT", reasons: health, cage: cg, go: { active: false }, entryOk: false, allowedCalls: ["WAIT"],
      facts: { activeMove: cg.activeMove, market: market ?? null } };
  }

  // ---- the visit: the latest run of 10m candles touching the drawn zone ----
  let L = -1;
  for (let i = bars.length - 1; i >= 0; i--) if (overlaps(bars[i], z)) { L = i; break; }
  let S = L;
  while (S > 0 && overlaps(bars[S - 1], z)) S--;
  const arrived = S > 0 ? sideOf(bars[S - 1].close, z, cfg) : null;
  const buf = zoneBufferPoints(z.width) ?? 0;
  const atZoneNow = typeof atZone === "boolean" ? atZone : (last.high >= z.low - buf && last.low <= z.high + buf);

  // The cage at "now" (the Active Move reading is only known now, so it is applied at the decision moment, not in the replay).
  const cg = cage({ atZone: atZoneNow, healthy, health, activeMove }, cfg);

  const events = [];
  let owner = null, ownerSinceMs = null, pending = null, go = null, ended = null, lastChecks = null;
  const fresh = { LONG: false, SHORT: false }; // a new take+hold allows one GO start
  let lastSide = arrived === "AT" ? null : arrived;

  if (L >= 0) {
    for (let i = S; i < bars.length; i++) {
      const b = bars[i], s = sideOf(b.close, z, cfg);
      // 1) confirmation of a pending take
      if (pending && i > pending.idx) {
        if (holds(pending.side, b.close, z, cfg)) {
          pending.held++;
          if (pending.held >= cfg.heldCloses) {
            owner = pending.side; ownerSinceMs = b.closeTimeMs; fresh[owner] = true; fresh[OPP[owner]] = false;
            events.push({ atMs: b.closeTimeMs, type: "OWNS_MIDLINE", side: owner, close: b.close });
            pending = null;
          }
        } else {
          events.push({ atMs: b.closeTimeMs, type: "TAKE_FAILED", side: pending.side, close: b.close });
          pending = null;
        }
      }
      // 2) a new take: a 10m close across the midline from the other side
      const takeSide = s === "ABOVE" && lastSide === "BELOW" ? "LONG" : s === "BELOW" && lastSide === "ABOVE" ? "SHORT" : null;
      if (takeSide && takeSide !== owner) {
        events.push({ atMs: b.closeTimeMs, type: "TOOK_MIDLINE", side: takeSide, close: b.close });
        if (cfg.heldCloses <= 0) { owner = takeSide; ownerSinceMs = b.closeTimeMs; fresh[owner] = true; fresh[OPP[owner]] = false; }
        else pending = { side: takeSide, idx: i, held: 0 };
      }
      if (s !== "AT") lastSide = s;

      // 3) GO ends
      if (go) {
        let why = null;
        if (owner === OPP[go.side]) why = "OTHER_SIDE_TOOK_AND_HELD_MIDLINE";
        else {
          const nz = nextZone(go.side, z, zones);
          if (nz && (go.side === "LONG" ? b.high >= nz.low : b.low <= nz.high)) why = "REACHED_NEXT_ZONE";
          else if (fill?.filled !== true && b.closeTimeMs - go.startMs >= cfg.goMaxNoFillMin * MIN) why = "NO_FILL_60_MIN";
        }
        if (why) { ended = { side: go.side, startMs: go.startMs, endMs: b.closeTimeMs, reason: why }; events.push({ atMs: b.closeTimeMs, type: "GO_ENDED", side: go.side, reason: why }); go = null; }
      }

      // 4) GO start: the owner side after a fresh take+hold, on a 10m close that passes the code checks.
      //    The cage's Active Move lock is checked at "now" (below), so a GO it blocks is reported as blocked, never as on.
      if (!go && owner && fresh[owner]) {
        const checks = codeChecks(owner, b, z, cfg);
        lastChecks = { side: owner, atMs: b.closeTimeMs, checks };
        if (checks.every((c) => c.pass)) {
          go = { side: owner, startMs: b.closeTimeMs, startPrice: b.close };
          fresh[owner] = false;
          events.push({ atMs: b.closeTimeMs, type: "GO", side: owner, close: b.close });
        }
      }
    }
  }

  // at "now": Engine 22 kill and the no-fill clock between candles
  const endNow = (reason) => { ended = { side: go.side, startMs: go.startMs, endMs: now, reason }; events.push({ atMs: now, type: "GO_ENDED", side: go.side, reason }); go = null; };
  if (go && engine22?.countKilled === true) endNow("ENGINE22_COUNT_KILLED");
  if (go && fill?.filled !== true && now - go.startMs >= cfg.goMaxNoFillMin * MIN) endNow("NO_FILL_60_MIN");

  // The cage decides whether the code's GO may stand. Lock 1 (at the zone) is not re-applied to a GO already running
  // (leaving the zone in the GO's direction does not end it); it does stop "entry OK now".
  const goSideCaged = go && !(cg.locks.filter((l) => l.side === go.side).every((l) => l.pass) && healthy);
  const p = num(price) ?? last.close;
  const reasons = [];
  if (!healthy) reasons.push(...health);
  if (goSideCaged) reasons.push(`${go.side} GO blocked by the cage: ${cg.locks.filter((l) => !l.pass).map((l) => `${l.name} — ${l.detail}`).join("; ")}`);
  if (pending) reasons.push(`WAITING_FOR_HOLD: ${pending.side} took the midline, needs ${cfg.heldCloses} more 10m close holding`);
  if (!go) {
    if (L < 0 || !atZoneNow) reasons.push("NOT_AT_THE_ZONE");
    if (L >= 0 && !owner && !pending) reasons.push("NO_SIDE_HAS_TAKEN_THE_MIDLINE");
    else if (!pending && lastChecks && lastChecks.checks.some((c) => !c.pass)) for (const c of lastChecks.checks) if (!c.pass) reasons.push(`${lastChecks.side} not yet: ${c.name} — ${c.detail}`);
    if (owner && !fresh[owner] && !pending && !(lastChecks?.checks?.some((c) => !c.pass))) reasons.push(`${owner} owns the midline; a new GO needs a fresh take and hold`);
    if (owner && !cg.allowed[owner] && atZoneNow) reasons.push(`${owner} would be blocked by the cage: ${cg.locks.filter((l) => !l.pass && (!l.side || l.side === owner)).map((l) => l.name).join(", ")}`);
  }

  const call = go && !goSideCaged ? go.side : "WAIT";
  const entryOk = call !== "WAIT" && insideZone(p, z) && withinLocation(call, p, z, cfg);
  const allowedCalls = ["WAIT", ...["LONG", "SHORT"].filter((s) => cg.allowed[s])];

  return {
    ...base,
    call,
    reasons: call === "WAIT" ? reasons : [`GO ${call}: ${call === "LONG" ? "buyers" : "sellers"} took and held the midline; cage OK`],
    cage: cg,
    go: go ? { active: call !== "WAIT", side: go.side, startMs: go.startMs, start: new Date(go.startMs).toISOString(), startPrice: go.startPrice,
      ageMin: Math.round((now - go.startMs) / MIN), stopShown: strategy1Stop(go.side, z, cfg), blockedByCage: !!goSideCaged, lastEnded: ended }
      : { active: false, lastEnded: ended },
    entryOk,
    entryRule: "market at the GO, only while price is inside the drawn zone and within the midline limit; size by the 40-pt rule (Engine 8)",
    allowedCalls,
    facts: {
      price: p,
      last10m: bars.slice(-12).map((b) => ({ start: new Date(b.startMs).toISOString(), open: b.open, high: b.high, low: b.low, close: b.close })),
      activeMove: cg.activeMove,
      zoneRead: {
        visitStartMs: L >= 0 ? bars[S].startMs : null, atZoneNow,
        arrivedFrom: arrived === "ABOVE" ? "ABOVE_MIDLINE" : arrived === "BELOW" ? "BELOW_MIDLINE" : null,
        owner, ownerSinceMs, pending: pending ? { side: pending.side, held: pending.held } : null,
        priceVsMidline: r2(p - z.midline), half: p > z.midline ? "TOP" : p < z.midline ? "BOTTOM" : "MIDLINE", lastChecks,
      },
      events: events.slice(-12).map((e) => ({ ...e, at: new Date(e.atMs).toISOString() })),
      engine22: engine22 ?? null,
      market: market ? { ...market, note: "shown only — ES Master, range and Live 10m locks are Engine 6's" } : null,
    },
  };
}
