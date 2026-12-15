// services/core/logic/engine25/volumeTurn/ownerSequence.js
// Owner's turn sequence (#814), LIVE port for the Volume Turn add-on (SHADOW).
//
// ONE SOURCE OF TRUTH: scripts/score_engine25_10m_turns.py
//   find_flips, metric_ok, _es_new_extreme, find_weakens, find_bursts, SEQ_DEFAULTS,
//   firing rule of score_sequence. This file is a line-by-line port of those functions
//   (same constants, same order of checks). Any rule change goes into the Python file
//   first, then here; tests/engine25VolumeTurn.test.js carries a parity fixture.
//   JS additions are extra fields only (candle ids for chart markers), never logic.
//
// Live use: evaluateOwnerSequence() is called with rows already filtered to what was
// AVAILABLE at the evaluation time (no lookahead). Evidence only: no vote, no trade words.

export const BAR_MS = 600_000;
export const HOUR_MS = 3_600_000;

// = SEQ_DEFAULTS in score_engine25_10m_turns.py (+ band/confirm = the scorer's CLI defaults).
export const SEQ_DEFAULTS = Object.freeze({
  weakenPts: 10.0,
  weakenHours: 2,
  extremeLookbackMin: 120,
  burstMult: 2.0,
  burstPrior: 6,
  burstFloor: 5.0,
  burstFlipCandles: 2,
  seqPreMin: 240,
  burstPostMin: 20,
  band: 5.0,
  confirm: 2,
});
export const WEAKEN_METRICS = Object.freeze(["stocksUpPct", "volumeBuyPct"]);
export const BURST_FLIP_METRICS = Object.freeze(["volumeBuyPct", "rvolDirectionalPct"]);
// Optional cfg keys (defaults = the stock-cards rules above, unchanged): weakenMetrics,
// burstFlipMetrics, unusualKey. Used only by the INDEX_FUTURES source (same rule shapes on
// futures metrics, docs/engines/VOLUME_TURN_ADDON.md "Overnight from index futures").

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  if (!n) return null;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/** = metric_ok: view status AND the metric's own status OK (missing status counts as OK). */
export function metricOk(totals, metric) {
  if (!totals || typeof totals !== "object" || Array.isArray(totals)) return false;
  if (!(totals.status === undefined || totals.status === null || totals.status === "OK")) return false;
  const ms = totals.metricStatus;
  if (ms && typeof ms === "object") {
    const st = ms[metric];
    if (!(st === undefined || st === null || st === "OK")) return false;
  }
  return true;
}

/** = find_flips. series rows: [availableAtMs, value, candleStartMs, eligible?]. */
export function findFlips(series, band, confirm, stepMs = BAR_MS) {
  const flips = [];
  let state = null;
  let runSide = null;
  let run = 0;
  let prevC = null;
  for (const row of series) {
    const t = row[0];
    const v = row[1];
    const c = row.length > 2 ? row[2] : t;
    if (prevC !== null) {
      const gap = c - prevC;
      if (gap > 6 * HOUR_MS) {
        state = null; runSide = null; run = 0;
      } else if (gap > stepMs) {
        runSide = null; run = 0;
      }
    }
    prevC = c;
    if (row.length > 3 && !row[3]) {
      runSide = null; run = 0;
      continue;
    }
    const side = v >= 50 + band ? "BUY" : v <= 50 - band ? "SELL" : null;
    if (side === null) {
      runSide = null; run = 0;
      continue;
    }
    run = side === runSide ? run + 1 : 1;
    runSide = side;
    if (run >= confirm && side !== state) {
      if (state !== null) flips.push({ t, to: side, value: v, c });
      state = side;
    }
  }
  return flips;
}

/** = _es_new_extreme. es rows: { t (candle start ms), h, l, c }. */
export function esNewExtreme(es, side, wStart, wEnd, lookbackMs) {
  const win = es.filter((b) => wStart < b.t + BAR_MS && b.t + BAR_MS <= wEnd);
  const prior = es.filter((b) => wStart - lookbackMs < b.t + BAR_MS && b.t + BAR_MS <= wStart);
  if (!win.length || !prior.length) return false;
  if (side === "TOP") return Math.max(...win.map((b) => b.h)) > Math.max(...prior.map((b) => b.h));
  return Math.min(...win.map((b) => b.l)) < Math.min(...prior.map((b) => b.l));
}

