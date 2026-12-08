// Engine 22: Minute (ii) C wave-end CANDIDATE on the Submicro card (owner "build the wave end alert", 2026-12-07 13:03 AZ).
// From MINUTE_W2_C_WAVE_END_FROM_UTC (20:03Z); earlier views unchanged.
//   Running C low: the owner C-low point (minute.w2.b.high legLowSoFar, its bar) is the seed; every CLOSED 10m bar that
//   starts after the owner bar and prints a lower low steps the running low down (point in time: a step exists only from its
//   bar close; never backdated). Steps persist in the touch store so the low survives the live bar window.
//   Touches: a C-ladder or Minute (ii) retrace level at or above a running-low step is TOUCHED by the first step that reached
//   it, touchedAt = that bar's CLOSE (owner rule 12/07; touchBarStartUtc keeps the bar start).
//   waveEnd: CANDIDATE when the running low is within 3.00 pts of a C-ladder or Minute (ii) retrace level (owner 3.00-pt rule)
//   and C >= 1.0 x A. publishFromUtc / publishedAtUtc = close of the bar that made it true (never before the state start).
//   A new lower closed low inside a level band updates price / publish time; reaching another rung updates the level; a low
//   between levels (more than 3.00 pts from every level) = DEVELOPING (lastCandidate kept). KILLED on a 10m close below the
//   kill line (stored; never reverts). Never CONFIRMED automatically: the owner confirms.
//   Zone: Engine 26 / owner zones are not reachable where the card is built (Engine 22 runs before Engine 26 in the
//   snapshot), so zoneConfluence is null unless a caller passes zones (shape {zoneId, low, high, midline, distanceToMid}).
// Pure: no I/O, never throws (callers wrap it). Research only: noExecution, noPermissionCreated; never buy / sell wording.
export const MINUTE_W2_C_WAVE_END_FROM_UTC = "2026-12-07T20:03:00Z";
export const MINUTE_W2_C_SCOPE = "MINUTE_W2_C";
export const WAVE_END_LEVEL_POINTS = 3;
export const WAVE_END_C_MIN_RATIO_OF_A = 1;
export const WAVE_END_EXPECTED_NEXT = "Minute (iii) UP after (ii) completes — owner confirms";
const BAR = 600000;
const fin = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");
const f2 = x => Number(x).toFixed(2);
const tick = v => Math.round(v / 0.25) * 0.25;
const rl = r => (Number.isInteger(r) ? r.toFixed(1) : String(r));
const barMs = b => {
  const raw = b?.time ?? b?.timestamp ?? b?.t;
  const p = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  return Number.isFinite(p) ? (p < 1e11 ? p * 1000 : p) : NaN;
};

// Seed and lines from the card; null when the card is not the Minute (ii) C card.
export function minuteW2CContextV1(submicro) {
  const s = submicro;
  if (!s || s.waveEnd?.scope !== MINUTE_W2_C_SCOPE) return null;
  const seed = fin(s.parentLegs?.cLowSoFar?.price), seedClose = Date.parse(s.parentLegs?.cLowSoFar?.barCloseUtc ?? "");
  const b = fin(s.parentLegs?.bHigh?.price), aLen = fin(s.abc?.a?.length), kill = fin(s.kill?.price), confirm = fin(s.confirm?.price);
  if (seed === null || !Number.isFinite(seedClose) || b === null || aLen === null || kill === null || confirm === null) return null;
  return {seed, seedStartMs: seedClose - BAR, seedCloseMs: seedClose, b, aLen, kill, confirm,
    seedDateAz: s.parentLegs.cLowSoFar.dateAz ?? null, seedTimeAz: s.parentLegs.cLowSoFar.timeAz ?? null};
}
export const minuteW2CStoreIdV1 = ctx => JSON.stringify(["e22", "submicroMinuteW2CWaveEnd", {seed: ctx.seed, seedCloseUtc: iso(ctx.seedCloseMs), b: ctx.b, kill: ctx.kill}]);

const okStep = (e, ctx) => e && typeof e === "object" && fin(e.price) !== null && e.price < ctx.seed && Number.isFinite(Date.parse(e.barStartUtc)) &&
  Date.parse(e.barStartUtc) >= ctx.seedCloseMs && Date.parse(e.closeUtc) === Date.parse(e.barStartUtc) + BAR;
