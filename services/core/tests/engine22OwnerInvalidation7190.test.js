// Engine 22: owner invalidation 7190.00 (owner 2026-12-08 08:41 AZ "lets make the invalidation zone 7190 not 7209"), from 15:41Z.
// An OWNER OVERRIDE (owner anchor minute.w2.invalidation = data): the Minute (iii) MUST HOLD and the Submicro 2 hard limit / kill move from
// the (ii) C low 7209.50 (rule-based wave-2 limit) to 7190.00. 10m close below = Minute (ii) C not done / count wrong, owner to recount
// (the #672 count gate reads KILLED); a wick = flag only; 7190-7209.50 = C extending, not broken. Earlier views unchanged.
// Synthetic bars only. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, FALLBACK_CARD_ANCHORS, OWNER_INVALIDATION_1208_UTC} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, OWNER_INVALIDATION_RESULT} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {evaluateCountGateV1, applyCountGateV1, countGateEvents, countGateEpisodeV1, COUNT_GATE_KILL_FINAL_SEC} from "../logic/engine22/gate/countGateV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-7190-"));
const LIVE = loadOwnerAnchors();
const T = 600000, ms = s => Date.parse(s);
const OV = ms(OWNER_INVALIDATION_1208_UTC); // 15:41Z = 08:41 AZ
const OWNER_CLOSE = ms("2026-12-07T14:40:00Z");
const D1 = "2026-12-07T19:50:00Z"; // 12:50 AZ bar: the (ii) C low 7209.50
const B = "2026-12-08T15:50:00Z", CLOSE = ms(B) + T; // test bar (08:50 AZ), closes 16:00Z
// Synthetic 10m tape: chop 7245-7256; `drops` = {barStartIso: low | [low, close]}.
const tape = (drops = {}, until = "2026-12-08T17:00:00Z") => {
  const out = [], byMs = Object.fromEntries(Object.entries(drops).map(([k, v]) => [ms(k), v]));
  for (let t = OWNER_CLOSE; t < ms(until); t += T) {
    const d = byMs[t];
    const low = Array.isArray(d) ? d[0] : d ?? 7245, close = Array.isArray(d) ? d[1] : d !== undefined ? d + 4 : 7250;
    out.push({time: t / 1000, open: 7250, high: Math.max(7256, close), low, close});
  }
  return out;
};
const upTo = (bars, t) => bars.filter(x => x.time * 1000 + T <= t);
const view = (t, bars, {storePath = null} = {}) => {
  const b = upTo(bars, t), px = b.length ? b[b.length - 1].close : 7250;
  const v = applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE})},
    currentPrice: px, bars10m: b, evaluationTimeMs: t, storePath});
  return applyOwnerTransitionsV1({currentWavelength: v, bars10m: b, evaluationTimeMs: t, ownerAnchors: LIVE});
};
const sub = v => v.ownerNov29LowerDegree.submicro, min = v => v.ownerNov29LowerDegree.minute;
const gate = (v, bars, t) => evaluateCountGateV1({cards: v.ownerNov29LowerDegree, contractGuard: {status: "OK"}, bars10m: upTo(bars, t), evaluationTimeMs: t, stored: {kills: {}}}).gate;
const deg = (g, d) => g.degreesChecked.find(x => x.degree === d);

