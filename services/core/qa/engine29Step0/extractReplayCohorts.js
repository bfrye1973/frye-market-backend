// Engine 29 Step 0 (#792) — read-only Replay cohort extraction.
//
// Reads recorded engine29.downstreamContext.v1 objects (never recomputes them)
// and reports, per day, what Engine 29 actually published:
//   - coverage: receipts, first/last time, gaps > 10 min inside the ES Globex session
//   - Parent MOVE transitions (state, direction, reason)
//   - 10m live condition: state changes, direction flips per hour, NOT_MATERIAL share
//   - Squeeze v2 campaign transitions (incl. counter-to-Parent)
//   - liquidity / trap state transitions (with Engine 26 zone id)
//   - health: global dataDegraded share, degraded groups, per-lane degraded share
//
// Sources (read-only):
//   --receipts <dir>     Engine 29 receipt root (…/replay/engine29). Run where the
//                        disk is mounted (Render shell). Light: ~50 KB per receipt.
//   --es-replay <base>   ES Replay HTTP base (…/api/v1). Heavy: ~13 MB per snapshot,
//                        so pass --stride N (take every Nth snapshot time).
// Options: --from YYYY-MM-DD --to YYYY-MM-DD --stride N --out report.json
//
// Output holds Engine 29 labels and derived levels only, never raw bars. Keep
// reports out of public CI artifacts and issue comments (#792 Step 0 rule).
// Coverage is reported explicitly; missing days are labelled, never guessed.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isEsGlobexSessionOpen } from "../../logic/engine29/isEsGlobexSessionOpen.js";

const __filename = fileURLToPath(import.meta.url);
const MIN = 60 * 1000;
export const SCHEMA = "engine29.downstreamContext.v1";

const get = (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);

function transitions(rows, pick) {
  const out = [];
  let prev;
  for (const r of rows) {
    const v = pick(r.ctx);
    const key = JSON.stringify(v);
    if (key !== prev) {
      out.push({ at: r.ctx.timestamp, ...v });
      prev = key;
    }
  }
  return out;
}

function share(rows, test) {
  if (!rows.length) return null;
  return Math.round((rows.filter((r) => test(r.ctx)).length / rows.length) * 1000) / 1000;
}

export function extractCohorts(contexts = [], { sampleStride = 1 } = {}) {
  const sampled = Number(sampleStride) > 1;
  const rows = contexts
    .filter((c) => c && c.schema === SCHEMA && Number.isFinite(Date.parse(c.timestamp)))
    .map((ctx) => ({ ctx, ms: Date.parse(ctx.timestamp) }))
    .sort((a, b) => a.ms - b.ms);
  const rejected = contexts.length - rows.length;

  const byDay = new Map();
  for (const r of rows) {
    const day = r.ctx.timestamp.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(r);
  }

  const days = [];
  for (const [day, dayRows] of byDay) {
    const gaps = [];
    for (let i = 1; i < dayRows.length; i += 1) {
      const a = dayRows[i - 1].ms;
      const b = dayRows[i].ms;
      if (b - a > 10 * MIN && isEsGlobexSessionOpen(a + 5 * MIN).open) {
        gaps.push({ from: dayRows[i - 1].ctx.timestamp, to: dayRows[i].ctx.timestamp, minutes: Math.round((b - a) / MIN) });
      }
    }

    const parent = transitions(dayRows, (c) => ({
      state: get(c, "lanes.parentMove.state") ?? null,
      direction: get(c, "lanes.parentMove.direction") ?? null,
      reason: get(c, "lanes.parentMove.parent.reason") ?? null,
    })).filter((t, i, a) => i === 0 || t.state !== a[i - 1].state || t.direction !== a[i - 1].direction);

    const live = transitions(dayRows, (c) => ({
      state: get(c, "lanes.liveTenMinute.state") ?? null,
      direction: get(c, "lanes.liveTenMinute.direction") ?? null,
    }));
    let flips = 0;
    let lastDir = null;
    for (const t of live) {
      if ((t.direction === "UP" || t.direction === "DOWN") && lastDir && t.direction !== lastDir) flips += 1;
      if (t.direction === "UP" || t.direction === "DOWN") lastDir = t.direction;
    }
    const hours = dayRows.length > 1 ? (dayRows.at(-1).ms - dayRows[0].ms) / (60 * MIN) : 0;

    const squeeze = transitions(dayRows, (c) => ({
      state: get(c, "lanes.squeeze.campaign.state") ?? null,
      direction: get(c, "lanes.squeeze.campaign.direction") ?? null,
      counterToParent: get(c, "lanes.squeeze.campaign.counterToParent") ?? null,
    }));

    const trap = transitions(dayRows, (c) => ({
      liquidity: get(c, "lanes.liquidity.state") ?? null,
      trap: get(c, "lanes.trap.state") ?? null,
      side: get(c, "lanes.trap.side") ?? null,
      zoneId: c.engine26ZoneId ?? null,
    }));

    const degradedGroups = {};
    for (const r of dayRows) for (const g of r.ctx.degradedGroups || []) degradedGroups[g] = (degradedGroups[g] || 0) + 1;

    const laneNames = ["parentMove", "oneHour", "thirtyMinute", "liveTenMinute", "squeeze", "liquidity", "trap", "engine25Participation", "ratesDuration"];
    days.push({
      day,
      coverage: {
        receipts: dayRows.length,
        first: dayRows[0].ctx.timestamp,
        last: dayRows.at(-1).ctx.timestamp,
        // Sampled reads (ES Replay --stride > 1) cannot measure gaps or exact transition times.
        globexGapsOver10m: sampled ? null : gaps,
        status: sampled ? `SAMPLED_EVERY_${sampleStride}_SNAPSHOTS` : gaps.length ? "PARTIAL" : "CONTINUOUS",
      },
      parentTransitions: parent,
      live: {
        stateChanges: live.length,
        directionFlips: flips,
        directionFlipsPerHour: hours > 0 ? Math.round((flips / hours) * 100) / 100 : null,
        notMaterialShare: share(dayRows, (c) => (get(c, "lanes.liveTenMinute.reasonCodes") || []).includes("ES_10M_MOVE_NOT_MATERIAL")),
        stateCounts: dayRows.reduce((acc, r) => {
          const s = get(r.ctx, "lanes.liveTenMinute.state") ?? "NULL";
          acc[s] = (acc[s] || 0) + 1;
          return acc;
        }, {}),
      },
      squeezeTransitions: squeeze,
      trapTransitions: trap,
      health: {
        globalDataDegradedShare: share(dayRows, (c) => c.dataDegraded === true),
        degradedGroups,
        laneDegradedShare: Object.fromEntries(laneNames.map((n) => [n, share(dayRows, (c) => get(c, `lanes.${n}.dataDegraded`) === true)])),
      },
    });
  }

  return {
    schema: "engine29.step0.replayCohorts.v1",
    sourceSchema: SCHEMA,
    sampleStride: Number(sampleStride) || 1,
    transitionTimesExact: !sampled,
    contextsRead: contexts.length,
    contextsRejected: rejected,
    days,
  };
}

