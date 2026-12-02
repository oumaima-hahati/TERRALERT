"""Run the worker on a Tangier-local daily schedule with a persistent success marker."""
import argparse
import json
import os
import subprocess
import sys
import time as clock
from datetime import datetime, time, timedelta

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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--at", default="07:00", type=time.fromisoformat, help="Daily time in Africa/Casablanca")
    parser.add_argument("--once", action="store_true", help="Wait for the next slot and exit after the execution")
    parser.add_argument("--catch-up", action="store_true", help="Run a missed slot once when starting")
    parser.add_argument("--satellite-interval", type=int, metavar="MINUTES",
                        help="Schedule the FIRMS-only worker instead of the daily science run")
    args = parser.parse_args()
    environment = dict(os.environ, TERRALERT_EXECUTION_TRIGGER="schedule")
    if args.satellite_interval is not None:
        if not 5 <= args.satellite_interval <= 1440:
            parser.error("Choose a satellite interval of 5–1440 minutes")
        if not os.getenv("FIRMS_MAP_KEY"):
            print("FIRMS is awaiting server credentials.", flush=True)
        while True:
            if os.getenv("FIRMS_MAP_KEY"):
                subprocess.run([sys.executable, "-m", "scripts.run_scientific_pipeline", "--satellite-only"], cwd=ROOT, env=environment)
            clock.sleep(args.satellite_interval * 60)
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
        completed = subprocess.run([sys.executable, "-m", "scripts.run_scientific_pipeline"], cwd=ROOT, env=environment)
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
