// Engine 22: Minute (iii) UP candidate + Submicro 1 up / Submicro 2 down cards (owner 2026-12-08 06:12 AZ, from 13:12Z).
// Minute: (iii) targets from the (ii) C low 7209.50, hurdles, MUST HOLD 7209.50, (ii) retrace as a backstop, kill 6982.50 unchanged.
// Submicro: only the Submicro 2 fibs, hard limit 7209.50, running low from closed 10m bars, NEXT Submicro 3 targets from the running low;
// the Minute (ii) C wave end of #662 stays CANDIDATE 7209.50 (same leg id: no duplicate alert). Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, RECOUNT_1208_UTC} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, MINUTE_W3_CANDIDATE_STAGE, SUBMICRO_W2_IN_W3_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {extensionTargetsV1} from "../logic/engine22/wave/minuteIiiSubmicro2V1.js";
import {collectStatusElementsV1} from "../logic/engine22/transition/statusChangeAlertsV1.js";
import {waveReadFibLevelsV1} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {buildEngine22WorkingWaveNodesV1} from "../logic/engine22/wave/buildEngine22WorkingWaveNodesV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-iii-"));
const LIVE = loadOwnerAnchors();
const T = 600000, ms = s => Date.parse(s);
const R = ms(RECOUNT_1208_UTC), NOW = R + 8 * 60000; // 13:20Z = 06:20 AZ
const OWNER_CLOSE = ms("2026-12-07T14:40:00Z"); // 12/07 owner C-low-so-far bar close (7241.25 @ 07:30 AZ)
const D1 = "2026-12-07T19:50:00Z"; // 12:50 AZ bar: the (ii) C low 7209.50
// Synthetic 10m tape: chop 7245-7256 (low never below the Submicro 2 low so far 7244.75); `drops` = {barStartIso: low | [low, close]}.
const tape = (drops = {}, until = "2026-12-08T16:00:00Z") => {
  const out = [], byMs = Object.fromEntries(Object.entries(drops).map(([k, v]) => [ms(k), v]));
  for (let t = OWNER_CLOSE; t < ms(until); t += T) {
    const d = byMs[t];
    const low = Array.isArray(d) ? d[0] : d ?? 7245, close = Array.isArray(d) ? d[1] : d !== undefined ? d + 4 : 7250;
    out.push({time: t / 1000, open: 7250, high: Math.max(7256, close), low, close});
  }
  return out;
};
const view = (t, bars, {storePath = null, transitions = false} = {}) => {
  const b = bars.filter(x => x.time * 1000 + T <= t), px = b.length ? b[b.length - 1].close : 7250;
  const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
    currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath});
  return transitions ? applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: LIVE}) : v;
};
const sub = v => v.ownerNov29LowerDegree.submicro, min = v => v.ownerNov29LowerDegree.minute;
const px = list => list.map(l => [l.ratio, l.price]);

test("owner anchors: file valid; the three 12/08 roles are in force only from 13:12Z", () => {
  assert.deepEqual([LIVE.valid, LIVE.errors], [true, []]);
  const before = LIVE.cardAnchorsAt(R - 1), after = LIVE.cardAnchorsAt(R);
  for (const r of ["minute.w2.c.low", "submicro.s1.high", "submicro.s2.low"]) assert.equal(before[r], undefined, r);
  assert.deepEqual([after["minute.w2.c.low"].price, after["minute.w2.c.low"].dateAz, after["minute.w2.c.low"].timeAz, after["minute.w2.c.low"].waveEndStatus], [7209.5, "2026-12-07", "12:50", "CANDIDATE"]);
  assert.deepEqual([after["submicro.s1.high"].price, after["submicro.s1.high"].dateAz, after["submicro.s1.high"].timeAz], [7273.25, "2026-12-08", "02:00"]);
  assert.deepEqual([after["submicro.s2.low"].price, after["submicro.s2.low"].timeAz, after["submicro.s2.low"].runningPoint], [7244.75, "03:50", true]);
});

