// Engine 22 point times on the owner lower-degree cards (owner-approved 12/03 21:18 AZ, Engine 3 Lead request).
// Every wave point keeps its bar time (printedAtUtc / atUtc / localTime) and its publish time (publishedAtUtc /
// publishFromUtc); waveEnd CANDIDATE / CONFIRMED; expectedNext; summary; level touchedAtUtc. Synthetic bars only.
// Point in time: a point is shown only from its publish time, and its publish time is the time it first showed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {loadOwnerAnchors, DEFAULT_OWNER_ANCHORS_FILE} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";
import {applyOwnerTransitionsV1} from "../logic/engine22/transition/evaluateOwnerTransitionsV1.js";
import {applyPointPublishTimesV1, decorateCardTimesV1, refreshCardSummariesV1} from "../logic/engine22/wave/applyPointPublishTimesV1.js";
import {computeTradePermission} from "../logic/engine6TradePermission.js";
import {computeEngine6Permission} from "../logic/engine6Permission.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {runReplayArchive} from "../jobs/archiveEsReplaySnapshot.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-pointtimes-"));
const LIVE = loadOwnerAnchors();
const FALLBACK = loadOwnerAnchors({filePath: path.join(tmp, "missing.json")});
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
const TAPE = tape([["2026-12-03T12:10:00.000Z", 7318], ["2026-12-03T12:30:00.000Z", 7334], ["2026-12-03T12:50:00.000Z", 7315.5], ["2026-12-03T17:50:00.000Z", 7432.25],
  ["2026-12-03T18:00:00.000Z", 7432], ["2026-12-03T19:40:00.000Z", 7394.25], ["2026-12-03T21:30:00.000Z", 7425], ["2026-12-03T23:30:00.000Z", 7440], ["2026-12-04T02:00:00.000Z", 7455]]);
const CTAPE = tape([["2026-12-03T12:10:00.000Z", 7318], ["2026-12-03T17:50:00.000Z", 7432.25], ["2026-12-03T18:00:00.000Z", 7432], ["2026-12-03T19:30:00.000Z", 7392.75], ["2026-12-03T21:00:00.000Z", 7422.5],
  ["2026-12-03T21:50:00.000Z", 7396], ["2026-12-03T22:30:00.000Z", 7408], ["2026-12-03T23:40:00.000Z", 7378], ["2026-12-04T00:40:00.000Z", 7398], ["2026-12-04T01:10:00.000Z", 7390],
  ["2026-12-04T02:30:00.000Z", 7412], ["2026-12-04T03:00:00.000Z", 7404], ["2026-12-04T04:00:00.000Z", 7418]]);
const upTo = (bars, t) => bars.filter(b => b.time * 1000 + T <= t);
const raw = (t, bars = TAPE, a = LIVE) => {
  const b = upTo(bars, t), px = b.length ? b[b.length - 1].close : 7390;
  const lower = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: a});
  return applyOwnerTransitionsV1({currentWavelength: applyOwnerPriceTouchesV1({currentWavelength: {symbol: "ES", degrees: {}, currentPrice: px,
    ownerNov29LowerDegree: lower}, currentPrice: px, bars10m: b, evaluationTimeMs: t}), bars10m: b, evaluationTimeMs: t, ownerAnchors: a});
};
const view = (t, bars = TAPE, a = LIVE) => applyPointPublishTimesV1({currentWavelength: raw(t, bars, a), ownerAnchors: a, evaluationTimeMs: t});
const NOW = ms("2026-12-03T23:40:00.000Z");
const NEW_POINT_KEYS = ["printedAtUtc", "atUtc", "localTime", "publishedAtUtc", "publishFromUtc", "publishBasis"];
// Every decorated point on a card: [path, point].
function points(card, prefix = "") {
  const out = [];
  const walk = (o, p) => {
    if (!o || typeof o !== "object") return;
    if (typeof o.price === "number" && "printedAtUtc" in o) out.push([p, o]);
    for (const [k, v] of Object.entries(o)) if (k !== "levels") walk(v, `${p}.${k}`);
  };
  walk(card, prefix);
  return out;
}
// `after` holds every field of `before` with the same value; any extra field is one this layer adds.
const ADDED = new Set(["waveEnd", "expectedNext", "summary", "pointTimes", "touchedAtUtc", "touchedAt", "dependsOnPublishedAtUtc", ...NEW_POINT_KEYS]);
function assertAdditive(after, before, where) {
  if (Array.isArray(before)) {
    assert.ok(Array.isArray(after) && after.length === before.length, where);
    before.forEach((b, i) => assertAdditive(after[i], b, `${where}[${i}]`));
    return;
  }
  if (!before || typeof before !== "object") { assert.deepEqual(after, before, where); return; }
  for (const [k, v] of Object.entries(before)) {
    if (v === undefined) continue;
    assert.ok(k in after, `${where}.${k} missing`);
    assertAdditive(after[k], v, `${where}.${k}`);
  }
  for (const k of Object.keys(after)) if (!(k in before) || before[k] === undefined) assert.ok(ADDED.has(k), `${where}.${k} is not an allowed new field`);
}

