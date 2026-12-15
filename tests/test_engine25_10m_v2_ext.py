#!/usr/bin/env python3
"""Engine 25 cards v2 — EXTENDED stock sessions (PRE / POST), shadow. Synthetic data only."""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

SCRIPTS = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "scripts"))
sys.path.insert(0, SCRIPTS)

import engine25_10m_v2 as v2  # noqa: E402
import engine25_10m_v2_ext as v2x  # noqa: E402
import build_engine25_10m_v2_shadow as cli  # noqa: E402

B = v2.BAR_MS
DAY = 86_400_000


def ms(s):
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


PRE0 = ms("2026-12-14T09:00:00Z")    # Mon 04:00 ET
OPEN = ms("2026-12-14T14:30:00Z")    # 09:30 ET
POST0 = ms("2026-12-14T21:00:00Z")   # 16:00 ET


def bar(t, o, c, v=1000):
    return {"t": t, "o": o, "h": max(o, c) + 0.1, "l": min(o, c) - 0.1, "c": c, "v": v}


def walk(start, closes, v=1000):
    out, prev = [], closes[0]
    for i, c in enumerate(closes):
        out.append(bar(start + i * B, prev, c, v))
        prev = c
    return out


def lax(**kw):
    return dict(v2x.EXT_DEFAULTS, floorMin=1, minEvents=1, **kw)


class Calendar(unittest.TestCase):
    def test_phase_slots(self):
        self.assertEqual(v2x.phase_slot_of(PRE0), ("PRE", "2026-12-14", 0))
        self.assertEqual(v2x.phase_slot_of(OPEN - B), ("PRE", "2026-12-14", 32))
        self.assertIsNone(v2x.phase_slot_of(OPEN))                       # regular, not extended
        self.assertIsNone(v2x.phase_slot_of(PRE0 - B))                    # 03:50 ET: overnight
        self.assertEqual(v2x.phase_slot_of(POST0), ("POST", "2026-12-14", 0))
        self.assertEqual(v2x.phase_slot_of(POST0 + 23 * B), ("POST", "2026-12-14", 23))
        self.assertIsNone(v2x.phase_slot_of(POST0 + 24 * B))              # 20:00 ET: closed
        self.assertIsNone(v2x.phase_slot_of(ms("2026-12-12T14:00:00Z")))  # Saturday
        self.assertIsNone(v2x.phase_slot_of(ms("2026-12-25T10:00:00Z")))  # NYSE holiday
        w = v2x.phase_window("2026-12-24", "POST")                        # early close 13:00
        self.assertEqual((w["startMin"], w["endMin"], w["slots"]), (13 * 60, 17 * 60, 24))
        self.assertEqual(v2x.phase_hours("2026-12-14", "PRE")[-1], (30, 32))  # 09:00-09:30 partial

    def test_target_keeps_regular_fields_and_reports_extended_separately(self):
        import io
        from contextlib import redirect_stdout
        def tgt(now):
            buf = io.StringIO()
            with redirect_stdout(buf):
                cli.main(["target", "--now", now])
            return json.loads(buf.getvalue())
        post = tgt("2026-12-14T21:12:00Z")
        self.assertIsNone(post["candleStartUtc"])          # regular steps never run on it
        self.assertEqual((post["phase"], post["extCandleStartUtc"]), ("POST", "2026-12-14T21:00:00Z"))
        reg = tgt("2026-12-14T16:02:00Z")
        self.assertEqual((reg["phase"], reg["candleStartUtc"], reg["extCandleStartUtc"]),
                         ("REGULAR", "2026-12-14T15:50:00Z", None))
        night = tgt("2026-12-15T03:02:00Z")
        self.assertIsNone(night["candleStartUtc"]); self.assertIsNone(night["extCandleStartUtc"])


