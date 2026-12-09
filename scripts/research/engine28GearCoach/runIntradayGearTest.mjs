// Gear Coach — first intraday-gear test (owner approved Dec 9 2026 09:58 AZ). RESEARCH ONLY.
//
// Reads cached files only (never commits them). Prints a markdown report of tables (--out FILE).
//   <cache>/raw/arch_{1m,5m,10m}.json   /api/v1/es-bar-archive?tf=&from=&to=
//   <cache>/raw/live_{1m,5m,10m,30m,1h,4h,1d}.json   /api/v1/futures/ohlc?symbol=ES&timeframe=&limit=50000
//   <cache>/raw/journal.json            /api/v1/trade-journal?limit=200
//   <cache>/raw/notexec.json            /api/v1/trade-journal/not-executed
//   <cache>/checks/YYYY-MM-DD.jsonl     fetchChecks.mjs (Replay Engine 3 reads)
//
// Usage: node scripts/research/engine28GearCoach/runIntradayGearTest.mjs [--cache /tmp/gc-intraday] [--best G3:A] [--out FILE.md]
import fs from "node:fs";
import path from "node:path";
import {
  CANDIDATES, BAND_SETS, buildLightTimeline, gearSeries, gearShifts, idxAt, gearName, gearRelation,
  favourFirst, excursion, givebackTime, scoreCandidate, whipsawStats, sessionOf, minutesSinceFavourShift,
} from "./intradayGear.core.js";
import { findHeldCalls } from "./replayChecks.core.js";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CACHE = arg("--cache", "/tmp/gc-intraday");
const OUT = arg("--out", null);
const BEST = arg("--best", null);
const STRATEGY1 = "intraday_scalp@10m";
const FROM_SEC = Date.parse("2026-11-25T00:00:00Z") / 1000;
const CALLS_FROM_SEC = Date.parse("2026-11-30T07:00:00Z") / 1000; // Nov 30 00:00 AZ
// Known bad PAPER fills (Backtester #659 list): entry time and side are real, the fill price is not.
const KNOWN_BAD_FILL = new Set([
  "TRD-ES-intraday_scalp_10m-2026-11-30T11-00-57-315Z-2231",
  "TRD-ES-intraday_scalp_10m-2026-12-01T03-01-04-879Z-fc92",
  "TRD-ES-intraday_scalp_10m-2026-12-02T15-26-11-679Z-461a",
  "TRD-ES-intraday_scalp_10m-2026-12-03T06-01-10-126Z-6f94",
]);
const LEN = { "1m": 60, "5m": 300, "10m": 600 };

const raw = (f) => JSON.parse(fs.readFileSync(path.join(CACHE, "raw", f), "utf8"));
const barsOf = (b) => (Array.isArray(b) ? b : b?.bars || []).map((x) => ({ time: Number(x.time), open: Number(x.open), high: Number(x.high), low: Number(x.low), close: Number(x.close), volume: Number(x.volume || 0) }));
const merge = (...lists) => { const m = new Map(); for (const l of lists) for (const b of l) m.set(b.time, b); return [...m.values()].sort((a, b) => a.time - b.time); };
const NOW = Math.floor(Date.now() / 1000);

// ---------- bars ----------
const bars = {
  "10m": merge(barsOf(raw("arch_10m.json")), barsOf(raw("live_10m.json"))),
  "30m": barsOf(raw("live_30m.json")),
  "1h": barsOf(raw("live_1h.json")),
  "4h": barsOf(raw("live_4h.json")),
  "1d": barsOf(raw("live_1d.json")),
};
const b1 = merge(barsOf(raw("arch_1m.json")), barsOf(raw("live_1m.json")));
const b5 = merge(barsOf(raw("arch_5m.json")), barsOf(raw("live_5m.json")));
const lastDone = (list, len) => list.filter((b) => b.time + len <= NOW);
const fine = (() => {
  const one = lastDone(b1, 60);
  const five = lastDone(b5, 300).filter((b) => b.time + 300 <= one[0].time);
  const ten = lastDone(bars["10m"], 600).filter((b) => b.time + 600 <= (five[0]?.time ?? one[0].time));
  return [...ten.map((b) => ({ ...b, len: "10m" })), ...five.map((b) => ({ ...b, len: "5m" })), ...one.map((b) => ({ ...b, len: "1m" }))];
})();
const fineStart = { "1m": lastDone(b1, 60)[0].time, "5m": lastDone(b5, 300)[0]?.time };
const lastTenClose = Math.max(...lastDone(bars["10m"], 600).map((b) => b.time + 600));
const close10 = new Map(bars["10m"].map((b) => [b.time + 600, b.close]));
const priceAt = (t) => close10.get(t) ?? null;
const mkt1m = (sec) => { let p = null; for (const b of fine) { if (b.time + (LEN[b.len] || 60) > sec) break; p = b.close; } return p; };

