#!/usr/bin/env python3
"""Engine 25 Index Sector Cards v2 (shadow, 10m + 1h) + turn scoring — synthetic data only."""
import json
import os
import statistics
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

SCRIPTS = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "scripts"))
sys.path.insert(0, SCRIPTS)

import engine25_10m_v2 as v2  # noqa: E402
import build_engine25_10m_v2_shadow as cli  # noqa: E402
import score_engine25_10m_turns as sc  # noqa: E402
import build_outlook_source_from_polygon as v1  # noqa: E402

M = 60_000
B = v2.BAR_MS
DAY_MS = 86_400_000


def ms(s):
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


OPEN = ms("2026-12-14T14:30:00Z")        # Mon Dec 14 2026, 9:30 ET = 7:30 AZ
FRI_OPEN = OPEN - 3 * DAY_MS


def bar(t, o, h, l, c, v):
    return {"t": t, "o": o, "h": h, "l": l, "c": c, "v": v}


def series(start, closes, vol=1000):
    out, prev = [], closes[0]
    for i, c in enumerate(closes):
        out.append(bar(start + i * B, prev, max(prev, c) + 0.1, min(prev, c) - 0.1, c, vol))
        prev = c
    return out


def obs(bars, candle, now, base=None, st="OK"):
    return v2.obs_10m(v2.clean_bars(bars), st, candle, now, base)


def lax(**kw):
    return dict(v2.DEFAULTS, floorMin=1, minEvents=1, **kw)


class Calendar(unittest.TestCase):
    def test_regular_session_slots(self):
        self.assertEqual(v2.slot_of(OPEN), 0)
        self.assertIsNone(v2.slot_of(OPEN - B))                       # pre-market
        self.assertEqual(v2.slot_of(OPEN + 38 * B), 38)
        self.assertIsNone(v2.slot_of(OPEN + 39 * B))                  # after close
        self.assertIsNone(v2.slot_of(ms("2026-12-12T15:00:00Z")))     # Saturday

    def test_holidays_and_early_close(self):
        self.assertIsNone(v2.slot_of(ms("2026-12-25T15:00:00Z")))     # Christmas
        self.assertIsNone(v2.slot_of(ms("2026-11-26T15:00:00Z")))     # Thanksgiving
        self.assertEqual(v2.session_info("2026-12-24")["slots"], 21)  # 9:30-13:00
        self.assertEqual(v2.slot_of(ms("2026-12-24T17:50:00Z")), 20)  # 12:50 ET last slot
        self.assertIsNone(v2.slot_of(ms("2026-12-24T18:00:00Z")))     # 13:00 ET closed
        self.assertTrue(v2.session_info("2026-11-27")["earlyClose"])
        self.assertIsNone(v2.slot_of(ms("2027-12-24T15:00:00Z")))     # Christmas observed

    def test_dst(self):
        self.assertEqual(v2.slot_of(ms("2026-07-14T13:30:00Z")), 0)   # 9:30 EDT = 6:30 AZ
        self.assertIsNone(v2.slot_of(ms("2026-07-14T20:30:00Z")))     # 16:30 EDT closed

    def test_target_and_reasons(self):
        self.assertEqual(v2.latest_finished_candle(OPEN + B + M), OPEN)
        self.assertIsNone(v2.latest_finished_candle(OPEN + 9 * M))
        self.assertEqual(v2.closed_reason(OPEN + 5 * M), "SESSION_PRE_OPEN")
        self.assertEqual(v2.closed_reason(ms("2026-12-12T15:00:00Z")), "SESSION_CLOSED_WEEKEND")
        self.assertEqual(v2.closed_reason(ms("2026-12-25T15:00:00Z")), "SESSION_CLOSED_HOLIDAY")
        self.assertEqual(v2.latest_finished_candle(OPEN + 39 * B + 2 * M), OPEN + 38 * B)


class TenMinuteStock(unittest.TestCase):
    def test_forming_candle_ignored(self):
        o = obs(series(OPEN, [100, 101, 99]), OPEN + B, OPEN + 2 * B + 5 * M)
        self.assertEqual((o["state"], o["dir"]), ("OK", "UP"))

    def test_first_candle_bar_direction_and_separate_gap(self):
        prior = [bar(FRI_OPEN + 38 * B, 90, 90, 90, 90, 1)]
        first = [bar(OPEN, 105, 106, 100, 101, 500)]               # gap up, red bar
        o = obs(prior + first, OPEN, OPEN + B)
        self.assertEqual((o["dir"], o["refKind"], o["gap"]), ("DOWN", "BAR_OPEN", "UP"))

    def test_adjacent_slot_required(self):
        bars = series(OPEN, [100, 101]) + [bar(OPEN + 3 * B, 101, 103, 101, 102, 5)]   # slot 2 missing
        o = obs(bars, OPEN + 3 * B, OPEN + 4 * B)
        self.assertEqual(o["dir"], "UNKNOWN")
        self.assertIsNone(o["nhnl"]); self.assertIsNone(o["mom3"])

    def test_premarket_never_used(self):
        pre = [bar(OPEN - B, 200, 300, 199, 200, 10)]
        o = obs(pre + series(OPEN, [100, 100.5, 102]), OPEN + 2 * B, OPEN + 3 * B)
        self.assertEqual(o["nhnl"], (1, 0)); self.assertEqual(o["mom3"], (1, 0))

    def test_states(self):
        self.assertEqual(obs(series(OPEN, [100, 101]), OPEN + 2 * B, OPEN + 3 * B)["state"], "NO_CURRENT_CANDLE")
        self.assertEqual(obs([], OPEN, OPEN + B, st="HTTP_429")["state"], "FETCH_FAILED")
        self.assertEqual(obs([bar(OPEN, 100, 99, 101, 100, 5)], OPEN, OPEN + B)["state"], "INVALID_BAR")

    def test_negative_volume_is_invalid_not_zero(self):
        self.assertFalse(obs([bar(OPEN, 100, 101, 99, 100.5, -5)], OPEN, OPEN + B)["volumeValid"])


class Baseline(unittest.TestCase):
    def test_prior_sessions_only(self):
        bars = [bar(OPEN - d * DAY_MS, 1, 1, 1, 1, 100 * d) for d in range(1, 12)]
        bars.append(bar(OPEN, 1, 1, 1, 1, 10**9))
        base = v2.build_baseline(v2.clean_bars(bars), "2026-12-14", min_sessions=3)
        vals = [100 * d for d in range(1, 12) if v2.slot_of(OPEN - d * DAY_MS) is not None]
        self.assertEqual(base[0], statistics.median(vals))

    def test_min_sessions(self):
        self.assertEqual(v2.build_baseline(v2.clean_bars([bar(FRI_OPEN, 1, 1, 1, 1, 5)]), "2026-12-14"), {})


def fixture(n_extra=0):
    universe = {"AAA": "Tech", "BBB": "Tech", "CCC": "Energy", "DDD": "Energy"}
    sp = {"AAA": "Information Technology", "EEE": "Information Technology"}
    now = OPEN + 3 * B + M
    bars = {"AAA": series(OPEN, [100, 101, 102], 1000), "BBB": series(OPEN, [50, 49, 48], 3000),
            "CCC": series(OPEN, [20, 20.5, 21], 500), "DDD": series(OPEN, [10, 11], 700),
            "EEE": series(OPEN, [30, 29, 28], 100)}
    for i in range(n_extra):
        universe[f"X{i:02d}"] = "Bulk"
        bars[f"X{i:02d}"] = series(OPEN, [10, 10.5, 11 if i % 2 else 10.2], 100)
    return universe, sp, now, bars


