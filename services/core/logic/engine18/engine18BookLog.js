// Engine 18 — per-minute ORDER-BOOK log (owner approved Dec 10 2026). Server disk ONLY, never GitHub, never in the
// files the engines read. Purpose: study how resting walls behave before turns (e.g. the 7268 wall at 07:41 Dec 10).
//
// Flag ENGINE18_BOOK_LOG_ENABLED=YES (default OFF) and ENGINE18_OWNER_KEY (protected env) on the main backend. Once per
// collector tick it makes a SEPARATE owner-key GET of the worker snapshot and appends one compact line per new minute:
// resting size (Plan B estimate, "est.") at each map line, owner-zone edge/midline and watched level, plus the HUGE rule
// and book quality. Derived per-level totals only (no raw order-by-order data). File:
// <ENGINE18_BOOK_LOG_DIR or /var/data/replay/engine18/book>/YYYY-MM-DD.jsonl (UTC date of the minute). Keep 30 days.
import fsp from 'node:fs/promises';
import path from 'node:path';

export const BOOK_LOG_SCHEMA = 'engine18.bookLog.v1';
export const bookLogDir = (env = process.env) => env.ENGINE18_BOOK_LOG_DIR || '/var/data/replay/engine18/book';
export const bookLogEnabled = (env = process.env) => env.ENGINE18_BOOK_LOG_ENABLED === 'YES' && typeof env.ENGINE18_OWNER_KEY === 'string' && env.ENGINE18_OWNER_KEY.length >= 24;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const sz = (r) => (r && r.available === true ? { qty: r.qty, side: r.side ?? null, orders: r.orders ?? null, huge: !!r.huge } : null);

export function bookRecord(resp) {
  const s = resp?.snapshot; const ob = s?.orderBook;
  if (!s || !Number.isSafeInteger(s.t) || !ob || ob.access !== 'OWNER') return null;
  const levels = [];
  for (const l of Array.isArray(s.lines) ? s.lines : []) { const r = sz(l.restingSize); if (r) levels.push({ src: 'MAP', id: l.id ?? null, price: l.price, side: l.side ?? null, state: l.state ?? null, ...r }); }
  for (const z of Array.isArray(s.zoneFeed?.zones) ? s.zoneFeed.zones : []) for (const k of ['TOP', 'MIDLINE', 'BOTTOM']) {
    const L = z.levels?.[k]; const r = sz(L?.restingSize); if (r) levels.push({ src: 'ZONE', id: `${z.zoneId}:${k}`, price: L.price, ...r });
  }
  for (const w of Array.isArray(s.watchedLevels) ? s.watchedLevels : []) { const r = sz(w.restingOrders); if (r) levels.push({ src: 'E22', id: w.id ?? null, price: w.price, state: w.state ?? null, ...r }); }
  const h = ob.hugeRule || {};
  return { schema: BOOK_LOG_SCHEMA, t: s.t, price: s.price ?? null, quality: ob.quality ?? null, label: ob.label ?? null,
    huge: { bidMedian: h.bid?.median ?? null, bidMin: h.bid?.hugeMinQty ?? null, askMedian: h.ask?.median ?? null, askMin: h.ask?.hugeMinQty ?? null },
    levels: levels.sort((a, b) => b.price - a.price) };
}

export async function bookLogTick({ env = process.env, fetchImpl = globalThis.fetch, url, now = () => Date.now(), status = {}, log = () => {} } = {}) {
  const st = (status.bookLog ||= { enabled: bookLogEnabled(env), dir: bookLogDir(env), written: 0, lastT: null, lastError: null, lastPruneDay: null });
  if (!st.enabled || !url) return null;
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 20000);
    let resp; try { const r = await fetchImpl(url, { signal: ctl.signal, headers: { accept: 'application/json', 'x-engine18-owner-key': env.ENGINE18_OWNER_KEY } }); if (!r.ok) throw Error('HTTP ' + r.status); resp = await r.json(); } finally { clearTimeout(to); }
    const rec = bookRecord(resp);
    if (!rec) { st.lastError = 'NO_OWNER_BOOK_IN_SNAPSHOT'; return null; }
    if (rec.t === st.lastT) return null;
    await fsp.mkdir(st.dir, { recursive: true });
    await fsp.appendFile(path.join(st.dir, new Date(rec.t * 1000).toISOString().slice(0, 10) + '.jsonl'), JSON.stringify(rec) + '\n', 'utf8');
    st.written++; st.lastT = rec.t; st.lastError = null;
    const day = new Date(now()).toISOString().slice(0, 10);
    if (st.lastPruneDay !== day) { st.lastPruneDay = day; await pruneBookLog(st.dir, { nowMs: now() }); }
    return rec;
  } catch (e) { st.lastError = String(e?.message || e).slice(0, 160).replace(/[0-9a-f]{24,}/gi, '<redacted>'); log('[engine18-book-log] error: ' + st.lastError); return null; }
}

export async function pruneBookLog(dir, { keepDays = 30, nowMs = Date.now() } = {}) {
  let names = []; try { names = await fsp.readdir(dir); } catch { return 0; }
  const cutoff = new Date(nowMs - keepDays * 86400e3).toISOString().slice(0, 10); let n = 0;
  for (const f of names) { const d = f.replace(/\.jsonl$/, ''); if (DATE_RE.test(d) && d < cutoff) { await fsp.unlink(path.join(dir, f)); n++; } }
  return n;
}
