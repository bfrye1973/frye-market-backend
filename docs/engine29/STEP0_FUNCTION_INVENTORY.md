# Engine 29 Step 0 — keep / extract / migrate / delete inventory (#792)

Pinned to `main` @ `1fddfb2aca06177bb51af01e04470ae66cfc026e` (Dec 11 2026). This is a **plan only**: nothing is deleted or moved in Step 0.
Each verdict is a proposal for ChatGPT Engine 29 to audit and Brian to approve. A file or function is removed only when **all** of these hold:
- its v2 replacement matches the v1 golden output, or Brian has explicitly retired the behaviour
- every consumer listed in `STEP0_DEPENDENCY_INVENTORY.md` has migrated
- ChatGPT has signed off on the exact SHA

## Verdict codes
| Code | Meaning |
|---|---|
| **KEEP** | Unchanged in v2. |
| **KEEP+FIX** | Kept, with the named fix in Step 1a/1b/1c (a separate PR with a before/after). |
| **EXTRACT** | Proven functions move into a v2 lane module with behaviour preserved, compared candle by candle with v1 (Step 2). |
| **MIGRATE** | Moves to the shared read-only `logic/crossMarket/` module (Step 3), with Engine 25 output byte-identical before and after. |
| **REVIEW** | Needs evidence or an owner decision before a verdict. |
| **RETIRE-CANDIDATE** | Deleted only after consumers migrate, ChatGPT signs off and Brian approves (Step 6). |
| **DEAD** | No production caller today. Re-verified before deletion (Step 6). |

## Repair crosswalk (#366 → #367 → PR #368, #370–#372)
| Repair | Where it lives now | Guarding tests | v2 verdict |
|---|---|---|---|
| P0-A point-in-time recording, one live/Replay object | `downstreamContext.js`, `replayContextSelection.js`, receipts via `recordEngine29DownstreamContext` | `engine29DownstreamContext`, `engine29ReplayContextSelection`, `engine29ReceiptVerifier`, `engine29OneShotReceiptAudit`, **new** `engine29V1Golden` (contract shape) | KEEP (`downstreamContext.v1` frozen) |
| P0-B completed 10m bars only for trap state | `detectTrapAuctionEvent.js` (`completedBars` by time), `buildTrapCampaign.js` (duplicate completed-10m guard) | `engine29TrapCompleted10m`, `engine29TrapCampaign` | KEEP |
| P0-C REJECTION ≠ TRAP | `detectTrapAuctionEvent.js`, `buildTrapDetection.js` | `engine29ApproachAndRejection`, `engine29P0ZoneMatrix` | KEEP |
| P0-D approach locked at first touch | `detectTrapAuctionEvent.js` (`rangeApproach`, `chooseCandidate` prior-approach hold) + job `readPriorTrapApproach` | `engine29ApproachAndRejection`, `engine29P0ZoneMatrix` (18-case matrix) | KEEP |
| P0-E explicit trap semantics (trappedParticipants, failedDirection) | `detectTrapAuctionEvent.js`, `buildTrapDetection.js` | `engine29P0ZoneMatrix` | KEEP |
| P1 per-lane freshness | `buildTrapLaneFreshness.js`, `downstreamContext.js` lanes | `engine29TrapLaneFreshness`, `engine29TenMinuteFreshness` | KEEP+FIX (1c: `NOT_APPLICABLE/MISSING/STALE/NO_SIGNAL`) |
| P1 rates degradation audit | `ratesDurationDiagnostic.js`, `groups/buildRatesDurationGroup.js` | `engine29RatesDurationIsolation` | MIGRATE with the groups (Step 3) |
| MOVE v2: Parent only from completed 30m; nothing overwrites Parent | `resolveDirectionalMoveParent.js`, `tacticalCharacterUtils.deriveAdaptiveDirectionalMove`, `resolveMoveCharacter.js` (projection) | `engine29MoveV2Authority`, `engine29MoveV2ReplayAcceptance`, `engine29MoveLaneActive`, golden | KEEP |
| Squeeze v2 duplicate-observation guard | `buildSqueezeV2Campaign.js` (`observationIdentity`) | `engine29SqueezeV2Campaign`, `engine29SqueezeV2FalsePositive` | KEEP |

