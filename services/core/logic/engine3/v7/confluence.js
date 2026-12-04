// Engine 3 v7 — R5 GENERIC LEVEL CONFLUENCE (owner §11, Dec 3 19:55 AZ: "a long-term fix, not band-aids").
// Pure, never throws. A heads-up only: it never makes a call, a direction or an entry.
//
// One rule for every source and every night:
//   1. Level list from all read sources (context.js): Engine 22 Submicro card levels (retracement / extension),
//      the Engine 26 zone (top, midline, bottom), Engine 18 liquidity at the midline / edges (BIG size class or a
//      DEFENDED level; FAILING / BROKEN levels are not support, they cancel the expectation there).
//   2. Levels are grouped in the direction price travels (LONG turn: from the top down; SHORT: from the bottom up):
//      a cluster = a seed level + every level within the zone buffer (owner §8: max(15% of width, 2 pts)) of it.
//   3. A cluster qualifies when >= r5.confluenceMinSources DISTINCT sources agree (and, by default, one of them is a
//      Submicro level, owner §11.2).
//   4. The side is the one the Submicro card expects (the turn after its corrective wave). No card / an impulse wave /
//      a cancelled expectation = no side = no siren.
//   5. The active cluster is the first qualifying one not failed (a completed 10m close beyond it by more than
//      r5.confluenceTolPts since the wave started). Price within the tolerance of its band = SIREN; within the zone
//      buffer before it = WATCH; further = ARMED; beyond it before the 10m close = THROUGH.
//   6. Grade (read by decision.js through the existing rule 13/17 fib turn): one step up while SIREN, only with a
//      real Engine 22 card publish time <= now (r5.gradeNeedsPublishTime). Price still confirms every call (§10).
// R6 (switch r6): Engine 18 inZone liquidity-map levels inside the zone + buffer (BUY FLOOR / SELL WALL / POC / VAH /
// VAL, the chart's labels) join the list as Engine 18 levels (same source: Engine 18 counts once per cluster); a level
// in a FAILING / BROKEN state cancels there. A cluster also takes the levels within the zone buffer of its Submicro
// level (r6.clusterAroundSubmicroLevel), so a buy floor just under a 0.786 joins it.
// The returned `siren` has the fib-siren shape, so the R4 machinery (latch, band-floor guard, fib-band reclaim GO)
// works unchanged on it.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { zoneBufferPoints } from "./zoneBuffer.js";

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const fmt = (x) => String(Math.round(x * 100) / 100);
const SRC_ORDER = ["ENGINE22_SUBMICRO", "ENGINE26_ZONE", "ENGINE18_LIQUIDITY"];

export function levelList({ card = null, g = null, liquidity = null, inZone = null, side = null, config = ENGINE3_V7_CONFIG } = {}) {
  const out = [];
  if (card?.read) for (const l of card.levels ?? []) {
    if (num(l.price) !== null) out.push({ source: "ENGINE22_SUBMICRO", price: l.price, label: `${l.ratio} of ${card.wave}`, ratio: l.ratio, touched: l.touched === true });
  }
  if (g) {
    out.push({ source: "ENGINE26_ZONE", price: g.high, label: "zone top", level: "TOP" });
    out.push({ source: "ENGINE26_ZONE", price: g.midline, label: "midline", level: "MIDLINE" });
    out.push({ source: "ENGINE26_ZONE", price: g.low, label: "zone bottom", level: "BOTTOM" });
  }
  if (liquidity?.read) for (const l of liquidity.data?.levels ?? []) {
    // R6 (inZone passed): big bids / offers only for r6.engine18BigSizeClasses AND a DEFENDED vote; NOT_READ = skipped.
    const big = l.sizeClass && (inZone ? config.r6.engine18BigSizeClasses.includes(String(l.sizeClass).toUpperCase()) && l.state === "DEFENDED"
      : config.r5.engine18BigSizeClasses.includes(String(l.sizeClass).toUpperCase()));
    const cancel = config.r5.engine18CancelStates.includes(l.state);
    const word = side === "SHORT" ? "offers" : "bids";
    if (cancel) out.push({ source: "ENGINE18_LIQUIDITY", price: l.price, label: `Engine 18 ${l.level.toLowerCase()} ${l.state}`, level: l.level, state: l.state, cancels: true });
    else if (big || l.state === "DEFENDED") out.push({ source: "ENGINE18_LIQUIDITY", price: l.price, level: l.level, state: l.state, sizeClass: l.sizeClass ?? null,
      label: `${big ? `big ${word}` : "defended"} (Engine 18${big ? ` ${l.sizeClass}` : ""}, ${String(l.state).toLowerCase()})` });
  }
  if (inZone?.read && g) {
    // The inZone votes are the same Engine 18 edge / midline votes as the zone card: FAILING / BROKEN cancels there.
    for (const [k, price] of [["TOP", g.high], ["MIDLINE", g.midline], ["BOTTOM", g.low]]) {
      const st = inZone.data?.votes?.[k];
      if (config.r5.engine18CancelStates.includes(st)) out.push({ source: "ENGINE18_LIQUIDITY", price, label: `Engine 18 ${k.toLowerCase()} ${st}`, level: k, state: st, cancels: true });
    }
  }
  if (inZone?.read && side) {
    const kinds = side === "SHORT" ? config.r6.levelKindsShort : config.r6.levelKindsLong;
    for (const l of inZone.data?.levels ?? []) {
      if (num(l.price) === null) continue;
      const cancel = l.state && config.r6.levelCancelStates.includes(l.state);
      if (cancel) out.push({ source: "ENGINE18_LIQUIDITY", price: l.price, label: `Engine 18 ${l.label} ${l.state}`, kind: l.kind, state: l.state, cancels: true });
      // Sentinel #590: only a DEFENDED (or held, no vote) Engine 18 level counts as an agreeing source; a POC / VAH / VAL
      // with no vote or an UNDEFENDED / ACCUMULATION floor is shown in the cluster, never counted.
      else if (kinds.includes(l.kind)) {
        const counts = l.state === "DEFENDED" || ((l.state === null || l.state === undefined) && (l.heldCount ?? 0) >= 1);
        out.push({ source: "ENGINE18_LIQUIDITY", price: l.price, label: `${l.label} (Engine 18${counts ? "" : ", shown, not counted"})`, kind: l.kind, heldCount: l.heldCount ?? null, ...(counts ? {} : { displayOnly: true }) });
      }
    }
  }
  return out;
}