test("owner anchor minute.w2.invalidation 7190: file valid, in force only from 15:41Z (owner time), fallback has it", () => {
  assert.equal(OWNER_INVALIDATION_1208_UTC, "2026-12-08T15:41:00Z");
  assert.deepEqual([LIVE.valid, LIVE.errors], [true, []]);
  assert.equal(LIVE.cardAnchorsAt(OV - 1)["minute.w2.invalidation"], undefined);
  const a = LIVE.cardAnchorsAt(OV)["minute.w2.invalidation"];
  assert.deepEqual([a.price, a.lineType, a.publishFromUtc, a.ownerQuote, a.dateAz, a.timeAz],
    [7190, "INVALIDATION_10M_CLOSE_BELOW", "2026-12-08T15:41:00Z", "lets make the invalidation zone 7190 not 7209", "2026-12-08", "08:41"]);
  // Retired 12/11 13:05Z (owner 06:05 AZ: one stop line minute.w2.stop.line); in force 15:41Z 12/08 -> 13:05Z 12/11.
  assert.equal(FALLBACK_CARD_ANCHORS["minute.w2.invalidation"], undefined);
  assert.equal(LIVE.cardAnchorsAt(Date.parse("2026-12-11T13:05:00Z") - 1)["minute.w2.invalidation"].price, 7190);
  const doc = JSON.parse(fs.readFileSync(LIVE.filePath, "utf8"));
  assert.ok(doc.policyDecisions.some(p => p.id === "minute-w2-owner-invalidation-7190-20261208" && p.decision.includes("lets make the invalidation zone 7190 not 7209")));
  // Fail closed: a bad lineType makes the file invalid.
  const bad = JSON.parse(JSON.stringify(doc));
  bad.anchors.find(x => x.cardRole === "minute.w2.invalidation").lineType = "ZONE";
  const p = path.join(tmp, "bad.json"); fs.writeFileSync(p, JSON.stringify(bad));
  assert.ok(loadOwnerAnchors({filePath: p}).errors.includes("LINE_TYPE_INVALID:minute.w2.invalidation"));
});

test("before 15:41Z unchanged: MUST HOLD / hard limit / kill 7209.50 (byte-identical card)", () => {
  const v = view(OV - 60000, tape({[D1]: 7209.5})), m = min(v), s = sub(v);
  assert.deepEqual([m.mustHold.price, s.hardLimit.price, s.killRule.price, s.kill.price], [7209.5, 7209.5, 7209.5, 7209.5]);
  assert.equal(m.mustHold.label, "MUST HOLD 7209.50: a 10m close below = (ii) C not done -> 7188.00 / 7156.50");
  assert.equal(s.hardLimit.label, "HARD LIMIT 7209.50: Submicro 2 never below the Submicro 1 start (= (ii) C low)");
  assert.equal(m.ownerInvalidation, undefined);
  assert.equal(s.ownerInvalidation, undefined);
});

test("from 15:41Z: both cards publish owner invalidation 7190.00; 7209.50 kept as the C low (rule-based); retrace / targets / kill 6982.50 unchanged", () => {
  const v = view(OV, tape({[D1]: 7209.5})), m = min(v), s = sub(v);
  // Minute: same field names / shapes the count gate reads.
  assert.deepEqual([m.mustHold.price, m.mustHold.type, m.mustHold.timeframe, m.mustHold.rule, m.mustHold.status, m.mustHold.result, m.mustHold.stopsNewTrades],
    [7190, "CLOSE_BELOW", "10m", "10m close below 7190.00", "WATCHING", OWNER_INVALIDATION_RESULT, true]);
  assert.equal(m.mustHold.label, "MUST HOLD — owner invalidation 7190.00 (owner 12/08 08:41 AZ): a 10m close below = Minute (ii) C not done / count wrong, owner to recount; a wick below = flag only");
  assert.deepEqual([m.mustHold.ownerOverride.label, m.mustHold.ruleBasedLine.price, m.mustHold.armedFromUtc], ["owner invalidation 7190.00 (owner 12/08 08:41 AZ)", 7209.5, "2026-12-08T15:41:00Z"]);
  assert.deepEqual([m.killRule.price, m.hardLimit.price, m.w2CLow.price, m.headline], [6982.5, 6982.5, 7209.5, "MINUTE (ii) C END CANDIDATE 7209.50 — MINUTE (iii) UP CANDIDATE"]);
  assert.deepEqual(m.levels.map(l => l.price), [7665.25, 7789.25, 7947, 8121, 8402.75]);
  // Submicro: owner invalidation in place of the hard limit; the C low noted as the rule-based wave-2 limit.
  assert.deepEqual([s.hardLimit.price, s.hardLimit.rule, s.killRule.price, s.killRule.type, s.killRule.timeframe, s.killRule.armedFromUtc, s.kill.price],
    [7190, "OWNER_INVALIDATION_OVERRIDE", 7190, "CLOSE_BELOW", "10m", "2026-12-08T15:41:00Z", 7190]);
  assert.equal(s.hardLimit.label, "OWNER INVALIDATION 7190.00 (owner 12/08 08:41 AZ): a 10m close below = Minute (ii) C not done / count wrong, owner to recount");
  assert.equal(s.hardLimit.ruleBasedLimit.label, "7209.50 = Minute (ii) C low (rule-based wave-2 limit); the owner moved invalidation to 7190.00 (owner 12/08 08:41 AZ)");
  assert.equal(s.levelsLabel, "SUBMICRO 2 RETRACE OF 1 7209.50 -> 7273.25 (63.75); OWNER INVALIDATION 7190.00 (C low 7209.50)");
  assert.deepEqual(s.levels.map(l => [l.ratio, l.price]), [[0.236, 7258.25], [0.382, 7249], [0.5, 7241.5], [0.618, 7233.75], [0.786, 7223.25]]);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify([m, s])) && m.noExecution && s.noPermissionCreated);
  // Count gate reads 7190 on both cards, OK.
  const g = gate(v, tape({[D1]: 7209.5}), OV);
  assert.deepEqual([g.status, deg(g, "minute").killLine, deg(g, "minute").mustHold.price, deg(g, "submicro").killLine], ["OK", 6982.5, 7190, 7190]);
  // Watched from the owner time (B3): no kill of the 7190 line is dated before 15:41Z.
  assert.deepEqual([deg(g, "minute").mustHold.watchFromUtc, deg(g, "submicro").watchFromUtc], ["2026-12-08T15:41:00Z", "2026-12-08T15:41:00Z"]);
});

