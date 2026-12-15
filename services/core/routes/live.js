// services/core/routes/live.js
// ---------------------------------------------------------------------------
// LIVE JSON proxies + computed pills endpoint
//
// Routes:
//   /live/intraday          -> data-live-10min/data/outlook_intraday.json
//   /live/hourly            -> data-live-hourly/data/outlook_hourly.json
//   /live/30m               -> data-live-30m/data/outlook_30m.json
//   /live/4h                -> data-live-4h/data/outlook_4h.json
//   /live/eod               -> data-live-eod/data/outlook.json
//   /live/intraday-deltas   -> data-live-10min-sandbox/data/outlook_intraday.json (LEAN)
//   /live/pills             -> { stamp5, stamp10, sectors:{ <11>:{ d5m, d10m } } }
//   /live/index-cards-v2/:tf -> v2 index cards preview (10m | 1h), read-only (#837)
//   /live/engine25-volume-turn[/history?date=&session=|&source=INDEX_FUTURES] -> Volume Turn add-on (SHADOW), read-only
//   /live/engine29-for-engine4[/history?date=] -> Engine 29 -> Engine 4 feed (SHADOW, #873), read-only
//   /live/engine4-shadow[/history?date=]       -> Engine 4 shadow GO (SHADOW), read-only (bodies in routes/engine4Shadow.js)
//
// Stabilizer update:
//   - For main Market Meter routes, keep last valid GitHub JSON in memory.
//   - If GitHub is late/bad/missing, return the last-good JSON.
//   - No 1-hour stale warning yet.
//   - No trading logic changes.
// ---------------------------------------------------------------------------

import express from "express";
import { getCardsV2Switch, PREVIEW_TF, PREVIEW_BAD_TF } from "../logic/engine25/cardsV2Switch.js";
import { currentBody as volumeTurnCurrent, historyBody as volumeTurnHistory } from "../logic/engine25/volumeTurn/readVolumeTurnFiles.js";
import { engine29ForEngine4CurrentBody, engine29ForEngine4HistoryBody } from "../logic/engine29/forEngine4/engine29ForEngine4DayFile.js";
import { currentBody as engine4ShadowCurrent, historyBody as engine4ShadowHistory } from "./engine4Shadow.js";

const liveRouter = express.Router();

/* =============================== Config ================================== */

const GH_OWNER = process.env.LIVE_GH_OWNER || "bfrye1973";
const GH_REPO = process.env.LIVE_GH_REPO || "frye-market-backend";
const GH_API_TOKEN =
  process.env.LIVE_GITHUB_TOKEN || process.env.GITHUB_TOKEN || "";

const INTRA_BRANCH = process.env.LIVE_INTRADAY_BRANCH || "data-live-10min";
const HOURLY_BRANCH = process.env.LIVE_HOURLY_BRANCH || "data-live-hourly";
const M30_BRANCH = process.env.LIVE_30M_BRANCH || "data-live-30m";
const M30_INTERNALS_BRANCH =
  process.env.LIVE_30M_INTERNALS_BRANCH || "data-live-30m-internals";
const H4_BRANCH = process.env.LIVE_4H_BRANCH || "data-live-4h";
const EOD_BRANCH = process.env.LIVE_EOD_BRANCH || "data-live-eod";
const SANDBOX_BRANCH =
  process.env.LIVE_SANDBOX_BRANCH || "data-live-10min-sandbox";

const INTRA_PATH =
  process.env.LIVE_INTRADAY_PATH || "data/outlook_intraday.json";
const HOURLY_PATH =
  process.env.LIVE_HOURLY_PATH || "data/outlook_hourly.json";
const M30_PATH = process.env.LIVE_30M_PATH || "data/outlook_30m.json";
const M30_INTERNALS_PATH =
  process.env.LIVE_30M_INTERNALS_PATH || "data/outlook_30m_internals.json";
const H4_PATH = process.env.LIVE_4H_PATH || "data/outlook_4h.json";
const EOD_PATH = process.env.LIVE_EOD_PATH || "data/outlook.json";
const EOD_SHADOW_PATH =
  process.env.LIVE_EOD_SHADOW_PATH || "data/outlook_reconstructed_eod_shadow.json";
