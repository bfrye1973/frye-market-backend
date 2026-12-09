# How the ES Master gear works (for Gear Coach)

Source code:
- `services/core/routes/futuresMarketMeter.js`: the meter. `GET /api/v1/futures/market-meter?symbol=ES`.
- `services/core/logic/traderView/buildTraderView.js` `gearFromMasterScore`: the gear.

Checked against main on Dec 9 2026. If either file changes, re-read it.

## 1. Five timeframe "lights", each scored 0–100
Each light is computed from that timeframe's ES bars: `/api/v1/futures/ohlc`, the last 260 bars, minimum 60.

| Light | Weight in the master | Formula |
|---|---|---|
| 10m | **10%** | timing: EMA10 posture 35%, momentum 30% (EMA posture + SMI + EMA8/18 gap), squeeze expansion 12%, volume liquidity 10%, low volatility 8%, SMI bull/bear ±2 |
| 30m | **15%** | structure tiers (where price is vs EMA10/20/50) 48%, momentum 27%, squeeze 10%, liquidity 8%, volatility 7%, SMI ±3, plus an acceleration bonus up to +6 |
| 1H | **25%** | EMA10 posture 35%, momentum 25%, squeeze 10%, liquidity 10%, volatility 7%, a neutral 13%, SMI ±3 |
| 4H | **30%** | basic formula, marked "pending tune" |
| EOD | **20%** | basic formula, marked "pending tune" |

**Hard caps** stop a light reading bullish when price is under its moving averages:
- 10m below EMA10 and EMA20 → max 46 (38 if also below EMA50); between them → max 52; SMI bearish and below EMA10 → max 42.
- 1H below EMA10/20 but above EMA50 → max 48; below all three → max 38; between 10 and 20 → max 55; above 10/20 but below 50 → max 58; SMI bearish below EMA10 → 46 or 35.
- 30m has its own structure caps.
- 4H/EOD: below 10/20 but above EMA50 → max 58; below all three → max 45.

**Ingredients:**
- EMA 8/10/18/20/50
- SMI (Stochastic Momentum Index 12/5/5) and its signal line
- LuxAlgo PSI squeeze
- ATR % (volatility)
- EMA3/EMA12 volume ratio (liquidity)

Each light also shows a state: **bull** at 70+, **bear** under 45 (or under 50 when below EMA10/20), otherwise neutral.

## 2. The master score
**Master = weighted average of the five lights** (weights 10/15/25/30/20, renormalised if a light is missing).

## 3. The gear (from the master score)
| Master | Gear |
|---|---|
| < 50 | **R** (Reverse) |
| 50 – 61.99 | **N** (Neutral) |
| 62 – 68.99 | **1** |
| 69 – 75.99 | **2** |
| 76 – 82.99 | **3** |
| 83 – 89.99 | **4** |
| 90+ | **TURBO** |

## 4. What this means for timing entries and exits
- **The gear is slow by design.** 75% of the weight is 1H + 4H + EOD; the 10m light is only 10%. A gear shift usually comes **well after** a 10m turn. Gear Coach should study the **10m and 30m lights** (and their state changes and caps) as the fast timing signals. The gear is the backdrop.
- **4H and EOD are still "pending tune",** and they carry 50% of the weight. Treat conclusions that depend on them carefully.
- **Live vs rebuilt:** the live meter may include the bar that is still forming. A rebuild must use **completed bars as of the event time** and label itself REBUILT, so small differences from what the cockpit showed live are expected.
- **Questions to answer per trade:**
  - gear and master at entry and exit
  - each light's score and state at entry and exit
  - minutes since the last change of each light's state
  - minutes since the last gear shift
  - whether the 10m/30m lights turned before the entry, or before the trade gave back profit

## 5. Rules
Gear Coach records and proposes only. Changing the meter formula, the weights or the gear bands is the owner's decision.

## 6. Intraday gear (OWNER-LOCKED, Dec 9 2026)
- The master gear stays exactly as it is: it is the owner's trusted overall market read.
- A separate **intraday gear**, built from the 10m and 30m lights (optionally a little 1H), is the timing gauge.
- Gear Coach finds the best blend by testing; display only until the owner approves.
