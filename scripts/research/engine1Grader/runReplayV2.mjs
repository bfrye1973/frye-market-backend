#!/usr/bin/env node
// Engine 1 Grader — Replay v2 runner (Sentinel review of PR #609). Research only, descriptive counts.
//
//   node scripts/research/engine1Grader/runReplayV2.mjs --bars1h /path/es_v2adj_1h.json \
//     --bars10m /path/ES_10m_2020_to_2026-12-04.csv --from 2021-01 --to 2026-11 --out /path/outside/repo \
//     [--seed 20261205] [--held-move 0.5] [--stop-pct-width 0.2] [--stop-pct-price 0.0025] \
//     [--walk-draws 10] [--random-draws 10] [--bootstrap 1000]
//
// Same inputs and point-in-time survey as runReplay.mjs (v1). Before anything runs, the 1h and 10m
// series must share one back-adjustment: every 1h bar's open/close must equal the 10m open at the same
// start and the 10m close 50 min later, per source contract; any mismatch = exit 3.
// Sets: REAL zones, RANDOM levels (matched on distance from price at T and local volume), WALK (real
// zones on the month's own 10m bars shuffled = random walk with matched volatility).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { surveyAsOf, buildProfile, splitWindows, SURVEYOR_CONFIG } from "../engine1Surveyor/surveyor.core.js";
import { rng32, widthBucket, lookLeftBucket, quantile } from "./replay.core.js";
import { REPLAY2_CONFIG, replayMonth2, monthStats, bootstrapTable, summarize2, midlineAlternatives2, METRICS2 } from "./replay2.core.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const a = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) a[argv[i].slice(2)] = argv[i + 1]?.startsWith("--") ? true : argv[++i];
if (!a.bars1h || !a.bars10m || !a.out) { console.error("need --bars1h FILE --bars10m CSV --out DIR"); process.exit(2); }
const out = path.resolve(a.out);
if (out === repo || out.startsWith(repo + path.sep)) { console.error("--out must be outside the repository (licensed data)"); process.exit(2); }
const num = (k, d) => (a[k] === undefined ? d : Number(a[k]));
const cfg = { ...REPLAY2_CONFIG, seed: num("seed", REPLAY2_CONFIG.seed), stopPctOfWidth: num("stop-pct-width", REPLAY2_CONFIG.stopPctOfWidth), stopPctOfPrice: num("stop-pct-price", REPLAY2_CONFIG.stopPctOfPrice), heldMovePctOfWidth: num("held-move", REPLAY2_CONFIG.heldMovePctOfWidth), walkDraws: num("walk-draws", REPLAY2_CONFIG.walkDraws), randomDraws: num("random-draws", REPLAY2_CONFIG.randomDraws), bootstrap: num("bootstrap", REPLAY2_CONFIG.bootstrap) };
const basis = a.basis || "ESZ6";
const fromM = a.from || "2021-01", toM = a.to || "2026-11";
const t0 = Date.now();

