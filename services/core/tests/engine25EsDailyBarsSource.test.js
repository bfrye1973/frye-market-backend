// Engine 25 shared ES daily source (history only). Synthetic bars only — no market data.
import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchEngine25EsDailyBars,
  joinTwoContracts,
  readEsRollConfig,
  METHOD_CONTINUOUS,
  METHOD_INTERIM_JOIN,
} from "../logic/engine25/esDailyBarsSource.js";

const DAY = 86400;
const label = (iso) => Date.parse(`${iso}T00:00:00Z`) / 1000;

// Synthetic daily bars labelled 00:00 UTC, skipping Saturdays (no session opens on Saturday).
function series(fromIso, toIso, base) {
  const out = [];
  for (let t = label(fromIso), i = 0; t <= label(toIso); t += DAY) {
    if (new Date(t * 1000).getUTCDay() === 6) continue;
    const c = base + i * 0.5;
    out.push({ time: t, open: c - 1, high: c + 2, low: c - 3, close: c, volume: 1000 + i });
    i += 1;
  }
  return out;
}

const ESZ6 = series("2026-03-02", "2026-12-17", 6000);
// ESH7 trades 63.75 above ESZ6 on the same sessions (synthetic), from its listing.
const ESH7 = ESZ6.filter((b) => b.time >= label("2026-06-01")).map((b) => ({
  ...b, open: b.open + 63.75, high: b.high + 63.75, low: b.low + 63.75, close: b.close + 63.75,
}));

function fakeFetch(routes, calls = []) {
  return async (url) => {
    calls.push(url);
    const u = new URL(url);
    const key = `${u.searchParams.get("symbol")}${u.searchParams.get("continuous") ? ":cont" : ""}`;
    const r = routes[key];
    if (!r) return { ok: false, status: 404, text: async () => "{}", headers: new Map() };
    return { ok: true, status: 200, text: async () => JSON.stringify(r.body), headers: new Map(Object.entries(r.headers || {})) };
  };
}

const NOW = Date.parse("2026-12-14T20:00:00Z");
const ENV = {};

test("roll config: defaults are Engine 11's approved ESZ6 -> ESH7 roll (+63.75 at 23:00Z)", () => {
  const r = readEsRollConfig({});
  assert.deepEqual([r.fromContract, r.toContract, r.switchUtc, r.gapPoints, r.gapSource],
    ["ESZ6", "ESH7", "2026-12-13T23:00:00.000Z", 63.75, "DEFAULT_ENGINE11_OWNER_APPROVED"]);
  assert.equal(readEsRollConfig({ ES_ROLL_GAP_POINTS: "60.5" }).gapPoints, 60.5);
  assert.equal(readEsRollConfig({ ES_ROLL_GAP_POINTS: "60.5" }).gapSource, "ENV_ES_ROLL_GAP_POINTS");
  assert.throws(() => readEsRollConfig({ ES_ROLL_GAP_POINTS: "abc" }), /ES_ROLL_CONFIG_INVALID/);
  assert.throws(() => readEsRollConfig({ ES_ROLL_SWITCH_UTC: "nope" }), /ES_ROLL_CONFIG_INVALID/);
  // The owner-zone adapter's spread is NOT this setting.
  assert.equal(readEsRollConfig({ ES_ROLL_ADJUSTMENT_POINTS: "1" }).gapPoints, 63.75);
});

test("join: older sessions from ESZ6 shifted +gap, sessions from the switch on from ESH7, no duplicates", () => {
  const roll = readEsRollConfig({});
  const j = joinTwoContracts({ fromBars: ESZ6, toBars: ESH7, roll });
  const times = j.bars.map((b) => b.time);
  assert.equal(new Set(times).size, times.length);
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  // The Dec 14 session is labelled 2026-12-13 00:00Z (opens 23:00Z) -> comes from ESH7.
  const dec13 = j.bars.find((b) => b.time === label("2026-12-13"));
  const h = ESH7.find((b) => b.time === label("2026-12-13"));
  assert.equal(dec13.close, h.close);
  // A pre-roll session: ESZ6 + 63.75 (here equal to ESH7's synthetic price on the same session).
  const z = ESZ6.find((b) => b.time === label("2026-12-11"));
  const joinedDec11 = j.bars.find((b) => b.time === label("2026-12-11"));
  assert.equal(joinedDec11.close, z.close + 63.75);
  assert.equal(joinedDec11.low, z.low + 63.75);
  assert.equal(joinedDec11.volume, z.volume); // volume never adjusted
  // No ESZ6 bar from the switch on.
  assert.ok(j.bars.filter((b) => b.time >= label("2026-12-13")).every((b) => ESH7.some((x) => x.time === b.time && x.close === b.close)));
  assert.equal(j.fromContractBars + j.toContractBars, j.bars.length);
  assert.deepEqual(j.measuredGapOnLastCommonBar, { labelUtc: "2026-12-11T00:00:00.000Z", diff: 63.75 });
});

