# Engine 29 Step 5 — when should the 30m Parent move end? (Dec 12 2026)

Research only, no live change. Script: `services/core/qa/engine29Step5/replayParentVariants.js` (variants in `parentVariants.js`), run on the ES 10m bar archive **Nov 19 – Dec 11 2026** (17 sessions, ESZ6, 2,273 × 10m → 757 finished 30m bars), using the live detector (`deriveAdaptiveDirectionalMove`) and live Parent (`resolveDirectionalMoveParent`). Bars are fetched at run time, never stored.

## Variants
| Id | Rule that ends a paused move |
|---|---|
| V0 (live) | give back ≥ the activation threshold % |
| V1 | give back ≥ half the activation threshold % |
| V2 | give back ≥ 50% of the move (start → extreme) |
| V3 | 30m close beyond the prior 3 bars' low (up) / high (down) |
All variants also end on a qualified opposite move (same as live). "False end" = the old move made a new extreme close within the next 6 × 30m bars (3 h).

## Results
| Variant | Moves ended | Avg pts given back at end | False ends | Time active |
|---|---|---|---|---|
| V0 live | 45 | 22.4 | 24% | 67% |
| V1 half threshold | 58 | 19.3 | **40%** | 41% |
| V2 half move | 47 | 22.1 | 26% | 65% |
| V3 3-bar break | 47 | 21.6 | 26% | 56% |

Same moves compared with live (V0):
- V1 ended earlier on 34 of 45 moves, but only **0.2 pts** better on average — and many more false ends.
- V2 ended earlier on 7 moves, **+4.9 pts** each; same as live on 38.
- V3 ended earlier on 15 moves, but **−2.9 pts** (worse price) on average.
- Live ends: 34 by give-back, 11 by an opposite move.

## Conclusion (recommendation for D3)
- **Keep the live rule.** None of the faster rules ends moves at a meaningfully better price; the fastest one (V1) mostly adds false ends.
- The earlier worry ("needs ~94% give-back") is real on paper, but in practice the live Parent ends with ~22 pts given back — the same as the alternatives.
- Small sample (17 sessions, 45 move ends). Re-run monthly as the archive grows: `node qa/engine29Step5/replayParentVariants.js --from YYYY-MM-DD --to YYYY-MM-DD`.
- No live shadow logger built: the replay answers the question without adding code to the live build.