test("before 13:12Z nothing changes (12/07 Minute (ii) / C-ladder cards)", () => {
  const v = view(R - 60000, tape({[D1]: 7209.5}));
  assert.deepEqual([min(v).stage, sub(v).stage, sub(v).waveEnd.status, sub(v).waveEnd.price], ["W2_DOWN_CANDIDATE", "PARENT_W2_C_TARGETS", "CANDIDATE", 7209.5]);
});

test("Minute card: (ii) C END CANDIDATE 7209.50 — (iii) UP CANDIDATE; targets, hurdles, must hold, backstop, kill unchanged", () => {
  const m = min(view(NOW, tape({[D1]: 7209.5})));
  assert.equal(m.stage, MINUTE_W3_CANDIDATE_STAGE);
  assert.equal(m.headline, "MINUTE (ii) C END CANDIDATE 7209.50 — MINUTE (iii) UP CANDIDATE");
  assert.deepEqual([m.activeWave, m.direction, m.status, m.w2CompletionConfirmed, m.completionConfirmed, m.publishFromUtc], ["W3", "UP", "CANDIDATE", false, false, RECOUNT_1208_UTC]);
  assert.deepEqual(px(m.levels), [[1, 7665.25], [1.272, 7789.25], [1.618, 7947], [2, 8121], [2.618, 8402.75]]);
  assert.equal(m.levelsLabel, "(iii) TARGETS FROM 7209.50 = (i) 455.75 x RATIO");
  assert.deepEqual(m.hurdles.map(h => [h.price, h.kind]), [[7319.75, "CONFIRM_W2_DONE"], [7433.5, "W2_B_HIGH"], [7438.25, "W1_TOP_MUST_EXCEED"]]);
  assert.deepEqual([m.mustHold.price, m.mustHold.type, m.mustHold.timeframe, m.mustHold.nextIfBroken.map(x => x.price), m.mustHold.notAKill], [7209.5, "CLOSE_BELOW", "10m", [7188, 7156.5], true]);
  assert.equal(m.mustHold.label, "MUST HOLD 7209.50: a 10m close below = (ii) C not done -> 7188.00 / 7156.50");
  assert.deepEqual(px(m.w2Backstop.levels), [[0.236, 7330.75], [0.382, 7264.25], [0.5, 7210.5], [0.618, 7156.5], [0.786, 7080]]);
  assert.equal(m.w2Backstop.hardLimit, 6982.5);
  assert.equal(m.w2Backstop.levels.find(l => l.ratio === 0.5).touchedAt, "2026-12-07T20:00:00Z"); // touched by the 12:50 AZ bar (close)
  // Count gate (#672) fields: kill line unchanged (10m close below 6982.50), same watch time.
  assert.deepEqual([m.killRule.price, m.killRule.type, m.killRule.timeframe, m.killRule.proposedFromUtc, m.hardLimit.price, m.confirmRule.price], [6982.5, "CLOSE_BELOW", "10m", "2026-12-07T15:32:00Z", 6982.5, 7319.75]);
  assert.deepEqual(m.waves.map(w => [w.mark, w.to?.price ?? null, w.status]), [["(0)", 6982.5, "COMPLETE"], ["(i)", 7438.25, "COMPLETE"], ["(ii)", 7209.5, "END_CANDIDATE"], ["(iii)", null, "CANDIDATE"]]);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(m)) && m.noExecution === true && m.noPermissionCreated === true);
});

