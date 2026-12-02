// Engine 3 v7 test fixtures. SYNTHETIC ONLY: made-up bars whose SHAPES are
// reconstructed from sanitized owner descriptions (PATTERN_LIBRARY Case 001,
// ENGINE3.md §2, B2 fixtures). No Replay snapshot, no licensed market bars.
import { buildEngine3V7 } from "../logic/engine3/v7/runEngine3V7.js";

export const M = 60000;
export const az = (day, hhmm) => Date.parse(`${day}T${hhmm}:00-07:00`);

// ---- 1m bars from closes (B2 style) ----
export function series(t0, startPrice, steps, w = 0.25) {
  const out = [];
  let prev = startPrice;
  steps.forEach((s, i) => {
    const st = typeof s === "number" ? { c: s } : s;
    const o = st.o ?? prev, c = st.c, ww = st.w ?? w;
    const h = st.h ?? Math.max(o, c) + ww, l = st.l ?? Math.min(o, c) - ww;
    out.push({ time: (t0 + i * M) / 1000, open: o, high: Math.max(h, o, c), low: Math.min(l, o, c), close: c, volume: st.v ?? 100 });
    prev = c;
  });
  return out;
}
export const quiet = (p, n, amp = 0.75) => Array.from({ length: n }, (_, i) => p + (i % 2 ? amp : -amp));
export const ramp = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n);

// ---- 1m bars from 10m bar shapes ----
// spec: { o, h, l, c, m (close of the first 5m half), hiMin, loMin, v }
// Closes walk linearly o -> m over minutes 0-4 and m -> c over 5-9; the 10m high
// is printed only in minute hiMin and the low only in minute loMin.
export function from10m(t0, specs, w = 0.75) {
  const out = [];
  specs.forEach((sp, k) => {
    const m = sp.m ?? (sp.o + sp.c) / 2;
    let prev = sp.o;
    for (let i = 0; i < 10; i++) {
      const c = i < 5 ? sp.o + ((m - sp.o) * (i + 1)) / 5 : m + ((sp.c - m) * (i - 4)) / 5;
      const o = prev;
      const ww = sp.w ?? w;
      let h = Math.min(Math.max(o, c) + ww, sp.h), l = Math.max(Math.min(o, c) - ww, sp.l);
      if (i === (sp.hiMin ?? -1)) h = sp.h;
      if (i === (sp.loMin ?? -1)) l = sp.l;
      h = Math.max(h, o, c); l = Math.min(l, o, c);
      out.push({ time: (t0 + (k * 10 + i) * M) / 1000, open: o, high: h, low: l, close: Math.round(c * 100) / 100, volume: (sp.v ?? 1000) / 10 });
      prev = out.at(-1).close;
    }
  });
  return out;
}

export function to5m(b1) {
  const map = new Map();
  for (const b of b1) {
    const k = Math.floor(b.time / 300) * 300;
    const a = map.get(k);
    if (!a) map.set(k, { time: k, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, _l: b.time });
    else { a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low); a.volume += b.volume; if (b.time > a._l) { a.close = b.close; a._l = b.time; } }
  }
  return [...map.values()].map(({ _l, ...x }) => x);
}

export const candidate = (zone, over = {}) => ({
  candidateId: "C1", zoneId: "Z1", active: true, symbol: "ES", strategyId: "intraday_scalp@10m",
  entryZone: { zoneId: "Z1", ...zone }, ...over,
});
export const handoff = (over = {}) => ({ candidateId: "C1", zoneId: "Z1", authorizeEngine3Evaluation: true, candidateActive: true, ...over });
// Engine 26 location alarm V2 shape (#506 / PR #507), computed from the same rule.
export function alarmV2(zone, price, last10m, nearestBelow = null, nearestAbove = null) {
  const w = zone.high - zone.low, band = 0.15 * w;
  const rel = price > zone.high ? "ABOVE_ZONE" : price < zone.low ? "BELOW_ZONE" : "INSIDE";
  let alarm = rel === "INSIDE" ? "AT_ZONE" : (rel === "ABOVE_ZONE" && price <= zone.high + band) || (rel === "BELOW_ZONE" && price >= zone.low - band) ? "NEAR_ZONE" : null;
  if (!alarm && last10m) {
    if (last10m.high >= zone.low && last10m.low <= zone.high) alarm = "AT_ZONE";
    else if ((rel === "ABOVE_ZONE" && last10m.low <= zone.high + band) || (rel === "BELOW_ZONE" && last10m.high >= zone.low - band)) alarm = "NEAR_ZONE";
  }
  const atZone = alarm ? { zoneId: "Z1", low: zone.low, high: zone.high, midline: (zone.low + zone.high) / 2, relation: rel, alarm } : null;
  return { version: "engine26.locationAlarm.v2", state: alarm ?? "NONE", atZone, nearestBelow, nearestAbove };
}

