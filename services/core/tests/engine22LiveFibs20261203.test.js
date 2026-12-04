// Engine 22 live fibs for Engine 18 (owner-approved 12/03 19:09 AZ): GET /api/v1/engine22/live-fibs, midlineFirst
// pass-through, and the Engine 18 combined-alert check before an INNER2_COMPLETE_PROPOSED push. Synthetic bars only.
// Research only: no buy/sell wording, Engine 6 permission unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {buildLiveFibsV1, LIVE_FIBS_SCHEMA, WAVE_END_POINTS} from "../logic/engine22/readInputs/buildLiveFibsV1.js";
import {createMidlineFirstReader, MIDLINE_FIRST_RULE} from "../logic/engine22/readInputs/readEngine18MidlineFirstV1.js";
import {createWaveReadInputsHandler} from "../logic/engine22/readInputs/waveReadInputsHandlerV1.js";
import {makeLiveFibsRouter} from "../routes/engine22WaveReadInputs.js";
import {zoneFeedFile} from "../logic/engine18/engine18ZoneRead.js";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests, checkE18CombinedV1, findE18CombinedCluster, SKIPPED_E18_COMBINED} from "../logic/engine22/transition/transitionAlertsV1.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-livefibs-"));
const LIVE = loadOwnerAnchors();
const T = 600000, q = v => Math.round(v / 0.25) * 0.25, ms = iso => Date.parse(iso);
function tape(pivots) {
  const [t0, p0] = pivots[0];
  const out = [{time: ms(t0) / 1000, open: p0 + 1, high: p0 + 2, low: p0, close: p0 + 1.5}];
  for (let i = 1; i < pivots.length; i++) {
    const a = ms(pivots[i - 1][0]), p = pivots[i - 1][1], b = ms(pivots[i][0]), v = pivots[i][1], n = (b - a) / T;
    for (let j = 1; j <= n; j++) {
      const x0 = q(p + (v - p) * (j - 1) / n), x1 = j === n ? v : q(p + (v - p) * j / n);
      out.push({time: (a + j * T) / 1000, open: x0, high: Math.max(x0, x1), low: Math.min(x0, x1), close: x1});
    }
  }
  return out;
}
// Same synthetic 12/03 shapes as engine22DegreeRecount20261203.test.js.
const TAPE = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T12:30:00Z", 7334], ["2026-12-03T12:50:00Z", 7315.5], ["2026-12-03T17:50:00Z", 7432.25],
  ["2026-12-03T18:00:00Z", 7432], ["2026-12-03T19:40:00Z", 7394.25], ["2026-12-03T21:30:00Z", 7425], ["2026-12-03T23:30:00Z", 7440], ["2026-12-04T02:00:00Z", 7455]]);
const CTAPE = tape([["2026-12-03T12:10:00Z", 7318], ["2026-12-03T17:50:00Z", 7432.25], ["2026-12-03T18:00:00Z", 7432], ["2026-12-03T19:30:00Z", 7392.75], ["2026-12-03T21:00:00Z", 7422.5],
  ["2026-12-03T21:50:00Z", 7396], ["2026-12-03T22:30:00Z", 7408], ["2026-12-03T23:40:00Z", 7378], ["2026-12-04T00:40:00Z", 7398], ["2026-12-04T01:10:00Z", 7390],
  ["2026-12-04T02:30:00Z", 7412], ["2026-12-04T03:00:00Z", 7404], ["2026-12-04T04:00:00Z", 7418]]);
const upTo = (bars, t) => bars.filter(b => b.time * 1000 + T <= t);
const view = (t, bars = TAPE) => {
  const b = upTo(bars, t), px = b.length ? b[b.length - 1].close : 7390;
  const lower = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: LIVE});
  return applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: lower}, currentPrice: px, bars10m: b, evaluationTimeMs: t}), bars10m: b, evaluationTimeMs: t, ownerAnchors: LIVE});
};
const snapshot = (t, bars = TAPE) => ({ok: true, symbol: "ES", now: new Date(t).toISOString(), emaPosture: {tenMinute: {bars: upTo(bars, t)}},
  strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: view(t, bars)}}}});
