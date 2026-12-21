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

## Open candidates (status)
| # | Candidate | Cause it targets | Status |
|---|---|---|---|
| 1 | E4 confirmation kept N min after a fade, same visit / side | Timing | PROPOSED to Engines 3 / 4 (#986), waiting for their rule sheet |
| 2 | Limit at the entry-area edge when E4 agrees after price left | Location | PROPOSED; note: Dec 17 afternoon would not have filled |
| 3 | 30m EMA ride (new setup) | Trend with no GO | Waiting for the owner's rules |
| 4 | Early-failure exit (trade not +X within Y min) | Big losers lose at once | Idea only; Engine 9 / owner |

## Owner decisions
- Dec 20 18:30 AZ: study **every** trade Oct 20 – Dec 18 (no hold-out inside the window). The real check is new days from Dec 21.

## Variants tried so far: 0 (count every one from here)
