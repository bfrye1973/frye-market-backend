# ABC correction detector v1: rule sheet (SHADOW, research only)

**Status:** DRAFT. **Owner approval pending.** Nothing here is live. Not wired into any route, card, chart, Engine 6 or the Wave Reader.
**Owner request (12/17 13:46–13:48 AZ):** "can you create something similar to this model", "I'm building this so your AI bot can track when submicro levels are done much faster."
**Model:** our own detector, built from the public description of TradingView's "ABC Model [TriggerTrades] V4" and the owner's chart. That script is closed source; nothing is copied.
**Purpose:** a fast, point-in-time "correction done" signal for the Engine 22 Wave Reader near the Submicro boxes. An ABC that is **complete and triggered** is evidence that a Submicro wave (e.g. W2, W4 or a corrective C) has ended.

## What it must never do
- Never change a card. Only the Engine 22 Recorder changes cards (WAVE_RULES E7). The detector is evidence a reader may cite.
- Never say buy or sell, never create Engine 6 permission, never touch Engines 8/9 (orders, stops, targets). "Target" below means a price level the setup is measured against, nothing else.
- Never call a setup "high probability". Counts are descriptive until calibrated; groups under 30 are small samples.
- Never move the count to another degree (P15). The swing sizes below are detector settings, not Engine 22 degrees.

## Code
| Piece | Path |
|---|---|
| Detector (pure, no imports, no I/O) | `services/core/logic/strategies/abcDetectorV1.js` |
| Replay script (reads bars from a file outside the repo) | `services/core/jobs/replayAbcDetectorV1.js` |
| Tests (synthetic bars only) | `services/core/tests/strategiesAbcDetectorV1.test.js` (CI `.github/workflows/strategies-abc-detector.yml`) |

## Rules (bearish shown where it matters; bullish is the mirror)

### 1. Candles and swing points
- Completed **10m** candles decide (5m is the secondary run; 15m is supported). A candle counts at its start + 10 min. Every state change is stamped at the close of the candle that caused it.
- A **swing point** is the highest high (or lowest low) of a move. It is **confirmed** only when a later closed candle reverses at least **the swing size** from it (high minus swing size for a top; low plus swing size for a bottom). A candle that makes a new extreme never also confirms the reversal (the order inside a candle is unknown). Equal highs/lows keep the first candle.
- **Swing size (tunable):** **5 pts** and **18 pts**, run side by side; each finds its own ABCs. *Guess, fitted to the owner's two 12/17 ABCs. Owner to set.* (Option: a multiple of ATR instead of points.)
- No lookahead: a run on any prefix of the candles gives exactly the events of the full run up to that time (tested on synthetic candles; also checked locally on two weeks of real 10m candles, 0 mismatches).

### 2. Structure 0 → A → B → C
- From the last three confirmed swing points: **0**, **A**, **B**, then **C** = the running extreme since B.
- **ABC UP** (0 low, A high, B low above 0, C up) = **BEARISH setup**. **ABC DOWN** (0 high, A low, B high below 0, C down) = **BULLISH setup**.
- While C runs it is shown as **"C?"** (provisional). C is fixed at the trigger.
- B may not go beyond 0 (else it is not an ABC).
- **Later (not built):** W-X-Y (two ABCs joined by an X), SMT.

