// Engine 22 wave cards: the bot's Submicro and Micro counts on the live cards. OFF unless ENGINE22_BOT_CARDS_LIVE is "on".
// Brian, 12/28 12:58 AZ: "we agreed on micro and sub-micro will be updating the charts, not me."
//
// On = the Submicro and Micro cards everybody reads (dashboard, Engine 3, Engine 29, the count gate) are built by the card builder from the counts
// Wave Reader V2 saved. A new count is saved numbers: no code change, no merge, no restart. Every card above Minor stays as it is.
// - Minute (Brian, 12/30: Minute 3 done, wave 4 down): his own Minute count, from the moment he gives one that is newer than the one on the old card. So a
//   new Minute count is saved numbers too. It never adds a stop to new trades: its stop line stays exactly as it is on the old card.
// - Both cards change together or not at all, so a Submicro never stands inside another Micro than the one shown.
// - A count put on the old cards by hand wins until the bot has that same decision in his own counts (wave-counts.json hands it to him). A later save of
//   his that never saw it does not count.
// - Nothing started yet, or the prices are not in one contract: the old cards stay. Anything that goes wrong after he started: a problem on both cards,
//   never quietly an older count (rule 9).
// - Only a settled card may be traded on. `notUsable` names every card that is broken, not proven, a problem, without a count or not checked, and the
//   count gate then stops new trades (the Broken Count Rule, Brian 12/23), whatever the shape, until price proves an idea or a new count is in.
//   A good count has the stop line Brian took off on 12/14, as on the old cards.
// Reads the bot's files and never writes them. The old cards are in the owner contract (ESZ6) and get their chart price later, so these do too.
// Never throws.
import fs from "node:fs";
import path from "node:path";
import {buildWaveCards} from "./buildWaveCards.js";
import {openMemory} from "./cardMemory.js";
import {lostMemory, readCounts} from "./countStore.js";
import {legacyCard} from "./legacyShapes.js";
import {convertPrice} from "./priceFrame.js";
import {renderCardText} from "./renderCardText.js";
import {DEGREE_NAMES, INTRADAY, money} from "./waveNames.js";
import {ZONE_FILE} from "./zones.js";

export const LIVE_SWITCH = "ENGINE22_BOT_CARDS_LIVE";
export const botCardsLiveOn = (env = process.env) => String(env?.[LIVE_SWITCH] ?? "").trim().toLowerCase() === "on";
const LIVE_WINDOW_MS = 30 * 60000; // same as the live touch, gate and alert layers
const PRICE_IN_TEXT = /\b\d{4,5}\.\d{2}\b/g; // always written with two decimals; points under 1000 are lengths and stay
const read = (io, file) => { try { return io.readFileSync(file, "utf8"); } catch { return null; } };
const barMs = b => { const v = b?.time ?? b?.t; return typeof v === "number" ? (v < 1e11 ? v * 1000 : v) : Date.parse(v ?? ""); };

/** The bot keeps a longer candle history than one snapshot carries. The snapshot's own candles win. */
function allCandles(io, dir, contract, bars10m) {
  let saved = [];
  try { const f = JSON.parse(io.readFileSync(path.join(dir, "candles-10m.json"), "utf8")); if (f.contract === contract && Array.isArray(f.candles)) saved = f.candles.filter(Boolean); } catch { /* only the snapshot's */ }
  const by = new Map();
  for (const b of [...saved, ...(bars10m ?? [])]) { const t = barMs(b); if (Number.isFinite(t)) by.set(t, b); }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b);
}
/** The same card in another contract: every price, and every price inside a text. displayPrice is left out: the roll layer adds it. */
function inContract(node, move) {
  if (Array.isArray(node)) return node.map(x => inContract(x, move));
  if (typeof node === "string") return node.replace(PRICE_IN_TEXT, m => money(move(Number(m))));
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "displayPrice" || k === "displayContract") continue;
    out[k] = PRICE_KEYS.has(k) && typeof v === "number" ? move(v) : inContract(v, move);
  }
  return out;
}
const PRICE_KEYS = new Set(["price", "close", "line", "startPrice", "structuralReference"]);

