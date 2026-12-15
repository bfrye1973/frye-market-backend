#!/usr/bin/env node
// Engine 4 shadow — replay over saved ES snapshots (research only; nothing is written to the repo).
// Runs the SAME code as the live cycle (buildInputs + evaluateShadow) on each saved snapshot, in order.
//
//   node scripts/engine4ShadowReplay.mjs --date 2026-12-11 --from 1130 --to 1310 [--step 5] [--cache /tmp/e4snaps] [--base https://...]
//
// Snapshots come from GET /api/v1/replay/es/snapshot?date=&time=&strategyId=intraday_scalp@10m (one request at a time,
// 2 s apart, cached on local disk). What the saved snapshots do NOT hold is UNKNOWN in the replay:
//   - cockpit market health (Engine 25 composite) -> the health + ES meter vote is UNKNOWN
//   - Engine 25 Volume Turn (first live readings Dec 15) and the Engine 29 summary (not built yet) -> no trigger from them
// So a replay GO can only come from v8; the replay shows when market control + map first agreed (earliest possible GO).

import fs from "node:fs";
import path from "node:path";
import { buildInputs, visitFromV8 } from "../logic/engine4/shadow/runEngine4Shadow.js";
import { evaluateShadow, zonePosition } from "../logic/engine4/shadow/rule.js";
import { readSubmicroCard } from "../logic/engine3/v7/sourceEngine22.js";

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const date = arg("date"), from = arg("from", "0000"), to = arg("to", "2359"), step = Number(arg("step", "5"));
const base = arg("base", "https://frye-market-backend-1.onrender.com");
const cache = arg("cache", "/tmp/e4-shadow-snaps");
if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) { console.error("--date YYYY-MM-DD required"); process.exit(2); }
fs.mkdirSync(cache, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(url).catch(() => null);
    if (r?.ok) return r.json();
    // 5xx / network: the server may be restarting after a deploy. Wait and retry, a few times only.
    if (attempt >= 5 || (r && r.status < 500)) throw new Error(`HTTP ${r?.status ?? "NETWORK"} ${url}`);
    await sleep(30_000);
  }
}

async function snapshot(time) {
  const file = path.join(cache, `${date}_${time}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  await sleep(2000); // gentle on the live server
  const j = await getJson(`${base}/api/v1/replay/es/snapshot?date=${date}&time=${time}&strategyId=intraday_scalp@10m`);
  fs.writeFileSync(file, JSON.stringify(j));
  return j;
}

/** Market numbers as far as a saved snapshot holds them (health is not saved -> UNKNOWN). */
export function marketFromSnapshot(snap) {
  const lane = snap?.engine29DownstreamContext?.lanes?.engine25Participation?.distribution ?? null;
  const ctx = snap?.engine25Context ?? snap?.strategies?.["intraday_scalp@10m"]?.engine25Context ?? null;
  const m = ctx?.marketInternals?.esMarketMeter ?? null;
  return {
    tactical1h: lane?.tactical1h ?? null,
    distributionScore: ctx?.marketHealth?.components?.distributionPressure?.score ?? null,
    health: null,
    meter: m ? { score: m.masterScore ?? null, asOf: m.updatedAtUtc ?? null } : null,
  };
}

const times = (await getJson(`${base}/api/v1/replay/es/times?date=${date}`)).times.filter((t) => t >= from && t <= to);
const picked = [];
for (const t of times) {
  const mins = Number(t.slice(0, 2)) * 60 + Number(t.slice(2));
  if (!picked.length || mins - picked[picked.length - 1].mins >= step) picked.push({ t, mins });
}

let memory = null;
const rows = [];
for (const { t } of picked) {
  const snap = await snapshot(t);
  const s = snap?.strategies?.["intraday_scalp@10m"];
  const v8 = s?.confluence?.context?.volume?.engine4V8 ?? null;
  const nowMs = Date.parse(v8?.evaluatedAt ?? "") || Date.parse(`${date}T${t.slice(0, 2)}:${t.slice(2)}:00-07:00`);
  const visit = visitFromV8(v8);
  const card = (() => { try { return readSubmicroCard({ engine22WaveStrategy: s?.engine22WaveStrategy ?? null, now: nowMs, bars10m: [] }); } catch { return null; } })();
  const inputs = buildInputs({ nowMs, v8, card, visitId: visit.id, zoneId: visit.zoneId, market: marketFromSnapshot(snap), volumeTurnBody: null,
    engine29: { unavailable: "NOT_IN_SAVED_SNAPSHOTS" } });
  const { record, nextState } = evaluateShadow({ nowMs, visit, price: v8?.price ?? snap?.currentPrice ?? null, inputs }, memory);
  memory = nextState;
  const pos = zonePosition(visit.zone, v8?.price ?? snap?.currentPrice);
  rows.push({
    time: t, price: pos.price, fromMid: pos.pointsFromMid, where: pos.where, visit: record.visitKey ? record.visitKey.slice(-13, -8) : "-", e26: visit.id ? visit.id.slice(-6) : "-",
    market: inputs.market.control, breadth: inputs.market.numbers.breadth1h.value, vol: inputs.market.numbers.stockVolume1h.value,
    meter: inputs.market.numbers.esMeter.value, map: inputs.map.status === "OK" ? inputs.map.side : `?${inputs.map.reason}`,
    v8: v8?.state ?? "-", shadow: record.read,
    marketAndMapAgree: ["BUYERS", "SELLERS"].includes(inputs.market.control) && !(inputs.map.status === "OK" && inputs.map.side !== inputs.market.control),
    events: record.events.map((e) => e.type).join(","),
  });
}
console.table(rows);
const firstAgree = rows.find((r) => r.visit !== "-" && r.marketAndMapAgree);
const firstV8 = rows.find((r) => r.visit !== "-" && r.v8.endsWith("_CONFIRMED"));
console.log(JSON.stringify({ date, earliestMarketAndMap: firstAgree ? { time: firstAgree.time, side: firstAgree.market, price: firstAgree.price, fromMid: firstAgree.fromMid } : null,
  firstV8Confirmed: firstV8 ? { time: firstV8.time, side: firstV8.v8, price: firstV8.price, fromMid: firstV8.fromMid } : null }, null, 1));
