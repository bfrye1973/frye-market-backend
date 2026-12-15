// services/core/logic/engine25/cardsV2Switch.js
// ---------------------------------------------------------------------------
// Engine 25 — Index Sector Cards v2 switch (#826). OFF by default.
//
// INDEX_CARDS_SOURCE=v1 (default, or unset): /live/intraday and /live/hourly are
//   returned exactly as before (same object, no new keys).
// INDEX_CARDS_SOURCE=v2: only `sectorCards` is replaced by the v2 compat cards
//   (private repo, data/compat/outlook_{intraday,hourly}_cards_v2.json); every other
//   field (metrics / Market Meter headers, engineLights, intraday, hourly, meta) stays v1.
//   Any problem -> v1 cards, `indexCardsSource: "v1-fallback"` + a reason.
//
// Env:
//   INDEX_CARDS_SOURCE            v1 | v2                     (default v1)
//   INDEX_CARDS_V2_READ_TOKEN     read-only token for the private repo (required for v2)
//   INDEX_CARDS_V2_REPO           default bfrye1973/frye-market-data
//   INDEX_CARDS_V2_BRANCH         default engine25-cards-v2
//   INDEX_CARDS_V2_CACHE_MS       default 60000 (clamped 5000-600000)
//   INDEX_CARDS_V2_TIMEOUT_MS     default 2500  (clamped 500-5000)
//
// GET /live/index-cards-v2/:tf (#837) serves the v2 compat file for a dashboard
// preview whatever INDEX_CARDS_SOURCE says (read-only, display only).
//
// Never throws, never waits longer than the timeout (one shared fetch per file per
// cache period, failures cached too). Evidence only: no trade words.
// ---------------------------------------------------------------------------

export const V1_ORDER = [
  "Information Technology", "Materials", "Health Care", "Communication Services",
  "Real Estate", "Energy", "Consumer Staples", "Consumer Discretionary",
  "Financials", "Utilities", "Industrials",
];

export const COMPAT_PATHS = {
  intraday: "data/compat/outlook_intraday_cards_v2.json",
  hourly: "data/compat/outlook_hourly_cards_v2.json",
};

// Staleness during the NYSE regular session (#826 B2).
export const STALE_MS = { intraday: 20 * 60_000, hourly: 90 * 60_000 };

export const REASONS = Object.freeze({
  TOKEN_MISSING: "V2_TOKEN_MISSING",
  FETCH_FAILED: "V2_FETCH_FAILED",
  FETCH_TIMEOUT: "V2_FETCH_TIMEOUT",
  INVALID: "V2_INVALID_FILE",
  STATUS_NOT_OK: "V2_STATUS_NOT_OK",
  CARD_COUNT: "V2_CARD_COUNT",
  STALE: "V2_STALE",
  CALENDAR_UNVERIFIED: "V2_CALENDAR_UNVERIFIED",
  NAME_MAP: "V2_NAME_MAP",
  SECTOR_UNAVAILABLE: "V2_SECTOR_UNAVAILABLE",
  ERROR: "V2_ERROR",
});

// NYSE calendar — same source as scripts/engine25_10m_v2.py (nyse.com, checked 2026-12-12).
const NYSE_HOLIDAYS = new Set([
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
  "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18",
  "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
  "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19",
  "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
]);
const NYSE_EARLY_CLOSES = new Set(["2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"]);
const CALENDAR_YEARS = new Set([2026, 2027, 2028]);

const NY_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short",
});

function nyParts(ms) {
  const p = {};
  for (const { type, value } of NY_FMT.formatToParts(new Date(ms))) p[type] = value;
  return { day: `${p.year}-${p.month}-${p.day}`, year: Number(p.year), minute: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday };
}

/** "OPEN" during the NYSE regular session, "CLOSED" otherwise, "UNVERIFIED" outside 2026-2028. */
export function regularSessionState(nowMs) {
  const p = nyParts(nowMs);
  if (!CALENDAR_YEARS.has(p.year)) return "UNVERIFIED";
  if (p.weekday === "Sat" || p.weekday === "Sun" || NYSE_HOLIDAYS.has(p.day)) return "CLOSED";
  const close = NYSE_EARLY_CLOSES.has(p.day) ? 13 * 60 : 16 * 60;
  return p.minute >= 9 * 60 + 30 && p.minute < close ? "OPEN" : "CLOSED";
}

