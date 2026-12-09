// Engine 3 v7 — PRE-OPEN BRIEF (owner "go", Dec 6 2026 16:49 AZ; switch ENGINE3_V7_PREOPEN_BRIEF_ENABLED, default OFF).
// Pure, never throws (the orchestrator also catches). Engine 3 v7 forgot everything across the daily halt / weekend
// (Dec 6 16:00 AZ: a fresh visit at the reopen, LONG only after price had run to the zone top). The brief keeps what
// v7 knew at the close and lets the first completed bars after the reopen CONTINUE that story, only if they re-pass.
//
// 1. CAPTURE (every cycle outside a halt): what v7 saw on its last evaluation before the halt start (zone, visit,
//    midline owner / defended tests / bias / held breaks, the last call, Engine 22 Submicro card, Engine 18 votes).
// 2. BUILD (at haltStart + buildMinutesAfterHaltStart, 15:45 AZ in winter; or the first cycle after it): record
//    `engine3V7.preOpenBrief.v1` from that capture + completed bars that closed AT OR BEFORE the halt start. No bar that
//    starts at or after the halt start is ever read (no lookahead). A capture older than captureMaxAgeBeforeHaltMs before
//    the halt (early close, holiday, server down) = status CAPTURE_STALE (built, logged, never used).
// 3. USE at the reopen (decideCarry): the first completed 1m bar after the reopen inside the SAME zone (same zoneId or
//    same low/high) or its §8 approach buffer -> CONTINUE: once `confirmBars1m` bars completed, the carried call must
//    re-pass (price feed ok, kill level not broken by a completed close, no held 10m break against it, every completed
//    1m close and the as-of price on the call's side of the midline, entry checks re-run (rule 17 etc.)). Pass -> the
//    held-cycle count restarts from the carried value. Fail -> the carry is dropped (today's behaviour). A gap outside
//    zone + buffer or a different zone -> a fresh visit with the brief attached as context only. A brief from an older
//    halt than the latest one (holiday, missing data) is ignored and the reason logged.
//    Switch OFF: everything above is built and logged; the carry result is published as `preOpenBriefShadow`
//    (what the carried call would have been) and the live record is unchanged.
// Never overrides: a held 10m break against the carried side, a broken kill level, the price-feed guard.
// Engine 22 at the reopen (Zone Lab, real Dec 4 -> Dec 6 bars, #647 @9a8929ed): the kill and the wave context of the carry
// come from the CURRENT Engine 22 Submicro card read at that cycle (shared reader, point in time), never from the card saved
// in the brief (context only: on Dec 6 it was Friday's W2 count, kill 7,318 already broken at 08:10 AZ Friday, and dropped
// the carry). A card that is not read, or whose count is cancelled / killed / waiting for a recount before the reopen, gives
// no kill: the carry then runs on price rules only (midline side, held 10m break against, price guard, entry checks) and says
// so. A kill broken AFTER the reopen (or after the carry) still drops / ends it.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { inZoneOrApproachBand } from "./zoneBuffer.js";

export const PRE_OPEN_BRIEF_SCHEMA = "engine3V7.preOpenBrief.v1";
export const PRE_OPEN_SHADOW_SCHEMA = "engine3V7.preOpenBriefShadow";
const STATE_SCHEMA = "engine3.v7.preOpen.v1";
const MIN = 60000, DAY = 86400000;
const OPP = { LONG: "SHORT", SHORT: "LONG" };
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

// ---- switch -----------------------------------------------------------------------------------------------------
const ON = new Set(["yes", "true", "on", "1"]);
export function engine3V7PreOpenBriefEnabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_PREOPEN_BRIEF_ENABLED ?? "").trim().toLowerCase());
}
export function preOpenEnabled(args = {}, config = ENGINE3_V7_CONFIG) {
  return args?.preOpenBriefEnabled === true || (args?.preOpenBriefEnabled === undefined && config?.preOpen?.enabled === true);
}

