#!/usr/bin/env python3
"""Engine 22 Wave Analyst chart (issue #520): wave-read-inputs JSON -> PNG.

Usage (isolated mode, no local imports):
    python3 -I services/core/scripts/engine22DrawWaveReadChart.py <wave-read-inputs.json> <out.png>

Draws, from the JSON only (no network, no other files):
  - 10m candles (left) and 1h candles (right), closed bars only;
  - Engine 26 zone band and midline;
  - Engine 22 Fib levels in the visible range (green = TOUCHED, grey = WATCH);
  - owner anchors with labels (superseded anchors skipped);
  - owner key lines: B high, hard floor, invalidation, early warning, W3 high, W4 A low;
  - Engine 18 level states (thin dotted, when available);
  - confirmed swing labels (HH / LH / HL / LL).
Research only: a picture of the inputs, never a trade signal.
"""
import json
import sys
from datetime import datetime, timezone, timedelta

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Rectangle  # noqa: E402
from matplotlib.transforms import blended_transform_factory  # noqa: E402

AZ = timezone(timedelta(hours=-7))
UP, DOWN = "#2f7d4f", "#b3403a"
TOUCHED, WATCH = "#1f9d55", "#8a8f98"
ZONE, MID = "#3b82c4", "#1d5f99"
KEY_STYLE = {
    "B_HIGH": ("#d97706", "-", 1.6),
    "HARD_FLOOR": ("#b91c1c", "-", 1.8),
    "INVALIDATION": ("#b91c1c", "--", 1.4),
    "EARLY_WARNING": ("#a16207", ":", 1.2),
    "W3_HIGH": ("#4b5563", "-.", 1.1),
    "W4_A_LOW": ("#4b5563", "-.", 1.1),
}
E18 = "#7c3aed"


def num(x):
    try:
        v = float(x)
        return v if v == v else None
    except (TypeError, ValueError):
        return None


def parse_t(s):
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except ValueError:
        return None


def candles(rows, fallback_rows):
    """Rows with o/h/l/c; open falls back to the previous close (flagged) when the JSON has none."""
    src = rows if rows else fallback_rows
    out, prev_c, open_guessed = [], None, False
    for r in src or []:
        h, l, c = num(r.get("h")), num(r.get("l")), num(r.get("c"))
        if h is None or l is None or c is None:
            continue
        o = num(r.get("o"))
        if o is None:
            o = prev_c if prev_c is not None else c
            open_guessed = True
        out.append({"t": parse_t(r.get("time")), "o": o, "h": h, "l": l, "c": c, "timeAz": r.get("timeAz") or ""})
        prev_c = c
    return out, open_guessed


def fib_levels(fib):
    out = []
    for deg in ("micro", "submicro", "intermediate"):
        d = (fib or {}).get(deg) or {}
        if d.get("status") == "UNAVAILABLE":
            continue
        maps = [("", d.get("levels")), ("ret ", d.get("retracementLevels"))]
        sc = d.get("scenarios") or {}
        s1, s2 = sc.get("w4AbcBuilding") or {}, sc.get("w4CompleteW5Up") or {}
        if s1 and s1.get("status") != "NOT_CHOSEN":
            if not (s1.get("bHigh") or {}).get("locked"):
                maps.append(("B-up ", s1.get("bUpLevels")))
            maps.append(("C ", (s1.get("cTargets") or {}).get("levels")))
        if s2 and s2.get("status") != "NOT_CHOSEN":
            maps.append(("W5 ", s2.get("w5Levels")))
        for prefix, levels in maps:
            for l in levels or []:
                p = num(l.get("price"))
                if p is None:
                    continue
                ratio = num(l.get("ratio"))
                name = f"{deg} {prefix}{ratio:g}" if ratio is not None else f"{deg} {prefix}{l.get('key')}"
                out.append({"price": p, "touched": l.get("status") == "TOUCHED", "label": name,
                            "conf": l.get("confluence") == "HIGH_CONFLUENCE"})
    return out


def anchor_time(a):
    d, t = a.get("dateAz"), a.get("timeAz")
    if not d or not t:
        return None
    try:
        return datetime.fromisoformat(f"{d}T{t[:5]}:00").replace(tzinfo=AZ)
    except ValueError:
        return None


def nearest_index(bars, when, bar_minutes):
    if when is None:
        return None
    for i, b in enumerate(bars):
        if b["t"] is not None and b["t"] <= when < b["t"] + timedelta(minutes=bar_minutes):
            return i
    return None


