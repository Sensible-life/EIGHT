"""In-memory room registry and temporary capture location."""

import re
import tempfile
from pathlib import Path

rooms: dict[str, dict] = {}
ROOM = re.compile(r"^[a-f0-9]{16}$")
DEMO_ROOM = "d8d8d8d8d8d8d8d8"
LIMBS = ("arm_l", "arm_r", "leg_l", "leg_r")
RECORDINGS = Path(tempfile.gettempdir()) / "choreolayer-recordings"
RECORDINGS.mkdir(exist_ok=True)