// ---- the ES clock (America/Chicago, so DST is handled: 16:00 CT = 15:00 AZ winter / 14:00 AZ summer) ----------------
const CHI = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function chiParts(ms) {
  const p = Object.fromEntries(CHI.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), hh: Number(p.hour), mm: Number(p.minute) };
}
const chiOffset = (ms) => { const p = chiParts(ms); return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - Math.floor(ms / MIN) * MIN; };
// UTC ms of a Chicago wall-clock time (date y-m-d, hour h).
function chiWall(y, m, d, h) {
  const guess = Date.UTC(y, m - 1, d, h);
  let t = guess - chiOffset(guess);
  t = guess - chiOffset(t);
  return t;
}
const weekdayOf = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sun .. 6 Sat
// The latest daily halt start at or before `now` (Mon-Fri, haltStartChicagoHour). Holidays are not modelled: a brief from
// a halt that is not the latest one is stale and ignored.
export function lastHaltStartMs(now, config = ENGINE3_V7_CONFIG) {
  if (!Number.isFinite(now)) return null;
  const c = config.preOpen;
  for (let k = 0; k <= 8; k++) {
    const p = chiParts(now - k * DAY);
    const wd = weekdayOf(p.y, p.m, p.d);
    if (wd === 0 || wd === 6) continue;
    const h = chiWall(p.y, p.m, p.d, c.haltStartChicagoHour);
    if (h <= now) return h;
  }
  return null;
}
// The reopen after a halt start: same day at reopenChicagoHour, Friday -> Sunday.
export function reopenAfterMs(haltStartMs, config = ENGINE3_V7_CONFIG) {
  if (!Number.isFinite(haltStartMs)) return null;
  const p = chiParts(haltStartMs);
  const fri = weekdayOf(p.y, p.m, p.d) === 5;
  const q = fri ? chiParts(haltStartMs + 2 * DAY) : p;
  return chiWall(q.y, q.m, q.d, config.preOpen.reopenChicagoHour);
}
export function inHalt(now, config = ENGINE3_V7_CONFIG) {
  const h = lastHaltStartMs(now, config);
  return h !== null && now < reopenAfterMs(h, config);
}

