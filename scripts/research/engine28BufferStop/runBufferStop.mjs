// Engine 28 Backtester — approach-buffer stop test runner (owner request Dec 8 2026). RESEARCH ONLY.
//
// Trade sources:
//   (a) Strategy 1 PAPER journal trades (/api/v1/trade-journal); known bad fills (#659 list) are listed but
//       left out of totals
//   (b) tracked not-executed trades (/api/v1/trade-journal/not-executed)
//   (c) Engine 3 v7 / v5 held calls (2+ checks) with Engine 4 confirmation in Replay (records from
//       fetchChecks.mjs), first qualifying check per call episode, price at the call = entry
// Owner zones come from the git history of services/core/data/es-smz-manual-zones.txt (read only).
// Reads only cached files (see README). Never commit bars, snapshots or journal bodies.
//
// Usage: node scripts/research/engine28BufferStop/runBufferStop.mjs [--cache DIR] [--out FILE.md]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  BUFFERS, STOP_VARIANTS, parseNegZones, entryLocation, stopFor, liveP1, targetZoneFor, roundTowardEntry,
  simulateTrade, summarize, findHeldConfirmedCalls, midGap,
} from "./bufferStop.core.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CACHE = arg("--cache", "/tmp/engine28-buffer-stop");
const OUT = arg("--out", null);
const STRATEGY1 = "intraday_scalp@10m";
const KNOWN_BAD_FILL = new Set([
  "TRD-ES-intraday_scalp_10m-2026-11-30T11-00-57-315Z-2231",
  "TRD-ES-intraday_scalp_10m-2026-12-01T03-01-04-879Z-fc92",
  "TRD-ES-intraday_scalp_10m-2026-12-02T15-26-11-679Z-461a",
  "TRD-ES-intraday_scalp_10m-2026-12-03T06-01-10-126Z-6f94",
]);
const TF_SEC = { "1m": 60, "5m": 300, "10m": 600, "15m": 900 };
const raw = (f) => JSON.parse(fs.readFileSync(path.join(CACHE, "raw", f), "utf8"));
const barsOf = (b) => (Array.isArray(b) ? b : b?.bars || []);

// ---------- bars: archive + live, completed only ----------
function loadBars() {
  const out = {};
  for (const tf of Object.keys(TF_SEC)) {
    const m = new Map();
    for (const f of [`arch_${tf}.json`, `live_${tf}.json`]) {
      if (!fs.existsSync(path.join(CACHE, "raw", f))) continue;
      for (const b of barsOf(raw(f))) if (!m.has(b.time)) m.set(b.time, { time: b.time, open: +b.open, high: +b.high, low: +b.low, close: +b.close });
    }
    out[tf] = [...m.values()].sort((a, b) => a.time - b.time);
  }
  const lastOpen = out["1m"][out["1m"].length - 1].time; // newest 1m bar may be forming: drop it
  for (const tf of Object.keys(out)) out[tf] = out[tf].filter((b) => b.time + TF_SEC[tf] <= lastOpen);
  return out;
}

function marketClosedGap(aSec, bSec) {
  const gap = bSec - aSec;
  if (gap <= 75 * 60) return true;
  if (new Date(bSec * 1000).getUTCHours() === 23 && gap <= 6 * 3600) return true; // early close (holiday) -> Globex reopen
  const a = new Date(aSec * 1000);
  const b = new Date(bSec * 1000);
  return (a.getUTCDay() === 5 || a.getUTCDay() === 6) && (b.getUTCDay() === 0 || b.getUTCDay() === 1) && gap <= 3 * 86400;
}

function zoneVersions() {
  const rel = "services/core/data/es-smz-manual-zones.txt";
  return execFileSync("git", ["-C", REPO, "log", "--format=%H %ct", "--", rel], { encoding: "utf8" })
    .trim().split("\n").filter(Boolean).map((l) => { const [sha, ct] = l.split(" "); return { sha, t: Number(ct) }; })
    .sort((a, b) => a.t - b.t)
    .map((v) => ({ ...v, zones: parseNegZones(execFileSync("git", ["-C", REPO, "show", `${v.sha}:${rel}`], { encoding: "utf8" })) }));
}

