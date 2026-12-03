// Engine 22 Wave Analyst "eyes" (issue #520): what the owner sees on the chart, as numbers.
// - oneHourBars: closed 1h bars built from the closed 10m bars (OHLC; open carried when the first 10m bar has one).
// - priceActionSection: confirmed wick swings with HH/LH/HL/LL labels, per-bar wick rejection and close location,
//   position inside the Engine 26 zone, distance to the nearest Engine 22 Fib level and to the owner key lines.
// - engine18LevelsSection: Engine 18 level states (read-only) from the engine18.levelRecord.v1 record known at asOf.
// Pure functions over closed bars and already-built sections. RESEARCH ONLY: no writes, no permission. Never throws.

const num = x => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const arr = x => (Array.isArray(x) ? x : []);
const iso = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const AZ_OFFSET_MS = 7 * 3600 * 1000; // Arizona = UTC-7, no DST
const azOf = ms => (Number.isFinite(ms) ? new Date(ms - AZ_OFFSET_MS).toISOString().slice(0, 16).replace("T", " ") : null);
const r2 = x => Math.round(x * 100) / 100;
const r3 = x => Math.round(x * 1000) / 1000;

export const TEN_MIN_MS = 600000;
export const ONE_HOUR_MS = 3600000;
export const DEFAULT_BARS_1H = 16;
export const SWING_SIDE_BARS_10M = 2; // same rule as the A15 B high: 2 closed 10m bars each side
export const SWING_SIDE_BARS_1H = 1;
export const MAX_SWINGS = 8;
export const ENGINE18_MAX_RECORD_AGE_MS = 10 * 60 * 1000;

// Closed 1h bars (UTC hour = AZ hour) from closed 10m bars `{t,o,h,l,c}` sorted by t. A bucket is
// published only once its hour has ended at asOf (point in time). Fewer than six 10m bars → incomplete.
export function oneHourBars(closed10m, asOfMs) {
  const buckets = new Map();
  for (const b of arr(closed10m)) {
    if (!Number.isFinite(b?.t) || b.h === null || b.l === null || b.c === null) continue;
    const k = Math.floor(b.t / ONE_HOUR_MS) * ONE_HOUR_MS;
    const cur = buckets.get(k);
    if (!cur) buckets.set(k, { t: k, o: b.t === k && b.o !== null && b.o !== undefined ? b.o : null, h: b.h, l: b.l, c: b.c, n: 1 });
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.n += 1; }
  }
  return [...buckets.values()]
    .filter(b => !Number.isFinite(asOfMs) || b.t + ONE_HOUR_MS <= asOfMs)
    .sort((a, b) => a.t - b.t);
}

export const fmtOneHour = b => ({ time: iso(b.t), timeAz: azOf(b.t), ...(b.o !== null ? { o: b.o } : {}), h: b.h, l: b.l, c: b.c,
  from10mBars: b.n, ...(b.n < 6 ? { incomplete: true } : {}) });

// Wick rejection and close location of one bar. Ratios need the open; without it they are null (never guessed).
export function barShape(b) {
  const o = num(b?.o), h = num(b?.h), l = num(b?.l), c = num(b?.c);
  if (h === null || l === null || c === null) return null;
  const range = h - l;
  const out = { o, h, l, c, range: r2(range) };
  if (range <= 0) return { ...out, upperWickRatio: null, lowerWickRatio: null, closeLocation: null, flatBar: true };
  out.closeLocation = r3((c - l) / range);
  if (o === null) return { ...out, upperWickRatio: null, lowerWickRatio: null, openMissing: true };
  out.upperWickRatio = r3((h - Math.max(o, c)) / range);
  out.lowerWickRatio = r3((Math.min(o, c) - l) / range);
  return out;
}