test("Submicro card: only the Submicro 2 fibs, hard limit 7209.50, NEXT Submicro 3 from 7244.75; Minute (ii) C wave end kept", () => {
  const s = sub(view(NOW, tape({[D1]: 7209.5})));
  assert.equal(s.stage, SUBMICRO_W2_IN_W3_STAGE);
  assert.equal(s.headline, "SUBMICRO 1 UP (candidate) 7209.50 → 7273.25 (12/08 02:00 AZ, 63.75 pts) — SUBMICRO 2 DOWN in motion");
  assert.deepEqual([s.activeWave, s.direction, s.w1.low.price, s.w1.high.price, s.w1.length], ["W2", "DOWN", 7209.5, 7273.25, 63.75]);
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price, l.status]), [[0.236, 7258.25, "TOUCHED"], [0.382, 7249, "TOUCHED"], [0.5, 7241.5, "WATCH"], [0.618, 7233.75, "WATCH"], [0.786, 7223.25, "WATCH"]]);
  assert.deepEqual(s.levels.slice(0, 2).map(l => [l.touchEvidenceType, l.touchEvidenceAvailable, l.touchEvidenceSource, l.touchedAt]),
    [["OWNER_W2_LOW_SO_FAR", true, "OWNER_W2_LOW_SO_FAR", "2026-12-08T11:00:00Z"], ["OWNER_W2_LOW_SO_FAR", true, "OWNER_W2_LOW_SO_FAR", "2026-12-08T11:00:00Z"]]);
  assert.deepEqual([s.hardLimit.price, s.killRule.price, s.killRule.type, s.killRule.timeframe, s.killRule.armedFromUtc], [7209.5, 7209.5, "CLOSE_BELOW", "10m", RECOUNT_1208_UTC]);
  assert.match(s.killRule.label, /Submicro 1 broken: \(ii\) C not done -> 7188\.00 \/ 7156\.50/);
  assert.deepEqual([s.next.fromLow, px(s.next.levels), s.next.mustExceed.price], [7244.75, [[1, 7308.5], [1.272, 7325.75], [1.618, 7348], [2, 7372.25], [2.618, 7411.75]], 7273.25]);
  assert.match(s.next.note, /could be an a-b-c/);
  // No C ladder / Minute fibs in the card's own list (wave in motion shows only its own fibs).
  assert.ok(s.levels.every(l => l.levelType === "W2_RETRACEMENT_OF_W1"));
  // #662 wave end: unchanged CANDIDATE 7209.50 at (ii) 0.5, same leg id and publish time as on 12/07 (no duplicate alert).
  const we = s.waveEnd;
  assert.deepEqual([we.status, we.price, we.level, we.scope, we.wave, we.legId, we.publishedAtUtc, we.kill, we.confirm, we.cLowOwnerSeeded],
    ["CANDIDATE", 7209.5, "(ii) 0.5", "MINUTE_W2_C", "C", "B7433.50-C7241.25-20261207T1440Z", "2026-12-07T20:03:00Z", 6982.5, 7319.75, undefined]);
  // Same status-change state (status + rung + leg id) before and after the recount: the generic phone alert does not fire again.
  const weSig = t => collectStatusElementsV1(waveReadFibLevelsV1(view(t, tape({[D1]: 7209.5})))).find(e => e.id === "submicro:waveEnd")?.sig;
  assert.equal(weSig(NOW), weSig(R - 60000));
  assert.equal(weSig(NOW), "CANDIDATE|(ii) 0.5|B7433.50-C7241.25-20261207T1440Z");
  assert.equal(s.minuteW2C.levels.find(l => l.ratio === 1.618).status, "TOUCHED");
  // The full pipeline (transition layer) keeps both cards.
  const full = view(NOW, tape({[D1]: 7209.5}), {transitions: true});
  assert.deepEqual([sub(full).stage, sub(full).waveEnd.status, min(full).stage], [SUBMICRO_W2_IN_W3_STAGE, "CANDIDATE", MINUTE_W3_CANDIDATE_STAGE]);
});

