// Engine 29 CHART READER AI (#914) — shadow read of Engine 3's pictures + Engine 29's own cards.
// The Claude API is a stand-in (no network, no cost). Synthetic fixtures only: the Dec 16 overnight box (case #3) is copied
// in shape only (made-up bars inside a 6,990–7,015 box after a rise from 6,935), never real data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkEngine29Read, hasTradeWords } from "../logic/engine29/chartReader/parseRead.js";
import { SYSTEM_PROMPT, buildUserText, factLines } from "../logic/engine29/chartReader/prompt.js";
import { chartReaderFacts, rangeFromOutput } from "../logic/engine29/chartReader/facts.js";
import { engine29ChartReaderEnabled, engine29ChartReaderSettings } from "../logic/engine29/chartReader/settings.js";
import { buildChartReaderCardView, attachChartReaderToOutput, CHART_READER_STALE_AFTER_MS } from "../logic/engine29/chartReader/cardView.js";
import { makeEngine29ChartReader, makeEngine29ChartReaderRouter, engine29ReadDue } from "../routes/engine29ChartReader.js";
import { startEngine3PictureJob } from "../routes/engine3Picture.js";

const MIN = 60000;
const CLOSE = Date.UTC(2026, 11, 16, 14, 0); // Wed Dec 16 2026 07:00 AZ (a :00 close before the regular session)
const iso = (ms) => new Date(ms).toISOString();

// ---------- synthetic Engine 29 output (case #3 shape) ----------
function fixtureOutput({ builtMs = CLOSE + 30000, range = undefined } = {}) {
  const c = "ESH7";
  const out = {
    timestamp: iso(builtMs),
    marketCharacter: {
      vnext: {
        shadowOnly: true,
        cards: {
          activeMove: {
            schema: "engine29.vnext.activeMove.v1", state: "UP", stale: false, contract: c,
            freshness: { lastFinished30mBarTime: iso(CLOSE - 30 * MIN), lastFinishedPriceBarTime: iso(CLOSE - 5 * MIN) },
            move: { startPrice: 6935, startBarTime: iso(Date.UTC(2026, 11, 16, 1, 0)), bestPrice: 7017.75, bestBarTime: iso(Date.UTC(2026, 11, 16, 4, 0)),
              points: { startToBest: 82.75, startToLatest: 70 } },
          },
          liveTenMinute: { schema: "engine29.vnext.cards.liveTenMinute.v1", state: "IMPULSE", direction: "UP", relationToActiveMove: "WITH_ACTIVE_MOVE",
            lastFinished10mBarTime: iso(CLOSE - 10 * MIN) },
          squeeze: { schema: "engine29.vnext.squeeze.v1", state: "NONE", contract: c, freshness: { lastFinishedBarTime: iso(CLOSE - 5 * MIN) } },
          levelsTraps: { schema: "engine29.vnext.levelsTraps.v1", contract: c, freshness: { lastFinishedBarTime: iso(CLOSE - 5 * MIN) }, warnings: { active: [] },
            recentEvents: [
              { type: "SELLERS_TRAPPED", state: "CONFIRMED", level: 6990, close: 6994, barTime: iso(CLOSE - 45 * MIN), barCloseTime: iso(CLOSE - 40 * MIN) },
              { type: "BUYERS_TRAPPED", state: "CANCELLED", level: 7015, close: 7012, barTime: iso(CLOSE - 30 * MIN), barCloseTime: iso(CLOSE - 25 * MIN) },
              { type: "BUYERS_TRAPPED", state: "POSSIBLE", level: 7016, close: 7013, barTime: iso(CLOSE), barCloseTime: iso(CLOSE + 5 * MIN) }, // after the close: dropped
            ] },
          oneHour: { schema: "engine29.vnext.oneHour.v1", contract: c, freshness: { lastFinishedBarTime: iso(CLOSE - 60 * MIN), stale: false },
            control: "BUYERS", controlBasis: "STRUCTURE_ONLY", summary: "Buyers: higher highs and higher lows", lastSwingHigh: { price: 7017.75 }, lastSwingLow: { price: 6935 } },
        },
      },
    },
  };
  if (range !== undefined) out.marketCharacter.vnext.range = range;
  return out;
}

