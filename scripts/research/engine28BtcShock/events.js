// Engine 22 owner counts, Nov 30 -> Dec 7 2026, as made at the time (call time = when the owner/engine
// published the count). Sources (repo, read only):
//   - docs/engine22/LEARNING_LOG.md Run 1, Run 2 table A (#6-#16), Run 6 #1-#2 (call times, outcomes)
//   - services/core/data/engine22/owner-anchors.json transitionRules (kill levels)
// Kill / success bar times were re-checked on ESZ6 10m bars from /api/v1/futures/ohlc (cache outside
// the repo). Times are UTC; AZ = UTC-7. Prices are owner levels already in the repo, not market data.
//
// outcome:  BROKE  = 10m close through the count's kill level (or owner cancelled it) before its move.
//           WORKED = the count's next move printed before any kill.
// killSide: which way price had to go to kill the count. A BTC move "against the count" is a move
//           toward the kill side (BTC down for a DOWN kill side).
// anchorUtc: BROKE = when the kill was observable (10m bar end); WORKED = bar end of the move's extreme.
//
// One event per kill bar: counts at two degrees killed by the same bar are one event (no double count).

const u = (s) => Math.floor(Date.parse(s) / 1000);

export const EVENTS = [
  {
    id: "B1", outcome: "BROKE", killSide: "UP", kind: "PRICE_KILL",
    count: "Micro/Submicro W2 expanded flat, C down (owner 11/30)", kill: "10m close > 7412.75",
    startUtc: u("2026-11-30T08:00:00Z"), anchorUtc: u("2026-12-01T16:10:00Z"),
    note: "Learner #6; close 7415.50 on the 09:00 AZ bar",
  },
  {
    id: "W1", outcome: "WORKED", killSide: "DOWN", kind: "MOVE_REACHED",
    count: "W2 done 7223.50, W3 up (owner 12/01 10:53 AZ)", kill: "10m close < 7223.50",
    startUtc: u("2026-12-01T17:53:00Z"), anchorUtc: u("2026-12-01T20:50:00Z"),
    note: "Learner #7 HELD; W3 top 7428.25 on the 13:40 AZ bar (Micro W3 from 6982.75 merged: same call)",
  },
  {
    id: "W2", outcome: "WORKED", killSide: "UP", kind: "MOVE_REACHED",
    count: "W3 top 7428.25, W4 down (bot 12/01 16:21 AZ)", kill: "10m close > 7428.25",
    startUtc: u("2026-12-01T23:21:00Z"), anchorUtc: u("2026-12-02T07:20:00Z"),
    note: "Learner #8 HELD; W4 low 7380.50 on 12/02 00:10 AZ; the > 7428.25 rule fired later (06:30 AZ) after the W4 was done",
  },
  {
    id: "W3", outcome: "WORKED", killSide: "DOWN", kind: "MOVE_REACHED",
    count: "W4 done 7380.50 (dual), up next (owner 12/02 04:51 AZ)", kill: "below the 7380.50 low",
    startUtc: u("2026-12-02T11:51:00Z"), anchorUtc: u("2026-12-02T13:40:00Z"),
    note: "Learner #9 'W4 done' right; high 7438.25 on the 06:30 AZ bar",
  },
  {
    id: "W4", outcome: "WORKED", killSide: "UP", kind: "MOVE_REACHED",
    count: "7438.25 = W4 B, C down (owner 12/02 10:20 AZ)", kill: "10m close > 7457.75",
    startUtc: u("2026-12-02T17:20:00Z"), anchorUtc: u("2026-12-03T00:00:00Z"),
    note: "Learner #10 grades the LABEL failed (7438.25 was the (iii) top); kill never hit and price fell to 7375.50 (16:50 AZ). Sensitivity row treats it as BROKE",
  },
  {
    id: "B2", outcome: "BROKE", killSide: "DOWN", kind: "PRICE_KILL",
    count: "W4 done 7375.50/7376, W5 up (engine + owner 12/02 20:49 AZ)", kill: "10m close < 7376",
    startUtc: u("2026-12-03T03:49:00Z"), anchorUtc: u("2026-12-03T10:00:00Z"),
    note: "Learner #11; close 7361.25 on the 02:50 AZ bar",
  },
  {
    id: "B5", outcome: "BROKE", killSide: "DOWN", kind: "PRICE_KILL",
    count: "W4 done 7318 (diagonal) / Micro 4 7318, 5 up (owner 12/03 11:33 AZ; recount 15:44)", kill: "10m close < 7315.50",
    startUtc: u("2026-12-03T18:33:00Z"), anchorUtc: u("2026-12-04T17:40:00Z"),
    note: "Learner #12 + #16 (same kill bar); close 7312.50 on the 12/04 10:30 AZ bar",
  },
  {
    id: "B4", outcome: "BROKE", killSide: "DOWN", kind: "PRICE_KILL",
    count: "7432 = Submicro (1); (2)/(3) must hold 7318 (owner 12/03 12:21 AZ)", kill: "10m close < 7318",
    startUtc: u("2026-12-03T19:21:00Z"), anchorUtc: u("2026-12-04T15:10:00Z"),
    note: "Learner #13 + #15 (same kill bar); close 7317.50 on the 12/04 08:00 AZ bar",
  },
  {
    id: "B3", outcome: "BROKE", killSide: "DOWN", kind: "OWNER_CANCELLED",
    count: "Submicro (2) done 7394.25 (owner chart 12/03 15:40 AZ)", kill: "owner relabel 16:19 AZ (only A)",
    startUtc: u("2026-12-03T22:40:00Z"), anchorUtc: u("2026-12-03T23:19:00Z"),
    note: "Learner #14; cancelled by the owner after 39 min, no price kill",
  },
  {
    id: "B6", outcome: "BROKE", killSide: "DOWN", kind: "PRICE_KILL",
    count: "Minute (iv) C done 7278.75, (v) up (owner 12/06 13:26 AZ)", kill: "10m close < 7278.75",
    startUtc: u("2026-12-06T20:26:00Z"), anchorUtc: u("2026-12-07T01:10:00Z"),
    note: "Learner Run 6 #1; close 7275.00 on the 12/06 18:00 AZ bar (Sunday open)",
  },
].sort((a, b) => a.anchorUtc - b.anchorUtc);

// Not used, and why:
// - Learner Run 2 #1-#5 (6899 / 7314.25 / 6982.75 / 7340.50 labels): large-degree labels marked after the
//   fact (11/23-12/01), no kill rule in force while they were live.
// - #17 bot reads 12/04: conditional ("fits C done, owner to mark"), no count asserted.
// - #18 Minute (iii) end 7437: labelled by the owner on 12/06, after the fact.
// - Replay ownerTransitions: kill rules were registered in the anchor file after the owner's calls
//   (watchFromUtc back-dated), so snapshots taken at the time do not show those kills; the owner's
//   calls (Learner log) are the as-published record.