const SANDBOX_PATH =
  process.env.LIVE_SANDBOX_PATH || "data/outlook_intraday.json";

/* =============================== Helpers ================================= */

const norm = (s = "") => String(s || "").trim().toLowerCase();

const ALIASES = {
  healthcare: "health care",
  "health-care": "health care",
  "health care": "health care",
  "info tech": "information technology",
  technology: "information technology",
  tech: "information technology",
  communications: "communication services",
  "comm services": "communication services",
  telecom: "communication services",
  staples: "consumer staples",
  discretionary: "consumer discretionary",
  finance: "financials",
  industry: "industrials",
  reit: "real estate",
  reits: "real estate",
};

const ORDER = [
  "information technology",
  "materials",
  "health care",
  "communication services",
  "real estate",
  "energy",
  "consumer staples",
  "consumer discretionary",
  "financials",
  "utilities",
  "industrials",
];

const cacheBust = () => `t=${Date.now()}`;

const rawUrl = (owner, repo, branch, path) =>
  `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}?${cacheBust()}`;

const apiContentUrl = (owner, repo, branch, path) =>
  `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(
    branch
  )}&${cacheBust()}`;

export function extractLiveSourceTimestampMs(json) {
  const value =
    json?.updated_at_utc ||
    json?.generated_at_utc ||
    json?.sectorsUpdatedAt ||
    json?.meta?.ts_utc ||
    json?.meta?.last_full_run_utc ||
    json?.meta?.last_run_utc ||
    json?.updated_at ||
    null;

  const ms = Date.parse(String(value || ""));
  return Number.isFinite(ms) ? ms : null;
}

export function newerLiveJson(left, right) {
  if (!left) return right || null;
  if (!right) return left;

  const leftMs = extractLiveSourceTimestampMs(left);
  const rightMs = extractLiveSourceTimestampMs(right);

  if (leftMs == null && rightMs == null) return left;
  if (leftMs == null) return right;
  if (rightMs == null) return left;
  return leftMs >= rightMs ? left : right;
}

function setNoStore(res) {
  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, max-age=0"
  );
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
}

async function fetchText(url, headers = {}) {
  const r = await fetch(url, {
    cache: "no-store",
    headers,
  });
  const text = await r.text();

  return {
    ok: r.ok,
    status: r.status,
    text,
  };
}

async function fetchLiveSource({ owner, repo, branch, path }) {
  const apiUrl = apiContentUrl(owner, repo, branch, path);
  const apiHeaders = {
    Accept: "application/vnd.github.raw+json",
    "User-Agent": "frye-market-live-proxy/1.0",
    "Cache-Control": "no-cache",
  };

  if (GH_API_TOKEN) {
    apiHeaders.Authorization = `Bearer ${GH_API_TOKEN}`;
  }

  const apiResult = await fetchText(apiUrl, apiHeaders);

  if (apiResult.ok) {
    return {
      ...apiResult,
      source: "GITHUB_API",
      sourceUrl: apiUrl,
    };
  }

  const fallbackUrl = rawUrl(owner, repo, branch, path);
  const rawResult = await fetchText(fallbackUrl, {
    "Cache-Control": "no-cache",
    "User-Agent": "frye-market-live-proxy/1.0",
  });

  return {
    ...rawResult,
    source: "GITHUB_RAW",
    sourceUrl: fallbackUrl,
    apiStatus: apiResult.status,
  };
}

function parseJsonSafe(text) {
  try {
    return {
      ok: true,
      json: JSON.parse(text),
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      json: null,
      error: String(err?.message || err),
    };
  }
}

async function fetchJson(url) {
  const r = await fetchText(url);

  if (!r.ok) {
    throw new Error(`HTTP ${r.status} for ${url}: ${r.text?.slice(0, 120)}`);
  }

  return JSON.parse(r.text);
}

function addLiveMeta(json, meta = {}) {
  if (!json || typeof json !== "object" || Array.isArray(json)) return json;

  return {
    ...json,
    liveMeta: {
      ...(json.liveMeta && typeof json.liveMeta === "object"
        ? json.liveMeta
        : {}),
      ...meta,
    },
  };
}

/* ========================== Last-good cache =============================== */

const lastGoodByKey = new Map();

