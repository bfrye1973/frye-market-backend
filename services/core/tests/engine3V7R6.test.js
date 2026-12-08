// Engine 3 v7 R6 — Engine 18 inZone in the read order, neutral visit id, Engine 22 publish times, Trader View
// "What Engine 3 looked at", and the owner §10 core principle for midline chop vs a defended midline.
// SYNTHETIC fixtures only (tests/engine3V7R6.fixtures.js, tests/engine3V7R5.fixtures.js). Every scenario has a mirror.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import * as F from "./engine3V7.fixtures.js";
import * as X from "./engine3V7R5.fixtures.js";
import * as Y from "./engine3V7R6.fixtures.js";
import { ENGINE3_V7_CONFIG as C } from "../logic/engine3/v7/engine3V7Config.js";
import { buildEngine3V7, engine3V7R6Enabled, runEngine3V7Cycle, r6GradeAdjust } from "../logic/engine3/v7/runEngine3V7.js";
import { readEngine18InZone } from "../logic/engine3/v7/sourceEngine18.js";
import { readSubmicroCard } from "../logic/engine3/v7/sourceEngine22.js";
import { readEngine18Step, midlineDefenseRead, r6Enabled } from "../logic/engine3/v7/context.js";
import { buildConfluence } from "../logic/engine3/v7/confluence.js";
import { checkEntry } from "../logic/engine3/v7/entryChecks.js";
import { zoneGeometry } from "../logic/engine3/v7/location.js";

const { az, M } = F;
const G = zoneGeometry(X.Z5);
const GM = zoneGeometry(X.Z5); // the mirror zone is the same zone (mirrored around its midline)
const L = (m) => (m ? "SHORT" : "LONG");
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const tag = (outs) => outs.slice(0, 4).map(F.brief).join(" | ");
const NOW = az("2026-12-03", "20:31") + 30000;
// The 19:50 10m close 7,352 (through the zone-top band): the 0.618 = zone-top level failed, the midline level is next.
const TOP_FAILED = (mirror = false) => [{ startMs: az("2026-12-03", "19:50"), closeTimeMs: az("2026-12-03", "20:00"), close: mirror ? 2 * X.MID5 - 7352 : 7352 }];

// Whole v7 over the Dec 3 21:30 shape (chop across the midline, then the reclaim) with the R6 inputs.
function chopRun({ mirror = false, r6 = true, r5 = true, e18 = {}, card = {}, feed = {}, from = "19:40", to = "20:50", withR6Inputs = true, config } = {}) {
  const { t0, b1 } = Y.chopReclaim();
  const bars = mirror ? F.mirrorBars(b1, X.MID5) : b1;
  const i = (hh) => Math.round((az("2026-12-03", hh) - t0) / M);
  const extra = (k, now) => ({ r5Enabled: r5, ...(r6 !== null ? { r6Enabled: r6 } : {}), engine22WaveStrategy: X.submicroCard({ mirror, ...card }),
    engine18Feed: X.engine18Feed(now, { mirror, mid: "DEFENDED", ...(typeof feed === "function" ? feed(now) : feed) }),
    ...(withR6Inputs ? { engine18ZoneRead: Y.engine18ZoneRead(now, { mirror, ...(typeof e18 === "function" ? e18(now) : e18) }), barContract: Y.CONTRACT } : {}) });
  return F.walk({ b1: bars, t0, from: i(from), to: i(to), zone: X.Z5, extra, config }).outs;
}
const strip = (outs) => outs.map(({ k, now, hhmm, ...o }) => o);

// ------------------------------------------------------------------ A. the inZone reader (source #3)
test("R6 inZone present: read in-process, same zone + contract + fresh; levels inside zone + buffer only; holder, votes, tag, counters as evidence text", () => {
  const r = readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW), g: G, now: NOW, barContract: "ESZ6" });
  assert.equal(r.read, true, r.reasonIfNot);
  assert.equal(r.data.via, "IN_PROCESS_ENGINE18_ZONE_READ");
  assert.deepEqual(r.data.levels.map((l) => [l.price, l.kind, l.heldCount]), [[7344.75, "BUY_FLOOR", 4], [7338.5, "BUY_FLOOR", 10]], "7,420 is outside zone + buffer");
  assert.equal(r.data.votes.MIDLINE, "DEFENDED"); assert.equal(r.data.holders.MIDLINE.side, "BUYERS");
  assert.equal(r.data.alert, "WATCH"); assert.equal(r.data.evidenceText, "defense held 7 of 10 minutes, failing 1, sweep 2.75");
  assert.match(r.text, /^Engine 18 in zone: midline defended \(BIG\); buyers held 7 of the last 10 \(midline, 60 min\); WATCH: defense in progress at midline; defense held 7 of 10 minutes/);
  assert.match(r.text, /7,338\.5 · BUY FLOOR · held 10×/);
  assert.equal(r.data.midlineBroken, false); assert.equal(r.data.sustainedFailingAtMidline, false);
  assert.ok(!JSON.stringify(r).includes("barSoFar") && !JSON.stringify(r).includes("display only"), "barSoFar is never read or copied");
  // ESZ26 / MESZ26 normalise to ESZ6.
  assert.equal(readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, { contract: "MESZ26" }), g: G, now: NOW, barContract: "ESZ26" }).read, true);
});

