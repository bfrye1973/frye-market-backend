// Engine 3 WAVE CHARTS — lays out one chart. PURE. Same drawing pieces as Engine 3's pictures (renderPng / renderSvg draw them),
// own layout: every label sits in its own column right of the candles, and wave marks are pushed clear of the candles.

import { textWidth } from "../picture/font5x7.js";
import { THEME, spreadLabels } from "../picture/chartModel.js";
import { sessionStartMs, TF_MS } from "../picture/candles.js";
import { SIZE } from "./config.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const fmt = (x) => (x % 1 === 0 ? String(x) : x.toFixed(2).replace(/0$/, ""));
const AZ = 7 * 3600e3;
const hhmm = (ms) => new Date(ms - AZ).toISOString().slice(11, 16);
/** Trading day name of a session: the date it closes on ("MON 21 DEC" for the session that opens Sunday). */
const dayName = (sessionMs) => { const s = new Date(sessionMs + 20 * 3600e3 - AZ).toUTCString(); return `${s.slice(0, 3)} ${s.slice(5, 11)}`.toUpperCase(); };

function niceStep(range, n = 9) {
  const raw = range / n, mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * mag) return m * mag;
  return 10 * mag;
}
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * @param {object} p {title, tf, candles (oldest first, last may be forming), zones, levels:[{price,kind,label}], waves (wavesFromCards), price, contract, asOfMs, notes:[]}
 */
