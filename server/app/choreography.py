"""Render a project's single-track choreography into a downloadable MP4."""

from __future__ import annotations

import base64
import json
import math
import shutil
import subprocess
import tempfile
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from .filmstrip import make_filmstrip

router = APIRouter()
MAX_BYTES = 500 * 1024 * 1024


def validate_take_settings(value, layer_count):
    def number(x, low, high):
        return type(x) in (float, int) and math.isfinite(x) and low <= x <= high
    if not isinstance(value, dict) or not number(value.get("rate"), .5, 1.5):
        raise ValueError("Invalid recording playback rate.")
    events = value.get("events")
    if not isinstance(events, list) or not 1 <= len(events) <= 256:
        raise ValueError("Invalid recording audio timeline.")
    previous = -1.0
    for event in events:
        if not isinstance(event, dict) or not number(event.get("at"), 0, 120) or event["at"] < previous or not number(event.get("position"), 0, 86400) or type(event.get("playing")) is not bool:
            raise ValueError("Invalid recording audio event.")
        gains = event.get("gains")
        if not isinstance(gains, list) or len(gains) != layer_count or any(not number(gain, 0, 1.5) for gain in gains):
            raise ValueError("Invalid recording layer gains.")
        previous = event["at"]
    return value


def render_take(audios: list[Path], video: Path, settings: dict, output: Path) -> None:
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(video)], capture_output=True, text=True, timeout=30, check=True)
    duration = float(probe.stdout.strip())
    if not math.isfinite(duration) or not 0 < duration <= 65:
        raise ValueError("The recording duration must be at most 65 seconds.")
    rate, events = settings["rate"], settings["events"]
    segments = []
    video_segments = []
    cursor = 0.0
    for index, event in enumerate(events):
        start = min(duration, event["at"])
        end = min(duration, events[index + 1]["at"] if index + 1 < len(events) else duration)
        if event["playing"] and end - start > .001:
            # Video was captured at wall speed while the song advanced at rate.
            # Speed up slow takes and remove non-playing intervals.
            length = (end - start) * rate
            video_segments.append((start, end))
            for layer, gain in enumerate(event["gains"]):
                if gain > 0:
                    segments.append((layer, cursor, length, event["position"], gain))
            cursor += length
    if not video_segments or cursor <= .05:
        raise ValueError("The recording contains no music playback.")
    # Consecutive mix changes need not split the video stream. Only pauses do.
    joined = []
    for start, end in video_segments:
        if joined and abs(start - joined[-1][1]) < .001:
            joined[-1] = (joined[-1][0], end)
        else:
            joined.append((start, end))
    args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
    for path in audios: args += ["-i", str(path)]
    args += ["-i", str(video)]
    filters = [f"anullsrc=r=48000:cl=stereo,atrim=duration={cursor:.6f}[silence]"]
    filters.append(f"[{len(audios)}:v]split={len(joined)}" + ''.join(f"[vin{n}]" for n in range(len(joined))))
    for n, (start,end) in enumerate(joined):
        filters.append(f"[vin{n}]trim=start={start:.6f}:end={end:.6f},setpts=(PTS-STARTPTS)*{rate:.6f}[v{n}]")
    filters.append(''.join(f"[v{n}]" for n in range(len(joined))) + f"concat=n={len(joined)}:v=1:a=0[video]")
    uses = {i: [] for i in range(len(audios))}
    for n, segment in enumerate(segments): uses[segment[0]].append(n)
    for layer, indices in uses.items():
        if indices:
            filters.append(f"[{layer}:a]asplit={len(indices)}" + ''.join(f"[in{n}]" for n in indices))
    for n, (_, start, length, position, gain) in enumerate(segments):
        # Source is original-song seconds. Audio stays at original speed; only
        # the webcam image is retimed. Clock alignment remains approximate.
        filters.append(f"[in{n}]atrim=start={position:.6f}:duration={length:.6f},asetpts=PTS-STARTPTS,volume={gain:.6f},adelay={round(start * 1000)}:all=1[a{n}]")
    inputs = "[silence]" + ''.join(f"[a{n}]" for n in range(len(segments)))
    filters.append(f"{inputs}amix=inputs={len(segments)+1}:normalize=0:duration=longest,atrim=duration={cursor:.6f}[audio]")
    args += ["-filter_complex", ";".join(filters), "-map", "[video]", "-map", "[audio]", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", "-t", f"{cursor:.6f}", str(output)]
    subprocess.run(args, capture_output=True, timeout=600, check=True)


@router.post("/choreography/filmstrip")
async def video_filmstrip(video: UploadFile = File(...)):
    """Thumbnails for a video the phone imported itself (recorded takes get theirs during conversion)."""
    directory = Path(tempfile.mkdtemp(prefix="filmstrip-"))
    try:
        source, output, total = directory / "video", directory / "strip.jpg", 0
        with source.open("wb") as target:
            while chunk := await video.read(1024 * 1024):
                total += len(chunk)
                if total > MAX_BYTES:
                    raise HTTPException(413, detail="The video exceeds the 500 MB limit.")
                target.write(chunk)
        if not total:
            raise HTTPException(400, detail="Empty video.")
        try:
            layout = await run_in_threadpool(make_filmstrip, source, output)
        except (ValueError, subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as error:
            raise HTTPException(400, detail="Could not read frames from this video.") from error
        return {**layout, "image": base64.b64encode(output.read_bytes()).decode("ascii")}
    finally:
        shutil.rmtree(directory, ignore_errors=True)


@router.post("/choreography/render-take")
async def render_recorded_take(audios: list[UploadFile] = File(...), video: UploadFile = File(...), settings: str = Form(...)):
    try:
        if not 1 <= len(audios) <= 20 or len(settings) > 200_000:
            raise ValueError("Invalid recording sources.")
        checked = validate_take_settings(json.loads(settings), len(audios))
    except (ValueError, TypeError, json.JSONDecodeError) as error:
        raise HTTPException(400, detail=str(error)) from error
    directory = Path(tempfile.mkdtemp(prefix="recorded-take-"))
    try:
        paths, total = [], 0
        for i, upload in enumerate([*audios, video]):
            path = directory / f"input-{i}"
            with path.open("wb") as target:
                while chunk := await upload.read(1024 * 1024):
                    total += len(chunk)
                    if total > MAX_BYTES: raise HTTPException(413, detail="Recording sources exceed the 500 MB limit.")
                    target.write(chunk)
            paths.append(path)
        result = directory / "take.mp4"
        await run_in_threadpool(render_take, paths[:-1], paths[-1], checked, result)
        return FileResponse(result, media_type="video/mp4", filename="take.mp4", background=BackgroundTask(shutil.rmtree, directory, ignore_errors=True))
    except HTTPException:
        shutil.rmtree(directory, ignore_errors=True); raise
    except (ValueError, subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as error:
        shutil.rmtree(directory, ignore_errors=True)
        raise HTTPException(400, detail="Could not mix the recording. Check music files and server logs.") from error


def render(audios: list[Path], videos: list[Path], clips: list[dict], output: Path) -> None:
    probe = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(audios[0]),
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=True,
    )
    duration = float(probe.stdout.strip())
    if not math.isfinite(duration) or not 0 < duration <= 1800:
        raise ValueError("Music must be no longer than 30 minutes.")
    args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
    for path in audios:
        args += ["-i", str(path)]
    for path in videos:
        args += ["-i", str(path)]
    # Black background fills gaps; each clip keeps its aspect ratio and original orientation.
    filters = [f"color=c=black:s=720x1280:r=30:d={duration:.3f}[base0]"]
    for i, clip in enumerate(clips):
        start, source, length = clip["start"], clip["sourceStart"], clip["duration"]
        rate = clip.get("sourceRate", 1)
        if start + length > duration + 0.15:
            raise ValueError("A clip extends beyond the music.")
        filters.append(
            f"[{i + len(audios)}:v]trim=start={source:.6f}:duration={length / rate:.6f},setpts=(PTS-STARTPTS)*{rate:.6f}+{start:.6f}/TB,scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1[v{i}]"
        )
        filters.append(
            f"[base{i}][v{i}]overlay=eof_action=pass:enable='between(t,{start:.6f},{start + length:.6f})'[base{i + 1}]"
        )
    filters.append(
        "".join(f"[{i}:a]" for i in range(len(audios)))
        + f"amix=inputs={len(audios)}:normalize=0:duration=shortest[audio]"
    )
    args += [
        "-filter_complex",
        ";".join(filters),
        "-map",
        f"[base{len(clips)}]",
        "-map",
        "[audio]",
        "-t",
        f"{duration:.3f}",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        str(output),
    ]
    subprocess.run(args, capture_output=True, timeout=1800, check=True)


@router.post("/choreography/render")
async def render_choreography(
    audios: list[UploadFile] = File(...),
    videos: list[UploadFile] = File(...),
    timeline: str = Form(...),
):
    try:
        clips = json.loads(timeline)
        if (
            not isinstance(clips, list)
            or not 1 <= len(clips) <= 100
            or len(clips) != len(videos)
            or not 1 <= len(audios) <= 20
        ):
            raise ValueError("Add at least one video clip.")
        end = 0.0
        for clip in clips:
            if not isinstance(clip, dict):
                raise ValueError("Invalid timeline.")
            for key in ("start", "sourceStart", "duration"):
                value = clip.get(key)
                if (
                    isinstance(value, bool)
                    or not isinstance(value, (int, float))
                    or not math.isfinite(value)
                    or not 0 <= value <= 1800
                ):
                    raise ValueError("Invalid timeline time.")
            rate = clip.get("sourceRate", 1)
            if (
                isinstance(rate, bool)
                or not isinstance(rate, (int, float))
                or not math.isfinite(rate)
                or not 0.5 <= rate <= 1.5
            ):
                raise ValueError("Invalid video recording speed.")
            if clip["duration"] <= 0 or clip["start"] < end - 0.02:
                raise ValueError("Timeline clips cannot overlap.")
            end = clip["start"] + clip["duration"]
    except (ValueError, TypeError, json.JSONDecodeError) as error:
        raise HTTPException(400, detail=str(error)) from error
    directory = Path(tempfile.mkdtemp(prefix="choreography-"))
    try:
        paths = []
        total = 0
        for i, upload in enumerate([*audios, *videos]):
            path = directory / f"input-{i}"
            with path.open("wb") as output:
                while chunk := await upload.read(1024 * 1024):
                    total += len(chunk)
                    if total > MAX_BYTES:
                        raise HTTPException(413, detail="Files exceed the 500 MB render limit.")
                    output.write(chunk)
            paths.append(path)
        result = directory / "choreography.mp4"
        await run_in_threadpool(render, paths[: len(audios)], paths[len(audios) :], clips, result)
        return FileResponse(
            result,
            media_type="video/mp4",
            filename="choreography.mp4",
            background=BackgroundTask(shutil.rmtree, directory, ignore_errors=True),
        )
    except HTTPException:
        shutil.rmtree(directory, ignore_errors=True)
        raise
    except (ValueError, subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as error:
        shutil.rmtree(directory, ignore_errors=True)
        raise HTTPException(400, detail=f"Could not render video: {error}") from error
