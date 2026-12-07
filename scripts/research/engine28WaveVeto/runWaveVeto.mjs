// Engine 28 Backtester — opposite-side evidence veto runner (#446). RESEARCH ONLY.
//
// Inputs (cached OUTSIDE the repo):
//   --cache (default /tmp/e28wv): checks/YYYY-MM-DD.jsonl from fetchChecks.mjs; raw/live_{1m,5m,10m}.json
//   --old   (default /tmp/engine28-retest-limit): calls/*.jsonl (v5-era Engine 3 checks from PR #648) and
//           raw/arch_*.json, raw/live_*.json bars
// Owner zones: git history of services/core/data/es-smz-manual-zones.txt (read only).
// Output: markdown to stdout (and --out FILE). Never commit bars or snapshots.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  parseNegZones, nextZone, findCalls, evidenceForCall, decide, strategy1Plan, manageTrade, firstTo,
  isDaySession, sweepReclaim, e18Evidence, e4Evidence, waveEndEvents, scoreWaveEnd, zoneMid,
} from "./waveVeto.core.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const CACHE = arg("--cache", "/tmp/e28wv");
const OLD = arg("--old", "/tmp/engine28-retest-limit");
const OUT = arg("--out", null);
const DPP = 5;
const TF = { "1m": 60, "5m": 300, "10m": 600 };
const VARIANTS = ["P0", "P1", "P2", "P3"];

const fmt = (sec) => {
  const d = new Date((sec - 7 * 3600) * 1000).toISOString();
  return `${d.slice(5, 10)} ${d.slice(11, 16)}`;
};
const pts = (x) => (x == null ? "—" : `${x > 0 ? "+" : ""}${Math.round(x * 100) / 100}`);
const money = (x) => `${x < 0 ? "−" : x > 0 ? "+" : ""}$${Math.abs(Math.round(x)).toLocaleString("en-US")}`;

// ---------- bars ----------
function readBars(file) {
  if (!fs.existsSync(file)) return [];
  const b = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(b) ? b : b.bars || [];
}
function loadBars(tf) {
  const m = new Map();
  for (const f of [path.join(OLD, "raw", `arch_${tf}.json`), path.join(OLD, "raw", `live_${tf}.json`), path.join(CACHE, "raw", `live_${tf}.json`)]) {
    for (const x of readBars(f)) m.set(x.time, { time: x.time, open: +x.open, high: +x.high, low: +x.low, close: +x.close, volume: +x.volume || 0 });
  }
  return [...m.values()].sort((a, b) => a.time - b.time);
}
const bars = Object.fromEntries(Object.keys(TF).map((tf) => [tf, loadBars(tf)]));
const lastSec = bars["1m"].at(-1)?.time ?? 0; // last 1m bar may be forming: drop it and anything not closed by then
for (const tf of Object.keys(TF)) bars[tf] = bars[tf].filter((b) => b.time + TF[tf] <= lastSec);
const dataEnd = lastSec;
// Finest timeframe whose first bar is at or before `sec`.
const tfFor = (sec) => ["1m", "5m", "10m"].find((tf) => bars[tf].length && bars[tf][0].time <= sec - TF[tf]) || null;

// ---------- owner zones by time ----------
const ZREL = "services/core/data/es-smz-manual-zones.txt";
const versions = execFileSync("git", ["-C", REPO, "log", "origin/main", "--format=%H %ct", "--", ZREL], { encoding: "utf8" })
  .trim().split("\n").filter(Boolean).map((l) => {
    const [sha, ct] = l.split(" ");
    return { sha, t: Number(ct), zones: parseNegZones(execFileSync("git", ["-C", REPO, "show", `${sha}:${ZREL}`], { encoding: "utf8" })) };
  }).sort((a, b) => a.t - b.t);
const zonesAt = (sec) => {
  let z = [];
  for (const v of versions) if (v.t <= sec) z = v.zones;
  return z;
};
const same = (a, b) => Math.abs(a.lo - b.lo) <= 0.5 && Math.abs(a.hi - b.hi) <= 0.5;
function ownerZone(z, sec) {
  const now = zonesAt(sec).find((o) => same(o, z));
  if (now) return { zone: now, stale: false };
  const old = versions.filter((v) => v.t <= sec).flatMap((v) => v.zones).find((o) => same(o, z));
  return old ? { zone: old, stale: true } : null;
}

