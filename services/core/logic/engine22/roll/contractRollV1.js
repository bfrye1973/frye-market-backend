// Engine 22 Recorder: ES contract roll ESZ6 -> ESH7 (Dec 11-18 2026). Research only.
//
// Policy (Engine 11 rollover proposal, owner decision D4, relayed by the Engine 22 lead):
//   - Owner anchors keep their ORIGINAL prices and carry `sourceContract` (owner-anchors.json).
//   - Current-degree cards (Micro, Submicro) may show a DISPLAY translation of those prices
//     (anchor + roll coefficient), labelled "translated from ESZ6 by +X.XX". `price` fields never change.
//   - Historical degrees (Primary, Intermediate, Minor) are never translated.
//   - Touches and kill rules never compare prices of one contract with bars of another: they pause and
//     the output says CONTRACT_MISMATCH. Exception (owner-approved roll, P10.8 as amended): with the coefficient and
//     switch approved, a known toContract feed (live: env override) and owner levels in fromContract, the layer runs on
//     the bars that started after barFeedSwitchUtc, shifted back by the coefficient (guard OK + barTranslation).
// The roll config lives in owner-anchors.json `contractRoll`. Translation is OFF until the owner approves
// the coefficient (coefficientStatus OWNER_APPROVED) and the switch time (displaySwitchStatus OWNER_APPROVED)
// and sets translationEnabled. No shared ESZ6 -> ESH7 roll table exists in the repo: the Engine 26 manual
// zone adapter's ES_ROLL_ADJUSTMENT_POINTS is the ESU26 -> ESZ26 spread for owner zones and is NOT used here.
//
// Bar contract: /api/v1/futures/ohlc returns bars without a contract code. Its resolver uses the env
// override (ES_CONTRACT_OVERRIDE / FUTURES_ES_CONTRACT_OVERRIDE) when set, else the nearest-settlement
// contract. A switch replaces the WHOLE bar window (earlier bars too), so the contract is a property of
// the feed at the evaluation time, not of each bar's timestamp.
//   live evaluation + env override -> that contract (FEED_ENV_OVERRIDE)
//   otherwise -> fromContract until barFeedSwitchUtc (recorded) or the fromContract last trade, then
//                toContract (FEED_SCHEDULE_INFERRED). Replay therefore never depends on today's env.
export const CONTRACT_ROLL_SCHEMA = "engine22.contractRoll.v1";
export const CONTRACT_MISMATCH = "CONTRACT_MISMATCH";
export const ROLL_LIVE_WINDOW_MS = 30 * 60000; // same window as the transition alerts
export const ES_QUARTER_MONTHS = "HMUZ";
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{3})?)?Z$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isoMs = s => (typeof s === "string" && ISO_UTC_RE.test(s) ? Date.parse(s) : NaN);
const isText = v => typeof v === "string" && v.trim().length > 0;
export const ROLL_STATUSES = ["PENDING_OWNER", "OWNER_APPROVED"];
export const MAX_ABS_COEFFICIENT = 250; // sanity bound (ES quarterly spreads are tens of points)

