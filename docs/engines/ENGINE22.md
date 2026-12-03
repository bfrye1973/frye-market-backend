# Engine 22: Elliott Wave authority (seven degrees)

**Rulebook first:** `docs/engine22/WAVE_RULES.md` (Part B: authority, core rules, every corrective leg subdivides, Fib method, data/timing, kill rules, confluence, current count). Every new owner rule goes there first, then into the code.

**Purpose:** owner-selected Elliott Wave counts across Primary, Intermediate, Minor, Minute, Subminute, Micro and Submicro. Shown on the Strategies cards. Research only: Engine 22 never creates trade permission (Engine 6 authority unchanged).

**Code:** `services/core/logic/engine22/wave/` (cards fed by `buildCurrentWavelength.js`; owner research builders `buildOwnerWaveRoadmapV1.js`, `buildOwnerNov29LowerDegreeResearchV1.js`; invalidation strip `buildHigherDegreeBearishProtectionV1.js`). Frontend: `Frye-Dashboard/src/pages/rows/RowChart/overlays/Engine22MarketStructureCard.jsx`.

**Owner anchors (single source, A6):** `services/core/data/engine22/owner-anchors.json`, read by `logic/engine22/anchors/readOwnerAnchorsV1.js` (validated; on any error the cards use built-in values, report `anchorSource: FALLBACK_BUILT_IN` and log one warning). Read once per process: an edit takes effect after deploy/restart. `scripts/engine22SheetRowsFromAnchors.js` prints append-only History rows plus `mismatches` and `skipped` (time-conflict anchors); it never calls Google.

**Wave history:** Google Sheet "Engine22 Seven Degree Elliott Wave Master — Nov 2026" (ID `1oLsBV4Hbzg-6jApd2k960XU_CTxmCQwAxFcot4yQKJc`). There are `[Degree] Current` (A:E) and `[Degree] History` (A:F) tabs. History is append-only by discipline (not enforced): add a new row with source and status, and never edit old rows. Edits are manual or made through the connector; no backend writer.