// ---------- checks ----------
function loadChecks() {
  const all = new Map();
  const add = (dir, isNew) => {
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jsonl")).sort()) {
      for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
        if (!line.trim()) continue;
        const r = JSON.parse(line);
        const k = `${r.date} ${r.hhmm}`;
        if (all.has(k) && !isNew) continue;
        if (all.has(k) && isNew && all.get(k).isNew) continue;
        if (r.missing || !r.utc || !Number.isFinite(r.price)) continue;
        all.set(k, { ...r, isNew, t: Math.floor(Date.parse(r.utc) / 1000) });
      }
    }
  };
  add(path.join(OLD, "calls"), false);
  add(path.join(CACHE, "checks"), true);
  return [...all.values()].sort((a, b) => a.t - b.t);
}
const raw = loadChecks();
const v7Start = raw.find((r) => r.v7)?.t ?? Infinity;
const engineChecks = raw.map((r) => {
  const e = r.v7 && r.t >= v7Start ? { dir: r.v7.dir, held: r.v7.held, zone: r.v7.zone, src: "v7" } : r.t < v7Start && r.v5?.active ? { dir: r.v5.dir, held: 0, zone: r.v5.zone, src: "v5" } : null;
  return { t: r.t, price: r.price, e18: r.e18 || null, e4: r.e4 || null, e22: r.e22 || null, ...(e || { dir: null, zone: null, src: null }) };
});

// ---------- calls ----------
const callsRaw = findCalls(engineChecks.filter((c) => c.src));
const calls = [];
const skipped = { notOwnerZone: 0, noBars: 0 };
for (const call of callsRaw) {
  const oz = ownerZone(call.zone, call.at.t);
  if (!oz) { skipped.notOwnerZone += 1; continue; }
  const tf = tfFor(call.at.t);
  if (!tf || call.at.t >= dataEnd) { skipped.noBars += 1; continue; }
  const zone = { lo: oz.zone.lo, hi: oz.zone.hi };
  const ev = evidenceForCall({ call: { ...call, zone }, checksAll: engineChecks, bars10m: bars["10m"] });
  const dir = call.dir;
  const entry = call.at.price;
  const target = nextZone(zonesAt(call.at.t), zone, dir);
  const plan = strategy1Plan({ dir, entry, zone, target });
  const after = bars[tf].filter((b) => b.time >= call.at.t);
  const trade = plan.p1 != null ? manageTrade({ dir, entry, stop: plan.stop, p1: plan.p1, p2: plan.p2, bars: after }) : null;
  const simple = firstTo({ dir, entry, bars: after, pts: 20 });
  const dec = Object.fromEntries(VARIANTS.map((v) => [v, decide(ev, v)]));
  calls.push({ call, zone, stale: oz.stale, dir, entry, tf, ev, plan, trade, simple, dec, day: isDaySession(call.at.t), src: call.at.src, target });
}
const full = (c) => c.ev.a.state !== "UNKNOWN" && c.ev.b.state !== "UNKNOWN" && c.ev.c.state !== "UNKNOWN";

// ---------- tables ----------
const L = [];
const p = (s = "") => L.push(s);
const sumPts = (xs) => xs.reduce((a, c) => a + (c.trade ? c.trade.points : 0), 0);
const wl = (xs) => {
  const w = xs.filter((c) => c.simple.result === "WIN").length;
  const l = xs.filter((c) => c.simple.result === "LOSS").length;
  return `${w} / ${l}${xs.length - w - l ? ` / ${xs.length - w - l} open` : ""}`;
};

function variantRows(set, label) {
  p(`**${label}** (${set.length} calls; ${set.filter(full).length} with full data)`);
  p("");
  p("| Variant | Calls kept | Blocked / tagged | Blocked: Strategy 1 pts (3 ct) | Blocked: $ at 3 MES | Blocked: +20 / −20 first | Kept: Strategy 1 pts | Could flip with full data |");
  p("|---|---|---|---|---|---|---|---|");
  for (const v of VARIANTS) {
    const hit = set.filter((c) => c.dec[v].action !== "PASS");
    const kept = v === "P3" ? set : set.filter((c) => c.dec[v].action === "PASS");
    const flip = set.filter((c) => c.dec[v].couldChange).length;
    const bp = sumPts(hit);
    const nOpen = hit.filter((c) => c.trade?.open).length;
    p(`| ${v} | ${kept.length} | ${hit.length}${v === "P3" ? " tagged B" : ""} | ${hit.length ? `${pts(bp)}${nOpen ? ` (${nOpen} still open, marked)` : ""}` : "—"} | ${hit.length ? money(bp * DPP) : "—"} | ${hit.length ? wl(hit) : "—"} | ${pts(sumPts(kept))} | ${v === "P0" ? "—" : flip} |`);
  }
  p("");
}

