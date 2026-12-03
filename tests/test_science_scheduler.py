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

def test_periodic_utc_slots():
    from scripts.schedule_science import periodic_slot
    zone = ZoneInfo("UTC")
    current = datetime(2026, 12, 3, 16, 13, tzinfo=zone)
    assert periodic_slot(current, 180, 5).isoformat() == "2026-12-03T15:05:00+00:00"
    assert periodic_slot(current, 60, 35).isoformat() == "2026-12-03T15:35:00+00:00"
    assert periodic_slot(datetime(2026, 12, 3, 0, 1, tzinfo=zone), 180, 5).isoformat() == "2026-12-02T21:05:00+00:00"


def test_periodic_restart_skips_completed_slot(tmp_path, monkeypatch):
    import json
    from scripts import schedule_science as scheduler
    monkeypatch.setattr(scheduler, "ROOT", tmp_path)
    marker = tmp_path / "logs/science/schedule_forecasts.json"
    marker.parent.mkdir(parents=True)
    from datetime import timezone
    slot = scheduler.periodic_slot(datetime.now(timezone.utc), 180, 5)
    marker.write_text(json.dumps({"slot": slot.isoformat()}))
    def unexpected(*args, **kwargs):
        raise AssertionError("Completed slot should not run again")
    monkeypatch.setattr(scheduler.subprocess, "run", unexpected)
    assert scheduler.run_periodic("forecasts", 180, 5, {}, once=True) == 0

def test_database_target_authorization(monkeypatch):
    import pytest
    from scripts.sync_daily_observations import validate_target
    monkeypatch.delenv("TERRALERT_AUTHORIZED_DB_HOST", raising=False)
    monkeypatch.delenv("TERRALERT_AUTHORIZED_DB_PORT", raising=False)
    validate_target("postgresql://user:secret@127.0.0.1:5433/terralert")
    with pytest.raises(ValueError):
        validate_target("postgresql://user:secret@db:5432/terralert")
    monkeypatch.setenv("TERRALERT_AUTHORIZED_DB_HOST", "db")
    monkeypatch.setenv("TERRALERT_AUTHORIZED_DB_PORT", "5432")
    validate_target("postgresql://user:secret@db:5432/terralert")
    for url in ("postgresql://user:secret@other:5432/terralert", "postgresql://user:secret@db:5432/other", "postgresql://user:secret@db:5432/terralert?hostaddr=127.0.0.1"):
        with pytest.raises(ValueError):
            validate_target(url)
