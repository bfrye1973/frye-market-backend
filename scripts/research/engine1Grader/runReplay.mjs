#!/usr/bin/env node
// Engine 1 Grader — 6-year walk-forward replay of the Surveyor (owner approved Dec 5 2026 09:02 AZ).
// Research only, descriptive counts. Licensed data is read from local files and every output goes
// OUTSIDE the repository.
//
//   node scripts/research/engine1Grader/runReplay.mjs --bars1h /path/es_v2adj_1h.json \
//     --bars10m /path/ES_10m_2020_to_2026-12-04.csv --from 2021-01 --to 2026-11 --out /path/outside/repo \
//     [--seed 20261205] [--stop-pct-width 0.2] [--stop-pct-price 0.0025] [--basis ESZ6]
//
// - 1h bars: [{time (bar start, unix s), open, high, low, close, volume}] back-adjusted to the basis.
// - 10m CSV (Engine 11 history v2 export): timeUtc, raw OHLC, volume, sourceContract, sessionLabel,
//   adjustment, adjOpen/adjHigh/adjLow/adjClose. adj* prices are used; `adjustment` (points added to
//   raw prices) gives, at each survey time T, the traded contract's own prices: the Surveyor runs on
//   bars shifted by -adjustment(T) (so its round-100 rules see the real prices of that time), and its
//   zones are shifted back to the adjusted basis for the 10m measurement. A constant shift: no lookahead.
// - T = first 10m bar of the first CME session (sessionLabel) of each month. The survey reads only
//   1h bars closed by T. No 5m bars exist: the 5m (Engine 4) measure is absent; whole-zone midline
//   error uses 10m defended closes only.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { surveyAsOf, buildProfile, splitWindows, SURVEYOR_CONFIG } from "../engine1Surveyor/surveyor.core.js";
import { REPLAY_CONFIG, rng32, replayMonth, summarize, breakdown, widthBucket, lookLeftBucket, midlineAlternatives } from "./replay.core.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const a = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) a[argv[i].slice(2)] = argv[i + 1]?.startsWith("--") ? true : argv[++i];
if (!a.bars1h || !a.bars10m || !a.out) { console.error("need --bars1h FILE --bars10m CSV --out DIR"); process.exit(2); }
const out = path.resolve(a.out);
if (out === repo || out.startsWith(repo + path.sep)) { console.error("--out must be outside the repository (licensed data)"); process.exit(2); }
const cfg = { ...REPLAY_CONFIG, seed: Number(a.seed ?? REPLAY_CONFIG.seed), stopPctOfWidth: Number(a["stop-pct-width"] ?? REPLAY_CONFIG.stopPctOfWidth), stopPctOfPrice: Number(a["stop-pct-price"] ?? REPLAY_CONFIG.stopPctOfPrice) };
const basis = a.basis || "ESZ6";
const fromM = a.from || "2021-01", toM = a.to || "2026-11";
const t0 = Date.now();

// 10m bars
const lines = fs.readFileSync(a.bars10m, "utf8").trim().split(/\r?\n/);
const hdr = lines[0].split(",");
const col = (n) => { const i = hdr.indexOf(n); if (i < 0) throw new Error(`10m CSV: no column ${n}`); return i; };
const [cT, cO, cH, cL, cC, cV, cS, cA] = ["timeUtc", "adjOpen", "adjHigh", "adjLow", "adjClose", "volume", "sessionLabel", "adjustment"].map(col);
const B = [];
for (let i = 1; i < lines.length; i++) {
  const f = lines[i].split(",");
  B.push({ time: Date.parse(f[cT]) / 1000, open: +f[cO], high: +f[cH], low: +f[cL], close: +f[cC], volume: +f[cV], session: f[cS], adj: +f[cA] });
}
B.sort((x, y) => x.time - y.time);
const sessions = [];
const sessOfIdx = new Int32Array(B.length);
for (let i = 0; i < B.length; i++) {
  if (!sessions.length || sessions[sessions.length - 1].label !== B[i].session) sessions.push({ label: B[i].session, start: i, end: i + 1 });
  else sessions[sessions.length - 1].end = i + 1;
  sessOfIdx[i] = sessions.length - 1;
}
const sessionOfIdx = (i) => sessOfIdx[Math.min(i, B.length - 1)];

// 1h bars (adjusted basis)
const H1 = JSON.parse(fs.readFileSync(a.bars1h, "utf8")).sort((x, y) => x.time - y.time);