const stateAt = (t, bars = TAPE) => extractWaveReadState({snapshot: snapshot(t, bars), ownerAnchors: LIVE});
const NOW = ms("2026-12-03T23:40:00Z");

test("live fibs: shape, roles, one list with C tags merged, kill + hard limit at one price, research-only flags", () => {
  const r = buildLiveFibsV1(stateAt(NOW), {nowMs: NOW + 60000});
  assert.equal(r.status, 200);
  const b = r.body;
  assert.deepEqual([b.schema, b.status, b.asOf, b.contract], [LIVE_FIBS_SCHEMA, "OK", "2026-12-03T23:40:00.000Z", "ESZ6"]);
  assert.deepEqual([b.researchOnly, b.noExecution, b.noPermissionCreated], [true, true, true]);
  assert.deepEqual(b.maps.map(m => [m.id, m.degree, m.wave, m.leg, m.expectedRole]),
    [["MICRO_W5_END_ZONE", "Micro", "W5", null, "RESISTANCE"], ["SUBMICRO_W2_RETRACE", "Submicro", "W2", "C", "SUPPORT"]]);
  for (const m of b.maps) for (const l of m.levels) assert.deepEqual(Object.keys(l), ["ratio", "price", "label", "role", "expectedRole"]);
  const [micro, sub] = b.maps;
  assert.deepEqual(micro.levels.map(l => [l.price, l.role, l.expectedRole, l.label]), [
    [7450.75, "EXTENSION", "RESISTANCE", "0.618"],
    [7532.75, "CAP", "RESISTANCE", "1.0 · cap: W5 below 7532.75"],
    [7315.5, "KILL", "SUPPORT", "kill: 10m close below 7315.50"]]);
  assert.deepEqual(sub.levels.map(l => [l.ratio, l.price, l.role, l.expectedRole, l.label]), [
    [0.236, 7405, "RETRACE", "SUPPORT", "0.236"],
    [0.382, 7388.5, "RETRACE", "SUPPORT", "0.382"],
    [0.5, 7375, "RETRACE", "SUPPORT", "0.5 · C confirms 1.272×A 7372.50"],
    [0.618, 7361.5, "RETRACE", "SUPPORT", "0.618 · C confirms 1.618×A 7359.00"],
    [0.786, 7342.5, "RETRACE", "SUPPORT", "0.786 · C confirms 2.0×A 7344.00"],
    [null, 7318, "KILL", "SUPPORT", "hard limit 7318.00 · kill: 10m close below 7318.00"]]);
  // One list: no price twice in a map; the C targets are never their own levels.
  for (const m of b.maps) assert.equal(new Set(m.levels.map(l => l.price)).size, m.levels.length, m.id);
  for (const c of [7383.25, 7372.5, 7359, 7344]) assert.ok(!sub.levels.some(l => l.price === c), String(c));
  assert.deepEqual(b.structure, {degree: "Submicro", wave: "W2", leg: "C", innerComplete: false, completeProposedAt: null, waveEndLikely: false,
    lastClosed10mClose: 7440, nearestLevel: null, waveEndPoints: WAVE_END_POINTS});
  assert.doesNotMatch(JSON.stringify(b), /\b(buy|sell)\b/i);
});

