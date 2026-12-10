#!/usr/bin/env node
// Engine 18 takeover: FASTER confirmation variants, fixed before looking at results (research only).
// Every variant starts from the same Stage 1 REJECTION (engine18Takeover.js) and fires within 30 min of it:
//   CURRENT  - stage 2 (NO_DEFENSE read at the tested support) / stage 3 (10m close beyond it)
//   V1_5M    - a completed 5m close beyond the nearest support/resistance (from the rejection)
//   V2_BAR   - price trades 2 pts beyond the rejection bar's far extreme (the rejection bar's low for sellers)
//   V3_1M    - a completed 1m close beyond the nearest support/resistance
// Scored on every major move (zigzag leg >= X pts, first X within 60 min): caught = fired before X was reached with
// >= 15 pts of the leg still left. False alarm = fired, then < 15 pts in its direction within 60 min.
// Usage: node scripts/engine18/takeoverVariants.mjs <dataDir> [X=40]
import fs from 'node:fs';
import path from 'node:path';
import { createTakeover, levelsAt } from '../../services/core/logic/engine18/engine18Takeover.js';

const dir = process.argv[2] || '.'; const X = Number(process.argv[3] || 40);
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const zoneFiles = fs.readdirSync(dir).filter((f) => /^zones-\d+\.txt$/.test(f)).map((f) => ({ t: Number(f.match(/\d+/)[0]), f })).sort((a, b) => a.t - b.t);
const parseZones = (txt) => txt.split('\n').map((l) => l.match(/NEG\s+([\d.]+)-([\d.]+)/)).filter(Boolean).map((m) => ({ lo: +m[1], hi: +m[2], mid: Math.round(((+m[1] + +m[2]) / 2) * 4) / 4 }));
const zc = new Map(); const zonesAt = (s) => { const v = zoneFiles.filter((z) => z.t <= s).at(-1); if (!v) return []; if (!zc.has(v.f)) zc.set(v.f, parseZones(fs.readFileSync(path.join(dir, v.f), 'utf8'))); return zc.get(v.f); };
const bars = new Map(); for (const f of fs.readdirSync(dir).filter((f) => /^bars1m.*\.json$/.test(f))) for (const b of read(f).bars) bars.set(b.time + 60, { o: b.open, h: b.high, l: b.low, c: b.close });
const recs = []; for (const f of fs.readdirSync(dir).filter((f) => /^rec-.*\.json$/.test(f)).sort()) for (const r of read(f).records || []) recs.push(r);
recs.sort((a, b) => a.t - b.t);
const mins = recs.filter((r) => bars.has(r.t));
const levelsByT = new Map();
const to = createTakeover();
for (const r of mins) { const bar = bars.get(r.t); const lv = levelsAt({ price: bar.c, lines: r.lines || [], zones: zonesAt(r.t), watched: r.watched || [] }); levelsByT.set(r.t, lv); to.step({ t: r.t, bar, levels: lv, readType: r.currentRead?.type ?? null }); }
const ev = to.events();
const T = mins.map((r) => r.t);
const signals = { CURRENT_S2: [], CURRENT_S3: [], V1_5M: [], V2_BAR: [], V3_1M: [] };
for (const e of ev) {
  if (e.change === 'STAGE2') signals.CURRENT_S2.push({ side: e.side, t: e.atMs / 1000 });
  if (e.change === 'STAGE3') signals.CURRENT_S3.push({ side: e.side, t: e.atMs / 1000 });
  if (e.change !== 'STAGE1') continue;
  const s1 = e.atMs / 1000; const sell = e.side === 'SELLERS_TAKING_OVER'; const rb = bars.get(s1);
  const lv = (levelsByT.get(s1) || []).filter((l) => (sell ? l.role === 'SUPPORT' && l.price < rb.c : l.role === 'RESISTANCE' && l.price > rb.c));
  const sup = lv.sort((a, b) => (sell ? b.price - a.price : a.price - b.price))[0] || null;
  const beyond = (c, p) => (sell ? c < p : c > p);
  let f1 = null, f2 = null, f3 = null;
  for (let t = s1 + 60; t <= s1 + 1800; t += 60) {
    const b = bars.get(t); if (!b) continue;
    if (!f3 && sup && beyond(b.c, sup.price)) f3 = t;
    if (!f2 && (sell ? b.l <= rb.l - 2 : b.h >= rb.h + 2)) f2 = t;
    if (!f1 && sup && t % 300 === 0 && beyond(b.c, sup.price)) f1 = t;
  }
  if (f1) signals.V1_5M.push({ side: e.side, t: f1 }); if (f2) signals.V2_BAR.push({ side: e.side, t: f2 }); if (f3) signals.V3_1M.push({ side: e.side, t: f3 });
}
// de-duplicate: one signal per side per 15 min
for (const k of Object.keys(signals)) { const out = []; for (const s of signals[k].sort((a, b) => a.t - b.t)) if (!out.some((o) => o.side === s.side && s.t - o.t < 900)) out.push(s); signals[k] = out; }
// major moves (same zigzag as takeoverMoves.mjs)
const B = mins.map((r) => ({ t: r.t, ...bars.get(r.t) }));
const piv = []; let dirn = 0, ext = B[0];
for (const b of B) {
  if (dirn >= 0) { if (b.h >= ext.h) ext = b; else if (ext.h - b.l >= 15) { piv.push({ t: ext.t, p: ext.h, kind: 'H' }); dirn = -1; ext = b; } }
  if (dirn < 0) { if (b.l <= ext.l) ext = b; else if (b.h - ext.l >= 15) { piv.push({ t: ext.t, p: ext.l, kind: 'L' }); dirn = 1; ext = b; } }
}
const moves = [];
for (let i = 0; i + 1 < piv.length; i++) { const a = piv[i], b = piv[i + 1]; if (Math.abs(b.p - a.p) < X) continue; const down = a.kind === 'H';
  const hit = B.find((x) => x.t > a.t && x.t <= b.t && (down ? x.l <= a.p - X : x.h >= a.p + X)); if (!hit || hit.t - a.t > 3600) continue;
  moves.push({ side: down ? 'SELLERS_TAKING_OVER' : 'BUYERS_TAKING_OVER', a, b, hitT: hit.t }); }
