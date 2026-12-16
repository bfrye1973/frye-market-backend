// Engine 29 v2 — 1H Bigger Picture card (issue #845), synthetic fixtures only.
import assert from "node:assert/strict";
import test from "node:test";

import {
  resolveEngine29OneHour, oneHourSwings, oneHourStructure, hourFlow, oneHourAgreement,
  ENGINE29_V2_ONE_HOUR_SCHEMA, SWING_DEFINITION, HOURS_SHOWN, MIN_FLOW_MINUTES_FOR_CONTROL,
} from "../logic/engine29/v2/buildOneHour.js";
import { NOT_AVAILABLE } from "../logic/engine29/v2/readEngine18LevelRecord.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";

const MIN = 60 * 1000;
const H = 60 * MIN;
const T0 = Date.parse("2026-12-10T00:00:00Z");

// Synthetic zigzag: swing highs 14 / 16 / 18 at bars 2 / 6 / 10, swing lows 7 / 9 at bars 4 / 8.
const HI = [10, 11, 14, 12, 11, 13, 16, 14, 13, 15, 18, 16, 15];
const LO = [6, 5, 8, 9, 7, 9, 12, 10, 9, 11, 14, 12, 11];
const mk = (hi, lo, base = 7000) => hi.map((h, i) => ({
  time: T0 + i * H, open: base + (lo[i] + h) / 2 - 0.5, high: base + h, low: base + lo[i], close: base + (lo[i] + h) / 2 + 0.5,
}));
const BUYERS_BARS = mk(HI, LO);
// Mirror image: lower highs + lower lows.
const SELLERS_BARS = mk(LO.map((l) => 30 - l), HI.map((h) => 30 - h));
// #887: a zigzag big enough for big swings (2.0 x typical range), same time grid -> big-swing BUYERS.
const BIG_C = [0, 10, 30, 15, 5, 25, 45, 30, 20, 40, 60, 50, 56];
const BIG_BUYERS_BARS = BIG_C.map((c, i) => ({ time: T0 + i * H, open: 7000 + c - 0.5, high: 7000 + c + 2, low: 7000 + c - 2, close: 7000 + c + 0.5 }));
const afterAll = (bars) => bars.at(-1).time + H; // the last bar has just finished
// one minute after the last close, so the last Engine 18 minute (recorded ~12 s late) is in
const card = (bars, extra = {}) => resolveEngine29OneHour({ bars1h: { bars, contract: "ESZ6" }, now: afterAll(bars) + MIN, ...extra });

test("swing definition is the v2 FRACTAL_2 rule (strength 2, finished bars)", () => {
  assert.equal(SWING_DEFINITION.name, "FRACTAL_2");
  assert.equal(SWING_DEFINITION.strength, 2);
  const s = oneHourSwings(BUYERS_BARS);
  assert.deepEqual(s.highs.map((x) => x.price), [7014, 7016, 7018]);
  assert.deepEqual(s.lows.map((x) => x.price), [7007, 7009]);
  // confirmed when the 2 bars after it have finished
  assert.equal(s.highs.at(-1).confirmedAt, new Date(T0 + 13 * H).toISOString());
});

// #887: these small FRACTAL_2 swings are shown on the card (`smallSwings`)
// but no longer decide structure (big swings do: engine29OneHourBigSwings).
test("rule (b) small swings: higher high + higher low = BUYERS, last two swings shown", () => {
  const c = card(BUYERS_BARS);
  assert.equal(c.schema, ENGINE29_V2_ONE_HOUR_SCHEMA);
  assert.equal(c.available, true);
  const sm = c.smallSwings;
  // #931: on the card, swings 2 pts apart are EQUAL (equal-swing tolerance 2.0);
  // without the tolerance the same swings are higher highs + higher lows.
  assert.equal(sm.structure, "MIXED");
  assert.deepEqual([sm.highs, sm.lows], ["EQUAL_HIGH", "EQUAL_LOW"]);
  const raw = oneHourStructure(BUYERS_BARS);
  assert.equal(raw.structure, "BUYERS");
  assert.deepEqual([raw.highs, raw.lows], ["HIGHER_HIGH", "HIGHER_LOW"]);
  assert.deepEqual([sm.priorSwingHigh.price, sm.lastSwingHigh.price], [7016, 7018]);
  assert.deepEqual([sm.priorSwingLow.price, sm.lastSwingLow.price], [7007, 7009]);
  assert.equal(sm.decidesStructure, false);
  assert.equal(c.shadowOnly, true);
  assert.equal(c.evidenceOnly, true);
});

