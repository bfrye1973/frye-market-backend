// Engine 22 E1 (owner 12/15 11:29 AZ, WAVE_RULES §E): count health is its own signal, separate from trade permission.
// One function decides, for every degree card, ALIVE / AT_RISK / DEAD from what the card itself publishes. Owner contact (E6:
// P16 reminders, the DEAD alarm) is driven by this, never by the count gate (12/15: the gate said OK because the owner removed the
// stop line, the Minute / Micro / Submicro cards said COUNT DEAD, and nothing reminded the owner).
// Pure, never throws. No price, wave or degree is hard-coded: only the card's own fields. Research only: no buy / sell.
export const COUNT_HEALTH_SCHEMA = "engine22.countHealth.v1";
export const HEALTH = Object.freeze({ALIVE: "ALIVE", AT_RISK: "AT_RISK", DEAD: "DEAD"});
export const DEFAULT_AT_RISK_PTS = 5;
const isObj = x => x !== null && typeof x === "object" && !Array.isArray(x);
const fin = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const txt = c => [c?.status, c?.stage, c?.headline, c?.expectedNext?.after].map(v => String(v ?? "")).join(" | ");
// A replaced card (superseded / redirecting) is not a live count.
export const cardReplacedV1 = c => Boolean(c?.supersededBy || c?.readerRedirect || /SUPERSEDED/i.test(`${c?.stage ?? ""} ${c?.status ?? ""}`));
const DEAD_TEXT = /COUNT[ _]DEAD|COUNT[ _]VOID|\bVOID\b|KILLED_|\bINVALIDATED\b|OWNER TO RECOUNT|OWNER RECOUNTS|RECOUNT PENDING/i;

/** {state, reasons[], line} for one card. currentPrice (optional) in the card's rule frame (E2) for AT_RISK. */
export function cardHealthV1(card, {currentPrice = null, atRiskPts = DEFAULT_AT_RISK_PTS} = {}) {
  try {
    if (!isObj(card) || cardReplacedV1(card)) return {state: null, reasons: [], line: null};
    const r = [];
    if (card.countDead) r.push(`COUNT_DEAD:${card.countDead.reason ?? "?"}`);
    // A void the owner answered in advance (12/11 06:43 AZ: the small A-B-C is void, the parent wave keeps running — watch for a new low)
    // is AT_RISK, not DEAD: the count above it stands and nothing waits for the owner.
    const preset = card.countVoid?.ownerPreset === "PARENT_STILL_RUNNING";
    if (card.countVoid && !preset) r.push(`COUNT_VOID:${card.countVoid.reason ?? card.countVoid.label ?? "?"}`);
    if (/INVALIDATED|RECOUNT/i.test(String(card.ownerCountStatus ?? "")) || card.confirmedAlternate?.recountPending === true) r.push("OWNER_RECOUNT_PENDING");
    if (card.waveEnd?.status === "KILLED") r.push("WAVE_END_KILLED");
    const kr = card.killRule;
    if (isObj(kr) && kr.firedAtUtc && kr.ownerRemoved !== true) r.push("KILL_RULE_FIRED");
    if (!r.length && !preset && DEAD_TEXT.test(txt(card))) r.push("CARD_SAYS_DEAD");
    const line = fin(card.countDead?.line) ?? fin(card.hardLimit?.price) ?? fin(card.mustHold?.price) ?? null;
    if (r.length) return {state: HEALTH.DEAD, reasons: r, line};
    if (preset) return {state: HEALTH.AT_RISK, reasons: [`VOID_PARENT_STILL_RUNNING:${card.countVoid.reason ?? "?"}`], line: null};
    const px = fin(currentPrice), pts = fin(atRiskPts) ?? DEFAULT_AT_RISK_PTS;
    const lim = [fin(card.hardLimit?.price), fin(card.mustHold?.price)].filter(x => x !== null);
    const near = px === null ? null : lim.find(l => Math.abs(px - l) <= pts);
    if (near !== undefined && near !== null) return {state: HEALTH.AT_RISK, reasons: [`WITHIN_${pts}_PTS_OF_${near}`], line: near};
    if (card.waveEndProposal?.open === true) return {state: HEALTH.AT_RISK, reasons: ["WAVE_END_PROPOSAL_OPEN"], line: null};
    return {state: HEALTH.ALIVE, reasons: [], line: null};
  } catch { return {state: null, reasons: [], line: null}; }
}

/** Health of every live card: {schema, principle, byDegree, dead[], atRisk[]} (degrees in the given order). */
export function countHealthV1(cards, {degrees = null, currentPrice = null, atRiskPts = DEFAULT_AT_RISK_PTS, evaluationTimeMs = null} = {}) {
  const byDegree = {}, dead = [], atRisk = [];
  const list = Array.isArray(degrees) ? degrees : Object.keys(isObj(cards) ? cards : {});
  for (const d of list) {
    const h = cardHealthV1(cards?.[d], {currentPrice, atRiskPts});
    if (!h.state) continue;
    byDegree[d] = h;
    if (h.state === HEALTH.DEAD) dead.push(d); else if (h.state === HEALTH.AT_RISK) atRisk.push(d);
  }
  return {schema: COUNT_HEALTH_SCHEMA, principle: "E1", evaluatedAtUtc: Number.isFinite(evaluationTimeMs) ? new Date(evaluationTimeMs).toISOString() : null,
    byDegree, dead, atRisk, separateFromGate: true, researchOnly: true, noExecution: true, noPermissionCreated: true};
}
