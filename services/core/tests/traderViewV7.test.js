// Trader View — Engine 3 v7 / Engine 4 v8 / Engine 6 v7-gate cards (owner Dec 3 "link up the new panel").
// Synthetic v7 / v8 / gate records on top of the existing Trader View test snapshot. Display only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTraderView } from "../logic/traderView/buildTraderView.js";
import { plainBlockers, blockerWord, midlineHolder, zoneDistances, isEngine3V7Live, BLOCKER_WORDS } from "../logic/traderView/engine3V7Cards.js";
import { evaluateEngine3V7LiveGate } from "../logic/engine6/engine3V7LiveGate.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const input = JSON.parse(fs.readFileSync(path.join(here, "fixtures/traderView/live-2026-11-24T0018Z.input.json"), "utf8"));
const NODE = "intraday_scalp@10m";
const clone = (x) => JSON.parse(JSON.stringify(x));
const NOW = input.nowMs;
const iso = (ms) => new Date(ms).toISOString();

// Synthetic zone 7360.00–7400.00, midline 7380.00.
const ZONE = { low: 7360, high: 7400, midline: 7380, band: 6 };

function v7Record(over = {}) {
  return {
    schema: "engine3.v7", version: "engine3.v7.shadow.v3", ok: true, error: null, evaluatedAt: iso(NOW - 20_000),
    direction: "SHORT", grade: "A", entryOk: "yes", path: "A", subtype: "MIDLINE_HOLD", heldCycles: 3,
    watch: { state: "NONE" }, reason: "Decision: SHORT A path A (midline hold), held 3 cycles; entry OK",
    decidedBy: "Decision", firstTarget: null,
    location: { price: 7384.5, priceSource: "SNAPSHOT_PRICE", priceFeedCheck: "OK", priceFeedMismatch: null, priceInZoneOrBand: true,
      zoneId: "Z1", candidateId: "C1", zone: ZONE, engine26Authorized: true, approachSide: "ABOVE" },
    visit: { active: true, visitId: "V1", bufferSide: "ABOVE", approachSide: "ABOVE" },
    zone: { memory: { "10m|MIDLINE": { price: 7380, tests: 3, defendedBySellers: 3, defendedByBuyers: 0, accepted: 0 } } },
    evidence: { midline: { bias: { side: "SELLERS", direction: "SHORT", tests: 3 }, contested: false, chop5m: false, owner: { LONG: null, SHORT: null } } },
    entry: { blockers: [], stop: 7418.5, ownerRuleEntry: { status: "SECOND_CANDLE_CONFIRMED", entryPrice: 7383.25 }, room: { target: 7340 } },
    engine22: { available: true, wave: "C", phase: "CORRECTION", trendDirection: "DOWN", waveEnd: null },
    warnings: [], priceNotes: [], health: { ok: true },
    ...over,
  };
}
function v8Record(over = {}) {
  return {
    ok: true, health: { ok: true }, evaluatedAt: iso(NOW - 20_000), state: "SELLERS_CONFIRMED", side: "SELLERS", developingSide: null,
    read: "SELLERS_CONFIRMED", readSide: "SELLERS", visitId: "V1",
    bar1: { startMs: Date.parse("2026-11-24T14:40:00Z"), side: "SELLERS", relVol20: 1.62, relVolTod: 1.4, how: "BOTH" },
    bar2: { startMs: Date.parse("2026-11-24T14:45:00Z"), side: "SELLERS", relVol20: 1.31, relVolTod: 1.2, how: "BOTH" },
    named: {}, early: { side: null, fitsWaveEnd: false },
    submicroContext: { available: true, wave: "C", phase: "CORRECTION", waveEndNearZone: true, waveEndPrice: 7398.25, expectedNextSide: "SELLERS" },
    reason: "SELLERS_CONFIRMED: 07:40 AZ SELLERS relVol 1.62× ...", warnings: [],
    ...over,
  };
}
function withV7({ v7 = v7Record(), v8 = v8Record(), blockers = [], approved = false, paperLive = true, gateOnly = false } = {}) {
  const i = clone(input);
  const node = i.snapshot.strategies[NODE];
  node.confluence.context.reaction.engine3V7 = v7;
  node.confluence.context.volume = { ...(node.confluence.context.volume || {}), engine4V8: v8 };
  node.confluence.context.reaction.engine3V7LiveGate = { engine3Source: "v7", approved, direction: v7?.direction ?? null, grade: v7?.grade ?? null, entryOk: v7?.entryOk ?? null, blockers, healthWarnings: [] };
  if (paperLive && !gateOnly) {
    node.permission = { ...node.permission, paper: { engine3Source: "v7", allowed: approved, blockers,
      engine3V7Live: { approved, direction: v7?.direction ?? null, grade: v7?.grade ?? null, entryOk: v7?.entryOk ?? null, heldCycles: v7?.heldCycles ?? null,
        engine4: { confirmed: v8?.side === "SELLERS", side: v8?.side ?? null }, healthWarnings: [], v7Reason: v7?.reason ?? null } } };
  }
  return { snapshot: i.snapshot, meter: i.meter, nowMs: NOW };
}
const noCodes = (v) => {
  // Headline, label and facts carry no internal codes (raw codes only under details).
  const text = [v.label, v.plainEnglish, v.waitingFor, ...(v.facts || []).map((f) => `${f.label} ${f.value}`)].join(" | ");
  assert.doesNotMatch(text, /\b[A-Z0-9]+(?:_[A-Z0-9]+){1,}\b/, text);
};