test("additive only: removing the new fields gives the card exactly as before (every degree, many times, file and fallback)", () => {
  for (const a of [LIVE, FALLBACK]) for (const iso of ["2026-11-30T12:00:00.000Z", "2026-12-01T20:00:00.000Z", "2026-12-02T20:00:00.000Z", "2026-12-03T05:00:00.000Z",
    "2026-12-03T19:30:00.000Z", "2026-12-03T22:44:00Z", "2026-12-03T23:40:00.000Z", "2026-12-04T03:30:00.000Z"]) {
    for (const bars of [TAPE, CTAPE]) {
      const t = ms(iso), before = raw(t, bars, a), after = view(t, bars, a);
      const b = before.ownerNov29LowerDegree, d = after.ownerNov29LowerDegree;
      assertAdditive(d, b, `${iso}`);
      // Card-level publishFromUtc: unchanged; absent stays absent (Engine 3 readSubmicroCard).
      for (const k of ["micro", "submicro", "minute", "minor"]) if (b[k]) assert.equal("publishFromUtc" in d[k], "publishFromUtc" in b[k], `${iso} ${k}`);
      // The input is not mutated.
      assert.equal(JSON.stringify(before), JSON.stringify(raw(t, bars, a)));
    }
  }
});

test("a point marked later than its bar keeps both times; existing publishFromUtc = publishedAtUtc; unknown stays null", () => {
  const n = view(NOW).ownerNov29LowerDegree, s = n.submicro, m = n.micro;
  // (1) start 7318.00 (bar 05:15 AZ = 12:15Z), published by the owner recount at 22:44Z.
  assert.deepEqual(NEW_POINT_KEYS.map(k => s.w1.low[k]), ["2026-12-03T12:15:00.000Z", "2026-12-03T12:15:00.000Z", "2026-12-03 05:15 AZ", "2026-12-03T22:44:00Z", "2026-12-03T22:44:00Z", "OWNER_DECISION_TIME"]);
  assert.deepEqual([s.w1.high.printedAtUtc, s.w1.high.publishedAtUtc], ["2026-12-03T18:00:00.000Z", "2026-12-03T22:44:00Z"]);
  // A / B (owner 16:19 AZ = 23:19Z): the existing publishFromUtc is the same time.
  for (const p of [s.w2ALow, s.w2BHigh]) assert.equal(p.publishedAtUtc, p.publishFromUtc);
  assert.deepEqual([s.w2ALow.printedAtUtc, s.w2ALow.publishedAtUtc, s.w2BHigh.printedAtUtc], ["2026-12-03T19:30:00.000Z", "2026-12-03T23:19:00Z", "2026-12-03T21:00:00.000Z"]);
  // Wave list: a wave's start is the previous wave's end (same point, same times).
  assert.deepEqual(NEW_POINT_KEYS.map(k => s.waves[1].from[k]), NEW_POINT_KEYS.map(k => s.waves[0].to[k]));
  // Owner leg ends carry the owner publish time; automatic (unconfirmed) pivots: null.
  assert.equal(s.legs.A.end.publishedAtUtc, "2026-12-03T23:19:00Z");
  assert.deepEqual([s.legs.C.inner.a.printedAtUtc, s.legs.C.inner.a.publishedAtUtc, s.legs.C.inner.a.publishBasis], ["2026-12-03T21:10:00.000Z", null, null]);
  assert.equal(s.legs.A.end.publishBasis, "OWNER_DECISION_TIME");
  // Micro ④ 7318 (owner point only) and the Micro W1 points (recount slice).
  assert.deepEqual([m.w4Low.printedAtUtc, m.w4Low.publishedAtUtc, m.w1.low.publishedAtUtc], ["2026-12-03T12:15:00.000Z", "2026-12-03T22:44:00Z", "2026-12-03T22:44:00Z"]);
  // Minute (i) start 6899: date only (no time) -> bar time null, publish time known.
  assert.deepEqual([n.minute.w1.low.printedAtUtc, n.minute.w1.low.localTime, n.minute.w1.low.publishedAtUtc], [null, null, "2026-12-03T22:44:00Z"]);
  // Before the 12/01 owner mapping the 11/29 card points have no publish time in the anchor file: null (never the bar time).
  const old = view(ms("2026-11-30T12:00:00.000Z")).ownerNov29LowerDegree.micro;
  assert.deepEqual([old.w1.low.printedAtUtc, old.w1.low.publishedAtUtc, old.w1.low.publishBasis, "publishFromUtc" in old], ["2026-11-25T14:30:00.000Z", null, null, false]);
  for (const [p, o] of points(old, "micro")) assert.equal(o.publishedAtUtc === o.printedAtUtc && o.printedAtUtc !== null, false, p);
});