test("default (flag off): two explicit requests (ESZ6 days=400, ESH7), trimmed to limit, source recorded", async () => {
  const calls = [];
  const { bars, source } = await fetchEngine25EsDailyBars({
    backendBase: "http://x", limit: 180, minBars: 126, env: ENV, nowMs: NOW,
    fetchImpl: fakeFetch({ ESZ6: { body: ESZ6 }, ESH7: { body: ESH7 } }, calls),
  });
  assert.deepEqual(calls, [
    "http://x/api/v1/futures/ohlc?symbol=ESZ6&timeframe=1d&days=400",
    "http://x/api/v1/futures/ohlc?symbol=ESH7&timeframe=1d",
  ]);
  assert.equal(bars.length, 180);
  assert.equal(bars.at(-1).time, ESH7.at(-1).time);
  assert.equal(source.method, METHOD_INTERIM_JOIN);
  assert.equal(source.adjustment, "BACK_ADJUSTED_ADDITIVE");
  assert.equal(source.roll.gapPoints, 63.75);
  assert.equal(source.keptBars, 180);
  assert.equal(source.rollCrossingWindowsKept, true);
});

test("flag on + route confirms back_adjusted: one request, continuous method", async () => {
  const calls = [];
  const { bars, source } = await fetchEngine25EsDailyBars({
    backendBase: "http://x", limit: 200, minBars: 126, env: { ENGINE25_ES_CONTINUOUS: "1" }, nowMs: NOW,
    fetchImpl: fakeFetch({ "ES:cont": { body: { continuous: "back_adjusted", bars: ESZ6 } } }, calls),
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /symbol=ES&timeframe=1d&limit=200&continuous=back_adjusted$/);
  assert.equal(source.method, METHOD_CONTINUOUS);
  assert.equal(bars.length, 200);
  assert.equal(source.roll, undefined);
});

test("flag on + header confirms back_adjusted on a plain array", async () => {
  const { source } = await fetchEngine25EsDailyBars({
    backendBase: "http://x", limit: 150, env: { ENGINE25_ES_CONTINUOUS: "1" }, nowMs: NOW,
    fetchImpl: fakeFetch({ "ES:cont": { body: ESZ6, headers: { "x-continuous": "back_adjusted" } } }),
  });
  assert.equal(source.method, METHOD_CONTINUOUS);
});

test("flag on but route ignores the param (plain array, no metadata): falls back to the interim join", async () => {
  const calls = [];
  const { source } = await fetchEngine25EsDailyBars({
    backendBase: "http://x", limit: 180, env: { ENGINE25_ES_CONTINUOUS: "1" }, nowMs: NOW,
    fetchImpl: fakeFetch({ "ES:cont": { body: ESH7.slice(-121) }, ESZ6: { body: ESZ6 }, ESH7: { body: ESH7 } }, calls),
  });
  assert.equal(calls.length, 3);
  assert.equal(source.method, METHOD_INTERIM_JOIN);
  assert.ok(source.notes.includes("CONTINUOUS_NOT_CONFIRMED_BY_ROUTE_FALLING_BACK_TO_INTERIM_JOIN"));
});

test("still short of 126 -> clear failure (history only)", async () => {
  await assert.rejects(
    fetchEngine25EsDailyBars({
      backendBase: "http://x", limit: 180, minBars: 126, env: ENV, nowMs: NOW,
      fetchImpl: fakeFetch({ ESZ6: { body: ESZ6.slice(-40) }, ESH7: { body: ESH7.slice(-30) } }),
    }),
    (err) => /ES_DAILY_HISTORY_SHORT method=INTERIM_TWO_CONTRACT_JOIN needed=126/.test(err.message) && err.source?.method === METHOD_INTERIM_JOIN,
  );
});

test("interim join refuses once ESH7 is no longer the front contract (next roll)", async () => {
  await assert.rejects(
    fetchEngine25EsDailyBars({
      backendBase: "http://x", env: ENV, nowMs: Date.parse("2027-03-15T00:00:00Z"),
      fetchImpl: fakeFetch({ ESZ6: { body: ESZ6 }, ESH7: { body: ESH7 } }),
    }),
    /ES_ROLL_CONFIG_OUTDATED/,
  );
});

test("route error is reported, not swallowed", async () => {
  await assert.rejects(
    fetchEngine25EsDailyBars({ backendBase: "http://x", env: ENV, nowMs: NOW, fetchImpl: fakeFetch({ ESZ6: { body: ESZ6 } }) }),
    /ES_DAILY_HTTP_404/,
  );
});
