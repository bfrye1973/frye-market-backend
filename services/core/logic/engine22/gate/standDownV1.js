// Engine 22 P16 "Stand down, but never go quiet" (owner 12/10 11:13 AZ: "i like how it said stand but it need to keep getting my
// attention it can never be down this long"; 11:16 AZ: emergency mode, fast).
// While the Rule C1 count gate (P10) is KILLED or UNKNOWN, or a live owner card is invalidated / recount pending:
//   1. publish a `standDown` block (since, reason, emergency = what broke, high / low since, nearest lines, next reminder);
//   2. keep a map on every dead card: the structural lines that still apply (parent retracement backstop + hard limit, kill / must hold,
//      must-hold "next if broken" lines, bear-case lines, prior published wave starts / ends), levelType STANDDOWN_WATCH, notWaveEnding;
//      each line's status comes from CLOSED 10m bars after the stand-down start (wick = BREACHED_BY_WICK flag, close = BROKEN), so the
//      #708 status-change path phones touches and closes through them;
//   3. reminders (fixed interval, RTH 30 min / ETH 60 min, never when Globex is closed) and new-extreme alerts (closed 10m bar beyond
//      the last alerted stand-down extreme by a step) ride the existing transition-alert path (claim / sent store, restart-safe).
// No wave, price or degree is hard-coded: lines come only from numbers already on the cards. Never invents a count. Research only:
// Engine 22 removes permission; nothing here says buy or sell. Never throws. Cards and the gate are never mutated.
import fs from "node:fs";
import path from "node:path";
import {COUNT_GATE_DEGREES, globexSessionV1} from "./countGateV1.js";
import {archiveRoot, readArchive, sessionDateAz} from "../../barArchive/esBarArchive.js";
import {cardHealthV1, cardReplacedV1, HEALTH} from "../health/cardHealthV1.js";

export const STAND_DOWN_SCHEMA = "engine22.standDown.v1";
export const STAND_DOWN_STORE_SCHEMA = "engine22.standDownStore.v1";
export const STAND_DOWN_EVENTS_SCHEMA = "engine22.standDownAlerts.v1";
export const STANDDOWN_REMINDER_KIND = "STANDDOWN_REMINDER";
export const STANDDOWN_EXTREME_KIND = "STANDDOWN_EXTREME";
export const STANDDOWN_LEVEL_TYPE = "STANDDOWN_WATCH";
export const DEFAULT_RTH_MIN = 30;
export const DEFAULT_ETH_MIN = 30; // E6 (owner 12/15): every 30 min at all hours until answered (was 60 outside the regular session)
export const DEFAULT_EXTREME_STEP = 10;
export const REMINDER_TOLERANCE_MS = 2 * 60000; // cron runs every 3 min: a reminder is due 2 min early rather than drifting later
const BAR = 600000;
const SETTLE_MS = 60000; // a 10m close is final 60 s after the bar close (P10 finalisation)
const AZ = 7 * 3600000;
const RTH_START_MIN = 6 * 60 + 30, RTH_END_MIN = 13 * 60;
const MAX_EXTREME_QUEUE_BARS = 3;

const fin = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const q = x => Math.round(x / 0.25) * 0.25;
const p2 = x => (fin(x) === null ? "?" : x.toFixed(2));
const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");
const isObj = x => x !== null && typeof x === "object" && !Array.isArray(x);
const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
export const azStamp = ms => { const s = new Date(ms - AZ).toISOString(); return `${s.slice(5, 7)}/${s.slice(8, 10)} ${s.slice(11, 16)} AZ`; };
const tag = ms => new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 13) + "Z";
const barMs = b => {
  const raw = b?.time ?? b?.timestamp ?? b?.t ?? b?.tSec;
  const p = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  return Number.isFinite(p) ? (p < 1e11 ? p * 1000 : p) : NaN;
};
// Settled closed 10m bars (close + 60 s <= now), H / L / C, sorted, one per start.
export function settledBars(bars, nowMs) {
  const seen = new Set();
  return (Array.isArray(bars) ? bars : [])
    .map(b => ({t: barMs(b), h: fin(Number(b?.high ?? b?.h)), l: fin(Number(b?.low ?? b?.l)), c: fin(Number(b?.close ?? b?.c))}))
    .filter(b => Number.isFinite(b.t) && b.h !== null && b.l !== null && b.c !== null && b.t + BAR + SETTLE_MS <= nowMs)
    .sort((x, y) => x.t - y.t).filter(b => (seen.has(b.t) ? false : (seen.add(b.t), true)));
}

// ---------- settings ----------
const onOff = v => { const s = String(v ?? "").trim().toLowerCase(); return ["1", "true", "yes", "on"].includes(s) ? true : ["0", "false", "no", "off"].includes(s) ? false : null; };
const posNum = (v, d) => { const n = Number(v); return v !== undefined && v !== null && String(v).trim() !== "" && Number.isFinite(n) && n > 0 ? n : d; };
export function standDownSettingsV1(env = process.env) {
  const pause = Date.parse(env?.ENGINE22_STANDDOWN_REMINDERS_PAUSE_UNTIL ?? "");
  return {
    // Default ON whenever the transition-alert switch is on (the dispatcher only runs then).
    enabled: onOff(env?.ENGINE22_STANDDOWN_REMINDERS_ENABLED) !== false,
    rthMin: posNum(env?.ENGINE22_STANDDOWN_REMINDER_RTH_MIN, DEFAULT_RTH_MIN),
    ethMin: posNum(env?.ENGINE22_STANDDOWN_REMINDER_ETH_MIN, DEFAULT_ETH_MIN),
    extremeStep: posNum(env?.ENGINE22_STANDDOWN_EXTREME_STEP, DEFAULT_EXTREME_STEP),
    pauseUntilMs: Number.isFinite(pause) ? pause : null,
  };
}
// Regular session 06:30-13:00 AZ, Monday-Friday (Arizona has no DST).
export function isRthAzV1(ms) {
  const d = new Date(ms - AZ), day = d.getUTCDay(), min = d.getUTCHours() * 60 + d.getUTCMinutes();
  return day >= 1 && day <= 5 && min >= RTH_START_MIN && min < RTH_END_MIN;
}
// {open, rth, intervalMin}: never a reminder while Globex is closed.
export function reminderCadenceV1(ms, settings, session = globexSessionV1) {
  const open = Boolean((typeof session === "function" ? session(ms) : {open: true}).open);
  const rth = open && isRthAzV1(ms);
  return {open, rth, intervalMin: open ? (rth ? settings.rthMin : settings.ethMin) : null};
}

