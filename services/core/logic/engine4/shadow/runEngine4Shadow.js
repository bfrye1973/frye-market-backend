// Engine 4 shadow — one cycle. Called by the strategy snapshot right after Engine 4 v8 (same zone + visit).
// Reads files only (no web calls), writes its own small files, never throws, never changes anything else.
// Switch, default OFF: ENGINE4_SHADOW_ENABLED=yes.

import { ENGINE4_SHADOW_CONFIG } from "./config.js";
import { normMap, normMarket, normVolumeTurn, normEngine29, normV8 } from "./inputs.js";
import { evaluateShadow } from "./rule.js";
import { shadowDir, readState, writeState, appendLines } from "./store.js";
import { readMarketSources, readVolumeTurn, readEngine29 } from "./readSources.js";
import { readSubmicroCard } from "../../engine3/v7/sourceEngine22.js";

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Visit + zone + price from Engine 4 v8's own output (same Engine 26 visit Engine 4 already uses). */
export function visitFromV8(v8) {
  const z = v8?.zone ?? null;
  const zone = z && num(z.low) !== null && num(z.high) !== null
    ? { low: z.low, high: z.high, midline: num(z.midline) ?? (z.low + z.high) / 2 } : null;
  return { id: v8?.visitId ?? null, active: v8?.visitActive === true && Boolean(zone), zone, zoneId: v8?.zoneId ?? null };
}

/** Pure assembly of the five reads (exported for replays and tests). */
export function buildInputs({ nowMs, v8, card, market, volumeTurnBody, engine29, visitId, zoneId = null }, cfg = ENGINE4_SHADOW_CONFIG) {
  return {
    market: normMarket({ ...market, nowMs }, cfg),
    map: normMap(card),
    volumeTurn: normVolumeTurn(volumeTurnBody, nowMs, cfg),
    engine29: engine29?.summary ? normEngine29(engine29.summary, { visitId, zoneId, nowMs }, cfg)
      : { status: "UNKNOWN", reason: engine29?.unavailable ?? "ENGINE29_SUMMARY_NOT_AVAILABLE" },
    v8: normV8(v8),
  };
}

/** Log policy: in a visit one line per 5m bucket; GO / FLIP / VISIT_END always. */
export function shouldLog(record, prior, cfg = ENGINE4_SHADOW_CONFIG) {
  if (record.events.length) return true;
  if (!record.visitKey) return false;
  const bucket = Math.floor(Date.parse(record.at) / cfg.logBucketMs);
  return prior?.lastLoggedBucket !== bucket || prior?.lastLoggedVisitKey !== record.visitKey;
}

export async function runEngine4ShadowCycle({ env = process.env, nowMs = Date.now(), v8 = null, engine22WaveStrategy = null, bars10m = [], deps = {} } = {}) {
  try {
    const dir = deps.dir ?? shadowDir(env);
    const prior = (deps.readState ?? readState)(dir);
    const visit = visitFromV8(v8);
    // A failed read is UNKNOWN for that input only; the record is still written.
    const card = safe(() => readSubmicroCard({ engine22WaveStrategy, now: nowMs, bars10m }), null);
    let engine29;
    try { engine29 = await (deps.readEngine29 ?? readEngine29)({ nowMs }); } catch { engine29 = { unavailable: "ENGINE29_SUMMARY_READ_FAILED" }; }
    const inputs = buildInputs({
      nowMs, v8, card, visitId: visit.id, zoneId: visit.zoneId,
      market: safe(() => (deps.readMarketSources ?? readMarketSources)(), {}),
      volumeTurnBody: safe(() => (deps.readVolumeTurn ?? readVolumeTurn)({ nowMs }), null),
      engine29,
    });
    const { record, nextState } = evaluateShadow({ nowMs, visit, price: v8?.price ?? null, inputs }, prior?.memory ?? null);
    if (shouldLog(record, prior)) {
      (deps.appendLines ?? appendLines)(dir, nowMs, [record]);
      (deps.writeState ?? writeState)(dir, {
        memory: nextState, lastRecord: record,
        lastLoggedBucket: Math.floor(nowMs / ENGINE4_SHADOW_CONFIG.logBucketMs), lastLoggedVisitKey: record.visitKey,
        updatedAt: new Date(nowMs).toISOString(),
      });
    } else if (JSON.stringify(prior?.memory ?? null) !== JSON.stringify(nextState)) {
      (deps.writeState ?? writeState)(dir, { ...(prior ?? {}), memory: nextState, updatedAt: new Date(nowMs).toISOString() });
    }
    return record;
  } catch (err) {
    console.error("[E4 SHADOW ERROR]", err?.message || err);
    return null;
  }
}
