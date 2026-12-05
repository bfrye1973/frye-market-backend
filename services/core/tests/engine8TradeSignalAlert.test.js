// Owner request Dec 5: semi-automatic trading. A PAPER entry fill sends a phone alert with
// entry, stop, targets and risk for 1 and 3 MES. Synthetic values; no network.
import test from "node:test";
import assert from "node:assert/strict";
import { buildTradeSignalAlert, sendTradeSignalAlert } from "../logic/trading/engine8TradeSignalAlert.js";

const ticket = { direction: "SHORT", entry: { price: 7347 }, stop: { price: 7360 },
  targets: [{ price: 7330 }, { price: 7318.5 }, { price: "x" }] };
const result = { avgPrice: 7344.75, plannedEntryPrice: 7347, filledAt: "2026-12-04T09:02:10Z", idempotencyKey: "K1" };

test("alert shows direction, market entry vs plan, stop, targets and 1 / 3 MES risk", () => {
  const a = buildTradeSignalAlert({ ticket, result });
  assert.equal(a.title, "SHORT ES signal: PAPER filled 7344.75");
  assert.equal(a.priority, 1);
  assert.match(a.message, /Entry \(market\): 7344\.75   plan 7347\.00/);
  assert.match(a.message, /Stop: 7360\.00  \(15\.25 pts\)/);
  assert.match(a.message, /T1: 7330\.00   T2: 7318\.50/);
  assert.match(a.message, /1 MES \$76  \|  3 MES \$229/);
  assert.match(a.message, /Dec 4, 2:02 AM AZ/);
  assert.match(a.message, /Your call: 1 or 3 contracts, or pass/);
});

test("missing data shows '?' rather than inventing numbers; send failures never throw", async () => {
  const a = buildTradeSignalAlert({ ticket: { direction: "LONG" }, result: {} });
  assert.match(a.message, /Entry \(market\): \?/);
  assert.match(a.message, /1 MES \?  \|  3 MES \?/);
  assert.equal((await sendTradeSignalAlert({ ticket, result, send: () => { throw new Error("x"); } })).ok, false);
  assert.equal((await sendTradeSignalAlert({ ticket, result, send: async () => ({ ok: false, error: "down" }) })).ok, false);
  let sent = null;
  await sendTradeSignalAlert({ ticket, result, send: async (m) => { sent = m; return { ok: true }; } });
  assert.equal(sent.priority, 1);
});
