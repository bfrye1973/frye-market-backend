# Atlas: point-by-point check of the two Engine 3 reviews of the combined rule sheet (Dec 27 2026)

**Owner-locked Dec 27 2026 18:42 ("lock this down so u dont forget").** Every item below must be handled in rule sheet v4 or in the replay before any code. Same content as the project doc `claude/ATLAS_CHECK_OF_ENGINE3_REVIEWS_2026-12-27.md`.

Owner asked (18:03): go through both Engine 3 reviews slowly; check each claim. Each line: claim → what I checked → result.

## Engine 3 Lead (old teammate)
| # | Claim | Checked | Result |
|---|---|---|---|
| 1 | Rule 6 should use `entryOk`, a GO can be active while entry is blocked | `logic/engine3/v8/decide.js` line 469: `entryOk = call !== "WAIT" && cg.allowed[call] && !negotiating` | **Confirmed** (fixed in v3) |
| 2 | Rule 26 blocked flips too | Read the v2 sheet | **Confirmed** (fixed in v3) |
| 3 | Rules 16 and 24 clash on stop timing | Read the v2 sheet | **Confirmed** (fixed in v3) |
| 4 | Rule 3 and Engine 3's midline read can disagree; both must agree | Engine 3 docs/decide.js: midline on 10m take + hold | **Confirmed** (said in v3 rule 8) |
| 5 | ES Master history is a rebuild; Dec 16 6:00 AM live 28.05 vs rebuilt 42.94 | History API: 05:50 = 42.94, 06:00 = 42.82 | Rebuilt value **confirmed**; live value **can't be checked** — live readings are not stored |
| — | Runner gave back −35.25 after +115 (Q8 matters) | one_move.py output | **Confirmed** |

## Engine 3 Manager (new)
| # | Claim | Checked | Result |
|---|---|---|---|
| 1 | Direct green↔red inside one 30m candle: 4–5 times Nov 13–Dec 27, at most one to red; yellow allowed + right side of the 10 EMA: 26 | Rebuilt the buffered line, every 30m close Nov 13–Dec 27, both time-stamp readings | **Confirmed exactly**: 4 (end-stamp) / 5 (start-stamp), 1 to red; 26 (12 to red) |
| 2 | Chop guard locked 12:35 is missing | Dec 26–27 update doc section 1D; v2 sheet Q12 "none" | **Confirmed** — dropped without telling Brian |
| 3 | 20-minute hold result missing (PF 1.40→1.82, drawdown 570→158) | Stop study doc | **Confirmed** (tested on the earlier ES-Master-only rules, not on the combined sheet) |
| 4 | No exits for 1 or 2 contracts | v2 rules 19–20 | **Confirmed** |
| 5 | Candle times named two ways; Part 11 "7:30 close arms" after a 7:40 stop | Data: the "Dec 16 5:00 PM close 7,043" candle closes 5:30; Part 11 table | **Confirmed** (the 8:00 close still arms, so the trade itself stands) |
| 6 | No protection before "running" | v2 rule 21 | **Confirmed** (Nov 26 long: +59 pts, never "running" at 0.497%, ended −38.25 × 3) |
| 7 | 12 of 13 GOs Dec 21–24 alive at a 30m close; 2 pass colour + 10 EMA + in zone + midline side (Dec 21 07:30 long 7,412.50; Dec 24 08:30 long 7,491.75); mostly blocked by colour | `/api/v1/engine3/v8/day` Dec 21–24 | **Confirmed**: 17 GO records (13 once repeats are merged), 12 alive at a 30m close, the same 2 pass; Dec 21 long is a −100.50 loss in the replay |
| 8 | New Engine 3's only PAPER trade (Dec 21 21:20 short 7,408.25) would be blocked: line yellow | History: 21:10 = 59.00 (green), 21:20 = 56.40 → yellow | **Confirmed** |
| 9 | Engine 4: must its confirmation stand at the 30m close? | `engine4V8Config.js`: confirmation holds up to 60 min from the last same-side bar | Real gap — the sheet must say |
| 10 | Engine 3's GO uses the 10m 10 EMA; the sheet uses the 30m | `decide.js` lines 8, 18, 113 | **Confirmed** — name the timeframe every time |
| 11 | Chart label "WIN −$7" is a loss | `esMasterStrategyModel.js`: WIN/LOSS uses points before costs, the $ is after costs | **Confirmed bug** — to fix |
| 12 | First example risks 40.25 pts → 1 contract under today's rule | 7,521 − 7,480.75 = 40.25 | **Confirmed** |
| — | (to Brian) "four big winners made about $6,900" | Chart at 18:05: top 4 net = $3,664 + $2,338 + $2,325 + $2,252 = $10,579 | **Does not match** (likely an earlier chart version) |

## Two cautions on their suggestions
- The 20-minute hold was measured on the earlier ES-Master-only rules, not on the combined sheet.
- The chop guard as locked at 12:35 blocked two big winners in Atlas's Dec 27 check; the replay shows with and without it.

## To do in v4 (from this check)
1. Chop guard back in as locked (2 flips in 3 h, price agrees, 20 pts room, 2 losses a day) — replay with and without.
2. Flip counting: yellow in between allowed (Q6), with the 20-minute hold as an option.
3. Exits for 1 and 2 contracts.
4. Protection before "running" (owner to choose).
5. One naming rule for candle times: the close time, everywhere; fix Part 11.
6. Engine 4 timing at the 30m close.
7. Name the EMA timeframe every time (Engine 3: 10m 10 EMA; strategy: 30m 10 EMA).
8. Fix the chart label (WIN/LOSS judged the same way as the $ shown).
9. Line colours now yellow 45–63 with the buffer (owner 18:28; Frye-Dashboard #390).
