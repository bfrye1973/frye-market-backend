// Engine 29 — per-lane failure isolation (Step 1c, #792).
//
// Before: one throwing lane (trap, squeeze, live monitor, participation …)
// aborted the whole build, so no file was written and every consumer kept the
// previous output without knowing it was stale.
// Now: OPTIONAL lanes that throw publish an explicit UNAVAILABLE object with a
// reason, and the rest of Engine 29 still builds. REQUIRED inputs (the ES
// futures anchor behind the 30m Parent MOVE, the market data bundle) are not
// wrapped: they still fail closed and the previous file is kept, as before.
// Never fabricates a healthy value; never reuses stale state as new.

export const ENGINE29_LANE_BUILD_ERROR = "LANE_BUILD_ERROR";

export function unavailableLane(lane, error) {
  const message = String(error?.message || error || "unknown error").slice(0, 200);
  return {
    available: false,
    dataDegraded: true,
    unavailableReason: ENGINE29_LANE_BUILD_ERROR,
    lane,
    error: message,
  };
}

export function isLaneBuildError(value) {
  return value?.available === false && value?.unavailableReason === ENGINE29_LANE_BUILD_ERROR;
}

export async function runOptionalLane(lane, fn, errors = []) {
  try {
    return await fn();
  } catch (error) {
    const out = unavailableLane(lane, error);
    errors.push({ lane, error: out.error });
    console.error(`[engine29] LANE_UNAVAILABLE lane=${lane} error=${out.error}`);
    return out;
  }
}

export default { ENGINE29_LANE_BUILD_ERROR, unavailableLane, isLaneBuildError, runOptionalLane };
