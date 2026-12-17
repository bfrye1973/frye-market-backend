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
- Update Dec 16 (Zone Lab, 4th day): 09:55 SHORT @6993 right after the 09:40–09:45 rip 6955 → 7003 into 6988–7034 → 22.75 heat, ended chop −18.75. Counter-examples the same day: 08:15 SHORT @6988 one bar after the 08:05 rip (+12.75, MAE 10.75); 11:45 LONG @7016 inside the break-up bar (+31.25, MAE 1.25) — a base rule would have cost entry price on both.
- Update Dec 17 (Zone Lab, 5th day): 08:05 SHORT @7185.5 at the bottom of 7186–7226, one bar after the 07:30–07:50 rip 7120 → 7183.75 (193k vol/30 min) → 26.75 heat, ended chop −26. Counter-example the same day: 09:25 LONG @7215.5 after the 09:00–09:20 climb (+28 pts) → +27.75 (MAE 0.5).
- Proposed change: one general principle: after a fast move into or through a zone (measured on completed 5m bars against the visit's frozen ATR), no GO in **either** direction until a base forms (a set number of completed 5m bars with no new extreme); then the normal §0c GO checks apply. The fast-move size and base length are PRE_REGISTERED and set by replay on the golden-set cases above. Check first how much §0c already covers (decisions on completed 5m closes only; rule 16b) — the Dec 10 08:02 LONG would pass 16b (last completed 10m close was above the midline), so 16b alone does not cover it.
- Risk: later (worse-priced) entries when a fast move simply continues; fewer GOs on news days; must not quietly block the rule 19 liquidity grab, which is meant for fast runs that snap back (owner to say whether rule 19 is exempt, since it has its own four checks).

### Proposal E3P-2 [pending owner review] — at a negotiated midline, no new GO until price holds away from it (§0c "who is winning", P3)
- Principle: §0c "who is winning" (one 10m close + the next 5m close on a side = GO) and P3. For the new engine (§0c); the cases go to the golden set either way (§0 freeze).
- Miss pattern: when price keeps crossing the midline, every 10m + 5m pair on one side starts a GO the other way. The GOs flip LONG ↔ SHORT every 10–60 min, each losing a few points before chop or the other side ends it. The GOs that win come after price has left the midline.
- Evidence: **Dec 10** (v7) 7288: SHORT 16:31 → LONG 16:51 (−30.5 at +60) → SHORT 17:37; 7106: LONG 09:36 (−18.5) → LONG 09:52 (−15.5 at +60) · **Dec 11** 7011: LONG 00:05 (−11.5) → SHORT 00:55 (−4.25) → SHORT 02:35 (−5.25) → LONG 02:55; 7106: SHORT 09:55 (−6.75) → LONG 10:05 (−11.5) → LONG 11:05 (−7.5 at +60) · **Dec 15** 7011: LONG 09:15 (−16.5) → SHORT 10:25 (−7.75) → LONG 11:15 (−4.25) → SHORT 11:25 (−8.5) → LONG 12:25 (−8) → SHORT 12:45 (−2.5); 4 negotiation alerts. Counter-examples (GO after price held away from the midline, kept): Dec 11 02:55 LONG (+31.25), 12:15 SHORT (+15.5 at the close); Dec 15 07:55 SHORT (+43.25), 13:25 SHORT (+37). The chop end (§0c) already kept each flip loss small (≤ 16.5 on Dec 15).
- Update Dec 16 (Zone Lab, 4th day): 7011: SHORT 20:15 (−23) → LONG 02:15 (−8.75) → alert 02:55 → SHORT 03:05 (+42.5); SHORT 09:55 (−18.75) → alert 10:45 → **SHORT 11:05 (10m close 7008, 3 pts under the midline) −21.75** → SHORT 11:35 (−17.25) → LONG 11:45 (+31.25 on the break). Counter-example: the 03:05 SHORT also came right after an alert; a hold-away test would have started it ~10–15 min later near 6997 (≈ +33 instead of +42.5).
- Update Dec 17 (Zone Lab): no whipsaw today; counter-evidence. The first GO after each alert: 7106 LONG 02:45 (10 min after the alert, 10m close 14.5 above the midline) −12.25; 7106 LONG 07:05 **+59** (MAE 0.5); 7206 LONG 09:25 **+27.75** (MAE 0.5). A hold-away test should be replayed against these two winners before it is set.
- Proposed change: one general principle: once the negotiation alert has fired in a visit, the next GO (either side) needs price to hold **away** from the midline, not just on its side — e.g. two 10m closes in a row on one side, or a 10m close beyond the hold band by a set distance. Which test and how far are PRE_REGISTERED and set by replay on the cases above; the first GO of a visit is unchanged.
- Risk: later entries (worse price) when a side does win after chop; on Dec 15 the 13:25 SHORT could have started 10–20 min later; could miss a fast break from the midline if the test is too strict.


### Proposal E3P-3 [pending owner review] — no GO from the approach side before price has tested the midline (§0c "who is winning", P3)
- Principle: §0c "who is winning" (10m close + the next 5m close on one side of the midline) with P3; rule 16 today blocks only a LONG into the top from below and a SHORT into the bottom from above. For the new engine (§0c); the cases go to the golden set either way (§0 freeze).
- Miss pattern: while price is still arriving — in the approach buffer or a few points inside the edge, never yet near the midline — its closes are on the approach side of the midline, so the rule reads that side as "winning" and starts a GO **against the way price is moving** (SHORT while price rises into the bottom from below; LONG while price falls into the top from above). No test of the midline has happened; the read is only where price is. These GOs take large heat or lose as price keeps coming.
- Evidence: **Dec 15** 06:35 LONG @7096.5 (10m close 7112 above 7051.75–7097.75, price falling in from above) → −21.75 at its end · **Dec 16** 16:55 LONG @6947 (falling into 6892–6944 from above) → 24.75 heat before it worked (+25.5); 09:55 SHORT @6993 (rising into 6988–7034 from below) → −18.75 (MAE 22.75) · **Dec 17** 23:05 SHORT @7078 (under the bottom of 7082–7130 after a 48-pt rise from below) → −36.25 (MAE 37), and its PAPER SHORT (market fill 7075.5) was stopped at 7148, −217.5 pts; 08:05 SHORT @7185.5 (under the bottom of 7186–7226 right after the cash-open rip from below) → −26 (MAE 26.75). Counter-examples: Dec 16 08:15 SHORT from below (+12.75); Dec 17 19:45 SHORT from below (+8, MFE 8.75). Overlap: Dec 16 09:55 and Dec 17 08:05 are also E3P-1 (fast move) cases.
- Proposed change: one general principle: in a new visit, the side that is merely the approach side does not "win" until price has tested the midline — e.g. a completed 10m candle reaching the midline (or the far half of the zone) and then closing back on the approach side. Until then: NEUTRAL (an alert is fine). The test (what counts as reaching the midline) is PRE_REGISTERED and set by replay on the cases above; GOs in the direction price is moving and every GO after the first midline test are unchanged. Check first whether rule 16 can simply be made symmetric (also no SHORT into the bottom from below / no LONG into the top from above before a midline test) — that is the smallest general form.
- Risk: misses a clean rejection at the edge that never reaches the midline (Dec 16 08:15 SHORT, Dec 17 19:45 SHORT, both small); later entries when the edge does reject; must not block a GO in the direction price is travelling.

## Decided proposals

(none yet)
