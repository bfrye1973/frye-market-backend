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
the Volume Turn add-on: 2). THIN rule (#805): a v2 reading whose view status or
the metric's own status is not OK cannot confirm a flip and breaks the run. Flip time = when the confirming reading was AVAILABLE (v2 builtAtUtc, v1 publish
time). Readings are deduped by candle; the confirmation run resets on a missing
candle and at each new session.

Per turn (LOW -> flip to BUY, HIGH -> flip to SELL) the first matching flip in
[turn candle end - pre, turn candle end + post] is "caught": lag minutes and ES
points from the extreme (last finished ES close at flip time vs the low/high).
A flip that matches no turn window of its direction is a false flip.

Turn sequence (#814, owner thesis): (a) the 1h weakens first (1h stocksUpPct or volumeBuyPct
moves >= --weaken-pts toward 50 over the last 2 completed hours while ES makes a new extreme
in the prior direction), then (b) a 10m burst (unusualVolume >= 2x the median of the prior 6
readings AND a confirmed volumeBuyPct or rvolDirectionalPct flip within 2 candles). Reports
sequence caught / missed / false alarms and median lead (minutes, ES points). See score_sequence.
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


def _v2_by_candle(dir_: str) -> Dict[str, Dict[str, Any]]:
    """v2 readings with run status OK, one per 10m candle (earliest build), first published revision."""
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
    return {k: first_published(by_candle[k]) for k in sorted(by_candle)}


def _avail_ms(r: Dict[str, Any], k: str) -> int:
    return to_ms((r.get("publication") or {}).get("publishedAtUtc") or r.get("builtAtUtc") or k)


def metric_ok(totals: Any, metric: str) -> bool:
    """THIN rule (#805): a reading confirms a flip only when its view status AND the metric's own
    status are OK. Readings without a status (v1 comparators) are eligible."""
    if not isinstance(totals, dict):
        return False
    if totals.get("status") not in (None, "OK"):
        return False
    ms_ = totals.get("metricStatus")
    return not (isinstance(ms_, dict) and ms_.get(metric) not in (None, "OK"))


def load_v2(dir_: str, hourly: bool = False) -> Dict[str, List[Tuple[int, float, int, bool]]]:
    """Series of (availableAtMs, value, candleStartMs, eligible). One reading per candle (earliest
    build). eligible=False (view or metric status not OK) breaks a flip's confirmation run."""
    names = V2_HOURLY_SERIES if hourly else V2_SERIES
    out: Dict[str, List[Tuple[int, float, int, bool]]] = {n: [] for n in names}
    for k, r in _v2_by_candle(dir_).items():
        avail = _avail_ms(r, k)
        for name, path in names.items():
            v = _get(r, path)
            if isinstance(v, (int, float)) and (not hourly or r.get("oneHour")):
                parent, metric = path.rsplit(".", 1)
                out[name].append((avail, float(v), to_ms(k), metric_ok(_get(r, parent), metric)))
    return out


SEQ_METRICS = ("stocksUpPct", "volumeBuyPct", "rvolDirectionalPct")


def load_v2_readings(dir_: str, view: str = "all") -> Dict[str, List[Dict[str, Any]]]:
    """Per-reading view totals for the turn-sequence scorer: time, candle, view status,
    metricStatus, weightedStatus, unusualVolume and the SEQ_METRICS values (None if missing)."""
    out: Dict[str, List[Dict[str, Any]]] = {"tenMinute": [], "oneHour": []}
    for k, r in _v2_by_candle(dir_).items():
        avail, c = _avail_ms(r, k), to_ms(k)
        for tf in out:
            tot = _get(r, f"{tf}.views.{view}.totals")
            if not isinstance(tot, dict):
                continue
            row = {"t": avail, "c": c, "status": tot.get("status"),
                   "durationMinutes": (r.get(tf) or {}).get("durationMinutes"),
                   "partial": bool((r.get(tf) or {}).get("partial")),
                   "metricStatus": tot.get("metricStatus") or {},
                   "weightedStatus": tot.get("weightedStatus"),
                   "unusualVolume": tot.get("unusualVolume")}
            for m in SEQ_METRICS:
                v = tot.get(m)
                row[m] = float(v) if isinstance(v, (int, float)) else None
            out[tf].append(row)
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
    """series: (availableAtMs, value, candleStartMs[, eligible]). The confirmation run resets when a
    candle is missing or a reading is not eligible (THIN rule); the side state resets at a new
    session day (gap > 6 h)."""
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
        if len(row) > 3 and not row[3]:
            run_side, run = None, 0  # THIN / DEGRADED / UNAVAILABLE reading: not eligible to confirm
            continue
        side = "BUY" if v >= 50 + band else ("SELL" if v <= 50 - band else None)
        if side is None:
            run_side, run = None, 0
            continue
        run = run + 1 if side == run_side else 1
        run_side = side
        if run >= confirm and side != state:
            if state is not None:
                flips.append({"t": t, "to": side, "value": v, "c": c})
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


