# ABC TradingView Watch Log (research only — evidence, not signals)

TradingView "ABC Model [TriggerTrades]" vs our ABC detector (PR #948, shadow). TradingView repaints; ours is point-in-time on closed bars.
Columns: time AZ · TF · TradingView (labels / levels / status) · ours (same) · verdict · trigger agreement.

## 2026-12-18

- 03:12 AZ (:33 run, delayed) · 5m (second TV window) · TV: ABC labels unreadable (chart zoomed out, read-only); status "Bullish ABC · Developing · ✓ FVG · × No HTF Sweep · HTF Bias Bullish · Entry: Wait For 50% MB"; levels unreadable · Ours 5m (5pt, closed bars to 03:10): BULLISH 0 7251.75 / A 7242.75 / B 7248.75 / C? 7241.25; 50% of C 7245, Inv 7248.75, C max 7234.25; HTF sweep ✗; HTF bias BULLISH; status SETUP_ACTIVE (prior BEARISH 0 7227 / A 7242 / B 7228.25 / C 7251.75 TRIGGERED iFVG 03:10 close 7241.5) · Verdict: PARTIAL (side, no-HTF-sweep, bias Bullish and waiting state agree; labels not comparable) · Trigger: neither on the bullish setup; only ours on the older bearish one
- 03:11 AZ · 10m · TV: no ABC labels on recent bars; status "No Active Setup / Watching For ABC / HTF Bias Bullish"; levels none · Ours (5pt, closed bars to 03:10): BEARISH ABC 0 7226.25 / A 7242 / B 7228.25 / C 7251.75; 50% of C 7240, Inv 7228.25, +.10A 7243.5 / +.236A 7245.75 / +.382A 7248, Wave B tgt 7228.25, Point 0 tgt 7226.25; HTF sweep ✓ (7242, 60m), trigger IFVG at 03:10 close 7241.5; HTF bias NEUTRAL; status TRIGGERED · Verdict: OURS_ONLY (also HTF bias differs: TV Bullish vs ours Neutral) · Trigger: only ours
