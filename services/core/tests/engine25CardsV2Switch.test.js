// Engine 25 — Index Sector Cards v2 switch (#826). Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {
  V1_ORDER, REASONS, createCardsV2Switch, regularSessionState, applyCards, mapToV1Names,
  previewBody, PREVIEW_BAD_TF,
} from "../logic/engine25/cardsV2Switch.js";

const T = (s) => Date.parse(s);
const OPEN_NOW = T("2026-12-14T16:05:00Z");   // Mon 11:05 ET, regular session
const SAT_NOW = T("2026-12-12T18:00:00Z");    // Saturday

function v1Json() {
  return {
    version: "r-intraday-v1",
    updated_at_utc: "2026-12-14T16:02:00Z",
    metrics: { breadth_pct: 51.2, momentum_10m_pct: 48.3 },
    engineLights: { x: 1 },
    intraday: { overall10m: { state: "neutral" } },
    sectorCards: V1_ORDER.map((s) => ({ sector: s, breadth_pct: 50, momentum_pct: 50, nh: 0, nl: 0, up: 0, down: 0, outlook: "Neutral" })),
    meta: { a: 1 },
  };
}

function compat({ end = "2026-12-14T16:00:00Z", status = "OK", n = 11 } = {}) {
  return {
    schema: "engine25.indexCardsV2Compat10m@1",
    asOfUtc: "2026-12-14T16:01:30Z",
    candleStartUtc: new Date(T(end) - 600_000).toISOString(),
    candleEndUtc: end,
    sessionDate: "2026-12-14",
    status,
    sectorCards: V1_ORDER.slice(0, n).map((s) => ({ sector: s, breadth_pct: 70, momentum_pct: 60, outlook: "Bullish", v2: { status: "OK" } })),
    colorState: {},
  };
}

function fakeFetch(body, { status = 200, calls = { n: 0 } } = {}) {
  const f = async (url, opts) => {
    calls.n += 1;
    calls.url = url;
    calls.auth = opts?.headers?.Authorization;
    if (body instanceof Error) throw body;
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return { ok: status >= 200 && status < 300, status, text: async () => text };
  };
  f.calls = calls;
  return f;
}

const ENV_V2 = { INDEX_CARDS_SOURCE: "v2", INDEX_CARDS_V2_READ_TOKEN: "test-token" };

test("v1 (unset or v1): same object back, no fetch at all", async () => {
  for (const env of [{}, { INDEX_CARDS_SOURCE: "v1", INDEX_CARDS_V2_READ_TOKEN: "x" }, { INDEX_CARDS_SOURCE: "junk" }]) {
    const f = fakeFetch(compat());
    const sw = createCardsV2Switch({ env, fetchImpl: f, now: () => OPEN_NOW });
    const j = v1Json();
    const before = JSON.stringify(j);
    const out = await sw.apply("intraday", j);
    assert.equal(out, j);
    assert.equal(JSON.stringify(out), before);
    assert.equal(f.calls.n, 0);
  }
});

test("v2: only sectorCards swapped, the rest stays v1", async () => {
  const f = fakeFetch(compat());
  const sw = createCardsV2Switch({ env: ENV_V2, fetchImpl: f, now: () => OPEN_NOW });
  const j = v1Json();
  const out = await sw.apply("intraday", j);
  assert.equal(out.indexCardsSource, "v2");
  assert.equal(out.sectorCards.length, 11);
  assert.equal(out.sectorCards[0].outlook, "Bullish");
  assert.deepEqual(out.metrics, j.metrics);
  assert.deepEqual(out.engineLights, j.engineLights);
  assert.deepEqual(out.intraday, j.intraday);
  assert.deepEqual(out.meta, j.meta);
  assert.equal(out.version, j.version);
  assert.deepEqual(out.indexCardsV2, {
    asOfUtc: "2026-12-14T16:01:30Z", candleStartUtc: "2026-12-14T15:50:00.000Z",
    candleEndUtc: "2026-12-14T16:00:00Z", status: "OK", sessionState: "OPEN",
  });
  assert.equal(j.sectorCards[0].outlook, "Neutral");   // input not mutated
  assert.match(f.calls.url, /api\.github\.com\/repos\/bfrye1973\/frye-market-data\/contents\/data\/compat\/outlook_intraday_cards_v2\.json\?ref=engine25-cards-v2/);
  assert.equal(f.calls.auth, "Bearer test-token");
});

