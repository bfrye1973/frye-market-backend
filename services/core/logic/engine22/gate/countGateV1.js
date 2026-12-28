// Engine 22: RULE C1 count gate (owner 2026-12-07 08:10 AZ; "build count gate" 16:56 AZ). WAVE_RULES.md P10 (old section 6a).
// One published status for other engines: engine22WaveStrategy.countGate = {status: OK | KILLED | UNKNOWN, ...}.
//   KILLED : a live owner count, at any degree, has a CLOSED 10m bar past its kill line (from that bar's close; never
//            backdated). Stored per count; stays KILLED until the owner sets a new count (new count = new kill line or a
//            later effective time). Price coming back never resets it.
//   UNKNOWN: Engine 22 data missing or stale (no closed 10m bar for COUNT_GATE_STALE_SEC during the Globex session),
//            owner cards missing, owner anchors on the built-in fallback, contract mismatch (kill rules paused), or a
//            live degree without a readable kill line.
//   OK     : none of the above.
// Engine 22 only removes permission (Rule C1.5): every status but OK means "no new trades" to a reader, and a missing
// gate must be read as UNKNOWN. It never creates permission and never says buy or sell. Pure apart from the optional
// store file (applyCountGateV1). Never throws.
// Sentinel #672 fixes: live = active wave and not an explicit finished stage (W5_COMPLETE_*); a kill line is watched from
// the EARLIEST time on the card (armedFromUtc, else proposedFromUtc, before the owner OK: cautious) and every bar that
// CLOSES after it counts (also a bar that started before it); a kill is shown from its bar close but stored permanently
// (and phoned) only COUNT_GATE_KILL_FINAL_SEC after that close; freshness is measured from the last closed bar ever seen
// (kept in the store), so one failed bar fetch is not UNKNOWN; UNKNOWN is phoned only after 2 live runs and 5 min in the
// same episode; an unreadable store is UNKNOWN and is never overwritten.
// Must hold (owner 2026-12-08 07:58 AZ "stop new trades until wave count is fixed"; WAVE_RULES.md P5.5 / P10): a live card's
// `mustHold` line counts like a kill line for the gate: a CLOSED 10m bar past it (or the card's mustHold status BROKEN) = KILLED
// until the owner fixes the count. A wick past it (BREACHED_BY_WICK) never stops trading. It does not change the card's own kill line.
import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {cmeEquityHolidayClosedV1} from "../../calendar/cmeEquityFuturesCalendarV1.js";

export const COUNT_GATE_SCHEMA = "engine22.countGate.v1";
export const COUNT_GATE_STORE_SCHEMA = "engine22.countGateStore.v1";
export const COUNT_GATE_STALE_SEC = 20 * 60; // 2 missed 10m closes
// Subminute (owner 12/08 15:03 AZ): checked when the owner count has a Subminute card (from 2026-12-08T22:03Z); absent before = skipped.
export const COUNT_GATE_DEGREES = Object.freeze(["minor", "minute", "subminute", "micro", "submicro"]);
export const COUNT_GATE_ALERT_KIND = "COUNT_GATE";
export const COUNT_GATE_READ_PATH = "strategies[<strategyId>].engine22WaveStrategy.countGate.status";
export const COUNT_GATE_LIVE_WINDOW_MS = 30 * 60000;
export const COUNT_GATE_KILL_FINAL_SEC = 60; // a kill bar can be revised just after its close: store / phone only after this
export const COUNT_GATE_UNKNOWN_ALERT_MIN_RUNS = 2;
export const COUNT_GATE_UNKNOWN_ALERT_MIN_SEC = 5 * 60;
// Explicit finished (history) stages: the card shows a completed count, not a live one.
export const COUNT_GATE_FINISHED_STAGE_RE = /^W5_COMPLETE_/;
const BAR = 600000;
const NON_KILL_KINDS = new Set(["NESTING", "W3_END", "INNER_RETRACE", "WAVE_END_CANDIDATE"]);
const fin = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");
const f2 = x => (fin(x) === null ? "?" : x.toFixed(2));
const azHm = ms => new Date(ms - 7 * 3600000).toISOString().slice(11, 16);
const barMs = b => {
  const raw = b?.time ?? b?.timestamp ?? b?.t;
  const p = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  return Number.isFinite(p) ? (p < 1e11 ? p * 1000 : p) : NaN;
};
const closedBars = (bars, now) => (Array.isArray(bars) ? bars : [])
  .map(b => ({t: barMs(b), c: fin(Number(b?.close ?? b?.c))}))
  .filter(b => Number.isFinite(b.t) && b.c !== null && b.t + BAR <= now).sort((x, y) => x.t - y.t);