// Confirmed wick swings. High at i: h[i] > every high in the k bars before and >= every high in the k bars after
// (first of equal highs wins); lows mirror it. Confirmed at the close of bar i+k (all bars are closed: no lookahead).
// Labels compare each swing with the previous swing of the same type: HH / LH / EH and HL / LL / EL.
export function findSwings(bars, k, barMs) {
  const out = [];
  const list = arr(bars);
  for (let i = k; i + k < list.length; i++) {
    const b = list[i];
    let hi = true, lo = true;
    for (let j = i - k; j < i; j++) { if (!(b.h > list[j].h)) hi = false; if (!(b.l < list[j].l)) lo = false; }
    for (let j = i + 1; j <= i + k; j++) { if (!(b.h >= list[j].h)) hi = false; if (!(b.l <= list[j].l)) lo = false; }
    const confirmedMs = list[i + k].t + barMs;
    if (hi) out.push({ type: "HIGH", price: b.h, t: b.t, confirmedMs });
    if (lo) out.push({ type: "LOW", price: b.l, t: b.t, confirmedMs });
  }
  let prevH = null, prevL = null;
  for (const s of out) {
    const prev = s.type === "HIGH" ? prevH : prevL;
    s.label = prev === null ? "FIRST"
      : s.type === "HIGH" ? (s.price > prev ? "HH" : s.price < prev ? "LH" : "EH")
        : (s.price > prev ? "HL" : s.price < prev ? "LL" : "EL");
    if (prev !== null) s.change = r2(s.price - prev);
    if (s.type === "HIGH") prevH = s.price; else prevL = s.price;
  }
  return out;
}

const RUN_TEXT = { HH: "higher highs", LH: "lower highs", EH: "equal highs", HL: "higher lows", LL: "lower lows", EL: "equal lows" };
// The trailing run of one label among the last swings of one type, e.g. lows 7393 → 7396 → 7403 = "higher lows".
function trailingRun(list) {
  if (!list.length) return null;
  const last = list.at(-1);
  if (last.label === "FIRST") return { label: null, count: 0, prices: [last.price], text: null };
  let n = 1;
  for (let i = list.length - 2; i >= 0 && list[i].label === last.label; i--) n++;
  const prices = list.slice(-(n + 1)).map(s => s.price); // the run plus the swing it started from
  return { label: last.label, count: n, prices, text: `${RUN_TEXT[last.label]} ${prices.map(p => p.toFixed(2)).join(" → ")}` };
}

function swingBlock(bars, k, barMs, name) {
  const all = findSwings(bars, k, barMs);
  const highs = all.filter(s => s.type === "HIGH"), lows = all.filter(s => s.type === "LOW");
  const fmt = s => ({ type: s.type, label: s.label, price: s.price, time: iso(s.t), timeAz: azOf(s.t), confirmedAt: iso(s.confirmedMs),
    ...(s.change !== undefined ? { change: s.change } : {}) });
  const keep = new Set([...highs.slice(-MAX_SWINGS), ...lows.slice(-MAX_SWINGS)]);
  const runH = trailingRun(highs.slice(-MAX_SWINGS)), runL = trailingRun(lows.slice(-MAX_SWINGS));
  return {
    timeframe: name, pivotRule: `WICK_FRACTAL_${k}_EACH_SIDE${name === "1h" ? "_FULL_HOURS_ONLY" : ""}`, confirmedAtRule: "close of the k-th closed bar after the swing bar",
    swings: all.filter(s => keep.has(s)).map(fmt),
    highsRun: runH, lowsRun: runL,
    sequence: [runH?.text, runL?.text].filter(Boolean).join("; ") || null,
  };
}

// Every Engine 22 Fib level that is live on the cards (W3 history and NOT_CHOSEN scenario maps excluded).
export function collectFibLevels(fib) {
  const out = [];
  const push = (degree, map, levels) => {
    for (const l of arr(levels)) {
      const price = num(l?.price);
      if (price !== null) out.push({ degree, map, key: l.key ?? null, ratio: num(l.ratio), price, status: l.status ?? null });
    }
  };
  for (const degree of ["micro", "submicro", "intermediate"]) {
    const d = fib?.[degree];
    if (!d || d.status === "UNAVAILABLE") continue;
    push(degree, "levels", d.levels);
    push(degree, "retracementLevels", d.retracementLevels);
    const s1 = d.scenarios?.w4AbcBuilding, s2 = d.scenarios?.w4CompleteW5Up;
    if (s1 && s1.status !== "NOT_CHOSEN") {
      if (s1.bHigh?.locked !== true) push(degree, "scenarios.w4AbcBuilding.bUpLevels", s1.bUpLevels);
      push(degree, "scenarios.w4AbcBuilding.cTargets", s1.cTargets?.levels);
    }
    if (s2 && s2.status !== "NOT_CHOSEN") push(degree, "scenarios.w4CompleteW5Up.w5Levels", s2.w5Levels);
  }
  return out;
}

