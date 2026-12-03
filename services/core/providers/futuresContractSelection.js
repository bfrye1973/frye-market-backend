// services/core/providers/futuresContractSelection.js
// One contract-selection rule for every futures bar path in services/core:
//   - routes/futuresOhlc.js          (/api/v1/futures/ohlc, the chart / Engine 3 bars)
//   - providers/futuresOhlcProvider.js (Engine 1B shelves job -> published ES current_price,
//                                       ES bar archive, Engine 29 ES anchor)
// Before Dec 3 2026 the provider ignored the env override and picked its own contract, so the
// published price could sit on a different contract than the bars (Dec->Mar spread, ~+70 pts).
//
// Precedence (same as the route has always used):
//   1. explicit contract in the request (e.g. "MESZ26")   -> that contract
//   2. env override for a root request                    -> the override
//        ES: ES_CONTRACT_OVERRIDE, then FUTURES_ES_CONTRACT_OVERRIDE
//        other roots: FUTURES_<ROOT>_CONTRACT_OVERRIDE
//   3. no override -> nearest settlement, then volume (Polygon snapshot)
//
// Fail closed: an override that names an expired contract (settlement past) or that is not a
// contract code of the requested root throws a CONTRACT_OVERRIDE_* error. It is never served.
// Expiry is computed for quarterly equity-index futures only (third Friday of the contract month,
// counted from 13:30 UTC = 08:30/09:30 ET, a little before the final settlement at the open).
// Other roots: expiry unknown -> no check (unchanged behaviour).

export const CONTRACT_OVERRIDE_EXPIRED = "CONTRACT_OVERRIDE_EXPIRED";
export const CONTRACT_OVERRIDE_UNRECOGNISED = "CONTRACT_OVERRIDE_UNRECOGNISED";

const MONTHS = "FGHJKMNQUVXZ";
const EQUITY_INDEX_QUARTERLY = new Set(["ES", "MES", "NQ", "MNQ", "YM", "MYM", "RTY", "M2K"]);
const EXPIRY_UTC_HOUR = 13;
const EXPIRY_UTC_MINUTE = 30;

export function cleanProductCode(v) {
  const s = String(v || "ES").trim().toUpperCase();
  return s || "ES";
}

