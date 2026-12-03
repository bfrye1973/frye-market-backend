# Engine 22 Wave Rulebook (Part B)

Source: "Engine 22 — AI Team & Wave Rulebook", Part B, December 2, 2026 (owner: Brian).
**Every bot reads this first. Every new owner rule is added here first, then to the code.**
Research only: Engine 22 never says buy or sell and never gives Engine 6 permission. Nothing goes live without Brian.

## 1. Authority

| Who | Decides |
|---|---|
| Brian (owner) | Every wave label and count change, every merge, setting, alert and cost. Nothing auto-confirms. |
| Navigator (Engine 22 lead) | Logs owner calls, writes assignments, gets reviews, asks to merge. Never changes a label alone. |
| Wave Analyst / scanner | Proposes only: "needs owner confirm". |

## 2. Core Elliott rules (never broken)
- W2 never goes beyond the start of W1.
- W3 is never the shortest of W1, W3, W5. If W3 is shorter than W1, W5 must be shorter than W3.
- W4 never closes into W1 territory (below the W1 high in an up move). A close there = count invalid or a diagonal.
- Zigzag: B stays inside A (never past the start of A). Flat: B may pass the start of A; expanded-flat B is normally 123.6–138.2% of A, up to 161.8%.
- Degrees nest: five waves of one degree make one wave of the next degree up (five Submicro waves = one Micro wave).

## 3. Every corrective leg subdivides (owner rule, Dec 2 2026)
Applies to every W2 and W4, at every degree, and to all three legs: A, B and C.

| Leg | Rule |
|---|---|
| Structure | Zigzag: A = 5 waves, B = a-b-c, C = 5 waves. Flat: A = a-b-c, B = a-b-c, C = 5 waves (owner also reads an inner a-b-c inside C). |
| Inside A | A bounce partway down A is A's inner b. A is not finished until its inner c (or wave 5) completes. |
| Inside B | A dip partway up B is B's inner b — not the start of C. B is not finished until its inner c completes. |
| Inside C | A sharp drop out of B, then a strong bounce back toward the B high, is C's inner b — not "correction over", not W3/W5 starting. C's inner b stays below the B high; while price is under B, C is still in progress. |
| Complete when | That leg's inner pattern is done. For the whole correction, C must also reach about 1.0 × A or more. |
| Always project | Inner c of the active leg = inner a × 1.0 / 1.272 / 1.618 from the inner b. Show where it clusters with the bigger-leg targets. |

**Lesson, Dec 2:** after W4 B 7438.25, the drop to 7393.00 (07:40 AZ) was C's inner a and the bounce to 7437.25 (10:50 AZ, below B) was inner b. Engine 22 wrongly leaned "W4 done, W5 up". That mistake is the reason for this rule.

In the code (A18): `services/core/logic/engine22/legs/buildCorrectionInnerLegsV1.js` publishes `legs.{A,B,C}.inner` on the W2/W4 card and blocks any "leg complete" / "W2/W4 complete" proposal until the rule is met. Method: `WAVE_READ_PLAYBOOK.md`, "Inner legs (A18)".

## 4. One Fibonacci method

| Map | How it is measured | Ratios |
|---|---|---|
| W2 retracement (locked once W2 ends) | W1 high back toward the W1 origin | 0.236 · 0.382 · 0.5 · 0.618 · 0.786 |
| W3 extension (provisional) | W2 low + W1 length × ratio | 0.382 · 0.5 · 0.618 · 1.0 · 1.272 · 1.618 · 2.0 |
| W4 retracement | W3 high back toward the W3 start | 0.236 · 0.382 (primary), 0.5 (secondary); nothing past the W1 high |
| C targets | B ± A length × ratio | 1.0 · 1.272 · 1.618 · 2.0 |
| Inner c | Inner b ± inner a length × ratio | 1.0 · 1.272 · 1.618 |

- Same ratios at every degree. Round every level to 0.25: `round(value / 0.25) × 0.25`.
- Fast degrees: Submicro primary 0.236 / 0.382 / 0.5; Micro primary 0.382 / 0.5 / 0.618.
- A level turns green (TOUCHED) only when a closed bar reaches it; levels already passed during W2 stay green.

## 5. Data and timing
- Pivots use wick extremes at every degree.
- Touches, kill rules and transitions use closed 10-minute bars only. No lookahead.
- Point in time: a new count shows only from its publish time; Replay of earlier times never changes.
- Contract roll ESZ6 → ESH7 (Dec 11–18): anchors carry their contract; never mix contracts without an adjustment.

## 6. Kill rules and transitions
- Every live count has an armed kill rule (a 10-minute close past a level) and a pre-set alternate.
- When a kill rule fires, the card shows "ALTERNATE PROPOSED, needs owner confirm"; Brian confirms or rejects. Nothing auto-confirms.
- A W3-end or W4-end proposal is never made until the leg's inner pattern is complete (section 3).
- Pushover alerts stay off until Brian turns them on in Render.

## 7. Confluence rule (owner, Dec 1 2026)
When a wave Fib level sits within 3.00 points of an active Engine 26 zone midline, and price comes within 3.00 points of that cluster, flag HIGH CONFLUENCE: the wave is likely to finish near there. Logged every time so the Scorer can measure the hit rate. Not a probability until calibrated. Example: Submicro W3 0.618 at 7430.75 vs zone midline 7432.75; W3 topped at 7428.25.

## 8. Current count (Dec 2, 2026 close)

| Degree | Count | Key levels |
|---|---|---|
| Micro | W3 up from W2 6982.75 (W1 6899 → 7314.25) | Invalid below 6982.75 |
| Submicro | W4 expanded flat, C down in progress. W3 high 7428.25; A 7428.25 → 7380.50; B 7438.25 (owner chart up to 7445.50) | C targets 7390.50 / 7377.50 / 7361.00 / 7342.75; inner c 7392.00 / 7379.75 / 7364.00. Hard floor 7340.50. Flat invalid above 7457.75. |

## 9. Records
- Master Google Sheet History tabs are append-only; every owner call gets a row.
- Repo: `docs/engine22/WAVE_RULES.md` (this rulebook), `OWNER_DECISIONS.md`, `STATE.md`, `WAVE_READ_PLAYBOOK.md`.
- No secrets, account data or raw market data on GitHub.