test("rule (b) small swings: lower high + lower low = SELLERS", () => {
  const c = card(SELLERS_BARS);
  // #931: 2 pts apart = EQUAL on the card; plain compare = lower highs + lower lows.
  assert.deepEqual([c.smallSwings.highs, c.smallSwings.lows], ["EQUAL_HIGH", "EQUAL_LOW"]);
  const raw = oneHourStructure(SELLERS_BARS);
  assert.equal(raw.structure, "SELLERS");
  assert.deepEqual([raw.highs, raw.lows], ["LOWER_HIGH", "LOWER_LOW"]);
});

test("rule (b): higher high + lower low = MIXED; equal highs = MIXED; too few swings = NOT_ENOUGH_SWINGS", () => {
  const lo = [...LO]; lo[8] = 6; // second swing low below the first
  assert.equal(oneHourStructure(mk(HI, lo)).structure, "MIXED");
  const hi = [...HI]; hi[10] = 16; hi[11] = 15; hi[12] = 14; // swing high equal to the prior one
  const eq = oneHourStructure(mk(hi, LO));
  assert.equal(eq.highs, "EQUAL_HIGH");
  assert.equal(eq.structure, "MIXED");
  assert.equal(card(BUYERS_BARS.slice(0, 7)).structure, "NOT_ENOUGH_SWINGS");
});

test("finished candles only: the forming bar is never read and a swing waits for its 2 bars", () => {
  // bar 12 still forming -> the 7018 swing high is not confirmed yet
  const now = T0 + 12 * H + 30 * MIN;
  const c = resolveEngine29OneHour({ bars1h: { bars: BUYERS_BARS, contract: "ESZ6" }, now });
  assert.equal(c.smallSwings.lastSwingHigh.price, 7016);
  assert.equal(c.hours.at(-1).time, new Date(T0 + 11 * H).toISOString());
  assert.equal(c.barCount, 12);
  // a future bar (replay) and a duplicate row are ignored
  const withFuture = [...BUYERS_BARS, { ...BUYERS_BARS[0], time: T0 + 20 * H }, { ...BUYERS_BARS[3], high: 9999 }];
  assert.deepEqual(card(BUYERS_BARS).smallSwings.lastSwingHigh, resolveEngine29OneHour({ bars1h: { bars: withFuture, contract: "ESZ6" }, now: afterAll(BUYERS_BARS) }).smallSwings.lastSwingHigh);
});

test("unavailable inputs give a labelled card, never a throw", () => {
  assert.equal(resolveEngine29OneHour({}).reason, "H1_BARS_NOT_LOADED");
  assert.equal(resolveEngine29OneHour({ bars1h: { bars: BUYERS_BARS, contract: null }, now: afterAll(BUYERS_BARS) }).reason, "H1_CONTRACT_UNKNOWN");
  assert.equal(resolveEngine29OneHour({ bars1h: { bars: BUYERS_BARS, contract: "ESZ6" }, now: T0 }).reason, "H1_NO_FINISHED_BARS");
  const c = resolveEngine29OneHour({});
  assert.equal(c.flow, NOT_AVAILABLE);
  assert.equal(c.agreement, "NO_FLOW");
});

test("stale source is labelled, with the last finished bar time", () => {
  const c = resolveEngine29OneHour({ bars1h: { bars: BUYERS_BARS, contract: "ESZ6", freshness: { status: "STALE" } }, now: afterAll(BUYERS_BARS) + 3 * H });
  assert.equal(c.freshness.stale, true);
  assert.equal(c.freshness.ageMinutes, 180);
  assert.equal(c.freshness.lastFinishedBarClose, new Date(afterAll(BUYERS_BARS)).toISOString());
});

