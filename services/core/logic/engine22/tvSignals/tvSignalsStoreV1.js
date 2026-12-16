// Engine 22 — TradingView ABC Model signals (owner 12/16 14:18 AZ: "link this trading view ... so we can see abc mode trigger trade.
// this will be extremely helpful to reader so see when submicro is done"). The owner's TradingView alert ("Any alert() function call"
// of the ABC Model [TriggerTrades] indicator) POSTs its message to our webhook; we keep each message with the time we received it.
// Evidence only for the Wave Reader / dashboard: never a trade permission, never an order, never changes a card.
// The webhook secret lives only in the Render env var TV_WEBHOOK_TOKEN (never on GitHub). Missing env var = webhook off.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const TV_SIGNALS_SCHEMA = "engine22.tvSignals.v1";
export const DEFAULT_TV_SIGNALS_PATH = process.env.TV_SIGNALS_PATH || "/var/data/replay/engine22-tv-signals.jsonl";
export const MAX_MESSAGE_CHARS = 4000;
export const MAX_PER_MINUTE = 60;

// Constant-time token check. No configured token = closed.
export function tokenOk(given, expected = process.env.TV_WEBHOOK_TOKEN) {
  if (typeof expected !== "string" || expected.length < 16 || typeof given !== "string") return false;
  const a = crypto.createHash("sha256").update(given).digest(), b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// One stored signal: the raw message (trimmed to MAX_MESSAGE_CHARS), the parsed JSON when the message is JSON, and a few fields read
// from it when present (ticker, price, time). Nothing is invented.
export function normalizeSignal(body, receivedAtMs = Date.now()) {
  const raw = typeof body === "string" ? body : body && typeof body === "object" ? JSON.stringify(body) : "";
  const message = raw.slice(0, MAX_MESSAGE_CHARS);
  let parsed = null;
  if (body && typeof body === "object") parsed = body;
  else { try { const p = JSON.parse(raw); if (p && typeof p === "object") parsed = p; } catch { parsed = null; } }
  const pick = (...k) => { for (const x of k) if (parsed && parsed[x] !== undefined && parsed[x] !== null) return parsed[x]; return null; };
  const num = v => (v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  return {
    schema: TV_SIGNALS_SCHEMA, source: "TRADINGVIEW_WEBHOOK", indicator: "ABC Model [TriggerTrades]",
    receivedAtUtc: new Date(receivedAtMs).toISOString(), message, truncated: raw.length > MAX_MESSAGE_CHARS,
    parsed: parsed && JSON.stringify(parsed).length <= MAX_MESSAGE_CHARS ? parsed : null,
    ticker: typeof pick("ticker", "symbol") === "string" ? pick("ticker", "symbol") : null,
    price: num(pick("price", "close")), barTime: pick("time", "timenow") ?? null,
    evidenceOnly: true, noExecution: true, noPermissionCreated: true,
  };
}

export function appendSignal(sig, filePath = DEFAULT_TV_SIGNALS_PATH) {
  fs.mkdirSync(path.dirname(filePath), {recursive: true});
  fs.appendFileSync(filePath, JSON.stringify(sig) + "\n");
}

// Newest last. since = ISO time (exclusive); limit caps the count (most recent kept).
export function readSignals({filePath = DEFAULT_TV_SIGNALS_PATH, since = null, limit = 200} = {}) {
  let lines = [];
  try { lines = fs.readFileSync(filePath, "utf8").split("\n").filter(Boolean); } catch { return []; }
  const sinceMs = since ? Date.parse(since) : NaN;
  const out = [];
  for (const l of lines) { try { const s = JSON.parse(l); if (!Number.isFinite(sinceMs) || Date.parse(s.receivedAtUtc) > sinceMs) out.push(s); } catch { /* skip a bad line */ } }
  const n = Math.max(1, Math.min(1000, Number(limit) || 200));
  return out.slice(-n);
}

// Simple per-process limit so a stuck alert cannot flood the disk.
export function makeRateLimiter(max = MAX_PER_MINUTE) {
  let windowStart = 0, count = 0;
  return (nowMs = Date.now()) => {
    if (nowMs - windowStart >= 60000) { windowStart = nowMs; count = 0; }
    count += 1;
    return count <= max;
  };
}
