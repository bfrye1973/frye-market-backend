// Engine 22 — hindsight history builder (MINUTE + MINOR) for the Engine 3 Strategy 1 backtest (#986).
//
// Input: the owner's hand-drawn wave points (services/core/data/engine22/backtest/owner-wave-points-*.json)
// and ES 10m completed bars (server only; never in the repo). Output: one read per completed 10m bar per
// degree, point in time, with the field names of the live Submicro card read (wave, direction, complete,
// nextLevel.price, invalidation.price).
//
// No peeking: a wave point appears in a read only from the close of the 10m bar that CONFIRMS it (a close
// that moved away from the point by >= ratio x the wave it ends, min minPts). Before that the read says the
// previous wave is still in progress. Levels, touches, kill line and countKilled use only points already
// confirmed and bars already closed at the read's bar close.
//
// Deterministic (no AI, no clock, no network). Labelled "hindsight labels": owner-drawn counts are never wrong,
// so a backtest on this file looks better than live. Research only: noExecution, noPermissionCreated.

export const HINDSIGHT_SCHEMA = "engine22.hindsightHistory.v1";
export const HINDSIGHT_SOURCE = "OWNER_LABELS_HINDSIGHT";
export const HINDSIGHT_LABEL = "hindsight labels";
export const BAR_SEC = 600;
export const DEGREES = Object.freeze(["MINOR", "MINUTE"]);
const AZ_OFFSET_MS = -7 * 3600 * 1000; // Arizona: UTC-7, no DST

export const HINDSIGHT_DEFAULTS = Object.freeze({
  confirmRatio: 0.236,
  minPts: Object.freeze({ MINUTE: 10, MINOR: 25 }),
  searchHours: 3,
  // W4 overlap. While a W4 runs, its kill line is ALWAYS the rulebook W1 end (P1.3), so a close into W1 territory
  // kills it exactly as live would have. When the owner's W4 point is later CONFIRMED in W1 territory, the count
  // is revived from that confirmation close: rule W4_OVERLAP_OWNER_ACCEPTED_AFTER_CONFIRM (OWNER_ACCEPTED, owner
  // 12/20 12:52 AZ option C) or OWNER_LABEL_CONFIRMED_AFTER_KILL (RULEBOOK).
  w4OverlapPolicy: "RULEBOOK",
  impulseRatios: Object.freeze([0.618, 1.0, 1.618]),
  retraceRatios: Object.freeze([0.382, 0.5, 0.618, 0.786]),
});

const IMPULSE_WAVES = ["W1", "W2", "W3", "W4", "W5"];
const ZIGZAG_WAVES = ["A", "B", "C"];
const CORRECTIVE = new Set(["W2", "W4", "A", "B", "C"]);
const NEXT_WAVE = { W1: "W2", W2: "W3", W3: "W4", W4: "W5", W5: "NEXT_CORRECTION", A: "B", B: "C", C: "NEXT_IMPULSE" };

export const round025 = (v) => Math.round(v / 0.25) * 0.25;
const flip = (d) => (d === "UP" ? "DOWN" : "UP");
const iso = (ms) => new Date(ms).toISOString();
const azText = (ms) => iso(ms + AZ_OFFSET_MS).slice(0, 16).replace("T", " ");
const azDate = (ms) => iso(ms + AZ_OFFSET_MS).slice(0, 10);

/** "2026-10-23" + "07:00" (Arizona) -> UTC ms. */
export function azToUtcMs(dateAz, timeAz) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(timeAz ?? "").trim());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateAz ?? "")) || !m) return NaN;
  return Date.parse(`${dateAz}T${m[1].padStart(2, "0")}:${m[2]}:00-07:00`);
}

