// Engine 3 v8 AI caller — prompt, the choice check and the caller with a fake API. No network, synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { choicesOf, buildUserText } from "../logic/engine3/v8/ai/prompt.js";
import { checkCall } from "../logic/engine3/v8/ai/parseCall.js";
import { esMasterFacts, esMasterLines } from "../logic/engine3/v8/ai/esMaster.js";
import { makeEngine3V8AiCaller, shouldCall, readEsMasterRows } from "../routes/engine3V8Ai.js";

const NOW = Date.UTC(2026, 11, 18, 20, 0);
const RECORD = {
  schema: "engine3.v8.record.v1", asOfMs: NOW, asOf: new Date(NOW).toISOString(), healthy: true, call: "WAIT", reasons: ["NO_SIDE_HAS_TAKEN_THE_MIDLINE"],
  zone: { low: 7335.25, high: 7373.25, midline: 7354.25, width: 38, id: "z" }, allowedCalls: ["WAIT"], identity: { zoneId: "z" },
  cage: { aiExceptionCalls: ["LONG_HOLDING_ABOVE_ZONE"], locks: [{ name: "AT_THE_ZONE", pass: true }, { name: "LOCATION", side: "SHORT", pass: false }] },
  facts: { price: 7374, engine22: { submicro: { wave: "W3", direction: "UP", status: "DEVELOPING", levels: [{ ratio: 1.618, price: 7400 }] } },
    activeMove: { value: "UP", phase: "RUNNING", state: "RUNNING_UP" }, trend: { len: 10, ema: 7349, last1hClose: 7374, side: "ABOVE" },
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
  const c = makeEngine3V8AiCaller({ env, fetchImpl, readRecord: () => RECORD, readDocs: () => ({ examples: "", lessons: "" }), log: () => {}, readEsMaster: async () => [], esMasterRetryMs: 1 });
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

// ---------- ES Master (owner Dec 21 19:39) ----------
const T = (iso) => Date.parse(iso) / 1000;
/** one reading every 10 minutes from a to b (inclusive), moving in a straight line */
const line = (a, b, from, to) => { const out = [], s = T(a), e = T(b); for (let t = s; t <= e; t += 600) out.push({ time: t, master: from + (to - from) * (t - s) / Math.max(600, e - s) }); return out; };
const ROWS = [...line("2026-12-16T23:00:00Z", "2026-12-17T22:00:00Z", 60, 80), ...line("2026-12-17T23:00:00Z", "2026-12-18T22:00:00Z", 78, 74), ...line("2026-12-20T23:00:00Z", "2026-12-21T22:00:00Z", 75, 66), ...line("2026-12-21T23:00:00Z", "2026-12-22T02:40:00Z", 66, 58)];

test("ES Master facts: sessions, where it came from, and no reading from the future", () => {
  const at = Date.parse("2026-12-22T02:41:00Z"), f = esMasterFacts(ROWS, at);
  assert.equal(f.now, 58);
  assert.deepEqual(f.sessions.map((s) => s.session), ["Thu Dec 17", "Fri Dec 18", "Mon Dec 21", "Tue Dec 22"], "the 15:00 AZ reading belongs to the session that ended; no Saturday session");
  assert.deepEqual(f.sessions.map((s) => s.high), [80, 78, 75, 66]);
  assert.ok(f.hourAgo > f.now && f.sixHoursAgo > f.hourAgo);
  assert.ok(f.shareIn50to61Last6h > 0 && f.shareIn50to61Last6h < 100);
  assert.deepEqual(esMasterFacts([...ROWS, { time: T("2026-12-22T02:50:00Z"), master: 10 }], at), f, "a later reading changes nothing");
  const text = esMasterLines(f).join(" ");
  assert.match(text, /^ES Master 58\.0; 1 hour ago/);
  assert.match(text, /Thu Dec 17 high 80\.0, low 60\.0, ended 80\.0; .*Tue Dec 22 high 66\.0, low 58\.0, now 58\.0\./);
  assert.equal(esMasterFacts(line("2026-12-21T18:00:00Z", "2026-12-22T02:40:00Z", 61, 61), at).shareIn50to61Last6h, 100);
  assert.equal(esMasterFacts(line("2026-12-21T18:00:00Z", "2026-12-22T02:40:00Z", 62, 62), at).shareIn50to61Last6h, 0);
});

test("ES Master look backs: the right reading, and n/a across the weekend instead of Friday's", () => {
  const up = Array.from({ length: 60 }, (_, i) => ({ time: T("2026-12-22T02:40:00Z") - i * 600, master: 100 - i }));
  const f = esMasterFacts(up, Date.parse("2026-12-22T02:41:00Z"));
  assert.deepEqual([f.now, f.hourAgo, f.sixHoursAgo], [100, 94, 64]);
  const sunday = esMasterFacts(ROWS.filter((r) => r.time <= T("2026-12-20T23:10:00Z")), Date.parse("2026-12-20T23:12:00Z"));
  assert.deepEqual([sunday.hourAgo, sunday.sixHoursAgo], [null, null]);
  assert.match(esMasterLines(sunday)[0], /1 hour ago n\/a, 6 hours ago n\/a/);
  // the share: exactly the last 36 readings, 50 counts and 49.9 does not
  const share = (m) => esMasterFacts(up.map((r, i) => ({ ...r, master: i < 36 ? m : 55 })), Date.parse("2026-12-22T02:41:00Z")).shareIn50to61Last6h;
  assert.deepEqual([share(50), share(49.9), share(70)], [100, 0, 0]);
});

test("ES Master: old, empty or broken readings are said to be not read, never guessed", () => {
  const last = ROWS.at(-1).time * 1000;
  assert.ok(esMasterFacts(ROWS, last + 30 * 60000));
  for (const f of [esMasterFacts(ROWS, last + 31 * 60000), esMasterFacts([], last), esMasterFacts(null, last), esMasterFacts([{ time: "x", master: null }], last)]) {
    assert.equal(f, null);
    assert.deepEqual(esMasterLines(f), ["ES Master: not read right now."]);
  }
});

test("caller: the bot gets ES Master and the owner's lesson, it is saved with the call, and a failed read never stops the call", async () => {
  const mk = (readEsMaster) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3v8ai-")); let body = null;
    const fetchImpl = async (u, o) => { body = String(o.body); return { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: '{"call":"WAIT","reason":"x"}' }], usage: { input_tokens: 1, output_tokens: 1 }, model: "m" }) }; };
    const c = makeEngine3V8AiCaller({ env: { ENGINE3_V8_AI_ENABLED: "yes", ENGINE3_V8_ENABLED: "yes", ANTHROPIC_API_KEY: "test", ENGINE3_V8_DIR: dir }, fetchImpl, readRecord: () => RECORD, log: () => {}, readEsMaster, esMasterRetryMs: 1 });
    return { go: () => c.onPicture({ pics: { asOfMs: NOW, views: {} } }), body: () => body }; };
  const a = mk(async () => ROWS), r = await a.go();
  assert.equal(r.esMaster.sessions.at(-1).session, "Fri Dec 18", "read at the record's time, not later");
  assert.match(a.body(), /ES Master 7\d\.\d; 1 hour ago/);
  assert.match(a.body(), /GETTING HEAVY/);
  assert.match(a.body(), /never a reason by itself to trade or to refuse a trade/);
  const b = mk(async () => { throw new Error("down"); }), q = await b.go();
  assert.equal(q.aiCall, "WAIT"); assert.equal(q.esMaster, null);
  assert.match(b.body(), /ES Master: not read right now/);
});

