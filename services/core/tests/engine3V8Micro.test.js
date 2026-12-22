// Engine 3 v8 AI caller — the Micro card next to the Submicro card (owner Dec 22 08:05). Synthetic cards only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readMicroCard, microLines } from "../logic/engine3/v8/ai/microCard.js";
import { runEngine3V8Cycle } from "../logic/engine3/v8/runEngine3V8.js";
import { buildUserText } from "../logic/engine3/v8/ai/prompt.js";
import { nextUserText } from "../logic/engine3/v8/ai/next/prompt.js";

const NOW = Date.UTC(2026, 11, 22, 15, 0), PUB = "2026-12-22T14:00:00Z";
const card = (degree, over = {}) => ({ degree, activeWave: "A", direction: "DOWN", publishFromUtc: PUB, readerInvalidation: { price: 1000, type: "CLOSE_ABOVE", label: "x" },
  levels: [{ key: "r236", ratio: 0.236, price: 950, status: "WATCH" }, { key: "r382", ratio: 0.382, price: 900, status: "WATCH" }, { key: "r1000", ratio: 1, price: 700, status: "WATCH", displayOnly: true }], ...over });
const strat = (micro, submicro = card("submicro", { levels: [{ key: "a", ratio: 1, price: 960, status: "WATCH" }] })) => ({ currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", micro, submicro } } });
const read = (micro, now = NOW, bars10m = []) => readMicroCard({ engine22WaveStrategy: strat(micro), now, bars10m });
const rec = (micro, sub = { wave: "A", direction: "DOWN", levels: [] }, price = 975) => ({ asOf: "t", zone: { low: 960, high: 1000, midline: 980 }, allowedCalls: ["WAIT"], cage: { locks: [], aiExceptionCalls: [] }, facts: { price, engine22: { countKilled: false, submicro: sub, micro } } });

test("the Micro card is read through the shared reader: levels, touches, the wrong line; the hard-limit row is not a target", () => {
  const m = read(card("micro", { levels: [{ key: "r236", ratio: 0.236, price: 950, status: "TOUCHED", touchedAt: "2026-12-22T14:30:00Z" }, { key: "r382", ratio: 0.382, price: 900, status: "WATCH" }, { key: "r1000", ratio: 1, price: 700, status: "WATCH", displayOnly: true }] }));
  assert.deepEqual([m.read, m.wave, m.direction, m.broken, m.invalidation], [true, "A", "DOWN", false, { price: 1000, when: "CLOSE_ABOVE" }]);
  assert.deepEqual(m.levels.map((l) => [l.price, l.touched]), [[950, true], [900, false]]);
  const t = microLines(rec(m)).join(" ");
  assert.match(t, /A DOWN\. Levels hit: 950\.00 \(0\.236\)\. Levels not hit: 900\.00 \(0\.382\)\. Wrong on a 10m close above 1000\.00\./);
  assert.match(t, /Next Micro level: 900\.00, 75\.00 pts below price/);
});

test("fails closed: no card, another degree in its place, from the future, a neutral card, an untranslated contract", () => {
  assert.equal(read(undefined).read, false);
  assert.equal(read(card("minute")).read, false, "only a Micro card");
  assert.equal(read(card("micro", { publishFromUtc: "2026-12-22T16:00:00Z" })).reason, "MICRO_CARD_FROM_THE_FUTURE");
  assert.equal(read(card("micro", { activeWave: null })).read, false);
  assert.equal(read(card("micro", { contractRoll: { barContract: "ESH7", anchorContract: "ESZ6", status: "NO" } })).read, false);
  assert.match(microLines(rec({ read: false }))[0], /no live Micro count\. Use the Submicro card alone/);
  assert.match(microLines(rec(undefined))[0], /no live Micro count/);
});

test("a broken Micro count is said to be broken and gives no levels", () => {
  const s = Date.parse("2026-12-22T14:10:00Z"), bar = { startMs: s, closeTimeMs: s + 600000, open: 990, high: 1010, low: 990, close: 1005 };
  const m = read(card("micro"), NOW, [bar]);
  assert.equal(m.broken, true);
  const t = microLines(rec(m)).join(" ");
  assert.match(t, /the count is dead, Brian has to recount\. Do not use it/);
  assert.doesNotMatch(t, /950|900/);
});

test("a dead Micro count is never shown as alive: Engine 22's marks and the hard limit on 10m closes, with their times", () => {
  const dead = (over, bars = []) => read(card("micro", over), NOW, bars).broken;
  assert.equal(dead({}), false);
  assert.equal(dead({ countDead: { closeUtc: "2026-12-22T14:50:00Z" } }), true);
  assert.equal(dead({ countDead: { closeUtc: "2026-12-22T15:50:00Z" } }), false, "marked later: not known yet");
  assert.equal(dead({ status: "COUNT_DEAD" }), true);
  assert.equal(dead({ status: "COUNT_VOID: x" }), true);
  for (const k of ["invalidation", "mustHold", "hardLimit", "hardFloor"]) assert.equal(dead({ [k]: { price: 1000, status: "BROKEN" } }), true, k);
  const s = Date.parse("2026-12-22T14:10:00Z"), bar = (close, t = s) => ({ startMs: t, closeTimeMs: t + 600000, open: 750, high: 760, low: 690, close });
  const hardLimit = { price: 700, type: "CLOSE_BELOW", status: "WATCHING" };
  assert.equal(dead({ hardLimit }, [bar(695)]), true);
  assert.equal(dead({ hardLimit }, [bar(705)]), false, "a wick is not a close");
  assert.equal(dead({ hardLimit }, [bar(695, s - 3600e3)]), false, "before the count was set");
  // rolled card: the hard limit is compared in the bars' own contract
  const roll = { status: "TRANSLATED", coefficientStatus: "OWNER_APPROVED", fromContract: "ESZ6", toContract: "ESH7", barContract: "ESH7", anchorContract: "ESZ6", coefficient: 50 };
  const lv = [{ key: "r236", ratio: 0.236, price: 900, displayPrice: 950, status: "WATCH" }], ri = { price: 950, displayPrice: 1000, type: "CLOSE_ABOVE" };
  const rolled = (close) => read(card("micro", { contractRoll: roll, levels: lv, readerInvalidation: ri, hardLimit: { price: 650, displayPrice: 700, type: "CLOSE_BELOW", status: "WATCHING" } }), NOW, [bar(close)]);
  assert.deepEqual([rolled(720).read, rolled(720).broken, rolled(695).broken], [true, false, true]);
});

test("a complete Micro wave: no old levels, and the Submicro wave may already go the way of the next one", () => {
  const m = read(card("micro", { completionConfirmed: true }));
  assert.equal(m.complete, true);
  const t = microLines(rec(m, { wave: "A", direction: "UP" })).join(" ");
  assert.match(t, /A DOWN is complete\. Next: B UP, no Micro levels for it yet\. Submicro A UP goes the way of that next Micro wave/);
  assert.doesNotMatch(t, /950|smaller move/);
  assert.match(microLines(rec(m, { wave: "C", direction: "DOWN" })).join(" "), /does not go the way of that next Micro wave yet/);
});

test("the next level is the one still ahead of price, also when a passed level is not marked yet", () => {
  assert.match(microLines(rec(read(card("micro")), undefined, 940)).join(" "), /Next Micro level: 900\.00, 40\.00 pts below price/);
  assert.doesNotMatch(microLines(rec(read(card("micro")), undefined, 890)).join(" "), /Next Micro level/);
});

test("same way or against: said the right way round, both directions", () => {
  const m = read(card("micro"));
  assert.match(microLines(rec(m)).join(" "), /Submicro A DOWN goes the SAME way as Micro A DOWN/);
  assert.match(microLines(rec(m, { wave: "B", direction: "UP" })).join(" "), /Submicro B UP goes AGAINST Micro A DOWN: a smaller move inside the bigger one/);
  const up = { ...m, direction: "UP", wave: "B", levels: [{ ratio: 0.5, price: 990, touched: false }] };
  assert.match(microLines(rec(up, { wave: "A", direction: "UP" })).join(" "), /Next Micro level: 990\.00, 15\.00 pts above price\. Submicro A UP goes the SAME way/);
});

test("both teachings show Micro before Submicro, and the lesson carries Brian's words", () => {
  const r = rec(read(card("micro")));
  for (const t of [buildUserText({ record: r }), nextUserText({ record: r })]) {
    assert.ok(t.indexOf("MICRO (the bigger picture)") > 0 && t.indexOf("MICRO (the bigger picture)") < t.indexOf("SUBMICRO (the smaller legs"));
    assert.doesNotMatch(t, /undefined|NaN/);
  }
  const L = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../docs/engine3/v8ai/LESSONS.md"), "utf8");
  assert.match(L, /Micro is a bigger picture/);
  assert.ok(L.length < 6000, "the whole file reaches the bot (trimDoc cuts at 6000)");
});

test("the Micro card can never change Engine 3's call: any Micro card, same record but for the micro fact", () => {
  const T0 = NOW - 60 * 3600e3, bars5m = Array.from({ length: 720 }, (_, i) => { const c = i < 500 ? 900 + 5 * Math.sin(i / 9) : 980 + 12 * Math.sin(i / 23) + 5 * Math.sin(i / 5); return { time: (T0 + i * 300000) / 1000, open: c - 0.5, high: c + 2, low: c - 2, close: c, volume: 5 }; });
  const E26 = { engine26LocationCandidate: { active: true, candidateId: "c1", zoneId: "z", entryZone: { low: 960, high: 1000, zoneId: "z" } },
    engine26ReactionHandoff: { candidateActive: true, authorizeEngine3Evaluation: true, terminalLifecycle: false, candidateId: "c1", zoneId: "z" },
    engine26Location: { zones: [{ id: "z", lo: 960, hi: 1000, visitId: "v", visitStartedAt: new Date(NOW - 3600e3).toISOString(), approachSide: "BELOW" }] }, zoneInventory: { negotiatedZones: [{ lo: 960, hi: 1000, zoneId: "z" }] } };
  const run = (micro) => { const { record } = runEngine3V8Cycle({ ...E26, bars5m, evaluationTimeMs: NOW, engine22WaveStrategy: strat(micro) }); const { micro: m, ...e22 } = record.facts?.engine22 ?? {}; return { m, rest: JSON.stringify({ ...record, facts: { ...record.facts, engine22: e22 } }) }; };
  const none = run(undefined);
  assert.equal(none.m.read, false);
  assert.equal(JSON.parse(none.rest).healthy, true, "fixture: a real decision, " + none.rest.slice(0, 300));
  for (const c of [card("micro"), card("micro", { direction: "UP" }), card("micro", { activeWave: "W5", levels: [{ key: "w5.w1x1000", ratio: 1, price: 970, status: "TOUCHED", touchedAt: PUB }] }), card("micro", { ownerCountStatus: "INVALIDATED_CONFIRMED" })]) {
    const r = run(c);
    assert.equal(r.m.read, true);
    assert.equal(r.rest, none.rest);
  }
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../logic/engine3/v8/decide.js"), "utf8");
  assert.doesNotMatch(src, /micro\b(?<!sub)(?<!Sub)\??\./i, "decide.js never reads the Micro card");
});
