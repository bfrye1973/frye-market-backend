// Engine 3 v7 — SOURCE READERS for Engine 22 (R5 read-order structure). Moved here unchanged from decision.js
// (normalizeEngine22Submicro) and fibSiren.js (normalizeEngine22Fib) so that only v7/context.js reads Engine 22.
// decision.js / fibSiren.js re-export them for Engine 4 v8, Engine 18 and the tests (same behaviour).
import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
// decision.js helper (used by normalizeEngine22Submicro)
const toMs = (x) => {
  if (x === null || x === undefined || x === "") return null;
  if (typeof x === "number") return x < 1e12 ? x * 1000 : x;
  const p = Date.parse(String(x));
  return Number.isFinite(p) ? p : null;
};
// fibSiren.js helper (used by normalizeEngine22Fib)
const toMsF = (x) => (typeof x === "number" ? (x < 1e12 ? x * 1000 : x) : Number.isFinite(Date.parse(String(x ?? ""))) ? Date.parse(String(x)) : null);

// ---- Engine 22 Submicro context (rule 13) ---------------------------------
// Clean interface: pass `engine22Submicro` already normalized, or the in-process
// `engine22WaveStrategy` (built earlier in the same snapshot cycle). No network.
// Point in time: a wave end counts only from when Engine 22 published it
// (scenario bHigh.confirmedAtUtc, or a publishFromUtc on the card; else the first
// cycle v7 saw it, kept in `seen`), and only for engine22WaveEndMaxAgeMs.
// R3 fix (Sentinel #536 finding 1): "first seen by v7" is NOT a publish time. A replay
// fed a later card would see the wave end hours before Engine 22 published it. Such a
// wave end is kept for display, flagged UNKNOWN_PUBLISH_TIME, and never raises a grade
// or gives the A++ GO (neither does the C label / trend derived from it). Only an
// explicit publish / known-at time <= the evaluation time does (`publishTimeKnown`).
// Normalized input: waveEnd.publishedAtMs / knownAtMs / atMs is the caller's known-at
// time (an as-of feed); `publishTimeKnown: false` on it marks it unknown.
// A missing wave direction is UNKNOWN (never defaults to DOWN).
// TODO(Engine 22 Manager): confirm this reading of the Submicro card
// (currentWavelength.ownerNov29LowerDegree.submicro: stage/activeWave/direction,
// scenarios.w4AbcBuilding.bHigh, A16 w4BHigh). Shapes change as the owner relabels waves;
// anything unrecognised returns available=false and Engine 3 works on price alone.
const dirWord = (x) => { const v = String(x ?? "").toUpperCase(); return v === "UP" || v === "DOWN" ? v : null; };
export function normalizeEngine22Submicro({ engine22Submicro = null, engine22WaveStrategy = null, now = null, seen = null, config = ENGINE3_V7_CONFIG } = {}) {
  const seenNext = seen && typeof seen === "object" ? { ...seen } : {};
  const off = (reason) => ({ available: false, reason, phase: "UNKNOWN", wave: null, waveDirection: null, expectedNextDirection: null, waveEnd: null, trendDirection: null, gradeFromWaveEnd: false, flags: [], seen: seenNext });
  // known: Engine 22 had published it by now; age: from the wave-end bar itself when
  // the card gives its time (Sentinel N4), else from when it was published.
  const fresh = (knownAt, ageFrom = knownAt) => knownAt !== null && knownAt <= now && Number.isFinite(ageFrom) && now - ageFrom <= config.decision.engine22WaveEndMaxAgeMs;
  const azBarEnd = (dateAz, timeAz, barMs = 10 * 60000) => {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(String(dateAz ?? "")) && /^\d{1,2}:\d{2}/.test(String(timeAz ?? "")) ? Date.parse(`${dateAz}T${String(timeAz).padStart(5, "0").slice(0, 5)}:00-07:00`) : NaN;
    return Number.isFinite(t) ? t + barMs : null;
  };
  try {
    if (!Number.isFinite(now)) return off("NO_EVALUATION_TIME");
    if (engine22Submicro && typeof engine22Submicro === "object") {
      const asOf = toMs(engine22Submicro.asOfMs ?? engine22Submicro.asOf);
      if (asOf === null || asOf > now) return off("ENGINE22_TIME_INVALID_OR_FUTURE");
      if (now - asOf > config.decision.engine22MaxAgeMs) return off("ENGINE22_STALE");
      const we = engine22Submicro.waveEnd;
      const weAt = toMs(we?.publishedAtMs ?? we?.knownAtMs ?? we?.atMs ?? we?.at);
      const weKnown = we?.publishTimeKnown !== false && weAt !== null;
      const weOk = we && num(we.price) !== null && fresh(weAt);
      return {
        available: true, reason: "ENGINE22_SUBMICRO_CONTEXT", source: "NORMALIZED_INPUT",
        phase: ["CORRECTION", "TREND"].includes(engine22Submicro.phase) ? engine22Submicro.phase : "UNKNOWN",
        wave: engine22Submicro.wave ?? null,
        waveDirection: dirWord(engine22Submicro.waveDirection),
        expectedNextDirection: dirWord(engine22Submicro.expectedNextDirection),
        waveEnd: weOk ? { price: num(we.price), wave: we.wave ?? null, atMs: weAt, publishTimeKnown: weKnown, knownAtSource: weKnown ? "NORMALIZED_INPUT" : "UNKNOWN_PUBLISH_TIME" } : null,
        trendDirection: dirWord(engine22Submicro.trendDirection) ?? dirWord(engine22Submicro.expectedNextDirection) ?? (engine22Submicro.phase === "TREND" ? dirWord(engine22Submicro.waveDirection) : null),
        // The normalized feed's trend is its own published read, not derived from an unknown-time wave end.
        gradeFromWaveEnd: true,
        flags: weOk && !weKnown ? ["WAVE_END_UNKNOWN_PUBLISH_TIME"] : [],
        seen: seenNext,
      };
    }
    const m = engine22WaveStrategy?.currentWavelength?.ownerNov29LowerDegree?.submicro;
    if (!m || typeof m !== "object") return off("SUBMICRO_NOT_IN_SNAPSHOT");
    if (m.ownerCountStatus === "INVALIDATED_CONFIRMED") return off("SUBMICRO_COUNT_INVALID_RECOUNT_PENDING");
    const stage = String(m.stage ?? ""), wave = String(m.activeWave ?? "").toUpperCase();
    const correction = /W2|W4|ABC|CORRECT/.test(stage.toUpperCase()) || ["2", "4", "W2", "W4", "A", "B", "C"].includes(wave);
    const trend = /W1|W3|W5|IMPULSE/.test(stage.toUpperCase()) || ["1", "3", "5", "W1", "W3", "W5"].includes(wave);
    const corrDir = dirWord(m.direction); // UNKNOWN when absent
    const sb = m.scenarios?.w4AbcBuilding?.bHigh;
    let bPrice = null, bAt = null, bAge = null, bPublished = false;
    if (num(sb?.price) !== null) {
      bPrice = num(sb.price); bAt = toMs(sb.confirmedAtUtc); bPublished = bAt !== null;
      const bs = toMs(sb.barStartUtc); bAge = bs !== null ? bs + 10 * 60000 : bAt;
    } else if (num(m.w4BHigh?.price) !== null) {
      bPrice = num(m.w4BHigh.price);
      const key = `w4BHigh|${bPrice}`;
      const pub = toMs(m.w4BHigh.publishFromUtc ?? m.w4BHigh.visibleFromUtc);
      if (pub !== null) { bAt = pub; bPublished = true; }
      // First cycle v7 saw it: correct live (causal), a lookahead in a replay fed a later card. Display only.
      else { if (!Number.isFinite(seenNext[key])) seenNext[key] = now; bAt = seenNext[key]; }
      bAge = azBarEnd(m.w4BHigh.dateAz, m.w4BHigh.timeAz) ?? bAt; // the card's own bar time never restarts
      bAt = Math.max(bAt, bAge ?? -Infinity);
    }
    // Owner-marked wave points (R1, OWNER-OPEN `ownerWavePointsNoAge`): the owner's B stays valid for the
    // trend and the wave label until Engine 22 changes the count (or the kill level hits, Part 5 input);
    // the 6 h age limit applies only to the "wave end at the zone" grade raise.
    const ownerMarked = bPrice !== null && (Boolean(m.w4BHigh) || m.scenarios?.w4AbcBuilding?.bHigh?.rule === "OWNER_MARKED");
    const bKnown = bPrice !== null && fresh(bAt, bAge);
    const bLive = bKnown || (config.decision.ownerWavePointsNoAge && ownerMarked && bAt !== null && bAt <= now);
    return {
      available: true, reason: "ENGINE22_SUBMICRO_CONTEXT", source: "ENGINE22_WAVE_STRATEGY_IN_PROCESS",
      phase: correction ? "CORRECTION" : trend ? "TREND" : "UNKNOWN",
      wave: bLive ? "C" : correction ? "B_OR_UNKNOWN" : wave || null,
      waveDirection: bLive ? corrDir : null,
      expectedNextDirection: bLive ? corrDir : null,
      waveEnd: bKnown ? { price: bPrice, wave: "B", atMs: bAt, publishTimeKnown: bPublished, knownAtSource: bPublished ? "ENGINE22_PUBLISH_TIME" : "UNKNOWN_PUBLISH_TIME" } : null,
      // Rule 17 trend (R1): the direction Engine 22 expects now (C leg after a known B; an impulse's own direction).
      trendDirection: bLive ? corrDir : trend && !correction ? dirWord(m.direction) : null,
      // A C-leg trend that rests on a B with no publish time may not move the grade (Sentinel #536 finding 1).
      gradeFromWaveEnd: !bLive || bPublished,
      flags: bPrice !== null && (bKnown || bLive) && !bPublished ? ["WAVE_END_UNKNOWN_PUBLISH_TIME"] : [],
      seen: seenNext,
    };
  } catch {
    return off("ENGINE22_CONTEXT_ERROR_IGNORED");
  }
}