// ---------- sources (read-only) ----------

export function readReceiptDir(root, { from = null, to = null } = {}) {
  const out = [];
  if (!fs.existsSync(root)) return out;
  for (const day of fs.readdirSync(root).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()) {
    if ((from && day < from) || (to && day > to)) continue;
    for (const f of fs.readdirSync(path.join(root, day)).filter((n) => n.endsWith(".json")).sort()) {
      try {
        out.push(JSON.parse(fs.readFileSync(path.join(root, day, f), "utf8")));
      } catch {
        out.push(null);
      }
    }
  }
  return out;
}

async function readEsReplay(base, { from, to, stride = 10 }) {
  const out = [];
  const dates = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 24 * 60 * MIN) {
    dates.push(new Date(t).toISOString().slice(0, 10));
  }
  for (const date of dates) {
    const times = (await (await fetch(`${base}/replay/es/times?date=${date}`)).json())?.times || [];
    for (let i = 0; i < times.length; i += Math.max(1, stride)) {
      const snap = await (await fetch(`${base}/replay/es/snapshot?date=${date}&time=${times[i]}`)).json();
      out.push(snap?.engine29DownstreamContext ?? null);
    }
  }
  return out;
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const from = arg("--from");
  const to = arg("--to") || from;
  let contexts;
  if (arg("--receipts")) contexts = readReceiptDir(arg("--receipts"), { from, to });
  else if (arg("--es-replay")) {
    if (!from) throw new Error("--es-replay needs --from");
    contexts = await readEsReplay(arg("--es-replay"), { from, to, stride: Number(arg("--stride") || 10) });
  } else {
    console.error("usage: --receipts <dir> | --es-replay <apiBase> --from YYYY-MM-DD [--to] [--stride N] [--out file]");
    process.exit(2);
  }
  const stride = arg("--es-replay") ? Number(arg("--stride") || 10) : 1;
  const report = extractCohorts(contexts, { sampleStride: stride });
  const out = arg("--out");
  if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
  for (const d of report.days) {
    console.log(`${d.day} receipts=${d.coverage.receipts} ${d.coverage.status} parentTransitions=${d.parentTransitions.length} ` +
      `liveFlips/h=${d.live.directionFlipsPerHour} notMaterial=${d.live.notMaterialShare} ` +
      `squeezeTransitions=${d.squeezeTransitions.length} trapTransitions=${d.trapTransitions.length} ` +
      `globalDegraded=${d.health.globalDataDegradedShare}`);
  }
  console.log(`read=${report.contextsRead} rejected=${report.contextsRejected} days=${report.days.length}`);
}
