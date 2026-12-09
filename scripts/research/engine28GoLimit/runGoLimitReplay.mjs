// Engine 28 — GO limit backup replay over saved Replay checks (owner Dec 8 2026). RESEARCH ONLY. No network.
//
// Inputs (outside the repo; never commit them):
//   --checks DIR  compact Replay check records per day (YYYY-MM-DD.jsonl), as written by
//                 scripts/research/engine28BufferStop/fetchChecks.mjs (#697): price, Engine 3 v7 call, v7 live-gate
//                 zone + recorded approval, Engine 4 v8 side
//   --raw DIR     arch_1m.json / arch_5m.json / arch_10m.json from GET /api/v1/es-bar-archive?tf=&from=&to=
//   --from / --to dates (default 2026-12-04 .. 2026-12-08), --out FILE (markdown)
// Owner zones: git history of services/core/data/es-smz-manual-zones.txt (read only).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { replayGoLimit, parseNegZones } from "./goLimitReplay.core.js";
import { buildTodTable } from "../../../services/core/logic/engine4/v8/volumeRead.js";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CHECKS = arg("--checks", "/tmp/engine28-buffer-stop/checks");
const RAW = arg("--raw", "/tmp/engine28-go-limit/raw");
const FROM = arg("--from", "2026-12-04");
const TO = arg("--to", "2026-12-08");
const OUT = arg("--out", null);
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const bars = (tf) => { const d = JSON.parse(fs.readFileSync(path.join(RAW, `arch_${tf}.json`), "utf8")); return (Array.isArray(d) ? d : d.bars).slice().sort((a, b) => a.time - b.time); };
const b1 = bars("1m"), b5 = bars("5m"), b10 = bars("10m");

function zoneVersions() {
  const rel = "services/core/data/es-smz-manual-zones.txt";
  return execFileSync("git", ["-C", REPO, "log", "--format=%H %ct", "--", rel], { encoding: "utf8" }).trim().split("\n").filter(Boolean)
    .map((l) => { const [sha, ct] = l.split(" "); return { sha, t: Number(ct) * 1000 }; }).sort((a, b) => a.t - b.t)
    .map((v) => ({ ...v, zones: parseNegZones(execFileSync("git", ["-C", REPO, "show", `${v.sha}:${rel}`], { encoding: "utf8" })) }));
}
const versions = zoneVersions();
const zonesAt = (t) => { let z = versions[0]?.zones ?? []; for (const v of versions) if (v.t <= t) z = v.zones; return z; };

const checks = [];
for (let t = Date.parse(`${FROM}T00:00:00Z`); t <= Date.parse(`${TO}T00:00:00Z`); t += 86400000) {
  const file = path.join(CHECKS, `${new Date(t).toISOString().slice(0, 10)}.jsonl`);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (r.missing || !r.utc) continue;
    const zone = r.gate?.zone ?? r.v7?.zone ?? null;
    checks.push({ tMs: Date.parse(r.utc), price: r.price, dir: r.v7?.dir ?? null, entryOk: r.v7?.entryOk ?? null, held: r.v7?.held ?? 0,
      zone: zone && Number.isFinite(zone.lo) && Number.isFinite(zone.hi) ? zone : null, e4dir: r.gate?.e4dir ?? null, gateApproved: r.gate?.approved === true });
  }
}
checks.sort((a, b) => a.tMs - b.tMs);
const dedup = checks.filter((c, i) => i === 0 || c.tMs !== checks[i - 1].tMs);
const todTable = buildTodTable(b5);
const res = replayGoLimit({ checks: dedup, bars1m: b1, bars5m: b5, bars10m: b10, todTable, zonesAt });

const az = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
const filled = res.limits.filter((l) => l.status === "FILLED");
const cancelled = res.limits.filter((l) => l.status === "CANCELLED");
const closed = filled.filter((l) => !l.result.open);
const sum = (xs) => Math.round(xs.reduce((a, x) => a + x, 0) * 100) / 100;
const reasons = {};
for (const l of cancelled) reasons[l.cancelReason] = (reasons[l.cancelReason] ?? 0) + 1;
const lines = [];
lines.push(`Replay ${FROM} .. ${TO}: ${dedup.length} checks, ${res.gos} GO starts (rebuilt), ${res.markets.length} recorded MARKET approvals traded.`);
lines.push("");
lines.push("| Limits placed | Filled | Cancelled | Still working at end | False fills | Closed: win / breakeven / loss | Net pts (3 MES) | Net $ (3 MES) |");
lines.push("|---|---|---|---|---|---|---|---|");
lines.push(`| ${res.limits.length} | ${filled.length} | ${cancelled.length} | ${res.limits.length - filled.length - cancelled.length} | ${filled.filter((l) => l.falseFill).length} | ${closed.filter((l) => l.result.dollars > 0).length} / ${closed.filter((l) => l.result.dollars === 0).length} / ${closed.filter((l) => l.result.dollars < 0).length} | ${sum(filled.map((l) => l.result.totalPoints))} | ${sum(filled.map((l) => l.result.dollars))} |`);
const gs = [...res.goSeen.values()];
const tally = (pred) => gs.filter(pred).length;
lines.push("");
lines.push(`GOs: ${gs.length}; went BEYOND_FAVORABLE (retest considered) ${tally((g) => g.actions.has("RETEST_LIMIT_ALLOW") || g.actions.has("RETEST_LIMIT_BLOCKED"))}; `
  + `never allowed ${tally((g) => g.actions.has("RETEST_LIMIT_BLOCKED") && !g.actions.has("RETEST_LIMIT_ALLOW"))}. Blockers seen on GOs: `
  + ["PULLBACK_VOLUME_RISING", "ENGINE4_OPPOSITE", "OPEN_TRADE", "ONE_PER_VISIT_USED", "LIMIT_OUTSIDE_ZONE_AND_BUFFER", "LIMIT_WRONG_SIDE_OF_MIDLINE"].map((b) => `${b} ${tally((g) => g.blockers.has(b))}`).join(", ")
  + `; BEYOND_AGAINST seen on ${tally((g) => g.actions.has("NO_ENTRY_BEYOND_AGAINST"))}.`);
lines.push("");
lines.push(`Cancel reasons: ${Object.entries(reasons).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
lines.push("");
lines.push("| GO side | Placed (AZ) | Limit | Stop | P1 | Status | Fill (AZ) | Result |");
lines.push("|---|---|---|---|---|---|---|---|");
for (const l of res.limits) {
  const r = l.result;
  lines.push(`| ${l.side} | ${az(l.placedAtMs)} | ${l.limitPrice} | ${l.stop} | ${l.targets?.[0] ?? "-"} | ${l.status}${l.cancelReason ? `: ${l.cancelReason}` : ""} | ${l.fillMs ? az(l.fillMs) : "-"} | ${r ? `${r.totalPoints} pts / $${r.dollars}${r.open ? " (open)" : ""}${l.falseFill ? " false fill" : ""} [${r.exits.join(",")}]` : "-"} |`);
}
lines.push("");
lines.push("Recorded MARKET approvals traded in the same walk (context; they block a limit while open):");
for (const m of res.markets) lines.push(`- ${az(m.tMs)} ${m.dir} @${m.entry}: ${m.result.totalPoints} pts / $${m.result.dollars}${m.result.open ? " (open)" : ""}`);
const text = lines.join("\n");
if (OUT) fs.writeFileSync(OUT, `${text}\n`);
console.log(text);