// ---- 1. capture (v7's own view on this evaluation; Engine 22 / 18 come in through context.js) ----------------------
export function captureOf({ now, location, visit, zoneView, evidence, decision, grade, card = null, engine18 = null }) {
  const g = location?.zone ?? null;
  if (!g) return { atMs: now, zone: null };
  const m = evidence?.midline ?? null;
  const owner = m?.owner?.LONG ? "BUYERS" : m?.owner?.SHORT ? "SELLERS" : null;
  const mem = (zoneView?.tests ?? []).filter((t) => t.tf === "10m" && t.level === "MIDLINE" && t.defended);
  const d10 = zoneView?.defense?.["10m|MIDLINE"] ?? null;
  const isCall = decision?.direction === "LONG" || decision?.direction === "SHORT";
  const hb = (x) => (x ? { standing: x.standing === true, breakCloseAt: iso(x.breakCloseMs), confirmCloseAt: iso(x.confirmCloseMs), endedAt: iso(x.endedAtMs) } : null);
  return {
    atMs: now,
    zone: { zoneId: location.zoneId ?? null, candidateId: location.candidateId ?? null, low: g.low, high: g.high, midline: g.midline, width: g.width, buffer: g.band ?? null },
    price: Number.isFinite(location?.price) ? location.price : null,
    visit: { active: Boolean(visit?.active), visitId: visit?.visitId ?? null, startedAt: iso(visit?.startedAtMs), approachSide: visit?.approachSide ?? null,
      bufferSide: visit?.bufferSide ?? location?.approachSide ?? null },
    midline: {
      owner, ownerDetail: owner ? { source: (m.owner.LONG ?? m.owner.SHORT).source ?? null, heldPullbacks: (m.owner.LONG ?? m.owner.SHORT).heldPullbacks ?? null } : null,
      defended10m: { BUYERS: mem.filter((t) => t.winner === "BUYERS").length, SELLERS: mem.filter((t) => t.winner === "SELLERS").length },
      defenseStreak10m: d10 && d10.count > 0 ? { side: d10.side, count: d10.count } : null,
      bias: zoneView?.bias?.side ?? null,
      heldBreak: { LONG: hb(m?.heldBreak?.LONG), SHORT: hb(m?.heldBreak?.SHORT) },
      contested: m?.contested ?? null, chop5m: m?.chop5m ?? null,
    },
    lastSweep: zoneView?.lastSweep ? { ...zoneView.lastSweep, at: iso(zoneView.lastSweep.atMs) } : null,
    lastCall: isCall ? { direction: decision.direction, grade: grade ?? decision.grade ?? null, path: decision.path ?? null, subtype: decision.subtype ?? null,
      level: decision.level ?? null, tf: decision.callEvidenceTf ?? null, heldCycles: decision.heldCycles ?? 0, anchor: Number.isFinite(decision.anchor) ? decision.anchor : null,
      evidenceBarCloseAt: iso(decision.callEvidenceCloseMs), publishedAt: iso(decision.establishedAtMs) } : null,
    engine22: card?.read ? slimCard(card) : { read: false, reasonIfNot: card?.reasonIfNot ?? "NOT_READ" },
    engine18: engine18 ?? { read: false, reasonIfNot: "NOT_READ" },
  };
}
function slimCard(c) {
  return { read: true, wave: c.wave, direction: c.direction, status: c.status, complete: c.complete === true,
    waveEnd: c.waveEnd ? { status: c.waveEnd.status, price: c.waveEnd.price ?? null, publishedAt: c.waveEnd.publishedAt ?? null } : null,
    kill: c.invalidation ? { price: c.invalidation.price, when: c.invalidation.when, timeframe: c.invalidation.timeframe, brokenAt: c.invalidation.brokenAt ?? null } : null,
    expectedNext: c.expectedNext ?? null, expectedSide: c.expectedSide ?? null, expectation: c.expectation ?? null,
    // Context only: the carry never takes its kill from this saved card (it reads the current card at the reopen).
    contextOnly: true, cancelledAtClose: c.expectation?.state === "CANCELLED",
    levelsTouched: (c.levels ?? []).filter((l) => l.touched).map((l) => ({ ratio: l.ratio, price: l.price, touchedAt: l.touchedAt })),
    nextLevel: c.nextLevel ?? null, publishedAt: c.publishedAt ?? null, points: c.points ?? [], text: c.text ?? null };
}