test("v7 live OFF: Engine 3 / 4 / 6 cards and the checklist are exactly the v5 view", () => {
  const p = { snapshot: clone(input.snapshot), meter: input.meter, nowMs: NOW };
  const base = buildTraderView(p);
  // A v7 shadow record alone (no gate, no paper v7) changes nothing.
  const s = clone(input.snapshot);
  s.strategies[NODE].confluence.context.reaction.engine3V7 = v7Record({ context: { lookedAt: ["1. Submicro W2 DOWN developing"], sources: [{ step: 1, source: "ENGINE22_SUBMICRO", read: true, text: "x" }] } });
  const shadow = buildTraderView({ ...p, snapshot: s });
  const strip = ({ generatedAt, ...rest }) => { void generatedAt; return rest; };
  assert.deepEqual(strip(shadow), strip(base));
  // Since the Engine 4 v8 card change (Trader View, Dec 3: "Engine 4 card shows Engine 4 v8 when published") a v8
  // record DOES change the Engine 4 card and its checklist step, whether or not v7 is live. Everything else is the v5
  // view: the Engine 3 card, the Engine 6 card, the verdict and the other checklist steps.
  s.strategies[NODE].confluence.context.volume.engine4V8 = v8Record();
  const withV8 = buildTraderView({ ...p, snapshot: s });
  assert.equal(withV8.sections.participation.sourcePath, "strategies.intraday_scalp@10m.confluence.context.volume.engine4V8");
  const noE4 = (v) => { const { generatedAt, sections, checklist, pipeline, ...rest } = v; void generatedAt;
    const { participation, ...sec } = sections; void participation;
    return { ...rest, sections: sec, checklist: checklist.filter((c) => c.source !== "Engine 4"), pipeline: pipeline.filter((c) => c.sourceEngine !== "Engine 4") }; };
  assert.deepEqual(noE4(withV8), noE4(base));
  assert.equal(base.engine3Source, "v5");
  assert.equal(base.sections.reaction.sourceEngine, "Engine 3");
  assert.equal(base.checklist[2].label, "Reaction confirms: Engine 3");
  assert.equal(isEngine3V7Live(s.strategies[NODE]), false);
});