class Views(unittest.TestCase):
    def test_denominators_and_views(self):
        u, sp, now, bars = fixture()
        r = v2.build_reading(bars, u, sp, now, cfg=lax())
        self.assertEqual(r["tenMinute"]["candleStartUtc"], "2026-12-14T14:50:00Z")
        self.assertEqual(r["tenMinute"]["candleAz"], "07:50-08:00")
        t = r["tenMinute"]["views"]["all"]["totals"]
        self.assertEqual((t["eligible"], t["observed"], t["noCurrentCandle"], t["up"], t["down"]), (4, 3, 1, 2, 1))
        self.assertEqual(t["volumeBuyPct"], 33.33)
        self.assertEqual(r["tenMinute"]["views"]["sp500"]["label"], "S&P 500 constituents")
        s = r["tenMinute"]["views"]["sp500"]["totals"]
        self.assertEqual((s["eligible"], s["up"], s["down"]), (2, 1, 1))
        self.assertIsNone(r["oneHour"])

    def test_weighted_null_without_baseline_and_formulas_with(self):
        u, sp, now, bars = fixture()
        t = v2.build_reading(bars, u, sp, now, cfg=lax())["tenMinute"]["views"]["all"]["totals"]
        self.assertIsNone(t["volumeBuyPctVolTimesRvol"])
        self.assertEqual(t["weightedStatus"], "BASELINE_COVERAGE_LOW")
        base = {"AAA": {2: 250.0}, "BBB": {2: 12000.0}, "CCC": {2: 500.0}}
        t = v2.build_reading(bars, u, sp, now, baselines=base, cfg=lax())["tenMinute"]["views"]["all"]["totals"]
        self.assertEqual(t["volumeBuyPctVolTimesRvol"], round(100 * 4500 / 5250, 2))  # 1000*4+500*1 vs 3000*0.25
        self.assertEqual(t["rvolDirectionalPct"], round(100 * 5 / 5.25, 2))           # 4+1 vs 0.25
        self.assertEqual(t["unusualVolume"], 1)
        self.assertEqual(t["volumeBuyPct"], 33.33)

    def test_thin_and_unavailable(self):
        u, sp, now, bars = fixture()
        cards = {c["sector"]: c for c in v2.build_reading(bars, u, sp, now)["tenMinute"]["views"]["all"]["sectorCards"]}
        self.assertEqual(cards["Tech"]["status"], "THIN")
        u2, _, _, bars2 = fixture(n_extra=60)
        st = {s: "OK" for s in bars2}; st["CCC"] = st["DDD"] = "HTTP_500"
        r = v2.build_reading(bars2, u2, sp, now, fetch_status=st, cfg=lax())
        cards = {c["sector"]: c for c in r["tenMinute"]["views"]["all"]["sectorCards"]}
        self.assertEqual(cards["Energy"]["status"], "UNAVAILABLE")
        self.assertIsNone(cards["Energy"]["stocksUpPct"])
        self.assertEqual(r["status"], "OK")

    def test_feed_failure_fails_closed(self):
        u, sp, now, bars = fixture()
        st = {s: "OK" for s in bars}; st["AAA"] = "HTTP_429"
        r = v2.build_reading(bars, u, sp, now, fetch_status=st)
        self.assertEqual(r["status"], "FEED_FAILURE")
        self.assertNotIn("views", r["tenMinute"])

    def test_session_closed_publishes_nothing(self):
        u, sp, _, bars = fixture()
        r = v2.build_reading(bars, u, sp, ms("2026-12-12T15:00:00Z"))
        self.assertEqual(r["status"], "SESSION_CLOSED_WEEKEND")
        self.assertIsNone(r["tenMinute"])

    def test_no_lookahead(self):
        u, sp, now, bars = fixture()
        more = {s: b + series(OPEN + 3 * B, [999, 1, 999], 10**9) for s, b in bars.items()}
        self.assertEqual(v2.build_reading(bars, u, sp, now)["tenMinute"]["views"],
                         v2.build_reading(more, u, sp, now)["tenMinute"]["views"])

    def test_no_per_stock_data_or_trade_words(self):
        u, sp, now, bars = fixture()
        txt = json.dumps(v2.build_reading(bars, u, sp, now, v1_flags_fn=v1.compute_intraday_flags_10m))
        for sym in ("AAA", "BBB", "CCC", "DDD", "EEE"):
            self.assertNotIn(sym, txt)
        low = txt.lower()
        for w in ('"buy"', '"sell"', "long", "short", '"go"'):
            self.assertNotIn(w, low)


class OneHour(unittest.TestCase):
    def day_bars(self, closes, vol=100, missing=()):
        return [b for i, b in enumerate(series(OPEN, closes, vol)) if i not in missing]

    def test_hour_aggregation_and_direction(self):
        closes = [100 + i * 0.1 for i in range(12)]
        cb = v2.clean_bars(self.day_bars(closes))
        o = v2.obs_1h(cb, "OK", 1, "2026-12-14", OPEN + 12 * B + M)
        self.assertEqual((o["state"], o["dir"], o["refKind"], o["volume"]), ("OK", "UP", "PREV_HOUR", 600))
        hb = v2.hourly_bars(v2.regular_by_slot(cb, "2026-12-14", OPEN + 11 * B), "2026-12-14")
        self.assertEqual((hb[0]["o"], hb[0]["c"], hb[0]["slotsPresent"]), (100, closes[5], 6))

    def test_no_forward_fill_and_missing_close_flag(self):
        bars = self.day_bars([100 + i for i in range(12)], missing=(11,))
        o = v2.obs_1h(v2.clean_bars(bars), "OK", 1, "2026-12-14", OPEN + 12 * B + M)
        self.assertFalse(o["closeAtHourEnd"]); self.assertEqual(o["volume"], 500)

    def test_reading_has_hour_only_when_complete(self):
        bars = {"AAA": self.day_bars([100 + i for i in range(12)])}
        self.assertIsNone(v2.build_reading(bars, {"AAA": "Tech"}, {}, OPEN + 6 * B + M, cfg=lax())["oneHour"])  # off by default
        r = v2.build_reading(bars, {"AAA": "Tech"}, {}, OPEN + 6 * B + M, cfg=lax(), include_1h=True)
        self.assertEqual(r["oneHour"]["hourAz"], "07:30-08:30")
        self.assertEqual((r["oneHour"]["durationMinutes"], r["oneHour"]["partial"]), (60, False))
        self.assertIsNone(v2.build_reading(bars, {"AAA": "Tech"}, {}, OPEN + 5 * B + M, cfg=lax(), include_1h=True)["oneHour"])

    def test_partial_last_hour(self):
        self.assertEqual(v2.hours_of_day("2026-12-14")[-1], (36, 38))   # 15:30-16:00
        self.assertEqual(v2.hours_of_day("2026-12-24")[-1], (18, 20))   # 12:30-13:00 early close
        bars = {"AAA": self.day_bars([100 + i * 0.1 for i in range(39)])}
        r = v2.build_reading(bars, {"AAA": "Tech"}, {}, OPEN + 39 * B + M, cfg=lax(), include_1h=True)
        self.assertEqual((r["oneHour"]["durationMinutes"], r["oneHour"]["partial"]), (30, True))

    def test_breadth_two_and_three_hours(self):
        closes = [100] * 23 + [105]
        o = v2.obs_1h(v2.clean_bars(self.day_bars(closes)), "OK", 3, "2026-12-14", OPEN + 24 * B + M)
        self.assertEqual((o["nhnl"], o["nhnl3"]), ((1, 0), (1, 0)))


