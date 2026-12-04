# Engine 1 Surveyor — Zone Finder v1 (issue #598): research only, SHADOW only

Proposes owner-style zones the way `docs/engines/ENGINE1.md` describes them. It never writes the owner zones
file (`services/core/data/es-smz-manual-zones.txt`) or the registry, never touches the LIVE chart, and uses no
buy/sell wording.

| File | Purpose |
|---|---|
| `surveyor.core.js` | Pure core: profile, TIME nodes, REJECTION clusters, owner spacing + air pockets, ±150 scope, registry matching, look-left recurrence, price-basis tagging, walk-forward ids, owner note |
| `runSurveyor.mjs` | Shadow run on local bar files; writes outside the repo |
| `surveyor.test.js` | Unit tests, synthetic fixtures only |

```
node scripts/research/engine1Surveyor/runSurveyor.mjs --bars /path/es_1h.json --from 2026-11-13 \
  --left /path/es_4h.json --left-tf 14400 --basis ESZ6 --out /path/outside/repo
```
Bars = `[{time (unix s, bar start), open, high, low, close, volume}]`. Licensed data: keep bars and outputs out of the repo.

## Method (v1 starting values; change only with the Engine 1 Manager + owner)
- **Profile:** 1-pt bins; each 1h bar's volume and time (1 per bar) spread evenly over its range; 7-pt smoothing;
  profile = 0.5·volume + 0.5·time, each normalized to its max.
- **TIME node:** profile peak (max within ±20 pts, ≥ 0.25 of the biggest peak). Edges: walk out while the profile
  stays ≥ 0.55 of the peak and is not rising. **Midline** = argmax of 0.5·profile + 0.5·body-crossings inside the
  node core (profile ≥ 0.8 of the peak). Pure-volume peak and most-body-crossed price are kept as evidence.
- **REJECTION:** big wick = ≥ max(15, 0.66 × median bar range) and ≥ 30% of the bar range. Same-side wicks whose
  extremes are within 40 pts of the nearest cluster median and within 6 days. Needs ≥ 3 wicks on ≥ 2 days, then a
  close ≥ 50 pts beyond the body cluster within 8 bars. Edges = median wick extreme to median body edge.
  **Midline** = centre of the price band covered by the most wick spans ("where the wicks stall").
- **Spacing:** < 40 merge (TIME beats REJECTION; the rejection is kept as evidence); 40–60 `TIGHT_NEEDS_HEAVY_ACTION`;
  60–85 `NORMAL`; > 85 `AIR_POCKET` if the gap volume (edge to edge, trimmed 3 pts each side for smoothing) is
  < 0.30 of the biggest peak, else `MISSING_ZONE`. Within 0.05 of 0.30 = `borderline`.
- **Scope:** ±150 pts of the last close; extended 150 pts past the outermost zone when it is within one spacing
  (81 pts) of the window edge. Beyond the history's high/low the note says there is no history.
- **Registry match** (`docs/engine1/ZONE_REGISTRY.md`): MATCH = midline ≤ 10 and overlap ≥ 50% of the smaller zone
  (`matchedStableId`); BORDERLINE = 10–20 / 30–50% (owner decides, `matchedStableId: null`).
- **Look left (owner rule, Dec 4 11:29 AZ):** for every proposal and every owner zone in scope, count separate
  episodes (≥ 3 bodies crossing the midline ±10, or a swing high/low there; > 3 days apart = new episode) and the
  months they fall in. OHLC only (no volume needed), no cap on the lookback.
- **Price basis:** every bar is tagged with its contract. Bars on another contract are used only with a known offset;
  without one they are left out of the survey and reported in look-left as `UNADJUSTED_CONTRACT_NOT_SCORED`.
  The default ES 2026 map (ESM6 < Jun 13, ESU6 < Sep 12, ESZ6 after) is inferred from roll jumps in the backend
  series and has no offsets yet.
- **No lookahead:** a survey at T reads only bars whose whole interval ended by T. The runner walks forward bar by
  bar; a proposal keeps its `proposalId` and `firstProposedAt` while its midline stays within 10 pts.

## Output (shadow, for the Engine 18 amber toggle later)
`surveyor_shadow.json`: `proposals[]` = `{proposalId, type TIME|REJECTION, low, high, mid, evidence, airPocketAbove,
airPocketBelow, matchedStableId|null, recurrenceMonths, firstProposedAt}`, plus `gaps`, `missedOwnerZones`,
`ownerLookLeft`, input spans and bases. `surveyor_owner_note.txt`: plain-language found / missed / new.

Not wired yet: Engine 18 zone history / live zone feed (waits on Engine 18 (a)); older contracts' roll offsets.