// ---------- light timeline + gear series ----------
const rows = buildLightTimeline(bars, { fromSec: FROM_SEC, toSec: lastTenClose });
const firstFull10m = rows.find((r) => r.warm["10m"] >= 260)?.t;
const combos = [];
for (const c of CANDIDATES) for (const bs of Object.values(BAND_SETS)) {
  const series = gearSeries(rows, c, bs);
  combos.push({ id: `${c.id}:${bs.id}`, cand: c, bands: bs, series, shifts: gearShifts(series) });
}

// ---------- events ----------
const fmtAz = (sec) => { const d = new Date((sec - 7 * 3600) * 1000).toISOString(); return `${d.slice(5, 10)} ${d.slice(11, 16)}`; };
const journal = raw("journal.json");
const notExec = raw("notexec.json");
const trades = [];
for (const t of journal.trades || []) {
  if (t.strategyId !== STRATEGY1 || t.accountMode !== "PAPER") continue;
  const entrySec = Math.floor(Date.parse(t.entry?.time) / 1000);
  if (entrySec < FROM_SEC) continue;
  const legs = (t.events || []).filter((e) => Number(e.qtyClosed) > 0 && Number.isFinite(Number(e.price)))
    .map((e) => ({ qty: Number(e.qtyClosed), exitPrice: Number(e.price), exitSec: Math.floor(Date.parse(e.ts) / 1000), reason: e.exitReason || e.eventType }));
  const bad = KNOWN_BAD_FILL.has(t.tradeId);
  trades.push({ key: t.tradeId, src: bad ? "PAPER (bad fill)" : "PAPER", badFill: bad, direction: t.direction, entrySec, fillPrice: Number(t.entry.price), legs,
    journalResult: t.result, journalPts: Number(t.summary?.realizedPoints), open: t.status !== "CLOSED" });
}
for (const t of notExec.trades || []) {
  if (t.strategyId !== STRATEGY1) continue;
  const entrySec = Math.floor(Date.parse(t.entryTime) / 1000);
  const legs = (t.legs || []).map((l) => ({ qty: Number(l.contracts), exitPrice: Number(l.exitPrice), exitSec: Math.floor(Date.parse(l.exitTime) / 1000), reason: l.exitReason }));
  trades.push({ key: t.tradeId, src: "Tracked (Engine 8 error)", direction: t.direction, entrySec, fillPrice: Number(t.entryPrice), legs,
    journalResult: legs.reduce((a, l) => a + (t.direction === "SHORT" ? -1 : 1) * (l.exitPrice - Number(t.entryPrice)) * l.qty, 0) > 0 ? "WIN" : "LOSS",
    journalPts: legs.reduce((a, l) => a + (t.direction === "SHORT" ? -1 : 1) * (l.exitPrice - Number(t.entryPrice)) * l.qty, 0) });
}
trades.sort((a, b) => a.entrySec - b.entrySec);
for (const t of trades) {
  // Bad fills: the market price at entry (last completed fine bar) replaces the recorded fill for price outcomes.
  t.entryPrice = t.badFill ? mkt1m(t.entrySec) : t.fillPrice;
  t.finalExitSec = t.open ? NOW : Math.max(...t.legs.map((l) => l.exitSec));
  t.outcome = favourFirst({ direction: t.direction, entryPrice: t.entryPrice, bars: fine, entrySec: t.entrySec });
  t.exc = excursion({ direction: t.direction, bars: fine, fromSec: t.entrySec, toSec: t.finalExitSec });
  t.giveback = givebackTime({ direction: t.direction, entryPrice: t.entryPrice, bars: fine, fromSec: t.entrySec, toSec: t.finalExitSec, pts: 15 });
  t.kind = "TRADE";
  t.session = sessionOf(t.entrySec);
}

