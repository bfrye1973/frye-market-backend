// Engine 3 PICTURE — what the market has been doing: the last 30 / 60 / 120 minutes and the bigger picture.
// Rebuild plan step 1 (docs/engines/ENGINE3.md §0). Describes only; never calls LONG / SHORT, never says GO.
//
// Owner, Dec 10 2026: "It needs to understand price action and what is price actually doing the last 30 minutes
// to an hour. It can't just read based on candles. It needs to understand the macro side of it too."
//
// Reads, from completed candles only (no lookahead):
//   * windows      — last 30 / 60 / 120 min: net move, range, where price closed in that range, green vs red 10m.
//   * swings       — confirmed 5m swing highs / lows, the structure they make (lower highs + lower lows, ...),
//                    and the size of each bounce / pullback (shrinking or growing).
//   * tries        — a price tried several times and turned back (e.g. "7,136 tried 3 times, rejected").
//   * session      — today's open, high, low (CME session from 17:00 Chicago), move from the open, where price is.
//   * higher       — the 1h and 4h candles: colors, and whether their highs / lows are stepping down or up.
//   * zonesToday   — every owner zone price traded through today, and HOW: sliced through, or held a while.
//   * story        — the same in plain English, Arizona time, candles named by start time.
// Pure, no network.

import { CONTEXT_CONFIG } from "./pictureConfig.js";

const MIN = 60000;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const fmt = (x) => (fin(x) ? x.toLocaleString("en-US", { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 }) : "?");
const pts = (x) => (fin(x) ? `${x > 0 ? "+" : ""}${fmt(r2(x))}` : "?");
export const az = (ms) => (fin(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) : "?");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Arizona time; adds the day ("Dec 9 18:30") when it is not the same Arizona day as `now`. */
export const azAt = (ms, now) => {
  if (!fin(ms)) return "?";
  const d = new Date(ms - 7 * 3600e3), n = new Date(now - 7 * 3600e3);
  const same = d.toISOString().slice(0, 10) === n.toISOString().slice(0, 10);
  return same ? az(ms) : `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${az(ms)}`;
};

/** Last N minutes of completed 1m bars. */
function windowOf(b1, now, minutes, b10) {
  const from = now - minutes * MIN;
  const w = b1.filter((b) => b.startMs >= from && b.startMs + MIN <= now);
  if (!w.length) return null;
  const high = Math.max(...w.map((b) => b.high)), low = Math.min(...w.map((b) => b.low));
  const open = w[0].open, close = w.at(-1).close;
  const ten = b10.filter((b) => b.startMs >= from && b.closeTimeMs <= now);
  return {
    minutes, fromMs: w[0].startMs, open, close, net: r2(close - open), high, low, range: r2(high - low),
    closeInRangePct: high > low ? Math.round(((close - low) / (high - low)) * 100) : 50,
    green10m: ten.filter((b) => b.color === "GREEN").length, red10m: ten.filter((b) => b.color === "RED").length,
  };
}

/** Confirmed swing highs / lows on completed bars: k bars each side. Alternating (two highs in a row keep the higher). */
export function swingsOf(bars, k = CONTEXT_CONFIG.swingBarsEachSide) {
  const raw = [];
  for (let i = k; i < bars.length - k; i += 1) {
    const b = bars[i];
    let hi = true, lo = true;
    for (let j = i - k; j <= i + k; j += 1) {
      if (j === i) continue;
      if (bars[j].high >= b.high && (j > i || bars[j].high > b.high)) hi = false;
      if (bars[j].low <= b.low && (j > i || bars[j].low < b.low)) lo = false;
    }
    if (hi) raw.push({ type: "HIGH", price: b.high, startMs: b.startMs, confirmedMs: bars[i + k].closeTimeMs });
    if (lo) raw.push({ type: "LOW", price: b.low, startMs: b.startMs, confirmedMs: bars[i + k].closeTimeMs });
  }
  const out = [];
  for (const s of raw) {
    const last = out.at(-1);
    if (last && last.type === s.type) {
      if ((s.type === "HIGH" && s.price > last.price) || (s.type === "LOW" && s.price < last.price)) out[out.length - 1] = s;
    } else out.push(s);
  }
  return out;
}

