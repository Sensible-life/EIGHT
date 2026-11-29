import re
from fastapi import APIRouter, Header, HTTPException
from .database import db
from .security import require_admin_key
from .schemas import MissionInput

router = APIRouter()


@router.get("/admin/reports")
def list_reports(x_admin_key: str = Header(default="")):
    require_admin_key(x_admin_key)
    with db() as c:
        return [
            dict(row)
            for row in c.execute(
                "SELECT id,post_id,user_id,reason,created FROM reports ORDER BY created DESC LIMIT 500"
            ).fetchall()
        ]


@router.put("/admin/mission/{week}")
def set_mission(week: str, input: MissionInput, x_admin_key: str = Header(default="")):
    require_admin_key(x_admin_key)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", week):
        raise HTTPException(400, "날짜를 확인해 주세요.")
    with db() as c:
        c.execute(
            "INSERT INTO missions VALUES (?,?,?) ON CONFLICT(week) DO UPDATE SET title=excluded.title,goal=excluded.goal",
            (week, input.title, input.goal),
        )
    return {"ok": True}
