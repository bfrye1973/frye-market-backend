# Engine 22 Knowledge Base — every Engine 22 bot reads this

**Owner:** Brian (final authority). **Created:** 2026-12-11. **Owner's words (12/11 10:12–10:15 AZ):** "all the learning data plus pic examples i send should be in the same place so everyone can learn."

One place, one loader (`services/core/logic/engine22/knowledge/loadKnowledgeV1.js`). Every reader loads the files below in this order:
the Wave Reader AI (`services/core/logic/engine22/waveReader/prompt.js`), the Wave Coach, the Learner scheduled task (`trig_01LiGop5HTcaLmR8Jrqth6p3`) and the three wave-read scheduled tasks.

| # | File | What | Who updates it |
|---|---|---|---|
| 1 | `../WAVE_RULES.md` | P1–P16, the source of truth (not copied here) | manager, on owner ruling |
| 2 | `HANDBOOK.md` | the Learner Handbook (moved from the project doc; the project doc is now a pointer) | manager |
| 3 | `LESSONS.md` | every owner lesson, numbered, general for every degree | manager, same day as the ruling |
| 4 | `EXAMPLES.md` | owner examples written out: date, degree, labels, prices, lesson, image file | manager, when Brian sends a chart |
| 5 | `IMAGES.md` | index of owner chart pictures stored on the Render disk | manager |
| 6 | `GRADED_CALLS.md` | the Learner's graded calls (rolling 7 days in full, older rolled into a summary) | Learner |
| 7 | `MEASURED_RATIOS.md` | measured ES wave ratios per degree | Learner |

**Images are never in git** (guardrail). They live on the Render disk at `/var/data/replay/engine22/knowledge/images/<file>`; `IMAGES.md` holds one entry per image.

**Rules for every reader:** research only, no buy/sell wording; the degree is the owner's (P15); every wave end is a CANDIDATE until price and the owner confirm; stand down, never go quiet (P16). Live numbers come from `/api/engine22/wave-read-inputs`, never from these files.

**Pictures:** list `GET /api/v1/engine22/knowledge/images`; one file `GET /api/v1/engine22/knowledge/images/<name>`; save `POST /api/v1/engine22/knowledge/images/<YYYY-MM-DD_words.png>` with header `x-owner-key` (Render env `ENGINE22_KNOWLEDGE_OWNER_KEY`). Never overwrites. Then add the row to `IMAGES.md`.
