// Engine 22 A10 (issue #469): wave-read inputs + event cursor for the 30-min AI Wave Analyst.
// Pure functions over the latest cached strategy snapshot and the owner-anchor file.
// RESEARCH ONLY: no provider calls, no writes, no execution, no permission. Never throws.
import { createHash } from "node:crypto";
import { TWO_LANE_DEGREES, twoLaneReaderViewV1 } from "../lanes/buildTwoLaneCardsV1.js";
import { detectAmdCyclesV1, AMD_EVENT_TYPES } from "../../strategies/amd/detectAmdCyclesV1.js";
import { oneHourBars, fmtOneHour, priceActionSection, engine18LevelsSection, DEFAULT_BARS_1H } from "./buildWaveReadPriceActionV1.js";
import { countGateViewV1, countGateUnavailableV1 } from "../gate/countGateV1.js";
import { resolveBarContractV1, ownerLayerContractV1, FALLBACK_CONTRACT_ROLL, translationApproved, CONTRACT_MISMATCH, normalizeEsContract } from "../roll/contractRollV1.js";

export const WAVE_READ_INPUTS_SCHEMA = "engine22.waveReadInputs.v1";
export const MAX_RESPONSE_BYTES = 100 * 1024;
export const DEFAULT_SINCE_LOOKBACK_MS = 30 * 60 * 1000; // one read interval
export const DEFAULT_BARS_10M = 24;
export const DEFAULT_BARS_30M = 16;
export const MAX_EVENTS = 200;
export const MAX_E18_EVENTS = 60;
export const LATE_WINDOW_MS = 6 * 3600 * 1000; // cursor mode: older unseen events are baselined, not delivered
export const EVENT_TYPES = Object.freeze([
  "NEW_CONFIRMED_PIVOT",
  "ENGINE18_SWEEP",
  "ENGINE18_RECLAIM",
  "ENGINE18_ACCEPT_BEYOND",
  "FIB_LEVEL_TOUCHED",
  "SCANNER_COUNT_INVALIDATED",
  "OWNER_ANCHOR_CHANGED",
  "OWNER_COUNT_INVALIDATED",
  "TRANSITION_PROPOSED",
  "TRANSITION_CONFIRMED",
  // Strategies S1: AMD cycle (research only; never a trade instruction)
  "AMD_ACCUMULATION", "AMD_SWEEP", "AMD_SWEEP_EXTENDED", "AMD_FVG", "AMD_RETEST", "AMD_TARGET_HIT", "AMD_INVALIDATED",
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

export function unavailable(reason, extra = {}) {
  const cursor = extra.cursor || { since: null, nextSince: null, cursor: null, nextCursor: null, advanced: false };
  // Rule C1: no state -> the count gate is UNKNOWN (stand down).
  return { schema: WAVE_READ_INPUTS_SCHEMA, status: "UNAVAILABLE", reason, ...extra, cursor, events: [],
    countGate: countGateUnavailableV1(`WAVE_READ_INPUTS_UNAVAILABLE: ${reason}`, Date.now()), ...SAFETY };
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

// The response carries the anchors still in use, not the whole history: every card update adds anchors and retires others, so the full
// list grew to two thirds of the size cap and on 12/28 the whole read was refused (RESPONSE_TOO_LARGE, about 14:20 AZ). Sent: every
// Primary / Intermediate / Minor anchor and the newest MAX_ANCHORS_SENT of the rest, file order kept, retired (SUPERSEDED) ones left out.
// Only the response is shorter: the events, the cursor and the digest still use the full list, so a retired anchor is still
// reported as OWNER_ANCHOR_CHANGED.
export const MAX_ANCHORS_SENT = 40;
const BIG_DEGREES = new Set(["primary", "intermediate", "minor"]);
export function anchorsInUse(section) {
  if (!Array.isArray(section?.anchors)) return section;
  const live = section.anchors.filter(a => a?.status !== "SUPERSEDED"), small = live.filter(a => !BIG_DEGREES.has(a?.degree));
  const kept = new Set(small.slice(-MAX_ANCHORS_SENT)), anchors = live.filter(a => BIG_DEGREES.has(a?.degree) || kept.has(a));
  if (anchors.length === section.anchors.length) return section;
  return { ...section, anchors, anchorsLeftOut: { retired: section.anchors.length - live.length, older: live.length - anchors.length } };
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
        const obsMs = toMs(b.breachObservedAtT);
        return { id: r.id ?? null, pattern: r.pattern ?? null, invalidationPrice: num(inv.price), side: inv.side ?? null,
          invalidationRule: inv.rule ?? null, observed: num(b.observed), anchors: arr(r.anchors).map(slimAnchor),
          breachObservedAt: iso(obsMs) };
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

const lvl = l => ({
  key: l?.key ?? null, ratio: num(l?.ratio), price: num(l?.price),
  status: ["TOUCHED", "BELOW_W2_LOW", "LIVE_BELOW_W2_LOW", "BELOW_FLOOR", "BROKEN_ON_CLOSE"].includes(l?.status) ? l.status : "WATCH",
  // Six-box ladder (owner 12/11 07:08 / 07:21 AZ): the 1.000 row label / flags and the closed-bar break (only on rows that carry them).
  ...(typeof l?.displayLabel === "string" ? { displayLabel: l.displayLabel } : {}),
  ...(l?.isHardLimit === true ? { isHardLimit: true } : {}),
  ...(l?.isStopLine === true ? { isStopLine: true } : {}),
  ...(l?.displayOnly === true ? { displayOnly: true } : {}),
  ...(l?.cappedAtHardLimit === true ? { cappedAtHardLimit: true, uncappedPrice: num(l.uncappedPrice) } : {}),
  ...(l?.brokenOnClose ? { brokenOnClose: { closeUtc: l.brokenOnClose.closeUtc ?? null, barStartUtc: l.brokenOnClose.barStartUtc ?? null, close: num(l.brokenOnClose.close) } } : {}),
  ...(l?.touchPhase ? { touchPhase: l.touchPhase } : {}),
  levelType: l?.levelType ?? null, touchedAt: l?.touchedAt ?? null, touchEvidenceType: l?.touchEvidenceType ?? null,
  // Closed-bar touches: the bar start (close = start + 10m), so readers and alerts can date a touch at its bar close.
  ...(typeof l?.touchBarStartUtc === "string" ? { touchBarStartUtc: l.touchBarStartUtc } : {}),
  // A14 W4 retracement: priority and the count-break zone tag (only on levels that carry them).
  ...(l?.priority ? { priority: l.priority } : {}),
  ...(l?.countBreakZone === true ? { countBreakZone: true, zoneLabel: l.zoneLabel ?? null } : {}),
  // W5 UP: projection basis (W3 / W1 / W1 start -> W3 high) on W5 levels (only levels that carry it).
  ...(l?.levelType === "W5_UP_PROJECTION_FROM_W4_LOW" && l?.basis ? { basis: l.basis } : {}),
  // Owner degree recount 12/03: W5 end-zone levels (basis) and cap flags (only on levels that carry them).
  ...(l?.levelType === "W5_END_ZONE_FROM_W4_LOW" && l?.basis ? { basis: l.basis, basisLabel: l.basisLabel ?? null } : {}),
  ...(l?.capFlag ? { capFlag: l.capFlag, capLabel: l.capLabel ?? null } : {}),
});
// A14: W4 DOWN developing card (owner W3 high): headline, W3 high/length, hard floor, rule note, next step and
// the W3 map kept as history. Only on W4 cards, so earlier outputs are unchanged.
const w4Block = model => model?.stage !== "W4_DOWN_DEVELOPING" ? {} : {
  headline: model.headline ?? null, w3High: model.w3High ?? null, w3Length: num(model.w3?.length),
  hardFloor: model.hardFloor ? { price: num(model.hardFloor.price), label: model.hardFloor.label ?? null } : null,
  countBreakZone: model.countBreakZone ? { atOrBelow: num(model.countBreakZone.atOrBelow), label: model.countBreakZone.label ?? null } : null,
  earlyWarningLabel: model.earlyWarningLabel ?? null, ruleNote: model.ruleNote ?? null, w5MaxLength: num(model.w5MaxLength),
  next: model.next ? { status: model.next.status ?? null, label: model.next.label ?? null } : null,
  w3History: model.w3History ? { collapsed: true, levels: arr(model.w3History.levels).map(lvl), retracementLevels: arr(model.w3History.retracementLevels).map(lvl) } : null,
};
// A15: dual scenario from the owner W4 first low (both maps, B high, C targets, decider). Only on cards that
// carry it, so earlier outputs are unchanged. SCENARIO maps: never trade permission, not probabilities.
const sLvl = l => ({ ...lvl(l), ...(l?.basis ? { basis: l.basis } : {}) });
const scenarioBlock = model => {
  const s = model?.scenarios;
  if (!s || typeof s !== "object") return {};
  const s1 = s.w4AbcBuilding ?? {}, s2 = s.w4CompleteW5Up ?? {};
  return { scenarioHeadline: model.scenarioHeadline ?? null,
    // A16: owner W4 wave B high + pattern (only on cards that carry it).
    ...(model.w4BHigh ? { w4Pattern: model.w4Pattern ?? null, w4ActiveSubwave: model.w4ActiveSubwave ?? null,
      w4BHigh: { price: num(model.w4BHigh.price), dateAz: model.w4BHigh.dateAz ?? null, timeAz: model.w4BHigh.timeAz ?? null,
        percentOfA: num(model.w4BHigh.percentOfA), priceToConfirm: model.w4BHigh.priceToConfirm === true, ownerSaidPrice: num(model.w4BHigh.ownerSaidPrice) } } : {}),
    w4FirstLow: model.w4FirstLow ? { price: num(model.w4FirstLow.price), dateAz: model.w4FirstLow.dateAz ?? null, timeAz: model.w4FirstLow.timeAz ?? null,
      labelStatus: model.w4FirstLow.labelStatus ?? null } : null,
    scenarios: {
      label: s.label ?? null, labelStatus: s.labelStatus ?? null, ownerChosenScenario: s.ownerChosenScenario ?? null, fromUtc: s.fromUtc ?? null,
      touchesEvaluatedAt: s.touchesEvaluatedAt ?? null,
      decider: { status: s.decider?.status ?? null,
        rules: arr(s.decider?.rules).map(r => ({ id: r?.id ?? null, price: num(r?.price), rule: r?.rule ?? null })),
        events: arr(s.decider?.events).map(e => ({ id: e?.id ?? null, barStartUtc: e?.barStartUtc ?? null, close: num(e?.close), observedAtUtc: e?.observedAtUtc ?? null, effect: e?.effect ?? null })) },
      w4AbcBuilding: { scenario: s1.scenario ?? null, status: s1.status ?? null, waveLabel: s1.waveLabel ?? null, label: s1.label ?? null,
        waveA: s1.waveA ? { high: num(s1.waveA.high), low: num(s1.waveA.low), length: num(s1.waveA.length) } : null,
        bUpLevels: arr(s1.bUpLevels).map(sLvl), bCeiling: s1.bCeiling ? { price: num(s1.bCeiling.price), label: s1.bCeiling.label ?? null, killRule: s1.bCeiling.killRule ?? null } : null,
        bHigh: s1.bHigh ? { price: num(s1.bHigh.price), barStartUtc: s1.bHigh.barStartUtc ?? null, confirmedAtUtc: s1.bHigh.confirmedAtUtc ?? null, locked: s1.bHigh.locked === true } : null,
        cTargets: { status: s1.cTargets?.status ?? null, levels: model.retraceStandard ? [] : arr(s1.cTargets?.levels).map(sLvl),
          ...(Array.isArray(s1.cTargets?.confluence) ? { confluence: s1.cTargets.confluence.map(c => ({ price: num(c?.price), label: c?.label ?? null,
            nearestC: c?.nearestC ? { label: c.nearestC.label ?? null, price: num(c.nearestC.price) } : null, distance: num(c?.distance) })) } : {}) },
        ...(s1.bOwner ? { pattern: s1.pattern ?? null, bOwner: { price: num(s1.bOwner.price), percentOfA: num(s1.bOwner.percentOfA), priceToConfirm: s1.bOwner.priceToConfirm === true, label: s1.bOwner.label ?? null } } : {}),
        floor: num(s1.floor?.price), countBreakZone: num(s1.countBreakZone?.atOrBelow) },
      w4CompleteW5Up: { scenario: s2.scenario ?? null, status: s2.status ?? null, ...(s2.ownerDecision ? { ownerDecision: s2.ownerDecision } : {}), waveLabel: s2.waveLabel ?? null, label: s2.label ?? null,
        w5Levels: arr(s2.w5Levels).map(sLvl), capBelow: num(s2.cap?.below), minimumAbove: num(s2.minimum?.above), w5Wave2Floor: num(s2.w5Wave2Floor?.price) },
      noExecution: true, noPermissionCreated: true, notProbabilities: true,
    } };
};
// A18: inner a-b-c of each corrective leg + the correction-end check (only on cards that carry them).
const legPt = p => p ? { price: num(p.price), barStartUtc: p.barStartUtc ?? null, timeAz: p.timeAz ?? null, confirmed: p.confirmed === true } : null;
const legOut = L => !L || typeof L !== "object" ? null : { status: L.status ?? null, ...(L.phase ? { phase: L.phase } : {}),
  ...(L.coverage ? { coverage: L.coverage } : {}), innerCountValid: L.innerCountValid ?? null,
  ...(L.innerCountInvalidReason ? { innerCountInvalidReason: L.innerCountInvalidReason } : {}),
  start: L.start ? { price: num(L.start.price), timeAz: L.start.timeAz ?? null } : null, end: L.end ? { price: num(L.end.price), timeAz: L.end.timeAz ?? null } : null,
  inner: L.inner ? { a: legPt(L.inner.a), b: legPt(L.inner.b), c: legPt(L.inner.c),
    cTargets: arr(L.inner.cTargets).map(t => ({ ratio: num(t?.ratio), price: num(t?.price), provisional: t?.provisional === true })),
    clusters: arr(L.inner.clusters).map(c => ({ innerC: num(c?.innerC?.price), bigger: num(c?.bigger?.price), biggerLabel: c?.bigger?.label ?? null, distance: num(c?.distance) })) } : null,
  ...(L.vsA ? { vsA: { cMinimum: num(L.vsA.cMinimum?.price), cLengthSoFar: num(L.vsA.cLengthSoFar), reached: L.vsA.reached === true } } : {}),
  ...(L.completeProposal ? { completeProposal: L.completeProposal.label ?? null } : {}) };
const legsBlock = model => {
  const g = model?.legs;
  if (!g || typeof g !== "object") return {};
  const ce = model.correctionEnd ?? {};
  return { legs: { wave: g.wave ?? null, activeLeg: g.activeLeg ?? null, aLength: num(g.aLength), minSwing: num(g.minSwing), A: legOut(g.A), B: legOut(g.B), C: legOut(g.C) },
    correctionEnd: { status: ce.status ?? null, label: ce.label ?? null, reasons: arr(ce.gate?.reasons), reversalTest: ce.reversalTest?.status ?? null } };
};
// W5 UP (owner 12/02 20:49 AZ): W5 card (owner W4 low): W4 history summary, minimum / truncation, cap, kill rule,
// target clusters, nesting note, inner 1-2-3-4-5 and the W5-end check. Only on W5 cards (earlier outputs unchanged).
const iwPt = p => p ? { wave: p.wave ?? null, price: num(p.price), length: num(p.length), barStartUtc: p.barStartUtc ?? null, timeAz: p.timeAz ?? null, confirmed: p.confirmed === true } : null;
const w5Block = model => model?.stage !== "W5_UP_DEVELOPING" ? {} : {
  headline: model.headline ?? null, w3High: model.w3High ?? null, w3Length: num(model.w3?.length),
  w4Low: model.w4Low ? { price: num(model.w4Low.price), dateAz: model.w4Low.dateAz ?? null, timeAz: model.w4Low.timeAz ?? null } : null,
  w4History: model.w4 ? { pattern: model.w4.pattern ?? null, label: model.w4.label ?? null,
    a: { start: num(model.w4.a?.start), end: num(model.w4.a?.end), length: num(model.w4.a?.length) }, b: num(model.w4.b?.price),
    c: { start: num(model.w4.c?.start), end: num(model.w4.c?.end), length: num(model.w4.c?.length), ratioOfA: typeof model.w4.c?.ratioOfA === "number" ? model.w4.c.ratioOfA : null } } : null,
  minimum: model.minimum ? { above: num(model.minimum.above), status: model.minimum.status ?? null, label: model.minimum.label ?? null } : null,
  truncationFlag: model.truncationFlag ? { flag: model.truncationFlag.flag ?? null, active: model.truncationFlag.active === true } : null,
  cap: model.cap ? { below: num(model.cap.below), status: model.cap.status ?? null, label: model.cap.label ?? null } : null,
  killRule: model.killRule ? { rule: model.killRule.rule ?? null, price: num(model.killRule.price), alternate: model.killRule.alternate ?? null } : null,
  hardFloor: model.hardFloor ? { price: num(model.hardFloor.price), label: model.hardFloor.label ?? null } : null,
  targetClusters: arr(model.targetClusters).map(c => ({ prices: arr(c?.prices).map(num), label: c?.label ?? null })),
  ruleNote: model.ruleNote ?? null, w5MaxLength: num(model.w5MaxLength),
  nesting: model.nesting ? { parentLabel: model.nesting.parentLabel ?? null, status: model.nesting.status ?? null, label: model.nesting.label ?? null } : null,
  next: model.next ? { status: model.next.status ?? null, label: model.next.label ?? null } : null,
  ...(model.innerWaves ? { innerWaves: { status: model.innerWaves.status ?? null, coverage: model.innerWaves.coverage ?? null, innerCountValid: model.innerWaves.innerCountValid ?? null,
    activeInnerWave: model.innerWaves.activeInnerWave ?? null, minSwing: num(model.innerWaves.minSwing), minSwingNote: model.innerWaves.minSwingNote ?? null, waves: arr(model.innerWaves.waves).map(iwPt),
    flags: arr(model.innerWaves.flags).map(f => f?.code ?? null), reasons: arr(model.innerWaves.innerCountInvalidReasons).map(r => r?.code ?? null) } } : {}),
  ...(model.w5End ? { w5End: { status: model.w5End.status ?? null, label: model.w5End.label ?? null, reasons: arr(model.w5End.reasons) } } : {}),
  ...(model.innerRetrace ? { innerRetrace: innerRetraceOut(model.innerRetrace) } : {}),
};
// Owner 12/03 12:20 AZ: W5 inner retrace (inner 2 / inner 4) for the owner and other engines. Research only.
const irPt = p => p ? { price: num(p.price), timeAz: p.timeAz ?? null, dateAz: p.dateAz ?? null, source: p.source ?? null } : null;
const innerRetraceOut = r => ({
  innerWave: r.innerWave ?? null, status: r.status ?? null, label: r.label ?? null, pivotSource: r.pivotSource ?? null,
  ...(Array.isArray(r.ownerAnchorRejected) ? { ownerAnchorRejected: r.ownerAnchorRejected.map(x => ({ anchorId: x?.anchorId ?? null, reason: x?.reason ?? null })) } : {}),
  measuredLeg: r.measuredLeg ? { from: irPt(r.measuredLeg.from), to: irPt(r.measuredLeg.to), length: num(r.measuredLeg.length), label: r.measuredLeg.label ?? null } : null,
  levels: arr(r.levels).map(l => ({ key: l?.key ?? null, ratio: num(l?.ratio), price: num(l?.price), status: ["TOUCHED", "BROKEN"].includes(l?.status) ? l.status : "WATCH",
    touchedAt: l?.touchedAt ?? null, brokenAt: l?.brokenAt ?? null })),
  zone: r.zone ? { from: num(r.zone.from), to: num(r.zone.to), firstTradedAt: r.zone.firstTradedAt ?? null } : null,
  zoneTouched: r.zoneTouched ? { at: r.zoneTouched.at ?? null, level: num(r.zoneTouched.level) } : null, zonePosition: r.zonePosition ?? null,
  hardLimit: r.hardLimit ? { price: num(r.hardLimit.price), label: r.hardLimit.label ?? null, brokenAt: r.hardLimit.brokenAt ?? null } : null,
  ...(r.proposal ? { proposal: { eventId: r.proposal.eventId ?? null, proposedLow: num(r.proposal.proposedLow), innerC: num(r.proposal.innerC),
    lowerThanInnerC: r.proposal.lowerThanInnerC === true, label: r.proposal.label ?? null } } : {}),
  nextTargets: r.nextTargets ? { innerWave: r.nextTargets.innerWave ?? null, from: irPt(r.nextTargets.from), label: r.nextTargets.label ?? null,
    levels: arr(r.nextTargets.levels).map(l => ({ ratio: num(l?.ratio), price: num(l?.price), status: l?.status === "TOUCHED" ? "TOUCHED" : "WATCH", provisional: l?.provisional === true })) } : null,
  researchOnly: true, noExecution: true, noPermissionCreated: true,
});
// Owner degree recount 12/03 (from 22:44Z): the wave list, W5 end zone (cap, kill rule, end-zone bound), the nested parent cap
// and the Minute / Minor recount cards. Only on cards that carry them (earlier outputs unchanged).
const rcPt = p => p ? { price: num(p.price), dateAz: p.dateAz ?? null, timeAz: p.timeAz ?? null } : null;
const recountBlock = model => {
  if (!Array.isArray(model?.waves) && !model?.start) return {};
  return {
    headline: model.headline ?? null, parentLabel: model.parentLabel ?? null,
    ...(Array.isArray(model.waves) ? { waves: model.waves.map(w => ({ wave: w?.wave ?? null, mark: w?.mark ?? null, from: rcPt(w?.from), to: rcPt(w?.to), length: num(w?.length), status: w?.status ?? null })) } : {}),
    ...(model.start ? { start: rcPt(model.start) } : {}),
    ...(model.w4Low ? { w4Low: rcPt(model.w4Low) } : {}),
    ...(model.overlap ? { overlap: { w1High: num(model.overlap.w1High), label: model.overlap.label ?? null } } : {}),
    ...(model.cap ? { cap: { below: num(model.cap.below), status: model.cap.status ?? null, label: model.cap.label ?? null } } : {}),
    ...(model.killRule ? { killRule: { rule: model.killRule.rule ?? null, price: num(model.killRule.price), alternate: model.killRule.alternate ?? null } } : {}),
    ...(model.endZone ? { endZone: { title: model.endZone.title ?? null, label: model.endZone.label ?? null, levelKeys: arr(model.endZone.levelKeys),
      bound: model.endZone.bound ? { low: num(model.endZone.bound.low), high: num(model.endZone.bound.high), label: model.endZone.bound.label ?? null } : null } } : {}),
    ...(model.parentCap ? { parentCap: { degree: model.parentCap.degree ?? null, below: num(model.parentCap.below), label: model.parentCap.label ?? null } } : {}),
    ...(model.levelsLabel ? { levelsLabel: model.levelsLabel } : {}),
    // Owner 12/03 16:19 AZ: wave 2 marked by its legs (A / B owner points, C targets, hard limit, early warning, next wave-3 levels).
    ...(model.abc ? { abc: { a: { start: num(model.abc.a?.start), end: num(model.abc.a?.end), length: num(model.abc.a?.length) },
      b: model.abc.b ? { price: num(model.abc.b.price), percentOfA: num(model.abc.b.percentOfA) } : null, c: { status: model.abc.c?.status ?? null }, label: model.abc.label ?? null } } : {}),
    // Owner standard 12/03 16:29 AZ: C targets are not a second list (they tag the retracement levels: cConfirms).
    ...(model.cTargets && model.cTargets.internalOnly !== true ? { cTargets: { status: model.cTargets.status ?? null, label: model.cTargets.label ?? null, levels: arr(model.cTargets.levels).map(lvl) } } : {}),
    ...(model.hardLimit ? { hardLimit: { price: num(model.hardLimit.price), label: model.hardLimit.label ?? null } } : {}),
    ...(model.earlyWarningRule ? { earlyWarningRule: { price: num(model.earlyWarningRule.price), status: model.earlyWarningRule.status ?? null,
      label: model.earlyWarningLabel ?? null, triggeredBy: model.earlyWarningRule.triggeredBy ?? null } } : {}),
    ...(model.completionRule ? { completionRule: model.completionRule } : {}),
    ...(model.recountFromUtc && model.next ? { next: { status: model.next.status ?? null, label: model.next.label ?? null, cLow: num(model.next.cLow), levels: arr(model.next.levels).map(lvl) } } : {}),
    // Owner recount 12/06 (from 21:01Z): (iv) end CANDIDATE, confirm / kill lines, the C low vs A, the owner's card choice.
    ...(model.waveEnd ? { waveEnd: { status: model.waveEnd.status ?? null, price: num(model.waveEnd.price), wave: model.waveEnd.wave ?? null,
      dateAz: model.waveEnd.dateAz ?? null, timeAz: model.waveEnd.timeAz ?? null, publishedAtUtc: model.waveEnd.publishedAtUtc ?? null, label: model.waveEnd.label ?? null } } : {}),
    ...(model.confirmRule ? { confirmRule: { rule: model.confirmRule.rule ?? null, price: num(model.confirmRule.price), label: model.confirmRule.label ?? null } } : {}),
    ...(model.abc?.c?.end !== undefined ? { cLow: { price: num(model.abc.c.end), length: num(model.abc.c.length), ratioOfA: num(model.abc.c.ratioOfA) } } : {}),
    // Owner 12/06 15:19 AZ (from 22:19Z): (iv) floor / kill = the C low (count dead below); the passed (i) top; levels below the floor.
    ...(model.floor ? { floor: { price: num(model.floor.price), label: model.floor.label ?? null } } : {}),
    ...(model.w1TopLimit ? { w1TopLimit: { price: num(model.w1TopLimit.price), status: model.w1TopLimit.status ?? null, passedBy: num(model.w1TopLimit.passedBy), label: model.w1TopLimit.label ?? null } } : {}),
    ...(Array.isArray(model.belowFloorLevels) ? { belowFloorLevels: model.belowFloorLevels.map(lvl) } : {}),
    ...(model.bearCase ? { bearCase: { label: model.bearCase.label ?? null, levels: arr(model.bearCase.levels).map(l => ({ price: num(l?.price), label: l?.label ?? null })) } } : {}),
    // Owner degree shift 12/07 (from 15:32Z): the Minute (ii) C low so far (owner point, not a wave end) and the Minor label status.
    ...(model.abc?.c?.lowSoFar !== undefined ? { cLowSoFar: { price: num(model.abc.c.lowSoFar), dateAz: model.abc.c.lowSoFarDateAz ?? null, timeAz: model.abc.c.lowSoFarTimeAz ?? null, waveEnd: false } } : {}),
    ...(model.labelStatus ? { labelStatus: model.labelStatus } : {}),
    ...(model.ownerCardChoice ? { ownerCardChoice: { decidedAz: model.ownerCardChoice.decidedAz ?? null, label: model.ownerCardChoice.label ?? null } } : {}),
    ...(model.overlap?.flag ? { overlapFlag: model.overlap.flag, overlapOwnerAccepted: model.overlap.ownerAccepted === true } : {}),
    ...(model.ruleNote !== undefined ? { ruleNote: model.ruleNote ?? null } : {}),
    ...(model.innerDegree ? { innerDegree: { degree: model.innerDegree.degree ?? null, label: model.innerDegree.label ?? null } } : {}),
    ...(model.endNote ? { endNote: model.endNote } : {}),
    ...(model.note ? { note: model.note } : {}),
    ...(model.nesting ? { nesting: { parentLabel: model.nesting.parentLabel ?? null, status: model.nesting.status ?? null, label: model.nesting.label ?? null } } : {}),
    structuralReferenceLabel: model.structuralReferenceLabel ?? null,
  };
};
// Status elements (P5 completion levels / must holds, P6 wave end, P14 A-B-C confirm, count void) of a card, so bots and the
// status-change phone alerts (transition/statusChangeAlertsV1.js) read one published object. Only keys the card carries.
const mhOut = m => ({ price: num(m.price), status: m.status ?? null, rule: m.rule ?? null, stopsNewTrades: m.stopsNewTrades === true,
  brokenAtUtc: m.brokenAtUtc ?? null, brokenClose: num(m.brokenBar?.close), wickLow: num(m.wickBreach?.low), wickCloseUtc: m.wickBreach?.closeUtc ?? null });
// A replaced card (superseded, or redirecting its readers to another card) is published with live: false; nothing on it alerts.
// Also a card that says live: false itself (owner 12/09: Subminute (0), no owner count).
const cardNotLive = model => Boolean(model.live === false || model.supersededBy || model.readerRedirect || /SUPERSEDED/i.test(`${model.stage ?? ""} ${model.status ?? ""}`));
const statusBlock = model => {
  if (!model || typeof model !== "object") return {};
  const o = cardNotLive(model) ? { live: false } : {};
  if (model.mustHold && typeof model.mustHold === "object") o.mustHold = mhOut(model.mustHold);
  if (model.w1MustHold && typeof model.w1MustHold === "object") o.w1MustHold = mhOut(model.w1MustHold);
  const cl = model.completionLevels;
  if (cl && typeof cl === "object") o.completionLevels = { status: cl.status ?? null, runningLow: num(cl.runningLow), mustHold: num(cl.mustHold?.price),
    bestZone: cl.bestZone ? { high: num(cl.bestZone.high), low: num(cl.bestZone.low) } : null, deepest: num(cl.deepest?.price), break: num(cl.break?.price),
    confirmLine: num(cl.confirmLine?.price), patternDies: num(cl.patternDies?.price), crossedAtUtc: cl.crossedBy?.closeUtc ?? null,
    waveEnd: cl.waveEnd ? { degree: cl.waveEnd.degree ?? null, wave: cl.waveEnd.wave ?? null, price: num(cl.waveEnd.price), status: cl.waveEnd.status ?? null } : null };
  const we = model.waveEnd;
  if (we && typeof we === "object") {
    // Strict superset of the recount block's waveEnd: its 7 keys exactly as before (null included), then the new keys, which are
    // left out when the card does not carry them.
    const extra = { scope: we.scope, legId: we.legId, level: we.level, levelPrice: num(we.levelDetail?.price), kill: num(we.kill), confirm: num(we.confirm),
      lowSoFar: num(we.lowSoFar), statusChangedAtUtc: we.statusChangedAtUtc,
      zoneConfluence: we.zoneConfluence && typeof we.zoneConfluence === "object" ? { low: num(we.zoneConfluence.low), high: num(we.zoneConfluence.high) } : null };
    o.waveEnd = { status: we.status ?? null, price: num(we.price), wave: we.wave ?? null, dateAz: we.dateAz ?? null, timeAz: we.timeAz ?? null,
      publishedAtUtc: we.publishedAtUtc ?? null, label: we.label ?? null,
      ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== null && v !== undefined)) };
  }
  // Owner 12/24 09:43 AZ (count-line-7510-20261224): the owner's upper wrong-if line (10m close above) on the Minute / Micro card.
  const ol = [model.w1NotDone, model.bWrongIfAbove].find(x => x && typeof x === "object" && x.ownerLine === true);
  if (ol) o.ownerLine = { price: num(ol.price), ...(num(ol.displayPrice) !== null ? { displayPrice: num(ol.displayPrice), displayContract: ol.displayContract ?? null } : {}), type: ol.type ?? null, rule: ol.rule ?? null, status: ol.status ?? null, fromUtc: ol.fromUtc ?? null,
    brokenAtUtc: ol.brokenAtUtc ?? null, wickWarningOnly: ol.wickWarningOnly === true, label: ol.label ?? null };
  if (model.countVoid && typeof model.countVoid === "object") o.countVoid = { status: "COUNT_VOID", reason: model.countVoid.reason ?? null,
    since: model.countVoid.since ?? null, cLowSoFar: num(model.countVoid.cLowSoFar), label: model.countVoid.label ?? null };
  if (model.submicroRestart && typeof model.submicroRestart === "object") o.submicroRestart = { status: model.submicroRestart.status ?? null,
    fromCLowSoFar: num(model.submicroRestart.fromCLowSoFar), fromAtUtc: model.submicroRestart.fromAtUtc ?? null, label: model.submicroRestart.label ?? null };
  // Owner 12/09 10:51 AZ (from 17:51Z): Submicro A-B-C-D-E waiting on direction — points, the two watch lines (P5-style statuses:
  // WATCHING / BREACHED_BY_WICK / BROKEN down, WATCHING / TOUCHED / CROSSED up), the kill line, no levels, no trades.
  const tri = model.triangle;
  if (tri && typeof tri === "object" && Array.isArray(tri.points)) {
    o.headline = model.headline ?? null;
    o.triangle = { pattern: tri.pattern ?? null, status: tri.status ?? null, label: tri.label ?? null,
      points: tri.points.map(p => ({ wave: p?.wave ?? null, price: num(p?.price), dateAz: p?.dateAz ?? null, timeAz: p?.timeAz ?? null, status: p?.status ?? null,
        ...(p?.priceToConfirm === true ? { priceToConfirm: true } : {}), ...(num(p?.ownerSaidPrice) !== null ? { ownerSaidPrice: num(p.ownerSaidPrice) } : {}), label: p?.label ?? null })) };
    const wl = model.watchLines ?? {}, u = wl.up ?? {}, d = wl.down ?? {};
    o.watchLines = {
      up: { status: u.status ?? null, price: num(u.price), holdAbove: num(u.holdAbove?.price), through: arr(u.through).map(x => num(x?.price)), label: u.label ?? null,
        touchedAt: u.touchedAt ?? null, touchBarStartUtc: u.touchBarStartUtc ?? null },
      down: { status: d.status ?? null, price: num(d.price), rule: d.rule ?? null, label: d.label ?? null, brokenAtUtc: d.brokenAtUtc ?? null,
        brokenClose: num(d.brokenBar?.close), wickLow: num(d.wickBreach?.low), wickCloseUtc: d.wickBreach?.closeUtc ?? null } };
    o.noTrades = model.noTrades ? { ownerSaid: model.noTrades.ownerSaid === true, decidedAz: model.noTrades.decidedAz ?? null, label: model.noTrades.label ?? null } : null;
    if (model.killRule && typeof model.killRule === "object") o.killLine = { price: num(model.killRule.price), rule: model.killRule.rule ?? null,
      label: model.killRule.label ?? null, firedAtUtc: model.killRule.firedAtUtc ?? null };
  }
  // Owner 12/11 06:05 AZ (from 13:05Z): the one stop-new-trades line (owner to confirm), the P4 bear case and the P14 C low so far.
  const kr = model.killRule;
  if (kr && typeof kr === "object" && kr.stopLine && typeof kr.stopLine === "object") o.stopLine = { price: num(kr.price), rule: kr.rule ?? null, label: kr.label ?? null,
    ownerToConfirm: kr.ownerToConfirm === true, ownerAlternatePrice: num(kr.stopLine.ownerAlternatePrice), firedAtUtc: kr.firedAtUtc ?? null };
  if (model.bearCase && typeof model.bearCase === "object") o.bearCase = { principle: model.bearCase.principle ?? null, status: model.bearCase.status ?? null,
    label: model.bearCase.label ?? null, weakensOn: num(model.bearCase.weakensOn?.price), deadOn: num(model.bearCase.deadOn?.price) };
  if (model.cLowSoFar && typeof model.cLowSoFar === "object") o.cLowSoFar = { price: num(model.cLowSoFar.price), closeUtc: model.cLowSoFar.closeUtc ?? null };
  if (model.noOwnerCount && typeof model.noOwnerCount === "object") o.noOwnerCount = { degreeMark: model.noOwnerCount.degreeMark ?? null,
    label: model.noOwnerCount.label ?? null, decidedAz: model.noOwnerCount.decidedAz ?? null };
  const abc = model.abc;
  if (abc && typeof abc === "object" && (abc.confirm || abc.a?.status)) {
    const pt = p => p ? { price: num(p.price), status: p.status ?? null } : null;
    o.abcStatus = { status: abc.status ?? null, a: pt(abc.a), b: pt(abc.b), c: pt(abc.c),
      confirm: abc.confirm ? { price: num(abc.confirm.price), status: abc.confirm.status ?? null, closeAboveClose: num(abc.confirm.closeAbove?.close),
        closeAboveUtc: abc.confirm.closeAbove?.closeUtc ?? null } : null, patternDeadAtUtc: abc.patternDead?.atUtc ?? null };
  }
  return o;
};
// P16 (owner 12/10): a dead card (count gate KILLED on it, or invalidated / recount pending) keeps a map: the structural lines that
// still apply, from the standDown block (levelType STANDDOWN_WATCH, notWaveEnding; wick = BREACHED_BY_WICK, 10m close = BROKEN).
// Only on dead cards, so every other output is unchanged.
const sdLine = l => ({ key: l?.key ?? null, price: num(l?.price), label: l?.label ?? null, source: l?.source ?? null, side: l?.side ?? null,
  status: ["BREACHED_BY_WICK", "BROKEN"].includes(l?.status) ? l.status : "WATCH", rule: l?.rule ?? null, levelType: "STANDDOWN_WATCH", notWaveEnding: true,
  ...(num(l?.crossings) !== null ? { crossings: l.crossings } : {}), ...(typeof l?.legId === "string" ? { legId: l.legId } : {}),
  ...(typeof l?.touchBarStartUtc === "string" ? { touchBarStartUtc: l.touchBarStartUtc, touchEvidenceType: l.touchEvidenceType ?? null,
    touchClose: num(l.touchClose), touchExtreme: num(l.touchExtreme), ...(l.touchDir ? { touchDir: l.touchDir } : {}) } : {}) });
const standDownWatchBlock = lines => Array.isArray(lines) && lines.length ? {
  standDownWatch: lines.map(sdLine),
  standDownWatchLabel: "STAND DOWN (P16): count dead / recount pending. Structural lines still watched (not wave levels, not wave ends): a wick = flag, a 10m close through = break",
} : {};
function ladder(degree, model, sdLines = null) {
  if (!model || typeof model !== "object" || !Array.isArray(model.levels)) return { degree, status: "UNAVAILABLE", reason: "LADDER_NOT_IN_SNAPSHOT", levels: [] };
  return {
    // A count the owner confirmed invalid is not read as a wave until the recount (recount pending).
    degree, status: "OK",
    ...(model.ownerCountStatus === "INVALIDATED_CONFIRMED"
      ? { activeWave: null, direction: null, stage: "COUNT_INVALID_RECOUNT_PENDING" }
      : { activeWave: model.activeWave ?? null, direction: model.direction ?? null, stage: model.stage ?? null }),
    w1: model.w1 ? { low: model.w1.low ?? null, high: model.w1.high ?? null } : null,
    ...(model.w2Low ? { w2Low: model.w2Low, structuralReference: num(model.structuralReference), earlyWarning: num(model.earlyWarning) } : {}),
    ...(model.transitionState ? { transitionState: model.transitionState, transitionId: model.transitionId ?? null,
      watching: model.watching === true, watchStatus: model.watchStatus ?? null, ownerCountStatus: model.ownerCountStatus ?? null,
      ...(model.watchLabel ? { watchLabel: model.watchLabel, armedRules: arr(model.armedRules).map(r => ({ ruleId: r?.ruleId ?? null, rule: r?.rule ?? null, alternateType: r?.alternateType ?? null, alternateLabel: r?.alternateLabel ?? null })) } : {}) } : {}),
    ...(model.confirmedAlternate ? { confirmedAlternate: { alternateType: model.confirmedAlternate.alternateType ?? null, label: model.confirmedAlternate.label ?? null,
      decidedOn: model.confirmedAlternate.decidedOn ?? null, structuralReference: num(model.confirmedAlternate.structuralReference),
      recountPending: model.confirmedAlternate.recountPending === true,
      watchLevels: arr(model.confirmedAlternate.watchLevels).map(l => ({ key: l?.key ?? null, price: num(l?.price) })) } } : {}),
    ...(model.proposedAlternate ? { proposedAlternate: { label: model.proposedAlternate.label ?? null, alternateLabel: model.proposedAlternate.alternateLabel ?? null,
      w2Low: model.proposedAlternate.w2Low ?? null, earlyWarning: num(model.proposedAlternate.earlyWarning),
      levels: arr(model.proposedAlternate.levels).map(l => ({ key: l?.key ?? null, ratio: num(l?.ratio), price: num(l?.price) })),
      ...(model.proposedAlternate.w3High ? { w3High: model.proposedAlternate.w3High, stage: model.proposedAlternate.stage ?? null } : {}),
      ...(model.proposedAlternate.alternateType === "W3_EXTENDING" ? { alternateType: "W3_EXTENDING", stage: model.proposedAlternate.stage ?? null } : {}),
      ...(model.proposedAlternate.alternateType === "W4_EXTENDING" ? { alternateType: "W4_EXTENDING", stage: model.proposedAlternate.stage ?? null,
        structuralReference: num(model.proposedAlternate.structuralReference) } : {}) } } : {}),
    ...(model.originLowCandidate ? { originLow: model.originLowCandidate } : {}),
    ...(model.priorCorrectionHigh ? { priorCorrectionHigh: model.priorCorrectionHigh } : {}),
    fibMethod: model.fibMethod ?? null, touchesEvaluatedAt: model.touchesEvaluatedAt ?? null,
    ...w4Block(model),
    ...scenarioBlock(model),
    ...legsBlock(model),
    ...w5Block(model),
    ...recountBlock(model),
    ...statusBlock(model),
    // Owner standard 12/03 16:29 AZ (from 23:29Z, every W2/W4): one list = retracement of the prior impulse + hard limit; each
    // level carries cConfirms {ratio, price} (a C target within 3.00 pts, after B) or null.
    levels: model.retraceStandard ? model.levels.map(l => ({ ...lvl(l), cConfirms: l?.cConfirms ? { ratio: num(l.cConfirms.ratio), price: num(l.cConfirms.price), label: l.cConfirms.label ?? null } : null })) : model.levels.map(lvl),
    ...(model.retraceStandard ? { retraceStandard: { fromUtc: model.retraceStandard.fromUtc ?? null, confirmPoints: num(model.retraceStandard.confirmPoints), label: model.retraceStandard.label ?? null },
      hardLimit: model.hardLimit ? { price: num(model.hardLimit.price), label: model.hardLimit.label ?? null } : null } : {}),
    ...(model.w2EndCandidate ? { w2EndCandidate: { price: num(model.w2EndCandidate.price), depth: num(model.w2EndCandidate.depth), status: model.w2EndCandidate.status ?? null,
      label: model.w2EndCandidate.label ?? null } } : {}),
    ...(Array.isArray(model.next?.rows) ? { nextRows: model.next.rows.map(r => ({ row: r?.row ?? null, status: r?.status ?? null, numbersPublished: r?.numbersPublished === true, label: r?.label ?? null })) } : {}),
    // A12: locked W2 retracement map of a W3 card (the W3 extension map is `levels`).
    ...(Array.isArray(model.retracementLevels) ? { retracementLevels: model.retracementLevels.map(lvl) } : {}),
    ...standDownWatchBlock(sdLines),
  };
}
// The published `fibLevels` object (also read in-process by the status-change phone alerts, so both see the same data).
// standDown (P16, optional): the dead-card maps come from it (engine22WaveStrategy.standDown).
export function waveReadFibLevelsV1(cw, { standDown = null } = {}) { return fibSection(cw, standDown); }
function fibSection(cw, standDown = null) {
  try {
    const nov29 = cw?.ownerNov29LowerDegree, roadmap = cw?.ownerWaveRoadmap;
    const sd = d => (standDown?.active === true ? standDown.cards?.[d] ?? null : null);
    return {
      micro: ladder("micro", nov29?.micro, sd("micro")), submicro: ladder("submicro", nov29?.submicro, sd("submicro")),
      // Owner degree recount 12/03 (from 22:44Z): Minute (iii) and Minor 1 (no Fib levels published by the owner).
      ...(nov29?.minute ? { minute: ladder("minute", nov29.minute, sd("minute")) } : {}),
      ...(nov29?.minor ? { minor: ladder("minor", nov29.minor, sd("minor")) } : {}),
      // Owner 12/08 15:03 AZ (from 22:03Z): Subminute (2) retrace of (1) + hard limit (the live count; the Submicro card is neutral).
      ...(nov29?.subminute ? { subminute: ladder("subminute", nov29.subminute, sd("subminute")) } : {}),
      intermediate: ladder("intermediate", roadmap?.intermediate),
      ...(cw?.touchLayerError ? { touchLayerError: String(cw.touchLayerError).slice(0, 300) } : {}),
      note: "TOUCHED = green (A8). Evidence: CLOSED_BAR (completed 10m bar) or LIVE_PRICE (snapshot quote, ES_CURRENT_PRICE). W2 support ladders: 10m LOW <= level. Intermediate resistance and Micro/Submicro W3 UP extension map `levels`: 10m HIGH >= level from the W2 low. Micro/Submicro W3 cards also carry `retracementLevels` (locked W2 retracement map, support from the W1 high): levels at or above the owner W2 low are TOUCHED by OWNER_W2_LOW_ANCHOR (touchPhase W2); a hit from a bar after the W2-low bar is touchPhase W3_PULLBACK (not a W2 touch); a level below the W2 low reached after the W2 low is BELOW_W2_LOW (closed bar, count break, stored, never green) or LIVE_BELOW_W2_LOW (live quote only, transient). Near levels 0.382/0.5/0.618 are the intraday levels.",
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `FIB_SECTION_ERROR: ${err?.message || err}` };
  }
}

// Closed 10m bars (H/L/C only) and 30m bars aggregated from them. No volume, no ticks.
function barsSection(snapshot, asOfMs, n10 = DEFAULT_BARS_10M, n30 = DEFAULT_BARS_30M, n1h = DEFAULT_BARS_1H) {
  try {
    const ten = snapshot?.emaPosture?.tenMinute || snapshot?.marketMeter?.layers?.emaPosture?.tenMinute || null;
    const raw = Array.isArray(ten?.completedBars) && ten.completedBars.length ? ten.completedBars : arr(ten?.bars);
    const seen = new Set();
    const closed = raw.map(b => ({ t: toMs(b?.time ?? b?.t ?? b?.tSec ?? b?.timestamp), o: num(b?.open ?? b?.o), h: num(b?.high ?? b?.h), l: num(b?.low ?? b?.l), c: num(b?.close ?? b?.c) }))
      .filter(b => Number.isFinite(b.t) && b.h !== null && b.l !== null && b.c !== null && b.l <= b.h)
      .filter(b => !Number.isFinite(asOfMs) || b.t + 600000 <= asOfMs) // completed bars only
      .sort((a, b) => a.t - b.t)
      .filter(b => (seen.has(b.t) ? false : (seen.add(b.t), true)));
    if (!closed.length) return { status: "UNAVAILABLE", reason: "NO_CLOSED_10M_BARS_IN_SNAPSHOT", tenMinute: [], thirtyMinute: [], oneHour: [], _closed10m: [], _oneHour: [] };
    const buckets = new Map();
    for (const b of closed) {
      const k = Math.floor(b.t / 1800000) * 1800000;
      const cur = buckets.get(k);
      if (!cur) buckets.set(k, { t: k, h: b.h, l: b.l, c: b.c, n: 1 });
      else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.n += 1; }
    }
    const thirty = [...buckets.values()].filter(b => !Number.isFinite(asOfMs) || b.t + 1800000 <= asOfMs);
    const fmt = b => ({ time: iso(b.t), timeAz: azOf(b.t), h: b.h, l: b.l, c: b.c });
    // #520: closed 1h bars from the closed 10m bars (open carried when the hour's first 10m bar has one).
    const hours = oneHourBars(closed, asOfMs);
    return {
      status: "OK", fields: "time (bar start, UTC), timeAz, high, low, close; closed bars only",
      tenMinute: closed.slice(-n10).map(fmt),
      thirtyMinute: thirty.slice(-n30).map(b => ({ ...fmt(b), from10mBars: b.n, ...(b.n < 3 ? { incomplete: true } : {}) })),
      thirtyMinuteSource: "AGGREGATED_FROM_CLOSED_10M",
      oneHour: hours.slice(-n1h).map(fmtOneHour),
      oneHourSource: "AGGREGATED_FROM_CLOSED_10M (UTC hour = AZ hour; o = the hour's first 10m open when present; incomplete when < 6 bars)",
      _closed10m: closed, _oneHour: hours,
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `BARS_SECTION_ERROR: ${err?.message || err}`, tenMinute: [], thirtyMinute: [], oneHour: [], _closed10m: [], _oneHour: [] };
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
// Each candidate event has a stable `id` and `time` = the moment it became OBSERVABLE
// (a pivot at its confirming bar's close, a closed-bar touch at that bar's close, a count
// break at the close of the breaching 5m bar). Timeless items (owner anchors, owner-seeded
// touches) have time = null and are only reported by the id cursor, as "first seen".
const eventHash = id => createHash("sha256").update(id).digest().subarray(0, 4);
const CLOSED_BAR_TYPES = new Set(["ES_10M_COMPLETED_OHLC"]);
const LIVE_PRICE_TYPES = new Set(["ES_CURRENT_PRICE"]);
function candidateEvents({ scanner, fib, engine18, closed10m, owner, transitions, amd }) {
  const out = [];
  // Strategies S1 AMD cycle events: observable at the close of the bar that caused them (stable ids from the detector).
  for (const e of arr(amd?._events)) if (AMD_EVENT_TYPES.includes(e.type) && Number.isFinite(e.ms)) out.push({ ...e });
  // A11 owner-count transitions: invalidation + proposal are observable at the kill bar's close;
  // a confirmation (rule CONFIRMED in owner-anchors.json) is timeless (first seen by the read).
  for (const t of arr(transitions?.transitions)) {
    const ms = Date.parse(t?.invalidation?.observedAtUtc);
    if (typeof t?.id !== "string" || !Number.isFinite(ms)) continue;
    // A14: an automatic W3-end proposal breaks no count: proposal event only (with the proposed W3 high).
    const w3End = t.kind === "W3_END";
    if (!w3End) out.push({ id: `OWNER_INVALIDATED:${t.id}`, ms, type: "OWNER_COUNT_INVALIDATED", transitionId: t.id, degrees: arr(t.degrees),
      ownerCount: t.ownerCount ?? null, rule: t.invalidation.rule ?? null, closePrice: num(t.invalidation.closePrice), barStart: t.invalidation.barStartUtc ?? null });
    out.push({ id: `TRANSITION_PROPOSED:${t.id}`, ms, type: "TRANSITION_PROPOSED", transitionId: t.id, degrees: arr(t.degrees),
      transitionState: "PROPOSED_PENDING_OWNER", alternate: t.alternate?.label ?? null, w2Low: num(t.alternate?.w2Low?.price),
      ...(w3End ? { kind: "W3_END", w3High: num(t.alternate?.w3High?.price), rule: t.invalidation?.rule ?? null } : {}) });
  }
  const confirmedIds = new Set();
  for (const [degree, d] of Object.entries(transitions?.degrees ?? {})) {
    if (d?.transitionState !== "CONFIRMED" || typeof d.transitionId !== "string" || confirmedIds.has(d.transitionId)) continue;
    confirmedIds.add(d.transitionId);
    out.push({ id: `TRANSITION_CONFIRMED:${d.transitionId}`, ms: null, type: "TRANSITION_CONFIRMED", timeBasis: "FIRST_SEEN_BY_READ",
      transitionId: d.transitionId, ruleId: d.ruleId ?? null, confirmedOn: d.confirmedOn ?? null, degree });
  }
  for (const p of arr(scanner?.pivots)) {
    const ms = Date.parse(p.confirmedAt);
    if (Number.isFinite(ms)) out.push({ id: `PIVOT:${scanner.degree}:${p.type}:${p.price}:${p.time}`, ms, type: "NEW_CONFIRMED_PIVOT",
      degree: scanner.degree ?? null, pivot: { type: p.type, price: p.price, timeAz: p.timeAz } });
  }
  for (const degree of ["micro", "submicro", "intermediate"]) {
    for (const l of [...arr(fib?.[degree]?.levels), ...arr(fib?.[degree]?.retracementLevels)]) {
      if (l.status !== "TOUCHED") continue;
      const at = Date.parse(l.touchedAt);
      const closedBar = CLOSED_BAR_TYPES.has(l.touchEvidenceType), live = LIVE_PRICE_TYPES.has(l.touchEvidenceType);
      // Closed-bar touches: touchedAt is the bar START; observable at the bar close (+10m).
      const ms = Number.isFinite(at) ? (closedBar ? at + 600000 : at) : null;
      out.push({ id: `FIB:${degree}:${l.key}:${l.price}`, ms, type: "FIB_LEVEL_TOUCHED", degree, key: l.key, price: l.price,
        source: closedBar ? "CLOSED_BAR" : live ? "LIVE_PRICE" : l.touchEvidenceType === "OWNER_CHART_OBSERVATION" ? "OWNER_OBSERVATION" : l.touchEvidenceType === "OWNER_W2_LOW_ANCHOR" ? "OWNER_W2_LOW_ANCHOR" : "OTHER",
        ...(l.touchPhase ? { touchPhase: l.touchPhase } : {}),
        touchEvidenceType: l.touchEvidenceType, ...(closedBar && Number.isFinite(at) ? { barStart: iso(at) } : {}) });
    }
  }
  // Count breaks: the scanner's own breaching 5m bar (A10 scanner stamp). Fallback for older
  // snapshots: the first closed 10m bar that ENDS after the pivot's 5m bar ends.
  const lastPivotMs = Date.parse(arr(scanner?.pivots).at(-1)?.time);
  const pivotBarEndMs = lastPivotMs + (num(scanner?.barSeconds) ?? 300) * 1000;
  for (const c of arr(scanner?.priceInvalidated)) {
    const obs = Date.parse(c.breachObservedAt);
    let ms = Number.isFinite(obs) ? obs : null, timeBasis = "SCANNER_BREACH_BAR_CLOSE";
    if (ms === null && c.invalidationPrice !== null && Number.isFinite(lastPivotMs)) {
      const hit = arr(closed10m).find(b => b.t + 600000 > pivotBarEndMs && (c.side === "BELOW" ? b.l < c.invalidationPrice : c.side === "ABOVE" ? b.h > c.invalidationPrice : false));
      if (hit) { ms = hit.t + 600000; timeBasis = "FIRST_CLOSED_10M_BAR_THROUGH_PRICE"; }
    }
    out.push({ id: `INVALIDATED:${c.id}`, ms, type: "SCANNER_COUNT_INVALIDATED", countId: c.id, pattern: c.pattern,
      invalidationPrice: c.invalidationPrice, side: c.side, timeBasis: ms === null ? "UNKNOWN_FIRST_SEEN" : timeBasis });
  }
  if (engine18?.status === "OK") {
    const e18 = [];
    for (const l of arr(engine18.waveAnchorLevels)) for (const e of arr(l.events)) {
      const type = E18_EVENT_MAP[e.type], ms = Date.parse(e.time);
      if (type && Number.isFinite(ms)) e18.push({ id: `E18:${l.anchorId}:${e.type}:${e.time}:${e.price}`, ms, type, anchorId: l.anchorId, anchorLabel: l.label, anchorPrice: l.price, eventPrice: e.price });
    }
    out.push(...e18.sort((a, b) => a.ms - b.ms).slice(-MAX_E18_EVENTS));
  }
  for (const a of arr(owner?.anchors)) {
    const content = [a.price, a.dateAz, a.timeAz, a.status, a.basis].join("|");
    out.push({ id: `ANCHOR:${a.id}:${content}`, ms: null, type: "OWNER_ANCHOR_CHANGED", timeBasis: "FIRST_SEEN_BY_READ",
      anchorId: a.id, cardRole: a.cardRole, price: a.price, dateAz: a.dateAz, timeAz: a.timeAz, status: a.status });
  }
  for (const e of out) e.hash = eventHash(e.id);
  return out;
}

// Cursor token (v2): base64url( [version=2][uint32 asOf sec][uint32 floor sec]
//   then per id already delivered or baselined: [4-byte id hash][uint16 minutes since last present] ).
// - Carry-forward: an id missing from this snapshot (e.g. the scanner section was UNAVAILABLE)
//   stays in the token for up to CARRY_MAX_MINUTES, so it is not re-delivered when it comes back.
// - Size cap: the token never exceeds MAX_CURSOR_CHARS. When ids must be dropped, the oldest go
//   first and `floor` rises to their latest possible event time; unseen events at or before the
//   floor are baselined, never re-delivered (an event's time is <= the last asOf it was present at).
// - Expiry: a timed id absent > CARRY_MAX_MINUTES is older than LATE_WINDOW when it returns, so it
//   is baselined. Only an untimed item (owner anchor, owner-observed touch) absent > 48 h can repeat.
const CURSOR_VERSION = 2;
export const MAX_CURSOR_CHARS = 4096;
export const CARRY_MAX_MINUTES = 48 * 60;
const HEADER_BYTES = 9, ENTRY_BYTES = 6;
export const MAX_CURSOR_ENTRIES = Math.floor((Math.floor(MAX_CURSOR_CHARS * 3 / 4) - HEADER_BYTES) / ENTRY_BYTES);
export function encodeCursor(asOfMs, entries, floorMs = 0) {
  const list = entries.slice(0, MAX_CURSOR_ENTRIES);
  const buf = Buffer.alloc(HEADER_BYTES + list.length * ENTRY_BYTES);
  buf.writeUInt8(CURSOR_VERSION, 0);
  buf.writeUInt32BE(Math.max(0, Math.floor(asOfMs / 1000)) >>> 0, 1);
  buf.writeUInt32BE(Math.max(0, Math.floor((floorMs || 0) / 1000)) >>> 0, 5);
  list.forEach((e, i) => {
    Buffer.from(e.hash, "hex").copy(buf, HEADER_BYTES + i * ENTRY_BYTES);
    buf.writeUInt16BE(Math.min(65535, Math.max(0, Math.round(e.absentMin || 0))), HEADER_BYTES + i * ENTRY_BYTES + 4);
  });
  return buf.toString("base64url");
}
export function decodeCursor(token) {
  if (typeof token !== "string" || !token || token.length > MAX_CURSOR_CHARS || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const buf = Buffer.from(token, "base64url");
  if (buf.length < HEADER_BYTES || (buf.length - HEADER_BYTES) % ENTRY_BYTES !== 0 || buf.readUInt8(0) !== CURSOR_VERSION) return null;
  const seen = new Map();
  for (let i = HEADER_BYTES; i < buf.length; i += ENTRY_BYTES) seen.set(buf.subarray(i, i + 4).toString("hex"), buf.readUInt16BE(i + 4));
  return { asOfMs: buf.readUInt32BE(1) * 1000, floorMs: buf.readUInt32BE(5) * 1000, seen };
}
// Strict ISO-8601 with Z or offset; impossible dates/times (2026-02-31, 25:00) are rejected by round trip.
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|([+-])(\d{2}):(\d{2}))$/;
export function parseStrictIso(v) {
  const m = typeof v === "string" ? ISO_RE.exec(v) : null;
  if (!m) return NaN;
  const [y, mo, d, h, mi, s = "0"] = m.slice(1, 7).map(Number);
  const d0 = new Date(Date.UTC(y, mo - 1, d));
  if (d0.getUTCFullYear() !== y || d0.getUTCMonth() !== mo - 1 || d0.getUTCDate() !== d) return NaN;
  if (h > 23 || mi > 59 || s > 59) return NaN;
  if (m[8] && (Number(m[9]) > 14 || Number(m[10]) > 59)) return NaN;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : NaN;
}

// Build the next token: present ids first (untimed, then newest timed), then carried ids
// (most recently present first). Overflow drops from the end and raises the floor.
function nextCursorToken(asOfMs, present, cursor) {
  const presentHashes = new Set(present.map(e => e.hash));
  const elapsedMin = cursor ? Math.max(0, (asOfMs - cursor.asOfMs) / 60000) : 0;
  const carried = [];
  if (cursor) for (const [hash, absent] of cursor.seen) {
    if (presentHashes.has(hash)) continue;
    const absentMin = absent + elapsedMin;
    if (absentMin <= CARRY_MAX_MINUTES) carried.push({ hash, absentMin, lastPresentMs: asOfMs - absentMin * 60000 });
  }
  const ordered = [
    ...present.filter(e => e.ms === null),
    ...present.filter(e => e.ms !== null).sort((a, b) => b.ms - a.ms),
    ...carried.sort((a, b) => a.absentMin - b.absentMin),
  ].map(e => ({ hash: e.hash, absentMin: e.absentMin ?? 0, floorIfDropped: e.lastPresentMs ?? e.ms ?? null }));
  let floorMs = cursor?.floorMs ?? 0;
  const dropped = ordered.slice(MAX_CURSOR_ENTRIES);
  for (const e of dropped) if (Number.isFinite(e.floorIfDropped)) floorMs = Math.max(floorMs, e.floorIfDropped);
  return { token: encodeCursor(asOfMs, ordered.slice(0, MAX_CURSOR_ENTRIES), floorMs), droppedIds: dropped.length, floorMs };
}

// Exactly-once selection.
// - cursor mode: deliver every current candidate whose id is not in the cursor (late-observed
//   events included), oldest first. Unseen events older than the cursor floor, or observable more
//   than LATE_WINDOW before the cursor's asOf, are baselined (protects against a flood after an outage).
// - first read (no/invalid cursor): deliver timed events in (since, asOf]; everything else is the baseline.
// Capped at `limit`; undelivered events stay out of the new cursor (moreAvailable).
export function selectEvents(state, { sinceMs, cursor = null, limit = MAX_EVENTS } = {}) {
  const asOfMs = state.asOfMs;
  const cands = state._candidates.filter(e => e.ms === null || e.ms <= asOfMs).map(e => ({ ...e, hash: e.hash.toString("hex") }));
  const due = [], baseline = [];
  let staleSkipped = 0;
  for (const e of cands) {
    if (cursor) {
      if (cursor.seen.has(e.hash)) baseline.push(e);
      else if (e.ms !== null && (e.ms < cursor.asOfMs - LATE_WINDOW_MS || e.ms <= cursor.floorMs)) { baseline.push(e); staleSkipped++; }
      else due.push(e);
    } else if (e.ms !== null && e.ms > sinceMs) due.push(e);
    else baseline.push(e);
  }
  const key = e => (e.ms === null ? asOfMs : e.ms);
  due.sort((a, b) => key(a) - key(b) || a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
  const delivered = due.slice(0, Math.max(1, limit));
  const moreAvailable = due.length > delivered.length;
  const next = nextCursorToken(asOfMs, [...baseline, ...delivered], cursor);
  const lastTime = delivered.length ? key(delivered.at(-1)) : null;
  return {
    total: due.length, moreAvailable, staleSkipped, nextCursor: next.token, cursorDroppedIds: next.droppedIds, cursorFloorMs: next.floorMs,
    nextSince: moreAvailable ? iso(lastTime) : iso(asOfMs),
    events: delivered.map(({ ms, hash: _h, ...rest }) => ({
      time: ms === null ? iso(asOfMs) : iso(ms), timeAz: ms === null ? azOf(asOfMs) : azOf(ms),
      ...(ms === null ? { timeIsFirstSeen: true } : {}), ...rest,
    })),
  };
}

// ---------- Engine 26 active zone (owner confluence rule, 2026-12-01) ----------
// The live Engine 26 location zone (low / high / midline, contract) from the snapshot, and every
// published Fib level within HIGH_CONFLUENCE_POINTS of the zone midline flagged HIGH_CONFLUENCE.
// Research only: a flag for the wave read, never a trade signal or Engine 6 permission.
export const HIGH_CONFLUENCE_POINTS = 3;
const tick4 = x => Math.round(x * 4) / 4;
function engine26ZoneSection(snapshot, strategyId, fib) {
  try {
    // Same strategy fallback as the contract section.
    const cand = snapshot?.strategies?.[strategyId]?.engine26LocationCandidate
      || snapshot?.strategies?.[STRATEGY_ID]?.engine26LocationCandidate;
    const loc = cand?.location;
    if (!cand || typeof cand !== "object") return { status: "UNAVAILABLE", reason: "ENGINE26_CANDIDATE_NOT_IN_SNAPSHOT" };
    if (!loc || typeof loc !== "object") return { status: "UNAVAILABLE", reason: "ENGINE26_NO_LOCATION_ZONE", candidateStatus: cand.status ?? null };
    const a = num(loc.lo ?? loc.low), b = num(loc.hi ?? loc.high);
    if (a === null || b === null || a <= 0 || b <= 0) return { status: "UNAVAILABLE", reason: "ENGINE26_ZONE_BOUNDS_MISSING", candidateStatus: cand.status ?? null };
    const low = Math.min(a, b), high = Math.max(a, b);
    const givenMid = num(loc.mid ?? loc.midline);
    const midline = givenMid !== null && givenMid >= low && givenMid <= high ? givenMid : tick4((low + high) / 2);
    const code = v => (typeof v === "string" && v ? v.slice(0, 12) : null);
    const confluence = [];
    // HIGH_CONFLUENCE only against an ACTIVE Engine 26 zone (re-review); an inactive zone is shown, not flagged.
    const zoneActive = cand.active === true;
    if (zoneActive) for (const degree of ["micro", "submicro", "intermediate"]) {
      for (const map of ["levels", "retracementLevels", "innerRetrace"]) {
        // innerRetrace (owner 12/03): its levels list; absent on every other card (output unchanged).
        for (const l of arr(map === "innerRetrace" ? fib?.[degree]?.innerRetrace?.levels : fib?.[degree]?.[map])) {
          const price = num(l?.price);
          if (price === null) continue;
          const distance = Math.round(Math.abs(price - midline) * 100) / 100;
          if (distance <= HIGH_CONFLUENCE_POINTS) {
            confluence.push({ degree, map, key: l.key ?? null, ratio: num(l.ratio), price, status: l.status ?? null, distanceToMidline: distance, flag: "HIGH_CONFLUENCE",
              zoneActive, candidateStatus: cand.status ?? null,
              // Sentinel #562 L2: inner-retrace entries say whose pivot they come from.
              ...(map === "innerRetrace" ? { pivotSource: fib?.[degree]?.innerRetrace?.pivotSource === "OWNER" ? "OWNER" : "AUTO" } : {}) });
            l.confluence = "HIGH_CONFLUENCE"; l.distanceToZoneMidline = distance; // on this state's copy only
          }
        }
      }
    }
    return {
      status: "OK", source: "ENGINE26_LOCATION_CANDIDATE",
      active: cand.active === true, candidateStatus: cand.status ?? null,
      zoneId: cand.zoneId ?? null, logicalZoneKey: loc.logicalZoneKey ?? null, type: loc.type ?? null, timeframe: loc.timeframe ?? null,
      low, high, midline, midlineSource: givenMid !== null && givenMid >= low && givenMid <= high ? "ENGINE26_MID" : "COMPUTED_LOW_HIGH_AVERAGE",
      relation: loc.relation ?? null, distancePoints: num(loc.distancePoints),
      contract: { display: code(loc.displayFuturesContractCode), source: code(loc.sourceFuturesContractCode),
        basis: "ENGINE26_LOCATION_CONTRACT", priceSource: loc.priceSource ?? null },
      confluenceRule: { rule: "FIB_WITHIN_POINTS_OF_ZONE_MIDLINE", maxPoints: HIGH_CONFLUENCE_POINTS, flag: "HIGH_CONFLUENCE", owner: "2026-12-01" },
      confluence: confluence.sort((x, y) => x.distanceToMidline - y.distanceToMidline),
      researchOnly: true, noExecution: true, noPermissionCreated: true,
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `ENGINE26_ZONE_ERROR: ${err?.message || err}` };
  }
}

// ---------- Strategies S1: AMD cycle (owner 2026-12-01; research only) ----------
// Runs logic/strategies/amd/detectAmdCyclesV1 on the snapshot's closed 10m bars (about 120 bars, ~20 h)
// as of the snapshot time. Confluence tags use this read's engine26Zone / fibLevels / engine18 (tags only).
// The replay script (jobs/replayAmdCycleV1.js) is the authority for statistics; this is the live view.
function amdSection(closed10m, asOfMs, context, contract) {
  try {
    const bars = arr(closed10m);
    if (!bars.length) return { section: { status: "UNAVAILABLE", reason: "NO_CLOSED_10M_BARS_IN_SNAPSHOT" }, _events: [] };
    // Contract basis for every setup; ranges/setups touching the Dec 11-18 roll window are flagged.
    const r = detectAmdCyclesV1({ bars, asOfMs, context,
      contract: { code: contract?.code ?? null, basis: contract?.basis ?? "UNKNOWN", rollWindows: contract?.rollWindow?.knownWindows ?? ES_ROLL_WINDOWS } });
    const compact = st => ({ id: st.id, direction: st.direction, session: st.session, contract: st.contract, state: st.state, endReason: st.endReason ?? null,
      range: st.range, sweep: st.sweep, fvg: st.fvg, targets: st.targets, retestUtc: st.retestUtc ?? null, expandingUtc: st.expandingUtc ?? null, endUtc: st.endUtc ?? null });
    const c = r.config;
    return {
      section: { status: "OK", schema: r.schema, barsUsed: r.barsUsed, barsWithoutOpen: r.barsWithoutOpen, firstBarUtc: r.firstBarUtc, lastClosedBarUtc: r.lastClosedBarUtc,
        rules: { atrPeriod: c.atrPeriod, minAccumulationBars: c.minAccumulationBars, maxRangeAtr: c.maxRangeAtr, sweepMinTicks: c.sweepMinTicks,
          reclaimMaxBars: c.reclaimMaxBars, displacementBodyAtr: c.displacementBodyAtr, displacementAtrRef: c.displacementAtrRef,
          fvgMaxBarsAfterSweep: c.fvgMaxBarsAfterSweep, setupMaxBars: c.setupMaxBars, zoneTolerancePct: c.zoneTolerancePct,
          confluencePoints: c.confluencePoints, targetRatios: c.targetRatios },
        activeRange: r.activeRange, active: r.active.map(compact), recent: r.setups.filter(s => s.endUtc).slice(-4).map(compact),
        note: "Research and confirmation only: never Engine 6 permission, never a buy or sell instruction. Not calibrated: see docs/strategies/AMD_REPLAY_REPORT.md. Window = the snapshot's closed 10m bars; confluence tags use this read's zone / Fib / Engine 18 (contextAsOfRead).",
        researchOnly: true, noExecution: true, noPermissionCreated: true, noTradeInstruction: true },
      _events: r.events,
    };
  } catch (err) {
    return { section: { status: "UNAVAILABLE", reason: `AMD_ERROR: ${err?.message || err}` }, _events: [] };
  }
}

// ---------- contract ----------
// Known ES roll windows (AZ dates, inclusive). Dec 2026: roll Dec 11, ESZ26 expires Dec 18.
export const ES_ROLL_WINDOWS = Object.freeze([{ from: "2026-12-11", to: "2026-12-18", fromContract: "ESZ26", toContract: "ESH27" }]);
// Contract roll ESZ6 -> ESH7 (Engine 22 Recorder): contract of the bars and of the owner anchors at the
// snapshot time. Bars: the snapshot's own guard when it flagged a mismatch, else the same resolver the
// snapshot used (env override for a live snapshot, the roll schedule otherwise). Anchors: sourceContract of
// the card anchors in force + CURRENT kill rules. Fields are additive; `code` / `basis` keep their meaning.
function rollContracts(cw, ownerAnchors, asOfMs, nowMs = Date.now(), env = process.env) {
  try {
    const roll = ownerAnchors?.contractRoll ?? FALLBACK_CONTRACT_ROLL;
    const g = cw?.ownerContractGuard && typeof cw.ownerContractGuard === "object" ? cw.ownerContractGuard : null;
    const bars = g ? { contract: g.barContract ?? null, basis: g.barContractBasis ?? "SNAPSHOT_GUARD" } : resolveBarContractV1({ roll, evaluationTimeMs: asOfMs, nowMs, env });
    const layer = ownerLayerContractV1({ ownerAnchors, evaluationTimeMs: asOfMs, roll });
    const approved = translationApproved(roll);
    // Owner-approved roll: levels in fromContract + bars in toContract = OK with bar translation (same as contractGuardV1).
    const feedKnown = bars.live !== true || bars.basis === "FEED_ENV_OVERRIDE"; // Sentinel #850 S1 (same rule as contractGuardV1)
    const ok = Boolean(bars.contract) && (bars.contract === layer.contract
      || (approved && feedKnown && Number.isFinite(Date.parse(roll.barFeedSwitchUtc ?? "")) && normalizeEsContract(roll.fromContract) === layer.contract
        && normalizeEsContract(roll.toContract) === bars.contract));
    return {
      barContract: { code: bars.contract ?? null, basis: bars.basis ?? "UNKNOWN", ...(bars.live !== undefined ? { live: bars.live } : {}) },
      anchorContract: { code: layer.contract, status: layer.status, contracts: layer.contracts },
      // Same status as the snapshot's guard (contractGuardV1): anything but a match is CONTRACT_MISMATCH.
      contractGuard: g ? { status: g.status ?? CONTRACT_MISMATCH, touches: g.touches ?? "PAUSED", killRules: g.killRules ?? "PAUSED" }
        : ok && bars.contract !== layer.contract
          // Sentinel #850 S6: owner levels and fibLevels stay in the anchor contract; bars and currentPrice here are raw feed prices.
          ? { status: "OK", barTranslation: { barsContract: bars.contract, levelsContract: layer.contract, levelsPlus: roll.coefficient,
              label: `Engine 22 levels are ${layer.contract} prices; bars and currentPrice are ${bars.contract}. ${bars.contract} = level + ${Number(roll.coefficient).toFixed(2)}.` } }
          : ok ? { status: "OK" } : { status: CONTRACT_MISMATCH, touches: "PAUSED", killRules: "PAUSED" },
      roll: { id: roll.id ?? null, fromContract: roll.fromContract, toContract: roll.toContract,
        displaySwitchUtc: roll.displaySwitchUtc, displaySwitchStatus: roll.displaySwitchStatus,
        coefficientStatus: roll.coefficientStatus, translationEnabled: approved, coefficient: approved ? roll.coefficient : null },
    };
  } catch (err) {
    return { contractGuard: { status: "UNAVAILABLE", reason: `ROLL_ERROR: ${err?.message || err}` } };
  }
}
function contractSection(snapshot, strategyId, asOfMs, roll = {}) {
  const loc = snapshot?.strategies?.[strategyId]?.engine26LocationCandidate?.location
    || snapshot?.strategies?.[STRATEGY_ID]?.engine26LocationCandidate?.location || null;
  const zoneCode = typeof loc?.displayFuturesContractCode === "string" ? loc.displayFuturesContractCode.slice(0, 12) : null;
  const dayAz = azOf(asOfMs)?.slice(0, 10);
  const w = ES_ROLL_WINDOWS.find(x => dayAz && dayAz >= x.from && dayAz <= x.to) || null;
  return {
    root: "ES", code: null, basis: "FRONT_CONTRACT_UNVERIFIED",
    note: "Bars come from the ES front-contract feed; the bar contract code is not carried in the snapshot.",
    zoneContractCrossRef: zoneCode ? {
      code: zoneCode, sourceCode: typeof loc?.sourceFuturesContractCode === "string" ? loc.sourceFuturesContractCode.slice(0, 12) : null,
      basis: "ENGINE26_LOCATION_CONTRACT", label: "Zone contract (Engine 26 location), not a verified bar-feed contract",
    } : null,
    rollWindow: { inRollWindow: Boolean(w), ...(w ? { window: w } : {}), knownWindows: ES_ROLL_WINDOWS },
    ...roll,
  };
}

// Two-lane cards (owner 12/22): the fixed reader block per laned card (owner + bot: expectedNext, status, wrongIf, ageMin;
// agreesWithOwner) and the disagreement line. Evidence only. Ages / staleness are recomputed at read time (twoLaneReaderViewV1).
function twoLaneSection(cw) {
  const nov = cw?.ownerNov29LowerDegree;
  const degrees = {};
  for (const d of TWO_LANE_DEGREES) {
    const lane = nov?.[d]?.lanes;
    if (lane && typeof lane === "object" && lane.reader) degrees[d] = { reader: lane.reader, disagreement: lane.disagreement?.text ?? null };
  }
  return Object.keys(degrees).length ? { schema: "engine22.twoLaneCards.readers.v1", evidenceOnly: true, noVeto: true, policy: { disagreement: "FLAG_ONLY" },
    readPath: "twoLaneCards.degrees.<degree>.reader (full lanes: currentWavelength.ownerNov29LowerDegree.<degree>.lanes)", degrees } : null;
}
const twoLaneView = (sec, nowMs) => (sec && sec.degrees ? { ...sec, degrees: Object.fromEntries(Object.entries(sec.degrees).map(([d, v]) => [d, { ...v, reader: twoLaneReaderViewV1(v.reader, nowMs) }])) } : sec);

// ---------- state (cacheable per snapshot) ----------
export function extractWaveReadState({ snapshot, ownerAnchors = null, engine18Feed = null, engine18LevelFeed = null, symbol = "ES" } = {}) {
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
    const standDown = snapshot?.strategies?.[strategyId]?.engine22WaveStrategy?.standDown ?? null;
    const fib = fibSection(cw, standDown);
    const bars = barsSection(snapshot, asOfMs);
    const engine18 = engine18Section(engine18Feed);
    const engine26Zone = engine26ZoneSection(snapshot, strategyId, fib);
    const contract = contractSection(snapshot, strategyId, asOfMs, rollContracts(cw, ownerAnchors, asOfMs));
    const amd = amdSection(bars._closed10m, asOfMs, { engine26Zone, fibLevels: fib, engine18 }, contract);
    const { _closed10m, _oneHour, ...barsOut } = bars;
    // #520 Wave Analyst eyes: derived from closed bars and the sections above (no event candidates added).
    const priceAction = priceActionSection({ closed10m: _closed10m, oneHour: _oneHour, engine26Zone, fib, n10: DEFAULT_BARS_10M, n1h: DEFAULT_BARS_1H });
    const engine18Levels = engine18LevelsSection(engine18LevelFeed, asOfMs);
    return {
      status: "OK", asOfMs, asOf: iso(asOfMs), asOfAz: azOf(asOfMs), strategyId,
      currentPrice: num(cw.currentPrice), contract,
      ownerAnchors: owner, scannerShadow: scanner, fibLevels: fib, engine18, engine26Zone, bars: barsOut, amdCycle: amd.section,
      priceAction, engine18Levels,
      countGate: snapshot?.strategies?.[strategyId]?.engine22WaveStrategy?.countGate ?? null,
      standDown,
      countHealth: snapshot?.strategies?.[strategyId]?.engine22WaveStrategy?.countHealth ?? null,
      twoLaneCards: twoLaneSection(cw),
      _candidates: candidateEvents({ scanner, fib, engine18, closed10m: _closed10m, owner, transitions: cw?.ownerTransitions, amd }),
    };
  } catch (err) {
    return { status: "UNAVAILABLE", reason: `EXTRACT_ERROR: ${err?.message || err}` };
  }
}

// #520 eyes (derived views): priceAction, engine18Levels, bars.oneHour. Removing them gives exactly main's body.
const EYE_KEYS = ["priceAction", "engine18Levels"];
function withoutEyes(b) {
  const c = { ...b };
  for (const k of EYE_KEYS) delete c[k];
  if (c.bars && ("oneHour" in c.bars || "oneHourSource" in c.bars)) { const { oneHour, oneHourSource, ...rest } = c.bars; c.bars = rest; }
  return c;
}
function dropEyes(b) {
  for (const k of EYE_KEYS) delete b[k];
  if (b.bars) { delete b.bars.oneHour; delete b.bars.oneHourSource; }
}
// Engine 18 levels nearest the price first (when trimming keeps 10).
function nearestE18(b, n) {
  const p = b.priceAction?.reference?.price ?? b.engine18Levels?.price ?? b.currentPrice ?? null;
  const lv = b.engine18Levels.levels;
  if (typeof p !== "number") return lv.slice(0, n);
  return lv.map((l, i) => [l, i]).sort((x, y) => Math.abs(x[0].level - p) - Math.abs(y[0].level - p) || x[1] - y[1]).slice(0, n).map(x => x[0]);
}

// Shrink a COPY in steps until it fits under MAX_RESPONSE_BYTES (the cached state is never changed).
// Events are never trimmed here: the cursor already accounts for exactly the events returned.
// #520: the eyes never make an existing section trim earlier than on main. AMD trims only when main's body
// (eyes removed) is over the cap; the eyes then shrink, become status stubs, and are removed entirely before
// the bars step, so every later step sees exactly main's body.
function fit(input, cursorEcho) {
  const size = b => Buffer.byteLength(JSON.stringify(b), "utf8");
  const LIMIT = MAX_RESPONSE_BYTES - 200;
  let s = size(input);
  if (s <= LIMIT) { input.sizeBytes = s; return input; }
  const body = structuredClone(input);
  const eyesPresent = b => EYE_KEYS.some(k => k in b) || Boolean(b.bars && "oneHour" in b.bars);
  const stub = { status: "TRIMMED", reason: "RESPONSE_SIZE_CAP" };
  const steps = [
    // Research-only AMD detail goes first (Strategies S1), before any Engine 22 section is trimmed;
    // only when main's body (no eyes) would be trimmed too.
    ["amdCycle", b => { if (b.amdCycle?.status === "OK") { b.amdCycle.recent = (b.amdCycle.recent || []).slice(-2); for (const st of [...(b.amdCycle.active || []), ...b.amdCycle.recent]) if (st.sweep) delete st.sweep.confluence; } },
      b => size(withoutEyes(b)) > LIMIT],
    // #520 eyes: per-bar shapes, swings, 1h bars, Engine 18 levels (10 nearest price), then stubs, then removed.
    ["priceActionBars", b => { if (b.priceAction?.status === "OK") { b.priceAction.bars.tenMinute = b.priceAction.bars.tenMinute.slice(-12); b.priceAction.bars.oneHour = b.priceAction.bars.oneHour.slice(-8); } }, eyesPresent],
    ["priceActionSwings", b => { if (b.priceAction?.status === "OK") for (const k of ["tenMinute", "oneHour"]) { const sw = b.priceAction.swings[k]; sw.swings = sw.swings.slice(-8); } }, eyesPresent],
    ["oneHour", b => { if (Array.isArray(b.bars?.oneHour)) b.bars.oneHour = b.bars.oneHour.slice(-8); }, eyesPresent],
    ["engine18Levels", b => { if (b.engine18Levels?.status === "OK") b.engine18Levels.levels = nearestE18(b, 10); }, eyesPresent],
    ["eyesStub", b => { if ("priceAction" in b) b.priceAction = { ...stub }; if ("engine18Levels" in b) b.engine18Levels = { ...stub }; if (b.bars && "oneHour" in b.bars) b.bars.oneHour = []; }, eyesPresent],
    ["eyesRemoved", dropEyes, eyesPresent],
    ["bars", b => { b.bars.tenMinute = (b.bars.tenMinute || []).slice(-12); b.bars.thirtyMinute = (b.bars.thirtyMinute || []).slice(-8); }],
    ["scannerTargets", b => { for (const c of b.scannerShadow?.validCounts || []) c.targets = (c.targets || []).slice(0, 4); }],
    ["scannerPriceInvalidated", b => { if (b.scannerShadow?.priceInvalidated) b.scannerShadow.priceInvalidated = b.scannerShadow.priceInvalidated.slice(-10); }],
    ["pivots", b => { if (b.scannerShadow?.pivots) b.scannerShadow.pivots = b.scannerShadow.pivots.slice(-10); }],
    ["engine18", b => { if (b.engine18?.status === "OK") { b.engine18.profileNodes = b.engine18.profileNodes.slice(0, 10); b.engine18.mapLines = b.engine18.mapLines.slice(0, 8); } }],
    ["validCounts", b => { if (b.scannerShadow?.validCounts) { b.scannerShadow.validCountsReturned = Math.min(20, b.scannerShadow.validCounts.length); b.scannerShadow.validCounts = b.scannerShadow.validCounts.slice(0, 20); } }],
  ];
  const trimmed = [];
  for (const [name, apply, when] of steps) {
    if (s <= LIMIT) break;
    if (when && !when(body)) continue;
    apply(body); trimmed.push(name); s = size(body);
  }
  body.trimmed = trimmed;
  if (s > LIMIT) return unavailable("RESPONSE_TOO_LARGE", { symbol: body.symbol, asOf: body.asOf, cursor: cursorEcho });
  body.sizeBytes = size(body);
  return body;
}

// For tests: the trimming step on a ready response body.
export const fitWaveReadResponseForTest = (body, cursorEcho = null) => fit(body, cursorEcho);

export function echoCursor({ since = null, cursor = null } = {}) {
  return { since: typeof since === "string" ? since.slice(0, 40) : null, nextSince: typeof since === "string" ? since.slice(0, 40) : null,
    cursor: typeof cursor === "string" ? cursor.slice(0, MAX_CURSOR_CHARS) : null, nextCursor: typeof cursor === "string" ? cursor.slice(0, MAX_CURSOR_CHARS) : null, advanced: false };
}

// Build the response for one request from a (cached) state. Never throws; never mutates state.
export function buildWaveReadInputsResponse(state, { since = null, cursor = null, nowMs = Date.now(), limit = MAX_EVENTS, stale = null } = {}) {
  const echo = echoCursor({ since, cursor });
  try {
    if (!state || state.status !== "OK") {
      return unavailable(state?.reason || "STATE_UNAVAILABLE", { symbol: "ES", ...(state?.asOf ? { asOf: state.asOf } : {}), cursor: echo });
    }
    const notes = [];
    const decoded = cursor == null || cursor === "" ? null : decodeCursor(cursor);
    if (cursor != null && cursor !== "" && !decoded) notes.push("INVALID_CURSOR_TREATED_AS_FIRST_READ");
    let sinceMs = parseStrictIso(since);
    if (!decoded) {
      if (since == null || since === "") { sinceMs = state.asOfMs - DEFAULT_SINCE_LOOKBACK_MS; notes.push("SINCE_DEFAULTED_TO_ASOF_MINUS_30M"); }
      else if (!Number.isFinite(sinceMs)) { sinceMs = state.asOfMs - DEFAULT_SINCE_LOOKBACK_MS; notes.push("INVALID_SINCE_DEFAULTED_TO_ASOF_MINUS_30M"); }
    }
    if (decoded && decoded.asOfMs > state.asOfMs) notes.push("CURSOR_NEWER_THAN_SNAPSHOT");
    const ageSec = Number.isFinite(nowMs) ? Math.max(0, Math.round((nowMs - state.asOfMs) / 1000)) : null;
    const attempt = pageLimit => {
      const sel = selectEvents(state, { sinceMs, cursor: decoded, limit: pageLimit });
      return fit({
        schema: WAVE_READ_INPUTS_SCHEMA, status: "OK", symbol: "ES",
        asOf: state.asOf, asOfAz: state.asOfAz, snapshotAgeSec: ageSec, strategyId: state.strategyId,
        ...(stale ? { stale: true, staleReason: stale } : {}),
        contract: state.contract, currentPrice: state.currentPrice,
        ownerAnchors: anchorsInUse(state.ownerAnchors), scannerShadow: state.scannerShadow, fibLevels: state.fibLevels,
        engine18: state.engine18, engine26Zone: state.engine26Zone ?? { status: "UNAVAILABLE", reason: "NOT_IN_STATE" }, bars: state.bars,
        amdCycle: state.amdCycle ?? { status: "UNAVAILABLE", reason: "NOT_IN_STATE" },
        priceAction: state.priceAction ?? { status: "UNAVAILABLE", reason: "NOT_IN_STATE" },
        engine18Levels: state.engine18Levels ?? { status: "UNAVAILABLE", reason: "NOT_IN_STATE" },
        // Rule C1 count gate (owner 12/07): as published in the snapshot; UNKNOWN when missing or older than 20 min.
        countGate: countGateViewV1(state.countGate, nowMs),
        // P16 stand-down block (owner 12/10): as published in the snapshot (active, since, reason, emergency, high / low since, nearest lines,
        // next reminder). Missing = not published by this snapshot; readers go by countGate.
        standDown: state.standDown ?? { active: false, reason: "STAND_DOWN_NOT_IN_SNAPSHOT" },
        // E1 count health (owner 12/15): ALIVE / AT_RISK / DEAD per card, separate from the gate.
        countHealth: state.countHealth ?? null,
        // Owner 12/22 two-lane cards (Micro / Submicro): reader blocks, evidence only (only when the snapshot has them).
        ...(state.twoLaneCards ? { twoLaneCards: twoLaneView(state.twoLaneCards, nowMs) } : {}),
        events: sel.events, eventTypes: EVENT_TYPES,
        cursor: {
          mode: decoded ? "CURSOR" : "SINCE",
          since: decoded ? null : iso(sinceMs), until: state.asOf,
          nextCursor: sel.nextCursor, nextSince: sel.nextSince, advanced: true,
          eventCount: sel.events.length, eventTotal: sel.total, moreAvailable: sel.moreAvailable,
          ...(sel.staleSkipped ? { staleSkipped: sel.staleSkipped } : {}),
          ...(sel.cursorFloorMs ? { floor: iso(sel.cursorFloorMs) } : {}),
          ...(sel.cursorDroppedIds ? { droppedIds: sel.cursorDroppedIds } : {}),
          ...(pageLimit < limit ? { pageLimit } : {}),
          ownerAnchorsDigest: state.ownerAnchors?.digest ?? null,
          changed: sel.events.length > 0, ...(notes.length ? { notes } : {}),
        },
        ...SAFETY,
      }, echo);
    };
    // Too large even after trimming: retry with smaller event pages (moreAvailable carries the rest).
    let pageLimit = Math.max(1, limit), out = attempt(pageLimit);
    while (out.reason === "RESPONSE_TOO_LARGE" && pageLimit > 1) { pageLimit = Math.floor(pageLimit / 2); out = attempt(pageLimit); }
    return out;
  } catch (err) {
    return unavailable(`RESPONSE_ERROR: ${err?.message || err}`, { symbol: "ES", cursor: echo });
  }
}
