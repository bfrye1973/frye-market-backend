// Pullback volume for the GO retest limit (owner rule; Backtester #648 "70% lenient", owner Dec 6 / Dec 8).
// Pure; never throws. Completed 5m bars only (close <= now): no lookahead.
//
// Leg = completed 5m bars from the GO start up to the move's extreme in the GO direction (highest high for a
// LONG, lowest low for a SHORT); pullback = the completed bars after the extreme.
// relVol of a bar = its volume / the time-of-day normal for its slot (Engine 4 v8's own table: same New York
// slot, prior sessions only). Copied rule (not imported) from #648 `pullbackVolume`:
//   FADING  pullback avg relVol <= 0.7 x leg avg AND no pullback bar above the leg avg
//   RISING  otherwise (the pullback is not fading)
//   UNKNOWN fewer than 2 bars, no pullback bar yet, or a bar without enough time-of-day history
// The owner blocks only on RISING; UNKNOWN is allowed (#648: pullbacks often arrive before a 5m bar closes).
import { todBaseline } from "../engine4/v8/volumeRead.js";
import { GO_LIMIT_CONFIG } from "./goLimitConfig.js";

const num = (x) => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const r2 = (x) => (x === null ? null : Math.round(x * 100) / 100);
const BAR_SEC = 300;

/** 5m bar -> { startSec, high, low, volume } (time in seconds or ms, `time` / `t` / `tSec` / `startMs`). */
export function normalizeBar5m(b) {
  let t = num(b?.time ?? b?.t ?? b?.tSec);
  if (t === null && num(b?.startMs) !== null) t = num(b.startMs) / 1000;
  if (t === null) return null;
  const startSec = t > 1e12 ? Math.floor(t / 1000) : Math.floor(t);
  const high = num(b?.high ?? b?.h), low = num(b?.low ?? b?.l), volume = num(b?.volume ?? b?.v);
  if (high === null || low === null || volume === null) return null;
  return { startSec, high, low, volume };
}

/**
 * @param side "LONG" | "SHORT"
 * @param legStartMs GO start time (ms); the leg starts with the 5m bar that contains it
 * @param nowMs evaluation time; only bars closed by now are read
 * @param relVolOf optional (bar) -> { rv, sessions } override (tests); default = Engine 4 v8 time-of-day table
 */
export function pullbackVolume({ bars5m = [], side, legStartMs, nowMs, todTable = null, relVolOf = null, config = GO_LIMIT_CONFIG } = {}) {
  try {
    if ((side !== "LONG" && side !== "SHORT") || num(legStartMs) === null || num(nowMs) === null) return { state: "UNKNOWN", reason: "NO_INPUT" };
    const legStartSec = Math.floor(legStartMs / 1000 / BAR_SEC) * BAR_SEC;
    const nowSec = nowMs / 1000;
    const seen = new Set();
    const done = (Array.isArray(bars5m) ? bars5m : []).map(normalizeBar5m)
      .filter((b) => b && b.startSec >= legStartSec && b.startSec + BAR_SEC <= nowSec && !seen.has(b.startSec) && seen.add(b.startSec))
      .sort((a, b) => a.startSec - b.startSec);
    if (done.length < 2) return { state: "UNKNOWN", reason: "FEW_BARS", bars: done.length };
    let ext = 0;
    for (let i = 1; i < done.length; i += 1) {
      if (side === "LONG" ? done[i].high >= done[ext].high : done[i].low <= done[ext].low) ext = i;
    }
    const leg = done.slice(0, ext + 1);
    const pb = done.slice(ext + 1);
    if (!pb.length) return { state: "UNKNOWN", reason: "NO_PULLBACK_BARS", bars: done.length };
    const rvOf = relVolOf || ((b) => {
      const base = todBaseline(todTable, b.startSec * 1000);
      return { rv: base?.value > 0 ? b.volume / base.value : null, sessions: base?.sessions ?? 0 };
    });
    const legR = leg.map(rvOf), pbR = pb.map(rvOf);
    if ([...legR, ...pbR].some((x) => num(x?.rv) === null || (x.sessions ?? 0) < config.pullbackMinSessions)) {
      return { state: "UNKNOWN", reason: "BASELINE_SHORT", bars: done.length };
    }
    const legAvg = legR.reduce((a, x) => a + x.rv, 0) / legR.length;
    const pbAvg = pbR.reduce((a, x) => a + x.rv, 0) / pbR.length;
    const pbMax = Math.max(...pbR.map((x) => x.rv));
    const fading = pbAvg <= config.pullbackFadeFrac * legAvg && pbMax <= legAvg;
    return { state: fading ? "FADING" : "RISING", legBars: leg.length, pullbackBars: pb.length, legAvg: r2(legAvg), pbAvg: r2(pbAvg), pbMax: r2(pbMax), ratio: r2(pbAvg / legAvg) };
  } catch (e) {
    return { state: "UNKNOWN", reason: "ERROR", error: String(e?.message ?? e).slice(0, 120) };
  }
}
