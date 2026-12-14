// Engine 29 v2 — Engine 18 level-record reader, SHADOW ONLY (issue #833,
// Engine 18 step 1). Owner Dec 13 2026 10:58 AZ: Engine 18 liquidity lines
// count as trap levels, and Engine 18 flow is proof on traps and squeezes.
// Read-only, point in time, live/merged Engine 18 parts only.
//
// Source: the main backend's read-only route
//   GET /api/v1/engine18/level-record?from=<unix s>&to=<unix s>
// One record per Engine 18 minute: t (minute close, unix s), recordedAt
// (~12 s later, unix s), contract, health {status, phase, connected,
// reconnects, lastTradeAt}, near-price lines[], currentRead {tone, type}.
// Not used (not merged): levelsInside, takeover stages, book log, lastBar.
//
// How it reads:
//   - incremental by t: from = last stored t + 1 (1-3 records, ~2 KB a
//     build); the first build (or after a long break) reads at most
//     RECORD_WINDOW_S back. One bounded HTTP call per build (timeout).
//   - a record with recordedAt later than `now` is never used (no lookahead);
//     no clock-skew tolerance here (#848): such a record is held and read by
//     the next build, so nothing is lost and no minute is used early;
//     reading stops at the first such record so it is fetched again later.
//   - a small own state file keeps the last RECORD_WINDOW_S of compact
//     records (lines, currentRead, health; nothing else).
//   - a failed fetch keeps the stored records and says so; never throws.
//
// Gap rule (interim, until Engine 18 ships `dataGap`): a minute is a GAP when
// its record is missing, `connected` is false, or `lastTradeAt` is more than
// GAP_LAST_TRADE_MAX_S older than t (unreadable lastTradeAt = gap too). A gap
// is labelled, never read as zero volume.
//
// Evidence only: no buy / sell / entry words, no vote.

import { resolveV2StateFile, readV2StateFile, writeV2StateFile } from "./v2StateFile.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";

export const ENGINE29_V2_ENGINE18_SCHEMA = "engine29.vnext.engine18Read.v1";
export const ENGINE29_V2_ENGINE18_STATE_SCHEMA = "engine29.vnext.engine18Records.v1";

export const ENGINE18_FETCH_TIMEOUT_MS = 5000;
// Records kept (and the most read back on a first build): 90 minutes.
export const RECORD_WINDOW_S = 90 * 60;
export const GAP_LAST_TRADE_MAX_S = 60;

// Not shipped by Engine 18 yet (flowByPrice, walls, dataGap): clean hooks.
export const NOT_AVAILABLE = "NOT_AVAILABLE";

export const DEFAULT_ENGINE18_BASE =
  process.env.BACKEND_BASE || process.env.CORE_BASE_URL || "https://frye-market-backend-1.onrender.com";

export const ENGINE29_ENGINE18_STATE_FILE = resolveV2StateFile(
  "engine29-vnext-engine18-records.json",
  process.env.ENGINE29_ENGINE18_STATE_FILE || null,
);

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const arr = (x) => (Array.isArray(x) ? x : []);
const isoS = (s) => (fin(s) ? new Date(s * 1000).toISOString() : null);

// Keep only what Engine 29 reads. Returns null for a record without a usable t / recordedAt.
export function compactEngine18Record(r) {
  if (!r || !Number.isSafeInteger(r.t) || num(r.recordedAt) === null) return null;
  const h = r.health || {};
  return {
    t: r.t,
    recordedAt: num(r.recordedAt),
    contract: normalizeEsContract(r.contract),
    health: { status: h.status ?? null, phase: h.phase ?? null, connected: h.connected ?? null, lastTradeAt: h.lastTradeAt ?? null },
    currentRead: r.currentRead ? { tone: r.currentRead.tone ?? null, type: r.currentRead.type ?? null } : null,
    lines: arr(r.lines).filter((l) => fin(num(l?.price))).map((l) => ({
      id: l.id ?? null, side: l.side ?? null, homeSide: l.homeSide ?? null, price: num(l.price),
      state: l.state ?? null, vote: l.vote ?? null, sweepsCounted: num(l.sweepsCounted), pokes: num(l.pokes),
      firstSeenT: num(l.firstSeenT),
    })),
  };
}

// lastTradeAt as unix seconds: unix s, unix ms or an ISO time; null if unreadable.
export function lastTradeSeconds(x) {
  if (x === null || x === undefined || x === "") return null;
  if (typeof x === "number" || /^\d+(\.\d+)?$/.test(String(x))) {
    const n = Number(x);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n > 1e12 ? n / 1000 : n;
  }
  const ms = Date.parse(String(x));
  return Number.isFinite(ms) ? ms / 1000 : null;
}