p("<!-- generated by scripts/research/engine28WaveVeto/runWaveVeto.mjs; tables only, no raw market data -->");
p(`Data: Engine 3 checks ${fmt(raw[0]?.t ?? 0)} → ${fmt(raw.at(-1)?.t ?? 0)} AZ (${raw.length} Replay checks; v7 shadow from ${Number.isFinite(v7Start) ? fmt(v7Start) : "—"}, v5 before). Bars to ${fmt(dataEnd)} AZ.`);
p(`Calls held 2+ checks at an owner zone: ${calls.length} (skipped: ${skipped.notOwnerZone} not an owner zone, ${skipped.noBars} no bars after the call).`);
p("");
p("### Main table — block or downgrade on the other side's evidence at the edge");
p("");
p("Blocked P&L is what the blocked calls would have made if traded at the call price: **positive = the block cost money**, negative = the block saved money. Points are the 3-contract total under live Strategy 1 exits.");
p("");
variantRows(calls, "All sessions");
variantRows(calls.filter((c) => !c.day), "Overnight");
variantRows(calls.filter((c) => c.day), "Day (06:30–13:00 AZ)");
variantRows(calls.filter(full), "Only calls with full data (a, b, c all known) — the fair test");
variantRows(calls.filter((c) => full(c) && !c.day), "Full data, overnight");
variantRows(calls.filter((c) => full(c) && c.day), "Full data, day");
variantRows(calls.filter((c) => c.src === "v7"), "Engine 3 v7 shadow era only (1m bars)");
{
  const sweepOnly = calls.filter((c) => c.ev.c.state === "YES" && c.ev.a.state !== "YES" && c.ev.b.state !== "YES");
  const sp = sumPts(sweepOnly);
  p(`Sweep (c) as the only YES: ${sweepOnly.length} calls, Strategy 1 ${pts(sp)} pts (${money(sp * DPP)} at 3 MES), +20/−20 first ${sweepOnly.length ? wl(sweepOnly) : "—"}.`);
  p("");
}

p("### Evidence data coverage");
p("");
p("| Evidence | YES | NO | UNKNOWN |");
p("|---|---|---|---|");
for (const [k, name] of [["a", "(a) Engine 18 defended edge, other side"], ["b", "(b) Engine 4 absorption, other side, ≥ 2× TOD"], ["c", "(c) §10.4 sweep + 10m close back inside, last 6 × 10m"]]) {
  const n = (s) => calls.filter((c) => c.ev[k].state === s).length;
  p(`| ${name} | ${n("YES")} | ${n("NO")} | ${n("UNKNOWN")} |`);
}
p(`| Lifted (10m close beyond the extreme before the call) | ${calls.filter((c) => ["a", "b", "c"].some((k) => c.ev[k].reason === "LIFTED_10M_CLOSE_BEYOND")).length} calls | | |`);
p("");

p("### Every call");
p("");
p("| Call (AZ) | Src | Dir | Price | Zone | a E18 | b E4 | c sweep | P1 | P2 | Stop / P1 / P2 | Strategy 1 result (3 ct) | +/−20 first | Bars |");
p("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const c of calls) {
  const t = c.trade;
  const res = t ? `${pts(t.points)} (${t.exits.map((e) => e.reason).join(", ")})` : "no next zone";
  const plan = c.plan.p1 != null ? `${c.plan.stop} / ${c.plan.p1}${c.plan.wide ? " (80%)" : ""} / ${c.plan.p2 ?? "—"}` : `${c.plan.stop} / — / —`;
  const tag = (d) => (d.action === "PASS" ? (d.couldChange ? "pass?" : "pass") : d.action === "BLOCK" ? "BLOCK" : "B");
  p(`| ${fmt(c.call.at.t)}${c.day ? "" : " ON"} | ${c.src} | ${c.dir} | ${c.entry} | ${c.zone.lo}–${c.zone.hi}${c.stale ? "*" : ""} | ${c.ev.a.state} | ${c.ev.b.state} | ${c.ev.c.state} | ${tag(c.dec.P1)} | ${tag(c.dec.P2)} | ${plan} | ${res} | ${c.simple.result} | ${c.tf} |`);
}
p("");
p("ON = overnight. `pass?` = not blocked, but an UNKNOWN input could block it with full data. * = zone from an earlier zone-file version.");
p("");

