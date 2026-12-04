// Engine 3 v7 R5 — READ ORDER + generic level confluence (owner §11, Dec 3 19:49 / 19:54 / 19:55 AZ).
// SYNTHETIC fixtures only (tests/engine3V7R5.fixtures.js); the one Engine 22 builder test uses the owner anchors in the
// repo (no market data). Every scenario runs every minute and at production-like cadences, plus the mirror.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import * as F from "./engine3V7.fixtures.js";
import * as X from "./engine3V7R5.fixtures.js";
import { ENGINE3_V7_CONFIG as C } from "../logic/engine3/v7/engine3V7Config.js";
import { buildEngine3V7, engine3V7ReadOrderEnabled } from "../logic/engine3/v7/runEngine3V7.js";
import { readSubmicroCard } from "../logic/engine3/v7/sourceEngine22.js";
import { readEngine18Liquidity, defenseState } from "../logic/engine3/v7/sourceEngine18.js";
import { READ_ORDER } from "../logic/engine3/v7/context.js";
import { buildConfluence } from "../logic/engine3/v7/confluence.js";
import { zoneGeometry } from "../logic/engine3/v7/location.js";
import { buildOwnerNov29LowerDegreeResearchV1 } from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import { buildEngine4V8 } from "../logic/engine4/v8/runEngine4V8.js";
import { zoneFeedFile } from "../logic/engine18/engine18ZoneRead.js";

const { az, M } = F;
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const between = (outs, a, b) => outs.filter((o) => o.hhmm >= a && o.hhmm <= b);
const tag = (outs) => outs.slice(0, 4).map(F.brief).join(" | ");
const CAD = [{}, { window: 120, step: 3, secs: 30 }, { window: 120, step: 4, secs: 15 }];
const L = (m) => (m ? "SHORT" : "LONG");
const G = zoneGeometry(X.Z5);

function run({ variant = "reclaim", mirror = false, on = true, card = {}, e18 = {}, noCard = false, noE18 = false, config, from = "19:20", to = "20:35", ...rest } = {}) {
  const { t0, b1 } = X.dec3Evening({ variant });
  const i = (hh) => Math.round((az("2026-12-03", hh) - t0) / M);
  const bars = mirror ? F.mirrorBars(b1, X.MID5) : b1;
  const extra = (k, now) => ({ r5Enabled: on, ...(noCard ? {} : { engine22WaveStrategy: X.submicroCard({ mirror, ...card }) }),
    ...(noE18 ? {} : { engine18Feed: X.engine18Feed(now, { mirror, ...e18 }) }) });
  return F.walk({ b1: bars, t0, from: i(from), to: i(to), zone: X.Z5, extra, config, ...rest }).outs;
}

// ------------------------------------------------------------------ the source readers
test("R5 step 1: the Submicro card read from the Engine 22 builder the dashboard uses (12/04 02:44Z = 19:44 AZ) = W2 DOWN developing, W1 7318 -> 7432, levels, invalid below 7318, next W3 UP", () => {
  const t = Date.parse("2026-12-04T02:44:00Z");
  const c = readSubmicroCard({ engine22WaveStrategy: { currentWavelength: { ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({ symbol: "ES", evaluationTimeMs: t }) } }, now: t });
  assert.equal(c.read, true, c.reasonIfNot);
  assert.equal(c.headline, "SUBMICRO W2 DOWN DEVELOPING — W2 LOW NOT ESTABLISHED");
  assert.deepEqual([c.wave, c.direction, c.status, c.corrective], ["W2", "DOWN", "DEVELOPING", true]);
  assert.deepEqual([c.origin.from.price, c.origin.to.price, c.origin.length], [7318, 7432, 114]);
  assert.deepEqual(c.levels.map((l) => [l.ratio, l.price]), [[0.236, 7405], [0.382, 7388.5], [0.5, 7375], [0.618, 7361.5], [0.786, 7342.5]]);
  assert.deepEqual([c.invalidation.price, c.invalidation.when, c.invalidation.timeframe], [7318, "CLOSE_BELOW", "10m"]);
  assert.deepEqual([c.expectedNext.wave, c.expectedNext.direction, c.expectedSide], ["W3", "UP", "LONG"]);
  assert.equal(c.publishedAt, "2026-12-03T23:19:00.000Z"); assert.equal(c.publishTimeKnown, true);
  assert.equal(c.parent.label, "Micro ⑤");
  // The W1 points carry no publish time on the card: published as null, never assumed.
  assert.equal(c.origin.from.publishedAt, null);
});

