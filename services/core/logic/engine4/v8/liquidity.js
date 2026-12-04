// Engine 4 v8 — Engine 18 liquidity context at the zone's midline and edges (owner, Dec 3 2026:
// "look at the liquidity at the midline; BIG means a lot of bids, hard to break").
// CONTEXT ONLY (shadow): it is reported next to the volume read and in the reason; it never sets
// Engine 4's side and never changes CONFIRMED. Volume Lab scores it before any rule uses it.
// Source: the Engine 18 zone feed file the main backend already writes (latest.json, ~2 min stale = ignored).
// Pure except readZoneFeedFile; never throws.

import fs from "node:fs";
import path from "node:path";

export const ZONE_FEED_DIR_DEFAULT = "/var/data/replay/engine18/zone-feed";
export const LIQUIDITY_MAX_AGE_MS = 150000;
const STRONG = new Set(["BIG", "HUGE"]);
// Agreed with Engines 3 and 18 (Dec 3): any other vote value = "Engine 18 not read" for that level (fail closed).
export const KNOWN_VOTES = new Set(["DEFENDED", "UNDEFENDED", "FAILING", "BROKEN", "ACCUMULATION"]);
const LV = { MIDLINE: "MIDLINE", TOP: "UPPER_EDGE", BOTTOM: "LOWER_EDGE" };
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const up = (x) => (x == null ? null : String(x).toUpperCase());

export function readZoneFeedFile(env = process.env) {
  try {
    const f = path.join(env.ENGINE18_ZONE_FEED_DIR || ZONE_FEED_DIR_DEFAULT, "latest.json");
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  } catch { return null; }
}

/**
 * feed: engine18.zoneFeedFile.v1 ({ asOfMs, zones: [{ zone:{low,high,midline}, sizeClass?, levels:{TOP,MIDLINE,BOTTOM} }] }).
 * moveSide: the side moving price now (Engine 22 wave side, else the volume read side).
 * Returns { available, reason, sizeClass, levels[], ahead, tough, summary }.
 * ahead = the level price is moving toward (SELLERS → the next level below, BUYERS → above).
 * tough = that level is BIG/HUGE and its defending side is the other side (sellers into BIG bids).
 */
export function readLiquidityContext({ feed = null, zone = null, price = null, moveSide = null, now = Date.now(), maxAgeMs = LIQUIDITY_MAX_AGE_MS } = {}) {
  const off = (reason) => ({ available: false, reason, sizeClass: null, levels: [], ahead: null, tough: false, summary: `Liquidity: ${reason.toLowerCase().replace(/_/g, " ")}` });
  try {
    if (!feed || !Number.isFinite(feed.asOfMs)) return off("ENGINE18_FEED_MISSING");
    if (feed.asOfMs > now) return off("ENGINE18_FEED_IN_FUTURE");
    if (now - feed.asOfMs > maxAgeMs) return off("ENGINE18_FEED_STALE");
    if (!zone) return off("NO_ZONE");
    const z = (Array.isArray(feed.zones) ? feed.zones : []).find((x) => Math.abs(num(x?.zone?.low) - zone.low) <= 0.5 && Math.abs(num(x?.zone?.high) - zone.high) <= 0.5);
    if (!z) return off("ZONE_NOT_IN_ENGINE18_FEED");
    const sizeClass = up(z.sizeClass ?? z.liquidity?.sizeClass ?? z.size?.class) ?? null;
    const levels = Object.entries(LV).map(([k, name]) => {
      const l = z.levels?.[k];
      if (!l || num(l.price) === null) return null;
      const raw = up(l.vote) ?? null;
      const known = raw !== null && KNOWN_VOTES.has(raw);
      return { level: name, price: num(l.price), sizeClass: up(l.sizeClass ?? l.liquidity?.sizeClass) ?? sizeClass,
        defendingSide: up(l.e4?.defendingSide ?? l.defendingSide) ?? null, vote: known ? raw : null,
        engine18Read: known, voteRaw: raw, ...(raw !== null && !known ? { note: "Engine 18 not read (unknown vote)" } : {}) };
    }).filter(Boolean);
    const p = num(price);
    const cand = p === null ? [] : moveSide === "SELLERS" ? levels.filter((l) => l.price < p).sort((a, b) => b.price - a.price)
      : moveSide === "BUYERS" ? levels.filter((l) => l.price > p).sort((a, b) => a.price - b.price) : [];
    const ahead = cand[0] ?? null;
    const other = moveSide === "SELLERS" ? "BUYERS" : moveSide === "BUYERS" ? "SELLERS" : null;
    // "Hard to break" only for a BIG/HUGE level that Engine 18 votes DEFENDED and the other side defends.
    const tough = Boolean(ahead && STRONG.has(ahead.sizeClass) && ahead.vote === "DEFENDED" && (ahead.defendingSide === null || ahead.defendingSide === other));
    const parts = [`zone ${sizeClass ?? "size unknown"}`];
    if (ahead) parts.push(`next ${ahead.level.toLowerCase().replace("_", " ")} ${ahead.price}${ahead.sizeClass ? ` ${ahead.sizeClass}` : ""}${ahead.vote ? ` ${ahead.vote}` : ahead.voteRaw ? " (Engine 18 not read)" : ""}`);
    if (tough) parts.push(`hard for ${moveSide.toLowerCase()} to break`);
    return { available: true, reason: "ENGINE18_ZONE_FEED", sizeClass, levels, ahead, tough, summary: `Liquidity: ${parts.join(", ")}` };
  } catch {
    return off("LIQUIDITY_CONTEXT_ERROR_IGNORED");
  }
}