test("10m close 7195 (between 7190 and 7209.50): NOT broken; C low steps; Submicro count VOID (no live Submicro 2); Minute (ii) C EXTENDING", () => {
  const bars = tape({[D1]: 7209.5, [B]: [7193, 7195]});
  const v = view(CLOSE, bars), m = min(v), s = sub(v);
  assert.deepEqual([m.mustHold.status, s.killRule.firedAtUtc, s.hardLimitBreach], ["WATCHING", undefined, undefined]);
  assert.deepEqual([s.cLowRunning.price, m.w2CLowRunning.price], [7193, 7193]); // the (ii) C running low steps (closed 10m low)
  assert.ok(["CANDIDATE", "APPROACH", "DEVELOPING"].includes(s.waveEnd.status)); // #662 wave end per its existing rules
  assert.deepEqual([s.cExtending.type, s.cExtending.cLow, s.cExtending.newCLowSoFar, s.cExtending.ownerInvalidation], ["C_EXTENDING", 7209.5, 7193, 7190]);
  // B1: wave 2 never below the wave 1 start -> no live Submicro 2.
  assert.deepEqual([s.status, s.countVoid.reason, s.levels, s.voidedLevels.length, s.next.levels, s.next.notValid, s.expectedNext.active],
    ["SUBMICRO_COUNT_VOID_C_EXTENDING", "W2_BELOW_W1_START", [], 5, [], true, false]);
  assert.equal(s.headline, "SUBMICRO COUNT VOID — MINUTE (ii) C EXTENDING (C low so far 7193.00); owner to set the new Submicro 1 start");
  assert.equal(s.submicroRestart.label, "C extending — Submicro count restarts from the new C low 7193.00 (owner to confirm)");
  assert.deepEqual([s.hardLimit.price, s.killRule.price], [7190, 7190]); // kill line still watched
  assert.match(s.completionRule, /owner to set the new Submicro 1 start$/);
  // B6: Minute headline / wave end.
  assert.equal(m.headline, "MINUTE (ii) C EXTENDING — C low so far 7193.00 (was 7209.50)");
  assert.deepEqual([m.status, m.waveEnd.status, m.waveEnd.lowSoFar], ["C_EXTENDING", "DEVELOPING", 7193]);
  assert.match(m.waveEnd.label, /^\(ii\) C EXTENDING — C low so far 7193\.00 \(was 7209\.50\)/);
  assert.ok(m.levels.every(l => l.provisional && l.measuredFrom === 7209.5 && l.provisionalNote === "provisional — measured from 7209.50"));
  assert.match(m.levelsLabel, /provisional — measured from 7209\.50; C extending, new C low so far 7193\.00/);
  // Engines 3 / 4: not an active LONG Submicro 2.
  const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: CLOSE, bars10m: [], r6: true});
  assert.deepEqual([r.expectation.state, r.expectation.reason, r.expectedSide, r.levels.length], ["CANCELLED", "ENGINE22_SUBMICRO_COUNT_VOID", null, 0]);
  // Not before the bar close.
  assert.equal(sub(view(CLOSE - 1, bars)).cExtending, undefined);
  assert.equal(gate(v, bars, CLOSE).status, "OK");
});