/** Structure from the last swings: lower highs + lower lows, higher highs + higher lows, or mixed. */
export function structureOf(swings, cfg = CONTEXT_CONFIG) {
  const highs = swings.filter((s) => s.type === "HIGH").slice(-3).map((s) => s.price);
  const lows = swings.filter((s) => s.type === "LOW").slice(-3).map((s) => s.price);
  const tol = cfg.structureTolPts;
  const down = (xs) => xs.length >= 2 && xs.every((x, i) => i === 0 || x < xs[i - 1] - tol);
  const up = (xs) => xs.length >= 2 && xs.every((x, i) => i === 0 || x > xs[i - 1] + tol);
  let kind = "MIXED";
  if (down(highs) && down(lows)) kind = "LOWER_HIGHS_LOWER_LOWS";
  else if (up(highs) && up(lows)) kind = "HIGHER_HIGHS_HIGHER_LOWS";
  else if (down(highs)) kind = "LOWER_HIGHS";
  else if (up(lows)) kind = "HIGHER_LOWS";
  else if (highs.length >= 2 && lows.length >= 2) kind = "SIDEWAYS";
  return { kind, highs, lows };
}

/** Each bounce (swing low -> next swing high) and each drop (swing high -> next swing low), oldest first. */
export function legsOf(swings) {
  const legs = [];
  for (let i = 1; i < swings.length; i += 1) {
    const a = swings[i - 1], b = swings[i];
    legs.push({ dir: b.type === "HIGH" ? "UP" : "DOWN", from: a.price, to: b.price, size: r2(Math.abs(b.price - a.price)), fromMs: a.startMs, toMs: b.startMs });
  }
  return legs;
}

const trendOfSizes = (xs, ratio) => (xs.length < 2 ? "TOO_FEW" : xs.every((x, i) => i === 0 || x < xs[i - 1] * ratio) ? "SHRINKING"
  : xs.every((x, i) => i === 0 || x * ratio > xs[i - 1]) ? "GROWING" : "MIXED");

/** A price tried several times and turned back. Uses 5m bars of the window; separate touches only. */
export function triesOf(b5, now, cfg = CONTEXT_CONFIG) {
  const from = now - cfg.triesWindowMin * MIN;
  const w = b5.filter((b) => b.startMs >= from && b.closeTimeMs <= now);
  const found = [];
  for (const side of ["HIGH", "LOW"]) {
    const sorted = [...w].sort((a, b) => (side === "HIGH" ? b.high - a.high : a.low - b.low));
    const used = new Set();
    for (const anchor of sorted) {
      const L = side === "HIGH" ? anchor.high : anchor.low;
      if ([...used].some((u) => Math.abs(u - L) <= cfg.triesTolPts * 2)) continue;
      let touches = 0, lastIdx = -10;
      w.forEach((b, i) => {
        const p = side === "HIGH" ? b.high : b.low;
        const turned = side === "HIGH" ? b.close <= L - cfg.triesTurnPts : b.close >= L + cfg.triesTurnPts;
        if (Math.abs(p - L) <= cfg.triesTolPts && turned) {
          if (i - lastIdx > 1) touches += 1;
          lastIdx = i;
        }
      });
      const broken = w.some((b) => (side === "HIGH" ? b.close > L + cfg.triesTolPts : b.close < L - cfg.triesTolPts));
      if (touches >= cfg.triesMin && !broken) found.push({ side, price: L, tries: touches, held: true });
      used.add(L);
      if (found.filter((f) => f.side === side).length >= 2) break;
    }
  }
  return found;
}

/** Today's CME session so far. */
function sessionOf(b1, sessionStart, now, price) {
  const s = b1.filter((b) => b.startMs >= sessionStart && b.startMs + MIN <= now);
  if (!s.length) return null;
  let hi = s[0], lo = s[0];
  for (const b of s) { if (b.high > hi.high) hi = b; if (b.low < lo.low) lo = b; }
  const p = fin(price) ? price : s.at(-1).close;
  const range = hi.high - lo.low;
  return {
    startMs: sessionStart, open: s[0].open, high: hi.high, highMs: hi.startMs, low: lo.low, lowMs: lo.startMs,
    range: r2(range), fromOpen: r2(p - s[0].open), fromHigh: r2(p - hi.high), fromLow: r2(p - lo.low),
    positionPct: range > 0 ? Math.round(((p - lo.low) / range) * 100) : 50,
  };
}

