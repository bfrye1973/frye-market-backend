// Engine 3 v7 — Part 3: ZONE STATE + ZONE MEMORY (spec §2.3, rules 4, 5, 6, 23).
// Pure, never throws (the orchestrator catches).
//
// Zone state from COMPLETED 5m bars (rule 4):
//   BROKEN  a completed 5m bar whose whole body is beyond an edge.
//   SWEPT   a completed 5m bar wicked beyond an edge and closed back inside.
//   INTACT  otherwise.
// Rule 5: while broken, the midline A++ against the break is off; a break-retest
//   is allowed. Intact again = a completed 5m close back inside AND then a
//   pullback to the broken edge from inside that holds on a completed 5m bar.
// Rule 6: price that ran beyond an edge (a sweep, or a short excursion/break)
//   and then closed back inside on a completed 5m bar = REJECTION of that push,
//   never strength. Published as `rejection` (direction = the rejected push).
// Rule 23 (zone memory): calls reset on leaving, zone history does not. For the
//   session, every midline / edge test on completed 5m and 10m bars is kept:
//   who won, how fast price arrived, volume. A per-level defense counter
//   (rule 8 input) counts consecutive defended tests; a close through the level
//   by the attackers (failed defense) resets it.
// Rule 3 defense QUALITY (R1, research hypothesis): confidence rises over defended
//   tests 1 -> 3; from test 4 it stays (bounces stay strong) or falls one step per
//   test that shows weakening: SHRINKING_BOUNCE (move away from the test extreme
//   smaller than the last one), LOWER_HIGHS_PRESSING (buyers' bounce highs lower;
//   mirror: sellers' bounce lows higher), DEEPER_PENETRATION; a clearly bigger bounce
//   (BIGGER_BOUNCE) or shallower attacker probes (SHALLOWER_PROBES) offset them. No decay by count. A
//   close through resets; a reclaim needs fresh defense.
// Every completed bar is processed exactly once per zone (cursors).

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";

const SCHEMA = "engine3.v7.zoneState.v1";
const DAY = 86400000;
const median = (xs) => {
  const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
};

