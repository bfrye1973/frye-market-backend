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

// Net position per contract from the saved fills (+ long / − short), in time order.
const timeOf = (f) => { const d = Date.parse(f?.fillDate); if (Number.isFinite(d)) return d; const n = Number(f?.timeOrderEvent); return Number.isFinite(n) ? (n >= 1e17 ? n / 1e6 : n) : 0; };
const symOf = (f) => String(f?.exchSym || "");
const signed = (f) => (String(f?.side).toUpperCase() === "BUY" ? 1 : -1) * Math.abs(Number(f?.fillQuantity ?? f?.quantity) || 0);
export function netPositions(fills) {
  const net = {};
  for (const f of [...fills].sort((a, b) => timeOf(a) - timeOf(b))) net[symOf(f)] = (net[symOf(f)] || 0) + signed(f);
  return net;
}

// Phone alert for each NEW LIVE fill (owner Dec 16: "so I don't have to keep asking was I closed out").
// A fill that REDUCES the position is an exit: STOP -> STOPPED OUT, LIMIT -> TARGET HIT, else CLOSED
// (a Protect stop has no parent order, so the position decides, not the parent; review Dec 16).
export function fillAlertText(f, orderTypes = {}, netBefore = null) {
  const t = orderTypes[String(f.orderId)] || {};
  const before = netBefore === null ? null : Number(netBefore) || 0;
  const s = signed(f);
  const closing = before !== null ? before !== 0 && Math.sign(before) !== Math.sign(s) : Boolean(t.parentOrderId);
  const role = closing
    ? (t.type === "STOP" || t.type === "STOP_LIMIT" ? "STOPPED OUT" : t.type === "LIMIT" ? "TARGET HIT" : "CLOSED")
    : t.type === "MARKET" ? "FILLED (market)" : "FILLED";
  const c = String(f.exchSym || "").replace(/^XCME:/, "").replace(".", "");
  return { title: `Ironbeam LIVE: ${role}`, message: `${f.side} ${Math.abs(Number(f.fillQuantity ?? f.quantity)) || "?"} ${c} @ ${fmt(f.fillPrice ?? f.price)}` };
}

// Save fills not seen before (any reader: the recorder in the PAPER cycle, or the owner's page
// every 10 s — review Dec 16: fills the page reads must be saved too, or a missed fill corrupts
// the journal). Order types are merged in. LIVE: one phone alert per new fill, labelled by the
// position just before it. Never throws.
// awaitAlerts: the short-lived PAPER job must WAIT for the sends (it may exit right after, which
// would drop an alert for a fill already marked seen — review Dec 16). The web server need not.
export function saveNewFills({ env = process.env, account = "LIVE", fills = [], orders = null, nowMs = Date.now(), send = sendPushover, markChecked = false, awaitAlerts = false } = {}) {
  try {
    const store = readRecordedFills(env, account);
    if (Array.isArray(orders)) for (const x of flattenOrders(orders)) {
      if (!x?.orderId) continue;
      store.orderTypes[String(x.orderId)] = { type: typeName(x.orderType), parentOrderId: x.parentOrderId != null ? String(x.parentOrderId) : null };
    }
    const netAtStart = netPositions(Object.values(store.fills));
    const fresh = [];
    for (const f of Array.isArray(fills) ? fills : []) {
      const k = fillKey(f);
      if (store.fills[k]) continue;
      store.fills[k] = { ...f, recordedAt: new Date(nowMs).toISOString() };
      fresh.push(f);
    }
    if (!fresh.length && !markChecked) return { ok: true, added: 0, fills: store.fills };
    if (markChecked) store.checkedAt = new Date(nowMs).toISOString();
    const p = file(env, account);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.${nowMs}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store));
    fs.renameSync(tmp, p);
    // One dated backup copy per day (owner Dec 16: "don't lose these results"); keep the last 14.
    const day = new Date(nowMs - 7 * 3600 * 1000).toISOString().slice(0, 10);
    const bak = p.replace(/\.json$/, `.backup-${day}.json`);
    if (!fs.existsSync(bak)) {
      try { fs.copyFileSync(p, bak); } catch { /* best effort */ }
      try {
        const base = path.basename(p).replace(/\.json$/, ".backup-");
        const old = fs.readdirSync(path.dirname(p)).filter((n) => n.startsWith(base) && n.endsWith(".json")).sort();
        for (const n of old.slice(0, Math.max(0, old.length - 14))) fs.rmSync(path.join(path.dirname(p), n), { force: true });
      } catch { /* best effort */ }
    }
    if (account === "LIVE" && fresh.length && env.IRONBEAM_FILL_ALERTS !== "0") {
      // Exit or entry by the position just before each fill. Sent without waiting so a caller's
      // time cap never swallows an alert.
      const net = { ...netAtStart };
      const msgs = [];
      for (const f of [...fresh].sort((x, y) => timeOf(x) - timeOf(y))) {
        msgs.push(fillAlertText(f, store.orderTypes, net[symOf(f)] || 0));
        net[symOf(f)] = (net[symOf(f)] || 0) + signed(f);
      }
      const show = msgs.slice(0, 10);
      if (msgs.length > 10) show.push({ title: "Ironbeam LIVE: more fills", message: `${msgs.length - 10} more fills — check the Order Ticket page` });
      const sends = show.map((m) => Promise.resolve().then(() => send({ title: m.title, message: m.message })).catch(() => null));
      if (awaitAlerts) return Promise.all(sends).then(() => ({ ok: true, added: fresh.length, fills: store.fills }));
    }
    const res = { ok: true, added: fresh.length, fills: store.fills };
    return awaitAlerts ? Promise.resolve(res) : res;
  } catch {
    const res = { ok: false, error: "IRONBEAM_FILL_SAVE_EXCEPTION" };
    return awaitAlerts ? Promise.resolve(res) : res;
  }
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
      let orders = null;
      if (Array.isArray(r.fills) && r.fills.length && typeof client.getOrders === "function") {
        try { const o = await client.getOrders("ANY"); if (o?.ok) orders = o.orders; } catch { /* nice-to-have */ }
      }
      const saved = await saveNewFills({ env, account, fills: r.fills, orders, nowMs, send, markChecked: true, awaitAlerts: true });
      if (!saved.ok) { out.push({ account, error: saved.error }); continue; }
      const store = { fills: saved.fills };
      const added = saved.added;
      out.push({ account, seen: (r.fills || []).length, added, total: Object.keys(store.fills).length });
    } catch {
      out.push({ account, error: "IRONBEAM_FILL_RECORDER_EXCEPTION" });
    }
  }
  return out;
}
