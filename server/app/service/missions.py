import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException
from .database import db
from .security import user_id
from .schemas import Complete

router = APIRouter()


def current_week():
    day = datetime.now(ZoneInfo("Asia/Seoul")).date()
    return (day - timedelta(days=day.weekday())).isoformat()


@router.get("/mission")
def mission(uid: str = Depends(user_id)):
    week = current_week()
    with db() as c:
        row = c.execute("SELECT title,goal FROM missions WHERE week=?", (week,)).fetchone()
        enrollment = c.execute(
            "SELECT joined_at FROM mission_joins WHERE user_id=? AND week=?", (uid, week)
        ).fetchone()
        joined = bool(enrollment)
        progress = c.execute(
            "SELECT count(*) FROM mission_completions WHERE user_id=? AND week=?", (uid, week)
        ).fetchone()[0]
    return {
        "week": week,
        "title": row["title"] if row else "Rhythm practice",
        "goal": row["goal"] if row else 3,
        "joined": joined,
        "joinedAt": enrollment["joined_at"] if enrollment else None,
        "progress": progress,
    }


@router.post("/mission/join")
def join_mission(uid: str = Depends(user_id)):
    with db() as c:
        c.execute(
            "INSERT OR IGNORE INTO mission_joins(user_id,week,joined_at) VALUES (?,?,?)",
            (uid, current_week(), time.time()),
        )
    return {"ok": True}


@router.post("/mission/complete")
def complete(input: Complete, uid: str = Depends(user_id)):
    week = current_week()
    with db() as c:
        enrollment = c.execute(
            "SELECT joined_at FROM mission_joins WHERE user_id=? AND week=?", (uid, week)
        ).fetchone()
        if not enrollment:
            raise HTTPException(400, "먼저 미션에 참여해 주세요.")
        if input.started_at < enrollment["joined_at"] or input.started_at > time.time():
            raise HTTPException(400, "참여 후 시작한 세션만 기록할 수 있어요.")
        c.execute(
            "INSERT OR IGNORE INTO mission_completions VALUES (?,?,?,?)",
            (uid, week, input.session_id, input.seconds),
        )
    return {"ok": True}
