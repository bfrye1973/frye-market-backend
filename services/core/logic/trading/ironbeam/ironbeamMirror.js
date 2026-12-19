// Engine 8: mirror every Strategy 1 PAPER trade at Ironbeam (owner decision Dec 5, 2026, #629).
//
// Two accounts, each independent: DEMO (always mirrors when its switch is on) and LIVE (real
// money, only with IRONBEAM_LIVE_ORDERS_ENABLED=1 AND IRONBEAM_LIVE_CONFIRMED=YES).
//
// Per automatic PAPER entry fill: one 1-contract MARKET bracket per target, same stop.
// DEMO copies PAPER: 3 MES (P1, P2, P3). LIVE is the owner's real trade: 2 MES (P1, P2). Stop and target of each contract are held together at Ironbeam, so
// every contract stays protected even if this system is down.
// Before every entry the Ironbeam account must be flat (no MES position, no working MES order).
// Each lifecycle cycle: move the working MES stops to the PAPER stop (halfway breakeven, then
// the 50% profit lock), only ever tighter, and confirm each move by reading it back.
// An unclear entry (timeout / 5xx) is never treated as "failed": it becomes ATTENTION and the
// next cycles manage whatever Ironbeam actually shows.
// Position without a working stop, unclear entry, failed stop move -> priority-1 phone alert.
// Kill switch IRONBEAM_KILL_SWITCH=1 (runIronbeamKillSwitch): cancel all working orders and
// flatten, on every account with credentials, even when its orders switch is off.
//
// The account should be used only by this system: every MES position and working MES stop in it
// is treated as this trade's.
//
// Never trades on its own signal; never retries an entry; never throws.

import fs from "node:fs";
import path from "node:path";
import { sendPushover } from "../../alerts/pushover.js";
import {
  createIronbeamClient, ironbeamConfig, mesExchSymFromContract, placeStrategy1Brackets, toMesTick, flattenOrders, ORDER_TYPE,
} from "./ironbeamOrderClient.js";

