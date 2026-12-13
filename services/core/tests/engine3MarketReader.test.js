// Engine 3 Market Reader (owner Dec 11 2026): cockpit numbers -> one plain JSON read; shadow, never trades. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { marketFacts, engineFacts, changesSince, factLines } from "../logic/engine3/marketReader/inputs.js";
import { checkMarketRead, buildUserText } from "../logic/engine3/marketReader/prompt.js";
import { makeMarketReader, marketReaderEnabled } from "../routes/engine3MarketReader.js";

const NOW = Date.parse("2026-12-11T17:50:00Z");
const E25 = {
  ok: true, generatedAtUtc: "2026-12-11T17:45:00Z", headline: { score: 40, label: "RISK_OFF" },
  participationArtifact: { participation: { stockVolume: { intraday: { advancingVolume: 850, decliningVolume: 150, coveragePct: 88.3 } },
    distributionPressure: { rawPressure: 81.79, score: 18.21, pressureLabel: "HIGH", integratedState: "HOLDING", tactical1h: { advancingBreadthPct: 79.66, advancingVolumeSharePct: 84.98 } }, breadth: { inputs: { intraday: { totalNetHighsLows: -937 } } } } },
  narratorEvidence: { participation: { evidence: [{ label: "advancingCount", value: 408 }, { label: "decliningCount", value: 1402 }] },
    sectors: { evidence: [{ label: "oneHourStrongSectors", value: ["a", "b", "c"] }, { label: "oneHourWeakSectors", value: ["d"] }], oneHourState: "1H_SECTOR_BREADTH_EXPANDING", fourHourState: "4H_SECTOR_BREADTH_WEAK" } },
  zoneClassification: { inputs: { sector1hNh: 780, sector1hNl: 420, sector1hWeakSectors: 1, sector4hRiskOnPct: 50 } },
  marketInternals: { alignment: { oneHour: "BROADER_PARTICIPATION_DIVERGENCE", fourHour: "MIXED" } },
};
const METER = { master: { score: 48.9, state: "bear" }, lights: { "10m": { ok: true, score: 62, state: "neutral" }, "1h": { ok: true, score: 55.1, state: "neutral" }, "1d": { ok: true, score: 30.91, state: "bear" } } };
const HOURLY = { updated_at_utc: "2026-12-11T17:40:00Z", metrics: { breadth_1h_pct: 80, trend_strength_1h_pct: 80.97, momentum_1h_pct: 79.66, squeeze_1h_pct: 6.13 }, hourly: { sectorDirection1h: { risingPct: 72.73 }, riskOn1h: { riskOnPct: 66.67 } } };
const NODE = { confluence: { context: {
  reaction: { engine3Next: { price: 7102.5, zone: { low: 7082, high: 7130, midline: 7106 }, priceInZoneOrBand: true, state: "WAIT", winning: "NEUTRAL", go: null,
    alerts: { negotiation: { active: false } }, health: { ok: true }, engine22Card: { text: "Submicro C DOWN developing" } } },
  volume: { engine4V8: { side: null, state: "WATCHING" } } } }, permission: { paper: { allowed: false, engine3Source: "next" } } };

test("facts: the cockpit numbers come through exactly (health, breadth, volume, distribution, sectors, highs/lows, meter, 1h feed)", () => {
  const m = marketFacts({ e25: E25, meter: METER, hourly: HOURLY, nowMs: NOW });
  assert.equal(m.esMaster, 48.9);
  assert.deepEqual([m.marketHealth.score, m.breadthToday.upPct, m.stockVolumeToday.buyPct, m.distribution.pressurePct], [40, 23, 85, 81.8]);
  assert.deepEqual([m.cockpit1h.breadthAdvPct, m.cockpit1h.volumeBuyPct], [79.7, 85], "the cockpit's 1h BREADTH 80% / STOCK VOLUME 85%");
  assert.deepEqual([m.newHighs1h, m.newLows1h, m.netHighsLowsToday, m.hour.breadthPct], [780, 420, -937, 80]);
  assert.deepEqual(m.meterLights.map((l) => l.name), ["10m", "1h", "1d"]);
  const text = factLines(m, engineFacts(NODE)).join("\n");
  for (const s of ["48.9", "40 (risk off)", "23% of stocks up", "81.8% (high, holding)", "79.7% of stocks advancing", "780 / 420", "-937", "7082–7130, midline 7106", "Submicro C DOWN developing"]) assert.ok(text.includes(s), s);
});

