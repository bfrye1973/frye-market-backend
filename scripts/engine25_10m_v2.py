#!/usr/bin/env python3
"""Engine 25 — Index Sector Cards v2 (SHADOW): 10m + 1h from ONE scan. Pure logic.

Runs beside v1 (`build_outlook_source_from_polygon.py`, `build_outlook_hourly_source.py`),
never replaces them. Evidence only: no trade words, no vote. Spec: issue #805,
docs/engine25/TEN_MIN_CARDS_V2.md.

Rules (agreed draft, #805):
  Session   NYSE regular session from an exchange calendar (holidays, early closes,
            DST). Off-session candles are never used.
  Candles   10m: session slots from 9:30 ET. 1h: session hours 9:30-10:30 ...;
            the last hour may be partial (e.g. 15:30-16:00, 30 min) and is flagged.
            1h is aggregated from the same 10m bars (first open, max high, min low,
            last close, sum of valid volume). No forward fill.
  Current   A stock counts only with a bar at THIS candle. Missing bar, failed
            request, invalid bar are separate counts.
  Direction 10m: close vs the IMMEDIATELY preceding slot's close (adjacent slot
            required, else UNKNOWN). First slot: close vs open = bar direction;
            the overnight gap is a separate diagnostic.
  Metrics   stocksUpPct, volumeBuyPct (raw share), two exploratory weighted
            variants (only over stocks with a baseline; null below coverage),
            NH/NL (close vs prior 2 contiguous slots/hours; 1h also prior 3),
            3-close momentum (contiguous). Every denominator is published.
  Status    run: OK / LOW_COVERAGE / FEED_FAILURE / SESSION_* ; each view and
            sector: OK / THIN / UNAVAILABLE. Never a fabricated 0 or 50.
"""
from __future__ import annotations

import math
import statistics
from datetime import date, datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
AZ = ZoneInfo("America/Phoenix")
UTC = timezone.utc

SCHEMA = "engine25.indexCardsV2Shadow@2"
VERSION = "v2.1-shadow"
BAR_MS = 600_000
OPEN_MIN = 9 * 60 + 30
NORMAL_CLOSE_MIN = 16 * 60
EARLY_CLOSE_MIN = 13 * 60

# NYSE calendar (source: nyse.com Holidays & Trading Hours, checked 2026-12-12).
NYSE_HOLIDAYS = {
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
    "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18",
    "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19",
    "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
}
NYSE_EARLY_CLOSES = {"2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"}
CALENDAR_YEARS = {2026, 2027, 2028}

DEFAULTS = {
    "weightMin": 0.25,
    "weightMax": 4.0,
    "unusualRvol": 2.0,
    "baselineSessions": 20,
    "baselineMinSessions": 5,
    "minBaselineCoveragePct": 70.0,   # weighted metrics null below this
    "lowCoveragePct": 50.0,           # run / view / sector THIN below this
    "minDirectional": 10,             # up+down below this -> THIN
    "feedFailurePct": 5.0,            # failed requests above this -> FEED_FAILURE (fail closed)
    "viewUnavailableFailPct": 20.0,
}

UP, DOWN, UNCH, UNKNOWN = "UP", "DOWN", "UNCHANGED", "UNKNOWN"
OK_FETCH = ("OK", "NO_RESULTS")


# ------------------------------------------------------------------ calendar / time

