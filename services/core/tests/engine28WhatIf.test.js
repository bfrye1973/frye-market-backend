// Engine 28 What-If Log — synthetic bars and synthetic journal trades only (no market data).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

import {
  WHAT_IF_LABEL, VARIANTS, contractsFor, simulate, edge20Stop, zw15Stop, resolveZones, parseNegZones,
  buildWhatIfRecord, summarize, barCoverage, liveZoneStop, KNOWN_BAD_FILL, contractBars,
} from "../logic/engine28WhatIf/whatIfCore.js";
import { runWhatIf, mergeBars, CODE_VERSION } from "../logic/engine28WhatIf/whatIfRun.js";
import { writeWhatIfLog, readWhatIfLog, whatIfEnabled } from "../logic/engine28WhatIf/whatIfStore.js";
import { emptyBarCache, refreshBarCache, cachedBars, addBars } from "../logic/engine28WhatIf/whatIfBars.js";
import { makeEngine28WhatIfRouter, startEngine28WhatIfJob, RUN_EVERY_MS } from "../routes/engine28WhatIf.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const T0 = Date.parse("2099-01-05T15:00:00Z") / 1000; // a Monday, synthetic

/** 1m bars from [open, high, low, close] tuples, starting at start (sec). */
function bars(rows, start = T0 + 60) {
  return rows.map(([o, h, l, c], i) => ({ time: start + i * 60, open: o, high: h, low: l, close: c }));
}
const flat = (px, n) => Array.from({ length: n }, () => [px, px + 1, px - 1, px]);
const V = (id) => VARIANTS.find((v) => v.id === id);

function journalTrade(over = {}) {
  return {
    tradeId: "TRD-SYN-1",
    strategyId: "intraday_scalp@10m",
    accountMode: "PAPER",
    assetType: "FUTURES",
    symbol: "ES",
    direction: "LONG",
    status: "CLOSED",
    entry: { time: new Date(T0 * 1000 + 30000).toISOString(), price: 7000, qty: 3 },
    openingPlan: {
      officialStopPrice: 6960,
      threeBlockManagement: { blocks: [{ targetPrice: 7100 }, { targetPrice: 7150 }, { targetPrice: 7150 }] },
    },
    summary: { realizedPoints: 123, realizedPnL: 615 },
    events: [],
    ...over,
  };
}

test("$300 sizing: floor(300 / (stop x 5)) capped at 3; 0 = skip, or 1 MES for V1b", () => {
  assert.equal(contractsFor(V("SIZE300_ADD40"), 20), 3);
  assert.equal(contractsFor(V("SIZE300_ADD40"), 25), 2);
  assert.equal(contractsFor(V("SIZE300_ADD40"), 60), 1);
  assert.equal(contractsFor(V("SIZE300_ADD40"), 60.25), 0);
  assert.equal(contractsFor(V("SIZE300_ONLY"), 75), 1);
  assert.equal(V("SIZE300_ONLY").reportAs, "V1b");
  assert.equal(contractsFor(V("EDGE20_HALFSTOP"), 75), 3);
  assert.equal(contractsFor(V("ZW15_STOP"), 10), 3);
});

test("stop first when one bar touches the stop and a target", () => {
  const r = simulate({ direction: "LONG", entryPrice: 7000, stopPrice: 6960, targets: [7100, 7150, 7150], startContracts: 3, bars: bars([[7000, 7101, 6959, 7050]]) });
  assert.equal(r.status, "CLOSED");
  assert.ok(r.contracts.every((c) => c.reason === "PROTECTIVE_STOP" && c.price === 6960));
  assert.equal(r.dollars, -600);
});

test("gap through the stop fills at the open", () => {
  const r = simulate({ direction: "SHORT", entryPrice: 7000, stopPrice: 7040, targets: [6900, 6850, 6850], startContracts: 1, bars: bars([[7050, 7055, 7045, 7050]]) });
  assert.equal(r.contracts[0].price, 7050);
  assert.equal(r.totalPoints, -50);
});

test("SIZE300_ADD40: add to 3 at +40, stop to entry, C1 -> P1, C2/C3 -> P2", () => {
  const path_ = [...flat(7010, 2), [7010, 7041, 7009, 7040], [7040, 7060, 7035, 7058], [7058, 7101, 7055, 7100], [7100, 7120, 7090, 7110], [7110, 7151, 7105, 7150]];
  const r = simulate({ direction: "LONG", entryPrice: 7000, stopPrice: 6960, targets: [7100, 7150, 7150], startContracts: 1, addTrigger: 40, bars: bars(path_) });
  assert.equal(r.status, "CLOSED");
  assert.equal(r.scaledIn, 2);
  assert.equal(r.addPrice, 7040);
  const ids = Object.fromEntries(r.contracts.map((c) => [c.id, c]));
  assert.equal(ids.C1.price, 7100);
  assert.equal(ids.C2.price, 7150);
  assert.equal(ids.C3.price, 7150);
  assert.equal(r.totalPoints, 100 + 110 + 110);
  assert.equal(r.dollars, 1600);
});

