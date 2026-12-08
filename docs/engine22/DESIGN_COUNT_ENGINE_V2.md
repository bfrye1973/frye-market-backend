# Engine 22 — Count Engine v2 and bot redesign (DESIGN, for owner approval)

**Status:** APPROVED by the owner 2026-12-08 07:30 AZ ("perfect lets go", all §9 recommendations). Revision 3 (Sentinel PASS WITH FIXES, fixes applied). Nothing here is built. The owner approves it, then it is built in phases, each with its own PR, CI, Sentinel review and owner merge.
**Owner:** Brian · **Author:** Navigator (Engine 22 lead) · **Date:** 2026-12-08
**Why (owner, 12/08 07:00 AZ):** "you just keep giving band-aid fix rules over and over, which is not the true long-term fix to really help these bots learn efficiently and understand the system."

Research only. Engine 22 never says buy or sell and never gives Engine 6 permission. Every wave label stays the owner's call.

---

## 1. The problem, with evidence

We fix symptoms one at a time. The same pattern shows up in four places.

| Where | What happens today | Evidence (Nov 28 – Dec 8, checked by Sentinel) |
|---|---|---|
| **Card code** | Owner recounts get count-specific builders and stage names. | About 15 stage names in one 1,380-line file (`buildOwnerNov29LowerDegreeResearchV1.js`), plus four count-specific builders: `buildMinuteW4Recount1206V1`, `buildMinuteW2Recount1207V1`, `buildMinuteIiiSubmicro2Cards1208V1` and `minuteW2CWaveEndV1.js`. 37 commits to Engine 22 logic in 10 days. |
| **Anchor roles** | Role names are invented per count. | 33 card roles in `owner-anchors.json` (61 anchors, 79 different keys), e.g. `submicro.w1.high` and `submicro.s1.high`, `minute.w2.low` and `minute.w2.c.low`. |
| **Bot prompts** | Each of the 3 wave bots carries hand-typed counts, prices, retired counts and lessons, rewritten by hand after every recount. | Prompts rewritten many times since 12/01; they went stale (C low 7241.25 kept after price went lower). Lessons are a growing list (14). |
| **Rules** | Rules are spread across the rulebook, playbook, prompts, Learner Handbook and Sheet, and the rulebook mixes rules with the live count. | WAVE_RULES.md §8 / 8c / 8d hold counts; real rules are mixed into them (8a W5 inner retrace, 8b degree ladder and colours, 8d "a wave in motion shows only its own fibs" and the wick-vs-close rule). |

**Result:** bots, cards and rulebook can disagree; a lesson only helps the wave it was written for; every recount costs a PR, a review and a prompt edit.

## 2. The idea in one line

**Rules are written once as general principles. The count is data. One engine applies the rules to the count for every degree. Bots and cards only read what that engine publishes.**

```
 OWNER                    RULES (docs)              COUNT (data)
   │ labels waves           WAVE_RULES.md             count tree (owner-anchors, address field)
   │ approves rules         principles P1–P13         every degree, every wave point
   ▼                        no live count, no prices  point in time slices, contract tagged
 ┌──────────────────────────────────────────────────────────────┐
 │  COUNT ENGINE v2 = Engine 22 V3 canonical structure, extended │
 │  for every degree, on every closed 10m bar, from V2_FROM_UTC: │
 │  active wave · fib map · hard limit · completion levels ·     │
 │  kill/confirm + status · running extreme · touches ·          │
 │  wave-end states · rule checks · transitions · count gate     │
 └──────────────────────────────────────────────────────────────┘
        │ one published object per degree (engine22.degreeCard.v2)
        ├── Strategy cards (one generic card layout)      ├── Count gate (C1) → Engine 6 check (#673, switch OFF by default)
        ├── wave-read-inputs (bots, Learner)              ├── Phone alerts (one path, persisted ids)
        ├── Chart nodes (owner preview first)             ├── Sheet sync, Scorer
        └── Engines 3 / 4 shared reader (golden-fixture parity; any change = permission change, own PR)
```

## 3. Layer 1 — Rules as principles