// Evaluate every `step` minutes at hh:mm:`secs` (bar k forming, earlier bars completed).
// window = N: feed only what production feeds (the last N 1m and N 5m bars that
// started before now, as fetchEngine3DiagnosticBarStack does with limit 120).
export function walk({ b1, t0, from, to, zone, cand = null, ho = handoff(), state = null, extra = null, config, step = 1, b5 = null, secs = 30, v2 = null, window = null }) {
  const bars5all = b5 ?? to5m(b1);
  const outs = [];
  for (let k = from; k <= to; k += step) {
    const now = t0 + k * M + secs * 1000;
    const b1w = window ? b1.filter((b) => b.time * 1000 < now).slice(-(window + 1)) : b1;
    const bars5 = window ? bars5all.filter((b) => b.time * 1000 < now).slice(-(window + 1)) : bars5all;
    let c = cand ?? candidate(zone);
    if (v2) {
      const done10 = to10mDone(bars5, now);
      const price = b1.find((b) => b.time * 1000 <= now && now < b.time * 1000 + M)?.close ?? null;
      c = { ...c, locationAlarm: alarmV2(zone, price, done10.at(-1) ?? null, v2.nearestBelow ?? null, v2.nearestAbove ?? null) };
    }
    const args = { engine26LocationCandidate: c, engine26ReactionHandoff: ho, bars1m: b1w, bars5m: bars5, evaluationTimeMs: now, priorState: state,
      ...(typeof extra === "function" ? extra(k, now) : extra || {}) };
    if (config) args.config = config;
    const r = buildEngine3V7(args);
    state = r.nextState ?? state;
    outs.push({ k, now, hhmm: new Date(now - 7 * 3600000).toISOString().slice(11, 16), ...r.output });
  }
  return { outs, state };
}
function to10mDone(b5, now) {
  const map = new Map();
  for (const b of b5) {
    const s = b.time * 1000;
    if (s + 5 * M > now) continue;
    const k = Math.floor(s / (10 * M)) * 10 * M;
    const a = map.get(k) ?? { n: 0, high: -Infinity, low: Infinity };
    a.n += 1; a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low);
    map.set(k, a);
  }
  return [...map.entries()].filter(([, a]) => a.n === 2).sort((x, y) => x[0] - y[0]).map(([, a]) => a);
}
export const at = (outs, hhmm) => outs.find((o) => o.hhmm === hhmm);
export const brief = (o) => `${o.hhmm} ${o.location?.price} ${o.direction} ${o.grade} ok=${o.entryOk} p=${o.path}/${o.subtype ?? "-"} h=${o.heldCycles} w=${o.watch?.state}/${o.watch?.strength ?? ""} | ${o.reason}`;

// Mirror bars (and zone) around the midline: LONG <-> SHORT.
export function mirrorBars(b1, mid) {
  return b1.map((b) => ({ ...b, open: 2 * mid - b.open, high: 2 * mid - b.low, low: 2 * mid - b.high, close: 2 * mid - b.close }));
}

