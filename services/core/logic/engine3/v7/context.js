// Engine 3 v7 — READ ORDER (R5; owner §11, Dec 3 19:49 / 19:55 AZ). The ONLY v7 file that reads other engines.
// Every cycle, before any decision, v7 reads its sources in this fixed owner order and builds one `context`:
//   (1) ENGINE22_SUBMICRO   the Engine 22 Submicro card the owner sees (wave, direction, status, origin, levels
//                           touched / next, invalidation, expected next, publish times)          sourceEngine22.js
//   (2) ENGINE26_LOCATION   the zone, its midline, the buffer side                                location.js
//   (3) ENGINE18_LIQUIDITY  liquidity at the midline / edges (size class, defended state, sirens) sourceEngine18.js
//   (4) PRICE_ACTION        who holds the midline, tests, sweeps (§10)                            zoneState.js / evidence.js
//   (5) ENGINE4_VOLUME      Engine 4 v8, for the record / panel only: Engine 3 never decides on it (independence)
// Every source has the same shape: { step, source, read, reasonIfNot, ageMs, data }. Missing / stale = "<X> not read",
// never guessed. Other v7 files receive what they need from here (normalized objects); none reads Engine 22 / 18.
// Switch (config.r5.enabled / args.r5Enabled): OFF = only the legacy reads below run, exactly as in R4 (identical record).
// R6 (config.r6.enabled / args.r6Enabled, needs R5): step 3 reads the Engine 18 inZone minute read first (zone card
// kept as the fallback), Engine 22 card publish times (CANDIDATE / CONFIRMED wave end), the midline-defense read that
// turns a midline-chop entry block into a one-step grade cut while the midline is defended (owner §10 core principle).

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { normalizeEngine22Submicro, normalizeEngine22Fib, readSubmicroCard, readEngine22SubmicroCard } from "./sourceEngine22.js";
import { readEngine18Context, readEngine18Liquidity, readEngine18InZone } from "./sourceEngine18.js";
import { acceptanceOwnerText } from "./midlineAcceptance.js";
import { waveEndSupport } from "./waveEndState.js";

export const READ_ORDER = Object.freeze(["ENGINE22_SUBMICRO", "ENGINE26_LOCATION", "ENGINE18_LIQUIDITY", "PRICE_ACTION", "ENGINE4_VOLUME"]);
const toMs = (x) => (typeof x === "number" ? x : Number.isFinite(Date.parse(String(x ?? ""))) ? Date.parse(String(x)) : null);

export function readOrderEnabled(args = {}, config = ENGINE3_V7_CONFIG) {
  return args?.r5Enabled === true || (args?.r5Enabled === undefined && config?.r5?.enabled === true);
}

export function r6Enabled(args = {}, config = ENGINE3_V7_CONFIG) {
  return readOrderEnabled(args, config) && (args?.r6Enabled === true || (args?.r6Enabled === undefined && config?.r6?.enabled === true));
}

// Step 1 (and the legacy Engine 22 reads, unchanged): runs FIRST in the cycle.
export function readEngine22Step({ args = {}, now, seen = null, bars10m = [], config = ENGINE3_V7_CONFIG, r5 = false, r6 = false } = {}) {
  const card = r5 ? readSubmicroCard({ engine22WaveStrategy: args.engine22WaveStrategy ?? null, now, bars10m, r6 }) : null;
  const engine22 = normalizeEngine22Submicro({ engine22Submicro: args.engine22Submicro, engine22WaveStrategy: args.engine22WaveStrategy, now, seen, config });
  const fib = normalizeEngine22Fib({ engine22Fib: args.engine22Fib, engine22WaveStrategy: args.engine22WaveStrategy, now, config });
  return { card, engine22, fib };
}

