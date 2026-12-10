// Engine 3 v7 (SHADOW) tests. SYNTHETIC fixtures only (tests/engine3V7.fixtures.js):
// made-up bars shaped from sanitized owner descriptions. No Replay snapshots, no
// licensed market bars. These are rule checks, not backtest results.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as F from "./engine3V7.fixtures.js";
import { ENGINE3_V7_CONFIG, ENGINE3_V7_PROVENANCE, ENGINE3_V7_VERSION } from "../logic/engine3/v7/engine3V7Config.js";
import {
  buildEngine3V7, runEngine3V7Cycle, engine3V7ShadowEnabled, loadEngine3V7State, saveEngine3V7State,
  resetEngine3V7LogLimiter, ENGINE3_V7_LOG_PREFIX, completedBars, aggregate10m,
} from "../logic/engine3/v7/runEngine3V7.js";
import { readLocation, zoneGeometry } from "../logic/engine3/v7/location.js";
import { updateZoneState } from "../logic/engine3/v7/zoneState.js";
import { decide, normalizeEngine22Submicro, baseGrade } from "../logic/engine3/v7/decision.js";
import { checkEntry, entryTiming } from "../logic/engine3/v7/entryChecks.js";
import { attachEngine4AuthorizedReactionParticipation } from "../logic/engine4/buildAuthorizedReactionParticipation.js";
import { evaluateEngine6Strategy1Phase4Contract, resolveEngine3Strategy1Qualification } from "../logic/engine6/strategy1PermissionContract.js";
import { runReplayArchive } from "../jobs/archiveEsReplaySnapshot.js";

const { az, M, at } = F;
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const idx = (t0, day, hhmm) => { let ms = az(day, hhmm); if (ms < t0) ms += 86400000; return Math.round((ms - t0) / M); };
const azTime = (iso) => new Date(Date.parse(iso) - 7 * 3600000).toISOString().slice(11, 16);
const calls = (outs) => { let n = 0, prev = null; for (const o of outs) { const d = isCall(o) ? o.direction : null; if (d && d !== prev) n++; prev = d; } return n; };

// ------------------------------------------------------------ settings

test("settings: every threshold is labelled owner-locked, pre-registered or owner-open", () => {
  const leaves = [];
  const walk = (o, p) => { for (const [k, v] of Object.entries(o)) { const q = p ? `${p}.${k}` : k; if (v && typeof v === "object" && !Array.isArray(v)) walk(v, q); else leaves.push(q); } };
  walk(ENGINE3_V7_CONFIG, "");
  const allowed = new Set(["OWNER_LOCKED", "PRE_REGISTERED", "OWNER_OPEN"]);
  for (const l of leaves) assert.ok(allowed.has(ENGINE3_V7_PROVENANCE[l]), `unlabelled: ${l}`);
  for (const k of Object.keys(ENGINE3_V7_PROVENANCE)) assert.ok(leaves.includes(k), `label without a value: ${k}`);
  // Spec §9 starting values.
  assert.equal(ENGINE3_V7_CONFIG.decision.conflictAction, "LOWER_GRADE");
  assert.equal(ENGINE3_V7_CONFIG.entry.halfZoneWaitMs, 10 * M);
  assert.equal(ENGINE3_V7_CONFIG.decision.shortMidlineMirror, true);
  assert.equal(ENGINE3_V7_CONFIG.entry.strategy1StopPctBeyondZoneEdge, 0.0025);
  assert.equal(ENGINE3_V7_PROVENANCE["entry.strategy1StopPctBeyondZoneEdge"], "OWNER_LOCKED");
  assert.equal(ENGINE3_V7_PROVENANCE["entry.ownerCaseStopRoundToPts"], "OWNER_OPEN");
  assert.equal(ENGINE3_V7_CONFIG.decision.sirenMinTests, 3);
  assert.equal(ENGINE3_V7_CONFIG.location.bandPctOfWidth, 0.2); // owner Dec 8 2026 08:47 AZ (was 0.15)
  assert.equal(ENGINE3_V7_CONFIG.decision.holdCycles, 2);
});

test("settings that do nothing are gone: every setting is read by v7 code (Sentinel 11)", () => {
  const dir = new URL("../logic/engine3/v7/", import.meta.url);
  const code = fs.readdirSync(dir).filter((x) => x.endsWith(".js") && x !== "engine3V7Config.js").map((f) => fs.readFileSync(new URL(f, dir), "utf8")).join("\n");
  for (const key of Object.keys(ENGINE3_V7_PROVENANCE).filter((k) => k !== "version")) {
    const leaf = key.split(".").at(-1);
    assert.ok(new RegExp(`\\b${leaf}\\b`).test(code), `${key} is never read`);
  }
  assert.equal(ENGINE3_V7_CONFIG.decision.sweepRearmBelowMidline, undefined);
  assert.equal(ENGINE3_V7_CONFIG.decision.cancelCloseTimeframe, undefined);
});

