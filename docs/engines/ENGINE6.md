# Engine 6 — Final trade permission (direction rebuild)

Owner: Brian · Engine 6 Manager: **Claude Engine 6 (from Dec 18 2026 13:01 AZ)** · Independent reviewer: ChatGPT Engine 6 · Date: 2026-12-18.
Status: v2 wired behind `ENGINE6_V2_LIVE_ENABLED` (default OFF). Branch `engine6-v2-wiring-20261218` (carries the reviewed #959 core).

## LOCKED — Engine 6 v2 (owner Dec 18 2026)
- **Owner rule table (13:00, #960):** with Engine 3 + Engine 4 agreeing and existing safety passing: fresh RUNNING UP → longs allowed, shorts blocked; fresh RUNNING DOWN → shorts allowed, longs blocked; fading, sideways, ended or stale → both allowed. No ES Master 50–61, no extra 10m proof, no range-day veto, no AI in Engine 6, nothing may override a final Engine 6 denial.
- **Go live with no shadow period; owner watches (13:03).** The owner is waiving the usual shadow week for Engines 3, 4 and 6.
- **Order rule at the GO (13:09, locked in the E3/E6 decisions doc),** on LIVE price against Engine 3 v8's `entryArea`: inside → market; past it in the trade's direction → limit at the area's edge (fills only on a pullback); moved against → no order; the limit is cancelled when the GO ends.
- **Every GO needs Engine 4 v8** confirming the same side for the same candidate, zone and visit, with two completed 5m bars (#446, 13:08).
- **Rollback:** `ENGINE6_V2_LIVE_ENABLED` off → Engine 6 v2 does nothing and the old chain runs as before. `ENGINE8_KILL_SWITCH=1` stays the outer stop. ON with any missing piece (record, working-order machinery, safety truth) → **no approvals**, never the old gate.
- **Open trade when Engine 3 flips:** not Engine 6 (Engines 9 / 8); owner still to decide.

### How v2 runs each cycle (`services/core/logic/engine6/v2/engine6V2.js`)
1. Reads this cycle's Engine 3 v8 record (`engine3V8`), Engine 4 v8 (`engine4V8`), the same Engine 29 feed Engine 3 read, the Engine 26 candidate, live price, the Engine 8 working-order store (read only), open trades and the kill switch. Publishes `confluence.context.reaction.engine6V2`.
2. Qualifies through the #959 evaluator (VETO_ONLY): E3 GO + entryOk + full identity; E4 same side / candidate / zone / visit + bar evidence; safety; then the one market rule.
3. Applies the order rule → `MARKET_ALLOW` | `LIMIT_ALLOW` (limit at the edge) | `STAND_DOWN`. With a working limit: `HOLD_WORKING` or `CANCEL_WORKING` (GO ended / replaced, move RUNNING against, cage blocks the side, Engine 4 opposite, candidate invalid, kill switch). A fill being booked is never undone.
4. `selectEngine6PaperPermission` returns the v2 permission only (no v7 / NEXT / old GO-limit wrap). Inherited hard blockers on the built permission (kill switch, invalidation, count, Engine 26 stale/terminal, risk limits, operator, blackout) still deny. Old v5/v7 direction/volume judgments are not carried over.
5. The approval lock (`rememberEngine6ApprovedPaperPermission` / `applyEngine6ApprovedPaperPermissionLock`) is a no-op while v2 is ON: a denial is final for the cycle.
6. Limits use the existing Engine 8 working-order step (needs `ENGINE6_GO_LIMIT_BACKUP_ENABLED=1`); v2's record drives it, the old retest evaluation and its blocker overrides are not used. Engine 3 v8 receives fills from that store (`v8FillFromStore`).

Existing values reused, none new: record life 3 min (`GO_LIMIT_CONFIG.goRecordMaxAgeMs`), Active Move age 45 min (`V8_CONFIG.activeMoveMaxAgeMin`), GO life 60 min (`V8_CONFIG.goMaxNoFillMin`).

### v2.2 fixes after ChatGPT's audit of #969 (#960 7852910612) — switch was turned back OFF at 13:50 AZ
- **F01:** a v2 allow carries its own final package marker (`locked: true`, `lockSource: ENGINE6_V2_FINAL`) that Engine 26B and Engine 9 require. Set only on a fresh allow of this cycle; the old remembered-approval lock stays off.
- **F02:** a working limit is kept only while the FULL qualification (E3, E4, safety, market rule) still passes every cycle; otherwise it is cancelled. Orders placed by v2 carry `authority: engine6.v2`, and the Engine 8 working-order step lets them fill only with a fresh v2 HOLD for that exact GO. A missing, stale, cancel or other-GO decision cancels them with no fill.
- **F03:** a fill counts only on a 1m bar that opened at/after the last authorization and closed by the authorizing decision. A touch the engine cannot prove was authorized is withheld, never fabricated.
- **F04:** one validated market receipt for new entries and working limits (the extra raw running-move check is removed). Wrong-contract, future or invalid Active Move evidence abstains.
- **F05:** Engine 3 v8 needs schema, call = GO side, GO key = zone|side|start, the Engine 22 count lock passing, and a completed 10m candle. Engine 4 v8 needs schema, `health.ok === true`, `visitActive === true` and a side-qualified CONFIRMED state. At final permission the Engine 26 candidate must still be the qualified one, and the record must be from this cycle.

### v2.5 — "Engine 4 memory" rule sheet (DRAFT for owner OK, Dec 20 2026)

From: Claude Engine 6 Manager. Source: Engine 20's backtest finding (`claude/ENGINE20_TO_ENGINE4_ENGINE6_E4_MEMORY_FIX_2026-12-20.md`). Owner asked for this sheet on Dec 20 at 21:05 AZ.
Status: **switch OFF by default. Nothing goes live without Brian's OK.**

#### The problem in plain words
Volume often comes first. Engine 4 sees BUYERS at the zone, then the volume calms down and Engine 4 goes back to NONE. Then price takes and holds the midline, and Engine 3 says GO LONG 10–40 minutes later. Today Engine 6 needs Engine 4's side **at that same moment**, so the trade is skipped (Dec 17 03:20 and 07:10 LONG; price went on to 7375).

#### The rule
For a GO LONG, Engine 6 accepts Engine 4 **BUYERS**; for a GO SHORT, **SELLERS**. Either:
1. **Now:** Engine 4's current read confirms that side (today's rule, unchanged), or
2. **Memory (new):** Engine 4 confirmed that side **earlier in this same zone visit**, and all of these hold:
   - it was a real confirmation: two completed 5m bars in a row on that side, both inside the visit (the same test as a current read);
   - it confirmed **no more than 60 minutes ago** (and never in the future);
   - same zone visit, same candidate and same zone as Engine 3's GO;
   - Engine 4 itself is still healthy, fresh, and on the active visit right now;
   - **no newer opposite confirmation** in the visit (see question 2).

What doesn't change: Engine 3 must still give the GO (same entry area and cage); market only, inside the entry area; one trade per GO; all safety checks; Engine 26B, 7, 8 and 9 unchanged. SELLERS never confirms a LONG, and BUYERS never confirms a SHORT.

#### Who owns what
- **Engine 4 owns the memory.** It already keeps saved state for each visit (its own state file, survives restarts, and its replay step carries it). It publishes the facts on every read:
  `lastConfirmedBySide: { BUYERS: {side, confirmedAtBarCloseMs, bar1, bar2, visitId, candidateId, zoneId} | null, SELLERS: {...} | null }`
  This is the last confirmation on each side **in the current visit only**, cleared when a new visit starts. Engine 4 still says nothing about permission.
- **Engine 6 owns the rule:** the 60-minute window, same side, same visit, and whether opposite volume cancels. Engine 6 keeps no memory of its own, because a second copy in Engine 6 would drift from Engine 4 and get lost on restart.

#### ANSWERED (owner Dec 21 2026 09:18 AZ) — matches the live code, no change
1. **60 minutes: yes.** Counted from the 5m bar where Engine 4 confirmed (`confirmedAtBarCloseMs`).
2. **Newer opposite volume cancels: yes.** Only a full 2-bar confirmation of the other side in the same visit cancels; one opposite bar alone does not. Engine 4 confirming the opposite side right now also blocks.
Live since Dec 21 (#1013 + Engine 4 #1016, `ENGINE6_E4_MEMORY_ENABLED` ON per the owner's "make this week's Engine 4 code live").

#### Questions for Brian (as asked Dec 20)
1. **Window: 60 or 30 minutes?** The backtest: 60 min → 31 trades, +668.5 pts, profit factor 1.89. 30 min was also tried. Starting value: **60**.
2. **Does opposite volume cancel the memory?** Example: BUYERS at 02:50, then SELLERS at 03:10. My recommendation: **yes, a newer SELLERS confirmation cancels the BUYERS memory**, because the last real volume read was against the trade. The backtest did *not* cancel. Engine 20 should replay both before you choose.

#### Switch and order of work
1. Brian OKs this sheet (questions 1 and 2).
2. **Engine 4** publishes `lastConfirmedBySide` (Engine 4 Manager builds it, with tests; no change to Engine 4's own read).
3. **Engine 6** side is built: `ENGINE6_E4_MEMORY_ENABLED`, **OFF by default**. With Engine 4's field missing, it behaves exactly like today.
4. Engine 20 re-runs its window after #1009 (1m management): today's rule vs 60 vs 30, cancel vs no-cancel.
5. Brian decides. Nothing switches on without his word.

#### Reason codes Engine 6 shows
`engine4Source: CURRENT | MEMORY`, `engine4MemoryAtMs`, and when memory isn't usable one of: `ENGINE4_MEMORY_NOT_PUBLISHED`, `..._NONE_FOR_SIDE`, `..._VISITID_NOT_ENGINE3` (or CANDIDATEID / ZONEID), `..._TOO_OLD`, `..._TIME_INVALID`, `..._BAR_EVIDENCE_INVALID`, `..._CANCELLED_BY_NEWER_OPPOSITE`, `..._CANCELLED_BY_CURRENT_OPPOSITE`.

### v2.4 — Active Move veto OFF (owner Dec 20 2026 15:14 AZ: "Remove that rule for right now. We have to move on.")
- Engine 6 no longer blocks a trade against a running Engine 29 Active Move. With the veto off, Engine 6 does not read Engine 29 at all.
- Back on only with `ENGINE6_ACTIVE_MOVE_VETO_ENABLED=1` (unset = off). The code and tests for the veto stay, so it can return in one setting.
- Engine 6 still requires Engine 3 v8 GO + Engine 4 v8 same-visit confirmation, live price inside the entry area (market only), one entry per GO, the same-cycle final checks and all inherited safety.
- Engine 3 v8's own cage still has its Active Move lock (Engine 3's rule, not changed here).

### v2.3 — MARKET ONLY for the Sunday Dec 20 paper launch (owner Dec 19; Engine 8 agreed, #629 7873690822)
- ChatGPT's re-audit of #972 (A–D) showed the limit path is not safe yet. Limit orders move to **Engine 8** (working order, fill proof, booking, Ironbeam limit copy), rebuilt from a rule sheet and audited before use.
- Engine 6 v2.3: inside the entry area → MARKET; **past it → no order for now**; moved against → no order. One entry per GO (no Strategy 1 PAPER entry since the GO started; unreadable trade history = no entry).
- No dependence on `ENGINE6_GO_LIMIT_BACKUP_ENABLED` (must stay OFF). While v2 is ON the old GO-limit backup never evaluates or places anything (`engine6V2GoLimitSlot`).
- Engine 6's working-order code from v2.2 is removed; `workingOrder.js` is back to main.
- **E (final permit):** the record must be final, schema-correct and built from THIS cycle's Engine 3 v8 record (same `asOfMs`, same contract / candidate / zone / visit, same GO key and side); not stale or future. The final Engine 26 candidate must be that one and still live (not terminal / inactive / invalidated).
- Receipt fields for Engine 8 (#629): `checkId`, `final`, `orderType`, `evaluatedAtMs`, `identity`, `side`, `goKey`. Stop and targets stay with Engine 26B / Engine 9; Engine 6 never makes geometry.

### Safety map (F06): what stops an entry, and where
| Check | Producer | Where it stops v2 |
|---|---|---|
| Kill switch | `ENGINE8_KILL_SWITCH` | v2 decision, final permission, working-order step, Engine 8 gateway |
| Engine 22 count killed / not read | Engine 3 v8 cage `ENGINE22_COUNT_OK` | E3 receipt (F05) |
| Candidate / location invalidation | `strategy1Phase4Contract.invalidation`, Engine 26 candidate | final permission (truth must be affirmatively false), v2 decision |
| Engine 26 stale / terminal / expired, count, operator, paper-only, E6/E7/E8 risk limits, blackout | built permission `blockers` | final permission (`isInheritedHardBlocker`) |
| Official geometry / stop / target | Engine 26B (needs the F01 marker) | before any ticket |
| Size and risk | Engine 7 | ticket |
| Management plan | Engine 9 (needs `locked`) | ticket |
| Duplicate / idempotency / one position / operator | Engine 8 gateway + executor | order and fill booking |
| Journal interlock | Engine 10 | after the fill |
Verified Dec 19 (open items stated plainly):
- **FOMC / CPI event blackout is NOT coded anywhere** (owner rule Dec 10, PR #733, "decided, not coded"). The `BLACKOUT` pattern in `isInheritedHardBlocker` matches nothing today. Engine 6 owns blocking new GOs in the window; build it before the next CPI (mid-January). Does not affect Dec 20.
- **Live price has no timestamp or contract of its own** (`engine1Context.meta.current_price`). Covered indirectly: Engine 3 v8 is unhealthy on stale 10m candles (`STALE_10M_CANDLES`), so a frozen feed produces no GO; the ES contract is checked on Engine 3's identity (`ES_CONTRACT_OVERRIDE` must be set, ESH7 now). A timestamped price is a follow-up.
- Session closed / weekend: Engine 3 v8 unhealthy (stale candles) → no GO (seen live Dec 19).

### Known gaps (not in this PR)
- Full chain fixture E26B → E7 → E9 → E8 READY not yet written as one test; E26B acceptance was verified by ChatGPT (#972 audit, F01 PASS). First real proof: Sunday paper with Ironbeam off.
- **Ironbeam copy of a limit fill is still a MARKET bracket** (`ironbeamMirror.js`), placed within 2 min of the PAPER fill. PR B changes it to a LIMIT at the same price. Do not turn on Ironbeam LIVE for v2 limit entries before PR B.
- Engine 3 v8 takes its `identity.contract` from the Engine 29 feed; if that feed is missing the contract is null and Engine 6 blocks (identity missing). Asked the Engine 3 Manager to source it from the ES price feed (#446).
- Engine 4 publishes no contract; its candidate/zone/visit are compared, the contract is checked once on Engine 3's identity.

---

## History: research core (ChatGPT Engine 6 Manager, #959)

## Owner-approved scope for programming

Dec 18: "sir u are just confimring is price heading in right direction and agree with 3 an 4"; "you are the finaly authority is trade allowed"; "lets hold off off on the 50-61 es master rule"; "we cant make them to strict or we never make a trade"; "start programming".

Dec 17: do not short a running UP move or long a running DOWN move; fading, ended and stale moves do not cast that veto. Must pass replay over past months before gaining authority.

Design discussion and Engine 3 coordination: issue #446, comments 7847829978 and 7847918730. Owner clarification of Dec 18 11:05 AZ (issue #960 comment 7849119896): yes to E3/E4-qualified trades on sideways days without a running move; Engine 29 v2 Active Move is the proposed veto source, subject to replay and owner authorization. At 11:08 AZ (comment 7849204693), the owner confirmed the AI helps Engine 3 make its GO signal only; Engine 6 has no AI vote. These answers supersede the stricter fallback in the original draft. Nothing here confers production authority.

### Purpose and boundary

Engine 26 identifies the eligible location; Engine 3 qualifies LONG/SHORT at the zone; Engine 4 independently confirms participation. Engine 6 alone decides permission for a proposed new Strategy 1 ES PAPER entry; it cannot originate or flip a call. Engine 8 still controls execution. Engine 7/8/9/10 and independent risk/operator/identity/invalidation checks are never replaced or bypassed. No changes to open-position management, stops, targets, orders, account permissions or the production GO lock.

The root cause: the current Strategy 1 final permission uses E3/E4/26 qualification but Engine 29 remains read-only advisory. The Dec 17 archived countertrend example is evidence, not grounds for a single-case patch. The existing permission lock can restore an earlier approval; final denial must win in future integration. This commit deliberately does not wire or modify the lock.

### Research decision sheet (pure shadow core)

Evaluate only when the independent E3 and E4 reports exist for the same live candidate, zone, visit, ES contract and Strategy 1; E3 says GO with entry eligible, E4 confirms the same side, and all existing new-entry safety checks have passed. Use completed evidence and source validity at the decision timestamp. No added E3 hold or E4 volume rules.

1. **Default B — fresh RUNNING UP/DOWN:** opposite the qualified side means WOULD_STAND_DOWN (OPPOSES_RUNNING_ACTIVE_MOVE); aligned means WOULD_ALLOW (ALIGNED_WITH_RUNNING_ACTIVE_MOVE). No extra 10m wait, including when the Live 10m card shows a pullback or an opposite impulse.
2. **Default B — anything other than a fresh opposite RUNNING move:** WOULD_ALLOW if E3/E4 and existing safety passed. FADING, ended, NONE/NEGOTIATING, INSIDE_RANGE, STALLED_IN_RANGE, stale, missing, malformed and wrong-contract Active Move evidence do not veto. Log NO_RUNNING_MOVE or ACTIVE_MOVE_UNAVAILABLE, with source diagnostic and marketVote=ABSTAINS (not positive confirmation). There is no separate range-day filter, extra structure check, or 10m positive-proof lock in the default. Never bypass a missing/ineligible E3/E4 or safety receipt.
3. **Replay-only D — TEN_MIN_PROOF:** separate named function, not selectable by an input flag or available to the live pipeline. Same running-move veto, then require a fresh Live 10m IMPULSE/HOLDING aligned with the candidate when the parent isn't running. For a known fresh opposite non-running parent, require E3's own completed structural break inside the same candidate/visit, after both visit start and parent establishment. Missing structural identity/time means variant D waits. Exact normalized fields provisional until E3/E29 contracts are confirmed. This variant measures the opportunity cost of stricter proof, not an owner-approved trade rule.
4. **ES Master 50–61:** deferred; no vote, no blocking, no wider substitute. Live 10m, 30m, 1h, range, squeeze, traps and other market facts do not add default vetoes. No AI input.
5. **No live power:** publish only a research receipt (WOULD_ALLOW / WOULD_STAND_DOWN) with an explicit variant and marketVote (SUPPORTS / OPPOSES / ABSTAINS); never official permission, executable state, an order, or an entry veto. No runtime importer, switch, routes, network calls or persistent state. The old path is untouched until separate approved integration.

### Normalized shadow input contract (not yet a live adapter)

`engine6.directionRebuild.input.v1`, decision `asOfMs`, and a common identity: ES, Strategy 1, contract, candidate, zone and visit. E3, E4 and safety receipts repeat that full identity; market receipts repeat ES/contract. Each receipt carries source, healthy=true, completedEvidence=true (for market/E3/E4), `publishedAtMs`, `lastCompletedAtMs` where relevant, and `validUntilMs` supplied by the trusted producer adapter from its documented freshness limits. No inferred/default TTL; at decision time never use future, expired or malformed receipts; an explicit stale flag disqualifies. Validity is checked again inside the pure evaluator, not just in the adapter.

- E3: source ENGINE3_REBUILD, direction, go, entryOk; variant D only: visitStartedAtMs and structureBreak {confirmed, direction, completedAtMs, visitId, candidateId}. This is a proposed normalized interface, NOT the actual new E3 schema; exact mappings remain pending. The E3 manager still needs to provide exact output fields, evidence times and IDs. Engine 6 does not recreate its swing algorithm or assign a new ATR threshold.
- E4: source ENGINE4, confirmed, direction; independent same-visit volume receipt.
- Safety: source ENGINE6_ENTRY_SAFETY, clear, validated; full identity and fresh publication/expiry. The adapter must include **all** inherited hard safety obligations and must not treat earlier GO as proof. Not yet wired; unclear or absent safety cannot yield a positive result.
- Active Move: source ENGINE29_ACTIVE_MOVE_V2; state UP/DOWN/NONE, phase RUNNING/FADING/INSIDE_RANGE/STALLED_IN_RANGE/NEGOTIATING or null for NONE; `stale` is explicit. Only exact supported combinations count. Variant D only: establishedAtMs for the current parent. The proposed PR #938 v3 card is deliberately excluded until reviewed.
- Live 10m: source ENGINE29_LIVE_10M_V2, direction UP/DOWN/null, state IMPULSE/HOLDING/PULLBACK/CONSOLIDATING/RANGE/NO_MOVE/UNAVAILABLE. Diagnostic only in the default. A directional value while in RANGE is not a positive vote for variant D.

Sources must be independent; adapters must map exact named, versioned source records and validate contract basis and completion times, not manufacture proof from E3 direction. This is a synthetic contract to coordinate with E3/E4/E29; mapping, freshness policies, and final integration will be reviewed separately.

## True historical test — not authorized/run yet

**Proposed test sheet (requires separate owner approval; no replay started).**

- Question: on the identical real Strategy 1 zone candidates, does the running-move veto stop more losing entries than it loses winning opportunities, net of execution costs, without excessive post-turn delay?
- Candidates: actual point-in-time E3 GO/entry-eligible + same-side E4 confirmation + inherited safety clear, same entry/stop/target and costs assumptions across variants. Keep the candidate universe fixed; distinguish candidate-level outcomes from sequential one-position-at-a-time strategy results.
- Comparisons: A = existing permission baseline; B = default veto-only; C = proposed early-release after two finished 30m bars without a new best (separate research, not implemented or approved); D = stricter TEN_MIN_PROOF research evaluator. No tuning on the holdout. Exact fill assumptions, minimum sample and acceptance numbers remain owner decisions.
- History: verify multi-month coverage first (rallies, selloffs, range/chop; RTH/Globex; long/short). Reconstruct E29 v2 phase from completed 30m/5m candles and point-in-time memory, since stored direction segments alone do not encode phase. Label reconstructed rows; no lookahead, mixed contracts, or assumed original receipts. Reserve the latest four weeks as an untouched holdout, subject to actual data coverage; report Dec 17 separately rather than using it to tune.
- Score: baseline vs variants, candidates/trades, winners kept or blocked, losers stopped, net points with identical fill/cost assumptions, drawdown, profit factor, and missing/stale source counts. Segment RTH/Globex, range/trend, long/short.
- **Post-turn veto duration:** identify each move's best price using ex-post labels for scoring only (first occurrence of the final best within that move, on completed bars). Track how many minutes and ES points price moved back from that best while the original opposite-veto condition persisted, until release; report both at each vetoed candidate after the best and at guard release, plus count profitable reversal candidates blocked. Record censored moves (session/contract/data cutoff) separately. Never expose the ex-post best to the decision engine. This specifically tests the risk that RUNNING persists until a large give-back.
- Owner approves the completed sheet and acceptance bar before any historical run; no historical performance claim. Live shadow duration and promotion require owner decision and independent exact-head audit.

The synthetic tests check the contract, directional symmetry and failure modes only. They do **not** prove the current live approval lock or GO-limit backup cannot resurrect a veto. Separate integration PR: after the existing finalPermission / lock resolution, before downstream ticketing, the new direction denial must set allowed=false and clear the ticket; never store a denied entry via rememberEngine6ApprovedPaperPermission, never add the direction blocker to RETEST_OVERRIDABLE_BLOCKERS. Test the actual GO lock and GO-limit backup paths with regressions. Preserve every inherited safety rule and existing open-trade handling. No integration, merge, deploy, switches, or real authority in this draft.

## Files

- `services/core/logic/engine6/directionRebuild/evaluateDirectionPermission.js` — pure new evaluator.
- `services/core/tests/engine6DirectionRebuild.test.js` — synthetic contract tests.
- `services/core/logic/engine6/v2/engine6V2.js` — v2 adapters, cycle decision, permission.
- `services/core/tests/engine6V2Wiring.test.js` — v2 synthetic tests (order rule, market rule, Engine 4 identity, safety, working order, permission, fill hand-off).
- `.github/workflows/engine6-direction-rebuild.yml` — synthetic test CI.