// Step 1, Engine 22 wave-end STATE (waveEndState.js; switch ENGINE3_V7_WAVE_END_STATE_ENABLED): the same Submicro card through
// the shared reader with the wave-end state (CANDIDATE / DEVELOPING / CONFIRMED / KILLED, known-at <= now only), and the
// support v7 may take from it this cycle. Read every cycle whatever the switch (OFF: shadow only). Never throws.
export function readWaveEndStep({ args = {}, now, bars10m = [], config = ENGINE3_V7_CONFIG } = {}) {
  let card = null;
  try { card = readEngine22SubmicroCard({ engine22WaveStrategy: args.engine22WaveStrategy ?? null, now, bars10m, r6: true, waveEndState: true }); } catch { card = null; }
  return { card, support: waveEndSupport({ card, bars10m, now, config }) };
}

// Step 3 (and the legacy rule 14 Engine 18 input, unchanged: still `engine18Record`, not wired by the snapshot).
// R6: the inZone minute read is read first; the R5 zone-card read stays as the fallback (and for the edge votes /
// size class). A feed that fails closed (stale, other contract, health) fails the card read too: same file.
export function readEngine18Step({ args = {}, g = null, now, approachSide = "UNKNOWN", config = ENGINE3_V7_CONFIG, r5 = false, r6 = false } = {}) {
  const legacy = readEngine18Context({ engine18Record: args.engine18Record, g, now, approachSide, config });
  let liquidity = r5 ? readEngine18Liquidity({ engine18Feed: args.engine18Feed ?? null, g, now, config, ...(r6 ? { r6: true } : {}) }) : null;
  if (!r6) return { legacy, liquidity };
  const inZone = readEngine18InZone({ engine18ZoneRead: args.engine18ZoneRead ?? null, engine18ZoneFeedApi: args.engine18ZoneFeedApi ?? null, g, now,
    barContract: args.barContract ?? null, config });
  if (!inZone.read && inZone.failClosed && liquidity?.read) liquidity = { read: false, reasonIfNot: inZone.reasonIfNot, ageMs: inZone.ageMs ?? null, text: "Engine 18 not read" };
  return { legacy, liquidity, inZone };
}