test("hourly reads the hourly compat file", async () => {
  const f = fakeFetch(compat({ end: "2026-12-14T15:30:00Z" }));
  const sw = createCardsV2Switch({ env: ENV_V2, fetchImpl: f, now: () => OPEN_NOW });
  const out = await sw.apply("hourly", v1Json());
  assert.equal(out.indexCardsSource, "v2");     // 35 min old: fresh for 1h
  assert.match(f.calls.url, /outlook_hourly_cards_v2\.json/);
});

async function reasonFor({ env = ENV_V2, body = compat(), status = 200, kind = "intraday", now = OPEN_NOW } = {}) {
  const sw = createCardsV2Switch({ env, fetchImpl: fakeFetch(body, { status }), now: () => now });
  const out = await sw.apply(kind, v1Json());
  assert.deepEqual(out.metrics, v1Json().metrics);
  if (out.indexCardsSource === "v1-fallback") {
    assert.deepEqual(out.sectorCards, v1Json().sectorCards);   // v1 cards kept
    assert.equal((await sw.status()).lastFallbackReason, out.indexCardsFallbackReason);
  }
  return [out.indexCardsSource, out.indexCardsFallbackReason];
}

test("every fallback reason serves v1 cards", async () => {
  assert.deepEqual(await reasonFor({ env: { INDEX_CARDS_SOURCE: "v2" } }), ["v1-fallback", REASONS.TOKEN_MISSING]);
  assert.deepEqual(await reasonFor({ status: 404, body: "{}" }), ["v1-fallback", REASONS.FETCH_FAILED]);
  assert.deepEqual(await reasonFor({ body: new Error("net down") }), ["v1-fallback", REASONS.FETCH_FAILED]);
  assert.deepEqual(await reasonFor({ body: "not json" }), ["v1-fallback", REASONS.INVALID]);
  assert.deepEqual(await reasonFor({ body: { hello: 1 } }), ["v1-fallback", REASONS.INVALID]);
  assert.deepEqual(await reasonFor({ body: compat({ status: "LOW_COVERAGE" }) }), ["v1-fallback", REASONS.STATUS_NOT_OK]);
  assert.deepEqual(await reasonFor({ body: compat({ n: 10 }) }), ["v1-fallback", REASONS.CARD_COUNT]);
  const shuffled = compat();
  shuffled.sectorCards.reverse();
  assert.deepEqual(await reasonFor({ body: shuffled }), ["v1-fallback", REASONS.CARD_COUNT]);
  // 10m: 21 min old during the session -> stale; 19 min -> fine
  assert.deepEqual(await reasonFor({ body: compat({ end: "2026-12-14T15:44:00Z" }) }), ["v1-fallback", REASONS.STALE]);
  assert.deepEqual(await reasonFor({ body: compat({ end: "2026-12-14T15:46:00Z" }) }), ["v2", undefined]);
  // 1h: 91 min old -> stale; 89 min -> fine
  assert.deepEqual(await reasonFor({ kind: "hourly", body: compat({ end: "2026-12-14T14:34:00Z" }) }), ["v1-fallback", REASONS.STALE]);
  assert.deepEqual(await reasonFor({ kind: "hourly", body: compat({ end: "2026-12-14T14:36:00Z" }) }), ["v2", undefined]);
  // calendar outside verified years fails closed
  assert.deepEqual(await reasonFor({ now: T("2030-01-07T16:00:00Z") }), ["v1-fallback", REASONS.CALENDAR_UNVERIFIED]);
});

