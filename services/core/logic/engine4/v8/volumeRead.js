// Engine 4 v8 — Part 2: VOLUME READ for one completed 5m bar. Pure; never throws.
// Side comes from at least two agreeing pieces of evidence (close location, rejection
// wick, close-to-close progress) or a zone-edge defense; candle colour is never used.
// Inferred from OHLCV only (not real order flow).

import { ENGINE4_V8_CONFIG } from "./engine4V8Config.js";

const AZ_MS = 7 * 3600 * 1000;
const median = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/** Arizona HH:MM slot and CME session date (bars from 15:00 AZ belong to the next date). */
export function slotOf(startMs) {
  const az = new Date(startMs - AZ_MS);
  const slot = az.toISOString().slice(11, 16);
  if (az.getUTCHours() >= 15) az.setUTCDate(az.getUTCDate() + 1);
  return { slot, session: az.toISOString().slice(0, 10) };
}

/** Time-of-day table from archived 5m bars: slot -> [{session, volume}] (prior sessions only at read time). */
export function buildTodTable(archived5m = []) {
  const table = new Map();
  for (const b of archived5m) {
    const t = Number(b?.time);
    const v = Number(b?.volume);
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    const { slot, session } = slotOf(t * 1000);
    if (!table.has(slot)) table.set(slot, new Map());
    table.get(slot).set(session, v);
  }
  return table;
}

export function todBaseline(table, startMs, config = ENGINE4_V8_CONFIG) {
  if (!table) return { value: null, sessions: 0 };
  const { slot, session } = slotOf(startMs);
  const row = table.get(slot);
  if (!row) return { value: null, sessions: 0 };
  const excluded = new Set(config.excludedSessions);
  const vals = [...row.entries()]
    .filter(([s, v]) => s < session && !excluded.has(s) && v > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-config.todSessions)
    .map(([, v]) => v);
  return { value: vals.length >= config.todMinSessions ? median(vals) : null, sessions: vals.length };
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
export function readBar({ bars, i, zone = null, todTable = null, config = ENGINE4_V8_CONFIG }) {
  const b = bars[i];
  const prev = i > 0 ? bars[i - 1] : null;
  const prior = bars.slice(Math.max(0, i - config.median20Bars), i).map((x) => x.volume);
  const m20 = prior.length >= config.median20MinBars ? median(prior) : null;
  const tod = todBaseline(todTable, b.startMs, config);
  const vol = Number(b.volume);
  const relVol20 = m20 && Number.isFinite(vol) ? vol / m20 : null;
  const relVolTod = tod.value && Number.isFinite(vol) ? vol / tod.value : null;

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
    if (zone && inside && relVol20 !== null && relVol20 >= config.defenseRelVol && upWick >= config.defenseWick && b.high >= zone.high - zone.band) {
      side = "SELLERS"; how = "DEFENSE_UPPER";
    } else if (zone && inside && relVol20 !== null && relVol20 >= config.defenseRelVol && loWick >= config.defenseWick && b.low <= zone.low + zone.band) {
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
    MEDIAN20_ONLY: relVol20 !== null && relVol20 >= config.minRelVol,
    TOD_ONLY: (relVolTod ?? relVol20) !== null && (relVolTod ?? relVol20) >= config.minRelVol,
    DUAL_20BAR_AND_TOD_FLOOR: relVol20 !== null && relVol20 >= config.minRelVol && (relVolTod === null || relVolTod >= config.todFloor),
  };
  const volumeOk = rules[config.volumeRule] === true;
  const events = levelEvents({ bar: b, prev, zone, atr, relVol20, relVolTod, config });
  // CLIMAX: extreme volume after an extended move (owner §4) = possible exhaustion of that move.
  let climax = null;
  if (relVol20 !== null && relVol20 >= config.climaxRelVol && atr && i >= config.climaxLookbackBars) {
    const move = b.close - bars[i - config.climaxLookbackBars].close;
    if (Math.abs(move) >= config.climaxMoveAtr * atr) climax = { moveSide: move > 0 ? "BUYERS" : "SELLERS", relVol20: round(relVol20), move: round(move) };
  }
  return {
    startMs: b.startMs, closeTimeMs: b.closeTimeMs, close: b.close, volume: vol,
    side, how, relVol20: round(relVol20), relVolTod: round(relVolTod), todSessions: tod.sessions,
    volumeOk, qualifies: Boolean(side && volumeOk), rules, evidence: ev, events, climax,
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
