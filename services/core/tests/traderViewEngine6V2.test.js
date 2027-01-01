// Trader View Engine 6 v2 card — synthetic data only. Display only: the card never changes a decision.
import test from "node:test";
import assert from "node:assert/strict";
import { buildPermissionV2, showEngine6V2Card, plainE6 } from "../logic/traderView/engine6V2Card.js";

const MIN = 60000;
const NOW = Date.UTC(2026, 11, 21, 15, 0, 0);
const GO_START = NOW - 20 * MIN;
const section = (o) => ({ ...o, facts: (o.facts ?? []).filter(Boolean) });
const fact = (sec, label) => sec.facts.find((f) => f.label === label || f.label.endsWith(`. ${label}`))?.value;

function node({ rec = {}, paper = {}, v8 = {}, e4 = {} } = {}) {
  return {
    permission: { paper: { allowed: false, permissionState: "ENGINE6_V2_STAND_DOWN", blockers: [], ...paper } },
    confluence: { context: {
      reaction: {
        engine3V8: { healthy: true, entryOk: true, identity: { contract: "ESH7", candidateId: "C1", zoneId: "Z1", visitId: "V1" },
          go: { active: true, side: "LONG", startMs: GO_START, key: `Z1|LONG|${GO_START}` }, entryArea: { low: 7390, high: 7418.5 }, health: [], ...v8 },
        engine6V2: { version: "engine6.v2.4", action: "STAND_DOWN", side: "LONG", goKey: `Z1|LONG|${GO_START}`, evaluatedAt: new Date(NOW).toISOString(),
          evaluatedAtMs: NOW, entryArea: { low: 7390, high: 7418.5 }, livePrice: 7402.25, activeMoveVeto: false, e4Memory: false, reasons: [], ...rec },
      },
      volume: { engine4V8: { read: "BUYERS_CONFIRMED", state: "BUYERS_CONFIRMED", side: "BUYERS", visitId: "V1", ...e4 } },
    } },
  };
}

test("preview switch: ?engine6=v2 or TRADER_VIEW_ENGINE6=v2, off otherwise", () => {
  assert.equal(showEngine6V2Card({ env: {}, query: {} }), false);
  assert.equal(showEngine6V2Card({ env: {}, query: { engine6: "v2" } }), true);
  assert.equal(showEngine6V2Card({ env: { TRADER_VIEW_ENGINE6: "v2" }, query: {} }), true);
});

test("allowed: says the side, MARKET, the price, and every check is ✓", () => {
  const n = node({ rec: { action: "MARKET_ALLOW", priceVsEntryArea: "INSIDE", engine4Source: "CURRENT" },
    paper: { allowed: true, permissionState: "ENGINE6_V2_MARKET_ALLOW", engine6V2: { approved: true } } });
  const { allowed, sec } = buildPermissionV2({ node: n, section, nowMs: NOW });
  assert.equal(allowed, true);
  assert.equal(sec.label, "Paper trade allowed — LONG · MARKET");
  assert.match(sec.plainEnglish, /market order at 7402\.25/);
  assert.match(fact(sec, "Price vs entry area"), /inside → MARKET order/);
  const checks = sec.facts.filter((f) => /^\d+\. /.test(f.label));
  assert.ok(checks.length >= 7);
  assert.ok(checks.every((f) => f.value.startsWith("✓")), JSON.stringify(checks));
});

test("today 07:43 case: GO LONG, Engine 4 sellers developing → stand down, waiting for Engine 4 buyers", () => {
  const n = node({ rec: { reasons: ["ENGINE4_UNCOMPLETED_OR_FUTURE_EVIDENCE", "ENGINE4_COMPLETED_BAR_EVIDENCE_INVALID"] },
    e4: { read: "SELLERS_DEVELOPING", state: "SELLERS_DEVELOPING", side: null } });
  const { allowed, sec } = buildPermissionV2({ node: n, section, nowMs: NOW });
  assert.equal(allowed, false);
  assert.equal(sec.label, "Stand down");
  assert.match(sec.plainEnglish, /engine 4 volume, same side/i);
  assert.match(fact(sec, "Engine 4"), /✗ needs buyers · now: sellers developing/);
  assert.match(sec.waitingFor, /two completed 5m bars of buyers/);
  assert.equal(fact(sec, "Engine 3 v8 GO").startsWith("✓"), true);
  assert.equal(fact(sec, "Engine 4 volume, same side").startsWith("✗"), true);
});