/** What today's readers and the dashboard need on top of legacyCard, and the stop line of a count that is not good. */
function dress(c, card, degree) {
  const NAME = DEGREE_NAMES[degree].toUpperCase(), b = c.broken ?? null, made = c.madeBy === "bot" ? "BOT COUNT, not proven" : "Brian's count";
  const bad = c.status === "BROKEN" || c.status === "NOT_PROVEN";
  const line = card.readerInvalidation ?? null, ruler = card.ruler?.label ?? null;
  const stop = bad && b ? {killRule: {price: b.price, type: `CLOSE_${b.side}`, timeframe: "10m", rule: `10m close ${b.side.toLowerCase()} ${money(b.price)}`, armedFromUtc: new Date(Date.parse(b.closeAtUtc) - 600000).toISOString(),
    label: "The count broke: no new trades until price proves an idea or a new count is in"}} : {};
  // The furthest price so far is a node on the chart: it needs the start time of its candle.
  const far = Object.fromEntries(["lowSoFar", "highSoFar"].filter(k => card[k]).map(k => [k, {...card[k], ...azOf(Date.parse(card[k].atUtc ?? "") - 600000)}]));
  return {...card, ...far, ...stop, stage: `${NAME}_${card.stage}`, headline: `${card.headline} (${made})`,
    ...(card.levels.length ? {levelsLabel: `${NAME} ${card.activeWave} ${card.direction}${ruler ? `, ${ruler}` : ""}`} : {}),
    ...(line ? {structuralReference: line.price, structuralReferenceLabel: line.label} : {}),
    ownerDirected: c.madeBy === "owner", callBy: c.madeBy === "owner" ? "BRIAN" : "WAVE_READER_V2", callStatus: "CANDIDATE", botCard: true,
    transitionState: "CURRENT", transitionId: null, watching: false, watchStatus: "NO_KILL_RULE_REGISTERED", proposedAlternate: null};
}
const publishedMs = card => Math.max(...[card?.publishFromUtc, card?.publishedAtUtc, card?.ownerDecision?.fromUtc].map(x => Date.parse(x ?? "")).filter(Number.isFinite), -Infinity);

/** What the live Minute and Minor cards show. A close past a line of Brian's own count does not take his waves and boxes off (Brian, 12/31 11:08: "doesn't
 *  mean you need to delete them"). The card keeps them, says which line was crossed, and is not settled. The count itself stays broken for the bot,
 *  and Brian decides what comes next. */
function keepHis(c) {
  if (c?.status !== "BROKEN" || !c.kept) return c;
  const {kept, broken, ...rest} = c, card = {...rest, ...kept, broken: null, lineCrossed: broken};
  return {...card, text: renderCardText(card)};
}
/** The Minute card from Brian's newest count, or null: the old card stays while it holds that count already, or when nothing newer is saved. */
function minuteCard(pack, old, good) {
  const c = pack.cards.minute, from = Date.parse(c?.publishFromUtc ?? ""), x = c?.lineCrossed ?? null;
  if (c?.madeBy !== "owner" || !(from > publishedMs(old))) return null;
  const {contractGuard: _g, killRule: _k, ...card} = dress(c, legacyCard(x ? {...c, settled: true} : c, good), "minute");
  const crossed = l => (l && l.price === x.price ? {...l, status: "BROKEN"} : l);
  if (x) Object.assign(card, {settled: false, lineCrossed: x, invalidation: crossed(card.invalidation), hardLimit: crossed(card.hardLimit), headline: `${card.headline}. LINE CROSSED: 10m close ${money(x.close)} ${String(x.side).toLowerCase()} ${money(x.price)}. Brian decides`});
  return {...card, ...(old?.killRule ? {killRule: old.killRule} : {})};
}
/** The Minor card while Brian's Minute waves make its wave 1. Minor 1 ends where Minute 5 ends, so its fibs (Brian, 12/31 07:34) are the length of Minute
 *  wave 1, times each ratio, from the end of Minute wave 4: the furthest price so far while wave 4 runs, so they move with a new low. When wave 3 is
 *  shorter than wave 1, wave 5 must stay shorter than wave 3: that price is the last box and nothing past it is shown. Before wave 4, after wave 5, or
 *  when the Minute card is a problem: no boxes. A crossed line does not take them off. The wrong-if line and the stop line stay exactly as they are on the old card.
 *  Null when his Minute count is not part of Minor wave 1. All prices are in the contract of the candles. */