// "ESZ6", "ESZ26", "/ESZ26", "esz6" -> "ESZ6". Only ES quarterly contracts. Two-digit years must be 2020s
// ("ESZ16" -> null). Micro E-mini codes map to the same ES month (MESZ26 -> ESZ6, MESH7 -> ESH7): same
// index, same price levels. Anything else -> null.
export function normalizeEsContract(code) {
  const s = String(code ?? "").trim().toUpperCase().replace(/^\//, "").split(":")[0];
  const m = /^M?ES([HMUZ])(\d|2\d)$/.exec(s);
  return m ? `ES${m[1]}${m[2].slice(-1)}` : null;
}

// Built-in roll config (identical to the file; used when the anchor file falls back).
// Owner cards the roll display / guard cover (Subminute from the owner 12/08 15:03 AZ card, Sentinel #701).
export const CONTRACT_ROLL_DEGREES = Object.freeze(["micro", "submicro", "subminute", "minute"]);
export const FALLBACK_CONTRACT_ROLL = Object.freeze({
  id: "es-roll-esz6-esh7-202612",
  fromContract: "ESZ6", toContract: "ESH7",
  rollWindowAz: Object.freeze({from: "2026-12-11", to: "2026-12-18"}),
  displaySwitchUtc: "2026-12-13T23:00:00Z",
  displaySwitchStatus: "PENDING_OWNER",
  fromContractLastTradeUtc: "2026-12-18T14:30:00Z",
  barFeedSwitchUtc: null,
  coefficient: null, coefficientStatus: "PENDING_OWNER", coefficientSource: null, coefficientApprovedOn: null,
  translationEnabled: false,
  translateDegrees: Object.freeze(["micro", "submicro", "subminute"]),
});

// Fail-closed validation of the `contractRoll` block. Returns error codes (empty = valid).
export function validateContractRoll(r) {
  const e = [];
  if (!r || typeof r !== "object" || Array.isArray(r)) return ["CONTRACT_ROLL_MISSING"];
  if (!isText(r.id)) e.push("CONTRACT_ROLL_ID_MISSING");
  const from = normalizeEsContract(r.fromContract), to = normalizeEsContract(r.toContract);
  if (!from || from !== r.fromContract) e.push("CONTRACT_ROLL_FROM_INVALID");
  if (!to || to !== r.toContract) e.push("CONTRACT_ROLL_TO_INVALID");
  if (from && to && from === to) e.push("CONTRACT_ROLL_SAME_CONTRACT");
  const w = r.rollWindowAz;
  if (!w || !DATE_RE.test(w.from ?? "") || !DATE_RE.test(w.to ?? "") || !(w.from <= w.to)) e.push("CONTRACT_ROLL_WINDOW_INVALID");
  const sw = isoMs(r.displaySwitchUtc), last = isoMs(r.fromContractLastTradeUtc);
  if (!Number.isFinite(sw)) e.push("CONTRACT_ROLL_DISPLAY_SWITCH_INVALID");
  if (!Number.isFinite(last)) e.push("CONTRACT_ROLL_LAST_TRADE_INVALID");
  if (Number.isFinite(sw) && Number.isFinite(last) && !(sw < last)) e.push("CONTRACT_ROLL_DISPLAY_SWITCH_AFTER_LAST_TRADE");
  if (r.barFeedSwitchUtc !== null && r.barFeedSwitchUtc !== undefined) {
    const fs = isoMs(r.barFeedSwitchUtc);
    if (!Number.isFinite(fs)) e.push("CONTRACT_ROLL_BAR_FEED_SWITCH_INVALID");
    else if (Number.isFinite(last) && fs > last + 7 * 86400000) e.push("CONTRACT_ROLL_BAR_FEED_SWITCH_TOO_LATE");
  }
  if (!ROLL_STATUSES.includes(r.displaySwitchStatus)) e.push("CONTRACT_ROLL_SWITCH_STATUS_INVALID");
  if (!ROLL_STATUSES.includes(r.coefficientStatus)) e.push("CONTRACT_ROLL_COEFFICIENT_STATUS_INVALID");
  const c = r.coefficient;
  if (c !== null && !(typeof c === "number" && Number.isFinite(c) && Number.isInteger(c * 4) && Math.abs(c) <= MAX_ABS_COEFFICIENT)) e.push("CONTRACT_ROLL_COEFFICIENT_INVALID");
  if (typeof r.translationEnabled !== "boolean") e.push("CONTRACT_ROLL_TRANSLATION_FLAG_INVALID");
  if (r.ownerChartNumbers !== undefined && typeof r.ownerChartNumbers !== "boolean") e.push("CONTRACT_ROLL_CHART_NUMBERS_FLAG_INVALID");
  if (r.ownerChartNumbers === true && r.translationEnabled === true) e.push("CONTRACT_ROLL_CHART_NUMBERS_WITH_TRANSLATION");
  if (!Array.isArray(r.translateDegrees) || r.translateDegrees.some(d => !CONTRACT_ROLL_DEGREES.includes(d))) e.push("CONTRACT_ROLL_DEGREES_INVALID");
  // An approved coefficient needs its number, its source and the approval date.
  if (r.coefficientStatus === "OWNER_APPROVED" && (typeof c !== "number" || !isText(r.coefficientSource) || !DATE_RE.test(r.coefficientApprovedOn ?? "")))
    e.push("CONTRACT_ROLL_COEFFICIENT_APPROVAL_INCOMPLETE");
  // Translation ON only with both owner approvals.
  if (r.translationEnabled === true && (r.coefficientStatus !== "OWNER_APPROVED" || r.displaySwitchStatus !== "OWNER_APPROVED"))
    e.push("CONTRACT_ROLL_TRANSLATION_ENABLED_WITHOUT_OWNER_APPROVAL");
  return e;
}

export function translationApproved(roll) {
  return roll?.translationEnabled === true && roll.coefficientStatus === "OWNER_APPROVED" && roll.displaySwitchStatus === "OWNER_APPROVED"
    && typeof roll.coefficient === "number" && Number.isInteger(roll.coefficient * 4);
}

// Contract of the ES bar feed at evaluation time t (see header). Never throws.
export function resolveBarContractV1({roll = FALLBACK_CONTRACT_ROLL, evaluationTimeMs = null, nowMs = Date.now(), env = process.env} = {}) {
  const t = Number(evaluationTimeMs);
  if (!Number.isFinite(t) || !roll) return {contract: null, basis: "UNKNOWN", reason: "NO_EVALUATION_TIME_OR_ROLL"};
  const live = Number.isFinite(nowMs) && Math.abs(nowMs - t) <= ROLL_LIVE_WINDOW_MS;
  const rawOverride = env?.ES_CONTRACT_OVERRIDE || env?.FUTURES_ES_CONTRACT_OVERRIDE || "";
  const switchMs = isoMs(roll.barFeedSwitchUtc ?? roll.fromContractLastTradeUtc);
  const scheduled = Number.isFinite(switchMs) && t >= switchMs ? roll.toContract : roll.fromContract;
  if (live && String(rawOverride).trim()) {
    const c = normalizeEsContract(rawOverride);
    if (!c) return {contract: null, basis: "FEED_ENV_OVERRIDE_UNRECOGNISED", live, scheduledContract: scheduled};
    return {contract: c, basis: "FEED_ENV_OVERRIDE", live, scheduledContract: scheduled, ...(c !== scheduled ? {scheduleDisagrees: true} : {})};
  }
  return {contract: scheduled, basis: "FEED_SCHEDULE_INFERRED", live,
    switchUtc: roll.barFeedSwitchUtc ?? roll.fromContractLastTradeUtc, switchSource: roll.barFeedSwitchUtc ? "RECORDED_BAR_FEED_SWITCH" : "FROM_CONTRACT_LAST_TRADE"};
}

// Contract of the owner prices that touches and kill rules use at t: the card anchors in force (contractsAt)
// plus the CURRENT transition rules (rule.sourceContract, default = roll.fromContract: every rule registered
// before the roll is in ESZ6 prices). One contract -> that contract; several or none -> MIXED / UNKNOWN.
export function ownerLayerContractV1({ownerAnchors, evaluationTimeMs, roll = null} = {}) {
  const r = roll ?? ownerAnchors?.contractRoll ?? FALLBACK_CONTRACT_ROLL;
  const byRole = typeof ownerAnchors?.contractsAt === "function" ? ownerAnchors.contractsAt(evaluationTimeMs) : {};
  const rules = Array.isArray(ownerAnchors?.document?.transitionRules) ? ownerAnchors.document.transitionRules : [];
  const ruleContracts = rules.filter(x => x?.state === "CURRENT").map(x => normalizeEsContract(x.sourceContract ?? r.fromContract));
  const all = [...Object.values(byRole).map(normalizeEsContract), ...ruleContracts];
  const set = [...new Set(all)];
  const contract = set.length === 1 && set[0] ? set[0] : null;
  return {contract, status: contract ? "SINGLE" : set.length ? "MIXED_OR_INVALID" : "UNKNOWN", contracts: set.map(x => x ?? "INVALID"), byRole};
}

// Owner 2026-12-15 (Engine 11 relay, with Engine 1 rule 15 / Frye-Dashboard #332): NO roll translation, now or on any future roll.
// Owner levels are his TradingView chart numbers and stay at the prices he set them on; from the bar-feed switch on they are compared
// directly with the live (front-contract) bars. Only bars that started at/after the switch are used (as under the old translation),
// so pre-switch events stay as stored and are never re-derived. Before the switch nothing changes (same contract).
export const OWNER_CHART_NUMBERS = "OWNER_CHART_NUMBERS";
export function ownerChartNumbersAtV1(roll, evaluationTimeMs) {
  const t = Number(evaluationTimeMs), sw = isoMs(roll?.barFeedSwitchUtc);
  return roll?.ownerChartNumbers === true && roll?.translationEnabled !== true && Number.isFinite(t) && Number.isFinite(sw) && t >= sw;
}
export const OWNER_CHART_NUMBERS_LABEL = "Owner chart numbers: levels stay at the prices the owner set; no roll shift (owner 12/15)";

// Guard for touches and kill rules. OK only when the owner prices and the bars are in the same contract.
export function contractGuardV1({ownerAnchors, evaluationTimeMs, nowMs = Date.now(), env = process.env} = {}) {
  const roll = ownerAnchors?.contractRoll ?? FALLBACK_CONTRACT_ROLL;
  const bars = resolveBarContractV1({roll, evaluationTimeMs, nowMs, env});
  const layer = ownerLayerContractV1({ownerAnchors, evaluationTimeMs, roll});
  if (ownerChartNumbersAtV1(roll, evaluationTimeMs)) {
    const c = bars.contract ?? normalizeEsContract(roll.toContract);
    return {
      status: "OK", priceMode: OWNER_CHART_NUMBERS, barContract: c, barContractBasis: bars.basis, anchorContract: c, anchorContracts: layer.contracts,
      barWindow: {barsFromUtc: roll.barFeedSwitchUtc, rollId: roll.id ?? null}, label: OWNER_CHART_NUMBERS_LABEL,
      researchOnly: true, noExecution: true, noPermissionCreated: true,
    };
  }
  const same = Boolean(bars.contract) && Boolean(layer.contract) && bars.contract === layer.contract;
  // Owner-approved roll (2026-12-13, +63.75): owner levels in fromContract, bars in toContract -> OK with a bar
  // translation. The touch / kill / gate layer compares the owner levels with the bars shifted BACK by the
  // coefficient (bar - coefficient), so every level is still compared in its own contract. Prices never change.
  // Sentinel #850 S1: a live evaluation translates only when the feed contract is KNOWN (env override), never from the schedule
  // guess, so a feed that is still / again on fromContract pauses (CONTRACT_MISMATCH) instead of firing on shifted bars.
  const feedKnown = bars.live !== true || bars.basis === "FEED_ENV_OVERRIDE";
  const switchMs = isoMs(roll.barFeedSwitchUtc);
  const translated = !same && feedKnown && Number.isFinite(switchMs) && Boolean(bars.contract) && Boolean(layer.contract) && translationApproved(roll)
    && normalizeEsContract(roll.fromContract) === layer.contract && normalizeEsContract(roll.toContract) === bars.contract;
  const ok = same || translated;
  return {
    status: ok ? "OK" : CONTRACT_MISMATCH,
    barContract: bars.contract, barContractBasis: bars.basis, anchorContract: layer.contract, anchorContracts: layer.contracts,
    ...(translated ? {barTranslation: {from: bars.contract, to: layer.contract, subtract: roll.coefficient, rollId: roll.id ?? null, barsFromUtc: roll.barFeedSwitchUtc,
      label: `bars ${bars.contract} - ${Number(roll.coefficient).toFixed(2)} = ${layer.contract} prices (owner-approved roll)`}} : {}),
    ...(bars.scheduleDisagrees ? {feedScheduleDisagrees: true, scheduledBarContract: bars.scheduledContract} : {}),
    ...(ok ? {} : {
      touches: "PAUSED", killRules: "PAUSED",
      label: `TOUCHES AND KILL RULES PAUSED: ${CONTRACT_MISMATCH} (owner levels ${layer.contract ?? (layer.contracts.join("+") || "UNKNOWN")}, bars ${bars.contract ?? "UNKNOWN"})`,
      note: "Owner levels are never compared with bars of another contract. Stored touches and kills stay; nothing new fires until the owner re-registers levels in the bar contract.",
    }),
    researchOnly: true, noExecution: true, noPermissionCreated: true,
  };
}

const r2 = x => (x >= 0 ? "+" : "-") + Math.abs(x).toFixed(2);
export const translationLabel = (from, coefficient) => `translated from ${from} by ${r2(coefficient)}`;
const SCALAR_KEYS = ["structuralReference", "earlyWarning", "atOrBelow", "below", "above"];
const tick = x => Math.round(x * 4) / 4;
// Adds displayPrice to every object with a numeric `price` and collects scalar levels. `price` is untouched.
function translateTree(node, c, to, scalars, path) {
  if (Array.isArray(node)) return node.map((x, i) => translateTree(x, c, to, scalars, `${path}[${i}]`));
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "contractRoll" || k === "contractGuard") { out[k] = v; continue; }
    out[k] = translateTree(v, c, to, scalars, path ? `${path}.${k}` : k);
    if (SCALAR_KEYS.includes(k) && typeof v === "number" && Number.isFinite(v)) scalars[path ? `${path}.${k}` : k] = tick(v + c);
  }
  if (typeof node.price === "number" && Number.isFinite(node.price)) { out.displayPrice = tick(node.price + c); out.displayContract = to; }
  return out;
}