// R6 (owner §10 core principle, OWNER-LOCKED; Sentinel #590): "small details (speed of arrival, a 5m close a hair
// across the midline, chop on smaller bars) can LOWER THE GRADE, NEVER OVERRULE a defended midline. Only real proof that
// the defense failed changes the direction." Generic for both sides. INDEPENDENT proof of defence for `side` only:
//   Engine 18 midline DEFENDED with its current holder = that side (minute read), Engine 18 zone card midline DEFENDED for
//   that side, or >= r6.ownMidlineDefenseMinTests held midline tests for that side (Engine 18 holder counts or v7's 5m / 10m
//   tests). v7's own 10m bias / midline owner alone is NOT proof. Engine 18 must be read, and must not show the other side
//   holding the midline.
// Failure proof (any): a held 10m close beyond the band against the side (v7), a BROKEN midline from EITHER Engine 18
//   source (minute read or zone card, whatever the other says), DEFENSE_FAILING at the midline on
//   r6.sustainedFailingMinutes straight completed 1m bars. A FAILING tag alone is not proof.
// `agreeing`: distinct independent sources for `side` (Engine 18, v7 held tests, the Engine 22 Submicro expected side).
const DEFENDER = { LONG: "BUYERS", SHORT: "SELLERS" };
export function midlineDefenseRead({ side, inZone = null, liquidity = null, evidence = null, zoneView = null, card = null, config = ENGINE3_V7_CONFIG } = {}) {
  const empty = { side: null, defended: false, by: [], against: [], failureProof: [], engine18Read: false, agreeing: [] };
  if (side !== "LONG" && side !== "SHORT") return empty;
  const who = DEFENDER[side], oppWho = side === "LONG" ? "SELLERS" : "BUYERS", opp = side === "LONG" ? "SHORT" : "LONG";
  const minT = config.r6.ownMidlineDefenseMinTests;
  const by = [], against = [], proof = [];
  const iz = inZone?.read ? inZone.data : null;
  const lm = liquidity?.read ? (liquidity.data?.levels ?? []).find((l) => l.level === "MIDLINE") : null;
  const engine18Read = Boolean(iz) || Boolean(liquidity?.read);
  if (iz) {
    const mv = iz.votes?.MIDLINE, h = iz.holders?.MIDLINE;
    if (mv === "DEFENDED" && h?.side === who) by.push({ source: "ENGINE18", text: `Engine 18 midline DEFENDED, ${who.toLowerCase()} hold it` });
    const n = who === "BUYERS" ? h?.heldBuyers ?? 0 : h?.heldSellers ?? 0;
    if (n >= minT) by.push({ source: "ENGINE18", text: `Engine 18: ${who.toLowerCase()} held ${n} midline tests` });
    if (h?.side === oppWho) against.push(`Engine 18: ${oppWho.toLowerCase()} hold the midline`);
    if (iz.midlineBroken) proof.push("Engine 18 midline BROKEN (held 10m close beyond the band)");
    if (iz.sustainedFailingAtMidline) proof.push(`Engine 18 defense failing at the midline ${config.r6.sustainedFailingMinutes} straight minutes`);
  }
  if (lm) {
    if (lm.state === "DEFENDED" && lm.protects === side) by.push({ source: "ENGINE18", text: `Engine 18 zone card: midline DEFENDED (${who.toLowerCase()})` });
    if (lm.state === "DEFENDED" && lm.protects === opp) against.push(`Engine 18 zone card: midline DEFENDED for ${oppWho.toLowerCase()}`);
    if (lm.state === "BROKEN") proof.push("Engine 18 zone card: midline BROKEN");
  }
  const held = Object.entries(zoneView?.defense ?? {}).filter(([k, d]) => /^(5m|10m)\|MIDLINE$/.test(k) && d?.side === who).reduce((a, [, d]) => Math.max(a, d.count ?? 0), 0);
  if (held >= minT) by.push({ source: "V7_HELD_TESTS", text: `v7: ${who.toLowerCase()} held ${held} midline tests` });
  if (evidence?.midline?.heldBreak?.[opp]?.standing) proof.push("v7: held 10m close beyond the midline band against the call");
  if (!engine18Read) against.push("Engine 18 not read");
  const agreeing = [...new Set([...by.map((x) => x.source), ...(card?.read && card.expectedSide === side ? ["ENGINE22_SUBMICRO"] : [])])];
  return { side, defender: who, defended: by.length > 0 && engine18Read && !against.length, by: by.map((x) => x.text), against, failureProof: proof, engine18Read, agreeing };
}

// Step 5: Engine 4 v8 for the record only. In the snapshot Engine 4 v8 runs AFTER Engine 3 v7, so it is normally not
// available this cycle; a record passed in (args.engine4V8) is shown when fresh. Never used by the decision.
export function readEngine4Step({ args = {}, now }) {
  const r = args.engine4V8;
  if (!r || typeof r !== "object") return { read: false, reasonIfNot: "ENGINE4_V8_RUNS_AFTER_ENGINE3_V7_THIS_CYCLE", ageMs: null, data: null };
  const at = toMs(r.evaluatedAt);
  if (at === null || at > now) return { read: false, reasonIfNot: "ENGINE4_V8_TIME_INVALID_OR_FUTURE", ageMs: null, data: null };
  if (now - at > 2 * 60000) return { read: false, reasonIfNot: "ENGINE4_V8_STALE", ageMs: now - at, data: null };
  return { read: true, reasonIfNot: null, ageMs: now - at, data: { state: r.state ?? null, side: r.side ?? null, read: r.read ?? null, usedByDecision: false } };
}