test("R5 step 1: missing / future / unknown-shape card = 'Submicro not read'; a count Engine 22 marks invalid = expectation cancelled; touches only with a time <= now", () => {
  const now = az("2026-12-03", "19:44");
  for (const [arg, why] of [[null, "ENGINE22_WAVE_STRATEGY_NOT_IN_PROCESS"], [{ currentWavelength: {} }, "SUBMICRO_CARD_NOT_IN_SNAPSHOT"],
    [X.submicroCard({ publish: "2026-12-04T05:00:00Z" }), "SUBMICRO_CARD_FROM_THE_FUTURE"], [X.submicroCard({ wave: "W9" }), "SUBMICRO_CARD_SHAPE_UNKNOWN"]]) {
    const c = readSubmicroCard({ engine22WaveStrategy: arg, now });
    assert.equal(c.read, false); assert.equal(c.reasonIfNot, why); assert.equal(c.text, "Submicro not read");
  }
  const inv = readSubmicroCard({ engine22WaveStrategy: X.submicroCard({ ownerCountStatus: "INVALIDATED_CONFIRMED" }), now });
  assert.equal(inv.expectation.state, "CANCELLED"); assert.equal(inv.expectedSide, null);
  const w = X.submicroCard();
  w.currentWavelength.ownerNov29LowerDegree.submicro.levels[3] = { ...w.currentWavelength.ownerNov29LowerDegree.submicro.levels[3], status: "TOUCHED", touchedAt: new Date(now + 600000).toISOString() };
  assert.equal(readSubmicroCard({ engine22WaveStrategy: w, now }).levels.find((l) => l.ratio === 0.618).touched, false, "a touch after now is not a touch");
  const noPub = readSubmicroCard({ engine22WaveStrategy: X.submicroCard({ publish: null }), now });
  assert.equal(noPub.read, true); assert.equal(noPub.publishTimeKnown, false); assert.equal(noPub.publishedAt, null);
});

test("R5 step 3: Engine 18 liquidity present (mid BIG UNDEFENDED), missing, stale, future, other zone; FAILING / BROKEN votes", () => {
  const now = az("2026-12-03", "19:44");
  const ok = readEngine18Liquidity({ engine18Feed: X.engine18Feed(now), g: G, now });
  assert.equal(ok.read, true); assert.equal(ok.data.zoneSizeClass, "BIG");
  const mid = ok.data.levels.find((l) => l.level === "MIDLINE");
  assert.deepEqual([mid.price, mid.sizeClass, mid.state], [7344.75, "BIG", "UNDEFENDED"]);
  assert.equal(readEngine18Liquidity({ engine18Feed: null, g: G, now }).reasonIfNot, "ENGINE18_ZONE_FEED_NOT_IN_PROCESS");
  const st = readEngine18Liquidity({ engine18Feed: X.engine18Feed(now, { ageMs: C.r5.engine18MaxAgeMs + 1000 }), g: G, now });
  assert.equal(st.read, false); assert.equal(st.reasonIfNot, "ENGINE18_FEED_STALE"); assert.equal(st.text, "Engine 18 not read");
  assert.equal(readEngine18Liquidity({ engine18Feed: X.engine18Feed(now, { ageMs: -5000 }), g: G, now }).reasonIfNot, "ENGINE18_FEED_IN_FUTURE");
  assert.equal(readEngine18Liquidity({ engine18Feed: X.engine18Feed(now, { zone: { low: 7420.25, high: 7445.25, midline: 7432.75 } }), g: G, now }).reasonIfNot, "ZONE_NOT_IN_ENGINE18_FEED");
  assert.equal(defenseState("DEFENDED/DEFENSE_FAILING", ["DEFENSE_FAILING"]), "FAILING");
  assert.equal(defenseState("BROKEN"), "BROKEN"); assert.equal(defenseState("DEFENDED"), "DEFENDED"); assert.equal(defenseState("UNDEFENDED"), "UNDEFENDED");
  assert.equal(defenseState(null, [], "DEFENDED"), "DEFENDED");
});