test("live fibs: only levels in force at asOf (point in time; above-cap / below-W2-low / broken levels left out)", () => {
  // Micro ① x 0.618 7539.00 sits above the ⑤ cap: published on the card, not in force.
  const now = buildLiveFibsV1(stateAt(NOW), {nowMs: NOW}).body;
  assert.ok(!now.maps.some(m => m.levels.some(l => l.price === 7539)));
  // 23:00Z (inside 22:44Z-23:19Z): the Submicro (3) card from (2) 7394.25 as built then; no (2) retracement yet.
  const t = ms("2026-12-03T23:00:00Z"), early = buildLiveFibsV1(stateAt(t), {nowMs: t}).body;
  assert.deepEqual(early.maps.map(m => m.id), ["MICRO_W5_END_ZONE", "SUBMICRO_W3_EXTENSION"]);
  assert.equal(early.maps[1].expectedRole, "RESISTANCE");
  assert.ok(early.maps[1].levels.filter(l => l.role === "EXTENSION").every(l => l.expectedRole === "RESISTANCE"));
  assert.ok(!early.maps.some(m => m.levels.some(l => l.label.includes("C confirms"))));
  // Synthetic: invalid levels are dropped.
  const st = stateAt(NOW), sub = st.fibLevels.submicro;
  const bad = {...st, fibLevels: {...st.fibLevels, submicro: {...sub, levels: sub.levels.map((l, i) => i === 1 ? {...l, status: "BELOW_W2_LOW"} : i === 2 ? {...l, status: "BROKEN"} : l)}}};
  assert.deepEqual(buildLiveFibsV1(bad, {nowMs: NOW}).body.maps[1].levels.map(l => l.ratio), [0.236, 0.618, 0.786, null]);
});

test("live fibs: 503 with a reason when the snapshot is not usable (never stale / empty maps as OK)", async () => {
  const st = stateAt(NOW);
  const cases = [
    [buildLiveFibsV1({status: "UNAVAILABLE", reason: "SNAPSHOT_NOT_READY"}), "SNAPSHOT_NOT_READY"],
    [buildLiveFibsV1(null), "STATE_UNAVAILABLE"],
    [buildLiveFibsV1(st, {stale: "SNAPSHOT_READ_FAILED_SERVING_LAST_GOOD", nowMs: NOW}), "STALE: SNAPSHOT_READ_FAILED_SERVING_LAST_GOOD"],
    [buildLiveFibsV1(st, {nowMs: NOW + 16 * 60000}), "SNAPSHOT_STALE"],
    [buildLiveFibsV1({...st, contract: {...st.contract, contractGuard: {status: "CONTRACT_MISMATCH"}}}, {nowMs: NOW}), "CONTRACT_GUARD_CONTRACT_MISMATCH"],
    [buildLiveFibsV1({...st, fibLevels: {micro: {status: "UNAVAILABLE"}, submicro: {status: "UNAVAILABLE"}}}, {nowMs: NOW}), "NO_PUBLISHED_MAPS"],
  ];
  for (const [r, reason] of cases) {
    assert.equal(r.status, 503, reason);
    assert.deepEqual([r.body.status, r.body.reason, r.body.maps, r.body.structure, r.body.noPermissionCreated], ["UNAVAILABLE", reason, [], null, true]);
  }
  // Handler: missing snapshot file -> 503; bad symbol -> 400; a real snapshot file -> 200 (same cache as wave-read-inputs).
  const missing = createWaveReadInputsHandler({snapshotFile: path.join(tmp, "nope.json"), getEngine18Levels: () => null, getMidlineFirst: async () => undefined});
  assert.deepEqual([(await missing.liveFibs({symbol: "ES"})).status, (await missing.liveFibs({symbol: "ES"})).body.reason], [503, "SNAPSHOT_NOT_READY"]);
  assert.equal((await missing.liveFibs({symbol: "NQ"})).status, 400);
  const file = path.join(tmp, "snap.json");
  fs.writeFileSync(file, JSON.stringify(snapshot(NOW)));
  const h = createWaveReadInputsHandler({snapshotFile: file, getAnchors: () => LIVE, getEngine18Levels: () => null, getMidlineFirst: async () => undefined, now: () => NOW + 60000});
  const ok = await h.liveFibs({});
  assert.deepEqual([ok.status, ok.body.maps.length, ok.body.structure.wave], [200, 2, "W2"]);
  const late = createWaveReadInputsHandler({snapshotFile: file, getAnchors: () => LIVE, getEngine18Levels: () => null, getMidlineFirst: async () => undefined, now: () => NOW + 20 * 60000});
  assert.deepEqual([(await late.liveFibs({})).status, (await late.liveFibs({})).body.reason], [503, "SNAPSHOT_STALE"]);
  // Route: status code and no-store.
  const router = makeLiveFibsRouter(h);
  const res = {headers: {}, set(k, v) { this.headers[k] = v; return this; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }};
  await router.stack[0].route.stack[0].handle({query: {symbol: "ES"}}, res, () => {});
  assert.deepEqual([res.code, res.headers["Cache-Control"], res.body.schema], [200, "no-store", LIVE_FIBS_SCHEMA]);
  const res2 = {...res, headers: {}};
  await makeLiveFibsRouter(missing).stack[0].route.stack[0].handle({query: {}}, res2, () => {});
  assert.equal(res2.code, 503);
});