export function normalizeEngine22Fib({ engine22Fib = null, engine22WaveStrategy = null, now = null, config = ENGINE3_V7_CONFIG } = {}) {
  const off = (reason) => ({ available: false, reason });
  try {
    if (!Number.isFinite(now)) return off("NO_EVALUATION_TIME");
    if (engine22Fib && typeof engine22Fib === "object") {
      const asOf = toMsF(engine22Fib.asOfMs ?? engine22Fib.asOf);
      if (asOf === null || asOf > now) return off("ENGINE22_FIB_TIME_INVALID_OR_FUTURE");
      if (now - asOf > config.fibSiren.maxAgeMs) return off("ENGINE22_FIB_STALE");
      if (toMsF(engine22Fib.fromMs) !== null && toMsF(engine22Fib.fromMs) > now) return off("ENGINE22_FIB_CARD_FROM_THE_FUTURE");
      const leg = String(engine22Fib.legDirection ?? "").toUpperCase();
      const targets = (engine22Fib.targets ?? []).map((t) => ({ ratio: num(t.ratio), price: num(t.price), label: t.label ?? `fib ${t.ratio}` })).filter((t) => t.ratio !== null && t.price !== null);
      if (!["UP", "DOWN"].includes(leg) || !targets.length) return off("ENGINE22_FIB_SHAPE_UNKNOWN");
      return { available: true, reason: "ENGINE22_FIB_NORMALIZED_INPUT", legDirection: leg, wave: engine22Fib.wave ?? null, targets,
        refs: (engine22Fib.refs ?? []).map((r) => ({ price: num(r.price), label: r.label ?? "ref" })).filter((r) => r.price !== null),
        kills: (engine22Fib.kills ?? []).map((k) => ({ price: num(k.price), when: k.when, id: k.id ?? null })).filter((k) => k.price !== null && ["CLOSE_BELOW", "CLOSE_ABOVE"].includes(k.when)),
        fromMs: toMsF(engine22Fib.fromMs), countInvalid: engine22Fib.countInvalid === true };
    }
    const m = engine22WaveStrategy?.currentWavelength?.ownerNov29LowerDegree?.submicro;
    const s1 = m?.scenarios?.w4AbcBuilding, cT = s1?.cTargets;
    if (!m || !Array.isArray(cT?.levels) || !cT.levels.length) return off("ENGINE22_FIB_NOT_IN_SNAPSHOT");
    const method = String(cT.fibMethod ?? "");
    const leg = /C_DOWN/.test(method) ? "DOWN" : /C_UP/.test(method) ? "UP" : null;
    if (!leg) return off("ENGINE22_FIB_SHAPE_UNKNOWN");
    const refs = [
      ...(Array.isArray(m.levels) ? m.levels : []).map((l) => ({ price: num(l.price), label: `W4 ${num(l.ratio)}` })),
      { price: num(m.earlyWarning), label: "owner early warning" },
      { price: num(m.w4FirstLow?.price), label: "A low" },
      ...(Array.isArray(cT.confluence) ? cT.confluence : []).map((c) => ({ price: num(c.price), label: c.label ?? "card confluence" })),
    ].filter((r) => r.price !== null);
    const kills = (Array.isArray(m.scenarios?.decider?.rules) ? m.scenarios.decider.rules : [])
      .map((r) => ({ price: num(r.price), when: /^CLOSE_BELOW/.test(r.id ?? "") ? "CLOSE_BELOW" : /^CLOSE_ABOVE/.test(r.id ?? "") ? "CLOSE_ABOVE" : null, id: r.id }))
      .filter((k) => k.price !== null && k.when);
    if (num(m.hardFloor?.price) !== null && !kills.some((k) => k.price === num(m.hardFloor.price))) kills.push({ price: num(m.hardFloor.price), when: "CLOSE_BELOW", id: "HARD_FLOOR" });
    const b = m.w4BHigh;
    const pub = toMsF(b?.publishFromUtc ?? s1?.bOwner?.publishFromUtc ?? m.publishFromUtc);
    if (pub !== null && pub > now) return off("ENGINE22_FIB_CARD_FROM_THE_FUTURE");
    const bEnd = /^\d{4}-\d{2}-\d{2}$/.test(String(b?.dateAz ?? "")) && /^\d{1,2}:\d{2}/.test(String(b?.timeAz ?? ""))
      ? Date.parse(`${b.dateAz}T${String(b.timeAz).padStart(5, "0").slice(0, 5)}:00-07:00`) + 10 * 60000 : null;
    if (bEnd !== null && bEnd > now) return off("ENGINE22_FIB_CARD_FROM_THE_FUTURE"); // replay-safe: no later card
    return { available: true, reason: "ENGINE22_SUBMICRO_CARD_IN_PROCESS", legDirection: leg, wave: m.w4ActiveSubwave ?? "C",
      targets: cT.levels.map((l) => ({ ratio: num(l.ratio), price: num(l.price), label: `C ${Number(l.ratio).toFixed(3)}` })).filter((t) => t.ratio !== null && t.price !== null),
      refs, kills, fromMs: bEnd, countInvalid: /INVALID/.test(String(m.ownerCountStatus ?? "")) };
  } catch {
    return off("ENGINE22_FIB_READ_ERROR_IGNORED");
  }
}

