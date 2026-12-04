# Zone AI team (owner request, Dec 1 2026)

The owner asked for two AI developers:
- one to **watch his negotiated zones**: how many orders sit there and whether it's a big zone
- one to **find negotiated zones the way he does**, learning from all his zones plus volume profile levels

Both are research/confirmation only. Neither trades, edits owner zones, or changes the LIVE chart without owner approval.

| Agent | Team / reports to | Purpose |
|---|---|---|
| `engine18-zone-watcher` (Zone Watcher) | Engine 18; lead Claude; audited by Engine 18D for Rithmic work | Live liquidity at every NEG zone edge and midline: size class and votes |
| `engine2-zone-finder` (Zone Finder) | Engine 2 (no engine file yet), reports to the Claude lead engineer | Learn the owner's zone drawing; propose zones in shadow; backtest vs owner zones |

## Zone Watcher

**Inputs:**
- owner zones (read-only)
- Engine 18 live worker (`/engine18/live`): Rithmic trades + best bid/ask, flow reads, sweeps, volume profile
- the Plan B order book once Engine 18D passes PR #415

**Outputs:**
- per-zone card with size class SMALL / NORMAL / BIG / HUGE
  - HUGE = resting orders ≥ 3× median depth at the same distance, ≥ 3 min
- votes DEFENDED / UNDEFENDED / BROKEN
  - BROKEN = completed 5-min full-body close
  - 1-min full-body close = DEFENSE_FAILING warning
- results in the per-minute derived level record on the server

**Owner sees it:** zone cards on the Liquidity Map overlay (LIVE chart toggle), plus plain-English summaries.

## Zone Finder

> **Dec 4 2026:** the Zone Finder proposer and scoring moved to the **Engine 1** team (Surveyor + Grader, `docs/engines/ENGINE1.md`), agreed by Engine 18 and the owner. Engine 18 keeps the live-worker plumbing and the amber chart toggle. The section below is the original Dec 1 charter.

**Inputs:**
- point-in-time owner-zone history (zones file git history + HAND-zone history data)
- Engine 11 ES candles
- volume profile
- Engine 18 liquidity/sweeps
- Engine 22 wave anchors

**Outputs:**
- shadow zone proposals
- backtest/walk-forward scorecard: precision/recall, IoU, midline distance, timing vs the owner, reaction quality

**Owner sees it:** a daily/weekly plain-language scorecard. Proposals go on a chart only after he approves a preview.

## Guardrails (both)
- Confirmation only; no buy/sell wording; no orders.
- Owner zones are read-only.
- No lookahead.
- No raw licensed data on GitHub; derived records live on the server.
- No new paid infrastructure or data without owner OK.
- One PR per assignment; agents never merge.

## Dependencies and open items
- **Resting-order size** (Zone Watcher) waits on Engine 18D passing Plan B, PR #415.
- **Owner-zone history:** the zones file has only a short git history on `main`. Older zones may live in the Engine 18 HAND-zone history (branch `engine18b-private-recorder-standby-20261111`, `engine18HandZoneR2History.js`). Confirm with the owner where the full history of his drawn zones lives.
- **Price basis** of historical owner zones (ESZ6 outright vs continuous/back-adjusted) must be confirmed before scoring.
- **Databento** historical data is optional later, for a larger Zone Finder training set. Cost decision is the owner's.
