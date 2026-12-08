// Engine 28 Backtester — approach-buffer stop test: Replay check records. RESEARCH ONLY. GET only.
//
// For each Replay check (snapshot) keeps a compact record: price, Engine 3 v5 handoff call, Engine 3 v7
// call, v7 live-gate zone + Engine 4 (v8) confirmation, Engine 4 authorized participation (v5 path).
// Records are cached OUTSIDE the repo (default /tmp/engine28-buffer-stop/checks). Never commit them.
//
// To keep load on the live backend low: if the PR #648 call cache (/tmp/engine28-retest-limit/calls)
// already holds a check and that check has no directional Engine 3 read with price in/near its zone,
// Engine 4 cannot matter, so the snapshot is not fetched again (record marked e4Skipped).
// Snapshots are requested with strategyId=intraday_scalp@10m (smaller body), at most 2 at a time.
//
// Usage: node scripts/research/engine28BufferStop/fetchChecks.mjs [--from YYYY-MM-DD] [--to YYYY-MM-DD]
//        [--cache DIR] [--prior DIR] [--concurrency 2]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { extractCheck, needsEngine4, parseNegZones } from "./bufferStop.core.js";

const BASE = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com";
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CACHE = path.join(arg("--cache", "/tmp/engine28-buffer-stop"), "checks");
const PRIOR = arg("--prior", "/tmp/engine28-retest-limit/calls");
const FROM = arg("--from", "2026-11-17");
const TO = arg("--to", new Date().toISOString().slice(0, 10));
const CONC = Math.min(2, Number(arg("--concurrency", "2")) || 1);
const BARS = arg("--bars", null); // optional 1m bars JSON (array or {bars}); enables the far-from-zone skip
fs.mkdirSync(CACHE, { recursive: true });

// Far-from-zone skip (only with --bars): a check whose 1m price is more than (20% of width + 10 pts) from every
// owner zone of that day cannot be a buffer entry, so it is not fetched. It is stored as a non-directional
// record (breaks any call episode, so it can never help a call qualify). The check just before a near-zone
// check is always fetched (the v5 "held 2 checks" rule reads it).
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
function zoneVersions() {
  const rel = "services/core/data/es-smz-manual-zones.txt";
  return execFileSync("git", ["-C", REPO, "log", "--format=%H %ct", "--", rel], { encoding: "utf8" })
    .trim().split("\n").filter(Boolean).map((l) => { const [sha, ct] = l.split(" "); return { sha, t: Number(ct) }; })
    .sort((a, b) => a.t - b.t)
    .map((v) => ({ ...v, zones: parseNegZones(execFileSync("git", ["-C", REPO, "show", `${v.sha}:${rel}`], { encoding: "utf8" })) }));
}
const AZ_OFFSET_SEC = 7 * 3600; // Replay times are Arizona time (UTC-7, no DST)
const checkSec = (date, hhmm) => Date.parse(`${date}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00Z`) / 1000 + AZ_OFFSET_SEC;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(2000 * (i + 1));
    }
  }
  return null;
}
function* days(from, to) {
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) yield new Date(t).toISOString().slice(0, 10);
}
function readJsonl(file) {
  const m = new Map();
  if (!fs.existsSync(file)) return m;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); m.set(r.hhmm, r); } catch { /* torn line */ }
  }
  return m;
}
// PR #648 record -> this backtest's shape (Engine 4 unknown, not needed).
function fromPrior(p) {
  return {
    utc: p.utc, price: p.price,
    v5: { dir: p.v5?.dir ?? null, qualified: !!p.v5?.qualified, zone: p.v5?.zone ?? null },
    e4v5: null,
    v7: p.v7 ? { dir: p.v7.dir, held: p.v7.held || 0, entryOk: p.v7.entryOk || null, zone: p.v7.zone || null } : null,
    gate: p.v7 ? { approved: !!p.gateApproved, zone: p.v7.zone || null, e4confirmed: false, e4dir: null } : null,
    e4Skipped: true,
  };
}

