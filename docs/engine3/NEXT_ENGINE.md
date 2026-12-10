# New Engine 3 ("next") — how it runs (Dec 10 2026)

Rules: `docs/engines/ENGINE3.md` §0c (owner talk-through Dec 10). Code: `services/core/logic/engine3/next/`.

| Piece | File | What it does |
|---|---|---|
| Settings | `nextConfig.js` | every number, labelled OWNER / GUESS / TEST |
| Brain | `decideZone.js` | stateless: replays every 5m close of the visit; 5 GO signals, blocks (15, 16, 16b, first bar back, price feed), GO end, Engine 22 alert, sirens, EMA10 travel, frozen ATR |
| Live cycle | `runEngine3Next.js` | snapshot inputs → record + the same decision in the v7 record shape Engine 6 reads; price-feed check; Engine 4 v8 for rule 19 + visit id; Engine 8 fill for the GO time limit; next zones |
| Day log | `nextLog.js` | one line per change (GO start / end, entry OK, Engine 22 alert) on the server disk |
| Routes + wake | `routes/engine3Next.js` | `/api/v1/engine3/next/latest`, `/day`, `/wakes`; Engine 22 alert → extra Chart Reader read + wake for the Zone Learner |
| Snapshot wiring | `jobs/buildStrategySnapshot.js` | after Engine 4 v8, before the Engine 6 live gate |
| Trader View | `buildTraderView.js` + dashboard | "New Engine 3 (shadow/live): …" line |
| Daily review | `scripts/research/engine3Next/dailyReview.mjs` | every GO of the day with picture + Chart Reader read |
| Replay | `scripts/research/engine3Next/runReplay.mjs` | old days; checks behavior, not profit (owner 15:07) |

## Turning it on (owner's word each step)
1. `ENGINE3_NEXT_ENABLED=yes` — shadow: watch the "New Engine 3" line next to v7 for a session.
2. `ENGINE3_NEXT_LIVE_ENABLED=yes` — Engine 6 PAPER approvals come from the new engine (still needs Engine 4 v8 to confirm).
3. Rollback: set step 2 back to off — v7 drives again on the next cycle.
4. After good days: delete v7 (the §0c delete list).

## Changing it (owner Dec 10 15:09, no band-aids)
A change needs all five: the same mistake on 3 separate days; it fixes the rule, not the case; the rulebook changes first;
the case goes into the golden set as a test; one change at a time.

## Known limits
- 120 5m bars (10 h) from the snapshot: a visit longer than that is rebuilt from its last 10 h.
- Rule 19 uses Engine 4 v8's current confirmed side from the bar it confirmed on (no per-bar Engine 4 history yet).
- The Engine 22 Zone Learner wakes are written to `/api/v1/engine3/next/wakes`; the Learner reads them when its scheduled run is set up (to-do).