test("Sentinel #690 B1: 14:00Z bar low 7198 close 7200 -> at 15:41Z Submicro count void, Engine 3 reader not an active LONG, gate OK", () => {
  const bars = tape({[D1]: 7209.5, "2026-12-08T14:00:00Z": [7198, 7200]});
  // Before the override the 7209.50 must hold broke on that bar (earlier view unchanged).
  assert.equal(min(view(ms("2026-12-08T14:20:00Z"), bars)).mustHold.status, "BROKEN");
  const v = view(OV, bars), s = sub(v), m = min(v);
  assert.deepEqual([m.mustHold.price, m.mustHold.status, s.status, m.headline], [7190, "WATCHING", "SUBMICRO_COUNT_VOID_C_EXTENDING", "MINUTE (ii) C EXTENDING — C low so far 7198.00 (was 7209.50)"]);
  const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: v}, now: OV, bars10m: [], r6: true});
  assert.notEqual(r.expectation.state, "ACTIVE");
  assert.notEqual(r.expectedSide, "LONG");
  assert.equal(gate(v, bars, OV).status, "OK");
});

test("Sentinel #690 B4: same kill bar, line moved (7209.50 -> 7190.00) = same alert episode (no second alert)", () => {
  const bar = "2026-12-08T16:00:00Z", now = ms(bar) + 120000;
  const k = (line, from) => ({degree: "minute", killKind: "MUST_HOLD", firedLine: line, firedWatchFromUtc: from, killLine: 6982.5, watchFromUtc: "2026-12-07T15:32:00Z",
    killedAtUtc: bar, killBarCloseUtc: bar, killFinal: true});
  const first = countGateEpisodeV1({status: "KILLED", now, killed: [k(7209.5, "2026-12-08T13:12:00Z")]});
  const second = countGateEpisodeV1({status: "KILLED", prev: first.last, now: now + 600000, killed: [k(7190, "2026-12-08T15:41:00Z")]});
  assert.equal(second.alert.id, first.alert.id);
  assert.equal(second.last.episodeId, first.last.episodeId);
  // A different bar is a new episode.
  const other = countGateEpisodeV1({status: "KILLED", prev: first.last, now: now + 600000,
    killed: [{...k(7190, "2026-12-08T15:41:00Z"), killedAtUtc: "2026-12-08T16:10:00Z", killBarCloseUtc: "2026-12-08T16:10:00Z"}]});
  assert.notEqual(other.alert.id, first.alert.id);
});

test("10m close 7189: Minute mustHold BROKEN / Submicro kill fired -> count wrong, owner to recount; the count gate reads KILLED", () => {
  const bars = tape({[D1]: 7209.5, [B]: [7187, 7189]});
  const v = view(CLOSE, bars), m = min(v), s = sub(v);
  assert.deepEqual([m.mustHold.status, m.mustHold.brokenAtUtc, m.mustHold.brokenBar.close, m.status], ["BROKEN", "2026-12-08T16:00:00Z", 7189, "C_NOT_DONE"]);
  assert.equal(m.headline, "MINUTE (ii) C NOT DONE — COUNT WRONG, OWNER TO RECOUNT (10m close 7189.00 below owner invalidation 7190.00) (low so far 7187.00)");
  assert.match(m.waveEnd.label, /\(ii\) C end candidate 7209\.50 failed: 10m close 7189\.00 below the owner invalidation 7190\.00 — count wrong, owner to recount/);
  assert.deepEqual([s.status, s.killRule.firedAtUtc, s.killRule.firedBar.close, s.expectedNext.active], ["W1_BROKEN_PARENT_C_NOT_DONE", "2026-12-08T16:00:00Z", 7189, false]);
  assert.equal(s.headline, "OWNER INVALIDATION 7190.00 BROKEN — Minute (ii) C not done / count wrong, owner to recount (low so far 7187.00)");
  assert.equal(s.cExtending, undefined);
  const g = gate(v, bars, CLOSE);
  assert.equal(g.status, "KILLED");
  assert.deepEqual([deg(g, "minute").state, deg(g, "minute").killKind, deg(g, "minute").firedLine, deg(g, "minute").mustHold.state], ["KILLED", "MUST_HOLD", 7190, "BROKEN"]);
  assert.deepEqual([deg(g, "submicro").state, deg(g, "submicro").firedLine, deg(g, "submicro").killClose], ["KILLED", 7190, 7189]);
  // Not before the close.
  assert.equal(min(view(CLOSE - 1, bars)).mustHold.status, "WATCHING");
});

