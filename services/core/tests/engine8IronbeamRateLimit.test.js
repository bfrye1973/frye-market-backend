// Ironbeam "too many requests" (429), owner Dec 16, 2026. Synthetic data only (public repo).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createIronbeamClient } from "../logic/trading/ironbeam/ironbeamOrderClient.js";

const json = (d, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, text: async () => JSON.stringify(d) });
const ENV = { IRONBEAM_LIVE_USERNAME: "L", IRONBEAM_LIVE_PASSWORD: "p", IRONBEAM_LIVE_API_KEY: "k", OWNER_ORDER_TICKET_ENABLED: "1", IRONBEAM_LIVE_CONFIRMED: "YES" };

test("client: a 429 is retried (Ironbeam did not act on it), then succeeds", async () => {
  let posCalls = 0; const waits = [];
  const fetchImpl = async (url) => {
    if (url.endsWith("/auth")) return json({ token: "t" });
    if (url.includes("/positions")) { posCalls++; return posCalls < 3 ? json({}, 429) : json({ positions: [] }); }
    return json({});
  };
  const c = createIronbeamClient({ env: ENV, account: "LIVE", purpose: "OWNER_TICKET", fetchImpl, sleepImpl: async (ms) => waits.push(ms) });
  const r = await c.getPositions();
  assert.equal(r.ok, true);
  assert.equal(posCalls, 3);
  assert.deepEqual(waits, [1000, 2000]);
});

test("client: still 429 after 2 retries → clear IRONBEAM_HTTP_429 error, not 'unclear'", async () => {
  let n = 0;
  const fetchImpl = async (url) => (url.endsWith("/auth") ? json({ token: "t" }) : (n++, json({}, 429)));
  const c = createIronbeamClient({ env: ENV, account: "LIVE", purpose: "OWNER_TICKET", fetchImpl, sleepImpl: async () => {} });
  const r = await c.getPositions();
  assert.equal(r.ok, false);
  assert.equal(r.error, "IRONBEAM_HTTP_429");
  assert.equal(r.unclear, false);
  assert.equal(n, 3);
});

test("shared reads: ticket + panel share one Ironbeam read; when Ironbeam is busy the last good read comes back marked stale", async () => {
  let mode = "ok"; const hits = { positions: 0, balance: 0 };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth")) return json({ token: "t" });
    if (mode === "busy") return json({}, 429);
    if (url.includes("/positions")) { hits.positions++; return json({ positions: [] }); }
    if (url.includes("/balance")) { hits.balance++; return json({ balances: [{ netLiquidity: 50000 }] }); }
    if (/\/order\/[^/]+\/[A-Z_]+$/.test(url)) return json({ orders: [] });
    if (url.includes("/market/quotes")) return json({ Quotes: [] });
    return json({ fills: [] });
  };
  const m = await import("../logic/trading/ironbeam/ownerOrders.js");
  m._resetOwnerTicketMemory();
  const env = { ...ENV, ENGINE8_PAPER_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "e8-rl-")) };
  const [t, d] = await Promise.all([
    m.ownerStatus({ account: "LIVE", env, contract: "MESH27" }),
    m.ownerDashboard({ account: "LIVE", env }),
  ]);
  assert.equal(t.ok, true);
  assert.equal(d.status.ok, true);
  assert.equal(hits.positions, 1, "one positions read for ticket + panel");
  assert.equal(hits.balance, 2, "now + start of day, once each");

  // Ironbeam busy (share expired): positions/orders are never shown stale — the ticket gets a
  // clear error. Balance may come back as the last good read, marked stale.
  mode = "busy";
  const realNow = Date.now;
  Date.now = () => realNow() + 16000;
  try {
    const s = await m.ownerStatus({ account: "LIVE", env, contract: "MESH27" });
    assert.equal(s.ok, false);
    const a = await m.ownerAccount({ account: "LIVE", env });
    assert.equal(a.ok, true);
    assert.equal(a.stale, true);
    // After an owner action nothing from before it is reused, not even as stale.
    await m.ownerCancelAll({ account: "LIVE" }, { env }).catch(() => null);
    const a2 = await m.ownerAccount({ account: "LIVE", env });
    assert.equal(a2.ok, false);
    Date.now = () => realNow() + 90000;
  } finally { Date.now = realNow; globalThis.fetch = realFetch; }
});

test("client: a new order (POST /place) answered 429 is NOT resent automatically", async () => {
  let places = 0;
  const fetchImpl = async (url, init) => {
    if (url.endsWith("/auth")) return json({ token: "t" });
    if (init?.method === "POST" && /\/place$/.test(url)) { places++; return json({}, 429); }
    return json({});
  };
  const c = createIronbeamClient({ env: ENV, account: "LIVE", purpose: "OWNER_TICKET", fetchImpl, sleepImpl: async () => {} });
  const r = await c.placeMarketBracket({ exchSym: "XCME:MES.H27", side: "BUY", quantity: 1, stopLoss: 990, takeProfit: 1010 });
  assert.equal(r.ok, false);
  assert.equal(places, 1);
});