/** 1h / 4h: last completed candles, colors, and whether highs / lows step down or up. */
function higherOf(tfData, tf, n = 4) {
  const c = (tfData?.completed || []).slice(-n);
  if (!c.length) return null;
  const highs = c.map((x) => x.high), lows = c.map((x) => x.low);
  const stepping = (xs, dir) => xs.length >= 3 && xs.every((x, i) => i === 0 || (dir < 0 ? x <= xs[i - 1] : x >= xs[i - 1]));
  return {
    tf, candles: c.map((x) => ({ startMs: x.startMs, color: x.color, open: x.open, high: x.high, low: x.low, close: x.close })),
    colors: c.map((x) => x.color), highsStepDown: stepping(highs, -1), lowsStepDown: stepping(lows, -1),
    highsStepUp: stepping(highs, 1), lowsStepUp: stepping(lows, 1),
    forming: tfData.forming ? { startMs: tfData.forming.startMs, color: tfData.forming.color, open: tfData.forming.open, close: tfData.forming.close } : null,
  };
}

/** How price traded through each zone today (5m closes). */
export function zonesTodayOf(b5, zones, sessionStart, now, cfg = CONTEXT_CONFIG) {
  const s = b5.filter((b) => b.startMs >= sessionStart && b.closeTimeMs <= now);
  const out = [];
  for (const z of zones || []) {
    if (!fin(z?.low) || !fin(z?.high)) continue;
    const where = (c) => (c > z.high ? "ABOVE" : c < z.low ? "BELOW" : "INSIDE");
    const visits = [], tests = [];
    let prev = null, cur = null, lastTestIdx = -9;
    for (const [idx, b] of s.entries()) {
      const w = where(b.close);
      const touched = b.high >= z.low && b.low <= z.high;
      if (!cur && (w === "INSIDE" || (prev && prev !== w && prev !== "INSIDE"))) {
        cur = { from: prev, enteredMs: b.startMs, insideCloses: 0, crossedInOneBar: prev && prev !== "INSIDE" && w !== "INSIDE" };
      }
      if (cur) {
        if (w === "INSIDE") cur.insideCloses += 1;
        if (w !== "INSIDE" || cur.crossedInOneBar) {
          if (cur.insideCloses > 0 || cur.crossedInOneBar) {
            cur.exit = w; cur.exitedMs = b.closeTimeMs; visits.push(cur);
          }
          cur = null;
        }
      } else if (touched && w !== "INSIDE" && prev === w) {
        // a wick into the zone that closed back outside: a test that held, not a visit
        const extreme = w === "BELOW" ? b.high : b.low;
        if (idx - lastTestIdx > 1) tests.push({ from: w, startMs: b.startMs, extreme });
        else if (tests.length) { const t = tests.at(-1); t.extreme = w === "BELOW" ? Math.max(t.extreme, extreme) : Math.min(t.extreme, extreme); }
        lastTestIdx = idx;
      }
      prev = w;
    }
    if (cur) { cur.exit = null; cur.exitedMs = null; visits.push(cur); }
    if (!visits.length && !tests.length) continue;
    out.push({
      zone: { low: z.low, high: z.high, midline: z.midline ?? (z.low + z.high) / 2, label: z.label ?? null },
      tests: tests.slice(-3),
      visits: visits.map((v) => {
        const minutes = v.exitedMs ? Math.round((v.exitedMs - v.enteredMs) / MIN) : Math.round((now - v.enteredMs) / MIN);
        const through = v.from && v.exit && v.from !== v.exit;
        const how = !v.exit ? "INSIDE_NOW" : through ? (minutes <= cfg.slicedThroughMin ? "SLICED_THROUGH" : "HELD_THEN_BROKE")
          : "REJECTED_BACK";
        return { from: v.from, exit: v.exit, enteredMs: v.enteredMs, exitedMs: v.exitedMs, minutes, insideCloses5m: v.insideCloses, how };
      }),
    });
  }
  return out;
}