class V1Comparator(unittest.TestCase):
    def test_matches_v1_selection_and_flags(self):
        bars = series(OPEN - 2 * B, [100, 101, 102, 103, 102.5, 104, 105])
        now = OPEN + 4 * B + 3 * M
        with patch.object(v1.time, "time", return_value=now / 1000), \
             patch.object(v1, "datetime", wraps=datetime) as dt:
            dt.now.side_effect = lambda tz=None: datetime.fromtimestamp(now / 1000, tz)
            dt.fromtimestamp.side_effect = datetime.fromtimestamp
            v1_today = v1.todays_completed_10m(bars)
        expected = v1.compute_intraday_flags_10m(v1_today, 3)
        got = v2.v1_rules_flags(v2.clean_bars(bars), now, 3, v1.compute_intraday_flags_10m)
        self.assertEqual((got["nh"], got["nl"], got["up"], got["down"]), expected)

    def test_labelled_as_comparator(self):
        u, sp, now, bars = fixture()
        r = v2.build_reading(bars, u, sp, now, v1_flags_fn=v1.compute_intraday_flags_10m)
        self.assertIn("comparator", r["v1RulesOnV2Input"]["note"])


class Publish(unittest.TestCase):
    def reading(self, status="OK", cov=90.0, candle="2026-12-14T14:50:00Z"):
        return {"status": status, "tenMinute": {"candleStartUtc": candle,
                                                "views": {"all": {"totals": {"coveragePct": cov}}}}}

    def test_once_per_candle_replace_only_better_latest_monotonic(self):
        with tempfile.TemporaryDirectory() as d:
            root, end = Path(d), ms("2026-12-14T15:00:00Z")
            self.assertEqual(cli.publish(self.reading("LOW_COVERAGE", 40), root, end + M), "WRITE")
            self.assertEqual(cli.publish(self.reading("LOW_COVERAGE", 30), root, end + 2 * M), "KEEP_EXISTING")
            self.assertEqual(cli.publish(self.reading("OK", 90), root, end + 3 * M), "REPLACE")
            self.assertEqual(cli.publish(self.reading("OK", 95), root, end + 20 * M), "KEEP_EXISTING")
            self.assertEqual(cli.publish(self.reading(candle="2026-12-14T15:00:00Z"), root, end + 11 * M), "WRITE")
            self.assertEqual(cli.publish(self.reading(candle="2026-12-14T14:40:00Z"), root, end + 12 * M), "WRITE")
            latest = json.loads((root / "data" / "engine25_cards_v2.json").read_text())
            self.assertEqual(latest["tenMinute"]["candleStartUtc"], "2026-12-14T15:00:00Z")
            self.assertEqual(cli.publish({"status": "SESSION_CLOSED_WEEKEND", "tenMinute": None}, root, end),
                             "SKIP_NO_CANDLE")


class Universe(unittest.TestCase):
    def test_canonical_names_and_duplicates(self):
        with tempfile.TemporaryDirectory() as d:
            for name, body in (("tech.csv", "Symbol\nAAA\n"), ("Healthcare.csv", "Symbol\nBBB\n")):
                with open(os.path.join(d, name), "w") as f:
                    f.write(body)
            self.assertEqual(cli.load_universe(d), {"AAA": "Information Technology", "BBB": "Health Care"})
            with open(os.path.join(d, "Energy.csv"), "w") as f:
                f.write("Symbol\nAAA\n")
            with self.assertRaises(SystemExit):
                cli.load_universe(d)

    def test_real_universe_and_sp500(self):
        root = os.path.join(SCRIPTS, "..")
        u = cli.load_universe(os.path.join(root, "data", "sectors"))
        self.assertEqual((len(u), len(set(u.values()))), (5470, 11))
        sp = cli.load_sp500(os.path.join(root, "data", "engine25", "sp500_members.csv"))
        self.assertTrue(495 <= len(sp) <= 510)


class CliReplay(unittest.TestCase):
    def test_replay_offline(self):
        with tempfile.TemporaryDirectory() as d:
            sec = os.path.join(d, "sectors"); os.makedirs(sec)
            with open(os.path.join(sec, "Tech.csv"), "w") as f:
                f.write("Symbol\nAAA\nBBB\n")
            sp = os.path.join(d, "sp.csv")
            with open(sp, "w") as f:
                f.write("Symbol,Security,GICS Sector\nAAA,A,IT\n")
            bd = os.path.join(d, "bars"); os.makedirs(bd)
            closes = [100 + (i % 5) for i in range(39)]
            for sym, cl in (("AAA", closes), ("BBB", closes[::-1])):
                with open(os.path.join(bd, f"{sym}.json"), "w") as f:
                    json.dump(series(OPEN, cl), f)
            out = os.path.join(d, "out")
            self.assertEqual(cli.main(["--sectors-dir", sec, "--sp500", sp, "replay", "--bars-dir", bd,
                                       "--date", "2026-12-14", "--out-dir", out, "--with-1h"]), 0)
            files = sorted(os.listdir(os.path.join(out, "2026-12-14")))
            self.assertEqual((len(files), files[0], files[-1]), (39, "0730.json", "1350.json"))
            with open(os.path.join(out, "2026-12-14", "0820.json")) as f:
                self.assertEqual(json.load(f)["oneHour"]["hourAz"], "07:30-08:30")


