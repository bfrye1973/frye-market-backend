#!/usr/bin/env node
// Engine 22 E8 (owner 12/22 12:22 AZ "Grade every call after the close, turn repeated misses into lessons"): grade the bot-driven card
// calls (append-only log on the server disk) on closed 10m bars and print the grades + the repeat lessons. For the Learner / Recorder.
// RESEARCH ONLY. Never says buy or sell; never changes a card. Rule sheet docs/engine22/BOT_DRIVES_CARDS_RULE_SHEET.md §7.
// Usage: node services/core/scripts/engine22BotCardsScorecard.js --dir <engine22-bot-cards dir> --bars <bars.json> [--degree submicro] [--json]
// --bars: closed 10m bars in the Engine 22 levels' contract (a JSON list {time|t, high|h, low|l, close|c}). Keep raw bars OUT of the repo.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { dailyGradeV1 } from "../logic/engine22/lanes/botDrivesCardsV1.js";

const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const dir = opt("--dir", process.env.ENGINE22_BOT_CARDS_DIR || "/var/data/replay/engine22-bot-cards");
const degree = opt("--degree", "submicro");
const barsPath = opt("--bars");
if (!barsPath) { console.error("--bars is required"); process.exit(2); }
const toMs = (v) => (typeof v === "number" ? (v < 1e11 ? v * 1000 : v) : Date.parse(v));
const rawBars = JSON.parse(readFileSync(barsPath, "utf8"));
const bars = (Array.isArray(rawBars) ? rawBars : rawBars?.bars ?? []).map((b) => ({ t: toMs(b.time ?? b.t), h: Number(b.high ?? b.h), l: Number(b.low ?? b.l), c: Number(b.close ?? b.c) }))
  .filter((b) => Number.isFinite(b.t) && Number.isFinite(b.c));
const files = readdirSync(dir).filter((f) => /^calls-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort();
const history = [];
const out = [];
for (const f of files) {
  const day = f.slice(6, 16);
  const records = readFileSync(path.join(dir, f), "utf8").split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const g = dailyGradeV1({ day, records, bars, endMs: Date.now(), history, degree });
  history.push({ day, items: g.items });
  out.push(g);
}
if (args.includes("--json")) console.log(JSON.stringify(out, null, 1));
else for (const g of out) console.log(g.note);