// ---- 2. build ---------------------------------------------------------------------------------------------------
// Swing pivots: a bar whose high (low) is above (below) both neighbours'. The last one in the window.
function swings(bars) {
  const hi = [], lo = [];
  for (let i = 1; i < bars.length - 1; i++) {
    if (bars[i].high > bars[i - 1].high && bars[i].high >= bars[i + 1].high) hi.push({ price: bars[i].high, at: iso(bars[i].startMs) });
    if (bars[i].low < bars[i - 1].low && bars[i].low <= bars[i + 1].low) lo.push({ price: bars[i].low, at: iso(bars[i].startMs) });
  }
  return { hi, lo };
}
function candleAction({ bars5m, bars10m, g, haltStartMs, config }) {
  const c = config.preOpen, hb = config.zoneState.midlineHoldBandPts;
  // No lookahead: only bars that started before AND closed at or before the halt start.
  const before = (b) => b.startMs < haltStartMs && b.closeTimeMs <= haltStartMs;
  const b5 = bars5m.filter(before).slice(-c.swingLookback5mBars), b10 = bars10m.filter(before).slice(-c.swingLookback10mBars);
  const s5 = swings(b5), s10 = swings(b10);
  const rising = (xs) => xs.length >= 2 && xs.slice(-2).every((x, i, a) => i === 0 || x.price > a[i - 1].price);
  const falling = (xs) => xs.length >= 2 && xs.slice(-2).every((x, i, a) => i === 0 || x.price < a[i - 1].price);
  const lastN = b10.slice(-c.closes10mBars);
  const vsMid = g ? { bars: lastN.length, above: lastN.filter((b) => b.close > g.midline + hb).length, below: lastN.filter((b) => b.close < g.midline - hb).length,
    inBand: lastN.filter((b) => Math.abs(b.close - g.midline) <= hb).length, lastClose: lastN.at(-1)?.close ?? null } : null;
  return {
    lastBarCloseAt: iso(Math.max(b5.at(-1)?.closeTimeMs ?? -Infinity, b10.at(-1)?.closeTimeMs ?? -Infinity)),
    swing10m: { high: s10.hi.at(-1) ?? null, low: s10.lo.at(-1) ?? null }, swing5m: { high: s5.hi.at(-1) ?? null, low: s5.lo.at(-1) ?? null },
    higherLows10m: rising(s10.lo), lowerHighs10m: falling(s10.hi), higherLows5m: rising(s5.lo), lowerHighs5m: falling(s5.hi),
    closes10mVsMidline: vsMid,
    whoHeldTheClose: vsMid && vsMid.bars ? (vsMid.above === vsMid.bars - vsMid.inBand && vsMid.above > 0 ? "BUYERS" : vsMid.below === vsMid.bars - vsMid.inBand && vsMid.below > 0 ? "SELLERS" : "MIXED") : null,
  };
}
export function buildBrief({ capture, haltStartMs, now, bars5m = [], bars10m = [], config = ENGINE3_V7_CONFIG }) {
  const c = config.preOpen;
  const base = { schema: PRE_OPEN_BRIEF_SCHEMA, haltStartAt: iso(haltStartMs), haltStartMs, reopenAt: iso(reopenAfterMs(haltStartMs, config)),
    scheduledBuildAt: iso(haltStartMs + c.buildMinutesAfterHaltStart * MIN), builtAt: iso(now) };
  if (!capture || !Number.isFinite(capture.atMs) || capture.atMs > haltStartMs) return { ...base, status: "NO_CAPTURE_BEFORE_HALT", usable: false };
  if (!capture.zone) return { ...base, status: "NO_ZONE_AT_CLOSE", usable: false, asOf: iso(capture.atMs) };
  const stale = haltStartMs - capture.atMs > c.captureMaxAgeBeforeHaltMs;
  const g = capture.zone;
  return {
    ...base,
    status: stale ? "CAPTURE_STALE" : "OK", usable: !stale, asOf: iso(capture.atMs),
    ...(stale ? { why: `v7's last evaluation before the halt was ${Math.round((haltStartMs - capture.atMs) / MIN)} min before it (max ${c.captureMaxAgeBeforeHaltMs / MIN})` } : {}),
    zone: { ...g, bufferSide: capture.visit?.bufferSide ?? null },
    priceAtClose: capture.price,
    visitAtClose: { ...capture.visit, midline: capture.midline, lastCall: capture.lastCall },
    candles: { ...candleAction({ bars5m, bars10m, g, haltStartMs, config }), lastSweep: capture.lastSweep },
    engine22: capture.engine22,
    engine18: capture.engine18,
    sources: { zone: iso(capture.atMs), visit: iso(capture.atMs), engine22: capture.engine22?.publishedAt ?? null, engine22ReadAt: iso(capture.atMs),
      engine18: capture.engine18?.asOf ?? null },
  };
}