/**
 * NYSE day facts for an ET date "YYYY-MM-DD" (read-only helper for the Volume Turn add-on's
 * extended phases; the live switch does not use it). Same calendar as above.
 * { verified, open, closeMin, earlyClose }
 */
export function nyseDayInfo(day) {
  const d = new Date(`${day}T12:00:00Z`);
  const year = d.getUTCFullYear();
  const wd = d.getUTCDay();
  const verified = CALENDAR_YEARS.has(year);
  if (wd === 0 || wd === 6 || NYSE_HOLIDAYS.has(day)) return { verified, open: false, closeMin: null, earlyClose: false };
  const early = NYSE_EARLY_CLOSES.has(day);
  return { verified, open: true, closeMin: early ? 13 * 60 : 16 * 60, earlyClose: early };
}

/** Today's 9:30 ET open in ms (only meaningful while the session is OPEN). */
export function sessionOpenMs(nowMs) {
  const p = nyParts(nowMs);
  return Math.floor(nowMs / 60_000) * 60_000 - (p.minute - (9 * 60 + 30)) * 60_000;
}

// First candle of the session: 10m candle / first session hour.
const FIRST_CANDLE_MS = { intraday: 10 * 60_000, hourly: 60 * 60_000 };
const WAITING_STATE = { intraday: "WAITING_FIRST_CANDLE", hourly: "WAITING_FIRST_HOUR" };

// v1 file names -> canonical (live v1 hourly uses "tech" / "Healthcare").
const NAME_ALIASES = {
  tech: "Information Technology", technology: "Information Technology",
  "information technology": "Information Technology",
  healthcare: "Health Care", "health care": "Health Care",
};
export function canonicalSectorName(name) {
  const s = String(name ?? "").trim();
  const low = s.toLowerCase();
  if (NAME_ALIASES[low]) return NAME_ALIASES[low];
  return V1_ORDER.find((x) => x.toLowerCase() === low) || null;
}

/**
 * v2 cards renamed and ordered like the v1 file they replace. null when any v1 name
 * cannot be matched one-to-one.
 */
export function mapToV1Names(v1Cards, v2Cards) {
  if (!Array.isArray(v1Cards) || v1Cards.length !== V1_ORDER.length) return null;
  const byCanon = new Map(v2Cards.map((c) => [c.sector, c]));
  const used = new Set();
  const out = [];
  for (const v1c of v1Cards) {
    const name = v1c && v1c.sector;
    const canon = canonicalSectorName(name);
    if (!canon || used.has(canon) || !byCanon.has(canon)) return null;
    used.add(canon);
    out.push({ ...byCanon.get(canon), sector: name });
  }
  return out;
}

export const TIMEOUT_MS_RANGE = [500, 5_000];
export const CACHE_MS_RANGE = [5_000, 600_000];
const FUTURE_SLACK_MS = 2 * 60_000;

function isTradingDay(day) {
  const d = new Date(`${day}T12:00:00Z`);
  const wd = d.getUTCDay();
  return wd !== 0 && wd !== 6 && !NYSE_HOLIDAYS.has(day);
}

function prevTradingDay(day) {
  let t = Date.parse(`${day}T12:00:00Z`);
  for (let i = 0; i < 10; i += 1) {
    t -= 86_400_000;
    const d = new Date(t).toISOString().slice(0, 10);
    if (isTradingDay(d)) return d;
  }
  return null;
}

/** Session date of a reading = NY date of its candle end (minus 1 ms). */
function readingDay(endMs) {
  return nyParts(endMs - 1).day;
}

/** A reading served while CLOSED / WAITING must be from today or the previous NYSE session. */
export function isRecentSession(endMs, nowMs) {
  const today = nyParts(nowMs).day;
  const day = readingDay(endMs);
  return day === today || day === prevTradingDay(today);
}

function envOf(env) {
  const e = env || process.env;
  const source = String(e.INDEX_CARDS_SOURCE || "v1").trim().toLowerCase() === "v2" ? "v2" : "v1";
  const num = (v, d, lo, hi) => {
    const n = Number(v);
    if (v === undefined || v === null || v === "" || !Number.isFinite(n)) return d;
    return Math.min(hi, Math.max(lo, n));
  };
  return {
    source,
    token: String(e.INDEX_CARDS_V2_READ_TOKEN || "").trim(),
    repo: String(e.INDEX_CARDS_V2_REPO || "bfrye1973/frye-market-data").trim(),
    branch: String(e.INDEX_CARDS_V2_BRANCH || "engine25-cards-v2").trim(),
    cacheMs: num(e.INDEX_CARDS_V2_CACHE_MS, 60_000, CACHE_MS_RANGE[0], CACHE_MS_RANGE[1]),
    timeoutMs: num(e.INDEX_CARDS_V2_TIMEOUT_MS, 2_500, TIMEOUT_MS_RANGE[0], TIMEOUT_MS_RANGE[1]),
  };
}