// Point-in-time check over a scan: no point is shown with a publish time after the evaluation time, and every point is
// shown at exactly its publish time. A point = degree + price + bar time (+ publish time).
function scanPointInTime(a = LIVE, from = "2026-11-29T21:00:00Z", to = "2026-12-04T04:30:00Z") {
  const seen = new Map();
  const listOf = (d, c) => [...points(c, d), ...(c.waveEnd ? [[`${d}.waveEnd`, {...c.waveEnd, printedAtUtc: c.waveEnd.atUtc}]] : [])];
  const keyOf = (d, o) => `${d}|${o.price}|${o.printedAtUtc}|${o.publishedAtUtc}`;
  for (const bars of [TAPE, CTAPE]) for (let t = ms(from); t <= ms(to); t += T) {
    const cw = view(t, bars, a);
    for (const d of ["micro", "submicro", "minute", "minor"]) {
      const c = cw.ownerNov29LowerDegree?.[d];
      if (!c) continue;
      for (const [p, o] of listOf(d, c)) {
        if (o.publishedAtUtc === null) continue;
        assert.ok(Date.parse(o.publishedAtUtc) <= t, `${p} ${o.price} published ${o.publishedAtUtc} shown at ${new Date(t).toISOString()}`);
        if (!seen.has(keyOf(d, o))) seen.set(keyOf(d, o), {d, pub: Date.parse(o.publishedAtUtc), p, o});
      }
    }
  }
  for (const [key, {d, pub, p}] of seen) {
    const shownAt = [TAPE, CTAPE].some(bars => {
      const c = view(pub, bars, a).ownerNov29LowerDegree?.[d];
      return Boolean(c) && listOf(d, c).some(([, o]) => keyOf(d, o) === key);
    });
    assert.ok(shownAt, `${p} (${key}) not shown at its publish time ${new Date(pub).toISOString()}`);
  }
  return seen;
}
const withAnchor = (role, publishFromUtc, name) => {
  const doc = JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
  for (const x of doc.anchors) if (x.cardRole === role && !x.supersededFromUtc) x.publishFromUtc = publishFromUtc;
  const file = path.join(tmp, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(doc));
  const A = loadOwnerAnchors({filePath: file});
  assert.deepEqual(A.errors, []);
  return A;
};

test("point in time: a point never shows before its publish time, and its publish time is when it first showed", () => {
  assert.ok(scanPointInTime().size > 20);
});

