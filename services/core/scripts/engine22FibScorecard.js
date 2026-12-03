#!/usr/bin/env node
// Engine 22 Scorer (A2, issue #455): score published Micro/Submicro Fib levels on closed 10m bars,
// append FINAL outcomes to the append-only ledger, and print a scorecard.
// RESEARCH ONLY. NOT CALIBRATED. Never says buy or sell; never touches Engine 6.
//
// Usage:
//   node services/core/scripts/engine22FibScorecard.js --bars <file.json | https-url> [--ledger <path>]
//        [--as-of <ISO>] [--from <ISO>] [--zones-git] [--dry-run] [--json] [--sensitivity]
// --bars    10m bars: a JSON list {time, high, low, close} (e.g. /api/v1/futures/ohlc?symbol=ES&timeframe=10m)
//           or the wave-read-inputs response (bars.tenMinute). Keep raw bars OUT of the repo.
// --ledger  JSONL ledger path (default $ENGINE22_FIB_SCORE_LEDGER_PATH or /var/data/replay/engine22-fib-score-ledger.jsonl)
// --zones-git  read Engine 26 NEG zones point in time from the git history of the owner zone file (read-only).
// --dry-run    score and print, append nothing.
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {resolve, dirname} from "node:path";
import {collectPublishedFibLevelsV1} from "../logic/engine22/scorer/publishedFibLevelsV1.js";
import {DEFAULT_SCORER_CONFIG, SCORER_VERSION, FIB_SCORE_SCHEMA, NOT_CALIBRATED, normalizeBars, scoreLevelV1, randomControlsV1,
  summarizeOutcomesV1, scoreConfluenceV1, summarizeConfluenceV1, parseNegotiatedZones} from "../logic/engine22/scorer/scoreFibLevelsV1.js";
import {DEFAULT_LEDGER_PATH, configHash, readLedger, appendFinalRecords} from "../logic/engine22/scorer/fibScoreLedgerV1.js";

const ZONE_FILE = "services/core/data/es-smz-manual-zones.txt";

export function zoneVersionsFromGit(repoRoot) {
  const log = execFileSync("git", ["-C", repoRoot, "log", "--format=%H %cI", "--", ZONE_FILE], {encoding: "utf8"}).trim().split("\n").filter(Boolean);
  return log.map(l => { const [sha, iso] = l.split(" "); return {sha, fromMs: Date.parse(iso), zones: parseNegotiatedZones(execFileSync("git", ["-C", repoRoot, "show", `${sha}:${ZONE_FILE}`], {encoding: "utf8"}))}; })
    .sort((a, b) => a.fromMs - b.fromMs);
}

/** Run the scorer once. Pure apart from the optional ledger append. */
export function runScorecard({bars, asOfMs, fromMs = null, zoneVersions = [], config = DEFAULT_SCORER_CONFIG, build = null, ledgerPath = null, dryRun = false, nowIso = new Date().toISOString()}) {
  const first = bars.length ? bars[0].startMs : asOfMs;
  const levels = collectPublishedFibLevelsV1({fromMs: fromMs ?? first, toMs: asOfMs, build});
  const cHash = configHash({SCORER_VERSION, ...config});
  const scored = levels.map(level => {
    const s = scoreLevelV1({level, bars, asOfMs, config});
    return {kind: "FIB_LEVEL_OUTCOME", scoreSchema: FIB_SCORE_SCHEMA, scorerVersion: SCORER_VERSION, configHash: cHash,
      recordId: level.id, identity: level.identity, degree: level.degree, mapPath: level.mapPath, levelType: level.levelType, ratio: level.ratio, label: level.label,
      basis: level.basis, parentLength: level.parentLength, publishFromUtc: level.publishFromUtc, validToUtc: level.validToUtc,
      asOfUtc: new Date(asOfMs).toISOString(), ...s, label_: NOT_CALIBRATED};
  });
  // Random controls are their own records: written only once the control itself is final, so a
  // control that was still open on an earlier run is re-evaluated on later runs (never frozen as pending).
  const controls = [];
  if (config.randomK > 0) levels.forEach((level, i) => {
    const s = scored[i];
    if (!s.final || s.excluded) return;
    const control = randomControlsV1({level, allLevels: levels, bars, asOfMs, config});
    if (control) controls.push({kind: "FIB_LEVEL_CONTROL", scorerVersion: SCORER_VERSION, configHash: cHash, recordId: level.id, asOfUtc: new Date(asOfMs).toISOString(), final: control.final, control});
  });
  const cases = scoreConfluenceV1({levels, zoneVersions, bars, asOfMs, config}).map(c => ({kind: "CONFLUENCE_CASE", scorerVersion: SCORER_VERSION, configHash: cHash, recordId: c.id, asOfUtc: new Date(asOfMs).toISOString(), ...c}));
  let ledger = {appended: 0, skipped: 0, dryRun};
  if (ledgerPath) ledger = {...appendFinalRecords(ledgerPath, [...scored, ...controls, ...cases], {nowIso, dryRun}), dryRun};
  const finals = ledgerPath && !dryRun ? readLedger(ledgerPath).filter(r => r.configHash === cHash) : [...scored, ...controls, ...cases].filter(r => r.final);
  // Join final controls onto final level outcomes.
  const ctl = new Map(finals.filter(r => r.kind === "FIB_LEVEL_CONTROL").map(r => [r.recordId, r.control]));
  const joined = finals.filter(r => r.kind !== "FIB_LEVEL_CONTROL").map(r => (r.kind === "FIB_LEVEL_OUTCOME" && ctl.has(r.recordId) ? {...r, control: ctl.get(r.recordId)} : r));
  const open = controls.filter(c => !c.final).length;
  return {levels, scored, cases, ledger, card: buildCard({finals: joined, scored, cases, config, cHash, asOfMs, openControls: open})};
}

