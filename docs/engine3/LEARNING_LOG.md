# Engine 3 — daily learning log (Zone Lab)

Newest first. One short note per trading day, written after the ES close by Zone Lab (Engine 3's daily learner). Each note grades every Engine 3 call and zone visit of the day against what price did afterwards, and names the rulebook principle (`docs/engines/ENGINE3.md`, P1–P13) or switch involved in each miss.

A miss of the same kind seen on 3 or more separate days becomes a **proposal** in `docs/engine3/PROPOSALS.md` for the owner to approve or reject. Zone Lab never changes code or rules itself.

Format of a note (≤ 12 lines): date · zones visited · calls (LONG/SHORT/NEUTRAL, grade, entry OK, what blocked) · outcomes (+10/+30/+60 min) · trades taken · misses and which principle · repeat count · proposals opened (if any).

### 2026-12-08 (session Dec 7 16:00 → Dec 8 15:00 AZ) — 1,084 saved records, 10m bars; outcomes judged afterwards only
- **Zones visited:** 7186–7226 (mid 7206): Dec 7 eve from above; Dec 8 08:43–09:55 after a fast drop. 7268–7308 (mid 7288): 01:49–07:59 (7 visits, from below), 12:13–14:02 (from below). No PAPER trades opened this session.
- **Entry-OK calls (7) → +10/+30/+60 min, MFE/MAE ≈60 min:** LONG B edge hold 19:07 @7229 → +6/+12/+13 (MAE 3.5) ✅ · SHORT A defense 02:41 @7266 → +3/+10/+16 (MAE 3) ✅ · SHORT B edge hold 06:01 @7262 → +1/+7/+17 (MAE 2) ✅ · **LONG A++ fib-band reclaim 08:51 @7228 → −10/−8/+3 (MAE ≈15)** ❌ early · LONG A midline acceptance 09:42 @7225 → +6/+18/+19 (MAE 5) ✅ · SHORT A defense 13:02 @7267 → −2/−1/+9 (MAE 5.5) ⚠ slow, close 7251.
- **Blocked calls (direction shown, entry not OK):** Dec 7 16:33–18:27 SHORT A/B in top half of 7186–7226 → price held the top half then broke up (block right, direction wrong). 12:22 LONG A path A at bottom of 7268–7308 from below → price fell ~17 (block right, direction wrong). Dec 7 16:18 LONG B blocked by rule 17 room (switch turned OFF ~17:54).
- **Miss 1 — early A++ after a fast move (P13, P7 grade):** 60-pt drop 07:50→08:40 into 7186–7226; LONG A++ came at 08:51 just above the zone top with no base; ~15 pts heat to 7212.75 before the zone held (midline 7206 never closed through). Repeat count **1** (first note).
- **Miss 2 — entry-OK flicker (P11 / rule 7 weakening, inside-zone check):** the 13:02 SHORT toggled entry OK yes↔no 11 times in 60 min; the 08:51 LONG flickered LONG↔NEUTRAL↔WAIT. Repeat count **1**.
- **Miss 3 — direction against the outcome while blocked (P5 path A at a zone edge):** 2 cases above; no cost (blocked). Repeat count **1**.
- **Missed setup (no rule broken):** 07:50 one-bar rejection from the bottom of 7268–7308 (high 7277.5 → 7247.75); no completed-bar evidence was possible, so NEUTRAL was by the rules.
- **Data notes:** snapshot gaps 08:08–08:27 and 11:56–12:09; Engine 26 had no alarm at 08:40–08:41 as price reached the 7186–7226 top. Buffer shown 15% until ~12:33, then 20% (#691 deployed).
- **Proposals opened:** none (needs 3+ separate days).