/** Sorted, de-duplicated, finite 10m bars ({ time: seconds, open, high, low, close }). */
export function normalizeBars(bars) {
  const byTime = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    let t = Number(b?.time);
    if (t > 1e11) t = Math.floor(t / 1000);
    const o = Number(b?.open), h = Number(b?.high), l = Number(b?.low), c = Number(b?.close);
    if (![t, o, h, l, c].every(Number.isFinite) || h < l) continue;
    byTime.set(t, { time: t, open: o, high: h, low: l, close: c });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

function fail(code, detail) {
  const e = new Error(`${code}: ${detail}`);
  e.code = code;
  return e;
}

/** Shape checks on the owner file. Throws one error listing every problem. */
export function validateOwnerDoc(doc) {
  const problems = [];
  if (!doc || typeof doc !== "object") throw fail("OWNER_POINTS_INVALID", "not an object");
  const counts = doc.counts && typeof doc.counts === "object" ? doc.counts : {};
  const points = Array.isArray(doc.points) ? doc.points : [];
  if (!points.length) problems.push("no points");
  for (const [id, c] of Object.entries(counts)) {
    if (!DEGREES.includes(c?.degree)) problems.push(`count ${id}: degree`);
    if (!["IMPULSE", "ZIGZAG"].includes(c?.pattern)) problems.push(`count ${id}: pattern`);
    if (!["UP", "DOWN"].includes(c?.direction)) problems.push(`count ${id}: direction`);
  }
  const ids = new Set();
  for (const p of points) {
    const tag = p?.id ?? JSON.stringify(p).slice(0, 60);
    if (!p?.id || ids.has(p.id)) problems.push(`point ${tag}: missing or duplicate id`);
    ids.add(p?.id);
    if (!DEGREES.includes(p?.degree)) problems.push(`point ${tag}: degree`);
    if (!["HIGH", "LOW"].includes(p?.hl)) problems.push(`point ${tag}: hl`);
    if (!Number.isFinite(p?.price)) problems.push(`point ${tag}: price`);
    if (!Number.isFinite(azToUtcMs(p?.dateAz, p?.timeAz))) problems.push(`point ${tag}: dateAz/timeAz`);
    for (const k of ["ends", "starts"]) {
      const r = p?.[k];
      if (r === null || r === undefined) continue;
      const c = counts[r.count];
      if (!c) { problems.push(`point ${tag}: ${k}.count ${r.count} unknown`); continue; }
      if (c.degree !== p.degree) problems.push(`point ${tag}: ${k}.count degree`);
      const waves = c.pattern === "IMPULSE" ? IMPULSE_WAVES : ZIGZAG_WAVES;
      if (!waves.includes(r.wave)) problems.push(`point ${tag}: ${k}.wave ${r.wave}`);
    }
    if (!p?.starts) problems.push(`point ${tag}: starts missing (every point starts the next wave)`);
  }
  for (const d of DEGREES) {
    const list = points.filter((p) => p?.degree === d);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (azToUtcMs(b.dateAz, b.timeAz) <= azToUtcMs(a.dateAz, a.timeAz)) problems.push(`${d}: ${b.id} not after ${a.id}`);
      if (a.hl === b.hl) problems.push(`${d}: ${a.id} and ${b.id} are both ${a.hl} (points must alternate)`);
      if (!b.ends || b.ends.count !== a.starts?.count || b.ends.wave !== a.starts?.wave) problems.push(`${d}: ${b.id} must end the wave ${a.id} starts`);
    }
  }
  if (problems.length) throw fail("OWNER_POINTS_INVALID", problems.join("; "));
  return true;
}

/**
 * Narrow each point to the exact 10m bar whose high (HIGH) / low (LOW) equals its price, within +-searchHours of
 * the owner time; nearest wins, earlier on a tie. anchorOnly points (before the window) are not narrowed.
 * Throws one error listing every point with no matching bar.
 */
export function narrowPoints({ points, bars, searchHours = HINDSIGHT_DEFAULTS.searchHours, windowFromMs }) {
  const misses = [];
  const out = points.map((p) => {
    const ownerMs = azToUtcMs(p.dateAz, p.timeAz);
    if (p.anchorOnly === true) {
      if (!(ownerMs < windowFromMs)) misses.push(`${p.id}: anchorOnly is allowed only before the window`);
      return { ...p, ownerMs, barIndex: null, barMs: null };
    }
    let best = null;
    for (let i = 0; i < bars.length; i++) {
      const ms = bars[i].time * 1000;
      const dist = Math.abs(ms - ownerMs);
      if (dist > searchHours * 3600 * 1000) continue;
      const v = p.hl === "HIGH" ? bars[i].high : bars[i].low;
      if (v !== p.price) continue;
      if (!best || dist < best.dist) best = { i, dist };
    }
    if (!best) {
      misses.push(`${p.id} ${p.degree} ${p.label} ${p.hl} ${p.price} @ ${p.dateAz} ${p.timeAz} AZ`);
      return null;
    }
    return { ...p, ownerMs, barIndex: best.i, barMs: bars[best.i].time * 1000 };
  });
  if (misses.length) throw fail("OWNER_POINT_NOT_ON_A_10M_BAR", misses.join("; "));
  return out;
}