test("v7 live ON, SHORT A entry OK + v8 sellers confirmed: cards read v7 / v8, plain words, v5 kept", () => {
  const v = buildTraderView(withV7({ approved: true }));
  assert.equal(v.engine3Source, "v7");
  assert.equal(v.price, 7384.5); // v7's feed-checked price heads the view while v7 is live
  const r = v.sections.reaction;
  assert.equal(r.sourceEngine, "Engine 3 v7");
  assert.equal(r.status, "READY");
  assert.equal(r.label, "SHORT · grade A · entry OK");
  assert.equal(r.plainEnglish, "Sellers hold the midline (3 10m defenses) — SHORT, grade A, entry OK, volume backs it.");
  const f = Object.fromEntries(r.facts.map((x) => [x.label, x.value]));
  assert.equal(f.Price, "7,384.50");
  assert.equal(f.Zone, "7,360.00–7,400.00 · mid 7,380.00");
  assert.equal(f["To midline"], "4.50 pts above");
  assert.equal(f["To zone edge"], "15.50 to top · 24.50 to bottom");
  assert.equal(f.Midline, "Sellers (3 10m defenses)");
  assert.equal(f["Plan (info)"], "Entry 7,383.25 · stop 7,418.50 · 1st target 7,340.00");
  assert.equal(f.Held, "3 cycles");
  assert.equal(f.Path, "Path A — midline hold");
  assert.equal(f.Submicro, "Wave C, correction, trend down");
  noCodes(r);
  // v5 still available behind "Show old Engine 3".
  assert.ok(r.oldEngine3 && r.oldEngine3.label);
  assert.match(r.oldEngine3.note, /no longer used for trades/);
  assert.equal(r.details.bufferSide, "ABOVE");

  const e4 = v.sections.participation;
  assert.equal(e4.sourceEngine, "Engine 4 v8");
  assert.equal(e4.status, "READY");
  assert.equal(e4.label, "Sellers confirmed");
  assert.match(e4.plainEnglish, /1\.6× normal, 1\.3× normal/);
  const f4 = Object.fromEntries(e4.facts.map((x) => [x.label, x.value]));
  assert.equal(f4["Bar 1"], "7:40 am sellers 1.6× normal");
  assert.equal(f4["Bar 2"], "7:45 am sellers 1.3× normal");
  assert.equal(f4["vs Engine 3"], "Matches SHORT");
  assert.equal(f4.Submicro, "Wave C, correction, wave end at this zone (7,398.25), next: sellers");
  noCodes(e4);
  assert.ok(e4.oldEngine4);

  const e6 = v.sections.permission;
  assert.equal(e6.status, "READY");
  assert.equal(e6.plainEnglish, "Paper trade allowed — SHORT. Engine 3 v7 and Engine 4 v8 agree.");
  assert.equal(v.verdict.state, "PAPER_ALLOWED");

  assert.deepEqual(v.checklist.map((c) => c.done), [true, true, true, true]);
  assert.equal(v.checklist[2].label, "Reaction confirms: Engine 3 v7 (SHORT A, entry OK)");
  assert.equal(v.checklist[3].label, "Volume confirms the same side on 2 completed bars: Engine 4 v8 (sellers confirmed)");
  assert.match(v.rightNow.plainEnglish, /Engine 3 v7 \(live\)/);
});

test("Engine 6 gate blockers in plain words, main reason first, no codes on the card", () => {
  const blockers = ["ENGINE4_V8_NOT_CONFIRMED", "ENGINE4_V7_LIVE_NOT_CONFIRMED", "ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND", "ENGINE3_V7_ENTRY_NOT_OK"];
  const v = buildTraderView(withV7({ blockers, v8: v8Record({ state: "WATCHING", side: null, read: "WATCHING", bar1: null, bar2: null }) }));
  const e6 = v.sections.permission;
  assert.equal(e6.status, "BLOCKED");
  assert.equal(e6.label, "Stand down");
  assert.equal(e6.plainEnglish, "Stand down — price not in zone.");
  assert.equal(e6.waitingFor, "Engine 3 entry not OK; Engine 4 not confirmed.");
  noCodes(e6);
  assert.deepEqual(e6.details.blockerCodes, blockers);
  assert.equal(v.verdict.state, "NO_TRADE");
  assert.equal(v.verdict.plainEnglish, "Engine 6 (v7 gate): stand down — price not in zone.");
  assert.equal(v.checklist[3].done, false);
});