const rangingRead = {
  trend: "RANGING", range: { high: 7015, low: 6990, since: "21:00" }, move: "TIRING",
  lastHour: "Sideways inside 6990–7015; small overlapping candles, no new high since 7017.75.",
  agreeWithCards: {
    activeMove: { agree: "NO", why: "The card still shows an UP move of 82.75 but price has been boxed for hours." },
    live10m: { agree: "NO", why: "A 10-point wiggle inside the box is not an impulse." },
    oneHour: { agree: "YES", why: "Higher lows on the 1h since 6935." },
  },
  changeMyMind: "A 10m close outside 6990–7015.", numbersUsed: [6990, 7015, 7017.75, 6935, 82.75],
};

// ---------- checks ----------
test("check: a good read passes; trade words are rejected; descriptive words are fine", () => {
  const facts = factLines(chartReaderFacts({ output: fixtureOutput(), asOfMs: CLOSE, nowMs: CLOSE + MIN })).join("\n");
  const ok = checkEngine29Read(JSON.stringify(rangingRead), { factsText: facts, pictureNumbers: [6930, 7020] });
  assert.equal(ok.status, "OK", ok.reasons.join());
  for (const bad of ["Buy the dip at 6990.", "Go long above 7015.", "Sell the rip.", "Shorts are fine here.", "GO now.", "Put a stop loss at 6985."]) {
    const r = checkEngine29Read(JSON.stringify({ ...rangingRead, lastHour: bad }), { factsText: facts });
    assert.equal(r.status, "REJECTED", bad);
    assert.ok(r.reasons.includes("TRADE_CALL_WORDING"), bad);
  }
  for (const fine of ["Buyers stepped in at 6990; sellers capped 7015.", "Short covering lifted price; a long upper wick at 7015.", "Heavy selling, then buying."]) {
    assert.equal(hasTradeWords(fine), false, fine);
  }
});

test("check: bad values rejected; invented numbers flagged; RANGING needs a box", () => {
  const base = { factsText: "6990 7015 7017.75 6935", pictureNumbers: [6930, 7020] };
  assert.equal(checkEngine29Read("sideways", base).reasons[0], "NOT_JSON");
  assert.ok(checkEngine29Read(JSON.stringify({ ...rangingRead, trend: "SIDEWAYS" }), base).reasons.includes("BAD_TREND"));
  assert.ok(checkEngine29Read(JSON.stringify({ ...rangingRead, move: "STRONG" }), base).reasons.includes("BAD_MOVE"));
  assert.ok(checkEngine29Read(JSON.stringify({ ...rangingRead, range: { high: 6990, low: 7015 } }), base).reasons.includes("BAD_RANGE"));
  assert.ok(checkEngine29Read(JSON.stringify({ ...rangingRead, agreeWithCards: { ...rangingRead.agreeWithCards, oneHour: { agree: "MAYBE" } } }), base).reasons.includes("BAD_AGREE_oneHour"));
  const miss = { ...rangingRead }; delete miss.changeMyMind;
  assert.equal(checkEngine29Read(JSON.stringify(miss), base).status, "REJECTED");
  const inv = checkEngine29Read(JSON.stringify({ ...rangingRead, changeMyMind: "A 10m close above 7155." }), base);
  assert.equal(inv.status, "OK_WITH_FLAGS");
  assert.deepEqual(inv.unsupportedNumbers, [7155]);
  const nobox = checkEngine29Read(JSON.stringify({ ...rangingRead, range: null }), base);
  assert.equal(nobox.status, "OK_WITH_FLAGS");
  assert.ok(nobox.reasons.includes("RANGING_WITHOUT_BOX"));
});

