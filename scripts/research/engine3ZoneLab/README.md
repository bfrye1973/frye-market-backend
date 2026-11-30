# Engine 3 Zone Lab — A1 baseline scorecard (research only)

Issue #458 (umbrella #446). Scores **live Engine 3 (v5)** on every visit to the owner's negotiated zones, so the shadow rebuild can be measured against the same yardstick. **Read-only.** No engine, threshold, order or live-behavior change.

## Files
- `zoneLab.core.js`: pure scoring functions (no network). Reuses `scorePhaseA` from `../phaseA/phaseAHarness.core.js` (PR #390, copied byte-for-byte) for R.
- `browserRun.js`: pulls compact rows from Replay in the browser pane (1 request at a time, 30 s back-off on 502), loads the scorer from GitHub at an exact SHA, and builds the bars.
- `runZoneLab.mjs`: Node runner for rows and bars you already hold locally.
- `zoneLab.test.js`: unit tests, **synthetic fixtures only**. Run `node --test scripts/research/engine3ZoneLab/zoneLab.test.js`.

## What is measured
| Item | Definition |
|---|---|
| Zone visit (episode) | The first completed bar touching the authorized Engine 26 zone (as of bar close) until price stays fully outside for 10 min (exit time = first outside bar), the authorized zone changes, or a session gap of more than 30 min. Zone lines are frozen at entry. |
| Engine 3 call | A fresh canonical transition into LONG or SHORT vs. the previous snapshot (same rule as `scorePhaseA`). Held directions are not new calls. |
| Place in zone | Top half / **midline band (midline ± 15% of width)** / bottom half / above or below the zone, with distance in points and % of width. |
| Direction right | Close of the last completed bar at +10 / +30 / +60 min vs. the call price. |
| MFE / MAE | Best and worst move in points over the 60 min after the call. |
| R | `scorePhaseA`: stop 0.25 beyond the far zone edge, target = nearest edge of the next zone seen in Replay else 2R, first touch, 288-bar horizon, no fees. |
| Flip-flop | A direction change between consecutive calls inside one visit. |
| Late call | Price already outside the zone at the call. |
| Missed A++ (LONG) | After price was in the top half (or entered from above), a bar's low touches the midline band; no completed close below the band for 15 min; price reaches the zone top within 60 min; and Engine 3 made no LONG call from less than 5 min before the touch until the top was reached and was not already LONG. SHORT is the mirror (short-side A++ is still an open owner decision). |
| Near-zone tolerance | Per 10 / 15 / 20% of width, approach side only: (a) near misses (price comes within the band, moving toward the zone, without touching). "Reacted" = moved 25% of width away within 60 min without entering. (b) Engine 3 calls made outside the zone but inside the band, split into CHASE (same-side exit within 60 min, direction away from the zone), APPROACH_REACTION and INTO_ZONE. |
| Return rate | After each confirmed exit, did price touch the same zone lines again within 60 min / 4 h / 24 h? "Real departure" = traveled at least 15% of width beyond the edge. Windows that run past the data end are excluded (censored). |

All windows and percentages are **research parameters, not owner-approved rules** (`ZONE_LAB_CONFIG`).

## No lookahead
The zone and Engine 3 state at time T come from the latest snapshot at or before T. Future prices are used only to score outcomes. Note: `scorePhaseA` (unchanged) looks up the zone up to 3 min after a call and picks targets from all zones seen in the window; the owner zones are static, so this is a scoring convention, not an engine input.

## Data and provenance
- Replay engine states: as-of, **VERIFIED** (Engine 12 Replay, ~14-day retention).
- Bars: `/api/v1/futures/ohlc`, **RETROSPECTIVE** (arrival, finality and contract UNKNOWN). 5m where the route still has them (~7 days), 10m before that.
- **Never commit** snapshots, rows, bars or per-call price tapes (licensed data; public repo). Only aggregate summaries are posted on the issue.
- Shadow vs. live: rows carry `shadow`. Until Builder's shadow Engine 3 writes to Replay, the scorecard reports `NO_SHADOW_ENGINE3_IN_REPLAY`.
