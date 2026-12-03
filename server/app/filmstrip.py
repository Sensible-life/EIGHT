"""Timeline thumbnails: one JPEG grid of evenly spaced frames per video.

The app draws the editor's filmstrip and the video picker from these tiles instead of decoding video on the phone.
Tile i shows the frame nearest to video time ``i * interval``; tiles run left to right, top to bottom.
"""

from __future__ import annotations

import math
import subprocess
from pathlib import Path

COLUMNS = 10
TILE_WIDTH = 128
TILE_HEIGHT = 96
MAX_TILES = 70
MIN_INTERVAL = 0.25


def probe_duration(video: Path) -> float:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(video)],
        capture_output=True, text=True, timeout=30, check=True,
    )
    duration = float(result.stdout.strip())
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("Video has no duration.")
    return duration


def make_filmstrip(video: Path, output: Path) -> dict:
    """Write the grid to ``output`` and return its layout (without the URL)."""
    duration = probe_duration(video)
    # Short clips get a tile every quarter second (the editor zooms to single frames); long ones spread 70 tiles.
    interval = max(MIN_INTERVAL, math.ceil(duration / MAX_TILES / MIN_INTERVAL) * MIN_INTERVAL)
    count = max(1, min(MAX_TILES, math.ceil(duration / interval - 1e-9)))
    rows = math.ceil(count / COLUMNS)
    tile = (
        # Centre-cropped to fill the tile, like the editor shows them.
        f"fps={1 / interval:.6f},scale={TILE_WIDTH}:{TILE_HEIGHT}:force_original_aspect_ratio=increase,"
        f"crop={TILE_WIDTH}:{TILE_HEIGHT},setsar=1,tile={COLUMNS}x{rows}"
    )
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(video), "-vf", tile, "-frames:v", "1", "-q:v", "5", str(output)],
        capture_output=True, timeout=120, check=True,
    )
    if not output.exists() or output.stat().st_size == 0:
        raise ValueError("Thumbnail strip was not written.")
    return {"columns": COLUMNS, "count": count, "interval": interval, "tileWidth": TILE_WIDTH, "tileHeight": TILE_HEIGHT}