// ---------- which cards are dead ----------
// A replaced card (superseded / redirecting) is not a live count (same rule as the published fibLevels `live: false`).
// E1 (owner 12/15): a card is dead when the gate killed it OR its own health says DEAD (count dead / void, wave end killed, kill fired,
// owner recount pending), whatever the gate says (an owner-removed stop line never silences a dead card).
export function deadDegreesV1({countGate = null, cards = null} = {}) {
  const killed = new Set((Array.isArray(countGate?.degreesChecked) ? countGate.degreesChecked : []).filter(d => d?.state === "KILLED").map(d => d.degree));
  const out = [];
  for (const degree of COUNT_GATE_DEGREES) {
    const c = cards?.[degree];
    if (!isObj(c) || cardReplacedV1(c)) continue;
    if (killed.has(degree) || cardHealthV1(c).state === HEALTH.DEAD) out.push(degree);
  }
  return out;
}

// ---------- structural lines of a dead card (only numbers already on the card) ----------
const ratioTxt = r => (Number.isInteger(r) ? r.toFixed(1) : String(r));
export function cardWatchLinesV1(card, degree) {
  if (!isObj(card)) return [];
  const D = cap(degree), out = [];
  const add = (price, label, source) => { const p = fin(price); if (p !== null && p > 0) out.push({price: q(p), label, source}); };
  const bs = card.w2Backstop;
  if (isObj(bs)) {
    const name = typeof bs.label === "string" ? bs.label.split(" retrace")[0].trim() : "W2";
    for (const l of Array.isArray(bs.levels) ? bs.levels : []) if (fin(l?.ratio) !== null) add(l.price, `${D} ${name} ${ratioTxt(l.ratio)}`, "W2_BACKSTOP");
    add(bs.hardLimit, `${D} hard limit`, "W2_BACKSTOP_HARD_LIMIT");
  }
  for (const l of Array.isArray(card.retracementLevels) ? card.retracementLevels : []) if (fin(l?.ratio) !== null) add(l.price, `${D} W2 retrace ${ratioTxt(l.ratio)}`, "W2_RETRACEMENT_MAP");
  add(card.hardLimit?.price, `${D} hard limit`, "HARD_LIMIT");
  add(card.hardFloor?.price, `${D} hard floor`, "HARD_FLOOR");
  add(card.killRule?.price ?? card.kill?.price, `${D} kill`, "KILL_LINE");
  add(card.mustHold?.price, `${D} must hold`, "MUST_HOLD");
  add(card.w1MustHold?.price, `${D} W1 must hold`, "W1_MUST_HOLD");
  for (const l of Array.isArray(card.mustHold?.nextIfBroken) ? card.mustHold.nextIfBroken : []) add(l?.price, `${D} ${l?.label ?? "next if broken"}`, "MUST_HOLD_NEXT_IF_BROKEN");
  for (const l of Array.isArray(card.bearCase?.levels) ? card.bearCase.levels : []) add(l?.price, `${D} bear case${l?.label ? ` ${l.label}` : ""}`, "BEAR_CASE");
  for (const w of Array.isArray(card.waves) ? card.waves : []) {
    const m = w?.mark ?? (w?.wave != null ? `W${w.wave}` : "wave");
    add(w?.from?.price, `${D} ${m} start`, "WAVE_POINT");
    add(w?.to?.price, `${D} ${m} end`, "WAVE_POINT");
  }
  add(card.w1?.low?.price, `${D} W1 start`, "WAVE_POINT");
  add(card.w1?.high?.price, `${D} W1 end`, "WAVE_POINT");
  add(card.w2Low?.price, `${D} W2 low`, "WAVE_POINT");
  if (isObj(card.abc)) {
    add(card.abc.a?.end ?? card.abc.a?.price, `${D} A`, "WAVE_POINT");
    add(card.abc.b?.price, `${D} B`, "WAVE_POINT");
    add(card.abc.c?.end ?? card.abc.c?.price, `${D} C`, "WAVE_POINT");
  }
  // One line per price on this card (first label wins: structural sources come first).
  const seen = new Map();
  for (const l of out) if (!seen.has(l.price)) seen.set(l.price, l);
  return [...seen.values()];
}

