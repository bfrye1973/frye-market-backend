// Engine 3 v7 — SOURCE READER for Engine 18 (legacy level-record interface, moved unchanged from location.js).
// Only v7/context.js calls it; location.js re-exports it.
import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
// Same §8 function when Engine 26 midline zones are off; Engine 26's reading area when on (readBand.js).
import { inReadingArea as inZoneOrApproachBand } from "./readBand.js";

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

export function readEngine18Context({ engine18Record = null, g = null, now = null, approachSide = "UNKNOWN", config = ENGINE3_V7_CONFIG } = {}) {
  const off = (reason) => ({ available: false, reason, defendedAgainst: { LONG: false, SHORT: false }, defenseFailing: { LONG: false, SHORT: false } });
  try {
    if (!engine18Record) return off("NOT_IN_PROCESS_TODO");
    const tMs = num(engine18Record.t) !== null ? engine18Record.t * 1000 : null;
    if (num(now) === null || tMs === null || !g) return off("RECORD_OR_ZONE_INVALID");
    if (tMs > now) return off("FUTURE_RECORD_REJECTED");
    if (now - tMs > config.engine18.maxRecordAgeMs) return off("RECORD_STALE");
    const protects = (s) => (String(s).toUpperCase() === "BUY" ? "LONG" : String(s).toUpperCase() === "SELL" ? "SHORT" : null);
    const r = config.engine18.conflictRangePctOfWidth * g.width;
    const out = { available: true, reason: "LOCATION_CONTEXT_ONLY", defendedAgainst: { LONG: false, SHORT: false }, defenseFailing: { LONG: false, SHORT: false } };
    const lines = [...(Array.isArray(engine18Record.lines) ? engine18Record.lines : []), ...(Array.isArray(engine18Record.watched) ? engine18Record.watched : [])];
    for (const l of lines) {
      const p = num(l?.price), side = protects(l?.side);
      if (p === null || !side) continue;
      if (String(l.vote).toUpperCase() === "DEFENDED") {
        if (side === "SHORT" && p >= g.midline && p <= g.high + r) out.defendedAgainst.LONG = true;
        if (side === "LONG" && p <= g.midline && p >= g.low - r) out.defendedAgainst.SHORT = true;
      }
      if (Array.isArray(l.warnings) && l.warnings.includes("DEFENSE_FAILING") && inZoneOrApproachBand(p, g, approachSide)) out.defenseFailing[side] = true;
    }
    return out;
  } catch {
    return off("ENGINE18_CONTEXT_ERROR_IGNORED");
  }
}

