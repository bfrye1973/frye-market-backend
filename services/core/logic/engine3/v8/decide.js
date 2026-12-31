// Engine 3 — the decision (docs/engines/ENGINE3.md, Brian's page of Dec 30 2026). LIVE on PAPER: Engine 6 v2 reads this record.
//
//   strategy1/esMasterLine.js  first of all: only while the 30-minute ES Master line is yellow
//   rules.js      rules 1 to 4: in the zone · right side of the midline · right side of the 10m 10 EMA · with Submicro
//   stayOut.js    his stay-out decisions: dead count, wave 5 at its end, back and forth, fast 1-hour move, old data
//   afterClose.js after a closed trade: price comes within 10 points of the midline first
//   strategy1Stop.js  rule 5: the stop, 40 points from the entry
//   strategy1/indexAlignment.js  rule 6: 5 of 8 indexes agree in stock hours, 3 of 5 at night. Written down only: it blocks nothing until config.js indexRuleBlocks is true
//
// The GO: rules 1 to 4 are all true on the last completed 10-minute candle and no lock is on. It starts at that candle's close and
// lasts 60 minutes. It is written to the GO list (`ledger`, kept by the caller) so a restart does not start it again.
// It ends sooner when a 10-minute close breaks rule 1, 2 or 3 · Submicro turns the other way · the count is dead ·
// the line is no longer yellow · the trade closes.
// One GO per setup: a setup is the unbroken run of 10-minute closes that fit rules 1 to 3. After 60 minutes the next GO needs a new one.
// Never reads Engine 4, never sizes, never routes an order. Pure: no network, no disk.

import { strategy1StopPrice } from "../../strategy1/strategy1Stop.js";
import { V8_CONFIG, V8_VERSION, V8_RECORD_SCHEMA } from "./config.js";
import { SIDES, OPP, fin, num, r2, completed, zoneOf, emaOf, candleFits, fourRules, submicroSide, entryArea } from "./rules.js";
import { stayOut, countLock, trendLine, backAndForth } from "./stayOut.js";
import { afterClose } from "./afterClose.js";
import { indexCheck, indexLock } from "../../strategy1/indexAlignment.js";

const MIN = 60000;
const ON = new Set(["yes", "true", "on", "1"]);
export const engine3V8Enabled = (env = process.env) => ON.has(String(env?.ENGINE3_V8_ENABLED ?? "").trim().toLowerCase());

const iso = (ms) => (fin(ms) ? new Date(ms).toISOString() : null);
const azTime = (ms) => (fin(ms) ? `${new Date(ms - 7 * 3600e3).toISOString().slice(11, 16)} AZ` : "?");
export const goKey = (z, side, startMs) => `${z.id}|${side}|${startMs}`;

/** Every rule and lock at one moment, and which sides are open. */
export function cage({ z, bar, ema, engine22, trend, negotiating = false, afterTrade = { open: true, detail: "no closed trade" }, health = [], line = null, indexes = null }, cfg = V8_CONFIG) {
  const locks = [...SIDES.flatMap((side) => fourRules(side, { z, bar, ema, engine22 }, cfg)), ...stayOut({ health, engine22, trend, negotiating, afterTrade, line }), ...(cfg.indexRuleBlocks ? SIDES.map((side) => indexLock(side, indexes)) : [])];
  const open = (side) => locks.every((l) => l.pass || (l.side && l.side !== side));
  const { state, detail } = countLock(engine22);
  return { allowed: { LONG: open("LONG"), SHORT: open("SHORT") }, engine22: { state, detail }, trend, locks };
}

/** When the current setup on this side began: the close of the first candle in the unbroken run that fits rules 1 to 3, or null. */
export function setupStart(side, ten, emas, z) {
  let i = ten.length;
  while (i > 0 && candleFits(side, ten[i - 1], emas[i - 1], z) && (i === ten.length || ten[i - 1].closeTimeMs === ten[i].startMs)) i--;
  return i < ten.length ? ten[i].closeTimeMs : null;
}