/**
 * Confirmation bar of each point of one degree (points in order, narrowed). Rule: the first closed 10m bar
 * after the point bar whose CLOSE is away from the point by >= max(minPts, ratio x length of the wave the point
 * ends). A point is never visible before the point before it; a point still unconfirmed when the next point
 * confirms is confirmed with it (confirmedVia NEXT_POINT). anchorOnly points count as confirmed before the bars.
 */
export function confirmPoints({ points, bars, ratio, minPts }) {
  const n = points.length;
  const res = points.map((p, k) => {
    if (p.barIndex === null) return { ...p, threshold: null, confirmIndex: -1, confirmedVia: "BEFORE_HISTORY_ANCHOR" };
    const prev = k > 0 ? points[k - 1] : null;
    const len = prev ? Math.abs(p.price - prev.price) : null;
    const threshold = Math.round(Math.max(minPts, len === null ? 0 : ratio * len) * 1e6) / 1e6; // float noise off; 0.25 ticks unaffected
    let confirmIndex = Infinity;
    for (let j = p.barIndex + 1; j < bars.length; j++) {
      const c = bars[j].close;
      if (p.hl === "HIGH" ? c <= p.price - threshold : c >= p.price + threshold) { confirmIndex = j; break; }
    }
    return { ...p, priorWaveLength: len, threshold, confirmIndex, confirmedVia: "CLOSE_AWAY" };
  });
  for (let k = n - 2; k >= 0; k--) {
    if (res[k].confirmIndex > res[k + 1].confirmIndex) { res[k].confirmIndex = res[k + 1].confirmIndex; res[k].confirmedVia = "NEXT_POINT"; }
  }
  for (let k = 1; k < n; k++) {
    if (res[k].confirmIndex < res[k - 1].confirmIndex) { res[k].confirmIndex = res[k - 1].confirmIndex; res[k].confirmedVia = "AFTER_PREVIOUS_POINT"; }
  }
  return res.map((p) => ({
    ...p,
    confirmedAtMs: p.confirmIndex === -1 ? null : Number.isFinite(p.confirmIndex) ? (bars[p.confirmIndex].time + BAR_SEC) * 1000 : null,
  }));
}

