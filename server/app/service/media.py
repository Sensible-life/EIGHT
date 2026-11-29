import hashlib
import os
import tempfile
import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from . import database
from .database import db
from .security import user_id

router = APIRouter()


@router.post("/media")
async def upload_media(file: UploadFile = File(...), uid: str = Depends(user_id)):
    directory = database.DB.parent / "service-media"
    directory.mkdir(parents=True, exist_ok=True)
    handle, temp_path = tempfile.mkstemp(prefix="upload-", dir=directory)
    total = 0
    digest = hashlib.sha256()
    try:
        with os.fdopen(handle, "wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > 150_000_000:
                    raise HTTPException(413, "영상은 150MB 이하만 저장할 수 있어요.")
                digest.update(chunk)
                out.write(chunk)
        if total == 0:
            raise HTTPException(400, "빈 영상은 저장할 수 없어요.")
        sha = digest.hexdigest()
        with db() as c:
            c.execute("BEGIN IMMEDIATE")
            existing = c.execute(
                "SELECT id FROM media WHERE user_id=? AND sha=?", (uid, sha)
            ).fetchone()
            if existing:
                return {"id": existing["id"], "size": total}
            used = c.execute(
                "SELECT COALESCE(SUM(size),0) FROM media WHERE user_id=?", (uid,)
            ).fetchone()[0]
            if used + total > 2_000_000_000:
                raise HTTPException(413, "서버 저장 공간이 부족해요.")
            media_id = uuid.uuid4().hex
            os.replace(temp_path, directory / media_id)
            try:
                c.execute("INSERT INTO media VALUES (?,?,?,?)", (media_id, uid, sha, total))
            except Exception:
                (directory / media_id).unlink(missing_ok=True)
                raise
        return {"id": media_id, "size": total}
    finally:
        Path(temp_path).unlink(missing_ok=True)
        await file.close()


@router.get("/media/{media_id}")
def download_media(media_id: str, uid: str = Depends(user_id)):
    with db() as c:
        row = c.execute("SELECT id FROM media WHERE id=? AND user_id=?", (media_id, uid)).fetchone()
    path = database.DB.parent / "service-media" / media_id
    if not row or not path.is_file():
        raise HTTPException(404, "영상을 찾을 수 없어요.")
    return FileResponse(path, media_type="video/mp4")
