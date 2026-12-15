#!/usr/bin/env node
// Engine 4 shadow — daily scorecard (research only). Reads the day's shadow log and the ES 1m bar archive from the server
// and scores every shadow GO next to Engine 4 v8's own first confirmation in the same visit:
//   where in the zone (points from the midline), minutes earlier / later than v8, points at +10 / +30 / +60 min in the GO's
//   direction, best and worst point in 60 min, and whether it was right (+4 pts before -4 pts).
//
//   node scripts/engine4ShadowReport.mjs --date 2026-12-15 [--base https://frye-market-backend-1.onrender.com] [--json]
//
// Event days (FOMC / CPI) are not excluded here: pass --event to mark the day; the scorecard keeps it apart.

import { scoreDay } from "../logic/engine4/shadow/score.js";

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const date = arg("date");
const base = arg("base", "https://frye-market-backend-1.onrender.com");
if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) { console.error("--date YYYY-MM-DD required"); process.exit(2); }

const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`); return r.json(); };
const log = await getJson(`${base}/live/engine4-shadow/history?date=${date}`);
if (!log.ok) { console.log(JSON.stringify({ date, ok: false, reason: log.reason })); process.exit(0); }
const bars = (await getJson(`${base}/api/v1/es-bar-archive?tf=1m&from=${date}&to=${date}`)).bars ?? [];
const out = scoreDay({ date, lines: log.lines, bars1m: bars, eventDay: process.argv.includes("--event") });

if (process.argv.includes("--json")) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }
console.log(`Engine 4 shadow — ${date}${out.eventDay ? " (EVENT DAY: kept apart)" : ""}`);
console.log(`Zone visits: ${out.visits.length} · shadow GOs: ${out.summary.shadowGos} · v8 confirmations: ${out.summary.v8Confirms}`);
for (const v of out.visits) {
  console.log(`\nVisit ${v.visitKey}`);
  for (const g of v.gos) {
    console.log(`  Shadow ${g.side} at ${g.timeAz} @ ${g.price} (${g.pointsFromMid >= 0 ? "+" : ""}${g.pointsFromMid} from mid, ${g.where}) via ${g.triggers.join("+")}` +
      ` | +10m ${g.after10 ?? "n/a"} · +30m ${g.after30 ?? "n/a"} · +60m ${g.after60 ?? "n/a"} · best ${g.best60 ?? "n/a"} · worst ${g.worst60 ?? "n/a"} · ${g.result}` +
      (g.vsV8Min === null ? " · v8 never confirmed this side" : ` · ${Math.abs(g.vsV8Min)} min ${g.vsV8Min < 0 ? "before" : "after"} v8`));
  }
  for (const c of v.v8) console.log(`  v8 ${c.side} at ${c.timeAz} @ ${c.price} (${c.pointsFromMid >= 0 ? "+" : ""}${c.pointsFromMid} from mid) | +30m ${c.after30 ?? "n/a"} · ${c.result}`);
  if (!v.gos.length && !v.v8.length) console.log(`  no GO · last read ${v.lastRead} · why not: ${v.whyNot}`);
}
