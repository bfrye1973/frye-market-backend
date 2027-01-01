// Engine 3 — when it stays out (docs/engines/ENGINE3.md §2: Brian's earlier decisions, kept). Pure.
// Each lock says pass / not and why. A lock with a side blocks that side only. "After a closed trade" is afterClose.js.
import { V8_CONFIG } from "./config.js";
import { SIDES, fin, r2, insideZone } from "./rules.js";

const HOUR = 3600e3;

/** §0: Strategy 1 trades only while the 30-minute ES Master line is yellow (Dec 30 14:16). */
export const lineLock = (line) => ({ name: "ES_MASTER_YELLOW", pass: line?.ok === true && line.color === "YELLOW",
  detail: line?.ok === true ? `the 30-minute ES Master line is ${line.color.toLowerCase()} (${r2(line.reading)})${line.color === "YELLOW" ? "" : ": Strategy 2's turn"}` : `the 30-minute ES Master line is not known yet${line?.reason ? ` (${line.reason})` : ""}` });

/** Engine 22's count: dead or not read = no trade (Dec 7, Dec 21 13:15). */
export function countLock(engine22) {
  const dead = engine22?.countKilled === true, ok = engine22?.countKilled === false;
  return { state: dead ? "KILLED" : ok ? "OK" : "NOT_READ", name: "ENGINE22_COUNT_OK", pass: ok,
    detail: dead ? `Engine 22 count is dead${engine22.reason ? ` (${engine22.reason})` : ""}` : ok ? "Engine 22 count is alive" : `Engine 22 was not read${engine22?.reason ? ` (${engine22.reason})` : ""}` };
}

/** Submicro wave 5 (Dec 21 07:44) or wave C (Dec 31 07:51) at its end: complete, or its 1.0 (or higher) box touched. side = the wave's own side. */
const LAST_WAVES = Object.freeze({ W5: "wave 5", C: "wave C" });
export function lastWaveAtTarget(engine22) {
  const s = engine22?.submicro ?? null, dir = String(s?.direction ?? "").toUpperCase();
  const name = LAST_WAVES[String(s?.wave ?? "").toUpperCase()] ?? null;
  if (!name || !["UP", "DOWN"].includes(dir)) return { atTarget: false, side: null, atTargetMs: null, detail: "not a wave 5 or a wave C" };
  const hit = (Array.isArray(s.levels) ? s.levels : []).filter((l) => l?.touched === true && Number(l.ratio) >= 1);
  const times = hit.map((l) => Date.parse(l.touchedAt ?? "")).filter(fin);
  const atTarget = s.complete === true || hit.length > 0;
  return { atTarget, side: dir === "UP" ? "LONG" : "SHORT", atTargetMs: times.length ? Math.min(...times) : null,
    detail: `${name} ${dir.toLowerCase()} ${s.complete === true ? "is complete" : hit.length ? "reached its target" : "has not reached its target"}` };
}

/** Price going back and forth across the midline (Dec 18 11:27, Dec 21 12:37): the last three 10m closes switched sides each time.
 *  Two closes in a row on one side end it, and so does a strong candle out of it. A close on the midline (0.5) is skipped. */
export function backAndForth(ten, z, cfg = V8_CONFIG) {
  const last = ten.at(-1);
  if (!z || !last || !insideZone(last.close, z)) return false;
  const sides = ten.slice(-12).filter((b) => Math.abs(b.close - z.midline) > 0.5).slice(-3).map((b) => (b.close > z.midline ? 1 : -1));
  if (sides.length < 3 || sides[0] === sides[1] || sides[1] === sides[2]) return false;
  const range = last.high - last.low, dir = Math.sign(last.close - z.midline);
  const strong = range > 0 && (dir * (last.close - last.open)) / range >= cfg.strongBreakMinBody && dir * (last.close - z.midline) >= cfg.strongBreakPctOfZone * z.width;
  return !strong;
}

/** The fast 1-hour move (Dec 21 18:42 to 18:48), from completed 10m candles. `blocks` = the side that would trade against it.
 *  On after cfg.trendRunCloses closes in a row gapping away from the EMA; off on the first 1h close on the other side. */
export function trendLine(ten, cfg = V8_CONFIG) {
  const hours = ten.filter((b) => b.closeTimeMs % HOUR === 0);
  if (hours.length < cfg.trendMinBars1h) return { ok: false, reason: "NOT_ENOUGH_1H_HISTORY", bars1h: hours.length, blocks: null };
  const k = 2 / (cfg.trendEmaLen + 1), gaps = [];
  let ema = null, side = null, run = 0, on = null, avg = 0;
  for (const b of hours) {
    ema = ema === null ? b.close : ema + k * (b.close - ema);
    const s = b.close > ema ? "ABOVE" : b.close < ema ? "BELOW" : "ON";
    run = s === side ? run + 1 : 1; side = s;
    gaps.push(Math.abs(b.close - ema));
    const g = gaps.slice(-Math.min(run, cfg.trendRunCloses));
    avg = g.reduce((a, x) => a + x, 0) / g.length;
    if (on && s !== "ON" && s !== on) on = null;
    if (s !== "ON" && run >= cfg.trendRunCloses && avg >= cfg.trendMinAvgGapPts) on = s;
  }
  const last = hours.at(-1);
  return { ok: true, ema: r2(ema), len: cfg.trendEmaLen, last1hClose: last.close, last1hCloseTime: new Date(last.closeTimeMs).toISOString(), side, runCloses: run, avgGapPts: r2(avg),
    blocks: on === "ABOVE" ? "SHORT" : on === "BELOW" ? "LONG" : null };
}

/** Every stay-out lock at this moment (afterTrade = afterClose.js). */
export function stayOut({ health = [], engine22, trend, negotiating, afterTrade, line }) {
  const end = lastWaveAtTarget(engine22), { state, ...count } = countLock(engine22);
  return [
    lineLock(line),
    count,
    { name: "FRESH_DATA", pass: health.length === 0, detail: health.length ? health.join(", ") : "candles and zone are fresh" },
    { name: "NOT_BACK_AND_FORTH", pass: !negotiating, detail: negotiating ? "price is going back and forth across the midline" : "not going back and forth" },
    { name: MIDLINE_FIRST, pass: afterTrade.open === true, detail: afterTrade.detail },
    ...SIDES.flatMap((side) => [
      { name: "NOT_AT_END_OF_WAVE_5_OR_C", side, pass: !(end.atTarget && end.side === side), detail: end.detail },
      { name: "NOT_AGAINST_FAST_1H_MOVE", side, pass: trend.ok === true && trend.blocks !== side,
        detail: trend.ok ? `last 1h close ${trend.last1hClose}, 1h EMA10 ${trend.ema}, ${trend.runCloses} in a row ${String(trend.side).toLowerCase()}, ${trend.avgGapPts} pts away on average; ${trend.blocks ? `no ${trend.blocks}` : "no fast move"}` : "the 1h line is not ready" },
    ]),
  ];
}
export const MIDLINE_FIRST = "MIDLINE_AFTER_CLOSED_TRADE";