test("wave end without the 12:50 AZ bar in the bars or the store: seeded from the owner C low (same result, flagged)", () => {
  const s = sub(view(NOW, []));
  assert.deepEqual([s.waveEnd.status, s.waveEnd.price, s.waveEnd.level, s.waveEnd.legId, s.waveEnd.publishedAtUtc, s.waveEnd.cLowOwnerSeeded],
    ["CANDIDATE", 7209.5, "(ii) 0.5", "B7433.50-C7241.25-20261207T1440Z", "2026-12-07T20:03:00Z", true]);
  // Labelled as the owner anchor, never as a completed bar; the seeded step is not written to the touch store.
  assert.deepEqual([s.cLowRunning.source, s.waveEnd.cLow.source, s.waveEnd.touchBar.source], ["OWNER_C_LOW_ANCHOR", "OWNER_C_LOW_ANCHOR", "OWNER_C_LOW_ANCHOR"]);
  const m = min(view(NOW, [])), r5 = m.w2Backstop.levels.find(l => l.ratio === 0.5);
  assert.deepEqual([r5.status, r5.touchEvidenceType, r5.touchEvidence.evidenceClass, r5.touchedAt], ["TOUCHED", "OWNER_C_LOW", "OWNER_C_LOW_ANCHOR", "2026-12-07T20:00:00Z"]);
  assert.equal(s.minuteW2C.levels.find(l => l.ratio === 1.618).touchEvidenceType, "OWNER_C_LOW");
  const store = path.join(tmp, "seed-store.json");
  view(NOW, [], {storePath: store});
  assert.ok(!fs.readFileSync(store, "utf8").includes("2026-12-07T19:50:00Z"));
});

test("Submicro 2 running low: a lower closed 10m low touches levels at the bar close and moves the Submicro 3 targets; never early", () => {
  const b = "2026-12-08T13:30:00Z", close = ms(b) + T, bars = tape({[D1]: 7209.5, [b]: 7238});
  const early = sub(view(close - 1, bars));
  assert.deepEqual([early.w2LowRunning.price, early.levels.find(l => l.ratio === 0.5).status, early.next.fromLow], [7244.75, "WATCH", 7244.75]);
  const s = sub(view(close, bars));
  assert.deepEqual([s.w2LowRunning.price, s.w2LowRunning.touchedAt, s.w2LowRunning.source], [7238, "2026-12-08T13:40:00Z", "ES_10M_COMPLETED_OHLC"]);
  const l5 = s.levels.find(l => l.ratio === 0.5);
  assert.deepEqual([l5.status, l5.touchedAt, l5.touchBarStartUtc, l5.touchEvidenceType], ["TOUCHED", "2026-12-08T13:40:00Z", b, "ES_10M_COMPLETED_OHLC"]);
  assert.equal(s.levels.find(l => l.ratio === 0.618).status, "WATCH");
  // 7238 + 63.75 x ratio
  assert.deepEqual([s.next.fromLow, px(s.next.levels)], [7238, [[1, 7301.75], [1.272, 7319], [1.618, 7341.25], [2, 7365.5], [2.618, 7405]]]);
  assert.deepEqual(px(s.next.levels), px(extensionTargetsV1({origin: 7209.5, w1High: 7273.25, w2Low: 7238})));
  assert.equal(s.status, "W2_IN_PROGRESS");
});

test("Submicro 2 steps persist in the touch store; Replay never sees a step before its close", () => {
  const store = path.join(tmp, "touches.json"), b = "2026-12-08T13:30:00Z";
  view(ms(b) + T, tape({[D1]: 7209.5, [b]: 7238}), {storePath: store});
  const later = sub(view(ms("2026-12-08T15:00:00Z"), [], {storePath: store}));
  assert.deepEqual([later.w2LowRunning.price, later.next.fromLow, later.levels.find(l => l.ratio === 0.5).touchedAt], [7238, 7238, "2026-12-08T13:40:00Z"]);
  const replay = sub(view(ms(b) + T - 1, [], {storePath: store}));
  assert.deepEqual([replay.w2LowRunning.price, replay.levels.find(l => l.ratio === 0.5).status], [7244.75, "WATCH"]);
});

