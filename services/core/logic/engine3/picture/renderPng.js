// Engine 3 PICTURE — draws a chart model as a PNG with plain JavaScript (zlib from Node, no native packages).
// This is the picture the AI Chart Reader looks at. Pure apart from Node's built-in zlib.

import zlib from "node:zlib";
import { glyph, GLYPH_ADVANCE, GLYPH_H, textWidth } from "./font5x7.js";

const hex = (c) => {
  const s = String(c || "#000000").replace("#", "");
  const f = s.length === 3 ? s.split("").map((x) => x + x).join("") : s;
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
};

class Canvas {
  constructor(w, h) { this.w = w; this.h = h; this.px = new Uint8Array(w * h * 3); }
  plot(x, y, rgb, a = 1) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3, p = this.px;
    if (a >= 1) { p[i] = rgb[0]; p[i + 1] = rgb[1]; p[i + 2] = rgb[2]; return; }
    p[i] = p[i] + (rgb[0] - p[i]) * a; p[i + 1] = p[i + 1] + (rgb[1] - p[i + 1]) * a; p[i + 2] = p[i + 2] + (rgb[2] - p[i + 2]) * a;
  }
  rect(x, y, w, h, rgb, a = 1) {
    const xa = Math.max(0, Math.round(x)), ya = Math.max(0, Math.round(y));
    const xb = Math.min(this.w, Math.round(x + w)), yb = Math.min(this.h, Math.round(y + h));
    for (let yy = ya; yy < yb; yy += 1) for (let xx = xa; xx < xb; xx += 1) this.plot(xx, yy, rgb, a);
  }
  line(x1, y1, x2, y2, rgb, width = 1, a = 1, dash = null) {
    const dx = x2 - x1, dy = y2 - y1, len = Math.max(Math.abs(dx), Math.abs(dy), 1);
    const half = Math.max(0, Math.round(width) - 1) / 2;
    const period = dash ? dash[0] + dash[1] : 0;
    const vertical = Math.abs(dy) > Math.abs(dx);
    for (let i = 0; i <= len; i += 1) {
      if (dash && (i % period) >= dash[0]) continue;
      const x = x1 + (dx * i) / len, y = y1 + (dy * i) / len;
      for (let k = -Math.floor(half); k <= Math.ceil(half); k += 1) {
        if (vertical) this.plot(Math.round(x) + k, Math.round(y), rgb, a); else this.plot(Math.round(x), Math.round(y) + k, rgb, a);
      }
    }
  }
  tri(pts, rgb, a = 1) {
    const ys = pts.map((q) => q[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y += 1) {
      const xs = [];
      for (let i = 0; i < 3; i += 1) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % 3];
        if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
      if (xs.length >= 2) for (let x = Math.round(Math.min(...xs)); x <= Math.round(Math.max(...xs)); x += 1) this.plot(x, y, rgb, a);
    }
  }
  text(x, y, s, rgb, scale = 2, anchor = "start", a = 1) {
    const str = String(s).toUpperCase();
    let cx = anchor === "middle" ? x - textWidth(str, scale) / 2 : anchor === "end" ? x - textWidth(str, scale) : x;
    cx = Math.round(cx); const cy = Math.round(y);
    for (const ch of str) {
      const g = glyph(ch);
      for (let r = 0; r < GLYPH_H; r += 1) for (let c = 0; c < 5; c += 1) {
        if (g[r][c] === "#") for (let i = 0; i < scale; i += 1) for (let j = 0; j < scale; j += 1) this.plot(cx + c * scale + i, cy + r * scale + j, rgb, a);
      }
      cx += GLYPH_ADVANCE * scale;
    }
  }
}

// ---- PNG encoding (RGB, 8-bit)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) { raw[y * (w * 3 + 1)] = 0; rgb.subarray(y * w * 3, (y + 1) * w * 3).forEach((v, i) => { raw[y * (w * 3 + 1) + 1 + i] = v; }); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Chart model -> PNG Buffer. */
export function renderPng(model) {
  const cv = new Canvas(model.width, model.height);
  for (const it of model.items) {
    const a = it.a ?? 1;
    if (it.t === "rect") {
      if (it.fill) cv.rect(it.x, it.y, it.w, it.h, hex(it.fill), a);
      if (it.stroke) {
        const c = hex(it.stroke);
        cv.line(it.x, it.y, it.x + it.w, it.y, c); cv.line(it.x, it.y + it.h, it.x + it.w, it.y + it.h, c);
        cv.line(it.x, it.y, it.x, it.y + it.h, c); cv.line(it.x + it.w, it.y, it.x + it.w, it.y + it.h, c);
      }
    } else if (it.t === "line") cv.line(it.x1, it.y1, it.x2, it.y2, hex(it.c), it.w || 1, a, it.dash);
    else if (it.t === "poly") for (let i = 1; i < it.pts.length; i += 1) cv.line(it.pts[i - 1][0], it.pts[i - 1][1], it.pts[i][0], it.pts[i][1], hex(it.c), it.w || 1, a);
    else if (it.t === "tri") cv.tri(it.pts, hex(it.fill), a);
    else if (it.t === "text") cv.text(it.x, it.y, it.s, hex(it.c), it.scale || 2, it.anchor, a);
  }
  return encodePng(model.width, model.height, cv.px);
}
