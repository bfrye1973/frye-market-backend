// Engine 18 — "SELLERS TAKING OVER" / "BUYERS TAKING OVER" stages (owner GO Dec 10 2026; Engine 3 Lead questions).
//
// Engine 18 PUBLISHES the stages; it never exits or enters anything. Engine 8/9 decide (behind their own switch).
// Completed bars only: 1-minute bars for stages 1-2, the completed 10-minute close for stage 3. No lookahead.
//
// SELLERS_TAKING_OVER (mirror for BUYERS_TAKING_OVER):
//  1 REJECTION  - price trades up into a resistance level (Engine 18 SELL line, the BOTTOM of an owner zone above,
//                 an Engine 22 RESISTANCE level) to within touchPts, the previous close was below it, and the completed
//                 1-minute bar closes back below it. A SELL line must be SWEPT_AND_HELD or DEFENDED that minute.
//  2 NO_DEFENSE - within stage2WindowMin of stage 1, the nearest support below (Engine 18 BUY line, an owner zone
//                 edge or midline, an Engine 22 SUPPORT level) is tested (bar low within testPts) while Engine 18's flow
//                 read is NO_DEFENSE / NO_DEFENSE_CLUSTER / ZONE_BREAKDOWN (buyers lifting, price still falling: bids
//                 pulled) in this or the previous readLookbackMin minutes.
//  3 CONFIRMED  - a completed 10-minute close below the stage-2 support (the FIRST support price was testing; a
//                 buyer line outside the zone counts the same).
// CANCEL: a completed 10-minute close back above the stage-1 level cancels the sequence. Before stage 3, a
//   FLOOR_DEFENDED / ABSORPTION_BUYERS / ABSORPTION_CLUSTER read at the tested support undoes stage 2 only.
// EXPIRE: no stage 3 within expireMin of stage 1; a CONFIRMED record ends after confirmedHoldMin.
// Lines considered: any qualifying level within nearPts of price.
export const TAKEOVER_SCHEMA = 'engine18.takeover.v1';
export const TAKEOVER_DEFAULTS = Object.freeze({
  touchPts: 0.25, rejectPts: 1.0, dedupeMin: 30, testPts: 1.0, nearPts: 15, stage2WindowMin: 30, readLookbackMin: 2, expireMin: 60, confirmedHoldMin: 120,
});
const SIDES = {
  SELLERS_TAKING_OVER: {
    rejectKinds: (l) => l.role === 'RESISTANCE' && l.source !== 'ZONE_MID', supportKinds: (l) => l.role === 'SUPPORT',
    touched: (bar, p, P) => bar.h >= p - P.touchPts, rejected: (bar, p, P) => bar.c <= p - P.rejectPts, cameFrom: (prevC, p) => prevC < p,
    tested: (bar, p, P) => bar.l <= p + P.testPts, beyond: (c, p) => c < p, backAbove: (c, p) => c > p,
    stage2Reads: ['NO_DEFENSE', 'NO_DEFENSE_CLUSTER', 'ZONE_BREAKDOWN'],
    undoReads: ['FLOOR_DEFENDED', 'ABSORPTION_BUYERS', 'ABSORPTION_CLUSTER'],
    lineOk: (l) => l.source !== 'MAP' || ['SWEPT_AND_HELD', 'DEFENDED'].includes(l.state),
    nearestSupport: (levels, price) => levels.filter((l) => l.price < price).sort((a, b) => b.price - a.price)[0] || null,
  },
  BUYERS_TAKING_OVER: {
    rejectKinds: (l) => l.role === 'SUPPORT' && l.source !== 'ZONE_MID', supportKinds: (l) => l.role === 'RESISTANCE',
    touched: (bar, p, P) => bar.l <= p + P.touchPts, rejected: (bar, p, P) => bar.c >= p + P.rejectPts, cameFrom: (prevC, p) => prevC > p,
    tested: (bar, p, P) => bar.h >= p - P.testPts, beyond: (c, p) => c > p, backAbove: (c, p) => c < p,
    stage2Reads: ['ABSORPTION_BUYERS', 'ABSORPTION_CLUSTER', 'ZONE_BREAKOUT_UP'],
    undoReads: ['CEILING_DEFENDED', 'QUIET_DISTRIBUTION'],
    lineOk: (l) => l.source !== 'MAP' || ['SWEPT_AND_HELD', 'DEFENDED'].includes(l.state),
    nearestSupport: (levels, price) => levels.filter((l) => l.price > price).sort((a, b) => a.price - b.price)[0] || null,
  },
};

