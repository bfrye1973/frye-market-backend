// Engine 28 Backtester — retest limit replay runner (#645). RESEARCH ONLY.
//
// Inputs (all cached OUTSIDE the repo, default /tmp/engine28-retest-limit):
//   calls/YYYY-MM-DD.jsonl   compact Engine 3 checks from fetchCalls.mjs
//   raw/arch_{1m,5m,10m}.json, raw/live_{1m,5m,10m}.json   ES bars (es-bar-archive + futures/ohlc GETs)
//   raw/journal.json, raw/notexec.json                       Strategy 1 trades (trade-journal GETs)
// Owner zones: git history of services/core/data/es-smz-manual-zones.txt (read only).
// Output: markdown summary to stdout (and --out FILE). Never commit bars, snapshots or journal bodies.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  parseNegZones, bufferPoints, zoneMid, nextZone, findHeldRuns, findDeparture, retestPrices, volumePoc,
  buildTodBaseline, pullbackVolume, waitForFill, sizeResults, isDaySession, roundTick,
} from "./retestLimit.core.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const CACHE = arg("--cache", "/tmp/engine28-retest-limit");
const OUT = arg("--out", null);
const SINCE = Date.parse("2026-11-17T00:00:00Z") / 1000;
const DPP = 5;
const TF = { "1m": 60, "5m": 300, "10m": 600 };
const DEC4_KEY = "2026-12-04";
const DEC6_KEY = "2026-12-06";

const readJ = (f) => JSON.parse(fs.readFileSync(path.join(CACHE, "raw", f), "utf8"));
const fmt = (sec) => {
  const d = new Date((sec - 7 * 3600) * 1000).toISOString();
  return `${d.slice(5, 10)} ${d.slice(11, 16)} AZ`;
};
const money = (x) => `${x < 0 ? "-" : ""}$${Math.abs(Math.round(x)).toLocaleString("en-US")}`;
const pts = (x) => `${x > 0 ? "+" : ""}${Math.round(x * 100) / 100}`;

// ---------- bars ----------
function loadBars(tf) {
  const m = new Map();
  for (const f of [`arch_${tf}.json`, `live_${tf}.json`]) {
    let b = readJ(f);
    b = Array.isArray(b) ? b : b.bars || [];
    for (const x of b) m.set(x.time, { time: x.time, open: +x.open, high: +x.high, low: +x.low, close: +x.close, volume: +x.volume || 0 });
  }
  return [...m.values()].sort((a, b) => a.time - b.time);
}
const bars = Object.fromEntries(Object.keys(TF).map((tf) => [tf, loadBars(tf)]));
const lastSec = bars["1m"].at(-1).time; // last 1m bar may be forming: drop it
for (const tf of Object.keys(TF)) bars[tf] = bars[tf].filter((b) => b.time + TF[tf] <= lastSec);
const covered = (tf, from, to) => {
  const b = bars[tf];
  if (!b.length || b[0].time > from) return false;
  // no gap > 30 min (outside the daily halt) between from and to
  const inr = b.filter((x) => x.time >= from - TF[tf] && x.time <= to);
  if (!inr.length) return false;
  for (let i = 1; i < inr.length; i += 1) {
    const gap = inr[i].time - inr[i - 1].time;
    const haltOk = new Date(inr[i - 1].time * 1000).getUTCHours() >= 21 && gap <= 2.5 * 3600;
    if (gap > 1800 && !haltOk) return false;
  }
  return true;
};
const relVol = buildTodBaseline(bars["5m"], 10);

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
const ownerZone = (z, sec) => zonesAt(sec).find((o) => Math.abs(o.lo - z.lo) <= 0.5 && Math.abs(o.hi - z.hi) <= 0.5) || null;

// ---------- Strategy 1 trades (entries + open windows) ----------
const s1 = [];
for (const t of readJ("journal.json").trades || []) {
  if (t.strategyId !== "intraday_scalp@10m") continue;
  const o = Date.parse(t.summary?.openTime || t.entry?.time) / 1000;
  const c = Date.parse(t.summary?.closeTime || "") / 1000;
  s1.push({ open: o, close: Number.isFinite(c) ? c : Infinity, dir: t.direction });
}
for (const t of readJ("notexec.json").trades || []) {
  if (t.strategyId && t.strategyId !== "intraday_scalp@10m") continue;
  const o = Date.parse(t.entryTime) / 1000;
  const c = Math.max(...(t.legs || []).map((l) => Date.parse(l.exitTime) / 1000).filter(Number.isFinite), o);
  s1.push({ open: o, close: c, dir: t.direction });
}

