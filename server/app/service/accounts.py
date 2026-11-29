import hmac
import hashlib
import json
import secrets
import sqlite3
import time
import uuid
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from .database import db
from .security import user_id, throttle, credentials, digest, new_session
from .schemas import Credentials, Snapshot

router = APIRouter()


@router.post("/register")
def register(input: Credentials, request: Request):
    throttle(request)
    name = credentials(input)
    salt = secrets.token_bytes(16)
    hashed = digest(input.password, salt)
    uid = uuid.uuid4().hex
    with db() as c:
        try:
            c.execute(
                "INSERT INTO users VALUES (?,?,?,?,?)", (uid, name, salt, hashed, time.time())
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, "이미 사용 중인 아이디예요.")
        token = new_session(c, uid)
    return {"token": token, "name": name, "userId": uid}


@router.post("/login")
def login(input: Credentials, request: Request):
    throttle(request)
    name = credentials(input)
    with db() as c:
        row = c.execute("SELECT * FROM users WHERE name=?", (name,)).fetchone()
        salt = row["salt"] if row else bytes(16)
        calculated = digest(input.password, salt)
        if not row or not hmac.compare_digest(calculated, row["password"]):
            raise HTTPException(401, "아이디 또는 비밀번호를 확인해 주세요.")
        token = new_session(c, row["id"])
    return {"token": token, "name": name, "userId": row["id"]}


@router.post("/logout")
def logout(authorization: str = Header(default=""), uid: str = Depends(user_id)):
    with db() as c:
        c.execute(
            "DELETE FROM sessions WHERE token_hash=? AND user_id=?",
            (hashlib.sha256(authorization[7:].encode()).hexdigest(), uid),
        )
    return {"ok": True}


@router.get("/snapshot")
def get_snapshot(uid: str = Depends(user_id)):
    with db() as c:
        row = c.execute("SELECT revision,data FROM snapshots WHERE user_id=?", (uid,)).fetchone()
    return (
        {"revision": row["revision"], "data": json.loads(row["data"])}
        if row
        else {"revision": 0, "data": None}
    )


@router.put("/snapshot")
def put_snapshot(input: Snapshot, uid: str = Depends(user_id)):
    raw = json.dumps(input.data, ensure_ascii=False, separators=(",", ":"))
    if len(raw.encode()) > 30_000_000 or input.data.get("version") != 1:
        raise HTTPException(400, "기록 형식 또는 크기를 확인해 주세요.")
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        row = c.execute("SELECT revision FROM snapshots WHERE user_id=?", (uid,)).fetchone()
        current = row["revision"] if row else 0
        if input.revision != current:
            raise HTTPException(409, "다른 기기에서 기록이 바뀌었어요. 먼저 내려받아 주세요.")
        revision = current + 1
        c.execute(
            "INSERT INTO snapshots VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET revision=excluded.revision,data=excluded.data,updated=excluded.updated",
            (uid, revision, raw, time.time()),
        )
    return {"revision": revision}