export function parseExplicitFuturesContract(v) {
  const clean = cleanProductCode(v).replace(/:.*$/, "").replace(/^\//, "");
  const match = clean.match(/^([A-Z0-9]+?)([FGHJKMNQUVXZ])(\d{1,2})$/);
  if (!match) return null;
  return { requestedContract: clean, productCode: match[1], monthCode: match[2], yearCode: match[3] };
}

export function getContractOverride(productCode, env = process.env) {
  const cleanCode = cleanProductCode(productCode);
  const raw = cleanCode === "ES"
    ? env?.ES_CONTRACT_OVERRIDE || env?.FUTURES_ES_CONTRACT_OVERRIDE || ""
    : env?.[`FUTURES_${cleanCode}_CONTRACT_OVERRIDE`] || "";
  return String(raw).trim().toUpperCase();
}

// Full year of a 1- or 2-digit contract year, nearest to `nowMs` (1 digit: within -5..+4 years).
function fullYear(yearCode, nowMs) {
  const nowYear = new Date(nowMs).getUTCFullYear();
  if (yearCode.length === 2) return 2000 + Number(yearCode);
  let y = nowYear - (nowYear % 10) + Number(yearCode);
  if (y < nowYear - 5) y += 10;
  if (y > nowYear + 4) y -= 10;
  return y;
}

// Last-trade instant (ms) of a quarterly equity-index contract, or null when not computable.
export function contractExpiryMs(contract, nowMs = Date.now()) {
  const p = parseExplicitFuturesContract(contract);
  if (!p || !EQUITY_INDEX_QUARTERLY.has(p.productCode) || !"HMUZ".includes(p.monthCode)) return null;
  const year = fullYear(p.yearCode, nowMs);
  const month = MONTHS.indexOf(p.monthCode);
  const firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const firstFriday = 1 + ((5 - firstDow + 7) % 7);
  return Date.UTC(year, month, firstFriday + 14, EXPIRY_UTC_HOUR, EXPIRY_UTC_MINUTE);
}

function overrideError(code, message, details) {
  const e = new Error(`${code}: ${message}`);
  e.code = code;
  e.details = details;
  return e;
}

// What to resolve before any network call. Throws CONTRACT_OVERRIDE_* (fail closed).
//   { kind: "EXPLICIT", productCode, requestedContract, explicit }
//   { kind: "OVERRIDE", productCode, resolvedSymbol, envName, expiresAtUtc }
//   { kind: "NEAREST",  productCode }
export function resolveContractPreference(requested, { env = process.env, nowMs = Date.now() } = {}) {
  const requestedCode = cleanProductCode(requested);
  const explicit = parseExplicitFuturesContract(requestedCode);
  // A root that itself ends in month+digits is never treated as explicit unless it parses so;
  // the route has always used this same parse.
  if (explicit) {
    return { kind: "EXPLICIT", productCode: explicit.productCode, requestedContract: explicit.requestedContract, explicit };
  }
  const productCode = requestedCode;
  const override = getContractOverride(productCode, env);
  if (!override) return { kind: "NEAREST", productCode };

  const envName = productCode === "ES"
    ? (env?.ES_CONTRACT_OVERRIDE ? "ES_CONTRACT_OVERRIDE" : "FUTURES_ES_CONTRACT_OVERRIDE")
    : `FUTURES_${productCode}_CONTRACT_OVERRIDE`;
  const parsed = parseExplicitFuturesContract(override);
  if (!parsed || parsed.productCode !== productCode || parsed.requestedContract !== override) {
    throw overrideError(CONTRACT_OVERRIDE_UNRECOGNISED,
      `${envName}=${override} is not a ${productCode} contract code; refusing to guess a contract`,
      { productCode, override, envName });
  }
  const expiryMs = contractExpiryMs(override, nowMs);
  if (expiryMs !== null && nowMs >= expiryMs) {
    throw overrideError(CONTRACT_OVERRIDE_EXPIRED,
      `${envName}=${override} expired at ${new Date(expiryMs).toISOString()}; set the override to the live contract (no stale data served)`,
      { productCode, override, envName, expiredAtUtc: new Date(expiryMs).toISOString() });
  }
  return { kind: "OVERRIDE", productCode, resolvedSymbol: override, envName,
    expiresAtUtc: expiryMs === null ? null : new Date(expiryMs).toISOString() };
}

// Rule 3: nearest settlement first, then volume, expired contracts dropped.
export function pickNearestContract(candidates) {
  const sorted = (Array.isArray(candidates) ? candidates : [])
    .filter((c) => c && !c.isExpired)
    .sort((a, b) => {
      const aSettle = Number(a.settlementMs || Number.MAX_SAFE_INTEGER);
      const bSettle = Number(b.settlementMs || Number.MAX_SAFE_INTEGER);
      if (aSettle !== bSettle) return aSettle - bSettle;
      return Number(b.volume || 0) - Number(a.volume || 0);
    });
  return { selected: sorted[0] || null, eligibleCount: sorted.length };
}

// Polygon ticker of an explicit request (2-digit year -> last digit: MESZ26 -> MESZ6).
export function polygonTickerOfExplicit(explicit) {
  if (!explicit) return null;
  return explicit.yearCode?.length === 2
    ? `${explicit.productCode}${explicit.monthCode}${explicit.yearCode.slice(-1)}`
    : explicit.requestedContract;
}

export default {
  CONTRACT_OVERRIDE_EXPIRED,
  CONTRACT_OVERRIDE_UNRECOGNISED,
  cleanProductCode,
  parseExplicitFuturesContract,
  getContractOverride,
  contractExpiryMs,
  resolveContractPreference,
  pickNearestContract,
  polygonTickerOfExplicit,
};
