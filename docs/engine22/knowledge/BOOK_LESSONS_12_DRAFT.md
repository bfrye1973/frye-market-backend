# Engine 22 — Elliott Waves Made Simple: owner's 12 lessons (SHADOW DRAFT)

**Status: NOT APPROVED, NOT LOADED BY LIVE AI, NOT DEPLOYED.**
Source: owner's December 23, 2026 paraphrased notes from *Elliott Waves Made Simple*, chapters 1–4. Original book chapters were not available for independent verification in this change. This file is a research candidate for Issue #1070, **not** `knowledge/LESSONS.md`.

## Authority and interpretation

1. Highest authority: owner-approved `docs/engine22/WAVE_RULES.md` (E and P principles), `OWNER_DECISIONS.md`, and published owner count; if conflict, report it and do NOT overwrite the rulebook.
2. HARD rules are checked by code; book lessons are **pattern hypotheses / diagnostic prompts**. A lesson cannot kill or confirm a count, bypass a missing 10m close, relabel a degree, generate an unverified price, or create Engine3/4/6 trade permission.
3. Three time domains: observed ES OHLC, model/owner approval date, and retrospective grading. No future bars/owner corrections at inference time. Contract basis normalized by Engine11 recorded gap (WAVE_RULES E2). The proper intraday ruler is each degree's own swing (Lesson #21), never its parent count.
4. Each read outputs: motive/corrective/unclear; count alternatives; pattern evidence and rule-check references; what would disprove; 10m close evidence; source timestamp; confidence NOT calibrated. Owner Count and Bot Count remain distinct. No alerts, cards or live selection updates.

## Trial lessons (from owner's notes, in our own words)

| ID | Skill the shadow bot should test | Classification | Guardrail |
|---|---|---|---|
| L01 | First decide motive (trending/typically sharper) vs corrective (often choppy), then consider five vs ABC | diagnostic | Corrections can be sharp, impulses can overlap internally; use subdivision, not candle speed alone |
| L02 | For complete 1–5, W2 cannot pass W1 origin, W3 not shortest, W4 avoids W1 territory | existing hard rules | W3-shortest needs enough confirmed limbs; diagonal exception per owner rule and approval |
| L03 | An impulse wave may extend, creating apparently nine smaller swings | guideline | Do not require exactly nine; don't declare Wave 5 completed only from count of visible pivots |
| L04 | Leading/ending diagonal alternatives at allowed positions, conditional overlapping W4 | owner-controlled exception | Source-dependent internal leading subdivision 5-3-5-3-5 vs 3-3-3-3-3; ending typically 3-3-3-3-3. Owner must approve; never rescue a broken impulse by renaming it |
| L05 | Zigzag candidates show 5-3-5 with B typically staying short of A start and C often similar to A; distinguish C from extended third impulse | conditional pattern | Ratio/equality is a guideline, not enough to confirm a count or invalidate otherwise legal exceptions |
| L06 | Flats require A/B/C substructure 3-3-5; B deeply retraces A; regular/expanded/running alternatives | conditional pattern | B >=90% typical diagnostic, not a blanket engine kill; running flats rare and owner-approved |
| L07 | Five three-wave legs A-B-C-D-E identify triangle candidates in appropriate corrective positions | conditional pattern | Repo rulebook/HANDBOOK permits W4/B/X/Y; do not restrict to only W4/B/X. No direct Wave 2 triangle count; avoid assuming breakout before E evidence |
| L08 | W-X-Y compound corrections: seven-swing shortcut and relationship ranges provide alternative to prematurely ending ABC | guideline | Seven pivots not a sufficient/exhaustive rule; Y need not universally pass W end. Higher-degree nesting evidence required. Link existing Lesson #16 |
| L09 | Preferred Fibonacci watch boxes by wave from owner's notes; W5 still uses owner's six boxes | already owner-rules | Ratios guide attention, not proven probabilities; each degree uses its own swing; do not change published box numbers |
| L10 | Begin at an evidence-backed turning point, then classify 5/3/unknown, and abstain when unclear | diagnostic | No manufactured pivots, no price from book anecdotes; owner/10m confirmation remains |
| L11 | Familiar chart shapes (head-and-shoulders, wedge, triangle, double top/bottom) require verification of preceding five-vs-three internal structure | optional diagnostic | Shape cannot prove a count. Table associations are possible scenarios, not deterministic classifications |
| L12 | Price-vs-RSI weakening between W3 and W5 can support exhaustion hypothesis | optional corroboration | Never kill/confirm on RSI alone; if RSI missing/stale, `NOT_AVAILABLE` not fabricated |

### Phases of evaluation (draft, no direct knowledge promotion)

**A — corrections:** L01, L05, L06, L08, while L02 remains mandatory existing rule validation.

**B — nesting and levels:** L03, L09, L10.

**C — rare/secondary patterns:** L04, L07, L11, L12. Do not use RSI until source and periods are verified.

### How to grade

Use the same point-in-time facts and chart images against the existing Wave Reader AI with and without one phase. Blind grader evaluates: false confirmations, violated hard rules, missed ABC vs 1–2–3, higher-degree nesting, owner disagreement, timing, unclear/abstention appropriateness, provenance, and cost. Grade Dec 22 correction confusion and other cases without letting the post-event answer leak into the prompt. Report detailed confusion matrix, examples of improvements and new errors, not merely aggregate pass rate.

Suggested output contract (shadow, names only; no prices not in facts):
```json
{
  "version":"engine22.bookLessonShadow.v0",
  "mode":"SHADOW_RESEARCH_ONLY",
  "asOfUtc":"...",
  "lessonPhase":"A",
  "sourceFactsHash":"...",
  "classification":"MOTIVE|CORRECTIVE|UNCLEAR",
  "candidatePatterns":[{"name":"ZIGZAG|FLAT|COMBINATION|IMPULSE|OTHER","evidence":[],"hardRuleChecks":[],"unknowns":[]}],
  "ownerConfirmationRequired":true,
  "noExecution":true,
  "noPermissionCreated":true
}
```

**No autonomous training or model fine-tuning occurs when this file is added.** It is a curriculum for a new sandboxed prompt-based agent. The developer must build the evaluator, run it on permitted historic data, and obtain owner approval before any connection to the shared loader or live reader.