**Auto-transition (A11, issue #479, owner Option A 2026-12-01):** `owner-anchors.json` → `transitionRules[]`: an owner count with its kill rule (`10m` `CLOSE_ABOVE`/`CLOSE_BELOW` a price, from `watchFromUtc`) and a pre-registered alternate (`W2_COMPLETE_W3_UP`). Each snapshot (`logic/engine22/transition/evaluateOwnerTransitionsV1.js`) checks **closed** 10m bars. On a break, the owner count is marked INVALIDATED and the alternate is published as `transitionState: PROPOSED_PENDING_OWNER`. Cards and map label it "ALTERNATE PROPOSED, needs owner confirm". Engine 6 advisory shows it as unconfirmed; permission is unchanged. The proposal is stored in `/var/data/replay/engine22-owner-transitions.json` (`ENGINE22_TRANSITION_STATE_PATH`). Wave-read events: `OWNER_COUNT_INVALIDATED`, `TRANSITION_PROPOSED`, `TRANSITION_CONFIRMED`.
- **Nesting (owner rule 2026-12-01 11:25 AZ: five Submicro waves make one Micro wave):** when the owner marks a `submicro.w5.end` anchor (with `parentWave` and `parentWaveStart`), the engine proposes "Micro Wn complete; next Micro wave" as PROPOSED_PENDING_OWNER, with retracement levels for a W2/W4 next. Confirm/reject go through the same Action, which records `nestingDecisions[]` and, on confirm, a Micro wave-end anchor. Optional `submicro.sequence.origin` starts a new Submicro W1 at the parent wave start (no targets until the owner marks the W1 high). Neither role is set in the live file yet, because the owner's degree mapping is pending.
- **Review fixes (#481 HOLD):**
  - Each rule fires at most once: the earliest kill is stored per rule, and the alert is deduped per rule.
  - Each degree shows `watching` / `watchStatus`, which is `NO_KILL_RULE_REGISTERED` when no armed rule (`countAnchorIds`) matches the count shown.
  - A confirmation shows CONFIRMED only for the count it produced (`resultAnchorIds`), from `decidedAtUtc` on.
  - Published map nodes stay inside the wave-history journal contract.
- **When a confirm takes effect:** from the Action's `decidedAtUtc` (the moment the owner commented `confirm`/`reject`), written into the PR. It does **not** take effect at the PR merge. Cards evaluated after `decidedAtUtc` show the decision once the merged file is deployed; earlier evaluations keep the PROPOSED view. A confirm never changes an anchor's `decisionDate` (`supersededOn` records the day).
- **Kill rules in force (registered 2026-12-01, armed 19:26Z):**
  - Submicro: a closed 10m bar below 7223.50 invalidates Submicro W3. Alternate "Submicro W2 extending deeper (W3 not started)", with watch levels 0.618 = 7133.25 and 0.786 = 7077.00. A confirm ends the Submicro W2-low slice at the decision.
  - Micro: a closed 10m bar below 6982.75 invalidates Micro W3. Alternate "Micro count invalid; Primary ⑤ in question, back to the 6899 structural reference". A confirm records the decision only.
  - Alternate types: `W2_COMPLETE_W3_UP`, `W2_EXTENDING`, `COUNT_INVALID`.
- **After an owner confirm (follow-up):**
  - Confirmed `COUNT_INVALID`: the card shows `ownerCountStatus: INVALIDATED_CONFIRMED` with the structural reference (6899 for Micro), no W3 targets (kept as `invalidatedCountLevels`), and "COUNT INVALID (OWNER mm/dd) — RECOUNT PENDING". This holds until the owner marks a recount (a new W2-low slice).
  - Confirmed `W2_EXTENDING`: the W2-developing card keeps the owner watch levels (`confirmedAlternate.watchLevels`).
  - Both apply from `decidedAtUtc` on; earlier cards are unchanged.
- **Pushover:** one alert per rule, sent only for live evaluations. It needs `ENGINE22_TRANSITION_ALERTS_ENABLED=YES` (default off) **and** the existing `PUSHOVER_ENABLED=1` + keys. Keys stay in Render env only. The alert link opens a prefilled GitHub issue.
- **Confirm:** the owner submits that issue and then comments exactly `confirm` or `reject`. `.github/workflows/engine22-transition-confirm.yml` acts only when both the issue author and the comment author are the owner. It runs `scripts/engine22ApplyTransitionDecision.js` and opens a PR labeled `owner-merge`. It never merges. A PR opened with the Actions token does not trigger CI on its own; re-run checks or push to it.


**Fib maps for a developing W3 (A12, owner 2026-12-01; from `DUAL_FIB_FROM_UTC` 2026-12-01T21:30Z):** Micro/Submicro W3 cards keep the locked W2 retracement map (`retracementLevels`: 0.236–0.786 from the W1 high) and the provisional W3 extension map (`levels`: W2 low + W1 × 0.382–2.0). Both come from `microV2/buildMicroW2W3TransitionFibs.js`, with the same ratios for every degree (the 2.618 Micro target is dropped). Touches use the A8 layer. Method and worked example: `docs/engine22/WAVE_READ_PLAYBOOK.md`.

**W4 after an owner W3 high (A14, owner 2026-12-01; from 2026-12-02T00:00Z):** optional card roles `micro.w3.high` / `submicro.w3.high` (fail closed: above the W2 low and after it). The card switches to `W4_DOWN_DEVELOPING`: W4 retracement (0.236/0.382 primary, 0.5 secondary, 0.618 reference; closed-bar lows from the W3-high time), hard floor = W1 high (overlap rule), count-break-zone tags, W3 map kept as history. W4 kill rules (`COUNT_INVALID` overlap, new `W3_EXTENDING` type) replace the W3 rule; cards show "KILL RULE ARMED". Automatic W3-end proposal (`transition/evaluateW3EndProposalV1.js`): test (a) or (b) on closed bars → PROPOSED "W3 END PROPOSED <price> — W4 DOWN (needs owner confirm)"; owner confirm adds the W3-high anchor. Never auto-confirmed. Details: `docs/engine22/WAVE_READ_PLAYBOOK.md`.

**Every corrective leg subdivides (A18, owner rule 2026-12-02; WAVE_RULES.md section 3):** `logic/engine22/legs/buildCorrectionInnerLegsV1.js`, called from the transition layer. On a developing W2/W4 card it publishes `legs.{A,B,C}` (status DEVELOPING / INNER_C_IN_PROGRESS / COMPLETE_PENDING_OWNER / COMPLETE_OWNER_MARKED, `inner.a/b/c`, inner c targets = inner b ± inner a × 1.0/1.272/1.618, clusters within 3 pts of the bigger-leg targets) from closed 10m bars, and `correctionEnd` (BLOCKED / NOT_MET / PROPOSED_NEEDS_OWNER_CONFIRM). A "W2/W4 complete" proposal needs every leg's inner pattern done, a valid inner count (C's inner b above the B high = invalid) and C ≥ 1.0 × A; even then it is a card proposal only (owner confirms by marking the C low). In the A15 dual view, C targets from an auto B high wait until B's inner a-b-c is done. Inner pivots persist as point-in-time checkpoints (closed bars only, every 30 min + last bar; per leg start/end) in `<transition store>-inner-legs.json`, so a leg stays readable after its start leaves the ~120-bar window (`coverage: STORE_RESUMED`); the turn-up test result is stored per C extreme. Armed from `A18_INNER_LEGS_FROM_UTC` 2026-12-03T00:00Z (earlier views byte-identical). Also in wave-read-inputs `fibLevels.<degree>.legs` / `correctionEnd`.

## Team (owner decision 2026-11-30)
Manager: Claude (`.claude/agents/engine22-manager.md`). Developers: **Wave Reader** (pivots, counts, rules, Fib, invalidation) **Scorer/Calibrator** (guideline score, forecast ledger, outcomes, calibration) and **Recorder** (one owner-anchor file, card + Sheet sync every 2 h in session and after the close). **Independent reviewer** checks every PR head. Status and queue: `docs/engine22/STATE.md`. Decisions: `docs/engine22/OWNER_DECISIONS.md`.

The constant reading is **code** (runs every bar, same rules every time). AI agents build, improve and audit it, and later run a scheduled review in session hours. The engine proposes counts; the owner approves labels.

**Probabilities:** a guideline score is not a probability. A count is shown as a percentage only after it is calibrated on logged outcomes (default at least 50 cases per pattern), with the sample size shown. Until then: `NOT CALIBRATED`.

## Locked decisions (owner)
- **2026-11-29: wick extremes for every degree** (no body-only pivots).
- **2026-11-29: Intermediate structural reference 6899** (W1 origin = Primary W4 low, 2026-11-20). Was 6407.
- **2026-11-29: Primary structural reference 4807** (W1 high / W4 overlap line). Was 5182 (old W4 low 2025-04-09).
- **2026-11-29: Minor W1 low = 6899 (wick)**; W1 high 7314.25 (11/23 08:30); W2 low 6982.75 (11/25 07:30).
- **2026-11-29: Micro W1 = 6982.75 → 7340.50**; Submicro W1 = 7005.25 → 7340.50. **W2 DOWN is not complete** at either degree. Cards show W2 retracement support in the Intermediate-card layout.
- **2026-12-01: Micro + Submicro W2 complete at 7223.50** (11/27 08:00 AZ), W3 UP; structural reference 7223.50, early warning 7359.25; expanded flat superseded (issue #479).
- **2026-12-01 11:31 AZ: degree mapping.** Micro W1 6899 → 7314.25, W2 6982.75, W3 UP (targets 7398.00 / 7654.50 / 8069.75, invalid below 6982.75). Submicro W2 7223.50 inside Micro W3 (targets 7558.75 / 7650.00 / 7766.00, early warning 7359.25). Point in time: an anchor file role can keep earlier anchors (`SUPERSEDED` + `supersededFromUtc`) so Replay shows what was in force then; cards use `cardAnchorsAt(t)`.

## Open
- Nov 23 Minor History rows call the Nov 20 low "Minor W2 6900", while the Nov 29 notes call it Minor W1 low. Label to reconcile.
- Contract-basis tags on all anchors before the Dec 13 roll (see Engine 11 rollover proposal).
- 10 pre-existing failing `engine22*` tests on main (unrelated to Nov 29 changes).