// ===================== Case 001: Dec 2, NEG 7,420.25-7,445.25 =====================
// Sanitized prices from PATTERN_LIBRARY Case 001 (owner read, rounded). Bars are
// labelled by their OPEN time (AZ). Wicks are placed so each 10m midline test
// happens in one 5m half (the other half stays under the midline).
export const DEC2 = { low: 7420.25, high: 7445.25, midline: 7432.75 };
export const DEC2_NEXT_BELOW = { zoneId: "Z0", low: 7325.25, high: 7378.5 };
export function case001({ wick = 0.75, wick0640 = 0.25 } = {}) {
  const t0 = az("2026-12-02", "03:00");
  const specs = [];
  for (let i = 0; i < 6; i++) specs.push({ o: 7398, h: 7399.25, l: 7396.75, c: 7398, m: 7398.5 }); // 03:00-03:50 quiet near the wave A area
  // 04:00-05:50 wave B: slow stair-step (each 10m: up half, then a small red pause)
  let p = 7398;
  for (let i = 0; i < 12; i++) { const c = p + 1.25; specs.push({ o: p, h: p + 2, l: p - 0.5, c, m: p + 1.75 }); p = c; } // ends 7413
  specs.push({ o: 7413, h: 7418.75, l: 7412.5, c: 7417.5, m: 7415.5 });         // 06:00 enters the band (7,416.5)
  specs.push({ o: 7417.5, h: 7424, l: 7417, c: 7422.5, m: 7423.25 });         // 06:10 inside
  specs.push({ o: 7422.5, h: 7429, l: 7422, c: 7428, m: 7428.5 });            // 06:20
  specs.push({ o: 7428, h: 7438, l: 7427, c: 7432.75, m: 7430.5, hiMin: 7 }); // 06:30 B high 7,438 (green); closes exactly AT the midline (real bar)
  specs.push({ o: 7432.75, h: 7436, l: 7427.5, c: 7429, m: 7430.5, hiMin: 6, loMin: 9, w: wick0640 }); // 06:40 red, opens at the midline, wick 7,436
  specs.push({ o: 7429, h: 7434, l: 7428.5, c: 7431.75, m: 7430, hiMin: 8 }); // 06:50 green, wick 7,434
  specs.push({ o: 7431.75, h: 7434.5, l: 7423.5, c: 7424, m: 7430, hiMin: 2, loMin: 9 }); // 07:00 Short 1 entry bar (red)
  specs.push({ o: 7424, h: 7425, l: 7415.5, c: 7416, m: 7419.5, v: 1500 });  // 07:10 flush, breaks the bottom edge
  specs.push({ o: 7416, h: 7416.25, l: 7404.5, c: 7405, m: 7410, v: 1800 }); // 07:20
  specs.push({ o: 7405, h: 7406, l: 7395, c: 7396.5, m: 7399, v: 3000 });     // 07:30 heaviest volume, low ~7,395
  specs.push({ o: 7396.5, h: 7430, l: 7396, c: 7428.5, m: 7414, hiMin: 9 });  // 07:40 one large green bar back to the SELL 7,428
  specs.push({ o: 7428.5, h: 7438, l: 7423, c: 7424.5, m: 7433.5, hiMin: 2, loMin: 8 }); // 07:50 wick 7,438 at 07:52, body closes under the midline
  specs.push({ o: 7424.5, h: 7430, l: 7419.5, c: 7420, m: 7426, hiMin: 3 }); // 08:00 Short 2 entry bar
  specs.push({ o: 7420, h: 7427, l: 7407.5, c: 7408, m: 7417, hiMin: 1 });   // 08:10
  specs.push({ o: 7408, h: 7409, l: 7396, c: 7398, m: 7402 });                // 08:20
  specs.push({ o: 7398, h: 7400.5, l: 7396.5, c: 7399, m: 7398 });            // 08:30
  return { t0, b1: from10m(t0, specs, wick) };
}
// ASSUMED Engine 22 feed: PATTERN_LIBRARY Case 001 says whether Engine 22 was live
// calling wave B ending by the 07:00 entry is UNKNOWN until the data check (it may
// have been calling W3 extending). This feed assumes the B high (06:30 bar) was
// known once that bar completed at 06:40. See case001Engine22NoBHigh for the other case.
export function case001Engine22(now) {
  const bKnownAt = az("2026-12-02", "06:40");
  return now >= bKnownAt
    ? { asOfMs: now, phase: "CORRECTION", wave: "C", waveDirection: "DOWN", expectedNextDirection: "DOWN", waveEnd: { price: 7438, wave: "B", atMs: bKnownAt } }
    : { asOfMs: now, phase: "CORRECTION", wave: "B", waveDirection: "UP", expectedNextDirection: null, waveEnd: null };
}
// Variant: Engine 22 never knew the B high live (still wave B rallying, no wave end).
export const case001Engine22NoBHigh = (now) => ({ asOfMs: now, phase: "CORRECTION", wave: "B", waveDirection: "UP", expectedNextDirection: null, waveEnd: null });