// Display layer for the Micro/Submicro/Subminute cards (currentWavelength.ownerNov29LowerDegree). Before the display
// switch it returns the input unchanged (same object: byte-identical output). From the switch on it adds
// `contractRoll` to each current-degree card and, only when the owner approved the translation and the bars
// are in the new contract, `displayPrice` on every level and point. Never throws.
export function applyContractRollDisplayV1({currentWavelength, ownerAnchors, evaluationTimeMs, guard = null, nowMs = Date.now(), env = process.env} = {}) {
  try {
    const roll = ownerAnchors?.contractRoll ?? FALLBACK_CONTRACT_ROLL;
    const t = Number(evaluationTimeMs), sw = isoMs(roll.displaySwitchUtc);
    const nov29 = currentWavelength?.ownerNov29LowerDegree;
    if (!nov29 || typeof nov29 !== "object" || !Number.isFinite(t) || !Number.isFinite(sw) || t < sw) return currentWavelength;
    const g = guard ?? contractGuardV1({ownerAnchors, evaluationTimeMs: t, nowMs, env});
    if (g?.priceMode === OWNER_CHART_NUMBERS) {
      const base = {schema: CONTRACT_ROLL_SCHEMA, rollId: roll.id, status: OWNER_CHART_NUMBERS, fromContract: roll.fromContract, toContract: roll.toContract,
        barContract: g.barContract, barContractBasis: g.barContractBasis, anchorContract: g.anchorContract, coefficient: null, label: OWNER_CHART_NUMBERS_LABEL,
        originalPricesKept: true, displayOnly: true, historicalDegreesTranslated: false, researchOnly: true, noExecution: true, noPermissionCreated: true};
      const root = {...currentWavelength, ownerNov29LowerDegree: {...nov29}};
      for (const d of roll.translateDegrees ?? ["micro", "submicro"]) if (nov29[d] && typeof nov29[d] === "object") root.ownerNov29LowerDegree[d] = {...nov29[d], contractRoll: base};
      return root;
    }
    const approved = translationApproved(roll);
    const from = roll.fromContract, to = roll.toContract;
    const barsRolled = g.barContract === to, levelsFrom = g.anchorContract === from;
    const status = !barsRolled ? "WAITING_FOR_FEED_ROLL" : !levelsFrom ? "NOT_TRANSLATED_LEVELS_NOT_IN_FROM_CONTRACT"
      : approved ? "TRANSLATED" : "NOT_TRANSLATED_COEFFICIENT_PENDING_OWNER";
    const base = {
      schema: CONTRACT_ROLL_SCHEMA, rollId: roll.id, status, fromContract: from, toContract: to,
      displaySwitchUtc: roll.displaySwitchUtc, displaySwitchStatus: roll.displaySwitchStatus,
      barContract: g.barContract, barContractBasis: g.barContractBasis, anchorContract: g.anchorContract,
      coefficient: approved ? roll.coefficient : null, coefficientStatus: roll.coefficientStatus, coefficientSource: approved ? roll.coefficientSource : null,
      label: status === "TRANSLATED" ? translationLabel(from, roll.coefficient)
        : status === "WAITING_FOR_FEED_ROLL" ? `${g.anchorContract ?? from} prices (bar feed still ${g.barContract ?? "UNKNOWN"})`
        : status === "NOT_TRANSLATED_COEFFICIENT_PENDING_OWNER" ? `${from} prices, not translated (roll coefficient pending owner approval)`
        : `${g.anchorContract ?? "UNKNOWN"} prices, not translated`,
      originalPricesKept: true, displayOnly: true, historicalDegreesTranslated: false,
      researchOnly: true, noExecution: true, noPermissionCreated: true,
    };
    const root = {...currentWavelength, ownerNov29LowerDegree: {...nov29}};
    for (const d of roll.translateDegrees ?? ["micro", "submicro"]) {
      const card = nov29[d];
      if (!card || typeof card !== "object") continue;
      if (status !== "TRANSLATED") { root.ownerNov29LowerDegree[d] = {...card, contractRoll: base}; continue; }
      const scalars = {};
      const translated = translateTree(card, roll.coefficient, to, scalars, "");
      root.ownerNov29LowerDegree[d] = {...translated, contractRoll: {...base, displayScalars: scalars}};
    }
    return root;
  } catch (err) {
    console.warn(`[engine22] contract roll display error: ${err?.message || err}`);
    return currentWavelength;
  }
}