// Pre-open brief (preOpenBrief.js): the Engine 22 Submicro card (shared reader, tolerant R6 fields) and the Engine 18
// votes (inZone minute read first, the zone card as the fallback) that the brief keeps from v7's last pre-halt cycle.
// Read whatever R5 / R6 are set to (the brief is built and logged with every switch OFF). Never throws.
export function readPreOpenSources({ args = {}, g = null, now, bars10m = [], config = ENGINE3_V7_CONFIG } = {}) {
  let card = null, engine18 = { read: false, reasonIfNot: "NOT_READ" };
  // The card read NOW (point in time): the carry at the reopen takes its kill / wave context from it (never from the brief).
  try { card = readEngine22SubmicroCard({ engine22WaveStrategy: args.engine22WaveStrategy ?? null, now, bars10m, r6: true, waveEndState: true }); } catch { card = null; }
  try {
    const iz = args.engine18ZoneRead || args.engine18ZoneFeedApi ? readEngine18InZone({ engine18ZoneRead: args.engine18ZoneRead ?? null, engine18ZoneFeedApi: args.engine18ZoneFeedApi ?? null, g, now, barContract: args.barContract ?? null, config }) : null;
    if (iz?.read) {
      engine18 = { read: true, via: "ENGINE18_IN_ZONE", asOf: Number.isFinite(iz.data.asOfMs) ? new Date(iz.data.asOfMs).toISOString() : null,
        votes: { TOP: iz.data.votes?.TOP ?? null, MIDLINE: iz.data.votes?.MIDLINE ?? null, BOTTOM: iz.data.votes?.BOTTOM ?? null }, sizeClass: iz.data.sizeClass ?? null };
    } else {
      const lq = readEngine18Liquidity({ engine18Feed: args.engine18Feed ?? null, g, now, config, r6: true });
      if (lq.read) {
        const st = (k) => lq.data.levels.find((l) => l.level === k)?.state ?? null;
        engine18 = { read: true, via: "ENGINE18_ZONE_CARD", asOf: Number.isFinite(Number(args.engine18Feed?.asOfMs)) ? new Date(Number(args.engine18Feed.asOfMs)).toISOString() : null,
          votes: { TOP: st("TOP"), MIDLINE: st("MIDLINE"), BOTTOM: st("BOTTOM") }, sizeClass: lq.data.zoneSizeClass ?? null };
      } else engine18 = { read: false, reasonIfNot: iz && !iz.read ? iz.reasonIfNot : lq.reasonIfNot };
    }
  } catch { engine18 = { read: false, reasonIfNot: "ENGINE18_READ_ERROR_IGNORED" }; }
  return { card, engine18 };
}