const days = new Set(T.map((t) => new Date((t - 7 * 3600) * 1000).toISOString().slice(0, 10))).size;
const res = {};
for (const [k, sig] of Object.entries(signals)) {
  let caught = 0, lateOrMissed = 0, falseA = 0; const leftPts = [];
  for (const m of moves) { const s = sig.filter((x) => x.side === m.side && x.t >= m.a.t - 1800 && x.t <= m.hitT).at(-1);
    const px = s ? bars.get(s.t)?.c : null; const left = px != null ? Math.abs(m.b.p - px) : null;
    if (s && left >= 15 && (m.side === 'SELLERS_TAKING_OVER' ? px < m.a.p : px > m.a.p)) { caught++; leftPts.push(left); } else lateOrMissed++; }
  for (const s of sig) { const px = bars.get(s.t)?.c; if (px == null) continue; let best = 0;
    for (let t = s.t + 60; t <= s.t + 3600; t += 60) { const b = bars.get(t); if (b) best = Math.max(best, s.side === 'SELLERS_TAKING_OVER' ? px - b.l : b.h - px); }
    if (best < 15) falseA++; }
  res[k] = { signals: sig.length, perDay: Math.round((sig.length / days) * 10) / 10, majorMoves: moves.length, caught, falseAlarms: falseA,
    falseAlarmRate: sig.length ? Math.round((falseA / sig.length) * 100) + '%' : null, medianPtsLeftWhenCaught: leftPts.length ? leftPts.sort((a, b) => a - b)[leftPts.length >> 1] : null };
}
console.log(JSON.stringify({ X, days, results: res }, null, 1));