class ReviewRound2(unittest.TestCase):
    def day_bars(self, closes, vol=100, missing=()):
        return [b for i, b in enumerate(series(OPEN, closes, vol)) if i not in missing]

    def test_hour_endpoint_missing_is_unknown(self):
        bars = v2.clean_bars(self.day_bars([100 + i for i in range(12)], missing=(11,)))
        o = v2.obs_1h(bars, "OK", 1, "2026-12-14", OPEN + 12 * B + M, baseline={s: 50.0 for s in range(39)})
        self.assertEqual((o["dir"], o["refKind"]), ("UNKNOWN", "ENDPOINT_MISSING"))
        self.assertIsNone(o["rvol"]); self.assertIsNone(o["mom3"])
        self.assertEqual(o["slotsMissing"], 1)

    def test_prev_hour_endpoint_missing_is_unknown(self):
        bars = v2.clean_bars(self.day_bars([100 + i for i in range(12)], missing=(5,)))
        o = v2.obs_1h(bars, "OK", 1, "2026-12-14", OPEN + 12 * B + M)
        self.assertEqual((o["dir"], o["refKind"]), ("UNKNOWN", "PREV_HOUR_ENDPOINT_MISSING"))

    def test_slow_ten_hour_comparator(self):
        prior = series(FRI_OPEN, [100] * 39)                      # Friday: 7 session hours
        today = series(OPEN, [100] * 23 + [130])                  # 4th hour spikes
        o = v2.obs_1h(v2.clean_bars(prior + today), "OK", 3, "2026-12-14", OPEN + 24 * B + M)
        self.assertEqual(o["slow10"], (1, 0))

    def test_volume_reconciles_incl_unknown(self):
        bars = {"AAA": series(OPEN, [100, 101, 102], 1000), "BBB": series(OPEN, [50, 49], 300)
                + [bar(OPEN + 3 * B, 49, 50, 48, 48.5, 700)], "CCC": series(OPEN, [20, 20, 20], 500)}
        u = {k: "S" for k in bars}
        t = v2.build_reading(bars, u, {}, OPEN + 4 * B + M, cfg=lax())["tenMinute"]["views"]["all"]["totals"]
        # target slot 3: AAA/CCC have no slot 3; BBB has slot 3 but slot 2 missing -> UNKNOWN
        self.assertEqual(t["directionUnknown"], 1)
        self.assertEqual(t["unknownVolume"], 700.0)
        self.assertEqual(t["totalValidVolume"],
                         t["buyVolume"] + t["sellVolume"] + t["unchangedVolume"] + t["unknownVolume"])

    def test_floor_and_metric_status(self):
        self.assertEqual([v2.sample_floor(n) for n in (3, 40, 100, 500)], [5, 8, 20, 25])
        u, sp, now, bars = fixture()
        t = v2.build_reading(bars, u, sp, now)["tenMinute"]["views"]["all"]["totals"]
        self.assertEqual(t["status"], "THIN"); self.assertIn("FEW_DIRECTIONAL", t["statusReasons"])
        self.assertEqual(t["metricStatus"]["stocksUpPct"], "THIN")
        bars2 = {"AAA": series(OPEN, [100, 100, 100], 1000)}
        t2 = v2.build_reading(bars2, {"AAA": "S"}, {}, now, cfg=lax())["tenMinute"]["views"]["all"]["totals"]
        self.assertIsNone(t2["breadthPct"]); self.assertEqual(t2["metricStatus"]["breadthPct"], "NO_EVENTS")

    def test_degraded_sector(self):
        u, sp, now, bars = fixture(n_extra=60)
        for i in range(6):
            u[f"F{i}"] = "Bulk"
        st = {s: "OK" for s in bars}
        st.update({f"F{i}": "HTTP_503" for i in range(6)})      # 6 of 66 Bulk stocks failed (9%)
        r = v2.build_reading(bars, u, sp, now, fetch_status=st, cfg=dict(lax(), feedFailurePct=50.0))
        cards = {c["sector"]: c for c in r["tenMinute"]["views"]["all"]["sectorCards"]}
        self.assertEqual(cards["Bulk"]["status"], "DEGRADED")

    def test_calendar_outside_verified_years_fails_closed(self):
        r = v2.build_reading({}, {"AAA": "S"}, {}, ms("2029-03-14T15:00:00Z"))
        self.assertEqual(r["status"], "CALENDAR_UNVERIFIED")

    def test_baseline_validation(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "b.json")
            good = {"schema": "engine25.cardsV2Baseline@1", "sessionDate": "2026-12-14",
                    "baselines": {"AAA": {"0": 10.0}, "BAD": {"0": -1}, "BAD2": {"99": 5}}}
            with open(p, "w") as f:
                json.dump(good, f)
            b, st = cli.read_baselines(p, "2026-12-14")
            self.assertEqual((list(b), st["status"], st["rejectedSymbols"]), (["AAA"], "OK", 2))
            self.assertEqual(cli.read_baselines(p, "2026-12-15")[1]["status"], "STALE")
            with open(p, "w") as f:
                json.dump(dict(good, schema="x"), f)
            self.assertEqual(cli.read_baselines(p, "2026-12-14")[1]["status"], "INVALID")
            self.assertEqual(cli.read_baselines(p + "nope", "2026-12-14")[1]["status"], "MISSING")

    def test_publication_provenance_and_no_backdating(self):
        def rd(status, cov, val):
            return {"schema": "engine25.indexCardsV2Shadow@2", "status": status, "builtAtUtc": "x",
                    "tenMinute": {"candleStartUtc": "2026-12-14T14:30:00Z",
                                  "views": {"all": {"totals": {"coveragePct": cov, "volumeBuyPct": val}}}}}
        with tempfile.TemporaryDirectory() as d:
            root, end = Path(d), ms("2026-12-14T14:40:00Z")
            cli.publish(rd("OK", 60, 70), root, end + M)
            self.assertEqual(cli.publish(rd("OK", 90, 20), root, end + 4 * M), "REPLACE")
            f = root / "data" / "history" / "2026-12-14" / "0730.json"
            r = json.loads(f.read_text())
            self.assertEqual(r["publication"]["revision"], 2)
            self.assertEqual(len(r["priorRevisions"]), 1)
            s = sc.load_v2(str(root / "data" / "history"))["v2.all.volumeBuy"]
            self.assertEqual(s, [(end + M, 70.0, ms("2026-12-14T14:30:00Z"), True)])   # first published value/time


# ------------------------------------------------------------------ scoring

def es_v(start, path):
    return [{"t": start + i * B, "h": p + 1, "l": p - 1, "c": p} for i, p in enumerate(path)]


class Scoring(unittest.TestCase):
    def setUp(self):
        path = [7080, 7070, 7062, 7055, 7050, 7044, 7052, 7060, 7070, 7080, 7090, 7100, 7110, 7115, 7117, 7118,
                7110, 7100, 7090, 7085, 7080]
        self.es = es_v(OPEN, path)

    def s(self, vals, delay=M):
        return [(OPEN + (i + 1) * B + delay, v, OPEN + i * B) for i, v in enumerate(vals)]

    def test_turns(self):
        t = sc.find_turns(self.es, 15)
        self.assertEqual([(x["kind"], x["price"]) for x in t], [("LOW", 7043), ("HIGH", 7119)])

    def test_flip_needs_two_and_resets_on_missing_candle(self):
        f = sc.find_flips([(1, 30, 0), (2, 30, B), (3, 60, 2 * B), (4, 40, 3 * B), (5, 60, 4 * B), (6, 61, 5 * B)], 5, 2)
        self.assertEqual([x["t"] for x in f], [6])
        self.assertEqual(sc.find_flips([(1, 30, 0), (2, 30, B), (3, 60, 2 * B), (4, 60, 4 * B)], 5, 2), [])

    def test_lag_uses_availability_time(self):
        fast = [30] * 6 + [70] * 10 + [30] * 5
        slow = [30] * 12 + [70] * 9
        rep = sc.score(self.es, {"fast": self.s(fast), "late_pub": self.s(fast, delay=5 * M), "slow": self.s(slow)})
        r = {x["series"]: x for x in rep["series"]}
        self.assertEqual(r["fast"]["perTurn"][0]["lagMin"], 21.0)
        self.assertEqual(r["late_pub"]["perTurn"][0]["lagMin"], 25.0)
        self.assertEqual(r["fast"]["perTurn"][0]["pointsFromExtreme"], 17.0)
        self.assertEqual((r["slow"]["turnsCaught"], r["slow"]["missedTurns"]), (1, 1))
        self.assertEqual(rep["firstToFlip"][0]["first"], "fast")

    def test_v2_loader_dedupes_and_uses_build_time(self):
        with tempfile.TemporaryDirectory() as d:
            base = {"schema": "engine25.indexCardsV2Shadow@2", "status": "OK", "builtAtUtc": "2026-12-14T14:41:30Z",
                    "tenMinute": {"candleStartUtc": "2026-12-14T14:30:00Z",
                                  "views": {"all": {"totals": {"volumeBuyPct": 60}}}}}
            late = json.loads(json.dumps(base)); late["builtAtUtc"] = "2026-12-14T14:49:00Z"
            late["tenMinute"]["views"]["all"]["totals"]["volumeBuyPct"] = 10
            for name, r in (("a.json", base), ("b.json", late)):
                with open(os.path.join(d, name), "w") as f:
                    json.dump(r, f)
            self.assertEqual(sc.load_v2(d)["v2.all.volumeBuy"],
                             [(ms("2026-12-14T14:41:30Z"), 60.0, ms("2026-12-14T14:30:00Z"), True)])

    def test_v1_archive_dedupe_by_candle(self):
        with tempfile.TemporaryDirectory() as d:
            for i, ts in enumerate(("2026-12-14T14:42:10Z", "2026-12-14T14:45:00Z")):
                with open(os.path.join(d, f"{i}.json"), "w") as f:
                    json.dump({"schema": "engine25.marketInternals10mArchive@1", "sourceTimestamp": ts,
                               "advancingVolumeShare": 55 + i, "advancingBreadthPct": 50}, f)
            self.assertEqual(sc.load_v1_archive(d)["v1live.volumeBuy"],
                             [(ms("2026-12-14T14:42:10Z"), 55.0, ms("2026-12-14T14:30:00Z"))])