test("closed session: last v2 reading is served, marked CLOSED", async () => {
  const fri = compat({ end: "2026-12-11T21:00:00Z" });
  const sw = createCardsV2Switch({ env: ENV_V2, fetchImpl: fakeFetch(fri), now: () => SAT_NOW });
  const out = await sw.apply("intraday", v1Json());
  assert.equal(out.indexCardsSource, "v2");
  assert.equal(out.indexCardsV2.sessionState, "CLOSED");
  // after the close on a weekday too
  const sw2 = createCardsV2Switch({ env: ENV_V2, fetchImpl: fakeFetch(compat()), now: () => T("2026-12-14T23:30:00Z") });
  assert.equal((await sw2.apply("intraday", v1Json())).indexCardsV2.sessionState, "CLOSED");
});

test("timeout: never waits past the timeout, failure is cached", async () => {
  let calls = 0;
  const hang = () => { calls += 1; return new Promise(() => {}); };
  const env = { ...ENV_V2, INDEX_CARDS_V2_TIMEOUT_MS: "50" };
  const sw = createCardsV2Switch({ env, fetchImpl: hang, now: () => OPEN_NOW });
  const t0 = Date.now();
  const out = await sw.apply("intraday", v1Json());
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(out.indexCardsFallbackReason, REASONS.FETCH_TIMEOUT);
  const t1 = Date.now();
  await sw.apply("intraday", v1Json());
  assert.ok(Date.now() - t1 < 40);       // cached, no second wait
  assert.equal(calls, 1);
});

test("cache: one fetch per cache period, refetch after it", async () => {
  let now = OPEN_NOW;
  const f = fakeFetch(compat());
  const sw = createCardsV2Switch({ env: ENV_V2, fetchImpl: f, now: () => now });
  await Promise.all([sw.apply("intraday", v1Json()), sw.apply("intraday", v1Json())]);
  await sw.apply("intraday", v1Json());
  assert.equal(f.calls.n, 1);
  now += 61_000;
  await sw.apply("intraday", v1Json());
  assert.equal(f.calls.n, 2);
});

test("status probes v2 even while the source is v1", async () => {
  const sw = createCardsV2Switch({ env: { INDEX_CARDS_V2_READ_TOKEN: "secret-xyz" }, fetchImpl: fakeFetch(compat()), now: () => OPEN_NOW });
  const st = await sw.status();
  assert.equal(st.source, "v1");
  assert.equal(st.v2Reachable, true);
  assert.equal(st.v2AsOfUtc, "2026-12-14T16:01:30Z");
  assert.equal(st.v2Check, "OK");
  assert.equal(st.lastFallbackReason, null);
  assert.equal(JSON.stringify(st).includes("secret-xyz"), false);   // token never echoed
});

test("non-object v1 bodies pass through untouched", () => {
  assert.equal(applyCards("intraday", null, { compat: compat() }, OPEN_NOW), null);
  const arr = [];
  assert.equal(applyCards("intraday", arr, { compat: compat() }, OPEN_NOW), arr);
});

test("NYSE regular session: open, close, early close, holiday, DST", () => {
  assert.equal(regularSessionState(T("2026-12-14T14:29:00Z")), "CLOSED");   // 9:29 ET
  assert.equal(regularSessionState(T("2026-12-14T14:30:00Z")), "OPEN");
  assert.equal(regularSessionState(T("2026-12-14T20:59:00Z")), "OPEN");
  assert.equal(regularSessionState(T("2026-12-14T21:00:00Z")), "CLOSED");   // 16:00 ET
  assert.equal(regularSessionState(T("2026-12-24T17:30:00Z")), "OPEN");     // 12:30 ET early close day
  assert.equal(regularSessionState(T("2026-12-24T18:00:00Z")), "CLOSED");   // 13:00 ET
  assert.equal(regularSessionState(T("2026-12-25T16:00:00Z")), "CLOSED");   // holiday
  assert.equal(regularSessionState(T("2027-07-06T13:30:00Z")), "OPEN");     // 9:30 EDT
  assert.equal(regularSessionState(T("2031-01-06T16:00:00Z")), "UNVERIFIED");
});