test("10m close below 7209.50: Submicro 1 broken ((ii) C not done), no Submicro 3 targets; the (ii) C running low moves on", () => {
  const b = "2026-12-08T14:00:00Z", bars = tape({[D1]: 7209.5, [b]: [7199, 7205]});
  assert.equal(sub(view(ms(b) + T - 1, bars)).status, "W2_IN_PROGRESS");
  const s = sub(view(ms(b) + T, bars));
  assert.deepEqual([s.status, s.killRule.firedAtUtc, s.killRule.firedBar.close, s.expectedNext.active, s.next.levels, s.next.notValid], ["W1_BROKEN_PARENT_C_NOT_DONE", "2026-12-08T14:10:00Z", 7205, false, [], true]);
  assert.equal(s.headline, "SUBMICRO 1 BROKEN — Minute (ii) C not done (low so far 7199.00)");
  // Minute card reacts (Sentinel #681 finding 4): mustHold BROKEN at the bar close, headline, (iii) targets not valid.
  const m = min(view(ms(b) + T, bars));
  assert.deepEqual([m.mustHold.status, m.mustHold.brokenAtUtc, m.mustHold.brokenBar.close, m.status, m.levels, m.invalidLevels.length, m.next.levels, m.waveEnd.status],
    ["BROKEN", "2026-12-08T14:10:00Z", 7205, "C_NOT_DONE", [], 5, [], "NOT_DONE"]);
  assert.equal(m.headline, "MINUTE (ii) C NOT DONE — C running (low so far 7199.00)");
  assert.match(m.levelsLabel, /NOT VALID UNTIL A NEW C LOW/);
  const mBefore = min(view(ms(b) + T - 1, bars));
  assert.deepEqual([mBefore.mustHold.status, mBefore.levels.length, mBefore.headline], ["WATCHING", 5, "MINUTE (ii) C END CANDIDATE 7209.50 — MINUTE (iii) UP CANDIDATE"]);
  // Kill line / count gate fields untouched.
  assert.deepEqual([m.killRule.price, m.killRule.type], [6982.5, "CLOSE_BELOW"]);
  // #662 logic unchanged: 7199 is more than 3.00 pts from every level -> DEVELOPING, last candidate kept.
  assert.deepEqual([s.waveEnd.status, s.waveEnd.lastCandidate.price, s.cLowRunning.price], ["DEVELOPING", 7209.5, 7199]);
  // A 10m close below 6982.50 still kills the Minute (ii) count on the card (count dead).
  const k = "2026-12-08T14:30:00Z", dead = sub(view(ms(k) + T, tape({[D1]: 7209.5, [k]: [6975, 6980]})));
  assert.deepEqual([dead.waveEnd.status, dead.status], ["KILLED", "COUNT_DEAD"]);
});

test("Engines 3 / 4 shared reader parses the Submicro card: W2 DOWN, levels price / ratio / status, invalidation 7209.50, LONG", () => {
  const v = view(NOW, tape({[D1]: 7209.5}));
  const c = readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: NOW, bars10m: [], r6: true});
  assert.deepEqual([c.read, c.wave, c.direction, c.corrective, c.complete, c.stage, c.expectedSide, c.expectation.state],
    [true, "W2", "DOWN", true, false, SUBMICRO_W2_IN_W3_STAGE, "LONG", "ACTIVE"]);
  assert.deepEqual(c.levels.map(l => [l.ratio, l.price, l.cardStatus, l.touched]),
    [[0.236, 7258.25, "TOUCHED", true], [0.382, 7249, "TOUCHED", true], [0.5, 7241.5, "WATCH", false], [0.618, 7233.75, "WATCH", false], [0.786, 7223.25, "WATCH", false]]);
  assert.deepEqual([c.nextLevel, c.invalidation.price, c.invalidation.when, c.origin.from.price, c.origin.to.price, c.waveStartAt], [{ratio: 0.5, price: 7241.5}, 7209.5, "CLOSE_BELOW", 7209.5, 7273.25, "2026-12-08T09:00:00.000Z"]);
  assert.deepEqual([c.waveEnd.status, c.waveEnd.price, c.waveEnd.scope, c.waveEnd.level, c.waveEnd.aPlusPlusEligible], ["CANDIDATE", 7209.5, "MINUTE_W2_C", "(ii) 0.5", false]);
  // Not visible before its publish time.
  assert.equal(readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: R - 1, bars10m: [], r6: true}).reasonIfNot, "SUBMICRO_CARD_FROM_THE_FUTURE");
  // A 10m close below 7209.50 after the Submicro 1 high cancels the expectation.
  const broken = readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: NOW, bars10m: [{startMs: NOW - 2 * T, closeTimeMs: NOW - T, close: 7205}], r6: true});
  assert.equal(broken.expectation.state, "CANCELLED");
});

