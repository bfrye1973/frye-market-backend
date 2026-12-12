#!/usr/bin/env python3
"""Engine 25 10m cards — turn scoring (v1 vs v2). Research tool, evidence only.

Question: at ES turns, which card series flipped first, how far was ES from
the low/high when it flipped, and how many flips were false?

Inputs (all local files, nothing downloaded)
  --es-bars FILE      ES 10m candles: JSON list of {t (ms or ISO), o, h, l, c}.
  --v2-dir DIR        v2 shadow readings (*.json, indexCardsV2Shadow@2): 10m and 1h series,
                      plus v1 rules applied to the v2 fetch (a comparator, not live v1).
  --v1-archive DIR    optional: live v1 archive records (engine25.marketInternals10mArchive@1).

Turns are labelled AFTER the fact with a zigzag (reversal >= --reversal points).
That is hindsight labelling for scoring only; the series themselves only use
what was known at each reading time (candle end for v2, publish time for v1).

Flip: a series is BUY-side when value >= 50 + band, SELL-side when <= 50 - band.
A flip is confirmed after --confirm readings in a row on the new side (same as
the Volume Turn add-on: 2). Flip time = when the confirming reading was AVAILABLE (v2 builtAtUtc, v1 publish
time). Readings are deduped by candle; the confirmation run resets on a missing
candle and at each new session.

Per turn (LOW -> flip to BUY, HIGH -> flip to SELL) the first matching flip in
[turn candle end - pre, turn candle end + post] is "caught": lag minutes and ES
points from the extreme (last finished ES close at flip time vs the low/high).
A flip that matches no turn window of its direction is a false flip.
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

BAR_MS = 600_000


def to_ms(v: Any) -> int:
    if isinstance(v, (int, float)):
        return int(v if v > 1e11 else v * 1000)
    return int(datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp() * 1000)


def iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ------------------------------------------------------------------ inputs

def load_es(path: str) -> List[Dict[str, float]]:
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    rows = raw.get("bars", raw) if isinstance(raw, dict) else raw
    out = [{"t": to_ms(r["t"]), "h": float(r["h"]), "l": float(r["l"]), "c": float(r["c"])} for r in rows]
    out.sort(key=lambda r: r["t"])
    return out


def _get(d: Any, path: str):
    for k in path.split("."):
        if not isinstance(d, dict):
            return None
        d = d.get(k)
    return d


V2_SERIES = {
    "v2.all.volumeBuy": "tenMinute.views.all.totals.volumeBuyPct",
    "v2.all.volTimesRvol": "tenMinute.views.all.totals.volumeBuyPctVolTimesRvol",
    "v2.all.rvolDirectional": "tenMinute.views.all.totals.rvolDirectionalPct",
    "v2.all.stocksUp": "tenMinute.views.all.totals.stocksUpPct",
    "v2.sp500.volumeBuy": "tenMinute.views.sp500.totals.volumeBuyPct",
    "v2.sp500.stocksUp": "tenMinute.views.sp500.totals.stocksUpPct",
    "v1rules.all.volumeBuy": "v1RulesOnV2Input.all.totals.advancingVolumeSharePct",
    "v1rules.all.momentum": "v1RulesOnV2Input.all.totals.momentum_pct",
}
V2_HOURLY_SERIES = {
    "v2h.all.volumeBuy": "oneHour.views.all.totals.volumeBuyPct",
    "v2h.all.stocksUp": "oneHour.views.all.totals.stocksUpPct",
}
V1_ARCHIVE_SERIES = {
    "v1live.volumeBuy": "advancingVolumeShare",
    "v1live.stocksUp": "advancingBreadthPct",
}
SCHEMAS_V2 = ("engine25.tenMinCardsV2Shadow@1", "engine25.indexCardsV2Shadow@2")


def candle_of_publish(ms: int) -> int:
    """Last finished 10m candle start at a publish time (what that reading could see)."""
    return (ms // BAR_MS) * BAR_MS - BAR_MS


def first_published(r: Dict[str, Any]) -> Dict[str, Any]:
    """Score what was known FIRST for a candle (no backdating of later revisions)."""
    prior = r.get("priorRevisions") or []
    return prior[0] if prior else r


def load_v2(dir_: str, hourly: bool = False) -> Dict[str, List[Tuple[int, float, int]]]:
    """Series of (availableAtMs, value, candleStartMs). One reading per candle (earliest build)."""
    by_candle: Dict[str, Dict[str, Any]] = {}
    for p in sorted(Path(dir_).rglob("*.json")):
        try:
            r = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        if r.get("schema") not in SCHEMAS_V2 or first_published(r).get("status") != "OK":
            continue
        ten = r.get("tenMinute") or {}
        k = ten.get("candleStartUtc") or r.get("candleStartUtc")
        if k and (k not in by_candle or r.get("builtAtUtc", "") < by_candle[k].get("builtAtUtc", "")):
            by_candle[k] = r
    names = V2_HOURLY_SERIES if hourly else V2_SERIES
    out: Dict[str, List[Tuple[int, float, int]]] = {n: [] for n in names}
    for k in sorted(by_candle):
        r = first_published(by_candle[k])
        avail = to_ms((r.get("publication") or {}).get("publishedAtUtc") or r.get("builtAtUtc") or k)
        for name, path in names.items():
            v = _get(r, path)
            if isinstance(v, (int, float)) and (not hourly or r.get("oneHour")):
                out[name].append((avail, float(v), to_ms(k)))
    return out


def load_v1_archive(dir_: str) -> Dict[str, List[Tuple[int, float, int]]]:
    """Live v1 archive, deduped by the candle each publish could see (earliest publish kept).
    v1 has no candle id: the candle is INFERRED from publish time (labelled in the report)."""
    by_candle: Dict[int, Dict[str, Any]] = {}
    for p in sorted(Path(dir_).rglob("*.json")):
        try:
            r = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        if r.get("schema") != "engine25.marketInternals10mArchive@1" or not r.get("sourceTimestamp"):
            continue
        t = to_ms(r["sourceTimestamp"])
        c = candle_of_publish(t)
        if c not in by_candle or t < to_ms(by_candle[c]["sourceTimestamp"]):
            by_candle[c] = r
    out: Dict[str, List[Tuple[int, float, int]]] = {n: [] for n in V1_ARCHIVE_SERIES}
    for c in sorted(by_candle):
        r = by_candle[c]
        for name, key in V1_ARCHIVE_SERIES.items():
            v = r.get(key)
            if isinstance(v, (int, float)):
                out[name].append((to_ms(r["sourceTimestamp"]), float(v), c))
    return out


# ------------------------------------------------------------------ turns

def find_turns(bars: List[Dict[str, float]], reversal: float) -> List[Dict[str, Any]]:
    """Zigzag on finished ES 10m candles (hindsight labels for scoring only).
    The day's opening extreme is not a turn; a turn is a high (low) followed by
    a move of >= `reversal` points the other way."""
    if not bars:
        return []
    turns: List[Dict[str, Any]] = []
    mode: Optional[str] = None  # "up" = tracking a high, "down" = tracking a low
    hi = lo = bars[0]
    for b in bars[1:]:
        if mode is None:
            if b["h"] > hi["h"]:
                hi = b
            if b["l"] < lo["l"]:
                lo = b
            if hi["h"] - lo["l"] >= reversal:
                mode = "down" if lo["t"] > hi["t"] else "up"
            continue
        if mode == "up":
            if hi["h"] - b["l"] >= reversal and hi["t"] < b["t"]:
                turns.append({"kind": "HIGH", "t": hi["t"], "price": hi["h"]})
                mode, lo = "down", b
            elif b["h"] > hi["h"]:
                hi = b
        else:
            if b["h"] - lo["l"] >= reversal and lo["t"] < b["t"]:
                turns.append({"kind": "LOW", "t": lo["t"], "price": lo["l"]})
                mode, hi = "up", b
            elif b["l"] < lo["l"]:
                lo = b
    return turns


# ------------------------------------------------------------------ flips

def find_flips(series, band: float, confirm: int, step_ms: int = BAR_MS) -> List[Dict[str, Any]]:
    """series: (availableAtMs, value, candleStartMs). The confirmation run resets when a
    candle is missing; the side state resets at a new session day (gap > 6 h)."""
    flips = []
    state: Optional[str] = None
    run_side: Optional[str] = None
    run = 0
    prev_c = None
    for row in series:
        t, v = row[0], row[1]
        c = row[2] if len(row) > 2 else t
        if prev_c is not None:
            gap = c - prev_c
            if gap > 6 * 3600_000:
                state, run_side, run = None, None, 0
            elif gap > step_ms:
                run_side, run = None, 0
        prev_c = c
        side = "BUY" if v >= 50 + band else ("SELL" if v <= 50 - band else None)
        if side is None:
            run_side, run = None, 0
            continue
        run = run + 1 if side == run_side else 1
        run_side = side
        if run >= confirm and side != state:
            if state is not None:
                flips.append({"t": t, "to": side, "value": v})
            state = side
    return flips


def es_close_at(bars: List[Dict[str, float]], t_ms: int) -> Optional[float]:
    """Last ES close finished at or before t_ms."""
    last = None
    for b in bars:
        if b["t"] + BAR_MS <= t_ms:
            last = b["c"]
        else:
            break
    return last


def score_series(name: str, series, turns, es, band, confirm, pre_min, post_min, step_ms=BAR_MS):
    flips = find_flips(series, band, confirm, step_ms)
    used = set()
    per_turn = []
    for tr in turns:
        want = "BUY" if tr["kind"] == "LOW" else "SELL"
        end = tr["t"] + BAR_MS
        lo, hi = end - pre_min * 60_000, end + post_min * 60_000
        hit = next((i for i, f in enumerate(flips) if f["to"] == want and lo <= f["t"] <= hi), None)
        row = {"turn": tr["kind"], "turnUtc": iso(tr["t"]), "price": tr["price"], "caught": hit is not None}
        if hit is not None:
            used.add(hit)
            f = flips[hit]
            px = es_close_at(es, f["t"])
            row.update({"flipUtc": iso(f["t"]), "lagMin": round((f["t"] - end) / 60_000, 1),
                        "pointsFromExtreme": (round(px - tr["price"], 2) if px is not None and want == "BUY"
                                              else round(tr["price"] - px, 2) if px is not None else None)})
        per_turn.append(row)
    for i, f in enumerate(flips):
        if i in used:
            continue
        want_kind = "LOW" if f["to"] == "BUY" else "HIGH"
        if any(tr["kind"] == want_kind and tr["t"] + BAR_MS - pre_min * 60_000 <= f["t"] <= tr["t"] + BAR_MS + post_min * 60_000
               for tr in turns):
            used.add(i)  # a later repeat flip inside a caught window: not false, not first
    false_flips = [f for i, f in enumerate(flips) if i not in used]
    caught = [r for r in per_turn if r["caught"]]
    lags = [r["lagMin"] for r in caught]
    pts = [r["pointsFromExtreme"] for r in caught if r.get("pointsFromExtreme") is not None]
    return {
        "series": name, "readings": len(series), "flips": len(flips),
        "turns": len(turns), "turnsCaught": len(caught),
        "medianLagMin": statistics.median(lags) if lags else None,
        "medianPointsFromExtreme": statistics.median(pts) if pts else None,
        "missedTurns": len(turns) - len(caught),
        "falseFlips": len(false_flips),
        "falseFlipTimesUtc": [iso(f["t"]) for f in false_flips],
        "perTurn": per_turn,
    }


def first_flipper(results: List[Dict[str, Any]], turns) -> List[Dict[str, Any]]:
    out = []
    for i, tr in enumerate(turns):
        best = None
        for r in results:
            row = r["perTurn"][i]
            if row["caught"] and (best is None or row["lagMin"] < best[1]):
                best = (r["series"], row["lagMin"])
        out.append({"turn": tr["kind"], "turnUtc": iso(tr["t"]), "first": best[0] if best else None,
                    "lagMin": best[1] if best else None})
    return out


def score(es, series_map, reversal=15.0, band=5.0, confirm=2,
          pre_min=30, post_min=90, window: Optional[Tuple[int, int]] = None):
    if window:
        es = [b for b in es if window[0] <= b["t"] < window[1]]
    turns = find_turns(es, reversal)
    results = [score_series(n, s, turns, es, band, confirm, pre_min, post_min,
                            3600_000 if n.startswith("v2h.") else BAR_MS)
               for n, s in series_map.items() if s]
    return {"schema": "engine25.tenMinTurnScore@1", "evidenceOnly": True,
            "notes": ["v1live.* candles are inferred from publish time",
                      "v2 values are the first published revision; flip time = publication time"],
            "params": {"reversalPts": reversal, "band": band, "confirm": confirm,
                       "preMin": pre_min, "postMin": post_min},
            "turns": [{"kind": t["kind"], "utc": iso(t["t"]), "price": t["price"]} for t in turns],
            "firstToFlip": first_flipper(results, turns),
            "series": results}


def to_markdown(rep: Dict[str, Any]) -> str:
    lines = ["| series | readings | turns caught | missed | median lag (min) | median pts from low/high | false flips | flips |",
             "|---|---|---|---|---|---|---|---|"]
    for r in rep["series"]:
        lines.append(f"| {r['series']} | {r['readings']} | {r['turnsCaught']}/{r['turns']} | {r['missedTurns']} | {r['medianLagMin']} | "
                     f"{r['medianPointsFromExtreme']} | {r['falseFlips']} | {r['flips']} |")
    lines += ["", "| turn | time UTC | first to flip | lag (min) |", "|---|---|---|---|"]
    for f in rep["firstToFlip"]:
        lines.append(f"| {f['turn']} | {f['turnUtc']} | {f['first'] or '—'} | {f['lagMin'] if f['lagMin'] is not None else '—'} |")
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--es-bars", required=True)
    ap.add_argument("--v2-dir")
    ap.add_argument("--v1-archive")
    ap.add_argument("--reversal", type=float, default=15.0)
    ap.add_argument("--band", type=float, default=5.0)
    ap.add_argument("--confirm", type=int, default=2)
    ap.add_argument("--pre-min", type=int, default=30)
    ap.add_argument("--post-min", type=int, default=90)
    ap.add_argument("--out-json")
    ap.add_argument("--out-md")
    a = ap.parse_args(argv)
    es = load_es(a.es_bars)
    series: Dict[str, List[Tuple[int, float]]] = {}
    if a.v2_dir:
        series.update(load_v2(a.v2_dir))
        series.update(load_v2(a.v2_dir, hourly=True))
    if a.v1_archive:
        series.update(load_v1_archive(a.v1_archive))
    if not any(series.values()):
        print("no readings found", file=sys.stderr)
        return 2
    rep = score(es, series, a.reversal, a.band, a.confirm, a.pre_min, a.post_min)
    md = to_markdown(rep)
    if a.out_json:
        Path(a.out_json).write_text(json.dumps(rep, indent=1), encoding="utf-8")
    if a.out_md:
        Path(a.out_md).write_text(md, encoding="utf-8")
    print(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
