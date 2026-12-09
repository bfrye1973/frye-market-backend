# GO limit backup — replay Dec 4–8 2026 (owner Dec 8, 17:18 AZ)

Research only. Flag `ENGINE6_GO_LIMIT_BACKUP_ENABLED` stays OFF. Scripts: `scripts/research/engine28GoLimit/`.

## What was replayed
2,728 saved Replay checks (Dec 4, 6, 7, 8 AZ; Dec 5 is Saturday) through the live code of this PR: Engine 3 v7
stable GO step (#696), the Engine 6 GO limit read and the Engine 8 working order. Fills managed with the live
Strategy 1 rules (0.25% stop, live P1, halfway breakeven, 50% lock, P2). 3 MES, MES $5/pt.

**Engine 4:** the new "two bars to start, two to end" rule (#703) is not merged, so this replay uses Engine 4
v8 **as recorded live**.

**Rebuilt, not recorded:** the `go` record exists only from Dec 8 16:59 AZ, so each GO is rebuilt from the
recorded per-minute v7 call + entry OK (the live OFF-mode entry checks, which are stricter than P14). That
gives 19 GOs, against 69 in the #696 replay that re-ran v7 itself. Engine 22 kill ends are not in the compact
records (GOs end on a held 10m break, an opposite call or the 60-min limit). Buffer 20% throughout. MARKET
entries are the recorded live-gate approvals. The Engine 26 candidate / target checks that Engine 6 keeps are
not replayed (upper bound).

## Result
| Limits placed | Filled | Cancelled | Still working at end | False fills | Closed: win / breakeven / loss | Net pts (3 MES) | Net $ (3 MES) |
|---|---|---|---|---|---|---|---|
| 4 | 3 | 1 | 0 | 0 | 1 / 2 / 0 | 66 | $330 |

Cancel reasons: GO time limit 1. "False fill" = filled, then the protective stop hit before P1 (#648 meaning).

| GO side | Placed (AZ) | Limit | Stop | P1 | Status | Fill (AZ) | Result |
|---|---|---|---|---|---|---|---|
| SHORT | 12-04 10:38 | 7317.5 | 7382.75 | 7228.25 | filled | 12-04 10:42 | 0 (halfway breakeven) |
| LONG | 12-07 19:09 | 7234 | 7168 | 7261 | filled | 12-07 19:13 | +66 pts / +$330 (P1, then 50% lock) |
| SHORT | 12-08 03:06 | 7260 | 7326.5 | 7233 | cancelled: TIME_LIMIT_NO_FILL | - | - |
| SHORT | 12-08 06:03 | 7260 | 7326.5 | 7233 | filled | 12-08 06:05 | 0 (halfway breakeven) |

Of 19 GOs, 4 went beyond their entry area in their favour and each got a limit. Blockers seen on some
minutes of those GOs (none stopped a limit for good): pullback volume RISING 3, open trade 4, one-per-visit 3.
No GO went BEYOND_AGAINST. One recorded MARKET approval (Dec 4 02:02 LONG) traded in the same walk.

## Reading it
Four cases is a tiny sample: descriptive, not a probability. No false fill; the two breakevens show the stop is
wide for a limit entry (65+ pts on the Dec 4 / Dec 8 shorts), which is the open #645 stop question (midline − 3
vs the live 0.25% stop) and the buffer half-stop shadow (What-If `BUFFER_HALFSTOP`).