export const IRONBEAM_ACCOUNTS = Object.freeze(["DEMO", "LIVE"]);
const ENTRY_MAX_LAG_MS = 2 * 60 * 1000; // never chase: only mirror a PAPER fill < 2 min old
const PLACING_GRACE_MS = 3 * 60 * 1000; // an entry still in flight is left alone by the sync
const WORKING = new Set(["NEW", "SUBMITTED", "PENDING_NEW", "QUEUED_NEW", "PARTIALLY_FILLED", "ACCEPTED_FOR_BIDDING", "PENDING_REPLACE"]);
const ACTIVE = new Set(["PLACING", "OPEN", "PARTIAL", "ATTENTION"]);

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
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, file);
}
// Entry (server process) and sync (lifecycle process) both write this file. Save only the
// trades this caller changed, against a fresh read, and never overwrite a trade someone else
// changed in the meantime (its status or version differs from what this caller started from).
function saveTrades(env, account, changed, startedFrom) {
  const fresh = readMirrorState(env, account);
  for (const [key, rec] of Object.entries(changed)) {
    const now = fresh.trades[key];
    const base = startedFrom[key];
    if (base && now && (now.status !== base.status || (now.v || 0) !== (base.v || 0))) continue;
    fresh.trades[key] = { ...rec, v: (rec.v || 0) + 1 };
  }
  writeMirrorState(env, account, fresh);
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
const isTighter = (direction, next, current) =>
  current === null ? true : direction === "SHORT" ? next < current : next > current;
const isMes = (sym) => /^XCME:MES\./.test(String(sym || ""));
const isWorking = (o) => WORKING.has(String(o?.status || "").toUpperCase());
const isStopOrder = (o) => String(o?.orderType) === ORDER_TYPE.STOP || String(o?.orderType).toUpperCase() === "STOP";

// Ironbeam reports size and side separately; use the side when given, the sign otherwise.
export function positionSide(p) {
  const side = String(p?.side || p?.positionSide || "").toUpperCase();
  if (side === "LONG" || side === "BUY") return "LONG";
  if (side === "SHORT" || side === "SELL") return "SHORT";
  const q = num(p?.quantity);
  return q > 0 ? "LONG" : q < 0 ? "SHORT" : null;
}

async function alert(send, account, title, message) {
  try {
    console.log(JSON.stringify({ event: "ENGINE8_IRONBEAM_ALERT", account, title }));
    await Promise.resolve(send({ title: `Ironbeam ${account}: ${title}`, message, priority: 1 })).catch(() => null);
  } catch { /* observational */ }
}

function enabledAccounts(env) {
  return IRONBEAM_ACCOUNTS.filter((a) => ironbeamConfig(env, a).enabled);
}

// Only automatic Strategy 1 trades from the canonical executor are mirrored (owner rule:
// manual and pipeline-test PAPER trades are never copied to a broker).
export function isAutomaticCanonicalTicket(ticket) {
  const s = ticket?.sourceSignal;
  return Boolean(s && typeof s === "object" && s.engine === "engine8" && s.executionId);
}

// ---- entry: called right after an automatic Strategy 1 PAPER entry fill -----------------
// One entry at a time per account inside this process (two fills seconds apart can never
// both pass the flat-account check).
const entryLocks = new Map();
function withAccountLock(account, fn) {
  const prev = entryLocks.get(account) || Promise.resolve();
  const next = prev.then(fn, fn);
  entryLocks.set(account, next.catch(() => null));
  return next;
}

export async function mirrorPaperEntry({
  paperKey, direction, contract, stop, p1, p2, p3 = null, paperFilledAt, paperContracts = null,
  env = process.env, send = sendPushover, clientFor = (account) => createIronbeamClient({ env, account }), nowMs = Date.now(),
} = {}) {
  const results = [];
  for (const account of enabledAccounts(env)) {
    await withAccountLock(account, async () => {
    try {
      if (env.IRONBEAM_KILL_SWITCH === "1") { results.push({ account, skipped: "KILL_SWITCH" }); return; }
      const state = readMirrorState(env, account);
      if (state.trades[paperKey]) { results.push({ account, skipped: "ALREADY_MIRRORED" }); return; }
      if (Object.values(state.trades).some((t) => ACTIVE.has(t.status))) {
        results.push({ account, skipped: "POSITION_ALREADY_OPEN" });
        await alert(send, account, "new trade NOT mirrored", `A ${direction} PAPER trade filled but ${account} still has an open mirrored trade. One trade at a time.`);
        return;
      }
      const filledMs = Date.parse(paperFilledAt);
      if (!Number.isFinite(filledMs) || nowMs - filledMs > ENTRY_MAX_LAG_MS) {
        results.push({ account, skipped: "PAPER_FILL_TOO_OLD" });
        await alert(send, account, "trade NOT mirrored (late)", `PAPER ${direction} fill is older than 2 minutes; not chasing.`);
        return;
      }
      const exchSym = mesExchSymFromContract(contract);
      const client = clientFor(account);

      // The account itself must be flat: no MES position and no working MES order.
      const [posR, ordR] = [await client.getPositions(), await client.getOrders("ANY")];
      if (!posR.ok || !ordR.ok) {
        results.push({ account, skipped: "PREFLIGHT_READ_FAILED" });
        await alert(send, account, "trade NOT mirrored", `Could not read the Ironbeam account before entry (${posR.error || ordR.error}). Nothing was placed.`);
        return;
      }
      const openQty = posR.positions.filter((p) => isMes(p?.exchSym)).reduce((s, p) => s + Math.abs(num(p.quantity) || 0), 0);
      const working = flattenOrders(ordR.orders).filter((o) => isWorking(o) && isMes(o?.exchSym));
      if (openQty > 0 || working.length > 0) {
        results.push({ account, skipped: "ACCOUNT_NOT_FLAT" });
        await alert(send, account, "trade NOT mirrored", `Ironbeam already shows ${openQty} MES open and ${working.length} working MES orders. One trade at a time; nothing was placed.`);
        return;
      }

      // DEMO copies PAPER (P1, P2, P3; P3 falls back to P2); LIVE is the owner's 2 MES (P1, P2).
      // Never more than PAPER holds (40-point rule: a 1-contract PAPER trade copies 1 MES, P1 only).
      const cap = ironbeamConfig(env, account).contracts;
      const n = Number.isInteger(paperContracts) && paperContracts > 0 ? Math.min(cap, paperContracts) : cap;
      const targets = [p1, p2, p3 ?? p2].slice(0, n);
      const record = {
        status: "PLACING", direction, contract, exchSym, contracts: n,
        stop: toMesTick(stop, direction), p1: toMesTick(p1, direction), p2: toMesTick(p2, direction),
        ...(n >= 3 ? { p3: toMesTick(p3 ?? p2, direction) } : {}),
        currentStop: toMesTick(stop, direction), startedAt: new Date(nowMs).toISOString(), v: 0,
      };
      state.trades[paperKey] = record;
      writeMirrorState(env, account, state); // before any order: a crash can never cause a second entry

      const placed = await placeStrategy1Brackets(client, { direction, contract, stop, targets });
      const tpText = `P1 ${record.p1} | P2 ${record.p2}${n >= 3 ? ` | P3 ${record.p3}` : ""}`;
      if (placed.ok) {
        Object.assign(record, { status: "OPEN", brackets: placed.placed.map((b) => b.orderId), a: { orderId: placed.placed[0]?.orderId }, b: { orderId: placed.placed[1]?.orderId ?? null }, openedAt: new Date().toISOString() });
        await alert(send, account, `${direction} ${n} MES entered`, `Stop ${record.stop} | ${tpText}`);
      } else if (placed.partial) {
        const got = placed.placed.length;
        Object.assign(record, { status: placed.unclear ? "ATTENTION" : "PARTIAL", brackets: placed.placed.map((b) => b.orderId), a: { orderId: placed.placed[0]?.orderId ?? null }, error: placed.error });
        await alert(send, account, placed.unclear ? `contract ${got + 1} entry UNCLEAR` : `only ${got} of ${n} contracts entered`,
          placed.unclear
            ? `Contract ${got + 1} got no clear answer (${placed.error}); it may be open. ${got} contract(s) are in with their stops and targets. Check Ironbeam; stops are still managed each cycle.`
            : `Contract ${got + 1} failed (${placed.error}). ${got} contract(s) are protected by their own stops and targets.`);
      } else if (placed.unclear) {
        Object.assign(record, { status: "ATTENTION", error: placed.error, stage: placed.stage ?? null });
        await alert(send, account, "entry UNCLEAR", `${direction} entry got no clear answer (${placed.error}); it may be open. Check Ironbeam. If it is, its stops are still managed each cycle.`);
      } else {
        Object.assign(record, { status: "ENTRY_FAILED", error: placed.error, stage: placed.stage ?? null });
        await alert(send, account, "entry FAILED", `${direction} not entered: ${placed.error}. Ironbeam refused it; no position was opened.`);
      }
      saveTrades(env, account, { [paperKey]: record }, {});
      results.push({ account, status: record.status, error: record.error ?? null });
    } catch {
      results.push({ account, error: "IRONBEAM_MIRROR_ENTRY_EXCEPTION" });
    }
    });
  }
  return results;
}

// ---- each cycle: follow the PAPER stop (only tighter), reconcile --------------------------
// paperStops: { [paperKey]: { stop, paperStatus: "OPEN" | "CLOSED" } }
export async function syncIronbeamMirrors({
  paperStops = {}, env = process.env, send = sendPushover, clientFor = (account) => createIronbeamClient({ env, account }), nowMs = Date.now(),
} = {}) {
  const out = [];
  if (env.IRONBEAM_KILL_SWITCH === "1") return [{ status: "KILL_SWITCH_ON" }]; // runIronbeamKillSwitch handles it
  for (const account of enabledAccounts(env)) {
    try {
      const state = readMirrorState(env, account);
      const active = Object.entries(state.trades).filter(([, t]) => ACTIVE.has(t.status));
      if (active.length === 0) { out.push({ account, status: "NOTHING_OPEN" }); continue; }

      const client = clientFor(account);
      const ordersR = await client.getOrders("ANY");
      const posR = await client.getPositions();
      if (!ordersR.ok || !posR.ok) {
        await alert(send, account, "cannot read Ironbeam", `Orders/positions read failed (${ordersR.error || posR.error}). Stops could not be checked this cycle.`);
        out.push({ account, error: "READ_FAILED" });
        continue;
      }
      const allOrders = flattenOrders(ordersR.orders);
      const changed = {}, startedFrom = {};

      for (const [key, t0] of active) {
        const t = { ...t0 };
        startedFrom[key] = t0;
        const sym = t.exchSym || null;
        const posQty = posR.positions
          .filter((p) => (sym ? String(p?.exchSym) === sym : isMes(p?.exchSym)))
          .reduce((s, p) => s + Math.abs(num(p.quantity) || 0), 0);

        if (t.status === "PLACING") {
          if (nowMs - Date.parse(t.startedAt) < PLACING_GRACE_MS) continue; // entry still in flight
          t.status = "ATTENTION";
          changed[key] = t;
          await alert(send, account, "entry state unknown", `An entry was interrupted mid-placement. Ironbeam shows ${posQty} MES open. Check it; nothing is retried automatically.`);
          continue;
        }
        // Every working MES stop in this account belongs to this trade (one trade at a time,
        // account flat before entry). Covers bracket stops whose IDs were never returned.
        const ourParents = new Set([...(t.brackets || []), t.a?.orderId, t.b?.orderId].filter(Boolean).map(String));
        // Only stops of OUR brackets (owner Dec 11, 2026): never touch the owner's own stops
        // in the same account, e.g. one placed with the ticket's Protect position.
        const symOk = (o) => !o?.exchSym || (sym ? String(o.exchSym) === sym : isMes(o.exchSym));
        const byParent = (o) => ourParents.has(String(o?.parentOrderId)) && symOk(o);
        const bySymbol = (o) => (o?.exchSym ? symOk(o) : ourParents.has(String(o?.parentOrderId)));
        // Prefer our own bracket stops; if none are found that way (ids unknown, or Ironbeam
        // lists children differently), use the old symbol match so trailing never breaks.
        const mine = allOrders.filter((o) => isWorking(o) && isStopOrder(o) && byParent(o));
        const stops = mine.length ? mine : allOrders.filter((o) => isWorking(o) && isStopOrder(o) && bySymbol(o));

        if (posQty > 0 && stops.length === 0) {
          if (!t.noStopAlerted) {
            t.noStopAlerted = true;
            await alert(send, account, "POSITION WITHOUT STOP", `${posQty} MES open at Ironbeam with no working stop. Protect it now.`);
          }
          t.status = "ATTENTION";
          changed[key] = t;
          continue;
        }
        if (posQty === 0 && stops.length === 0) {
          if (t.status === "ATTENTION" && !t.openedAt && nowMs - Date.parse(t.startedAt) < 10 * 60 * 1000) continue; // unclear entry: give Ironbeam time to show it
          t.status = "CLOSED";
          t.closedAt = new Date(nowMs).toISOString();
          changed[key] = t;
          continue;
        }
        t.noStopAlerted = false;

        const paper = paperStops[key];
        if (!paper && !t.noPaperAlerted) {
          t.noPaperAlerted = true;
          changed[key] = t;
          await alert(send, account, "stop has nothing to follow", `${posQty} MES open at Ironbeam, but no matching PAPER trade this cycle. Its own stop/target still work; stop moves are paused.`);
        }
        const want = toMesTick(paper?.stop, t.direction);
        if (want !== null && isTighter(t.direction, want, num(t.currentStop))) {
          const moved = [], failed = [];
          for (const o of stops) {
            const q = Math.max(1, Math.abs(num(o.quantity) || 1));
            const r = await client.moveStop({ orderId: o.orderId, quantity: q, stopPrice: want });
            (r.ok ? moved : failed).push(o.orderId);
          }
          const from = t.currentStop;
          if (failed.length === 0) {
            t.currentStop = want;
            t.stopMovedAt = new Date(nowMs).toISOString();
            await alert(send, account, `stop moved to ${want}`, `${t.direction} stop ${from} -> ${want} (follows PAPER).`);
          } else if (t.lastFailedStop !== want) {
            t.lastFailedStop = want;
            await alert(send, account, "STOP MOVE FAILED",
              `Could not confirm ${failed.length} of ${stops.length} stops at ${want}${moved.length ? ` (${moved.length} moved)` : ""}. The others are still at their earlier stop. Retrying next cycle.`);
          }
          changed[key] = t;
        }
        if (paper?.paperStatus === "CLOSED" && posQty > 0 && !t.divergenceAlerted) {
          t.divergenceAlerted = true;
          changed[key] = t;
          await alert(send, account, "PAPER closed, Ironbeam still open", `${posQty} MES still open at Ironbeam with its own stop/target working.`);
        }
      }
      if (Object.keys(changed).length) saveTrades(env, account, changed, startedFrom);
      out.push({ account, status: "SYNCED" });
    } catch {
      out.push({ account, error: "IRONBEAM_SYNC_EXCEPTION" });
    }
  }
  return out;
}

// ---- kill switch: once per lifecycle run, before anything else can exit -------------------
// Runs on every account with credentials, even when its orders switch is off.
export async function runIronbeamKillSwitch({
  env = process.env, send = sendPushover, clientFor = (account) => createIronbeamClient({ env, account }),
} = {}) {
  if (env.IRONBEAM_KILL_SWITCH !== "1") return [];
  const out = [];
  for (const account of IRONBEAM_ACCOUNTS) {
    const cfg = ironbeamConfig(env, account);
    if (!cfg.hasCredentials || !cfg.accountId) continue;
    try {
      const client = clientFor(account);
      const ordersR = await client.getOrders("ANY");
      let cancelled = 0, flattened = 0, failed = 0;
      if (ordersR.ok) {
        for (const o of flattenOrders(ordersR.orders)) {
          if (!isWorking(o) || !isMes(o?.exchSym)) continue; // never touch the owner's other orders
          const r = await client.cancelOrder(o.orderId);
          if (r.ok) cancelled++;
          else if (o.parentOrderId) { /* usually already cancelled with its parent */ } else failed++;
        }
      } else failed++;
      // Read positions AFTER cancelling, so a bracket that filled meanwhile is not doubled.
      const posR = await client.getPositions();
      if (posR.ok) {
        for (const p of posR.positions) {
          const qty = Math.abs(num(p?.quantity) || 0);
          const side = positionSide(p);
          if (!qty || !isMes(p?.exchSym) || !side) { if (qty && isMes(p?.exchSym)) failed++; continue; }
          // Close the WHOLE position (owner Dec 11, 2026: never leave part of it open).
          const r = await client.placeFlattenOrder({ exchSym: p.exchSym, side: side === "LONG" ? "SELL" : "BUY", quantity: qty });
          if (r.ok) flattened++; else failed++;
        }
      } else failed++;
      const state = readMirrorState(env, account);
      const changed = {}, startedFrom = {};
      for (const [k, t] of Object.entries(state.trades)) {
        if (ACTIVE.has(t.status)) { startedFrom[k] = t; changed[k] = { ...t, status: "KILLED" }; }
      }
      if (Object.keys(changed).length) saveTrades(env, account, changed, startedFrom);
      if (cancelled + flattened + failed > 0) {
        await alert(send, account, "KILL SWITCH", `Cancelled ${cancelled} orders, flattened ${flattened} positions${failed ? `, ${failed} FAILED: check Ironbeam` : ""}.`);
      }
      out.push({ account, status: "KILL_SWITCH", cancelled, flattened, failed });
    } catch {
      out.push({ account, error: "IRONBEAM_KILL_SWITCH_EXCEPTION" });
    }
  }
  return out;
}
