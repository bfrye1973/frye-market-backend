// Engine 22 A10 (issue #469): wave-read inputs + event cursor for the 30-min AI Wave Analyst.
// Pure functions over the latest cached strategy snapshot and the owner-anchor file.
// RESEARCH ONLY: no provider calls, no writes, no execution, no permission. Never throws.
import { createHash } from "node:crypto";

export const WAVE_READ_INPUTS_SCHEMA = "engine22.waveReadInputs.v1";
export const MAX_RESPONSE_BYTES = 100 * 1024;
export const DEFAULT_SINCE_LOOKBACK_MS = 30 * 60 * 1000; // one read interval
export const DEFAULT_BARS_10M = 24;
export const DEFAULT_BARS_30M = 16;
export const MAX_EVENTS = 200;
export const EVENT_TYPES = Object.freeze([
  "NEW_CONFIRMED_PIVOT",
  "ENGINE18_SWEEP",
  "ENGINE18_RECLAIM",
  "ENGINE18_ACCEPT_BEYOND",
  "FIB_LEVEL_TOUCHED",
  "SCANNER_COUNT_INVALIDATED",
  "OWNER_ANCHOR_CHANGED",
]);
const STRATEGY_ID = "intraday_scalp@10m";
const AZ_OFFSET_MS = 7 * 3600 * 1000; // Arizona = UTC-7, no DST
export const SAFETY = Object.freeze({ researchOnly: true, noExecution: true, noPermissionCreated: true, engine6ApprovalUnchanged: true });

