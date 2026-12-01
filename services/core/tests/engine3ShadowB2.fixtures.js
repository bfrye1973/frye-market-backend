// Engine 3 SHADOW (Builder B2) test fixtures. SYNTHETIC ONLY: made-up 1m bars
// whose SHAPES are reconstructed from the owner's described cases (#446). No
// Replay snapshot, no licensed market bars. Prices/times are illustrative.
import { buildEngine3Shadow } from "../logic/engine3/v6/buildEngine3Shadow.js";

export const M = 60000;
// Arizona time (UTC-7, no DST) -> epoch ms.
export const az = (day, hhmm) => Date.parse(`${day}T${hhmm}:00-07:00`);

// Build completed 1m bars from steps. Each step is a close (open = previous
// close, wick w each side) or {o,h,l,c} / {c, w, lo, hi} overrides.
export function series(t0, startPrice, steps, w = 0.25) {
  const out = [];
  let prev = startPrice;
  steps.forEach((s, i) => {
    const st = typeof s === "number" ? { c: s } : s;
    const o = st.o ?? prev, c = st.c;
    const ww = st.w ?? w;
    const h = st.h ?? Math.max(o, c) + ww, l = st.l ?? Math.min(o, c) - ww;
    out.push({ time: (t0 + i * M) / 1000, open: o, high: Math.max(h, o, c), low: Math.min(l, o, c), close: c });
    prev = c;
  });
  return out;
}
// Quiet history: alternating small bars around a price (gives a ~1.5 pt ATR).
export const quiet = (p, n, amp = 0.75) => Array.from({ length: n }, (_, i) => p + (i % 2 ? amp : -amp));
// Linear move from a to b in n bars (closes only).
export const ramp = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n);

export function to5m(b1) {
  const map = new Map();
  for (const b of b1) {
    const k = Math.floor(b.time / 300) * 300;
    const a = map.get(k);
    if (!a) map.set(k, { time: k, open: b.open, high: b.high, low: b.low, close: b.close, _last: b.time });
    else { a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low); if (b.time > a._last) { a.close = b.close; a._last = b.time; } }
  }
  return [...map.values()].map(({ _last, ...x }) => x);
}

export const candidate = (zone, over = {}) => ({
  candidateId: "C1", zoneId: "Z1", active: true, symbol: "ES", strategyId: "intraday_scalp@10m",
  entryZone: { zoneId: "Z1", ...zone }, ...over,
});
export const handoff = (over = {}) => ({ candidateId: "C1", zoneId: "Z1", authorizeEngine3Evaluation: true, candidateActive: true, ...over });

// Evaluate once per minute, mid-minute (bar k forming, bars < k completed).
// As-of price = forming bar close unless price(k) returns a number.
export function walk({ b1, t0, from, to, zone, cand = candidate(zone), ho = handoff(), price = null, state = null, extra = null, config, step = 1, b5 = to5m(b1) }) {
  const outs = [];
  for (let k = from; k <= to; k += step) {
    const now = t0 + k * M + 30000;
    const args = {
      engine26LocationCandidate: cand, engine26ReactionHandoff: ho, bars1m: b1, bars5m: b5,
      evaluationTimeMs: now, priorState: state, currentPrice: typeof price === "function" ? price(k) : null,
      ...(typeof extra === "function" ? extra(k, now) : extra || {}),
    };
    if (config) args.config = config;
    const r = buildEngine3Shadow(args);
    state = r.nextState ?? state;
    outs.push({ k, now, asOf: r.output.position?.asOfPrice ?? null, ...r.output });
  }
  return { outs, state };
}

export const brief = (o) => `${o.k} ${o.asOf} ${o.shadowState} ${o.directionView.direction}/${o.pathTag ?? "-"}:${o.pathSubtype ?? "-"} g=${o.grade} elig=${o.entryEligible} [${(o.entryEligibleReasons || []).join(",")}] {${(o.directionView.reducerReasonCodes || []).join(",")}}`;

