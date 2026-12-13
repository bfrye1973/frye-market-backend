#!/usr/bin/env node
// Engine 3 READER — read a zone at any past time (rebuild plan step 2: does the reader see what Brian sees?).
// Research only. Reads bars from the live backend (read-only) or from files.
//
//   node scripts/research/engine3Reader/readAt.mjs --low 7186 --high 7226 --at 2026-12-10T15:04:32Z
//   node scripts/research/engine3Reader/readAt.mjs --low 7186 --high 7226 --at ... --bars1m a.json --bars5m b.json --bars10m c.json
import fs from "node:fs";
import { readZone } from "../../../services/core/logic/engine3/reader/readZone.js";

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const BACKEND = "https://frye-market-backend-1.onrender.com";
const low = Number(arg("--low")), high = Number(arg("--high")), now = Date.parse(arg("--at") ?? "");
if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(now)) {
  console.error("usage: --low <zone low> --high <zone high> --at <ISO time> [--bars1m f --bars5m f --bars10m f] [--json]");
  process.exit(2);
}
async function bars(tf) {
  const f = arg(`--bars${tf}`);
  const d = f ? JSON.parse(fs.readFileSync(f, "utf8")) : await (await fetch(`${BACKEND}/api/v1/futures/ohlc?symbol=ES&timeframe=${tf}&limit=5000`)).json();
  return Array.isArray(d) ? d : d.bars ?? [];
}
const [b1, b5, b10] = await Promise.all([bars("1m"), bars("5m"), bars("10m")]);
const r = readZone({ zone: { low, high }, bars1m: b1, bars5m: b5, bars10m: b10, now });
if (process.argv.includes("--json")) console.log(JSON.stringify(r, null, 1));
else { console.log(`Engine 3 reader at ${new Date(now).toISOString()} — zone ${low}-${high}`); for (const l of r.story) console.log("  " + l); }
