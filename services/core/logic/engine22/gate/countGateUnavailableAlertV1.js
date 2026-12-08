// Engine 22 Rule C1: UNKNOWN count gate for paths where Engine 22 could not build its owner layer (snapshot catch,
// incomplete wave state). Tracks the episode in the count-gate store and sends the debounced phone alert through the
// transition-alert path (ENGINE22_TRANSITION_ALERTS_ENABLED; live only; once per episode). Separate file so the alert
// module and the gate module do not import each other. Never throws; the alert is fire-and-forget.
import {countGateUnavailableV1, countGateEvents, defaultCountGateStorePath, trackCountGateEpisodeV1} from "./countGateV1.js";
import {defaultTransitionStorePath} from "../transition/evaluateOwnerTransitionsV1.js";
import {dispatchTransitionAlertsV1} from "../transition/transitionAlertsV1.js";

export const DEFAULT_TOUCH_STORE_PATH = "/var/data/replay/engine22-owner-price-touches.json";
export function defaultCountGateStorePathFromEnv(env = process.env) {
  return defaultCountGateStorePath(defaultTransitionStorePath(env?.ENGINE22_OWNER_PRICE_TOUCH_PATH || DEFAULT_TOUCH_STORE_PATH));
}

export function unavailableCountGateWithAlertV1({reason, evaluationTimeMs = null, storePath = undefined, nowMs = Date.now(),
  dispatch = dispatchTransitionAlertsV1} = {}) {
  let gate = countGateUnavailableV1(reason, evaluationTimeMs);
  try {
    const sp = storePath === undefined ? defaultCountGateStorePathFromEnv() : storePath;
    gate = trackCountGateEpisodeV1({gate, storePath: sp, evaluationTimeMs, nowMs});
    if (countGateEvents(gate).length) {
      const statePath = sp ? sp.replace(/-count-gate\.json$/, "") + "-alerts.json" : null; // same file as the builder's alerts
      Promise.resolve(dispatch({countGate: gate, evaluationTimeMs, nowMs, statePath})).catch(() => {});
    }
  } catch {}
  return gate;
}