// ===================== other spec §7 rows (shapes from ENGINE3.md §2 / B2) =====================
// ---- Nov 30: zone 7295.75-7334.50 (owner table, ENGINE3.md §2) ----
export const NOV30 = { low: 7295.75, high: 7334.5, midline: 7315.125 };
export function nov30() {
  const t0 = az("2026-11-30", "02:30");
  const s = [];
  s.push(...quiet(7346, 30));                         // 02:30-02:59 above
  s.push(...ramp(7345, 7323, 12).map((c) => ({ c, w: 1 }))); // 03:00-03:11 into the zone
  s.push(...quiet(7322.5, 6, 0.5));                   // 03:12-03:17
  s.push({ c: 7320, l: 7318.5 }, { c: 7319.5 });      // 03:18-19
  s.push({ o: 7319.5, c: 7323.5 }, 7326, 7328, 7330, 7332, 7333.5); // 03:20-25
  s.push(...quiet(7332.5, 8, 0.75));                  // 03:26-03:33
  s.push(...ramp(7334, 7352, 26));                    // 03:34-03:59 leaves above to 7352
  s.push(...quiet(7351, 30));                         // 04:00-04:29 (04:00 = 17.5 pts above the zone)
  s.push(...ramp(7350, 7343, 26).map((c) => ({ c, w: 1 }))); // 04:30-04:55
  s.push(7342, 7340, 7337, 7334, 7331.5);             // 04:56-05:00 touch the top, fast drop
  s.push(7332.5);                                     // 05:01 (live called SHORT here)
  s.push(7329, 7326.5, 7324, 7322.5, 7321, 7320.5);   // 05:02-05:07
  s.push({ c: 7320.5, l: 7319.75 });                  // 05:08 pullback low ~4.6 above the midline
  s.push({ o: 7320.5, c: 7323.5 }, 7325.5, 7327, 7328, 7329, 7329.5, 7330, 7330.5, 7331, 7331, 7331.5, 7331, 7331.5, 7332); // 05:09-05:22
  s.push(...ramp(7333, 7342, 6));                     // 05:23-05:28 leaves above
  s.push(...quiet(7345, 100));                        // 05:29-07:08
  s.push({ c: 7341, w: 1 }, { c: 7340, w: 1 }, { c: 7339, w: 1.25 }, { c: 7337.5, w: 1 }, { c: 7336, w: 1.25 }); // 07:09-07:13
  const chop = [7333, 7334.75, 7332, 7334, 7332.5, 7334.5, 7333, 7334.25, 7332, 7334.75, 7333, 7334, 7332.5, 7334.5, 7333]; // 07:14-07:28 flip-flops at the top
  s.push(...chop.map((c) => ({ c, w: 0.75 })));
  s.push(...ramp(7336, 7344, 6));                     // 07:29-07:34 leaves
  return { t0, b1: series(t0, 7346, s) };
}