export function buildConfluence({ card = null, g = null, liquidity = null, inZone = null, price = null, bars10m = [], now = null, config = ENGINE3_V7_CONFIG } = {}) {
  const c = config.r5;
  const off = (reason, extra = {}) => ({ state: "OFF", reason, side: null, clusters: [], active: null, gradeRaise: false, text: null, ...extra });
  try {
    if (!card?.read) return off("SUBMICRO_NOT_READ");
    if (card.expectation?.state === "CANCELLED") {
      return off(card.expectation.reason === "INVALIDATION_BROKEN_10M_CLOSE" ? "COUNT_KILLED_10M_CLOSE" : "ENGINE22_COUNT_INVALID",
        { cancelled: card.expectation });
    }
    if (!card.corrective || !card.expectedSide) return off("SUBMICRO_WAVE_IS_NOT_CORRECTIVE_NO_TURN_EXPECTED");
    if (!g) return off("NO_ENGINE26_ZONE");
    const side = card.expectedSide, L = side === "LONG";
    const buffer = zoneBufferPoints(g.high - g.low, config.location.bandPctOfWidth, config.location.bandMinPoints);
    const tol = c.confluenceTolPts;
    const all = levelList({ card, g, liquidity, inZone, side, config });
    const aroundSub = Boolean(inZone) && config.r6.clusterAroundSubmicroLevel; // R6 only (inZone passed only when R6 is on)
    const live = all.filter((x) => !x.cancels);
    // Travel order: a LONG turn is met from above (highest first); SHORT mirror.
    const ordered = [...live].sort((a, b) => (L ? b.price - a.price : a.price - b.price) || SRC_ORDER.indexOf(a.source) - SRC_ORDER.indexOf(b.source));
    const used = new Set(), clusters = [];
    for (const seed of ordered) {
      if (used.has(seed)) continue;
      const members = ordered.filter((x) => !used.has(x) && Math.abs(x.price - seed.price) <= buffer + 1e-9 && (L ? x.price <= seed.price + 1e-9 : x.price >= seed.price - 1e-9));
      members.forEach((x) => used.add(x));
      if (aroundSub) for (const sub of members.filter((x) => x.source === "ENGINE22_SUBMICRO")) {
        for (const x of ordered) if (!used.has(x) && Math.abs(x.price - sub.price) <= buffer + 1e-9 && (L ? x.price <= seed.price + 1e-9 : x.price >= seed.price - 1e-9)) { used.add(x); members.push(x); }
      }
      const sources = [...new Set(members.filter((x) => !x.displayOnly).map((x) => x.source))].sort((a, b) => SRC_ORDER.indexOf(a) - SRC_ORDER.indexOf(b));
      const low = Math.min(...members.map((x) => x.price)), high = Math.max(...members.map((x) => x.price));
      const qualifies = sources.length >= c.confluenceMinSources && (!c.confluenceRequireSubmicroLevel || sources.includes("ENGINE22_SUBMICRO"));
      clusters.push({ low, high, sources, agreeing: sources.length, qualifies,
        members: [...members].sort((a, b) => SRC_ORDER.indexOf(a.source) - SRC_ORDER.indexOf(b.source)).map((x) => ({ source: x.source, price: x.price, label: x.label })) });
    }
    const q = clusters.filter((x) => x.qualifies);
    if (!q.length) return off("NO_LEVEL_WHERE_SOURCES_AGREE", { side, clusters, levels: all });
    // Failed: a completed 10m close beyond the cluster (by more than the tolerance) since the wave started.
    const from = Date.parse(card.waveStartAt ?? "");
    const done = (bars10m ?? []).filter((b) => b.closeTimeMs <= now && (!Number.isFinite(from) || b.startMs >= from));
    const failed = (k) => done.find((b) => (L ? b.close < k.low - tol : b.close > k.high + tol)) ?? null;
    for (const k of q) { const f = failed(k); if (f) k.failedAt = new Date(f.closeTimeMs).toISOString(); }
    const idx = q.findIndex((k) => !k.failedAt);
    if (idx < 0) return off("ALL_AGREEING_LEVELS_FAILED_10M_CLOSE", { side, clusters, levels: all });
    const a = q[idx];
    // Engine 18 FAILING / BROKEN at the active level cancels the expectation there (owner, Dec 3 19:54 AZ).
    const fail18 = all.find((x) => x.cancels && x.price >= a.low - buffer && x.price <= a.high + buffer);
    if (fail18) return off("ENGINE18_DEFENSE_FAILING_AT_THE_LEVEL", { side, clusters, levels: all, active: a, cancelledBy: fail18.label });
    const p = num(price);
    const inv = card.invalidation?.price ?? null;
    const pastInv = inv !== null && p !== null && (card.invalidation.when === "CLOSE_BELOW" ? p < inv : p > inv);
    const P = L ? p : -p, lo = L ? a.low : -a.high, hi = L ? a.high : -a.low;
    const state = p === null ? "ARMED" : pastInv || P < lo - tol - 1e-9 ? "THROUGH" : P <= hi + tol + 1e-9 ? "SIREN" : P - (hi + tol) <= buffer ? "WATCH" : "ARMED";
    const head = a.members.find((x) => x.source === "ENGINE22_SUBMICRO") ?? a.members[0];
    const labels = [head, ...a.members.filter((x) => x !== head)].map((x) => x.label);
    const text = `${side} forming at ${fmt(head.price)} = ${labels.join(" = ")}`;
    // R6: when Engine 22 publishes a wave end, only a CONFIRMED one with a publish time may raise (CANDIDATE = siren only).
    const weOk = !card.waveEnd || card.waveEnd.aPlusPlusEligible === true;
    const gradeRaise = state === "SIREN" && (!c.gradeNeedsPublishTime || card.publishTimeKnown === true) && weOk;
    return {
      state, reason: { ARMED: "LEVEL_AHEAD_NOT_NEAR_YET", WATCH: "APPROACHING_THE_LEVEL", SIREN: "PRICE_AT_THE_LEVEL",
        THROUGH: pastInv ? "BEYOND_THE_INVALIDATION_WAITING_FOR_10M_CLOSE" : "THROUGH_THE_LEVEL_WAITING_FOR_10M_CLOSE" }[state],
      side, stage: idx + 1, active: a, clusters, levels: all, buffer, tolerance: tol, text,
      gradeRaise, gradeNote: state !== "SIREN" ? null : gradeRaise ? `confluence of ${a.agreeing} sources with a published Engine 22 card: grade raised`
        : !weOk ? `Engine 22 wave end ${String(card.waveEnd.status).toLowerCase()}${card.waveEnd.status === "CONFIRMED" ? " without a publish time" : ""}: siren only, no raise`
        : "Engine 22 card has no publish time: no raise from it (grade A at most from this siren)",
    };
  } catch (e) {
    return off("CONFLUENCE_ERROR_IGNORED", { error: String(e?.message ?? e).slice(0, 120) });
  }
}

// The fib-siren-shaped view of the confluence (read by evidence.js / decision.js like the C-target siren).
export function confluenceSiren(conf, card) {
  const base = { notACall: true, source: "ENGINE3_V7_R5_CONFLUENCE" };
  if (!conf || conf.state === "OFF") return { ...base, state: "OFF", health: card?.read ? "OK" : "SUBMICRO_NOT_READ", reason: conf?.reason ?? "NO_CONFLUENCE" };
  const a = conf.active;
  return { ...base, state: conf.state, health: "OK", reason: conf.reason, turnDirection: conf.side, wave: card?.wave ?? null, stage: conf.stage,
    band: { low: a.low, high: a.high }, reclaimLine: conf.side === "LONG" ? a.high : a.low, levels: a.members.map((x) => ({ label: x.label, price: x.price })), confluences: a.agreeing,
    strong: a.agreeing >= 3, sources: a.sources,
    kills: card?.invalidation ? [{ price: card.invalidation.price, when: card.invalidation.when, id: "SUBMICRO_INVALIDATION" }] : [],
    text: conf.state === "ARMED" || conf.state === "THROUGH" ? null : `${conf.text}${conf.state === "SIREN" ? " (price at the level)" : ""}` };
}

export default buildConfluence;
