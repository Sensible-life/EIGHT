"""Local development-only reference videos."""

import json
from hashlib import sha256
from pathlib import Path
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

router = APIRouter(prefix="/mock/explore")
VIDEO_DIR = Path(__file__).resolve().parent.parent / "mock" / "mission_videos"


def videos():
    if not VIDEO_DIR.exists():
        return []
    return sorted(
        (
            p
            for p in VIDEO_DIR.iterdir()
            if p.is_file() and not p.is_symlink() and p.suffix.lower() == ".mp4"
        ),
        key=lambda p: p.name.casefold(),
    )


def video_id(path: Path):
    return sha256(path.name.encode("utf-8")).hexdigest()[:24]


@router.get("")
def list_videos():
    # Optional mock metadata adds searchable tags/authors without inventing creator identities.
    metadata = {}
    manifest = VIDEO_DIR / "metadata.json"
    try:
        if manifest.is_file() and not manifest.is_symlink() and manifest.stat().st_size <= 1_000_000:
            parsed = json.loads(manifest.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                metadata = parsed
    except (OSError, ValueError):
        pass
    result = []
    for path in videos():
        extra = metadata.get(path.name, {})
        if not isinstance(extra, dict):
            extra = {}
        item = {"id": video_id(path), "title": path.stem.replace("_", " ").replace("-", " ")}
        for field in ("title", "creator"):
            if isinstance(extra.get(field), str) and extra[field].strip():
                item[field] = extra[field].strip()[:200]
        if isinstance(extra.get("tags"), list):
            item["tags"] = [tag.strip().lstrip("#")[:50] for tag in extra["tags"][:20] if isinstance(tag, str) and tag.strip()]
        result.append(item)
    return result


@router.get("/{item_id}")
def get_video(item_id: str):
    for path in videos():
        if video_id(path) == item_id:
            return FileResponse(path, media_type="video/mp4")
    raise HTTPException(404, "Video not found")
