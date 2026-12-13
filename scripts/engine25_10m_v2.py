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
VERSION = "v2.2-shadow"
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
    "lowCoveragePct": 50.0,           # view / sector THIN below this (provisional, shadow)
    "floorMin": 5, "floorMax": 25, "floorFrac": 0.20,  # sample floor max(5, min(25, ceil(0.2*eligible)))
    "minEvents": 5,                   # NH+NL or UP3+DOWN3 events below this -> metric THIN
    "feedFailurePct": 5.0,            # run: failed requests above this -> FEED_FAILURE (fail closed)
    "viewDegradedFailPct": 5.0,       # view/sector: above this -> DEGRADED
    "viewUnavailableFailPct": 20.0,   # view/sector: above this -> UNAVAILABLE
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
    """Aggregate one session's 10m bars into session hours. None = no valid bar in the hour.
    Endpoint policy: `closeAtHourEnd` (final slot present and valid) is required for an
    authoritative close; `volumeComplete` requires every present bar to have valid volume."""
    out = []
    for first, last in hours_of_day(day):
        present = [by_slot[s] for s in range(first, last + 1) if s in by_slot]
        bs = [b for b in present if b["valid"]]
        if not bs:
            out.append(None)
            continue
        vols = [b["v"] for b in bs if b["volumeValid"]]
        expected = last - first + 1
        out.append({"o": bs[0]["o"], "h": max(b["h"] for b in bs), "l": min(b["l"] for b in bs),
                    "c": bs[-1]["c"], "v": sum(vols) if vols else None,
                    "volumeValid": bool(vols), "volumeComplete": len(vols) == len(bs),
                    "valid": True, "slotsPresent": len(bs), "slotsExpected": expected,
                    "slotsMissing": expected - len(present), "invalidSlots": len(present) - len(bs),
                    "closeAtHourEnd": (last in by_slot and by_slot[last]["valid"])})
    return out


def session_days_in(bars: List[Dict[str, Any]], upto_day: str) -> List[str]:
    return sorted({session_date(b["t"]) for b in bars if slot_of(b["t"]) is not None
                   and session_date(b["t"]) <= upto_day})


def obs_1h(bars, fetch_status: str, hour_idx: int, day: str, now_ms: int, baseline=None):
    """One stock, one completed session hour (10m bars aggregated, no forward fill)."""
    if fetch_status not in OK_FETCH:
        return {"state": "FETCH_FAILED"}
    first, last = hours_of_day(day)[hour_idx]
    fin = [b for b in bars if b["t"] + BAR_MS <= now_ms]
    by = regular_by_slot(fin, day, slot_start(day, last))
    hb = hourly_bars(by, day)
    cur = hb[hour_idx]
    if cur is None:
        if any(s in by for s in range(first, last + 1)):
            return {"state": "INVALID_BAR"}
        return {"state": "NO_CURRENT_CANDLE"}
    ok_end = lambda h: h is not None and h["closeAtHourEnd"]
    prev = lambda k: hb[hour_idx - k] if hour_idx - k >= 0 else None
    if not cur["closeAtHourEnd"]:
        direction, ref_kind = UNKNOWN, "ENDPOINT_MISSING"
    elif hour_idx == 0:
        direction, ref_kind = _direction(cur["c"], cur["o"]), "BAR_OPEN"
    else:
        p1 = prev(1)
        direction = _direction(cur["c"], p1["c"]) if ok_end(p1) else UNKNOWN
        ref_kind = "PREV_HOUR" if ok_end(p1) else "PREV_HOUR_ENDPOINT_MISSING"
    slots = range(first, last + 1)
    rvol = None
    if baseline and cur["volumeComplete"] and cur["closeAtHourEnd"] and all(s in baseline for s in slots):
        rvol = cur["v"] / sum(baseline[s] for s in slots)
    endpoints = cur["closeAtHourEnd"]
    p = [prev(3), prev(2), prev(1)]
    nhnl = _nhnl(cur["c"], [h if ok_end(h) else None for h in p[1:]]) if endpoints and hour_idx >= 2 else None
    nhnl3 = _nhnl(cur["c"], [h if ok_end(h) else None for h in p]) if endpoints and hour_idx >= 3 else None
    mom3 = (_mom3([h["c"] if ok_end(h) else None for h in p[1:]] + [cur["c"]])
            if endpoints and hour_idx >= 2 else None)
    # Slow comparator: session-hour analog of legacy v1 1h (this hour's HIGH/LOW vs the
    # prior 10 session hours, across days, regular session only). Not identical to v1,
    # which uses clock hours incl. extended hours.
    slow = None
    hist = []
    for d in session_days_in(fin, day):
        hd = hourly_bars(regular_by_slot(fin, d, slot_start(d, last) if d == day else 10**15), d)
        hist.extend(hd[:hour_idx] if d == day else hd)
    hist = [h for h in hist if h is not None]
    if len(hist) >= 10:
        prior = hist[-10:]
        slow = (int(cur["h"] > max(h["h"] for h in prior)), int(cur["l"] < min(h["l"] for h in prior)))
    return {"state": "OK", "dir": direction, "refKind": ref_kind, "gap": None,
            "volume": cur["v"], "volumeValid": cur["volumeValid"] and cur["volumeComplete"], "rvol": rvol,
            "nhnl": nhnl, "nhnl3": nhnl3, "mom3": mom3, "slow10": slow,
            "closeAtHourEnd": cur["closeAtHourEnd"], "slotsMissing": cur["slotsMissing"],
            "invalidSlots": cur["invalidSlots"], "volumeIncomplete": not cur["volumeComplete"]}