test("R5 generic confluence: tonight's levels fall out of the one rule (0.618 = zone top; 0.786 = midline = big bids), Submicro side; mirror", () => {
  const now = az("2026-12-03", "19:44");
  for (const mirror of [false, true]) {
    const card = readSubmicroCard({ engine22WaveStrategy: X.submicroCard({ mirror }), now });
    const liq = readEngine18Liquidity({ engine18Feed: X.engine18Feed(now, { mirror }), g: G, now });
    const conf = buildConfluence({ card, g: G, liquidity: liq, price: mirror ? 2 * X.MID5 - 7362 : 7362, bars10m: [], now });
    assert.equal(conf.side, L(mirror)); assert.equal(conf.state, "SIREN");
    const q = conf.clusters.filter((k) => k.qualifies);
    assert.equal(q.length, 2, JSON.stringify(conf.clusters.map((k) => [k.low, k.high, k.sources])));
    assert.deepEqual(q[0].sources, ["ENGINE22_SUBMICRO", "ENGINE26_ZONE"]);
    assert.deepEqual(q[1].sources, ["ENGINE22_SUBMICRO", "ENGINE26_ZONE", "ENGINE18_LIQUIDITY"]);
    assert.equal(conf.text, `${L(mirror)} forming at ${mirror ? 7328 : 7361.5} = 0.618 of W2 = ${mirror ? "zone bottom" : "zone top"}`);
    assert.match(q[1].members.map((x) => x.label).join(" = "), new RegExp(`0.786 of W2 = midline = big ${mirror ? "offers" : "bids"} \\(Engine 18 BIG, undefended\\)`));
    assert.equal(conf.gradeRaise, true);
  }
  // Without Engine 18 the midline still agrees (Submicro + zone); with the Submicro card off there is no side, no siren.
  const card = readSubmicroCard({ engine22WaveStrategy: X.submicroCard(), now });
  const no18 = buildConfluence({ card, g: G, liquidity: { read: false }, price: 7362, now });
  assert.deepEqual(no18.clusters.filter((k) => k.qualifies).map((k) => k.sources.length), [2, 2]);
  assert.equal(buildConfluence({ card: { read: false }, g: G, price: 7362, now }).state, "OFF");
  // Confluence off (needs more sources than exist): no siren.
  const strict = { ...C, r5: { ...C.r5, confluenceMinSources: 4 } };
  assert.equal(buildConfluence({ card, g: G, liquidity: { read: false }, price: 7362, now, config: strict }).reason, "NO_LEVEL_WHERE_SOURCES_AGREE");
});

