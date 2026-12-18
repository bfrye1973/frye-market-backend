// Engine 4 v8 — Part 2: VOLUME READ for one completed 5m bar. Pure; never throws.
// Side comes from at least two agreeing pieces of evidence (close location, rejection
// wick, close-to-close progress) or a zone-edge defense; candle colour is never used.
// Inferred from OHLCV only (not real order flow).

import { ENGINE4_V8_CONFIG } from "./engine4V8Config.js";
import { marketSlotOf, segmentAt } from "./marketClock.js";

const median = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/**
 * Time-of-day slot, CME session date and part of the day, on the New York clock (marketClock.js), so a slot is
 * the same market moment in summer and winter (owner Dec 6). Bars from 18:00 ET belong to the next session.
 */
export function slotOf(startMs) {
  return marketSlotOf(startMs);
}

/** Time-of-day table from archived 5m bars: slot -> Map(session -> { volume, segment }) (prior sessions only at read time). */
export function buildTodTable(archived5m = []) {
  const table = new Map();
  for (const b of archived5m) {
    const t = Number(b?.time);
    const v = Number(b?.volume);
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    const { slot, session, segment } = slotOf(t * 1000);
    if (!table.has(slot)) table.set(slot, new Map());
    table.get(slot).set(session, { volume: v, segment });
  }
  return table;
}

/**
 * Normal volume for this bar's time: median of the same slot over the last N valid prior sessions, same part
 * of the day only. Sunday-open bars compare with past Sunday opens; until todMinSundays exist, with the same
 * slot on weekday nights (basis says so). Other bars never compare with a Sunday open.
 */
export function todBaseline(table, startMs, config = ENGINE4_V8_CONFIG) {
  const { slot, session, segment } = slotOf(startMs);
  const none = (basis, sessions = 0) => ({ value: null, sessions, basis, segment });
  if (!table) return none("NO_TABLE");
  const row = table.get(slot);
  if (!row) return none("NO_SLOT_HISTORY");
  const excluded = new Set(config.excludedSessions);
  const prior = [...row.entries()]
    .map(([s, x]) => [s, typeof x === "number" ? { volume: x, segment: null } : x])
    .filter(([s, x]) => s < session && !excluded.has(s) && x.volume > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const pick = (rows, min, basis) => {
    const vals = rows.slice(-config.todSessions).map(([, x]) => x.volume);
    return vals.length >= min ? { value: median(vals), sessions: vals.length, basis, segment } : null;
  };
  const weekday = prior.filter(([, x]) => x.segment !== "SUNDAY_OPEN");
  if (segment === "SUNDAY_OPEN") {
    const sundays = prior.filter(([, x]) => x.segment === "SUNDAY_OPEN");
    return pick(sundays, config.todMinSundays ?? 3, "SUNDAY_SLOT") ?? pick(weekday, config.todMinSessions, "WEEKDAY_SLOT_UNTIL_ENOUGH_SUNDAYS")
      ?? none("TOD_NOT_ENOUGH_SESSIONS", weekday.length);
  }
  return pick(weekday, config.todMinSessions, "SAME_SLOT") ?? none("TOD_NOT_ENOUGH_SESSIONS", weekday.length);
}

/** Fallback when time of day is unavailable: median of the prior bars of the SAME session and segment (never across a break). */
export function sameSegmentBaseline(bars, i, config = ENGINE4_V8_CONFIG) {
  const here = slotOf(bars[i].startMs);
  const vals = [];
  for (let j = i - 1; j >= 0 && vals.length < config.median20Bars; j--) {
    const s = slotOf(bars[j].startMs);
    if (s.session !== here.session || s.segment !== here.segment) break;
    vals.push(Number(bars[j].volume));
  }
  return vals.length >= (config.segMinBars ?? 6) ? median(vals) : null;
}

export function atrAt(bars, i, n) {
  const tr = [];
  for (let j = Math.max(1, i - n + 1); j <= i; j++) {
    const b = bars[j], p = bars[j - 1];
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)));
  }
  return tr.length ? tr.reduce((a, x) => a + x, 0) / tr.length : null;
}

/**
 * Read bar i of completed 5m bars (sorted, adjacent order). zone = {low, high, band} or null.
 * Returns { side, how, relVol20, relVolTod, todSessions, qualifies, rules, evidence }.
 */
