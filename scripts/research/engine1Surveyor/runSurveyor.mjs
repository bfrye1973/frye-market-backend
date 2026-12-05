#!/usr/bin/env node
// Engine 1 Surveyor v1 — SHADOW run (research only, issue #598).
//
//   node scripts/research/engine1Surveyor/runSurveyor.mjs --bars /path/es_1h.json \
//     --from 2026-11-13 [--from-tz UTC|AZ|CT] [--compare-from 2026-11-01] [--asof ISO] \
//     [--tf 3600] [--step 3600] [--left /path/es_4h.json --left-tf 14400] [--basis ESZ6] \
//     [--segments /path/segments.json] [--range 6840-7550] [--zone-history URL|file|dir] --out DIR
//
// - --range LO-HI: survey a fixed price range instead of +-150 around price.
// - --zone-history: Engine 18 zone history (evidence only, optional, fails soft): the endpoint
//   https://frye-market-backend-1.onrender.com/api/v1/engine18/zone-history (index + ?zoneId=),
//   a directory of per-zone JSON files, or one per-zone/combined JSON file.
// - --bars10m FILE: closed 10m bars (same basis), optional, for the rule-11 UNCERTAIN fight check.
// - --answer-key FILE (default answerKey.owner-2026-12-05.json next to this script): owner chart
//   zones; the run reports scoreAgainstOwner per zone. Every change must keep or improve it.
//
// - --from: a date-only value is 00:00 in --from-tz (default UTC: 2026-11-13 = 17:00 AZ on Nov 12).
//   --from-tz AZ = 00:00 Arizona (07:00Z); CT = 00:00 America/Chicago. A full ISO time with an
//   offset is used as is. --compare-from re-runs the final survey with another start and lists
//   what changes (results depend on the lookback start).
// - --left: LOOK LEFT series (any length, no cap; OHLC only, volume not used) for recurrence.
//   Every left bar gets --left-tf; a bar without a timeframe is never treated as closed.
// - Price basis: every bar is tagged with its contract (--segments, or the ES 2026 default below,
//   INFERRED from roll jumps in the backend series, no offsets). Other contracts without a known
//   offset are never mixed in. The map ends at the assumed Mar 11 2027 roll. UNKNOWN-contract bars are counted and warned about, and the run
//   refuses to survey when the newest bars are UNKNOWN or on another contract.
//   --basis defaults to the contract of the newest bar.
//
// - bars: JSON array [{time (unix s, bar start), open, high, low, close, volume}], ascending.
//   Licensed data: read from a local file, never committed. --out must be OUTSIDE the repo.
// - Registry (read-only): services/core/data/engine1-zone-registry.json. The owner zones file
//   is never read for writing and never changed.
// - Walk-forward bar by bar from --from: every step uses only bars closed by that time.
// - Outputs are SHADOW only (Engine 18 amber toggle later). No LIVE wiring.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SURVEYOR_CONFIG, walkForward, surveyAsOf, toShadowRecord, ownerNote, tagBasis, lookLeft, registryOnBasis, summarizeZoneHistory, scoreAgainstOwner } from "./surveyor.core.js";

const iso = (x) => Date.parse(x) / 1000;
// Default ES basis map. Jun/Sep boundaries INFERRED from roll jumps in the backend series
// (weekends of Jun 12-14 and Sep 11-13 2026). ESH7 starts at the Dec 13 2026 16:00 AZ roll and
// is UNADJUSTED vs ESZ6 (no offset known). Nothing is hard-ended: the last segment is open.
export const ES_DEFAULT_SEGMENTS = [
  { basis: "ESM6", fromSec: 0, toSec: iso("2026-06-13T00:00:00Z"), offsetTo: {}, source: "inferred from roll jump" },
  { basis: "ESU6", fromSec: iso("2026-06-13T00:00:00Z"), toSec: iso("2026-09-12T00:00:00Z"), offsetTo: {}, source: "inferred from roll jump" },
  { basis: "ESZ6", fromSec: iso("2026-09-12T00:00:00Z"), toSec: iso("2026-12-13T23:00:00Z"), offsetTo: {}, source: "inferred from roll jump; ends at the Dec 13 2026 16:00 AZ roll" },
  // ESH7 ends at the ASSUMED Mar 2027 roll (standard: Thursday 8 days before the 3rd-Friday
  // expiry Mar 19 2027 = Mar 11 2027 16:00 AZ). Confirm with Engine 11. Later bars are UNKNOWN,
  // so the run exits 3 until the map is extended.
  { basis: "ESH7", fromSec: iso("2026-12-13T23:00:00Z"), toSec: iso("2027-03-11T23:00:00Z"), offsetTo: {}, source: "Dec 13 2026 16:00 AZ roll; unadjusted vs ESZ6; end = ASSUMED standard roll Mar 11 2027 16:00 AZ, confirm with Engine 11" },
];

