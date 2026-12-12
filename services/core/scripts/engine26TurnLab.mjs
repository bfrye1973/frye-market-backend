#!/usr/bin/env node
// services/core/scripts/engine26TurnLab.mjs
//
// Engine 26 Turn Lab (research only, owner Dec 12 2026).
// Question: when ES reaches an owner negotiated zone, does the ES Master color
// at arrival tell whether the zone turns price or price breaks through?
//
// Reads (GET only, one request at a time):
//   <base>/api/v1/futures/es-master-history          ES Master every 10 min
//   <base>/api/v1/futures/ohlc?symbol=<CONTRACT>&timeframe=10m&limit=50000&days=N
// Owner zones: services/core/data/es-smz-manual-zones.txt as of each commit in
// git history (point in time), read with readManualImbalanceZones.js (no roll
// adapter; prices as drawn, moved to the bar contract by ZONE_FILE_BASIS / ROLL_OFFSETS).
//
// Contract handling: one run per front-month contract window (CONTRACTS below).
// Bars come from that explicit contract and visits only START inside its window.
// Each owner-file commit has a price basis (ZONE_FILE_BASIS: the contract the
// owner drew it on). A commit on another basis is shifted by the known roll
// offset (ROLL_OFFSETS, e.g. the owner's own +67.50 ESU6 -> ESZ6 rewrite on
// Sep 29 2026); with no known offset its zones are dropped (fail closed).
// Never mixes two contracts' prices.
//
// Usage:
//   node services/core/scripts/engine26TurnLab.mjs --from 2026-10-23 --to 2026-12-12 \
//     --out docs/engine26/TURN_LAB_REPORT_2026-12-12.md
// Options: --base URL  --from YYYY-MM-DD  --to YYYY-MM-DD  --out FILE  --ref GITREF
//          --contracts ESZ6,ESH7  --rollOffset ESZ6>ESH7=NN  --masterFile F  --barsFile ESZ6=F
//          --json FILE (visit rows as JSON, local only — do not commit)
// Writes only the report (summary numbers + visit list). Never commits bars.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { readEngine26ManualImbalanceZones } from "../logic/engine26/readManualImbalanceZones.js";
import { findVisits, scoreVisit, summarize, masterAt, azClock, isRegularSession, BANDS, APPROACHES, MIN_CELL_VISITS, TURN_LAB_DEFAULTS, TURN_LAB_VERSION } from "../logic/engine26/turnLab/index.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const ZONES_PATH = "services/core/data/es-smz-manual-zones.txt";
const HORIZONS = [60, 180, 360];
const MAIN_H = 180;

// Front-month windows (Engine 11 roll calendar: Sunday 17:00 Chicago).
export const CONTRACTS = [
  { code: "ESU6", fromIso: "2026-06-14T22:00:00Z", toIso: "2026-09-13T22:00:00Z" },
  { code: "ESZ6", fromIso: "2026-09-13T22:00:00Z", toIso: "2026-12-13T23:00:00Z" },
  { code: "ESH7", fromIso: "2026-12-13T23:00:00Z", toIso: "2027-03-14T22:00:00Z" }, // end provisional
];

// Price basis of the owner zones file by commit time. Sep 29 2026 10:43 AZ
// (02ab744a): the owner rewrote every line +67.50 (ESU6 -> ESZ6; e.g. main buy
// fill 7433.75-7457.50 -> 7501.25-7525.00). Before Jun 14 2026: not checked (UNKNOWN).
// ESH7: add an entry when the owner moves the file to ESH7 prices.
export const ZONE_FILE_BASIS = [
  { fromIso: "2026-06-14T22:00:00Z", contract: "ESU6" },
  { fromIso: "2026-09-29T17:43:00Z", contract: "ESZ6" },
];
export const ROLL_OFFSETS = { "ESU6>ESZ6": 67.5 };

export function basisAt(ms, table = ZONE_FILE_BASIS) {
  let b = "UNKNOWN";
  for (const e of table) if (Date.parse(e.fromIso) <= ms) b = e.contract;
  return b;
}