// Month starts: first bar of the first session labelled in the month.
const monthStart = new Map();
for (const s of sessions) { const m = s.label.slice(0, 7); if (!monthStart.has(m)) monthStart.set(m, s.start); }
const months = [...monthStart.keys()].filter((m) => m >= fromM && m <= toM);
const rnd = rng32(cfg.seed);
const allRows = [];
const monthLog = [];
const surveyMs = [];

for (const m of months) {
  const i0 = monthStart.get(m);
  const nextKeys = [...monthStart.keys()].filter((k) => k > m);
  const i1 = nextKeys.length ? monthStart.get(nextKeys[0]) : B.length;
  const T = B[i0].time;
  const adj = B[i0 - 1].adj; // traded contract at T = last bar before T
  // Survey on the traded contract's prices at T (constant shift of the adjusted series).
  const bars = H1.filter((b) => b.time + 3600 <= T).map((b) => ({ time: b.time, open: b.open - adj, high: b.high - adj, low: b.low - adj, close: b.close - adj, volume: b.volume, basis, offsetToCurrent: 0 }));
  const left = bars.map((b) => ({ ...b, tfSec: 3600 }));
  const ts = Date.now();
  const r = surveyAsOf({ bars, asOfSec: T, basis, leftBars: left });
  surveyMs.push(Date.now() - ts);
  const P = r.price; // last closed 1h close before T (traded prices)
  const inWin = r.proposals.filter((p) => p.high >= P - cfg.windowPts && p.low <= P + cfg.windowPts);
  // Alternative midlines (traded prices, bars before T only): pure-volume POC inside the zone.
  const W = splitWindows(bars, T, SURVEYOR_CONFIG);
  const volCfg = { ...SURVEYOR_CONFIG };
  const profs = { pocRecent: W.recent.length > 10 ? buildProfile(W.recent, volCfg) : null, pocMedium: W.medium.length > 10 ? buildProfile(W.medium, volCfg) : null };
  const pocIn = (prof, z) => {
    if (!prof) return null;
    let best = null, bv = -1;
    for (let p = Math.ceil(z.low); p <= Math.floor(z.high); p++) { const i = prof.idx(p); if (i >= 0 && i < prof.n && prof.volS[i] > bv) { bv = prof.volS[i]; best = p; } }
    return bv > 0 ? best : null;
  };
  const realZones = inWin.map((p) => {
    const z = { low: p.low + adj, high: p.high + adj, mid: p.mid + adj, type: p.type, tier: p.tier, recurrenceScore: p.recurrenceScore ?? null };
    const raw = { low: p.low, high: p.high };
    z.alt = {}; for (const [k, pr] of Object.entries(profs)) { const x = pocIn(pr, raw); z.alt[k] = x === null ? null : x + adj; }
    return z;
  });
  const res = replayMonth({ B, sessions, sessionOfIdx, i0, i1, price: P + adj, realZones, rnd, altMids: (z) => z.alt, roundOffset: adj }, cfg);
  for (const row of res.rows) { row.month = m; row.year = m.slice(0, 4); }
  allRows.push(...res.rows);
  monthLog.push({ month: m, T: new Date(T * 1000).toISOString(), tradedPrice: P, adjustment: adj, zones: realZones.map((z) => ({ type: z.type, tier: z.tier, low: z.low - adj, high: z.high - adj, mid: z.mid - adj, lookLeft: z.recurrenceScore })), randomPlaced: res.randomZones.length, randomRequested: res.randomRequested, randomUnplaced: res.randomUnplaced, realVisits: res.rows.filter((x) => x.set === "REAL").length, randomVisits: res.rows.filter((x) => x.set === "RANDOM").length, surveyMs: surveyMs[surveyMs.length - 1] });
  process.stderr.write(`${m} P=${P} zones=${realZones.length} random=${res.randomZones.length}/${res.randomRequested} visits=${res.rows.length} survey=${surveyMs[surveyMs.length - 1]}ms\n`);
}