/** Pure check of one compat file. Returns { ok, reason?, sessionState? }. */
export function validateCompat(kind, compat, nowMs) {
  if (!compat || typeof compat !== "object" || !Array.isArray(compat.sectorCards)) {
    return { ok: false, reason: REASONS.INVALID };
  }
  if (compat.status === "SECTOR_UNAVAILABLE") return { ok: false, reason: REASONS.SECTOR_UNAVAILABLE };
  if (compat.status !== "OK") return { ok: false, reason: REASONS.STATUS_NOT_OK };
  const names = compat.sectorCards.map((c) => c && c.sector);
  if (compat.sectorCards.length !== V1_ORDER.length || V1_ORDER.some((s, i) => names[i] !== s)) {
    return { ok: false, reason: REASONS.CARD_COUNT };
  }
  const endMs = Date.parse(String(compat.candleEndUtc || ""));
  if (!Number.isFinite(endMs) || endMs - nowMs > FUTURE_SLACK_MS) return { ok: false, reason: REASONS.INVALID };
  const session = regularSessionState(nowMs);
  if (session === "UNVERIFIED") return { ok: false, reason: REASONS.CALENDAR_UNVERIFIED };
  if (session === "OPEN") {
    const openMs = sessionOpenMs(nowMs);
    if (endMs <= openMs) {
      // Reading is from before today's open: no v2 candle of this session yet. Serve
      // it (v1 early cards are pre-market-polluted) only if it is from the previous
      // session; the stale clock starts when the session's first candle / hour completes.
      if (!isRecentSession(endMs, nowMs)) return { ok: false, reason: REASONS.STALE };
      const firstEnd = openMs + FIRST_CANDLE_MS[kind];
      if (nowMs - firstEnd > STALE_MS[kind]) return { ok: false, reason: REASONS.STALE };
      return { ok: true, sessionState: WAITING_STATE[kind] };
    }
    if (nowMs - endMs > STALE_MS[kind]) return { ok: false, reason: REASONS.STALE };
    return { ok: true, sessionState: session };
  }
  // CLOSED: last reading only if from today or the previous NYSE session.
  if (!isRecentSession(endMs, nowMs)) return { ok: false, reason: REASONS.STALE };
  return { ok: true, sessionState: session };
}

/**
 * Pure swap. v1Json is returned unchanged (same object) when source is v1.
 * fetched = { compat } | { error: reason }.
 */
export function applyCards(kind, v1Json, fetched, nowMs) {
  if (!v1Json || typeof v1Json !== "object" || Array.isArray(v1Json)) return v1Json;
  if (fetched?.error) {
    return { ...v1Json, indexCardsSource: "v1-fallback", indexCardsFallbackReason: fetched.error };
  }
  const check = validateCompat(kind, fetched?.compat, nowMs);
  if (!check.ok) {
    return { ...v1Json, indexCardsSource: "v1-fallback", indexCardsFallbackReason: check.reason };
  }
  const c = fetched.compat;
  let cards = c.sectorCards;
  if (kind === "hourly") {
    // True drop-in: same sector names and order as the v1 hourly file being replaced.
    cards = mapToV1Names(v1Json.sectorCards, c.sectorCards);
    if (!cards) {
      return { ...v1Json, indexCardsSource: "v1-fallback", indexCardsFallbackReason: REASONS.NAME_MAP };
    }
  }
  return {
    ...v1Json,
    sectorCards: cards,
    indexCardsSource: "v2",
    indexCardsV2: {
      asOfUtc: c.asOfUtc ?? null,
      candleStartUtc: c.candleStartUtc ?? null,
      candleEndUtc: c.candleEndUtc ?? null,
      status: c.status,
      sessionState: check.sessionState,
    },
  };
}

// #837: read-only preview route GET /live/index-cards-v2/:tf (display only).
export const PREVIEW_TF = Object.freeze({ "10m": "intraday", "1h": "hourly" });
export const PREVIEW_BAD_TF = "V2_BAD_TIMEFRAME";