/** Volume a bar needs, by part of the day (owner Dec 18: 1.3x after hours, minRelVol in the regular session). */
export function minRelVolFor(startMs, config = ENGINE4_V8_CONFIG) {
  const seg = segmentAt(startMs);
  const after = Array.isArray(config.afterHoursSegments) && config.afterHoursSegments.includes(seg);
  return after && Number.isFinite(config.afterHoursMinRelVol) ? config.afterHoursMinRelVol : config.minRelVol;
}

export function readBar({ bars, i, zone = null, todTable = null, config = ENGINE4_V8_CONFIG }) {
  const b = bars[i];
  const minRV = minRelVolFor(b.startMs, config);
  const prev = i > 0 ? bars[i - 1] : null;
  const prior = bars.slice(Math.max(0, i - config.median20Bars), i).map((x) => x.volume);
  const m20 = prior.length >= config.median20MinBars ? median(prior) : null;
  const tod = todBaseline(todTable, b.startMs, config);
  const vol = Number(b.volume);
  const relVol20 = m20 && Number.isFinite(vol) ? vol / m20 : null;
  const relVolTod = tod.value && Number.isFinite(vol) ? vol / tod.value : null;
  // Primary measure (owner Dec 6, TOD_PRIMARY): normal FOR THIS TIME; else same session + segment; never across a break.
  const seg = relVolTod === null ? sameSegmentBaseline(bars, i, config) : null;
  const relVolSeg = seg && Number.isFinite(vol) ? vol / seg : null;
  const todPrimary = config.volumeRule === "TOD_PRIMARY";
  const relVol = todPrimary ? (relVolTod ?? relVolSeg) : relVol20;
  const volBasis = !todPrimary ? "MEDIAN20" : relVolTod !== null ? tod.basis : relVolSeg !== null ? "SAME_SEGMENT_MEDIAN" : "NO_BASELINE";

  const range = b.high - b.low;
  const atr = i > 0 ? atrAt(bars, i, config.atrBars) : null;
  const ev = { range, atr, clv: null, upWick: null, loWick: null, progress: null };
  let side = null, how = "TOO_SMALL";
  if (atr && range > 0 && range >= config.minRangeAtr * atr) {
    const clv = (2 * b.close - b.high - b.low) / range;
    const upWick = (b.high - Math.max(b.open, b.close)) / range;
    const loWick = (Math.min(b.open, b.close) - b.low) / range;
    Object.assign(ev, { clv: round(clv), upWick: round(upWick), loWick: round(loWick), progress: prev ? round(b.close - prev.close) : null });
    const inside = zone && b.close >= zone.low && b.close <= zone.high;
    if (zone && inside && relVol !== null && relVol >= config.defenseRelVol && upWick >= config.defenseWick && b.high >= zone.high - zone.band) {
      side = "SELLERS"; how = "DEFENSE_UPPER";
    } else if (zone && inside && relVol !== null && relVol >= config.defenseRelVol && loWick >= config.defenseWick && b.low <= zone.low + zone.band) {
      side = "BUYERS"; how = "DEFENSE_LOWER";
    } else {
      const votes = [];
      if (clv >= config.clv) votes.push("BUYERS");
      if (clv <= -config.clv) votes.push("SELLERS");
      if (upWick >= config.wick) votes.push("SELLERS");
      if (loWick >= config.wick) votes.push("BUYERS");
      if (prev && b.close > prev.close) votes.push("BUYERS");
      if (prev && b.close < prev.close) votes.push("SELLERS");
      const nb = votes.filter((x) => x === "BUYERS").length;
      const ns = votes.length - nb;
      if (nb >= 2 && ns === 0) { side = "BUYERS"; how = "TWO_OF_THREE"; }
      else if (ns >= 2 && nb === 0) { side = "SELLERS"; how = "TWO_OF_THREE"; }
      else { how = nb && ns ? "CONFLICT" : "WEAK"; }
    }
  }
  const rules = {
    MEDIAN20_ONLY: relVol20 !== null && relVol20 >= minRV,
    TOD_ONLY: (relVolTod ?? relVol20) !== null && (relVolTod ?? relVol20) >= minRV,
    DUAL_20BAR_AND_TOD_FLOOR: relVol20 !== null && relVol20 >= minRV && (relVolTod === null || relVolTod >= config.todFloor),
    TOD_PRIMARY: (relVolTod ?? relVolSeg) !== null && (relVolTod ?? relVolSeg) >= minRV,
  };
  const volumeOk = rules[config.volumeRule] === true;
  const events = levelEvents({ bar: b, prev, zone, atr, relVol20: relVol, relVolTod: todPrimary ? null : relVolTod, config });
  // CLIMAX: extreme volume after an extended move (owner §4) = possible exhaustion of that move.
  let climax = null;
  if (relVol !== null && relVol >= config.climaxRelVol && atr && i >= config.climaxLookbackBars) {
    const move = b.close - bars[i - config.climaxLookbackBars].close;
    if (Math.abs(move) >= config.climaxMoveAtr * atr) climax = { moveSide: move > 0 ? "BUYERS" : "SELLERS", relVol20: round(relVol), move: round(move) };
  }
  // §10.7 light dip held (research): a below-normal bar whose low reaches the midline band (±midlineBandPct of the
  // zone width, shared with Engines 3 / 18) and closes back on the side it came from = attackers not serious.
  let lightDipHeld = null;
  if (zone && Number.isFinite(zone.midline) && (relVol === null || relVol < minRV)) {
    const mb = (config.midlineBandPct ?? 0.15) * (zone.high - zone.low);
    if (b.low <= zone.midline + mb && b.close > zone.midline && b.close >= (b.high + b.low) / 2) lightDipHeld = "BUYERS";
    else if (b.high >= zone.midline - mb && b.close < zone.midline && b.close <= (b.high + b.low) / 2) lightDipHeld = "SELLERS";
  }
  return {
    lightDipHeld,
    startMs: b.startMs, closeTimeMs: b.closeTimeMs, close: b.close, volume: vol,
    side, how, relVol: round(relVol), volBasis, segment: tod.segment, relVol20: round(relVol20), relVolTod: round(relVolTod), relVolSeg: round(relVolSeg), todSessions: tod.sessions,
    minRelVol: minRV, volumeOk, qualifies: Boolean(side && volumeOk), rules, evidence: ev, events, climax,
  };
}