// ---- manager decisions on #827: 1h names/order drop-in, session start

const V1_HOURLY_NAMES = ["Communication Services", "Consumer Discretionary", "Consumer Staples", "Energy",
  "Financials", "Healthcare", "Industrials", "Materials", "Real Estate", "Utilities", "tech"];

function v1Hourly(names = V1_HOURLY_NAMES) {
  return { ...v1Json(), sectorCards: names.map((s) => ({ sector: s, breadth_pct: 50, momentum_pct: 50, nh: 0, nl: 0, up: 0, down: 0 })) };
}

function compatDistinct(end) {
  const c = compat({ end });
  c.sectorCards = c.sectorCards.map((x, i) => ({ ...x, breadth_pct: i }));   // tag each sector
  return c;
}

test("1h v2 uses the v1 hourly file's own sector names and order", () => {
  const c = compatDistinct("2026-12-14T15:30:00Z");
  const out = applyCards("hourly", v1Hourly(), { compat: c }, OPEN_NOW);
  assert.equal(out.indexCardsSource, "v2");
  assert.deepEqual(out.sectorCards.map((x) => x.sector), V1_HOURLY_NAMES);
  const byName = Object.fromEntries(out.sectorCards.map((x) => [x.sector, x.breadth_pct]));
  assert.equal(byName.tech, V1_ORDER.indexOf("Information Technology"));
  assert.equal(byName.Healthcare, V1_ORDER.indexOf("Health Care"));
  assert.equal(byName.Energy, V1_ORDER.indexOf("Energy"));
  assert.equal(c.sectorCards[0].sector, "Information Technology");   // compat not mutated
  // 10m stays canonical (no renaming)
  const ten = applyCards("intraday", v1Hourly(), { compat: compatDistinct("2026-12-14T16:00:00Z") }, OPEN_NOW);
  assert.deepEqual(ten.sectorCards.map((x) => x.sector), V1_ORDER);
});

test("1h name that cannot be matched -> v1 with V2_NAME_MAP", () => {
  const c = { compat: compat({ end: "2026-12-14T15:30:00Z" }) };
  const bad = V1_HOURLY_NAMES.slice();
  bad[10] = "Tech Stuff";
  const dup = V1_HOURLY_NAMES.slice();
  dup[10] = "Information Technology";
  dup[0] = "tech";
  for (const v1 of [v1Hourly(bad), v1Hourly(dup), v1Hourly(V1_HOURLY_NAMES.slice(0, 10)), { ...v1Json(), sectorCards: null }]) {
    const out = applyCards("hourly", v1, c, OPEN_NOW);
    assert.equal(out.indexCardsSource, "v1-fallback");
    assert.equal(out.indexCardsFallbackReason, REASONS.NAME_MAP);
    assert.equal(out.sectorCards, v1.sectorCards);
  }
  assert.equal(mapToV1Names(V1_HOURLY_NAMES.map((s) => ({ sector: s })), compat().sectorCards).length, 11);
});

