// Engine 28 Gear Coach — one run (RECORD ONLY — no trading effect).
// Finds journal events with no record yet and records each one:
//   - LIVE    when this run is within LIVE_MAX_LAG_SEC of the event: the meter / cockpit as served now
//   - REBUILT when it is older: the meter recomputed from completed bars as of the event time
//   - APPROX  a rebuild where a light could not be reproduced (short history, stale or missing bars)
// Records are frozen once written. A failed capture or rebuild writes nothing and is retried next run.
// I/O is injected (captureLive, loadRebuildInputs) so this file stays testable with synthetic data.
import {
  GEAR_COACH_SCHEMA, GEAR_COACH_LABEL, DEFAULT_FROM, LIVE_MAX_LAG_SEC, SOURCE,
  isStrategy1PaperTrade, tradeEvents, tradeOutcome, meterReading, rebuildMeterAt, sinceAt,
  cockpitFromLive, cockpitFromHistory, buildRecord, summarize, prepareBars, makeLightCache,
} from "./gearCoachCore.js";
import { KNOWN_BAD_FILL } from "../engine28WhatIf/whatIfCore.js";

export const CODE_VERSION = "gearcoach-1";

/**
 * captureLive(): Promise<{ meter, fullDashboard, hourly, bars, nowMs }>   (bars: { "10m": [...], ... } prepared)
 * loadRebuildInputs(): Promise<{ bars, contract, fullHistory: { tf: bool }, distributionHistory, replayEngine25At(eventMs) }>
 */
export async function runGearCoach({ trades, prevLog = null, nowMs, from = DEFAULT_FROM, captureLive, loadRebuildInputs, trigger = "SCHEDULE", log = () => {} }) {
  const fromMs = Date.parse(from);
  const s1 = (Array.isArray(trades) ? trades : []).filter(isStrategy1PaperTrade).filter((t) => Date.parse(t?.entry?.time) >= fromMs);
  const records = { ...(prevLog?.records || {}) };
  const events = s1.flatMap(tradeEvents);
  const todo = events.filter((ev) => !records[ev.key]);
  let live = null, liveFailed = false, rebuild = null, rebuildFailed = false;
  const counts = { events: events.length, kept: events.length - todo.length, live: 0, rebuilt: 0, approx: 0, failed: 0 };
  for (const ev of todo) {
    const evMs = Date.parse(ev.time);
    const lagSec = (nowMs - evMs) / 1000;
    try {
      if (lagSec >= -60 && lagSec <= LIVE_MAX_LAG_SEC) {
        if (liveFailed) { counts.failed += 1; continue; }
        if (!live) { live = await captureLive(); if (live.bars) live.bars = prepareBars(live.bars); }
        const meter = meterReading(live.meter);
        const since = live.bars ? sinceAt(live.bars, Math.floor(live.nowMs / 1000)) : null;
        const cockpit = cockpitFromLive({ fullDashboard: live.fullDashboard, hourly: live.hourly, nowMs: live.nowMs });
        records[ev.key] = buildRecord({ ev, source: SOURCE.LIVE, capturedAt: new Date(live.nowMs).toISOString(), meter, since, cockpit,
          extra: { meterBasis: "LIVE_ROUTE (may include the forming bar)", sinceBasis: "COMPLETED_BARS at capture", codeVersion: CODE_VERSION } });
        counts.live += 1;
        continue;
      }
      if (lagSec < -60) continue; // event stamped in the future: wait
      if (rebuildFailed) { counts.failed += 1; continue; }
      if (!rebuild) { rebuild = await loadRebuildInputs(); rebuild.bars = prepareBars(rebuild.bars); rebuild.lightAt = makeLightCache(rebuild.bars); }
      const asOfSec = Math.floor(evMs / 1000);
      const m = rebuildMeterAt(rebuild.bars, asOfSec, { lightAt: rebuild.lightAt, fullHistory: rebuild.fullHistory || {} });
      if (m.masterScore === null) { counts.failed += 1; continue; }
      const replay = rebuild.replayEngine25At ? rebuild.replayEngine25At(evMs) : null;
      const cockpit = cockpitFromHistory({ eventMs: evMs, distributionHistory: rebuild.distributionHistory, replayEngine25: replay?.engine25Context ?? null, replayAt: replay?.at ?? null });
      const source = m.approxReasons.length ? SOURCE.APPROX : SOURCE.REBUILT;
      records[ev.key] = buildRecord({ ev, source, capturedAt: new Date(nowMs).toISOString(), meter: m, since: m.since, cockpit, approxReasons: m.approxReasons,
        extra: { meterBasis: m.basis, barsContract: rebuild.contract ?? null, codeVersion: CODE_VERSION } });
      counts[source === SOURCE.APPROX ? "approx" : "rebuilt"] += 1;
    } catch (e) {
      counts.failed += 1;
      log(`[engine28-gear-coach] ${ev.key} not recorded: ${String(e?.message || e).slice(0, 160)}`);
      if (lagSec <= LIVE_MAX_LAG_SEC) liveFailed = true; else rebuildFailed = true;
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
    trades: tradeFacts, records, summary,
  };
}