test("R6 inZone fails closed: missing / stale / future / health not ok / other zone / other contract / unknown contract / unknown schema = 'Engine 18 not read'", () => {
  const rd = (zr, o = {}) => readEngine18InZone({ engine18ZoneRead: zr, g: G, now: NOW, barContract: "ESZ6", ...o });
  const cases = [
    [rd(null), "ENGINE18_IN_ZONE_NOT_PRESENT", false],
    [rd(Y.engine18ZoneRead(NOW, { absent: true })), "ENGINE18_IN_ZONE_NOT_PRESENT", false],
    [rd(Y.engine18ZoneRead(NOW, { ageMs: C.r6.inZoneMaxAgeMs + 1000 })), "ENGINE18_IN_ZONE_STALE", true],
    [rd(Y.engine18ZoneRead(NOW, { ageMs: -5000 })), "ENGINE18_IN_ZONE_IN_FUTURE", true],
    [rd(Y.engine18ZoneRead(NOW, { health: { ok: false, reason: "WORKER_DOWN" } })), "ENGINE18_IN_ZONE_HEALTH_WORKER_DOWN", true],
    [rd(Y.engine18ZoneRead(NOW, { zone: { low: 7420.25, high: 7445.25, midline: 7432.75 } })), "ENGINE18_IN_ZONE_OTHER_ZONE", false],
    [rd(Y.engine18ZoneRead(NOW, { contract: "ESH7" })), "ENGINE18_IN_ZONE_OTHER_CONTRACT", true],
    [rd(Y.engine18ZoneRead(NOW, { contract: null })), "ENGINE18_IN_ZONE_CONTRACT_UNKNOWN", true],
    [rd(Y.engine18ZoneRead(NOW), { barContract: null }), "BAR_FEED_CONTRACT_UNKNOWN", true],
    [rd(Y.engine18ZoneRead(NOW, { schema: "engine18.inZone.v9" })), "ENGINE18_IN_ZONE_SCHEMA_UNKNOWN", true],
  ];
  for (const [r, why, closed] of cases) {
    assert.equal(r.read, false, why); assert.equal(r.reasonIfNot, why); assert.equal(r.text, "Engine 18 not read"); assert.equal(r.failClosed, closed, why);
  }
  // Fallback: the in-process read is for another zone, the zone-feed API object carries this zone -> read via the API.
  const api = { inZone: Y.engine18ZoneRead(NOW).inZone };
  const fb = readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, { zone: { low: 7420.25, high: 7445.25, midline: 7432.75 } }), engine18ZoneFeedApi: api, g: G, now: NOW, barContract: "ESZ6" });
  assert.equal(fb.read, true); assert.equal(fb.data.via, "ZONE_FEED_API");
  // A stale / other-contract file cannot be rescued by the fallback (same file).
  assert.equal(readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, { contract: "ESH7" }), engine18ZoneFeedApi: { inZone: null }, g: G, now: NOW, barContract: "ESZ6" }).reasonIfNot, "ENGINE18_IN_ZONE_OTHER_CONTRACT");
});

test("R6 step 3: inZone first, zone card as the fallback; a fail-closed feed fails the card too; the context line says which one was read", () => {
  const args = (zr) => ({ engine18Feed: X.engine18Feed(NOW, { mid: "DEFENDED" }), engine18ZoneRead: zr, barContract: "ESZ6" });
  const a = readEngine18Step({ args: args(Y.engine18ZoneRead(NOW)), g: G, now: NOW, r5: true, r6: true });
  assert.equal(a.inZone.read, true); assert.equal(a.liquidity.read, true);
  const b = readEngine18Step({ args: args(Y.engine18ZoneRead(NOW, { absent: true })), g: G, now: NOW, r5: true, r6: true });
  assert.equal(b.inZone.read, false); assert.equal(b.liquidity.read, true, "card fallback");
  const c = readEngine18Step({ args: args(Y.engine18ZoneRead(NOW, { contract: "ESH7" })), g: G, now: NOW, r5: true, r6: true });
  assert.equal(c.liquidity.read, false); assert.equal(c.liquidity.reasonIfNot, "ENGINE18_IN_ZONE_OTHER_CONTRACT");
  const off = readEngine18Step({ args: args(Y.engine18ZoneRead(NOW)), g: G, now: NOW, r5: true, r6: false });
  assert.equal(off.inZone, undefined);
  // Through the whole v7: step 3 via inZone / via the card / not read.
  for (const [e18, via, read] of [[{}, "ENGINE18_IN_ZONE", true], [{ absent: true }, "ENGINE18_ZONE_CARD_FALLBACK", true], [{ ageMs: 10 * 60000 }, null, false], [{ contract: "ESH7" }, null, false]]) {
    const o = chopRun({ e18, from: "20:31", to: "20:31" })[0];
    const s3 = o.context.sources[2];
    assert.equal(s3.read, read, JSON.stringify(e18)); assert.equal(s3.via, via);
    if (!read) { assert.equal(s3.text, "Engine 18 not read"); assert.match(o.reason, /Engine 18 not read/); }
    assert.equal(o.context.lookedAt.length, 5);
  }
});

test("R6 Engine 18 votes: only DEFENDED / UNDEFENDED / FAILING / BROKEN / ACCUMULATION are read; anything else (e.g. DISTRIBUTION_RECLAIMED) = that level not read; big bids only BIG / HUGE + DEFENDED", () => {
  const iz = readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, { mid: "DISTRIBUTION_RECLAIMED",
    levels: [{ price: 7338.5, kind: "BUY_FLOOR", state: "DISTRIBUTION_RECLAIMED", label: "x" }, { price: 7347, kind: "POC", label: "POC 7347" }] }), g: G, now: NOW, barContract: "ESZ6" });
  assert.equal(iz.read, true);
  assert.equal(iz.data.votes.MIDLINE, "NOT_READ"); assert.equal(iz.data.rawVotes.MIDLINE, "DISTRIBUTION_RECLAIMED");
  assert.match(iz.text, /midline not read \(vote DISTRIBUTION_RECLAIMED\)/);
  assert.deepEqual(iz.data.levels.map((l) => l.kind), ["POC"], "unknown-vote level dropped; profile level (no vote) kept");
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: iz, evidence: { midline: {} } }).by.some((x) => /DEFENDED/.test(x)), false);
  for (const v of ["DEFENDED", "UNDEFENDED", "FAILING", "BROKEN", "ACCUMULATION"]) {
    assert.equal(readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, { mid: v }), g: G, now: NOW, barContract: "ESZ6" }).data.votes.MIDLINE, v);
  }
  // Zone card (R6): DISTRIBUTION_RECLAIMED midline = not read; BIG + UNDEFENDED is no longer "big bids"; HUGE + DEFENDED is.
  const card = readSubmicroCard({ engine22WaveStrategy: X.submicroCard(), now: NOW, r6: true });
  const step = (feed) => readEngine18Step({ args: { engine18Feed: feed, engine18ZoneRead: Y.engine18ZoneRead(NOW, { absent: true }), barContract: "ESZ6" }, g: G, now: NOW, r5: true, r6: true });
  const odd = step(X.engine18Feed(NOW, { mid: "DISTRIBUTION_RECLAIMED" }));
  assert.equal(odd.liquidity.data.levels.find((l) => l.level === "MIDLINE").state, "NOT_READ");
  const lbl = (feed) => buildConfluence({ card, g: G, liquidity: step(feed).liquidity, inZone: { read: false }, price: 7343, bars10m: TOP_FAILED(), now: NOW }).levels.map((x) => x.label).join(" | ");
  assert.doesNotMatch(lbl(X.engine18Feed(NOW, { mid: "UNDEFENDED" })), /big bids/);
  assert.doesNotMatch(lbl(X.engine18Feed(NOW, { mid: "DISTRIBUTION_RECLAIMED" })), /Engine 18/);
  assert.match(lbl(X.engine18Feed(NOW, { mid: "DEFENDED", sizeClass: "HUGE" })), /big bids \(Engine 18 HUGE, defended\)/);
  // R5 (R6 off) reading unchanged: BIG + UNDEFENDED still counts there.
  const r5 = readEngine18Step({ args: { engine18Feed: X.engine18Feed(NOW, { mid: "UNDEFENDED" }) }, g: G, now: NOW, r5: true, r6: false });
  assert.match(buildConfluence({ card, g: G, liquidity: r5.liquidity, price: 7343, bars10m: TOP_FAILED(), now: NOW }).levels.map((x) => x.label).join(" | "), /big bids \(Engine 18 BIG, undefended\)/);
});