// The pre-open state machine (one step per cycle, before the decision). Builds the brief once per halt from the capture
// carried in state (never from this cycle's view). Returns the state to carry and the brief that applies to `now`.
export function advance({ prior = null, now, bars5m = [], bars10m = [], config = ENGINE3_V7_CONFIG }) {
  let s = prior?.schema === STATE_SCHEMA ? structuredClone(prior) : { schema: STATE_SCHEMA, capture: null, brief: null, carry: null };
  const h = lastHaltStartMs(now, config);
  const codes = [];
  if (h !== null && now >= h + config.preOpen.buildMinutesAfterHaltStart * MIN && s.brief?.haltStartMs !== h) {
    s.brief = buildBrief({ capture: s.capture, haltStartMs: h, now, bars5m, bars10m, config });
    s.carry = null;
    codes.push(`PRE_OPEN_BRIEF_BUILT_${s.brief.status}`);
  }
  // The latest brief applies until the next halt; one from an older halt is stale (holiday / missing data).
  const brief = s.brief && s.brief.haltStartMs === h ? s.brief : null;
  const staleBrief = s.brief && s.brief.haltStartMs !== h ? s.brief : null;
  return { state: s, brief, staleBrief, haltStartMs: h, reopenMs: h !== null ? reopenAfterMs(h, config) : null, codes };
}

// ---- 3. use at the reopen --------------------------------------------------------------------------------------------
const sameZone = (bz, g, zoneId, tol) => Boolean(bz && g) && ((bz.zoneId && zoneId && bz.zoneId === zoneId) || (Math.abs(bz.low - g.low) <= tol && Math.abs(bz.high - g.high) <= tol));
const beyondKill = (x, kill) => (kill.when === "CLOSE_BELOW" ? x < kill.price : x > kill.price);

// The Engine 22 rule for the carry, from the CURRENT card (read this cycle) only. `sinceMs` = the reopen (decideCarry) or the
// carried call's bar close (carriedGuard). Returns { mode, kill, killedSince, note, ... }:
//   CURRENT_CARD      the card is read and its count is live: its kill (invalidation) is checked on closes since `sinceMs`;
//   KILLED_SINCE      the count died (10m close beyond the kill, or Engine 22 KILLED) at or after `sinceMs`: drop / end;
//   PRICE_RULES_ONLY  not read, no kill, or the count was already cancelled / killed / waiting for a recount before `sinceMs`
//                     (a kill from such a card is never used).
export function currentCardRule({ card = null, sinceMs = null } = {}) {
  const only = (why, extra = {}) => ({ mode: "PRICE_RULES_ONLY", kill: null, killedSince: false, why, note: `Engine 22 ${why}: carry on price rules only`, ...extra });
  try {
    const cur = card?.read ? { wave: card.wave ?? null, direction: card.direction ?? null, status: card.status ?? null, publishedAt: card.publishedAt ?? null,
      expectation: card.expectation?.state ?? null, waveEnd: card.waveEndState?.visible ? card.waveEndState.status : card.waveEnd?.status ?? null } : null;
    if (!card?.read) return only(`card not read (${String(card?.reasonIfNot ?? "NOT_READ").toLowerCase().replace(/_/g, " ")})`, { card: null });
    const after = (iso) => { const t = Date.parse(iso ?? ""); return Number.isFinite(t) && Number.isFinite(sinceMs) && t >= sinceMs ? t : null; };
    const ws = card.waveEndState?.visible ? card.waveEndState : null;
    if (ws?.status === "KILLED") {
      const t = after(ws.statusChangedAt ?? ws.publishedAt);
      return t !== null ? { mode: "KILLED_SINCE", kill: ws.kill ?? null, killedSince: true, at: new Date(t).toISOString(), note: "Engine 22 wave end KILLED", card: cur }
        : only("count killed before the reopen (wave end KILLED)", { card: cur });
    }
    if (card.expectation?.state === "CANCELLED") {
      const t = after(card.invalidation?.brokenAt);
      if (t !== null) return { mode: "KILLED_SINCE", kill: { price: card.invalidation.price, when: card.invalidation.when }, killedSince: true, at: new Date(t).toISOString(),
        note: "Engine 22 kill broken (10m close)", card: cur };
      return only(`count cancelled before the reopen (${String(card.expectation.reason ?? "").toLowerCase().replace(/_/g, " ")})`, { card: cur });
    }
    const inv = card.invalidation;
    if (!inv || !Number.isFinite(inv.price) || !["CLOSE_BELOW", "CLOSE_ABOVE"].includes(inv.when)) return only("current card has no kill", { card: cur });
    return { mode: "CURRENT_CARD", kill: { price: inv.price, when: inv.when }, killedSince: false, note: `Engine 22 now: kill ${inv.when === "CLOSE_BELOW" ? "below" : "above"} ${inv.price}`, card: cur };
  } catch {
    return only("card read error", { card: null });
  }
}

