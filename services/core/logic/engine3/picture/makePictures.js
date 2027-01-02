// Engine 3 PICTURE — one call makes everything the Chart Reader needs for one moment:
//   * every candle (1m to daily) and the market context (last 30/60/120 min, swings, tries, session, 1h/4h, zones today);
//   * three chart pictures (5m close-up, the 10m dashboard view, 1h macro) with owner zones, Engine 18 / Engine 22 levels,
//     POC, volume profile, volume, EMAs and the code reader's events marked;
//   * the command-center numbers (Engine 25), passed through exactly, never read off a picture.
// Point-in-time: give it `now` in the past and it uses only what was known then. Describes only; never calls.

import { allTimeframes, normalize1m, TF_MS } from "./candles.js";
import { marketContext } from "./context.js";
import { buildChart } from "./chartModel.js";
import { CHART_CONFIG, PICTURE_VERSION } from "./pictureConfig.js";

const MIN = 60000;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const ON = new Set(["yes", "true", "on", "1"]);
/** Env switch (default OFF): ENGINE3_PICTURE_ENABLED = yes. Display / research only; never changes a decision. */
export const engine3PictureEnabled = (env = process.env) => ON.has(String(env?.ENGINE3_PICTURE_ENABLED ?? "").trim().toLowerCase());

/** EMA over completed candle closes (same formula as the dashboard: seed with the first close). */
export function emaSeries(candles, period) {
  const k = 2 / (period + 1);
  const out = [];
  let e = null;
  for (const c of candles) {
    e = e === null ? c.close : c.close * k + e * (1 - k);
    out.push({ ms: c.startMs, v: e });
  }
  return out.slice(Math.min(out.length, period - 1)); // hide the warm-up part
}

/** Volume by price from 1m bars in a window (each bar's volume spread evenly over its range). */
export function volumeProfile(bars1m, fromMs, toMs, bin) {
  const m = new Map();
  for (const b of bars1m) {
    if (b.startMs < fromMs || b.startMs >= toMs || !(b.volume > 0)) continue;
    const lo = Math.floor(b.low / bin), hi = Math.floor(b.high / bin), n = hi - lo + 1;
    for (let i = lo; i <= hi; i += 1) m.set(i, (m.get(i) || 0) + b.volume / n);
  }
  return [...m.entries()].map(([i, v]) => ({ price: i * bin + bin / 2, volume: v })).sort((a, b) => a.price - b.price);
}

/**
 * Native candles from the provider (for timeframes longer than the 1m history). NO LOOKAHEAD: only candles whose close
 * time is at or before `now` are used. A provider bar for a past hour holds the WHOLE hour, so the forming candle is never
 * taken from it: it is built from completed 1m bars up to `now` (fromOneMinute.forming), or left out.
 */
export function nativeCandles(bars, tf, now, fromOneMinute = null) {
  const step = TF_MS[tf];
  const completed = normalize1m(bars).map((b) => ({ ...b, tf, closeTimeMs: b.startMs + step, color: b.close > b.open ? "GREEN" : b.close < b.open ? "RED" : "DOJI" }))
    .filter((c) => c.closeTimeMs <= now);
  return { completed, forming: fromOneMinute?.forming ?? null };
}

/** Engine 18 level record (engine18.levelRecord.v1 or a live snapshot) -> chart levels, labelled like the dashboard. */
export function levelsFromEngine18(rec) {
  const STATE = { SWEPT_AND_HELD: "swept & held", DEFENDED: "defended", FLIPPED: "flipped", BROKEN_FLIP: "broken earlier", BROKEN: "broken", LAST_SEEN: "last seen", STALE: "last seen", UNDER_TEST: "under test" };
  const out = [];
  for (const l of Array.isArray(rec?.lines) ? rec.lines : []) {
    const price = Number(l.price);
    if (!fin(price) || (l.side !== "BUY" && l.side !== "SELL")) continue;
    // Short label on the picture (sources stay in the facts): "SELL 7136.5 · defended · swept 1×".
    const parts = [`${l.side} ${price}`];
    if (l.state) parts.push(STATE[l.state] || String(l.state).toLowerCase());
    if (fin(Number(l.defendedTouches)) && Number(l.defendedTouches) > 0) parts.push(`defended ${l.defendedTouches}×`); // owner Dec 16
    if (fin(Number(l.sweepsCounted)) && Number(l.sweepsCounted) > 0) parts.push(`swept ${l.sweepsCounted}×`);
    if (l.underTest) parts.push("under test");
    out.push({ price, kind: l.side, label: parts.join(" · ") });
  }
  // Engine 22 levels Engine 18 watches (e.g. E22_MICRO_W2_A 7223.5 BROKEN_FLIP) -> "A 7223.5 · broken (E22)" like the dashboard.
  for (const w of Array.isArray(rec?.watched) ? rec.watched : []) {
    const price = Number(w.price);
    if (!fin(price) || !/^E22/.test(String(w.id || ""))) continue;
    const letter = String(w.id).split("_").pop();
    const state = STATE[w.state] || (w.state ? String(w.state).toLowerCase().replace(/_/g, " ") : null);
    out.push({ price, kind: "E22", label: `${letter} ${price}${state ? ` · ${state}` : ""} (E22)` });
  }
  const poc = Number(rec?.profile?.poc);
  if (fin(poc)) out.push({ price: poc, kind: "POC", label: `POC ${poc}` });
  return out;
}