# ------------------------------------------------------------------ owner's turn sequence (#814)
# Thesis (owner, Dec 12): before an ES turn the 1h weakens first, then the 10m shows a burst.
# TOP = a HIGH turn (prior direction up); BOTTOM = a LOW turn (prior direction down).

SEQ_DEFAULTS = {"weakenPts": 10.0, "weakenHours": 2, "extremeLookbackMin": 120,
                "burstMult": 2.0, "burstPrior": 6, "burstFloor": 5.0, "burstFlipCandles": 2,
                "seqPreMin": 240, "burstPostMin": 20}
WEAKEN_METRICS = ("stocksUpPct", "volumeBuyPct")
BURST_FLIP_METRICS = ("volumeBuyPct", "rvolDirectionalPct")


def _es_new_extreme(es, side: str, w_start: int, w_end: int, lookback_ms: int) -> bool:
    """ES made a new extreme in the prior direction: the high (TOP) / low (BOTTOM) of ES candles
    finished in (w_start, w_end] beats every candle finished in (w_start - lookback, w_start]."""
    win = [b for b in es if w_start < b["t"] + BAR_MS <= w_end]
    prior = [b for b in es if w_start - lookback_ms < b["t"] + BAR_MS <= w_start]
    if not win or not prior:
        return False
    if side == "TOP":
        return max(b["h"] for b in win) > max(b["h"] for b in prior)
    return min(b["l"] for b in win) < min(b["l"] for b in prior)


def find_weakens(hourly: List[Dict[str, Any]], es, cfg=SEQ_DEFAULTS) -> List[Dict[str, Any]]:
    """(a) 1h weakens: over the last `weakenHours` completed hours a 1h value moved >= weakenPts
    toward 50 from its side (TOP: started > 50 and fell; BOTTOM: started < 50 and rose; it may
    cross 50) while ES made a new extreme in the prior direction. All readings in the span must be
    contiguous hours of one session and OK (view + metric status; THIN rule). spanMinutes records the
    minutes actually covered (90 when the 30-min closing hour is in the span; partialHourInSpan)."""
    out = []
    n = int(cfg["weakenHours"])
    for i in range(n, len(hourly)):
        span = hourly[i - n:i + 1]
        if any(b["c"] - a["c"] > 3600_000 for a, b in zip(span, span[1:])):
            continue
        for m in WEAKEN_METRICS:
            if not all(metric_ok(r, m) and r.get(m) is not None for r in span):
                continue
            v0, v1 = span[0][m], span[-1][m]
            side = "TOP" if v0 > 50 and v0 - v1 >= cfg["weakenPts"] else (
                "BOTTOM" if v0 < 50 and v1 - v0 >= cfg["weakenPts"] else None)
            if side and _es_new_extreme(es, side, span[0]["t"], span[-1]["t"], cfg["extremeLookbackMin"] * 60_000):
                dur = [x.get("durationMinutes") or 60 for x in span[1:]]
                out.append({"t": span[-1]["t"], "side": side, "metric": m, "from": v0, "to": v1,
                            "spanMinutes": sum(dur),
                            "partialHourInSpan": any(x.get("partial") for x in span[1:])})
    out.sort(key=lambda e: e["t"])
    return out