// ---------- facts ----------
test("facts: Engine 29's own cards at the close, no lookahead; range detector optional until #913", () => {
  const f = chartReaderFacts({ output: fixtureOutput(), asOfMs: CLOSE, nowMs: CLOSE + MIN });
  assert.equal(f.freshness.status, "OK");
  assert.equal(f.activeMove.value, "UP");
  assert.equal(f.activeMove.startPrice, 6935);
  assert.equal(f.activeMove.pointsStartToBest, 82.75);
  assert.equal(f.live10m.cardState, "IMPULSE");
  assert.equal(f.oneHour.value, "BUYERS");
  assert.equal(f.oneHour.swings.lastHigh, 7017.75);
  assert.deepEqual(f.traps.map((t) => t.type), ["SELLERS_TRAPPED"]); // CANCELLED and after-the-close traps dropped
  assert.equal(f.range, null);
  const lines = factLines(f).join("\n");
  for (const s of ["UP — start 6935", "best 7017.75", "IMPULSE", "BUYERS", "SELLERS_TRAPPED at 6990", "Range detector (code): not available yet"]) assert.ok(lines.includes(s), s);
  // #913 range, when published
  const withRange = chartReaderFacts({ output: fixtureOutput({ range: { state: "RANGING", high: 7015, low: 6990, since: iso(CLOSE - 600 * MIN), bars: 20 } }), asOfMs: CLOSE, nowMs: CLOSE + MIN });
  assert.deepEqual([withRange.range.state, withRange.range.low, withRange.range.high], ["RANGING", 6990, 7015]);
  assert.equal(rangeFromOutput(fixtureOutput({ range: { state: "RANGING", high: 1, low: 0, since: iso(CLOSE + MIN) } }), CLOSE), null); // from the future
  // missing / stale output = UNKNOWN, never a guess
  const none = chartReaderFacts({ output: null, asOfMs: CLOSE, nowMs: CLOSE + MIN });
  assert.equal(none.activeMove.value, "UNKNOWN");
  const stale = chartReaderFacts({ output: fixtureOutput({ builtMs: CLOSE - 30 * MIN }), asOfMs: CLOSE, nowMs: CLOSE + MIN });
  assert.equal(stale.freshness.status, "STALE");
});

test("prompt: describe only, the JSON fields, facts without examples for the number check", () => {
  assert.match(SYSTEM_PROMPT, /Never write the words buy, sell, long, short, GO/);
  for (const k of ["TRENDING_UP", "RANGING", "FADING", "agreeWithCards", "changeMyMind"]) assert.ok(SYSTEM_PROMPT.includes(k), k);
  const t = buildUserText({ asOfIso: iso(CLOSE), price: 7004.5, lines: ["a"], examples: "| 3 | Dec 16 |", lessons: "1. box" });
  for (const s of ["07:00 AZ", "7004.5", "- a", "EXAMPLES", "LESSONS"]) assert.ok(t.includes(s), s);
});

// ---------- schedule + settings ----------
test("schedule: every 10m close in the regular session; only :00 / :30 otherwise; never when Globex is closed", () => {
  assert.equal(engine29ReadDue(Date.UTC(2026, 11, 16, 16, 10)).due, true); // Wed 09:10 AZ
  assert.equal(engine29ReadDue(Date.UTC(2026, 11, 16, 9, 10)).due, false); // Wed 02:10 AZ
  assert.equal(engine29ReadDue(Date.UTC(2026, 11, 16, 9, 30)).due, true); // Wed 02:30 AZ
  assert.equal(engine29ReadDue(Date.UTC(2026, 11, 19, 18, 0)).why, "GLOBEX_CLOSED"); // Saturday
});

test("settings: switch OFF by default; $5 cap; model / effort default to Engine 3's Chart Reader", () => {
  assert.equal(engine29ChartReaderEnabled({}), false);
  assert.equal(engine29ChartReaderEnabled({ ENGINE29_CHART_READER_ENABLED: "yes" }), true);
  const d = engine29ChartReaderSettings({});
  assert.deepEqual([d.maxUsdPerDay, d.maxPerDay, d.model, d.effort, d.delayMs, d.offHoursEveryMin], [5, 100, "claude-sonnet-5-5", "high", 60000, 30]);
  const e3 = engine29ChartReaderSettings({ ENGINE3_CHART_READER_MODEL: "claude-opus-5-5", ENGINE3_CHART_READER_EFFORT: "medium" });
  assert.deepEqual([e3.model, e3.effort], ["claude-opus-5-5", "medium"]);
  const own = engine29ChartReaderSettings({ ENGINE3_CHART_READER_MODEL: "claude-opus-5-5", ENGINE29_CHART_READER_MODEL: "claude-haiku-5-5" });
  assert.equal(own.model, "claude-haiku-5-5");
});