## Findings Step 0 adds (for ChatGPT to check; no fix in Step 0)
- **R1 — the forming 10m bar feeds two lanes.** `buildSqueezeTransitionMonitor` (`moveFromBars`) and `buildSqueezeV2Observation` (`currentReturn(bars, 1)`) both read `esAnchor.liveMonitor.bars` **including the still-forming bar**. Live 21:57:10Z Dec 11: the latest bar was 21:50 and still open, and both lanes reported ES 10m = −0.0212%.
  - The trap lane filters correctly by time; the Parent filters correctly by the `completed` flag.
  - For Squeeze v2, this compares a *partial* bar return with completed-bar history. It is **not** a threshold change, but fixing it changes behaviour, so it needs owner + ChatGPT approval (proposed for Step 2).
- **R2 — two freshness thresholds, two meanings (a policy/contract distinction, not simply a bug).** #367 P1: "Engine 29 owns freshness thresholds." Engine 29 today: 1H fresh ≤ 36 h (84 h at weekends by UTC day), 30m/10m ≤ 18 h (84 h weekends), daily ≤ 96 h (`data/validateFreshness.js`); these say *"the source is not dead"*. `readEngine29ForEngine4.js` adds its own stricter intraday consumer limits, which say *"usable for a decision now"*. Both are recorded here. Engine 4's safety limits stay unless Engine 4's own owner approval says otherwise; Step 1c makes Engine 29's lane thresholds session-aware and publishes both meanings explicitly.
- **R3 — one meaning, two code paths for "completed".** Parent reads `bar.completed`, which `structure/buildSymbolStructure.js` sets as `bar.time + duration <= now`. Trap computes `bar.time + duration <= now` itself. The semantics match today, but they are separate code paths; v2 should use one helper (owner-approved slice).
  **Bar timestamp semantics by source (needed to read any replay):**
  - **ES futures bars** (`futuresProductMarketData` → `buildEsFuturesAnchor`): `time` is the bar **open** time in UTC ms. Live Dec 11: the 10m bar `time` 21:50Z was served at 21:57Z with the close still moving.
  - **Polygon ETF / index bars:** `time` is the aggregate start time.
  - **FRED series:** date only, normalized to 00:00Z (`dataShape: CLOSE_ONLY_SERIES`, synthetic OHLC).

## Inventory by file (logic/engine29, 14,158 lines)

### Lane 1 — 30m Parent MOVE (1,406 lines)
| File | Lines | Verdict | Notes |
|---|---|---|---|
| `tacticalCharacter/resolveDirectionalMoveParent.js` | 216 | **KEEP** | Canonical lifecycle. The invalidation rule (`max(adaptive, activation)` threshold) waits on owner D3, tested in shadow only (Step 5). |
| `tacticalCharacter/tacticalCharacterUtils.js` | 315 | **KEEP** core (`deriveAdaptiveDirectionalMove`, `deriveDirectionalMove` (used by broad confirmation / underlying pressure / legacy squeeze), `completedBars`, `median*`, `medianBarRangePct` (also used by the trap lane), `pctChange`, `sameDirection`); the group helpers `groupStateRank`, `isStressActiveGroupState`, `isConfirmedStressGroupState` follow the groups / legacy squeeze | `medianAbsoluteDeviation`, `latestCompletedBars`, `oneBarAbsReturns`, `medianAbsReturn` have no callers outside this file. |
| `tacticalCharacter/buildEsFuturesAnchor.js` | 330 | **KEEP+FIX** (1a) | ES data adapter. Stop exporting the 1,490 raw 10m bars in the public output (`moveCharacter.esLiveMonitor.bars`, 304 KB); keep them in memory and on a private path. |
| `tacticalCharacter/moveCharacterConstants.js` | 99 | **KEEP** | |
| `tacticalCharacter/buildTacticalCharacter.js` | 446 | **EXTRACT** (Step 2), function by function below | Mixes Parent wiring with legacy character layers. |

`buildTacticalCharacter.js`, by function:
| Function | Lines | Verdict |
|---|---|---|
| `detectDirectionalMove` | 39–69 | EXTRACT → lane 1 (thin wrapper over `deriveAdaptiveDirectionalMove`) |
| `buildEngine29TacticalCharacter` Parent part (Parent → broad confirmation in the Parent direction) | 230–262 | EXTRACT → lane 1 / lane 5 |
| squeeze probe + `detectSqueezeCharacter` calls | 263–300 | RETIRE-CANDIDATE (legacy squeeze character; Squeeze v2 is the verdict) |
| `buildMoveCharacterLayer`, `broadConfirmationState` | 70–154 | REVIEW (C2: map consumers of `moveCharacter.character` first; Redline brief and dashboard read it) |
| `plainEnglish`, `memberLabel`, `pressureLabel` | 24–38, 155–229 | EXTRACT → a display adapter (not engine logic) |
| `buildEngine29TacticalCharacterWithEs` | 423–446 | DEAD (no caller) |

