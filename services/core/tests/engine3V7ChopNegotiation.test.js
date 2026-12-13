// Engine 3 v7: CHOP = NEGOTIATION (rulebook P12; owner Dec 8 2026 17:51-17:52 AZ). Switch ENGINE3_V7_CHOP_NEGOTIATION_ENABLED
// (default OFF). Owner: "All you need to know is if price is holding above or below the midline. All chop is, is price at a
// negotiated line." Also covers the R6 removal (Dec 8 2026) and the pieces R6 shared with live code that are kept.
// SYNTHETIC fixtures only: made-up 10m shapes around a made-up zone 7,000-7,040 (midline 7,020). Every scenario has a mirror.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import * as F from "./engine3V7.fixtures.js";
import * as X from "./engine3V7R5.fixtures.js";
import { ENGINE3_V7_CONFIG as C, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { runEngine3V7Cycle, resetEngine3V7LogLimiter } from "../logic/engine3/v7/runEngine3V7.js";
import { midlineHolder, holderText, engine3V7ChopNegotiationEnabled, chopNegotiationOn, NEGOTIATION_REASON } from "../logic/engine3/v7/chopNegotiation.js";
import { readEngine18Liquidity } from "../logic/engine3/v7/sourceEngine18.js";
import { zoneGeometry } from "../logic/engine3/v7/location.js";

const Z = { low: 7000, high: 7040, midline: 7020 };
const MID = Z.midline;
const DAY = "2026-12-09";
const t0 = F.az(DAY, "07:00");
// Live settings (rulebook §6): acceptance ON, stable GO ON, room OFF.
const LIVE = { acceptanceEnabled: true, stableGoEnabled: true, roomCheckMode: "OFF" };
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const between = (outs, a, b) => outs.filter((o) => o.hhmm >= a && o.hhmm <= b);

// Quiet above the zone, a drop into it, then 10 x 10m bars whose FIRST 5m half closes 3 pts below the midline and whose
// 10m close is 3.5 pts above it (every 10m close holds above; 5m closes cross the midline twice per 10m bar = rule 10 midline
// chop), then a held 10m break below (two 10m closes beyond the band).
function holdAboveWithChop() {
  const pre = Array.from({ length: 6 }, (_, k) => ({ o: 7056 + (k % 2), c: 7056 + ((k + 1) % 2), h: 7058, l: 7054 }));
  const into = [{ o: 7056, c: 7044, h: 7057, l: 7043 }, { o: 7044, c: 7026, h: 7045, l: 7025 }];
  const chop = Array.from({ length: 10 }, () => ({ o: 7023, m: 7017, c: 7023.5, h: 7025, l: 7015.5, loMin: 4 }));
  const brk = [{ o: 7023.5, c: 7014, h: 7024, l: 7013 }, { o: 7014, c: 7012, h: 7016, l: 7010 }, { o: 7012, c: 7011, h: 7014, l: 7009 }];
  return F.from10m(t0, [...pre, ...into, ...chop, ...brk]);
}
// True 50/50: 10m closes alternate 4 pts above / below the midline (no run, no owner).
function fiftyFifty() {
  const pre = Array.from({ length: 6 }, (_, k) => ({ o: 7056 + (k % 2), c: 7056 + ((k + 1) % 2), h: 7058, l: 7054 }));
  const into = [{ o: 7056, c: 7044, h: 7057, l: 7043 }, { o: 7044, c: 7024, h: 7045, l: 7023 }];
  const alt = Array.from({ length: 10 }, (_, k) => (k % 2 === 0 ? { o: 7024, m: 7020, c: 7016, h: 7025, l: 7015 } : { o: 7016, m: 7020, c: 7024, h: 7025, l: 7015 }));
  return F.from10m(t0, [...pre, ...into, ...alt]);
}
const run = (b1, { on, mirror = false, extra = {}, to = 205, config } = {}) => F.walk({ b1: mirror ? F.mirrorBars(b1, MID) : b1, t0, from: 70, to, zone: Z,
  extra: { ...LIVE, ...(on === undefined ? {} : { chopNegotiationEnabled: on }), ...extra }, config }).outs;
const D = (mirror) => (mirror ? "SHORT" : "LONG");
const OPP = (mirror) => (mirror ? "LONG" : "SHORT");

test("hold above the midline on 10m closes while 5m closes cross it (rule 10 chop): ON = the LONG is not blocked (entry OK, GO), grade one step down with the reason; OFF = blocked as today; mirror", () => {
  for (const mirror of [false, true]) {
    const on = run(holdAboveWithChop(), { on: true, mirror }), off = run(holdAboveWithChop(), { on: false, mirror });
    // OFF (today's live): the midline chop blocks every entry in the chop window, whatever the call.
    const offWin = between(off, "08:45", "10:05");
    assert.ok(offWin.some((o) => o.evidence.midline.chop5m), "the fixture is midline chop");
    assert.ok(offWin.every((o) => o.entryOk === "no"), `OFF: no entry in the chop: ${offWin.filter((o) => o.entryOk === "yes").map(F.brief)[0]}`);
    assert.ok(offWin.some((o) => o.direction === D(mirror) && o.entryEligibility.blockers.includes("MIDLINE_CHOP_NO_ENTRY")), "OFF: the call is blocked by rule 10");
    // ON: the side holding the midline gets its GO in the chop, the chop is a caution, the grade drops at most one step.
    const onWin = between(on, "08:52", "10:05");
    const go = onWin.find((o) => o.entryOk === "yes" && o.direction === D(mirror));
    assert.ok(go && go.hhmm <= "08:52", `ON: ${D(mirror)} entry OK in the chop (${go?.hhmm})`);
    assert.ok(onWin.every((o) => o.direction === D(mirror) && o.entryOk === "yes"), `ON: the GO stays on through the chop: ${onWin.filter((o) => o.direction !== D(mirror) || o.entryOk !== "yes").map(F.brief)[0]}`);
    const live = onWin.filter((o) => o.decidedBy !== "Stable GO" || /entry OK/.test(o.reason));
    assert.ok(live.some((o) => o.entry.cautions?.some((c) => c.code === "MIDLINE_CHOP_IS_NEGOTIATION_P12")), "the rule 10 chop is a caution");
    assert.ok(onWin.every((o) => !o.entryEligibility.freshBlockersIgnoredByGo?.includes("MIDLINE_CHOP_NO_ENTRY")), "rule 10 never blocks the holder");
    const graded = onWin.find((o) => o.grading.notes.some((n) => /negotiation \(P12\)/.test(n)));
    assert.ok(graded, "grade note");
    assert.match(graded.grading.notes.find((n) => /P12/.test(n)), new RegExp(`${mirror ? "sellers" : "buyers"} hold the midline.*grade (A\\+\\+ -> A|A -> B|B -> B)`));
    assert.equal(onWin.filter((o) => o.grading.notes.filter((n) => /P12/.test(n)).length > 1).length, 0, "chop lowers the grade once, never twice");
    assert.ok(onWin.every((o) => !(o.entryEligibility.weakening ?? []).some((w) => w === "CHOP" || w === "COMPRESSION")), "chop is not a weakening sign for the holder");
    assert.equal(on.find((o) => o.hhmm === "09:00").evidence.midline.negotiation.holder, D(mirror));
    assert.match(on.find((o) => o.hhmm === "09:00").revision, /\+NEG$/);
  }
});

test("a held 10m break still hands the midline over (P3, unchanged): ON the LONG GO ends on it and the holder becomes the sellers; no LONG after it; mirror", () => {
  for (const mirror of [false, true]) {
    const on = run(holdAboveWithChop(), { on: true, mirror });
    const after = between(on, "10:21", "10:25");
    assert.ok(after.every((o) => o.direction !== D(mirror)), `no ${D(mirror)} after the held break: ${after.map(F.brief)[0]}`);
    assert.equal(on.find((o) => o.hhmm === "10:24").evidence.midline.negotiation.holder, OPP(mirror));
    const ended = on.find((o) => o.hhmm >= "10:20" && o.go && !o.go.active && o.go.endReason);
    assert.equal(ended?.go.endReason, "HELD_10M_BREAK_AGAINST");
    // A single 10m close below (10:10 bar) never flipped it: the GO was still on at 10:18.
    assert.equal(on.find((o) => o.hhmm === "10:18").direction, D(mirror));
  }
});

test("true 50/50 (10m closes alternate above / below, no owner, no run): ON = NEUTRAL 'negotiation at the midline: neither side holding yet'; no new call from either side; mirror", () => {
  for (const mirror of [false, true]) {
    // SYNTHETIC 50/50 shape built under the Dec 8 20% buffer; pinned at 20% (owner set the shared buffer back to 15% on
    // Dec 10). This test checks the P12 negotiation mechanics, not the buffer size (see engine3V7ZoneBuffer.test.js).
    const on = run(fiftyFifty(), { on: true, mirror, to: 182, config: { ...C, location: { ...C.location, bandPctOfWidth: 0.2 } } });
    const win = between(on, "09:27", "10:00");
    assert.ok(win.length > 20);
    for (const o of win) {
      assert.equal(o.direction, "NEUTRAL", F.brief(o));
      assert.equal(o.entryOk, "no");
      assert.equal(o.evidence.midline.negotiation.holder, null);
      assert.ok(o.reasonCodes.includes("NEGOTIATION_AT_MIDLINE_NEUTRAL_P12"));
      assert.ok(o.reason.startsWith(`Evidence: ${NEGOTIATION_REASON} (`), o.reason);
    }
    assert.ok(win.some((o) => o.evidence.midline.negotiation.negotiating === true && o.evidence.midline.chop5m === true));
  }
});

test("switch OFF: live record = a run with no switch given, except the shadow; no negotiation key; the shadow shows what ON would change (no live effect)", () => {
  for (const [name, b1] of [["hold above", holdAboveWithChop()], ["50/50", fiftyFifty()]]) {
    const off = run(b1, { on: false }), unset = run(b1, {}), noShadow = run(b1, { on: false, config: { ...C, chopNegotiation: Object.freeze({ ...C.chopNegotiation, shadow: false }) } });
    const strip = ({ chopNegotiationShadow, k, now, hhmm, ...o }) => o;
    assert.deepEqual(off.map(strip), unset.map(strip), `${name}: args unset = OFF`);
    assert.deepEqual(off.map(strip), noShadow.map(strip), `${name}: the shadow run never changes the live record`);
    assert.ok(off.every((o) => !("negotiation" in (o.evidence?.midline ?? {})) && !/\+NEG/.test(o.revision ?? "") && !("cautions" in (o.entry ?? {}))));
    assert.ok(off.every((o) => !o.reasonCodes.some((c) => /P12/.test(c))));
    const sh = off.filter((o) => o.chopNegotiationShadow);
    assert.ok(sh.length && sh.every((o) => o.chopNegotiationShadow.liveEffect === false && o.chopNegotiationShadow.enabled === false));
    assert.ok(noShadow.every((o) => !o.chopNegotiationShadow));
  }
  const sh = run(holdAboveWithChop(), { on: false }).find((o) => o.hhmm === "09:00").chopNegotiationShadow;
  assert.equal(sh.differs, true);
  assert.deepEqual([sh.live.entryOk, sh.wouldBe.direction, sh.wouldBe.entryOk, sh.holder.direction], ["no", "LONG", "yes", "LONG"]);
});

test("midlineHolder (unit): defense > acceptance / held-break owner > standing held break > run of >= minRunCloses10m closes; 50/50 = none", () => {
  const n = C.chopNegotiation.minRunCloses10m;
  assert.equal(n, 2);
  const acc = (side, k) => ({ side, closesInRow: k });
  assert.deepEqual(midlineHolder({ bias: { side: "SELLERS" }, acceptance: acc("BUYERS", 5), accOwner: { side: "BUYERS", source: "ACCEPTANCE" } }).direction, "SHORT");
  assert.equal(midlineHolder({ acceptance: acc("BUYERS", 1), accOwner: { side: "BUYERS", source: "ACCEPTANCE" } }).source, "ACCEPTANCE");
  assert.equal(midlineHolder({ acceptance: acc("SELLERS", 2), accOwner: { side: "SELLERS", source: "HELD_10M_BREAK" } }).source, "HELD_10M_BREAK");
  assert.deepEqual(midlineHolder({ acceptance: acc("BUYERS", 2), heldBreak: { SHORT: { standing: true, confirmCloseMs: 5 }, LONG: { standing: true, confirmCloseMs: 3 } } }).direction, "SHORT");
  assert.deepEqual(midlineHolder({ acceptance: acc("BUYERS", n) }), { direction: "LONG", source: "RUN", closesInRow: n, side: "BUYERS" });
  assert.equal(midlineHolder({ acceptance: acc("SELLERS", n - 1) }).direction, null);
  assert.equal(midlineHolder({}).direction, null);
  assert.equal(holderText({ direction: "SHORT", source: "RUN", closesInRow: 3 }), "sellers hold the midline (run of 3 completed 10m closes)");
  assert.equal(holderText({ direction: null }), "neither side holding the midline");
});

test("switch: ENGINE3_V7_CHOP_NEGOTIATION_ENABLED (default OFF; args win); config labelled; runEngine3V7Cycle reads it", () => {
  assert.equal(engine3V7ChopNegotiationEnabled({}), false);
  for (const v of ["yes", "true", "on", "1", " YES "]) assert.equal(engine3V7ChopNegotiationEnabled({ ENGINE3_V7_CHOP_NEGOTIATION_ENABLED: v }), true);
  assert.equal(engine3V7ChopNegotiationEnabled({ ENGINE3_V7_CHOP_NEGOTIATION_ENABLED: "no" }), false);
  assert.equal(C.chopNegotiation.enabled, false);
  assert.equal(chopNegotiationOn({}, C), false); assert.equal(chopNegotiationOn({ chopNegotiationEnabled: true }, C), true);
  assert.equal(ENGINE3_V7_PROVENANCE["chopNegotiation.enabled"], "OWNER_LOCKED");
  assert.equal(ENGINE3_V7_PROVENANCE["chopNegotiation.minRunCloses10m"], "PRE_REGISTERED");
  assert.equal(ENGINE3_V7_PROVENANCE["chopNegotiation.chopGradeSteps"], "OWNER_LOCKED");
  resetEngine3V7LogLimiter();
  const b1 = holdAboveWithChop();
  const now = t0 + 120 * F.M + 30000;
  const args = { engine26LocationCandidate: F.candidate(Z), engine26ReactionHandoff: F.handoff(), bars1m: b1.filter((b) => b.time * 1000 < now), bars5m: F.to5m(b1).filter((b) => b.time * 1000 < now), evaluationTimeMs: now, ...LIVE };
  const io = { load: () => ({ found: false, state: null, reasonCode: "NO_STATE" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: () => {}, nowMs: now };
  const prev = process.env.ENGINE3_V7_CHOP_NEGOTIATION_ENABLED;
  try {
    delete process.env.ENGINE3_V7_CHOP_NEGOTIATION_ENABLED;
    assert.doesNotMatch(runEngine3V7Cycle({ args, ...io }).output.revision, /\+NEG/);
    process.env.ENGINE3_V7_CHOP_NEGOTIATION_ENABLED = "yes";
    const o = runEngine3V7Cycle({ args, ...io }).output;
    assert.match(o.revision, /\+NEG/); assert.equal(o.chopNegotiationShadow, undefined);
    assert.doesNotMatch(runEngine3V7Cycle({ args: { ...args, chopNegotiationEnabled: false }, ...io }).output.revision, /\+NEG/, "args win");
  } finally { if (prev === undefined) delete process.env.ENGINE3_V7_CHOP_NEGOTIATION_ENABLED; else process.env.ENGINE3_V7_CHOP_NEGOTIATION_ENABLED = prev; }
});

test("R6 removed (Dec 8 2026): no switch, no config, no inZone read, no chop modes, no neutral visit; nothing in v7 or the snapshot reads it", () => {
  assert.equal("r6" in C, false);
  assert.ok(!Object.keys(ENGINE3_V7_PROVENANCE).some((k) => k.startsWith("r6.")));
  const dir = new URL("../logic/engine3/v7/", import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = fs.readFileSync(new URL(f, dir), "utf8");
    assert.ok(!/ENGINE3_V7_R6_ENABLED|r6Enabled|config\.r6\b|chopMode|midlineDefenseRead|r6GradeAdjust|readEngine18InZone|neutralVisitOf/.test(src), `${f} still has R6 code`);
  }
  const snap = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  assert.ok(!/ENGINE3_V7_R6_ENABLED|engine3V7R6Enabled|neutralVisit/.test(snap));
});

test("kept from R6 (live code uses it): one shared Submicro reader for Engine 3 and Engine 4 v8; strict Engine 18 votes for the pre-open brief", async () => {
  const s22 = await import("../logic/engine3/v7/sourceEngine22.js");
  assert.equal(s22.readEngine22SubmicroCard, s22.readSubmicroCard);
  const e4 = fs.readFileSync(new URL("../logic/engine4/v8/runEngine4V8.js", import.meta.url), "utf8");
  assert.match(e4, /import \{ readSubmicroCard \} from "\.\.\/\.\.\/engine3\/v7\/sourceEngine22\.js"/);
  const G = zoneGeometry(X.Z5), NOW = F.az("2026-12-03", "20:31");
  const lv = (mid, strictVotes) => readEngine18Liquidity({ engine18Feed: X.engine18Feed(NOW, { mid }), g: G, now: NOW, strictVotes }).data.levels.find((l) => l.level === "MIDLINE").state;
  assert.deepEqual(C.r5.engine18Votes, ["DEFENDED", "UNDEFENDED", "FAILING", "BROKEN", "ACCUMULATION"]);
  assert.equal(lv("DISTRIBUTION_RECLAIMED", true), "NOT_READ");
  for (const v of C.r5.engine18Votes.filter((x) => x !== "FAILING")) assert.equal(lv(v, true), v);
  assert.equal(lv("DEFENDED_FAILING", true), "NOT_READ");
  assert.equal(lv("DISTRIBUTION_RECLAIMED", false), "DISTRIBUTION_RECLAIMED", "the default (R5 live) reading is unchanged");
});