def find_bursts(ten: List[Dict[str, Any]], band: float, confirm: int, cfg=SEQ_DEFAULTS) -> List[Dict[str, Any]]:
    """(b) 10m burst EVENTS. A reading qualifies when it is OK (view status, and weightedStatus when
    published), unusualVolume >= burstMult x max(median of the prior OK readings of the same session
    -- up to burstPrior, fewer early in the session, none -> 0 --, burstFloor), AND a confirmed flip of
    volumeBuyPct or rvolDirectionalPct has its confirming candle within burstFlipCandles candles.
    Qualifying readings of one side within burstFlipCandles candles of each other form ONE event, any
    metric; event time = its first qualifying availability (later of burst reading and flip).
    Flip BUY -> BOTTOM, SELL -> TOP."""
    flips = []
    for m in BURST_FLIP_METRICS:
        series = [(r["t"], r[m], r["c"], metric_ok(r, m)) for r in ten if r.get(m) is not None]
        flips += [dict(f, metric=m) for f in find_flips(series, band, confirm)]
    quals = []
    hist: List[float] = []
    prev_c = None
    win = cfg["burstFlipCandles"] * BAR_MS
    for r in ten:
        if prev_c is not None and r["c"] - prev_c > 6 * 3600_000:
            hist = []
        prev_c = r["c"]
        u = r.get("unusualVolume")
        ok = (r.get("status") == "OK" and r.get("weightedStatus") in (None, "OK")
              and isinstance(u, (int, float)))
        if not ok:
            continue
        prior = hist[-int(cfg["burstPrior"]):]
        hist.append(float(u))
        med = statistics.median(prior) if prior else 0.0
        if u < cfg["burstMult"] * max(med, cfg["burstFloor"]):
            continue
        for f in flips:
            if abs(f["c"] - r["c"]) <= win:
                quals.append({"t": max(f["t"], r["t"]), "c": r["c"], "side": "BOTTOM" if f["to"] == "BUY" else "TOP",
                              "burstT": r["t"], "u": u, "med": med, "flipT": f["t"], "metric": f["metric"]})
    out: List[Dict[str, Any]] = []
    for side in ("TOP", "BOTTOM"):
        ev = None
        for q in sorted((q for q in quals if q["side"] == side), key=lambda q: (q["c"], q["t"])):
            if ev is not None and q["c"] - ev["_lastC"] <= win:
                ev["_lastC"] = max(ev["_lastC"], q["c"])
                ev["t"] = min(ev["t"], q["t"])
                ev["_q"].append(q)
                continue
            ev = {"side": side, "t": q["t"], "_lastC": q["c"], "_q": [q]}
            out.append(ev)
    for ev in out:
        qs = ev.pop("_q")
        ev.pop("_lastC")
        first = min(qs, key=lambda q: q["t"])
        ev.update({"burstUtc": iso(first["burstT"]), "unusualVolume": max(q["u"] for q in qs),
                   "priorMedian": first["med"], "flipUtc": iso(first["flipT"]), "flipMetric": first["metric"],
                   "flipMetrics": sorted({q["metric"] for q in qs}),
                   "qualifyingReadings": len({q["burstT"] for q in qs})})
    out.sort(key=lambda e: e["t"])
    return out


def _pts(es, t_ms: int, tr) -> Optional[float]:
    px = es_close_at(es, t_ms)
    if px is None:
        return None
    d = tr["price"] - px if tr["kind"] == "HIGH" else px - tr["price"]
    return round(float(d), 2)