test("waveEndLikely: true only with innerComplete AND the last closed 10m close within 3.00 pts of a level of the leg", () => {
  // Integration: C end proposed at 03:30Z (closed bars), close 7408.75 is 3.75 from 0.236 7405: innerComplete, not likely.
  const t = ms("2026-12-04T03:30:00Z"), s = buildLiveFibsV1(stateAt(t, CTAPE), {nowMs: t}).body.structure;
  assert.deepEqual([s.innerComplete, s.completeProposedAt, s.waveEndLikely, s.lastClosed10mClose], [true, "2026-12-04T03:30:00.000Z", false, 7408.75]);
  assert.ok(Date.parse(s.completeProposedAt) <= t);
  const before = buildLiveFibsV1(stateAt(t - T, CTAPE), {nowMs: t - T}).body.structure;
  assert.deepEqual([before.innerComplete, before.completeProposedAt, before.waveEndLikely], [false, null, false]);
  // Edges on the proposed state: move only the last closed 10m close.
  const st = stateAt(t, CTAPE);
  const withClose = c => ({...st, bars: {...st.bars, tenMinute: [...st.bars.tenMinute.slice(0, -1), {...st.bars.tenMinute.at(-1), c}]}});
  const at = c => buildLiveFibsV1(withClose(c), {nowMs: t}).body.structure;
  assert.deepEqual([at(7408).waveEndLikely, at(7408).nearestLevel], [true, 7405]); // exactly 3.00
  assert.equal(at(7408.25).waveEndLikely, false); // 3.25
  assert.equal(at(7402).waveEndLikely, true); // 3.00 below
  assert.deepEqual([at(7370).waveEndLikely, at(7370).nearestLevel], [true, 7372.5]); // C tag 1.272×A counts as a level of the leg
  assert.equal(at(7318).waveEndLikely, false); // KILL / LIMIT are not wave-end levels
  // innerComplete false: never likely, even on a level.
  const st0 = stateAt(NOW);
  const on = {...st0, bars: {...st0.bars, tenMinute: [...st0.bars.tenMinute.slice(0, -1), {...st0.bars.tenMinute.at(-1), c: 7375}]}};
  assert.deepEqual([buildLiveFibsV1(on, {nowMs: NOW}).body.structure.innerComplete, buildLiveFibsV1(on, {nowMs: NOW}).body.structure.waveEndLikely], [false, false]);
});