test("price feed mismatch / unchecked: Engine 3 card BLOCKED with a plain note; gate says price feed mismatch", () => {
  const v7 = v7Record({ warnings: ["PRICE_FEED_MISMATCH"], location: { ...v7Record().location, priceFeedMismatch: { snapshot: 7755, bars: 7384.5 } } });
  const v = buildTraderView(withV7({ v7, blockers: ["ENGINE4_V8_NOT_CONFIRMED", "ENGINE3_V7_PRICE_FEED_MISMATCH"] }));
  assert.equal(v.sections.reaction.status, "BLOCKED");
  assert.match(v.sections.reaction.plainEnglish, /^Price feed mismatch/);
  assert.match(v.sections.permission.plainEnglish, /price feed mismatch/);
  noCodes(v.sections.reaction);
  const u = buildTraderView(withV7({ v7: v7Record({ priceNotes: ["PRICE_FEED_UNCHECKED"] }), blockers: ["ENGINE3_V7_PRICE_FEED_UNCHECKED"] }));
  assert.match(u.sections.reaction.plainEnglish, /^Price not checked/);
  assert.equal(u.sections.permission.plainEnglish, "Stand down — price not checked (no fresh 1-minute bar).");
});

test("call without entry: main entry blocker in words; siren text shown when no call", () => {
  const v7 = v7Record({ direction: "LONG", grade: "A++", entryOk: "no", subtype: "MIDLINE_10M_BREAK_HELD", path: "B", heldCycles: 1,
    entry: { blockers: [{ code: "HELD_LESS_THAN_2_CYCLES", rule: 12, text: "call not held 2 cycles yet" }], stop: 7341.5, ownerRuleEntry: null, room: {} }, firstTarget: 7400,
    evidence: { midline: { bias: null, owner: { LONG: { side: "BUYERS", source: "HELD_10M_BREAK" }, SHORT: null } } } });
  const v = buildTraderView(withV7({ v7, v8: v8Record({ state: "BUYERS_DEVELOPING", side: null, developingSide: "BUYERS", read: "BUYERS_DEVELOPING", bar2: null,
    bar1: { startMs: Date.parse("2026-11-24T14:40:00Z"), side: "BUYERS", relVol20: 1.4 } }), blockers: ["ENGINE3_V7_ENTRY_NOT_OK"] }));
  const r = v.sections.reaction;
  assert.equal(r.status, "WAITING");
  assert.equal(r.label, "LONG · grade A++ · no entry yet");
  assert.equal(r.plainEnglish, "Buyers own the midline (held 10m break) — LONG, grade A++, no entry yet: call not held 2 cycles yet.");
  const f = Object.fromEntries(r.facts.map((x) => [x.label, x.value]));
  assert.equal(f["Entry OK"], "No — call not held 2 cycles yet");
  assert.equal(f.Path, "Path B — held 10m break of the midline");
  assert.equal(f["Plan (info)"], "Entry — · stop 7,341.50 · 1st target 7,400.00");
  const e4 = v.sections.participation;
  assert.equal(e4.label, "Buyers developing");
  assert.equal(e4.plainEnglish, "Buyers' volume on 1 bar (1.4× normal) — waiting for the next completed 5m bar.");

  const w = v7Record({ direction: "WAIT", grade: "none", entryOk: "no", path: null, heldCycles: 0,
    watch: { state: "SHORT_FORMING", strength: "SIREN", side: "SHORT", level: "MIDLINE", levelPrice: 7378.5, tests: 3, text: "SHORT forming at 7378.5: sellers defended the 10m midline 3x" } });
  const s = buildTraderView(withV7({ v7: w, blockers: ["ENGINE3_V7_NO_DIRECTION"] })).sections.reaction;
  assert.equal(s.label, "No call · SHORT forming");
  assert.equal(s.plainEnglish, "No call yet. Siren: SHORT forming at 7378.5: sellers defended the 10m midline 3x.");
  assert.equal(Object.fromEntries(s.facts.map((x) => [x.label, x.value])).Siren, undefined); // already the headline
});

