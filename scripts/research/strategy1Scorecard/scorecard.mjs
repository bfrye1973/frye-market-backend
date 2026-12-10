#!/usr/bin/env node
// Strategy 1 PAPER scorecard (owner Dec 9 2026: game plan to win 70-80% of trades; step 1 = measure it properly).
// Research only: reads the Engine 10 trade journal, never changes trading behaviour.
//
// Usage:
//   node scripts/research/strategy1Scorecard/scorecard.mjs [--journal file.json] [--out docs/strategy1/SCORECARD.md]
// Without --journal it fetches GET /api/v1/trade-journal?limit=500 from the LIVE backend (read-only).
//
// Grading (per trade, closed trades only):
//   WIN  realized points > +1 · LOSS  realized points < -1 · BE  in between (breakeven / scratch)
//   Win rate = W / (W + L). "Not a loss" rate = (W + BE) / all.
//   Points/trade = all realized points / trades (the number that actually pays: win% x avg win - loss% x avg loss).
// Counted trades start at COUNT_FROM: trades before it were filled at the planned midline by the old fill bug
// (Engine 3 handoff Dec 8: "Earlier Nov 30-Dec 2 'wins' were the old midline-fill bug"), so they are listed, not counted.
import fs from "node:fs";

const COUNT_FROM = "2026-12-04T00:00:00Z";
const STRATEGY = "intraday_scalp@10m";
const BACKEND = "https://frye-market-backend-1.onrender.com";
const WIN_PTS = 1, LOSS_PTS = -1, DPP = 5;

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const outPath = arg("--out") ?? "docs/strategy1/SCORECARD.md";

async function loadJournal() {
  const f = arg("--journal");
  if (f) return JSON.parse(fs.readFileSync(f, "utf8"));
  const r = await fetch(`${BACKEND}/api/v1/trade-journal?limit=500`);
  if (!r.ok) throw new Error(`trade-journal HTTP ${r.status}`);
  return r.json();
}

const az = (iso) => iso ? new Date(Date.parse(iso) - 7 * 3600e3).toISOString().slice(0, 16).replace("T", " ") : "";
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "—");

function row(t) {
  const ctx = t.setup?.confluence?.context ?? {};
  const v7 = ctx.reaction?.engine3V7 ?? {};
  const e4 = ctx.volume?.engine4V8 ?? {};
  const me = t.entry?.marketEntry ?? null;
  const pts = t.summary?.realizedPoints;
  const exits = (t.events ?? []).filter((e) => e.eventType !== "ENTRY_FILLED" && e.eventType !== "TRADE_CLOSED");
  const ownerAdjusted = exits.some((e) => (e.exitReason ?? e.stopReason) === "OWNER_ADJUSTMENT");
  const stop = t.openingPlan?.officialStopPrice;
  const fill = t.entry?.price;
  const risk = me?.stopDistancePointsFromFill ?? (Number.isFinite(stop) && Number.isFinite(fill) ? Math.abs(fill - stop) : null);
  const closed = t.status === "CLOSED" && Number.isFinite(pts);
  const outcome = !closed ? "OPEN" : pts > WIN_PTS ? "WIN" : pts < LOSS_PTS ? "LOSS" : "BE";
  return {
    opened: t.entry?.time, dir: t.direction, fill, stop, risk: r2(risk), contracts: t.qty?.originalQty ?? t.entry?.qty,
    grade: v7.grade ?? "—", path: v7.path ?? "—", setup: v7.subtype ?? "—", e4: e4.side ?? "—",
    pts: closed ? pts : null, dollars: closed ? t.summary?.realizedPnL ?? pts * DPP : null, outcome,
    exits: exits.map((e) => `${e.eventType.replace("_EXIT", "")}:${e.exitReason ?? e.stopReason}`).join(", "),
    ownerAdjusted, counted: Date.parse(t.entry?.time) >= Date.parse(COUNT_FROM), id: t.tradeId,
  };
}

