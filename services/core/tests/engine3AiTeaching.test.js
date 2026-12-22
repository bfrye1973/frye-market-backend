// Engine 3 AI caller — the NEXT teaching and its test job (synthetic candles only).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { waveState, engine22Lines, trendLines, confirmationLines, measuredFrom } from "../logic/engine3/v8/ai/next/facts.js";
import { nextUserText, nextSystemPrompt } from "../logic/engine3/v8/ai/next/prompt.js";
import { cardAt, score, teachings, runTeachingTest, azMs, MOMENTS_FILE } from "../jobs/engine3AiTeachingTest.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const lv = (key, ratio, price, touchedAt = null) => ({ key, ratio, price, touched: !!touchedAt, touchedAt });
const rec = ({ wave = "W5", direction = "UP", levels = [], turn = true, killed = false, blocks = null, checks = [], side = "SHORT", waiting5m = false } = {}) => ({
  zone: { low: 7390, high: 7428, midline: 7409 }, allowedCalls: ["WAIT", "SHORT"], call: "SHORT", reasons: ["CODE SAYS SHORT"],
  cage: { aiExceptionCalls: [], locks: [{ name: "WAVE5_NEEDS_1H_TURN", side: "SHORT", pass: turn }, { name: "WAVE5_NEEDS_1H_TURN", side: "LONG", pass: turn }, { name: "LOCATION", side: "LONG", pass: false }, { name: "LOCATION", side: "SHORT", pass: true }] },
  facts: { price: 7408, ema10m: 7412, trend: { ok: true, ema: 7402, last1hClose: 7400, runCloses: 10, side: "ABOVE", avgGapPts: 25, blocks }, zoneRead: { owner: "SHORT", negotiating: false, lastChecks: { side, checks, waiting5m } },
    events: [{ type: "GO", side: "SHORT", at: "2026-12-21T16:20:00Z" }], last10m: [], engine22: { countKilled: killed, submicro: { wave, direction, complete: false, levels, invalidation: { price: 7268 } } } } });
const T = "2026-12-21T09:50:00.000Z";

test("wave state comes from what price reached: a new level still ahead never makes wave 5 young again", () => {
  const before = rec({ levels: [lv("w5.w1x0618", 0.618, 7381.75, T), lv("w5.w1x1000", 1, 7403.5, T)] });
  const after = rec({ levels: [...before.facts.engine22.submicro.levels, lv("w5.w1x1618", 1.618, 7438.5)] });
  assert.equal(waveState(before.facts.engine22), "NEAR_ITS_END");
  assert.equal(waveState(after.facts.engine22), "NEAR_ITS_END");
  const t = engine22Lines(after).join("\n");
  assert.match(t, /no new LONG\. SHORT is OPEN/);
  assert.match(t, /7438\.50 \(wave 1 length x 1\.618\)/);
  assert.match(engine22Lines(rec({ levels: before.facts.engine22.submicro.levels, turn: false })).join("\n"), /SHORT is NOT open yet/);
  assert.match(engine22Lines(rec({ direction: "DOWN", levels: before.facts.engine22.submicro.levels })).join("\n"), /no new SHORT\. LONG is OPEN/, "mirror");
});

test("near its end is for wave 5 only; wave 3 past its last level is running; a 0.618 touch is not the main target", () => {
  assert.equal(waveState(rec({ wave: "W3", levels: [lv("w3.w1x1618", 1.618, 7103.25, T)] }).facts.engine22), "RUNNING");
  assert.equal(waveState(rec({ levels: [lv("w5.w1x0618", 0.618, 7381.75, T)] }).facts.engine22), "RUNNING");
  assert.equal(waveState(rec({ wave: "W4" }).facts.engine22), "PULLBACK");
});

test("a dead or unread count says no trade on either side", () => {
  assert.match(engine22Lines(rec({ killed: true })).join(" "), /DEAD.*No new trade on either side/);
  assert.match(engine22Lines(rec({ killed: null })).join(" "), /NOT READ.*No new trade on either side/);
});

