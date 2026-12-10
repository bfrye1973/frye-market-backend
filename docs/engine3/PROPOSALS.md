# Engine 3 — proposals waiting for the owner (Zone Lab)

Zone Lab writes a proposal here when the same kind of miss repeats on **3 or more separate days** (evidence in `docs/engine3/LEARNING_LOG.md`). A proposal changes a **principle** in the rulebook (`docs/engines/ENGINE3.md`) or a value in code — never a one-case rule. The owner approves or rejects; only then does the Lead assign the work (design → review → build behind a switch → replay → owner OK).

Format:

```
### Proposal E3P-<n> [pending owner review] — <one-line title>
- Principle: P<k> (or switch / config value)
- Miss pattern: <what keeps happening, in plain words>
- Evidence: <dates, zones, calls, outcomes>  ·  Counter-examples: <dates where the current rule was right>
- Proposed change: <the general principle or value, in plain words>
- Risk: <what it could break>
```

When the owner decides, the status changes to `[approved YYYY-MM-DD]` or `[rejected YYYY-MM-DD]` with his reason. Nothing is deleted.

## Open proposals

### Proposal E3P-1 [pending owner review] — after a fast move, wait for a base before any GO (P13)
- Principle: P13 (fast moves; today "not a rule yet") with rule 21. For the rebuilt engine (§0c), since the §0 freeze keeps v7 unchanged; the cases below go to the golden set either way.
- Miss pattern: Engine 3 starts a GO while price is still moving fast into or through a zone (inside the fast candle or one bar after it, no base). The GO is often on the right side later, but takes 15–88 pts of heat first and is usually ended by the held 10m break at a loss.
- Evidence: **Dec 8** 08:51 LONG A++ @7228 after a 60-pt drop into 7186–7226 → ~15 pts heat, −10 at +10 · **Dec 9** 12:21 SHORT A (path B momentum) @7197.75 → 40 pts heat, GO ended −14.75; 12:54 LONG B @7221.75 → 58 pts heat, GO ended −31.5 · **Dec 10** 07:31 SHORT A @7216.25 inside the 07:30 rip (95k-volume 10m bar) → 57.5 heat, GO ended −24.25; 08:02 LONG B @7216.75 inside the 08:00 crash (61k) → 88 heat, GO ended −54.75 (PAPER LONG removed by the owner). Counter-examples: Dec 8 09:42 LONG A midline acceptance ~50 min after the fast drop, after a base → +19 (MAE 5); Dec 10 14:32 LONG ~40 min after the 13:50 drop, after a base → flat (MAE 6); Dec 10 07:31 SHORT was right by +60 (+67) — a base rule would cost entry price there, not the side.
- Proposed change: one general principle: after a fast move into or through a zone (measured on completed 5m bars against the visit's frozen ATR), no GO in **either** direction until a base forms (a set number of completed 5m bars with no new extreme); then the normal §0c GO checks apply. The fast-move size and base length are PRE_REGISTERED and set by replay on the golden-set cases above. Check first how much §0c already covers (decisions on completed 5m closes only; rule 16b) — the Dec 10 08:02 LONG would pass 16b (last completed 10m close was above the midline), so 16b alone does not cover it.
- Risk: later (worse-priced) entries when a fast move simply continues; fewer GOs on news days; must not quietly block the rule 19 liquidity grab, which is meant for fast runs that snap back (owner to say whether rule 19 is exempt, since it has its own four checks).


## Decided proposals

(none yet)