// ---- R5: Engine 18 LIQUIDITY at this zone's midline and edges (read order step 3) -----------------------------
// Input `engine18Feed` = what the snapshot job read this cycle from the Engine 18 zone-feed file (latest.json, written
// by the collector from the Engine 18 live worker): { asOfMs, zoneRead (engine18.zoneRead.v1 draft), negZones (Zone
// Watcher cards: sizeClass, edge votes; the chart's "mid · BIG · UNDEFENDED") }. Fails closed: missing / stale /
// future / other zone = "Engine 18 not read". Confirmation only: never a call by itself.
const SIDE_OF = { BUYERS: "LONG", SELLERS: "SHORT" };
export function defenseState(vote, warnings = [], e3State = null) {
  const v = String(vote ?? "").toUpperCase(), w = (Array.isArray(warnings) ? warnings : []).map((x) => String(x).toUpperCase());
  if (/BROKEN/.test(v) || w.some((x) => /BROKEN/.test(x))) return "BROKEN";
  if (/FAILING/.test(v) || w.some((x) => /FAILING/.test(x))) return "FAILING";
  if (v.startsWith("UNDEFENDED")) return "UNDEFENDED";
  if (v.startsWith("DEFENDED")) return "DEFENDED";
  const e = String(e3State ?? "").toUpperCase();
  if (/BROKEN/.test(e)) return "BROKEN";
  if (/FAIL/.test(e)) return "FAILING";
  if (e === "DEFENDED") return "DEFENDED";
  return v || e ? (v || e) : "UNKNOWN";
}
// R6 strict vote (agreed Dec 3 21:47 AZ): only r6.engine18Votes are read (a DEFENDED vote with a DEFENSE_FAILING
// warning reads FAILING, as before); anything else (e.g. "DISTRIBUTION_RECLAIMED", missing) = NOT_READ for that level.
export function strictVote(vote, warnings = [], config = ENGINE3_V7_CONFIG) {
  const v = String(vote ?? "").trim().toUpperCase();
  if (!config.r6.engine18Votes.includes(v)) return "NOT_READ";
  const w = (Array.isArray(warnings) ? warnings : []).map((x) => String(x).toUpperCase());
  if (v === "DEFENDED" && w.some((x) => /BROKEN/.test(x))) return "BROKEN";
  if (v === "DEFENDED" && w.some((x) => /FAILING/.test(x))) return "FAILING";
  return v;
}
export function readEngine18Liquidity({ engine18Feed = null, g = null, now = null, config = ENGINE3_V7_CONFIG, r6 = false } = {}) {
  const notRead = (reason, ageMs = null) => ({ read: false, reasonIfNot: reason, ageMs, text: "Engine 18 not read" });
  try {
    if (!engine18Feed || typeof engine18Feed !== "object") return notRead("ENGINE18_ZONE_FEED_NOT_IN_PROCESS");
    const asOf = num(engine18Feed.asOfMs);
    if (asOf === null || num(now) === null) return notRead("ENGINE18_FEED_TIME_INVALID");
    const ageMs = now - asOf;
    if (ageMs < 0) return notRead("ENGINE18_FEED_IN_FUTURE", ageMs);
    if (ageMs > config.r5.engine18MaxAgeMs) return notRead("ENGINE18_FEED_STALE", ageMs);
    if (!g) return notRead("NO_ENGINE26_ZONE", ageMs);
    const same = (lo, hi) => num(lo) !== null && num(hi) !== null && Math.abs(lo - g.low) <= 0.5 && Math.abs(hi - g.high) <= 0.5;
    const nz = (Array.isArray(engine18Feed.negZones) ? engine18Feed.negZones : []).find((z) => same(z?.lo, z?.hi)) ?? null;
    const zr = engine18Feed.zoneRead?.zone && same(engine18Feed.zoneRead.zone.low, engine18Feed.zoneRead.zone.high) && engine18Feed.zoneRead.health?.ok !== false
      ? engine18Feed.zoneRead : null;
    if (!nz && !zr) return notRead("ZONE_NOT_IN_ENGINE18_FEED", ageMs);
    const lv = (key, edge, e3) => {
      const price = key === "MIDLINE" ? g.midline : key === "TOP" ? g.high : g.low;
      const state = r6 ? strictVote(edge?.vote, edge?.voteWarnings, config) : defenseState(edge?.vote, edge?.voteWarnings, e3?.state);
      return { level: key, price, sizeClass: key === "MIDLINE" ? nz?.sizeClass ?? null : null, state,
        vote: edge?.vote ?? null, warnings: Array.isArray(edge?.voteWarnings) ? edge.voteWarnings : [],
        defenseCount: num(e3?.defendedCount) ?? num(edge?.sweepsCounted), defender: e3?.defender ?? null,
        protects: SIDE_OF[String(e3?.defender ?? "").toUpperCase()] ?? null };
    };
    const levels = [lv("TOP", nz?.edges?.high, zr?.edges?.top), lv("MIDLINE", nz?.edges?.mid, zr?.midline), lv("BOTTOM", nz?.edges?.low, zr?.edges?.bottom)];
    const s = zr?.siren ?? null;
    return { read: true, reasonIfNot: null, ageMs, data: {
      zoneId: nz?.id ?? zr?.zone?.id ?? null, zoneSizeClass: nz?.sizeClass ?? null, levels,
      siren: s ? { kind: s.kind ?? null, stage: s.stage ?? null, side: s.side ?? null, level: s.level ?? null, price: num(s.levelPrice) ?? num(s.price), shadow: s.shadow === true } : null,
      sources: { zoneWatcher: Boolean(nz), zoneRead: Boolean(zr) } },
      text: `Engine 18: ${levels.map((l) => `${l.level.toLowerCase()} ${l.price}${l.sizeClass ? ` ${l.sizeClass}` : ""} ${l.state}`).join(", ")}${s ? `; siren ${s.kind ?? s.stage}` : ""}` };
  } catch {
    return notRead("ENGINE18_LIQUIDITY_READ_ERROR_IGNORED");
  }
}