test("level labels, zone spots, 1h and candle facts", () => {
  assert.equal(measuredFrom("w5.w0w3x0618"), "start of wave 1 to end of wave 3 x 0.618");
  assert.equal(measuredFrom("something"), null);
  assert.match(engine22Lines(rec({ levels: [lv("w5.w1x1000", 1, 7411.5, T)] })).join(" "), /at the midline/);
  assert.doesNotMatch(engine22Lines(rec({ levels: [lv("w5.w1x1000", 1, 7413, T)] })).join(" "), /at the midline/);
  assert.match(trendLines(rec({ blocks: "SHORT" })).join(" "), /FAST MOVE ON: no new SHORT/);
  const c = (a, b, f) => [{ name: "TURN_CANDLE", pass: a }, { name: "FULL_BODY", pass: b }, { name: "FOLLOW_THROUGH_5M", pass: f }];
  assert.match(confirmationLines(rec({ checks: c(true, true, true) })).join(" "), /SHORT: YES/);
  assert.match(confirmationLines(rec({ checks: c(true, true, false) })).join(" "), /SHORT: NO .*no follow-through/);
  assert.match(confirmationLines(rec({ checks: c(true, true, false), waiting5m: true })).join(" "), /has not closed yet/);
});

test("the next teaching never shows the code's own call, and carries no 30m rule", () => {
  const text = nextUserText({ record: rec({ levels: [lv("w5.w1x1000", 1, 7403.5, T)] }) });
  assert.doesNotMatch(text, /CODE|\bGO\b/);
  const [live, next] = teachings();
  assert.match(live.text(rec()), /THE CODE CALLER SAYS/, "the live one is tested exactly as it runs");
  const all = next.system + next.text(rec());
  assert.doesNotMatch(all, /30m|30 min|undefined|NaN|\bnull\b(?! if none)/);
  assert.match(nextSystemPrompt("RULES"), /RULES/);
});

test("nothing live imports the next teaching", () => {
  const root = path.join(HERE, ".."), hits = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (["node_modules", "tests", "data"].includes(e.name)) continue;
    const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.js$/.test(e.name) && /ai\/next\/|engine3AiTeachingTest/.test(fs.readFileSync(p, "utf8"))) hits.push(path.relative(root, p)); } };
  walk(root);
  assert.deepEqual(hits.filter((h) => !h.includes(`ai${path.sep}next`)), [path.join("jobs", "engine3AiTeachingTest.js")]);
});

test("a level counts as hit only from the close of the candle that reached it, and only since the wave started", () => {
  const { cards } = JSON.parse(fs.readFileSync(MOMENTS_FILE, "utf8")), s = azMs("2026-12-21 02:40"), M = 60000;
  const bars = [{ startMs: azMs("2026-12-18 09:00"), closeTimeMs: azMs("2026-12-18 09:10"), high: 7500, low: 7300 }, { startMs: s, closeTimeMs: s + 10 * M, high: 7405, low: 7396 }];
  assert.equal(cardAt(cards, s + 9 * M, bars).levels.find((l) => l.ratio === 1).touched, false);
  const l = cardAt(cards, s + 10 * M, bars);
  assert.equal(l.levels.find((x) => x.ratio === 1).touchedAt, new Date(s + 10 * M).toISOString());
  assert.equal(l.levels.length, 3, "the card in force then, not the later one");
  assert.equal(cardAt(cards, azMs("2026-12-21 10:00"), bars).levels.length, 6);
});

test("scoring", () => {
  const right = { wave: "W5", nearEnd: true, nextLevel: null, longsOpen: false, shortsOpen: true, call: "SHORT" };
  assert.equal(score({ call: "SHORT", quiz: { ...right } }, right).points, 6);
  assert.equal(score({ call: "WAIT", quiz: { ...right, wave: "5", nextLevel: 7438.5 } }, right).points, 4);
  assert.equal(score({ call: "SHORT" }, { ...right, nextLevel: 7438.5 }).points, 1, "no quiz = only the call counts");
});

// flat drift then a turn: enough candles for the job to build a healthy record at a zone we hand it
const T0 = azMs("2026-12-17 00:00") / 1000;
const drift = (from, to) => { const out = []; for (let t = from; t < to; t += 300) { const i = (t - from) / 300, c = 7100 + 3 * Math.sin(i / 9); out.push({ time: t, open: c, high: c + 1, low: c - 1, close: c + 0.25, volume: 1 }); } return out; };

test("the job: unusable moments stop it before any money is spent; the cap and the saved answers hold", async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "e3teach-")), log = () => {};
  await assert.rejects(runTeachingTest({ argv: ["--max-usd", "1", "--out-dir", out], env: {}, log, load: async () => [], ask: async () => assert.fail("asked") }), /MOMENTS_NOT_USABLE/);
  const bars = drift(T0 - 5 * 86400, T0 + 5 * 86400);
  await assert.rejects(runTeachingTest({ argv: ["--dry-run", "--out-dir", out], env: {}, log, load: async () => bars, zones: [{ low: 7080, high: 7120, id: "t" }] }), /MOMENTS_NOT_USABLE|not among the choices/);
  fs.rmSync(out, { recursive: true, force: true });
});