async function main() {
  let fetched = 0;
  let skippedFar = 0;
  let priceAt = null;
  let zonesNear = null;
  if (BARS) {
    const b = JSON.parse(fs.readFileSync(BARS, "utf8"));
    const list = (Array.isArray(b) ? b : b.bars || []).map((x) => [x.time, Number(x.close)]).sort((a, c) => a[0] - c[0]);
    const byMin = new Map(list);
    priceAt = (sec) => { const m = Math.floor(sec / 60) * 60; for (let k = 0; k <= 5; k += 1) if (byMin.has(m - 60 * k)) return byMin.get(m - 60 * k); return null; };
    const versions = zoneVersions();
    zonesNear = (sec, px) => {
      // every version in force at any time that day (superset)
      const zs = [];
      for (let i = 0; i < versions.length; i += 1) {
        const from = versions[i].t;
        const to = i + 1 < versions.length ? versions[i + 1].t : Infinity;
        if (to >= sec - 86400 && from <= sec + 86400) zs.push(...versions[i].zones);
      }
      return zs.some((z) => { const m = 0.2 * (z.hi - z.lo) + 10; return px >= z.lo - m && px <= z.hi + m; });
    };
  }
  for (const date of days(FROM, TO)) {
    const file = path.join(CACHE, `${date}.jsonl`);
    const done = readJsonl(file);
    const prior = readJsonl(path.join(PRIOR, `${date}.jsonl`));
    const body = await getJson(`${BASE}/api/v1/replay/es/times?date=${date}`).catch(() => null);
    const live = body?.times || [];
    // Days the backend no longer keeps: keep the prior records (Engine 4 unknown there).
    const times = live.length ? live : [...prior.keys()].sort();
    const todo = [];
    for (const hhmm of times) {
      if (done.has(hhmm)) continue;
      const p = prior.get(hhmm);
      if (p && !p.missing && !needsEngine4(fromPrior(p))) { fs.appendFileSync(file, `${JSON.stringify({ date, hhmm, ...fromPrior(p) })}\n`); continue; }
      if (!live.length) { if (p) fs.appendFileSync(file, `${JSON.stringify({ date, hhmm, ...fromPrior(p), e4Skipped: false, e4Unavailable: true })}\n`); continue; }
      todo.push(hhmm);
    }
    if (priceAt) {
      const near = todo.map((hhmm) => { const px = priceAt(checkSec(date, hhmm)); return px == null || zonesNear(checkSec(date, hhmm), px); });
      const keep = todo.filter((_, k) => near[k] || near[k + 1]);
      for (let k = 0; k < todo.length; k += 1) {
        if (near[k] || near[k + 1]) continue;
        const sec = checkSec(date, todo[k]);
        fs.appendFileSync(file, `${JSON.stringify({ date, hhmm: todo[k], utc: new Date(sec * 1000).toISOString(), price: priceAt(sec), v5: { dir: null, qualified: false, zone: null }, e4v5: null, v7: null, gate: null, farFromZones: true })}\n`);
        skippedFar += 1;
      }
      todo.length = 0;
      todo.push(...keep);
    }
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const hhmm = todo[i++];
        const snap = await getJson(`${BASE}/api/v1/replay/es/snapshot?date=${date}&time=${hhmm}&strategyId=intraday_scalp@10m`).catch((e) => { console.error(`${date} ${hhmm}: ${e.message}`); return null; });
        const rec = snap ? extractCheck(snap) : { missing: true };
        fs.appendFileSync(file, `${JSON.stringify({ date, hhmm, ...rec })}\n`);
        fetched += 1;
      }
    };
    await Promise.all(Array.from({ length: CONC }, worker));
    console.error(`${date}: ${times.length} checks, ${todo.length} fetched`);
  }
  console.error(`done, ${fetched} snapshots fetched, ${skippedFar} far from every zone (not fetched)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
