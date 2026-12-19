// Engine 22 owner 12/19 13:13-13:14 AZ: "sir its ghoing up now down minute started at low 6922 or what ever low was"; "minute 1 will end when
// submicro 1-5 end" (WAVE_RULES P1 owner-locked); "i i want to see minute wave 1 fibs in minute card". Minute (i) UP developing with its (5)
// boxes; the (i) end is tied to the Submicro W5 end; the (ii) DOWN boxes switch on only when the Submicro end-confirm line is met.
// Live anchors file (stored ESZ6 = ESH7 - 63.75); synthetic 10m bars (made-up prices). Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {loadOwnerAnchors, MINUTE_I_TIED_1219_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, retraceSixBoxLevelsV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {applyCountGateV1, cardMustHoldLineV1} from "../logic/engine22/gate/countGateV1.js";

const A = loadOwnerAnchors(), K = 63.75;
const dec = A.document.policyDecisions.find(d => d.id === MINUTE_I_TIED_1219_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
const shown = (cards, t) => applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: cards}, ownerAnchors: A, evaluationTimeMs: t,
  guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const S = x => x - K;
const bar = (iso, h, l, c) => ({time: Date.parse(iso) / 1000, open: c, high: h, low: l, close: c});
const touch = (bars, now = T + 4 * 3600000) => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: structuredClone(build(T + 60000))},
  bars10m: bars, evaluationTimeMs: now, currentPrice: null}).ownerNov29LowerDegree;
const AFTER = iso => new Date(T + Date.parse(iso) - Date.parse("2000-01-01T00:00:00Z")).toISOString(); // decision time + offset

test("decision: owner words, supersedes minute-ii-20261218, WAVE_RULES carries the owner-locked line", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.deepEqual(dec.ownerQuotes.map(q => [q.az, q.quote]), [["2026-12-19 13:13", "sir its ghoing up now down minute started at low 6922 or what ever low was"],
    ["2026-12-19 13:14", "minute 1 will end when submicro 1-5 end"], ["2026-12-19 13:14", "i i want to see minute wave 1 fibs in minute card"]]);
  assert.deepEqual([dec.degrees, dec.supersedes], [["minute"], "minute-ii-20261218"]);
  assert.equal(A.document.policyDecisions.find(d => d.id === "minute-ii-20261218").supersededBy, dec.id);
  const rules = fs.readFileSync(new URL("../../../docs/engine22/WAVE_RULES.md", import.meta.url), "utf8");
  assert.match(rules, /Owner-locked: Minute \(i\) ends when Submicro 1–5 ends \(owner 12\/19 13:14 AZ/);
});

test("Minute (i) UP developing: the (5) boxes (P3 from (4) 7218.50), no (ii) boxes; Submicro and other degrees unchanged", () => {
  const b = build(T - 60000), r = build(T + 60000), m = r.minute;
  assert.equal(b.minute.stage, "MINUTE_II_DOWN_AFTER_I_1218");
  assert.deepEqual([m.activeWave, m.direction, m.stage, m.status], ["W1", "UP", "MINUTE_I_UP_TIED_TO_SUBMICRO_1219", "MINUTE_I_UP_DEVELOPING"]);
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price + K]), [[0.618, 7286.25], [1, 7328.25], [1.618, 7396], [0.618, 7421.25], [1, 7546.5]]);
  assert.deepEqual(m.waves[0].inner.map(w => w.to?.price === undefined || w.to === null ? null : w.to.price + K), [7058.5, 7019.5, 7276.75, 7218.5, null]);
  assert.equal(m.waves[0].inner[0].from.price + K, 6948.75);
  assert.deepEqual([m.iEnd.tiedTo, m.iEnd.price + K, m.iEnd.status], ["SUBMICRO_W5_END", 7383.75, "CANDIDATE"]);
  assert.deepEqual([m.mustHold.price + K, m.mustHold.type, cardMustHoldLineV1(m).type], [6922.25, "CLOSE_BELOW", "CLOSE_BELOW"]);
  assert.deepEqual([m.next.rows[0].wave, m.next.rows[0].levels.length], ["W2", 0]);
  assert.ok(m.levels.length <= 6 && m.levels.every(l => l.ratio <= 1.618));
  // the (ii) card waiting: retrace of 6922.25 -> the Submicro W5 end, shared ladder
  const ii = m.afterEndConfirm;
  assert.deepEqual([ii.activeWave, ii.direction, ii.stage], ["W2", "DOWN", "MINUTE_II_DOWN_AFTER_I_1219"]);
  assert.deepEqual(ii.levels.map(l => l.price), retraceSixBoxLevelsV1({impulseStart: S(6922.25), impulseEnd: S(7383.75), hardLimit: S(6922.25)}).map(l => l.price));
  for (const d of ["submicro", "micro", "minor", "subminute"]) assert.deepEqual(r[d], b[d], d);
  assert.deepEqual([m.publishedAtUtc, m.ownerDecision.id], [dec.effectiveFromUtc, dec.id]);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(m)));
});