const num = x => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const iso = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const azOf = ms => (Number.isFinite(ms) ? new Date(ms - AZ_OFFSET_MS).toISOString().slice(0, 16).replace("T", " ") : null);
const arr = x => (Array.isArray(x) ? x : []);
// Bar/time values arrive as seconds, milliseconds or ISO strings.
export function toMs(raw) {
  if (raw == null || raw === "") return NaN;
  if (typeof raw === "string" && !/^\d+(\.\d+)?$/.test(raw)) return Date.parse(raw);
  const n = Number(raw);
  if (!Number.isFinite(n)) return NaN;
  return n < 1e11 ? n * 1000 : n;
}
const azDateStartMs = d => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00Z`) + AZ_OFFSET_MS : NaN);

export function unavailable(reason, extra = {}) {
  return { schema: WAVE_READ_INPUTS_SCHEMA, status: "UNAVAILABLE", reason, ...extra, events: [], ...SAFETY };
}

// ---------- sections ----------
function findCurrentWavelength(snapshot) {
  const strategies = snapshot?.strategies && typeof snapshot.strategies === "object" ? snapshot.strategies : {};
  const preferred = strategies[STRATEGY_ID]?.engine22WaveStrategy?.currentWavelength;
  if (preferred && typeof preferred === "object") return { cw: preferred, strategyId: STRATEGY_ID };
  for (const [id, s] of Object.entries(strategies)) {
    const cw = s?.engine22WaveStrategy?.currentWavelength;
    if (cw && typeof cw === "object") return { cw, strategyId: id };
  }
  return { cw: null, strategyId: null };
}

export function anchorsDigest(anchors) {
  const core = arr(anchors).map(a => [a?.id, a?.price, a?.dateAz, a?.timeAz, a?.status, a?.basis, a?.cardRole ?? null]);
  return createHash("sha256").update(JSON.stringify(core)).digest("hex").slice(0, 16);
}

function ownerAnchorsSection(ownerAnchors) {
  try {
    if (!ownerAnchors || typeof ownerAnchors !== "object") return { status: "UNAVAILABLE", reason: "OWNER_ANCHORS_NOT_LOADED", anchors: [], digest: null };
    const list = arr(ownerAnchors.anchors);
    const anchors = list.map(a => {
      const timeKnown = typeof a?.timeAz === "string" && /^\d{1,2}:\d{2}/.test(a.timeAz);
      return {
        id: a?.id ?? null, degree: a?.degree ?? null, wave: a?.wave ?? null, cardRole: a?.cardRole ?? null,
        label: a?.label ?? null, price: num(a?.price), dateAz: a?.dateAz ?? null, timeAz: a?.timeAz ?? null,
        status: a?.status ?? null, basis: a?.basis ?? null,
        flags: {
          basisVerified: Boolean(a?.basis) && a.basis !== "UNVERIFIED",
          timeKnown, timeApprox: a?.timeApprox === true, timeConflict: Boolean(a?.timeConflict),
          priceToConfirm: a?.priceToConfirm === true, superseded: a?.status === "SUPERSEDED",
        },
        decisionDate: a?.decisionDate ?? null, confirmedOn: a?.confirmedOn ?? null, timeCorrectedOn: a?.timeCorrectedOn ?? null,
        sourceId: a?.sourceId ?? null,
      };
    });
    // Card-role values in FALLBACK mode (file missing/invalid) still let the reader see what the cards show.
    const cardAnchors = !list.length && ownerAnchors.cardAnchors && typeof ownerAnchors.cardAnchors === "object"
      ? Object.entries(ownerAnchors.cardAnchors).map(([role, v]) => ({ cardRole: role, price: num(v?.price), dateAz: v?.dateAz ?? null, timeAz: v?.timeAz ?? null }))
      : undefined;
    return {
      status: ownerAnchors.source === "OWNER_ANCHORS_FILE" ? "OK" : "FALLBACK",
      source: ownerAnchors.source ?? null, errors: arr(ownerAnchors.errors).slice(0, 10),
      updatedAz: ownerAnchors.document?.updatedAz ?? null, timezone: "America/Phoenix",
      convention: "WICK_EXTREMES_ALL_DEGREES",
      digest: anchorsDigest(list.length ? list : (cardAnchors || [])),
      anchors, ...(cardAnchors ? { cardAnchors } : {}),
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `OWNER_ANCHORS_ERROR: ${err?.message || err}`, anchors: [], digest: null };
  }
}

const slimAnchor = a => ({ label: a?.label ?? null, price: num(a?.price), type: a?.type ?? null, timeAz: a?.timeAz ?? null });
const slimInv = i => (i ? { price: num(i.price), side: i.side ?? null, rule: i.rule ?? null, kind: i.kind ?? null } : null);
function scannerSection(shadow, targetsCap = 8) {
  try {
    if (!shadow || typeof shadow !== "object") return { status: "UNAVAILABLE", reason: "SCANNER_SHADOW_NOT_IN_SNAPSHOT", validCounts: [], validCountTotal: 0 };
    const pivots = arr(shadow.pivots).map(p => {
      const tMs = toMs(p?.t), cMs = toMs(p?.confirmedAtT);
      return { type: p?.type ?? null, price: num(p?.price), time: iso(tMs), timeAz: p?.timeAz ?? azOf(tMs), confirmedAt: iso(cMs), confirmedAtAz: p?.confirmedAtAz ?? azOf(cMs) };
    });
    const validCounts = arr(shadow.validCounts).map(c => ({
      id: c?.id ?? null, family: c?.family ?? null, pattern: c?.pattern ?? null, ...(c?.label ? { label: c.label } : {}),
      direction: c?.direction ?? null, stage: c?.stage ?? null, nextWave: c?.nextWave ?? null,
      anchors: arr(c?.anchors).map(slimAnchor),
      ...(c?.bPctOfA != null ? { bPctOfA: c.bPctOfA } : {}),
      invalidation: slimInv(c?.invalidation),
      additionalInvalidations: arr(c?.additionalInvalidations).map(slimInv),
      targets: arr(c?.targets).slice(0, targetsCap).map(t => ({ ratio: num(t?.ratio), price: num(t?.price), basis: t?.basis ?? null, ...(t?.beyondInvalidation ? { beyondInvalidation: true } : {}) })),
    }));
    const rejected = arr(shadow.rejectedCounts);
    const byRule = {};
    for (const r of rejected) byRule[r?.rule || "UNKNOWN"] = (byRule[r?.rule || "UNKNOWN"] || 0) + 1;
    const priceInvalidated = rejected
      .filter(r => r?.rule === "PRICE_BROKE_INVALIDATION")
      .map(r => {
        const b = arr(r.rulesBroken)[0] || {};
        const inv = b.invalidation || {};
        return { id: r.id ?? null, pattern: r.pattern ?? null, invalidationPrice: num(inv.price), side: inv.side ?? null,
          invalidationRule: inv.rule ?? null, observed: num(b.observed), anchors: arr(r.anchors).map(slimAnchor) };
      });
    return {
      status: shadow.status ?? "UNKNOWN", ...(shadow.reason ? { reason: shadow.reason } : {}),
      label: shadow.label ?? "SCANNER PROPOSAL / UNCONFIRMED", degree: shadow.degree ?? null,
      evaluationTimeAz: shadow.evaluationTimeAz ?? null, barSeconds: num(shadow.barSeconds),
      pivotRule: shadow.pivotRule ?? null, pivots, afterLastPivot: shadow.afterLastPivot ?? null,
      validCountTotal: validCounts.length, validCounts,
      rejectedCountTotal: rejected.length, rejectedByRule: byRule, priceInvalidated,
      noWinnerSelected: true, ownerApprovesLabels: true,
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `SCANNER_SECTION_ERROR: ${err?.message || err}`, validCounts: [], validCountTotal: 0 };
  }
}

function ladder(degree, model) {
  if (!model || typeof model !== "object" || !Array.isArray(model.levels)) return { degree, status: "UNAVAILABLE", reason: "LADDER_NOT_IN_SNAPSHOT", levels: [] };
  return {
    degree, status: "OK", activeWave: model.activeWave ?? null, direction: model.direction ?? null, stage: model.stage ?? null,
    w1: model.w1 ? { low: model.w1.low ?? null, high: model.w1.high ?? null } : null,
    ...(model.originLowCandidate ? { originLow: model.originLowCandidate } : {}),
    ...(model.priorCorrectionHigh ? { priorCorrectionHigh: model.priorCorrectionHigh } : {}),
    fibMethod: model.fibMethod ?? null, touchesEvaluatedAt: model.touchesEvaluatedAt ?? null,
    levels: model.levels.map(l => ({
      key: l?.key ?? null, ratio: num(l?.ratio), price: num(l?.price), status: l?.status === "TOUCHED" ? "TOUCHED" : "WATCH",
      levelType: l?.levelType ?? null, touchedAt: l?.touchedAt ?? null, touchEvidenceType: l?.touchEvidenceType ?? null,
    })),
  };
}
function fibSection(cw) {
  try {
    const nov29 = cw?.ownerNov29LowerDegree, roadmap = cw?.ownerWaveRoadmap;
    return {
      micro: ladder("micro", nov29?.micro), submicro: ladder("submicro", nov29?.submicro),
      intermediate: ladder("intermediate", roadmap?.intermediate),
      ...(cw?.touchLayerError ? { touchLayerError: String(cw.touchLayerError).slice(0, 300) } : {}),
      note: "TOUCHED = green (A8). Support ladders touch on a completed 10m LOW <= level; Intermediate resistance on a completed 10m HIGH >= level.",
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `FIB_SECTION_ERROR: ${err?.message || err}` };
  }
}

// Closed 10m bars (H/L/C only) and 30m bars aggregated from them. No volume, no ticks.
function barsSection(snapshot, asOfMs, n10 = DEFAULT_BARS_10M, n30 = DEFAULT_BARS_30M) {
  try {
    const ten = snapshot?.emaPosture?.tenMinute || snapshot?.marketMeter?.layers?.emaPosture?.tenMinute || null;
    const raw = Array.isArray(ten?.completedBars) && ten.completedBars.length ? ten.completedBars : arr(ten?.bars);
    const seen = new Set();
    const closed = raw.map(b => ({ t: toMs(b?.time ?? b?.t ?? b?.tSec ?? b?.timestamp), h: num(b?.high ?? b?.h), l: num(b?.low ?? b?.l), c: num(b?.close ?? b?.c) }))
      .filter(b => Number.isFinite(b.t) && b.h !== null && b.l !== null && b.c !== null && b.l <= b.h)
      .filter(b => !Number.isFinite(asOfMs) || b.t + 600000 <= asOfMs) // completed bars only
      .sort((a, b) => a.t - b.t)
      .filter(b => (seen.has(b.t) ? false : (seen.add(b.t), true)));
    if (!closed.length) return { status: "UNAVAILABLE", reason: "NO_CLOSED_10M_BARS_IN_SNAPSHOT", tenMinute: [], thirtyMinute: [], _closed10m: [] };
    const buckets = new Map();
    for (const b of closed) {
      const k = Math.floor(b.t / 1800000) * 1800000;
      const cur = buckets.get(k);
      if (!cur) buckets.set(k, { t: k, h: b.h, l: b.l, c: b.c, n: 1 });
      else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.n += 1; }
    }
    const thirty = [...buckets.values()].filter(b => !Number.isFinite(asOfMs) || b.t + 1800000 <= asOfMs);
    const fmt = b => ({ time: iso(b.t), timeAz: azOf(b.t), h: b.h, l: b.l, c: b.c });
    return {
      status: "OK", fields: "time (bar start, UTC), timeAz, high, low, close; closed bars only",
      tenMinute: closed.slice(-n10).map(fmt),
      thirtyMinute: thirty.slice(-n30).map(b => ({ ...fmt(b), from10mBars: b.n, ...(b.n < 3 ? { incomplete: true } : {}) })),
      thirtyMinuteSource: "AGGREGATED_FROM_CLOSED_10M",
      _closed10m: closed,
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `BARS_SECTION_ERROR: ${err?.message || err}`, tenMinute: [], thirtyMinute: [], _closed10m: [] };
  }
}

// Engine 18 liquidity: read-only, optional. Not on main as of 2026-11-30 (code lives on the
// engine18b branch), so the default is UNAVAILABLE. A future feed is normalized to this shape.
const E18_EVENT_MAP = { SWEEP: "ENGINE18_SWEEP", SWEPT: "ENGINE18_SWEEP", SWEPT_AND_HELD: "ENGINE18_SWEEP",
  RECLAIM: "ENGINE18_RECLAIM", RECLAIMED: "ENGINE18_RECLAIM",
  ACCEPT_BEYOND: "ENGINE18_ACCEPT_BEYOND", ACCEPTED_BEYOND: "ENGINE18_ACCEPT_BEYOND" };
export function engine18Section(feed) {
  try {
    if (!feed || typeof feed !== "object" || feed.status !== "OK")
      return { status: "UNAVAILABLE", reason: feed?.reason || "ENGINE18_NOT_ON_MAIN", ...(feed?.asOf ? { asOf: feed.asOf } : {}) };
    const waveAnchorLevels = arr(feed.waveAnchorLevels).slice(0, 30).map(l => ({
      anchorId: l?.anchorId ?? null, label: l?.label ?? null, price: num(l?.price), state: l?.state ?? null,
      sweepCount: num(l?.sweepCount), absorbed: typeof l?.absorbed === "boolean" ? l.absorbed : null,
      events: arr(l?.events).slice(-20).map(e => ({ time: iso(toMs(e?.time)), type: String(e?.type || "").toUpperCase(), price: num(e?.price) })),
    }));
    return {
      status: "OK", asOf: feed.asOf ?? null, source: feed.source ?? null, waveAnchorLevels,
      mapLines: arr(feed.mapLines).slice(0, 20).map(m => ({ side: m?.side ?? null, price: num(m?.price), state: m?.state ?? null, touches: num(m?.touches) })),
      profileNodes: arr(feed.profileNodes).slice(0, 30).map(p => ({ type: p?.type ?? null, price: num(p?.price), low: num(p?.low), high: num(p?.high) })),
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `ENGINE18_SECTION_ERROR: ${err?.message || err}` };
  }
}

// ---------- events ----------
// Every candidate event carries an absolute time; selectEvents keeps those in (since, asOf].
function candidateEvents({ scanner, fib, engine18, closed10m }) {
  const out = [];
  for (const p of arr(scanner?.pivots)) {
    const ms = Date.parse(p.confirmedAt);
    if (Number.isFinite(ms)) out.push({ ms, type: "NEW_CONFIRMED_PIVOT", degree: scanner.degree ?? null, pivot: { type: p.type, price: p.price, timeAz: p.timeAz } });
  }
  for (const degree of ["micro", "submicro", "intermediate"]) {
    for (const l of arr(fib?.[degree]?.levels)) {
      const ms = Date.parse(l.touchedAt);
      if (l.status === "TOUCHED" && Number.isFinite(ms)) out.push({ ms, type: "FIB_LEVEL_TOUCHED", degree, key: l.key, price: l.price, touchEvidenceType: l.touchEvidenceType });
    }
  }
  // Invalidation time = close of the first completed 10m bar after the last pivot that traded
  // through the count's invalidation price (exact touch allowed).
  const lastPivotMs = Date.parse(arr(scanner?.pivots).at(-1)?.time);
  for (const c of arr(scanner?.priceInvalidated)) {
    if (c.invalidationPrice === null || !Number.isFinite(lastPivotMs)) continue;
    const hit = arr(closed10m).find(b => b.t > lastPivotMs && (c.side === "BELOW" ? b.l < c.invalidationPrice : c.side === "ABOVE" ? b.h > c.invalidationPrice : false));
    if (hit) out.push({ ms: hit.t + 600000, type: "SCANNER_COUNT_INVALIDATED", countId: c.id, pattern: c.pattern, invalidationPrice: c.invalidationPrice, side: c.side, timeBasis: "FIRST_CLOSED_10M_BAR_THROUGH_PRICE" });
  }
  if (engine18?.status === "OK") {
    for (const l of arr(engine18.waveAnchorLevels)) for (const e of arr(l.events)) {
      const type = E18_EVENT_MAP[e.type], ms = Date.parse(e.time);
      if (type && Number.isFinite(ms)) out.push({ ms, type, anchorId: l.anchorId, anchorLabel: l.label, anchorPrice: l.price, eventPrice: e.price });
    }
  }
  return out;
}

function ownerAnchorEvents(owner, { sinceMs, asOfMs, anchorsDigest: clientDigest }) {
  if (!owner || owner.digest == null) return [];
  if (typeof clientDigest === "string" && clientDigest) {
    return clientDigest === owner.digest ? [] : [{ ms: asOfMs, type: "OWNER_ANCHOR_CHANGED", timeBasis: "DIGEST_CHANGED_SINCE_LAST_READ", previousDigest: clientDigest.slice(0, 64), digest: owner.digest }];
  }
  // No digest from the caller: date-only fallback (anchors carry AZ dates, not times).
  const sinceDay = azDateStartMs(azOf(sinceMs)?.slice(0, 10));
  const out = [];
  for (const a of arr(owner.anchors)) {
    const day = [a.timeCorrectedOn, a.confirmedOn, a.decisionDate].map(azDateStartMs).filter(Number.isFinite).sort((x, y) => y - x)[0];
    if (Number.isFinite(day) && Number.isFinite(sinceDay) && day >= sinceDay && day <= asOfMs)
      out.push({ ms: day, dateOnly: true, type: "OWNER_ANCHOR_CHANGED", timeBasis: "DATE_ONLY_AZ", anchorId: a.id, price: a.price, status: a.status });
  }
  return out;
}

export function selectEvents(state, { sinceMs, anchorsDigest = null } = {}) {
  const asOfMs = state.asOfMs;
  const all = [...state._candidates, ...ownerAnchorEvents(state.ownerAnchors, { sinceMs, asOfMs, anchorsDigest })];
  // Date-only events (no time of day) are kept when their AZ date is on or after the AZ date of `since`.
  const picked = all.filter(e => (e.dateOnly || e.ms > sinceMs) && e.ms <= asOfMs).sort((a, b) => a.ms - b.ms || a.type.localeCompare(b.type));
  return {
    total: picked.length,
    events: picked.slice(-MAX_EVENTS).map(({ ms, dateOnly: _d, ...rest }) => ({ time: iso(ms), timeAz: azOf(ms), ...rest })),
  };
}

// ---------- state (cacheable per snapshot) ----------
export function extractWaveReadState({ snapshot, ownerAnchors = null, engine18Feed = null, symbol = "ES" } = {}) {
  try {
    if (String(symbol || "").toUpperCase() !== "ES") return { status: "UNAVAILABLE", reason: "SYMBOL_NOT_SUPPORTED" };
    if (!snapshot || typeof snapshot !== "object") return { status: "UNAVAILABLE", reason: "SNAPSHOT_NOT_READY" };
    if (snapshot.ok === false) return { status: "UNAVAILABLE", reason: snapshot.error || "SNAPSHOT_NOT_OK" };
    const asOfMs = Date.parse(snapshot.now);
    if (!Number.isFinite(asOfMs)) return { status: "UNAVAILABLE", reason: "SNAPSHOT_TIME_MISSING" };
    const { cw, strategyId } = findCurrentWavelength(snapshot);
    if (!cw) return { status: "UNAVAILABLE", reason: "CURRENT_WAVELENGTH_NOT_IN_SNAPSHOT", asOf: iso(asOfMs) };
    const owner = ownerAnchorsSection(ownerAnchors);
    const scanner = scannerSection(cw.scannerShadow);
    const fib = fibSection(cw);
    const bars = barsSection(snapshot, asOfMs);
    const engine18 = engine18Section(engine18Feed);
    const { _closed10m, ...barsOut } = bars;
    return {
      status: "OK", asOfMs, asOf: iso(asOfMs), asOfAz: azOf(asOfMs), strategyId,
      currentPrice: num(cw.currentPrice),
      contract: {
        root: "ES", code: snapshot.contract ?? snapshot.futuresContract ?? null,
        basis: snapshot.contract || snapshot.futuresContract ? "SNAPSHOT" : "FRONT_CONTRACT_UNVERIFIED",
        note: "Snapshot bars come from the ES front-contract feed; the contract code is not carried in the snapshot. Anchor contract-basis tags are pending (Dec roll).",
      },
      ownerAnchors: owner, scannerShadow: scanner, fibLevels: fib, engine18, bars: barsOut,
      _candidates: candidateEvents({ scanner, fib, engine18, closed10m: _closed10m }),
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `EXTRACT_ERROR: ${err?.message || err}` };
  }
}

// Shrink in steps until the response fits under MAX_RESPONSE_BYTES.
function fit(body) {
  const size = b => Buffer.byteLength(JSON.stringify(b), "utf8");
  let s = size(body);
  const steps = [
    ["bars", b => { b.bars.tenMinute = (b.bars.tenMinute || []).slice(-12); b.bars.thirtyMinute = (b.bars.thirtyMinute || []).slice(-8); }],
    ["scannerTargets", b => { for (const c of b.scannerShadow?.validCounts || []) c.targets = (c.targets || []).slice(0, 4); }],
    ["scannerPriceInvalidated", b => { if (b.scannerShadow?.priceInvalidated) b.scannerShadow.priceInvalidated = b.scannerShadow.priceInvalidated.slice(-10); }],
    ["pivots", b => { if (b.scannerShadow?.pivots) b.scannerShadow.pivots = b.scannerShadow.pivots.slice(-10); }],
    ["events", b => { b.events = b.events.slice(-50); }],
    ["engine18", b => { if (b.engine18?.status === "OK") { b.engine18.profileNodes = b.engine18.profileNodes.slice(0, 10); b.engine18.mapLines = b.engine18.mapLines.slice(0, 8); } }],
    ["validCounts", b => { if (b.scannerShadow?.validCounts) b.scannerShadow.validCounts = b.scannerShadow.validCounts.slice(0, 20); }],
  ];
  const trimmed = [];
  for (const [name, apply] of steps) {
    if (s <= MAX_RESPONSE_BYTES - 200) break;
    apply(body); trimmed.push(name); s = size(body);
  }
  if (trimmed.length) body.trimmed = trimmed;
  if (s > MAX_RESPONSE_BYTES - 200) return unavailable("RESPONSE_TOO_LARGE", { symbol: body.symbol, asOf: body.asOf });
  body.sizeBytes = size(body);
  return body;
}

// Build the response for one request from a (cached) state. Never throws.
export function buildWaveReadInputsResponse(state, { since = null, anchorsDigest = null, nowMs = Date.now() } = {}) {
  try {
    if (!state || state.status !== "OK") {
      return unavailable(state?.reason || "STATE_UNAVAILABLE", {
        symbol: "ES", ...(state?.asOf ? { asOf: state.asOf } : {}),
        // Cursor is not advanced: the caller keeps its `since` and re-reads later.
        cursor: { since: since ?? null, nextSince: since ?? null, advanced: false },
      });
    }
    let sinceMs = Date.parse(since), sinceNote = null;
    if (since == null || since === "") { sinceMs = state.asOfMs - DEFAULT_SINCE_LOOKBACK_MS; sinceNote = "DEFAULTED_TO_ASOF_MINUS_30M"; }
    else if (!Number.isFinite(sinceMs)) { sinceMs = state.asOfMs - DEFAULT_SINCE_LOOKBACK_MS; sinceNote = "INVALID_SINCE_DEFAULTED_TO_ASOF_MINUS_30M"; }
    else if (sinceMs > state.asOfMs) sinceNote = "SINCE_AFTER_SNAPSHOT_ASOF";
    const { events, total } = selectEvents(state, { sinceMs, anchorsDigest });
    const ageSec = Number.isFinite(nowMs) ? Math.max(0, Math.round((nowMs - state.asOfMs) / 1000)) : null;
    const body = {
      schema: WAVE_READ_INPUTS_SCHEMA, status: "OK", symbol: "ES",
      asOf: state.asOf, asOfAz: state.asOfAz, snapshotAgeSec: ageSec, strategyId: state.strategyId,
      contract: state.contract, currentPrice: state.currentPrice,
      ownerAnchors: state.ownerAnchors, scannerShadow: state.scannerShadow, fibLevels: state.fibLevels,
      engine18: state.engine18, bars: state.bars,
      events, eventTypes: EVENT_TYPES,
      cursor: {
        since: iso(sinceMs), until: state.asOf, nextSince: sinceMs > state.asOfMs ? iso(sinceMs) : state.asOf, advanced: sinceMs <= state.asOfMs,
        ownerAnchorsDigest: state.ownerAnchors?.digest ?? null, eventCount: events.length, eventTotal: total,
        changed: events.length > 0, ...(sinceNote ? { note: sinceNote } : {}),
      },
      ...SAFETY,
    };
    return fit(body);
  } catch (err) {
    return unavailable(`RESPONSE_ERROR: ${err?.message || err}`, { symbol: "ES" });
  }
}
