# ABC TradingView Watch Log (research only — evidence, not signals)

TradingView "ABC Model [TriggerTrades]" vs our ABC detector (PR #948, shadow). TradingView repaints; ours is point-in-time on closed bars.
Columns: time AZ · TF · TradingView (labels / levels / status) · ours (same) · verdict · trigger agreement.

## 2026-12-22

- 07:55 AZ · 10m · TV: labels A / B / C? (label prices unreadable; A ≈ 06:10 AZ low, B ≈ 07:10 AZ high, C? at the current low); levels Impulse Inv 7398.75, 50% of C 7378.00, +.10A 7359.75, +.236A 7351.00, +.382A 7341.50; status "Bearish ABC - Weak Impulse · ✓ FVG · × No HTF Sweep · HTF Bias Bearish · Entry: MB Triggered"; last 7,367.25 · Ours 10m (18pt, closed bars to 07:40 AZ): DOWN-leg setup (side BULLISH) 0 7425.25 / A 7366.25 / B 7390.25 / C 7369 (provisional, not past A); 50% of C 7379.75, Inv 7390.25, extA .10 7360.25 / .236 7352.25 / .382 7343.75; FVG ✓, HTF sweep ✗; status BUILDING, no trigger. Also 5pt UP-leg (side BEARISH) 0 7366.25 / A 7382.5 / B 7373.5 / C 7390.25, trigger MID50+CISD+IFVG at 07:40 AZ, TARGET_HIT (Wave B 7373.5) — not shown on TV · Verdict: PARTIAL (same A/B leg; extA levels off by 2 / 5 / 9 ticks; 50% of C off 7 ticks; TV Inv 7398.75 vs ours 7390.25 = 34 ticks (TV uses impulse inv); sweep ✗ both, FVG ✓ both; TV names it "Bearish" and triggered an MB entry, ours BUILDING; our 5pt bearish setup = OURS_ONLY) · Trigger: only TV
