#!/usr/bin/env node
// Engine 18 takeover stages vs every MAJOR MOVE (research only; no market data in the repo).
// Same inputs as takeoverReplay.mjs. A major move = a zigzag leg of >= X pts whose first X pts came within 60 min of
// its start pivot. For each move: did the matching stage fire before X was reached, and how many points were left?
// False alarm = a stage-2/3 event not followed by >= 15 pts in its direction within 60 min.
// Usage: node scripts/engine18/takeoverMoves.mjs <dataDir> [X=40] [fromISO] [toISO]
import fs from 'node:fs';
import path from 'node:path';
import { createTakeover, levelsAt } from '../../services/core/logic/engine18/engine18Takeover.js';

const dir = process.argv[2] || '.';
const X = Number(process.argv[3] || 40);
const fromMs = Date.parse(process.argv[4] || '2026-11-30T23:00:00Z');
const toMs = Date.parse(process.argv[5] || '2026-12-11T00:00:00Z');
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const zoneFiles = fs.readdirSync(dir).filter((f) => /^zones-\d+\.txt$/.test(f)).map((f) => ({ t: Number(f.match(/\d+/)[0]), f })).sort((a, b) => a.t - b.t);
const parseZones = (txt) => txt.split('\n').map((l) => l.match(/NEG\s+([\d.]+)-([\d.]+)/)).filter(Boolean).map((m) => ({ lo: +m[1], hi: +m[2], mid: Math.round(((+m[1] + +m[2]) / 2) * 4) / 4 }));
const zc = new Map(); const zonesAt = (s) => { const v = zoneFiles.filter((z) => z.t <= s).at(-1); if (!v) return []; if (!zc.has(v.f)) zc.set(v.f, parseZones(fs.readFileSync(path.join(dir, v.f), 'utf8'))); return zc.get(v.f); };
const bars = new Map();
for (const f of fs.readdirSync(dir).filter((f) => /^bars1m.*\.json$/.test(f))) for (const b of read(f).bars) bars.set(b.time + 60, { o: b.open, h: b.high, l: b.low, c: b.close });
const recs = []; for (const f of fs.readdirSync(dir).filter((f) => /^rec-.*\.json$/.test(f)).sort()) for (const r of read(f).records || []) recs.push(r);
recs.sort((a, b) => a.t - b.t);
const mins = recs.filter((r) => r.t * 1000 >= fromMs && r.t * 1000 < toMs && bars.has(r.t)); // only minutes with real 1m bars
const to = createTakeover();
for (const r of mins) { const bar = bars.get(r.t); to.step({ t: r.t, bar, levels: levelsAt({ price: bar.c, lines: r.lines || [], zones: zonesAt(r.t), watched: r.watched || [] }), readType: r.currentRead?.type ?? null }); }
const ev = to.events().filter((e) => /^STAGE[123]$/.test(e.change));
const az = (s) => new Date((s - 7 * 3600) * 1000).toISOString().slice(5, 16).replace('T', ' ');

// Zigzag pivots on 1m bars (threshold 15 pts), then legs >= X with the first X inside 60 min.
const B = mins.map((r) => ({ t: r.t, ...bars.get(r.t) }));
const piv = []; let dirn = 0, ext = B[0];
for (const b of B) {
  if (dirn >= 0) { if (b.h >= ext.h) ext = b; else if (ext.h - b.l >= 15) { piv.push({ t: ext.t, p: ext.h, kind: 'H' }); dirn = -1; ext = b; } }
  if (dirn < 0) { if (b.l <= ext.l) ext = b; else if (b.h - ext.l >= 15) { piv.push({ t: ext.t, p: ext.l, kind: 'L' }); dirn = 1; ext = b; } }
}
const moves = [];
for (let i = 0; i + 1 < piv.length; i++) {
  const a = piv[i], b = piv[i + 1]; const amp = Math.abs(b.p - a.p); if (amp < X) continue;
  const down = a.kind === 'H';
  const hitX = B.find((x) => x.t > a.t && x.t <= b.t && (down ? x.l <= a.p - X : x.h >= a.p + X));
  if (!hitX || hitX.t - a.t > 3600) continue;
  const side = down ? 'SELLERS_TAKING_OVER' : 'BUYERS_TAKING_OVER';
  const row = { dir: down ? 'DOWN' : 'UP', start: az(a.t), startPx: a.p, end: az(b.t), endPx: b.p, pts: Math.round(amp * 100) / 100, xReachedAt: az(hitX.t), stages: {} };
  for (const st of [1, 2, 3]) {
    const e = ev.filter((x) => x.side === side && x.change === 'STAGE' + st && x.atMs / 1000 >= a.t - 3600 && x.atMs / 1000 <= hitX.t).at(-1);
    if (!e) continue; const s = e.atMs / 1000; const px = bars.get(s)?.c;
    row.stages['S' + st] = { at: az(s), price: px, ptsLeft: px != null ? Math.round(Math.abs(b.p - px) * 100) / 100 : null };
  }
  row.caught = ['S2', 'S3'].some((k) => row.stages[k] && row.stages[k].ptsLeft >= 15);
  moves.push(row);
}
// False alarms for stage 2/3 events.
const fa = { S2: { n: 0, false: 0 }, S3: { n: 0, false: 0 } };
for (const e of ev.filter((x) => x.change !== 'STAGE1')) {
  const s = e.atMs / 1000, px = bars.get(s)?.c; if (px == null) continue;
  let best = 0; for (let t = s + 60; t <= s + 3600; t += 60) { const b = bars.get(t); if (!b) continue; best = Math.max(best, e.side === 'SELLERS_TAKING_OVER' ? px - b.l : b.h - px); }
  const k = e.change === 'STAGE2' ? 'S2' : 'S3'; fa[k].n++; if (best < 15) fa[k].false++;
}
const days = new Set(mins.map((r) => az(r.t).slice(0, 5))).size;
console.log(JSON.stringify({ X, days, minutes: mins.length, majorMoves: moves.length, caughtWith15Left: moves.filter((m) => m.caught).length,
  stage2And3PerDay: Math.round((ev.filter((e) => e.change !== 'STAGE1').length / Math.max(1, days)) * 10) / 10,
  falseAlarms: fa, moves }, null, 1));
