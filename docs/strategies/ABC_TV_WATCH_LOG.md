# ABC TradingView Watch Log (research only — evidence, not signals)

TradingView "ABC Model [TriggerTrades]" vs our ABC detector (PR #948, shadow). TradingView repaints; ours is point-in-time on closed bars.
Columns: time AZ · TF · TradingView (labels / levels / status) · ours (same) · verdict · trigger agreement.

## 2026-12-21

- 07:34 AZ · 4h · TV: a "Session disconnected" popup covers mid-chart (another device took the session; not touched, so TV data may be frozen); ABC labels 0/A/B unreadable (only Elliott counts from another indicator visible); C low 6,922.25 (12/16), "Inv of C (6922.25)" line; 50% line unreadable; status "Bullish ABC · ✓ FVG · × No HTF Sweep · HTF Bias Neutral · Entry: iFVG Triggered"; last 7,408.50 · Ours 4h (5pt+18pt, closed bars to 05:00 AZ): BULLISH 0 7197.75 / A 7038.75 / B 7126 / C 6922.25; 50% of C 7024.25, Inv 6922.25 (implied by C), Wave B tgt 7126, Point 0 tgt 7197.75; HTF sweep ✓; trigger MID50 at 12/16 13:00; status TARGET_HIT (Wave B + Point 0), against bias. Newer: BEARISH 0 7218.5 / A 7383.75 / B 7358 / C 7386.25, trigger CISD 12/20 21:00, TARGET_HIT (Wave B 7358); nothing new in the last hour · Verdict: PARTIAL (C 6922.25 = 0 ticks; differ on HTF sweep TV ✗ vs ours ✓, trigger kind iFVG vs MID50, TV still shows the bullish setup while ours has it finished; TV shows no bearish 12/20 setup = OURS_ONLY on that one) · Trigger: both triggered (bullish setup)
