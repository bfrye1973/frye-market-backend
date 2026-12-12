// services/core/logic/futuresMeter/esContinuousBars.js
//
// Continuous, back-adjusted ES bars across quarterly rolls, for the ES Master history line
// (owner Dec 12 2026: history back to Jun 23 2026). DISPLAY ONLY: no engine or trade reads it.
//
// Roll rule: the platform's one ES calendar (Engine 11, logic/engine11/historyV2/contracts.js):
// switch on the Sunday 17:00 Chicago before the Monday 4 days ahead of the third Friday.
// The last contract in the chain is the one the live route uses now, so a late (or early) live
// switch keeps the newest readings on the same bars as the live meter.
//
// Back-adjustment: at each roll, older prices are shifted by (new close - old close) on the last bar
// both contracts traded before the switch (finest timeframe that has one). The newest contract is never
// shifted, so recent prices equal the live bars and EMAs don't jump at a roll. Volume is not changed.

import { contract, nextContract, selectedContractAt, switchInMs, switchOutMs } from "../engine11/historyV2/contracts.js";
import { dailySessionOpenSec } from "./esMasterHistory.js";

const TF_ORDER = ["10m", "30m", "1h", "4h", "1d"];

/** Full contract id (ESZ2026) -> the route's ticker (ESZ6). */
export const tickerOf = (full) => contract(full).ticker;

/**
 * Contracts from the one selected at `fromSec` (pass the earliest warm-up time) to `liveFull` (the live
 * route's contract), oldest first. Each segment is [startSec, endSec) between calendar switch times; the
 * last one runs to +Infinity, so if the live contract is behind the calendar it simply runs longer.
 */
export function contractChain({ fromSec, liveFull }) {
  const first = selectedContractAt(fromSec * 1000);
  contract(liveFull); // throws on a bad id
  const chain = [];
  for (let c = first; ; c = nextContract(c)) {
    chain.push(c);
    if (c === liveFull) break;
    if (chain.length > 12) throw new Error(`CONTRACT_CHAIN_TOO_LONG ${first}..${liveFull}`);
  }
  return chain.map((full, i) => ({
    full,
    ticker: tickerOf(full),
    startSec: Math.floor(switchInMs(full) / 1000),
    endSec: i === chain.length - 1 ? Infinity : Math.floor(switchOutMs(full) / 1000),
  }));
}

/** Live route contract (e.g. "ESZ6") -> full id near `nowMs` (ESZ2026). */
export function fullOfTicker(ticker, nowMs = Date.now()) {
  const m = /^ES([HMUZ])(\d)$/.exec(String(ticker || "").toUpperCase());
  if (!m) return null;
  const nowYear = new Date(nowMs).getUTCFullYear();
  let y = nowYear - (nowYear % 10) + Number(m[2]);
  if (y < nowYear - 5) y += 10;
  if (y > nowYear + 4) y -= 10;
  return `ES${m[1]}${y}`;
}

/** Earliest bar time each timeframe needs for rows from `fromSec` (260-bar warm-up plus room). */
export const WARMUP_DAYS = Object.freeze({ "10m": 6, "30m": 14, "1h": 25, "4h": 80, "1d": 400 });

/**
 * Fetch plan: for each timeframe, the contracts whose segment overlaps [fromSec - warm-up, now], and how
 * many days back to ask the route for (from 3 days before the segment start, so the roll price
 * difference can be measured on bars both contracts traded).
 */
export function fetchPlan({ fromSec, nowSec, chain }) {
  const plan = [];
  for (const tf of TF_ORDER) {
    const need = fromSec - WARMUP_DAYS[tf] * 86400;
    for (const seg of chain) {
      if (seg.endSec <= need) continue;
      const askFrom = Math.max(need, seg.startSec - 3 * 86400);
      plan.push({ tf, full: seg.full, ticker: seg.ticker, days: Math.ceil((nowSec - askFrom) / 86400) + 1 });
    }
  }
  return plan;
}

function lastCommonClose(oldBars, newBars, beforeSec) {
  const byTime = new Map();
  for (const b of newBars || []) if (b.time < beforeSec) byTime.set(b.time, b);
  for (let i = (oldBars || []).length - 1; i >= 0; i -= 1) {
    const o = oldBars[i];
    if (o.time >= beforeSec) continue;
    const n = byTime.get(o.time);
    if (n) return { time: o.time, diff: n.close - o.close };
  }
  return null;
}

/**
 * Stitch per-contract bars into one back-adjusted series per timeframe.
 *   perContract: { [full]: { [tf]: bars (normalized, ascending) } }
 * Returns { bars: { [tf]: [...] }, rolls: [{ from, to, atUtc, diff, measuredOn, refUtc }] }.
 * A roll whose difference cannot be measured on any timeframe throws (never stitch blind).
 */
export function stitchContinuous(chain, perContract) {
  const rolls = [];
  for (let i = 0; i < chain.length - 1; i += 1) {
    const oldC = chain[i].full, newC = chain[i + 1].full, at = chain[i].endSec;
    let found = null;
    for (const tf of TF_ORDER) {
      const r = lastCommonClose(perContract[oldC]?.[tf], perContract[newC]?.[tf], at);
      if (r) { found = { ...r, tf }; break; }
    }
    if (!found) throw new Error(`ROLL_DIFF_UNMEASURED ${oldC}->${newC}`);
    rolls.push({ from: oldC, to: newC, atUtc: new Date(at * 1000).toISOString(), diff: Math.round(found.diff * 100) / 100, measuredOn: found.tf, refUtc: new Date(found.time * 1000).toISOString() });
  }
  // Cumulative shift for each contract: sum of the differences of every later roll.
  const shift = new Array(chain.length).fill(0);
  for (let i = chain.length - 2; i >= 0; i -= 1) shift[i] = shift[i + 1] + rolls[i].diff;

  const bars = {};
  for (const tf of TF_ORDER) {
    const out = [];
    chain.forEach((seg, i) => {
      const s = shift[i];
      for (const b of perContract[seg.full]?.[tf] || []) {
        // Daily bars are labelled 00:00 UTC of the day their session opens (17:00 Chicago): a daily bar
        // belongs to the contract that is selected when its session opens.
        const t = tf === "1d" ? dailySessionOpenSec(b.time) : b.time;
        if (t < seg.startSec || t >= seg.endSec) continue;
        out.push(s ? { ...b, open: b.open + s, high: b.high + s, low: b.low + s, close: b.close + s } : b);
      }
    });
    out.sort((a, b) => a.time - b.time);
    bars[tf] = out;
  }
  return { bars, rolls, shifts: Object.fromEntries(chain.map((c, i) => [c.full, Math.round(shift[i] * 100) / 100])) };
}