function buildCard({finals, scored, cases, config, cHash, asOfMs, openControls = 0}) {
  const fib = finals.filter(r => r.kind === "FIB_LEVEL_OUTCOME");
  const conf = finals.filter(r => r.kind === "CONFLUENCE_CASE");
  const by = (rows, f) => { const m = {}; for (const r of rows) (m[f(r)] ||= []).push(r); return Object.fromEntries(Object.entries(m).sort().map(([k, v]) => [k, summarizeOutcomesV1(v, {minSample: config.minSamplePerLevel})])); };
  return {
    schema: "engine22.scorer.scorecard.v1", scorerVersion: SCORER_VERSION, configHash: cHash, asOfUtc: new Date(asOfMs).toISOString(),
    label: NOT_CALIBRATED, researchOnly: true, noExecution: true, noPermissionCreated: true,
    config: {reversal: `X = ${config.reversalFraction * 100}% of parent wave; N = ${config.reversalBars.submicro} (Submicro) / ${config.reversalBars.micro} (Micro) subsequent closed ${config.barMinutes}m bars`, randomK: config.randomK, seed: config.seed},
    overall: summarizeOutcomesV1(fib, {minSample: config.minSamplePerLevel}),
    byDegree: by(fib, r => r.degree),
    byDegreeRatio: by(fib, r => `${r.degree} ${Number(r.ratio).toFixed(3)}`),
    byMap: by(fib, r => `${r.degree} ${r.levelType}`),
    controlsNote: `Fib vs random uses only final levels whose random controls are also final; ${openControls} final level(s) still have open controls (random levels in a window that is still open).`,
    pending: {levelsOpenNoTouch: scored.filter(r => r.status === "NO_TOUCH_OPEN").length, touchedPending: scored.filter(r => r.status === "TOUCHED_PENDING").map(r => `${r.degree} ${r.label} ${r.price} (${r.touchObservedUtc})`)},
    confluence: {...summarizeConfluenceV1(conf, {minSample: config.minSampleConfluence}), pending: cases.filter(c => c.status === "PENDING").length,
      notTriggeredOpen: cases.filter(c => c.status === "NOT_TRIGGERED_OPEN").length,
      cases: conf.filter(c => c.status === "RESOLVED").map(c => ({degree: c.degree, ratio: c.ratio, fib: c.fibPrice, midline: c.zone.midline, extreme: c.waveExtreme, overshoot: c.overshoot, hitX: c.hitX, hitStrict: c.hitStrict}))},
  };
}