test("session start: serve the last v2 reading while waiting, stale clock starts after the first candle", () => {
  const fri10 = { compat: compat({ end: "2026-12-11T21:00:00Z" }) };
  const st = (kind, iso, f = fri10) => {
    const out = applyCards(kind, kind === "hourly" ? v1Hourly() : v1Json(), f, T(iso));
    return out.indexCardsSource === "v2" ? out.indexCardsV2.sessionState : out.indexCardsFallbackReason;
  };
  // 10m: open 14:30Z, first candle ends 14:40Z, stale after 15:00Z if still no v2 candle
  assert.equal(st("intraday", "2026-12-14T14:31:00Z"), "WAITING_FIRST_CANDLE");
  assert.equal(st("intraday", "2026-12-14T14:41:00Z"), "WAITING_FIRST_CANDLE");
  assert.equal(st("intraday", "2026-12-14T14:59:00Z"), "WAITING_FIRST_CANDLE");
  assert.equal(st("intraday", "2026-12-14T15:01:00Z"), REASONS.STALE);
  // today's first candle published -> normal OPEN rules
  assert.equal(st("intraday", "2026-12-14T14:43:00Z", { compat: compat({ end: "2026-12-14T14:40:00Z" }) }), "OPEN");
  // 1h: first hour ends 15:30Z, stale after 17:00Z if still none
  assert.equal(st("hourly", "2026-12-14T15:10:00Z"), "WAITING_FIRST_HOUR");
  assert.equal(st("hourly", "2026-12-14T16:59:00Z"), "WAITING_FIRST_HOUR");
  assert.equal(st("hourly", "2026-12-14T17:01:00Z"), REASONS.STALE);
  assert.equal(st("hourly", "2026-12-14T15:33:00Z", { compat: compat({ end: "2026-12-14T15:30:00Z" }) }), "OPEN");
  // status not OK still falls back while waiting
  assert.equal(st("intraday", "2026-12-14T14:31:00Z", { compat: compat({ end: "2026-12-11T21:00:00Z", status: "FEED_FAILURE" }) }), REASONS.STATUS_NOT_OK);
});

// ---- #827 review fixes

test("a file with an UNAVAILABLE sector falls back to v1", () => {
  const out = applyCards("intraday", v1Json(), { compat: compat({ status: "SECTOR_UNAVAILABLE" }) }, OPEN_NOW);
  assert.equal(out.indexCardsSource, "v1-fallback");
  assert.equal(out.indexCardsFallbackReason, REASONS.SECTOR_UNAVAILABLE);
  assert.deepEqual(out.sectorCards, v1Json().sectorCards);
});

test("age limit: CLOSED / WAITING only for today or the previous NYSE session", () => {
  const st = (endIso, nowIso, kind = "intraday") => {
    const out = applyCards(kind, kind === "hourly" ? v1Hourly() : v1Json(), { compat: compat({ end: endIso }) }, T(nowIso));
    return out.indexCardsSource === "v2" ? out.indexCardsV2.sessionState : out.indexCardsFallbackReason;
  };
  const FRI_LAST = "2026-12-11T21:00:00Z";            // Fri Dec 11 16:00 ET
  assert.equal(st(FRI_LAST, "2026-12-14T04:00:00Z"), "CLOSED");                 // Sun 23:00 ET
  assert.equal(st(FRI_LAST, "2026-12-14T14:35:00Z"), "WAITING_FIRST_CANDLE");   // Mon 9:35 ET
  assert.equal(st(FRI_LAST, "2026-12-14T14:35:00Z", "hourly"), "WAITING_FIRST_HOUR");
  assert.equal(st("2026-12-04T21:00:00Z", "2026-12-14T14:35:00Z"), REASONS.STALE); // week old, Mon 9:35
  assert.equal(st("2026-12-04T21:00:00Z", "2026-12-12T18:00:00Z"), REASONS.STALE); // week old, Saturday
  assert.equal(st("2026-12-10T21:00:00Z", "2026-12-12T18:00:00Z"), REASONS.STALE); // Thursday's, on Saturday
  assert.equal(st("2026-12-14T21:00:00Z", "2026-12-15T02:00:00Z"), "CLOSED");     // Mon close, Mon 21:00 ET
  // holiday aware: Fri Dec 25 closed -> Thu Dec 24 (early close 13:00 ET) is the previous session on Mon Dec 28
  assert.equal(st("2026-12-24T18:00:00Z", "2026-12-28T14:35:00Z"), "WAITING_FIRST_CANDLE");
  assert.equal(st("2026-12-24T18:00:00Z", "2026-12-26T18:00:00Z"), "CLOSED");
});

