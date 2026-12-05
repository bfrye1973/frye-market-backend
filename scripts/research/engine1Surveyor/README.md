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
  [--from-tz UTC|AZ|CT] [--compare-from 2026-11-01] --left /path/es_4h.json --left-tf 14400 \
  [--basis ESZ6] [--segments /path/segments.json] [--range 6840-7550] \
  [--zone-history https://frye-market-backend-1.onrender.com/api/v1/engine18/zone-history] --out /path/outside/repo
```
- `--range LO-HI` surveys a fixed price range instead of ±150 around price (the profile is normalized inside it).
- `--zone-history` (optional, fails soft with a warning; records after the survey time `--asof` are dropped): Engine 18 zone history (index + `?zoneId=`, a folder of
  per-zone JSON files, or one file). Attached per owner zone as evidence only (in-zone POC, buyPct, level votes,
  candle turns); it starts Dec 4 2026 10:30 AZ and never drives a proposal.
- `--from` date-only = **00:00 UTC** by default (= 17:00 AZ the day before). `--from-tz AZ` = 00:00 Arizona,
  `--from-tz CT` = 00:00 America/Chicago; a full ISO time with an offset is used as is.
- `--compare-from` re-runs the final survey from another start and lists what changes (results depend on the
  lookback start: e.g. from Nov 1 the ~7340 node is not found as a TIME node, a REJECTION 7352.5–7374 appears).
Bars = `[{time (unix s, bar start), open, high, low, close, volume}]`. Licensed data: keep bars and outputs out of the repo.

## Method (v1 starting values; change only with the Engine 1 Manager + owner)
- **Profile:** 1-pt bins; each 1h bar's volume and time (1 per bar) spread evenly over its range; 7-pt smoothing;
  profile = 0.5·volume + 0.5·time, each normalized to its max.
- **TIME node:** profile peak (max within ±20 pts, ≥ 0.25 of the biggest peak). Edges: walk out while the profile
  stays ≥ 0.55 of the peak and is not rising. **Midline** = argmax of 0.5·profile + 0.5·body-crossings inside the
  node core (profile ≥ 0.8 of the peak). Pure-volume peak and most-body-crossed price are kept as evidence.
- **Sessions:** "days" are CME trading sessions (opens 17:00 CT = 16:00 AZ, America/Chicago), never UTC days.
- **REJECTION:** big wick = ≥ max(15, 0.66 × median bar range) and ≥ 30% of the bar range. Same-side wicks whose
  extremes are within 40 pts of the nearest cluster median and within 6 days. Needs ≥ 3 wicks on ≥ 2 sessions, then a
  close ≥ 50 pts beyond the body cluster within 8 bars. Edges = median wick extreme to median body edge.
  **Midline** = centre of the price band covered by the most wick spans ("where the wicks stall").
- **Spacing:** < 40 merge (TIME beats REJECTION; the rejection is kept as evidence). 40–60 kept only when **both**
  zones prove heavy price action (`TIGHT_HEAVY_ACTION`), else merged into the stronger. Heavy action = a REJECTION
  cluster (≥ 3 wicks, or a TIME node carrying one) or a TIME node with strength ≥ 0.25 and ≥ 10 candle bodies
  crossing its midline (1h);
  60–85 `NORMAL`; > 85 `AIR_POCKET` if the gap volume (edge to edge, trimmed 3 pts each side for smoothing) is
  < 0.30 of the biggest peak, else `MISSING_ZONE`. Within 0.05 of 0.30 = `borderline`.
- **Scope:** ±150 pts of the last close; extended 150 pts past the outermost zone when it is within one spacing
  (81 pts) of the window edge. Beyond the history's high/low the note says there is no history.
- **Registry match** (`docs/engine1/ZONE_REGISTRY.md`): only entries whose `priceBasis` equals the survey basis
  (others are skipped and listed). One MATCH = midline ≤ 10 and overlap ≥ 50% of the smaller zone (`matchedStableId`).
  One BORDERLINE (10–20 / 30–50%) or **more than one candidate** = `needsOwnerMatch` with all candidates (rule 3;
  never the nearest), `matchedStableId: null`.
- **Look left (owner rule, Dec 4 11:29 AZ):** for every proposal and every owner zone in scope, count separate
  episodes (≥ 3 bodies crossing the midline ±10, or a swing high/low there; > 3 days apart = new episode) and the
  CME sessions and months they fall in. OHLC only (no volume needed), no cap on the lookback. A left bar needs a
  timeframe (`--left-tf`) to count as closed. **The longer back, the more powerful (owner, 11:37 AZ):**
  score = log2(1 + span months) × log2(1 + episodes), span = first → **last** qualifying episode (how long the
  level kept being defended, not its age); fewer than 2 episodes = score 0. Reported with span, episodes and
  sessions (sessions counted from qualifying episodes only). Unadjusted contracts are reported with `score: null`.
- **Price basis:** every bar is tagged with its contract (`--basis` defaults to the newest bar's contract). Bars on
  another contract are used only with a known offset (`offsetTo` in the segment map); without one they are left out
  of the survey and reported in look-left as `UNADJUSTED_CONTRACT_NOT_SCORED`. Default map: ESM6 < Jun 13, ESU6 <
  Sep 12 (both inferred from roll jumps), ESZ6 < Dec 13 2026 16:00 AZ, ESH7 (unadjusted vs ESZ6) < Mar 11 2027 16:00 AZ (**assumed** standard roll:
  Thursday 8 days before the 3rd-Friday expiry; confirm with Engine 11). Later bars are UNKNOWN until the map is extended.
  **Fails loudly:** UNKNOWN-contract bars are counted with a top-level warning, and the run refuses (exit 3) when the
  newest bars are UNKNOWN or on an unadjusted other contract.
- **No lookahead:** a survey at T reads only bars whose whole interval ended by T. The runner walks forward bar by
  bar; a proposal keeps its `proposalId` and `firstProposedAt` while its midline stays within 10 pts.

## Owner geometry (ENGINE1.md items 8–10; takes priority over the spacing labels)
Order after the midline merges: trim to the preferred ~40 width around the midline (`maxZoneWidthPts`, owner
"preferred up to ~40") → widen to the **35-pt minimum** symmetrically around the midline (`widthAdjusted`) →
**40-pt edge-to-edge minimum**: tighten both facing edges toward each zone's volume peak (never past the peak or
midline, never below 35 wide); if still short, merge and keep the stronger zone (TIME beats REJECTION; the rejection
stays as evidence) → **round numbers**: a 100-level within 10 pts outside an edge extends the nearest edge, kept only
if the 40-pt gap still holds (else logged `ROUND_EXTEND_REJECTED`). Every 100-level in the range is reported in
`roundNumberLevels` as `IN_ZONE` or `FLAGGED_ROUND_LEVEL` with the nearest-edge distance. Midline candidates within
5 pts of a 100 get a +0.05 bonus on the 0–1 midline score (`evidence.roundBonus`, parameter `roundMidBonus`).
Every step is logged in `geometry[]` and the owner note. Together the rules force midlines ≥ ~75 pts apart, so a
40–60 pair always merges.

## v1.2: three windows, tiers, shift before merge, answer key (owner, Dec 4 22:12–22:19 AZ; ENGINE1.md item 9)
- **Candidates** from three windows of closed bars: `recent` (last 20 CME sessions), `medium` (~182 days), `all`
  (from `--from`). Each window gives TIME nodes, REJECTION clusters and **departure bases** (a 1–5 bar base 2–20 pts
  high, then a close ≥ max(3 × base, 30 pts) away within 6 bars; same level on ≥ 2 sessions). Candidates within 10 pts
  are one level (primary = recent first, then TIME > REJECTION > DEPARTURE). Edges come from the recent window's volume
  drop-off (medium fallback); a REJECTION-only level keeps its wick/body edges.
- **Never delete for the big picture.** Merges only happen through the owner rules (< 40 midlines, 40–60 without heavy
  action, edge gap impossible after tighten + shift). The stronger zone = found by more windows, then TIME > REJECTION >
  DEPARTURE, then strength. Zones are placed strongest first; each new zone must fit between placed neighbours.
- **Tier (label only):** MAJOR = TIME node on the medium/all profile and look-left score ≥ `majorMinLookLeftScore` (8);
  otherwise MINOR (`tierReason`, `inBigPictureAirPocket`). Without `--left` no look-left score exists, so MAJOR is never
  granted: tier `UNSCORED` with reason "no look-left input". `bigPictureAirPockets` = ≥ 40-pt runs of all/medium
  profile volume < 0.30 of the in-range peak. Air-pocket / missing-zone labels between zones use the recent profile.
- **Shift before merge:** after tightening, both facing zones slide apart (width kept, midline fixed and inside the
  zone, zone centre ≤ `maxShiftPts` 10 off the midline, never into a neighbour's 40-pt room). Logged as `SHIFT`.
- **Width:** min 35, max `maxZoneWidthPts` 40; a MAJOR zone may keep volume edges up to `majorMaxWidthPts` 50
  (logged `WIDE_MAJOR`).
- **Round numbers:** an extension is rejected if it breaks the 40-pt gap **or the width limit** (40, MAJOR 50).
  `WATCH` = a 100 that cannot sit in a zone without breaking the geometry (extension rejected, or it
  is in a room < 35 + 2 × 40 between two zones).
- **Answer key (golden test):** `answerKey.owner-2026-12-04.json` = the owner's current chart zones (owner-drawn levels,
  no market data). The runner reports `answerScore` (`scoreAgainstOwner`: midline within 10 pts + overlap). **Every
  change must keep or improve this score on the real-data run** (kept outside the repo; synthetic unit tests stay in).
  v1.2 on 2 years of ES 1h (6840–7550): 5/6.
- **Midline error first (owner-locked rules, Dec 4 23:49 AZ):** `answerScore.midlineError` = average |proposal midline −
  owner midline| over the found zones (`avgAbsFound`) and over all owner zones (`avgAbsAll`). A change must keep or
  lower it, as well as keep the hit count. Per-visit midline error for owner zones is in
  `scripts/research/engine1Grader/midlineError.js` (Grader). Locked numbers live in `engine1Rules.js` and are checked
  against ENGINE1.md by `engine1Rules.test.js`.

## Rule 11 (owner, Dec 5 12:14 AZ): midline from the left, width from the right (`rule11.core.js`)
Rule 11 is ON by default (`SURVEYOR_CONFIG.rule11` is derived from `engine1Rules.js`). The candidate levels still come
from the three-window finder. Each candidate is then rebuilt in four steps:
1. **Midline (look left).** The centre of the candle-body crossings (open→close; wicks ignored) within ±20 pts of the
   candidate, over every OLDER visit. Older = bars before the recent 20 sessions. Recent bars are used only if the
   area has no older visit. Each visit is normalised, so one long sideways patch counts the same as one visit.
   Candidates whose new midlines land within 10 pts are united.
2. **Width (look right).** Twice the 75th-percentile distance of recent closed-candle turns (1h pivots, ±2 bars)
   from the midline. The zone is built evenly around the midline and clamped to 35–40 (MAJOR up to 50). With no
   recent turns, the width defaults to 40. The midline is always exactly (low + high) / 2.
3. **Spacing.** Strongest zones are placed first. If two zones are closer than 40 pts edge to edge: tighten both
   facing zones evenly (never below 35), then shift each whole zone by up to 10 pts (the midline moves with it),
   then merge as the last step. A 100-level is included only by widening evenly within the width limit and the gap;
   otherwise it is a WATCH line.
4. **UNCERTAIN tag** (warning only; the zone does not move) when the volume peak inside the zone, or the recent fight
   price, is more than 5 pts from the midline. The recent fight price is the median of the per-visit whole-zone
   measures on closed 10m bars, from the optional `--bars10m` input.

## Output (shadow, for the Engine 18 amber toggle later)
`surveyor_shadow.json`: `proposals[]` = `{proposalId, type TIME|REJECTION, low, high, mid, width, evidence,
widthAdjusted, tier, windows, geometry, airPocketAbove,
airPocketBelow, matchedStableId|null, recurrenceMonths, firstProposedAt}`, plus `gaps`, `missedOwnerZones`,
`ownerLookLeft`, `ownerZoneEvidence` (Engine 18), `roundNumberLevels`, `bigPictureAirPockets`, `windows`,
`answerScore`, input spans and bases. `surveyor_owner_note.txt`: plain-language found / missed / new.

Not wired yet: the live zone feed; older contracts' roll offsets (a back-adjusted series can be passed with its own
`--segments`).
