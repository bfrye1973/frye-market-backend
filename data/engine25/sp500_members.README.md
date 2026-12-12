# S&P 500 members (Engine 25 10m cards v2 "ES stocks" view)

- Source: public dataset github.com/datasets/s-and-p-500-companies (`data/constituents.csv`), commit dated 2026-12-07.
- 503 tickers (some companies have two share classes). Membership list only — no prices or volume.
- 14 members are not in the 5,470-stock sector universe (`data/sectors/*.csv`); v2 fetches them for the ES view only, so the "all" view keeps v1's exact universe.
- Refresh by hand when the index changes (quarterly rebalance or a one-off add/drop).
