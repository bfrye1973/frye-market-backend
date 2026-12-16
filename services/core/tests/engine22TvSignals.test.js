// Engine 22 TradingView ABC Model webhook (owner 12/16): token check, store, read, limits. Synthetic messages only (made-up prices).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import {tokenOk, normalizeSignal, appendSignal, readSignals, makeRateLimiter} from "../logic/engine22/tvSignals/tvSignalsStoreV1.js";

const TOKEN = "test-token-0123456789abcdef";

test("token: closed without a configured token; wrong token refused; right token accepted", () => {
  assert.equal(tokenOk("anything", undefined), false);
  assert.equal(tokenOk("short", "short"), false);
  assert.equal(tokenOk("wrong-token-0123456789", TOKEN), false);
  assert.equal(tokenOk(TOKEN, TOKEN), true);
});

test("normalize: text kept, JSON parsed, fields read only when present, long text trimmed, evidence only", () => {
  const t = normalizeSignal("Bullish ABC — Entry: MB Triggered", Date.parse("2099-01-02T03:04:05Z"));
  assert.deepEqual([t.message, t.parsed, t.price, t.receivedAtUtc, t.noExecution], ["Bullish ABC — Entry: MB Triggered", null, null, "2099-01-02T03:04:05.000Z", true]);
  const j = normalizeSignal(JSON.stringify({ticker: "ES1!", price: "1234.5", pattern: "Bullish ABC"}));
  assert.deepEqual([j.ticker, j.price, j.parsed.pattern], ["ES1!", 1234.5, "Bullish ABC"]);
  const o = normalizeSignal({symbol: "ES1!", close: 1000.25});
  assert.deepEqual([o.ticker, o.price], ["ES1!", 1000.25]);
  const long = normalizeSignal("x".repeat(5000));
  assert.deepEqual([long.message.length, long.truncated], [4000, true]);
});

test("store: append then read, since filter, limit", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tvsig-")), f = path.join(dir, "s.jsonl");
  for (let i = 0; i < 5; i++) appendSignal(normalizeSignal(`m${i}`, Date.parse(`2099-01-01T00:0${i}:00Z`)), f);
  assert.deepEqual(readSignals({filePath: f}).map(s => s.message), ["m0", "m1", "m2", "m3", "m4"]);
  assert.deepEqual(readSignals({filePath: f, since: "2099-01-01T00:02:00Z"}).map(s => s.message), ["m3", "m4"]);
  assert.deepEqual(readSignals({filePath: f, limit: 2}).map(s => s.message), ["m3", "m4"]);
  assert.deepEqual(readSignals({filePath: path.join(dir, "none.jsonl")}), []);
});

test("rate limit: 60 a minute, then refused until the next minute", () => {
  const allow = makeRateLimiter(3);
  assert.deepEqual([allow(0), allow(1), allow(2), allow(3), allow(60001)], [true, true, true, false, true]);
});

test("route: webhook off without the env var; wrong token 404; right token stores; GET lists without the token", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tvsig-route-"));
  process.env.TV_SIGNALS_PATH = path.join(dir, "r.jsonl");
  const saved = process.env.TV_WEBHOOK_TOKEN; delete process.env.TV_WEBHOOK_TOKEN;
  const {default: router} = await import(`../routes/engine22TvSignals.js?t=${Date.now()}`);
  const app = express(); app.use(express.json()); app.use("/s", router);
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}/s`;
  try {
    assert.equal((await fetch(`${base}/${TOKEN}`, {method: "POST", body: "x"})).status, 503);
    process.env.TV_WEBHOOK_TOKEN = TOKEN;
    assert.equal((await fetch(`${base}/wrong-token-0123456789`, {method: "POST", body: "x"})).status, 404);
    const ok = await fetch(`${base}/${TOKEN}`, {method: "POST", headers: {"content-type": "text/plain"}, body: "Bullish ABC — Entry: MB Triggered"});
    assert.equal(ok.status, 200);
    const okJson = await fetch(`${base}/${TOKEN}`, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({ticker: "ES1!", price: 1111})});
    assert.equal(okJson.status, 200);
    const g = await (await fetch(base)).json();
    assert.deepEqual([g.count, g.events[0].message, g.events[1].price, g.webhookOn], [2, "Bullish ABC — Entry: MB Triggered", 1111, true]);
    assert.ok(!JSON.stringify(g).includes(TOKEN));
  } finally { srv.close(); if (saved === undefined) delete process.env.TV_WEBHOOK_TOKEN; else process.env.TV_WEBHOOK_TOKEN = saved; }
});