test("midlineFirst: Engine 18 zone-feed field passed through as engine26Zone.midlineFirst, point in time", async () => {
  const feedOf = (asOfMs, above) => ({schema: "engine18.zoneFeedFile.v1", asOfMs, price: 7404,
    midlineFirst: {above: {zoneId: "NEG_7425_7440", midline: above, testedThisSession: false, distancePts: q(above - 7404)},
      below: {zoneId: "NEG_7370_7380", midline: 7375, testedThisSession: true, distancePts: -29}, rule: "engine 18 text"}});
  // Collector: zoneFeedFile carries the worker's midlineFirst into latest.json.
  const resp = {status: "OK", health: {contract: "ESZ6"}, snapshot: {zoneFeed: {schema: "engine18.zoneFeed.v1", asOfMs: NOW, price: 7404, zones: [], events: [], midlineFirst: feedOf(NOW, 7432.75).midlineFirst}}};
  assert.deepEqual(zoneFeedFile(resp).midlineFirst, feedOf(NOW, 7432.75).midlineFirst);
  assert.equal("midlineFirst" in zoneFeedFile({...resp, snapshot: {zoneFeed: {...resp.snapshot.zoneFeed, midlineFirst: undefined}}}), false);
  const dir = fs.mkdtempSync(path.join(tmp, "zf-")), env = {ENGINE18_ZONE_FEED_ENABLED: "YES"};
  const write = f => { fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify(f)); const s = Date.now() / 1000 + Math.random(); fs.utimesSync(path.join(dir, "latest.json"), s, s); };
  const read = createMidlineFirstReader({env, dir});
  assert.deepEqual(await createMidlineFirstReader({env: {}, dir})(NOW), {status: "UNAVAILABLE", reason: "ZONE_FEED_DISABLED"});
  assert.deepEqual(await read(NOW), {status: "UNAVAILABLE", reason: "NO_ZONE_FEED"});
  write(feedOf(NOW - 60000, 7432.75));
  const ok = await read(NOW);
  assert.deepEqual(ok, {status: "OK", source: "ENGINE18_ZONE_FEED", feedAsOf: new Date(NOW - 60000).toISOString(), ageSec: 60, price: 7404,
    above: {zoneId: "NEG_7425_7440", midline: 7432.75, testedThisSession: false, distancePts: 28.75},
    below: {zoneId: "NEG_7370_7380", midline: 7375, testedThisSession: true, distancePts: -29},
    rule: MIDLINE_FIRST_RULE, researchOnly: true, noExecution: true, noPermissionCreated: true});
  // A feed written after the snapshot never leaks in: the reading in force at the snapshot time is used.
  write(feedOf(NOW + 60000, 7450));
  assert.equal((await read(NOW)).above.midline, 7432.75);
  assert.equal((await read(NOW + 90000)).above.midline, 7450);
  assert.deepEqual(await createMidlineFirstReader({env, dir})(NOW), {status: "UNAVAILABLE", reason: "FEED_NEWER_THAN_SNAPSHOT"});
  assert.equal((await read(NOW + 60000 + 151000)).reason, "ZONE_FEED_STALE");
  write({schema: "engine18.zoneFeedFile.v1", asOfMs: NOW - 1000, price: 7404});
  assert.equal((await createMidlineFirstReader({env, dir})(NOW)).reason, "MIDLINE_FIRST_NOT_IN_FEED");
  // Wave-read-inputs: engine26Zone carries midlineFirst; without the option the body is unchanged.
  const st = stateAt(NOW);
  const plain = buildWaveReadInputsResponse(st, {nowMs: NOW + 60000, since: "2026-11-20T00:00:00Z"});
  assert.equal("midlineFirst" in plain.engine26Zone, false);
  const withMf = buildWaveReadInputsResponse(st, {nowMs: NOW + 60000, since: "2026-11-20T00:00:00Z", midlineFirst: ok});
  assert.deepEqual(withMf.engine26Zone, {...plain.engine26Zone, midlineFirst: ok});
  const {engine26Zone: _a, sizeBytes: _s1, ...restA} = plain, {engine26Zone: _b, sizeBytes: _s2, ...restB} = withMf;
  assert.deepEqual(restA, restB);
  // Handler end to end.
  const file = path.join(tmp, "snap-mf.json");
  fs.writeFileSync(file, JSON.stringify(snapshot(NOW)));
  const h = createWaveReadInputsHandler({snapshotFile: file, getAnchors: () => LIVE, getEngine18Levels: () => null, getMidlineFirst: async asOf => (asOf === NOW ? ok : null), now: () => NOW + 60000});
  assert.deepEqual((await h.handle({symbol: "ES"})).body.engine26Zone.midlineFirst, ok);
});