// Replay calls
const checks = [];
const cdir = path.join(CACHE, "checks");
for (const f of fs.readdirSync(cdir).filter((x) => x.endsWith(".jsonl")).sort()) {
  const m = new Map();
  for (const line of fs.readFileSync(path.join(cdir, f), "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); const old = m.get(r.hhmm); if (!old || old.missing || old.farFromZones) m.set(r.hhmm, r); } catch { /* torn */ }
  }
  for (const r of m.values()) {
    const sec = r.utc ? Math.floor(Date.parse(r.utc) / 1000) : Date.parse(`${r.date}T${r.hhmm.slice(0, 2)}:${r.hhmm.slice(2)}:00Z`) / 1000 + 7 * 3600;
    checks.push({ ...r, sec });
  }
}
checks.sort((a, b) => a.sec - b.sec);
const checkRange = checks.length ? [checks[0].sec, checks[checks.length - 1].sec] : [null, null];
const farLeft = checks.filter((c) => c.farFromZones).length;
const calls = findHeldCalls(checks.filter((c) => c.sec >= CALLS_FROM_SEC)).map((c) => {
  const traded = trades.some((t) => t.direction === c.direction && t.entrySec >= c.sec - 30 * 60 && t.entrySec <= c.sec + 90 * 60);
  return { key: `CALL-${fmtAz(c.sec)}-${c.direction}`, kind: "CALL", engine: c.engine, direction: c.direction, entrySec: c.sec, entryPrice: c.price, traded,
    outcome: favourFirst({ direction: c.direction, entryPrice: c.price, bars: fine, entrySec: c.sec + 1 }), session: sessionOf(c.sec) };
});

const winOf = (e) => (e.outcome === "GOOD" ? true : e.outcome === "BAD" ? false : null);
for (const e of [...trades, ...calls]) e.win = winOf(e);
const events = [...trades, ...calls].filter((e) => e.entrySec <= lastTenClose);

// ---------- scoring ----------
const pct = (a, n) => (n ? `${Math.round((100 * a) / n)}%` : "-");
const f1 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? "-" : (Math.round(x * 10) / 10).toString());
const results = combos.map((c) => ({
  ...c,
  all: scoreCandidate({ series: c.series, shifts: c.shifts, events, priceAt }),
  day: scoreCandidate({ series: c.series, shifts: c.shifts, events, priceAt, sessionFilter: "DAY" }),
  night: scoreCandidate({ series: c.series, shifts: c.shifts, events, priceAt, sessionFilter: "OVERNIGHT" }),
  real: scoreCandidate({ series: c.series, shifts: c.shifts, events: events.filter((e) => e.kind === "TRADE"), priceAt }),
  callsOnly: scoreCandidate({ series: c.series, shifts: c.shifts, events: events.filter((e) => e.kind === "CALL"), priceAt }),
  whip: whipsawStats(c.series.filter((p) => p.t >= (firstFull10m || 0)), c.shifts.filter((s) => s.t >= (firstFull10m || 0))),
}));

const L = [];
const P = (s = "") => L.push(s);
const nTr = trades.length;
const nGood = events.filter((e) => e.outcome === "GOOD").length;
P(`Data as of ${new Date(lastTenClose * 1000).toISOString().slice(0, 16)}Z (last completed 10m bar). Lights REBUILT from completed bars only.`);
P(`Light grid: every 10m close from ${fmtAz(rows[0].t)} AZ; the 10m light has its full 260 bars from ${fmtAz(firstFull10m)} AZ (60-259 bars before that, as the live meter allows).`);
P(`Excursions: 1m bars from ${fmtAz(fineStart["1m"])} AZ, 5m from ${fmtAz(fineStart["5m"])} AZ, 10m before.`);
P(`Events: ${nTr} real trades (${trades.filter((t) => t.src.startsWith("PAPER")).length} PAPER, ${trades.filter((t) => t.src.startsWith("Tracked")).length} tracked), ${calls.length} Engine 3 held calls (${calls.filter((c) => c.traded).length} traded, ${calls.filter((c) => !c.traded).length} missed). Good (20 in favour before 20 against): ${nGood}. Replay checks ${checks.length} (${fmtAz(checkRange[0])} to ${fmtAz(checkRange[1])} AZ; ${farLeft} without an Engine 3 read).`);
P("");

