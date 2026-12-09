// Gear Coach — case study: Strategy 1 PAPER LONG Dec 9 2026 (owner request Dec 9 10:31 AZ). RESEARCH ONLY.
//
// Point in time, completed bars only: at every 10m close from 22:00 AZ Dec 8 it rebuilds the 10m/30m/1H/4H/EOD
// lights with the live formulas (meterLights.core.js, function bodies identical to main
// services/core/logic/futuresMeter/esMarketMeterCore.js), the master score + gear, and the intraday gears
// G2 (10m 50 / 30m 50), G3 (10m 60 / 30m 40), G5 (10m 50 / 30m 30 / 1H 20) on master bands (set A).
// Reads cached bars only (never committed): <cache>/raw/live_{1m,10m,30m,1h,4h,1d}.json, trade.json.
// Prints JSON (--json) or markdown tables.
//
// Usage: node scripts/research/engine28GearCoach/caseDec09Long.mjs [--cache /tmp/gc-case09] [--core PATH] [--json]
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CANDIDATES, BAND_SETS, gearIndex, gearName, blendScore, completeAt, LIGHT_LIMIT } from "./intradayGear.core.js";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CACHE = arg("--cache", "/tmp/gc-case09");
const CORE = arg("--core", null);
const core = CORE ? await import(pathToFileURL(path.resolve(CORE)).href) : await import("./meterLights.core.js");
const { computeTimeframeMeter, weightedMaster } = core;

const raw = (f) => JSON.parse(fs.readFileSync(path.join(CACHE, "raw", f), "utf8"));
const barsOf = (b) => (Array.isArray(b) ? b : b?.bars || []).map((x) => ({ time: Number(x.time), open: Number(x.open), high: Number(x.high), low: Number(x.low), close: Number(x.close), volume: Number(x.volume || 0) }));
const NOW = Math.floor(Date.now() / 1000);
const TFS = ["10m", "30m", "1h", "4h", "1d"];
const bars = Object.fromEntries(TFS.map((tf) => [tf, barsOf(raw(`live_${tf}.json`)).sort((a, b) => a.time - b.time)]));
const one = barsOf(raw("live_1m.json")).filter((b) => b.time + 60 <= NOW).sort((a, b) => a.time - b.time);

const FROM = Date.parse("2026-12-09T05:00:00Z") / 1000; // 22:00 AZ Dec 8
const lastClose = Math.max(...bars["10m"].filter((b) => b.time + 600 <= NOW).map((b) => b.time + 600));
const fmt = (sec) => new Date((sec - 7 * 3600) * 1000).toISOString().slice(11, 16);
const pick = Object.fromEntries(["G2", "G3", "G5"].map((id) => [id, CANDIDATES.find((c) => c.id === id)]));
const A = BAND_SETS.A;

// ---------- point-in-time grid ----------
const rows = [];
const close10 = new Map(bars["10m"].map((b) => [b.time + 600, b.close]));
for (let t = FROM; t <= lastClose; t += 600) {
  if (!close10.has(t)) continue;
  const lights = {};
  for (const tf of TFS) {
    const done = bars[tf].filter((b) => completeAt(tf, b.time) <= t);
    const l = computeTimeframeMeter(tf, done.slice(-LIGHT_LIMIT));
    lights[tf] = l.ok ? { score: Number(l.score), state: l.state } : { score: null, state: "-" };
  }
  const master = weightedMaster(lights);
  const r = { t, az: fmt(t), close: close10.get(t), lights, master, masterGear: gearIndex(master, A) };
  for (const [id, c] of Object.entries(pick)) { const s = blendScore(lights, c.weights); r[id] = { score: s, gear: gearIndex(s, A) }; }
  r.l10Gear = gearIndex(lights["10m"].score, A);
  r.l30Gear = gearIndex(lights["30m"].score, A);
  rows.push(r);
}

