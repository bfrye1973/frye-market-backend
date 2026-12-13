// Engine 3 CHART READER — shadow AI read. The Claude API is replaced by a stand-in: no network, no cost.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkRead, extractJson, factPrices } from "../logic/engine3/chartReader/parseRead.js";
import { buildUserText, SYSTEM_PROMPT, trimDoc } from "../logic/engine3/chartReader/prompt.js";
import { makeChartReader, costUsd, chartReaderEnabled } from "../routes/engine3ChartReader.js";
import { startEngine3PictureJob } from "../routes/engine3Picture.js";

const MIN = 60000, T0 = Date.UTC(2026, 11, 10, 14, 0);
const good = {
  control: "SELLERS", controlWhy: "Lower highs all morning and three red 10m candles.", lastHour: "A down staircase into the 7106 midline; bounces shrinking.",
  bigPicture: "Down 170 from the open; 7186–7226 sliced through; market health 32.", agreeWithCode: false,
  disagreeWhy: "Code says buyers hold by acceptance, but those closes came on the way down.", changeMyMind: "A 10m close back above 7130.",
  watchNext: "Whether the next 10m candle closes below 7106.", numbersUsed: [7106, 7130, 7186, 7226],
};

test("checkRead: a good read passes and flags the conflict with the code reader", () => {
  const r = checkRead(JSON.stringify(good), { factsText: "zone 7,082–7,130 midline 7,106; 7,186–7,226", lo: 7080, hi: 7310, codeHolder: "BUYERS" });
  assert.equal(r.ok, true);
  assert.equal(r.status, "OK");
  assert.deepEqual(r.conflict, { conflict: true, ai: "SELLERS", code: "BUYERS" });
});

test("checkRead: trade-call wording is rejected; 'buyers' / 'sellers' are fine", () => {
  for (const bad of ["Go short here.", "You should sell now.", "Enter a long at 7106.", "Exit the long.", "Take the trade."]) {
    const r = checkRead(JSON.stringify({ ...good, watchNext: bad }), { codeHolder: "SELLERS" });
    assert.equal(r.status, "REJECTED", bad);
    assert.ok(r.reasons.includes("TRADE_CALL_WORDING"), bad);
  }
  assert.equal(checkRead(JSON.stringify(good), { factsText: "7106 7130 7186 7226" }).ok, true);
});

test("checkRead: invented numbers are flagged; missing fields / not JSON are rejected; 'chop' is flagged", () => {
  const inv = checkRead(JSON.stringify({ ...good, changeMyMind: "A close above 7555." }), { factsText: "7106 7130 7186 7226", lo: 7080, hi: 7310 });
  assert.equal(inv.status, "OK_WITH_FLAGS");
  assert.deepEqual(inv.unsupportedNumbers, [7555]);
  assert.equal(checkRead("I think sellers.", {}).reasons[0], "NOT_JSON");
  const miss = { ...good }; delete miss.changeMyMind;
  assert.equal(checkRead(JSON.stringify(miss), {}).status, "REJECTED");
  assert.ok(checkRead(JSON.stringify({ ...good, lastHour: "choppy" }), { factsText: "7106 7130 7186 7226" }).reasons.includes("USED_CHOP"));
  assert.deepEqual(extractJson('here: {"a":1} done'), { a: 1 });
  assert.deepEqual(factPrices("7,136.5 and 7106"), [7136.5, 7106]);
});

test("prompt: system rules say describe only; facts include reader, context, command center", () => {
  assert.match(SYSTEM_PROMPT, /never say buy, sell, long, short/i);
  assert.match(SYSTEM_PROMPT, /Never use the word "chop"/);
  const t = buildUserText({ meta: { asOf: "x", price: 7114.75, zone: { low: 7082, high: 7130, midline: 7106 }, reader: { midline: { holder: { side: "BUYERS", how: "ACCEPTANCE" } } }, story: { reader: ["r1"], context: ["c1"], market: ["m1"] } }, examples: "| 1 | Dec 10 |" });
  for (const s of ["r1", "c1", "m1", "BUYERS (ACCEPTANCE)", "EXAMPLES", "7082–7130"]) assert.ok(t.includes(s), s);
  assert.equal(trimDoc("# Title\n\n(none yet)\n- a"), "- a");
});

test("cost and switch: Sonnet 7000 in / 600 out ≈ 2¢; OFF by default", () => {
  assert.ok(Math.abs(costUsd("claude-sonnet-5-5", { input_tokens: 7000, output_tokens: 600 }) - 0.02) < 0.0001);
  assert.equal(chartReaderEnabled({}), false);
  assert.equal(chartReaderEnabled({ ENGINE3_CHART_READER_ENABLED: "yes" }), true);
});