# ------------------------------------------------------------------ turn sequence (#814)

def seq_es(path):
    return es_v(OPEN, path)


UP_THEN_DOWN = [7000 + 2 * i for i in range(21)] + [7040 - 3 * i for i in range(1, 10)]   # HIGH at bar 20


def r10(i, vb=None, unusual=100, status="OK", vb_status="OK", wst="OK", rvd=None):
    return {"t": OPEN + (i + 1) * B + M, "c": OPEN + i * B, "status": status, "weightedStatus": wst,
            "metricStatus": {"volumeBuyPct": vb_status, "stocksUpPct": "OK", "rvolDirectionalPct": wst},
            "unusualVolume": unusual, "volumeBuyPct": vb, "stocksUpPct": 50.0, "rvolDirectionalPct": rvd}


def r1h(k, up, status="OK", up_status="OK"):
    return {"t": OPEN + (6 * k + 6) * B + M, "c": OPEN + (6 * k + 5) * B, "status": status,
            "weightedStatus": "OK", "metricStatus": {"stocksUpPct": up_status, "volumeBuyPct": "OK"},
            "unusualVolume": 0, "stocksUpPct": up, "volumeBuyPct": 50.0, "rvolDirectionalPct": None}


class TurnSequence(unittest.TestCase):
    def setUp(self):
        self.es = seq_es(UP_THEN_DOWN)
        self.hour = [r1h(k, v) for k, v in enumerate([72, 68, 57, 45, 40])]
        self.ten = [r10(i, 70.0 if i < 20 else 30.0, 300 if i == 20 else 100) for i in range(30)]

    def test_turn_is_one_high(self):
        self.assertEqual([(x["kind"], x["price"]) for x in sc.find_turns(self.es, 15)], [("HIGH", 7041)])

    def test_weaken_needs_points_toward_50_and_new_es_extreme(self):
        w = sc.find_weakens(self.hour, self.es)
        self.assertEqual((w[0]["t"], w[0]["side"], w[0]["metric"], w[0]["from"], w[0]["to"]),
                         (OPEN + 18 * B + M, "TOP", "stocksUpPct", 72, 57))
        w20 = sc.find_weakens(self.hour, self.es, dict(sc.SEQ_DEFAULTS, weakenPts=20))
        self.assertEqual(w20[0]["t"], OPEN + 24 * B + M)                 # 68 -> 45 is the first 20-pt move
        self.assertEqual(sc.find_weakens(self.hour, seq_es([7000] * 30)), [])   # ES flat: no new extreme
        self.assertEqual(sc.find_weakens([r1h(k, v) for k, v in enumerate([72, 70, 68, 66, 64])], self.es), [])

    def test_burst_needs_unusual_volume_and_flip_within_two_candles(self):
        b = sc.find_bursts(self.ten, 5, 2)
        self.assertEqual(len(b), 1)
        self.assertEqual((b[0]["t"], b[0]["side"], b[0]["flipMetric"], b[0]["priorMedian"]),
                         (OPEN + 22 * B + M, "TOP", "volumeBuyPct", 100))
        small = [dict(r, unusualVolume=150 if i == 20 else 100) for i, r in enumerate(self.ten)]
        self.assertEqual(sc.find_bursts(small, 5, 2), [])                # 150 < 2 x 100
        no_flip = [dict(r, volumeBuyPct=70.0) for r in self.ten]
        self.assertEqual(sc.find_bursts(no_flip, 5, 2), [])
        late = [r10(i, 70.0 if i < 24 else 30.0, 300 if i == 20 else 100) for i in range(30)]
        self.assertEqual(sc.find_bursts(late, 5, 2), [])                 # flip confirmed 5 candles later
        rvd = [r10(i, 50.0, 300 if i == 20 else 100, rvd=70.0 if i < 20 else 30.0) for i in range(30)]
        self.assertEqual(sc.find_bursts(rvd, 5, 2)[0]["flipMetric"], "rvolDirectionalPct")

    def test_sequence_caught_with_lead_and_points(self):
        q = sc.score_sequence(self.es, {"oneHour": self.hour, "tenMinute": self.ten})
        self.assertEqual((q["turns"], q["sequenceCaught"], q["sequenceMissed"], q["falseAlarms"]), (1, 1, 0, 0))
        row = q["perTurn"][0]
        self.assertTrue(row["sequenceHeld"])
        self.assertEqual((row["weaken"]["leadMin"], row["weaken"]["pointsFromExtreme"]), (29.0, 7.0))
        self.assertEqual((row["burstEvent"]["lagMin"], row["burstEvent"]["pointsFromExtreme"]), (11.0, 4.0))
        self.assertEqual((q["medianLeadMin"], q["medianPointsFromExtreme"]), (-11.0, 4.0))
        rep = sc.score(self.es, {}, readings={"oneHour": self.hour, "tenMinute": self.ten})
        self.assertEqual((q["sequenceCaughtStrict"], row["sequenceHeldStrict"]), (0, False))  # burst 11 min after
        self.assertIn("| 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | -11.0 | 4.0 | 29.0 | 7.0 |", sc.to_markdown(rep))

    def test_burst_from_quiet_baseline_uses_floor(self):
        quiet = [r10(i, 70.0 if i < 20 else 30.0, 20 if i == 20 else 0) for i in range(30)]
        b = sc.find_bursts(quiet, 5, 2)
        self.assertEqual((len(b), b[0]["priorMedian"]), (1, 0))          # 20 >= 2 x max(0, 5)
        low = [dict(r, unusualVolume=9 if i == 20 else 0) for i, r in enumerate(quiet)]
        self.assertEqual(sc.find_bursts(low, 5, 2), [])                  # 9 < 10

    def test_sequence_caught_strictly_by_turn_end(self):
        early = [r10(i, 70.0 if i < 18 else 30.0, 300 if i == 18 else 100) for i in range(30)]
        q = sc.score_sequence(self.es, {"oneHour": self.hour, "tenMinute": early})
        self.assertEqual((q["sequenceCaught"], q["sequenceCaughtStrict"]), (1, 1))

    def test_one_sequence_credited_to_one_turn_only(self):
        path = UP_THEN_DOWN[:27] + [7022 + 3 * i for i in range(1, 7)] + [7040 - 3 * i for i in range(1, 8)]
        es = seq_es(path)
        self.assertEqual([x["kind"] for x in sc.find_turns(es, 15)], ["HIGH", "LOW", "HIGH"])
        hour = [r1h(k, v) for k, v in enumerate([72, 68, 57, 45, 40, 40, 40])]
        ten = [r10(i, 70.0 if i < 20 else 30.0, 300 if i == 20 else 100) for i in range(40)]
        q = sc.score_sequence(es, {"oneHour": hour, "tenMinute": ten})
        self.assertEqual((q["turns"], q["sequenceCaught"]), (3, 1))
        self.assertEqual(q["perTurn"][2]["windowStartUtc"], sc.iso(OPEN + 27 * B))   # after the LOW
        self.assertFalse(q["perTurn"][2]["burst"])

    def test_back_to_back_bursts_are_one_event(self):
        es = seq_es([7000 + 2 * i for i in range(30)])                   # no turn
        ten = [r10(i, 70.0 if i < 20 else 30.0, 300 if i in (20, 21) else 100,
                   rvd=70.0 if i < 20 else 30.0) for i in range(30)]
        b = sc.find_bursts(ten, 5, 2)
        self.assertEqual((len(b), b[0]["flipMetrics"], b[0]["qualifyingReadings"]),
                         (1, ["rvolDirectionalPct", "volumeBuyPct"], 2))
        q = sc.score_sequence(es, {"oneHour": self.hour, "tenMinute": ten})
        self.assertEqual((q["burstEvents"], q["firings"], q["falseAlarms"]), (1, 1, 1))

    def test_wrong_order_is_its_own_count(self):
        ten = [r10(i, 70.0 if i < 12 else 30.0, 300 if i == 12 else 100) for i in range(30)]
        q = sc.score_sequence(self.es, {"oneHour": self.hour, "tenMinute": ten})
        self.assertEqual((q["sequenceCaught"], q["wrongOrder"], q["weakenedOnly"], q["burstOnly"]), (0, 1, 0, 0))
        rep = sc.score(self.es, {}, readings={"oneHour": self.hour, "tenMinute": ten})
        self.assertIn("| wrong order |", sc.to_markdown(rep))

    def test_score_window_filters_readings_and_series(self):
        rep = sc.score(self.es, {"x": [(OPEN + (i + 1) * B, 50.0, OPEN + i * B) for i in range(30)]},
                       window=(OPEN, OPEN + 10 * B), readings={"oneHour": self.hour, "tenMinute": self.ten})
        self.assertEqual(rep["sequence"]["readings"], {"tenMinute": 10, "oneHour": 1})
        self.assertEqual(rep["series"][0]["readings"], 10)

    def test_burst_allowed_early_in_session_with_fewer_prior_readings(self):
        early = [r10(i, 70.0 if i < 20 else 30.0, 20 if i == 20 else 0) for i in range(17, 30)]
        b = sc.find_bursts(early, 5, 2)                                   # only 3 prior readings
        self.assertEqual((len(b), b[0]["priorMedian"]), (1, 0))

    def test_weaken_span_minutes_with_partial_hour(self):
        hour = [dict(r1h(k, v), durationMinutes=30 if k == 2 else 60, partial=k == 2)
                for k, v in enumerate([72, 68, 57, 45, 40])]
        w = sc.find_weakens(hour, self.es)[0]
        self.assertEqual((w["spanMinutes"], w["partialHourInSpan"]), (90, True))
        w0 = sc.find_weakens(self.hour, self.es)[0]
        self.assertEqual((w0["spanMinutes"], w0["partialHourInSpan"]), (120, False))

    def test_sequence_missed_without_1h_weaken_or_too_late(self):
        flat_1h = [r1h(k, v) for k, v in enumerate([72, 70, 68, 66, 64])]
        q = sc.score_sequence(self.es, {"oneHour": flat_1h, "tenMinute": self.ten})
        self.assertEqual((q["sequenceCaught"], q["sequenceMissed"], q["burstOnly"]), (0, 1, 1))
        self.assertFalse(q["perTurn"][0]["weakened"])
        q2 = sc.score_sequence(self.es, {"oneHour": self.hour, "tenMinute": self.ten}, cfg={"burstPostMin": 10})
        self.assertEqual((q2["sequenceCaught"], q2["weakenedOnly"]), (0, 1))   # burst 11 min after the turn

    def test_false_alarm_when_no_turn_follows(self):
        es = seq_es([7000 + 2 * i for i in range(30)])                   # steady rise: no turn
        q = sc.score_sequence(es, {"oneHour": self.hour, "tenMinute": self.ten})
        self.assertEqual((q["turns"], q["firings"], q["falseAlarms"]), (0, 1, 1))
        self.assertEqual(q["falseAlarmTimesUtc"], [sc.iso(OPEN + 22 * B + M)])

    def test_thin_reading_breaks_confirmation(self):
        f = sc.find_flips([(1, 30, 0, True), (2, 30, B, True), (3, 70, 2 * B, True), (4, 70, 3 * B, False),
                           (5, 70, 4 * B, True), (6, 70, 5 * B, True)], 5, 2)
        self.assertEqual([x["t"] for x in f], [6])                        # THIN at 4 resets the run
        thin = [dict(r, metricStatus=dict(r["metricStatus"], volumeBuyPct="THIN")) if i == 21 else r
                for i, r in enumerate(self.ten)]
        self.assertEqual(sc.find_bursts(thin, 5, 2), [])                  # flip now confirms 3 candles late
        q = sc.score_sequence(self.es, {"oneHour": self.hour, "tenMinute": thin})
        self.assertEqual(q["sequenceCaught"], 0)
        view_thin = [dict(r, status="THIN") if i == 21 else r for i, r in enumerate(self.ten)]
        self.assertEqual(sc.find_bursts(view_thin, 5, 2), [])
        burst_thin = [dict(r, status="THIN") if i == 20 else r for i, r in enumerate(self.ten)]
        self.assertEqual(sc.find_bursts(burst_thin, 5, 2), [])             # burst reading itself not OK
        hour_thin = [r1h(k, v, up_status="THIN" if k == 1 else "OK") for k, v in enumerate([72, 68, 57, 45, 40])]
        self.assertEqual(sc.find_weakens(hour_thin, self.es)[0]["t"], OPEN + 30 * B + M)   # first clean span

    def test_loaders_carry_status_and_unusual_volume(self):
        with tempfile.TemporaryDirectory() as d:
            tot = {"status": "OK", "metricStatus": {"volumeBuyPct": "THIN", "stocksUpPct": "OK"},
                   "weightedStatus": "OK", "unusualVolume": 42, "volumeBuyPct": 61, "stocksUpPct": 55,
                   "rvolDirectionalPct": None}
            r = {"schema": "engine25.indexCardsV2Shadow@2", "status": "OK", "builtAtUtc": "2026-12-14T14:41:30Z",
                 "tenMinute": {"candleStartUtc": "2026-12-14T14:30:00Z", "views": {"all": {"totals": tot}}},
                 "oneHour": {"views": {"all": {"totals": dict(tot, status="THIN")}}}}
            with open(os.path.join(d, "a.json"), "w") as f:
                json.dump(r, f)
            s = sc.load_v2(d)
            self.assertFalse(s["v2.all.volumeBuy"][0][3])
            self.assertTrue(s["v2.all.stocksUp"][0][3])
            self.assertFalse(sc.load_v2(d, hourly=True)["v2h.all.stocksUp"][0][3])
            rd = sc.load_v2_readings(d)
            self.assertEqual((rd["tenMinute"][0]["unusualVolume"], rd["tenMinute"][0]["rvolDirectionalPct"],
                              rd["oneHour"][0]["status"]), (42, None, "THIN"))