### Lane 2 — 10m live condition (legacy monitor, `tacticalCharacter/buildSqueezeTransitionMonitor.js`, 1,306 lines)
Per ChatGPT C1, this is **not** mass-deleted. Function verdicts:
| Function | Lines | Verdict | Why |
|---|---|---|---|
| `detectRecentImpulseContext` | 128–252 | **EXTRACT** | Dominant-impulse and midpoint-retention logic; tested by `engine29RecentImpulseContext`. |
| `detectConsolidation` | 253–405 | **EXTRACT** | Range / efficiency / overlap consolidation; tested by `engine29LiveConsolidation`. |
| `moveFromBars`, `symbolMove`, `buildMoves`, `block` | 101–127, 406–431 | **EXTRACT + FIX R1** | Completed bars only (approval needed). |
| `resolveDirection` (±0.015% of avg 10m/20m) | 432–443 | **REVIEW** | ≈1 ES point. Replay must show its flip rate before v2 uses it as anything more than a diagnostic. |
| `materiallyAligned`, `aligned`, `opposing`, `momentumWeakening`, `momentumAccelerating`, `directionalMagnitude`, `contraryVix` | 444–517 | **EXTRACT** | Small pure helpers. |
| `buildGuardrails` (materiality: ES 0.03% / 0.05%, headline, breadth, VIX) | 621–701 | **EXTRACT** | v2 adds `NO_MATERIAL_MOVE` when every guardrail is false (owner E3). |
| `participationFor` | 484–510 | **EXTRACT → lane 5** | Market-agreement evidence for Engine 4. |
| `normalizeParentMove`, `normalizeFastTacticalState`, `resolveContext`, `legacyContextFromParent` | 518–620, 702–715 | **EXTRACT** (keep `contextVsParent`) | `legacyContextFromParent` → RETIRE-CANDIDATE once consumers read the Parent directly. |
| `resolveState` (171 lines of state ladder) | 716–886 | **REVIEW** | Produces the labels Brian sees, e.g. "SQUEEZE_WEAKENING" on an immaterial move. v2 keeps a smaller set of states with the same meaning, compared step by step against the golden. |
| `buildReasons`, `displayFor` | 887–1143 | **EXTRACT → display adapter**, trimmed | 257 lines of text; it doesn't belong in engine logic. |
| `buildEngine29SqueezeTransitionMonitor` | 1144–1306 | **REWRITE** as a v2 lane-2 composer | |

