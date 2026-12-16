# Engine 29 Chart Reader — owner-labeled examples

How Brian reads what ES is doing right now, in his words. Added only when the owner labels a case (the Engine 29 Chart Coach
keeps this file). Sanitized summaries in words with prices and times (Arizona, UTC-7); no pictures and no raw bars in the repo.
Pictures, when needed, are regenerated from Engine 3's picture module (`/api/v1/engine3/picture/at?at=...`) on the server.

| # | Date / time (AZ) | What the cards said | What Brian sees | Right read |
|---|---|---|---|---|
| 1 | Dec 15 2026, ~07:00 | 1H Bigger Picture: **BUYERS** (old card, from small 1h swings) | A bounce inside a downtrend, not buyers in control: the big 1h swings made **lower highs 7,197.75 → 7,194.25** and price was still under 7,194.25 | 1H = bounce in a downtrend (MIXED). `agreeWithCards.oneHour` = **NO** while a card says BUYERS here. Fixed in code by #887 (big swings) |
| 2 | Dec 15 2026, session (exact window to be confirmed by the owner) | ES Active Move: green **UP 33.5** | Price was boxed sideways between **7,080 and 7,125** and had already given back about half of the move — a move that is not running any more | trend **RANGING**, range 7,080–7,125, move **FADING** (half given back). `agreeWithCards.activeMove` = **NO** |
| 3 | Dec 15 21:00 → Dec 16 07:00 (overnight) | ES Active Move: green **UP MOVE 82.75** (from 6,935 at 18:00 Dec 15). Live 10m: **IMPULSE (with the move)** for a ~10-point wiggle | ES moved sideways in a box of about **6,990–7,015** for ten hours; no new high for the move, a 10-point wiggle inside the box is not an impulse | trend **RANGING**, range `{high 7015, low 6990, since "21:00"}`, move **TIRING** (no new best). `agreeWithCards.activeMove` = **NO**, `live10m` = **NO**. Change my mind: a 10m close outside 6,990–7,015 |

Rule of thumb from these cases (owner's words, Dec 15–16): **a sideways box is not a trend**, even when a card still shows a move.

## #4 — Dec 16 2026, about 09:30–10:25 AZ: price holding at 7,000 (owner, 10:26 AZ)
After the drop to about 6,955 price came back to 7,000 and sat there, chopping roughly 6,988–7,011 around the round number.
Owner: "when price gets near the 100's like 7000, 7100, 7200 price hangs around a little and those are hard zones to break …
it should be saying price is near 7000 holding." Correct read: RANGING around 7,000, `roundNumber: {level: 7000, read: TESTING or
HOLDING_ABOVE}`, and lastHour names 7,000 as the level price is holding at.
Owner, 10:31 AZ: "it should be saying price is around 7000 trying to break but by the last 6 10 min candles price keeps getting
rejected hard around 7005." Engine 18 at the time: 7,000 ceiling line swept & held (defended, swept 7x); 6,988 floor line swept & held, under
test; 6,968.25 floor line broken earlier (swept 5x). Correct read adds: rejected near 7,000–7,008 on every 10m candle since 09:50;
`roundNumber: {level: 7000, read: REJECTED}`.