const MINOR_1_FIBS = Object.freeze([0.382, 0.5, 0.618, 0.786]);
const azOf = ms => (Number.isFinite(ms) ? (([d, t]) => ({dateAz: d, timeAz: t.slice(0, 5)}))(new Date(ms - 7 * 3600000).toISOString().split("T")) : {}); // Arizona is UTC-7 all year
function minorFibs(c, pts, bars, nowMs) {
  const w = c.status === "RUNNING" ? c.running?.wave : null, p = pts.map(x => x.price);
  if (!(p[1] > p[0])) return null; // Minor 1 goes up: a Minute count down gives it no boxes
  if (!["4", "5"].includes(w) || ![0, 1, 2, 3].every(i => Number.isFinite(p[i]))) return null;
  const from = w === "4" ? c.furthest?.price : p[4], fromMs = w === "4" ? Date.parse(c.furthest?.atUtc ?? "") : Date.parse(`${String(pts[4].at).replace(" ", "T")}:00-07:00`) + 600000; // after that candle closed
  if (!Number.isFinite(from) || !Number.isFinite(fromMs)) return null;
  const one = p[1] - p[0], three = p[3] - p[2], limit = three < one ? from + three : null;
  const after = bars.map(b => ({t: barMs(b), far: Number(b.high ?? b.h)})).filter(b => b.t >= fromMs && b.t + 600000 <= nowMs && Number.isFinite(b.far));
  const box = (key, ratio, label, x) => {
    const price = Math.round(x * 4) / 4, hit = after.find(b => b.far >= price);
    return {key, ratio, label, price, status: hit ? "TOUCHED" : "WATCH", levelType: ratio === null ? "WAVE_5_LIMIT" : "W5_EXTENSION", notWaveEnding: true, displayOnly: true,
      ...(hit ? {touchEvidenceAvailable: true, touchEvidenceType: "ES_10M_COMPLETED_OHLC", touchBarStartUtc: new Date(hit.t).toISOString()} : {})};
  };
  return {from, sure: w === "5", one, levels: [...MINOR_1_FIBS.map(r => box(`minor1.r${Math.round(r * 1000)}`, r, r.toFixed(3), from + one * r)).filter(l => limit === null || l.price < limit),
    ...(limit === null ? [] : [box("minor1.limit", null, "LIMIT", limit)])]};
}
function minorCard(pack, old, {document, contract, bars, nowMs}) {
  const c = pack.cards.minute, from = Date.parse(c?.publishFromUtc ?? "");
  // The start comes from his saved count: a broken card carries no waves, and the old boxes must not come back when a count breaks.
  const saved = (document?.counts ?? []).filter(x => x?.degree === "minute" && x.madeBy === "owner" && Date.parse(x.publishFromUtc) === from).at(-1), p = saved?.parent;
  if (old?.activeWave !== "W1" || p?.degree !== "minor" || String(p.wave) !== "1" || !Number.isFinite(saved?.points?.[0]?.price)) return null;
  const pts = saved.points.map(x => (Number.isFinite(x?.price) ? {...x, price: convertPrice(x.price, x.contract ?? contract, contract, document.rolls ?? [])} : {}));
  const now = c.status === "RUNNING" && c.running ? `Minute wave ${c.running.wave} ${String(c.running.direction).toLowerCase()} is running now${c.lineCrossed ? ", but its line was crossed" : ""}`
    : c.status !== "BROKEN" && c.status !== "PROBLEM" && pts.length === 6 ? "Minute wave 5 is marked done" : "the Minute count needs a new look";
  const [dateAz, timeAz] = String(pts[0].at ?? "").split(" "), at = {price: pts[0].price, ...(dateAz && timeAz ? {dateAz, timeAz} : {})}, f = minorFibs(c, pts, bars, nowMs), levels = f?.levels ?? [];
  const label = f ? `MINOR 1 UP, WHERE MINUTE 5 CAN END: ${f.sure ? "FROM THE MINUTE 4 END" : "IF MINUTE 4 ENDED AT"} ${money(f.from)}, MINUTE WAVE 1 = ${money(f.one)} POINTS` : "Minor 2 down, after Minute 5 is done";
  return {start: at, waveStart: at, headline: `MINOR 1 UP from ${money(at.price)} (Brian's count)`, levels, fibMethod: f ? "MINUTE_W5_FROM_W4_TIMES_W1" : null, ...(f ? {levelsLabel: label} : {}), touchesByCard: true,
    waves: [{wave: 1, mark: "1", from: at, to: null, status: "DEVELOPING"}], innerDegree: {degree: "minute", label: `Minute 1 to 5; ${now}`},
    note: "Minor 1 is done when Minute 5 is done. Then Minor 2 down, with its pullback boxes",
    next: f ? {status: "NOW", label, levels: [], rows: [{row: "NOW", status: "IN_PROGRESS", wave: "W1", mark: "1", direction: "UP", numbersPublished: true, displayOnly: true, levels, label}]}
      : {status: "AFTER_W1", label, rows: [], levels: []}};
}
/** Did the bot get the count that is on the old card by hand? Yes when his file holds a count of that size he did not save himself, from that moment or later. */
const knowsHandCount = (doc, degree, handMs) => (doc.counts ?? []).some(c => c.degree === degree && !(c.madeBy === "bot" && c.savedBy) && Date.parse(c.publishFromUtc) >= handMs);
/** Did he ever start here? His day records and candles are written with his counts, so they still tell when the counts are gone. The chat (waveReaderV2/chat.js)
 *  is no start: somebody may have talked to him before his first look. */
