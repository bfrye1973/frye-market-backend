# Strategy 1 update: ES Master entries + trailing stop (OWNER-LOCKED Dec 26–27 2026)

**Owner:** Brian. "Lock this down and write me a game plan for this new strategy. We're pretty much just updating Strategy 1 on the zone to zone strategy."
**Status:** rules locked; **not coded**. Tested by Atlas's replay and a live shadow first (section 5b); nothing trades until Brian says go.
**Unchanged:** zones, Engines 3 / 4 / 6 zone trades, the zone stop (**11 pts past the zone's far edge**, owner Dec 21, `logic/strategy1/strategy1Stop.js`), P1 / P2 / P3 targets, the 40-pt size rule, one trade at a time.

## 1. Two ways into a trade
**A. Zone trade (unchanged).** Price at a zone (Engine 26) → Engine 3 GO → Engine 4 volume on the same side → Engine 6 allows. Stop 11 pts past the far edge.

**B. ES Master trade (new; owner Dec 27 07:54–07:55).** "We can take a long or short outside the zone as soon as ES Master turns green … tighter stop loss" · "as soon as ES master turns green or red in the zone, it automatically overrides engine 3 and 4."
- **Anywhere:** inside or outside a zone. Strategy 1's "no trade outside the zone" does not apply to this entry.
- The line **turns green** → **LONG**; **turns red** → **SHORT** (colours with the buffer, section 1C).
- **Overrides Engines 3 and 4:** when the colour changes, the ES Master trade is taken even if Engine 3 / 4 say WAIT or the other side.
- **Entry:** market at the close of the 10m bar where the colour changes. Only completed readings.
- **Stop: tighter than the zone stop** (option still to pick, section 5).
- **Size:** the 40-pt rule from the real fill.
- **Must pass the chop guard** (section 1D).

**C. Colour buffer (owner Dec 27 12:31–12:32 "I like that").** Stops the colour flickering when the meter sits on a line:
| From | Turns | When the reading is |
|---|---|---|
| yellow | green | 60 or more (same as today) |
| green | yellow | under 58 |
| yellow | red | under 48 |
| red | yellow | 52 or more |
- Green still turns on at 60; red needs under 48; going **back** to yellow needs 58 / 52. Chart: Frye-Dashboard PR #382.
- Evidence (Atlas, Dec 27): Oct 1 → Dec 24, 8,321 readings: 598 colour changes today, **316 with the buffer**. Nov 26 01:20–01:30 AZ (48.4, 49.8) stays yellow with the buffer.
- Applies to the chart line and the ES Master trade signal.

**D. Chop guard (owner Dec 27 12:35 "yes lock those in").** An ES Master trade is skipped if any of these is true:
1. **Meter not calm:** the colour flipped 2 or more times in the last 3 hours.
2. **Price disagrees:** LONG needs the last 30m close above the 30m 20 EMA **and** that EMA rising (mirror for SHORT).
3. **No room:** P1 (the next zone) is less than 20 pts away.
4. **Daily brake:** 2 losing ES Master trades today → no more ES Master trades today (zone trades still run).
- The numbers (2 flips, 3 hours, 20 pts, 2 losses) are Atlas's start values; the replay shows which trades each filter blocked and whether they were losers or winners.

## 2. Targets (both trade types)
- **P1 (contract 1):** the next zone's near edge (80% of the way if the midline gap is > 80 pts). **Always taken.**
- **P2 / P3 (contracts 2 and 3):** the next zone's midline, **unless price is running hard** (section 3).

## 2b. ES Master trade exits (owner Dec 27 12:46–12:49, test version)
- **P1 (contract 1):** near edge of the next zone ahead; if that is closer than 15 pts, that zone's midline.
- **P2 (contract 2):** midline of that zone; if running hard there (section 3), P2 moves to the near edge of the zone after.
- **P3 (contract 3):** runner, no fixed target; rides the trail + re-entry rules (section 3b).
- **A free runner does not block new trades** (owner 12:49 "yes lets test this out"): once P1 and P2 are taken and the runner's stop is in profit, new trades are allowed. Same-direction new trade: 2 contracts (runner + 2 = 3). Opposite-direction new trade: close the runner first, then the full size. Contract caps still apply (Engine 8 Ironbeam: 2 LIVE, 3 DEMO). Needs Engines 8 and 9 to manage a runner next to a new trade.

## 3. Running hard → ride with a trailing stop (option C)
**Running hard** (checked when P2 is reached), LONG; mirror for SHORT: the last 30m candle closed **above the 30m 20 EMA**, and ES Master is **green**.

**If running hard:** contracts 2 and 3 ride with the **profit-lock trail**:
| Best open profit since entry | Stop locks |
|---|---|
| after P1 | 50% (today's rule) |
| ≥ +40 pts | 60% |
| ≥ +80 pts | 70% |
- The stop only tightens; checked on completed 1m bars, works from the next bar (as Engine 9 today).
- **If not running hard:** P2 / P3 at the midline, as now.

## 3b. Test version: tight trail + re-entry (owner Dec 26 17:39: "tight stop losses … the key is to get back in and ride the wave")
- **Tight trail** on contracts 2–3 after P1: 70% of the best profit, or just under the last 10m higher low (mirror for shorts), whichever is tighter.
- **The move is "on"** while the line is still green (red for shorts) and no 30m candle has closed across the 30m 20 EMA.
- **Re-entry while it's on:** a 10m close back across the 10m EMA10, or a zone GO in the same direction. Stop just past the pullback low/high. 40-pt size rule.
- **Stop re-entering** when the line turns or a 30m close crosses the 30m 20 EMA. **Cap: 3 re-entries per swing.**
- Compared with the loose trail (50% → 60% at +100 → 70% at +200, no re-entry) and option A (30m 20 EMA − 2 pts).

## 4. Before P1
- Zone trade: stop 11 pts past the far edge of the entry zone. Breakeven at halfway to P1.
- ES Master trade: the tight stop (section 5). Breakeven at halfway to P1.

## 5. OPEN: Brian to decide (recommendations shown; the replay uses them, labelled)
1. **Tight stop for the ES Master trade.** Options: (a) past the low of the last 3 closed 10m candles (high for shorts); (b) a fixed number, e.g. 15 pts; (c) just past the ES Master 20 EMA line. **Recommendation: (a), max 20 pts.**
2. **Does the override also skip Engine 3's locks** (end of wave 5, 1h EMA10 run, midline after a closed trade)? **Recommendation:** yes, all except the Engine 22 kill.
3. **Same stop inside a zone?** **Recommendation:** the tight stop everywhere.
4. **Open trade the other way when the line flips** (short open, line turns green)? **Recommendation:** close it and flip.
- Resolved Dec 27: when the two entries disagree, **ES Master wins** (owner 07:55).

## 5b. Testing (owner Dec 26 17:41: backtesting has been terrible; test live day to day)
1. **Quick replay by Atlas** on Nov 13 → Dec 26 (the four big swings), ES Master trades with the buffer and chop guard, chart pictures per swing, plus the trades each chop filter blocked.
2. **Live shadow:** the new rules logged as shadow trades every 10 min next to today's PAPER (no orders), compared daily.

## 6. Game plan
| Step | Who | What | Done when |
|---|---|---|---|
| 1 | Brian | Answer section 5 | Rule sheet final |
| 2 | Atlas | Replay Nov 13 → Dec 26 with charts | Brian has seen it |
| 3 | Atlas | Brief Engines 6, 7, 8, 9 and the Engine 3 manager; one rule sheet in the repo | Each says "understood" |
| 4 | Builder (ES Master trigger needs an owner) | Colour buffer on the chart line (preview first), ES Master trigger + chop guard in shadow | Brian approves the preview; shadow runs |
| 5 | Engine 9 manager | Trail + re-entry management in shadow next to today's exits | Shadow logged daily |
| 6 | Brian | Pick the version after ≥ 2 weeks of shadow | Decision written here |
| 7 | Brian | Switch on PAPER; Ironbeam later, on his word | — |

## 7. Notes
- ES Master history: 10m readings since Jun 23 (`/api/v1/futures/es-master-history`), same formula as the live meter. The 30m / 1h / 4h bars still forming are part of each reading, so it moves 2–3 pts a bar in quiet markets — the reason for the buffer.
- Dec 18 evidence (`claude/RANGE_TRACKING_TEST_2026-12-17.md`): yellow alone did not separate chop from trend — the reason for the chop guard.
