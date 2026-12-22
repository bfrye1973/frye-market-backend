# Engine index

One file per engine: purpose, files, status, locked decisions, open work. Write an engine's file the first time a session works on it.

| Engine | File | Status |
|---|---|---|
| Engine 18 — liquidity intelligence (Rithmic, flow reader, sweep detector, Liquidity Map) | [ENGINE18.md](./ENGINE18.md) | Active |
| Zone AI team — Zone Watcher (E18) + Zone Finder (E2) | [ZONE_AI_TEAM.md](./ZONE_AI_TEAM.md) | Started Dec 1 2026 |
| Engine 1 — owner-style zones: find, grade, tune (Manager: Claude Engine 1; Surveyor, Grader; zone registry) | [ENGINE1.md](./ENGINE1.md) | Started Dec 4 2026 (research) |
| Engine 2 — zone finder (`engine2-zone-finder`) | [ZONE_AI_TEAM.md](./ZONE_AI_TEAM.md) | Logic moved to Engine 1 Surveyor (Dec 4); Engine 18 keeps the worker plumbing + amber toggle |
| Engine 2C | — | file not yet written |
| Engine 3 — price action at the zones (Lead: Claude Engine 3; Zone Lab, Builder) | [ENGINE3.md](./ENGINE3.md) | Rebuild in progress (shadow) |
| Engine 4 — volume participation at the zones (Lead: Claude Engine 4; Volume Lab, Builder) | [ENGINE4.md](./ENGINE4.md) | v8 rebuild: shadow research |
| Engine 6 — final trade permission (Manager: Claude Engine 6, from Dec 18 2026; reviewer: ChatGPT Engine 6) | [ENGINE6.md](./ENGINE6.md) | v2 wiring behind ENGINE6_V2_LIVE_ENABLED (default OFF) |
| Engine 7 | [ENGINE7.md](ENGINE7.md) | Position sizing (RISK40). Manager: Claude Engine 7; reviewer: ChatGPT Engine 7 (#987) |
| Engine 9 — official trade-management plan + trade management (Manager: Claude Engine 9, from Dec 19 2026; co-builder/reviewer: ChatGPT Engine 9) | [ENGINE9.md](./ENGINE9.md) | Rule sheet draft (owner approval pending); v2 rebuild planned (#986) |
| Engine 10 — Trade Journal (scoreboard; PAPER/REAL totals, tracked trades) | [ENGINE10.md](./ENGINE10.md) | Active |
| Engine 11 (ES candles) | — | file not yet written |
| Engine 12 | — | file not yet written |
| Engine 13 | — | file not yet written |
| Engine 14 | — | file not yet written |
| Engine 15 | — | file not yet written |
| Engine 16 / 16D | — | file not yet written |
| Engine 17 | — | file not yet written |
| Engine 20 — Strategy 1 backtesting (Manager: Claude Engine 20, from Dec 20 2026) | [ENGINE20.md](./ENGINE20.md) | Harness built (#986) |
| Engine 21 — index alignment, display only (Manager: Claude Engine 21) | [ENGINE21.md](./ENGINE21.md) | v1 Dec 22 2026, not backtested |
| Engine 22 (Elliott wave authority) | [ENGINE22.md](./ENGINE22.md) | Active |
| Engine 23 | — | file not yet written |
| Engine 25 (Manager: Claude, from Dec 12 2026) | [ENGINE25.md](./ENGINE25.md) | Cards rewrite in progress (#805) |
| Engine 26 — location alarm (26A) + geometry (26B) | [ENGINE26.md](./ENGINE26.md) | 26A v3 PR open (flag off) |
| Engine 27 (strategy / probabilities) | — | file not yet written |
| Engine 28 — intelligence & continuity (Manager: Claude; 28A Pipeline Doctor, #412 verification) | [ENGINE28.md](./ENGINE28.md) | Active |
| Engine 29 — intraday ES market character (Manager: Claude Engine 29; reviewer: ChatGPT Engine 29; v2 rewrite #792) | [ENGINE29.md](./ENGINE29.md) | Step 0 baseline (Dec 11 2026) |
| Engine 29 developer (teammate; manager: Claude Engine 29 Manager) — card rebuild in shadow | `.claude/agents/engine29-developer.md` | Added Dec 12 2026 |
| Volume Turn add-on for Engine 4 (next to Engine 25; shadow; Manager: Claude Engine 29) | [VOLUME_TURN_ADDON.md](./VOLUME_TURN_ADDON.md) | Direction approved Dec 11 2026 |
| Engine 25 team (manager, cards developer, builder, reviewer) | `.claude/agents/engine25-*.md` | Dec 12 2026 |
| Engine 45 | — | file not yet written |

Names come from `services/core/logic/` and project docs; roles marked only where already documented.
