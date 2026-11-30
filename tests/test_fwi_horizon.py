from datetime import datetime, timedelta, timezone

import pytest

from scripts.fwi_horizon import CASABLANCA, forecast_dates, load_locations, local_noon, select_weather_horizon, validate_forecast


def weather_rows(reference, available_dates, communes):
    first = reference.astimezone(CASABLANCA).date() - timedelta(days=35)
    return [
        {
            "commune": commune,
            "date": day.isoformat(),
            "observation_utc": local_noon(day).isoformat(),
            "period": "forecast" if local_noon(day) > reference else "recent",
            "retrieved_at_utc": reference.isoformat(),
        }
        for offset in range((available_dates[-1] - first).days + 1)
        for day in (first + timedelta(days=offset),)
        for commune in sorted(communes)
    ]


@pytest.fixture
def communes():
    return {row["commune"] for row in load_locations()}


@pytest.mark.parametrize(("utc_hour", "available_count", "first_expected"), [
    (2, 4, "2026-11-30"),
    (2, 3, "2026-11-30"),
    (18, 3, "2026-12-01"),
    (18, 4, "2026-12-01"),
    (12, 3, "2026-12-01"),
])
def test_horizon_keeps_three_future_noons_and_all_recent_weather(utc_hour, available_count, first_expected, communes):
    reference = datetime(2026, 11, 30, utc_hour, 0 if utc_hour == 12 else 20, tzinfo=timezone.utc)
    first = datetime.fromisoformat(first_expected).date()
    available = [first + timedelta(days=offset) for offset in range(available_count)]
    raw = weather_rows(reference, available, communes)
    assert len([row for row in raw if row["period"] == "forecast"]) == 11 * available_count

    selected, dates = select_weather_horizon(raw, communes, reference)
    assert dates == tuple(available[:3])
    forecasts = [row for row in selected if row["period"] == "forecast"]
    assert len(forecasts) == 33
    assert validate_forecast(forecasts, communes) == dates
    assert [row for row in selected if row["period"] == "recent"] == [row for row in raw if row["period"] == "recent"]


def test_local_noon_follows_casablanca_offset_changes():
    reference = datetime(2026, 2, 14, 11, tzinfo=timezone.utc)
    first, second, third = forecast_dates(reference)
    assert (first.isoformat(), second.isoformat(), third.isoformat()) == ("2026-02-15", "2026-02-16", "2026-02-17")
    assert local_noon(reference.date()).hour == 11
    assert local_noon(first).hour == 12


@pytest.fixture
def morning_weather(communes):
    reference = datetime(2026, 11, 30, 2, 20, tzinfo=timezone.utc)
    dates = forecast_dates(reference)
    rows = weather_rows(reference, [*dates, dates[-1] + timedelta(days=1)], communes)
    return reference, dates, rows


def test_missing_commune_cannot_be_replaced_by_the_fourth_day(morning_weather, communes):
    reference, dates, rows = morning_weather
    incomplete = [row for row in rows if (row["date"], row["commune"]) != (dates[1].isoformat(), "Gueznaia")]
    with pytest.raises(ValueError, match="Incomplete FWI commune coverage.*Gueznaia"):
        select_weather_horizon(incomplete, communes, reference)


def test_missing_middle_date_cannot_be_replaced_by_fourth_day(morning_weather, communes):
    reference, dates, rows = morning_weather
    gapped = [row for row in rows if row["date"] != dates[1].isoformat()]
    with pytest.raises(ValueError, match="Expected three consecutive"):
        select_weather_horizon(gapped, communes, reference)
    nonconsecutive = [row for row in gapped if row["period"] == "forecast"]
    with pytest.raises(ValueError, match="Expected three consecutive"):
        validate_forecast(nonconsecutive, communes)


def test_duplicate_commune_date_is_rejected(morning_weather, communes):
    reference, dates, rows = morning_weather
    duplicate = next(row for row in rows if row["date"] == dates[0].isoformat())
    with pytest.raises(ValueError, match="Duplicate FWI weather commune-date record"):
        select_weather_horizon([*rows, duplicate], communes, reference)
    selected, _ = select_weather_horizon(rows, communes, reference)
    forecasts = [row for row in selected if row["period"] == "forecast"]
    with pytest.raises(ValueError, match="Duplicate FWI commune-date record"):
        validate_forecast([*forecasts, duplicate], communes)


def test_insufficient_future_dates_fail(morning_weather, communes):
    reference, dates, rows = morning_weather
    insufficient = [row for row in rows if row["date"] < dates[-1].isoformat()]
    with pytest.raises(ValueError, match="Expected three consecutive"):
        select_weather_horizon(insufficient, communes, reference)
