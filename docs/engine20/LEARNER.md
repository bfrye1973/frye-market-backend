# Engine 20 Strategy Learner — training file

Owner: Brian. Trainer: Claude Engine 20 Manager. Agent: `.claude/agents/engine20-learner.md`.
Status labels: PROPOSED / TESTING / REJECTED / OWNER_DECIDED.

## Baseline
Run `E20R-20261221T011420` (git `ee14470d`+#1008), Oct 20 – Dec 18, CODE (live) rule:
- 24 trades, 46% win rate, **+346.25 pts** (+$1,731 MES gross)
- profit factor 1.49, max drawdown 268 pts, longest losing streak 3
- FOMC / CPI days skipped
- Most trades were managed on 5m bars because of a 1m download gap (fixed in #1009, so a rerun is due)
- Sample size: too few to judge

## First review by the Engine 20 Manager (Dec 20 2026) — training examples

### A. The trades
- **The 30m EMA10 cage already does its job.** All 24 trades were on the EMA10's side, and 23 of 24 were also on the EMA20's side. An "EMA side" filter adds nothing: it would remove nothing.
- **The big losers lose straight away.** The five 3-contract losers (Oct 22 −99, Oct 26 −109.5, Oct 30 −88.5, Nov 17 −114, Nov 18 −111.75 = −522.75 pts) went at most 0.5–9 pts in their favour (MFE) before the stop. Four of the five were overnight. Open question: is there a sign at entry? Candidates: Engine 4 strength, the time since the GO formed, the distance from the midline.
- **Scratches:** 4 trades went 17–31 pts their way, then came back to breakeven (the halfway-to-P1 rule). Open question: what would a "lock part at P1-distance × X" variant do? That is Engine 9's rule and the owner's call.
- Splits (all small samples):

| Split | Trades | Points |
|---|---|---|
| Overnight | 17 | +229.75 |
| Regular hours | 7 | +116.5 |
| Long | 13 | +221 |
| Short | 11 | +125.25 |
| 3 contracts | 14 | +193.25 |
| 1 contract | 10 | +153 |

### B. Engine 3 GOs that did not trade (61)
- 11 ran **40+ pts their way within 2 h with less than 20 against**. Examples:

| Date | GO | Move | Why no trade |
|---|---|---|---|
| Nov 19 | SHORT | +133 | E6: entry location |
| Dec 17 | LONG | +101 | E3 / E4 timing, then location |
| Nov 27 | SHORT | +82.5 | E6: Engine 4 had not confirmed |
| Nov 9 | LONG | +101.5 | E3 WAIT by the trade moment |
| Oct 29 | SHORT | +50 | E6: entry location |
| Nov 5 | SHORT | +41.75 / +47 | E6: entry location |

- About as many ran hard **against** their side: Nov 25 −119 / −118, Dec 9 −125, Dec 10 −76.75, Oct 21 −40.75. **Taking every missed GO is not a free fix.** Any rule has to separate these two groups.
- Recurring causes, each 3+ times:
  1. **Timing:** Engine 3 and Engine 4 never agreed while price was inside the entry area (Dec 17 morning: E4 confirmed before the GO and faded as it formed; Dec 17 afternoon and Nov 27: E4 confirmed after price had left).
  2. **Location:** the GO was past the entry area (≤ 25% of the width past the midline) at the moment E4 agreed.

### C. Trends with no GO
- **Dec 17 – 18:** 62 of 64 30m closes were above the 30m EMA20, with 16 dips to it that closed back above. Price ran through the zones 7186 → 7373 with no midline pullback. Engine 3 said "too far past the midline" each time.
- **Candidate (owner's idea): a 30m EMA ride setup.** Not yet in any rule. Needs the owner's rules: EMA10 or EMA20, trigger, stop, target.

## Open candidates (status) — updated Dec 20 evening (Learner review below, section L1)
| # | Candidate | Cause it targets | Owner of the rule | Status |
|---|---|---|---|---|
| 1 | Engine 4 "memory": a same-visit, same-side E4 confirmation from the last 60 min still counts when the GO is live and price is in the entry area | Timing (E3 / E4 never agree at the same 10m close) | Engine 4 + Engine 6 managers; owner decides | **PROPOSED** (L1 fix 1) |
| 2 | Limit at the entry-area edge when E4 agrees after price left | Location | Engine 6 / 8 | **REJECTED for now**: 1 fill in 60 days, a loser (L1) |
| 3 | 30m EMA ride (new setup) | Trend with no GO | owner | **REJECTED as a plain rule** (L1 section C); a narrower version is the next test |
| 4 | Early-failure exit (trade not +X within Y min) | Big losers lose at once | Engine 9 / owner | **REJECTED**: 20 variants, no stable region (L1) |
| 5 | No GO against a running Engine 22 Minute W5 | GOs fading a fifth wave | Engine 3 (+ Engine 22) ; owner | **PROPOSED, too few to judge** (L1 fix 2) |
| 6 | Entry area 20% past the midline instead of 25% | Late entries | Engine 3 entry test sheet | **PROPOSED for Engine 3's entry test only** (L1 fix 3) |
| 8 | 4H SMI as a filter (direction, location or turn) | Owner idea: does the 4H SMI hold with the trends | Engine 3 / owner | **REJECTED** (L2): no setting helps in every month |
| 9 | Strategy 2: 4H SMI trend-ride (separate strategy) | Owner's way of trading the trend | owner | **NOT PROVEN** (L3): the owner's rules as read lose; positive versions are fragile and best-of-122 |
| 7 | Skip the first GO at a zone (need an earlier GO there in the last 24–72 h) | Fast losers on a fresh zone | Engine 3 ; owner | **WATCH**, too few to judge (L1 fix 4) |

## Owner decisions
- Dec 20 18:30 AZ: study **every** trade Oct 20 – Dec 18 (no hold-out inside the window). The real check is new days from Dec 21.

## Variants tried so far: 341
- L5 (Dec 20 evening): 71 Strategy A (4H SMI always-in) variants: 34 single confirmations, 11 combos/stops, 14 stop neighbours, 1 old-timing reference, 9 zone variants, 2 zone looks.
- L4 (Dec 20 evening): 30 Strategy 2 SMI-regime variants.
- L3 (Dec 20 evening): 122 Strategy 2 (trend-ride) variants.
- L2 (Dec 20 evening): 24 full-chain 4H SMI variants + 4 split looks.
- L1 (Dec 20 evening): 55 full-chain variants, 18 EMA-ride scan variants, 17 split looks on the 94-GO uniform sample. Every result in L1 is shown with its family; nothing was picked from a larger hidden set.

---

## L1. Learner — first full review of every trade, Oct 20 – Dec 18 (Dec 20 2026, evening)
Run `E20R-20261221T011420`, git `02199c6b` (+#1008), CODE rule (live), Oct 20 – Dec 18, all trades used (owner 18:30). **Variants tried: 90** (55 chain, 18 EMA scan, 17 split looks). Baseline: 24 trades, +346.25 pts, max drawdown 268, longest losing streak 3. **Sample size: too few to judge** (24 trades; every variant below has 7–43 trades).

**How it was done.** The run was replayed locally with a scratch copy of `chain.js` (same engine functions; extra trace and "what if" hooks only; nothing in the repo changed). Bars: ESZ6 = Engine 11 back-adjusted − 63.75, ESH7 = the live-contract 10m feed, 5m from the back-adjusted feed; Engine 22 built in-process from the #997 owner labels exactly as the job does. The local replay **reproduces the server run trade for trade** (24 trades, +346.25, same exits); the only difference is one MFE by 1 pt (Dec 11 03:00, 1m on the server vs 5m here). All "what if" runs are labelled; management is on 5m bars (the server used 1m only Dec 7 – 11; fix #1009 pending). A "uniform sample" check also replays every one of the 98 Engine 3 GOs as if it traded at its own GO close with the real Strategy 1 stop / P1 / P2, 40-pt sizing, halfway breakeven and 50% lock (a simplified Engine 9 on 5m bars that reproduces all 24 real trades exactly). It ignores one-trade-at-a-time, so its trades overlap: it ranks facts, it is not a result.

### A. Every trade (24)
Times AZ (entry = the 10m close). "30m close vs EMA" = last completed 30m close minus the EMA, in the trade's favour (+ = on the trade's side). E22 = Minute wave and its direction (hindsight labels). "Entry past mid" = points past the midline in the trade's direction (% of zone width). End: P2 / P1 / P1+lock / BE (breakeven) / STOP.

| # | AZ time | Side | Zone → target | Entry | Stop | P1 / P2 | C | End | Pts | MFE / MAE | Hrs | E22 wave | 30m close vs EMA10 / EMA20 | E4 | GO→fill | Entry past mid | Min in trade |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 10-20 07:50 | LONG | 7764-7792.75 → 7820.75-7841.25 | 7781 | 7744.5 | 7820.75 / 7831 | 3 | BE | 0 | 31.25 / 34.75 | RTH | W1 DOWN | +45.81 / +48.46 | BUYERS | 0 | 2.63 (9%) | 1695 |
| 2 | 10-21 15:30 | SHORT | 7764-7792.75 → 7698.5-7723.25 | 7776.25 | 7812.25 | 7723.25 / 7711 | 3 | P2 | 183.5 | 65.5 / 1 | ON | W1 DOWN | +17.09 / +13.54 | SELLERS | 0 | 2.13 (7%) | 635 |
| 3 | 10-22 15:40 | LONG | 7698.5-7723.25 → 7764-7792.75 | 7712.25 | 7679.25 | 7764 / 7778.5 | 3 | STOP | -99 | 0.5 / 34.25 | ON | W1 DOWN | +8.13 / +3.64 | BUYERS | 0 | 1.38 (6%) | 735 |
| 4 | 10-25 18:10 | SHORT | 7651.75-7675 → 7615.5-7635.5 | 7657.75 | 7694.25 | 7635.5 / 7625.5 | 3 | STOP | -109.5 | 6 / 36.5 | ON | W1 DOWN | +9.22 / +12.43 | SELLERS | 0 | 5.63 (24%) | 675 |
| 5 | 10-29 15:40 | SHORT | 7694-7713.75 → 7655.25-7677 | 7700.75 | 7733.25 | 7677 / 7666.25 | 3 | P2 | 92.75 | 35.5 / 9.25 | ON | W3 DOWN | +29.11 / +39.17 | SELLERS | 0 | 3.13 (16%) | 190 |
| 6 | 10-30 12:00 | SHORT | 7571.5-7585.75 → 7501.25-7525 | 7575.25 | 7604.75 | 7525 / 7513.25 | 3 | STOP | -88.5 | 7 / 45.25 | RTH | W3 DOWN | +36.03 / +59.24 | SELLERS | 0 | 3.38 (24%) | 55 |
| 7 | 11-03 07:20 | LONG | 7571.5-7585.75 → 7615.5-7635.5 | 7581.25 | 7552.5 | 7615.5 / 7625.5 | 3 | P1+lock | 71.25 | 37 / 10.5 | RTH | W3 DOWN | +11.38 / +11.48 | BUYERS | 0 | 2.63 (18%) | 135 |
| 8 | 11-03 20:00 | SHORT | 7501.25-7525 → 7457.75-7473 | 7507.25 | 7544 | 7473 / 7465.5 | 3 | BE | 0 | 17.25 / 0.25 | ON | W3 DOWN | +49.28 / +65.81 | SELLERS | 0 | 5.88 (25%) | 20 |
| 9 | 11-04 00:20 | LONG | 7571.5-7585.75 → 7615.5-7635.5 | 7579.75 | 7552.5 | 7615.5 / 7625.5 | 3 | P2 | 127.25 | 46.5 / 1.5 | ON | W3 DOWN | +26.38 / +21.6 | BUYERS | 0 | 1.13 (8%) | 125 |
| 10 | 11-04 03:40 | LONG | 7655.25-7677 → 7694-7713.75 | 7668 | 7636 | 7694 / 7704 | 3 | BE | 0 | 19.75 / 5.5 | ON | W3 DOWN | +59.49 / +79.77 | BUYERS | 0 | 1.88 (9%) | 90 |
| 11 | 11-04 05:40 | LONG | 7655.25-7677 → 7694-7713.75 | 7667.25 | 7636 | 7694 / 7704 | 3 | P1+lock | 56.25 | 45.75 / 16.75 | ON | W3 DOWN | +20.82 / +48.58 | BUYERS | 0 | 1.13 (5%) | 120 |
| 12 | 11-05 18:00 | SHORT | 7383.5-7416.75 → 7290-7348 | 7392.25 | 7435.5 | 7358.5 / 7319 | 1 | BE | 0 | 20.5 / 24.75 | ON | W3 DOWN | +1.23 / +56.25 | SELLERS | 0 | 7.88 (24%) | 285 |
| 13 | 11-06 03:10 | LONG | 7383.5-7416.75 → 7457.75-7473 | 7401.25 | 7365 | 7457.75 / 7465.5 | 3 | P2 | 185 | 67.75 / 23.25 | ON | W3 DOWN | +14.69 / +7.86 | BUYERS | 0 | 1.13 (3%) | 285 |
| 14 | 11-08 17:00 | SHORT | 7383.5-7416.75 → 7290-7348 | 7393.25 | 7435.5 | 7358.5 / 7319 | 1 | STOP | -42.25 | 7.75 / 45.75 | ON | W4 UP | +17.11 / +20.66 | SELLERS | 0 | 6.88 (21%) | 140 |
| 15 | 11-17 02:30 | SHORT | 7383.5-7416.75 → 7290-7348 | 7397.5 | 7435.5 | 7358.5 / 7319 | 3 | STOP | -114 | 1.25 / 43.75 | ON | W5 DOWN | +25.48 / +36.39 | SELLERS | 0 | 2.63 (8%) | 125 |
| 16 | 11-18 01:50 | LONG | 7383.5-7416.75 → 7457.75-7473 | 7402.25 | 7365 | 7457.75 / 7465.5 | 3 | STOP | -111.75 | 9 / 40 | ON | W5 DOWN | +15.88 / +17.85 | BUYERS | 0 | 2.13 (6%) | 235 |
| 17 | 11-19 08:50 | SHORT | 7290-7348 → 7190.25-7234.75 | 7305.25 | 7366.5 | 7251.75 / 7212.5 | 1 | P1 | 53.5 | 79.75 / 48.75 | RTH | W5 DOWN | +59.49 / +61.92 | SELLERS | 0 | 13.75 (24%) | 75 |
| 18 | 11-25 12:00 | LONG | 7145-7205 → 7295.75-7334.5 | 7184.25 | 7127 | 7271.5 / 7315.25 | 1 | P1 | 87.25 | 88.5 / 19.5 | RTH | C UP | +73.93 / +79.25 | BUYERS | 0 | 9.25 (15%) | 1835 |
| 19 | 12-03 20:20 | SHORT | 7325.25-7378.5 → 7159.25-7205.75 | 7340.75 | 7397 | 7235 / 7182.5 | 1 | P1 | 105.75 | 107 / 55.5 | ON | W3 DOWN | +47.72 / +51.29 | SELLERS | 0 | 11.13 (21%) | 5075 |
| 20 | 12-11 03:00 | LONG | 6988-7034 → 7082-7130 | 7022 | 6970.5 | 7067.75 / 7106 | 1 | P1 | 45.75 | 47 / 4.5 | ON | W3 DOWN | +6.8 / -6.76 | BUYERS | 0 | 11 (24%) | 105 |
| 21 | 12-11 09:40 | LONG | 7082-7130 → 7186-7226 | 7115.25 | 7064.25 | 7170 / 7206 | 1 | STOP | -51 | 2.5 / 51 | RTH | W4 UP | +46.3 / +57.66 | BUYERS | 0 | 9.25 (19%) | 260 |
| 22 | 12-14 22:20 | LONG | 7082-7130 → 7186-7226 | 7112.75 | 7064.25 | 7170 / 7206 | 1 | STOP | -48.5 | 13.25 / 53.5 | ON | W5 DOWN | +14.42 / +11.42 | BUYERS | 0 | 6.75 (14%) | 570 |
| 23 | 12-15 10:50 | SHORT | 6988-7034 → 6892-6944 | 7001.5 | 7051.75 | 6957.5 / 6918 | 1 | P1 | 44 | 44 / 32.75 | RTH | W5 DOWN | +40.21 / +60.55 | SELLERS | 20 | 9.5 (21%) | 190 |
| 24 | 12-16 02:20 | LONG | 6988-7034 → 7082-7130 | 7012 | 6970.5 | 7067.75 / 7106 | 1 | STOP | -41.5 | 5.75 / 46.5 | ON | W1 UP | +8.09 / +11.16 | BUYERS | 0 | 1 (2%) | 330 |

**What winners and losers share (too few to judge):**
- **No entry fact separates them.** Averages winners vs losers: 30m close vs EMA10 +31.6 vs +20.1; vs EMA20 +35.3 vs +25.6; 2-h momentum +43.7 vs +26.7; entry past mid 14.7% vs 13.8%; risk 42.6 vs 39.7. Every one overlaps.
- **Losers die at once.** The 9 losers went 0.5–13.25 pts their way (average 5.9) before the stop; the winners averaged 60.4. The five 3-contract losers (−522.75 pts) had MFE 0.5–9 and four were overnight; their entries looked normal (6–24% past the midline, +8 to +36 above the EMA10, E4 agreeing).
- **Every trade filled at the GO close** (GO→fill 0 min), except Dec 15 10:50 (20 min).
- **E22 wave:** W3 trades 11 for **+595.5**; W1 / W4 / W5 trades 12 for **−336.5**. Hindsight labels, 24 trades: a lead, not a rule.
- **Scratches:** 4 trades went 17–31 pts their way and came back to breakeven (halfway rule, Engine 9). Not tested (the 50% is a constant in Engine 9's code; owner rule).

### B. Every Engine 3 GO that did not trade (74)
There were **98 GOs**: 24 traded, **74 did not**. (The Manager's 61 counts only GOs in visits that never traded; 13 more were in visits that traded once.) Cause, from every 10m cycle of each GO's life:

| Cause | GOs | As trades (uniform sample) |
|---|---|---|
| One trade at a time | 24 | 24 sims, +240.3, avg +10.0 |
| Timing: E4 confirmed earlier in the visit, faded before the GO | 16 | 15 sims, +36.8, avg +2.5 |
| FOMC / CPI day | 14 | 14 sims, +168, 4 W / 7 L |
| E4 never confirmed during the GO | 10 | 10 sims, +541.3, avg +54.1 |
| Timing: E4 confirmed only after price left the entry area | 7 | 7 sims, +439.5, avg +62.8 |
| No next zone in the direction | 3 | — |

Every untraded GO (best / worst = from the GO close over the next 2 h; "First 40" = which side reached 40 pts first; "as a trade" = the uniform sample):

| AZ time | Side | Zone | Cause | Hrs | E22 | Best / worst 2 h | First 40 | As a trade (sim) |
|---|---|---|---|---|---|---|---|---|
| 10-20 15:10 | LONG | 7764-7792.75 | one trade at a time | ON | W1 DOWN | +1 / −15 | — | 0 (1c) |
| 10-20 17:30 | LONG | 7764-7792.75 | one trade at a time | ON | W1 DOWN | +2.75 / −13.75 | — | 0 (3c) |
| 10-20 19:00 | LONG | 7764-7792.75 | one trade at a time | ON | W1 DOWN | +6 / −1.5 | — | 0 (3c) |
| 10-20 22:00 | SHORT | 7764-7792.75 | one trade at a time | ON | W1 DOWN | +11.25 / −3.25 | — | -104.25 (3c) |
| 10-21 06:00 | LONG | 7764-7792.75 | one trade at a time | ON | W1 DOWN | +4.75 / −28.25 | — | 0 (3c) |
| 10-21 07:00 | SHORT | 7764-7792.75 | one trade at a time | RTH | W1 DOWN | +23 / −22.75 | — | -114.75 (3c) |
| 10-23 07:30 | SHORT | 7651.75-7675 | E4 never confirmed | RTH | W1 DOWN | +3.25 / −38.75 | — | -107.25 (3c) |
| 10-26 10:40 | LONG | 7698.5-7723.25 | timing: E4 earlier, faded | RTH | W2 UP | +9.75 / −10.5 | — | 0 (3c) |
| 10-26 23:50 | SHORT | 7698.5-7723.25 | timing: E4 earlier, faded | ON | W2 UP | +9.25 / −4.5 | — | -101.25 (3c) |
| 10-27 01:40 | SHORT | 7698.5-7723.25 | timing: E4 earlier, faded | ON | W2 UP | +5.25 / −15.25 | — | -102.75 (3c) |
| 10-27 03:10 | LONG | 7698.5-7723.25 | E4 never confirmed | ON | W2 UP | +29.75 / −6.5 | — | 0 (3c) |
| 10-29 12:30 | SHORT | 7730.25-7758 | timing: E4 after price left | RTH | W3 DOWN | +32 / −16.25 | — | 102.75 (3c) |
| 10-29 17:20 | SHORT | 7694-7713.75 | one trade at a time | ON | W3 DOWN | +35.5 / −2 | — | 92.75 (3c) |
| 11-02 19:50 | SHORT | 7571.5-7585.75 | timing: E4 earlier, faded | ON | W3 DOWN | +14.25 / −1.5 | — | 0 (3c) |
| 11-04 21:20 | SHORT | 7694-7713.75 | timing: E4 earlier, faded | ON | W3 DOWN | +9 / −10 | — | -99.75 (3c) |
| 11-04 23:30 | LONG | 7694-7713.75 | timing: E4 earlier, faded | ON | W3 DOWN | +13.5 / −5.75 | — | 0 (3c) |
| 11-05 10:20 | SHORT | 7457.75-7473 | timing: E4 after price left | RTH | W3 DOWN | +76 / −1.25 | 40 FOR | 174.75 (3c) |
| 11-05 13:50 | SHORT | 7383.5-7416.75 | timing: E4 earlier, faded | ON | W3 DOWN | +51.75 / −16.25 | 40 FOR | 90.75 (3c) |
| 11-05 20:00 | LONG | 7383.5-7416.75 | one trade at a time | ON | W3 DOWN | +2.5 / −30.5 | — | -43.25 (1c) |
| 11-06 04:40 | LONG | 7383.5-7416.75 | one trade at a time | ON | W3 DOWN | +6.75 / −26.75 | — | 174.5 (3c) |
| 11-06 06:20 | SHORT | 7383.5-7416.75 | one trade at a time | ON | W3 DOWN | +14.5 / −76.5 | 40 AGAINST | -43 (1c) |
| 11-09 06:00 | LONG | 7457.75-7473 | E4 never confirmed | ON | W4 UP | +57.5 / −16.75 | 40 FOR | 123.75 (3c) |
| 11-09 07:00 | LONG | 7457.75-7473 | E4 never confirmed | RTH | W4 UP | +98 / −10.75 | 40 FOR | 128.25 (3c) |
| 11-09 16:10 | LONG | 7571.5-7585.75 | FOMC/CPI day | ON | W4 UP | +4.75 / −12.25 | — | 0 (3c) |
| 11-09 18:10 | SHORT | 7571.5-7585.75 | FOMC/CPI day | ON | W4 UP | +4.5 / −9.5 | — | 179.5 (3c) |
| 11-09 18:30 | LONG | 7571.5-7585.75 | FOMC/CPI day | ON | W4 UP | +4.75 / −4.75 | — | 0 (3c) |
| 11-09 21:20 | SHORT | 7571.5-7585.75 | FOMC/CPI day | ON | W4 UP | +0 / −16 | — | 179.5 (3c) |
| 11-09 21:50 | LONG | 7571.5-7585.75 | FOMC/CPI day | ON | W4 UP | +19.5 / −1 | — | 0 (3c) |
| 11-10 03:10 | LONG | 7571.5-7585.75 | FOMC/CPI day | ON | W4 UP | +3.5 / −9.5 | — | -83.25 (3c) |
| 11-10 05:20 | SHORT | 7571.5-7585.75 | FOMC/CPI day | ON | W4 UP | +66.25 / −21.5 | 40 FOR | 174.25 (3c) |
| 11-10 11:00 | SHORT | 7501.25-7525 | FOMC/CPI day | RTH | W4 UP | +10.25 / −32 | — | -99.75 (3c) |
| 11-10 19:30 | LONG | 7571.5-7585.75 | E4 never confirmed | ON | W4 UP | +10.25 / −4 | — | 78.75 (3c) |
| 11-11 09:20 | LONG | 7615.5-7635.5 | E4 never confirmed | RTH | W4 UP | +33.25 / −0 | — | 99.25 (3c) |
| 11-15 20:00 | LONG | 7571.5-7585.75 | E4 never confirmed | ON | W5 DOWN | +1.25 / −28 | — | -84.75 (3c) |
| 11-18 02:50 | LONG | 7383.5-7416.75 | one trade at a time | ON | W5 DOWN | +3.75 / −21 | — | -40.75 (1c) |
| 11-18 23:50 | LONG | 7383.5-7416.75 | timing: E4 after price left | ON | W5 DOWN | +20.5 / −0.75 | — | 0 (1c) |
| 11-19 08:10 | SHORT | 7383.5-7416.75 | timing: E4 after price left | RTH | W5 DOWN | +187.5 / −4 | 40 FOR | 197.5 (3c) |
| 11-19 13:30 | SHORT | 7190.25-7234.75 | no next zone | ON | W5 DOWN | +35.75 / −15 | — | no target |
| 11-24 06:20 | SHORT | 7138-7210.75 | timing: E4 earlier, faded | ON | B DOWN | +7.75 / −80.75 | 40 AGAINST | -69 (1c) |
| 11-24 20:00 | SHORT | 7145-7205 | E4 never confirmed | ON | B DOWN | +4.25 / −25.25 | — | 97.25 (1c) |
| 11-24 21:00 | SHORT | 7145-7205 | E4 never confirmed | ON | B DOWN | +21.5 / −7.75 | — | 107 (1c) |
| 11-24 21:50 | SHORT | 7145-7205 | E4 never confirmed | ON | B DOWN | +13.75 / −6.75 | — | 99 (1c) |
| 11-25 08:30 | SHORT | 7002.75-7040 | no next zone | RTH | C UP | +12.5 / −118.25 | 40 AGAINST | no target |
| 11-25 09:50 | SHORT | 7002.75-7040 | timing: E4 earlier, faded | RTH | C UP | +5 / −191.75 | 40 AGAINST | no target |
| 11-25 14:50 | LONG | 7145-7205 | one trade at a time | ON | C UP | +30 / −2.25 | — | 83.25 (1c) |
| 11-26 21:40 | LONG | 7295.75-7334.5 | timing: E4 after price left | ON | C UP | +12.25 / −7 | — | -44.25 (1c) |
| 11-27 01:20 | LONG | 7295.75-7334.5 | timing: E4 earlier, faded | ON | C UP | +22.75 / −2 | — | -42.75 (1c) |
| 11-27 05:20 | SHORT | 7295.75-7334.5 | timing: E4 earlier, faded | ON | C UP | +18 / −8.75 | — | 84 (1c) |
| 11-27 06:40 | SHORT | 7295.75-7334.5 | timing: E4 earlier, faded | RTH | C UP | +90 / −1.5 | 40 FOR | 85.5 (1c) |
| 12-03 04:50 | SHORT | 7325.25-7378.5 | timing: E4 after price left | ON | C UP | +35.25 / −5 | — | -46.25 (1c) |
| 12-03 07:00 | LONG | 7325.25-7378.5 | timing: E4 earlier, faded | RTH | W2 UP | +36.25 / −6.5 | — | 46 (1c) |
| 12-04 03:30 | LONG | 7325.25-7378.5 | one trade at a time | ON | W3 DOWN | +18.75 / −4 | — | 0 (1c) |
| 12-04 08:00 | SHORT | 7325.25-7378.5 | one trade at a time | RTH | W3 DOWN | +33.75 / −5.25 | — | 109.25 (1c) |
| 12-06 18:20 | SHORT | 7268-7308 | one trade at a time | ON | W3 DOWN | +9.75 / −26.75 | — | 42 (1c) |
| 12-06 21:40 | SHORT | 7268-7308 | one trade at a time | ON | W3 DOWN | +8 / −9 | — | 40 (1c) |
| 12-07 00:20 | LONG | 7268-7308 | one trade at a time | ON | W3 DOWN | +20.5 / −5 | — | 0 (3c) |
| 12-07 05:30 | SHORT | 7268-7308 | one trade at a time | ON | W3 DOWN | +14.25 / −10.75 | — | 41.25 (1c) |
| 12-09 13:40 | SHORT | 7186-7226 | FOMC/CPI day | ON | W3 DOWN | +62.5 / −96.25 | 40 AGAINST | -45.25 (1c) |
| 12-09 16:50 | LONG | 7268-7308 | FOMC/CPI day | ON | W3 DOWN | +3.5 / −123.5 | 40 AGAINST | -46.25 (1c) |
| 12-09 19:10 | SHORT | 7186-7226 | FOMC/CPI day | ON | W3 DOWN | +5 / −30 | — | -47.75 (1c) |
| 12-10 01:50 | SHORT | 7186-7226 | FOMC/CPI day | ON | W3 DOWN | +3.25 / −19 | — | -42.25 (1c) |
| 12-10 07:10 | SHORT | 7186-7226 | FOMC/CPI day | RTH | W3 DOWN | +68.5 / −76.75 | 40 AGAINST | -47.25 (1c) |
| 12-10 11:10 | SHORT | 7082-7130 | FOMC/CPI day | RTH | W3 DOWN | +30.25 / −0.25 | — | 46.5 (1c) |
| 12-11 01:00 | SHORT | 6988-7034 | no next zone | ON | W3 DOWN | +18.5 / −16.25 | — | no target |
| 12-11 11:10 | LONG | 7082-7130 | one trade at a time | RTH | W4 UP | +5.25 / −39.5 | — | -47.25 (1c) |
| 12-14 11:30 | SHORT | 7082-7130 | timing: E4 earlier, faded | RTH | W5 DOWN | +19 / −21 | — | 45.5 (1c) |
| 12-14 12:20 | SHORT | 7082-7130 | timing: E4 earlier, faded | RTH | W5 DOWN | +56.5 / −7.75 | 40 FOR | 46.75 (1c) |
| 12-15 01:00 | LONG | 7082-7130 | one trade at a time | ON | W5 DOWN | +0 / −27.25 | — | -51.75 (1c) |
| 12-15 02:00 | SHORT | 7082-7130 | one trade at a time | ON | W5 DOWN | +19.5 / −7.75 | — | 48.25 (1c) |
| 12-15 05:50 | LONG | 7082-7130 | one trade at a time | ON | W5 DOWN | +9.75 / −49.5 | 40 AGAINST | -44.5 (1c) |
| 12-15 07:00 | SHORT | 7082-7130 | one trade at a time | RTH | W5 DOWN | +90.25 / −8 | 40 FOR | 48.75 (1c) |
| 12-15 12:50 | SHORT | 6988-7034 | one trade at a time | RTH | W5 DOWN | +49.75 / −10.75 | 40 FOR | 49.75 (1c) |
| 12-17 03:20 | LONG | 7082-7130 | timing: E4 earlier, faded | ON | W1 UP | +9.25 / −7.5 | — | 53.75 (1c) |
| 12-17 07:10 | LONG | 7082-7130 | timing: E4 after price left | RTH | W1 UP | +90.5 / −4.5 | 40 FOR | 55 (1c) |

**The 40+ runners vs the 40+ reversals, using only facts known at the GO** (all 98 GOs; 14 ran 40 their way first, on 10 days; 8 ran 40 against first, on 7 days):
- Regular hours: 8 of 14 vs 3 of 8.
- Entry no more than 20% past the midline: 11 of 14 vs 4 of 8.
- An earlier GO on the same zone in the last 48 h: 10 of 14 vs 3 of 8.
- Engine 4 agreeing at the GO close: **3 of 14 vs 5 of 8.** Across all 94 sims, GOs with E4 agreeing at the GO close averaged **+5.5** (31), with no E4 side **+26.6** (53). Engine 4's agreement did not pick the better GOs in this window.
- FOMC / CPI days: 1 of 14 vs 3 of 8 (the owner's block is doing its job).
- With the wave: 9 of 14 vs 6 of 8 (no help).

**The 30m EMA10 lock is earning its keep.** Engine 3's cage killed **55 GOs** with NOT_AGAINST_30M_EMA (and 8 more with the Engine 22 count lock, Nov 11 – 13). As uniform trades those 55 would have made **−762 pts** (15 W / 30 L). Keep it.

### C. Big moves with no GO — the 30m EMA ride (quick scan, not the full chain)
Rule scanned (point in time, closed 30m bars on the back-adjusted series, 1 contract, gross): **in a run where the last N 30m closes were all on one side of the EMA and the EMA is rising (falling) over 3 bars, buy (sell) the 30m close of a bar that touches the EMA and closes back on the trend side; exit at the first 30m close through the EMA, or a hard stop H pts from entry. One position at a time.**

| EMA | N | Stop | Trades | Pts | W / L | Max DD | Losing streak | Oct–Nov / Dec |
|---|---|---|---|---|---|---|---|---|
| 10 | 4 | 30 | 107 | +137.5 | 31 / 76 | 225.75 | 7 | +134.75 / +2.75 |
| 10 | 4 | 40 | 107 | +91 | 31 / 76 | 219.5 | 7 | +82 / +9 |
| 10 | 6 | 30 | 76 | +95.75 | 27 / 49 | 194.75 | 9 | +48 / +47.75 |
| 10 | 6 | 40 | 76 | +32 | 26 / 50 | 199 | 9 | +4.25 / +27.75 |
| 10 | 8 | 30 | 54 | +121.25 | 17 / 37 | 185 | 7 | +71.75 / +49.5 |
| 10 | 8 | 40 | 54 | +124.25 | 17 / 37 | 179.25 | 7 | +84.75 / +39.5 |
| 20 | 4–8 | 30–40 | 37–63 | −130 to −230 | 5–15 wins | 175–230 | 8–12 | negative |
| 10 in, 20 out | 4–8 | 30–40 | 48–92 | −36.5 to −196.5 | | 298–410 | 9–12 | negative |

- It did catch the Dec 16 – 17 run: long Dec 16 14:30 AZ 7042.25 → out Dec 17 16:30 at 7232.25 (**+190**). The rest of the window gave it back: 30–36% winners, losing streaks of 7–9, and ~1 pt a trade, which commission and slippage would erase.
- **Verdict: REJECTED as a plain rule** (18 variants; EMA20 is negative everywhere). Next test (one variant, not yet run): the EMA10 ride only in the direction of an Engine 3 GO that the location lock refused in the last few hours (the Dec 17 pattern).

### D. What-if results in the full chain (CODE rule, one trade at a time; baseline 24 trades, +346.25, DD 268, LS 3, Oct–Nov +291.75 / Dec +54.5)
"Added" counts include a GO taken at a different 10m close than in the baseline.

| Family | Variant | Trades | Pts (Δ) | W / L | DD | LS | Added (pts, losers) | Removed (pts) | Oct–Nov / Dec |
|---|---|---|---|---|---|---|---|---|---|
| E4 memory | 10 min | 27 | +574.75 (+228.5) | 13 / 9 | 268 | 3 | 3 (+228.5, 0) | 0 | 466.5 / 108.25 |
| E4 memory | 20 / 30 min | 30 | +576.5 (+230.25) | 14 / 10 | 268 | 3 | 6 (+230.25, 1) | 0 | 422.25 / 154.25 |
| E4 memory | **60 min** | 31 | **+668.5 (+322.25)** | 15 / 10 | 268 | 3 | 8 (+366.25, 1) | 1 (+44, re-timed) | 513 / 155.5 |
| E4 memory | 120 min | 34 | +724.5 (+378.25) | 16 / 11 | 268 | 3 | 10 (+377, 2) | 0 | 615.75 / 108.75 |
| E4 memory | whole visit | 35 | +555.75 (+209.5) | 16 / 13 | 286.75 | 3 | 11 (+208.25, 4) | 0 | 447 / 108.75 |
| No E4 | GO + price in entry area | 43 | +960.25 (+614) | 21 / 15 | 315.75 | 3 | 19 (+612.75, 6) | 0 | 851.5 / 108.75 |
| Location | ≤ 5% past mid | 8 | +310.75 (−35.5) | 3 / 5 | 174 | 3 | 6 | 22 | 437.25 / −126.5 |
| Location | ≤ 10% | 15 | +393.75 (+47.5) | 6 / 7 | 225.75 | 3 | 5 | 14 | 520.25 / −126.5 |
| Location | ≤ 15% | 17 | +547.25 (+201) | 8 / 7 | 225.75 | 2 | 6 (+410, 2) | 13 (+209) | 520.25 / 27 |
| Location | **≤ 20%** | 20 | **+715.75 (+369.5)** | 10 / 7 | 225.75 | 2 | 5 (+378.25, 1) | 9 (+8.75) | 698 / 17.75 |
| Wave | no GO in Minute W1 (or W1/W2) | 19 | +412.75 (+66.5) | 10 / 6 | 268 | 3 | 0 | 5 (−66.5) | 316.75 / 96 |
| Wave | **no GO against a running W5** | 22 | **+506.5 (+160.25)** | 11 / 7 | 208.5 | 2 | 0 | 2 (−160.25) | 403.5 / 103 |
| Wave | no GO against a running W3 or W5 | 17 | −22 (−368.25) | 6 / 8 | 403.5 | 4 | 1 | 8 (+325.25) | −79.25 / 57.25 |
| Wave | no W1/W2 + none against W5 | 17 | +573 (+226.75) | 10 / 4 | 156.25 | 2 | 0 | 7 (−226.75) | 428.5 / 144.5 |
| Zone repeat | need 1+ earlier GO on the zone, 24 h / 48 h | 14 | +609.25 (+263) | 8 / 4 | 141 | 3 | 1 | 11 (−263) | 598.75 / 10.5 |
| Zone repeat | need 2+ in 24 h / 2+ in 48 h | 7 / 8 | +428.25 / +555.5 | | 90 | 2 | 1 (−43.25) | 18 / 17 | ≈ +412 to +540 / 15.75 |
| Zone repeat | need 1+ / 2+ in 72 h | 16 / 9 | +457.5 / +513.25 | | 154 / 90 | 3 / 2 | 1 | 9 / 16 | 447 / 10.5 ; 497.5 / 15.75 |
| Limit | at the entry-area edge, E4 agrees, 60 min | 25 | +296.94 (−49.31) | 11 / 10 | 268 | 3 | 2 (−5.31, 1) | 1 | 244.44 / 52.5 |
| Limit | + E4 memory 60 | 31 | +668.5 | | 268 | 3 | same as E4 memory 60 | | |
| Early exit | 20 grid points (20–120 min × MFE < 5–20) | 25–28 | −345 to +149 | | 98–250 | 3–6 | | | 18 of 20 worse or flat |
| Hours | regular hours only | 8 | +75.75 (−270.5) | 4 / 3 | 88.5 | 1 | | 17 (+229.75) | |
| Hours | no trades 15:00–19:00 AZ | 19 | +277.5 (−68.75) | 9 / 7 | 225.75 | 2 | | 6 (+25.5) | |
| Combos | no E4 + location ≤ 10 / 15 / 20% | 36–42 | +1,052 to +1,187 | | 300–310 | 3 | 17–20 (7 losers) | | |
| Combos | E4 memory 30 / 60 / 120 + location ≤ 15 / 20% | 25–33 | +670 to +973 | | 328.5 | 3 | 13–19 (5–7 losers) | | |

Early exit detail: the only gains were 90 min / MFE < 5 (+96.75) and 120 min / MFE < 10 (+149); their neighbours lose up to −345. Slow starters include most winners. **REJECTED.** Combos raise the drawdown to 300–330 and do not add up: judge the single changes first.

### E. The easy fixes, ranked (proposals only; the engine managers write the rules, Brian decides)
1. **Engine 4 "memory" (60 min).** *Cases:* Oct 26, Nov 4, Nov 5 (×2), Nov 26, Dec 3, Dec 17 (+ Dec 15 taken 20 min earlier): 7 days. *Cause:* Engine 3's GO and Engine 4's confirmation land on different 10m closes inside the same visit, so Engine 6 never sees them together. *Rule:* "If Engine 4 confirmed the same side in the same visit within the last 60 minutes, Engine 6 treats it as confirmed when Engine 3's GO is live and price is inside the entry area." *Effect:* +7 trades, **+322 pts**, 1 loser added (−44.25), max drawdown unchanged (268), losing streak unchanged (3); both halves better. *Robustness:* 10, 20, 30, 60 and 120 min all help (+228 to +378); the whole visit is weaker (+209, 4 losers). *Sample:* 31 trades, early read (barely). *Owner:* Engine 4 + Engine 6 managers, owner decision.
2. **No GO against a running Minute W5.** *Cases:* Nov 15, Nov 18 (×3), Dec 14, Dec 15 (×2): 4 days, uniform sample 0 W / 6 L. *Rule:* "Engine 3 makes no GO against the direction of a Minute wave 5 that is still running." *Effect:* removes 2 trades (Nov 18 −111.75, Dec 14 −48.5): **+160 pts**, max drawdown 268 → 208.5, removes no winner. *Robustness:* only one setting; the wider "no GO against W3 or W5" **fails** (−368), so this rests on W5 alone. *Sample:* too few to judge; hindsight wave labels, so it depends on the live Engine 22 count being as good. It matches the AI's locked reasoning ("wave still running far from its fib = don't fight it"). *Owner:* Engine 3 (+ Engine 22), owner decision.
3. **Entry area to 20% past the midline (from 25%).** *Effect:* 20 trades, **+369.5**, drawdown 268 → 225.75, losing streak 3 → 2. *Robustness:* 15% also helps (+201), 10% barely (+47.5), 5% hurts (−35.5); December gets worse at every setting (+54.5 → +17.75 at 20%). The 21–25% band was flat as trades in the uniform sample (29 GOs, +40 in total, vs +23 to +32 a GO below 20%). *Sample:* too few to judge. *Owner:* Engine 3's entry test sheet ("entry test decides"); not for adoption on this evidence.
4. **Watch: skip the first GO at a fresh zone.** Requiring an earlier GO on the same zone in the last 24–72 h helps in all 6 settings (+82 to +263; drawdown 90–154) but leaves 7–16 trades and December gets worse. Too few to judge; re-check on new days.
5. **Keep the 30m EMA10 lock** (not a change): it killed 55 GOs worth **−762 pts** as trades.

**Rejected:** early-failure exit (20 variants), regular-hours-only and no-evening-open filters, limit at the entry-area edge (1 fill in 60 days), plain 30m EMA ride (18 variants), "no GO against W3 or W5".
**Context, not proposed:** dropping the Engine 4 requirement altogether adds 19 trades (+613; 6 losers, three of them fast −85 to −107 losers) and raises the drawdown to 316. It is the upper limit of the timing family and an owner-level change to "every GO needs Engine 4".

### F. Next
- Re-run L1 when #1009 (1m bars) is merged and on every new live day from Dec 21 (the real check). Fix 1 and fix 2 get a running tally of trades added / removed on new days.
- One more scan: the EMA10 ride only after an Engine 3 location-blocked GO in the same direction.
- Open question for Engine 4: why did its agreement at the GO close go with the weaker GOs here (+5.5 vs +26.6 a GO)?

---

## L2. Learner — 4H SMI as a Strategy 1 input (Dec 20 2026, evening; owner 18:47–18:48)
Owner: "look how well it holds with the trends, especially in the last two months when it's been consolidating up down up down."
**SMI:** the dashboard's SMI (TradingView formula, K 50 / D 5 / EMA 5, `computeDashboardSmi`, Frye-Dashboard `src/indicators/smi/dashboardSmi.js`). It is computed on **4h bars aligned to the 23:00Z session open** (23 / 03 / 07 / 11 / 15 / 19Z), built from the Engine 11 back-adjusted 10m series. At each decision only the **last completed 4h bar** is used (a bar counts from its open + 4 h). Same full-chain local replay as L1. Baseline: 24 trades, +346.25, DD 268, LS 3; by month (AZ) Oct −20.75 / Nov +312.5 / Dec +54.5. E4 memory 60 alone (L1 fix 1): 31 trades, +668.5, DD 268; Oct −20.75 / Nov +533.75 / Dec +155.5. **Variants: 24 chain + 4 split looks. Sample: too few to judge** (7–27 trades each).

| Family | Variant | Alone: trades, pts (Δ), DD, LS | Removed (pts, losers) / added | Oct / Nov / Dec | + E4 memory 60: trades, pts, DD |
|---|---|---|---|---|---|
| Direction | LONG only if main > signal, SHORT only if main < signal | 12, −98.5 (**−444.75**), 248.25, 3 | −14 (+401.75, 5 L) / +2 | −105.25 / −143 / +149.75 | 19, +97.25, 243.5 |
| Direction | mirror: only AGAINST the SMI direction | 15, +358.5 (+12.25), 141, 3 | −10 (−55.5, 4 L) / +1 | +84.5 / +369.25 / −95.25 | 18, +516, 200.25 |
| Location | LONG main < 0, SHORT main > 0 | 16, +376.25 (+30), 141, 3 | −9 (−73.25, 4 L) / +1 | −6.25 / +372 / +10.5 | 21, +651.25, 141 |
| Location | LONG main < +20, SHORT main > −20 | 18, +489 (+142.75), 225.75, 3 | −6 (−142.75, 3 L) | +177.25 / +301.25 / +10.5 | 24, +764, 225.75 |
| Location | X = 40 | same as X = 20 | | | 24, +764, 225.75 |
| Location | X = 60 | 21, +411.75 (+65.5), 268, 3 | −3 (−65.5, 1 L) | +88.75 / +312.5 / +10.5 | 27, +686.75, 268 |
| Strict | LONG main < −20, SHORT main > +20 | 16, +376.25 (+30), 141, 3 | −9 (4 L) / +1 | −6.25 / +372 / +10.5 | 18, +430, 141 |
| Strict | X = 40 | 12, +239.5 (−106.75), 141, 3 | −12 (+106.75, 4 L) | −99 / +328 / +10.5 | 14, +293.25, 141 |
| Strict | X = 60 | 8, +209 (−137.25), 141, 3 | −16 (+137.25, 6 L) | 0 / +198.5 / +10.5 | 10, +262.75, 141 |
| Turn | SMI crossed its signal or main turned in the trade's direction within the last 1 / 2 / 3 4h bars | 7–8, +234.75 (−111.5), 41.5, 1 | −17/18 (+111.5, 8 L) | +92.75 / +183.5 / −41.5 | 10–12, +500 to +548.5, 41.5 |

**Uniform sample (94 GOs, as trades, overlapping):**
- Direction: against the SMI +27.2 a GO (49), with it +9.8 (45). **It flips by month:** Oct with −1.4 / against −48.4; **Nov** with −2.6 / against **+66.5**; **Dec** with **+31.4** / against −13.8. No stable edge.
- Location: GOs taken with the SMI already past +40 in the trade's direction averaged −6.0 (25) vs +24 to +32 below. **All of it is October** (5 GOs, −509). In November (+166, 6 GOs) and December (+194, 14 GOs) the stretched GOs made money.

**Verdict: REJECTED. The 4H SMI does not help, and it does worst in the up-down months the owner asked about.**
- The direction filter (trade with the SMI) **loses 445 pts**; the mirror is flat (+12).
- The loose location filter (X 0–60) helps a little in the chain (+30 to +143). It works by removing 3–9 shorts taken with the SMI deeply negative (Oct 25 −109.5, Oct 30 −88.5, Nov 8 −42.25), but it also removes Nov 19 +53.5 and Dec 15 +44. **December drops from +54.5 to +10.5 at every setting.** The gain is October only.
- The strict location filter and the turn filter cut the trades to 7–16 and lose points.
- On top of E4 memory 60 (+668.5), the best SMI setting adds +95.75 (location X 20/40: +764, DD 268 → 225.75), again all from October. Not worth a rule.
- If the owner wants to keep watching it: log the 4H SMI side and level with every live GO from Dec 21 and re-check after 30 new trades.

---

## L3. Learner — Strategy 2 (4H SMI trend-ride), a separate "what if" strategy (Dec 20 2026, evening; owner 18:53)
Owner: "you only trade in the direction of the four hour SMA [the 4H SMI pane] so if it's going up, you do not short, you only buy the pullbacks back into the zones or follow the 1 hr 10/20 ema and don't get out until it crosses. Once you get out, 4hr SMA is still going up, you buy pullbacks back into zone."

**Rules as tested (point in time, Oct 20 – Dec 18):**
- **Direction:** 4H SMI (dashboard formula, K 50 / D 5 / EMA 5), last completed 4h bar only, bars aligned to the 23:00Z session open. "cross" = main above / below its signal; "slope" = main above / below the previous bar's main. Only longs while UP, only shorts while DOWN. Pending pullbacks are reset when the direction changes.
- **Zone pullback entry:** zones as drawn that day. A 10m bar coming from the trend side reaches the zone's near edge + buffer (max(15% width, 2 pts)).
  - (a) after price reaches the midline, the first 10m close back past the midline;
  - (b) a real Engine 3 v8 GO at that zone in the trend direction;
  - (c) a 10m close back past the near edge after reaching it.
  - A 10m close through the far edge cancels the pullback (a break). Fill at the trigger 10m close.
- **1H EMA entry:** (dip) a completed 1H bar that touches the 1H EMA20 and closes back on the trend side; (cross) the 1H EMA10 crosses the EMA20 in the trend direction.
- **Stop:** "zone" = 0.25% beyond the far edge (Strategy 1); "pull" = the pullback's extreme ∓ 2 pts (the dip bar's, or the last 3 hours' for the cross entry).
- **Exit**, on a completed 1H bar:
  - x1020: EMA10 on the wrong side of the EMA20;
  - xnew: a new EMA10 / EMA20 cross after entry (the literal "until it crosses");
  - c20: a 1H close through the EMA20;
  - c10: a 1H close through the EMA10.
  - Optional exit on a 4H SMI flip. The stop always stays; there are no targets.
- **Everything else:**
  - Re-entry is allowed after any exit. One trade at a time.
  - Size: 3 MES if the risk is ≤ 40 pts, else 1. Points are totals across contracts, gross ($5/pt per MES).
  - No new entries on FOMC / CPI days.
- **Bars and limits:**
  - Indicators use the Engine 11 back-adjusted 10m series (1H = 6 × 10m on UTC hours). Prices, zones and stops are raw contract prices.
  - Managed on 10m bars: the stop is checked on 10m highs / lows, stop first if a bar touches both.
  - A trade open at the ESZ6 → ESH7 roll is marked at the last ESZ6 close (one case, Dec 11, 0 pts).
  - Quick scan, not the Engine 20 chain.

**Comparison:** Strategy 1 baseline 24 trades, +346.25, DD 268. Strategy 1 + fix 1 (E4 memory 60): 31 trades, +668.5, DD 268.

**The owner's rules as I read them (main version: SMI cross, zone entry (a), zone stop, exit x1020): 48 trades, 40% winners, −334.25 pts (−$1,671), average win +58.1 / loss −49.6, max DD 826, losing streak 5, 13 h a trade; Oct −70 / Nov −336.5 / Dec +72.25. It does not work.** With the literal "new cross" exit: 35 trades, −495.5, DD 1,222. Many entries come on a pullback that has already turned the 1H EMAs, so the trend exit fires within an hour or the stop is hit.

| Version | Trades | Win % | Pts | $ | Avg win / loss | Max DD | LS | Hrs | Oct / Nov / Dec |
|---|---|---|---|---|---|---|---|---|---|
| Main: cross, zone (a), zone stop, x1020 | 48 | 40 | −334.25 | −1,671 | 58.1 / −49.6 | 826.25 | 5 | 13.3 | −70 / −336.5 / +72.25 |
| … exit c20 / c10 | 57 / 62 | 40 / 44 | −305.75 / −212 | | | 762 / 462 | 4 | 8.2 / 4.2 | |
| … exit xnew (literal "until it crosses") | 35 | 29 | −495.5 | −2,477 | 108.6 / −63.3 | 1,222 | 9 | 21 | −276 / −267.75 / +48.25 |
| cross, zone (c) touch + close back, zone stop, x1020 | 74 | 43 | −470.5 | | | 603 | 5 | 13.4 | |
| cross, Engine 3 GO (b), zone stop, x1020 | 5 | 40 | −60.75 | | | 225.5 | 3 | 26.5 | |
| slope, zone (a), zone stop, xnew | 28 | 43 | +552.25 | +2,761 | 118.2 / −54.1 | 320.75 | 4 | 29.5 | −136.25 / +640.25 / +48.25 |
| slope, zone (a), pull stop, c10 | 54 | 37 | +245.5 | | 59.4 / −27.7 | 303.75 | 4 | 3.2 | −199.5 / +220 / +225 |
| slope, Engine 3 GO (b), pull stop, c10 | 9 | 56 | +473.25 | | 120 / −31.7 | 66.75 | 2 | 8.1 | +10.5 / +221.25 / +241.5 |
| **slope, 1H EMA20 dip, pull stop, c10 (best single)** | 77 | 38 | **+1,144** | **+5,720** | 104.8 / −40.3 | **435.25** | 5 | 9.9 | **−226** / +645 / +725 |
| … same, exit c20 / x1020 / xnew | 60 / 38 / 32 | 32 / 32 / 31 | +419.75 / +353.25 / +387 | | | 315 / 399 / 399 | 7 / 6 / 6 | | Dec −254 at x1020 / xnew |
| … same with SMI **cross** direction, exits c10 / c20 / x1020 / xnew | 76 / 56 / 37 / 32 | | −67.75 / +104.5 / −249 / −228 | | | 372–572 | 5–8 | | |
| slope, zone (c) + 1H dip, pull stop, c10 | 159 | 36 | +1,562.25 | +7,811 | 82.2 / −32.1 | 776 | 12 | 6.3 | −327.5 / +717.25 / +1,172.5 |
| 1H EMA10/20 cross entry (any direction mode) | 11–17 | 9–41 | −416 to +458 | | | 198–419 | 3–8 | | |

**Grid (the first 104 variants; every exit choice was run with and without the SMI-flip exit):**
- **Direction:** slope median +280 (36 of 48 positive); cross median −212 (16 of 56).
- **Stop:** pullback −2 median +174 (40 of 60); zone stop median −151 (12 of 44).
- **Exit:** c10 median +180; x1020 −61; c20 −26.
- **Entry:** Engine 3 GO (b) median +202 on only 5–9 trades; 1H dip +353; zone (a) +92; zone (c) −238.
- **SMI-flip exit:** changes little.

**Verdict: NOT PROVEN. Do not trade it.**
1. **The owner's rules as read lose money** (−334; −496 with the literal cross exit).
2. **Every positive version needs the SMI "slope" direction.** The same entries with the SMI cross (the pane's usual reading) lose or are flat. That is a fragile dependence on one definition.
3. **The best version is the best of 122 and depends on three trades.** Dec 16 (+648.75), Nov 9 (+421.5) and Nov 4 (+383.25) add up to +1,453, more than its +1,144 total; the other 74 trades lose about 310. October loses at every positive setting. Max drawdown is 435–776, against Strategy 1's 268.
4. **Sample: 77–159 trades is meaningful for the count, but one regime.** Two months of mostly two-way trade with a few big runs. A trend-ride makes its money from the few big runs and bleeds in between, as it did here (31–38% winners).

What would make it worth a second look:
- the owner's exact definitions (is "SMA" the SMI slope or its cross; which 1H cross exits);
- a longer window (the 4-month run, Aug – Dec);
- the real Engine 20 chain with 1m bars.

**Trades of the best single version (slope, 1H EMA20 dip, pullback stop, exit on a 1H close through the EMA10).** Raw contract prices:

| In (AZ) | Side | C | Entry | Stop | Exit | Reason | Out (AZ) | Pts | Hours |
|---|---|---|---|---|---|---|---|---|---|
| 10-20 13:00 | LONG | 3c | 7759 | 7744.25 | 7772.75 | 1H close < EMA10 | 10-20 23:00 | 41.25 | 10h |
| 10-21 01:00 | LONG | 3c | 7774.75 | 7763.25 | 7763.25 | STOP | 10-21 01:40 | -34.5 | 0.7h |
| 10-21 04:00 | LONG | 3c | 7770 | 7756 | 7756 | STOP | 10-21 07:10 | -42 | 3.2h |
| 10-21 08:00 | LONG | 3c | 7776 | 7749 | 7774.75 | 1H close < EMA10 | 10-21 16:00 | -3.75 | 8h |
| 10-22 08:00 | SHORT | 1c | 7698.5 | 7744.5 | 7711.25 | 1H close < EMA10 | 10-22 16:00 | -12.75 | 8h |
| 10-23 00:00 | SHORT | 3c | 7701.25 | 7711.75 | 7711.75 | STOP | 10-23 01:30 | -31.5 | 1.5h |
| 10-23 02:00 | SHORT | 3c | 7701 | 7714.25 | 7691.25 | 1H close < EMA10 | 10-23 08:00 | 29.25 | 6h |
| 10-23 09:00 | SHORT | 3c | 7692.75 | 7699.25 | 7686.5 | 1H close < EMA10 | 10-25 16:00 | 18.75 | 55h |
| 10-25 17:00 | SHORT | 3c | 7664.75 | 7691.75 | 7672 | 1H close < EMA10 | 10-25 21:00 | -21.75 | 4h |
| 10-26 00:00 | SHORT | 3c | 7666.75 | 7683 | 7683 | STOP | 10-26 01:50 | -48.75 | 1.8h |
| 10-26 04:00 | SHORT | 3c | 7663.25 | 7688 | 7688 | STOP | 10-26 05:00 | -74.25 | 1h |
| 10-26 23:00 | LONG | 3c | 7717.5 | 7704.75 | 7708 | 1H close < EMA10 | 10-27 00:00 | -28.5 | 1h |
| 10-27 02:00 | LONG | 3c | 7715.5 | 7697.75 | 7723.25 | 1H close < EMA10 | 10-27 07:00 | 23.25 | 5h |
| 10-27 07:00 | LONG | 3c | 7723.25 | 7716.25 | 7716.25 | STOP | 10-27 07:10 | -21 | 0.2h |
| 10-27 08:00 | LONG | 3c | 7748.5 | 7710.5 | 7762.25 | 1H close < EMA10 | 10-28 08:00 | 41.25 | 24h |
| 10-29 01:00 | SHORT | 3c | 7747.75 | 7767.25 | 7759.75 | 1H close < EMA10 | 10-29 02:00 | -36 | 1h |
| 10-29 04:00 | LONG | 3c | 7768.5 | 7754.75 | 7754.75 | STOP | 10-29 05:00 | -41.25 | 1h |
| 10-29 08:00 | SHORT | 3c | 7746.25 | 7763.75 | 7763.75 | STOP | 10-29 08:40 | -52.5 | 0.7h |
| 10-29 10:00 | SHORT | 3c | 7754.5 | 7763.75 | 7754 | 1H close < EMA10 | 10-29 13:00 | 1.5 | 3h |
| 10-29 14:00 | SHORT | 1c | 7710.25 | 7759.75 | 7643 | 1H close < EMA10 | 11-01 17:00 | 67.25 | 75h |
| 11-01 21:00 | LONG | 3c | 7651.25 | 7642.25 | 7642.25 | STOP | 11-02 00:40 | -27 | 3.7h |
| 11-02 03:00 | LONG | 3c | 7652.5 | 7637.75 | 7637.75 | STOP | 11-02 05:40 | -44.25 | 2.7h |
| 11-02 07:00 | LONG | 3c | 7650.75 | 7633.75 | 7633.75 | STOP | 11-02 10:50 | -51 | 3.8h |
| 11-03 14:00 | LONG | 3c | 7596.25 | 7586.25 | 7586.25 | STOP | 11-03 17:20 | -30 | 3.3h |
| 11-03 23:00 | SHORT | 3c | 7567.5 | 7572.75 | 7572.75 | STOP | 11-03 23:10 | -15.75 | 0.2h |
| 11-04 00:00 | LONG | 3c | 7580.5 | 7562.25 | 7708.25 | 1H close < EMA10 | 11-04 19:00 | 383.25 | 19h |
| 11-04 23:00 | LONG | 3c | 7694.75 | 7689 | 7689 | STOP | 11-05 07:40 | -17.25 | 8.7h |
| 11-05 08:00 | SHORT | 1c | 7593.75 | 7726.75 | 7409 | 1H close < EMA10 | 11-06 03:00 | 184.75 | 19h |
| 11-06 11:00 | SHORT | 3c | 7416.5 | 7453.75 | 7434 | 1H close < EMA10 | 11-06 12:00 | -52.5 | 1h |
| 11-06 13:00 | SHORT | 3c | 7426.25 | 7438.25 | 7420.75 | 1H close < EMA10 | 11-08 18:00 | 16.5 | 53h |
| 11-08 20:00 | LONG | 3c | 7444.5 | 7420.25 | 7426.75 | 1H close < EMA10 | 11-08 23:00 | -53.25 | 3h |
| 11-09 00:00 | SHORT | 3c | 7422.75 | 7437 | 7428 | 1H close < EMA10 | 11-09 02:00 | -15.75 | 2h |
| 11-09 04:00 | LONG | 3c | 7439 | 7424.25 | 7579.5 | 1H close < EMA10 | 11-10 04:00 | 421.5 | 24h |
| 11-10 15:00 | LONG | 3c | 7555 | 7540.25 | 7604.5 | 1H close < EMA10 | 11-11 17:00 | 148.5 | 26h |
| 11-11 20:00 | LONG | 3c | 7619.75 | 7611.25 | 7611.25 | STOP | 11-11 21:00 | -25.5 | 1h |
| 11-12 03:00 | LONG | 3c | 7617.5 | 7602.5 | 7612.25 | 1H close < EMA10 | 11-12 04:00 | -15.75 | 1h |
| 11-12 08:00 | LONG | 1c | 7620.75 | 7579 | 7622.5 | 1H close < EMA10 | 11-12 13:00 | 1.75 | 5h |
| 11-12 17:00 | LONG | 3c | 7642.25 | 7617.25 | 7621.5 | 1H close < EMA10 | 11-12 21:00 | -62.25 | 4h |
| 11-13 03:00 | LONG | 3c | 7621.75 | 7600.25 | 7600.25 | STOP | 11-13 07:50 | -64.5 | 4.8h |
| 11-13 08:00 | SHORT | 1c | 7585.25 | 7655.5 | 7584.75 | 1H close < EMA10 | 11-13 14:00 | 0.5 | 6h |
| 11-15 19:00 | SHORT | 1c | 7563.25 | 7603.5 | 7564.5 | 1H close < EMA10 | 11-16 02:00 | -1.25 | 7h |
| 11-17 06:00 | SHORT | 3c | 7439.25 | 7458 | 7412.5 | 1H close < EMA10 | 11-17 17:00 | 80.25 | 11h |
| 11-17 19:00 | SHORT | 1c | 7368 | 7415 | 7403.75 | 1H close < EMA10 | 11-18 01:00 | -35.75 | 6h |
| 11-18 05:00 | SHORT | 3c | 7388.5 | 7409 | 7367.25 | 1H close < EMA10 | 11-18 12:00 | 63.75 | 7h |
| 11-20 08:00 | LONG | 1c | 7204.25 | 7136.25 | 7136.25 | STOP | 11-20 08:30 | -68 | 0.5h |
| 11-23 02:00 | LONG | 3c | 7120.25 | 7088 | 7088 | STOP | 11-23 05:50 | -96.75 | 3.8h |
| 11-23 07:00 | LONG | 1c | 7198.75 | 7080.5 | 7235.25 | 1H close < EMA10 | 11-24 02:00 | 36.5 | 19h |
| 11-24 08:00 | LONG | 1c | 7228.25 | 7150.25 | 7176.5 | 1H close < EMA10 | 11-24 09:00 | -51.75 | 1h |
| 11-24 11:00 | LONG | 1c | 7224.75 | 7167.25 | 7193.25 | 1H close < EMA10 | 11-24 13:00 | -31.5 | 2h |
| 11-27 10:00 | LONG | 3c | 7291.75 | 7266 | 7335.5 | 1H close < EMA10 | 11-30 03:00 | 131.25 | 65h |
| 11-30 04:00 | LONG | 3c | 7352 | 7331.5 | 7332.5 | 1H close < EMA10 | 11-30 05:00 | -58.5 | 1h |
| 11-30 06:00 | LONG | 3c | 7346.75 | 7317.75 | 7330.75 | 1H close < EMA10 | 11-30 07:00 | -48 | 1h |
| 11-30 09:00 | LONG | 3c | 7341 | 7312.5 | 7346.5 | 1H close < EMA10 | 11-30 14:00 | 16.5 | 5h |
| 11-30 15:00 | LONG | 3c | 7358 | 7334 | 7366.75 | 1H close < EMA10 | 12-01 03:00 | 26.25 | 12h |
| 12-01 08:00 | LONG | 3c | 7406 | 7367.25 | 7367.25 | STOP | 12-01 08:20 | -116.25 | 0.3h |
| 12-01 09:00 | LONG | 1c | 7411.25 | 7357.25 | 7406.75 | 1H close < EMA10 | 12-01 17:00 | -4.5 | 8h |
| 12-02 02:00 | LONG | 3c | 7394.5 | 7385.75 | 7394.75 | 1H close < EMA10 | 12-02 03:00 | 0.75 | 1h |
| 12-02 03:00 | LONG | 3c | 7394.75 | 7389.25 | 7414 | 1H close < EMA10 | 12-02 14:00 | 57.75 | 11h |
| 12-02 19:00 | LONG | 3c | 7409 | 7383 | 7410.75 | 1H close < EMA10 | 12-02 23:00 | 5.25 | 4h |
| 12-03 08:00 | SHORT | 3c | 7380.75 | 7390.5 | 7390.5 | STOP | 12-03 08:40 | -29.25 | 0.7h |
| 12-03 20:00 | SHORT | 1c | 7344.25 | 7412.25 | 7359.5 | 1H close < EMA10 | 12-04 04:00 | -15.25 | 8h |
| 12-04 07:00 | SHORT | 3c | 7361.5 | 7398.25 | 7325.5 | 1H close < EMA10 | 12-06 17:00 | 108 | 58h |
| 12-07 03:00 | SHORT | 3c | 7305.75 | 7321.75 | 7304.75 | 1H close < EMA10 | 12-07 05:00 | 3 | 2h |
| 12-07 05:00 | SHORT | 3c | 7304.75 | 7316.5 | 7240.5 | 1H close < EMA10 | 12-07 20:00 | 192.75 | 15h |
| 12-07 21:00 | SHORT | 3c | 7242.75 | 7250.75 | 7250.75 | STOP | 12-07 21:50 | -24 | 0.8h |
| 12-08 04:00 | SHORT | 3c | 7247.75 | 7260.75 | 7260.75 | STOP | 12-08 04:40 | -39 | 0.7h |
| 12-08 07:00 | SHORT | 3c | 7244.5 | 7266 | 7266 | STOP | 12-08 07:50 | -64.5 | 0.8h |
| 12-08 08:00 | SHORT | 3c | 7247.75 | 7279.5 | 7255 | 1H close < EMA10 | 12-08 11:00 | -21.75 | 3h |
| 12-11 06:00 | SHORT | 3c | 7052.25 | 7084 | 7048 | 1H close < EMA10 | 12-11 07:00 | 12.75 | 1h |
| 12-11 08:00 | SHORT | 3c | 7038.5 | 7078.5 | 7078.5 | STOP | 12-11 08:40 | -120 | 0.7h |
| 12-11 15:00 | LONG | 3c | 7082.75 | 7061.25 | 7082.75 | ROLL_MARK | 12-13 16:10 | 0 | 49.2h |
| 12-14 08:00 | LONG | 3c | 7170.5 | 7142.25 | 7159.5 | 1H close < EMA10 | 12-14 09:00 | -33 | 1h |
| 12-15 00:00 | SHORT | 3c | 7104.75 | 7113.75 | 7113.75 | STOP | 12-15 00:20 | -27 | 0.3h |
| 12-15 02:00 | SHORT | 3c | 7096.75 | 7118 | 7108.25 | 1H close < EMA10 | 12-15 06:00 | -34.5 | 4h |
| 12-15 07:00 | SHORT | 3c | 7097.25 | 7120.5 | 7005.25 | 1H close < EMA10 | 12-15 21:00 | 276 | 14h |
| 12-16 06:00 | LONG | 3c | 7006.25 | 6989.25 | 6989.25 | STOP | 12-16 07:40 | -51 | 1.7h |
| 12-16 11:00 | LONG | 3c | 7008 | 6988.25 | 7224.25 | 1H close < EMA10 | 12-17 23:00 | 648.75 | 36h |

Main version (owner's rules as read), 48 trades: 35 exits on the 1H EMA10 / EMA20 condition (often 1 hour after entry) and 13 stops. Biggest win: Nov 15 19:30 short 7577.5 → 7384.25 (+193.25 a contract). The ten worst were zone-stop hits on 3 contracts, −81.75 to −114 each (Oct 30, Nov 2, Nov 3, Nov 4, Nov 5, Nov 9 ×2, Nov 13, Nov 19, Nov 27).

---

## L4. Learner — Strategy 2 with the owner's SMI cross regime (Dec 20 2026, evening; owner 19:02)
Owner: "Blue and orange lines on SMI" — a cross up (main above signal) = up, mirror for down. His chart trades the big swings: crosses out of the pink zone (below −50) or the green zone (above +50), not the small wiggles near the middle.

**Regime rule (last completed 4h bar only; 4h bars aligned to 23:00Z):**
- **UP** starts when blue crosses above orange with blue at or below −X on the cross bar or the bar before it. It lasts until blue crosses below orange at or above +X, which starts **DOWN**. Crosses in between are ignored.
- X = 0, 20, 40, 50, 60.
- "Hold-confirmed": the cross counts only after 2 completed 4h bars on the new side.
- Same entries, stops, exits and limits as L3 (quick scan, 10m management, gross, 3 / 1 MES by the 40-pt rule, no FOMC / CPI entries):
  - main = zone pullback with a 10m close back past the midline, zone stop, 1H EMA10 / EMA20 exit;
  - EMA = 1H EMA20 dip, pullback stop, exit on a 1H close through the EMA10;
  - both = the two entries together, pullback stop, EMA10-close exit.
- **Variants: 30** (X = 50 and X = 60 give identical regimes). **Sample: 58–140 trades, early to meaningful by count, but two months of one market.**

**Regime flips inside Oct 20 – Dec 18 (AZ, end of the 4h bar that made them; blue's value before the cross):**
- **X = 0:** 8 flips. Oct 29 12:00 DOWN (+29), Nov 2 08:00 UP (−46), Nov 5 12:00 DOWN (+17), Nov 9 08:00 UP (−58), Nov 13 12:00 DOWN (+40), Nov 19 04:00 UP (−61), Dec 3 08:00 DOWN (+87), Dec 10 08:00 UP (−43).
- **X = 20:** 6 flips. The same without Nov 5 DOWN and Nov 9 UP.
- **X = 40:** 2 flips. Dec 3 DOWN, Dec 10 UP. UP all the way from Oct 16 to Dec 3, through the whole November sell-off: blue's highest point in November was +63.6, on Nov 30, and the Nov 13 down cross came from +40, just short of the line.
- **X = 50 / 60:** 3 flips. Oct 26 08:00 UP (−78), Dec 3 08:00 DOWN (+87), Dec 11 16:00 UP (−75).
- Hold-confirmed moves each flip 4 h later (the last one to Dec 13 20:00).

| X | Hold | Version | Trades | Win % | Pts | $ | Avg win / loss | Max DD | LS | Oct / Nov / Dec | Top-3 share |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | no | zone pullback (main) | 58 | 50 | -239.25 | -1,196 | 39 / -47.2 | 742.25 | 5 | 104.5 / -340.5 / -3.25 | loss |
| 0 | no | 1H EMA20 dip | 71 | 34 | 582.75 | 2,914 | 96.8 / -37.8 | 455 | 11 | -31 / 217.75 / 396 | 210% |
| 0 | no | both | 126 | 39 | 649.25 | 3,246 | 68.6 / -35.7 | 508.25 | 10 | 141.5 / -75.75 / 583.5 | 211% |
| 20 | no | zone pullback (main) | 61 | 52 | -26.25 | -131 | 39.7 / -44.7 | 529.25 | 5 | 104.5 / -127.5 / -3.25 | loss |
| 20 | no | 1H EMA20 dip | 72 | 35 | 958 | 4,790 | 110.6 / -39.3 | 455 | 11 | -31 / 593 / 396 | 155% |
| 20 | no | both | 126 | 40 | 1360 | 6,800 | 80.9 / -35.8 | 508.25 | 10 | 141.5 / 635 / 583.5 | 114% |
| 40 | no | zone pullback (main) | 70 | 54 | -536.5 | -2,682 | 22 / -42.9 | 840.25 | 5 | 241 / -774.25 / -3.25 | loss |
| 40 | no | 1H EMA20 dip | 72 | 32 | 618.5 | 3,093 | 114.6 / -42 | 575 | 11 | -171 / 393.5 / 396 | 240% |
| 40 | no | both | 133 | 38 | 784.25 | 3,921 | 74 / -36.9 | 789.25 | 10 | 63 / 137.75 / 583.5 | 198% |
| 50 | no | zone pullback (main) | 68 | 50 | -683.5 | -3,417 | 21.9 / -42 | 861 | 5 | 161 / -774.25 / -70.25 | loss |
| 50 | no | 1H EMA20 dip | 74 | 34 | 505.75 | 2,529 | 105.5 / -43.5 | 609.75 | 8 | -249 / 393.5 / 361.25 | 294% |
| 50 | no | both | 140 | 38 | 434.75 | 2,174 | 69.1 / -37.1 | 789.25 | 11 | -196.5 / 137.75 / 493.5 | 357% |
| 0 | 2 bars | zone pullback (main) | 58 | 52 | -57.5 | -287 | 38.9 / -43.8 | 650.25 | 5 | 104.5 / -91.75 / -70.25 | loss |
| 0 | 2 bars | 1H EMA20 dip | 71 | 35 | 616.5 | 3,083 | 98.4 / -40 | 489.75 | 7 | -171 / 467.5 / 320 | 199% |
| 0 | 2 bars | both | 123 | 38 | 796.75 | 3,984 | 76.1 / -36.6 | 598.25 | 11 | -15.75 / 360.25 / 452.25 | 172% |
| 20 | 2 bars | zone pullback (main) | 58 | 53 | 168.5 | 843 | 40.4 / -40.2 | 424.25 | 5 | 104.5 / 134.25 / -70.25 | 448% |
| 20 | 2 bars | 1H EMA20 dip | 72 | 36 | 991.75 | 4,959 | 111.6 / -41.5 | 489.75 | 7 | -171 / 842.75 / 320 | 150% |
| 20 | 2 bars | both | 119 | 39 | 1469 | 7,345 | 89.6 / -36.3 | 598.25 | 11 | -15.75 / 1032.5 / 452.25 | 106% |
| 40 | 2 bars | zone pullback (main) | 71 | 54 | -603.5 | -3,017 | 22.1 / -43.7 | 861 | 5 | 241 / -774.25 / -70.25 | loss |
| 40 | 2 bars | 1H EMA20 dip | 72 | 33 | 542.5 | 2,713 | 110.4 / -43.9 | 651 | 8 | -171 / 393.5 / 320 | 274% |
| 40 | 2 bars | both | 134 | 38 | 653 | 3,265 | 73.7 / -37.4 | 790 | 11 | 63 / 137.75 / 452.25 | 237% |
| 50 | 2 bars | zone pullback (main) | 68 | 50 | -668.5 | -3,342 | 22.3 / -42 | 861 | 5 | 176 / -774.25 / -70.25 | loss |
| 50 | 2 bars | 1H EMA20 dip | 74 | 34 | 464.5 | 2,323 | 105.5 / -44.3 | 651 | 8 | -249 / 393.5 / 320 | 320% |
| 50 | 2 bars | both | 138 | 38 | 470.75 | 2,354 | 69.1 / -37.5 | 790 | 11 | -119.25 / 137.75 / 452.25 | 329% |

(X = 60 is identical to X = 50.)

**Verdict: it still does not work as the owner's main rule. The EMA versions make points, but they are not trustworthy yet.**
1. **Zone-pullback version (the owner's "buy the pullbacks back into the zones"): loses at 9 of 10 settings**, −26 to −684 pts. The only plus is X = 20 with hold, +168.5, and three trades make 448% of it. At X ≥ 40 the regime stays UP through November, so it buys every pullback in a 700-pt sell-off: November −774.
2. **1H EMA20-dip and both-entry versions are positive at all 10 settings** (+435 to +1,469). But:
   - **the top 3 trades make 106–357% of the total.** Dec 16 long +648.75, Nov 9 long +421.5 / +518.25, Nov 4 long +383.25. Without them the rest is about flat or losing: best version, rest −81;
   - **October loses** in 8 of 10;
   - **drawdown 455–790** (Strategy 1: 268), losing streaks 7–11;
   - **X = 20 is a peak:** EMA dip +958 / +992 at X = 20 vs +465 to +783 at X = 0, 40, 50; both entries +1,360 / +1,469 vs +435 to +797.
3. **Best version:** X = 20, hold-confirmed, both entries. 119 trades, 39% winners, **+1,469 pts (+$7,345)**, drawdown 598, losing streak 11; Oct −15.75 / Nov +1,032.5 / Dec +452.25; top-3 share 106%. It is the best of 270 variants overall. Treat it as luck until new days confirm it.
4. Against Strategy 1 (+346.25, DD 268) and fix 1 (+668.5, DD 268): more points in the EMA versions, but double to triple the drawdown, and the points depend on 3 trades.

**Next, if the owner wants to pursue it:**
- run it over the 4-month window (Aug – Dec), which has more swings;
- check the 6 X = 20 flip dates against his chart;
- tally it live from Dec 21 as a paper-only "Strategy 2 watch".
- Do not trade it on this evidence.

---

## L5. Learner — Strategy A (4H SMI cross, always in): confirmation, 1h timing, zones (Dec 20 2026, evening; owner 19:44–19:48)

Owner asks: "make it more efficient", "better confirmation the move has been made", "no re-entries on 4h candles, 1 hour max", "include our zones".
Run: local scripts on ES 1h back-adjusted bars (Feb 17 – Dec 21, server feed), not the chain harness. Base SHA d29843b. Code only, no AI. Raw bars stay in /tmp, not in the repo.
**Variants tried: 71.** Sample: 34–157 trades per period, **early read**; numbers are descriptive.

**Timing used for every row except "old":** the 4H SMI (48/3/3, 5 pm CT candles) is re-checked at every closed 1h candle, using the forming 4h candle built from the 1h bars closed so far (no lookahead). Entries/exits at the next 1h open. Confirmations judged on 1h closes only.
Periods: MAIN Oct 20 – Dec 18; OOS Jul 27 – Oct 16; extra check Mar 2 – Jul 24. Net = minus 1 pt per trade. Drawdown and streak on gross, closed trades. "Ex-open" = total without the trade still open at the period end.

| Version | Period | Trades | Gross | Net | Win % | Avg win / loss | Biggest loss | Max DD | Losing streak | Ex-open | Re-entries |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Old (4h timing, reference) | MAIN | 34 | +435 | +401 | 41 | +121 / −63 | −210 | 401 | 4 | +61 | – |
| | OOS | 47 | +620 | +573 | 47 | +53 / −22 | −83 | 169 | 4 | +620 | – |
| | extra | 91 | +157 | +66 | 38 | +66 / −39 | −150 | 305 | 6 | +182 | – |
| Baseline, 1h timing | MAIN | 68 | +368 | +300 | 31 | +91 / −33 | −105 | 405 | 7 | +1 | 0 |
| | OOS | 91 | +543 | +452 | 30 | +54 / −14 | −125 | 332 | 8 | +501 | 0 |
| | extra | 157 | +140 | −17 | 27 | +63 / −23 | −114 | 365 | 10 | +161 | 0 |
| **C1: 2h hold + exit on cross** | MAIN | 43 | +495 | +452 | 40 | +82 / −35 | −68 | 290 | 4 | +121 | 6 |
| | OOS | 58 | +527 | +469 | 41 | +49 / −19 | −71 | 204 | 5 | +527 | 13 |
| | extra | 107 | +106 | −2 | 35 | +62 / −31 | −109 | 373 | 8 | +135 | 14 |
| **C2: C1 + stop beyond last closed 4h candle** | MAIN | 47 | +551 | +504 | 36 | +83 / −28 | −66 | 232 | 5 | +177 | 10 |
| | OOS | 63 | +562 | +499 | 40 | +47 / −16 | −71 | 192 | 6 | +561 | 18 |
| | extra | 111 | +218 | +107 | 33 | +62 / −28 | −100 | 381 | 8 | +247 | 18 |

**Plain rules**
- C1: act on a blue/orange cross only after blue is still on the new side at **2 more 1h closes**; any opposite 1h cross takes you flat right away (go flat, do not reverse, until the new side holds 2 hours).
- C2: C1, plus a stop 1 pt beyond the low (long) or high (short) of the last closed 4h candle; after a stop, re-enter the same way once blue holds 2 more 1h closes.

**Findings**
1. **Moving to 1h timing alone costs money:** net −101 MAIN, −121 OOS, −83 extra versus the old 4h timing, with twice the trades. The forming 4h candle repaints: blue crosses orange intra-candle and crosses back by the 4h close. Confirmation is needed to use 1h timing at all.
2. **Confirmation ranking (32 singles, net change vs 1h baseline, extra / OOS / MAIN; lateness = avg pts given up at entry):**
   - 2h hold, exit on cross: **+15 / +18 / +152, the only single that helps in all 3 periods.** Late 6–10 pts; cuts 21–44 losers; DD −128 OOS, −115 MAIN.
   - Gap ≥ 2 pts: +105 / −47 / +459 (late 11–14). Slope ≥ 5: +268 / −94 / +207 (late 12–15). Both fail OOS.
   - 1h close beyond the cross candle: −184 / +92 / +138 (late 9–19). 1h EMA10/20 agree: −66 / −112 / +75. 1h close vs 1h EMA20: worse in all 3. Close vs 4h EMA20: −177 / −326 / +134. Volume: +138 / −349 / −59.
   - Big gaps (≥ 10) and steep slopes (≥ 10) give up 20–100 pts at entry and lose in most periods. Middle-zone filters (only cross from beyond ±20/±40) swing −718 to +304: unstable.
   - Keeping the old position until a confirmed reverse ("hold" mode) is worse than going flat on the cross for most filters.
3. **Neighbours:** 1h hold hurts (extra −101); 3h hold is mixed (+128 / −32 / +26). So 2h is the best of a small set, not a broad plateau: treat with caution. The 4h-candle stop is steady: last 1, 2 or 3 closed 4h candles all beat C1 in MAIN and OOS (net +504 / +452 / +405 MAIN, +499 / +531 / +512 OOS).
4. **C2 vs the old 4h timing:** better in MAIN (+504 vs +401, DD 232 vs 401, biggest loss −66 vs −210) and extra (+107 vs +66); **worse in OOS (+499 vs +573)**. The win comes mostly from smaller losses, not more winners.
5. **Zones (owner idea), Aug 4 – Oct 16 and MAIN, zones as of each day, raw = back-adjusted − adjustment:**
   - Claim check: closed-4h SMI turns whose move ended inside a zone: MAIN 21 of 34 (62%) vs 44% of all 1h highs/lows; OOS 15 of 42 (36%) vs 36%. Within 5 pts: 71% vs 58%, 57% vs 52%. The zones cover about half of all prices, so "a turn ends at a zone" is close to chance; a mild edge in MAIN, none in OOS.
   - Zone-confirmed entry (move touched a zone, 1h close back over the zone midline/edge, stop beyond far edge): proximity 0 / 5 / 10 pts gives OOS −16 / −25 / +407 and MAIN +439 / +230 / +37. Neighbours disagree: **REJECTED**.
   - C2 trades split by "move ended at a zone (≤ 5 pts)": at zone avg +2.2 (OOS) / +7.2 (MAIN), away from zones +11.7 / +19.7. Zone-ending moves were the weaker trades here.
   - Caveat: after the Dec 13 roll the zones file kept its numbers (#892); I used raw ESH7 for Dec 14–18 as instructed. If the zones were really in ESZ6 terms, Dec 14–18 is off by 63.75.
6. Event-day skip not tested: the event-days file covers only Oct–Dec, so there is no second period.

**Status**
- C1 (2h hold, flat on cross): **PROPOSED** as the confirmation for 1h timing. Early read, 2h is a narrow choice.
- C2 (C1 + last-4h-candle stop): **PROPOSED**, recommended first; it improves C1 in all 3 periods and its neighbours agree.
- Zone confirmation: **REJECTED** on this evidence. Gap, slope, price-break, EMA, volume, middle-zone confirmations: **REJECTED** (fail at least one period).
- Neither is proven: the check is paper days from Dec 21 on. Chart: `strategy-a-learner-best.png` (not in the repo).

## L6 — Profit factor 3.0 search (Dec 20 2026, 20:07 AZ owner ask)

Owner: "I need a strategy that's 3.0 and above" (profit factor). Goal set by the Engine 20 Manager: PF ≥ 3.0 net of 1 pt per trade in BOTH Aug 20 – Dec 18 and Mar 2 – Jul 24, ≥ ~15 trades each. Code-only, ES 1h back-adjusted bars, 4h SMI 48/3/3 from 5 pm CT candles (forming 4h from closed 1h bars), entry at next 1h open, stops at the stop or worse open. Base SHA 5fa28c0. **Variants tried: 409.** Sample size: 35–50 trades a period = early read; any 12–25 trade slice = too few to judge.

**Result: no. Nothing reached PF 3.0 in both periods.** The best honest worse-period PF is about **1.8–1.95**.

| Candidate | Period | Trades | Net pts | PF (with / without open last trade) | Win % | Avg win / loss | Biggest loss | Max DD |
|---|---|---|---|---|---|---|---|---|
| Baseline pullback10 (re-run in new sim) | Aug 20 – Dec 18 | 38 | +628 | 2.24 / 1.66 | 39 | +76 / −22 | −80 | 106 |
| | Mar 2 – Jul 24 | 49 | +156 | 1.18 | 29 | +72 / −24 | −112 | 287 |
| **A: pullback10 + skip if stop > 50 + exit on closed-4h SMI cross** | Aug 20 – Dec 18 | 36 | +680 | 2.61 / 1.92 | 39 | +79 / −19 | −47 | 96 |
| | Mar 2 – Jul 24 | 47 | +469 | 1.74 | 32 | +73 / −20 | −48 | 158 |
| B: A + half off at 3R, stop to breakeven | Aug 20 – Dec 18 | 36 | +501 | 2.22 / 1.80 | 44 | +57 / −21 | −47 | 96 |
| | Mar 2 – Jul 24 | 48 | +579 | 1.95 | 40 | +63 / −21 | −48 | 135 |
| C: as A but skip if stop > 40 | Aug 20 – Dec 18 | 35 | +743 | 3.02 / 2.23 | 43 | +74 / −18 | −46 | 87 |
| | Mar 2 – Jul 24 | 49 | +390 | 1.60 | 27 | +80 / −18 | −41 | 158 |

**Plain rules**
- A: pullback10 entry as before; skip the trade if the stop (1 pt beyond the last closed 4h candle) is more than 50 pts away; exit when the closed 4h SMI blue crosses orange against you (not on the first 1h cross).
- B: A, but take half off at 3× the risk and move the stop to entry +1.
- C: A with a 40-pt risk cap.

**Findings**
1. Two changes help in both periods: **the risk cap** (30/40/50/60/75 all beat no cap on Mar–Jul; 40–60 best) and **exiting on the closed-4h cross** instead of the first 1h cross (Mar–Jul +156 → +384 alone). Both cut losers, not add winners: biggest loss −112 → −48.
2. Aug 20 – Dec 18 PF is carried by Oct 19 – Dec 18 (A: 12 trades, PF 4.59 / 2.61, too few to judge). Aug 4 – Oct 16 for A is 25 trades, PF 1.36. The 3.0 numbers in Aug–Dec come from one strong two-month stretch plus the open Dec 17 long (+291).
3. **Owner-zone entries (96 variants: proximity 0/5/10, midline/edge, zone/4h-candle stop, 1h/4h exit, hold 0/2, SMI start beyond ±40):** best worse-split PF 1.16–1.35 (Aug 4 – Oct 16 vs Oct 19 – Dec 18). Earlier entry at the zone lowers risk but the win rate falls to 14–35%. **REJECTED.**
4. Exit variants tried: 4h EMA10/EMA20 close-through, trailing the last 1/2/3 closed 4h candles, breakeven at 1R/2R, partials at 2R/3R/4R, trail only after +100. None beat the closed-4h-cross exit in both periods; tight trails cut the big winners.
5. Filters that hit PF 3–4 in ONE period and fail the other (classic overfit): daily EMA10/EMA20 side (Mar–Jul 3.1–3.8, Aug–Dec 1.76–1.86), daily SMI not stretched (Aug–Dec 4.2 / 3.05, Mar–Jul 1.59), SMI cross from beyond ±20/40/60 (Aug–Dec ~4, Mar–Jul < 1), 4h SMI room. Overnight/RTH entry, 4h EMA50 side: worse. **REJECTED.**
6. Shorts only (A): PF 3.4 (18 trades) and 2.59 (24 trades); longs only: 2.2/1.17 and 0.9. Too few to judge and a one-sided pick after looking; noted, not proposed.

**Why 3.0 is out of reach here:** the system wins ~35–40% with avg win ≈ 3.5–4× avg loss. PF 3 needs ~5× at that win rate, or ~50% wins. Every filter that got there threw away the big winners in the other period. Late entry (cross + 2h + pullback) still costs most of each move's first leg.

**Status**
- A: **PROPOSED** as the new best (both periods better than pullback10; neighbours 40–60 agree). Early read; PF ~1.7–1.9 net, not 3.
- B: **PROPOSED** as the smoother variant (best worse-period PF 1.80 / 1.95, smaller DD).
- C: not separate: a neighbour of A.
- Zone entries, daily filters, SMI-extreme start, tight trails: **REJECTED.**
- Proof still needs paper days from Dec 21 on. Chart: `/home/claude/work/strategy-a-pf-best.png` (not in the repo). Scripts: `/tmp/smi-learner/sim.mjs`, `s2–s6.mjs`, `final.mjs` (not in the repo, no bars committed).

## L7 — Owner gap rule: flat on every cross, re-enter only at a "safe" blue–orange gap (Dec 20 2026, 20:17 AZ owner ask)

Owner: "measure the gap between blue and orange that is safest to get in. Whenever blue and orange cross, get out. Do not get back in, short or long, until the bot figures out a safe measurement." Rule tested: 4h SMI 48/3/3, back-adjusted ES, 5 pm CT 4h candles, checked on every closed 1h candle with the forming 4h candle (no lookahead). Cross against the trade → flat at next 1h open (no entry on the cross candle). Flat → long when blue − orange ≥ G, short when orange − blue ≥ G, at the next 1h open. Cost 1 pt per trade. Base SHA 0bbfc2a. **Variants tried: 64** (9 G values × 3 stop settings × 2 periods counted as 27 rules, + 10 scaled-G rules; the rest are the measurement). Sample: 50–100 trades a period for G ≤ 5 = early read; G ≥ 8 is 2–34 trades = too few to judge.

**Answer:** the gap that filters the fake crosses is **3 pts**. As a full trading rule it makes money in Aug 20 – Dec 18 (PF 1.72) but only breaks even in Mar 2 – Jul 24 (PF 1.11, and its neighbours 2 and 5 lose there). Early read, not proven.

**Measurement, Mar 2 – Dec 18: 318 closed 1h-checked crosses on 150 days.** REAL = price moved ≥ 50 pts the new way before the next cross (89); FAKE = crossed back first (229).
- Largest gap a FAKE ever reached: median 1.0, 75th percentile 2.7, 90th 6.3. REAL crosses: 25th percentile 6.5, median 11.
- Share reaching each gap — FAKE / REAL: G 2: 32% / 98%; **G 3: 23% / 97%**; G 5: 15% / 85%; G 8: 6% / 64%; G 10: 3% / 58%.
- Lateness (pts of the move already gone when the gap first reaches G, REAL crosses, median): G 2: 10; **G 3: 20**; G 5: 35; G 8: 47; G 10: 61; G 20: 106. At G 3 about 20% of the median real move is gone; at G 10, 60%.
- With X = 100 pts the picture is the same: fakes median 1.5; 35% of fakes reach 3, 96% of reals do.

**Fixed G, no stop**

| G | Period | Trades | Net pts | PF (with / without open last trade) | Win % | Avg win / loss | Biggest loss | Max DD | Late (avg pts) | Fake crosses skipped |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 (flat on cross, back in next hour) | Mar–Jul | 127 | −136 | 0.95 / 0.96 | 29 | +65 / −28 | −105 | 483 | 4 | 0 of 110 |
| | Aug–Dec | 97 | +485 | 1.29 / 1.07 | 33 | +68 / −26 | −78 | 369 | 6 | 0 of 98 |
| 1 | Mar–Jul | 103 | −108 | 0.95 / 0.97 | 31 | +68 / −32 | −136 | 443 | 8 | 45 |
| | Aug–Dec | 73 | +613 | 1.41 / 1.17 | 44 | +66 / −36 | −98 | 370 | 13 | 52 |
| 2 | Mar–Jul | 85 | −5 | 1.00 / 1.02 | 35 | +72 / −39 | −136 | 317 | 14 | 70 |
| | Aug–Dec | 62 | +799 | 1.71 / 1.38 | 47 | +67 / −34 | −91 | 246 | 16 | 72 |
| **3** | Mar–Jul | 73 | **+188** | **1.11 / 1.14** | 37 | +71 / −37 | −90 | 287 | 19 | 82 |
| | Aug–Dec | 57 | **+769** | **1.72 / 1.38** | 49 | +66 / −37 | −96 | 216 | 19 | 79 |
| 5 | Mar–Jul | 54 | −99 | 0.94 / 0.94 | 37 | +72 / −45 | −97 | 330 | 29 | 95 |
| | Aug–Dec | 50 | +461 | 1.48 / 1.14 | 46 | +62 / −35 | −99 | 164 | 34 | 84 |
| 8 | Mar–Jul | 34 | −128 | 0.85 | 41 | +54 / −44 | −86 | 264 | 50 | 104 |
| | Aug–Dec | 32 | +257 | 1.40 / 1.01 | 44 | +64 / −36 | −94 | 183 | 58 | 93 |
| 10 | Mar–Jul | 27 | −240 | 0.66 | 41 | +43 / −45 | −86 | 278 | 66 | 108 |
| | Aug–Dec | 28 | −157 | 0.81 / 0.58 | 36 | +67 / −46 | −94 | 347 | 75 | 95 |
| 15 | Mar–Jul | 8 | −148 | 0.41 | 25 | | −70 | 249 | 74 | 110 |
| | Aug–Dec | 8 | +101 | 1.67 / 0.74 | 63 | | −92 | 92 | 101 | 97 |
| 20 | Mar–Jul | 2 | −86 | 0 | 0 | | −63 | 86 | 93 | 110 |
| | Aug–Dec | 4 | −224 | 0 | 0 | | −122 | 224 | 125 | 98 |

Open last trade: Aug–Dec is a long from Dec 16 worth +366 at Dec 18 (G 0–3); Mar–Jul −47.

**Findings**
1. The gap is a good fake-cross detector: most fakes never get past 1–3 pts, almost every real move passes 3. That part is clear on 318 crosses.
2. It is not a money rule by itself. Waiting for the gap costs ~20 pts of every real move at G 3, and most of the move at G ≥ 8. Bigger G = fewer fakes but later entries; G ≥ 8 loses or barely wins in both periods.
3. Fixed G: Aug–Dec has a plateau at 1–5 (best 2–3). Mar–Jul is ~break-even everywhere; G 3 is the only positive fixed value, its neighbours 2 and 5 lose: **a sharp peak in that period.**
4. Scaled G (because fixed G did not hold in Mar–Jul), 10 rules: G = f × median |blue − orange| of the last 20 closed 4h candles (that median is usually 2–8, middle 4.6). f = 0.5 / 0.75 / 1.0: Mar–Jul +125 / +146 / +143 (PF 1.06–1.09), Aug–Dec +794 / +721 / +642 (PF 1.74 / 1.69 / 1.76; 1.33–1.39 without the open trade). All three neighbours positive in both periods: more robust than fixed 3, same size of edge. f 0.25 and 1.5 fall to zero in Mar–Jul. Share of the blue swing (2–10% of the 20-candle range): mixed, 2% and 4% near zero in Mar–Jul.
5. Protective stop 1 pt beyond the last closed 4h candle: G 3 → Mar–Jul −90, Aug–Dec +459 (worse). Stop + 50-pt max-risk skip: G 2 → +324 / +78, G 3 → +132 / +43, G 5 → +194 / +379. Cuts the biggest loss to −50 but kills the Aug–Dec edge for G 2–3: does not help in both periods. **REJECTED** for this rule.
6. Compared with L6 Strategy A (pullback10 + 50 cap + closed-4h exit: Mar–Jul +469 PF 1.74, Aug–Dec +680 PF 2.61): the gap rule is weaker in both periods. Exiting on every 1h cross is the main cost: the forming 4h candle flickers and the rule goes flat and pays the re-entry lateness again.

**Status**
- Gap ≥ 3 as the "safe" re-entry: **PROPOSED as a fake-cross filter / chart guide** (FAKE 23% vs REAL 97% reach it). As a stand-alone strategy: **not proposed**, break-even in Mar–Jul.
- Scaled gap (0.5–1 × median gap of the last 20 4h candles): **PROPOSED for a paper check** as the steadier version; early read.
- Stop / 50-pt skip on this rule: **REJECTED.**
- Untested idea for the owner: exit on the closed-4h cross (as in L6 A) and use gap ≥ 3 only for entry. Not run here.
- Chart: `/home/claude/work/smi-gap-rule.png` (not in the repo). Scripts: `/tmp/smi-learner/gap.mjs`, `gap1–3.mjs` (not in the repo, no bars committed).

## L8 — Gap entry + closed-4h exit (Dec 20 2026, owner OK 20:24 AZ)

Rule: exit as in L6 A, i.e. go flat at the next 1h open once the **closed** 4h SMI is against the trade, judged from the first 4h close after entry, so 1h flicker never exits. Entry when flat: live (forming-4h, closed-1h) gap ≥ G in the SMI's direction, filled at the next 1h open. Same data, costs, and no-lookahead rules as L7. Base SHA 0f78f91. **Variants: 14** (running total for L7 + L8: 78). Sample: 25–73 trades a period = early read; any slice under 30 = too few to judge.

**Did it beat Version A in both periods? No.** The best L8 version (gap 3 + pullback 10) beats A in Aug–Dec but not in Mar–Jul.

| Rule | Period | Trades | Net | PF (with / without open last) | Win % | Avg win / loss | Biggest loss | Max DD | Late (avg pts) |
|---|---|---|---|---|---|---|---|---|---|
| L6 A (pullback10, 4h-candle stop, 50 cap, 4h exit) | Mar–Jul | 47 | +469 | 1.74 / 1.74 | 32 | +73 / −20 | −48 | 158 | 15 |
| | Aug–Dec | 36 | +680 | 2.61 / 1.92 | 39 | +79 / −19 | −47 | 96 | 24 |
| L7 gap 3 (flat on 1h cross) | Mar–Jul | 73 | +188 | 1.11 / 1.14 | 37 | +71 / −37 | −90 | 287 | 19 |
| | Aug–Dec | 57 | +769 | 1.72 / 1.38 | 49 | +66 / −37 | −96 | 216 | 20 |
| L8 gap 2 | Mar–Jul | 73 | +116 | 1.06 / 1.09 | 42 | +65 / −45 | −186 | 485 | 13 |
| | Aug–Dec | 55 | +530 | 1.35 / 1.11 | 47 | +78 / −52 | −206 | 374 | 19 |
| **L8 gap 3** | Mar–Jul | 65 | +294 | 1.19 / 1.23 | 46 | +61 / −44 | −118 | 316 | 17 |
| | Aug–Dec | 51 | +452 | 1.32 / 1.06 | 45 | +82 / −51 | −206 | 332 | 24 |
| L8 gap 5 | Mar–Jul | 49 | +60 | 1.05 | 41 | +68 / −45 | −118 | 273 | 28 |
| | Aug–Dec | 46 | +273 | 1.19 / 0.97 | 43 | +85 / −55 | −207 | 314 | 36 |
| L8 scaled (0.75 × median gap of 20 4h) | Mar–Jul | 71 | +240 | 1.16 / 1.19 | 41 | +61 / −37 | −116 | 271 | 17 |
| | Aug–Dec | 51 | +362 | 1.25 / 0.99 | 45 | +79 / −52 | −206 | 315 | 27 |
| (a) L8 gap 3 + 4h-candle stop + 50 skip | Mar–Jul | 63 | +370 | 1.37 | 37 | +60 / −25 | −50 | 320 | 17 |
| | Aug–Dec | 51 | +18 | 1.02 | 24 | +84 / −25 | −51 | 265 | 28 |
| **(b) L8 gap 3 + pullback 10 (best)** | Mar–Jul | 39 | +348 | 1.42 / 1.42 | 46 | +66 / −40 | −124 | 248 | 19 |
| | Aug–Dec | 29 | +944 | 3.53 / 2.75 | 59 | +77 / −31 | −74 | 106 | 34 |
| (b) + stop + 50 skip | Mar–Jul | 41 | +310 | 1.55 | 34 | +62 / −21 | −48 | 151 | 18 |
| | Aug–Dec | 25 | +466 | 2.44 / 1.54 | 40 | +79 / −22 | −47 | 107 | 29 |

Other variants tried (not in the table):
- Pullback 5: Mar–Jul −16 (PF 0.98), Aug–Dec +868 (PF 2.98).
- Pullback 15: Mar–Jul +304 (PF 1.37), Aug–Dec +543 (PF 2.42).
- Stop + 50 skip with gap 2: +400 / +290. With gap 5: +245 / +399.
- Require the closed 4h SMI to agree at entry (gap 2 / 3 / 5): +119 / +365 / −15 in Mar–Jul, +505 / +414 / +246 in Aug–Dec.

**Findings**
1. Plain gap entry + 4h exit is worse than L7 in Aug–Dec and worse than A in both periods. Without a stop, a trade stays open through a fake until the 4h close: biggest loss −206. Gap 3 is the best of 2 / 3 / 5 in Mar–Jul. All three are below A.
2. (a) Stop + 50 skip helps Mar–Jul (+294 → +370) and hurts Aug–Dec (+452 → +18). It does not help in both periods: **REJECTED**.
3. (b) Pullback 10 on top of gap 3 helps in both periods compared with L8 gap 3 (+294 → +348, +452 → +944), so it is kept. Aug–Dec holds in both halves: Aug 20 – Oct 16 has 17 trades, +263, PF 2.56; Oct 19 – Dec 18 has 12 trades, +681, PF 4.34 / 2.90. Both halves are too few to judge alone. The Mar–Jul neighbours are weak: pullback 5 loses (−16), pullback 15 gives +304. Pullback 10 is not a broad plateau there.
4. Compared with A, (b) wins Aug–Dec (+944 vs +680, PF 3.53 / 2.75 vs 2.61 / 1.92) and loses Mar–Jul (+348 vs +469, PF 1.42 vs 1.74, biggest loss −124 vs −48, DD 248 vs 158). The difference from A is gap ≥ 3 in place of the 2h hold, and no stop. The missing stop is what makes the Mar–Jul losses bigger.

**Status**
- L8 plain gap entry (2 / 3 / 5 / scaled): **REJECTED**. It is worse than A in both periods.
- (a) stop + 50 skip: **REJECTED**. It helps one period only.
- (b) gap 3 + pullback 10, no stop: **PROPOSED for paper side by side with A**. It is not a replacement for A. Early read; it beats A in one period only.
- A stays the best rule tested in both periods.
- Chart: `/home/claude/work/smi-gap3-4hexit.png` (not in the repo). Scripts: `/tmp/smi-learner/g8.mjs`, `g8b.mjs`, `gapplot8.py` (not in the repo, no bars committed).

## L9 — Consolidation detector (EMA squeeze) as a no-trade filter (Dec 20 2026, owner 20:31 AZ)

Owner's example: **Sep 23 – Sep 30 2026** on the 4h chart is "the definition of consolidation". The detector uses closed 4h candles only and applies from the next 1h check. It flags CONSOLIDATION when the spread between the highest and lowest of the 4h EMA10/20/50 is below S pts. Optional second checks:
- (in N) the 4h close is still inside the prior N-candle high/low;
- (box120) the 12-candle range is under 120 pts;
- (x2) 2+ EMA20 crosses in the last 12 candles;
- (smiX) 2–3 closed-4h SMI crosses in the last 12 candles.

As a filter it blocks new entries only; open trades exit by their own rule. Tested on L6 A, L8 (b), and L8 (b) + stop + 50 skip. Base SHA fdadce8. **Variants: 99** (33 detectors × 3 strategies; both periods per rule). Running total L7–L9: 177. Sample: 8–47 trades a period after filtering = too few to judge / early read.

**Answer:** yes, the squeeze finds the owner's week. EMA spread < 20 flags 81% of Sep 23–30 (< 25: 86%). **But as a no-trade filter it lowers the profit factor in Mar–Jul for every squeeze setting and in Aug–Dec for A.** The squeeze is tightest just before the breakouts: spread 9 pts on Sep 18, 3.6 pts on Oct 2. So it blocks the start of the big moves.

**What it flags (S 20, stretches of 4+ 4h candles, Mar 2 – Dec 18, for the owner to check by eye):** Mar 4–6, May 19–21, Jun 4–5, Jun 17–22, Jul 7–9, Jul 13–14, Jul 16–17, Jul 21–23, Jul 30 – Aug 2, Aug 18, Aug 19–20, Aug 26 – Sep 1, Sep 3, Sep 6–9, **Sep 17–21**, **Sep 24–25**, **Sep 27 – Oct 5**, Oct 14, Oct 20–22, Oct 27–29, **Nov 13–16**, Dec 4–7. That is 19% of all 4h candles.

**Big-move entries checked** (flag at the entry decision):
- **Sep 17:** not flagged at S 15–30. The squeeze started a few hours after entry. Flagged at S 40.
- **Oct 2:** flagged by every squeeze setting (spread 3.6). A's +109 is blocked.
- **Nov 13–15:** flagged by S 15/20/25/30 without the box check. A's Nov 15 +191 and L8 (b)'s Nov 13 +196 are blocked.
- **Nov 25–27 and Dec 16–17:** not flagged.
- Also blocked: Oct 29 (A +83).

**Main detector S 20, against the unfiltered rule**

| Rule | Period | Trades | Net | PF (with / without open last) | Win % | Avg win / loss | Biggest loss | Max DD |
|---|---|---|---|---|---|---|---|---|
| A | Mar–Jul | 47 | +469 | 1.74 / 1.74 | 32 | +73 / −20 | −48 | 158 |
| A + squeeze 20 | Mar–Jul | 36 | +183 | 1.38 / 1.38 | 31 | +60 / −19 | −48 | 158 |
| A | Aug–Dec | 36 | +680 | 2.61 / 1.92 | 39 | +79 / −19 | −47 | 96 |
| A + squeeze 20 | Aug–Dec | 22 | +332 | 2.18 / 1.15 | 36 | +77 / −20 | −46 | 162 |
| L8 (b) | Mar–Jul | 39 | +348 | 1.42 / 1.42 | 46 | +66 / −40 | −124 | 248 |
| L8 (b) + squeeze 20 | Mar–Jul | 35 | −19 | 0.98 / 0.98 | 40 | +56 / −38 | −124 | 385 |
| L8 (b) | Aug–Dec | 29 | +944 | 3.53 / 2.75 | 59 | +77 / −31 | −74 | 106 |
| L8 (b) + squeeze 20 | Aug–Dec | 20 | +512 | 2.61 / 1.69 | 55 | +75 / −35 | −74 | 106 |
| L8 (b) + stop/50 | Mar–Jul | 41 | +310 | 1.55 / 1.55 | 34 | +62 / −21 | −48 | 151 |
| L8 (b) + stop/50 + squeeze 20 | Mar–Jul | 34 | +167 | 1.38 / 1.38 | 32 | +55 / −19 | −48 | 125 |
| L8 (b) + stop/50 | Aug–Dec | 25 | +466 | 2.44 / 1.54 | 40 | +79 / −22 | −47 | 107 |
| L8 (b) + stop/50 + squeeze 20 | Aug–Dec | 18 | +304 | 2.29 / 1.06 | 39 | +77 / −21 | −46 | 131 |

**What the filter removed (S 20):** in every case the removed trades were net winners.
- A, Mar–Jul: 15 trades, net +388. That is 8 losers (−176) and big winners Mar 5 +141, May 20 +120, Jun 5 +121.
- A, Aug–Dec: 14 trades, net +347. That is 8 losers (−142) and winners Sep 8 +77, Oct 2 +109, Oct 29 +83, Nov 15 +191.
- L8 (b): 7 trades, +449 (only 1 loser) in Mar–Jul; 10 trades, +426 in Aug–Dec.
- L8 (b) + stop/50: 10 trades, +216 in Mar–Jul; 8 trades, +157 in Aug–Dec.

**Other settings**
- Squeeze 15 / 25 / 30 / 40, alone or with the in-box, box-120 or EMA-cross checks: Mar–Jul PF is below the unfiltered rule for A and L8 (b) in all 40 cases.
- In Aug–Dec, box 120 with S 25–40 raises A's PF (e.g. S 30: 4.03 / 2.73 on 21 trades) and L8 (b)'s (S 30: 4.10 / 3.02 on 20 trades). Mar–Jul falls in the same rules (A 1.40–1.52, L8 (b) 1.10–1.23): one-period only.
- SMI-chop (smiX) does not find the owner's week: 0–25% of Sep 23–30, because the closed 4h SMI crossed only 1–2 times there. It also blocks Oct 2 / Nov 13–15.
  - On L8 (b) + stop/50, all 8 smiX settings raise PF a little in both periods (e.g. squeeze 30 + smiX2: 1.71 / 1.75 against 1.55 / 1.54). Not proposed: Aug–Dec drops to 18–25 trades, and this is not the owner's consolidation.

**Why it fails:** a tight EMA bunch is a coiled spring. It ends in the breakout that this strategy makes its money on, and the cross-and-pullback entry often fires while the EMAs are still bunched (Oct 2, Nov 13–15). The owner's box is real and the detector sees it. But "no trades in the squeeze" also means "no trades at the start of the move".

**Status**
- EMA-squeeze detector: **PROPOSED as a chart label only** (a "CONSOLIDATION" shade the owner can check by eye against the list above). No trading effect.
- Squeeze as a no-trade filter (all 99 variants): **REJECTED**. It lowers PF in at least one period for A and L8 (b) and removes more winners than losers.
- Untested idea: use the squeeze box as a **breakout trigger** (enter on a 4h close outside the box in the SMI direction) instead of a block.
- Charts, not in the repo:
  - `/home/claude/work/consolidation-detector-sep.png`: Sep 15 – Oct 10, EMA10/20/50, shaded, closed-4h SMI.
  - `/home/claude/work/consolidation-best.png`: A + squeeze 20, Aug 20 – Dec 18, with the blocked trades as hollow markers.
- Scripts, not in the repo: `/tmp/smi-learner/cons.mjs`, `cons2–7.mjs`, `consexp.mjs`, `consplot.py`.
