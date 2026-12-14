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
- Further evidence (new Engine 3, §0c): **Dec 14** 07:45 LONG @7181.5 one bar after the 07:30 cash-open rip (10m 7152.5 → 7182.5, 56k) → 15.5 heat, GO ended 08:55 −23.5; 14:15 SHORT @7067 twenty minutes after the 13:50 crash bar (86k, low 7038.75) → −10.5 at its end. Repeat count 4 (Dec 8, 9, 10, 14).

### Proposal E3P-2 [pending owner review] — no GO flip-flop while price is negotiating right at the midline (§0c "who is winning")
- Principle: §0c "who is winning" (last 10m close + the 5m close after it, 0.5-pt hold band) and P3; for the new Engine 3. The cases go to the golden set either way.
- Miss pattern: while price sits within a few points of the midline, the one-close rule calls a side, then chop or the other side a few closes later, so GOs flip LONG ↔ SHORT every 10–60 min and each one ends at a small loss. The GOs that worked came after price had left the midline.
- Evidence: **Dec 10** (v7) 7288: SHORT 16:31 → LONG 16:51 → SHORT 17:37; 7206: SHORT 01:52 → LONG 02:32; 7106: LONG 09:36 → LONG 09:52 after a blocked SHORT · **Dec 11** 7011: LONG 00:05 (−11.5) → SHORT 00:55 → SHORT 02:35 (−5.25) → LONG 02:55; 7106: LONG ride 09:25 → SHORT 09:55 (−6.75) → LONG 10:05 (−11.5) → LONG 11:05 → SHORT 12:15 · **Dec 14** 7169.75: 7 GOs 17:55–23:15 (L, S, L, L, L, S, L), all started within 7.5 pts of the midline, each ended −2.5 to −8.25; 7074.75: SHORT 14:15 → LONG 14:45 (−10.5). Counter-examples: Dec 11 02:55 LONG (+31.25 at +60) and 12:15 SHORT (+28.75) and Dec 14 08:55 SHORT (+49 at +60) started 8–12 pts from the midline; Dec 14 23:15 LONG started 3 pts from the midline and was +13.75 at +60 (a stricter rule could have missed it).
- Proposed change: one general principle: a midline-rule GO needs the side to be clearly won, not just by a close a point or two past the midline — either the closes must be a set distance past the midline (a fraction of the frozen ATR or the zone buffer) or the same side must hold for a set number of decisions; until then it stays NEUTRAL with the negotiation alert. Distance / count are PRE_REGISTERED and set by replay on the cases above. The ride GO is not affected.
- Risk: later entries and worse prices when a side wins quickly; some good GOs started near the midline would be missed (Dec 14 23:15); must not make a GO slower to end (ending rules unchanged).


## Decided proposals

(none yet)