test("R6 one shared Submicro reader: readSubmicroCard is the stable export Engine 3 and Engine 4 v8 both use (same card object for the same input)", async () => {
  const s22 = await import("../logic/engine3/v7/sourceEngine22.js");
  assert.equal(s22.readEngine22SubmicroCard, s22.readSubmicroCard);
  assert.equal(typeof s22.SUBMICRO_READER_CONTRACT, "string");
  const e4 = fs.readFileSync(new URL("../logic/engine4/v8/runEngine4V8.js", import.meta.url), "utf8");
  assert.match(e4, /import \{ readSubmicroCard \} from "\.\.\/\.\.\/engine3\/v7\/sourceEngine22\.js"/);
});

// ------------------------------------------------------------------ A. confluence (generic rule)
test("R6 buy-floor confluence: Submicro 0.786 7,342.5 + midline 7,344.75 + Engine 18 buy floors 7,344.75 / 7,338.5 = one level, siren for the Submicro side; mirror; no card = no siren", () => {
  for (const mirror of [false, true]) {
    const p = (x) => (mirror ? 2 * X.MID5 - x : x);
    const card = readSubmicroCard({ engine22WaveStrategy: X.submicroCard({ mirror }), now: NOW, r6: true });
    const inZone = readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, { mirror }), g: GM, now: NOW, barContract: "ESZ6" });
    assert.equal(inZone.read, true, inZone.reasonIfNot);
    const conf = buildConfluence({ card, g: GM, liquidity: { read: false }, inZone, price: p(7343), bars10m: TOP_FAILED(mirror), now: NOW });
    assert.equal(conf.state, "SIREN"); assert.equal(conf.side, L(mirror));
    assert.deepEqual(conf.active.sources, ["ENGINE22_SUBMICRO", "ENGINE26_ZONE", "ENGINE18_LIQUIDITY"]);
    const labels = conf.active.members.map((x) => x.label).join(" = ");
    assert.match(labels, mirror ? /SELL WALL · POC/ : /7,344\.75 · BUY FLOOR · POC \(Engine 18\)/);
    assert.match(labels, mirror ? /SELL WALL · held 10×/ : /7,338\.5 · BUY FLOOR · held 10× \(Engine 18\)/);
    assert.equal(conf.active.low, mirror ? p(7344.75) : 7338.5, "the floor 4 pts under the 0.786 joins its level");
    // A buy floor never counts for a SHORT turn (and a sell wall never for a LONG one).
    assert.ok(!conf.levels.some((x) => x.kind === (mirror ? "BUY_FLOOR" : "SELL_WALL")));
    assert.equal(buildConfluence({ card: { read: false }, g: GM, inZone, price: p(7343), now: NOW }).state, "OFF");
  }
  // R5 clustering is unchanged without R6 (inZone not passed): the 7,338.5 floor is not there.
  const card = readSubmicroCard({ engine22WaveStrategy: X.submicroCard(), now: NOW });
  const r5 = buildConfluence({ card, g: G, liquidity: { read: false }, price: 7343, now: NOW });
  assert.ok(!r5.levels.some((x) => x.kind));
});

test("R6 only DEFENDED / held Engine 18 levels count as an agreeing source (Sentinel repro: Submicro 7,333 + POC 7,333 = no cluster; moved to 7,335 so the zone low 7,325.25 stays outside the 20% cluster width 7.8); shown, not counted", () => {
  const card = readSubmicroCard({ engine22WaveStrategy: X.submicroCard(), now: NOW, r6: true });
  const c7335 = { ...card, levels: [{ ratio: 0.9, price: 7335, touched: false }] };
  const izWith = (levels) => readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, { levels }), g: G, now: NOW, barContract: "ESZ6" });
  const conf = (levels) => buildConfluence({ card: c7335, g: G, liquidity: { read: false }, inZone: izWith(levels), price: 7335, bars10m: TOP_FAILED(), now: NOW });
  const poc = conf([{ price: 7335, kind: "POC", label: "POC 7335" }]);
  const k = poc.clusters.find((x) => x.members.some((m) => m.price === 7335));
  assert.deepEqual(k.sources, ["ENGINE22_SUBMICRO"]); assert.equal(k.qualifies, false);
  assert.ok(k.members.some((m) => /POC 7335 \(Engine 18, shown, not counted\)/.test(m.label)));
  for (const st of ["UNDEFENDED", "ACCUMULATION"]) {
    const x = conf([{ price: 7335, kind: "BUY_FLOOR", state: st, heldCount: 4, label: "floor 7335" }]).clusters.find((c) => c.members.some((m) => m.price === 7335));
    assert.equal(x.qualifies, false, st);
  }
  for (const lv of [{ price: 7335, kind: "BUY_FLOOR", state: "DEFENDED", label: "floor 7335" }, { price: 7335, kind: "BUY_FLOOR", heldCount: 3, label: "floor 7335 held 3x" }]) {
    const x = conf([lv]).clusters.find((c) => c.members.some((m) => m.price === 7335));
    assert.deepEqual(x.sources, ["ENGINE22_SUBMICRO", "ENGINE18_LIQUIDITY"]); assert.equal(x.qualifies, true, JSON.stringify(lv));
  }
});