// ---- R5 (owner §11, Dec 3 19:49 AZ): the Engine 22 SUBMICRO CARD, read FIRST every cycle ----------------------
// Source = the object the owner's dashboard card is drawn from: the in-process Engine 22 wave strategy of
// intraday_scalp@10m, currentWavelength.ownerNov29LowerDegree.submicro (built by
// logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js, touches from applyOwnerPriceTouchesV1.js; the Frontend
// reads strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength in Engine22MarketStructureCard.jsx).
// Generic: wave label + direction + levels + invalidation, whatever the stage (W2 / W4 / W3 / W5 ...).
// Nothing is guessed: an unknown shape is "Submicro not read". Point in time: a card published after `now` is not
// read; a level counts as touched only with a touch time <= now; a publish time is only what Engine 22 wrote.
export const SUBMICRO_CARD_SOURCE = "strategies[intraday_scalp@10m].engine22WaveStrategy.currentWavelength.ownerNov29LowerDegree.submicro";
// Engine 22 12/08 22:03Z (owner 15:03 AZ): the old Submicro 1 / 2 count is superseded by the Subminute A-B-C. The Submicro card is then
// neutral (no active wave) and says readerRedirect: "subminute": this reader reads the Subminute card (same shape: wave (2) down, its
// retrace levels, hard limit = (C)) for the expectation, and says so (readFrom / source / headline / text name the Subminute). The kept
// Minute (ii) C wave end (r6 waveEnd) is still read from the Submicro card (unchanged). Neutral card without a Subminute card: not read.
export const SUBMINUTE_CARD_SOURCE = "strategies[intraday_scalp@10m].engine22WaveStrategy.currentWavelength.ownerNov29LowerDegree.subminute";
const CORRECTIVE = new Set(["W2", "W4", "A", "B", "C"]);
const NEXT_WAVE = { W1: "W2", W2: "W3", W3: "W4", W4: "W5", W5: "NEXT_CORRECTION", A: "B", B: "C", C: "NEXT_IMPULSE" };
const flip = (d) => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : null);
const azMs = (p) => (/^\d{4}-\d{2}-\d{2}$/.test(String(p?.dateAz ?? "")) && /^\d{1,2}:\d{2}/.test(String(p?.timeAz ?? ""))
  ? Date.parse(`${p.dateAz}T${String(p.timeAz).padStart(5, "0").slice(0, 5)}:00-07:00`) : null);