test("touches: highs after the (4) bar touch the (5) boxes (synthetic 12/18 bars); a bar before (4) does not", () => {
  const p = touch([bar("2026-12-17T20:00:00Z", S(7400), S(7300), S(7350)), // before the (4) bar (12/17 19:40 AZ = 02:40Z 12/18)
    bar("2026-12-18T14:40:00Z", S(7290), S(7270), S(7285)), bar("2026-12-18T15:40:00Z", S(7330), S(7300), S(7320))]).minute;
  assert.deepEqual(p.levels.map(l => l.status), ["TOUCHED", "TOUCHED", "WATCH", "WATCH", "WATCH"]);
  assert.equal(p.highSoFar.price + K, 7383.75); // the recorded (i) high so far (Submicro W5 end) stays: 7330 is lower
});

test("Submicro end-confirm met (close below 7346.75, W5 not extending) -> Minute switches to (ii) DOWN; extending -> waits; dead below 6922.25", () => {
  const c = touch([bar(AFTER("2000-01-01T00:00:00Z"), S(7360), S(7340), S(7345))]);
  assert.equal(c.submicro.endConfirm.status, "MET");
  assert.deepEqual([c.minute.activeWave, c.minute.direction, c.minute.stage, c.minute.iEndConfirmed.price + K], ["W2", "DOWN", "MINUTE_II_DOWN_AFTER_I_1219", 7383.75]);
  assert.deepEqual(c.minute.levels.map(l => l.price + K), [7274.75, 7207.5, 7153, 7098.5, 7021, 6922.25]);
  assert.ok(c.minute.publishedAtUtc >= dec.effectiveFromUtc);
  // the switched-in (ii) card is evaluated by the Minute (ii) touch block in the same pass
  const c2 = touch([bar(AFTER("2000-01-01T00:00:00Z"), S(7360), S(7340), S(7345)), bar(AFTER("2000-01-01T00:10:00Z"), S(7300), S(7270), S(7290))]);
  assert.deepEqual([c2.minute.stage, c2.minute.levels[0].status, c2.minute.lowSoFar.price + K], ["MINUTE_II_DOWN_AFTER_I_1219", "TOUCHED", 7270]);
  // extending first (close above 7383.75), then a close below 7346.75: the end waits for the Submicro W5 update
  const e = touch([bar(AFTER("2000-01-01T00:00:00Z"), S(7395), S(7380), S(7390)), bar(AFTER("2000-01-01T00:10:00Z"), S(7390), S(7340), S(7345))]);
  assert.deepEqual([e.submicro.w5Extending.status, e.minute.stage, e.minute.iEnd.status], ["BROKEN", "MINUTE_I_UP_TIED_TO_SUBMICRO_1219", "WAITING_SUBMICRO_W5_END_UPDATE"]);
  const d = touch([bar(AFTER("2000-01-01T00:00:00Z"), S(6930), S(6900), S(6910))]);
  assert.deepEqual([d.minute.status, d.minute.countDead.reason], ["COUNT_DEAD", "MINUTE_I_CLOSE_BELOW_I_START"]);
  const q = touch([bar(AFTER("2000-01-01T00:00:00Z"), S(7375), S(7355), S(7360))]); // inside both lines: nothing changes
  assert.deepEqual([q.minute.stage, q.minute.countDead, q.submicro.endConfirm.status], ["MINUTE_I_UP_TIED_TO_SUBMICRO_1219", undefined, "WATCHING"]);
});

