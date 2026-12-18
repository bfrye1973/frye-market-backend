# Engine 6 — Final trade permission (direction rebuild)

Owner: Brian · Engine 6 Manager: ChatGPT · Date: 2026-12-18.
Status: isolated research core, no live consumers or authority. Branch `engine6-direction-rebuild-20261218`.

## Owner-approved scope for programming

Dec 18: "sir u are just confimring is price heading in right direction and agree with 3 an 4"; "you are the finaly authority is trade allowed"; "lets hold off off on the 50-61 es master rule"; "we cant make them to strict or we never make a trade"; "start programming".

Dec 17: do not short a running UP move or long a running DOWN move; fading, ended and stale moves do not cast that veto. Must pass replay over past months before gaining authority.

Design discussion and Engine 3 coordination: issue #446, comments 7847829978 and 7847918730. This sheet records the approved direction *principles* and explicitly labels the proposed operational interpretation below as research pending replay, not additional owner-locked rules.

### Purpose and boundary

Engine 26 identifies the eligible location; Engine 3 qualifies LONG/SHORT at the zone; Engine 4 independently confirms participation. Engine 6 alone decides permission for a proposed new Strategy 1 ES PAPER entry; it cannot originate or flip a call. Engine 8 still controls execution. Engine 7/8/9/10 and independent risk/operator/identity/invalidation checks are never replaced or bypassed. No changes to open-position management, stops, targets, orders, account permissions or the production GO lock.

The root cause: the current Strategy 1 final permission uses E3/E4/26 qualification but Engine 29 remains read-only advisory. The Dec 17 archived countertrend example is evidence, not grounds for a single-case patch. The existing permission lock can restore an earlier approval; final denial must win in future integration. This commit deliberately does not wire or modify the lock.

### Research decision sheet (pure shadow core)

Evaluate only when the independent E3 and E4 reports exist for the same live candidate, zone, visit, ES contract and Strategy 1; E3 says GO with entry eligible, E4 confirms the same side, and all existing new-entry safety checks have passed. Use completed evidence and source validity at the decision timestamp. No added E3 hold or E4 volume rules.

1. **RUNNING UP/DOWN, fresh:** if opposite the proposed side, WOULD_STAND_DOWN (running-move veto). If aligned, market direction supports the already-qualified trade. An ordinary 10m pullback or delayed Live 10m label is not another waiting requirement.
2. **FADING, ended, negotiating, stalled, or stale/unavailable move:** the Active Move casts no directional veto or positive confirmation. Research variant: a fresh independent 10m direction (IMPULSE or HOLDING) in the proposed direction may confirm instead. For a known fresh fading/stalled/inside-range opposite parent, require E3's own completed structural-break receipt for the reversal; no new 30m wait. This is an interpretation to test, not an owner-approved permanent rule. Do not use a stale parent to require an opposite-direction structural break.
3. **Unresolved direction:** no independent fresh positive direction = WOULD_STAND_DOWN (waiting for evidence). No inference from range/consolidation, squeeze, traps, 1h stock participation, stale facts, or E3/E4 agreement alone. The 1h structure and 10m countertrend read can be logged during replay; further vetoes, including range-day detection, must be independently validated and decided. No separate range-day gate is implemented in this slice.
4. **ES Master 50–61:** deferred; no vote, no blocking, no wider substitute.
5. **No live power:** publish only a research receipt (WOULD_ALLOW / WOULD_STAND_DOWN); never official permission, executable state, an order, or an entry veto. No runtime importer, switch, routes, network calls or persistent state. Reuse no old permission functions; the old path is untouched until cutover.

### Normalized shadow input contract (not yet a live adapter)

`engine6.directionRebuild.input.v1`, decision `asOfMs`, and a common identity: ES, Strategy 1, contract, candidate, zone and visit. E3, E4 and safety receipts repeat that full identity; market receipts repeat ES/contract. Each receipt carries source, healthy=true, completedEvidence=true (for market/E3/E4), `publishedAtMs`, `lastCompletedAtMs` where relevant, and `validUntilMs` supplied by the trusted producer adapter from its documented freshness limits. No inferred/default TTL; at decision time never use future, expired or malformed receipts; an explicit stale flag disqualifies. Validity is checked again inside the pure evaluator, not just in the adapter.

- E3: source ENGINE3_REBUILD, direction, go, entryOk; optional structureBreak {confirmed, direction, completedAtMs}. This is a proposed normalized interface, NOT the actual new E3 schema. The E3 manager still needs to provide exact output fields, evidence times and IDs. Engine 6 does not recreate its swing algorithm or assign a new ATR threshold.
- E4: source ENGINE4, confirmed, direction; independent same-visit volume receipt.
- Safety: source ENGINE6_ENTRY_SAFETY, clear, validated; full identity and fresh publication/expiry. The adapter must include **all** inherited hard safety obligations and must not treat earlier GO as proof. Not yet wired; unclear or absent safety cannot yield a positive result.
- Active Move: source ENGINE29_ACTIVE_MOVE_V2; state UP/DOWN/NONE, phase RUNNING/FADING/INSIDE_RANGE/STALLED_IN_RANGE/NEGOTIATING or null for NONE; `stale` is explicit. Only exact supported combinations count. The proposed PR #938 v3 card is deliberately excluded until reviewed.
- Live 10m: source ENGINE29_LIVE_10M_V2, direction UP/DOWN/null, state IMPULSE/HOLDING/PULLBACK/CONSOLIDATING/RANGE/NO_MOVE/UNAVAILABLE. A directional value while in RANGE is not a positive vote.

Sources must be independent; adapters must map exact named, versioned source records and validate contract basis and completion times, not manufacture proof from E3 direction. This is a synthetic contract to coordinate with E3/E4/E29; mapping, freshness policies, and final integration will be reviewed separately.

## True historical test — not authorized/run yet

Propose a separate owner-approved sheet before any historical replay: comparison on the actual same Strategy 1 zone GO timestamps, using only information available then, with and without the running veto and the fallback interpretation separately. Include rallies, selloffs and sideways sessions over past months; exact data coverage and contract rolls; winners kept/killed, losers prevented, net points after identical fills/costs, drawdown, opportunity counts and unresolved/no-data counts. If exact recorded receipts are unavailable, label a reconstruction rather than claiming original signals. Keep final test holdout separate and no lookahead.

The isolated synthetic unit tests check the contract, directional symmetry and failure modes, not market performance. No historical replay or shadow/live wiring until the owner approves the test design. Independent exact-head review before merge, separate owner word for activation. The future integration must recheck hard safety at the final decision boundary after any same-cycle GO lock; fail closed on missing evidence without touching open trades.

## Files

- `services/core/logic/engine6/directionRebuild/evaluateDirectionPermission.js` — pure new evaluator.
- `services/core/tests/engine6DirectionRebuild.test.js` — synthetic contract tests.
- `.github/workflows/engine6-direction-rebuild.yml` — synthetic test CI only.
