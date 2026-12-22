// Engine 3 v8 AI caller, NEXT teaching (docs/engine3/v8ai/next/TEACHING.md) — the facts the AI gets as plain statements. Pure.
// The AI never works out a level or a wave state: Engine 22 computes the levels, decide.js computes the rules, this file only
// words what the v8 record already says. One principle for every card: the state comes from what price has reached, never from
// whether a level is still ahead (owner Dec 21: "submicro 5 is almost done").
import { wave5AtTarget } from "../../decide.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const p2 = (x) => (fin(x) ? x.toFixed(2) : "n/a");
const az = (t) => { const ms = typeof t === "number" ? t : Date.parse(t ?? ""); return fin(ms) ? `${new Date(ms - 7 * 3600e3).toISOString().slice(5, 16).replace("T", " ")} AZ` : null; };
const PUSH = new Set(["W1", "W3", "W5"]), PULLBACK = new Set(["W2", "W4", "A", "B", "C"]);
export const NEAR_ZONE_PTS = 3; // Engine 22 rulebook P11 / Lesson 17

/** What a level was measured from, from Engine 22's own key ("w5.w1x1272", "w5.w0w3x0618"); null when the key does not say. */
export function measuredFrom(key) {
  const m = /\.(w0w3|w1|w3|a)x(\d{4})$/i.exec(String(key ?? ""));
  if (!m) return null;
  const what = { w1: "wave 1 length", w3: "wave 3 length", w0w3: "start of wave 1 to end of wave 3", a: "A length" }[m[1].toLowerCase()];
  return `${what} x ${Number(m[2]) / 1000}`;
}

/** RUNNING | NEAR_ITS_END (wave 5 only, owner Dec 21) | PULLBACK | COMPLETE | UNKNOWN */
export function waveState(engine22) {
  const sm = engine22?.submicro ?? null, wave = String(sm?.wave ?? "").toUpperCase();
  if (!sm || !wave) return "UNKNOWN";
  if (wave === "W5" && wave5AtTarget(engine22).atTarget) return "NEAR_ITS_END";
  if (sm.complete === true) return "COMPLETE";
  return PUSH.has(wave) ? "RUNNING" : PULLBACK.has(wave) ? "PULLBACK" : "UNKNOWN";
}

const lock = (record, name, side) => (record?.cage?.locks ?? []).find((l) => l.name === name && (l.side ?? null) === (side ?? null)) ?? null;

export function engine22Lines(record) {
  const e22 = record?.facts?.engine22 ?? null, sm = e22?.submicro ?? null, z = record?.zone ?? null;
  if (e22?.countKilled === true) return ["COUNT IS DEAD: the kill line was broken. No new trade on either side."];
  if (!sm || e22?.countKilled !== false) return ["ENGINE 22 WAS NOT READ. No new trade on either side."];
  const state = waveState(e22), out = [];
  out.push(`Wave: ${sm.wave} ${sm.direction ?? ""}. Count alive; kill line ${p2(sm.invalidation?.price)}.`);
  const spot = (price) => { if (!z || !fin(price)) return "";
    const near = [["zone top", z.high], ["midline", z.midline], ["zone bottom", z.low]].find(([, x]) => Math.abs(price - x) <= NEAR_ZONE_PTS);
    return near ? `, at the ${near[0]}` : ""; };
  const line = (l) => `${p2(l.price)} (${measuredFrom(l.key) ?? `ratio ${l.ratio}`}${l.touched && az(l.touchedAt) ? `, hit ${az(l.touchedAt)}` : ""}${spot(l.price)})`;
  const levels = Array.isArray(sm.levels) ? sm.levels : [], hit = levels.filter((l) => l.touched), left = levels.filter((l) => !l.touched);
  out.push(`Levels hit: ${hit.map(line).join("; ") || "none"}.`);
  out.push(`Levels not hit: ${left.map(line).join("; ") || "none"}.`);
  out.push(`WAVE STATE: ${{
    NEAR_ITS_END: `NEAR ITS END. ${hit.some((l) => Number(l.ratio) >= 1) ? "Wave 5 has reached its main target." : "Engine 22 marks wave 5 complete."}${left.length ? " The level left is how far it could stretch, not proof that the wave is young." : ""}`,
    RUNNING: "RUNNING.", PULLBACK: "A PULLBACK. The levels show how deep it can go.", COMPLETE: "marked complete.", UNKNOWN: "unknown.",
  }[state]}`);
  const w5 = wave5AtTarget(e22);
  if (w5.atTarget) {
    const other = w5.side === "LONG" ? "SHORT" : "LONG", open = lock(record, "WAVE5_NEEDS_1H_TURN", other)?.pass === true;
    const fast = record?.facts?.trend?.ok === true && record.facts.trend.blocks === other;
    const since = fin(w5.atTargetMs) ? "since the target was hit" : "last";
    out.push(`So: no new ${w5.side}. ${other} is ${open && fast ? `NOT open: a 1h candle has closed across the 1h EMA10 ${since}, but a fast move is on against it.` : open ? `OPEN: a 1h candle has closed across the 1h EMA10 ${since}. It still needs the candles to confirm.` : "NOT open yet: it needs one 1h close across the 1h EMA10 first."}`);
  }
  return out;
}

export function trendLines(record) {
  const t = record?.facts?.trend ?? null;
  if (!t?.ok) return ["1h EMA10: not ready."];
  return [`1h EMA10 ${p2(t.ema)}; last 1h close ${p2(t.last1hClose)}, ${t.runCloses} closes in a row ${t.side}, ${p2(t.avgGapPts)} pts away on average.`,
    t.blocks ? `FAST MOVE ON: no new ${t.blocks}.` : "FAST MOVE: off."];
}

export function confirmationLines(record) {
  const c = record?.facts?.zoneRead?.lastChecks ?? null, f = record?.facts ?? {};
  const out = [`10m EMA10 ${p2(f.ema10m)}; last 10m close ${p2(f.price)}.`];
  if (!c?.side) return [...out, "CONFIRMATION: none."];
  const ok = (n) => c.checks?.find((x) => x.name === n)?.pass === true;
  const next5 = c.checks?.find((x) => x.name === "FOLLOW_THROUGH_5M") ?? null;
  if (!next5) return [...out, `CONFIRMATION for ${c.side}: NO (the previous 10m candle is missing, so this one cannot confirm).`];
  const five = /has not closed yet/.test(next5.detail ?? "") ? "the next 5m candle has not closed yet" : next5.pass ? "the next 5m candle closed further the same way" : "no follow-through from the next 5m candle";
  const all = (c.checks ?? []).length > 0 && c.checks.every((x) => x.pass);
  out.push(`CONFIRMATION for ${c.side}: ${all ? "YES" : "NO"} (closed past the previous candle: ${ok("TURN_CANDLE") ? "yes" : "no"}; full body: ${ok("FULL_BODY") ? "yes" : "no"}; ${five}).`);
  return out;
}

export function roomLines(record) {
  const out = [], ex = record?.cage?.aiExceptionCalls ?? [];
  if (ex.length) out.push(`Price is holding just outside the zone with a running move: the named exception ${ex.join(", ")} is offered.`);
  for (const side of ["LONG", "SHORT"]) { const l = lock(record, "LOCATION", side); if (l && !ex.some((e) => e.startsWith(side))) out.push(`${side}: ${l.pass ? "inside the zone with room to the far edge" : "NO ROOM (outside the zone or too close to the far edge)"}`); }
  return out;
}
