# Engine 10 — Trade Journal

Records every trade and shows the results on the Journal page. It is the scoreboard only: it never approves, places or changes a trade.

## Files
- Backend (`services/core/`):
  - `logic/journal/tradeJournalStore.js`: the journal store; PAPER dollars repair (`effectiveDollarsPerPoint`, `repairStrategy1PaperDollars*`)
  - `logic/journal/notExecutedTradeJournal.js`: "tracked" trades. Engine 6 approved them, Engine 8 failed to send them, and they are tracked from the plan.
  - `logic/journal/manualPaperAccountJournal.js`, `logic/journal/journalMaintenanceGuard.js`
  - `routes/tradeJournal.js`:
    - `GET /api/v1/trade-journal`, `/trade-journal/<tradeId>`
    - `/trade-journal/real-performance`
    - `/trade-journal/not-executed`
  - Scripts: `scripts/ownerPaperExit.js` (owner exit tool), `scripts/repairStrategy1PaperDollars.js`
- Frontend (bfrye1973/Frye-Dashboard):
  - `src/pages/JournalFull.jsx`: the page; route `/journal-full`, sidebar "Journal"
  - `src/pages/journal/components/JournalNotExecutedTrades.jsx`: PAPER win/loss, tracked trades, per-day stats
  - `src/pages/journal/components/JournalRealStrategySections.jsx`: REAL Schwab sections

## PAPER tab layout (top to bottom)
1. **PAPER TRADING summary:**
   - net P&L, gross realized, fees, net realized
   - live unrealized, total trade P&L
   - open campaigns, open contracts
   - The ALL TIME / TODAY filter applies.
2. **TODAY (AZ) — RUNNING TOTAL:**
   - realized today, live unrealized, today total (realized + unrealized), contracts open
   - "Today" = the America/Phoenix calendar date of each exit event.
3. **PAPER WIN / LOSS:**
   - Row 1: win rate, W/L, P&L (MES), filled W/L, tracked W/L, tracked P&L
   - Row 2: total trades since the first trade (Nov 25), trading days (Mon–Fri, inclusive), average $ per day (closed P&L ÷ trading days), average trades per day
4. **DETAILED PERFORMANCE:**
   - win rate, contract win rate, total points
   - P&L, avg win/loss, profit factor, points per contract
   - Points are shown both actual (per contract) and total (all contracts).

## How the numbers are built (locked by owner, Dec 2 2026)
- **Tracked trades count as real system trades.** They are added to PAPER net, gross and win/loss (`trackedRealizedTotal`, #269).
- **Owner-adjusted exits are real PAPER trades.** These are made with the owner exit tool and labelled OWNER_ADJUSTMENT.
- **Strategy 1 PAPER sizing:** 3 MES at $5/point/contract. Older rows written at the ES multiplier were repaired by script, never by hand.
- **Realized today** = the sum of `eventRealizedPnL` for journal exit events dated today (AZ), plus today's tracked trades (`paperRealizedOnDay`).
- **Never fabricate PAPER fills.** A suspect fill is flagged, not edited (Engine 8 fill realism, #425).

## Gotcha
- **Never use `minHeight: "100vh"` / `height: "100vh"` on a page container.**
  - The anti-100vh script in `public/index.html` rewrites it to `max-height: 92vh; overflow: hidden`.
  - That clipped the journal (fixed in #270 with `100dvh`).

## History
- Frontend PRs:
  - #260: filled trades, actual vs total points, detailed performance
  - #262: Daily Trade Review page
  - #269: PAPER totals include tracked trades
  - #270: today running total, per-day averages, scroll fix
- Backend: owner exit tool, PAPER dollars repair, Daily Trade Review API (`/api/v1/daily-trade-review`).

## Open work
- Engine 8 fill realism (#425): a LIMIT filled instantly far from market on Dec 2.
