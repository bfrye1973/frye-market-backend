// Engine 28 Backtester — early profit protection runner (#435). RESEARCH ONLY.
//
// Reads the PAPER journal, the tracked not-executed trades and ES bars from the backend's
// read-only GET routes (or from a local cache dir), replays every trade under each variant
// and prints a markdown summary. Bars and journal bodies are cached OUTSIDE the repo
// (default /tmp/engine28-early-lock); never commit them (licensed market data).
//
// Usage:
//   node scripts/research/engine28EarlyLock/runEarlyLock.mjs [--cache /tmp/engine28-early-lock] [--offline]
//        [--out /tmp/early-lock-summary.md]
//
// No order, flag, env or live-code change. GET requests only.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  VARIANTS as OWNER_VARIANTS, EXPLORATORY_VARIANTS, capVariants, zwVariants, STOP_CAPS, CAP_LOCK_IDS, simulateTrade, summarize, parseNegZones, findZoneVisits,
} from "./earlyLock.core.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const BASE = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com";
const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const CACHE = arg("--cache", "/tmp/engine28-early-lock");
const OFFLINE = args.includes("--offline");
const OUT = arg("--out", null);
const VARIANTS = args.includes("--exploratory") ? [...OWNER_VARIANTS, ...EXPLORATORY_VARIANTS] : OWNER_VARIANTS;
const FORCE_TF = arg("--tf", null); // sensitivity check: manage every trade on one timeframe
const DPP = 5; // MES $ per point
const STRATEGY1 = "intraday_scalp@10m";
const SINCE = Date.parse("2026-11-25T00:00:00Z");
const PROXY_FROM = Date.parse("2026-11-16T00:00:00Z") / 1000;
// Entry price never traded at the fill time (Engine 8 PAPER fill bug). Run at the recorded
// entry, flagged, and also reported excluding them.
const KNOWN_BAD_FILL = new Set([
  "TRD-ES-intraday_scalp_10m-2026-11-30T11-00-57-315Z-2231",
  "TRD-ES-intraday_scalp_10m-2026-12-01T03-01-04-879Z-fc92",
  "TRD-ES-intraday_scalp_10m-2026-12-02T15-26-11-679Z-461a",
  "TRD-ES-intraday_scalp_10m-2026-12-03T06-01-10-126Z-6f94",
]);
const TODAY_ID = "TRD-ES-intraday_scalp_10m-2026-12-04T09-02-31-148Z-0d3a";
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

function completed(bars, tf, nowSec) {
  return bars
    .filter((b) => b.time + TF_SEC[tf] <= nowSec)
    .sort((a, b) => a.time - b.time);
}

// Owner zone file versions from git history (read only; the file is never edited).
function zoneVersions() {
  const rel = "services/core/data/es-smz-manual-zones.txt";
  const log = execFileSync("git", ["-C", REPO, "log", "--format=%H %ct", "--", rel], { encoding: "utf8" })
    .trim().split("\n").filter(Boolean).map((l) => {
      const [sha, ct] = l.split(" ");
      return { sha, t: Number(ct) };
    }).sort((a, b) => a.t - b.t);
  return log.map((v) => ({
    t: v.t,
    sha: v.sha,
    zones: parseNegZones(execFileSync("git", ["-C", REPO, "show", `${v.sha}:${rel}`], { encoding: "utf8" })),
  }));
}

const fmtT = (sec) => new Date(sec * 1000).toISOString().slice(5, 16).replace("T", " ") + "Z";
const money = (x) => `${x < 0 ? "-" : ""}$${Math.abs(Math.round(x)).toLocaleString("en-US")}`;