test("Engine 4 v8 states and named reads in trader words", () => {
  const read = (over) => buildTraderView(withV7({ v8: v8Record(over) })).sections.participation;
  assert.equal(read({ state: "TWO_SIDED", side: null, read: "TWO_SIDED", bar1: null, bar2: null }).label, "Two-sided volume");
  assert.equal(read({ state: "FADED", side: null, read: "FADED", bar1: null, bar2: null }).label, "Volume faded");
  const opp = read({ side: "BUYERS", state: "BUYERS_CONFIRMED", read: "BUYERS_CONFIRMED" });
  assert.equal(opp.status, "READY"); // Engine 4's own GO: never depends on Engine 3
  assert.doesNotMatch(opp.plainEnglish, /Engine 3/);
  assert.equal(Object.fromEntries(opp.facts.map((x) => [x.label, x.value]))["vs Engine 3"], "Against SHORT");
  // Owner Dec 11: the card shows the last bars and how far each side is from Engine 4's GO
  const T = Date.parse("2026-12-11T19:00:00Z");
  const withBars = read({ state: "WATCHING", side: null, read: "WATCHING", bar1: null, bar2: null, recentBars: [
    { startMs: T, side: "SELLERS", relVol: 1.06, qualifies: true, how: "TWO_OF_THREE" },
    { startMs: T + 300000, side: "BUYERS", relVol: 1.45, qualifies: true, how: "TWO_OF_THREE" },
    { startMs: T + 600000, side: null, relVol: 1.08, qualifies: false, how: "CONFLICT" },
    { startMs: T + 900000, side: "SELLERS", relVol: 1.2, qualifies: true, how: "TWO_OF_THREE" }] });
  const f = Object.fromEntries(withBars.facts.map((x) => [x.label, x.value]));
  assert.equal(f["Toward GO"], "Buyers 0/2 · Sellers 1/2");
  assert.match(f["12:10 pm bar"], /^No side · 1\.1× normal \(buyers and sellers tied\) · doesn't count$/);
  assert.match(withBars.waitingFor, /Engine 4 GO = 2 completed 5m bars in a row/);
  assert.match(withBars.waitingFor, /Now: Buyers 0\/2 · Sellers 1\/2/);
  const watching = read({ state: "WATCHING", side: null, read: "WATCHING", bar1: null, bar2: null });
  assert.doesNotMatch(watching.waitingFor, /Engine 3/);
  assert.match(watching.waitingFor, /2 completed 5m bars in a row on one side/);
  const trap = read({ state: "WATCHING", side: null, read: "TRAP_FOR_SELLERS", bar1: null, bar2: null, named: { trap: { side: "SELLERS", text: "TRAP: ..." }, climax: { text: "CLIMAX" } } });
  assert.equal(Object.fromEntries(trap.facts.map((x) => [x.label, x.value])).Read, "Trap → sellers · Climax");
  assert.match(trap.plainEnglish, /Early read: Trap → sellers\./);
  for (const [r, w] of [["ABSORPTION_BUYERS", "Absorption for buyers"], ["NOT_AGAINST_SELLERS", "Not against sellers"]]) {
    assert.equal(Object.fromEntries(read({ state: "WATCHING", side: null, read: r }).facts.map((x) => [x.label, x.value])).Read, w);
  }
  noCodes(trap);
  // v8 missing while live: blocked, plain.
  const miss = buildTraderView(withV7({ v8: null })).sections.participation;
  assert.equal(miss.status, "BLOCKED");
  assert.match(miss.plainEnglish, /no read this cycle/);
});

test("v7 live via the gate alone; v7 record missing while live -> Engine 3 card blocked, never v5", () => {
  const g = buildTraderView(withV7({ gateOnly: true }));
  assert.equal(g.engine3Source, "v7");
  assert.equal(g.sections.reaction.sourceEngine, "Engine 3 v7");
  const m = buildTraderView(withV7({ v7: null }));
  assert.equal(m.sections.reaction.status, "BLOCKED");
  assert.equal(m.sections.reaction.label, "No Engine 3 read");
  assert.ok(m.sections.reaction.oldEngine3);
});

test("Engine 26 card notes a different v7 zone; summary uses the v7 zone", () => {
  const v = buildTraderView(withV7({}));
  const f = Object.fromEntries(v.sections.location.facts.map((x) => [x.label, x.value]));
  assert.equal(f["Engine 3 v7 zone"], "7,360.00–7,400.00");
  assert.match(v.sections.location.plainEnglish, /Engine 3 v7 \(live\) is reading a different zone/);
  assert.deepEqual(v.activeZone, { low: 7360, high: 7400, midline: 7380, source: "Engine 3 v7 (live)" });
  assert.match(v.rightNow.plainEnglish, /^Price is inside the 7,360\.00–7,400\.00 zone \(4\.50 pts above the midline\)\./);
});

test("in a trade, v7 cards still stand down for new entries", () => {
  const p = withV7({ approved: true });
  const trade = { status: "OPEN", accountMode: "PAPER", direction: "SHORT", entry: { price: 7383.25, qty: 2 }, qty: { remainingQty: 2, originalQty: 2 }, openingPlan: { officialStopPrice: 7418.5, officialTargets: [] } };
  const v = buildTraderView({ ...p, openTrade: trade });
  for (const k of ["reaction", "participation", "permission"]) {
    assert.equal(v.sections[k].status, "STAND_DOWN");
    assert.ok(v.sections[k].liveRead);
  }
});

test("helpers: every gate blocker code has words; unknown codes become words; ordering + de-dup", () => {
  const gateCodes = [];
  const g = evaluateEngine3V7LiveGate({ v7: null });
  gateCodes.push(...g.blockers);
  const full = evaluateEngine3V7LiveGate({ v7: { ok: false, direction: "WAIT", warnings: ["NO_AS_OF_PRICE", "PRICE_FEED_MISMATCH"], priceNotes: ["PRICE_FEED_UNCHECKED"], location: {} }, evaluationTimeMs: NOW });
  gateCodes.push(...full.blockers);
  const known = new Set(BLOCKER_WORDS.map(([c]) => c));
  for (const c of gateCodes) assert.ok(known.has(c), `no words for ${c}`);
  assert.equal(blockerWord("SOMETHING_NEW_HERE"), "something new here");
  assert.deepEqual(plainBlockers(["ENGINE4_V7_LIVE_NOT_CONFIRMED", "ENGINE4_V8_NOT_CONFIRMED", "ENGINE3_V7_PRICE_FEED_MISMATCH"]).map((x) => x.text),
    ["price feed mismatch (snapshot price disagrees with the 1-minute bars)", "Engine 4 not confirmed"]);
  assert.equal(midlineHolder({ evidence: { midline: { contested: true } } }).short, "Contested (two-way)");
  assert.equal(zoneDistances(7350, ZONE).edgeText, "10.00 pts below the bottom");
  assert.equal(zoneDistances(null, ZONE), null);
});

test("never throws on junk v7 / v8 / gate shapes", () => {
  for (const junk of [{}, { location: null }, { direction: 5, entry: { blockers: "x" } }, "bad"]) {
    assert.doesNotThrow(() => buildTraderView(withV7({ v7: junk, v8: junk })));
  }
});

// R6 D (owner Dec 3): the Submicro box shows what Engine 3 v7 actually read first (the Engine 22 card summary when
// Engine 22 publishes one, else v7's read-order line 1), never the old normalized "wave B or unknown"; the card carries
// "What Engine 3 looked at" (the 5 read-order lines). Built from a real v7 R5 run on synthetic fixtures.
test("v7 card: Submicro box = what v7 read (summary / read-order line 1 / not read); 'What Engine 3 looked at' = the 5 lines", async () => {
  const F = await import("./engine3V7.fixtures.js");
  const X = await import("./engine3V7R5.fixtures.js");
  const { buildReactionV7 } = await import("../logic/traderView/engine3V7Cards.js");
  const { t0, b1 } = X.dec3Evening({ variant: "midline" });
  const i = (hh) => Math.round((F.az("2026-12-03", hh) - t0) / F.M);
  const o = F.walk({ b1, t0, from: i("20:00"), to: i("20:12"), zone: X.Z5,
    extra: (k, now) => ({ r5Enabled: true, engine22WaveStrategy: X.submicroCard(), engine18Feed: X.engine18Feed(now) }) }).outs.at(-1);
  const section = (x) => ({ ...x, facts: (x.facts || []).filter(Boolean) });
  const submicroOf = (rec) => Object.fromEntries(buildReactionV7({ node: { confluence: { context: { reaction: { engine3V7: rec } } } }, section, nowMs: o.now }).facts.map((x) => [x.label, x.value])).Submicro;
  assert.equal(o.engine22.wave, "B_OR_UNKNOWN", "the old normalized field the box used to show");
  assert.equal(submicroOf(o), o.context.sources[0].text);
  assert.match(submicroOf(o), /^Submicro W2 DOWN developing from W1 7318\.00 -> 7432\.00/);
  const r = buildReactionV7({ node: { confluence: { context: { reaction: { engine3V7: o } } } }, section, nowMs: o.now });
  assert.deepEqual(r.extra.lookedAt, o.context.lookedAt); assert.equal(r.extra.lookedAt.length, 5);
  assert.match(r.extra.lookedAt[0], /^1\. Submicro W2 DOWN/);
  assert.equal(submicroOf({ ...o, engine22: { ...o.engine22, submicroCard: { ...o.engine22.submicroCard, summary: "W2 down developing — 0.786 7,342.5 next" } } }), "W2 down developing — 0.786 7,342.5 next");
  assert.equal(submicroOf({ ...o, context: { ...o.context, sources: [{ ...o.context.sources[0], read: false, reasonIfNot: "SUBMICRO_CARD_NOT_IN_SNAPSHOT" }, ...o.context.sources.slice(1)] } }), "Not read (submicro card not in snapshot)");
  // No context (read order off): the old line, no lookedAt.
  const { context, ...noCtx } = o; void context;
  assert.match(submicroOf(noCtx), /^Wave b_or_unknown|^Wave B_OR_UNKNOWN/i);
  assert.equal("lookedAt" in buildReactionV7({ node: { confluence: { context: { reaction: { engine3V7: noCtx } } } }, section, nowMs: o.now }).extra, false);
});

test("Engine 3 v7 card: Room line shows both rule 17 R values and the room check mode (owner Dec 7); display only", async () => {
  const { buildReactionV7 } = await import("../logic/traderView/engine3V7Cards.js");
  const section = (x) => ({ ...x, facts: (x.facts || []).filter(Boolean) });
  const Z = { low: 7268, high: 7308, midline: 7288 };
  const m2m = (mode) => ({ mode, fromMidline: 7288, toMidline: 7354.25, rewardPts: 66.25, riskPts: 38.25, roomR: 1.732026, wouldBlock: false });
  const rec = (room) => ({ ok: true, direction: "LONG", grade: "A", entryOk: "no", heldCycles: 2, location: { price: 7311.5, zone: Z },
    entry: { blockers: [], stop: 7249.75, room } });
  const card = (r) => buildReactionV7({ node: { confluence: { context: { reaction: { engine3V7: r } } } }, section, nowMs: Date.parse("2026-12-06T23:11:30Z") });
  const fact = (r) => Object.fromEntries(card(r).facts.map((x) => [x.label, x.value])).Room;
  const base = { target: 7354.25, roomR: 0.692308 };
  assert.equal(fact(rec({ ...base, midlineToMidline: m2m("OFF"), rule17Basis: "OFF_NOT_BLOCKING" })), "0.69R from price · 1.73R midline→midline · room check off (zone to zone)");
  assert.equal(fact(rec({ ...base, midlineToMidline: m2m("CURRENT") })), "0.69R from price · 1.73R midline→midline · room check from price");
  assert.equal(fact(rec({ ...base, midlineToMidline: m2m("MIDLINE"), rule17Basis: "MIDLINE_TO_MIDLINE" })), "0.69R from price · 1.73R midline→midline · room check midline to midline");
  assert.equal(card(rec({ ...base, midlineToMidline: m2m("OFF"), rule17Basis: "OFF_NOT_BLOCKING" })).details.room.rule17Basis, "OFF_NOT_BLOCKING");
  // Record from before Engine 3 #671 (no midline block): current-price R only.
  assert.equal(fact(rec(base)), "0.69R from price");
  // No R known, or no call: no Room line.
  assert.equal(fact(rec({ target: null, roomR: null, midlineToMidline: { ...m2m("OFF"), roomR: null } })), undefined);
  assert.equal(card(rec({ target: null, roomR: null })).details.room, undefined);
  assert.equal(fact({ ...rec(base), direction: "WAIT" }), undefined);
});
