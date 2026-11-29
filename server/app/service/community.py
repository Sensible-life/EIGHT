import time
import uuid
from fastapi import APIRouter, Depends, HTTPException
from .database import db
from .security import user_id
from .schemas import Message

router = APIRouter()


@router.get("/posts")
def posts(uid: str = Depends(user_id)):
    with db() as c:
        rows = c.execute(
            """SELECT p.id,p.text,p.created,p.user_id,u.name,
          (SELECT count(*) FROM likes l WHERE l.post_id=p.id) AS likes,
          EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=?) AS liked
          FROM posts p JOIN users u ON u.id=p.user_id
          WHERE NOT EXISTS(SELECT 1 FROM blocks b WHERE b.user_id=? AND b.blocked_id=p.user_id)
          ORDER BY p.created DESC LIMIT 100""",
            (uid, uid),
        ).fetchall()
        out = []
        for row in rows:
            comments = c.execute(
                """SELECT c.id,c.text,c.created,u.name FROM comments c JOIN users u ON u.id=c.user_id
              WHERE c.post_id=? AND NOT EXISTS(SELECT 1 FROM blocks b WHERE b.user_id=? AND b.blocked_id=c.user_id) ORDER BY c.created LIMIT 100""",
                (row["id"], uid),
            ).fetchall()
            out.append(
                {
                    "id": row["id"],
                    "authorId": row["user_id"],
                    "author": row["name"],
                    "text": row["text"],
                    "createdAt": row["created"],
                    "likes": row["likes"],
                    "liked": bool(row["liked"]),
                    "mine": row["user_id"] == uid,
                    "comments": [dict(x) for x in comments],
                }
            )
    return out


@router.post("/posts")
def create_post(input: Message, uid: str = Depends(user_id)):
    text = input.text.strip()
    if not text:
        raise HTTPException(400, "내용을 입력해 주세요.")
    pid = uuid.uuid4().hex
    with db() as c:
        c.execute("INSERT INTO posts VALUES (?,?,?,?)", (pid, uid, text, time.time()))
    return {"id": pid}


def visible_post(c, pid, uid):
    row = c.execute(
        "SELECT * FROM posts WHERE id=? AND NOT EXISTS(SELECT 1 FROM blocks WHERE user_id=? AND blocked_id=posts.user_id)",
        (pid, uid),
    ).fetchone()
    if not row:
        raise HTTPException(404, "게시글을 찾을 수 없어요.")
    return row


@router.delete("/posts/{pid}")
def delete_post(pid: str, uid: str = Depends(user_id)):
    with db() as c:
        row = visible_post(c, pid, uid)
        if row["user_id"] != uid:
            raise HTTPException(403, "내 글만 삭제할 수 있어요.")
        c.execute("DELETE FROM posts WHERE id=?", (pid,))
    return {"ok": True}


@router.put("/posts/{pid}/like")
def like(pid: str, uid: str = Depends(user_id)):
    with db() as c:
        visible_post(c, pid, uid)
        c.execute("INSERT OR IGNORE INTO likes VALUES (?,?)", (pid, uid))
    return {"ok": True}


@router.delete("/posts/{pid}/like")
def unlike(pid: str, uid: str = Depends(user_id)):
    with db() as c:
        c.execute("DELETE FROM likes WHERE post_id=? AND user_id=?", (pid, uid))
    return {"ok": True}


@router.post("/posts/{pid}/comments")
def comment(pid: str, input: Message, uid: str = Depends(user_id)):
    text = input.text.strip()
    if not text or len(text) > 300:
        raise HTTPException(400, "댓글은 1~300자예요.")
    with db() as c:
        visible_post(c, pid, uid)
        c.execute(
            "INSERT INTO comments VALUES (?,?,?,?,?)",
            (uuid.uuid4().hex, pid, uid, text, time.time()),
        )
    return {"ok": True}


@router.post("/posts/{pid}/report")
def report(pid: str, input: Message, uid: str = Depends(user_id)):
    with db() as c:
        visible_post(c, pid, uid)
        c.execute(
            "INSERT INTO reports VALUES (?,?,?,?,?)",
            (uuid.uuid4().hex, pid, uid, input.text.strip(), time.time()),
        )
    return {"ok": True}


@router.put("/blocks/{target}")
def block(target: str, uid: str = Depends(user_id)):
    if target == uid:
        raise HTTPException(400, "자신을 차단할 수 없어요.")
    with db() as c:
        if not c.execute("SELECT 1 FROM users WHERE id=?", (target,)).fetchone():
            raise HTTPException(404, "사용자를 찾을 수 없어요.")
        c.execute("INSERT OR IGNORE INTO blocks VALUES (?,?)", (uid, target))
    return {"ok": True}


@router.delete("/blocks/{target}")
def unblock(target: str, uid: str = Depends(user_id)):
    with db() as c:
        c.execute("DELETE FROM blocks WHERE user_id=? AND blocked_id=?", (uid, target))
    return {"ok": True}


@router.get("/blocks")
def blocks(uid: str = Depends(user_id)):
    with db() as c:
        return [
            dict(r)
            for r in c.execute(
                "SELECT u.id,u.name FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.user_id=?",
                (uid,),
            ).fetchall()
        ]
