"""Owner walk-through rules, both directions, any date range (owner Dec 27 2026). Research replay only.

SHORTS (longs are the exact mirror: green line, above / below swapped)
 1. ENTRY: the line is RED and a 30m candle closes BELOW the midline of the zone price is in -> SHORT 3 contracts
    at that close. Only counts if price had closed ABOVE that midline (on a 30m close) since the last trade ended.
 2. STOP: 11 pts above the top of that zone. Checked on every 10m candle.
 3. RUNNING: once a 30m candle that closes AFTER the entry closes 0.5% or more below the 30m 10 EMA, the trade is running.
 4. SELL 2: while running, the first 10m candle that touches the 30m 10 EMA (from the last closed 30m candle)
    -> sell 2 contracts at the 10 EMA price (at the candle's open if it opens beyond it).
    Only when that is a profit (the 10 EMA is below the entry for a short, above it for a long); otherwise hold.
 5. RUNNER: the last contract takes profit at the next zone midline beyond the price where the 2 were sold.
    Its stop stays where it was (rule 2). [to confirm with the owner]
 6. One trade at a time; after everything is out, look for the next trade. Weekend: hold.
 7. FLIP (owner Dec 27 17:36): in a short, if the line turns GREEN and a 30m candle closes ABOVE the 30m 10 EMA ->
    close the short at that close and go LONG 3. Mirror for a long (RED line and a 30m close BELOW the 10 EMA).
    Flip stop: 11 pts past the far edge of the zone price is in, or of the nearest zone behind price. [to confirm]
    Also when flat: if the line just turned GREEN at this 30m close and the close is ABOVE the 10 EMA -> LONG 3
    (mirror for red / short), inside a zone or not — so a short stopped out in the same candle still flips.
 8. 10 EMA SIDE (owner Dec 27 17:36): no new short while the 30m close is above the 30m 10 EMA; no new long while below.
    A long stays long when the line turns red but price is still above the 10 EMA (and the mirror for shorts).
Limits: today's zone file for every day; 10m candles (stop checked before targets in the same candle).
"""
import json, datetime as dt, re, bisect

RUN_PCT = 0.50

def az(t): return dt.datetime.fromtimestamp(t, dt.UTC).replace(tzinfo=None) - dt.timedelta(hours=7)

bars = json.load(open('/home/claude/es10.json'))
rows = json.load(open('/home/claude/all.json'))['rows']
zones = []
for line in open('/home/claude/frye-market-backend/services/core/data/es-smz-manual-zones.txt'):
    m = re.search(r'NEG\s+([\d.]+)-([\d.]+)', line)
    if m: zones.append((float(m.group(1)), float(m.group(2))))
zones.sort()
mid = lambda z: (z[0] + z[1]) / 2
zone_of = lambda p: next((z for z in zones if z[0] <= p <= z[1]), None)

colour, p = [], None
for r in rows:
    s = r['master']
    if s is None: colour.append(p); continue
    pl = 'R' if s < 50 else 'Y' if s < 60 else 'G'
    if p is None: p = pl
    elif p == 'G': p = 'G' if s >= 58 else ('R' if s < 48 else 'Y')
    elif p == 'R': p = 'R' if s < 52 else pl
    else: p = 'G' if s >= 60 else ('R' if s < 48 else 'Y')
    colour.append(p)
rtimes = [r['time'] for r in rows]
colour_at = lambda t: colour[bisect.bisect_right(rtimes, t) - 1]

c30 = {}
for b in bars:
    k = b['time'] - b['time'] % 1800
    if k not in c30: c30[k] = dict(high=b['high'], low=b['low'], close=b['close'])
    else: c = c30[k]; c['high'] = max(c['high'], b['high']); c['low'] = min(c['low'], b['low']); c['close'] = b['close']
ema, e = {}, None
for k in sorted(c30):
    e = c30[k]['close'] if e is None else e + (2 / 11) * (c30[k]['close'] - e)
    ema[k] = e
KEYS30 = sorted(c30)