// ---------- end to end with Engine 3's picture job (stand-in API) ----------
function legs(spec) { const out = []; for (const [a, b, n] of spec) for (let i = 0; i < n; i += 1) out.push(a + ((b - a) * i) / n); return out; }
function fakePictureDeps() {
  const T0 = CLOSE - 300 * MIN;
  const p = legs([[6935, 7015, 60], [7015, 6992, 60], [6992, 7012, 60], [7012, 6994, 60], [6994, 7006, 60]]);
  const b1 = p.map((x, i) => ({ time: (T0 + i * MIN) / 1000, open: x, high: x + 0.5, low: x - 0.5, close: x, volume: 100 }));
  return { fetchBars: async (tf) => (tf === "1m" ? b1 : []), readZones: () => ({ negotiatedZones: [] }), readE18: async () => null, fetchMarket: async () => null };
}
function standIn(read = rangingRead) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url, body });
    return { ok: true, json: async () => ({ model: body.model, content: [{ type: "text", text: JSON.stringify(read) }], usage: { input_tokens: 9000, output_tokens: 3000 } }) };
  };
  return { calls, fetchImpl };
}
async function pictureMoment(env) {
  const job = startEngine3PictureJob({ env, deps: fakePictureDeps(), now: () => CLOSE + 50000, everyMs: 1e9, log: () => {} });
  const m = await job.tickOnce();
  job.stop();
  return m;
}
function envFor() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e29cr-"));
  return { ENGINE3_PICTURE_ENABLED: "yes", ENGINE3_PICTURE_DIR: path.join(root, "e3"), ENGINE29_CHART_READER_ENABLED: "yes",
    ENGINE29_CHART_READER_DIR: path.join(root, "e29"), ANTHROPIC_API_KEY: "test-key-not-real" };
}

test("end to end: waits until close + 60 s, reads Engine 3's 3 pictures + Engine 29 facts, saves HHMM.json + latest.json", async () => {
  const env = envFor();
  const m = await pictureMoment(env);
  const e3Files = fs.readdirSync(path.join(env.ENGINE3_PICTURE_DIR, "2026-12-16")).sort();
  const { calls, fetchImpl } = standIn();
  const slept = [];
  const reader = makeEngine29ChartReader({ env, fetchImpl, now: () => CLOSE + 50000, log: () => {}, sleep: async (ms) => { slept.push(ms); },
    readOutput: () => fixtureOutput(), readDocs: () => ({ examples: "| 3 | box 6,990–7,015 |", lessons: "" }), send: async () => {} });
  const rec = await reader.onPicture(m);
  assert.deepEqual(slept, [10000]); // close + 60 s
  assert.equal(calls.length, 1);
  const msg = calls[0].body.messages[0].content;
  assert.equal(msg.filter((c) => c.type === "image").length, 3);
  const text = msg.find((c) => c.type === "text").text;
  for (const s of ["ES Active Move card: UP", "IMPULSE", "EXAMPLES"]) assert.ok(text.includes(s), s);
  assert.equal(calls[0].body.model, "claude-sonnet-5-5");
  assert.deepEqual(calls[0].body.output_config, { effort: "high" });
  assert.equal(rec.status, "OK", rec.reasons.join());
  assert.equal(rec.schedule, "OFF_HOURS_HALF_HOUR");
  assert.equal(rec.picturesReusedFromDisk, 3);
  assert.deepEqual(rec.cardsAtRead, { activeMove: "UP", live10m: "IMPULSE", oneHour: "BUYERS" });
  assert.equal(rec.usd, 0.048); // 9000 in / 3000 out at Sonnet prices
  assert.deepEqual([rec.shadow, rec.noVote, rec.changesTrading], [true, true, false]);
  assert.ok(fs.existsSync(path.join(env.ENGINE29_CHART_READER_DIR, "2026-12-16", "0700.json")));
  assert.equal(JSON.parse(fs.readFileSync(path.join(env.ENGINE29_CHART_READER_DIR, "latest.json"), "utf8")).asOf, iso(CLOSE));
  // Engine 3's picture folder untouched (read-only)
  assert.deepEqual(fs.readdirSync(path.join(env.ENGINE3_PICTURE_DIR, "2026-12-16")).sort(), e3Files);
});