# ------------------------------------------------------------------ #826 compat cards

def v2card(sector, up=60, down=40, vb=600.0, vs=400.0, status="OK", ms_ok=True, **kw):
    c = {"sector": sector, "eligible": 200, "observed": 150, "up": up, "down": down,
         "unchanged": 5, "directionUnknown": 3, "validVolume": 140, "nh": 30, "nl": 10,
         "buyVolume": vb, "sellVolume": vs, "unchangedVolume": 50.0, "unknownVolume": 25.0,
         "totalValidVolume": vb + vs + 75.0, "unusualVolume": 7, "coveragePct": 75.0,
         "upVolumeShareOfTotalPct": round(100 * vb / (vb + vs + 75.0), 2),
         "downVolumeShareOfTotalPct": round(100 * vs / (vb + vs + 75.0), 2),
         "stocksUpPct": round(100 * up / (up + down), 2) if up + down else None,
         "volumeBuyPct": round(100 * vb / (vb + vs), 2) if vb + vs else None,
         "breadthPct": 75.0, "momentum3Pct": 58.0, "rvolDirectionalPct": 61.0,
         "status": status, "statusReasons": [] if status == "OK" else ["LOW_COVERAGE"],
         "metricStatus": {"stocksUpPct": "OK" if ms_ok else "THIN", "volumeBuyPct": "OK",
                          "breadthPct": "OK", "momentum3Pct": "OK"}}
    c.update(kw)
    return c


