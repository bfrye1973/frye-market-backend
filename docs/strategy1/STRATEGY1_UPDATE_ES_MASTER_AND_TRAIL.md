# Strategy 1 update: ES Master entries + trailing stop (OWNER-LOCKED Dec 26 2026, 17:37 AZ)

**Owner:** Brian. "Lock this down and write me a game plan for this new strategy. We're pretty much just updating Strategy 1 on the zone to zone strategy."
**Status:** rules locked; **not coded**. Nothing goes live until Engine 20 has backtested it and Brian says go.
**Unchanged:** zones, Engines 3 / 4 / 6 at the zone, the 0.25% stop, P1 / P2 / P3 targets, the 40-pt size rule, one trade at a time.

## 1. Two ways into a trade
**A. Zone trade (unchanged).** Price at a zone (Engine 26) → Engine 3 GO → Engine 4 volume on the same side → Engine 6 allows.

**B. ES Master trade (new).** On the ES Master line (20 EMA coloured by ES Master; bands red < 50, yellow 50 to under 60, green 60+, Brian Dec 26):
- the line **turns green** (the 10m ES Master reading goes from under 60 to 60+) → **LONG**;
- the line **turns red** (from 50+ to under 50) → **SHORT**.
- **Entry:** market at the close of the 10m bar where the colour changes. Point in time: only completed readings.
- **Size:** the same 40-pt rule, from the real fill (≤ 40 pts risk → 3 contracts, > 40 → 1 contract, P1 only).

## 2. Targets (both trade types)
- **P1 (contract 1):** the next zone's near edge (80% of the way if the midline gap is > 80 pts). **Always taken.**
- **P2 / P3 (contracts 2 and 3):** the next zone's midline, **unless price is running hard** (section 3).

## 3. Running hard → ride with a trailing stop (option C)
**Running hard** (checked when P2 is reached), LONG; mirror for SHORT:
- the last 30m candle closed **above the 30m 20 EMA**, and
- ES Master is **green (60+)**. For SHORT: below the 30m 20 EMA and **red (under 50)**.

**If running hard:** don't take P2 / P3. Contracts 2 and 3 ride with the **profit-lock trail**:

| Best open profit since entry | Stop locks |
|---|---|
| after P1 | 50% (today's rule) |
| ≥ +40 pts | 60% |
| ≥ +80 pts | 70% |

- The stop only ever tightens. It's checked on completed 1m bars and works from the next bar (same as Engine 9 today).
- **If not running hard:** take P2 / P3 at the midline, as now.
- Start values: Engine 20 tests 40 / 80 and 60% / 70% before any change.

## 4. Before P1 (both trade types, unchanged)
Stop 0.25% beyond the far edge of the entry zone. Breakeven once price is halfway to P1.

## 5. OPEN: Brian to decide (recommendations shown)
1. **Both fire against each other** (e.g. the line turns green while Engine 3 says SHORT at a zone).
   **Recommendation:** stand aside (no trade) when they disagree. When a trade is open, nothing new: one trade at a time.
2. **Stop for an ES Master trade that fires away from a zone.**
   **Recommendation:** 0.25% beyond the far edge of the nearest zone **behind** price (below for a long, above for a short). If that's > 40 pts, the 40-pt rule makes it 1 contract.
3. **Chop guard:** the line can flip green ↔ yellow several times in a sideways market (Dec 17 02:00–07:30 went 53–67).
   **Recommendation:** test with and without "one ES Master trade per colour change; a new one needs the line to go back to yellow / red first".

## 6. Game plan
| Step | Who | What | Done when |
|---|---|---|---|
| 1 | Brian | Answer the 3 OPEN items | Rule sheet final |
| 2 | Atlas (Engine 28) | Brief Engines 7, 8, 9, 20 and the Engine 6 / Engine 3 managers; one rule sheet in the repo | Each manager says "understood" |
| 3 | Engine 20 | Pass Gates 0–4 of the backtest game plan (harness proven on real trades) | Atlas + Sentinel sign off |
| 4 | Engine 20 | Backtest Oct 23 – Dec 26: (a) zone trades only, today's exits; (b) zone trades + trail; (c) ES Master trades only + trail; (d) both together + trail; (e) trail C vs A-plus-lock (30m 20 EMA − 2 pts, or the lock, whichever is tighter) | One results sheet: trades, win %, points, $, profit factor, max drawdown, biggest give-back, chart pictures of the best / worst / blocked |
| 5 | Brian | Pick the version (or none) | Decision written here |
| 6 | Engine 9 manager | Build the trail (management only), shadow next to today's exits | Shadow matches the backtest on live trades |
| 7 | Engine 6 / new ES Master trigger owner | Build the ES Master entry (needs an owner: the ES Master meter has none today) | Shadow for ≥ 1 week |
| 8 | Brian | Switch on PAPER; Ironbeam later, on his word | — |

## 7. Notes
- ES Master history: 10m readings since Jun 23 (`/api/v1/futures/es-master-history`), the same formula as the live meter.
- No ES Master direction rule existed on the zone trade before. This adds a **second entry**, not a filter on the zone trade.
- Dec 18 evidence (`claude/RANGE_TRACKING_TEST_2026-12-17.md`): ES Master yellow alone did not separate chop from trend. That's why the chop guard is tested.