test("R6 Engine 18 BROKEN / FAILING levels and votes cancel the expectation at that level (same rule as the zone card)", () => {
  const card = readSubmicroCard({ engine22WaveStrategy: X.submicroCard(), now: NOW, r6: true });
  for (const o of [{ mid: "BROKEN" }, { mid: "FAILING" }, { levels: [{ price: 7344.75, kind: "BUY_FLOOR", state: "BROKEN", label: "7,344.75 · BUY FLOOR" }] }]) {
    const inZone = readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, o), g: G, now: NOW, barContract: "ESZ6" });
    const conf = buildConfluence({ card, g: G, liquidity: { read: false }, inZone, price: 7343, bars10m: TOP_FAILED(), now: NOW });
    assert.equal(conf.state, "OFF", JSON.stringify(o)); assert.equal(conf.reason, "ENGINE18_DEFENSE_FAILING_AT_THE_LEVEL");
  }
});

// ------------------------------------------------------------------ A. evidence / warning only; barSoFar; shadow
test("R6 tag = evidence only: DEFENSE_IN_PROGRESS -> WATCH, DEFENSE_FAILING -> AT RISK on the record; a FAILING tag never cancels or changes a call; mirror", () => {
  for (const mirror of [false, true]) {
    const a = chopRun({ mirror });
    const b = chopRun({ mirror, e18: { tag: "DEFENSE_FAILING" } });
    const keys = ["direction", "grade", "entryOk", "path", "subtype", "heldCycles", "callAnchor"];
    a.forEach((o, i) => { for (const k of keys) assert.deepEqual(b[i][k], o[k], `${o.hhmm} ${k}`); });
    assert.ok(a.some(isCall) && a.every((o) => o.engine18Alert?.state === "WATCH" && o.engine18Alert.evidenceOnly && o.engine18Alert.cancelsCall === false), tag(a));
    assert.ok(b.every((o) => o.engine18Alert?.state === "AT_RISK" && /^AT RISK: DEFENSE_FAILING/.test(o.engine18Alert.text)));
    assert.match(a.at(-1).engine18Alert.text, /defense held 7 of 10 minutes, failing 1, sweep 2\.75/);
  }
});

test("R6 barSoFar is never used as a completed bar: a wild barSoFar changes nothing in any record", () => {
  for (const mirror of [false, true]) {
    const a = chopRun({ mirror });
    const b = chopRun({ mirror, e18: { barSoFar: { m5: { o: 7350, h: 7400, l: 7200, c: 7210 }, m10: { o: 7350, h: 7400, l: 7200, c: 7201 } } } });
    assert.deepEqual(strip(b), strip(a));
    assert.ok(a.every((o) => !JSON.stringify(o).includes("barSoFar")));
  }
});

test("R6 shadow log: Engine 18 SHADOW_EARLY_FORMING / FAILING -> engine18Shadow (time, price, what v7 would have said), no live effect; future events ignored", () => {
  const ev = (now) => ({ shadowEvents: [
    { type: "SHADOW_EARLY_FORMING", level: "MIDLINE", price: 7344.75, defender: "BUYERS", closePrice: 7345.5, barCloseMs: az("2026-12-03", "20:12"), avgPace: 1.8, shadow: true },
    { type: "SHADOW_EARLY_FAILING", level: "MIDLINE", price: 7344.75, defender: "BUYERS", closePrice: 7342, barCloseMs: az("2026-12-03", "20:21"), avgPace: 1.6, shadow: true },
    { type: "SHADOW_EARLY_FORMING", level: "MIDLINE", price: 7344.75, defender: "BUYERS", closePrice: 7350, barCloseMs: now + 60000, shadow: true },
  ] });
  const a = chopRun({ e18: ev, from: "20:31", to: "20:33" });
  const base = chopRun({ from: "20:31", to: "20:33" });
  for (const [i, o] of a.entries()) {
    assert.equal(o.engine18Shadow.length, 2);
    assert.deepEqual(o.engine18Shadow.map((e) => [e.type, e.at, e.price, e.liveEffect]), [
      ["SHADOW_EARLY_FORMING", new Date(az("2026-12-03", "20:12")).toISOString(), 7345.5, false],
      ["SHADOW_EARLY_FAILING", new Date(az("2026-12-03", "20:21")).toISOString(), 7342, false]]);
    assert.match(o.engine18Shadow[0].wouldSay, /^WATCH: early buyers defense forming at midline 7344\.75/);
    assert.match(o.engine18Shadow[1].wouldSay, /^AT RISK: early defense failing at midline/);
    for (const k of ["direction", "grade", "entryOk", "heldCycles"]) assert.deepEqual(o[k], base[i][k]);
  }
});

// ------------------------------------------------------------------ owner §10 core principle: chop vs a defended midline
const MODE = (m) => ({ ...C, r6: { ...C.r6, chopMode: m } });
test("R6 chop mode A (default): R6 on does not change the chop rule: LONG A++ held, entry blocked, same as switch OFF; mirror", () => {
  assert.equal(C.r6.chopMode, "A");
  for (const mirror of [false, true]) {
    const on = chopRun({ mirror }), off = chopRun({ mirror, r6: false });
    on.forEach((o, i) => { for (const k of ["direction", "grade", "entryOk", "path", "subtype", "heldCycles"]) assert.deepEqual(o[k], off[i][k], `${o.hhmm} ${k}`); });
    const a = on.find((o) => o.hhmm === "20:37");
    assert.equal(a.direction, L(mirror)); assert.equal(a.grade, "A++"); assert.equal(a.entryOk, "no");
    assert.ok(a.entry.blockers.some((b) => b.code === "MIDLINE_CHOP_NO_ENTRY")); assert.deepEqual(a.entry.cautions, []);
  }
});

