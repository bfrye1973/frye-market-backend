// Trader View — Engine 3 v8 card (owner Dec 18 14:01, the 8 items). Display only. Synthetic data.
import test from "node:test";
import assert from "node:assert/strict";
import { buildReactionV8, showEngine3V8 } from "../logic/traderView/engine3V8Card.js";

const section = (o) => ({ ...o.extra, ...o, authority: "DISPLAY_ONLY" });
const NOW = Date.UTC(2026, 11, 18, 21, 0);
const lockOf = (name, pass, side = null, detail = "") => ({ name, pass, detail, ...(side ? { side } : {}) });
const rec = (over = {}) => ({ schema: "engine3.v8.record.v1", healthy: true, asOf: new Date(NOW).toISOString(), call: "WAIT",
  reasons: ["no LONG yet", "RIGHT_SIDE_OF_10M_EMA: 10m close 7366.5, needs to be above the 10 EMA 7369"], zone: { low: 7335.25, high: 7373.25, midline: 7354.25, width: 38 }, allowedCalls: ["WAIT"],
  identity: { contract: "ESH7", visitId: "E26V-1" }, lastCompleted10mCloseUtc: new Date(NOW).toISOString(), go: { active: false, lastEnded: null },
  cage: { engine22: { state: "OK" }, locks: [lockOf("ES_MASTER_YELLOW", true), lockOf("ENGINE22_COUNT_OK", true), lockOf("AT_THE_ZONE", true, "LONG"), lockOf("AT_THE_ZONE", true, "SHORT"),
    lockOf("RIGHT_SIDE_OF_MIDLINE", true, "LONG"), lockOf("RIGHT_SIDE_OF_MIDLINE", false, "SHORT"), lockOf("RIGHT_SIDE_OF_10M_EMA", false, "LONG"), lockOf("RIGHT_SIDE_OF_10M_EMA", false, "SHORT")] },
  facts: { price: 7366.5, esMasterLine: { ok: true, color: "YELLOW", reading: 55.2 }, engine22: { submicro: { wave: "W5", direction: "UP", nextLevel: { price: 7400 }, invalidation: { price: 7300 } } },
    trend: { ok: true, len: 10, ema: 7349, last1hClose: 7366, side: "ABOVE" }, half: "ABOVE_MIDLINE", negotiating: false, afterTrade: { state: "NORMAL" } }, ...over });
const node = (r) => ({ confluence: { context: { reaction: { engine3V8: r } } } });

test("switch: TRADER_VIEW_ENGINE3=v8 or ?engine3=v8", () => {
  assert.equal(showEngine3V8({ env: {}, query: {} }), false);
  assert.equal(showEngine3V8({ env: { TRADER_VIEW_ENGINE3: "v8" } }), true);
  assert.equal(showEngine3V8({ env: {}, query: { engine3: "v8" } }), true);
});

test("WAIT card: the call and why in plain words, the line, Engine 22, the zone, each rule with the side it blocks, AI vs code", () => {
  const ai = { schema: "engine3.v8.aiCall.v1", asOfMs: NOW, aiCall: "LONG", codeCall: "WAIT", agree: false, read: { confidence: "MEDIUM", reason: "buyers holding" } };
  const c = buildReactionV8({ node: node(rec()), section, nowMs: NOW, aiCall: ai }), fact = (l) => c.facts.find((f) => f.label === l).value;
  assert.equal(c.sourceEngine, "Engine 3 (v8)");
  assert.match(c.plainEnglish, /^WAIT — 10m close 7366\.5, needs to be above the 10 EMA 7369\. Price 12\.25 pts above the midline 7354\.25\.$/);
  assert.equal(fact("ES Master line (30m)"), "YELLOW (55.20) — Strategy 1");
  assert.match(fact("Engine 22"), /Submicro W5 up/); assert.match(fact("Zone"), /longs only/); assert.match(fact("AI vs code"), /DISAGREE/);
  const blocks = (l) => c.cage.find((x) => x.lock.startsWith(l)).blocks;
  assert.equal(blocks("Right side of the midline"), "blocks SHORT"); assert.equal(blocks("Right side of the 10-minute 10 EMA"), "blocks LONG + SHORT"); assert.equal(blocks("Inside the zone"), "ok");
  assert.doesNotMatch(JSON.stringify(c), /undefined|NaN|_[A-Z]+_/);
});

test("red or green: the card says it is Strategy 2's turn", () => {
  const c = buildReactionV8({ node: node(rec({ facts: { ...rec().facts, esMasterLine: { ok: true, color: "RED", reading: 39 } } })), section, nowMs: NOW });
  assert.equal(c.chipText, "Strategy 2's turn"); assert.match(c.plainEnglish, /line is red, so it is Strategy 2's turn/); assert.match(c.waitingFor, /turn yellow/);
});

test("GO card shows side, start, age, stop and the entry area; missing record = blocked", () => {
  const c = buildReactionV8({ node: node(rec({ call: "LONG", entryOk: true, go: { active: true, side: "LONG", startMs: NOW - 600000, startPrice: 7356, ageMin: 10, stopShown: 7316 }, entryArea: { low: 7354.5, high: 7373.25 } })), section, nowMs: NOW });
  assert.equal(c.status, "READY");
  const go = c.facts.find((f) => f.label === "GO").value;
  for (const x of ["LONG", "10 of 60 min", "stop 7316.00", "entry area 7354.50–7373.25"]) assert.ok(go.includes(x), go);
  assert.equal(buildReactionV8({ node: node(null), section, nowMs: NOW }).status, "BLOCKED");
});

test("v8 checklist and Engine 6 names say v8 / v2, not v7; AI reason is wide; closed market is grey", async () => {
  const { checklistV8, relabelPermissionForV8 } = await import("../logic/traderView/engine3V8Card.js");
  const r = rec({ go: { active: true, side: "LONG", how: "CONFIRMATION_10M_EMA", startMs: NOW, startPrice: 7356, ageMin: 0 }, entryOk: true });
  r.cage.locks.push({ name: "AT_THE_ZONE", pass: true });
  const cl = checklistV8({ v8: r, participationSec: { status: "READY", v8: { side: "BUYERS" } } });
  assert.ok(cl.every((s) => !/v7/.test(s.label)));
  assert.equal(cl[2].done, true); assert.equal(cl[3].done, true);
  const sec = relabelPermissionForV8({ sourceEngine: "Engine 6 (v7 gate)", plainEnglish: "Paper trade allowed — LONG. Engine 3 v7 and Engine 4 v8 agree.", facts: [{ label: "Engine 3", value: "x" }] }, r, { action: "STAND_DOWN" });
  assert.equal(sec.sourceEngine, "Engine 6 v2"); assert.ok(sec.plainEnglish.includes("Engine 3 v8")); assert.equal(sec.facts[0].value, "GO LONG · entry OK");
  const ai = { schema: "engine3.v8.aiCall.v1", asOfMs: NOW, aiCall: "WAIT", codeCall: "WAIT", agree: true, read: { reason: "long reason" } };
  assert.equal(buildReactionV8({ node: node(rec()), section, nowMs: NOW, aiCall: ai }).facts.find((f) => f.label === "AI says").wide, true);
  const closed = buildReactionV8({ node: node(rec({ healthy: false, health: ["NO_10M_CANDLES"] })), section, nowMs: NOW });
  assert.equal(closed.status, "INFO"); assert.equal(closed.chipText, "MARKET CLOSED");
});
