# Engine 25 — state (manager keeps this current)

Updated: 2026-12-14 (Engine 25 Builder, Volume Turn v2)

| Item | Who | Status | Waits on |
|---|---|---|---|
| Volume Turn add-on (shadow) — #801 / PR #802 | engine25-builder | Superseded by the v2 PR below (do not merge #802) | Manager closes #802 |
| Volume Turn add-on on cards v2 + owner sequence live (shadow) + routes + preview | engine25-builder | Backend PR (branch `engine25-volume-turn-v2-20261214`) + frontend preview PR `/engine25-volume-turn-preview` | Manager + Sentinel review; owner: look at the preview, merge both (not while price is at a zone) |
| Cards v2 10m + 1h (shadow) — #805 / PR #803 | engine25-cards-developer (built by manager so far) | Round 2 fixes at `1bc5860`, CI green, 44 tests | ChatGPT teammate review; owner: private repo + token, merge, enable (1h OK given 12-12) |
| Cards audit 10m + 1h — PR #804 | manager | Done (docs) | Owner merge |
| Session phases for ES hours (extended / overnight / closed) | engine25-cards-developer | Design on #805 | Teammate AGREE; check Massive overnight candles after Sun 9 PM ET |
| Scoring: owner's "1h weakens, then 10m burst" sequence + THIN rule — #814 | engine25-cards-developer | PR #815 (stacked on #803), 60 tests; manager answers + reviewer CHANGES (one credit per event, burst events, wrong order, window filter) applied | Reviewer re-check |
| Cards v2 switch-ready (drop-in for v1, OFF) — #826 | engine25-cards-developer | PR open: compat cards + colors in the shadow job, `INDEX_CARDS_SOURCE` switch with v1 fallback, `/live/index-cards-status`; Python + JS tests | Manager review; owner: merge, `INDEX_CARDS_V2_READ_TOKEN`, then `INDEX_CARDS_SOURCE=v2` when he wants |
| Cards v2 dashboard preview (two bars, VOL + H/L) — #837 | engine25-cards-developer | Backend PR: read-only `GET /live/index-cards-v2/10m` and `/1h` (v2 file whatever `INDEX_CARDS_SOURCE`, `{ok:false, reason}` otherwise), 7 new tests; frontend PR: `/engine25-cards-v2-preview` page (live panel untouched) | Manager review; owner: look at the preview, merge both (needs `INDEX_CARDS_V2_READ_TOKEN` on Render to show real cards) |
| Baseline from flat files (fewer calls) | engine25-cards-developer | To do | — |
| Live v1 fixes (0/0 → unavailable, weekend skip, one run per candle, 1h names) | engine25-cards-developer | To do | Owner preview + OK per fix |
| 4h + EOD audit | manager | After 10m + 1h are done (owner 12-12) | — |
| Full Engine 25 rebuild | manager + owner | After cards | — |
