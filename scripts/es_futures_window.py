#!/usr/bin/env python3
"""ES futures week window gate for dashboard jobs (owner Dec 15 2026: run only during ES futures hours,
not all weekend).

Open window (America/Chicago, CME Globex): Sunday 17:00 CT -> Friday 16:00 CT, plus a grace period after
the Friday close so the Friday EOD / last 4H bar still publish. The 16:00-17:00 CT daily halt Mon-Thu counts
as inside the window (after-close jobs run then). CME holidays are not modelled.

Usage: python scripts/es_futures_window.py [--grace-hours N]   -> prints open=true|false and reason=...;
appends them to $GITHUB_OUTPUT when set. Exit code is always 0.
"""
import argparse
import os
from datetime import datetime
from zoneinfo import ZoneInfo


def es_week_open(now_utc: datetime, grace_hours: float = 3.0):
    ct = now_utc.astimezone(ZoneInfo("America/Chicago"))
    wd = ct.weekday()  # Mon=0 .. Sun=6
    minutes = ct.hour * 60 + ct.minute
    if wd == 6:  # Sunday
        return (minutes >= 17 * 60, "SUNDAY_OPEN" if minutes >= 17 * 60 else "WEEKEND_CLOSED")
    if wd == 5:  # Saturday
        return (False, "WEEKEND_CLOSED")
    if wd == 4 and minutes >= 16 * 60 + int(grace_hours * 60):  # Friday after close + grace
        return (False, "WEEKEND_CLOSED")
    return (True, "ES_WEEK_OPEN")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--grace-hours", type=float, default=3.0)
    args = ap.parse_args()
    now = datetime.now(ZoneInfo("UTC"))
    is_open, reason = es_week_open(now, args.grace_hours)
    print(f"ES week window: open={str(is_open).lower()} reason={reason} at {now.isoformat()}")
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(f"open={'true' if is_open else 'false'}\nreason={reason}\n")


if __name__ == "__main__":
    main()
