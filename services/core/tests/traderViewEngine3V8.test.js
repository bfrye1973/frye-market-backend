// Trader View — Engine 3 v8 card (owner Dec 18 14:01, the 8 items). Display only. Synthetic data.
import test from "node:test";
import assert from "node:assert/strict";
import { buildReactionV8, showEngine3V8 } from "../logic/traderView/engine3V8Card.js";

const section = (o) => ({ ...o.extra, ...o, authority: "DISPLAY_ONLY" });
const NOW = Date.UTC(2026, 11, 18, 21, 0);
const rec = (over = {}) => ({ schema: "engine3.v8.record.v1", shadow: true, healthy: true, asOf: new Date(NOW).toISOString(), call: "WAIT",
  reasons: ["NO_SIDE_HAS_TAKEN_THE_MIDLINE"], zone: { low: 7335.25, high: 7373.25, midline: 7354.25, width: 38 }, allowedCalls: ["WAIT"],
  identity: { contract: "ESH7", visitId: "E26V-1" }, lastCompleted10mCloseUtc: new Date(NOW).toISOString(), go: { active: false, lastEnded: null },
  cage: { aiExceptionCalls: ["LONG_HOLDING_ABOVE_ZONE"], engine22: { state: "OK" }, locks: [
    { name: "ENGINE22_COUNT_OK", pass: true, detail: "ok" }, { name: "AT_THE_ZONE", pass: true, detail: "" }, { name: "FRESH_DATA", pass: true, detail: "" },
    { name: "NOT_AGAINST_RUNNING_ACTIVE_MOVE", side: "LONG", pass: true, detail: "UP RUNNING" }, { name: "NOT_AGAINST_RUNNING_ACTIVE_MOVE", side: "SHORT", pass: false, detail: "UP RUNNING" },
    { name: "LOCATION", side: "LONG", pass: false, detail: "" }, { name: "LOCATION", side: "SHORT", pass: false, detail: "" }] },
  facts: { price: 7366.5, engine22: { submicro: { wave: "W5", direction: "UP", nextLevel: { price: 7400 }, invalidation: { price: 7300 } } },
    activeMove: { value: "UP", phase: "RUNNING" }, trend: { ok: true, len: 10, ema: 7349, last1hClose: 7366, side: "ABOVE" },
    zoneRead: { owner: null, negotiating: false, visitStartMs: NOW - 3600e3 }, events: [] }, ...over });
const node = (r) => ({ confluence: { context: { reaction: { engine3V8: r } } } });

test("switch: TRADER_VIEW_ENGINE3=v8 or ?engine3=v8", () => {
  assert.equal(showEngine3V8({ env: {}, query: {} }), false);
  assert.equal(showEngine3V8({ env: { TRADER_VIEW_ENGINE3: "v8" } }), true);
  assert.equal(showEngine3V8({ env: {}, query: { engine3: "v8" } }), true);
});

test("WAIT card: call + why in one line, Engine 22 first, zone, cage checklist with blocked sides, AI vs code", () => {
  const ai = { schema: "engine3.v8.aiCall.v1", asOfMs: NOW, aiCall: "LONG", aiException: "LONG_HOLDING_ABOVE_ZONE", codeCall: "WAIT", agree: false, read: { confidence: "MEDIUM", reason: "buyers holding" } };
  const c = buildReactionV8({ node: node(rec()), section, nowMs: NOW, aiCall: ai });
  assert.equal(c.sourceEngine, "Engine 3 (v8)");
  assert.ok(c.plainEnglish.startsWith("WAIT — nobody has taken the midline yet"));
  assert.equal(c.facts[1].label, "Engine 22");
  assert.ok(c.facts[1].value.includes("Submicro W5 up"));
  assert.ok(c.facts.find((f) => f.label === "AI vs code").value.includes("DISAGREE"));
  const move = c.cage.find((x) => x.lock === "Not against the running move");
  assert.equal(move.blocks, "blocks SHORT");
  assert.equal(c.cage.find((x) => x.lock === "Inside the zone, with room").blocks, "blocks LONG + SHORT");
});

test("GO card shows side, how, start, age and the entry area; missing record = blocked", () => {
  const r = rec({ call: "LONG", entryOk: true, go: { active: true, side: "LONG", how: "CONFIRMATION_10M_EMA", startMs: NOW - 600000, startPrice: 7356, ageMin: 10 }, entryArea: { low: 7335.25, high: 7363.75 } });
  const c = buildReactionV8({ node: node(r), section, nowMs: NOW });
  assert.equal(c.status, "READY");
  assert.ok(c.facts.find((f) => f.label === "GO").value.includes("entry area 7335.25–7363.75"));
  assert.ok(c.plainEnglish.includes("10m turn past the 10 EMA"));
  const w = buildReactionV8({ node: node(rec({ facts: { ...rec().facts, zoneRead: { owner: "SHORT", negotiating: false, lastChecks: { waiting5m: true } } } })), section, nowMs: NOW });
  assert.equal(w.waitingFor, "The next 5m candle to follow through.");
  assert.equal(buildReactionV8({ node: node(null), section, nowMs: NOW }).status, "BLOCKED");
});

test("v8 checklist and Engine 6 names say v8 / v2, not v7; AI reason is wide; closed market is grey", async () => {
  const { checklistV8, relabelPermissionForV8 } = await import("../logic/traderView/engine3V8Card.js");
  const r = rec({ go: { active: true, side: "LONG", how: "TAKE_AND_HOLD", startMs: NOW, startPrice: 7356, ageMin: 0 }, entryOk: true });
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
