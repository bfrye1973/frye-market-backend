"""Known-trades check (owner Dec 27 2026 19:08): trades Brian has already judged on the chart, each with what
it should do. Every rule change must be run against this before anything reaches the chart."""
import sys, datetime as dt; sys.path.insert(0, '/home/claude/study')
import walkthrough as W

def colours_45_63(vals):
    out, p = [], None
    for s in vals:
        if s is None: out.append(p); continue
        pl = 'R' if s < 45 else 'G' if s > 63 else 'Y'
        if p == 'G' and s >= 61: pass
        elif p == 'R' and s < 47: pass
        else: p = pl
        out.append(p)
    return out

D = lambda *a: dt.datetime(2026, *a)
def trades_in(tr, a, b, side=None):
    return [x for x in tr if a <= W.az(x['t']) <= b and (side is None or x['side'] == side)]
def exits(x): return [(n, p, W.az(t), why) for (n, p, t, why, _) in x['legs']]

CHECKS = [
 ("K1", "Nov 19 ~7:00 AM short in the 7470-7510 zone; 2 out near the 10 EMA; runner out at the next midline ~2:30-3:00 AM Nov 20",
  lambda tr: (lambda s: bool(s) and any(w.startswith('touched') for *_, w in exits(s[0])) and any(w.startswith('runner') for *_, w in exits(s[0])))(trades_in(tr, D(11,19,6,30), D(11,19,7,30), 'S'))),
 ("K2", "Nov 20 ~5:30 AM short after price holds below the 7206 midline; stopped by the market-open fake-out ~7:00-7:40 (a loss)",
  lambda tr: (lambda s: bool(s) and W.pts_of(s[0]) < 0)(trades_in(tr, D(11,20,5,0), D(11,20,6,0), 'S'))),
 ("K3", "Nov 20 ~8:30 AM short again and ride it down (big win)",
  lambda tr: (lambda s: bool(s) and W.pts_of(s[0]) > 100)(trades_in(tr, D(11,20,8,0), D(11,20,9,0), 'S'))),
 ("K4", "Dec 16 ~12:00 PM long (green + above the 10 EMA, flip after the short is stopped)",
  lambda tr: bool(trades_in(tr, D(12,16,11,30), D(12,16,12,30), 'L'))),
 ("K5", "Dec 16 5:00 PM red but price above the 10 EMA -> the long stays open (no exit then)",
  lambda tr: (lambda s: bool(s) and all(not (D(12,16,16,50) <= t <= D(12,16,18,0)) for (_, _, t, _) in exits(s[0])))(trades_in(tr, D(12,16,11,30), D(12,16,12,30), 'L'))),
 ("K6", "Long through the Dec 17 rally (a long open at Dec 17 7:00 AM)",
  lambda tr: any(x['side'] == 'L' and W.az(x['t']) <= D(12,17,7,0) and (not x['legs'] or exits(x)[-1][2] >= D(12,17,7,0)) for x in tr)),
 ("K7", "Dec 18 back in long near 7230 (around midnight to 2 AM)",
  lambda tr: bool(trades_in(tr, D(12,17,23,0), D(12,18,3,0), 'L'))),
 ("K8", "Nov 10 short 7603.50: out when price comes back to the 10 EMA (~11:30 AM-12:00 PM), not a −70 loss",
  lambda tr: (lambda s: (not s) or W.pts_of(s[0]) > -40)(trades_in(tr, D(11,10,8,0), D(11,10,9,0), 'S'))),
 ("K9", "Dec 22-23 sideways: no trades between Dec 22 5 AM and Dec 23 9 AM",
  lambda tr: not trades_in(tr, D(12,22,5,0), D(12,23,9,0))),
 ("K10", "Dec 9: no losing longs at 7352 / 7345 (weak greens)",
  lambda tr: not any(x['side'] == 'L' and abs(x['entry'] - 7352.25) < 3 or abs(x['entry'] - 7345.5) < 3 for x in trades_in(tr, D(12,9,6,0), D(12,9,18,0)))),
 ("K11", "Nov 26 ~11:00 AM: no short at 7298 (weak red 47-48)",
  lambda tr: not trades_in(tr, D(11,26,10,30), D(11,26,11,30), 'S')),
]

def run_checks(colour_fn=colours_45_63, label='current code, colours 45-63'):
    W.colour = colour_fn([r['master'] for r in W.rows])
    tr = W.run(D(10,26), D(12,24,12))
    print(f"== {label}: {len(tr)} trades, {sum(W.pts_of(x) for x in tr):+.1f} pts")
    for k, desc, f in CHECKS:
        print(f"  {'PASS' if f(tr) else 'FAIL'}  {k}  {desc}")
    return tr

if __name__ == '__main__':
    tr = run_checks()
    print()
    for a, b in [(D(11,19,6),D(11,20,10)),(D(11,10,6),D(11,11,6)),(D(12,16,11),D(12,18,10)),(D(12,9,6),D(12,9,18))]:
        for x in trades_in(tr, a, b):
            print(f"  {W.az(x['t']):%a %m-%d %H:%M} {'LONG ' if x['side']=='L' else 'SHORT'} {x['entry']:.2f} stop {x['stop']:.2f} -> {W.pts_of(x):+.2f}  " + ' | '.join(f"{n}@{p:.2f} {t:%m-%d %H:%M} {w}" for n,p,t,w in exits(x)))
