"""Private SQLite storage, isolated from public audio files."""

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from ..config import SERVER_ROOT

DB = Path(os.environ.get("SERVICE_DB", SERVER_ROOT / "private_data" / "service.sqlite3"))


@contextmanager
def db():
    audio_root = Path(os.environ.get("DATA_DIR", SERVER_ROOT / "data")).resolve()
    if DB.resolve().is_relative_to(audio_root):
        raise RuntimeError("SERVICE_DB must be outside the public audio DATA_DIR")
    DB.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def initialize():
    with db() as c:
        c.executescript(
            """
        CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, password BLOB NOT NULL, created REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), sha TEXT NOT NULL, size INTEGER NOT NULL, UNIQUE(user_id,sha));
        CREATE TABLE IF NOT EXISTS snapshots(user_id TEXT PRIMARY KEY REFERENCES users(id), revision INTEGER NOT NULL, data TEXT NOT NULL, updated REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL, created REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS likes(post_id TEXT REFERENCES posts(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id), PRIMARY KEY(post_id,user_id));
        CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY, post_id TEXT REFERENCES posts(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id), text TEXT NOT NULL, created REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS blocks(user_id TEXT REFERENCES users(id), blocked_id TEXT REFERENCES users(id), PRIMARY KEY(user_id,blocked_id));
        CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, post_id TEXT REFERENCES posts(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id), reason TEXT NOT NULL, created REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS missions(week TEXT PRIMARY KEY, title TEXT NOT NULL, goal INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS mission_joins(user_id TEXT REFERENCES users(id), week TEXT NOT NULL, PRIMARY KEY(user_id,week));
        CREATE TABLE IF NOT EXISTS mission_completions(user_id TEXT REFERENCES users(id), week TEXT NOT NULL, session_id TEXT NOT NULL, seconds REAL NOT NULL, PRIMARY KEY(user_id,week,session_id));
        """
        )
        cols = {row["name"] for row in c.execute("PRAGMA table_info(mission_joins)")}
        if "joined_at" not in cols:
            c.execute("ALTER TABLE mission_joins ADD COLUMN joined_at REAL NOT NULL DEFAULT 0")
