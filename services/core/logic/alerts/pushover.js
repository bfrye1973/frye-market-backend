// src/services/core/logic/alerts/pushover.js
// Pushover helper (safe, never throws to caller)

import https from "https";
import querystring from "querystring";

function envInt(name, fallback) {
  const v = process.env[name];
  if (v == null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function pushoverConfig() {
  return {
    enabled: String(process.env.PUSHOVER_ENABLED || "0") === "1",
    token: process.env.PUSHOVER_APP_TOKEN || "",
    user: process.env.PUSHOVER_USER_KEY || "",
    priority: envInt("PUSHOVER_PRIORITY", 0),
    minIntervalSec: envInt("PUSHOVER_MIN_INTERVAL_SEC", 60),
    sound: process.env.PUSHOVER_SOUND || "",
  };
}

// Pushover Emergency (priority 2) limits: retry >= 30 s, expire <= 10800 s.
export const PUSHOVER_EMERGENCY_MIN_RETRY_SEC = 30;
export const PUSHOVER_EMERGENCY_MAX_EXPIRE_SEC = 10800;
const finiteNum = (x) => typeof x === "number" && Number.isFinite(x);

/**
 * sendPushover({ title, message, url, priority, retry, expire })
 * - priority (optional) overrides PUSHOVER_PRIORITY for this message (-2..1)
 * - priority 2 (Emergency) is opt-in: only when the caller passes priority 2 AND numeric retry and expire
 *   (retry clamped to >= 30 s, expire to 1..10800 s). Otherwise the old -2..1 rule applies unchanged.
 * - Returns { ok:true, status } (plus receipt when the API returns one) or { ok:false, error }
 * - NEVER throws
 */
export function sendPushover({ title, message, url, priority, retry, expire }, { request = https.request } = {}) {
  const cfg = pushoverConfig();

  if (!cfg.enabled) return Promise.resolve({ ok: true, skipped: "disabled" });
  if (!cfg.token || !cfg.user) {
    return Promise.resolve({ ok: false, error: "Missing PUSHOVER_APP_TOKEN or PUSHOVER_USER_KEY" });
  }

  const payload = {
    token: cfg.token,
    user: cfg.user,
    title: title || "GO Alert",
    message: message || "",
    priority: String(
      Number.isInteger(priority) && priority >= -2 && priority <= 1 ? priority : cfg.priority ?? 0
    ),
  };

  if (priority === 2 && finiteNum(retry) && finiteNum(expire)) {
    payload.priority = "2";
    payload.retry = String(Math.max(PUSHOVER_EMERGENCY_MIN_RETRY_SEC, Math.round(retry)));
    payload.expire = String(Math.min(PUSHOVER_EMERGENCY_MAX_EXPIRE_SEC, Math.max(1, Math.round(expire))));
  }

  if (cfg.sound) payload.sound = cfg.sound;
  if (url) payload.url = url;

  const body = querystring.stringify(payload);

  const options = {
    hostname: "api.pushover.net",
    path: "/1/messages.json",
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Content-Length": Buffer.byteLength(body),
    },
    timeout: 8000,
  };

  return new Promise((resolve) => {
    const req = request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        const ok = res.statusCode >= 200 && res.statusCode < 300;
        if (ok) {
          // Emergency messages: the API returns a receipt (used to check acknowledgement). Only added when present.
          let receipt = null;
          try { const j = JSON.parse(data); if (typeof j?.receipt === "string" && j.receipt) receipt = j.receipt; } catch {}
          return resolve(receipt ? { ok: true, status: res.statusCode, receipt } : { ok: true, status: res.statusCode });
        }
        return resolve({ ok: false, status: res.statusCode, error: data?.slice(0, 400) || "pushover error" });
      });
    });

    req.on("error", (err) => resolve({ ok: false, error: String(err?.message || err) }));
    req.on("timeout", () => {
      req.destroy(new Error("pushover timeout"));
    });

    req.write(body);
    req.end();
  });
}

/**
 * getPushoverReceipt(receipt): status of an Emergency (priority 2) message. Returns {ok, acknowledged, acknowledged_at, expired}
 * or {ok:false, error}. NEVER throws. Used by Engine 22 E6 (owner 12/15) to know when the owner tapped Acknowledge.
 */
export function getPushoverReceipt(receipt, { request = https.request } = {}) {
  const cfg = pushoverConfig();
  if (!cfg.enabled || !cfg.token || typeof receipt !== "string" || !/^[A-Za-z0-9]+$/.test(receipt)) return Promise.resolve({ ok: false, error: "unavailable" });
  return new Promise((resolve) => {
    const req = request({ hostname: "api.pushover.net", path: `/1/receipts/${receipt}.json?token=${encodeURIComponent(cfg.token)}`, method: "GET", timeout: 8000 }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try { const j = JSON.parse(data); return resolve(res.statusCode < 300 && j?.status === 1 ? { ok: true, acknowledged: j.acknowledged, acknowledged_at: j.acknowledged_at, expired: j.expired } : { ok: false, error: `status ${res.statusCode}` }); }
        catch { return resolve({ ok: false, error: "bad json" }); }
      });
    });
    req.on("error", (e) => resolve({ ok: false, error: String(e?.message || e) }));
    req.on("timeout", () => req.destroy(new Error("pushover timeout")));
    req.end();
  });
}