test("fails safe: off / no key / wake pictures / not due / API error = no read, never throws", async () => {
  const env = envFor();
  const m = await pictureMoment(env);
  const { calls, fetchImpl } = standIn();
  const mk = (e, extra = {}) => makeEngine29ChartReader({ env: e, fetchImpl, now: () => CLOSE + 70000, log: () => {}, sleep: async () => {}, readOutput: () => fixtureOutput(), readDocs: () => ({}), ...extra });
  assert.equal(await mk({ ...env, ENGINE29_CHART_READER_ENABLED: "" }).onPicture(m), null);
  assert.equal(await mk({ ...env, ANTHROPIC_API_KEY: "" }).onPicture(m), null);
  assert.equal(await mk(env).onPicture({ ...m, wake: "ENGINE22_ALERT" }), null);
  assert.equal(await mk(env).onPicture({ ...m, pics: { ...m.pics, asOfMs: Date.UTC(2026, 11, 16, 9, 10) } }), null); // 02:10 AZ
  assert.equal(calls.length, 0);
  const err = mk(env, { fetchImpl: async () => ({ ok: false, status: 529, json: async () => ({ error: { type: "overloaded_error" } }) }) });
  assert.equal(await err.onPicture(m), null);
  assert.match(err.status().lastError, /ANTHROPIC_HTTP_529/);
  const failed = JSON.parse(fs.readFileSync(path.join(env.ENGINE29_CHART_READER_DIR, "2026-12-16", "0700.json"), "utf8"));
  assert.equal(failed.status, "FAILED"); // counted toward the caps (estimated)
  assert.equal(failed.usdEstimated, true);
});

test("caps: $ cap stops reads, one phone alert per AZ day, and survives a restart", async () => {
  const env = { ...envFor(), ENGINE29_CHART_READER_MAX_USD_PER_DAY: "0.05" };
  const m = await pictureMoment(env);
  const { calls, fetchImpl } = standIn();
  const sent = [];
  const mk = () => makeEngine29ChartReader({ env, fetchImpl, now: () => CLOSE + 70000, log: () => {}, sleep: async () => {}, readOutput: () => fixtureOutput(), readDocs: () => ({}), send: async (x) => { sent.push(x); } });
  const r = mk();
  assert.ok(await r.onPicture(m)); // $0.048
  const m2 = { ...m, pics: { ...m.pics, asOfMs: CLOSE + 30 * MIN } };
  assert.ok(await r.onPicture(m2)); // $0.096 (cap checked before the read)
  assert.equal(await r.onPicture({ ...m, pics: { ...m.pics, asOfMs: CLOSE + 60 * MIN } }), null);
  assert.equal(await r.onPicture({ ...m, pics: { ...m.pics, asOfMs: CLOSE + 90 * MIN } }), null);
  await new Promise((res) => setImmediate(res));
  assert.equal(sent.length, 1);
  assert.match(sent[0].message, /daily cap reached/);
  assert.equal(calls.length, 2);
  const restarted = mk(); // new process: today's folder is the ledger
  assert.equal(restarted.status().readsToday, 2);
  assert.equal(await restarted.onPicture({ ...m, pics: { ...m.pics, asOfMs: CLOSE + 120 * MIN } }), null);
  assert.equal(calls.length, 2);
});

