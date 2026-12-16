// Synthetic Engine 25 cards v2 reading files (the shape written by
// scripts/build_engine25_10m_v2_shadow.py; schema engine25.indexCardsV2Shadow@2).
// Made-up numbers only: never real v2 card files or numbers (personal-use data).

export const SECTORS = Object.freeze([
  "Information Technology", "Materials", "Health Care", "Communication Services", "Real Estate", "Energy",
  "Consumer Staples", "Consumer Discretionary", "Financials", "Utilities", "Industrials",
]);
export const TEN = 10 * 60 * 1000;
const isoS = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");

// state per sector: "S" strong (70/70), "W" weak (30/30), "M" mixed (50/50), "X" sector not OK.
export function sectorCards(pattern) {
  return SECTORS.map((sector, i) => {
    const c = pattern[i] ?? "M";
    const v = c === "S" ? 70 : c === "W" ? 30 : 50;
    return { sector, status: c === "X" ? "THIN" : "OK", stocksUpPct: v, volumeBuyPct: v, unusualVolume: 1, rvolDirectionalPct: v };
  });
}

const totals = (up, vol, status = "OK") => ({ status, metricStatus: { stocksUpPct: status, volumeBuyPct: status }, weightedStatus: "OK", stocksUpPct: up, volumeBuyPct: vol, rvolDirectionalPct: vol, unusualVolume: 1, coveragePct: 95 });

/**
 * One v2 reading file. startMs = 10m candle start. pattern = 11 chars (S/W/M/X).
 * hour = { startMs, endMs, up, vol, pattern, partial } for the candle that ends an hour.
 */
export function v2File({ startMs, up = 50, vol = 50, pattern = "MMMMMMMMMMM", status = "OK", publishedMs = startMs + TEN + 90 * 1000, hour = null }) {
  return {
    schema: "engine25.indexCardsV2Shadow@2",
    status: "OK",
    builtAtUtc: isoS(publishedMs - 5000),
    publication: { publishedAtUtc: isoS(publishedMs), revision: 1 },
    tenMinute: {
      candleStartUtc: isoS(startMs),
      candleEndUtc: isoS(startMs + TEN),
      views: { all: { totals: totals(up, vol, status), sectorCards: sectorCards(pattern) }, sp500: { totals: totals(up, vol, status) } },
    },
    oneHour: hour
      ? {
        hourStartUtc: isoS(hour.startMs), hourEndUtc: isoS(hour.endMs), durationMinutes: (hour.endMs - hour.startMs) / 60000, partial: Boolean(hour.partial),
        views: { all: { totals: totals(hour.up, hour.vol, hour.status ?? "OK"), sectorCards: sectorCards(hour.pattern ?? "MMMMMMMMMMM") } },
      }
      : null,
  };
}

/** A fake readV2RepoPath over a map of path -> file. Counts calls. */
export function fakeRepo(files) {
  const calls = [];
  const readFn = async (p) => {
    calls.push(p);
    return Object.prototype.hasOwnProperty.call(files, p) ? { json: files[p] } : { error: "V2_FETCH_FAILED", httpStatus: 404 };
  };
  return { readFn, calls };
}

/** History path of a candle start (AZ date / HHMM). */
export function historyPath(startMs) {
  const d = new Date(startMs - 7 * 3600 * 1000).toISOString();
  return `data/history/${d.slice(0, 10)}/${d.slice(11, 13)}${d.slice(14, 16)}.json`;
}
