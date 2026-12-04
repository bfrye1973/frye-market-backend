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
import { normalizeEngine22Submicro, normalizeEngine22Fib, readSubmicroCard } from "./sourceEngine22.js";
import { readEngine18Context, readEngine18Liquidity, readEngine18InZone } from "./sourceEngine18.js";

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

// R6 (owner §10 core principle, OWNER-LOCKED): "small details (speed of arrival, a 5m close a hair across the midline,
// chop on smaller bars) can LOWER THE GRADE, NEVER OVERRULE a defended midline. Only real proof that the defense failed
// changes the direction." Generic for both sides. Defended for `side` when any of:
//   Engine 18 midline vote DEFENDED with the defender of that side (inZone expected defender / holder), Engine 18
//   currentHolder at the midline = that side, Engine 18 zone-card midline DEFENDED for that side, or v7's own held
//   midline tests for that side (10m bias / midline owner / >= r6.ownMidlineDefenseMinTests held 5m or 10m tests).
// Failure proof (any): a held 10m close beyond the band against the side (v7), Engine 18 midline BROKEN (held 10m rule),
//   DEFENSE_FAILING at the midline on r6.sustainedFailingMinutes straight completed 1m bars. A FAILING tag alone is not proof.
const DEFENDER = { LONG: "BUYERS", SHORT: "SELLERS" };
export function midlineDefenseRead({ side, inZone = null, liquidity = null, evidence = null, zoneView = null, config = ENGINE3_V7_CONFIG } = {}) {
  if (side !== "LONG" && side !== "SHORT") return { side: null, defended: false, by: [], failureProof: [] };
  const who = DEFENDER[side], opp = side === "LONG" ? "SHORT" : "LONG";
  const by = [], proof = [];
  const iz = inZone?.read ? inZone.data : null;
  if (iz) {
    const mv = String(iz.votes?.MIDLINE ?? "").toUpperCase();
    const h = iz.holders?.MIDLINE;
    const defender = h?.side && h.side !== "NONE" ? h.side : iz.expectedDefender;
    if (mv === "DEFENDED" && defender === who) by.push(`Engine 18 midline DEFENDED (${who.toLowerCase()})`);
    if (h?.side === who) by.push(`Engine 18: ${h.text ?? `${who.toLowerCase()} hold the midline`}`);
    if (iz.midlineBroken) proof.push("Engine 18 midline BROKEN (held 10m close beyond the band)");
    if (iz.sustainedFailingAtMidline) proof.push(`Engine 18 defense failing at the midline ${config.r6.sustainedFailingMinutes} straight minutes`);
  }
  const lm = liquidity?.read ? (liquidity.data?.levels ?? []).find((l) => l.level === "MIDLINE") : null;
  if (lm && lm.state === "DEFENDED" && lm.protects === side) by.push(`Engine 18 zone card: midline DEFENDED (${who.toLowerCase()})`);
  if (lm && lm.state === "BROKEN" && !iz) proof.push("Engine 18 zone card: midline BROKEN");
  const m = evidence?.midline ?? null;
  if (m?.bias?.direction === side) by.push(`v7: ${who.toLowerCase()} hold the midline (10m bias)`);
  else if (m?.owner?.[side]) by.push(`v7: ${who.toLowerCase()} own the midline`);
  else {
    const held = Object.entries(zoneView?.defense ?? {}).filter(([k, d]) => /^(5m|10m)\|MIDLINE$/.test(k) && d?.side === who).reduce((a, [, d]) => Math.max(a, d.count ?? 0), 0);
    if (held >= config.r6.ownMidlineDefenseMinTests) by.push(`v7: ${who.toLowerCase()} held ${held} midline tests`);
  }
  if (m?.heldBreak?.[opp]?.standing) proof.push("v7: held 10m close beyond the midline band against the call");
  return { side, defender: who, defended: by.length > 0, by, failureProof: proof };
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

// The published `context` (record field), in read order.
export function buildContextRecord({ now, card, location, liquidity, inZone = undefined, zoneView = null, evidence = null, engine4, confluence, siren, sirenSource }) {
  const age = (iso) => { const t = toMs(iso); return t === null ? null : now - t; };
  const strip = (x) => { if (!x) return null; const { read, reasonIfNot, ...rest } = x; return rest; };
  const g = location?.zone ?? null;
  const m = evidence?.midline ?? null;
  const sources = [
    { step: 1, source: "ENGINE22_SUBMICRO", read: card?.read === true, reasonIfNot: card?.read ? null : card?.reasonIfNot ?? "NOT_READ",
      ageMs: card?.read ? age(card.publishedAt) : null, text: card?.text ?? "Submicro not read", data: card?.read ? strip(card) : null },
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
      text: m ? `midline: ${m.bias?.side ? `${String(m.bias.side).toLowerCase()} hold it` : m.contested ? "contested" : "no owner yet"}${zoneView?.lastSweep ? `; last sweep ${zoneView.lastSweep.edge ?? ""}` : ""}` : "price action not read",
      data: zoneView ? { midlineBias: m?.bias ?? zoneView.bias ?? null, contested: m?.contested ?? null, chop5m: m?.chop5m ?? null,
        heldBreak: m?.heldBreak ?? null, owner: m?.owner ?? null, lastSweep: zoneView.lastSweep ?? null,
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
