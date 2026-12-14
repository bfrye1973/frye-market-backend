// Engine 29 Levels & Traps — two-stage traps (issue #868, owner approved Dec 14
// 2026 11:51 AZ). SHADOW ONLY. Synthetic data only (real output shape).
//
// Stage 1 (5m): a key level broken by >= MIN_BREAK_PTS, then a finished 5m bar
// closes back inside -> POSSIBLE. Stage 2 (10m): the finished 10m bar holding
// that 5m bar closes back inside -> CONFIRMED, else CANCELLED. Levels within
// 1.0 pt merged (one trap per candle per side), 30 min cooldown, session tag,
// warnings only from CONFIRMED in-zone traps. Rejections unchanged.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  resolveEngine29LevelsTraps,
  levelsTrapsMemoryFromCard,
  levelsAt,
  LEVEL_SOURCES,
  MIN_BREAK_PTS,
  LEVEL_CLUSTER_PTS,
  TRAP_COOLDOWN_MS,
  TRAP_KEY_LEVEL_SOURCES,
  TRAP_RULE,
} from "../logic/engine29/v2/buildLevelsTraps.js";
import {
  tenMinuteBarStart, isSecondHalfOfTenMinute, trapSessionOf, overnightPremarketAt, levelWindowsAt,
  OVERNIGHT_WINDOW_AZ, PREMARKET_WINDOW_AZ,
} from "../logic/engine29/v2/trapTwoStage.js";
import { readEngine29LevelsTrapsMemory, writeEngine29LevelsTrapsMemory } from "../logic/engine29/v2/levelsTrapsStore.js";
import { resolveEngine29Squeeze, trapsByBar } from "../logic/engine29/v2/buildSqueeze.js";
import { buildEngine29ChartEvents } from "../logic/engine29/v2/buildChartEvents.js";

const MIN = 60 * 1000;
const AZD = (day, hm) => Date.parse(`2026-12-${day}T${hm}:00-07:00`);
const AZ = (hm) => AZD("10", hm);
const azOf = (iso) => new Date(Date.parse(iso) - 7 * 3600 * 1000).toISOString().slice(11, 16);

// Bars from `t0` (default 08:00 AZ = RTH). Bar 0 sets a wide session range
// (6980-7020) so session high / low are never reached; quiet bars all have the
// same high / low (no 5m swings). Bar i opens at t0 + 5i min; with t0 on a :00,
// even bars are the 1st 5m bar of their 10m bar, odd bars the 2nd.
const Q = { open: 7000, high: 7002, low: 6998, close: 7000 };
function series(special = {}, count = 16, t0 = AZ("08:00")) {
  const out = [{ time: t0, open: 7000, high: 7020, low: 6980, close: 7000 }];
  for (let i = 1; i < count; i += 1) out.push({ time: t0 + i * 5 * MIN, ...Q, ...(special[i] || {}) });
  return out;
}
const bars5m = (bars, contract = "ESH7") => ({ available: true, reason: null, contract, bars, freshness: { status: "OK" } });
const submicro = (prices) => ({ available: true, levels: prices.map((price) => ({ price })), levelCount: prices.length, publishedAt: "2026-12-09T00:00:00Z" });
const SUB = submicro([7010, 6990]);
const ZONE = { available: true, inZone: true, zones: [{ id: "Z1", low: 6985, high: 7030, midline: 7025 }] };

function build(bars, now, { sub = SUB, gate = null, memory = null } = {}) {
  const card = resolveEngine29LevelsTraps({ bars5m: bars5m(bars), submicro: sub, zoneGate: gate, priorMemory: memory, now });
  return { card, memory: levelsTrapsMemoryFromCard(card, memory) };
}
// One build a minute after each bar closes (only finished bars passed), memory carried.
function steps(bars, opts = {}, upTo = bars.length) {
  let memory = opts.memory ?? null;
  let card = null;
  const events = [];
  for (let i = 0; i < upTo; i += 1) {
    const now = bars[i].time + 6 * MIN;
    ({ card, memory } = build(bars.filter((b) => b.time + 5 * MIN <= now), now, { ...opts, memory }));
    events.push(...card.newEvents);
  }
  return { events, card, memory };
}
const traps = (events) => events.filter((e) => e.type !== "REJECTED");
const show = (events) => traps(events).map((e) => [e.type, e.state, e.level, azOf(e.barTime)]);

