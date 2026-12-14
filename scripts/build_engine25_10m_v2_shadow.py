#!/usr/bin/env python3
"""Engine 25 — Index Sector Cards v2 SHADOW builder (CLI). v1 is not touched.

Modes
  target    Print the pinned target (JSON: nowUtc, candleStartUtc or null, reason).
            The workflow pins --now ONCE at job start and passes it to every step.
  baseline  ~32 calendar days of 10m candles per stock (1 Polygon call each) ->
            per-stock, per-slot median volume of prior sessions. Actions cache only.
            Refuses to run when there is no regular candle to build.
  build     One reading (10m, plus 1h when an hour just completed) for the pinned
            candle. Fetch window: 6 calendar days (prior session close for the gap).
  publish   Write a reading into a shadow-branch checkout, safely:
            one file per candle; an existing candle file is replaced only by a
            better reading (status rank, then coverage) built within 15 min of
            the candle end; `latest` only moves forward in candle time.
            Also writes the v1-shaped compat cards (data/compat/*_cards_v2.json,
            #826) under the same rules, for the INDEX_CARDS_SOURCE=v2 switch.
  baseline-ext / build-ext / publish-ext
            EXTENDED stock sessions (PRE 04:00-09:30 ET, POST close-20:00 ET), #805 design:
            own module (engine25_10m_v2_ext.py), own baseline per phase+slot, own paths
            (data/extended/...). Never writes the regular latest/history or the compat
            (live card) files. Workflow runs them only with ENGINE25_CARDS_V2_EXTENDED_ENABLED=1.
  replay    Offline: per-symbol candle files (<SYM>.json) -> one reading per slot.
            Never downloads. Replay uses today's S&P list (survivorship bias: label it).

No per-stock prices/volume are ever written. Env: POLY_KEY / POLYGON_API_KEY /
POLYGON_API, FD_MAX_WORKERS (default 10).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Tuple

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import engine25_10m_v2 as v2  # noqa: E402
import engine25_10m_v2_ext as v2x  # noqa: E402

DEFAULT_SECTORS_DIR = os.path.join("data", "sectors")
DEFAULT_SP500 = os.path.join("data", "engine25", "sp500_members.csv")
SP500_AS_OF = "2026-12-07"
MAX_WORKERS = int(os.environ.get("FD_MAX_WORKERS", "10"))
STATUS_RANK = {"OK": 3, "LOW_COVERAGE": 2, "FEED_FAILURE": 1}
REPLACE_WINDOW_MS = 15 * 60_000


def load_v1_flags_fn():
    try:
        import build_outlook_source_from_polygon as v1  # read-only use of v1's own function
        return v1.compute_intraday_flags_10m
    except Exception as exc:  # pragma: no cover
        print(f"[v2] v1 comparator disabled: {exc}", flush=True)
        return None


def read_symbols(path: str) -> List[str]:
    with open(path, newline="", encoding="utf-8-sig") as f:
        return [s for s in ((r.get("Symbol") or r.get("symbol") or "").strip().upper()
                            for r in csv.DictReader(f)) if s]


CANONICAL = {"tech": "Information Technology", "healthcare": "Health Care"}


def load_universe(sectors_dir: str) -> Dict[str, str]:
    """symbol -> canonical sector. Fails on a symbol listed in two sectors."""
    uni: Dict[str, str] = {}
    for name in sorted(os.listdir(sectors_dir)):
        if not name.lower().endswith(".csv"):
            continue
        raw = os.path.splitext(name)[0]
        sector = CANONICAL.get(raw.lower(), raw)
        for s in read_symbols(os.path.join(sectors_dir, name)):
            if s in uni and uni[s] != sector:
                raise SystemExit(f"symbol {s} in two sectors: {uni[s]} / {sector}")
            uni[s] = sector
    if not uni:
        raise SystemExit(f"no sector CSVs in {sectors_dir}")
    return uni


def load_sp500(path: str) -> Dict[str, str]:
    out = {}
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            s = (row.get("Symbol") or "").strip().upper()
            if s:
                if s in out:
                    raise SystemExit(f"duplicate S&P symbol {s}")
                out[s] = (row.get("GICS Sector") or "Unknown").strip()
    return out


# ------------------------------------------------------------------ Polygon

def _poly_key():
    for name in ("POLY_KEY", "POLYGON_API_KEY", "POLYGON_API"):
        if os.environ.get(name):
            return os.environ[name]
    return None


def fetch_bars(ticker: str, start: date, end: date, key: str) -> Tuple[str, List[Dict[str, Any]]]:
    """Returns (status, bars). status: OK | NO_RESULTS | HTTP_<code> | ERROR. Never hides a failure."""
    import urllib.error
    import urllib.parse
    import urllib.request
    url = (f"https://api.polygon.io/v2/aggs/ticker/{urllib.parse.quote(ticker)}/range/10/minute/"
           f"{start.isoformat()}/{end.isoformat()}?"
           + urllib.parse.urlencode({"adjusted": "true", "sort": "asc", "limit": 50000, "apiKey": key}))
    last = "ERROR"
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "frye/engine25-cards-v2-shadow"})
            with urllib.request.urlopen(req, timeout=25) as resp:
                js = json.loads(resp.read().decode("utf-8"))
            rows = js.get("results") or []
            if js.get("status") not in ("OK", "DELAYED") and not rows:
                return ("NO_RESULTS" if js.get("resultsCount", 0) == 0 else "ERROR"), []
            return ("OK" if rows else "NO_RESULTS"), rows
        except urllib.error.HTTPError as e:
            last = f"HTTP_{e.code}"
            if e.code == 401:
                raise SystemExit("Polygon 401 — check key/plan")
            if e.code in (429, 500, 502, 503, 504) and attempt < 3:
                time.sleep(0.4 * (1.6 ** attempt)); continue
            return last, []
        except Exception:
            last = "ERROR"
            if attempt < 3:
                time.sleep(0.4 * (1.6 ** attempt)); continue
    return last, []


def fetch_all(symbols: List[str], start: date, end: date):
    key = _poly_key()
    if not key:
        raise SystemExit("no Polygon key")
    bars, status = {}, {}
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        for sym, (st, rows) in zip(symbols, ex.map(lambda s: fetch_bars(s, start, end, key), symbols)):
            bars[sym], status[sym] = rows, st
    counts = Counter(status.values())
    print(f"[v2] {len(symbols)} calls {start}..{end}: {dict(counts)}", flush=True)
    return bars, status, dict(counts)


# ------------------------------------------------------------------ io

def write_json(path, obj) -> None:
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    tmp.replace(p)


def read_baselines(path: str, session_day: str):
    """Returns (baselines, status). Fails closed: wrong schema, missing/other session date,
    or bad medians -> no baseline (weighted metrics null). Never weight 1."""
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception as exc:
        return {}, {"status": "MISSING", "error": type(exc).__name__}
    if raw.get("schema") != "engine25.cardsV2Baseline@1":
        return {}, {"status": "INVALID", "error": "schema"}
    if raw.get("sessionDate") != session_day:
        return {}, {"status": "STALE", "sessionDate": raw.get("sessionDate")}
    out, bad = {}, 0
    for sym, slots in (raw.get("baselines") or {}).items():
        try:
            m = {int(k): float(v) for k, v in slots.items()}
        except (TypeError, ValueError, AttributeError):
            bad += 1
            continue
        if not m or any(not (0 <= k < 39) or not (v > 0) or v != v for k, v in m.items()):
            bad += 1
            continue
        out[sym] = m
    return out, {"status": "OK", "sessionDate": session_day, "symbols": len(out), "rejectedSymbols": bad}


def parse_now(s) -> int:
    if not s:
        return int(time.time() * 1000)
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


def ms_of(iso_s: str) -> int:
    return parse_now(iso_s)


# ------------------------------------------------------------------ modes

def cmd_target(a) -> int:
    """candleStartUtc / sessionDate are REGULAR only (unchanged). Extended candles are reported
    separately (extCandleStartUtc, phase) so a regular step can never pick one up."""
    now = parse_now(a.now)
    c = v2.latest_finished_candle(now)
    x = None if c else v2x.latest_finished_ext_candle(now)
    print(json.dumps({"nowUtc": v2.iso(now), "candleStartUtc": v2.iso(c),
                      "reason": None if c else v2.closed_reason(now),
                      "sessionDate": v2.session_date(c) if c else None,
                      "phase": "REGULAR" if c else (x[0] if x else None),
                      "extCandleStartUtc": v2.iso(x[3]) if x else None,
                      "extSessionDate": x[1] if x else None}))
    return 0


def cmd_baseline(a) -> int:
    now = parse_now(a.now)
    if v2.latest_finished_candle(now) is None:
        print("[v2] no regular candle at the pinned time; baseline not built", flush=True)
        return 0
    universe, sp = load_universe(a.sectors_dir), load_sp500(a.sp500)
    symbols = sorted(set(universe) | set(sp))
    today = date.fromisoformat(v2.session_date(now))
    bars, status, counts = fetch_all(symbols, today - timedelta(days=a.days), today)
    base = {}
    for s, b in bars.items():
        m = v2.build_baseline(v2.clean_bars(b), today.isoformat())
        if m:
            base[s] = {str(k): round(v, 2) for k, v in m.items()}
    write_json(a.out, {"schema": "engine25.cardsV2Baseline@1", "sessionDate": today.isoformat(),
                       "builtAtUtc": v2.iso(int(time.time() * 1000)), "symbols": len(base),
                       "fetch": counts, "baselines": base})
    print(f"[v2] baseline {len(base)}/{len(symbols)} -> {a.out}", flush=True)
    return 0


def cmd_build(a) -> int:
    universe, sp = load_universe(a.sectors_dir), load_sp500(a.sp500)
    now = parse_now(a.now)
    meta = {"universeSize": len(universe), "sp500Members": len(sp), "sp500AsOf": SP500_AS_OF,
            "sp500OutsideUniverse": sorted(set(sp) - set(universe)), "polygonCalls": 0}
    if v2.latest_finished_candle(now) is None:
        reading = v2.build_reading({}, universe, sp, now, extra_meta=meta, include_1h=a.with_1h)
    else:
        symbols = sorted(set(universe) | set(sp))
        today = date.fromisoformat(v2.session_date(now))
        bars, status, counts = fetch_all(symbols, today - timedelta(days=6), today)
        meta.update({"polygonCalls": len(symbols), "fetch": counts})
        baselines, bstat = (read_baselines(a.baseline, today.isoformat()) if a.baseline
                            else ({}, {"status": "MISSING"}))
        meta["baseline"] = bstat
        reading = v2.build_reading(bars, universe, sp, now, fetch_status=status, baselines=baselines,
                                   v1_flags_fn=load_v1_flags_fn(), extra_meta=meta,
                                   built_at_ms=int(time.time() * 1000), include_1h=a.with_1h)
    write_json(a.out, reading)
    t = ((reading.get("tenMinute") or {}).get("views") or {}).get("all", {}).get("totals", {})
    print(f"[v2] {reading['status']} 10m={(reading.get('tenMinute') or {}).get('candleAz')} "
          f"1h={(reading.get('oneHour') or {}).get('hourAz')} volBuy={t.get('volumeBuyPct')} "
          f"up={t.get('stocksUpPct')} cov={t.get('coveragePct')}", flush=True)
    return 0


def _better(new: Dict[str, Any], old: Dict[str, Any]) -> bool:
    rn, ro = STATUS_RANK.get(new.get("status"), 0), STATUS_RANK.get(old.get("status"), 0)
    if rn != ro:
        return rn > ro
    cov = lambda r: (((r.get("tenMinute") or {}).get("views") or {}).get("all", {}).get("totals", {})
                     .get("coveragePct") or 0)
    return cov(new) > cov(old)


def _compact(r: Dict[str, Any]) -> Dict[str, Any]:
    """What a revision looked like: status, times and view totals (no sector cards)."""
    def views(block):
        if not block or "views" not in block:
            return None
        return {"views": {k: {"totals": v["totals"]} for k, v in block["views"].items()}}
    return {"status": r.get("status"), "builtAtUtc": r.get("builtAtUtc"),
            "publication": r.get("publication"), "tenMinute": views(r.get("tenMinute")),
            "oneHour": views(r.get("oneHour"))}


def publish(reading: Dict[str, Any], root: Path, now_ms: int, color_cfg=None) -> str:
    """Returns the action taken. Pure file logic so it can be tested.
    Every write records publication.publishedAtUtc and a revision number; a replaced
    reading keeps the earlier revisions (priorRevisions) so nothing is backdated."""
    ten = reading.get("tenMinute")
    if not ten or reading.get("status") not in STATUS_RANK:
        return "SKIP_NO_CANDLE"
    start = ms_of(ten["candleStartUtc"])
    dt = datetime.fromtimestamp(start / 1000, v2.AZ)
    rel = root / "data" / "history" / f"{dt:%Y-%m-%d}" / f"{dt:%H%M}.json"
    action, prior, rev = "WRITE", [], 1
    if rel.exists():
        old = json.loads(rel.read_text(encoding="utf-8"))
        late = now_ms - (start + v2.BAR_MS) > REPLACE_WINDOW_MS
        if late or not _better(reading, old):
            return "KEEP_EXISTING"
        action = "REPLACE"
        prior = list(old.get("priorRevisions") or []) + [_compact(old)]
        rev = int((old.get("publication") or {}).get("revision", 1)) + 1
    reading = dict(reading, publication={"publishedAtUtc": v2.iso(now_ms), "revision": rev},
                   priorRevisions=prior)
    write_json(rel, reading)
    latest = root / "data" / "engine25_cards_v2.json"
    cur = None
    if latest.exists():
        try:
            cur = json.loads(latest.read_text(encoding="utf-8"))
        except Exception:
            cur = None
    cur_start = ms_of(cur["tenMinute"]["candleStartUtc"]) if cur and cur.get("tenMinute") else -1
    if start > cur_start or (start == cur_start and action == "REPLACE"):
        write_json(latest, reading)
    try:
        publish_compat(reading, root, now_ms, action, color_cfg)
    except Exception as exc:   # never block the main shadow publish (#826 review)
        print(f"[v2] compat publish failed, history/latest kept: {type(exc).__name__}: {exc}",
              file=sys.stderr, flush=True)
    return action


COMPAT_FILES = {"10m": ("data", "compat", "outlook_intraday_cards_v2.json"),
                "1h": ("data", "compat", "outlook_hourly_cards_v2.json")}


def publish_compat(reading: Dict[str, Any], root: Path, now_ms: int, action: str,
                   color_cfg=None) -> Dict[str, str]:
    """v1-shaped compat files (#826), same rules as `latest`: only move forward in candle
    time; the same candle is rewritten only on REPLACE. 1h file only when a 1h reading exists.
    Returns {timeframe: action}."""
    cfg = color_cfg or v2.COLOR_DEFAULTS
    done = {}
    for tf, parts in COMPAT_FILES.items():
        path = root.joinpath(*parts)
        cur = None
        if path.exists():
            try:
                cur = json.loads(path.read_text(encoding="utf-8"))
            except Exception:
                cur = None
        body = v2.build_compat(reading, tf, cur, cfg)
        if body is None:
            done[tf] = "SKIP_NO_CANDLE"
            continue
        start = ms_of(body["candleStartUtc"])
        cur_start = ms_of(cur["candleStartUtc"]) if cur and cur.get("candleStartUtc") else -1
        if start < cur_start or (start == cur_start and action != "REPLACE"):
            done[tf] = "KEEP_EXISTING"
            continue
        rev = 1
        if cur and start == cur_start:
            rev = int((cur.get("publication") or {}).get("revision", 1)) + 1
        body["publication"] = {"publishedAtUtc": v2.iso(now_ms), "revision": rev}
        write_json(path, body)
        done[tf] = "WRITE" if rev == 1 else "REPLACE"
    return done


def cmd_compat(a) -> int:
    """Test runs only: write the compat card files into a test-branch checkout."""
    reading = json.loads(Path(a.reading).read_text(encoding="utf-8"))
    print(json.dumps(publish_compat(reading, Path(a.root), parse_now(a.now), "WRITE")))
    return 0


def cmd_publish(a) -> int:
    reading = json.loads(Path(a.reading).read_text(encoding="utf-8"))
    cfg = dict(v2.COLOR_DEFAULTS)
    for k in cfg:
        val = getattr(a, f"color_{k}", None)
        if val is not None:
            cfg[k] = float(val)
    print(publish(reading, Path(a.root), parse_now(a.now), cfg))
    return 0


# ------------------------------------------------------------------ extended (PRE / POST)

EXT_LATEST = ("data", "extended", "engine25_cards_v2_extended.json")
EXT_HISTORY = ("data", "extended", "history")


def read_ext_baselines(path: str, session_day: str):
    """Same fail-closed checks as the regular baseline, per phase and slot."""
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception as exc:
        return {}, {"status": "MISSING", "error": type(exc).__name__}
    if raw.get("schema") != "engine25.cardsV2ExtBaseline@1":
        return {}, {"status": "INVALID", "error": "schema"}
    if raw.get("sessionDate") != session_day:
        return {}, {"status": "STALE", "sessionDate": raw.get("sessionDate")}
    out, bad = {}, 0
    limits = {"PRE": 33, "POST": 24}
    for sym, phases in (raw.get("baselines") or {}).items():
        try:
            m = {ph: {int(k): float(v) for k, v in slots.items()} for ph, slots in phases.items()}
        except (TypeError, ValueError, AttributeError):
            bad += 1
            continue
        if not m or any(ph not in limits or any(not (0 <= k < limits[ph]) or not (v > 0) or v != v
                                                for k, v in sl.items()) for ph, sl in m.items()):
            bad += 1
            continue
        out[sym] = m
    return out, {"status": "OK", "sessionDate": session_day, "symbols": len(out), "rejectedSymbols": bad}


def cmd_baseline_ext(a) -> int:
    now = parse_now(a.now)
    x = v2x.latest_finished_ext_candle(now)
    if x is None:
        print("[v2x] no extended candle at the pinned time; baseline not built", flush=True)
        return 0
    universe, sp = load_universe(a.sectors_dir), load_sp500(a.sp500)
    symbols = sorted(set(universe) | set(sp))
    today = date.fromisoformat(x[1])
    bars, status, counts = fetch_all(symbols, today - timedelta(days=a.days), today)
    base = {}
    for s, b in bars.items():
        m = v2x.build_ext_baseline(v2.clean_bars(b), today.isoformat())
        if m:
            base[s] = {ph: {str(k): round(v, 2) for k, v in sl.items()} for ph, sl in m.items()}
    write_json(a.out, {"schema": "engine25.cardsV2ExtBaseline@1", "sessionDate": today.isoformat(),
                       "builtAtUtc": v2.iso(int(time.time() * 1000)), "symbols": len(base),
                       "fetch": counts, "baselines": base})
    print(f"[v2x] ext baseline {len(base)}/{len(symbols)} -> {a.out}", flush=True)
    return 0


def cmd_build_ext(a) -> int:
    universe, sp = load_universe(a.sectors_dir), load_sp500(a.sp500)
    now = parse_now(a.now)
    meta = {"universeSize": len(universe), "sp500Members": len(sp), "sp500AsOf": SP500_AS_OF,
            "polygonCalls": 0}
    x = v2x.latest_finished_ext_candle(now)
    if x is None:
        reading = v2x.build_ext_reading({}, universe, sp, now, extra_meta=meta, include_1h=a.with_1h)
    else:
        symbols = sorted(set(universe) | set(sp))
        today = date.fromisoformat(x[1])
        bars, status, counts = fetch_all(symbols, today - timedelta(days=6), today + timedelta(days=1))
        meta.update({"polygonCalls": len(symbols), "fetch": counts})
        baselines, bstat = (read_ext_baselines(a.baseline, today.isoformat()) if a.baseline
                            else ({}, {"status": "MISSING"}))
        meta["baseline"] = bstat
        reading = v2x.build_ext_reading(bars, universe, sp, now, fetch_status=status, baselines=baselines,
                                        extra_meta=meta, built_at_ms=int(time.time() * 1000),
                                        include_1h=a.with_1h)
    write_json(a.out, reading)
    t = ((reading.get("tenMinute") or {}).get("views") or {}).get("all", {}).get("totals", {})
    print(f"[v2x] {reading['status']} phase={reading.get('phase')} 10m={(reading.get('tenMinute') or {}).get('candleAz')} "
          f"volBuy={t.get('volumeBuyPct')} up={t.get('stocksUpPct')} cov={t.get('coveragePct')}", flush=True)
    return 0


def publish_ext(reading: Dict[str, Any], root: Path, now_ms: int) -> str:
    """Extended readings only, to data/extended/... (same one-file-per-candle, better-only
    replace within 15 min, latest-only-forward rules as REGULAR). Never touches the regular
    latest / history files or the compat (live card) files."""
    ten = reading.get("tenMinute")
    if (reading.get("schema") != v2x.EXT_SCHEMA or not ten or "views" not in ten
            or reading.get("phase") not in v2x.PHASES or reading.get("status") not in STATUS_RANK):
        return "SKIP_NO_CANDLE"
    start = ms_of(ten["candleStartUtc"])
    dt = datetime.fromtimestamp(start / 1000, v2.AZ)
    rel = root.joinpath(*EXT_HISTORY) / f"{dt:%Y-%m-%d}" / f"{dt:%H%M}.json"
    action, prior, rev = "WRITE", [], 1
    if rel.exists():
        old = json.loads(rel.read_text(encoding="utf-8"))
        late = now_ms - (start + v2.BAR_MS) > REPLACE_WINDOW_MS
        if late or not _better(reading, old):
            return "KEEP_EXISTING"
        action = "REPLACE"
        prior = list(old.get("priorRevisions") or []) + [_compact(old)]
        rev = int((old.get("publication") or {}).get("revision", 1)) + 1
    reading = dict(reading, publication={"publishedAtUtc": v2.iso(now_ms), "revision": rev},
                   priorRevisions=prior)
    write_json(rel, reading)
    latest = root.joinpath(*EXT_LATEST)
    cur = None
    if latest.exists():
        try:
            cur = json.loads(latest.read_text(encoding="utf-8"))
        except Exception:
            cur = None
    cur_start = ms_of(cur["tenMinute"]["candleStartUtc"]) if cur and cur.get("tenMinute") else -1
    if start > cur_start or (start == cur_start and action == "REPLACE"):
        write_json(latest, reading)
    return action


def cmd_publish_ext(a) -> int:
    reading = json.loads(Path(a.reading).read_text(encoding="utf-8"))
    print(publish_ext(reading, Path(a.root), parse_now(a.now)))
    return 0


def cmd_replay(a) -> int:
    universe, sp = load_universe(a.sectors_dir), load_sp500(a.sp500)
    bars, status = {}, {}
    for s in sorted(set(universe) | set(sp)):
        p = Path(a.bars_dir) / f"{s}.json"
        if p.exists():
            try:
                bars[s], status[s] = json.loads(p.read_text(encoding="utf-8")), "OK"
            except Exception:
                bars[s], status[s] = [], "ERROR"
        else:
            bars[s], status[s] = [], "NO_RESULTS"
    day = a.date
    info = v2.session_info(day)
    if not info["open"]:
        print(f"[v2] {day} is not a session day ({info['reason']})")
        return 0
    cleaned = {s: v2.clean_bars(b) for s, b in bars.items()}
    baselines = {s: v2.build_baseline(b, day) for s, b in cleaned.items()}
    v1fn = load_v1_flags_fn()
    meta = {"replay": True, "polygonCalls": 0, "membershipNote": f"S&P list as of {SP500_AS_OF} (survivorship bias)"}
    for slot in range(info["slots"]):
        start = v2.slot_start(day, slot)
        now = start + v2.BAR_MS + 60_000
        r = v2.build_reading(bars, universe, sp, now, fetch_status=status, baselines=baselines,
                             v1_flags_fn=v1fn, extra_meta=meta, include_1h=a.with_1h)
        hhmm = datetime.fromtimestamp(start / 1000, v2.AZ).strftime("%H%M")
        write_json(str(Path(a.out_dir) / day / f"{hhmm}.json"), r)
    print(f"[v2] replay {day}: {info['slots']} readings", flush=True)
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sectors-dir", default=DEFAULT_SECTORS_DIR)
    ap.add_argument("--sp500", default=DEFAULT_SP500)
    sub = ap.add_subparsers(dest="mode", required=True)
    t = sub.add_parser("target"); t.add_argument("--now")
    b = sub.add_parser("baseline"); b.add_argument("--out", required=True)
    b.add_argument("--days", type=int, default=32); b.add_argument("--now")
    c = sub.add_parser("build"); c.add_argument("--out", required=True)
    c.add_argument("--baseline"); c.add_argument("--now")
    c.add_argument("--with-1h", action="store_true", help="also build the 1h reading (owner OK required)")
    cp = sub.add_parser("compat"); cp.add_argument("--reading", required=True)
    cp.add_argument("--root", required=True); cp.add_argument("--now")
    p = sub.add_parser("publish"); p.add_argument("--reading", required=True)
    p.add_argument("--root", required=True); p.add_argument("--now")
    for k, dv in v2.COLOR_DEFAULTS.items():   # D7 color thresholds (provisional)
        p.add_argument(f"--color-{k}", dest=f"color_{k}", type=float, default=None,
                       help=f"compat card color threshold (default {dv})")
    r = sub.add_parser("replay"); r.add_argument("--bars-dir", required=True)
    r.add_argument("--date", required=True); r.add_argument("--out-dir", required=True)
    r.add_argument("--with-1h", action="store_true")
    bx = sub.add_parser("baseline-ext"); bx.add_argument("--out", required=True)
    bx.add_argument("--days", type=int, default=32); bx.add_argument("--now")
    cx = sub.add_parser("build-ext"); cx.add_argument("--out", required=True)
    cx.add_argument("--baseline"); cx.add_argument("--now")
    cx.add_argument("--with-1h", action="store_true")
    px = sub.add_parser("publish-ext"); px.add_argument("--reading", required=True)
    px.add_argument("--root", required=True); px.add_argument("--now")
    a = ap.parse_args(argv)
    return {"target": cmd_target, "baseline": cmd_baseline, "build": cmd_build,
            "publish": cmd_publish, "compat": cmd_compat, "replay": cmd_replay,
            "baseline-ext": cmd_baseline_ext, "build-ext": cmd_build_ext,
            "publish-ext": cmd_publish_ext}[a.mode](a)


if __name__ == "__main__":
    sys.exit(main())