// Session = from one CME Globex open (17:00 America/Chicago, so DST is handled:
// 16:00 AZ in winter, 15:00 AZ in summer) to the next. OWNER-OPEN (Sentinel N2).
const PHX = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function chicagoOffsetMs(ms) {
  const p = Object.fromEntries(PHX.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  return asUtc - Math.floor(ms / 60000) * 60000; // local - UTC
}
export function sessionOf(ms, config = ENGINE3_V7_CONFIG) {
  if (!Number.isFinite(ms)) return { key: null, startMs: null };
  const off = chicagoOffsetMs(ms);
  const local = ms + off - config.zoneState.sessionResetChicagoHour * 3600000;
  const key = Math.floor(local / DAY);
  return { key, startMs: key * DAY + config.zoneState.sessionResetChicagoHour * 3600000 - off };
}
export const sessionKeyOf = (ms, config = ENGINE3_V7_CONFIG) => sessionOf(ms, config).key;

function freshZone(g) {
  return {
    key: g.key, low: g.low, high: g.high, midline: g.midline, width: g.width,
    cursor5m: null, cursor10m: null,
    status: "INTACT",
    brk: null,            // { direction: UP|DOWN, edge, atMs, reclaimedAtMs }
    lastSweep: null,      // { direction, edge, atMs, extreme }
    rejection: null,      // { direction, edge, atMs, extreme, kind }
    excursion: null,      // { direction, startedAtMs, extreme } beyond an edge, not yet resolved
    lastClose5m: null,
    tests: [],
    defense: {},          // `${tf}|${level}` -> { side: SELLERS|BUYERS, count, lastTestCloseMs, lastTestStartMs, resetAtMs }
    ranges: { "5m": [], "10m": [] },
    volumes: { "5m": [], "10m": [] },
  };
}

const levelsOf = (z) => [["MIDLINE", z.midline], ["TOP", z.high], ["BOTTOM", z.low]];

const freshQuality = () => ({ confidence: 0, state: "NONE", signs: [], bounces: [] });
function scoreTest(d, test, b, L, config) {
  const zc = config.zoneState, q = d.quality ?? freshQuality();
  const B = d.side === "BUYERS";
  const pen = B ? L - test.extreme : test.extreme - L;
  const done = q.bounces; // bounces of the earlier tests in this streak (complete now)
  const size = (x) => Math.abs(x.peak - x.extreme);
  const signs = [];
  if (done.length >= 2 && size(done.at(-1)) < zc.defenseBounceShrinkRatio * size(done.at(-2))) signs.push("SHRINKING_BOUNCE");
  if (done.length >= 2 && (B ? done.at(-1).peak < done.at(-2).peak : done.at(-1).peak > done.at(-2).peak)) signs.push("LOWER_HIGHS_PRESSING");
  if (done.length >= 1 && pen > done.at(-1).penetration + zc.defensePenetrationTolPts) signs.push("DEEPER_PENETRATION"); // sub-tolerance pokes are noise
  // Strength signs offset weakening: a clearly bigger bounce (Case 001 P2: ~39 pts after test 4), or the
  // attackers' probes getting SHALLOWER (failed opposing progress: the current probe is shallower than the first
  // of the streak by more than the tolerance). Root cause of the Case 001 5m misread (Sentinel #519 re-review 3):
  // defender bounces were read alone while the attackers were failing harder each time (7,438 -> 7,434.5).
  const strong = [];
  if (done.length >= 2 && size(done.at(-1)) * zc.defenseBounceShrinkRatio >= size(done.at(-2))) strong.push("BIGGER_BOUNCE");
  // Probe TREND over the last 3 steps (Sentinel #519 re-review 3): most steps shallower and net shallower by more
  // than the tolerance = strength; every step deeper and net deeper by more than the tolerance = CREEPING_DEEPER.
  const pens = [...done.map((x) => x.penetration), pen].slice(-4);
  const steps = pens.slice(1).map((x, i) => x - pens[i]);
  const net = pens.at(-1) - pens[0];
  if (steps.length >= 2 && steps.every((x) => x > 0) && net > zc.defensePenetrationTolPts && !signs.includes("DEEPER_PENETRATION")) signs.push("CREEPING_DEEPER");
  if (steps.length >= 2 && steps.filter((x) => x < 0).length * 2 > steps.length && net < -zc.defensePenetrationTolPts && !signs.some((x) => /PENETRATION|DEEPER/.test(x))) strong.push("SHALLOWER_PROBES");
  const by = zc.defenseConfidenceByTest;
  const late = d.count >= zc.defenseQualityFromTest;
  let conf = !late ? by[Math.min(d.count, by.length) - 1]
    : signs.length && !strong.length ? Math.max(0, q.confidence - zc.defenseWeakeningStep)
    : strong.length && !signs.length ? Math.min(by.at(-1), q.confidence + zc.defenseWeakeningStep) : q.confidence;
  conf = Math.round(conf * 100) / 100;
  const state = !late ? "RISING" : signs.length && !strong.length ? "WEAKENING" : "HOLDING";
  d.quality = { confidence: conf, state, signs, strengthSigns: strong, bounces: [...done, { extreme: test.extreme, peak: b.close, penetration: pen, testCloseMs: b.closeTimeMs }].slice(-6) };
}

// One completed bar of timeframe tf: memory tests + defense counters.
function recordTests(z, tf, b, prev, config) {
  if (!prev) return;
  const tol = config.zoneState.touchTolPts;
  const mr = median(z.ranges[tf]);
  const mv = median(z.volumes[tf]);
  const speed = mr && prev.high - prev.low >= config.zoneState.fastArrivalRangeMult * mr ? "FAST" : "NORMAL";
  const vol = !Number.isFinite(b.volume) || !mv ? "UNKNOWN"
    : b.volume >= config.zoneState.highVolumeMult * mv ? "HIGH" : b.volume <= config.zoneState.lowVolumeMult * mv ? "LOW" : "NORMAL";
  for (const [level, L] of levelsOf(z)) {
    const key = `${tf}|${level}`;
    const d = z.defense[key] ?? { side: null, count: 0, lastTestCloseMs: null, lastTestStartMs: null, resetAtMs: null };
    // Bounce of the latest defended test: how far price moved away from its extreme since.
    const lb = d.count > 0 ? d.quality?.bounces?.at(-1) : null;
    if (lb && b.closeTimeMs > lb.testCloseMs) lb.peak = d.side === "BUYERS" ? Math.max(lb.peak, b.high) : Math.min(lb.peak, b.low);
    // Side the test comes from: the previous close; if that closed exactly AT the
    // level, the side this bar opened on; if it also opened at the level, the
    // previous bar's open (live fix: the real 06:30 B-high bar closed exactly at
    // the midline and the 06:40 test was lost).
    const ref = prev.close !== L ? prev.close : b.open !== L ? b.open : prev.open;
    // A bar that opens exactly at the level is a new test only if it pokes through
    // by more than the touch tolerance (otherwise it is the same touch continuing).
    const atOpenOk = (beyond) => b.open !== L || beyond > tol;
    let test = null;
    if (ref < L && b.open <= L && b.high >= L - tol && atOpenOk(b.high - L)) {
      // From below: a close AT or under the level holds for the sellers (it did not close through).
      test = { fromSide: "BELOW", winner: b.close <= L ? "SELLERS" : "BUYERS", extreme: b.high };
    } else if (ref > L && b.open >= L && b.low <= L + tol && atOpenOk(L - b.low)) {
      test = { fromSide: "ABOVE", winner: b.close >= L ? "BUYERS" : "SELLERS", extreme: b.low };
    }
    if (test) {
      const defended = (test.fromSide === "BELOW" && test.winner === "SELLERS") || (test.fromSide === "ABOVE" && test.winner === "BUYERS");
      z.tests.push({ tf, level, price: L, fromSide: test.fromSide, winner: test.winner, defended, barStartMs: b.startMs, barCloseMs: b.closeTimeMs, extreme: test.extreme, close: b.close, speed, volume: vol });
      if (defended) {
        if (d.side === test.winner && d.count > 0) d.count += 1; else { d.side = test.winner; d.count = 1; d.quality = freshQuality(); }
        d.lastTestCloseMs = b.closeTimeMs; d.lastTestStartMs = b.startMs; d.lastExtreme = test.extreme;
        scoreTest(d, test, b, L, config);
      }
    }
    // Failed defense: a completed close through the level by the attackers resets it.
    if (d.side === "SELLERS" && b.close > L && d.count > 0) { d.count = 0; d.resetAtMs = b.closeTimeMs; d.quality = freshQuality(); }
    if (d.side === "BUYERS" && b.close < L && d.count > 0) { d.count = 0; d.resetAtMs = b.closeTimeMs; d.quality = freshQuality(); }
    z.defense[key] = d;
  }
  if (z.tests.length > config.zoneState.maxTestsPerZone) z.tests = z.tests.slice(-config.zoneState.maxTestsPerZone);
  z.tests.sort((a, b) => a.barCloseMs - b.barCloseMs || (a.tf < b.tf ? -1 : 1));
}

function pushStat(z, tf, b) {
  z.ranges[tf] = [...z.ranges[tf], b.high - b.low].slice(-60);
  if (Number.isFinite(b.volume)) z.volumes[tf] = [...z.volumes[tf], b.volume].slice(-60);
}

// One completed 5m bar: break / sweep / rejection / rule 5 retest.
function edgeEvents(z, b, prev, config) {
  const inside = (c) => c >= z.low && c <= z.high;
  const bodyLo = Math.min(b.open, b.close), bodyHi = Math.max(b.open, b.close);
  const minExc = config.zoneState.rejectionMinExcursionPctOfWidth * z.width;
  // Track a push beyond an edge that started from inside (prior 5m close inside).
  // Arriving from outside is an approach, not a push.
  const fromInside = Boolean(prev) && inside(prev.close);
  if (b.high > z.high && fromInside && z.excursion?.direction !== "UP") z.excursion = { direction: "UP", startedAtMs: b.startMs, extreme: b.high };
  else if (b.low < z.low && fromInside && z.excursion?.direction !== "DOWN") z.excursion = { direction: "DOWN", startedAtMs: b.startMs, extreme: b.low };
  if (z.excursion?.direction === "UP") z.excursion.extreme = Math.max(z.excursion.extreme, b.high);
  if (z.excursion?.direction === "DOWN") z.excursion.extreme = Math.min(z.excursion.extreme, b.low);

  // A break leaves the zone: the previous completed 5m bar closed or opened
  // inside it (an approach from outside, or a dip in and back out, is not a break).
  const prevTouched = Boolean(prev) && (inside(prev.close) || inside(prev.open));
  if (bodyLo > z.high && (prevTouched || z.brk?.direction === "UP")) {
    if (z.brk?.direction !== "UP" || z.brk.reclaimedAtMs) z.brk = { direction: "UP", edge: z.high, atMs: b.closeTimeMs, reclaimedAtMs: null, awayAtMs: null };
    z.status = "BROKEN";
  } else if (bodyHi < z.low && (prevTouched || z.brk?.direction === "DOWN")) {
    if (z.brk?.direction !== "DOWN" || z.brk.reclaimedAtMs) z.brk = { direction: "DOWN", edge: z.low, atMs: b.closeTimeMs, reclaimedAtMs: null, awayAtMs: null };
    z.status = "BROKEN";
  } else if (inside(b.close)) {
    const tol = config.zoneState.retestTolPctOfWidth * z.width;
    const away = (x) => (z.brk.direction === "DOWN" ? x.close >= z.low + tol : x.close <= z.high - tol);
    if (z.brk && !z.brk.reclaimedAtMs) {
      z.brk.reclaimedAtMs = b.closeTimeMs; // rule 5 part 1: closed back inside
      if (away(b)) z.brk.awayAtMs = b.closeTimeMs;
    } else if (z.brk && z.brk.reclaimedAtMs && !z.brk.awayAtMs) {
      // A pullback needs price to have moved away from the edge first.
      if (away(b)) z.brk.awayAtMs = b.closeTimeMs;
    } else if (z.brk && z.brk.awayAtMs && b.closeTimeMs > z.brk.awayAtMs) {
      // rule 5 part 2: a LATER pullback to the broken edge from inside that holds on a completed bar.
      const held = z.brk.direction === "DOWN" ? b.low <= z.low + tol && b.close >= z.low : b.high >= z.high - tol && b.close <= z.high;
      if (held) { z.brk = null; z.status = "INTACT"; }
    }
    // Rule 6: back inside after an excursion beyond an edge = rejection of that push.
    const e = z.excursion;
    if (e && b.closeTimeMs - e.startedAtMs <= config.zoneState.rejectionMaxExcursionMs) {
      const beyond = e.direction === "UP" ? e.extreme - z.high : z.low - e.extreme;
      const sameBar = e.startedAtMs === b.startMs;
      if (beyond >= minExc || sameBar) {
        z.rejection = { direction: e.direction, edge: e.direction === "UP" ? z.high : z.low, atMs: b.closeTimeMs, extreme: e.extreme, kind: sameBar ? "SWEEP" : "FAILED_EXCURSION" };
      }
      if (sameBar) { z.lastSweep = { direction: e.direction, edge: z.rejection?.edge ?? null, atMs: b.closeTimeMs, extreme: e.extreme }; if (z.status !== "BROKEN") z.status = "SWEPT"; }
    }
    if (e) z.excursion = null;
  }
  // A reclaimed break stays BROKEN until the rule 5 retest holds.
  if (!z.brk && z.status === "BROKEN") z.status = "INTACT";
  z.lastClose5m = b.close;
}

export function updateZoneState({ prior = null, zone = null, bars5m = [], bars10m = [], now = null, config = ENGINE3_V7_CONFIG } = {}) {
  const sess = sessionOf(now, config);
  const session = sess.key;
  let s = prior?.schema === SCHEMA ? structuredClone(prior) : null;
  if (!s || s.session !== session) s = { schema: SCHEMA, session, zones: {} };
  if (!zone || !Number.isFinite(now)) return { state: s, view: null };
  let z = s.zones[zone.key];
  if (!z) {
    z = freshZone(zone);
    s.zones[zone.key] = z;
    const keys = Object.keys(s.zones);
    if (keys.length > config.zoneState.maxZones) delete s.zones[keys[0] === zone.key ? keys[1] : keys[0]];
  }
  const sessionStartMs = sess.startMs;
  // Seed / backfill (live fix): if completed 10m bars from earlier in the session
  // than anything this zone has processed become available (cold start, or a state
  // saved before the 10m layer was passed in), rebuild the 10m memory from the
  // session open. Completed bars only; each bar still counted once.
  const early10 = bars10m.find((b) => b.closeTimeMs <= now && b.startMs >= sessionStartMs);
  // A state saved before first10mMs existed (#513): it cannot tell what was
  // processed, so rebuild on the FIRST cycle if a session bar starts more than one
  // bar before its cursor.
  const knownFrom = Number.isFinite(z.first10mMs) ? z.first10mMs : Number.isFinite(z.cursor10m) ? z.cursor10m - 20 * 60000 : null;
  if (early10 && knownFrom !== null && early10.startMs < knownFrom) {
    z.tests = z.tests.filter((t) => t.tf !== "10m");
    for (const k of Object.keys(z.defense)) if (k.startsWith("10m|")) delete z.defense[k];
    z.cursor10m = null; z.ranges["10m"] = []; z.volumes["10m"] = []; z.first10mMs = null;
    z.reseeded10mAtMs = now;
  }
  for (const [tf, bars, cursorKey] of [["5m", bars5m, "cursor5m"], ["10m", bars10m, "cursor10m"]]) {
    const done = bars.filter((b) => b.closeTimeMs <= now && b.startMs >= sessionStartMs);
    let prev = null;
    for (const b of done) {
      if (z[cursorKey] === null || b.closeTimeMs > z[cursorKey]) {
        if (tf === "5m") edgeEvents(z, b, prev, config);
        recordTests(z, tf, b, prev, config);
        pushStat(z, tf, b);
        z[cursorKey] = b.closeTimeMs;
        if (tf === "10m" && !Number.isFinite(z.first10mMs)) z.first10mMs = b.startMs;
      }
      prev = b;
    }
  }
  return { state: s, view: zoneView(z) };
}

export function zoneView(z) {
  if (!z) return null;
  return {
    status: z.status,
    zoneState: z.status.toLowerCase(),
    brk: z.brk ? { ...z.brk } : null,
    lastSweep: z.lastSweep ? { ...z.lastSweep } : null,
    rejection: z.rejection ? { ...z.rejection } : null,
    defense: structuredClone(z.defense),
    tests: z.tests,
    medianRange5m: median(z.ranges["5m"]),
    medianRange10m: median(z.ranges["10m"]),
    midline: z.midline,
    low: z.low,
    high: z.high,
  };
}

// Plain-language memory line for one level/side (used by sirens and reasons).
export function memoryLine(view, level, side, tf) {
  const d = view?.defense?.[`${tf}|${level}`];
  if (!d || d.side !== side || d.count <= 0) return null;
  const price = level === "MIDLINE" ? view.midline : level === "TOP" ? view.high : view.low;
  const q = d.quality, sz = (q?.bounces ?? []).map((x) => Math.abs(x.peak - x.extreme));
  const weak = q?.state === "WEAKENING" ? ` (defense weakening: ${q.signs.join(", ").toLowerCase().replace(/_/g, " ")}; bounces ${sz.join(" -> ")})` : "";
  return `${level.toLowerCase()} ${price} defended ${d.count}x on ${tf} by ${side.toLowerCase()}${weak}`;
}

export default updateZoneState;