// ------------------------------------------------------------------ tonight's shape through the whole v7
test("R5 Dec 3 evening (switch ON): siren on at the 0.618 = zone top during the fast drop, LONG on the completed 5m reclaim (path C, A++ with the card's publish time, entry OK); mirror; cadences", () => {
  for (const mirror of [false, true]) for (const cfg of CAD) {
    const outs = run({ mirror, ...cfg });
    const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
    // Read first: every record carries the card and the read order.
    assert.ok(outs.every((o) => o.context?.readOrder?.[0] === "ENGINE22_SUBMICRO" && o.engine22.submicroCard?.wave === "W2"), lbl);
    const siren = between(outs, "19:43", "19:59").filter((o) => o.fibSiren.state === "SIREN");
    assert.ok(siren.length, `${lbl}: ${tag(between(outs, "19:40", "19:50"))}`);
    assert.match(siren[0].fibSiren.text, new RegExp(`^${L(mirror)} forming at ${mirror ? 7328 : 7361.5} = 0.618 of W2 = ${mirror ? "zone bottom" : "zone top"}`));
    assert.match(siren[0].reason, /\[Submicro W2 (DOWN|UP) developing; (LONG|SHORT) forming at/);
    // Engine 22 never calls on its own: no call before the reclaim bar closes (20:05).
    assert.ok(outs.filter((o) => o.now < az("2026-12-03", "20:05")).every((o) => !isCall(o)), `${lbl}: ${tag(outs.filter((o) => isCall(o)))}`);
    const go = outs.find((o) => o.direction === L(mirror));
    assert.ok(go && go.hhmm >= "20:05" && go.hhmm <= (cfg.step === 4 ? "20:13" : cfg.step ? "20:10" : "20:07"), `${lbl}: ${go && F.brief(go)}`);
    assert.equal(go.subtype, "FIB_BAND_RECLAIM", lbl); assert.equal(go.path, "C");
    assert.equal(go.grade, "A++", `${lbl}: ${go.grading?.notes}`);
    assert.equal(go.entryOk, "yes", go.reason);
    assert.equal(go.call.evidenceBarCloseAt, new Date(az("2026-12-03", "20:05")).toISOString(), lbl);
    assert.equal(go.context.confluence.side, L(mirror));
  }
});

test("R5 Dec 3 evening, controls: switch OFF = today's live read (NEUTRAL 'fast impulse', no siren, no LONG before 20:08); card without a publish time = grade A, not A++", () => {
  const off = run({ on: false });
  const at = F.at(off, "19:44");
  assert.equal(at.direction, "NEUTRAL"); assert.match(at.reason, /fast impulse down into the zone is not a reason to call SHORT/);
  assert.equal(at.fibSiren.state, "OFF"); assert.equal(at.context, undefined); assert.equal(at.revision, "R4");
  assert.ok(off.filter((o) => o.hhmm <= "20:08").every((o) => !isCall(o)), tag(off.filter(isCall)));
  for (const mirror of [false, true]) {
    const outs = run({ mirror, card: { publish: null } });
    const go = outs.find((o) => o.direction === L(mirror));
    assert.ok(go && go.subtype === "FIB_BAND_RECLAIM", F.brief(go ?? outs.at(-1)));
    assert.equal(go.grade, "A", go.grading?.notes?.join("; "));
    assert.match(go.context.confluence.gradeNote ?? "", /no publish time/);
    assert.equal(go.engine22.submicroCard.publishTimeKnown, false);
  }
});

test("R5 card missing (switch ON): every record says 'Submicro not read' and the decisions equal the switch-OFF run", () => {
  for (const mirror of [false, true]) for (const cfg of [{}, CAD[1]]) {
    const on = run({ mirror, noCard: true, ...cfg }), off = run({ mirror, noCard: true, on: false, ...cfg });
    assert.equal(on.length, off.length);
    on.forEach((o, i) => {
      const p = off[i];
      assert.match(o.reason, /\[Submicro not read\]$|Submicro not read/);
      assert.equal(o.context.sources[0].read, false); assert.equal(o.context.sources[0].reasonIfNot, "ENGINE22_WAVE_STRATEGY_NOT_IN_PROCESS");
      for (const k of ["direction", "grade", "entryOk", "path", "subtype", "heldCycles", "callAnchor"]) assert.deepEqual(o[k], p[k], `${o.hhmm} ${k}`);
      assert.deepEqual(o.fibSiren.state, "OFF");
    });
  }
});

test("R5 invalidation: a completed 10m close below 7,318 cancels the W2 expectation (siren OFF, COUNT_KILLED), no siren reclaim afterwards; mirror", () => {
  for (const mirror of [false, true]) {
    const outs = run({ variant: "kill", mirror });
    const after = outs.filter((o) => o.now >= az("2026-12-03", "20:00") + 30000);
    assert.ok(after.length && after.every((o) => o.engine22.submicroCard.expectation.state === "CANCELLED" && o.fibSiren.state === "OFF"), tag(after));
    assert.ok(after.every((o) => o.context.confluence.reason === "COUNT_KILLED_10M_CLOSE"));
    assert.ok(after.every((o) => /expectation cancelled/.test(o.reason)));
    assert.ok(!outs.some((o) => o.subtype === "FIB_BAND_RECLAIM"), tag(outs.filter((o) => o.subtype === "FIB_BAND_RECLAIM")));
  }
});

test("R5 midline: after the top band fails, the 0.786 = midline = big bids level is the siren (3 sources); the wick through the midline that closes back above is a LONG; no SHORT in between (switch OFF called a SHORT at 20:12); mirror", () => {
  for (const mirror of [false, true]) for (const cfg of [{}, CAD[1]]) {
    const outs = run({ variant: "midline", mirror, ...cfg });
    const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
    const s = between(outs, "20:00", "20:09").find((o) => o.fibSiren.state === "SIREN");
    assert.ok(s, `${lbl}: ${tag(between(outs, "20:00", "20:09"))}`);
    assert.equal(s.fibSiren.confluences, 3); assert.equal(s.fibSiren.strong, true);
    assert.match(s.fibSiren.text, /0\.786 of W2 = midline = big (bids|offers)/);
    const go = outs.find((o) => o.direction === L(mirror));
    assert.ok(go && go.hhmm <= "20:20", `${lbl}: ${go && F.brief(go)}`);
    assert.ok(between(outs, "20:00", "20:30").every((o) => o.direction !== (mirror ? "LONG" : "SHORT")), `${lbl}: ${tag(between(outs, "20:00", "20:30").filter(isCall))}`);
    assert.ok(outs.some((o) => o.evidence.candidates[L(mirror)].some((c) => c.subtype === "FIB_BAND_RECLAIM" && c.level === "MIDLINE")), lbl);
  }
  const off = run({ variant: "midline", on: false });
  assert.ok(between(off, "20:10", "20:15").some((o) => o.direction === "SHORT"), "the switch-OFF contrast");
});

test("R5 Engine 18 missing / stale (switch ON): 'Engine 18 not read', the midline agrees on 2 sources only; FAILING at the top cancels the expectation there (no siren, no reclaim)", () => {
  for (const [opt, why] of [[{ noE18: true }, "ENGINE18_ZONE_FEED_NOT_IN_PROCESS"], [{ e18: { ageMs: 10 * 60000 } }, "ENGINE18_FEED_STALE"]]) {
    const outs = run({ variant: "midline", ...opt });
    assert.ok(outs.every((o) => o.context.sources[2].read === false && o.context.sources[2].reasonIfNot === why && /Engine 18 not read/.test(o.reason)));
    const s = between(outs, "20:00", "20:09").find((o) => o.fibSiren.state === "SIREN");
    assert.ok(s && s.fibSiren.confluences === 2 && !/big bids/.test(s.fibSiren.text), s && s.fibSiren.text);
  }
  for (const mirror of [false, true]) {
    const outs = run({ mirror, e18: { top: "DEFENDED/DEFENSE_FAILING" } });
    const w = between(outs, "19:43", "20:04");
    assert.ok(w.every((o) => o.fibSiren.state === "OFF" && o.context.confluence.reason === "ENGINE18_DEFENSE_FAILING_AT_THE_LEVEL"), tag(w.filter((o) => o.fibSiren.state !== "OFF")));
    assert.ok(!outs.some((o) => o.subtype === "FIB_BAND_RECLAIM"));
  }
});

test("R5 confluence switched off by config (more sources than exist): no siren, no reclaim call; the record still shows the read order", () => {
  const strict = { ...C, r5: { ...C.r5, confluenceMinSources: 4 } };
  const outs = run({ config: strict });
  assert.ok(outs.every((o) => o.fibSiren.state === "OFF" && o.context.readOrder.length === 5));
  assert.ok(!outs.some((o) => o.subtype === "FIB_BAND_RECLAIM"));
});

// ------------------------------------------------------------------ the structure
test("R5 published context: fixed read order, one shape per source, Engine 4 for the record only", () => {
  const o = F.at(run(), "19:45");
  assert.deepEqual(o.context.readOrder, READ_ORDER);
  assert.deepEqual(o.context.sources.map((s) => s.source), ["ENGINE22_SUBMICRO", "ENGINE26_LOCATION", "ENGINE18_LIQUIDITY", "PRICE_ACTION", "ENGINE4_VOLUME"]);
  for (const s of o.context.sources) for (const k of ["step", "source", "read", "reasonIfNot", "ageMs", "data", "text"]) assert.ok(k in s, `${s.source} ${k}`);
  assert.equal(o.context.sources[4].read, false); assert.equal(o.context.sources[4].usedByDecision, false);
  assert.equal(o.context.sources[0].ageMs, az("2026-12-03", "19:45") + 30000 - Date.parse("2026-12-03T23:19:00Z"));
  assert.equal(o.revision, "R4+R5"); assert.equal(o.context.lookedAt.length, 5);
});

test("R5 switch OFF: no context / card / liquidity fields, revision R4, and the R5 inputs change nothing (in-repo identity; the main-vs-branch replay is in the PR)", () => {
  for (const variant of ["reclaim", "kill", "midline"]) {
    const a = run({ variant, on: false }), b = run({ variant, on: false, noE18: true });
    assert.deepEqual(a.map(({ k, now, hhmm, ...o }) => o), b.map(({ k, now, hhmm, ...o }) => o));
    assert.ok(a.every((o) => o.context === undefined && o.engine22.submicroCard === undefined && o.engine18.liquidity === undefined && o.revision === "R4"));
  }
  assert.equal(C.r5.enabled, false);
  assert.equal(engine3V7ReadOrderEnabled({}), false);
  assert.equal(engine3V7ReadOrderEnabled({ ENGINE3_V7_READ_ORDER_ENABLED: "yes" }), true);
});

test("R5 structure: only context.js and the source readers read other engines (no other v7 file names engine22WaveStrategy / engine18Feed / engine18Record in code)", () => {
  const dir = new URL("../logic/engine3/v7/", import.meta.url);
  const allowed = new Set(["context.js", "sourceEngine22.js", "sourceEngine18.js"]);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js") && !allowed.has(x))) {
    const code = fs.readFileSync(new URL(f, dir), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/engine22WaveStrategy|engine18Feed|engine18Record|engine22Submicro\b|engine22Fib\b/.test(code), `${f} reads another engine directly`);
  }
  const ctx = fs.readFileSync(new URL("context.js", dir), "utf8");
  assert.ok(ctx.indexOf("ENGINE22_SUBMICRO") < ctx.indexOf("ENGINE26_LOCATION") && ctx.indexOf("ENGINE26_LOCATION") < ctx.indexOf("ENGINE18_LIQUIDITY"));
});

