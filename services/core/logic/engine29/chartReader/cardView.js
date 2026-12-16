// Engine 29 CHART READER AI — what the cards show (issue #914). SHADOW, evidence only.
//   marketCharacter.vnext.chartReader              the latest read + freshness (STALE after 20 min)
//   vnext.cards.{activeMove,liveTenMinute,oneHour}.chartReaderAgrees   YES / NO + why, from that read
// Added by the Engine 29 job only when ENGINE29_CHART_READER_ENABLED is on (off = output byte-identical). The job reads the
// reader's latest.json (written by the server's reader) read-only; a read made after the build time is never used.

import fs from "node:fs";
import path from "node:path";
import { engine29ChartReaderDir, engine29ChartReaderEnabled } from "./settings.js";

export const CHART_READER_VIEW_SCHEMA = "engine29.vnext.chartReader.v1";
export const CHART_READER_STALE_AFTER_MS = 20 * 60000;
// AI field -> Engine 29 card name.
export const CARD_OF = Object.freeze({ activeMove: "activeMove", live10m: "liveTenMinute", oneHour: "oneHour" });

const toMs = (t) => (typeof t === "number" ? t : Date.parse(String(t ?? "")));

export function readLatestChartRead(env = process.env) {
  try { return JSON.parse(fs.readFileSync(path.join(engine29ChartReaderDir(env), "latest.json"), "utf8")); } catch { return null; }
}

/** Pure. rec = a saved read record (or null). */
export function buildChartReaderCardView({ rec = null, nowMs }) {
  const base = { schema: CHART_READER_VIEW_SCHEMA, shadowOnly: true, describesOnly: true, noVote: true };
  const asOf = toMs(rec?.asOf);
  if (!rec || !Number.isFinite(asOf)) return { view: { ...base, available: false, reason: "NO_READ_YET", freshness: { status: "NONE" } }, agrees: {} };
  if (asOf > nowMs) return { view: { ...base, available: false, reason: "READ_AFTER_BUILD_TIME", freshness: { status: "NONE" } }, agrees: {} };
  const ageMs = nowMs - asOf;
  const stale = ageMs > CHART_READER_STALE_AFTER_MS;
  const freshness = { status: stale ? "STALE" : "FRESH", readAt: rec.asOf, ageMin: Math.round(ageMs / 60000), staleAfterMin: CHART_READER_STALE_AFTER_MS / 60000 };
  const r = rec.read;
  if (!r) return { view: { ...base, available: false, reason: rec.status || "NO_VALID_READ", reasons: rec.reasons ?? [], freshness }, agrees: {} };
  const view = {
    ...base, available: true, reason: null, freshness, status: rec.status, reasons: rec.reasons ?? [], unsupportedNumbers: rec.unsupportedNumbers ?? [],
    trend: r.trend, range: r.range ?? null, roundNumber: r.roundNumber ?? null, move: r.move, lastHour: r.lastHour, agreeWithCards: r.agreeWithCards, changeMyMind: r.changeMyMind,
    price: rec.price ?? null, model: rec.model ?? null,
  };
  const agrees = {};
  for (const [k, card] of Object.entries(CARD_OF)) {
    const a = r.agreeWithCards?.[k];
    if (a) agrees[card] = { value: a.agree, why: a.why ?? null, readAt: rec.asOf, stale, cardAtRead: rec.cardsAtRead?.[k] ?? null };
  }
  return { view, agrees };
}

/** Mutates `output` (the job's build) only when the switch is on. Returns what it attached, or null. */
export function attachChartReaderToOutput(output, { nowMs, env = process.env, readLatest = readLatestChartRead } = {}) {
  if (!engine29ChartReaderEnabled(env) || !output?.marketCharacter?.vnext) return null;
  const { view, agrees } = buildChartReaderCardView({ rec: readLatest(env), nowMs });
  const vn = output.marketCharacter.vnext;
  vn.chartReader = view;
  for (const [card, a] of Object.entries(agrees)) {
    const c = vn.cards?.[card];
    if (c && typeof c === "object" && c.unavailableReason !== "LANE_BUILD_ERROR") c.chartReaderAgrees = a;
  }
  return { view, agrees };
}
