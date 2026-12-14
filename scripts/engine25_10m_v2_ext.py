#!/usr/bin/env python3
"""Engine 25 — Index Sector Cards v2, EXTENDED stock sessions (PRE / POST). SHADOW. Pure logic.

Runs beside the regular v2 reading (`engine25_10m_v2.py`), never inside it. Design agreed on
issue #805 ("each phase uses only candles from that phase ... baselines per phase and slot;
overnight/extended never set card colors"), owner OK 2026-12-14 14:52 AZ. Evidence only.

Phases (America/New_York, NYSE session days only — weekends and NYSE holidays have none):
  PRE   04:00 -> 09:30            33 ten-minute slots, slot 0 = 04:00
  POST  close -> close + 4 h      24 slots (16:00-20:00; early-close days 13:00-17:00)
Rules (each phase on its own; never mixed with REGULAR or with the other phase):
  - Only this phase's bars of this day. No cross-phase direction, NH/NL, momentum or baseline.
  - Direction: close vs the immediately preceding slot of the SAME phase; first slot of the
    phase = bar direction (close vs open). No gap vs the regular close.
  - 1h = clock hours inside the phase (PRE 04-05 ... 08-09, then 09:00-09:30 partial;
    POST 16-17 ... 19-20), built from the same 10m bars. No slow comparator (regular only).
  - Relative volume: own baseline per phase and slot (median of the same slot over the last
    20 session days, >= 5 days with a bar). Stocks without a baseline are left out of the
    weighted metrics (never weight 1).
  - Status: same machinery as REGULAR, but the coverage floor is EXT_LOW_COVERAGE_PCT
    (10 %, draft for owner review) because most stocks do not trade in a given extended
    10m candle (probe 2026-12-14). Every extended reading carries lowerConfidence: true.
  - Concentration: top10VolumeSharePct per view (share of the view's valid volume in its
    10 largest stocks) — extended volume is concentrated in a few names.
  - Never written to the regular `latest`, history or compat (live card) files.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import statistics

import engine25_10m_v2 as v2

EXT_SCHEMA = "engine25.indexCardsV2Extended@1"
EXT_VERSION = "v2.2-ext-shadow"
BAR_MS = v2.BAR_MS
PRE_START_MIN = 4 * 60
POST_MINUTES = 4 * 60
EXT_LOW_COVERAGE_PCT = 10.0   # draft (owner review): regular uses 50 %
EXT_DEFAULTS = dict(v2.DEFAULTS, lowCoveragePct=EXT_LOW_COVERAGE_PCT)
PHASES = ("PRE", "POST")


# ------------------------------------------------------------------ calendar

def _day_start_ms(day: str, minute: int) -> int:
    """ms of `day` at `minute` past midnight, America/New_York (DST-safe)."""
    return int(datetime.fromisoformat(f"{day}T{minute // 60:02d}:{minute % 60:02d}:00")
               .replace(tzinfo=v2.NY).timestamp() * 1000)


def phase_window(day: str, phase: str) -> Optional[Dict[str, Any]]:
    """{startMin, endMin, slots} in ET minutes of the day, or None (no such phase that day)."""
    info = v2.session_info(day)
    if not info["open"]:
        return None
    if phase == "PRE":
        start, end = PRE_START_MIN, v2.OPEN_MIN
    elif phase == "POST":
        start, end = info["closeMin"], info["closeMin"] + POST_MINUTES
    else:
        raise ValueError(phase)
    return {"startMin": start, "endMin": end, "slots": (end - start) // 10, "earlyClose": info["earlyClose"]}


def phase_slot_of(t_ms: int) -> Optional[Tuple[str, str, int]]:
    """(phase, day, slot) of a 10m candle start in PRE or POST, else None."""
    dt = v2.ny_dt(t_ms)
    if dt.second or dt.microsecond:
        return None
    day = dt.date().isoformat()
    m = dt.hour * 60 + dt.minute
    for phase in PHASES:
        w = phase_window(day, phase)
        if w and w["startMin"] <= m < w["endMin"] and (m - w["startMin"]) % 10 == 0:
            return phase, day, (m - w["startMin"]) // 10
    return None


def phase_slot_start(day: str, phase: str, slot: int) -> int:
    w = phase_window(day, phase)
    return _day_start_ms(day, w["startMin"]) + slot * BAR_MS


def latest_finished_ext_candle(now_ms: int) -> Optional[Tuple[str, str, int, int]]:
    """(phase, day, slot, candleStartMs) of the candle that just finished, if it is PRE/POST."""
    start = (now_ms // BAR_MS) * BAR_MS - BAR_MS
    p = phase_slot_of(start)
    return (p[0], p[1], p[2], start) if p else None


def phase_hours(day: str, phase: str) -> List[Tuple[int, int]]:
    """(firstSlot, lastSlot) per clock hour inside the phase; the last one may be partial."""
    w = phase_window(day, phase)
    n = w["slots"]
    first_off = (6 - (w["startMin"] % 60) // 10) % 6   # slots until the first :00 (0 for 04:00/16:00)
    out, s = [], 0
    if first_off:
        out.append((0, min(first_off, n) - 1))
        s = first_off
    while s < n:
        out.append((s, min(s + 5, n - 1)))
        s += 6
    return out


# ------------------------------------------------------------------ bars

def phase_by_slot(bars: List[Dict[str, Any]], day: str, phase: str, upto_ms: int) -> Dict[int, Dict[str, Any]]:
    out = {}
    for b in bars:
        if b["t"] > upto_ms:
            continue
        p = phase_slot_of(b["t"])
        if p and p[0] == phase and p[1] == day:
            out[p[2]] = b
    return out


def build_ext_baseline(bars: List[Dict[str, Any]], before_day: str,
                       sessions: int = v2.DEFAULTS["baselineSessions"],
                       min_sessions: int = v2.DEFAULTS["baselineMinSessions"]) -> Dict[str, Dict[int, float]]:
    """{phase: {slot: median volume}} over the last `sessions` session days before `before_day`
    (session days = NYSE days on which this stock has any bar). Phase-own, slot-own."""
    by_day: Dict[str, Dict[str, Dict[int, float]]] = {}
    days = set()
    for b in bars:
        d = v2.session_date(b["t"])
        if d >= before_day or not v2.session_info(d)["open"]:
            continue
        days.add(d)
        p = phase_slot_of(b["t"])
        if not p or not b.get("volumeValid", b.get("v") is not None):
            continue
        by_day.setdefault(p[0], {}).setdefault(d, {})[p[2]] = float(b["v"])
    use = sorted(days)[-sessions:]
    out: Dict[str, Dict[int, float]] = {}
    for phase, per_day in by_day.items():
        slots = {s for d in use for s in per_day.get(d, {})}
        for s in sorted(slots):
            vals = [per_day[d][s] for d in use if s in per_day.get(d, {})]
            if len(vals) >= min_sessions:
                med = statistics.median(vals)
                if med > 0:
                    out.setdefault(phase, {})[s] = float(med)
    return out


# ------------------------------------------------------------------ per-stock observations

def _get(by, s):
    return by.get(s) if s >= 0 and by.get(s) is not None and by[s]["valid"] else None


def obs_10m_ext(bars, fetch_status: str, phase: str, day: str, slot: int, now_ms: int, baseline=None):
    if fetch_status not in v2.OK_FETCH:
        return {"state": "FETCH_FAILED"}
    candle = phase_slot_start(day, phase, slot)
    by = phase_by_slot([b for b in bars if b["t"] + BAR_MS <= now_ms], day, phase, candle)
    cur = by.get(slot)
    if cur is None:
        return {"state": "NO_CURRENT_CANDLE"}
    if not cur["valid"]:
        return {"state": "INVALID_BAR"}
    prev1 = _get(by, slot - 1)
    if slot == 0:
        direction, ref_kind = v2._direction(cur["c"], cur["o"]), "BAR_OPEN"
    else:
        direction, ref_kind = v2._direction(cur["c"], prev1["c"] if prev1 else None), "PREV_SLOT"
    base = (baseline or {}).get(slot)
    rvol = (cur["v"] / base) if (base and cur["volumeValid"]) else None
    closes = [(_get(by, s) or {}).get("c") if s >= 0 else None for s in (slot - 2, slot - 1)] + [cur["c"]]
    return {"state": "OK", "dir": direction, "refKind": ref_kind, "gap": None,
            "volume": cur["v"], "volumeValid": cur["volumeValid"], "rvol": rvol,
            "nhnl": v2._nhnl(cur["c"], [_get(by, slot - 2), prev1]) if slot >= 2 else None,
            "mom3": v2._mom3(closes) if slot >= 2 else None}


def _hour_bars(by_slot, hours):
    out = []
    for first, last in hours:
        present = [by_slot[s] for s in range(first, last + 1) if s in by_slot]
        bs = [b for b in present if b["valid"]]
        if not bs:
            out.append(None)
            continue
        vols = [b["v"] for b in bs if b["volumeValid"]]
        exp = last - first + 1
        out.append({"o": bs[0]["o"], "h": max(b["h"] for b in bs), "l": min(b["l"] for b in bs),
                    "c": bs[-1]["c"], "v": sum(vols) if vols else None, "volumeValid": bool(vols),
                    "volumeComplete": len(vols) == len(bs), "valid": True,
                    "slotsMissing": exp - len(present), "invalidSlots": len(present) - len(bs),
                    "closeAtHourEnd": last in by_slot and by_slot[last]["valid"]})
    return out


def obs_1h_ext(bars, fetch_status: str, phase: str, day: str, hour_idx: int, now_ms: int, baseline=None):
    """Same endpoint policy as the regular 1h: direction / NH-NL / momentum / RVOL need the
    hour's final 10m slot (and the previous hour's for direction). Phase-local only."""
    if fetch_status not in v2.OK_FETCH:
        return {"state": "FETCH_FAILED"}
    hours = phase_hours(day, phase)
    first, last = hours[hour_idx]
    by = phase_by_slot([b for b in bars if b["t"] + BAR_MS <= now_ms], day, phase,
                       phase_slot_start(day, phase, last))
    hb = _hour_bars(by, hours)
    cur = hb[hour_idx]
    if cur is None:
        return {"state": "INVALID_BAR"} if any(s in by for s in range(first, last + 1)) else {"state": "NO_CURRENT_CANDLE"}
    ok_end = lambda h: h is not None and h["closeAtHourEnd"]
    prev = lambda k: hb[hour_idx - k] if hour_idx - k >= 0 else None
    if not cur["closeAtHourEnd"]:
        direction, ref_kind = v2.UNKNOWN, "ENDPOINT_MISSING"
    elif hour_idx == 0:
        direction, ref_kind = v2._direction(cur["c"], cur["o"]), "BAR_OPEN"
    else:
        p1 = prev(1)
        direction = v2._direction(cur["c"], p1["c"]) if ok_end(p1) else v2.UNKNOWN
        ref_kind = "PREV_HOUR" if ok_end(p1) else "PREV_HOUR_ENDPOINT_MISSING"
    rvol = None
    slots = range(first, last + 1)
    if baseline and cur["volumeComplete"] and cur["closeAtHourEnd"] and all(s in baseline for s in slots):
        rvol = cur["v"] / sum(baseline[s] for s in slots)
    ends = cur["closeAtHourEnd"]
    p = [prev(3), prev(2), prev(1)]
    return {"state": "OK", "dir": direction, "refKind": ref_kind, "gap": None,
            "volume": cur["v"], "volumeValid": cur["volumeValid"] and cur["volumeComplete"], "rvol": rvol,
            "nhnl": v2._nhnl(cur["c"], [h if ok_end(h) else None for h in p[1:]]) if ends and hour_idx >= 2 else None,
            "nhnl3": v2._nhnl(cur["c"], [h if ok_end(h) else None for h in p]) if ends and hour_idx >= 3 else None,
            "mom3": (v2._mom3([h["c"] if ok_end(h) else None for h in p[1:]] + [cur["c"]])
                     if ends and hour_idx >= 2 else None),
            "slow10": None, "closeAtHourEnd": cur["closeAtHourEnd"], "slotsMissing": cur["slotsMissing"],
            "invalidSlots": cur["invalidSlots"], "volumeIncomplete": not cur["volumeComplete"]}


# ------------------------------------------------------------------ views

def _top10_share(obs, members) -> Optional[float]:
    vols = sorted((o["volume"] for s in members if (o := obs.get(s)) and o.get("state") == "OK"
                   and o.get("volumeValid") and o.get("volume") is not None), reverse=True)
    tot = sum(vols)
    return round(100.0 * sum(vols[:10]) / tot, 2) if tot > 0 else None


def _ext_views(obs, universe, sp500, cfg, hourly=False):
    views = {"all": v2.build_view(obs, universe, "All stocks (5,470 universe)", cfg, hourly),
             "sp500": v2.build_view(obs, sp500, "S&P 500 constituents", cfg, hourly)}
    for key, members in (("all", universe), ("sp500", sp500)):
        views[key]["totals"]["top10VolumeSharePct"] = _top10_share(obs, members)
        views[key]["totals"]["lowerConfidence"] = True
    return views


def build_ext_reading(bars_by_symbol: Dict[str, List[Dict[str, Any]]],
                      universe: Dict[str, str], sp500: Dict[str, str], now_ms: int,
                      fetch_status: Optional[Dict[str, str]] = None,
                      baselines: Optional[Dict[str, Dict[str, Dict[int, float]]]] = None,
                      cfg=EXT_DEFAULTS, built_at_ms: Optional[int] = None,
                      extra_meta: Optional[Dict[str, Any]] = None, include_1h: bool = False):
    """One PRE or POST reading for the candle that just finished, or a status-only body."""
    out: Dict[str, Any] = {"schema": EXT_SCHEMA, "version": EXT_VERSION, "shadow": True, "evidenceOnly": True,
                           "lowerConfidence": True, "neverMixedWithRegular": True,
                           "builtAtUtc": v2.iso(built_at_ms if built_at_ms is not None else now_ms),
                           "targetPinnedAtUtc": v2.iso(now_ms)}
    meta = {"rules": dict(cfg), "oneHourEnabled": include_1h, **(extra_meta or {})}
    if not v2.session_info(v2.session_date(now_ms))["calendarVerified"]:
        out.update({"status": "CALENDAR_UNVERIFIED", "phase": None, "tenMinute": None, "oneHour": None, "meta": meta})
        return out
    tgt = latest_finished_ext_candle(now_ms)
    if tgt is None:
        out.update({"status": "NOT_EXTENDED_HOURS", "phase": None, "tenMinute": None, "oneHour": None, "meta": meta})
        return out
    phase, day, slot, candle = tgt
    fetch_status = fetch_status or {s: "OK" for s in bars_by_symbol}
    syms = set(universe) | set(sp500)
    cleaned = {s: v2.clean_bars(bars_by_symbol.get(s) or []) for s in syms}
    status_of = {s: (fetch_status.get(s, "FETCH_MISSING") if s in bars_by_symbol or s in fetch_status
                     else "FETCH_MISSING") for s in syms}
    failed = sum(1 for s in universe if status_of[s] not in v2.OK_FETCH)
    fail_pct = 100.0 * failed / len(universe) if universe else 100.0
    w = phase_window(day, phase)
    out.update({"phase": phase, "sessionDate": day, "calendarVerified": True, "earlyClose": w["earlyClose"],
                "fetchFailedPct": round(fail_pct, 2)})
    ten = {"phase": phase, "candleStartUtc": v2.iso(candle), "candleEndUtc": v2.iso(candle + BAR_MS),
           "candleAz": f"{v2.az_label(candle)}-{v2.az_label(candle + BAR_MS)}", "slot": slot,
           "slotsInPhase": w["slots"], "durationMinutes": 10}
    if fail_pct > cfg["feedFailurePct"]:
        out.update({"status": "FEED_FAILURE", "tenMinute": ten, "oneHour": None, "meta": meta})
        return out
    base_of = lambda s: ((baselines or {}).get(s) or {}).get(phase)
    obs10 = {s: obs_10m_ext(cleaned[s], status_of[s], phase, day, slot, now_ms, base_of(s)) for s in syms}
    ten["views"] = _ext_views(obs10, universe, sp500, cfg)
    one = None
    hours = phase_hours(day, phase)
    hour_idx = next((i for i, (f, l) in enumerate(hours) if l == slot), None)
    if include_1h and hour_idx is not None:
        first, last = hours[hour_idx]
        start = phase_slot_start(day, phase, first)
        one = {"phase": phase, "hourIndex": hour_idx, "hourStartUtc": v2.iso(start),
               "hourEndUtc": v2.iso(candle + BAR_MS),
               "hourAz": f"{v2.az_label(start)}-{v2.az_label(candle + BAR_MS)}",
               "durationMinutes": (last - first + 1) * 10, "partial": (last - first + 1) < 6}
        obs1 = {s: obs_1h_ext(cleaned[s], status_of[s], phase, day, hour_idx, now_ms, base_of(s)) for s in syms}
        one["views"] = _ext_views(obs1, universe, sp500, cfg, hourly=True)
    cov = ten["views"]["all"]["totals"]["coveragePct"]
    out["status"] = "OK" if cov is not None and cov >= cfg["lowCoveragePct"] else "LOW_COVERAGE"
    out["tenMinute"], out["oneHour"], out["meta"] = ten, one, meta
    return out
