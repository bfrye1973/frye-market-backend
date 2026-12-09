// Engine 18 — zones[].levelsInside[] (Engines 3 and 4 request, owner "build it" Dec 8 2026; spec: issue #713).
//
// Every Engine 18 level that sits INSIDE an owner zone or its approach buffer — Liquidity Map lines, Engine 22 watched
// levels, the session POC — plus the zone's own TOP / MIDLINE / BOTTOM, each with ONE shared field list so Engines 3 and
// 4 read identical names. Context only: Engine 18 never makes a call; Engine 6 keeps permission.
//
// Defender by APPROACH SIDE (owner/Engine 4 definition, Dec 8): approach from above = support (BUYERS defend, protects
// LONG); from below = resistance (SELLERS, protects SHORT); UNKNOWN = NONE (counts for neither side). The midline keeps
// its own rule (the side price is on). This corrects the zone feed's legacy fixed TOP=SELLERS / BOTTOM=BUYERS, which
// is left unchanged in `levels.*.e3/e4` so nothing existing moves; engines read the corrected values here.
//
// No lookahead: every value is from completed minutes at or before asOfMs. restingSize is never included (the files the
// engines read come from the public snapshot). Pure; never throws per level (a bad level is skipped).
export const LEVELS_INSIDE_SCHEMA = 'engine18.levelsInside.v1';
export const ENUMS = Object.freeze({
  source: ['E22', 'MAP', 'POC', 'ZONE_EDGE'],
  kind: ['BUY_FLOOR', 'SELL_WALL', 'E22', 'POC', 'TOP', 'MIDLINE', 'BOTTOM'],
  defender: ['BUYERS', 'SELLERS', 'NONE'],
  protects: ['LONG', 'SHORT', null],
  state: ['DEFENDED', 'SWEPT_AND_HELD', 'ABSORBED', 'FAILING', 'BROKEN', 'NONE'],
  aggressor: ['BUYERS', 'SELLERS', null],
  aggressorSource: ['RITHMIC_AGGRESSOR'],
});
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const fin = (x) => Number.isFinite(x);

export function defenderFor({ approachSide, kind, price = null, levelPrice = null }) {
  if (kind === 'MIDLINE' && fin(price) && fin(levelPrice)) return price >= levelPrice ? 'BUYERS' : 'SELLERS';
  return approachSide === 'ABOVE' ? 'BUYERS' : approachSide === 'BELOW' ? 'SELLERS' : 'NONE';
}
export const protectsFor = (d) => (d === 'BUYERS' ? 'LONG' : d === 'SELLERS' ? 'SHORT' : null);

function watchedState(w) {
  if ((w.voteWarnings || []).includes('DEFENSE_FAILING')) return 'FAILING';
  if (['BROKEN_FLIP', 'ACCEPTED_BEYOND'].includes(w.state) || w.vote === 'BROKEN') return 'BROKEN';
  if (w.state === 'SWEPT_AND_HELD' || w.state === 'ACCEPTED_BEYOND_THEN_BACK') return 'SWEPT_AND_HELD';
  if (w.vote === 'DEFENDED') return 'DEFENDED';
  return 'NONE';
}
function lineState(l) {
  if ((l.voteWarnings || l.warnings || []).includes('DEFENSE_FAILING')) return 'FAILING';
  const st = l.state;
  if (st === 'BROKEN_FLIP' || st === 'FLIPPED' || l.vote === 'BROKEN') return 'BROKEN';
  if (st === 'SWEPT_AND_HELD') return 'SWEPT_AND_HELD';
  if (st === 'DEFENDED' || l.vote === 'DEFENDED') return 'DEFENDED';
  return 'NONE';
}
function edgeState(lv) {
  const st = lv?.e4?.status;
  if (st === 'BROKEN') return 'BROKEN';
  if (st === 'FAILING') return 'FAILING';
  if (lv?.beyond?.absorbed) return 'ABSORBED';
  if (st === 'DEFENDED') return 'DEFENDED';
  return 'NONE';
}
// Evidence from a watched level's most recent sweep (Engine 22 levels carry minute-level sweep flow).
function watchedEvidence(w, todRatio) {
  const sw = [...(w.sweeps || [])].reverse().find((x) => x.penetratedAtMs != null) || null;
  const f = sw?.flowWhileBeyond || null;
  const rel = sw?.relative || null;
  const vol = f?.volume || 0;
  const buyersPct = vol ? Math.round((f.buyAtAsk / vol) * 100) : null;
  const delta = f && fin(f.delta) ? f.delta : null;
  const aggressor = delta > 0 ? 'BUYERS' : delta < 0 ? 'SELLERS' : null;
  const startS = sw?.penetratedAtMs != null ? sw.penetratedAtMs / 1000 - 60 : null;
  const endS = startS != null && f?.minutes ? startS + f.minutes * 60 : null;
  const held = sw ? sw.classification === 'SWEEP_RECLAIMED' : false;
  return {
    sweep: sw ? { active: !sw.classification, sweptTo: sw.extreme ?? null, depthPts: r2(sw.penetrationPts || 0), closedBack: held,
      held, sweptAtMs: sw.penetratedAtMs, heldSinceMs: held ? sw.resolvedAtMs ?? null : null } : null,
    absorbed: !!(rel?.absorbed || w.actionSummary?.absorbed),
    aggressor, buyersPct, delta,
    relVolSession: rel?.xNormal ?? null,
    relVolTod: startS != null && endS != null && typeof todRatio === 'function' ? todRatio({ startS, endS, volume: vol }) : null,
    heldCount: w.sweepCount ?? 0,
    lastTestAtMs: sw ? sw.resolvedAtMs ?? sw.penetratedAtMs : null,
  };
}
const EMPTY_EVIDENCE = { sweep: null, absorbed: false, aggressor: null, buyersPct: null, delta: null, relVolSession: null, relVolTod: null, heldCount: 0, lastTestAtMs: null };