// ---- Dec 1: zone 7325.25-7378.50 ----
export const DEC1 = { low: 7325.25, high: 7378.5, midline: 7351.875 };
// 07:05-07:20 push above the zone, sweep of 7,400, back inside by 07:34 (live: LONG STRONG at 07:33).
export function dec1Rejection() {
  const t0 = az("2026-12-01", "05:00");
  const s = [];
  s.push(...quiet(7368, 120));                       // 05:00-06:59 inside, top half
  s.push(...ramp(7369, 7376, 5));                    // 07:00-07:04
  s.push(7379, 7383, 7387, 7390, 7392, 7393, 7395, 7396, 7397, 7398, 7398.5, 7399, 7399, 7399.5, 7399); // 07:05-07:19 push
  s.push({ c: 7397, h: 7401 });                      // 07:20 sweep 7,400
  s.push(7396, 7394, 7392, 7390, 7389, 7388, 7387, 7386, 7385, 7384, 7383, 7382); // 07:21-07:32
  s.push(7381);                                      // 07:33 (2.5 above the zone)
  s.push(7379, 7377, 7375, 7374, 7373, 7373);        // 07:34-07:39 back inside
  s.push(...ramp(7372.5, 7360, 51).map((c) => ({ c, w: 0.75 }))); // 07:40-08:30 drifts lower
  return { t0, b1: series(t0, 7368, s) };
}
// 08:16: price above the zone pulls back into the zone top and holds (live: SHORT).
// ASSUMED SHAPE: the approach from above (7,398 at 06:30-07:29) is not documented in
// the repo; it is what makes the LONG legal under §2C.
export function dec1TopHold() {
  const t0 = az("2026-12-01", "06:30");
  const s = [...quiet(7398, 60)];                    // 06:30-07:29 well above
  s.push(...ramp(7397, 7386, 30));                   // 07:30-07:59 slow drift down toward the band
  s.push(7385.5, 7385, 7384.5, 7384, 7383.5);        // 08:00-08:04 inside the band, above the top
  s.push(7383, 7382, 7381, 7380.5, 7380);            // 08:05-08:09
  s.push({ c: 7377.5, l: 7375 }, { c: 7379.5 }, 7381.5, 7382.5, 7383.5); // 08:10-08:14 dips into the top, back above
  s.push(7384, 7384.5, 7385, 7385.25, 7385.5);       // 08:15-08:19 holds above the top
  s.push(...quiet(7385.5, 15, 0.5));                 // 08:20-08:34
  return { t0, b1: series(t0, 7398, s) };
}
// Dec 1-2 overnight: slow drift down into the 15% band above the zone (~7,382, low 7,380.50 at 00:10), then +32.
// ASSUMED SHAPE: the bounce is a ramp 00:40-01:39 here; the library describes a
// stair-step rally from ~02:00. Only the band touch and the low are sourced.
export function overnightBand() {
  const t0 = az("2026-12-01", "22:00");
  const s = [...quiet(7402, 60)];                    // 22:00-22:59
  s.push(...ramp(7401, 7387, 36));                   // 23:00-23:35 slow drift
  s.push(...quiet(7385, 30, 0.75));                  // 23:36-00:05 hovers in the band
  s.push(7384, 7383, 7382, 7381.5);                  // 00:06-00:09
  s.push({ c: 7382, l: 7380.5 }, 7383.5, 7384.5, 7385); // 00:10 low 7,380.50, closes back up
  s.push(7385.5, 7385.25, 7385.75, 7386, 7385.75, 7386.25); // 00:14-00:19 holds
  s.push(...quiet(7385.5, 20, 0.5));                 // 00:20-00:39
  s.push(...ramp(7386.5, 7412, 60));                 // 00:40-01:39 +32 from the low
  return { t0, b1: series(t0, 7402, s) };
}

