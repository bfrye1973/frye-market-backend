#!/usr/bin/env node
// NEW Engine 3 replay runner — research only. Bars come from the ES bar archive (read-only) or a file; owner zones from
// the zones file (read-only). Writes nothing to the repo (never commit bars or per-trade rows: licensed data).
//   node scripts/research/engine3Next/runReplay.mjs --from 2026-11-30 --to 2026-12-10 [--bars1m f.json] [--rows out.json]
import fs from "node:fs";
import { replay, summarize, parseZones, BREAK_MODES } from "./replayNext.core.js";

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const BACKEND = "https://frye-market-backend-1.onrender.com";
const raw5m = arg("--bars5m") ? JSON.parse(fs.readFileSync(arg("--bars5m"), "utf8")) : null;
const raw = raw5m ? null : arg("--bars1m") ? JSON.parse(fs.readFileSync(arg("--bars1m"), "utf8"))
  : await (await fetch(`${BACKEND}/api/v1/es-bar-archive?tf=1m&from=${arg("--from")}&to=${arg("--to")}`)).json();
const zones = parseZones(fs.readFileSync(new URL("../../../services/core/data/es-smz-manual-zones.txt", import.meta.url), "utf8"));
const all = {};
for (const mode of BREAK_MODES) {
  const rows = replay(raw, zones, { breakConfirm: mode, raw5m });
  all[mode] = { summary: summarize(rows), rows };
  console.log(`\n=== break ${mode}: ${rows.length} GOs ===`);
  console.table(all[mode].summary);
}
if (arg("--rows")) fs.writeFileSync(arg("--rows"), JSON.stringify(all, null, 1));
