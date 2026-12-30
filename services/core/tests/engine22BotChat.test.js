// Engine 22: the chat with the live bot (waveReaderV2/chat.js). It can only talk: no card, no count, no memory of his changes. Temp folder, a stand-in for
// the model, no network.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {COUNT_FILE} from "../logic/engine22/cards/runWaveCardsShadow.js";
import {globexOpenAtV1} from "../logic/engine22/gate/countGateV1.js";
import {adviceLines, CHAT, chatFile, cleanAnswer, readChat} from "../logic/engine22/waveReaderV2/chat.js";
import {makeWaveReaderV2} from "../logic/engine22/waveReaderV2/liveReader.js";
import {prepareRead} from "../logic/engine22/waveReaderV2/readOnce.js";
import {makeEngine22WaveReaderV2Router} from "../routes/engine22WaveReaderV2.js";

const M10 = 600000, ms = a => Date.parse(`${a.replace(" ", "T")}:00-07:00`), DOC = JSON.parse(fs.readFileSync(COUNT_FILE, "utf8"));
const TURNS = [[7434.5, "2026-12-21 07:30"], [7383, "2026-12-21 10:10"], [7431.25, "2026-12-21 16:10"], [7344.25, "2026-12-22 10:30"], [7398.75, "2026-12-22 16:10"], [7353.75, "2026-12-22 19:30"], [7397, "2026-12-23 02:00"]], BARS = [];
TURNS.slice(1).forEach(([to, toAt], i) => { const [from, fromAt] = TURNS[i], a = ms(fromAt), b = ms(toAt); for (let t = a + (i ? M10 : 0); t <= b; t += M10) if (globexOpenAtV1(t)) { const mid = Math.round((from + (to - from) * (t - a) / (b - a)) * 4) / 4, lo = Math.min(from, to), hi = Math.max(from, to), end = t === a || t === b, p = t === a ? from : to;
  const high = end ? (p === hi ? p : p + 2) : Math.min(hi - 0.25, mid + 1), low = end ? (p === hi ? p - 2 : p) : Math.max(lo + 0.25, mid - 1); BARS.push({time: t / 1000, high, low, open: low, close: Math.round((high + low) * 2) / 4}); } });
const NOW = ms("2026-12-22 20:40") + 61000, until = async f => { for (let i = 0; i < 400 && !f(); i++) await new Promise(ok => setTimeout(ok, 20)); assert.ok(f(), "in time"); };
function bot(o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22chatt-")), calls = [], nowMs = o.nowMs ?? NOW;
  const ask = o.ask ?? (async x => { calls.push(x); return {text: "I kept your count. Submicro C is still running.", usd: 0.05, model: "stand-in"}; });
  const live = {...DOC, ideas: [], counts: DOC.counts.filter(c => Date.parse(c.publishFromUtc) <= nowMs)};
  const r = makeWaveReaderV2({env: {ENGINE22_WAVE_READER_V2: "on"}, now: () => nowMs, log: () => {}, ask, dir, send: async () => { throw new Error("no texts from the chat"); }, getCounts: () => live, readTv: () => [], readZones: () => "",
    getInputs: async () => ({contract: {barContract: {code: "ESH7", live: false}}, bars: {tenMinute: BARS.filter(b => b.time * 1000 + M10 <= nowMs)}}), ...o.more});
  return {r, dir, calls, live, nowMs};
}
const last = b => b.r.chatLog().messages.at(-1);