// The interim gap rule for one minute (t = minute close, unix s).
export function minuteGap(record, t) {
  if (!record) return { gap: true, gapReason: "RECORD_MISSING" };
  if (record.health?.connected === false) return { gap: true, gapReason: "NOT_CONNECTED" };
  const last = lastTradeSeconds(record.health?.lastTradeAt);
  if (last === null) return { gap: true, gapReason: "LAST_TRADE_AT_UNKNOWN" };
  if (t - last > GAP_LAST_TRADE_MAX_S) return { gap: true, gapReason: "NO_TRADE_FOR_OVER_60S" };
  return { gap: false, gapReason: null };
}

export async function fetchEngine18LevelRecords({
  from, to, baseUrl = DEFAULT_ENGINE18_BASE, fetchImpl = globalThis.fetch, timeoutMs = ENGINE18_FETCH_TIMEOUT_MS,
} = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const url = `${String(baseUrl).replace(/\/+$/, "")}/api/v1/engine18/level-record?from=${from}&to=${to}`;
    const res = await fetchImpl(url, { signal: ctl.signal, headers: { accept: "application/json" } });
    if (!res?.ok) throw new Error(`HTTP ${res?.status ?? "?"}`);
    const body = await res.json();
    if (!Array.isArray(body?.records)) throw new Error("NO_RECORDS_ARRAY");
    return { ok: true, records: body.records, truncated: body.truncated === true, error: null };
  } catch (error) {
    const msg = ctl.signal.aborted ? `ENGINE18_FETCH_TIMEOUT_${timeoutMs}MS` : String(error?.message || error);
    return { ok: false, records: [], truncated: false, error: msg.slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

// One build: incremental fetch + merge into the kept window. Never throws.
// Returns { read, state }: `read` stays in-process (records are never
// published); `state` is what the state file keeps.
export async function readEngine18LevelRecord({
  now = Date.now(), priorState = null, fetchImpl = globalThis.fetch, baseUrl = DEFAULT_ENGINE18_BASE,
  timeoutMs = ENGINE18_FETCH_TIMEOUT_MS,
} = {}) {
  const nowS = Math.floor(Number(now) / 1000);
  const windowFrom = nowS - RECORD_WINDOW_S;
  const prior = priorState?.schema === ENGINE29_V2_ENGINE18_STATE_SCHEMA ? priorState : null;
  // Point in time even for the stored ones (replays / clock moves).
  let records = arr(prior?.records).filter((r) => r.t >= windowFrom && r.recordedAt <= nowS);
  const lastT = records.length ? records.at(-1).t : null;
  const from = lastT === null ? windowFrom : Math.max(windowFrom, lastT + 1);
  const fetch = { attempted: false, ok: null, from, to: nowS, received: 0, added: 0, heldForLater: 0, error: null, dataCalls: 0 };

  if (from <= nowS) {
    fetch.attempted = true;
    fetch.dataCalls = 1;
    const got = await fetchEngine18LevelRecords({ from, to: nowS, baseUrl, fetchImpl, timeoutMs });
    fetch.ok = got.ok;
    fetch.error = got.error;
    fetch.received = got.records.length;
    const fresh = got.records.map(compactEngine18Record).filter((r) => r && r.t >= from && r.t <= nowS).sort((a, b) => a.t - b.t);
    const seen = new Set(records.map((r) => r.t));
    for (const r of fresh) {
      // No lookahead: stop at the first record not yet recorded at `now`
      // (it and everything after it are read again next build).
      if (r.recordedAt > nowS) { fetch.heldForLater = fresh.length - fresh.indexOf(r); break; }
      if (seen.has(r.t)) continue;
      seen.add(r.t);
      records.push(r);
      fetch.added += 1;
    }
    records.sort((a, b) => a.t - b.t);
  }

  const last = records.at(-1) || null;
  const read = {
    schema: ENGINE29_V2_ENGINE18_SCHEMA,
    available: records.length > 0,
    reason: records.length ? null : fetch.ok === false ? "ENGINE18_FETCH_FAILED" : "ENGINE18_NO_RECORDS",
    asOf: isoS(nowS),
    windowFrom: isoS(windowFrom),
    records,
    lastRecordT: last ? isoS(last.t) : null,
    lastRecordedAt: last ? isoS(last.recordedAt) : null,
    contract: last?.contract ?? null,
    fetch,
  };
  const state = { schema: ENGINE29_V2_ENGINE18_STATE_SCHEMA, savedAt: isoS(nowS), records };
  return { read, state };
}

// Production lane: own state file in, read, own state file out. A write error
// never fails the build (the next build re-reads from the last stored t).
export async function loadEngine18ForEngine29({
  now = Date.now(),
  readState = () => readV2StateFile(ENGINE29_ENGINE18_STATE_FILE),
  writeState = (s) => writeV2StateFile(s, ENGINE29_ENGINE18_STATE_FILE),
  ...opts
} = {}) {
  const { read, state } = await readEngine18LevelRecord({ now, priorState: readState(), ...opts });
  try {
    writeState(state);
  } catch (error) {
    read.stateWriteError = String(error?.message || error).slice(0, 200);
  }
  return read;
}

export default loadEngine18ForEngine29;
