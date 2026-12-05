// Engine 8 trade signal alert (owner request, Dec 5, 2026: semi-automatic trading).
//
// When a Strategy 1 PAPER entry fills, the owner gets a high-priority phone alert with
// everything needed to take the same trade by hand in thinkorswim: direction, entry,
// stop, targets and the dollar risk for 1 and for 3 MES. The owner decides whether to
// trade and with how many contracts. Schwab's API cannot place futures orders, so this
// never places, routes or suggests sizing for a real order: it reports what PAPER did.
//
// Observational only: never throws, never delays or changes the PAPER fill.

import { sendPushover } from "../alerts/pushover.js";

const MES_DOLLARS_PER_POINT = 5; // display only: the owner trades MES by hand

function num(v) {
  if (v === null || v === undefined || v === "") return null; // Number(null) is 0: never show a fake price
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function px(v) {
  const n = num(v);
  return n === null ? "?" : n.toFixed(2);
}

function arizonaTime(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleString("en-US", {
    timeZone: "America/Phoenix", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }) + " AZ";
}

export function buildTradeSignalAlert({ ticket, result }) {
  const direction = String(ticket?.direction || result?.direction || "").toUpperCase();
  const entry = num(result?.avgPrice ?? result?.fillPrice);
  const planned = num(result?.plannedEntryPrice ?? ticket?.entry?.price);
  const stop = num(ticket?.stop?.price ?? ticket?.officialStopPrice);
  const stopPts = entry !== null && stop !== null ? Math.abs(entry - stop) : null;
  const targets = (Array.isArray(ticket?.targets) ? ticket.targets : Array.isArray(ticket?.officialTargets) ? ticket.officialTargets : [])
    .map((t) => num(t?.price)).filter((p) => p !== null).slice(0, 3);
  const risk = (n) => (stopPts === null ? "?" : "$" + Math.round(stopPts * MES_DOLLARS_PER_POINT * n));
  const lines = [
    `Entry (market): ${px(entry)}` + (planned !== null && entry !== null && planned !== entry ? `   plan ${px(planned)}` : ""),
    `Stop: ${px(stop)}` + (stopPts !== null ? `  (${stopPts.toFixed(2)} pts)` : ""),
    targets.length ? targets.map((p, i) => `T${i + 1}: ${px(p)}`).join("   ") : "Targets: see plan",
    `Risk to stop: 1 MES ${risk(1)}  |  3 MES ${risk(3)}`,
    `PAPER filled ${arizonaTime(result?.filledAt) || "now"}. Your call: 1 or 3 contracts, or pass.`,
  ];
  return {
    title: `${direction} ES signal: PAPER filled ${px(entry)}`,
    message: lines.join("\n"),
    priority: 1,
  };
}

// Fire-and-forget from the fill path. Never throws; failures are logged only.
export function sendTradeSignalAlert({ ticket, result, send = sendPushover } = {}) {
  try {
    const alert = buildTradeSignalAlert({ ticket, result });
    console.log(JSON.stringify({ event: "ENGINE8_TRADE_SIGNAL_ALERT", title: alert.title, idempotencyKey: result?.idempotencyKey ?? null }));
    return Promise.resolve(send(alert))
      .then((r) => {
        if (r?.ok !== true) console.error(JSON.stringify({ event: "ENGINE8_TRADE_SIGNAL_ALERT_FAILED", error: String(r?.error || "unknown").slice(0, 200) }));
        return r;
      })
      .catch(() => ({ ok: false, error: "ALERT_THREW" }));
  } catch {
    return Promise.resolve({ ok: false, error: "ALERT_BUILD_FAILED" });
  }
}
