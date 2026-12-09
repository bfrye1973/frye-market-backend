// Engine 28 Gear Coach — one run (RECORD ONLY — no trading effect).
// Finds journal events with no record yet and records each one:
//   - LIVE    when this run is within LIVE_MAX_LAG_SEC of the event: the meter / cockpit as served now
//   - REBUILT when it is older: the meter recomputed from completed bars as of the event time
//   - APPROX  a rebuild where a light could not be reproduced (short history, stale or missing bars, or bars
//             from another contract than the trade's)
// Rebuilds use only the trade's own contract (the contract at entry); contracts are never mixed (Sentinel #721).
// Records are frozen once written. A failed capture or rebuild writes nothing and is retried next run.
// I/O is injected (captureLive, loadRebuildInputs) so this file stays testable with synthetic data.
import {
  GEAR_COACH_SCHEMA, GEAR_COACH_LABEL, DEFAULT_FROM, LIVE_MAX_LAG_SEC, SOURCE,
  isStrategy1PaperTrade, tradeEvents, tradeOutcome, meterReading, rebuildMeterAt, sinceAt,
  cockpitFromLive, cockpitFromHistory, buildRecord, summarize, prepareBars, makeLightCache,
  canonContract, expiryRuleContract, contractIssues,
} from "./gearCoachCore.js";
import { KNOWN_BAD_FILL } from "../engine28WhatIf/whatIfCore.js";

export const CODE_VERSION = "gearcoach-2";
// A trade first seen this soon after its entry takes the contract the route serves now.
export const RECENT_ENTRY_MS = 30 * 60 * 1000;

/**
 * captureLive(): Promise<{ meter, fullDashboard, hourly, bars, contract, nowMs }>   (bars: { "10m": [...], ... })
 * loadRebuildInputs(contract): Promise<{ bars, barsContract: { tf: contract }, fullHistory: { tf: bool },
 *                                        distributionHistory, replayEngine25At(eventMs) }>  -- bars of THAT contract only
 * currentContract(): Promise<string|null>        contract the bar route serves now
 * archiveContractAt(entryMs): string|null        contract tag of the archived 10m bar at the entry time
 */