test("publish time of a gated anchor: never earlier than the anchor it needs (B high waits for its A)", () => {
  const doc = JSON.parse(fs.readFileSync(DEFAULT_OWNER_ANCHORS_FILE, "utf8"));
  // Owner marks B at 23:19Z but A only at 23:50Z: B shows from 23:50Z, so its publish time is 23:50Z.
  for (const a of doc.anchors) if (a.cardRole === "submicro.w2.a.low" && !a.supersededFromUtc) a.publishFromUtc = "2026-12-03T23:50:00Z";
  const file = path.join(tmp, "gated.json");
  fs.writeFileSync(file, JSON.stringify(doc));
  const A = loadOwnerAnchors({filePath: file});
  assert.deepEqual(A.errors, []);
  assert.equal(A.publishTimesAt(ms("2026-12-03T23:55:00.000Z"))["submicro.w2.b.high"], "2026-12-03T23:50:00Z");
  assert.equal(A.cardAnchorsAt(ms("2026-12-03T23:40:00.000Z"))["submicro.w2.b.high"], undefined);
  const s = view(ms("2026-12-03T23:55:00.000Z"), TAPE, A).ownerNov29LowerDegree.submicro;
  assert.deepEqual([s.w2BHigh.publishedAtUtc, s.w2ALow.publishedAtUtc], ["2026-12-03T23:50:00Z", "2026-12-03T23:50:00Z"]);
});

test("waveEnd: the active corrective wave only; tonight's Submicro (W2, C in progress) has none", () => {
  const n = view(NOW).ownerNov29LowerDegree;
  assert.equal(n.submicro.waveEnd, null);
  // Impulse card right after the owner marked the preceding correction's end: that end, CONFIRMED.
  assert.deepEqual(n.micro.waveEnd, {wave: "W4", price: 7318, atUtc: "2026-12-03T12:15:00.000Z", status: "CONFIRMED", publishedAtUtc: "2026-12-03T22:44:00Z", publishBasis: "OWNER_DECISION_TIME", scope: "PRECEDING_CORRECTION"});
  assert.deepEqual(n.minute.waveEnd, {wave: "W2", price: 6982.75, atUtc: "2026-11-25T14:30:00.000Z", status: "CONFIRMED", publishedAtUtc: "2026-12-03T22:44:00Z", publishBasis: "OWNER_DECISION_TIME", scope: "PRECEDING_CORRECTION"});
  assert.equal(n.minor.waveEnd, null);
  // completionConfirmed is not changed: the active wave is never owner-complete on its own card.
  for (const d of ["micro", "submicro", "minute", "minor"]) assert.equal(n[d].completionConfirmed === true, false);
  assert.equal(view(ms("2026-12-03T23:00:00Z")).ownerNov29LowerDegree.submicro.w2CompletionConfirmed, true);
});

test("waveEnd: owner A / B anchors never produce a waveEnd (they stay points with their own times)", () => {
  for (const iso of ["2026-12-03T23:19:00Z", "2026-12-03T23:40:00Z", "2026-12-04T02:00:00Z"]) {
    for (const bars of [TAPE, CTAPE]) {
      const s = view(ms(iso), bars).ownerNov29LowerDegree.submicro;
      if (s.correctionEnd?.status === "PROPOSED_NEEDS_OWNER_CONFIRM") continue;
      assert.ok(s.w2ALow && s.w2BHigh, iso);
      assert.equal(s.waveEnd, null, iso);
      assert.equal(s.w2BHigh.publishedAtUtc, "2026-12-03T23:19:00Z");
    }
  }
  // A16-style W4 card with owner A low / B high: still none. Same for a W2 card with only A / B.
  const pt = (price, dateAz, timeAz) => ({price, dateAz, timeAz});
  const w4 = decorateCardTimesV1({degree: "submicro", activeWave: "W4", direction: "DOWN", stage: "W4_DOWN_DEVELOPING", w3High: pt(7428.25, "2026-12-01", "16:40"),
    w4FirstLow: pt(7380.5, "2026-12-02", "02:30"), w4BHigh: pt(7438.25, "2026-12-02", "06:30"), levels: []}, {degree: "submicro"});
  assert.equal(w4.waveEnd, null);
  const w2 = decorateCardTimesV1({degree: "submicro", activeWave: "W2", direction: "DOWN", stage: "W2_DOWN_DEVELOPING_NOT_COMPLETE",
    w1: {low: pt(7318, "2026-12-03", "05:15"), high: pt(7432, "2026-12-03", "11:00")}, w2ALow: pt(7392.75, "2026-12-03", "12:30"), w2BHigh: pt(7422.5, "2026-12-03", "14:00"), levels: []}, {degree: "submicro"});
  assert.equal(w2.waveEnd, null);
});

