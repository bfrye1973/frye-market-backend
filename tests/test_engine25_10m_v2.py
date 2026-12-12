#!/usr/bin/env python3
"""Engine 25 10m cards v2 (shadow) + turn scoring — synthetic data only."""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

SCRIPTS = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "scripts"))
sys.path.insert(0, SCRIPTS)

import engine25_10m_v2 as v2  # noqa: E402
import build_engine25_10m_v2_shadow as cli  # noqa: E402
import score_engine25_10m_turns as sc  # noqa: E402
import build_outlook_source_from_polygon as v1  # noqa: E402

M = 60_000
B = v2.BAR_MS


def ms(s):
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


# Mon Dec 14 2026: regular session 14:30Z-21:00Z (9:30-16:00 ET, 7:30-14:00 AZ)
OPEN = ms("2026-12-14T14:30:00Z")


def bar(t, o, h, l, c, v):
    return {"t": t, "o": o, "h": h, "l": l, "c": c, "v": v}


def series(start, closes, vol=1000):
    out = []
    prev = closes[0]
    for i, c in enumerate(closes):
        out.append(bar(start + i * B, prev, max(prev, c) + 0.1, min(prev, c) - 0.1, c, vol))
        prev = c
    return out


class TimeRules(unittest.TestCase):
    def test_slots_regular_session_only(self):
        self.assertEqual(v2.slot_of(OPEN), 0)
        self.assertIsNone(v2.slot_of(OPEN - B))            # 7:20 AZ pre-market
        self.assertEqual(v2.slot_of(OPEN + 38 * B), 38)    # 13:50 AZ last candle
        self.assertIsNone(v2.slot_of(OPEN + 39 * B))       # 14:00 AZ after close
        self.assertIsNone(v2.slot_of(ms("2026-12-12T15:00:00Z")))  # Saturday

    def test_summer_time_open(self):
        self.assertEqual(v2.slot_of(ms("2026-07-14T13:30:00Z")), 0)  # 9:30 EDT (6:30 AZ in summer)

    def test_latest_finished_candle(self):
        self.assertEqual(v2.latest_finished_candle(OPEN + B + M), OPEN)
        self.assertIsNone(v2.latest_finished_candle(OPEN + 9 * M))   # first candle still forming
        self.assertEqual(v2.latest_finished_candle(OPEN + 39 * B + 5 * M), OPEN + 38 * B)
        self.assertIsNone(v2.latest_finished_candle(OPEN + 41 * B))


class StockReading(unittest.TestCase):
    def test_forming_candle_ignored(self):
        bars = series(OPEN, [100, 101, 99])  # 3rd candle (14:50Z) still forming at 14:55
        r = v2.stock_reading(bars, OPEN + B, OPEN + 2 * B + 5 * M)
        self.assertTrue(r["hasCandle"]); self.assertEqual(r["cls"], "UP")

    def test_first_candle_uses_open_not_overnight_gap(self):
        prior = [bar(OPEN - 3 * 86_400_000 + 38 * B, 90, 90, 90, 90, 1)]  # Friday close 90
        first = [bar(OPEN, 105, 106, 100, 101, 500)]                 # gap up, red candle
        r = v2.stock_reading(prior + first, OPEN, OPEN + B)
        self.assertEqual(r["cls"], "DOWN")
        cfg = dict(v2.DEFAULTS, firstCandleRule="prior_close")
        self.assertEqual(v2.stock_reading(prior + first, OPEN, OPEN + B, cfg=cfg)["cls"], "UP")

    def test_premarket_not_in_lookback(self):
        pre = [bar(OPEN - B, 200, 300, 199, 200, 10)]          # pre-market spike
        reg = series(OPEN, [100, 100.5, 102])
        r = v2.stock_reading(pre + reg, OPEN + 2 * B, OPEN + 3 * B)
        self.assertEqual(r["nh"], 1)                            # new high vs regular candles only

    def test_every_candle_counts_not_only_streaks(self):
        r = v2.stock_reading(series(OPEN, [100, 99, 100.2]), OPEN + 2 * B, OPEN + 3 * B)
        self.assertEqual(r["cls"], "UP")                       # no 3-candle streak, still counted

    def test_missing_candle_not_counted(self):
        r = v2.stock_reading(series(OPEN, [100, 101]), OPEN + 2 * B, OPEN + 3 * B)
        self.assertFalse(r["hasCandle"])