test("caller: a first answer that is too old is asked once more, never more than twice", async () => {
  for (const [good, want] of [[2, 2], [99, 2], [1, 1]]) {
    let n = 0; const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3v8ai-"));
    const c = makeEngine3V8AiCaller({ env: { ENGINE3_V8_AI_ENABLED: "yes", ENGINE3_V8_ENABLED: "yes", ANTHROPIC_API_KEY: "test", ENGINE3_V8_DIR: dir }, readRecord: () => RECORD, log: () => {}, esMasterRetryMs: 1,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: '{"call":"WAIT","reason":"x"}' }], usage: { input_tokens: 1, output_tokens: 1 }, model: "m" }) }), readEsMaster: async () => (++n >= good ? ROWS : []) });
    const r = await c.onPicture({ pics: { asOfMs: NOW, views: {} } });
    assert.equal(n, want); assert.equal(!!r.esMaster, good <= 2); assert.equal(r.aiCall, "WAIT");
  }
});

test("the readings come from our own history route; an error or a building answer is an empty list", async () => {
  let url = null;
  const ok = await readEsMasterRows({ env: { PORT: "1234" }, nowMs: NOW, fetchImpl: async (u) => { url = u; return { ok: true, json: async () => ({ rows: [{ time: 1, master: 2 }] }) }; } });
  assert.equal(url, "http://127.0.0.1:1234/api/v1/futures/es-master-history?from=2026-12-12T20:00:00.000Z");
  assert.equal(ok.length, 1);
  assert.deepEqual(await readEsMasterRows({ env: {}, fetchImpl: async () => ({ ok: true, json: async () => ({ ok: false, error: "BUILDING" }) }) }), []);
  assert.deepEqual(await readEsMasterRows({ env: {}, fetchImpl: async () => ({ ok: false }) }), []);
  assert.deepEqual(await readEsMasterRows({ env: {}, timeoutMs: 20, fetchImpl: (u, o) => new Promise((_, no) => o.signal.addEventListener("abort", () => no(new Error("abort")))) }), [], "slow = not read");
});
