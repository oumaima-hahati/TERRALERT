"""Load optional local configuration, preserving explicit deployment variables."""
from pathlib import Path
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]

def load_local_config():
    load_dotenv(ROOT / ".env", override=False, interpolate=False, encoding="utf-8-sig")
