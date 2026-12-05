// Engine 1 Zone Finder chart indicator — server-side job (runs as a low-priority child process; SHADOW only).
//   node services/core/logic/engine1Zones/job.mjs --current            refresh current.json (closed 1h bars)
//   node services/core/logic/engine1Zones/job.mjs --replay [--force]   build the 71 monthly replay surveys once
// Inputs (all already on the server, no new access path, no new cost):
//   - Engine 11 history v2 1h pages on the persistent disk (UNADJUSTED, hash-checked against the catalog).
//   - Roll offsets from the Engine 11 Massive receipts already on the disk (5m, last bar both contracts traded).
//   - Live ES 1h bars from this server's own /api/v1/futures/ohlc (the LIVE chart's source) for bars after the pages.
// Output: DERIVED LEVELS ONLY (no bars) under ENGINE1_ZONES_ROOT (default /var/data/replay/engine1/zones).
// Never writes the owner zones file or the registry. Never touches a trading engine.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setPriority } from "node:os";
import { FOLDER, parseBody } from "../engine11/historyV2/build.js";
import { planRequests, requestUrl, receiptPath } from "../engine11/historyV2/acquire.js";
import { contract, contractRange, switchOutMs, nextContract } from "../engine11/historyV2/contracts.js";
import { ENGINE11_V2_PINS } from "../engine11/historyV2/pins.js";
import { ENGINE1_ZONES_SCHEMA, adjustSeries, monthStarts, surveyCurrent, surveyMonth, shortTicker, rollOffsetFromBars } from "./zonesCore.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../../..");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const DAY = 86400000;

export const DEFAULT_OUT = "/var/data/replay/engine1/zones";
export const REPLAY_FROM = "2021-01";
export const REPLAY_TO = "2026-11";

/** Code identity: replay is rebuilt when the Surveyor / rules / this module change. */
export async function surveyorVersion() {
  const files = ["scripts/research/engine1Surveyor/surveyor.core.js", "scripts/research/engine1Surveyor/engine1Rules.js", "services/core/logic/engine1Zones/zonesCore.js"];
  const h = createHash("sha256");
  for (const f of files) h.update(await readFile(path.join(repo, f)));
  return "surveyor:" + h.digest("hex").slice(0, 16);
}

async function writeJsonAtomic(file, obj) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file + ".tmp", JSON.stringify(obj));
  await rename(file + ".tmp", file);
}

/** Engine 11 v2 1h pages -> unadjusted rows ascending. Page hashes are checked against the catalog. */
export async function loadHistory1h(engine11Root) {
  const dir = path.join(engine11Root, "pages", FOLDER);
  const catalog = JSON.parse(await readFile(path.join(dir, FOLDER + "-catalog.json"), "utf8"));
  if (catalog.datasetVersion !== ENGINE11_V2_PINS.datasetVersion) throw Error("ENGINE11_DATASET_MISMATCH");
  const rows = [];
  for (const entry of catalog.frames?.["1h"]?.pages || []) {
    if (!/^[a-zA-Z0-9_-]+\.json$/.test(entry.name)) throw Error("ENGINE11_PAGE_NAME");
    const bytes = await readFile(path.join(dir, entry.name));
    if (sha(bytes) !== entry.sha256) throw Error("ENGINE11_PAGE_HASH");
    for (const r of JSON.parse(bytes).rows) {
      rows.push({ time: Date.parse(r.timestampUtc) / 1000, open: r.prices.open, high: r.prices.high, low: r.prices.low, close: r.prices.close, volume: r.volume, contract: r.sourceContract, session: r.sourceSessionLabel || null });
    }
  }
  rows.sort((a, b) => a.time - b.time);
  return { rows, datasetVersion: catalog.datasetVersion, asOf: catalog.asOf };
}

/** 5m bars of one contract in [fromMs, toMs) from the receipts already on disk (no network). */
async function receiptBars(receiptsRoot, full, fromMs, toMs) {
  const out = [];
  const ticker = contract(full).ticker;
  for (const item of planRequests(full, { asOfMs: Date.parse(ENGINE11_V2_PINS.asOf) }).filter((x) => x.resolution === "5min" && x.toMs > fromMs && x.fromMs < toMs)) {
    let url = requestUrl(item), guard = 0;
    while (url && ++guard <= 40) {
      let receipt;
      try { receipt = JSON.parse(await readFile(receiptPath(receiptsRoot, full, "5min", url), "utf8")); } catch { return null; }
      const bytes = Buffer.from(receipt.bodyBase64, "base64");
      if (sha(bytes) !== receipt.bodySha256 || receipt.request !== url) return null;
      for (const p of parseBody(bytes).results || []) {
        if (p.ticker && p.ticker !== ticker) continue;
        const ms = Number(BigInt(p.window_start) / 1000000n);
        if (ms >= fromMs && ms < toMs && Number.isFinite(p.close)) out.push({ timeMs: ms, close: p.close });
      }
      url = receipt.nextUrl ?? null;
    }
  }
  return out;
}