test("waveEnd: the owner W2-low anchor produces CONFIRMED", () => {
  // 22:44Z-23:19Z: Submicro (2) low 7394.25 marked by the owner (bar 12:40 AZ = 19:40Z, published 22:44Z).
  const s = view(ms("2026-12-03T23:00:00Z")).ownerNov29LowerDegree.submicro;
  assert.equal(s.activeWave, "W3");
  assert.deepEqual(s.waveEnd, {wave: "W2", price: 7394.25, atUtc: "2026-12-03T19:40:00.000Z", status: "CONFIRMED", publishedAtUtc: "2026-12-03T22:44:00Z", publishBasis: "OWNER_DECISION_TIME", scope: "PRECEDING_CORRECTION"});
  // Not before the anchor's publish time: at 22:43Z the card has no such point.
  assert.notEqual(view(ms("2026-12-03T22:43:00Z")).ownerNov29LowerDegree.submicro.waveEnd?.price, 7394.25);
  // A W2 card carrying an owner W2 low (generic shape): CONFIRMED for W2.
  const c = decorateCardTimesV1({degree: "micro", activeWave: "W2", direction: "DOWN", w2Low: {price: 7223.5, dateAz: "2026-11-27", timeAz: "08:00"}, levels: []}, {degree: "micro"});
  assert.deepEqual([c.waveEnd.wave, c.waveEnd.status, c.waveEnd.price, c.waveEnd.atUtc, c.waveEnd.publishedAtUtc], ["W2", "CONFIRMED", 7223.5, "2026-11-27T15:00:00.000Z", null]);
});

test("waveEnd: a proposed correctionEnd produces CANDIDATE with publishedAtUtc = the proposal close (stable)", () => {
  const t = ms("2026-12-04T03:30:00Z"), c = view(t, CTAPE).ownerNov29LowerDegree.submicro;
  assert.equal(c.correctionEnd.status, "PROPOSED_NEEDS_OWNER_CONFIRM");
  assert.equal(c.correctionEnd.reversalTest.observedAtUtc, "2026-12-04T03:30:00.000Z");
  assert.deepEqual(c.waveEnd, {wave: "W2", price: 7378, atUtc: "2026-12-03T23:40:00.000Z", status: "CANDIDATE", publishedAtUtc: "2026-12-04T03:30:00.000Z", publishBasis: "ENGINE_CONFIRMATION_TIME", scope: "ACTIVE_WAVE"});
  assert.deepEqual(view(t + 3 * T, CTAPE).ownerNov29LowerDegree.submicro.waveEnd, c.waveEnd);
  assert.equal(view(t - T, CTAPE).ownerNov29LowerDegree.submicro.waveEnd, null);
});

test("levels: touchedAtUtc = start of the first completed 10m bar that touched it (closed-bar evidence only)", () => {
  const s = view(NOW).ownerNov29LowerDegree.submicro;
  assert.deepEqual(s.levels.map(l => [l.ratio, l.touchedAtUtc, l.touchedAt]),
    [[0.236, "2026-12-03T19:20:00.000Z", "2026-12-03T19:20:00.000Z"], [0.382, null, null], [0.5, null, null], [0.618, null, null], [0.786, null, null]]);
  // The bar is closed by the evaluation time; a later bar never changes the first touch.
  for (const l of s.levels.filter(x => x.touchedAtUtc)) assert.ok(Date.parse(l.touchedAtUtc) + T <= NOW);
  assert.equal(view(NOW + 6 * T).ownerNov29LowerDegree.submicro.levels[0].touchedAtUtc, "2026-12-03T19:20:00.000Z");
  // Live-quote or owner-seeded touches are not closed-bar touches.
  const card = {degree: "submicro", activeWave: "W2", direction: "DOWN", levels: [
    {ratio: 0.5, price: 7375, status: "TOUCHED", touchedAt: "2026-12-03T23:41:12.000Z", touchEvidenceType: "ES_CURRENT_PRICE"},
    {ratio: 0.618, price: 7361.5, status: "TOUCHED", touchedAt: "2026-12-03T23:30:00.000Z", touchEvidenceType: "ES_10M_COMPLETED_OHLC"},
    {ratio: 0.786, price: 7342.5, status: "WATCH"}]};
  const d = decorateCardTimesV1(card, {degree: "submicro"});
  assert.deepEqual(d.levels.map(l => [l.touchedAtUtc, l.touchedAt]), [[null, "2026-12-03T23:41:12.000Z"], ["2026-12-03T23:30:00.000Z", "2026-12-03T23:30:00.000Z"], [null, null]]);
});