class Observations(unittest.TestCase):
    def test_first_slot_is_bar_direction_no_cross_phase(self):
        # Last regular close 100 -> POST slot 0 opens 101 and closes 100.5: bar direction DOWN
        # (vs the regular close it would be UP). Regular bars are never a reference.
        reg = walk(OPEN + 37 * B, [99.0, 100.0])
        post = [bar(POST0, 101.0, 100.5)]
        o = v2x.obs_10m_ext(v2.clean_bars(reg + post), "OK", "POST", "2026-12-14", 0, POST0 + B)
        self.assertEqual((o["dir"], o["refKind"]), ("DOWN", "BAR_OPEN"))
        self.assertIsNone(o["gap"])

    def test_missing_previous_slot_is_unknown(self):
        bars = [bar(PRE0, 10, 11), bar(PRE0 + 2 * B, 11, 12)]
        o = v2x.obs_10m_ext(v2.clean_bars(bars), "OK", "PRE", "2026-12-14", 2, PRE0 + 3 * B)
        self.assertEqual(o["dir"], "UNKNOWN")
        self.assertIsNone(o["nhnl"])
        none = v2x.obs_10m_ext(v2.clean_bars(bars), "OK", "PRE", "2026-12-14", 1, PRE0 + 2 * B)
        self.assertEqual(none["state"], "NO_CURRENT_CANDLE")

    def test_no_lookahead(self):
        bars = walk(PRE0, [10, 11, 12])
        o = v2x.obs_10m_ext(v2.clean_bars(bars), "OK", "PRE", "2026-12-14", 2, PRE0 + 3 * B - 1)
        self.assertEqual(o["state"], "NO_CURRENT_CANDLE")   # candle not finished yet

    def test_extended_bars_never_change_the_regular_reading(self):
        uni = {"AAA": "Energy", "BBB": "Energy"}
        reg = {s: walk(OPEN, [10 + i * k for i in range(6)]) for k, s in ((0.1, "AAA"), (-0.1, "BBB"))}
        ext = {s: walk(PRE0, [9 + i * 0.01 for i in range(33)], v=50) + reg[s]
               + walk(POST0, [11 - i * 0.01 for i in range(3)], v=50) for s in reg}
        now = OPEN + 6 * B + 60_000
        a = v2.build_reading(reg, uni, {}, now, built_at_ms=0, include_1h=True)
        b = v2.build_reading(ext, uni, {}, now, built_at_ms=0, include_1h=True)
        self.assertEqual(json.dumps(a["tenMinute"], sort_keys=True), json.dumps(b["tenMinute"], sort_keys=True))
        self.assertEqual(json.dumps(a["oneHour"], sort_keys=True), json.dumps(b["oneHour"], sort_keys=True))

    def test_baseline_per_phase_and_slot(self):
        bars = []
        for d in range(1, 8):          # 7 prior session-ish days (weekends drop out)
            day0 = PRE0 - d * DAY
            if v2.session_info(v2.session_date(day0))["open"]:
                bars += [bar(day0, 1, 1, 100 * d)]                          # PRE slot 0
                bars += [bar(day0 + (POST0 - PRE0) + B, 1, 1, 7)]          # POST slot 1
                bars += [bar(day0 + (OPEN - PRE0), 1, 1, 5000)]            # regular: ignored
        base = v2x.build_ext_baseline(v2.clean_bars(bars), "2026-12-14")
        self.assertEqual(set(base), {"PRE", "POST"})
        self.assertEqual(set(base["PRE"]), {0})
        self.assertEqual(base["POST"], {1: 7.0})