// ---------- trade ----------
const tr = raw("trade.json").trade;
const entrySec = Math.floor(Date.parse(tr.entry.time) / 1000);
const exits = (tr.events || []).filter((e) => Number(e.qtyClosed) > 0).map((e) => ({ ev: e.eventType, price: Number(e.price), qty: Number(e.qtyClosed), sec: Math.floor(Date.parse(e.ts) / 1000) }));
const p1 = exits[0];
const finalSec = Math.max(...exits.map((e) => e.sec));
const at = (sec) => { let r = null; for (const x of rows) { if (x.t <= sec) r = x; else break; } return r; };

// First 10m close at/after entry where a series reaches gear >= g (point in time), minutes vs each exit.
const series = {
  G2: (r) => r.G2.gear, G3: (r) => r.G3.gear, G5: (r) => r.G5.gear, "10m light": (r) => r.l10Gear, "30m light": (r) => r.l30Gear, Master: (r) => r.masterGear,
};
const inTrade = rows.filter((r) => r.t > entrySec);
const firstHits = {};
for (const [name, f] of Object.entries(series)) {
  firstHits[name] = {};
  for (const g of [3, 4, 5]) {
    const hit = inTrade.find((r) => r.t <= Math.max(finalSec + 7200, 0) && f(r) !== null && f(r) >= g);
    firstHits[name][gearName(g)] = hit ? { t: hit.t, az: hit.az, price: hit.close, vsP1: (hit.t - p1.sec) / 60, vsFinal: (hit.t - finalSec) / 60 } : null;
  }
  const peak = inTrade.filter((r) => r.t <= finalSec + 7200).reduce((m, r) => (f(r) !== null && (m === null || f(r) > f(m)) ? r : m), null);
  firstHits[name].peak = peak ? { gear: gearName(f(peak)), az: peak.az } : null;
}

// ---------- after the final exit ----------
const after = {};
const exitPx = exits[exits.length - 1].price;
for (const m of [30, 60, 120]) {
  const w = one.filter((b) => b.time >= finalSec - (finalSec % 60) && b.time < finalSec + m * 60);
  const end = finalSec + m * 60;
  const hi = Math.max(...w.map((b) => b.high));
  const lo = Math.min(...w.map((b) => b.low));
  const loBar = w.find((b) => b.low === lo);
  after[m] = { complete: end <= NOW, high: hi, low: lo, dropFromExit: exitPx - lo, lowAz: loBar ? fmt(loBar.time) : null, bars: w.length };
}
// G2 / master after the final exit: first down-shift and first step below the gear held at the exit.
const g2Exit = at(finalSec);
const post = rows.filter((r) => r.t > finalSec);
let prevG = g2Exit?.G2.gear ?? null;
let g2Down = null;
for (const r of post) { if (r.G2.gear !== null && prevG !== null && r.G2.gear < prevG) { g2Down = r; break; } prevG = r.G2.gear; }
const g2PeakRow = rows.filter((r) => r.t > entrySec && r.t <= finalSec + 3600).reduce((m, r) => (m === null || r.G2.score > m.G2.score ? r : m), null);
let g2FirstDownAfterPeak = null;
{ let pg = g2PeakRow.G2.gear; for (const r of rows.filter((x) => x.t > g2PeakRow.t)) { if (r.G2.gear < pg) { g2FirstDownAfterPeak = r; break; } pg = r.G2.gear; } }
// Time the drop first reached 10 / 15 / 20 / 30 points from the exit price (1m bars).
const dropTimes = {};
for (const d of [10, 15, 20, 30, 40]) { const b = one.find((x) => x.time >= finalSec - (finalSec % 60) && x.low <= exitPx - d); dropTimes[d] = b ? { az: fmt(b.time), minAfter: (b.time - finalSec) / 60 } : null; }
// Highest price after the final exit before the first 20-pt drop (did it go higher first?).
const firstHiAfter = Math.max(...one.filter((b) => b.time >= finalSec - (finalSec % 60) && (!dropTimes[20] || b.time <= finalSec + dropTimes[20].minAfter * 60)).map((b) => b.high));

