// Engine 28 Backtester — $300 sizing + scale-in runner (#435, owner approval Dec 7 2026 10:48 AZ). RESEARCH ONLY.
//
// Same 32-trade set and bar method as PR #656 (engine28P1Pct, built on #594 engine28EarlyLock):
// 5 real Strategy 1 trades with good fills (3 tracked Engine 8 errors, Dec 4 long, Dec 7 short) +
// the 27 zone-touch proxy trades. Live management with today's P1 rule (80% when midline gap > 80).
// Only sizing / scale-in changes between variants. Reads GET routes (or the cache dir) and caches
// OUTSIDE the repo (/tmp/engine28-sizing). Never commit bars or journal bodies.
//
// Usage: node scripts/research/engine28SizingScaleIn/runSizing.mjs [--cache dir] [--offline] [--out file.md]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  P1_VARIANTS, simulateTrade, parseNegZones, findZoneVisits, p1For, zoneStop, targetZoneFor, midGap, roundTowardEntry,
} from "../engine28P1Pct/p1Pct.core.js";
import { VARIANTS, contractsFor, simulateSized, summarize } from "./sizing.core.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const BASE = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com";
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CACHE = arg("--cache", "/tmp/engine28-sizing");
const OFFLINE = args.includes("--offline");
const OUT = arg("--out", null);
const DPP = 5;
const STRATEGY1 = "intraday_scalp@10m";
const SINCE = Date.parse("2026-11-25T00:00:00Z");
const PROXY_FROM = Date.parse("2026-11-16T00:00:00Z") / 1000;
const PROXY_TO = Date.parse("2026-12-04T15:17:00Z") / 1000; // the #594 proxy window (27 trades)
const KNOWN_BAD_FILL = new Set([
  "TRD-ES-intraday_scalp_10m-2026-11-30T11-00-57-315Z-2231",
  "TRD-ES-intraday_scalp_10m-2026-12-01T03-01-04-879Z-fc92",
  "TRD-ES-intraday_scalp_10m-2026-12-02T15-26-11-679Z-461a",
  "TRD-ES-intraday_scalp_10m-2026-12-03T06-01-10-126Z-6f94",
]);
const LIVE_P1 = P1_VARIANTS.find((v) => v.id === "P80T"); // live from Dec 7: 80% when midline gap > 80
const TF_SEC = { "1m": 60, "5m": 300, "10m": 600, "15m": 900 };
fs.mkdirSync(CACHE, { recursive: true });