def score_sequence(es, readings: Dict[str, List[Dict[str, Any]]], band=5.0, confirm=2,
                   reversal=15.0, cfg=None, turns=None) -> Dict[str, Any]:
    """Per ES turn, window start = max(turn end - seqPreMin, end of the previous opposite turn).
    (a) 1h weaken in [start, turn end]; (b) 10m burst event in [start, turn end + burstPostMin];
    held = a before b; strict = b also by turn end. Each weaken and burst event is credited to at
    most one turn (the first eligible). wrongOrder = both present but every burst before the weaken.
    Lead = turn candle end - time; points = ES points from the turn's low/high at that time.
    Firing = a burst event with a same-side weaken in the prior seqPreMin; false alarm = a firing
    that falls in no same-side turn window after a weaken of that window."""
    cfg = dict(SEQ_DEFAULTS, **(cfg or {}))
    turns = find_turns(es, reversal) if turns is None else turns
    weakens = find_weakens(readings.get("oneHour") or [], es, cfg)
    bursts = find_bursts(readings.get("tenMinute") or [], band, confirm, cfg)
    pre, post = cfg["seqPreMin"] * 60_000, cfg["burstPostMin"] * 60_000
    used_w, used_b = set(), set()
    per_turn, windows = [], []
    for k, tr in enumerate(turns):
        side = "TOP" if tr["kind"] == "HIGH" else "BOTTOM"
        end = tr["t"] + BAR_MS
        prev = next((p for p in reversed(turns[:k]) if p["kind"] != tr["kind"]), None)
        start = max(end - pre, prev["t"] + BAR_MS if prev else end - pre)
        windows.append((side, start, end))
        ws = [i for i, w in enumerate(weakens) if i not in used_w and w["side"] == side and start <= w["t"] <= end]
        bs = [i for i, b in enumerate(bursts) if i not in used_b and b["side"] == side and start <= b["t"] <= end + post]
        a = weakens[ws[0]] if ws else None
        b_after = [i for i in bs if a and bursts[i]["t"] > a["t"]]
        bi = b_after[0] if b_after else (bs[0] if bs else None)
        b = bursts[bi] if bi is not None else None
        if ws:
            used_w.add(ws[0])
        if bi is not None:
            used_b.add(bi)
        held = bool(a and b_after)
        row = {"turn": tr["kind"], "turnUtc": iso(tr["t"]), "price": tr["price"], "windowStartUtc": iso(start),
               "weakened": a is not None, "burst": b is not None, "sequenceHeld": held,
               "sequenceHeldStrict": held and b["t"] <= end,
               "wrongOrder": bool(a and bs and not b_after)}
        if a:
            row["weaken"] = {"utc": iso(a["t"]), "metric": a["metric"], "from": a["from"], "to": a["to"],
                             "spanMinutes": a["spanMinutes"], "partialHourInSpan": a["partialHourInSpan"],
                             "leadMin": round((end - a["t"]) / 60_000, 1), "pointsFromExtreme": _pts(es, a["t"], tr)}
        if b:
            row["burstEvent"] = {"utc": iso(b["t"]), "burstUtc": b["burstUtc"], "flipUtc": b["flipUtc"],
                                 "flipMetric": b["flipMetric"], "flipMetrics": b["flipMetrics"],
                                 "lagMin": round((b["t"] - end) / 60_000, 1),
                                 "pointsFromExtreme": _pts(es, b["t"], tr)}
        per_turn.append(row)
    firings = [b for b in bursts
               if any(w["side"] == b["side"] and b["t"] - pre <= w["t"] < b["t"] for w in weakens)]
    false_alarms = [f for f in firings if not any(
        side == f["side"] and start <= f["t"] <= end + post
        and any(w["side"] == side and start <= w["t"] <= end and w["t"] < f["t"] for w in weakens)
        for side, start, end in windows)]
    held = [r for r in per_turn if r["sequenceHeld"]]
    lead = [-r["burstEvent"]["lagMin"] for r in held]
    pts = [r["burstEvent"]["pointsFromExtreme"] for r in held if r["burstEvent"]["pointsFromExtreme"] is not None]
    wlead = [r["weaken"]["leadMin"] for r in held]
    wpts = [r["weaken"]["pointsFromExtreme"] for r in held if r["weaken"]["pointsFromExtreme"] is not None]
    med = lambda x: statistics.median(x) if x else None  # noqa: E731
    return {"params": cfg, "turns": len(turns),
            "readings": {"tenMinute": len(readings.get("tenMinute") or []), "oneHour": len(readings.get("oneHour") or [])},
            "weakenEvents": len(weakens), "burstEvents": len(bursts), "firings": len(firings),
            "sequenceCaught": len(held), "sequenceMissed": len(turns) - len(held),
            "sequenceCaughtStrict": sum(1 for r in per_turn if r["sequenceHeldStrict"]),
            "wrongOrder": sum(1 for r in per_turn if r["wrongOrder"]),
            "weakenedOnly": sum(1 for r in per_turn if r["weakened"] and not r["burst"]),
            "burstOnly": sum(1 for r in per_turn if r["burst"] and not r["weakened"]),
            "falseAlarms": len(false_alarms), "falseAlarmTimesUtc": [iso(f["t"]) for f in false_alarms],
            "medianLeadMin": med(lead), "medianPointsFromExtreme": med(pts),
            "medianWeakenLeadMin": med(wlead), "medianWeakenPointsFromExtreme": med(wpts),
            "perTurn": per_turn}


def score(es, series_map, reversal=15.0, band=5.0, confirm=2,
          pre_min=30, post_min=90, window: Optional[Tuple[int, int]] = None,
          readings: Optional[Dict[str, List[Dict[str, Any]]]] = None, seq_cfg: Optional[Dict[str, Any]] = None):
    if window:
        es = [b for b in es if window[0] <= b["t"] < window[1]]
        series_map = {n: [x for x in v if window[0] <= (x[2] if len(x) > 2 else x[0]) < window[1]]
                      for n, v in series_map.items()}
        if readings:
            readings = {tf: [x for x in v if window[0] <= x["c"] < window[1]] for tf, v in readings.items()}
    turns = find_turns(es, reversal)
    results = [score_series(n, s, turns, es, band, confirm, pre_min, post_min,
                            3600_000 if n.startswith("v2h.") else BAR_MS)
               for n, s in series_map.items() if s]
    rep = {"schema": "engine25.tenMinTurnScore@1", "evidenceOnly": True,
            "notes": ["v1live.* candles are inferred from publish time",
                      "v2 values are the first published revision; flip time = publication time"],
            "params": {"reversalPts": reversal, "band": band, "confirm": confirm,
                       "preMin": pre_min, "postMin": post_min},
            "turns": [{"kind": t["kind"], "utc": iso(t["t"]), "price": t["price"]} for t in turns],
            "firstToFlip": first_flipper(results, turns),
            "series": results}
    if readings:
        rep["sequence"] = score_sequence(es, readings, band, confirm, reversal, seq_cfg, turns)
    return rep