// ---------- the standDown block ----------
function gateReasonText(countGate, deadCards) {
  const killed = (Array.isArray(countGate?.degreesChecked) ? countGate.degreesChecked : []).filter(d => d?.state === "KILLED");
  if (countGate?.status === "KILLED" && killed.length)
    return killed.map(d => `${cap(d.degree)} 10m close ${p2(d.killClose)} ${d.killType === "CLOSE_ABOVE" ? "above" : "below"} ${d.killKind === "MUST_HOLD" ? "must hold" : "kill"} ${p2(d.firedLine ?? d.killLine)}`).join("; ");
  if (countGate?.status === "UNKNOWN") return `count data unknown: ${(Array.isArray(countGate.reasons) ? countGate.reasons : []).join(", ") || "data missing"}`;
  if (!countGate) return "count gate missing";
  return deadCards.length ? `${deadCards.map(cap).join(" / ")} count invalidated (owner recount pending)` : "";
}
// Emergency block (owner 12/10 11:16 AZ): what broke, from the gate's own record, on the same closed 10m bar that set KILLED.
function emergencyBlock(countGate) {
  const killed = (Array.isArray(countGate?.degreesChecked) ? countGate.degreesChecked : []).filter(d => d?.state === "KILLED");
  return {
    mode: "EMERGENCY_STAND_DOWN", gateStatus: countGate?.status ?? "UNKNOWN", gateReasons: Array.isArray(countGate?.reasons) ? countGate.reasons : ["COUNT_GATE_MISSING"],
    broke: killed.map(d => ({degree: d.degree, line: fin(d.firedLine ?? d.killLine), lineKind: d.killKind ?? "KILL_LINE", lineType: d.killType ?? null,
      rule: d.killKind === "MUST_HOLD" ? (d.mustHold?.rule ?? null) : (d.killRule ?? null), ruleId: d.killKind === "MUST_HOLD" ? (d.mustHold?.countKey ?? null) : (d.countKey ?? null),
      close: fin(d.killClose), barStartUtc: d.killBarStartUtc ?? null, barCloseUtc: d.killBarCloseUtc ?? null,
      barCloseAz: Number.isFinite(Date.parse(d.killBarCloseUtc ?? "")) ? azStamp(Date.parse(d.killBarCloseUtc)) : null, source: d.killSource ?? null})),
    rulebook: "P10 (no new trades until the owner recounts) + P16 (stand down, never go quiet)",
  };
}
const inactive = (now, reason) => ({schema: STAND_DOWN_SCHEMA, principle: "P16", active: false, reason, publishedAtUtc: Number.isFinite(now) ? iso(now) : null,
  cards: {}, removesPermissionOnly: true, noExecution: true, noPermissionCreated: true});

