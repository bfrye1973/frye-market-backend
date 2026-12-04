# Engine 6 immediate GO: tested shadow core (Issue #582, PR #583)

**Status:** In-process synchronous event-pair evaluator implemented and tested. **Not connected to upstream live signal producers. Not an execution path. No deployment authorization.**

## What code is available now
- `services/core/logic/engine6/engine6ImmediateShadow.js`:
  - Receives four independently published inputs (`engine26`, `engine3`, `engine4`, `basePermission`) with current `candidateId`, `zoneId` and source timestamps.
  - Holds them by exact candidate + zone. Does not join a new candidate's GO with a previous candidate.
  - On the fourth and subsequent fresh updates, calls the **existing** Engine 3 v7/Engine 4 v8 Engine 6 live gate synchronously, then reads the existing Engine 6 v7 permission mapping. No new quality/volume thresholds or wave veto.
  - Rejects stale/future/skewed, invalidated and terminal, wrong-symbol, wrong-strategy, wrong-candidate, duplicate and out-of-order inputs.
  - Produces `shadowOnly:true`, `WOULD_ALLOW` or `WAIT`, reason codes, source ages, and precise observation timestamps. **It never publishes an official permission or calls Engine8.**
- `services/core/tests/engine6ImmediateShadow.test.js`: verifies failure modes, asynchronous arrival ordering, duplicate rejection, and an actual complete LONG qualifier through the existing gate.
- `.github/workflows/engine6-immediate-shadow-tests.yml`: isolated Node tests.

## How a trusted same-process publisher will use it (illustrative integration contract)
```js
import {createEngine6ImmediateShadowCoordinator} from "./logic/engine6/engine6ImmediateShadow.js";
const coordinator = createEngine6ImmediateShadowCoordinator({
  onObservation: recordShadowAuditOnly, // NEVER the real order/executor route
});
coordinator.publish({type: "engine26", payload: newlyPublishedCanonicalCandidate});
coordinator.publish({type: "basePermission", payload: sameCandidateCanonicalBaseWithEvaluatedAt});
coordinator.publish({type: "engine3", payload: newlyCompletedV7Record});
coordinator.publish({type: "engine4", payload: independentlyComputedV8Record});
// Last fresh required event immediately triggers the pure Engine 6 shadow check.
// No setTimeout, no three-minute scheduler wait *inside this evaluator*.
```

## Mandatory production integration gates (NOT yet implemented)
1. **Event publishers / upstream cadence**: Engine3 v7 and Engine4 v8 are currently computed inside `buildStrategySnapshot.js`'s batch cycle. A standalone event coalescer does NOT make those inputs arrive sooner. Engine3/4 owners must publish authoritative completed-bar qualified events as soon as their processing finishes, with a durable zone/visit/generation and as-of timestamp. Current Engine3/E4 internal wait rules remain intact.
2. **Cross-worker delivery and crash safety**: A Map in one Node process is not a durable cross-Render event bus. Need bounded authenticated append-only event log or existing safe queue, resume cursor, dedupe, monotonic candidate generation, cancel/revoke events, source-state refresh and fail-closed restart.
3. **Authoritative decision arbitration**: Wire official Engine6 decision to the same deterministic final permission evaluator as batch processing. Atomic fence vs stale candidate and invalidation, avoid simultaneous batch and signal route publishing two competing GOs. Do not publish `WOULD_ALLOW` as ALLOW.
4. **Downstream latency**: Engine28A `autoExecuteCanonicalPaperTrade.js` currently runs in `runAllEngines.js` after snapshot build. Separately wire the *existing authenticated PAPER executor* to a new approved canonical decision event while preserving all Engine8 acceptance, duplicate, position, kill-switch and Journal checks. No direct Engine6 broker/executor calls.
5. **Measurements and shadow comparisons**: Record E3 qualification, E4 confirmation, complete-pair arrival, E6 compute and publish timestamps. Compare to original Engine12 Replay and run LONG/SHORT, stale, conflict, alert/restart, burst, duplicate and negative market cases. SLO proposal p95 Engine6 compute <100ms **after** complete inputs arrive; not an existing measured SLO.
6. **Release / rollback**: Require Engine3, Engine4, Engine6, Engine8/28 owner reviews; isolated latency & safety CI; several sessions of shadow A/B; explicit owner authorization to switch live route. Preserve periodic three-minute path for read-only reconciliation until acceptance.

## Engine 22 interpretation boundary
When displaying a decision, read authorized Submicro/Micro plus separately labeled developing owner research. Engine22 is directional context, not a second GO authority or unconfirmed-wave veto. The current event-shadow core intentionally does not alter that rule.

**Bottom line:** The pure synchronous decision mechanism is written and tested; true instant **end-to-end production** processing requires the upstream publishers, cross-worker delivery and official execution handoff above. The code must not be merged as a complete production instant-trading fix.

## In-repository publisher integration now implemented (batch shadow)
The existing `services/core/jobs/buildStrategySnapshot.js` now imports `observeEngine6ImmediateShadowFromStrategy` and, **only** when `ENGINE6_IMMEDIATE_SHADOW_ENABLED=1`, passes the actual completed Strategy1 snapshot's E26 candidate, `confluence.context.reaction.engine3V7`, `confluence.context.volume.engine4V8`, and `permission.paper` into the coordinator. Its output is attached at `strategy.engine6ImmediateShadow` as a non-authoritative observer receipt. The code explicitly checks that authoritative permission and Engine8 order JSON values are unchanged, and catches observer failure.
**Default OFF. No production env was changed.** Its events are delivered during the existing ~3-minute snapshot construction, NOT continuously. A separate true market-event producer and durable inter-worker notification are still prerequisites for sub-cycle live permission/entry. No safe production activation is implied.
