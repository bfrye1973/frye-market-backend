// Engine 22 chart nodes + Node Reader (owner 12/22/2026 08:18-08:24 AZ; rule sheet docs/engine22/CHART_NODES_RULE_SHEET.md).
// ONE source: the CURRENT strategy card of each degree (currentWavelength.ownerNov29LowerDegree.<degree>, the object the
// Strategies tab shows). Nodes = the card's wave points; fib lines = the card's levels, unchanged. The Node Reader checks each
// node against the closed 10m bar at its time (wick high for tops, low for bottoms) and FLAGS only: it never moves a node and
// never changes a card. No November research models, no historicalAnchors, no alternates. Display / research only.
import {createHash} from "node:crypto";
import {arizonaMarketTimeUtc} from "../wave/buildEngine22WorkingWaveNodesV1.js";

export const CURRENT_CARD_CHART_SCHEMA = "engine22.currentCardChart.v1";
export const CARD_DEGREES = Object.freeze(["minor", "minute", "micro", "submicro", "subminute"]);
export const ON_CANDLE_TOLERANCE = 0.25; // one ES tick
export const TIME_SEARCH_BARS = 6;       // +-1 hour of 10m bars
const BAR_MS = 600000;
const ROLL_GAP = 63.75;
const sha = x => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const tick = x => typeof x === "number" && Number.isFinite(x) && x > 0 && Math.abs(x * 4 - Math.round(x * 4)) < 1e-8;
const r2 = x => Math.round(x * 100) / 100;
const f2 = x => Number(x).toFixed(2);
const NAMES = {minor: "Minor", minute: "Minute", micro: "Micro", submicro: "Submicro", subminute: "Subminute"};

function barStartMs(b) {
  const v = b?.time ?? b?.t ?? b?.startUtc ?? b?.barStartUtc;
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e11 ? v * 1000 : v;
  if (typeof v === "string") { const n = Date.parse(v); return Number.isFinite(n) ? n : NaN; }
  return NaN;
}
const num = v => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
const hi = b => num(b?.high ?? b?.h);
const lo = b => num(b?.low ?? b?.l);

/** Closed 10m bars sorted by start, keyed by start ms. */
export function closedBarIndexV1(bars, nowMs) {
  const map = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    const t = barStartMs(b);
    if (!Number.isFinite(t) || !Number.isFinite(hi(b)) || !Number.isFinite(lo(b))) continue;
    if (Number.isFinite(nowMs) && t + BAR_MS > nowMs) continue; // no lookahead: open bar is not used
    map.set(t, b);
  }
  const starts = [...map.keys()].sort((a, b) => a - b);
  return {map, starts, first: starts[0] ?? null, last: starts[starts.length - 1] ?? null};
}

/** Is this card the current one for the degree at nowMs? */
export function currentCardStateV1(card, degree, nowMs) {
  if (!card || typeof card !== "object") return {current: false, reason: "NO_CARD"};
  if (card.degree !== degree) return {current: false, reason: "DEGREE_MISMATCH"};
  if (typeof card.status !== "string" || !card.status || card.status === "NO_OWNER_COUNT") return {current: false, reason: "BLANK_CARD"};
  if (card.live === false) return {current: false, reason: "CARD_NOT_LIVE"};
  if (card.ownerCountStatus != null && card.ownerCountStatus !== "CURRENT") return {current: false, reason: "CARD_" + String(card.ownerCountStatus)};
  const from = Date.parse(card.publishFromUtc ?? "");
  if (!Number.isFinite(from)) return {current: false, reason: "NO_PUBLISH_TIME"};
  if (Number.isFinite(nowMs) && from > nowMs) return {current: false, reason: "NOT_PUBLISHED_YET"};
  return {current: true, reason: null};
}

const rollOf = card => (card?.contractRoll?.status === "TRANSLATED" && Number.isFinite(Number(card.contractRoll.coefficient))
  ? {k: Number(card.contractRoll.coefficient), to: card.contractRoll.toContract ?? null, from: card.contractRoll.anchorContract ?? card.contractRoll.fromContract ?? null}
  : null);