# ------------------------------------------------------------------ aggregation

COUNTS = ("eligible", "fetchFailed", "noCurrentCandle", "invalidBar", "observed",
          "up", "down", "unchanged", "directionUnknown", "validVolume", "volumeInvalid",
          "nhnlEligible", "nh", "nl", "nhnl3Eligible", "nh3", "nl3", "slow10Eligible", "nh10", "nl10",
          "mom3Eligible", "up3", "down3", "withBaseline", "unusualVolume",
          "gapUp", "gapDown", "gapFlat", "gapUnknown",
          "closeNotAtHourEnd", "slotsMissing", "invalidSlots", "volumeIncomplete", "dirWithBaseline")
VOLS = ("buyVolume", "sellVolume", "unchangedVolume", "unknownVolume",
        "buyVolRvol", "sellVolRvol", "buyRvol", "sellRvol", "buyVolBaseSubset", "sellVolBaseSubset")


def _acc():
    return {**{k: 0 for k in COUNTS}, **{k: 0.0 for k in VOLS}}


STATE_KEY = {"FETCH_FAILED": "fetchFailed", "NO_CURRENT_CANDLE": "noCurrentCandle", "INVALID_BAR": "invalidBar"}
DIR_KEY = {"UP": "up", "DOWN": "down", "UNCHANGED": "unchanged", "UNKNOWN": "directionUnknown"}
VOL_KEY = {"UP": "buyVolume", "DOWN": "sellVolume", "UNCHANGED": "unchangedVolume", "UNKNOWN": "unknownVolume"}


