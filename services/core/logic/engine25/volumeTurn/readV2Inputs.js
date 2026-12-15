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
// Extended stock sessions (PRE / POST, #805): own files, own schema, never mixed with REGULAR.
export const V2_EXT_SCHEMA = "engine25.indexCardsV2Extended@1";
export const V2_EXT_LATEST_PATH = "data/extended/engine25_cards_v2_extended.json";
export const V2_EXT_HISTORY_DIR = "data/extended/history";
export const V2_PATHS = Object.freeze({
  REGULAR: { latestPath: V2_LATEST_PATH, historyDir: V2_HISTORY_DIR },
  PRE: { latestPath: V2_EXT_LATEST_PATH, historyDir: V2_EXT_HISTORY_DIR },
  POST: { latestPath: V2_EXT_LATEST_PATH, historyDir: V2_EXT_HISTORY_DIR },
});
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
 * Reduce one v2 reading file to what the add-on needs. EVERY value (market totals,
 * sp500 totals, sector numbers, 1h values) comes from the FIRST published revision,
 * as the scorer does (first_published). A value the first revision does not carry stays
 * null — never filled in from a later revision. Revisions written by the publisher keep
 * view totals only, so sectors are null when a later revision replaced the file
 * (`sectorsAvailable: false`). Candle / hour ids (start, end, partial) are metadata of
 * the candle itself and are taken from the file.
 * Returns null when the file is not a v2 reading with a 10m candle.
 */
export function compactV2Reading(file) {
  if (!file || typeof file !== "object") return null;
  const extended = file.schema === V2_EXT_SCHEMA;
  if (!extended && !V2_SCHEMAS.includes(file.schema)) return null;
  // Phase of the reading: regular files are REGULAR by definition; extended files must say PRE / POST.
  const phase = extended ? (file.phase === "PRE" || file.phase === "POST" ? file.phase : null) : "REGULAR";
  if (!phase) return null;
  const ten = file.tenMinute;
  const startMs = ms(ten?.candleStartUtc);
  if (!ten || startMs === null) return null;
  const first = firstPublished(file);
  const fromFirst = first !== file;
  const availableAtUtc = first?.publication?.publishedAtUtc || first?.builtAtUtc || null;
  const tv = first?.tenMinute?.views || {};
  const one = file.oneHour;
  const ov = first?.oneHour?.views || null;
  const sectorsOf = (views) => (Array.isArray(views?.all?.sectorCards) ? compactSectors(views.all.sectorCards) : null);
  return {
    phase,
    ...(extended ? { lowerConfidence: true } : {}),
    candleStartUtc: isoS(startMs),
    candleEndUtc: isoS(ms(ten.candleEndUtc) ?? startMs + BAR_MS),
    availableAtUtc,
    runStatus: first?.status ?? null,
    revision: first?.publication?.revision ?? (fromFirst ? null : 1),
    latestRevision: file?.publication?.revision ?? null,
    firstRevisionUsed: fromFirst,
    tenMinute: {
      all: compactTotals(tv?.all?.totals),
      sp500: compactTotals(tv?.sp500?.totals),
      sectors: sectorsOf(tv),
    },
    // A finished hour exists only if the first revision carried it (scorer: oneHour of first).
    oneHour: one && ov
      ? {
          hourStartUtc: one.hourStartUtc ?? null,
          hourEndUtc: one.hourEndUtc ?? null,
          durationMinutes: num(one.durationMinutes),
          partial: Boolean(one.partial),
          all: compactTotals(ov?.all?.totals),
          sp500: compactTotals(ov?.sp500?.totals),
          sectors: sectorsOf(ov),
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
  phase = "REGULAR", // REGULAR (default, unchanged) | PRE | POST
} = {}) {
  const errors = [];
  const startedAt = clock();
  const paths = V2_PATHS[phase];
  if (!paths) return { ok: false, reason: "V2_BAD_PHASE", latest: null, readings: [], errors };
  const { latestPath, historyDir } = paths;
  const latestRes = await readFn(latestPath, { env, kind: "file" });
  if (latestRes?.error) return { ok: false, reason: latestRes.error, httpStatus: latestRes.httpStatus ?? null, latest: null, readings: [], errors };
  const latestAny = compactV2Reading(latestRes.json);
  if (!latestAny) return { ok: false, reason: "V2_INVALID_FILE", latest: null, readings: [], errors };
  // The extended latest file holds whichever extended phase ran last: another phase = none yet.
  const latest = latestAny.phase === phase ? latestAny : null;
  if (!latest) return { ok: true, latest: null, readings: [], errors, latestOtherPhase: latestAny.phase };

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
      const dir = await readFn(`${historyDir}/${day}`, { env, kind: "dir" });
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
            batch.map((w) => readFn(`${historyDir}/${day}/${w.name}`, { env, kind: "file" }).then((f) => ({ w, f })))
          );
          for (const { w, f } of got) {
            if (f?.error) {
              errors.push(`V2_HISTORY_FILE:${w.name}:${f.error}`);
              continue;
            }
            const c = compactV2Reading(f.json);
            if (c && c.phase === phase && !haveCandles.has(c.candleStartUtc) && c.candleStartUtc !== latest.candleStartUtc) readings.push(c);
          }
        }
      }
    }
  }
  readings.sort((a, b) => ms(a.candleStartUtc) - ms(b.candleStartUtc));
  return { ok: true, latest, readings, errors };
}
