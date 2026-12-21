# Engine 20 — Strategy 1 backtesting

**Manager:** Claude, Engine 20 (from Dec 20 2026). **Owner:** Brian (final say).
**Name (owner Dec 20):** Backtesting is Engine 20. The old `engine15*` files are a separate readiness/referee engine and are left untouched.
**Job:** replay Strategy 1 on past days with the real Engines 3, 4, 6, 7, 8 and 9 together, and report the results in plain numbers. Research only: it never trades, never changes a rule, never switches anything live. A backtest describes; the owner decides.
Coordination thread: #986. Project docs: `claude/ENGINE20_BACKTESTING_PASSOVER_2026-12-20.md`, `claude/ENGINE20_BACKTEST_DESIGN_AND_TAB_2026-12-20.md`.

## Rules of the backtest (non-negotiable)
1. **Same code as live.** Every decision is the engine's own function. The harness never holds a copy of a rule.
2. **Point in time.** Only bars closed by that moment are used. Zones are as committed before that session opened. Engine 4 baselines use earlier sessions only.
3. **Deterministic.** The same inputs give the same calls and trades. Saved AI answers are read, never re-asked.
4. **Explain every call.** Each zone visit records which engine said no, with its reasons. Each trade records each engine's reasons.
5. **Record the versions.** Each run saves the git SHA, the engine versions, the switches, the data ranges and the Engine 22 file sha256.
6. **Print the limits** with every result (list below).

## The chain (`services/core/logic/engine20/chain.js`)
The chain is evaluated on every completed 10m close. Engine 4 is stepped through every 5m close in between. While a GO is active, Engine 6 is re-checked between 10m closes at **live's measured pace** (Gate 1, Dec 21: back-to-back cycles of 75.5 s RTH / 62.9 s overnight, one clock per contract segment with its phase carried across 10m closes, each seeing the newest closed 1m bar; Engine 8 fills ~95 s after the bar Engine 6 saw, on fresh bars, as live does). The full live-vs-harness argument table is `docs/engine20/WIRING_TABLE.md` (Sentinel reviews it at the PR SHA).