def _add(a, o, cfg=DEFAULTS):
    a["eligible"] += 1
    if o["state"] != "OK":
        a[STATE_KEY[o["state"]]] += 1
        return
    a["observed"] += 1
    if o.get("closeAtHourEnd") is False:
        a["closeNotAtHourEnd"] += 1
    a["slotsMissing"] += o.get("slotsMissing", 0)
    a["invalidSlots"] += o.get("invalidSlots", 0)
    if o.get("volumeIncomplete"):
        a["volumeIncomplete"] += 1
    d = o["dir"]
    a[DIR_KEY[d]] += 1
    if o["volumeValid"]:
        a["validVolume"] += 1
        a[VOL_KEY[d]] += o["volume"]
    else:
        a["volumeInvalid"] += 1
    if o["rvol"] is not None and o["volumeValid"]:
        a["withBaseline"] += 1
        if o["rvol"] >= cfg["unusualRvol"]:
            a["unusualVolume"] += 1
        if d in (UP, DOWN):
            w = rvol_weight(o["rvol"], cfg)
            a["dirWithBaseline"] += 1
            side = "buy" if d == UP else "sell"
            a[f"{side}VolRvol"] += o["volume"] * w
            a[f"{side}Rvol"] += w
            a[f"{side}VolBaseSubset"] += o["volume"]
    for key, (e, x, y) in (("nhnl", ("nhnlEligible", "nh", "nl")), ("nhnl3", ("nhnl3Eligible", "nh3", "nl3")),
                           ("slow10", ("slow10Eligible", "nh10", "nl10")), ("mom3", ("mom3Eligible", "up3", "down3"))):
        if o.get(key) is not None:
            a[e] += 1; a[x] += o[key][0]; a[y] += o[key][1]
    g = o.get("gap")
    if g is not None:
        a[{"UP": "gapUp", "DOWN": "gapDown", "UNCHANGED": "gapFlat", "UNKNOWN": "gapUnknown"}[g]] += 1


def _pct(a, b):
    return round(100.0 * a / (a + b), 2) if (a + b) > 0 else None


def sample_floor(eligible: int, cfg=DEFAULTS) -> int:
    return max(cfg["floorMin"], min(cfg["floorMax"], math.ceil(cfg["floorFrac"] * eligible)))


def _metric(value, eligible, events, floor, cfg):
    """(value, status) for an event-ratio metric. Never a fabricated value."""
    if events == 0:
        return None, "NO_EVENTS"
    if eligible < floor or events < cfg["minEvents"]:
        return value, "THIN"
    return value, "OK"


