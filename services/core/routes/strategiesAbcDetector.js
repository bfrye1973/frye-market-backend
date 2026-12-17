// Strategies: our ABC detector for the dashboard chart (owner 12/17: "put the abc indicator on chart so i can see it").
// GET /api/v1/strategies/abc-detector?tf=10m|5m&hours=12&per=4 (per = setups per swing size, max 30) -> the latest ABC setups (0/A/B/C, 50% of C, Inv, status) from closed ES bars.
// Read only. Evidence only: no orders, no permission, no trade instruction. Rule sheet: docs/strategies/ABC_DETECTOR_RULE_SHEET.md
import express from "express";
import { fetchFuturesBars } from "../providers/futuresOhlcProvider.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectAbcSetupsV1, parseNegZones, ABC_SCHEMA } from "../logic/strategies/abcDetectorV1.js";

const ZONES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "es-smz-manual-zones.txt");
// rules=v2 (rule sheet section 11, SHADOW until the owner switches): C keeps moving + owner-zone check. Zones file is read only.
export function readOwnerNegZones(file = ZONES_FILE) {
  try { return parseNegZones(fs.readFileSync(file, "utf8")); } catch { return []; }
}

export const ABC_CHART_SCHEMA = "strategies.abcDetector.chart.v1";
const TF = { "5m": 5, "10m": 10 };
const LIMIT = { 5: 900, 10: 600 };          // ~3-4 sessions of history so swings are seeded before the window
const CACHE_MS = 60_000;
const PER_DEGREE = 4;                       // latest setups per swing size
const HIDE_REASONS = new Set(["SUPERSEDED_C_DID_NOT_CROSS_A"]);

// Slim, chart-ready view of the detector output. Pure; tested with synthetic bars.
export function chartViewOfAbc(result, { nowMs = Date.now(), hours = 12, perDegree = PER_DEGREE } = {}) {
  const fromMs = nowMs - hours * 3600e3;
  const keep = (result?.setups || []).filter(s => s?.points?.b && Date.parse(s.points.b.barStartUtc) >= fromMs && !HIDE_REASONS.has(s.statusReason));
  const byDeg = new Map();
  for (const s of keep) (byDeg.get(s.swingPts) || byDeg.set(s.swingPts, []).get(s.swingPts)).push(s);
  const picked = [];
  for (const list of byDeg.values()) {
    list.sort((a, b) => Date.parse(a.points.b.barStartUtc) - Date.parse(b.points.b.barStartUtc));
    picked.push(...list.slice(-perDegree));
  }
  return picked.map(s => ({
    id: s.id, swingPts: s.swingPts, direction: s.direction, side: s.side,
    points: s.points, mid50C: s.levels?.mid50C ?? null, inv: s.levels?.inv ?? null,
    status: s.status, statusReason: s.statusReason || null, targetsHit: s.targetsHit || [],
    trigger: s.checks?.trigger?.ok ? { kinds: s.checks.trigger.kinds, atUtc: s.checks.trigger.atUtc } : null,
    htfSweep: !!s.checks?.htfSweep?.ok, strength: s.strength?.score ?? null,
    zoneEnd: s.checks?.zoneEnd?.ok ? s.checks.zoneEnd : null, cExtensions: s.cExtensions || 0,
  }));
}

export function makeAbcDetectorRouter({ fetchBars = fetchFuturesBars, now = () => Date.now(), readZones = readOwnerNegZones } = {}) {
  const router = express.Router();
  const cache = new Map();
  router.get("/", async (req, res) => {
    const tfKey = TF[String(req.query.tf || "10m")] ? String(req.query.tf || "10m") : "10m";
    const tf = TF[tfKey];
    const hours = Math.min(72, Math.max(1, Number(req.query.hours) || 12));
    const rules = String(req.query.rules || "v1") === "v2" ? "v2" : "v1";
    const perDegree = Math.min(30, Math.max(1, Number(req.query.per) || PER_DEGREE));
    try {
      const ck = `${tf}:${rules}`;
      let hit = cache.get(ck);
      if (!hit || now() - hit.at > CACHE_MS) {
        const r = await fetchBars({ symbol: "ES", timeframe: tfKey, limit: LIMIT[tf] });
        const config = rules === "v2" ? { cExtend: true, zones: readZones() } : {};
        const result = detectAbcSetupsV1({ bars: r?.bars || [], tfMinutes: tf, config, asOf: new Date(now()).toISOString() });
        hit = { at: now(), result, contract: r?.resolvedSymbol || r?.meta?.resolvedSymbol || null };
        cache.set(ck, hit);
      }
      res.json({
        schema: ABC_CHART_SCHEMA, detectorSchema: ABC_SCHEMA, tf: tfKey, hours, rules, asOfUtc: hit.result.asOfUtc, contract: hit.contract,
        setups: chartViewOfAbc(hit.result, { nowMs: now(), hours, perDegree }),
        evidenceOnly: true, researchOnly: true, noExecution: true, noPermissionCreated: true, noTradeInstruction: true,
      });
    } catch (err) {
      console.warn(`[strategies abc-detector] ${err?.message || err}`);
      res.status(502).json({ ok: false, reason: "BARS_UNAVAILABLE" });
    }
  });
  return router;
}

export default makeAbcDetectorRouter();