def iso(ms: Optional[int]) -> Optional[str]:
    if ms is None:
        return None
    return datetime.fromtimestamp(ms / 1000, UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def az_label(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, AZ).strftime("%H:%M")


def ny_dt(ms: int) -> datetime:
    return datetime.fromtimestamp(ms / 1000, NY)


def session_info(day: str) -> Dict[str, Any]:
    d = date.fromisoformat(day)
    verified = d.year in CALENDAR_YEARS
    if d.weekday() >= 5:
        return {"open": False, "reason": "WEEKEND", "calendarVerified": verified}
    if day in NYSE_HOLIDAYS:
        return {"open": False, "reason": "HOLIDAY", "calendarVerified": verified}
    close = EARLY_CLOSE_MIN if day in NYSE_EARLY_CLOSES else NORMAL_CLOSE_MIN
    return {"open": True, "closeMin": close, "earlyClose": close != NORMAL_CLOSE_MIN,
            "slots": (close - OPEN_MIN) // 10, "calendarVerified": verified}


def session_date(t_ms: int) -> str:
    return ny_dt(t_ms).date().isoformat()


def slot_of(t_ms: int) -> Optional[int]:
    """Regular-session slot index of a 10m candle start, else None."""
    dt = ny_dt(t_ms)
    info = session_info(dt.date().isoformat())
    if not info["open"] or dt.second or dt.microsecond:
        return None
    m = dt.hour * 60 + dt.minute - OPEN_MIN
    if 0 <= m < info["closeMin"] - OPEN_MIN and m % 10 == 0:
        return m // 10
    return None


def slot_start(day: str, slot: int) -> int:
    dt = datetime.fromisoformat(f"{day}T09:30:00").replace(tzinfo=NY)
    return int(dt.timestamp() * 1000) + slot * BAR_MS


def latest_finished_candle(now_ms: int) -> Optional[int]:
    start = (now_ms // BAR_MS) * BAR_MS - BAR_MS
    return start if slot_of(start) is not None else None


def closed_reason(now_ms: int) -> str:
    dt = ny_dt(now_ms)
    info = session_info(dt.date().isoformat())
    if not info["open"]:
        return "SESSION_CLOSED_" + info["reason"]
    m = dt.hour * 60 + dt.minute
    return "SESSION_PRE_OPEN" if m < OPEN_MIN + 10 else "SESSION_CLOSED"


def hours_of_day(day: str) -> List[Tuple[int, int]]:
    """(firstSlot, lastSlot) per session hour; last one may be partial."""
    n = session_info(day)["slots"]
    return [(h, min(h + 5, n - 1)) for h in range(0, n, 6)]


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
    """Normalise; keep invalid bars but mark them (so 'invalid' != 'missing')."""
    out, seen = [], set()
    for b in bars or []:
        try:
            t = int(b["t"])
        except (KeyError, TypeError, ValueError):
            continue
        if t in seen:
            continue
        seen.add(t)
        o, h, l, c = (_num(b.get(k)) for k in ("o", "h", "l", "c"))
        v = _num(b.get("v"))
        valid = (None not in (o, h, l, c) and min(o, h, l, c) > 0
                 and h >= max(o, c) - 1e-9 and l <= min(o, c) + 1e-9)
        out.append({"t": t, "o": o, "h": h, "l": l, "c": c,
                    "v": v if v is not None and v >= 0 else None,
                    "volumeValid": v is not None and v >= 0, "valid": valid})
    out.sort(key=lambda r: r["t"])
    return out


def regular_by_slot(bars: List[Dict[str, Any]], day: str, upto_ms: int) -> Dict[int, Dict[str, Any]]:
    """This session's finished regular bars at or before upto_ms, keyed by slot."""
    out = {}
    for b in bars:
        if b["t"] > upto_ms or session_date(b["t"]) != day:
            continue
        s = slot_of(b["t"])
        if s is not None:
            out[s] = b
    return out


def prior_session_close(bars: List[Dict[str, Any]], day: str) -> Optional[float]:
    prev = [b for b in bars if b["valid"] and slot_of(b["t"]) is not None and session_date(b["t"]) < day]
    return prev[-1]["c"] if prev else None


# ------------------------------------------------------------------ baseline

def build_baseline(bars: List[Dict[str, Any]], before_session: str,
                   sessions: int = DEFAULTS["baselineSessions"],
                   min_sessions: int = DEFAULTS["baselineMinSessions"]) -> Dict[int, float]:
    """Median volume per slot over the last `sessions` sessions before `before_session`."""
    by_day: Dict[str, Dict[int, float]] = {}
    for b in bars:
        s = slot_of(b["t"])
        d = session_date(b["t"])
        if s is None or d >= before_session or not b.get("volumeValid", b.get("v") is not None):
            continue
        by_day.setdefault(d, {})[s] = float(b["v"])
    days = sorted(by_day)[-sessions:]
    out: Dict[int, float] = {}
    for s in range(39):
        vals = [by_day[d][s] for d in days if s in by_day[d]]
        if len(vals) >= min_sessions:
            med = statistics.median(vals)
            if med > 0:
                out[s] = float(med)
    return out


def rvol_weight(rvol: Optional[float], cfg=DEFAULTS) -> Optional[float]:
    if rvol is None:
        return None
    return min(max(rvol, cfg["weightMin"]), cfg["weightMax"])


# ------------------------------------------------------------------ per-stock observations

def _direction(cur: float, ref: Optional[float]) -> str:
    if ref is None:
        return UNKNOWN
    return UP if cur > ref else (DOWN if cur < ref else UNCH)


def _nhnl(cur_c: float, prior: List[Optional[Dict[str, Any]]]):
    """Close vs prior N contiguous bars' high/low; None when not contiguous/valid."""
    if any(p is None or not p["valid"] for p in prior):
        return None
    return int(cur_c > max(p["h"] for p in prior)), int(cur_c < min(p["l"] for p in prior))


def _mom3(closes: List[Optional[float]]):
    if any(c is None for c in closes):
        return None
    a, b, c = closes
    return int(a < b < c), int(a > b > c)


def obs_10m(bars, fetch_status: str, candle: int, now_ms: int, baseline=None):
    """One stock, one 10m candle."""
    if fetch_status not in OK_FETCH:
        return {"state": "FETCH_FAILED"}
    day = session_date(candle)
    slot = slot_of(candle)
    by = regular_by_slot([b for b in bars if b["t"] + BAR_MS <= now_ms], day, candle)
    cur = by.get(slot)
    if cur is None:
        return {"state": "NO_CURRENT_CANDLE"}
    if not cur["valid"]:
        return {"state": "INVALID_BAR"}
    get = lambda s: by.get(s) if s >= 0 and by.get(s) is not None and by[s]["valid"] else None
    prev1 = get(slot - 1)
    if slot == 0:
        direction, ref_kind = _direction(cur["c"], cur["o"]), "BAR_OPEN"
    else:
        direction, ref_kind = _direction(cur["c"], prev1["c"] if prev1 else None), "PREV_SLOT"
    gap = None
    if slot == 0:
        pc = prior_session_close(bars, day)
        gap = _direction(cur["o"], pc) if pc is not None else UNKNOWN
    base = (baseline or {}).get(slot)
    rvol = (cur["v"] / base) if (base and cur["volumeValid"]) else None
    p2 = [get(slot - 2), prev1] if slot >= 2 else [None]
    closes = [(get(s) or {}).get("c") if s >= 0 else None for s in (slot - 2, slot - 1)] + [cur["c"]]
    return {"state": "OK", "dir": direction, "refKind": ref_kind, "gap": gap,
            "volume": cur["v"], "volumeValid": cur["volumeValid"], "rvol": rvol,
            "nhnl": _nhnl(cur["c"], p2) if slot >= 2 else None,
            "mom3": _mom3(closes) if slot >= 2 else None}


def hourly_bars(by_slot: Dict[int, Dict[str, Any]], day: str) -> List[Optional[Dict[str, Any]]]:
    """Aggregate this session's 10m bars into session hours. None = no bar in that hour."""
    out = []
    for first, last in hours_of_day(day):
        bs = [by_slot[s] for s in range(first, last + 1) if s in by_slot and by_slot[s]["valid"]]
        if not bs:
            out.append(None)
            continue
        vols = [b["v"] for b in bs if b["volumeValid"]]
        out.append({"o": bs[0]["o"], "h": max(b["h"] for b in bs), "l": min(b["l"] for b in bs),
                    "c": bs[-1]["c"], "v": sum(vols) if vols else None, "volumeValid": bool(vols),
                    "valid": True, "slotsPresent": len(bs), "slotsExpected": last - first + 1,
                    "closeAtHourEnd": (last in by_slot and by_slot[last]["valid"])})
    return out


def obs_1h(bars, fetch_status: str, hour_idx: int, day: str, now_ms: int, baseline=None):
    """One stock, one completed session hour."""
    if fetch_status not in OK_FETCH:
        return {"state": "FETCH_FAILED"}
    first, last = hours_of_day(day)[hour_idx]
    by = regular_by_slot([b for b in bars if b["t"] + BAR_MS <= now_ms], day, slot_start(day, last))
    hb = hourly_bars(by, day)
    cur = hb[hour_idx]
    if cur is None:
        return {"state": "NO_CURRENT_CANDLE"}
    prev = lambda k: hb[hour_idx - k] if hour_idx - k >= 0 else None
    direction = _direction(cur["c"], cur["o"]) if hour_idx == 0 else _direction(cur["c"], (prev(1) or {}).get("c"))
    slots = range(first, last + 1)
    rvol = None
    if baseline and cur["volumeValid"] and all(s in baseline for s in slots):
        rvol = cur["v"] / sum(baseline[s] for s in slots)
    closes = [(prev(2) or {}).get("c"), (prev(1) or {}).get("c"), cur["c"]]
    return {"state": "OK", "dir": direction, "refKind": "BAR_OPEN" if hour_idx == 0 else "PREV_HOUR",
            "gap": None, "volume": cur["v"], "volumeValid": cur["volumeValid"], "rvol": rvol,
            "nhnl": _nhnl(cur["c"], [prev(2), prev(1)]) if hour_idx >= 2 else None,
            "nhnl3": _nhnl(cur["c"], [prev(3), prev(2), prev(1)]) if hour_idx >= 3 else None,
            "mom3": _mom3(closes) if hour_idx >= 2 else None,
            "closeAtHourEnd": cur["closeAtHourEnd"]}


# ------------------------------------------------------------------ aggregation

def _acc():
    return {k: 0 for k in ("eligible", "fetchFailed", "noCurrentCandle", "invalidBar", "observed",
                           "up", "down", "unchanged", "directionUnknown", "validVolume", "volumeInvalid",
                           "nhnlEligible", "nh", "nl", "nhnl3Eligible", "nh3", "nl3",
                           "mom3Eligible", "up3", "down3", "withBaseline", "unusualVolume",
                           "gapUp", "gapDown", "gapFlat", "gapUnknown", "closeNotAtHourEnd")} | {
        "buyVolume": 0.0, "sellVolume": 0.0, "unchangedVolume": 0.0,
        "buyVolRvol": 0.0, "sellVolRvol": 0.0, "buyRvol": 0.0, "sellRvol": 0.0, "dirWithBaseline": 0}


STATE_KEY = {"FETCH_FAILED": "fetchFailed", "NO_CURRENT_CANDLE": "noCurrentCandle", "INVALID_BAR": "invalidBar"}


def _add(a, o, cfg=DEFAULTS):
    a["eligible"] += 1
    if o["state"] != "OK":
        a[STATE_KEY[o["state"]]] += 1
        return
    a["observed"] += 1
    if o.get("closeAtHourEnd") is False:
        a["closeNotAtHourEnd"] += 1
    d = o["dir"]
    a[{"UP": "up", "DOWN": "down", "UNCHANGED": "unchanged", "UNKNOWN": "directionUnknown"}[d]] += 1
    if o["volumeValid"]:
        a["validVolume"] += 1
        v = o["volume"]
        if d == UP:
            a["buyVolume"] += v
        elif d == DOWN:
            a["sellVolume"] += v
        elif d == UNCH:
            a["unchangedVolume"] += v
    else:
        a["volumeInvalid"] += 1
    if o["rvol"] is not None:
        a["withBaseline"] += 1
        if o["rvol"] >= cfg["unusualRvol"]:
            a["unusualVolume"] += 1
        if d in (UP, DOWN):
            w = rvol_weight(o["rvol"], cfg)
            a["dirWithBaseline"] += 1
            if d == UP:
                a["buyVolRvol"] += o["volume"] * w; a["buyRvol"] += w
            else:
                a["sellVolRvol"] += o["volume"] * w; a["sellRvol"] += w
    for key, (e, x, y) in (("nhnl", ("nhnlEligible", "nh", "nl")), ("nhnl3", ("nhnl3Eligible", "nh3", "nl3")),
                           ("mom3", ("mom3Eligible", "up3", "down3"))):
        if o.get(key) is not None:
            a[e] += 1; a[x] += o[key][0]; a[y] += o[key][1]
    g = o.get("gap")
    if g is not None:
        a[{"UP": "gapUp", "DOWN": "gapDown", "UNCHANGED": "gapFlat", "UNKNOWN": "gapUnknown"}[g]] += 1


def _pct(a, b):
    return round(100.0 * a / (a + b), 2) if (a + b) > 0 else None


def _finish(a, cfg=DEFAULTS, hourly=False):
    out = {k: (round(v, 2) if isinstance(v, float) else v) for k, v in a.items()}
    n = a["eligible"]
    fail_pct = 100.0 * a["fetchFailed"] / n if n else 100.0
    cov = round(100.0 * a["observed"] / n, 2) if n else None
    directional = a["up"] + a["down"]
    if n == 0 or fail_pct > cfg["viewUnavailableFailPct"]:
        status = "UNAVAILABLE"
    elif cov < cfg["lowCoveragePct"] or directional < cfg["minDirectional"]:
        status = "THIN"
    else:
        status = "OK"
    out["status"] = status
    out["coveragePct"] = cov
    out["failedPct"] = round(fail_pct, 2) if n else None
    base_cov = round(100.0 * a["dirWithBaseline"] / directional, 2) if directional else None
    out["baselineCoveragePct"] = base_cov
    weighted_ok = base_cov is not None and base_cov >= cfg["minBaselineCoveragePct"]
    vals = {
        "stocksUpPct": _pct(a["up"], a["down"]),
        "volumeBuyPct": _pct(a["buyVolume"], a["sellVolume"]),
        "volumeBuyPctVolTimesRvol": _pct(a["buyVolRvol"], a["sellVolRvol"]) if weighted_ok else None,
        "rvolDirectionalPct": _pct(a["buyRvol"], a["sellRvol"]) if weighted_ok else None,
        "breadthPct": _pct(a["nh"], a["nl"]),
        "momentum3Pct": _pct(a["up3"], a["down3"]),
    }
    if hourly:
        vals["breadth3Pct"] = _pct(a["nh3"], a["nl3"])
    if status == "UNAVAILABLE":
        vals = {k: None for k in vals}
    out.update(vals)
    out["weightedStatus"] = "OK" if weighted_ok else "BASELINE_COVERAGE_LOW"
    return out


def build_view(obs: Dict[str, Dict[str, Any]], members: Dict[str, str], label: str, cfg=DEFAULTS, hourly=False):
    total, secs = _acc(), {}
    for sym, sector in members.items():
        o = obs.get(sym) or {"state": "FETCH_FAILED"}
        _add(total, o, cfg)
        _add(secs.setdefault(sector, _acc()), o, cfg)
    return {"label": label, "totals": _finish(total, cfg, hourly),
            "sectorCards": [{"sector": s, **_finish(a, cfg, hourly)} for s, a in sorted(secs.items())]}


# ------------------------------------------------------------------ v1 rules on v2 input

def v1_rules_flags(bars, now_ms: int, lookback: int, v1_flags_fn):
    """v1's own selection (today in UTC incl. pre-market, last available bar, drop the
    in-flight bucket) and v1's own flag function, on the v2 fetch. A comparator only —
    NOT the live v1 output (different fetch window and schedule)."""
    day = datetime.fromtimestamp(now_ms / 1000, UTC).date()
    todays = [b for b in bars if b["valid"] and datetime.fromtimestamp(int(b["t"] / 1000), UTC).date() == day
              and b["t"] <= now_ms]
    if todays and (todays[-1]["t"] // BAR_MS) == (now_ms // BAR_MS):
        todays = todays[:-1]
    if not todays:
        return None
    nh, nl, u, d = v1_flags_fn(todays, lookback)
    return {"nh": nh, "nl": nl, "up": u, "down": d, "volume": todays[-1].get("v")}


def build_v1_rules_view(flags, members):
    def acc():
        return {"nh": 0, "nl": 0, "up": 0, "down": 0, "adv": 0.0, "dec": 0.0, "unch": 0.0,
                "stocksScanned": 0, "stocksWithVolume": 0}
    def add(a, f):
        a["stocksScanned"] += 1
        if not f:
            return
        for k in ("nh", "nl", "up", "down"):
            a[k] += f[k]
        v = _num(f.get("volume"))
        if v is None or v < 0:
            return
        a["stocksWithVolume"] += 1
        a["adv" if f["up"] else "dec" if f["down"] else "unch"] += v
    def fin(a):
        tot = a["adv"] + a["dec"] + a["unch"]
        return {"breadth_pct": _pct(a["nh"], a["nl"]), "momentum_pct": _pct(a["up"], a["down"]),
                "nh": a["nh"], "nl": a["nl"], "up": a["up"], "down": a["down"],
                "advancingVolumePct": round(100.0 * a["adv"] / tot, 2) if tot else None,
                "advancingVolumeSharePct": _pct(a["adv"], a["dec"]),
                "stocksScanned": a["stocksScanned"], "stocksWithVolume": a["stocksWithVolume"]}
    total, secs = acc(), {}
    for sym, sector in members.items():
        add(total, flags.get(sym)); add(secs.setdefault(sector, acc()), flags.get(sym))
    return {"totals": fin(total), "sectorCards": [{"sector": s, **fin(a)} for s, a in sorted(secs.items())]}


# ------------------------------------------------------------------ full reading

def _views(obs, universe, sp500, cfg, hourly=False):
    return {"all": build_view(obs, universe, "All stocks (5,470 universe)", cfg, hourly),
            "sp500": build_view(obs, sp500, "S&P 500 constituents", cfg, hourly)}


def build_reading(bars_by_symbol: Dict[str, List[Dict[str, Any]]],
                  universe: Dict[str, str], sp500: Dict[str, str], now_ms: int,
                  fetch_status: Optional[Dict[str, str]] = None,
                  baselines: Optional[Dict[str, Dict[int, float]]] = None,
                  v1_flags_fn=None, v1_lookback: int = 3, cfg=DEFAULTS,
                  built_at_ms: Optional[int] = None, extra_meta: Optional[Dict[str, Any]] = None):
    candle = latest_finished_candle(now_ms)
    out: Dict[str, Any] = {"schema": SCHEMA, "version": VERSION, "shadow": True, "evidenceOnly": True,
                           "builtAtUtc": iso(built_at_ms if built_at_ms is not None else now_ms),
                           "targetPinnedAtUtc": iso(now_ms)}
    meta = {"rules": dict(cfg), **(extra_meta or {})}
    if candle is None:
        out.update({"status": closed_reason(now_ms), "tenMinute": None, "oneHour": None, "meta": meta})
        return out
    day = session_date(candle)
    info = session_info(day)
    fetch_status = fetch_status or {s: "OK" for s in bars_by_symbol}
    syms = set(universe) | set(sp500)
    cleaned = {s: clean_bars(bars_by_symbol.get(s) or []) for s in syms}
    status_of = {s: (fetch_status.get(s, "FETCH_MISSING") if s in bars_by_symbol or s in fetch_status
                     else "FETCH_MISSING") for s in syms}
    failed = sum(1 for s in universe if status_of[s] not in OK_FETCH)
    fail_pct = 100.0 * failed / len(universe) if universe else 100.0
    out.update({"sessionDate": day, "calendarVerified": info["calendarVerified"],
                "earlyClose": info["earlyClose"], "fetchFailedPct": round(fail_pct, 2)})
    slot = slot_of(candle)
    ten: Dict[str, Any] = {"candleStartUtc": iso(candle), "candleEndUtc": iso(candle + BAR_MS),
                           "candleAz": f"{az_label(candle)}-{az_label(candle + BAR_MS)}", "slot": slot,
                           "durationMinutes": 10}
    hour_idx = next((i for i, (f, l) in enumerate(hours_of_day(day)) if l == slot), None)
    if fail_pct > cfg["feedFailurePct"]:
        out.update({"status": "FEED_FAILURE", "tenMinute": ten, "oneHour": None, "meta": meta})
        return out
    obs10 = {s: obs_10m(cleaned[s], status_of[s], candle, now_ms, (baselines or {}).get(s)) for s in syms}
    ten["views"] = _views(obs10, universe, sp500, cfg)
    one = None
    if hour_idx is not None:
        first, last = hours_of_day(day)[hour_idx]
        start = slot_start(day, first)
        one = {"hourIndex": hour_idx, "hourStartUtc": iso(start), "hourEndUtc": iso(candle + BAR_MS),
               "hourAz": f"{az_label(start)}-{az_label(candle + BAR_MS)}",
               "durationMinutes": (last - first + 1) * 10, "partial": (last - first + 1) < 6}
        obs1 = {s: obs_1h(cleaned[s], status_of[s], hour_idx, day, now_ms, (baselines or {}).get(s)) for s in syms}
        one["views"] = _views(obs1, universe, sp500, cfg, hourly=True)
    cov = ten["views"]["all"]["totals"]["coveragePct"]
    out["status"] = "OK" if cov is not None and cov >= cfg["lowCoveragePct"] else "LOW_COVERAGE"
    out["tenMinute"], out["oneHour"] = ten, one
    if v1_flags_fn is not None:
        flags = {s: v1_rules_flags(cleaned[s], now_ms, v1_lookback, v1_flags_fn) for s in syms}
        out["v1RulesOnV2Input"] = {
            "note": "v1 rules applied to the v2 fetch; comparator only, not the live v1 output",
            "all": build_v1_rules_view(flags, universe), "sp500": build_v1_rules_view(flags, sp500)}
    out["meta"] = meta
    return out