export async function runGearCoach({ trades, prevLog = null, nowMs, from = DEFAULT_FROM, captureLive, loadRebuildInputs, currentContract = null, archiveContractAt = null, trigger = "SCHEDULE", log = () => {} }) {
  const fromMs = Date.parse(from);
  const s1 = (Array.isArray(trades) ? trades : []).filter(isStrategy1PaperTrade).filter((t) => Date.parse(t?.entry?.time) >= fromMs);
  const records = { ...(prevLog?.records || {}) };
  const tradeContracts = { ...(prevLog?.tradeContracts || {}) };
  const byId = new Map(s1.map((t) => [t.tradeId, t]));
  const events = s1.flatMap(tradeEvents);
  const todo = events.filter((ev) => !records[ev.key]);
  let live = null, liveFailed = false;
  const rebuilds = new Map(); // contract -> inputs | "FAILED"
  const counts = { events: events.length, kept: events.length - todo.length, live: 0, rebuilt: 0, approx: 0, failed: 0 };

  // The trade's own contract (at entry), frozen once found.
  let current;
  const contractFor = async (tradeId) => {
    if (tradeContracts[tradeId]?.contract) return tradeContracts[tradeId];
    const t = byId.get(tradeId);
    const entryMs = Date.parse(t?.entry?.time);
    let pick = null;
    const earlier = Object.values(records).find((r) => r.tradeId === tradeId && (canonContract(r.contract) || canonContract(typeof r.barsContract === "string" ? r.barsContract : null)));
    if (earlier) pick = { contract: canonContract(earlier.contract) || canonContract(earlier.barsContract), source: "EARLIER_RECORD" };
    if (!pick && currentContract && nowMs - entryMs <= RECENT_ENTRY_MS) {
      if (current === undefined) { try { current = canonContract(await currentContract()); } catch { current = null; } }
      if (current) pick = { contract: current, source: "ROUTE_AT_ENTRY" };
    }
    if (!pick && archiveContractAt) { const c = canonContract(archiveContractAt(entryMs)); if (c) pick = { contract: c, source: "BAR_ARCHIVE_AT_ENTRY" }; }
    if (!pick) pick = { contract: expiryRuleContract(entryMs), source: "EXPIRY_RULE" };
    tradeContracts[tradeId] = { ...pick, resolvedAt: new Date(nowMs).toISOString() };
    return tradeContracts[tradeId];
  };

  for (const ev of todo) {
    const evMs = Date.parse(ev.time);
    const lagSec = (nowMs - evMs) / 1000;
    let tc = null;
    try {
      tc = await contractFor(ev.tradeId);
      if (lagSec >= -60 && lagSec <= LIVE_MAX_LAG_SEC) {
        if (liveFailed) { counts.failed += 1; continue; }
        if (!live) { live = await captureLive(); if (live.bars) live.bars = prepareBars(live.bars); }
        const meter = meterReading(live.meter);
        const since = live.bars ? sinceAt(live.bars, Math.floor(live.nowMs / 1000)) : null;
        const cockpit = cockpitFromLive({ fullDashboard: live.fullDashboard, hourly: live.hourly, nowMs: live.nowMs });
        const liveContract = canonContract(live.contract);
        records[ev.key] = buildRecord({ ev, source: SOURCE.LIVE, capturedAt: new Date(live.nowMs).toISOString(), meter, since, cockpit,
          extra: {
            meterBasis: "LIVE_ROUTE (may include the forming bar)", sinceBasis: "COMPLETED_BARS at capture",
            contract: liveContract, tradeContract: tc.contract, contractSource: tc.source,
            ...(liveContract && tc.contract && liveContract !== tc.contract ? { contractNote: `live meter read ${liveContract}; the trade is on ${tc.contract} (roll while open)` } : {}),
            codeVersion: CODE_VERSION,
          } });
        counts.live += 1;
        continue;
      }
      if (lagSec < -60) continue; // event stamped in the future: wait
      const key = tc.contract || "UNKNOWN";
      if (rebuilds.get(key) === "FAILED") { counts.failed += 1; continue; }
      if (!rebuilds.has(key)) {
        const r = await loadRebuildInputs(tc.contract);
        r.bars = prepareBars(r.bars);
        r.lightAt = makeLightCache(r.bars);
        rebuilds.set(key, r);
      }
      const rebuild = rebuilds.get(key);
      const asOfSec = Math.floor(evMs / 1000);
      const m = rebuildMeterAt(rebuild.bars, asOfSec, { lightAt: rebuild.lightAt, fullHistory: rebuild.fullHistory || {} });
      if (m.masterScore === null) { counts.failed += 1; continue; }
      const replay = rebuild.replayEngine25At ? rebuild.replayEngine25At(evMs) : null;
      const cockpit = cockpitFromHistory({ eventMs: evMs, distributionHistory: rebuild.distributionHistory, replayEngine25: replay?.engine25Context ?? null, replayAt: replay?.at ?? null });
      const approxReasons = [...m.approxReasons, ...contractIssues(tc.contract, rebuild.barsContract)];
      const source = approxReasons.length ? SOURCE.APPROX : SOURCE.REBUILT;
      records[ev.key] = buildRecord({ ev, source, capturedAt: new Date(nowMs).toISOString(), meter: m, since: m.since, cockpit, approxReasons,
        extra: { meterBasis: m.basis, tradeContract: tc.contract, contractSource: tc.source, barsContract: { ...(rebuild.barsContract || {}) }, codeVersion: CODE_VERSION } });
      counts[source === SOURCE.APPROX ? "approx" : "rebuilt"] += 1;
    } catch (e) {
      counts.failed += 1;
      log(`[engine28-gear-coach] ${ev.key} not recorded: ${String(e?.message || e).slice(0, 160)}`);
      if (lagSec <= LIVE_MAX_LAG_SEC) liveFailed = true; else rebuilds.set(tc?.contract || "UNKNOWN", "FAILED");
    }
  }
  const tradeFacts = s1.map((t) => ({ tradeId: t.tradeId, side: String(t?.direction ?? t?.identity?.direction ?? "").toUpperCase() || null, entryTime: t?.entry?.time ?? null, entryPrice: t?.entry?.price ?? null, ...tradeOutcome(t) }))
    .sort((a, b) => String(a.entryTime).localeCompare(String(b.entryTime)));
  const { summary } = summarize(records, tradeFacts, { exclude: KNOWN_BAD_FILL });
  return {
    schema: GEAR_COACH_SCHEMA, label: GEAR_COACH_LABEL, codeVersion: CODE_VERSION,
    generatedAt: new Date(nowMs).toISOString(), trigger, from,
    note: "Point-in-time ES Master meter, gear, lights and Engine 25 cockpit readings at every Strategy 1 PAPER entry and exit. Record only: nothing here feeds a trading decision.",
    counts: { ...counts, strategy1Trades: s1.length, records: Object.keys(records).length },
    trades: tradeFacts, tradeContracts, records, summary,
  };
}