const SIDE_WORD = { ABOVE: "above", BELOW: "below", INSIDE: "inside" };
const STRUCT_TEXT = {
  LOWER_HIGHS_LOWER_LOWS: "lower highs and lower lows (a down staircase)",
  HIGHER_HIGHS_HIGHER_LOWS: "higher highs and higher lows (an up staircase)",
  LOWER_HIGHS: "lower highs (each bounce tops out lower)",
  HIGHER_LOWS: "higher lows (each dip bottoms out higher)",
  SIDEWAYS: "sideways (no clear steps)",
  MIXED: "mixed",
};

function storyOf(c) {
  const L = [];
  const ses = c.session;
  if (ses) {
    L.push(`Today's session (since ${azAt(ses.startMs, c.asOfMs)}): opened ${fmt(ses.open)}, high ${fmt(ses.high)} at ${azAt(ses.highMs, c.asOfMs)}, low ${fmt(ses.low)} at ${azAt(ses.lowMs, c.asOfMs)}. `
      + `Price is ${pts(ses.fromOpen)} from the open, ${fmt(Math.abs(ses.fromHigh))} below the high and ${fmt(ses.fromLow)} above the low `
      + `(${ses.positionPct}% of today's range).`);
  }
  for (const h of [c.higher?.["4h"], c.higher?.["1h"]]) {
    if (!h) continue;
    const steps = h.highsStepDown && h.lowsStepDown ? "highs and lows stepping down" : h.highsStepUp && h.lowsStepUp ? "highs and lows stepping up"
      : h.highsStepDown ? "highs stepping down" : h.lowsStepUp ? "lows stepping up" : "no clear steps";
    L.push(`${h.tf} candles (last ${h.colors.length}): ${h.colors.map((x) => x.toLowerCase()).join(", ")} — ${steps}.`);
  }
  const T = (ms) => azAt(ms, c.asOfMs);
  for (const zt of c.zonesToday || []) {
    if (fin(c.price) && Math.min(Math.abs(c.price - zt.zone.low), Math.abs(c.price - zt.zone.high)) > CONTEXT_CONFIG.zonesStoryWithinPts) continue;
    const name = `${fmt(zt.zone.low)}–${fmt(zt.zone.high)}`;
    const lastTest = zt.tests?.at(-1);
    if (lastTest && (!zt.visits.length || lastTest.startMs > zt.visits.at(-1).enteredMs)) {
      L.push(`Zone ${name}: tested from ${SIDE_WORD[lastTest.from]} by the ${T(lastTest.startMs)} 5m candle (wick to ${fmt(lastTest.extreme)}) and turned back — ${lastTest.from === "BELOW" ? "sellers" : "buyers"} defended the ${lastTest.from === "BELOW" ? "bottom" : "top"} edge.`);
    }
    const shown = zt.visits.slice(-CONTEXT_CONFIG.zoneVisitsShown);
    if (zt.visits.length > shown.length) L.push(`Zone ${name}: ${zt.visits.length} visits today; the last ${shown.length}:`);
    for (const v of shown) {
      const from = v.from ? `came from ${SIDE_WORD[v.from]}` : "was already inside at the session open";
      if (v.how === "SLICED_THROUGH") L.push(`Zone ${name}: price ${from} and sliced straight through to ${SIDE_WORD[v.exit]} in ${v.minutes} min (${T(v.enteredMs)}–${T(v.exitedMs)}). The zone did not stop it.`);
      else if (v.how === "HELD_THEN_BROKE") L.push(`Zone ${name}: price ${from}, spent ${v.minutes} min inside (${T(v.enteredMs)}–${T(v.exitedMs)}), then broke out ${SIDE_WORD[v.exit]}.`);
      else if (v.how === "REJECTED_BACK") L.push(`Zone ${name}: price ${from}, spent ${v.minutes} min inside (${T(v.enteredMs)}–${T(v.exitedMs)}), then went back ${SIDE_WORD[v.exit]}.`);
      else L.push(`Zone ${name}: price is inside now, since ${T(v.enteredMs)} (${v.minutes} min); it ${from}.`);
    }
  }
  for (const w of [c.windows.m120, c.windows.m60, c.windows.m30]) {
    if (!w) continue;
    L.push(`Last ${w.minutes} min: ${pts(w.net)} (range ${fmt(w.range)}, high ${fmt(w.high)}, low ${fmt(w.low)}); closed at ${w.closeInRangePct}% of that range; `
      + `10m candles ${w.green10m} green / ${w.red10m} red.`);
  }
  if (c.structure) L.push(`5m swings (last 2–3 hours): ${STRUCT_TEXT[c.structure.kind]}. Swing highs ${c.structure.highs.map(fmt).join(" → ") || "none"}; swing lows ${c.structure.lows.map(fmt).join(" → ") || "none"}.`);
  if (c.bounces.sizes.length) L.push(`Bounces (up legs): ${c.bounces.sizes.map(fmt).join(" → ")} pts — ${c.bounces.trend.toLowerCase().replace("_", " ")}. Drops (down legs): ${c.drops.sizes.map(fmt).join(" → ")} pts — ${c.drops.trend.toLowerCase().replace("_", " ")}.`);
  for (const t of c.tries) L.push(`${fmt(t.price)} was tried ${t.tries} times from ${t.side === "HIGH" ? "below and turned back down (a ceiling)" : "above and turned back up (a floor)"}; not broken.`);
  if (c.speed) L.push(`Speed: ${fmt(c.speed.last60PerTen)} pts per 10 min over the last hour vs ${fmt(c.speed.sessionPerTen)} for the whole session${c.speed.last60PerTen > c.speed.sessionPerTen * 1.5 ? " — moving faster than usual" : c.speed.last60PerTen < c.speed.sessionPerTen * 0.6 ? " — slowing down" : ""}.`);
  return L;
}

