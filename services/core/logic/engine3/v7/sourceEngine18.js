// Engine 3 v7 — SOURCE READER for Engine 18 (legacy level-record interface, moved unchanged from location.js).
// Only v7/context.js calls it; location.js re-exports it.
import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { inZoneOrApproachBand } from "./zoneBuffer.js";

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
// Strict vote (agreed with the Engine 4 Lead Dec 3 21:47 AZ; read by the pre-open brief): only r5.engine18Votes are read (a DEFENDED vote with a DEFENSE_FAILING
// warning reads FAILING, as before); anything else (e.g. "DISTRIBUTION_RECLAIMED", missing) = NOT_READ for that level.
export function strictVote(vote, warnings = [], config = ENGINE3_V7_CONFIG) {
  const v = String(vote ?? "").trim().toUpperCase();
  if (!config.r5.engine18Votes.includes(v)) return "NOT_READ";
  const w = (Array.isArray(warnings) ? warnings : []).map((x) => String(x).toUpperCase());
  if (v === "DEFENDED" && w.some((x) => /BROKEN/.test(x))) return "BROKEN";
  if (v === "DEFENDED" && w.some((x) => /FAILING/.test(x))) return "FAILING";
  return v;
}
export function readEngine18Liquidity({ engine18Feed = null, g = null, now = null, config = ENGINE3_V7_CONFIG, strictVotes = false } = {}) {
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
      const state = strictVotes ? strictVote(edge?.vote, edge?.voteWarnings, config) : defenseState(edge?.vote, edge?.voteWarnings, e3?.state);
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
