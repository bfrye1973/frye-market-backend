// Engine 8: mirror every Strategy 1 PAPER trade at Ironbeam (owner decision Dec 5, 2026, #629).
//
// Two accounts, each independent: DEMO (always mirrors when its switch is on) and LIVE (real
// money, only with IRONBEAM_LIVE_ORDERS_ENABLED=1 AND IRONBEAM_LIVE_CONFIRMED=YES).
//
// Per PAPER entry fill: two 1-contract MARKET brackets, same stop; A take-profit = P1,
// B take-profit = P2. Stop and target of each contract are held together at Ironbeam, so
// every contract stays protected even if this system is down.
// Each lifecycle cycle: move the working stops to the PAPER stop (halfway breakeven, then
// the 50% profit lock), only ever tighter, and confirm each move by reading it back.
// Reconciliation: position vs expected; a position without a working stop, a failed entry or
// a failed stop move -> priority-1 phone alert; new entries pause on that account.
// Kill switch IRONBEAM_KILL_SWITCH=1: cancel all working orders and flatten, no new entries.
//
// Never trades on its own signal; never retries an entry; never throws.

import fs from "node:fs";
import path from "node:path";
import { sendPushover } from "../../alerts/pushover.js";
import {
  createIronbeamClient, ironbeamConfig, mesExchSymFromContract, placeStrategy1Brackets, findBracketStopChild, toMesTick,
} from "./ironbeamOrderClient.js";

export const IRONBEAM_ACCOUNTS = Object.freeze(["DEMO", "LIVE"]);
const ENTRY_MAX_LAG_MS = 2 * 60 * 1000; // never chase: only mirror a PAPER fill < 2 min old
const WORKING = new Set(["NEW", "SUBMITTED", "PENDING_NEW", "QUEUED_NEW", "PARTIALLY_FILLED", "ACCEPTED_FOR_BIDDING", "PENDING_REPLACE"]);

function root(env) {
  return path.join(path.resolve(env.ENGINE8_PAPER_DATA_DIR || "/var/data/replay/engine8-paper"), "ironbeam");
}
function stateFile(env, account) {
  return path.join(root(env), `${account.toLowerCase()}-mirror.json`);
}
export function readMirrorState(env = process.env, account = "DEMO") {
  try {
    const v = JSON.parse(fs.readFileSync(stateFile(env, account), "utf8"));
    return v && typeof v === "object" && v.trades && typeof v.trades === "object" ? v : { trades: {} };
  } catch {
    return { trades: {} };
  }
}
function writeMirrorState(env, account, state) {
  const file = stateFile(env, account);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, file);
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
const isTighter = (direction, next, current) =>
  current === null ? true : direction === "SHORT" ? next < current : next > current;

async function alert(send, account, title, message) {
  try {
    console.log(JSON.stringify({ event: "ENGINE8_IRONBEAM_ALERT", account, title }));
    await Promise.resolve(send({ title: `Ironbeam ${account}: ${title}`, message, priority: 1 })).catch(() => null);
  } catch { /* observational */ }
}

function enabledAccounts(env) {
  return IRONBEAM_ACCOUNTS.filter((a) => ironbeamConfig(env, a).enabled);
}