/**
 * Levels for one minute, each {price, role: SUPPORT|RESISTANCE, source: MAP|ZONE_EDGE|ZONE_MID|E22, kind, state?, id}.
 * lines: Engine 18 map lines {side: BUY|SELL, price, state}; zones: [{lo, hi, mid}]; watched: [{price, side, state}].
 * Zone edges take their role from where price is (above the level = SUPPORT), so the BOTTOM of a zone above price is
 * resistance and the TOP of a zone below price is support; the midline the same.
 */
export function levelsAt({ price, lines = [], zones = [], watched = [] }) {
  const out = [];
  for (const l of lines) {
    if (!Number.isFinite(l?.price) || /BROKEN|FLIP/.test(String(l.state || ''))) continue;
    out.push({ price: l.price, role: l.side === 'SELL' ? 'RESISTANCE' : 'SUPPORT', source: 'MAP', kind: l.side === 'SELL' ? 'SELL_LINE' : 'BUY_LINE', state: l.state ?? null, id: l.id ?? null });
  }
  for (const z of zones) {
    for (const [k, p] of [['BOTTOM', z.lo], ['MIDLINE', z.mid], ['TOP', z.hi]]) {
      if (!Number.isFinite(p)) continue;
      out.push({ price: p, role: price >= p ? 'SUPPORT' : 'RESISTANCE', source: k === 'MIDLINE' ? 'ZONE_MID' : 'ZONE_EDGE', kind: k, zone: `${z.lo}-${z.hi}`, id: `ZONE:${z.lo}-${z.hi}:${k}` });
    }
  }
  for (const w of watched) {
    if (!Number.isFinite(w?.price) || ['EXPIRED', 'BROKEN_FLIP', 'ACCEPTED_BEYOND'].includes(w.state)) continue;
    out.push({ price: w.price, role: w.side === 'RESISTANCE' ? 'RESISTANCE' : 'SUPPORT', source: 'E22', kind: 'E22', state: w.state ?? null, id: w.id ?? null });
  }
  return out;
}