// ---------- rule (d): Engine 18 flow ----------

const lastOpen = BUYERS_BARS.at(-1).time;
// One Engine 18 record per minute of the last hour (t = minute close, unix s).
const minutes = (deltaFor, { contract = "ESZ6", count = 60, lag = 12 } = {}) => Array.from({ length: count }, (_, i) => {
  const t = lastOpen / 1000 + (i + 1) * 60;
  const d = deltaFor(i);
  return { t, recordedAt: t + lag, contract, bar: d === undefined ? null : { delta: d } };
});

test("rule (d): today Engine 18 has no `bar` -> flow NOT_AVAILABLE, agreement NO_FLOW", () => {
  const noBar = { records: [{ t: lastOpen / 1000 + 60, recordedAt: lastOpen / 1000 + 72, contract: "ESZ6", lines: [] }] };
  const c = card(BUYERS_BARS, { engine18: noBar });
  assert.equal(c.flow, NOT_AVAILABLE);
  assert.equal(c.flowReason, "ENGINE18_BAR_NOT_LIVE");
  assert.equal(c.agreement, "NO_FLOW");
  assert.equal(c.hours.length, HOURS_SHOWN);
  assert.ok(c.hours.every((h) => h.flow.status === NOT_AVAILABLE && h.flow.delta === null));
});

test("rule (d): delta summed over the hour; buyers' delta under a BUYERS structure = AGREE", () => {
  const c = card(BIG_BUYERS_BARS, { engine18: { records: minutes(() => 10) } });
  assert.deepEqual(c.flow, { hour: new Date(lastOpen).toISOString(), delta: 600, minutesWithData: 60, coverage: 1, control: "BUYERS" });
  assert.equal(c.agreement, "AGREE");
  assert.equal(c.hours.at(-1).flow.status, "COMPLETE");
  assert.equal(c.hours.at(-2).flow.status, NOT_AVAILABLE, "an hour with no Engine 18 minutes is no data");
});

test("rule (d): price says BUYERS but sellers' delta controlled the hour = DISAGREE (early warning)", () => {
  const c = card(BIG_BUYERS_BARS, { engine18: { records: minutes((i) => (i < 20 ? 5 : -8)) } });
  assert.equal(c.flow.control, "SELLERS");
  assert.equal(c.agreement, "DISAGREE");
});

test("rule (d): a null bar is no data, never zero; control from 54 of 60 minutes", () => {
  assert.equal(MIN_FLOW_MINUTES_FOR_CONTROL, 54);
  // 54 minutes with data (6 null) -> control read, coverage shown
  const ok = card(BIG_BUYERS_BARS, { engine18: { records: minutes((i) => (i < 6 ? undefined : 2)) } });
  assert.deepEqual([ok.flow.minutesWithData, ok.flow.coverage, ok.flow.delta, ok.flow.control], [54, 0.9, 108, "BUYERS"]);
  assert.equal(ok.agreement, "AGREE");
  // 53 minutes -> PARTIAL: delta shown, no control, NO_FLOW
  const c = card(BIG_BUYERS_BARS, { engine18: { records: minutes((i) => (i < 7 ? undefined : 2)) } });
  const f = c.hours.at(-1).flow;
  assert.deepEqual([f.status, f.minutesWithData, f.coverage, f.delta, f.control], ["PARTIAL", 53, 0.88, 106, null]);
  assert.equal(c.flow, NOT_AVAILABLE);
  assert.equal(c.flowReason, "MINUTES_WITHOUT_DATA");
  assert.equal(c.agreement, "NO_FLOW");
});

test("rule (d): no lookahead and same contract only", () => {
  // the last minute was recorded after `now` -> not used -> PARTIAL
  const late = minutes(() => 1, { lag: 12 });
  late.at(-1).recordedAt = afterAll(BUYERS_BARS) / 1000 + 90;
  assert.equal(card(BUYERS_BARS, { engine18: { records: late } }).hours.at(-1).flow.minutesWithData, 59);
  const other = card(BUYERS_BARS, { engine18: { records: minutes(() => 1, { contract: "ESH7" }) } });
  assert.equal(other.hours.at(-1).flow.reason, "ENGINE18_CONTRACT_DIFFERS");
  // each minute counted once
  const dup = minutes(() => 1);
  assert.equal(hourFlow({ records: [...dup, ...dup] }, lastOpen, "ESZ6").delta, 60);
});