test("R6 chop mode B, Dec 3 21:30 shape: chop while Engine 18 midline DEFENDED with buyers holding -> LONG entry OK, grade A++ -> A, caution; mirror; switch off = blocked (today's live)", () => {
  for (const mirror of [false, true]) {
    const on = chopRun({ mirror, config: MODE("B") }), off = chopRun({ mirror, r6: false });
    const a = on.find((o) => o.hhmm === "20:37"), b = off.find((o) => o.hhmm === "20:37");
    assert.equal(b.direction, L(mirror)); assert.equal(b.grade, "A++"); assert.equal(b.entryOk, "no");
    assert.match(b.reason, /two-way trade at the midline \(\d 5m crosses beyond the hold band\) \(rule 10\)/, "switch OFF = today's live block");
    assert.equal(a.direction, L(mirror)); assert.equal(a.subtype, "FIB_BAND_RECLAIM"); assert.equal(a.path, "C");
    assert.equal(a.grade, "A", a.grading.notes.join("; ")); assert.equal(a.entryOk, "yes", a.reason);
    assert.equal(a.entry.cautions[0].code, "MIDLINE_CHOP_CAUTION_MODE_B");
    assert.match(a.reason, /entry OK \(caution: two-way trade at the midline .* while the midline is defended \(Engine 18 midline DEFENDED, (buyers|sellers) hold it\): grade lowered\)/);
    assert.ok(a.grading.notes.some((n) => /midline chop allowed \(r6\.chopMode\): grade A\+\+ -> A/.test(n)));
    assert.equal(a.zoneLab.grade, "A"); assert.equal(a.revision, "R4+R5+R6");
    on.forEach((o, i) => { for (const k of ["direction", "path", "subtype", "heldCycles"]) assert.deepEqual(o[k], off[i][k], `${o.hhmm} ${k}`); });
  }
});

test("R6 chop mode B keeps the block without INDEPENDENT proof: Engine 18 not read, other side holding, or only v7's own 10m bias; mirror", () => {
  for (const mirror of [false, true]) {
    const at = (outs) => outs.find((o) => o.hhmm === "20:37");
    // Engine 18 not read at all (no minute read, card stale): v7's 10m bias alone is not proof.
    const nr = at(chopRun({ mirror, config: MODE("B"), e18: { absent: true }, feed: { ageMs: 10 * 60000 } }));
    assert.equal(nr.entryOk, "no"); assert.ok(nr.entry.midlineDefense.against.includes("Engine 18 not read"));
    assert.ok(nr.entry.blockers.some((b) => b.code === "MIDLINE_CHOP_NO_ENTRY" && /Engine 18 not read/.test(b.text)));
    // Engine 18 read but the other side holds the midline.
    const os = at(chopRun({ mirror, config: MODE("B"), e18: { holder: "SELLERS" } }));
    assert.equal(os.entryOk, "no"); assert.match(os.entry.blockers.find((b) => b.code === "MIDLINE_CHOP_NO_ENTRY").text, /(sellers|buyers) hold the midline/);
    // Engine 18 read, midline UNDEFENDED, no holder, card not defended, fewer than the required held tests (v7's 3 held 5m
    // tests are independent proof, so the count is raised here): no independent proof -> blocked.
    const strict = { ...MODE("B"), r6: { ...MODE("B").r6, ownMidlineDefenseMinTests: 99 } };
    const nd = at(chopRun({ mirror, config: strict, e18: { mid: "UNDEFENDED", holder: "NONE" }, feed: { mid: "UNDEFENDED" } }));
    // ... while v7's 3 held midline tests (Engine 18 read, neutral) are independent proof.
    const t3 = at(chopRun({ mirror, config: MODE("B"), e18: { mid: "UNDEFENDED", holder: "NONE" }, feed: { mid: "UNDEFENDED" } }));
    assert.equal(t3.entryOk, "yes", t3.reason); assert.match(t3.entry.midlineDefense.by[0], /v7: (buyers|sellers) held 3 midline tests/);
    assert.equal(nd.entryOk, "no"); assert.equal(nd.entry.midlineDefense.defended, false);
  }
});

test("R6 chop mode C: entry only after ONE completed 10m close beyond the midline band in the call's direction since the last cross, with >= 2 independent sources; mirror", () => {
  for (const mirror of [false, true]) {
    const outs = chopRun({ mirror, config: MODE("C"), from: "20:28", to: "20:50" });
    const a = outs.find((o) => o.hhmm === "20:41");
    assert.equal(a.entryOk, "yes", a.reason); assert.equal(a.grade, "A");
    assert.equal(a.entry.cautions[0].code, "MIDLINE_CHOP_CAUTION_MODE_C");
    assert.match(a.entry.cautions[0].text, /after a completed 10m close beyond the midline band \(03:40Z\) with 3 sources agreeing/);
    assert.deepEqual(a.entry.midlineDefense.agreeing.sort(), ["ENGINE18", "ENGINE22_SUBMICRO", "V7_HELD_TESTS"]);
    // Before that 10m close (the 20:30 bar closes 20:40 AZ = 03:40Z) the chop still blocks.
    for (const o of outs.filter((x) => x.direction === L(mirror) && x.now < az("2026-12-03", "20:40"))) assert.equal(o.entryOk, "no", F.brief(o));
    // Fewer than 2 independent sources (Engine 18 read but neutral, no Submicro card): blocked.
    const one = chopRun({ mirror, config: MODE("C"), e18: { mid: "UNDEFENDED", holder: "NONE" }, feed: { mid: "UNDEFENDED" }, card: { wave: "W3" }, from: "20:41", to: "20:41" })[0];
    assert.equal(one.entryOk === "yes", false, F.brief(one));
  }
});

