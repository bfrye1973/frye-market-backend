# Engine 1 — zone-reading lessons from the owner

The Analyst reads this before every run. Append a new lesson whenever the owner corrects or approves a zone (date, zone, what the bot said, what the owner said, the lesson). Derived levels only — no bars.

Lesson 1 (orange zone 7245.75–7280.75; the picture bot later drew 7251–7289 mid 7270 and the owner adopted it: "better than mine"):
- Look LEFT for the midline: the dead center of ALL the price action in the area (sideways chop, a-b-c swings, retests), where candle bodies cross back and forth. Not the volume spot, not one sideways patch, not a box top/bottom.
- The same zone works from both sides: first a ceiling (price stalls under it, chops along the bottom edge), later a floor (retest holds), then price leaves fast to the next zone.
- Spikes and wicks poking past the edges (like a b-wave above or a c-wave below) do NOT move the edges or the midline.
- Look RIGHT (recent price action) for the width: where recent price turns above/below the midline. Build evenly, 35–40 wide.
- The trader's own zones can sit closer than 40 pts edge to edge when price action earns it; don't distort a zone to force spacing.

Lesson 2 (cyan zone 7336.5–7371.25 — bot proposed 7335.25–7373.25 mid 7354.25; trader: "perfect"):
- Confirmed method: midline = center of the repeated chops (Nov 17–18 and Nov 29–30 both centered ~7355); width = recent closed-candle turns (up at ~7333–7336, down at ~7372–7375).
- Wicks to 7316–7320 that poke past the bottom edge stay pokes; they do not widen the zone.

