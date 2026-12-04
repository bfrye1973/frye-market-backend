#!/usr/bin/env node
// Engine 1 Surveyor v1 — SHADOW run (research only, issue #598).
//
//   node scripts/research/engine1Surveyor/runSurveyor.mjs --bars /path/es_1h.json \
//     --from 2026-11-13 [--asof 2026-12-04T17:00:00Z] [--tf 3600] [--step 3600] \
//     [--left /path/es_4h.json --left-tf 14400] [--basis ESZ6] [--segments /path/segments.json] \
//     --out /path/outside/repo
//
// - --left: LOOK LEFT series (any length, no cap; OHLC only, volume not used) for recurrence.
// - Price basis: every bar is tagged with its contract (--segments, or the ES 2026 default below,
//   which is INFERRED from roll jumps in the backend series and has no offsets). Bars on another
//   contract with no offset are never mixed in: left out of the survey, reported UNADJUSTED.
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
import { SURVEYOR_CONFIG, walkForward, toShadowRecord, ownerNote, tagBasis, lookLeft } from "./surveyor.core.js";

// Default ES 2026 basis map. Boundaries inferred from the roll jumps in the backend series
// (weekend of Jun 12-14 and Sep 11-13 2026). offsetToCurrent null = unadjusted (not scored).
const ES_2026_SEGMENTS = [
  { basis: "ESM6", fromSec: 0, toSec: Date.parse("2026-06-13T00:00:00Z") / 1000, offsetToCurrent: null, source: "inferred" },
  { basis: "ESU6", fromSec: Date.parse("2026-06-13T00:00:00Z") / 1000, toSec: Date.parse("2026-09-12T00:00:00Z") / 1000, offsetToCurrent: null, source: "inferred" },
  { basis: "ESZ6", fromSec: Date.parse("2026-09-12T00:00:00Z") / 1000, toSec: Date.parse("2026-12-12T00:00:00Z") / 1000, offsetToCurrent: 0, source: "inferred" },
];

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const a = {};
const v = process.argv.slice(2);
for (let i = 0; i < v.length; i++) if (v[i].startsWith("--")) a[v[i].slice(2)] = v[i + 1]?.startsWith("--") ? true : v[++i];
if (!a.bars || !a.from || !a.out) { console.error("need --bars FILE --from YYYY-MM-DD --out DIR"); process.exit(2); }
const out = path.resolve(a.out);
if (out === repo || out.startsWith(repo + path.sep)) { console.error("--out must be outside the repository (licensed data)"); process.exit(2); }

const cfg = { ...SURVEYOR_CONFIG, tfSec: Number(a.tf || 3600) };
const basis = a.basis || "ESZ6";
const segments = a.segments ? JSON.parse(fs.readFileSync(a.segments, "utf8")) : ES_2026_SEGMENTS;
const bars = tagBasis(JSON.parse(fs.readFileSync(a.bars, "utf8")).sort((x, y) => x.time - y.time), segments);
const leftTf = Number(a["left-tf"] || 14400);
const leftBars = a.left ? tagBasis(JSON.parse(fs.readFileSync(a.left, "utf8")).sort((x, y) => x.time - y.time), segments).map((b) => ({ ...b, tfSec: leftTf })) : null;
const registry = JSON.parse(fs.readFileSync(path.join(repo, "services/core/data/engine1-zone-registry.json"), "utf8"));
const fromSec = Math.floor(Date.parse(a.from.length === 10 ? a.from + "T00:00:00Z" : a.from) / 1000);
const lastClose = bars[bars.length - 1].time + cfg.tfSec;
const nowSec = Math.floor(Date.now() / 1000);
const toSec = a.asof ? Math.floor(Date.parse(a.asof) / 1000) : Math.min(lastClose, nowSec);

const r = walkForward({ bars, fromSec, toSec, stepSec: Number(a.step || cfg.tfSec), registry, cfg, basis, leftBars });
// Look left for every owner zone in scope too (does the owner's midline recur further left?).
const ownerLookLeft = leftBars ? (registry.zones || []).filter((z) => z.status === "ACTIVE" && z.high >= r.scope.low && z.low <= r.scope.high)
  .map((z) => ({ stableId: z.stableId, kind: z.kind, low: z.low, high: z.high, mid: z.mid, ...lookLeft(leftBars, z.mid, basis, r.asOf, cfg) })) : null;
const span = (B) => B && B.length ? { from: new Date(B[0].time * 1000).toISOString(), to: new Date(B[B.length - 1].time * 1000).toISOString(), bases: [...new Set(B.map((b) => b.basis))] } : null;
const result = {
  schema: "engine1.surveyor.shadow.v1",
  generatedAt: new Date().toISOString(),
  asOf: new Date(r.asOf * 1000).toISOString(),
  from: new Date(fromSec * 1000).toISOString(),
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
  notes: r.notes,
  ownerLookLeft,
  ownerNote: ownerNote(r),
};
if (ownerLookLeft) {
  result.ownerNote.push("Look left at your zones (4h OHLC, midline +-" + cfg.recurTolPts + "):");
  for (const z of ownerLookLeft) {
    const un = z.unadjusted.filter((u) => u.episodes).map((u) => `${u.basis} ${u.episodes} in ${u.monthList.join("/")}`).join("; ");
    result.ownerNote.push(`   ${z.stableId} ${z.low}-${z.high} mid ${z.mid}: ${z.scored.episodes} episodes in ${z.scored.months} month(s) on ${basis}${un ? `; older contracts NOT adjusted (not scored): ${un}` : ""}.`);
  }
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "surveyor_shadow.json"), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(out, "surveyor_owner_note.txt"), result.ownerNote.join("\n") + "\n");
console.log(`as of ${result.asOf}, ${r.barsUsed} closed bars from ${result.from}`);
console.log(result.ownerNote.join("\n"));
