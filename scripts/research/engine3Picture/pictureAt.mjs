#!/usr/bin/env node
// Engine 3 PICTURE — draw the Chart Reader's pictures and context for any moment (rebuild step 2 / golden set).
// Research only. Point-in-time: only bars that had closed by --at are used. Reads bars from the live backend (read-only)
// or from files. Writes PNG + SVG for each view, context.json and story.txt to --out (never commit them: licensed data).
//
//   node scripts/research/engine3Picture/pictureAt.mjs --at 2026-12-10T16:52:00Z --zones 7082-7130,7186-7226 --out /tmp/pic
//   ... --bars1m 1m.json --bars1h 1h.json --e18 record.json
import fs from "node:fs";
import path from "node:path";
import { makePictures } from "../../../services/core/logic/engine3/picture/makePictures.js";
import { renderPng } from "../../../services/core/logic/engine3/picture/renderPng.js";
import { renderSvg } from "../../../services/core/logic/engine3/picture/renderSvg.js";
import { readZone } from "../../../services/core/logic/engine3/reader/readZone.js";
import { zoneBufferPoints } from "../../../services/core/logic/engine3/v7/zoneBuffer.js";

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const BACKEND = "https://frye-market-backend-1.onrender.com";
const now = Date.parse(arg("--at") ?? "") || Date.now();
const outDir = arg("--out") || "/tmp/engine3-picture";
const zones = String(arg("--zones") || "").split(",").filter(Boolean).map((s) => {
  const [low, high] = s.split("-").map(Number);
  return { low, high, midline: (low + high) / 2, buffer: zoneBufferPoints(high - low) ?? 0 };
});
async function bars(tf, limit) {
  const f = arg(`--bars${tf}`);
  const d = f ? JSON.parse(fs.readFileSync(f, "utf8")) : await (await fetch(`${BACKEND}/api/v1/futures/ohlc?symbol=ES&timeframe=${tf}&limit=${limit}`)).json();
  return Array.isArray(d) ? d : d.bars ?? [];
}
const [b1, b1h] = await Promise.all([bars("1m", 5000), bars("1h", 400)]);
const engine18 = arg("--e18") ? JSON.parse(fs.readFileSync(arg("--e18"), "utf8")) : null;
const price = [...b1].filter((b) => (b.time > 1e12 ? b.time : b.time * 1000) + 60000 <= now).at(-1)?.close ?? null;
const zone = zones.find((z) => price >= z.low - z.buffer && price <= z.high + z.buffer) || null;
const reader = zone ? readZone({ zone, bars1m: b1, bars5m: [], bars10m: [], price, now }) : null;
const pics = makePictures({ bars1m: b1, barsByTf: { "1h": b1h }, now, price, zones, engine18, reader });
fs.mkdirSync(outDir, { recursive: true });
for (const [name, v] of Object.entries(pics.views)) {
  fs.writeFileSync(path.join(outDir, `${name}.png`), renderPng(v.model));
  fs.writeFileSync(path.join(outDir, `${name}.svg`), renderSvg(v.model));
}
const { views, ...rest } = pics;
fs.writeFileSync(path.join(outDir, "context.json"), JSON.stringify({ ...rest, reader }, null, 1));
const story = [`Engine 3 picture at ${new Date(now).toISOString()} (price ${price})`, "", "MARKET CONTEXT:", ...pics.context.story.map((l) => `- ${l}`)];
if (reader?.story) story.push("", `ZONE READER (${zone.low}-${zone.high}):`, ...reader.story.map((l) => `- ${l}`));
fs.writeFileSync(path.join(outDir, "story.txt"), story.join("\n") + "\n");
console.log(story.join("\n"));
console.log(`\nwrote ${Object.keys(views).map((n) => `${n}.png/.svg`).join(", ")}, context.json, story.txt -> ${outDir}`);