// Inputs for the owner touch layer (A8) and the kill-rule layer (A11). Contracts match -> exactly the
// snapshot's inputs (same references). Mismatch -> no bars, no quote, previous quote dropped: nothing new can
// fire, stored touches and kills stay.
// Bar start in ms: numeric time (seconds or ms) / t, or an ISO string. NaN when unknown (bar dropped while translating).
export function barStartMsV1(b) {
  const v = b?.time ?? b?.t ?? b?.startUtc ?? b?.barStartUtc;
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e11 ? v * 1000 : v;
  if (typeof v === "string") { const n = Date.parse(v); return Number.isFinite(n) ? n : NaN; }
  return NaN;
}
// Shifts a bar (or quote) by -k: open/high/low/close and o/h/l/c when numeric. Other fields unchanged.
const BAR_PRICE_KEYS = ["open", "high", "low", "close", "o", "h", "l", "c"];
export function shiftBarV1(bar, k) {
  if (!bar || typeof bar !== "object") return bar;
  const out = {...bar};
  for (const key of BAR_PRICE_KEYS) if (typeof out[key] === "number" && Number.isFinite(out[key])) out[key] = tick(out[key] - k);
  return out;
}
export function ownerLayerInputsV1({guard, barsByTf = {}, currentPrice = null, previousOwnerWavelength = null} = {}) {
  const k = guard?.status === "OK" ? Number(guard?.barTranslation?.subtract) : NaN;
  if (guard?.status === "OK" && Number.isFinite(k) && k !== 0) {
    // Sentinel #850 S3: only bars that STARTED at/after the feed switch are shifted and used. The feed replaced the whole window
    // (Friday too) with toContract bars whose real spread varied; pre-switch events stay as stored, never re-derived.
    const fromMs = Date.parse(guard?.barTranslation?.barsFromUtc ?? "");
    const after = b => { const t = barStartMsV1(b); return Number.isFinite(fromMs) && Number.isFinite(t) && t >= fromMs; };
    const sh = arr => (Array.isArray(arr) ? arr.filter(after).map(b => shiftBarV1(b, k)) : []);
    const q = Number(currentPrice);
    return {
      contractsMatch: true, barTranslation: guard.barTranslation,
      currentPrice: Number.isFinite(q) && currentPrice !== null ? tick(q - k) : null,
      // Sentinel #850 S2: no previous quote as a range end while translating (it may be from before the switch); bars cover sweeps.
      previousOwnerWavelength: previousOwnerWavelength && typeof previousOwnerWavelength === "object" ? {...previousOwnerWavelength, currentPrice: null} : null,
      bars10m: sh(barsByTf?.["10m"]), bars5m: sh(barsByTf?.["5m"]), bars1d: sh(barsByTf?.["1d"] ?? barsByTf?.["1D"]),
    };
  }
  if (guard?.status === "OK" && guard?.priceMode === OWNER_CHART_NUMBERS) {
    // Owner chart numbers (12/15): no shift; same post-switch bar window and no previous quote as the old translation.
    const fromMs = Date.parse(guard?.barWindow?.barsFromUtc ?? "");
    const after = b => { const t = barStartMsV1(b); return Number.isFinite(fromMs) && Number.isFinite(t) && t >= fromMs; };
    const keep = arr => (Array.isArray(arr) ? arr.filter(after) : []);
    return {
      contractsMatch: true, priceMode: OWNER_CHART_NUMBERS, currentPrice,
      previousOwnerWavelength: previousOwnerWavelength && typeof previousOwnerWavelength === "object" ? {...previousOwnerWavelength, currentPrice: null} : null,
      bars10m: keep(barsByTf?.["10m"]), bars5m: keep(barsByTf?.["5m"]), bars1d: keep(barsByTf?.["1d"] ?? barsByTf?.["1D"]),
    };
  }
  if (guard?.status === "OK") return {
    contractsMatch: true, currentPrice, previousOwnerWavelength,
    bars10m: barsByTf?.["10m"] ?? [], bars5m: barsByTf?.["5m"] ?? [], bars1d: barsByTf?.["1d"] ?? barsByTf?.["1D"] ?? [],
  };
  return {
    contractsMatch: false, currentPrice: null,
    previousOwnerWavelength: previousOwnerWavelength && typeof previousOwnerWavelength === "object" ? {...previousOwnerWavelength, currentPrice: null} : null,
    bars10m: [], bars5m: [], bars1d: [],
  };
}

// Marks the Micro/Submicro cards and ownerTransitions when the guard is not OK (fields Engine 6 never reads;
// watchStatus / watching / transitionState are left as computed, so the Engine 6 advisory is byte-identical).
export function markContractGuardV1(currentWavelength, guard) {
  if (!guard || guard.status === "OK" || !currentWavelength || typeof currentWavelength !== "object") return currentWavelength;
  const root = {...currentWavelength};
  if (root.ownerNov29LowerDegree && typeof root.ownerNov29LowerDegree === "object") {
    root.ownerNov29LowerDegree = {...root.ownerNov29LowerDegree, contractGuard: guard};
    for (const d of CONTRACT_ROLL_DEGREES) if (root.ownerNov29LowerDegree[d] && typeof root.ownerNov29LowerDegree[d] === "object")
      root.ownerNov29LowerDegree[d] = {...root.ownerNov29LowerDegree[d], contractGuard: guard};
  }
  if (root.ownerTransitions && typeof root.ownerTransitions === "object") root.ownerTransitions = {...root.ownerTransitions, contractGuard: guard};
  root.ownerContractGuard = guard;
  return root;
}