test("SIZE300_ADD40: back to entry after the add stops everything at breakeven", () => {
  const path_ = [[7000, 7041, 6999, 7040], [7040, 7042, 7020, 7025], [7025, 7026, 6999, 7000]];
  const r = simulate({ direction: "LONG", entryPrice: 7000, stopPrice: 6960, targets: [7100, 7150, 7150], startContracts: 1, addTrigger: 40, bars: bars(path_) });
  assert.equal(r.scaledIn, 2);
  assert.ok(r.contracts.every((c) => c.price === 7000));
  assert.equal(r.totalPoints, -80);
  assert.equal(r.dollars, -400);
});

test("no add when P1 is no further than the trigger", () => {
  const r = simulate({ direction: "LONG", entryPrice: 7000, stopPrice: 6960, targets: [7030, 7060, 7060], startContracts: 1, addTrigger: 40, bars: bars([[7000, 7061, 6999, 7060]]) });
  assert.equal(r.scaledIn, 0);
});

test("no lookahead: halfway breakeven and the 50% lock act from the NEXT bar only", () => {
  // Bar 1 reaches halfway (+50) and comes back below entry in the same bar: not stopped at breakeven there.
  const r = simulate({ direction: "LONG", entryPrice: 7000, stopPrice: 6960, targets: [7100, 7150, 7150], startContracts: 3, bars: bars([[7000, 7050, 6990, 6995], [6995, 6996, 6985, 6990]]) });
  assert.equal(r.status, "CLOSED");
  assert.ok(r.contracts.every((c) => c.reason === "BREAKEVEN_STOP" && c.price === 6995), "next bar gaps under entry -> fills at open");
  const off = simulate({ direction: "LONG", entryPrice: 7000, stopPrice: 6960, targets: [7100, 7150, 7150], startContracts: 3, halfwayBreakeven: false, bars: bars([[7000, 7050, 6990, 6995], [6995, 6996, 6985, 6990]]) });
  assert.equal(off.status, "OPEN");
});

test("after P1: max(breakeven, 50% of best), tighten only", () => {
  const r = simulate({ direction: "SHORT", entryPrice: 7000, stopPrice: 7040, targets: [6900, 6800, 6800], startContracts: 3,
    bars: bars([[7000, 7001, 6899, 6900], [6900, 6905, 6880, 6890], [6890, 6950, 6889, 6945]]) });
  // best after bar 2 = 120 -> lock 60 -> stop 6940; bar 3 high 6950 -> C2/C3 out at 6940
  const c2 = r.contracts.find((c) => c.id === "C2");
  assert.equal(c2.price, 6940);
  assert.equal(c2.reason, "PROFIT_LOCK_50");
  assert.equal(r.contracts.find((c) => c.id === "C1").price, 6900);
});

test("EDGE20_HALFSTOP: edge entry -> stop halfway midline to far edge; otherwise live stop", () => {
  const zone = { lo: 7000, hi: 7050, mid: 7025 };
  assert.deepEqual(edge20Stop({ direction: "SHORT", entryPrice: 7005, liveStop: 7068, zone }), { stop: 7037.5, rule: "EDGE_ENTRY_HALF_STOP" });
  assert.deepEqual(edge20Stop({ direction: "SHORT", entryPrice: 6995, liveStop: 7068, zone }), { stop: 7037.5, rule: "EDGE_ENTRY_HALF_STOP" });
  assert.deepEqual(edge20Stop({ direction: "SHORT", entryPrice: 7020, liveStop: 7068, zone }), { stop: 7068, rule: "LIVE_STOP" });
  assert.deepEqual(edge20Stop({ direction: "LONG", entryPrice: 7045, liveStop: 6982, zone }), { stop: 7012.5, rule: "EDGE_ENTRY_HALF_STOP" });
  assert.equal(edge20Stop({ direction: "LONG", entryPrice: 7045, liveStop: 6982, zone: { lo: 7000, hi: 7051, mid: 7025.5 } }).stop, 7012.75);
});

test("ZW15_STOP: 15% of width (min 2 pts) beyond the far edge, rounded outward", () => {
  assert.equal(zw15Stop({ direction: "SHORT", zone: { lo: 7000, hi: 7050 } }), 7057.5);
  assert.equal(zw15Stop({ direction: "SHORT", zone: { lo: 7000, hi: 7051 } }), 7058.75);
  assert.equal(zw15Stop({ direction: "LONG", zone: { lo: 7000, hi: 7051 } }), 6992.25);
  assert.equal(zw15Stop({ direction: "LONG", zone: { lo: 7000, hi: 7010 } }), 6998);
});

test("zones: openingPlan first, else owner zone whose 0.25% stop matches; target by P2 midline", () => {
  const owner = parseNegZones("| NEG 7100.00-7140.00\n| NEG 6980.00-7020.00\n| NEG 6800.00-6840.00");
  const stop = liveZoneStop("LONG", { lo: 6980 });
  const z = resolveZones({ direction: "LONG", entryPrice: 7000, officialStop: stop, p2: 7120, ownerZones: owner });
  assert.equal(z.source, "OWNER_ZONES_FILE_STOP_MATCH");
  assert.deepEqual([z.entryZone.lo, z.entryZone.hi, z.targetZone.lo], [6980, 7020, 7100]);
  const p = resolveZones({ direction: "LONG", entryPrice: 7000, officialStop: stop, p2: 7120, ownerZones: owner, openingPlan: { entryZone: { low: 6990, high: 7010 } } });
  assert.equal(p.source, "JOURNAL_OPENING_PLAN");
  const miss = resolveZones({ direction: "LONG", entryPrice: 7000, officialStop: 6000, p2: 7120, ownerZones: owner });
  assert.equal(miss.entryZone, null);
  assert.equal(miss.reason, "ENTRY_ZONE_NOT_FOUND_IN_OWNER_ZONES");
});

