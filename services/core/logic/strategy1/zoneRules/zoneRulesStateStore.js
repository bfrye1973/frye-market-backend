// services/core/logic/strategy1/zoneRules/zoneRulesStateStore.js
//
// Durable state for Strategy 1 zone rules v1 (issue #444): zone entry time,
// pullback extremes and the Engine 3 / Engine 4 consecutive-cycle counts.
// Same pattern as engine3/v5/state/engine3CanonicalStateStore.js
// (Render persistent disk, atomic temp-file + rename, never throws).
//
// Only used when STRATEGY1_ZONE_RULES_V1 is on.

import fs from "node:fs";
import path from "node:path";

const DEFAULT_DIR =
  process.env.STRATEGY1_ZONE_RULES_STATE_DIR || "/var/data/replay/strategy1";

const DEFAULT_FILE =
  process.env.STRATEGY1_ZONE_RULES_STATE_FILE ||
  path.join(DEFAULT_DIR, "strategy1-zone-rules-es.json");

export function loadStrategy1ZoneRulesState({ filePath = DEFAULT_FILE } = {}) {
  try {
    if (!fs.existsSync(filePath)) {
      return { ok: true, found: false, filePath, state: null };
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const state = parsed?.state && typeof parsed.state === "object" ? parsed.state : null;
    return { ok: true, found: Boolean(state), filePath, state };
  } catch (err) {
    return { ok: false, found: false, filePath, state: null, error: String(err?.message || err) };
  }
}

export function saveStrategy1ZoneRulesState({ state, filePath = DEFAULT_FILE } = {}) {
  try {
    if (!state || typeof state !== "object") {
      return { ok: false, saved: false, filePath, error: "STATE_MISSING" };
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tempFile = `${filePath}.tmp`;
    fs.writeFileSync(
      tempFile,
      JSON.stringify(
        {
          ok: true,
          engine: "strategy1.zoneRules.stateStore.v1",
          savedAt: new Date().toISOString(),
          state,
        },
        null,
        2
      ),
      "utf8"
    );
    fs.renameSync(tempFile, filePath);
    return { ok: true, saved: true, filePath };
  } catch (err) {
    return { ok: false, saved: false, filePath, error: String(err?.message || err) };
  }
}

export const STRATEGY1_ZONE_RULES_STATE_STORE = { directory: DEFAULT_DIR, file: DEFAULT_FILE };