function printCard(card) {
  const f = v => (v == null ? "-" : v);
  const row = (name, s) => `${name.padEnd(44)} n=${String(s.levels).padStart(3)} touched=${String(s.touched).padStart(3)} rev=${f(s.reversed)}/${f(s.reversalResolved)} (${f(s.reversalRate)}) MFE/MAE10 ${f(s.mfe10Mean)}/${f(s.mae10Mean)} 30 ${f(s.mfe30Mean)}/${f(s.mae30Mean)} 60 ${f(s.mfe60Mean)}/${f(s.mae60Mean)}`;
  const L = [];
  L.push(`ENGINE 22 FIB SCORECARD as of ${card.asOfUtc} — ${card.label}; research only`);
  L.push(`Rule: ${card.config.reversal}; random K=${card.config.randomK} seed=${card.config.seed}; config ${card.configHash}`);
  L.push(row("ALL", card.overall));
  for (const [k, s] of Object.entries(card.byDegree)) L.push(row(k, s));
  for (const [k, s] of Object.entries(card.byMap)) L.push(row(k, s));
  for (const [k, s] of Object.entries(card.byDegreeRatio)) L.push(row(k, s));
  const v = card.overall.fibVsRandom;
  L.push(card.controlsNote);
  if (v) L.push(`Fib vs random (${v.levels} levels, K=${v.K}): touch ${v.fibTouchRate} vs ${v.randomTouchRate} (p=${v.pTouch}); reversal ${f(v.fibReversalRate)} (n=${v.fibReversalN}) vs ${f(v.randomReversalRate)} (p=${f(v.pReversal)})`);
  L.push(`Pending: ${card.pending.levelsOpenNoTouch} open untouched levels; touched awaiting bars: ${card.pending.touchedPending.join("; ") || "none"}`);
  const c = card.confluence;
  L.push(`Confluence (Fib <= 3.00 of NEG zone midline): flagged ${c.flagged}, resolved ${c.resolved}, hit within X ${c.hitX}/${c.resolved} (${f(c.hitRateX)}), within 3.00 ${c.hitStrict}/${c.resolved}; pending ${c.pending}; not yet reached (open) ${c.notTriggeredOpen}; ${c.calibration} (min ${c.minSample})`);
  return L.join("\n");
}

function arg(name, def = null) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; }
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const src = arg("--bars");
  if (!src) { console.error("--bars <file|url> is required"); process.exit(2); }
  const raw = /^https?:\/\//.test(src) ? await (await fetch(src)).json() : JSON.parse(readFileSync(src, "utf8"));
  const asOfMs = arg("--as-of") ? Date.parse(arg("--as-of")) : Date.now();
  const bars = normalizeBars(raw).filter(b => b.endMs <= asOfMs);
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const zoneVersions = process.argv.includes("--zones-git") ? zoneVersionsFromGit(repoRoot) : [];
  const out = runScorecard({bars, asOfMs, fromMs: arg("--from") ? Date.parse(arg("--from")) : null, zoneVersions,
    ledgerPath: arg("--ledger", DEFAULT_LEDGER_PATH), dryRun: process.argv.includes("--dry-run")});
  if (process.argv.includes("--sensitivity")) {
    // Reversal sensitivity (issue #455): X 5/10/15% of the parent wave, N 2/3/6 closed bars. Not ledgered.
    for (const fr of [0.05, 0.10, 0.15]) for (const n of [2, 3, 6]) {
      const cfg = {...DEFAULT_SCORER_CONFIG, reversalFraction: fr, reversalBars: {submicro: n, micro: n}, randomK: 0};
      const s = summarizeOutcomesV1(runScorecard({bars, asOfMs, zoneVersions: [], config: cfg}).scored.filter(r => r.final));
      console.log(`sensitivity X=${fr * 100}% N=${n}: reversed ${s.reversed}/${s.reversalResolved} (${s.reversalRate ?? "-"})`);
    }
  }
  // Same run ignoring scenario decider breaks (comparison only; not ledgered).
  const alt = summarizeOutcomesV1(runScorecard({bars, asOfMs, zoneVersions: [], config: {...DEFAULT_SCORER_CONFIG, respectDecider: false, randomK: 0}}).scored.filter(r => r.final));
  out.card.ignoringDeciderBreaks = {levels: alt.levels, touched: alt.touched, reversed: alt.reversed, reversalResolved: alt.reversalResolved, reversalRate: alt.reversalRate};
  const verb = out.ledger.dryRun ? "DRY RUN: would append" : "appended";
  if (process.argv.includes("--json")) console.log(JSON.stringify({ledger: {[out.ledger.dryRun ? "wouldAppend" : "appended"]: out.ledger.appended, alreadyPresent: out.ledger.skipped}, card: out.card}, null, 1));
  else console.log(printCard(out.card) + `\nIgnoring decider breaks (comparison): levels ${alt.levels}, touched ${alt.touched}, reversed ${alt.reversed}/${alt.reversalResolved} (${alt.reversalRate ?? "-"})` + `\nLedger: ${verb} ${out.ledger.appended}, already present ${out.ledger.skipped}`);
}
export {printCard};