test("candle end more than 2 min in the future -> V2_INVALID_FILE", () => {
  const st = (endMs) => applyCards("intraday", v1Json(), { compat: compat({ end: new Date(endMs).toISOString() }) }, OPEN_NOW);
  assert.equal(st(OPEN_NOW + 3 * 60_000).indexCardsFallbackReason, REASONS.INVALID);
  assert.equal(st(OPEN_NOW + 60_000).indexCardsSource, "v2");
});

test("timeout and cache settings are clamped", () => {
  const cfg = (e) => createCardsV2Switch({ env: e }).config();
  assert.equal(cfg({ INDEX_CARDS_V2_TIMEOUT_MS: "50" }).timeoutMs, 500);
  assert.equal(cfg({ INDEX_CARDS_V2_TIMEOUT_MS: "99999" }).timeoutMs, 5000);
  assert.equal(cfg({ INDEX_CARDS_V2_TIMEOUT_MS: "junk" }).timeoutMs, 2500);
  assert.equal(cfg({ INDEX_CARDS_V2_CACHE_MS: "1" }).cacheMs, 5000);
  assert.equal(cfg({ INDEX_CARDS_V2_CACHE_MS: "99999999" }).cacheMs, 600000);
  assert.equal(cfg({}).cacheMs, 60000);
  assert.equal("token" in cfg({ INDEX_CARDS_V2_READ_TOKEN: "secret-xyz" }), false);
});

test("lastFallbackReason clears when v2 serves again", async () => {
  let now = OPEN_NOW;
  let fail = true;
  const f = async () => (fail
    ? { ok: false, status: 503, text: async () => "" }
    : { ok: true, status: 200, text: async () => JSON.stringify(compat()) });
  const sw = createCardsV2Switch({ env: ENV_V2, fetchImpl: f, now: () => now });
  await sw.apply("intraday", v1Json());
  assert.equal((await sw.status()).lastFallbackReason, REASONS.FETCH_FAILED);
  fail = false;
  now += 61_000;
  const out = await sw.apply("intraday", v1Json());
  assert.equal(out.indexCardsSource, "v2");
  assert.equal((await sw.status()).lastFallbackReason, null);
});

// ---- route level: services/core/routes/live.js