// Decide the carry once (first cycle with enough completed bars after the reopen). Returns { status, final, ... } and,
// when every re-check except the entry checks passed, `candidate` (the call to seed); the orchestrator runs decide +
// entry checks on it and calls finishCarry.
export function decideCarry({ brief, reopenMs, now, location, visit, bars1m = [], bars5m = [], bars10m = [], evidence = null, card = null, asOf = {}, config = ENGINE3_V7_CONFIG }) {
  const c = config.preOpen, hb = config.zoneState.midlineHoldBandPts;
  const out = (status, extra = {}) => ({ status, final: true, at: iso(now), ...extra });
  if (!brief) return { status: "NO_BRIEF", final: false, silent: true };
  if (!Number.isFinite(reopenMs) || now < reopenMs) return { status: "BEFORE_REOPEN", final: false };
  // Outside the carry window (e.g. a cold start mid-session): nothing to decide, nothing published.
  if (now - reopenMs > c.decisionWindowMs) return { status: "OUTSIDE_CARRY_WINDOW", final: false, silent: true };
  if (!brief.usable) return out("BRIEF_NOT_USABLE", { why: brief.why ?? brief.status });
  const after = bars1m.filter((b) => b.startMs >= reopenMs && b.closeTimeMs <= now);
  if (!after.length) return { status: "WAITING_FIRST_BAR", final: false };
  const g = location?.zone ?? null, bz = brief.zone;
  const call = brief.visitAtClose?.lastCall ?? null;
  const context = { owner: brief.visitAtClose?.midline?.owner ?? null, wave: brief.engine22?.read ? `${brief.engine22.wave} ${brief.engine22.direction} ${String(brief.engine22.status).toLowerCase()}` : null,
    whoHeldTheClose: brief.candles?.whoHeldTheClose ?? null, lastCall: call ? `${call.direction} ${call.grade ?? ""}`.trim() : null };
  if (!g) return { status: "WAITING_ENGINE26_ZONE", final: false };
  if (!sameZone(bz, g, location?.zoneId, c.sameZoneTolPts)) return out("FRESH_VISIT_DIFFERENT_ZONE", { contextOnly: true, context });
  const first = after[0];
  if (!inZoneOrApproachBand(first.close, g, bz.bufferSide ?? "UNKNOWN")) return out("FRESH_VISIT_GAP_OUTSIDE_ZONE_AND_BUFFER", { contextOnly: true, context, firstClose: first.close });
  if (!call) return out("CONTINUE_CONTEXT_ONLY_NO_CALL_AT_CLOSE", { contextOnly: true, context });
  if (after.length < c.confirmBars1m || !visit?.active || visit.firstBarBack) return { status: "WAITING_CONFIRM_BARS", final: false, barsAfterReopen: after.length };
  // Price-feed guard: never overridden. A mismatch / no price defers the decision (within the window).
  if (asOf?.price === null || asOf?.price === undefined || asOf?.mismatch || asOf?.unchecked) return { status: "WAITING_PRICE_FEED_GUARD", final: false };
  const D = call.direction, L = D === "LONG", mid = g.midline;
  const fails = [];
  if (context.owner && context.owner !== (L ? "BUYERS" : "SELLERS")) fails.push("MIDLINE_OWNER_AT_CLOSE_AGAINST_CALL");
  // Kill level: from the CURRENT Engine 22 card only (read this cycle; the brief's card is context only). A completed close
  // beyond it since the reopen (any of killCheckTimeframes) or the as-of price beyond it drops the carry; so does a count
  // killed since the reopen. Not read / cancelled before the reopen = price rules only (said in the record and the reason).
  const e22 = currentCardRule({ card, sinceMs: reopenMs });
  const tfBars = { "1m": after, "5m": bars5m.filter((b) => b.startMs >= reopenMs && b.closeTimeMs <= now), "10m": bars10m.filter((b) => b.startMs >= reopenMs && b.closeTimeMs <= now) };
  if (e22.killedSince) fails.push("KILL_LEVEL_BROKEN");
  else if (e22.kill) {
    const hit = c.killCheckTimeframes.flatMap((tf) => tfBars[tf] ?? []).find((b) => beyondKill(b.close, e22.kill));
    if (hit || beyondKill(asOf.price, e22.kill)) fails.push("KILL_LEVEL_BROKEN");
  }
  context.engine22Now = { mode: e22.mode, note: e22.note, kill: e22.kill, card: e22.card ?? null };
  // Held 10m break against the carried side: standing at the close, standing now, or a pair of completed 10m closes
  // beyond the midline band against it since the reopen.
  const against = (b) => (L ? b.close < mid - hb : b.close > mid + hb);
  const t10 = tfBars["10m"];
  if (brief.visitAtClose?.midline?.heldBreak?.[OPP[D]]?.standing || evidence?.midline?.heldBreak?.[OPP[D]]?.standing
      || t10.some((b, i) => against(b) && t10[i + 1] && against(t10[i + 1]))) fails.push("HELD_10M_BREAK_AGAINST_CARRIED_SIDE");
  // Price on the call's side of the midline (the hold band counts as holding), every completed 1m close since the reopen.
  const onSide = (x) => (L ? x >= mid - hb : x <= mid + hb);
  if (!after.every((b) => onSide(b.close)) || !onSide(asOf.price)) fails.push("PRICE_NOT_ON_THE_CALLS_SIDE_OF_THE_MIDLINE");
  if (fails.length) return out("CARRY_DROPPED", { reasons: fails, context, carried: call });
  return { status: "RECHECK_ENTRY", final: false, context, candidate: { ...call, establishedBarCloseMs: after.at(-1).closeTimeMs } };
}