const INNER2 = {id: "micro-w5-inner2-complete@7400.00@2026-12-04T01:00:00.000Z", kind: "INNER_RETRACE", degree: "micro", innerWave: 2,
  status: "INNER2_COMPLETE_PROPOSED", label: "MICRO W5 INNER 2 COMPLETE PROPOSED 7400.00", proposedLow: 7400, measuredLeg: "7318.00 -> 7432.00", nextTargets: [7514]};
const LIVE_T = ms("2026-12-04T01:10:00Z");
const cluster = (over = {}) => ({id: "E18C:7401:1", lo: 7398, hi: 7404, types: ["E18_LINE", "E22_FIB", "OWNER_ZONE", "PROFILE"], ...over});
test("alerts: INNER2_COMPLETE_PROPOSED skipped when Engine 18 has an open alertable cluster at the last close; dedupe kept", async () => {
  resetTransitionAlertsForTests();
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "1"}, sent = [], logs = [], checks = [];
  const statePath = path.join(fs.mkdtempSync(path.join(tmp, "al-")), "alerts.json");
  const run = (over = {}) => dispatchTransitionAlertsV1({ownerTransitions: {innerRetraceEvents: [INNER2]}, env, evaluationTimeMs: LIVE_T, nowMs: LIVE_T, statePath,
    send: async m => { sent.push(m); return {ok: true}; }, log: l => logs.push(l), lastClose: 7401,
    checkE18Combined: async a => { checks.push(a.close); return {combined: true, clusterId: "E18C:7401:1"}; }, ...over});
  const a = await run();
  assert.deepEqual([a.sent, a.skipped], [[], [{id: INNER2.id, reason: SKIPPED_E18_COMBINED, e18ClusterId: "E18C:7401:1"}]]);
  assert.deepEqual([sent.length, checks, logs.length, /SKIPPED_E18_COMBINED/.test(logs[0])], [0, [7401], 1, true]);
  assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).sent[`inner-retrace:${INNER2.id}`].status, SKIPPED_E18_COMBINED);
  // Next runs (memory, then a restart with only the state file / claim marker): never sent later.
  assert.deepEqual((await run()).skipped.map(s => s.reason), [SKIPPED_E18_COMBINED]);
  resetTransitionAlertsForTests();
  assert.deepEqual((await run({checkE18Combined: async () => ({combined: false})})).sent, []);
  assert.equal(sent.length, 0);
});