// ---- Nov 24 07:52 chase (zone 7138-7210.75) ----
export const NOV24 = { low: 7138, high: 7210.75, midline: 7174.375 };
export function nov24() {
  const t0 = az("2026-11-24", "06:30");
  const s = [];
  s.push(...quiet(7228, 40));                                  // 06:30-07:09 above
  s.push(...ramp(7226, 7200, 13).map((c) => ({ c, w: 1 })));   // 07:10-07:22 into the zone
  s.push(...ramp(7196, 7154, 7));                              // 07:23-07:29 flush
  s.push({ c: 7154, l: 7152 });                                // 07:30 low
  s.push(...ramp(7162, 7223, 9));                              // 07:31-07:39 runs up through the top
  s.push(...ramp(7223, 7228, 10).map((c) => ({ c, w: 0.25 }))); // 07:40-07:49 above the band (lows > 7,222)
  s.push(7229, 7230, 7231, 7230.5, 7232, 7233);                // 07:50-07:55 (07:52 = chase, out of the band)
  return { t0, b1: series(t0, 7228, s) };
}
// ---- Nov 25 08:01 chase: price 23.5 pts above the zone ----
export function nov25Chase() {
  const t0 = az("2026-11-25", "06:00");
  const s = [...quiet(7005, 60), ...ramp(7006, 7063.5, 61), ...quiet(7063.5, 30, 0.5)]; // zone 7002.75-7040 left behind; 08:01 = 23.5 above
  return { t0, b1: series(t0, 7005, s) };
}
export const NOV25Z = { low: 7002.75, high: 7040, midline: 7021.375 };
// ---- Nov 25 11:31 +401 winner (zone 7159.25-7205.75). SHAPE ASSUMED: the repo has no
// sanitized bar description of this trade; this is a with-trend midline pullback LONG.
export const NOV25W = { low: 7159.25, high: 7205.75, midline: 7182.5 };
export function nov25Winner() {
  const t0 = az("2026-11-25", "09:00");
  const specs = [];
  for (let i = 0; i < 6; i++) specs.push({ o: 7222 + (i % 2), h: 7224.5, l: 7220.5, c: 7222 + ((i + 1) % 2), m: 7222.5 }); // 09:00-09:50 above
  // 10:00-10:50 slow two-way drift down (no clean seller structure)
  const steps = [[7222, 7219], [7219, 7220.5], [7220.5, 7216], [7216, 7217.5], [7217.5, 7213], [7213, 7214]];
  for (const [o, c] of steps) specs.push({ o, h: Math.max(o, c) + 1.5, l: Math.min(o, c) - 1.5, c, m: (o + c) / 2 + 1 });
  specs[specs.length - 1] = { o: 7213, h: 7215.5, l: 7202.5, c: 7203.5, m: 7209 };  // 10:50 into the zone top half
  specs.push({ o: 7203.5, h: 7204.5, l: 7185, c: 7191, m: 7188, loMin: 5 });      // 11:00 pullback into the midline band, closes back up
  specs.push({ o: 7191, h: 7199.5, l: 7190.5, c: 7199, m: 7195 });               // 11:10 response bar
  specs.push({ o: 7199, h: 7201.5, l: 7198, c: 7201, m: 7200 });                 // 11:20
  specs.push({ o: 7201, h: 7203.5, l: 7200, c: 7203, m: 7202 });                 // 11:30 (the +401 trade at 11:31)
  specs.push({ o: 7203, h: 7213, l: 7202.5, c: 7212, m: 7207 });                 // 11:40 leaves upward
  return { t0, b1: from10m(t0, specs) };
}
// ---- one-bar spike (rule 9: never one 1m bar) ----
export const ZM = { low: 7000, high: 7040, midline: 7020 };
export function oneBarSpike() {
  const t0 = az("2026-11-03", "06:00");
  const s = [...quiet(7024, 40), 7022, 7020.5, { o: 7020.5, c: 7036 }, 7036.25, 7036, 7036.25, 7036, 7036.25, 7036];
  return { t0, b1: series(t0, 7024, s) };
}

// ---- Sentinel #513 probes (findings 1 and 2) ----
// A visit opened by a fast run down at 05:40, then slow trade inside for 3+ hours
// (longer than the 120-bar 1m window), drifting under the midline; at 07:05 a
// NORMAL retest from below: 5m high = midline, close 3.5 under it.
export function longVisitProbe() {
  const t0 = az("2026-11-03", "03:00");
  const s = [...quiet(7062, 160, 0.75)];                        // 03:00-05:39 above the zone (7000-7040)
  s.push(7057, 7052, 7047, 7042, 7037, 7033);                   // 05:40-05:45 fast run in (~29 pts in 6 min)
  s.push(...quiet(7031, 40, 0.5));                              // 05:46-06:25 top half
  s.push(...ramp(7030.5, 7016, 40).map((c) => ({ c, w: 0.4 }))); // 06:26-07:05 slow drift under the midline (7,020)
  // 07:05-07:09: the retest bar (5m: o 7016, h 7020, l 7015.5, c 7016.5)
  s.push({ o: 7016, c: 7017, h: 7017.25, l: 7015.5 }, { c: 7018.5, h: 7020, l: 7016.75 }, { c: 7018, h: 7018.75, l: 7017.5 }, 7017.25, 7016.5);
  s.push(...quiet(7016.5, 110, 0.4));                           // 07:10-08:59 slow
  return { t0, b1: series(t0, 7062, s) };
}
export const ZPROBE = { low: 7000, high: 7040, midline: 7020 };
