import sys, unittest
from datetime import datetime
from zoneinfo import ZoneInfo
sys.path.insert(0, "scripts")
from es_futures_window import es_week_open

def az(s):
    return datetime.fromisoformat(s).replace(tzinfo=ZoneInfo("America/Phoenix")).astimezone(ZoneInfo("UTC"))

class T(unittest.TestCase):
    def test_cases(self):
        cases = [
            ("2026-12-19T08:00", False),  # Saturday morning
            ("2026-12-20T15:59", False),  # Sunday before 17:00 CT (16:00 AZ winter)
            ("2026-12-20T16:00", True),   # Sunday 17:00 CT open
            ("2026-12-15T06:30", True),   # Tuesday morning
            ("2026-12-15T15:30", True),   # Tuesday daily halt (inside window)
            ("2026-12-18T14:15", True),   # Friday after stock close, before ES close
            ("2026-12-18T17:59", True),   # Friday within 3h grace (ES closes 15:00 AZ winter)
            ("2026-12-18T18:00", False),  # Friday after grace
            ("2027-06-18T16:59", True),   # Friday summer, inside grace (ES closes 14:00 AZ)
            ("2027-06-18T17:00", False),
            ("2027-06-20T15:00", True),   # Sunday summer open (17:00 CDT = 15:00 AZ)
        ]
        for s, want in cases:
            self.assertEqual(es_week_open(az(s))[0], want, s)

if __name__ == "__main__":
    unittest.main()