const startedBefore = (io, dir) => { try { return io.readdirSync(dir).some(f => f !== "chat"); } catch { return false; } };
/** The alarm that repeats until Brian recounts is for his counts. When only the bot's cards are the reason, the bot recounts: one text, no repeats. */
export function onlyBotCardsDown({botCards, countGate, countHealth}) {
  if (botCards?.status !== "LIVE") return false;
  const reasons = countGate?.status === "OK" ? [] : countGate?.reasons ?? ["?"], dead = countHealth?.dead ?? [];
  return reasons.length + dead.length > 0 && reasons.every(r => /^(KILLED|BOT_COUNT_NOT_USABLE):(micro|submicro)$/.test(r)) && dead.every(d => INTRADAY.includes(d));
}

/** currentWavelength with the two cards replaced, or the same object. {currentWavelength, botCards: {status, reason?, notUsable?} | null}. */
export function applyBotCards({currentWavelength, env = process.env, dir, paths, chartCandles10m = [], guard = null, currentPrice = null, evaluationTimeMs = null, nowMs = Date.now(), zoneFile = ZONE_FILE, io = fs} = {}) {
  if (!botCardsLiveOn(env)) return {currentWavelength, botCards: null};
  const stay = reason => ({currentWavelength, botCards: {status: "OLD_CARDS", reason}}), old = currentWavelength?.ownerNov29LowerDegree;
  let ready = false;
  const show = (pack, counts, move) => {
    const good = {stopLine: counts.document?.stopNewTradesLine ?? null, evaluatedAtUtc: pack.evaluatedAtUtc}, cards = {};
    for (const d of INTRADAY) { const {contractGuard: _g, ...card} = dress(pack.cards[d], legacyCard(pack.cards[d], good), d); cards[d] = move ? inContract(card, move) : card; }
    // Minute and Minor stand apart: a bad price or contract in his Minute count never touches Micro, Submicro or the gate.
    let minute = null;
    try {
      const his = {...pack, cards: {...pack.cards, minute: keepHis(pack.cards.minute)}};
      minute = minuteCard(his, old.minute, good);
      const minor = minute ? minorCard(his, old.minor, {document: counts.document, contract: guard.barContract, bars: allCandles(io, dir, guard.barContract, chartCandles10m), nowMs: evaluationTimeMs}) : null;
      const inOld = card => { const {killRule, ...rest} = card; return {...(move ? inContract(rest, move) : rest), ...(killRule ? {killRule} : {})}; }; // the old stop line is in the cards' contract already
      const shown = {...(minute ? {minute: inOld(minute)} : {}), ...(minor ? {minor: {...old.minor, ...(move ? inContract(minor, move) : minor)}} : {})};
      Object.assign(cards, shown);
    } catch (err) {
      const text = `Problem: the Minute count cannot be shown: ${String(err?.message ?? err).slice(0, 160)}`, c = pack.cards.minute;
      const {contractGuard: _g, killRule: _k, ...card} = dress({...c, status: "PROBLEM", settled: false, problem: {text}}, legacyCard({...c, status: "PROBLEM", settled: false, problem: {text}}, good), "minute");
      cards.minute = {...card, ...(old.minute?.killRule ? {killRule: old.minute.killRule} : {})};
      if (old.minor?.activeWave === "W1") cards.minor = {...old.minor, headline: "MINOR 1 UP: the Minute count needs a new look", levels: [], fibMethod: null, touchesByCard: true, next: {status: "AFTER_W1", label: "The Minute count needs a new look", rows: [], levels: []}};
    }
    return {currentWavelength: {...currentWavelength, ownerNov29LowerDegree: {...old, ...cards}},
      botCards: {status: "LIVE", revision: counts.revision ?? null, notUsable: INTRADAY.filter(d => pack.cards[d].settled !== true),
        degrees: Object.fromEntries(INTRADAY.map(d => [d, {status: pack.cards[d].status, settled: pack.cards[d].settled === true, notSettledBecause: pack.cards[d].notSettledBecause ?? []}]))}};
  };
  try {
    if (!old) return stay("there are no live cards to replace");
    if (!(Number.isFinite(evaluationTimeMs) && Math.abs(nowMs - evaluationTimeMs) <= LIVE_WINDOW_MS)) return stay("looking back: only the live cards come from the bot");
    if (guard?.status !== "OK" || !guard.barContract || !guard.anchorContract) return stay("the candles and the cards are not in one contract");
    const memory = openMemory({file: paths.memoryPath, io}), counts = readCounts({storePath: paths.storePath, lastRevision: memory.data.countRevision ?? 0, io});
    if (counts.state === "MISSING" && memory.status === "NEW" && !startedBefore(io, dir)) return stay("the bot has not started his counts yet");
    ready = true;
    lostMemory(memory, counts);
    memory.rolls = counts.document?.rolls ?? null;
    const pack = buildWaveCards({document: counts.document, documentError: counts.error, bars10m: allCandles(io, dir, guard.barContract, chartCandles10m), barContract: guard.barContract, currentPrice, evaluationTimeMs, zonesText: read(io, zoneFile), memory});
    for (const d of INTRADAY) if (counts.document && Number.isFinite(publishedMs(old[d])) && !knowsHandCount(counts.document, d, publishedMs(old[d]))) return stay(`${DEGREE_NAMES[d]}: the bot does not have the newer count that was put on the card by hand`);
    const rolls = counts.document?.rolls ?? [];
    return show(pack, counts, counts.document && guard.barContract !== guard.anchorContract ? p => convertPrice(p, guard.barContract, guard.anchorContract, rolls) : null);
  } catch (err) {
    const why = `the bot's cards could not be built: ${String(err?.message ?? err).slice(0, 200)}`;
    if (!ready) return stay(why);
    try { return show(buildWaveCards({documentError: why, evaluationTimeMs}), {}, null); } catch { return stay(why); }
  }
}
