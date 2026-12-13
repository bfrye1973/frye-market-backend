// Engine 3 PICTURE — lays out one chart as a list of simple drawing pieces (rects, lines, text, triangles).
// The same list is drawn as SVG (dashboard, crisp) and as PNG (for the AI Chart Reader), so both always match.
// Looks like Brian's dashboard chart: dark background, owner zones with TOP / MID / BOTTOM labels, Engine 18 / Engine 22
// levels with their status, POC, volume profile on the right, volume bars at the bottom, EMA lines (dashboard colours).
// Describes only. Pure, no network.

import { textWidth } from "./font5x7.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const az = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(11, 16);
const azDay = (ms) => new Date(ms - 7 * 3600e3).toUTCString().slice(0, 11).toUpperCase(); // "THU, 10 DEC"
const fmtP = (x) => (x % 1 === 0 ? String(x) : x.toFixed(2).replace(/0$/, ""));

export const THEME = Object.freeze({
  bg: "#0b0f14", grid: "#1c2430", axis: "#9ca3af", text: "#e5e7eb", dim: "#6b7280",
  up: "#26a69a", down: "#ef5350", zone: "#14b8a6", zoneLine: "#2dd4bf", mid: "#38bdf8",
  sell: "#ef4444", buy: "#22c55e", e22: "#a78bfa", poc: "#facc15", profile: "#22d3ee", priceBg: "#ef4444",
});

/** Nice price step for ~n ticks. */
function niceStep(range, n = 8) {
  const raw = range / n, mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * mag) return m * mag;
  return 10 * mag;
}

/** Spread labels vertically so they never overlap (min gap px), keeping order. */
export function spreadLabels(items, minGap, top, bottom) {
  const s = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < s.length; i += 1) if (s[i].y < s[i - 1].y + minGap) s[i].y = s[i - 1].y + minGap;
  for (let i = s.length - 1; i >= 0; i -= 1) {
    const max = i === s.length - 1 ? bottom : s[i + 1].y - minGap;
    if (s[i].y > max) s[i].y = max;
  }
  for (const it of s) it.y = Math.max(top, it.y);
  return s;
}

/**
 * @param {object} p
 * @param {object[]} p.candles   completed candles {startMs, open, high, low, close, volume}
 * @param {object}   [p.forming] forming candle (drawn faint, labelled FORMING)
 * @param {number}   p.tfMs
 * @param {number}   p.fromMs, p.toMs  visible window
 * @param {object[]} [p.zones]   [{low, high, midline, buffer, status}]
 * @param {object[]} [p.levels]  [{price, label, kind:'SELL'|'BUY'|'E22'|'POC'|'OTHER'}]
 * @param {object[]} [p.markers] [{ms, price, side:'ABOVE'|'BELOW', label, color}]
 * @param {object[]} [p.emas]    [{period, color, points:[{ms, v}]}]
 * @param {object[]} [p.profile] [{price, volume}] volume by price over the window
 * @param {number}   [p.price]   current price
 * @param {object}   [p.overlay] optional Engine 22 wave layer {lines:[{price,color,dash,width,label}], legend:[{s,c}]}
 * @param {string}   p.title, [p.subtitle]
 */
