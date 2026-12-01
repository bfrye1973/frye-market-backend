// Engine 3 SHADOW (Builder B1): one cycle = load state -> build -> save, with
// visible health. Never throws. Failures (shadow error, state read/save
// failure) are written to stderr / Render logs with the "[E3 SHADOW ERROR]"
// prefix, rate-limited to one line per minute, and published in
// engine3Shadow.health so Zone Lab can tell a broken shadow from a quiet one.
import { buildEngine3Shadow } from "./buildEngine3Shadow.js";
import { loadEngine3ShadowState, saveEngine3ShadowState } from "./engine3ShadowStore.js";

export const ENGINE3_SHADOW_LOG_PREFIX = "[E3 SHADOW ERROR]";
export const ENGINE3_SHADOW_LOG_INTERVAL_MS = 60000;
const OFF_VALUES = new Set(["no", "false", "off", "0"]);
// Load outcomes that are normal (cold start), not failures.
const LOAD_OK = new Set(["STATE_LOADED", "NO_STATE", "STATE_VERSION_CHANGED"]);

let lastLoggedAtMs = null;
export function resetEngine3ShadowLogLimiter() { lastLoggedAtMs = null; }

// Kill switch: ENGINE3_SHADOW_ENABLED = no / false / off / 0 (any case,
// surrounding spaces ignored) turns the shadow off. Anything else leaves it on.
export function engine3ShadowEnabled(env = process.env) {
  const raw = env?.ENGINE3_SHADOW_ENABLED;
  if (raw === undefined || raw === null) return true;
  return !OFF_VALUES.has(String(raw).trim().toLowerCase());
}

function safeCall(fn, fallback) {
  try { return fn(); } catch (error) { return { ...fallback, thrown: String(error?.message ?? error).slice(0, 300) }; }
}

export function runEngine3ShadowCycle({
  args = {},
  load = loadEngine3ShadowState,
  save = saveEngine3ShadowState,
  logger = (line) => console.error(line),
  nowMs = Date.now(),
} = {}) {
  const errors = [];
  let output = null;
  let health = null;
  try {
    const loaded = safeCall(() => load(), { found: false, state: null, reasonCode: "STATE_READ_FAILED" });
    if (!LOAD_OK.has(loaded?.reasonCode)) errors.push(`state load: ${loaded?.reasonCode ?? "UNKNOWN"}${loaded?.thrown ? ` (${loaded.thrown})` : ""}`);

    const run = buildEngine3Shadow({ ...(args || {}), priorState: loaded?.found ? loaded.state : null });
    output = run?.output ?? null;
    if (!output || output.ok !== true) errors.push(`shadow: ${output?.error ?? output?.status ?? "NO_OUTPUT"}`);

    let saved = { saved: false, reasonCode: "NO_STATE_TO_SAVE" };
    if (run?.nextState) {
      saved = safeCall(() => save({ state: run.nextState }), { saved: false, reasonCode: "STATE_SAVE_FAILED" });
      if (saved?.saved !== true) errors.push(`state save: ${saved?.reasonCode ?? "UNKNOWN"}${saved?.thrown ? ` (${saved.thrown})` : ""}`);
    }

    health = {
      ok: errors.length === 0,
      lastError: errors.length ? errors.join("; ").slice(0, 500) : null,
      stateLoaded: loaded?.found === true,
      stateLoadReason: loaded?.reasonCode ?? null,
      stateSaved: saved?.saved === true,
      stateSaveReason: saved?.reasonCode ?? null,
    };
  } catch (error) {
    errors.push(`cycle: ${String(error?.message ?? error).slice(0, 300)}`);
    health = { ok: false, lastError: errors.join("; ").slice(0, 500), stateLoaded: false, stateLoadReason: null, stateSaved: false, stateSaveReason: null };
  }

  if (errors.length) {
    try {
      const t = Number.isFinite(nowMs) ? nowMs : Date.now();
      if (lastLoggedAtMs === null || t - lastLoggedAtMs >= ENGINE3_SHADOW_LOG_INTERVAL_MS || t < lastLoggedAtMs) {
        lastLoggedAtMs = t;
        logger(`${ENGINE3_SHADOW_LOG_PREFIX} ok=false stateLoaded=${health.stateLoaded} stateSaved=${health.stateSaved} ${health.lastError}`);
      }
    } catch { /* logging must never break the cycle */ }
  }

  const base = output && typeof output === "object" ? output : { ok: false, status: "SHADOW_ERROR_CAUGHT", entryEligible: false };
  // F7 (#446 audit): Zone Lab must exclude unhealthy rows (not score them as
  // NEUTRAL). The call itself is unchanged; only the scoring flag is set.
  let zoneLab = base.zoneLab && typeof base.zoneLab === "object" ? { ...base.zoneLab } : { e3: "NEUTRAL", scoreable: false, unscoreableReason: "NO_OUTPUT" };
  if (!health?.ok && zoneLab.scoreable !== false) zoneLab = { ...zoneLab, scoreable: false, unscoreableReason: "SHADOW_HEALTH_NOT_OK" };
  return { output: { ...base, zoneLab, health }, health };
}

export default runEngine3ShadowCycle;