function getLastGood(key) {
  return lastGoodByKey.get(key) || null;
}

function setLastGood(key, json, extra = {}) {
  const record = {
    key,
    json,
    savedAt: new Date().toISOString(),
    sourceUrl: extra.sourceUrl || null,
    routeName: extra.routeName || key,
  };

  lastGoodByKey.set(key, record);
  return record;
}

async function serveLiveJsonWithLastGood({
  key,
  routeName,
  branch,
  path,
  req,
  res,
  transform = null,
}) {
  // #826: optional sector-card switch. With INDEX_CARDS_SOURCE unset/v1 it returns
  // the same object, so the body is unchanged.
  const finish = async (out) => {
    if (!transform) return out;
    try {
      return await transform(out);
    } catch {
      return out;
    }
  };
  try {
    const r = await fetchLiveSource({
      owner: GH_OWNER,
      repo: GH_REPO,
      branch,
      path,
    });

    if (!r.ok) {
      throw new Error(`HTTP ${r.status}: ${r.text?.slice(0, 160)}`);
    }

    const parsed = parseJsonSafe(r.text);

    if (!parsed.ok || !parsed.json || typeof parsed.json !== "object") {
      throw new Error(`INVALID_JSON: ${parsed.error || "parse failed"}`);
    }

    const existing = getLastGood(key);
    const newest = newerLiveJson(parsed.json, existing?.json || null);
    const fetchedIsNewest = newest === parsed.json;

    if (!fetchedIsNewest && existing?.json) {
      const out = addLiveMeta(existing.json, {
        source: "LAST_GOOD_NEWER_THAN_GITHUB",
        upstreamSource: r.source,
        routeName,
        usingLastGood: true,
        lastGoodAvailable: true,
        lastGoodSavedAt: existing.savedAt,
        fetchedAt: new Date().toISOString(),
        sourceUrl: r.sourceUrl,
        key,
      });

      const body = await finish(out);
      setNoStore(res);
      return res.status(200).send(JSON.stringify(body));
    }

    const saved = setLastGood(key, parsed.json, {
      sourceUrl: r.sourceUrl,
      routeName,
    });

    const out = addLiveMeta(parsed.json, {
      source: r.source,
      routeName,
      usingLastGood: false,
      lastGoodAvailable: true,
      lastGoodSavedAt: saved.savedAt,
      fetchedAt: new Date().toISOString(),
      sourceUrl: r.sourceUrl,
      key,
    });

    const body = await finish(out);
    setNoStore(res);
    return res.status(200).send(JSON.stringify(body));
  } catch (err) {
    const lastGood = getLastGood(key);

    if (lastGood?.json) {
      console.warn(
        `[live] ${routeName} GitHub fetch failed; serving last-good cache:`,
        String(err?.message || err)
      );

      const out = addLiveMeta(lastGood.json, {
        source: "LAST_GOOD_CACHE",
        routeName,
        usingLastGood: true,
        lastGoodAvailable: true,
        lastGoodSavedAt: lastGood.savedAt,
        failedAt: new Date().toISOString(),
        failureReason: String(err?.message || err),
        key,
      });

      const body = await finish(out);
      setNoStore(res);
      return res.status(200).send(JSON.stringify(body));
    }

    console.error(`[live] ${routeName} error and no last-good cache:`, err);

    setNoStore(res);
    return res.status(502).json({
      ok: false,
      error: "Bad Gateway",
      routeName,
      usingLastGood: false,
      lastGoodAvailable: false,
      detail: String(err?.message || err),
    });
  }
}

/* Build { sectorKey -> netNH } from intraday/hourly cards */
function netNHMapFromCards(cards = []) {
  const out = {};

  for (const c of Array.isArray(cards) ? cards : []) {
    const canon = ALIASES[norm(c?.sector || "")] || c?.sector || "";
    const key = norm(canon);
    const nh = Number(c?.nh ?? NaN);
    const nl = Number(c?.nl ?? NaN);

    if (key && Number.isFinite(nh) && Number.isFinite(nl)) {
      out[key] = nh - nl;
    }
  }

  return out;
}

/* =============================== Proxies ================================= */

