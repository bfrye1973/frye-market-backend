#!/usr/bin/env node
// Strategies: ABC correction detector replay (SHADOW, research only). Reads stored closed ES bars, runs the detector point in time,
// lists the setups it finds and prints descriptive counts. Writes nothing to the repo. Rule sheet: docs/strategies/ABC_DETECTOR_RULE_SHEET.md
//
// Usage (data stays OUT of the repo, e.g. in /tmp):
//   node services/core/jobs/replayAbcDetectorV1.js --bars /tmp/es10m.json [--tf 10] [--from 2026-12-11] [--to 2026-12-17]
//        [--swing-pts 5,18] [--as-of ISO] [--contract-code ESH7] [--json /tmp/out.json]
//
// --bars: a JSON array of bars {time (s|ms|ISO), open, high, low, close} or {bars:[...]} (e.g. a saved copy of
//         GET /api/v1/futures/ohlc?symbol=ES&timeframe=10m or /api/v1/es-bar-archive?tf=10m&from=..&to=..).
//         Never mix contracts: the archive holds raw ESZ6 and ESH7 bars; use one basis (the futures/ohlc feed is one contract).
// --from/--to: list only setups whose B point falls on these dates (UTC). The detector still sees every earlier bar.
import fs from "node:fs";
import { detectAbcSetupsV1, ABC_CONFIG } from "../logic/strategies/abcDetectorV1.js";

export const SMALL_SAMPLE = 30;
const ROLL_WINDOWS = [{ from: "2026-12-11", to: "2026-12-18", fromContract: "ESZ26", toContract: "ESH27" }];

export function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith("--")) a[k.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  return a;
}

export function loadBars(file) {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(j) ? j : Array.isArray(j?.bars) ? j.bars : [];
}

const rate = (k, n) => ({ count: k, of: n, rate: n ? Number((k / n).toFixed(3)) : null, smallSample: n < SMALL_SAMPLE });

export function summarizeAbcReplay(setups) {
  const by = (f) => setups.reduce((m, s) => { const k = f(s); m[k] = (m[k] || 0) + 1; return m; }, {});
  const groups = {};
  for (const s of setups) {
    const k = `${s.swingPts}pt ${s.side}`;
    (groups[k] ||= []).push(s);
  }
  const outcome = list => {
    const active = list.filter(s => s.checks.abcFormed);
    const trig = list.filter(s => s.checks.trigger.ok);
    return {
      found: list.length, setupActive: active.length,
      triggeredOfActive: rate(trig.length, active.length),
      waveBTargetOfTriggered: rate(trig.filter(s => s.targetsHit.includes("WAVE_B")).length, trig.length),
      pointZeroOfTriggered: rate(trig.filter(s => s.targetsHit.includes("POINT_0")).length, trig.length),
      invalidAfterTrigger: rate(trig.filter(s => s.status === "INVALID").length, trig.length),
      htfSweepOfTriggered: rate(trig.filter(s => s.checks.htfSweep.ok).length, trig.length),
      againstBiasOfTriggered: rate(trig.filter(s => s.againstBias).length, trig.length),
    };
  };
  return {
    note: "Descriptive counts only. NOT probabilities. Groups under 30 are small samples.",
    total: outcome(setups),
    byStatus: by(s => s.status), bySession: by(s => s.session),
    byTriggerKind: by(s => (s.checks.trigger.ok ? s.checks.trigger.kinds.join("+") : "NONE")),
    groups: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, outcome(v)])),
  };
}

export function runReplay({ bars, tf = 10, from = null, to = null, swingPts = null, asOf = null, contractCode = null } = {}) {
  const config = swingPts ? { swingPts } : {};
  const r = detectAbcSetupsV1({ bars, tfMinutes: tf, config, asOf, contractCode, rollWindows: ROLL_WINDOWS });
  const inRange = s => { const d = s.points.b.barStartUtc.slice(0, 10); return (!from || d >= from) && (!to || d <= to); };
  const setups = r.setups.filter(inRange);
  return { asOfUtc: r.asOfUtc, barsUsed: r.barsUsed, tfMinutes: tf, htfMinutes: r.htfMinutes, swingPts: r.config.swingPts, from, to, setups, summary: summarizeAbcReplay(setups) };
}

const az = s => (s ? new Date(Date.parse(s) - 7 * 3600e3).toISOString().slice(5, 16).replace("T", " ") : "-");
export function formatSetup(s) {
  const p = s.points, L = s.levels || {};
  return [`${s.swingPts}pt`, s.direction, s.side, s.session,
    `0 ${p.zero.price}@${az(p.zero.barStartUtc)}`, `A ${p.a.price}@${az(p.a.barStartUtc)}`, `B ${p.b.price}@${az(p.b.barStartUtc)}`,
    `C${p.c?.provisional ? "?" : ""} ${p.c?.price ?? "-"}@${az(p.c?.barStartUtc)}`,
    `50%C ${L.mid50C ?? "-"}`, `str ${s.strength?.score ?? "-"}/4`, `sweep ${s.checks.htfSweep.ok ? "Y" : "N"}`,
    `trig ${s.checks.trigger.ok ? s.checks.trigger.kinds.join("+") + "@" + az(s.checks.trigger.atUtc) : "-"}`,
    `${s.status}${s.statusReason ? "(" + s.statusReason + ")" : ""}`, s.targetsHit.join(",") || "", s.againstBias ? "AGAINST_BIAS" : ""].join(" | ");
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const a = parseArgs(process.argv.slice(2));
  if (!a.bars) { console.error("need --bars <file> (kept outside the repo)"); process.exit(2); }
  const out = runReplay({
    bars: loadBars(a.bars), tf: Number(a.tf || ABC_CONFIG.tfMinutes), from: a.from || null, to: a.to || null,
    swingPts: a["swing-pts"] ? String(a["swing-pts"]).split(",").map(Number) : null, asOf: a["as-of"] || null, contractCode: a["contract-code"] || null,
  });
  console.log(`ABC replay (shadow, research only) tf=${out.tfMinutes}m htf=${out.htfMinutes}m swingPts=${out.swingPts} bars=${out.barsUsed} asOf=${out.asOfUtc} (times AZ)`);
  for (const s of out.setups) console.log(formatSetup(s));
  console.log(JSON.stringify(out.summary, null, 2));
  if (a.json) fs.writeFileSync(a.json, JSON.stringify(out, null, 2));
}