const okKill = (e, ctx) => e && typeof e === "object" && fin(e.close) !== null && e.close < ctx.kill && Number.isFinite(Date.parse(e.barStartUtc)) &&
  Date.parse(e.barStartUtc) >= ctx.seedCloseMs && Date.parse(e.closeUtc) === Date.parse(e.barStartUtc) + BAR;

export const KILL_STORE_FINAL_SEC = 60;
// Running low steps (closed bars after the owner bar) merged with the stored ones; strictly decreasing from the seed.
export function runningLowStepsV1({ctx, bars10m = [], now, stored = null}) {
  const bars = (Array.isArray(bars10m) ? bars10m : []).map(x => ({t: barMs(x), l: fin(Number(x?.low ?? x?.l)), c: fin(Number(x?.close ?? x?.c))}))
    .filter(x => Number.isFinite(x.t) && x.l !== null && x.t >= ctx.seedCloseMs && x.t + BAR <= now).sort((x, y) => x.t - y.t);
  const fresh = [];
  let run = ctx.seed;
  for (const x of bars) if (x.l < run) { run = x.l; fresh.push({price: x.l, barStartUtc: iso(x.t), closeUtc: iso(x.t + BAR), source: "ES_10M_COMPLETED_OHLC"}); }
  const old = (Array.isArray(stored?.steps) ? stored.steps : []).filter(e => okStep(e, ctx));
  const all = [...old, ...fresh].sort((x, y) => Date.parse(x.barStartUtc) - Date.parse(y.barStartUtc) || x.price - y.price);
  const steps = [];
  let lo = ctx.seed;
  for (const e of all) if (e.price < lo && !steps.some(s => s.barStartUtc === e.barStartUtc)) { lo = e.price; steps.push({price: e.price, barStartUtc: e.barStartUtc, closeUtc: e.closeUtc, source: "ES_10M_COMPLETED_OHLC"}); }
  const killBar = bars.find(x => x.c !== null && x.c < ctx.kill);
  const freshKill = killBar ? {close: killBar.c, barStartUtc: iso(killBar.t), closeUtc: iso(killBar.t + BAR)} : null;
  const oldKill = okKill(stored?.killed, ctx) ? stored.killed : null;
  const kill = !oldKill ? freshKill : !freshKill ? oldKill : Date.parse(oldKill.barStartUtc) <= Date.parse(freshKill.barStartUtc) ? oldKill : freshKill;
  // Sentinel #672: the kill is shown from its bar close but stored (permanent) only KILL_STORE_FINAL_SEC after that close, because a
  // bar can still be revised just after it closes (same rule as the count gate's kill finalisation).
  const killFinal = kill && now - Date.parse(kill.closeUtc) >= KILL_STORE_FINAL_SEC * 1000 ? kill : null;
  return {steps, kill, store: {steps, ...(killFinal ? {killed: killFinal} : {})}};
}

const levelPool = (submicro, minute) => [
  ...(Array.isArray(submicro?.levels) ? submicro.levels : []).filter(l => fin(l?.price) !== null && fin(l?.ratio) !== null)
    .map(l => ({list: "C_LADDER", key: l.key ?? null, ratio: l.ratio, price: l.price, label: `C ${rl(l.ratio)}`})),
  ...(Array.isArray(minute?.levels) ? minute.levels : []).filter(l => fin(l?.price) !== null && fin(l?.ratio) !== null && l.status !== "BELOW_FLOOR")
    .map(l => ({list: "MINUTE_W2_RETRACE", key: l.key ?? null, ratio: l.ratio, price: l.price, label: `(ii) ${rl(l.ratio)}`})),
];
// Nearest level within 3.00 pts (ties: the C ladder first, then the higher level).
export function nearestWaveEndLevelV1(price, pool) {
  const within = pool.map(l => ({...l, distance: tick(Math.abs(price - l.price))})).filter(l => l.distance <= WAVE_END_LEVEL_POINTS)
    .sort((x, y) => x.distance - y.distance || (x.list === y.list ? y.price - x.price : x.list === "C_LADDER" ? -1 : 1));
  return {nearest: within[0] ?? null, within};
}
export function zoneConfluenceV1(price, zones) {
  const z = (Array.isArray(zones) ? zones : []).filter(x => fin(x?.low) !== null && fin(x?.high) !== null && x.low <= price && price <= x.high)
    .map(x => { const mid = fin(x.midline) ?? tick((x.low + x.high) / 2); return {zoneId: x.zoneId ?? x.id ?? null, low: x.low, high: x.high, midline: mid, distanceToMid: tick(Math.abs(price - mid))}; })
    .sort((x, y) => x.distanceToMid - y.distanceToMid);
  return z[0] ?? null;
}

