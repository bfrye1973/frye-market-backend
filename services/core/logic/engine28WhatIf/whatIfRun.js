// Engine 28 What-If Log — one run (SHADOW — not traded). Inputs are injected so tests use synthetic
// data only. Reads the journal and 1m bars; writes only the What-If log. No order, journal or
// trading authority; never changes the trading cycle.
import { STRATEGY1_ID, WHAT_IF_LABEL, WHAT_IF_SCHEMA, VARIANTS, buildWhatIfRecord, parseNegZones, summarize } from "./whatIfCore.js";

export const DEFAULT_FROM = "2026-11-25T00:00:00Z"; // backfill start (owner: from Dec 7, backfill since Nov 25 allowed)
export const LIVE_FROM = "2026-12-07T00:00:00Z"; // owner decision date: separate totals from here
export const CODE_VERSION = "whatif-1";

export function isStrategy1Paper(trade) {
  return String(trade?.strategyId || "") === STRATEGY1_ID && String(trade?.accountMode || "").toUpperCase() === "PAPER";
}

/**
 * Merge bar lists, keeping each bar's contract (later lists win on the same contract + time; a later bar
 * without a contract keeps the earlier bar's contract). Bars of different contracts at the same time are
 * both kept; the simulation picks one contract per trade. Completed bars only.
 */
export function mergeBars(lists, nowSec) {
  const byKey = new Map();
  const knownAt = new Map(); // time -> contract seen
  for (const list of lists) {
    for (const b of list || []) {
      let t = Number(b?.time ?? b?.t);
      if (!Number.isFinite(t)) continue;
      if (t > 1e12) t = Math.floor(t / 1000);
      if (t + 60 > nowSec) continue; // forming bar: never used
      const bar = { time: t, open: Number(b.open ?? b.o), high: Number(b.high ?? b.h), low: Number(b.low ?? b.l), close: Number(b.close ?? b.c) };
      if (![bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)) continue;
      const contract = b.contract ? String(b.contract) : knownAt.get(t) || null;
      if (contract) { bar.contract = contract; knownAt.set(t, contract); byKey.delete(`?:${t}`); }
      byKey.set(`${contract || "?"}:${t}`, bar);
    }
  }
  return [...byKey.values()].sort((a, b) => a.time - b.time || String(a.contract).localeCompare(String(b.contract)));
}

/**
 * @param {object} p
 * @param {Array} p.trades journal trades (any strategy; filtered here)
 * @param {Array} p.bars completed 1m ES bars, ascending
 * @param {string} p.ownerZonesText owner zones file text (read-only)
 * @param {object|null} p.prevLog previous What-If log (final records and frozen zones are kept)
 */
