# Engine 20 — must-pass cases (Gate 2)

Owner: Engine 20 Prover (for the Engine 20 Manager). Game plan: project doc `ENGINE20_BACKTEST_MACHINE_GAME_PLAN_2026-12-21` (#986).
Rule: **no case is ever passed by tuning a rule or a threshold.** A failing case is reported with the engine that differs.
All tests use **synthetic prices** with the shape of the real case (no licensed market data in the repo). CI: `.github/workflows/engine20.yml` runs every case on every PR that touches Engine 20 or the engines it calls.

Status key: **PASS** = the chain test passes, and its control (the same shape that CAN trade) passes too, so a "no trade" cannot pass for the wrong reason. Controls hard-fail if the chain stops trading (e.g. Engine 6's `TRADE_HISTORY_UNAVAILABLE` on main before Gate 0 #1018). **FINDING** = the machine cannot do what the case expects; reported, not tuned.
Base: these tests run on Gate 1 (#1024, stacked on Gate 0 #1018): Engine 6 is re-checked at live's measured pace while a GO is active.

**Synthetic bars move about 1 tick (0.25 pt) a minute in the 2a fixture, and in small fixed steps in the chain cases: durations are not realistic. Never use these shapes to test time-based rules** (60-min GO limit, time of day, event windows).

**Stops (owner Dec 21):** the chain cases use the shared Strategy 1 stop, `strategy1StopPrice` (`logic/strategy1/strategy1Stop.js`: 11 pts past the far edge, rounded outward to 0.25). The controls check that the trade's stop equals it; no test holds its own stop number. The 2a fixture keeps the **journal** stops of the 11 real trades (history; that is how +57.0 was made).
Re-check under the 11-pt stop (#1025 / #1026, on #1024 2459807): **no case outcome changed.** Only the controls' stops moved (LONG 1000–1040: 997.5 → 989, risk 29.1 → 37.6, still 3 contracts; SHORT 7082–7130: 7148 → 7141, risk 52.6 → 45.6, still 1 contract). Every exit is the same, because no stop is touched in these shapes. The no-trade cases are decided before any stop exists.

Times: AZ unless marked Z. Contracts: ESZ6 to Fri Dec 11 21:55Z, ESH7 from Sun Dec 13 23:00Z.

## Gate 2a — the 11 real PAPER trades, management only

| What | Expected | Decides | Source | Engine test | Engine 20 test | Status |
|---|---|---|---|---|---|---|
| 11 Strategy 1 PAPER trades, Nov 30 – Dec 17 (ESZ6 ×10, ESH7 ×1), today's Engine 9 v2 rules (halfway breakeven, 50% lock after P1), no owner exits | **+57.0 pts** in total; each trade's exits as in the proof | Engine 9 v2 `advanceManagement` | #993 (merged); #986 comment 7891043803 (v1 = v2 = +57.0 on the server 1m archive) | `engine9V2Advance.test.js` (goldens G1–G8, properties) | `engine20RealTrades.test.js` (one test per trade + the total) | **PASS** |

How: the fixture `services/core/tests/fixtures/engine20/real-paper-trades-20261130-20261217.json` holds only journal facts (entry, stop, plan blocks) and the favourable excursions that drive Engine 9 (best profit before the exit, the retrace that hit the stop). The test builds synthetic 1m bars through those points and calls the real `advanceManagement` one closed bar at a time. Re-run on the real archive by the Prover on Dec 21: same exits, +57.0, no flags (optional test with `ENGINE20_PROOF_DIR`, never in CI).

Per trade (points summed over contracts): Nov 30 L 0 · Dec 1 L 0 · Dec 2 S 0 · Dec 3 S +215.75 · Dec 4 L 0 · Dec 7 S +122.5 · Dec 9 L +60 · Dec 9 S (1 ct) +33 · Dec 10 01:46Z S −156.75 · Dec 10 18:45Z S 0 · Dec 17 S −217.5 = **+57.0**.

## Gate 2c — the must-pass cases

| # | Case | Contract / zone | Expected | Decides | Source | Engine test (file: test) | Engine 20 chain test (`engine20MustPass.test.js`) | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | **Case 001** — Dec 16 23:05 AZ: SHORT GO with price under the bottom of the zone in an up move (sat 7062–7090 for 6 h) | ESH7 · 7082–7130 (mid 7106) | **No trade** (CODE, AI and BOTH) | Engine 3 v8 cage: LOCATION + 30m EMA10 | `docs/engines/ENGINE3.md` §00 (owner Dec 18); `docs/engine3/LEARNING_LOG.md` (Dec 16–17); project doc `ENGINE3_LOCKED_CASE_TESTS` | `engine3V8.test.js`: "Case 001 (Dec 16 23:05 / Dec 17 00:05): up from BELOW the zone…"; "Case 001 cage: sellers take and hold the midline inside the zone…" | "Case 001 (Dec 16 23:05 AZ)…": Engine 3 woke at the zone and said no; no SHORT under CODE / AI / BOTH (control: "Dec 17 07:05 control" — same zone, SHORT from the right side trades) | **PASS** |
| 2 | **Dec 17 07:05Z (00:05 AZ)** — the real fill of that GO: market 7075.5, below the zone, 30.5 pts from the plan | ESH7 · 7082–7130 | **A fill inside Engine 3's `entryArea`, or none** | Engine 6 v2 market rule (inside → MARKET, past → none); Engine 8 fill | `ENGINE3.md` §00 "Entry"; ENGINE20.md "Limits"; Atlas #986 (Dec 20) | `engine6V2Wiring.test.js`: "order rule (market only): inside -> MARKET; past the area -> no order…"; `engine3V8.test.js`: "Entry area is published for Engine 6 / 8…"; `engine8ReplayFill.test.js`: "Dec 17 shape…" | "Dec 17 07:05 control…" (fill inside 7094–7130); "every chain fill is inside Engine 3's entry area (and the control does fill), at every check cadence"; "Engine 4 confirms only after price left the entry area -> no fill, for the right reason": Engine 3 GO SHORT, Engine 4 SELLERS confirmed late at 7090/7087 (inside the zone, past the area), Engine 6 refuses with `ENGINE3_NO_ELIGIBLE_GO` (Engine 3 no longer marks the GO entry-ok) | **PASS** |
| 2b | Dec 17 07:05 at live's cadence | same | same, at `LIVE_MEASURED` (~75 s cycles + 3-min cron, fill ~95 s after the check), `EVERY_1M` and `TEN_MINUTE_CLOSES_ONLY` | Engine 20 cadence (Gate 1 `CHECK_CADENCES`) | STATE.md "Facts locked" (Atlas Dec 21); #986 answer 12 | — | the two tests above loop over every cadence | **PASS** |
| 3 | **Case 003** — Dec 17 night: price sits on the top edge 7218.5–7242 all evening in an up move, never near the midline (low 7218.5 at 19:40) | ESH7 · 7186–7226 (mid 7206) | CODE: **no trade**. Only the AI hold-outside exception (`LONG_HOLDING_ABOVE_ZONE`) may trade it | Engine 3 v8 (code caller stays inside the drawn zone; AI exception) | `ENGINE3.md` §00 items 5–6 (owner Dec 18 11:32; stop owner Dec 20 13:17); `docs/engine3/LEARNING_LOG.md` Dec 17 | `engine3V8.test.js`: "Case 003 (Dec 17 night): price holds just above the TOP of the zone…" | "Case 003 … CODE never trades it; BOTH cannot either" | **CODE: PASS** |
| 3b | Case 003, AI side | same | the AI rule may trade it | Engine 20 AI path + Engine 6 | as above | — | `test.todo` (see finding 3) | **FINDING** |
| 4 | **E4 Nov 30 04:00** — LONG approved at relVol 0.63 (after hours) | ESZ6 | Engine 4 **NONE** → no trade | Engine 4 v8 (relVol ≥ 1.0; after hours ≥ 1.3×) | `docs/engines/ENGINE4.md` §2, golden list | `engine4V8.test.js`: "low volume never qualifies (relVol < 1.0)"; "after hours a bar needs 1.3x normal…" | "E4 case Nov 30 04:00…" | **PASS** |
| 5 | **E4 Nov 30 05:01** — SHORT approved at relVol 0.68 | ESZ6 | Engine 4 **NONE** → no trade | Engine 4 v8 | ENGINE4.md §2 | as row 4 | "E4 case Nov 30 05:01…" | **PASS** |
| 6 | **E4 Dec 1 08:16** — SHORT confirmed on one candle | ESZ6 | **No single-candle confirm** → no trade | Engine 4 v8 Path A (two bars, never one) | ENGINE4.md §2, §5 | `engine4V8.test.js`: "never one candle: one qualifying bar is DEVELOPING only, side stays NONE" | "E4 case Dec 1 08:16…" | **PASS** |
| — | Control: the same shapes CAN trade (LONG at 1000–1040; SHORT at 7082–7130) | synthetic | one trade each | whole chain | — | `engine20Chain.test.js` | "control: …", "Dec 17 07:05 control: …"; "AI rule: an AI LONG on the control shape trades" | **PASS** (hard-fail if the chain stops trading) |

The Engine 4 chain tests change only the volume of the control's shape (0.63× / 0.68× after hours; one heavy 5m candle). Real minute-level times are not reproduced; the shapes are.

## Findings for the engine managers (not tuned here)
1. **Gate 0 (#1018) is needed for any chain test to mean something.** On `main`, `decideEngine6V2` refuses every GO with `TRADE_HISTORY_UNAVAILABLE` (the chain passes no strategy trade history). This PR now sits on #1024 → #1018; the controls hard-fail if that ever returns.
2. **The AI rule traded nothing (on main) — FIXED by Gate 1 (#1024).** On main, Engine 6 v2 refused the AI rule's GO (`ENGINE3_GO_KEY_INCONSISTENT`, `ENGINE3_CALL_NOT_GO_SIDE`, `ENGINE3_UNHEALTHY_OR_STALE`). #1024 shapes the AI GO like a real Engine 3 GO; the AI control now trades, and is a real test.
3. **Case 003's AI exception cannot happen in the backtest.** Engine 3 v8 offers `LONG_HOLDING_ABOVE_ZONE` only with a `RUNNING_UP` Active Move; the backtest passes no Active Move (owner Dec 20: removed from Engines 3 and 6). The AI path also checks the drawn-zone `entryArea`, and price above the zone is past it. **BOTH can never trade Case 003** (it needs a code GO). → owner / Engine 3 Manager / Wiring decision.
4. Wording: "Dec 17 07:05" is the journal time in UTC (00:05 AZ); it is the fill of the Case 001 GO.
5. In the late-volume Dec 17 shape, the stand-down comes from Engine 3 (`entryOk` false once its 10m close is past the area), read by Engine 6 as `ENGINE3_NO_ELIGIBLE_GO`. Engine 6's own `PRICE_PAST_ENTRY_AREA` check is not what decides there (`counters.stoodDownPastEntryArea` stays 0). Same outcome (no fill); noted so nobody expects the Engine 6 reason in run reports for this shape.