WAVE_RULES.md is rewritten as principles that apply to **every degree, every wave, up or down**. The live count moves out (to the count file, the Sheet and the dashboard). Rule text that lives inside today's count sections (8a, 8b, 8d) moves into the principles; nothing is deleted. Each principle has an ID that bots, the Learner and the code cite. §1 (authority) and §9 (records, Sheet append-only) stay as rulebook sections. Operational alert settings (priority env vars, test alert, Pushover switches) move to `docs/engines/ENGINE22.md`.

| ID | Principle | Today's source (kept, not changed unless the owner decides in §9) |
|---|---|---|
| P1 | **Core rules, never broken:** W2 never past the W1 start. W3 never the shortest; if W3 < W1 then W5 < W3. W4 never closes into W1 (else invalid or diagonal). Zigzag B inside A; flat B may pass the A start, expanded-flat B 123.6–138.2% of A, up to 161.8%. Five waves of one degree = one wave of the next. A break = owner recounts. A diagonal only with every diagonal check (wedge, zigzag legs, contracting, 3<1, 5<3) **and** the owner. **Owner-accepted overlap:** the check shows `ACCEPTED_BY_OWNER`, and the W4 floor/kill = the C low (lower rows "count dead"). | §2, §4a, Lesson #3, #10 (overlap = recount) |
| P2 | **Structure:** impulses subdivide into 5; every corrective leg (A, B, C) subdivides. A leg is complete only when its inner pattern is done; C's inner b stays inside the B extreme. "Leg complete" / "correction complete" proposals are blocked until A18 allows them. | §3, A18 |
| P3 | **One Fibonacci method, all degrees, round to 0.25:** W2 = retrace of W1 (0.236 / 0.382 / 0.5 / 0.618 / 0.786); W3 = W2 low + W1 × 0.382 / 0.5 / 0.618 / 1.0 / 1.272 / 1.618 / 2.0 / 2.618; W4 = retrace of W3 (0.236 / 0.382 primary, 0.5 secondary), hard limit = W1 top; W5 = projections incl. (i)×0.618, (i) start→(iii) end ×0.618, (i)×1.0, and the shrinking-waves cap; C = B ± A × 0.618 / 1.0 / 1.272 / 1.618 / 2.0 / 2.618, shown only as a tag on the retrace level within 3.00 pts; inner c = inner b ± inner a × 1.0 / 1.272 / 1.618. Fast degrees: Submicro primary 0.236 / 0.382 / 0.5; Micro 0.382 / 0.5 / 0.618. A level is TOUCHED at the close of the first closed bar that reached it; levels passed during W2 stay green. **A wave in motion shows only its own fibs, plus one NEXT row** for the wave after it. W5 inner retrace and the diagonal inner-4 hard limit as in 8a. | §4, §4a, §3, 8a, 8d |
| P4 | **Lifecycle:** every wave point is RUNNING → CANDIDATE → CONFIRMED (owner only) or KILLED. Nothing auto-confirms. The bear case is stated first in every read. | Lessons #2/#4, #8, §6 |
| P5 | **Completion levels, every wave end, every degree** (owner 12/08). Definition and cases in §5.3. | Owner 12/08 |
| P6 | **Wave-end states:** (a) **APPROACH** (today's §6b siren): the running extreme is within 3.00 pts of a target level and the minimum ratio is met: for a C end, C ≥ 1.0 × A (as §6b); for a W2/W4 end, the P7 minimum depth; for a W3 end, a P3 extension rung ≥ 1.0 × W1; for a W5 end, a P3 W5 projection (inside the shrinking-waves cap). (b) **REACTION** (owner 12/08): APPROACH plus the price left the zone with a strong reaction (§5.4 numbers). Both are CANDIDATE, never CONFIRMED. | §6b, owner 12/08 |
| P7 | **Confirming a correction end** (approved #2/#4/#6 with fixes, 12/06): C ≥ 0.618 × A lets a correction end be a CANDIDATE; a **complete** correction needs C ≥ about 1.0 × A (rulebook §3), C's own a-b-c, and a 10m close beyond B. Both thresholds kept, each for its purpose. **Minimum depth:** W2 ≥ 0.382 of W1; W4 ≥ 0.236 of W3 (main 0.382). An impulse end is confirmed only when price breaks its own wave 4. | Lessons #2/#4/#6, Handbook Part 5 |
| P8 | **Higher degree leads.** Check the next degree up before calling a new extreme B (#1). A failed retest of the prior high at a zone midline is probably B (#5). Inside W3, test a clear dip + new high as ④/⑤ (#10). Shrinking waves: 3 < 1 → small 5; a new high then a break of 4 ends the impulse (#11). | Lessons #1, #5, #8, #10, #11 |
| P9 | **Kill, confirm, alternate:** every live count at every degree has a kill line (10m close), a confirm condition and a pre-set alternate. A fired kill shows "ALTERNATE PROPOSED, needs owner confirm". | §6 |
| P10 | **Rule C1, copied whole from §6a:** all 8 items (incl. "wave extending" kills count; retired counts never count; scale-ins = new trades; open trades keep stops; no timer; skip log + win rate with/without gate; phase 2 outside shock; contract roll hold). | §6a |
| P11 | **Confluence:** a fib level within 3.00 pts of the **Engine 26** zone midline, with price within 3.00, = HIGH CONFLUENCE (flag, not calibrated). | §7 |
| P12 | **Data and timing:** wick extremes for pivots; closed 10m bars for every touch, kill and confirm; a wick past a line is a flag, a close past it is the break; point in time; no lookahead; contract guard; AZ times parsed at fixed −07:00. | §5, 8d |
| P13 | **Pending, not yet rules** (listed so nothing is lost, each waits for the owner): #7 risk-off flag (= C1 phase 2, needs its own design and cost OK); #12 degree size/time test (Learner proposal); "wave 1 starts at the end of the last finished correction" and "when a count breaks, move labels up a degree / recount at the higher degree first" (Learner Run 9 wording, pending owner review). | Lessons #7, #12, LEARNING_LOG Run 9 |

**Lessons stop being instructions.** The Lessons Learned tab stays as evidence (what happened, why), each row linked to the principle it changed. A new lesson either changes a principle (owner approves the wording) or is a case study. Bots read principles, never the lesson list.

## 4. Layer 2 — The count is data

`owner-anchors.json` keeps everything it has today (slices with `publishFromUtc` / `supersededFromUtc`, `id`, `source`, `sourceId`, `basis`, `sourceContract`, `loggedInSheet`, `replacesAnchor` / `supersededBy`, `supersededCounts`, `retiredRoles`, `transitionRules`). Each anchor gains **one new field, `address`**, and nothing existing is rewritten:

```json
{ "id": "minute-w2-c-low-7209-50", "address": "minute.2.C.low",
  "price": 7209.50, "dateAz": "2026-12-07", "timeAz": "12:50",
  "sourceContract": "ESZ6", "recordStatus": "OWNER_APPROVED", "pointState": "CANDIDATE",
  "publishFromUtc": "2026-12-08T13:12:00Z", "legacy": { "cardRole": "minute.w2.c.low" } }
```

- **Address** `<degree>.<wave>[.<leg>[.<inner>]].<end>`: waves `0–5`, legs `A/B/C` (and `W/X/Y`), inner `a/b/c` or `1–5`. Examples: `minute.1.high`, `minute.2.C.low`, `submicro.1.high`, `submicro.2.low`. One vocabulary, the same degree names as V3 (Primary, Intermediate, Minor, Minute, Subminute, Micro, Submicro).
- **Two status fields, never mixed:** `recordStatus` (OWNER_APPROVED / SUPERSEDED, with its times) is about the record; `pointState` (RUNNING / CANDIDATE / CONFIRMED / KILLED / RETIRED) is about the wave point.
- **`sourceContract` is required.** No converter or parity work compares prices across the ESZ6→ESH7 roll (Dec 11–18) without the owner-approved adjustment; C1 item 8 holds the gate until the count is re-registered.
- **Owner pattern flag** per correction (`ZIGZAG`, `FLAT`, `EXPANDED_FLAT`, `DIAGONAL`, …) because hard limits differ.
- **Transition rules become generic data:** each live count carries its kill, confirm and alternate as data (today's 11 count-specific `transitionRules` convert to this form).
- **Converter (P2):** adds `address` and copies the original record unchanged under `legacy`; superseded slices are never rewritten. Roles with no wave address (`primary/intermediate.structuralReference`, `submicro.w4.first.low`, `submicro.w5.inner1.high`, the `minute.w2.low` vs `minute.w2.c.low` pair) go on an explicit **UNMAPPED** list for owner review.
- **A recount after P4 is a data edit,** done by the Recorder from the owner's words, reviewed, and appended to the Sheet.

## 5. Layer 3 — Count Engine v2

### 5.1 Where it lives: extend V3, don't add a third structure
Engine 22 already has **V3** (`logic/engine22/v3/`, `engine22.canonicalStructure.v3`: seven degrees with parents, anchor states, `verifyWaveCompletion`, `evaluateReversalRule`, `projectDegreeFib`, wired as a shadow through `buildEngine22V3OwnerBootstrap`) and **microV2** (canonical Micro state and event stream). v2 **extends V3** instead of adding a third canonical structure:
- add corrective legs (A/B/C, W/X/Y) and inner waves to V3's W1–W5 model;
- read the count tree (§4) as its input;
- add the computations in §5.2;
- microV2's useful pieces (W2/W3 transition fibs, midline confluence) become functions V3 calls; microV2 is frozen after P6.

### 5.2 What it computes for every degree, by rule

| Field | Rule |
|---|---|
| `activeWave`, `direction`, `pattern` | last points of the count tree; pattern from the owner flag |
| `fibMap` | P3, including the "own fibs + NEXT row" rule |
| `runningExtreme` | the extreme of a RUNNING point, stepped by closed 10m bars (generalises #662) |
| `touches` | first closed bar reaching a level; `touchedAt` = bar close, `touchBarStartUtc` kept |
| `completionLevels` | §5.3 |
| `waveEnd` | DEVELOPING / APPROACH / REACTION / CONFIRMED (owner) / KILLED (P6) |
| `confirmCheck` | P7 checklist with each item PASS / NOT YET |
| `innerLegs` | A18 output; gates any "complete" proposal |
| `ruleChecks` | P1, each PASS / FAIL / ACCEPTED_BY_OWNER with prices, plus a **parent check** (child state is consistent with the parent wave) |
| `killLine`, `confirmLine`, `alternate` | from the count data (owner values win); status WATCH / FIRED with the bar close |
| `transitions` | today's A11 logic (kill fired → alternate PROPOSED_PENDING_OWNER; W3-end proposal), now reading generic data |
| `confluence` | P11 with the Engine 26 zone passed in by the snapshot; `null` with a reason when no zone is available |
| `bearCase` | best alternate from the scanner, with its confirm/kill prices |
| `countGate` | OK / KILLED / UNKNOWN for the whole tree; same contract and byte-identical output as #672 |

Guarantees: point in time; closed bars only; results persisted (restart never re-alerts); one schema for every degree; fail closed (missing data → UNKNOWN, never a guess).

### 5.3 Completion levels (P5), defined precisely

For a wave end E at degree D:
1. **First move away** = wave 1 (or A) of the **child degree** that starts at E. Its end is known when (a) the owner marks it, or (b) a confirmed swing on **closed 10m bars** (V3 `detectSwingEvidence` / `evaluateReversalRule` on 10m, not the 5m scanner pivots) has pulled back at least **0.236 of that move** (default; owner may change; the Learner calibrates). Until then the levels are `PROVISIONAL` and move with the running extreme.
2. **Levels** (mirrored for tops):
   - **must hold** = E's extreme;
   - **best confirmation zone** = 0.5–0.618 retrace of the first move;
   - **deepest still OK** = 0.786;
   - **break that crosses** = the end of the first move.
3. **Statuses:** WATCH · HOLDING · TOUCHED · DEEP (between 0.786 and 1.0, still allowed) · BREACHED_BY_WICK (wick past must hold, close not) · BROKEN (10m close past must hold) · CROSSED (break level crossed on a 10m close). "Crossed" is never "confirmed": confirmation stays with P7 and the owner, and the owner's confirm line (for example 5 up + close > 7319.75) is shown separately.
4. **How hard "must hold" is, by case:**

| E is the end of | Next leg | Must hold is |
|---|---|---|
| a correction (W2, W4, or C of a larger wave) | impulse wave 1 | a **hard rule** (W2 never past the W1 start): BROKEN = count wrong |
| an impulse (W1, W3, W5) | correction A, then B | a hard rule only for a zigzag B; in a flat B may exceed it (up to 161.8% of A), so BROKEN = **warning**, owner decides |
| a correction leg **A** | leg B | **warning** only: an expanded-flat B may pass the A start |
| a correction leg **B** | leg C | **warning** only: a running flat / expanded B can be passed by C's path before C completes; the owner decides |

5. **Which card owns them:** the parent degree's card (the wave that ended) publishes its completion levels; the child card shows the same object by reference, so the numbers exist once.
6. **Test fixture (today, 12/08):** E = Minute (ii) end 7209.50; first move = Submicro 1 to 7273.25 → must hold 7209.50, best zone 7241.50–7233.75, deepest 7223.25, break 7273.25. This reproduces §8d exactly.
7. **Nested degrees:** a BROKEN must hold at the child (Submicro 1 broken) sets the parent's waveEnd back to DEVELOPING ("C not done"), as 8d does today.

### 5.4 Wave-end REACTION, in numbers (P6b, defaults for owner approval; Learner calibrates)
- **Target zone reached:** the running extreme within 3.00 pts of a retrace level, a C tag or an extension rung of the degree.
- **Zone:** the active **Engine 26** zone from the snapshot (Engine 26 builds it from the owner zones, which stay read-only). With no zone available, REACTION is not evaluated and the card says so; APPROACH still works.
- **Strong reaction:** a 10m close back through the zone edge, then at least one confirmed higher low (bottom) / lower high (top) at the child degree, within 12 closed 10m bars (2 hours) of the extreme.
- Proposed (owner decision §9.6): A18 does **not** gate APPROACH or REACTION, since they are candidates; A18 **does** gate any CONFIRMED proposal (P7).

### 5.5 Every consumer, and how each switches (P4)

| Consumer | Reads today | Switch rule |
|---|---|---|
| Dashboard strategy cards (FE `Engine22MarketStructureCard.jsx`) | per-stage layouts | one generic degree-card layout; unknown → neutral card |
| Chart nodes (`buildEngine22WorkingWaveNodesV1`, `REVIEW_SOURCES`, node identity ledger, `chartNodeHistoryFeedV1`) | per-count model keys | keys from addresses; identity hashes migrated with a mapping table; **owner chart preview before LIVE** |
| `wave-read-inputs` | `fibLevels.<degree>` | adds `degreeCards` (v2); old `fibLevels` kept until P6 |
| Engine 3 v7 (`sourceEngine22.js` `readSubmicroCard`, `fibSiren.js`, `decision.js`, `context.js`) — LIVE since 12/03, feeds Engine 6 PAPER | Submicro card; correction vs trend by regex on `stage` | an adapter maps v2 → today's reader input; **byte-identical output on golden fixtures** (live + Replays 12/03, 12/06, 12/07, 12/08). Any difference = a permission change: own PR, Engine 3 Lead + Sentinel + owner |
| Engine 4 v8 (`context.js`, `runEngine4V8.js`) | Submicro card, `degreeStates` | same adapter + golden fixtures |
| Engine 6 inputs (`buildEngine6PaperPermission`: `engine22WaveStrategy`, `currentLifecycleState` → `setupEligible`) | snapshot fields | unchanged fields kept; Engine 6 permission byte-identical (golden test) |
| Count gate #672 / Engine 6 check #673 | `countGate` | #672/#673 merge first on today's cards; v2 then feeds the same contract, byte-identical |
| A11 transitions + `engine22ApplyTransitionDecision.js` | count-specific `transitionRules`, helpers from the Nov29 builder | generic kill/confirm/alternate data; helpers moved before any builder is frozen |
| Alerts (`transitionAlertsV1.js`, §6b wave-end alert) | per-card ids | **existing dedupe keys carried over**; v2 alerts run in log-only shadow first, so the switch never re-sends |
| Engine 27 (`buildWorkingSevenDegrees.js`, `readAuthorizedWorkingStructure`, `buildTraderIntelligenceV2`) | `stage`, `engine22.submicroCDownOwnerWatch.v1` | adapter; parity on fixtures |
| Engine 28A / 26 timing shadows, `traderView` | card fields | adapter; parity on fixtures |
| Sheet sync (`engine22SheetRowsFromAnchors.js`, `previewOwnerSheetAnchorsV1`, SHEET_SYNC.md) | `cardRole` | reads `address`, falls back to `legacy.cardRole` |
| Scorer (`publishedFibLevelsV1`, `fibScoreLedgerV1`) | `fibLevels[].cConfirms` | v2 keeps `cConfirms` on each level; ledger history untouched |

### 5.6 Replay and point in time
P4 PRs merge with v2 consumers behind one switch (`ENGINE22_V2_ENABLED`, off). After the last P4 PR is merged and parity is clean, the owner flips it once; that time is recorded in the count file as the single `V2_FROM_UTC`, so no Replay ever mixes v2 and legacy. v2 cards show only from then on. Every older time keeps rendering with today's builders, which are **frozen, never deleted**. P6 "retire" = freeze.

### 5.7 Parity target (P3)
**Must match exactly** (live count + Replays of the 12/03, 12/06, 12/07, 12/08 counts): every price and level, touches with `touchedAt`, kill/confirm lines and statuses, must-hold status incl. BREACHED_BY_WICK, the §6b waveEnd and its publish time, `countGate`, and the Engine 3/4/6 reader outputs.
**Meant to differ** (each listed, owner signs off): generic stage names, the new completion-level object, REACTION state, the generic card layout.

## 6. Layer 4 — Bots that read, not remember

**Wave bots (RTH :07, RTH :37, overnight).** One fixed prompt (~30 lines) with no count, no price and no lesson:
1. Read WAVE_RULES.md (P1–P13).
2. Fetch wave-read-inputs; read every degree card.
3. Draw and look at the chart.
4. Write the read: per live degree, active wave, fibs touched/watch, completion levels with status, kill/confirm, bear case first, what changed. Each claim cites a field or a principle ID.
5. Never compute a level the engine publishes; if a field is missing, say so and lower confidence.

When the owner recounts, the bots need no edit.

**Learner.** Grades each wave-end call against the published completion levels and waveEnd states (held / broken / crossed, and when). When a miss repeats, it proposes a **principle change** with evidence; the owner says yes or no. It never adds lines to bot prompts.

**All managers (BOT_STANDARD.md).** One page, linked from CLAUDE.md: rules once as principles in the engine's rulebook; numbers computed in code and published; short fixed prompts; learners propose principle changes. "If you are about to hand-edit a bot prompt to add a rule or a count, stop: change the rulebook or the code."

## 7. Build plan

| Phase | What | Live change? |
|---|---|---|
| P0 | This design: Sentinel re-review, owner approval, decision recorded in `OWNER_DECISIONS.md` | No |
| P1 | Rulebook rewritten to P1–P13 (nothing lost; each principle cites its source); live count moves to the count file/Sheet; ENGINE22.md gets the alert settings; BOT_STANDARD.md + one line in CLAUDE.md | No (docs) |
| **P1b** | **Bot prompts stop carrying counts and prices now:** they read the live count from `ownerAnchors` and `fibLevels` in today's wave-read-inputs, and the rules from the rulebook. No code needed. Fixes the main complaint before the engine exists. | Yes (owner OK) |
| P2 | `address` + `recordStatus`/`pointState` on every anchor, converter with `legacy`, UNMAPPED list for the owner; parity test that today's cards get the same points | No |
| P3 | Count Engine v2 in **shadow** (V3 extended), live degrees and patterns only (Minor, Minute, Micro, Submicro; impulse, zigzag, flat; diagonals and W-X-Y owner-flagged); parity report per §5.7 | No (shadow) |
| P4 | Wire consumers per §5.5, one consumer group per PR, all behind one switch (off); Engine 6 byte-identical; chart preview first; then one owner flip sets the single `V2_FROM_UTC` and moves alerts from shadow to live | Yes — at the flip |
| P5 | Learner prompt to the fixed form (bots already done in P1b) | Yes (owner OK) |
| P6 | Freeze the per-count builders and old roles after two weeks of clean parity | Cleanup |
| **P7 (LOCKED, owner 12/08 08:20 AZ)** | **Teach the bots to take pictures of the owner's charts** (like Engine 1's bot): screenshot the owner's real TradingView charts each run and read his labels, zones and timeframes alongside the drawn chart. Screenshots never committed. | Yes (owner OK) |

**Until P4:** a new owner count still needs card updates. They are built as small builders under the existing rules (no new rule types), or the card shows UNKNOWN (fail closed) rather than stale data. No new one-off rules and no prompt patches.

## 8. Risks

| Risk | Control |
|---|---|
| Engine 6 inputs change through Engine 3 v7 (LIVE) | golden-fixture byte-identity; any diff = permission change PR |
| Replay changes | `V2_FROM_UTC`; frozen legacy builders |
| Repeat phone alerts at the switch | carried dedupe keys; shadow alerts first |
| Contract roll during P2/P3 | `sourceContract` required; no cross-contract parity without the approved adjustment |
| Size | phases are small PRs; P3 limited to live degrees/patterns |

## 9. Decisions for the owner

1. **Approve the principles P1–P13** (§3) as the rule set, with lessons kept as evidence.
2. **Completion levels (§5.3):** best zone 0.5–0.618, deepest 0.786, break = end of the first move away; the first move's end = owner point, or a closed-10m pullback of at least 0.236 of it. OK?
3. **Wave-end states (P6):** keep today's siren as APPROACH and add REACTION (zone + strong reaction, §5.4 numbers) as a second state. OK, or should REACTION replace APPROACH?
4. **Which lines stop new trades (C1):** proposal: only each degree's **kill line**. A broken must-hold is a warning + alert (it is a hard rule only after a correction end; then the owner recounts).
5. **Subminute:** V3 already has it between Minute and Micro. Keep it in the ladder (unused until you label it), or remove it?
6. **Inner pattern and candidates (§5.4):** today A18 blocks wave-end proposals until the inner pattern is done; only the Minute (ii) C siren (§6b) skips it. Proposal: APPROACH and REACTION (candidates) never wait for A18 at any degree; CONFIRMED proposals always do. OK?
7. **Ratio lists (P3):** the 12/07–12/08 cards already use C × 0.618 / 2.618 and W3 × 2.618, which are not in rulebook §4. Add them to the rulebook as standard?
8. **Order:** P0 → P1 → P1b → P2 → P6, with no new one-off rules meanwhile.

## 10. What this fixes

| Problem today | After v2 |
|---|---|
| New code for every recount | A recount is a data edit |
| Bots carry stale counts and prices | Bots read the count and levels (P1b now, v2 later) |
| A lesson helps only one wave | A lesson changes a principle for every degree |
| Cards, bots and rulebook disagree | One published object feeds all of them |
| Alerts wired per card | Alerts fire from status changes on any degree |
| Three parallel "canonical" models | One: V3 extended |
| Each manager builds bots differently | One bot standard |

## 11. Owner decisions (2026-12-08 07:30 AZ)
All §9 recommendations approved: (1) principles P1–P13 are the rule set, lessons kept as evidence; (2) completion levels as §5.3 (0.5–0.618 / 0.786 / end of first move; first move ends at an owner point or a closed-10m pullback ≥ 0.236); (3) keep APPROACH and add REACTION; (4) only kill lines stop new trades (C1), a broken must-hold is a warning + alert; (5) Subminute stays in the ladder, unused until labelled; (6) APPROACH/REACTION never wait for A18, CONFIRMED always does; (7) C × 0.618 / 2.618 and W3 × 2.618 become standard; (8) order P1 → P1b → P2 → P6, no new one-off rules meanwhile.

**Update 2026-12-08 07:58 AZ (owner): "stop new trades until wave count is fixed".** Decision 4 changed: a broken must hold (10m close past it, any degree) also stops new trades under Rule C1 until the owner fixes the count. A wick alone never stops trading.