P("### Summary (all sessions)");
P("");
P("| Gear | Bands | Good entries: shifted in favour within 60 min | Median min since favour shift | Win% if favour shift in last 60 min / if not | Win% WITH gear | Win% AGAINST gear | Givebacks warned (shift before -15) | Exit pts: live | Exit pts: + first shift against | Exit pts: + gear on wrong side | Shifts / session (day / night) | Reversed in 30 min |");
P("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of results) {
  const a = r.all;
  P(`| ${r.cand.id} ${r.cand.label} | ${r.bands.id} | ${a.entry.within60}/${a.entry.good} (${pct(a.entry.within60, a.entry.good)}) | ${f1(a.entry.medianMin)} | ${pct(a.recent.YES.win, a.recent.YES.n)} (${a.recent.YES.n}) / ${pct(a.recent.NO.win, a.recent.NO.n)} (${a.recent.NO.n}) | ${pct(a.relation.WITH.win, a.relation.WITH.n)} (${a.relation.WITH.win}/${a.relation.WITH.n}) | ${pct(a.relation.AGAINST.win, a.relation.AGAINST.n)} (${a.relation.AGAINST.win}/${a.relation.AGAINST.n}) | ${a.exit.warnedBefore}/${a.exit.givebacks} | ${f1(a.exit.livePts)} | ${f1(a.exit.firstShiftPts)} | ${f1(a.exit.againstStatePts)} | ${f1(r.whip.DAY.perSession)} / ${f1(r.whip.OVERNIGHT.perSession)} | ${pct(r.whip.ALL.reversed30, r.whip.ALL.shifts)} (${r.whip.ALL.reversed30}/${r.whip.ALL.shifts}) |`);
}
P("");
P("Exit pts = points x contracts on the real trades (sum). \"+ first shift against\" / \"+ gear on wrong side\": contracts still open when the signal fires exit at that 10m close; contracts already closed keep their live exit. NEUTRAL entries are not in either win column.");
P("");

P("### With / against split by side (all events)");
P("");
P("The bands are not symmetric (R is anything under 50; a bullish gear needs 62+), so a SHORT is rarely AGAINST and a LONG rarely WITH. Read the win columns per side.");
P("");
P("| Gear | Bands | LONG W / N / A (wins/n) | SHORT W / N / A (wins/n) |");
P("|---|---|---|---|");
for (const r of results) {
  const side = (d) => ["WITH", "NEUTRAL", "AGAINST"].map((k) => {
    const es = events.filter((e) => e.direction === d && e.win !== null && (() => { const i = idxAt(r.series, e.entrySec); return i >= 0 && gearRelation(r.series[i].gear, d) === k; })());
    return `${es.filter((e) => e.win).length}/${es.length}`;
  }).join(" / ");
  P(`| ${r.cand.id} | ${r.bands.id} | ${side("LONG")} | ${side("SHORT")} |`);
}
P("");

P("### Real trades only vs Engine 3 calls only");
P("");
P("Win = 20 pts in favour before 20 against. W/N/A = gear WITH / NEUTRAL / AGAINST the trade at entry.");
P("");
P("| Gear | Bands | Real trades W / N / A (wins/n) | Real: favour shift in last 60 min (wins/n) / not | Calls W / N / A (wins/n) | Calls: favour shift in last 60 min (wins/n) / not |");
P("|---|---|---|---|---|---|");
const wna = (a) => ["WITH", "NEUTRAL", "AGAINST"].map((k) => `${a.relation[k].win}/${a.relation[k].n}`).join(" / ");
const rec = (a) => `${a.recent.YES.win}/${a.recent.YES.n} / ${a.recent.NO.win}/${a.recent.NO.n}`;
for (const r of results) P(`| ${r.cand.id} | ${r.bands.id} | ${wna(r.real)} | ${rec(r.real)} | ${wna(r.callsOnly)} | ${rec(r.callsOnly)} |`);
P("");

for (const [title, key] of [["Day session (06:30-13:00 AZ)", "day"], ["Overnight", "night"]]) {
  P(`### ${title}`);
  P("");
  P("| Gear | Bands | Good entries: favour shift within 60 min | Median min | Win% WITH | Win% NEUTRAL | Win% AGAINST | Exit pts live / first shift / wrong side | Shifts per session | Reversed in 30 min |");
  P("|---|---|---|---|---|---|---|---|---|---|");
  for (const r of results) {
    const a = r[key];
    const w = key === "day" ? r.whip.DAY : r.whip.OVERNIGHT;
    P(`| ${r.cand.id} | ${r.bands.id} | ${a.entry.within60}/${a.entry.good} | ${f1(a.entry.medianMin)} | ${pct(a.relation.WITH.win, a.relation.WITH.n)} (${a.relation.WITH.win}/${a.relation.WITH.n}) | ${pct(a.relation.NEUTRAL.win, a.relation.NEUTRAL.n)} (${a.relation.NEUTRAL.win}/${a.relation.NEUTRAL.n}) | ${pct(a.relation.AGAINST.win, a.relation.AGAINST.n)} (${a.relation.AGAINST.win}/${a.relation.AGAINST.n}) | ${f1(a.exit.livePts)} / ${f1(a.exit.firstShiftPts)} / ${f1(a.exit.againstStatePts)} | ${f1(w.perSession)} (${w.shifts} in ${w.sessions}) | ${pct(w.reversed30, w.shifts)} |`);
  }
  P("");
}

