#!/usr/bin/env python3
import os, sys, unittest, datetime as dt
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "scripts")))
import build_outlook_source_from_polygon as m

def ms(s): return int(dt.datetime.fromisoformat(s).timestamp() * 1000)

class BarAsOfTest(unittest.TestCase):
    def test_last_finished_regular_bar(self):
        bars = [{"t": ms("2026-12-14T20:50:00+00:00")}, {"t": ms("2026-12-14T21:00:00+00:00")},  # 15:50 ET ok, 16:00 ET after close
                {"t": ms("2026-12-15T13:40:00+00:00")}]  # premarket
        now = ms("2026-12-15T13:50:00+00:00") / 1000
        self.assertEqual(m.last_finished_regular_bar_end_ms(bars, now), ms("2026-12-14T21:00:00+00:00") - 0)
    def test_in_flight_and_empty(self):
        now = ms("2026-12-14T20:58:00+00:00") / 1000
        self.assertIsNone(m.last_finished_regular_bar_end_ms([{"t": ms("2026-12-14T20:55:00+00:00")}], now))
        self.assertIsNone(m.last_finished_regular_bar_end_ms([], now))
    def test_weekend_ignored(self):
        now = ms("2026-12-13T18:00:00+00:00") / 1000
        self.assertIsNone(m.last_finished_regular_bar_end_ms([{"t": ms("2026-12-12T15:00:00+00:00")}], now))

if __name__ == "__main__":
    unittest.main()
