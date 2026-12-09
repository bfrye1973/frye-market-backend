// Engine 28 Gear Coach — bars for a rebuild, from ONE contract only (Sentinel #721). RECORD ONLY.
// Every timeframe is read for the trade's own contract (explicit symbol, e.g. ESZ6); archived 10m bars are
// kept only when their `contract` tag is that contract. Contracts are never merged. I/O is injected.
import { canonContract } from "./gearCoachCore.js";

export const TFS = Object.freeze(["10m", "30m", "1h", "4h", "1d"]);

const toSec = (t) => { const n = Number(t); return n > 1e12 ? Math.floor(n / 1000) : n; };

/**
 * ohlc(symbol, tf, limit) -> route debug body { resolvedSymbol, startDate, bars } (throws on failure)
 * archived10m: archived 10m bars (each with `contract`)
 * Returns { bars, barsContract: { tf: contract|null }, fullHistory: { tf: bool }, reads }
 */
export async function loadContractBars({ contract, ohlc, archived10m = [] }) {
  const want = canonContract(contract);
  const bars = {}, barsContract = {}, fullHistory = {}, reads = [];
  for (const tf of TFS) {
    bars[tf] = null; barsContract[tf] = null; fullHistory[tf] = false;
    if (!want) { reads.push(`${tf}:NO_CONTRACT`); continue; }
    let r;
    try { r = await ohlc(want, tf, 50000); } catch (e) { reads.push(`${tf}:FAILED`); continue; }
    const got = canonContract(r?.resolvedSymbol);
    barsContract[tf] = got;
    if (got !== want) { reads.push(`${tf}:SERVED_${got || "UNKNOWN"}`); continue; } // never use another contract's bars
    bars[tf] = (Array.isArray(r?.bars) ? r.bars : []).map((b) => ({ ...b, time: toSec(b.time) }));
    // The route reads a fixed day window; when its first bar starts well after that window opens, no earlier
    // bars exist (contract start), so the live route had the same bars at the event time.
    const startSec = Date.parse(r?.startDate) / 1000;
    const first = bars[tf][0]?.time;
    fullHistory[tf] = Number.isFinite(startSec) && Number.isFinite(first) && first > startSec + 4 * 86400;
    reads.push(`${tf}:${got}`);
  }
  // 10m from the route covers 14 days; archived 10m bars of the SAME contract extend it back.
  const own = (Array.isArray(archived10m) ? archived10m : []).filter((b) => canonContract(b?.contract) === want);
  if (bars["10m"] && own.length) {
    const byTime = new Map(own.map((b) => [toSec(b.time), { ...b, time: toSec(b.time) }]));
    for (const b of bars["10m"]) byTime.set(b.time, b);
    bars["10m"] = [...byTime.values()].sort((a, b) => a.time - b.time);
    fullHistory["10m"] = false;
    reads.push(`10m:archive+${own.length}`);
  }
  return { bars, barsContract, fullHistory, reads };
}

/** Contract tag of the archived 10m bar holding `ms` (or the nearest one before it within 30 min). */
export function archiveContractAt(archived10m, ms) {
  const sec = Math.floor(ms / 1000);
  let best = null;
  for (const b of archived10m || []) {
    const t = toSec(b.time);
    if (t <= sec && sec - t <= 1800 && b.contract && (!best || t > best.t)) best = { t, c: b.contract };
  }
  return best ? canonContract(best.c) : null;
}