Lesson 3 (zone above the cyan — bot proposed 7390–7428 mid 7409; trader's old zone had its bottom near 7405):
- Real trade, Dec 4: long from the cyan midline 7355; price rallied, stalled ~7396–7398 just under 7400, and fell back. With the trader's old bottom edge at ~7405 the first target (bottom edge of the next zone) was never reached and the trade lost $550. The bot's bottom edge at 7390 would have filled P1, moved the stop up 50%, and won.
- So: the edge facing the trade must sit where recent price ACTUALLY turned (closed candles), never above it. An edge drawn a few points too far away makes the target unreachable.
- Round numbers: price stalled right under 7400 — a 100-level near an edge belongs inside the zone.

Lesson 4 (zone above 7390–7428 — bot proposed 7470–7510 mid 7490; trader: "perfect", preferred over his own 7490–7525.5):
- Confirmed: midline from where older price keeps returning (Jun–Jul 2026 chop/retests ~7480–7500, Nov 4 stall ~7490); width from recent closed-candle turns (down ~7468–7470, up ~7505–7510); 7500 inside the zone.
- Pokes just above a zone (wicks to 7436–7440) and a small chop sitting too close to an existing zone do not make a new zone.

Lesson 5 (zone above 7470–7510 — bot proposed 7557.5–7602.5 mid 7580; trader drew 7557.5–7612 independently):
- Bottom edge matched exactly. Only difference: the trader's top is 7612, the bot's 7602.5.
- The trader includes the turn just above the 100-level (the ~7612 high) in the zone instead of calling it a poke, so 7600 is not the edge itself. A major zone may run wider than 40 (here ~55) when the turns call for it.
- WHY (trader, Dec 5): price overshoots a 100-level to run the stops parked just past it (a liquidity raid), then turns. The raid must land INSIDE the zone so Engines 3 and 4 have room to read the price action (they also use a 15% buffer around each zone because zones are never perfect).
- RULE (trader, Dec 5): on every MAJOR zone that contains a 100-level, the 100 must sit at least 8 pts inside BOTH edges (e.g. 7600 inside → top ≥ 7608 and bottom ≤ 7592). If that makes the zone too big, move the far edge in (e.g. raise the bottom) so the top can sit around 7610, and recenter the midline in the middle.


Lesson 6 (7300, Dec 5): the zone below tops at 7289, so 7300 sat 11 pts outside any zone and the bot made it a WATCH line. Trader: "a mistake — not following the rule." Every 100-level belongs INSIDE a zone, at least 8 pts from both edges. Fix by shifting the nearest zone (here 7251–7289 → 7268–7308, midline 7288; Friday Dec 4 closed 7299.5 after a wick to 7278). Never leave a 100 between zones.

Lesson 7 (7000–7250, Dec 5): bot proposed 7186–7226 / 7082–7130 / 6988–7034. Trader: the two bottom ones "perfect" (7082–7130 mid 7106, 6988–7034 mid 7011 — 7100 and 7000 inside). 7186–7226 "looks off" and sits too close under 7268–7308; the trader kept his teal 7159.25–7205.75 (mid 7182.5). Lesson: when the zone above has just been raised, don't crowd it — keep the established zone below unless the chart clearly says otherwise.
Update Dec 6: once the zones above (7268–7308) and below (7082–7130) were final, the trader drew 7185.50–7226.75 (mid 7206.125) — essentially the bot's 7186–7226 — and called it "perfect". 7200 sits 14.5 inside. Lesson: judge a zone with its final neighbours in place; the bot's first read was right. Final (owner, Dec 6): moved up to 7188.75–7230.00 (mid 7209.375).

Lesson 8 (roll, Dec 13–15): the zones were shifted +63.75 for the March contract and price ignored the shifted lines; it kept reacting at the trader's original prices (7130, ~7100, 6988–7034). Never shift zones on a roll (rule 15). The zones = the trader's TradingView numbers.
Current owner zones (Dec 5 2026, PR #615) are the trained levels above; the pre-#615 file is saved in docs/engine1/zone-history/.

## Auto lessons (Learner)

Added automatically by the Learner when a miss repeats 3+ times (ENGINE1.md rule 14). Marked [AUTO, pending owner review] until Brian reviews them (daily or weekly); he keeps, rewords or removes each one. The Analyst applies them right away, but owner lessons above win any conflict.

Lesson A1 [AUTO 2026-12-08, pending owner review] — Zone 7186–7226 (mid 7206): price has never defended the midline; on every visit it held in the upper half with lows stopping 7209.5–7212.75. Treat the midline as UNCERTAIN (rule 4) and raise a rule-3 nudge suggestion for the owner; first reconcile the file with lesson 7's owner final 7188.75–7230.00 (mid 7209.375), which sits closer. Do not move it without the owner (rules 3 and 11). (evidence: Dec 7 fight 7217.0 err +11.0; Dec 8 overnight 7221.1 err +15.1; Dec 8 RTH 7222.0 err +16.0)

Lesson A2 [AUTO 2026-12-09, pending owner review] — Zone 7268–7308 (mid 7288): when price comes up from BELOW, the fight lands in the lower half (≈7270–7281, 7–18 under the midline) and the zone acts as a ceiling from its bottom edge; the midline was reached only once (Dec 9 open, high 7295.25, then 90 min of chop along the bottom edge). From above (Dec 7) it fought on the midline. Treat the midline as UNCERTAIN for approaches from below (rule 4) and raise a rule-3 nudge suggestion for the owner (same side ≥ 5 on 5 visits); rule 12 keeps the top at ≥ 7308 (7300 inside). Do not move it without the owner (rules 3 and 11). (evidence: Dec 8 errs −16.3 / −18.0 / −18.3; Dec 9 RTH −11.5, late −6.8; Dec 7 from above −1.5 / −3.4)

Lesson A3 [AUTO 2026-12-15, pending owner review] — The last RTH bar (20:50Z, 3:50 PM ET, market-on-close, ~5× normal volume) makes the day's deepest poke past the bottom edge of the zone price is in (18.75–43.25 pts), and price is back in that zone the next session. Do not treat a close-bar poke as a broken zone or a reason to widen or move an edge (rule 11 width = turns; leave the 20:50–21:00Z bars out of the turn count and note them separately); judge the zone again after the next open. (evidence: Dec 10 7082–7130 low 7044.25 at 20:50Z, 37.75 under, back in the zone Dec 11; Dec 11 7082–7130 18.75 under at 20:50Z, back in Dec 14; Dec 14 7082–7130 33 under at 20:50Z / 43.25 at 21:00Z, back in Dec 15 overnight; Dec 15 6988–7034 30.5 under at 20:50Z, closed 24 under — next session to check)

Lesson A4 [AUTO 2026-12-17, pending owner review] — When a zone holds a 100-level 6–11 pts off its midline (6988–7034: 7000 is 11 under 7011; 7082–7130: 7100 is 6 under 7106; 7186–7226: 7200 is 6 under 7206), the fight often lands ON the 100 (within ~3.5 pts), from either side, so the midline error equals the 100's offset. Report the 100 as a second fight price next to the midline (rule 8 already gives it a bonus) and keep the midline UNCERTAIN (rule 4) on those zones; where rule 3's count is met (7082–7130: −5.5 / −9.5 / −9.3 on Dec 10, 14, 15) raise a rule-3 nudge suggestion toward the 100 for the owner. Rule 12 still keeps the 100 ≥ 8 inside both edges. Do not move a midline without the owner (rules 3 and 11). Not universal — the Analyst reads both. (evidence: Dec 10 7082–7130 7100.5 and 7186–7226 CPI 7198.5; Dec 14 7082–7130 7096.5 from above; Dec 15 7082–7130 7096.7 from below; Dec 16 6988–7034 7002.0 twice from below; Dec 17 7186–7226 7199.1 from below. Counter-cases: Dec 11 / Dec 15 6988–7034 7015.5 / 7012.0; Dec 7–9 7186–7226 upper half 7216–7222; Dec 17 7082–7130 7112.8; 7268–7308 fights never at 7300.)

Lesson A5 [AUTO 2026-12-18, pending owner review] — When price runs through a gap toward the next zone, the run often ends 4–14 pts SHORT of that zone's facing edge (at or just outside the 15% buffer) and turns without entering. Do not count an untouched facing edge as reached, and report the stop-short distance next to each zone-to-zone edge (Grader/Analyst); do not move an edge for it (rule 11 width = turns inside the zone; rule 12 unchanged). Targets set at a facing edge are Coach's call, not Engine 1's. (evidence: Dec 4 high 7396–7398 vs 7405; Dec 10 low 7044.25, 10.25 above 7034; Dec 15 close drop stopped 13.5 above 6944; Dec 16 low 6948.75, 4.75 above 6944; Dec 18 high 7383.75, 6.25 under 7390. Counter-cases: Dec 17 close bar reached 7270, 2 inside 7268; Dec 11 turns 1.25–2.5 inside the edges of zones price was in.)

Lesson A6 [AUTO 2026-12-23, pending owner review] — Zone 7335.25–7373.25 (mid 7354.25): when price comes down from ABOVE, the wick turn lands at or near the midline (within 0.5 on Dec 21 and 23; 5.75 under on Dec 18) but the closed 10m closes hold 5–10 pts above it, so the fight scores +7.7 to +9.9 (upper half). Report the midline as the turn price and the upper half as the close fight; keep the midline UNCERTAIN (rule 4). Rule 3's count is met (3 visits, same side ≥ 5): raise a rule-3 nudge suggestion for the owner; do not move it without the owner (rules 3 and 11). (evidence: Dec 18 17:40–21:00Z +8.4, low 7348.5; Dec 21 01:00–01:50Z +7.7, low 7354.5; Dec 23 01:30–07:10Z +9.9, low 7353.75. Counter-cases: Dec 18 15:40Z pass-through −0.4; Dec 22 RTH from above +4.4, low 7344.25.)
