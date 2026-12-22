// Engine 3 AI caller — the NEXT teaching and its test job (synthetic candles only).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { waveState, engine22Lines, trendLines, confirmationLines, measuredFrom } from "../logic/engine3/v8/ai/next/facts.js";
import { nextUserText, nextSystemPrompt } from "../logic/engine3/v8/ai/next/prompt.js";
import { cardAt, score, railsOff, teachings, runTeachingTest, azMs, MOMENTS_FILE } from "../jobs/engine3AiTeachingTest.js";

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
  assert.doesNotMatch(engine22Lines(rec({ wave: "W3", levels: [lv("w3.w1x1000", 1, 7044.25, T)] })).join(" "), /NEAR ITS END|no new/);
  const done = rec({ levels: [lv("w5.w1x0618", 0.618, 7381.75, T)] }); done.facts.engine22.submicro.complete = true;
  assert.match(engine22Lines(done).join(" "), /marks wave 5 complete/);
  assert.doesNotMatch(engine22Lines(done).join(" "), /reached its main target|target was hit/);
  assert.match(engine22Lines(rec({ blocks: "SHORT", levels: [lv("w5.w1x1000", 1, 7403.5, T)] })).join(" "), /SHORT is NOT open: .*fast move is on/);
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
  const c = (a, b, f, open = false) => [{ name: "TURN_CANDLE", pass: a }, { name: "FULL_BODY", pass: b }, { name: "FOLLOW_THROUGH_5M", pass: f, detail: open ? "the next 5m candle has not closed yet" : "next 5m close" }];
  assert.match(confirmationLines(rec({ checks: c(true, true, true) })).join(" "), /SHORT: YES/);
  assert.match(confirmationLines(rec({ checks: c(true, true, false) })).join(" "), /SHORT: NO .*no follow-through/);
  assert.match(confirmationLines(rec({ checks: c(false, true, false, true) })).join(" "), /has not closed yet/, "a weak 10m candle with the 5m still open is not called a failed follow-through");
  assert.match(confirmationLines(rec({ checks: [] })).join(" "), /previous 10m candle is missing/);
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

test("who holds the zone, negotiating, room and a missing 1h line are worded the right way round", () => {
  const t = (f) => { const r = rec(); f(r); return nextUserText({ record: r }); };
  assert.match(t(() => {}), /Zone held by: sellers\. Negotiating: no\./);
  assert.match(t((r) => { r.facts.zoneRead.owner = "LONG"; r.facts.zoneRead.negotiating = true; }), /Zone held by: buyers\. Negotiating: YES\./);
  assert.match(t((r) => { r.facts.zoneRead.owner = null; }), /Zone held by: nobody/);
  assert.match(t(() => {}), /^LONG: NO ROOM[^\n]*\nSHORT: inside the zone with room/m);
  assert.match(t((r) => { r.facts.trend = { ok: false }; }), /1h EMA10: not ready/);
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
  const down = [{ id: "d", fromAz: "2026-12-21 00:00", wave: "W3", direction: "DOWN", waveStartAz: "2026-12-21 00:00", kill: 7450, levels: [["w3.w1x1000", 1, 7397], ["w3.w1x1618", 1.618, 7390]] }];
  const d = cardAt(down, s + 10 * M, bars);
  assert.deepEqual([d.levels.map((x) => x.touched), d.nextLevel.price, d.invalidation.when], [[true, false], 7390, "CLOSE_ABOVE"], "a DOWN card is hit by lows");
});

test("scoring", () => {
  const right = { wave: "W5", nearEnd: true, nextLevel: null, longsOpen: false, shortsOpen: true, call: "SHORT" };
  assert.equal(score({ call: "SHORT", quiz: { ...right } }, right).points, 6);
  assert.equal(score({ call: "WAIT", quiz: { ...right, wave: "5", nextLevel: 7438.5 } }, right).points, 4);
  assert.equal(score({ call: "SHORT" }, { ...right, nextLevel: 7438.5 }).points, 1, "no quiz = only the call counts");
});