const real = allRows.filter((r) => r.set === "REAL");
const rand = allRows.filter((r) => r.set === "RANDOM");
const both = (fn) => ({ real: breakdown(real, fn, cfg), random: breakdown(rand, fn, cfg) });
const result = {
  schema: "engine1.grader.replay.v1",
  generatedAt: new Date().toISOString(),
  inputs: { bars1h: path.basename(a.bars1h), bars10m: path.basename(a.bars10m), basis, months: months.length, from: fromM, to: toM },
  config: cfg,
  notes: [
    "Descriptive counts only, not probabilities. Buckets with fewer than 30 visits are flagged small.",
    "No 5m bars: the Engine 4 5m measure is absent; whole-zone midline error = defended 10m closes only (prior-20-session relVol weights).",
    "Survey on the traded contract's prices at T (adjusted series shifted by -adjustment(T)); measurement on the adjusted 10m series.",
    "Random control: 10 independent copies per real zone per month, same width, same midline position inside the zone and the same zone-to-zone target distance as the real zone they copy; placed uniformly in the same +-150 window, >= 20 pts edge to edge from every real zone; fixed seed. Rates pool all copies.",
    "Zone-to-zone from HELD is conditioned on an outcome only known at the visit's exit (descriptive only); 'every visit' is the unconditioned version.",
    "Reactions, MFE/MAE and zone-to-zone are measured from the near edge (the edge price came from).",
    "Hold/break/pass rates are over completed visits (IN_PROGRESS excluded). Zone-to-zone win rate is over resolved attempts (TARGET or STOP).",
  ],
  surveyMs: { median: surveyMs.slice().sort((x, y) => x - y)[surveyMs.length >> 1], max: Math.max(...surveyMs), total: surveyMs.reduce((t, x) => t + x, 0) },
  headline: { real: summarize(real, cfg), random: summarize(rand, cfg) },
  breakdowns: {
    type: both((r) => r.zone.type),
    tier: { real: breakdown(real, (r) => r.zone.tier, cfg) },
    width: both((r) => widthBucket(r.zone.width)),
    lookLeft: { real: breakdown(real, (r) => lookLeftBucket(r.zone.lookLeft), cfg) },
    roundInside: both((r) => (r.zone.roundInside ? "round100_inside" : "no_round100")),
    year: both((r) => r.year),
    approach: both((r) => r.side),
  },
  midlineAlternatives: midlineAlternatives(allRows),
  months: monthLog,
  runSeconds: Math.round((Date.now() - t0) / 1000),
};
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "replay_summary.json"), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(out, "replay_visits.json"), JSON.stringify(allRows));
const h = result.headline;
const line = (k, f) => `${k.padEnd(34)} ${String(f(h.real)).padStart(10)} ${String(f(h.random)).padStart(10)}`;
const txt = [
  `Engine 1 replay ${fromM} -> ${toM} (${months.length} monthly surveys), descriptive counts`,
  `${"".padEnd(34)} ${"REAL".padStart(10)} ${"RANDOM".padStart(10)}`,
  line("visits (completed)", (s) => `${s.visits} (${s.completed})`),
  line("held %", (s) => s.holdPct), line("broke %", (s) => s.brokePct), line("pass-through %", (s) => s.passPct),
  line("avg reaction +10 / +30 / +60", (s) => `${s.react10}/${s.react30}/${s.react60}`),
  line("avg MFE / MAE", (s) => `${s.mfe}/${s.mae}`),
  line("z2z from HELD, stop 20% width", (s) => `${s.z2zHeld.stopWidth20.winRate}% n${s.z2zHeld.stopWidth20.resolved}`),
  line("  avg pts", (s) => s.z2zHeld.stopWidth20.avgPts),
  line("z2z from HELD, stop 0.25%", (s) => `${s.z2zHeld.stopPrice025.winRate}% n${s.z2zHeld.stopPrice025.resolved}`),
  line("  avg pts", (s) => s.z2zHeld.stopPrice025.avgPts),
  line("z2z every visit, stop 20% width", (s) => `${s.z2zAll.stopWidth20.winRate}% n${s.z2zAll.stopWidth20.resolved}`),
  line("  avg pts", (s) => s.z2zAll.stopWidth20.avgPts),
  line("z2z every visit, stop 0.25%", (s) => `${s.z2zAll.stopPrice025.winRate}% n${s.z2zAll.stopPrice025.resolved}`),
  line("  avg pts", (s) => s.z2zAll.stopPrice025.avgPts),
  line("midline error median / p75", (s) => `${s.midline.median}/${s.midline.p75}`),
  line("midline within 3 % / NO_FIGHT %", (s) => `${s.midline.within3Pct}/${s.midline.noFightPct}`),
  line("fight depth median (0 near edge)", (s) => s.midline.medianFightDepth),
  line("random copies placed / requested", (s) => (s === h.random ? `${result.months.reduce((t, m) => t + m.randomPlaced, 0)}/${result.months.reduce((t, m) => t + m.randomRequested, 0)}` : "")),
];
fs.writeFileSync(path.join(out, "replay_headline.txt"), txt.join("\n") + "\n");
console.log(txt.join("\n"));
console.log(`run ${result.runSeconds}s; survey median ${result.surveyMs.median} ms; outputs in ${out}`);