test("readers: shown card in ESH7; Engine 3 v7 still reads the Submicro W5 card; count gate: Minute live", () => {
  const t = T + 60000, cw = shown(build(t), t);
  assert.deepEqual(cw.ownerNov29LowerDegree.minute.levels.map(l => l.displayPrice), [7286.25, 7328.25, 7396, 7421.25, 7546.5]);
  const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6: true});
  assert.deepEqual([r.read, r.wave, r.direction], [true, "W5", "UP"]);
  const g = applyCountGateV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: t, nowMs: t, contractGuard: {status: "OK"}});
  assert.equal(g.degreesChecked.find(x => x.degree === "minute").live, true);
});

// Reviewer #981 note 1: the 12/18 touches are recorded on the card, so a window without those bars keeps them (never downgraded or re-timed).
test("recorded touches: weekend (0 bars) and a Monday-only window keep 7286.25 / 7328.25 TOUCHED at the 12/18 bars; (i) high so far 7383.75", () => {
  const exp = [["TOUCHED", "2026-12-18T14:50:00.000Z"], ["TOUCHED", "2026-12-18T15:50:00.000Z"], ["WATCH", null], ["WATCH", null], ["WATCH", null]];
  const b = build(T + 60000).minute;
  assert.deepEqual(b.levels.map(l => [l.status, l.touchedAtUtc ?? null]), exp);
  assert.deepEqual([b.levels[0].touchEvidenceType, b.levels[0].touchEvidence.high + K, b.levels[1].touchEvidence.high + K], ["RECORDED_10M_BAR", 7287.25, 7335.5]);
  assert.deepEqual([b.highSoFar.price + K, b.highSoFar.dateAz, b.highSoFar.timeAz], [7383.75, "2026-12-18", "10:20"]);
  const weekend = touch([]).minute;
  assert.deepEqual(weekend.levels.map(l => [l.status, l.touchedAtUtc ?? null]), exp);
  // Monday window: only Monday bars (synthetic, stored frame; closes above the Submicro W4 7346.75 and below 7383.75) — no re-time of the 12/18 touches; a new high 7400 touches 7396.00
  const mon = touch([bar("2026-12-21T15:00:00Z", S(7370), S(7349), S(7350)), bar("2026-12-21T15:10:00Z", S(7400), S(7350), S(7380))], Date.parse("2026-12-21T16:00:00Z")).minute;
  assert.deepEqual(mon.levels.map(l => [l.status, l.touchedAtUtc ?? null]).slice(0, 2), exp.slice(0, 2));
  assert.deepEqual([mon.levels[2].status, mon.levels[2].touchedAtUtc, mon.highSoFar.price + K], ["TOUCHED", "2026-12-21T15:20:00.000Z", 7400]);
  // a Monday high below the recorded one does not lower the (i) high so far
  const low = touch([bar("2026-12-21T15:00:00Z", S(7360), S(7348), S(7352))], Date.parse("2026-12-21T16:00:00Z")).minute;
  assert.equal(low.highSoFar.price + K, 7383.75);
  // Engine readers on the shown card: the first WATCH box above price is 7396.00, not 7286.25
  const shownMin = shown(build(T + 60000), T + 60000).ownerNov29LowerDegree.minute;
  assert.equal(shownMin.levels.find(l => l.status !== "TOUCHED").displayPrice, 7396);
});
