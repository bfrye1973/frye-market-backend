// services/core/logic/engine25/volumeTurn/readV2Inputs.js
// Volume Turn add-on (SHADOW): reads the Engine 25 cards v2 readings (10m + 1h),
// read-only, from the private data repo through cardsV2Switch.readV2RepoPath
// (same INDEX_CARDS_V2_READ_TOKEN, repo and branch as the live v2 switch).
// No v1 fallback: if v2 cannot be read the add-on says V2_UNAVAILABLE with a reason.
//
// Files (written by scripts/build_engine25_10m_v2_shadow.py):
//   data/engine25_cards_v2.json                 latest reading
//   data/history/YYYY-MM-DD/HHMM.json           one per 10m candle (Arizona date/time of candle start)
// Scoring uses the FIRST published revision (no backdating) — same here.

import { readV2RepoPath } from "../cardsV2Switch.js";

export const V2_LATEST_PATH = "data/engine25_cards_v2.json";
export const V2_HISTORY_DIR = "data/history";
export const V2_SCHEMAS = Object.freeze(["engine25.tenMinCardsV2Shadow@1", "engine25.indexCardsV2Shadow@2"]);
const AZ_OFFSET_MS = -7 * 60 * 60 * 1000;
const BAR_MS = 600_000;

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ms = (v) => {
  const t = Date.parse(String(v || ""));
  return Number.isFinite(t) ? t : null;
};

const isoS = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");

export function azDateHhmm(msUtc) {
  const d = new Date(msUtc + AZ_OFFSET_MS).toISOString();
  return { date: d.slice(0, 10), hhmm: d.slice(11, 13) + d.slice(14, 16) };
}

function firstPublished(r) {
  const prior = Array.isArray(r?.priorRevisions) ? r.priorRevisions : [];
  return prior.length ? prior[0] : r;
}

function compactTotals(t) {
  if (!t || typeof t !== "object") return null;
  return {
    status: t.status ?? null,
    metricStatus: t.metricStatus && typeof t.metricStatus === "object" ? t.metricStatus : {},
    weightedStatus: t.weightedStatus ?? null,
    volumeBuyPct: num(t.volumeBuyPct),
    stocksUpPct: num(t.stocksUpPct),
    rvolDirectionalPct: num(t.rvolDirectionalPct),
    unusualVolume: num(t.unusualVolume),
    coveragePct: num(t.coveragePct),
  };
}

function compactSectors(cards) {
  return (Array.isArray(cards) ? cards : []).map((c) => ({
    sector: String(c?.sector ?? ""),
    status: c?.status ?? null,
    volumeBuyPct: num(c?.volumeBuyPct),
    stocksUpPct: num(c?.stocksUpPct),
    unusualVolume: num(c?.unusualVolume),
    rvolDirectionalPct: num(c?.rvolDirectionalPct),
  }));
}

/**
 * Reduce one v2 reading file to what the add-on needs. Market totals come from the
 * FIRST published revision (as the scorer does); sector numbers come from the file
 * (revisions keep totals only) and are labelled with the revision they came from.
 * Returns null when the file is not a v2 reading with a 10m candle.
 */
export function compactV2Reading(file) {
  if (!file || typeof file !== "object" || !V2_SCHEMAS.includes(file.schema)) return null;
  const ten = file.tenMinute;
  const startMs = ms(ten?.candleStartUtc);
  if (!ten || startMs === null) return null;
  const first = firstPublished(file);
  const availableAtUtc = first?.publication?.publishedAtUtc || first?.builtAtUtc || file?.publication?.publishedAtUtc || file?.builtAtUtc || null;
  const firstTen = first?.tenMinute?.views || ten.views || {};
  const one = file.oneHour;
  const firstOne = first?.oneHour?.views || one?.views || {};
  return {
    candleStartUtc: isoS(startMs),
    candleEndUtc: isoS(ms(ten.candleEndUtc) ?? startMs + BAR_MS),
    availableAtUtc,
    runStatus: first?.status ?? file.status ?? null,
    revision: file?.publication?.revision ?? null,
    firstRevisionUsed: first !== file,
    sectorsRevision: file?.publication?.revision ?? null,
    tenMinute: {
      all: compactTotals(firstTen?.all?.totals),
      sp500: compactTotals(firstTen?.sp500?.totals),
      sectors: compactSectors(ten?.views?.all?.sectorCards),
    },
    oneHour: one
      ? {
          hourStartUtc: one.hourStartUtc ?? null,
          hourEndUtc: one.hourEndUtc ?? null,
          durationMinutes: num(one.durationMinutes),
          partial: Boolean(one.partial),
          all: compactTotals(firstOne?.all?.totals),
          sp500: compactTotals(firstOne?.sp500?.totals),
          sectors: compactSectors(one?.views?.all?.sectorCards),
        }
      : null,
  };
}

