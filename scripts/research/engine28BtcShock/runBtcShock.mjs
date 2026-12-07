// Engine 28 Backtester — Bitcoin shock vs Engine 22 count breaks. Prints markdown tables.
// Usage: node scripts/research/engine28BtcShock/runBtcShock.mjs [cacheDir=/tmp/e28btc] [--out FILE]
import fs from "node:fs";
import path from "node:path";
import {
  H, measureEvent, table2x2, fisherOneSided, leadHours, pctChange, priceAt, rollingCorr, shockDays, fmtPct, fmtNum, fmtAz,
} from "./btcShock.core.js";
import { EVENTS } from "./events.js";

const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
const cache = args.find((a, i) => !a.startsWith("--") && i !== outIdx + 1) || "/tmp/e28btc";
const load = (f) => {
  const p = path.join(cache, f);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8")).sort((a, b) => a.time - b.time);
};
const data = { btc10m: load("BTC_10m.json"), btc1h: load("BTC_1h.json"), es10m: load("ES_10m.json"), es1h: load("ES_1h.json"), vix1h: load("VIX_1h.json") };
for (const k of ["btc10m", "btc1h", "es10m", "es1h"]) if (!data[k]) { console.error(`missing ${k} in ${cache}; run fetchBars.mjs`); process.exit(1); }

const TH = [3, 5, 8];
const L = [];
const p = (s = "") => L.push(s);
const span = (b) => `${fmtAz(b[0].time)} -> ${fmtAz(b[b.length - 1].time)} (${b.length} bars)`;

const M = EVENTS.map((ev) => ({ ev, m: measureEvent(ev, data, TH) }));

p("## Data");
p("| Series | Source | Coverage |");
p("|---|---|---|");
p(`| BTC 10m | CME Bitcoin futures front month (backend futures OHLC, symbol BTC) | ${span(data.btc10m)} |`);
p(`| BTC 1h | same | ${span(data.btc1h)} |`);
p(`| ES 10m | ESZ6 (backend futures OHLC) | ${span(data.es10m)} |`);
p(`| ES 1h | same | ${span(data.es1h)} |`);
p(`| VIX 1h | I:VIX (backend OHLC) | ${data.vix1h ? span(data.vix1h) : "not available"} |`);
p();

p("## Events (Engine 22 counts, as made at the time)");
p("| ID | Outcome | Count | Kill | Kill side | Live from | Anchor |");
p("|---|---|---|---|---|---|---|");
for (const { ev } of M) p(`| ${ev.id} | ${ev.outcome}${ev.kind === "OWNER_CANCELLED" ? " (owner cancel)" : ""} | ${ev.count} | ${ev.kill} | ${ev.killSide} | ${fmtAz(ev.startUtc)} | ${fmtAz(ev.anchorUtc)} |`);
p();

p("## Measures at the anchor (kill observed / move reached)");
p("BTC move against the count = toward the kill side (BTC down when the kill is below).");
p();
p("| ID | Outcome | BTC 4h | BTC 12h | BTC 24h | ES 4h | ES 12h | ES 24h | BTC-ES corr 1h, 3d (n) | VIX 24h (pts) | BTC 24h against count | Max BTC 24h against, while live |");
p("|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const { ev, m } of M) {
  p(`| ${ev.id} | ${ev.outcome} | ${fmtPct(m.btc4)} | ${fmtPct(m.btc12)} | ${fmtPct(m.btc24)} | ${fmtPct(m.es4, 2)} | ${fmtPct(m.es12, 2)} | ${fmtPct(m.es24, 2)} | ${m.corr.r == null ? "n/a" : m.corr.r.toFixed(2)} (${m.corr.n}) | ${fmtNum(m.vix24)} | ${fmtPct(m.adv24)} | ${fmtPct(m.live.maxAdv)} at ${m.live.maxAt ? fmtAz(m.live.maxAt) : "n/a"} |`);
}
p();