/**
 * Where the bar met the zone (owner rules §3): pushes into an edge or the midline, pokes that
 * close back, and edge breaks. Defenders = the side holding the level (a push UP into a level
 * is defended by SELLERS; a push DOWN by BUYERS). Pure.
 */
export function levelEvents({ bar, prev = null, zone = null, atr = null, relVol20 = null, relVolTod = null, config = ENGINE4_V8_CONFIG }) {
  if (!zone || !bar) return [];
  const tol = Math.max(0.25, (atr ?? 0) * config.levelTouchAtr);
  const light = (relVol20 === null || relVol20 < config.minRelVol) && (relVolTod === null || relVolTod < config.minRelVol);
  const heavy = relVol20 !== null && relVol20 >= config.defenseRelVol;
  const from = prev ? prev.close : bar.open;
  const out = [];
  const levels = [["UPPER_EDGE", zone.high], ["MIDLINE", zone.midline ?? (zone.low + zone.high) / 2], ["LOWER_EDGE", zone.low]];
  for (const [level, L] of levels) {
    if (!Number.isFinite(L)) continue;
    // Which pushes a level can see: the midline both ways; the upper edge from below (breakout
    // side = up) and from above (price returning to the zone top); the lower edge mirrored.
    // A BREAK is only leaving the zone: up through the upper edge or down through the lower edge.
    // Closing through an edge INTO the zone is entering it (no event).
    const pushes = [];
    if (from < L && bar.high >= L - tol) pushes.push(["UP", "SELLERS", level === "UPPER_EDGE" ? "BREAK" : level === "MIDLINE" ? "THROUGH" : "ENTER"]);
    if (from > L && bar.low <= L + tol) pushes.push(["DOWN", "BUYERS", level === "LOWER_EDGE" ? "BREAK" : level === "MIDLINE" ? "THROUGH" : "ENTER"]);
    for (const [direction, defenders, closedThrough] of pushes) {
      const heldBack = direction === "UP" ? bar.close < L : bar.close > L;
      const poked = direction === "UP" ? bar.high > L : bar.low < L;
      if (heldBack) {
        if (poked && heavy) out.push({ type: "ABSORPTION", level, price: L, direction, defenders });
        else if (light) out.push({ type: "LIGHT_PUSH_FAILED", level, price: L, direction, defenders });
        else out.push({ type: "PUSH_FAILED", level, price: L, direction, defenders });
      } else if (closedThrough === "BREAK") {
        out.push({ type: light ? "WEAK_BREAK" : "BREAK", level, price: L, direction, defenders });
      }
    }
  }
  return out;
}

function round(x, d = 2) { return x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d; }