test("alerts: no cluster, Engine 18 down, timeout or bad answer -> our push is sent (fail open); other events never checked", async () => {
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "1"};
  const fetches = {
    none: async () => ({ok: true, json: async () => ({open: [cluster({lo: 7410, hi: 7416})]})}),
    down: async () => { throw new Error("ECONNREFUSED"); },
    http: async () => ({ok: false, status: 500}),
    slow: () => new Promise(() => {}),
    junk: async () => ({ok: true, json: async () => { throw new Error("bad json"); }}),
  };
  for (const [name, fetchImpl] of Object.entries(fetches)) {
    resetTransitionAlertsForTests();
    const sent = [];
    const out = await dispatchTransitionAlertsV1({ownerTransitions: {innerRetraceEvents: [INNER2]}, env, evaluationTimeMs: LIVE_T, nowMs: LIVE_T, lastClose: 7401,
      send: async m => { sent.push(m); return {ok: true}; }, log: () => {},
      checkE18Combined: a => checkE18CombinedV1({...a, env: {CORE_BASE: "http://127.0.0.1:1"}, fetchImpl, timeoutMs: 50})});
    assert.deepEqual([out.sent, sent.length], [[INNER2.id], 1], name);
    assert.equal(sent[0].title, "Engine 22: Micro W5 inner 2 complete proposed", name);
    assert.equal(Boolean(out.e18FailOpen?.length), name !== "none", name);
  }
  // A transition (not an inner-2 / inner-4 proposal) never asks Engine 18.
  resetTransitionAlertsForTests();
  let asked = 0;
  const tr = {id: "t1", kind: "COUNT", transitionState: "PROPOSED_PENDING_OWNER", degrees: ["micro"], invalidation: {rule: "10m close below 7315.50", barStartAz: "05:00", closePrice: 7310, observedAtUtc: new Date(LIVE_T).toISOString()},
    alternate: {label: "recount", structuralReference: 7315.5}};
  const out = await dispatchTransitionAlertsV1({ownerTransitions: {transitions: [tr], innerRetraceEvents: [{...INNER2, id: "i3", status: "INNER2_RETRACE_ZONE_ACTIVE"}]}, env,
    evaluationTimeMs: LIVE_T, nowMs: LIVE_T, lastClose: 7401, send: async () => ({ok: true}), checkE18Combined: async () => { asked++; return {combined: true}; }});
  assert.deepEqual([out.sent, asked], [["t1", "i3"], 0]);
  // Default checker: URL from CORE_BASE, real cluster rule.
  let url = null;
  const r = await checkE18CombinedV1({close: 7401, env: {CORE_BASE: "http://core"}, fetchImpl: async u => { url = u; return {ok: true, json: async () => ({open: [cluster()]})}; }});
  assert.deepEqual([url, r.combined, r.clusterId], ["http://core/api/v1/engine18/confluence?days=1", true, "E18C:7401:1"]);
  assert.equal((await checkE18CombinedV1({close: null, fetchImpl: async () => { throw new Error("never"); }})).failOpen, true);
});

test("alerts: alertable cluster = >= 4 source types incl. an owner SMZ zone, band contains the last close", () => {
  assert.equal(findE18CombinedCluster({open: [cluster()]}, 7401).id, "E18C:7401:1");
  assert.ok(findE18CombinedCluster({open: [cluster()]}, 7398)); // edge inclusive
  assert.ok(findE18CombinedCluster({open: [cluster()]}, 7404));
  assert.equal(findE18CombinedCluster({open: [cluster()]}, 7404.25), null);
  assert.equal(findE18CombinedCluster({open: [cluster({types: ["E18_LINE", "E22_FIB", "OWNER_ZONE"]})]}, 7401), null);
  assert.equal(findE18CombinedCluster({open: [cluster({types: ["E18_LINE", "E22_FIB", "E22_LEVEL", "PROFILE"]})]}, 7401), null);
  assert.equal(findE18CombinedCluster({open: [], recentResolved: [cluster()]}, 7401), null); // resolved clusters do not count
  assert.equal(findE18CombinedCluster(null, 7401), null);
});

test("Engine 6 permission unchanged with the live-fibs / midline / alert inputs present", () => {
  const v = view(NOW), snap = snapshot(NOW);
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  const before = JSON.stringify([computeTradePermission({...base, engine22: v, snapshot: snap}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: v, snapshot: snap}, setup: {zoneContext: base.zoneContext, engine5: base.engine5}})]);
  buildLiveFibsV1(stateAt(NOW), {nowMs: NOW});
  const after = JSON.stringify([computeTradePermission({...base, engine22: v, snapshot: snap}),
    computeEngine6Permission({strategyId: "intraday_scalp@10m", market: {engine22: v, snapshot: snap}, setup: {zoneContext: base.zoneContext, engine5: base.engine5}})]);
  assert.equal(after, before);
});