// 00:00 local on a date in UTC / AZ (UTC-7, no DST) / CT (America/Chicago).
export function startOfDay(date, tz = "UTC") {
  const utc0 = Date.parse(date + "T00:00:00Z") / 1000;
  if (tz === "UTC") return utc0;
  if (tz === "AZ") return utc0 + 7 * 3600;
  if (tz === "CT") {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Chicago", hour: "2-digit", hourCycle: "h23" });
    for (const h of [5, 6]) if (f.format(new Date((utc0 + h * 3600) * 1000)) === "00") return utc0 + h * 3600;
  }
  throw new Error(`unknown --from-tz ${tz}`);
}
const parseFrom = (x, tz) => (/^\d{4}-\d{2}-\d{2}$/.test(x) ? startOfDay(x, tz) : Math.floor(Date.parse(x) / 1000));

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const a = {};
const v = process.argv.slice(2);
for (let i = 0; i < v.length; i++) if (v[i].startsWith("--")) a[v[i].slice(2)] = v[i + 1]?.startsWith("--") ? true : v[++i];
if (!a.bars || !a.from || !a.out) { console.error("need --bars FILE --from YYYY-MM-DD --out DIR"); process.exit(2); }
const out = path.resolve(a.out);
if (out === repo || out.startsWith(repo + path.sep)) { console.error("--out must be outside the repository (licensed data)"); process.exit(2); }

const cfg = { ...SURVEYOR_CONFIG, tfSec: Number(a.tf || 3600) };
const segments = a.segments ? JSON.parse(fs.readFileSync(a.segments, "utf8")) : ES_DEFAULT_SEGMENTS;
const rawBars = JSON.parse(fs.readFileSync(a.bars, "utf8")).sort((x, y) => x.time - y.time);
const latestBasis = tagBasis(rawBars.slice(-1), segments)[0]?.basis;
const basis = a.basis || latestBasis;
const warnings = [];
if (!basis || basis === "UNKNOWN") { console.error("surveyor: the newest bar has an UNKNOWN contract; update the contract map (--segments)"); process.exit(3); }
const bars = tagBasis(rawBars, segments, basis);
const leftTf = Number(a["left-tf"] || 14400);
const leftBars = a.left ? tagBasis(JSON.parse(fs.readFileSync(a.left, "utf8")).sort((x, y) => x.time - y.time), segments, basis).map((b) => ({ ...b, tfSec: leftTf })) : null;
for (const [name, B] of [["bars", bars], ["left", leftBars]]) {
  const n = (B || []).filter((b) => b.basis === "UNKNOWN").length;
  if (n) warnings.push(`${n} ${name} bars have an UNKNOWN contract (outside the contract map) and were left out`);
}
// Optional closed 10m bars (same basis) for the rule-11 recent fight-price check.
const bars10m = a.bars10m ? JSON.parse(fs.readFileSync(a.bars10m, "utf8")).sort((x, y) => x.time - y.time) : null;
const registry = JSON.parse(fs.readFileSync(path.join(repo, "services/core/data/engine1-zone-registry.json"), "utf8"));
const fromTz = a["from-tz"] || "UTC";
const fromSec = parseFrom(a.from, fromTz);
const lastClose = bars[bars.length - 1].time + cfg.tfSec;
const nowSec = Math.floor(Date.now() / 1000);
const toSec = a.asof ? Math.floor(Date.parse(a.asof) / 1000) : Math.min(lastClose, nowSec);
let range = null;
if (a.range) {
  const m = String(a.range).match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
  if (!m || Number(m[1]) >= Number(m[2])) { console.error("--range must be LO-HI, e.g. 6840-7550"); process.exit(2); }
  range = { low: Number(m[1]), high: Number(m[2]) };
}