/**
 * The market context at one moment.
 * @param {object} p
 * @param {object} p.tfs      result of allTimeframes(bars1m, now)
 * @param {object[]} p.bars1m normalized completed 1m bars
 * @param {number} p.now      ms
 * @param {number} [p.price]
 * @param {object[]} [p.zones] [{low, high, midline, label}]
 */
export function marketContext({ tfs, bars1m, now, price = null, zones = [], sessionStart = null, cfg = CONTEXT_CONFIG }) {
  const b1 = bars1m.filter((b) => b.startMs + MIN <= now);
  const b5 = tfs["5m"]?.completed || [];
  const b10 = tfs["10m"]?.completed || [];
  const p = fin(price) ? price : b1.at(-1)?.close ?? null;
  const sStart = fin(sessionStart) ? sessionStart : (tfs["1d"]?.forming?.startMs ?? tfs["1d"]?.completed?.at(-1)?.startMs ?? null);
  const swingBars = b5.filter((b) => b.startMs >= now - cfg.swingWindowMin * MIN);
  const swings = swingsOf(swingBars);
  const legs = legsOf(swings);
  const ups = legs.filter((l) => l.dir === "UP").slice(-cfg.legsShown).map((l) => l.size);
  const downs = legs.filter((l) => l.dir === "DOWN").slice(-cfg.legsShown).map((l) => l.size);
  const session = fin(sStart) ? sessionOf(b1, sStart, now, p) : null;
  const w60 = windowOf(b1, now, 60, b10);
  const tenRanges = (from) => b10.filter((b) => b.startMs >= from && b.closeTimeMs <= now).map((b) => b.high - b.low);
  const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const c = {
    schema: "engine3.picture.context.v1", describesOnly: true, neverCalls: true, asOfMs: now, price: p,
    windows: { m30: windowOf(b1, now, 30, b10), m60: w60, m120: windowOf(b1, now, 120, b10) },
    swings: swings.slice(-cfg.swingsShown),
    structure: swings.length >= 3 ? structureOf(swings, cfg) : null,
    bounces: { sizes: ups, trend: trendOfSizes(ups, cfg.legShrinkRatio) },
    drops: { sizes: downs, trend: trendOfSizes(downs, cfg.legShrinkRatio) },
    tries: triesOf(b5, now, cfg),
    session,
    higher: { "1h": higherOf(tfs["1h"], "1h"), "4h": higherOf(tfs["4h"], "4h") },
    zonesToday: fin(sStart) ? zonesTodayOf(b5, zones, sStart, now, cfg) : [],
    speed: fin(sStart) && avg(tenRanges(now - 60 * MIN)) !== null
      ? { last60PerTen: r2(avg(tenRanges(now - 60 * MIN))), sessionPerTen: r2(avg(tenRanges(sStart))) } : null,
  };
  c.story = storyOf(c);
  return c;
}