// Pure. stored = previous store doc (or null). alertState = the reminder event state (read-only here, for nextReminderUtc).
// Returns {standDown, store}.
// seedBars10m (optional): archived closed 10m bars back to the stand-down start (first sight of an episode only), so high / low since
// and line states cover the whole episode at first deploy; without them the coverage is labelled PARTIAL_WINDOW (since <window start>).
export function evaluateStandDownV1({countGate = null, cards = null, bars10m = [], seedBars10m = null, currentPrice = null, evaluationTimeMs = null, stored = null,
  alertState = null, env = process.env, session = globexSessionV1} = {}) {
  const now = evaluationTimeMs;
  try {
    if (!Number.isFinite(now)) return {standDown: inactive(now, "NO_EVALUATION_TIME"), store: null};
    const dead = deadDegreesV1({countGate, cards});
    const gateDown = !countGate || countGate.status !== "OK";
    // Gate OK (owner recount): the stored episode is closed (written as ended), so a later failure run can never revive a replaced kill
    // (Sentinel #747 blocker). Only an open KILLED episode is held read-only below.
    if (!gateDown && !dead.length) return {standDown: inactive(now, "COUNT_GATE_OK"),
      store: stored?.episode?.ended === true ? stored : {episode: {key: null, ended: true, endedAtUtc: iso(now), endedKey: stored?.episode?.key ?? null}}};
    const status = countGate?.status ?? "UNKNOWN";
    // Sentinel #745 (1-2): an UNKNOWN run (Engine 22 build failure, gate error) while a KILLED episode is stored never overwrites it:
    // the KILLED record (start, reason, high / low since, line states) is shown read-only, plus "engine data unavailable since <t>".
    // After recovery the gate is KILLED again with the same start (stored kills), so the record continues exactly.
    if (gateDown && status === "UNKNOWN" && stored?.episode?.ended !== true && /^KILLED:/.test(String(stored?.episode?.key ?? ""))
      && Number.isFinite(Date.parse(stored?.episode?.sinceUtc ?? "")))
      return {standDown: heldKilledV1({stored, countGate, currentPrice, now, alertState, env, session}), store: null};
    // Episode: the gate's own status + since (KILLED: earliest kill close, stable), else the first run that saw the card dead.
    const gateSince = Date.parse(countGate?.statusSinceUtc ?? "");
    const prevEp = isObj(stored?.episode) ? stored.episode : null;
    const cardOnly = !gateDown;
    const key = cardOnly ? `CARD:${dead.join("+")}` : `${status}:${Number.isFinite(gateSince) ? iso(gateSince) : "?"}`;
    const same = prevEp && prevEp.key === key;
    const sinceMs = !cardOnly && Number.isFinite(gateSince) ? gateSince : same && Number.isFinite(Date.parse(prevEp.sinceUtc)) ? Date.parse(prevEp.sinceUtc) : now;
    const st = same ? stored : null;
    // In-process bars win over archived ones for the same start (listed first; settledBars keeps the first per start).
    const bars = settledBars(!st && Array.isArray(seedBars10m) && seedBars10m.length ? [...(Array.isArray(bars10m) ? bars10m : []), ...seedBars10m] : bars10m, now);
    const after = bars.filter(b => b.t + BAR > sinceMs); // bars that CLOSE after the stand-down start
    // Reference price at the start: the bar closing at the start, else the gate's kill close, else the stored ref, else the first bar.
    const startBar = bars.find(b => b.t + BAR === sinceMs);
    const killClose = (Array.isArray(countGate?.degreesChecked) ? countGate.degreesChecked : []).find(d => d?.state === "KILLED" && fin(d.killClose) !== null)?.killClose ?? null;
    const ref = fin(st?.refPrice) ?? fin(startBar?.c) ?? fin(killClose) ?? fin(after[0]?.c) ?? fin(currentPrice);
    // High / low since (closed 10m bars, merged with the store so a short bar window never loses them).
    let high = isObj(st?.high) && fin(st.high.price) !== null ? st.high : null, low = isObj(st?.low) && fin(st.low.price) !== null ? st.low : null;
    // Coverage of high / low since: FULL when the bar that closed at the start was seen (now or when the store began), else from the
    // first bar seen after the start (PARTIAL_WINDOW).
    const firstSeen = bars.find(x => x.t + BAR >= sinceMs);
    const highLowFromMs = Number.isFinite(Date.parse(st?.highLowFromUtc ?? "")) ? Date.parse(st.highLowFromUtc)
      : firstSeen ? Math.max(sinceMs, firstSeen.t + BAR) : now;
    const coverage = highLowFromMs <= sinceMs ? "FULL" : "PARTIAL_WINDOW";
    // The bar that closed at the start (the break bar) counts for high / low since.
    for (const b of bars.filter(x => x.t + BAR >= sinceMs)) {
      if (!high || b.h > high.price) high = {price: b.h, barStartUtc: iso(b.t), barCloseUtc: iso(b.t + BAR)};
      if (!low || b.l < low.price) low = {price: b.l, barStartUtc: iso(b.t), barCloseUtc: iso(b.t + BAR)};
    }
    // Dead-card maps: one line per price across degrees (higher degree first).
    const storedLines = isObj(st?.lines) ? st.lines : {};
    const lines = {}, nextLines = {}, used = new Set();
    for (const degree of dead) {
      const list = [];
      for (const l of cardWatchLinesV1(cards?.[degree], degree)) {
        if (used.has(l.price)) continue;
        used.add(l.price);
        const id = `${degree}:${l.price}`;
        const s0 = isObj(storedLines[id]) ? storedLines[id] : null;
        // Re-arm (Sentinel #744 follow-up): after a 10m close through, the line is watched from the other side, so a reclaim (10m close
        // back through) breaks it again and a wick back is a flag. side = the side the line is armed against now; touchDir = the direction
        // of the last event. legId carries the crossing count from the 2nd crossing on (the #708 path sees a new break as a new state;
        // a first break keeps the #744 shape, so nothing re-alerts at deploy).
        const flip = x => (x === "BELOW" ? "ABOVE" : "BELOW");
        let stt;
        if (s0 && ["BREACHED_BY_WICK", "BROKEN"].includes(s0.status)) {
          stt = {...s0};
          if (!Number.isFinite(stt.crossings)) stt = stt.status === "BROKEN" // #744 store: a break without re-arm
            ? {...stt, side: flip(stt.side), crossings: 1, touchDir: stt.side === "BELOW" ? "below" : "above"}
            : {...stt, crossings: 0, touchDir: stt.side === "BELOW" ? "below" : "above"};
        } else stt = {side: s0?.side ?? (ref !== null && l.price > ref ? "ABOVE" : "BELOW"), status: "WATCH", crossings: 0};
        const fromMs = Date.parse(stt.barStartUtc ?? "");
        for (const b of after) {
          if (Number.isFinite(fromMs) && b.t <= fromMs) continue;
          const sd = stt.side;
          const through = sd === "BELOW" ? b.c < l.price : b.c > l.price;
          const wick = sd === "BELOW" ? b.l <= l.price : b.h >= l.price;
          const ev = {barStartUtc: iso(b.t), close: b.c, extreme: sd === "BELOW" ? b.l : b.h, touchDir: sd === "BELOW" ? "below" : "above"};
          if (through) stt = {...ev, side: flip(sd), status: "BROKEN", crossings: stt.crossings + 1};
          else if (wick && stt.status !== "BREACHED_BY_WICK") stt = {...ev, side: sd, status: "BREACHED_BY_WICK", crossings: stt.crossings};
        }
        const side = stt.side;
        nextLines[id] = stt;
        list.push({key: `sd-${l.price}`, price: l.price, label: l.label, source: l.source, side, status: stt.status,
          rule: `${side === "BELOW" ? "10m close below" : "10m close above"} ${p2(l.price)} = break; a wick = flag`,
          levelType: STANDDOWN_LEVEL_TYPE, notWaveEnding: true, crossings: stt.crossings, ...(stt.crossings >= 2 ? {legId: `x${stt.crossings}`} : {}),
          ...(stt.status !== "WATCH" ? {touchBarStartUtc: stt.barStartUtc, touchEvidenceType: "ES_10M_COMPLETED_OHLC", touchClose: stt.close, touchExtreme: stt.extreme, touchDir: stt.touchDir} : {})});
      }
      list.sort((a, b) => b.price - a.price);
      if (list.length) lines[degree] = list;
    }
    const all = Object.values(lines).flat();
    const px = fin(currentPrice) ?? fin(bars[bars.length - 1]?.c);
    const nearest = side => {
      if (px === null) return null;
      const c = all.filter(l => (side === "above" ? l.price > px : l.price < px)).sort((a, b) => Math.abs(a.price - px) - Math.abs(b.price - px))[0];
      return c ? {price: c.price, label: c.label} : null;
    };
    const settings = standDownSettingsV1(env);
    const cad = reminderCadenceV1(now, settings, session);
    const lastSent = Date.parse(isObj(alertState) && alertState.episodeKey === key ? alertState.lastReminderSentUtc ?? "" : "");
    const paused = settings.pauseUntilMs !== null && now < settings.pauseUntilMs;
    // UNKNOWN waits for the gate's own debounce (alert.ready: 2 runs / 5 min, countGateV1) before its first reminder; KILLED and
    // card-only episodes are immediate (Sentinel #744 follow-up).
    const ready = cardOnly || status !== "UNKNOWN" || countGate?.alert?.ready === true;
    const nextReminderUtc = !settings.enabled || !cad.open || !ready ? null : paused ? iso(settings.pauseUntilMs)
      : Number.isFinite(lastSent) ? iso(Math.max(now, lastSent + cad.intervalMin * 60000 - REMINDER_TOLERANCE_MS)) : iso(now);
    const reason = gateReasonText(countGate, dead);
    const standDown = {
      schema: STAND_DOWN_SCHEMA, principle: "P16", active: true, status, episodeKey: key,
      sinceUtc: iso(sinceMs), sinceAz: azStamp(sinceMs), reason, deadDegrees: dead,
      emergency: emergencyBlock(countGate),
      // Owner 12/10 11:16 AZ asked for ranked alternate counts; not built in this PR (see ENGINE22.md "Stand down"): never invented here.
      recountCandidates: {status: "NOT_BUILT", label: "no valid alternate published", candidates: []},
      price: px, priceSource: fin(currentPrice) !== null ? "ES_CURRENT_PRICE" : px !== null ? "ES_10M_COMPLETED_OHLC" : null,
      refPrice: ref, highSince: high, lowSince: low, highLowSource: "ES_10M_COMPLETED_OHLC",
      highLowCoverage: coverage, highLowFromUtc: iso(highLowFromMs), highLowFromAz: azStamp(highLowFromMs),
      nearestLines: {above: nearest("above"), below: nearest("below")},
      cards: lines,
      reminder: {enabled: settings.enabled, ready, ...(ready ? {} : {waitReason: "UNKNOWN_DEBOUNCE_GATE_ALERT_NOT_READY"}), paused, pauseUntilUtc: settings.pauseUntilMs !== null ? iso(settings.pauseUntilMs) : null,
        session: cad.open ? (cad.rth ? "RTH" : "ETH") : "CLOSED", intervalMin: cad.intervalMin, rthMin: settings.rthMin, ethMin: settings.ethMin,
        lastSentUtc: Number.isFinite(lastSent) ? iso(lastSent) : null, nextReminderUtc},
      extremeStep: settings.extremeStep,
      stopsWhen: "the count gate returns to OK (owner recount for every dead degree)",
      publishedAtUtc: iso(now), removesPermissionOnly: true, noExecution: true, noPermissionCreated: true,
    };
    return {standDown, store: {episode: {key, sinceUtc: iso(sinceMs)}, refPrice: ref, high, low, highLowFromUtc: iso(highLowFromMs), lines: nextLines,
      // The KILLED record kept for UNKNOWN runs (read-only there): what the reminders and the block show while data is unavailable.
      ...(status === "KILLED" ? {killed: {reason, deadDegrees: dead, emergency: standDown.emergency, cards: lines, coverage}} : {})}};
  } catch (err) {
    return {standDown: {...inactive(now, `STAND_DOWN_ERROR: ${String(err?.message || err).slice(0, 120)}`)}, store: null};
  }
}

