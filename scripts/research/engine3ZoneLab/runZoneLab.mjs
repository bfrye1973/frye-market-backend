#!/usr/bin/env node
// Zone Lab A1 — Node runner (research only). Scores rows and bars you already hold locally.
//   node scripts/research/engine3ZoneLab/runZoneLab.mjs --rows /tmp/zl_rows.json --bars /tmp/bars.csv --out /tmp/zl_result.json
// rows: JSON array of compact Replay rows (see browserRun.js zlExtract).
// bars: CSV "time,duration,open,high,low,close,volume" (bar start epoch s, duration s), ascending.
// Keep rows, bars and results OUTSIDE the repo (licensed data). Prints the summary only.
import fs from "node:fs";
import { buildScorecard } from "./zoneLab.core.js";

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith("--") ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
if (!args.rows || !args.bars) { console.error("need --rows and --bars"); process.exit(2); }
const rows = JSON.parse(fs.readFileSync(args.rows, "utf8"));
const bars = fs.readFileSync(args.bars, "utf8").trim().split("\n").filter((l) => /^\d/.test(l))
  .map((l) => { const [t, d, o, h, lo, c, v] = l.split(",").map(Number); return { t, d, o, h, l: lo, c, v }; });
const sc = buildScorecard(rows, bars);
if (args.out) fs.writeFileSync(args.out, JSON.stringify(sc, null, 2));
console.log(JSON.stringify(sc.summary, null, 2));
