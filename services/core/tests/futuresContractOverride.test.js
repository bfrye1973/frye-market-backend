// ES contract selection (Dec 3 2026 data bug). Synthetic snapshot rows only; fetch is stubbed.
// The shelves provider ignored ES_CONTRACT_OVERRIDE and picked its own contract, so the published
// ES price could sit on another contract than the bars. Now the route and the provider share one rule:
// explicit contract > env override > nearest settlement then volume; an expired override fails closed.
import test from "node:test";
import assert from "node:assert/strict";

process.env.POLYGON_API_KEY = process.env.POLYGON_API_KEY || "synthetic-test-key";
process.env.FUTURES_RESOLVE_CACHE_MS = "0";

const sel = await import("../providers/futuresContractSelection.js");
const provider = await import("../providers/futuresOhlcProvider.js");
const route = await import("../routes/futuresOhlc.js");

const ENV_KEYS = ["ES_CONTRACT_OVERRIDE", "FUTURES_ES_CONTRACT_OVERRIDE", "FUTURES_NQ_CONTRACT_OVERRIDE"];
function withEnv(vars, fn) {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, vars);
  const restore = () => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
  return Promise.resolve().then(fn).finally(restore);
}

// A quarterly ES contract ~6 months ahead of the real clock (route reads Date.now()).
function futureEsContract(monthsAhead = 6) {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + monthsAhead);
  const q = [2, 5, 8, 11].find((m) => m >= d.getUTCMonth()) ?? 2;
  const year = q >= d.getUTCMonth() ? d.getUTCFullYear() : d.getUTCFullYear() + 1;
  return `ES${"FGHJKMNQUVXZ"[q]}${String(year).slice(-1)}`;
}

// Synthetic Polygon snapshot: dated relative to now so the nearest rule is clock-proof.
function snapshotRows() {
  const day = 86400000, iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const now = Date.now();
  return [
    { details: { ticker: "ESOLD", product_code: "ES", settlement_date: iso(now - 30 * day) }, session: { volume: 9e6, close: 6000 } },
    { details: { ticker: "ESZ6", product_code: "ES", settlement_date: iso(now + 15 * day) }, session: { volume: 100, close: 7000 } },
    { details: { ticker: "ESH7", product_code: "ES", settlement_date: iso(now + 105 * day) }, session: { volume: 900000, close: 7070 } },
    { details: { ticker: "ESZ6-ESH7", product_code: "ES", settlement_date: iso(now + 15 * day) }, session: { volume: 5e6, close: -70 } },
    { details: { ticker: "ESZ5", product_code: "ES", settlement_date: iso(now - 350 * day) }, session: { volume: 1, close: 6000 } },
  ];
}
let fetchCalls = 0;
const realFetch = globalThis.fetch;
function stubFetch() {
  fetchCalls = 0;
  globalThis.fetch = async (url) => {
    fetchCalls += 1;
    assert.ok(String(url).includes("/futures/v1/snapshot"), "only the snapshot is fetched");
    const body = JSON.stringify({ results: snapshotRows() });
    return { ok: true, status: 200, text: async () => body };
  };
}
test.afterEach(() => { globalThis.fetch = realFetch; });

test("provider resolves to ES_CONTRACT_OVERRIDE when set (no snapshot call)", async () => {
  stubFetch();
  await withEnv({ ES_CONTRACT_OVERRIDE: "ESZ6" }, async () => {
    const r = await provider.resolveFuturesContract("ES", { nowMs: Date.parse("2026-12-03T12:00:00Z") });
    assert.equal(r.resolvedSymbol, "ESZ6");
    assert.equal(r.selectionRule, "env_contract_override");
    assert.equal(r.overrideEnv, "ES_CONTRACT_OVERRIDE");
    assert.equal(r.overrideExpiresAtUtc, "2026-12-18T13:30:00.000Z");
  });
  assert.equal(fetchCalls, 0);
});

test("FUTURES_ES_CONTRACT_OVERRIDE is used when ES_CONTRACT_OVERRIDE is unset; ES_CONTRACT_OVERRIDE wins when both", async () => {
  const nowMs = Date.parse("2026-12-03T12:00:00Z");
  await withEnv({ FUTURES_ES_CONTRACT_OVERRIDE: "esz6" }, async () => {
    const r = await provider.resolveFuturesContract("ES", { nowMs });
    assert.equal(r.resolvedSymbol, "ESZ6");
    assert.equal(r.overrideEnv, "FUTURES_ES_CONTRACT_OVERRIDE");
  });
  await withEnv({ ES_CONTRACT_OVERRIDE: "ESH7", FUTURES_ES_CONTRACT_OVERRIDE: "ESZ6" }, async () => {
    assert.equal((await provider.resolveFuturesContract("ES", { nowMs })).resolvedSymbol, "ESH7");
  });
});

test("override unset: falls back to nearest settlement then volume (front month, not the higher-volume next month)", async () => {
  stubFetch();
  await withEnv({}, async () => {
    const r = await provider.resolveFuturesContract("ES");
    assert.equal(r.resolvedSymbol, "ESZ6");
    assert.equal(r.selectionRule, "plain_non_spread_contract_nearest_settlement_then_volume");
    assert.equal(r.candidateCount, 2, "expired and spread rows dropped");
  });
  assert.equal(fetchCalls, 1);
});

