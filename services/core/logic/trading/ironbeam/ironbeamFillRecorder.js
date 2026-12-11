// Ironbeam fill recorder (owner Dec 11, 2026). Ironbeam's API only shows the CURRENT trading
// session's fills (they vanish after the 15:00 AZ break). Every lifecycle cycle this saves
// each fill it sees, once, to disk, for every Ironbeam account that has a login (LIVE, DEMO).
// The journal is built from this file. Read-only at Ironbeam; never places or changes orders;
// never throws.

import fs from "node:fs";
import path from "node:path";
import { createIronbeamClient, ironbeamConfig } from "./ironbeamOrderClient.js";

function file(env, account) {
  return path.join(path.resolve(env.ENGINE8_PAPER_DATA_DIR || "/var/data/replay/engine8-paper"), "ironbeam", `${account.toLowerCase()}-fills.json`);
}

export function readRecordedFills(env = process.env, account = "LIVE") {
  try {
    const v = JSON.parse(fs.readFileSync(file(env, account), "utf8"));
    return v && typeof v.fills === "object" ? v : { fills: {} };
  } catch {
    return { fills: {} };
  }
}

// A stable key per fill: Ironbeam's own fill id when present, otherwise order + time + price + qty.
export function fillKey(f) {
  const id = f?.fillId ?? f?.id ?? f?.executionId ?? null;
  if (id !== null && id !== undefined && String(id) !== "") return `id:${id}`;
  return ["o", f?.orderId ?? "", f?.timeOrderEvent ?? f?.fillDate ?? "", f?.fillPrice ?? "", f?.fillQuantity ?? "", f?.side ?? ""].join(":");
}

// At most one read per account every 5 minutes (every read is a fresh Ironbeam login).
const MIN_INTERVAL_MS = 5 * 60 * 1000;

export async function recordIronbeamFills({ env = process.env, clientFor = (account) => createIronbeamClient({ env, account }), nowMs = Date.now() } = {}) {
  const out = [];
  for (const account of ["LIVE", "DEMO"]) {
    try {
      const cfg = ironbeamConfig(env, account);
      if (!cfg.hasCredentials || !cfg.accountId) continue;
      const prev = readRecordedFills(env, account);
      if (prev.checkedAt && nowMs - Date.parse(prev.checkedAt) < MIN_INTERVAL_MS) { out.push({ account, skipped: "RECENT" }); continue; }
      const r = await clientFor(account).getFills(); // read-only
      if (!r.ok) { out.push({ account, error: r.error }); continue; }
      const store = readRecordedFills(env, account);
      let added = 0;
      for (const f of Array.isArray(r.fills) ? r.fills : []) {
        const k = fillKey(f);
        if (store.fills[k]) continue;
        store.fills[k] = { ...f, recordedAt: new Date(nowMs).toISOString() };
        added++;
      }
      store.checkedAt = new Date(nowMs).toISOString();
      {
        const p = file(env, account);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        const tmp = `${p}.${process.pid}.${nowMs}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(store));
        fs.renameSync(tmp, p);
      }
      out.push({ account, seen: (r.fills || []).length, added, total: Object.keys(store.fills).length });
    } catch {
      out.push({ account, error: "IRONBEAM_FILL_RECORDER_EXCEPTION" });
    }
  }
  return out;
}
