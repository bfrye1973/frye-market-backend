#!/usr/bin/env node
// Engine 22 hindsight history job (#986): owner wave points + ES 10m completed bars -> JSONL on the server disk.
// Research only. Never touches live cards, the Recorder, the Master Sheet or any trading path.
//
// Run on the server (Render shell), after the owner confirms the confirmation rule:
//   node services/core/jobs/buildEngine22HindsightHistory.js
// Options (all optional):
//   --points <file>     owner points JSON (default services/core/data/engine22/backtest/owner-wave-points-20261220.json)
//   --bars-file <file>  10m bars JSON array [{time,open,high,low,close}] instead of the live feed
//   --out <file>        output JSONL (default $ENGINE22_HINDSIGHT_OUT or
//                       /var/data/replay/engine22/backtest/hindsight-minute-minor-2026-10-20_2026-12-18.jsonl)
//   --w4-overlap RULEBOOK|OWNER_ACCEPTED   W4 kill line policy (default: the owner file w4Overlap.policy, else RULEBOOK)
//   --dry-run           build and print the summary, write nothing
// Bars: the ES live-contract feed (same frame as the owner's prices: /api/v1/futures/ohlc?symbol=ES, no continuous),
// 10m, from 60 days before the window to the window end. The job fails if the feed's contract is not the one in the
// owner file (priceFrame.expectedContract). Bars are never written to the repo; the output stays on the server.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { buildHindsightHistoryV1, toJsonl, BAR_SEC } from "../logic/engine22/backtest/buildHindsightHistoryV1.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_POINTS = path.join(HERE, "..", "data", "engine22", "backtest", "owner-wave-points-20261220.json");
export const DEFAULT_OUT = "/var/data/replay/engine22/backtest/hindsight-minute-minor-2026-10-20_2026-12-18.jsonl";
const SETTLE_SEC = 120;

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

// ESH7 and ESH2027 are the same contract (short vs long year). Compare root + month code + last year digit.
export function sameContract(a, b) {
  const norm = (x) => {
    const m = String(x || "").trim().toUpperCase().match(/^([A-Z]+?)([FGHJKMNQUVXZ])(\d{1,4})$/);
    return m ? `${m[1]}${m[2]}${m[3].slice(-1)}` : String(x || "").trim().toUpperCase();
  };
  return norm(a) === norm(b);
}

export async function loadFeedBars({ ownerDoc, nowMs = Date.now() }) {
  const { resolveFuturesContract, fetchFuturesAggs } = await import("../providers/futuresOhlcProvider.js");
  const resolver = await resolveFuturesContract("ES");
  const expected = ownerDoc.priceFrame?.expectedContract ?? null;
  if (expected && !sameContract(resolver.resolvedSymbol, expected)) {
    throw new Error(`FEED_CONTRACT_MISMATCH: feed ${resolver.resolvedSymbol}, owner prices are on ${expected}`);
  }
  const from = new Date(Date.parse(`${ownerDoc.window.fromAz}T00:00:00Z`) - 60 * 86400000).toISOString().slice(0, 10);
  const to = new Date(Date.parse(`${ownerDoc.window.toAz}T00:00:00Z`) + 2 * 86400000).toISOString().slice(0, 10);
  const bars = await fetchFuturesAggs({ resolvedSymbol: resolver.resolvedSymbol, resolution: "10min", startDate: from, endDate: to, limit: 50000 });
  const nowSec = Math.floor(nowMs / 1000);
  return { contract: resolver.resolvedSymbol, bars: bars.filter((b) => b.time + BAR_SEC + SETTLE_SEC <= nowSec) };
}

export async function runHindsightJob({ argv = process.argv.slice(2), env = process.env, nowMs = Date.now(), loadBars = loadFeedBars, log = console.log } = {}) {
  const pointsFile = arg(argv, "--points") ?? DEFAULT_POINTS;
  const ownerText = fs.readFileSync(pointsFile, "utf8");
  const ownerDoc = JSON.parse(ownerText);
  let bars, contract = null, barsSource;
  const barsFile = arg(argv, "--bars-file");
  if (barsFile) {
    bars = JSON.parse(fs.readFileSync(barsFile, "utf8"));
    barsSource = `file:${barsFile}`;
  } else {
    ({ bars, contract } = await loadBars({ ownerDoc, nowMs }));
    barsSource = "feed:/api/v1/futures/ohlc symbol=ES 10m (live contract)";
  }
  const options = {};
  const w4 = arg(argv, "--w4-overlap");
  if (w4) options.w4OverlapPolicy = w4;
  const { meta, lines } = buildHindsightHistoryV1({ ownerDoc, bars, options });
  const body = toJsonl(lines);
  const out = arg(argv, "--out") ?? env.ENGINE22_HINDSIGHT_OUT ?? DEFAULT_OUT;
  const fullMeta = { ...meta, generatedAtUtc: new Date(nowMs).toISOString(), barsSource, barsContract: contract,
    ownerPointsFile: path.basename(pointsFile), ownerPointsSha256: sha(ownerText),
    barsSha256: sha(JSON.stringify(bars.map((b) => [b.time, b.open, b.high, b.low, b.close]))), outputSha256: sha(body), output: out };
  if (!argv.includes("--dry-run")) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const tmp = `${out}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, body, "utf8");
    fs.renameSync(tmp, out);
    fs.writeFileSync(out.replace(/\.jsonl$/, "") + ".meta.json", JSON.stringify(fullMeta, null, 2), "utf8");
  }
  log(JSON.stringify({ ok: true, dryRun: argv.includes("--dry-run"), out, lines: lines.length, bars: meta.bars,
    points: meta.points.map((p) => `${p.degree} ${p.label} ${p.price} bar ${p.barAz ?? "-"} confirmed ${p.confirmedAtUtc} (${p.confirmedVia})`),
    ownerRuleFlags: meta.ownerRuleFlags, ownerLabelWarnings: meta.ownerLabelWarnings, outputSha256: fullMeta.outputSha256 }, null, 2));
  return { meta: fullMeta, lines };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runHindsightJob().catch((e) => {
    console.error(`[ENGINE22 HINDSIGHT] FAILED ${e?.message || e}`);
    process.exit(1);
  });
}