// ---- R6: Engine 18 IN-ZONE minute read (engine18.inZone.v1, LIVE Dec 3 21:30 AZ, PRs #585 / #586) -------------
// Inputs, in order: (1) in-process `confluence.context.liquidity.engine18ZoneRead.inZone` (args.engine18ZoneRead);
// (2) the zone-feed API object the endpoint GET /api/v1/engine18/zone-feed serves, built in-process by the snapshot
// from the same file (args.engine18ZoneFeedApi; v7 itself makes no network call). The first one for THIS zone is read.
// Fails closed ("Engine 18 not read"): not present, other zone, stale / future / health not ok, other or unknown
// contract, unknown schema. Evidence only: a tag is WATCH / AT RISK text, never a trigger; v7 decides on completed
// 5m / 10m bars (owner §10). `barSoFar` is DISPLAY ONLY and is never read here (not even copied).
const IN_ZONE_SCHEMA = "engine18.inZone.v1";
const LV_KEYS = ["TOP", "MIDLINE", "BOTTOM"];
const normContract = (c) => {
  const s = String(c ?? "").trim().toUpperCase().replace(/^\//, "").split(":")[0];
  const m = /^M?ES([HMUZ])(\d|2\d)$/.exec(s);
  return m ? `ES${m[1]}${m[2].slice(-1)}` : null;
};
const lower = (x) => String(x ?? "").toLowerCase();
const r2 = (x) => (num(x) === null ? null : Math.round(Number(x) * 100) / 100);

function oneInZone(iz, { g, now, barContract, config }) {
  const c = config.r6;
  if (!iz || typeof iz !== "object") return { ok: false, reason: "ENGINE18_IN_ZONE_NOT_PRESENT" };
  if (iz.schema !== IN_ZONE_SCHEMA) return { ok: false, reason: "ENGINE18_IN_ZONE_SCHEMA_UNKNOWN" };
  const asOf = num(iz.asOfMs);
  if (asOf === null) return { ok: false, reason: "ENGINE18_IN_ZONE_TIME_INVALID" };
  const ageMs = now - asOf;
  if (ageMs < 0) return { ok: false, reason: "ENGINE18_IN_ZONE_IN_FUTURE", ageMs };
  if (ageMs > c.inZoneMaxAgeMs) return { ok: false, reason: "ENGINE18_IN_ZONE_STALE", ageMs };
  if (iz.health && iz.health.ok === false) return { ok: false, reason: `ENGINE18_IN_ZONE_HEALTH_${String(iz.health.reason ?? "NOT_OK").toUpperCase()}`, ageMs };
  if (!(num(iz.lo) !== null && num(iz.hi) !== null && Math.abs(iz.lo - g.low) <= c.sameZonePts && Math.abs(iz.hi - g.high) <= c.sameZonePts)) {
    return { ok: false, reason: "ENGINE18_IN_ZONE_OTHER_ZONE", ageMs };
  }
  if (c.requireContract) {
    const mine = normContract(barContract), theirs = normContract(iz.contract);
    if (!theirs) return { ok: false, reason: "ENGINE18_IN_ZONE_CONTRACT_UNKNOWN", ageMs };
    if (!mine) return { ok: false, reason: "BAR_FEED_CONTRACT_UNKNOWN", ageMs };
    if (mine !== theirs) return { ok: false, reason: "ENGINE18_IN_ZONE_OTHER_CONTRACT", ageMs, contract: theirs, barContract: mine };
  }
  return { ok: true, ageMs };
}

export function readEngine18InZone({ engine18ZoneRead = null, engine18ZoneFeedApi = null, g = null, now = null, barContract = null, config = ENGINE3_V7_CONFIG } = {}) {
  const notRead = (reason, ageMs = null, extra = {}) => ({ read: false, reasonIfNot: reason, ageMs, text: "Engine 18 not read", ...extra });
  try {
    if (num(now) === null) return notRead("NO_EVALUATION_TIME");
    if (!g) return notRead("NO_ENGINE26_ZONE");
    const tries = [["IN_PROCESS_ENGINE18_ZONE_READ", engine18ZoneRead?.inZone ?? null], ["ZONE_FEED_API", engine18ZoneFeedApi?.inZone ?? null]];
    let pick = null, first = null;
    for (const [via, iz] of tries) {
      const chk = oneInZone(iz, { g, now, barContract, config });
      if (chk.ok) { pick = { via, iz, ageMs: chk.ageMs }; break; }
      // The first real failure (not merely absent / another zone's visit) wins: a stale or other-contract feed is
      // the same file behind both inputs, so the fallback cannot rescue it.
      if (!first || (["ENGINE18_IN_ZONE_NOT_PRESENT", "ENGINE18_IN_ZONE_OTHER_ZONE"].includes(first.reason) && !["ENGINE18_IN_ZONE_NOT_PRESENT", "ENGINE18_IN_ZONE_OTHER_ZONE"].includes(chk.reason))) first = { ...chk, via };
    }
    if (!pick) return notRead(first?.reason ?? "ENGINE18_IN_ZONE_NOT_PRESENT", first?.ageMs ?? null, { failClosed: !["ENGINE18_IN_ZONE_NOT_PRESENT", "ENGINE18_IN_ZONE_OTHER_ZONE"].includes(first?.reason) });
    const { iz, via, ageMs } = pick;
    const c = config.r6;
    // Completed 1m minutes only (t = the minute's close time <= now).
    const minutes = (Array.isArray(iz.minutes) ? iz.minutes : []).filter((m) => num(m?.t) !== null && m.t <= now);
    const tagAt = num(iz.minuteCloseMs);
    const tagOk = tagAt !== null && tagAt <= now && ["DEFENSE_IN_PROGRESS", "DEFENSE_FAILING", "NEUTRAL"].includes(iz.tag);
    const tag = tagOk ? { tag: iz.tag, level: iz.tagLevel ?? null, reason: iz.tagReason ?? null, atMs: tagAt } : null;
    const holders = {};
    for (const k of LV_KEYS) {
      const h = iz.currentHolder?.[k];
      holders[k] = h && typeof h === "object" ? { side: ["BUYERS", "SELLERS"].includes(h.side) ? h.side : "NONE", leader: h.leader ?? null,
        heldBuyers: num(h.heldBuyers) ?? 0, heldSellers: num(h.heldSellers) ?? 0, ofTests: num(h.ofTests) ?? 0, confidence: num(h.confidence) ?? 0, text: h.text ?? null } : null;
    }
    // Strict votes: an unknown value is "not read" for that level (fail closed); the raw value is kept for display.
    const votes = Object.fromEntries(LV_KEYS.map((k) => [k, strictVote(iz.votes?.[k], [], config)]));
    const rawVotes = Object.fromEntries(LV_KEYS.map((k) => [k, iz.votes?.[k] ?? null]));
    // Sustained failing at the midline: the last N completed minutes all DEFENSE_FAILING at the MIDLINE.
    const lastN = minutes.slice(-c.sustainedFailingMinutes);
    const sustainedFailing = lastN.length === c.sustainedFailingMinutes && lastN.every((m) => m.tag === "DEFENSE_FAILING" && m.level === "MIDLINE");
    const buf = num(iz.bufferPts) ?? 0;
    // A level with a vote outside r6.engine18Votes is not read (dropped); profile levels (POC / VAH / VAL) carry no vote.
    const levels = (Array.isArray(iz.levels) ? iz.levels : []).filter((l) => num(l?.price) !== null && l.price >= g.low - buf && l.price <= g.high + buf)
      .filter((l) => l.state === null || l.state === undefined || strictVote(l.state, [], config) !== "NOT_READ")
      .map((l) => ({ price: Number(l.price), kind: String(l.kind ?? "LINE").toUpperCase(), label: l.label ?? `${String(l.kind ?? "level").replace(/_/g, " ")} ${l.price}`,
        heldCount: num(l.heldCount), state: l.state ? String(l.state).toUpperCase() : null, major: l.major === true }));
    const cn = iz.counters ?? {};
    const nMin = num(cn.minutes) ?? minutes.length;
    const sweepPts = Math.max(0, ...LV_KEYS.map((k) => num(cn.maxSweepDepth?.[k]) ?? 0));
    const evidenceText = nMin ? `defense held ${num(cn.DEFENSE_IN_PROGRESS) ?? 0} of ${nMin} minutes${num(cn.DEFENSE_FAILING) ? `, failing ${cn.DEFENSE_FAILING}` : ""}${sweepPts ? `, sweep ${r2(sweepPts)}` : ""}` : null;
    const alert = tag?.tag === "DEFENSE_IN_PROGRESS" ? "WATCH" : tag?.tag === "DEFENSE_FAILING" ? "AT_RISK" : null;
    const shadowEvents = (Array.isArray(iz.shadowEvents) ? iz.shadowEvents : [])
      .filter((e) => ["SHADOW_EARLY_FORMING", "SHADOW_EARLY_FAILING"].includes(e?.type) && num(e.barCloseMs) !== null && e.barCloseMs <= now && (num(iz.visitStartMs) === null || e.barCloseMs >= iz.visitStartMs))
      .slice(-c.shadowEventsMax).map((e) => ({ type: e.type, level: e.level ?? null, levelPrice: num(e.price), defender: e.defender ?? null, atMs: e.barCloseMs, price: num(e.closePrice), avgPace: num(e.avgPace) }));
    const mh = holders.MIDLINE;
    const data = {
      via, schema: IN_ZONE_SCHEMA, zoneId: iz.zoneId ?? null, visitId: iz.visitId ?? null, engine18VisitId: iz.engine18VisitId ?? null,
      lo: num(iz.lo), mid: num(iz.mid), hi: num(iz.hi), bufferPts: buf, approachSide: iz.approachSide ?? null, expectedDefender: iz.expectedDefender ?? null,
      contract: normContract(iz.contract), sizeClass: iz.sizeClass ?? null, votes, rawVotes, holders, tag, alert, evidenceText,
      counters: { minutes: nMin, defenseInProgress: num(cn.DEFENSE_IN_PROGRESS) ?? 0, defenseFailing: num(cn.DEFENSE_FAILING) ?? 0, neutral: num(cn.NEUTRAL) ?? 0,
        buyPct: num(cn.buyPct), maxSweepDepth: cn.maxSweepDepth ?? null },
      sweep: iz.sweep && typeof iz.sweep === "object" ? { level: iz.sweep.level ?? null, depthPts: num(iz.sweep.depthPts), defender: iz.sweep.defender ?? null, closedBack: iz.sweep.closedBack === true } : null,
      midlineBand: iz.midlineBand ? { lo: num(iz.midlineBand.lo), hi: num(iz.midlineBand.hi) } : null,
      // Agreed rule: Engine 18 marks the midline BROKEN only after a held 10m close beyond the band (5m alone = FAILING).
      midlineBroken: String(votes.MIDLINE ?? "").toUpperCase() === "BROKEN",
      sustainedFailingAtMidline: sustainedFailing,
      levels, shadowEvents,
      tests: (Array.isArray(iz.tests) ? iz.tests : []).filter((t) => num(t?.endMs) !== null && t.endMs <= now).slice(-20)
        .map((t) => ({ level: t.level, tf: t.tf, defender: t.defender, held: t.held === true, depthPts: num(t.depthPts), buyPct: num(t.buyPct), volPace: num(t.volPace), endMs: t.endMs })),
      asOfMs: num(iz.asOfMs),
    };
    const text = `Engine 18 in zone: midline ${votes.MIDLINE === "NOT_READ" ? `not read (vote ${rawVotes.MIDLINE ?? "missing"})` : lower(votes.MIDLINE)}${iz.sizeClass ? ` (${iz.sizeClass})` : ""}` +
      `${mh?.text ? `; ${mh.text}` : ""}${tag && tag.tag !== "NEUTRAL" ? `; ${tag.tag === "DEFENSE_IN_PROGRESS" ? "WATCH" : "AT RISK"}: ${lower(tag.tag).replace(/_/g, " ")} at ${lower(tag.level ?? "")}` : ""}` +
      `${evidenceText ? `; ${evidenceText}` : ""}${levels.length ? `; levels ${levels.map((l) => l.label).join(" / ")}` : ""}`;
    return { read: true, reasonIfNot: null, ageMs, data, text };
  } catch {
    return notRead("ENGINE18_IN_ZONE_READ_ERROR_IGNORED");
  }
}
