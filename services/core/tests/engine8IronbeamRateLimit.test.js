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

  // Ironbeam busy: force fresh reads (the 3 s share has to expire), last good comes back stale.
  mode = "busy";
  const realNow = Date.now;
  Date.now = () => realNow() + 4000;
  try {
    const s = await m.ownerStatus({ account: "LIVE", env, contract: "MESH27" });
    assert.equal(s.ok, true);
    assert.equal(s.stale, true);
    assert.equal(s.staleReason, "IRONBEAM_HTTP_429");
    // Past 60 s the stale copy is not used any more: a clear error instead.
    Date.now = () => realNow() + 70000;
    const s2 = await m.ownerStatus({ account: "LIVE", env, contract: "" });
    assert.equal(s2.ok, false);
  } finally { Date.now = realNow; }
});