test("wick 7185 with close 7192: BREACHED_BY_WICK flag only (not broken), gate OK", () => {
  const bars = tape({[D1]: 7209.5, [B]: [7185, 7192]});
  const v = view(CLOSE, bars), m = min(v), s = sub(v);
  // The wick took price below the Submicro 1 start: the Submicro count is void too (C extending), but nothing is broken.
  assert.deepEqual([m.mustHold.status, m.mustHold.wickBreach.low, s.status, s.hardLimitBreach.state, s.killRule.firedAtUtc], ["BREACHED_BY_WICK", 7185, "SUBMICRO_COUNT_VOID_C_EXTENDING", "BREACHED_BY_WICK", undefined]);
  const w = s.flags.find(f => f.type === "HARD_LIMIT_BREACHED_BY_WICK");
  assert.deepEqual([w.line, w.low, w.ownerInvalidation], [7190, 7185, true]);
  assert.match(w.label, /^Owner invalidation 7190\.00 breached by wick: 10m low 7185\.00/);
  assert.equal(m.headline, "MINUTE (ii) C EXTENDING — C low so far 7185.00 (was 7209.50)");
  const g = gate(v, bars, CLOSE);
  assert.deepEqual([g.status, deg(g, "minute").mustHold.state], ["OK", "BREACHED_BY_WICK"]);
});

test("the 7190 close is stored only 60 s after the bar close (#672 rule kept); a revised bar leaves nothing", () => {
  const store = path.join(tmp, "touch-7190.json");
  const bad = tape({[D1]: 7209.5, [B]: [7187, 7189]});
  view(CLOSE + 30000, bad, {storePath: store});
  assert.ok(!fs.readFileSync(store, "utf8").includes('"close":{"barStartUtc":"2026-12-08T15:50:00Z"'));
  const revised = tape({[D1]: 7209.5, [B]: [7187, 7195]});
  assert.equal(min(view(CLOSE + 90000, revised, {storePath: store})).mustHold.status, "BREACHED_BY_WICK");
  fs.rmSync(store, {force: true});
  view(CLOSE + 60000, bad, {storePath: store});
  assert.ok(fs.readFileSync(store, "utf8").includes('"close":{"barStartUtc":"2026-12-08T15:50:00Z"'));
  assert.equal(min(view(ms("2026-12-08T18:00:00Z"), [], {storePath: store})).mustHold.status, "BROKEN");
});

test("Engines 3 / 4 readSubmicroCard: invalidation 7190.00 from 15:41Z, 7209.50 before", () => {
  const read = t => readSubmicroCard({engine22WaveStrategy: {currentWavelength: view(t, tape({[D1]: 7209.5}))}, now: t, bars10m: [], r6: true});
  const before = read(OV - 60000), after = read(OV);
  assert.deepEqual([before.invalidation.price, after.invalidation.price, after.invalidation.when], [7209.5, 7190, "CLOSE_BELOW"]);
  assert.match(after.invalidation.label, /^OWNER INVALIDATION 7190\.00/);
});