test("a question gets an answer from his real page, and nothing of his is changed", async () => {
  const b = bot();
  assert.equal(b.r.say({from: "BRIAN", text: "why did you change submicro?"}).ok, true); assert.equal(b.r.chatLog().thinking, true);
  await until(() => !b.r.chatLog().thinking);
  assert.equal(last(b).from, "BOT"); assert.match(last(b).text, /kept your count/);
  assert.deepEqual(fs.readdirSync(b.dir), ["chat"], "the chat writes its own folder only");
  const {system, text} = b.calls[0]; assert.match(system, /YOU ARE IN A CHAT NOW/); assert.doesNotMatch(system, /One JSON object and nothing else/);
  assert.match(text, /THE SIX CARDS/); assert.match(text, /THE MESSAGE NOW, from Brian ==\n> why did you change submicro\?/);
});
test("the market is closed, or the candles are gone: he still answers and is told so", async () => {
  const shut = bot({more: {session: () => ({open: false})}}); shut.r.say({from: "MANAGER", text: "where are we?"}); await until(() => !shut.r.chatLog().thinking); assert.match(shut.calls[0].text, /The market is closed/); assert.match(shut.calls[0].text, /THE SIX CARDS/);
  const none = bot({more: {getInputs: async () => null}}); none.r.say({from: "BRIAN", text: "hi"}); await until(() => !none.r.chatLog().thinking); assert.match(none.calls[0].text, /live candles cannot be read/);
});
test("a failed call is said out loud, and the next question still works", async () => {
  let n = 0; const b = bot({ask: async () => { if (!n++) throw Object.assign(new Error("down"), {usd: 0.02}); return {text: "yes", usd: 0.01}; }});
  b.r.say({from: "BRIAN", text: "one"}); b.r.say({from: "BRIAN", text: "two"}); await until(() => !b.r.chatLog().thinking);
  assert.deepEqual(b.r.chatLog().messages.filter(m => m.from === "BOT").map(m => m.text), ["I could not answer. Please ask me again.", "yes"]); assert.equal(Math.round(b.r.chatLog().today.usd * 100), 3);
});
test("limits: who, length, too many at once, and money", () => {
  const b = bot({ask: () => new Promise(() => {})}), no = m => b.r.say(m).why;
  assert.match(no({from: "BOT", text: "x"}), /who/); assert.match(no({from: "constructor", text: "x"}), /who/); assert.match(no({from: ["BRIAN"], text: "x"}), /who/); assert.match(no({from: "BRIAN", text: " "}), /no message/); assert.match(no({from: "BRIAN", text: "x".repeat(CHAT.mostChars + 1)}), /longer/); assert.match(no({from: "BRIAN", text: {a: 1}}), /no message/);
  for (let i = 0; i < CHAT.waiting; i++) assert.equal(b.r.say({from: "BRIAN", text: "x"}).ok, true); assert.match(no({from: "BRIAN", text: "x"}), /still answering/);
  const c = bot(); fs.mkdirSync(path.join(c.dir, "chat")); fs.writeFileSync(chatFile(c.dir, NOW), `${JSON.stringify({id: "a", atMs: NOW - 1000, from: "BOT", text: "x", usd: CHAT.usdADay})}\n{bad\n`); assert.match(c.r.say({from: "BRIAN", text: "x"}).why, /limit/); assert.equal(c.r.status().spending.chatUsd, CHAT.usdADay); assert.equal(c.r.status().spending.usd, 0, "chat money is never taken from his chart reads");
});
test("what was said shows on his next read as advice, and changes nothing he may answer", async () => {
  const b = bot(); b.r.say({from: "BRIAN", text: "C is not done\nuntil the small abc is done"}); await until(() => !b.r.chatLog().thinking);
  const advice = adviceLines(b.dir, NOW + 1000); assert.deepEqual(advice, ['- 12-22 20:41, Brian: "C is not done until the small abc is done"']);
  const look = {live: b.live, bars10m: BARS.filter(x => x.time * 1000 + M10 <= NOW), barContract: "ESH7", nowMs: NOW, zonesText: ""}, one = await prepareRead({...look, dir: b.dir, advice: []}), two = await prepareRead({...look, dir: b.dir, advice});
  assert.match(two.page, /SAID TO YOU IN THE CHAT LATELY/); assert.doesNotMatch(one.page, /SAID TO YOU/); for (const d of ["micro", "submicro"]) assert.deepEqual(two.allowed[d].answers, one.allowed[d].answers);
});
test("no trade advice comes out, and the route only talks", async () => {
  assert.doesNotMatch(cleanAnswer("C may be done. You should buy here at 7360."), /buy here/); assert.match(cleanAnswer("C may be done. You should buy here."), /C may be done/);
  const said = [], router = makeEngine22WaveReaderV2Router({reader: {status: () => ({enabled: true}), chatLog: () => ({messages: [], thinking: false}), say: m => { said.push(m); return m.text ? {ok: true, id: "1"} : {ok: false, why: "there is no message"}; }}});
  const go = (method, body) => new Promise(done => { const res = {code: 200, set() { return this; }, status(c) { this.code = c; return this; }, json(j) { done([this.code, j]); }}; router.handle({method, url: "/engine22/wave-reader-v2/chat", query: {}, headers: {}, body}, res, () => done(["next"])); });
  assert.equal((await go("GET"))[0], 200); assert.deepEqual(await go("POST", {from: "BRIAN", text: "hi", extra: 1}), [202, {ok: true, id: "1"}]); assert.deepEqual(said[0], {from: "BRIAN", text: "hi"}); assert.equal((await go("POST", {}))[0], 400); assert.equal((await go("POST", undefined))[0], 400);
  assert.ok(readChat("/nowhere", NOW).length === 0);
});
test("a chat after and during a chart read leaves every file of his as it was, byte for byte", async () => {
  const tree = d => Object.fromEntries(fs.readdirSync(d, {recursive: true}).filter(f => fs.statSync(path.join(d, f)).isFile() && !f.startsWith("chat")).sort().map(f => [f, fs.readFileSync(path.join(d, f), "utf8")]));
  const KEEP = JSON.stringify({take: null, ideas: [], bigger: [], whyWrong: null, startOver: [], minuteIdeas: [], disagree: "", doubt: "", changeMyMind: "", note: "", micro: {answer: "KEEP", why: "x"}, submicro: {answer: "KEEP", why: "x"}});
  const make = talk => { let b; const ask = async x => { if (/YOU ARE IN A CHAT/.test(x.system)) return {text: "fine", usd: 0.01}; if (talk) { b.r.say({from: "BRIAN", text: "now?"}); await new Promise(ok => setTimeout(ok, 300)); } return {text: KEEP, usd: 0.05, model: "s"}; }; return (b = bot({ask, more: {session: () => ({open: true, openedAtMs: NOW - 9 * 3600000})}})); };
  const quiet = make(false), loud = make(true); await quiet.r.onPicture(null); await loud.r.onPicture(null); await until(() => !loud.r.chatLog().thinking);
  const a = tree(loud.dir); assert.ok(Object.keys(a).length >= 3, Object.keys(a).join()); assert.deepEqual(a, tree(quiet.dir));
  loud.r.say({from: "BRIAN", text: "and now?"}); await until(() => !loud.r.chatLog().thinking); assert.deepEqual(tree(loud.dir), a);
});
test("a restart in the middle of an answer is told and counted; old days are not read; a typed price is no price from the chart", async () => {
  const b = bot({ask: () => new Promise(() => {})}); b.r.say({from: "BRIAN", text: "still there?"});
  let clock = NOW + 60000; const again = makeWaveReaderV2({env: {ENGINE22_WAVE_READER_V2: "on"}, now: () => clock, log: () => {}, ask: async () => ({text: "x"}), dir: b.dir, getCounts: () => b.live}); again.start(); again.stop(); assert.equal(again.chatLog().messages.length, 1, "the server before this one may still answer"); clock = NOW + 20 * 60000; again.start(); again.stop();
  const m = again.chatLog(); assert.match(m.messages.at(-1).text, /I was restarted/); assert.ok(m.today.usd > 0); again.start(); again.stop(); assert.equal(again.chatLog().messages.length, m.messages.length, "once");
  fs.writeFileSync(chatFile(b.dir, NOW - 30 * 86400000), "x".repeat(1000)); assert.equal(readChat(b.dir, NOW).length, 2);
  const s = await prepareRead({dir: bot().dir, live: b.live, bars10m: BARS.filter(x => x.time * 1000 + M10 <= NOW), barContract: "ESH7", nowMs: NOW, zonesText: "", advice: ['- 12-22 20:41, Brian: "what about 7123.25"']}); assert.match(s.page, /7123\.25/); assert.doesNotMatch(s.pricePage, /7123\.25/);
});
test("talking to him before his first look is no start of his counts: the old cards stay", async () => {
  const {applyBotCards} = await import("../logic/engine22/cards/liveCards.js"), {trialPaths} = await import("../logic/engine22/waveReaderV2/settings.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22chatc-")), go = () => applyBotCards({currentWavelength: {ownerNov29LowerDegree: {}}, env: {ENGINE22_BOT_CARDS_LIVE: "on"}, dir, paths: trialPaths(dir), guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6"}, evaluationTimeMs: NOW, nowMs: NOW}).botCards.status;
  fs.mkdirSync(path.join(dir, "chat")); assert.equal(go(), "OLD_CARDS"); fs.writeFileSync(path.join(dir, "2026-12-22.jsonl"), "{}"); assert.equal(go(), "LIVE");
});