// ---------- the cards ----------
test("cards: vnext.chartReader + per-card chartReaderAgrees only when the switch is on; off = output unchanged", () => {
  const rec = { asOf: iso(CLOSE), status: "OK", reasons: [], read: rangingRead, price: 7004.5, cardsAtRead: { activeMove: "UP", live10m: "IMPULSE", oneHour: "BUYERS" } };
  const off = fixtureOutput();
  const before = JSON.stringify(off);
  assert.equal(attachChartReaderToOutput(off, { nowMs: CLOSE + 2 * MIN, env: {}, readLatest: () => rec }), null);
  assert.equal(JSON.stringify(off), before);
  const on = fixtureOutput();
  attachChartReaderToOutput(on, { nowMs: CLOSE + 2 * MIN, env: { ENGINE29_CHART_READER_ENABLED: "yes" }, readLatest: () => rec });
  const vn = on.marketCharacter.vnext;
  assert.equal(vn.chartReader.trend, "RANGING");
  assert.deepEqual(vn.chartReader.range, { high: 7015, low: 6990, since: "21:00" });
  assert.equal(vn.chartReader.freshness.status, "FRESH");
  assert.equal(vn.cards.activeMove.chartReaderAgrees.value, "NO");
  assert.equal(vn.cards.activeMove.chartReaderAgrees.cardAtRead, "UP");
  assert.equal(vn.cards.liveTenMinute.chartReaderAgrees.value, "NO");
  assert.equal(vn.cards.oneHour.chartReaderAgrees.value, "YES");
  assert.equal(vn.cards.squeeze.chartReaderAgrees, undefined);
  // stale after 20 min, read after the build time never used, no read yet
  assert.equal(buildChartReaderCardView({ rec, nowMs: CLOSE + CHART_READER_STALE_AFTER_MS + MIN }).view.freshness.status, "STALE");
  assert.equal(buildChartReaderCardView({ rec, nowMs: CLOSE - MIN }).view.reason, "READ_AFTER_BUILD_TIME");
  assert.equal(buildChartReaderCardView({ rec: null, nowMs: CLOSE }).view.reason, "NO_READ_YET");
  assert.equal(buildChartReaderCardView({ rec: { ...rec, read: null, status: "REJECTED" }, nowMs: CLOSE + MIN }).view.reason, "REJECTED");
});

test("routes: off by default; on serves latest + saved list", async () => {
  const env = envFor();
  fs.mkdirSync(path.join(env.ENGINE29_CHART_READER_DIR, "2026-12-16"), { recursive: true });
  fs.writeFileSync(path.join(env.ENGINE29_CHART_READER_DIR, "2026-12-16", "0700.json"), JSON.stringify({ asOf: iso(CLOSE) }));
  fs.writeFileSync(path.join(env.ENGINE29_CHART_READER_DIR, "latest.json"), JSON.stringify({ asOf: iso(CLOSE) }));
  const call = (router, url) => new Promise((resolve) => {
    const req = { method: "GET", url, query: Object.fromEntries(new URL(url, "http://x").searchParams), headers: {} };
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, type() { return this; }, json: (b) => resolve(b), send: (b) => resolve(JSON.parse(b)), setHeader() {}, getHeader() {} };
    router.handle(req, res, () => resolve(null));
  });
  assert.equal((await call(makeEngine29ChartReaderRouter({ env: {} }), "/engine29/chart-reader/latest")).enabled, false);
  const on = makeEngine29ChartReaderRouter({ env });
  assert.equal((await call(on, "/engine29/chart-reader/latest")).read.asOf, iso(CLOSE));
  assert.deepEqual((await call(on, "/engine29/chart-reader/saved?date=2026-12-16")).reads, ["0700"]);
  assert.equal((await call(on, "/engine29/chart-reader/saved/2026-12-16/0700")).asOf, iso(CLOSE));
});

