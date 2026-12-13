// Engine 22 Rule C1: UNKNOWN count gate for paths where Engine 22 could not build its owner layer (snapshot catch,
// incomplete wave state). Tracks the episode in the count-gate store and sends the debounced phone alert through the
// transition-alert path (ENGINE22_TRANSITION_ALERTS_ENABLED; live only; once per episode). Separate file so the alert
// module and the gate module do not import each other. Never throws; the alert is fire-and-forget.
import {countGateUnavailableV1, countGateEvents, defaultCountGateStorePath, trackCountGateEpisodeV1} from "./countGateV1.js";
import {defaultTransitionStorePath} from "../transition/evaluateOwnerTransitionsV1.js";
import {dispatchTransitionAlertsV1} from "../transition/transitionAlertsV1.js";
import {applyStandDownV1, defaultStandDownStorePath} from "./standDownV1.js";

export const DEFAULT_TOUCH_STORE_PATH = "/var/data/replay/engine22-owner-price-touches.json";
export function defaultCountGateStorePathFromEnv(env = process.env) {
  return defaultCountGateStorePath(defaultTransitionStorePath(env?.ENGINE22_OWNER_PRICE_TOUCH_PATH || DEFAULT_TOUCH_STORE_PATH));
}

// P16 (Sentinel #744 follow-up): the stand-down block and its reminders also run when Engine 22 failed (gate UNKNOWN). No owner cards,
// so no dead-card map: reason, since, high / low since (bars when given, else the store), reminders after the gate's UNKNOWN debounce.
// Returns {gate, standDown}. The dispatcher runs on every call (it dedupes; reminders keep their cadence).
export function unavailableCountGateAndStandDownV1({reason, evaluationTimeMs = null, storePath = undefined, nowMs = Date.now(),
  dispatch = dispatchTransitionAlertsV1, bars10m = [], currentPrice = null, env = process.env} = {}) {
  let gate = countGateUnavailableV1(reason, evaluationTimeMs), standDown = null;
  try {
    const sp = storePath === undefined ? defaultCountGateStorePathFromEnv(env) : storePath;
    gate = trackCountGateEpisodeV1({gate, storePath: sp, evaluationTimeMs, nowMs});
    const transitionPath = sp ? sp.replace(/-count-gate\.json$/, ".json") : null;
    const statePath = transitionPath ? transitionPath.replace(/\.json$/, "") + "-alerts.json" : null; // same file as the builder's alerts
    standDown = applyStandDownV1({countGate: gate, cards: null, bars10m, currentPrice, evaluationTimeMs, nowMs, env,
      storePath: defaultStandDownStorePath(transitionPath), alertsStatePath: statePath});
    // Dispatch only when the gate's own alert is ready or the stand-down reminders are (UNKNOWN debounce passed); the sent store dedupes.
    if (countGateEvents(gate).length || (standDown?.active && standDown.reminder?.ready === true)) Promise.resolve(dispatch({countGate: gate, standDown, evaluationTimeMs, nowMs, statePath, env})).catch(() => {});
  } catch {}
  return {gate, standDown};
}
export function unavailableCountGateWithAlertV1(args = {}) {
  return unavailableCountGateAndStandDownV1(args).gate;
}