// ---------- Engine 3 checks -> held runs ----------
function loadChecks() {
  const dir = path.join(CACHE, "calls");
  const v5 = [];
  const v7 = [];
  const seenCheck = new Set();
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jsonl")).sort()) {
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
      if (!line.trim()) continue;
      const r = JSON.parse(line);
      const k = `${r.date} ${r.hhmm}`;
      if (seenCheck.has(k)) continue; // a check fetched twice counts once
      seenCheck.add(k);
      if (r.missing || !r.utc || !Number.isFinite(r.price)) continue;
      const t = Math.floor(Date.parse(r.utc) / 1000);
      if (t < SINCE) continue;
      if (r.v7) {
        v7.push({ t, price: r.price, dir: r.v7.dir, held: r.v7.held, zone: r.v7.zone, kill: r.v7.kill, src: "v7" });
      } else if (r.v5?.active) {
        v5.push({ t, price: r.price, dir: r.v5.dir, zone: r.v5.zone, kill: null, src: "v5" });
      }
    }
  }
  return { v5: v5.sort((a, b) => a.t - b.t), v7: v7.sort((a, b) => a.t - b.t) };
}

function buildCases() {
  const { v5, v7 } = loadChecks();
  const v7Start = v7.length ? v7[0].t : Infinity;
  // v7 where published, else v5 (v5 checks only before v7 started publishing).
  const runs = [
    ...findHeldRuns(v5.filter((c) => c.t < v7Start)).map((r) => ({ ...r, src: "v5" })),
    ...findHeldRuns(v7).map((r) => ({ ...r, src: "v7" })),
  ].sort((a, b) => a.first.t - b.first.t);
  const cases = [];
  const seen = new Set();
  const skipped = [];
  for (const run of runs) {
    const oz = ownerZone(run.zone, run.first.t);
    // The live engine can lag a zone-file commit (deploy/cache): accept an exact match to an owner zone from an
    // EARLIER file version, flagged.
    let staleZone = false;
    if (!oz) {
      const old = versions.filter((v) => v.t <= run.first.t).some((v) => v.zones.some((o) => Math.abs(o.lo - run.zone.lo) <= 0.5 && Math.abs(o.hi - run.zone.hi) <= 0.5));
      if (!old) { skipped.push({ run, why: "zone is not an owner zone" }); continue; }
      staleZone = true;
    }
    const zsrc = oz || run.zone;
    const z = { lo: zsrc.lo, hi: zsrc.hi };
    run.zone = z;
    const tf = ["1m", "5m", "10m"].find((x) => covered(x, run.first.t, run.last.t + 4 * 3600)) || null;
    if (!tf) { skipped.push({ run, why: "no bar coverage" }); continue; }
    // The call must still be held (or have just ended) when price leaves: departure within 15 min of the last check.
    const heldAt = run.checks[1]?.t ?? run.first.t;
    const dep = findDeparture({ run, bars: bars[tf], barSec: TF[tf], maxSec: Math.max(0, run.last.t + 900 - heldAt) });
    if (!dep) continue; // call never led to a departure in its direction
    const key = `${z.lo}-${z.hi}-${run.dir}-${dep.time}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // No Strategy 1 entry from the start of the call to the departure, and no Strategy 1 trade open at arm.
    const entered = s1.some((t) => t.open >= run.first.t - 60 && t.open <= dep.time);
    const openAtArm = s1.some((t) => t.open < dep.time && t.close > dep.time);
    const dateKey = new Date((dep.time - 7 * 3600) * 1000).toISOString().slice(0, 10);
    const counterfactual = dateKey === DEC4_KEY && run.dir === "LONG" && (entered || openAtArm);
    if ((entered || openAtArm) && !counterfactual) {
      skipped.push({ run, dep, why: entered ? "Strategy 1 entered" : "Strategy 1 trade already open" });
      continue;
    }
    cases.push({ run, zone: z, dir: run.dir, dep, tf, src: run.src, dateKey, counterfactual, staleZone });
  }
  // One case per zone visit and direction: keep the first departure of each (later re-departures in the
  // same zone and direction within 2h are the same missed move).
  const out = [];
  for (const c of cases) {
    const dup = out.find((o) => o.zone.lo === c.zone.lo && o.dir === c.dir && c.dep.time - o.dep.time < 2 * 3600 && c.dep.time >= o.dep.time);
    if (!dup) out.push(c);
  }
  return { cases: out, skipped, v7Start, nV5: v5.length, nV7: v7.length };
}

// ---------- one case under one variant ----------
const STOPS = ["S-A", "S-B"];
const TARGETS = ["T-A", "T-B", "T-C"];
const PRICES = ["EDGE", "E2T", "E2P", "POC"];
const EXPIRIES = ["1h", "2h", "SESSION"];
const FILTERS = [null, 0.6, 0.7, 0.8, "L0.7"]; // "L0.7" = 70%, lenient (only RISING blocks)

function sessionEnd(sec) {
  // CME daily halt 16:00 CT = 22:00Z (winter). Session end = next 22:00Z.
  const d = Math.floor(sec / 86400) * 86400 + 22 * 3600;
  return d > sec ? d : d + 86400;
}

function prepCase(c) {
  const { zone: z, dir } = c;
  const s = dir === "LONG" ? 1 : -1;
  const mid = zoneMid(z);
  const armSec = c.dep.time;
  // Kill: wave end (v7 Engine 22 text, side must match the trade) else the midline.
  const killChk = [...c.run.checks].reverse().find((x) => x.kill && ((dir === "LONG" && x.kill.side === "below") || (dir === "SHORT" && x.kill.side === "above")));
  let kill = killChk ? killChk.kill.price : null;
  let killSrc = "wave end";
  // A wave end on the wrong side of the midline-trade boundary is still used; one beyond the edge is not.
  if (kill == null || (dir === "LONG" ? kill >= z.hi : kill <= z.lo)) { kill = mid; killSrc = "midline"; }
  // Kill broken between the call start and arm (10m closes)?
  const broken = bars["10m"].some((b) => b.time + 600 > c.run.first.t && b.time + 600 <= armSec && s * (b.close - kill) < 0);
  // POC of the breakout leg (call start -> departure), closed bars only.
  const legBars = bars[c.tf].filter((b) => b.time >= c.run.first.t - TF[c.tf] && b.time + TF[c.tf] <= armSec);
  const poc = volumePoc(legBars);
  const prices = retestPrices({ dir, zone: z, poc });
  const zones = zonesAt(armSec);
  const nz = nextZone(zones, z, dir);
  const nz2 = nz ? nextZone(zones, nz, dir) : null;
  return { mid, kill, killSrc, broken, poc, prices, nz, nz2, armSec, s };
}

function simulate(c, p, v) {
  const { dir, zone: z } = c;
  const { s, mid, kill } = p;
  const limit = p.prices[v.price];
  if (limit == null) return { armed: false, why: "POC not inside zone+buffer on the trade side" };
  if (p.broken) return { armed: false, why: `kill ${kill} broken before arm` };
  if (!p.nz) return { armed: false, why: "no next zone" };
  const stop = v.stop === "S-A" ? roundTick(kill - s * 2) : roundTick(mid - s * 3);
  const risk = s * (limit - stop);
  if (!(risk > 0)) return { armed: false, why: "stop not behind the limit" };
  const near = dir === "LONG" ? p.nz.lo : p.nz.hi;
  const nmid = roundTick(zoneMid(p.nz));
  let p1;
  if (v.target === "T-A") p1 = near;
  else if (v.target === "T-B") p1 = nmid;
  else p1 = roundTick(limit + s * 1.5 * risk);
  const room = (s * (p1 - limit)) / risk;
  if (room < 1.5 - 1e-9) return { armed: true, placed: false, why: `room ${room.toFixed(2)}R < 1.5R`, limit, stop, p1, risk, room };
  // P2: next zone midline if beyond P1, else the zone after's midline, else none.
  let p2 = s * (nmid - p1) > 0 ? nmid : p.nz2 ? roundTick(zoneMid(p.nz2)) : null;
  if (p2 != null && s * (p2 - p1) <= 0) p2 = null;
  const expirySec = v.expiry === "1h" ? p.armSec + 3600 : v.expiry === "2h" ? p.armSec + 7200 : sessionEnd(p.armSec);
  const fillTf = c.tf;
  const legStart = Math.floor(c.run.first.t / 300) * 300; // breakout leg measured from the call start
  const volFrac = v.filter == null ? null : typeof v.filter === "string" ? Number(v.filter.slice(1)) : v.filter;
  const volCheck = v.filter == null ? null : (sec) => {
    const r = pullbackVolume({ bars5m: bars["5m"], relVol, legStartSec: legStart, atSec: sec, dir, frac: volFrac, moveFromSec: p.armSec - 300 });

    return r.state;
  };
  const w = waitForFill({ dir, limit, armSec: p.armSec, expirySec, bars1m: bars[fillTf], bars10m: bars["10m"], mid, kill, p1, volCheck, volLenient: typeof v.filter === "string", barSec: TF[fillTf] });
  const base = { armed: true, placed: true, limit, stop, p1, p2, risk, room, expirySec, fillTf };
  if (!w.filled) return { ...base, filled: false, cancel: w.reason === "NO_DATA_END" ? "STILL_WORKING_DATA_ENDS" : w.reason, cancelAt: w.time };
  // Fill bar: if it also traded through the stop, count the stop (order inside the bar unknown).
  const fb = bars[fillTf].find((b) => b.time === w.barOpen);
  const after = bars[fillTf].filter((b) => b.time > w.barOpen);
  let res;
  if (s * ((dir === "LONG" ? fb.low : fb.high) - stop) <= 0) {
    const loss = -risk;
    res = { r3: { points: loss * 3, exits: [{ n: 3, price: stop, time: fb.time, reason: "STOP_IN_FILL_BAR" }], stoppedBeforeP1: true, open: false }, r2: { points: loss * 2, stoppedBeforeP1: true, open: false } };
    res.usd3 = res.r3.points * DPP;
    res.usd2 = res.r2.points * DPP;
  } else {
    res = sizeResults({ dir, entry: limit, stop, p1, p2, bars: after, dpp: DPP });
  }
  const vol = v.filter == null ? null : pullbackVolume({ bars5m: bars["5m"], relVol, legStartSec: legStart, atSec: w.barOpen, dir, frac: volFrac, moveFromSec: p.armSec - 300 });
  return { ...base, filled: true, fillAt: w.time, res, falseFill: res.r3.stoppedBeforeP1, open: res.r3.open, vol };
}

function variants() {
  const out = [];
  for (const price of PRICES) for (const stop of STOPS) for (const target of TARGETS) for (const expiry of EXPIRIES) for (const filter of FILTERS) {
    out.push({ price, stop, target, expiry, filter, id: `${price}/${stop}/${target}/${expiry}/${filter == null ? "noVol" : typeof filter === "string" ? "vol70L" : `vol${Math.round(filter * 100)}`}` });
  }
  return out;
}

function summarize(rows) {
  const armed = rows.filter((r) => r.armed);
  const placed = armed.filter((r) => r.placed);
  const filled = placed.filter((r) => r.filled);
  const ff = filled.filter((r) => r.falseFill);
  const sum = (k) => filled.reduce((a, r) => a + r.res[k], 0);
  const wins = filled.filter((r) => r.res.r3.points > 0);
  return {
    cases: rows.length, armed: armed.length, placed: placed.length, filled: filled.length, falseFills: ff.length, wins: wins.length,
    pts3: filled.reduce((a, r) => a + r.res.r3.points, 0), usd3: sum("usd3"), usd2: sum("usd2"), open: filled.filter((r) => r.open).length,
  };
}

function main() {
  const { cases, skipped, v7Start, nV5, nV7 } = buildCases();
  const preps = new Map(cases.map((c) => [c, prepCase(c)]));
  const V = variants();
  const results = new Map(); // variant id -> rows (one per case)
  for (const v of V) results.set(v.id, cases.map((c) => ({ c, ...simulate(c, preps.get(c), v) })));

  const md = [];
  md.push("## Retest limit orders after a missed move: replay (#645, Dec 6 2026)", "");
  md.push(`Data: Replay checks Nov 23 to Dec 6 (Nov 17–22 snapshots have expired). Engine 3 v5 checks: ${nV5}; v7 shadow checks: ${nV7} (v7 from ${Number.isFinite(v7Start) ? fmt(v7Start) : "n/a"}; v5 used before that). Bars to ${fmt(lastSec)}. 1m bars exist from Nov 29 23:48 AZ; earlier cases run on 5m/10m bars and are marked **coarse** (not rule-compliant fills, shown apart). MES $5/pt.`, "");
  md.push("Rules as built: arm at the first closed bar that closes beyond zone + buffer in the call direction after the call held 2 checks (no 10m close back beyond the midline first). Kill = Engine 22 wave end from v7 when on the right side, else the midline; S-A = kill − 2 pts; S-B = midline − 3 pts (mirror for shorts). P2 = next-zone midline, or the zone after when P1 is already the next-zone midline. Fill = closed bar trades through the limit (1m bars). A stop touched inside the fill bar counts as a stop. Stop first when stop and target share a bar. Volume: 5m time-of-day relative volume (same 5m UTC slot, up to 10 prior sessions, min 3); RISING on any closed 5m bar after arm cancels; at the touch it must be FADING, UNKNOWN does not fill.", "");

  const real = (rows) => rows.filter((r) => r.c.tf === "1m" && !r.c.counterfactual);
  const headline = [];
  md.push("### Cases", "");
  md.push("| # | Armed at | Session | Side | Zone | Engine 3 | Kill | Bars | Note |", "|---|---|---|---|---|---|---|---|---|");
  cases.forEach((c, i) => {
    const p = preps.get(c);
    md.push(`| ${i + 1} | ${fmt(c.dep.time)} | ${isDaySession(c.dep.time) ? "day" : "overnight"} | ${c.dir} | ${c.zone.lo}–${c.zone.hi} | ${c.src}, held ${c.run.held} | ${roundTick(p.kill)} (${p.killSrc})${p.broken ? " BROKEN" : ""} | ${c.tf === "1m" ? "1m" : `${c.tf} (coarse)`} | ${[c.counterfactual ? "counterfactual: a real entry existed" : "", c.staleZone ? "zone from the previous owner file (engine had not picked up the edit)" : ""].filter(Boolean).join("; ")} |`);
  });
  md.push("");

  const tableFor = (title, filterFn, vs) => {
    md.push(`#### ${title}`, "");
    md.push("| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |", "|---|---|---|---|---|---|---|---|---|---|");
    for (const v of vs) {
      const s = summarize(filterFn(results.get(v.id)));
      md.push(`| ${v.id} | ${s.cases} | ${s.armed} | ${s.placed} | ${s.filled}${s.open ? ` (${s.open} open)` : ""} | ${s.falseFills} | ${s.wins} | ${pts(s.pts3)} | ${money(s.usd2)} | ${money(s.usd3)} |`);
    }
    md.push("");
  };
  const pick = (fn) => V.filter(fn);
  md.push("### Summary per variant (1m cases, Dec 4 counterfactual excluded)", "");
  tableFor("Price × stop × P1, life 2h, no volume filter", real, pick((v) => v.expiry === "2h" && v.filter == null));
  tableFor("Price × stop × P1, life 2h, volume filter 70%", real, pick((v) => v.expiry === "2h" && v.filter === 0.7));
  tableFor("Order life (E2T, S-B, T-B)", real, pick((v) => v.price === "E2T" && v.stop === "S-B" && v.target === "T-B" && v.filter == null));
  tableFor("Volume filter 60 / 70 / 80% vs none (E2T, S-B, T-B, 2h)", real, pick((v) => v.price === "E2T" && v.stop === "S-B" && v.target === "T-B" && v.expiry === "2h"));
  tableFor("Volume filter 70% strict vs lenient (only RISING blocks), all stops/P1, E2T, 2h", real, pick((v) => v.price === "E2T" && v.expiry === "2h" && (v.filter === 0.7 || v.filter === "L0.7")));
  md.push("### Overnight vs day session (E2T, life 2h; no filter and 70%)", "");
  for (const sess of ["overnight", "day"]) {
    tableFor(`${sess}`, (rows) => real(rows).filter((r) => (isDaySession(r.c.dep.time) ? "day" : "overnight") === sess),
      pick((v) => v.price === "E2T" && v.expiry === "2h" && (v.filter == null || v.filter === 0.7)));
  }
  md.push("### All cases including coarse (pre-Nov 30) and the Dec 4 counterfactual (E2T, 2h)", "");
  tableFor("All", (rows) => rows, pick((v) => v.price === "E2T" && v.expiry === "2h" && (v.filter == null || v.filter === 0.7)));

  // Per case detail for a reference variant set.
  md.push("### Per case (E2T, life 2h)", "");
  md.push("| # | Armed at | Session | Side | Limit | Stop / P1 variant | Armed? | Filled? | Result pts/contract | $ 2 MES | $ 3 MES | With vol 70% |", "|---|---|---|---|---|---|---|---|---|---|---|---|");
  cases.forEach((c, i) => {
    for (const stop of STOPS) for (const target of TARGETS) {
      const r = results.get(`E2T/${stop}/${target}/2h/noVol`)[i];
      const rv = results.get(`E2T/${stop}/${target}/2h/vol70`)[i];
      const cell = (x) => (!x.armed ? `not armed (${x.why})` : !x.placed ? `skipped (${x.why})` : !x.filled ? `no fill (${x.cancel})` : `${pts(x.res.r3.points / 3)}${x.falseFill ? " false fill" : ""}${x.open ? " open" : ""}`);
      md.push(`| ${i + 1} | ${fmt(c.dep.time)} | ${isDaySession(c.dep.time) ? "day" : "overnight"} | ${c.dir} | ${preps.get(c).prices.E2T} | ${stop} / ${target} | ${r.armed ? (r.placed ? "yes" : `skipped: ${r.why}`) : `no: ${r.why}`} | ${r.placed ? (r.filled ? `yes ${fmt(r.fillAt)}` : `no (${r.cancel})`) : "-"} | ${r.filled ? cell(r) : "-"} | ${r.filled ? money(r.res.usd2) : "-"} | ${r.filled ? money(r.res.usd3) : "-"} | ${cell(rv)} |`);
    }
  });
  md.push("");

  // Dec 4 and Dec 6 line by line.
  for (const key of [DEC4_KEY, DEC6_KEY]) {
    const cs = cases.filter((c) => c.dateKey === key);
    md.push(`### ${key === DEC4_KEY ? "Dec 4" : "Dec 6"} line by line`, "");
    if (!cs.length) { md.push("No qualifying case found in the data.", ""); continue; }
    for (const c of cs) {
      const p = preps.get(c);
      const i = cases.indexOf(c);
      md.push(`**Case ${i + 1}: ${c.dir} zone ${c.zone.lo}–${c.zone.hi} (midline ${p.mid}, buffer ${bufferPoints(c.zone)}), Engine 3 ${c.src} held ${c.run.held} checks from ${fmt(c.run.first.t)}; left at ${fmt(c.dep.time)} (close ${c.dep.price}); kill ${p.kill} (${p.killSrc}); next zone ${p.nz ? `${p.nz.lo}–${p.nz.hi}` : "none"}; POC ${p.poc != null ? Math.round(p.poc * 4) / 4 : "n/a"}${c.counterfactual ? "; counterfactual (the real Strategy 1 entry existed)" : ""}.**`, "");
      md.push("| Price | Stop | P1 | Limit | Stop px | Risk | P1 px | Room | Life 1h | Life 2h | Life session | 2h + volume 70% |", "|---|---|---|---|---|---|---|---|---|---|---|---|");
      const out = (r) => (!r.armed ? `not armed: ${r.why}` : !r.placed ? `skip: ${r.why}` : !r.filled ? `no fill: ${r.cancel}${r.cancelAt ? ` ${fmt(r.cancelAt)}` : ""}` : `filled ${fmt(r.fillAt)}; ${r.res.r3.exits.map((e) => `${e.n}× ${e.reason} ${e.price}`).join(", ")}; ${pts(r.res.r3.points / 3)}/contract, ${money(r.res.usd2)} (2 MES), ${money(r.res.usd3)} (3 MES)${r.open ? ", open (marked)" : ""}${r.vol ? `; vol ${r.vol.state} ${r.vol.ratio ?? ""}` : ""}`);
      for (const price of PRICES) for (const stop of STOPS) for (const target of TARGETS) {
        const g = (e, f) => results.get(`${price}/${stop}/${target}/${e}/${f}`)[i];
        const r = g("2h", "noVol");
        if (!r.armed && r.why?.startsWith("POC")) { if (stop === "S-A" && target === "T-A") md.push(`| POC | | | - | | | | | ${r.why} | | | |`); continue; }
        md.push(`| ${price} | ${stop} | ${target} | ${r.limit ?? "-"} | ${r.stop ?? "-"} | ${r.risk != null ? Math.round(r.risk * 100) / 100 : "-"} | ${r.p1 ?? "-"} | ${r.room != null ? r.room.toFixed(2) + "R" : "-"} | ${out(g("1h", "noVol"))} | ${out(r)} | ${out(g("SESSION", "noVol"))} | ${out(g("2h", "vol70"))} |`);
      }
      md.push("");
    }
  }
  md.push("### Calls not used", "");
  const why = new Map();
  for (const s of skipped) why.set(s.why, (why.get(s.why) || 0) + 1);
  for (const [k, n] of why) md.push(`- ${k}: ${n}`);
  md.push("");
  void headline;
  const text = md.join("\n");
  if (OUT) fs.writeFileSync(OUT, text);
  process.stdout.write(text + "\n");
}

main();