async function main() {
  const journal = await getJson("journal.json", `${BASE}/api/v1/trade-journal?limit=50`);
  const notExec = await getJson("not-executed.json", `${BASE}/api/v1/trade-journal/not-executed`);
  const bars = {};
  for (const tf of ["1m", "5m", "10m", "15m"]) {
    const body = await getJson(`bars_${tf}.json`, `${BASE}/api/v1/futures/ohlc?symbol=ES&timeframe=${tf}&limit=50000`);
    bars[tf] = Array.isArray(body) ? body : body.bars || [];
  }
  const nowSec = Math.max(...bars["1m"].map((b) => b.time)) + 60; // last 1m bar may be forming
  for (const tf of Object.keys(bars)) bars[tf] = completed(bars[tf], tf, nowSec - 60);
  const firstBar = Object.fromEntries(Object.entries(bars).map(([tf, b]) => [tf, b[0]?.time ?? Infinity]));

  // Finest timeframe that covers the entry; management starts at the first bar opening at/after entry.
  const barsAfter = (entrySec) => {
    if (FORCE_TF) {
      if (firstBar[FORCE_TF] > entrySec) return { tf: null, bars: [] }; // not covered: skip
      return { tf: FORCE_TF, bars: bars[FORCE_TF].filter((b) => b.time >= entrySec) };
    }
    for (const tf of ["1m", "5m", "10m", "15m"]) {
      if (firstBar[tf] <= entrySec) return { tf, bars: bars[tf].filter((b) => b.time >= entrySec) };
    }
    return { tf: null, bars: [] };
  };

  const versions = zoneVersions();
  const zonesAt = (sec) => {
    let z = [];
    for (const v of versions) if (v.t <= sec) z = v.zones;
    return z;
  };

  // ---- Sample 1: Strategy 1 PAPER journal trades since Nov 25 + tracked Engine 8 errors ----
  const s1 = [];
  for (const t of journal.trades || []) {
    if (t.strategyId !== STRATEGY1 || t.accountMode !== "PAPER") continue;
    const entryMs = Date.parse(t.entry?.time);
    if (!(entryMs >= SINCE)) continue;
    const op = t.openingPlan || {};
    const blocks = op.threeBlockManagement?.blocks || [];
    s1.push({
      key: t.tradeId,
      label: `${fmtT(entryMs / 1000)} ${t.direction} @${t.entry.price}`,
      source: "PAPER journal",
      direction: t.direction,
      entryPrice: Number(t.entry.price),
      entrySec: Math.ceil(entryMs / 1000),
      stopPrice: Number(op.officialStopPrice),
      targets: blocks.map((b) => Number(b.targetPrice)),
      badFill: KNOWN_BAD_FILL.has(t.tradeId),
    });
  }
  for (const t of notExec.trades || []) {
    if (t.strategyId !== STRATEGY1) continue;
    const entryMs = Date.parse(t.entryTime);
    // Planned levels: C1 = zone touch / T1, C2/C3 = target-zone midline. The Nov 27 short's
    // C2/C3 closed on the profit lock, so its midline comes from the owner zone in force.
    let targets = t.legs.map((l) => Number(l.exitPrice));
    if (t.legs.some((l) => /PROFIT_LOCK/.test(l.exitReason))) {
      const zones = zonesAt(entryMs / 1000);
      const tz = zones.filter((z) => z.hi < t.entryPrice).sort((a, b) => b.hi - a.hi)
        .find((z) => Math.abs(z.hi - 7205) < 1) || null;
      if (!tz) continue;
      const mid = Math.ceil(tz.mid / 0.25 - 1e-9) * 0.25;
      targets = [Number(t.legs[0].exitPrice), mid, mid];
    }
    s1.push({
      key: t.tradeId,
      label: `${fmtT(entryMs / 1000)} ${t.direction} @${t.entryPrice}`,
      source: "Engine 8 error (tracked)",
      direction: t.direction,
      entryPrice: Number(t.entryPrice),
      entrySec: Math.ceil(entryMs / 1000),
      stopPrice: Number(t.stopPrice),
      targets,
      badFill: false,
    });
  }
  s1.sort((a, b) => a.entrySec - b.entrySec);
  const zoneStop = (dir, z) => (dir === "SHORT"
    ? Math.ceil((z.hi * 1.0025) / 0.25 - 1e-9) * 0.25
    : Math.floor((z.lo * 0.9975) / 0.25 + 1e-9) * 0.25);
  for (const t of s1) {
    const cands = [...versions].filter((v) => v.t <= t.entrySec).reverse().concat(versions.filter((v) => v.t > t.entrySec));
    for (const v of cands) {
      const z = v.zones.find((x) => Math.abs(zoneStop(t.direction, x) - t.stopPrice) <= 0.5
        && (t.direction === "SHORT" ? x.hi >= t.entryPrice - 1 : x.lo <= t.entryPrice + 1));
      if (z) { t.entryZone = z; t.entryZoneAsOf = v.t <= t.entrySec ? "as of entry" : "later version"; break; }
    }
  }

  // ---- Sample 2: zone-visit proxy (owner NEG zones as of each time, same plan rules) ----
  const det = [
    ...bars["15m"].filter((b) => b.time >= PROXY_FROM && b.time < firstBar["10m"]).map((b) => ({ ...b, tf: "15m" })),
    ...bars["10m"].filter((b) => b.time >= PROXY_FROM).map((b) => ({ ...b, tf: "10m" })),
  ];
  const visits = [
    ...findZoneVisits({ bars: det.filter((b) => b.tf === "15m"), barSeconds: 900, zonesAt }),
    ...findZoneVisits({ bars: det.filter((b) => b.tf === "10m"), barSeconds: 600, zonesAt }),
  ].sort((a, b) => a.entryTime - b.entryTime);
  // One trade at a time: the next visit must start after the LIVE baseline trade closed.
  const s2 = [];
  let busyUntil = -Infinity;
  for (const v of visits) {
    if (v.entryTime < busyUntil) continue;
    const { bars: mb } = barsAfter(v.entryTime);
    if (!mb.length) continue;
    const live = simulateTrade({ direction: v.direction, entryPrice: v.entryPrice, stopPrice: v.stop, targets: v.targets, bars: mb, variant: VARIANTS[0] });
    const lastExit = Math.max(...live.contracts.map((c) => c.time || 0));
    busyUntil = live.open ? Infinity : lastExit + 1;
    s2.push({
      key: `ZV-${v.entryTime}-${v.direction}`,
      label: `${fmtT(v.entryTime)} ${v.direction} @${v.entryPrice} zone ${v.zone.lo}-${v.zone.hi}`,
      source: "Zone-visit proxy",
      direction: v.direction,
      entryPrice: v.entryPrice,
      entrySec: v.entryTime,
      stopPrice: v.stop,
      targets: v.targets,
      badFill: false,
      entryZone: v.zone,
    });
  }

  const run = (allTrades, variants = VARIANTS) => {
    const trades = allTrades.filter((t) => barsAfter(t.entrySec).bars.length > 0);
    const byVariant = new Map();
    for (const v of variants) byVariant.set(v.id, []);
    for (const t of trades) {
      const { tf, bars: mb } = barsAfter(t.entrySec);
      t.tf = tf;
      for (const v of variants) {
        const r = simulateTrade({ direction: t.direction, entryPrice: t.entryPrice, stopPrice: t.stopPrice, targets: t.targets, bars: mb, variant: v, dollarsPerPoint: DPP, entryZone: t.entryZone });
        r.key = t.key;
        byVariant.get(v.id).push(r);
      }
    }
    const baseId = ["LIVE", "NOCAP+LIVE", "ZONE+LIVE"].find((k) => byVariant.has(k));
    const base = new Map(byVariant.get(baseId).map((r) => [r.key, r]));
    return { byVariant, base, summaries: variants.map((v) => ({ v, s: summarize(byVariant.get(v.id), base) })) };
  };

  const md = [];
  const table = (title, res) => {
    md.push(`#### ${title}`, "");
    md.push("| Variant | Trades | Net $ | Win rate | Avg win | Avg loss | Profit given back | Big winners cut | Losers improved | Max drawdown |");
    md.push("|---|---|---|---|---|---|---|---|---|---|");
    for (const { v, s } of res.summaries) {
      md.push(`| ${v.id} | ${s.trades}${s.open ? ` (${s.open} open)` : ""} | ${money(s.netDollars)} | ${s.winRate}% | ${money(s.avgWin)} | ${money(s.avgLoss)} | ${money(s.givenBackDollars)} | ${s.bigWinnersCut} of ${s.bigWinners} | ${s.losersImproved} | ${money(s.maxDrawdownDollars)} |`);
    }
    md.push("");
  };
  const perTrade = (trades, res) => {
    md.push(`| Trade | Source | Bars | ${VARIANTS.map((v) => v.id).join(" | ")} |`);
    md.push(`|---|---|---|${VARIANTS.map(() => "---").join("|")}|`);
    for (const t of trades) {
      if (!res.byVariant.get("LIVE").some((x) => x.key === t.key)) continue; // no bar coverage
      const cells = VARIANTS.map((v) => {
        const r = res.byVariant.get(v.id).find((x) => x.key === t.key);
        return `${money(r.dollars)}${r.open ? "*" : ""}`;
      });
      md.push(`| ${t.label}${t.badFill ? " (bad fill)" : ""} | ${t.source} | ${t.tf} | ${cells.join(" | ")} |`);
    }
    md.push("", "`*` still open: marked to the last completed bar close.", "");
  };

  const r1 = run(s1);
  const good = s1.filter((t) => !t.badFill);
  const r1good = run(good);
  const r2 = run(s2);

  md.push("## Early profit protection backtest (#435, Dec 4 2026)", "");
  md.push(`Data as of ${fmtT(nowSec - 60)} (last completed 1m bar). 3 MES at $5/pt. Stop first when stop and target share a bar. Stop moves use completed bars only.`, "");
  md.push("### Sample 1: Strategy 1 PAPER trades since Nov 25 + tracked Engine 8 errors", "");
  table("All (bad fills run at their recorded entry)", r1);
  table("Excluding the 4 bad fills", r1good);
  perTrade(s1, r1);
  md.push("### Sample 2: zone-visit proxy, Nov 16 to now (owner NEG zones as of each time)", "");
  table(`Zone-visit proxy (${s2.length} trades)`, r2);
  const all = run([...good, ...s2].sort((a, b) => a.entrySec - b.entrySec));
  table("Combined: sample 1 without bad fills + proxy", all);

  // ---- Stop caps (owner addition Dec 4 08:20 AZ), alone and crossed with the locks ----
  const CV = capVariants();
  const capSection = (title, trades) => {
    const res = run(trades, CV);
    const rows = res.summaries.map(({ v, s }) => {
      const list = res.byVariant.get(v.id);
      const noCap = new Map(res.byVariant.get(`NOCAP+${v.lockId}`).map((r) => [r.key, r]));
      const shakeouts = v.stopCapPoints == null ? 0 : list.filter((r) => r.protectiveStopOut && noCap.get(r.key).dollars > 0).length;
      const capStops = list.filter((r) => r.protectiveStopOut).length;
      const losers = list.filter((r) => r.dollars <= 0 && r.dollars < 0);
      const avgLossPerContract = losers.length ? losers.reduce((a, r) => a + r.dollars, 0) / losers.length / 3 : 0;
      return { v, s, shakeouts, capStops, avgLossPerContract };
    });
    md.push(`#### ${title}: caps alone (live lock rules)`, "");
    md.push("| Stop | Net $ | Win rate | Avg loss / contract | Initial-stop exits | Shakeouts (stopped, would have won) | Max drawdown |");
    md.push("|---|---|---|---|---|---|---|");
    for (const row of rows.filter((x) => x.v.lockId === "LIVE")) {
      md.push(`| ${row.v.stopCapPoints == null ? "Zone stop (no cap)" : `Cap ${row.v.stopCapPoints}`} | ${money(row.s.netDollars)} | ${row.s.winRate}% | ${money(row.avgLossPerContract)} | ${row.capStops} of ${row.s.trades} | ${row.shakeouts} | ${money(row.s.maxDrawdownDollars)} |`);
    }
    md.push("", `#### ${title}: net $ grid (rows = stop, columns = lock)`, "");
    md.push(`| Stop | ${CAP_LOCK_IDS.join(" | ")} |`, `|---|${CAP_LOCK_IDS.map(() => "---").join("|")}|`);
    for (const cap of STOP_CAPS) {
      const cells = CAP_LOCK_IDS.map((id) => money(rows.find((x) => x.v.lockId === id && x.v.stopCapPoints === cap).s.netDollars));
      md.push(`| ${cap == null ? "No cap" : `S${cap}`} | ${cells.join(" | ")} |`);
    }
    md.push("", `#### ${title}: top 8 combinations by net $`, "");
    md.push("| Combination | Net $ | Win rate | Avg loss / contract | Shakeouts | Big winners cut | Profit given back | Max drawdown |");
    md.push("|---|---|---|---|---|---|---|---|");
    for (const row of [...rows].sort((a, b) => b.s.netDollars - a.s.netDollars).slice(0, 8)) {
      md.push(`| ${row.v.id} | ${money(row.s.netDollars)} | ${row.s.winRate}% | ${money(row.avgLossPerContract)} | ${row.shakeouts} | ${row.s.bigWinnersCut} of ${row.s.bigWinners} | ${money(row.s.givenBackDollars)} | ${money(row.s.maxDrawdownDollars)} |`);
    }
    md.push("");
    return res;
  };
  md.push("### Stop caps (owner addition, Dec 4 08:20 AZ)", "");
  md.push("Stop = zone stop (0.25% beyond the far edge) but never more than N points from entry; a closer zone stop is kept. Shakeout = the capped stop took all 3 contracts out on a trade that finished positive with the zone stop under the same lock rule.", "");
  capSection("Sample 1 without bad fills", good);
  capSection("Sample 1 all (bad fills at recorded entry)", s1);
  capSection("Zone-visit proxy", s2);
  const capAll = capSection("Combined (sample 1 without bad fills + proxy)", [...good, ...s2].sort((a, b) => a.entrySec - b.entrySec));
  const capToday = run(s1.filter((t) => t.key === TODAY_ID), CV);
  if (capToday.byVariant.get("NOCAP+LIVE").length) {
    md.push("#### Today under each cap", "");
    md.push(`| Stop | ${CAP_LOCK_IDS.join(" | ")} |`, `|---|${CAP_LOCK_IDS.map(() => "---").join("|")}|`);
    for (const cap of STOP_CAPS) {
      const cells = CAP_LOCK_IDS.map((id) => {
        const r = capToday.byVariant.get(`${cap == null ? "NOCAP" : `S${cap}`}+${id}`)[0];
        return `${money(r.dollars)}${r.open ? "*" : ""}${r.protectiveStopOut ? " (stopped " + r.initialStop + ")" : ""}`;
      });
      md.push(`| ${cap == null ? "No cap" : `S${cap}`} | ${cells.join(" | ")} |`);
    }
    md.push("");
  }
  void capAll;

  // ---- Zone-width stops ZW10/15/20 (owner addition Dec 4 08:29 AZ) ----
  const ZV = zwVariants();
  md.push("### Zone-width stops (owner addition, Dec 4 08:29 AZ)", "");
  md.push("Stop = 10/15/20% of the entry zone width beyond the far edge (min 2 pts, outward to the tick), alone and with cap 25. P1F20 = C1 at +20, no breakeven jump for C2/C3. Shakeout = stopped on all 3 contracts where the live zone stop with the same lock finished positive.", "");
  md.push("Entry zones (sample 1): " + s1.map((t) => `${t.label.split(" @")[0]}: ${t.entryZone ? `${t.entryZone.lo}-${t.entryZone.hi} (${t.entryZoneAsOf})` : "not found"}`).join("; "), "");
  const zwStats = (trades) => {
    const res = run(trades.filter((t) => t.entryZone), ZV);
    const out = new Map();
    for (const { v, s } of res.summaries) {
      const list = res.byVariant.get(v.id);
      const ref = new Map(res.byVariant.get(`ZONE+${v.lockId}`).map((r) => [r.key, r]));
      const shake = v.id.startsWith("ZONE+") ? 0 : list.filter((r) => r.protectiveStopOut && ref.get(r.key).dollars > 0).length;
      const losers = list.filter((r) => r.dollars < 0);
      const alp = losers.length ? losers.reduce((a, r) => a + r.dollars, 0) / losers.length / 3 : 0;
      out.set(v.id, { v, s, shake, alp, list });
    }
    return out;
  };
  const zReal = zwStats(good);
  const zAll = zwStats([...good, ...s2].sort((a, b) => a.entrySec - b.entrySec));
  const zToday = zwStats(s1.filter((t) => t.key === TODAY_ID));
  md.push("| Stop + lock | Net $ (real) | Net $ (all) | Win rate (all) | Shakeouts (all) | Avg loss / contract (all) | Big winners cut (all) | Max drawdown (all) | Today |");
  md.push("|---|---|---|---|---|---|---|---|---|");
  for (const v of ZV) {
    const a = zAll.get(v.id);
    const rl = zReal.get(v.id);
    const td = zToday.get(v.id)?.list[0];
    const tdTxt = td ? `${money(td.dollars)}${td.open ? " open" : ""}${td.protectiveStopOut ? ` (stopped ${td.initialStop})` : ""}` : "n/a";
    md.push(`| ${v.id} | ${money(rl.s.netDollars)} | ${money(a.s.netDollars)} | ${a.s.winRate}% | ${a.shake} | ${money(a.alp)} | ${a.s.bigWinnersCut} of ${a.s.bigWinners} | ${money(a.s.maxDrawdownDollars)} | ${tdTxt} |`);
  }
  md.push("");

  // Today's trade line by line.
  const today = s1.find((t) => t.key === TODAY_ID);
  if (today && r1.byVariant.get("LIVE").some((x) => x.key === TODAY_ID)) {
    md.push(`### Today: ${today.label}, stop ${today.stopPrice}, targets ${today.targets.join(" / ")}`, "");
    for (const v of VARIANTS) {
      const r = r1.byVariant.get(v.id).find((x) => x.key === TODAY_ID);
      md.push(`**${v.id}** (${v.label}): ${money(r.dollars)}${r.open ? " (open, marked to last close)" : ""}; best open ${money(r.peakOpenDollars)}, given back ${money(r.givenBackDollars)}`);
      const moves = r.events.filter((e) => e.kind === "STOP_MOVED");
      if (moves.length) {
        const f = moves[0];
        md.push(`- ${fmtT(f.time)} stop ${f.from} -> ${f.to} (${f.reason}, best +${f.best})`);
        if (moves.length > 1) {
          const l = moves[moves.length - 1];
          md.push(`- stop tightened ${moves.length - 1} more times; last ${fmtT(l.time)} -> ${l.to} (best +${l.best})`);
        }
      }
      for (const e of r.events) {
        if (e.kind === "STOP_MOVED") continue;
        else if (e.kind === "EXIT") md.push(`- ${fmtT(e.time)} ${e.contract} out at ${e.price} (${e.reason}, ${e.points >= 0 ? "+" : ""}${e.points} pts)`);
        else if (e.kind === "P1_REACHED") md.push(`- ${fmtT(e.time)} P1 ${e.price} reached`);
      }
      for (const c of r.contracts) if (c.reason === "OPEN_MARK_TO_LAST_CLOSE") md.push(`- ${c.id} still open, ${c.price} (${c.points} pts)`);
      md.push("");
    }
  }
  md.push("### Proxy trades", "");
  perTrade(s2, r2);

  const text = md.join("\n");
  if (OUT) fs.writeFileSync(OUT, text);
  process.stdout.write(text + "\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
