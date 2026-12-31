# Engine 3 — Rulebook

**Owner:** Brian. **This page is the boss.** If a rule is not on this page, it is not in the code. If something is missing, the Engine 3 Manager asks Brian one question and waits. Nobody fills the gap with their own rule or number.
**Before any change:** Brian gets two short lists, what it adds and what it takes away. Taking away a protection needs its own yes.
Old rules (v1 to v8.8): `ENGINE3_OLD_RULES_BEFORE_2026-12-30.md`, archive only. History: `ENGINE3_HISTORY.md`.

## 0. First: is it Strategy 1's turn? (Brian, Dec 30 2026 14:16 and 14:21 AZ)
> "your strategy is only going to work when the ES master indicator is yellow on a 30 min chart you are strategy 1. strategy 2 kicks in when ever 30 min master indicator turns red or green."

| ES Master, 30-minute | Who trades |
|---|---|
| **Yellow** | Strategy 1 = **Engine 23** (this page) |
| **Red or green** | Strategy 2 = **Engine 24**. Strategy 1 takes no new trade |

- Names (Brian, Dec 30 14:54): "Engine 23 strategy one Engine 24 strategy 2".
- Colours are Brian's of Dec 30: red under 48 until it is back to 50, green over 61 until it drops under 59, yellow in between (Engine 19's sheet).
- Judged on the last finished 30-minute candle. No reading for that candle yet = no new trade until it arrives.
- One place: `logic/strategy1/esMasterLine.js`.

**A Strategy 1 trade is open and the other strategy wants in** (Brian, Dec 30 16:45 and 16:46)
> "If we are, for example, are in a short and you already have 3 contracts, strategy 2 cannot work until you get out of your contracts and hit the midline. If strategy 1, 2 gets in and you're in the wrong direction, then you automatically close." · "it's when strategy 2, everything goes green and it takes a trade. But if you're in it, it will not do it because you both are going in the same direction."

- **The line only changes colour:** nothing happens to the open trade. Same stop, same targets.
- **Strategy 2 takes a trade the other way:** Strategy 1's trade closes, all contracts.
- **Strategy 2 wants the same direction:** it does not get in. Strategy 1 keeps its trade. Strategy 2 waits until that trade is out and price has hit the midline.
- **Not in the code yet:** Strategy 2 is not built, so nothing can trigger the close today. Strategy 2's build must include this whole block.
- Replaces "get out when the line turns against us" (14:21), which never went live.

## 1. The six rules (Brian, Dec 30 2026 14:05 to 17:23 AZ)
> "we need to make this simple 1. Price is inside one of your zones. 2. A 10-minute candle closes below the midline. 3. 10 min candle must be below 10 ema 4. must be going in direction of submicro count" (14:05) · "once price is taken. stop loss at 40 points of price taken" (14:05) · "Change all the rules that I just told you. Rewrite the entire script" (14:10)

| # | SHORT | LONG |
|---|---|---|
| 1 | The last 10-minute candle closed inside one of Brian's zones | same |
| 2 | It closed **below the midline** | above the midline |
| 3 | It closed **below the 10-minute 10 EMA** | above the 10 EMA |
| 4 | Engine 22's Submicro is going **down** | up |
| 5 | Stop = the price we got in at **+ 40 points** | − 40 points |
| 6 | **Written down only, blocks nothing yet:** enough indexes are **bearish**: 5 of 8 in stock hours, 3 of 5 at night | bullish |

The line is yellow and rules 1 to 4 are all true at a 10-minute close = the GO, at that close. Nothing else is needed to start it. A close exactly on the midline or the EMA is neither side.

**Rule 6, the indexes** (Brian 16:58: "i think u need to do the same same but maybe 5 out 8 because you are in yellow so all of them will not be linging up. it will give u more confirmation"; 17:06: "u only need 3 out 5 to go"; 17:23: "yes" to building it; **Dec 31 07:15: "index rule do not block trades yet"**)
- **It never stops a trade today.** Every record and every GO keeps whether the indexes agreed (yes, no or not known), so Brian can compare results later. Blocking is one setting in `config.js` (`indexRuleBlocks`), turned on only on his word.
- **Stock hours** (9:30 to 16:00 New York): ES, SPY, QQQ, IWM, DIA, NVDA, MDY and VIX in reverse. This is Engine 21's own 30-minute card.
- **Every other hour:** ES, NQ, YM, RTY, EMD, read with Engine 21's functions on 30-minute candles.
- An index without the latest finished candle does not count. Read failed = "not known". On a stock holiday the day set has no data.
- If blocking is turned on: new entries only, and "not known" also blocks. It would never end a GO or touch an open trade.
- From Strategy 2's sheet, not said by Brian for Strategy 1: the 30-minute candles and the stock-hours split.
- One place: `logic/strategy1/indexAlignment.js`.

