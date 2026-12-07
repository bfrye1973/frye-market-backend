// Engine 28 Backtester — P1 placement runner (#435). RESEARCH ONLY.
//
// Same trade set and bar method as the PR #594 harness (engine28EarlyLock): Strategy 1 PAPER
// trades with good fills + tracked Engine 8 errors, plus the mechanical zone-touch proxy
// (Nov 16 -> Dec 4 15:17Z, the 27 trades of #594). Adds the Dec 4 long and the Dec 7 short.
// Reads GET routes (or the cache dir) and caches OUTSIDE the repo (/tmp/engine28-p1-pct).
// Never commit bars or journal bodies.
//
// Usage: node scripts/research/engine28P1Pct/runP1Pct.mjs [--cache dir] [--offline] [--out file.md]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  P1_VARIANTS, simulateTrade, summarize, parseNegZones, findZoneVisits, p1For, zoneStop, targetZoneFor, midGap, roundTowardEntry,
} from "./p1Pct.core.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const BASE = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com";
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CACHE = arg("--cache", "/tmp/engine28-p1-pct");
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
const SHOW = [
  "TRD-ES-intraday_scalp_10m-2026-12-04T09-02-31-148Z-0d3a",
  "TRD-ES-intraday_scalp_10m-2026-12-07T04-34-59-787Z-3a92",
];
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
  // Every variant (P90 included) uses the P1 rule on the owner zones as of entry; stop and
  // P2/P3 are the recorded plan. Where the recorded P1 differs from the live rule it is listed.
  const targetsFor = (t, v) => {
    const { p1 } = p1For({ direction: t.direction, entryPrice: t.entryPrice, entryZone: t.entryZone, targetZone: t.targetZone, variant: v });
    return [p1, t.targets[1], t.targets[2]];
  };
  const run = (trades, n) => {
    const by = new Map(P1_VARIANTS.map((v) => [v.id, []]));
    for (const t of trades) {
      const { tf, bars: mb } = barsAfter(t.entrySec);
      t.tf = tf;
      for (const v of P1_VARIANTS) {
        const r = simulateTrade({ direction: t.direction, entryPrice: t.entryPrice, stopPrice: t.stopPrice, targets: targetsFor(t, v), bars: mb, contracts: n, dollarsPerPoint: DPP });
        r.key = t.key;
        by.get(v.id).push(r);
      }
    }
    const base = new Map(by.get("P90").map((r) => [r.key, r]));
    return { by, rows: P1_VARIANTS.map((v) => ({ v, s: summarize(by.get(v.id), base) })) };
  };

  const md = [];
  const table = (title, res) => {
    md.push(`#### ${title}`, "");
    md.push("| Variant | Trades | Net $ | P1 hit rate | P1 missed -> hit | P1 hit -> missed | Profit given back | Big winners shortened | Avg win | Avg loss |");
    md.push("|---|---|---|---|---|---|---|---|---|---|");
    for (const { v, s } of res.rows) {
      md.push(`| ${v.id} | ${s.trades}${s.open ? ` (${s.open} open)` : ""} | ${money(s.netDollars)} | ${s.p1Hits}/${s.trades} (${Math.round(s.p1HitRate)}%) | ${s.missedToHit} | ${s.hitToMissed} | ${money(s.givenBackDollars)} | ${s.shortened} of ${s.bigWinners}${s.shortened ? ` (-${money(s.shortenedDollars).slice(1)})` : ""} | ${money(s.avgWin)} | ${money(s.avgLoss)} |`);
    }
    md.push("");
  };

  md.push(`Data as of ${fmtT(asOf)} (last completed 1m bar). MES $5/pt. Bars: finest available at each entry (1m from ${fmtT(firstBar["1m"])}, 5m from ${fmtT(firstBar["5m"])}, 10m from ${fmtT(firstBar["10m"])}, 15m before).`, "");
  md.push("### Trade set", "");
  md.push("| Trade | Source | Bars | Stop | P1 by variant (P90 / P80T / A80 / A70) | P2/P3 | Midline gap | Zones |");
  md.push("|---|---|---|---|---|---|---|---|");
  for (const t of real) {
    const p1s = P1_VARIANTS.map((v) => targetsFor(t, v)[0]).join(" / ");
    md.push(`| ${label(t)} | ${t.source} | ${barsAfter(t.entrySec).tf} | ${t.stopPrice} | ${p1s} | ${t.targets[1]} | ${midGap(t.direction, t.entryZone, t.targetZone).toFixed(2)} | ${t.entryZone.lo}-${t.entryZone.hi} -> ${t.targetZone.lo}-${t.targetZone.hi} (${t.zoneAsOf}; ${t.liveCheck}) |`);
  }
  md.push("", `Proxy: ${proxy.length} zone-touch trades, ${fmtT(proxy[0]?.entrySec)} to ${fmtT(proxy[proxy.length - 1]?.entrySec)}; ${proxy.filter((t) => midGap(t.direction, t.entryZone, t.targetZone) > 90).length} with midline gap > 90, ${proxy.filter((t) => { const g = midGap(t.direction, t.entryZone, t.targetZone); return g > 80 && g <= 90; }).length} with gap 80-90.`, "");

  const results = {};
  for (const n of [3, 2]) {
    md.push(`### ${n} MES${n === 2 ? " (C1 at P1 + one runner at P2)" : " (C1 at P1, C2/C3 at P2/P3)"}`, "");
    results[n] = { all: run([...real, ...proxy].sort((a, b) => a.entrySec - b.entrySec), n), real: run(real, n), proxy: run(proxy, n) };
    table(`Combined: ${real.length} real + ${proxy.length} proxy`, results[n].all);
    table(`Real Strategy 1 trades only (${real.length})`, results[n].real);
    table(`Proxy only (${proxy.length})`, results[n].proxy);
  }

  md.push("### Real trades, net $ per trade", "");
  md.push(`| Trade | ${P1_VARIANTS.map((v) => `${v.id} 3 MES`).join(" | ")} | ${P1_VARIANTS.map((v) => `${v.id} 2 MES`).join(" | ")} |`);
  md.push(`|---|${P1_VARIANTS.map(() => "---").join("|")}|${P1_VARIANTS.map(() => "---").join("|")}|`);
  for (const t of real) {
    const cell = (n, v) => { const r = results[n].real.by.get(v.id).find((x) => x.key === t.key); return `${money(r.dollars)}${r.open ? "*" : ""}`; };
    md.push(`| ${label(t)} | ${P1_VARIANTS.map((v) => cell(3, v)).join(" | ")} | ${P1_VARIANTS.map((v) => cell(2, v)).join(" | ")} |`);
  }
  md.push("", "`*` still open: marked to the last completed 1m close.", "");

  for (const id of SHOW) {
    const t = real.find((x) => x.key === id);
    if (!t) continue;
    md.push(`### ${label(t)} line by line (stop ${t.stopPrice}, P2/P3 ${t.targets[1]}, midline gap ${midGap(t.direction, t.entryZone, t.targetZone)})`, "");
    for (const v of P1_VARIANTS) {
      const r3 = results[3].real.by.get(v.id).find((x) => x.key === id);
      const r2 = results[2].real.by.get(v.id).find((x) => x.key === id);
      md.push(`**${v.id}** P1 ${targetsFor(t, v)[0]}: 3 MES ${money(r3.dollars)}, 2 MES ${money(r2.dollars)}${r3.open ? " (open, marked to last close)" : ""}; best open (3 MES) ${money(r3.peakOpenDollars)}, given back ${money(r3.givenBackDollars)}`);
      const moves = r3.events.filter((e) => e.kind === "STOP_MOVED");
      for (const e of r3.events) {
        if (e.kind === "P1_REACHED") md.push(`- ${fmtT(e.time)} P1 ${e.price} reached`);
        else if (e.kind === "EXIT") md.push(`- ${fmtT(e.time)} ${e.contract} out at ${e.price} (${e.reason}, ${e.points >= 0 ? "+" : ""}${e.points} pts)`);
      }
      if (moves.length) md.push(`- runner stop moved ${moves.length} times: first ${fmtT(moves[0].time)} -> ${moves[0].to}, last ${fmtT(moves[moves.length - 1].time)} -> ${moves[moves.length - 1].to}`);
      for (const c of r3.contracts) if (c.reason === "OPEN_MARK_TO_LAST_CLOSE") md.push(`- ${c.id} open, marked ${c.price} (${c.points >= 0 ? "+" : ""}${c.points} pts)`);
      if (!r3.events.some((e) => e.kind === "P1_REACHED")) md.push(`- P1 not reached`);
      md.push("");
    }
  }

  const text = md.join("\n");
  if (OUT) fs.writeFileSync(OUT, text);
  process.stdout.write(text + "\n");
}

main().catch((e) => { console.error(e); process.exit(1); });