// 10-minute canonical
liveRouter.get("/intraday", async (req, res) => {
  return serveLiveJsonWithLastGood({
    key: "intraday",
    routeName: "intraday",
    branch: INTRA_BRANCH,
    path: INTRA_PATH,
    req,
    res,
    transform: (json) => getCardsV2Switch().apply("intraday", json),
  });
});

// #826: which source the sector cards come from (v1 default, v2 when switched).
liveRouter.get("/index-cards-status", async (_req, res) => {
  let body;
  try {
    body = await getCardsV2Switch().status();
  } catch (err) {
    body = { source: "v1", v2Reachable: false, v2AsOfUtc: null, lastFallbackReason: "V2_ERROR" };
  }
  setNoStore(res);
  return res.status(200).send(JSON.stringify(body));
});

// #837: v2 index cards for the dashboard preview page, whatever INDEX_CARDS_SOURCE
// says. Read-only, display only; { ok:false, reason } on any problem (never throws).
liveRouter.get("/index-cards-v2/:tf", async (req, res) => {
  const tf = String(req.params.tf || "").toLowerCase();
  const kind = Object.prototype.hasOwnProperty.call(PREVIEW_TF, tf) ? PREVIEW_TF[tf] : null;
  let body;
  let code = 200;
  if (!kind) {
    body = { ok: false, reason: PREVIEW_BAD_TF };
    code = 404;
  } else {
    try {
      body = await getCardsV2Switch().preview(kind);
    } catch {
      body = { ok: false, tf, reason: "V2_ERROR" };
    }
  }
  setNoStore(res);
  return res.status(code).send(JSON.stringify(body));
});

// Volume Turn add-on (SHADOW, evidence only): the add-on's own files, read-only.
liveRouter.get("/engine25-volume-turn", (_req, res) => {
  let body;
  try {
    body = volumeTurnCurrent();
  } catch {
    body = { ok: false, reason: "VOLUME_TURN_READ_ERROR", shadowOnly: true, evidenceOnly: true };
  }
  setNoStore(res);
  return res.status(200).send(JSON.stringify(body));
});

liveRouter.get("/engine25-volume-turn/history", (req, res) => {
  let out;
  try {
    out = volumeTurnHistory({ date: req.query?.date, session: req.query?.session, source: req.query?.source });
  } catch {
    out = { code: 200, body: { ok: false, reason: "VOLUME_TURN_READ_ERROR" } };
  }
  setNoStore(res);
  return res.status(out.code).send(JSON.stringify(out.body));
});

// Engine 29 -> Engine 4 feed (SHADOW, evidence only, #873): Engine 29's own
// saved state and day files, read-only. Never writes, never builds.
liveRouter.get("/engine29-for-engine4", (req, res) => {
  let body;
  try {
    body = engine29ForEngine4CurrentBody(req.query || {});
  } catch {
    body = { ok: false, reason: "ENGINE29_FOR_ENGINE4_READ_ERROR", shadowOnly: true, evidenceOnly: true };
  }
  setNoStore(res);
  return res.status(200).send(JSON.stringify(body));
});

// Engine 4 shadow GO (SHADOW, evidence only): the shadow's own files, read-only.
liveRouter.get("/engine4-shadow", (_req, res) => {
  let body;
  try { body = engine4ShadowCurrent(); } catch { body = { ok: false, reason: "ENGINE4_SHADOW_READ_ERROR" }; }
  setNoStore(res);
  return res.status(200).send(JSON.stringify(body));
});

liveRouter.get("/engine29-for-engine4/history", (req, res) => {
  let out;
  try {
    out = engine29ForEngine4HistoryBody({ date: req.query?.date });
  } catch {
    out = { code: 200, body: { ok: false, reason: "ENGINE29_FOR_ENGINE4_READ_ERROR" } };
  }
  setNoStore(res);
  return res.status(out.code).send(JSON.stringify(out.body));
});

liveRouter.get("/engine4-shadow/history", (req, res) => {
  let out;
  try { out = engine4ShadowHistory({ date: req.query?.date }); } catch { out = { code: 200, body: { ok: false, reason: "ENGINE4_SHADOW_READ_ERROR" } }; }
  setNoStore(res);
  return res.status(out.code).send(JSON.stringify(out.body));
});