test("agreement: MIXED price or even flow is NOT_COMPARED", () => {
  const complete = { status: "COMPLETE", control: "BUYERS" };
  assert.equal(oneHourAgreement("MIXED", complete), "NOT_COMPARED");
  assert.equal(oneHourAgreement("SELLERS", { status: "COMPLETE", control: "EVEN" }), "NOT_COMPARED");
  assert.equal(oneHourAgreement("SELLERS", { status: "COMPLETE", control: "SELLERS" }), "AGREE");
});

test("evidence only: no action words on the card", () => {
  const text = JSON.stringify(card(BUYERS_BARS, { engine18: { records: minutes(() => 1) } }))
    .replace(/BUYERS|SELLERS/g, "");
  for (const w of [/\bbuy\b/i, /\bsell\b/i, /\blong\b/i, /\bshort\b/i, /\bGO\b/, /\bvote\b/i]) assert.ok(!w.test(text), String(w));
});

// ---------- lane isolation (build wiring) ----------

const NOW = Date.parse("2026-12-10T15:03:00Z");
const buildArgs = (deps = {}) => ({
  now: NOW,
  marketDataBundle: { symbols: {}, summary: {} },
  structureBundle: { symbols: {} },
  groupBundle: { groups: {}, summary: {} },
  moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT", stale: false, reason: "NO_ACTIVE_PARENT_AND_NO_QUALIFIED_30M_CANDIDATE" } },
  engine25Participation: { available: false },
  deps: {
    buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP", dataQuality: { tenMinuteAvailable: true } }),
    buildSqueezeV2Observation: async () => ({ available: false }),
    readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }),
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESZ6", bars: [] }), readSnapshot: () => null }),
    ...deps,
  },
});

test("lane isolation: a throwing 1H lane never breaks the build or changes v1 output", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs());
  const broken = await buildEngine29CrossMarketStress(buildArgs({ buildOneHourV2: () => { throw new Error("boom"); } }));
  assert.equal(healthy.marketCharacter.vnext.cards.oneHour.schema, ENGINE29_V2_ONE_HOUR_SCHEMA);
  const c = broken.marketCharacter.vnext.cards.oneHour;
  assert.deepEqual([c.unavailableReason, c.lane], ["LANE_BUILD_ERROR", "vnextOneHour"]);
  assert.deepEqual(broken.laneErrors, [], "shadow error kept out of v1 laneErrors");
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  assert.ok(!JSON.stringify(buildEngine29DownstreamContext(healthy)).includes(ENGINE29_V2_ONE_HOUR_SCHEMA));
  const strip = (o) => JSON.parse(JSON.stringify({ ...o, marketCharacter: { ...o.marketCharacter, vnext: { ...o.marketCharacter.vnext, cards: null } } }),
    (k, v) => (k === "generatedAt" ? null : v));
  assert.deepEqual(strip(broken), strip(healthy), "everything outside vnext.cards is identical");
});

test("lane wiring: the card gets the anchor's 1h bars and this build's Engine 18 read (no extra data call)", async () => {
  let seen = null;
  const e18read = { available: false, reason: "TEST_NO_ENGINE18", records: [] };
  await buildEngine29CrossMarketStress(buildArgs({
    readEngine18V2: async () => e18read,
    buildOneHourV2: (a) => { seen = a; return { schema: ENGINE29_V2_ONE_HOUR_SCHEMA }; },
  }));
  assert.equal(seen.now, NOW);
  assert.equal(seen.engine18, e18read);
  // moveCharacter injected -> no anchor loaded -> empty bars, labelled by the card
  assert.deepEqual(seen.bars1h, { bars: [], contract: null, freshness: null });
  assert.equal(resolveEngine29OneHour(seen).reason, "H1_BARS_NOT_LOADED");
});