const fmtT = (sec) => new Date(sec * 1000).toISOString().slice(5, 16).replace("T", " ") + "Z";
const money = (x) => (x == null ? "-" : `${x < 0 ? "-" : ""}$${Math.abs(Math.round(x)).toLocaleString("en-US")}`);
const pct = (x) => (x == null ? "-" : `${Math.round(x)}%`);

function readChecks() {
  const dir = path.join(CACHE, "checks");
  const all = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jsonl")).sort()) {
    const m = new Map();
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line); m.set(r.hhmm, r); } catch { /* torn line */ }
    }
    all.push(...m.values());
  }
  return all.filter((c) => c.utc).sort((a, b) => Date.parse(a.utc) - Date.parse(b.utc));
}

async function main() {
  const bars = loadBars();
  const asOf = bars["1m"][bars["1m"].length - 1].time;
  const firstBar = Object.fromEntries(Object.entries(bars).map(([tf, b]) => [tf, b[0]?.time ?? Infinity]));
  const barsAfter = (sec) => {
    for (const tf of Object.keys(TF_SEC)) {
      if (firstBar[tf] > sec) continue;
      const list = bars[tf].filter((b) => b.time >= sec);
      if (list.length && list[0].time - sec <= TF_SEC[tf] + 600) return { tf, bars: list };
    }
    return { tf: null, bars: [] };
  };
  const versions = zoneVersions();
  const zonesAt = (sec) => { let z = []; for (const v of versions) if (v.t <= sec) z = v.zones; return z; };

  // ---------- (a) + (b) real trades ----------
  const journal = raw("journal.json");
  const notExec = raw("notexec.json");
  const real = [];
  for (const t of journal.trades || []) {
    if (t.strategyId !== STRATEGY1 || t.accountMode !== "PAPER") continue;
    const ms = Date.parse(t.entry?.time);
    const blocks = t.openingPlan?.threeBlockManagement?.blocks || [];
    real.push({ key: t.tradeId, source: KNOWN_BAD_FILL.has(t.tradeId) ? "PAPER journal (bad fill, not in totals)" : "PAPER journal", badFill: KNOWN_BAD_FILL.has(t.tradeId),
      direction: t.direction, entryPrice: Number(t.entry.price), entrySec: Math.ceil(ms / 1000), officialStop: Number(t.openingPlan?.officialStopPrice),
      recordedTargets: blocks.map((b) => Number(b.targetPrice)), liveDollars: Number(t.summary?.realizedPnL ?? NaN), liveStatus: t.status });
  }
  for (const t of notExec.trades || []) {
    if (t.strategyId !== STRATEGY1) continue;
    real.push({ key: t.tradeId, source: "Tracked (Engine 8 error)", direction: t.direction, entryPrice: Number(t.entryPrice), entrySec: Math.ceil(Date.parse(t.entryTime) / 1000),
      officialStop: Number(t.stopPrice), recordedTargets: t.legs.map((l) => Number(l.exitPrice)) });
  }
  for (const t of real) {
    // Entry zone = owner zone as of entry whose 0.25% stop equals the official stop (else a later version).
    const cands = versions.filter((v) => v.t <= t.entrySec).reverse().concat(versions.filter((v) => v.t > t.entrySec));
    for (const v of cands) {
      const z = v.zones.find((x) => Math.abs(stopFor({ variant: "S0", direction: t.direction, entryPrice: t.entryPrice, zone: x, where: "INSIDE" }).stop - t.officialStop) <= 0.5
        && t.entryPrice >= x.lo - 0.3 * (x.hi - x.lo) && t.entryPrice <= x.hi + 0.3 * (x.hi - x.lo));
      if (!z) continue;
      t.entryZone = z;
      t.zones = v.zones;
      t.zoneAsOf = v.t <= t.entrySec ? "as of entry" : "later version";
      break;
    }
    if (!t.entryZone) { t.skip = "entry zone not found in owner zones"; continue; }
    const beyond = t.direction === "LONG" ? t.zones.filter((z) => z.lo > t.entryZone.hi).sort((a, b) => a.lo - b.lo) : t.zones.filter((z) => z.hi < t.entryZone.lo).sort((a, b) => b.hi - a.hi);
    const p2rec = t.recordedTargets[1];
    t.targetZone = beyond.find((z) => Math.abs(roundTowardEntry(t.direction, z.mid) - p2rec) <= 0.5) || targetZoneFor(t.direction, t.entryPrice, t.entryZone, t.zones);
    if (!t.targetZone) { t.skip = "no target zone"; continue; }
    const p2 = roundTowardEntry(t.direction, t.targetZone.mid);
    t.targets = [liveP1({ direction: t.direction, entryPrice: t.entryPrice, entryZone: t.entryZone, targetZone: t.targetZone }).p1, p2, p2];
  }

  // ---------- (c) Replay calls ----------
  const checks = readChecks();
  const checkDays = [...new Set(checks.map((c) => c.date))].sort();
  const e4UnknownDays = [...new Set(checks.filter((c) => c.e4Unavailable).map((c) => c.date))].sort();
  // Real trades occupy their S0 window (one Strategy 1 trade at a time).
  const realWindows = [];
  for (const t of real.filter((x) => !x.skip && !x.badFill)) {
    const { bars: mb } = barsAfter(t.entrySec);
    const r = simulateTrade({ direction: t.direction, entryPrice: t.entryPrice, stopPrice: t.officialStop, targets: t.targets, bars: mb });
    realWindows.push([t.entrySec - 20 * 60, r.open ? Infinity : r.exitTime + 60, t.direction]);
  }
  const buildReplay = (calls, tag) => {
    const out = [];
    const notes = { callsTotal: calls.length, notInBuffer20: 0, inside: 0, noTargetZone: 0, duringReal: 0, overlapping: 0, duplicateEngine: 0, noBars: 0, zoneNotOwner: 0 };
    let busyUntil = -Infinity;
    let lastCall = null;
    for (const c of calls) {
      const sec = Math.ceil(Date.parse(c.utc) / 1000);
      const z = c.zone;
      const zones = zonesAt(sec);
      const owner = zones.find((x) => Math.abs(x.lo - z.lo) <= 0.5 && Math.abs(x.hi - z.hi) <= 0.5);
      const zone = owner || { lo: z.lo, hi: z.hi, mid: (z.lo + z.hi) / 2 };
      const loc = entryLocation({ direction: c.direction, entryPrice: c.price, zone, buffer: BUFFERS[0] });
      if (loc.where === "INSIDE") { notes.inside += 1; continue; }
      if (loc.where !== "BUFFER") { notes.notInBuffer20 += 1; continue; }
      if (lastCall && lastCall.direction === c.direction && sec - lastCall.sec <= 30 * 60 && lastCall.zone.lo === zone.lo) { notes.duplicateEngine += 1; continue; }
      if (realWindows.some(([a, b]) => sec >= a && sec < b)) { notes.duringReal += 1; continue; }
      if (sec < busyUntil) { notes.overlapping += 1; continue; }
      const tz = targetZoneFor(c.direction, c.price, zone, zones);
      if (!tz) { notes.noTargetZone += 1; continue; }
      const { bars: mb } = barsAfter(sec);
      if (!mb.length) { notes.noBars += 1; continue; }
      if (!owner) notes.zoneNotOwner += 1;
      const p2 = roundTowardEntry(c.direction, tz.mid);
      const t = { key: `${tag}-${c.engine}-${sec}-${c.direction}`, source: `Replay ${c.engine} call`, engine: c.engine, direction: c.direction, entryPrice: c.price, entrySec: sec,
        entryZone: zone, targetZone: tz, zoneFromOwner: !!owner, targets: [liveP1({ direction: c.direction, entryPrice: c.price, entryZone: zone, targetZone: tz }).p1, p2, p2] };
      const s0 = simulateTrade({ direction: t.direction, entryPrice: t.entryPrice, stopPrice: stopFor({ variant: "S0", direction: t.direction, entryPrice: t.entryPrice, zone, where: "BUFFER" }).stop, targets: t.targets, bars: mb });
      busyUntil = s0.open ? Infinity : s0.exitTime + 60;
      lastCall = { direction: c.direction, sec, zone };
      out.push(t);
    }
    return { trades: out, notes };
  };
  const main = buildReplay(findHeldConfirmedCalls(checks.filter((c) => !c.e4Unavailable)), "RC");
  const replay = main.trades;
  const notes = main.notes;
  // Sensitivity only (not the owner's question): same calls without the Engine 4 condition, all days read.
  const loose = buildReplay(findHeldConfirmedCalls(checks, { requireEngine4: false }), "RL");
  const replayLoose = loose.trades;

  // ---------- simulate ----------
  const simAll = (t, n) => {
    const { tf, bars: mb } = barsAfter(t.entrySec);
    t.tf = tf;
    // coverage: gaps that are not the market close make the trade UNKNOWN
    const out = {};
    for (const b of BUFFERS) {
      const loc = entryLocation({ direction: t.direction, entryPrice: t.entryPrice, zone: t.entryZone, buffer: b });
      out[b.id] = { loc, by: {} };
      for (const v of STOP_VARIANTS) {
        const st = stopFor({ variant: v.id, direction: t.direction, entryPrice: t.entryPrice, zone: t.entryZone, where: loc.where });
        const r = simulateTrade({ direction: t.direction, entryPrice: t.entryPrice, stopPrice: st.stop, targets: t.targets, bars: mb, contracts: n });
        const used = mb.filter((x) => x.time <= r.exitTime);
        let gap = null;
        for (let i = 1; i < used.length; i += 1) if (used[i].time - used[i - 1].time > 75 * 60 && !marketClosedGap(used[i - 1].time, used[i].time)) { gap = [used[i - 1].time, used[i].time]; break; }
        out[b.id].by[v.id] = { ...r, key: t.key, rule: st.rule, gap };
      }
    }
    return out;
  };
  const usable = (t) => !t.skip;
  const realUse = real.filter(usable);
  for (const t of [...realUse, ...replay, ...replayLoose]) t.sim = { 3: simAll(t, 3), 2: simAll(t, 2) };

  const md = [];
  md.push(`Data as of ${fmtT(asOf)} (last completed 1m bar). MES $5/pt. Bars: finest available at each entry (1m from ${fmtT(firstBar["1m"])}, 5m from ${fmtT(firstBar["5m"])}, 10m from ${fmtT(firstBar["10m"])}, 15m before). Replay checks read: ${checkDays[0]} to ${checkDays[checkDays.length - 1]} (${checks.length} checks)${e4UnknownDays.length ? `; Engine 4 not readable (snapshots expired) on ${e4UnknownDays.join(", ")}` : ""}.`, "");

  const groups = [
    ["Real trades: journal (good fills) + tracked", realUse.filter((t) => !t.badFill)],
    ["Replay calls (Engine 3 held 2+ checks + Engine 4)", replay],
    ["Combined", [...realUse.filter((t) => !t.badFill), ...replay]],
    ["Sensitivity: Replay held calls, Engine 4 NOT required", replayLoose],
  ];
  const rowsFor = (list, n, b) => {
    const inBuf = list.filter((t) => t.sim[n][b.id].loc.where === "BUFFER");
    const s0 = new Map(inBuf.map((t) => [t.key, t.sim[n][b.id].by.S0]));
    return { count: inBuf.length, rows: STOP_VARIANTS.map((v) => ({ v, s: summarize(inBuf.map((t) => t.sim[n][b.id].by[v.id]), s0) })) };
  };
  const results = {};
  for (const n of [3, 2]) {
    md.push(`### ${n} MES (${n === 3 ? "C1 at P1, C2/C3 at the target-zone midline" : "C1 at P1, C2 at the target-zone midline"})`, "");
    for (const b of BUFFERS) {
      md.push(`#### Buffer ${b.label}`, "");
      md.push("| Group | Variant | Trades in buffer | Net $ | Win rate | Winners stopped out | Losers saved | Avg loss | Largest loss | Avg stop (pts) |");
      md.push("|---|---|---|---|---|---|---|---|---|---|");
      for (const [g, list] of groups) {
        const res = rowsFor(list, n, b);
        results[`${n}-${b.id}-${g}`] = res;
        for (const { v, s } of res.rows) {
          md.push(`| ${g} | ${v.id} | ${s.trades}${s.open ? ` (${s.open} open)` : ""} | ${money(s.netDollars)} | ${s.trades - s.open ? `${pct(s.winRate)} (${s.wins}W ${s.breakevens}BE ${s.losses}L)` : "-"} | ${v.id === "S0" ? "-" : `${s.winnersStoppedOut}${s.winnersStoppedOut ? ` (-${money(s.winnersStoppedOutDollars).slice(1)})` : ""}`} | ${v.id === "S0" ? "-" : s.losersSaved} | ${money(s.avgLoss)} | ${money(s.largestLoss)} | ${s.avgStopPoints ?? "-"} |`);
        }
      }
      md.push("");
    }
  }

  // ---------- real trades line by line ----------
  md.push("### Real trades line by line (3 MES)", "");
  md.push("| Trade | Source | Bars | Zone -> target | Where (20% / 15%) | Stops S0 / S1 / S2 (in buffer) | P1 / P2 | S0 $ | S1 $ (20%) | S2 $ (20%) | S1 $ (15%) | S2 $ (15%) | Live journal $ |");
  md.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const t of real.sort((a, b) => a.entrySec - b.entrySec)) {
    const label = `${fmtT(t.entrySec)} ${t.direction} @${t.entryPrice}`;
    if (t.skip) { md.push(`| ${label} | ${t.source} | - | ${t.skip} | - | - | - | - | - | - | - | - | ${money(t.liveDollars)} |`); continue; }
    const s = t.sim[3];
    const where = (b) => `${s[b].loc.where}${s[b].loc.where === "INSIDE" ? "" : ` ${s[b].loc.distance}`}`;
    const stops = ["S0", "S1", "S2"].map((v) => stopFor({ variant: v, direction: t.direction, entryPrice: t.entryPrice, zone: t.entryZone, where: "BUFFER" }).stop).join(" / ");
    const cell = (b, v) => { const r = s[b].by[v]; return `${money(r.dollars)}${r.open ? "*" : ""}${r.gap ? "?" : ""}`; };
    md.push(`| ${label} | ${t.source} | ${t.tf} | ${t.entryZone.lo}-${t.entryZone.hi} -> ${t.targetZone.lo}-${t.targetZone.hi} | ${where("B20")} / ${where("B15")} | ${stops} | ${t.targets[0]} / ${t.targets[1]} | ${cell("B20", "S0")} | ${cell("B20", "S1")} | ${cell("B20", "S2")} | ${cell("B15", "S1")} | ${cell("B15", "S2")} | ${Number.isFinite(t.liveDollars) ? money(t.liveDollars) : "-"} |`);
  }
  md.push("", "INSIDE = entry between the zone lines (S0 in every variant). Distances in points beyond the near edge. `*` still open (marked to the last close). `?` bar gap that is not the market close.", "");

  const badFillNote = (t) => {
    const b = real.find((x) => x.badFill && x.direction === t.direction && Math.abs(x.entrySec - t.entrySec) <= 20 * 60);
    return b ? ` (approval behind journal trade ${fmtT(b.entrySec)}, bad fill @${b.entryPrice})` : "";
  };
  // ---------- replay calls list ----------
  md.push("### Replay calls in the 20% buffer (3 MES)", "");
  md.push("| Call | Engine | Bars | Zone -> target | Distance (pts) / in 15% band | Stops S0 / S1 / S2 | P1 / P2 | S0 $ | S1 $ | S2 $ | S0 worst (pts) |");
  md.push("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const t of replay) {
    const s = t.sim[3].B20;
    const in15 = t.sim[3].B15.loc.where === "BUFFER" ? "yes" : "no";
    const cell = (v) => `${money(s.by[v].dollars)}${s.by[v].open ? "*" : ""}${s.by[v].gap ? "?" : ""}`;
    md.push(`| ${fmtT(t.entrySec)} ${t.direction} @${t.entryPrice}${badFillNote(t)} | ${t.engine} | ${t.tf} | ${t.entryZone.lo}-${t.entryZone.hi}${t.zoneFromOwner ? "" : " (not an owner zone)"} -> ${t.targetZone.lo}-${t.targetZone.hi} | ${s.loc.distance} / ${in15} | ${["S0", "S1", "S2"].map((v) => s.by[v].stopPrice).join(" / ")} | ${t.targets[0]} / ${t.targets[1]} | ${cell("S0")} | ${cell("S1")} | ${cell("S2")} | ${s.by.S0.maxAdversePoints} |`);
  }
  md.push("", `Replay call filter: ${notes.callsTotal} held + Engine 4 confirmed call episodes; ${notes.inside} inside the zone, ${notes.notInBuffer20} beyond the 20% buffer or on the far side, ${notes.duplicateEngine} same call from the other engine version, ${notes.duringReal} during a real trade (or within 20 min before it), ${notes.overlapping} while an earlier call's trade was still open (S0), ${notes.noTargetZone} with no target zone, ${notes.noBars} without bars -> ${replay.length} in the buffer${notes.zoneNotOwner ? ` (${notes.zoneNotOwner} on a zone not in the owner file at that time)` : ""}.`, "");

  md.push("### Sensitivity calls in the 20% buffer (Engine 4 not required, 3 MES)", "");
  md.push("| Call | Engine | Bars | Zone | Distance / in 15% | Stops S0 / S1 / S2 | S0 $ | S1 $ | S2 $ | S0 worst (pts) |");
  md.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const t of replayLoose) {
    const s = t.sim[3].B20;
    const cell = (v) => `${money(s.by[v].dollars)}${s.by[v].open ? "*" : ""}${s.by[v].gap ? "?" : ""}`;
    md.push(`| ${fmtT(t.entrySec)} ${t.direction} @${t.entryPrice}${badFillNote(t)} | ${t.engine} | ${t.tf} | ${t.entryZone.lo}-${t.entryZone.hi} | ${s.loc.distance} / ${t.sim[3].B15.loc.where === "BUFFER" ? "yes" : "no"} | ${["S0", "S1", "S2"].map((v) => s.by[v].stopPrice).join(" / ")} | ${cell("S0")} | ${cell("S1")} | ${cell("S2")} | ${s.by.S0.maxAdversePoints} |`);
  }
  const ln = loose.notes;
  md.push("", `Sensitivity filter: ${ln.callsTotal} held call episodes; ${ln.inside} inside, ${ln.notInBuffer20} beyond the 20% buffer / far side, ${ln.duplicateEngine} duplicate engine, ${ln.duringReal} during a real trade, ${ln.overlapping} overlapping, ${ln.noTargetZone} no target zone, ${ln.noBars} no bars -> ${replayLoose.length}.`, "");

  const text = md.join("\n");
  if (OUT) fs.writeFileSync(OUT, text);
  process.stdout.write(text + "\n");
}

main().catch((e) => { console.error(e); process.exit(1); });