function shown(p, roll, card) {
  if (tick(p?.displayPrice)) return {price: p.displayPrice, sourcePrice: tick(p.price) ? p.price : null, priceContract: p.displayContract ?? roll?.to ?? null};
  if (!tick(p?.price)) return null;
  return {price: p.price, sourcePrice: p.price, priceContract: roll ? roll.from : (card?.contractRoll?.barContract ?? null)};
}
function azRaw(p) {
  if (!p || typeof p.dateAz !== "string" || typeof p.timeAz !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(p.timeAz.trim());
  return m ? p.dateAz + " " + m[1].padStart(2, "0") + ":" + m[2] + " AZ" : null;
}

/** The card's wave points (owner prices and times), in order; duplicates (same price + time) kept once. */
export function cardWavePointsV1(card) {
  const roll = rollOf(card), out = [], seen = new Set();
  const waves = Array.isArray(card?.waves) ? card.waves : [];
  const push = (p, label, kind, extra = {}) => {
    const raw = azRaw(p), s = shown(p, roll, card);
    if (!raw || !s) return;
    const marketAtUtc = arizonaMarketTimeUtc(raw);
    if (!marketAtUtc) return;
    const key = s.price + "|" + marketAtUtc;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({label, kind, ...s, ownerArizonaTime: raw, dateAz: p.dateAz, timeAz: p.timeAz, marketAtUtc, ...extra});
  };
  const legOf = w => /^[A-E]$/.test(String(w?.wave ?? ""));
  const norm = v => String(v ?? "").replace(/^W(?=\d)/i, ""); // "W1" (activeWave) = 1 (wave)
  const isActive = w => norm(w?.wave) === norm(card?.activeWave);
  waves.forEach((w, i) => {
    const mark = String(w?.mark ?? w?.wave ?? "");
    const fp = num(w?.from?.price), tp = num(w?.to?.price);
    const developingDown = w?.to == null && isActive(w) && card?.direction === "DOWN";
    const developingUp = w?.to == null && isActive(w) && card?.direction === "UP";
    if (i === 0 || legOf(w) && !waves[i - 1]?.to) {
      const kind = Number.isFinite(fp) && Number.isFinite(tp) ? (tp > fp ? "BOTTOM" : "TOP") : developingDown ? "TOP" : developingUp ? "BOTTOM" : null;
      if (kind) push(w.from, mark + " start", kind, {wave: String(w.wave), point: "START"});
    }
    if (w?.to && Number.isFinite(fp) && Number.isFinite(tp)) push(w.to, mark + " end", tp > fp ? "TOP" : "BOTTOM", {wave: String(w.wave), point: "END"});
  });
  const active = String(card?.activeWave ?? "");
  const mk = String(waves.find(isActive)?.mark ?? active);
  if (card?.direction === "DOWN" && card?.lowSoFar) push(card.lowSoFar, mk + " low so far", "BOTTOM", {wave: active, point: "RUNNING", running: true});
  if (card?.direction === "UP" && card?.highSoFar) push(card.highSoFar, mk + " high so far", "TOP", {wave: active, point: "RUNNING", running: true});
  return out;
}

const azClock = ms => new Date(ms - 7 * 3600000).toISOString().slice(11, 16);

/** Node Reader: one node against the closed 10m bars (flag only). */
export function readNodeOnCandleV1(node, index, {guardOk = true} = {}) {
  const base = {barSource: "ES_10M_COMPLETED_OHLC", tolerance: ON_CANDLE_TOLERANCE};
  if (!guardOk) return {...base, status: "NO_BAR", reason: "CONTRACT_GUARD_NOT_OK", text: "not checked (contract guard)"};
  const t = Date.parse(node.marketAtUtc);
  const onGrid = t % BAR_MS === 0;
  const start = t - (((t % BAR_MS) + BAR_MS) % BAR_MS);
  const bar = index.map.get(start);
  if (!bar) {
    const why = index.first == null ? "NO_CLOSED_10M_BARS" : start < index.first ? "OLDER_THAN_LOADED_WINDOW" : start > index.last ? "BAR_NOT_CLOSED" : "BAR_MISSING";
    return {...base, status: "NO_BAR", reason: why, barStartUtc: new Date(start).toISOString(), text: "not checked (no closed 10m bar)"};
  }
  const wick = node.kind === "TOP" ? hi(bar) : lo(bar);
  const gap = r2(node.price - wick);
  const out = {...base, barStartUtc: new Date(start).toISOString(), wickSide: node.kind === "TOP" ? "HIGH" : "LOW", barWick: wick, gapPts: gap};
  if (Math.abs(gap) <= ON_CANDLE_TOLERANCE) return {...out, status: "ON_CANDLE", reason: null, text: "on candle"};
  const off = (reason, text, extra = {}) => ({...out, status: "OFF_CANDLE", reason, ...extra,
    text: `off by ${gap > 0 ? "+" : ""}${f2(gap)} (${text})`});
  if (!onGrid) return off("TIMEFRAME", `timeframe: ${node.timeAz} AZ is not a 10m bar start`);
  if (Math.abs(Math.abs(gap) - ROLL_GAP) <= ON_CANDLE_TOLERANCE) return off("CONTRACT", "contract: the gap is 63.75 = the other contract");
  let best = null;
  for (let i = 1; i <= TIME_SEARCH_BARS && !best; i++) for (const s of [start - i * BAR_MS, start + i * BAR_MS]) {
    const b = index.map.get(s);
    const w = b ? (node.kind === "TOP" ? hi(b) : lo(b)) : NaN;
    if (Number.isFinite(w) && Math.abs(node.price - w) <= ON_CANDLE_TOLERANCE && !best) best = {s, min: (s - start) / 60000};
  }
  if (best) return off("TIME", `time: that wick is on the ${azClock(best.s)} AZ bar (${best.min > 0 ? "+" : ""}${best.min} min)`,
    {matchBarStartUtc: new Date(best.s).toISOString(), timeOffsetMin: best.min});
  if (node.price <= hi(bar) && node.price >= lo(bar)) return off("INSIDE_CANDLE", `inside the candle, not at the ${node.kind === "TOP" ? "high" : "low"}`);
  return off("UNKNOWN", "reason unknown");
}

export function nodeReaderLineV1(degree, nodes) {
  const name = NAMES[degree] ?? degree;
  const checked = nodes.filter(n => n.reader.status !== "NO_BAR");
  const on = checked.filter(n => n.reader.status === "ON_CANDLE");
  const offs = checked.filter(n => n.reader.status === "OFF_CANDLE");
  const noBar = nodes.length - checked.length;
  const tail = noBar ? ` · ${noBar} not checked (no closed 10m bar)` : "";
  if (!nodes.length) return `${name}: no nodes on the current card`;
  if (!checked.length) return `${name}: ${noBar}/${nodes.length} not checked (no closed 10m bar)`;
  if (!offs.length) return `${name} ${on.length}/${checked.length} on candle ✓${tail}`;
  return `${name} ${on.length}/${checked.length} on candle — ` + offs.map(n => `${n.label} ${f2(n.price)} ${n.reader.text}`).join("; ") + tail;
}

// The card's own label; ES prices inside it shown in the bar contract; a trailing copy of the line's own price dropped
// (the chart prints the price next to the label).
function levelLabel(l, k, price) {
  let s = String(l?.displayLabel ?? l?.label ?? (Number.isFinite(l?.ratio) ? Number(l.ratio).toFixed(3) : l?.key ?? ""));
  if (Number.isFinite(k)) s = s.replace(/\b([67]\d{3}\.\d{2})\b/g, m => f2(Math.round((Number(m) + k) * 4) / 4));
  const own = " " + f2(price);
  return s.endsWith(own) && s.length > own.length ? s.slice(0, -own.length) : s;
}

function degreeSection(card, degree, nowMs, index) {
  const st = currentCardStateV1(card, degree, nowMs);
  if (!st.current) return {degree, available: false, state: "NO_CURRENT_CARD", reason: st.reason, nodes: [], levels: [],
    nodeReader: {total: 0, checked: 0, onCandle: 0, offCandle: 0, noBar: 0, line: `${NAMES[degree] ?? degree}: no current card — nothing drawn`}};
  const roll = rollOf(card);
  const guardOk = !card.contractGuard || card.contractGuard.status === "OK";
  const sourcePath = "currentWavelength.ownerNov29LowerDegree." + degree;
  const cardId = sha([degree, card.stage, card.publishFromUtc]).slice(0, 24);
  const nodes = cardWavePointsV1(card).map(p => {
    const n = {nodeId: "card-node-" + sha([cardId, p.label, p.price, p.marketAtUtc]).slice(0, 24), degree, sourcePath,
      cardStage: card.stage, ...p};
    return {...n, reader: readNodeOnCandleV1(n, index, {guardOk}), displayOnly: true, noExecution: true};
  });
  const levels = (Array.isArray(card.levels) ? card.levels : []).filter(l => tick(l?.displayPrice) || tick(l?.price)).map(l => {
    const s = shown(l, roll, card);
    return {key: String(l.key ?? l.ratio), ratio: Number.isFinite(l.ratio) ? l.ratio : null, label: levelLabel(l, roll?.k, s.price),
      price: s.price, sourcePrice: s.sourcePrice, priceContract: s.priceContract,
      status: l.status === "TOUCHED" ? "TOUCHED" : "WATCH", isHardLimit: l.isHardLimit === true, displayOnly: true, noExecution: true};
  });
  const checked = nodes.filter(n => n.reader.status !== "NO_BAR");
  return {degree, available: nodes.length > 0 || levels.length > 0, state: "CURRENT_CARD", reason: null,
    card: {stage: card.stage, status: card.status, headline: typeof card.headline === "string" ? card.headline : null,
      publishFromUtc: card.publishFromUtc, fibSource: card.fibSource ?? null, levelsLabel: typeof card.levelsLabel === "string" ? card.levelsLabel : null,
      activeWave: card.activeWave ?? null, direction: card.direction ?? null, sourcePath, cardId},
    nodes, levels,
    nodeReader: {total: nodes.length, checked: checked.length, onCandle: checked.filter(n => n.reader.status === "ON_CANDLE").length,
      offCandle: checked.filter(n => n.reader.status === "OFF_CANDLE").length, noBar: nodes.length - checked.length,
      ownerRule: "FLAG_ONLY", line: nodeReaderLineV1(degree, nodes)}};
}

export function buildCurrentCardChartV1({currentWavelength, bars10m = [], evaluationTimeMs = null, symbol = "ES"} = {}) {
  const base = {schema: CURRENT_CARD_CHART_SCHEMA, authority: "ENGINE22", readOnly: true, displayOnly: true,
    noExecution: true, noPermissionCreated: true, noWaveTransition: true};
  if (symbol !== "ES") return {...base, available: false, reason: "ES_ONLY"};
  const root = currentWavelength?.ownerNov29LowerDegree;
  if (!root || typeof root !== "object") return {...base, available: false, reason: "NO_CARDS"};
  const nowMs = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  const index = closedBarIndexV1(bars10m, nowMs);
  const degrees = Object.fromEntries(CARD_DEGREES.map(d => [d, degreeSection(root[d], d, nowMs, index)]));
  const fingerprint = sha(CARD_DEGREES.map(d => [d, degrees[d].card?.cardId ?? null,
    degrees[d].nodes.map(n => [n.nodeId, n.reader.status, n.reader.gapPts ?? null]), degrees[d].levels.map(l => [l.key, l.price, l.status])]));
  return {...base, available: true, symbol: "ES", ownerRule: "FLAG_ONLY",
    evaluatedAtUtc: new Date(nowMs).toISOString(), rule: "docs/engine22/CHART_NODES_RULE_SHEET.md",
    bars: {source: "ES_10M_COMPLETED_OHLC", closedCount: index.starts.length,
      firstStartUtc: index.first == null ? null : new Date(index.first).toISOString(),
      lastClosedStartUtc: index.last == null ? null : new Date(index.last).toISOString()},
    degreeOrder: CARD_DEGREES, degrees, fingerprint};
}