// 1-hour
liveRouter.get("/hourly", async (req, res) => {
  return serveLiveJsonWithLastGood({
    key: "hourly",
    routeName: "hourly",
    branch: HOURLY_BRANCH,
    path: HOURLY_PATH,
    req,
    res,
    transform: (json) => getCardsV2Switch().apply("hourly", json),
  });
});

// 30-minute bridge
liveRouter.get("/30m", async (req, res) => {
  return serveLiveJsonWithLastGood({
    key: "30m",
    routeName: "30m",
    branch: M30_BRANCH,
    path: M30_PATH,
    req,
    res,
  });
});

// Engine25 full-market 30-minute internals.
// Kept separate from /live/30m, which is the existing SPY/sector-ETF bridge.
liveRouter.get("/30m-internals", async (req, res) => {
  return serveLiveJsonWithLastGood({
    key: "30m-internals",
    routeName: "30m-internals",
    branch: M30_INTERNALS_BRANCH,
    path: M30_INTERNALS_PATH,
    req,
    res,
  });
});

// 4-hour
liveRouter.get("/4h", async (req, res) => {
  return serveLiveJsonWithLastGood({
    key: "4h",
    routeName: "4h",
    branch: H4_BRANCH,
    path: H4_PATH,
    req,
    res,
  });
});

// EOD
liveRouter.get("/eod", async (req, res) => {
  return serveLiveJsonWithLastGood({
    key: "eod",
    routeName: "eod",
    branch: EOD_BRANCH,
    path: EOD_PATH,
    req,
    res,
  });
});

// Reconstructed EOD v1 shadow — additive research feed only.
liveRouter.get("/eod-shadow", async (req, res) => {
  return serveLiveJsonWithLastGood({
    key: "eod-shadow",
    routeName: "eod-shadow",
    branch: EOD_BRANCH,
    path: EOD_SHADOW_PATH,
    req,
    res,
  });
});

// Reconstructed EOD v1 shadow history index — additive research feed only.
liveRouter.get("/eod-shadow-history", async (req, res) => {
  return serveLiveJsonWithLastGood({
    key: "eod-shadow-history",
    routeName: "eod-shadow-history",
    branch: EOD_BRANCH,
    path: "data/eod-shadow-history/index.json",
    req,
    res,
  });
});

// One immutable reconstructed EOD snapshot by completed session date.
liveRouter.get("/eod-shadow-history/:date", async (req, res) => {
  const date = String(req.params.date || "");
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) {
    setNoStore(res);
    return res.status(400).json({ ok: false, error: "INVALID_SESSION_DATE" });
  }
  return serveLiveJsonWithLastGood({
    key: `eod-shadow-history:${date}`,
    routeName: "eod-shadow-history-date",
    branch: EOD_BRANCH,
    path: `data/eod-shadow-history/${date}.json`,
    req,
    res,
  });
});

// 5-minute sandbox (LEAN) — trims big payloads
// NOTE: Kept separate from last-good cache for now. This endpoint is optional/debug-style.
liveRouter.get("/intraday-deltas", async (_req, res) => {
  const url = rawUrl(GH_OWNER, GH_REPO, SANDBOX_BRANCH, SANDBOX_PATH);

  try {
    const r = await fetchText(url);

    if (!r.ok) {
      res.status(r.status);
      setNoStore(res);
      return res.send(r.text);
    }

    const j = JSON.parse(r.text);
    const sectors = j?.deltas?.sectors || j?.outlook?.sectors || {};

    const lean = {
      version: "sandbox-10m-deltas-lean",
      deltasUpdatedAt:
        j?.deltasUpdatedAt || j?.sectorsUpdatedAt || j?.updated_at || null,
      barTs: j?.barTs || j?.ts || null,
      deltas: {
        sectors: Object.fromEntries(
          Object.keys(sectors).map((k) => {
            const v = sectors[k] || {};
            const netTilt =
              typeof v.netTilt === "number"
                ? v.netTilt
                : typeof v.dBreadthPct === "number" &&
                  typeof v.dMomentumPct === "number"
                ? (v.dBreadthPct + v.dMomentumPct) / 2
                : null;

            return [k, { netTilt }];
          })
        ),
      },
    };

    res.status(200);
    setNoStore(res);
    return res.send(JSON.stringify(lean));
  } catch (err) {
    console.error("[live] intraday-deltas trim error:", err);
    setNoStore(res);
    return res.status(502).json({ ok: false, error: "Bad Gateway" });
  }
});