/** Points to add to a basis-B zone to put it on contract C; null = unknown. */
export function basisShift(from, to, offsets = ROLL_OFFSETS) {
  if (from === to) return 0;
  if (Number.isFinite(offsets[`${from}>${to}`])) return offsets[`${from}>${to}`];
  if (Number.isFinite(offsets[`${to}>${from}`])) return -offsets[`${to}>${from}`];
  return null;
}

function parseArgs(argv) {
  const a = { base: "https://frye-market-backend-1.onrender.com", from: "2026-10-23", to: new Date().toISOString().slice(0, 10), ref: "HEAD", rollOffset: {}, barsFile: {}, contracts: null, out: null, masterFile: null, json: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    const kv = (obj) => {
      const [c, x] = String(v).split("=");
      obj[c.toUpperCase()] = x;
      i++;
    };
    if (k === "--rollOffset") {
      const [pair, x] = String(v).split("=");
      a.rollOffset[pair.toUpperCase()] = Number(x);
      i++;
    } else if (k === "--barsFile") kv(a.barsFile);
    else if (k === "--contracts") (a.contracts = String(v).toUpperCase().split(",")), i++;
    else if (k.startsWith("--")) (a[k.slice(2)] = v), i++;
  }
  return a;
}

async function getJson(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 180000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

function git(args) {
  return execFileSync("git", ["-C", REPO, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** Owner file as of every commit, on `contract` prices: [{ fromMs, label, basis, shift, negotiatedZones }]. */
export function zoneTimelineFromGit(ref = "HEAD", contract = "ESZ6", offsets = ROLL_OFFSETS) {
  const log = git(["log", "--format=%H %ct", ref, "--", ZONES_PATH]).trim().split("\n").filter(Boolean);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "turnlab-"));
  const out = [];
  for (const line of log.reverse()) {
    const [sha, ct] = line.split(" ");
    const file = path.join(tmp, `${sha}.txt`);
    fs.writeFileSync(file, git(["show", `${sha}:${ZONES_PATH}`]));
    const inv = readEngine26ManualImbalanceZones({ filePath: file, applyRollover: false });
    const fromMs = Number(ct) * 1000;
    const basis = basisAt(fromMs);
    const shift = basisShift(basis, contract, offsets);
    const zones =
      shift === null ? [] : (inv.negotiatedZones || []).map((z) => ({ ...z, lo: z.lo + shift, hi: z.hi + shift, originalLo: z.lo, originalHi: z.hi }));
    out.push({ fromMs, label: sha.slice(0, 8), basis, shift, negotiatedZones: zones });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  let shallow = false;
  try {
    shallow = git(["rev-parse", "--is-shallow-repository"]).trim() === "true";
  } catch {}
  return { timeline: out, shallow };
}

const fmt = (v, d = 1) => (v === null || v === undefined ? "–" : Number(v).toFixed(d));
const azStamp = (ms) => {
  const c = azClock(ms);
  return `${c.date} ${c.hhmm}`;
};

function tableBandApproach(s) {
  const lines = ["| ES Master at arrival | Approach | Visits | Days | TURNED | BROKE | STALLED | Median fade (pts) |", "|---|---|---:|---:|---:|---:|---:|---:|"];
  const row = (label, a, c) =>
    lines.push(`| ${label} | ${a} | ${c.visits}${c.small ? " ⚠" : ""} | ${c.days} | ${fmt(c.turnedPct)}% (${c.turned}) | ${fmt(c.brokePct)}% (${c.broke}) | ${fmt(c.stalledPct)}% (${c.stalled}) | ${fmt(c.medianFadePts)} |`);
  for (const b of BANDS) {
    for (const a of APPROACHES) row(b, a === "FROM_ABOVE" ? "from above (support)" : "from below (resistance)", s.byBandApproach[`${b}|${a}`]);
    row(`**${b}**`, "both", s.byBand[b]);
  }
  for (const a of APPROACHES) row("all colors", a === "FROM_ABOVE" ? "from above (support)" : "from below (resistance)", s.byApproach[a]);
  row("**ALL (baseline)**", "both", s.baseline);
  return lines.join("\n");
}

function compactHorizons(rowsByH) {
  const lines = ["| Color | Approach | 1h T/B/S % (n) | 3h T/B/S % (n) | 6h T/B/S % (n) |", "|---|---|---|---|---|"];
  const c3 = (c) => `${fmt(c.turnedPct, 0)}/${fmt(c.brokePct, 0)}/${fmt(c.stalledPct, 0)} (${c.visits}${c.small ? "⚠" : ""})`;
  const sums = Object.fromEntries(HORIZONS.map((h) => [h, summarize(rowsByH[h])]));
  for (const b of BANDS)
    for (const a of APPROACHES) lines.push(`| ${b} | ${a === "FROM_ABOVE" ? "above" : "below"} | ${HORIZONS.map((h) => c3(sums[h].byBandApproach[`${b}|${a}`])).join(" | ")} |`);
  for (const b of BANDS) lines.push(`| **${b}** | both | ${HORIZONS.map((h) => c3(sums[h].byBand[b])).join(" | ")} |`);
  lines.push(`| **ALL** | both | ${HORIZONS.map((h) => c3(sums[h].baseline)).join(" | ")} |`);
  return lines.join("\n");
}

export function renderReport({ rows, meta }) {
  const forH = (h, filter = () => true) => rows.filter(filter).map((r) => ({ band: r.band, approach: r.approach, startMs: r.startMs, score: r.scores[h] }));
  const rth = (r) => r.rth;
  const all3 = summarize(forH(MAIN_H));
  const rth3 = summarize(forH(MAIN_H, rth));
  const rowsByH = Object.fromEntries(HORIZONS.map((h) => [h, forH(h)]));
  const rthByH = Object.fromEntries(HORIZONS.map((h) => [h, forH(h, rth)]));
  const conflicts = rows.filter((r) => r.scores[MAIN_H]?.sameBarConflict).length;
  const out = [];
  out.push(`# Engine 26 Turn Lab — ES Master color at zone arrival (${meta.generated.slice(0, 10)})`);
  out.push("");
  out.push(`Research only (${TURN_LAB_VERSION}). Counts are descriptive, not probabilities. Generated ${meta.generated} by \`services/core/scripts/engine26TurnLab.mjs\`.`);
  out.push("");
  out.push("## Question");
  out.push("When ES reaches one of the owner's negotiated zones, does the ES Master color at arrival tell whether the zone turns price or price breaks through? Owner thesis: YELLOW (50 to <62) = consolidation, zones turn price; RED (<50) = moving down; GREEN (>=62) = moving up.");
  out.push("");
  out.push("## Data and rules");
  out.push(`- Window: visits starting ${meta.from} to ${meta.to} (AZ dates). ES Master history ${meta.masterFrom} → ${meta.masterTo} (${meta.masterCount} rows, \`/api/v1/futures/es-master-history\`, version ${meta.masterVersion}).`);
  out.push(`- Bars: completed 10m bars of ${meta.contracts.map((c) => `${c.code} (${c.bars} bars; zone file basis used: ${c.shift} pts)`).join(", ")} from \`/api/v1/futures/ohlc\` with the explicit contract.`);
  out.push(`- Zones: owner negotiated zones (\`NEG\` ranges) as the file stood at each 10m close, from ${meta.zoneCommits} commits of \`${ZONES_PATH}\` (first commit ${meta.firstZoneCommit}${meta.shallow ? ", shallow clone" : ""}). Identical lines counted once (Engine 26 \`normalizeOwnerZones\`). A visit counts only if its zone was in the file when its first bar closed.`);
  out.push("- Visit (Engine 26 location rules): unbroken run of completed 10m bars whose range touches the zone or its approach-side buffer (max(15% of width, 2 pts)). Approach = side of the last earlier 10m close outside the zone and both buffers. FROM_ABOVE = came down into it (support test); FROM_BELOW = came up (resistance test).");
  out.push("- ES Master at arrival = the reading at the close of the visit's first bar (exact 10m match, else the latest reading up to 20 min earlier; never later).");
  out.push(`- Outcome (first bar + completed bars closing within the horizon after its close): TURNED = back away on the approach side by >= max(${TURN_LAB_DEFAULTS.turnMinPts} pts, ${TURN_LAB_DEFAULTS.turnWidthFrac} x width) from the near edge (first bar: its close; later bars: wick) before BROKE; BROKE = a 10m close >= ${TURN_LAB_DEFAULTS.breakPts} pts beyond the far edge before TURNED (same bar both = BROKE, ${conflicts} such at 3h); STALLED = neither. Fade = best move in the turn direction from the near edge inside the window.`);
  out.push(`- Regular session = first bar starts 06:30–13:00 AZ, Mon–Fri. ⚠ = fewer than ${MIN_CELL_VISITS} visits.`);
  out.push(`- Visits found ${meta.found}; skipped: approach unknown ${meta.unknown}, no ES Master reading ${meta.noMaster}, outcome window not finished at 3h ${meta.incomplete3h}. Not counted: ${meta.skipped.zoneNotInFileAtStart} touches of zones that were not in the owner file at that time (added later or already removed).`);
  out.push("");
  out.push("## Main table — 3 hours, all sessions");
  out.push(tableBandApproach(all3));
  out.push("");
  out.push("## Regular session only (06:30–13:00 AZ) — 3 hours");
  out.push(tableBandApproach(rth3));
  out.push("");
  out.push("## Sensitivity — TURNED / BROKE / STALLED % by horizon (all sessions)");
  out.push(compactHorizons(rowsByH));
  out.push("");
  out.push("## Sensitivity — regular session");
  out.push(compactHorizons(rthByH));
  out.push("");
  if (meta.notes?.length) {
    out.push("## Notes");
    for (const n of meta.notes) out.push(`- ${n}`);
    out.push("");
  }
  out.push("## Every visit (check on the chart)");
  out.push("Times AZ (first bar start). Outcome codes T/B/S (I = window not finished). Fade/against in points from the near edge over 3h. minsTo = minutes from the first bar's close to the 3h event.");
  out.push("");
  out.push("```csv");
  out.push("n,startAZ,contract,zoneLo,zoneHi,approach,master,color,rth,bars,out1h,out3h,out6h,minsTo3h,fade3h,against3h,zoneFile");
  rows.forEach((r, i) => {
    const s = r.scores;
    const o = (h) => ({ TURNED: "T", BROKE: "B", STALLED: "S", INCOMPLETE: "I" })[s[h]?.outcome] || "-";
    out.push(
      [i + 1, azStamp(r.startMs), r.contract, r.zoneLo, r.zoneHi, r.approach, fmt(r.master, 1), r.band, r.rth ? "Y" : "N", r.barsInVisit, o(60), o(180), o(360), s[180]?.minutesToEvent ?? "", fmt(s[180]?.fadeMaxPts, 2), fmt(s[180]?.againstMaxPts, 2), r.zoneFile].join(",")
    );
  });
  out.push("```");
  out.push("");
  return { markdown: out.join("\n"), all3, rth3 };
}

let firstZoneCommitMs = null;
const timeline0After = (ms) => firstZoneCommitMs !== null && firstZoneCommitMs > ms;
const isoDayStartMs = (d) => Date.parse(`${d}T07:00:00Z`); // AZ midnight

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const fromMs = isoDayStartMs(a.from);
  const toMs = isoDayStartMs(a.to) + 24 * 3600 * 1000;
  const master = a.masterFile ? JSON.parse(fs.readFileSync(a.masterFile, "utf8")) : await getJson(`${a.base}/api/v1/futures/es-master-history`);
  const mrows = Array.isArray(master?.rows) ? master.rows : [];
  const contracts = CONTRACTS.filter((c) => (a.contracts ? a.contracts.includes(c.code) : Date.parse(c.fromIso) < toMs && Date.parse(c.toIso) > fromMs));
  const rows = [];
  const metaContracts = [];
  const skipped = { zoneNotInFileAtStart: 0, outsideWindow: 0 };
  let found = 0,
    unknown = 0,
    noMaster = 0,
    zoneCommits = 0,
    firstZoneCommit = "none",
    shallow = false;
  for (const c of contracts) {
    const { timeline, shallow: sh } = zoneTimelineFromGit(a.ref, c.code, { ...ROLL_OFFSETS, ...a.rollOffset });
    zoneCommits = timeline.length;
    firstZoneCommit = timeline.length ? azStamp(timeline[0].fromMs) + " AZ" : "none";
    firstZoneCommitMs = timeline.length ? timeline[0].fromMs : null;
    shallow = sh;
    const segFrom = Math.max(fromMs, Date.parse(c.fromIso));
    const segTo = Math.min(toMs, Date.parse(c.toIso));
    let bars;
    if (a.barsFile[c.code]) bars = JSON.parse(fs.readFileSync(a.barsFile[c.code], "utf8"));
    else {
      const days = Math.min(400, Math.max(14, Math.ceil((Date.now() - segFrom) / 86400000) + 4));
      bars = await getJson(`${a.base}/api/v1/futures/ohlc?symbol=${c.code}&timeframe=10m&limit=50000&days=${days}`);
    }
    const res = findVisits({ bars, zoneTimeline: timeline, startFromMs: segFrom, startToMs: segTo });
    skipped.zoneNotInFileAtStart += res.skipped.zoneNotInFileAtStart;
    const used = timeline.filter((e, i) => e.fromMs < segTo && (i + 1 >= timeline.length || timeline[i + 1].fromMs > segFrom));
    const shifts = [...new Set(used.map((e) => (e.shift === null ? `${e.basis}: no offset, dropped` : `${e.basis} ${e.shift >= 0 ? "+" : ""}${e.shift}`)))];
    metaContracts.push({ code: c.code, bars: res.bars.length, shift: shifts.join("; ") || "none" });
    for (const v of res.visits) {
      found += 1;
      if (v.approach === "UNKNOWN") {
        unknown += 1;
        continue;
      }
      const m = masterAt(mrows, v.arrivalCloseMs);
      if (!m) {
        noMaster += 1;
        continue;
      }
      const scores = Object.fromEntries(HORIZONS.map((h) => [h, scoreVisit(v, res.bars, { horizonMinutes: h, ...TURN_LAB_DEFAULTS })]));
      rows.push({ ...v, contract: c.code, master: m.master, band: m.band, masterExact: m.exact, rth: isRegularSession(v.startMs), scores });
    }
  }
  rows.sort((x, y) => x.startMs - y.startMs || x.zoneLo - y.zoneLo);
  const meta = {
    generated: new Date().toISOString(),
    from: a.from,
    to: a.to,
    masterFrom: mrows.length ? azStamp(mrows[0].time * 1000) + " AZ" : "–",
    masterTo: mrows.length ? azStamp(mrows.at(-1).time * 1000) + " AZ" : "–",
    masterCount: mrows.length,
    masterVersion: master?.version ?? "?",
    contracts: metaContracts,
    zoneCommits,
    firstZoneCommit,
    shallow,
    found,
    unknown,
    noMaster,
    incomplete3h: rows.filter((r) => r.scores[MAIN_H].outcome === "INCOMPLETE").length,
    skipped,
    notes: a.notes ? [a.notes] : [],
  };
  if (shallow && timeline0After(fromMs)) meta.notes.push("Shallow git clone: the owner file history may not reach the start date (run `git fetch --depth=3000 origin main`).");
  if (meta.masterVersion === "esMasterHistory.v2")
    meta.notes.push("ES Master history v2 (live today) reads the session's finished daily bar early (lookahead in the daily part; median 0.66 pts vs saved live readings, same color 95.4%). PR #810 (v3) fixes it; rerun after it merges.");
  const { markdown, all3, rth3 } = renderReport({ rows, meta });
  if (a.out) fs.writeFileSync(path.resolve(process.cwd(), a.out), markdown);
  if (a.json) fs.writeFileSync(a.json, JSON.stringify({ meta, rows }, null, 1));
  console.log(JSON.stringify({ meta: { ...meta }, baseline3h: all3.baseline, byBandApproach3h: all3.byBandApproach, rthBaseline3h: rth3.baseline }, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e?.stack || e);
    process.exit(1);
  });
}