**Not a rule here:** Strategy 2's "100 points above the low" for longs. Brian 17:19: "no do not do that for strategy 1 because most of the time at the bottom it will be yellow."

## 2. When Engine 3 stays out (Brian's earlier decisions, kept)
| Lock | Rule | Brian |
|---|---|---|
| Dead count | Engine 22's count is dead or cannot be read: no trade, either side. An open GO ends | Dec 7, Dec 21 13:15 |
| Wave 5 or wave C almost done | Submicro **wave 5 or wave C** touched its 1.0 box or higher, or is complete: no trade with it (C down = no new shorts, C up = no new longs). It ends when Engine 22 starts the next wave. An open trade is not touched. Against it: rule 4 already says no while the card still shows that wave | Wave 5: Dec 21 07:44, 14:17, 18:42. Wave C: Dec 31 07:51 ("yes please"), after asking at 07:25 if Engine 3 stops looking for shorts once Submicro and Micro bottom |
| Back and forth | The last three 10-minute closes switched sides of the midline each time. Over when two closes in a row hold one side, or a strong candle breaks out | Dec 18 11:27, Dec 21 12:37 |
| Fast 1-hour move | 10 one-hour closes in a row on one side of the 1-hour 10 EMA, gapping away from it: no trade against it until a 1-hour close on the other side | Dec 21 18:42 to 18:48 |
| After a closed trade | No call until price comes **within 10 points of the midline**, from either side. Then rules 1 to 4 again, either side. No time limit | Dec 22 09:36, changed Dec 30 17:59: "it needs to come within 10 points of midline" |
| Old data | 10-minute candles or zone missing or late: no trade | Dec 18 10:10 |

**Numbers in this table that are the Manager's guess for Brian's words, waiting for his number:** "strong candle" = body 60% of the candle, closing 15% of the zone past the midline. "Gapping away" = 20 points on average over the 10 closes.

## 3. How long a GO lasts
- 60 minutes from the 10-minute close it started on (Brian, Dec 18 10:11). One GO per setup: after 60 minutes the next one needs a new setup (a 10-minute close that breaks rule 1, 2 or 3, then all four true again).
- It ends sooner when a 10-minute close breaks rule 1, 2 or 3, when Submicro turns the other way, when the count is dead, when the line is no longer yellow, or when the trade closes.
- Submicro finished ("complete") or without a direction counts as going neither way: no GO. This is the careful reading of rule 4 and waits for Brian's word.
- A GO never changes an open trade. Engine 9 manages open trades.

## 4. The stop
- One place: `logic/strategy1/strategy1Stop.js`. 40 points from the real fill, set by Engine 8 at the fill. The planned stop shown before the fill is 40 points from the planned entry; Engine 3 shows 40 points from the GO price.
- 40.00 points is "40 or less" in the size rule, so every trade is 3 MES and risks $600 before costs.
- The zone no longer sets the stop. Engine 9's stop moves (breakeven at halfway, lock half of the best profit after P1) are unchanged.

## 5. What Engine 3 does not do
- It never picks its own zone (Engine 26 names it), never reads Engine 4, never sizes, never places an order.
- Engine 4 still has to confirm the volume and Engine 6 gives the final yes. Engine 6 also checks that the live price is inside the zone on the trade's side of the midline (`entryArea`).
- The AI bot watches only. It gets the same rules and may only answer with a side these rules allow.

## 6. Removed on Dec 30 2026
Next 5-minute candle confirms · closing past the previous candle's low / high · full-body candle for the GO · 10 points of room to the far edge · "only the side that won the midline" after a closed trade · who owns the zone as a GO end · stop 11 points past the zone · the bot's "holding outside the zone" call · the Active Move reading.

## 7. Code
| File (`services/core/logic/engine3/v8/`) | Job |
|---|---|
| `config.js` | every number |
| `rules.js` | rules 1 to 4 |
| `stayOut.js` | section 2 |
| `afterClose.js` | within 10 points of the midline after a closed trade |
| `decide.js` | puts them together: the GO, when it ends, the record |
| `runEngine3V8.js` | reads the live inputs |
| `v8Store.js` | the GO list on the server disk |
| `replay.js` | the same decision for backtests |
| `ai/` | the watching bot |