function stats(rows) {
  const c = rows.filter((r) => r.outcome !== "OPEN");
  const W = c.filter((r) => r.outcome === "WIN"), L = c.filter((r) => r.outcome === "LOSS"), B = c.filter((r) => r.outcome === "BE");
  const sum = (a) => a.reduce((s, r) => s + r.pts, 0);
  return {
    n: c.length, w: W.length, l: L.length, be: B.length,
    winRate: pct(W.length, W.length + L.length), notLoss: pct(W.length + B.length, c.length),
    avgWin: W.length ? r2(sum(W) / W.length) : null, avgLoss: L.length ? r2(sum(L) / L.length) : null,
    ptsPerTrade: c.length ? r2(sum(c) / c.length) : null, totalPts: r2(sum(c)), totalUsd: r2(c.reduce((s, r) => s + (r.dollars ?? 0), 0)),
  };
}

function group(rows, key) {
  const m = new Map();
  for (const r of rows) m.set(r[key], [...(m.get(r[key]) ?? []), r]);
  return [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

const statLine = (k, s) => `| ${k} | ${s.n} | ${s.w}-${s.l}-${s.be} | ${s.winRate} | ${s.notLoss} | ${s.avgWin ?? "—"} | ${s.avgLoss ?? "—"} | ${s.ptsPerTrade ?? "—"} | ${s.totalPts ?? "—"} |`;
const statHead = "| | Trades | W-L-BE | Win rate | Not a loss | Avg win | Avg loss | Pts/trade | Total pts |\n|---|---|---|---|---|---|---|---|---|";

const j = await loadJournal();
const rows = (j.trades ?? j).filter((t) => t.strategyId === STRATEGY && t.accountMode !== "REAL").map(row)
  .sort((a, b) => Date.parse(a.opened) - Date.parse(b.opened));
const counted = rows.filter((r) => r.counted);
const s = stats(counted);
const open = rows.filter((r) => r.outcome === "OPEN");

const md = [
  "# Strategy 1 PAPER scorecard",
  "",
  `Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")}Z by \`scripts/research/strategy1Scorecard/scorecard.mjs\` from the Engine 10 trade journal. Research only.`,
  "",
  `**Goal (owner, Dec 9 2026):** win 70–80% of trades. Win = more than +1 pt, loss = worse than −1 pt, breakeven in between. Counted from ${COUNT_FROM.slice(0, 10)} (earlier fills were the old midline-fill bug). About 30 counted trades are needed before the rate means much.`,
  "",
  "## Overall",
  "",
  statHead,
  statLine("All counted", s),
  ...group(counted, "dir").map(([k, g]) => statLine(k, stats(g))),
  "",
  `Open now: ${open.length ? open.map((r) => `${r.dir} ${r.contracts} @ ${r.fill} (stop ${r.stop}, risk ${r.risk}) since ${az(r.opened)} AZ`).join("; ") : "none"}.`,
  "",
  "## By Engine 3 grade",
  "",
  statHead,
  ...group(counted, "grade").map(([k, g]) => statLine(k, stats(g))),
  "",
  "## By Engine 3 setup",
  "",
  statHead,
  ...group(counted, "setup").map(([k, g]) => statLine(k, stats(g))),
  "",
  "## By risk at entry (entry to stop)",
  "",
  statHead,
  ...group(counted.map((r) => ({ ...r, band: r.risk == null ? "—" : r.risk <= 40 ? "≤ 40" : "> 40" })), "band").map(([k, g]) => statLine(k, stats(g))),
  "",
  "## Every trade",
  "",
  "| Opened (AZ) | Dir | Fill | Stop | Risk | Grade | Setup | Engine 4 | Outcome | Pts | $ | Exits | Counted |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${az(r.opened)} | ${r.dir} | ${r.fill} | ${r.stop} | ${r.risk ?? "—"} | ${r.grade} | ${r.setup} | ${r.e4} | ${r.outcome} | ${r.pts ?? "—"} | ${r.dollars ?? "—"} | ${r.exits}${r.ownerAdjusted ? " (owner)" : ""} | ${r.counted ? "yes" : "no (fill bug)"} |`),
  "",
  "Notes: \"(owner)\" = Brian closed part of the trade by hand. Points are summed over all contracts (3 MES = $5/pt each).",
  "",
].join("\n");

fs.mkdirSync(outPath.split("/").slice(0, -1).join("/") || ".", { recursive: true });
fs.writeFileSync(outPath, md);
console.log(`wrote ${outPath}: ${s.n} counted closed trades, ${s.w}-${s.l}-${s.be}, win rate ${s.winRate}, pts/trade ${s.ptsPerTrade}`);