function legs(spec) { const out = []; for (const [a, b, n] of spec) for (let i = 0; i < n; i += 1) out.push(a + ((b - a) * i) / n); return out; }
function fakePictureDeps() {
  const p = legs([[7270, 7180, 100], [7180, 7200, 50], [7200, 7110, 150]]);
  const b1 = p.map((x, i) => ({ time: (T0 + i * MIN) / 1000, open: x, high: x + 0.5, low: x - 0.5, close: x, volume: 100 }));
  return { fetchBars: async (tf) => (tf === "1m" ? b1 : []), readZones: () => ({ negotiatedZones: [{ lo: 7082, hi: 7130, mid: 7106 }] }), readE18: async () => null, fetchMarket: async () => null };
}

test("end to end (stand-in API): picture job -> Chart Reader reads 3 pictures, saves the read, never blocks the picture", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3cr-"));
  const env = { ENGINE3_PICTURE_ENABLED: "yes", ENGINE3_PICTURE_DIR: dir, ENGINE3_CHART_READER_ENABLED: "yes", ANTHROPIC_API_KEY: "test-key-not-real" };
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url, body, headers: opts.headers });
    return { ok: true, json: async () => ({ model: body.model, content: [{ type: "text", text: JSON.stringify(good) }], usage: { input_tokens: 7000, output_tokens: 600 } }) };
  };
  const reader = makeChartReader({ env, fetchImpl, now: () => T0 + 300 * MIN, log: () => {}, readDocs: () => ({ examples: "", lessons: "" }) });
  let done;
  const finished = new Promise((r) => { done = r; });
  const job = startEngine3PictureJob({ env, deps: fakePictureDeps(), now: () => T0 + 300 * MIN + 50000, everyMs: 1e9, log: () => {}, onBuilt: async (m) => done(await reader.onPicture(m)) });
  const m = await job.tickOnce();
  assert.ok(m);
  const rec = await finished;
  job.stop();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(calls[0].body.model, "claude-sonnet-5-5");
  assert.deepEqual(calls[0].body.output_config, { effort: "high" });
  assert.ok(calls[0].body.max_tokens >= 16000);
  assert.equal(calls[0].body.messages[0].content.filter((c) => c.type === "image").length, 3);
  assert.equal(rec.status, "OK");
  assert.equal(rec.shadow, true);
  assert.equal(rec.changesTrading, false);
  assert.equal(rec.usd, 0.02);
  const day = fs.readdirSync(dir)[0];
  assert.ok(fs.readdirSync(path.join(dir, day)).includes("1200_read.json"));
});

test("fails safe: no key, switch off, API error or budget cap = no read and no throw", async () => {
  const base = { ENGINE3_CHART_READER_ENABLED: "yes", ANTHROPIC_API_KEY: "k", ENGINE3_PICTURE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "e3cr-")) };
  const fakeM = { pics: { asOfMs: T0, price: 7100, views: {}, context: { story: [] }, market: null, candlesCount: {} }, reader: null, zone: null };
  assert.equal(await makeChartReader({ env: { ...base, ANTHROPIC_API_KEY: "" }, log: () => {} }).onPicture(fakeM), null);
  assert.equal(await makeChartReader({ env: { ...base, ENGINE3_CHART_READER_ENABLED: "" }, log: () => {} }).onPicture(fakeM), null);
  const err = makeChartReader({ env: base, log: () => {}, fetchImpl: async () => ({ ok: false, status: 529, json: async () => ({ error: { type: "overloaded_error" } }) }), readDocs: () => ({}) });
  assert.equal(await err.onPicture(fakeM), null);
  assert.match(err.status().lastError, /ANTHROPIC_HTTP_529/);
  let n = 0;
  const capped = makeChartReader({ env: { ...base, ENGINE3_CHART_READER_MAX_PER_DAY: "1" }, log: () => {}, readDocs: () => ({}), fetchImpl: async () => { n += 1; return { ok: true, json: async () => ({ content: [{ type: "text", text: JSON.stringify(good) }], usage: {} }) }; } });
  await capped.onPicture(fakeM, { save: false });
  assert.equal(await capped.onPicture(fakeM, { save: false }), null);
  assert.equal(n, 1);
  assert.equal(capped.status().skippedBudget, 1);
});

test("an empty answer (all tokens spent thinking) is rejected with a clear reason", async () => {
  const env = { ENGINE3_CHART_READER_ENABLED: "yes", ANTHROPIC_API_KEY: "k", ENGINE3_PICTURE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "e3cr-")) };
  const fakeM = { pics: { asOfMs: T0, price: 7100, views: {}, context: { story: [] }, market: null, candlesCount: {} }, reader: null, zone: null };
  const r = makeChartReader({ env, log: () => {}, readDocs: () => ({}), fetchImpl: async () => ({ ok: true, json: async () => ({ content: [{ type: "thinking", thinking: "..." }], stop_reason: "max_tokens", usage: { output_tokens: 16000 } }) }) });
  const rec = await r.onPicture(fakeM, { save: false });
  assert.equal(rec.status, "REJECTED");
  assert.deepEqual(rec.reasons, ["NO_ANSWER_RAN_OUT_OF_TOKENS"]);
});
