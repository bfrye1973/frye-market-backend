#!/usr/bin/env python3
"""Engine 25 — 10m sector cards v2 SHADOW builder (CLI). v1 is not touched.

Modes
  baseline  Fetch ~30 calendar days of 10m candles per stock (1 Polygon call per
            stock) and write per-stock, per-slot median volume for the prior
            sessions. Kept in the GitHub Actions cache only — never committed.
  build     Fetch the last 2 days of 10m candles per stock (1 call per stock, like
            v1) and write one v2 reading (plus the v1 replica) for the last
            finished regular-session candle.
  replay    Offline. Read per-symbol candle files from --bars-dir (<SYM>.json,
            list of {t,o,h,l,c,v}) and write one reading per finished candle of
            --date. Never downloads; bulk history needs owner approval first.

Output never contains per-stock prices or volume — only sector/view totals.
Errors in this script never touch v1 files or jobs.

Env: POLY_KEY / POLYGON_API_KEY / POLYGON_API, FD_MAX_WORKERS (default 10).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import engine25_10m_v2 as v2  # noqa: E402

DEFAULT_SECTORS_DIR = os.path.join("data", "sectors")
DEFAULT_SP500 = os.path.join("data", "engine25", "sp500_members.csv")
MAX_WORKERS = int(os.environ.get("FD_MAX_WORKERS", "10"))


def load_v1_flags_fn():
    """Import v1's own flag function (read-only use). None if unavailable."""
    try:
        import build_outlook_source_from_polygon as v1  # noqa: WPS433
        return v1.compute_intraday_flags_10m
    except Exception as exc:  # pragma: no cover
        print(f"[v2] v1 replica disabled: {exc}", flush=True)
        return None


def read_symbols(path: str) -> List[str]:
    out = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            s = (row.get("Symbol") or row.get("symbol") or "").strip().upper()
            if s:
                out.append(s)
    return out


def load_universe(sectors_dir: str) -> Dict[str, str]:
    uni: Dict[str, str] = {}
    for name in sorted(os.listdir(sectors_dir)):
        if name.lower().endswith(".csv"):
            sector = os.path.splitext(name)[0]
            for s in read_symbols(os.path.join(sectors_dir, name)):
                uni.setdefault(s, sector)
    if not uni:
        raise SystemExit(f"no sector CSVs in {sectors_dir}")
    return uni


def load_es_members(path: str) -> Dict[str, str]:
    out = {}
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            s = (row.get("Symbol") or "").strip().upper()
            if s:
                out[s] = (row.get("GICS Sector") or "Unknown").strip()
    return out


# ------------------------------------------------------------------ Polygon

def _poly_key():
    for name in ("POLY_KEY", "POLYGON_API_KEY", "POLYGON_API"):
        if os.environ.get(name):
            return os.environ[name]
    return None


def fetch_bars(ticker: str, start: date, end: date, key: str) -> List[Dict[str, Any]]:
    import urllib.error
    import urllib.parse
    import urllib.request
    url = (f"https://api.polygon.io/v2/aggs/ticker/{urllib.parse.quote(ticker)}/range/10/minute/"
           f"{start.isoformat()}/{end.isoformat()}?"
           + urllib.parse.urlencode({"adjusted": "true", "sort": "asc", "limit": 50000, "apiKey": key}))
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "frye/engine25-10m-v2-shadow"})
            with urllib.request.urlopen(req, timeout=25) as resp:
                js = json.loads(resp.read().decode("utf-8"))
            return js.get("results") or []
        except urllib.error.HTTPError as e:
            if e.code == 401:
                raise SystemExit("Polygon 401 — check key/plan")
            if e.code in (429, 500, 502, 503, 504) and attempt < 3:
                time.sleep(0.4 * (1.6 ** attempt)); continue
            return []
        except Exception:
            if attempt < 3:
                time.sleep(0.4 * (1.6 ** attempt)); continue
            return []
    return []


def fetch_all(symbols: List[str], start: date, end: date) -> Dict[str, List[Dict[str, Any]]]:
    key = _poly_key()
    if not key:
        raise SystemExit("no Polygon key")
    out: Dict[str, List[Dict[str, Any]]] = {}
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        for sym, bars in zip(symbols, ex.map(lambda s: fetch_bars(s, start, end, key), symbols)):
            out[sym] = bars
    print(f"[v2] fetched {len(symbols)} symbols ({len(symbols)} calls) {start}..{end}", flush=True)
    return out


# ------------------------------------------------------------------ io

def write_json(path: str, obj: Any) -> None:
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    tmp.replace(p)


def read_baselines(path: str) -> Dict[str, Dict[int, float]]:
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
        return {s: {int(k): float(v) for k, v in slots.items()} for s, slots in raw.get("baselines", {}).items()}
    except Exception:
        return {}


def ny_today(now_ms: int) -> str:
    return v2.session_date(now_ms)