/* ======================= /live/pills (computed) ========================== */

/** In-memory cache so we don't hammer GitHub every hit */
const pillsCache = { at: 0, json: null };

/** Remember previous intraday snapshot to compute Δ10m */
let lastCanon = { ts: null, map: null };

liveRouter.get("/pills", async (_req, res) => {
  try {
    const now = Date.now();

    if (pillsCache.json && now - pillsCache.at < 25_000) {
      setNoStore(res);
      return res.status(200).send(JSON.stringify(pillsCache.json));
    }

    // Fetch current canonical and sandbox (lean) in parallel.
    // Keep this as-is for now; /pills is separate from strategy truth.
    const url10 = rawUrl(GH_OWNER, GH_REPO, INTRA_BRANCH, INTRA_PATH);
    const url5 = rawUrl(GH_OWNER, GH_REPO, SANDBOX_BRANCH, SANDBOX_PATH);
    const [j10raw, j5raw] = await Promise.all([fetchJson(url10), fetchJson(url5)]);

    // Canonical map + ts
    const ts10 = j10raw?.sectorsUpdatedAt || j10raw?.updated_at || null;
    const map10 = netNHMapFromCards(
      Array.isArray(j10raw?.sectorCards) ? j10raw.sectorCards : []
    );

    // Δ10m
    let d10m = {};

    if (!lastCanon.ts || !lastCanon.map) {
      d10m = Object.fromEntries(Object.keys(map10).map((k) => [k, 0]));
    } else if (ts10 && ts10 !== lastCanon.ts) {
      const keys = new Set([...Object.keys(map10), ...Object.keys(lastCanon.map)]);

      for (const k of keys) {
        const a = map10[k];
        const b = lastCanon.map[k];
        d10m[k] =
          Number.isFinite(a) && Number.isFinite(b) ? +(a - b).toFixed(2) : 0;
      }
    } else {
      d10m = pillsCache.json?.sectors
        ? Object.fromEntries(
            Object.entries(pillsCache.json.sectors).map(([k, v]) => [
              k,
              v.d10m ?? 0,
            ])
          )
        : Object.fromEntries(Object.keys(map10).map((k) => [k, 0]));
    }

    // Update last canonical snapshot
    if (ts10 && ts10 !== lastCanon.ts) {
      lastCanon = { ts: ts10, map: map10 };
    }

    // Δ5m from sandbox (use netTilt if present)
    const sectors5 = j5raw?.deltas?.sectors || j5raw?.outlook?.sectors || {};
    const ts5 =
      j5raw?.deltasUpdatedAt || j5raw?.sectorsUpdatedAt || j5raw?.updated_at || null;

    // Assemble sectors union in canonical order
    const keysUnion = Array.from(
      new Set(
        ORDER.concat(Object.keys(map10 || {})).concat(
          Object.keys(sectors5 || {}).map((k) => norm(ALIASES[norm(k)] || k))
        )
      )
    );

    const sectors = {};

    for (const kRaw of keysUnion) {
      const k = norm(kRaw);

      // map sandbox key back through aliases if needed
      const d5src = Object.entries(sectors5).find(
        ([name]) => norm(ALIASES[norm(name)] || name) === k
      );

      const tilt = d5src ? d5src[1]?.netTilt : null;

      sectors[k] = {
        d5m:
          typeof tilt === "number" && Number.isFinite(tilt)
            ? +(+tilt).toFixed(2)
            : null,
        d10m:
          typeof d10m[k] === "number" && Number.isFinite(d10m[k]) ? d10m[k] : 0,
      };
    }

    const out = { stamp5: ts5, stamp10: ts10, sectors };
    pillsCache.json = out;
    pillsCache.at = now;

    setNoStore(res);
    return res.status(200).send(JSON.stringify(out));
  } catch (err) {
    console.error("[live] /pills error:", err);
    setNoStore(res);
    return res.status(502).json({ ok: false, error: "Bad Gateway" });
  }
});

/* ================================= Export ================================ */

export default liveRouter;
