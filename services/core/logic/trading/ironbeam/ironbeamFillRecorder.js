// Ironbeam fill recorder (owner Dec 11, 2026). Ironbeam's API only shows the CURRENT trading
// session's fills (they vanish after the 15:00 AZ break). Every lifecycle cycle this saves
// each fill it sees, once, to disk, for every Ironbeam account that has a login (LIVE, DEMO).
// The journal is built from this file. Read-only at Ironbeam; never places or changes orders;
// never throws.

import fs from "node:fs";
import path from "node:path";
import { createIronbeamClient, ironbeamConfig, flattenOrders } from "./ironbeamOrderClient.js";
import { sendPushover } from "../../alerts/pushover.js";

function file(env, account) {
  return path.join(path.resolve(env.ENGINE8_PAPER_DATA_DIR || "/var/data/replay/engine8-paper"), "ironbeam", `${account.toLowerCase()}-fills.json`);
}

export function readRecordedFills(env = process.env, account = "LIVE") {
  try {
    const v = JSON.parse(fs.readFileSync(file(env, account), "utf8"));
    if (!v || typeof v.fills !== "object") return { fills: {}, orderTypes: {} };
    if (!v.orderTypes || typeof v.orderTypes !== "object") v.orderTypes = {};
    return v;
  } catch {
    return { fills: {}, orderTypes: {} };
  }
}

// A stable key per fill: Ironbeam's own fill id when present, otherwise order + time + price + qty.
export function fillKey(f) {
  const id = f?.fillId ?? f?.id ?? f?.executionId ?? null;
  if (id !== null && id !== undefined && String(id) !== "") return `id:${id}`;
  return ["o", f?.orderId ?? "", f?.timeOrderEvent ?? f?.fillDate ?? "", f?.fillPrice ?? "", f?.fillQuantity ?? "", f?.side ?? ""].join(":");
}

// At most one read per account every 2 minutes (every read is a fresh Ironbeam login). Owner
// Dec 16: faster than 5 min so the stop-out / target alert reaches his phone quickly.
const MIN_INTERVAL_MS = 2 * 60 * 1000;

const typeName = (t) => {
  const s = String(t ?? "").toUpperCase();
  return s === "1" || s === "MARKET" ? "MARKET" : s === "2" || s === "LIMIT" ? "LIMIT" : s === "3" || s === "STOP" ? "STOP" : s === "4" || s === "STOP_LIMIT" ? "STOP_LIMIT" : null;
};
const fmt = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "?");

// Phone alert for each NEW LIVE fill (owner Dec 16: "so I don't have to keep asking was I closed out").
export function fillAlertText(f, orderTypes = {}) {
  const t = orderTypes[String(f.orderId)] || {};
  const role = t.parentOrderId ? (t.type === "STOP" || t.type === "STOP_LIMIT" ? "STOPPED OUT" : t.type === "LIMIT" ? "TARGET HIT" : "CLOSED") : t.type === "MARKET" ? "FILLED (market)" : "FILLED";
  const c = String(f.exchSym || "").replace(/^XCME:/, "").replace(".", "");
  return { title: `Ironbeam LIVE: ${role}`, message: `${f.side} ${Math.abs(Number(f.fillQuantity ?? f.quantity)) || "?"} ${c} @ ${fmt(f.fillPrice ?? f.price)}` };
}

export async function recordIronbeamFills({ env = process.env, clientFor = (account) => createIronbeamClient({ env, account }), nowMs = Date.now(), send = sendPushover } = {}) {
  const out = [];
  for (const account of ["LIVE", "DEMO"]) {
    try {
      const cfg = ironbeamConfig(env, account);
      if (!cfg.hasCredentials || !cfg.accountId) continue;
      const prev = readRecordedFills(env, account);
      if (prev.checkedAt && nowMs - Date.parse(prev.checkedAt) < MIN_INTERVAL_MS) { out.push({ account, skipped: "RECENT" }); continue; }
      const client = clientFor(account);
      const r = await client.getFills(); // read-only
      if (!r.ok) { out.push({ account, error: r.error }); continue; }
      const store = readRecordedFills(env, account);
      // Order types (STOP / LIMIT / MARKET + parent) so the journal can say stop vs target after
      // Ironbeam's order list resets at the 15:00 break. Read-only; skipped quietly if it fails.
      if (Array.isArray(r.fills) && r.fills.length) {
        try {
          const o = typeof client.getOrders === "function" ? await client.getOrders("ANY") : null;
          if (o?.ok) for (const x of flattenOrders(o.orders)) {
            if (!x?.orderId) continue;
            store.orderTypes[String(x.orderId)] = { type: typeName(x.orderType), parentOrderId: x.parentOrderId != null ? String(x.parentOrderId) : null };
          }
        } catch { /* order types are a nice-to-have */ }
      }
      let added = 0;
      const fresh = [];
      for (const f of Array.isArray(r.fills) ? r.fills : []) {
        const k = fillKey(f);
        if (store.fills[k]) continue;
        store.fills[k] = { ...f, recordedAt: new Date(nowMs).toISOString() };
        fresh.push(f);
        added++;
      }
      store.checkedAt = new Date(nowMs).toISOString();
      {
        const p = file(env, account);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        const tmp = `${p}.${process.pid}.${nowMs}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(store));
        fs.renameSync(tmp, p);
        // One dated backup copy per day (owner Dec 16: "don't lose these results").
        const day = new Date(nowMs - 7 * 3600 * 1000).toISOString().slice(0, 10);
        const bak = p.replace(/\.json$/, `.backup-${day}.json`);
        if (!fs.existsSync(bak)) { try { fs.copyFileSync(p, bak); } catch { /* best effort */ } }
      }
      if (account === "LIVE" && fresh.length && env.IRONBEAM_FILL_ALERTS !== "0") {
        for (const f of fresh.slice(0, 10)) {
          const a = fillAlertText(f, store.orderTypes);
          try { await Promise.resolve(send({ title: a.title, message: a.message })).catch(() => null); } catch { /* best effort */ }
        }
      }
      out.push({ account, seen: (r.fills || []).length, added, total: Object.keys(store.fills).length });
    } catch {
      out.push({ account, error: "IRONBEAM_FILL_RECORDER_EXCEPTION" });
    }
  }
  return out;
}