test("record: SHADOW label, LIVE read from the journal (not recomputed), every variant computed", () => {
  const owner = parseNegZones("| NEG 6980.00-7020.00\n| NEG 7130.00-7170.00");
  const t = journalTrade({ openingPlan: { officialStopPrice: liveZoneStop("LONG", { lo: 6980 }), threeBlockManagement: { blocks: [{ targetPrice: 7100 }, { targetPrice: 7150 }, { targetPrice: 7150 }] } } });
  const b = bars([...flat(7010, 3), [7010, 7101, 7005, 7100], [7100, 7151, 7095, 7150]]);
  const r = buildWhatIfRecord({ trade: t, bars: b, ownerZones: owner });
  assert.equal(r.label, WHAT_IF_LABEL);
  assert.equal(r.label, "SHADOW — not traded");
  assert.equal(r.live.dollars, 615);
  assert.equal(r.live.status, "CLOSED");
  for (const id of ["SIZE300_ADD40", "SIZE300_ONLY", "EDGE20_HALFSTOP", "ZW15_STOP"]) {
    assert.equal(r.variants[id].shadow, WHAT_IF_LABEL, id);
    assert.equal(r.variants[id].status, "CLOSED", id);
  }
  assert.equal(r.variants.ZW15_STOP.stopPrice, 6974);
  assert.equal(r.variants.SIZE300_ADD40.startContracts, 1); // stop 35.75 pts -> 1 MES
  assert.equal(r.variants.EDGE20_HALFSTOP.stopRule, "LIVE_STOP");
  assert.equal(r.final, true);
  // first bar used = first bar starting at/after the fill (T0+60), never the fill's own minute
  assert.equal(r.bars.first, T0 + 60);
});

test("record: no entry zone -> zone variants UNAVAILABLE; wide stop -> SIZE300_ADD40 SKIPPED", () => {
  const t = journalTrade({ openingPlan: { officialStopPrice: 6900, threeBlockManagement: { blocks: [{ targetPrice: 7100 }, { targetPrice: 7150 }] } } });
  const r = buildWhatIfRecord({ trade: t, bars: bars(flat(7000, 5)), ownerZones: [] });
  assert.equal(r.variants.EDGE20_HALFSTOP.status, "UNAVAILABLE");
  assert.equal(r.variants.ZW15_STOP.status, "UNAVAILABLE");
  assert.equal(r.variants.SIZE300_ADD40.status, "SKIPPED");
  assert.equal(r.variants.SIZE300_ONLY.startContracts, 1);
  assert.equal(r.variants.SIZE300_ONLY.status, "OPEN");
  assert.equal(r.final, false);
});

test("bar gap that is not the market close -> UNKNOWN, never guessed", () => {
  const b = [...bars(flat(7000, 3)), ...bars(flat(7000, 3), T0 + 4 * 3600)];
  assert.equal(barCoverage(b, T0).reason, "1M_BAR_GAP");
  const r = buildWhatIfRecord({ trade: journalTrade(), bars: b, ownerZones: [] });
  assert.equal(r.variants.SIZE300_ONLY.status, "UNKNOWN");
  // weekend close is fine (Fri 21:59Z -> Sun 23:00Z)
  const fri = Date.parse("2099-01-02T21:58:00Z") / 1000;
  const sun = Date.parse("2099-01-04T23:00:00Z") / 1000;
  assert.equal(barCoverage([...bars(flat(1, 2), fri), ...bars(flat(1, 2), sun)], fri).ok, true);
});

test("mergeBars drops the forming bar and later lists win", () => {
  const now = T0 + 600;
  const m = mergeBars([[{ time: T0, open: 1, high: 2, low: 0, close: 1 }], [{ time: T0, open: 5, high: 6, low: 4, close: 5 }, { time: now - 30, open: 1, high: 1, low: 1, close: 1 }]], now);
  assert.equal(m.length, 1);
  assert.equal(m[0].open, 5);
});

test("run: Strategy 1 PAPER only, from date, final records kept, bad fills out of totals", () => {
  const b = bars([...flat(7010, 3), [7010, 7101, 7005, 7100], [7100, 7151, 7095, 7150]]);
  const trades = [
    journalTrade(),
    journalTrade({ tradeId: "OTHER", strategyId: "other@1m" }),
    journalTrade({ tradeId: "OLD", entry: { time: "2026-11-01T00:00:00Z", price: 7000, qty: 3 } }),
    journalTrade({ tradeId: KNOWN_BAD_FILL[0], summary: { realizedPoints: -999, realizedPnL: -4995 } }),
  ];
  const log = runWhatIf({ trades, bars: b, ownerZonesText: "", nowMs: (T0 + 3600) * 1000 });
  assert.deepEqual(Object.keys(log.trades).sort(), [KNOWN_BAD_FILL[0], "TRD-SYN-1"].sort());
  assert.equal(log.label, WHAT_IF_LABEL);
  assert.equal(log.totals.all.LIVE.netDollars, 615);
  assert.equal(log.totals.all.LIVE.taken, 1);
  assert.equal(log.totals.all.SIZE300_ADD40.trades, 1);
  assert.ok(log.totals.all.ZW15_STOP.unknownOrUnavailable >= 1);
  // a final record is kept as-is on the next run, even when bars are gone
  log.trades["TRD-SYN-1"].final = true;
  const next = runWhatIf({ trades, bars: [], ownerZonesText: "", prevLog: log, nowMs: (T0 + 7200) * 1000 });
  assert.equal(next.trades["TRD-SYN-1"].computedAt, log.trades["TRD-SYN-1"].computedAt);
  assert.equal(next.trades["TRD-SYN-1"].codeVersion, CODE_VERSION);
  assert.equal(next.counts.keptFinal, 2); // both records settled (all variants closed)
});

