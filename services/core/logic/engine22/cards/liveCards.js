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
  return {...card, ...stop, stage: `${NAME}_${card.stage}`, headline: `${card.headline} (${made})`,
    ...(card.levels.length ? {levelsLabel: `${NAME} ${card.activeWave} ${card.direction}${ruler ? `, ${ruler}` : ""}`} : {}),
    ...(line ? {structuralReference: line.price, structuralReferenceLabel: line.label} : {}),
    ownerDirected: c.madeBy === "owner", callBy: c.madeBy === "owner" ? "BRIAN" : "WAVE_READER_V2", callStatus: "CANDIDATE", botCard: true,
    transitionState: "CURRENT", transitionId: null, watching: false, watchStatus: "NO_KILL_RULE_REGISTERED", proposedAlternate: null};
}
const publishedMs = card => Math.max(...[card?.publishFromUtc, card?.publishedAtUtc, card?.ownerDecision?.fromUtc].map(x => Date.parse(x ?? "")).filter(Number.isFinite), -Infinity);

/** The Minute card from Brian's newest count, or null: the old card stays while it holds that count already, or when nothing newer is saved. */
function minuteCard(pack, old, good) {
  const c = pack.cards.minute, from = Date.parse(c?.publishFromUtc ?? "");
  if (c?.madeBy !== "owner" || !(from > publishedMs(old))) return null;
  const {contractGuard: _g, killRule: _k, ...card} = dress(c, legacyCard(c, good), "minute");
  return {...card, ...(old?.killRule ? {killRule: old.killRule} : {})};
}
/** The Minor card while Brian's Minute waves make its wave 1. Brian, 12/22 15:07: a running wave 1 shows no fib boxes, only where it started, its way and
 *  its wrong-if line. That line and the stop line stay exactly as they are on the old card. Null when his Minute count is not part of Minor wave 1. */
function minorCard(pack, old, document) {
  const c = pack.cards.minute, from = Date.parse(c?.publishFromUtc ?? "");
  // The start comes from his saved count: a broken card carries no waves, and the old boxes must not come back when a count breaks.
  const saved = (document?.counts ?? []).filter(x => x?.degree === "minute" && x.madeBy === "owner" && Date.parse(x.publishFromUtc) === from).at(-1);
  const start = saved?.points?.[0], p = saved?.parent;
  if (old?.activeWave !== "W1" || p?.degree !== "minor" || String(p.wave) !== "1" || !Number.isFinite(start?.price)) return null;
  const now = c.status === "RUNNING" && c.running ? `Minute wave ${c.running.wave} ${String(c.running.direction).toLowerCase()} is running now`
    : c.status !== "BROKEN" && c.status !== "PROBLEM" && saved.points.length === 6 ? "Minute wave 5 is marked done" : "the Minute count needs a new look";
  const [dateAz, timeAz] = String(start.at ?? "").split(" "), at = {price: start.price, ...(dateAz && timeAz ? {dateAz, timeAz} : {})};
  return {start: at, waveStart: at, headline: `MINOR 1 UP from ${money(start.price)} (Brian's count)`, levels: [], fibMethod: null,
    waves: [{wave: 1, mark: "1", from: at, to: null, status: "DEVELOPING"}], innerDegree: {degree: "minute", label: `Minute 1 to 5; ${now}`},
    note: "Minor 1 is done when Minute 5 is done. Then Minor 2 down, with its pullback boxes", next: {status: "AFTER_W1", label: "Minor 2 down, after Minute 5 is done", rows: [], levels: []}};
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
    const minute = minuteCard(pack, old.minute, good);
    if (minute) { const {killRule, ...rest} = minute; cards.minute = {...(move ? inContract(rest, move) : rest), ...(killRule ? {killRule} : {})}; } // the old stop line is in the cards' contract already
    const minor = minute ? minorCard(pack, old.minor, counts.document) : null;
    if (minor) cards.minor = {...old.minor, ...(move ? inContract(minor, move) : minor)};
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