test("Case 003: the offered exception is taught, not called no room", () => {
  const r = rec(); r.cage.aiExceptionCalls = ["LONG_HOLDING_ABOVE_ZONE"];
  const t = nextUserText({ record: r });
  assert.match(t, /exception LONG_HOLDING_ABOVE_ZONE is offered/);
  assert.doesNotMatch(t, /^LONG: NO ROOM/m);
  const [, next] = teachings();
  assert.match(next.system, /LONG_HOLDING_ABOVE_ZONE/);
  assert.match(next.system, /Range days/);
});

// ---------- the job, end to end, on synthetic candles and fake answers ----------
const Z = { low: 7080, high: 7120, id: "t" }, NOW = azMs("2026-12-17 08:00");
// two days above the zone, then ten hours inside it
const BARS = (() => { const out = []; for (let i = 0; i < 700; i++) { const t = NOW / 1000 - (700 - i) * 300, inside = i >= 580, c = (inside ? 7101 : 7200) + 4 * Math.sin(i / 7), o = (inside ? 7101 : 7200) + 4 * Math.sin((i - 1) / 7);
  out.push({ time: t, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 10 }); } return out; })();
const ES = Array.from({ length: 200 }, (_, i) => ({ time: NOW / 1000 - i * 600, master: i < 3 ? 11 : 70 })); // the newest readings are after the first moment
const RIGHT = { wave: "W3", nearEnd: false, nextLevel: 7300, longsOpen: true, shortsOpen: true, call: "WAIT" };
const DATA = { cards: [{ id: "c", fromAz: "2026-12-15 00:00", wave: "W3", direction: "UP", waveStartAz: "2026-12-15 00:00", kill: 6900, levels: [["w3.w1x1000", 1, 7150], ["w3.w1x1618", 1.618, 7300]] }],
  moments: [{ id: "a", timeAz: "2026-12-17 07:35", right: RIGHT }, { id: "b", timeAz: "2026-12-17 07:55", right: RIGHT }] };
const good = JSON.stringify({ call: "WAIT", reason: "x", quiz: RIGHT });
const run = (out, argv, ask, extra = {}) => runTeachingTest({ argv: ["--out-dir", out, ...argv], env: {}, log: () => {}, load: async () => BARS, zones: [Z], data: DATA, now: NOW, loadEsMaster: async () => ES, ask, ...extra });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "e3teach-"));

test("rails off: both teachings are offered every call and neither sees the code's own call", async () => {
  const seen = [], out = tmp();
  const r = await run(out, ["--max-usd", "9", "--repeat", "2"], async (p) => { seen.push(p); return { text: good, usd: 0.01 }; });
  assert.equal(seen.length, 8); assert.equal(r.complete, true);
  for (const p of seen) { assert.match(p.text, /CHOICES: WAIT, LONG, SHORT/); assert.equal(p.images.length, 3); assert.match(p.text, /ONE EXTRA THING/); assert.match(p.text, /ES Master (70|11)\.0; 1 hour ago/); assert.match(p.text, /GETTING WEAK/); }
  assert.ok(seen.slice(0, 4).every((p) => /ES Master 70\.0/.test(p.text)), "07:35 only sees readings up to 07:35");
  assert.ok(seen.filter((p) => /THE CODE CALLER SAYS/.test(p.text)).every((p) => /THE CODE CALLER SAYS: n\/a — no reason/.test(p.text)));
  assert.deepEqual([r.summary.LIVE.callRightPct, r.summary.NEXT.allRightPct, r.summary.NEXT.waitMomentsRight], [100, 100, "4/4"]);
  assert.ok(seen.every((p) => /NOT pre-checked by code/.test(p.text)));
  assert.deepEqual(railsOff({ facts: { events: [{ type: "GO" }, { type: "GO_DEAD" }, { type: "GO_ENDED" }, { type: "TOOK_MIDLINE" }] }, call: "SHORT", reasons: ["r"], allowedCalls: ["WAIT"], cage: { ok: true, aiExceptionCalls: ["X"] } }), { facts: { events: [{ type: "TOOK_MIDLINE" }] }, call: null, reasons: [], allowedCalls: ["WAIT", "LONG", "SHORT"], cage: { ok: true, aiExceptionCalls: [] } });
});