test("chart nodes: Minute keeps (0) / (i) / (ii) A / B and adds (ii) C end CANDIDATE, no new lines; Submicro has no map model", () => {
  const v = view(NOW, tape({[D1]: 7209.5}));
  const nodes = buildEngine22WorkingWaveNodesV1({currentWavelength: v});
  const mn = nodes.degrees.minute;
  assert.deepEqual(mn.nodes.map(n => [n.label, n.price]), [["(0)", 6982.5], ["(i)", 7438.25], ["(ii) A", 7315.5], ["(ii) B", 7433.5], ["(ii) C = (ii) end (CANDIDATE)", 7209.5]]);
  assert.deepEqual(mn.levelLines ?? [], []);
  assert.ok(!JSON.stringify(nodes.degrees.submicro).includes("ownerNov29LowerDegreeResearch.v1.submicro"));
});

test("Engine 6 permission byte-identical with the 12/08 cards", () => {
  const v = view(NOW, tape({[D1]: 7209.5})), b = view(R - 60000, tape({[D1]: 7209.5}));
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
});

test("wick below 7209.50 with the close above: 'hard limit breached by wick' on both cards, Submicro 3 targets hidden; not before the close; stored", () => {
  const b = "2026-12-08T14:00:00Z", bars = tape({[D1]: 7209.5, [b]: [7205, 7215]});
  const early = view(ms(b) + T - 1, bars);
  assert.deepEqual([sub(early).status, sub(early).next.levels.length, min(early).mustHold.status], ["W2_IN_PROGRESS", 5, "WATCHING"]);
  const v = view(ms(b) + T, bars), s = sub(v), m = min(v);
  assert.deepEqual([s.status, s.hardLimitBreach.state, s.next.levels, s.next.notValid, s.killRule.firedAtUtc, s.expectedNext.active],
    ["HARD_LIMIT_BREACHED_BY_WICK", "BREACHED_BY_WICK", [], true, undefined, true]);
  assert.deepEqual(s.flags.map(x => [x.type, x.low, x.closeUtc]), [["HARD_LIMIT_BREACHED_BY_WICK", 7205, "2026-12-08T14:10:00Z"]]);
  assert.match(s.next.notValidLabel, /breached by wick/);
  assert.deepEqual([m.status, m.mustHold.status, m.mustHold.wickBreach.low, m.levels.length, m.flags[0].type],
    ["CANDIDATE_HARD_LIMIT_BREACHED_BY_WICK", "BREACHED_BY_WICK", 7205, 5, "HARD_LIMIT_BREACHED_BY_WICK"]);
  assert.equal(m.headline, "MINUTE (ii) C END CANDIDATE 7209.50 — MINUTE (iii) UP CANDIDATE");
  // Stored: still flagged without bars; Replay before the close never sees it.
  const store = path.join(tmp, "wick-store.json");
  view(ms(b) + T, bars, {storePath: store});
  // (15:30Z: from 15:41Z the line is the owner invalidation 7190.00, its own store id; engine22OwnerInvalidation7190.test.js.)
  assert.equal(sub(view(ms("2026-12-08T15:30:00Z"), [], {storePath: store})).status, "HARD_LIMIT_BREACHED_BY_WICK");
  assert.equal(sub(view(ms(b) + T - 1, [], {storePath: store})).status, "W2_IN_PROGRESS");
  // A later 10m close below turns it into C not done.
  const c = "2026-12-08T14:30:00Z", v2 = view(ms(c) + T, tape({[D1]: 7209.5, [b]: [7205, 7215], [c]: [7201, 7204]}));
  assert.deepEqual([sub(v2).status, min(v2).mustHold.status, min(v2).mustHold.wickBreach.closeUtc, min(v2).mustHold.brokenAtUtc], ["W1_BROKEN_PARENT_C_NOT_DONE", "BROKEN", "2026-12-08T14:10:00Z", "2026-12-08T14:40:00Z"]);
});
