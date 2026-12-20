// Engine 8 PAPER market-entry price (owner decision, #425, Dec 3, 2026).
//
// "Once Engine 6 says go we go": Strategy 1 PAPER entries are MARKET orders. The fill
// price is the real market price at fill time = the close of the last CLOSED 1-minute
// bar of the live ES contract. Never the ticket / Engine 9 planned entry price.
// If that price is missing, stale (closed more than 2 minutes ago) or from the wrong
// contract, Engine 8 refuses visibly with a reason code: it never invents a fill and
// never falls back to the plan price.
//
// The system has no ES bid/ask feed today, so last trade (1m close) is the source.

const DEFAULT_MAX_AGE_MS = 2 * 60 * 1000;
const BAR_MS = 60 * 1000;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function epochMs(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v))) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n < 1e12 ? Math.round(n * 1000) : Math.round(n);
  }
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

export function expectedEsContract(env = process.env) {
  const v = String(env.ES_CONTRACT_OVERRIDE || env.FUTURES_ES_CONTRACT_OVERRIDE || "").trim().toUpperCase();
  return v || null;
}

// Pure: choose the fill price from 1m bars. Bar time = the bar's OPEN time.
// barMs: bar length (default 1 minute, as live). The backtest passes 5 minutes for days with no 1m bars.
export function selectMarketFill({
  bars, resolvedSymbol = null, nowMs = Date.now(),
  maxAgeMs = DEFAULT_MAX_AGE_MS, expectedContract = expectedEsContract(), barMs = BAR_MS,
} = {}) {
  const contract = resolvedSymbol ? String(resolvedSymbol).trim().toUpperCase() : null;
  if (!Array.isArray(bars) || bars.length === 0) {
    return { ok: false, reason: "MARKET_PRICE_UNAVAILABLE", detail: "NO_1M_BARS", contract };
  }
  if (expectedContract && contract !== expectedContract) {
    return { ok: false, reason: "MARKET_PRICE_WRONG_CONTRACT", detail: { expectedContract, contract }, contract };
  }
  if (!expectedContract && !(contract && /^ES[HMUZ]\d{1,2}$/.test(contract))) {
    return { ok: false, reason: "MARKET_PRICE_WRONG_CONTRACT", detail: { expectedContract: "ES front contract", contract }, contract };
  }
  let last = null;
  for (const bar of bars) {
    const openMs = epochMs(bar?.time ?? bar?.t ?? bar?.timestamp);
    const close = num(bar?.close ?? bar?.c);
    if (openMs === null || close === null || close <= 0) continue;
    if (openMs + barMs > nowMs) continue; // still forming: not a closed bar
    if (!last || openMs > last.openMs) last = { openMs, close };
  }
  if (!last) {
    return { ok: false, reason: "MARKET_PRICE_UNAVAILABLE", detail: "NO_CLOSED_VALID_1M_BAR", contract };
  }
  const closedAtMs = last.openMs + barMs;
  const ageMs = nowMs - closedAtMs;
  if (ageMs > maxAgeMs) {
    return {
      ok: false, reason: "MARKET_PRICE_STALE", contract,
      detail: { barOpenTime: new Date(last.openMs).toISOString(), ageSeconds: Math.round(ageMs / 1000) },
    };
  }
  return {
    ok: true,
    price: last.close,
    source: "ES_1M_LAST_CLOSED_BAR_CLOSE",
    contract,
    barOpenTime: new Date(last.openMs).toISOString(),
    barCloseTime: new Date(closedAtMs).toISOString(),
    observedAt: new Date(nowMs).toISOString(),
    ageSeconds: Math.round(ageMs / 1000),
  };
}

// Re-check an observation's freshness at the moment of filling (e.g. after waiting
// for the write lock). Returns the same observation or a STALE refusal.
export function recheckFreshness(fill, nowMs = Date.now(), maxAgeMs = DEFAULT_MAX_AGE_MS) {
  if (!fill || fill.ok !== true) return fill || { ok: false, reason: "MARKET_PRICE_UNAVAILABLE" };
  const closedAtMs = Date.parse(fill.barCloseTime);
  if (!Number.isFinite(closedAtMs) || nowMs - closedAtMs > maxAgeMs) {
    return {
      ok: false, reason: "MARKET_PRICE_STALE", contract: fill.contract,
      detail: { barOpenTime: fill.barOpenTime, ageSeconds: Number.isFinite(closedAtMs) ? Math.round((nowMs - closedAtMs) / 1000) : null },
    };
  }
  return { ...fill, ageSeconds: Math.round((nowMs - closedAtMs) / 1000) };
}

function coreBaseUrl(env = process.env) {
  const port = Number(env.PORT) || 10000;
  return String(env.CORE_BASE_URL || env.CORE_BASE || `http://127.0.0.1:${port}`).replace(/\/+$/, "");
}

// Reads recent 1m ES bars from the same OHLC route the protective lifecycle uses
// (bounded fast probe + debug shape so the live contract is known).
// Never throws: failures become MARKET_PRICE_UNAVAILABLE with a short detail.
export async function fetchMarketFill({ fetchImpl = globalThis.fetch, nowMs = null, timeoutMs = 6000 } = {}) {
  // Test-only synthetic price for legacy synthetic suites without an OHLC stub.
  // Double-gated (NODE_ENV=test AND an explicit test variable), same pattern as the
  // existing ENGINE8_PAPER_TEST_CRASH_AT hook; unreachable in production.
  const testPrice = num(process.env.ENGINE8_TEST_MARKET_FILL_PRICE);
  if (process.env.NODE_ENV === "test" && testPrice !== null && testPrice > 0) {
    const t = nowMs ?? Date.now();
    return {
      ok: true, price: testPrice, source: "TEST_SYNTHETIC_PRICE", contract: "TEST",
      barOpenTime: new Date(t - 60000).toISOString(), barCloseTime: new Date(t).toISOString(),
      observedAt: new Date(t).toISOString(), ageSeconds: 0,
    };
  }
  // debug=1 makes the route return { resolvedSymbol, bars } (the plain response is a bare
  // bar list with no contract); fastSignalProbe=1 bounds the upstream read to 15 minutes.
  const url = `${coreBaseUrl()}/api/v1/futures/ohlc?symbol=ES&timeframe=1m&limit=10&fastSignalProbe=1&debug=1`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "GET", headers: { accept: "application/json", "Cache-Control": "no-store" }, signal: controller.signal,
    });
    if (!response?.ok) return { ok: false, reason: "MARKET_PRICE_UNAVAILABLE", detail: `OHLC_HTTP_${response?.status ?? "ERR"}` };
    const parsed = JSON.parse(await response.text());
    const bars = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.bars) ? parsed.bars : [];
    return selectMarketFill({ bars, resolvedSymbol: Array.isArray(parsed) ? null : parsed?.resolvedSymbol ?? null, nowMs: nowMs ?? Date.now() });
  } catch (error) {
    return { ok: false, reason: "MARKET_PRICE_UNAVAILABLE", detail: String(error?.name === "AbortError" ? "OHLC_TIMEOUT" : "OHLC_REQUEST_FAILED") };
  } finally {
    clearTimeout(timer);
  }
}
