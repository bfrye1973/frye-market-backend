// Engine 3 v8 AI caller — prompt, the choice check and the caller with a fake API. No network, synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { choicesOf, buildUserText } from "../logic/engine3/v8/ai/prompt.js";
import { checkCall } from "../logic/engine3/v8/ai/parseCall.js";
import { makeEngine3V8AiCaller, shouldCall } from "../routes/engine3V8Ai.js";

const NOW = Date.UTC(2026, 11, 18, 20, 0);
const RECORD = {
  schema: "engine3.v8.record.v1", asOfMs: NOW, asOf: new Date(NOW).toISOString(), healthy: true, call: "WAIT", reasons: ["NO_SIDE_HAS_TAKEN_THE_MIDLINE"],
  zone: { low: 7335.25, high: 7373.25, midline: 7354.25, width: 38, id: "z" }, allowedCalls: ["WAIT"], identity: { zoneId: "z" },
  cage: { aiExceptionCalls: ["LONG_HOLDING_ABOVE_ZONE"], locks: [{ name: "AT_THE_ZONE", pass: true }, { name: "LOCATION", side: "SHORT", pass: false }] },
  facts: { price: 7374, engine22: { submicro: { wave: "W3", direction: "UP", status: "DEVELOPING", levels: [{ ratio: 1.618, price: 7400 }] } },
    activeMove: { value: "UP", phase: "RUNNING", state: "RUNNING_UP" }, trend: { len: 10, ema: 7349, last30mClose: 7374, side: "ABOVE" },
    zoneRead: { owner: null, negotiating: false, half: "TOP", priceVsMidline: 19.75, arrivedFrom: "BELOW_MIDLINE" },
    last10m: [{ start: "2026-12-18T19:50:00.000Z", open: 7370, high: 7376, low: 7369, close: 7374 }], events: [] },
};

test("choices = the cage's allowed calls + its exception calls (WAIT always)", () => {
  assert.deepEqual(choicesOf(RECORD), ["WAIT", "LONG_HOLDING_ABOVE_ZONE"]);
  assert.deepEqual(choicesOf({}), ["WAIT"]);
});

test("facts text: Engine 22 first, then the zone, then the candles; shows the choices and the code's call", () => {
  const t = buildUserText({ record: RECORD, examples: "Case 003 …" });
  assert.ok(t.indexOf("1) ENGINE 22 SUBMICRO") < t.indexOf("2) THE ZONE"));
  assert.ok(t.indexOf("2) THE ZONE") < t.indexOf("3) LAST COMPLETED 10m CANDLES"));
  assert.ok(t.includes("CHOICES: WAIT, LONG_HOLDING_ABOVE_ZONE"));
  assert.ok(t.includes("THE CODE CALLER SAYS: WAIT"));
  assert.ok(t.includes("Case 003"));
});

test("check: a call outside the choices becomes WAIT (the AI can never break the cage)", () => {
  const ok = checkCall('{"call":"LONG_HOLDING_ABOVE_ZONE","reason":"buyers holding","confidence":"HIGH"}', choicesOf(RECORD));
  assert.equal(ok.status, "OK"); assert.equal(ok.call, "LONG"); assert.equal(ok.exception, "LONG_HOLDING_ABOVE_ZONE");
  const bad = checkCall('{"call":"SHORT","reason":"top of zone"}', choicesOf(RECORD));
  assert.equal(bad.status, "INVALID_CHOICE"); assert.equal(bad.call, "WAIT");
  const junk = checkCall("I think we should buy", choicesOf(RECORD));
  assert.equal(junk.status, "REJECTED"); assert.equal(junk.call, "WAIT");
});

test("shouldCall: only at a zone, healthy, and for this picture moment", () => {
  assert.equal(shouldCall(RECORD, NOW).yes, true);
  assert.equal(shouldCall({ ...RECORD, healthy: false }, NOW).why, "V8_NOT_HEALTHY");
  assert.equal(shouldCall({ ...RECORD, cage: { locks: [{ name: "AT_THE_ZONE", pass: false }] } }, NOW).why, "NOT_AT_A_ZONE");
  assert.equal(shouldCall(RECORD, NOW + 60 * 60000).why, "V8_RECORD_NOT_FROM_THIS_MOMENT");
  assert.equal(shouldCall(null, NOW).why, "NO_V8_RECORD");
});

test("caller: off by default; with a fake API it saves the AI call next to the code's call; caps stop a runaway", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3v8ai-"));
  const off = makeEngine3V8AiCaller({ env: {}, readRecord: () => RECORD });
  assert.equal(await off.onPicture({ pics: { asOfMs: NOW, views: {} } }), null);
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: '{"call":"LONG_HOLDING_ABOVE_ZONE","reason":"Submicro W3 up, buyers hold above the zone top","confidence":"MEDIUM"}' }], usage: { input_tokens: 8000, output_tokens: 1500 }, model: "claude-sonnet-5-5" }) }; };
  const env = { ENGINE3_V8_AI_ENABLED: "yes", ENGINE3_V8_ENABLED: "yes", ANTHROPIC_API_KEY: "test", ENGINE3_V8_DIR: dir, ENGINE3_V8_AI_MAX_PER_DAY: "1" };
  const c = makeEngine3V8AiCaller({ env, fetchImpl, readRecord: () => RECORD, readDocs: () => ({ examples: "", lessons: "" }), log: () => {} });
  const r = await c.onPicture({ pics: { asOfMs: NOW, views: {} } });
  assert.equal(r.aiCall, "LONG");
  assert.equal(r.aiException, "LONG_HOLDING_ABOVE_ZONE");
  assert.equal(r.codeCall, "WAIT");
  assert.equal(r.agree, false);
  assert.equal(r.shadow, true);
  assert.ok(fs.readdirSync(path.join(dir, "ai", "2026-12-18")).length === 1);
  assert.equal(await c.onPicture({ pics: { asOfMs: NOW, views: {} } }), null, "daily cap");
  assert.equal(calls, 1);
});