/**
 * Pure body of the preview route: the v2 compat file's display fields after the same
 * checks the switch uses, or { ok:false, reason }. Independent of INDEX_CARDS_SOURCE.
 * fetched = { compat } | { error: reason }.
 */
export function previewBody(kind, fetched, nowMs) {
  const tf = kind === "hourly" ? "1h" : "10m";
  if (fetched?.error) return { ok: false, tf, reason: fetched.error };
  const check = validateCompat(kind, fetched?.compat, nowMs);
  if (!check.ok) return { ok: false, tf, reason: check.reason };
  const c = fetched.compat;
  return {
    ok: true,
    tf,
    asOfUtc: c.asOfUtc ?? null,
    candleStartUtc: c.candleStartUtc ?? null,
    candleEndUtc: c.candleEndUtc ?? null,
    status: c.status,
    sessionState: check.sessionState,
    sectorCards: c.sectorCards,
  };
}

/**
 * The switch. `fetchImpl` and `now` are injectable for tests.
 */
export function createCardsV2Switch({ env, fetchImpl, now } = {}) {
  const clock = now || (() => Date.now());
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));
  const cache = new Map(); // kind -> { at, value, inflight }
  let lastFallbackReason = null;

  async function fetchCompat(kind, cfg) {
    if (!cfg.token) return { error: REASONS.TOKEN_MISSING };
    const url = `https://api.github.com/repos/${cfg.repo}/contents/${COMPAT_PATHS[kind]}?ref=${encodeURIComponent(cfg.branch)}`;
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        try { ctrl?.abort(); } catch { /* ignore */ }
        resolve({ error: REASONS.FETCH_TIMEOUT });
      }, cfg.timeoutMs);
    });
    const work = (async () => {
      try {
        const r = await doFetch(url, {
          headers: {
            Accept: "application/vnd.github.raw+json",
            Authorization: `Bearer ${cfg.token}`,
            "User-Agent": "frye-engine25-cards-v2-switch",
            "Cache-Control": "no-cache",
          },
          cache: "no-store",
          signal: ctrl?.signal,
        });
        if (!r || !r.ok) return { error: REASONS.FETCH_FAILED, httpStatus: r?.status ?? null };
        const text = await r.text();
        try {
          return { compat: JSON.parse(text) };
        } catch {
          return { error: REASONS.INVALID };
        }
      } catch {
        return { error: REASONS.FETCH_FAILED };
      }
    })();
    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function getCompat(kind, cfg) {
    const t = clock();
    // Cache per file and per config, so a changed token/repo/branch is never served
    // a result fetched with the old one (key lives in memory only).
    const key = `${kind}|${cfg.repo}|${cfg.branch}|${cfg.token}`;
    const hit = cache.get(key);
    if (hit && hit.value && t - hit.at < cfg.cacheMs) return hit.value;
    if (hit && hit.inflight) return hit.inflight;
    const inflight = fetchCompat(kind, cfg)
      .catch(() => ({ error: REASONS.ERROR }))
      .then((value) => {
        cache.set(key, { at: clock(), value, inflight: null });
        return value;
      });
    if (cache.size > 16) cache.clear();
    cache.set(key, { ...(hit || {}), inflight });
    return inflight;
  }

  /** Main entry. Returns v1Json itself when the switch is off. Never throws. */
  async function apply(kind, v1Json) {
    let cfg;
    try {
      cfg = envOf(env);
      if (cfg.source !== "v2") return v1Json;
    } catch {
      return v1Json;
    }
    try {
      const fetched = await getCompat(kind, cfg);
      const out = applyCards(kind, v1Json, fetched, clock());
      if (out && out.indexCardsSource === "v1-fallback") lastFallbackReason = out.indexCardsFallbackReason;
      else if (out && out.indexCardsSource === "v2") lastFallbackReason = null;
      return out;
    } catch {
      lastFallbackReason = REASONS.ERROR;
      if (!v1Json || typeof v1Json !== "object" || Array.isArray(v1Json)) return v1Json;
      return { ...v1Json, indexCardsSource: "v1-fallback", indexCardsFallbackReason: REASONS.ERROR };
    }
  }

  /** GET /live/index-cards-status body. Probes v2 even while the source is v1. */
  async function status() {
    let cfg;
    try { cfg = envOf(env); } catch { cfg = { source: "v1", token: "" }; }
    const out = {
      source: cfg.source,
      v2Reachable: false,
      v2AsOfUtc: null,
      v2HourlyAsOfUtc: null,
      v2Check: null,
      lastFallbackReason,
      tokenConfigured: Boolean(cfg.token),
      checkedAtUtc: new Date(clock()).toISOString(),
    };
    try {
      const [ten, hour] = await Promise.all([getCompat("intraday", cfg), getCompat("hourly", cfg)]);
      out.v2Reachable = Boolean(ten && ten.compat);
      out.v2AsOfUtc = ten?.compat?.asOfUtc ?? null;
      out.v2HourlyAsOfUtc = hour?.compat?.asOfUtc ?? null;
      const chk = ten?.error ? { ok: false, reason: ten.error } : validateCompat("intraday", ten?.compat, clock());
      out.v2Check = chk.ok ? "OK" : chk.reason;
    } catch {
      out.v2Check = REASONS.ERROR;
    }
    return out;
  }

  /** GET /live/index-cards-v2/:tf body (#837). Fetches v2 whatever the source. Never throws. */
  async function preview(kind) {
    if (kind !== "intraday" && kind !== "hourly") return { ok: false, reason: PREVIEW_BAD_TF };
    try {
      const cfg = envOf(env);
      const fetched = await getCompat(kind, cfg);
      return previewBody(kind, fetched, clock());
    } catch {
      return { ok: false, tf: kind === "hourly" ? "1h" : "10m", reason: REASONS.ERROR };
    }
  }

  return { apply, status, preview, source: () => envOf(env).source, config: () => {
    const { token, ...rest } = envOf(env);
    return rest;
  } };
}

