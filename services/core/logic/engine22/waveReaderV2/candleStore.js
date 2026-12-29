// Engine 22 Wave Reader V2: his own 10-minute candles on the server disk. The live snapshot holds only 120 of them (20 hours) and a Micro count can
// be a week old, so every look adds the newest finished candles to this file. One contract in the file; a contract change starts a new one.
import fs from "node:fs";
import path from "node:path";
import {CANDLE_MS, candleStartMs, finishedCandles} from "../cards/candles.js";
import {writeFile} from "./trialStore.js";

export const KEEP_DAYS = 45;
export const candleFile = dir => path.join(dir, "candles-10m.json");

/** Finished candles only, one per start; of two copies of one candle the newer wins. */
export function mergeCandles(old, news, nowMs) {
  const opens = new Map(), all = [...old, ...news];
  for (const b of all) { const o = b.open ?? b.o; if (typeof o === "number" && Number.isFinite(o)) opens.set(candleStartMs(b), o); }
  return finishedCandles(all, nowMs).candles.filter(c => c.t >= nowMs - KEEP_DAYS * 86400000).map(c => ({time: c.t, ...(opens.has(c.t) ? {open: opens.get(c.t)} : {}), high: c.high, low: c.low, close: c.close}));
}
/** 1-minute bars made into full 10-minute candles. A 10 minutes with fewer than 8 bars in it is left out: half a candle has the wrong high or low. */
export function tenFromOne(bars1m) {
  const by = new Map();
  for (const b of bars1m ?? []) {
    const t = candleStartMs(b), high = b?.high ?? b?.h, low = b?.low ?? b?.l, close = b?.close ?? b?.c, open = b?.open ?? b?.o;
    if (t === null || ![high, low, close].every(Number.isFinite)) continue;
    const start = Math.floor(t / CANDLE_MS) * CANDLE_MS;
    if (!by.has(start)) by.set(start, new Map());
    by.get(start).set(t, {t, open, high, low, close});
  }
  return [...by].filter(([, m]) => m.size >= 8).map(([start, m]) => {
    const l = [...m.values()].sort((a, b) => a.t - b.t);
    return {time: start, open: l[0].open, high: Math.max(...l.map(x => x.high)), low: Math.min(...l.map(x => x.low)), close: l.at(-1).close};
  });
}
/** {candles, saved, note}. fromMs = the last contract change: older candles are prices of another contract. A file that is there but cannot be read is left alone, and the look goes on with the candles at hand. */
export function addCandles({dir, contract, bars10m = [], bars1m = [], nowMs, fromMs = -Infinity, io = fs}) {
  const file = candleFile(dir);
  let old = [], bad = null;
  try { const d = JSON.parse(io.readFileSync(file, "utf8")); if (d.contract === contract && Array.isArray(d.candles)) old = d.candles; } catch (err) { if (err?.code !== "ENOENT") bad = "the saved candles cannot be read"; }
  const candles = mergeCandles([...old, ...tenFromOne(bars1m)], bars10m, nowMs).filter(c => c.time >= fromMs);
  if (bad) return {candles, saved: false, note: bad};
  try { io.mkdirSync(dir, {recursive: true}); writeFile(file, JSON.stringify({contract, candles}), io); return {candles, saved: true, note: null}; } catch (err) { return {candles, saved: false, note: `the candles are not being saved (${err?.code ?? err?.message})`}; }
}