async function withLiveRouter(env, compatBody, fn) {
  const saved = {};
  for (const k of ["INDEX_CARDS_SOURCE", "INDEX_CARDS_V2_READ_TOKEN", "INDEX_CARDS_V2_CACHE_MS"]) {
    saved[k] = process.env[k];
    if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
  }
  const realFetch = globalThis.fetch;
  const v1 = v1Json();
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.startsWith("http://127.0.0.1")) return realFetch(url, opts);
    const body = u.includes("frye-market-data") ? compatBody : v1;
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  const { default: liveRouter } = await import("../routes/live.js");
  const app = express();
  app.use("/live", liveRouter);
  const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base, v1, realFetch);
  } finally {
    server.close();
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

test("route /live/intraday + /live/hourly: v1 default body is the v1 file plus liveMeta only", async () => {
  await withLiveRouter({}, compat(), async (base, v1, realFetch) => {
    for (const p of ["/live/intraday", "/live/hourly"]) {
      const j = await (await realFetch(base + p)).json();
      const { liveMeta, ...rest } = j;
      assert.ok(liveMeta);
      assert.deepEqual(rest, v1);
      assert.equal("indexCardsSource" in j, false);
    }
    const st = await (await realFetch(base + "/live/index-cards-status")).json();
    assert.equal(st.source, "v1");
    assert.equal(st.v2Reachable, false);
  });
});

test("route /live/intraday: v2 swaps cards (real clock: open -> fresh file; closed -> CLOSED)", async () => {
  const now = Date.now();
  const fresh = compat({ end: new Date(now - 60_000).toISOString() });
  await withLiveRouter({ ...ENV_V2, INDEX_CARDS_V2_CACHE_MS: "1" }, fresh, async (base, v1, realFetch) => {
    const j = await (await realFetch(base + "/live/intraday")).json();
    const state = regularSessionState(now);
    if (state === "UNVERIFIED") {
      assert.equal(j.indexCardsSource, "v1-fallback");
    } else {
      assert.equal(j.indexCardsSource, "v2");
      const ok = state === "OPEN" ? ["OPEN", "WAITING_FIRST_CANDLE"] : [state];
      assert.ok(ok.includes(j.indexCardsV2.sessionState));
      assert.equal(j.sectorCards[0].outlook, "Bullish");
      assert.deepEqual(j.metrics, v1.metrics);
    }
  });
});

// ---- #837 preview route: GET /live/index-cards-v2/:tf

test("preview: serves v2 even with the switch off (v1 / unset), display fields only", async () => {
  for (const env of [{ INDEX_CARDS_V2_READ_TOKEN: "test-token" }, { INDEX_CARDS_SOURCE: "v1", INDEX_CARDS_V2_READ_TOKEN: "test-token" }, ENV_V2]) {
    const f = fakeFetch(compat());
    const sw = createCardsV2Switch({ env, fetchImpl: f, now: () => OPEN_NOW });
    const out = await sw.preview("intraday");
    assert.equal(out.ok, true);
    assert.equal(out.tf, "10m");
    assert.equal(out.status, "OK");
    assert.equal(out.sessionState, "OPEN");
    assert.equal(out.candleEndUtc, "2026-12-14T16:00:00Z");
    assert.equal(out.candleStartUtc, "2026-12-14T15:50:00.000Z");
    assert.equal(out.asOfUtc, "2026-12-14T16:01:30Z");
    assert.equal(out.sectorCards.length, 11);
    assert.deepEqual(Object.keys(out).sort(), ["asOfUtc", "candleEndUtc", "candleStartUtc", "ok", "sectorCards", "sessionState", "status", "tf"]);
    assert.ok(f.calls.url.includes("outlook_intraday_cards_v2.json"));
    assert.equal(JSON.stringify(out).includes("test-token"), false);
  }
});

test("preview 1h reads the hourly file and keeps canonical names", async () => {
  const f = fakeFetch(compat());
  const sw = createCardsV2Switch({ env: { INDEX_CARDS_V2_READ_TOKEN: "t" }, fetchImpl: f, now: () => OPEN_NOW });
  const out = await sw.preview("hourly");
  assert.equal(out.ok, true);
  assert.equal(out.tf, "1h");
  assert.ok(f.calls.url.includes("outlook_hourly_cards_v2.json"));
  assert.deepEqual(out.sectorCards.map((c) => c.sector), V1_ORDER);
});

test("preview: every problem is { ok:false, reason } with the switch's reasons, no token", async () => {
  const cases = [
    [{}, compat(), REASONS.TOKEN_MISSING],
    [{ INDEX_CARDS_V2_READ_TOKEN: "secret-xyz" }, new Error("net"), REASONS.FETCH_FAILED],
    [{ INDEX_CARDS_V2_READ_TOKEN: "secret-xyz" }, "{not json", REASONS.INVALID],
    [{ INDEX_CARDS_V2_READ_TOKEN: "secret-xyz" }, compat({ status: "DEGRADED" }), REASONS.STATUS_NOT_OK],
    [{ INDEX_CARDS_V2_READ_TOKEN: "secret-xyz" }, compat({ status: "SECTOR_UNAVAILABLE" }), REASONS.SECTOR_UNAVAILABLE],
    [{ INDEX_CARDS_V2_READ_TOKEN: "secret-xyz" }, compat({ n: 10 }), REASONS.CARD_COUNT],
    [{ INDEX_CARDS_V2_READ_TOKEN: "secret-xyz" }, compat({ end: "2026-12-14T15:00:00Z" }), REASONS.STALE],
  ];
  for (const [env, body, reason] of cases) {
    const sw = createCardsV2Switch({ env, fetchImpl: fakeFetch(body), now: () => OPEN_NOW });
    const out = await sw.preview("intraday");
    assert.equal(out.ok, false, reason);
    assert.equal(out.reason, reason);
    assert.equal("sectorCards" in out, false);
    assert.equal(JSON.stringify(out).includes("secret-xyz"), false);
  }
  const http = createCardsV2Switch({ env: ENV_V2, fetchImpl: fakeFetch(compat(), { status: 404 }), now: () => OPEN_NOW });
  assert.equal((await http.preview("intraday")).reason, REASONS.FETCH_FAILED);
});

test("preview: closed session serves the last reading marked CLOSED; bad kind; pure body", async () => {
  const sw = createCardsV2Switch({ env: ENV_V2, fetchImpl: fakeFetch(compat({ end: "2026-12-11T21:00:00Z" })), now: () => SAT_NOW });
  const out = await sw.preview("intraday");
  assert.equal(out.ok, true);
  assert.equal(out.sessionState, "CLOSED");
  assert.deepEqual(await sw.preview("weekly"), { ok: false, reason: PREVIEW_BAD_TF });
  assert.deepEqual(previewBody("intraday", { error: REASONS.FETCH_TIMEOUT }, OPEN_NOW), { ok: false, tf: "10m", reason: REASONS.FETCH_TIMEOUT });
  assert.equal(previewBody("hourly", { compat: null }, OPEN_NOW).reason, REASONS.INVALID);
});

test("preview never throws when the fetch implementation throws synchronously", async () => {
  const sw = createCardsV2Switch({ env: ENV_V2, fetchImpl: () => { throw new Error("boom"); }, now: () => OPEN_NOW });
  const out = await sw.preview("hourly");
  assert.equal(out.ok, false);
  assert.ok([REASONS.FETCH_FAILED, REASONS.ERROR].includes(out.reason));
});

test("route /live/index-cards-v2/:tf: v2 body with the switch off, 404 for other tf, live routes unchanged", async () => {
  const now = Date.now();
  const fresh = compat({ end: new Date(now - 60_000).toISOString() });
  await withLiveRouter({ INDEX_CARDS_V2_READ_TOKEN: "route-token", INDEX_CARDS_V2_CACHE_MS: "5000" }, fresh, async (base, v1, realFetch) => {
    const state = regularSessionState(now);
    for (const tf of ["10m", "1h"]) {
      const r = await realFetch(`${base}/live/index-cards-v2/${tf}`);
      assert.equal(r.status, 200);
      assert.match(r.headers.get("cache-control") || "", /no-store/);
      const text = await r.text();
      assert.equal(text.includes("route-token"), false);
      const j = JSON.parse(text);
      assert.equal(j.tf, tf);
      if (state === "UNVERIFIED") {
        assert.deepEqual([j.ok, j.reason], [false, REASONS.CALENDAR_UNVERIFIED]);
      } else {
        assert.equal(j.ok, true);
        assert.equal(j.sectorCards.length, 11);
        assert.equal(j.sectorCards[0].outlook, "Bullish");
      }
    }
    const bad = await realFetch(`${base}/live/index-cards-v2/4h`);
    assert.equal(bad.status, 404);
    assert.deepEqual(await bad.json(), { ok: false, reason: PREVIEW_BAD_TF });
    // Live v1 route is untouched by the preview (switch off).
    const live = await (await realFetch(base + "/live/intraday")).json();
    assert.equal("indexCardsSource" in live, false);
    assert.deepEqual(live.sectorCards, v1.sectorCards);
  });
});

test("route /live/index-cards-v2/10m without a token: ok:false V2_TOKEN_MISSING, status 200", async () => {
  await withLiveRouter({}, compat(), async (base, _v1, realFetch) => {
    const r = await realFetch(`${base}/live/index-cards-v2/10m`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: false, tf: "10m", reason: REASONS.TOKEN_MISSING });
  });
});