/** = find_weakens. hourly rows: { t, c, status, metricStatus, durationMinutes, partial, <metrics> }. */
export function findWeakens(hourly, es, cfg = SEQ_DEFAULTS) {
  const out = [];
  const n = Math.trunc(cfg.weakenHours);
  for (let i = n; i < hourly.length; i += 1) {
    const span = hourly.slice(i - n, i + 1);
    let contiguous = true;
    for (let k = 1; k < span.length; k += 1) if (span[k].c - span[k - 1].c > HOUR_MS) contiguous = false;
    if (!contiguous) continue;
    for (const m of cfg.weakenMetrics || WEAKEN_METRICS) {
      if (!span.every((r) => metricOk(r, m) && isNum(r[m]))) continue;
      const v0 = span[0][m];
      const v1 = span[span.length - 1][m];
      const side = v0 > 50 && v0 - v1 >= cfg.weakenPts ? "TOP" : v0 < 50 && v1 - v0 >= cfg.weakenPts ? "BOTTOM" : null;
      if (side && esNewExtreme(es, side, span[0].t, span[span.length - 1].t, cfg.extremeLookbackMin * 60_000)) {
        const last = span[span.length - 1];
        out.push({
          t: last.t, side, metric: m, from: v0, to: v1,
          spanMinutes: span.slice(1).reduce((a, x) => a + (x.durationMinutes || 60), 0),
          partialHourInSpan: span.slice(1).some((x) => Boolean(x.partial)),
          // JS extras (chart placement only):
          c: last.c, hourStartUtc: last.hourStartUtc ?? null, hourEndUtc: last.hourEndUtc ?? null,
        });
      }
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** = find_bursts. ten rows: { t, c, status, weightedStatus, metricStatus, unusualVolume, <metrics> }. */
export function findBursts(ten, band, confirm, cfg = SEQ_DEFAULTS) {
  let flips = [];
  for (const m of cfg.burstFlipMetrics || BURST_FLIP_METRICS) {
    const series = ten.filter((r) => r[m] !== null && r[m] !== undefined).map((r) => [r.t, r[m], r.c, metricOk(r, m)]);
    flips = flips.concat(findFlips(series, band, confirm).map((f) => ({ ...f, metric: m })));
  }
  const quals = [];
  let hist = [];
  let prevC = null;
  const win = cfg.burstFlipCandles * BAR_MS;
  for (const r of ten) {
    if (prevC !== null && r.c - prevC > 6 * HOUR_MS) hist = [];
    prevC = r.c;
    const u = r[cfg.unusualKey || "unusualVolume"];
    const ok = r.status === "OK" && (r.weightedStatus === undefined || r.weightedStatus === null || r.weightedStatus === "OK") && isNum(u);
    if (!ok) continue;
    const prior = hist.slice(-Math.trunc(cfg.burstPrior));
    hist.push(Number(u));
    const med = prior.length ? median(prior) : 0.0;
    if (u < cfg.burstMult * Math.max(med, cfg.burstFloor)) continue;
    for (const f of flips) {
      if (Math.abs(f.c - r.c) <= win) {
        quals.push({ t: Math.max(f.t, r.t), c: r.c, side: f.to === "BUY" ? "BOTTOM" : "TOP",
          burstT: r.t, u, med, flipT: f.t, metric: f.metric });
      }
    }
  }
  const out = [];
  for (const side of ["TOP", "BOTTOM"]) {
    let ev = null;
    const qs = quals.filter((q) => q.side === side).sort((a, b) => a.c - b.c || a.t - b.t);
    for (const q of qs) {
      if (ev !== null && q.c - ev._lastC <= win) {
        ev._lastC = Math.max(ev._lastC, q.c);
        ev.t = Math.min(ev.t, q.t);
        ev._q.push(q);
        continue;
      }
      ev = { side, t: q.t, _lastC: q.c, _q: [q] };
      out.push(ev);
    }
  }
  for (const ev of out) {
    const qs = ev._q;
    delete ev._q;
    delete ev._lastC;
    const first = qs.reduce((a, q) => (q.t < a.t ? q : a), qs[0]);
    Object.assign(ev, {
      burstUtc: iso(first.burstT),
      unusualVolume: Math.max(...qs.map((q) => q.u)),
      priorMedian: first.med,
      flipUtc: iso(first.flipT),
      flipMetric: first.metric,
      flipMetrics: [...new Set(qs.map((q) => q.metric))].sort(),
      qualifyingReadings: new Set(qs.map((q) => q.burstT)).size,
      // JS extras (chart placement / display only):
      c: first.c,
      unusualVolumeOfFirst: first.u,
    });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** = the firing rule in score_sequence: a burst with a same-side weaken in the prior seqPreMin. */
export function isFiring(burst, weakens, cfg = SEQ_DEFAULTS) {
  const pre = cfg.seqPreMin * 60_000;
  return weakens.some((w) => w.side === burst.side && burst.t - pre <= w.t && w.t < burst.t);
}

const WEAKEN_DIRECTION = { TOP: "BUYERS_FADING", BOTTOM: "SELLERS_FADING" };
const FLIP_DIRECTION = { TOP: "TO_SELLERS", BOTTOM: "TO_BUYERS" };
const RUN_GAP_MS = HOUR_MS + BAR_MS; // weakens one completed hour apart belong to one run

/** Weaken events grouped into runs (same side, consecutive completed hours). */
export function weakenRuns(weakens) {
  const byT = [];
  for (const w of weakens) {
    const last = byT[byT.length - 1];
    if (last && last.t === w.t && last.side === w.side) {
      last.events.push(w); // same hour, other metric
    } else {
      byT.push({ t: w.t, side: w.side, events: [w] });
    }
  }
  const runs = [];
  for (const h of byT) {
    const run = runs[runs.length - 1];
    if (run && run.side === h.side && h.t - run.hours[run.hours.length - 1].t <= RUN_GAP_MS) run.hours.push(h);
    else runs.push({ side: h.side, hours: [h] });
  }
  return runs;
}

function pointsTowards50(events) {
  return Math.max(...events.map((e) => Math.round(Math.abs(e.from - e.to) * 100) / 100));
}

function bestWeaken(events) {
  return events.reduce((a, e) => (Math.abs(e.from - e.to) > Math.abs(a.from - a.to) ? e : a), events[0]);
}

/**
 * Live evaluation at atMs. ten / hourly / es must already be limited to what was
 * available at atMs (the caller filters; this function filters again defensively).
 * Returns { oneHourWeakening, tenMinBurst, sequence, markers, counts }.
 */
export function evaluateOwnerSequence({ ten = [], hourly = [], es = [], atMs, cfg: cfgIn } = {}) {
  const cfg = { ...SEQ_DEFAULTS, ...(cfgIn || {}) };
  const tenK = ten.filter((r) => r.t <= atMs).sort((a, b) => a.c - b.c);
  const hourK = hourly.filter((r) => r.t <= atMs).sort((a, b) => a.c - b.c);
  const esK = es.filter((b) => b.t + BAR_MS <= atMs).sort((a, b) => a.t - b.t);
  const weakens = findWeakens(hourK, esK, cfg);
  const bursts = findBursts(tenK, cfg.band, cfg.confirm, cfg);
  const pre = cfg.seqPreMin * 60_000;
  const win = cfg.burstFlipCandles * BAR_MS;
  const runs = weakenRuns(weakens);
  const lastTenC = tenK.length ? tenK[tenK.length - 1].c : null;

  // 1H weakening: the latest run, active while its last hour is within seqPreMin.
  const run = runs[runs.length - 1] || null;
  let oneHourWeakening = { active: false, direction: null, side: null, sinceCandleUtc: null, pointsTowards50: null };
  if (run) {
    const lastH = run.hours[run.hours.length - 1];
    const firstH = run.hours[0];
    const best = bestWeaken(lastH.events);
    oneHourWeakening = {
      active: atMs - lastH.t <= pre,
      direction: WEAKEN_DIRECTION[run.side],
      side: run.side,
      sinceCandleUtc: iso(firstH.events[0].c),
      sinceAvailableUtc: iso(firstH.t),
      lastHourEndUtc: lastH.events[0].hourEndUtc,
      lastAvailableUtc: iso(lastH.t),
      pointsTowards50: pointsTowards50(lastH.events),
      metric: best.metric,
      from: best.from,
      to: best.to,
      metrics: lastH.events.map((e) => e.metric),
      hoursInRun: run.hours.length,
    };
  }

  // 10M burst: the latest burst event, active while within burstFlipCandles of the latest candle.
  const lastB = bursts[bursts.length - 1] || null;
  let tenMinBurst = { active: false, candleUtc: null, unusualVolumeX: null, flipDirection: null };
  if (lastB) {
    const denom = Math.max(lastB.priorMedian, cfg.burstFloor);
    tenMinBurst = {
      active: lastTenC !== null && lastTenC - lastB.c <= win,
      candleUtc: iso(lastB.c),
      availableUtc: iso(lastB.t),
      unusualVolume: lastB.unusualVolumeOfFirst,
      priorMedian: lastB.priorMedian,
      unusualVolumeX: denom > 0 ? Math.round((lastB.unusualVolumeOfFirst / denom) * 100) / 100 : null,
      flipDirection: FLIP_DIRECTION[lastB.side],
      side: lastB.side,
      flipMetric: lastB.flipMetric,
      flipMetrics: lastB.flipMetrics,
      afterWeakening: isFiring(lastB, weakens, cfg),
    };
  }

  // Sequence state.
  let state = "NONE";
  if (tenMinBurst.active && tenMinBurst.afterWeakening) state = "BURST_AFTER_WEAKENING";
  else if (oneHourWeakening.active) state = "WEAKENING";
  // Wrong order (live reading of the scorer's rule): weakening active, and a same-side burst
  // came in the seqPreMin BEFORE the run's first weaken, with none after it.
  let wrongOrder = false;
  if (state === "WEAKENING" && run) {
    const startT = run.hours[0].t;
    const before = bursts.some((b) => b.side === run.side && startT - pre <= b.t && b.t < startT);
    const after = bursts.some((b) => b.side === run.side && b.t > startT);
    wrongOrder = before && !after;
  }
  const sequence = {
    state,
    wrongOrder,
    side: state === "BURST_AFTER_WEAKENING" ? tenMinBurst.side : state === "WEAKENING" ? oneHourWeakening.side : null,
    asOfCandleUtc: lastTenC !== null ? iso(lastTenC) : null,
    evaluatedAtUtc: iso(atMs),
  };

  // Markers (chart): candleStartUtc/candleEndUtc = the 10m candle the marker sits on.
  const markers = [];
  for (const r of runs) {
    const h = r.hours[0];
    const e = bestWeaken(h.events);
    markers.push({
      type: "WEAKENING_START",
      key: `WEAKENING_START|${iso(e.c)}|${r.side}`,
      candleStartUtc: iso(e.c),
      candleEndUtc: iso(e.c + BAR_MS),
      availableAtUtc: iso(h.t),
      direction: WEAKEN_DIRECTION[r.side],
      side: r.side,
      numbers: {
        metric: e.metric, from: e.from, to: e.to, pointsTowards50: pointsTowards50(h.events),
        metrics: h.events.map((x) => x.metric), spanMinutes: e.spanMinutes,
        partialHourInSpan: e.partialHourInSpan, hourStartUtc: e.hourStartUtc, hourEndUtc: e.hourEndUtc,
      },
    });
  }
  for (const b of bursts) {
    const denom = Math.max(b.priorMedian, cfg.burstFloor);
    const numbers = {
      unusualVolume: b.unusualVolumeOfFirst, unusualVolumeMax: b.unusualVolume, priorMedian: b.priorMedian,
      unusualVolumeX: denom > 0 ? Math.round((b.unusualVolumeOfFirst / denom) * 100) / 100 : null,
      flipMetric: b.flipMetric, flipMetrics: b.flipMetrics, flipUtc: b.flipUtc, burstUtc: b.burstUtc,
      qualifyingReadings: b.qualifyingReadings,
    };
    const base = {
      candleStartUtc: iso(b.c), candleEndUtc: iso(b.c + BAR_MS), availableAtUtc: iso(b.t),
      direction: FLIP_DIRECTION[b.side], side: b.side,
    };
    markers.push({ type: "BURST", key: `BURST|${iso(b.c)}|${b.side}`, ...base, numbers });
    if (isFiring(b, weakens, cfg)) {
      const w = [...weakens].reverse().find((x) => x.side === b.side && b.t - pre <= x.t && x.t < b.t);
      markers.push({
        type: "SEQUENCE_COMPLETE", key: `SEQUENCE_COMPLETE|${iso(b.c)}|${b.side}`, ...base,
        numbers: { ...numbers, weakenAvailableUtc: iso(w.t), weakenMetric: w.metric, weakenFrom: w.from, weakenTo: w.to,
          minutesAfterWeaken: Math.round((b.t - w.t) / 60_000) },
      });
    }
  }
  markers.sort((a, b) => a.candleStartUtc.localeCompare(b.candleStartUtc) || a.type.localeCompare(b.type));

  return {
    oneHourWeakening, tenMinBurst, sequence, markers,
    counts: { tenMinuteReadings: tenK.length, oneHourReadings: hourK.length, esBars: esK.length,
      weakenEvents: weakens.length, burstEvents: bursts.length },
    rulesSource: "scripts/score_engine25_10m_turns.py (find_weakens, find_bursts, find_flips, firing rule)",
  };
}
