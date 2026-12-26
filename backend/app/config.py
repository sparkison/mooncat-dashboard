import os
from pathlib import Path

DATA_DIR = Path(os.environ.get("DATA_DIR", "./data"))
STATIC_DIR = Path(os.environ.get("STATIC_DIR", Path(__file__).resolve().parent.parent / "static"))
STORE_URL = os.environ.get("STORE_URL", "https://www.mooncat.com").rstrip("/")
# Seconds between checks. Each one is about two requests to the store and four to Google Sheets.
SYNC_INTERVAL = max(300, int(os.environ.get("SYNC_INTERVAL", "3600")))
SHEET_URL = os.environ.get("SHEET_URL", "")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
# Also ask for ADMIN_PASSWORD before showing anything
PRIVATE = os.environ.get("PRIVATE", "false").strip().lower() in ("1", "true", "yes", "on")
if PRIVATE and not ADMIN_PASSWORD:
    raise SystemExit("PRIVATE is on but ADMIN_PASSWORD is empty. Set a password, or turn PRIVATE off.")
LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO").upper()