// After decide + entry checks on the seeded call.
export function finishCarry({ pending, decision, entry, grade, enabled, now }) {
  const call = pending.candidate;
  const passed = decision?.direction === call.direction && entry?.entryOk === true;
  const wouldBe = { direction: decision?.direction ?? null, grade: grade ?? null, path: decision?.path ?? null, subtype: decision?.subtype ?? null, heldCycles: decision?.heldCycles ?? 0,
    entryOk: entry?.entryOk === true, blockers: (entry?.blockers ?? []).map((b) => b.code) };
  return { status: passed ? (enabled ? "CARRIED" : "WOULD_CARRY") : "CARRY_DROPPED", final: true, at: iso(now), context: pending.context, carried: call,
    ...(passed ? {} : { reasons: decision?.direction !== call.direction ? ["CARRIED_CALL_DID_NOT_HOLD_ON_REOPEN_BARS"] : ["ENTRY_CHECKS_FAILED", ...wouldBe.blockers] }),
    wouldBe, liveEffect: passed && enabled };
}

// While a carried call is still held: a completed close beyond the kill or a held 10m break against it ends it.
// The kill comes from the CURRENT Engine 22 card (read this cycle), as at the reopen; not read / cancelled earlier = price rules.
export function carriedGuard({ carry, priorDecision, reopenMs, now, bars1m = [], bars5m = [], bars10m = [], evidence = null, brief, card = null, config = ENGINE3_V7_CONFIG }) {
  const cc = priorDecision?.carriedFromBrief;
  if (!cc || !priorDecision?.held || carry?.status !== "CARRIED" || priorDecision.establishedBarCloseMs !== cc.establishedBarCloseMs) return null;
  const D = priorDecision.held, hb = config.zoneState.midlineHoldBandPts, mid = brief?.zone?.midline;
  const e22 = currentCardRule({ card, sinceMs: cc.establishedBarCloseMs });
  const k = e22.kill;
  const since = (bs) => bs.filter((b) => b.closeTimeMs > cc.establishedBarCloseMs && b.closeTimeMs <= now);
  if (e22.killedSince) return "KILL_LEVEL_BROKEN_AFTER_CARRY";
  if (k && Number.isFinite(k.price) && config.preOpen.killCheckTimeframes.some((tf) => since(tf === "1m" ? bars1m : tf === "5m" ? bars5m : bars10m).some((b) => beyondKill(b.close, k)))) return "KILL_LEVEL_BROKEN_AFTER_CARRY";
  const against = (b) => (D === "LONG" ? b.close < mid - hb : b.close > mid + hb);
  const t10 = bars10m.filter((b) => b.startMs >= reopenMs && b.closeTimeMs <= now);
  if (evidence?.midline?.heldBreak?.[OPP[D]]?.standing || (Number.isFinite(mid) && t10.some((b, i) => against(b) && t10[i + 1] && against(t10[i + 1])))) return "HELD_10M_BREAK_AGAINST_AFTER_CARRY";
  return null;
}

