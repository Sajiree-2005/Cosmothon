"""SQLite job store (single node). All access is serialised by one lock; WAL keeps readers cheap."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY, status TEXT NOT NULL, stage TEXT NOT NULL, progress REAL NOT NULL,
  error TEXT, stages TEXT NOT NULL, result TEXT, mode TEXT NOT NULL, n_files INTEGER NOT NULL,
  input_bytes INTEGER NOT NULL, created REAL NOT NULL, updated REAL NOT NULL, expires REAL NOT NULL, client TEXT
)
"""
_JSON = {"stages", "result"}


class JobStore:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.execute("PRAGMA synchronous=NORMAL")
        self._db.execute(SCHEMA)

    def close(self) -> None:
        with self._lock:
            self._db.close()

    @staticmethod
    def _row(r: sqlite3.Row | None) -> dict[str, Any] | None:
        if r is None:
            return None
        d = dict(r)
        for k in _JSON:
            d[k] = json.loads(d[k]) if d[k] else None
        return d

    def insert(self, **f: Any) -> None:
        now = time.time()
        f.setdefault("created", now)
        f.setdefault("updated", now)
        f = {k: (json.dumps(v) if k in _JSON and v is not None else v) for k, v in f.items()}
        cols = ",".join(f)
        with self._lock:
            self._db.execute(f"INSERT INTO jobs ({cols}) VALUES ({','.join('?' * len(f))})", list(f.values()))

    def update(self, job_id: str, **f: Any) -> bool:
        f["updated"] = time.time()
        f = {k: (json.dumps(v) if k in _JSON and v is not None else v) for k, v in f.items()}
        sets = ",".join(f"{k}=?" for k in f)
        with self._lock:
            cur = self._db.execute(f"UPDATE jobs SET {sets} WHERE job_id=?", [*f.values(), job_id])
            return cur.rowcount > 0

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            return self._row(self._db.execute("SELECT * FROM jobs WHERE job_id=?", (job_id,)).fetchone())

    def delete(self, job_id: str) -> bool:
        with self._lock:
            return self._db.execute("DELETE FROM jobs WHERE job_id=?", (job_id,)).rowcount > 0

    def expired(self, now: float) -> list[str]:
        with self._lock:
            rows = self._db.execute(
                "SELECT job_id FROM jobs WHERE expires < ? AND status IN ('done','failed')", (now,)
            ).fetchall()
        return [r["job_id"] for r in rows]

    def ids(self) -> set[str]:
        with self._lock:
            return {r["job_id"] for r in self._db.execute("SELECT job_id FROM jobs").fetchall()}

    def mark_interrupted(self, message: str, statuses: tuple[str, ...] = ("queued", "running")) -> int:
        marks = ",".join("?" * len(statuses))
        with self._lock:
            cur = self._db.execute(
                f"UPDATE jobs SET status='failed', error=?, updated=? WHERE status IN ({marks})",
                [message, time.time(), *statuses],
            )
            return cur.rowcount

    def counts(self) -> dict[str, int]:
        with self._lock:
            rows = self._db.execute("SELECT status, COUNT(*) AS n FROM jobs GROUP BY status").fetchall()
        return {r["status"]: r["n"] for r in rows}