### 3. Levels (0.25 ticks)
`|A − 0|` is the A-wave length.
| Level | Rule |
|---|---|
| **50% of C** | Midpoint of B → C. Moves while C runs. Rounded to the tick toward B (owner chart: 7247.625 → 7247.50). |
| **Inv** (invalidation of C) | = B. A close beyond B before C crosses A ends the setup. |
| **Wave B Target** | = B. |
| **Point 0 Target** | = 0. |
| **+.10A / +.236A / +.382A** | A ± 0.10 / 0.236 / 0.382 × \|A − 0\| (beyond A, in C's direction). Owner chart. |
| **C length 1.10 / 1.272 / 1.618** | B ± 1.10 / 1.272 / 1.618 × \|A − 0\|. Owner chart. |
| **C max** | B ± 1.618 × \|A − 0\|. A **close** beyond it ends the setup (a wick beyond that closes back inside does not: owner §2A). |

### 4. Checks
1. **ABC formed** = C has traded beyond A ("C crosses A").
2. **HTF Sweep** = C traded beyond the **prior** higher-timeframe candle's high (bearish) / low (bullish), and a closed candle (the C candle or a later one) closed back inside. Pairs: 5m → 1h, 10m → 1h, 15m → 4h. 1h candles are clock hours; 4h candles start 17:00 CT. HTF candles are built from the closed base candles.
3. **Trigger** (only after C crosses A; any enabled one; all three on by default, the candle's close decides):
   - **50% of C:** a close back past the 50% of C.
   - **CISD** (change in state of delivery): find the run of candles that delivered price into C (consecutive candles closing in C's direction, ending at or before the C candle). A close back past the **open of the first candle of that run** is a CISD.
   - **iFVG** (inverted fair value gap): a fair value gap made inside the B → C leg in C's direction (bearish case: candle 1 high below candle 3 low, gap ≥ 1 tick) that price later **closes back through** (close below candle 1's high). The gap must have formed by the C candle and before the trigger candle.

### 5. Strength (0–4 bars, shown at the trigger)
1. ABC structure (always, once formed). 2. **FVG confluence**: at least one FVG inside the C leg. 3. **HTF Sweep** true. 4. **Strong impulse**: the move into 0 (from the swing point before 0) is a clean five waves at a smaller swing size (swing size × 0.33, min 2 pts): wave 2 not beyond the start, wave 3 not the shortest, wave 4 not into wave 1, wave 5 a new extreme. SMT: later (`NOT_BUILT`).

### 6. HTF bias
At the candle where C crosses A, from the last two **closed** HTF candles: **Bullish** if the last closed above the previous one's high, **Bearish** if it closed below the previous one's low, else **Neutral**. A bullish setup under Bearish bias (or bearish under Bullish) is marked **Against Bias**. Tag only, never a gate.

### 7. States (each stamped at the close of the candle that caused it)
| State | Moves in when | Moves out when |
|---|---|---|
| **BUILDING** | B is confirmed (0, A, B known), C running | C trades beyond A → SETUP_ACTIVE; close beyond B (Inv) → INVALID; C reverses a swing size before crossing A → INVALID (superseded) |
| **SETUP_ACTIVE** | C crossed A | a trigger → TRIGGERED; close beyond C max → INVALID; 36 candles without a trigger → EXPIRED |
| **TRIGGERED** | 50% of C / CISD / iFVG | price trades to B → TARGET_HIT; close beyond C → INVALID; 36 candles without B → EXPIRED |
| **TARGET_HIT** | Wave B Target reached | Point 0 Target also recorded if reached (within 36 candles of the trigger) |
| **INVALID / EXPIRED** | as above | final |

**Output per setup:** stable id `ABC:<tf>m:<swing>:<UP|DOWN>:<0 time>:<A time>:<B time>`, points (price + candle start time), levels, checks, strength, HTF bias, Against Bias, status + reason, targets hit, session (`OVERNIGHT` 17:00–08:30 CT, else `RTH`), contract tag (code if given, else `UNVERIFIED`; flags the Dec 11–18 2026 roll window), events. Labels: `researchOnly`, `shadowOnly`, `noPermissionCreated`, `noExecution`, `noTradeInstruction`, `notCalibrated`.

## 8. Validation (answer key = the owner's TradingView ABC Model)
**(a) Webhook alerts** (`GET /api/v1/engine22/tv-signals`, read 12/17 13:50 AZ): 5 messages, all `ES1! Crossing 7,254.00`, i.e. plain price-crossing alerts, not ABC Model alerts. No ABC alert has arrived, so its format is still unknown and there is **no webhook match score yet**.

**(b) Owner screenshot 12/17** (ESH7; replay on the `futures/ohlc` 10m and 5m feeds, which are ESH7 basis for the whole window, checked against the bar archive):
| | Owner | Detector (swing 18, 10m and 5m) |
|---|---|---|
| 0 | not stated; his +.10A/.236A/.382A levels imply \|A − 0\| = 69 → 7184.75 | 7184.75 (10m 08:30 / 5m 08:35 AZ) |
| A | 7253.75 (11:30) | 7253.75 (11:30) |
| B | 7233.25 (12:30) | 7233.25 (12:30) |
| C | 7262.00 (13:00) | 7262.00 (13:00) |
| Inv of C / 50% of C | 7233.25 / 7247.50 | 7233.25 / 7247.50 |
| +.10A / +.236A / +.382A | 7260.75 / 7270.00 / 7280.00 | 7260.75 / 7270.00 / 7280.00 |

Match score **1.00** (3 stated points + 5 levels, 0 ticks off). Detector also says: HTF Sweep yes (the 12:00 AZ 1h candle high 7261, closed back below); **TRIGGERED by iFVG on the 13:40 AZ 10m candle** (closed 13:50, close 7248.00; the 50% of C 7247.50 had not closed through yet); strength 3/4 (no five-wave impulse); HTF bias Bullish → **Against Bias**.
Caveat: 0 is reproduced only at swing sizes 17.5–18.0 (the 08:10→08:30 drop is 18.0 pts; the 10:00→10:10 dip is 17.25). That is a knife edge.

Small ABC (owner: 0 7262.00, B 7261.75 at 13:20, C? 7251.50 at 13:30):
- **5m, swing 5: match** on 0 (7262.00, 13:00) and B (7261.75, 13:25 5m candle, inside the 13:20 10m candle); A 7253.50 (13:05); C still running (7245.75 at 13:45, SETUP_ACTIVE, not triggered).
- **10m, swing 5: miss.** On 10m, A is 7256.00, so \|A − 0\| = 6 and C max = 7252.00; the 13:30 candle closed 7250.50, past it → INVALID. The owner's chart is 5m.
- It is an ABC **down** (a bullish setup by rule 2), although it was described as "bearish". See question 10.

## 9. Replay (shadow, descriptive counts, NOT probabilities)
Dec 11–17 2026 (5 trading days), ESH7-basis `futures/ohlc` feed, data in `/tmp` (never committed), setups listed by B date, as of 12/17 13:50 AZ.
**10m, swing 5 + 18: 190 setups found**, 111 reached SETUP_ACTIVE, 91 triggered, 59 of 91 reached the Wave B Target, 38 of 91 Point 0, 30 of 91 closed beyond C (INVALID).
| Group | found | active | triggered | B target | Point 0 |
|---|---|---|---|---|---|
| 5 pt bullish | 76 | 47 | 42 | 33 | 22 |
| 5 pt bearish | 69 | 37 | 29 | 17 | 9 |
| 18 pt bullish | 26 | 18 | 14 (small sample) | 9 | 7 |
| 18 pt bearish | 19 | 9 | 6 (small sample) | 0 | 0 |
Session: 112 OVERNIGHT, 78 RTH. 5m (secondary), swing 5 + 18: 275 found, 180 active, 142 triggered, 98 B target.
Swing-size sensitivity (10m, one size at a time; found / active / triggered / B target): 5 → 145/84/71/50; 8 → 110/70/61/41; 12 → 78/48/35/17; 18 → 45/27/20/9 (small); 25 → 25/16/12/4 (small).
One week of a rising market: the bearish side at 18 pts is 6 triggers, 0 reached B. Too small to read anything into.

## 10. Open questions for the owner (every one is a guess until you answer)
1. **Swing size:** 5 and 18 pts were fitted to your two 12/17 ABCs. What does your ABC Model use (its swing/pivot setting)? Points, or ATR-based?
2. **C max 1.618:** on a close (current) or on a touch? On 10m it kills small ABCs (12/17 small one).
3. **Inv = B:** is "Inv of C" on your chart always B?
4. **Triggers:** all three on, first one wins (current)? On 12/17 the iFVG fired before the 50% of C.
5. **CISD** and **iFVG** definitions (rule 4.3), FVG minimum gap 1 tick.
6. **Expiry:** 36 candles (6 h on 10m) without a trigger or without B.
7. **HTF bias:** close beyond the prior HTF candle's high/low, else Neutral?
8. **Strong impulse:** five waves at swing × 0.33?
9. **Targets:** Wave B Target = B and Point 0 Target = 0, as read from your chart labels?
10. **Naming:** ABC down = bullish setup (rule 2). The 12/17 small ABC (0 7262 → C? 7251.50) is an ABC down; it was called "bearish". Which name do you want on the card?
11. **50% of C rounding** toward B (matches 7247.50)?

## 11. Who decides when a wave ends (owner LOCKED 12/17 16:21 AZ)

Plain words, owner-approved:
- **The detector proposes.** On every closed candle it shows **C?** at the newest high (up ABC) or low (down ABC). If a candle closes past C, C moves to the new extreme; the setup is not cancelled. Only a close past the C-max (1.618 × A from B) cancels it.
- **Zone check.** When C is inside an owner zone (`services/core/data/es-smz-manual-zones.txt`, read only) and the candles get weak (stall before the midline, wick against the move, big volume with no follow-through, smaller candles), the detector marks **"C ended (zone)"** with its price on that candle close.
- **The Wave Reader AI decides.** It makes the call "C ended at <price>" with its time; drawn as **C <price> ✓**. Calls are never erased; a changed call is a new dated call. It reads every 30 minutes, and every closed 10m candle while price is in an owner zone.
- **The owner has the final say** and can confirm or override any call. **Only the Recorder changes cards.**
- Evidence only: no call is a trade instruction.

Build order (each step shown to the owner before LIVE): (1) C keeps moving + zone check in the detector, replay 12/16–12/17; (2) Wave Reader zone-speed-up and the saved, dated "C ended" calls; (3) the ✓ tag on the chart.

### 11a. Step 1 built (12/17, SHADOW: `rules=v2`, default still v1)
- **C keeps moving** (`cExtend`): a close past C after the trigger re-opens the setup with C at the newest extreme since the old C (wicks count); the trigger, levels and targets are re-done from the new C. Only a close past the C-max (1.618 × A from B) cancels.
- **Zone check** (`zones` = the owner NEG zones, read only): C is "in the zone" when it reached the near edge (within 2 pts) but is not past the midline. "Weak" = any one of, on the C candle or the candle after it (GUESSES, owner to tune):
  - WICK: the C candle's wick against the move is ≥ 50% of its range;
  - BIG_VOLUME_NO_FOLLOW_THROUGH: the C candle's volume is ≥ 1.5 × the 12-candle average and it closes in the far half of its range;
  - NO_NEW_EXTREME: the next candle makes no new extreme and closes against the move.
  Then "C ended (zone)" is marked at that candle close.
- Replay 12/16–12/17 (10m, 18-pt): v1 had the up C at 7262 and cancelled. v2: **C 7276.75 (14:00 AZ), "C ended (zone)" in NEG 7268–7308 at the 14:10 close (big volume, no follow-through)**, trigger 14:40, Wave B target hit. 12/16: down C 7032.25 and C 7029.25 marked "ended (zone)" in NEG 6988–7034; both hit Wave B.

## Next (each step waits for the owner)
1. Owner answers the questions; the sheet is updated first, then the code.
2. Match against the first real ABC Model webhook alerts once they arrive (format still unknown).
3. Only then: a research section in `GET /api/engine22/wave-read-inputs` (Engine 22 manager coordinates; E7 reader check if any card ever shows it).