async function getJson(name, url) {
  const file = path.join(CACHE, name);
  if (OFFLINE || fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  const body = await res.json();
  fs.writeFileSync(file, JSON.stringify(body));
  return body;
}

function zoneVersions() {
  const rel = "services/core/data/es-smz-manual-zones.txt";
  return execFileSync("git", ["-C", REPO, "log", "--format=%H %ct", "--", rel], { encoding: "utf8" })
    .trim().split("\n").filter(Boolean).map((l) => { const [sha, ct] = l.split(" "); return { sha, t: Number(ct) }; })
    .sort((a, b) => a.t - b.t)
    .map((v) => ({ ...v, zones: parseNegZones(execFileSync("git", ["-C", REPO, "show", `${v.sha}:${rel}`], { encoding: "utf8" })) }));
}

const fmtT = (sec) => new Date(sec * 1000).toISOString().slice(5, 16).replace("T", " ") + "Z";
const money = (x) => `${x < 0 ? "-" : ""}$${Math.abs(Math.round(x)).toLocaleString("en-US")}`;

async function main() {
  const journal = await getJson("journal.json", `${BASE}/api/v1/trade-journal?limit=50`);
  const notExec = await getJson("not-executed.json", `${BASE}/api/v1/trade-journal/not-executed`);
  const bars = {};
  for (const tf of Object.keys(TF_SEC)) {
    const body = await getJson(`bars_${tf}.json`, `${BASE}/api/v1/futures/ohlc?symbol=ES&timeframe=${tf}&limit=50000`);
    bars[tf] = Array.isArray(body) ? body : body.bars || [];
  }
  const lastOpen = Math.max(...bars["1m"].map((b) => b.time)); // may be forming: drop it
  for (const tf of Object.keys(bars)) bars[tf] = bars[tf].filter((b) => b.time + TF_SEC[tf] <= lastOpen).sort((a, b) => a.time - b.time);
  const asOf = bars["1m"][bars["1m"].length - 1].time;
  const firstBar = Object.fromEntries(Object.entries(bars).map(([tf, b]) => [tf, b[0]?.time ?? Infinity]));
  const barsAfter = (sec) => {
    for (const tf of Object.keys(TF_SEC)) if (firstBar[tf] <= sec) return { tf, bars: bars[tf].filter((b) => b.time >= sec) };
    return { tf: null, bars: [] };
  };
  const versions = zoneVersions();
  const zonesAt = (sec) => { let z = []; for (const v of versions) if (v.t <= sec) z = v.zones; return z; };

  // ---- Real trades (good fills only) ----
  const real = [];
  for (const t of journal.trades || []) {
    if (t.strategyId !== STRATEGY1 || t.accountMode !== "PAPER" || KNOWN_BAD_FILL.has(t.tradeId)) continue;
    const ms = Date.parse(t.entry?.time);
    if (!(ms >= SINCE)) continue;
    const blocks = t.openingPlan?.threeBlockManagement?.blocks || [];
    real.push({ key: t.tradeId, source: "PAPER journal", direction: t.direction, entryPrice: Number(t.entry.price), entrySec: Math.ceil(ms / 1000),
      stopPrice: Number(t.openingPlan.officialStopPrice), targets: blocks.map((b) => Number(b.targetPrice)) });
  }
  for (const t of notExec.trades || []) {
    if (t.strategyId !== STRATEGY1) continue;
    const ms = Date.parse(t.entryTime);
    real.push({ key: t.tradeId, source: "Engine 8 error (tracked)", direction: t.direction, entryPrice: Number(t.entryPrice), entrySec: Math.ceil(ms / 1000),
      stopPrice: Number(t.stopPrice), targets: t.legs.map((l) => Number(l.exitPrice)), lockedRunners: t.legs.some((l) => /PROFIT_LOCK/.test(l.exitReason)) });
  }
  // Entry zone = owner zone (as of entry, else nearest later version) whose 0.25% stop equals the
  // official stop, else the zone holding the entry. Target zone = next zone beyond it.
  for (const t of real) {
    const cands = [...versions].filter((v) => v.t <= t.entrySec).reverse().concat(versions.filter((v) => v.t > t.entrySec));
    for (const v of cands) {
      const z = v.zones.find((x) => Math.abs(zoneStop(t.direction, x) - t.stopPrice) <= 0.5 && x.lo <= t.entryPrice + 1 && x.hi >= t.entryPrice - 1)
        || v.zones.find((x) => x.lo <= t.entryPrice && x.hi >= t.entryPrice);
      if (!z) continue;
      const tz = targetZoneFor(t.direction, t.entryPrice, z, v.zones);
      if (!tz) continue;
      t.entryZone = z; t.targetZone = tz; t.zoneAsOf = v.t <= t.entrySec ? "as of entry" : "later version";
      break;
    }
    if (t.lockedRunners) { const mid = roundTowardEntry(t.direction, t.targetZone.mid); t.targets = [t.targets[0], mid, mid]; }
    const live = p1For({ direction: t.direction, entryPrice: t.entryPrice, entryZone: t.entryZone, targetZone: t.targetZone, variant: P1_VARIANTS[0] });
    t.liveCheck = live.p1 === t.targets[0] ? "recorded P1 = live rule" : `recorded P1 ${t.targets[0]} (older plan; live rule ${live.p1} used)`;
  }
  real.sort((a, b) => a.entrySec - b.entrySec);

  // ---- Proxy (same as #594, window fixed to Nov 16 -> Dec 4 15:17Z) ----
  const visits = [
    ...findZoneVisits({ bars: bars["15m"].filter((b) => b.time >= PROXY_FROM && b.time < firstBar["10m"]), barSeconds: 900, zonesAt }),
    ...findZoneVisits({ bars: bars["10m"].filter((b) => b.time >= PROXY_FROM), barSeconds: 600, zonesAt }),
  ].filter((v) => v.entryTime <= PROXY_TO).sort((a, b) => a.entryTime - b.entryTime);
  const proxy = [];
  let busy = -Infinity;
  for (const v of visits) {
    if (v.entryTime < busy) continue;
    const { bars: mb } = barsAfter(v.entryTime);
    if (!mb.length) continue;
    const live = simulateTrade({ direction: v.direction, entryPrice: v.entryPrice, stopPrice: v.stop, targets: v.targets, bars: mb.filter((b) => b.time < PROXY_TO) });
    busy = live.open ? Infinity : Math.max(...live.contracts.map((c) => c.time || 0)) + 1;
    proxy.push({ key: `ZV-${v.entryTime}-${v.direction}`, source: "Zone-touch proxy", direction: v.direction, entryPrice: v.entryPrice, entrySec: v.entryTime,
      stopPrice: v.stop, targets: v.targets, entryZone: v.zone, targetZone: v.targetZone });
  }

  const label = (t) => `${fmtT(t.entrySec)} ${t.direction} @${t.entryPrice}`;
  const p1Of = (t) => p1For({ direction: t.direction, entryPrice: t.entryPrice, entryZone: t.entryZone, targetZone: t.targetZone, variant: LIVE_P1 }).p1;
  const all = [...real, ...proxy].sort((a, b) => a.entrySec - b.entrySec);
  const res = new Map(VARIANTS.map((v) => [v.id, []]));
  const worst = new Map(VARIANTS.filter((v) => v.trigger).map((v) => [v.id, []])); // same-bar worst-case sensitivity
  for (const t of all) {
    const { tf, bars: mb } = barsAfter(t.entrySec);
    t.tf = tf;
    t.stopPts = Math.abs(t.entryPrice - t.stopPrice);
    t.p1 = p1Of(t);
    const targets = [t.p1, t.targets[1], t.targets[2]];
    for (const v of VARIANTS) {
      const n = contractsFor(v, t.stopPts, DPP);
      let r;
      if (n === 0) r = { skipped: true, dollars: 0, scaledIn: 0, startContracts: 0 };
      else r = simulateSized({ direction: t.direction, entryPrice: t.entryPrice, stopPrice: t.stopPrice, targets, bars: mb, startContracts: n, trigger: v.trigger ?? null, dollarsPerPoint: DPP });
      r.key = t.key; r.entrySec = t.entrySec; r.real = real.includes(t);
      res.get(v.id).push(r);
      if (worst.has(v.id)) {
        const w = n === 0 ? { skipped: true, dollars: 0, scaledIn: 0 }
          : simulateSized({ direction: t.direction, entryPrice: t.entryPrice, stopPrice: t.stopPrice, targets, bars: mb, startContracts: n, trigger: v.trigger, sameBar: "worst", dollarsPerPoint: DPP });
        w.key = t.key; w.entrySec = t.entrySec; w.real = real.includes(t);
        worst.get(v.id).push(w);
      }
    }
  }

  const md = [];
  const table = (title, filter) => {
    md.push(`#### ${title}`, "");
    md.push("| Variant | Taken | Skipped | Scaled in | Net $ | Win rate | Avg win | Avg loss | Largest loss | Max drawdown |");
    md.push("|---|---|---|---|---|---|---|---|---|---|");
    for (const v of VARIANTS) {
      const s = summarize(res.get(v.id).filter(filter));
      md.push(`| ${v.id} ${v.label} | ${s.taken}${s.open ? ` (${s.open} open)` : ""} | ${s.skipped} | ${v.trigger ? s.scaledIn : "-"} | ${money(s.netDollars)} | ${s.wins}/${s.taken} (${Math.round(s.winRate)}%) | ${money(s.avgWin)} | ${money(s.avgLoss)} | ${money(s.largestLoss)} | ${money(s.maxDrawdown)} |`);
    }
    md.push("");
  };

  md.push(`Data as of ${fmtT(asOf)} (last completed 1m bar). MES $5/pt. Bars: finest available at each entry (1m from ${fmtT(firstBar["1m"])}, 5m from ${fmtT(firstBar["5m"])}, 10m from ${fmtT(firstBar["10m"])}, 15m before).`, "");
  const dist = (pred) => all.filter(pred).length;
  md.push(`Stop distance (pts) across all ${all.length}: <=20: ${dist((t) => t.stopPts <= 20)}, 20-30: ${dist((t) => t.stopPts > 20 && t.stopPts <= 30)}, 30-60: ${dist((t) => t.stopPts > 30 && t.stopPts <= 60)}, >60: ${dist((t) => t.stopPts > 60)}. `
    + `$300 sizing gives 3 MES at <=20, 2 MES at 20-30, 1 MES at 30-60, 0 (skip) above 60.`, "");
  table(`All ${all.length} trades (${real.length} real + ${proxy.length} proxy)`, () => true);
  table(`Real Strategy 1 trades only (${real.length})`, (r) => r.real);
  table(`Proxy only (${proxy.length})`, (r) => !r.real);

  md.push("#### Sensitivity: scale-in bar judged worst case", "");
  md.push("If the bar that triggers the add also touches the entry at any point, assume the add is stopped out at breakeven in that bar.", "");
  md.push("| Variant | All 32 net $ | All 32 win rate | Real 5 net $ | Real 5 win rate |");
  md.push("|---|---|---|---|---|");
  for (const [id, rs] of worst) {
    const a = summarize(rs); const r = summarize(rs.filter((x) => x.real));
    md.push(`| ${id} | ${money(a.netDollars)} | ${a.wins}/${a.taken} (${Math.round(a.winRate)}%) | ${money(r.netDollars)} | ${r.wins}/${r.taken} (${Math.round(r.winRate)}%) |`);
  }
  md.push("");

  md.push("### Real trades line by line", "");
  md.push(`| Trade | Bars | Stop pts | P1 / P2 | ${VARIANTS.map((v) => v.id).join(" | ")} |`);
  md.push(`|---|---|---|---|${VARIANTS.map(() => "---").join("|")}|`);
  for (const t of real) {
    const cell = (v) => {
      const r = res.get(v.id).find((x) => x.key === t.key);
      if (r.skipped) return "skip";
      const sc = v.trigger ? (r.scaledIn ? `, +${r.scaledIn} at ${r.addPrice}` : ", no add") : "";
      return `${r.startContracts}${sc}: ${money(r.dollars)}${r.open ? "*" : ""}`;
    };
    md.push(`| ${label(t)} | ${t.tf} | ${t.stopPts.toFixed(2)} | ${t.p1} / ${t.targets[1]} | ${VARIANTS.map(cell).join(" | ")} |`);
  }
  md.push("", "Cell = contracts at entry[, contracts added at price]: result. `*` still open, marked to the last completed 1m close.", "");

  const text = md.join("\n");
  if (OUT) fs.writeFileSync(OUT, text);
  process.stdout.write(text + "\n");
}

main().catch((e) => { console.error(e); process.exit(1); });
