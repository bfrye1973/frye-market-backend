// Engine 1 Zone Finder chart indicator — read-only endpoints (SHADOW; derived levels only, no bars).
//   GET /api/v1/engine1/zones                      current Surveyor zones (refreshed hourly on closed 1h bars)
//   GET /api/v1/engine1/zones/replay/months        list of replay months
//   GET /api/v1/engine1/zones/replay?month=YYYY-MM zones the Surveyor drew at the start of that month
// Off unless ENGINE1_ZONES_ENABLED=true. Never touches a trading engine, the owner zones file or the registry.
// Includes a scheduler (same flag) that runs the job as a low-priority child process.
import express from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ZONES_ROOT = "/var/data/replay/engine1/zones";
export const zonesEnabled = (env = process.env) => String(env.ENGINE1_ZONES_ENABLED || "").toLowerCase() === "true";

export function makeEngine1ZonesRouter({ env = process.env, root = env.ENGINE1_ZONES_ROOT || DEFAULT_ZONES_ROOT, read = (f) => readFile(f, "utf8") } = {}) {
  const router = express.Router();
  const send = async (res, file) => {
    res.setHeader("Cache-Control", "no-store");
    if (!zonesEnabled(env)) return res.status(404).json({ ok: false, error: "ENGINE1_ZONES_DISABLED" });
    try { return res.type("application/json").send(await read(path.join(root, file))); }
    catch { return res.status(503).json({ ok: false, error: "ENGINE1_ZONES_NOT_READY" }); }
  };
  router.get("/engine1/zones", (req, res) => send(res, "current.json"));
  router.get("/engine1/zones/replay/months", (req, res) => send(res, path.join("replay", "index.json")));
  router.get("/engine1/zones/replay", (req, res) => {
    const m = String(req.query.month || "");
    if (!m) return send(res, path.join("replay", "index.json"));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return res.status(400).json({ ok: false, error: "BAD_MONTH" });
    return send(res, path.join("replay", `${m}.json`));
  });
  return router;
}

/** Scheduler: replay once (rebuilt only if missing or the Surveyor/dataset changed) + current every hour at :03. */
export function startEngine1ZonesJob({ env = process.env, port, spawnImpl = spawn, log = console.log } = {}) {
  if (!zonesEnabled(env)) return { enabled: false };
  let running = false;
  const run = (args) => {
    if (running) return;
    running = true;
    try {
      const child = spawnImpl("node", ["--max-old-space-size=512", path.join(here, "../logic/engine1Zones/job.mjs"), ...args],
        { env: { ...env, ENGINE1_ZONES_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
      child.stdout?.on("data", (b) => log(String(b).trim().slice(0, 800)));
      child.stderr?.on("data", (b) => log("[engine1-zones] " + String(b).trim().slice(0, 800)));
      child.on("close", () => { running = false; });
      child.on("error", (e) => { running = false; log("[engine1-zones] unavailable " + e.message); });
    } catch (e) { running = false; log("[engine1-zones] unavailable " + e.message); }
  };
  // First run after the Engine 11 pages are checked at boot.
  const first = setTimeout(() => run(["--replay", "--current"]), 4 * 60 * 1000);
  first.unref?.();
  const tick = setInterval(() => { if (new Date().getUTCMinutes() === 3) run(["--current"]); }, 60 * 1000);
  tick.unref?.();
  return { enabled: true, stop: () => { clearTimeout(first); clearInterval(tick); } };
}
