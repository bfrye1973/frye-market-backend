// Engine 3 v7 — Part 3: ZONE MEMORY (spec §2.3, rules 4, 8, 23; R2 Dec 2). Pure, never throws.
//
// R2 (owner, "take that out"): there is NO zone state any more: no intact / swept / broken, no rule 5 retest,
// no rule 6 rejected-push block. Leaving the zone + band is the visit (rule 2); losing the defended midline is
// the midline bias below. A sweep (a completed 5m bar wicks beyond an edge and closes back inside) is kept only
// as EVIDENCE for that edge's defenders (`lastSweep`), never as a state that blocks a call.
// Rule 23 (zone memory): calls reset on leaving, zone history does not. For the session, every midline / edge
//   test on completed 5m and 10m bars is kept (who won, speed, volume). A per-level defense counter (rule 8)
//   counts consecutive defended tests; a close THROUGH the level beyond the hold band resets it.
// R2 hold band: a close within `midlineHoldBandPts` of a level (or AT it) is a HOLD for the side that has been
//   defending it (this timeframe, else the 10m setup timeframe), never a win for the other side.
// R2 midline bias (owner principle, setup timeframe 10m): once one side has defended the midline 3+ times this
//   session, the bias is that side. It survives a single 10m close beyond the band; it ends (flips) only when a
//   completed 10m bar closes beyond the band AND the next completed 10m bar holds there.
// R2 contested: only when the OTHER side wins a recent 10m test decisively (close beyond the band) and the next
//   10m bar holds it. 5m readings never make the midline two-sided.
// Rule 3 defense QUALITY (R1, research hypothesis): see scoreTest.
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
    lastSweep: null,      // { direction, edge, atMs, extreme, defenders } evidence only
    bias: null,           // 10m midline bias { side, sinceMs, tests, pendingFlipMs, flippedAtMs }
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
    // R2 hold band: a close within the band (or AT the level) is a HOLD for the side that has been defending
    // the level (this timeframe; else the 10m setup timeframe; else the midline bias), never the other side's win.
    // Sentinel #534 (3): the band is the MIDLINE's only; the edges keep the plain close rule.
    const band = level === "MIDLINE" ? config.zoneState.midlineHoldBandPts : 0;
    const setupD = z.defense[`${config.zoneState.midlineBiasTimeframe}|${level}`];
    const defending = d.count > 0 ? d.side : setupD?.count > 0 ? setupD.side : level === "MIDLINE" ? z.bias?.side ?? null : null;
    const inBand = Math.abs(b.close - L) <= band;
    let test = null;
    if (ref < L && b.open <= L && b.high >= L - tol && atOpenOk(b.high - L)) {
      // From below: a close AT or under the level holds for the sellers (it did not close through).
      // Sentinel #534 (1): in-band credit only for a test from the DEFENDERS' side (sellers defend from below).
      test = { fromSide: "BELOW", winner: b.close <= L || (inBand && defending === "SELLERS") ? "SELLERS" : "BUYERS", extreme: b.high };
    } else if (ref > L && b.open >= L && b.low <= L + tol && atOpenOk(L - b.low)) {
      test = { fromSide: "ABOVE", winner: b.close >= L || (inBand && defending === "BUYERS") ? "BUYERS" : "SELLERS", extreme: b.low };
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
    // Failed defense: a completed close THROUGH the level beyond the hold band by the attackers resets it.
    if (d.side === "SELLERS" && b.close > L + band && d.count > 0) { d.count = 0; d.resetAtMs = b.closeTimeMs; d.quality = freshQuality(); }
    if (d.side === "BUYERS" && b.close < L - band && d.count > 0) { d.count = 0; d.resetAtMs = b.closeTimeMs; d.quality = freshQuality(); }
    z.defense[key] = d;
  }
  if (z.tests.length > config.zoneState.maxTestsPerZone) z.tests = z.tests.slice(-config.zoneState.maxTestsPerZone);
  z.tests.sort((a, b) => a.barCloseMs - b.barCloseMs || (a.tf < b.tf ? -1 : 1));
}

function pushStat(z, tf, b) {
  z.ranges[tf] = [...z.ranges[tf], b.high - b.low].slice(-60);
  if (Number.isFinite(b.volume)) z.volumes[tf] = [...z.volumes[tf], b.volume].slice(-60);
}

// One completed 5m bar: sweep EVIDENCE only (R2: no broken / retest / rejected-push state).
function edgeEvents(z, b) {
  const inside = (c) => c >= z.low && c <= z.high;
  if (!inside(b.close)) return;
  if (b.high > z.high) z.lastSweep = { direction: "UP", edge: z.high, atMs: b.closeTimeMs, extreme: b.high, defenders: "SELLERS" };
  if (b.low < z.low) z.lastSweep = { direction: "DOWN", edge: z.low, atMs: b.closeTimeMs, extreme: b.low, defenders: "BUYERS" };
}

// R2 10m midline bias + contested (setup timeframe), after the bar's tests are recorded.
function updateBias(z, b, config) {
  const c = config.zoneState, L = z.midline, band = c.midlineHoldBandPts;
  const d = z.defense[`${c.midlineBiasTimeframe}|MIDLINE`];
  let bias = z.bias;
  if (!bias && d && d.count >= c.midlineBiasMinTests) bias = { side: d.side, sinceMs: b.closeTimeMs, pendingFlipMs: null, flippedAtMs: null };
  if (bias) {
    if (d?.side === bias.side) bias.tests = Math.max(bias.tests ?? 0, d.count);
    const beyond = bias.side === "SELLERS" ? b.close > L + band : b.close < L - band;
    if (bias.pendingFlipMs !== null) {
      if (beyond) { // the next 10m bar holds beyond: the flip is confirmed, the bias ends
        z.lastBiasFlip = { from: bias.side, atMs: b.closeTimeMs };
        bias = null;
      } else bias.pendingFlipMs = null; // back on the defenders' side: the close beyond did not hold
    } else if (beyond) bias.pendingFlipMs = b.closeTimeMs;
  }
  z.bias = bias;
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
    // Sentinel #534 (5): the bias is recomputed from the rebuilt 10m tests, never carried over.
    z.bias = null; z.lastBiasFlip = null;
    z.reseeded10mAtMs = now;
  }
  for (const [tf, bars, cursorKey] of [["5m", bars5m, "cursor5m"], ["10m", bars10m, "cursor10m"]]) {
    const done = bars.filter((b) => b.closeTimeMs <= now && b.startMs >= sessionStartMs);
    let prev = null;
    for (const b of done) {
      if (z[cursorKey] === null || b.closeTimeMs > z[cursorKey]) {
        if (tf === "5m") edgeEvents(z, b);
        recordTests(z, tf, b, prev, config);
        if (tf === config.zoneState.midlineBiasTimeframe) updateBias(z, b, config);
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
    bias: z.bias ? { ...z.bias } : null,
    lastBiasFlip: z.lastBiasFlip ? { ...z.lastBiasFlip } : null,
    lastSweep: z.lastSweep ? { ...z.lastSweep } : null,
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