test("owner Dec 16: round 100-point numbers — fact line when price is within 15 pts; roundNumber accepted, bad value flagged not fatal", async () => {
  const { roundNumberFact, buildUserText } = await import("../logic/engine29/chartReader/prompt.js");
  const { checkEngine29Read } = await import("../logic/engine29/chartReader/parseRead.js");
  assert.equal(roundNumberFact(7001.25).level, 7000);
  assert.match(roundNumberFact(6994).text, /6 pts below the round number 7000/);
  assert.equal(roundNumberFact(7050), null);
  assert.match(buildUserText({ asOfIso: "2026-12-16T17:20:00.000Z", price: 7001.25, lines: [] }), /ROUND NUMBER: ES price is 1.25 pts above the round number 7000/);
  const base = { trend: "RANGING", range: { high: 7011, low: 6988, since: "09:40 AZ" }, move: "TIRING", lastHour: "Price is holding at 7000, chopping 6988 to 7011.",
    agreeWithCards: { activeMove: { agree: "YES", why: "x" }, live10m: { agree: "NO", why: "y" }, oneHour: { agree: "YES", why: "z" } },
    changeMyMind: "a 10m close below 6988", numbersUsed: [7011, 6988, 7000] };
  const good = checkEngine29Read(JSON.stringify({ ...base, roundNumber: { level: 7000, read: "HOLDING_ABOVE" } }), { factsText: "6988 7011", pictureNumbers: [6950, 7020] });
  assert.equal(good.ok, true);
  assert.deepEqual(good.read.roundNumber, { level: 7000, read: "HOLDING_ABOVE" });
  const bad = checkEngine29Read(JSON.stringify({ ...base, roundNumber: { level: 7011, read: "HOLDING" } }), { factsText: "6988 7011", pictureNumbers: [6950, 7020] });
  assert.equal(bad.ok, true);
  assert.ok(bad.reasons.includes("BAD_ROUND_NUMBER"));
  assert.equal(bad.read.roundNumber, null);
});

test("owner Dec 16: direct liquidity lines near price + rejection counts by level; no lookahead; no SELL/BUY words in fact lines", async () => {
  const { chartReaderFacts, liquidityFromOutput, rejectionsFromOutput } = await import("../logic/engine29/chartReader/facts.js");
  const { factLines } = await import("../logic/engine29/chartReader/prompt.js");
  const asOf = Date.parse("2026-12-16T17:30:00.000Z");
  const rej = (lvl, hhmm, side = "RESISTANCE") => ({ type: "REJECTED", level: lvl, side, barTime: `2026-12-16T${hhmm}:00.000Z`, barCloseTime: new Date(Date.parse(`2026-12-16T${hhmm}:00.000Z`) + 300000).toISOString() });
  const output = { marketCharacter: { vnext: { cards: { levelsTraps: {
    currentLevels: [
      { price: 7000, sources: ["engine18_line"], engine18Lines: [{ side: "SELL", price: 7000, state: "SWEPT_AND_HELD", vote: "DEFENDED", sweepsCounted: 7, pokes: 1, firstSeenT: "2026-12-14T23:30:00.000Z" }] },
      { price: 6988, sources: ["engine18_line", "ZONE_EDGE_LOW"], engine18Lines: [{ side: "BUY", price: 6988, state: "SWEPT_AND_HELD", vote: "DEFENDED", sweepsCounted: 2, pokes: 2, firstSeenT: "2026-12-14T23:01:00.000Z" }] },
      { price: 6900, sources: ["engine18_line"], engine18Lines: [{ side: "BUY", price: 6900, state: "UNTESTED", sweepsCounted: 0, firstSeenT: "2026-12-14T23:01:00.000Z" }] },
      { price: 7003, sources: ["engine18_line"], engine18Lines: [{ side: "SELL", price: 7003, state: "NEW", firstSeenT: "2026-12-16T18:00:00.000Z" }] },
    ],
    recentEvents: [rej(7003.25, "16:50"), rej(7004, "17:00"), rej(7005.25, "17:10"), rej(7004.5, "17:20"), rej(6988, "17:15", "SUPPORT"), rej(7004, "17:30"), rej(7004, "14:00")],
  } } } } };
  const liq = liquidityFromOutput(output, asOf, 6995);
  assert.deepEqual(liq.map((x) => x.price), [7000, 6988], "near price only; a line first seen after the picture is not known yet");
  const g = rejectionsFromOutput(output, asOf);
  assert.deepEqual([g[0].low, g[0].high, g[0].count], [7003.25, 7005.25, 4], "the 17:30 candle closes after the picture; 14:00 is older than 2 h");
  const lines = factLines(chartReaderFacts({ output, asOfMs: asOf, price: 6995 }));
  const text = lines.join("\n");
  assert.match(text, /Liquidity line \(Engine 18\): ceiling \(resistance\) line at 7000 — SWEPT_AND_HELD, DEFENDED, swept 7x/);
  assert.match(text, /Rejections \(5m, last 2 hours\): turned down at 7003.25–7005.25 4 times/);
  assert.doesNotMatch(text, /\b(SELL|BUY)\b/);
});