export function createTakeover({ params = {} } = {}) {
  const P = { ...TAKEOVER_DEFAULTS, ...params };
  const active = { SELLERS_TAKING_OVER: null, BUYERS_TAKING_OVER: null };
  const events = []; // every stage change, for the feed / replay
  const reads = []; // {t, type}
  let prev = null; let seq = 0; const lastStage1 = new Map();
  const emit = (rec, change) => { const e = { ...structuredClone(rec), change, atMs: rec.asOfMs }; events.push(e); if (events.length > 500) events.shift(); return e; };
  function step({ t, bar, levels, readType = null }) {
    // t = minute close (unix s); bar = completed 1m bar {o,h,l,c}; levels = levelsAt(...) for this minute.
    const out = [];
    if (readType) { reads.push({ t, type: readType }); while (reads.length && reads[0].t < t - 3600) reads.shift(); }
    const recentRead = (types, after = -Infinity) => reads.some((r) => r.t >= t - P.readLookbackMin * 60 && r.t > after && types.includes(r.type));
    const near = levels.filter((l) => Math.abs(l.price - bar.c) <= P.nearPts || Math.abs(l.price - bar.h) <= P.nearPts || Math.abs(l.price - bar.l) <= P.nearPts);
    const isTenMinClose = t % 600 === 0;
    for (const [side, S] of Object.entries(SIDES)) {
      let a = active[side];
      // expiry / confirmed hold
      if (a && a.stage < 3 && t - a.stage1.atMs / 1000 > P.expireMin * 60) { a.status = 'EXPIRED'; a.asOfMs = t * 1000; out.push(emit(a, 'EXPIRED')); a = active[side] = null; }
      if (a && a.stage === 3 && t - a.stage3.atMs / 1000 > P.confirmedHoldMin * 60) { a.status = 'EXPIRED'; a.asOfMs = t * 1000; out.push(emit(a, 'EXPIRED')); a = active[side] = null; }
      // cancel on a 10m close back beyond the stage-1 level
      if (a && isTenMinClose && S.backAbove(bar.c, a.level.price)) { a.status = 'CANCELLED'; a.cancelReason = 'TEN_MIN_CLOSE_BACK_BEYOND_STAGE1'; a.asOfMs = t * 1000; out.push(emit(a, 'CANCELLED')); a = active[side] = null; }
      // stage 1: new rejection (a newer rejection before stage 2 replaces the older one)
      if (prev && (!a || a.stage === 1)) {
        const hit = near.filter((l) => S.rejectKinds(l) && S.lineOk(l) && S.cameFrom(prev.c, l.price) && S.touched(bar, l.price, P) && S.rejected(bar, l.price, P) && !(lastStage1.get(side + ':' + l.price) > t - P.dedupeMin * 60))
          .sort((x, y) => (side === 'SELLERS_TAKING_OVER' ? y.price - x.price : x.price - y.price))[0];
        if (hit) {
          a = active[side] = { schema: TAKEOVER_SCHEMA, id: `TO-${side === 'SELLERS_TAKING_OVER' ? 'S' : 'B'}-${t}-${++seq}`, side, stage: 1, stageName: 'REJECTION', status: 'ACTIVE',
            level: { price: hit.price, kind: hit.kind, source: hit.source, id: hit.id, zone: hit.zone ?? null },
            stage1: { price: bar.c, extreme: side === 'SELLERS_TAKING_OVER' ? bar.h : bar.l, atMs: t * 1000 }, stage2: null, stage3: null, asOfMs: t * 1000 };
          lastStage1.set(side + ':' + hit.price, t); out.push(emit(a, 'STAGE1'));
          continue;
        }
      }
      if (!a) continue;
      // stage 2 undo
      if (a.stage === 2 && recentRead(S.undoReads) && S.tested(bar, a.stage2.level.price, P)) {
        a.stage = 1; a.stageName = 'REJECTION'; a.stage2 = null; a.undoneAtS = t; a.asOfMs = t * 1000; out.push(emit(a, 'STAGE2_UNDONE'));
      }
      // stage 2
      if (a.stage === 1 && t - a.stage1.atMs / 1000 <= P.stage2WindowMin * 60 && recentRead(S.stage2Reads, a.undoneAtS ?? -Infinity)) {
        const sup = S.nearestSupport(near.filter((l) => S.supportKinds(l)), side === 'SELLERS_TAKING_OVER' ? Math.min(a.level.price, bar.h) : Math.max(a.level.price, bar.l));
        if (sup && S.tested(bar, sup.price, P)) {
          a.stage = 2; a.stageName = 'NO_DEFENSE'; a.stage2 = { level: { price: sup.price, kind: sup.kind, source: sup.source, id: sup.id, zone: sup.zone ?? null }, price: bar.c, read: reads.filter((r) => S.stage2Reads.includes(r.type)).at(-1)?.type ?? null, atMs: t * 1000 };
          a.asOfMs = t * 1000; out.push(emit(a, 'STAGE2'));
        }
      }
      // stage 3
      if (a.stage === 2 && isTenMinClose && S.beyond(bar.c, a.stage2.level.price)) {
        a.stage = 3; a.stageName = 'CONFIRMED'; a.stage3 = { close: bar.c, atMs: t * 1000 }; a.asOfMs = t * 1000; out.push(emit(a, 'STAGE3'));
      }
    }
    prev = bar;
    return out;
  }
  return {
    step,
    snapshot: () => ({ schema: TAKEOVER_SCHEMA, active: Object.values(active).filter(Boolean).map((a) => structuredClone(a)), recent: events.slice(-20).map((e) => structuredClone(e)), params: P,
      rule: 'Engine 18 publishes stages only; Engine 8/9 decide exits. Completed 1m bars (stages 1-2) and 10m close (stage 3).' }),
    events: () => events.slice(),
  };
}