test("R5 Engine 4 v8 publishes the same Submicro card as context (switch ON only); Engine 18 collector keeps the Zone Watcher cards", () => {
  const { t0, b1 } = X.dec3Evening();
  const now = az("2026-12-03", "19:45") + 30000;
  const args = { engine26LocationCandidate: F.candidate(X.Z5), engine26ReactionHandoff: F.handoff(), bars1m: b1.filter((b) => b.time * 1000 < now), bars5m: F.to5m(b1).filter((b) => b.time * 1000 < now),
    bars10m: [], evaluationTimeMs: now, engine22WaveStrategy: X.submicroCard() };
  const opts = { env: {}, readArchiveFn: () => null };
  const on = buildEngine4V8({ ...args, r5Enabled: true }, opts).output, off = buildEngine4V8(args, opts).output;
  assert.equal(on.submicroContext.card.read, true); assert.equal(on.submicroContext.card.wave, "W2"); assert.equal(on.submicroContext.card.expectedSide, "LONG");
  assert.equal("card" in off.submicroContext, false);
  const { card, ...rest } = on.submicroContext; assert.deepEqual(rest, off.submicroContext);
  assert.equal(on.side, off.side); assert.equal(on.state, off.state);
  const file = zoneFeedFile({ status: "LIVE", snapshot: { zoneFeed: { schema: "engine18.zoneFeed.v1", asOfMs: t0, zones: [], events: [] },
    zones: { neg: [{ id: "NEG:1", lo: 7325.25, hi: 7364.25, mid: 7344.75, sizeClass: "BIG", edges: { mid: { price: 7344.75, vote: "UNDEFENDED" } } }] } } });
  assert.equal(file.negZones[0].sizeClass, "BIG"); assert.equal(file.negZones[0].edges.mid.vote, "UNDEFENDED");
});
