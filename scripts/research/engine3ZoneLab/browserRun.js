// Zone Lab A1 — browser-pane runner (research only; GET requests to the backend's read-only routes).
// Why a browser: Claude sessions cannot reach onrender.com from the shell, and each Replay snapshot is
// ~5.6 MB, so compact rows are extracted in the page and only aggregates leave it.
// Nothing here writes to the backend. Rows and bars stay in the page (window / localStorage) and are
// never committed.
//
// Usage (paste into the page console of https://frye-market-backend-1.onrender.com/api/health):
//   1. paste this file;   2. await ZoneLabPull({ days: [...] })   (resumable, 1 request at a time)
//   3. await ZoneLabLoad(sha)    (loads the scorer from GitHub at an exact commit)
//   4. const sc = await ZoneLabScore();   sc.summary / sc.daily

const ZL_SID = "intraday_scalp@10m";
const zlSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Compact as-of row. Same fields as phaseA pullReplayRows (day, tm, snap, price, cand, zid, zlo, zhi,
// zmid, elig, e3, e3q, v1, relVol, e6) plus Engine 3 transition flags and Engine 26 relation.
function zlExtract(s, day, tm) {
  const n = s?.strategies?.[ZL_SID] || {}; const R = n?.confluence?.context?.reaction || {};
  const e3 = R.engine3V5 || null; const c = e3?.canonical?.canonical || {}; const nz = e3?.normalizedZoneInput || {}; const z = nz.zone || {};
  const loc = n.engine26LocationCandidate || {}; const ho = R.engine3Strategy1Handoff || {}; const vol = n?.confluence?.context?.volume || {};
  const perm = n?.permission?.permission;
  return { day, tm, snap: s?.snapshotTime || null, price: loc.currentPrice ?? s?.currentPrice ?? null, cand: loc.candidateId ?? null,
    zid: z.zoneId ?? null, zlo: z.low ?? null, zhi: z.high ?? null, zmid: z.midline ?? null, elig: nz.eligible ?? null,
    auth: nz?.lifecycle?.authorizeEngine3Evaluation ?? null,
    e3: c.direction ?? null, e3q: c.quality ?? null, tr: c.stateTransition ?? null, est: c.establishedNow ?? null, rev: c.reversedNow ?? null,
    held: c.heldNow ?? null, rst: c.resetNow ?? null, csrc: c.canonicalSource ?? null, trav: c.travelModeActive ?? null,
    ctl: e3?.canonical?.control?.state ?? null, shadow: e3?.shadowMode ?? null,
    q6: ho.engine3Strategy1QualifiedForEngine6 ?? null, pee: ho.participationEvaluationEligible ?? null,
    rel: loc?.location?.relation ?? null, dist: loc?.location?.distancePoints ?? null,
    v1: vol?.engine4CurrentScalpParticipation?.state ?? null, relVol: null,
    e6: typeof perm === "string" ? perm : null, bias: s?.marketRegime?.directionBias ?? null,
    // Shadow Engine 3 (B1/B2): a shadow "call" = zoneLab.e3 turning LONG/SHORT; skip rows with s3ok=false (health/duplicate).
    ...((zs) => (zs ? { s3: zs.e3 ?? null, s3path: zs.path ?? null, s3grade: zs.grade ?? null, s3elig: zs.entryEligible ?? null, s3state: zs.state ?? null, s3ok: zs.scoreable !== false, s3ver: zs.version ?? null } : {}))(R.engine3Shadow?.zoneLab) };
}

async function ZoneLabPull({ days, pauseMs = 300, store = "zl_rows_v1" }) {
  const prev = JSON.parse(localStorage.getItem(store) || "[]");
  const st = (window.ZL = { rows: Object.fromEntries(prev.map((r) => [r.day + " " + r.tm, r])), errors: [], done: false, started: Date.now(), backoffs: 0 });
  const queue = [];
  for (const d of days) {
    const t = await fetch(`/api/v1/replay/es/times?date=${d}`).then((r) => r.json());
    for (const tm of t.times || t.data || t) if (!st.rows[d + " " + tm]) queue.push([d, tm]);
  }
  st.total = queue.length + Object.keys(st.rows).length; let k = 0;
  while (queue.length && !st.stop) {
    const [d, tm] = queue.shift(); let ok = false;
    for (let a = 0; a < 4 && !ok; a++) {
      try {
        const r = await fetch(`/api/v1/replay/es/snapshot?date=${d}&time=${tm}&strategyId=${encodeURIComponent(ZL_SID)}`);
        if (!r.ok) throw new Error(r.status);
        st.rows[d + " " + tm] = zlExtract(await r.json(), d, tm); ok = true;
      } catch (e) { st.backoffs++; if (a === 3) st.errors.push(`${d} ${tm} ${e}`); else await zlSleep(30000); } // back off on 502s
    }
    if (++k % 100 === 0) localStorage.setItem(store, JSON.stringify(Object.values(st.rows)));
    await zlSleep(pauseMs);
  }
  localStorage.setItem(store, JSON.stringify(Object.values(st.rows))); st.done = true;
  return { rows: Object.keys(st.rows).length, errors: st.errors.length };
}

// Load the scorer (phaseA core + zoneLab core) from GitHub at an exact commit, without a bundler.
async function ZoneLabLoad(sha) {
  const get = (p) => fetch(`https://raw.githubusercontent.com/bfrye1973/frye-market-backend/${sha}/scripts/research/${p}`).then((r) => r.text());
  const strip = (s) => s.replace(/^import .*$/gm, "").replace(/^export /gm, "");
  const code = strip(await get("phaseA/phaseAHarness.core.js")) + "\n" + strip(await get("engine3ZoneLab/zoneLab.core.js"));
  window.ZoneLab = new Function(code + "\nreturn { buildScorecard, summarizeCalls, ZONE_LAB_CONFIG, scorePhaseA, azLabel };")();
  window.ZoneLab.sha = sha; return Object.keys(window.ZoneLab);
}

// Bars: 5m where the route has them, 10m before that (route windows: 5m ~7 days, 10m ~14 days).
// Only completed bars (end <= now) are used.
async function ZoneLabBars() {
  const now = Date.now() / 1000;
  const get = async (tf, d) => {
    const j = await fetch(`/api/v1/futures/ohlc?symbol=ES&timeframe=${tf}&limit=50000`).then((r) => r.json());
    return (Array.isArray(j) ? j : j.bars || []).map((b) => ({ t: b.time, d, o: +b.open, h: +b.high, l: +b.low, c: +b.close, v: +b.volume }))
      .filter((b) => b.t + d <= now).sort((a, b) => a.t - b.t);
  };
  const b5 = await get("5m", 300), b10 = await get("10m", 600);
  const first5 = b5.length ? b5[0].t : Infinity;
  return [...b10.filter((b) => b.t + 600 <= first5), ...b5];
}

async function ZoneLabScore({ store = "zl_rows_v1" } = {}) {
  const rows = window.ZL?.rows ? Object.values(window.ZL.rows) : JSON.parse(localStorage.getItem(store) || "[]");
  const bars = await ZoneLabBars();
  window.ZLBars = bars;
  return (window.ZLResult = window.ZoneLab.buildScorecard(rows, bars));
}