def run(start, end, show=False):
    """start/end: Arizona datetimes. No new trades after end; an open trade plays out."""
    pos, trades = None, []
    above, below = set(), set()      # midlines price has closed above / below since the last trade ended
    say = print if show else (lambda *a: None)
    def out(n, price, t, why):
        sgn = 1 if pos['side'] == 'L' else -1
        pts = sgn * (price - pos['entry'])
        pos['legs'].append((n, price, t, why, pts)); pos['open'] -= n
        say(f"   OUT {n}  {az(t):%a %m-%d %H:%M}  at {price:.2f}  ({why})  {pts:+.2f} x{n}")
    for b in bars:
        t = b['time'] + 600
        if az(b['time']) < start: continue
        if az(t) > end and not pos: break
        if pos:
            L = pos['side'] == 'L'
            # rule 2 / 5: stop
            if (L and b['low'] <= pos['stop']) or (not L and b['high'] >= pos['stop']):
                out(pos['open'], pos['stop'], t, 'stop')
            # rule 5: runner target
            if pos['open'] and pos['target'] is not None and ((L and b['high'] >= pos['target']) or (not L and b['low'] <= pos['target'])):
                out(pos['open'], pos['target'], t, 'runner at the next midline')
            # rule 4: touch of the 30m 10 EMA
            if pos['open'] == 3 and pos['running']:
                i = bisect.bisect_right(KEYS30, b['time'] - 1800) - 1
                e10 = ema[KEYS30[i]]
                in_profit = (e10 > pos['entry']) if L else (e10 < pos['entry'])
                if in_profit and ((L and b['low'] <= e10) or (not L and b['high'] >= e10)):
                    fill = min(e10, b['open']) if L else max(e10, b['open'])
                    fill = round(fill * 4) / 4
                    out(2, fill, t, 'touched the 10 EMA')
                    pos['target'] = (min((mid(z) for z in zones if mid(z) > fill), default=None) if L
                                     else max((mid(z) for z in zones if mid(z) < fill), default=None))
            if pos['open'] == 0:
                trades.append(pos); pos = None; above, below = set(), set()
                say("   -> flat")
        if t % 1800: continue
        k = t - 1800; c = c30[k]['close']; e10 = ema[k]
        col_now = colour_at(t)
        if pos and ((pos['side'] == 'S' and col_now == 'G' and c > e10) or (pos['side'] == 'L' and col_now == 'R' and c < e10)):
            old = pos['side']
            out(pos['open'], c, t, 'flip')
            trades.append(pos); pos = None; above, below = set(), set()
            side = 'L' if old == 'S' else 'S'
            z = zone_of(c) or (max((z for z in zones if z[1] < c), default=None) if side == 'L' else min((z for z in zones if z[0] > c), default=None))
            stop = z[0] - 11 if side == 'L' else z[1] + 11
            g = (c - e10) / e10 * 100 * (1 if side == 'L' else -1)
            pos = dict(side=side, entry=c, t=t, stop=stop, open=3, running=False, target=None, legs=[], zone=z)
            say(f"\nFLIP -> {'LONG' if side == 'L' else 'SHORT'} 3  {az(t):%a %m-%d %H:%M}  at {c:.2f}  stop {stop:.2f}")
            continue
        if pos:
            gap = (c - e10) / e10 * 100 * (1 if pos['side'] == 'L' else -1)   # % beyond the 10 EMA in the trade's favour
            if not pos['running'] and gap >= RUN_PCT:
                pos['running'] = True
                say(f"   running {az(t):%a %m-%d %H:%M}  {gap:.2f}% past the 10 EMA")
            continue
        prev_col = colour_at(t - 1800)
        flip_side = 'L' if (col_now == 'G' and prev_col != 'G' and c > e10) else 'S' if (col_now == 'R' and prev_col != 'R' and c < e10) else None
        if flip_side and az(t) <= end:
            side = flip_side
            z = zone_of(c) or (max((z for z in zones if z[1] < c), default=None) if side == 'L' else min((z for z in zones if z[0] > c), default=None))
            stop = z[0] - 11 if side == 'L' else z[1] + 11
            g = (c - e10) / e10 * 100 * (1 if side == 'L' else -1)
            pos = dict(side=side, entry=c, t=t, stop=stop, open=3, running=False, target=None, legs=[], zone=z)
            say(f"\nCOLOUR + 10 EMA -> {'LONG' if side == 'L' else 'SHORT'} 3  {az(t):%a %m-%d %H:%M}  at {c:.2f}  stop {stop:.2f}")
            continue
        for z in zones:
            if c > mid(z): above.add(mid(z))
            if c < mid(z): below.add(mid(z))
        z = zone_of(c)
        if az(t) > end or not z: continue
        col = colour_at(t)
        side = None
        if col == 'R' and c < mid(z) and mid(z) in above and c < e10: side = 'S'
        if col == 'G' and c > mid(z) and mid(z) in below and c > e10: side = 'L'
        if side:
            stop = z[1] + 11 if side == 'S' else z[0] - 11
            g = (c - e10) / e10 * 100 * (1 if side == 'L' else -1)
            pos = dict(side=side, entry=c, t=t, stop=stop, open=3, running=False, target=None, legs=[], zone=z)
            say(f"\n{'LONG' if side == 'L' else 'SHORT'} 3  {az(t):%a %m-%d %H:%M}  at {c:.2f}  zone {z[0]}-{z[1]} midline {mid(z)}  stop {stop:.2f}")
    if pos: trades.append(pos); say(f"   still open: {pos['open']}")
    return trades

def pts_of(tr): return sum(n * p for (n, _, _, _, p) in tr['legs'])

if __name__ == '__main__':
    import sys
    tr = run(dt.datetime(2026, 10, 26), dt.datetime(2026, 12, 24, 12), show='-v' in sys.argv)
    tot = sum(pts_of(x) for x in tr)
    w = sum(pts_of(x) > 0.5 for x in tr); l = sum(pts_of(x) < -0.5 for x in tr)
    print(f"{len(tr)} trades, {w} wins, {len(tr)-w-l} even, {l} losses, {tot:+.2f} pts = ${tot*5:+,.0f} MES")