export function buildWaveChart(p) {
  const { width: W, height: H } = SIZE;
  const items = [];
  const add = (x) => items.push(x);
  const text = (x, y, s, c, scale = 2, anchor = "start") => add({ t: "text", x, y, s, c, scale, anchor });
  add({ t: "rect", x: 0, y: 0, w: W, h: H, fill: THEME.bg });
  text(10, 10, `${p.contract || "ES"} · ${p.title} · ${new Date(p.asOfMs - AZ).toISOString().slice(0, 16).replace("T", " ")} AZ`, THEME.text, 3);

  const cs = p.candles;
  if (!cs.length) { text(W / 2, H / 2, "NO CANDLES", THEME.text, 3, "middle"); return { width: W, height: H, items }; }

  // ---- wave list under the title (never on the candles)
  let y = 40;
  if (p.waves.status !== "OK") { text(10, y, `NO WAVE COUNT DRAWN: ${p.waves.reason}`, "#facc15"); y += 20; }
  for (const d of p.waves.degrees) {
    const s = d.waves.map((w) => (w.running ? `${w.mark} ${w.direction ?? ""} RUNNING FROM ${fmt(w.from.price)}` : `${w.mark} ${fmt(w.from.price)}→${fmt(w.to.price)}`)).join("  |  ");
    text(10, y, `${d.name}${d.dead ? " (COUNT DEAD)" : ""}: ${s}`, d.color); y += 20;
  }
  for (const n of p.notes || []) { text(10, y, n, "#facc15"); y += 20; }

  // ---- layout: candles | label column | price axis
  const x0 = 10, axisX = W - 82, yTop = y + 8, yBot = H - 34;
  const priceFinite = fin(p.price) ? [p.price] : [];
  let lo = Math.min(...cs.map((c) => c.low), ...priceFinite), hi = Math.max(...cs.map((c) => c.high), ...priceFinite);
  const zones = p.zones.filter((z) => z.high >= lo && z.low <= hi);
  for (const z of zones) { lo = Math.min(lo, z.low); hi = Math.max(hi, z.high); }
  // Empty room above and below the prices, so stacked wave marks stay next to their own wave.
  const perPx = (hi - lo || 4) / (yBot - yTop - 150);
  lo -= perPx * 60; hi += perPx * 90;
  const compact = zones.length > 4; // many zones: one label per zone, on its midline
  const COLOR = { SELL: THEME.sell, BUY: THEME.buy, POC: THEME.poc };
  const levels = p.levels.filter((l) => COLOR[l.kind] && fin(l.price) && l.price >= lo && l.price <= hi);
  const zoneLabel = (z) => `${fmt(z.low)}-${fmt(z.high)} MID ${fmt(z.midline)}`;
  // The label column is as wide as its longest label, so none is cut off.
  const labelW = Math.max(150, ...levels.map((l) => textWidth(l.label, 2)), ...(compact ? zones.map((z) => textWidth(zoneLabel(z), 2)) : [])) + 30;
  const plotR = axisX - labelW;
  const Y = (v) => yTop + ((hi - v) / (hi - lo)) * (yBot - yTop);
  const inY = (v) => fin(v) && v >= lo && v <= hi;
  const slot = (plotR - x0 - 14) / cs.length;
  const X = (i) => x0 + (i + 0.5) * slot;

  // ---- grid, price axis, time axis (closed hours take no space)
  const step = niceStep(hi - lo);
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    add({ t: "line", x1: x0, y1: Y(v), x2: plotR, y2: Y(v), c: THEME.grid, w: 1 });
    if (!inY(p.price) || Math.abs(Y(v) - Y(p.price)) > 18) text(axisX + 6, Y(v) - 7, fmt(v), THEME.axis);
  }
  let lastX = -1e9;
  cs.forEach((c, i) => {
    const s = sessionStartMs(c.startMs), newDay = i === 0 || s !== sessionStartMs(cs[i - 1].startMs);
    const hour = p.tf === "10m" && c.startMs % (3 * 3600e3) === 0;
    if (!newDay && !hour) return;
    const label = newDay && i > 0 ? dayName(s) : p.tf === "10m" ? hhmm(c.startMs) : dayName(s);
    const w = textWidth(label, 2), cx = Math.max(x0 + w / 2, X(i));
    if (cx - w / 2 < lastX + 14 || cx + w / 2 > plotR) return;
    lastX = cx + w / 2;
    add({ t: "line", x1: X(i) - slot / 2, y1: yTop, x2: X(i) - slot / 2, y2: yBot, c: THEME.grid, w: 1 });
    text(cx, yBot + 10, label, THEME.axis, 2, "middle");
  });

  // ---- zones and liquidity lines; their labels go in the column
  const labels = [];
  for (const z of zones) {
    add({ t: "rect", x: x0, y: Y(z.high), w: plotR - x0, h: Y(z.low) - Y(z.high), fill: THEME.zone, a: 0.14 });
    for (const v of [z.high, z.low]) add({ t: "line", x1: x0, y1: Y(v), x2: plotR, y2: Y(v), c: THEME.zoneLine, w: 1 });
    if (compact) labels.push({ at: Y(z.midline), y: Y(z.midline), s: zoneLabel(z), c: THEME.mid });
    else {
      labels.push({ at: Y(z.high), y: Y(z.high), s: `${fmt(z.high)} TOP`, c: THEME.zoneLine }, { at: Y(z.midline), y: Y(z.midline), s: `${fmt(z.midline)} MID`, c: THEME.mid },
        { at: Y(z.low), y: Y(z.low), s: `${fmt(z.low)} BOTTOM`, c: THEME.zoneLine });
    }
  }
  for (const l of levels) {
    add({ t: "line", x1: x0, y1: Y(l.price), x2: plotR, y2: Y(l.price), c: COLOR[l.kind], w: l.kind === "POC" ? 1 : 2, a: 0.85 });
    labels.push({ at: Y(l.price), y: Y(l.price), s: l.label, c: COLOR[l.kind] });
  }
  // Midlines last, dashed, so a level at the same price never hides one.
  for (const z of zones) add({ t: "line", x1: x0, y1: Y(z.midline), x2: plotR, y2: Y(z.midline), c: THEME.mid, w: 2, dash: [10, 8] });

  // ---- candles
  const bw = Math.max(1, Math.min(slot * 0.7, 14));
  cs.forEach((c, i) => {
    const col = c.close >= c.open ? THEME.up : THEME.down, a = c.forming ? 0.5 : 1, x = X(i);
    add({ t: "line", x1: x, y1: Y(c.high), x2: x, y2: Y(c.low), c: col, w: 1, a });
    const top = Y(Math.max(c.open, c.close));
    add({ t: "rect", x: x - bw / 2, y: top, w: bw, h: Math.max(1, Y(Math.min(c.open, c.close)) - top), fill: col, a });
  });

  // ---- wave count: lines between published points, a mark at each published end
  const step0 = TF_MS[p.tf], first = cs[0].startMs, end = cs.at(-1);
  const idx = (ms) => { let i = -1; while (i + 1 < cs.length && cs[i + 1].startMs <= ms) i += 1; return i; };
  const marks = [];
  for (const d of p.waves.degrees) {
    for (const w of d.waves) {
      // A running wave has no published end: dashed to the last close, and only when price is on the wave's side of its start.
      const goal = w.to ?? (fin(p.price) && ((w.direction === "UP" && p.price > w.from.price) || (w.direction === "DOWN" && p.price < w.from.price)) ? { ms: end.startMs, price: p.price } : null);
      if (!goal || goal.ms < first) continue;
      let a = [X(idx(w.from.ms)), Y(w.from.price)];
      if (w.from.ms < first) { // starts left of the chart: enter at the left edge, on the straight line between the two points
        const f = (first - w.from.ms) / (goal.ms - w.from.ms || 1);
        a = [x0, Y(w.from.price + (goal.price - w.from.price) * f)];
      }
      const b = [X(idx(goal.ms)), Y(goal.price)];
      if (a[1] >= yTop && a[1] <= yBot) add({ t: "line", x1: a[0], y1: a[1], x2: b[0], y2: b[1], c: d.color, w: d.width, a: 0.75, dash: w.to ? null : [8, 7] });
      if (w.to) marks.push({ x: b[0], y: b[1], up: w.direction === "UP", s: `${d.name} ${w.mark}`, c: d.color });
      else marks.push({ x: b[0], y: null, up: w.direction === "UP", s: `${d.name} ${w.mark}?`, c: d.color });
    }
  }
  // Prices are in the wave list above; a "?" means the wave is still running.
  const placed = [];
  for (const m of marks) {
    const s = m.s, w = textWidth(s, 2) + 10, h = 20;
    // Nearest free spot: clear of the candles under it, inside the chart, on no other mark. Tries straight above / below first,
    // then a little left and right; never far from its own wave.
    let box = null;
    for (let n = 0; n < 5 && !box; n += 1) {
      const shift = (n % 2 ? -1 : 1) * Math.ceil(n / 2) * (w / 2 + 4);
      const x = Math.max(x0, Math.min(plotR - w, m.x - w / 2 + shift));
      const under = cs.filter((c, i) => X(i) >= x - slot && X(i) <= x + w + slot);
      const b = { x, y: m.up ? Math.min(...under.map((c) => Y(c.high))) - h - 12 : Math.max(...under.map((c) => Y(c.low))) + 12, w, h };
      while (placed.some((q) => overlaps(b, q))) b.y += m.up ? -(h + 2) : h + 2;
      if (b.y >= yTop && b.y <= yBot - h) box = b;
    }
    if (!box) continue; // no free spot: the wave list above the chart still has it
    placed.push(box);
    if (m.y !== null) add({ t: "line", x1: m.x, y1: m.y, x2: Math.max(box.x, Math.min(box.x + w, m.x)), y2: m.up ? box.y + h : box.y, c: m.c, w: 1 });
    add({ t: "rect", x: box.x, y: box.y, w, h, fill: THEME.bg, a: 0.92 });
    add({ t: "rect", x: box.x, y: box.y, w, h, stroke: m.c, fill: null });
    text(box.x + 5, box.y + 4, s, m.c);
  }

  // ---- label column, spread so nothing overlaps, each tied to its line
  for (const l of spreadLabels(labels, 21, yTop + 10, yBot - 10)) {
    add({ t: "line", x1: plotR, y1: l.at, x2: plotR + 14, y2: l.y, c: l.c, w: 1 });
    text(plotR + 18, l.y - 7, l.s, l.c);
  }
  // ---- current price
  if (inY(p.price)) {
    add({ t: "line", x1: x0, y1: Y(p.price), x2: plotR, y2: Y(p.price), c: "#ffffff", w: 1, dash: [2, 5] });
    add({ t: "rect", x: axisX, y: Y(p.price) - 11, w: 82, h: 22, fill: "#ffffff" });
    text(axisX + 6, Y(p.price) - 7, fmt(p.price), "#000000");
  }
  return { width: W, height: H, items, placed, markCount: marks.length, plotRight: plotR, stepMs: step0 };
}
