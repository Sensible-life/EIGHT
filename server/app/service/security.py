"""Session authentication, credential checks and bounded development rate limiting."""

import hashlib
import hmac
import os
import re
import secrets
import time
from fastapi import Header, HTTPException, Request
from .database import db
from .schemas import Credentials

_attempts: dict[str, list[float]] = {}


def digest(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)


def user_id(authorization: str = Header(default="")) -> str:
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "로그인이 필요해요.")
    token = authorization[7:]
    if len(token) > 100:
        raise HTTPException(401, "로그인이 필요해요.")
    with db() as c:
        row = c.execute(
            "SELECT user_id FROM sessions WHERE token_hash=? AND expires>?",
            (hashlib.sha256(token.encode()).hexdigest(), time.time()),
        ).fetchone()
    if not row:
        raise HTTPException(401, "로그인이 만료됐어요.")
    return str(row["user_id"])


def throttle(request: Request):
    key = request.client.host if request.client else "unknown"
    now = time.monotonic()
    recent = [t for t in _attempts.get(key, []) if now - t < 60]
    if len(recent) >= 15:
        raise HTTPException(429, "잠시 후 다시 시도해 주세요.")
    recent.append(now)
    _attempts[key] = recent
    if len(_attempts) > 10000:
        _attempts.clear()


def new_session(c, uid):
    token = secrets.token_urlsafe(32)
    c.execute(
        "INSERT INTO sessions VALUES (?,?,?)",
        (hashlib.sha256(token.encode()).hexdigest(), uid, time.time() + 30 * 86400),
    )
    return token


def credentials(input: Credentials):
    name = input.name.strip().lower()
    if not re.fullmatch(r"[a-z0-9_]{3,30}", name):
        raise HTTPException(400, "아이디는 영문 소문자, 숫자, 밑줄 3~30자예요.")
    return name


def require_admin_key(value: str) -> None:
    key = os.environ.get("SERVICE_ADMIN_KEY", "")
    if not key or not hmac.compare_digest(key, value):
        raise HTTPException(403, "권한이 없어요.")
