#!/usr/bin/env node
// Engine 22 WAVE COACH: grade logged Wave Reader reads at +10 / +30 / +60 min and print (or write) SCORECARD.md.
// RESEARCH ONLY. NOT CALIBRATED. Never says buy or sell; never touches Engine 6 or the cards.
//
// Usage:
//   node services/core/scripts/engine22WaveReaderScorecard.js --reads <dir or .jsonl> --bars <file.json> [--out docs/engine22/wavereader/SCORECARD.md] [--json]
// --reads  the Wave Reader log (default $ENGINE22_WAVE_READER_DIR or /var/data/replay/engine22/wave-reader): one JSONL per AZ day.
// --bars   closed 10m bars: a JSON list {time|t, high|h, low|l, close|c} (e.g. /api/v1/futures/ohlc?symbol=ES&timeframe=10m)
//          or a wave-read-inputs response (bars.tenMinute). Keep raw bars OUT of the repo; only the summary goes in SCORECARD.md.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gradeReadV1, mistakeKindsV1, scorecardMarkdownV1 } from "../logic/engine22/waveReader/gradeReadsV1.js";

const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const readsPath = opt("--reads", process.env.ENGINE22_WAVE_READER_DIR || "/var/data/replay/engine22/wave-reader");
const barsPath = opt("--bars");
if (!barsPath) { console.error("--bars is required"); process.exit(2); }

const files = statSync(readsPath).isDirectory() ? readdirSync(readsPath).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().map((f) => path.join(readsPath, f)) : [readsPath];
const recs = files.flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean));
const rawBars = JSON.parse(readFileSync(barsPath, "utf8"));
const list = Array.isArray(rawBars) ? rawBars : rawBars?.bars?.tenMinute ?? rawBars?.bars ?? [];
const toMs = (v) => (typeof v === "number" ? (v < 1e11 ? v * 1000 : v) : Date.parse(v));
const bars = list.map((b) => ({ t: toMs(b.time ?? b.t), h: Number(b.high ?? b.h), l: Number(b.low ?? b.l), c: Number(b.close ?? b.c) })).filter((b) => Number.isFinite(b.t) && Number.isFinite(b.c));
const items = recs.map((rec) => { const grade = gradeReadV1(rec, bars); return { rec, grade, kinds: mistakeKindsV1(rec, grade) }; });
const md = scorecardMarkdownV1(items);
if (args.includes("--json")) console.log(JSON.stringify(items.map(({ rec, grade, kinds }) => ({ id: rec.id, grade, kinds })), null, 1));
if (opt("--out")) writeFileSync(opt("--out"), md); else console.log(md);