// The stored KILLED episode during an UNKNOWN run: read-only view (no bar updates, nothing written).
function heldKilledV1({stored, countGate, currentPrice, now, alertState, env, session}) {
  // A store written before this record existed (#744 / #745): start and high / low kept, reason generic, no map.
  const k = isObj(stored.killed) ? stored.killed : {reason: "count gate KILLED"}, key = stored.episode.key, sinceMs = Date.parse(stored.episode.sinceUtc);
  const cards = isObj(k.cards) ? k.cards : {};
  const all = Object.values(cards).flat().filter(l => fin(l?.price) !== null);
  const px = fin(currentPrice);
  const nearest = side => {
    if (px === null) return null;
    const c = all.filter(l => (side === "above" ? l.price > px : l.price < px)).sort((a, b) => Math.abs(a.price - px) - Math.abs(b.price - px))[0];
    return c ? {price: c.price, label: c.label} : null;
  };
  const settings = standDownSettingsV1(env);
  const cad = reminderCadenceV1(now, settings, session);
  const lastSent = Date.parse(isObj(alertState) && alertState.episodeKey === key ? alertState.lastReminderSentUtc ?? "" : "");
  const paused = settings.pauseUntilMs !== null && now < settings.pauseUntilMs;
  const unavailMs = Date.parse(countGate?.statusSinceUtc ?? "");
  const fromMs = Date.parse(stored.highLowFromUtc ?? "");
  return {
    schema: STAND_DOWN_SCHEMA, principle: "P16", active: true, status: "KILLED", gateStatusNow: countGate?.status ?? "UNKNOWN", episodeKey: key,
    sinceUtc: iso(sinceMs), sinceAz: azStamp(sinceMs), reason: k.reason ?? "", deadDegrees: Array.isArray(k.deadDegrees) ? k.deadDegrees : [],
    dataUnavailable: true, heldKilledReadOnly: true,
    dataUnavailableSinceUtc: Number.isFinite(unavailMs) ? iso(unavailMs) : null, dataUnavailableSinceAz: Number.isFinite(unavailMs) ? azStamp(unavailMs) : null,
    dataUnavailableReasons: Array.isArray(countGate?.reasons) ? countGate.reasons : [],
    emergency: {...(isObj(k.emergency) ? k.emergency : {}), gateStatusNow: countGate?.status ?? "UNKNOWN", gateReasonsNow: Array.isArray(countGate?.reasons) ? countGate.reasons : []},
    recountCandidates: {status: "NOT_BUILT", label: "no valid alternate published", candidates: []},
    price: px, priceSource: px !== null ? "ES_CURRENT_PRICE" : null,
    refPrice: fin(stored.refPrice), highSince: isObj(stored.high) ? stored.high : null, lowSince: isObj(stored.low) ? stored.low : null, highLowSource: "ES_10M_COMPLETED_OHLC",
    highLowCoverage: k.coverage ?? (Number.isFinite(fromMs) && fromMs <= sinceMs ? "FULL" : "PARTIAL_WINDOW"),
    // No bars are read while data is unavailable: high / low are frozen at the last KILLED run (Sentinel #747).
    highLowFrozen: true, highLowThroughUtc: Number.isFinite(unavailMs) ? iso(unavailMs) : null, highLowThroughAz: Number.isFinite(unavailMs) ? azStamp(unavailMs) : null,
    highLowFromUtc: Number.isFinite(fromMs) ? iso(fromMs) : null, highLowFromAz: Number.isFinite(fromMs) ? azStamp(fromMs) : null,
    nearestLines: {above: nearest("above"), below: nearest("below")}, cards,
    reminder: {enabled: settings.enabled, ready: true, paused, pauseUntilUtc: settings.pauseUntilMs !== null ? iso(settings.pauseUntilMs) : null,
      session: cad.open ? (cad.rth ? "RTH" : "ETH") : "CLOSED", intervalMin: cad.intervalMin, rthMin: settings.rthMin, ethMin: settings.ethMin,
      lastSentUtc: Number.isFinite(lastSent) ? iso(lastSent) : null,
      nextReminderUtc: !settings.enabled || !cad.open ? null : paused ? iso(settings.pauseUntilMs)
        : Number.isFinite(lastSent) ? iso(Math.max(now, lastSent + cad.intervalMin * 60000 - REMINDER_TOLERANCE_MS)) : iso(now)},
    extremeStep: settings.extremeStep,
    stopsWhen: "the count gate returns to OK (owner recount for every dead degree)",
    publishedAtUtc: iso(now), removesPermissionOnly: true, noExecution: true, noPermissionCreated: true,
  };
}

