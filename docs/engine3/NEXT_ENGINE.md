# New Engine 3 ("next") — how it runs (updated Dec 10 2026, 20:05 AZ)

Rules: `docs/engines/ENGINE3.md` §0c is the only source. This page is the map of the code.

| Piece | File | What it does |
|---|---|---|
| Settings | `next/nextConfig.js` | every number, labelled OWNER / GUESS / TEST |
| Brain | `next/decideZone.js` | stateless: replays every completed 5m close of the Engine 26 visit. Two GO signals: who is winning the midline (10m close + the 5m close after it) and the EMA10 ride (midline hit that closes holding, gap ≥ 1× frozen ATR). Chop = NEUTRAL + alert. GO ends: chop, other side winning, next zone, EMA10 cross (ride). Blocks: zone/buffer, before the visit start, next zone already reached, rules 15/16/16b, stale data, price feed |
| Live cycle | `next/runEngine3Next.js` | snapshot inputs → record + the same decision in the v7 record shape Engine 6 reads. Visit, start and approach side from Engine 26 location v3. Entry: 2 candles in a row (midline GO); ride = limit at the midline, then market in the zone after one 5m candle, no chase |
| Day log | `next/nextLog.js` | one line per change on the server disk |
| Routes + wake | `routes/engine3Next.js` | `/api/v1/engine3/next/latest`, `/day`, `/wakes`; Engine 22 and negotiation alerts wake the Chart Reader |
| Snapshot wiring | `jobs/buildStrategySnapshot.js` | after Engine 4 v8, before the Engine 6 live gate; ~50 h of 5m bars for the new engine |
| Trader View | `buildTraderView.js` + dashboard | "New Engine 3 (shadow/live)" line; LIVE only when Engine 6's permission came from it |
| Daily review | `scripts/research/engine3Next/dailyReview.mjs` | every GO of the day with picture + Chart Reader read |
| Replay | `scripts/research/engine3Next/runReplay.mjs` | old days; checks behaviour, not profit (owner 15:07). Uses the live code (re-audits #2/#3): visits from Engine 26's own location v3 code, entries only inside that visit and in the zone/buffer, the live two-in-a-row rule, and the ride limit → market-in-zone after 5 min → no chase. Mode `LIVE` = what live does |

## Turning it on (owner's word each step)
1. `ENGINE3_NEXT_ENABLED=yes` — shadow.
2. `ENGINE3_NEXT_LIVE_ENABLED=yes` (with `ENGINE3_V7_LIVE_ENABLED=yes`) — Engine 6 PAPER approvals come from the new engine.
3. Rollback: step 2 off.
Before step 2: Engine 6 PR #763 (2-cycle skip, labels, 8-pt target drop, ride limit-then-market order), Engine 4 v8 on
Engine 26's visitId, C1 (#673) if the owner wants it live.

## Changing it (owner Dec 10 15:09, no band-aids)
Same mistake on 3 separate days; fix the rule, not the case; rulebook first; the case becomes a test; one change at a time.
