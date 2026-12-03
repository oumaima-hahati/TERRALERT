"""Run the worker on a Tangier-local daily schedule with a persistent success marker."""
import argparse
import json
import os
import subprocess
import sys
import time as clock
from datetime import datetime, time, timedelta, timezone

from backend.app.local_config import load_local_config

load_local_config()

from backend.app.scientific_archive import ROOT
from backend.app.scientific_publication import publish
from backend.app.weather_products import MOROCCO

MARKER = ROOT / "logs/science/schedule.json"


def last_success():
    try:
        return json.loads(MARKER.read_text(encoding="utf-8"))["daily_slot"]
    except (OSError, ValueError, KeyError, TypeError):
        return None


def next_slot(now, scheduled, last_done, catch_up):
    slot = datetime.combine(now.date(), scheduled, MOROCCO)
    if slot.date().isoformat() == last_done or (now > slot and not catch_up):
        return datetime.combine(now.date() + timedelta(days=1), scheduled, MOROCCO)
    return slot


def periodic_slot(now, interval, offset):
    """Most recent UTC slot; cadence remains unambiguous during clock changes."""
    seconds = interval * 60
    timestamp = int(now.timestamp())
    return datetime.fromtimestamp((timestamp - offset * 60) // seconds * seconds + offset * 60, timezone.utc)


def run_periodic(mode, interval, offset, environment, once=False):
    marker = ROOT / "logs/science" / f"schedule_{mode}.json"
    while True:
        current = datetime.now(timezone.utc)
        due = periodic_slot(current, interval, offset)
        try:
            done = json.loads(marker.read_text(encoding="utf-8"))["slot"]
        except (OSError, ValueError, KeyError, TypeError):
            done = None
        if done == due.isoformat():
            if once:
                return 0
            clock.sleep(max(1, min(30, (due + timedelta(minutes=interval)).timestamp() - current.timestamp())))
            continue
        completed = subprocess.run([sys.executable, "-m", "scripts.run_scientific_pipeline", f"--{mode}-only"], cwd=ROOT, env=environment)
        if completed.returncode == 0:
            publish(marker, {"slot": due.isoformat(), "completed_at": datetime.now(timezone.utc).isoformat()})
        if once:
            return completed.returncode
        if completed.returncode:
            clock.sleep(900)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--at", default="07:00", type=time.fromisoformat, help="Daily time in Africa/Casablanca")
    parser.add_argument("--once", action="store_true", help="Wait for the next slot and exit after the execution")
    parser.add_argument("--catch-up", action="store_true", help="Run a missed slot once when starting")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--satellite-interval", type=int, metavar="MINUTES")
    modes.add_argument("--forecast-interval", type=int, metavar="MINUTES")
    parser.add_argument("--offset", type=int, default=0, help="UTC slot offset in minutes")
    parser.add_argument("--daily-only", action="store_true", help="Leave forecasts and satellite collection to separate schedulers")
    args = parser.parse_args()
    environment = dict(os.environ, TERRALERT_EXECUTION_TRIGGER="schedule")
    if args.satellite_interval is not None or args.forecast_interval is not None:
        interval = args.satellite_interval if args.satellite_interval is not None else args.forecast_interval
        if not 5 <= interval <= 1440 or not 0 <= args.offset < interval:
            parser.error("Choose an interval of 5–1440 minutes and an offset smaller than the interval")
        mode = "satellite" if args.satellite_interval is not None else "forecasts"
        return run_periodic(mode, interval, args.offset, environment, args.once)
    if isinstance(args.at, str):
        args.at = time.fromisoformat(args.at)
    if args.at.tzinfo is not None:
        parser.error("--at is a Morocco-local clock time")
    while True:
        current = datetime.now(MOROCCO)
        due = next_slot(current, args.at, last_success(), args.catch_up)
        print(f"Next scientific execution: {due.isoformat()}", flush=True)
        while (seconds := due.timestamp() - datetime.now(MOROCCO).timestamp()) > 0:
            clock.sleep(min(seconds, 30))
        command = [sys.executable, "-m", "scripts.run_scientific_pipeline"]
        if args.daily_only:
            command.append("--daily-only")
        completed = subprocess.run(command, cwd=ROOT, env=environment)
        if completed.returncode == 0:
            publish(MARKER, {"daily_slot": due.date().isoformat(), "completed_at": datetime.now(MOROCCO).isoformat()})
        if args.once:
            return completed.returncode
        if completed.returncode:
            # The worker already applies bounded retries. Wait before another scheduled attempt.
            clock.sleep(900)
        if not args.catch_up:
            clock.sleep(1)


if __name__ == "__main__":
    raise SystemExit(main())