// ---------- constants ----------

test("constants: starting values as approved; key sources are exactly the card's own tags", () => {
  assert.equal(MIN_BREAK_PTS, 2.0);
  assert.equal(LEVEL_CLUSTER_PTS, 1.0);
  assert.equal(TRAP_COOLDOWN_MS, 30 * MIN);
  assert.deepEqual([...TRAP_KEY_LEVEL_SOURCES].sort(), [
    LEVEL_SOURCES.OVERNIGHT_HIGH, LEVEL_SOURCES.OVERNIGHT_LOW, LEVEL_SOURCES.CASH_PREMARKET_HIGH, LEVEL_SOURCES.CASH_PREMARKET_LOW,
    LEVEL_SOURCES.ZONE_EDGE_LOW, LEVEL_SOURCES.ZONE_EDGE_HIGH, LEVEL_SOURCES.SUBMICRO,
    LEVEL_SOURCES.ENGINE18_LINE, LEVEL_SOURCES.H1_SWING, LEVEL_SOURCES.PRIOR_SESSION,
  ].sort());
  const { card } = build(series(), AZ("08:20"));
  assert.equal(card.constants.trapRule, TRAP_RULE);
  assert.equal(card.constants.minBreakPts, 2);
  assert.equal(card.constants.levelClusterPts, 1);
  assert.equal(card.constants.trapCooldownMs, 30 * MIN);
});

test("10m bars: aligned to :00 / :10; the 2nd 5m bar closes the 10m bar", () => {
  assert.equal(tenMinuteBarStart(AZ("08:05")), AZ("08:00"));
  assert.equal(tenMinuteBarStart(AZ("08:10")), AZ("08:10"));
  assert.equal(isSecondHalfOfTenMinute(AZ("08:05")), true);
  assert.equal(isSecondHalfOfTenMinute(AZ("08:10")), false);
});

// ---------- stage 1 + stage 2 ----------

test("stage 1 on a 1st 5m bar -> POSSIBLE; the 10m bar closes back inside -> CONFIRMED on the next 5m bar", () => {
  const { events } = steps(series({ 2: { high: 7013, close: 7006 } })); // 08:10 bar: 1st half of 08:10-08:20
  assert.deepEqual(show(events), [["BUYERS_TRAPPED", "POSSIBLE", 7010, "08:10"], ["BUYERS_TRAPPED", "CONFIRMED", 7010, "08:15"]]);
  const [p, c] = traps(events);
  assert.equal(p.breakPts, 3);
  assert.equal(p.trapId, c.trapId);
  assert.equal(p.id, `${p.trapId}:POSSIBLE`);
  assert.equal(c.id, `${p.trapId}:CONFIRMED`);
  assert.equal(azOf(c.tenMinuteBarTime), "08:10");
  assert.equal(c.tenMinuteClose, 7000);
  assert.equal(c.possibleBarTime, p.barTime);
  assert.equal(c.breakPts, 3);
  assert.equal(p.confirmedSameBar, false);
  assert.equal(p.tenMinuteClose, null);
});

test("stage 2: the 10m bar closes beyond the level -> CANCELLED (real breakout), no warning", () => {
  const { events, card } = steps(series({ 2: { high: 7013, close: 7006 }, 3: { high: 7016, low: 7006, close: 7014 } }), { gate: ZONE });
  assert.deepEqual(show(events).slice(0, 2), [["BUYERS_TRAPPED", "POSSIBLE", 7010, "08:10"], ["BUYERS_TRAPPED", "CANCELLED", 7010, "08:15"]]);
  const x = traps(events)[1];
  assert.equal(x.cancelReason, "TEN_MINUTE_CLOSED_BEYOND_LEVEL");
  assert.equal(x.closeBeyondPts, 4);
  assert.equal(x.warning, null);
  assert.equal(x.pokeExtreme, 7016, "extreme includes the 10m bar");
  assert.equal(card.warnings.LONG_RISK, false);
  // closing exactly at the level is not back inside either
  const at = steps(series({ 2: { high: 7013, close: 7006 }, 3: { high: 7012, low: 7006, close: 7010 } }));
  assert.equal(traps(at.events)[1].cancelReason, "TEN_MINUTE_CLOSED_AT_LEVEL");
});