// ===================== case builders (synthetic) =====================
export const Z = { low: 7000, high: 7040, midline: 7020 };
// ---- nov30 ----
export const NOV30 = { low: 7295.75, high: 7334.5, midline: 7315.125 };
export function nov30() {
  const t0 = az("2026-11-30", "02:30");
  const s = [];
  s.push(...quiet(7346, 30));                         // 02:30-02:59 above
  s.push(...ramp(7345, 7323, 12).map((c) => ({ c, w: 1 }))); // 03:00-03:11 into zone (wicky)
  s.push(...quiet(7322.5, 6, 0.5));                   // 03:12-03:17
  s.push({ c: 7320, l: 7318.5 }, { c: 7319.5 });      // 03:18-19 pullback near midline band
  s.push({ o: 7319.5, c: 7323.5 }, 7326, 7328, 7330, 7332, 7333.5); // 03:20-25 reaction + rally
  s.push(...quiet(7332.5, 8, 0.75));                  // 03:26-03:33
  s.push(...ramp(7334, 7352, 26));                    // 03:34-03:59 leave above to 7352
  s.push(...quiet(7351, 30));                         // 04:00-04:29 (04:00 = 7352 area)
  s.push(...ramp(7350, 7343, 26).map((c) => ({ c, w: 1 }))); // 04:30-04:55 drift down
  s.push(7342, 7340, 7337, 7334, 7331.5);             // 04:56-05:00 touch top 04:59, fast drop
  s.push(7332.5);                                     // 05:01 (owner: SHORT called here)
  s.push(7329, 7326.5, 7324, 7322.5, 7321, 7320.5);   // 05:02-05:07
  s.push({ c: 7320.5, l: 7319.75 });                  // 05:08 pullback low ~4.6 above midline
  s.push({ o: 7320.5, c: 7323.5 }, 7325.5, 7327, 7328, 7329, 7329.5, 7330, 7330.5, 7331, 7331, 7331.5, 7331, 7331.5, 7332); // 05:09-05:22
  s.push(...ramp(7333, 7342, 6));                     // 05:23-05:28 leaves above
  s.push(...quiet(7345, 100));                        // 05:29-07:08
  s.push({ c: 7341, w: 1 }, { c: 7340, w: 1 }, { c: 7339, w: 1.25 }, { c: 7337.5, w: 1 }, { c: 7336, w: 1.25 }); // 07:09-07:13 wicky approach
  const chop = [7333, 7334.75, 7332, 7334, 7332.5, 7334.5, 7333, 7334.25, 7332, 7334.75, 7333, 7334, 7332.5, 7334.5, 7333]; // 07:14-07:28
  s.push(...chop.map((c) => ({ c, w: 0.75 })));
  s.push(...ramp(7336, 7344, 6));                     // 07:29-07:34 leaves
  return { t0, b1: series(t0, 7346, s) };
}

// ---- dec1 ----
export const DEC1 = { low: 7325.25, high: 7378.5, midline: 7352 };
export function dec1Rejection() {
  const t0 = az("2026-12-01", "05:00");
  const s = [];
  s.push(...quiet(7368, 120));                       // 05:00-06:59 inside, top half
  s.push(...ramp(7369, 7376, 5));                    // 07:00-07:04
  s.push(7379, 7383, 7387, 7390, 7392, 7393, 7395, 7396, 7397, 7398, 7398.5, 7399, 7399, 7399.5, 7399); // 07:05-07:19 push
  s.push({ c: 7397, h: 7401 });                      // 07:20 sweep 7,400
  s.push(7396, 7394, 7392, 7390, 7389, 7388, 7387, 7386, 7385, 7384, 7383, 7382); // 07:21-07:32
  s.push(7381);                                      // 07:33 (v5 said LONG STRONG here, 2.5 above the zone)
  s.push(7379, 7377, 7375, 7374, 7373, 7373);        // 07:34-07:39 back inside ~7,373
  s.push(...ramp(7372.5, 7360, 51).map((c) => ({ c, w: 0.75 }))); // 07:40-08:30 drifts lower, no hold
  return { t0, b1: series(t0, 7368, s) };
}
export const idx = (t0, day, hhmm) => Math.round((az(day, hhmm) - t0) / M);
export function dec1Defense({ fromInside = false } = {}) {
  const t0 = az("2026-11-30", "12:00");
  const s = [];
  // 12:00-12:29: comes down from above into the top (or, fromInside: rallies up
  // from inside the zone through the level = Sentinel #3b / #4 probe).
  s.push(...(fromInside ? ramp(7360, 7377, 30) : ramp(7396, 7378, 30)));
  const base = (n) => quiet(7377, n, 1.0);           // inside, top half, lows above the level
  const dip = (low) => [{ c: 7376, l: low }, 7377.5, 7378];
  s.push(...base(30), ...dip(7372));                 // 13:00 test 1
  s.push(...base(147), ...dip(7372));                // 15:30 test 2
  s.push(...base(687), ...dip(7372));                // 03:00 Dec 1 test 3
  while (s.length < 1180) s.push(...base(1));        // up to 07:39
  s.length = 1180;
  s.push({ c: 7376, l: 7370.75 });                   // 07:40 wick to ~7,370 (spike)
  s.push(7378, 7381, 7383, 7384);                    // 07:41-07:44 back above the top
  s.push(...quiet(7383.75, 46, 0.25));              // 07:45-08:30 holds within the tolerance
  return { t0, b1: series(t0, fromInside ? 7360 : 7396, s) };
}