// Fail-closed check used by tests and available to readers: every enum field inside the agreed list.
export function isValidLevel(x) {
  return !!x && fin(x.price) && ENUMS.source.includes(x.source) && ENUMS.kind.includes(x.kind) && ENUMS.defender.includes(x.defender)
    && ENUMS.protects.includes(x.protects) && ENUMS.state.includes(x.state) && ENUMS.aggressor.includes(x.aggressor)
    && ENUMS.aggressorSource.includes(x.aggressorSource) && fin(x.asOfMs);
}

/**
 * Adds `levelsInside` (array) and `levelsInsideSchema` to every zone of an engine18.zoneFeed.v1 snapshot (mutates).
 * lines: worker Liquidity Map cards (snapshot.lines); watched: snapshot.watchedLevels; profile: session profile.
 */
export function addLevelsInside(zoneFeed, { lines = [], watched = [], profile = null, todRatio = null } = {}) {
  if (!zoneFeed || !Array.isArray(zoneFeed.zones)) return zoneFeed;
  const asOfMs = zoneFeed.asOfMs ?? null;
  const price = zoneFeed.price;
  for (const z of zoneFeed.zones) {
    const out = [];
    try {
      const lo = z.zone.low, hi = z.zone.high, buf = z.bufferPts ?? 0;
      const appr = z.approachSide || z.visit?.approachSide || 'UNKNOWN';
      // Buffer only on the approach side (Engine 3 zoneBuffer); UNKNOWN = the zone itself.
      const bLo = appr === 'BELOW' ? lo - buf : lo, bHi = appr === 'ABOVE' ? hi + buf : hi;
      const within = (p) => fin(p) && p >= bLo - 1e-9 && p <= bHi + 1e-9;
      const base = (o) => {
        const defender = defenderFor({ approachSide: appr, kind: o.kind, price, levelPrice: o.price });
        return { zoneId: z.zoneId, approachSide: appr, defender, protects: protectsFor(defender), aggressorSource: 'RITHMIC_AGGRESSOR', asOfMs, ...o };
      };
      // Zone edges and midline (same fields).
      for (const k of ['TOP', 'MIDLINE', 'BOTTOM']) {
        const lv = z.levels?.[k]; if (!lv || !fin(lv.price)) continue;
        const b = lv.beyond;
        out.push(base({ price: lv.price, label: `zone ${k.toLowerCase()}`, source: 'ZONE_EDGE', kind: k, state: edgeState(lv),
          ...EMPTY_EVIDENCE,
          absorbed: !!b?.absorbed,
          sweep: b ? { active: !b.brokenAtMs && !b.accepted, sweptTo: b.extreme ?? null, depthPts: fin(b.extreme) ? r2(Math.abs(b.extreme - lv.price)) : null,
            closedBack: !!b.absorbed, held: !!b.absorbed && !b.brokenAtMs, sweptAtMs: b.sinceMs ?? null, heldSinceMs: null } : null,
          heldCount: lv.e3?.defendedCount ?? 0, lastTestAtMs: lv.e4?.barCloseMs ?? null }));
      }
      // Engine 22 watched levels.
      for (const w of watched || []) {
        if (!within(w?.price) || w.state === 'EXPIRED') continue;
        out.push(base({ price: w.price, label: `E22 ${w.label || w.id}`, id: w.id, source: 'E22', kind: 'E22', state: watchedState(w), ...watchedEvidence(w, todRatio) }));
      }
      // Liquidity Map lines.
      for (const l of lines || []) {
        if (!within(l?.price) || l.shadow) continue;
        const kind = l.side === 'SELL' ? 'SELL_WALL' : 'BUY_FLOOR';
        out.push(base({ price: l.price, label: (l.labels || [])[0] || `${l.side} ${l.price}`, id: l.id ?? null, source: 'MAP', kind, state: lineState(l),
          ...EMPTY_EVIDENCE, heldCount: l.sweepsCounted ?? 0, lastTestAtMs: fin(l.lastProofT) ? l.lastProofT * 1000 : null,
          sweep: l.state === 'SWEPT_AND_HELD' ? { active: false, sweptTo: null, depthPts: null, closedBack: true, held: true, sweptAtMs: null, heldSinceMs: fin(l.lastProofT) ? l.lastProofT * 1000 : null } : null }));
      }
      // Session POC.
      if (within(profile?.poc)) out.push(base({ price: profile.poc, label: `POC ${profile.poc}`, source: 'POC', kind: 'POC', state: 'NONE', ...EMPTY_EVIDENCE }));
    } catch { /* fail closed: this zone gets whatever was built */ }
    z.levelsInside = out.filter(isValidLevel).sort((a, b) => b.price - a.price);
  }
  zoneFeed.levelsInsideSchema = LEVELS_INSIDE_SCHEMA;
  zoneFeed.levelsInsideRule = 'defender by approach side (ABOVE = BUYERS/LONG, BELOW = SELLERS/SHORT, UNKNOWN = NONE; midline = side price is on); context only, never a call';
  return zoneFeed;
}
