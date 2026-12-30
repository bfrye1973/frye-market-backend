// Engine 22 Wave Reader V2, live. OFF unless ENGINE22_WAVE_READER_V2 is "on" and there is an API key. His counts go into his own
// files. He never writes a live card, the count gate, an order or a permission, and nobody waits for him. With ENGINE22_BOT_CARDS_LIVE "on" the live
// Submicro and Micro cards are built from those files (cards/liveCards.js).
//
// One look after every 10-minute close (Engine 3's picture job calls onPicture), and one when Engine 3 wakes him:
//   market closed -> nothing. Candles missing, old, or of another contract -> no read, no cost, and a note of it (a text when it lasts).
//   the cards are built from his trial counts by code (free). Something happened (a break, a proven idea or end, a new count of Brian) -> read now.
//   else: every 10 minutes in the regular session, less often outside it (the old reader's own setting).
//   over the daily limit of both readers together -> no read.
// A look waits until the candle has settled (61 seconds after its close). His own clock looks by itself when Engine 3's pictures do not come, and once
// after the market closed, so a break on the last candle is not missed (texts only, no read).
// One read at a time; what comes in meanwhile is read right after. At most one read per reason per candle. Any failure = the old count stays.
import {mkdirSync, readFileSync} from "node:fs";
import path from "node:path";
import {CANDLE_MS, candleStartMs, finishedCandles, SETTLE_MS} from "../cards/candles.js";
import {ZONE_FILE} from "../cards/zones.js";
import {globexSessionV1} from "../gate/countGateV1.js";
import {readSignals} from "../tvSignals/tvSignalsStoreV1.js";
import {waveReaderSettings} from "../waveReader/switches.js";
import {azDate, offHoursReadDueV1, pictureNumbers, picturePngs, regularSessionAzV1} from "../waveReader/waveReaderV1.js";
import {sendPushover} from "../../alerts/pushover.js";
import {makeAsk} from "./ask.js";
import {addCandles} from "./candleStore.js";
import {addLine, CHAT, CHAT_ORDERS, chatText, chatToday, cleanAnswer, leftOpen, onCopy, readChat, refuse} from "./chat.js";
import {readDiary, updateDiary} from "./diary.js";
import {oldShape, scorecard} from "./grade.js";
import {contractAt} from "../cards/priceFrame.js";
import {notReadable, prepareRead, readOnce, readRecords, saveRecord, trialCards, wakeReasons} from "./readOnce.js";
import {ORDERS, rulebook} from "./rulebook.js";
import {readerV2Dir, readerV2On} from "./settings.js";
import {spending} from "./spending.js";
import {sendTexts} from "./texts.js";
import {liveCounts, writeFile} from "./trialStore.js";

const OLD_VIEWS = {closeup5m: "5-minute close-up, last 2 hours", dashboard10m: "10-minute, about 30 hours", macro1h: "1-hour, last 5 days"};
const NEW_VIEWS = {wave4h: "4-hour, 30 trading days", wave1h: "1-hour, 15 trading days", wave15m: "15-minute, 5 trading days", wave10m: "10-minute, 30 trading hours"};
const CUT_OFF_USD = 0.2; // what a read that was cut off may have cost
const ALWAYS = ["ENGINE3_WAKE"], short = e => String(e?.message ?? e).slice(0, 200);

