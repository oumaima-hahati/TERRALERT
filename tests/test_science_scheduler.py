"""The scheduler's wall-clock decision is shared by isolated and deployed runs."""
from datetime import datetime, time
from zoneinfo import ZoneInfo

from scripts.schedule_science import next_slot


def test_restarts_do_not_repeat_successful_daily_slot():
    zone = ZoneInfo("Africa/Casablanca")
    now = datetime(2026, 11, 29, 12, tzinfo=zone)
    assert next_slot(now, time(7), "2026-11-29", True).isoformat().startswith("2026-11-30T07:00:00")


def test_configured_catch_up_and_fresh_start():
    zone = ZoneInfo("Africa/Casablanca")
    now = datetime(2026, 11, 29, 12, tzinfo=zone)
    assert next_slot(now, time(7), None, True) <= now
    assert next_slot(now, time(7), None, False) > now