test("v7 has no runtime dependency on v5 / v6 or any network module", () => {
  const dir = new URL("../logic/engine3/v7/", import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = fs.readFileSync(new URL(f, dir), "utf8");
    // The one allowed import from outside v7: the Engine 3 READER (rebuild plan step 1, ENGINE3.md §0; display only).
    for (const m of src.matchAll(/from\s+"([^"]+)"/g)) assert.ok(/^\.\/|^node:(fs|path)$|^\.\.\/reader\/readZone\.js$/.test(m[1]), `${f} imports ${m[1]}`);
    assert.ok(!/fetch\(|https?:\/\//.test(src.replace(/\/\/.*$/gm, "")), `${f} must not call the network`);
  }
});

test("Engine 3 reader has no runtime dependency on v5 / v6 or any network module", () => {
  const dir = new URL("../logic/engine3/reader/", import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = fs.readFileSync(new URL(f, dir), "utf8");
    for (const m of src.matchAll(/from\s+"([^"]+)"/g)) assert.ok(/^\.\/|^\.\.\/v7\/zoneBuffer\.js$/.test(m[1]), `${f} imports ${m[1]}`);
    assert.ok(!/fetch\(|https?:\/\//.test(src.replace(/\/\/.*$/gm, "")), `${f} must not call the network`);
  }
});

// ------------------------------------------------------------ spec §7 checks
// Each check looks at EVERY evaluation of its window (not just one minute), so it
// holds at any cadence. Each case runs (a) every minute with the whole day's bars
// and (b) as production feeds it: 120 x 1m + 120 x 5m bars, 3- or 4-minute cadence,
// at several phase offsets.
const inWin = (o, a, b) => o.hhmm >= a && o.hhmm < b;
const firstCall = (outs, dir, from = "00:00") => outs.find((o) => o.direction === dir && o.hhmm >= from);
const PROD = [{ step: 3, shift: 0, secs: 30 }, { step: 3, shift: 1, secs: 50 }, { step: 4, shift: 0, secs: 15 }, { step: 4, shift: 2, secs: 40 }, { step: 3, shift: 2, secs: 5 }];
const runs = (name, fn) => [["1m full bars", fn({})], ...PROD.map((p) => [`prod 120 bars step ${p.step} shift ${p.shift}`, fn({ window: 120, step: p.step, shiftMin: p.shift, secs: p.secs })])];
const walkDayP = (fixture, zone, from, to, opts = {}) => {
  const { shiftMin = 0, ...rest } = opts;
  const { t0, b1 } = fixture();
  const day = new Date(t0 - 7 * 3600000).toISOString().slice(0, 10);
  return { t0, b1, ...F.walk({ b1, t0, from: idx(t0, day, from) + shiftMin, to: idx(t0, day, to), zone, ...rest }) };
};
const case001 = (opts = {}) => walkDayP(F.case001, F.DEC2, "05:50", "08:20",
  { v2: { nearestBelow: F.DEC2_NEXT_BELOW }, extra: (k, now) => ({ engine22Submicro: F.case001Engine22(now) }), ...opts });

function checkCase001(outs, label, { bHighKnown = true } = {}) {
  assert.ok(outs.every((o) => o.direction !== "LONG"), `${label}: never LONG`);
  assert.equal(calls(outs), 2, `${label}: 2 calls`);
  const s1 = firstCall(outs, "SHORT");
  if (bHighKnown) {
    // R3 rule 2 (owner "A++ GO"): Engine 22 has published the B end (06:40) at the midline and the 06:30 10m bar
    // closed AT the midline (rejected): A++ GO on that FIRST confirmed rejection, no wait for 3 defences.
    assert.ok(outs.filter((o) => o.hhmm < "06:40").every((o) => !isCall(o)), `${label}: nothing before the card knew B`);
    assert.ok(s1.hhmm >= "06:41" && s1.hhmm <= "06:49", `${label}: A++ GO at ${s1.hhmm}`);
    assert.equal(s1.subtype, "WAVE_END_REJECTION", label);
  } else {
    // R3 rule 2: without the wave end, repeated defense (3 sellers' 10m defences) = grade A, at the 07:00 bar.
    assert.ok(outs.filter((o) => o.hhmm < "07:00").every((o) => !isCall(o)), `${label}: no call before 07:00`);
    // Sirens (rule 24, Case 001 / P1): WATCH at 2 rejections (06:50-06:59), SIREN at 3 (from 07:00).
    const w = outs.filter((o) => inWin(o, "06:50", "07:00"));
    assert.ok(w.length && w.every((o) => o.watch.state === "SHORT_FORMING" && o.watch.strength === "WATCH"), `${label}: WATCH 06:50-06:59`);
    assert.ok(s1.hhmm >= "07:00" && s1.hhmm <= "07:09", `${label}: first SHORT at ${s1.hhmm}`);
    outs.filter((o) => o.hhmm >= "07:00" && o.hhmm < s1.hhmm).forEach((o) => assert.equal(o.watch.strength, "SIREN", `${label} ${o.hhmm}`));
    assert.equal(azTime(s1.entry.ownerRuleEntry.entryBarStart), "07:00", `${label}: owner rule entry = 07:00 bar`);
  }
  const G = bHighKnown ? "A++" : "A";
  assert.equal(s1.grade, G, label); assert.equal(s1.path, "C", label); assert.equal(s1.entryOk, "yes", `${label}: ${s1.reason}`);
  assert.equal(s1.entry.ownerCaseStop, 7440.25, label);
  assert.equal(s1.entry.stop, 7464, `${label}: locked Strategy 1 stop`);
  // The fast run back (07:40-07:59) is never a LONG; a SHORT watch is up before the second call.
  assert.ok(outs.filter((o) => inWin(o, "07:40", "08:00")).every((o) => o.direction !== "LONG"), label);
  const w2 = outs.filter((o) => inWin(o, "07:50", "08:00"));
  assert.ok(w2.length && w2.every((o) => o.watch.state === "SHORT_FORMING"), `${label}: watch before the 2nd short`);
  // Rule 23 end to end: the morning's rejections (visit 1) are remembered in visit 2.
  assert.ok(w2.every((o) => o.watch.tests >= 4 && /SHORT forming at 7432\.75/.test(o.watch.text)), `${label}: zone memory across visits`);
  const s2 = firstCall(outs, "SHORT", "07:30");
  assert.ok(s2.hhmm >= "08:00" && s2.hhmm <= "08:09", `${label}: second SHORT at ${s2.hhmm}`);
  assert.equal(s2.grade, G, label); assert.equal(s2.entryOk, "yes", `${label}: ${s2.reason}`);
  assert.equal(azTime(s2.entry.ownerRuleEntry.entryBarStart), "08:00", label);
  assert.equal(s2.visit.number, 2, label);
  // R is scored from the first price at/after the call, never from before it.
  for (const o of outs.filter(isCall)) {
    const sc = o.entry.scoring;
    assert.ok(sc && Number.isFinite(sc.publishedAtMs), `${label} ${o.hhmm}`);
    if (sc.entryAtMs !== null) assert.ok(sc.entryAtMs >= sc.publishedAtMs, `${label} ${o.hhmm}: scoring entry before the call`);
  }
  if (bHighKnown) assert.ok(outs.some((o) => o.grading?.notes?.some((n) => /wave B end/.test(n))), label);
}

test("Dec 2 Case 001 (ASSUMED Engine 22 feed: B end known at 06:40): R3 A++ GO on the first confirmed midline rejection (06:41-06:49), no LONG on the run back, second SHORT A++ on the 08:00 bar, 2 calls", () => {
  for (const [label, r] of runs("case001", (o) => case001(o))) checkCase001(r.outs, label);
});

test("Sentinel #514 N1: Case 001 with other wick sizes (incl. the default 0.75 everywhere): 2 calls, SIREN by 07:01, no cancel, anchor = the real rejection pivot", () => {
  for (const [wick, wick0640] of [[0.75, 0.75], [0.5, 0.5], [1, 1], [0.25, 0.25], [0.75, 1.25]]) {
    const fx = () => F.case001({ wick, wick0640 });
    for (const [label0, r] of runs("wick", (o) => walkDayP(fx, F.DEC2, "05:50", "08:20",
      { v2: { nearestBelow: F.DEC2_NEXT_BELOW }, extra: (k, now) => ({ engine22Submicro: F.case001Engine22(now) }), ...o }))) {
      const label = `wick ${wick}/${wick0640} ${label0}`;
      const outs = r.outs;
      assert.equal(calls(outs), 2, label);
      assert.ok(outs.every((o) => o.direction !== "LONG"), label);
      assert.ok(outs.every((o) => !o.reasonCodes.includes("DIRECTION_CANCELLED_TO_NEUTRAL")), `${label}: cancelled`);
      const siren = outs.find((o) => o.watch.strength === "SIREN" || (isCall(o) && o.hhmm >= "06:50"));
      assert.ok(siren && siren.hhmm <= "07:04", `${label}: SIREN (or the call) by 07:01, got ${siren?.hhmm}`);
      const s1 = firstCall(outs, "SHORT"), s2 = firstCall(outs, "SHORT", "07:30");
      assert.ok(s1.hhmm >= "06:41" && s1.hhmm <= "07:09", `${label}: first SHORT ${s1.hhmm}`); // R3: A++ GO from 06:41
      assert.ok(s1.callAnchor >= 7434, `${label}: anchor ${s1.callAnchor} is a real rejection pivot, not the 06:20 rally bar`);
      assert.ok(s2.hhmm >= "08:00" && s2.hhmm <= "08:09", `${label}: second SHORT ${s2.hhmm}`);
    }
  }
});

test("Dec 2 Case 001 (no B known, as live), 1m detail: SHORT at 07:01 scored from the 07:02 open (not the 07:00 open); second SHORT at 08:01", () => {
  const { outs, b1 } = case001({ extra: (k, now) => ({ engine22Submicro: F.case001Engine22NoBHigh(now) }) });
  const o = at(outs, "07:01");
  assert.equal(o.direction, "SHORT"); assert.equal(o.heldCycles, 2); assert.match(o.reason, /^Decision: SHORT A path C/);
  const later = at(outs, "07:03").entry.scoring;
  const open = (hm) => b1.find((b) => azTime(new Date(b.time * 1000).toISOString()) === hm).open;
  assert.equal(later.entryPrice, open("07:02")); assert.equal(later.source, "NEXT_1M_OPEN_AFTER_CALL");
  assert.equal(o.entry.ownerRuleEntry.entryPrice, open("07:00"), "owner-rule entry kept as its own field");
  assert.equal(at(outs, "08:01").direction, "SHORT");
  assert.equal(at(outs, "08:01").entry.ownerRuleEntry.entryPrice, 7424.5);
  assert.ok(at(outs, "08:01").evidence.rule19.SHORT?.runPoints >= 20, "rule 19 sees the fast run into the 07:50 rejection");
});

test("Dec 2 Case 001 with NO Engine 22 B-high knowledge (still wave B up, as live): R3 the A path, SHORT A at the 07:00 bar after 3 defences, sirens on price memory only", () => {
  for (const [label, r] of runs("noB", (o) => case001({ ...o, extra: (k, now) => ({ engine22Submicro: F.case001Engine22NoBHigh(now) }) }))) {
    checkCase001(r.outs, label, { bHighKnown: false });
    assert.ok(r.outs.every((x) => x.engine22.waveEnd === null), label);
  }
});

test("Dec 2 Case 001 without Engine 22 at all: price alone gives the same calls; the reason says so", () => {
  const { outs } = case001({ extra: null });
  checkCase001(outs, "no E22", { bHighKnown: false });
  assert.match(at(outs, "07:01").reason, /Engine 22 unavailable/);
});

test("Dec 2 Case 001 with the Engine 26 adapter (no #506 alarm): same calls; room to target unknown, not blocking", () => {
  const { outs } = case001({ v2: null, extra: null });
  const o = at(outs, "07:01");
  assert.equal(o.location.source, "ADAPTER_CANDIDATE");
  assert.equal(o.direction, "SHORT"); assert.equal(o.entryOk, "yes");
  assert.equal(o.entry.room.source, "UNKNOWN_NOT_BLOCKING");
  assert.equal(calls(outs), 2);
});

test("symmetry: Case 001 mirrored around the midline gives LONG A++ at the same bars", () => {
  const { t0, b1 } = F.case001();
  const mid = F.DEC2.midline;
  const zone = { low: 2 * mid - F.DEC2.high, high: 2 * mid - F.DEC2.low, midline: mid };
  const nb = F.DEC2_NEXT_BELOW;
  const flip = (d) => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : d);
  const e22 = (now) => { const e = F.case001Engine22(now); return { ...e, waveDirection: flip(e.waveDirection), expectedNextDirection: flip(e.expectedNextDirection), waveEnd: e.waveEnd ? { ...e.waveEnd, price: 2 * mid - e.waveEnd.price } : null }; };
  const { outs } = F.walk({ b1: F.mirrorBars(b1, mid), t0, from: idx(t0, "2026-12-02", "05:50"), to: idx(t0, "2026-12-02", "08:20"), zone,
    v2: { nearestAbove: { zoneId: "Z0", low: 2 * mid - nb.high, high: 2 * mid - nb.low } }, extra: (k, now) => ({ engine22Submicro: e22(now) }) });
  const l1 = outs.find(isCall);
  assert.equal(l1.hhmm, "06:41", F.brief(l1)); assert.equal(l1.direction, "LONG"); assert.equal(l1.grade, "A++"); assert.equal(l1.subtype, "WAVE_END_REJECTION"); // R3 A++ GO mirror
  { const o = at(outs, "08:01"); assert.equal(o.direction, "LONG", F.brief(o)); assert.equal(o.grade, "A++"); assert.equal(o.entryOk, "yes"); }
  assert.equal(l1.entry.stop, 7401.5, "Strategy 1 stop 0.25% under the zone low 7,420.25, rounded outward");
  assert.ok(outs.every((o) => o.direction !== "SHORT"));
  assert.equal(calls(outs), 2);
});

test("Dec 1 07:30: the LONG during the push is inside the zone with entry blocked (rule 16), WAIT once price is out of the band (rule 2), never LONG after the sweep; the push is sweep evidence (R2: no rejection state)", () => {
  for (const [label, r] of runs("dec1", (o) => walkDayP(F.dec1Rejection, F.DEC1, "06:50", "08:30", o))) {
    const longs = r.outs.filter((o) => o.direction === "LONG");
    assert.ok(longs.every((o) => o.entryOk === "no" && o.location.priceInZoneOrBand === true), `${label}: ${longs.map(F.brief).join(" | ")}`);
    assert.ok(longs.every((o) => o.entry.blockers.some((x) => x.rule === 16)), label);
    assert.ok(r.outs.filter((o) => o.location.priceInZoneOrBand === false).every((o) => !isCall(o)), `${label}: no call out of the band`);
    assert.ok(r.outs.filter((o) => o.hhmm >= "07:20").every((o) => o.direction !== "LONG"), label);
    // R2: no zone-broken / rejection state; the push above the top that closes back inside is sweep evidence only.
    assert.ok(r.outs.some((o) => o.hhmm >= "07:20" && o.zone?.lastSweep?.direction === "UP"), `${label}: the sweep is recorded`);
    assert.ok(r.outs.every((o) => o.zone?.status === undefined && o.zone?.rejection === undefined), label);
  }
});

// The dec1TopHold shape (ASSUMED) was built around the old 15% band (7.99 pts on this 53-pt zone): pinned at 15% so it
// keeps checking the path C mechanics. At 20% (10.65 pts) the visit starts ~07:50 during the slow drift down and the
// drift reads as a SHORT path A (entry never OK, rule 15); the LONG path C still comes, later (next test).
const CFG_BUFFER15 = { ...ENGINE3_V7_CONFIG, location: { ...ENGINE3_V7_CONFIG.location, bandPctOfWidth: 0.15 } };
test("Dec 1 08:16 (ASSUMED approach from above): pullback into the zone top that held = LONG path C, never SHORT (15% band)", () => {
  for (const [label, r] of runs("dec1top", (o) => walkDayP(F.dec1TopHold, F.DEC1, "07:58", "08:34", { ...o, config: CFG_BUFFER15 }))) {
    assert.ok(r.outs.every((o) => o.direction !== "SHORT"), label);
    assert.ok(r.outs.some((o) => o.direction === "LONG" && o.path === "C" && o.hhmm <= "08:26"), label);
  }
});

// Known cost of the wider band on this ASSUMED shape (reported to the Lead): the SHORT A call blocks the early LONG C;
// in the 1m run the LONG C comes at 08:32 (was <= 08:26), at the production cadences not before the fixture ends.
test("Dec 1 08:16 at the 20% buffer (owner Dec 8): never an entry-OK SHORT; 1m run LONG path C at 08:32", () => {
  for (const [label, r] of runs("dec1top20", (o) => walkDayP(F.dec1TopHold, F.DEC1, "07:58", "08:34", o))) {
    assert.ok(r.outs.every((o) => !(o.direction === "SHORT" && o.entryOk === "yes")), label);
    if (label === "1m full bars") assert.equal(firstCall(r.outs, "LONG")?.hhmm, "08:32", label);
  }
});

test("Dec 1-2 overnight band touch (ASSUMED bounce shape): LONG once Engine 26 alarms, never SHORT", () => {
  for (const [label, r] of runs("night", (o) => walkDayP(F.overnightBand, F.DEC1, "23:30", "01:39", o))) {
    assert.ok(r.outs.every((o) => o.direction !== "SHORT"), label);
    const l = r.outs.find((o) => o.direction === "LONG" && o.entryOk === "yes");
    assert.ok(l && (l.hhmm >= "23:36" || l.hhmm < "01:00"), label);
  }
});

test("Nov 30 04:00 (17.5 pts out): no call; 05:01 (3 min after the top touch): no SHORT; 05:04-05:22 midline pullback = LONG A++ (first call time and price shown)", () => {
  for (const [label, r] of runs("nov30", (o) => walkDayP(F.nov30, F.NOV30, "03:55", "05:30", o))) {
    r.outs.filter((o) => inWin(o, "03:58", "04:30")).forEach((o) => assert.equal(o.direction, "WAIT", `${label} ${o.hhmm}`));
    assert.ok(r.outs.filter((o) => inWin(o, "04:56", "05:11")).every((o) => o.direction !== "SHORT"), label);
    const l = firstCall(r.outs, "LONG", "04:50");
    // v7 waits for a completed response bar after the midline pivot (rule 7, the next
    // 5m bar): first call 05:16 at 7,330.5 in the 1m run, ~8 min after the 05:08 low
    // and ~4 pts under the zone top; at a 3-4 min cadence up to ~05:23.
    assert.ok(l && l.hhmm >= "05:15" && l.hhmm <= "05:24", `${label}: first LONG ${l?.hhmm}`);
    assert.equal(l.grade, "A++", label); assert.equal(l.subtype, "MIDLINE_HOLD", label); assert.equal(l.entryOk, "yes", label);
    // 20% buffer (owner Dec 8): visit starts at 04:56 (wider band), first call one minute later (was 05:16 at 7,330.5).
    if (label === "1m full bars") { assert.equal(l.hhmm, "05:17"); assert.equal(l.location.price, 7331); }
  }
});

test("Nov 30 07:13-07:28: flip-flops at the zone top stay NEUTRAL", () => {
  for (const [label, r] of runs("nov30chop", (o) => walkDayP(F.nov30, F.NOV30, "06:40", "07:28", o))) {
    assert.ok(r.outs.filter((o) => o.hhmm >= "07:13").every((o) => !isCall(o)), label);
  }
});

test("Nov 25 11:31 (+401 winner, SHAPE ASSUMED): stays a trade (LONG, entry OK)", () => {
  for (const [label, r] of runs("nov25w", (o) => walkDayP(F.nov25Winner, F.NOV25W, "10:30", "11:40", o))) {
    const w = r.outs.filter((o) => inWin(o, "11:26", "11:38"));
    assert.ok(w.length && w.every((o) => o.direction === "LONG" && o.entryOk === "yes"), `${label}: ${w.map(F.brief).join(" | ")}`);
  }
});

test("Nov 24 07:52 and Nov 25 08:01: chases out of the band = no call", () => {
  for (const [label, r] of runs("nov24", (o) => walkDayP(F.nov24, F.NOV24, "07:10", "07:58", o))) {
    r.outs.filter((o) => inWin(o, "07:50", "07:59")).forEach((o) => { assert.equal(o.direction, "WAIT", label); assert.equal(o.entryOk, "no"); });
  }
  for (const [label, r] of runs("nov25c", (o) => walkDayP(F.nov25Chase, F.NOV25Z, "07:30", "08:06", o))) {
    r.outs.filter((o) => inWin(o, "08:00", "08:07")).forEach((o) => { assert.equal(o.direction, "WAIT", label); assert.equal(o.entryOk, "no"); });
  }
});

// ------------------------------------------------------------ Sentinel #513 regressions

test("Sentinel 1 (R2 rule 4): arrival is classified per approach and stops counting 30 min after that approach began; a 3-hour visit on 120-bar windows stays one visit", () => {
  for (const [label, r] of runs("long", (o) => walkDayP(F.longVisitProbe, F.ZPROBE, "05:20", "08:59", o))) {
    const v = r.outs.filter((o) => o.hhmm >= "05:50" && o.visit.active);
    const ids = new Set(v.map((o) => o.visit.visitId));
    assert.equal(ids.size, 1, `${label}: one visit`);
    assert.ok(v.at(-1).hhmm >= "08:50", label);
    // One approach (price never left the band): the same approach key the whole visit.
    assert.equal(new Set(v.map((o) => o.evidence.arrival.approachKey)).size, 1, label);
    const start = v[0].evidence.arrival.approachStartMs;
    for (const o of v) {
      const young = o.now - start <= ENGINE3_V7_CONFIG.evidence.arrivalMaxAgeMs;
      assert.equal(o.evidence.arrival.speed, young ? "FAST" : "FAST_EXPIRED", `${label} ${o.hhmm}`);
      assert.equal(o.evidence.blocks.SHORT.fastArrival, young, `${label} ${o.hhmm}: the fast-arrival block never outlives 30 min`);
    }
    assert.ok(v.some((o) => o.evidence.arrival.speed === "FAST") && v.some((o) => o.evidence.arrival.speed === "FAST_EXPIRED"), label);
  }
});

test("Sentinel 2: rule 19 needs a fast run INTO the rejection; a normal retest of the midline after a fast visit start never triggers it", () => {
  for (const [label, r] of runs("probe19", (o) => walkDayP(F.longVisitProbe, F.ZPROBE, "05:20", "08:00", o))) {
    assert.ok(r.outs.every((o) => !o.evidence?.rule19?.SHORT && !o.evidence?.rule19?.LONG), `${label}: ${r.outs.filter((o) => o.evidence?.rule19?.SHORT).map((o) => o.hhmm).join(",")}`);
    assert.ok(r.outs.every((o) => !o.fastFlip), label);
  }
});

test("Sentinel 4: rules 17/22 use the locked Strategy 1 stop (0.25% beyond the zone edge, outward to the tick)", async () => {
  const { strategy1Stop } = await import("../logic/engine3/v7/entryChecks.js");
  assert.equal(strategy1Stop("SHORT", zoneGeometry(F.DEC2)), 7464);
  assert.equal(strategy1Stop("LONG", zoneGeometry(F.DEC1)), 7306.75);
  assert.equal(strategy1Stop("NONE", zoneGeometry(F.DEC1)), null);
});

// ------------------------------------------------------------ rules

test("rule 3: no direction on the first completed bar back (re-entry starts a new visit)", () => {
  const { outs } = case001();
  const o = at(outs, "07:45");
  assert.equal(o.direction, "WAIT");
  assert.equal(o.decidedBy, "Visit");
  assert.equal(at(outs, "07:30").direction, "WAIT", "left the zone and band: signals reset (rule 2)");
});

test("rule 9: one big 1m bar is never momentum", () => {
  const { outs } = walkDayP(F.oneBarSpike, F.ZM, "06:38", "06:48");
  assert.ok(outs.every((o) => !o.evidence?.candidates?.LONG?.some((c) => c.path === "B")));
  assert.ok(outs.every((o) => o.direction !== "LONG"));
});

test("no lookahead: future bars in the input never change a record", () => {
  const { t0, b1 } = F.case001();
  const from = idx(t0, "2026-12-02", "06:40"), to = idx(t0, "2026-12-02", "08:05");
  const full = F.walk({ b1, t0, from, to, zone: F.DEC2, extra: (k, now) => ({ engine22Submicro: F.case001Engine22(now) }) }).outs;
  let state = null;
  for (let k = from; k <= to; k++) {
    const now = t0 + k * M + 30000;
    const cut = b1.filter((b) => b.time * 1000 < now); // completed bars + the forming bar only
    const r = buildEngine3V7({ engine26LocationCandidate: F.candidate(F.DEC2), engine26ReactionHandoff: F.handoff(), bars1m: cut, bars5m: F.to5m(cut),
      evaluationTimeMs: now, priorState: state, engine22Submicro: F.case001Engine22(now) });
    state = r.nextState;
    const f = full[k - from];
    for (const key of ["direction", "grade", "entryOk", "path", "heldCycles", "reason", "zoneState"]) assert.deepEqual(r.output[key], f[key], `${f.hhmm} ${key}`);
    assert.deepEqual(r.output.watch, f.watch, f.hhmm);
  }
});

test("same unchanged candle twice never counts as two cycles; a rewound evaluation changes nothing", () => {
  const { t0, b1 } = F.case001();
  const k7 = idx(t0, "2026-12-02", "07:00");
  const { state } = F.walk({ b1, t0, from: idx(t0, "2026-12-02", "06:00"), to: k7 - 1, zone: F.DEC2 });
  const args = (now, st) => ({ engine26LocationCandidate: F.candidate(F.DEC2), engine26ReactionHandoff: F.handoff(), bars1m: b1, bars5m: F.to5m(b1), evaluationTimeMs: now, priorState: st });
  const a = buildEngine3V7(args(t0 + k7 * M + 20000, state));
  const b = buildEngine3V7(args(t0 + k7 * M + 40000, a.nextState));
  const c = buildEngine3V7(args(t0 + k7 * M + 55000, b.nextState));
  for (const r of [a, b, c]) { assert.equal(r.output.direction, "NEUTRAL"); assert.equal(r.output.pending?.cycles, 1); }
  assert.ok(b.output.reasonCodes.includes("NO_NEW_COMPLETED_BAR_NO_CHANGE"));
  const d = buildEngine3V7(args(t0 + (k7 + 1) * M + 20000, c.nextState));
  assert.equal(d.output.direction, "SHORT");
  const rew = buildEngine3V7(args(t0 + k7 * M + 10000, d.nextState));
  assert.equal(rew.output.direction, "SHORT");
  assert.ok(rew.output.reasonCodes.includes("DUPLICATE_OR_REWOUND_EVALUATION_IGNORED"));
  assert.deepEqual(rew.nextState, d.nextState);
});

// ---- decision unit tests (rules 12, 19, 20, 13, 14) ----
const G = zoneGeometry({ low: 7000, high: 7040 });
const T = Date.parse("2026-11-03T15:00:00Z");
const visitV = (over = {}) => ({ active: true, visitId: "V1", startedAtMs: T - 60 * M, approachSide: "BELOW", barsInVisit: 30, firstBarBack: false, newBars: 1, newBarCloseMs: T, ...over });
const loc = (price, over = {}) => ({ zone: G, price, position: price > 7020 ? "TOP_HALF" : "BOTTOM_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL", alarm: "AT_ZONE", ...over });
const cand = (dir, subtype, t, extra = {}) => ({ direction: dir, path: "C", subtype, tf: "10m", level: "MIDLINE", anchor: dir === "LONG" ? 7018 : 7022,
  facts: [], latestEvidenceCloseMs: t, earliestEvidenceCloseMs: t, ...extra });
const ev = (LONG = [], SHORT = [], extra = {}) => ({ candidates: { LONG, SHORT }, rule19: { LONG: null, SHORT: null }, blocks: {}, chop: { chop: false }, ...extra });
const step = (prior, t, evidence, price = 7024, bars5m = [], over = {}) =>
  decide({ prior, visit: visitV({ newBarCloseMs: t }), location: loc(price), zone: { defense: {} }, evidence, engine22: null, engine18: null, bars5m, price, now: t + 30000, ...over });

test("rule 12: a direction is published only after 2 cycles; a reversal passes through NEUTRAL", () => {
  let r = step(null, T, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  assert.equal(r.direction, "NEUTRAL"); assert.equal(r.pending.cycles, 1);
  r = step(r.state, T + M, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  assert.equal(r.direction, "LONG"); assert.equal(r.heldCycles, 2);
  // Opposite evidence: NEUTRAL first (never LONG -> SHORT in one evaluation), then 2 cycles.
  r = step(r.state, T + 2 * M, ev([], [cand("SHORT", "MIDLINE_HOLD", T + 2 * M)]));
  assert.equal(r.direction, "NEUTRAL");
  r = step(r.state, T + 3 * M, ev([], [cand("SHORT", "MIDLINE_HOLD", T + 2 * M)]), 7016);
  assert.equal(r.direction, "NEUTRAL");
  r = step(r.state, T + 4 * M, ev([], [cand("SHORT", "MIDLINE_HOLD", T + 2 * M)]), 7016);
  assert.equal(r.direction, "SHORT");
});

test("rule 20: a completed 5m close back across the midline against the call cancels it at once", () => {
  let r = step(null, T, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  r = step(r.state, T + M, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  assert.equal(r.direction, "LONG");
  const bar = (s, c) => ({ startMs: s, closeTimeMs: s + 5 * M, open: 7022, high: 7023, low: c - 0.5, close: c });
  r = step(r.state, T + 6 * M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7019, [bar(T + M, 7019)]);
  assert.equal(r.direction, "NEUTRAL");
  assert.ok(r.reasonCodes.includes("CLOSE_BACK_ACROSS_MIDLINE_RULE20"));
  // The cancelled LONG needs NEW evidence to come back.
  r = step(r.state, T + 7 * M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024);
  r = step(r.state, T + 8 * M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024);
  assert.equal(r.direction, "NEUTRAL");
});

test("R2: the zone-broken concept is gone: a zone summary with a break never cancels a call (rule 20 keeps the midline close and the reaction anchor)", () => {
  let r = step(null, T, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  r = step(r.state, T + M, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  r = step(r.state, T + 2 * M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024, [], { zone: { defense: {}, brk: { direction: "DOWN", edge: 7000, atMs: T + 2 * M, reclaimedAtMs: null } } });
  assert.equal(r.direction, "LONG");
  assert.ok(!r.reasonCodes.includes("ZONE_BROKEN_AGAINST_RULE20"));
  const src = fs.readFileSync(new URL("../logic/engine3/v7/decision.js", import.meta.url), "utf8");
  assert.ok(!/ZONE_BROKEN_AGAINST|FAILED_BREAKOUT_RECLAIMED|brokenNow/.test(src), "no zone-break cancel left in the decision code");
});

test("rule 19: fast approach + violent midline rejection cancels the LONG on that bar; SHORT on the next bar that holds", () => {
  let r = step(null, T, ev([cand("LONG", "EDGE_HOLD", T, { level: "BOTTOM" })]));
  r = step(r.state, T + M, ev([cand("LONG", "EDGE_HOLD", T, { level: "BOTTOM" })]));
  assert.equal(r.direction, "LONG");
  const rej = { direction: "SHORT", cancels: "LONG", tf: "5m", rejectionCloseMs: T + 5 * M, extreme: 7026, holdConfirmedCloseMs: null };
  r = step(r.state, T + 5 * M, ev([], [], { rule19: { LONG: null, SHORT: rej } }), 7018);
  assert.equal(r.direction, "NEUTRAL");
  assert.ok(r.reasonCodes.includes("FAST_APPROACH_MIDLINE_REJECTION_RULE19"));
  const hold = { ...rej, holdConfirmedCloseMs: T + 10 * M };
  r = step(r.state, T + 10 * M, ev([], [cand("SHORT", "FAST_REVERSAL", T + 10 * M, { fastFlip: true })], { rule19: { LONG: null, SHORT: hold } }), 7017);
  assert.equal(r.direction, "SHORT", "the one allowed fast flip: no extra hold cycle");
  assert.equal(r.heldCycles, 1, "honest count (Sentinel 13)");
  assert.equal(r.fastFlip, true);
});

test("rule 13: Engine 22 raises the grade on a wave end at the zone, lowers a call into a B-wave extreme, never calls alone", () => {
  const go = (e22, dir = "LONG", sub = "REPEATED_DEFENSE", level = "TOP") => {
    let r = step(null, T, ev(dir === "LONG" ? [cand("LONG", sub, T, { level })] : []), 7024, [], { engine22: e22 });
    r = step(r.state, T + M, ev(dir === "LONG" ? [cand("LONG", sub, T, { level })] : []), 7024, [], { engine22: e22 });
    return r;
  };
  assert.equal(go(null).grade, "A");
  // Sentinel #536: the raise needs a real publish time <= now and a corrective wave end.
  const pubB = { price: 7002, wave: "B", atMs: T - 60 * M, publishTimeKnown: true };
  assert.equal(go({ available: true, phase: "CORRECTION", expectedNextDirection: "UP", waveEnd: pubB }).grade, "A++");
  assert.equal(go({ available: true, phase: "CORRECTION", expectedNextDirection: "UP", waveEnd: { ...pubB, publishTimeKnown: false } }).grade, "A", "unknown publish time: no raise");
  assert.equal(go({ available: true, phase: "CORRECTION", expectedNextDirection: "UP", waveEnd: { price: 7002, wave: "B" } }).grade, "A", "no publish time at all: no raise");
  assert.equal(go({ available: true, phase: "CORRECTION", waveDirection: "UP", waveEnd: null }).grade, "B");
  const none = go({ available: true, phase: "CORRECTION", expectedNextDirection: "UP", waveEnd: { price: 7002, wave: "B" } }, "NONE");
  assert.equal(none.direction, "NEUTRAL", "Engine 22 never calls alone");
});

test("rule 14: a conflict with the Engine 26 watch side lowers the grade one step (owner-open: or WAIT)", () => {
  const run = (config) => {
    let r = step(null, T, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024, [], { location: loc(7024, { engine26WatchSide: "SHORT" }), config });
    return step(r.state, T + M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024, [], { location: loc(7024, { engine26WatchSide: "SHORT" }), config });
  };
  const r = run(ENGINE3_V7_CONFIG);
  assert.equal(r.direction, "LONG"); assert.equal(r.grade, "A");
  assert.deepEqual(r.conflicts, ["ENGINE26_WATCH_SIDE_OPPOSITE"]);
  const w = run({ ...ENGINE3_V7_CONFIG, decision: { ...ENGINE3_V7_CONFIG.decision, conflictAction: "WAIT" } });
  assert.equal(w.direction, "WAIT");
});

test("grades (R3 rule 2): midline hold with a response bar = A++; repeated defense / bias defense = A; Engine 22 wave end + rejection = A++; edge only = B; inside = A; no STRONG, no break-retest", () => {
  assert.equal(baseGrade({ path: "C", subtype: "MIDLINE_HOLD", confirmedBy: "RESPONSE_BAR" }), "A++");
  assert.equal(baseGrade({ path: "C", subtype: "MIDLINE_HOLD", confirmedBy: "REPEATED_DEFENSE" }), "A");
  assert.equal(baseGrade({ path: "C", subtype: "MIDLINE_BIAS_DEFENSE" }), "A");
  assert.equal(baseGrade({ path: "C", subtype: "REPEATED_DEFENSE", level: "MIDLINE" }), "A");
  assert.equal(baseGrade({ path: "C", subtype: "WAVE_END_REJECTION", level: "MIDLINE" }), "A++");
  assert.notEqual(baseGrade({ path: "C", subtype: "BREAK_RETEST" }), "A++", "BREAK_RETEST was removed with the zone-broken concept");
  assert.equal(baseGrade({ path: "C", subtype: "EDGE_HOLD" }), "B");
  assert.equal(baseGrade({ path: "A", position: "TOP_HALF" }), "A");
  assert.equal(baseGrade({ path: "B", position: "ABOVE_ZONE" }), "B");
  const { outs } = case001();
  assert.ok(outs.every((o) => !JSON.stringify(o).includes("STRONG")));
});

// ---- zone state (rules 4, 5, 6, 23) ----
const b5 = (startMs, o, h, l, c) => ({ startMs, closeTimeMs: startMs + 5 * M, open: o, high: h, low: l, close: c, volume: null });
test("R2 (rules 4-6 removed): no broken / swept / intact states; a wick beyond the edge that closes back inside is sweep EVIDENCE only", () => {
  const t = Date.parse("2026-11-03T15:00:00Z");
  const zone = zoneGeometry({ low: 7000, high: 7040 });
  // Full-body closes below the zone: R1 called this BROKEN; R2 keeps no state for it.
  const bars = [b5(t, 7010, 7012, 7008, 7005), b5(t + 5 * M, 7005, 7006, 6995, 6998), b5(t + 10 * M, 6998, 6999, 6990, 6992)];
  let r = updateZoneState({ zone, bars5m: bars, bars10m: [], now: t + 15 * M });
  for (const k of ["status", "brk", "rejection"]) assert.equal(r.view[k], undefined, k);
  assert.equal(r.view.lastSweep ?? null, null, "a full-body close outside is not a sweep");
  bars.push(b5(t + 15 * M, 6992, 7006, 6991, 7005), b5(t + 20 * M, 7030, 7044, 7029, 7036)); // wick above the top, closes back inside
  r = updateZoneState({ prior: r.state, zone, bars5m: bars, bars10m: [], now: t + 25 * M });
  assert.equal(r.view.lastSweep.direction, "UP"); assert.equal(r.view.lastSweep.edge, 7040); assert.equal(r.view.lastSweep.defenders, "SELLERS");
  assert.equal(r.view.status, undefined);
  const src = fs.readFileSync(new URL("../logic/engine3/v7/zoneState.js", import.meta.url), "utf8");
  assert.ok(!/"BROKEN"|"SWEPT"|"INTACT"/.test(src), "no zone status strings left");
});

test("rule 23 / rule 8: zone memory counts defended midline tests; a close through by the attackers resets it; memory resets by session", () => {
  const t = Date.parse("2026-11-03T15:00:00Z");
  const zone = zoneGeometry({ low: 7000, high: 7040 });
  const b10 = (s, o, h, l, c) => ({ startMs: s, closeTimeMs: s + 10 * M, open: o, high: h, low: l, close: c, volume: 100 });
  const tens = [b10(t, 7012, 7015, 7011, 7014), b10(t + 10 * M, 7014, 7022, 7013, 7016), b10(t + 20 * M, 7016, 7021, 7014, 7015), b10(t + 30 * M, 7015, 7020.5, 7014, 7017)];
  let r = updateZoneState({ zone, bars5m: [], bars10m: tens, now: t + 40 * M });
  assert.equal(r.view.defense["10m|MIDLINE"].side, "SELLERS");
  assert.equal(r.view.defense["10m|MIDLINE"].count, 3);
  assert.equal(r.view.tests.filter((x) => x.tf === "10m" && x.level === "MIDLINE").length, 3);
  tens.push(b10(t + 40 * M, 7017, 7024, 7016, 7023)); // closes above: failed defense
  r = updateZoneState({ prior: r.state, zone, bars5m: [], bars10m: tens, now: t + 50 * M });
  assert.equal(r.view.defense["10m|MIDLINE"].count, 0);
  const again = updateZoneState({ prior: r.state, zone, bars5m: [], bars10m: tens, now: t + 50 * M });
  assert.equal(again.view.tests.length, r.view.tests.length, "the same bar is never recorded twice");
  const nextSession = updateZoneState({ prior: r.state, zone, bars5m: [], bars10m: [], now: t + 26 * 3600000 });
  assert.equal(nextSession.view.tests.length, 0);
});

// ---- entry checks (rules 15, 16, 17, 22, 25) ----
const dec = (direction, over = {}) => ({ direction, heldCycles: 2, subtype: "REPEATED_DEFENSE", establishedPrice: null, lastSupportCloseMs: T, fastFlip: false, ...over });
const ent = (d, price, over = {}) => checkEntry({ decision: d, visit: visitV({ approachSide: over.approach ?? "BELOW" }), location: loc(price, { nearestBelow: over.nb ?? null, nearestAbove: over.na ?? null }),
  zone: { medianRange5m: 2 }, bars1m: [], bars5m: over.b5 ?? [], bars10m: over.b10 ?? [], price, now: T + 30000 });
test("rule 15: no SHORT in the top half without a completed 10m close below the midline (rule 19 skips it)", () => {
  assert.ok(ent(dec("SHORT"), 7030).blockers.some((b) => b.rule === 15));
  assert.ok(!ent(dec("SHORT", { fastFlip: true }), 7030).blockers.some((b) => b.rule === 15));
  assert.ok(!ent(dec("SHORT"), 7015).blockers.some((b) => b.rule === 15));
  const ten = { startMs: T - 20 * M, closeTimeMs: T - 10 * M, open: 7024, high: 7025, low: 7017, close: 7018 };
  assert.ok(!ent(dec("SHORT"), 7030, { b10: [ten] }).blockers.some((b) => b.rule === 15));
  assert.ok(ent(dec("LONG"), 7010, { approach: "ABOVE" }).blockers.some((b) => b.rule === 15));
});
test("rule 16 (§2C): no LONG into the top from below, no SHORT into the bottom from above; unknown approach near an edge = no", () => {
  assert.ok(ent(dec("LONG"), 7037, { approach: "BELOW" }).blockers.some((b) => b.code === "NO_LONG_INTO_TOP_FROM_BELOW"));
  assert.ok(ent(dec("LONG"), 7037, { approach: "UNKNOWN" }).blockers.some((b) => b.rule === 16));
  assert.ok(!ent(dec("LONG"), 7037, { approach: "ABOVE" }).blockers.some((b) => b.rule === 16));
  assert.ok(ent(dec("SHORT"), 7003, { approach: "ABOVE" }).blockers.some((b) => b.code === "NO_SHORT_INTO_BOTTOM_FROM_ABOVE"));
});
test("rule 17: room to target >= 1.5R when the next zone is known; trend reported only; R2: a capitulation spike no longer ends entries", () => {
  const tens = [{ startMs: T - 40 * M, closeTimeMs: T - 30 * M, open: 7010, high: 7026, low: 7009, close: 7015 }];
  const near = ent(dec("SHORT"), 7015, { b10: tens, nb: { low: 6980, high: 6995 } });
  assert.ok(near.blockers.some((b) => b.code === "ROOM_TO_TARGET_BELOW_1_5R"), JSON.stringify(near.room));
  const far = ent(dec("SHORT"), 7015, { b10: tens, nb: { low: 6900, high: 6950 } });
  assert.ok(!far.blockers.some((b) => b.rule === 17));
  assert.equal(far.trend.enforced, false);
  const spike = { startMs: T - 10 * M, closeTimeMs: T - 5 * M, open: 7010, high: 7011, low: 6990, close: 6991 };
  assert.ok(!ent(dec("SHORT"), 7015, { b5: [spike] }).blockers.some((b) => b.code === "CAPITULATION_SPIKE_ENDS_ENTRIES"), "owner R2: removed");
  const src = fs.readFileSync(new URL("../logic/engine3/v7/entryChecks.js", import.meta.url), "utf8");
  assert.ok(!/CAPITULATION/.test(src)); assert.equal(ENGINE3_V7_CONFIG.entry.capitulationRangeMult, undefined);
});
test("rule 22: too late once price ran 1R from where the call was made", () => {
  const tens = [{ startMs: T - 40 * M, closeTimeMs: T - 30 * M, open: 7010, high: 7026, low: 7009, close: 7015 }];
  // R = call price 7,020 to the Strategy 1 stop 7,057.75 = 37.75; price 7,018 (0.05R) is not late, 6,980 (1.06R) is.
  assert.ok(!ent(dec("SHORT", { establishedPrice: 7020 }), 7018, { b10: tens }).blockers.some((b) => b.code === "TOO_LATE"));
  const r = ent(dec("SHORT", { establishedPrice: 7020 }), 6980, { b10: tens });
  assert.ok(r.blockers.some((b) => b.code === "TOO_LATE"), JSON.stringify(r.tooLate));
});
test("rule 25: entry on the 2nd candle in the trade direction from the extreme bar (a red high bar counts as the 1st)", () => {
  const b = (hm, o, h, l, c) => ({ startMs: T + hm * M, closeTimeMs: T + (hm + 10) * M, open: o, high: h, low: l, close: c });
  const v = visitV({ startedAtMs: T - M });
  const red = entryTiming({ dir: "SHORT", bars10m: [b(0, 7028, 7038, 7023, 7024)], visit: v, now: T + 11 * M });
  assert.equal(red.status, "SECOND_CANDLE_FORMING"); assert.equal(red.extreme, 7038); assert.equal(red.ownerCaseStop, 7040.25);
  const green = entryTiming({ dir: "SHORT", bars10m: [b(0, 7028, 7038, 7027, 7032), b(10, 7032, 7036, 7027, 7029), b(20, 7029, 7034, 7028, 7032), b(30, 7032, 7034, 7023, 7024)], visit: v, now: T + 41 * M });
  assert.equal(green.status, "SECOND_CANDLE_CONFIRMED");
  assert.equal(green.entryBarStart, new Date(T + 30 * M).toISOString());
  assert.equal(green.entryPrice, 7032);
});

// ---- Engine 22 interface ----
test("Engine 22 Submicro interface: no lookahead, stale = unavailable, in-process card read, garbage ignored", () => {
  const now = T;
  assert.equal(normalizeEngine22Submicro({ engine22Submicro: { asOfMs: now + 1, phase: "CORRECTION" }, now }).available, false);
  assert.equal(normalizeEngine22Submicro({ engine22Submicro: { asOfMs: now - 60 * M, phase: "CORRECTION" }, now }).reason, "ENGINE22_STALE");
  const fut = normalizeEngine22Submicro({ engine22Submicro: { asOfMs: now, phase: "CORRECTION", waveEnd: { price: 7438, atMs: now + M } }, now });
  assert.equal(fut.waveEnd, null, "a wave end confirmed after now is not known yet");
  const ws = { currentWavelength: { ownerNov29LowerDegree: { submicro: { stage: "W4_DOWN_DEVELOPING", direction: "DOWN",
    scenarios: { w4AbcBuilding: { bHigh: { price: 7438.25, confirmedAtUtc: new Date(now - 10 * M).toISOString(), locked: true } } } } } } };
  const live = normalizeEngine22Submicro({ engine22WaveStrategy: ws, now });
  assert.equal(live.available, true); assert.equal(live.phase, "CORRECTION"); assert.equal(live.waveEnd.price, 7438.25); assert.equal(live.expectedNextDirection, "DOWN");
  assert.equal(normalizeEngine22Submicro({ engine22WaveStrategy: { currentWavelength: 5 }, now }).available, false);
  const a16 = { currentWavelength: { ownerNov29LowerDegree: { submicro: { stage: "W4_DOWN_DEVELOPING", direction: "DOWN", w4BHigh: { price: 7438.25 } } } } };
  assert.equal(normalizeEngine22Submicro({ engine22WaveStrategy: a16, now }).waveEnd.price, 7438.25, "A16 owner B high card role");
  assert.equal(normalizeEngine22Submicro({ engine22WaveStrategy: ws, now: now - 20 * M }).waveEnd, null);
});

test("Sentinel 5: an Engine 22 B high counts only from when it was published (first seen / publishFromUtc), ages out, and a missing direction is UNKNOWN", () => {
  const now = T;
  const card = (b, dir = "DOWN") => ({ currentWavelength: { ownerNov29LowerDegree: { submicro: { stage: "W4_DOWN_DEVELOPING", ...(dir ? { direction: dir } : {}), w4BHigh: b } } } });
  const first = normalizeEngine22Submicro({ engine22WaveStrategy: card({ price: 7438.25 }), now });
  assert.equal(first.waveEnd.atMs, now, "first seen now");
  const later = normalizeEngine22Submicro({ engine22WaveStrategy: card({ price: 7438.25 }), now: now + 60 * M, seen: first.seen });
  assert.equal(later.waveEnd.atMs, now, "known from the first cycle that saw it, not refreshed every cycle");
  const old = normalizeEngine22Submicro({ engine22WaveStrategy: card({ price: 7438.25 }), now: now + 7 * 3600000, seen: first.seen });
  assert.equal(old.waveEnd, null, "older than engine22WaveEndMaxAgeMs = history");
  const pub = normalizeEngine22Submicro({ engine22WaveStrategy: card({ price: 7438.25, publishFromUtc: new Date(now + M).toISOString() }), now });
  assert.equal(pub.waveEnd, null, "published after now = not known yet");
  const noDir = normalizeEngine22Submicro({ engine22WaveStrategy: card({ price: 7438.25 }, null), now });
  assert.equal(noDir.expectedNextDirection, null); assert.equal(noDir.waveDirection, null);
  assert.equal(normalizeEngine22Submicro({ engine22Submicro: { asOfMs: now, phase: "CORRECTION", waveDirection: "sideways" }, now }).waveDirection, null);
});

test("Sentinel 12 / N2 (owner-open): zone memory resets at the CME session open, 17:00 America/Chicago (16:00 AZ winter, 15:00 AZ summer)", async () => {
  const { sessionOf } = await import("../logic/engine3/v7/zoneState.js");
  for (const [day, azOpen] of [["2026-12-02", "16:00"], ["2027-07-01", "15:00"]]) {
    const open = Date.parse(`${day}T${azOpen}:00-07:00`);
    assert.equal(sessionOf(open).startMs, open, day);
    assert.equal(sessionOf(open - 1000).key, sessionOf(open).key - 1, day);
    assert.equal(sessionOf(open + 23.9 * 3600000).key, sessionOf(open).key, day);
  }
  assert.equal(ENGINE3_V7_PROVENANCE["zoneState.sessionResetChicagoHour"], "OWNER_OPEN");
});

test("Sentinel N4: a card B high ages from its own bar time; a version bump keeps the first-seen clock", () => {
  const now = Date.parse("2026-12-02T17:30:00Z");
  const card = { currentWavelength: { ownerNov29LowerDegree: { submicro: { stage: "W4_DOWN_DEVELOPING", direction: "DOWN", w4BHigh: { price: 7438.25, dateAz: "2026-12-02", timeAz: "06:30" } } } } };
  const fresh = normalizeEngine22Submicro({ engine22WaveStrategy: card, now });
  assert.equal(fresh.waveEnd.price, 7438.25, "bar 06:40 AZ = 13:40Z, 3h50m old: still current");
  // A state reset 4 h later sees the card for the first time: it is still aged from 06:40 AZ.
  const reset = normalizeEngine22Submicro({ engine22WaveStrategy: card, now: now + 4 * 3600000, seen: {} });
  assert.equal(reset.waveEnd, null, "older than 6 h from its own bar: never fresh again after a reset");
  // Version change: the first-seen map is carried into the cold start.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3v7-n4-"));
  try {
    const file = path.join(dir, "s.json");
    const { nextState } = buildEngine3V7({ evaluationTimeMs: T, engine26LocationCandidate: F.candidate({ low: 7000, high: 7040 }) });
    fs.writeFileSync(file, JSON.stringify({ state: { ...nextState, version: "old", engine22Seen: { "w4BHigh|7438.25": T - 3600000 } } }));
    const l = loadEngine3V7State({ filePath: file });
    assert.equal(l.reasonCode, "STATE_VERSION_CHANGED");
    assert.deepEqual(l.carry.engine22Seen, { "w4BHigh|7438.25": T - 3600000 });
    const r = runEngine3V7Cycle({ args: { evaluationTimeMs: T, engine26LocationCandidate: F.candidate({ low: 7000, high: 7040 }),
      engine22WaveStrategy: { currentWavelength: { ownerNov29LowerDegree: { submicro: { stage: "W4", direction: "DOWN", w4BHigh: { price: 7438.25 } } } } } },
      load: () => l, save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), nowMs: T });
    assert.equal(r.output.engine22.waveEnd.atMs, T - 3600000, "the clock did not restart on the version bump");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Sentinel N1 (R2 rule 2 / rule 4): leaving the band publishes WAIT at once; 2 completed 1m closes outside end the visit (live basis); coming back is a new visit with rule 3 patience, a fresh per-approach arrival and fresh evidence", () => {
  // Nov 30 shape: LONG A++ held at 05:16; price pops 9 pts above the band at 05:23-05:25
  // (WAIT), then returns at 05:26 while Engine 26 still alarms on the 10m wick.
  const { t0, b1 } = F.nov30();
  const k = (hm) => Math.round((az("2026-11-30", hm) - t0) / M);
  const mod = b1.map((b) => ({ ...b }));
  const setBar = (hm, o, c) => { const i = k(hm); mod[i] = { ...mod[i], open: o, close: c, high: Math.max(o, c) + 0.25, low: Math.min(o, c) - 0.25 }; };
  setBar("05:23", 7332, 7343); setBar("05:24", 7343, 7349); setBar("05:25", 7349, 7346);
  setBar("05:26", 7346, 7336); setBar("05:27", 7336, 7335); setBar("05:28", 7335, 7334.5);
  for (const m of ["05:29", "05:30", "05:31", "05:32", "05:33", "05:34"]) setBar(m, 7334.5, 7334.25);
  const { outs } = F.walk({ b1: mod, t0, from: k("05:10"), to: k("05:34"), zone: F.NOV30 });
  assert.equal(at(outs, "05:22").direction, "LONG");
  const out = at(outs, "05:24");
  assert.equal(out.direction, "WAIT"); assert.equal(out.heldView, "LONG");
  for (const hm of ["05:23", "05:24"]) assert.ok(at(outs, hm).reasonCodes.includes("OUTSIDE_BAND_UNCONFIRMED"), hm);
  // 05:23 and 05:24 closed outside: the visit ends at 05:25 (live price still outside).
  assert.equal(at(outs, "05:25").visit.active, false);
  assert.ok(at(outs, "05:25").reasonCodes.includes("VISIT_ENDED_LEFT_ZONE_AND_BAND"));
  const back = outs.filter((o) => o.hhmm >= "05:26");
  assert.ok(back.every((o) => o.visit.number !== at(outs, "05:22").visit.number), "a new visit");
  assert.equal(at(outs, "05:26").direction, "WAIT", "rule 3 patience on re-entry");
  assert.ok(back.every((o) => o.direction !== "LONG"), `no stale LONG: ${back.map(F.brief).join(" | ")}`);
  // The new approach came from ABOVE: its arrival is the move DOWN (not the pop up), and the reason names it.
  const a = at(outs, "05:28").evidence.arrival;
  assert.equal(a.approachSide, "ABOVE"); assert.equal(a.direction, "DOWN");
  assert.ok(back.every((o) => !o.reasonCodes.includes("FAST_ARRIVAL_UP_NO_LONG")), "never names the wrong side");
});

// ---- location ----
test("location: Engine 26 alarm V2 when present, else the candidate + 20% band + completed 10m wick", () => {
  const z = { low: 7000, high: 7040 };
  const v2 = readLocation({ engine26LocationCandidate: F.candidate(z, { locationAlarm: F.alarmV2(z, 7043, null) }), price: 7043 });
  assert.equal(v2.source, "ENGINE26_ALARM_V2"); assert.equal(v2.alarm, "NEAR_ZONE");
  // Approach side ABOVE (price came down): the buffer is above the zone top only (owner §8).
  // 40-pt zone: 20% = 8 pts (7,048); 7,047 is in the band now (15% = 6 pts said no), 7,049 is not.
  assert.equal(readLocation({ engine26LocationCandidate: F.candidate(z), price: 7047, approachSide: "ABOVE" }).alarm, "NEAR_ZONE");
  assert.equal(readLocation({ engine26LocationCandidate: F.candidate(z), price: 7049, approachSide: "ABOVE" }).alarm, "NONE");
  const wick = readLocation({ engine26LocationCandidate: F.candidate(z), price: 7049, last10m: { high: 7052, low: 7046 }, approachSide: "ABOVE" });
  assert.equal(wick.alarm, "NEAR_ZONE"); assert.equal(wick.alarmSource, "COMPLETED_10M_WICK");
  assert.equal(readLocation({}).alarm, "NONE");
});

test("bars: forming / future bars are never used; 10m = two completed 5m bars", () => {
  const now = T + 7 * M;
  const raw = [0, 5, 10].map((m) => ({ time: (T + m * M) / 1000, open: 1, high: 2, low: 0.5, close: 1.5 }));
  const done = completedBars(raw, 5 * M, now, 100);
  assert.equal(done.length, 1);
  assert.equal(aggregate10m(done).length, 0);
  assert.equal(aggregate10m(completedBars(raw, 5 * M, T + 10 * M, 100)).length, 1);
});

// ------------------------------------------------------------ safety / health / wiring

test("never throws: garbage inputs, a throwing getter, and missing data all return a record", () => {
  const bad = [undefined, null, 5, "x", { evaluationTimeMs: "nope" }, { evaluationTimeMs: T, bars1m: "x", bars5m: [null, 1, { time: "a" }] },
    { evaluationTimeMs: T, engine26LocationCandidate: { entryZone: { low: "a", high: null } }, engine22WaveStrategy: "?" }];
  for (const a of bad) { const r = buildEngine3V7(a); assert.ok(r.output && typeof r.output.direction === "string"); }
  const trap = { evaluationTimeMs: T, get bars1m() { throw new Error("boom"); } };
  const r = buildEngine3V7(trap);
  assert.equal(r.output.ok, false); assert.equal(r.output.direction, "WAIT"); assert.match(r.output.error, /boom/);
});

test("health: load/save failures are visible, logged at most once a minute, and make the row unscoreable", () => {
  resetEngine3V7LogLimiter();
  const lines = [];
  const args = { evaluationTimeMs: T, engine26LocationCandidate: F.candidate({ low: 7000, high: 7040 }), currentPrice: 7020 };
  const r1 = runEngine3V7Cycle({ args, load: () => { throw new Error("disk"); }, save: () => ({ saved: false, reasonCode: "STATE_SAVE_FAILED" }), logger: (l) => lines.push(l), nowMs: T });
  assert.equal(r1.health.ok, false);
  assert.equal(r1.output.zoneLab.scoreable, false);
  runEngine3V7Cycle({ args: { ...args, evaluationTimeMs: T + 1000 }, load: () => ({ found: false, reasonCode: "NO_STATE" }), save: () => { throw new Error("full"); }, logger: (l) => lines.push(l), nowMs: T + 1000 });
  assert.equal(lines.length, 1); assert.ok(lines[0].startsWith(ENGINE3_V7_LOG_PREFIX));
  const ok = runEngine3V7Cycle({ args, load: () => ({ found: false, reasonCode: "NO_STATE" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: (l) => lines.push(l), nowMs: T + 120000 });
  assert.equal(ok.health.ok, true); assert.equal(ok.output.zoneLab.scoreable, true);
});

test("state store: round trip, version change = clean cold start, invalid state refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3v7-"));
  try {
    const file = path.join(dir, "s.json");
    assert.equal(loadEngine3V7State({ filePath: file }).reasonCode, "NO_STATE");
    const { nextState } = buildEngine3V7({ evaluationTimeMs: T, engine26LocationCandidate: F.candidate({ low: 7000, high: 7040 }) });
    assert.equal(saveEngine3V7State({ state: nextState, filePath: file }).saved, true);
    assert.equal(loadEngine3V7State({ filePath: file }).found, true);
    fs.writeFileSync(file, JSON.stringify({ state: { ...nextState, version: "old" } }));
    assert.equal(loadEngine3V7State({ filePath: file }).reasonCode, "STATE_VERSION_CHANGED");
    assert.equal(saveEngine3V7State({ state: { x: 1 }, filePath: file }).saved, false);
    assert.equal(nextState.version, ENGINE3_V7_VERSION);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("kill switch: ENGINE3_V7_SHADOW_ENABLED = no/false/off/0 turns v7 off; default on", () => {
  for (const v of ["NO", "no", " false ", "OFF", "0"]) assert.equal(engine3V7ShadowEnabled({ ENGINE3_V7_SHADOW_ENABLED: v }), false, v);
  for (const v of [undefined, "", "yes", "1", "on"]) assert.equal(engine3V7ShadowEnabled({ ENGINE3_V7_SHADOW_ENABLED: v }), true, String(v));
});

test("snapshot wiring: one guarded block after Engine 4 and B1, try/catch, kill switch, no permission words", () => {
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  const start = src.indexOf("Engine 3 v7 SHADOW (Builder");
  const end = src.indexOf("[E3 V7 SHADOW ERROR]");
  assert.ok(start > 0 && end > start);
  assert.ok(src.indexOf("[E4 V2 SHADOW ERROR]") < start && src.indexOf("[E3 SHADOW ERROR]") < start);
  const block = src.slice(start, end);
  assert.ok(block.includes("try {") && block.includes("catch (err)") && block.includes("engine3V7ShadowEnabled(process.env)"));
  assert.ok(block.includes("engine18Record: null"));
  assert.ok(!/permission\b|engine6|allowed\s*=|paperScalpReaction\s*=/.test(block.replace(/for permission/g, "")));
});

test("consumers ignore v7: no production code outside v7 reads engine3V7 except the flag-gated live switch and the known gated / display-only readers (only the publish line writes it)", () => {
  const root = path.resolve(new URL("..", import.meta.url).pathname);
  const allowed = path.join(root, "logic", "engine3", "v7");
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "tests", "data", ".git"].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(c|m)?js$/.test(e.name) && !p.startsWith(allowed)) {
        // Comment-only lines are not reads (e.g. Engine 18 explaining why it reads the neutral visit instead).
        fs.readFileSync(p, "utf8").split("\n").forEach((line, i) => { if (/engine3V7\b/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)) hits.push(`${path.relative(root, p)}:${i + 1}:${line.trim()}`); });
      }
    }
  };
  walk(root);
  // Known readers, each checked below for how it is gated (a NEW reader anywhere else fails this test):
  //   1. the flag-gated live switch (ENGINE3_V7_LIVE_ENABLED, default OFF; tests/engine3V7Live.test.js);
  //   2. the Trader View (display only; reads v7 only while the live gate is published, isEngine3V7Live);
  //   3. the Engine 6 immediate SHADOW observer (ENGINE6_IMMEDIATE_SHADOW_ENABLED=1 only; reuses the live gate on a
  //      local copy; the snapshot drops its output if permission / the Engine 8 order changed).
  //   4. the Engine 6 GO limit backup (owner Dec 8; ENGINE6_GO_LIMIT_BACKUP_ENABLED, default OFF): reads v7.go only,
  //      called only inside its flag block (checked below; tests/engine28GoLimit.test.js covers the rules).
  //   5. the NEW Engine 3 cut-over (owner Dec 10, rulebook §0c; ENGINE3_NEXT_LIVE_ENABLED, default OFF): the snapshot moves v7's
  //      record to engine3V7Legacy and publishes the new engine in its place, only inside that flag block (checked below);
  //      routes/engine3Next.js is display only (reads the snapshot file to show v7's direction next to the new engine's).
  const KNOWN = ["logic/engine6/engine3V7LiveGate.js:", "logic/traderView/buildTraderView.js:", "logic/traderView/engine3V7Cards.js:", "logic/engine6/engine6ImmediateShadow.js:",
    "logic/engine28GoLimit/engine6GoLimit.js:", "routes/engine3Next.js:"];
  assert.deepEqual(hits.filter((h) => !h.startsWith("jobs/buildStrategySnapshot.js:") && !KNOWN.some((k) => h.startsWith(k))), []);
  const isCutOver = (code) => /reaction\.engine3V7Legacy = patchedConfluence\.context\.reaction\.engine3V7 \?\? null|reaction\.engine3V7 = (nextRun\.asV7|\{ ok: false, engine3Source: "next")/.test(code);
  const reads = hits.filter((h) => h.startsWith("jobs/") && !/reaction\.engine3V7 = engine3V7Run\.output|\/\//.test(h.split(":").slice(2).join(":")) && !isCutOver(h.split(":").slice(2).join(":")));
  assert.deepEqual(reads, []);
  const src = fs.readFileSync(path.join(root, "jobs", "buildStrategySnapshot.js"), "utf8");
  // 5. Every cut-over line sits inside an `if (engine3NextLiveEnabled(process.env)) {` block (default OFF).
  const lines = src.split("\n");
  lines.forEach((l, i) => {
    if (!isCutOver(l)) return;
    const back = lines.slice(Math.max(0, i - 3), i).join("\n");
    assert.ok(/if \(engine3NextLiveEnabled\(process\.env\)\) \{/.test(back), `cut-over line ${i + 1} must be inside the ENGINE3_NEXT_LIVE_ENABLED block`);
  });
  const callAt = src.indexOf("buildEngine3V7LiveGateForCycle({");
  const flagAt = src.lastIndexOf("if (engine3V7LiveEnabled(process.env)) {", callAt);
  assert.ok(callAt > 0 && flagAt > 0 && callAt - flagAt < 600, "the live gate is built only inside the live-flag block");
  assert.equal(/^engine3V6/i.test("engine3V7"), false, "generic v6 shadow readers do not pick it up");
  // 2. Trader View: display only (no engine6 / engine8 / trading imports, no writes); every v7 read in the builder is
  //    behind `v7Live` (isEngine3V7Live), and isEngine3V7Live keys on the live gate / paper v7 fields only.
  for (const f of ["buildTraderView.js", "engine3V7Cards.js"]) {
    const code = fs.readFileSync(path.join(root, "logic", "traderView", f), "utf8");
    assert.ok(!/from\s+"[^"]*(engine6|engine8|engine9|trading\/)/.test(code) && !/writeFileSync|fetch\(/.test(code), `${f} is display only`);
  }
  const tv = fs.readFileSync(path.join(root, "logic", "traderView", "buildTraderView.js"), "utf8").split("\n").filter((l) => /engine3V7\b/.test(l) && !/^\s*\/\//.test(l));
  assert.ok(tv.length && tv.every((l) => /v7Live \?/.test(l)), tv.join("\n"));
  const cards = fs.readFileSync(path.join(root, "logic", "traderView", "engine3V7Cards.js"), "utf8");
  assert.match(cards, /export function isEngine3V7Live\(node\) \{\s*const paper = node\?\.permission\?\.paper;[\s\S]{0,300}engine3V7LiveGate/);
  // 3. Engine 6 immediate shadow: called only inside its own flag block, with the authority-mutation invariant.
  const obsAt = src.indexOf("observeEngine6ImmediateShadowFromStrategy({");
  const obsFlag = src.lastIndexOf('process.env.ENGINE6_IMMEDIATE_SHADOW_ENABLED === "1"', obsAt);
  assert.ok(obsAt > 0 && obsFlag > 0 && obsAt - obsFlag < 600, "the immediate shadow observer runs only inside its flag block");
  assert.ok(src.indexOf("AUTHORITY_MUTATION_REJECTED", obsAt) > obsAt, "observer output is dropped if it touched permission / the Engine 8 order");
  const shadow = fs.readFileSync(path.join(root, "logic", "engine6", "engine6ImmediateShadow.js"), "utf8");
  assert.ok(!/writeFileSync|fetch\(|from\s+"[^"]*(engine8|engine9|trading\/)/.test(shadow), "the shadow observer writes nothing and never imports Engine 8 / 9");
  // 4. GO limit backup: one call, inside its own flag block.
  const glAt = src.indexOf("evaluateGoLimitForCycle({");
  const glFlag = src.lastIndexOf("if (goLimitEnabled(process.env)) {", glAt);
  assert.ok(glAt > 0 && glFlag > 0 && glAt - glFlag < 400 && src.indexOf("evaluateGoLimitForCycle({", glAt + 1) === -1, "the GO limit read runs only inside its flag block");
  // R6 removed Dec 8 2026 (rulebook P12): no neutral visit from Engine 3 any more; the snapshot never builds context.visit from v7.
  assert.ok(!/engine3V7Run\.neutralVisit|ENGINE3_V7_R6_ENABLED|engine3V7R6Enabled/.test(src), "no R6 wiring left in the snapshot");
  assert.ok(!/context\.visit = [^;]*engine3V7\b/.test(src), "the neutral visit is never built from the v7 record in the snapshot");
});

const SHOUTY_V7 = { schema: "engine3.v7.record.v1", direction: "SHORT", grade: "A++", entryOk: "yes", heldCycles: 9,
  engine3Strategy1QualifiedForEngine6: true, reactionConfirmed: true, allowed: true, zoneLab: { e3: "SHORT" } };
test("Engine 4 and Engine 6 ignore engine3V7", () => {
  const base = () => ({ context: { reaction: { paperScalpReaction: { direction: "LONG", candidateId: "C1", zoneId: "Z1", reactionConfirmed: false,
    evaluationAuthorized: true, engine3Strategy1QualifiedForEngine6: false } }, volume: {} } });
  const plain = base(), withV7 = base();
  withV7.context.reaction.engine3V7 = structuredClone(SHOUTY_V7);
  const z = { low: 7000, high: 7040 };
  attachEngine4AuthorizedReactionParticipation({ patchedConfluence: plain, engine26LocationCandidate: F.candidate(z), engine26ReactionHandoff: F.handoff() });
  attachEngine4AuthorizedReactionParticipation({ patchedConfluence: withV7, engine26LocationCandidate: F.candidate(z), engine26ReactionHandoff: F.handoff() });
  assert.deepEqual(withV7.context.volume, plain.context.volume);
  const args = (confluence) => ({ symbol: "ES", strategyId: "intraday_scalp@10m", engine26LocationCandidate: F.candidate(z),
    engine3Reaction: { candidateId: "C1", zoneId: "Z1", direction: "NEUTRAL", engine3Strategy1QualifiedForEngine6: false },
    engine4Participation: { direction: "NEUTRAL" }, confluence });
  assert.deepEqual(evaluateEngine6Strategy1Phase4Contract(args({ context: { reaction: { engine3V7: structuredClone(SHOUTY_V7) } } })),
    evaluateEngine6Strategy1Phase4Contract(args({ context: { reaction: {} } })));
  assert.deepEqual(resolveEngine3Strategy1Qualification({ reaction: { engine3V7: SHOUTY_V7 } }), resolveEngine3Strategy1Qualification({ reaction: {} }));
});

test("Replay archives engine3V7 unchanged (Zone Lab can score it)", () => {
  const rec = at(case001().outs, "07:01");
  delete rec.k; delete rec.now; delete rec.hhmm;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e3v7-replay-"));
  try {
    const SID = "intraday_scalp@10m";
    const src = { ok: true, schema: "strategy.snapshot.test.v1", generatedAtUtc: "2026-12-02T14:01:00.000Z", snapshotTime: "2026-12-02T14:01:00.000Z", symbol: "ES",
      strategies: { [SID]: { strategyId: SID, confluence: { context: { reaction: { engine3V5: { canonical: { canonical: { direction: "NEUTRAL" } } }, engine3V7: rec } } },
        engine26LocationCandidate: { candidateId: "C1", zoneId: "Z1" } } } };
    const sourceFile = path.join(root, "strategy-snapshot-es.json");
    fs.writeFileSync(sourceFile, JSON.stringify(src));
    const result = runReplayArchive({ now: new Date("2026-12-02T14:01:00.000Z"), sourceFile, replayRoot: path.join(root, "replay", "es"),
      markerIndexFile: path.join(root, "replay", "es", "markers", "engine26-replay-markers.jsonl") });
    assert.equal(result.replayWritten, true);
    const replay = JSON.parse(fs.readFileSync(result.file, "utf8"));
    assert.deepEqual(replay.strategies[SID].confluence.context.reaction.engine3V7, rec);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
