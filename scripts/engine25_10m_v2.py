#!/usr/bin/env python3
"""Engine 25 — 10-minute sector cards v2 (SHADOW). Pure logic, no network.

Runs beside v1 (`build_outlook_source_from_polygon.py`), never replaces it.
Evidence only: no buy/sell words, no vote.

v2 rules (plan: docs/engine25/TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md)
  1. Count ALL volume: each stock's own finished 10m candle is UP / DOWN /
     UNCHANGED by close vs the prior regular-session close (first candle of the
     session: close vs its open, so the overnight gap is not counted as flow).
  2. Relative volume: weight = clamp(volume / median volume of the same
     time-of-day slot over prior sessions, 0.25, 4.0); 1.0 when no baseline.
  3. Views: "all" (v1's sector universe) and "es" (S&P 500 members).
  4. Regular session only (9:30-16:00 ET = 7:30-14:00 AZ). No pre-market.
  5. Keep: 10m new high / new low (close vs prior 2 candles' high/low, as v1,
     but on regular-session candles of today), per-sector cards.
  Finished candles only: a candle is used only when start + 10 min <= now.
  Every reading is keyed by its candle (candleStartUtc).

Also builds a "v1 replica" (v1's exact rules, imported from the v1 script)
from the SAME fetched candles, so v1 and v2 can be compared candle for candle.
"""
from __future__ import annotations

import math
import statistics
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
AZ = ZoneInfo("America/Phoenix")
UTC = timezone.utc

SCHEMA = "engine25.tenMinCardsV2Shadow@1"
VERSION = "v2.0-shadow"
BAR_MS = 600_000
SESSION_OPEN_MIN = 9 * 60 + 30   # 9:30 ET
SESSION_MINUTES = 390            # 9:30-16:00 ET
SLOTS = SESSION_MINUTES // 10    # 39 candles

DEFAULTS = {
    "nhnlLookback": 3,          # same as v1 (L=3: close vs prior 2 candles)
    "weightMin": 0.25,
    "weightMax": 4.0,
    "unusualRvol": 2.0,
    "baselineSessions": 20,
    "baselineMinSessions": 5,
    "firstCandleRule": "open",  # "open" | "prior_close"
    "lowCoveragePct": 50.0,
}

UP, DOWN, UNCH = "UP", "DOWN", "UNCHANGED"


# ------------------------------------------------------------------ time