test("Engine 4 memory is named as memory, with when", () => {
  const n = node({ rec: { action: "MARKET_ALLOW", priceVsEntryArea: "INSIDE", engine4Source: "MEMORY", engine4MemoryAtMs: NOW - 30 * MIN, e4Memory: true },
    paper: { allowed: true, permissionState: "ENGINE6_V2_MARKET_ALLOW", engine6V2: { approved: true } }, e4: { read: "NONE", state: "NONE", side: null } });
  const { sec } = buildPermissionV2({ node: n, section, nowMs: NOW });
  assert.match(fact(sec, "Engine 4"), /memory, 30 min ago/);
  assert.match(fact(sec, "Switches"), /Engine 4 memory ON/);
});

test("price past the area / against → no order, said plainly", () => {
  const past = buildPermissionV2({ node: node({ rec: { priceVsEntryArea: "BEYOND_FAVORABLE", livePrice: 7425, reasons: ["PRICE_PAST_ENTRY_AREA_LIMIT_NOT_ENABLED"] } }), section, nowMs: NOW }).sec;
  assert.match(fact(past, "Price vs entry area"), /past the area → no order/);
  assert.match(past.waitingFor, /Price inside the entry area 7390\.00–7418\.50/);
  const against = buildPermissionV2({ node: node({ rec: { priceVsEntryArea: "BEYOND_AGAINST", reasons: ["PRICE_MOVED_AGAINST_NO_ORDER"] } }), section, nowMs: NOW }).sec;
  assert.match(fact(against, "Price inside the entry area"), /✗ no · moved against/);
});

test("no GO: only the first check fails, the rest are not reached; switches shown", () => {
  const n = node({ rec: { side: null, goKey: null, reasons: ["ENGINE3_NO_ACTIVE_GO"] }, v8: { go: { active: false, lastEnded: { side: "LONG", reason: "OTHER_SIDE_TOOK_AND_HELD" } } } });
  const { sec } = buildPermissionV2({ node: n, section, nowMs: NOW });
  assert.match(fact(sec, "Engine 3 v8 GO"), /✗ no · last LONG GO ended: other side took and held/);
  assert.match(fact(sec, "Engine 4 volume, same side"), /not reached/);
  assert.equal(fact(sec, "Switches"), "running-move rule OFF · Engine 4 memory OFF · orders: market only");
  assert.match(sec.waitingFor, /Engine 3 to give a GO/);
  assert.equal(sec.plainEnglish, "Stand down — no Engine 3 GO (last LONG GO ended: other side took and held).");
});

test("missing Engine 6 record: stand down, never allowed; reason words are plain", () => {
  const n = node(); delete n.confluence.context.reaction.engine6V2;
  const out = buildPermissionV2({ node: n, section, nowMs: NOW });
  assert.equal(out.allowed, false);
  assert.match(out.sec.plainEnglish, /published no decision/);
  assert.equal(plainE6("GO_ALREADY_TRADED"), "this GO already had its one trade");
  assert.match(plainE6("ENGINE4_MEMORY_TOO_OLD"), /too old/);
});

// Dec 31 2026 (owner): no GO / waiting on Engine 4 shows WAITING, not BLOCKED.
import { buildPermissionV2 as _bp } from "../logic/traderView/engine6V2Card.js";
test("Engine 6 card: no GO shows WAITING; kill switch shows BLOCKED", () => {
  const section = (o) => o;
  const node = (reasons) => ({ permission: { paper: { allowed: false, blockers: reasons } },
    confluence: { context: { reaction: { engine6V2: { action: "STAND_DOWN", reasons }, engine3V8: { go: { active: false } } }, volume: { engine4V8: {} } } } });
  assert.equal(_bp({ node: node(["ENGINE3_NO_ACTIVE_GO"]), section, nowMs: 0 }).sec.status, "WAITING");
  assert.equal(_bp({ node: node(["ENGINE3_NO_ACTIVE_GO", "ENGINE8_KILL_SWITCH"]), section, nowMs: 0 }).sec.status, "BLOCKED");
});