test("expectedNext and summary", () => {
  const n = view(NOW).ownerNov29LowerDegree;
  assert.deepEqual(n.submicro.expectedNext, {wave: "W3", direction: "UP", after: "W2 COMPLETE"});
  assert.equal(n.submicro.summary, "W2 DOWN developing · at 0.236 7405.00 · invalid below 7318.00 · next W3 UP");
  assert.deepEqual(n.micro.expectedNext, {wave: "W4", degree: "minute", direction: "DOWN", after: "W5 COMPLETE"});
  assert.equal(n.micro.summary, "W5 UP developing · next level 0.618 7450.75 · invalid below 7315.50 · next Minute W4 DOWN");
  assert.equal(n.minute.summary, "W3 UP developing · invalid below 6899.00 · next W4 DOWN");
  assert.equal(n.minor.summary, "W1 UP developing · invalid below 6899.00 · next W2 DOWN");
  const c = view(ms("2026-12-04T03:30:00.000Z"), CTAPE).ownerNov29LowerDegree.submicro;
  assert.equal(c.summary, "W2 DOWN developing · at 0.382 7388.50 · end proposed 7378.00 · invalid below 7318.00 · next W3 UP");
  for (const d of ["micro", "submicro", "minute", "minor"]) assert.doesNotMatch(n[d].summary, /\b(buy|sell)\b/i);
});

test("history: the Engine 12 Replay archive keeps the new fields unchanged", () => {
  const cw = view(NOW);
  const src = {ok: true, schema: "strategy.snapshot.test.v1", generatedAtUtc: "2026-08-28T17:30:00.000Z", snapshotTime: "2026-08-28T17:30:00.000Z", symbol: "ES",
    strategies: {"intraday_scalp@10m": {strategyId: "intraday_scalp@10m", engine22WaveStrategy: {currentWavelength: cw}}}};
  const root = fs.mkdtempSync(path.join(tmp, "replay-"));
  const sourceFile = path.join(root, "strategy-snapshot-es.json"), replayRoot = path.join(root, "replay", "es");
  fs.writeFileSync(sourceFile, JSON.stringify(src));
  const r = runReplayArchive({now: new Date("2026-08-28T17:30:00.000Z"), sourceFile, replayRoot, markerIndexFile: path.join(replayRoot, "markers", "m.jsonl")});
  assert.equal(r.replayWritten, true);
  const saved = JSON.parse(fs.readFileSync(r.file, "utf8")).strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength.ownerNov29LowerDegree;
  assert.deepEqual(saved, JSON.parse(JSON.stringify(cw.ownerNov29LowerDegree)));
  assert.equal(saved.submicro.w1.low.publishedAtUtc, "2026-12-03T22:44:00Z");
});

test("Engine 6 permission and advisory unchanged by the new fields", () => {
  const base = {engine5: {total: 72}, marketMeter: {eod: {risk: "MIXED", psi: 50, state: "NEUTRAL"}, h4: {state: "EXPANDING"}, h1: {state: "NEUTRAL"}},
    zoneContext: {zoneType: "NEGOTIATED", withinZone: true, flags: {}}, intent: {action: "NEW_ENTRY"}, strategyType: "SCALP"};
  for (const iso of ["2026-12-02T20:00:00.000Z", "2026-12-03T23:40:00.000Z", "2026-12-04T03:30:00.000Z"]) {
    const t = ms(iso);
    const run = v => {
      const snap = {ok: true, symbol: "ES", now: iso, strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: v}}}};
      return JSON.stringify([computeTradePermission({...base, engine22: v, snapshot: snap}),
        ["intraday_scalp@10m", "minor_swing@1h"].map(s => computeEngine6Permission({strategyId: s, market: {engine22: v, snapshot: snap}, setup: {zoneContext: base.zoneContext, engine5: base.engine5}})),
        buildEngine6AdvisoryContext({snapshot: snap})]);
    };
    assert.equal(run(view(t, CTAPE)), run(raw(t, CTAPE)), iso);
  }
});