def iso(ms: Optional[int]) -> Optional[str]:
    if ms is None:
        return None
    return datetime.fromtimestamp(ms / 1000, UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def az_label(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, AZ).strftime("%H:%M")


def slot_of(t_ms: int) -> Optional[int]:
    """Regular-session slot (0..38) of a 10m candle start, else None."""
    dt = datetime.fromtimestamp(t_ms / 1000, NY)
    if dt.weekday() >= 5:
        return None
    m = dt.hour * 60 + dt.minute - SESSION_OPEN_MIN
    if 0 <= m < SESSION_MINUTES and m % 10 == 0 and dt.second == 0:
        return m // 10
    return None


def session_date(t_ms: int) -> str:
    return datetime.fromtimestamp(t_ms / 1000, NY).date().isoformat()


def latest_finished_candle(now_ms: int) -> Optional[int]:
    """Start (ms) of the last finished regular-session 10m candle, or None."""
    start = (now_ms // BAR_MS) * BAR_MS - BAR_MS
    return start if slot_of(start) is not None else None


# ------------------------------------------------------------------ bars

def _num(x: Any) -> Optional[float]:
    if x is None or isinstance(x, bool):
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def clean_bars(bars: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out = []
    seen = set()
    for b in bars or []:
        try:
            t = int(b["t"])
        except (KeyError, TypeError, ValueError):
            continue
        o, h, l, c = (_num(b.get(k)) for k in ("o", "h", "l", "c"))
        if None in (o, h, l, c) or t in seen:
            continue
        seen.add(t)
        out.append({"t": t, "o": o, "h": h, "l": l, "c": c, "v": _num(b.get("v"))})
    out.sort(key=lambda r: r["t"])
    return out


def finished(bars: List[Dict[str, Any]], now_ms: int) -> List[Dict[str, Any]]:
    return [b for b in bars if b["t"] + BAR_MS <= now_ms]


def regular(bars: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [b for b in bars if slot_of(b["t"]) is not None]


# ------------------------------------------------------------------ baseline

def build_baseline(bars: List[Dict[str, Any]], before_session: str,
                   sessions: int = DEFAULTS["baselineSessions"],
                   min_sessions: int = DEFAULTS["baselineMinSessions"]) -> Dict[int, float]:
    """Median volume per slot over the last `sessions` sessions before `before_session`."""
    by_day: Dict[str, Dict[int, float]] = {}
    for b in regular(bars):
        d = session_date(b["t"])
        if d >= before_session or b["v"] is None:
            continue
        by_day.setdefault(d, {})[slot_of(b["t"])] = b["v"]
    days = sorted(by_day)[-sessions:]
    out: Dict[int, float] = {}
    for s in range(SLOTS):
        vals = [by_day[d][s] for d in days if s in by_day[d]]
        if len(vals) >= min_sessions:
            med = statistics.median(vals)
            if med > 0:
                out[s] = float(med)
    return out


def weight_for(volume: Optional[float], base: Optional[float], cfg=DEFAULTS):
    if volume is None or base is None or base <= 0:
        return 1.0, None
    rvol = volume / base
    return min(max(rvol, cfg["weightMin"]), cfg["weightMax"]), rvol


# ------------------------------------------------------------------ per stock

def stock_reading(bars: List[Dict[str, Any]], candle_start: int, now_ms: int,
                  baseline: Optional[Dict[int, float]] = None, cfg=DEFAULTS) -> Dict[str, Any]:
    """v2 reading for one stock at one candle. Uses only finished bars <= candle."""
    bars = [b for b in finished(bars, now_ms) if b["t"] <= candle_start]
    reg = regular(bars)
    day = session_date(candle_start)
    today = [b for b in reg if session_date(b["t"]) == day]
    if not today or today[-1]["t"] != candle_start:
        return {"hasCandle": False}
    cur = today[-1]
    slot = slot_of(candle_start)
    if len(today) >= 2:
        ref = today[-2]["c"]
    elif cfg["firstCandleRule"] == "prior_close":
        prior = [b for b in reg if session_date(b["t"]) < day]
        ref = prior[-1]["c"] if prior else cur["o"]
    else:
        ref = cur["o"]
    cls = UP if cur["c"] > ref else (DOWN if cur["c"] < ref else UNCH)

    L = max(2, int(cfg["nhnlLookback"]))
    nh = nl = 0
    if len(today) >= L:
        win = today[-L:-1]
        nh = int(cur["c"] > max(b["h"] for b in win))
        nl = int(cur["c"] < min(b["l"] for b in win))

    base = (baseline or {}).get(slot)
    w, rvol = weight_for(cur["v"], base, cfg)
    return {"hasCandle": True, "cls": cls, "volume": cur["v"], "weight": w, "rvol": rvol,
            "hasBaseline": base is not None, "nh": nh, "nl": nl}


# ------------------------------------------------------------------ aggregation

def _new_acc():
    return {"stocksScanned": 0, "stocksWithCandle": 0, "up": 0, "down": 0, "unchanged": 0,
            "buyVolume": 0.0, "sellVolume": 0.0, "unchangedVolume": 0.0,
            "buyWeighted": 0.0, "sellWeighted": 0.0, "nh": 0, "nl": 0,
            "withBaseline": 0, "unusualVolume": 0}


def _add(acc, r, cfg=DEFAULTS):
    acc["stocksScanned"] += 1
    if not r.get("hasCandle"):
        return
    acc["stocksWithCandle"] += 1
    acc["nh"] += r["nh"]
    acc["nl"] += r["nl"]
    if r["hasBaseline"]:
        acc["withBaseline"] += 1
    if r["rvol"] is not None and r["rvol"] >= cfg["unusualRvol"]:
        acc["unusualVolume"] += 1
    v = r["volume"] or 0.0
    if r["cls"] == UP:
        acc["up"] += 1; acc["buyVolume"] += v; acc["buyWeighted"] += v * r["weight"]
    elif r["cls"] == DOWN:
        acc["down"] += 1; acc["sellVolume"] += v; acc["sellWeighted"] += v * r["weight"]
    else:
        acc["unchanged"] += 1; acc["unchangedVolume"] += v


def _pct(a, b):
    return round(100.0 * a / (a + b), 2) if (a + b) > 0 else None


def _finish(acc):
    out = dict(acc)
    for k in ("buyVolume", "sellVolume", "unchangedVolume", "buyWeighted", "sellWeighted"):
        out[k] = round(out[k], 2)
    n = acc["stocksScanned"]
    out["coveragePct"] = round(100.0 * acc["stocksWithCandle"] / n, 2) if n else None
    out["baselineCoveragePct"] = (round(100.0 * acc["withBaseline"] / acc["stocksWithCandle"], 2)
                                  if acc["stocksWithCandle"] else None)
    out["stocksUpPct"] = _pct(acc["up"], acc["down"])
    out["volumeBuyPct"] = _pct(acc["buyVolume"], acc["sellVolume"])
    out["volumeBuyPctWeighted"] = _pct(acc["buyWeighted"], acc["sellWeighted"])
    out["breadthPct"] = _pct(acc["nh"], acc["nl"])
    # aliases matching the names the Volume Turn add-on reads from Engine 25
    out["advancingVolumeSharePct"] = out["volumeBuyPct"]
    out["advancingBreadthPct"] = out["stocksUpPct"]
    return out


def build_view(readings: Dict[str, Dict[str, Any]], members: Dict[str, str], cfg=DEFAULTS):
    """members: symbol -> sector. Returns totals + per-sector cards."""
    total = _new_acc()
    sectors: Dict[str, Dict[str, Any]] = {}
    for sym, sector in members.items():
        r = readings.get(sym) or {"hasCandle": False}
        _add(total, r, cfg)
        _add(sectors.setdefault(sector, _new_acc()), r, cfg)
    return {"totals": _finish(total),
            "sectorCards": [{"sector": s, **_finish(a)} for s, a in sorted(sectors.items())]}


# ------------------------------------------------------------------ v1 replica

def v1_replica_flags(bars: List[Dict[str, Any]], now_ms: int, lookback: int, v1_flags_fn):
    """v1's exact selection (today in UTC, drop the in-flight 10m bucket) and
    v1's own flag function, on the same fetched candles."""
    day = datetime.fromtimestamp(now_ms / 1000, UTC).date()
    todays = [b for b in bars if datetime.fromtimestamp(int(b["t"] / 1000), UTC).date() == day]
    todays = [b for b in todays if b["t"] <= now_ms]
    if todays and (todays[-1]["t"] // BAR_MS) == (now_ms // BAR_MS):
        todays = todays[:-1]
    if not todays:
        return None
    nh, nl, u, d = v1_flags_fn(todays, lookback)
    return {"nh": nh, "nl": nl, "up": u, "down": d, "volume": todays[-1].get("v")}


def build_v1_replica_view(flags: Dict[str, Optional[Dict[str, Any]]], members: Dict[str, str]):
    def acc():
        return {"nh": 0, "nl": 0, "up": 0, "down": 0, "adv": 0.0, "dec": 0.0, "unch": 0.0,
                "stocksScanned": 0, "stocksWithVolume": 0}
    def add(a, f):
        a["stocksScanned"] += 1
        if not f:
            return
        a["nh"] += f["nh"]; a["nl"] += f["nl"]; a["up"] += f["up"]; a["down"] += f["down"]
        v = _num(f.get("volume"))
        if v is None:
            return
        a["stocksWithVolume"] += 1
        if f["up"]:
            a["adv"] += v
        elif f["down"]:
            a["dec"] += v
        else:
            a["unch"] += v
    def fin(a):
        tot = a["adv"] + a["dec"] + a["unch"]
        return {"breadth_pct": _pct(a["nh"], a["nl"]) if a["nh"] + a["nl"] else 50.0,
                "momentum_pct": _pct(a["up"], a["down"]) if a["up"] + a["down"] else 50.0,
                "nh": a["nh"], "nl": a["nl"], "up": a["up"], "down": a["down"],
                "advancingVolumePct": round(100.0 * a["adv"] / tot, 2) if tot else None,
                "advancingVolumeSharePct": _pct(a["adv"], a["dec"]),
                "advancingBreadthPct": _pct(a["up"], a["down"]),
                "stocksScanned": a["stocksScanned"], "stocksWithVolume": a["stocksWithVolume"]}
    total = acc(); secs: Dict[str, Any] = {}
    for sym, sector in members.items():
        f = flags.get(sym)
        add(total, f); add(secs.setdefault(sector, acc()), f)
    return {"totals": fin(total), "sectorCards": [{"sector": s, **fin(a)} for s, a in sorted(secs.items())]}


# ------------------------------------------------------------------ full reading

def build_reading(bars_by_symbol: Dict[str, List[Dict[str, Any]]],
                  universe: Dict[str, str], es_members: Dict[str, str], now_ms: int,
                  baselines: Optional[Dict[str, Dict[int, float]]] = None,
                  v1_flags_fn=None, v1_lookback: int = 3, cfg=DEFAULTS,
                  built_at_ms: Optional[int] = None, extra_meta: Optional[Dict[str, Any]] = None):
    candle = latest_finished_candle(now_ms)
    out: Dict[str, Any] = {
        "schema": SCHEMA, "version": VERSION, "shadow": True,
        "evidenceOnly": True,
        "builtAtUtc": iso(built_at_ms if built_at_ms is not None else now_ms),
        "asOfUtc": iso(now_ms),
    }
    if candle is None:
        out.update({"status": "SESSION_CLOSED", "candleStartUtc": None, "candleEndUtc": None})
        out["meta"] = dict(extra_meta or {})
        return out
    cleaned = {s: clean_bars(b) for s, b in bars_by_symbol.items()}
    readings = {s: stock_reading(b, candle, now_ms, (baselines or {}).get(s), cfg)
                for s, b in cleaned.items()}
    views = {"all": build_view(readings, universe, cfg), "es": build_view(readings, es_members, cfg)}
    cov = views["all"]["totals"]["coveragePct"]
    out.update({
        "status": "OK" if cov is not None and cov >= cfg["lowCoveragePct"] else "LOW_COVERAGE",
        "sessionDate": session_date(candle),
        "candleStartUtc": iso(candle), "candleEndUtc": iso(candle + BAR_MS),
        "candleAz": f"{az_label(candle)}-{az_label(candle + BAR_MS)}",
        "slot": slot_of(candle),
        "views": views,
    })
    if v1_flags_fn is not None:
        flags = {s: v1_replica_flags(b, now_ms, v1_lookback, v1_flags_fn) for s, b in cleaned.items()}
        out["v1Replica"] = {"note": "v1 rules on the same fetched candles (today UTC, incl. pre-market)",
                            "all": build_v1_replica_view(flags, universe),
                            "es": build_v1_replica_view(flags, es_members)}
    out["meta"] = {"rules": {k: cfg[k] for k in cfg}, **(extra_meta or {})}
    return out
