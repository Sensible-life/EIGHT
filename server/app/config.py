"""Filesystem roots shared by HTTP routes and background workers."""

import os
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent
SERVER_ROOT = APP_ROOT.parent
DATA_DIR = Path(os.environ.get("DATA_DIR", SERVER_ROOT / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