test("live fibs: Intermediate W1 map (retracement of the prior correction) is RETRACE / RESISTANCE; structure stays on the lowest active degree", () => {
  const st = stateAt(NOW);
  const inter = {degree: "intermediate", status: "OK", activeWave: "W1", direction: "UP", stage: "W1_UP_DEVELOPING_CANDIDATE",
    levels: [0.5, 0.618].map(r => ({key: `r${r}`, ratio: r, price: q(6899 + 986 * r), status: "WATCH", levelType: "UP_PRIOR_CORRECTION_RETRACEMENT"}))};
  const b = buildLiveFibsV1({...st, fibLevels: {...st.fibLevels, intermediate: inter}}, {nowMs: NOW}).body;
  assert.deepEqual(b.maps[0], {id: "INTERMEDIATE_W1_PRIOR_CORRECTION_RETRACE", degree: "Intermediate", wave: "W1", leg: null, expectedRole: "RESISTANCE",
    levels: [{ratio: 0.5, price: 7392, label: "0.5", role: "RETRACE", expectedRole: "RESISTANCE"}, {ratio: 0.618, price: 7508.25, label: "0.618", role: "RETRACE", expectedRole: "RESISTANCE"}]});
  assert.equal(b.structure.degree, "Submicro");
});

test("alerts: INNER4_COMPLETE_PROPOSED gets the same Engine 18 combined skip (dedupe kept) and fails open", async () => {
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "1"};
  const INNER4 = {...INNER2, id: "micro-w5-inner4-complete@7420.00@2026-12-04T01:00:00.000Z", innerWave: 4, status: "INNER4_COMPLETE_PROPOSED",
    label: "MICRO W5 INNER 4 COMPLETE PROPOSED 7420.00", proposedLow: 7420, nextTargets: []};
  resetTransitionAlertsForTests();
  const sent = [], logs = [];
  const statePath = path.join(fs.mkdtempSync(path.join(tmp, "al4-")), "alerts.json");
  const run = fetchImpl => dispatchTransitionAlertsV1({ownerTransitions: {innerRetraceEvents: [INNER4]}, env, evaluationTimeMs: LIVE_T, nowMs: LIVE_T, statePath, lastClose: 7421,
    send: async m => { sent.push(m); return {ok: true}; }, log: l => logs.push(l),
    checkE18Combined: a => checkE18CombinedV1({...a, env: {CORE_BASE: "http://core"}, fetchImpl, timeoutMs: 50})});
  const hit = async () => ({ok: true, json: async () => ({open: [cluster({id: "E18C:7420:1", lo: 7418, hi: 7424})]})});
  const a = await run(hit);
  assert.deepEqual([a.sent, a.skipped, sent.length], [[], [{id: INNER4.id, reason: SKIPPED_E18_COMBINED, e18ClusterId: "E18C:7420:1"}], 0]);
  assert.match(logs[0], /SKIPPED_E18_COMBINED/);
  resetTransitionAlertsForTests(); // restart: the state file keeps the skip
  assert.deepEqual([(await run(async () => ({ok: true, json: async () => ({open: []})}))).sent, sent.length], [[], 0]);
  // Fail open: Engine 18 down -> ours is sent.
  resetTransitionAlertsForTests();
  const out = await dispatchTransitionAlertsV1({ownerTransitions: {innerRetraceEvents: [INNER4]}, env, evaluationTimeMs: LIVE_T, nowMs: LIVE_T, lastClose: 7421,
    send: async m => { sent.push(m); return {ok: true}; }, log: () => {},
    checkE18Combined: a => checkE18CombinedV1({...a, fetchImpl: async () => { throw new Error("ECONNREFUSED"); }, timeoutMs: 50})});
  assert.deepEqual([out.sent, sent.length, sent[0].title, out.e18FailOpen.length], [[INNER4.id], 1, "Engine 22: Micro W5 inner 4 complete proposed", 1]);
});