// ---- record pieces ------------------------------------------------------------------------------------------------
export function lookedAtLine({ brief, carry, enabled }) {
  if (!brief) return null;
  const v = brief.visitAtClose ?? {}, m = v.midline ?? {}, call = v.lastCall;
  const close = `close ${brief.asOf ?? "?"}`;
  const zone = brief.zone ? `zone ${brief.zone.low}-${brief.zone.high} mid ${brief.zone.midline}` : "no zone";
  const own = m.owner ? `${m.owner.toLowerCase()} owned the midline (10m held: buyers ${m.defended10m?.BUYERS ?? 0}, sellers ${m.defended10m?.SELLERS ?? 0})` : "no midline owner";
  const e22 = brief.engine22?.read ? `Submicro at the close ${brief.engine22.wave} ${brief.engine22.direction} ${String(brief.engine22.status).toLowerCase()}${brief.engine22.kill ? `, kill ${brief.engine22.kill.when === "CLOSE_BELOW" ? "below" : "above"} ${brief.engine22.kill.price}` : ""}${brief.engine22.expectation?.state === "CANCELLED" ? " (cancelled at the close)" : ""} (context only)` : "Submicro not read at the close";
  const last = call ? `last call ${call.direction} ${call.grade ?? ""} held ${call.heldCycles}`.replace(/\s+/g, " ") : "no call at the close";
  const res = !carry ? "" : carry.status === "CARRIED" ? `; CARRIED ${carry.carried?.direction}` : carry.status === "WOULD_CARRY" ? `; would carry ${carry.carried?.direction} (shadow)`
    : `; ${carry.status.toLowerCase().replace(/_/g, " ")}${carry.reasons?.length ? ` (${carry.reasons[0].toLowerCase().replace(/_/g, " ")})` : ""}`;
  const now22 = carry?.context?.engine22Now?.note ? `; ${carry.context.engine22Now.note}` : "";
  return `pre-open brief (${enabled ? "used" : "shadow"}): ${brief.status !== "OK" ? `${brief.status.toLowerCase().replace(/_/g, " ")}; ` : ""}${close}; ${zone}; ${own}; ${last}; ${e22}${res}${now22}`;
}