test("publishBasis: owner decision time for owner points, engine confirmation time for automatic pivots and CANDIDATE, null when unknown", () => {
  const t = ms("2026-12-04T04:10:00Z"), s = view(t, CTAPE).ownerNov29LowerDegree.submicro;
  for (const p of [s.w1.low, s.w1.high, s.w2ALow, s.w2BHigh, s.legs.B.end, s.legs.C.start]) assert.equal(p.publishBasis, "OWNER_DECISION_TIME");
  const auto = points(s.legs.C, "C").filter(([, o]) => o.confirmed === true);
  assert.ok(auto.length >= 3);
  for (const [p, o] of auto) assert.deepEqual([p, o.publishBasis], [p, "ENGINE_CONFIRMATION_TIME"]);
  for (const [p, o] of points(s, "s").filter(([, o]) => o.publishedAtUtc === null)) assert.equal(o.publishBasis, null, p);
  assert.deepEqual([s.waveEnd.status, s.waveEnd.publishBasis, s.waveEnd.scope], ["CANDIDATE", "ENGINE_CONFIRMATION_TIME", "ACTIVE_WAVE"]);
});

test("auto pivots and CANDIDATE never before the owner points their leg depends on (Sentinel: owner B published 01:00Z)", () => {
  // The owner B high published at 01:00Z next day: C (and its inner pivots, confirmed earlier by Engine 22) shows only from then.
  const A = withAnchor("submicro.w2.b.high", "2026-12-04T01:00:00Z", "b-0100");
  const t = ms("2026-12-04T04:10:00Z"), s = view(t, CTAPE, A).ownerNov29LowerDegree.submicro;
  assert.equal(s.w2BHigh.publishedAtUtc, "2026-12-04T01:00:00Z");
  assert.equal(s.legs.C.dependsOnPublishedAtUtc, "2026-12-04T01:00:00Z");
  const auto = points(s.legs.C, "C").filter(([, o]) => o.confirmed === true);
  assert.ok(auto.some(([, o]) => Date.parse(o.confirmedAtUtc) < ms("2026-12-04T01:00:00Z")), "a pivot confirmed before B was published");
  for (const [p, o] of auto) assert.ok(Date.parse(o.publishedAtUtc) >= ms("2026-12-04T01:00:00Z"), `${p} ${o.publishedAtUtc}`);
  // Before 01:00Z the card has no B, so no C leg pivots.
  assert.equal(view(ms("2026-12-04T00:50:00Z"), CTAPE, A).ownerNov29LowerDegree.submicro.w2BHigh, null);
  scanPointInTime(A, "2026-12-03T22:00:00Z", "2026-12-04T04:30:00Z");
  // CANDIDATE: the reversal test met at 03:30Z, but B published at 03:45Z -> the candidate's publish time is 03:45Z.
  const B = withAnchor("submicro.w2.b.high", "2026-12-04T03:45:00Z", "b-0345");
  const c = view(ms("2026-12-04T04:10:00Z"), CTAPE, B).ownerNov29LowerDegree.submicro;
  assert.equal(c.correctionEnd.reversalTest.observedAtUtc, "2026-12-04T03:30:00.000Z");
  assert.deepEqual([c.waveEnd.status, c.waveEnd.publishedAtUtc, c.waveEnd.publishBasis], ["CANDIDATE", "2026-12-04T03:45:00Z", "ENGINE_CONFIRMATION_TIME"]);
});