const isoOf = (x) => (toMs(x) !== null ? new Date(toMs(x)).toISOString() : null);
const pt = (p, r6 = false) => (p && num(p.price) !== null ? { price: num(p.price), dateAz: p.dateAz ?? null, timeAz: p.timeAz ?? null,
  publishedAt: isoOf(r6 ? p.publishedAtUtc ?? p.publishFromUtc : p.publishFromUtc), ...(r6 ? { printedAt: isoOf(p.printedAtUtc) } : {}) } : null);
const waveKey = (x) => { const k = String(x ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return /^\d$/.test(k) ? `W${k}` : k; };

// R6 (r6 = true): tolerant reading of the Engine 22 publish-time fields (Engine 22 is adding them): card
// publishedAtUtc, per point publishedAtUtc / printedAtUtc, per level touchedAtUtc, waveEnd { status CANDIDATE |
// CONFIRMED, publishedAtUtc, price }, expectedNext, summary. Old names still read. A time is only what Engine 22 wrote:
// a missing time stays null (never assumed). CANDIDATE = siren / expectation only; CONFIRMED with a publish time <= now
// = A++ eligible (the confirming bar check is in runEngine3V7: publish time <= the call's evidence bar close).
// Contract roll translation for readSubmicroCard (owner Dec 14 2026). Returns { ok, m, m0, info } or { ok: false, reason }.
// Every { price, displayPrice } object gets price = displayPrice; scalar prices come from roll.displayScalars (dotted paths);
// a price object without a displayPrice, or a read scalar without a translation, fails closed. Pure; never mutates the input.
const ROLL_SCALARS = ["structuralReference", "earlyWarning"];
export function translateRolledCard({ m, m0, roll }) {
  const no = (reason) => ({ ok: false, reason });
  if (String(roll?.status ?? "") !== "TRANSLATED") return no("ENGINE22_CONTRACT_MISMATCH");
  if (String(roll?.coefficientStatus ?? "") !== "OWNER_APPROVED") return no("ENGINE22_ROLL_NOT_OWNER_APPROVED");
  if (roll.toContract !== roll.barContract || roll.fromContract !== roll.anchorContract) return no("ENGINE22_ROLL_CONTRACTS_DO_NOT_MATCH");
  const coef = num(roll.coefficient);
  if (coef === null) return no("ENGINE22_ROLL_NO_COEFFICIENT");
  const scalars = roll.displayScalars && typeof roll.displayScalars === "object" ? roll.displayScalars : {};
  let missing = null;
  const tx = (o, path) => {
    if (Array.isArray(o)) return o.map((x, i) => tx(x, `${path}[${i}]`));
    if (!o || typeof o !== "object") return o;
    if (o === roll) return o;
    const out = {};
    for (const [k, v] of Object.entries(o)) out[k] = k === "contractRoll" ? v : tx(v, path ? `${path}.${k}` : k);
    if (num(o.price) !== null) {
      if (num(o.displayPrice) === null) missing ??= path || "card";
      else out.price = num(o.displayPrice);
    }
    for (const key of ROLL_SCALARS) {
      if (num(o[key]) === null) continue;
      const sp = path ? `${path}.${key}` : key;
      if (num(scalars[sp]) === null) missing ??= sp;
      else out[key] = num(scalars[sp]);
    }
    return out;
  };
  const mt = tx(m, "");
  const m0t = m0 === m ? mt : tx(m0, "");
  if (missing) return no("ENGINE22_ROLL_TRANSLATION_INCOMPLETE");
  return { ok: true, m: mt, m0: m0t, info: { translated: true, from: roll.fromContract, to: roll.toContract, coefficient: coef,
    label: typeof roll.label === "string" ? roll.label : `translated from ${roll.fromContract} by +${coef}` } };
}

export function readSubmicroCard({ engine22WaveStrategy = null, now = null, bars10m = [], r6 = false, waveEndState = false } = {}) {
  const notRead = (reason) => ({ read: false, reasonIfNot: reason, text: "Submicro not read", source: SUBMICRO_CARD_SOURCE });
  try {
    if (!Number.isFinite(now)) return notRead("NO_EVALUATION_TIME");
    const cw = engine22WaveStrategy?.currentWavelength;
    if (!cw || typeof cw !== "object") return notRead("ENGINE22_WAVE_STRATEGY_NOT_IN_PROCESS");
    const pack = cw.ownerNov29LowerDegree;
    if (!pack || pack.schema !== "engine22.ownerNov29LowerDegreeResearch.v1") return notRead("SUBMICRO_CARD_NOT_IN_SNAPSHOT");
    let m0 = pack.submicro;
    if (!m0 || typeof m0 !== "object") return notRead("SUBMICRO_CARD_NOT_IN_SNAPSHOT");
    const redirect = m0.readerRedirect === "subminute";
    const sub = redirect && pack.subminute && typeof pack.subminute === "object" && pack.subminute.degree === "subminute" ? pack.subminute : null;
    if (m0.readerRedirect !== undefined && m0.readerRedirect !== null && !sub) return notRead("SUBMICRO_SUPERSEDED_SUBMINUTE_CARD_NOT_READABLE");
    if (!sub && !m0.activeWave && m0.supersededBy) return notRead("SUBMICRO_SUPERSEDED_NO_LIVE_COUNT");
    let m = sub ?? m0;
    const readFrom = sub ? "subminute" : "submicro";
    const DEG = sub ? "SUBMINUTE" : "SUBMICRO", Deg = sub ? "Subminute" : "Submicro";
    const pub = toMs(r6 ? m.publishedAtUtc ?? m.publishFromUtc : m.publishFromUtc);
    if (pub !== null && pub > now) return notRead("SUBMICRO_CARD_FROM_THE_FUTURE");
    // Contract roll (Sentinel #701): the card's levels are in its anchor contract. When Engine 22 reports the bars in another contract
    // (contract guard not OK, or a roll block with bar contract != anchor contract), this reader reads raw prices (it never applies a
    // display translation), so it fails closed: no expectation.
    const cg = [m.contractGuard, m0.contractGuard, pack.contractGuard].find((x) => x && typeof x === "object") ?? null;
    const cr = m.contractRoll && typeof m.contractRoll === "object" ? m.contractRoll : null;
    if (cg && cg.status && cg.status !== "OK") return notRead("ENGINE22_CONTRACT_MISMATCH");
    // Contract roll (owner Dec 14 2026, Engine 3 Lead): a card Engine 22 marks TRANSLATED with an owner-approved coefficient into the
    // bar contract is read on Engine 22's own translated prices (every price object's displayPrice, the scalars in displayScalars), the
    // same numbers the owner sees on the card. Anything less (not translated, not approved, other contract, a price without its
    // translation) still fails closed.
    let rolled = null;
    if (cr && cr.barContract && cr.anchorContract && cr.barContract !== cr.anchorContract) {
      const t = translateRolledCard({ m, m0, roll: cr });
      if (!t.ok) return notRead(t.reason);
      ({ m, m0 } = t);
      rolled = t.info;
    }
    const wave = waveKey(m.activeWave);
    const direction = ["UP", "DOWN"].includes(String(m.direction ?? "").toUpperCase()) ? String(m.direction).toUpperCase() : null;
    if (!wave || !NEXT_WAVE[wave] || !direction) return notRead("SUBMICRO_CARD_SHAPE_UNKNOWN");
    const corrective = CORRECTIVE.has(wave);
    // R6 wave end: CONFIRMED with a publish time <= now completes the wave; CANDIDATE never does.
    const weRaw = r6 && m0.waveEnd && typeof m0.waveEnd === "object" ? m0.waveEnd : null;
    const weStatus = weRaw ? (["CANDIDATE", "CONFIRMED"].includes(String(weRaw.status ?? "").toUpperCase()) ? String(weRaw.status).toUpperCase() : "UNKNOWN") : null;
    const weAt = weRaw ? toMs(weRaw.publishedAtUtc ?? weRaw.publishFromUtc) : null;
    const weVisible = weRaw && (weAt === null || weAt <= now); // a wave end published after now is not seen
    // scope / level / wave are passed through as published (e.g. scope MINUTE_W2_C, level "(ii) 0.5").
    const waveEnd = weRaw ? (weVisible ? { status: weStatus, price: num(weRaw.price), scope: typeof weRaw.scope === "string" ? weRaw.scope : null,
      level: typeof weRaw.level === "string" ? weRaw.level : null, wave: typeof weRaw.wave === "string" ? weRaw.wave : null,
      publishedAt: weAt !== null ? new Date(weAt).toISOString() : null,
      publishTimeKnown: weAt !== null, aPlusPlusEligible: weStatus === "CONFIRMED" && weAt !== null && weAt <= now,
      note: weStatus === "CANDIDATE" ? "candidate: siren / expectation only" : weStatus === "CONFIRMED" && weAt === null ? "confirmed without a publish time: no A++" : null }
      : { status: "NOT_YET_PUBLISHED", price: null, publishedAt: null, publishTimeKnown: false, aPlusPlusEligible: false, note: "published after now" }) : null;
    // The kept wave end is the Minute (ii) C end: on a redirect it never completes the Subminute wave.
    const complete = m.completionConfirmed === true || (wave === "W2" && m.w2CompletionConfirmed === true) || (!sub && waveEnd?.status === "CONFIRMED" && waveEnd.aPlusPlusEligible);
    const mark = Array.isArray(m.waves) ? m.waves.find((w) => waveKey(`W${w?.wave}`) === wave)?.mark ?? null : null;
    // Origin of the leg the card measures (the prior wave for a correction).
    const origin = wave === "W2" && m.w1 ? { wave: "W1", from: pt(m.w1.low, r6), to: pt(m.w1.high, r6), length: num(m.w1.length) }
      : wave === "W4" && (m.w3High || m.w2Low) ? { wave: "W3", from: pt(m.w2Low, r6), to: pt(m.w3High, r6), length: null }
      : wave === "W3" && m.w2Low ? { wave: "W2", from: pt(m.w2Low, r6), to: null, length: null }
      : wave === "W5" && (m.w4Low || m.w4LowPoint) ? { wave: "W4", from: pt(m.w4Low ?? m.w4LowPoint, r6), to: null, length: null } : null;
    // The wave started at the end of its origin leg (owner bar time); no time -> the card publish time.
    const waveStartMs = azMs(origin?.to) ?? (origin?.to ? null : azMs(origin?.from)) ?? pub;
    // Engine 22 six-box cards (#765): display-only rows (the hard limit / 1.000) are never a level to reach, and a card that names
    // readerRatios is read on that set only (the card shows more rows). Cards without these fields read exactly as before.
    const rr = Array.isArray(m.readerRatios) ? m.readerRatios.map(Number) : null;
    const levels = (Array.isArray(m.levels) ? m.levels : []).filter((l) => l?.displayOnly !== true && (!rr || rr.includes(Number(l?.ratio)))).map((l) => {
      const at = toMs(r6 ? l.touchedAtUtc ?? l.touchedAt : l.touchedAt);
      const touched = String(l.status ?? "") === "TOUCHED" && at !== null && at <= now;
      return { key: l.key ?? null, ratio: num(l.ratio ?? l.label), price: num(l.price), cardStatus: l.status ?? null,
        touched, touchedAt: touched ? new Date(at).toISOString() : null, verified: touched && l.touchEvidence?.verified === true,
        levelType: l.levelType ?? null, cConfirms: l.cConfirms?.label ?? null };
    }).filter((l) => l.price !== null && l.ratio !== null);
    // In the wave direction: a DOWN wave reaches the highest level first.
    levels.sort((a, b) => (direction === "DOWN" ? b.price - a.price : a.price - b.price));
    const nx = levels.find((l) => !l.touched);
    if (nx) nx.next = true;
    // Redirected Subminute read (owner 12/08 16:43 AZ "use 7190 current line"): invalidation = the owner line (the card's kill line, 7190.00).
    // The (C) low (hard limit) is no kill: a 10m close below it = Subminute count void (C extending) -> expectation CANCELLED (fail closed).
    // Engine 22 12/17 (owner 18:30 AZ, Submicro A DOWN): a card may name its own reader line, readerInvalidation { price, type
    // CLOSE_ABOVE | CLOSE_BELOW, label } (e.g. "wrong if a 10m close ABOVE the A start"). Read first, with its own side; cards without it
    // read exactly as before. Not on a Subminute redirect.
    const ri = !sub && m.readerInvalidation && typeof m.readerInvalidation === "object" && ["CLOSE_ABOVE", "CLOSE_BELOW"].includes(m.readerInvalidation.type)
      && num(m.readerInvalidation.price) !== null ? m.readerInvalidation : null;
    const inv = ri ? num(ri.price) : sub ? num(m.killRule?.price) ?? num(m.hardLimit?.price)
      : num(m.hardLimit?.price) ?? num(m.killRule?.price) ?? (corrective ? num(m.hardFloor?.price) : null) ?? num(m.structuralReference);
    // A corrective DOWN wave is invalid on a 10m close BELOW its limit; UP mirror. An impulse: against its direction.
    const when = ri ? ri.type : direction === "DOWN" ? "CLOSE_BELOW" : "CLOSE_ABOVE";
    const done = (bars10m ?? []).filter((b) => b.closeTimeMs <= now && (waveStartMs === null || b.startMs >= waveStartMs));
    const broken = inv === null || waveStartMs === null ? null : done.find((b) => (when === "CLOSE_BELOW" ? b.close < inv : b.close > inv)) ?? null;
    const voidLine = sub ? num(m.hardLimit?.price) : null;
    const voidBar = voidLine === null || waveStartMs === null ? null : done.find((b) => b.close < voidLine) ?? null;
    // Redirected Subminute read (Sentinel #701): fail closed on the card's own state too (not only on this reader's bars): kill fired,
    // count void or (C) must hold broken with a time <= now; a broken / void status without its time also cancels (cautious).
    const seenBy = (x) => { const t = toMs(x); return t !== null && t <= now; };
    const st = String(m.status ?? "");
    const subBroken = !sub ? null
      : m.killRule?.firedAtUtc && seenBy(m.killRule.firedAtUtc) ? "ENGINE22_SUBMINUTE_KILL_FIRED"
      : m.countVoid && typeof m.countVoid === "object" && (seenBy(m.countVoid.since) || !toMs(m.countVoid.since)) ? "ENGINE22_SUBMINUTE_COUNT_VOID"
      : m.w1MustHold?.status === "BROKEN" && seenBy(m.w1MustHold.brokenAtUtc) ? "ENGINE22_SUBMINUTE_COUNT_VOID"
      : voidBar ? "ENGINE22_SUBMINUTE_COUNT_VOID"
      : (/VOID/.test(st) || /^KILLED_/.test(st)) && !toMs(m.w1MustHold?.brokenAtUtc) && !toMs(m.killRule?.firedAtUtc) && !toMs(m.countVoid?.since) ? "ENGINE22_SUBMINUTE_COUNT_BROKEN" : null;
    const e22Broken = m.ownerCountStatus === "INVALIDATED_CONFIRMED" ? "ENGINE22_COUNT_INVALID_CONFIRMED"
      : m.transitionState === "PROPOSED_PENDING_OWNER" ? "ENGINE22_COUNT_BROKEN_ALTERNATE_PROPOSED"
      : subBroken
      // Engine 22 12/08 (#690): the card says its own count is void (e.g. Submicro 2 below the Submicro 1 start while Minute (ii) C extends).
      ?? (m.countVoid && typeof m.countVoid === "object" ? "ENGINE22_SUBMICRO_COUNT_VOID" : null);
    const expectation = broken ? { state: "CANCELLED", reason: "INVALIDATION_BROKEN_10M_CLOSE", at: new Date(broken.closeTimeMs).toISOString(), close: broken.close }
      : e22Broken ? { state: "CANCELLED", reason: e22Broken } : { state: "ACTIVE", reason: null };
    const nextWave = NEXT_WAVE[wave], nextDir = flip(direction);
    const status = complete ? "COMPLETE" : "DEVELOPING";
    const end = direction === "DOWN" ? "LOW" : "HIGH";
    const headline = `${DEG} ${wave} ${direction} ${status}${!complete ? ` — ${wave} ${end} NOT ESTABLISHED` : ""}`;
    const pp = (o) => (r6 ? o?.publishedAtUtc ?? o?.publishFromUtc : o?.publishFromUtc);
    const points = [
      ["card", pp(m)], ["w2ALow", pp(m.w2ALow)], ["w2BHigh", pp(m.w2BHigh)], ["w2Low", pp(m.w2Low)],
      ["w4BHigh", pp(m.w4BHigh)], ["w4Low", pp(m.w4Low)],
    ].filter(([, v]) => v !== undefined).map(([role, v]) => ({ role, publishedAt: isoOf(v) }));
    const publishTimeKnown = pub !== null && pub <= now;
    const fmt2 = (x) => (x === null ? "?" : Number(x).toFixed(2));
    const lvText = levels.map((l) => `${l.ratio} ${fmt2(l.price)}${l.touched ? " touched" : l.next ? " next" : ""}`).join(" / ");
    return {
      read: true, reasonIfNot: null, ...(rolled ? { contractRoll: rolled } : {}), source: sub ? SUBMINUTE_CARD_SOURCE : SUBMICRO_CARD_SOURCE, ...(sub ? { readFrom, redirectedFrom: SUBMICRO_CARD_SOURCE } : {}),
      stage: m.stage ?? null, headline, engine22Headline: m.headline ?? null,
      wave, mark, direction, status, corrective, complete,
      parent: { degree: m.parentDegree ?? null, wave: m.parentWave ?? null, label: m.parentLabel ?? null },
      origin, method: m.fibMethod ?? null, waveStartAt: waveStartMs !== null ? new Date(waveStartMs).toISOString() : null,
      legs: m.abc ? { label: m.abc.label ?? null, pattern: m.w2Pattern ?? null, a: m.abc.a ?? null, b: m.abc.b ?? null, c: m.abc.c ?? null } : null,
      levels, nextLevel: nx ? { ratio: nx.ratio, price: nx.price } : null,
      invalidation: inv === null ? null : { price: inv, when, timeframe: "10m", label: ((ri ? ri.label : null) ?? (sub ? m.killRule?.label : null) ?? m.hardLimit?.label ?? m.structuralReferenceLabel ?? null) === null ? null
          : `${(ri ? ri.label : null) ?? (sub ? m.killRule?.label : null) ?? m.hardLimit?.label ?? m.structuralReferenceLabel}${rolled ? ` [label in ${rolled.from} prices; read here in ${rolled.to}]` : ""}`,
        checked: waveStartMs !== null, brokenAt: broken ? new Date(broken.closeTimeMs).toISOString() : null,
        ...(sub ? { countVoidLine: voidLine, countVoidAt: voidBar ? new Date(voidBar.closeTimeMs).toISOString() : null } : {}) },
      earlyWarning: num(m.earlyWarning) !== null ? { price: num(m.earlyWarning), label: m.earlyWarningLabel ?? null } : null,
      expectedNext: { wave: nextWave, direction: nextDir, after: complete ? "NOW" : `${wave} COMPLETE`,
        label: `${nextWave.replace(/_/g, " ")} ${nextDir} after ${wave} completes`, engine22Next: m.next?.label ?? null },
      // The side Engine 3 should expect at a level of this wave: the turn after a corrective wave; none for an impulse.
      expectedSide: corrective && expectation.state === "ACTIVE" ? (nextDir === "UP" ? "LONG" : "SHORT") : null,
      expectation,
      publishedAt: pub !== null ? new Date(pub).toISOString() : null, publishTimeKnown, points,
      ...(waveEndState ? { waveEndState: readWaveEndState({ m, pack, now, direction }) } : {}),
      ...(r6 ? { waveEnd, summary: typeof m.summary === "string" ? m.summary : m.summary && typeof m.summary === "object" ? (m.summary.text ?? m.summary.label ?? null) : null,
        engine22ExpectedNext: m.expectedNext && typeof m.expectedNext === "object" ? { wave: m.expectedNext.wave ?? null, direction: m.expectedNext.direction ?? null,
          label: m.expectedNext.label ?? null } : typeof m.expectedNext === "string" ? { label: m.expectedNext } : null } : {}),
      text: `${Deg} ${wave} ${direction} ${status.toLowerCase()}${origin ? ` from ${origin.wave} ${fmt2(origin.from?.price ?? null)} -> ${fmt2(origin.to?.price ?? null)}` : ""}` +
        `${lvText ? `; levels ${lvText}` : ""}${inv !== null ? `; invalid on a 10m ${when === "CLOSE_BELOW" ? "close below" : "close above"} ${fmt2(inv)}` : ""}` +
        `; next: ${nextWave.replace(/_/g, " ")} ${nextDir} after ${wave} completes${expectation.state === "CANCELLED" ? ` [expectation CANCELLED: ${expectation.reason.toLowerCase().replace(/_/g, " ")}]` : ""}`,
    };
  } catch (e) {
    return notRead("SUBMICRO_CARD_READ_ERROR_IGNORED");
  }
}

// ---- Wave-end STATE (Engine 22 #642 / #662: waveEnd.status CANDIDATE | DEVELOPING | CONFIRMED | KILLED) -----------------
// Added for Engine 3 v7 (owner "go" Dec 7 2026 14:30 AZ). Only when the caller asks (`waveEndState: true`): every existing
// output field of the shared reader is unchanged, and Engine 4 v8 (which does not ask) gets the same card as before.
// Fields read from currentWavelength.ownerNov29LowerDegree.submicro.waveEnd (as Engine 22 publishes them):
//   status, price, wave, scope, level (label, e.g. "(ii) 0.5" / "C 2.0"), levelDetail { list, key, price }, kill, confirm,
//   touchedAt / observedAtUtc, statusChangedAtUtc, publishedAtUtc / publishFromUtc (known-at), label.
// Point in time: known-at = publishedAtUtc (else publishFromUtc). No known-at = NO_PUBLISH_TIME; known-at (or the status
// change) after `now` = NOT_YET_PUBLISHED. Neither is ever used. The level counts as touched only by a published touch
// (status TOUCHED, touch time <= now) on its own list (C ladder = submicro.levels, Minute (ii) retrace = minute.levels), or,
// when the card names no list level, by the wave-end price itself at / beyond the level price in the wave direction.
const WAVE_END_STATES = new Set(["CANDIDATE", "DEVELOPING", "CONFIRMED", "KILLED"]);
function readWaveEndState({ m, pack, now, direction }) {
  try {
    const we = m?.waveEnd;
    if (!we || typeof we !== "object") return null;
    const known = toMs(we.publishedAtUtc ?? we.publishFromUtc);
    const changed = toMs(we.statusChangedAtUtc);
    const raw = String(we.status ?? "").toUpperCase();
    const base = { source: `${SUBMICRO_CARD_SOURCE}.waveEnd`, knownAt: known !== null ? new Date(known).toISOString() : null };
    if (known === null) return { ...base, status: "NO_PUBLISH_TIME", visible: false, note: "no Engine 22 publish time: not used" };
    if (known > now || (changed !== null && changed > now)) return { ...base, status: "NOT_YET_PUBLISHED", visible: false, note: "published after now: not seen" };
    const status = WAVE_END_STATES.has(raw) ? raw : "UNKNOWN";
    const ld = we.levelDetail && typeof we.levelDetail === "object" ? we.levelDetail : null;
    const list = ld?.list === "MINUTE_W2_RETRACE" ? (Array.isArray(pack?.minute?.levels) ? pack.minute.levels : []) : Array.isArray(m.levels) ? m.levels : [];
    const price = num(we.price);
    // The level the wave end sits at: the card's own levelDetail; else the nearest Submicro level within 3.00 pts (Engine 22's rule).
    let lv = ld ? list.find((l) => (ld.key != null && l?.key === ld.key) || num(l?.price) === num(ld.price)) ?? null : null;
    if (!ld && price !== null) lv = (Array.isArray(m.levels) ? m.levels : []).filter((l) => num(l?.price) !== null && Math.abs(num(l.price) - price) <= 3)
      .sort((a, b) => Math.abs(num(a.price) - price) - Math.abs(num(b.price) - price))[0] ?? null;
    const levelPrice = num(ld?.price) ?? num(lv?.price);
    const tAt = lv ? toMs(lv.touchedAtUtc ?? lv.touchedAt) : null;
    const byCard = Boolean(lv) && String(lv.status ?? "") === "TOUCHED" && tAt !== null && tAt <= now;
    const byPrice = !byCard && price !== null && levelPrice !== null && (direction === "DOWN" ? price <= levelPrice : price >= levelPrice);
    const killPrice = num(we.kill?.price ?? we.kill);
    const confirmPrice = num(we.confirm?.price ?? we.confirm);
    const touchedAt = toMs(we.touchedAt ?? we.observedAtUtc);
    return {
      ...base, status, visible: true, rawStatus: we.status ?? null,
      price, wave: typeof we.wave === "string" ? we.wave : null, scope: typeof we.scope === "string" ? we.scope : null,
      level: typeof we.level === "string" ? we.level : null, levelPrice, levelList: ld?.list ?? (lv ? "C_LADDER" : null), levelKey: ld?.key ?? lv?.key ?? null,
      levelTouched: byCard || byPrice, levelTouchedBy: byCard ? "CARD_TOUCH" : byPrice ? "WAVE_END_PRICE" : null,
      levelTouchedAt: byCard ? new Date(tAt).toISOString() : byPrice && touchedAt !== null && touchedAt <= now ? new Date(touchedAt).toISOString() : null,
      kill: killPrice !== null ? { price: killPrice, when: direction === "UP" ? "CLOSE_ABOVE" : "CLOSE_BELOW", timeframe: "10m" } : null,
      confirm: confirmPrice !== null ? { price: confirmPrice } : null,
      touchedAt: touchedAt !== null && touchedAt <= now ? new Date(touchedAt).toISOString() : null,
      statusChangedAt: changed !== null ? new Date(changed).toISOString() : null,
      publishedAt: new Date(known).toISOString(), label: typeof we.label === "string" ? we.label : null,
    };
  } catch {
    return { status: "READ_ERROR_IGNORED", visible: false };
  }
}

// ---- SHARED READER (R6, agreed with the Engine 4 Lead, Dec 3 21:47 AZ) --------------------------------------------
// ONE Submicro reader for every engine, so Engine 3 and Engine 4 can never disagree on the wave. Stable contract:
//   readEngine22SubmicroCard({ engine22WaveStrategy, now, bars10m = [], r6 = false }) -> card
//   card = { read, reasonIfNot, source, wave, direction, status, corrective, complete, origin, levels[], nextLevel,
//            invalidation, expectedNext, expectedSide, expectation, publishedAt, publishTimeKnown, points, text,
//            (r6) waveEnd, summary, engine22ExpectedNext, (waveEndState: true) waveEndState }
// Pure, never throws, no lookahead (a card / touch / wave end published after `now` is not seen). Same function as
// readSubmicroCard (kept for existing callers). Engine 4 v8 already uses readSubmicroCard for its R5 card; its
// submicroContext (logic/engine4/v8/context.js) still uses the older normalizeEngine22Submicro: the Engine 4 Lead
// switches it to this reader (Engine 3 does not edit Engine 4 files).
export const SUBMICRO_READER_CONTRACT = "engine3.v7.submicroCard.v1";
export const readEngine22SubmicroCard = readSubmicroCard;