// ---------- line by line ----------
const pick = BEST ? results.find((r) => r.id === BEST) : null;
const master = results.find((r) => r.id === "MASTER:A");
const gAt = (r, sec) => { const i = idxAt(r.series, sec); return i < 0 ? "-" : `${gearName(r.series[i].gear)} (${f1(r.series[i].score)})`; };
const show = [master, pick].filter(Boolean);
P(`### Real trades line by line (master gear vs ${pick ? `${pick.cand.id} ${pick.cand.label}, bands ${pick.bands.id}` : "-"})`);
P("");
P("Gear at a time = the gear after the last completed 10m bar at or before that time. AZ times.");
P("");
P(`| Trade | Side | Entry (AZ) | Entry px | 20/20 outcome | Best / worst px | Gave back 15+ | ${show.map((r) => `${r.cand.id} at entry`).join(" | ")} | ${pick ? `${pick.cand.id} min since favour shift` : ""} | Exits (AZ, px, reason) | ${show.map((r) => `${r.cand.id} at exits`).join(" | ")} | ${pick ? `${pick.cand.id} first shift against` : ""} |`);
P(`|${"---|".repeat(9 + show.length * 2)}`);
for (const t of trades) {
  const exits = t.legs.map((l) => `${fmtAz(l.exitSec)} ${l.exitPrice} x${l.qty} ${l.reason}`).join("; ");
  const atExits = (r) => [...new Set(t.legs.map((l) => l.exitSec))].map((s) => gAt(r, s)).join("; ");
  const sh = pick ? pick.shifts.find((s) => s.t > t.entrySec && s.t <= t.finalExitSec && s.dir === (t.direction === "SHORT" ? 1 : -1)) : null;
  const ms = pick ? minutesSinceFavourShift(pick.shifts, t.entrySec, t.direction) : null;
  P(`| ${t.src} | ${t.direction} | ${fmtAz(t.entrySec)} | ${t.entryPrice}${t.badFill ? ` (fill ${t.fillPrice})` : ""} | ${t.outcome} | ${t.exc.best} / ${t.exc.worst} | ${t.giveback ? `yes (${fmtAz(t.giveback.t)})` : "no"} | ${show.map((r) => gAt(r, t.entrySec)).join(" | ")} | ${f1(ms)} | ${exits} | ${show.map(atExits).join(" | ")} | ${sh ? `${fmtAz(sh.t)} ${gearName(sh.from)}->${gearName(sh.to)} @ ${priceAt(sh.t)}` : "none before exit"} |`);
}
P("");
if (pick) {
  // Counts only (no per-call prices): Engine 3 held calls by group, outcome and the picked gear's relation at the call.
  P(`### Engine 3 held calls: counts (${pick.cand.id} ${pick.bands.id} vs master at the call)`);
  P("");
  P("| Group | Calls | Good / bad / open | Master W / N / A | " + pick.cand.id + " W / N / A | " + pick.cand.id + " favour shift in last 60 min |");
  P("|---|---|---|---|---|---|");
  const rel = (r, c) => { const i = idxAt(r.series, c.entrySec); return i >= 0 ? gearRelation(r.series[i].gear, c.direction) : null; };
  const groups = [
    ["All", calls], ["Traded", calls.filter((c) => c.traded)], ["Missed", calls.filter((c) => !c.traded)],
    ["v7 (incl. v5+v7)", calls.filter((c) => c.engine.includes("v7"))], ["v5 only", calls.filter((c) => c.engine === "v5")],
    ["LONG", calls.filter((c) => c.direction === "LONG")], ["SHORT", calls.filter((c) => c.direction === "SHORT")],
    ["Day", calls.filter((c) => c.session === "DAY")], ["Overnight", calls.filter((c) => c.session === "OVERNIGHT")],
  ];
  for (const [name, cs] of groups) {
    const cnt = (k) => cs.filter((c) => c.outcome === k).length;
    const wna2 = (r) => ["WITH", "NEUTRAL", "AGAINST"].map((k) => cs.filter((c) => rel(r, c) === k).length).join(" / ");
    const rs = cs.filter((c) => { const m = minutesSinceFavourShift(pick.shifts, c.entrySec, c.direction); return m !== null && m <= 60; }).length;
    P(`| ${name} | ${cs.length} | ${cnt("GOOD")} / ${cnt("BAD")} / ${cnt("OPEN")} | ${wna2(master)} | ${wna2(pick)} | ${rs} |`);
  }
  P("");
}

const md = L.join("\n");
if (OUT) fs.writeFileSync(OUT, md);
else console.log(md);