test("facts: missing sources say nothing (no invented numbers); changes list only what moved", () => {
  const m = marketFacts({ nowMs: NOW });
  assert.equal(m.esMaster, null);
  assert.ok(!factLines(m, engineFacts(null)).join("\n").includes("undefined"));
  const a = marketFacts({ e25: E25, meter: METER, hourly: HOURLY, nowMs: NOW });
  const b = marketFacts({ e25: { ...E25, headline: { score: 36, label: "RISK_OFF" } }, meter: { ...METER, master: { score: 46.2 } }, hourly: HOURLY, nowMs: NOW + 600000 });
  assert.deepEqual(changesSince(a, b), ["ES master 48.9 → 46.2 (-2.7)", "market health 40 → 36 (-4)"]);
});

const GOOD = JSON.stringify({ marketMood: "RISK_OFF", confirmsEs: "DIVERGES", why: "ES is at 7102.5 but market health is 40 and distribution is 81.8.", whatChanged: "first read",
  waveView: "supports a C top", forEngine3: "against buyers", forEngine4: "broad selling pressure", changeMyMind: "health above 60", watchNext: "new lows 420", numbersUsed: [7102.5, 40, 81.8, 420] });

test("check: good read OK; numbers outside the facts flagged; trade wording / bad enums rejected", () => {
  const facts = buildUserText({ lines: factLines(marketFacts({ e25: E25, meter: METER, hourly: HOURLY, nowMs: NOW }), engineFacts(NODE)) });
  const ok = checkMarketRead(GOOD.replace("health above 60", "health above 40"), { factsText: facts });
  assert.equal(ok.status, "OK");
  const flagged = checkMarketRead(GOOD, { factsText: facts });
  assert.deepEqual([flagged.ok, flagged.status, flagged.unsupportedNumbers], [true, "OK_WITH_FLAGS", [60]]);
  assert.equal(checkMarketRead(GOOD.replace("first read", "you should sell now"), { factsText: facts }).status, "REJECTED");
  assert.equal(checkMarketRead(GOOD.replace("RISK_OFF", "BEARISH"), { factsText: facts }).status, "REJECTED");
  assert.equal(checkMarketRead("not json", { factsText: facts }).status, "REJECTED");
});

function reader({ env = {}, reply = GOOD, dir } = {}) {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({ content: [{ type: "text", text: reply }], usage: { input_tokens: 3000, output_tokens: 600 }, model: "claude-sonnet-5-5" }) }; };
  const deps = { fetchJson: async (p) => (p.includes("engine25") ? E25 : p.includes("market-meter") ? METER : HOURLY), readNode: async () => NODE };
  const r = makeMarketReader({ env: { ENGINE3_MARKET_READER_ENABLED: "yes", ANTHROPIC_API_KEY: "test", ENGINE3_PICTURE_DIR: dir, ...env }, deps, fetchImpl, now: () => NOW, log: () => {}, readDocs: () => ({ examples: "", lessons: "" }) });
  return { r, calls };
}

test("reader: off by default; reads text only (no pictures) at a 10m moment, skips alert wake-ups, saves the read", async () => {
  assert.equal(marketReaderEnabled({}), false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mr-"));
  const { r, calls } = reader({ dir });
  assert.equal(await r.onPicture({ pics: { asOfMs: NOW, price: 7102.5, context: { story: ["price up 55 in the last hour"] } }, wake: "ENGINE22_ALERT" }), null, "alert moments skipped");
  const rec = await r.onPicture({ pics: { asOfMs: NOW, price: 7102.5, context: { story: ["price up 55 in the last hour"] } } });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].messages[0].content.every((c) => c.type === "text"), "no images");
  assert.match(calls[0].messages[0].content[0].text, /price up 55 in the last hour/);
  assert.deepEqual([rec.shadow, rec.changesTrading, rec.read.confirmsEs], [true, false, "DIVERGES"]);
  assert.equal(r.status().readsToday, 1);
});

test("reader: daily caps stop it; a rejected reply is kept raw, never shown as a read", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mr-"));
  const { r } = reader({ dir, env: { ENGINE3_MARKET_READER_MAX_PER_DAY: "1" } });
  await r.onPicture({ pics: { asOfMs: NOW } });
  assert.equal(await r.onPicture({ pics: { asOfMs: NOW + 600000 } }), null);
  assert.equal(r.status().skippedBudget, 1);
  const bad = reader({ dir, reply: "GO LONG now" }).r;
  const rec = await bad.onPicture({ pics: { asOfMs: NOW } });
  assert.deepEqual([rec.status, rec.read], ["REJECTED", null]);
});