// ---------- candidate exit rule: exit when G2 first reaches Bull X ----------
const sgn = tr.direction === "SHORT" ? -1 : 1;
const entryPx = Number(tr.entry.price);
const livePts = exits.reduce((a, e) => a + sgn * (e.price - entryPx) * e.qty, 0);
const rule = {};
for (const g of [3, 4, 5]) {
  const hit = inTrade.find((r) => r.t <= finalSec + 7200 && r.G2.gear !== null && r.G2.gear >= g);
  if (!hit) { rule[gearName(g)] = null; continue; }
  const allOut = sgn * (hit.close - entryPx) * 3;
  // Variant: P1 stays live; contracts still open at the signal leave at the signal 10m close.
  const runners = exits.reduce((a, e) => a + sgn * ((hit.t < e.sec && e !== p1 ? hit.close : e.price) - entryPx) * e.qty, 0);
  rule[gearName(g)] = { az: hit.az, price: hit.close, allOutPts: allOut, p1PlusRunnersPts: runners };
}

// ---------- checks against the Gear Coach recorder (REBUILT records) ----------
const out = { asOf: fmt(lastClose), entry: { az: fmt(entrySec), price: entryPx }, exits: exits.map((e) => ({ ...e, az: fmt(e.sec) })), livePts, rows, firstHits, after, dropTimes, firstHiAfter, g2Exit: g2Exit && { az: g2Exit.az, gear: gearName(g2Exit.G2.gear), score: g2Exit.G2.score }, g2Down: g2Down && { az: g2Down.az, gear: gearName(g2Down.G2.gear), close: g2Down.close }, g2Peak: { az: g2PeakRow.az, score: g2PeakRow.G2.score, gear: gearName(g2PeakRow.G2.gear) }, g2FirstDownAfterPeak: g2FirstDownAfterPeak && { az: g2FirstDownAfterPeak.az, gear: gearName(g2FirstDownAfterPeak.G2.gear), close: g2FirstDownAfterPeak.close }, rule };
if (args.includes("--json")) { console.log(JSON.stringify(out)); process.exit(0); }

const f1 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? "-" : (Math.round(x * 10) / 10).toString());
const L = [];
const P = (s = "") => L.push(s);
const st = (l) => `${f1(l.score)} ${l.state}`;
P(`### Timeline (every 10m close, AZ)`);
P("");
P("| AZ | 10m close | 10m light | 30m light | 1H light | Master | Gear | G2 | G3 | G5 | Note |");
P("|---|---|---|---|---|---|---|---|---|---|---|");
const marks = new Map([[at(entrySec).t, "ENTRY 7227 (00:11)"], ...exits.map((e) => [at(e.sec).t, `${e.ev} ${e.price} (${fmt(e.sec)})`])]);
for (const r of rows) {
  const g = (x) => `${f1(x.score)} ${gearName(x.gear)}`;
  P(`| ${r.az} | ${r.close} | ${st(r.lights["10m"])} | ${st(r.lights["30m"])} | ${st(r.lights["1h"])} | ${f1(r.master)} | ${gearName(r.masterGear)} | ${g(r.G2)} | ${g(r.G3)} | ${g(r.G5)} | ${marks.get(r.t) || ""} |`);
}
P("");
P("Each row is the reading as known at that 10m close (completed bars only). A trade event is marked on the last close at or before it.");
console.log(L.join("\n"));
console.error(JSON.stringify({ firstHits, after, dropTimes, firstHiAfter, g2Exit: out.g2Exit, g2Down: out.g2Down, g2Peak: out.g2Peak, g2FirstDownAfterPeak: out.g2FirstDownAfterPeak, rule, livePts }, null, 1));