/** Reader events (engine3.reader.v1) -> chart markers. */
export function markersFromReader(reader) {
  const out = [];
  // Edge events: only the 10m ones are drawn (the 5m duplicates would crowd the picture).
  for (const e of reader?.edges || []) {
    const ms = e.startMs;
    if (!fin(ms) || (e.tf && e.tf !== "10m")) continue;
    if (e.kind === "SWEEP") out.push({ ms, price: e.extreme, side: e.edge === "TOP" ? "ABOVE" : "BELOW", label: e.edge === "TOP" ? "TOP SWEPT" : "BOTTOM SWEPT", color: "#facc15" });
    if (e.kind === "HELD_BREAK") out.push({ ms, price: e.closes?.at(-1), side: e.edge === "TOP" ? "BELOW" : "ABOVE", label: e.edge === "TOP" ? "TOP BROKEN UP" : "BOTTOM BROKEN DOWN", color: e.edge === "TOP" ? "#22c55e" : "#ef4444" });
  }
  // Midline events: `side` is the holder (BUYERS / SELLERS).
  for (const e of reader?.midline?.events || []) {
    const ms = e.startMs, close = e.closes?.at(-1);
    if (!fin(ms) || !fin(close)) continue;
    if (e.kind === "HELD_BREAK") out.push({ ms, price: close, side: e.side === "BUYERS" ? "BELOW" : "ABOVE", label: e.side === "BUYERS" ? "BUYERS TAKE MID" : "SELLERS TAKE MID", color: e.side === "BUYERS" ? "#22c55e" : "#ef4444" });
    if (e.kind === "BREAK_FAILED") out.push({ ms, price: close, side: e.side === "BUYERS" ? "BELOW" : "ABOVE", label: "BREAK FAILED", color: "#facc15" });
  }
  // The same event on back-to-back candles (e.g. two TOP SWEPT 10 min apart) is drawn once, on the latest candle.
  out.sort((a, b) => a.ms - b.ms);
  return out.filter((m, i) => !out.slice(i + 1).some((n) => n.label === m.label && n.ms - m.ms <= 30 * 60000));
}

const fmtAz = (ms) => new Date(ms - 7 * 3600e3).toISOString().replace("T", " ").slice(0, 16);

/**
 * @param {object} p
 * @param {object[]} p.bars1m          1m bars (3 days is enough for the 5m and 10m views)
 * @param {object}   [p.barsByTf]      native bars for longer views, e.g. { "1h": [...] }
 * @param {number}   p.now             ms — nothing after this is used
 * @param {object[]} [p.zones]         owner zones [{low, high, midline, buffer, status, label}]
 * @param {object}   [p.engine18]      Engine 18 level record at or before `now`
 * @param {object[]} [p.extraLevels]   Engine 22 levels etc. [{price, kind:'E22', label}]
 * @param {object}   [p.reader]        engine3.reader.v1 output at `now` (for markers)
 * @param {object}   [p.market]        command-center numbers (Engine 25), passed through exactly
 * @param {object}   [p.overlay]       optional Engine 22 wave layer (ENGINE22_WAVE_OVERLAY_ENABLED); null = pictures unchanged
 */
export function makePictures({ bars1m, barsByTf = {}, now, price = null, zones = [], engine18 = null, extraLevels = [], reader = null, market = null, overlay = null, views = CHART_CONFIG.views, width = CHART_CONFIG.width, height = CHART_CONFIG.height }) {
  const b1 = normalize1m(bars1m).filter((b) => b.startMs + MIN <= now);
  const tfs = allTimeframes(b1, now);
  const p = fin(price) ? price : b1.at(-1)?.close ?? null;
  const context = marketContext({ tfs, bars1m: b1, now, price: p, zones });
  const levels = [...levelsFromEngine18(engine18), ...(extraLevels || [])];
  const markers = markersFromReader(reader);
  const out = {};
  for (const [name, v] of Object.entries(views)) {
    const step = TF_MS[v.tf];
    const native = barsByTf[v.tf] && barsByTf[v.tf].length ? nativeCandles(barsByTf[v.tf], v.tf, now, tfs[v.tf]) : null;
    const data = native || tfs[v.tf];
    if (!data) continue;
    const toMs = Math.floor(now / step) * step + step;
    const fromMs = toMs - v.hours * 3600e3;
    const emas = (v.emas || []).map((period) => ({ period, color: CHART_CONFIG.emaColors[period] || "#9ca3af", points: emaSeries(data.completed, period) }));
    const visible1m = b1.filter((b) => b.startMs >= fromMs);
    const range = visible1m.length ? Math.max(...visible1m.map((b) => b.high)) - Math.min(...visible1m.map((b) => b.low)) : 0;
    const bin = Math.max(0.5, Math.round((range / 120) * 4) / 4 || 0.5);
    const model = buildChart({
      candles: data.completed, forming: data.forming, tfMs: step, fromMs, toMs, zones, levels, markers, emas,
      profile: volumeProfile(b1, fromMs, toMs, bin), profileBin: bin, price: p, width, height,
      ...(overlay ? { overlay } : {}),
      title: `${v.title} · ${fmtAz(now)} AZ`,
      subtitle: "ENGINE 3 PICTURE · DESCRIBES ONLY · COMPLETED CANDLES + FORMING (FAINT) · TIMES ARE ARIZONA",
    });
    out[name] = { tf: v.tf, fromMs, toMs, candles: data.completed.filter((c) => c.startMs >= fromMs).length, model };
  }
  return {
    schema: "engine3.picture.v1", version: PICTURE_VERSION, describesOnly: true, neverCalls: true,
    asOfMs: now, price: p, context, market: market ?? null, views: out,
    candlesCount: Object.fromEntries(Object.entries(tfs).map(([k, v]) => [k, v.completed.length])),
  };
}