def _finish(a, cfg=DEFAULTS, hourly=False):
    out = {k: (round(v, 2) if isinstance(v, float) else v) for k, v in a.items()}
    n = a["eligible"]
    fail_pct = 100.0 * a["fetchFailed"] / n if n else 100.0
    cov = round(100.0 * a["observed"] / n, 2) if n else None
    floor = sample_floor(n, cfg)
    directional = a["up"] + a["down"]
    reasons = []
    if n == 0 or a["observed"] == 0 or fail_pct > cfg["viewUnavailableFailPct"]:
        status = "UNAVAILABLE"
    elif fail_pct > cfg["viewDegradedFailPct"]:
        status, reasons = "DEGRADED", ["FAILED_REQUESTS"]
    else:
        if cov < cfg["lowCoveragePct"]:
            reasons.append("LOW_COVERAGE")
        if directional < floor:
            reasons.append("FEW_DIRECTIONAL")
        status = "THIN" if reasons else "OK"
    out.update({"status": status, "statusReasons": reasons, "sampleFloor": floor,
                "coveragePct": cov, "failedPct": round(fail_pct, 2) if n else None})
    total_valid = a["buyVolume"] + a["sellVolume"] + a["unchangedVolume"] + a["unknownVolume"]
    dir_vol = a["buyVolume"] + a["sellVolume"]
    base_vol = a["buyVolBaseSubset"] + a["sellVolBaseSubset"]
    out["totalValidVolume"] = round(total_valid, 2)
    for k, src in (("upVolumeShareOfTotalPct", "buyVolume"), ("downVolumeShareOfTotalPct", "sellVolume"),
                   ("unchangedVolumeShareOfTotalPct", "unchangedVolume"), ("unknownVolumeShareOfTotalPct", "unknownVolume")):
        out[k] = round(100.0 * a[src] / total_valid, 2) if total_valid else None
    base_cov = round(100.0 * a["dirWithBaseline"] / directional, 2) if directional else None
    base_vol_cov = round(100.0 * base_vol / dir_vol, 2) if dir_vol else None
    out["baselineCoveragePct"] = base_cov
    out["baselineVolumeCoveragePct"] = base_vol_cov
    weighted_ok = (status != "UNAVAILABLE" and base_cov is not None and base_cov >= cfg["minBaselineCoveragePct"])
    up_pct = _pct(a["up"], a["down"])
    vol_pct = _pct(a["buyVolume"], a["sellVolume"])
    metrics = {
        "stocksUpPct": (up_pct, "OK" if directional >= floor else ("NO_EVENTS" if directional == 0 else "THIN")),
        "volumeBuyPct": (vol_pct, "NO_EVENTS" if dir_vol == 0 else ("OK" if directional >= floor else "THIN")),
        "breadthPct": _metric(_pct(a["nh"], a["nl"]), a["nhnlEligible"], a["nh"] + a["nl"], floor, cfg),
        "momentum3Pct": _metric(_pct(a["up3"], a["down3"]), a["mom3Eligible"], a["up3"] + a["down3"], floor, cfg),
    }
    if hourly:
        metrics["breadth3Pct"] = _metric(_pct(a["nh3"], a["nl3"]), a["nhnl3Eligible"], a["nh3"] + a["nl3"], floor, cfg)
        metrics["breadthSlow10Pct"] = _metric(_pct(a["nh10"], a["nl10"]), a["slow10Eligible"],
                                              a["nh10"] + a["nl10"], floor, cfg)
    w = "OK" if weighted_ok else ("UNAVAILABLE" if status == "UNAVAILABLE" else "BASELINE_COVERAGE_LOW")
    metrics["volumeBuyPctVolTimesRvol"] = (_pct(a["buyVolRvol"], a["sellVolRvol"]) if weighted_ok else None, w)
    metrics["rvolDirectionalPct"] = (_pct(a["buyRvol"], a["sellRvol"]) if weighted_ok else None, w)
    metrics["volumeBuyPctBaselineSubset"] = (_pct(a["buyVolBaseSubset"], a["sellVolBaseSubset"]) if weighted_ok else None, w)
    statuses = {}
    for k, (v, st) in metrics.items():
        if status == "UNAVAILABLE":
            v, st = None, "UNAVAILABLE"
        out[k] = v
        statuses[k] = st
    out["metricStatus"] = statuses
    out["weightedStatus"] = w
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
                  built_at_ms: Optional[int] = None, extra_meta: Optional[Dict[str, Any]] = None,
                  include_1h: bool = False):
    """include_1h is OFF by default: the 1h shadow needs the owner's explicit OK (#805)."""
    candle = latest_finished_candle(now_ms)
    out: Dict[str, Any] = {"schema": SCHEMA, "version": VERSION, "shadow": True, "evidenceOnly": True,
                           "builtAtUtc": iso(built_at_ms if built_at_ms is not None else now_ms),
                           "targetPinnedAtUtc": iso(now_ms)}
    meta = {"rules": dict(cfg), "oneHourEnabled": include_1h, **(extra_meta or {})}
    if not session_info(session_date(now_ms))["calendarVerified"]:
        out.update({"status": "CALENDAR_UNVERIFIED", "tenMinute": None, "oneHour": None, "meta": meta})
        return out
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
    out.update({"sessionDate": day, "calendarVerified": True,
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
    if include_1h and hour_idx is not None:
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


# ------------------------------------------------------------------ v1-shaped compat cards (#826)
# Drop-in sector cards for the v1 routes (/live/intraday, /live/hourly) when the owner
# switches INDEX_CARDS_SOURCE=v2. Built from the `all` view only. Never a fabricated 0/50.

COMPAT_SCHEMA_10M = "engine25.indexCardsV2Compat10m@1"
COMPAT_SCHEMA_1H = "engine25.indexCardsV2Compat1h@1"

# v1 canonical sector names and order (scripts/make_dashboard.py ORDER).
V1_ORDER = [
    "Information Technology", "Materials", "Health Care", "Communication Services",
    "Real Estate", "Energy", "Consumer Staples", "Consumer Discretionary",
    "Financials", "Utilities", "Industrials",
]
_SECTOR_ALIASES = {"tech": "Information Technology", "technology": "Information Technology",
                   "healthcare": "Health Care"}

# D7 colors (provisional, configurable). Inputs: stocksUpPct and volumeBuyPct.
COLOR_DEFAULTS = {"enterBull": 55.0, "enterBear": 45.0, "stayBull": 51.0, "stayBear": 49.0}
BULL, BEAR, NEUTRAL = "Bullish", "Bearish", "Neutral"


def canonical_sector(name: Any) -> str:
    s = str(name or "").strip()
    return _SECTOR_ALIASES.get(s.lower(), s)


def card_color(up_pct: Optional[float], vol_pct: Optional[float], prev: Optional[str],
               colorable: bool = True, cfg=COLOR_DEFAULTS) -> str:
    """Enter Bullish when both >= enterBull; enter Bearish when both <= enterBear;
    stay Bullish while both >= stayBull; stay Bearish while both <= stayBear; else Neutral.
    Not colorable (THIN / UNAVAILABLE / missing input) -> Neutral."""
    if not colorable or up_pct is None or vol_pct is None:
        return NEUTRAL
    lo, hi = min(up_pct, vol_pct), max(up_pct, vol_pct)
    if prev == BULL and lo >= cfg["stayBull"]:
        return BULL
    if prev == BEAR and hi <= cfg["stayBear"]:
        return BEAR
    if lo >= cfg["enterBull"]:
        return BULL
    if hi <= cfg["enterBear"]:
        return BEAR
    return NEUTRAL


def _int_or_none(x: Any) -> Optional[int]:
    v = _num(x)
    return int(v) if v is not None else None


def compat_card(sector: str, card: Optional[Dict[str, Any]], prev_color: Optional[str],
                cfg=COLOR_DEFAULTS) -> Dict[str, Any]:
    """One v1-shaped card from one v2 `all`-view sector card. Extras under `v2`."""
    if not card:
        return {"sector": sector, "breadth_pct": None, "momentum_pct": None,
                "nh": None, "nl": None, "up": None, "down": None,
                "totalVolume": None, "advancingVolume": None, "decliningVolume": None,
                "unchangedVolume": None, "advancingVolumePct": None, "decliningVolumePct": None,
                "stocksScanned": None, "stocksWithVolume": None, "outlook": NEUTRAL,
                "v2": {"status": "UNAVAILABLE", "statusReasons": ["SECTOR_MISSING"], "metricStatus": {},
                       "stocksUpPct": None, "volumeBuyPct": None, "momentum3Pct": None,
                       "rvolDirectionalPct": None, "unusualVolume": None, "coveragePct": None}}
    status = card.get("status") or "UNAVAILABLE"
    ms_ = card.get("metricStatus") or {}
    unavailable = status == "UNAVAILABLE"
    up_pct = None if unavailable else card.get("stocksUpPct")
    vol_pct = None if unavailable else card.get("volumeBuyPct")
    # v1 convention (consumers read null as 0): a percentage with no events is 50.
    # The real state stays in v2.metricStatus. UNAVAILABLE sectors keep null and make
    # the whole compat file SECTOR_UNAVAILABLE (never served by the switch).
    def v1_pct(value, metric):
        if unavailable:
            return None
        if value is None and ms_.get(metric) == "NO_EVENTS":
            return 50.0
        return value
    colorable = (status == "OK" and ms_.get("stocksUpPct") == "OK" and ms_.get("volumeBuyPct") == "OK")
    unch = _num(card.get("unchangedVolume"))
    unk = _num(card.get("unknownVolume"))
    return {
        "sector": sector,
        "breadth_pct": v1_pct(card.get("breadthPct"), "breadthPct"),
        "momentum_pct": v1_pct(up_pct, "stocksUpPct"),
        "nh": _int_or_none(card.get("nh")), "nl": _int_or_none(card.get("nl")),
        "up": _int_or_none(card.get("up")), "down": _int_or_none(card.get("down")),
        "totalVolume": _num(card.get("totalValidVolume")),
        "advancingVolume": _num(card.get("buyVolume")),
        "decliningVolume": _num(card.get("sellVolume")),
        "unchangedVolume": None if unch is None and unk is None else round((unch or 0.0) + (unk or 0.0), 2),
        "advancingVolumePct": card.get("upVolumeShareOfTotalPct"),
        "decliningVolumePct": card.get("downVolumeShareOfTotalPct"),
        "stocksScanned": _int_or_none(card.get("eligible")),
        "stocksWithVolume": _int_or_none(card.get("validVolume")),
        "outlook": card_color(up_pct, vol_pct, prev_color, colorable, cfg),
        "v2": {"status": status, "statusReasons": list(card.get("statusReasons") or []),
               "metricStatus": dict(ms_), "stocksUpPct": up_pct, "volumeBuyPct": vol_pct,
               "momentum3Pct": None if unavailable else card.get("momentum3Pct"),
               "rvolDirectionalPct": None if unavailable else card.get("rvolDirectionalPct"),
               "unusualVolume": _int_or_none(card.get("unusualVolume")),
               "coveragePct": card.get("coveragePct")},
    }


def compat_cards(sector_cards: Optional[List[Dict[str, Any]]], prev_state: Optional[Dict[str, str]],
                 cfg=COLOR_DEFAULTS) -> Tuple[List[Dict[str, Any]], Dict[str, str]]:
    """11 v1-shaped cards in V1_ORDER + the new color state {sector: color}."""
    by = {canonical_sector(c.get("sector")): c for c in (sector_cards or [])}
    prev_state = prev_state or {}
    cards = [compat_card(s, by.get(s), prev_state.get(s), cfg) for s in V1_ORDER]
    return cards, {c["sector"]: c["outlook"] for c in cards}


def build_compat(reading: Dict[str, Any], timeframe: str, prev: Optional[Dict[str, Any]] = None,
                 cfg=COLOR_DEFAULTS) -> Optional[Dict[str, Any]]:
    """Compat file body for timeframe '10m' or '1h', or None when the reading has no such
    candle. `prev` = the currently published compat file of this timeframe (color state).
    The input state is the previous published color of the same session; a new session
    (or no previous file) starts Neutral. Replacing the same candle reuses its input state."""
    if timeframe == "10m":
        block = reading.get("tenMinute")
        if not block:
            return None
        start, end, schema = block.get("candleStartUtc"), block.get("candleEndUtc"), COMPAT_SCHEMA_10M
    elif timeframe == "1h":
        block = reading.get("oneHour")
        if not block or "views" not in block:
            return None
        start, end, schema = block.get("hourStartUtc"), block.get("hourEndUtc"), COMPAT_SCHEMA_1H
    else:
        raise ValueError(timeframe)
    if not start:
        return None
    day = reading.get("sessionDate")
    state_in: Dict[str, str] = {}
    if prev and prev.get("sessionDate") == day:
        if prev.get("candleStartUtc") == start:
            state_in = dict(prev.get("colorStateIn") or {})
        else:
            state_in = dict(prev.get("colorState") or {})
    view = ((block.get("views") or {}).get("all") or {})
    cards, state = compat_cards(view.get("sectorCards"), state_in, cfg)
    if timeframe == "1h":
        # 1h status from the hour view's own status, not the 10m reading's.
        status = (view.get("totals") or {}).get("status") or "UNAVAILABLE"
    else:
        status = reading.get("status")
    if any(c["v2"]["status"] == "UNAVAILABLE" for c in cards):
        status = "SECTOR_UNAVAILABLE"   # the switch serves v1 for this file
    out = {"schema": schema, "asOfUtc": reading.get("builtAtUtc"), "candleStartUtc": start,
           "candleEndUtc": end, "sessionDate": day, "status": status,
           "readingStatus": reading.get("status"),
           "sectorCards": cards, "colorState": state, "colorStateIn": state_in,
           "colorRules": dict(cfg), "shadow": True, "evidenceOnly": True}
    if timeframe == "1h":
        out["partial"] = bool(block.get("partial"))
        out["durationMinutes"] = block.get("durationMinutes")
    return out
