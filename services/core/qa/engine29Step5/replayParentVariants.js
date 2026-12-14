// Engine 29 Step 5 (research only): replay the 30m Parent move and shadow
// "end of move" variants on archived ES 10m bars (rolled up to 30m).
// No live change. Bars are fetched at runtime (never stored in the repo).
//
//   node qa/engine29Step5/replayParentVariants.js --from 2026-11-19 --to 2026-12-11 [--base URL] [--json out.json]
import fs from "node:fs";
import { deriveAdaptiveDirectionalMove } from "../../logic/engine29/tacticalCharacter/tacticalCharacterUtils.js";
import { resolveDirectionalMoveParent } from "../../logic/engine29/tacticalCharacter/resolveDirectionalMoveParent.js";
import { stepParentVariant, PARENT_VARIANTS } from "./parentVariants.js";

const VIEW_BARS = 120;        // completed 30m bars handed to the detector
const FALSE_END_BARS = 6;     // 3 hours: did the old move make a new extreme after "end"?

export function rollUpTo30m(bars10m) {
  const out = new Map();
  for (const b of [...bars10m].sort((a, b) => a.time - b.time)) {
    const k = Math.floor(b.time / 1800) * 1800;
    const cur = out.get(k);
    if (!cur) out.set(k, { time: k, open: b.open, high: b.high, low: b.low, close: b.close, n: 1, contract: b.contract });
    else { cur.high = Math.max(cur.high, b.high); cur.low = Math.min(cur.low, b.low); cur.close = b.close; cur.n += 1; }
  }
  // a 30m bar is only usable when all three 10m bars are present (finished)
  return [...out.values()].filter((b) => b.n === 3).map((b) => ({ ...b, completed: true }));
}

export function replay(bars30, variants = PARENT_VARIANTS) {
  const state = Object.fromEntries(variants.map((v) => [v.id, null]));
  const events = Object.fromEntries(variants.map((v) => [v.id, []]));
  const active = Object.fromEntries(variants.map((v) => [v.id, 0]));
  let steps = 0;
  for (let i = 50; i < bars30.length; i += 1) {
    const bars = bars30.slice(Math.max(0, i + 1 - VIEW_BARS), i + 1);
    const candidate = deriveAdaptiveDirectionalMove({ bars, freshness: { stale: false } });
    candidate.latestTime = bars.at(-1).time;
    candidate.latestClose = bars.at(-1).close;
    steps += 1;
    for (const v of variants) {
      const prior = state[v.id];
      const next = stepParentVariant(v, { candidate, prior, bars, resolveParent: resolveDirectionalMoveParent });
      if (prior?.active && (!next.active || next.direction !== prior.direction)) {
        events[v.id].push({ i, dir: prior.direction, extreme: next.extremeClose ?? prior.extremeClose, close: bars.at(-1).close, why: next.endReason || next.reason });
      }
      if (next.active) active[v.id] += 1;
      state[v.id] = next;
    }
  }
  const rows = variants.map((v) => {
    const ev = events[v.id];
    let falseEnds = 0, giveback = 0;
    for (const e of ev) {
      giveback += Math.abs(e.extreme - e.close);
      const after = bars30.slice(e.i + 1, e.i + 1 + FALSE_END_BARS);
      const newExtreme = e.dir === "UP" ? after.some((b) => b.close > e.extreme) : after.some((b) => b.close < e.extreme);
      if (newExtreme) falseEnds += 1;
    }
    return {
      variant: v.id, label: v.label,
      moveEnds: ev.length,
      avgPointsGivenBackAtEnd: ev.length ? +(giveback / ev.length).toFixed(1) : null,
      falseEnds, falseEndPct: ev.length ? Math.round((100 * falseEnds) / ev.length) : null,
      pctTimeActive: Math.round((100 * active[v.id]) / steps),
    };
  });
  return { steps, rows };
}

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const base = arg("--base", "https://frye-market-backend-1.onrender.com");
  const from = arg("--from"), to = arg("--to");
  const r = await fetch(`${base}/api/v1/es-bar-archive?tf=10m&from=${from}&to=${to}`);
  const d = await r.json();
  const contracts = [...new Set(d.bars.map((b) => b.contract))];
  const bars30 = rollUpTo30m(d.bars);
  const out = { from, to, bars10m: d.count, bars30m: bars30.length, contracts, ...replay(bars30) };
  console.log(JSON.stringify(out, null, 2));
  const j = arg("--json"); if (j) fs.writeFileSync(j, JSON.stringify(out, null, 2));
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
