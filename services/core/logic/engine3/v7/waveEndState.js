// Engine 3 v7 — ENGINE 22 WAVE-END STATE (owner "go" Dec 7 2026 14:30 AZ; switch ENGINE3_V7_WAVE_END_STATE_ENABLED,
// default OFF). Pure, never throws.
// Engine 22 publishes on the Submicro card a `waveEnd` with status CANDIDATE | DEVELOPING | CONFIRMED | KILLED (#642, #662).
// v7 used only completionConfirmed / a CONFIRMED wave end, so on Dec 7 it showed "Submicro C DOWN developing" while Engine 22
// had a CANDIDATE C end at 7,209.50. Read through the shared reader (`readEngine22SubmicroCard`, option waveEndState).
// Rule (generic, both directions):
//   CANDIDATE + its level touched + kill not broken (no completed 10m close beyond it) + published by now
//     = the wave-end siren for the side Engine 22 expects next (the turn after the corrective wave): the same support the
//       R3 A++ path (WAVE_END_REJECTION), the rule 13 raise and the R5/R6 confluence raise get from a CONFIRMED wave end.
//   CONFIRMED = the same (more confidence; the level need not be re-checked).
//   KILLED    = no wave-end support at all, at once (any older wave end is dropped too).
//   DEVELOPING / unknown / not yet published / no publish time = no wave-end support.
// The wave end never makes a call: price proof (defended midline test, held 10m break, ...) is still required exactly as
// before; this only fills the wave-end slot those rules already read.
import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { isCorrectiveWaveEnd } from "./decision.js";

export const WAVE_END_STATE_SHADOW_SCHEMA = "engine3V7.waveEndStateShadow";
const ON = new Set(["yes", "true", "on", "1"]);
export function engine3V7WaveEndStateEnabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_WAVE_END_STATE_ENABLED ?? "").trim().toLowerCase());
}
export function waveEndStateEnabled(args = {}, config = ENGINE3_V7_CONFIG) {
  return args?.waveEndStateEnabled === true || (args?.waveEndStateEnabled === undefined && config?.waveEndState?.enabled === true);
}

const fmtP = (x) => (Number.isFinite(x) ? x.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 }) : "?");
const SIDE_OF_NEXT = { UP: "LONG", DOWN: "SHORT" };
const flip = (d) => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : null);

// The support v7 may take from the wave-end state this cycle. `card` = the shared reader's card read with waveEndState.
export function waveEndSupport({ card = null, bars10m = [], now = null, config = ENGINE3_V7_CONFIG } = {}) {
  const no = (status, reason, extra = {}) => ({ status, usable: false, reason, side: null, ...extra });
  try {
    if (!card?.read) return no("NOT_READ", "SUBMICRO_NOT_READ");
    const ws = card.waveEndState;
    if (!ws) return no("NONE", "NO_WAVE_END_ON_CARD");
    if (!ws.visible) return no(ws.status, ws.status === "NOT_YET_PUBLISHED" ? "WAVE_END_PUBLISHED_AFTER_NOW" : "WAVE_END_NO_PUBLISH_TIME");
    const info = { price: ws.price, wave: ws.wave, level: ws.level, levelPrice: ws.levelPrice, levelTouched: ws.levelTouched, publishedAt: ws.publishedAt,
      knownAtMs: Date.parse(ws.publishedAt), kill: ws.kill, statusChangedAt: ws.statusChangedAt };
    if (ws.status === "KILLED") return no("KILLED", "WAVE_END_KILLED", { ...info, dropAll: true });
    if (ws.status !== "CANDIDATE" && ws.status !== "CONFIRMED") return no(ws.status, ws.status === "DEVELOPING" ? "WAVE_END_DEVELOPING" : "WAVE_END_STATUS_UNKNOWN", info);
    if (!card.corrective || !isCorrectiveWaveEnd(ws.wave ?? card.wave, config)) return no(ws.status, "NOT_A_CORRECTIVE_WAVE_END", info);
    if (card.expectation?.state === "CANCELLED") return no(ws.status, "ENGINE22_EXPECTATION_CANCELLED", info);
    if (!Number.isFinite(ws.price)) return no(ws.status, "WAVE_END_NO_PRICE", info);
    if (ws.status === "CANDIDATE" && !ws.levelTouched) return no(ws.status, "WAVE_END_LEVEL_NOT_TOUCHED", info);
    // Kill: a completed 10m close beyond it since the wave-end bar (Engine 22 may not have re-published yet).
    if (ws.kill && Number.isFinite(ws.kill.price)) {
      const from = Date.parse(ws.touchedAt ?? "") - 10 * 60000;
      const hit = (bars10m ?? []).find((b) => b.closeTimeMs <= now && (!Number.isFinite(from) || b.startMs >= from)
        && (ws.kill.when === "CLOSE_ABOVE" ? b.close > ws.kill.price : b.close < ws.kill.price));
      if (hit) return no(ws.status, "WAVE_END_KILL_BROKEN_10M_CLOSE", { ...info, dropAll: true, killBrokenAt: new Date(hit.closeTimeMs).toISOString() });
    }
    const nextDir = flip(card.direction);
    const side = SIDE_OF_NEXT[nextDir] ?? null;
    if (!side) return no(ws.status, "NO_EXPECTED_NEXT_DIRECTION", info);
    return { status: ws.status, usable: true, reason: ws.status === "CONFIRMED" ? "WAVE_END_CONFIRMED" : "WAVE_END_CANDIDATE_LEVEL_TOUCHED", side, nextDirection: nextDir,
      confidence: ws.status === "CONFIRMED" ? "HIGH" : "NORMAL", ...info };
  } catch {
    return no("ERROR", "WAVE_END_STATE_ERROR_IGNORED");
  }
}