const measures = M.map((x) => x.m);
const variants = [
  ["Main (10 counts)", measures],
  ["Sensitivity: W4 counted as BROKE (Learner label grade)", measures.map((m) => (m.id === "W4" ? { ...m, outcome: "BROKE" } : m))],
  ["Sensitivity: price kills only (drop B3 owner cancel)", measures.filter((m) => m.id !== "B3")],
];
for (const view of ["live", "atT"]) {
  p(view === "live"
    ? "## 2x2 — BTC shock at any time while the count was live (decision-time data only)"
    : "## 2x2 — BTC shock in the 24h before the anchor");
  for (const [name, ms] of variants) {
    p(`**${name}**`);
    p();
    p("| BTC 24h against count | Shock & broke | Shock & worked (false alarm) | No shock & broke | No shock & worked | Break rate with shock | Break rate no shock | Breaks flagged | Fisher p (one-sided) |");
    p("|---|---|---|---|---|---|---|---|---|");
    for (const x of TH) {
      const t = table2x2(ms, x, view);
      const r = (v, a, b) => (v == null ? "n/a" : `${a}/${b} (${Math.round(v * 100)}%)`);
      p(`| >= ${x}% | ${t.shockBroke} | ${t.shockWorked} | ${t.calmBroke} | ${t.calmWorked} | ${r(t.breakRateWithShock, t.shockBroke, t.shockBroke + t.shockWorked)} | ${r(t.breakRateNoShock, t.calmBroke, t.calmBroke + t.calmWorked)} | ${r(t.breaksFlagged, t.shockBroke, t.shockBroke + t.calmBroke)} | ${fisherOneSided(t.shockBroke, t.shockWorked, t.calmBroke, t.calmWorked).toFixed(3)} |`);
    }
    p();
  }
}
p("Fisher p treats the counts as independent. They are not: B2-B5 sit in one BTC slide (Dec 2-4), so the real evidence is weaker than the p shown.");
p();

p("## Lead / lag: first BTC 24h crossing (against the count) before the kill, hours");
p("| Break | Kill observed | >= 3% | >= 5% | >= 8% |");
p("|---|---|---|---|---|");
for (const { ev, m } of M.filter((x) => x.ev.outcome === "BROKE")) {
  const c = (x) => { const h = leadHours(m, x); return h == null ? "not reached" : `${h.toFixed(1)} h (${fmtAz(m.live.firstAt[x])})`; };
  p(`| ${ev.id} | ${fmtAz(ev.anchorUtc)} | ${c(3)} | ${c(5)} | ${c(8)} |`);
}
p("Crossings are counted only inside the count's live window; a shock that started before the count was made shows a lead equal to the time from the call.");
p();

// Dec 2-7 line by line (4h steps, AZ).
p("## Dec 2-7 line by line (every 4h, AZ; values known at that time)");
p("| Time (AZ) | BTC | BTC 24h | ES | ES 24h | Corr 1h 3d (n) | Counts live (kill side) | Event in the next 4h |");
p("|---|---|---|---|---|---|---|---|");
const t0 = Date.parse("2026-12-02T07:00:00Z") / 1000; // 12/02 00:00 AZ
const t1 = Date.parse("2026-12-07T15:00:00Z") / 1000; // 12/07 08:00 AZ
for (let t = t0; t <= t1; t += 4 * H) {
  const b = priceAt(data.btc10m, t, 600), e = priceAt(data.es10m, t, 600);
  const stale = (x) => !x || t - x.at > 6 * H;
  const c = rollingCorr(data.es1h, data.btc1h, t);
  const live = EVENTS.filter((ev) => ev.startUtc <= t && t < ev.anchorUtc).map((ev) => `${ev.id} (${ev.killSide})`).join(", ") || "-";
  const next = EVENTS.filter((ev) => ev.anchorUtc > t && ev.anchorUtc <= t + 4 * H).map((ev) => `${ev.id} ${ev.outcome} ${fmtAz(ev.anchorUtc).slice(6)}`).join(", ") || "-";
  p(`| ${fmtAz(t)} | ${stale(b) ? "closed/stale" : Math.round(b.price)} | ${fmtPct(pctChange(data.btc10m, t, 24 * H, 600))} | ${stale(e) ? "closed" : e.price.toFixed(2)} | ${fmtPct(pctChange(data.es10m, t, 24 * H, 600), 2)} | ${c.r == null ? "n/a" : c.r.toFixed(2)} (${c.n}) | ${live} | ${next} |`);
}
p();

p("## Context: how often BTC moves this much (distinct UTC days with a |24h| move at or above the threshold)");
const from = data.btc1h[0].time + 24 * H, to = data.btc1h[data.btc1h.length - 1].time + H;
p(`Window ${fmtAz(from)} -> ${fmtAz(to)}.`);
p();
p("| Threshold | Days | Dates |");
p("|---|---|---|");
for (const x of TH) { const d = shockDays(data.btc1h, x, from, to); p(`| >= ${x}% | ${d.length} | ${d.join(", ") || "-"} |`); }
p();

const md = L.join("\n");
if (outFile) fs.writeFileSync(outFile, md + "\n");
console.log(md);