// ES Globex session in Chicago time (DST follows CME): Sun 17:00 -> Fri 16:00, daily halt 16:00-17:00. CME equity holidays and early
// closes (shared calendar logic/calendar/cmeEquityFuturesCalendarV1.js; Sentinel #744 follow-up) are closed: a holiday's missing bars
// are not UNKNOWN. A holiday missing from the calendar still reads as open (no bars -> UNKNOWN, i.e. stand down).
const CT = new Intl.DateTimeFormat("en-US", {timeZone: "America/Chicago", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit"});
export function globexOpenAtV1(ms) {
  const p = Object.fromEntries(CT.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), min = Number(p.hour) * 60 + Number(p.minute);
  if (day === 6) return false;
  if (cmeEquityHolidayClosedV1({ymdCt: `${p.year}-${p.month}-${p.day}`, minuteCt: min})) return false;
  if (day === 0) return min >= 17 * 60;
  if (day === 5) return min < 16 * 60;
  return min < 16 * 60 || min >= 17 * 60;
}
// {open, openedAtMs}: openedAtMs = start of the current session segment (10-min steps back, at most 3 days).
export function globexSessionV1(ms) {
  if (!Number.isFinite(ms) || !globexOpenAtV1(ms)) return {open: false, openedAtMs: null};
  let t = Math.floor(ms / BAR) * BAR;
  for (let i = 0; i < 432 && globexOpenAtV1(t - BAR); i++) t -= BAR;
  return {open: true, openedAtMs: t};
}

// Kill line of one owner card: {price, type, timeframe, rule, watchFromUtc} or {missing: reason}.
export function cardKillLineV1(card) {
  const kr = card?.killRule && typeof card.killRule === "object" ? card.killRule : card?.kill && typeof card.kill === "object" ? card.kill : null;
  if (!kr) return {missing: "NO_KILL_RULE_ON_CARD"};
  const price = fin(kr.price) ?? fin(card?.kill?.price);
  if (price === null) return {missing: "KILL_PRICE_MISSING"};
  const text = String(kr.rule ?? card?.kill?.rule ?? "");
  const type = ["CLOSE_BELOW", "CLOSE_ABOVE"].includes(kr.type) ? kr.type : ["CLOSE_BELOW", "CLOSE_ABOVE"].includes(card?.kill?.type) ? card.kill.type
    : /close below/i.test(text) ? "CLOSE_BELOW" : /close above/i.test(text) ? "CLOSE_ABOVE" : null;
  if (!type) return {missing: "KILL_DIRECTION_UNREADABLE"};
  const timeframe = kr.timeframe ?? card?.kill?.timeframe ?? (/\b10m\b/i.test(text) ? "10m" : null);
  if (timeframe !== "10m") return {missing: "KILL_TIMEFRAME_NOT_10M"};
  const from = [kr.armedFromUtc, kr.proposedFromUtc, card?.recountFromUtc, card?.publishFromUtc].find(x => Number.isFinite(Date.parse(x ?? "")));
  if (!from) return {missing: "KILL_WATCH_FROM_MISSING"};
  return {price, type, timeframe, rule: text || `10m close ${type === "CLOSE_BELOW" ? "below" : "above"} ${f2(price)}`, watchFromUtc: iso(Date.parse(from))};
}
// Must-hold line of one owner card (P5): null when the card has none; else {price, type, timeframe, rule, watchFromUtc,
// cardStatus} or {missing: reason}. Watched from the must hold's own time, else the card's recount / publish time.
export function cardMustHoldLineV1(card) {
  const mh = card?.mustHold;
  if (mh === undefined || mh === null) return null;
  if (typeof mh !== "object") return {missing: "MUST_HOLD_UNREADABLE"};
  const price = fin(mh.price);
  if (price === null) return {missing: "MUST_HOLD_PRICE_MISSING"};
  const text = String(mh.rule ?? "");
  const type = ["CLOSE_BELOW", "CLOSE_ABOVE"].includes(mh.type) ? mh.type : /close below/i.test(text) ? "CLOSE_BELOW" : /close above/i.test(text) ? "CLOSE_ABOVE" : null;
  if (!type) return {missing: "MUST_HOLD_DIRECTION_UNREADABLE"};
  const timeframe = mh.timeframe ?? (/\b10m\b/i.test(text) ? "10m" : null);
  if (timeframe !== "10m") return {missing: "MUST_HOLD_TIMEFRAME_NOT_10M"};
  const from = [mh.armedFromUtc, mh.fromUtc, card?.recountFromUtc, card?.publishFromUtc].find(x => Number.isFinite(Date.parse(x ?? "")));
  if (!from) return {missing: "MUST_HOLD_WATCH_FROM_MISSING"};
  return {price, type, timeframe, rule: text || `10m close ${type === "CLOSE_BELOW" ? "below" : "above"} ${f2(price)}`, watchFromUtc: iso(Date.parse(from)),
    cardStatus: typeof mh.status === "string" ? mh.status : null};
}
// A card is a live owner count when it has an active wave and its stage is not an explicit finished stage
// (W2_DOWN_DEVELOPING_NOT_COMPLETE is live: Sentinel #672 blocker).
export const cardIsLiveV1 = card => Boolean(card && typeof card === "object" && card.activeWave && !COUNT_GATE_FINISHED_STAGE_RE.test(String(card.stage ?? "")));
// Count identity: a new owner count (new line, direction or effective time) is a new key; the old kill no longer applies.
export const countKeyV1 = (degree, line) => JSON.stringify(["e22CountGate", degree, line.price, line.type, line.watchFromUtc]);
export const mustHoldKeyV1 = (degree, line) => JSON.stringify(["e22CountGateMustHold", degree, line.price, line.type, line.watchFromUtc]);
const BAR_SOURCES = new Set(["ES_10M_COMPLETED_OHLC", "MUST_HOLD_ES_10M_COMPLETED_OHLC"]);
// Kills that become final only COUNT_GATE_KILL_FINAL_SEC after their bar close (a bar can be revised just after it closes).
const FINALISE_SOURCES = new Set([...BAR_SOURCES, "CARD_MUST_HOLD_BROKEN", "CARD_WAVE_END_KILLED"]);
const past = (close, line) => (line.type === "CLOSE_BELOW" ? close < line.price : close > line.price);

function unknownGate(reasons, now, extra = {}) {
  return finish({status: "UNKNOWN", reasons, degreesChecked: [], now, dataAgeSec: null, ...extra});
}
function finish({status, reasons, degreesChecked, now, dataAgeSec, lastBarCloseMs = null, lastBarSource = null, session = null, sinceUtc = null, alert = null}) {
  const killed = degreesChecked.filter(d => d.state === "KILLED");
  const removed = degreesChecked.some(d => d.state === "OWNER_REMOVED");
  const label = status === "OK" ? (removed ? "Count gate OK: the owner removed the stop-new-trades line (12/14) — no kill line watched" : "Count gate OK: every live owner count is inside its kill line")
    : status === "KILLED" ? `Count gate KILLED: ${killed.map(d => `${d.degree} 10m close ${f2(d.killClose)} past ${d.killKind === "MUST_HOLD" ? "must hold " : ""}${f2(d.firedLine ?? d.killLine)}`).join("; ")} — no new trades until the owner sets a new count`
    : `Count gate UNKNOWN: ${reasons.join(", ")} — no new trades until Engine 22 data is back`;
  return {
    schema: COUNT_GATE_SCHEMA, rule: "C1", status, reasons, label, degreesChecked,
    publishedAtUtc: Number.isFinite(now) ? iso(now) : null, statusSinceUtc: sinceUtc,
    dataAgeSec, lastClosed10mBarCloseUtc: lastBarCloseMs !== null ? iso(lastBarCloseMs) : null, lastClosed10mBarSource: lastBarSource,
    staleAfterSec: COUNT_GATE_STALE_SEC, killFinalSec: COUNT_GATE_KILL_FINAL_SEC,
    session: session ? {open: session.open, openedAtUtc: session.openedAtMs !== null ? iso(session.openedAtMs) : null} : null,
    resetRule: "KILLED clears only when the owner sets a new count (new kill line / later effective time) for every dead degree; never on price",
    readAs: "anything but OK, or a missing gate = no new trades (long or short); open trades keep their own management",
    readPath: COUNT_GATE_READ_PATH,
    ...(alert ? {alert} : {}),
    removesPermissionOnly: true, noExecution: true, noPermissionCreated: true,
  };
}

// Status episode + alert (debounced). prev = store.last of the previous LIVE evaluation (null in Replay).
//   KILLED : since the earliest kill close (stable in Replay); alert ready once that kill is final (close + 60 s).
//   UNKNOWN: since the first live run that saw it; alert ready after >= 2 runs and >= 5 min in the same episode.
//   OK     : no alert.
export function countGateEpisodeV1({status, prev = null, now, killed = []}) {
  const killedMs = killed.map(d => Date.parse(d.killedAtUtc ?? "")).filter(Number.isFinite).sort((x, y) => x - y);
  const killId = `${COUNT_GATE_ALERT_KIND}:KILLED:${killed.map(d => `${d.degree}@${d.killKind === "MUST_HOLD" ? `MUST_HOLD@${f2(d.firedLine)}@${d.firedWatchFromUtc}` : `${f2(d.killLine)}@${d.watchFromUtc}`}`).sort().join("+")}`;
  // Same kill bars (degree + bar close) as the previous KILLED episode = the same episode, even when the line price / watch time changed
  // (owner moved the line, e.g. 7209.50 -> 7190.00 on 12/08): no second alert for the same bar (Sentinel #690 B4).
  const killBars = status === "KILLED" && killed.length && killed.every(d => Number.isFinite(Date.parse(d.killBarCloseUtc ?? "")))
    ? killed.map(d => `${d.degree}@${iso(Date.parse(d.killBarCloseUtc))}`).sort().join("+") : null;
  const carry = Boolean(killBars && prev && prev.status === "KILLED" && typeof prev.episodeId === "string" && prev.killBars === killBars);
  const same = Boolean(prev && prev.status === status && (status !== "KILLED" || prev.episodeId === killId || carry) && !(Date.parse(prev.sinceUtc ?? "") > now));
  const sinceUtc = status === "KILLED" && killedMs.length ? iso(killedMs[0]) : same ? prev.sinceUtc : iso(now);
  // Runs count snapshot times, not gate calls (several ES strategies share one snapshot time).
  const prevRuns = Math.max(1, Number(prev?.runs) || 1), prevEval = Date.parse(prev?.lastEvalUtc ?? "");
  const runs = same ? (Number.isFinite(prevEval) && now <= prevEval ? prevRuns : prevRuns + 1) : 1;
  const episodeId = status === "KILLED" ? (carry ? prev.episodeId : killId) : status === "UNKNOWN" ? `${COUNT_GATE_ALERT_KIND}:UNKNOWN:${sinceUtc}` : null;
  let ready = false, waitReason = null;
  if (status === "KILLED") {
    ready = killed.some(d => d.killFinal === true || d.killSource === "OWNER_CONFIRMED_COUNT_INVALID");
    if (!ready) waitReason = `KILL_NOT_FINAL_UNTIL_CLOSE_PLUS_${COUNT_GATE_KILL_FINAL_SEC}S`;
  } else if (status === "UNKNOWN") {
    ready = runs >= COUNT_GATE_UNKNOWN_ALERT_MIN_RUNS && now - Date.parse(sinceUtc) >= COUNT_GATE_UNKNOWN_ALERT_MIN_SEC * 1000;
    if (!ready) waitReason = `UNKNOWN_DEBOUNCE_${COUNT_GATE_UNKNOWN_ALERT_MIN_RUNS}_RUNS_${COUNT_GATE_UNKNOWN_ALERT_MIN_SEC}S`;
  }
  const alert = episodeId ? {id: episodeId, kind: COUNT_GATE_ALERT_KIND, status, sinceUtc, runs, ready, ...(waitReason ? {waitReason} : {}),
    fromStatus: prev?.status ?? null, transitionState: "PROPOSED_PENDING_OWNER", noExecution: true, noPermissionCreated: true} : null;
  return {sinceUtc, alert, last: {status, sinceUtc, episodeId, runs, lastEvalUtc: iso(now), ...(killBars ? {killBars} : {})}};
}

// Pure evaluation. stored = {kills: {<countKey>: kill}, last: {status, sinceUtc, episodeId}} (or null).
// Returns {gate, store}; store.kills keeps the earliest kill per count; store.last is the caller's to keep (live only).
export function evaluateCountGateV1({cards = null, ownerTransitions = null, contractGuard = null, bars10m = [], freshnessBars10m = null,
  evaluationTimeMs = null, stored = null, staleSec = COUNT_GATE_STALE_SEC, session = globexSessionV1, extraUnknown = []} = {}) {
  const now = evaluationTimeMs;
  const kills = stored?.kills && typeof stored.kills === "object" && !Array.isArray(stored.kills) ? {...stored.kills} : {};
  try {
    if (!Number.isFinite(now)) return {gate: unknownGate(["NO_EVALUATION_TIME"], now), store: {kills}};
    const fresh = closedBars(freshnessBars10m ?? bars10m, now), owned = closedBars(bars10m, now);
    const prev = stored?.last && typeof stored.last === "object" ? stored.last : null;
    // Freshness from the last closed bar ever seen (snapshot bars or the store), so one failed fetch is not UNKNOWN.
    const snapLast = fresh.length ? fresh[fresh.length - 1].t + BAR : null;
    const storeLast = Date.parse(prev?.lastBarCloseUtc ?? "");
    const useStore = Number.isFinite(storeLast) && storeLast <= now && !(snapLast !== null && snapLast >= storeLast);
    const lastBarCloseMs = useStore ? storeLast : snapLast;
    const lastBarSource = lastBarCloseMs === null ? null : useStore ? "GATE_STORE" : "SNAPSHOT_10M_BARS";
    const dataAgeSec = lastBarCloseMs !== null ? Math.max(0, Math.round((now - lastBarCloseMs) / 1000)) : null;
    const sess = typeof session === "function" ? session(now) : {open: true, openedAtMs: null};
    const unknown = [...(Array.isArray(extraUnknown) ? extraUnknown : [])];
    if (sess.open) {
      const ref = Math.max(lastBarCloseMs ?? -Infinity, sess.openedAtMs ?? -Infinity);
      if (!(now - ref <= staleSec * 1000)) unknown.push(lastBarCloseMs === null ? "NO_CLOSED_10M_BARS" : "ENGINE22_10M_BARS_STALE");
    }
    if (!cards || typeof cards !== "object") unknown.push("ENGINE22_OWNER_CARDS_MISSING");
    else if (cards.anchorSource && cards.anchorSource !== "OWNER_ANCHORS_FILE") unknown.push("OWNER_ANCHORS_FALLBACK_BUILT_IN");
    if (contractGuard && contractGuard.status && contractGuard.status !== "OK") unknown.push("CONTRACT_MISMATCH_KILL_RULES_PAUSED");
    const a11 = (Array.isArray(ownerTransitions?.transitions) ? ownerTransitions.transitions : [])
      .filter(t => t && !NON_KILL_KINDS.has(t.kind) && t.transitionState === "PROPOSED_PENDING_OWNER" && Date.parse(t.invalidation?.observedAtUtc ?? "") <= now);
    const degreesChecked = [];
    for (const degree of COUNT_GATE_DEGREES) {
      const card = cards?.[degree];
      // The owner count has a Subminute degree in force but its card could not be built (owner points failed the checks): stand down.
      if (!card && degree === "subminute" && cards?.subminuteExpected === true) {
        degreesChecked.push({degree, scope: null, live: true, killLine: null, killRule: null, state: "KILL_LINE_MISSING", missingReason: "OWNER_CARD_MISSING", killedAtUtc: null, killBarCloseUtc: null});
        unknown.push(`OWNER_CARD_MISSING:${degree}`);
        continue;
      }
      if (!card) continue;
      const scope = card.waveEnd?.scope ?? card.stage ?? null;
      if (!cardIsLiveV1(card)) { degreesChecked.push({degree, scope, live: false, killLine: null, killRule: null, state: "NOT_LIVE", killedAtUtc: null, killBarCloseUtc: null}); continue; }
      // Owner 12/14 15:03 AZ ("remove it complete we will add it back tomorrow"): the owner removed the stop-new-trades line. Read as
      // OWNER_REMOVED: no kill line, no must hold, no stand-down for this card (not a missing line). Only an explicit ownerRemoved flag.
      if (card.killRule?.ownerRemoved === true || card.kill?.ownerRemoved === true) {
        degreesChecked.push({degree, scope, live: true, killLine: null, killRule: null, state: "OWNER_REMOVED", ownerRemoved: true,
          removedFromUtc: card.killRule?.removedFromUtc ?? card.kill?.removedFromUtc ?? null, killedAtUtc: null, killBarCloseUtc: null});
        continue;
      }
      const line = cardKillLineV1(card);
      if (line.missing) {
        degreesChecked.push({degree, scope, live: true, killLine: null, killRule: null, state: "KILL_LINE_MISSING", missingReason: line.missing, killedAtUtc: null, killBarCloseUtc: null});
        unknown.push(`KILL_LINE_MISSING:${degree}`);
        continue;
      }
      const key = countKeyV1(degree, line), from = Date.parse(line.watchFromUtc);
      // Every bar that CLOSES after the watch time counts (also one that started before it: cautious).
      const afterOf = fromMs => closeMs => Number.isFinite(closeMs) && closeMs > fromMs;
      const after = afterOf(from);
      // Closed-bar and stored candidates for one line (kill line or must hold).
      const lineCands = (ln, lnKey, kind, barSource) => {
        const aft = afterOf(Date.parse(ln.watchFromUtc)), out = [];
        const hit = owned.find(b => aft(b.t + BAR) && past(b.c, ln));
        if (hit) out.push({barStartMs: hit.t, closeMs: hit.t + BAR, close: hit.c, source: barSource, kind, ln, lnKey});
        const s0 = kills[lnKey];
        if (s0 && aft(Date.parse(s0.killBarCloseUtc)) && Date.parse(s0.killBarCloseUtc) === Date.parse(s0.killBarStartUtc) + BAR && fin(s0.killClose) !== null && past(s0.killClose, ln))
          out.push({barStartMs: Date.parse(s0.killBarStartUtc), closeMs: Date.parse(s0.killBarCloseUtc), close: s0.killClose, source: s0.killSource ?? "STORED", kind, ln, lnKey});
        return out;
      };
      const cands = lineCands(line, key, "KILL_LINE", "ES_10M_COMPLETED_OHLC");
      // Must hold (P5.5 / P10, owner 12/08 07:58 AZ): a 10m close past it stops new trades; a wick never does.
      const mh = cardMustHoldLineV1(card);
      let mustHold = null;
      if (mh && mh.missing) {
        mustHold = {state: "UNREADABLE", missingReason: mh.missing};
        unknown.push(`MUST_HOLD_UNREADABLE:${degree}`);
      } else if (mh) {
        const mhKey = mustHoldKeyV1(degree, mh);
        cands.push(...lineCands(mh, mhKey, "MUST_HOLD", "MUST_HOLD_ES_10M_COMPLETED_OHLC"));
        // The card's BROKEN (P5.5 window: bars from the wave-end bar close, so it can be earlier than the card's publish time) counts
        // unless the gate's own closed bars contradict it (same bar, close not past the line: the bar was revised); it is final only
        // COUNT_GATE_KILL_FINAL_SEC after its close (Sentinel #672).
        const brokenAt = Date.parse(card.mustHold.brokenAtUtc ?? ""), brokenClose = fin(card.mustHold.brokenBar?.close);
        const brokenStart = Date.parse(card.mustHold.brokenBar?.startUtc ?? "");
        const own = Number.isFinite(brokenStart) ? owned.find(b => b.t === brokenStart) : null;
        if (mh.cardStatus === "BROKEN" && Number.isFinite(brokenAt) && brokenAt === brokenStart + BAR && brokenClose !== null && past(brokenClose, mh) && !(own && !past(own.c, mh)))
          cands.push({barStartMs: brokenStart, closeMs: brokenAt, close: brokenClose, source: "CARD_MUST_HOLD_BROKEN", kind: "MUST_HOLD", ln: mh, lnKey: mhKey});
        mustHold = {price: mh.price, type: mh.type, rule: mh.rule, watchFromUtc: mh.watchFromUtc, cardStatus: mh.cardStatus, countKey: mhKey};
      }
      // The card's waveEnd KILLED (#662) counts unless the gate's own closed bars contradict it (same bar, close not past the waveEnd
      // kill line: the bar was revised); final only COUNT_GATE_KILL_FINAL_SEC after its close; trusted once the bar left the window.
      const we = card.waveEnd;
      const weStart = Date.parse(we?.statusBar?.startUtc ?? ""), weClose = Date.parse(we?.statusChangedAtUtc ?? "");
      const weLine = {price: fin(we?.kill) ?? line.price, type: "CLOSE_BELOW"}, weOwn = Number.isFinite(weStart) ? owned.find(b => b.t === weStart) : null;
      if (we?.status === "KILLED" && after(weClose) && weClose === weStart + BAR && !(weOwn && !past(weOwn.c, weLine)))
        cands.push({barStartMs: weStart, closeMs: weClose, close: fin(we.statusBar?.close), source: "CARD_WAVE_END_KILLED", kind: "KILL_LINE", ln: line, lnKey: key});
      // A11 kills only for this count (closed after its watch time): a replaced count's kill never counts.
      for (const t of a11) if (Array.isArray(t.degrees) && t.degrees.includes(degree) && after(Date.parse(t.invalidation?.observedAtUtc ?? "")))
        cands.push({barStartMs: Date.parse(t.invalidation.barStartUtc), closeMs: Date.parse(t.invalidation.observedAtUtc), close: fin(t.invalidation.closePrice),
          source: `A11_KILL_RULE:${t.ruleId ?? t.id}`, a11Rule: t.invalidation.rule ?? null, kind: "KILL_LINE", ln: line, lnKey: key});
      if (card.ownerCountStatus === "INVALIDATED_CONFIRMED") cands.push({barStartMs: NaN, closeMs: NaN, close: null, source: "OWNER_CONFIRMED_COUNT_INVALID", kind: "KILL_LINE", ln: line, lnKey: key});
      // Point in time: a kill exists only from its bar close; the earliest visible one wins.
      const vis = cands.filter(c => c.source === "OWNER_CONFIRMED_COUNT_INVALID" || (Number.isFinite(c.closeMs) && c.closeMs <= now))
        .sort((x, y) => (Number.isFinite(x.closeMs) ? x.closeMs : Infinity) - (Number.isFinite(y.closeMs) ? y.closeMs : Infinity));
      const k = vis[0] ?? null;
      // Finalisation: a kill from the bars is stored permanently only COUNT_GATE_KILL_FINAL_SEC after its close.
      const killFinal = Boolean(k && (!FINALISE_SOURCES.has(k.source) || now - k.closeMs >= COUNT_GATE_KILL_FINAL_SEC * 1000));
      // Store every final bar kill (kill line and must hold, each under its own key; earliest per key).
      for (const c of cands) {
        if (!BAR_SOURCES.has(c.source) || !(c.closeMs <= now) || now - c.closeMs < COUNT_GATE_KILL_FINAL_SEC * 1000) continue;
        const prevK = kills[c.lnKey];
        if (prevK && Date.parse(prevK.killBarStartUtc) <= c.barStartMs) continue;
        kills[c.lnKey] = {degree, scope, killKind: c.kind, killLine: c.ln.price, killType: c.ln.type, watchFromUtc: c.ln.watchFromUtc, killBarStartUtc: iso(c.barStartMs),
          killBarCloseUtc: iso(c.closeMs), killClose: c.close, killSource: c.source};
      }
      if (mustHold) {
        const mk = vis.find(c => c.kind === "MUST_HOLD") ?? null;
        mustHold = {...mustHold, state: mk ? "BROKEN" : mh.cardStatus === "BREACHED_BY_WICK" ? "BREACHED_BY_WICK" : "HOLDING",
          brokenAtUtc: mk ? iso(mk.closeMs) : null, brokenClose: mk?.close ?? null, brokenSource: mk?.source ?? null};
      }
      degreesChecked.push({degree, scope, live: true, killLine: line.price, killRule: line.rule, killType: line.type, watchFromUtc: line.watchFromUtc,
        state: k ? "KILLED" : "OK",
        killedAtUtc: k && Number.isFinite(k.closeMs) ? iso(k.closeMs) : null,
        killBarStartUtc: k && Number.isFinite(k.barStartMs) ? iso(k.barStartMs) : null,
        killBarCloseUtc: k && Number.isFinite(k.closeMs) ? iso(k.closeMs) : null,
        killClose: k?.close ?? null, killSource: k?.source ?? null, ...(k ? {killFinal, killKind: k.kind, firedLine: k.ln.price, firedWatchFromUtc: k.ln.watchFromUtc} : {}),
        countKey: key, ...(mustHold ? {mustHold} : {})});
    }
    const killed = degreesChecked.filter(d => d.state === "KILLED");
    const status = killed.length ? "KILLED" : unknown.length ? "UNKNOWN" : "OK";
    const reasons = [...killed.map(d => `KILLED:${d.degree}`), ...unknown];
    const {sinceUtc, alert, last} = countGateEpisodeV1({status, prev, now, killed});
    const gate = finish({status, reasons, degreesChecked, now, dataAgeSec, lastBarCloseMs, lastBarSource, session: sess, sinceUtc, alert});
    return {gate, store: {kills, last: {...last, lastBarCloseUtc: lastBarCloseMs !== null ? iso(lastBarCloseMs) : prev?.lastBarCloseUtc ?? null}}};
  } catch (err) {
    return {gate: unknownGate([`GATE_ERROR: ${String(err?.message || err).slice(0, 120)}`], now), store: {kills}};
  }
}

// Gate used when Engine 22 could not build its cards (snapshot fallbacks, other symbols). Always UNKNOWN.
export function countGateUnavailableV1(reason, evaluationTimeMs = null) {
  return unknownGate([String(reason || "ENGINE22_UNAVAILABLE")], Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : NaN);
}

// Reader view (e.g. the wave-read-inputs endpoint serving a cached snapshot): a gate older than COUNT_GATE_STALE_SEC is
// UNKNOWN (SNAPSHOT_STALE); a missing gate is UNKNOWN. The published status is kept in publishedStatus. Never mutates.
export function countGateViewV1(gate, nowMs) {
  if (!gate || typeof gate !== "object" || gate.schema !== COUNT_GATE_SCHEMA) return countGateUnavailableV1("COUNT_GATE_NOT_IN_SNAPSHOT", nowMs);
  const at = Date.parse(gate.publishedAtUtc ?? "");
  const ageSec = Number.isFinite(at) && Number.isFinite(nowMs) ? Math.max(0, Math.round((nowMs - at) / 1000)) : null;
  if (ageSec !== null && ageSec <= COUNT_GATE_STALE_SEC) return {...gate, snapshotAgeSec: ageSec};
  const reasons = [...(Array.isArray(gate.reasons) ? gate.reasons : []), "SNAPSHOT_STALE"];
  return {...gate, status: gate.status === "KILLED" ? "KILLED" : "UNKNOWN", publishedStatus: gate.status, reasons, snapshotAgeSec: ageSec,
    label: gate.status === "KILLED" ? gate.label : `Count gate UNKNOWN: ${reasons.join(", ")} — no new trades until Engine 22 data is back`};
}

// {state: "MISSING" | "OK" | "UNREADABLE", doc}. A file that exists but cannot be read or has another schema is UNREADABLE:
// the gate is UNKNOWN and the file is never overwritten (Sentinel #672: no silent loss of stored kills).
// UNREADABLE carries a fingerprint of the bad file (content hash, else mtime + size) and its mtime, so the alert id is the
// same in every snapshot process (cron starts a new one each run) and a different corruption alerts again.
function badFileInfo(p, raw = null) {
  let st = null;
  try { st = fs.statSync(p); } catch {}
  const fingerprint = raw !== null ? createHash("sha256").update(raw).digest("hex").slice(0, 16)
    : st ? `m${Math.round(st.mtimeMs)}s${st.size}` : "unstatable";
  return {fingerprint, mtimeMs: st ? st.mtimeMs : null};
}
export function readCountGateStoreV1(p) {
  let raw;
  try { raw = fs.readFileSync(p, "utf8"); }
  catch (err) {
    if (err?.code === "ENOENT") return {state: "MISSING", doc: null};
    console.warn(`[engine22 countGate] store unreadable: ${err?.message || err}`);
    return {state: "UNREADABLE", doc: null, bad: badFileInfo(p)};
  }
  try {
    const d = JSON.parse(raw);
    if (d?.schema === COUNT_GATE_STORE_SCHEMA && d.kills && typeof d.kills === "object" && !Array.isArray(d.kills))
      return {state: "OK", doc: {kills: d.kills, last: d.last && typeof d.last === "object" ? d.last : null}};
  } catch {}
  console.warn("[engine22 countGate] store has another schema or bad JSON: not overwritten");
  return {state: "UNREADABLE", doc: null, bad: badFileInfo(p, raw)};
}
function writeGateStore(p, doc) {
  try {
    fs.mkdirSync(path.dirname(p), {recursive: true});
    const temp = `${p}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({schema: COUNT_GATE_STORE_SCHEMA, ...doc}));
    fs.renameSync(temp, p);
  } catch (err) { console.warn(`[engine22 countGate] store write failed: ${err?.message || err}`); }
}
export const defaultCountGateStorePath = transitionStorePath =>
  typeof transitionStorePath === "string" && path.isAbsolute(transitionStorePath) ? transitionStorePath.replace(/\.json$/, "") + "-count-gate.json" : null;

const isLive = (evaluationTimeMs, nowMs) => Number.isFinite(evaluationTimeMs) && Number.isFinite(nowMs) && Math.abs(nowMs - evaluationTimeMs) <= COUNT_GATE_LIVE_WINDOW_MS;
const memoryStore = {doc: null};
// Unreadable store: no episode can be persisted, so the UNKNOWN alert is ready at once. Its id comes from the bad file's
// fingerprint (stable across snapshot processes): the -alerts.json dedupe sends it once; a different corruption alerts again.
function storeUnreadableAlert(gate, bad, now, live) {
  if (!live || gate?.status !== "UNKNOWN") return gate;
  const sinceUtc = Number.isFinite(bad?.mtimeMs) && bad.mtimeMs <= now ? iso(Math.floor(bad.mtimeMs / 1000) * 1000) : gate.statusSinceUtc ?? iso(now);
  return {...gate, statusSinceUtc: sinceUtc, alert: {id: `${COUNT_GATE_ALERT_KIND}:UNKNOWN:COUNT_GATE_STORE_UNREADABLE:${bad?.fingerprint ?? "unknown"}`,
    kind: COUNT_GATE_ALERT_KIND, status: "UNKNOWN", sinceUtc, runs: null, ready: true, readyReason: "STORE_UNREADABLE_NO_EPISODE", fromStatus: null,
    transitionState: "PROPOSED_PENDING_OWNER", noExecution: true, noPermissionCreated: true}};
}
const loadStore = storePath => {
  const persist = typeof storePath === "string" && path.isAbsolute(storePath);
  if (!persist) return {persist, state: memoryStore.doc ? "OK" : "MISSING", doc: memoryStore.doc};
  return {persist, ...readCountGateStoreV1(storePath)};
};
const saveStore = (storePath, persist, prevDoc, next) => {
  if (!persist) { memoryStore.doc = next; return; }
  if (JSON.stringify(next) !== JSON.stringify(prevDoc ?? {kills: {}, last: null})) writeGateStore(storePath, next);
};

// Episode tracking for a gate built without the owner layer (Engine 22 failed, incomplete state, GATE_ERROR): the same
// store.last, so these UNKNOWN gates alert once per episode with the same debounce. Kills in the store are kept.
export function trackCountGateEpisodeV1({gate, storePath = null, evaluationTimeMs = null, nowMs = Date.now()} = {}) {
  try {
    if (!gate || gate.status !== "UNKNOWN") return gate;
    const st = loadStore(storePath), live = isLive(evaluationTimeMs, nowMs);
    const reasons = st.state === "UNREADABLE" && !gate.reasons.includes("COUNT_GATE_STORE_UNREADABLE") ? [...gate.reasons, "COUNT_GATE_STORE_UNREADABLE"] : gate.reasons;
    const {sinceUtc, alert, last} = countGateEpisodeV1({status: "UNKNOWN", prev: live ? st.doc?.last ?? null : null, now: evaluationTimeMs});
    if (st.state === "UNREADABLE") return storeUnreadableAlert({...gate, reasons, statusSinceUtc: sinceUtc, alert}, st.bad, evaluationTimeMs, live);
    if (live) { saveStore(storePath, st.persist, st.doc, {kills: st.doc?.kills ?? {}, last: {...last, lastBarCloseUtc: st.doc?.last?.lastBarCloseUtc ?? null}}); }
    return {...gate, reasons, statusSinceUtc: sinceUtc, alert};
  } catch { return gate; }
}

// Snapshot layer: reads the store, evaluates, writes kills (final ones only; earliest per count) and the status episode
// (live evaluations only, so Replay never moves the live episode). Unreadable store: UNKNOWN, never overwritten. Never throws.
export function applyCountGateV1({currentWavelength = null, bars10m = [], freshnessBars10m = null, evaluationTimeMs = null, storePath = null,
  nowMs = Date.now(), contractGuard = undefined, staleSec = COUNT_GATE_STALE_SEC, session = globexSessionV1, extraUnknown = []} = {}) {
  try {
    const st = loadStore(storePath), live = isLive(evaluationTimeMs, nowMs);
    const stored = st.doc ? (live ? st.doc : {kills: st.doc.kills}) : null;
    const {gate, store} = evaluateCountGateV1({cards: currentWavelength?.ownerNov29LowerDegree ?? null, ownerTransitions: currentWavelength?.ownerTransitions ?? null,
      contractGuard: contractGuard === undefined ? currentWavelength?.ownerContractGuard ?? null : contractGuard,
      bars10m, freshnessBars10m, evaluationTimeMs, stored, staleSec, session,
      extraUnknown: [...extraUnknown, ...(st.state === "UNREADABLE" ? ["COUNT_GATE_STORE_UNREADABLE"] : [])]});
    if (st.state === "UNREADABLE") return storeUnreadableAlert(gate, st.bad, evaluationTimeMs, live);
    saveStore(storePath, st.persist, st.doc, {kills: store.kills, last: live ? store.last : st.doc?.last ?? null});
    return gate;
  } catch (err) {
    return trackCountGateEpisodeV1({gate: countGateUnavailableV1(`GATE_ERROR: ${String(err?.message || err).slice(0, 120)}`, evaluationTimeMs),
      storePath, evaluationTimeMs, nowMs});
  }
}
export function resetCountGateMemoryForTests() { memoryStore.doc = null; }

// Alert text (Rule C1.4). No buy / sell wording.
export function buildCountGateAlert(ev) {
  const g = ev?.gate ?? {};
  if (ev?.status === "KILLED") {
    const k = (Array.isArray(g.degreesChecked) ? g.degreesChecked : []).filter(d => d.state === "KILLED")
      .map(d => `${d.degree.charAt(0).toUpperCase() + d.degree.slice(1)}: 10m close ${f2(d.killClose)} past ${d.killKind === "MUST_HOLD" ? "must hold" : "kill"} ${f2(d.firedLine ?? d.killLine)}${Number.isFinite(Date.parse(d.killBarCloseUtc ?? "")) ? ` (bar closed ${azHm(Date.parse(d.killBarCloseUtc))} AZ)` : ""}`);
    return {title: "Engine 22: NO NEW TRADES – recount needed",
      message: [`ES Engine 22 count gate KILLED.`, ...k, "NO NEW TRADES (long or short) until the owner sets a new count with its kill line.",
        "Open trades keep their own management. Engine 22 removes permission only."].join("\n"),
      url: "https://github.com/bfrye1973/frye-market-backend/issues"};
  }
  return {title: "Engine 22: NO NEW TRADES – count data unknown",
    message: [`ES Engine 22 count gate UNKNOWN: ${(Array.isArray(g.reasons) ? g.reasons : []).join(", ") || "data missing"}.`,
      "NO NEW TRADES (long or short) until Engine 22 data is back.", "Open trades keep their own management. Engine 22 removes permission only."].join("\n"),
    url: "https://github.com/bfrye1973/frye-market-backend/issues"};
}
// Alert event for the transition-alert path: one per status episode (into KILLED / UNKNOWN), only when the episode is
// ready (KILLED: kill final; UNKNOWN: debounced), never for OK.
export function countGateEvents(gate) {
  try {
    const a = gate?.alert;
    if (!a || typeof a.id !== "string" || a.ready !== true || !["KILLED", "UNKNOWN"].includes(gate.status)) return [];
    return [{...a, ruleId: a.id, gate: {reasons: gate.reasons, degreesChecked: gate.degreesChecked}, publishedAtUtc: gate.publishedAtUtc}];
  } catch { return []; }
}