| Step | Engine function | What the harness supplies (Engine 26 / journal / clock roles) |
|---|---|---|
| Direction | `replayEngine3V8Step` (E3 v8) | 10m bars, zones for that day, Engine 22 hindsight read, contract, time |
| Visit | — | Engine 26's role: visit / candidate ids, start = the 10m candle that put price at the zone |
| Volume | `engine4V8ReplayStep` (E4 v8) | 5m bars, the visit, the zone, the time-of-day table |
| Permission | `decideEngine6V2` + `engine6V2Permission` (E6 v2) | E3 record and E4 record with the shared ids, live price = last closed 1m close, no Active Move feed |
| Geometry | `buildEngine26BPipeline` (E26B, live's entry point) | entry zone + the day's owner zones; 26B picks the target zone and the stop (Gate 1) |
| Plan | `buildEngine9PlanV2` (E9 v2) | the 26B geometry, a locked PAPER permission |
| Fill + size | `replayPaperFill` (E8, calls E7 `sizeStrategy1ActualEntry`) | ticket with the E9 plan, bars, time, contract |
| Management | `advanceManagement` (E9 v2) | 1m bars (5m where no 1m history), the journal (exits applied as Engine 10 books them) |

**Trade rules (owner Dec 20):** `CODE` = the code GO trades. This is live today and the main result. `AI` = the saved AI side trades, for that 10m moment only. `BOTH` = the code GO trades only when the AI agrees. Each rule is a separate full run, because one-trade-at-a-time makes the paths differ.

## Inputs (owner / Engine 11 decisions, Dec 20)
- **Prices:** raw contract bars, never back-adjusted levels.
  - ESZ6 up to Fri Dec 11 21:55Z.
  - ESH7 from Sun Dec 13 23:00Z.
  - A trade still open at the roll is marked at the last ESZ6 close.
- **Zones:** `data/engine3/backtest/zones-history-20261220.json`, the git version of the zones file before each session. This is the same file Engine 3's job uses.
- **Engine 22:** the reviewed hindsight file `/var/data/replay/engine22/backtest/hindsight-minute-minor-2026-10-20_2026-12-18.jsonl` (#997), MINUTE degree. Prices are moved onto ESZ6 before the roll (the same as Engine 3's job). A point counts only after its confirmation close. Results are labelled "hindsight wave labels".
- **Engine 4 baselines:** front-contract 5m volume. Dec 10, 11 and 14 are left out (roll-split volume).
- **Active Move:** off (owner Dec 20 15:15–15:18: removed from Engines 3 and 6). No Engine 29 input.
- **Stop (owner Dec 21):** the shared Strategy 1 stop (`logic/strategy1/strategy1Stop.js`, 11 pts past the far edge, outward to 0.25) through Engine 26B, as live. `--stop-rule LEGACY_0P25_PCT` = comparison run with the old 0.25 % distance passed to the same function (owner: "pass the old number in as a backtest setting"). Recorded in every run.
- **FOMC / CPI (Gate 1, Dec 21):** default = the owner's **Dec 10 window** (CPI: 1 h before 8:30 ET to 9:30 ET; FOMC: 1 h before 2:00 PM ET to the next weekday 9:30 ET), per the Engine 6 manager (#986 answer 13). `--event-whole-day` = the older Dec 20 rule below. Whether live follows: owner's call.
- **FOMC / CPI days (owner Dec 20 18:03 AZ, now `--event-whole-day`):** no new trades on those session days (`data/engine20/event-days-2026.json`: Oct 28 FOMC, Nov 10 CPI, Dec 9 FOMC, Dec 10 CPI; sources in the file). A trade already open keeps its management. This is a backtest rule; live has no such block yet. `--trade-event-days` runs without it for a comparison.
- **AI answers:** read from `/var/data/replay/engine3/v8/backtest/ai-cache/`, made once by `jobs/engine3V8Backtest.js --ai --max-usd <owner cap>`. Engine 20 never calls the AI.

## Limits printed with every run
- Engine 3 decides on 10m closes; Engine 6 is re-checked at live's measured pace (`checkCadence` in the run). The check is stamped at the close of the bar it saw (live decides ~1 min into its cycle). 5m closes only before the 1m history starts.
- No Engine 26 invalidations and no inherited hard blockers are modelled (optimistic).
- Market orders only: price past the entry area means no order (limits are not modelled).
- Ironbeam and owner manual exits are not simulated.
- A bar touching both the stop and a target counts as stop first.
- Weeks with no 1m history are filled and managed on 5m bars, flagged.
- Results are gross: no commission or slippage (MES $5/pt).

## Running it (Render shell, server only)
```
node services/core/jobs/engine20Backtest.js                                   # Oct 20 – Dec 18, CODE + AI + BOTH
node services/core/jobs/engine20Backtest.js --from 2026-11-30 --to 2026-12-18 --rule CODE --label harness-check
```
Output: `/var/data/replay/engine20/runs/<runId>.json` + `index.json`. Read with `GET /api/v1/engine20/backtest/runs` and `/runs/:runId`, which feed the chart's BACKTEST tab. No bars are ever written to the repo.

## Results sheet (`summarizeBacktest`)
- trades, wins, losses, scratches, win %
- points and $ (MES $5/pt)
- expectancy, average R, profit factor, average win and average loss
- max drawdown, longest losing streak, worst 5 trades
- % reaching P1 and P2, % stopped at breakeven, average minutes in a trade
- splits: long / short, overnight / regular hours, 3 / 1 contracts
- zone visits with no trade, by the engine that said no
- sample-size bucket: < 30 too few to judge, 30–99 early read, 100+ meaningful

Each split is shown for the whole window, the test period (Oct 20 – Nov 30) and the hold-out (Dec 1 – 18).

## Open
- The harness check on the real PAPER trades of Dec 1–18 (differences must be explained by rule changes or owner exits).
- The must-pass cases (Case 001/002/003, Dec 17 07:05, Engine 4 cases) as a report section.
- The BACKTEST tab in Frye-Dashboard.
- The owner's 2 other strategies.