// ---- entry: called right after a Strategy 1 PAPER entry fill --------------------------
export async function mirrorPaperEntry({
  paperKey, direction, contract, stop, p1, p2, paperFilledAt,
  env = process.env, send = sendPushover, clientFor = (account) => createIronbeamClient({ env, account }), nowMs = Date.now(),
} = {}) {
  const results = [];
  for (const account of enabledAccounts(env)) {
    try {
      if (env.IRONBEAM_KILL_SWITCH === "1") { results.push({ account, skipped: "KILL_SWITCH" }); continue; }
      const state = readMirrorState(env, account);
      if (state.trades[paperKey]) { results.push({ account, skipped: "ALREADY_MIRRORED" }); continue; }
      const open = Object.entries(state.trades).find(([, t]) => ["PLACING", "OPEN", "PARTIAL", "ATTENTION"].includes(t.status));
      if (open) {
        results.push({ account, skipped: "POSITION_ALREADY_OPEN" });
        await alert(send, account, "new trade NOT mirrored", `A ${direction} PAPER trade filled but ${account} still has an open mirrored trade. One trade at a time.`);
        continue;
      }
      const filledMs = Date.parse(paperFilledAt);
      if (!Number.isFinite(filledMs) || nowMs - filledMs > ENTRY_MAX_LAG_MS) {
        results.push({ account, skipped: "PAPER_FILL_TOO_OLD" });
        await alert(send, account, "trade NOT mirrored (late)", `PAPER ${direction} fill is older than 2 minutes; not chasing.`);
        continue;
      }
      const record = { status: "PLACING", direction, contract, stop: toMesTick(stop, direction), p1: toMesTick(p1, direction), p2: toMesTick(p2, direction), currentStop: toMesTick(stop, direction), startedAt: new Date(nowMs).toISOString() };
      state.trades[paperKey] = record;
      writeMirrorState(env, account, state); // before any order: a crash can never cause a second entry

      const placed = await placeStrategy1Brackets(clientFor(account), { direction, contract, stop, p1, p2 });
      if (placed.ok) {
        Object.assign(record, { status: "OPEN", exchSym: placed.exchSym, a: { orderId: placed.a.orderId }, b: { orderId: placed.b.orderId }, openedAt: new Date().toISOString() });
        await alert(send, account, `${direction} 2 MES entered`, `Stop ${record.stop} | P1 ${record.p1} | P2 ${record.p2}`);
      } else if (placed.partial) {
        Object.assign(record, { status: "PARTIAL", exchSym: mesExchSymFromContract(contract), a: { orderId: placed.a?.orderId ?? null }, error: placed.error });
        await alert(send, account, "only 1 of 2 contracts entered", `Bracket B failed (${placed.error}). Contract 1 is protected by its own stop and P1 target. Check Ironbeam.`);
      } else {
        Object.assign(record, { status: "ENTRY_FAILED", error: placed.error, stage: placed.stage ?? null });
        await alert(send, account, "entry FAILED", `${direction} not entered: ${placed.error}. No position was opened by this attempt.`);
      }
      writeMirrorState(env, account, state);
      results.push({ account, status: record.status, error: record.error ?? null });
    } catch {
      results.push({ account, error: "IRONBEAM_MIRROR_ENTRY_EXCEPTION" });
    }
  }
  return results;
}