test("no lookahead: candles after the moment change nothing the AI is shown", async () => {
  const cut = azMs("2026-12-17 07:35") / 1000, grab = async (bars) => { const s = []; await run(tmp(), ["--max-usd", "9", "--repeat", "1"], async (p) => { s.push(p.text + p.images.map((x) => Buffer.from(x).toString("base64")).join()); return { text: good, usd: 0 }; }, { load: async () => bars, data: { ...DATA, moments: [DATA.moments[0]] } }); return s; };
  const a = await grab(BARS), b = await grab(BARS.map((x) => (x.time >= cut ? { ...x, high: 7400, low: 6950, close: 7000 } : x)));
  assert.equal(a.length, 2);
  assert.ok(a.every((x, i) => x === b[i]));
  const c = await grab(BARS.map((x) => (x.time === cut - 300 ? { ...x, close: x.close + 2, high: x.high + 2 } : x)));
  assert.ok(a.some((x, i) => x !== c[i]), "the last closed candle does count");
});

test("money: a cap is required, it is the total over reruns, failed questions count, saved answers are free", async () => {
  const out = tmp(); let n = 0; const ask = async () => { n++; return { text: good, usd: 0.4 }; };
  await assert.rejects(run(out, [], ask), /--max-usd/);
  await assert.rejects(run(out, ["--max-usd", "9"], null), /ANTHROPIC_API_KEY missing/);
  assert.equal(n, 0);
  const r1 = await run(out, ["--max-usd", "1", "--repeat", "2"], ask);
  assert.deepEqual([n, r1.stoppedAtCap, r1.complete, r1.usdTotal], [3, true, false, 1.2]);
  const r2 = await run(out, ["--max-usd", "1", "--repeat", "2"], ask);
  assert.deepEqual([n, r2.usdThisRun, r2.usdTotal, r2.rows.length], [3, 0, 1.2, 3], "a rerun does not spend the cap again");
  const r3 = await run(out, ["--max-usd", "20", "--repeat", "2"], ask);
  assert.deepEqual([n, r3.complete], [8, true], "only the missing ones are asked");
  const f = await run(tmp(), ["--max-usd", "9", "--repeat", "1"], async () => { throw new Error("HTTP_529"); });
  assert.deepEqual([f.errors.length, f.usdTotal, f.complete, f.rows.length], [4, 0.2, false, 0]);
});

test("no paid question without ES Master; the dry run says which moments miss it; the readings asked for cover the first moment", async () => {
  const no = async () => assert.fail("asked");
  await assert.rejects(run(tmp(), ["--max-usd", "1"], no, { loadEsMaster: async () => [] }), /ES_MASTER_NOT_READ: a, b\. Nothing was asked/);
  let from = null;
  const d = await run(tmp(), ["--dry-run"], no, { loadEsMaster: async (env, nowMs) => { from = nowMs - 6 * 86400e3; return ES.filter((r) => r.time > NOW / 1000 - 1200); } });
  assert.deepEqual(d.noEsMaster, ["a"]);
  assert.equal(from, azMs("2026-12-17 07:35") - 5 * 86400e3, "five days before the first moment: its four sessions, also over a weekend");
});

test("an unusable answer is wrong, never a lucky WAIT", async () => {
  const r = await run(tmp(), ["--max-usd", "9", "--repeat", "1"], async () => ({ text: "I would wait here.", usd: 0 }));
  assert.deepEqual([r.summary.LIVE.callRightPct, r.summary.LIVE.notUsable, r.summary.NEXT.callRightPct], [0, 2, 0]);
});

test("a moment that cannot be built, or whose right call the live rules do not allow, stops the job before any question", async () => {
  const no = async () => assert.fail("asked");
  await assert.rejects(run(tmp(), ["--max-usd", "1"], no, { load: async () => [] }), /MOMENTS_NOT_USABLE/);
  await assert.rejects(run(tmp(), ["--max-usd", "1"], no, { zones: [{ low: 6000, high: 6040, id: "far" }] }), /MOMENTS_NOT_USABLE/);
  const short = { ...DATA, moments: [{ ...DATA.moments[0], right: { ...RIGHT, call: "SHORT" } }], cards: [] };
  await assert.rejects(run(tmp(), ["--max-usd", "1"], no, { data: short }), /not one the live rules allow/);
});