def draw_candles(ax, bars):
    for i, b in enumerate(bars):
        color = UP if b["c"] >= b["o"] else DOWN
        ax.vlines(i, b["l"], b["h"], color=color, linewidth=1)
        lo, hi = min(b["o"], b["c"]), max(b["o"], b["c"])
        ax.add_patch(Rectangle((i - 0.32, lo), 0.64, max(hi - lo, 0.05), facecolor=color, edgecolor=color, linewidth=0.6))
    step = max(1, len(bars) // 8)
    ticks = list(range(0, len(bars), step))
    ax.set_xticks(ticks)
    ax.set_xticklabels([bars[i]["timeAz"][5:] for i in ticks], rotation=35, ha="right", fontsize=7)
    ax.set_xlim(-1, len(bars) + 0.5)


def spread(items, min_gap):
    """De-overlap right-margin labels: items sorted by y get at least min_gap apart."""
    items = sorted(items, key=lambda x: x[0])
    placed = []
    for y, text, color in items:
        if placed and y - placed[-1][0] < min_gap:
            y = placed[-1][0] + min_gap
        placed.append((y, text, color))
    return placed


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    with open(argv[1], encoding="utf-8") as f:
        d = json.load(f)
    if d.get("status") != "OK":
        print(f"wave-read-inputs status {d.get('status')}: {d.get('reason')}")
        return 1
    pa = d.get("priceAction") or {}
    pab = pa.get("bars") or {}
    bars = d.get("bars") or {}
    b10, g10 = candles(pab.get("tenMinute"), bars.get("tenMinute"))
    b1h, g1h = candles(pab.get("oneHour"), bars.get("oneHour"))
    if not b10:
        print("no closed 10m bars in the input")
        return 1

    zone = d.get("engine26Zone") or {}
    key_lines = [k for k in pa.get("keyLines") or [] if num(k.get("price")) is not None]
    # y range: all candles plus the owner key lines (B high, floor, invalidation stay on the chart).
    ys = [b["h"] for b in b10 + b1h] + [b["l"] for b in b10 + b1h]
    ys += [num(k["price"]) for k in key_lines if k.get("kind") in ("B_HIGH", "HARD_FLOOR", "INVALIDATION")]
    if zone.get("status") == "OK":
        ys += [num(zone.get("low")), num(zone.get("high"))]
    ys = [y for y in ys if y is not None]
    pad = (max(ys) - min(ys)) * 0.04 + 1
    ylo, yhi = min(ys) - pad, max(ys) + pad

    fig, (ax10, ax1h) = plt.subplots(1, 2, figsize=(16, 9), sharey=True, gridspec_kw={"width_ratios": [2.2, 1]})
    fig.subplots_adjust(left=0.05, right=0.80, top=0.90, bottom=0.10, wspace=0.04)
    labels = []

    for ax in (ax10, ax1h):
        ax.grid(axis="y", color="#e5e7eb", linewidth=0.6)
        ax.set_facecolor("white")
        if zone.get("status") == "OK" and num(zone.get("low")) is not None:
            ax.axhspan(num(zone["low"]), num(zone["high"]), color=ZONE, alpha=0.10, linewidth=0)
            if num(zone.get("midline")) is not None:
                ax.axhline(num(zone["midline"]), color=MID, linestyle="--", linewidth=1)
        for lv in fib_levels(d.get("fibLevels")):
            if ylo <= lv["price"] <= yhi:
                ax.axhline(lv["price"], color=TOUCHED if lv["touched"] else WATCH,
                           linewidth=1.3 if lv["touched"] else 0.8, alpha=0.9)
        for k in key_lines:
            color, style, width = KEY_STYLE.get(k.get("kind"), ("#374151", "-", 1))
            p = num(k["price"])
            if ylo <= p <= yhi:
                ax.axhline(p, color=color, linestyle=style, linewidth=width)
        e18 = d.get("engine18Levels") or {}
        if e18.get("status") == "OK":
            for lv in e18.get("levels") or []:
                p = num(lv.get("level"))
                if p is not None and ylo <= p <= yhi:
                    ax.axhline(p, color=E18, linestyle=(0, (1, 2)), linewidth=1)

    # Right-margin labels (once).
    if zone.get("status") == "OK" and num(zone.get("midline")) is not None:
        labels.append((num(zone["midline"]), f"E26 zone mid {num(zone['midline']):.2f} ({num(zone['low']):.2f}-{num(zone['high']):.2f})", MID))
    for lv in fib_levels(d.get("fibLevels")):
        if ylo <= lv["price"] <= yhi:
            tag = "TOUCHED" if lv["touched"] else "watch"
            labels.append((lv["price"], f"{lv['label']} {lv['price']:.2f} {tag}{' HIGH CONF' if lv['conf'] else ''}",
                           TOUCHED if lv["touched"] else WATCH))
    for k in key_lines:
        p = num(k["price"])
        if ylo <= p <= yhi:
            color = KEY_STYLE.get(k.get("kind"), ("#374151",))[0]
            labels.append((p, f"{k['degree']} {k['kind'].replace('_', ' ')} {p:.2f}", color))
    e18 = d.get("engine18Levels") or {}
    if e18.get("status") == "OK":
        for lv in e18.get("levels") or []:
            p = num(lv.get("level"))
            if p is not None and ylo <= p <= yhi:
                labels.append((p, f"E18 {lv.get('text') or p}", E18))
    trans = blended_transform_factory(ax1h.transAxes, ax1h.transData)
    for y, text, color in spread(labels, (yhi - ylo) * 0.021):
        ax1h.text(1.02, y, text[:70], transform=trans, fontsize=6.8, color=color, va="center", clip_on=False)

    draw_candles(ax10, b10)
    draw_candles(ax1h, b1h)
    ax10.set_ylim(ylo, yhi)

    # Swing labels.
    for ax, bars_, key, minutes in ((ax10, b10, "tenMinute", 10), (ax1h, b1h, "oneHour", 60)):
        for s in ((pa.get("swings") or {}).get(key) or {}).get("swings") or []:
            i = nearest_index(bars_, parse_t(s.get("time")), minutes)
            p = num(s.get("price"))
            if i is None or p is None or s.get("label") == "FIRST":
                continue
            high = s.get("type") == "HIGH"
            ax.annotate(f"{s['label']}\n{p:.2f}", (i, p), xytext=(0, 9 if high else -9), textcoords="offset points",
                        ha="center", va="bottom" if high else "top", fontsize=6.5, color="#111827", fontweight="bold")

    # Owner anchors in the visible window (superseded skipped).
    for a in (d.get("ownerAnchors") or {}).get("anchors") or []:
        p = num(a.get("price"))
        if p is None or a.get("status") == "SUPERSEDED" or not (ylo <= p <= yhi):
            continue
        name = a.get("label") or a.get("wave") or a.get("id")
        for ax, bars_, minutes in ((ax10, b10, 10), (ax1h, b1h, 60)):
            i = nearest_index(bars_, anchor_time(a), minutes)
            if i is None:
                continue
            ax.plot([i], [p], marker="D", markersize=6, color="#111827", zorder=5)
            ax.annotate(f"{a.get('degree') or ''} {name} {p:.2f}", (i, p), xytext=(6, 0), textcoords="offset points",
                        fontsize=6.5, color="#111827", va="center",
                        bbox={"boxstyle": "round,pad=0.15", "fc": "white", "ec": "#9ca3af", "lw": 0.5})

    sub = ((d.get("fibLevels") or {}).get("submicro") or {})
    head = sub.get("headline") or sub.get("stage") or ""
    seq = ((pa.get("swings") or {}).get("tenMinute") or {}).get("sequence") or "no swing run"
    zp = pa.get("engine26Zone") or {}
    zpos = (f"zone pos {zp.get('position')}" if zp.get("relation") == "INSIDE" else f"zone {zp.get('relation', 'n/a')}") if zp.get("status") == "OK" else "zone n/a"
    ref = (pa.get("reference") or {}).get("price")
    fig.suptitle(f"ES wave read inputs {d.get('asOfAz', '')} AZ | last closed 10m {ref} | {zpos}\n{head}", fontsize=11)
    note = f"10m swings: {seq}"
    if g10 or g1h:
        note += " | open missing in JSON: candle open = previous close"
    fig.text(0.05, 0.02, note + " | research only, no trade permission", fontsize=8, color="#374151")
    ax10.set_title("10m (closed)", fontsize=9)
    ax1h.set_title("1h (closed, from 10m)", fontsize=9)
    fig.savefig(argv[2], dpi=110)
    print(argv[2])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