Related legacy character files (C2: map consumers before any deletion):
| File | Lines | Verdict |
|---|---|---|
| `tacticalCharacter/detectSqueezeCharacter.js` | 131 | RETIRE-CANDIDATE (Squeeze v2 is the single verdict, owner E4) |
| `tacticalCharacter/resolveMoveCharacter.js` | 94 | KEEP until consumers migrate (it is the one-way projection Parent → `moveCharacter`; Engine 25 / Redline / dashboard read `moveCharacter.*`) |
| `tacticalCharacter/detectLiquiditySweep.js` | 99 | REVIEW (overlaps the trap lane's sweep detection; prove equivalence first) |
| `tacticalCharacter/detectFailedMove.js` | 61 | REVIEW (same) |
| `tacticalCharacter/detectBroadConfirmation.js` | 105 | EXTRACT → lane 5 (market agreement with the Parent direction) |
| `tacticalCharacter/detectUnderlyingPressure.js` | 91 | EXTRACT → lane 5 |
| `aggregate/resolveFastTacticalShift.js` | 129 | KEEP (30m pressure ≠ Parent; consumers: Engine 4 legacy path, Engine 27, Engine 6 advisory, dashboard) |
| `aggregate/resolveTacticalState.js` | 155 | REVIEW (1H state uses group tactical states; it follows the groups decision) |

### Lane 3 — Squeeze v2 (1,270 lines)
| File | Lines | Verdict |
|---|---|---|
| `squeezeV2Scoring.js` | 411 | **KEEP** (owner-locked weights and thresholds) |
| `buildSqueezeV2Observation.js` | 262 | **KEEP + R1 decision** (completed bars) |
| `buildSqueezeV2Campaign.js` | 539 | **KEEP** |
| `squeezeV2CampaignStore.js` | 58 | **KEEP** (already prefers `/var/data/replay`) |

### Lane 4 — liquidity / trap at Engine 26 zones (2,863 lines)
| File | Lines | Verdict |
|---|---|---|
| `trapDetection/detectTrapAuctionEvent.js` | 699 | **KEEP** (all P0 repairs live here) |
| `trapDetection/buildMacroLiquidityMap.js` | 471 | **KEEP** (C3: 4H/2H/1H confirmed swings, adaptive confluence and location quality, which Engine 26 doesn't supply). Possible later move to a shared level module, only after an equivalence proof. |
| `trapDetection/resolveTrapState.js`, `buildTrapDetection.js`, `buildTrapMomentumRepair.js`, `buildTrapCrossMarketConfirmation.js`, `buildTrapLaneFreshness.js`, `trapConstants.js`, `readInstitutionalLiquidity.js`, `readEngine25TrapParticipation.js` | 1,252 | **KEEP** |
| `trapDetection/buildTrapCampaign.js` | 345 | **KEEP** |
| `trapDetection/trapCampaignStore.js` | 76 | **KEEP+FIX** (1b: durable path + migration of the current campaign + recovery tests; today it is on the ephemeral `services/core/data`, lost on each deploy) |

### Weekly 1W cross-market stress (2,824 lines) → shared module (owner D1)
| File(s) | Lines | Verdict |
|---|---|---|
| `structure/*` (EMA, swings, S/R, daily→weekly, classify, build) | 765 | **MIGRATE** |
| `groups/*` (8 groups + utils + bundle) | 1,233 | **MIGRATE**. Engine 25 reads `groups.{breadth, credit, headlineIndex, leadership, volatility, ratesDuration, energyInflation}` and `symbols.VIX` (see the dependency inventory). Byte-identical Engine 25 required. |
| `data/providers/fredMarketData.js`, rates diagnostic | 52 | **MIGRATE** |
| `aggregate/resolveStructuralState.js`, `resolveBiggerPictureCharacter.js`, `overallStateConstants.js` | 397 | **MIGRATE** (the 1W card keeps a source; C4: never drop 1W context without a new owner) |
| `participation/buildStructuralParticipationContext.js` | 99 | **MIGRATE** (1W participation context) |
| `structure/buildEsPriceActionContext.js` | 180 | **REVIEW**: ES's own daily/weekly price action (uses the structure helpers, so it would import them from the shared module). Brian decides whether the ES weekly read stays in Engine 29 (it is ES price) or moves with the 1W module. |
| `qa/runOverallStateAcceptanceTests.js` | 98 | MIGRATE with the module |

### Data, assembly, contract, persistence (3,365 lines)
| File | Lines | Verdict |
|---|---|---|
| `data/buildMarketDataBundle.js` | 677 | **REWRITE smaller** (Step 2/3): ES + intraday cross-market only; weekly loading moves with the module. |
| `data/normalizeMarketBars.js`, `data/validateFreshness.js`, `data/providers/polygonMarketData.js`, `data/providers/futuresProductMarketData.js` | 335 | KEEP; `validateFreshness` → **KEEP+FIX** (1c: lane-correct budgets, session-aware; today 1H = 36 h, 30m/10m = 18 h, weekend judged by UTC day) |
| `symbolRegistry.js`, `constants.js`, `canonical/reasonCodes.js` | 512 | KEEP, then trim with the migration |
| `aggregate/buildCrossMarketStress.js` | 828 | **REWRITE** (one lane per module, per-lane isolation 1c, no duplicated `display.*` / `marketCharacter.*` blocks) |
| `downstreamContext.js`, `replayContextSelection.js`, `verifyImmutableReceipt.js`, `runOneShotReceiptAudit.js`, `isEsGlobexSessionOpen.js` | 425 | **KEEP** |
| `participation/readEngine25Participation.js` | 230 | KEEP (read-only Engine 25 adapter) |
| `index.js` | 67 | KEEP (barrel; trimmed as files move) |
| `canonical/validateEngine29Contract.js` | 97 | **DEAD** (no caller) |
| `alerts/buildEngine29Alert.js` | 40 | **DEAD** (no caller) |
| `alerts/detectStateTransition.js` | 154 | **DEAD in production** (used by one test only) |
| `ratesDurationDiagnostic.js` | 37 | MIGRATE with the rates group; the `downstreamContext` reference is kept via adapter |
| `qa/runTacticalCharacterAcceptanceTests.js` | 259 | KEEP until v2 lane 2 replaces it |

## Rough size if every proposal is approved
- **Leaves Engine 29:** ≈2.8k lines (weekly read, migrated) + ≈0.3k (dead) + ≈0.8k (legacy squeeze character, display text, duplicates)
- **Rewritten smaller:** assembler + data bundle (≈1.5k → ≈0.6k)
- **Target:** ≈5–7k logic lines. This is a direction, not a pass/fail test (C8).