const RULE_PRICE_RE = /10m close (above|below) ([0-9]+(?:\.[0-9]+)?)/i;
// Owner key lines from the cards: W3 high, W4 A low, B high, hard floor, early warning, invalidation (kill rules).
export function collectKeyLines(fib) {
  const out = [], seen = new Set();
  const add = (degree, kind, price, label, extra = {}) => {
    const p = num(price);
    if (p === null) return;
    const k = `${degree}|${kind}|${p}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ degree, kind, price: p, label: label ?? null, ...extra });
  };
  for (const degree of ["micro", "submicro", "intermediate"]) {
    const d = fib?.[degree];
    if (!d || d.status === "UNAVAILABLE") continue;
    add(degree, "W3_HIGH", d.w3High?.price, "Owner W3 high");
    add(degree, "W4_A_LOW", d.w4FirstLow?.price, "Owner W4 first low (wave A)");
    if (d.w4BHigh) add(degree, "B_HIGH", d.w4BHigh.price, "Owner W4 B high", { ...(d.w4BHigh.priceToConfirm ? { priceToConfirm: true, ownerSaidPrice: num(d.w4BHigh.ownerSaidPrice) } : {}) });
    add(degree, "HARD_FLOOR", d.hardFloor?.price, d.hardFloor?.label ?? "Hard floor");
    add(degree, "EARLY_WARNING", d.earlyWarning, d.earlyWarningLabel ?? "Owner early warning");
    for (const r of arr(d.scenarios?.decider?.rules)) {
      const p = num(r?.price);
      if (p !== null && p !== num(d.hardFloor?.price)) add(degree, "INVALIDATION", p, r.rule ?? null);
    }
    for (const r of arr(d.armedRules)) {
      const m = RULE_PRICE_RE.exec(String(r?.rule || ""));
      if (m && Number(m[2]) !== num(d.hardFloor?.price)) add(degree, "INVALIDATION", Number(m[2]), `${r.rule}: ${r.alternateLabel ?? r.alternateType ?? ""}`.trim());
    }
  }
  return out;
}

function zonePosition(zone, price) {
  if (!zone || zone.status !== "OK") return { status: "UNAVAILABLE", reason: zone?.reason ?? "ENGINE26_ZONE_UNAVAILABLE" };
  const low = num(zone.low), high = num(zone.high), mid = num(zone.midline);
  if (low === null || high === null || high <= low || price === null) return { status: "UNAVAILABLE", reason: "ZONE_OR_PRICE_MISSING" };
  const relation = price > high ? "ABOVE" : price < low ? "BELOW" : "INSIDE";
  return {
    status: "OK", low, high, midline: mid, active: zone.active === true, relation,
    position: relation === "INSIDE" ? r3((price - low) / (high - low)) : null,
    ...(relation !== "INSIDE" ? { outsideBy: r2(relation === "ABOVE" ? price - high : low - price) } : {}),
    ...(mid !== null ? { vsMidline: price > mid ? "ABOVE" : price < mid ? "BELOW" : "AT", distanceToMidline: r2(price - mid) } : {}),
    scale: "0 = zone bottom, 1 = zone top; null when outside",
  };
}

function nearestFib(levels, price) {
  if (price === null || !levels.length) return { status: "UNAVAILABLE", reason: price === null ? "NO_PRICE" : "NO_FIB_LEVELS" };
  const withD = levels.map(l => ({ ...l, distance: r2(l.price - price) }));
  const byAbs = (a, b) => Math.abs(a.distance) - Math.abs(b.distance) || a.price - b.price;
  const above = withD.filter(l => l.distance > 0).sort(byAbs)[0] ?? null;
  const below = withD.filter(l => l.distance < 0).sort(byAbs)[0] ?? null;
  const at = withD.filter(l => l.distance === 0);
  return { status: "OK", nearest: [...withD].sort(byAbs)[0], nearestAbove: above, nearestBelow: below, ...(at.length ? { atPrice: at } : {}),
    distanceSign: "level − price (positive = level above price)" };
}

// 1h swings use full hours only (six 10m bars): a partial bucket (oldest hour cut by the bar window, or a gap)
// has a false high/low and would create swings that do not exist with the full history (#522 review).
export const fullHours = hours => arr(hours).filter(h => !(Number(h?.n) < 6));

/**
 * @param {object} p
 * @param {Array<{t,o,h,l,c}>} p.closed10m all closed 10m bars (sorted)
 * @param {Array} p.oneHour closed 1h buckets from oneHourBars()
 * @param {number} p.n10 / p.n1h how many recent bars get a shape row (same windows as bars.tenMinute / bars.oneHour)
 */
export function priceActionSection({ closed10m, oneHour, engine26Zone, fib, n10 = 24, n1h = DEFAULT_BARS_1H } = {}) {
  try {
    const ten = arr(closed10m);
    if (!ten.length) return { status: "UNAVAILABLE", reason: "NO_CLOSED_10M_BARS_IN_SNAPSHOT" };
    const last = ten.at(-1);
    const price = last.c;
    const shapeRow = (b, ms) => ({ time: iso(b.t), timeAz: azOf(b.t), ...barShape(b), ...(ms === ONE_HOUR_MS && b.n < 6 ? { incomplete: true } : {}) });
    const levels = collectFibLevels(fib);
    const keyLines = collectKeyLines(fib).map(k => ({ ...k, distance: r2(k.price - price) }));
    return {
      status: "OK",
      reference: { price, basis: "LAST_CLOSED_10M_CLOSE", barTime: iso(last.t), barTimeAz: azOf(last.t) },
      swings: { tenMinute: swingBlock(ten, SWING_SIDE_BARS_10M, TEN_MIN_MS, "10m"), oneHour: swingBlock(fullHours(oneHour), SWING_SIDE_BARS_1H, ONE_HOUR_MS, "1h") },
      bars: {
        fields: "o/h/l/c, range, upperWickRatio = upper wick / range, lowerWickRatio = lower wick / range, closeLocation = (close − low) / range (0 = low, 1 = high); ratios null without an open",
        tenMinute: ten.slice(-n10).map(b => shapeRow(b, TEN_MIN_MS)),
        oneHour: arr(oneHour).slice(-n1h).map(b => shapeRow(b, ONE_HOUR_MS)),
      },
      engine26Zone: zonePosition(engine26Zone, price),
      fib: nearestFib(levels, price),
      keyLines,
      note: "Descriptive only: price action is weighed against the owner's count, it never changes it. Not a probability; no trade permission.",
      researchOnly: true, noPermissionCreated: true,
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `PRICE_ACTION_ERROR: ${err?.message || err}` };
  }
}

// ---------- Engine 18 levels (read-only) ----------
const STATE_TEXT = { SWEPT_AND_HELD: "swept & held", DEFENDED: "defended", FLIPPED: "flipped", BROKEN_FLIP: "broken earlier", BROKEN: "broken",
  ACCEPTED_BEYOND: "accepted beyond", RECLAIMED: "reclaimed", PENETRATED: "penetrated", APPROACHING: "approaching", ARMED: "watching",
  LAST_SEEN: "last seen", STALE: "last seen" };
const defendedTouches = l => {
  if (num(l?.defendedTouches) !== null) return num(l.defendedTouches);
  const t = arr(l?.defenseHistory).map(h => num(h?.touches)).filter(x => x !== null);
  return t.length ? Math.max(...t) : null;
};
function levelRow(l, kind) {
  const level = num(l?.price);
  if (level === null) return null;
  const side = l?.side ?? null, homeSide = l?.homeSide ?? null;
  const flippedFrom = arr(l?.flippedFrom).length ? arr(l.flippedFrom).slice(0, 4) : (homeSide && side && homeSide !== side ? [homeSide] : null);
  const flipped = l?.state === "FLIPPED" || l?.state === "BROKEN_FLIP" || Boolean(flippedFrom);
  const swept = kind === "MAP_LINE" ? num(l?.sweepsCounted) : num(l?.sweepCount);
  const pokes = kind === "MAP_LINE" ? num(l?.pokes) : num(l?.pokeCount);
  const defended = defendedTouches(l);
  const stateText = STATE_TEXT[l?.state] ?? (l?.state ? String(l.state).toLowerCase() : null);
  const text = [`${side ?? "?"} ${level.toFixed(2)}`, [stateText, flippedFrom ? `(was ${flippedFrom.join(", ")})` : null].filter(Boolean).join(" ") || null,
    defended ? `defended ${defended}×` : null, swept ? `swept ${swept}×` : null, l?.vote ? `vote ${l.vote}` : null].filter(Boolean).join(" · ");
  return {
    id: l?.id ?? null, kind, level, side, ...(homeSide ? { homeSide } : {}), state: l?.state ?? null, stateText,
    flipped, ...(flippedFrom ? { flippedFrom } : {}),
    sweptCount: swept, pokeCount: pokes, defendedCount: defended,
    vote: l?.vote ?? null, warnings: arr(l?.warnings).slice(0, 6),
    ...(kind === "MAP_LINE" ? { strength: num(l?.strength), sources: arr(l?.sources).slice(0, 6), underTest: l?.underTest === true }
      : { source: l?.source ?? null, sweepExtreme: num(l?.sweepExtreme),
        lastSweep: l?.lastSweep ? { classification: l.lastSweep.classification ?? null, extreme: num(l.lastSweep.extreme), penetrationPts: num(l.lastSweep.penetrationPts) } : null }),
    distancePts: num(l?.distancePts), text,
  };
}

/**
 * @param {object|null} feed `{status:"OK", records:[engine18.levelRecord.v1...]}` from the handler's disk reader, or UNAVAILABLE.
 * Picks the latest record whose bar time t and write time recordedAt are both at or before asOf (point in time).
 */
export function engine18LevelsSection(feed, asOfMs) {
  try {
    if (!feed || typeof feed !== "object" || feed.status !== "OK")
      return { status: "UNAVAILABLE", reason: feed?.reason || "ENGINE18_LEVEL_RECORD_NOT_READ", readOnly: true };
    const known = arr(feed.records).filter(r => Number.isSafeInteger(r?.t) && r.t * 1000 <= asOfMs
      && (num(r.recordedAt) === null || r.recordedAt * 1000 <= asOfMs));
    if (!known.length) return { status: "UNAVAILABLE", reason: "NO_ENGINE18_RECORD_AT_OR_BEFORE_ASOF", readOnly: true };
    const rec = known.reduce((a, b) => (b.t > a.t || (b.t === a.t && num(b.recordedAt) > num(a.recordedAt)) ? b : a));
    const ageMs = asOfMs - rec.t * 1000;
    if (ageMs > ENGINE18_MAX_RECORD_AGE_MS)
      return { status: "UNAVAILABLE", reason: "ENGINE18_RECORD_STALE", recordTime: iso(rec.t * 1000), recordAgeSec: Math.round(ageMs / 1000), readOnly: true };
    const levels = [...arr(rec.lines).map(l => levelRow(l, "MAP_LINE")), ...arr(rec.watched).map(w => levelRow(w, "WATCHED"))]
      .filter(Boolean).slice(0, 24);
    return {
      status: "OK", source: "ENGINE18_LEVEL_RECORD_V1", schema: rec.schema ?? null,
      recordTime: iso(rec.t * 1000), recordTimeAz: azOf(rec.t * 1000), recordAgeSec: Math.round(ageMs / 1000),
      contract: typeof rec.contract === "string" ? rec.contract.slice(0, 12) : null, price: num(rec.price),
      breakRule: typeof rec.breakRule === "string" ? rec.breakRule.slice(0, 160) : null,
      health: rec.health ? { status: rec.health.status ?? null, connected: rec.health.connected ?? null } : null,
      profile: rec.profile ? { poc: num(rec.profile.poc), vah: num(rec.profile.vah), val: num(rec.profile.val) } : null,
      levels,
      fields: "sweptCount = Engine 18 counted sweeps (map line sweepsCounted / watched sweepCount); defendedCount = defense touches when the record carries them (level record v1 does not: null); flipped = state FLIPPED/BROKEN_FLIP or side differs from homeSide",
      note: "Read-only copy of Engine 18; Engine 22 never writes Engine 18 data. Confirmation only, no trade permission.",
      readOnly: true, researchOnly: true, noPermissionCreated: true,
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `ENGINE18_LEVELS_ERROR: ${err?.message || err}`, readOnly: true };
  }
}
