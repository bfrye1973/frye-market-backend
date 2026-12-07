// Engine 28 What-If Log — 1m bar cache between runs (SHADOW — not traded).
// Server disk only (next to the log), never the repo: licensed market data.
// Each run asks this server's OHLC route only for the newest bars (the bounded 15-minute
// `fastSignalProbe` read, which also names the active contract). A full 1m read happens only when the
// cache has no bars for the contract or a gap the probe cannot bridge, at most once per 30 min per
// contract. Old contracts (a trade entered before the roll and still open) are read by explicit
// contract at most once per 15 min while needed. Bars keep their contract; nothing mixes contracts.
export const BAR_CACHE_SCHEMA = "engine28WhatIfBars.v1";
export const FULL_FETCH_MIN_GAP_MS = 30 * 60 * 1000;
export const OLD_CONTRACT_REFRESH_MS = 15 * 60 * 1000;
const FULL_LIMIT = 4000;

export function emptyBarCache() {
  return { schema: BAR_CACHE_SCHEMA, contracts: {}, lastFullFetchMs: {}, gapPending: {}, activeContract: null };
}

export function normalizeBarCache(raw) {
  if (!raw || raw.schema !== BAR_CACHE_SCHEMA || typeof raw.contracts !== "object") return emptyBarCache();
  return { ...emptyBarCache(), ...raw, contracts: { ...raw.contracts }, lastFullFetchMs: { ...(raw.lastFullFetchMs || {}) }, gapPending: { ...(raw.gapPending || {}) } };
}

export function lastBarTime(cache, contract) {
  const list = cache.contracts[contract] || [];
  return list.length ? list[list.length - 1].time : null;
}

/** Merge completed bars of one contract into the cache; drop bars older than keepFromSec. */
export function addBars(cache, contract, bars, { nowSec, keepFromSec = 0 }) {
  if (!contract) return 0;
  const map = new Map((cache.contracts[contract] || []).map((b) => [b.time, b]));
  let added = 0;
  for (const b of bars || []) {
    let t = Number(b?.time);
    if (!Number.isFinite(t)) continue;
    if (t > 1e12) t = Math.floor(t / 1000);
    if (t + 60 > nowSec) continue; // forming bar
    const bar = { time: t, open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close), contract };
    if (![bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)) continue;
    if (!map.has(t)) added += 1;
    map.set(t, bar);
  }
  cache.contracts[contract] = [...map.values()].filter((b) => b.time >= keepFromSec).sort((a, b) => a.time - b.time);
  return added;
}

/** All cached bars, contract-tagged, ascending. */
export function cachedBars(cache) {
  return Object.values(cache.contracts).flat().sort((a, b) => a.time - b.time);
}

const ohlc = (base, q) => `${base}/api/v1/futures/ohlc?${q}`;

/**
 * Bring the cache up to date. getJson(url) -> parsed body. Returns a small report of what was read.
 * @param {string[]} extraContracts entry contracts of trades still being simulated
 */
export async function refreshBarCache({ cache, getJson, base, nowMs = Date.now(), extraContracts = [], keepFromSec = 0 }) {
  const nowSec = Math.floor(nowMs / 1000);
  const reads = [];
  const probe = await getJson(ohlc(base, "symbol=ES&timeframe=1m&fastSignalProbe=1&debug=1"));
  reads.push("probe");
  const active = probe?.resolvedSymbol ? String(probe.resolvedSymbol) : null;
  const probeBars = Array.isArray(probe?.bars) ? probe.bars : [];
  if (active) {
    cache.activeContract = active;
    const last = lastBarTime(cache, active);
    const firstProbe = probeBars.length ? Math.min(...probeBars.map((b) => Number(b.time))) : null;
    cache.gapPending = cache.gapPending || {};
    // A gap stays pending until a full read fills it (the probe bars added meanwhile do not hide it).
    if (last == null || (firstProbe != null && last < firstProbe - 60)) cache.gapPending[active] = true;
    if (cache.gapPending[active] && nowMs - (cache.lastFullFetchMs[active] || 0) >= FULL_FETCH_MIN_GAP_MS) {
      const full = await getJson(ohlc(base, `symbol=ES&timeframe=1m&limit=${FULL_LIMIT}&debug=1`));
      reads.push("full");
      if (String(full?.resolvedSymbol || "") === active) { addBars(cache, active, full.bars, { nowSec, keepFromSec }); delete cache.gapPending[active]; }
      cache.lastFullFetchMs[active] = nowMs;
    }
    addBars(cache, active, probeBars, { nowSec, keepFromSec });
  }
  for (const c of [...new Set(extraContracts)].filter((x) => x && x !== active)) {
    if (!/^[A-Z]{1,4}[FGHJKMNQUVXZ]\d{1,2}$/.test(c)) continue;
    if (nowMs - (cache.lastFullFetchMs[c] || 0) < OLD_CONTRACT_REFRESH_MS) continue;
    cache.lastFullFetchMs[c] = nowMs;
    try {
      const body = await getJson(ohlc(base, `symbol=${encodeURIComponent(c)}&timeframe=1m&limit=${FULL_LIMIT}&debug=1`));
      reads.push(`contract:${c}`);
      if (String(body?.resolvedSymbol || "") === c) addBars(cache, c, body.bars, { nowSec, keepFromSec });
    } catch (e) {
      reads.push(`contract:${c}:failed`); // expired contract etc.: its trades show UNAVAILABLE_CONTRACT_ROLL
    }
  }
  for (const c of Object.keys(cache.contracts)) cache.contracts[c] = cache.contracts[c].filter((b) => b.time >= keepFromSec);
  return { active, reads };
}