test("R6 real failure proof keeps the block in every mode: Engine 18 midline BROKEN from either source (even when the other vote is unknown), DEFENSE_FAILING sustained; mirror", () => {
  const after = az("2026-12-03", "20:33");
  for (const mode of ["B", "C"]) for (const mirror of [false, true]) {
    // Minute read BROKEN after the call, zone card DEFENDED.
    const br = chopRun({ mirror, config: MODE(mode), e18: (now) => (now >= after ? { mid: "BROKEN", holder: "NONE" } : {}), from: "20:28", to: "20:45" });
    const x = br.find((o) => o.hhmm === "20:41");
    assert.equal(x.entryOk, "no", `${mode} ${F.brief(x)}`);
    assert.ok(x.entry.blockers.some((b) => b.code === "MIDLINE_CHOP_NO_ENTRY" && /defense failed: Engine 18 midline BROKEN/.test(b.text)));
    // Zone card BROKEN after the call while the minute read's vote is unknown (DISTRIBUTION_RECLAIMED).
    const cb = chopRun({ mirror, config: MODE(mode), e18: (now) => (now >= after ? { mid: "DISTRIBUTION_RECLAIMED" } : {}), feed: (now) => (now >= after ? { mid: "BROKEN" } : {}), from: "20:28", to: "20:45" });
    const y = cb.find((o) => o.hhmm === "20:41");
    assert.equal(y.entryOk, "no", `${mode} ${F.brief(y)}`);
    assert.ok(y.entry.midlineDefense.failureProof.includes("Engine 18 zone card: midline BROKEN"));
    // Sustained DEFENSE_FAILING at the midline.
    const su = chopRun({ mirror, config: MODE(mode), e18: (now) => ({ tag: "DEFENSE_FAILING", minutes: [{ t: now - 90000, tag: "DEFENSE_FAILING", level: "MIDLINE" }, { t: now - 30000, tag: "DEFENSE_FAILING", level: "MIDLINE" }] }), from: "20:28", to: "20:45" });
    const z = su.find((o) => o.hhmm === "20:41");
    assert.equal(z.direction, L(mirror)); assert.equal(z.entryOk, "no"); assert.equal(z.grade, "A++", "no grade cut when the block stands");
    assert.ok(z.entry.midlineDefense.failureProof.some((t) => /defense failing at the midline 2 straight minutes/.test(t)));
  }
});

test("R6 midline defense read (unit): independent proof only; v7 bias / owner alone is not proof; a single FAILING minute is not proof", () => {
  const iz = (o) => readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(NOW, o), g: G, now: NOW, barContract: "ESZ6" });
  const ev = (o = {}) => ({ midline: { bias: null, owner: { LONG: null, SHORT: null }, heldBreak: { LONG: null, SHORT: null }, ...o } });
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: iz({}), evidence: ev() }).defended, true);
  assert.equal(midlineDefenseRead({ side: "SHORT", inZone: iz({}), evidence: ev() }).defended, false, "buyers holding does not defend a SHORT");
  assert.ok(midlineDefenseRead({ side: "SHORT", inZone: iz({}), evidence: ev() }).against.includes("Engine 18: buyers hold the midline"));
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: iz({ mid: "UNDEFENDED", holder: "NONE" }), evidence: ev() }).defended, false);
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: iz({ mid: "DEFENDED", holder: "NONE" }), evidence: ev() }).defended, false, "DEFENDED needs the holder = that side");
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: iz({ mid: "UNDEFENDED", holder: "BUYERS" }), evidence: ev() }).defended, true, "holder with 7 held tests");
  // v7's own 10m bias / owner alone: not proof (and Engine 18 not read = blocked anyway).
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: { read: false }, evidence: ev({ bias: { direction: "LONG" }, owner: { LONG: {}, SHORT: null } }) }).defended, false);
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: iz({ mid: "UNDEFENDED", holder: "NONE" }), evidence: ev({ bias: { direction: "LONG" } }) }).defended, false);
  // >= 3 held v7 tests count, with Engine 18 read and not against.
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: iz({ mid: "UNDEFENDED", holder: "NONE" }), evidence: ev(), zoneView: { defense: { "5m|MIDLINE": { side: "BUYERS", count: 3 } } } }).defended, true);
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: iz({ mid: "UNDEFENDED", holder: "NONE" }), evidence: ev(), zoneView: { defense: { "5m|MIDLINE": { side: "BUYERS", count: 2 } } } }).defended, false);
  assert.equal(midlineDefenseRead({ side: "LONG", inZone: { read: false }, evidence: ev(), zoneView: { defense: { "10m|MIDLINE": { side: "BUYERS", count: 5 } } } }).defended, false, "Engine 18 not read");
  assert.equal(midlineDefenseRead({ side: "LONG", liquidity: { read: true, data: { levels: [{ level: "MIDLINE", state: "DEFENDED", protects: "LONG" }] } }, evidence: ev() }).defended, true);
  // BROKEN from either source is proof.
  assert.ok(midlineDefenseRead({ side: "LONG", inZone: iz({ mid: "DISTRIBUTION_RECLAIMED" }), liquidity: { read: true, data: { levels: [{ level: "MIDLINE", state: "BROKEN" }] } }, evidence: ev() }).failureProof.length);
  assert.ok(midlineDefenseRead({ side: "LONG", inZone: iz({ mid: "BROKEN" }), liquidity: { read: true, data: { levels: [{ level: "MIDLINE", state: "NOT_READ" }] } }, evidence: ev() }).failureProof.length);
  const one = midlineDefenseRead({ side: "LONG", inZone: iz({ tag: "DEFENSE_FAILING", minutes: [{ t: NOW - 90000, tag: "NEUTRAL" }, { t: NOW - 30000, tag: "DEFENSE_FAILING", level: "MIDLINE" }] }), evidence: ev() });
  assert.deepEqual(one.failureProof, []);
  assert.ok(midlineDefenseRead({ side: "LONG", inZone: iz({}), evidence: ev({ heldBreak: { LONG: null, SHORT: { standing: true } } }) }).failureProof.length);
  // checkEntry: mode A ignores midlineDefense; B with independent proof -> caution; R6 off -> no new fields.
  const g = { ...G, width: G.high - G.low };
  const base = { decision: { direction: "LONG", heldCycles: 3, establishedPrice: 7350, weakening: [] }, visit: { active: true, approachSide: "ABOVE", startedAtMs: NOW - 3600000 },
    location: { zone: g, priceInZoneOrBand: true }, price: 7350, now: NOW, midline: { chop5m: true, crosses5m: 4 } };
  const md = { side: "LONG", defended: true, by: ["x"], against: [], failureProof: [], agreeing: ["ENGINE18", "ENGINE22_SUBMICRO"] };
  const a = checkEntry({ ...base, midlineDefense: md });
  assert.ok(a.blockers.some((b) => b.code === "MIDLINE_CHOP_NO_ENTRY")); assert.equal(a.gradeStepsDown, 0);
  const b = checkEntry({ ...base, midlineDefense: md, config: MODE("B") });
  assert.ok(!b.blockers.some((x) => x.code === "MIDLINE_CHOP_NO_ENTRY")); assert.equal(b.gradeStepsDown, 1); assert.equal(b.cautions.length, 1);
  const off = checkEntry(base);
  assert.ok(off.blockers.some((x) => x.code === "MIDLINE_CHOP_NO_ENTRY")); assert.equal("cautions" in off, false); assert.equal("gradeStepsDown" in off, false);
});