export function runWhatIf({ trades, bars, ownerZonesText, prevLog = null, nowMs = Date.now(), from = DEFAULT_FROM, halfwayBreakeven = true, trigger = "SCHEDULE" }) {
  const nowIso = new Date(nowMs).toISOString();
  const fromMs = Date.parse(from);
  const ownerZones = parseNegZones(ownerZonesText);
  const prevTrades = prevLog?.trades && typeof prevLog.trades === "object" ? prevLog.trades : {};
  const out = {};
  const counts = { strategy1Trades: 0, computed: 0, keptFinal: 0, keptPrevious: 0 };
  for (const t of trades || []) {
    if (!isStrategy1Paper(t) || !t?.tradeId) continue;
    const ms = Date.parse(t?.entry?.time);
    if (!(ms >= fromMs)) continue;
    counts.strategy1Trades += 1;
    const prev = prevTrades[t.tradeId] || null;
    if (prev?.final && prev.codeVersion === CODE_VERSION) {
      // Variants recorded on a final record stay frozen (Sentinel #705). A variant added later (BUFFER_HALFSTOP,
      // owner Dec 8) is computed alone and may update only until it settles (`pendingVariants`). No bar coverage ->
      // the record is kept exactly as it was.
      const missing = prev.status === "OK" && prev.variants ? VARIANTS.filter((v) => v.id !== "LIVE" && !prev.variants[v.id]).map((v) => v.id) : [];
      const todo = [...new Set([...missing, ...(Array.isArray(prev.pendingVariants) ? prev.pendingVariants : [])])];
      if (todo.length) {
        const rec = buildWhatIfRecord({ trade: t, bars, ownerZones, frozenZones: prev?.zones?.entryZone ? prev.zones : null,
          frozenBufferZones: prev?.zonesBufferHalfstop?.entryZone ? prev.zonesBufferHalfstop : null, onlyVariants: todo, halfwayBreakeven, nowIso });
        const add = rec.status === "OK" && rec.bars?.coverage === "OK" ? Object.fromEntries(todo.filter((id) => rec.variants?.[id]).map((id) => [id, rec.variants[id]])) : {};
        if (Object.keys(add).length) {
          const open = (x) => ["OPEN", "UNKNOWN", "UNAVAILABLE_CONTRACT_ROLL"].includes(x.status);
          const pending = Object.entries(add).filter(([, x]) => open(x)).map(([id]) => id);
          const upd = { ...prev, variants: { ...prev.variants, ...add },
            variantsAddedAt: { ...(prev.variantsAddedAt || {}), ...Object.fromEntries(Object.keys(add).filter((id) => missing.includes(id)).map((id) => [id, nowIso])) } };
          if (rec.zonesBufferHalfstop && !prev.zonesBufferHalfstop) upd.zonesBufferHalfstop = rec.zonesBufferHalfstop;
          if (pending.length) upd.pendingVariants = pending; else delete upd.pendingVariants;
          out[t.tradeId] = upd;
          counts.variantsAdded = (counts.variantsAdded || 0) + 1;
          continue;
        }
      }
      out[t.tradeId] = prev; counts.keptFinal += 1; continue;
    }
    const rec = buildWhatIfRecord({ trade: t, bars, ownerZones, frozenZones: prev?.zones?.entryZone ? prev.zones : null,
      frozenBufferZones: prev?.zonesBufferHalfstop?.entryZone ? prev.zonesBufferHalfstop : null, halfwayBreakeven, nowIso });
    rec.codeVersion = CODE_VERSION;
    // Bars no longer cover an older trade (route keeps ~3 days): keep the last good record.
    const lostCoverage = prev && prev.status === "OK" && rec.bars && rec.bars.coverage !== "OK";
    if (lostCoverage) { out[t.tradeId] = { ...prev, live: rec.live, lastAttempt: { at: nowIso, coverage: rec.bars.coverage } }; counts.keptPrevious += 1; continue; }
    out[t.tradeId] = rec;
    counts.computed += 1;
  }
  // Trades seen before but no longer returned by the journal stay in the log.
  for (const [id, rec] of Object.entries(prevTrades)) if (!out[id]) out[id] = rec;
  const records = Object.values(out).sort((a, b) => String(a.entryTime || "").localeCompare(String(b.entryTime || "")));
  const sinceLive = records.filter((r) => Date.parse(r.entryTime) >= Date.parse(LIVE_FROM));
  return {
    schema: WHAT_IF_SCHEMA,
    label: WHAT_IF_LABEL,
    note: "Shadow only. Strategy 1 trades fixed 3 MES with the live stops/targets; these are what other rules would have done. Gross $ at MES $5/pt, no fees. Totals count trades whose live trade is closed; known bad fills are left out.",
    generatedAt: nowIso,
    trigger,
    codeVersion: CODE_VERSION,
    from,
    variants: VARIANTS.map((v) => ({ id: v.id, reportAs: v.reportAs || null, label: v.label })),
    counts,
    bars: { count: bars.length, first: bars[0]?.time ?? null, last: bars[bars.length - 1]?.time ?? null },
    totals: { all: summarize(records), sinceDec7: summarize(sinceLive) },
    trades: out,
  };
}