test("Engine 6 permission byte-identical with the override", () => {
  const v = view(CLOSE, tape({[D1]: 7209.5, [B]: [7187, 7189]})), b = view(OV - 60000, tape({[D1]: 7209.5}));
  const snap = c => ({strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: c}}}});
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  assert.deepEqual(computeTradePermission({...base, engine22: v, snapshot: snap(v)}), computeTradePermission({...base, engine22: b, snapshot: snap(b)}));
  const setup = {zoneContext: base.zoneContext, engine5: base.engine5};
  for (const strategyId of ["intraday_scalp@10m", "minor_swing@1h"])
    assert.deepEqual(computeEngine6Permission({strategyId, market: {engine22: v, snapshot: snap(v)}, setup}),
      computeEngine6Permission({strategyId, market: {engine22: b, snapshot: snap(b)}, setup}), strategyId);
});

test("count gate (#672, merged) on the 7190 line: close < 7190 KILLED, final only 60 s after the close; revised bar = contradiction -> OK; 7190-7209.50 close and wick -> OK", () => {
  assert.equal(COUNT_GATE_KILL_FINAL_SEC, 60);
  const store = path.join(tmp, "gate-7190.json"), touch = path.join(tmp, "gate-7190-touch.json");
  const run = (t, bars) => applyCountGateV1({currentWavelength: view(t, bars, {storePath: touch}), bars10m: upTo(bars, t), evaluationTimeMs: t,
    storePath: store, nowMs: t, contractGuard: {status: "OK"}});
  const bad = tape({[D1]: 7209.5, [B]: [7187, 7189]});
  // 30 s after the close: KILLED (shown) on both degrees, not final, nothing stored, no alert.
  const g1 = run(CLOSE + 30000, bad);
  assert.deepEqual([g1.status, g1.degreesChecked.filter(d => d.state === "KILLED").map(d => [d.degree, d.firedLine, d.killFinal])],
    ["KILLED", [["minute", 7190, false], ["submicro", 7190, false]]]);
  assert.deepEqual(countGateEvents(g1), []);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(store, "utf8")).kills).length, 0);
  // Contradiction: the card says BROKEN but the gate's own closed bar (same bar, revised close 7195) is not past 7190 -> OK.
  const cards = view(CLOSE + 30000, bad).ownerNov29LowerDegree, revised = tape({[D1]: 7209.5, [B]: [7187, 7195]});
  assert.equal(cards.minute.mustHold.status, "BROKEN");
  const contra = evaluateCountGateV1({cards: {...cards, submicro: null}, contractGuard: {status: "OK"}, bars10m: upTo(revised, CLOSE + 30000), evaluationTimeMs: CLOSE + 30000, stored: {kills: {}}}).gate;
  assert.deepEqual([contra.status, deg(contra, "minute").mustHold.state], ["OK", "HOLDING"]);
  // 90 s later the bar is revised to 7195: OK, no kill stored.
  fs.rmSync(touch, {force: true});
  assert.equal(run(CLOSE + 90000, revised).status, "OK");
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(store, "utf8")).kills).length, 0);
  // Unrevised: final 60 s after the close (stored under the 7190 line), still KILLED later without the bar.
  fs.rmSync(touch, {force: true}); fs.rmSync(store, {force: true});
  const g2 = run(CLOSE + 60000, bad);
  assert.deepEqual([g2.status, deg(g2, "minute").killFinal, deg(g2, "submicro").killFinal], ["KILLED", true, true]);
  assert.deepEqual(Object.values(JSON.parse(fs.readFileSync(store, "utf8")).kills).map(k => [k.degree, k.killLine]).sort(),
    [["minute", 7190], ["submicro", 7190]]);
  const later = ms("2026-12-08T18:00:00Z"), calm = tape({[D1]: 7209.5}).filter(x => x.time * 1000 >= ms("2026-12-08T16:30:00Z"));
  assert.equal(run(later, calm).status, "KILLED");
  // Close 7195 (between the lines) and wick 7185 / close 7192: never killed, also after 60 s.
  for (const [lo, cl] of [[7193, 7195], [7185, 7192]]) {
    fs.rmSync(touch, {force: true}); fs.rmSync(store, {force: true});
    const g = run(CLOSE + 120000, tape({[D1]: 7209.5, [B]: [lo, cl]}));
    assert.deepEqual([g.status, deg(g, "minute").state, deg(g, "submicro").state], ["OK", "OK", "OK"], `${lo}/${cl}`);
  }
});
