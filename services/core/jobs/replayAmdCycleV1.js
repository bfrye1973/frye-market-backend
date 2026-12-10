#!/usr/bin/env node
// Strategies S1: AMD cycle replay (research only). Reads stored closed 10m ES bars, runs the
// detector point in time over them, and prints the replay statistics. Writes nothing to the repo.
//
// Usage (data stays OUT of the repo):
//   node services/core/jobs/replayAmdCycleV1.js --bars /path/es10m.json [--max-range-atr 1.0,1.5,2.0] [--json /tmp/out.json]
//   node services/core/jobs/replayAmdCycleV1.js --replay-root /var/data/replay/es [...]
//
// --bars:        a JSON array of bars {time (s|ms|ISO), open, high, low, close} (or {bars:[...]}).
// --replay-root: the canonical Replay archive (YYYY-MM-DD/HHMM.json snapshots, like
//                auditMicroReplayLearning.js); the closed 10m bars are collected from each snapshot's
//                emaPosture.tenMinute (completedBars, else bars) and de-duplicated by bar time.
// --context:     optional JSON {engine26Zone, fibLevels, engine18} for confluence tags (as of that file;
//                NOT point in time; without it every tag is UNAVAILABLE).
// --as-of:       ISO time; bars that close after it are ignored (point in time).
// --manipulation-mode: STRICT (default, owner v1) or BOX (sensitivity: the diagram's manipulation box).
// --contract-code: the bars' contract code if known (e.g. ESZ26); basis is labeled unverified otherwise.
//                Setups/ranges touching a known roll window (Dec 11-18 2026) are flagged in the output.
import fs from "node:fs";
import path from "node:path";
import { detectAmdCyclesV1, AMD_CONFIG } from "../logic/strategies/amd/detectAmdCyclesV1.js";
import { summarizeAmdReplay } from "../logic/strategies/amd/summarizeAmdReplayV1.js";
import { ES_ROLL_WINDOWS } from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import { isEsSnapshotFileName, parseEsSnapshot } from "../logic/replay/esReplayFiles.js";

export function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith("--")) { a[k.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true; }
  }
  return a;
}

function barsFromSnapshot(j) {
  for (const s of [j, j?.snapshot, j?.data]) {
    const ten = s?.emaPosture?.tenMinute || s?.marketMeter?.layers?.emaPosture?.tenMinute;
    if (!ten) continue;
    const list = Array.isArray(ten.completedBars) && ten.completedBars.length ? ten.completedBars : ten.bars;
    if (Array.isArray(list)) return list;
  }
  return [];
}

export function loadReplayRootBars(root) {
  const out = new Map();
  const walk = dir => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && isEsSnapshotFileName(e.name)) {
        let j; try { j = parseEsSnapshot(full, fs.readFileSync(full)); } catch { continue; }
        for (const b of barsFromSnapshot(j)) { const t = b?.time ?? b?.t ?? b?.tSec; if (t != null && !out.has(String(t))) out.set(String(t), b); }
      }
    }
  };
  walk(root);
  return [...out.values()];
}

export function runReplay({ bars, maxRangeAtrList = [AMD_CONFIG.maxRangeAtr], context = null, asOfMs = null, contractCode = null, manipulationMode = AMD_CONFIG.manipulationMode }) {
  const contract = { code: contractCode, basis: contractCode ? "REPLAY_INPUT_DECLARED" : "REPLAY_BARS_FRONT_CONTRACT_UNVERIFIED", rollWindows: ES_ROLL_WINDOWS };
  return maxRangeAtrList.map(m => {
    const result = detectAmdCyclesV1({ bars, asOfMs, context, contract, config: { maxRangeAtr: m, manipulationMode } });
    return { maxRangeAtr: m, manipulationMode, result, summary: summarizeAmdReplay(result, bars) };
  });
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  let bars = [];
  if (typeof a.bars === "string") { const j = JSON.parse(fs.readFileSync(a.bars, "utf8")); bars = Array.isArray(j) ? j : (j.bars || []); }
  else if (typeof a["replay-root"] === "string") bars = loadReplayRootBars(a["replay-root"]);
  else { console.error("usage: --bars <file> | --replay-root <dir>"); process.exit(2); }
  const context = typeof a.context === "string" ? JSON.parse(fs.readFileSync(a.context, "utf8")) : null;
  const list = typeof a["max-range-atr"] === "string" ? a["max-range-atr"].split(",").map(Number).filter(Number.isFinite) : [AMD_CONFIG.maxRangeAtr];
  const asOfMs = typeof a["as-of"] === "string" ? Date.parse(a["as-of"]) : null;
  const contractCode = typeof a["contract-code"] === "string" ? a["contract-code"] : null;
  const mm = typeof a["manipulation-mode"] === "string" ? a["manipulation-mode"].toUpperCase() : "STRICT";
  if (!["STRICT", "BOX"].includes(mm)) { console.error("--manipulation-mode must be STRICT or BOX"); process.exit(2); }
  const manipulationMode = mm;
  const runs = runReplay({ bars, maxRangeAtrList: list, context, asOfMs, contractCode, manipulationMode });
  for (const { maxRangeAtr, summary: s } of runs) {
    console.log(`\n=== maxRangeAtr ${maxRangeAtr} | mode ${manipulationMode} | bars ${s.barsUsed} ${s.firstBarUtc} .. ${s.lastClosedBarUtc} | ranges ${s.ranges} (gap-interrupted ${s.rangesGapInterrupted}) | roll-window setups ${s.setupsTouchingRollWindow} ===`);
    const line = (k, g) => console.log([k.padEnd(20), `sweeps ${g.sweeps}`, `fvg ${g.fvgSetups}`, `retest ${g.retested} (${g.retestPct}%)`,
      ...["OPPOSITE_EDGE", "X1000", "X1272", "X1618"].map(t => `${t} ${g.targets[t].hits} (${g.targets[t].pct}%, med ${g.targets[t].medianMinutesFromSweep}m; after FVG ${g.targets[t].hitAfterFvg}/${g.targets[t].openAtFvg})`),
      `inval ${g.invalidated}`, `MFE med ${g.mfeMedian}`, `MAE med ${g.maeMedian}`, g.smallSample ? "SMALL SAMPLE" : ""].join(" | "));
    line("ALL", s.all);
    for (const [k, g] of Object.entries(s.byDirectionSession)) line(k, g);
    for (const [k, g] of Object.entries(s.byZoneTag)) line(`zone:${k}`, g);
    for (const [k, g] of Object.entries(s.byFibTag)) line(`fib:${k}`, g);
  }
  if (typeof a.json === "string") fs.writeFileSync(a.json, JSON.stringify(runs.map(r => ({ maxRangeAtr: r.maxRangeAtr, manipulationMode: r.manipulationMode, summary: r.summary, setups: r.result.setups, ranges: r.result.ranges })), null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