// ------------------------------------------------------------------ C. Engine 22 card publish times
function cardWith(extra = {}, { pointExtra = {}, levelExtra = null, publish } = {}) {
  const c = X.submicroCard({ publish: publish === undefined ? "2026-12-03T23:19:00Z" : publish });
  const m = c.currentWavelength.ownerNov29LowerDegree.submicro;
  Object.assign(m, extra);
  Object.assign(m.w1.low, pointExtra); Object.assign(m.w1.high, pointExtra);
  if (levelExtra) m.levels[4] = { ...m.levels[4], ...levelExtra };
  return c;
}
test("R6 Submicro card new fields: publishedAtUtc / printedAtUtc / touchedAtUtc / waveEnd / summary read tolerantly; CANDIDATE = siren only; CONFIRMED + publish time <= now = A++ eligible; missing times never assumed", () => {
  const now = az("2026-12-03", "20:31");
  const t = (hh) => new Date(az("2026-12-03", hh)).toISOString();
  const c1 = readSubmicroCard({ engine22WaveStrategy: cardWith({ publishedAtUtc: t("16:19"), summary: "Submicro W2 down, 0.786 next" }, { pointExtra: { publishedAtUtc: t("11:05"), printedAtUtc: t("11:10") },
    levelExtra: { status: "TOUCHED", touchedAtUtc: t("20:04") } }, { publish: null }), now, r6: true });
  assert.equal(c1.publishedAt, t("16:19")); assert.equal(c1.publishTimeKnown, true);
  assert.equal(c1.origin.to.publishedAt, t("11:05")); assert.equal(c1.origin.to.printedAt, t("11:10"));
  assert.equal(c1.levels.find((l) => l.ratio === 0.786).touchedAt, t("20:04"));
  assert.equal(c1.summary, "Submicro W2 down, 0.786 next"); assert.equal(c1.waveEnd, null);
  // R6 off: the new names are not read (identical to R5).
  const c0 = readSubmicroCard({ engine22WaveStrategy: cardWith({ publishedAtUtc: t("16:19") }, { publish: null }), now });
  assert.equal(c0.publishTimeKnown, false); assert.equal("summary" in c0, false); assert.equal("waveEnd" in c0, false);
  // Wave end states.
  const we = (o) => readSubmicroCard({ engine22WaveStrategy: cardWith({ waveEnd: { price: 7341.5, ...o } }), now, r6: true }).waveEnd;
  assert.deepEqual([we({ status: "CANDIDATE", publishedAtUtc: t("20:05") }).status, we({ status: "CANDIDATE", publishedAtUtc: t("20:05") }).aPlusPlusEligible], ["CANDIDATE", false]);
  assert.equal(we({ status: "CONFIRMED", publishedAtUtc: t("20:05") }).aPlusPlusEligible, true);
  assert.equal(we({ status: "CONFIRMED" }).aPlusPlusEligible, false, "no publish time: never assumed");
  assert.equal(we({ status: "CONFIRMED" }).publishedAt, null);
  assert.equal(we({ status: "CONFIRMED", publishedAtUtc: t("20:45") }).status, "NOT_YET_PUBLISHED", "published after now: not seen");
  const conf = readSubmicroCard({ engine22WaveStrategy: cardWith({ waveEnd: { status: "CONFIRMED", publishedAtUtc: t("20:05"), price: 7341.5 } }), now, r6: true });
  assert.equal(conf.complete, true); assert.equal(conf.status, "COMPLETE");
  const cand = readSubmicroCard({ engine22WaveStrategy: cardWith({ waveEnd: { status: "CANDIDATE", publishedAtUtc: t("20:05"), price: 7341.5 } }), now, r6: true });
  assert.equal(cand.complete, false);
  // Confluence: CANDIDATE = siren without a raise; CONFIRMED (published) = raise.
  const inZone = readEngine18InZone({ engine18ZoneRead: Y.engine18ZoneRead(now + 30000), g: G, now: now + 30000, barContract: "ESZ6" });
  const cc = buildConfluence({ card: cand, g: G, inZone, price: 7343, bars10m: TOP_FAILED(), now });
  assert.equal(cc.state, "SIREN"); assert.equal(cc.gradeRaise, false); assert.match(cc.gradeNote, /wave end candidate: siren only, no raise/);
  assert.equal(buildConfluence({ card: conf, g: G, inZone, price: 7343, bars10m: TOP_FAILED(), now }).gradeRaise, true);
});

test("R6 A++ needs the wave end published by the confirming bar: CONFIRMED before the evidence bar = A++ eligible; CONFIRMED after it = A; CANDIDATE = A (siren only)", () => {
  const t = (hh) => new Date(az("2026-12-03", hh)).toISOString();
  const run = (waveEnd) => {
    const { t0, b1 } = X.dec3Evening();
    const i = (hh) => Math.round((az("2026-12-03", hh) - t0) / M);
    const extra = (k, now) => ({ r5Enabled: true, r6Enabled: true, engine22WaveStrategy: cardWith(waveEnd ? { waveEnd } : {}), engine18Feed: X.engine18Feed(now),
      engine18ZoneRead: Y.engine18ZoneRead(now, { absent: true }), barContract: "ESZ6" });
    return F.walk({ b1, t0, from: i("19:20"), to: i("20:35"), zone: X.Z5, extra }).outs.find((o) => o.direction === "LONG");
  };
  const none = run(null);
  assert.equal(none.grade, "A++", "no wave end published: the R5 rule (card publish time) stands");
  const early = run({ status: "CONFIRMED", publishedAtUtc: t("19:46"), price: 7360.5 });
  assert.equal(early.grade, "A++", early.grading.notes.join("; "));
  const late = run({ status: "CONFIRMED", publishedAtUtc: t("20:06"), price: 7360.5 });
  assert.equal(late.call.evidenceBarCloseAt, t("20:05"));
  assert.equal(late.grade, "A", late.grading.notes.join("; "));
  assert.ok(late.grading.notes.some((n) => /published after the confirming bar/.test(n)));
  const cand = run({ status: "CANDIDATE", publishedAtUtc: t("19:46"), price: 7360.5 });
  assert.equal(cand.grade, "A", cand.grading.notes.join("; "));
});

