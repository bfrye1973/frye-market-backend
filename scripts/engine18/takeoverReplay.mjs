#!/usr/bin/env node
// Engine 18 takeover-stage replay (research only; no market data in the repo).
// Inputs (local dir, fetched from the server): rec-YYYY-MM-DD.json (GET /api/v1/engine18/level-record?date=),
// bars1m.json (GET /api/v1/es-bar-archive?tf=1m), zones-<unixSec>.txt (owner zones file versions by commit time),
// journal.json (GET /api/v1/trade-journal). Point-in-time: each minute uses only what Engine 18 recorded at that minute
// (lines, watched levels, flow read) and the zones version committed before it.
// Usage: node scripts/engine18/takeoverReplay.mjs <dataDir> [fromISO] [toISO]
import fs from 'node:fs';
import path from 'node:path';
import { createTakeover, levelsAt } from '../../services/core/logic/engine18/engine18Takeover.js';

const dir = process.argv[2] || '.';
const fromMs = Date.parse(process.argv[3] || '2026-11-30T23:00:00Z');
const toMs = Date.parse(process.argv[4] || '2026-12-11T00:00:00Z');
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

const zoneFiles = fs.readdirSync(dir).filter((f) => /^zones-\d+\.txt$/.test(f)).map((f) => ({ t: Number(f.match(/\d+/)[0]), f })).sort((a, b) => a.t - b.t);
const parseZones = (txt) => txt.split('\n').map((l) => l.match(/NEG\s+([\d.]+)-([\d.]+)/)).filter(Boolean).map((m) => { const lo = +m[1], hi = +m[2]; return { lo, hi, mid: Math.round(((lo + hi) / 2) * 4) / 4 }; });
const zoneCache = new Map();
const zonesAt = (tSec) => { const v = zoneFiles.filter((z) => z.t <= tSec).at(-1); if (!v) return []; if (!zoneCache.has(v.f)) zoneCache.set(v.f, parseZones(fs.readFileSync(path.join(dir, v.f), 'utf8'))); return zoneCache.get(v.f); };

const bars = new Map(); // keyed by minute CLOSE (unix s)
if (fs.existsSync(path.join(dir, 'bars1m.json'))) for (const b of read('bars1m.json').bars) bars.set(b.time + 60, { o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume });

const recs = [];
for (const f of fs.readdirSync(dir).filter((f) => /^rec-.*\.json$/.test(f)).sort()) for (const r of read(f).records || []) recs.push(r);
recs.sort((a, b) => a.t - b.t);
const minutes = recs.filter((r) => r.t * 1000 >= fromMs && r.t * 1000 < toMs);

const to = createTakeover();
const priceAt = new Map();
let usedBars = 0, closeOnly = 0;
for (const r of minutes) {
  let bar = bars.get(r.t);
  if (bar) usedBars++; else { bar = { o: r.price, h: r.price, l: r.price, c: r.price }; closeOnly++; }
  priceAt.set(r.t, bar);
  const levels = levelsAt({ price: bar.c, lines: r.lines || [], zones: zonesAt(r.t), watched: r.watched || [] });
  to.step({ t: r.t, bar, levels, readType: r.currentRead?.type ?? null });
}
const ev = to.events();
const az = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');

// Trades in the window.
const trades = (read('journal.json').trades || []).filter((t) => t.status === 'CLOSED' && Date.parse(t.summary?.openTime) >= fromMs && Date.parse(t.summary?.openTime) < toMs)
  .map((t) => ({ id: t.tradeId, dir: t.direction, entryMs: Date.parse(t.summary.openTime), exitMs: Date.parse(t.summary.closeTime), entry: t.entry?.price,
    exit: (t.events || []).find((e) => /FINAL_EXIT/.test(e.reason || e.type || ''))?.price ?? null, pts: t.summary.realizedPoints, qty: t.entry?.qty ?? t.qty }));
const pAt = (sec) => { for (let s = sec; s > sec - 600; s -= 60) if (priceAt.has(s)) return priceAt.get(s).c; return null; };
const fav = (dir, from, to) => (dir === 'LONG' ? to - from : from - to);

const report = { window: [new Date(fromMs).toISOString(), new Date(toMs).toISOString()], minutes: minutes.length, minutesWithBars: usedBars, minutesCloseOnly: closeOnly,
  eventCounts: ev.reduce((m, e) => ((m[e.side + ':' + e.change] = (m[e.side + ':' + e.change] || 0) + 1), m), {}), trades: [], byStage: {} };
for (const tr of trades) {
  const against = tr.dir === 'LONG' ? 'SELLERS_TAKING_OVER' : 'BUYERS_TAKING_OVER';
  const perContract = tr.entry != null && tr.exit != null ? fav(tr.dir, tr.entry, tr.exit) : null; // per-contract points (journal realizedPoints sums blocks)
  const row = { id: tr.id.slice(-24), dir: tr.dir, entry: tr.entry, entryAz: az(tr.entryMs), exit: tr.exit, exitAz: az(tr.exitMs), actualPts: perContract, journalRealizedPts: tr.pts, stages: {} };
  for (const st of [1, 2, 3]) {
    const e = ev.find((x) => x.side === against && x.change === 'STAGE' + st && x.atMs > tr.entryMs && x.atMs < tr.exitMs);
    if (!e) continue;
    const sec = e.atMs / 1000; const px = pAt(sec);
    // What happened after: best move our way within 30 min (false alarm if >= 10 pts our way)
    let bestOurWay = 0; for (let s = sec + 60; s <= sec + 1800; s += 60) { const p = pAt(s); if (p != null) bestOurWay = Math.max(bestOurWay, fav(tr.dir, px, p)); }
    const exitAtStagePts = px != null && tr.entry != null ? fav(tr.dir, tr.entry, px) : null;
    row.stages['S' + st] = { atAz: az(e.atMs), price: px, level: e.level?.price ?? null, pnlIfExitPts: exitAtStagePts, vsActualPts: exitAtStagePts != null && perContract != null ? Math.round((exitAtStagePts - perContract) * 100) / 100 : null,
      falseAlarm: bestOurWay >= 10, bestOurWayNext30m: Math.round(bestOurWay * 100) / 100 };
    const b = (report.byStage['S' + st] ||= { fired: 0, savedPts: 0, cutWinnersPts: 0, falseAlarms: 0 });
    b.fired++; if (row.stages['S' + st].vsActualPts > 0) b.savedPts += row.stages['S' + st].vsActualPts; else b.cutWinnersPts += -(row.stages['S' + st].vsActualPts || 0);
    if (row.stages['S' + st].falseAlarm) b.falseAlarms++;
  }
  report.trades.push(row);
}
report.events = ev.filter((e) => /STAGE/.test(e.change)).map((e) => ({ at: az(e.atMs), side: e.side, change: e.change, level: e.level?.price, kind: e.level?.kind, s2: e.stage2?.level?.price ?? null, read: e.stage2?.read ?? null }));
console.log(JSON.stringify(report, null, 1));