class Baseline(unittest.TestCase):
    def test_median_prior_sessions_only(self):
        bars = []
        for d in range(1, 8):  # 7 prior weekdays-ish; weekend days drop out by slot_of
            day0 = OPEN - d * 86_400_000
            bars.append(bar(day0, 1, 1, 1, 1, 100 * d))
        bars.append(bar(OPEN, 1, 1, 1, 1, 999999))  # today: must not be used
        base = v2.build_baseline(bars, "2026-12-14", sessions=20, min_sessions=3)
        vals = sorted(100 * d for d in range(1, 8) if v2.slot_of(OPEN - d * 86_400_000) is not None)
        self.assertEqual(base[0], float(sorted(vals)[len(vals) // 2] if len(vals) % 2 else (vals[len(vals)//2-1] + vals[len(vals)//2]) / 2))
        self.assertNotIn(1, base)

    def test_min_sessions(self):
        self.assertEqual(v2.build_baseline([bar(OPEN - 86_400_000, 1, 1, 1, 1, 5)], "2026-12-14"), {})

    def test_weight_clamped(self):
        self.assertEqual(v2.weight_for(1000, 100)[0], 4.0)
        self.assertEqual(v2.weight_for(1, 100)[0], 0.25)
        self.assertEqual(v2.weight_for(100, None), (1.0, None))


def universe_fixture():
    universe = {"AAA": "Tech", "BBB": "Tech", "CCC": "Energy", "DDD": "Energy"}
    es = {"AAA": "Information Technology", "EEE": "Information Technology"}  # EEE outside universe
    now = OPEN + 3 * B + M
    bars = {
        "AAA": series(OPEN, [100, 101, 102], vol=1000),   # UP
        "BBB": series(OPEN, [50, 49, 48], vol=3000),      # DOWN
        "CCC": series(OPEN, [20, 20.5, 21], vol=500),     # UP
        "DDD": series(OPEN, [10, 11], vol=700),           # no candle at 14:50
        "EEE": series(OPEN, [30, 29, 28], vol=100),       # DOWN, ES view only
    }
    return universe, es, now, bars


class Views(unittest.TestCase):
    def test_all_and_es_views(self):
        universe, es, now, bars = universe_fixture()
        r = v2.build_reading(bars, universe, es, now)
        self.assertEqual(r["candleStartUtc"], "2026-12-14T14:50:00Z")
        self.assertEqual(r["candleAz"], "07:50-08:00")
        t = r["views"]["all"]["totals"]
        self.assertEqual((t["stocksScanned"], t["stocksWithCandle"], t["up"], t["down"]), (4, 3, 2, 1))
        self.assertEqual(t["volumeBuyPct"], 33.33)            # 1500 buy vs 3000 sell
        self.assertEqual(t["coveragePct"], 75.0)
        self.assertEqual(t["advancingVolumeSharePct"], t["volumeBuyPct"])
        e = r["views"]["es"]["totals"]
        self.assertEqual((e["stocksScanned"], e["up"], e["down"]), (2, 1, 1))
        self.assertEqual(e["volumeBuyPct"], round(100 * 1000 / 1100, 2))
        self.assertEqual(r["status"], "OK")

    def test_relative_volume_weight(self):
        universe, es, now, bars = universe_fixture()
        baselines = {"AAA": {2: 250.0}, "BBB": {2: 12000.0}}   # AAA 4x unusual, BBB quiet (0.25x)
        r = v2.build_reading(bars, universe, es, now, baselines=baselines)
        t = r["views"]["all"]["totals"]
        # weighted: buy 1000*4 + 500*1 = 4500 ; sell 3000*0.25 = 750
        self.assertEqual(t["volumeBuyPctWeighted"], round(100 * 4500 / 5250, 2))
        self.assertEqual(t["unusualVolume"], 1)
        self.assertEqual(t["volumeBuyPct"], 33.33)            # unweighted unchanged

    def test_sector_cards(self):
        universe, es, now, bars = universe_fixture()
        cards = {c["sector"]: c for c in v2.build_reading(bars, universe, es, now)["views"]["all"]["sectorCards"]}
        self.assertEqual(cards["Tech"]["stocksUpPct"], 50.0)
        self.assertEqual(cards["Energy"]["stocksWithCandle"], 1)

    def test_no_per_stock_data_in_output(self):
        universe, es, now, bars = universe_fixture()
        txt = json.dumps(v2.build_reading(bars, universe, es, now, v1_flags_fn=v1.compute_intraday_flags_10m))
        for sym in ("AAA", "BBB", "CCC", "DDD", "EEE"):
            self.assertNotIn(sym, txt)

    def test_session_closed(self):
        universe, es, _, bars = universe_fixture()
        r = v2.build_reading(bars, universe, es, OPEN + 5 * M)
        self.assertEqual(r["status"], "SESSION_CLOSED")
        self.assertNotIn("views", r)

    def test_low_coverage(self):
        universe, es, now, _ = universe_fixture()
        self.assertEqual(v2.build_reading({}, universe, es, now)["status"], "LOW_COVERAGE")

    def test_no_lookahead(self):
        universe, es, now, bars = universe_fixture()
        more = {s: b + series(OPEN + 3 * B, [999, 1, 999], vol=10**9) for s, b in bars.items()}
        a = v2.build_reading(bars, universe, es, now)
        b = v2.build_reading(more, universe, es, now)
        self.assertEqual(a["views"], b["views"])

    def test_no_trade_words(self):
        universe, es, now, bars = universe_fixture()
        txt = json.dumps(v2.build_reading(bars, universe, es, now, v1_flags_fn=v1.compute_intraday_flags_10m)).lower()
        for w in ('"buy"', '"sell"', "long", "short", '"go"'):
            self.assertNotIn(w, txt)


class V1Replica(unittest.TestCase):
    def test_matches_v1_own_selection_and_flags(self):
        bars = series(OPEN - 2 * B, [100, 101, 102, 103, 102.5, 104, 105])  # incl. pre-market, last forming
        now = OPEN + 4 * B + 3 * M
        with patch.object(v1.time, "time", return_value=now / 1000), \
             patch.object(v1, "datetime", wraps=datetime) as dt:
            dt.now.side_effect = lambda tz=None: datetime.fromtimestamp(now / 1000, tz)
            dt.fromtimestamp.side_effect = datetime.fromtimestamp
            v1_today = v1.todays_completed_10m(bars)
        expected = v1.compute_intraday_flags_10m(v1_today, 3)
        got = v2.v1_replica_flags(bars, now, 3, v1.compute_intraday_flags_10m)
        self.assertEqual((got["nh"], got["nl"], got["up"], got["down"]), expected)
        self.assertEqual(got["volume"], v1_today[-1]["v"])

    def test_replica_view_shape(self):
        universe, es, now, bars = universe_fixture()
        r = v2.build_reading(bars, universe, es, now, v1_flags_fn=v1.compute_intraday_flags_10m)
        t = r["v1Replica"]["all"]["totals"]
        self.assertEqual(t["up"], 2); self.assertEqual(t["down"], 1)   # AAA/CCC 3U, BBB 3D
        self.assertEqual(t["advancingVolumeSharePct"], 33.33)


class CliReplay(unittest.TestCase):
    def test_replay_offline(self):
        with tempfile.TemporaryDirectory() as d:
            sec = os.path.join(d, "sectors"); os.makedirs(sec)
            open(os.path.join(sec, "Tech.csv"), "w").write("Symbol\nAAA\nBBB\n")
            sp = os.path.join(d, "sp.csv"); open(sp, "w").write("Symbol,Security,GICS Sector\nAAA,A,IT\n")
            bd = os.path.join(d, "bars"); os.makedirs(bd)
            closes = [100 + (i % 5) for i in range(39)]
            json.dump(series(OPEN, closes), open(os.path.join(bd, "AAA.json"), "w"))
            json.dump(series(OPEN, closes[::-1]), open(os.path.join(bd, "BBB.json"), "w"))
            out = os.path.join(d, "out")
            rc = cli.main(["--sectors-dir", sec, "--sp500", sp, "replay", "--bars-dir", bd,
                           "--date", "2026-12-14", "--out-dir", out])
            self.assertEqual(rc, 0)
            files = sorted(os.listdir(os.path.join(out, "2026-12-14")))
            self.assertEqual(len(files), 39)
            self.assertEqual(files[0], "0730.json"); self.assertEqual(files[-1], "1350.json")
            r = json.load(open(os.path.join(out, "2026-12-14", "0740.json")))
            self.assertEqual(r["candleStartUtc"], "2026-12-14T14:40:00Z")
            self.assertEqual(r["views"]["all"]["totals"]["stocksWithCandle"], 2)


# ------------------------------------------------------------------ scoring

def es_v(start, path):
    return [{"t": start + i * B, "h": p + 1, "l": p - 1, "c": p} for i, p in enumerate(path)]


class Scoring(unittest.TestCase):
    def setUp(self):
        # down 7044 -> low at i=5 -> up to high at i=15 -> down
        path = [7080, 7070, 7062, 7055, 7050, 7044, 7052, 7060, 7070, 7080, 7090, 7100, 7110, 7115, 7117, 7118,
                7110, 7100, 7090, 7085, 7080]
        self.es = es_v(OPEN, path)

    def test_turns(self):
        t = sc.find_turns(self.es, 15)
        self.assertEqual([x["kind"] for x in t], ["LOW", "HIGH"])
        self.assertEqual(t[0]["price"], 7043); self.assertEqual(t[1]["price"], 7119)

    def test_flip_needs_two_readings(self):
        s = [(1, 30), (2, 30), (3, 60), (4, 40), (5, 60), (6, 61)]
        f = sc.find_flips(s, 5, 2)
        self.assertEqual(len(f), 1); self.assertEqual(f[0]["t"], 6)

    def test_score_lag_points_false_first(self):
        end = lambda i: OPEN + (i + 1) * B
        fast = [(end(i), 30) for i in range(0, 6)] + [(end(i), 70) for i in range(6, 16)] + \
               [(end(i), 30) for i in range(16, 21)]
        slow = [(end(i), 30) for i in range(0, 12)] + [(end(i), 70) for i in range(12, 21)]
        noisy = fast[:3] + [(end(3), 70), (end(4), 70), (end(5), 30), (end(6), 30)] + fast[7:]
        rep = sc.score(self.es, {"fast": fast, "slow": slow, "noisy": noisy}, reversal=15)
        r = {x["series"]: x for x in rep["series"]}
        self.assertEqual(r["fast"]["turnsCaught"], 2)
        low = r["fast"]["perTurn"][0]
        self.assertEqual(low["lagMin"], 20.0)                 # 2nd reading on the new side, 20 min after the low candle ended
        self.assertEqual(low["pointsFromExtreme"], 17.0)       # ES close 7060 at flip time vs low 7043
        self.assertEqual(r["fast"]["falseFlips"], 0)
        self.assertEqual(r["slow"]["turnsCaught"], 1)         # low caught at +80 min, never flips at the high
        self.assertEqual(r["slow"]["perTurn"][0]["lagMin"], 80.0)
        self.assertEqual(r["noisy"]["falseFlips"], 1)          # the SELL flip just after the low
        self.assertEqual(r["noisy"]["perTurn"][0]["lagMin"], -10.0)
        self.assertEqual(rep["firstToFlip"][0]["first"], "noisy")
        self.assertEqual(rep["firstToFlip"][1]["first"], "fast")

    def test_v2_loader_dedupes_by_candle(self):
        with tempfile.TemporaryDirectory() as d:
            base = {"schema": "engine25.tenMinCardsV2Shadow@1", "status": "OK",
                    "candleStartUtc": "2026-12-14T14:30:00Z", "candleEndUtc": "2026-12-14T14:40:00Z",
                    "views": {"all": {"totals": {"volumeBuyPct": 60}}}}
            json.dump(dict(base, builtAtUtc="2026-12-14T14:41:00Z"), open(os.path.join(d, "a.json"), "w"))
            late = dict(base, builtAtUtc="2026-12-14T14:49:00Z", views={"all": {"totals": {"volumeBuyPct": 10}}})
            json.dump(late, open(os.path.join(d, "b.json"), "w"))
            s = sc.load_v2(d)["v2.all.volumeBuy"]
            self.assertEqual(s, [(ms("2026-12-14T14:40:00Z"), 60.0)])


if __name__ == "__main__":
    unittest.main()