def to_markdown(rep: Dict[str, Any]) -> str:
    lines = ["| series | readings | turns caught | missed | median lag (min) | median pts from low/high | false flips | flips |",
             "|---|---|---|---|---|---|---|---|"]
    for r in rep["series"]:
        lines.append(f"| {r['series']} | {r['readings']} | {r['turnsCaught']}/{r['turns']} | {r['missedTurns']} | {r['medianLagMin']} | "
                     f"{r['medianPointsFromExtreme']} | {r['falseFlips']} | {r['flips']} |")
    lines += ["", "| turn | time UTC | first to flip | lag (min) |", "|---|---|---|---|"]
    for f in rep["firstToFlip"]:
        lines.append(f"| {f['turn']} | {f['turnUtc']} | {f['first'] or '—'} | {f['lagMin'] if f['lagMin'] is not None else '—'} |")
    sq = rep.get("sequence")
    if sq:
        lines += ["", "Turn sequence (1h weakens, then 10m burst) — lead = minutes before the turn candle end "
                  "(negative = after); pts = ES points from the low/high",
                  "| turns | sequence caught | caught strictly (by turn end) | missed | wrong order | false alarms | 1h only | 10m only | median lead (min) | "
                  "median pts | median 1h lead (min) | median 1h pts |",
                  "|---|---|---|---|---|---|---|---|---|---|---|---|",
                  f"| {sq['turns']} | {sq['sequenceCaught']} | {sq['sequenceCaughtStrict']} | {sq['sequenceMissed']} | {sq['wrongOrder']} | {sq['falseAlarms']} | "
                  f"{sq['weakenedOnly']} | {sq['burstOnly']} | {sq['medianLeadMin']} | {sq['medianPointsFromExtreme']} | "
                  f"{sq['medianWeakenLeadMin']} | {sq['medianWeakenPointsFromExtreme']} |"]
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
    ap.add_argument("--seq-view", default="all", help="v2 view for the turn sequence (all / sp500)")
    ap.add_argument("--weaken-pts", type=float, default=SEQ_DEFAULTS["weakenPts"])
    ap.add_argument("--burst-mult", type=float, default=SEQ_DEFAULTS["burstMult"])
    ap.add_argument("--burst-floor", type=float, default=SEQ_DEFAULTS["burstFloor"],
                    help="burst needs unusualVolume >= burst-mult x max(prior median, floor)")
    ap.add_argument("--seq-pre-min", type=int, default=SEQ_DEFAULTS["seqPreMin"])
    ap.add_argument("--burst-post-min", type=int, default=SEQ_DEFAULTS["burstPostMin"])
    ap.add_argument("--out-json")
    ap.add_argument("--out-md")
    a = ap.parse_args(argv)
    es = load_es(a.es_bars)
    series: Dict[str, List[Tuple]] = {}
    readings = None
    if a.v2_dir:
        readings = load_v2_readings(a.v2_dir, a.seq_view)
        series.update(load_v2(a.v2_dir))
        series.update(load_v2(a.v2_dir, hourly=True))
    if a.v1_archive:
        series.update(load_v1_archive(a.v1_archive))
    if not any(series.values()):
        print("no readings found", file=sys.stderr)
        return 2
    seq_cfg = {"weakenPts": a.weaken_pts, "burstMult": a.burst_mult, "burstFloor": a.burst_floor,
               "seqPreMin": a.seq_pre_min, "burstPostMin": a.burst_post_min}
    rep = score(es, series, a.reversal, a.band, a.confirm, a.pre_min, a.post_min,
                readings=readings, seq_cfg=seq_cfg)
    md = to_markdown(rep)
    if a.out_json:
        Path(a.out_json).write_text(json.dumps(rep, indent=1), encoding="utf-8")
    if a.out_md:
        Path(a.out_md).write_text(md, encoding="utf-8")
    print(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
