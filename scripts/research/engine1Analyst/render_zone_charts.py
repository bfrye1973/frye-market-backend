#!/usr/bin/env python3
"""Engine 1 Analyst — render candle charts of one area from the LIVE backend (current contract prices).

Usage: python3 render_zone_charts.py <center_price> <out_dir> [--zones zones.txt]
Writes 1_daily.png, 2_4h.png, 3_1h.png, 4_30m.png, 5_10m.png into out_dir.
Charts are made at run time from GET /api/v1/futures/ohlc and are NEVER committed (licensed data).
Owner zones (if --zones given) are drawn as thin grey lines so the reader sees the neighbours.
"""
import json, sys, os, urllib.request, datetime as dt
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import MultipleLocator

API = os.environ.get("BACKEND_URL", "https://frye-market-backend-1.onrender.com") + "/api/v1/futures/ohlc?symbol=ES&timeframe={tf}&limit=50000"

def bars(tf):
    with urllib.request.urlopen(API.format(tf=tf), timeout=60) as r:
        return json.load(r)

def owner_zones(path):
    out = []
    for line in open(path):
        if "NEG" not in line: continue
        rng = line.split("NEG", 1)[1].split("#")[0].strip()
        lo, hi = (float(x) for x in rng.split("-"))
        out.append((min(lo, hi), max(lo, hi)))
    return out

def draw(s, ylo, yhi, tick, path, title, zones):
    s = [b for b in s if b["high"] >= ylo - 200 and b["low"] <= yhi + 200] or s
    fig, ax = plt.subplots(figsize=(20, 10), dpi=100)
    for i, b in enumerate(s):
        c = "#1a9e5c" if b["close"] >= b["open"] else "#d6304a"
        ax.vlines(i, b["low"], b["high"], color=c, lw=0.8)
        ax.bar(i, max(abs(b["close"] - b["open"]), 0.25), bottom=min(b["open"], b["close"]), color=c, width=0.7)
    for lo, hi in zones:
        if hi >= ylo and lo <= yhi:
            ax.axhspan(lo, hi, color="grey", alpha=0.10)
            ax.axhline((lo + hi) / 2, color="grey", lw=0.6, ls="--")
    ax.set_ylim(ylo, yhi)
    ax.yaxis.set_major_locator(MultipleLocator(tick)); ax.yaxis.set_minor_locator(MultipleLocator(5))
    ax.grid(True, which="major", lw=0.6, alpha=0.6); ax.grid(True, which="minor", lw=0.3, alpha=0.3)
    ax.yaxis.tick_right()
    step = max(1, len(s) // 12); ax.set_xticks(range(0, len(s), step))
    ax.set_xticklabels([dt.datetime.fromtimestamp(s[i]["time"], dt.timezone.utc).strftime("%Y-%m-%d") for i in range(0, len(s), step)], rotation=30, fontsize=9)
    ax.set_xlim(-1, len(s)); ax.set_title(title, fontsize=14)
    fig.tight_layout(); fig.savefig(path); plt.close(fig)

def main():
    c = float(sys.argv[1]); out = sys.argv[2]; os.makedirs(out, exist_ok=True)
    zones = owner_zones(sys.argv[sys.argv.index("--zones") + 1]) if "--zones" in sys.argv else []
    plan = [("1d", 600, 50, "1_daily", "ES daily (look LEFT)"), ("4h", 300, 25, "2_4h", "ES 4h (look LEFT)"),
            ("1h", 180, 10, "3_1h", "ES 1h"), ("30m", 150, 10, "4_30m", "ES 30m (look RIGHT)"), ("10m", 110, 10, "5_10m", "ES 10m (look RIGHT)")]
    for tf, half, tick, name, title in plan:
        b = bars(tf)
        if tf == "1h": b = b[-24 * 45:]
        draw(b, c - half, c + half, tick, os.path.join(out, name + ".png"), f"{title}, last bar {dt.datetime.fromtimestamp(b[-1]['time'], dt.timezone.utc):%Y-%m-%d %H:%M} UTC", zones)
    print("ok", out)

if __name__ == "__main__":
    main()
