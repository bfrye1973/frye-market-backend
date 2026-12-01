// Isolated persistence for the Engine 3 SHADOW (Builder B1) state.
// Never shares or writes Engine 3 v5, Engine 4 or Engine 6 state. Never throws.
import fs from "node:fs";
import path from "node:path";
import { ENGINE3_SHADOW_VERSION } from "./engine3ShadowConfig.js";

const defaultFile = () =>
  process.env.ENGINE3_SHADOW_STATE_FILE ||
  "/var/data/replay/engine3/engine3-shadow-es.json";

function valid(state) {
  return state?.schema === "engine3.shadow.state.v1" &&
    state?.version === ENGINE3_SHADOW_VERSION &&
    Number.isFinite(state?.lastEvaluatedAtMs);
}

export function loadEngine3ShadowState({ filePath = defaultFile() } = {}) {
  try {
    if (!fs.existsSync(filePath)) return { found: false, state: null, reasonCode: "NO_STATE" };
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    // A state written by an older shadow version (e.g. B1 after the B2 deploy)
    // is a clean cold start, not a failure.
    if (parsed?.state?.schema === "engine3.shadow.state.v1" && parsed?.state?.version !== ENGINE3_SHADOW_VERSION) {
      return { found: false, state: null, reasonCode: "STATE_VERSION_CHANGED" };
    }
    return valid(parsed?.state)
      ? { found: true, state: parsed.state, reasonCode: "STATE_LOADED" }
      : { found: false, state: null, reasonCode: "STATE_INVALID" };
  } catch {
    return { found: false, state: null, reasonCode: "STATE_READ_FAILED" };
  }
}

export function saveEngine3ShadowState({ state, filePath = defaultFile() } = {}) {
  if (!valid(state)) return { saved: false, reasonCode: "STATE_NOT_VALID" };
  let tmp = null;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ state }), "utf8");
    fs.renameSync(tmp, filePath);
    return { saved: true, reasonCode: "STATE_SAVED" };
  } catch {
    // Never leave a temp file behind (e.g. disk full mid-write).
    if (tmp) { try { fs.unlinkSync(tmp); } catch { /* already gone */ } }
    return { saved: false, reasonCode: "STATE_SAVE_FAILED" };
  }
}