def parse_now(s: str | None) -> int:
    if not s:
        return int(time.time() * 1000)
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


# ------------------------------------------------------------------ modes

def cmd_baseline(a) -> int:
    universe = load_universe(a.sectors_dir)
    es = load_es_members(a.sp500)
    symbols = sorted(set(universe) | set(es))
    now_ms = parse_now(a.now)
    today = date.fromisoformat(ny_today(now_ms))
    bars = fetch_all(symbols, today - timedelta(days=a.days), today)
    base = {}
    for s, b in bars.items():
        m = v2.build_baseline(v2.clean_bars(b), today.isoformat())
        if m:
            base[s] = {str(k): round(v, 2) for k, v in m.items()}
    write_json(a.out, {"schema": "engine25.tenMinV2Baseline@1", "sessionDate": today.isoformat(),
                       "builtAtUtc": v2.iso(int(time.time() * 1000)), "symbols": len(base), "baselines": base})
    print(f"[v2] baseline for {len(base)}/{len(symbols)} symbols -> {a.out}", flush=True)
    return 0


def cmd_build(a) -> int:
    universe = load_universe(a.sectors_dir)
    es = load_es_members(a.sp500)
    symbols = sorted(set(universe) | set(es))
    now_ms = parse_now(a.now)
    meta = {"universeSize": len(universe), "esMembers": len(es),
            "esMembersOutsideUniverse": sorted(set(es) - set(universe)),
            "polygonCalls": 0}
    if v2.latest_finished_candle(now_ms) is None:
        reading = v2.build_reading({}, universe, es, now_ms, extra_meta=meta)
    else:
        today = date.fromisoformat(ny_today(now_ms))
        bars = fetch_all(symbols, today - timedelta(days=1), today)
        meta["polygonCalls"] = len(symbols)
        baselines = read_baselines(a.baseline) if a.baseline else {}
        meta["baselineSymbols"] = len(baselines)
        meta["baselineStatus"] = "OK" if baselines else "MISSING_WEIGHT_1"
        reading = v2.build_reading(bars, universe, es, now_ms, baselines=baselines,
                                   v1_flags_fn=load_v1_flags_fn(), extra_meta=meta,
                                   built_at_ms=int(time.time() * 1000))
    write_json(a.out, reading)
    t = (reading.get("views") or {}).get("all", {}).get("totals", {})
    print(f"[v2] {reading['status']} candle={reading.get('candleAz')} AZ "
          f"volBuy={t.get('volumeBuyPct')} weighted={t.get('volumeBuyPctWeighted')} "
          f"up={t.get('stocksUpPct')} cov={t.get('coveragePct')}", flush=True)
    return 0


def cmd_replay(a) -> int:
    universe = load_universe(a.sectors_dir)
    es = load_es_members(a.sp500)
    bars: Dict[str, List[Dict[str, Any]]] = {}
    for s in sorted(set(universe) | set(es)):
        p = Path(a.bars_dir) / f"{s}.json"
        if p.exists():
            try:
                bars[s] = v2.clean_bars(json.loads(p.read_text(encoding="utf-8")))
            except Exception:
                bars[s] = []
    day = a.date
    baselines = {s: v2.build_baseline(b, day) for s, b in bars.items()}
    v1fn = load_v1_flags_fn()
    open_ms = int(datetime.fromisoformat(f"{day}T09:30:00").replace(tzinfo=v2.NY).timestamp() * 1000)
    n = 0
    for slot in range(v2.SLOTS):
        start = open_ms + slot * v2.BAR_MS
        now_ms = start + v2.BAR_MS + 60_000  # one minute after the candle closed
        r = v2.build_reading(bars, universe, es, now_ms, baselines=baselines, v1_flags_fn=v1fn,
                             extra_meta={"replay": True, "polygonCalls": 0})
        hhmm = datetime.fromtimestamp(start / 1000, v2.AZ).strftime("%H%M")
        write_json(str(Path(a.out_dir) / day / f"{hhmm}.json"), r)
        n += 1
    print(f"[v2] replay {day}: {n} readings, {len(bars)} symbols with candle files", flush=True)
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sectors-dir", default=DEFAULT_SECTORS_DIR)
    ap.add_argument("--sp500", default=DEFAULT_SP500)
    sub = ap.add_subparsers(dest="mode", required=True)
    b = sub.add_parser("baseline"); b.add_argument("--out", required=True)
    b.add_argument("--days", type=int, default=32); b.add_argument("--now")
    c = sub.add_parser("build"); c.add_argument("--out", required=True)
    c.add_argument("--baseline"); c.add_argument("--now")
    r = sub.add_parser("replay"); r.add_argument("--bars-dir", required=True)
    r.add_argument("--date", required=True); r.add_argument("--out-dir", required=True)
    a = ap.parse_args(argv)
    return {"baseline": cmd_baseline, "build": cmd_build, "replay": cmd_replay}[a.mode](a)


if __name__ == "__main__":
    sys.exit(main())