// ------------------------------------------------------------------ B. neutral visit, switch
test("R6 grade: unknown confirming-bar time = no A++ from the Engine 22 turn; wave end after the bar = A; chop steps (unit)", () => {
  const we = { aPlusPlusEligible: true, publishedAt: "2026-12-04T03:06:00.000Z" };
  assert.equal(r6GradeAdjust({ grade: "A++", fibTurn: true, callEvidenceCloseMs: null }).grade, "A");
  assert.match(r6GradeAdjust({ grade: "A++", fibTurn: true, callEvidenceCloseMs: undefined }).notes[0], /confirming bar time unknown/);
  assert.equal(r6GradeAdjust({ grade: "A++", fibTurn: true, waveEnd: we, callEvidenceCloseMs: Date.parse("2026-12-04T03:05:00Z") }).grade, "A");
  assert.equal(r6GradeAdjust({ grade: "A++", fibTurn: true, waveEnd: we, callEvidenceCloseMs: Date.parse("2026-12-04T03:10:00Z") }).grade, "A++");
  assert.equal(r6GradeAdjust({ grade: "A++", fibTurn: false, callEvidenceCloseMs: null }).grade, "A++", "an A++ not from the Engine 22 turn is untouched");
  assert.equal(r6GradeAdjust({ grade: "A", gradeStepsDown: 1 }).grade, "B"); assert.equal(r6GradeAdjust({ grade: "B", gradeStepsDown: 1 }).grade, "B");
});

test("R6 neutral visit: runEngine3V7Cycle returns it only with R5 AND R6 on; the snapshot publishes it at confluence.context.visit (outside engine3V7)", () => {
  const { t0, b1 } = Y.chopReclaim();
  const now = az("2026-12-03", "20:31") + 30000;
  const args = { engine26LocationCandidate: F.candidate(X.Z5), engine26ReactionHandoff: F.handoff(), bars1m: b1.filter((b) => b.time * 1000 < now), bars5m: F.to5m(b1).filter((b) => b.time * 1000 < now), evaluationTimeMs: now };
  const io = { load: () => ({ found: false, state: null, reasonCode: "NO_STATE" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: () => {}, nowMs: now };
  const on = runEngine3V7Cycle({ args: { ...args, r5Enabled: true, r6Enabled: true }, ...io });
  assert.ok(on.neutralVisit && on.neutralVisit.source === "engine3.v7" && on.neutralVisit.visitId === on.output.visit.visitId);
  assert.deepEqual([on.neutralVisit.zoneLow, on.neutralVisit.zoneHigh], [X.Z5.low, X.Z5.high]);
  const off = runEngine3V7Cycle({ args, ...io });
  assert.equal("neutralVisit" in off, false);
  assert.equal("neutralVisit" in runEngine3V7Cycle({ args: { ...args, r6Enabled: true }, ...io }), false, "R6 without R5: not published");
  assert.equal("neutralVisit" in runEngine3V7Cycle({ args: { ...args, r5Enabled: true }, ...io }), false, "R5 without R6: not published");
  assert.equal(on.neutralVisit.engine26VisitId, on.neutralVisit.visitId);
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  const at = src.indexOf("patchedConfluence.context.visit = engine3V7Run.neutralVisit;");
  assert.ok(at > 0 && src.lastIndexOf("if (engine3V7Run.neutralVisit !== undefined)", at) > at - 120);
  // The R6 inputs (zone-feed API object, bar contract) are built only under the R6 switch.
  assert.match(src, /\.\.\.\(engine3V7R6Enabled\(process\.env\) \? \(\(\) => \{[\s\S]{0,900}r6Enabled: true, engine18ZoneRead: engine18ZoneReadDraft, engine18ZoneFeedApi: api, barContract/);
});

test("R6 switch OFF (default): the record is identical to main's (R5) with every R6 input present; the switch needs R5", () => {
  for (const mirror of [false, true]) {
    const withInputs = chopRun({ mirror, r6: false }), without = chopRun({ mirror, r6: null, withR6Inputs: false });
    assert.deepEqual(strip(withInputs), strip(without));
    assert.ok(withInputs.every((o) => o.revision === "R4+R5" && !("engine18Alert" in o) && !("engine18Shadow" in o) && !("cautions" in o.entry) && !("inZone" in o.engine18)));
    // R5 off too: R6 alone does nothing (needs the read order).
    const r6only = chopRun({ mirror, r5: false, r6: true }), none = chopRun({ mirror, r5: false, r6: false, withR6Inputs: false });
    assert.deepEqual(strip(r6only), strip(none));
  }
  for (const v of ["reclaim", "kill", "midline"]) {
    const { t0, b1 } = X.dec3Evening({ variant: v });
    const i = (hh) => Math.round((az("2026-12-03", hh) - t0) / M);
    const ex = (inputs) => (k, now) => ({ r5Enabled: true, engine22WaveStrategy: X.submicroCard(), engine18Feed: X.engine18Feed(now),
      ...(inputs ? { r6Enabled: false, engine18ZoneRead: Y.engine18ZoneRead(now), barContract: "ESZ6" } : {}) });
    const a = F.walk({ b1, t0, from: i("19:20"), to: i("20:35"), zone: X.Z5, extra: ex(true) }).outs, b = F.walk({ b1, t0, from: i("19:20"), to: i("20:35"), zone: X.Z5, extra: ex(false) }).outs;
    assert.deepEqual(strip(a), strip(b), v);
  }
  assert.equal(C.r6.enabled, false);
  assert.equal(r6Enabled({ r6Enabled: true }), false, "needs R5");
  assert.equal(r6Enabled({ r5Enabled: true, r6Enabled: true }), true);
  assert.equal(engine3V7R6Enabled({}), false); assert.equal(engine3V7R6Enabled({ ENGINE3_V7_R6_ENABLED: "yes" }), true);
  assert.equal(buildEngine3V7({}).output.direction, "WAIT");
});