def all_cards(**kw):
    return [v2card(s, **kw) for s in sorted(v2.V1_ORDER)]   # v2 order is alphabetical


def compat_reading(candle="2026-12-14T14:50:00Z", day="2026-12-14", cards=None, one=None, status="OK",
                   hour_status="OK"):
    r = {"status": status, "sessionDate": day, "builtAtUtc": "2026-12-14T15:01:10Z",
         "tenMinute": {"candleStartUtc": candle,
                       "candleEndUtc": v2.iso(ms(candle) + B),
                       "views": {"all": {"totals": {"coveragePct": 80.0},
                                         "sectorCards": all_cards() if cards is None else cards}}},
         "oneHour": None}
    if one is not None:
        r["oneHour"] = {"hourStartUtc": "2026-12-14T14:30:00Z", "hourEndUtc": "2026-12-14T15:30:00Z",
                        "durationMinutes": 60, "partial": False,
                        "views": {"all": {"totals": {"status": hour_status}, "sectorCards": one}}}
    return r


class CompatCards(unittest.TestCase):
    def test_eleven_cards_in_v1_order_with_v1_names(self):
        src = all_cards()
        src[0]["sector"] = "tech"                 # alias still maps
        cards, state = v2.compat_cards(src, None)
        self.assertEqual([c["sector"] for c in cards], v2.V1_ORDER)
        self.assertEqual(len(cards), 11)
        self.assertEqual(set(state), set(v2.V1_ORDER))
        self.assertEqual(v2.canonical_sector("Healthcare"), "Health Care")

    def test_field_mapping(self):
        c = v2.compat_card("Energy", v2card("Energy", up=66, down=34, vb=700.0, vs=300.0), None)
        v1_keys = {"sector", "breadth_pct", "momentum_pct", "outlook", "nh", "nl", "up", "down",
                   "stocksScanned", "stocksWithVolume", "advancingVolume", "decliningVolume",
                   "unchangedVolume", "totalVolume", "advancingVolumePct", "decliningVolumePct"}
        self.assertTrue(v1_keys <= set(c))
        self.assertEqual(c["breadth_pct"], 75.0)
        self.assertEqual(c["momentum_pct"], 66.0)          # stocksUpPct, new rule
        self.assertEqual((c["nh"], c["nl"], c["up"], c["down"]), (30, 10, 66, 34))
        self.assertEqual((c["stocksScanned"], c["stocksWithVolume"]), (200, 140))
        self.assertEqual((c["advancingVolume"], c["decliningVolume"], c["unchangedVolume"]), (700.0, 300.0, 75.0))
        self.assertEqual(c["totalVolume"], 1075.0)
        self.assertAlmostEqual(c["advancingVolumePct"], 65.12, places=2)
        self.assertAlmostEqual(c["decliningVolumePct"], 27.91, places=2)
        self.assertEqual(c["outlook"], "Bullish")
        for k in ("status", "metricStatus", "volumeBuyPct", "momentum3Pct", "rvolDirectionalPct",
                  "unusualVolume", "coveragePct"):
            self.assertIn(k, c["v2"])
        self.assertEqual(c["v2"]["volumeBuyPct"], 70.0)

    def test_colors_enter_and_hysteresis(self):
        col = v2.card_color
        self.assertEqual(col(55, 55, None), "Bullish")
        self.assertEqual(col(55, 54.9, None), "Neutral")
        self.assertEqual(col(45, 45, None), "Bearish")
        self.assertEqual(col(52, 51, "Bullish"), "Bullish")      # stays while both >= 51
        self.assertEqual(col(52, 50.9, "Bullish"), "Neutral")
        self.assertEqual(col(52, 51, "Neutral"), "Neutral")      # not enough to enter
        self.assertEqual(col(48, 49, "Bearish"), "Bearish")      # stays while both <= 49
        self.assertEqual(col(48, 49.1, "Bearish"), "Neutral")
        self.assertEqual(col(40, 44, "Bullish"), "Bearish")      # straight across
        self.assertEqual(col(None, 60, None), "Neutral")
        cfg = dict(v2.COLOR_DEFAULTS, enterBull=60)
        self.assertEqual(col(58, 58, None, cfg=cfg), "Neutral")  # thresholds configurable

    def test_thin_and_unavailable_never_colored_or_fabricated(self):
        thin = v2.compat_card("Utilities", v2card("Utilities", up=90, down=10, status="THIN"), "Bullish")
        self.assertEqual(thin["outlook"], "Neutral")
        self.assertEqual(thin["v2"]["status"], "THIN")
        mthin = v2.compat_card("Utilities", v2card("Utilities", up=90, down=10, ms_ok=False), "Bullish")
        self.assertEqual(mthin["outlook"], "Neutral")
        un = v2card("Energy", status="UNAVAILABLE", stocksUpPct=None, volumeBuyPct=None, breadthPct=None)
        c = v2.compat_card("Energy", un, "Bullish")
        self.assertIsNone(c["breadth_pct"])
        self.assertIsNone(c["momentum_pct"])
        self.assertEqual((c["outlook"], c["v2"]["status"]), ("Neutral", "UNAVAILABLE"))
        miss = v2.compat_card("Energy", None, None)
        self.assertIsNone(miss["breadth_pct"])
        self.assertIsNone(miss["stocksScanned"])
        self.assertEqual(miss["v2"]["status"], "UNAVAILABLE")
        cards, _ = v2.compat_cards([v2card("Energy")], None)       # 10 sectors missing
        self.assertEqual(len(cards), 11)
        self.assertEqual(sum(c["v2"]["status"] == "UNAVAILABLE" for c in cards), 10)

    def test_color_state_carries_within_session_resets_next_session(self):
        hot = all_cards(up=60, down=40, vb=600.0, vs=400.0)
        warm = all_cards(up=52, down=48, vb=520.0, vs=480.0)
        a = v2.build_compat(compat_reading(cards=hot), "10m")
        self.assertEqual(a["colorState"]["Energy"], "Bullish")
        b = v2.build_compat(compat_reading("2026-12-14T15:00:00Z", cards=warm), "10m", a)
        self.assertEqual(b["colorState"]["Energy"], "Bullish")    # hysteresis keeps it
        c = v2.build_compat(compat_reading("2026-12-15T14:30:00Z", day="2026-12-15", cards=warm), "10m", b)
        self.assertEqual(c["colorState"]["Energy"], "Neutral")    # new session starts Neutral
        # replacing the same candle reuses that candle's input state, not its output
        fresh = v2.build_compat(compat_reading(cards=warm), "10m", a)
        self.assertEqual(fresh["colorStateIn"], {})
        self.assertEqual(fresh["colorState"]["Energy"], "Neutral")

    def test_compat_body_and_1h(self):
        r = compat_reading()
        body = v2.build_compat(r, "10m")
        for k in ("schema", "asOfUtc", "candleStartUtc", "candleEndUtc", "sessionDate", "status",
                  "sectorCards", "colorState"):
            self.assertIn(k, body)
        self.assertEqual(body["candleEndUtc"], "2026-12-14T15:00:00Z")
        self.assertIsNone(v2.build_compat(r, "1h"))
        r1 = compat_reading("2026-12-14T15:20:00Z", one=all_cards(up=30, down=70, vb=300.0, vs=700.0))
        h = v2.build_compat(r1, "1h")
        self.assertEqual((h["candleStartUtc"], h["candleEndUtc"]), ("2026-12-14T14:30:00Z", "2026-12-14T15:30:00Z"))
        self.assertEqual([c["sector"] for c in h["sectorCards"]], v2.V1_ORDER)
        self.assertEqual(h["sectorCards"][0]["outlook"], "Bearish")

    def test_publish_writes_compat_monotonic_and_1h_only_when_present(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            p10 = root / "data" / "compat" / "outlook_intraday_cards_v2.json"
            p1h = root / "data" / "compat" / "outlook_hourly_cards_v2.json"
            end = ms("2026-12-14T15:00:00Z")
            self.assertEqual(cli.publish(compat_reading(), root, end + M), "WRITE")
            self.assertTrue(p10.exists())
            self.assertFalse(p1h.exists())
            j = json.loads(p10.read_text())
            self.assertEqual((j["publication"]["revision"], j["candleStartUtc"]), (1, "2026-12-14T14:50:00Z"))
            r = compat_reading("2026-12-14T15:20:00Z", one=all_cards())
            self.assertEqual(cli.publish(r, root, end + 31 * M), "WRITE")
            self.assertTrue(p1h.exists())
            # an older candle never moves the compat file back
            self.assertEqual(cli.publish(compat_reading("2026-12-14T15:10:00Z"), root, end + 32 * M), "WRITE")
            self.assertEqual(json.loads(p10.read_text())["candleStartUtc"], "2026-12-14T15:20:00Z")
            # no per-stock data in the compat file
            self.assertNotIn("bars", p10.read_text())


class CompatReview(unittest.TestCase):
    """#827 review: v1 conventions in served files, file status, publish never blocked."""

    def test_no_events_is_50_like_v1_real_state_kept(self):
        card = v2card("Utilities", breadthPct=None, nh=0, nl=0,
                      metricStatus={"stocksUpPct": "OK", "volumeBuyPct": "OK",
                                    "breadthPct": "NO_EVENTS", "momentum3Pct": "OK"})
        c = v2.compat_card("Utilities", card, None)
        self.assertEqual(c["breadth_pct"], 50.0)
        self.assertEqual(c["v2"]["metricStatus"]["breadthPct"], "NO_EVENTS")
        thin = v2card("Utilities", up=0, down=0, status="THIN", stocksUpPct=None,
                      metricStatus={"stocksUpPct": "NO_EVENTS", "volumeBuyPct": "NO_EVENTS",
                                    "breadthPct": "OK", "momentum3Pct": "OK"})
        c2 = v2.compat_card("Utilities", thin, None)
        self.assertEqual(c2["momentum_pct"], 50.0)
        self.assertIsNone(c2["v2"]["stocksUpPct"])
        self.assertEqual(c2["outlook"], "Neutral")

    def test_one_unavailable_sector_marks_the_file(self):
        cards = all_cards()
        cards[3] = v2card(cards[3]["sector"], status="UNAVAILABLE", stocksUpPct=None,
                          volumeBuyPct=None, breadthPct=None)
        body = v2.build_compat(compat_reading(cards=cards), "10m")
        self.assertEqual(body["status"], "SECTOR_UNAVAILABLE")
        self.assertEqual(body["readingStatus"], "OK")
        missing = v2.build_compat(compat_reading(cards=all_cards()[:10]), "10m")
        self.assertEqual(missing["status"], "SECTOR_UNAVAILABLE")
        ok = v2.build_compat(compat_reading(), "10m")
        self.assertEqual(ok["status"], "OK")
        # a file the switch can serve never has null breadth/momentum
        for c in ok["sectorCards"]:
            self.assertIsNotNone(c["breadth_pct"])
            self.assertIsNotNone(c["momentum_pct"])

    def test_1h_status_from_hour_view(self):
        r = compat_reading("2026-12-14T15:20:00Z", one=all_cards(), hour_status="THIN")
        self.assertEqual(v2.build_compat(r, "1h")["status"], "THIN")
        self.assertEqual(v2.build_compat(r, "10m")["status"], "OK")
        r2 = compat_reading("2026-12-14T15:20:00Z", one=all_cards(), status="LOW_COVERAGE")
        self.assertEqual(v2.build_compat(r2, "1h")["status"], "OK")

    def test_compat_errors_never_block_publish(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            p10 = root / "data" / "compat" / "outlook_intraday_cards_v2.json"
            p10.parent.mkdir(parents=True)
            p10.write_text("{corrupt")
            end = ms("2026-12-14T15:00:00Z")
            self.assertEqual(cli.publish(compat_reading(), root, end + M), "WRITE")
            self.assertTrue((root / "data" / "engine25_cards_v2.json").exists())
            self.assertEqual(json.loads(p10.read_text())["candleStartUtc"], "2026-12-14T14:50:00Z")
            with patch.object(cli, "publish_compat", side_effect=RuntimeError("boom")):
                self.assertEqual(cli.publish(compat_reading("2026-12-14T15:00:00Z"), root, end + 11 * M), "WRITE")
            latest = json.loads((root / "data" / "engine25_cards_v2.json").read_text())
            self.assertEqual(latest["tenMinute"]["candleStartUtc"], "2026-12-14T15:00:00Z")



class CompatCli(unittest.TestCase):
    def test_compat_mode_writes_files_from_test_reading(self):
        u, sp, now, bars = fixture()
        r = v2.build_reading(bars, u, sp, now, cfg=lax())
        with tempfile.TemporaryDirectory() as d:
            rp = os.path.join(d, "r.json")
            with open(rp, "w") as f:
                json.dump(r, f)
            root = os.path.join(d, "branch")
            self.assertEqual(cli.main(["compat", "--reading", rp, "--root", root, "--now", "2026-12-14T15:01:00Z"]), 0)
            self.assertTrue(os.path.exists(os.path.join(root, "data", "compat", "outlook_intraday_cards_v2.json")))

if __name__ == "__main__":
    unittest.main()