test("W5 CANDIDATE: inner 5 end proposed; publish time = confirmation time, never before the W5 start (owner W4 low)", () => {
  const owner = {cardAnchorsAt: () => ({"submicro.w4.low": {price: 7376, dateAz: "2026-12-02", timeAz: "20:40"}}),
    publishTimesAt: () => ({"submicro.w4.low": "2026-12-03T03:49:00Z"})};
  const card = (w5ConfirmedAt) => ({degree: "submicro", activeWave: "W5", direction: "UP", stage: "W5_UP_DEVELOPING", publishFromUtc: "2026-12-03T03:49:00Z",
    w4Low: {price: 7376, dateAz: "2026-12-02", timeAz: "20:40"}, levels: [],
    innerWaves: {status: "COMPLETE", waves: [
      {wave: 1, price: 7400, barStartUtc: "2026-12-03T04:00:00.000Z", confirmed: true, confirmedAtUtc: "2026-12-03T04:30:00.000Z"},
      {wave: 5, price: 7440, barStartUtc: "2026-12-03T09:00:00.000Z", confirmed: true, confirmedAtUtc: w5ConfirmedAt}]},
    w5End: {status: "PROPOSED_NEEDS_OWNER_CONFIRM", proposedEnd: 7440}});
  const d = decorateCardTimesV1(card("2026-12-03T09:40:00.000Z"), {degree: "submicro", ownerAnchors: owner, evaluationTimeMs: ms("2026-12-03T10:00:00Z")});
  assert.deepEqual(d.waveEnd, {wave: "W5", price: 7440, atUtc: "2026-12-03T09:00:00.000Z", status: "CANDIDATE", publishedAtUtc: "2026-12-03T09:40:00.000Z",
    publishBasis: "ENGINE_CONFIRMATION_TIME", scope: "ACTIVE_WAVE"});
  assert.deepEqual([d.w4Low.publishBasis, d.innerWaves.dependsOnPublishedAtUtc], ["OWNER_DECISION_TIME", "2026-12-03T03:49:00Z"]);
  // A pivot confirmed before the W4 low was published is floored to it (and so is the candidate).
  const e = decorateCardTimesV1(card("2026-12-03T03:00:00.000Z"), {degree: "submicro", ownerAnchors: owner, evaluationTimeMs: ms("2026-12-03T10:00:00Z")});
  assert.deepEqual([e.innerWaves.waves[1].publishedAtUtc, e.waveEnd.publishedAtUtc], ["2026-12-03T03:49:00Z", "2026-12-03T03:49:00Z"]);
  // Not proposed: the preceding correction (owner W4 low), scope PRECEDING_CORRECTION.
  const f = decorateCardTimesV1({...card("2026-12-03T09:40:00.000Z"), w5End: {status: "NOT_MET"}}, {degree: "submicro", ownerAnchors: owner, evaluationTimeMs: ms("2026-12-03T10:00:00Z")});
  assert.deepEqual([f.waveEnd.wave, f.waveEnd.status, f.waveEnd.scope, f.waveEnd.publishedAtUtc], ["W4", "CONFIRMED", "PRECEDING_CORRECTION", "2026-12-03T03:49:00Z"]);
});

test("summary uses display prices after the contract display switch (translated cards); before it, the original prices", () => {
  const cw = view(NOW);
  const s = cw.ownerNov29LowerDegree.submicro;
  const translated = JSON.parse(JSON.stringify(s));
  const tr = o => { if (Array.isArray(o)) return o.forEach(tr); if (!o || typeof o !== "object") return; for (const v of Object.values(o)) tr(v); if (typeof o.price === "number") o.displayPrice = o.price + 60; };
  tr(translated);
  translated.contractRoll = {status: "TRANSLATED", displayScalars: {structuralReference: 7378}};
  const out = refreshCardSummariesV1({...cw, ownerNov29LowerDegree: {...cw.ownerNov29LowerDegree, submicro: translated}});
  assert.equal(out.ownerNov29LowerDegree.submicro.summary, "W2 DOWN developing · at 0.236 7465.00 · invalid below 7378.00 · next W3 UP");
  // Not translated (before the switch, or coefficient pending): same object back.
  assert.equal(refreshCardSummariesV1(cw), cw);
  const pending = {...cw, ownerNov29LowerDegree: {...cw.ownerNov29LowerDegree, submicro: {...s, contractRoll: {status: "NOT_TRANSLATED_COEFFICIENT_PENDING_OWNER"}}}};
  assert.equal(refreshCardSummariesV1(pending), pending);
});