// The normalized Engine 22 context (rule 13 / R3 A++ path) with the wave-end slot filled from the state (switch ON).
export function applyToEngine22(engine22, s) {
  if (!engine22 || !s) return engine22;
  if (s.dropAll) return { ...engine22, waveEnd: null, expectedNextDirection: null, flags: [...(engine22.flags ?? []), "WAVE_END_KILLED"] };
  if (!s.usable) return engine22;
  const cur = engine22.waveEnd;
  if (cur && cur.publishTimeKnown && Number.isFinite(cur.atMs) && cur.atMs > s.knownAtMs) return engine22; // a newer wave end already there
  return { ...engine22, available: true, reason: engine22.available ? engine22.reason : "ENGINE22_WAVE_END_STATE",
    phase: engine22.phase === "UNKNOWN" ? "CORRECTION" : engine22.phase,
    waveEnd: { price: s.price, wave: s.wave ?? "C", atMs: s.knownAtMs, publishTimeKnown: true, knownAtSource: "ENGINE22_WAVE_END_STATE", status: s.status, level: s.level ?? null },
    expectedNextDirection: s.nextDirection };
}

// The Submicro card as the R5 / R6 grade rules read it: a usable wave-end state counts like a CONFIRMED wave end
// (`aPlusPlusEligible`, still lowered when published after the call's confirming bar); KILLED never.
export function applyToCard(card, s) {
  if (!card?.read || !card.waveEnd || !s) return card;
  if (s.dropAll) return { ...card, waveEnd: { ...card.waveEnd, aPlusPlusEligible: false, eligibleBy: "WAVE_END_KILLED" } };
  if (!s.usable) return card;
  return { ...card, waveEnd: { ...card.waveEnd, aPlusPlusEligible: true, eligibleBy: `WAVE_END_STATE_${s.status}`, publishedAt: s.publishedAt } };
}

// "What Engine 3 looked at" Submicro words, e.g. "wave end CANDIDATE at 7,188 (C 2.0)".
export function waveEndText(card, s) {
  const ws = card?.waveEndState;
  if (!ws) return null;
  if (!ws.visible) return null;
  const head = `wave end ${ws.status}${Number.isFinite(ws.price) ? ` at ${fmtP(ws.price)}` : ""}${ws.level ? ` (${ws.level})` : ""}`;
  const tail = s?.usable ? `: ${s.side} siren (price must still confirm)` : s?.reason === "WAVE_END_LEVEL_NOT_TOUCHED" ? ": level not touched, no support"
    : s?.dropAll ? ": wave-end support dropped" : "";
  return `${head}${tail}`;
}