test("stage 1 on the 2nd 5m bar: both closes land together -> CONFIRMED on the same bar, one event", () => {
  const { events } = steps(series({ 3: { high: 7013, close: 7006 } })); // 08:15 bar = 2nd half of 08:10-08:20
  assert.deepEqual(show(events), [["BUYERS_TRAPPED", "CONFIRMED", 7010, "08:15"]]);
  assert.equal(traps(events)[0].confirmedSameBar, true);
  assert.equal(traps(events)[0].tenMinuteClose, 7006);
});

test("support mirror: SELLERS_TRAPPED POSSIBLE -> CONFIRMED", () => {
  const { events } = steps(series({ 4: { low: 6987, close: 6995 } }));
  assert.deepEqual(show(events), [["SELLERS_TRAPPED", "POSSIBLE", 6990, "08:20"], ["SELLERS_TRAPPED", "CONFIRMED", 6990, "08:25"]]);
});

test("finished bars only: the 10m bar counts only once its 2nd 5m bar is finished (no lookahead)", () => {
  const bars = series({ 2: { high: 7013, close: 7006 } });
  // build while the 08:15 bar is still forming: POSSIBLE only, waiting
  const r = build(bars.slice(0, 4), AZ("08:18"));
  assert.deepEqual(show(r.card.newEvents), [["BUYERS_TRAPPED", "POSSIBLE", 7010, "08:10"]]);
  assert.equal(r.card.possibleTraps.length, 1);
  assert.equal(azOf(r.card.possibleTraps[0].confirmBarTime), "08:15");
  assert.equal(r.card.sessionCounts.trapStates.AWAITING_10M, 1);
  // next build after it finished: CONFIRMED, nothing waiting
  const r2 = build(bars.slice(0, 4), AZ("08:21"), { memory: r.memory });
  assert.deepEqual(show(r2.card.newEvents), [["BUYERS_TRAPPED", "CONFIRMED", 7010, "08:15"]]);
  assert.deepEqual(r2.card.possibleTraps, []);
  assert.equal(r2.card.sessionCounts.trapStates.CONFIRMED, 1);
  assert.equal(r2.card.sessionCounts.trapStates.AWAITING_10M, 0);
  assert.equal(r2.card.sessionCounts.BUYERS_TRAPPED, 1, "a trap is counted once, not per stage");
});