export function buildChart(p) {
  const W = p.width ?? 1400, H = p.height ?? 820;
  const out = [];
  const add = (x) => out.push(x);
  const candles = (p.candles || []).filter((c) => c.startMs >= p.fromMs && c.startMs < p.toMs);
  const forming = p.forming && p.forming.startMs >= p.fromMs ? p.forming : null;
  const all = forming ? [...candles, forming] : candles;
  add({ t: "rect", x: 0, y: 0, w: W, h: H, fill: THEME.bg });
  if (!all.length) {
    add({ t: "text", x: W / 2, y: H / 2, s: "NO CANDLES IN THIS WINDOW", c: THEME.text, scale: 3, anchor: "middle" });
    return { width: W, height: H, items: out };
  }

  // ---- layout
  const axisW = 92, titleH = 58, timeH = 30;
  const x0 = 10, x1 = W - axisW;
  const volH = Math.round((H - titleH - timeH) * (p.volumeFrac ?? 0.16));
  const yTop = titleH, yBot = H - timeH - volH - 8, vTop = yBot + 8, vBot = H - timeH;

  // ---- price range: candles, plus any zone the candles traded in (drawn whole)
  let lo = Math.min(...all.map((c) => c.low)), hi = Math.max(...all.map((c) => c.high));
  const zones = (p.zones || []).filter((z) => fin(z.low) && fin(z.high));
  for (const z of zones) if (z.high >= lo && z.low <= hi) { lo = Math.min(lo, z.low - (z.buffer || 0)); hi = Math.max(hi, z.high + (z.buffer || 0)); }
  const pad = (hi - lo) * 0.05 || 2;
  lo -= pad; hi += pad;
  const Y = (v) => yTop + ((hi - v) / (hi - lo)) * (yBot - yTop);
  const inY = (v) => v >= lo && v <= hi;
  const nSlots = Math.max(1, Math.round((p.toMs - p.fromMs) / p.tfMs));
  // Candles stop before a label column on the right, so labels never cover the newest candles.
  const labelCol = p.labelColumn ?? 250;
  const plotRight = x1 - labelCol;
  const slot = (plotRight - x0) / (nSlots + 1);
  const X = (ms) => x0 + ((ms - p.fromMs) / p.tfMs) * slot + slot / 2;

  // ---- title
  add({ t: "text", x: x0, y: 10, s: p.title, c: THEME.text, scale: 3 });
  if (p.subtitle) add({ t: "text", x: x0, y: 38, s: p.subtitle, c: THEME.dim, scale: 2 });

  // ---- grid + price axis
  const step = niceStep(hi - lo);
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    add({ t: "line", x1: x0, y1: Y(v), x2: x1, y2: Y(v), c: THEME.grid, w: 1 });
    add({ t: "text", x: x1 + 8, y: Y(v) - 7, s: fmtP(v), c: THEME.axis, scale: 2 });
  }
  // ---- time axis (AZ), labels every ~8 slots on round times, day name at day changes
  const every = [5, 10, 15, 30, 60, 120, 240, 480, 1440].map((m) => m * 60000).find((m) => (p.toMs - p.fromMs) / m <= 9) ?? 1440 * 60000;
  const daily = every >= 1440 * 60000;
  const AZ_OFF = 7 * 3600e3; // label on Arizona midnights for daily ticks
  let lastDay = null;
  for (let t = Math.ceil((p.fromMs - AZ_OFF * (daily ? -1 : 0)) / every) * every + (daily ? AZ_OFF : 0); t < p.toMs; t += every) {
    if (t < p.fromMs) continue;
    add({ t: "line", x1: X(t) - slot / 2, y1: yTop, x2: X(t) - slot / 2, y2: vBot, c: THEME.grid, w: 1 });
    const day = azDay(t);
    const s = daily ? day.slice(0, 11).replace(",", "") : day !== lastDay && lastDay !== null ? `${day.slice(5)} ${az(t)}` : az(t);
    lastDay = day;
    add({ t: "text", x: X(t) - slot / 2, y: vBot + 9, s, c: THEME.axis, scale: 2, anchor: "middle" });
  }

  // ---- zones (fill, buffer, edges, dashed midline)
  const rightLabels = [];
  for (const z of zones) {
    if (!(z.high >= lo && z.low <= hi)) continue;
    const b = z.buffer || 0;
    const top = Y(Math.min(z.high, hi)), bot = Y(Math.max(z.low, lo));
    if (b) {
      add({ t: "rect", x: x0, y: Y(Math.min(z.high + b, hi)), w: x1 - x0, h: Math.max(0, top - Y(Math.min(z.high + b, hi))), fill: THEME.zone, a: 0.05 });
      add({ t: "rect", x: x0, y: bot, w: x1 - x0, h: Math.max(0, Y(Math.max(z.low - b, lo)) - bot), fill: THEME.zone, a: 0.05 });
    }
    add({ t: "rect", x: x0, y: top, w: x1 - x0, h: bot - top, fill: THEME.zone, a: 0.11 });
    const mid = fin(z.midline) ? z.midline : (z.low + z.high) / 2;
    if (inY(z.high)) { add({ t: "line", x1: x0, y1: Y(z.high), x2: x1, y2: Y(z.high), c: THEME.zoneLine, w: 1.5 }); rightLabels.push({ y: Y(z.high), s: `${fmtP(z.high)} TOP`, c: THEME.zoneLine }); }
    if (inY(mid)) { add({ t: "line", x1: x0, y1: Y(mid), x2: x1, y2: Y(mid), c: THEME.mid, w: 1.5, dash: [8, 6] }); rightLabels.push({ y: Y(mid), s: `${fmtP(mid)} MID${z.status ? ` · ${z.status}` : ""}`, c: THEME.mid }); }
    if (inY(z.low)) { add({ t: "line", x1: x0, y1: Y(z.low), x2: x1, y2: Y(z.low), c: THEME.zoneLine, w: 1.5 }); rightLabels.push({ y: Y(z.low), s: `${fmtP(z.low)} BOTTOM`, c: THEME.zoneLine }); }
  }

  // ---- volume profile (right side of the price pane)
  const prof = (p.profile || []).filter((r) => inY(r.price) && r.volume > 0);
  if (prof.length) {
    const maxV = Math.max(...prof.map((r) => r.volume)), maxW = labelCol - 10;
    const binH = Math.max(1, Math.abs(Y(prof[0].price) - Y(prof[0].price + (p.profileBin ?? 1))) - 0.5);
    for (const r of prof) {
      const w = (r.volume / maxV) * maxW;
      add({ t: "rect", x: x1 - w, y: Y(r.price) - binH / 2, w, h: binH, fill: THEME.profile, a: 0.16 });
    }
  }

  // ---- levels (Engine 18 SELL / BUY, Engine 22, POC)
  for (const l of p.levels || []) {
    if (!fin(l.price) || !inY(l.price)) continue;
    const c = l.kind === "SELL" ? THEME.sell : l.kind === "BUY" ? THEME.buy : l.kind === "E22" ? THEME.e22 : l.kind === "POC" ? THEME.poc : THEME.axis;
    add({ t: "line", x1: x0, y1: Y(l.price), x2: x1, y2: Y(l.price), c, w: l.kind === "SELL" || l.kind === "BUY" ? 2.5 : 1.5, dash: l.kind === "E22" ? [4, 4] : null });
    rightLabels.push({ y: Y(l.price), s: l.label || `${l.kind} ${fmtP(l.price)}`, c, strong: true });
  }

  // ---- optional Engine 22 wave layer (ENGINE22_WAVE_OVERLAY_ENABLED; data built by Engine 22's buildWaveOverlayV1). No overlay = nothing drawn.
  for (const l of p.overlay?.lines || []) {
    if (!fin(l.price) || !inY(l.price)) continue;
    add({ t: "line", x1: x0, y1: Y(l.price), x2: x1, y2: Y(l.price), c: l.color || THEME.e22, w: l.width ?? 1.25, dash: l.dash ?? null });
    rightLabels.push({ y: Y(l.price), s: l.label || fmtP(l.price), c: l.color || THEME.e22 });
  }

  // ---- EMA lines
  for (const e of p.emas || []) {
    const pts = e.points.filter((q) => q.ms >= p.fromMs && q.ms < p.toMs && inY(q.v)).map((q) => [X(q.ms), Y(q.v)]);
    if (pts.length > 1) add({ t: "poly", pts, c: e.color, w: 1.6, a: 0.9 });
  }

  // ---- candles + volume
  const maxVol = Math.max(1, ...all.map((c) => c.volume || 0));
  const bw = Math.max(1, Math.min(slot * 0.7, 18));
  for (const c of all) {
    const col = c.close >= c.open ? THEME.up : THEME.down, a = c.forming ? 0.45 : 1;
    const x = X(c.startMs);
    add({ t: "line", x1: x, y1: Y(c.high), x2: x, y2: Y(c.low), c: col, w: Math.max(1, bw > 6 ? 1.5 : 1), a });
    const yo = Y(Math.max(c.open, c.close)), yc = Y(Math.min(c.open, c.close));
    add({ t: "rect", x: x - bw / 2, y: yo, w: bw, h: Math.max(1, yc - yo), fill: col, a });
    const vh = ((c.volume || 0) / maxVol) * (vBot - vTop);
    add({ t: "rect", x: x - bw / 2, y: vBot - vh, w: bw, h: vh, fill: col, a: c.forming ? 0.25 : 0.55 });
  }
  if (forming) add({ t: "text", x: X(forming.startMs) + bw, y: Y(forming.low) + 8, s: "FORMING", c: THEME.dim, scale: 2 });

  // ---- reader event markers (sweeps, held / failed breaks)
  for (const m of p.markers || []) {
    if (!fin(m.ms) || !fin(m.price) || m.ms < p.fromMs || m.ms >= p.toMs || !inY(m.price)) continue;
    const x = X(m.ms), y = Y(m.price), c = m.color || THEME.text;
    const pts = m.side === "ABOVE" ? [[x - 6, y - 16], [x + 6, y - 16], [x, y - 6]] : [[x - 6, y + 16], [x + 6, y + 16], [x, y + 6]];
    add({ t: "tri", pts, fill: c });
    if (m.label) {
      const ty = m.side === "ABOVE" ? y - 34 : y + 20, w = textWidth(m.label, 2) + 8;
      add({ t: "rect", x: x - w / 2, y: ty - 3, w, h: 20, fill: THEME.bg, a: 0.8 });
      add({ t: "text", x, y: ty, s: m.label, c, scale: 2, anchor: "middle" });
    }
  }

  // ---- current price
  if (fin(p.price) && inY(p.price)) {
    add({ t: "line", x1: x0, y1: Y(p.price), x2: x1, y2: Y(p.price), c: THEME.priceBg, w: 1, dash: [2, 4] });
    const s = fmtP(p.price);
    add({ t: "rect", x: x1 + 2, y: Y(p.price) - 11, w: axisW - 4, h: 22, fill: THEME.priceBg });
    add({ t: "text", x: x1 + 8, y: Y(p.price) - 7, s, c: "#ffffff", scale: 2 });
  }

  // ---- optional Engine 22 wave legend (top left): per live degree its wave, direction and status, in the degree colour
  const legend = (p.overlay?.legend || []).slice(0, 9);
  if (legend.length) {
    const lw = Math.max(...legend.map((r) => textWidth(r.s, 2))) + 16;
    add({ t: "rect", x: x0 + 4, y: yTop + 4, w: lw, h: legend.length * 18 + 8, fill: THEME.bg, a: 0.85 });
    legend.forEach((r, i) => add({ t: "text", x: x0 + 12, y: yTop + 9 + i * 18, s: r.s, c: r.c || THEME.text, scale: 2 }));
  }

  // ---- right labels (zones + levels), never overlapping, with a dark box behind
  for (const l of spreadLabels(rightLabels, 20, yTop + 4, yBot - 18)) {
    const w = textWidth(l.s, 2) + 12;
    add({ t: "rect", x: x1 - w - 4, y: l.y - 9, w, h: 18, fill: THEME.bg, a: 0.85 });
    add({ t: "rect", x: x1 - w - 4, y: l.y - 9, w, h: 18, stroke: l.c, fill: null });
    add({ t: "text", x: x1 - w + 2, y: l.y - 7, s: l.s, c: l.c, scale: 2 });
  }
  return { width: W, height: H, items: out };
}