test("summarize: win rate, largest loss, skipped and scaled counts", () => {
  const rec = (id, d, v) => ({ status: "OK", tradeId: id, live: { status: "CLOSED", dollars: d }, variants: { SIZE300_ADD40: v } });
  const s = summarize([
    rec("a", 500, { status: "CLOSED", dollars: 800, scaledIn: 2, startContracts: 1 }),
    rec("b", -300, { status: "SKIPPED", dollars: 0, startContracts: 0 }),
    rec("c", -200, { status: "CLOSED", dollars: -150, scaledIn: 0, startContracts: 1 }),
  ]);
  assert.equal(s.LIVE.netDollars, 0);
  assert.equal(s.LIVE.largestLoss, -300);
  assert.equal(s.SIZE300_ADD40.netDollars, 650);
  assert.equal(s.SIZE300_ADD40.winRatePct, 50);
  assert.equal(s.SIZE300_ADD40.skipped, 1);
  assert.equal(s.SIZE300_ADD40.scaledIn, 1);
  assert.equal(s.SIZE300_ADD40.reducedSize, 2);
});

async function get(router, url) {
  const app = express();
  app.use("/api/v1", router);
  const server = app.listen(0);
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}${url}`);
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test("GET /api/v1/engine28/what-if: not run yet, then latest per trade + totals, tradeId filter", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "whatif-"));
  const file = path.join(dir, "what-if-log.json");
  let r = await get(makeEngine28WhatIfRouter({ env: {}, file }), "/api/v1/engine28/what-if");
  assert.equal(r.body.status, "NOT_RUN_YET");
  assert.equal(r.body.enabled, false);
  assert.equal(r.body.label, WHAT_IF_LABEL);
  const log = runWhatIf({ trades: [journalTrade(), journalTrade({ tradeId: "TRD-SYN-2" })], bars: bars(flat(7000, 3)), ownerZonesText: "", nowMs: (T0 + 3600) * 1000 });
  writeWhatIfLog(file, log);
  assert.equal(readWhatIfLog(file).status, "OK");
  assert.equal((fs.statSync(file).mode & 0o777), 0o600);
  r = await get(makeEngine28WhatIfRouter({ env: { ENGINE28_WHAT_IF_LOG_ENABLED: "true" }, file }), "/api/v1/engine28/what-if");
  assert.equal(r.body.status, "OK");
  assert.equal(r.body.enabled, true);
  assert.equal(r.body.trades.length, 2);
  assert.ok(r.body.totals.all.SIZE300_ONLY);
  r = await get(makeEngine28WhatIfRouter({ env: {}, file }), "/api/v1/engine28/what-if?tradeId=TRD-SYN-2");
  assert.equal(r.body.trades.length, 1);
});

test("scheduler: OFF by default; when on, every 5 min and after a journal change (>= 60 s apart), one run at a time", async () => {
  assert.equal(whatIfEnabled({}), false);
  assert.deepEqual(startEngine28WhatIfJob({ env: {} }), { enabled: false });
  let clock = 1_000_000;
  let mtime = 1;
  const spawned = [];
  const children = [];
  const spawnImpl = (cmd, args) => {
    spawned.push(args[args.length - 1]);
    const handlers = {};
    const child = { stdout: null, stderr: null, on: (ev, fn) => { handlers[ev] = fn; } };
    children.push(handlers);
    return child;
  };
  const job = startEngine28WhatIfJob({ env: { ENGINE28_WHAT_IF_LOG_ENABLED: "true" }, port: 1, spawnImpl, statImpl: async () => ({ mtimeMs: mtime }), now: () => clock, firstDelayMs: 1e9, log: () => {} });
  try {
    assert.equal(job.enabled, true);
    assert.equal(await job.tick(), true);
    assert.deepEqual(spawned, ["SCHEDULE"]);
    clock += 120_000; mtime = 2;
    assert.equal(await job.tick(), false, "still running: no second child");
    children[0].close();
    mtime = 3;
    assert.equal(await job.tick(), true);
    assert.deepEqual(spawned, ["SCHEDULE", "JOURNAL_CHANGE"]);
    children[1].close();
    clock += 10_000; mtime = 4;
    assert.equal(await job.tick(), false, "under 60 s since the last run");
    clock += RUN_EVERY_MS;
    assert.equal(await job.tick(), true);
    assert.equal(spawned[2], "SCHEDULE");
  } finally {
    job.stop();
  }
});

test("observer boundary: What-If code has no order, journal-write or trading imports", () => {
  const files = ["../logic/engine28WhatIf/whatIfCore.js", "../logic/engine28WhatIf/whatIfRun.js", "../logic/engine28WhatIf/whatIfStore.js", "../logic/engine28WhatIf/whatIfBars.js", "../logic/engine28WhatIf/job.mjs", "../routes/engine28WhatIf.js"];
  for (const f of files) {
    const src = fs.readFileSync(path.join(here, f), "utf8");
    assert.doesNotMatch(src, /engine8|tradeJournalStore|schwab|ironbeam|rithmic|placeOrder|cancelOrder/i, f);
    assert.doesNotMatch(src, /method:\s*["'](POST|PUT|PATCH|DELETE)/i, f);
    assert.doesNotMatch(src, /es-smz-manual-zones\.txt["'][^\n]*write/i, f);
  }
});

// ---------------- Sentinel fixes (Dec 7) ----------------

test("fix 1: a halt AFTER the simulated exit does not make the trade UNKNOWN", () => {
  // Stopped in the 3rd minute; a 4-hour data gap comes later (e.g. the next day's halt).
  const b = [...bars([[7000, 7001, 6995, 6998], [6998, 6999, 6980, 6985], [6985, 6986, 6950, 6955]]), ...bars(flat(6950, 3), T0 + 5 * 3600)];
  const r = buildWhatIfRecord({ trade: journalTrade(), bars: b, ownerZones: [] });
  assert.equal(r.variants.SIZE300_ONLY.status, "CLOSED");
  assert.equal(r.variants.SIZE300_ONLY.contracts[0].reason, "PROTECTIVE_STOP");
  assert.equal(r.bars.coverage, "OK");
  // still UNKNOWN when the gap is BEFORE the exit
  const g = [...bars(flat(7000, 3)), ...bars([[6950, 6951, 6940, 6945]], T0 + 5 * 3600)];
  assert.equal(buildWhatIfRecord({ trade: journalTrade(), bars: g, ownerZones: [] }).variants.SIZE300_ONLY.status, "UNKNOWN");
});

test("fix 2: contracts never mix; the entry contract is used; roll while open -> UNAVAILABLE_CONTRACT_ROLL", () => {
  const z6 = bars([[7000, 7001, 6999, 7000], [7000, 7001, 6999, 7000], [7000, 7101, 6999, 7100], [7100, 7151, 7099, 7150]]).map((x) => ({ ...x, contract: "ESZ6" }));
  // the next contract trades ~60 pts higher at the same minutes; its low would hit the ESZ6 stop if mixed
  const h7 = bars([[7060, 7061, 6950, 7060], [7060, 7061, 7059, 7060], [7060, 7061, 7059, 7060], [7060, 7061, 7059, 7060]]).map((x) => ({ ...x, contract: "ESH7" }));
  const merged = mergeBars([z6, h7], T0 + 3600);
  assert.equal(merged.length, 8, "both contracts kept at the same minutes");
  const pick = contractBars(merged, { entrySec: T0 + 30, entryPrice: 7000 });
  assert.equal(pick.contract, "ESZ6");
  assert.ok(pick.bars.every((x) => x.contract === "ESZ6"));
  const r = buildWhatIfRecord({ trade: journalTrade(), bars: merged, ownerZones: [] });
  assert.equal(r.bars.contract, "ESZ6");
  assert.equal(r.variants.SIZE300_ONLY.status, "CLOSED");
  assert.equal(r.variants.SIZE300_ONLY.contracts[0].reason, "TARGET_P1");
  // ESZ6 stops printing while the trade is open, ESH7 keeps going > 15 min
  const z6b = bars(flat(7000, 3)).map((x) => ({ ...x, contract: "ESZ6" }));
  const h7b = bars(flat(7060, 40)).map((x) => ({ ...x, contract: "ESH7" }));
  const rr = buildWhatIfRecord({ trade: journalTrade(), bars: mergeBars([z6b, h7b], T0 + 7200), ownerZones: [] });
  assert.equal(rr.variants.SIZE300_ONLY.status, "UNAVAILABLE_CONTRACT_ROLL");
  assert.equal(rr.final, false);
  // mergeBars keeps the contract tag; a later untagged bar keeps the earlier tag
  const m = mergeBars([[{ time: T0, open: 1, high: 1, low: 1, close: 1, contract: "ESZ6" }], [{ time: T0, open: 2, high: 2, low: 2, close: 2 }]], T0 + 600);
  assert.deepEqual(m.map((x) => [x.contract, x.open]), [["ESZ6", 2]]);
});

test("fix 3: variants still open are left out of net $ and win rate and reported apart", () => {
  const rec = (id, v) => ({ status: "OK", tradeId: id, live: { status: "CLOSED", dollars: 100 }, variants: { ZW15_STOP: v } });
  const s = summarize([rec("a", { status: "CLOSED", dollars: 300, startContracts: 3 }), rec("b", { status: "OPEN", dollars: -900, startContracts: 3 })]);
  assert.equal(s.ZW15_STOP.taken, 1);
  assert.equal(s.ZW15_STOP.netDollars, 300);
  assert.equal(s.ZW15_STOP.winRatePct, 100);
  assert.equal(s.ZW15_STOP.largestLoss, 0);
  assert.deepEqual([s.ZW15_STOP.open.count, s.ZW15_STOP.open.markDollarsAtLastClose], [1, -900]);
});

test("fix 4: bar cache: full read only when empty or gapped (max once per 30 min), else only the newest bars", async () => {
  const now = (T0 + 3600) * 1000;
  const urls = [];
  const live = bars(flat(7000, 50), T0); // T0 .. T0+49m
  const getJson = async (url) => {
    urls.push(url);
    if (url.includes("fastSignalProbe=1")) return { resolvedSymbol: "ESZ6", bars: live.slice(-10) };
    if (url.includes("symbol=ES&")) return { resolvedSymbol: "ESZ6", bars: live };
    if (url.includes("symbol=ESZ6")) return { resolvedSymbol: "ESZ6", bars: live };
    throw new Error("unexpected " + url);
  };
  const cache = emptyBarCache();
  let r = await refreshBarCache({ cache, getJson, base: "http://x", nowMs: now });
  assert.deepEqual(r.reads, ["probe", "full"]);
  assert.equal(cachedBars(cache).length, 50);
  assert.ok(cachedBars(cache).every((b) => b.contract === "ESZ6"));
  r = await refreshBarCache({ cache, getJson, base: "http://x", nowMs: now + 300000 });
  assert.deepEqual(r.reads, ["probe"], "contiguous cache: probe only");
  // a gap the probe cannot bridge, but a full read happened < 30 min ago -> wait
  cache.contracts.ESZ6 = cache.contracts.ESZ6.slice(0, 20);
  r = await refreshBarCache({ cache, getJson, base: "http://x", nowMs: now + 600000 });
  assert.deepEqual(r.reads, ["probe"]);
  r = await refreshBarCache({ cache, getJson, base: "http://x", nowMs: now + 31 * 60000 });
  assert.deepEqual(r.reads, ["probe", "full"]);
  // an old contract still needed (open trade before the roll) is read by name, at most every 15 min
  const getJson2 = async (url) => {
    urls.push(url);
    if (url.includes("fastSignalProbe=1")) return { resolvedSymbol: "ESH7", bars: [] };
    if (url.includes("symbol=ESZ6")) return { resolvedSymbol: "ESZ6", bars: live };
    return { resolvedSymbol: "ESH7", bars: [] };
  };
  r = await refreshBarCache({ cache, getJson: getJson2, base: "http://x", nowMs: now + 50 * 60000, extraContracts: ["ESZ6"] });
  assert.ok(r.reads.includes("contract:ESZ6"));
  r = await refreshBarCache({ cache, getJson: getJson2, base: "http://x", nowMs: now + 55 * 60000, extraContracts: ["ESZ6"] });
  assert.ok(!r.reads.includes("contract:ESZ6"));
  assert.ok(urls.every((u) => u.startsWith("http://x/api/v1/futures/ohlc?")));
  // pruning
  const c2 = emptyBarCache();
  addBars(c2, "ESZ6", live, { nowSec: T0 + 3600, keepFromSec: T0 + 40 * 60 });
  assert.equal(c2.contracts.ESZ6.length, 10);
});

// ---------------- BUFFER_HALFSTOP (owner Dec 8 2026 17:18 AZ; #697 definition) ----------------
import { bufferHalfStop, bufferEntryLocation } from "../logic/engine28WhatIf/whatIfCore.js";

test("BUFFER_HALFSTOP: its own name (not EDGE20_HALFSTOP), shadow only, fixed 3 MES", () => {
  const v = V("BUFFER_HALFSTOP");
  assert.ok(v && v.id !== "EDGE20_HALFSTOP");
  assert.equal(contractsFor(v, 75), 3);
  assert.ok(V("EDGE20_HALFSTOP"), "EDGE20_HALFSTOP is kept as it was");
  assert.equal(VARIANTS.filter((x) => x.id === "BUFFER_HALFSTOP").length, 1);
});

test("BUFFER_HALFSTOP: only approach-buffer entries (outside the zone, approach side, within 15% of the width, min 2 pts)", () => {
  const zone = { lo: 7000, hi: 7050, mid: 7025 }; // buffer 7.5 pts (15%, owner Dec 10; was 10 at 20%)
  assert.deepEqual([bufferEntryLocation({ direction: "LONG", entryPrice: 7055, zone }).where, bufferEntryLocation({ direction: "LONG", entryPrice: 7055, zone }).buffer], ["BUFFER", 7.5]);
  assert.equal(bufferEntryLocation({ direction: "LONG", entryPrice: 7057.5, zone }).where, "BUFFER", "edge of the buffer counts");
  assert.equal(bufferEntryLocation({ direction: "LONG", entryPrice: 7057.75, zone }).where, "OUTSIDE");
  assert.equal(bufferEntryLocation({ direction: "LONG", entryPrice: 7050, zone }).where, "INSIDE", "on the line = inside the drawn zone");
  assert.equal(bufferEntryLocation({ direction: "LONG", entryPrice: 6995, zone }).where, "OUTSIDE", "far side is never the buffer");
  assert.equal(bufferEntryLocation({ direction: "SHORT", entryPrice: 6993, zone }).where, "BUFFER");
  assert.equal(bufferEntryLocation({ direction: "SHORT", entryPrice: 7055, zone }).where, "OUTSIDE");
  assert.equal(bufferEntryLocation({ direction: "LONG", entryPrice: 7011.5, zone: { lo: 7000, hi: 7010, mid: 7005 } }).where, "BUFFER", "thin zone: 2-pt minimum");
});

test("BUFFER_HALFSTOP: LONG stop halfway between the zone bottom and the midline, SHORT mirror; other entries keep the live stop", () => {
  const zone = { lo: 7000, hi: 7050, mid: 7025 };
  assert.deepEqual(bufferHalfStop({ direction: "LONG", entryPrice: 7055, liveStop: 6982, zone }), { stop: 7012.5, rule: "BUFFER_ENTRY_HALF_STOP", where: "BUFFER" });
  assert.deepEqual(bufferHalfStop({ direction: "SHORT", entryPrice: 6995, liveStop: 7068, zone }), { stop: 7037.5, rule: "BUFFER_ENTRY_HALF_STOP", where: "BUFFER" });
  assert.equal(bufferHalfStop({ direction: "LONG", entryPrice: 7055, liveStop: 6982, zone: { lo: 7000, hi: 7051, mid: 7025.5 } }).stop, 7012.75, "rounded outward to the tick");
  // Inside the zone (even near the edge, where EDGE20_HALFSTOP would apply): live stop.
  assert.deepEqual(bufferHalfStop({ direction: "LONG", entryPrice: 7045, liveStop: 6982, zone }), { stop: 6982, rule: "LIVE_STOP", where: "INSIDE" });
  assert.equal(edge20Stop({ direction: "LONG", entryPrice: 7045, liveStop: 6982, zone }).rule, "EDGE_ENTRY_HALF_STOP", "the two variants differ here");
  assert.equal(bufferHalfStop({ direction: "LONG", entryPrice: 7070, liveStop: 6982, zone }).rule, "LIVE_STOP", "beyond the buffer");
});

test("BUFFER_HALFSTOP record + totals: buffer entry simulated with the half stop; inside entry equals LIVE stop; buffer entries counted", () => {
  const owner = parseNegZones("| NEG 6960.00-7000.00\n| NEG 7130.00-7170.00"); // buffer 6 pts (15%); midline 6980
  const live = liveZoneStop("LONG", { lo: 6960 });
  const plan = { officialStopPrice: live, threeBlockManagement: { blocks: [{ targetPrice: 7100 }, { targetPrice: 7150 }, { targetPrice: 7150 }] } };
  const buf = journalTrade({ tradeId: "BUF-1", entry: { time: new Date(T0 * 1000 + 30000).toISOString(), price: 7005, qty: 3 }, openingPlan: plan });
  // Dips to 6969 (below the half stop 6970, above the live stop) then runs to the targets.
  const b = bars([[7005, 7006, 6969, 6975], [6975, 7101, 6974, 7100], [7100, 7151, 7095, 7150]]);
  const r = buildWhatIfRecord({ trade: buf, bars: b, ownerZones: owner });
  const x = r.variants.BUFFER_HALFSTOP;
  assert.deepEqual([x.stopRule, x.entryWhere, x.stopPrice, x.status], ["BUFFER_ENTRY_HALF_STOP", "BUFFER", 6970, "CLOSED"]);
  assert.ok(x.contracts.every((c) => c.reason === "PROTECTIVE_STOP"), "the half stop is hit on the dip");
  assert.equal(x.shadow, WHAT_IF_LABEL);
  const ins = buildWhatIfRecord({ trade: journalTrade({ tradeId: "IN-1", entry: { time: new Date(T0 * 1000 + 30000).toISOString(), price: 6990, qty: 3 }, openingPlan: plan }), bars: b, ownerZones: owner });
  assert.deepEqual([ins.variants.BUFFER_HALFSTOP.stopRule, ins.variants.BUFFER_HALFSTOP.stopPrice], ["LIVE_STOP", live]);
  // An entry 6 pts above the top (the full 15% buffer) still finds its zone. With the shared buffer back at 15%
  // (owner Dec 10) BUFFER_HALFSTOP and EDGE20 / ZW15 match zones the same way, so all three find it.
  const edge = buildWhatIfRecord({ trade: journalTrade({ tradeId: "BUF-2", entry: { time: new Date(T0 * 1000 + 30000).toISOString(), price: 7006, qty: 3 }, openingPlan: plan }), bars: b, ownerZones: owner });
  // The shared match finds the zone, so no separate wider BUFFER_HALFSTOP match is needed (zonesBufferHalfstop absent).
  assert.equal(edge.zones.entryZone?.lo, 6960);
  assert.equal(edge.zonesBufferHalfstop, undefined);
  assert.deepEqual([edge.variants.BUFFER_HALFSTOP.stopRule, edge.variants.BUFFER_HALFSTOP.entryWhere], ["BUFFER_ENTRY_HALF_STOP", "BUFFER"]);
  // Past the 15% buffer + the matcher's 1-pt slack (7,007): no zone for BUFFER_HALFSTOP either.
  const out = buildWhatIfRecord({ trade: journalTrade({ tradeId: "BUF-3", entry: { time: new Date(T0 * 1000 + 30000).toISOString(), price: 7007.25, qty: 3 }, openingPlan: plan }), bars: b, ownerZones: owner });
  assert.equal(out.zones.entryZone, null);
  assert.equal(out.zonesBufferHalfstop, undefined);
  assert.equal(out.variants.BUFFER_HALFSTOP.status, "UNAVAILABLE");
  const s = summarize([r, ins]);
  assert.equal(s.BUFFER_HALFSTOP.bufferEntries, 1);
  assert.equal(s.BUFFER_HALFSTOP.taken, 2);
  assert.equal(s.EDGE20_HALFSTOP.bufferEntries, undefined, "other variants' totals keep their shape");
});

test("BUFFER_HALFSTOP on records that were already final: only the missing variant is added; recorded variants never rewritten", () => {
  const b = bars([...flat(7010, 3), [7010, 7101, 7005, 7100], [7100, 7151, 7095, 7150]]);
  const owner = "| NEG 6980.00-7020.00\n| NEG 7130.00-7170.00";
  const t = journalTrade({ openingPlan: { officialStopPrice: liveZoneStop("LONG", { lo: 6980 }), threeBlockManagement: { blocks: [{ targetPrice: 7100 }, { targetPrice: 7150 }, { targetPrice: 7150 }] } } });
  const log = runWhatIf({ trades: [t], bars: b, ownerZonesText: owner, nowMs: (T0 + 3600) * 1000 });
  const old = JSON.parse(JSON.stringify(log.trades["TRD-SYN-1"]));
  assert.equal(old.final, true);
  delete old.variants.BUFFER_HALFSTOP; // a record written before Dec 8
  old.variants.ZW15_STOP.dollars = 12345; // marker: must survive
  const next = runWhatIf({ trades: [t], bars: b, ownerZonesText: owner, prevLog: { trades: { "TRD-SYN-1": old } }, nowMs: (T0 + 7200) * 1000 });
  const rec = next.trades["TRD-SYN-1"];
  assert.equal(rec.variants.ZW15_STOP.dollars, 12345);
  assert.equal(rec.variants.BUFFER_HALFSTOP.status, "CLOSED");
  assert.ok(rec.variantsAddedAt.BUFFER_HALFSTOP);
  assert.equal(next.counts.variantsAdded, 1);
  // No bars any more: kept exactly as it was.
  const gone = runWhatIf({ trades: [t], bars: [], ownerZonesText: owner, prevLog: { trades: { "TRD-SYN-1": old } }, nowMs: (T0 + 7200) * 1000 });
  assert.deepEqual(gone.trades["TRD-SYN-1"], old);
  // Final again on the following run: nothing recomputed.
  const third = runWhatIf({ trades: [t], bars: [], ownerZonesText: owner, prevLog: next, nowMs: (T0 + 9000) * 1000 });
  assert.equal(third.counts.keptFinal, 1);
});

test("BUFFER_HALFSTOP on a final record: only the new variant updates until it settles; earlier variants stay frozen", () => {
  const owner = "| NEG 6960.00-7000.00\n| NEG 7130.00-7170.00";
  const plan = { officialStopPrice: liveZoneStop("LONG", { lo: 6960 }), threeBlockManagement: { blocks: [{ targetPrice: 7100 }, { targetPrice: 7150 }, { targetPrice: 7150 }] } };
  const t = journalTrade({ tradeId: "BUF-P", entry: { time: new Date(T0 * 1000 + 30000).toISOString(), price: 7005, qty: 3 }, openingPlan: plan });
  const all = bars([[7005, 7006, 6972, 6990], ...flat(6990, 2), [6990, 7101, 6985, 7100], [7100, 7151, 7095, 7150]]);
  const first = runWhatIf({ trades: [t], bars: all, ownerZonesText: owner, nowMs: (T0 + 3600) * 1000 });
  const old = JSON.parse(JSON.stringify(first.trades["BUF-P"]));
  assert.equal(old.final, true);
  delete old.variants.BUFFER_HALFSTOP;
  old.variants.ZW15_STOP.dollars = 4242; // marker: must never change
  // Bars so far leave the half stop (6970) open: added as pending.
  const r1 = runWhatIf({ trades: [t], bars: all.slice(0, 3), ownerZonesText: owner, prevLog: { trades: { "BUF-P": old } }, nowMs: (T0 + 3700) * 1000 });
  const a = r1.trades["BUF-P"];
  assert.deepEqual([a.variants.BUFFER_HALFSTOP.status, a.pendingVariants, a.final, a.variants.ZW15_STOP.dollars], ["OPEN", ["BUFFER_HALFSTOP"], true, 4242]);
  // Later bars: only BUFFER_HALFSTOP updates; it settles and leaves pending.
  const r2 = runWhatIf({ trades: [t], bars: all, ownerZonesText: owner, prevLog: r1, nowMs: (T0 + 3800) * 1000 });
  const b = r2.trades["BUF-P"];
  assert.deepEqual([b.variants.BUFFER_HALFSTOP.status, b.pendingVariants, b.variants.ZW15_STOP.dollars], ["CLOSED", undefined, 4242]);
  assert.deepEqual(b.variants.EDGE20_HALFSTOP, old.variants.EDGE20_HALFSTOP);
  const r3 = runWhatIf({ trades: [t], bars: [], ownerZonesText: owner, prevLog: r2, nowMs: (T0 + 3900) * 1000 });
  assert.equal(r3.counts.keptFinal, 1);
});