/** Owner-label checks (descriptive; never change a count). */
export function checkOwnerRules({ points, counts, bars }) {
  const flags = [];
  const byCount = new Map();
  for (const p of points) {
    if (p.starts) { const m = byCount.get(p.starts.count) ?? {}; m[`start:${p.starts.wave}`] = p; byCount.set(p.starts.count, m); }
    if (p.ends) { const m = byCount.get(p.ends.count) ?? {}; m[`end:${p.ends.wave}`] = p; byCount.set(p.ends.count, m); }
  }
  for (const [id, m] of byCount) {
    const c = counts[id];
    const up = c.direction === "UP";
    const beyond = (a, b) => (up ? a > b : a < b); // a further in the count direction than b
    const len = (w) => (m[`start:${w}`] && m[`end:${w}`] ? Math.abs(m[`end:${w}`].price - m[`start:${w}`].price) : null);
    if (c.pattern === "IMPULSE") {
      const o = m["start:W1"], w1 = m["end:W1"], w2 = m["end:W2"], w4 = m["end:W4"];
      if (o && w2 && !beyond(w2.price, o.price)) flags.push({ count: id, rule: "P1.1_W2_BEYOND_W1_START", point: w2.id });
      const l1 = len("W1"), l3 = len("W3"), l5 = len("W5");
      if (l1 !== null && l3 !== null && l5 !== null && l3 < l1 && l3 < l5) flags.push({ count: id, rule: "P1.2_W3_SHORTEST", point: m["end:W3"].id });
      if (w1 && w4 && !beyond(w4.price, w1.price)) flags.push({ count: id, rule: "P1.3_W4_IN_W1_TERRITORY", point: w4.id, w1End: w1.price, w4End: w4.price, overlap: Math.abs(w4.price - w1.price) });
    } else {
      const a0 = m["start:A"], b = m["end:B"], a = m["end:A"], cc = m["end:C"];
      if (a0 && b && !beyond(b.price, a0.price)) flags.push({ count: id, rule: "P1.4_B_BEYOND_A_START", point: b.id });
      if (a && cc && !beyond(cc.price, a.price)) flags.push({ count: id, rule: "C_TRUNCATED_NOT_BEYOND_A", point: cc.id });
    }
  }
  // A labelled extreme that is not the extreme of its own wave, or that is passed before the next point.
  const warnings = [];
  for (const d of DEGREES) {
    const list = points.filter((p) => p.degree === d);
    for (let k = 0; k < list.length; k++) {
      const p = list[k];
      if (p.barIndex === null) continue;
      const better = (b) => (p.hl === "HIGH" ? b.high > p.price : b.low < p.price);
      const prev = list[k - 1], next = list[k + 1];
      const from = prev && prev.barIndex !== null ? prev.barIndex + 1 : null;
      if (from !== null) for (let j = from; j < p.barIndex; j++) if (better(bars[j])) { warnings.push({ point: p.id, warning: "NOT_THE_EXTREME_OF_ITS_WAVE", barUtc: iso(bars[j].time * 1000), price: p.hl === "HIGH" ? bars[j].high : bars[j].low }); break; }
      const to = next ? next.barIndex : bars.length - 1;
      for (let j = p.barIndex + 1; j <= to; j++) if (better(bars[j])) { warnings.push({ point: p.id, warning: "PASSED_BEFORE_THE_NEXT_POINT", barUtc: iso(bars[j].time * 1000), price: p.hl === "HIGH" ? bars[j].high : bars[j].low }); break; }
    }
  }
  return { flags, warnings };
}

// The wave started at list[k]: the count context from points list[0..k] only (no lookahead).
function waveContext({ list, k, counts, cfg }) {
  const p = list[k];
  const { count, wave } = p.starts;
  const c = counts[count];
  const known = list.slice(0, k + 1);
  const startOf = (w) => known.find((q) => q.starts?.count === count && q.starts.wave === w) ?? null;
  const endOf = (w) => known.find((q) => q.ends?.count === count && q.ends.wave === w) ?? null;
  const direction = p.hl === "HIGH" ? "DOWN" : "UP";
  const sgn = direction === "UP" ? 1 : -1;
  const retrace = (from, to, kind, basis) => cfg.retraceRatios.map((r) => ({ ratio: r, price: round025(to + (from - to) * r), kind, basis }));
  const extend = (base, length, basis) => cfg.impulseRatios.map((r) => ({ ratio: r, price: round025(base + sgn * length * r), kind: "EXTENSION", basis }));
  let levels = [];
  let inv = null;
  const own = (rule, label) => ({ price: p.price, rule, label });
  if (wave === "W1" || wave === "A") {
    const prev = k > 0 ? list[k - 1] : null;
    if (prev) levels = retrace(prev.price, p.price, "RETRACEMENT", `retrace of the previous ${p.degree} wave ${prev.price} -> ${p.price}`);
    inv = own(`${wave}_START`, `${wave} start ${p.price.toFixed(2)}`);
  } else if (wave === "W2") {
    const s = startOf("W1"), e = endOf("W1");
    levels = retrace(s.price, e.price, "RETRACEMENT", `W2 retrace of W1 ${s.price} -> ${e.price}`);
    inv = { price: s.price, rule: "P1.1_W2_BEYOND_W1_START", label: `W1 start ${s.price.toFixed(2)}` };
  } else if (wave === "W3" || wave === "W5") {
    const s = startOf("W1"), e = endOf("W1");
    const l1 = Math.abs(e.price - s.price);
    levels = extend(p.price, l1, `${wave} = ${wave === "W3" ? "W2" : "W4"} end ${p.price} + W1 length ${l1} x ratio`);
    inv = own(`${wave}_START`, `${wave} start (${wave === "W3" ? "W2" : "W4"} end) ${p.price.toFixed(2)}`);
  } else if (wave === "W4") {
    const s3 = startOf("W3"), e3 = endOf("W3"), e1 = endOf("W1");
    levels = retrace(s3.price, e3.price, "RETRACEMENT", `W4 retrace of W3 ${s3.price} -> ${e3.price}`);
    // While the W4 runs its end point is not known (not confirmed), so the line is always the rulebook W1 end
    // (owner 12/20 12:52 AZ, option C). An owner-accepted overlap is applied only once the W4 point is confirmed
    // (see countRevived in the main loop).
    inv = { price: e1.price, rule: "P1.3_W4_INTO_W1_TERRITORY", label: `W1 end ${e1.price.toFixed(2)}`, w3Start: s3.price };
  } else if (wave === "B") {
    const s = startOf("A"), e = endOf("A");
    levels = retrace(s.price, e.price, "RETRACEMENT", `B retrace of A ${s.price} -> ${e.price}`);
    inv = { price: s.price, rule: "P1.4_B_BEYOND_A_START", label: `A start ${s.price.toFixed(2)}` };
  } else if (wave === "C") {
    const s = startOf("A"), e = endOf("A");
    const la = Math.abs(e.price - s.price);
    levels = extend(p.price, la, `C = B end ${p.price} + A length ${la} x ratio`);
    inv = own("C_START", `C start (B end) ${p.price.toFixed(2)}`);
  }
  // Kill side: a wave's own start is killed by a close back past it (against the wave); W2 / W4 / B are killed
  // by a close past their limit in the wave's own direction.
  const killWithWave = wave === "W2" || wave === "W4" || wave === "B";
  const killDir = killWithWave ? direction : flip(direction);
  inv.when = killDir === "UP" ? "CLOSE_ABOVE" : "CLOSE_BELOW";
  inv.timeframe = "10m";
  // Never publish a level at or past the kill line (P3: nothing past the hard limit).
  const pastKill = (x) => (inv.when === "CLOSE_ABOVE" ? x >= inv.price : x <= inv.price);
  levels = levels.filter((l) => (killWithWave ? !pastKill(l.price) : true));
  return { count, countDef: c, wave, direction, levels, inv };
}