// ---------- Dec 6 18:00-19:00 line by line ----------
p("### Dec 6 18:00–19:00 AZ, check by check");
p("");
const d6from = Date.parse("2026-12-07T01:00:00Z") / 1000;
const d6to = Date.parse("2026-12-07T02:00:00Z") / 1000;
const d6 = engineChecks.filter((c) => c.t >= d6from && c.t <= d6to);
if (!d6.length) p("No Replay checks in this window.");
else {
  p("Evidence is read as if Engine 3 had called SHORT at that check (the side Engine 3 took). a/b/c = buyers at the bottom.");
  p("");
  p("| AZ | Price | Engine 3 v7 | E18 bottom | E4 absorption | a | b | c sweep | Engine 22 Submicro | Call here? |");
  p("|---|---|---|---|---|---|---|---|---|---|");
  for (const c of d6) {
    const z = c.zone || { lo: 7268, hi: 7308 };
    const a = e18Evidence({ check: c, zone: z, dir: "SHORT" });
    const b = e4Evidence({ checks: engineChecks, dir: "SHORT", atSec: c.t });
    const s = sweepReclaim({ bars10m: bars["10m"], zone: z, dir: "SHORT", atSec: c.t });
    const ab = c.e4?.absorption ? `${c.e4.absorption.side} ${c.e4.absorption.relVol ?? "?"}× (${fmt(c.e4.absorption.atMs / 1000).slice(6)})` : c.e4?.read ? "none" : "UNKNOWN";
    const w = c.e22 ? `C ${c.e22.dir || ""} next ${c.e22.next || "?"}, ${c.e22.expState || "—"}` : "—";
    const call = calls.find((x) => x.call.at.t === c.t);
    const callTxt = call ? `**${call.dir} call** → P1 ${call.dec.P1.action}, P2 ${call.dec.P2.action}, P3 ${call.dec.P3.action}; Strategy 1 ${call.trade ? pts(call.trade.points) : "—"}, ±20: ${call.simple.result}` : "";
    p(`| ${fmt(c.t).slice(6)} | ${c.price} | ${c.dir || "—"} ${c.held ? `(held ${c.held})` : ""} | ${c.e18?.bottom ? `${c.e18.bottom.state} ${c.e18.bottom.defender || ""}` : "UNKNOWN"} | ${ab} | ${a.state} | ${b.state} | ${s.state}${s.extreme != null ? ` (low ${s.extreme})` : ""} | ${w} | ${callTxt} |`);
  }
}
p("");

// ---------- side table: Engine 22 end calls ----------
p("### Side table — Engine 22 \"C at its end levels, next = UP/DOWN\" (descriptive only; no recommendation rests on it)");
p("");
const wev = waveEndEvents(engineChecks.filter((c) => c.e22));
const sc = (kk) => {
  const r = { RIGHT: 0, KILLED: 0, OPEN: 0, NO_KILL: 0 };
  const rows = [];
  for (const e of wev) {
    const tf = tfFor(e.t) || "10m";
    const s = scoreWaveEnd({ ev: e, kill: e[kk], bars: bars[tf], bars10m: bars["10m"] });
    r[s.result] += 1;
    rows.push({ e, s });
  }
  return { r, rows };
};
const k1 = sc("kill");
const k2 = sc("kill1618");
p("| Kill used | Events | ≥ 15 pts the expected way first | 10m close beyond the kill first | Neither yet | No kill published |");
p("|---|---|---|---|---|---|");
p(`| As published (C low / 1.272) | ${wev.length} | ${k1.r.RIGHT} | ${k1.r.KILLED} | ${k1.r.OPEN} | ${k1.r.NO_KILL} |`);
p(`| Moved to 1.618 (EXTENDING rule) | ${wev.length} | ${k2.r.RIGHT} | ${k2.r.KILLED} | ${k2.r.OPEN} | ${k2.r.NO_KILL} |`);
p("");
if (wev.length) {
  p("| Event (AZ) | Price | Next | Touched | Kill | Result | 1.618 kill | Result |");
  p("|---|---|---|---|---|---|---|---|");
  wev.forEach((e, i) => p(`| ${fmt(e.t)} | ${e.price} | ${e.next} | ${e.touched.join(", ")} | ${e.kill ?? "—"} | ${k1.rows[i].s.result} | ${e.kill1618 ?? "—"} | ${k2.rows[i].s.result} |`));
  p("");
}

const md = L.join("\n");
if (OUT) fs.writeFileSync(OUT, md);
process.stdout.write(md + "\n");