/**
 * Read the latest v2 reading plus any of today's candles the add-on has not seen yet.
 * haveCandles: Set of candleStartUtc already in state. Bounded: at most maxBackfill
 * history files per run (4 at a time). Never throws.
 * Returns { ok, reason?, latest, readings: [compact...], errors: [] }.
 */
export async function readV2Readings({
  nowMs = Date.now(),
  haveCandles = new Set(),
  sessionDateAz,
  maxBackfill = 40, // a full regular session is 39 candles
  concurrency = 4,
  budgetMs = 25_000, // stop backfilling after this; the rest comes next run (job cap 45 s)
  clock = () => Date.now(),
  readFn = readV2RepoPath,
  env,
} = {}) {
  const errors = [];
  const startedAt = clock();
  const latestRes = await readFn(V2_LATEST_PATH, { env, kind: "file" });
  if (latestRes?.error) return { ok: false, reason: latestRes.error, httpStatus: latestRes.httpStatus ?? null, latest: null, readings: [], errors };
  const latest = compactV2Reading(latestRes.json);
  if (!latest) return { ok: false, reason: "V2_INVALID_FILE", latest: null, readings: [], errors };

  const readings = [];
  const day = sessionDateAz || azDateHhmm(nowMs).date;
  const latestStart = ms(latest.candleStartUtc);
  const latestDay = azDateHhmm(latestStart).date;
  if (latestDay === day && !haveCandles.has(latest.candleStartUtc)) readings.push(latest);

  // Backfill today's missing candles (earlier than the latest) from history.
  if (latestDay === day) {
    // Earlier candles of today not seen yet (the history listing says which exist).
    const expectedMissing = [];
    for (let t = latestStart - BAR_MS; t >= latestStart - 8 * 3_600_000; t -= BAR_MS) {
      if (azDateHhmm(t).date !== day) break;
      if (!haveCandles.has(isoS(t))) expectedMissing.push(t);
    }
    if (expectedMissing.length) {
      const dir = await readFn(`${V2_HISTORY_DIR}/${day}`, { env, kind: "dir" });
      if (dir?.error) {
        errors.push(`V2_HISTORY_DIR:${dir.error}`);
      } else {
        const names = new Set((dir.entries || []).filter((e) => e.type === "file").map((e) => e.name));
        const want = expectedMissing
          .map((t) => ({ t, name: `${azDateHhmm(t).hhmm}.json` }))
          .filter((x) => names.has(x.name))
          .sort((a, b) => a.t - b.t)
          .slice(-maxBackfill);
        // Bounded: a few files at a time, each with the reader's own timeout.
        for (let i = 0; i < want.length; i += concurrency) {
          if (clock() - startedAt > budgetMs) {
            errors.push(`V2_BACKFILL_BUDGET:${want.length - i}_LEFT`);
            break;
          }
          const batch = want.slice(i, i + concurrency);
          const got = await Promise.all(
            batch.map((w) => readFn(`${V2_HISTORY_DIR}/${day}/${w.name}`, { env, kind: "file" }).then((f) => ({ w, f })))
          );
          for (const { w, f } of got) {
            if (f?.error) {
              errors.push(`V2_HISTORY_FILE:${w.name}:${f.error}`);
              continue;
            }
            const c = compactV2Reading(f.json);
            if (c && !haveCandles.has(c.candleStartUtc) && c.candleStartUtc !== latest.candleStartUtc) readings.push(c);
          }
        }
      }
    }
  }
  readings.sort((a, b) => ms(a.candleStartUtc) - ms(b.candleStartUtc));
  return { ok: true, latest, readings, errors };
}