function emptyRead(degree, bar, reason) {
  return {
    schema: HINDSIGHT_SCHEMA, source: HINDSIGHT_SOURCE, label: HINDSIGHT_LABEL, degree,
    barUtc: iso(bar.time * 1000), barCloseUtc: iso((bar.time + BAR_SEC) * 1000), barAz: azText(bar.time * 1000),
    read: false, reasonIfNot: reason, wave: "NO_COUNT", activeWave: null, direction: null, complete: false,
    lastPoint: null, levels: [], nextLevel: null, invalidation: null, countKilled: false, killedAtUtc: null, countRevivedAtUtc: null, countRevived: null,
    confirmedAtUtc: null, noExecution: true, noPermissionCreated: true,
  };
}

/**
 * Build the history. Pure: same input -> same output.
 * @param ownerDoc   owner points file (schema engine22.ownerBacktestWavePoints.v1)
 * @param bars       completed 10m bars, all on the owner's price frame
 * @param options    { confirmRatio, minPts, searchHours, w4OverlapPolicy, windowFromAz, windowToAz }
 * @returns { meta, lines }
 */
export function buildHindsightHistoryV1({ ownerDoc, bars, options = {} } = {}) {
  validateOwnerDoc(ownerDoc);
  const cfg = {
    ...HINDSIGHT_DEFAULTS,
    confirmRatio: ownerDoc.confirmation?.ratio ?? HINDSIGHT_DEFAULTS.confirmRatio,
    minPts: { ...HINDSIGHT_DEFAULTS.minPts, ...(ownerDoc.confirmation?.minPts ?? {}) },
    searchHours: ownerDoc.narrowing?.searchHours ?? HINDSIGHT_DEFAULTS.searchHours,
    w4OverlapPolicy: ownerDoc.w4Overlap?.policy ?? HINDSIGHT_DEFAULTS.w4OverlapPolicy,
    ...options,
  };
  if (!["RULEBOOK", "OWNER_ACCEPTED"].includes(cfg.w4OverlapPolicy)) throw fail("BAD_OPTION", `w4OverlapPolicy ${cfg.w4OverlapPolicy}`);
  const windowFromAz = cfg.windowFromAz ?? ownerDoc.window?.fromAz;
  const windowToAz = cfg.windowToAz ?? ownerDoc.window?.toAz;
  const windowFromMs = azToUtcMs(windowFromAz, "00:00");
  if (!Number.isFinite(windowFromMs) || !/^\d{4}-\d{2}-\d{2}$/.test(String(windowToAz))) throw fail("BAD_WINDOW", `${windowFromAz} -> ${windowToAz}`);
  const B = normalizeBars(bars);
  if (!B.length) throw fail("NO_BARS", "no 10m bars");
  for (let i = 1; i < B.length; i++) if ((B[i].time - B[0].time) % BAR_SEC !== 0) throw fail("NOT_10M_BARS", iso(B[i].time * 1000));

  const narrowed = narrowPoints({ points: ownerDoc.points, bars: B, searchHours: cfg.searchHours, windowFromMs });
  const { flags, warnings } = checkOwnerRules({ points: narrowed, counts: ownerDoc.counts, bars: B });

  const lines = [];
  const pointsMeta = [];
  for (const degree of DEGREES) {
    const list = confirmPoints({ points: narrowed.filter((p) => p.degree === degree), bars: B, ratio: cfg.confirmRatio, minPts: cfg.minPts[degree] });
    for (const p of list) pointsMeta.push({
      id: p.id, degree, label: p.label, hl: p.hl, price: p.price, ownerTimeAz: `${p.dateAz} ${p.timeAz}`,
      barUtc: p.barMs !== null ? iso(p.barMs) : null, barAz: p.barMs !== null ? azText(p.barMs) : null,
      threshold: p.threshold, confirmedAtUtc: p.confirmedAtMs !== null ? iso(p.confirmedAtMs) : p.confirmIndex === -1 ? "BEFORE_HISTORY" : null,
      confirmedVia: p.confirmedVia, anchorOnly: p.anchorOnly === true,
    });
    const revived = new Map(); // count id -> last revive record (point in time)
    let k = -1; // index of the last confirmed point
    let st = null; // state of the wave in progress
    const startState = (kk) => {
      const p = list[kk];
      const ctx = waveContext({ list, k: kk, counts: ownerDoc.counts, cfg });
      const from = p.barIndex !== null ? p.barIndex + 1 : B.findIndex((b) => b.time * 1000 > p.ownerMs);
      return { ...ctx, p, from: from < 0 ? B.length : from, scanned: (from < 0 ? B.length : from) - 1,
        touched: ctx.levels.map(() => null), killedAtMs: null, extreme: null };
    };
    const advance = (s, i) => {
      for (let j = s.scanned + 1; j <= i; j++) {
        const b = B[j];
        const closeMs = (b.time + BAR_SEC) * 1000;
        s.levels.forEach((l, li) => {
          if (s.touched[li] === null && (s.direction === "UP" ? b.high >= l.price : b.low <= l.price)) s.touched[li] = closeMs;
        });
        const ex = s.direction === "UP" ? b.high : b.low;
        if (!s.extreme || (s.direction === "UP" ? ex > s.extreme.price : ex < s.extreme.price)) s.extreme = { price: ex, barUtc: iso(b.time * 1000) };
        if (s.killedAtMs === null && (s.inv.when === "CLOSE_ABOVE" ? b.close > s.inv.price : b.close < s.inv.price)) s.killedAtMs = closeMs;
      }
      s.scanned = Math.max(s.scanned, i);
    };
    for (let i = 0; i < B.length; i++) {
      let moved = false;
      const k0 = k;
      while (k + 1 < list.length && list[k + 1].confirmIndex <= i) { k++; moved = true; }
      if (moved) {
        // Revive (owner 12/20 12:52 AZ, option C): a wave killed on a 10m close whose owner end point is now
        // CONFIRMED. Uses only points confirmed at this bar.
        if (st && st.killedAtMs !== null) {
          const q = list.slice(k0 + 1, k + 1).find((x) => x.ends?.count === st.count && x.ends.wave === st.wave);
          if (q) {
            const overlap = st.wave === "W4" && st.inv.rule === "P1.3_W4_INTO_W1_TERRITORY"
              && (st.direction === "UP" ? q.price > st.inv.price : q.price < st.inv.price);
            const accepted = overlap && cfg.w4OverlapPolicy === "OWNER_ACCEPTED";
            revived.set(st.count, {
              atUtc: iso(q.confirmedAtMs),
              rule: accepted ? "W4_OVERLAP_OWNER_ACCEPTED_AFTER_CONFIRM" : "OWNER_LABEL_CONFIRMED_AFTER_KILL",
              killedWave: st.wave, killedAtUtc: iso(st.killedAtMs), killLine: st.inv.price,
              ownerPoint: { id: q.id, label: q.label, price: q.price },
              ...(accepted ? { ownerAcceptedKillLine: st.inv.w3Start, note: `W4 ${q.price.toFixed(2)} in W1 territory (W1 end ${st.inv.price.toFixed(2)}), owner-accepted once confirmed; accepted line = W3 start ${st.inv.w3Start.toFixed(2)}` } : {}),
            });
          }
        }
        st = startState(k);
      }
      const bar = B[i];
      const inWindow = azDate(bar.time * 1000) >= windowFromAz && azDate(bar.time * 1000) <= windowToAz;
      if (st) advance(st, i);
      if (!inWindow) continue;
      if (!st) { lines.push(emptyRead(degree, bar, "NO_OWNER_COUNT_YET")); continue; }
      const p = st.p;
      const levels = st.levels.map((l, li) => ({ ratio: l.ratio, price: l.price, kind: l.kind, touched: st.touched[li] !== null,
        touchedAtUtc: st.touched[li] !== null ? iso(st.touched[li]) : null, next: false }));
      const nx = levels.find((l) => !l.touched) ?? null;
      if (nx) nx.next = true;
      const nextWave = NEXT_WAVE[st.wave];
      lines.push({
        schema: HINDSIGHT_SCHEMA, source: HINDSIGHT_SOURCE, label: HINDSIGHT_LABEL, degree,
        barUtc: iso(bar.time * 1000), barCloseUtc: iso((bar.time + BAR_SEC) * 1000), barAz: azText(bar.time * 1000),
        read: true, reasonIfNot: null,
        wave: st.wave, activeWave: st.wave, direction: st.direction, status: "DEVELOPING", corrective: CORRECTIVE.has(st.wave), complete: false,
        count: { id: st.count, pattern: st.countDef.pattern, direction: st.countDef.direction },
        lastPoint: { id: p.id, label: p.label, wave: p.ends?.wave ?? "ORIGIN", hl: p.hl, price: p.price,
          timeAz: p.barMs !== null ? azText(p.barMs) : `${p.dateAz} ${p.timeAz}`, barUtc: p.barMs !== null ? iso(p.barMs) : null },
        confirmedAtUtc: p.confirmedAtMs !== null ? iso(p.confirmedAtMs) : "BEFORE_HISTORY",
        extremeSoFar: st.extreme,
        levels, nextLevel: nx ? { ratio: nx.ratio, price: nx.price } : null,
        invalidation: { price: st.inv.price, when: st.inv.when, timeframe: "10m", rule: st.inv.rule, label: st.inv.label },
        countKilled: st.killedAtMs !== null, killedAtUtc: st.killedAtMs !== null ? iso(st.killedAtMs) : null,
        countRevivedAtUtc: revived.get(st.count)?.atUtc ?? null, countRevived: revived.get(st.count) ?? null,
        expectedNext: { wave: nextWave, direction: flip(st.direction) },
        noExecution: true, noPermissionCreated: true,
      });
    }
  }
  const meta = {
    schema: `${HINDSIGHT_SCHEMA}.meta`, source: HINDSIGHT_SOURCE, label: HINDSIGHT_LABEL,
    window: { fromAz: windowFromAz, toAz: windowToAz },
    confirmation: { ratio: cfg.confirmRatio, minPts: cfg.minPts, status: ownerDoc.confirmation?.status ?? null },
    w4OverlapPolicy: cfg.w4OverlapPolicy,
    bars: { count: B.length, firstUtc: iso(B[0].time * 1000), lastUtc: iso(B[B.length - 1].time * 1000) },
    lines: lines.length, points: pointsMeta, ownerRuleFlags: flags, ownerLabelWarnings: warnings,
    noExecution: true, noPermissionCreated: true,
  };
  return { meta, lines };
}

export function toJsonl(lines) {
  return lines.map((l) => JSON.stringify(l)).join("\n") + (lines.length ? "\n" : "");
}
