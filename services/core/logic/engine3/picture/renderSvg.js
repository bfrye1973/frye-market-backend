// Engine 3 PICTURE — draws a chart model as SVG (for the dashboard). Pure.

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (x) => Math.round(x * 10) / 10;

export function renderSvg(model) {
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${model.width}" height="${model.height}" viewBox="0 0 ${model.width} ${model.height}">`];
  for (const it of model.items) {
    const a = it.a !== undefined && it.a !== 1 ? ` opacity="${it.a}"` : "";
    if (it.t === "rect") {
      const fill = it.fill ? `fill="${it.fill}"` : `fill="none"`;
      const stroke = it.stroke ? ` stroke="${it.stroke}" stroke-width="1"` : "";
      parts.push(`<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(Math.max(0, it.w))}" height="${n(Math.max(0, it.h))}" ${fill}${stroke}${a}/>`);
    } else if (it.t === "line") {
      const dash = it.dash ? ` stroke-dasharray="${it.dash.join(" ")}"` : "";
      parts.push(`<line x1="${n(it.x1)}" y1="${n(it.y1)}" x2="${n(it.x2)}" y2="${n(it.y2)}" stroke="${it.c}" stroke-width="${it.w || 1}"${dash}${a}/>`);
    } else if (it.t === "poly") {
      parts.push(`<polyline points="${it.pts.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}" fill="none" stroke="${it.c}" stroke-width="${it.w || 1}"${a}/>`);
    } else if (it.t === "tri") {
      parts.push(`<polygon points="${it.pts.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}" fill="${it.fill}"${a}/>`);
    } else if (it.t === "text") {
      const size = (it.scale || 2) * 7;
      const anchor = it.anchor === "middle" ? "middle" : it.anchor === "end" ? "end" : "start";
      parts.push(`<text x="${n(it.x)}" y="${n(it.y + size)}" fill="${it.c}" font-family="DejaVu Sans Mono, Menlo, Consolas, monospace" font-size="${size}" text-anchor="${anchor}"${a}>${esc(String(it.s).toUpperCase())}</text>`);
    }
  }
  parts.push("</svg>");
  return parts.join("\n");
}