// ---------- stores ----------
function readJson(p, schema) {
  if (typeof p !== "string" || !path.isAbsolute(p)) return null;
  try { const d = JSON.parse(fs.readFileSync(p, "utf8")); return isObj(d) && d.schema === schema ? d : null; }
  catch (err) { if (err?.code !== "ENOENT") console.warn(`[engine22 standDown] store unreadable: ${err?.message || err}`); return null; }
}
function writeJson(p, schema, doc) {
  if (typeof p !== "string" || !path.isAbsolute(p)) return false;
  try {
    fs.mkdirSync(path.dirname(p), {recursive: true});
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({...doc, schema}));
    fs.renameSync(tmp, p);
    return true;
  } catch (err) { console.warn(`[engine22 standDown] store write failed: ${err?.message || err}`); return false; }
}
const memory = {store: null, events: null};
export function resetStandDownMemoryForTests() { memory.store = null; memory.events = null; }
export const defaultStandDownStorePath = transitionStorePath =>
  typeof transitionStorePath === "string" && path.isAbsolute(transitionStorePath) ? transitionStorePath.replace(/\.json$/, "") + "-standdown.json" : null;
// ---------- E6 acknowledgement (owner 12/15) ----------
// The dispatcher records the Pushover emergency receipt of the last escalated reminder; before the next run it asks Pushover whether
// the owner acknowledged it. Acknowledged = the episode's later reminders are plain (still every 30 min until the owner answers).
const evState = statePath => (typeof statePath === "string" && path.isAbsolute(statePath) ? readJson(statePath, STAND_DOWN_EVENTS_SCHEMA) : memory.events);
const evSave = (statePath, doc) => { if (typeof statePath === "string" && path.isAbsolute(statePath)) writeJson(statePath, STAND_DOWN_EVENTS_SCHEMA, doc); else memory.events = {...doc, schema: STAND_DOWN_EVENTS_SCHEMA}; };
export function recordStandDownReceiptV1({statePath = null, episodeKey, receipt, nowMs = Date.now()} = {}) {
  try {
    const st = evState(statePath);
    if (!st || st.episodeKey !== episodeKey || typeof receipt !== "string" || !receipt) return false;
    evSave(statePath, {...st, lastReceipt: receipt, lastReceiptAtUtc: iso(nowMs), lastReceiptCheckUtc: null});
    return true;
  } catch { return false; }
}
export async function refreshStandDownAckV1({statePath = null, getReceipt = null, nowMs = Date.now(), minCheckMs = 60000, log = console.warn} = {}) {
  try {
    const st = evState(statePath);
    if (!st || !st.episodeKey || st.acknowledged === true || !st.lastReceipt || typeof getReceipt !== "function") return st?.acknowledged === true;
    const lastChk = Date.parse(st.lastReceiptCheckUtc ?? "");
    if (Number.isFinite(lastChk) && nowMs - lastChk < minCheckMs) return false;
    const r = await getReceipt(st.lastReceipt).catch(() => null);
    const ack = r?.ok === true && Number(r.acknowledged) === 1;
    const cur = evState(statePath) ?? st;
    if (cur.episodeKey !== st.episodeKey) return false;
    evSave(statePath, {...cur, lastReceiptCheckUtc: iso(nowMs), ...(ack ? {acknowledged: true, acknowledgedAtUtc: iso(Number(r.acknowledged_at) > 0 ? Number(r.acknowledged_at) * 1000 : nowMs)} : {})});
    if (ack) { try { log(`[engine22 standDown] owner acknowledged ${st.episodeKey}`); } catch {} }
    return ack;
  } catch { return false; }
}
export const standDownEventsPathFromAlerts = alertsPath =>
  typeof alertsPath === "string" && path.isAbsolute(alertsPath) ? alertsPath.replace(/\.json$/, "") + "-standdown.json" : null;
const LIVE_WINDOW_MS = 30 * 60000;
const isLive = (ev, now) => Number.isFinite(ev) && Number.isFinite(now) && Math.abs(now - ev) <= LIVE_WINDOW_MS;

