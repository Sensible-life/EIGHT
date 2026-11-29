"""Page and asset routes; files live outside the Python relay modules."""

from hashlib import sha256
import re
from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse, Response, FileResponse
from ..config import APP_ROOT
from .state import ROOM, rooms

router = APIRouter()
DISPLAY_ROOT = APP_ROOT / "static" / "display"
REVALIDATE = {"Cache-Control": "no-cache"}


def display_revision() -> str:
    """One URL namespace keeps HTML, styles and relative JS imports in sync."""
    files = [APP_ROOT / "display.html", *sorted(DISPLAY_ROOT.rglob("*"))]
    fingerprint = sha256()
    for path in files:
        if path.is_file():
            stat = path.stat()
            fingerprint.update(
                f"{path.relative_to(APP_ROOT)}:{stat.st_mtime_ns}:{stat.st_size}".encode()
            )
    return fingerprint.hexdigest()[:12]


def display_page() -> HTMLResponse:
    html = (APP_ROOT / "display.html").read_text(encoding="utf-8")
    html = html.replace("/static/display/", f"/static/display/{display_revision()}/")
    return HTMLResponse(html, headers=REVALIDATE)


@router.get("/projection/{room}", response_class=HTMLResponse)
def display(room: str):
    if not ROOM.fullmatch(room):
        return HTMLResponse("Invalid room", status_code=404)
    return HTMLResponse((APP_ROOT / "projection.html").read_text(encoding="utf-8"))


@router.get("/display/moves", response_class=HTMLResponse)
def moves_page():
    """What each movement word means: scripted figures, read by the same labeler as the dancer (app/src/tracking/figures.ts)."""
    return HTMLResponse((APP_ROOT / "moves.html").read_text(encoding="utf-8"))


@router.get("/display/{room}", response_class=HTMLResponse)
def creative_display(room: str):
    if room != "demo" and not ROOM.fullmatch(room):
        return HTMLResponse("Invalid room", status_code=404)
    return display_page()


@router.get("/display", response_class=HTMLResponse)
def webcam_display():
    """The display reading the dancer with this computer's webcam; ?room=<phone room> joins a phone session as its camera."""
    return display_page()


@router.get("/movement")
def movement_camera(room: str | None = None):
    """The old webcam page is now the display itself."""
    return RedirectResponse(
        f"/display?room={room}" if room and ROOM.fullmatch(room) else "/display", status_code=307
    )


@router.get("/movement/rooms")
def movement_rooms():
    """Phone sessions a webcam page can join: rooms with a publisher and no camera yet."""
    return {
        "rooms": [
            room
            for room, s in rooms.items()
            if s["publisher"] is not None and s["camera"] is None and not s.get("demo")
        ]
    }


@router.get("/static/tracking.js")
def tracking_module():
    """The tracking code bundled for the display page (app/scripts/build-display.cjs)."""
    return Response(
        (APP_ROOT / "static" / "tracking.js").read_text(encoding="utf-8"),
        media_type="text/javascript",
    )


@router.get("/static/display/{asset}")
@router.get("/static/display/{revision}/{asset}")
def display_asset(asset: str, revision: str | None = None):
    if revision is not None and not re.fullmatch(r"[a-f0-9]{12}", revision):
        raise HTTPException(404)
    if asset == "character.svg":
        path = APP_ROOT.parent.parent / "outputs" / "character-motion" / "Character.animated.svg"
        if not path.is_file():
            raise HTTPException(404)
        return FileResponse(path, media_type="image/svg+xml", headers=REVALIDATE)
    if asset in ("character-body.svg", "eight-orbit.svg"):
        return FileResponse(
            DISPLAY_ROOT / "assets" / asset, media_type="image/svg+xml", headers=REVALIDATE
        )
    path = DISPLAY_ROOT / asset
    if path.suffix not in (".js", ".css") or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers=REVALIDATE)