// Returns {waveEnd, cLow, levelTouch(level, listName), store} or null (not the Minute (ii) C card / before the state start).
export function evaluateMinuteW2CWaveEndV1({submicro = null, minute = null, bars10m = [], now = null, stored = null, zones = null} = {}) {
  const ctx = minuteW2CContextV1(submicro);
  const from = Date.parse(MINUTE_W2_C_WAVE_END_FROM_UTC);
  if (!ctx || !Number.isFinite(now) || now < from) return null;
  const {steps, kill, store} = runningLowStepsV1({ctx, bars10m, now, stored});
  const visible = steps.filter(s => Date.parse(s.closeUtc) <= now);
  const seedPoint = {price: ctx.seed, barStartUtc: iso(ctx.seedStartMs), closeUtc: iso(ctx.seedCloseMs), source: "OWNER_C_LOW_SO_FAR"};
  const points = [seedPoint, ...visible];
  const low = points[points.length - 1];
  const killed = kill && Date.parse(kill.closeUtc) <= now ? kill : null;
  const pool = levelPool(submicro, minute);
  const cLen = tick(ctx.b - low.price), cVsA = {cLength: cLen, aLength: ctx.aLen, ratio: Math.round((cLen / ctx.aLen) * 1000) / 1000,
    minRatio: WAVE_END_C_MIN_RATIO_OF_A, reached: cLen >= ctx.aLen * WAVE_END_C_MIN_RATIO_OF_A};
  const pub = p => iso(Math.max(Date.parse(p.closeUtc), from));
  // Candidate per point (seed + steps), in time order: the history of rungs reached.
  const history = [];
  for (const p of points) {
    const {nearest} = nearestWaveEndLevelV1(p.price, pool);
    if (nearest && tick(ctx.b - p.price) >= ctx.aLen * WAVE_END_C_MIN_RATIO_OF_A) history.push({price: p.price, level: nearest.label, levelKey: `${nearest.list}:${nearest.key}`,
      levelPrice: nearest.price, closeUtc: p.closeUtc, publishedAtUtc: pub(p)});
  }
  const rungs = history.filter((h, i, a) => a.findIndex(x => x.levelKey === h.levelKey) === i).map(h => ({level: h.level, levelKey: h.levelKey, levelPrice: h.levelPrice, firstPrice: h.price, firstAtUtc: h.publishedAtUtc}));
  const {nearest, within} = nearestWaveEndLevelV1(low.price, pool);
  const zc = zoneConfluenceV1(low.price, zones);
  const zoneTxt = zc ? `in zone ${f2(zc.low)}-${f2(zc.high)}` : "zone not checked";
  const lines = `confirm 5 waves up + 10m close above ${f2(ctx.confirm)}; kill 10m close below ${f2(ctx.kill)}`;
  const touchBar = low.source === "OWNER_C_LOW_SO_FAR" ? {startUtc: low.barStartUtc, closeUtc: low.closeUtc, low: low.price, source: "OWNER_C_LOW_SO_FAR"}
    : {startUtc: low.barStartUtc, closeUtc: low.closeUtc, low: low.price, source: low.source};
  const cLow = {price: low.price, barStartUtc: low.barStartUtc, touchedAt: low.closeUtc, source: low.source, steps: visible.length,
    ownerPoint: {price: ctx.seed, dateAz: ctx.seedDateAz, timeAz: ctx.seedTimeAz, closeUtc: iso(ctx.seedCloseMs)},
    rule: "min of the owner C-low point and closed 10m lows after it (point in time)"};
  // C-leg identity (B + owner C-low point): a re-anchored leg is a new leg (alert dedupe, Sentinel #662).
  const legId = `B${f2(ctx.b)}-C${f2(ctx.seed)}-${iso(ctx.seedCloseMs).replace(/[-:]/g, "").replace(/00Z$/, "Z")}`;
  const base = {wave: "C", scope: MINUTE_W2_C_SCOPE, legId, stateFromUtc: MINUTE_W2_C_WAVE_END_FROM_UTC, kill: ctx.kill, confirm: ctx.confirm,
    expectedNext: WAVE_END_EXPECTED_NEXT, cLow, cVsA, zoneConfluence: zc,
    zoneConfluenceStatus: zc ? "IN_ZONE" : Array.isArray(zones) ? "NOT_IN_ZONE" : "ZONES_NOT_REACHABLE_IN_BUILDER",
    timeConvention: "touchedAt / observedAtUtc = close of the 10m bar that made the low; touchBar.startUtc = its start",
    levelRule: `running C low within ${f2(WAVE_END_LEVEL_POINTS)} pts of a C-ladder or Minute (ii) retrace level, and C >= 1.0 x A`,
    innerPatternGate: {checked: false, note: "fib-touch candidate only: not a Minute (ii) complete call; the owner confirms"},
    autoConfirm: false, ownerConfirms: true, noExecution: true, noPermissionCreated: true};
  let waveEnd;
  if (killed) {
    waveEnd = {...base, status: "KILLED", price: low.price, level: null, levelDetail: null, touchedAt: low.closeUtc, observedAtUtc: low.closeUtc, touchBar,
      statusBar: {startUtc: killed.barStartUtc, close: killed.close}, statusChangedAtUtc: killed.closeUtc,
      publishFromUtc: iso(Math.max(Date.parse(killed.closeUtc), from)), publishedAtUtc: iso(Math.max(Date.parse(killed.closeUtc), from)),
      lastCandidate: history[history.length - 1] ?? null, rungs,
      label: `Minute (ii) C KILLED: 10m close ${f2(killed.close)} below ${f2(ctx.kill)} — count dead, owner to recount`};
  } else if (nearest && cVsA.reached) {
    const p = pub(low);
    waveEnd = {...base, status: "CANDIDATE", price: low.price, level: nearest.label,
      levelDetail: {list: nearest.list, key: nearest.key, ratio: nearest.ratio, price: nearest.price, distance: nearest.distance}, levelsWithin: within,
      touchedAt: low.closeUtc, observedAtUtc: low.closeUtc, touchBar, publishFromUtc: p, publishedAtUtc: p, statusChangedAtUtc: p, rungs,
      label: `Minute (ii) C end CANDIDATE ${f2(low.price)} at ${nearest.label} (${f2(nearest.price)}), ${zoneTxt} — owner confirms; ${lines}`};
  } else {
    const last = history[history.length - 1] ?? null;
    const p = last ? pub(low) : iso(Math.max(Date.parse(submicro.waveEnd?.publishFromUtc ?? "") || 0, from));
    waveEnd = {...base, status: "DEVELOPING", price: null, level: null, levelDetail: null, touchedAt: null, observedAtUtc: null, touchBar: null,
      publishFromUtc: p, publishedAtUtc: p, statusChangedAtUtc: last ? p : null, lastCandidate: last, rungs,
      label: `Minute (ii) C: DEVELOPING, low so far ${f2(low.price)} — no C end candidate (no C-ladder / (ii) retrace level within ${f2(WAVE_END_LEVEL_POINTS)} pts${cVsA.reached ? "" : ", C < 1.0 x A"}); owner confirms any end`};
  }
  // First point that reached a level at or below its price (seed = owner touch, left as built).
  const levelTouch = price => {
    const hit = points.find(x => x.price <= price);
    if (!hit || hit.source === "OWNER_C_LOW_SO_FAR") return null;
    return {touchedAt: hit.closeUtc, touchedAtUtc: hit.closeUtc, touchObservedAtUtc: hit.closeUtc, touchBarStartUtc: hit.barStartUtc, low: hit.price};
  };
  return {waveEnd, cLow, levelTouch, store};
}