test("expired override fails closed with CONTRACT_OVERRIDE_EXPIRED (nothing served)", async () => {
  stubFetch();
  await withEnv({ ES_CONTRACT_OVERRIDE: "ESZ6" }, async () => {
    await assert.rejects(provider.resolveFuturesContract("ES", { nowMs: Date.parse("2026-12-18T13:30:00Z") }),
      (e) => e.code === "CONTRACT_OVERRIDE_EXPIRED" && /ESZ6 expired at 2026-12-18T13:30:00.000Z/.test(e.message));
    // A minute earlier it is still live.
    assert.equal((await provider.resolveFuturesContract("ES", { nowMs: Date.parse("2026-12-18T13:29:00Z") })).resolvedSymbol, "ESZ6");
  });
  await withEnv({ ES_CONTRACT_OVERRIDE: "ESZ5" }, async () => {
    await assert.rejects(provider.resolveFuturesContract("ES"), (e) => e.code === "CONTRACT_OVERRIDE_EXPIRED");
  });
  await withEnv({ ES_CONTRACT_OVERRIDE: "ESZ16" }, async () => {
    await assert.rejects(provider.resolveFuturesContract("ES"), (e) => e.code === "CONTRACT_OVERRIDE_EXPIRED");
  });
  assert.equal(fetchCalls, 0, "never falls back to the snapshot");
});

test("unrecognised override fails closed (junk / another root)", async () => {
  for (const bad of ["ESX", "NQZ6", "Z6"]) {
    await withEnv({ ES_CONTRACT_OVERRIDE: bad }, async () => {
      await assert.rejects(provider.resolveFuturesContract("ES"), (e) => e.code === "CONTRACT_OVERRIDE_UNRECOGNISED", bad);
    });
  }
});

test("explicit contract beats the override (route precedence)", async () => {
  stubFetch();
  await withEnv({ ES_CONTRACT_OVERRIDE: "ESZ6" }, async () => {
    const p = await provider.resolveFuturesContract("ESH27");
    const r = await route.resolveFuturesContract("ESH27");
    assert.equal(p.resolvedSymbol, "ESH7");
    assert.equal(r.resolvedSymbol, "ESH7");
    assert.equal(p.selectionRule, r.selectionRule);
  });
});

test("route and provider agree in every case (override set / unset / both names / expired / unrecognised)", async () => {
  const live = futureEsContract();
  const cases = [
    {},
    { ES_CONTRACT_OVERRIDE: live },
    { FUTURES_ES_CONTRACT_OVERRIDE: live },
    { ES_CONTRACT_OVERRIDE: live, FUTURES_ES_CONTRACT_OVERRIDE: "ESZ5" },
    { ES_CONTRACT_OVERRIDE: "ESZ5" },
    { ES_CONTRACT_OVERRIDE: "junk" },
  ];
  for (const env of cases) {
    stubFetch();
    await withEnv(env, async () => {
      const settle = async (fn) => { try { return { sym: (await fn()).resolvedSymbol }; } catch (e) { return { err: e.code ?? e.message }; } };
      const p = await settle(() => provider.resolveFuturesContract("ES"));
      const r = await settle(() => route.resolveFuturesContract("ES"));
      assert.deepEqual(p, r, JSON.stringify(env));
    });
  }
});

test("contract expiry = third Friday 13:30 UTC (equity index quarterlies only)", () => {
  const now = Date.parse("2026-12-03T00:00:00Z");
  assert.equal(new Date(sel.contractExpiryMs("ESZ6", now)).toISOString(), "2026-12-18T13:30:00.000Z");
  assert.equal(new Date(sel.contractExpiryMs("ESH7", now)).toISOString(), "2027-03-19T13:30:00.000Z");
  assert.equal(new Date(sel.contractExpiryMs("MESZ26", now)).toISOString(), "2026-12-18T13:30:00.000Z");
  assert.equal(sel.contractExpiryMs("CLF7", now), null, "non-equity: unknown, not checked");
});

// ES Master history across rolls (Dec 12 2026): an expired quarterly contract is no longer in the snapshot,
// so an EXPLICIT request for it reads that ticker directly (up to 2 years after expiry). Root requests unchanged.
function pastEsContract(monthsAgo) {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - monthsAgo);
  const q = [2, 5, 8, 11].filter((m) => m <= d.getUTCMonth()).pop();
  const year = q === undefined ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
  return `ES${"FGHJKMNQUVXZ"[q === undefined ? 11 : q]}${String(year).slice(-1)}`;
}

test("route: explicit expired contract not in the snapshot is read directly; too old or not expired still fails", async () => {
  stubFetch();
  await withEnv({}, async () => {
    const recent = pastEsContract(5); // expired 2-5 months ago, not in the synthetic snapshot
    assert.ok(!snapshotRows().some((r) => r.details.ticker === recent));
    const r = await route.resolveFuturesContract(recent);
    assert.equal(r.resolvedSymbol, recent);
    assert.equal(r.selectionRule, "explicit_expired_contract_direct");
    await assert.rejects(route.resolveFuturesContract(pastEsContract(30)), /Could not resolve explicit/);
    await assert.rejects(route.resolveFuturesContract(futureEsContract(9)), /Could not resolve explicit/);
    // Root request: unchanged (nearest live contract from the snapshot).
    assert.equal((await route.resolveFuturesContract("ES")).resolvedSymbol, "ESZ6");
  });
});
