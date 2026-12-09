# Engine 28: GO limit backup replay (owner Dec 8 2026)

Research only. Nothing in the app imports these files; no order, flag or env change; no network.

Replays saved Replay checks through the live code of the GO limit backup PR: the Engine 3 v7 stable GO step
(`stableGo.js`, #696), the Engine 6 GO limit read (`logic/engine28GoLimit/engine6GoLimit.js`) and the Engine 8
working order (`logic/engine28GoLimit/workingOrder.js`). Each fill is managed with the live Strategy 1 rules
(copied from the #697 harness): 0.25% stop beyond the far edge, P1 near edge of the next owner zone (80% rule
above 80 pts), halfway-to-P1 breakeven, 50% lock after P1, P2/P3 at the target-zone midline.

- `goLimitReplay.core.js`: the walk (pure).
- `runGoLimitReplay.mjs --checks DIR --raw DIR [--from --to --out FILE]`: needs the compact check records
  from `scripts/research/engine28BufferStop/fetchChecks.mjs` (#697) and `arch_{1m,5m,10m}.json` from
  `GET /api/v1/es-bar-archive?tf=&from=&to=`. Owner zones from the git history of the zones file (read only).
- `goLimitReplay.test.js`: synthetic only (`node --test scripts/research/engine28GoLimit/goLimitReplay.test.js`).

Rebuilt, not recorded: the GO (the `go` record exists only from Dec 8 16:59 AZ) is rebuilt from the recorded
per-minute v7 call and entry OK; no Engine 22 kill end (not in the compact records); buffer 20% throughout;
Engine 4 = recorded v8 side; MARKET entries = recorded live-gate approvals. Never commit bars, snapshots or journals.