// ---- each cycle: follow the PAPER stop (only tighter), reconcile, kill switch -----------
// paperStops: { [paperKey]: { stop, paperStatus: "OPEN" | "CLOSED" } }
export async function syncIronbeamMirrors({
  paperStops = {}, env = process.env, send = sendPushover, clientFor = (account) => createIronbeamClient({ env, account }),
} = {}) {
  const out = [];
  for (const account of enabledAccounts(env)) {
    try {
      const client = clientFor(account);
      const state = readMirrorState(env, account);

      if (env.IRONBEAM_KILL_SWITCH === "1") {
        out.push({ account, ...(await killSwitch({ client, account, state, send })) });
        writeMirrorState(env, account, state);
        continue;
      }

      const active = Object.entries(state.trades).filter(([, t]) => ["OPEN", "PARTIAL", "PLACING", "ATTENTION"].includes(t.status));
      if (active.length === 0) { out.push({ account, status: "NOTHING_OPEN" }); continue; }

      const ordersR = await client.getOrders("ANY");
      const posR = await client.getPositions();
      if (!ordersR.ok || !posR.ok) {
        await alert(send, account, "cannot read Ironbeam", `Orders/positions read failed (${ordersR.error || posR.error}). Stops could not be checked this cycle.`);
        out.push({ account, error: "READ_FAILED" });
        continue;
      }
      const qtyFor = (exchSym) => posR.positions
        .filter((p) => (exchSym ? String(p?.exchSym) === exchSym : /^XCME:MES\./.test(String(p?.exchSym || ""))))
        .reduce((s, p) => s + Math.abs(num(p.quantity) || 0), 0);

      for (const [key, t] of active) {
        const posQty = qtyFor(t.exchSym || null);
        if (t.status === "PLACING") {
          t.status = "ATTENTION";
          await alert(send, account, "entry state unknown", `An entry was interrupted mid-placement. Ironbeam shows ${posQty} MES open. Check it; nothing is retried automatically.`);
          continue;
        }
        const children = [t.a?.orderId, t.b?.orderId].filter(Boolean)
          .map((id) => findBracketStopChild(ordersR.orders, id))
          .filter((o) => o && WORKING.has(String(o.status || "").toUpperCase()));

        // Position open but no working stop: never leave real money unprotected.
        if (posQty > 0 && children.length === 0) {
          t.status = "ATTENTION";
          await alert(send, account, "POSITION WITHOUT STOP", `${posQty} MES open at Ironbeam with no working stop. Protect it now.`);
          continue;
        }
        if (posQty === 0 && children.length === 0) {
          t.status = "CLOSED";
          t.closedAt = new Date().toISOString();
          continue;
        }

        const want = toMesTick(paperStops[key]?.stop, t.direction);
        if (want !== null && isTighter(t.direction, want, num(t.currentStop))) {
          let allOk = true;
          for (const child of children) {
            const q = num(child.quantity) || 1;
            const moved = await client.moveStop({ orderId: child.orderId, quantity: q, stopPrice: want });
            if (!moved.ok) allOk = false;
          }
          if (allOk) {
            const from = t.currentStop;
            t.currentStop = want;
            t.stopMovedAt = new Date().toISOString();
            await alert(send, account, `stop moved to ${want}`, `${t.direction} stop ${from} -> ${want} (follows PAPER).`);
          } else {
            await alert(send, account, "STOP MOVE FAILED", `Could not confirm the stop at ${want}. The previous stop ${t.currentStop} is still working. Retrying next cycle.`);
          }
        }
        if (paperStops[key]?.paperStatus === "CLOSED" && posQty > 0 && !t.divergenceAlerted) {
          t.divergenceAlerted = true;
          await alert(send, account, "PAPER closed, Ironbeam still open", `${posQty} MES still open at Ironbeam with its own stop/target working.`);
        }
      }
      writeMirrorState(env, account, state);
      out.push({ account, status: "SYNCED" });
    } catch {
      out.push({ account, error: "IRONBEAM_SYNC_EXCEPTION" });
    }
  }
  return out;
}

async function killSwitch({ client, account, state, send }) {
  const ordersR = await client.getOrders("ANY");
  const posR = await client.getPositions();
  let cancelled = 0, flattened = 0, failed = 0;
  if (ordersR.ok) {
    const flat = ordersR.orders.flatMap((o) => [o, ...(Array.isArray(o.childOrders) ? o.childOrders : [])]);
    for (const o of flat) {
      if (!WORKING.has(String(o?.status || "").toUpperCase())) continue;
      const r = await client.cancelOrder(o.orderId);
      r.ok ? cancelled++ : failed++;
    }
  } else failed++;
  if (posR.ok) {
    for (const p of posR.positions) {
      const qty = Math.abs(num(p?.quantity) || 0);
      if (!qty || !/^XCME:MES\./.test(String(p?.exchSym || ""))) continue;
      const long = String(p.side || "").toUpperCase() === "LONG" || num(p.quantity) > 0;
      const r = await client.placeFlattenOrder({ exchSym: p.exchSym, side: long ? "SELL" : "BUY", quantity: Math.min(qty, 2) });
      r.ok ? flattened++ : failed++;
    }
  } else failed++;
  for (const t of Object.values(state.trades)) if (["OPEN", "PARTIAL", "PLACING", "ATTENTION"].includes(t.status)) t.status = "KILLED";
  if (cancelled + flattened + failed > 0) {
    await alert(send, account, "KILL SWITCH", `Cancelled ${cancelled} orders, flattened ${flattened} positions${failed ? `, ${failed} FAILED: check Ironbeam` : ""}.`);
  }
  return { status: "KILL_SWITCH", cancelled, flattened, failed };
}