// ---- Sentinel #2 probe: the arrival 5m bar opened before the visit ----
// Visit starts 07:22; the 07:20-07:25 bar opened at 7,392 (pre-visit) and
// looks like a held retest. A later in-visit bar (07:30-07:35) is a real one.
export function edgeHoldArrival() {
  const t0 = az("2026-12-01", "06:00");
  const s = [...quiet(7388, 80, 0.25)];             // 06:00-07:19 just above the 15% band
  s.push(7388, 7387.75);                             // 07:20-07:21
  s.push({ c: 7383, l: 7380 });                      // 07:22 arrival, enters the band (visit starts)
  s.push(7384.5, 7385.5);                            // 07:23-07:24: 5m 07:20-07:25 LOOKS like a held retest
  s.push(7385, 7384.5, 7385, 7384.5, 7385);          // 07:25-07:29 holds above the top, inside the band
  s.push({ c: 7384, l: 7379.5 }, 7384.5, 7385, 7385.25, 7385.5); // 07:30-07:34 real in-visit retest
  s.push(...quiet(7385, 10, 0.25));                  // 07:35-07:44
  return { t0, b1: series(t0, 7388, s) };
}

// Mirror bars (and the zone) around the zone midline: LONG <-> SHORT.
export function mirrorCase(b1, zone) {
  const m = zone.midline;
  return {
    b1: b1.map((b) => ({ time: b.time, open: 2 * m - b.open, high: 2 * m - b.low, low: 2 * m - b.high, close: 2 * m - b.close })),
    zone: { low: 2 * m - zone.high, high: 2 * m - zone.low, midline: m },
  };
}

// ---- nov24 ----
export const NOV24 = { low: 7138, high: 7210.75, midline: 7174.375 };
export function nov24() {
  const t0 = az("2026-11-24", "06:30");
  const s = [];
  s.push(...quiet(7228, 40));                        // 06:30-07:09 above
  s.push(...ramp(7226, 7200, 13).map((c) => ({ c, w: 1 }))); // 07:10-07:22 into the zone
  s.push(...ramp(7196, 7154, 7));                    // 07:23-07:29 sellers flush
  s.push({ c: 7154, l: 7152 });                      // 07:30 low 7,152
  s.push({ o: 7154, c: 7162 }, 7168, 7172, 7173);    // 07:31-07:34 close back near midline
  s.push(...ramp(7176, 7205, 10));                   // 07:35-07:44 rally
  s.push(7208, 7212, 7215, 7217, 7219);              // 07:45-07:49 through the top (5m full body above 07:50-07:55)
  s.push(7220, 7221, 7221.5, 7221, 7221.5);          // 07:50-07:54 holds above (inside the 10.9 tolerance)
  s.push(7223, 7225, 7224);                          // 07:55-07:57
  s.push({ c: 7222.75, w: 0.5 });                    // (12 pts above the top: no chase)
  s.push(7219, 7216, 7213.5, { c: 7213, l: 7211.5 }); // 07:59-08:02 retest of the broken top
  s.push({ o: 7213, c: 7216.5 }, 7218.5, 7219, 7219.5, 7220, 7220.5); // 08:03-08:08 response
  return { t0, b1: series(t0, 7228, s) };
}

// ---- sweep ----

export function sweepRearm() {
  const t0 = az("2026-11-02", "06:00");
  const s = [];
  s.push(...quiet(7052, 40));                         // above
  s.push(...ramp(7049, 7032, 10).map((c) => ({ c, w: 1 }))); // into the zone (wicky)
  s.push(...ramp(7031, 7006, 16).map((c) => ({ c, w: 0.75 }))); // grinds down through the midline
  s.push(7005, 7004);
  s.push({ c: 7002, l: 6996 });                       // far-edge sweep, closes back inside
  s.push({ o: 7002, c: 7006 }, 7009, 7012, 7015, 7018, 7021, 7023, 7024, 7024.5, 7025); // fresh buyer control
  return { t0, b1: series(t0, 7052, s) };
}

// ---- mom ----

export function momentum(single = false) {
  const t0 = az("2026-11-03", "06:00");
  const s = [...quiet(6984, 40)];
  if (!single) s.push(6987, 6991, 6995, 7000, 7005, 7010, 7015, 7020, 7024, 7028, 7031, 7034, 7037, 7039);
  else s.push(6987, 6991, 6995, { o: 6995, c: 7018 }, 7018.5, 7018, 7018.5, 7018, 7018.5, 7018, 7018.5, 7018, 7018.5, 7018);
  return { t0, b1: series(t0, 6984, s) };
}

// ---- Dec 1 ~07:20: came down from above into the zone top, buyers in control
export function dec1Top() {
  const t0 = az("2026-12-01", "06:00");
  const s = [...quiet(7396, 60)];                    // 06:00-06:59 above
  s.push(...ramp(7394, 7377, 16).map((c) => ({ c, w: 1 }))); // 07:00-07:15 down into the top
  s.push({ c: 7375, l: 7373.5 }, 7375.5, 7376, 7376.5, 7377, 7377.25, 7377.5, 7377.75, 7378, 7378.25); // 07:16-07:25 buyers: higher lows/closes, below the top
  s.push(...quiet(7376.5, 15, 0.5));                // 07:26-07:40 top half
  return { t0, b1: series(t0, 7396, s) };
}