let shared = null;
/** One process-wide switch (env read on each call, so tests can change it). */
export function getCardsV2Switch() {
  if (!shared) shared = createCardsV2Switch();
  return shared;
}

// ---------------------------------------------------------------------------
// Read-only reader for other v2 files in the same private repo (Volume Turn add-on,
// shadow, 2026-12-14). Same token, repo, branch and headers as the switch; nothing
// here changes the switch or the live routes. Never throws; never returns the token.
// relPath must be under data/ (no "..", no leading slash).
//   kind "file" -> { json } | { error, httpStatus? }
//   kind "dir"  -> { entries: [{ name, type }] } | { error, httpStatus? }
// ---------------------------------------------------------------------------
export const V2_REPO_READ_TIMEOUT_RANGE = [500, 15_000];
const V2_REL_PATH = /^data\/[A-Za-z0-9_\-./]+$/;

export async function readV2RepoPath(relPath, { env, fetchImpl, timeoutMs = 8_000, kind = "file" } = {}) {
  let cfg;
  try {
    cfg = envOf(env);
  } catch {
    return { error: REASONS.ERROR };
  }
  const p = String(relPath || "");
  if (!V2_REL_PATH.test(p) || p.includes("..")) return { error: REASONS.INVALID };
  if (!cfg.token) return { error: REASONS.TOKEN_MISSING };
  const t = Math.min(V2_REPO_READ_TIMEOUT_RANGE[1], Math.max(V2_REPO_READ_TIMEOUT_RANGE[0], Number(timeoutMs) || 8_000));
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));
  const url = `https://api.github.com/repos/${cfg.repo}/contents/${p}?ref=${encodeURIComponent(cfg.branch)}`;
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      try { ctrl?.abort(); } catch { /* ignore */ }
      resolve({ error: REASONS.FETCH_TIMEOUT });
    }, t);
  });
  const work = (async () => {
    try {
      const r = await doFetch(url, {
        headers: {
          Accept: kind === "dir" ? "application/vnd.github+json" : "application/vnd.github.raw+json",
          Authorization: `Bearer ${cfg.token}`,
          "User-Agent": "frye-engine25-v2-reader",
          "Cache-Control": "no-cache",
        },
        cache: "no-store",
        signal: ctrl?.signal,
      });
      if (!r || !r.ok) return { error: REASONS.FETCH_FAILED, httpStatus: r?.status ?? null };
      const text = await r.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        return { error: REASONS.INVALID };
      }
      if (kind === "dir") {
        if (!Array.isArray(json)) return { error: REASONS.INVALID };
        return { entries: json.map((e) => ({ name: String(e?.name ?? ""), type: String(e?.type ?? "") })) };
      }
      return { json };
    } catch {
      return { error: REASONS.FETCH_FAILED };
    }
  })();
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