export function makeWaveReaderV2({env = process.env, now = () => Date.now(), log = console.log, session = globexSessionV1, getInputs = async () => null, getLatestPicture = () => null, getBars1m = async () => [], getBars10m = null, dataMs = 30000, wait = t => new Promise(ok => setTimeout(ok, t)),
  readTv = sinceMs => readSignals({since: new Date(sinceMs).toISOString()}), readZones = () => { try { return readFileSync(ZONE_FILE, "utf8"); } catch { return ""; } }, getCounts = () => liveCounts({env}), ask = null, send = sendPushover, dir = readerV2Dir(env)} = {}) {
  const S = waveReaderSettings(env), on = readerV2On(env) && (Boolean(ask) || S.keyPresent), call = ask ?? makeAsk({apiKey: env.ANTHROPIC_API_KEY, model: S.model, effort: S.effort, timeoutMs: S.timeoutMs});
  const st = {enabled: on, looks: 0, reads: 0, skipped: {}, lastError: null, lastLookAt: null, lastWhy: null}, fired = new Map();
  let running = false, pending = null, charts = null, latest = null, timer = null, lastBar = null, asked10m = null, unsaved = {day: null, usd: 0}, myClaim = null;
  const addUnsaved = (nowMs, usd) => { unsaved = {day: azDate(nowMs), usd: (unsaved.day === azDate(nowMs) ? unsaved.usd : 0) + usd}; };
  const running2 = c => now() - c.atMs < CANDLE_MS - 2 * SETTLE_MS; // another server may still be waiting for this answer
  /** What this day cost, with what could not be written to disk: a full disk must not switch the limit off. */
  const spent = (nowMs, extraUsd = 0) => spending({dir, nowMs, env, extraUsd: extraUsd + (unsaved.day === azDate(nowMs) ? unsaved.usd : 0)});
  const skip = why => { st.skipped[why] = (st.skipped[why] ?? 0) + 1; st.lastWhy = why; return null; };

  /** The pictures of this moment: Engine 3's four wave charts when they are there and fresh, else its three. An old one is called old. */
  function pictures(m, nowMs, bars1m) {
    const old = ms => (nowMs - ms > 2 * CANDLE_MS ? `, OLD: made ${Math.round((nowMs - ms) / 60000)} minutes ago, use the candles for where price is now` : "");
    if (charts && nowMs - charts.atMs <= 2 * CANDLE_MS) { const names = Object.keys(NEW_VIEWS).filter(k => charts.png[k]); return {images: names.map(k => charts.png[k]), charts: names.map(k => NEW_VIEWS[k]), pictures: []}; }
    if (!m?.pics?.views) return {images: [], charts: [], pictures: []};
    const names = Object.keys(OLD_VIEWS).filter(v => m.pics.views[v]);
    return {images: picturePngs(m, env).images, charts: names.map(v => `${OLD_VIEWS[v]}${old(m.pics.asOfMs)}`), pictures: pictureNumbers(m.pics, bars1m)};
  }
  /** A data call that fails or does not answer gives nothing back: it may never stop him for good. */
  const inTime = (fn, none) => { let t; return Promise.race([Promise.resolve().then(fn).then(v => v ?? none), new Promise(ok => { t = setTimeout(() => ok(none), dataMs); })]).catch(() => none).finally(() => clearTimeout(t)); };
  /** Written before every paid call: a restart, or a second server, does not pay for the same candle again, and a read that was cut off still counts. */
  const claimFile = path.join(dir, "paying.json"), readClaim = () => { try { return JSON.parse(readFileSync(claimFile, "utf8")); } catch { return null; } };
  const writeClaim = c => { try { mkdirSync(dir, {recursive: true}); writeFile(claimFile, JSON.stringify(c)); } catch { /* the limit in memory still holds */ } };
  async function look(triggers, m) {
    const nowMs = now(), bar = Math.floor(nowMs / CANDLE_MS), texts = x => sendTexts({dir, nowMs, env, send, log, ...x});
    st.looks++; st.lastLookAt = new Date(nowMs).toISOString();
    const open = Boolean(session(nowMs)?.open), justClosed = !open && Boolean(session(nowMs - 2 * CANDLE_MS)?.open);
    if (!open && !justClosed) return skip("MARKET_CLOSED");
    lastBar = bar;
    const missing = async (kind, text) => { st.lastError = text; await texts({missing: {kind, text, nowMs}}); return skip(kind); };
    const [inputs, bars1m] = await Promise.all([inTime(getInputs, null), inTime(getBars1m, [])]);
    const feed = inputs?.contract?.barContract, contract = feed?.code ?? null, live = getCounts();
    if (!live) return missing("COUNTS_UNREADABLE", "the counts your cards use cannot be read");
    if (!contract) return missing("NO_CONTRACT", "the live candles do not say which contract they are");
    // The same rule as the live cards (Sentinel #850): the contract of the live candles is confirmed by a setting, never guessed from the calendar.
    if (feed.live === true && feed.basis !== "FEED_ENV_OVERRIDE") return missing("CONTRACT_NOT_CONFIRMED", `nobody confirmed that the live candles are ${contract}`);
    if (contract !== contractAt(live.rolls, nowMs)) return missing("CONTRACT", `the live candles are ${contract} and the counts are ${contractAt(live.rolls, nowMs)}`);
    const switchedMs = Math.max(-Infinity, ...live.rolls.map(r => Date.parse(r.feedSwitchUtc)).filter(t => t <= nowMs));
    let {candles: bars10m, note} = addCandles({dir, contract, bars10m: inputs?.bars?.tenMinute ?? [], bars1m, nowMs, fromMs: switchedMs});
    // The 1-minute history is three days. A count can be older, so the longer 10-minute history is fetched once for each contract.
    if (getBars10m && asked10m !== contract) {
      const long = await inTime(getBars10m, null);
      if (long?.length) { ({candles: bars10m, note} = addCandles({dir, contract, bars10m: [...long, ...bars10m], nowMs, fromMs: switchedMs})); if (!note) asked10m = contract; } // not saved? then it is asked again every look
    }
    if (note) st.candleNote = note;
    const no = open ? notReadable({bars10m, nowMs, session}) : null;
    if (no) return missing("OLD_CANDLES", no);
    const zonesText = readZones() ?? "", base = {dir, live, bars10m, barContract: contract, nowMs, zonesText}, cards = trialCards(base);
    if (cards.error) return missing("TRIAL_FILES", cards.error);
    const {candles} = finishedCandles(bars10m, nowMs), records = readRecords(dir, nowMs), woke = wakeReasons({pack: cards.pack, records, tookOver: cards.tookOver, candles});
    const claim = readClaim();
    // A read that was cut off is written down as one, so the limit counts it for good.
    if (claim?.open && !running2(claim)) {
      const usd = Number.isFinite(claim.usd) ? claim.usd : CUT_OFF_USD;
      try { saveRecord(dir, {id: new Date(claim.atMs).toISOString(), asOf: new Date(claim.atMs).toISOString(), asOfMs: claim.atMs, status: "FAILED", error: "cut off before the answer came", triggers: claim.why ?? [], usd}); } catch { addUnsaved(nowMs, usd); }
      writeClaim({...claim, open: false});
    }
    const spend = spent(nowMs);
    await texts({pack: cards.pack, spend});
    if (!open) return skip("MARKET_CLOSED");
    const why = [...new Set([...woke, ...triggers])].filter(k => fired.get(k) !== bar && !(claim?.bar === bar && claim.why?.includes(k)));
    if (!why.length) return skip("SAME_CANDLE");
    const due = why.some(k => k !== "TEN_MIN_CLOSE") || regularSessionAzV1(nowMs) || offHoursReadDueV1(nowMs, S.offHoursEveryMin);
    if (!due) return skip("NOT_DUE");
    if (spend.stop) return skip("DAILY_LIMIT");
    why.forEach(k => fired.set(k, bar));
    for (const [k, b] of fired) if (b < bar - 1) fired.delete(k);
    myClaim = {bar, why: [...new Set([...(claim?.bar === bar ? claim.why : []), ...why])], atMs: nowMs, usd: CUT_OFF_USD, open: true};
    writeClaim(myClaim);
    const pics = pictures(m, nowMs, bars1m), diary = updateDiary({dir, records, candles, contract}), since = candleStartMs(bars10m[0]);
    const record = await readOnce({...base, ...pics, session, records, diary, triggers: why, tookOver: cards.tookOver, ask: call, story: m?.pics?.context?.story ?? [], tv: readTv(since) ?? [], levels18: inputs?.engine18Levels ?? null,
      mayAskAgain: r => !spent(nowMs, r.usd).stop});
    writeClaim({...myClaim, open: false});
    latest = record; st.reads++; st.lastError = record.error ?? null; st.lastWhy = record.status;
    if (record.notSaved) addUnsaved(nowMs, record.usd);
    if (record.historyTooShort) await texts({missing: {kind: "HISTORY", text: "there are not enough saved candles to measure the count on your card", nowMs}}); else if (!record.error) await texts({pack: cards.pack, enough: true});
    if (record.notSaved) log(`[wave-reader-v2] his record was not saved: ${record.notSaved}`);
    updateDiary({dir, records: [...records, record], candles, contract});
    return record;
  }
  /** Never throws. While one look runs the next waits, and only one waits. */
  async function run(triggers, m) {
    if (!on) return null;
    if (running) { pending = {triggers: [...new Set([...(pending?.triggers ?? []), ...triggers])], m}; return null; }
    running = true;
    try {
      const early = CANDLE_MS + SETTLE_MS + 1000 - (now() % CANDLE_MS) - CANDLE_MS;
      if (early > 0) await wait(early);
      return await look(triggers, m);
    } catch (err) { st.lastError = short(err); log(`[wave-reader-v2] ${st.lastError}`); return skip("ERROR"); } finally {
      running = false;
      if (pending) { const p = pending; pending = null; Promise.resolve().then(() => run(p.triggers, p.m ?? getLatestPicture())); }
    }
  }
  // ---- the chat (chat.js): one question at a time, on a copy of his files. It changes nothing but the chat's own files. ----
  const waiting = []; let talking = false, lastId = 0;
  /** His page of this moment, made on the copy. Outside market hours it is the page of the last candle. {page, note}; it never throws. */
  async function chatPage(nowMs) {
    const inputs = await inTime(getInputs, null), contract = inputs?.contract?.barContract?.code ?? null, live = getCounts();
    if (!live || !contract) return {page: "", note: "The live candles cannot be read now, so you have only your own records and the chat."};
    return onCopy(dir, async copy => {
      const fromMs = Math.max(-Infinity, ...live.rolls.map(r => Date.parse(r.feedSwitchUtc)).filter(t => t <= nowMs));
      const {candles: bars10m} = addCandles({dir: copy, contract, bars10m: inputs?.bars?.tenMinute ?? [], bars1m: await inTime(getBars1m, []), nowMs, fromMs}), open = Boolean(session(nowMs)?.open);
      const s = await prepareRead({dir: copy, live, bars10m, barContract: contract, nowMs, zonesText: readZones() ?? "", records: readRecords(dir, nowMs), advice: [], levels18: inputs?.engine18Levels ?? null, triggers: ["CHAT"], session: t => (open ? session(t) : {open: true, openedAtMs: t})});
      return s.error ? {page: "", note: `Your page could not be made (${s.error}).`} : {page: s.page, note: open ? null : "The market is closed. The last candle on your page is the last one there is."};
    }).catch(err => ({page: "", note: `Your page could not be made (${short(err)}).`}));
  }
  async function answerNext() {
    if (talking || !waiting.length) return;
    talking = true;
    const message = waiting[0], line = o => ({id: `${message.id}-a`, atMs: now(), from: "BOT", replyTo: message.id, ...o});
    let out;
    try {
      const nowMs = now(), {page, note} = await chatPage(nowMs), history = readChat(dir, nowMs).filter(m => m.id !== message.id);
      const r = await call({system: `${ORDERS}\n\n${rulebook({examples: false})}\n\n${CHAT_ORDERS}`, text: chatText({page, note, records: readRecords(dir, nowMs), history, message})}), text = cleanAnswer(r.text);
      out = line({text: text || "I have no answer to that.", usd: r.usd ?? 0, model: r.model ?? null});
    } catch (err) { out = line({text: "I could not answer. Please ask me again.", failed: true, error: short(err), usd: err?.usd ?? 0}); log(`[wave-reader-v2 chat] ${short(err)}`); }
    try { addLine(dir, out); } catch (err) { st.lastError = `chat not saved: ${short(err)}`; }
    waiting.shift(); talking = false;
    answerNext();
  }
  /** {ok, id} at once; the answer comes in chatLog(). */
  function say({from, text} = {}) {
    if (!on) return {ok: false, why: "he is switched off"};
    const nowMs = now(), why = refuse({from, text}, {today: chatToday(dir, nowMs), waiting: waiting.length});
    if (why) return {ok: false, why};
    const m = {id: `${nowMs}-${++lastId}`, atMs: nowMs, from, text: text.trim()};
    try { addLine(dir, m); } catch { return {ok: false, why: "the message could not be saved"}; }
    waiting.push(m); answerNext();
    return {ok: true, id: m.id};
  }
  /** After a restart, checked on his clock: a question that was cut off is told, and counts for what it may have cost. */
  const closeOpen = () => { try { for (const m of leftOpen(dir, now())) if (!waiting.some(w => w.id === m.id)) addLine(dir, {id: `${m.id}-r`, atMs: now(), from: "BOT", replyTo: m.id, text: "I was restarted before I could answer. Please ask me again.", failed: true, usd: CUT_OFF_USD}); } catch (err) { log(`[wave-reader-v2 chat] ${short(err)}`); } };
  const chatLog = () => ({messages: readChat(dir, now()).slice(-CHAT.shown).map(({id, atMs, from, text, replyTo, failed}) => ({id, atMs, from, text, ...(replyTo ? {replyTo} : {}), ...(failed ? {failed} : {})})), thinking: waiting.length > 0, today: {...chatToday(dir, now()), limitUsd: CHAT.usdADay, limitQuestions: CHAT.mostADay}});
  /** His own clock: 150 seconds after a close, when nobody called him for that candle. */
  const tick = () => (now() % CANDLE_MS >= 150000 && lastBar !== Math.floor(now() / CANDLE_MS) && !running ? run(["TEN_MIN_CLOSE"], getLatestPicture()) : null);
  return {
    start() { if (on && !timer) { closeOpen(); timer = setInterval(() => { closeOpen(); tick(); }, 60000); timer.unref?.(); } }, stop() { clearInterval(timer); timer = null; }, tick,
    dir, onPicture: m => run([m?.wake ? ALWAYS[0] : "TEN_MIN_CLOSE"], m), wake: (m = null) => run(ALWAYS, m ?? getLatestPicture()),
    /** Engine 3's four wave charts: its job calls this with {info, png: {wave4h, wave1h, wave15m, wave10m}}. */
    onCharts: ({info, png} = {}) => { const atMs = Date.parse(info?.asOf ?? "") || Number(info?.asOfMs) || null; if (png && atMs) charts = {atMs, png}; },
    say, chatLog,
    status: () => ({...st, running, model: S.model, spending: on ? spent(now()) : null}),
    latest: () => latest ?? (on ? readRecords(dir, now()).at(-1) ?? null : null), latestOldShape() { return oldShape(this.latest()); },
    records: days => readRecords(dir, now(), {days}), diary: () => readDiary(dir),
    scorecard: (days = 14) => scorecard({records: readRecords(dir, now(), {days}), diary: readDiary(dir), candles: finishedCandles(addedCandles(dir), now()).candles, nowMs: now()}),
  };
}
const addedCandles = dir => { try { return JSON.parse(readFileSync(`${dir}/candles-10m.json`, "utf8")).candles ?? []; } catch { return []; } };