class Reading(unittest.TestCase):
    def setUp(self):
        self.uni = {f"S{i:02d}": ("Energy" if i % 2 else "Utilities") for i in range(20)}
        self.sp = {f"S{i:02d}": "x" for i in range(10)}

    def bars(self, traders, slots, up=True, v=1000):
        out = {}
        for i, s in enumerate(sorted(self.uni)):
            if i < traders:
                out[s] = walk(PRE0, [10 + (0.1 if up else -0.1) * k for k in range(slots)], v=v * (i + 1))
            else:
                out[s] = []
        return out

    def test_reading_shape_status_and_concentration(self):
        now = PRE0 + 6 * B + 60_000                          # 05:00 ET: hour 04-05 complete
        r = v2x.build_ext_reading(self.bars(4, 6), self.uni, self.sp, now, cfg=lax(), built_at_ms=now,
                                  include_1h=True)
        self.assertEqual((r["schema"], r["phase"], r["status"]), (v2x.EXT_SCHEMA, "PRE", "OK"))
        self.assertTrue(r["lowerConfidence"])
        t = r["tenMinute"]["views"]["all"]["totals"]
        self.assertEqual((t["observed"], t["eligible"], t["coveragePct"]), (4, 20, 20.0))
        self.assertEqual(t["stocksUpPct"], 100.0)
        self.assertEqual(t["top10VolumeSharePct"], 100.0)
        self.assertTrue(t["lowerConfidence"])
        self.assertEqual((r["oneHour"]["hourStartUtc"], r["oneHour"]["durationMinutes"]),
                         ("2026-12-14T09:00:00Z", 60))
        self.assertNotIn("v1RulesOnV2Input", r)
        # thin: 1 of 20 trading (5 % < 10 %) -> LOW_COVERAGE / THIN, never OK
        thin = v2x.build_ext_reading(self.bars(1, 6), self.uni, self.sp, now, cfg=lax(), built_at_ms=now)
        self.assertEqual(thin["status"], "LOW_COVERAGE")
        self.assertEqual(thin["tenMinute"]["views"]["all"]["totals"]["status"], "THIN")

    def test_partial_last_pre_hour_and_outside_phase(self):
        now = OPEN + 60_000                                   # 09:31 ET: 09:20 candle, hour 09:00-09:30
        r = v2x.build_ext_reading(self.bars(6, 33), self.uni, self.sp, now, cfg=lax(), include_1h=True)
        self.assertEqual(r["oneHour"]["durationMinutes"], 30)
        self.assertTrue(r["oneHour"]["partial"])
        reg = v2x.build_ext_reading({}, self.uni, self.sp, OPEN + 2 * B)
        self.assertEqual(reg["status"], "NOT_EXTENDED_HOURS")
        self.assertIsNone(reg["tenMinute"])

    def test_feed_failure_fails_closed(self):
        now = PRE0 + 2 * B
        st = {s: "HTTP_500" for s in self.uni}
        r = v2x.build_ext_reading(self.bars(5, 2), self.uni, self.sp, now, fetch_status=st)
        self.assertEqual(r["status"], "FEED_FAILURE")
        self.assertNotIn("views", r["tenMinute"])


class Publish(unittest.TestCase):
    def test_only_extended_paths_written(self):
        uni = {f"S{i}": "Energy" for i in range(4)}
        bars = {s: walk(POST0, [10, 10.1, 10.2]) for s in uni}
        now = POST0 + 3 * B + 30_000
        r = v2x.build_ext_reading(bars, uni, {}, now, cfg=lax())
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            self.assertEqual(cli.publish_ext(r, root, now), "WRITE")
            self.assertEqual(cli.publish_ext(r, root, now), "KEEP_EXISTING")
            files = sorted(str(p.relative_to(root)) for p in root.rglob("*.json"))
            self.assertEqual(files, ["data/extended/engine25_cards_v2_extended.json",
                                     "data/extended/history/2026-12-14/1420.json"])
            # a regular reading is refused by the extended publisher, and vice versa
            self.assertEqual(cli.publish_ext({"schema": v2.SCHEMA, "status": "OK",
                                              "tenMinute": {"candleStartUtc": "2026-12-14T15:00:00Z", "views": {}}},
                                             root, now), "SKIP_NO_CANDLE")
            self.assertFalse((root / "data" / "compat").exists())
            self.assertFalse((root / "data" / "engine25_cards_v2.json").exists())

    def test_ext_baseline_validation(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "b.json"
            p.write_text(json.dumps({"schema": "engine25.cardsV2ExtBaseline@1", "sessionDate": "2026-12-14",
                                     "baselines": {"A": {"PRE": {"0": 5}}, "B": {"PRE": {"40": 5}},
                                                   "C": {"REGULAR": {"0": 5}}}}))
            base, st = cli.read_ext_baselines(str(p), "2026-12-14")
            self.assertEqual(base, {"A": {"PRE": {0: 5.0}}})
            self.assertEqual(st["rejectedSymbols"], 2)
            self.assertEqual(cli.read_ext_baselines(str(p), "2026-12-15")[1]["status"], "STALE")


if __name__ == "__main__":
    unittest.main()