// 10m bars
const lines = fs.readFileSync(a.bars10m, "utf8").trim().split(/\r?\n/);
const hdr = lines[0].split(",");
const col = (n) => { const i = hdr.indexOf(n); if (i < 0) throw new Error(`10m CSV: no column ${n}`); return i; };
const [cT, cO, cH, cL, cC, cV, cS, cA, cK] = ["timeUtc", "adjOpen", "adjHigh", "adjLow", "adjClose", "volume", "sessionLabel", "adjustment", "sourceContract"].map(col);
const B = [];
for (let i = 1; i < lines.length; i++) {
  const f = lines[i].split(",");
  B.push({ time: Date.parse(f[cT]) / 1000, open: +f[cO], high: +f[cH], low: +f[cL], close: +f[cC], volume: +f[cV], session: f[cS], adj: +f[cA], contract: f[cK] });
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

// ---- 1h vs 10m back-adjustment check (per source contract) ----
const byTime = new Map(B.map((b) => [b.time, b]));
const adjCheck = {};
let adjBad = 0;
for (const h of H1) {
  const s = byTime.get(h.time), e = byTime.get(h.time + 3000);
  if (!s || !e) { adjCheck.notComparable = (adjCheck.notComparable || 0) + 1; continue; }
  const c = (adjCheck[s.contract] = adjCheck[s.contract] || { bars: 0, mismatches: 0 });
  c.bars++;
  if (Math.abs(s.open - h.open) > 0.01 || Math.abs(e.close - h.close) > 0.01) { c.mismatches++; adjBad++; }
}
if (adjBad) { console.error(`1h and 10m back-adjustment differ on ${adjBad} bars: ${JSON.stringify(adjCheck)}`); process.exit(3); }
process.stderr.write(`adjustment check OK: ${Object.keys(adjCheck).filter((k) => k !== "notComparable").length} contracts, ${adjCheck.notComparable || 0} 1h bars without a full 10m hour\n`);

const rnd = rng32(cfg.seed);
const rowsByMonth = {};
const zoneDaysByMonth = {};
const monthLog = [];
const surveyMs = [];
for (const m of months) {
  const i0 = monthStart.get(m);
  const nextKeys = [...monthStart.keys()].filter((k) => k > m);
  const i1 = nextKeys.length ? monthStart.get(nextKeys[0]) : B.length;
  const sEnd = Math.min(sessions.length - 1, sessionOfIdx(i1 - 1) + 1 + cfg.z2zMaxSessions);
  const iEnd = Math.min(B.length, sessions[sEnd].end);
  const T = B[i0].time;
  const adj = B[i0 - 1].adj;
  const bars = H1.filter((b) => b.time + 3600 <= T).map((b) => ({ time: b.time, open: b.open - adj, high: b.high - adj, low: b.low - adj, close: b.close - adj, volume: b.volume, basis, offsetToCurrent: 0 }));
  const left = bars.map((b) => ({ ...b, tfSec: 3600 }));
  const ts = Date.now();
  const r = surveyAsOf({ bars, asOfSec: T, basis, leftBars: left });
  surveyMs.push(Date.now() - ts);
  const P = r.price;
  const inWin = r.proposals.filter((p) => p.high >= P - cfg.windowPts && p.low <= P + cfg.windowPts);
  const W = splitWindows(bars, T, SURVEYOR_CONFIG);
  const profs = { pocRecent: W.recent.length > 10 ? buildProfile(W.recent, SURVEYOR_CONFIG) : null, pocMedium: W.medium.length > 10 ? buildProfile(W.medium, SURVEYOR_CONFIG) : null };
  const pocIn = (prof, lo, hi) => {
    if (!prof) return null;
    let best = null, bv = -1;
    for (let p = Math.ceil(lo); p <= Math.floor(hi); p++) { const i = prof.idx(p); if (i >= 0 && i < prof.n && prof.volS[i] > bv) { bv = prof.volS[i]; best = p; } }
    return bv > 0 ? best : null;
  };
  // Local volume (6-month 1h profile before T, normalized to its max within price +- 300): mean over a zone.
  const med = profs.pocMedium;
  let vmax = 0;
  if (med) for (let p = Math.floor(P - 300); p <= P + 300; p++) { const i = med.idx(p); if (i >= 0 && i < med.n) vmax = Math.max(vmax, med.volS[i]); }
  const volAt = (loA, hiA) => {
    if (!med || !(vmax > 0)) return null;
    let s = 0, n = 0;
    for (let p = Math.ceil(loA - adj); p <= Math.floor(hiA - adj); p++) { const i = med.idx(p); s += i >= 0 && i < med.n ? med.volS[i] : 0; n++; }
    return n ? s / n / vmax : null;
  };
  const realZones = inWin.map((p) => {
    const z = { low: p.low + adj, high: p.high + adj, mid: p.mid + adj, type: p.type, tier: p.tier, recurrenceScore: p.recurrenceScore ?? null };
    z.alt = {}; for (const [k, pr] of Object.entries(profs)) { const x = pocIn(pr, p.low, p.high); z.alt[k] = x === null ? null : x + adj; }
    return z;
  });
  const sessionsInMonth = sessionOfIdx(i1 - 1) - sessionOfIdx(i0) + 1;
  const res = replayMonth2({ B, i0, i1, iEnd, sessions, sessionOfIdx, price: P + adj, realZones, rnd, volAt, altMids: (z) => z.alt || {}, roundOffset: adj, sessionsInMonth }, cfg);
  for (const row of res.rows) { row.month = m; row.year = m.slice(0, 4); }
  rowsByMonth[m] = res.rows;
  zoneDaysByMonth[m] = res.zoneDays;
  const cnt = (s) => res.rows.filter((x) => x.set === s).length;
  monthLog.push({ month: m, T: new Date(T * 1000).toISOString(), tradedPrice: P, adjustment: adj, sessions: sessionsInMonth,
    zones: realZones.map((z) => ({ type: z.type, tier: z.tier, low: z.low - adj, high: z.high - adj, mid: z.mid - adj, lookLeft: z.recurrenceScore, distP: +(Math.abs(z.mid - adj - P)).toFixed(2), localVol: volAt(z.low, z.high) })),
    random: { placed: res.random.zones.length, requested: res.random.requested, unplaced: res.random.unplaced, distP: res.random.zones.map((z) => +(Math.abs(z.mid - (P + adj))).toFixed(2)), localVol: res.random.zones.map((z) => z.localVol) },
    visits: { REAL: cnt("REAL"), RANDOM: cnt("RANDOM"), WALK: cnt("WALK") }, surveyMs: surveyMs[surveyMs.length - 1] });
  process.stderr.write(`${m} P=${P} zones=${realZones.length} random=${res.random.zones.length}/${res.random.requested} visits real=${cnt("REAL")} random=${cnt("RANDOM")} walk=${cnt("WALK")}\n`);
}

const allRows = Object.values(rowsByMonth).flat();
const st = monthStats(rowsByMonth, zoneDaysByMonth);
const keys = ["visitsPerZoneDay", ...METRICS2.map((x) => x.key)];
const table = bootstrapTable(st, keys, { draws: cfg.bootstrap, seed: cfg.seed });
const labels = { visitsPerZoneDay: "visits per zone-day (first touch)", ...Object.fromEntries(METRICS2.map((x) => [x.key, x.label])) };
const q = (xs) => (xs.length ? { p25: quantile(xs, 0.25), median: quantile(xs, 0.5), p75: quantile(xs, 0.75), n: xs.length } : null);
const realZ = monthLog.flatMap((x) => x.zones);
const bd = (sets, fn) => Object.fromEntries(sets.map((s) => {
  const g = {};
  for (const r of allRows.filter((x) => x.set === s)) { const k = fn(r); (g[k] = g[k] || []).push(r); }
  return [s, Object.fromEntries(Object.entries(g).sort().map(([k, rs]) => [k, summarize2(rs)]))];
}));
const result = {
  schema: "engine1.grader.replay.v2",
  generatedAt: new Date().toISOString(),
  inputs: { bars1h: path.basename(a.bars1h), bars10m: path.basename(a.bars10m), basis, months: months.length, from: fromM, to: toM },
  config: cfg,
  adjustmentCheck: adjCheck,
  notes: [
    "Descriptive counts, not probabilities. 95% intervals: month bootstrap (resample months, ratio of sums). Rows with fewer than 30 REAL observations are flagged small.",
    "Visits: first touch per zone per approach; re-arm after a close >= 1 zone width beyond an edge. HELD = >= 0.5 x width beyond the near edge in the bounce direction before two consecutive 10m closes beyond the far edge (BROKE); neither by month end = UNRESOLVED.",
    "Midline-first entry: first 10m close in mid +- 15% width that holds (within 0.5 of the midline or on the defender's side) and whose next close holds; entry = the close of that confirming bar (when the defense is known). Reactions/MFE/MAE/zone-to-zone are counted from entry.",
    "Midline error: whole-zone measure (10m defended closes only; no 5m bars exist), only on visits that reached the midline band.",
    "RANDOM: 10 copies per real zone per month, same width and midline position, same |distance| bucket from price at T (0-50/50-100/100-150/150+), closest 6-month local volume among 40 valid candidates, >= half a width from every real zone; targets at the real zone's next-zone distances. WALK: the real zones on the month's own 10m bars in shuffled order (matched volatility, no structure), 10 paths per month, real next-zone targets.",
  ],
  surveyMs: { median: surveyMs.slice().sort((x, y) => x - y)[surveyMs.length >> 1], max: Math.max(...surveyMs) },
  randomPlacement: { placed: monthLog.reduce((t, x) => t + x.random.placed, 0), requested: monthLog.reduce((t, x) => t + x.random.requested, 0), unplaced: monthLog.reduce((t, x) => t + x.random.unplaced, 0),
    distP: { real: q(realZ.map((z) => z.distP)), random: q(monthLog.flatMap((x) => x.random.distP)) },
    localVol: { real: q(realZ.map((z) => z.localVol).filter(Number.isFinite)), random: q(monthLog.flatMap((x) => x.random.localVol).filter(Number.isFinite)) } },
  headline: table,
  labels,
  midlineAlternatives: { REAL: midlineAlternatives2(allRows, "REAL"), WALK: midlineAlternatives2(allRows, "WALK") },
  breakdowns: {
    type: bd(["REAL"], (r) => r.zone.type),
    tier: bd(["REAL"], (r) => r.zone.tier),
    width: bd(["REAL", "RANDOM", "WALK"], (r) => widthBucket(r.zone.width)),
    lookLeft: bd(["REAL"], (r) => lookLeftBucket(r.zone.lookLeft)),
    roundInside: bd(["REAL", "RANDOM", "WALK"], (r) => (r.zone.roundInside ? "round100_inside" : "no_round100")),
    year: bd(["REAL", "RANDOM", "WALK"], (r) => r.year),
    distance: bd(["REAL", "RANDOM", "WALK"], (r) => (r.zone.distP < 50 ? "0-50" : r.zone.distP < 100 ? "50-100" : r.zone.distP < 150 ? "100-150" : "150+")),
    approach: bd(["REAL", "RANDOM", "WALK"], (r) => r.side),
  },
  months: monthLog,
};
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "replay2_summary.json"), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(out, "replay2_visits.json"), JSON.stringify(allRows));
const ci = (d) => (d.diff === null ? "-" : `${d.diff} [${d.ci95[0]}, ${d.ci95[1]}]${d.excludesZero ? " *" : ""}`);
const txt = [
  `Engine 1 replay v2 ${fromM} -> ${toM} (${months.length} monthly surveys). Descriptive; [95% month-bootstrap CI]; * = CI excludes 0`,
  `${"metric".padEnd(46)} ${"REAL".padStart(8)} ${"RANDOM".padStart(8)} ${"WALK".padStart(8)}   real-random                real-walk                  n real/random/walk`,
  ...keys.map((k) => { const r = table[k]; return `${labels[k].padEnd(46)} ${String(r.real).padStart(8)} ${String(r.random).padStart(8)} ${String(r.walk).padStart(8)}   ${ci(r.diff_random).padEnd(26)} ${ci(r.diff_walk).padEnd(26)} ${r.n.REAL}/${r.n.RANDOM}/${r.n.WALK}${r.small ? " SMALL" : ""}`; }),
  `random levels placed ${result.randomPlacement.placed}/${result.randomPlacement.requested}; |distance to P| median real ${result.randomPlacement.distP.real?.median} vs random ${result.randomPlacement.distP.random?.median}; local volume median real ${result.randomPlacement.localVol.real?.median?.toFixed(3)} vs random ${result.randomPlacement.localVol.random?.median?.toFixed(3)}`,
];
fs.writeFileSync(path.join(out, "replay2_headline.txt"), txt.join("\n") + "\n");
console.log(txt.join("\n"));