/** Roll offsets { toContract: offset|null } for every roll inside the history, from the disk receipts. */
export async function rollOffsets(engine11Root, order) {
  const receiptsRoot = path.join(engine11Root, "receipts");
  const offsets = {}, detail = [];
  for (let i = 1; i < order.length; i++) {
    const oldC = order[i - 1], newC = order[i];
    const S = switchOutMs(oldC);
    const a = await receiptBars(receiptsRoot, oldC, S - 4 * DAY, S);
    const b = await receiptBars(receiptsRoot, newC, S - 4 * DAY, S);
    const r = a && b ? rollOffsetFromBars(a, b, S) : null;
    offsets[newC] = r ? r.offset : null;
    detail.push({ from: oldC, to: newC, offset: r ? r.offset : null, atUtc: r ? r.atUtc : null });
  }
  return { offsets, detail };
}

/** Live ES 1h bars from this server's chart endpoint (same source as the LIVE chart). Fails soft. */
export async function fetchLive1h(port, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/api/v1/futures/ohlc?symbol=ES&timeframe=1h&limit=5000&debug=1`, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) return { bars: [], error: "LIVE_HTTP_" + res.status };
    const j = await res.json();
    const m = /^ES([HMUZ])(\d)$/.exec(String(j.resolvedSymbol || ""));
    if (!m || !Array.isArray(j.bars)) return { bars: [], error: "LIVE_NO_CONTRACT" };
    // ESZ6 -> ESZ2026: the decade nearest now.
    const y = new Date().getUTCFullYear();
    let year = Math.floor(y / 10) * 10 + Number(m[2]);
    if (year < y - 1) year += 10;
    const full = `ES${m[1]}${year}`;
    return { contract: full, bars: j.bars.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, contract: full })) };
  } catch (e) { return { bars: [], error: "LIVE_UNAVAILABLE" }; }
}

/**
 * History + live merged (live bars after the last history bar). When the live contract is the next contract
 * after the history's last one (after a roll), its offset = live close - history close on the last common 1h bar
 * before the switch (the history may end a few days before the roll: small carry drift, reported in `liveOffset`).
 * Any other gap leaves the older bars without an offset: they are dropped, never mixed unadjusted.
 */
export function mergeLive(rows, live, offsets) {
  if (!live?.bars?.length || !rows.length) return { rows, liveOffset: null };
  const last = rows[rows.length - 1];
  const after = live.bars.filter((b) => b.time > last.time).sort((a, b) => a.time - b.time).map((b) => ({ ...b, contract: live.contract }));
  let liveOffset = null;
  if (live.contract !== last.contract) {
    if (nextContract(last.contract) === live.contract) {
      const r = rollOffsetFromBars(rows.filter((x) => x.contract === last.contract).map((x) => ({ timeMs: x.time * 1000, close: x.close })),
        live.bars.map((x) => ({ timeMs: x.time * 1000, close: x.close })), switchOutMs(last.contract));
      offsets[live.contract] = r ? r.offset : null;
      liveOffset = r ? { from: last.contract, to: live.contract, ...r, method: "LAST_COMMON_1H_BAR" } : null;
    } else {
      for (let c = nextContract(last.contract); ; c = nextContract(c)) { offsets[c] = null; if (c === live.contract || contract(c).year > contract(live.contract).year + 1) break; }
    }
  }
  return { rows: [...rows, ...after], liveOffset };
}

async function loadAll({ engine11Root, port, fetchImpl }) {
  const hist = await loadHistory1h(engine11Root);
  const order0 = contractRange(hist.rows[0].contract, hist.rows[hist.rows.length - 1].contract);
  const { offsets, detail } = await rollOffsets(engine11Root, order0);
  const live = port ? await fetchLive1h(port, fetchImpl) : { bars: [], error: "LIVE_NOT_CONFIGURED" };
  const { rows, liveOffset } = mergeLive(hist.rows, live, offsets);
  const order = contractRange(rows[0].contract, rows[rows.length - 1].contract);
  const adj = adjustSeries(rows, offsets, order);
  return { hist, live, adj, rollDetail: detail, liveOffset };
}

function datasetId(hist, version) { return `${hist.datasetVersion}|${version}`; }

export async function runCurrent({ engine11Root, outRoot, port, nowMs = Date.now(), fetchImpl, registryFile = path.join(repo, "services/core/data/engine1-zone-registry.json") }) {
  const version = await surveyorVersion();
  const { hist, live, adj, liveOffset } = await loadAll({ engine11Root, port, fetchImpl });
  let registry = null;
  try { registry = JSON.parse(await readFile(registryFile, "utf8")); } catch {}
  const basis = shortTicker(adj.reference);
  const { survey, record } = surveyCurrent(adj.bars, { nowSec: Math.floor(nowMs / 1000), basis, registry });
  const lastBar = survey.lastBar ? new Date((survey.lastBar + 3600) * 1000).toISOString() : null;
  const doc = { schema: ENGINE1_ZONES_SCHEMA, kind: "CURRENT", shadow: true, asOf: new Date(nowMs).toISOString(), lastClosedBarEnd: lastBar,
    basis, datasetId: datasetId(hist, version), live: live.error ? { ok: false, reason: live.error } : { ok: true, contract: shortTicker(live.contract), rollOffset: liveOffset },
    droppedBarsUnknownOffset: adj.dropped, missingRolls: adj.missingRolls, ...record,
    note: "Engine 1 Surveyor proposals (SHADOW). Derived levels only; owner zones are unchanged. Confirmation/research only." };
  await writeJsonAtomic(path.join(outRoot, "current.json"), doc);
  return doc;
}

export async function runReplay({ engine11Root, outRoot, force = false, from = REPLAY_FROM, to = REPLAY_TO, log = () => {} }) {
  const version = await surveyorVersion();
  const indexFile = path.join(outRoot, "replay", "index.json");
  // History only (no live bars): every month up to 2026-11 is inside the pinned pages.
  const hist = await loadHistory1h(engine11Root);
  const id = datasetId(hist, version);
  if (!force) { try { const idx = JSON.parse(await readFile(indexFile, "utf8")); if (idx.datasetId === id && idx.complete) return { reused: true, ...idx }; } catch {} }
  const order = contractRange(hist.rows[0].contract, hist.rows[hist.rows.length - 1].contract);
  const { offsets, detail } = await rollOffsets(engine11Root, order);
  const adj = adjustSeries(hist.rows, offsets, order);
  const starts = monthStarts(adj.bars);
  const months = [];
  for (const m of [...starts.keys()].filter((k) => k >= from && k <= to)) {
    const t0 = Date.now();
    let r = null;
    try { r = surveyMonth(adj.bars, starts, m); } catch (e) { log(`${m} failed: ${e.message}`); }
    if (!r) { months.push({ month: m, available: false }); continue; }
    const doc = { schema: ENGINE1_ZONES_SCHEMA, kind: "REPLAY", shadow: true, month: m, surveyTime: new Date(r.T * 1000).toISOString(), contract: r.traded,
      priceBasis: "TRADED_CONTRACT_AT_SURVEY_TIME", offsetToCurrent: r.adj, currentBasis: shortTicker(adj.reference), datasetId: id, ...r.record,
      note: "Zones the Surveyor drew at the survey time from 1h bars closed before it (no lookahead), in that month's contract prices. Add offsetToCurrent to draw them on today's contract." };
    await writeJsonAtomic(path.join(outRoot, "replay", `${m}.json`), doc);
    months.push({ month: m, available: true, contract: r.traded, zones: r.record.zones.length });
    log(`${m} ${r.traded} zones=${r.record.zones.length} ${Date.now() - t0}ms`);
  }
  const idx = { schema: ENGINE1_ZONES_SCHEMA, kind: "REPLAY_INDEX", datasetId: id, generatedAt: new Date().toISOString(), complete: true, from, to,
    droppedBarsUnknownOffset: adj.dropped, missingRolls: adj.missingRolls, rollsWithOffset: detail.filter((d) => d.offset !== null).length, rolls: detail.length,
    months: months.map(({ month, available, contract: c, zones }) => ({ month, available, contract: c ?? null, zones: zones ?? 0 })) };
  await writeJsonAtomic(indexFile, idx);
  return idx;
}

export async function listReplayFiles(outRoot) {
  try { return (await readdir(path.join(outRoot, "replay"))).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort(); } catch { return []; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { setPriority(19); } catch {}
  const env = process.env, args = process.argv.slice(2);
  const opts = { engine11Root: (env.ENGINE11_HISTORY_ROOT || "/var/data/replay/engine11").replace(/\/+$/, ""), outRoot: env.ENGINE1_ZONES_ROOT || DEFAULT_OUT,
    port: env.ENGINE1_ZONES_PORT || env.PORT || null, force: args.includes("--force"), log: (s) => console.log("[engine1-zones]", s) };
  (async () => {
    if (args.includes("--replay")) { const r = await runReplay(opts); console.log("[engine1-zones] replay", r.reused ? "reused" : "built", (r.months || []).length, "months"); }
    if (args.includes("--current")) { const c = await runCurrent(opts); console.log("[engine1-zones] current", c.basis, "zones", c.zones.length, "live", c.live.ok ? "ok" : c.live.reason); }
  })().catch((e) => { console.error("[engine1-zones] failed", String(e?.message || e).slice(0, 200)); process.exitCode = 1; });
}