test("step-by-step and one catch-up build give the same events; restart through the state file between the stages too", () => {
  const bars = series({ 2: { high: 7013, close: 7006 }, 9: { low: 6987, close: 6995 }, 10: { low: 6986, close: 6996 } });
  const a = steps(bars).events.map((e) => e.id);
  const b = build(bars, bars.at(-1).time + 6 * MIN).card.newEvents.map((e) => e.id);
  assert.deepEqual(b, a);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29-868-"));
  const file = path.join(dir, "lt.json");
  const first = build(bars.slice(0, 3), bars[2].time + 6 * MIN); // POSSIBLE waiting
  writeEngine29LevelsTrapsMemory(first.memory, file);
  const mem = readEngine29LevelsTrapsMemory(file);
  assert.equal(mem.trapRule, TRAP_RULE);
  assert.equal(mem.awaiting.length, 1);
  assert.equal(typeof mem.awaiting[0].confirmBarTime, "number");
  const second = build(bars, bars.at(-1).time + 6 * MIN, { memory: mem });
  assert.deepEqual([...first.card.newEvents, ...second.card.newEvents].map((e) => e.id), a);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("missing 2nd 5m bar (data gap): the POSSIBLE trap is never resolved from a later bar; counted as possibleNoTenMinuteBar", () => {
  const bars = series({ 2: { high: 7013, close: 7006 } }).filter((_, i) => i !== 3); // 08:15 bar missing
  const { card, events } = steps(bars);
  assert.deepEqual(show(events), [["BUYERS_TRAPPED", "POSSIBLE", 7010, "08:10"]]);
  assert.deepEqual(card.possibleTraps, []);
  assert.equal(card.trapFilter.session.counts.possibleNoTenMinuteBar, 1);
});

// ---------- filters ----------

test("min break: a key level poked by less than 2.0 pts is no trap (logged BREAK_TOO_SMALL with breakPts); exactly 2.0 is", () => {
  const small = steps(series({ 2: { high: 7011.75, close: 7006 } }));
  assert.deepEqual(traps(small.events), []);
  const d = small.card.trapFilter.session.counts.dropped;
  assert.equal(d.BREAK_TOO_SMALL, 1);
  assert.equal(small.memory.droppedTraps[0].reason, "BREAK_TOO_SMALL");
  assert.equal(small.memory.droppedTraps[0].breakPts, 1.75);
  assert.equal(small.memory.droppedTraps[0].session, "RTH");
  assert.equal(traps(steps(series({ 2: { high: 7012, close: 7006 } })).events)[0].breakPts, 2);
  // the poke that grows over later bars counts its full extreme
  const grows = steps(series({ 2: { high: 7011, close: 7010.5 }, 3: { high: 7012.5, low: 7009, close: 7008 } }));
  assert.equal(traps(grows.events)[0].breakPts, 2.5);
});

test("key levels only: 5m swing, pre-market and session high / low never trap (logged NOT_KEY_LEVEL); 1h swing, prior session, Engine 18 line, zone edge do", () => {
  // a 5m swing high at 7008 (bar 3), then a 3-pt break + close back at bar 7; no key level there
  const bars = series({ 3: { high: 7008, close: 7001 }, 7: { high: 7011, close: 7004 } });
  const { events, card } = steps(bars, { sub: submicro([]) });
  assert.ok(card.currentLevels.some((l) => l.price === 7008 && l.sources.includes("SWING_HIGH_5M")), "still a level for display");
  assert.deepEqual(traps(events), []);
  assert.ok(card.trapFilter.session.counts.dropped.NOT_KEY_LEVEL >= 1);
  // session high (7020 from bar 0) broken by 3 and closed back: not a key level
  const sh = steps(series({ 5: { high: 7023, close: 7015 } }), { sub: submicro([]) });
  assert.deepEqual(traps(sh.events), []);
  // the same 7008 as a Submicro level (key) does trap
  const key = steps(bars, { sub: submicro([7008]) });
  assert.ok(traps(key.events).some((e) => e.level === 7008 && e.state === "CONFIRMED"));
});

test("zone: edges are key levels, the midline is not", () => {
  const gate = { available: true, inZone: true, zones: [{ id: "Z1", low: 6990, high: 7012, midline: 7005 }] };
  const { events } = steps(series({ 3: { high: 7015, close: 7003 } }), { gate, sub: submicro([]) });
  assert.deepEqual(show(events), [["BUYERS_TRAPPED", "CONFIRMED", 7012, "08:15"]]);
  assert.deepEqual(traps(events)[0].levelSources, ["ZONE_EDGE_HIGH"]);
});

test("merge: levels within 1.0 pt are one cluster; one candle makes at most one trap per side", () => {
  const sub = submicro([7010, 7010.75, 7014, 6990]);
  const { events, card } = steps(series({ 3: { high: 7017, close: 7006 } }), { sub });
  const t = traps(events);
  assert.equal(t.length, 1, "three resistance levels broken and closed back below: one trap");
  assert.equal(t[0].level, 7014, "the outermost broken level");
  assert.deepEqual(t[0].mergedLevels, []);
  const c = traps(steps(series({ 3: { high: 7013, close: 7006 } }), { sub }).events);
  assert.deepEqual(c.map((e) => [e.level, e.mergedLevels]), [[7010.75, [7010]]], "levels within 1.0 pt: one cluster");
  assert.equal(card.trapFilter.session.counts.dropped.MERGED_SAME_BAR_SIDE, 2);
  // the other side on the same candle is its own trap
  const both = steps(series({ 3: { high: 7013, low: 6987, close: 7000 } }));
  assert.deepEqual(show(both.events).map((x) => x[0]).sort(), ["BUYERS_TRAPPED", "SELLERS_TRAPPED"]);
});

test("cooldown: the same cluster and side does not fire again for 30 min; after 30 min it can", () => {
  const sp = { 3: { high: 7013, close: 7006 }, 5: { high: 7013.5, close: 7006 }, 9: { high: 7012.5, close: 7006 } };
  const { events, card } = steps(series(sp));
  // 08:15 fires; 08:25 (10 min later, level 7010) is in cooldown; 08:45 (30 min later) fires again
  assert.deepEqual(show(events), [["BUYERS_TRAPPED", "CONFIRMED", 7010, "08:15"], ["BUYERS_TRAPPED", "CONFIRMED", 7010, "08:45"]]);
  assert.equal(card.trapFilter.session.counts.dropped.COOLDOWN, 1);
  // a level within 1.0 pt counts as the same cluster
  const near = steps(series({ 3: { high: 7013, close: 7006 }, 5: { high: 7013.5, close: 7006 } }), { sub: submicro([7010]) });
  const near2 = steps(series({ 3: { high: 7013, close: 7006 }, 5: { high: 7014, close: 7006 } }), { sub: submicro([7010, 7010.75]) });
  assert.equal(traps(near.events).length, 1);
  assert.equal(traps(near2.events).length, 1);
  // the other side is not in cooldown
  const other = steps(series({ 3: { high: 7013, close: 7006 }, 5: { low: 6987, close: 6995 } }));
  assert.equal(traps(other.events).length, 2);
  assert.ok(card.cooldowns.every((k) => k.until));
});

// ---------- overnight and cash pre-market high / low (owner Dec 14 follow-up) ----------

// Quiet 5m bars from Dec 9 16:00 AZ to Dec 10 `untilHm` AZ, with specials by AZ time "DD HH:MM".
function dayBars(special = {}, untilHm = "08:30") {
  const out = [];
  for (let t = AZD("09", "16:00"); t < AZ(untilHm); t += 5 * MIN) {
    const key = new Date(t - 7 * 3600 * 1000).toISOString().slice(8, 16).replace("T", " ");
    out.push({ time: t, ...Q, ...(special[key] || {}) });
  }
  return out;
}
const srcAt = (bars, t, src) => levelsAt({ bars, barTime: t, submicro: submicro([]) }).filter((l) => l.sources.includes(src)).map((l) => l.price);

test("windows: overnight = previous day 16:00 -> 06:30 AZ, pre-market = 06:30 -> 07:30 AZ (named constants)", () => {
  assert.deepEqual(OVERNIGHT_WINDOW_AZ, { from: { hour: 16, minute: 0 }, to: { hour: 6, minute: 30 } });
  assert.deepEqual(PREMARKET_WINDOW_AZ, { from: { hour: 6, minute: 30 }, to: { hour: 7, minute: 30 } });
  const w = levelWindowsAt(AZ("09:00"));
  assert.deepEqual([w.overnight.from, w.overnight.to, w.premarket.from, w.premarket.to], [AZD("09", "16:00"), AZ("06:30"), AZ("06:30"), AZ("07:30")]);
  assert.equal(levelWindowsAt(AZ("15:55")).overnight.from, AZD("09", "16:00"), "still the same day before 16:00");
  assert.equal(levelWindowsAt(AZ("16:00")).overnight.from, AZ("16:00"), "a new overnight window at 16:00");
});

test("overnight high: a key level from the bar after the one that set it finishes, not before; later bars outside the window do not move it", () => {
  const bars = dayBars({ "10 02:00": { high: 7030 }, "10 06:40": { high: 7040 } });
  assert.deepEqual(srcAt(bars, AZ("02:00"), "OVERNIGHT_HIGH"), [7002], "02:00 bar still forming: not seen");
  assert.deepEqual(srcAt(bars, AZ("02:05"), "OVERNIGHT_HIGH"), [7030]);
  assert.deepEqual(srcAt(bars, AZ("07:00"), "OVERNIGHT_HIGH"), [7030], "the 06:40 bar is in the pre-market window");
  assert.deepEqual(srcAt(bars, AZ("07:00"), "CASH_PREMARKET_HIGH"), [7040]);
  assert.deepEqual(srcAt(bars, AZ("13:55"), "OVERNIGHT_HIGH"), [7030], "stays through the regular session");
  // the window must be covered from (near) 16:00 AZ: bars from 05:00 only -> skipped with a reason
  const late = bars.filter((b) => b.time >= AZ("05:00"));
  assert.deepEqual(srcAt(late, AZ("07:00"), "OVERNIGHT_HIGH"), []);
  assert.equal(overnightPremarketAt(late, AZ("07:00")).overnight.reason, "OVERNIGHT_WINDOW_NOT_COVERED");
});

test("pre-market low: exists only once a 06:30+ bar is finished, follows the low so far, final from 07:30, gone at the next 16:00 AZ", () => {
  const bars = dayBars({ "10 03:00": { low: 6950 }, "10 06:45": { low: 6970 } }, "16:30");
  assert.deepEqual(srcAt(bars, AZ("06:30"), "CASH_PREMARKET_LOW"), [], "no finished bar in the window yet");
  assert.deepEqual(srcAt(bars, AZ("06:35"), "CASH_PREMARKET_LOW"), [6998], "the 06:30 bar");
  assert.deepEqual(srcAt(bars, AZ("06:45"), "CASH_PREMARKET_LOW"), [6998], "06:45 bar still forming");
  assert.deepEqual(srcAt(bars, AZ("06:50"), "CASH_PREMARKET_LOW"), [6970]);
  assert.deepEqual(srcAt(bars, AZ("06:50"), "OVERNIGHT_LOW"), [6950]);
  const p = overnightPremarketAt(bars, AZ("07:30"));
  assert.equal(p.premarket.final, true);
  assert.equal(overnightPremarketAt(bars, AZ("07:25")).premarket.final, false);
  assert.deepEqual(srcAt(bars, AZ("13:55"), "CASH_PREMARKET_LOW"), [6970]);
  assert.deepEqual(srcAt(bars, AZ("16:00"), "CASH_PREMARKET_LOW"), [], "new day: no pre-market yet");
  assert.deepEqual(srcAt(bars, AZ("16:00"), "OVERNIGHT_LOW"), [], "new overnight window has no finished bar yet");
  // the card shows both windows
  const { card } = build(bars.filter((b) => b.time < AZ("08:00")), AZ("08:01"), { sub: submicro([]) });
  assert.equal(card.sources.overnightPremarket.premarket.low, 6970);
  assert.equal(card.sources.overnightPremarket.overnight.low, 6950);
});

test("Case #1 shape (synthetic): sellers trapped at the pre-market low (4 pt break at 07:15, back above at 07:20) -> POSSIBLE 07:20, CONFIRMED by the 10m bar at 07:25", () => {
  const bars = dayBars({
    "10 03:00": { low: 6950 }, // overnight low, far below
    "10 06:45": { low: 6970 }, // pre-market low
    "10 07:15": { open: 6990, high: 6992, low: 6966, close: 6968 }, // breaks 6970 by 4, closes below
    "10 07:20": { open: 6968, high: 6982, low: 6967, close: 6980 }, // closes back above
    "10 07:25": { open: 6980, high: 6990, low: 6978, close: 6985 }, // 10m bar 07:20-07:30 closes above
  }, "07:40");
  let memory = null;
  const fired = [];
  for (const b of bars.filter((x) => x.time >= AZ("06:00"))) {
    const now = b.time + 6 * MIN;
    const r = build(bars.filter((x) => x.time + 5 * MIN <= now), now, { sub: submicro([]), memory });
    memory = r.memory;
    fired.push(...r.card.newEvents.map((e) => ({ ...e, seenAt: now })));
  }
  // (earlier traps at the running overnight low 6,998 are the synthetic quiet bars; not part of this case)
  const t = traps(fired).filter((e) => e.barTime >= new Date(AZ("07:00")).toISOString());
  assert.deepEqual(t.map((e) => [e.type, e.state, e.level, azOf(e.barTime), azOf(new Date(e.seenAt).toISOString())]), [
    ["SELLERS_TRAPPED", "POSSIBLE", 6970, "07:20", "07:26"],
    ["SELLERS_TRAPPED", "CONFIRMED", 6970, "07:25", "07:31"],
  ]);
  assert.ok(t[0].levelSources.includes("CASH_PREMARKET_LOW"));
  assert.equal(t[0].breakPts, 4);
  assert.equal(azOf(t[0].pokeBarTime), "07:15");
  assert.equal(t[0].session, "RTH");
  // with a poke of only 1.5 pts it is no trap (min break stays 2.0)
  const small = dayBars({ "10 06:45": { low: 6970 }, "10 07:15": { open: 6990, high: 6992, low: 6968.5, close: 6969 }, "10 07:20": { close: 6980, low: 6968.75 } }, "07:40");
  assert.deepEqual(traps(build(small, AZ("07:41"), { sub: submicro([]) }).card.newEvents).filter((e) => e.level === 6970), []);
});

// ---------- session ----------

test("session: stage-1 bar opening 07:00-14:00 AZ is RTH, else OVERNIGHT (kept for learning)", () => {
  assert.equal(trapSessionOf(AZ("06:55")), "OVERNIGHT");
  assert.equal(trapSessionOf(AZ("07:00")), "RTH");
  assert.equal(trapSessionOf(AZ("13:55")), "RTH");
  assert.equal(trapSessionOf(AZ("14:00")), "OVERNIGHT");
  assert.equal(trapSessionOf(AZD("13", "16:30")), "OVERNIGHT"); // Sunday open
  const night = steps(series({ 3: { high: 7013, close: 7006 } }, 8, AZ("04:00")));
  assert.equal(traps(night.events)[0].session, "OVERNIGHT");
  assert.equal(night.card.sessionCounts.trapSessions.OVERNIGHT, 1);
  // a trap whose 10m proof lands later keeps its stage-1 session on every event
  const edge = steps(series({ 2: { high: 7013, close: 7006 } }, 6, AZ("06:50")));
  assert.deepEqual(traps(edge.events).map((e) => [azOf(e.barTime), e.session]), [["07:00", "RTH"], ["07:05", "RTH"]]);
});

// ---------- warnings ----------

test("warnings: only a CONFIRMED in-zone trap sets LONG_RISK / SHORT_RISK; POSSIBLE and CANCELLED never do", () => {
  const bars = series({ 2: { high: 7013, close: 7006 } });
  const p = steps(bars, { gate: ZONE }, 3);
  assert.equal(traps(p.events)[0].state, "POSSIBLE");
  assert.equal(traps(p.events)[0].warning, null);
  assert.equal(traps(p.events)[0].inZone, true);
  assert.equal(p.card.warnings.LONG_RISK, false);
  const c = steps(bars, { gate: ZONE }, 4);
  const conf = traps(c.events).find((e) => e.state === "CONFIRMED");
  assert.equal(conf.warning, "LONG_RISK");
  assert.equal(c.card.warnings.LONG_RISK, true);
  assert.equal(c.card.warnings.active[0].eventId, conf.id);
  assert.equal(c.card.warnings.active[0].setBarTime, conf.barTime);
  const s = steps(series({ 4: { low: 6987, close: 6995 } }), { gate: ZONE }, 6);
  assert.equal(s.card.warnings.SHORT_RISK, true);
  // out of zone: CONFIRMED, no warning
  const out = steps(bars, { gate: { available: true, inZone: false, zones: [] } }, 4);
  assert.equal(out.card.warnings.LONG_RISK, false);
});

// ---------- rejections unchanged ----------

test("rejections are unchanged: same events whether or not a small poke nearby is a trap", () => {
  const bars = series({ 2: { high: 7009.5, close: 7004 }, 6: { low: 6990.5, close: 6996 } });
  const { events } = steps(bars);
  assert.deepEqual(events.map((e) => [e.type, e.level, azOf(e.barTime)]), [["REJECTED", 7010, "08:10"], ["REJECTED", 6990, "08:30"]]);
  assert.ok(events.every((e) => e.state === undefined && e.session === undefined), "rejections get no trap fields");
});

// ---------- memory from before #868 ----------

test("memory from before #868 (no trapRule / awaiting / cooldowns): read as empty; events and open breaks kept", () => {
  const bars = series({ 2: { high: 7013, close: 7011 }, 3: { high: 7012, low: 7006, close: 7007 } });
  const old = steps(bars, {}, 3).memory;
  const pre = { ...old };
  delete pre.trapRule; delete pre.awaiting; delete pre.cooldowns; delete pre.trapFilterSession; delete pre.droppedTraps;
  pre.events = [{ id: "ESH7:7000.00:RES:old", type: "BUYERS_TRAPPED", barTime: new Date(bars[1].time).toISOString(), level: 7000, contract: "ESH7" }];
  const { card, memory } = build(bars, bars[3].time + 6 * MIN, { memory: pre });
  assert.deepEqual(show(card.newEvents), [["BUYERS_TRAPPED", "CONFIRMED", 7010, "08:15"]], "the open break carried over");
  assert.equal(memory.trapRule, TRAP_RULE);
  assert.equal(card.sessionCounts.BUYERS_TRAPPED, 2, "a pre-#868 event counts once");
});

// ---------- consumers ----------

test("squeeze: a trap counts once at its 5m bar; its later CONFIRMED and any CANCELLED are not traps against the squeeze", () => {
  const bars = series({ 2: { high: 7013, close: 7006 }, 3: { high: 7016, low: 7006, close: 7014 } });
  const { card } = steps(bars);
  const sq = resolveEngine29Squeeze({ bars5m: bars5m(bars), levelsTraps: card, priorMemory: null, now: bars.at(-1).time + 6 * MIN });
  assert.equal(sq.sources.levelsTraps.available, true);
  assert.deepEqual(traps(card.recentEvents).map((e) => e.state), ["POSSIBLE", "CANCELLED"]);
  const byBar = trapsByBar(card, "ESH7").map;
  assert.deepEqual([...byBar.entries()].map(([t, list]) => [azOf(t), list.map((e) => e.state)]), [["08:10", ["POSSIBLE"]]]);
  // POSSIBLE -> CONFIRMED on the next bar: still one trap, at 08:10
  const conf = steps(series({ 2: { high: 7013, close: 7006 } })).card;
  assert.deepEqual([...trapsByBar(conf, "ESH7").map.entries()].map(([t, list]) => [azOf(t), list.map((e) => e.state)]), [["08:10", ["POSSIBLE"]]]);
  // same-bar CONFIRMED counts at its bar
  const same = steps(series({ 3: { high: 7013, close: 7006 } })).card;
  assert.deepEqual([...trapsByBar(same, "ESH7").map.entries()].map(([t, list]) => [azOf(t), list.map((e) => e.state)]), [["08:15", ["CONFIRMED"]]]);
});

test("chart events: traps carry state, trapId, session, breakPts (additive); pre-#868 events show null", () => {
  const bars = series({ 2: { high: 7013, close: 7006 }, 7: { low: 6987, close: 6995 } });
  const { memory } = steps(bars, { gate: ZONE });
  memory.events.unshift({ id: "ESH7:6999.00:RES:old", type: "BUYERS_TRAPPED", barTime: new Date(bars[1].time).toISOString(), level: 6999, side: "RESISTANCE", contract: "ESH7" });
  const out = buildEngine29ChartEvents({ levelsTrapsMemory: memory, now: bars.at(-1).time + 6 * MIN });
  const t = out.events.filter((e) => e.type !== "REJECTED");
  assert.deepEqual(t.map((e) => [e.type, e.state, e.session, e.breakPts]), [
    ["BUYERS_TRAPPED", null, null, null],
    ["BUYERS_TRAPPED", "POSSIBLE", "RTH", 3],
    ["BUYERS_TRAPPED", "CONFIRMED", "RTH", 3],
    ["SELLERS_TRAPPED", "CONFIRMED", "RTH", 3],
  ]);
  assert.equal(t[1].trapId, t[2].trapId);
  assert.equal(t[2].warning, "LONG_RISK");
  assert.deepEqual(out.trapStateCounts, { BUYERS_TRAPPED_NO_STATE: 1, BUYERS_TRAPPED_POSSIBLE: 1, BUYERS_TRAPPED_CONFIRMED: 1, SELLERS_TRAPPED_CONFIRMED: 1 });
  assert.deepEqual(out.trapSessionCounts, { RTH: 3 });
  assert.equal(out.counts.BUYERS_TRAPPED, 3, "existing counts unchanged in meaning (events by type)");
});

test("evidence only: no buy / sell / long / short / GO / entry words in the card", () => {
  const { card } = steps(series({ 2: { high: 7013, close: 7006 }, 7: { low: 6987, close: 6995 }, 11: { high: 7011, close: 7006 } }), { gate: ZONE });
  const text = JSON.stringify(card).replace(/LONG_RISK|SHORT_RISK/g, "");
  assert.doesNotMatch(text, /\b(BUY|SELL|LONG|SHORT|GO|ENTRY|ENTER)\b/i);
});