// The published `context` (record field), in read order.
export function buildContextRecord({ now, card, location, liquidity, inZone = undefined, zoneView = null, evidence = null, engine4, confluence, siren, sirenSource, waveEndLine = null }) {
  const age = (iso) => { const t = toMs(iso); return t === null ? null : now - t; };
  const strip = (x) => { if (!x) return null; const { read, reasonIfNot, ...rest } = x; return rest; };
  const g = location?.zone ?? null;
  const m = evidence?.midline ?? null;
  const sources = [
    { step: 1, source: "ENGINE22_SUBMICRO", read: card?.read === true, reasonIfNot: card?.read ? null : card?.reasonIfNot ?? "NOT_READ",
      ageMs: card?.read ? age(card.publishedAt) : null, text: `${card?.text ?? "Submicro not read"}${card?.read && waveEndLine ? `; ${waveEndLine}` : ""}`, data: card?.read ? strip(card) : null },
    { step: 2, source: "ENGINE26_LOCATION", read: Boolean(g), reasonIfNot: g ? null : location?.alarm === "UNKNOWN" ? "NO_AS_OF_PRICE" : "NO_ENGINE26_ZONE", ageMs: null,
      text: g ? `zone ${g.low}-${g.high}, midline ${g.midline}, buffer ${g.band} (${location.approachSide ?? "UNKNOWN"} side), alarm ${location.alarm}` : "Engine 26 zone not read",
      data: g ? { zoneId: location.zoneId ?? null, low: g.low, high: g.high, midline: g.midline, buffer: g.band, approachSide: location.approachSide ?? null,
        alarm: location.alarm ?? null, price: location.price ?? null, position: location.position ?? null } : null },
    inZone === undefined
      ? { step: 3, source: "ENGINE18_LIQUIDITY", read: liquidity?.read === true, reasonIfNot: liquidity?.read ? null : liquidity?.reasonIfNot ?? "NOT_READ",
        ageMs: liquidity?.ageMs ?? null, text: liquidity?.text ?? "Engine 18 not read", data: liquidity?.read ? liquidity.data : null }
      // R6: the inZone minute read first, the zone card as the fallback; one source line either way.
      : { step: 3, source: "ENGINE18_LIQUIDITY", read: inZone?.read === true || liquidity?.read === true,
        via: inZone?.read ? "ENGINE18_IN_ZONE" : liquidity?.read ? "ENGINE18_ZONE_CARD_FALLBACK" : null,
        reasonIfNot: inZone?.read || liquidity?.read ? null : inZone?.reasonIfNot ?? liquidity?.reasonIfNot ?? "NOT_READ",
        inZoneReasonIfNot: inZone?.read ? null : inZone?.reasonIfNot ?? null,
        ageMs: inZone?.read ? inZone.ageMs : liquidity?.ageMs ?? null,
        text: inZone?.read ? `${inZone.text}${liquidity?.read ? `; ${liquidity.text.replace(/^Engine 18: /, "zone card: ")}` : ""}` : liquidity?.read ? liquidity.text : "Engine 18 not read",
        data: inZone?.read || liquidity?.read ? { inZone: inZone?.read ? inZone.data : null, zoneCard: liquidity?.read ? liquidity.data : null } : null },
    { step: 4, source: "PRICE_ACTION", read: Boolean(zoneView), reasonIfNot: zoneView ? null : "NO_ZONE_MEMORY", ageMs: null,
      text: m ? `midline: ${m.bias?.side ? `${String(m.bias.side).toLowerCase()} hold it` : m.acceptance?.owner ? acceptanceOwnerText(m.acceptance) : m.contested ? "contested" : "no owner yet"}${zoneView?.lastSweep ? `; last sweep ${zoneView.lastSweep.edge ?? ""}` : ""}` : "price action not read",
      data: zoneView ? { midlineBias: m?.bias ?? zoneView.bias ?? null, contested: m?.contested ?? null, chop5m: m?.chop5m ?? null,
        heldBreak: m?.heldBreak ?? null, owner: m?.owner ?? null, ...(m?.acceptance ? { acceptance: m.acceptance } : {}), lastSweep: zoneView.lastSweep ?? null,
        defense: Object.fromEntries(Object.entries(zoneView.defense ?? {}).map(([k, d]) => [k, { side: d.side ?? null, count: d.count ?? 0, state: d.quality?.state ?? null }])) } : null },
    { step: 5, source: "ENGINE4_VOLUME", read: engine4?.read === true, reasonIfNot: engine4?.reasonIfNot ?? null, ageMs: engine4?.ageMs ?? null,
      text: engine4?.read ? `Engine 4 v8 ${engine4.data.state ?? ""} ${engine4.data.side ?? ""} (record only)` : "Engine 4 not read (record only)", data: engine4?.data ?? null, usedByDecision: false },
  ];
  return {
    schema: "engine3.v7.context.v1", readOrder: READ_ORDER, sources,
    confluence: confluence ? { state: confluence.state, reason: confluence.reason, side: confluence.side ?? null, text: confluence.text ?? null,
      agreeing: confluence.active ? { low: confluence.active.low, high: confluence.active.high, sources: confluence.active.sources, members: confluence.active.members } : null,
      clusters: (confluence.clusters ?? []).filter((k) => k.agreeing >= 2).map((k) => ({ low: k.low, high: k.high, sources: k.sources, qualifies: k.qualifies, failedAt: k.failedAt ?? null,
        labels: k.members.map((x) => x.label) })),
      gradeRaise: confluence.gradeRaise === true, gradeNote: confluence.gradeNote ?? null, cancelledBy: confluence.cancelledBy ?? null } : null,
    siren: siren ? { state: siren.state, source: sirenSource, text: siren.text ?? null } : null,
    lookedAt: sources.map((s) => `${s.step}. ${s.read ? s.text : s.text ?? `${s.source} not read`}`),
  };
}