/**
 * @param zone       the owner zone Engine 26 names { low, high, midline?, id } or null
 * @param bars10m    10-minute candles, about two days (only completed ones are used)
 * @param bars5m     5-minute candles (only for the midline hit after a closed trade)
 * @param now        ms
 * @param engine22   { countKilled: true|false|null, reason?, submicro: { wave, direction, complete, levels } }
 * @param line       esMasterLineAt(...) for the last finished 30-minute candle (strategy1/esMasterLine.js); not ok = no new trade
 * @param indexes    readIndexAlignment(...): how many indexes are on each side (strategy1/indexAlignment.js); written down, see cfg.indexRuleBlocks
 * @param lastTrade  lastTradeFrom(journal trades); null = that rule is not applied (a replay without trades)
 * @param ledger     the GO list: [{ key, side, startMs, status: LIVE|ENDED, reason, atMs }] and the after-a-trade state
 * @param identity   { contract, contractSource, candidateId, zoneId, visitId } passed through for Engine 6
 * @returns the record; the caller adds `ledgerUpdates` to its list
 */
export function decideV8({ zone = null, bars10m = [], bars5m = [], now = Date.now(), engine22 = null, line = null, indexes = null, lastTrade = null, ledger = [], identity = null } = {}, cfg = V8_CONFIG) {
  const z = zoneOf(zone), ten = completed(bars10m, now, 10), five = completed(bars5m, now, 5), bar = ten.at(-1) ?? null;
  const emas = emaOf(ten, cfg.emaLen10m), ema = emas.length >= cfg.emaLen10m ? emas.at(-1) : null;
  const book = new Map((Array.isArray(ledger) ? ledger : []).filter((e) => e?.key).map((e) => [e.key, e]));
  const health = [];
  if (!z) health.push("NO_ZONE");
  if (!bar) health.push("NO_10M_CANDLES"); else if (now - bar.closeTimeMs > cfg.maxBarAgeMin * MIN) health.push("STALE_10M_CANDLES");
  const healthy = health.length === 0;

  const afterTrade = afterClose({ lastTrade, z, five, book, now }, cfg);
  const trend = trendLine(ten, cfg), negotiating = backAndForth(ten, z, cfg);
  const cg = cage({ z, bar, ema, engine22, trend, negotiating, afterTrade, health, line, indexes }, cfg);

  // ---- the GO list: end what is over, then see if a new one starts ----
  const ledgerUpdates = [...afterTrade.updates];
  const save = (e) => { book.set(e.key, e); ledgerUpdates.push(e); };
  const gos = () => [...book.values()].filter((e) => !e.kind && SIDES.includes(e.side) && fin(num(e.startMs)));
  const going = submicroSide(engine22);
  const over = (e) => {
    if (engine22?.countKilled === true) return "ENGINE22_COUNT_KILLED";
    if (fin(afterTrade.closedAtMs) && e.startMs < afterTrade.closedAtMs) return "TRADE_CLOSED";
    if (line?.ok === true && line.color !== "YELLOW") return `LINE_TURNED_${line.color}`;
    if (now - e.startMs >= cfg.goMaxNoFillMin * MIN) return "LASTED_60_MIN";
    if (!healthy) return null; // missing data ends nothing; it only stops new entries
    if (e.key !== goKey(z, e.side, e.startMs) || !candleFits(e.side, bar, ema, z)) return "10M_CLOSE_BROKE_THE_SETUP";
    return going === OPP[e.side] ? "SUBMICRO_TURNED" : null;
  };
  for (const e of gos()) if (e.status === "LIVE") { const why = over(e); if (why) save({ key: e.key, side: e.side, startMs: e.startMs, status: "ENDED", reason: why, atMs: now }); }

  const mine = (side) => gos().filter((e) => e.side === side && e.key === goKey(z, side, e.startMs));
  let go = healthy ? SIDES.flatMap(mine).find((e) => e.status === "LIVE") ?? null : null, wait = null;
  const side = healthy ? SIDES.find((s) => cg.allowed[s]) ?? null : null;
  if (!go && side) {
    const startMs = bar.closeTimeMs, setup = setupStart(side, ten, emas, z);
    const ended = mine(side).filter((e) => e.status === "ENDED");
    if (fin(afterTrade.hitAtMs) && startMs < afterTrade.hitAtMs) wait = "price came back near the midline: waiting for the next 10-minute close";
    else if (ended.some((e) => e.reason === "LASTED_60_MIN" && e.startMs >= setup)) wait = `the ${side} from this setup already had its 60 minutes: waiting for a new setup`;
    else if (ended.some((e) => e.startMs >= startMs || num(e.atMs) > startMs)) wait = `the last ${side} just ended: waiting for the next 10-minute close`;
    else { go = { key: goKey(z, side, startMs), side, startMs, startPrice: bar.close, status: "LIVE", reason: "ALL_RULES_TRUE", indexes: indexCheck(side, indexes), atMs: now }; save(go); }
  }

  // ---- the record ----
  const call = go ? go.side : "WAIT", entryOk = !!go && cg.allowed[go.side];
  const startPrice = go ? num(go.startPrice) ?? ten.find((b) => b.closeTimeMs === go.startMs)?.close ?? null : null;
  const lastEnded = z ? SIDES.flatMap(mine).filter((e) => e.status === "ENDED").sort((a, b) => a.startMs - b.startMs).at(-1) ?? null : null;
  const endedView = lastEnded ? { side: lastEnded.side, startMs: lastEnded.startMs, endMs: num(lastEnded.atMs), reason: lastEnded.reason } : null;
  const near = !z || !bar ? null : bar.close < z.midline ? "SHORT" : bar.close > z.midline ? "LONG" : null; // the side of the midline price is on
  const missing = (s) => cg.locks.filter((l) => !l.pass && (!l.side || l.side === s)).map((l) => `${l.name}: ${l.detail}`);
  const reasons = !healthy ? [...health] : go
    ? [`GO ${call} since ${azTime(go.startMs)}: 10m close ${startPrice} is ${call === "SHORT" ? "below" : "above"} the midline and the 10 EMA, Submicro is going ${call === "SHORT" ? "down" : "up"}, the ES Master line is yellow, and ${call === "SHORT" ? indexes?.bear ?? "?" : indexes?.bull ?? "?"} of ${indexes?.total ?? "?"} indexes agree${cfg.indexRuleBlocks ? "" : " (written down, not a rule yet)"}`, ...(entryOk ? [] : ["no new entry now", ...missing(call)])]
    : wait ? [wait] : near ? [`no ${near} yet`, ...missing(near)] : ["price is on the midline"];
  return {
    schema: V8_RECORD_SCHEMA, version: V8_VERSION, mode: "PAPER_VIA_ENGINE6", asOfMs: now, asOf: iso(now), healthy, health, zone: z,
    identity: { contract: identity?.contract ?? null, contractSource: identity?.contractSource ?? null, candidateId: identity?.candidateId ?? null, zoneId: identity?.zoneId ?? z?.id ?? null, visitId: identity?.visitId ?? null },
    lastCompleted10mCloseUtc: bar ? iso(bar.closeTimeMs) : null,
    cage: cg, call, reasons,
    go: go ? { active: true, key: go.key, side: go.side, startMs: go.startMs, start: iso(go.startMs), startPrice, how: "BRIANS_RULES", ageMin: Math.round((now - go.startMs) / MIN),
      stopShown: strategy1StopPrice(go.side, startPrice), lastEnded: endedView } : { active: false, lastEnded: endedView },
    entryArea: go ? entryArea(go.side, z, cfg) : null, entryOk,
    allowedCalls: ["WAIT", ...SIDES.filter((s) => healthy && cg.allowed[s])],
    ledgerUpdates,
    facts: {
      price: bar?.close ?? null, ema10m: r2(ema), esMasterLine: line, indexes, indexRule: { blocks: cfg.indexRuleBlocks === true, LONG: indexCheck("LONG", indexes), SHORT: indexCheck("SHORT", indexes) }, engine22: engine22 ?? null, trend, negotiating,
      half: !z || !bar ? null : bar.close > z.midline ? "ABOVE_MIDLINE" : bar.close < z.midline ? "BELOW_MIDLINE" : "ON_MIDLINE",
      priceVsMidline: z && bar ? r2(bar.close - z.midline) : null,
      setupStart: near && z ? iso(setupStart(near, ten, emas, z)) : null,
      afterTrade: { state: afterTrade.state, detail: afterTrade.detail, tradeId: afterTrade.tradeId, closedAt: iso(afterTrade.closedAtMs), hitAt: iso(afterTrade.hitAtMs) },
      last10m: ten.slice(-12).map((b) => ({ start: iso(b.startMs), open: b.open, high: b.high, low: b.low, close: b.close })),
    },
  };
}