// Engine 18 zone history: optional, evidence only, fails soft (warning, never stops the run).
async function loadZoneHistory(src) {
  const docs = [];
  if (/^https?:\/\//.test(src)) {
    const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${u} -> HTTP ${r.status}`); return r.json(); };
    const index = await get(src);
    for (const z of index.zones || []) docs.push(await get(`${src}${src.includes("?") ? "&" : "?"}zoneId=${encodeURIComponent(z.zoneId)}`));
  } else if (fs.statSync(src).isDirectory()) {
    for (const f of fs.readdirSync(src).filter((x) => x.endsWith(".json"))) docs.push(JSON.parse(fs.readFileSync(path.join(src, f), "utf8")));
  } else {
    const d = JSON.parse(fs.readFileSync(src, "utf8"));
    docs.push(...(Array.isArray(d) ? d : d.records ? [d] : Object.values(d)));
  }
  return docs.map((d) => summarizeZoneHistory(d, toSec * 1000)).filter(Boolean); // cut at the survey time
}
let zoneHistory = null;
if (a["zone-history"]) {
  try { zoneHistory = await loadZoneHistory(String(a["zone-history"])); }
  catch (e) { warnings.push(`Engine 18 zone history not loaded (${String(e.message || e)}); run continues without it`); }
}

let r;
try {
  r = walkForward({ bars, fromSec, toSec, stepSec: Number(a.step || cfg.tfSec), registry, cfg, basis, leftBars, range, bars10m });
} catch (e) { console.error(String(e.message || e)); process.exit(3); }
warnings.push(...(r.warnings || []));
// Lookback sensitivity: same final survey from another start.
let compare = null;
if (a["compare-from"]) {
  const cFrom = parseFrom(a["compare-from"], fromTz);
  const c = surveyAsOf({ bars, asOfSec: r.asOf, fromSec: cFrom, registry, cfg, basis, range, leftBars });
  const same = (p, q) => p.type === q.type && Math.abs(p.mid - q.mid) <= cfg.trackMidPts;
  compare = {
    from: new Date(cFrom * 1000).toISOString(),
    changed: r.proposals.filter((p) => !c.proposals.some((q) => same(p, q))).map((p) => ({ type: p.type, low: p.low, high: p.high, mid: p.mid, nearestOther: c.proposals.filter((q) => Math.abs(q.mid - p.mid) < 40).map((q) => ({ type: q.type, low: q.low, high: q.high, mid: q.mid })) })),
    onlyWithOtherStart: c.proposals.filter((q) => !r.proposals.some((p) => same(p, q))).map((q) => ({ type: q.type, low: q.low, high: q.high, mid: q.mid })),
  };
}
// Look left for every owner zone in scope too (does the owner's midline recur further left?).
const ownerLookLeft = leftBars ? registryOnBasis(registry, basis).usable.filter((z) => z.high >= r.scope.low && z.low <= r.scope.high)
  .map((z) => ({ stableId: z.stableId, kind: z.kind, low: z.low, high: z.high, mid: z.mid, ...lookLeft(leftBars, z.mid, basis, r.asOf, cfg) })) : null;
// Attach Engine 18 live evidence per owner zone (by stableId, else by price id).
const ownerZoneEvidence = zoneHistory ? registryOnBasis(registry, basis).usable.map((z) => {
  const h = zoneHistory.find((x) => (x.stableId && x.stableId === z.stableId) || (x.lo === z.low && x.hi === z.high));
  return h ? { stableId: z.stableId, low: z.low, high: z.high, mid: z.mid, engine18: h } : null;
}).filter(Boolean) : null;
const keyFile = a["answer-key"] || path.join(here, "answerKey.owner-2026-12-05.json");
const answerKey = fs.existsSync(keyFile) ? JSON.parse(fs.readFileSync(keyFile, "utf8")) : null;
const answerScore = answerKey ? { key: path.basename(keyFile), ...scoreAgainstOwner(r.proposals, answerKey.zones, { ...cfg, answerKeyMidPts: answerKey.midTolPts ?? cfg.answerKeyMidPts }) } : null;
const span = (B) => B && B.length ? { from: new Date(B[0].time * 1000).toISOString(), to: new Date(B[B.length - 1].time * 1000).toISOString(), bases: [...new Set(B.map((b) => b.basis))] } : null;
const result = {
  schema: "engine1.surveyor.shadow.v1",
  generatedAt: new Date().toISOString(),
  asOf: new Date(r.asOf * 1000).toISOString(),
  from: new Date(fromSec * 1000).toISOString(),
  fromInput: { value: a.from, tz: fromTz },
  warnings,
  barsUsed: r.barsUsed,
  basis,
  inputs: { bars: { tfSec: cfg.tfSec, ...span(bars) }, left: leftBars ? { tfSec: leftTf, volumeUsed: false, ...span(leftBars) } : null, segments },
  price: r.price,
  scope: r.scope,
  config: cfg,
  proposals: r.proposals.map(toShadowRecord),
  detail: r.proposals,
  gaps: r.gaps,
  missedOwnerZones: r.missedOwnerZones,
  retainedProposals: r.retainedProposals ?? [],
  transientProposals: r.transientProposals ?? [],
  notes: r.notes,
  ownerLookLeft,
  ownerZoneEvidence,
  roundNumberLevels: r.roundNumberLevels,
  bigPictureAirPockets: r.bigPictureAirPockets,
  windows: r.windows,
  answerScore,
  range,
  compare,
  ownerNote: ownerNote(r),
};
for (const w of warnings) if (!result.ownerNote.includes(`WARNING: ${w}.`)) result.ownerNote.push(`WARNING: ${w}.`);
if (answerScore) {
  result.ownerNote.push(`Answer key (${answerScore.key}): ${answerScore.hits}/${answerScore.total} of your chart zones found (midline within ${answerKey.midTolPts ?? cfg.answerKeyMidPts} + overlap); midline error ${answerScore.midlineError.avgAbsFound} pts avg on found zones, ${answerScore.midlineError.avgAbsAll} over all:`);
  for (const x of answerScore.rows) result.ownerNote.push(`   ${x.owner.low}-${x.owner.high} (mid ${x.owner.mid}): ${x.hit ? "FOUND" : "not found"}; nearest ${x.nearest ? `${x.nearest.tier ?? ""} ${x.nearest.type} ${x.nearest.low}-${x.nearest.high} mid ${x.nearest.mid}` : "none"} (${x.midOffset >= 0 ? "+" : ""}${x.midOffset}).`);
}
if (compare) {
  result.ownerNote.push(`Lookback check: starting at ${compare.from} instead changes:`);
  for (const p of compare.changed) result.ownerNote.push(`   ${p.type} ${p.low}-${p.high} mid ${p.mid} is not found the same way${p.nearestOther.length ? `; instead ${p.nearestOther.map((q) => `${q.type} ${q.low}-${q.high} mid ${q.mid}`).join(", ")}` : ""}.`);
  for (const q of compare.onlyWithOtherStart) result.ownerNote.push(`   only with that start: ${q.type} ${q.low}-${q.high} mid ${q.mid}.`);
  if (!compare.changed.length && !compare.onlyWithOtherStart.length) result.ownerNote.push("   nothing.");
}
if (ownerLookLeft) {
  result.ownerNote.push(`Look left at your zones (${leftTf / 3600}h OHLC, midline +-${cfg.recurTolPts}):`);
  for (const z of ownerLookLeft) {
    const un = z.unadjusted.filter((u) => u.episodes).map((u) => `${u.basis} ${u.episodes} in ${u.monthList.join("/")}`).join("; ");
    result.ownerNote.push(`   ${z.stableId} ${z.low}-${z.high} mid ${z.mid}: ${z.scored.episodes} episodes (${z.scored.sessions} sessions) spanning ${z.scored.spanMonths} months (first to last), score ${z.scored.score}, on ${basis}${un ? `; older contracts NOT adjusted (not scored): ${un}` : ""}.`);
  }
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "surveyor_shadow.json"), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(out, "surveyor_owner_note.txt"), result.ownerNote.join("\n") + "\n");
console.log(`as of ${result.asOf}, ${r.barsUsed} closed bars from ${result.from}`);
console.log(result.ownerNote.join("\n"));