// Snapshot layer: reads the store, evaluates, writes it (live evaluations only; Replay never moves it). Never throws.
// Archived closed 10m bars from the stand-down start (server disk only; licensed data never in the repo). [] when there is no archive.
// Only bars of the live bar contract (Sentinel #745: the ESZ6 -> ESH7 roll): unknown live contract, or any archived bar of another /
// unknown contract in the window, = no seed (PARTIAL_WINDOW).
const contractOf = c => { const m = /^M?ES([HMUZ])(\d{1,4})$/.exec(String(c ?? "").trim().toUpperCase().replace(/^\//, "").split(":")[0]); return m ? `ES${m[1]}${m[2].slice(-1)}` : null; };
export function archiveSeedBarsV1({sinceMs, nowMs, env = process.env, readArchiveFn = readArchive, liveContract = null} = {}) {
  try {
    const root = archiveRoot(env), live = contractOf(liveContract);
    if (!root || !live || !Number.isFinite(sinceMs) || !Number.isFinite(nowMs) || sinceMs > nowMs) return [];
    const bars = readArchiveFn({root, tf: "10m", from: sessionDateAz(Math.floor((sinceMs - BAR) / 1000)), to: sessionDateAz(Math.floor(nowMs / 1000))});
    const win = (Array.isArray(bars) ? bars : []).filter(b => Number(b?.time) * 1000 + BAR >= sinceMs);
    return win.every(b => contractOf(b?.contract) === live) ? win : [];
  } catch { return []; }
}
export function applyStandDownV1({countGate = null, cards = null, bars10m = [], currentPrice = null, evaluationTimeMs = null, storePath = null,
  alertsStatePath = null, nowMs = Date.now(), env = process.env, session = globexSessionV1, readArchiveFn = readArchive, liveContract = null} = {}) {
  try {
    const live = isLive(evaluationTimeMs, nowMs);
    const persist = typeof storePath === "string" && path.isAbsolute(storePath);
    const stored = live ? (persist ? readJson(storePath, STAND_DOWN_STORE_SCHEMA) : memory.store) : null;
    const evPath = standDownEventsPathFromAlerts(alertsStatePath);
    const alertState = evPath ? readJson(evPath, STAND_DOWN_EVENTS_SCHEMA) : memory.events;
    // First sight of a gate episode (no stored high / low for it): seed from the bar archive back to the stand-down start.
    const gateSince = Date.parse(countGate?.statusSinceUtc ?? "");
    const firstSight = live && countGate && countGate.status !== "OK" && countGate.status !== "UNKNOWN" && Number.isFinite(gateSince) && !(stored?.episode?.sinceUtc && Date.parse(stored.episode.sinceUtc) === gateSince && stored?.high);
    const seedBars10m = firstSight ? archiveSeedBarsV1({sinceMs: gateSince, nowMs: evaluationTimeMs, env, readArchiveFn, liveContract}) : null;
    const {standDown, store} = evaluateStandDownV1({countGate, cards, bars10m, seedBars10m, currentPrice, evaluationTimeMs, stored, alertState, env, session});
    if (live && !standDown?.heldKilledReadOnly) { // the KILLED record is read-only during UNKNOWN runs
      if (persist) { if (store && JSON.stringify({...store, schema: STAND_DOWN_STORE_SCHEMA}) !== JSON.stringify(stored)) writeJson(storePath, STAND_DOWN_STORE_SCHEMA, store); }
      else memory.store = store ? {...store, schema: STAND_DOWN_STORE_SCHEMA} : null;
    }
    return standDown;
  } catch (err) {
    return inactive(evaluationTimeMs, `STAND_DOWN_ERROR: ${String(err?.message || err).slice(0, 120)}`);
  }
}

// ---------- phone events (reminders + new extremes) ----------
// Unknown values are left out, never printed as "?" (Sentinel #745).
export function standDownReminderText(sd) {
  const n = sd?.nearestLines ?? {};
  const parts = [`ES Engine 22: STAND DOWN since ${sd?.sinceAz ?? "unknown time"}${sd?.reason ? ` (${sd.reason})` : ""}`];
  if (sd?.dataUnavailableSinceAz) parts.push(`engine data unavailable since ${sd.dataUnavailableSinceAz}`);
  else if (sd?.dataUnavailable) parts.push("engine data unavailable");
  if (fin(sd?.price) !== null) parts.push(`price ${p2(sd.price)}`);
  const hi = fin(sd?.highSince?.price), lo = fin(sd?.lowSince?.price);
  if (hi !== null || lo !== null) {
    const since = sd?.highLowCoverage === "PARTIAL_WINDOW" && sd?.highLowFromAz ? `since ${sd.highLowFromAz}` : "since then";
    const hl = [hi !== null ? `high ${p2(hi)}` : null, lo !== null ? `low ${p2(lo)}` : null].filter(Boolean).join(" / ");
    parts.push(sd?.highLowFrozen ? `${since} ${hl} through ${sd.highLowThroughAz ?? "the last good data"} (frozen: data unavailable)` : `${since} ${hl}`);
  }
  const nl = [n.above ? `above ${p2(n.above.price)}` : null, n.below ? `below ${p2(n.below.price)}` : null].filter(Boolean);
  if (nl.length) parts.push(`nearest lines: ${nl.join(", ")}`);
  parts.push("owner recount needed");
  return parts.join(" — ").replace(/\b(buy|sell)\b/gi, "-");
}
const extremeText = (sd, dir, x) => {
  const n = sd?.nearestLines ?? {};
  return `ES Engine 22: STAND DOWN new ${dir === "LOW" ? "low" : "high"} ${p2(x.price)} (10m bar closed ${azStamp(Date.parse(x.barCloseUtc))}) since ${sd?.sinceAz ?? "?"} — nearest lines: above ${n.above ? p2(n.above.price) : "none"}, below ${n.below ? p2(n.below.price) : "none"} — owner recount needed`;
};

// One step per dispatch run. isDone(id) -> "SENT" | "GAVE_UP" | null; sentAtMs(id) -> ms of the SENT record or NaN.
// Reminder: due when the episode has none sent yet, or the interval (minus 2 min) has passed since the last one sent; id = episode + the
// interval slot, so even with a lost state file the sent store allows at most one per slot. No reminder while Globex is closed, while
// paused, or when the switch is off. New extremes: seeded on first sight of the episode (no history burst), then one event each time the
// closed-bar low (high) goes a step beyond the last alerted one; queued until sent (dropped after 3 bars, logged).
export function standDownEventsV1({standDown = null, evaluationTimeMs, nowMs = Date.now(), statePath = null, isDone = () => null, sentAtMs = () => NaN,
  env = process.env, session = globexSessionV1, log = console.warn} = {}) {
  const say = m => { try { log(m); } catch {} };
  try {
    const persist = typeof statePath === "string" && path.isAbsolute(statePath);
    const prev = persist ? readJson(statePath, STAND_DOWN_EVENTS_SCHEMA) : memory.events;
    const save = doc => { if (persist) writeJson(statePath, STAND_DOWN_EVENTS_SCHEMA, doc); else memory.events = {...doc, schema: STAND_DOWN_EVENTS_SCHEMA}; };
    if (!standDown?.active) {
      if (prev && prev.episodeKey !== null) save({episodeKey: null, endedAtUtc: iso(evaluationTimeMs)});
      return [];
    }
    const settings = standDownSettingsV1(env);
    if (!settings.enabled) return [];
    if (standDown.reminder?.ready === false) return []; // UNKNOWN still in the gate's debounce: nothing yet, no state started
    const key = standDown.episodeKey;
    let st = prev && prev.episodeKey === key ? {...prev} : {episodeKey: key, lastReminderSentUtc: null, lastReminderId: null,
      lastAlertedLow: fin(standDown.lowSince?.price) ?? fin(standDown.refPrice), lastAlertedHigh: fin(standDown.highSince?.price) ?? fin(standDown.refPrice), pending: []};
    // A reminder sent since the last run: record its sent time.
    if (st.lastReminderId && isDone(st.lastReminderId) === "SENT") {
      const at = sentAtMs(st.lastReminderId);
      if (Number.isFinite(at) && !(Date.parse(st.lastReminderSentUtc ?? "") >= at)) st.lastReminderSentUtc = iso(at);
    }
    const events = [];
    const sinceTag = tag(Date.parse(standDown.sinceUtc));
    // New extremes.
    const step = settings.extremeStep;
    const lo = standDown.lowSince, hi = standDown.highSince;
    if (fin(lo?.price) !== null && fin(st.lastAlertedLow) !== null && lo.price <= st.lastAlertedLow - step) {
      st.pending = [...(st.pending ?? []), {id: `${STANDDOWN_EXTREME_KIND}:${sinceTag}:LOW:${lo.price}`, dir: "LOW", price: lo.price, barCloseUtc: lo.barCloseUtc}];
      st.lastAlertedLow = lo.price;
    }
    if (fin(hi?.price) !== null && fin(st.lastAlertedHigh) !== null && hi.price >= st.lastAlertedHigh + step) {
      st.pending = [...(st.pending ?? []), {id: `${STANDDOWN_EXTREME_KIND}:${sinceTag}:HIGH:${hi.price}`, dir: "HIGH", price: hi.price, barCloseUtc: hi.barCloseUtc}];
      st.lastAlertedHigh = hi.price;
    }
    st.pending = (st.pending ?? []).filter(p => {
      const done = isDone(p.id);
      if (done === "SENT") return false;
      if (done === "GAVE_UP") { say(`[engine22 standDown] dropped ${p.id} (send attempts exhausted)`); return false; }
      if (evaluationTimeMs - Date.parse(p.barCloseUtc ?? "") > MAX_EXTREME_QUEUE_BARS * BAR + SETTLE_MS) { say(`[engine22 standDown] dropped ${p.id} (more than ${MAX_EXTREME_QUEUE_BARS} bars old, not sent)`); return false; }
      return true;
    });
    for (const p of st.pending) events.push({id: p.id, kind: STANDDOWN_EXTREME_KIND, high: true,
      alert: {title: `Engine 22: STAND DOWN new ${p.dir === "LOW" ? "low" : "high"} ${p2(p.price)}`, message: extremeText(standDown, p.dir, p)}});
    // Reminder.
    const cad = reminderCadenceV1(evaluationTimeMs, settings, session);
    const paused = settings.pauseUntilMs !== null && evaluationTimeMs < settings.pauseUntilMs;
    if (cad.open && !paused) {
      const ivMs = cad.intervalMin * 60000;
      const last = Date.parse(st.lastReminderSentUtc ?? "");
      if (!Number.isFinite(last) || evaluationTimeMs - last >= ivMs - REMINDER_TOLERANCE_MS) {
        const slot = Math.floor(evaluationTimeMs / ivMs) * ivMs;
        const id = `${STANDDOWN_REMINDER_KIND}:${sinceTag}:${cad.intervalMin}m:${tag(slot)}`;
        if (isDone(id) === null) {
          st.lastReminderId = id;
          // E6 (owner 12/15): until the owner taps Acknowledge every reminder is a repeating emergency alarm; after that a plain
          // reminder every 30 min until he answers (a recount ends the episode; "hold" = ENGINE22_STANDDOWN_REMINDERS_PAUSE_UNTIL).
          const escalate = st.acknowledged !== true;
          events.push({id, kind: STANDDOWN_REMINDER_KIND, high: true, escalate, episodeKey: key, intervalMin: cad.intervalMin,
            alert: {title: escalate ? "Engine 22: COUNT DEAD — your answer needed (tap Acknowledge)" : "Engine 22: COUNT DEAD — still waiting for your recount",
              message: standDownReminderText(standDown)}});
        }
      }
    }
    if (JSON.stringify({...st, schema: STAND_DOWN_EVENTS_SCHEMA}) !== JSON.stringify(prev)) save(st);
    return events;
  } catch (err) {
    say(`[engine22 standDown] events skipped: ${err?.message || err}`);
    return [];
  }
}
